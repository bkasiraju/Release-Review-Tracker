/* Toolbar menus: a labelled button that opens a small role="menu" panel of menu items.
 * Behaviour is delegated, so menus built into redrawn markup (the planner grid) work without re-wiring.
 * Also regroups the Release Review table toolbar: common buttons go to the page header, the rest into Updates / Notify / View menus. */
(function(){
'use strict';
const chev='<i class="tbm-c" aria-hidden="true">▾</i>';
/** Markup for one menu. items: ready-made HTML for each menu item (buttons carry role="menuitem"). */
function html(label,items,opts){
  const o=opts||{};
  return `<span class="tbm${o.cls?' '+o.cls:''}"><button type="button" class="button tbm-b" data-tbm-b aria-haspopup="menu" aria-expanded="false"${o.title?` title="${o.title}"`:''}><span>${label}</span>${chev}</button><div class="tbm-p" role="menu" aria-label="${label}" hidden>${items}</div></span>`;
}
/** A menu item button: bold name with an optional one-line hint. */
const item=(attrs,name,hint)=>`<button type="button" role="menuitem" class="tbm-i" ${attrs}><b>${name}</b>${hint?`<small>${hint}</small>`:''}</button>`;

const openOne=()=>document.querySelector('.tbm-p:not([hidden])');
function close(p,focus){if(!p)return;p.hidden=true;const b=p.parentNode.querySelector('[data-tbm-b]');if(b){b.setAttribute('aria-expanded','false');if(focus)b.focus();}}
function open(b){
  const p=b.parentNode.querySelector('.tbm-p');if(!p)return;
  document.querySelectorAll('.tbm-p:not([hidden])').forEach(x=>close(x));
  p.hidden=false;b.setAttribute('aria-expanded','true');
  const r=b.getBoundingClientRect(),w=p.offsetWidth,h=p.offsetHeight;
  p.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';
  p.style.top=(r.bottom+6+h>innerHeight&&r.top>h+6?r.top-6-h:r.bottom+6)+'px';
}
const items=p=>[...p.querySelectorAll('[role=menuitem]:not(:disabled)')].filter(x=>x.offsetParent!==null);
let inside=false;
document.addEventListener('click',e=>{const c=openOne();inside=!!(c&&c.contains(e.target));},true);
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-tbm-b]');
  if(b){const p=b.parentNode.querySelector('.tbm-p');if(p&&p.hidden)open(b);else close(p);return;}
  const cur=openOne();if(!cur)return;
  if(inside||cur.contains(e.target)){if(e.target.closest('[role=menuitem]'))close(cur);return;}
  close(cur);
});
document.addEventListener('keydown',e=>{
  const cur=openOne(),b=e.target.closest&&e.target.closest('[data-tbm-b]');
  if(e.key==='Escape'&&cur){e.preventDefault();close(cur,true);return;}
  if(b&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();open(b);const l=items(b.parentNode.querySelector('.tbm-p'));(e.key==='ArrowDown'?l[0]:l[l.length-1])?.focus();return;}
  if(cur&&cur.contains(e.target)&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&e.target.closest('[role=menuitem]')){e.preventDefault();const l=items(cur),i=l.indexOf(e.target.closest('[role=menuitem]')),n=l[(i+(e.key==='ArrowDown'?1:-1)+l.length)%l.length];n&&n.focus();}
},true);
const shut=e=>{const c=openOne();if(c&&!(e&&e.target&&e.target.nodeType===1&&c.contains(e.target)))close(c);};
addEventListener('resize',()=>shut());document.addEventListener('scroll',e=>{if(!(e.target&&e.target.closest&&e.target.closest('.tbm-p')))shut();},true);

// ── Release Review page ────────────────────────────────────────────────────
const LBL={'toggle-all-epics':'Expand / collapse all rows','expand-button':'Full screen'};
function menuFrom(label,els,title){
  const wrap=document.createElement('span');wrap.innerHTML=html(label,'',{title});const m=wrap.firstChild,p=m.querySelector('.tbm-p');
  els.forEach(el=>{if(!el)return;el.classList.remove('small','pl-hb');el.classList.add('tbm-i');el.setAttribute('role','menuitem');if(LBL[el.id]&&!el.querySelector('.tbm-l')){const l=document.createElement('span');l.className='tbm-l';l.textContent=LBL[el.id];el.appendChild(l);}p.appendChild(el);});
  return m;
}
function review(){
  const $=id=>document.getElementById(id),bar=document.querySelector('.epic-toolbar'),hdr=document.querySelector('.release-toolbar .heading-actions');
  if(!bar||!hdr||bar.dataset.tbm)return;bar.dataset.tbm='1';
  // Common buttons: the same icon cluster as the Release Planner header.
  const sep=document.createElement('span');sep.className='hdr-sep';sep.setAttribute('aria-hidden','true');hdr.appendChild(sep);
  [$('deck-present'),$('deck-download'),$('deck-ai-report')].forEach(b=>{if(!b)return;b.classList.remove('small');b.classList.add('pl-hb','pl-hb-ic');hdr.appendChild(b);});
  const fs=document.createElement('button');fs.type='button';fs.className='button pl-hb pl-hb-ic';fs.id='hdr-fs';fs.title='Full screen: show the epic table full screen';fs.setAttribute('aria-label','Full screen');
  fs.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span class="tb-t">Full screen</span>';
  fs.onclick=()=>{const x=$('expand-button');if(x)x.click();};hdr.appendChild(fs);
  // Page-specific buttons grouped by what they do.
  const spacer=bar.querySelector('.toolbar-spacer');
  const menus=[menuFrom('Updates',[$('add-month'),$('full-updates'),$('sync-button')],'Monthly updates: add a month, switch full text, review and publish'),
               menuFrom('Notify',[bar.querySelector('[data-do="slack-followups"]')],'Notify: remind Development Leads in Slack'),
               menuFrom('View',[$('columns-button'),$('toggle-all-epics'),$('expand-button')],'View: columns, expand rows, full screen')];
  {const ref=spacer?spacer.nextSibling:null;menus.forEach(m=>bar.insertBefore(m,ref));}
  // Same toolbar as the Release Planner: Expand all / Collapse all and Full screen sit beside the menus as direct buttons.
  {const ea=$('toggle-all-epics'),fx=$('expand-button'),ref=spacer?spacer.nextSibling:null,last=menus[2].nextSibling;
   const mk=(id,t,fn)=>{const b=document.createElement('button');b.type='button';b.className='button tbm-pill';b.id=id;b.innerHTML='<span>'+t+'</span>';b.onclick=fn;return b;};
   const ex=mk('tb-expand-all','Expand all',()=>{if(ea)ea.click();});
   const fb=mk('tb-full-screen','Full screen',()=>{if(fx)fx.click();});
   bar.insertBefore(ex,last);bar.insertBefore(fb,last);
   const sync=()=>{if(ea){const o=ea.getAttribute('aria-expanded')==='true';ex.firstChild.textContent=o?'Collapse all':'Expand all';ex.disabled=ea.disabled;}if(fx){const o=fx.getAttribute('aria-pressed')==='true';fb.firstChild.textContent=o?'Exit full screen':'Full screen';}};
   [ea,fx].forEach(x=>{if(x)new MutationObserver(sync).observe(x,{attributes:true});});sync();}
  // Group by lives in the View menu; the multi-select is built after load, so move it when it appears.
  const vp=menus[2].querySelector('.tbm-p'),mv=()=>{const w=bar.querySelector('.multi-select:has(#group-by)');if(w){vp.insertBefore(w,vp.firstChild);return true;}return false;};
  if(!mv()){const ob=new MutationObserver(()=>{if(mv())ob.disconnect();});ob.observe(bar,{childList:true});}
  // A dot on Updates while there is something to review and publish.
  const sb=$('sync-button'),ub=menus[0].querySelector('[data-tbm-b]');
  if(sb&&ub){const sync=()=>ub.classList.toggle('tbm-dot',!sb.classList.contains('hidden'));new MutationObserver(sync).observe(sb,{attributes:true,attributeFilter:['class']});sync();}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',review);else review();
window.TbMenu={html,item,close:()=>shut()};
})();
