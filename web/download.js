// This screen ships in the mod and runs before any media is available.
function speed(bytes) {
  if (!(bytes>0)) return '—';
  if (bytes<1000) return bytes+' B/s';
  if (bytes<1e6) return (bytes/1000).toFixed(1)+' KB/s';
  return (bytes/1e6).toFixed(2)+' MB/s';
}
function remaining(bytes,rate) {
  if (!(rate>0) || bytes<=0) return '—';
  const seconds=Math.ceil(bytes/rate), minutes=Math.floor(seconds/60);
  const pad=n=>String(n).padStart(2,'0');
  return (minutes>=60?Math.floor(minutes/60)+':':'')+pad(minutes%60)+':'+pad(seconds%60);
}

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
  root.className='pm-media rs__bg'+(party.offline?' dl-local':'');
  root.innerHTML=`
    <div class="dl-grid">
      <header><button class="dl-exit btn btn--ghost">‹ <span></span></button>
        <img src="/icons/app.svg" alt=""><strong>${tr('stronghold.name.full')}</strong><small></small></header>
      <div class="dl-stage brackets">
        <div class="dl-body">
          <div class="dl-tag"></div>
          <div class="dl-head"><h1 role="status"></h1><b></b></div>
          <div class="dl-meter"><i></i></div>
          <div class="dl-stats">
            <div><span>${tr('stronghold.media.received')}</span><b class="dl-size"></b></div>
            <div><span>${tr('stronghold.media.speed')}</span><b class="dl-speed"></b></div>
            <div><span>${tr('stronghold.media.time')}</span><b class="dl-eta"></b></div>
          </div>
          <div class="dl-info" role="alert"></div>
          <div class="dl-options">
            <div class="dl-pick">
              <button class="btn" data-route="direct">${tr('stronghold.media.direct')}</button>
              <button class="btn" data-route="proxy">gh-proxy.com</button>
            </div>
            <p class="dl-privacy">${tr('stronghold.media.proxy')}</p>
          </div>
          <div class="dl-actions">
            <button class="dl-start proto-start"><span class="proto-start__label"></span>
              <span class="proto-start__deco" aria-hidden="true"></span></button>
            <span class="dl-disk">${tr('stronghold.media.disk')}</span>
            <button class="dl-switch btn">${tr('stronghold.media.pause')}</button>
          </div>
        </div>
        <aside><div class="dl-tag">${tr('stronghold.name.squad')}</div><div class="dl-people"></div></aside>
      </div>
      <footer><span>${tr('stronghold.note.title')}</span><span>v0.4.2</span></footer>
    </div>`;
  document.body.append(root);
  const el=s=>root.querySelector(s);
  const start=el('.dl-start'), change=el('.dl-switch');
  const send=(op,fields)=>party.send({type:'media',op,...fields});
  let release, current={}, source='direct', rows=[], me, admitted=party.offline;
  const ready=new Promise(resolve=>{release=resolve;});
  el('header small').textContent=party.offline?'F6':party.name;
  el('aside').hidden=party.offline;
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
    el('.dl-privacy').style.visibility=source==='proxy'?'visible':'hidden';
    const size=mb(current.total-current.done);
    el('.dl-start .proto-start__label').textContent=current.stage==='error'?tr('stronghold.media.retry',size):
      current.done?tr('stronghold.media.resume',size):tr('stronghold.media.start',size);
  }
  for (const b of root.querySelectorAll('[data-route]')) b.onclick=()=>{source=b.dataset.route;options();};
  start.onclick=()=>{start.disabled=true;send('start',{source});};
  change.onclick=()=>{change.disabled=true;send('pause');};
  function finish() {
    if (current.stage!=='ready' || !admitted) return;
    root.remove();
    release();
  }
  function render(p) {
    const choosing=['choose','error'].includes(p.stage), busy=p.stage==='download';
    const progress=p.stage==='ready'?100:p.total?Math.min(99.99,p.done*100/p.total):0;
    current={...p,percent:Math.floor(progress)};
    el('.dl-exit span').textContent=tr(!party.offline?'stronghold.action.leave':
      busy?'stronghold.media.background':'stronghold.action.back');
    const tag=el('.dl-body .dl-tag');
    tag.hidden=!busy;
    tag.textContent=p.source==='proxy'?'gh-proxy.com':tr('stronghold.media.direct');
    el('h1').textContent=p.stage==='ready'?tr('stronghold.media.waiting'):stages[p.stage];
    el('.dl-head b').textContent=choosing && !p.done?'':current.percent+'%';
    el('.dl-meter').hidden=choosing && !p.done;
    el('.dl-meter i').style.width=progress+'%';
    el('.dl-info').hidden=!p.error;
    el('.dl-info').textContent=errors[p.error]||'';
    el('.dl-stats').hidden=!busy;
    if (busy) {
      el('.dl-size').textContent=(p.done/1e6).toFixed(1)+' / '+mb(p.total);
      el('.dl-speed').textContent=speed(p.bytesPerSecond);
      el('.dl-eta').textContent=remaining(p.total-p.done,p.bytesPerSecond);
    }
    root.classList.toggle('dl-error',!!p.error);
    el('.dl-options').hidden=start.hidden=el('.dl-disk').hidden=!choosing;
    el('.dl-actions').hidden=!busy && !choosing;
    change.hidden=!busy;
    if (choosing) {
      start.disabled=change.disabled=false;
      source=p.source;
      options();
    }
    team();
    finish();
  }
  render({stage:'checking'});
  send('open');
  return {ready,roster(p){me=p;team();},admitted(){if (!admitted) { admitted=true;finish(); }},
    update(p){if(p.type==='progress') { rows=p.seats;team(); } else render(p);}};
}
