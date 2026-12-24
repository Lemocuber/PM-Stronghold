const assert=require('node:assert/strict');
// Exercise the UI and the real client simulator. Do not inject game actions,
// fast-forward the engine or change the roster. An empty board ends the match.
module.exports=async(p,pages,path,outcomes)=>{
  assert.equal(pages.length,1);
  await p.setViewportSize({width:960,height:540});
  await p.locator('.pm-bottom .pm-cta').click();
  let stage='',changed=Date.now(),reaction=false,sticker=false,combat=false;
  for(let ticks=0;ticks<530;ticks++){
    await p.waitForTimeout(550);
    const data=await p.evaluate(()=>{
      const s=window.__SP__.store.get(),m=s.match;
      const ui=document.querySelector('[data-testid="settle-team"]')?'team':
        document.querySelector('[data-testid="settle-self"]')?'self':m.public?.phase;
      return {ui,r:m.public?.round,lp:m.private?.lp,ready:m.private?.ready,sticker:!!document.querySelector('.pm-reaction'),
        records:JSON.parse(localStorage.getItem('sp.pref.stats')||'{}').records?.length};
    });
    const next=data.r+'-'+data.ui;
    if(stage!==next) {
      stage=next;changed=Date.now();console.log('Playing',stage,'LP',data.lp);
      if(data.ui==='team')await p.setViewportSize({width:1920,height:1080});
      if(['team','self'].includes(data.ui))await p.waitForTimeout(2400);
      if(['team','self','PREP','COMBAT'].includes(data.ui))
        await p.screenshot({path:path+'/round-'+stage+'.png'});
    }
    if(Date.now()-changed>85000) {
      await p.screenshot({path:path+'/stalled.png'});
      throw Error('Stalled in '+stage);
    }
    if(data.ui==='COMBAT') combat=true;
    if(data.ui==='team') {
      assert.ok(data.records>=1,'Local result recorded');
      assert.ok(combat && reaction,'Combat and PM stickers');
      assert.equal(outcomes.filter(e=>e.reason==='takeover').length,0);
      await p.locator('.settle__back').click({timeout:10000});
      await p.waitForFunction(()=>!document.querySelector('#app'));
      console.log('PASS full browser match, settlement, records, return');
      return;
    }
    if(data.sticker) reaction=true;
    const selectors=['.modal__actions button:last-child','.draft-confirm:enabled',
      '.dband:not(.is-taken):not(.is-off):not(.is-sel)','.spov__confirm:enabled',
      '.spcard.is-pickable:not(.is-taken)','.sintro','.settle__next'];
    if(data.ui==='PREP' && !data.ready) {
      if(!sticker) {
        await p.waitForSelector('.gm__corner .pm-sticker-key');
        await p.evaluate(()=>document.querySelector('.gm__corner .pm-sticker-key').click());
        await p.waitForSelector('.pm-stickers button',{timeout:10000});
        await p.screenshot({path:path+'/stickers.png'});
        await p.evaluate(()=>document.querySelector('.pm-stickers button').click());
        await p.waitForSelector('.pm-reaction',{timeout:10000});
        reaction=sticker=true;
        continue;
      }
      selectors.push('.readybtn:not(.is-on):enabled');
    }
    await p.evaluate(list=>{
      for(const selector of list) {
        const item=document.querySelector(selector);
        if(item && item.getBoundingClientRect().width){item.click();return;}
      }
      const pick=[...document.querySelectorAll('button:enabled')].find(b=>/^(Ready|Confirm squad|Confirm)$/.test(b.textContent.trim()));
      pick?.click();
    },selectors);
  }
  assert.fail('Did not complete the match');
};
