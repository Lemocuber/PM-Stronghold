// Everything on this screen ships in the mod. The renderer and the resource
// fonts are loaded only after local verification and Party preparation.
export function mediaScreen(party) {
  const tr=party.text, mb=n=>(n/1e6).toFixed(1)+' MB';
  const stages={
    checking:tr('stronghold.media.check'),choose:tr('stronghold.media.choose'),
    download:tr('stronghold.media.active'),error:tr('stronghold.media.failed'),
    ready:tr('stronghold.name.ready')
  };
  const errors={storage:tr('stronghold.media.storage'),network:tr('stronghold.media.network'),
    integrity:tr('stronghold.media.integrity')};
  const root=document.createElement('section');
  root.className='pm-media';
  root.innerHTML=`
    <div class="dl-grid">
      <header><button class="dl-exit">← &nbsp; ${tr(party.offline?'stronghold.action.back':'stronghold.action.leave')}</button>
        <strong>${tr('stronghold.name.full')}</strong><small></small></header>
      <div class="dl-stage">
        <div class="dl-body">
          <div class="dl-tag">${tr('stronghold.media.files')}</div>
          <div class="dl-head"><h1></h1><b></b></div>
          <div class="dl-meter"><i></i></div>
          <div class="dl-info" role="status"></div>
          <div class="dl-options">
            <div class="dl-pick">
              <button data-route="direct">${tr('stronghold.media.direct')}</button>
              <button data-route="proxy">gh-proxy.com</button>
            </div>
            <p class="dl-privacy"></p>
            <label><input type="checkbox"><span></span></label>
          </div>
          <div class="dl-actions">
            <button class="dl-start"></button><button class="dl-switch">${tr('stronghold.media.switch')}</button>
          </div>
        </div>
        <aside><div class="dl-tag"></div><div class="dl-people"></div><p></p></aside>
      </div>
      <footer><span>${tr('stronghold.note.title')}</span><span>v0.4.2</span></footer>
    </div>`;
  document.body.append(root);
  const el=s=>root.querySelector(s), check=el('input');
  const start=el('.dl-start'), change=el('.dl-switch');
  const send=(op,fields)=>party.send({type:'media',op,...fields});
  let release, current={}, source='direct', rows=[], me, booted=false, admitted=party.offline, extra=false;
  const ready=new Promise(resolve=>{release=resolve;});
  el('header small').textContent=party.offline?tr('stronghold.name.offline'):party.name;
  el('aside .dl-tag').textContent=tr(party.offline?'stronghold.name.offline':'stronghold.name.squad');
  el('aside p').textContent=tr(party.offline?'stronghold.media.local':'stronghold.media.wait');
  el('.dl-exit').onclick=party.exit;
  function team() {
    if (!me) return;
    el('.dl-people').replaceChildren();
    me.names.forEach((name,i)=>{
      const state=i===me.you?current:rows[i];
      if (state===null) return;
      const row=document.createElement('div');
      const title=document.createElement('strong'), label=document.createElement('span');
      title.textContent=name+(me.you===i?' · '+tr('stronghold.name.me'):'');
      const stage=state?.stage;
      label.textContent=stage==='download'?stages.download+' '+state.percent+'%':
        stage==='choose'?tr('stronghold.media.selection'):stages[stage]||stages.checking;
      row.className=stage||'';
      row.append(title,label);
      el('.dl-people').append(row);
    });
  }
  function options() {
    for (const b of root.querySelectorAll('[data-route]'))
      b.setAttribute('aria-pressed',String(b.dataset.route===source));
    el('.dl-privacy').textContent=tr(source==='proxy'?'stronghold.media.proxy':'stronghold.media.github');
    const bytes=current.core+(check.checked?current.optional:0);
    start.textContent=bytes?tr(current.stage==='error'?'stronghold.media.retry':'stronghold.media.start',mb(bytes))
      :tr('stronghold.media.continue');
  }
  for (const b of root.querySelectorAll('[data-route]')) b.onclick=()=>{source=b.dataset.route;options();};
  check.onchange=options;
  start.onclick=()=>{start.disabled=true;send('start',{source,english:check.checked});};
  change.onclick=()=>{change.disabled=true;send('pause');};
  function finish() {
    if (current.stage!=='ready' || !admitted) return;
    root.hidden=true;
    party.english=current.english;
    if (extra && party.english) extra();
    extra=false;
    if (!booted) { booted=true;release(); }
  }
  function render(p) {
    const choosing=['choose','error'].includes(p.stage), busy=p.stage==='download';
    current={...p,percent:p.stage==='ready'?100:p.total?Math.min(99,Math.floor(p.done*100/p.total)):0};
    el('h1').textContent=p.stage==='ready'?tr('stronghold.media.waiting'):stages[p.stage];
    el('.dl-head b').textContent=choosing?'':current.percent+'%';
    el('.dl-meter i').style.width=current.percent+'%';
    el('.dl-info').textContent=p.error?errors[p.error]:busy?
      mb(p.done)+' / '+mb(p.total)+'   ·   '+(p.source==='proxy'?'gh-proxy.com':'GitHub'):
      tr(choosing?'stronghold.media.hint':p.stage==='ready'?'stronghold.media.done':'stronghold.media.resume');
    root.classList.toggle('dl-error',!!p.error);
    el('.dl-options').hidden=start.hidden=!choosing;
    change.hidden=!busy;
    start.disabled=change.disabled=false;
    if (choosing) {
      source=p.source;
      check.checked=p.english;
      el('label').hidden=!p.optional;
      el('label span').textContent=tr('stronghold.media.english',mb(p.optional));
      options();
    }
    team();
    finish();
  }
  render({stage:'checking'});
  send('open');
  return {ready,roster(p){me=p;team();},admitted(){admitted=true;finish();},
    extra(select){
      if (booted && !party.english && !extra) {
        extra=select;
        render({stage:'checking'});
        root.hidden=false;
        send('english');
      }
    },
    update(p){if(p.type==='progress') { rows=p.seats;team(); } else render(p);}};
}
