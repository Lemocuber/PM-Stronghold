// Local PM peer for browser review. The actual service still requires tickets on /play.
// Each browser gets only its own in-memory channel. No connection to a hosted service.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createPartyService} from '../server/party.mjs';
import {startPacket,begin,connect} from '../server/peer.mjs';
import {protocol} from '../server/control.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const mime={'.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript',
  '.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png',
  '.mp3':'audio/mpeg','.html':'text/html','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf'};
const nonce=()=>randomBytes(24).toString('hex');
export const policy="default-src 'none'; script-src 'self' 'unsafe-eval' 'sha256-1uYrcMBNGAkjmjp1bQXeaBtaR8wknxDwAOpSfYpywwc='; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; font-src 'self' data:; media-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
export async function preview(count=1,lang='en',port=0,onEvent=()=>{},mockMedia=null) {
  const key=randomBytes(32).toString('hex');
  const svc=createPartyService(key);
  svc.server.listen(0,'127.0.0.1');
  await once(svc.server,'listening');
  const base='ws://127.0.0.1:'+svc.server.address().port;
  const channels=new Map(),urls=[];
  const seed=startPacket(count);
  // Cross both the six-cell wheel and the twelve-item inventory boundary.
  if (count) for(let i=2;i<=13;i++) {
    const id='sticker'+i;
    seed.stickers.push({id,imageUrl:'https://example.org/'+id+'.png'});
    seed.players[0].stickerIds.push(id);
  }
  seed.name=lang==='zh'?'北境小队':'Night watch';
  seed.code='NORTH';
  const control=count?await begin(base+'/operate',key,seed):null;
  if(control) control.ws.on('message',x=>onEvent(-1,JSON.parse(x).type));
  const page=createServer(async(req,res)=>{
    const origin='http://127.0.0.1:'+page.address().port;
    function refuse(code) {res.writeHead(code);res.end();}
    if ('http://'+req.headers.host!==origin) return refuse(403);
    try {
      let path=decodeURIComponent(req.url.split('?')[0]).slice(1);
      if (req.method==='POST' && path==='sync') {
        const c=channels.get(req.headers['x-stronghold']);
        if (!c || req.headers.origin!==origin || req.headers['content-type']!=='application/json') return refuse(403);
        const chunks=[];let n=0;
        for await(const chunk of req) {n+=chunk.length;if(n>8*1024*1024)return refuse(413);chunks.push(chunk);}
        const payload=JSON.parse(Buffer.concat(chunks));
        for (const p of payload) {
          if (p.type==='boot') c.queue.unshift({type:'boot',media:!!mockMedia,offline:!count,lang,name:seed.name,code:seed.code,prefs:c.prefs});
          else if (p.type==='media' && mockMedia) {
            const info={source:p.source||'direct',total:789890627,done:0};
            if (p.op==='start') c.stage({type:'media',stage:'download',...info});
            if (p.op==='pause') c.stage({type:'media',stage:'choose',...info});
          }
          else if (p.type==='save') Object.assign(c.prefs,p.prefs);
          else if (p.type==='transfer') {
            if (p.text!==undefined)c.exchange.set(p.kind,p.text);
            const text=c.exchange.get(p.kind);
            c.queue.push({type:'transfer',seq:p.seq,status:p.text!==undefined?'saved':text?'loaded':'missing',file:'memory/'+p.kind+'.json',text});
          } else if (p.type==='art') continue;
          else if (!count && p.type==='return') c.queue.push({type:'end'});
          else if (['return','game','react','stickers'].includes(p.type))
            c.ws?.send(JSON.stringify(p));
        }
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(c.queue.splice(0,100)));
        return;
      }
      if (path.startsWith('/') || !['GET','HEAD'].includes(req.method) || /[\\:\x00]/.test(path) || path.split('/').some(s=>s.startsWith('.'))) return refuse(403);
      if (channels.has(path.slice(0,-1)) && path.endsWith('/')) path='index.html';
      else if (path==='index.html') return refuse(404);
      if(path.startsWith('media/')) path='assets/audio/'+path.slice(6).replace(/\.mp3$/,'')+'.mp3';
      const dir=path.startsWith('fonts/')||path.startsWith('assets/')?'build/media':'build/site';
      const buf=await readFile(resolve(root,dir,path));
      res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream',
        'Content-Security-Policy':policy,'Cache-Control':'no-store','Content-Length':buf.length,'Referrer-Policy':'no-referrer'});
      res.end(buf);
    } catch {refuse(404);}
  });
  page.listen(port,'127.0.0.1');
  await once(page,'listening');
  for(let i=0;i<Math.max(count,1);i++) {
    const id=nonce(),queue=[];
    urls.push('http://127.0.0.1:'+page.address().port+'/'+id+'/');
    const peer=count?await connect(base+'/play'):null;
    const prefs=process.env.PM_TEST_LOW?{'sp.pref.settings':JSON.stringify({quality:'low',muted:true,officialFx:'off'})}:{};
    const stage=p=>{
      queue.push(p);
      const percent=p.total?Math.floor(100*p.done/p.total):0;
      peer?.send({type:'media',stage:p.stage,percent});
    };
    channels.set(id,{queue,ws:peer?.ws,prefs,exchange:new Map(),stage});
    mockMedia?.(i,stage);
    if (peer) {
      peer.ws.on('message',raw=>{
        const p=JSON.parse(raw);
        onEvent(i,p.data?.t||p.type,p.data);
        queue.push(p);
        peer.next().catch(()=>{});
      });
      peer.send({type:'join',protocol,ticket:seed.players[i].ticket,roundId:seed.roundId});
      if (!mockMedia)peer.send({type:'media',stage:'ready',percent:100});
    }
  }
  if (count) await control.next('admitted');
  const close=()=>{
    page.close();page.closeAllConnections();control?.ws.terminate();
    for (const c of channels.values()) c.ws?.terminate();
    svc.shutdown();
  };
  return {urls,close};
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const count=Number(process.argv[2]??1);
  if (!Number.isInteger(count) || count<0 || count>4) throw Error('Use 0 for local settings or 1–4 players');
  const {urls,close}=await preview(count,process.argv[3]==='zh'?'zh':'en');
  console.log('One local browser tab per URL. Ctrl+C to close.');
  console.log(urls.join('\n'));
  process.once('SIGINT',close);process.once('SIGTERM',close);
}
