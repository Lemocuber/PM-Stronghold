module.exports=async(p,pages,path)=>{
  for(const tab of pages) await tab.locator('.pm-bottom .pm-cta').click();
  for(const i of [1,2,3]){
    await p.waitForTimeout(3800);
    console.log('screen',i,(await p.locator('body').innerText()).slice(0,530));
    await p.screenshot({path:path+'/match'+i+'.png'});
  }
};
