// Party membership and settings are authoritative. Keep the stock room controls
// but send their choices through the same proposal path for every seat.
import { useEffect, useRef, useState } from '/vendor/hooks.module.js';
import { useStore } from '/js/store.js';
import { html, Button } from '/js/ui/components.js';
import { RegSimSwitch } from '/js/ui/regulationLobby.js';
import { toastError } from '/js/ui/toasts.js';
import { contentSet, retryContentSet } from '/js/content.js';
import { DEFAULT_VERSION, versionLabel } from '/js/versions.js';
import { net } from '/js/net.js';
import { DIFFICULTY_NAMES } from '/shared/constants.js';
import { t } from '/shared/i18n.js';

const party=window.party,tr=party.text;

export function useLoaded(version) {
  return useStore(s=>version===DEFAULT_VERSION ? s.status==='idle' :
    s.status==='ready' && s.version===version,Object.is,contentSet);
}

export function PartyName() {
  return html`<div class="rs-key pm-key">
    <span class="rs-key__k" title=${party.name}>${party.name}</span>
    <b class="rs-key__code num" title=${party.code}>${party.code}</b>
  </div>`;
}

export function FormatSwitch({mode,onChange}) {
  // Leaving a larger party never renumbers it into a single-player room.
  if (party.me.names.length!==1) return null;
  return html`<${RegSimSwitch} value=${mode} onChange=${onChange}
    labels=${{group:t('模拟方式'),solo:tr('stronghold.name.solo'),coop:tr('stronghold.name.coop')}} />`;
}

export function SetupStatus({loaded,single,ready}) {
  const failed=useStore(s=>s.status==='failed',Object.is,contentSet);
  if (failed) return html`<span class="t-orange">${t('版本数据校验失败')}
    <${Button} size="sm" onClick=${retryContentSet}>${t('重试')}<//></span>`;
  if (!loaded) return t('正在载入版本数据…');
  if (single) return html`<span class="t-mint">${t('*模拟协议已就绪，准许进入模拟')}</span>`;
  return ready ? t('等待所有博士准备就绪') : tr('stronghold.note.ready');
}

export function useSetup(room) {
  const pm=room.pm;
  const [busy,setBusy]=useState(null);
  const pending=useRef(false);
  const [popup,setPopup]=useState('');
  const [choice,setChoice]=useState(null);
  const close=()=>setPopup('');
  const online=useStore(s=>s.connection.status==='online');
  const locked=!online || !!busy || !!pm.ballot;
  // Discard a picker opened against an earlier configuration, even if
  // another seat proposed the change or left during the vote.
  useEffect(close,[pm.generation,pm.ballot?.id]);
  async function request(tag,type,fields) {
    if (locked || pending.current) return;
    pending.current=true;
    setBusy(tag);
    try {
      await net.request(type,{...fields,generation:pm.generation});
      close();
    } catch (e) { toastError(e); }
    finally { pending.current=false;setBusy(null); }
  }
  const propose=(kind,value)=>request(kind,'pm.propose',{kind,value});
  const confirmDifficulty=()=>{
    const value=room.modeId ? choice : pm.modes.find(m=>m.difficulty===choice)?.id;
    if (value===pm.selected) close();
    else if (value) propose('mode',value);
  };
  return {
    busy,locked,popup,setPopup,close,choice,setChoice,confirmDifficulty,
    openDifficulty(){setChoice(room.modeId || room.difficulty);setPopup('mode');},
    changeVersion:version=>propose('version',version),
    changeFormat:value=>{ if(value!==room.mode) propose('format',value); },
    changeTimer:value=>propose('unlimited',value),
    confirm:ready=>request('ready','pm.confirm',{ready,cs:room.content.cs}),
  };
}

// Map fixed Party indices to the live occupants for the upstream vote strip.
// The room may contain gaps after someone has left.
export function readVote(room) {
  const v=room?.pm?.ballot;
  if (!v) return null;
  const seats=room.seats.filter(Boolean);
  const difficulty=room.pm.modes.find(m=>m.id===v.value)?.difficulty;
  return {
    id:v.id,proposer:room.seats[v.by]?.name,
    label:v.kind==='version' ? versionLabel(v.value) : t(DIFFICULTY_NAMES[difficulty]),
    voters:seats.map(s=>s.playerId),
    agreed:v.yes.map(i=>room.seats[i]?.playerId).filter(Boolean),
    remainingMs:Math.max(0,v.expires-net.serverNow())
  };
}

export function vote(room,agree) {
  return net.request('pm.vote',{id:room.pm.ballot.id,generation:room.pm.generation,agree});
}
