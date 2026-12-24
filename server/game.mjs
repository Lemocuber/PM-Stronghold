// PM is the only authority for membership. A Lobby is private to one PM round.
// Its code, internal host and player ids have no authority outside this adapter.
import { Lobby } from './upstream/server/lobby.js';
import { Session as Player } from './upstream/server/net.js';
import { createMatchHosts } from './upstream/server/match/host/index.js';
import { validateC2S } from './upstream/shared/protocol.js';
import { ERR, PROTOCOL_VERSION, modeIdFor } from './upstream/shared/constants.js';
import { vanilla, versions } from './content.mjs';

export const defaults = {lobby:10*60_000, ballot:30_000, results:180_000, idle:45*60_000};
const roomActions = new Set(['room.rerollSetup','room.cancelReroll','room.loadout','room.ownership',
  'room.diy','room.skins','room.card','state.resync','b.progress','b.result']);
const disabled = new Set(['g.leave','g.test','g.autoplay','g.emote','g.watch','g.offer','g.offerRefresh']);
const invalid = {error:ERR.BAD_MSG};
const ok = {ok:true};

export function matchHosts(options={}) {
  return createMatchHosts({contents:versions,options:{
    maxWorkers:versions.nonDefault.length, idleMs:120_000,...options,kind:'version'
  }});
}

function modes(room) {
  if (versions.laddered(room.version,room.mode)) return versions.modesOf(room.version,room.mode);
  return versions.offered(room.version,room.mode).map(difficulty=>({difficulty,id:modeIdFor(room.mode,difficulty)}));
}

export class Session {
  constructor({seats,stickers},io,times,hosts) {
    this.io=io;
    this.times=times;
    this.stickers=stickers;
    this.owners=seats.map(s=>s.owned);
    this.active=new Set(seats.map((_,i)=>i));
    this.lastSticker=new Map();
    this.serial=0;
    this.generation=1;
    this.players=seats.map((s,i)=>{
      const player=new Player({playerId:'pm'+(i+1),name:s.name,token:null});
      player.connected=true;
      // Non-resumable, authenticated transport. Use upstream's complete frames.
      player.ws={readyState:1,bufferedAmount:0,send:bytes=>this.deliver(i,JSON.parse(bytes))};
      return player;
    });
    this.lobby=new Lobby({registry:{byId:id=>this.players.find(p=>p.playerId===id)},
      content:vanilla,versions,versionHosts:hosts,options:{testMode:'off'}});
    this.eliminated=new Set();
  }
  start() {
    const [first,...others]=this.players;
    const created=this.lobby.create(first,{mode:others.length?'coop':'solo'});
    if (!created.ok) throw Error('Cannot make private match room');
    this.room=this.lobby.roomOf(first);
    for (const p of others) {
      if (!this.lobby.join(p,{code:this.room.code}).ok) throw Error('Cannot attach seat');
    }
    // Players can leave after admission while others are installing media.
    // Keep the original PM seat indices for stickers, votes and appearance.
    for (const [i,p] of this.players.entries()) if (!this.active.has(i)) {
      p.connected=false;
      this.lobby.removeMember(this.room,p.playerId);
    }
    this.live=true;
    this.phase='lobby';
    this.expire(this.times.lobby);
    const info=this.lobby.welcomeInfo();
    for (const i of this.active) {
      const p=this.players[i];
      this.send(i,{t:'welcome',playerId:p.playerId,name:p.name,version:PROTOCOL_VERSION,serverNow:Date.now(),...info});
    }
    this.publish();
  }
  expire(ms) {
    clearTimeout(this.deadline);
    this.deadline=setTimeout(()=>this.io.finish(false),ms);
  }
  stop() {
    this.live=false;
    clearTimeout(this.deadline);
    clearTimeout(this.voteTimer);
    this.lobby.shutdown();
  }
  send(i,data) {
    if (this.live && this.active.has(i)) this.io.send(i,{type:'game',data});
  }
  deliver(i,data) {
    if (!this.live || !this.active.has(i)) return;
    if (data.t==='room.state') {
      if (this.changing) return;
      // No upstream installation states, spectators, or lobby-owner UI.
      delete data.hostId;
      delete data.spectators;
      delete data.aiPicksLast;
      for (const s of data.seats) if (s) delete s.content;
      const r=this.room;
      data.pm={generation:this.generation, ballot:this.vote ?? null, modes:modes(r),
        timed:r.mode==='solo' && this.lobby.versionSoloTimed(r.version),
        selected:r.modeId || modeIdFor(r.mode,r.difficulty)};
      if (!r.match && this.phase==='game' && r.lastSummary) {
        if (/^(?:plugin|version)-|^error$/.test(r.lastSummary.reason || '')) {
          queueMicrotask(()=>this.io.finish(true));
          return;
        }
        this.phase='results';
        this.expire(this.times.results);
      }
    }
    if (data.t==='m.result' && this.phase==='game') {
      this.phase='results';
      this.expire(this.times.results);
    }
    if (data.t==='m.public' && data.phase!=='RESULT' && !this.eliminated.has(i)) {
      const me=data.players.find(s=>s.playerId===this.players[i].playerId);
      if (me && !me.alive && data.players.some(s=>s.alive && s.connected)) {
        this.eliminated.add(i);
        this.send(i,{t:'pm.eliminated',round:data.round});
      }
    }
    if (this.eliminated.has(i) && !['m.result','room.state','pong','ok','error'].includes(data.t)) return;
    this.send(i,data);
  }
  publish() { if (this.live && !this.room.disposed) this.lobby.broadcastState(this.room); }
  resetChoices() {
    this.generation++;
    for (const s of this.room.activeHumans()) s.ready=false;
    this.vote=null;
    clearTimeout(this.voteTimer);
  }
  depart(i) {
    if (!this.active.delete(i) || !this.live) return;
    const p=this.players[i];
    p.connected=false;
    if (this.phase==='lobby') this.resetChoices();
    this.lobby.removeMember(this.room,p.playerId);
  }
  change(kind,value) {
    const r=this.room;
    const host=this.players.find(p=>p.playerId===r.hostId);
    this.resetChoices();
    this.changing=true;
    let answer;
    try {
      if (kind==='version') answer=this.lobby.applyVersion(r,value,'party');
      if (kind==='mode') answer=this.lobby.setMode(host,{modeId:value});
      if (kind==='unlimited') answer=this.lobby.setSoloUnlimited(host,{on:value});
      if (kind==='format') {
        r.mode=value;
        r.modeId=null;
        answer=this.lobby.applyVersion(r,r.version,'party');
      }
    } finally { this.changing=false; }
    this.publish();
    return answer;
  }
  configure(i,m) {
    if (this.phase!=='lobby' || m.generation!==this.generation) return {error:ERR.WRONG_PHASE};
    const r=this.room, player=this.players[i];
    if (m.t==='pm.vote') {
      const v=this.vote;
      if (!v || m.id!==v.id || typeof m.agree!=='boolean') return invalid;
      if (!m.agree) { this.vote=null; clearTimeout(this.voteTimer); }
      else if (!v.yes.includes(i)) v.yes.push(i);
      if (this.vote && v.yes.length===this.active.size) return this.change(v.kind,v.value);
      this.publish();
      return ok;
    }
    if (this.vote) return {error:ERR.VERSION_VOTE};
    if (m.t==='pm.confirm') {
      if (typeof m.ready!=='boolean' || m.cs!==r.content.cs) return invalid;
      r.seatOf(player.playerId).ready=m.ready;
      if (r.activeHumans().every(s=>s.ready)) {
        this.phase='game';
        this.expire(this.times.idle);
        const result=this.lobby.startMatch(r);
        if (!result.ok) { this.io.finish(true); return result; }
      } else this.publish();
      return ok;
    }
    if (m.t!=='pm.propose') return invalid;
    const {kind,value}=m;
    if (kind==='version') {
      if (!versions.available(value) || !versions.offered(value,r.mode).length || value===r.version) return invalid;
    } else if (kind==='mode') {
      if (!modes(r).some(x=>x.id===value)) return invalid;
    } else if (kind==='unlimited') {
      if (r.mode!=='solo' || !this.lobby.versionSoloTimed(r.version) || typeof value!=='boolean') return invalid;
    } else if (kind==='format') {
      if (this.players.length!==1 || !['solo','coop'].includes(value)) return invalid;
    } else return invalid;
    if (this.active.size===1) return this.change(kind,value);
    this.vote={id:++this.serial,kind,value,by:i,yes:[i],expires:Date.now()+this.times.ballot};
    this.voteTimer=setTimeout(()=>{this.vote=null;this.publish();},this.times.ballot);
    this.publish();
    return ok;
  }
  async dispatch(i,m) {
    const player=this.players[i];
    if (m.t.startsWith('pm.')) return this.configure(i,m);
    if (m.t==='ping' && Number.isFinite(m.c)) {
      this.send(i,{t:'pong',c:m.c,s:Date.now()});
      return;
    }
    if (this.eliminated.has(i)) return {error:ERR.WRONG_PHASE};
    if (!roomActions.has(m.t) && (!m.t.startsWith('g.') || disabled.has(m.t))) return invalid;
    if (validateC2S(m)) return invalid;
    if (this.phase==='game' && (m.t.startsWith('g.') || m.t.startsWith('b.'))) this.expire(this.times.idle);
    return m.t.startsWith('b.') ? this.lobby.routeGame(player,m) : this.lobby.onMessage(player,m);
  }
  receive(i,p) {
    if (!this.live || !this.active.has(i)) return;
    const owned=this.owners[i];
    if (p.type==='stickers') {
      if (!Number.isSafeInteger(p.offset) || p.offset<0 || p.offset>=owned.size) return;
      const items=[...owned].slice(p.offset,p.offset+12).map(id=>({id,url:this.stickers.get(id)}));
      return this.io.send(i,{type:'stickers',offset:p.offset,items});
    }
    if (p.type==='react') {
      if (!owned.has(p.id) || performance.now()-(this.lastSticker.get(i) ?? -Infinity)<1200) return;
      this.lastSticker.set(i,performance.now());
      for (const n of this.active) this.io.send(n,{type:'reaction',seat:i,id:p.id,url:this.stickers.get(p.id)});
      return;
    }
    const m=p.data;
    if (p.type!=='game' || !m || typeof m.t!=='string') return;
    const rid=Number.isSafeInteger(m.rid) && m.rid>=0 && m.rid<=2**31 ? m.rid : undefined;
    this.dispatch(i,m).then(res=>{
      if (res?.error) {
        if (rid!==undefined || m.t!=='b.progress') this.send(i,{t:'error',rid,code:res.error});
      } else if (rid!==undefined && m.t!=='ping') this.send(i,{...res?.reply,t:'ok',rid});
    }).catch(()=>this.send(i,{t:'error',rid,code:ERR.INTERNAL}));
  }
}
