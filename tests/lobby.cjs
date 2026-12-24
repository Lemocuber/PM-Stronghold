// Muted local clients. All room choices go through the visible controls and
// the real Party service. The preview has no access to native PM artwork.
const assert=require('node:assert/strict');
const state=tab=>tab.evaluate(()=>window.__SP__.store.get().room);
const ready=tab=>tab.locator('.rs-go');
const loaded=tab=>tab.waitForSelector('.rs-go:enabled');
const layouts=new WeakMap();
async function expectSlots(tab,ids) {
  for(let tries=0;tries<60;tries++) {
    const slots=layouts.get(tab)||[];
    if (slots.length===ids.length && ids.every(id=>slots.some(s=>s.id===id))) {
      assert.ok(slots.every(s=>s.x>=0 && s.y>=0 && s.w>0 && s.h>0 && s.w<=220 && s.h<=220));
      return;
    }
    await tab.waitForTimeout(75);
  }
  assert.deepEqual(layouts.get(tab)?.map(s=>s.id),ids);
}
const capture=async(tab,path,name)=>{
  await tab.waitForTimeout(620);
  await tab.screenshot({path:path+'/'+name+'.png'});
};
const change=async(tab,fn)=>{
  const old=(await state(tab)).pm.generation;
  await fn();
  await tab.waitForFunction(g=>window.__SP__.store.get().room.pm.generation>g,old);
  await loaded(tab);
  return state(tab);
};
const version=async(tab,i)=>{
  await tab.getByTestId('room-version').click();
  await tab.locator('.verpick__pick').nth(i).click();
};
const portrait=async(tab,button)=>{
  await tab.getByTestId(button).click();
  const pick=tab.locator('.cardpick__op[data-char]:not([data-char=""])').first();
  const id=await pick.getAttribute('data-char');
  await pick.click();
  await tab.waitForFunction(id=>JSON.parse(localStorage.getItem('sp.pref.room.card'))===id,id);
  return id;
};
async function hub(p,path) {
  assert.equal(await p.locator('.hub-tile--key,.hub-entry,.reg-slabs,.lobby-pwa,[data-pm-art]').count(),0);
  const id=await portrait(p,'hub-card');
  await p.waitForSelector('.pm-card__face img');
  await capture(p,path,'hub');
  await p.reload({waitUntil:'domcontentloaded'});
  await p.waitForSelector('.pm-card__face img');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('sp.pref.room.card'))),id);
  await p.locator('.hub-db').click();
  await p.waitForSelector('.pdb__panel');
  await p.locator('.pdb-close').click();
  await p.locator('.lobby-sweep').click();
  await p.locator('.sw-back').click();
  await p.getByTestId('theme-screen-open').click();
  await p.waitForSelector('.tscr__item');
  assert.equal(await p.getByTestId('theme-screen-import').count(),0);
  await p.getByTestId('theme-screen-back').click();
  await p.getByTestId('hub-records').click();
  await p.locator('.st-back').click();
  await p.locator('.verchip').click();
  await p.locator('.verpick__pick[data-version=act2autochess]').click();
  await p.waitForSelector('.verchip[data-version=act2autochess][aria-busy=false]');
  await capture(p,path,'hub-early');
  await p.locator('.topbar__left > button').first().click();
  await p.waitForFunction(()=>!document.querySelector('#app'));
  console.log('PASS local portrait persistence, database, report, theme, statistics, season change and exit');
}

async function solo(a,path) {
  await a.locator('.rs-pill__diff').click();
  await a.locator('.rp-row[data-mode=mode_single_20]').click();
  await capture(a,path,'difficulty');
  const selected=await change(a,()=>a.locator('.proto .proto-start').click());
  assert.equal(selected.pm.selected,'mode_single_20');
  for (const mode of ['coop','solo']) {
    const room=await change(a,()=>a.locator('[data-sim='+mode+']').click());
    assert.equal(room.mode,mode);
    assert.equal(await a.locator('.rseat').count(),mode==='solo'?1:4);
  }
  const count=await a.evaluate(()=>window.__SP__.store.get().versions.length);
  const seen=new Set();
  for(let i=0;i<count;i++) {
    const current=await change(a,()=>version(a,i));
    seen.add(current.version||'act2autochess');
    console.log('version',current.version,'mode',current.pm.selected,'timed',current.pm.timed);
    if(current.pm.timed){
      await a.locator('.rs-pill__gear').click();
      const changed=await change(a,()=>a.getByTestId('room-solo-unlimited').click());
      assert.equal(!!changed.soloUnlimited,!current.soloUnlimited);
    }
    if(i===0) {
      await capture(a,path,'early');
      await a.locator('.rs-pill__diff').click();
      await a.locator('.proto-list .diff-card:not(.is-on)').first().click();
      const next=await change(a,()=>a.locator('.proto .proto-start').click());
      assert.notEqual(next.pm.selected,current.pm.selected);
    }
  }
  assert.equal(seen.size,6);
  await a.locator('.room-settings').click();
  await a.waitForSelector('.settings-modal');
  await capture(a,path,'settings');
  await a.keyboard.press('Escape');
  await a.locator('.stats-entry').click();
  await a.waitForSelector('.st-back');
  await capture(a,path,'records');
  console.log('PASS six revisions, difficulties, format, timer, stickers, settings and records');
}

async function multiplayer(pages,path) {
  const [a,b]=pages;
  const approve=tab=>tab.getByTestId('version-agree').click();
  assert.equal(await a.locator('.reg-switch,.specbar,.rseat__invite,.rseat__kick,.rseat__add').count(),0);
  assert.equal(await a.locator('.rseat__doc').first().innerText(),'#SH00');
  const id=await portrait(b,'seat-card-pick');
  await a.waitForFunction(id=>window.__SP__.store.get().room.seats[1].card===id,id);
  const selected='.rseat[data-pid=pm2] .seat__portrait';
  await a.waitForFunction(q=>document.querySelector(q)?.naturalWidth>0,selected);
  assert.equal(await a.locator(selected).getAttribute('src'),await b.locator(selected).getAttribute('src'));
  assert.equal(await a.locator('[data-pm-art="seat:1"]').count(),1);
  await ready(b).click();
  await a.waitForSelector('.rseat.is-ready');
  await capture(a,path,'ready');
  await ready(b).click();
  await a.waitForSelector('.rseat.is-ready',{state:'detached'});
  await ready(a).click();
  await b.waitForSelector('.rseat.is-ready');
  const propose=async()=>{
    await b.locator('.rs-pill__diff').click();
    await b.locator('.rp-row[data-difficulty=NORMAL]').click();
    await b.locator('.proto .proto-start').click();
    await a.waitForSelector('.vervote:visible');
  };
  // A non-first seat proposes a change. A rejection preserves confirmations.
  await propose();
  assert.equal((await state(a)).pm.ballot.kind,'mode');
  assert.ok(await ready(a).isDisabled());
  await capture(a,path,'difficulty-vote');
  await a.getByTestId('version-decline').click();
  await a.waitForSelector('.vervote',{state:'detached'});
  assert.equal((await state(a)).seats[0].ready,true);
  await a.getByTestId('loadout-open').click();
  await a.waitForSelector('.lo');
  await expectSlots(a,[]);
  await propose();
  await a.locator('.vervote--covered [data-testid=version-agree]').click();
  await a.keyboard.press('Escape');
  await a.waitForSelector('.lo',{state:'detached'});
  for (const tab of pages.slice(2)) await approve(tab);
  await a.waitForFunction(()=>window.__SP__.store.get().room.difficulty==='NORMAL');
  assert.ok((await state(a)).seats.every(s=>!s?.ready));
  await version(a,0);
  await b.waitForSelector('.vervote');
  await capture(b,path,'ballot');
  for (const tab of pages.slice(1)) await approve(tab);
  await a.waitForFunction(()=>window.__SP__.store.get().room.pm.generation===3);
  await Promise.all(pages.map(loaded));
  assert.equal((await state(a)).version,'act1autochess@V1_1');
  assert.equal((await state(a)).seats[1].card,id);
  await capture(a,path,'agreed');
  for (const tab of pages) await ready(tab).click();
  for (const tab of pages) await tab.waitForSelector('.stephead',{timeout:15000});
  await capture(a,path,'coop');
  await a.locator('.stephead__exit button').first().click();
  await a.waitForSelector('.exitm');
  await capture(a,path,'leave');
  await a.locator('.modal__actions button').last().click();
  await a.waitForFunction(()=>!document.getElementById('app'));
  await b.waitForFunction(()=>window.__SP__.store.get().match.public.players.some(p=>!p.connected));
  console.log('PASS portrait sync, ready toggle, mode and version votes, confirmations, game, PM return and surviving seats');
}

async function departure([a,b,c]) {
  const before=await state(a);
  await version(c,0);
  await a.waitForSelector('.vervote');
  await b.locator('.rs-exit').click();
  await b.waitForFunction(()=>!document.getElementById('app'));
  await a.waitForSelector('.vervote',{state:'detached'});
  await expectSlots(a,['seat:0','seat:2']);
  assert.equal((await state(a)).seats[1],null);
  assert.equal((await state(a)).version,before.version);
  assert.equal(await a.locator('[data-pid=pm3] .rseat__doc').innerText(),'#SH02');
  await version(c,0);
  assert.match(await a.locator('.vervote__players span').last().innerText(),/Rook 2/);
  await a.getByTestId('version-agree').click();
  await c.waitForFunction(()=>window.__SP__.store.get().room.version==='act1autochess@V1_1');
  console.log('PASS seat departure cancels a vote, remaining voters and artwork retain original seats');
}

module.exports=async(p,pages,path)=>{
  try {
    if(await p.evaluate(()=>window.party.offline))return await hub(p,path);
    await Promise.all(pages.map(loaded));
    const seats=pages.map((_,i)=>'seat:'+i);
    await expectSlots(p,seats);
    if(pages[1]) {
      await pages[1].locator('.pm-sticker-key').click();
      await pages[1].waitForSelector('.pm-stickers p');
      await pages[1].keyboard.press('Escape');
    }
    await p.locator('.pm-sticker-key').click();
    await p.waitForSelector('.pm-stickers button[aria-label=hello]');
    assert.equal(await p.locator('.pm-stickers button').count(),6);
    await p.locator('.ewheel__nav.is-next').click();
    await p.waitForSelector('.pm-stickers button[aria-label=sticker7]');
    await p.keyboard.press('ArrowRight');
    await p.waitForSelector('.pm-stickers button[aria-label=sticker13]');
    await expectSlots(p,[...seats,'sticker:sticker13']);
    await p.locator('.pm-stickers button').first().click();
    await Promise.all(pages.map(tab=>tab.waitForSelector('.pm-reaction')));
    await expectSlots(pages.at(-1),[...seats,'sticker:sticker13']);
    await capture(p,path,'reaction');
    if(pages.length===1)await solo(p,path);
    else if(pages.length===3)await departure(pages);
    else await multiplayer(pages,path);
  } catch(e) {
    for(const [i,tab] of pages.entries()) await tab.screenshot({path:path+'/error-'+pages.length+'-'+i+'.png'});
    throw e;
  }
};
module.exports.prepare=async tab=>{
  tab.on('request',req=>{
    if (req.method()!=='POST' || !req.url().endsWith('/sync'))return;
    for (const m of req.postDataJSON())if(m.type==='art')layouts.set(tab,m.slots);
  });
};
