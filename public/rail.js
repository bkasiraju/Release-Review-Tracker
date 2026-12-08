/* Dock-style side bar: expands on hover/focus with a label under each icon, icons magnify toward the pointer, and it shrinks on leave. */
(function(){
'use strict';
const rail=document.querySelector('.rail');if(!rail)return;
const LABEL={home:'Home',sprints:'Sprints',tds:'Dependencies',tests:'Tests',rotations:'Trust Champion',bugs:'Bugs',hourglass:'Hourglass',epics:'Review',plan:'Planning',status:'V2MOM',xslides:'Slides',about:'About'};
const all=[...rail.querySelectorAll('.rail-button')],fly=document.getElementById('rail-fly'),oth=document.getElementById('rail-others');
const btns=all.filter(b=>!b.closest('.rail-fly'));
all.forEach(b=>{const t=LABEL[b.dataset.page]||b.dataset.label||(b.id==='rail-sources'?'Sources':'');if(!t||b.querySelector('.rail-label'))return;
  const s=document.createElement('span');s.className='rail-label';s.textContent=t;s.setAttribute('aria-hidden','true');b.appendChild(s);b.removeAttribute('title');});
const brand=rail.querySelector('.brand');if(brand)brand.removeAttribute('title');
const reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
function magnify(y){btns.forEach(b=>{const r=b.getBoundingClientRect(),d=y==null?999:Math.abs(y-(r.top+r.height/2)),k=reduce?1:1+.5*Math.exp(-Math.pow(d/58,2));b.style.setProperty('--k',k.toFixed(3));});}
const edge=document.createElement('div');edge.className='rail-edge';edge.innerHTML='<span class="rail-tab"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>';edge.title='Menu';edge.setAttribute('aria-hidden','true');document.body.appendChild(edge);
let hideT=0;const show=()=>{clearTimeout(hideT);rail.classList.add('show','open');edge.classList.add('gone');},hide=()=>{clearTimeout(hideT);hideT=setTimeout(()=>{rail.classList.remove('show','open');edge.classList.remove('gone');magnify(null);},450);};
edge.addEventListener('mouseenter',show);edge.addEventListener('click',show);document.addEventListener('click',e=>{if(!rail.contains(e.target)&&e.target!==edge)hide();});rail.addEventListener('mouseenter',show);rail.addEventListener('mouseleave',hide);
rail.addEventListener('mousemove',e=>{magnify(e.clientY);});
rail.addEventListener('focusin',show);
rail.addEventListener('focusout',e=>{if(!rail.contains(e.relatedTarget)&&!(fly&&fly.contains(e.relatedTarget)))hide();});

/* r115.19 (user, 8 Dec 2026): Others groups the less used pages (Tests, Trust Champion, Bugs, Hourglass) so the critical ones show at first glance.
   Hover or focus on Others opens a flyout beside the rail. It lives in <body>, because the rail's transform and overflow would clip it. */
if(fly&&oth){
  document.body.appendChild(fly);
  const items=()=>[...fly.querySelectorAll('.rail-button')];let flyT=0;
  const place=()=>{const r=oth.getBoundingClientRect(),h=fly.offsetHeight;fly.style.left=Math.round(rail.getBoundingClientRect().right+6)+'px';fly.style.top=Math.round(Math.max(8,Math.min(r.top+r.height/2-h/2,innerHeight-h-8)))+'px';};
  const open=focusFirst=>{clearTimeout(flyT);if(fly.hidden){fly.hidden=false;oth.setAttribute('aria-expanded','true');oth.classList.add('on');place();}if(focusFirst)items()[0].focus();};
  const close=back=>{clearTimeout(flyT);if(!fly.hidden){fly.hidden=true;oth.setAttribute('aria-expanded','false');oth.classList.remove('on');}if(back)oth.focus();};
  const later=()=>{clearTimeout(flyT);flyT=setTimeout(()=>close(false),300);};
  oth.addEventListener('mouseenter',()=>open(false));oth.addEventListener('mouseleave',later);
  oth.addEventListener('click',e=>{e.preventDefault();if(e.detail>0){open(false);return;}fly.hidden?open(true):close(false);}); // a mouse click only opens (hover already did, so a toggle would close it); keyboard Enter/Space (detail 0) toggles and moves into the menu
  oth.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowRight'){e.preventDefault();open(true);}else if(e.key==='Escape'&&!fly.hidden){e.preventDefault();e.stopPropagation();close(true);}});
  fly.addEventListener('mouseenter',()=>{clearTimeout(flyT);show();});fly.addEventListener('mouseleave',()=>{later();hide();});
  fly.addEventListener('keydown',e=>{const it=items(),i=it.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();it[(i+(e.key==='ArrowDown'?1:it.length-1))%it.length].focus();}
    else if(e.key==='Home'||e.key==='End'){e.preventDefault();it[e.key==='Home'?0:it.length-1].focus();}
    else if(e.key==='Escape'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();close(true);}
    else if(e.key==='Tab'){e.preventDefault();close(true);if(!e.shiftKey){const n=btns[btns.indexOf(oth)+1];if(n)n.focus();}}});
  fly.addEventListener('focusout',e=>{if(!fly.contains(e.relatedTarget)&&e.relatedTarget!==oth){close(false);if(!rail.contains(e.relatedTarget))hide();}});
  fly.addEventListener('click',e=>{if(e.target.closest('[data-page]'))setTimeout(()=>{close(false);hide();},0);}); // the hub's document click handler opens the page
  document.addEventListener('click',e=>{if(!fly.hidden&&!fly.contains(e.target)&&!oth.contains(e.target))close(false);});
  addEventListener('resize',()=>{if(!fly.hidden)place();});
}

/* Daily Chronicle was removed from the side bar (user, 7 Dec 2026). */
})();
