// Loopback tests, hosted smoke and development bots only. Never log frames.
import { randomBytes, randomUUID, createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { isIP } from 'node:net';
import { checkServerIdentity } from 'node:tls';
import { WebSocket } from 'ws';
import { mode, protocol } from './control.mjs';

export function startPacket(count=3) {
  return {type:'start',mode,protocol,controlVersion:2,roundId:randomUUID(),name:'周末小队',
    code:'Harbor_Night-02',stickers:[{id:'hello',imageUrl:'https://example.org/hello.png'}],
    players:Array.from({length:count},(_,i) => ({
      userId:randomUUID(),shortId:'SH0'+i,nickname:i ? 'Rook '+i : '小林',day:i+1,
      spriteUrl:'',bannerUrl:'',...(i ? {} : {bannerOpacity:0.8}),dialogColor:'default',
      bubbleX:0,bubbleY:0,equippedSkinId:'default',equippedBannerId:'',equippedBubbleId:'default',
      bubbleUrl:'',bubbleOpacity:1,stickerIds:i ? [] : ['hello'],ticket:randomBytes(32).toString('hex')
    }))};
}

export function transport(address,pin) {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g,'');
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'wss:' || url.protocol === 'ws:' && ['localhost','127.0.0.1','::1'].includes(host)))
    throw Error('Invalid endpoint');
  if (url.protocol === 'wss:' && isIP(host) && !pin) throw Error('IP requires pin');
  const options = { handshakeTimeout:10000, perMessageDeflate:false, autoSelectFamilyAttemptTimeout:1500 };
  if (pin) options.checkServerIdentity = (name,cert) => {
    const error = checkServerIdentity(name,cert);
    if (error) return error;
    const der = new X509Certificate(cert.raw).publicKey.export({type:'spki',format:'der'});
    if (createHash('sha256').update(der).digest('base64') !== pin) return Error('Pin mismatch');
  };
  return options;
}

export async function connect(url,{pin,secret}={}) {
  const options = transport(url,pin);
  if (secret) options.headers = {Authorization:'Bearer '+secret};
  const ws = new WebSocket(url,options);
  const inbox = [];
  let wake;
  const push = p => { inbox.push(p); wake?.(); };
  ws.on('error',() => {});
  ws.on('close',code => push({type:'close',code}));
  ws.on('message',(bytes,binary) => {
    if (binary || url.endsWith('/operate') && bytes.length > 2048) return ws.terminate();
    try { push(JSON.parse(bytes.toString())); } catch { ws.terminate(); }
  });
  await once(ws,'open');
  async function next(type,timeout=6000) {
    const deadline = performance.now()+timeout;
    for (;;) {
      if (!inbox.length) {
        let timer;
        try {
          await new Promise((resolve,reject) => {
            wake = resolve;
            timer = setTimeout(() => reject(Error('Timeout waiting for '+type)),deadline-performance.now());
          });
        } finally { clearTimeout(timer); wake = null; }
      }
      const p = inbox.shift();
      if (!type || p.type === type) return p;
      if (p.type !== 'progress') throw Error('Unexpected frame before '+type);
    }
  }
  return {ws, next, send:p => ws.send(JSON.stringify(p))};
}

export async function begin(url,secret,packet) {
  const pm = await connect(url,{secret});
  pm.send(packet);
  try {
    if ((await pm.next('started')).roundId !== packet.roundId) throw Error('Wrong round');
    return pm;
  } catch (e) { pm.ws.terminate(); throw e; }
}

export async function claim(url,p,i,pin,prepared=true) {
  const client = await connect(url,{pin});
  client.send({type:'join',protocol,roundId:p.roundId,ticket:p.players[i].ticket});
  try {
    const welcome = await client.next('welcome');
    if (welcome.you !== i || p.players.some(s => JSON.stringify(welcome).includes(s.ticket)))
      throw Error('Wrong seat');
    if (prepared) client.send({type:'media',stage:'ready',percent:100});
    return {...client,welcome};
  } catch (e) { client.ws.terminate(); throw e; }
}
