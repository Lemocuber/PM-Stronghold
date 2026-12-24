// Standalone Party contract test. Use only this project's service and synthetic seats.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {mode,protocol} from '../server/control.mjs';
import {createPartyService} from '../server/party.mjs';
import {begin,claim,startPacket} from '../server/peer.mjs';

const card=JSON.parse(readFileSync(new URL('../pm/catalog.json',import.meta.url)));
const manifest=readFileSync(new URL('../manifest.xml',import.meta.url),'utf8');

test('catalog matches the Stronghold client and service',()=>{
  assert.equal(card.provider,manifest.match(/<ID>([^<]+)<\/ID>/)?.[1]);
  assert.equal(card.id,mode);
  assert.equal(card.protocol,protocol);
  assert.deepEqual([card.min,card.max],[1,4]);
  assert.deepEqual(Object.keys(card).sort(),['description','id','image','max','min','name','protocol','provider','requiresClosedShop']);
});

for(const count of [1,4]) test('launch and release '+count+' seats',{timeout:45000},async t=>{
  const secret=randomBytes(32).toString('hex');
  const service=createPartyService(secret);
  t.after(service.shutdown);
  service.server.listen(0,'127.0.0.1');
  await once(service.server,'listening');
  const base='ws://127.0.0.1:'+service.server.address().port;
  const packet=startPacket(count);
  const {roundId}=packet;
  const control=await begin(base+'/operate',secret,packet);
  const peers=[];
  t.after(()=>{
    for(const peer of peers)peer.ws.terminate();
    control.ws.terminate();
  });
  for(let i=0;i<count;i++)peers.push(await claim(base+'/play',packet,i));
  assert.equal((await control.next('admitted')).roundId,roundId);
  for(const peer of peers) {
    assert.equal((await peer.next('game')).data.t,'welcome');
    const room=(await peer.next('game')).data;
    assert.equal(room.t,'room.state');
    assert.equal(room.seats.filter(Boolean).length,count);
    peer.send({type:'game',data:{t:'pm.confirm',generation:room.pm.generation,cs:room.content.cs,ready:true}});
  }
  for(const peer of peers) {
    let frame;
    do {
      frame=(await peer.next('game',15000)).data;
      assert.notEqual(frame.t,'error');
    } while(frame.t!=='m.public');
    assert.equal(frame.phase,'INFO_CHECK');
  }
  for(const [i,peer] of peers.entries()) {
    const {userId}=packet.players[i];
    if(i===1) {
      control.send({type:'departed',roundId,userId});
      let event;
      do { event=await peer.next(); } while(event.type==='game');
      assert.deepEqual(event,{type:'end',failed:false});
    } else {
      peer.send({type:'return'});
      assert.deepEqual(await control.next('returned'),{type:'returned',roundId,userId});
    }
  }
  assert.deepEqual(await control.next('finished'),{type:'finished',roundId,failed:false});
});
