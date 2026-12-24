import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {test} from 'node:test';
import {createPartyService} from '../party.mjs';
import {begin,claim,connect,startPacket} from '../peer.mjs';
import {protocol,snapshot} from '../control.mjs';
import {versions} from '../content.mjs';

const key=()=>randomBytes(32).toString('hex');
async function fixture(t,opts={}) {
  const secret=key();
  const service=createPartyService(secret,opts);
  t.after(service.shutdown);
  service.server.listen(0,'127.0.0.1');
  await once(service.server,'listening');
  const base='ws://127.0.0.1:'+service.server.address().port;
  return {base,secret,service,play:base+'/play',control:base+'/operate'};
}
async function started(f,packet) {
  const pm=await begin(f.control,f.secret,packet);
  const peers=await Promise.all(packet.players.map((_,i)=>claim(f.play,packet,i)));
  assert.equal((await pm.next('admitted')).roundId,packet.roundId);
  let room;
  for(const [i,peer] of peers.entries()){
    const welcome=(await peer.next('game')).data;
    assert.equal(welcome.t,'welcome');
    assert.equal(welcome.playerId,'pm'+(i+1));
    assert.equal(welcome.versions.length,6);
    assert.ok(!('token' in welcome));
    // The preparation phase has finished for these synthetic players.
    const state=(await peer.next('game')).data;
    assert.equal(state.t,'room.state');
    assert.equal(state.version,versions.defaultId);
    assert.equal(state.seats.filter(Boolean).length,packet.players.length);
    assert.ok(!('hostId' in state) && !('spectators' in state));
    assert.ok(state.seats.filter(Boolean).every(s=>!s.isBot && !s.ready && !('content' in s)));
    assert.deepEqual(peer.welcome.names,state.seats.filter(Boolean).map(s=>s.name));
    if (!room) room=state;
    else assert.equal(room.code,state.code);
  }
  return {pm,peers,room,packet};
}
function act(peer,t,fields={},rid=1) { peer.send({type:'game',data:{t,rid,...fields}}); }
function confirm(peer,room) {act(peer,'pm.confirm',{ready:true,generation:room.pm.generation,cs:room.content.cs});}
async function until(peer,predicate,timeout=12000) {
  const end=performance.now()+timeout;
  for(;;) {
    const msg=await peer.next(null,Math.max(1,end-performance.now()));
    if(predicate(msg))return msg;
    assert.ok(msg.type!=='close' && msg.type!=='end','Unexpected close while awaiting a game frame');
    if(msg.data?.t==='error') assert.fail('Unexpected upstream rejection '+msg.data.code);
    assert.ok(performance.now()<end,'Frame timed out');
  }
}
async function game(peer,t,when=()=>true) {
  return (await until(peer,p=>p.type==='game' && p.data.t===t && when(p.data))).data;
}
async function returned(r,i,disconnect=false) {
  if(disconnect)r.peers[i].ws.terminate();
  else r.peers[i].send({type:'return'});
  const msg=await r.pm.next('returned');
  assert.equal(msg.userId,r.packet.players[i].userId);
  assert.equal(msg.roundId,r.packet.roundId);
}
async function finished(r,failed=false) {
  assert.deepEqual(await r.pm.next('finished'),{type:'finished',roundId:r.packet.roundId,failed});
}

test('PM authentication is checked during HTTP upgrade',async t=>{
  const f=await fixture(t);
  await assert.rejects(connect(f.control),/401/);
  await assert.rejects(connect(f.control,{secret:key()}),/401/);
  await assert.rejects(connect(f.base+'/other'),/404/);
  await assert.rejects(connect('ws://example.org/play'),/Invalid endpoint/);
  await assert.rejects(connect(f.play+'?ticket=bad'),/Invalid endpoint/);
  const player=await connect(f.play);
  player.send({type:'start'});
  assert.equal((await player.next('close')).code,1008);
});

test('reject malformed, incomplete or replayed control snapshots',async t=>{
  const f=await fixture(t);
  for(const mutate of [
    p=>p.mode='other',p=>p.controlVersion=1,p=>p.protocol++,p=>p.roundId='',p=>p.name='x'.repeat(41),
    p=>p.code='BAD.CODE',p=>p.players=[],p=>p.players=startPacket(5).players,
    p=>p.players[0].day=1.5,p=>p.players[1].ticket=p.players[0].ticket,
    p=>p.players[0].userId=p.players[1].userId,p=>p.players[1].shortId='',
    p=>p.players[0].ticket='A'.repeat(64),p=>delete p.players[0].bubbleUrl,
    p=>p.stickers.push(p.stickers[0]),p=>p.stickers[0].id='?',
    p=>p.players[1].stickerIds=['unlisted'],p=>p.players[0].stickerIds.push('hello'),
    p=>p.players[1].spriteUrl='file:///private',p=>p.players[0].bannerOpacity='1'
  ]) {
    const p=startPacket(2);mutate(p);
    assert.equal(snapshot(p),null);
    const pm=await connect(f.control,{secret:f.secret});
    pm.send(p);
    assert.equal((await pm.next('close')).code,1008);
  }
  const p=startPacket(1);
  const r=await started(f,p);
  await assert.rejects(begin(f.control,f.secret,p));
  await returned(r,0);await finished(r);
  await assert.rejects(begin(f.control,f.secret,p));
});

test('concurrent rooms with matching codes, one-use tickets and independent closures',async t=>{
  const f=await fixture(t);
  const a=startPacket(2),b=startPacket(1);
  a.name='';b.name='🎉'.repeat(20);
  const pm=await begin(f.control,f.secret,a);
  const r=await started(f,b);
  const first=await claim(f.play,a,0);
  for (const [roundId,ticket,version] of [
    [a.roundId,a.players[0].ticket,protocol],[a.roundId,b.players[0].ticket,protocol],
    [randomUUID(),a.players[1].ticket,protocol],[a.roundId,a.players[1].ticket,protocol+1]
  ]) {
    const peer=await connect(f.play);
    peer.send({type:'join',roundId,ticket,protocol:version});
    assert.equal((await peer.next('close')).code,1008);
  }
  const second=await claim(f.play,a,1);
  await pm.next('admitted');
  const group={pm,peers:[first,second],packet:a};
  await returned(group,0,true);
  await assert.rejects(claim(f.play,a,0));
  await returned(r,0);await finished(r);
  await returned(group,1);await finished(group);
  const next=await started(f,startPacket(1));
  await returned(next,0);await finished(next);
});

test('admission timeout, departure and early socket failure terminate every unclaimed seat',async t=>{
  const f=await fixture(t,{admission:220});
  for(const kind of ['timeout','departed','lost']) {
    const packet=startPacket(2);
    const pm=await begin(f.control,f.secret,packet);
    const peer=await claim(f.play,packet,0);
    if(kind==='departed')pm.send({type:kind,roundId:packet.roundId,userId:packet.players[1].userId});
    if(kind==='lost')peer.ws.terminate();
    await finished({pm,packet},true);
    await assert.rejects(claim(f.play,packet,1));
  }
});

test('losing PM control closes admitted sockets and cancels an active match',async t=>{
  const f=await fixture(t);
  const r=await started(f,startPacket(1));
  confirm(r.peers[0],r.room);
  await game(r.peers[0],'m.public');
  r.pm.ws.terminate();
  assert.equal((await until(r.peers[0],p=>p.type==='end')).failed,true);
  await assert.rejects(claim(f.play,r.packet,0));
});

test('PM sticker ownership, pagination, moderation of repeated reactions, and seat identity',async t=>{
  const f=await fixture(t);
  const packet=startPacket(2);
  packet.players[0].nickname='';
  for(let i=0;i<14;i++) {
    const id='greet_'+i;
    packet.stickers.push({id,imageUrl:'https://example.org/'+id+'.png'});
    packet.players[0].stickerIds.push(id);
  }
  const r=await started(f,packet);const [a,b]=r.peers;
  assert.equal(a.welcome.names[0],packet.players[0].shortId);
  assert.equal(a.welcome.stickers,15);assert.equal(b.welcome.stickers,0);
  b.send({type:'react',id:'hello',seat:0});
  a.send({type:'stickers',offset:12});
  const items=await a.next('stickers');
  assert.deepEqual(items.items.map(s=>s.id),['greet_11','greet_12','greet_13']);
  a.send({type:'react',id:'hello',seat:1});
  a.send({type:'react',id:'greet_0'});
  for(const client of [a,b]){
    const msg=await client.next('reaction');
    assert.equal(msg.id,'hello');assert.equal(msg.seat,0);
    act(client,'ping',{c:123});
    assert.equal((await client.next('game')).data.t,'pong');
  }
  await returned(r,0);await returned(r,1);await finished(r);
});

test('no identity override, bots, plugins, spectators, automation, chat, or resource handshake',async t=>{
  const f=await fixture(t);
  const r=await started(f,startPacket(1));
  const a=r.peers[0];
  for(const type of ['hello','room.bot','room.addBot','room.kick','room.start','room.create',
    'room.contentReady','room.plugins','room.watch','room.spectate','g.watch','g.emote','g.autoplay','g.test','g.leave','chat']) {
    act(a,type,{on:true,playerId:'pm2'});
    assert.equal((await game(a,'error')).code,'BAD_MSG');
  }
  act(a,'pm.confirm',{generation:1,cs:'unrecognized',ready:true});
  assert.equal((await game(a,'error')).code,'BAD_MSG');
  await returned(r,0);await finished(r);
});

test('unanimous revision and difficulty proposals invalidate confirmations and stale actions',async t=>{
  const f=await fixture(t,{ballot:500});
  const r=await started(f,startPacket(2));const [a,b]=r.peers;
  confirm(a,r.room);
  assert.equal((await game(b,'room.state')).seats[0].ready,true);
  const version=versions.ids[0];
  act(b,'pm.propose',{kind:'version',value:version,generation:1});
  let state=await game(a,'room.state',x=>!!x.pm.ballot);
  assert.deepEqual(state.pm.ballot.yes,[1]);
  act(a,'pm.vote',{agree:true,id:state.pm.ballot.id,generation:1});
  state=await game(b,'room.state',x=>x.pm.generation===2);
  assert.ok(state.seats.filter(Boolean).every(s=>!s.ready));
  assert.equal(state.content.cs,versions.csOf(version));
  confirm(b,r.room);
  await game(b,'error');
  const value=state.pm.modes.find(m=>m.id!==state.pm.selected).id;
  act(a,'pm.propose',{kind:'mode',value,generation:2});
  const vote=(await game(b,'room.state',x=>!!x.pm.ballot)).pm.ballot;
  act(b,'pm.vote',{agree:false,id:vote.id,generation:2});
  state=await game(b,'room.state',x=>!x.pm.ballot);
  assert.notEqual(state.pm.selected,value);
  act(b,'pm.propose',{kind:'mode',value,generation:2});
  await game(b,'room.state',x=>!!x.pm.ballot);
  await game(b,'room.state',x=>!x.pm.ballot);
  act(b,'pm.propose',{kind:'mode',value,generation:2});
  state=await game(b,'room.state',x=>!!x.pm.ballot);
  act(a,'pm.vote',{agree:true,id:state.pm.ballot.id,generation:2});
  assert.equal((await game(b,'room.state',x=>x.pm.generation===3)).pm.selected,value);
  await returned(r,1);await returned(r,0);await finished(r);
});

test('all six packaged revisions start with a human, using the actual match engine',async t=>{
  const f=await fixture(t);
  assert.equal(versions.ids.length,6);
  for(const value of versions.ids) {
    const r=await started(f,startPacket(1));
    const [a]=r.peers; let room=r.room;
    if(value!==versions.defaultId) {
      act(a,'pm.propose',{kind:'version',value,generation:room.pm.generation});
      room=await game(a,'room.state',s=>s.pm.generation>1);
    }
    assert.equal(room.content.cs,versions.csOf(value));
    confirm(a,room);
    const pub=await game(a,'m.public');
    assert.equal(pub.phase,'INFO_CHECK');
    assert.equal(pub.players.length,1);
    assert.equal(pub.players[0].playerId,'pm1');
    assert.ok(!pub.players[0].isBot);
    act(a,'g.infoReady',{setupRevision:pub.setupRevision});
    await game(a,'m.public',s=>s.phase==='BAND_DRAFT');
    await returned(r,0);await finished(r);
  }
});

test('four players, PM and gameplay exits, staggered returns and continued play',async t=>{
  const f=await fixture(t);
  const r=await started(f,startPacket(4));
  for(const peer of r.peers)confirm(peer,r.room);
  const last=r.peers[3];
  const info=await game(last,'m.public');
  assert.equal(info.players.length,4);
  const departed={type:'departed',roundId:r.packet.roundId,userId:r.packet.players[0].userId};
  r.pm.send(departed); r.pm.send(departed);
  assert.equal((await until(r.peers[0],p=>p.type==='end')).failed,false);
  await returned(r,1,true);
  await returned(r,2);
  act(last,'g.infoReady',{setupRevision:info.setupRevision});
  const later=await game(last,'m.public',s=>s.phase==='BAND_DRAFT');
  assert.equal(later.players.filter(s=>s.alive && s.connected).length,1);
  await returned(r,3);await finished(r);
});

test('real server re-simulation, settlement and result deadline without any bots',async t=>{
  // Shorten presentation and turn timers only. These are normal humans whose
  // boards stay empty. An unversioned report on this revision forces fallback.
  const f=await fixture(t,{results:500,hosts:{matchOptions:{timerScale:.004,combatSpeed:200}}});
  const r=await started(f,startPacket(2));
  let takeovers=0,settled=0;
  const drive=async(peer,i)=>{
    confirm(peer,r.room);
    const end=performance.now()+40000;
    while(performance.now()<end) {
      const p=await peer.next(null,10000);
      assert.equal(p.type,'game');
      const m=p.data;
      if(m.t==='error') assert.fail('Rejected '+m.code);
      if(m.t==='b.start' && m.authoritative) {
        const blank={killed:0,total:0,leaked:[],perfect:true,layerGains:{},coins:0,damageDealt:0,
          bossDamage:0,healingDone:0,deaths:0,unitsEnd:[]};
        act(peer,'b.result',{battleId:m.battleId,result:{reason:'forced',time:0,perPlayer:{['pm'+(i+1)]:blank}}});
      }
      if(m.t==='b.end' && m.reason==='takeover')takeovers++;
      if(m.t==='m.result') { assert.equal(m.victory,false);settled++;return; }
    }
    assert.fail('No settlement');
  };
  await Promise.all(r.peers.map(drive));
  assert.ok(takeovers>=2 && settled===2);
  await returned(r,0);
  await finished(r);
  assert.equal((await until(r.peers[1],p=>p.type==='end')).failed,false);
});

test('admission precedes media progress, holds setup, and preserves seats after exits',async t=>{
  const f=await fixture(t,{lobby:1000});
  const packet=startPacket(3);
  const pm=await begin(f.control,f.secret,packet);
  const peers=await Promise.all(packet.players.map((_,i)=>claim(f.play,packet,i,null,false)));
  const [a,b,c]=peers,r={pm,peers,packet};
  await pm.next('admitted');
  for(const p of peers)assert.equal((await p.next('progress')).seats.length,3);
  act(a,'pm.confirm',{ready:true,generation:1});
  a.send({type:'media',stage:'ready',percent:-1});
  a.send({type:'media',stage:'download',percent:41,seat:1,url:'invalid'});
  b.send({type:'media',stage:'ready',percent:100});
  c.send({type:'media',stage:'ready',percent:100});
  const p=await until(b,p=>p.type==='progress' && p.seats.slice(1).every(s=>s.stage==='ready') && p.seats[0].percent===41);
  assert.deepEqual(p.seats[0],{stage:'download',percent:41});
  await new Promise(resolve=>setTimeout(resolve,1100));
  await returned(r,0);
  const welcome=(await b.next('game')).data;
  assert.equal(welcome.playerId,'pm2');
  const state=await game(b,'room.state');
  assert.equal(state.seats[0],null);
  assert.equal(state.seats[1].playerId,'pm2');
  for (const peer of [b,c])confirm(peer,state);
  await game(b,'m.public');
  await returned(r,1);await returned(r,2);await finished(r);
});

test('media wait ends on timeout or lost control and never enters the lobby',async t=>{
  const f=await fixture(t,{preparation:220});
  for(const lost of [false,true]) {
    const packet=startPacket(1);
    const pm=await begin(f.control,f.secret,packet);
    const a=await claim(f.play,packet,0,null,false);
    await pm.next('admitted');
    if(lost)pm.ws.terminate();
    else await finished({pm,packet});
    assert.equal((await a.next('end')).failed,lost);
  }
});
