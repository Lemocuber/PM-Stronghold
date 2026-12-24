// Dev smoke only. A real match starts and both synthetic seats return through PM.
import {readToken} from './control.mjs';
import {begin,claim,startPacket} from './peer.mjs';

let pm,step='configuration';
const clients=[];
try {
  const {PARTY_CONTROL_URL:control,PARTY_PLAY_URL:play,PARTY_SPKI_SHA256:pin}=process.env;
  if(!control || !play || new URL(control).pathname!=='/operate' || new URL(play).pathname==='/operate')
    throw Error();
  const secret=readToken(process.env.PARTY_TOKEN_FILE);
  const packet=startPacket(2);
  step='authenticated start';
  pm=await begin(control,secret,packet);
  step='admission';
  for (let i=0;i<2;i++)clients.push(await claim(play,packet,i,pin));
  if ((await pm.next('admitted')).roundId!==packet.roundId) throw Error();
  step='lobby';
  const rooms=[];
  for(const peer of clients) {
    const info=(await peer.next('game')).data;
    const room=(await peer.next('game')).data;
    if (info.t!=='welcome' || info.versions.length!==6 || room.t!=='room.state' ||
      room.seats.filter(Boolean).length!==2 || room.version!==info.versions.find(v=>v.default)?.id) throw Error();
    rooms.push(room);
  }
  step='confirmation';
  for(const [i,peer] of clients.entries()) {
    peer.send({type:'game',data:{t:'pm.confirm',generation:rooms[i].pm.generation,ready:true,cs:rooms[i].content.cs,rid:1}});
  }
  step='match engine';
  for(const peer of clients) {
    for(let limit=0;;limit++) {
      const data=(await peer.next('game',12000)).data;
      if (data.t==='error' || limit>30) throw Error();
      if (data.t==='m.public' && data.phase==='INFO_CHECK')break;
    }
  }
  step='individual returns';
  for (const [i,peer] of clients.entries()) {
    peer.send({type:'return'});
    const msg=await pm.next('returned');
    if(msg.userId!==packet.players[i].userId || msg.roundId!==packet.roundId) throw Error();
  }
  step='finish';
  const finish=await pm.next('finished');
  if(finish.failed!==false || finish.roundId!==packet.roundId) throw Error();
  console.log('PASS Stronghold control, tickets, two seats, latest revision, match and individual returns');
} catch {
  console.error('Stronghold smoke failed at '+step+'. Check service, route and private runtime settings.');
  process.exitCode=1;
} finally {
  for (const peer of clients)peer.ws.terminate();
  pm?.ws.terminate();
}
