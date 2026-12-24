import { useState,useEffect } from '/vendor/hooks.module.js';
import { store,useStore } from '/js/store.js';
import { html,Icon } from '/js/ui/components.js';
import { net } from '/js/net.js';
import { contentSet } from '/js/content.js';
import { openLoadout } from '/js/ui/loadoutSync.js';
import { openStats } from '/js/screens/stats.js';
import { openGuide } from '/js/ui/guide.js';
import { SettingsModal } from '/js/ui/settings.js';
import { inPeriodOrder,shownVersion,versionLabel,DEFAULT_VERSION,setLobbyVersion } from '/js/versions.js';
import { toastError } from '/js/ui/toasts.js';
import { StickerButton } from '/stickers.js';

const party=window.party,tr=party.text;
const difficulty={FUNNY:'stronghold.name.easy',NORMAL:'stronghold.name.normal',HARD:'stronghold.name.hard',ABYSS:'stronghold.name.abyss',FAST:'stronghold.name.fast'};
function modeLabel(mode) {
  const level=mode?.id.match(/^mode_single_(\d+)$/);
  return level ? tr('stronghold.name.level',level[1]) : tr(difficulty[mode?.difficulty]||'stronghold.name.easy');
}
function Gear() {
  return html`<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <circle cx="12" cy="12" r="3.5"/><path d="M10 2h4l.6 2.6 2.3 1.3 2.6-.8 2 3.5-2 1.8v3.1l2 1.9-2 3.5-2.6-.8-2.3 1.3L14 22h-4l-.6-2.6-2.3-1.3-2.6.8-2-3.5 2-1.9v-3.1l-2-1.8 2-3.5 2.6.8 2.3-1.3Z"/></svg>`;
}

export function Knockout() {
  const round=useStore(s=>s.partyEliminated);
  return html`<div class="pm-shell pm-ko"><section>
    <h1>${tr('stronghold.name.results')}</h1><p>${tr('stronghold.note.eliminated',round)}</p>
    <button class="pm-cta" onClick=${()=>import('/js/ui/matchChrome.js').then(m=>m.quitMatch())}>${tr('stronghold.action.leave')}</button>
  </section></div>`;
}

function Roster({room}) {
  return html`<div class="pm-roster">${room.seats.map((s,i)=>{
    const mine=party.me?.you===i;
    return s?html`<article key=${i} data-pid=${s.playerId} class=${'pm-person '+(mine?'mine':'')}>
      <div class="pm-avatar" data-pm-art=${'seat:'+i}><${Icon} name="user" /></div>
      <div class="pm-name"><strong title=${s.name}>${s.name}</strong>
      <small>#${party.me?.appearance?.[i]?.shortId} ${mine?' · '+tr('stronghold.name.me'):''}</small></div>
      <span class=${'pm-lock '+(s.ready?'ok':'')}><${Icon} name=${s.ready?'check':'dots'} />
      ${tr(s.ready?'stronghold.name.ready':'stronghold.name.wait')}</span>
    </article>`:html`<div class="pm-vacant" key=${i}><span>0${i+1}</span>${tr('stronghold.name.open')}</div>`;
  })}</div>`;
}

function Ballot({vote,modes,ask}) {
  const [now,clock]=useState(Date.now());
  useEffect(()=>{ const timer=setInterval(()=>clock(Date.now()),300);return ()=>clearInterval(timer); },[]);
  const agreed=vote.yes.includes(party.me?.you);
  return html`<div class="pm-veil"><div class="pm-vote">
    <small>${tr('stronghold.note.vote',party.me?.names[vote.by])} · ${Math.max(0,Math.ceil((vote.expires-net.serverNow())/1000))}s</small>
    <h2>${vote.kind==='version'?versionLabel(vote.value):modeLabel(modes.find(m=>m.id===vote.value))}</h2>
    <footer><button onClick=${()=>ask('pm.vote',{id:vote.id,agree:false})}>${tr('stronghold.action.no')}</button>
    <button class="pm-cta" disabled=${agreed} onClick=${()=>ask('pm.vote',{id:vote.id,agree:true})}>${tr(agreed?'stronghold.note.voted':'stronghold.action.yes')}</button></footer>
  </div></div>`;
}

export function PartyRoom() {
  const room=useStore(s=>s.room), versions=useStore(s=>s.versions), version=useStore(shownVersion);
  const state=useStore(s=>s,Object.is,contentSet);
  const [popup,setPopup]=useState(''),[busy,setBusy]=useState(false);
  const close=()=>setPopup('');
  useEffect(()=>{ const key=e=>{if(e.key==='Escape' && popup)close();}; window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key); },[popup]);
  if (!versions?.length || !room && !party.offline) return html`<div class="pm-shell pm-ko">${tr('stronghold.note.connect')}</div>`;
  const sorted=inPeriodOrder(versions),index=sorted.findIndex(v=>v.id===version);
  const period=Math.floor(index/2)+1, late=period===3;
  const pm=room?.pm, mine=room?.seats[party.me?.you], solo=party.me?.names?.length===1;
  const mode=pm?.modes.find(m=>m.id===pm.selected);
  const ok=version===DEFAULT_VERSION?state.status==='idle':state.status==='ready' && state.version===version;
  const ask=async(t,body)=>{
    if (busy || !pm)return;
    setBusy(true);
    try {await net.request(t,{...body,generation:pm.generation});}
    catch(e) {toastError(e);}
    finally {setBusy(false);}
  };
  const pick=(kind,value)=>{
    close();
    if (kind==='version' && version===value || kind==='mode' && pm.selected===value) return;
    if (party.offline) setLobbyVersion(value);
    else ask('pm.propose',{kind,value});
  };
  const art=late?'season/act3autochess/group_season_background.png':'outer/background_pre_initial.png';
  const count=room?.seats.filter(Boolean).length;
  return html`<div class=${'pm-shell '+(late?'pm-red':'pm-blue')}>
    <div class="pm-stage">
    <header class="pm-top">
      <button class="pm-back" onClick=${party.exit} title=${tr(party.offline?'stronghold.action.back':'stronghold.action.leave')}>
        <${Icon} name="exit" /> ${tr(party.offline?'stronghold.action.back':'stronghold.action.leave')}
      </button>
      <div class="pm-title"><${Icon} name="rook"/>${tr('stronghold.name.full')}</div>
      <div class="pm-tools">
        <button onClick=${()=>openGuide(0)}><${Icon} name="book"/>${tr('stronghold.action.guide')}</button>
        <button onClick=${()=>setPopup('settings')}><${Gear}/>${tr('stronghold.action.settings')}</button>
      </div>
    </header>
    <main class="pm-columns">
      <section class="pm-primary">
        <div class="pm-section"><i></i><h2>${tr(party.offline?'stronghold.name.offline':'stronghold.name.match')}</h2>
          <div class="pm-tags">${room && ['solo','coop'].map(value=>
            (solo || room.mode===value) && html`<button key=${value} disabled=${!solo || busy} class=${room.mode===value?'selected':''}
              onClick=${()=>room.mode!==value && pick('format',value)}>${tr(value==='solo'?'stronghold.name.solo':'stronghold.name.coop')}</button>`)}</div>
        </div>
        <button class="pm-hero" onClick=${()=>setPopup('version')} aria-label=${tr('stronghold.name.rules')}>
          <img src=${'/assets/local/ui/'+art} alt="" />
          <div><small>${tr('stronghold.name.chapter')} 0${period}</small>
          <strong>${versionLabel(version)}</strong></div>
          <span><${Icon} name="edit"/>${tr('stronghold.action.edit')}</span>
        </button>
        ${room ? html`<button class="pm-mode" onClick=${()=>setPopup('mode')}>
          <span class=${'pm-chevron '+(mode?.difficulty||'')}><${Icon} name="shield"/></span>
          <div><small>${tr('stronghold.name.difficulty')}</small><strong>${modeLabel(mode)}</strong></div>
          <${Icon} name="chevronRight" />
        </button>`:html`<div class="pm-notice"><${Icon} name="info"/>${tr('stronghold.note.offline')}</div>`}
        ${pm?.timed && html`<label class="pm-timer"><input type="checkbox" checked=${!!room.soloUnlimited}
          onChange=${()=>pick('unlimited',!room.soloUnlimited)}/>${tr('stronghold.name.unlimited')}</label>`}
      </section>
      <section class="pm-side">
        <div class="pm-section"><i></i><h2>${tr(room?'stronghold.name.squad':'stronghold.name.rules')}</h2>
          ${room && html`<b>${count} / 4</b>`}</div>
        ${room?html`<div class="pm-room"><strong>${party.name}</strong><span>${party.code}</span></div>
          <${Roster} room=${room}/>` : html`<div class="pm-versions">${sorted.slice().reverse().map(v=>html`
            <button key=${v.id} class=${v.id===version?'active':''} onClick=${()=>pick('version',v.id)}>
              ${versionLabel(v.id)}<${Icon} name=${v.id===version?'check':'chevronRight'}/></button>`)}</div>`}
      </section>
    </main>
    ${state.status==='failed' && html`<p class="pm-error" role="alert">${tr('stronghold.note.error')}</p>`}
    <footer class="pm-bottom">
      <button class="pm-box" onClick=${()=>openLoadout(room?'room':'lobby')} disabled=${!ok}><${Icon} name="users"/>${tr('stronghold.action.loadout')}</button>
      <button class="pm-box" onClick=${()=>openStats()}><${Icon} name="chart"/>${tr('stronghold.action.stats')}</button>
      ${room && html`<${StickerButton} open=${popup==='stickers'} onToggle=${on=>setPopup(on?'stickers':'')}/>`}
      ${room ? html`<button class="pm-cta" disabled=${busy || !ok || !!pm.ballot} onClick=${()=>ask('pm.confirm',{ready:!mine?.ready,cs:room.content.cs})}>
        ${tr(mine?.ready?'stronghold.action.cancel':count===1?'stronghold.action.launch':'stronghold.action.ready')}<${Icon} name=${mine?.ready?'close':'chevrons'}/></button>`
        :html`<small>${tr('stronghold.note.saved')}</small>`}
    </footer>
    <div class="pm-legal">${tr('stronghold.note.title')} · © Hypergryph / Yostar · v0.4.2</div>
    </div>
    ${['version','mode'].includes(popup) && html`<div class="pm-veil" onClick=${close}>
      <div class="pm-sheet" onClick=${e=>e.stopPropagation()}>
        <header>${tr(popup==='mode'?'stronghold.name.difficulty':'stronghold.name.rules')}
          <button onClick=${close}><${Icon} name="close"/></button></header>
        <div class="pm-options">${(popup==='version'?sorted.slice().reverse():pm.modes).map(item=>html`
          <button key=${item.id} class=${item.id===(popup==='version'?version:pm.selected)?'active':''} onClick=${()=>pick(popup,item.id)}>
          ${popup==='version'?versionLabel(item.id):modeLabel(item)}</button>`)}</div>
      </div></div>`}
    <${SettingsModal} open=${popup==='settings'} onClose=${close}/>
    ${pm?.ballot && html`<${Ballot} vote=${pm.ballot} modes=${pm.modes} ask=${ask}/>`}
  </div>`;
}
