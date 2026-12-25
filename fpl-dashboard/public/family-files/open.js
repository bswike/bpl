import {createLetterBook} from './letters.js';
import {openEnvelope} from './access.js';
// Only opaque, authenticated objects live on the static host. Decrypt as needed.
const base='/family-files/';
const encoder=new TextEncoder();
const decoder=new TextDecoder();
const aad=path=>encoder.encode('family/v1/'+path);
const keyField=document.querySelector('#key');
const feedback=document.querySelector('#message');
const submit=document.querySelector('#open');
const label=document.querySelector('#label');
const initial=label.textContent;
keyField.addEventListener('input',()=>keyField.removeAttribute('aria-invalid'));
const reveal=document.querySelector('#reveal');
reveal?.addEventListener('click',()=>{
  const show=keyField.type==='password';
  keyField.type=show?'text':'password';
  reveal.setAttribute('aria-pressed',String(show));
  reveal.setAttribute('aria-label',show?'Hide access code':'Show access code');
});
async function decrypt(key,bytes,path){
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:aad(path)},key,bytes.subarray(12));
}
async function download(address){
  const response=await fetch(base+address,{credentials:'same-origin',referrerPolicy:'no-referrer',mode:'same-origin'});
  if(!response.ok || response.headers.get('content-type')?.includes('text/html'))throw new Error('File unavailable');
  return new Uint8Array(await response.arrayBuffer());
}
function rawKey(value){
  const k=value.trim();
  if(!/^[a-zA-Z0-9_-]{43}$/.test(k))throw new Error('Format');
  const raw=atob(k.replaceAll('-','+').replaceAll('_','/')+'=');
  if(btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')!==k)throw new Error('Format');
  return Uint8Array.from(raw,ch=>ch.charCodeAt(0));
}
async function accessKey(value){
  const code=value.trim();
  if(code.length===43)return rawKey(code);
  if(!code || encoder.encode(code).length>256)throw new Error('Invalid code');
  let envelope;
  try{
    envelope=JSON.parse(decoder.decode(await download('code.json')));
  }catch{throw new Error('Service')}
  return openEnvelope(code,envelope,async challenge=>{
    let response;
    try{
      response=await fetch('/api/family-access',{
        method:'POST',mode:'same-origin',credentials:'same-origin',
        redirect:'error',referrerPolicy:'strict-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge}),
        signal:AbortSignal.timeout(20000)
      });
    }catch{throw new Error('Service')}
    if(response.status===429)throw new Error('Limit');
    if(!response.ok)throw new Error('Service');
    try{return (await response.json()).answer}catch{throw new Error('Service')}
  });
}
async function privateBookmarks(key){
  const storageKey='sl-protected-favorites-v1';
  let saved='[]', serial=Promise.resolve();
  try{
    const encrypted=localStorage.getItem(storageKey);
    if(encrypted)saved=decoder.decode(await decrypt(key,Uint8Array.from(atob(encrypted),ch=>ch.charCodeAt(0)),'favorites'));
  }catch{/* An older key or disabled storage should not block reading. */}
  return {
    getItem(){return saved},
    setItem(_,text){
      saved=text;
      serial=serial.then(async()=>{
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad('favorites')},key,encoder.encode(text)));
        const joined=new Uint8Array(12+ciphertext.length);
        joined.set(iv);joined.set(ciphertext,12);
        let binary='';
        for(const n of joined)binary+=String.fromCharCode(n);
        localStorage.setItem(storageKey,btoa(binary));
      }).catch(()=>notify('Bookmarks will last until you lock the archive.'));
    }
  };
}
function notify(message){
  const toast=document.getElementById('toast');
  if(!toast)return;
  toast.textContent=message;
  toast.className='show';
  setTimeout(()=>{ if(toast.textContent===message)toast.className=''; },3800);
}
function mountAssets(key,assets){
  const types={jpg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',json:'application/json'};
  const pending=new Map();
  async function read(path){
    const entry=assets[path];
    if(!entry || !/^[a-f0-9]{64}\.bin$/.test(entry.file))throw new Error('Missing archive file');
    const bytes=await download('sealed/'+entry.file);
    const plain=await decrypt(key,bytes,path);
    return new Response(plain,{headers:{'Content-Type':types[path.split('.').pop()]||'application/octet-stream'}});
  }
  const opened=new Map();
  function mediaUrl(path){
    if(opened.has(path))return Promise.resolve(opened.get(path));
    if(!pending.has(path))pending.set(path,read(path).then(r=>r.blob()).then(blob=>{
      const url=URL.createObjectURL(blob);
      opened.set(path,url);
      return url;
    }).finally(()=>pending.delete(path)));
    return pending.get(path);
  }
  async function hydrate(node){
    const path=node.dataset.photo;
    try{
      const url=await mediaUrl(path);
      if(node.isConnected && node.dataset.photo===path)node.setAttribute(node.localName==='image'?'href':'src',url);
    }catch{
      if(node.isConnected){node.removeAttribute('aria-busy');node.setAttribute('title','Could not load the image. Tap to retry.');node.addEventListener('click',()=>hydrate(node),{once:true});}
    }
  }
  const lazy=new IntersectionObserver(items=>{
    for(const {target,isIntersecting} of items)if(isIntersecting){
      lazy.unobserve(target);
      hydrate(target);
    }
  },{rootMargin:'420px'});
  function watch(el,add){
    if(el.nodeType!==1)return;
    const nodes=[...el.querySelectorAll('[data-photo]')];
    if(el.hasAttribute('data-photo'))nodes.push(el);
    for(const n of nodes){
      if(!add)lazy.unobserve(n);
      else if(n.getAttribute('loading')==='lazy')lazy.observe(n);
      else hydrate(n);
    }
  }
  let trim;
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      for(const n of change.removedNodes)watch(n,false);
      for(const n of change.addedNodes)watch(n,true);
    }
    clearTimeout(trim);
    trim=setTimeout(()=>{
      const visible=new Set([...document.querySelectorAll('[data-photo]')].map(el=>el.dataset.photo));
      for(const [p,url] of opened){
        if(visible.has(p) || p.startsWith('thumb/') || p.endsWith('.pdf'))continue;
        URL.revokeObjectURL(url);
        opened.delete(p);
      }
    },6000);
  });
  observer.observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',async ev=>{
    const a=ev.target.closest('a[data-copy]');
    if(!a)return;
    ev.preventDefault();
    if(a.getAttribute('aria-busy')==='true')return;
    const [path,fragment]=a.dataset.copy.split('#');
    const tab=a.target==='_blank'?window.open('about:blank','_blank'):null;
    if(tab){tab.opener=null;tab.document.body.textContent='Opening the family archive…'}
    a.setAttribute('aria-busy','true');
    try{
      const url=await mediaUrl(path);
      if(tab)tab.location.replace(url+(fragment?'#'+fragment:''));
      else{
        const save=document.createElement('a');
        save.download=a.download||path.split('/').pop();
        save.href=url;document.body.append(save);save.click();save.remove();
      }
    }catch{tab?.close();notify('Could not open that file. Please try again.')}
    finally{a.removeAttribute('aria-busy')}
  });
  return read;
}
async function launch(key,plain){
  const stream=new Response(plain).body.pipeThrough(new DecompressionStream('gzip'));
  const catalog=await new Response(stream).json();
  const url=URL.createObjectURL(new Blob([catalog.app],{type:'text/javascript'}));
  let app;
  try{ app=(await import(url)).default; }finally{URL.revokeObjectURL(url)}
  const bookmarks=await privateBookmarks(key);
  keyField.value='';
  document.getElementById('entrance-style').remove();
  const style=document.createElement('style');
  style.textContent=catalog.css;
  document.head.appendChild(style);
  document.body.removeAttribute('class');
  document.body.innerHTML=catalog.markup;
  const read=mountAssets(key,catalog.assets);
  const letters=catalog.edition?.token ? createLetterBook(key,catalog.edition.token) : null;
  app({read,...bookmarks,letters});
  // A restored tab should not reopen an unlocked archive.
  window.addEventListener('pagehide',e=>{if(e.persisted)document.body.replaceChildren()});
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
}
document.getElementById('unlock').addEventListener('submit',async e=>{
  e.preventDefault();
  if(submit.disabled)return;
  if(!window.crypto?.subtle||!window.DecompressionStream){
    feedback.textContent='Open this page in an up-to-date browser over HTTPS.';
    return;
  }
  submit.disabled=true;label.textContent='Opening…';feedback.textContent='';
  let phase='key';
  try{
    const key=await crypto.subtle.importKey('raw',await accessKey(keyField.value),{name:'AES-GCM'},false,['decrypt','encrypt']);
    phase='network';
    const encrypted=await download('catalog.bin');
    phase='key';
    const plain=await decrypt(key,encrypted,'catalog');
    phase='display';
    await launch(key,plain);
  }catch(error){
    if(error.message==='Limit')phase='limit';
    if(error.message==='Service')phase='network';
    if(!feedback.isConnected){
      document.body.replaceChildren();
      const retry=document.createElement('button');
      retry.textContent='Could not open the archive. Reload to retry.';
      retry.onclick=()=>location.reload();document.body.append(retry);return;
    }
    feedback.textContent=phase==='limit'?'Too many attempts. Try again in a minute.':
      phase==='key'?'That code didn’t work. Check your spelling and try again.':
      phase==='network'?'The archive couldn’t load. Check your connection and try again.':'The archive couldn’t open. Please reload and try again.';
    if(phase==='key'){keyField.setAttribute('aria-invalid','true');keyField.focus();keyField.select()}
  }finally{submit.disabled=false;label.textContent=initial}
});
