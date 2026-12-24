// Private stdin/stdout link for the standalone test programs. No on-disk token.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { createInterface } from 'node:readline';
import { createPartyService } from '../server/party.mjs';
import { startPacket,begin } from '../server/peer.mjs';
if (process.stdout.isTTY || process.env.PM_NATIVE_FIXTURE!=='1') throw Error('Launch via surface.ps1');
const secret=randomBytes(32).toString('hex');
const service=createPartyService(secret);
service.server.listen(0,'127.0.0.1');
await once(service.server,'listening');
const base='ws://127.0.0.1:'+service.server.address().port;
let proxy,endpoint=base+'/play';
if(process.env.PM_NATIVE_TLS==='1') {
  const pipe=createInterface({input:process.stdin});
  const [line]=await once(pipe,'line');
  const {cert,key}=JSON.parse(line);
  proxy=createServer({cert,key});
  proxy.on('upgrade',(request,socket,head)=>{
    if(request.url!=='/play')return socket.destroy();
    service.server.emit('upgrade',request,socket,head);
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  endpoint='wss://127.0.0.1:'+proxy.address().port+'/play';
}
const packet=startPacket(1);
packet.code='NORTH';packet.name='Night Watch';
const pm=await begin(base+'/operate',secret,packet);
process.stdout.write(JSON.stringify({endpoint,roundId:packet.roundId,ticket:packet.players[0].ticket})+'\n');
process.stdin.once('end',()=>{pm.ws.terminate();proxy?.close();service.shutdown();});
process.stdin.resume();
