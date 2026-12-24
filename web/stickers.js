import { html,Icon } from '/js/ui/components.js';
import { useState,useEffect } from '/vendor/hooks.module.js';
const party=window.party,tr=party.text;
let last=-2000;

function Picker({close}) {
  const [page,setPage]=useState(0), [list,setList]=useState([]);
  useEffect(()=>{
    const update=e=>{const p=e.detail;if(p.type==='stickers' && p.offset===page*12)setList(p.items);};
    window.addEventListener('party-event',update);
    setList([]);
    if (party.me?.stickers) party.send({type:'stickers',offset:page*12});
    return ()=>window.removeEventListener('party-event',update);
  },[page]);
  const send=id=>{
    if (performance.now()-last<1200) return;
    last=performance.now();
    party.send({type:'react',id});
    close();
  };
  const pages=Math.ceil((party.me?.stickers||0)/12);
  return html`<div class="pm-veil pm-stick-veil" onClick=${close}><section class="pm-picker" onClick=${e=>e.stopPropagation()}>
    <header>${tr('stronghold.name.stickers')}<button onClick=${close} aria-label=${tr('stronghold.action.close')}><${Icon} name="close"/></button></header>
    ${pages?html`<div class="pm-stickers">${list.map(item=>html`<button key=${item.id} title=${item.id} aria-label=${item.id} onClick=${()=>send(item.id)}>
      <span data-pm-art=${'sticker:'+item.id}>${item.id}</span></button>` )}</div>`:html`<p>${tr('stronghold.note.empty')}</p>`}
    ${pages>1 && html`<footer><button disabled=${!page} onClick=${()=>setPage(page-1)}>‹</button>${page+1} / ${pages}<button disabled=${page+1>=pages} onClick=${()=>setPage(page+1)}>›</button></footer>`}
  </section></div>`;
}
export function StickerButton({open,onToggle,disabled=false}) {
  return html`<button type="button" class="pm-sticker-key" onClick=${()=>onToggle(!open)} disabled=${disabled} aria-label=${tr('stronghold.name.stickers')}>
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M29 16A13 13 0 1 0 16 29Z M16 29V22Q16 16 22 16H29 M9 11v3m8-3v3m-8 3q2 4 5 4"/></svg>
  </button>${open && html`<${Picker} close=${()=>onToggle(false)}/>`}`;
}
export function Bubbles() {
  const [live,setLive]=useState({});
  useEffect(()=>{
    const timers={};
    function update(e) {
      const {type,seat,id}=e.detail;
      if (type!=='reaction') return;
      setLive(old=>({...old,[seat]:id}));
      clearTimeout(timers[seat]);
      timers[seat]=setTimeout(()=>setLive(old=>({...old,[seat]:null})),3000);
    }
    window.addEventListener('party-event',update);
    return ()=>{ window.removeEventListener('party-event',update);Object.values(timers).forEach(clearTimeout); };
  },[]);
  return html`<div class="pm-reactions">${Object.entries(live).map(([seat,id])=>{
    if(!id)return null;
    const box=document.querySelector('[data-pid="pm'+(Number(seat)+1)+'"]')?.getBoundingClientRect();
    const size=window.innerHeight*.087;
    const left=box? (box.x>window.innerWidth/2?box.x-size:box.right):window.innerWidth*.08;
    const top=box? box.top:window.innerHeight*(.19+Number(seat)*.1);
    return html`<div key=${seat} class="pm-reaction" style=${{left,top}}>
      <span data-pm-art=${'sticker:'+id}>${id}</span><small>${party.me?.names[seat]}</small>
    </div>`;
  })}</div>`;
}
