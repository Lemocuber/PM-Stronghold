// Read the projected hitboxes of the randomized board. All purchases, dragging,
// facing, ready actions and combat happen in the actual browser.
const assert=require('node:assert/strict');
async function prepare(p) {
  await p.route('**/js/screens/game.js',async route=>{
    const original=await route.fetch();
    const script=await original.text();
    const marker='  const prepCam = prepCamera(pub, myId);';
    assert.equal(script.split(marker).length,2);
    const readOnly='import {tileScreen as testTile} from "../ui/facingWheel.js";\n'+script.replace(marker,[
      '  globalThis.testPieces=()=>[...placeCtx.pieces.values()].map(entry=>{',
      '    const at=pieceTile(entry);',
      '    return {uid:entry.piece.uid,area:entry.area,ready:editable,',
      '      origin:at && testTile(view,at.row,at.col),',
      '      targets:boardTargets(placeCtx,entry.piece.uid).legal.map(([r,c])=>testTile(view,r,c)).filter(Boolean)};',
      '  });',marker
    ].join('\n'));
    await route.fulfill({response:original,body:readOnly});
  });
}
async function briefing(tab) {
  await tab.setViewportSize({width:960,height:540});
  await tab.locator('.pm-bottom .pm-cta').click();
  for(let i=0;i<165;i++) {
    const playing=await tab.evaluate(()=>{
      const match=window.__SP__.store.get().match;
      if(match.public?.phase==='PREP' && document.querySelector('.readybtn') && globalThis.testPieces)return true;
      for(const selector of ['.modal__actions button:last-child','.draft-confirm:enabled',
        '.dband:not(.is-taken):not(.is-off):not(.is-sel)','.spov__confirm:enabled',
        '.spcard.is-pickable:not(.is-taken)','.sintro']) {
        const item=document.querySelector(selector);
        if(item && item.getBoundingClientRect().width){item.click();return false;}
      }
      const pick=[...document.querySelectorAll('button:enabled')].find(b=>/^(Ready|Confirm squad|Confirm)$/.test(b.textContent.trim()));
      pick?.click();
      return false;
    });
    if(playing) {await tab.waitForTimeout(3200);return;}
    await tab.waitForTimeout(500);
  }
  throw Error('Did not enter preparation');
}
async function deploy(p,path) {
  await p.screenshot({path:path+'/deploy-shop.png'});
  let choice;
  for(const x of [453,564,672]) {
    for(let i=0;i<2;i++) {
      await p.mouse.click(x,471);await p.waitForTimeout(630);
      choice=await p.evaluate(()=>testPieces().find(entry=>entry.ready && entry.area==='hand' && entry.origin && entry.targets.length));
      if(choice)break;
    }
    if(choice)break;
  }
  await p.screenshot({path:path+'/deploy-hand.png'});
  assert.ok(choice,'Buying from the shop supplied a deployable unit');
  const {x,y,s}=choice.origin;
  console.log('Bought operator. Bench at',Math.round(x),Math.round(y),'tiles',choice.targets.length);
  await p.mouse.move(x,y-s*.3);
  await p.mouse.down();
  await p.mouse.move(x-40,y-s,{steps:6});
  await p.waitForTimeout(700);
  assert.equal(await p.locator('.gm.is-dragging').count(),1,'Pointer initiated drag');
  const legal=await p.evaluate(id=>testPieces().find(e=>e.uid===id).targets,choice.uid);
  const score=t=>Math.hypot(t.x-495,t.y-245);
  const tile=legal.sort((a,b)=>score(a)-score(b))[0];
  await p.mouse.move(tile.x,tile.y,{steps:10});
  await p.waitForTimeout(200);
  await p.screenshot({path:path+'/deploy-drag.png'});
  await p.mouse.up();
  await p.waitForSelector('.fwheel__dia',{timeout:5000});
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(250);
  await p.keyboard.press('Enter');
  await p.waitForFunction(id=>testPieces().some(e=>e.uid===id && e.area==='board'),choice.uid,{timeout:6000});
  await p.waitForTimeout(800);
  await p.screenshot({path:path+'/deploy-board.png'});
  console.log('PASS bench, drag, facing, server placement');
}
async function play(p,pages,path,outcomes) {
  try {
    await Promise.all(pages.map(briefing));
    await deploy(p,path);
    await Promise.all(pages.map(async tab=>{
      await tab.locator('.readybtn:not(.is-on):enabled').click();
      for(let n=0;n<24;n++){
        if(await tab.evaluate(()=>window.__SP__.store.get().match.public?.phase==='COMBAT'))return;
        await tab.evaluate(()=>document.querySelector('.modal__actions button:last-child')?.click());
        await tab.waitForTimeout(400);
      }
    }));
    await p.waitForFunction(()=>window.__SP__.store.get().match.public?.phase==='COMBAT');
    await p.waitForTimeout(4200);
    await p.screenshot({path:path+'/deploy-battle.png'});
    await p.waitForFunction(()=>window.__SP__.store.get().match.public?.round>=2,null,{timeout:75000});
    assert.equal(outcomes.filter(e=>e.reason==='takeover').length,0);
    console.log('PASS combat with a deployed unit and',pages.length,'seat(s) through round two');
  } catch(e) {
    await p.screenshot({path:path+'/deploy-error.png'});
    throw e;
  }
}
module.exports=play;
module.exports.prepare=prepare;
