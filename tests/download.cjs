// Use a real Party service, simulating only the loader's local disk and HTTP
// callbacks. No media requests may precede the release of the last seat.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const fs=require('node:fs');
(async()=>{
  const {preview}=await import('./preview.mjs');
  const b=await chromium.launch({args:['--mute-audio']});
  const dir='build/checks';
  fs.mkdirSync(dir,{recursive:true});
  try {
    for(const [count,lang] of [[2,'en'],[0,'zh']]) {
      const media=new Map();
      const {urls,close}=await preview(count,lang,0,()=>{},(seat,send)=>media.set(seat,send));
      const tabs=[];
      const errors=[],early=[];
      try {
        const status=(stage,fields={})=>({type:'media',stage,source:'direct',total:789890627,done:0,...fields});
        let prepared=false;
        for (const [i,url] of urls.entries()) {
          const p=await b.newPage({viewport:{width:1440,height:810}});
          tabs.push(p);
          p.on('pageerror',e=>errors.push(e.message));
          p.on('request',r=>{if (!prepared && /^\/(fonts|assets|media)\//.test(new URL(r.url()).pathname)) early.push(r.url());});
          p.setDefaultTimeout(10000);
          await p.goto(url);
          await p.waitForSelector('.dl-head');
          media.get(i)(status('choose'));
          await p.waitForSelector('.dl-start');
        }
        const [p,q]=tabs;
        const push=(i,...args)=>media.get(i)(status(...args));
        assert.equal(await p.locator('.dl-options input').count(),0);
        assert.match(await p.locator('.dl-start').textContent(),/789\.9 MB/);
        assert.equal(await p.locator('.dl-privacy').isVisible(),false);
        assert.equal(await p.locator('aside').isVisible(),!!q);
        await p.locator('[data-route=proxy]').click();
        assert.equal(await p.locator('.dl-privacy').isVisible(),true);
        await p.screenshot({path:dir+'/media-'+lang+'.png'});
        await p.locator('.dl-start').click();
        await p.waitForSelector('.dl-switch');
        const active={source:'proxy',done:370000000,bytesPerSecond:2500000};
        const eta=value=>p.waitForFunction(v=>document.querySelector('.dl-eta')?.textContent===v,value);
        await eta('—');
        push(0,'download',active);
        await eta('02:48');
        assert.equal(await p.locator('.dl-disk').isVisible(),false);
        assert.equal(await p.locator('.dl-speed').textContent(),'2.50 MB/s');
        assert.equal(await p.locator('.dl-size').textContent(),'370.0 / 789.9 MB');
        assert.equal(await p.locator('.dl-exit span').textContent(),q?'Return to Party':'后台下载');
        await p.waitForFunction(()=>document.querySelector('.dl-meter i').offsetWidth>0.46*document.querySelector('.dl-meter').offsetWidth);
        await p.screenshot({path:dir+'/media-active-'+lang+'.png'});
        if (!q) {
          await p.locator('.dl-exit').click();
          await p.waitForSelector('.pm-media',{state:'detached'});
          await p.reload();
          await p.waitForSelector('.dl-head');
        }
        push(0,'download',{...active,bytesPerSecond:100000});
        await eta('1:09:59');
        assert.equal(await p.locator('.dl-speed').textContent(),'100.0 KB/s');
        push(0,'download',{...active,bytesPerSecond:0});
        await eta('—');
        assert.equal(await p.locator('.dl-speed').textContent(),'—');
        await p.locator('.dl-switch').click();
        await p.waitForSelector('.dl-start');
        push(0,'choose',active);
        await p.waitForFunction(()=>document.querySelector('.dl-start').textContent.includes('419.9 MB'));
        assert.equal(await p.locator('.dl-stats').isVisible(),false);
        assert.equal(await p.locator('.dl-head b').textContent(),'46%');
        await p.locator('[data-route=direct]').click();
        await p.locator('.dl-start').click();
        await p.waitForSelector('.dl-switch');
        push(0,'error',{error:'integrity'});
        await p.waitForSelector('.dl-error');
        await p.locator('.dl-start').click();
        await p.waitForSelector('.dl-switch');
        if (q) {
          push(0,'ready');
          push(1,'download',{done:570000000});
          await p.waitForFunction(()=>document.querySelector('.dl-people')?.textContent.includes('72%'));
          await p.waitForFunction(()=>document.querySelector('.dl-meter i').offsetWidth===document.querySelector('.dl-meter').offsetWidth);
          await p.screenshot({path:dir+'/media-wait.png'});
          assert.equal(await p.locator('.room-screen, .lobby-hub').count(),0);
        }
        prepared=true;
        push(count?1:0,'ready');
        await p.waitForSelector('.room-screen, .lobby-hub');
        if (q) await q.waitForSelector('.room-screen, .lobby-hub');
        await p.locator('.room-settings, .lobby-settings').last().click();
        await p.locator('[data-settings-tab=audio]').click();
        const voices=p.locator('[data-testid=voice-lang] button');
        assert.equal(await voices.count(),2);
        assert.equal(await p.locator('[data-testid=voice-lang] [aria-checked=true]').textContent(),count?'English':'中文');
        const sanitized=await p.evaluate(async()=>{
          const {sanitizeSettings}=await import('/js/ui/gameLogic/settings.js');
          const {voiceLangFor}=await import('/js/voicePrefs.js');
          const s=sanitizeSettings({voiceNative:true,voiceLang:'jp',
            voiceOverrides:{char_1_a:'native',char_2_a:'kr',char_3_a:'en'}});
          const audio={voiceEn:{char_3_a:{skill:['test']}}};
          return [s.voiceNative,s.voiceLang,s.voiceOverrides,
            voiceLangFor('char_1_a','en',s.voiceOverrides,{audio,native:true}),
            voiceLangFor('char_3_a','cn',s.voiceOverrides,{audio,native:true})];
        });
        assert.deepEqual(sanitized,[false,'cn',{char_3_a:'en'},'cn','en']);
        assert.equal(await p.locator('[data-testid=voice-native]').count(),0);
        assert.deepEqual(await voices.allTextContents(),['中文','English']);
        for(const voice of [voices.last(),voices.first(),voices.last()]) {
          await voice.click();
          await p.waitForFunction(text=>document.querySelector('[data-testid=voice-lang] [aria-checked=true]')?.textContent===text,
            await voice.textContent());
          assert.equal(await p.locator('.pm-media').count(),0);
        }
        assert.deepEqual(early,[]);
        assert.deepEqual(errors,[]);
        console.log('PASS',lang,count,'seats, source, speed, ETA, stall, pause, retry, ready and voice selection');
      } finally {for(const p of tabs)await p.close();close();}
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
