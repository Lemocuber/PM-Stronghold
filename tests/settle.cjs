// Exercise the original results component at the native surface size and
// preview scale. The fixture never submits a score or mutates a profile.
const assert=require('node:assert/strict');
module.exports=async (p,pages,path)=>{
  await p.setViewportSize({width:1920,height:1080});
  await p.evaluate(async()=>{
    const {h,render}=await import('/vendor/preact.module.js');
    const {SettleFlow}=await import('/js/screens/settle.js');
    const room=window.__SP__.store.get().room;
    const res={players:[{playerId:'example',name:'Test',roundsPassed:4}],victory:false,
      roundsPassed:4,durationMs:233000,modeId:'mode_single_20',difficulty:room.difficulty};
    const panel=document.createElement('div');
    panel.className='app-root';
    panel.style.cssText='position:fixed;z-index:999;inset:0;';
    document.body.append(panel);
    render(h(SettleFlow,{res,content:room.content,myId:null,version:room.version,
      backLabel:window.party.text('stronghold.action.leave'),onBack:()=>{}}),panel);
  });
  await p.waitForSelector('.steam__rounds');
  await p.waitForTimeout(2100);
  const lang=await p.evaluate(()=>party.lang);
  for(const width of [1920,960]) {
    await p.setViewportSize({width,height:width*9/16});
    await p.waitForTimeout(400);
    const boxes=await p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const box=s=>[rect(s).left,rect(s).right];
      const tag=document.querySelector('.steam__tags .vertag__label');
      return {tags:box('.steam__tags'),rounds:box('.steam__rounds span'),date:box('.steam__when'),
        detail:box('.steam__detail'),back:box('.settle__back'),text:box('.settle__back span:last-child'),
        seasonFits:tag.scrollWidth<=tag.clientWidth+1};
    });
    const units=width/1920;
    await p.screenshot({path:path+'/result-layout-'+lang+'-'+width+'.png',clip:{x:0,y:884*units,width,height:196*units}});
    assert.ok(boxes.seasonFits,'Season is visible');
    assert.ok(boxes.tags[1]+16*units<boxes.rounds[0],'Tags clear the round counter');
    assert.ok(boxes.rounds[1]+16*units<boxes.date[0],'Rounds clear the date');
    assert.ok(boxes.date[1]<boxes.detail[0] && boxes.detail[1]<boxes.back[0]);
    assert.ok(boxes.text[1]<boxes.back[1]-75*units,'Return label avoids the painted edge');
    console.log('PASS',lang,'results layout at',width);
  }
};
