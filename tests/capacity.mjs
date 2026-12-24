// Linux only. Exercise the Party over its real control and gameplay sockets.
// The client simulator and sampler run outside the measured service process tree.
import assert from 'node:assert/strict';
import {fork,execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {begin,claim,startPacket} from '../server/peer.mjs';
import {getVersionData} from '../server/upstream/server/data.js';
import {DEFAULT_VERSION} from '../server/upstream/shared/versions.js';
import {createBattleFromSpec,battleProgress,compactResult} from '../server/upstream/server/sim/spec.js';
import {toDataSource} from '../server/upstream/server/sim/simdata.js';

async function listen() {
  const {createPartyService}=await import('../server/party.mjs');
  const secret=randomBytes(32).toString('hex');
  // Shorten presentation, drafting and preparation. No production tuning.
  const matchOptions={timerScale:.01,combatSpeed:200};
  if(process.argv[3]==='mixed') {
    // The stock revision uses a local MatchClass instead of the worker pool.
    // Pass it the same two timing options in this disposable process only.
    const {Session}=await import('../server/game.mjs');
    const start=Session.prototype.start;
    Session.prototype.start=function() {
      this.lobby.MatchClass=class extends this.lobby.MatchClass {
        constructor(opts) { super({...opts,...matchOptions}); }
      };
      return start.call(this);
    };
  }
  const service=createPartyService(secret,{hosts:{matchOptions}});
  service.server.listen(0,'127.0.0.1');
  await once(service.server,'listening');
  const lag=monitorEventLoopDelay({resolution:10});
  lag.enable();
  process.once('disconnect',()=>service.shutdown());
  process.on('message',action=>{
    if(action==='stats')process.send({eventP99ms:lag.percentile(99)/1e6,maxDelayMs:lag.max/1e6});
  });
  process.send({secret,base:'ws://127.0.0.1:'+service.server.address().port});
}

function sampler(root) {
  const hz=Number(execFileSync('getconf',['CLK_TCK']));
  const pageBytes=Number(execFileSync('getconf',['PAGESIZE']));
  let peak=0,maxProcesses=0,start=0;
  const cpu=new Map();
  function scan() {
    let size=0,n=0;
    function member(pid) {
      try {
        const text=readFileSync('/proc/'+pid+'/stat','utf8');
        const fields=text.substring(text.lastIndexOf(')')+2).split(' ');
        cpu.set(pid,Number(fields[11])+Number(fields[12]));
        size+=Number(fields[21])*pageBytes;
        n++;
        const children=readFileSync('/proc/'+pid+'/task/'+pid+'/children','utf8').trim();
        if(children)for(const id of children.split(' '))member(Number(id));
      } catch(e) { if(e.code!=='ENOENT')throw e; }
    }
    member(root);
    peak=Math.max(peak,size);
    maxProcesses=Math.max(maxProcesses,n);
    return [...cpu.values()].reduce((a,b)=>a+b,0)/hz;
  }
  start=scan();
  const idle=peak,interval=setInterval(scan,50);
  return ()=>{
    clearInterval(interval);
    return {cpuSeconds:scan()-start,idleMiB:idle/2**20,peakMiB:peak/2**20,maxProcesses};
  };
}

function realReport(m,data,send) {
  const b=createBattleFromSpec(m.spec,data,{recordEvents:false,quiet:true});
  // Simulate upstream 30 Hz physics locally. Report every two game seconds.
  for(let tick=1;!b.finished && tick<=30*600;tick++) {
    b.step();
    if(tick%60===0 || b.finished)send({t:'b.progress',battleId:m.battleId,...battleProgress(b)});
  }
  assert.ok(b.finished);
  return compactResult(b.result());
}

async function trial(count,scenario,spacing) {
  if(!Number.isSafeInteger(count)||count<1||count>25 || !['client','fallback','disconnect','mixed'].includes(scenario) ||
     !Number.isSafeInteger(spacing)||spacing<0||spacing>1000) throw Error('Use 1..25 rooms, client/fallback/disconnect/mixed and 0..1000 ms spacing');
  const service=fork(new URL(import.meta.url),['--listen',scenario],{stdio:['ignore','ignore','inherit','ipc']});
  const stopped=once(service,'exit');
  const sockets=[];
  const keep=p=>{sockets.push(p.ws);return p;};
  let measure;
  try {
    const [{base,secret}]=await once(service,'message',{signal:AbortSignal.timeout(30000)});
    let battles=0,takeovers=0,completed=0,bytes=0,departures=0;
    const briefings=[],sources=new Map();
    measure=sampler(service.pid);
    const start=performance.now();
    const run=async index=>{
      if(index && spacing)await delay(spacing*index);
      const ticket=startPacket(4);
      const pm=keep(await begin(base+'/operate',secret,ticket));
      const peers=await Promise.all(ticket.players.map(async(_,i)=>keep(await claim(base+'/play',ticket,i))));
      assert.equal((await pm.next('admitted')).roundId,ticket.roundId);
      const launch=performance.now();
      const play=async (peer,i)=>{
        const send=data=>peer.send({type:'game',data});
        let room,seen=false,wanted,proposed=false,voted=false;
        for(;;) {
          const packet=await peer.next(null,35000);
          if(packet.type==='progress') continue;
          assert.equal(packet.type,'game','Unexpected end before settlement');
          bytes+=Buffer.byteLength(JSON.stringify(packet));
          const m=packet.data;
          if(m.t==='error')throw Error('Unexpected rejection '+m.code);
          if(m.t==='welcome' && scenario==='mixed')wanted=m.versions[index%m.versions.length].id;
          if(m.t==='room.state' && !room) {
            const selected=m.version??DEFAULT_VERSION;
            if(wanted && wanted!==selected) {
              if(i===0 && !proposed) {
                proposed=true;
                send({t:'pm.propose',generation:m.pm.generation,kind:'version',value:wanted});
              } else if(i>0 && m.pm.ballot && !voted) {
                voted=true;
                send({t:'pm.vote',generation:m.pm.generation,id:m.pm.ballot.id,agree:true});
              }
              continue;
            }
            room={...m,version:selected};
            if(scenario!=='fallback' && !sources.has(room.version))
              sources.set(room.version,toDataSource(getVersionData(room.version)));
            send({t:'pm.confirm',generation:room.pm.generation,cs:room.content.cs,ready:true});
          }
          if(m.t==='m.public' && m.phase==='INFO_CHECK' && !seen) {
            seen=true;
            if(!i)briefings.push(performance.now()-launch);
          }
          if(m.t==='b.start' && m.authoritative) {
            if(scenario==='disconnect' && i===0) {
              peer.ws.terminate();
              departures++;
              return;
            }
            battles++;
            if(scenario==='fallback') {
              // A deliberately missing content ID requests the original fallback.
              const blank={killed:0,total:0,leaked:[],perfect:true,layerGains:{},coins:0,
                damageDealt:0,bossDamage:0,healingDone:0,deaths:0,unitsEnd:[]};
              send({t:'b.result',battleId:m.battleId,result:{reason:'forced',time:0,perPlayer:{['pm'+(i+1)]:blank}}});
            } else {
              const result=realReport(m,sources.get(room.version),send);
              send({t:'b.result',battleId:m.battleId,cs:room.content.cs,result});
            }
          }
          if(m.t==='b.end' && m.reason==='takeover')takeovers++;
          if(m.t==='m.result') {
            assert.equal(m.victory,false);
            completed++;
            return;
          }
        }
      };
      await Promise.all(peers.map(play));
      for(const [i,peer] of peers.entries())if(scenario!=='disconnect' || i>0)peer.send({type:'return'});
      const returns=new Set();
      for(const player of ticket.players)returns.add((await pm.next('returned')).userId);
      assert.equal(returns.size,ticket.players.length);
      assert.equal((await pm.next('finished')).failed,false);
    };
    await Promise.all(Array.from({length:count},(_,i)=>run(i)));
    const seconds=(performance.now()-start)/1000;
    const metrics=measure();measure=null;
    const stats=once(service,'message',{signal:AbortSignal.timeout(5000)});
    service.send('stats');
    const [lag]=await stats;
    assert.equal(completed+departures,count*4);
    assert.equal(briefings.length,count);
    if(scenario==='mixed')assert.equal(sources.size,Math.min(count,6));
    if(scenario==='fallback')assert.ok(takeovers>0);
    if(scenario==='disconnect')assert.equal(departures,count);
    const report={scenario,rooms:count,spacingMs:spacing,completed,departures,battles,takeovers,
      seconds,slowestBriefingMs:Math.max(...briefings),gameMiB:bytes/2**20,...metrics,...lag};
    console.log(JSON.stringify(report,(_,v)=>typeof v==='number'?Number(v.toFixed(2)):v));
  } finally {
    measure?.();
    for(const ws of sockets)ws.terminate();
    if(service.connected)service.disconnect();
    const kill=setTimeout(()=>service.kill(),8000);
    try {assert.equal((await stopped)[0],0);}finally{clearTimeout(kill);}
  }
}
if(process.argv[2]==='--listen' && process.send)await listen();
else await trial(Number(process.argv[2]||1),process.argv[3]||'client',Number(process.argv[4]||0));
