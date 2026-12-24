// Only the local hub needs a second way to open the upstream seat card picker.
import { useState, useEffect } from '/vendor/hooks.module.js';
import { useStore } from '/js/store.js';
import { html, Button, Icon, Modal, Spinner } from '/js/ui/components.js';
import { coverState, onCoverChange } from '/js/ui/cover.js';
import { CoveredVersionVote } from '/js/ui/versionVote.js';
import { LobbyScreen } from '/js/screens/lobby.js';
import { usePortraits } from '/js/screens/room.js';
import { lobbyVersion } from '/js/versions.js';
import { chessAvatarUrl } from '/js/ui/assetUrls.js';
import { ownerSkin } from '/js/ui/skins.js';
import { data } from '/js/data.js';
import { t } from '/shared/i18n.js';

const {text:tr,exit}=window.party;

function HubCard() {
  const version=useStore(lobbyVersion);
  const {cards,myCard,localSkins,openCard,picker,loaded}=usePortraits(version);
  const op=cards.byChar.get(myCard);
  const art=op && chessAvatarUrl(data.get('assets'),op,{skin:ownerSkin(myCard,{localSkins})});
  return html`<div class="hub-entries pm-hub">
    <button class="pm-card brackets" disabled=${!loaded} onClick=${openCard}
        title=${t('更换名片干员')} data-testid="hub-card">
      <span class="pm-card__face">${art ? html`<img src=${art} alt="" />` : html`<${Icon} name="user" />`}</span>
      <span><small>${t('名片干员')}</small><b>${op?.name || t('默认')}</b></span>
      <${Icon} name="edit" />
    </button>
    <span class="pm-launch"><${Icon} name="users" />${tr('stronghold.note.offline')}</span>
    <small>${tr('stronghold.note.title')} · © Hypergryph / Yostar · v0.4.2</small>
  </div>${picker}`;
}

export function Entry() {
  const loaded=useStore(s=>!!s.versions?.length);
  if (window.party.offline && loaded) return html`<${LobbyScreen}><${HubCard}/><//>`;
  return html`<div class="screen pm-wait"><${Spinner} label=${tr('stronghold.note.connect')} />
    <${Button} icon="exit" onClick=${exit}>${tr(window.party.offline?'stronghold.action.back':'stronghold.action.leave')}<//>
  </div>`;
}

// Keep the original floating vote strip reachable above all full-screen tools.
export function VoteOverOverlays() {
  const [cover,setCover]=useState(coverState);
  useEffect(()=>onCoverChange(setCover),[]);
  return html`<${CoveredVersionVote} covered=${cover.overlay} />`;
}

export function Knockout() {
  const round=useStore(s=>s.partyEliminated);
  const leave=()=>import('/js/ui/matchChrome.js').then(m=>m.quitMatch());
  return html`<div class="screen pm-wait">
    <${Modal} open tone="red" title=${tr('stronghold.name.results')} width="6.8rem"
      micro="STRONGHOLD PROTOCOL" actions=${html`<${Button} icon="exit" variant="primary" onClick=${leave}>${tr('stronghold.action.leave')}<//>`}>
      <p>${tr('stronghold.note.eliminated',round)}</p>
    <//>
  </div>`;
}
