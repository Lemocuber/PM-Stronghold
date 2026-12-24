const assert=require('node:assert/strict');
module.exports=async(p,pages,path)=>{
  const [a,b]=pages;
  const state=tab=>tab.evaluate(()=>window.__SP__.store.get().room);
  const ready=tab=>tab.locator('.pm-bottom .pm-cta');
  await a.locator('.pm-sticker-key').click();
  await a.locator('.pm-stickers button').first().click();
  await a.waitForSelector('.pm-reaction');
  await a.screenshot({path:path+'/reaction.png'});
  if(b) {
    await b.waitForSelector('.pm-reaction');
    await a.locator('.pm-hero').click();
    await a.locator('.pm-options button').last().click();
    await b.waitForSelector('.pm-vote');
    await b.waitForTimeout(700);
    await b.screenshot({path:path+'/ballot.png'});
    for (const tab of pages.slice(1)) await tab.locator('.pm-vote .pm-cta').click();
    await a.waitForFunction(()=>window.__SP__.store.get().room.pm.generation===2);
    await a.waitForFunction(()=>!document.querySelector('.pm-bottom .pm-cta').disabled);
    await b.waitForFunction(()=>!document.querySelector('.pm-bottom .pm-cta').disabled);
    const current=await state(a);
    console.log('agreed',current.version);
    await a.screenshot({path:path+'/agreed.png'});
    await ready(b).click();
    await a.waitForSelector('.pm-lock.ok');
    for(const tab of pages)if(tab!==b)await ready(tab).click();
    for(const tab of pages)await tab.waitForSelector('.stephead',{timeout:15000});
    await a.waitForTimeout(800);
    await a.screenshot({path:path+'/coop.png'});
    await a.locator('.stephead__exit button').first().click();
    await a.waitForSelector('.exitm');
    await a.waitForTimeout(550);
    await a.screenshot({path:path+'/leave.png'});
    await a.locator('.modal__actions button').last().click();
    await a.waitForFunction(()=>!document.getElementById('app'));
    await b.waitForFunction(()=>window.__SP__.store.get().match.public.players.some(p=>!p.connected));
    console.log('PASS vote, confirmations, game, PM return, surviving player');
  } else {
    await a.locator('.pm-mode').click();
    await a.screenshot({path:path+'/difficulty.png'});
    await a.locator('.pm-options button').last().click();
    await a.waitForFunction(()=>window.__SP__.store.get().room.pm.generation===2);
    assert.equal((await state(a)).pm.selected,'mode_single_20');
    const count=await a.evaluate(()=>window.__SP__.store.get().versions.length);
    for(let i=count-1;i>=0;i--) {
      const old=(await state(a)).pm.generation;
      await a.locator('.pm-hero').click();
      await a.locator('.pm-options button').nth(i).click();
      await a.waitForFunction(g=>window.__SP__.store.get().room.pm.generation>g,old);
      await a.waitForFunction(()=>!document.querySelector('.pm-bottom .pm-cta').disabled);
      const current=await state(a);
      console.log('version',current.version,'mode',current.pm.selected,'timed',current.pm.timed);
      await a.waitForTimeout(280);
      assert.equal(await a.locator('.pm-error').count(),0);
      if(i===count-1)await a.screenshot({path:path+'/early.png'});
    }
    await a.locator('.pm-tools button').last().click();
    await a.waitForSelector('.settings-modal');
    await a.screenshot({path:path+'/settings.png'});
    await a.keyboard.press('Escape');
    await a.locator('.pm-bottom .pm-box').last().click();
    await a.waitForTimeout(900);
    await a.screenshot({path:path+'/records.png'});
    console.log('PASS six revisions, difficulty, stickers, settings, records');
  }
};
