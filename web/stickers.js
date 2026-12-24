// Upstream's wheel has six cells. PM sends up to twelve inventory items at
// once and keeps every image URL in the native client.
import { useEffect, useState } from '/vendor/hooks.module.js';
import { html } from '/js/ui/components.js';

const party=window.party;
export const pageCount=()=>Math.ceil((party.me?.stickers || 0)/6);

export function useStickerPage(open,page) {
  const [batch,setBatch]=useState(null);
  const offset=Math.floor(page/2)*12;
  useEffect(()=>{
    if (!open || !pageCount()) return;
    const update=({detail:p})=>{
      if (p.type==='stickers' && p.offset===offset) setBatch(p);
    };
    window.addEventListener('party-event',update);
    party.send({type:'stickers',offset});
    return ()=>window.removeEventListener('party-event',update);
  },[open,offset]);
  const start=page*6-offset;
  return batch?.offset===offset ? batch.items.slice(start,start+6) : [];
}

export function StickerArt({id}) {
  return html`<span class="pm-sticker" data-pm-art=${'sticker:'+id}>${id}</span>`;
}

export function useReaction(index) {
  const [reaction,setReaction]=useState(null);
  useEffect(()=>{
    let timer;
    const receive=({detail})=>{
      if (detail.type!=='reaction' || detail.seat!==index) return;
      setReaction({...detail,at:Date.now()});
      clearTimeout(timer);
      timer=setTimeout(()=>setReaction(null),3000);
    };
    window.addEventListener('party-event',receive);
    return ()=>{clearTimeout(timer);window.removeEventListener('party-event',receive);};
  },[index]);
  return reaction;
}
