// Only the preview's disposable memory-backed profile and transfer slots are used.
const assert=require('node:assert/strict');
module.exports=async(p,pages,path)=>{
  const slot=id=>p.getByTestId(id);
  const open=async()=>{
    await p.locator('.room-loadout, .lobby-loadout').first().click();
    await p.locator('[data-testid="loadout-ownership"]:visible,[data-tab="ownership"]:visible').first().click();
    await p.waitForSelector('button.own-card');
  };
  try {
    await open();
    const first=p.locator('button.own-card').first();
    const id=await first.getAttribute('data-chess');
    const entry=p.locator('button.own-card[data-chess="'+id+'"]');
    assert.equal(await entry.getAttribute('aria-checked'),'true');
    await first.click();
    await p.waitForSelector('button.own-card.is-off');
    await slot('ownership-export').click();
    const text=await slot('loadout-io-text').inputValue();
    const expected=JSON.parse(text);
    await slot('loadout-io-download').click();
    await p.waitForSelector('.pm-profile-error');
    assert.match(await p.locator('.pm-profile-error').innerText(),/memory\/ownership.json/);
    await p.screenshot({path:path+'/profile-export.png'});
    await p.keyboard.press('Escape');
    await entry.click();
    await p.waitForSelector('button.own-card.is-off',{state:'detached'});
    await slot('ownership-import').click();
    await slot('loadout-io-pick').click();
    await p.waitForFunction(()=>document.querySelector('.lo-io__text')?.value.trim());
    assert.deepEqual(JSON.parse(await slot('loadout-io-text').inputValue()),expected);
    await slot('loadout-io-apply').click();
    await p.waitForSelector('button.own-card.is-off');
    await p.waitForTimeout(600);
    await p.reload({waitUntil:'domcontentloaded'});
    await open();
    await p.waitForSelector('button.own-card.is-off');
    assert.equal(await entry.getAttribute('aria-checked'),'false');
    await p.screenshot({path:path+'/profile-reloaded.png'});
    console.log('PASS ownership toggle, JSON export/import and profile reload');
  } catch(e) {
    await p.screenshot({path:path+'/profile-error.png'});
    throw e;
  }
};
