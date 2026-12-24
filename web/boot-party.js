import { mediaScreen } from '/download.js';
// The browser sees only a private per-view loopback URL and sanitized game packets.
// PM admission and certificate verification stay in C#.
const key=location.pathname.split('/')[1];
async function exchange(messages) {
  const r=await fetch('/sync',{method:'POST',cache:'no-store',credentials:'omit',
    headers:{'Content-Type':'application/json','X-Stronghold':key},body:JSON.stringify(messages)});
  if (!r.ok) throw Error('Bridge closed');
  return r.json();
}
const [boot,...pending]=await exchange([{type:'boot'}]);
const labels=await (await fetch('/'+(boot.lang==='zh'?'zh':'en')+'.json')).json();
const text=(id,...args)=>(labels[id]??id).replace(/\{(\d+)\}/g,(_,i)=>args[i]);
const queue=[], dirty=new Set(), gameQueue=[];
let socket,previous='',stopped=false,leaving=false;
function send(packet) {
  if (!stopped) queue.push(packet);
}
const pref=k=>typeof k==='string' && k.startsWith('sp.pref.') && k.length<150;
const saved=boot.prefs||{};
try {
  // Ports change on every launch. Restore the local profile before any store initializes.
  localStorage.clear();
  for(const [k,v] of Object.entries(saved)) if (pref(k) && typeof v==='string') localStorage.setItem(k,v);
  localStorage.setItem('sp.pref.lang',JSON.stringify(boot.lang));
  for(const name of ['setItem','removeItem']) {
    const apply=Storage.prototype[name];
    Storage.prototype[name]=function(k,...values) {
      const result=apply.call(this,k,...values);
      if (this===localStorage && pref(k)) dirty.add(k);
      return result;
    };
  }
} catch { console.warn('[PM] Local preferences unavailable'); }

class Socket {
  constructor() {
    if (socket) throw Error('This seat cannot reconnect');
    socket=this;
    this.readyState=0;
    queueMicrotask(()=>{ this.readyState=1;this.onopen?.(); });
  }
  send(text) {
    const data=JSON.parse(text);
    if (data.t==='hello') {
      this.accepting=true;
      queueMicrotask(()=>{for(const p of gameQueue.splice(0)) receive(p);});
    } else if (!data.t.startsWith('p2p.')) send({type:'game',data});
  }
  close() { this.readyState=3; if (!leaving) send({type:'failed'}); }
}
let seq=0,waiting;
function notify(message) {
  document.querySelector('.pm-profile-error')?.remove();
  const label=document.createElement('button');
  label.className='pm-profile-error';
  label.textContent=message;
  label.onclick=()=>label.remove();
  document.body.append(label);
  setTimeout(()=>label.remove(),11500);
}
function transfer(kind,value) {
  if (waiting || leaving) return Promise.resolve(null);
  if(value && new Blob([value]).size>6*1024*1024) {
    notify(text('stronghold.note.transfer'));return Promise.resolve(null);
  }
  send({type:'transfer',kind,seq:++seq,text:value});
  return new Promise(resolve=>{
    const timer=setTimeout(()=>{waiting=null;resolve(null);notify(text('stronghold.note.transfer'));},10000);
    waiting=p=>{
      clearTimeout(timer);waiting=null;
      if(p.status==='loaded') {resolve(new File([p.text],kind+'.json',{type:'application/json'}));return;}
      if(p.status==='saved') notify(text('stronghold.note.exported',p.file));
      else if(p.status==='missing') notify(text('stronghold.note.import',p.file));
      else notify(text('stronghold.note.transfer'));
      resolve(null);
    };
  });
}
function receive(p) {
  if (p.type==='media' || p.type==='progress') {
    downloads?.update(p);
  } else if (p.type==='game') {
    downloads?.admitted();
    if (!socket?.accepting) {gameQueue.push(p);return;}
    socket.onmessage({data:JSON.stringify(p.data)});
  } else if (p.type==='welcome') {
    window.party.me=p;downloads?.roster(p);
  } else if (p.type==='transfer' && p.seq===seq) {
    waiting?.(p);
  } else if (p.type==='profile-error') {
    notify(text('stronghold.note.profile'));
  } else if (p.type==='end') {
    stopped=true;
    document.body.replaceChildren();
  } else window.dispatchEvent(new CustomEvent('party-event',{detail:p}));
}
function trackImages() {
  if (!window.party.mounted) return;
  // Native PM images (including animated stickers) stay outside the browser.
  const slots=[];
  for (const el of document.querySelectorAll('[data-pm-art]')) {
    const {x,y,width:w,height:h}=el.getBoundingClientRect();
    const top=document.elementFromPoint(x+w/2,y+h/2);
    if (w>0 && h>0 && (el.contains(top) || top?.contains(el) || el.closest('.pm-reaction')))
      slots.push({id:el.dataset.pmArt,x,y,w,h});
  }
  const layout=JSON.stringify(slots);
  if (layout!==previous) {send({type:'art',slots});previous=layout;}
}
function flushPrefs() {
  if (!dirty.size) return;
  const prefs=Object.fromEntries([...dirty].map(k=>[k,localStorage.getItem(k)]));
  dirty.clear();
  queue.unshift({type:'save',prefs});
}
window.party={...boot,prefs:undefined,Socket,text,send,transfer,english:!boot.media,
  getEnglish(select){
    if (!boot.offline) return notify(text('stronghold.media.later'));
    downloads?.extra(select);
  },exit(){
  if (leaving) return;
  leaving=true;flushPrefs();send({type:'return'});
}};
async function pump() {
  try {
    for (const p of pending) receive(p);
    while (!stopped) {
      trackImages();
      flushPrefs();
      const batch=queue.splice(0,24);
      const msgs=await exchange(batch);
      for(const p of msgs) receive(p);
      await new Promise(resolve=>setTimeout(resolve,queue.length?0:boot.offline?80:32));
    }
  } catch (e) {
    if (!leaving) document.body.textContent=text('stronghold.note.failed');
    document.title='PM_FAILED';
  }
}
const downloads=boot.media?mediaScreen(window.party):null;
void pump();
async function launch() {
  if (downloads) await downloads.ready;
  if (stopped || leaving) return;
  const fonts=document.createElement('link');
  fonts.rel='stylesheet';fonts.href='/fonts/fonts.css';document.head.append(fonts);
  try {
    const settings=JSON.parse(localStorage.getItem('sp.pref.settings')||'{}');
    if (!window.party.english) {
      settings.voiceLang='cn';
      for (const [id,lang] of Object.entries(settings.voiceOverrides||{}))
        if (lang==='en') delete settings.voiceOverrides[id];
    } else if (settings.voiceLang==null) settings.voiceLang=boot.lang==='en'?'en':'cn';
    localStorage.setItem('sp.pref.settings',JSON.stringify(settings));
  } catch { /* Store initialization also handles invalid local preferences. */ }
  await import('/js/main.js');
}
launch().catch(e=>{console.error(e); document.title='PM_FAILED';});
