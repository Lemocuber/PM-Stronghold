const {chromium}=require('playwright-core');
const fs=require('fs');
(async()=>{
  const {preview}=await import('./preview.mjs');
  const b=await chromium.launch({args:['--enable-unsafe-swiftshader','--mute-audio']});
  const path='build/checks';
  const act=process.argv[4]?require('../'+process.argv[4]):null;
  const outcomes=[];
  fs.mkdirSync(path,{recursive:true});
  const {urls,close}=await preview(Number(process.argv[2]??1),process.argv[3]??'en',0,(i,t,d)=>{
    if(t==='b.end')outcomes.push({seat:i,reason:d.reason});
    if(i<=0 && t!=='pong')console.log(i,t,d?.phase||'',d?.code||'');
  });
  try{
    const pages=[],errors=[];
    for(const url of urls){
      const p=await b.newPage({viewport:{width:1440,height:810}});
      pages.push(p);
      p.on('pageerror',e=>{ errors.push(e);console.log('error',e.stack?.slice(0,560)); });
      p.on('response',r=>{if(r.status()>=400)console.log('status',r.status(),new URL(r.url()).pathname)});
      p.on('console',m=>{if(['error','warning'].includes(m.type()))console.log('browser',m.text().slice(0,245))});
      p.setDefaultTimeout(20000);
      await act?.prepare?.(p);
      await p.goto(url,{waitUntil:'domcontentloaded'});
    }
    const p=pages[0];
    await p.waitForSelector('.room-screen, .lobby-hub',{timeout:28000});
    await p.waitForTimeout(2400);
    console.log('UI:',(await p.locator('body').innerText()).slice(0,290));
    await p.screenshot({path:path+'/lobby.png'});
    if(act && p)await act(p,pages,path,outcomes);
    if(errors.length)throw errors[0];
  } finally {await b.close();close();}
})().catch(e=>{console.error(e); process.exitCode=1});
