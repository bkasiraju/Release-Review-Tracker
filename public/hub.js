/* Team hub core: shared team context, page registry/router, home tiles, GUS delta-save queue.
 * Pages call Hub.register({id,label,icon,tone,desc,render(el,hub),stat?(home,hub)}) and read Hub.team. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(n,t)=>window.ReviewIcons?window.ReviewIcons.icon(n,t):'';
const call=(a,d)=>window.api(a,d);
// User-level preferences kept in this browser (localStorage) with a backend copy: the default team and the default planner view.
const LS='cfs.hub.defaultTeam';
try{localStorage.removeItem('cfs.hub.team');}catch{/* private mode */} // retired: last-selected team was remembered implicitly
const ALL={Id:'all',Name:'All CFS teams',short:'All teams'};
const H={teams:[],team:ALL,pages:new Map(),current:null,esc,icon,call,GUS:'https://gus.lightning.force.com/lightning/r/'};
const listeners=new Set();

// ── Team context ────────────────────────────────────────────────────────────
const keyFor=t=>t.short==='MQ'?/message queue|\bmq\b/i:t.short==='MAPS'?/\bmaps\b|managed async/i:new RegExp(String(t.Name).split(/\s+/)[0].replace(/[^a-z0-9]/gi,''),'i');
const first=t=>String(t.Name).split(/\s+/)[0].toLowerCase();
/** Teams that share a first word (VegaCache / VegaCache FACE): the longer name needs its other words too, the shorter one must not claim the longer one's names. */
const tMatch=(t,name)=>{
  const n=String(name);if(!keyFor(t).test(n))return false;
  const sibs=(H.teams||[]).filter(x=>x.Id!==t.Id&&first(x)===first(t)&&x.short!=='MQ'&&x.short!=='MAPS');if(!sibs.length)return true;
  const rest=x=>String(x.Name).split(/\s+/).slice(1).filter(w=>w.length>1).map(w=>new RegExp('\\b'+w.replace(/[^a-z0-9]/gi,'')+'\\b','i'));
  const mine=rest(t);if(mine.length&&!mine.every(r=>r.test(n)))return false;
  return !sibs.some(x=>rest(x).length>mine.length&&rest(x).every(r=>r.test(n)));
};
H.teamMatches=name=>!name||(H.team.Id==='all'?!H.team.multi||H.team.multi.some(t=>tMatch(t,name)):tMatch(H.team,name));
/** Identity of the current team choice, including a multi-team selection (which behaves as "all teams" narrowed to the ticked teams). */
H.teamKey=()=>H.team.Id+(H.team.multi?':'+H.team.multi.map(t=>t.Id).join(','):'');
// localStorage first; when the browser blocks it (sandboxed frame) the same preference is kept per user in the backend
let memDefault=null,storageOk=true;
try{localStorage.setItem('cfs.probe','1');localStorage.removeItem('cfs.probe');}catch{storageOk=false;}
H.loadDefaultTeam=async()=>{
  if(storageOk){try{memDefault=localStorage.getItem(LS);}catch{storageOk=false;}}
  if(!memDefault){try{memDefault=(await call('pref-get',{})).defaultTeam||null;}catch{/* the backend copy is optional */}} // the saved copy survives a cleared or blocked browser storage
  return memDefault;
};
H.defaultTeam=()=>memDefault;
H.setDefaultTeam=id=>{
  memDefault=id&&id!==memDefault?id:null;
  if(storageOk){try{memDefault?localStorage.setItem(LS,memDefault):localStorage.removeItem(LS);}catch{storageOk=false;}}
  call('pref-set',{defaultTeam:memDefault}).catch(e=>window.toast?.('Could not save the default team: '+e.message,true));
};
// Default planner view (Group by + Outcome options), per user: this browser first, the backend copy when storage is blocked or cleared.
const LSV='cfs.hub.planView';let memView;
const okView=v=>v&&typeof v==='object'&&/^(project|outcome|priority|line|theme|wsowner|eowner|method)$/.test(v.group)?{group:v.group,...(/^(epics|projects)$/.test(v.ogrp)?{ogrp:v.ogrp}:{}),...(/^(goal|theme|name)$/.test(v.elabel)?{elabel:v.elabel}:{})}:null;
H.loadPlanView=async()=>{if(memView!==undefined)return memView;let v=null;
  if(storageOk){try{v=okView(JSON.parse(localStorage.getItem(LSV)||'null'));}catch{/* bad or blocked */}}
  if(!v){try{v=okView((await call('pref-get',{})).planView);}catch{/* optional */}}
  return memView=v;};
H.planView=()=>memView||null;
/** Save (or clear with null) this user's default planner view. Resolves true once the backend copy is saved. */
H.setPlanView=async v=>{memView=okView(v);
  if(storageOk){try{memView?localStorage.setItem(LSV,JSON.stringify(memView)):localStorage.removeItem(LSV);}catch{storageOk=false;}}
  for(let i=0;i<3;i++){try{await call('pref-set',{planView:memView});return true;}catch(e){if(i===2){if(!storageOk)window.toast?.('Could not save your default view: '+e.message,true);return false;}await new Promise(r=>setTimeout(r,700*(i+1)));}}};
H.hasTeam=()=>H.team.Id!=='all';
H.onTeam=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
/** The team in the URL (`#/plan?full&team=<Id>`, or `team=all`), so every page link is team-specific and shareable. */
H.hashTeam=()=>(location.hash.match(/[?&]team=([A-Za-z0-9]+)/)||[])[1]||null;
H.syncUrl=()=>{
  if(!H.teams||!H.teams.length||H.current==='audit')return; // the hidden audit page keeps its own #audit-log address
  const m=location.hash.match(/^#\/([a-z]+)(?:\/[^?]*)?(?:\?(.*))?$/),id=m?m[1]:(H.current||'home');
  const path=m?location.hash.split('?')[0]:'#/'+id,q=((m&&m[2])||'').split('&').filter(x=>x&&!/^teams?=/.test(x));
  q.push('team='+encodeURIComponent(H.team.Id));if(H.team.multi)q.push('teams='+encodeURIComponent(H.team.multi.map(t=>t.Id).join(',')));
  const h=path+'?'+q.join('&');if(h!==location.hash)history.replaceState(null,'',h);
};
/** A team choice from several team ids: a synthetic "all teams" narrowed to the ticked teams (one team when only one is valid). */
const multiOf=id=>{const ts=id.map(i=>H.teams.find(t=>t.Id===i)).filter(Boolean);return ts.length>1?{Id:'all',Name:ts.map(t=>t.short||t.Name).join(', '),short:ts.length>2?(ts[0].short||ts[0].Name)+' + '+(ts.length-1)+' more':ts.map(t=>t.short||t.Name).join(' + '),multi:ts}:ts[0]||ALL;};
H.hashTeams=()=>{const m=location.hash.match(/[?&]teams=([A-Za-z0-9,%]+)/);return m?decodeURIComponent(m[1]).split(',').filter(Boolean):[];};
// ── Product Tag filter (r115.39, phase 1): narrows Team Hub, Sprints, Team Dependencies, Test Failures and Bugs to work items with this tag. Per team; sprint history stays team-wide (GUS sprint totals are not split by tag).
// r115.44 (user, 22 Dec 2026: "Keep this as user saved configuration"): the choice is this user's own saved setting per team: localStorage cfs.hub.tags first, the backend pref copy (pref-set {tags}) when storage is blocked or cleared. Never shared with other users. ──
const TAGS=new Map(),TAGGED_PAGES=/^(home|sprints|tds|tests|bugs)$/,TAGGED=/^(hub-(home|tests|bugs|bug-trend|bug-trend-items|sla|tds|members)|sprint-(initial|data))$/,validTag=v=>{const ps=String(typeof v==='string'?v:'').split(',').map(x=>x.trim()).filter(Boolean);return ps.length&&ps.length<=TAG_MAX&&ps.every(x=>/^[a-zA-Z0-9]{15,18}$/.test(x))?[...new Set(ps)].sort().join(','):'';},TAG_MAX=20; /* r115.42 (user, 22 Dec 2026): several tags = a sorted comma list (backend hub.tagIds, at most 20); any bad part = no filter */
H.tagId='';H.tagList=[];
H.tagOn=()=>H.hasTeam()&&!H.team.multi&&TAGGED_PAGES.test(H.current||'home');
H.tag=()=>H.tagOn()?H.tagId:'';
H.tagIds=()=>H.tag()?H.tag().split(','):[];
H.tagName=()=>{const ns=H.tagIds().map(i=>(H.tagList.find(x=>x.id===i)||{}).name).filter(Boolean);return ns.length>2?ns[0]+' + '+(ns.length-1)+' more':ns.join(' + ');};
const tagSave=()=>{TAGS.set(H.team.Id,H.tagId);}; /* r115.44: '' is kept too, so a cleared choice is not replaced by the saved one later in the visit */
const LST='cfs.hub.tags',T15=id=>String(id||'').slice(0,15),tagsDirty=new Map(),tagsTimer=new Map();let memTags=null,tagsLoad=null,tagsFull=false; /* tagsFull: memTags holds the whole saved list (browser or backend read), so it may be written back to the browser */ /* tagsDirty: team -> value chosen this visit, so a late backend copy never undoes it (review r115.44) */
const okTags=o=>{const r={};if(o&&typeof o==='object'&&!Array.isArray(o))for(const [k,v] of Object.entries(o).slice(0,200)){const t=validTag(v);if(/^[a-zA-Z0-9]{15}$/.test(k)&&t)r[k]=t;}return r;};
/** This user's saved tags: this browser first; the backend copy only when the browser has none (blocked or cleared storage). */
function loadTags(){if(tagsLoad)return tagsLoad;
  if(storageOk){try{const raw=localStorage.getItem(LST);if(raw!=null){memTags=okTags(JSON.parse(raw));tagsFull=true;}}catch{/* bad or blocked */}}
  tagsLoad=memTags?Promise.resolve(memTags):call('pref-get',{}).then(r=>{const m=okTags(r&&r.tags);for(const [k,v] of tagsDirty)v?m[k]=v:delete m[k];memTags=m;tagsFull=true;tagsStore();return m;},()=>{const m={};for(const [k,v] of tagsDirty)if(v)m[k]=v;memTags=m;return m;}); /* a failed read is never written to the browser: a partial copy there would hide the backend one next time */
  return tagsLoad;}
const savedTag=id=>memTags&&memTags[T15(id)]||'';
function tagsStore(){if(storageOk&&memTags&&tagsFull){try{localStorage.setItem(LST,JSON.stringify(memTags));}catch{storageOk=false;}}}
/** Save the user's choice for this team (browser at once, backend 400 ms later, retried). The backend merges this one team into the saved list
 *  (pref-set {tagTeam, tag}), so a stale or not yet loaded browser copy never replaces the other teams' tags. An inactive tag dropped by the team check is not saved. */
function tagPersist(id,v){const k=T15(id);if(!/^[a-zA-Z0-9]{15}$/.test(k))return;tagsDirty.set(k,v);
  if(memTags){v?memTags[k]=v:delete memTags[k];tagsStore();}
  clearTimeout(tagsTimer.get(k));tagsTimer.set(k,setTimeout(async()=>{for(let i=0;i<3;i++){try{await call('pref-set',{tagTeam:k,tag:tagsDirty.get(k)||''});return;}catch(e){if(i===2){if(!storageOk)window.toast?.('Could not save your product tag: '+e.message,true);return;}await new Promise(r=>setTimeout(r,700*(i+1)));}}},400));}
function tagPaint(){
  const l=$('hub-tagl'),sel=$('hub-tag');if(!l||!sel)return;
  const show=H.tagOn()&&H.tagList.length>0;l.hidden=!show;if(!show)return;
  sel.innerHTML=`<option value="">All product tags</option>`+H.tagList.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  const on=new Set(H.tagId?H.tagId.split(','):[]);[...sel.options].forEach(o=>{o.selected=o.value?on.has(o.value):!on.size;});l.classList.toggle('on',!!H.tagId);tagPicker(sel); /* r115.42 (user, 22 Dec 2026): searchable multi-select like TEAM; the hidden native multiple select stays the source of truth */
  const t=$('hub-team');if(t&&l.previousElementSibling!==t.closest('label'))t.closest('label').after(l);
}
H.tagPaint=tagPaint;
/** Switch teams: restore this team's tag (this visit's choice, else the user's saved one) at once (so the first draw is already filtered), then validate it against the team's active tags. */
function tagTeam(){
  const lt=loadTags(),pick=()=>validTag(TAGS.has(H.team.Id)?TAGS.get(H.team.Id):savedTag(H.team.Id));
  H.tagId=H.hasTeam()&&!H.team.multi?pick():'';H.tagList=[];tagPaint();
  if(!H.hasTeam()||H.team.multi)return;
  const id=H.team.Id;
  Promise.all([call('hub-tags',{teamId:id}),lt]).then(([r])=>{
    if(H.team.Id!==id)return;H.tagList=r.tags||[];
    const want=TAGS.has(id)?H.tagId:(H.tagId||pick()); /* the backend copy may arrive after the first draw */
    const ok=want?want.split(',').filter(i=>H.tagList.some(t=>t.id===i)).join(','):'';
    if(ok!==H.tagId){H.tagId=ok;tagSave();H.bustTagged();membersCache=new Map();tagPaint();window.dispatchEvent(new Event('hub:tag'));renderCurrent();return;} /* r115.39: a saved tag that is no longer active also reaches Sprints */
    tagPaint();
  }).catch(()=>{if(H.team.Id!==id)return;H.tagList=[];const had=H.tagId;H.tagId='';tagPaint(); /* review r115.44: the picker is hidden when the tag list fails, so never keep a filter the user cannot see or clear (in memory only: the saved choice is kept) */
    if(had){H.bustTagged();membersCache=new Map();window.dispatchEvent(new Event('hub:tag'));renderCurrent();}});
}
H.setTag=v=>{v=validTag(v);if(v===H.tagId)return;H.tagId=v;tagSave();tagPersist(H.team.Id,v);H.bustTagged();membersCache=new Map();tagPaint();window.dispatchEvent(new Event('hub:tag'));renderCurrent();};
H.setTeam=id=>{
  if(Array.isArray(id))H.team=multiOf(id);
  else H.team=H.teams.find(t=>t.Id===id)||ALL;
  H.syncUrl();
  $('hub-team').value=H.team.Id;H.syncSelects();setCrumb();tagTeam();
  window.dispatchEvent(new Event('hub:team'));
  for(const fn of listeners)fn(H.team);
  renderCurrent();
};
H.needTeam=el=>{
  if(H.hasTeam())return false;
  el.innerHTML=`<div class="empty-state hub-empty">${icon('users','blue')}<h3>Select a team</h3><p>This page shows GUS data for one scrum team. Pick a team in the filter above.</p></div>`;
  return true;
};
let membersCache=new Map();
H.members=async()=>{const id=H.team.Id,k=id+'|'+H.tag();if(!membersCache.has(k))membersCache.set(k,call('hub-members',{teamId:id}).then(r=>r.members,e=>{membersCache.delete(k);throw e;}));return membersCache.get(k);};
let picks;H.picklists=()=>picks||(picks=call('hub-picklists',{}).catch(e=>{picks=null;throw e;}));

// ── Registry + router ───────────────────────────────────────────────────────
H.register=page=>{H.pages.set(page.id,page);};
const NAV=['home','sprints','tds','tests','rotations','bugs','hourglass','epics','plan','status','xslides','about'];
/** Breadcrumb follows the team dropdown and the active page: <Team> / <Page>. */
function setCrumb(){const c=document.querySelector('.page-heading .breadcrumb'),p=H.pages.get(H.current);if(!c||!p||!H.team)return;c.innerHTML=`${esc(H.team.short||H.team.Name)} <span aria-hidden="true">/</span> <strong>${esc(p.label)}</strong>`;const t=document.querySelector('#hub-nav .hub-tab-label');if(t)t.textContent=`${H.team.short||H.team.Name} - ${p.label}`;}
/** Team-scoped GUS destination for the active tab: the team's related list in GUS (Sprints, Epics, Team Dependencies, Work...). */
const TEAM_REL={home:'',sprints:'Sprints__r',tds:'Our_Dependencies__r',tests:'Work__r',rotations:'Scrum_Team_Members__r',bugs:'Work__r',hourglass:'Work__r',epics:'Epics__r',plan:'Planned_Releases__r',status:'Epics__r'};
const TEAM_LBL={home:'team',sprints:'Sprints',tds:'Team Dependencies',tests:'work items',rotations:'team members',bugs:'work items',hourglass:'work items',epics:'Epics',plan:'Planned Releases',status:'Epics'};
const HOURGLASS_URL='https://git.soma.salesforce.com/pages/core-foundational-services/hourglass/';
H.gusTabUrl=id=>{if(id==='hourglass')return HOURGLASS_URL;const t=H.team;if(t&&t.Id&&t.Id!=='all'&&/^[a-zA-Z0-9]{15,18}$/.test(t.Id)){const rel=TEAM_REL[id];return `${H.GUS}ADM_Scrum_Team__c/${t.Id}/${rel?'related/'+rel+'/view':'view'}`;}
  const l=(GUS_LINKS[id]||GUS_LINKS.home).find(x=>!/^New/.test(x[0]))||(GUS_LINKS.home)[2];return l?l[1]:GL+'ADM_Epic__c/list?filterName=Recent';};
const tabTip=id=>id==='hourglass'?'Open Hourglass':`Open ${TEAM_LBL[id]||'team'} for ${H.team?(H.team.short||H.team.Name):'the team'} in GUS`;
function renderNav(){setCrumb(); // only the active tab shows; the left rail switches pages
  $('hub-nav').innerHTML=NAV.filter(id=>H.pages.has(id)&&id===H.current) .map(id=>{const p=H.pages.get(id),on=id===H.current;
    return `<button data-page="${id}" class="${on?'selected':''}" aria-pressed="${on}" ${on?'aria-current="page"':''}>${icon(p.icon,p.tone)} <span class="hub-tab-label">${esc(H.team?(H.team.short||H.team.Name)+' - ':'')}${esc(p.label)}</span></button>${on&&id!=='about'?`<a class="hub-tab-gus" href="${H.gusTabUrl(id)}" target="_blank" rel="noopener noreferrer" title="${tabTip(id)}" aria-label="${tabTip(id)} (opens a new tab)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7"/></svg></a>`:''}`;}).join('');
  document.querySelectorAll('.rail-button[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===H.current));{const o=document.getElementById('rail-others');if(o)o.classList.toggle('active',!!document.querySelector('#rail-fly [data-page="'+H.current+'"]'));} // r115.19: Others is active while one of its pages shows
}
function legacy(view){const b=document.querySelector(`[data-view="${view}"]`);if(b)b.click();}
function renderCurrent(){
  const p=H.pages.get(H.current);if(!p||p.legacy)return;
  parkOverview();const el=$('hub-page');el.innerHTML=''; // overview-panel is app.js-owned: never let a page re-render destroy it
  if(p.needsTeam&&!(p.multi&&H.team.multi)&&H.needTeam(el))return;
  try{p.render(el,H);}catch(e){el.innerHTML=`<div class="empty-state hub-empty"><h3>Could not load ${esc(p.label)}</h3><p>${esc(e.message)}</p></div>`;}
}
/** "Open in GUS" shortcuts per page: create / list the records that page is about. */
const GL='https://gus.lightning.force.com/lightning/o/',gnew=o=>GL+o+'/new',glist=o=>GL+o+'/list?filterName=Recent';
const GUS_LINKS={
  home:[['New Epic',gnew('ADM_Epic__c'),1],['New work item',gnew('ADM_Work__c')],['Epics',glist('ADM_Epic__c')],['Work items',glist('ADM_Work__c')]],
  epics:[['New Epic',gnew('ADM_Epic__c'),1],['All epics',glist('ADM_Epic__c')],['New work item',gnew('ADM_Work__c')]],
  sprints:[['Sprints',glist('ADM_Sprint__c')],['Work items',glist('ADM_Work__c')],['New work item',gnew('ADM_Work__c'),1]],
  tds:[['New team dependency',gnew('ADM_Team_Dependency__c'),1],['All TDs',glist('ADM_Team_Dependency__c')]],
  plan:[['New Epic',gnew('ADM_Epic__c'),1],['Epics',glist('ADM_Epic__c')],['Projects',glist('PPM_Project__c')],['Programs',glist('PPM_Program__c')]],
  tests:[['New work item',gnew('ADM_Work__c'),1],['Work items',glist('ADM_Work__c')]],
  bugs:[['New bug',gnew('ADM_Work__c'),1],['Work items',glist('ADM_Work__c')]],
  status:[['Epics',glist('ADM_Epic__c')],['New Epic',gnew('ADM_Epic__c')]],
  rotations:[['Work items',glist('ADM_Work__c')]]
};
/** Keep the "Open in GUS" bar directly below the page heading (pages re-render their own markup). */
let gusEl=null; // keep a handle: the planner re-renders its markup and would otherwise orphan the bar
/** Top bar, after the theme toggle: TEAM, Onboard Team (hub-teams.js), then "Back to Team Hub" on every page but Team Hub (CSS order). Only when the top bar is hidden do they sit at the right end of the page bar. */
function placeTeam(){placeTeam0();tagPaint();}
function placeTeam0(){
  const t=document.querySelector('label.hub-team'),bar=$('dashboard-controls');let back=document.getElementById('pl-back');
  const want=H.current==='plan'?'':H.current==='home'?'hub':'1'; // '' = the planner draws its own (it checks unsaved changes)
  if(back&&(back.dataset.gen||'')!==want){back.remove();back=null;}
  const arrow='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4 6 10l6 6M6 10h10"/></svg>';
  if(!back&&H.current&&want==='hub'){ // r115.19 (user, 8 Dec 2026): Team Hub gets Back to Hub = the GUS Apps home page (the link r91 removed), after Onboard Team
    back=document.createElement('a');back.href='/';back.target='_top';back.id='pl-back';back.className='pl-back';back.dataset.gen='hub';back.title='Back to Hub — the GUS Apps home page';
    back.innerHTML=arrow+'<span>Back to Hub</span>';}
  if(!back&&H.current&&want==='1'){ // r115.17 (user, 8 Dec 2026): every other page gets Back to Team Hub too, after Onboard Team
    back=document.createElement('a');back.href='#/home';back.id='pl-back';back.className='pl-back';back.dataset.gen='1';back.title='Back to Team Hub — Team Hub for this team';
    back.innerHTML=arrow+'<span>Back to Team Hub</span>';back.onclick=ev=>{ev.preventDefault();H.go('home');};}
  const tb=document.querySelector('.topbar-right'),top=tb&&tb.getClientRects().length?tb:null; // the top bar also shows on the full-tab planner (r115): use it whenever it is visible
  if(back){const host=top||document.querySelector('.dashboard-bar');if(host&&back.parentNode!==host)host.append(back);}
  if(!t)return;
  if(top){if(t.parentNode!==top)top.append(t);return;}
  if(!bar)return;
  if(back&&back.parentNode===bar){if(t.parentNode!==bar||t.nextElementSibling!==back)bar.insertBefore(t,back);}
  else if(t.parentNode!==bar||[...bar.children].filter(x=>!x.classList.contains('tm-open')).pop()!==t)bar.append(t); // the Onboard Team button (hub-teams.js) always sits last
}
H.placeTeam=placeTeam;
function placeGus(){
  placeTeam();
  const el=gusEl||$('gus-links'),hp=$('hub-panel');if(!el||!hp)return;
  const vis=x=>!x.closest('.hidden')&&x.getClientRects().length,h=[...document.querySelectorAll('main .executive-heading')].find(vis);
  const sum=$('selected-release-summary');let row=$('ctl-row');
  /* the selected-release chips sit inline, right after the release picker's + button, instead of on a row of their own */
  {const nb=$('new-release');if(sum&&nb&&nb.parentNode&&sum.previousElementSibling!==nb)nb.after(sum);}
  /* Release Planning: the Open-in-GUS chips sit inline, directly before the planner's Full screen / Export template / Import controls */
  const pb=document.body.dataset.hub==='plan'?[...document.querySelectorAll('.pl-planner-btns')].find(vis):null;
  if(pb){if(el.parentNode!==pb||pb.firstElementChild!==el)pb.prepend(el);if(row&&!row.children.length)row.remove();return;}
  if(h){if(h.nextElementSibling!==el)h.after(el);if(row&&!row.children.length)row.remove();}
  else{/* one line: "Open in GUS" links on the left, selected release chips on the right */
    if(!row){row=document.createElement('div');row.id='ctl-row';}
    if(row.nextElementSibling!==hp)hp.before(row);
    if(el.parentNode!==row)row.prepend(el);
    }
}
let gusObs;function watchGus(){if(gusObs)return;const m=document.querySelector('main')||document.body;gusObs=new MutationObserver(placeGus);gusObs.observe(m,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});}
const GUS_BAR=new Set(['plan','epics']);
function renderGusLinks(id){
  let el=gusEl||$('gus-links');
  if(!el){el=document.createElement('nav');el.id='gus-links';el.className='gus-links';el.setAttribute('aria-label','Open in GUS');$('hub-panel').before(el);watchGus();}gusEl=el;
  el.hidden=!GUS_BAR.has(id);   // "Open in GUS" + "V2MOM Import" belong to Release Planning and Release Review only (user, 4 Dec 2026)
  const l=GUS_LINKS[id]||GUS_LINKS.home;
  const ext='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7"/></svg>',item=([t,u])=>`<a class="gus-mi" role="menuitem" tabindex="-1" href="${u}" target="_blank" rel="noopener noreferrer">${t}${ext}</a>`;
  const mk=l.filter(x=>/^New /.test(x[0])),go=l.filter(x=>!/^New /.test(x[0]));
  el.innerHTML=`<div class="gus-menu"><button type="button" class="gus-link primary gus-mbtn" aria-haspopup="menu" aria-expanded="false" aria-controls="gus-menu-list">Open in GUS<svg class="gus-car" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg></button><div class="gus-mlist" id="gus-menu-list" role="menu" aria-label="Open in GUS" hidden>${mk.length?'<span class="gus-mh" role="presentation">Create</span>'+mk.map(item).join(''):''}${go.length?'<span class="gus-mh" role="presentation">Go to list</span>'+go.map(item).join(''):''}</div></div><button type="button" class="gus-link gus-v2" data-v2mom-open title="Import V2MOM measures from a sheet as GUS projects for this team">V2MOM Import</button>`;
}
/** While a report is being made or saved the open page is locked: any other page switch (from whatever code) is refused, the address is put back, and the caller is logged so the cause can be found. */
/** Header status for any long-running work: const done=H.busy('Writing the AI summary…'); done() or done('Done text'). Several can run; the latest text shows. */
const BUSY=[];
H.busy=(text)=>{const j={text},el=()=>document.getElementById('ri-busy'),show=()=>{const e=el();if(!e)return;const l=BUSY[BUSY.length-1];e.hidden=!l;e.classList.remove('done','bad');e.textContent=l?l.text:'';};
  BUSY.push(j);show();let fin=false;
  const f=(msg,bad)=>{if(fin)return;fin=true;const i=BUSY.indexOf(j);if(i>=0)BUSY.splice(i,1);show();if(msg){const e=el();if(e&&!BUSY.length){e.hidden=false;e.classList.toggle('bad',!!bad);e.classList.toggle('done',!bad);e.textContent=msg;clearTimeout(H._busyT);H._busyT=setTimeout(()=>{if(!BUSY.length){e.hidden=true;e.textContent='';}},bad?8000:4000);}}};
  f.set=t=>{j.text=t;show();};return f;};
H.lockNav=()=>{const L={page:H.current,hash:location.hash};H._lock=L;const t=setTimeout(()=>{if(H._lock===L)H._lock=null;},600000);return()=>{clearTimeout(t);setTimeout(()=>{if(H._lock===L)H._lock=null;},3000);};};
H.go=(id,opts={})=>{
  if(H._lock&&id!==H._lock.page&&!opts.force){try{const st=new Error('blocked navigation to '+id).stack;console.warn(st);sessionStorage.setItem('cfsNavBlocked',String(st).slice(0,1500));history.replaceState(null,'',H._lock.hash);}catch(_){/* best effort */}return;}
  if(id!=='home')parkOverview();
  const p=H.pages.get(id)||H.pages.get('home');id=p.id;
  H.current=id;document.body.dataset.hub=id;
  const own=!p.legacy;$('hub-panel').classList.toggle('hidden',!own);document.body.classList.toggle('hub-own',own);
  if(p.legacy)legacy(p.legacy);
  if(id!=='plan')document.querySelectorAll('#pl-back').forEach(x=>x.remove());
  renderNav();renderCurrent();renderGusLinks(id);placeGus();
  if(!opts.silent&&id!=='audit'&&!new RegExp('^#/'+id+'(/|\\?|$)').test(location.hash))history.pushState(null,'','#/'+id);
  if(H.team)H.syncUrl();
  window.scrollTo(0,0);
};


// ── Read cache: in-flight dedupe + short TTL so tab switches and reloads are instant; Refresh/saves bust it ──
const READ=/^(hub-(home|tests|people|teams|bugs|sla|tds|rotation|champion|members|picklists)|sprint-(initial|history|data))$/,TTL=45000,cache=new Map();
H.bust=()=>cache.clear();
H.bustTagged=()=>{for(const [k,v] of [...cache])if(TAGGED.test(v.a))cache.delete(k);}; /* r115.39: a Product Tag change drops only the tagged reads (teams, people, picklists, sprint history stay cached) */
function installCache(){
  const raw=window.api;if(!raw||raw.__cached)return;
  const wrapped=(a,d={},m)=>{
    if(TAGGED.test(a)&&d&&d.teamId&&H.team&&d.teamId===H.team.Id&&H.tag()&&!d.tagId)d={...d,tagId:H.tag()};
    if(!READ.test(a))return raw(a,d,m);
    const k=a+JSON.stringify(d),hit=cache.get(k);
    if(hit&&Date.now()-hit.t<TTL)return hit.p;
    const p=raw(a,d,m);cache.set(k,{p,t:Date.now(),a});p.catch(()=>{if(cache.get(k)&&cache.get(k).p===p)cache.delete(k);});return p;
  };
  wrapped.__cached=true;window.api=wrapped;
  document.addEventListener('click',e=>{if(e.target.closest('[data-refresh],#sp-refresh'))H.bust();},true);
}
H.prefetch=teamId=>{if(!teamId||teamId==='all')return;const go=()=>['hub-tds','hub-sla','hub-rotation','hub-champion','sprint-initial','sprint-history'].forEach(a=>call(a,{teamId}).catch(()=>{}));(window.requestIdleCallback?window.requestIdleCallback(go,{timeout:1}):setTimeout(go,1));};
// ── Delta saves to GUS ──────────────────────────────────────────────────────
// Optimistic UI. Every record saves independently and in parallel (own debounce, own request, up to MAX_PAR at once),
// so one slow or failing record never delays or rolls back another. Network errors/timeouts retry once; the status chip
// shows saving/saved/failed so the user always sees the outcome.
const MAX_PAR=6,pending=new Map(),waiting=[];let running=0,failed=0,lastOk=null;
function chip(){
  const el=$('gus-sync');if(!el)return;
  const n=pending.size+waiting.length+running;
  el.className='gus-sync '+(n?'busy':failed?'bad':lastOk?'ok':'');
  el.textContent=n?`Saving ${n} change${n>1?'s':''} to GUS…`:failed?`${failed} change${failed>1?'s':''} not saved — see message`:lastOk?`Saved to GUS · ${lastOk}`:'';
}
async function send(e){
  const run=()=>call('gus-update',{teamId:H.team&&H.team.Id,updates:[{object:e.object,id:e.id,fields:e.fields}]});
  let r;
  try{r=await run();}catch(err){await new Promise(ok=>setTimeout(ok,600));r=await run();}
  return r.results[0];
}
async function pump(){
  while(running<MAX_PAR&&waiting.length){
    const e=waiting.shift();running++;chip();
    send(e).then(res=>{
      if(res&&res.ok){e.onDone&&e.onDone(true);lastOk=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});failed=0;H.bust&&H.bust();}
      else{failed++;e.undo&&e.undo();window.toast?.(`GUS did not save ${e.label||'the change'}: ${(res&&res.error)||'unknown error'}`,true);e.onDone&&e.onDone(false);}
    }).catch(err=>{failed++;e.undo&&e.undo();e.onDone&&e.onDone(false);window.toast?.(`Could not reach GUS for ${e.label||'the change'}: ${err.message}`,true);})
      .finally(()=>{running--;chip();pump();});
  }
}
/** Queue a delta. `undo` restores the UI if GUS rejects it. delay: 0 for pickers, ~400 for typed text. */
H.save=({object,id,fields,undo,label,delay=0,onDone})=>{
  const key=object+':'+id,e=pending.get(key)||{object,id,fields:{},label,undos:[],dones:[]};
  Object.assign(e.fields,fields);e.undos.push(undo);e.dones.push(onDone);
  e.undo=()=>e.undos.slice().reverse().forEach(u=>u&&u());e.onDone=ok=>e.dones.forEach(d=>d&&d(ok));
  pending.set(key,e);chip();
  clearTimeout(e.timer);
  e.timer=setTimeout(()=>{pending.delete(key);waiting.push(e);pump();},delay);
};
/** Generic inline editing: <select|input data-edit="ADM_Work__c" data-id data-field data-type="num|text|date" data-prev>. */
H.bindEdit=(root,apply)=>{
  root.addEventListener('change',ev=>{
    const el=ev.target.closest('[data-edit]');if(!el)return;
    const {edit:object,id,field,type}=el.dataset,prev=el.dataset.prev??'';let raw=el.value,val;
    if(type==='num'){val=raw===''?null:Number(raw);if(val!==null&&(!Number.isFinite(val)||val<0)){el.value=prev;return window.toast?.('Enter a positive number.',true);}}
    else if(type==='date'||type==='ref')val=raw||null;else val=raw;
    if(String(val??'')===String(prev))return;
    const restore=()=>{el.value=prev;el.dataset.prev=prev;apply&&apply(id,field,prev===''?null:(type==='num'?Number(prev):prev),true);el.classList.remove('saving');};
    el.dataset.prev=String(val??'');el.classList.add('saving');
    apply&&apply(id,field,val,false);
    H.save({object,id,fields:{[field]:val},undo:restore,label:el.dataset.label||field,delay:type==='text'?400:0,onDone:()=>el.classList.remove('saving')});
  });
};
H.options=(list,value)=>{const set=[...new Set([...(value&&!list.includes(value)?[value]:[]),...list])];return set.map(o=>`<option${o===value?' selected':''}>${esc(o)}</option>`).join('');};

// ── Home ────────────────────────────────────────────────────────────────────
const fmtDate=d=>d?new Date(d+'T00:00:00').toLocaleDateString([],{month:'short',day:'numeric'}):'';
const daysLeft=end=>Math.max(0,Math.ceil((new Date(end+'T23:59:59')-Date.now())/864e5));
H.currentRota=rows=>{const n=new Date(),t=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');return (rows||[]).find(r=>r.start<=t&&r.end>=t)||null;};
function tile(p,stat){
  const soon=p.soon;
  return `<button class="hub-tile${soon?' soon':''}" data-go="${p.id}"><span class="hub-tile-head">${icon(p.icon,p.tone)}<strong>${esc(p.label.replace(/\s*\((Monthly|Quarterly)\)/,""))}</strong>${soon?'<em class="hub-soon">Coming soon</em>':''}<svg class="hub-tile-go" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="hub-tile-stat${stat&&stat.big!=null?'':' nobig'}">${stat&&stat.big!=null?`<b>${esc(stat.big)}</b>`:''}<small>${esc((stat&&stat.text)||p.desc)}</small></span>${stat&&stat.chips?`<span class="hub-tile-chips">${stat.chips}</span>`:''}</button>`;
}
const groupKey=t=>t.key||null;
const GROUPS=()=>(H.groups&&H.groups.length?H.groups:['maps','mq','vegacache','vegastore','caching']);
const initials=n=>String(n).split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join('').toUpperCase();
let peopleData=null;
const peopleByGroup=new Map();/** every roster loaded so far, keyed by group: loading another team's roster must not hide this one */
const rosterOf=g=>{if(!peopleByGroup.has(g)){try{const c=JSON.parse(localStorage.getItem('hub-people2-'+g)||'null');if(c&&c.d)peopleByGroup.set(g,c.d);}catch(_){}}return peopleByGroup.get(g)||null;};
/** r115.40 (user, 22 Dec 2026): Team Hub roster setting. "Show all" is session-only per group (memory); the hidden list is shared (hub-roster-save, revision-checked) and changes this card only. */
const rosterAll=new Set();let rosterFocus='';
function rosterEdit(g,d,done,from){
  if(document.querySelector('.hub-ros-ov'))return;
  const hid=new Set(d.hidden||[]),id15=p=>String(p.id).slice(0,15);
  const share=(H.teams||[]).filter(t=>t&&t.Id!=='all'&&groupKey(t)===g).map(t=>t.short||t.Name);
  const ov=document.createElement('div');ov.className='hub-ros-ov';
  ov.innerHTML=`<div class="hub-ros-dlg" role="dialog" aria-modal="true" aria-labelledby="hub-ros-h"><h3 id="hub-ros-h">Edit roster</h3>
    <p class="hub-ros-note">Untick people to hide them on the Team Hub card. This is shared: everyone sees the same card${share.length>1?` for ${esc(share.join(', '))}`:''}. It changes this card only: Sprints, planner, owners, capacity and slides keep the full GUS team.${d.hiddenBy?` Last saved by ${esc(d.hiddenBy)}${d.hiddenAt?` on ${esc(new Date(d.hiddenAt).toLocaleString())}`:''}.`:''}</p>
    <div class="hub-ros-bar"><input type="search" class="hub-ros-q" placeholder="Search people" aria-label="Search people"><button type="button" class="text-button" data-ros-set="1">Show everyone</button><button type="button" class="text-button" data-ros-set="0">Hide everyone</button></div>
    <ul class="hub-ros-list">${d.people.map(p=>`<li><label><input type="checkbox" data-ros-id="${esc(id15(p))}"${hid.has(id15(p))?'':' checked'}> <b>${esc(p.name)}</b> <small>${esc(p.role||'')}${p.lead?' · leadership':''}</small></label></li>`).join('')}</ul>
    <p class="hub-ros-err" role="alert" hidden></p>
    <div class="hub-ros-acts"><span class="hub-ros-n" aria-live="polite"></span><button type="button" class="button" data-ros-x>Cancel</button><button type="button" class="button primary" data-ros-ok>Save</button></div></div>`;
  document.body.append(ov);
  const q=ov.querySelector('.hub-ros-q'),boxes=()=>[...ov.querySelectorAll('[data-ros-id]')],n=ov.querySelector('.hub-ros-n'),err=ov.querySelector('.hub-ros-err');
  const count=()=>{const off=boxes().filter(c=>!c.checked).length;n.textContent=`${boxes().length-off} shown · ${off} hidden`;};count();
  const close=()=>{ov.remove();window.removeEventListener('keydown',key,true);from&&from.isConnected&&from.focus();};
  let busy=false;
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(!busy)close();}
    else if(e.key==='Tab'){const f=[...ov.querySelectorAll('input,button')].filter(x=>!x.disabled&&x.offsetParent),a=f[0],z=f[f.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus();}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus();}}};
  window.addEventListener('keydown',key,true); /* window capture: the Hub's document Escape handler runs first otherwise */
  q.oninput=()=>{const s=q.value.trim().toLowerCase();ov.querySelectorAll('.hub-ros-list li').forEach(li=>{li.hidden=!!s&&!li.textContent.toLowerCase().includes(s);});};
  ov.onchange=count;
  ov.onclick=async e=>{const b=e.target.closest('button');if(!b){if(e.target===ov)return;return;}
    if(b.dataset.rosSet!=null){boxes().forEach(c=>{if(!c.closest('li').hidden)c.checked=b.dataset.rosSet==='1';});count();return;}
    if(b.hasAttribute('data-ros-x')){close();return;}
    if(b.hasAttribute('data-ros-ok')){
      const hidden=boxes().filter(c=>!c.checked).map(c=>c.dataset.rosId);ov.querySelectorAll('button').forEach(x=>x.disabled=true);err.hidden=true;busy=true;
      try{const r=await call('hub-roster-save',{group:g,hidden,revision:d.hiddenRev==null?null:d.hiddenRev,teamId:H.team&&H.team.Id!=='all'?H.team.Id:''});
        const cur=peopleByGroup.get(g)||d,fx={hidden:r.hidden,hiddenRev:r.hiddenRev,hiddenBy:r.hiddenBy,hiddenAt:r.hiddenAt}; /* review r115.40: merge into the newest roster, not the copy the dialog opened with */
        Object.assign(cur,fx);Object.assign(d,fx);peopleByGroup.set(g,cur);peopleData={g,d:cur};peopleLoads.set(g,Promise.resolve(cur)); /* the cached hub-people answer would repaint the old hidden list */
        try{localStorage.setItem('hub-people2-'+g,JSON.stringify({d:cur}));}catch(_){}
        busy=false;close();window.toast?.('Roster saved: '+(r.hidden.length?r.hidden.length+' hidden on the Team Hub card':'everyone shows'));done();}
      catch(x){busy=false;ov.querySelectorAll('button').forEach(y=>y.disabled=false);err.textContent='Could not save: '+x.message;err.hidden=false;}}};
  ov.querySelector('[data-ros-id]')?.focus();
}
function drawPeople(el){
  const box=el.querySelector('#hub-people');if(!box)return;
  const g=groupKey(H.team);if(!g){box.hidden=true;return;}
  // r115.40 (user, 22 Dec 2026): with a Product Tag, the roster shows only people assigned work with that tag (hub-members, last 180 days) plus leadership
  const tag=H.tag(),tid=H.team&&H.team.Id,tagged=tag?H.members().then(ms=>new Set(ms.map(m=>String(m.id).slice(0,15))),()=>null):null;
  const paint0=(d,ids)=>{if(!box.isConnected||groupKey(H.team)!==g||H.tag()!==tag||(H.team&&H.team.Id)!==tid)return; /* review r115.40: same group, other team */
    // r115.40 (user, 22 Dec 2026): Edit roster hides people on this card only (shared per team group); the Product Tag filter runs after it
    const hid=new Set((d&&d.hidden)||[]),hidden=d?d.people.filter(p=>hid.has(String(p.id).slice(0,15))):[],all=rosterAll.has(g);
    const base=d?(all?d.people:d.people.filter(p=>!hid.has(String(p.id).slice(0,15)))):null;
    const people=base&&ids?base.filter(p=>p.lead||H.leaderRank(p.name)>=0||ids.has(String(p.id).slice(0,15))):base,tn=ids?H.tagName():'',off=tag&&!ids; /* leaderRank: rosters cached before r115.40 have no lead flag; off: the tagged list failed, so say the filter is not applied */
    box.hidden=!d||!d.people.length;if(box.hidden)return;
    const ed=`<button type="button" class="hub-ros-ed" data-ros-ed aria-label="Edit roster: choose who shows on this card" title="Edit roster — choose who shows on this card (shared; display only)"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M3 14.5V17h2.5L15 7.5 12.5 5 3 14.5zM14 3.5 16.5 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></button>`;
    const sa=hidden.length?` <button type="button" class="hub-ros-sa" data-ros-all aria-pressed="${all}">${all?`Showing all · hide ${hidden.length} again`:`${hidden.length} hidden · Show all`}</button>`:'';
    box.innerHTML=`<h3>${esc(H.team!==ALL&&(H.team.short||H.team.Name)?(H.team.short||H.team.Name)+' Team':d.name)}${tn?` <small class="hub-people-tag">· ${esc(tn)} · ${people.length} of ${base.length}</small>`:off?' <small class="hub-people-tag">· product tag filter unavailable, showing everyone</small>':''}${sa}${ed}</h3>${people.length?'':`<p class="hub-empty">${tn?'No one shown on this card has work items with this product tag in the last 180 days.':'Everyone on this card is hidden. Use Show all or Edit roster.'}</p>`}<ul>${people.map(p=>`<li${all&&hid.has(String(p.id).slice(0,15))?' class="hub-ros-off" title="Hidden on this card (Edit roster)"':''}><span class="hub-avatar" data-i="${esc(initials(p.name))}">${p.avatar?`<img src="${esc(p.avatar)}" alt="" decoding="async" ${p.alt&&p.alt!==p.avatar?`data-alt="${esc(p.alt)}"`:''} onerror="var a=this.dataset.alt;if(a){this.removeAttribute('data-alt');this.src=a;}else this.remove()">`:''}</span><b>${esc(p.name)}</b><small>${esc(p.role)}</small></li>`).join('')}</ul>`;
    if(rosterFocus===g){rosterFocus='';box.querySelector('[data-ros-all]')?.focus();} /* review r115.40: the repaint can be async (tag), so focus after it */
    box.onclick=ev=>{const b=ev.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-ros-all')){all?rosterAll.delete(g):rosterAll.add(g);rosterFocus=g;drawPeople(el);}
      else if(b.hasAttribute('data-ros-ed'))rosterEdit(g,d,()=>drawPeople(el),b);};};
  // with a tag, nothing paints until the tagged list is known, so the full roster never flashes; if hub-members fails, the full roster shows
  const paint=d=>tagged?tagged.then(ids=>paint0(d,ids)):paint0(d,null);
  if(!peopleData||peopleData.g!==g){try{const c=JSON.parse(localStorage.getItem('hub-people2-'+g)||'null');if(c&&c.d)peopleData={g,d:c.d};}catch(_){}}
  if(peopleData&&peopleData.g===g)paint(peopleData.d);
  loadPeople(g).then(d=>paint(d),()=>{});
}
/** Fetch the team once per group, persist it, and pre-load every avatar image so the browser has it cached before it paints. */
const peopleLoads=new Map();
function loadPeople(g){
  if(!peopleLoads.has(g)){const pr=call('hub-people',{group:g}).then(d=>{
    if(peopleLoads.get(g)!==pr)return peopleByGroup.get(g)||d; /* review r115.40: a roster save replaced this load, so its older answer must not repaint */
    peopleData={g,d};try{localStorage.setItem('hub-people2-'+g,JSON.stringify({d}));}catch(_){}peopleByGroup.set(g,d);setTimeout(()=>document.dispatchEvent(new Event('hub-people')),0);
    d.people.forEach(p=>{if(p.avatar){const i=new Image();i.src=p.avatar;}});return d;},e=>{if(peopleLoads.get(g)===pr)peopleLoads.delete(g);throw e;});peopleLoads.set(g,pr);}
  return peopleLoads.get(g);
}
/** Avatar lookup for other pages (matched by GUS user id, then name); resolves once the team's people are loaded. */
H.personAvatar=(id,name)=>{const n=String(name||'').toLowerCase(),find=d=>d&&d.people.find(p=>(id&&p.id===id)||(n&&p.name.toLowerCase()===n));const g=groupKey(H.team);
  // This team's roster first, then any other roster already loaded (QA engineers and assignees can sit on another team).
  let hit=g&&find(rosterOf(g));if(hit)return hit;for(const k of GROUPS()){if(k!==g&&(hit=find(rosterOf(k))))return hit;}return null;};
/** Round avatar (photo when known, initials otherwise) for any page; falls back to the GUS photo, then to initials if an image fails. */
H.avatarHtml=(id,name,size)=>{const pr=H.personAvatar(id,name),ini=String(name||'?').split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join('').toUpperCase();
  if(!pr)H.peopleReady();return `<span class="hub-pa" data-i="${esc(ini)}" data-pid="${esc(id||'')}" data-pn="${esc(name||'')}"${size?` style="--s:${size}px"`:''}>${pr&&pr.avatar?`<img src="${esc(pr.avatar)}" alt="" decoding="async" ${pr.alt&&pr.alt!==pr.avatar?`data-alt="${esc(pr.alt)}"`:''} onerror="var a=this.dataset.alt;if(a){this.removeAttribute('data-alt');this.src=a;}else this.remove()">`:''}</span>`;};
/** When a roster arrives, add photos to avatars already on screen (no page re-render needed). */
document.addEventListener('hub-people',()=>{document.querySelectorAll('.hub-pa:not(:has(img))').forEach(el=>{const pr=H.personAvatar(el.dataset.pid||null,el.dataset.pn);if(pr&&pr.avatar){const i=new Image();i.alt='';i.decoding='async';i.src=pr.avatar;if(pr.alt&&pr.alt!==pr.avatar)i.dataset.alt=pr.alt;i.onerror=()=>{const a=i.dataset.alt;if(a){delete i.dataset.alt;i.src=a;}else i.remove();};el.appendChild(i);}});});
/** Resolves once this team's roster is loaded; retries a failed load twice so a transient error does not leave the page without avatars. */
const peopleFail=new Map(),peopleRun=new Map(); // last failed load per group, and the retry loop in flight: every avatar drawn while the roster is missing calls peopleReady, so scrolling a big grid must not start one slow (504) roster call loop per row
H.peopleReady=()=>{const g=groupKey(H.team);if(!g)return Promise.resolve(null);if(Date.now()-(peopleFail.get(g)||0)<60000)return Promise.resolve(null);
  if(!peopleRun.has(g))peopleRun.set(g,(async()=>{try{for(let i=0;i<3;i++){try{const d=await loadPeople(g);peopleFail.delete(g);return d;}catch(_){await new Promise(r=>setTimeout(r,1500*(i+1)));}}peopleFail.set(g,Date.now());return null;}finally{peopleRun.delete(g);}})());
  return peopleRun.get(g);};
/** Shared table column sizing. Every table gets a <colgroup>: short columns (status, priority, ids, numbers) take just the width their
 *  header and values need; long-text columns (subject, summary, notes) share the remaining width in proportion to their text length. */
const FIT_CH=7.8,FIT_PAD=26,FIT_SHORT=34,FIT_MIN_TEXT=150;
function cellLen(c){
  const sel=c.querySelector('select');
  if(sel){const o=sel.options[sel.selectedIndex];return (o?o.text.length:6)+4;}
  const inp=c.querySelector('input:not([type=checkbox]):not([type=radio])');
  if(inp&&!c.textContent.trim())return inp.type==='date'?17:Math.max(String(inp.value||'').length,4)+3;
  const t=c.textContent.replace(/\s+/g,' ').trim();
  return t.length+(c.querySelector('button')?5:0);
}
function fitTable(t){
  if(t.classList.contains('epic-expanded-table')||t.closest('.epic-expanded-table'))return; // sized by the review table itself (percent widths)
  if(t.classList.contains('pl-rps-m')){t.querySelectorAll(':scope>colgroup.fit-cols').forEach(g=>g.remove());t.classList.remove('fit');delete t.dataset.fit;return;} // epic full-screen table: fixed column widths come from CSS
  if(t.id==='epic-table'){t.querySelectorAll(':scope>colgroup.fit-cols').forEach(g=>g.remove());t.classList.remove('fit');delete t.dataset.fit;return;} // the review table writes its own colgroup; a second one doubled the table width
  const host=t.parentElement;if(!host||!t.tHead||!t.tBodies.length)return;
  const avail=host.clientWidth;if(!avail)return;
  const hr=t.tHead.rows[t.tHead.rows.length-1];if(!hr)return;
  const n=hr.cells.length;if(!n||[...hr.cells].some(c=>c.colSpan>1))return;
  const rows=[...t.tBodies[0].rows].filter(r=>r.cells.length===n&&![...r.cells].some(c=>c.colSpan>1)).slice(0,80);
  const cols=[];
  for(let i=0;i<n;i++){
    const h=hr.cells[i].textContent.trim().length+(hr.cells[i].querySelector('.sort-ind,.arr,svg')?2:1);
    let max=0,sum=0;for(const r of rows){const l=cellLen(r.cells[i]);max=Math.max(max,l);sum+=l;}
    cols.push({h,max:Math.max(max,h),avg:rows.length?sum/rows.length:0});
  }
  const fixed=c=>c.max<=FIT_SHORT;
  if(t.id==='epic-table')cols[0]={h:1,max:1,avg:1,pin:28}; // the expand column is always the compact 28px, whatever its cells hold
  let used=0,wsum=0;
  for(const c of cols){if(c.pin){c.px=c.pin;used+=c.px;}else if(fixed(c)){c.px=Math.ceil(c.max*FIT_CH+FIT_PAD);used+=c.px;}else{c.w=Math.max(c.avg,c.h);wsum+=c.w;}}
  const flex=cols.filter(c=>!fixed(c)),room=Math.max(avail-used,FIT_MIN_TEXT*flex.length);
  for(const c of flex)c.px=Math.max(FIT_MIN_TEXT,Math.floor(room*c.w/wsum));
  const sig=cols.map(c=>c.px).join(',');
  // short columns never wrap; applied on every pass because rows are re-rendered without touching the colgroup
  for(const r of rows)cols.forEach((c,i)=>{r.cells[i].style.whiteSpace=fixed(c)?'nowrap':'';});
  if(t.dataset.fit===sig)return;
  t.dataset.fit=sig;
  let cg=t.querySelector(':scope>colgroup.fit-cols');
  if(!cg){cg=document.createElement('colgroup');cg.className='fit-cols';t.insertBefore(cg,t.firstChild);}
  cg.innerHTML=cols.map(c=>`<col style="width:${c.px}px">`).join('');
  t.classList.add('fit');t.style.minWidth=Math.min(used+FIT_MIN_TEXT*flex.length,avail*3)+'px';
}
/** Generic column sorting: every plain table (one header row, no sorting of its own) sorts by clicking a header. It reorders all DOM rows before the pager slices them, so sorting spans every page. */
const hsState=new WeakMap(),HS_EMPTY=/^(|—|-|–|n\/a|none|unassigned)$/i,HS_DATE=/^(\d{4}-\d{2}-\d{2}|\d{1,2} [A-Za-z]{3} \d{4}|\d{1,2}\/\d{1,2}\/\d{4})/;
const hsSkip=t=>t.classList.contains('nosort')||t.closest('.nd-overlay,.sal-lg')||[...t.tHead?t.tHead.rows[0].cells:[]].some(c=>(c.hasAttribute('aria-sort')&&!c.classList.contains('hs'))||c.querySelector('[data-sort],[data-pdsort],.sort,[aria-sort]')||c.dataset.sort||c.dataset.pdsort||c.dataset.hk);
const hsHead=t=>{if(!t.tHead||!t.tBodies.length||t.tHead.rows.length!==1||hsSkip(t))return null;const h=t.tHead.rows[0].cells,r=[...t.tBodies[0].rows].find(x=>!x.querySelector(':scope>td[colspan]'));return r&&r.cells.length===h.length&&![...h].some(c=>c.colSpan>1)?h:null;};
const hsText=c=>{const x=c.querySelector('select');if(x)return (x.selectedOptions[0]||{}).text||'';const i=c.querySelector('input:not([type=checkbox]):not([type=hidden])');if(i)return i.value||'';return (c.dataset.sortv!=null?c.dataset.sortv:c.textContent).replace(/\s+/g,' ').trim();};
const hsVal=txt=>{if(HS_EMPTY.test(txt))return null;if(HS_DATE.test(txt)){const d=Date.parse(/^\d{1,2}\/\d{1,2}\/\d{4}/.test(txt)?txt.split('/').reverse().join('-'):txt);if(!isNaN(d))return d;}const n=txt.replace(/[,%$]/g,'').match(/^-?\d+(\.\d+)?(\s*[a-zA-Z]{0,3})?$/);return n?parseFloat(txt.replace(/,/g,'')):txt.toLowerCase();};
function hsMark(t,h,st){[...h].forEach((c,i)=>{const on=st&&st.col===i;c.classList.toggle('hs-on',!!on);if(on)c.setAttribute('aria-sort',st.dir==='asc'?'ascending':'descending');else c.removeAttribute('aria-sort');});}
function sortTable(t){
  const h=hsHead(t);if(!h)return;
  if(!t.dataset.hs){t.dataset.hs='1';[...h].forEach(c=>{if(c.textContent.trim()){c.classList.add('hs');c.tabIndex=0;c.setAttribute('role','columnheader');c.title=c.title||'Click to sort';}});}
  const st=hsState.get(t);hsMark(t,h,st);if(!st)return;
  const body=t.tBodies[0],groups=[];
  for(const r of body.rows){if(r.querySelector(':scope>td[colspan]')&&groups.length)groups[groups.length-1].push(r);else groups.push([r]);}
  if(groups.length<2||groups.every(g=>g[0].querySelector(':scope>td[colspan]')))return;
  const keyed=groups.map((g,i)=>({g,i,v:hsVal(hsText(g[0].cells[st.col]||{textContent:'',querySelector:()=>null,dataset:{}}))}));
  keyed.sort((a,b)=>{const x=a.v,y=b.v;if(x==null||y==null)return x==null&&y==null?a.i-b.i:x==null?1:-1;const c=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),undefined,{numeric:true});return (st.dir==='asc'?c:-c)||a.i-b.i;});
  if(keyed.every((k,i)=>k.i===i))return;
  const frag=document.createDocumentFragment();keyed.forEach(k=>k.g.forEach(r=>frag.appendChild(r)));body.appendChild(frag);
}
H.sortTable=sortTable;
/** Generic pager: any table with more than 25 rows (and no pager of its own) shows 25 at a time. Re-applied whenever its rows are re-rendered. */
const DP=25,dpState=new WeakMap();
const dpSkip=t=>t.closest('#bug-queue,.tf-section,#table-card,.sp-modal,.nd-overlay')||t.classList.contains('nopage');
function pageTable(t){
  if(!t.tBodies.length||dpSkip(t))return;
  const host=t.closest('.table-scroll')||t,rows=[...t.tBodies[0].rows].filter(r=>!r.hidden&&!r.querySelector(':scope>td[colspan]'));
  let bar=host.nextElementSibling;if(bar&&!bar.classList.contains('dom-pager'))bar=null;
  if(rows.length<=DP){rows.forEach(r=>r.classList.remove('dp-hide'));if(bar)bar.remove();return;}
  let st=dpState.get(t);if(!st||st.count!==rows.length){st={pg:1,count:rows.length};dpState.set(t,st);}
  const pages=Math.ceil(rows.length/DP);st.pg=Math.min(Math.max(st.pg,1),pages);
  rows.forEach((r,i)=>r.classList.toggle('dp-hide',i<(st.pg-1)*DP||i>=st.pg*DP));
  if(!bar){bar=document.createElement('div');bar.className='tf-pager dom-pager';bar.setAttribute('role','navigation');bar.setAttribute('aria-label','Table pages');host.after(bar);}
  bar._table=t;
  bar.innerHTML=`<span>${(st.pg-1)*DP+1}–${Math.min(rows.length,st.pg*DP)} of ${rows.length}</span><button type="button" class="button small" data-dp="-1" ${st.pg<=1?'disabled':''}>‹ Prev</button><b>Page ${st.pg} / ${pages}</b><button type="button" class="button small" data-dp="1" ${st.pg>=pages?'disabled':''}>Next ›</button>`;
}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-dp]');if(!b||b.disabled)return;const bar=b.closest('.dom-pager'),t=bar&&bar._table;if(!t)return;const st=dpState.get(t);st.pg+=+b.dataset.dp;pageTable(t);(t.closest('.table-scroll')||t).scrollIntoView({block:'nearest'});});
H.fitTable=fitTable;
(function(){
  const pending=new Set();let raf=0;
  const run=()=>{raf=0;for(const t of pending)for(const f of [fitTable,sortTable,pageTable])try{f(t);}catch(_){}pending.clear();};
  const queue=t=>{if(t&&!t.classList.contains('nofit')){pending.add(t);if(!raf)raf=requestAnimationFrame(run);}};
  new MutationObserver(ms=>{for(const m of ms){
    if(m.target.nodeName==='COLGROUP'||m.target.nodeName==='COL')continue;
    const own=m.target.closest&&m.target.closest('table');if(own)queue(own);
    for(const n of m.addedNodes){if(n.nodeType!==1||n.nodeName==='COLGROUP')continue;if(n.nodeName==='TABLE')queue(n);else if(n.querySelectorAll)n.querySelectorAll('table').forEach(queue);}
  }}).observe(document.body,{childList:true,subtree:true});
  const hsToggle=e=>{
    if(e.type==='keydown'&&e.key!=='Enter'&&e.key!==' ')return;
    const th=e.target.closest&&e.target.closest('th.hs');if(!th||e.target.closest('input,select,textarea,a,button'))return;
    const t=th.closest('table'),i=th.cellIndex,cur=hsState.get(t);if(!t)return;e.preventDefault();
    hsState.set(t,{col:i,dir:cur&&cur.col===i&&cur.dir==='asc'?'desc':'asc'});
    const ds=dpState.get(t);if(ds)ds.pg=1;queue(t);
  };
  document.addEventListener('click',hsToggle);document.addEventListener('keydown',hsToggle);
  let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>document.querySelectorAll('table').forEach(t=>{delete t.dataset.fit;queue(t);}),150);});
  document.querySelectorAll('table').forEach(queue);
})();
/** CFS leaders always sit at the end of any people list, in this order (no visual marking). Non-leaders keep their incoming order. */
const LEADER_NAMES=['Azeem Mohammad','Jayant Kumar','Ram Mantripragada','Venkat Venkatnarayan','Pramit Bhuyan','Karthik Sethuraman','Bhanu Kasiraju','Amit Kumar'];
H.leaderRank=name=>LEADER_NAMES.indexOf(String(name||'').trim());
H.sortPeople=(list,nameOf=x=>x.name)=>[...list.filter(x=>H.leaderRank(nameOf(x))<0),...list.filter(x=>H.leaderRank(nameOf(x))>=0).sort((a,b)=>H.leaderRank(nameOf(a))-H.leaderRank(nameOf(b)))];
/** Custom dropdown that replaces a native <select>'s OS popup so the menu matches the app (chips, radius, brand colours). The select stays in the DOM as the source of truth. */
// one outside-click listener for every custom select (the planner re-creates its selects on each redraw)
const csOpen=new Set();
document.addEventListener('mousedown',e=>{for(const c of csOpen){if(!c.w.isConnected)csOpen.delete(c);else if(!c.w.contains(e.target))c.close();}});
/** r115.42 (user, 22 Dec 2026): Product Tag picker, searchable and multi-select like TEAM. A click on a row picks that tag alone; tick several and Apply. Same .cs classes as customSelect; #hub-tag (a hidden multiple select) is the source of truth. */
function tagPicker(sel){
  if(sel._tp){sel._tp.sync();return;}
  const w=document.createElement('div'),btn=document.createElement('button'),menu=document.createElement('ul');
  w.className='cs cs-tag';btn.type='button';btn.className='cs-btn';btn.setAttribute('aria-haspopup','listbox');btn.setAttribute('aria-expanded','false');
  menu.className='cs-menu';menu.setAttribute('role','listbox');menu.setAttribute('aria-multiselectable','true');menu.tabIndex=-1;
  sel.classList.add('cs-native');sel.tabIndex=-1;sel.setAttribute('aria-hidden','true');sel.after(w);w.append(btn,menu);
  let act=-1,tq='';const ms=new Set();
  const cur=()=>new Set(H.tagId?H.tagId.split(','):[]),hit=o=>!tq||o.text.toLowerCase().includes(tq.toLowerCase());
  const vis=()=>[...menu.querySelectorAll('li[data-i]')].filter(li=>!li.hidden);
  const sync=()=>{
    const on=cur(),nm=H.tagName()||'All product tags',all=[...sel.options].filter(o=>o.value&&on.has(o.value)).map(o=>o.text);
    btn.title=all.length>1?all.join(', '):'';btn.setAttribute('aria-label','Product tag: '+nm);
    btn.innerHTML=`<span>${esc(nm)}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg>`;
    menu.innerHTML=`<li class="cs-sl" role="presentation"><input type="search" class="cs-search" placeholder="Search product tags" aria-label="Search product tags. Arrow keys move, Space ticks, Enter applies" autocomplete="off" value="${esc(tq)}"></li>`+[...sel.options].map((x,i)=>{const y=i?on.has(x.value):!on.size;
      return `<li role="option" data-i="${i}" aria-selected="${y}" class="${y?'on':''}"${i&&!hit(x)?' hidden':''}>${i?`<input type="checkbox" class="cs-ck" data-ck="${i}"${ms.has(x.value)?' checked':''} aria-label="Select ${esc(x.text)}" title="Tick several tags, then Apply">`:`<i aria-hidden="true">${y?'✓':''}</i>`}<span class="cs-t">${esc(x.text)}</span></li>`;}).join('')
      +(ms.size?`<li class="cs-ml" role="presentation"><span>${ms.size} tag${ms.size===1?'':'s'} ticked</span><button type="button" class="cs-clear" data-cs-clear>Clear</button><button type="button" class="cs-apply" data-cs-apply>Apply</button></li>`:'');
  };
  const mark=i=>{act=i;const lis=[...menu.querySelectorAll('li[data-i]')];lis.forEach(li=>li.classList.toggle('act',+li.dataset.i===i));const t=lis.find(li=>+li.dataset.i===i);t&&t.scrollIntoView({block:'nearest'});};
  const open=()=>{w.classList.add('open');btn.setAttribute('aria-expanded','true');ms.clear();cur().forEach(v=>ms.add(v));tq='';sync();setTimeout(()=>{const si=menu.querySelector('.cs-search');if(si&&w.classList.contains('open'))si.focus();},0);mark(0);}; /* query when focusing: a repaint right after open replaces the box */
  const close=()=>{w.classList.remove('open');btn.setAttribute('aria-expanded','false');};
  const done=v=>{close();H.setTag(v);sync();btn.focus();};
  const pick=i=>{const o=sel.options[i];if(o)done(i?o.value:'');};
  const tick=(i,on)=>{const v=sel.options[i]&&sel.options[i].value;if(!v)return;if(on&&!ms.has(v)&&ms.size>=TAG_MAX){window.toast?.(`At most ${TAG_MAX} product tags`);}else on?ms.add(v):ms.delete(v);const q=menu.querySelector('.cs-search'),f=document.activeElement===q;sync();if(f)menu.querySelector('.cs-search').focus();mark(i);};
  btn.onclick=()=>w.classList.contains('open')?close():open();
  menu.onclick=e=>{if(e.target.closest('.cs-sl'))return;const ck=e.target.closest('[data-ck]');if(ck){e.stopPropagation();tick(+ck.dataset.ck,ck.checked);return;}
    if(e.target.closest('[data-cs-clear]')){ms.clear();sync();return;}
    if(e.target.closest('[data-cs-apply]')){done([...ms].join(','));return;}
    const li=e.target.closest('li[data-i]');if(li)pick(+li.dataset.i);};
  menu.addEventListener('input',e=>{if(!e.target.matches('.cs-search'))return;tq=e.target.value;[...menu.querySelectorAll('li[data-i]')].forEach(li=>{const i=+li.dataset.i;li.hidden=!!i&&!hit(sel.options[i]);});});
  menu.addEventListener('keydown',e=>{if(!e.target.matches('.cs-search'))return;if(e.key==='Escape'){e.stopPropagation();close();btn.focus();}else if(e.key==='Enter'){e.preventDefault();if(ms.size&&!tq)return done([...ms].join(','));const li=vis().find(x=>+x.dataset.i>0)||vis()[0];if(li)pick(+li.dataset.i);}else if(e.key==='ArrowDown'||e.key==='Tab'){e.preventDefault();const li=vis()[0];if(li){mark(+li.dataset.i);btn.focus();}}});
  menu.onmousemove=e=>{const li=e.target.closest('li[data-i]');if(li&&+li.dataset.i!==act)mark(+li.dataset.i);};
  btn.onkeydown=e=>{
    const isOpen=w.classList.contains('open'),v=vis().map(li=>+li.dataset.i),p=v.indexOf(act);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!isOpen)return open();mark(v[Math.min(Math.max((p<0?0:p)+(e.key==='ArrowDown'?1:-1),0),v.length-1)]);}
    else if(e.key==='Home'&&isOpen){e.preventDefault();mark(v[0]);}else if(e.key==='End'&&isOpen){e.preventDefault();mark(v[v.length-1]);}
    else if(e.key===' '&&isOpen&&act>0){e.preventDefault();tick(act,!ms.has(sel.options[act].value));}
    else if(e.key==='Enter'&&isOpen&&ms.size&&[...ms].sort().join(',')!==H.tagId){e.preventDefault();done([...ms].join(','));} /* review r115.42: Enter applies the ticked tags (keyboard multi-select); with nothing new ticked it picks the highlighted row */
    else if((e.key==='Enter'||e.key===' ')&&isOpen){e.preventDefault();pick(act);}
    else if(e.key==='Escape'&&isOpen){e.preventDefault();e.stopPropagation();close();}
    else if(e.key==='Tab')close();
  };
  const lab=sel.closest('label');if(lab)lab.addEventListener('click',e=>{e.preventDefault();if(!w.contains(e.target))btn.focus();});
  csOpen.add({w,close});
  sel._tp={sync,close};sync();
}
H.customSelect=sel=>{
  if(sel._cs){sel._cs.sync();return;}
  const w=document.createElement('div'),btn=document.createElement('button'),menu=document.createElement('ul');
  w.className='cs';btn.type='button';btn.className='cs-btn';btn.setAttribute('aria-haspopup','listbox');btn.setAttribute('aria-expanded','false');
  menu.className='cs-menu';menu.setAttribute('role','listbox');menu.tabIndex=-1;
  sel.classList.add('cs-native');sel.tabIndex=-1;sel.setAttribute('aria-hidden','true');sel.after(w);w.append(btn,menu);
  let act=-1,tq='';const ms=new Set();
  const opts=()=>[...sel.options];
  const sync=()=>{
    const o=sel.options[sel.selectedIndex];const mt=sel.dataset.pref&&H.team&&H.team.multi;btn.title=mt?H.team.Name:o&&o.dataset.full?o.dataset.full:o&&o.dataset.short?o.text:'';btn.innerHTML=`<span>${esc(mt?H.team.short:o?(o.dataset.short||o.text):'')}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg>`;
    const mu=!!sel.dataset.pref,cur=i=>!(mu&&H.team&&H.team.multi)&&i===sel.selectedIndex;
    menu.innerHTML=(mu?`<li class="cs-sl" role="presentation"><input type="search" class="cs-search" placeholder="Search teams" aria-label="Search teams" autocomplete="off" value="${esc(tq)}"></li>`:'')+opts().map((x,i)=>`<li role="option" data-i="${i}" aria-selected="${cur(i)}" class="${cur(i)?'on':''}"${mu&&tq&&!(x.text+' '+(x.dataset.full||'')).toLowerCase().includes(tq.toLowerCase())?' hidden':''}${x.dataset.full?` title="${esc(x.dataset.full)}"`:''}>${mu&&x.value!=='all'?`<input type="checkbox" class="cs-ck" data-ck="${i}"${ms.has(x.value)?' checked':''} aria-label="Select ${esc(x.text)}" title="Tick several teams, then Apply">`:`<i aria-hidden="true">${cur(i)?'✓':''}</i>`}<span class="cs-t">${esc(x.text)}${x.dataset.full?`<span class="sr-only"> (${esc(x.dataset.full)})</span>`:''}</span>${sel.dataset.pref?`<span class="cs-star${x.value===H.defaultTeam()?' on':''}" role="button" data-star="${i}" title="${x.value===H.defaultTeam()?'Default team (click to clear)':'Set as default team'}" aria-label="${x.value===H.defaultTeam()?'Clear default team':'Set '+esc(x.text)+' as default team'}">${x.value===H.defaultTeam()?'★':'☆'}</span>`:''}</li>`).join('')+(mu&&ms.size?`<li class="cs-ml" role="presentation"><span>${ms.size} team${ms.size===1?'':'s'} ticked</span><button type="button" class="cs-clear" data-cs-clear>Clear</button><button type="button" class="cs-apply" data-cs-apply>Apply</button></li>`:'');
  };
  const mark=i=>{act=i;const lis=[...menu.querySelectorAll('li[data-i]')];lis.forEach(li=>li.classList.toggle('act',+li.dataset.i===i));const t=lis.find(li=>+li.dataset.i===i);t&&t.scrollIntoView({block:'nearest'});};
  const open=()=>{w.classList.add('open');btn.setAttribute('aria-expanded','true');if(sel.dataset.pref){ms.clear();(H.team&&H.team.multi||[]).forEach(t=>ms.add(t.Id));tq='';sync();const si=menu.querySelector('.cs-search');if(si)setTimeout(()=>si.focus(),0);}mark(sel.selectedIndex);};
  const close=()=>{w.classList.remove('open');btn.setAttribute('aria-expanded','false');};
  const pick=i=>{if(i<0||!sel.options[i])return;if(sel.dataset.pref&&sel.options[i].value==='all'&&H.team&&H.team.multi){H.setTeam('all');sync();close();btn.focus();return;}if(sel.selectedIndex!==i){sel.selectedIndex=i;sel.dispatchEvent(new Event('change',{bubbles:true}));}sync();close();btn.focus();};
  btn.onclick=()=>w.classList.contains('open')?close():open();
  menu.onclick=e=>{if(e.target.closest('.cs-sl'))return;const ck=e.target.closest('[data-ck]');if(ck){e.stopPropagation();const v=sel.options[+ck.dataset.ck].value;ck.checked?ms.add(v):ms.delete(v);sync();return;}
    if(e.target.closest('[data-cs-clear]')){ms.clear();sync();return;}
    if(e.target.closest('[data-cs-apply]')){const ids=[...ms];close();if(ids.length)H.setTeam(ids);sync();return;}
    const st=e.target.closest('[data-star]');if(st){e.stopPropagation();const o=sel.options[+st.dataset.star];H.setDefaultTeam(o.value);sync();window.toast?.(H.defaultTeam()===o.value?`${o.text} is now your default team`:'Default team cleared');return;}const li=e.target.closest('li');if(li)pick(+li.dataset.i);};
  menu.addEventListener('input',e=>{if(!e.target.matches('.cs-search'))return;tq=e.target.value;[...menu.querySelectorAll('li[data-i]')].forEach(li=>{const o=sel.options[+li.dataset.i];li.hidden=!!tq&&!(o.text+' '+(o.dataset.full||'')).toLowerCase().includes(tq.toLowerCase());});});
  menu.addEventListener('keydown',e=>{if(!e.target.matches('.cs-search'))return;if(e.key==='Escape'){e.stopPropagation();close();btn.focus();}else if(e.key==='Enter'){e.preventDefault();const li=[...menu.querySelectorAll('li[data-i]')].find(x=>!x.hidden);if(li)pick(+li.dataset.i);}else if(e.key==='ArrowDown'||e.key==='Tab'){e.preventDefault();const li=[...menu.querySelectorAll('li[data-i]')].find(x=>!x.hidden);if(li){mark(+li.dataset.i);btn.focus();}}});
  menu.onmousemove=e=>{const li=e.target.closest('li');if(li&&+li.dataset.i!==act)mark(+li.dataset.i);};
  btn.onkeydown=e=>{
    const n=opts().length,isOpen=w.classList.contains('open');
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!isOpen)return open();mark(Math.min(Math.max((act<0?sel.selectedIndex:act)+(e.key==='ArrowDown'?1:-1),0),n-1));}
    else if(e.key==='Home'&&isOpen){e.preventDefault();mark(0);}else if(e.key==='End'&&isOpen){e.preventDefault();mark(n-1);}
    else if((e.key==='Enter'||e.key===' ')&&isOpen){e.preventDefault();pick(act);}
    else if((e.key==='d'||e.key==='D')&&isOpen&&sel.dataset.pref&&act>=0){const o=sel.options[act];H.setDefaultTeam(o.value);sync();mark(act);}
    else if(e.key==='Tab')close();
  };
  // A wrapping <label for> would re-click the hidden native select after every pick and pop the OS menu open again
  const lab=sel.closest('label');if(lab)lab.addEventListener('click',e=>{e.preventDefault();if(!w.contains(e.target))btn.focus();});
  csOpen.add({w,close});
  sel._cs={sync,close};sync();
};
H.syncSelects=()=>document.querySelectorAll('select.cs-native').forEach(s=>s._cs&&s._cs.sync());
/** Status colours: every status dropdown (work item or TD, any page) gets an st-* class from its selected value; styles live in sprint.css. */
H.stCls=st=>{const x=String(st||'').toLowerCase();
  return /never|duplicate|reject|will not|inactive|not accepted|cancel|declin/.test(x)?'st-off':/^closed|fixed|complete|deliver|accepted|done|resolved/.test(x)?'st-done':/review|qa|verif|test|pending/.test(x)?'st-review':/progress|investigat|commit|triag/.test(x)?'st-prog':/block|wait|hold|risk/.test(x)?'st-block':'st-new';};
function paintStatus(sel){
  if(!/Status__c$/.test(sel.dataset.field||''))return;
  if(!sel._optPainted){sel._optPainted=1;[...sel.options].forEach(o=>o.classList.add(H.stCls(o.text)));}
  const o=sel.options[sel.selectedIndex],c=H.stCls(o?o.text:sel.value);
  if(!sel.classList.contains(c)){sel.classList.remove('st-done','st-prog','st-review','st-block','st-off','st-new');sel.classList.add(c);}
}
H.paintStatus=root=>(root||document).querySelectorAll('select[data-field$="Status__c"]').forEach(paintStatus);
document.addEventListener('change',e=>{if(e.target.matches&&e.target.matches('select[data-field$="Status__c"]'))paintStatus(e.target);},true);
new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes){if(n.nodeType!==1)continue;if(n.matches&&n.matches('select[data-field$="Status__c"]'))paintStatus(n);else if(n.querySelectorAll)n.querySelectorAll('select[data-field$="Status__c"]').forEach(paintStatus);}}).observe(document.body,{childList:true,subtree:true});
H.paintStatus();
/** Focus mode: hides the rail, header, team picker, page tabs and footer (and asks the browser for real full screen) so one page fills the window. */
function setFocus(on){
  document.body.classList.toggle('focus-mode',on);placeTeam();
  const b=document.getElementById('focus-toggle');if(b){b.setAttribute('aria-pressed',String(on));b.querySelector('span').textContent=on?'Exit full screen':'Full screen';b.title=on?'Exit full screen (Esc)':'Focus on this page — hide everything else';}
  try{if(on&&(!navigator.userActivation||navigator.userActivation.isActive)&&!document.fullscreenElement&&document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{});else if(!on&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});}catch(_){}
}
H.focus=()=>document.body.classList.contains('focus-mode');
H.setFocus=setFocus;
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&H.focus())setFocus(false);});

/** Escape clears the innermost active filter/selection of the current page, one level per press (Release Review keeps its own Escape handling). */
const escHandlers=new Map();
H.onEsc=(id,fn)=>escHandlers.set(id,fn);
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.repeat||e.defaultPrevented)return;
  if(document.querySelector('.hub-confirm-ov,.au-ov')||(e.target.closest&&e.target.closest('.gus-menu'))||(e.target.closest&&e.target.closest('.rail-fly,#rail-others')&&!document.getElementById('rail-fly').hidden))return; // the confirm dialog / GUS menu / rail Others flyout handle their own Escape
  const om=document.querySelector('.cs.open');if(om){om.classList.remove('open');om.querySelector('.cs-btn').setAttribute('aria-expanded','false');e.preventDefault();e.stopImmediatePropagation();return;}
  const id=document.body.dataset.hub;if(!id||id==='epics'||document.querySelector('.nd-overlay'))return;
  if(!(escHandlers.get(id)&&escHandlers.get(id)())){
    if(H.focus()){setFocus(false);e.preventDefault();e.stopImmediatePropagation();return;} // generic fallback: empty free-text filters on the page
    const box=document.getElementById('hub-page')||document;
    for(const i of box.querySelectorAll('input[type=text],input[type=search],input:not([type])')){if(i.value&&!i.dataset.edit&&!i.dataset.rk&&!i.dataset.f&&!i.closest('[data-edit],.hub-inline,.pl-sgp')){i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));break;}}
  }
  e.preventDefault();e.stopImmediatePropagation(); // also stops the Release Review double-Escape refresh from firing on other tabs
},true);
H.preloadPeople=()=>{const g=groupKey(H.team);if(g)loadPeople(g).catch(()=>{});};
/** The Release Health tiles live in #overview-panel (owned by app.js); on Team Hub they sit in the top row, elsewhere they go back. */
function parkOverview(){const ov=$('overview-panel'),hp=$('hub-panel');if(ov&&hp&&ov.parentElement!==hp.parentElement)hp.parentElement.insertBefore(ov,hp);}
H.parkOverview=parkOverview;
function renderHome(el){
  const team=H.team,teamId=team.Id;
  const stat={};
  const draw=(home,rota)=>{
    const s=home&&home.sprint,pd=H.currentRota(rota&&rota.pd),th=H.currentRota(rota&&rota.trusthero)||(rota&&rota.champion)||null;
    const banner=s?`<section class="hub-banner" aria-label="Current sprint"><div><span class="hub-eyebrow">${s.current?'Current sprint':'Latest sprint'}</span><h2>${esc(s.name)}</h2><p>${fmtDate(s.start)} – ${fmtDate(s.end)}${s.current?` · ${daysLeft(s.end)} day${daysLeft(s.end)===1?'':'s'} left`:''}${s.goal?` · ${esc(s.goal.replace(/\s+/g,' ').slice(0,140))}`:''}</p></div><div class="hub-banner-stat"><b>${s.sayDo!=null?Math.round(s.sayDo)+'%':'—'}</b><small>say-do</small></div></section>`:`<section class="hub-banner muted"><div><span class="hub-eyebrow">Sprint</span><h2>${home?'No sprint found':'Loading sprint…'}</h2></div></section>`;
    const rot=`<section class="hub-rota" aria-label="On rotation now"><span>${icon('rotation','violet')}<b>PD on-call</b> ${pd?esc(pd.name):'<i>not set</i>'}</span><span>${icon('flag','amber')}<b>Trust Hero</b> ${th?esc(th.name):'<i>not set</i>'}</span><button class="text-button" data-go="rotations">Trust Champion ›</button></section>`;
    const tiles=NAV.filter(id=>id!=='home'&&id!=='about'&&H.pages.has(id)).map(id=>{const p=H.pages.get(id);return tile(p,p.stat?p.stat(home,{rota,pd,th}):null);}).join('');
    parkOverview();
    el.innerHTML=`<section id="hub-people" class="hub-people" hidden aria-label="Team"></section>${rot}<div class="hub-tiles">${tiles}</div>`;
    drawPeople(el);
  };
  draw(null,null);
  if(!H.hasTeam()){
    el.insertAdjacentHTML('beforeend','<p class="note hub-hint">Pick a team in the filter above to see its sprint, bugs, team dependencies and rotation.</p>');
    return;
  }
  // The rota and the sprint load independently: a slow or failing sprint query must not hide who is on PD / Trust Hero.
  const st={home:null,rota:null},live=()=>H.current==='home'&&H.team.Id===teamId&&el.isConnected;
  const again=()=>{if(live())draw(st.home,st.rota);};
  Promise.all([call('hub-rotation',{teamId}).then(r=>r.rota,()=>null),call('hub-champion',{teamId}).then(r=>r.champion,()=>null)])
    .then(([r,c])=>{st.rota={...(r||{pd:[],trusthero:[]}),champion:c};again();});
  call('hub-home',{teamId}).then(h=>{st.home=h;again();})
    .catch(e=>{if(live())el.insertAdjacentHTML('afterbegin',`<p class="note error">Could not load team summary: ${esc(e.message)}</p>`);});
}
H.register({id:'home',label:'Team Hub',icon:'home',tone:'violet',desc:'Team hub',render:renderHome});
H.register({id:'epics',label:'Release Review (Monthly)',icon:'scope',tone:'green',desc:'Release epics, health and monthly updates',legacy:'overview',stat:()=>({text:'Release review · health and updates'})});
H.register({id:'status',label:'V2MOM Updates',icon:'ai',tone:'violet',desc:'V2MOM executive updates',legacy:'executive',stat:()=>({text:'V2MOM executive summary and leadership update'})});
function soon(id,label,ic,tone,desc){
  H.register({id,label,icon:ic,tone,desc,soon:true,render:el=>{el.innerHTML=`<section class="hub-soon-page">${icon(ic,tone)}<h2>${esc(label)}</h2><span class="hub-soon">Coming soon</span><p>${esc(desc)}. This page is on the roadmap and will plug into the same team filter and GUS-backed data.</p><button class="button primary" data-go="home">Back to overview</button></section>`;}});
}

// ── Boot ────────────────────────────────────────────────────────────────────
let routedOnce=false;
function route(){try{if(!routedOnce){let x=null;for(const st of [sessionStorage,localStorage]){try{const v=JSON.parse(st.getItem('cfsReturn')||'null');st.removeItem('cfsReturn');if(v&&(!x||v.t>x.t))x=v;}catch(_){/* storage may be unavailable */}}
  // The host can reload the applet at its start address while a report is being made or saved: go back to the page the user was on (once, at start-up only)
  if(x&&Date.now()-x.t<180000&&x.h&&(!/^#\/[a-z]/.test(location.hash)||/^#\/home\b/.test(location.hash)))history.replaceState(null,'',x.h);}}catch(_){/* no saved place */}routedOnce=true;const id=/^#\/?audit-log(\?|$)/.test(location.hash)?'audit':((location.hash.match(/^#\/([a-z]+)/)||[])[1]==='audit'?'home':(location.hash.match(/^#\/([a-z]+)/)||[])[1]),t=H.hashTeam();let sw=false;if(t&&H.team&&t!==H.team.Id&&(t==='all'||H.teams.some(x=>x.Id===t))){H.team=H.teams.find(x=>x.Id===t)||ALL;$('hub-team').value=H.team.Id;H.syncSelects();sw=true;}H.go(id||H.current||'home',{silent:true});if(sw){window.dispatchEvent(new Event('hub:team'));for(const fn of listeners)fn(H.team);}}
/** Keep the loading screen up until the first page has stopped changing, so sections do not appear and then jump. */
const LOAD_T0=performance.now(),MIN_LOAD_MS=0;
function settle(){
  const b=document.body,done=()=>{obs.disconnect();clearTimeout(quiet);clearTimeout(cap);
    // No artificial wait: the loading screen goes away as soon as the page has settled.
    b.dataset.settled='1';};
  let quiet;const arm=()=>{clearTimeout(quiet);quiet=setTimeout(()=>{if(document.querySelector('#hub-page .hub-loading,#hub-page .executive-spinner,#hub-page [aria-busy=true]'))arm();else done();},250);};
  const obs=new MutationObserver(arm),cap=setTimeout(done,8000);
  obs.observe($('hub-page'),{childList:true,subtree:true,characterData:true});arm();
}
/** Loading screen: a dashboard assembling above a marquee of every team member from all teams. Cached rosters paint at once; the rest fill in as they load. */
function loadOrbit(){
  const host=document.querySelector('#hub-boot .ri-track');if(!host)return;const seen=new Map(),N=28;
  // Fixed slots in two identical halves (seamless marquee). People fill placeholder slots in place, so the strip never re-renders or restarts.
  const pre=host.dataset.pre==='1',slot='<span class="ri-av ri-ph"><b></b></span>';if(!pre)host.innerHTML=slot.repeat(N*2);
  const fill=(i,p)=>{if(pre)return;[host.children[i],host.children[i+N]].forEach(el=>{if(!el)return;
    el.className='ri-av';el.innerHTML=`<b><i>${esc(initials(p.name))}</i></b>`;
    if(p.avatar){const im=new Image();im.decoding='async';im.alt='';im.onload=()=>{const b=el.firstChild;if(b){im.className='ri-img';b.appendChild(im);requestAnimationFrame(()=>im.classList.add('in'));}};im.src=p.avatar;}});};
  let used=0;
  const add=d=>{if(!d||!d.people)return;const hid=new Set(d.hidden||[]);d.people.forEach(p=>{if(p.name&&H.leaderRank(p.name)<0&&!hid.has(String(p.id).slice(0,15))&&!seen.has(p.name)){ /* r115.40: people hidden by Edit roster stay off the photo strip */seen.set(p.name,p);if(used<N)fill(used++,p);}});};
  const groups=GROUPS();
  // remember the strip so the next load can paint it (with its images already fetching) before any script runs
  const save=()=>{const l=[...seen.values()].filter(p=>p.avatar).slice(0,N).map(p=>({n:p.name,a:p.avatar}));if(l.length)try{localStorage.setItem('hub-boot-strip',JSON.stringify(l));}catch(_){}};
  groups.forEach(g=>{try{const c=JSON.parse(localStorage.getItem('hub-people2-'+g)||'null');if(c&&c.d)add(c.d);}catch(_){}});save();
  // Few people known yet (first visit): repeat them over the remaining slots so the strip is never mostly empty.
  const cycle=()=>{const l=[...seen.values()];if(!l.length)return;for(let i=used;i<N;i++)fill(i,l[i%l.length]);};
  /* Rosters already cached paint the strip from storage; only uncached ones are fetched, and other teams wait 8 s, so this decoration never adds to the page-load burst that GUS Apps rate limits (HTTP 429). */
  const cached=g=>{try{return !!localStorage.getItem('hub-people2-'+g);}catch(_){return false;}},mine=H.team?groupKey(H.team):null,want=groups.filter(g=>!cached(g));
  const later=ms=>new Promise(r=>setTimeout(r,ms));
  Promise.allSettled(want.map(g=>(g===mine?Promise.resolve():later(8000)).then(()=>loadPeople(g)).then(add,()=>{}))).then(()=>{if(used<N)cycle();save();});
  const msgs=['Planning: reading projects and epics…','Executing: syncing sprints and builds…','Reviewing: checking release health…','Iterating: lining up every team…'],dims=document.querySelectorAll('#hub-boot .ri-dims span');let k=0;
  const show=()=>{const m=document.getElementById('ri-msg');if(m)m.textContent=msgs[k%msgs.length];dims.forEach(d=>d.classList.toggle('on',+d.dataset.d===k%msgs.length));};show();
  const t=setInterval(()=>{if(!document.getElementById('ri-msg')||document.body.dataset.settled){clearInterval(t);return;}k++;show();},1000);
}
async function boot(){
  installCache();loadOrbit();
  document.addEventListener('click',e=>{const g=e.target.closest('[data-go],[data-page]');if(g){const id=g.dataset.go||g.dataset.page;if(!id)return; // an element with an empty data-go is not a page link
    e.preventDefault();
    // Release Planning is a workspace of its own: open it full screen in a new browser tab (it renders in place once there)
    if(id==='plan'&&H.current!=='plan'&&!H.standalone){if(!window.open(location.href.split('#')[0]+'#/plan?full&team='+encodeURIComponent(H.team.Id),'_blank'))H.go(id);return;}
    H.go(id);}});
  window.addEventListener('popstate',()=>{const m=location.hash.match(/^#\/([a-z]+)/);if(!m&&H.current)return;route();}); // an address-less popstate (a file download, a dialog closing) must never navigate away from the open page
  $('hub-team').addEventListener('change',e=>H.setTeam(e.target.value));
  $('hub-tag').addEventListener('change',e=>H.setTag([...e.target.selectedOptions].map(o=>o.value).filter(Boolean).join(',')));
  try{
    const r=await call('hub-teams',{});H.teams=r.teams;H.groups=r.groups||null;
    $('hub-team').innerHTML=[ALL,...H.teams].map(t=>`<option value="${esc(t.Id)}"${t.short&&t.Name&&t.short!==t.Name?` data-full="${esc(t.Name)}"`:''}>${esc(t.short||t.Name)}</option>`).join('');
    let saved=null;try{const dflt=await H.loadDefaultTeam();const ht=H.hashTeam();saved=ht&&(ht==='all'||H.teams.some(x=>x.Id===ht))?ht:dflt;}catch{/* ignore */}
    H.team=saved==='all'?(H.hashTeams().length>1?multiOf(H.hashTeams()):ALL):H.teams.find(t=>t.Id===saved)||H.teams.find(t=>t.Id===r.primaryTeamId)||H.teams[0]||ALL;
    $('hub-team').value=H.team.Id;$('hub-team').dataset.pref='1';H.customSelect($('hub-team'));
  }catch(e){window.toast?.('Team list unavailable: '+e.message,true);}
  tagTeam();window.dispatchEvent(new Event('hub:team'));
  H.standalone=/^#\/plan\?full/.test(location.hash);
  try{route();}finally{document.body.dataset.ready='1';}
  settle();
  if(H.standalone)setFocus(true);
  H.prefetch(H.team.Id);H.preloadPeople();
}
/** Re-read the team list (after a team is added, changed or removed in the Teams dialog) and optionally switch to a team. */
H.refreshTeams=async selectId=>{H.bust();const r=await call('hub-teams',{});H.teams=r.teams;H.groups=r.groups||null;$('hub-team').innerHTML=[ALL,...H.teams].map(t=>`<option value="${esc(t.Id)}"${t.short&&t.Name&&t.short!==t.Name?` data-full="${esc(t.Name)}"`:''}>${esc(t.short||t.Name)}</option>`).join('');H.syncSelects();if(selectId&&(selectId==='all'||H.teams.some(t=>t.Id===selectId)))H.setTeam(selectId);else if(H.team.Id!=='all'&&!H.teams.some(t=>t.Id===H.team.Id))H.setTeam('all');else $('hub-team').value=H.team.Id;H.syncSelects();};
/** Where body-level popups (dialogs, tooltips, pickers) must attach: in native full screen only the fullscreen element's subtree is drawn. */
H.popHost=()=>{const f=document.fullscreenElement;return f&&f!==document.documentElement?f:document.body;};
window.Hub=H;
document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,0));
})();

// Clicking the product title returns to the Team Hub for the team that is currently selected.
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('#ri-home');if(!a)return;e.preventDefault();window.Hub.go('home');});

/** In-app confirmation dialog (replaces the browser's native confirm): H.confirm({title,message,ok,cancel,danger}) → Promise<boolean>. Esc / backdrop / Cancel resolve false. */
window.Hub.confirm=o=>new Promise(res=>{
  o=typeof o==='string'?{message:o}:(o||{});
  const prev=document.activeElement,esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const ov=document.createElement('div');ov.className='hub-confirm-ov';
  ov.innerHTML=`<div class="hub-confirm" role="alertdialog" aria-modal="true" aria-labelledby="hc-t" aria-describedby="hc-m"><h2 id="hc-t">${esc(o.title||'Please confirm')}</h2><div id="hc-m" class="hub-confirm-m">${String(o.message||'').split(/\n\n+/).map(p=>`<p>${esc(p)}</p>`).join('')}</div><div class="hub-confirm-b"><button type="button" class="button" data-hc="0">${esc(o.cancel||'Cancel')}</button><button type="button" class="button primary${o.danger?' danger':''}" data-hc="1">${esc(o.ok||'Confirm')}</button></div></div>`;
  const done=v=>{document.removeEventListener('keydown',key,true);ov.remove();try{prev&&prev.focus&&prev.focus();}catch(_){}res(v);};
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(false);}else if(e.key==='Tab'){const b=[...ov.querySelectorAll('button')],i=b.indexOf(document.activeElement);e.preventDefault();b[(i+(e.shiftKey?-1:1)+b.length)%b.length].focus();}};
  ov.addEventListener('click',e=>{const b=e.target.closest('[data-hc]');if(b)done(b.dataset.hc==='1');else if(e.target===ov)done(false);});
  document.addEventListener('keydown',key,true);window.Hub.popHost().appendChild(ov);ov.querySelector('[data-hc="1"]').focus();
});

/* Open in GUS menu: toggle, close on outside click / Escape, arrow-key navigation */
(function(){
  const close=(m,focus)=>{const b=m.querySelector('.gus-mbtn'),l=m.querySelector('.gus-mlist');l.hidden=true;b.setAttribute('aria-expanded','false');if(focus)b.focus();};
  const open=m=>{const l=m.querySelector('.gus-mlist');l.hidden=false;m.querySelector('.gus-mbtn').setAttribute('aria-expanded','true');const f=l.querySelector('.gus-mi');if(f)f.focus();};
  document.addEventListener('click',e=>{const m=e.target.closest&&e.target.closest('.gus-menu');
    document.querySelectorAll('.gus-menu').forEach(x=>{if(x!==m)close(x);});
    if(m&&e.target.closest('.gus-mbtn')){const l=m.querySelector('.gus-mlist');l.hidden?open(m):close(m);}
    else if(m&&e.target.closest('.gus-mi'))close(m);});
  document.addEventListener('keydown',e=>{const m=e.target.closest&&e.target.closest('.gus-menu');if(!m)return;
    if(e.key==='Escape'){close(m,true);return;}
    const items=[...m.querySelectorAll('.gus-mi')],i=items.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(m.querySelector('.gus-mlist').hidden){open(m);return;}if(items.length)items[i<0?(e.key==='ArrowDown'?0:items.length-1):(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();}
    else if(e.key==='Tab')close(m);});
})();
