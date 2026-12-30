/* Release Planning: engineers plan projects, epics and workstreams (effort in days), mark epics above/below the line (ABL/BTL),
 * and the dashboard derives planned vs available capacity live. The draft saves to GUS Apps; only ABL epics are written to GUS on confirm.
 * Every interpolated value in the templates below goes through esc() or is a number from fmt(). */
(function(){
'use strict';
const H=window.Hub,{esc,icon,call}=H;
/** Long GUS syncs run as background jobs: GUS Apps cuts any single request off at 25 s, so the work is started, then polled until it finishes (no overall timeout).
 *  SYNC counts the syncs in flight per button; the Save to GUS / Pull from GUS buttons show a spinner and that count while any are running. */
const SYNC={save:0,pull:0};
function syncBadge(){for(const [id,k] of [['pl-commit','save'],['pl-refresh-gus','pull']]){const b=document.getElementById(id);if(!b)continue;if(SYNC[k]>0){b.dataset.sync=String(SYNC[k]);b.setAttribute('aria-busy','true');}else{delete b.dataset.sync;b.removeAttribute('aria-busy');}}}
async function callJob(action,data,kind){ // a plain request with the button spinner/count (background jobs were dropped: live GUS Apps does not keep server memory between requests)
  SYNC[kind]++;syncBadge();
  try{return await retry1(()=>call(action,data));}finally{SYNC[kind]--;syncBadge();}
}
/** Every GUS epic of the release scope, read a page of 250 per request (each request stays far below the host's 25 s limit). */
async function gusEpicsAll(){const out=[];let after='',lim=250;for(let n=0;n<400;n++){let r;for(;;){try{r=await retry1(()=>call('plan-gus-epics',{teamId:H.team.Id,limit:lim,...(after?{after}:{})}));break;}catch(e){if(!isSlow(e)||lim<=25)throw e;lim=Math.max(25,Math.floor(lim/2));}}out.push(...(r.epics||[]));after=r.next||'';if(!after)break;}return {epics:out};}
/** A request the host cut off (HTTP 502/503/504, timed out) is not an answer: such a slice is split in half and each half sent again, down to one item, so a slow slice always finishes instead of failing. */
const isSlow=e=>/\b50[234]\b|timed?\s?out|too long|TimeoutError|aborted/i.test(String(e&&e.message||e));
const wait=ms=>new Promise(k=>setTimeout(k,ms));
async function splitRun(list,fn){
  try{return [await fn(list)];}
  catch(e){if(!isSlow(e))throw e;if(list.length<=1){await wait(1500);return [await fn(list)];}
    const h=Math.ceil(list.length/2);return [...await splitRun(list.slice(0,h),fn),...await splitRun(list.slice(h),fn)];}
}
/** The Save to GUS review, read in slices of 30 epics (a few at a time) and joined, so the check of a large plan never runs past the host's 25 s limit. */
async function previewChunked(btl){
  SYNC.save++;syncBadge();
  try{
    const ids=P.plan.epics.filter(e=>btl||e.line==='ABL'||(e.gusId&&!e.foreign)).map(e=>e.id),   /* linked BTL epics too: the backend returns an untag item only when GUS still has them in a release */sl=[];for(let i=0;i<ids.length;i+=10)sl.push(ids.slice(i,i+10));if(!sl.length)sl.push([]);
    const one=only=>retry1(()=>call('plan-commit',{teamId:H.team.Id,confirm:false,includeBtl:!!btl,...(only.length?{only}:{})}));
    const parts=(await pool(sl,3,only=>only.length?splitRun(only,one):one(only).then(r=>[r]))).flat();
    const items=parts.flatMap(r=>r.preview.items),blockers=parts.flatMap(r=>r.preview.blockers),c=a=>items.filter(i=>i.action===a).length;
    return {preview:{...parts[0].preview,items,blockers,counts:{create:c('create'),update:c('update'),unchanged:c('unchanged')}}};
  }finally{SYNC.save--;syncBadge();}
}
/** Send a long list in small slices, a few at a time, and join the {results:[]} in order. */
async function callSliced(action,data,key,size,kind,par){
  SYNC[kind]++;syncBadge();
  try{const list=data[key]||[],sl=[];for(let i=0;i<list.length;i+=size)sl.push(list.slice(i,i+size));
    const parts=(await pool(sl,par||2,x=>splitRun(x,y=>retry1(()=>call(action,{...data,[key]:y}))))).flat();return {results:parts.flatMap(r=>r.results||[])};}
  finally{SYNC[kind]--;syncBadge();}
}
const P={plan:null,rev:null,refs:{releases:[],programs:[],projects:[],sprints:[]},members:[],seq:0,timer:0,state:'idle',stateAt:'',inflight:null,el:null};
P.open={theme:false,eng:false,exec:false,kpis:false};P.sumBy='theme';
P.mOpen=new Set(); // projects whose V2MOM method is expanded on the project row (session only)
P.view={q:'',tok:[],release:[],line:[],eng:[],theme:[],group:'project',flag:'',kpi:'',col:{}};
const MF=['release','line','eng','theme'],FKEY='pl-filters-';
const filtersOn=V=>!!(V.q||V.flag||Object.values(V.col||{}).some(v=>v&&v.trim())||(V.tok&&V.tok.length)||MF.some(k=>V[k].length));
/** Saved filter selections per team: kept in memory for the session and in localStorage when the frame allows it. */
const memFilters={};
function restoreFilters(){const t=H.team&&H.team.Id;if(!t||P.view._team===t)return;P.view._team=t;let v=memFilters[t];if(!v){try{v=JSON.parse(localStorage.getItem(FKEY+t));}catch(_){}}MF.forEach(k=>{P.view[k]=v&&Array.isArray(v[k])?v[k].slice():[];});}
function saveFilters(){P.view.flag='';P.view.kpi='';const t=H.team&&H.team.Id;if(!t)return;const v={};MF.forEach(k=>{v[k]=P.view[k].slice();});memFilters[t]=v;try{localStorage.setItem(FKEY+t,JSON.stringify(v));}catch(_){}}
// Grid columns: chooser order = default order; the first GDEF are shown until the user picks their own (saved in this browser).
// GUS epic people fields besides the development lead (the owner). Quality Lead is the secondary owner and reviewer; each is a grid column the user can add from Columns.
const ROLES={qa:'Quality Lead',design:'Design Lead',perf:'Performance Lead',tpm:'TPM Lead',prod:'Product Owner'};
const GCOL={project:'Project (Measure)',name:'Epic Name',ws:'Workstream',owners:'Development Lead',engs:'Workstream Owner(s)',estimate:'Epic Est',days:'WS Est',line:'ATL/BTL',sprint:'Sprint',theme:'Theme',priority:'Priority',status:'Status',release:'Release',wstatus:'WS status',doc:'Doc',gus:'GUS',hrp:'HRP V2MOM method',v2mom:'CFS V2MOM',pmethod:'V2MOM method (project)'};
for(const k of Object.keys(ROLES))GCOL['r_'+k]=ROLES[k];
GCOL.owners='Dev Lead';GCOL.r_qa='QA Lead';GCOL.engs='WS Owners'; // short column headers (popups keep the full role names)
const roleName=(e,k)=>{const r=e.roles&&e.roles[k];return r&&r.id?(r.name||memName(r.id)||''):'';};
const GW={r_qa:130,r_design:130,r_perf:130,r_tpm:130,r_prod:130,project:112,name:230,ws:200,owners:120,priority:84,estimate:84,status:116,engs:170,days:72,sprint:120,release:150,line:104,theme:130,wstatus:116,doc:150,gus:84,hrp:130,v2mom:130,pmethod:240,act:92};
const retry1=async f=>{try{return await f();}catch(e){if(e&&(e.status===429||e.retried))throw e;return await f();}}; // a 429 was already waited out and retried by the request queue
/** Run fn over items with at most n in flight: every request stays small and several run side by side, so none nears the host's 25 s limit. */
// n is a number, or a function read before each item (a live limit: GUS saves follow the page's adaptive request limit, up to 10 at once).
async function pool(items,n,fn){const out=new Array(items.length),lim=typeof n==='function'?n:()=>n;let i=0,run=0;await Promise.all(Array.from({length:Math.min(typeof n==='function'?((window.RI_NET&&window.RI_NET.ceil)||10):n,items.length)},async()=>{while(i<items.length){while(run>=lim())await new Promise(r=>setTimeout(r,60));if(i>=items.length)break;const k=i++;run++;try{out[k]=await fn(items[k],k);}finally{run--;}}}));return out;}
/** Pull from GUS read, split into small parallel requests (epics in slices of 8, projects on their own) and merged. */
async function refreshChunked(ids,projectIds){
  SYNC.pull++;syncBadge();
  try{
    const jobs=[];for(let i=0;i<ids.length;i+=6)jobs.push({ids:ids.slice(i,i+6),projectIds:[]});
    if(projectIds.length)jobs.unshift({ids:[],projectIds});
    if(!jobs.length)jobs.push({ids:[],projectIds:[]});
    const one=j=>retry1(()=>call('plan-refresh-epics',{teamId:H.team.Id,...j}));
    // A slice GUS could not read (time-out after a retry and a split) is reported, not fatal: the rest of the pull still applies and the unread epics are never taken as deleted.
    const failedIds=[],errs=[],soft=(f,ids)=>f().catch(e=>{failedIds.push(...ids);errs.push(String(e&&e.message||e));return [];});
    const parts=(await pool(jobs,2,j=>j.ids.length?soft(()=>splitRun(j.ids,x=>one({ids:x,projectIds:[]})),j.ids):j.projectIds.length?soft(()=>splitRun(j.projectIds,x=>one({ids:[],projectIds:x})),[]):one(j).then(r=>[r]))).flat().filter(Boolean);
    if(!parts.length&&errs.length)throw new Error(errs[0]);
    const m={epics:[],projects:[],projectsError:'',foreignProjects:[],workstreams:{},stories:{},failedIds,error:errs[0]||'',wsOk:!failedIds.length&&parts.every(r=>r.wsOk===true),storiesOk:!failedIds.length&&parts.every(r=>r.storiesOk===true),childOk:!failedIds.length&&parts.every(r=>r.childOk!==false)},fp=new Map();
    for(const r of parts){m.epics.push(...(r.epics||[]));m.projects.push(...(r.projects||[]));if(r.projectsError)m.projectsError=r.projectsError;
      for(const f of (r.foreignProjects||[])){const o=fp.get(f.id);if(o)o.epicIds=[...new Set([...(o.epicIds||[]),...(f.epicIds||[])])];else fp.set(f.id,{...f});}
      Object.assign(m.workstreams,r.workstreams||{});Object.assign(m.stories,r.stories||{});}
    m.foreignProjects=[...fp.values()];return m;
  }finally{SYNC.pull--;syncBadge();}
}
/** Shared "Save to GUS" run: the starter reports progress to the server (the team's shared store); every open dashboard polls it and shows the same banner with % and, at the end, "Completed saving to GUS". */
const RUN={push:Promise.resolve(),last:0,id:'',poll:0,seen:''};
function runActive(r){r=r||P.run;return !!(r&&r.state==='running'&&Date.now()-(r.beat||0)<150000);}
function runPush(patch,force){
  const r=P.run=Object.assign({},P.run||{},patch,{beat:Date.now()});
  if(!force&&Date.now()-RUN.last<3000)return RUN.push;RUN.last=Date.now();
  const tid=r.teamId||(H.team&&H.team.Id),body={...r,by:r.by||''};delete body.teamId;delete body.mine;
  RUN.push=RUN.push.then(()=>call('plan-gsrun-set',{teamId:tid,run:body})).then(x=>{if(x&&x.lost){RUN.lost=r.id;return x;}if(x&&x.run&&!x.busy&&P.run&&P.run.id===r.id)P.run=Object.assign(P.run,{by:x.run.by});return x;},()=>null);
  return RUN.push;
}
function runPaint(){
  const host=P.el&&P.el.isConnected?P.el:null;let b=document.getElementById('pl-run');const r=P.run&&Object.assign({},P.run,{done:Math.max(0,Number(P.run.done)||0),total:Math.max(0,Number(P.run.total)||0),failed:Math.max(0,Number(P.run.failed)||0)}); // counts come from the shared run record: numbers only before they reach innerHTML
  const hide=!host||!r||(r.state!=='running'&&(!r.finishedAt||Date.now()-r.finishedAt>(r.state==='done'?5000:600000)||P.runDismiss===r.id)); // a clean finish clears itself after 5 s; one with errors stays until dismissed
  if(hide){if(b)b.remove();return;}
  const bar=host.querySelector('#pl-sbar')||host;if(!b){b=document.createElement('div');b.id='pl-run';b.setAttribute('role','status');b.setAttribute('aria-live','polite');}if(b.parentNode!==bar)bar.prepend(b);
  const pct=r.total?Math.min(100,Math.round(100*(r.done||0)/r.total)):0,stalled=r.state==='running'&&!(r.mine&&RUN.live)&&!runActive(r);
  const who=r.by&&!r.mine?` by ${esc(r.by)}`:'',at=r.finishedAt?new Date(r.finishedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';
  b.className='pl-run '+(stalled?'warn':r.state);
  b.innerHTML=r.state==='running'?(stalled?`<b>Save to GUS${who} stopped at ${r.done||0}/${r.total||0}</b><span title="The browser running it stopped reporting for over 2 minutes (tab closed, computer asleep or offline). Epics it already saved are in GUS.">saved epics are in GUS; save again for the rest</span><button type="button" data-runretry>Save to GUS again</button><button type="button" data-rundismiss aria-label="Dismiss" title="Dismiss">×</button>`:`<b>Saving to GUS${who} ${pct}%</b><progress max="100" value="${pct}"></progress><span>${r.done||0}/${r.total||0} epics${r.mine&&P.gs&&P.gs.live?` · ${P.gs.live} saving now`:''}${r.failed?` · ${r.failed} failed`:''}</span>`)
   :r.state==='done'?`<b>✓ Saved to GUS${who}</b><span>${r.total||0} epic${r.total===1?'':'s'} · ${esc(at)}</span><button type="button" data-rundismiss aria-label="Dismiss" title="Dismiss">×</button>`
   :`<b>Saved to GUS with errors${who}</b><span>${r.failed||0}/${r.total||0} failed${at?' · '+esc(at):''}</span>${r.mine&&P.runResult?'<button type="button" data-runview>Details</button>':''}<button type="button" data-rundismiss aria-label="Dismiss" title="Dismiss">×</button>`;
  if(r.state==='done'&&r.finishedAt){clearTimeout(RUN.hideT);RUN.hideT=setTimeout(runPaint,Math.max(0,r.finishedAt+5100-Date.now()));}
const d=document.getElementById('pl-commit');if(d&&r.state==='running'&&!r.mine)d.disabled=!stalled; // a teammate's live run holds the button; once it stops reporting, Save to GUS again must work
}
async function runPoll(){
  if(!P.el||!P.el.isConnected||!H.team||document.hidden||RUN.busy)return;
  RUN.busy=true;try{
    const x=await call('plan-gsrun-get',{teamId:H.team.Id});const r=x&&x.run;
    if(r&&!(P.run&&P.run.mine&&P.run.id===r.id&&(P.run.state==='running'||r.state==='running'))){
      const was=P.run;P.run=Object.assign({},r,{mine:!!(was&&was.mine&&was.id===r.id)});
      if(!P.run.mine&&r.state!=='running'&&RUN.seen!==r.id+r.state){const sawRunning=RUN.seen===r.id+'running';RUN.seen=r.id+r.state;
        if(sawRunning&&!P.userEdit&&P.state!=='dirty'&&P.state!=='saving'){try{load(P.el);}catch(_){}}}
      else if(r.state==='running')RUN.seen=r.id+'running';
      const d=document.getElementById('pl-commit');if(d&&!(r.state==='running'&&runActive(r)))d.disabled=false;
    }
    runPaint();
  }catch(_){}finally{RUN.busy=false;}
}
setInterval(()=>{if(P.run&&P.run.state==='running'&&P.run.mine){if(RUN.live&&Date.now()-(P.run.beat||0)>30000)runPush({},true);return runPaint();}RUN.tick=(RUN.tick||0)+1;if(window.apiRateLimited&&window.apiRateLimited())return;if(runActive(P.run)?RUN.tick%2===0:RUN.tick%12===0)runPoll();},2500); // every 5 s while a teammate's save runs, every 30 s otherwise; paused while GUS Apps rate limits
setInterval(runPaint,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)runPoll();});
document.addEventListener('click',e=>{const t=e.target.closest&&e.target.closest('#pl-run [data-rundismiss],#pl-run [data-runview],#pl-run [data-runretry]');if(!t)return;if(t.hasAttribute('data-runretry')){document.getElementById('pl-commit')?.click();return;}if(t.hasAttribute('data-rundismiss')){P.runDismiss=P.run&&P.run.id;runPaint();}else if(P.runResult)showResult(P.runResult);});
/** Save to GUS, one epic per request, one after another. The server writes GUS only (defer) and returns the new GUS ids; they go into the dashboard plan here and are saved in a small autosave every 5 epics and at the end,
 *  so a long run is many quick GUS requests (never near the 25 s host limit) and teammates' edits keep merging normally. A request cut off by the host is retried once and then recorded as failed for that epic only;
 *  a retry after a cut-off is safe because the server finds an epic or project it already created by name and links it instead of creating a second one. */
function applyCommit(rec,pre){
  if(!rec||!P.plan)return 0;let n=0;
  for(const [pid,g] of Object.entries(rec.projects||{})){const p=P.plan.projects.find(x=>x.id===pid);if(p&&g&&p.gusId!==g){p.gusId=g;n++;}}
  for(const [eid,x] of Object.entries(rec.epics||{})){const e=P.plan.epics.find(y=>y.id===eid);if(!e||!x||!x.gusId)continue;e.gusId=x.gusId;e.foreign=x.foreign===true;if(x.synced)e.synced=x.synced;n++;
    if(!P.gsnap)snapGus();P.gsnap.set(e.gusId,JSON.stringify(gusSnap((pre&&pre[eid])||e)));} // what was sent, so an edit made while the request ran is still pushed by the next sync
  return n;
}
// GUS save requests in flight at once: one less than the page's live request limit (RI_NET.max adapts 2-10 to how GUS Apps answers), so other requests are not all queued behind saves.
const SAVE_PAR=()=>Math.max(1,((window.RI_NET&&window.RI_NET.max)||4)-1);
async function commitChunked(btl,epicIds){
  SYNC.save++;syncBadge();RUN.live=true;
  const res=[];let failed=0,pending=0;const t0=Date.now(),names=new Map(P.plan.epics.map(e=>[e.id,e.name])),nm=id=>names.get(id)||'epic';
  const G=P.gs=P.gs||{};G.live=0;G.state='syncing';G.step='commit';G.total=epicIds.length;G.done=0;G.at=Date.now();P.gsPaint&&P.gsPaint();
  const prog=(i,note)=>{const t=`Saving to GUS… ${i} of ${epicIds.length} done${failed?` · ${failed} failed`:''}${note?' · '+note:''}`;const b=document.getElementById('pl-confirm');if(b&&b.isConnected)b.textContent=t;G.done=i;P.gsPaint&&P.gsPaint();runPush({state:'running',total:epicIds.length,done:i,failed});runPaint();};
  let persisting=null;const persist=async()=>{while(persisting)await persisting;if(!pending||!same())return;pending=0;setState('dirty');runPush({},true);persisting=flush(true).catch(()=>{});try{await persisting;}finally{persisting=null;}}; // one plan save at a time from this run
  const tid=(P.run&&P.run.teamId)||H.team.Id,runId=P.run&&P.run.id,gen=P.seq,same=()=>!!(P.plan&&H.team&&H.team.Id===tid&&P.seq===gen);let stop=''; // same team and same load: a merge after a teammate's save keeps the run going
  try{
    prog(0);await runPush({},true); // confirm this browser still holds the team's run before the first GUS write
    // Epics are saved several at a time (SAVE_PAR requests in flight, each one epic, so each stays far below the 25 s limit).
    // A project not yet in GUS is created by its first epic: those go first (one per project), then every other epic runs in parallel and links to it.
    let done=0;const halted=new Set();
    const saveOne=async id=>{
      // Stop (never write GUS) if this browser no longer holds the team's run, or the user switched team or reloaded the plan.
      if(!stop&&RUN.lost&&RUN.lost===runId)stop='Another Save to GUS took over this run, so this one stopped.';
      else if(!stop&&!same())stop='The team or plan changed during Save to GUS, so it stopped.';
      if(stop){failed++;halted.add(id);res.push({ok:false,epicId:id,name:nm(id),error:stop+' Not saved: run Save to GUS again.'});prog(++done);return;}
      const src=P.plan.epics.find(e=>e.id===id),pre={};if(src)pre[src.id]=JSON.parse(JSON.stringify(src));
      let r=null,err='';G.live=(G.live||0)+1;runPaint();
      try{for(let a=0;a<2&&!r;a++){
        try{r=await call('plan-commit',{teamId:tid,confirm:true,includeBtl:!!btl,acknowledged:true,defer:true,only:[id]});}
        catch(e){err=String(e&&e.message||e);if(a===0&&isSlow(err)){prog(done,'retrying '+nm(id));await wait(4000);}else break;} // retry only a host cut-off, after the first request has surely ended
      }}finally{G.live--;}
      if(r){res.push(...(r.results||[]).map(x=>({epicId:id,...x})));failed+=r.failed||0;if(same())pending+=applyCommit(r.records,pre);}
      else{failed++;res.push({ok:false,epicId:id,name:nm(id),error:isSlow(err)?`${err} — it may still have reached GUS; Save to GUS again to confirm (nothing is duplicated).`:err});}
      prog(++done);
      if(pending>=SAVE_PAR()*2)await persist();
    };
    const byId=new Map(P.plan.epics.map(e=>[e.id,e])),prjOf=new Map(P.plan.projects.map(p=>[p.id,p])),pk=p=>String(p.name||p.id).trim().toLowerCase(),first=[],seen=new Set(),newPrj=new Map();
    for(const id of epicIds){const e=byId.get(id),p=e&&prjOf.get(e.projectId);if(!p||p.gusId)continue;const k=pk(p);newPrj.set(id,p);if(seen.has(k))continue;seen.add(k);first.push(id);}
    const firstSet=new Set(first);
    await pool(first,SAVE_PAR,saveOne);
    if(first.length)await persist(); // the new GUS projects reach the shared plan before their other epics are sent
    // An epic whose new project did not get a GUS id (its first epic failed) is not sent: parallel requests would each create the project.
    const rest=[];for(const id of epicIds){if(firstSet.has(id))continue;const p=newPrj.get(id);
      if(p&&!p.gusId&&!(P.plan.projects.find(x=>x.id===p.id)||{}).gusId){failed++;res.push({ok:false,epicId:id,name:nm(id),error:`Not sent: the project “${p.name||'(unnamed)'}” could not be created in GUS (see its first epic). Save to GUS again.`});prog(++done);continue;}rest.push(id);}
    // Epics not yet in GUS that share a name go one after another in one lane (GUS links an epic by team + name, so two at once would both create it).
    const lanes=new Map();for(const id of rest){const e=byId.get(id),k=e&&!e.gusId?'n:'+String(e.name||'').trim().toLowerCase():'i:'+id;(lanes.get(k)||lanes.set(k,[]).get(k)).push(id);}
    await pool([...lanes.values()],SAVE_PAR,async lane=>{for(const id of lane)await saveOne(id);});
    await persist();
    G.state=failed?'error':'done';G.at=Date.now();{const fin={state:failed?'error':'done',total:epicIds.length,done:epicIds.length,failed,finishedAt:Date.now(),note:stop};runPush(fin,true).then(x=>{if(!x)setTimeout(()=>{if(P.run&&P.run.id===runId)runPush(fin,true);},3000);});}runPaint();GSL().unshift({at:Date.now(),n:epicIds.length,bad:failed,err:failed?'Save to GUS finished with errors':'',ok:!failed,ms:Date.now()-t0});GSL().length=Math.min(GSL().length,30);{const bad=res.filter(x=>x&&x.ok===false);if(failed||bad.length||stop)notify('commit','error',`Save to GUS: ${bad.length||failed} of ${epicIds.length} epic${epicIds.length>1?'s':''} not saved`,[stop,...bad.map(x=>(x.name||'Epic')+': '+(x.error||x.err||'GUS refused it'))].filter(Boolean).join('\n'),{ids:bad.map(x=>x.epicId||x.gusId).filter(Boolean)});else notify('commit','ok');}
    return {results:res,failed};
  }finally{RUN.live=false;SYNC.save--;syncBadge();P.gsPaint&&P.gsPaint();if(P.gsHeld){P.gsHeld=false;setTimeout(()=>gsPush(),0);}}
}
const GDEF=['project','name','ws','theme','owners','engs','r_qa','days','estimate','line','priority'],GKEY='pl-grid-cols';
let memCols; // in-memory source of truth: localStorage can be blocked inside the GUS Apps frame, so the session always works and storage is best-effort persistence
const gridCols=()=>{const o=gridCols0();try{if(memCols===undefined&&!o.includes('r_qa')&&localStorage.getItem(GKEY)&&!localStorage.getItem(GKEY+'-qa')){localStorage.setItem(GKEY+'-qa','1');o.splice(o.includes('owners')?o.indexOf('owners')+1:o.length,0,'r_qa');localStorage.setItem(GKEY,JSON.stringify(o));}}catch(_){}return o;};
const gridCols0=()=>{let v=memCols;if(v===undefined){try{v=JSON.parse(localStorage.getItem(GKEY));}catch(_){}}const keep=Array.isArray(v)?v.filter(k=>GCOL[k]):null;if(keep&&keep.length&&!keep.includes('priority')&&!memCols&&!localStorage.getItem(GKEY+'-pri')){keep.splice(Math.max(keep.indexOf('line')+1,keep.length),0,'priority');try{localStorage.setItem(GKEY+'-pri','1');localStorage.setItem(GKEY,JSON.stringify(keep));}catch(_){}}if(!keep||!keep.length)return GDEF.slice();const o=[...new Set(keep)],i=o.indexOf('estimate');if(i>=0&&o[i+1]==='days'){o[i]='days';o[i+1]='estimate';}try{if(!memCols&&!localStorage.getItem(GKEY+'-th')){localStorage.setItem(GKEY+'-th','1');const t=o.indexOf('theme'),pr=o.indexOf('priority');if(t>=0&&pr>=0&&t!==pr-1){o.splice(t,1);o.splice(o.indexOf('priority'),0,'theme');localStorage.setItem(GKEY,JSON.stringify(o));}}}catch(_){}
  try{if(!memCols&&!localStorage.getItem(GKEY+'-th2')){localStorage.setItem(GKEY+'-th2','1');const t=o.indexOf('theme'),w=o.indexOf('ws');if(t>=0&&w>=0&&t!==w+1){o.splice(t,1);o.splice(o.indexOf('ws')+1,0,'theme');localStorage.setItem(GKEY,JSON.stringify(o));}}}catch(_){}
  try{if(!memCols&&!localStorage.getItem(GKEY+'-qa2')){localStorage.setItem(GKEY+'-qa2','1');const q=o.indexOf('r_qa'),e=o.indexOf('engs');if(q>=0&&e>=0&&q!==e+1){o.splice(q,1);o.splice(o.indexOf('engs')+1,0,'r_qa');localStorage.setItem(GKEY,JSON.stringify(o));}}}catch(_){}return o;};
const setGridCols=l=>{memCols=l||null;try{if(l)localStorage.setItem(GKEY,JSON.stringify(l));else localStorage.removeItem(GKEY);}catch(_){}};
const priOpts=v=>{const n=v==null||v===''?0:Number(v),L=[0,1,2,3,4,5];if(!L.includes(n))L.push(n);return L.sort((a,b)=>a-b).map(x=>`<option value="${x}"${x===n?' selected':''}>P${x}</option>`).join('');};
const relNum=r=>{const m=String(r.name||'').match(/(\d+)\s*$/);return m?Number(m[1]):-1;};
// Drag a workstream (grip) within its epic or into another epic; Up/Down on the focused grip nudges it one place.
function moveWs(wid,toE,idx){
  const pl=P.plan;let w=null;
  for(const e of pl.epics){const k=e.workstreams.findIndex(x=>x.id===wid);if(k>=0){w=e.workstreams.splice(k,1)[0];break;}}
  const te=pl.epics.find(e=>e.id===toE);if(!w||!te)return false;
  te.workstreams.splice(idx==null||idx<0?te.workstreams.length:Math.min(idx,te.workstreams.length),0,w);return true;
}
// Save right away (no 1.5 s wait) so a reload straight after a reorder cannot lose it.
const saveNow=()=>{setState('dirty');flush(true);};
// Reorder an epic among the epics of its own project (the grid lists a project's epics in plan order).
function moveEpic(id,refId,after){
  const eps=P.plan.epics,e=eps.find(x=>x.id===id),t=eps.find(x=>x.id===refId);if(!e||!t||e===t||e.projectId!==t.projectId)return false;
  eps.splice(eps.indexOf(e),1);eps.splice(eps.indexOf(t)+(after?1:0),0,e);return true;
}
function wireDrag(el){
  const clear=()=>el.querySelectorAll('.pl-dragging,.pl-drop-above,.pl-drop-below').forEach(x=>x.classList.remove('pl-dragging','pl-drop-above','pl-drop-below'));
  el.ondragstart=ev=>{const eg=ev.target.closest&&ev.target.closest('[data-egrip]');if(eg){const tr=eg.closest('tr');P.drag={e:eg.dataset.egrip};ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',eg.dataset.egrip);try{ev.dataTransfer.setDragImage(tr,16,16);}catch(_){}el.querySelectorAll(`tr[data-e="${CSS.escape(eg.dataset.egrip)}"]`).forEach(r=>r.classList.add('pl-dragging'));return;}const g=ev.target.closest&&ev.target.closest('[data-grip]');if(!g)return;const tr=g.closest('tr'),w=g.closest('[data-w]');P.drag={w:w.dataset.w};ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',w.dataset.w);try{ev.dataTransfer.setDragImage(tr,16,16);}catch(_){}tr.classList.add('pl-dragging');};
  // Where an epic drag would land: the hovered epic must be another epic of the same project; upper half of its rows = before it, lower half = after it.
  const epicDrop=(tr,ev)=>{const d=P.drag&&P.plan.epics.find(x=>x.id===P.drag.e),t=P.plan.epics.find(x=>x.id===tr.dataset.e);if(!d||!t||d===t||d.projectId!==t.projectId)return null;
    const rows=[...el.querySelectorAll(`.pl-grid tbody tr[data-e="${CSS.escape(t.id)}"]`)],top=rows[0].getBoundingClientRect().top,bot=rows[rows.length-1].getBoundingClientRect().bottom;return {rows,after:ev.clientY>(top+bot)/2};};
  el.ondragend=()=>{P.drag=null;clear();};
  el.ondragover=ev=>{if(!P.drag)return;if(P.drag.e){const tr=ev.target.closest('.pl-grid tbody tr[data-e]:not([data-kid])'),te=tr&&epicDrop(tr,ev);el.querySelectorAll('.pl-drop-above,.pl-drop-below').forEach(x=>x.classList.remove('pl-drop-above','pl-drop-below'));if(!te)return;ev.preventDefault();ev.dataTransfer.dropEffect='move';(te.after?te.rows[te.rows.length-1]:te.rows[0]).classList.add(te.after?'pl-drop-below':'pl-drop-above');return;}const tr=ev.target.closest('.pl-grid tbody tr[data-e]:not([data-kid])');if(!tr)return;ev.preventDefault();ev.dataTransfer.dropEffect='move';const r=tr.getBoundingClientRect(),after=ev.clientY>r.top+r.height/2;el.querySelectorAll('.pl-drop-above,.pl-drop-below').forEach(x=>x.classList.remove('pl-drop-above','pl-drop-below'));tr.classList.add(after?'pl-drop-below':'pl-drop-above');};
  el.ondrop=ev=>{if(!P.drag)return;if(P.drag.e){const tr=ev.target.closest('.pl-grid tbody tr[data-e]:not([data-kid])'),te=tr&&epicDrop(tr,ev),id=P.drag.e;P.drag=null;clear();if(!te)return;ev.preventDefault();if(moveEpic(id,tr.dataset.e,te.after)){drawKeep();saveNow();}return;}const tr=ev.target.closest('.pl-grid tbody tr[data-e]:not([data-kid])');if(!tr)return;ev.preventDefault();
    const r=tr.getBoundingClientRect(),after=ev.clientY>r.top+r.height/2,wid=P.drag.w,toE=tr.dataset.e,ref=tr.dataset.wr;P.drag=null;
    if(ref===wid){clear();return;}
    const te=P.plan.epics.find(e=>e.id===toE);if(!te)return;
    // index in the target epic once the dragged row is out of it
    const rest=te.workstreams.filter(x=>x.id!==wid),at=ref?rest.findIndex(x=>x.id===ref):-1,idx=at<0?-1:at+(after?1:0);
    const fe=P.plan.epics.find(e=>e.workstreams.some(x=>x.id===wid)),w=fe&&fe.workstreams.find(x=>x.id===wid),oi=fe?fe.workstreams.indexOf(w):-1;
    // A workstream that is a story in GUS must be re-parented there too, or the next Pull from GUS would bring it back under the old epic (a copy).
    const gusMove=!!(w&&w.gusId&&fe!==te);
    if(gusMove&&!te.gusId){clear();window.toast?.('Save the target epic to GUS first (Save to GUS), then move this workstream: it is already a story in GUS.',true);return;}
    if(moveWs(wid,toE,idx)){drawKeep();queueSave();
      if(gusMove)call('plan-move-workstream',{teamId:H.team.Id,workstream:{gusId:w.gusId,epicGusId:te.gusId}}).then(()=>window.toast?.('Moved “'+(w.name||'workstream')+'” to “'+(te.name||'epic')+'” in GUS too.'),err=>{moveWs(wid,fe.id,oi);drawKeep();queueSave();window.toast?.('Could not move it in GUS, so it was put back: '+String(err&&err.message||err),true);});}
  };
  el.onkeydown=ev=>{const eg=ev.target.closest&&ev.target.closest('[data-egrip]');if(eg&&(ev.key==='ArrowUp'||ev.key==='ArrowDown')){ev.preventDefault();const id=eg.dataset.egrip,eps=P.plan.epics,e=eps.find(x=>x.id===id),sib=e&&eps.filter(x=>x.projectId===e.projectId),k=sib?sib.indexOf(e):-1,n=sib&&sib[k+(ev.key==='ArrowUp'?-1:1)];if(n&&moveEpic(id,n.id,ev.key==='ArrowDown')){drawKeep();saveNow();P.el.querySelector(`[data-egrip="${CSS.escape(id)}"]`)?.focus({preventScroll:true});}return;}
    const g=ev.target.closest&&ev.target.closest('[data-grip]');if(!g||(ev.key!=='ArrowUp'&&ev.key!=='ArrowDown'))return;ev.preventDefault();
    const wid=g.closest('[data-w]').dataset.w,e=P.plan.epics.find(x=>x.workstreams.some(w=>w.id===wid));if(!e)return;
    const k=e.workstreams.findIndex(w=>w.id===wid),n=k+(ev.key==='ArrowUp'?-1:1);if(n<0||n>=e.workstreams.length)return;
    moveWs(wid,e.id,n);drawKeep();queueSave();P.el.querySelector(`[data-w="${wid}"] [data-grip]`)?.focus({preventScroll:true});};
}
// "+ Project" / "+ Epic": a sectioned dialog that creates the record in GUS right away (any signed-in user).
const crField=(label,hint,ctl,cls)=>`<label class="pl-cr-f${cls?' '+cls:''}"><span>${label}${hint?` <small>${hint}</small>`:''}</span>${ctl}</label>`;
// Keep only formatting tags (no attributes except a safe link); bare top-level text and inline runs are wrapped in <p>, like the GUS rich text field.
const RICH_OK=new Set(['p','br','b','strong','i','em','u','s','strike','del','ul','ol','li','a','sub','sup','blockquote','h1','h2','h3']),RICH_INLINE=new Set(['b','strong','i','em','u','s','strike','del','a','sub','sup','br']);
function cleanRich(html){
  const body=new DOMParser().parseFromString('<body>'+String(html||''),'text/html').body;
  const walk=n=>{[...n.childNodes].forEach(c=>{
    if(c.nodeType===3)return;if(c.nodeType!==1){c.remove();return;}
    let t=c.tagName.toLowerCase();if(/^(script|style|iframe|object|embed|head|title|meta|link)$/.test(t)){c.remove();return;}
    walk(c);
    if(t==='div')t='p';
    if(!RICH_OK.has(t)){c.replaceWith(...c.childNodes);return;}
    const href=t==='a'?(c.getAttribute('href')||'').trim():'',n2=document.createElement(t);
    if(t==='a'&&/^(https?:\/\/|mailto:)/i.test(href)){n2.setAttribute('href',href);n2.setAttribute('target','_blank');n2.setAttribute('rel','noopener noreferrer');}
    n2.append(...c.childNodes);c.replaceWith(n2);});};
  walk(body);
  let out='',run='';const flush=()=>{if(run.replace(/<br>|&nbsp;|\s/g,''))out+='<p>'+run+'</p>';run='';};
  body.childNodes.forEach(c=>{if(c.nodeType===3||RICH_INLINE.has(c.tagName.toLowerCase()))run+=c.nodeType===3?esc(c.textContent):c.outerHTML;else{flush();out+=c.outerHTML;}});flush();
  out=out.replace(/<(p|li)>\s*<\/\1>/g,'');return out.replace(/<[^>]*>|&nbsp;|\s/g,'')?out.slice(0,30000):'';
}
const crSection=(title,body)=>`<section class="pl-cr-s"><h3>${title}</h3><div class="pl-cr-g">${body}</div></section>`;
const crAuto=rows=>`<div class="pl-cr-auto" aria-label="Set automatically">${rows.map(([k,v])=>`<div title="${esc(k)}: ${esc(v)}"><i>${esc(k)}:</i> ${esc(v)}</div>`).join('')}</div>`;
/** The theme GUS gets on a workstream story, same rule as the backend: R<release>_<team short>_Workstream (e.g. R268_VC_Workstream). */
const wsTheme=relName=>{const sh=H.team&&H.team.theme;if(!sh)return '(none: this team has no theme short form)';const r=(String(relName||'').match(/\d{3,}/)||['268'])[0];return `R${r}_${sh}_Workstream`;};
// Default Product Tag per team: the tag remembered in this browser, else the team's main tag (most used on its work in GUS).
function defTag(tags,key){let v='';try{v=localStorage.getItem(key)||'';}catch(_){}
  if(v&&tags.some(t=>t.id===v))return v;
  const n=H.team&&H.team.tag,t=n&&tags.find(x=>x.name===n);return t?t.id:'';}
function crDialog(title,sub,bodyHtml,okLabel,submit){
  const el=openModal(title,`<p class="pl-cr-sub">${esc(sub)}</p>${bodyHtml}<p class="pl-cr-err" role="alert" hidden></p><div class="pl-cr-foot"><span class="note">Created in GUS immediately when you confirm.</span><span class="pl-cr-btns"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" data-ok disabled>${esc(okLabel)}</button></span></div>`);
  el.querySelector('.nd-modal').classList.add('pl-cr');
  {const m=el.querySelector('.nd-modal'),x=m.querySelector('.nd-x'),b=document.createElement('button');b.type='button';b.className='nd-x pl-cr-expand';
    const set=on=>{m.classList.toggle('pl-cr-wide',on);b.textContent=on?'⤡':'⤢';b.title=b.ariaLabel=on?'Shrink dialog':'Expand dialog';b.setAttribute('aria-pressed',on);try{localStorage.setItem('ri-cr-wide',on?'1':'');}catch(_){}};
    b.onclick=()=>set(!m.classList.contains('pl-cr-wide'));x.before(b);let w=false;try{w=!!localStorage.getItem('ri-cr-wide');}catch(_){}set(w);}
  const ok=el.querySelector('[data-ok]'),err=el.querySelector('.pl-cr-err');
  const fail=m=>{err.textContent=m;err.hidden=!m;};
  let busy=false;
  const sync=()=>{ok.disabled=busy;let r=true;try{r=!el._ready||!!el._ready();}catch(_){}ok.classList.toggle('pl-ready',r);ok.classList.toggle('pl-notready',!r);};el._sync=sync;el._deny=()=>{};
  el.addEventListener('input',()=>sync());el.addEventListener('change',()=>sync());
  // Once the input is validated a handler calls detach(): the dialog disappears at once and the GUS calls and the plan save carry on in the background. If one of them fails the dialog comes back with the error and what was typed.
  let hidden=false;const detach=()=>{if(hidden)return;hidden=true;el.style.display='none';window.toast?.('Saving in the background…',false);};
  const go=async()=>{if(ok.disabled)return;fail('');busy=true;ok.textContent='Creating…';sync();
    try{await submit(el,fail,detach);}catch(e){if(hidden){hidden=false;el.style.display='';}fail(String(e&&e.message||e));if(el.isConnected===false)window.toast?.(String(e&&e.message||e),true);}finally{busy=false;ok.textContent=ok.dataset.label||okLabel;sync();hidden=false;}};
  ok.onclick=go;
  el.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.tagName==='INPUT'&&!ev.target.hasAttribute('data-noenter')){ev.preventDefault();go();}});
  return el;
}
// Tree state: which project / epic rows are collapsed (per team, remembered in this browser).
const colKey=()=>'ri-collapse-'+(H.team&&H.team.Id);
/** Every load starts fully collapsed (projects and epics); rows added afterwards stay open so they can be edited. */
const collapsed=()=>{const t=H.team&&H.team.Id&&String(H.team.Id).slice(0,15);if(!P.col||P.colTeam!==t){P.colTeam=t;P.col=new Set();P.colSeed=null;P.colSeen=new Set();}
  // Only rows never seen before start collapsed: the plan object is replaced on every save/merge/GUS sync, and that must not fold what the user has expanded.
  if(P.plan&&P.colSeed!==P.plan){P.colSeed=P.plan;const sn=P.colSeen||(P.colSeen=new Set()),sd=k=>{if(!sn.has(k)){sn.add(k);P.col.add(k);}};P.plan.projects.forEach(p=>sd('p:'+p.id));P.plan.epics.forEach(e=>sd('e:'+e.id));}return P.col;};
/** Group rows (Outcome, Priority, Theme... and the project rows inside a group) start collapsed too, the first time this page shows them; after that the user's open/closed choice is kept across redraws. */
const foldSeen=(fold,k)=>{const sn=P.colSeen||(P.colSeen=new Set());if(!sn.has(k)){sn.add(k);fold.add(k);}return fold;};
const setCollapsed=(k,on)=>{const c=collapsed();if(on)c.add(k);else c.delete(k);try{localStorage.setItem(colKey(),JSON.stringify([...c]));}catch(_){}};
// Smart shortening for GUS name limits (Project and Epic names: 80). Applies the least lossy step first and stops as soon as the name fits.
const NAME_ABBR=[[/\binfrastructure\b/gi,'Infra'],[/\bconfiguration\b/gi,'Config'],[/\bapplications\b/gi,'Apps'],[/\bapplication\b/gi,'App'],[/\benvironments\b/gi,'Envs'],[/\benvironment\b/gi,'Env'],[/\bperformance\b/gi,'Perf'],[/\bdocumentation\b/gi,'Docs'],[/\bmanagement\b/gi,'Mgmt'],[/\bauthentication\b/gi,'Auth'],[/\bimplementation\b/gi,'Impl'],[/\bdevelopment\b/gi,'Dev'],[/\band\b/gi,'&'],[/\bwith\b/gi,'w/']];
function smartShorten(name,max){
  const tidy=x=>x.replace(/\s+([,:;)])/g,'$1').replace(/\s{2,}/g,' ').replace(/[\s,;:\-–—&/]+$/,'').trim();
  let s=tidy(String(name||''));if(s.length<=max)return s;
  // 1. "Advanced Cross Region Continuity (ACRC)" -> "ACRC" when the initials spell the acronym.
  for(let from=0;;){const re=/\s*\(([A-Z][A-Z0-9]{1,9})\)/g;re.lastIndex=from;const x=re.exec(s);if(!x)break;
    const ac=x[1],w=s.slice(0,x.index).split(' '),tail=w.slice(-ac.length);
    if(tail.length===ac.length&&tail.map(t=>t[0]).join('').toUpperCase()===ac){s=w.slice(0,-ac.length).concat(ac).join(' ')+s.slice(x.index+x[0].length);from=0;}else from=x.index+x[0].length;}
  s=tidy(s);if(s.length<=max)return s;
  // 2. Common abbreviations, applied one at a time.
  for(const [re,to] of NAME_ABBR){s=s.replace(re,to);if(s.length<=max)return tidy(s);}
  // 3. Remaining parentheticals, then a trailing "by Q3" style timing qualifier.
  s=tidy(s.replace(/\s*\([^)]*\)/g,''));if(s.length<=max)return s;
  s=tidy(s.replace(/\s+(?:by|in|before|until)\s+(?:Q[1-4]|FY\d{2,4}|H[12]|CY\d{2,4}|\d{4})(?:\s+\w+)?$/i,''));if(s.length<=max)return s;
  // 4. Cut at the last clause boundary that fits, else at a word boundary.
  let cut=-1;const re=/\s(?:for|to|by|in|on|across|so that|using)\s/gi;let m;
  while((m=re.exec(s))&&m.index<=max)cut=m.index;
  if(cut>=Math.min(20,max/2))return tidy(s.slice(0,cut));
  const t=s.slice(0,max-1),sp=t.lastIndexOf(' ');
  return tidy(sp>=max/2?t.slice(0,sp):t)+'…';
}
// Shows "Suggested (n/80): …  [Use suggestion]" in `box` while the field is over the limit. Call the returned function to refresh.
function fitSuggest(input,max,box,what){
  const upd=()=>{const v=input.value.trim(),L=v.length;if(L<=max){box.innerHTML='';return;}
    const sug=smartShorten(v,max);
    box.innerHTML=`${esc(what)} is ${L} characters; GUS allows at most ${max}. Suggested (${sug.length}/${max}): <b>${esc(sug)}</b>${sug?' <button type="button" class="button small" data-fit>Use suggestion</button>':''}`;
    const use=box.querySelector('[data-fit]');if(use)use.onclick=()=>{input.value=sug;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();};};
  input.addEventListener('input',upd);upd();return upd;
}
const crUser=()=>(P.user&&P.user.name)||'You (signed-in GUS user)';
function newProjectAt(){
  const pl=P.plan,methods=ioLists().methods,PGK='pl-prog-'+H.team.Id;let prog=P.refs.program,listing=P.refs.projects;
  let saved='';try{saved=localStorage.getItem(PGK)||'';}catch(_){}
  if(saved&&(!prog||saved.toLowerCase()!==prog.name.toLowerCase()))prog=null,listing=[];
  const inPlan=g=>pl.projects.some(x=>(g.id&&x.gusId===g.id)||x.name.toLowerCase()===g.name.toLowerCase());
  let avail=listing.filter(g=>!inPlan(g));
  const mode=`<div class="pl-cr-seg" role="tablist" aria-label="Project source"><button type="button" role="tab" data-mode="pick">Pick from GUS</button><button type="button" role="tab" data-mode="new">Enter new project</button></div>`;
  const body=
    crSection('Project',mode+
      crField('GUS program','type or pick the program; its projects are listed below',`<input class="hub-inline" type="text" list="pl-cr-progs" data-pg value="${esc(saved||(prog?prog.name:''))}" placeholder="e.g. Caching Services - 268" autocomplete="off"><datalist id="pl-cr-progs">${(P.refs.programs||[]).map(x=>`<option value="${esc(x.name)}"></option>`).join('')}</datalist>`,'wide')+`<p class="pl-cr-hint" data-pgmsg role="status">${prog?'':'No program was found for this team. Enter the GUS program name to list its projects.'}</p>`+
      crField('GUS project',`<span data-avn>${avail.length} not yet in this plan</span>`,`<select class="hub-inline" data-g>${avail.length?avail.map(g=>opt(g.id,g.name,false)).join(''):opt('','No projects found for this program',true)}</select>`,'wide pl-cr-pick')+
      crField('Measure name',`new project in GUS · <span data-ncnt>0 / ${PROJECT_NAME_MAX}</span>`,`<input class="hub-inline" type="text" data-n placeholder="e.g. M1.1.3: Baseline reliability" autocomplete="off">`,'wide pl-cr-new')+`<p class="pl-cr-fit pl-cr-new" data-fit role="status"></p>`+
      crField('Project Shortform','e.g. HRP M1.1.3',`<input class="hub-inline" type="text" data-s maxlength="60" placeholder="e.g. HRP M1.1.3">`,'wide')+`<p class="pl-cr-hint" data-hint hidden></p>`)+
    crSection('V2MOM',crField('V2MOM method','saved on the project in GUS',`<input class="hub-inline" type="text" list="pl-cr-methods" data-m maxlength="1000" placeholder="Pick an existing method or type a new one" autocomplete="off"><datalist id="pl-cr-methods">${methods.map(m=>`<option value="${esc(m)}"></option>`).join('')}</datalist>`,'wide'))+
    crAuto([['Team',H.team.Name],['Owner',crUser()]]);
  let md=avail.length?'pick':'new';
  const el=crDialog('Add project','Pick a project that already exists in GUS, or enter a new one. Either way it is shared with every team.',body,'Add project',async(el,fail,detach)=>{
    const sh=el.querySelector('[data-s]').value.trim(),method=el.querySelector('[data-m]').value.trim();let name,gusId='',r;
    if(md==='pick'){
      const g=avail.find(x=>x.id===el.querySelector('[data-g]').value);if(!g)throw new Error('Pick a project, or switch to “Enter new project”.');
      name=g.name;gusId=g.id;
      r={gusId:g.id,created:false,programId:g.programId,programName:g.programName};
      if(method&&method!==g.method)await call('plan-create-project',{teamId:H.team.Id,project:{name,method,gusId}}).catch(()=>{});
    }else{
      name=el.querySelector('[data-n]').value.trim();
      if(!name){el.querySelector('[data-n]').focus();throw new Error('Enter the measure (project) name.');}
      if(name.length>PROJECT_NAME_MAX){el.querySelector('[data-n]').focus();throw new Error(`Project name is ${name.length} characters; GUS allows at most ${PROJECT_NAME_MAX}. Use the suggestion or shorten it by ${name.length-PROJECT_NAME_MAX}.`);}
      const pn=el.querySelector('[data-pg]').value.trim();if(!prog&&!pn)throw new Error('Enter the GUS program first, so the project can be created in it.');
      detach();
      r=await call('plan-create-project',{teamId:H.team.Id,project:{name,method,programName:prog?prog.name:pn}});
    }
    let p=pl.projects.find(x=>x.gusId===r.gusId);
    if(!p){p={id:uid('p'),name,short:sh||shortProj(name),theme:'',gusId:r.gusId};pl.projects.push(p);}
    Object.assign(p,{name,short:sh||p.short||shortProj(name),method:method||p.method||'',gusId:r.gusId,programId:r.programId,programName:r.programName});
    if(!P.refs.projects.some(x=>x.id===r.gusId))P.refs.projects.push({id:r.gusId,name,programId:r.programId,programName:r.programName,method});
    closeModal();drawKeep();queueSave();window.toast?.(r.created?`Created project “${name}” in GUS.`:`Added GUS project “${name}” to the plan.`,false);
  });
  const g=el.querySelector('[data-g]'),n=el.querySelector('[data-n]'),sh=el.querySelector('[data-s]'),m=el.querySelector('[data-m]'),hint=el.querySelector('[data-hint]'),ok=el.querySelector('[data-ok]');let shTouched=false;
  const known=new Map(P.refs.projects.map(x=>[x.name.toLowerCase(),x]));
  const ncnt=el.querySelector('[data-ncnt]'),fitBox=el.querySelector('[data-fit]');
  const fit=fitSuggest(n,PROJECT_NAME_MAX,fitBox,'Project name');
  const count=()=>{const L=n.value.trim().length;ncnt.textContent=`${L} / ${PROJECT_NAME_MAX}`;ncnt.classList.toggle('over',L>PROJECT_NAME_MAX);n.classList.toggle('bad',L>PROJECT_NAME_MAX);};
  n.addEventListener('input',count);
  const fillPick=()=>{const x=avail.find(a=>a.id===g.value);if(!x)return;if(!shTouched)sh.value=shortProj(x.name);m.value=x.method||m.value;};
  const setMode=k=>{md=k;sh.value='';m.value='';n.value='';shTouched=false;hint.hidden=true;fit();count();el._gate=k==='new';el._sync();el._deny();el.querySelectorAll('[data-mode]').forEach(b=>{const on=b.dataset.mode===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));});
    el.querySelector('.pl-cr-pick').hidden=k!=='pick';el.querySelector('.pl-cr-new').hidden=k!=='new';ok.textContent=k==='pick'?'Add project':'Create in GUS';
    el.querySelector('.pl-cr-foot .note').textContent=k==='pick'?'Links the existing GUS project; nothing new is created.':'Created in GUS immediately when you confirm.';
    if(k==='pick')fillPick();(k==='pick'?g:n).focus();};
  el.querySelectorAll('[data-mode]').forEach(b=>{b.onclick=()=>setMode(b.dataset.mode);});
  const pg=el.querySelector('[data-pg]'),pgm=el.querySelector('[data-pgmsg]'),avn=el.querySelector('[data-avn]');let pgSeq=0;
  const paint=()=>{avail=listing.filter(x=>!inPlan(x));g.innerHTML=avail.length?avail.map(x=>opt(x.id,x.name,false)).join(''):opt('','No projects found for this program',true);if(g._cs)g._cs.sync();avn.textContent=`${avail.length} not yet in this plan`;if(md==='pick')fillPick();};
  pg.onchange=async()=>{const v=pg.value.trim(),seq=++pgSeq;
    if(!v){pgm.textContent='Enter the GUS program name to list its projects.';return;}
    pgm.textContent='Loading projects…';
    try{const r=await call('plan-program-projects',{teamId:H.team.Id,programName:v});if(seq!==pgSeq)return;
      if(!r.program){prog=null;listing=[];paint();pgm.textContent=`No GUS program named “${v}” was found. Check the spelling.`;return;}
      prog=r.program;listing=r.projects;pg.value=r.program.name;try{localStorage.setItem(PGK,r.program.name);}catch(_){}
      paint();pgm.textContent=`${r.projects.length} project${r.projects.length===1?'':'s'} in ${r.program.name}.`;
      if(md==='new'&&avail.length&&!n.value.trim())setMode('pick');
    }catch(err){if(seq===pgSeq)pgm.textContent='Could not load that program: '+(err&&err.message||err);}};
  // A datalist only lists options that match the text already in the box, so a filled-in program hid every other one: clear it on focus (restored if nothing is chosen) to show the full list.
  pg.onfocus=()=>{pg._prev=pg.value;pg.value='';pg.placeholder='Type to search programs, or pick one';};
  pg.onblur=()=>{if(!pg.value.trim()&&pg._prev){pg.value=pg._prev;}};
  el._ready=()=>md==='pick'?!!g.value:!!n.value.trim();el._sync();
  g.onchange=fillPick;sh.oninput=()=>{shTouched=true;};
  n.oninput=()=>{const v=n.value.trim(),hit=known.get(v.toLowerCase()),local=pl.projects.find(x=>x.name.toLowerCase()===v.toLowerCase());
    if(!shTouched)sh.value=(local&&local.short)||(v?shortProj(v):'');
    if(local&&local.method&&!m.value)m.value=local.method;
    hint.hidden=!hit&&!local;hint.textContent=hit||local?'This project already exists in GUS. It will be linked, not duplicated.':'';};
  setMode(md);
}
/** A new workstream defaults to the epic owner as its workstream owner (changeable afterwards). */
function ownerDefault(e){const id=e&&e.owners&&e.owners[0];if(!id)return {engId:'',engName:'',engIds:[],engNames:[]};const nm=(e.ownerNames&&e.ownerNames[0])||memName(id)||'';return {engId:id,engName:nm,engIds:[id],engNames:nm?[nm]:[]};}
function newWorkstreamAt(epicId,afterWid){
  const pl=P.plan;if(!pl.epics.length){window.toast?.('Add an epic first, then add workstreams under it.',true);newEpicAt();return;}
  const prj=new Map(pl.projects.map(p=>[p.id,p])),eng=allMem().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const tags=P.refs.tags||[],tagKey='ri-ws-tag-'+H.team.Id,lastTag=defTag(tags,tagKey);
  const body=
    crSection('Workstream',crField('Epic','workstream is added under this epic',`<select class="hub-inline" data-e>${pl.epics.map((e,i)=>opt(e.id,`${projShort(prj.get(e.projectId)||{name:''})} › ${e.name||'(unnamed epic)'}${e.gusId?'':'  (not in GUS yet)'}`,epicId?e.id===epicId:i===pl.epics.length-1)).join('')}</select>`,'wide')+crField('Workstream name','',`<input class="hub-inline" type="text" data-n maxlength="200" placeholder="e.g. API changes" autocomplete="off">`,'wide'))+
    crSection('Assignment',crField('Engineer','optional',`<select class="hub-inline" data-g><option value="">Unassigned</option>${eng.map(m=>opt(m.id,m.name,m.id===ownerDefault(pl.epics.find(x=>x.id===epicId)||pl.epics[pl.epics.length-1]).engId)).join('')}</select>`)+crField('Planned effort','days',`<input class="hub-inline" type="number" min="0" max="1000" step="0.5" data-d placeholder="0">`))+
    `<section class="pl-cr-s" data-gussec><h3>GUS</h3><div class="pl-cr-g">`+
      `<label class="pl-cr-f wide pl-cr-chk"><input type="checkbox" data-gus checked><span>Also create the workstream in GUS as a parent User Story on the epic</span></label>`+
      (lastTag?`<div hidden>${crField('Product tag','required by GUS · pick one of the team\'s tags',`<select class="hub-inline" data-t><option value="">Select a tag…</option>${tags.map(t=>opt(t.id,t.name,t.id===lastTag)).join('')}</select>`,'wide')}</div>`:crField('Product tag','required by GUS · pick one of the team\'s tags',`<select class="hub-inline" data-t><option value="">Select a tag…</option>${tags.map(t=>opt(t.id,t.name,t.id===lastTag)).join('')}</select>`,'wide'))+
    `</div></section>`+
    `<div data-chips></div>`;
  const el=crDialog('New workstream','Adds a workstream under an epic. For an epic that is already in GUS it is also created there, so engineers can add their work items under it.',body,'Add workstream',async(el,fail,detach)=>{
    const e=pl.epics.find(x=>x.id===el.querySelector('[data-e]').value),name=el.querySelector('[data-n]').value.trim(),gid=el.querySelector('[data-g]').value,days=Number(el.querySelector('[data-d]').value)||0;
    if(!e)throw new Error('Choose the epic.');
    if(!name){el.querySelector('[data-n]').focus();throw new Error('Enter the workstream name.');}
    const m=eng.find(x=>x.id===gid),w={id:uid('w'),name,priority:0,engId:m?m.id:'',engName:m?m.name:'',engIds:m?[m.id]:[],engNames:m?[m.name]:[],days,sprint:'',line:e.line==='BTL'?'BTL':'ABL'};
    let msg=`Added workstream “${name}”.`,warn=false;
    if(useGus()){
      const tagId=el.querySelector('[data-t]').value;
      if(!tagId){tSel.focus();throw new Error('Select a product tag. GUS requires one on every user story.');}
      detach();
      const r=await call('plan-create-workstream',{teamId:H.team.Id,workstream:{epicGusId:e.gusId,name,assigneeId:gid,tagId,days,projectShort:projShort(prj.get(e.projectId)||{name:''})}});
      w.gusId=r.gusId;if(r.created)w.gb=wsVals(w);try{localStorage.setItem(tagKey,tagId);}catch(_){}
      msg=r.created?`Created workstream “${name}” in GUS.`:`Workstream “${name}” already existed in GUS and was linked.`;
      if(r.warnings&&r.warnings.length){warn=true;msg+=' Themes were not fully applied: '+r.warnings[0];}
    }
    const at=afterWid&&e.id===epicId?e.workstreams.findIndex(x=>x.id===afterWid):-1;
    if(at>=0)e.workstreams.splice(at+1,0,w);else e.workstreams.push(w); // + on a row inserts right below it; the order can still be changed with the grip
    setCollapsed('p:'+e.projectId,false);setCollapsed('e:'+e.id,false);closeModal();drawKeep();P.el.querySelector(`[data-w="${w.id}"]`)?.scrollIntoView({block:'nearest'});
    const kept=await persistNow(e,prj.get(e.projectId)||{id:e.projectId,name:''});
    window.toast?.(kept?msg:msg+' It is in GUS, but saving the plan for other users failed: use Retry at the top of the table.',warn||!kept);
  });
  const eSel=el.querySelector('[data-e]'),chk=el.querySelector('[data-gus]'),nm=el.querySelector('[data-n]'),chips=el.querySelector('[data-chips]'),tSel=el.querySelector('[data-t]');
  const epicNow=()=>pl.epics.find(x=>x.id===eSel.value);
  const useGus=()=>!!(epicNow()&&epicNow().gusId&&chk.checked);
  const sync=()=>{const e=epicNow(),inGus=!!(e&&e.gusId);chk.disabled=!inGus;if(!inGus)chk.checked=false;tSel.disabled=!useGus();
    const ok=el.querySelector('[data-ok]'),note=el.querySelector('.pl-cr-foot .note');ok.dataset.label=ok.textContent=useGus()?'Create in GUS':'Add workstream';
    note.textContent=useGus()?'Created in GUS immediately when you confirm.':inGus?'Saved to the plan only.':'This epic is not in GUS yet, so the workstream is saved to the plan only.';
    el._gate=useGus();el._sync();el._deny();
    const pr=e&&prj.get(e.projectId),sh=pr?projShort(pr):'',n=nm.value.trim();
    chips.innerHTML=useGus()?crAuto([['Story type','User Story'],['Subject','WS: '+(n||'…')],['Theme',wsTheme(e&&e.releaseName)],['Parent','Epic']]):'';};
  el._ready=()=>!!eSel.value&&!!nm.value.trim();
  const gSel=el.querySelector('[data-g]');let gTouched=false;gSel.addEventListener('change',()=>{gTouched=true;});
  eSel.onchange=()=>{if(!gTouched){const id=ownerDefault(epicNow()).engId;gSel.value=[...gSel.options].some(o=>o.value===id)?id:'';}sync();};chk.onchange=sync;nm.oninput=sync;
  sync();nm.focus();
}
// Opened from a project row: creates a new epic under that project (with its workstreams) or adds an existing GUS epic of that project.
function newEpicAt(pid){
  const pl=P.plan;if(!pl.projects.length){newProjectAt();return;}
  const pr=pl.projects.find(x=>x.id===pid)||pl.projects[pl.projects.length-1];
  const rel=P.refs.releases,prog=P.refs.program,tags=P.refs.tags||[],tagKey='ri-ws-tag-'+H.team.Id,lastTag=defTag(tags,tagKey);
  const lead=P.members.slice().sort((x,y)=>String(x.name).localeCompare(String(y.name))),eng=P.members.filter(isEng).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const defR=(pl.window&&rel.some(r=>r.id===pl.window.releaseId)?pl.window.releaseId:'')||(defRel().releaseId&&rel.some(r=>r.id===defRel().releaseId)?defRel().releaseId:'');
  const atl=cls=>crField('ATL/BTL','',`<select class="hub-inline" data-l><option value="ABL" selected>ABL / ATL (above the line)</option><option value="BTL">BTL (below the line)</option></select>`,cls);
  const rteField=()=>{const b=(c,t,l)=>`<button type="button" class="pl-rte-b" data-cmd="${c}" title="${l}" aria-label="${l}">${t}</button>`;
    return `<div class="pl-cr-f s12 pl-cr-new"><span>Description <small>saved to the GUS epic Description as formatted here</small></span><div class="pl-rte"><div class="pl-rte-bar" role="toolbar" aria-label="Description formatting">${b('bold','<b>B</b>','Bold')}${b('italic','<i>I</i>','Italic')}${b('underline','<u>U</u>','Underline')}${b('strikeThrough','<s>S</s>','Strikethrough')}<i class="pl-rte-sep"></i>${b('insertUnorderedList','&#8226;&#8801;','Bulleted list')}${b('insertOrderedList','1.&#8801;','Numbered list')}${b('outdent','&#8676;','Decrease indent')}${b('indent','&#8677;','Increase indent')}<i class="pl-rte-sep"></i>${b('link','&#128279;','Insert link')}${b('removeFormat','T<sub>x</sub>','Clear formatting')}</div><div class="pl-rte-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Epic description" data-desc data-ph="Describe the epic: goal, scope and expected outcome…"></div></div></div>`;};
  const wsRow=()=>`<div class="pl-wsr"><input class="hub-inline" type="text" data-wn maxlength="200" placeholder="Workstream name" aria-label="Workstream name" autocomplete="off"><select class="hub-inline" data-we aria-label="Engineer"><option value="">Unassigned</option>${eng.map(m=>opt(m.id,m.name,false)).join('')}</select><input class="hub-inline" type="number" min="0" max="1000" step="0.5" data-wd placeholder="Days" aria-label="Planned days"><button type="button" class="pl-ib" data-wx aria-label="Remove workstream" title="Remove">×</button></div>`;
  const body=
    crSection('Epic',`<div class="pl-cr-seg" role="tablist" aria-label="Epic source"><button type="button" role="tab" data-mode="new">Create new epic</button><button type="button" role="tab" data-mode="pick">Add existing GUS epic</button></div>`+
      `<div class="pl-cr-pinfo s12"><b>Project</b> ${esc(projLabel(pr))}${pr.method?` · V2MOM: ${esc(pr.method)}`:''}${pr.gusId?'':' · new — created with the epic'}</div>`+
      crField('Find a GUS epic of this team','<span data-fnote>W-number, epic Id / GUS link, or name</span>',`<span class="pl-cr-find"><input class="hub-inline" type="search" data-fq placeholder="e.g. W-12345678, a3Q… or part of the epic name" autocomplete="off" aria-label="Find a GUS epic"><button type="button" class="button" data-fgo>Search</button></span>`,'s12 pl-cr-pick')+
      crField('GUS epic','<span data-pcnt>loading…</span>',`<select class="hub-inline" data-xe><option value="">Loading epics from GUS…</option></select>`,'s6 pl-cr-pick')+
      atl('s3 pl-cr-pick').replace('data-l','data-xl')+
      crField('Priority','required',`<select class="hub-inline" data-xp required>${priOpts(0)}</select>`,'s3 pl-cr-pick')+
      `<span class="pl-cr-pinfo s12 pl-cr-pick" data-xi></span>`+
      crField('Epic name',`<span data-cnt>0 / ${EPIC_NAME_MAX}</span>`,`<textarea class="hub-inline" rows="2" data-n placeholder="Epic name" autocomplete="off"></textarea>`,'s12 pl-cr-new')+
      `<p class="pl-cr-fit s12 pl-cr-new" data-efit role="status"></p>`+
      rteField()+
      atl('s3 pl-cr-new')+
      crField('Priority','required · P0 highest',`<select class="hub-inline" data-pri required>${priOpts(0)}</select>`,'s3 pl-cr-new')+
      crField('Development lead','required · epic owner',`<select class="hub-inline" data-o><option value="" selected>Select a team member…</option>${lead.map(m=>opt(m.id,m.name,false)).join('')}</select>`,'s3 pl-cr-new')+
      crField('Quality lead','optional · secondary owner and reviewer',`<select class="hub-inline" data-qa><option value="" selected>None</option>${lead.map(m=>opt(m.id,m.name,false)).join('')}</select>`,'s3 pl-cr-new')+
      crField('Planned release','<span data-rnote></span>',`<select class="hub-inline" data-r>${opt('','— None (set after planning) —',!defR)}${rel.map(r=>opt(r.id,r.name,r.id===defR)).join('')}</select>`,'s3')+
      crField('Theme','required',`<input class="hub-inline" type="text" data-th maxlength="80" list="pl-theme-list" placeholder="e.g. Reliability" autocomplete="off" required><datalist id="pl-theme-list">${[...new Set(pl.epics.map(g=>g.theme).filter(Boolean))].sort().map(t=>`<option value="${esc(t)}">`).join('')}</datalist>`,'s6'))+
    crSection('Workstreams <small>optional · each is created in GUS as a story under the epic</small>',
      `<div class="pl-wsbox s12"><div data-wsrows></div><div class="pl-wsbar"><button type="button" class="button small" data-wadd>Add Workstreams</button>`+
      `<label class="pl-wstag" data-tagbox hidden>Product tag <small>required by GUS</small><select class="hub-inline" data-t><option value="">Select a tag…</option>${tags.map(t=>opt(t.id,t.name,t.id===lastTag)).join('')}</select></label></div></div>`)+
    `<details class="pl-cr-new pl-cr-more"><summary>Set automatically</summary>${crAuto([['Team',H.team.Name],['Program',prog?prog.name:'—'],['Epic owner','= Development lead']])}</details>`;
  let md='new',xeps=[];const made={epic:null,ws:new Map()};
  const flashRow=e=>{const row=P.el.querySelector(`[data-e="${e.id}"]`);if(row){row.scrollIntoView({block:'center'});row.classList.add('pl-flash');setTimeout(()=>row.classList.remove('pl-flash'),2600);}};
  const el=crDialog('Add epic','Create a new epic in GUS, or add an epic that already exists in GUS, under this project. Workstreams are optional.',body,'Create in GUS',async(el,fail,detach)=>{
    const rows=[...el.querySelectorAll('.pl-wsr')].map(r=>({r,name:r.querySelector('[data-wn]').value.trim(),engId:r.querySelector('[data-we]').value,days:Number(r.querySelector('[data-wd]').value)||0})).filter(x=>x.name),tagId=el.querySelector('[data-t]').value;
    if(rows.length&&!tagId){el.querySelector('[data-t]').focus();throw new Error('Select a product tag for the workstreams. GUS requires one on every story.');}
    let e=made.epic,msg='',moved=null;
    if(!e){
      if(md==='pick'){
        const x=xeps.find(g=>g.id===el.querySelector('[data-xe]').value);if(!x)throw new Error('Pick a GUS epic, or switch to “Create new epic”.');
        if(pl.epics.some(g=>g.gusId===x.id))throw new Error('That epic is already in the table.');
        const th0=el.querySelector('[data-th]').value.trim();if(!th0){el.querySelector('[data-th]').focus();throw new Error('Enter the theme. It is required for every epic.');}
        const line=el.querySelector('[data-xl]').value;e=newEpic(pr.id);e.name=x.name;e.gusId=x.id;e.imported=true;e.foreign=!!(x.teamId&&String(x.teamId).slice(0,15)!==String(H.team.Id).slice(0,15));e.releaseId=x.releaseId;e.releaseName=x.releaseName;e.line=line;
        // An epic of this team brought into another planned release (e.g. 266 -> 268) is moved there in GUS too, with its Scheduled Build.
        const tr=el.querySelector('[data-r]').value;
        if(tr&&!e.foreign&&tr!==x.releaseId){const a=await call('plan-adopt-epic',{teamId:H.team.Id,epic:{epicId:x.id,releaseId:tr}});e.releaseId=a.releaseId;e.releaseName=a.releaseName;moved=a;}e.priority=x.priority!=null?x.priority:Number(el.querySelector('[data-xp]').value)||0;
        e.owners=x.leadId?[x.leadId]:[];e.ownerNames=x.leadId?[x.leadName]:[];e.roles=x.roles||{};e.theme=th0;
        // GUS keeps the epic's planned points; carry them as one workstream so the epic total (sum of workstreams) still matches and is never overwritten.
        // Stories already on the epic in GUS come in as workstreams (linked by storyId; dashboard edits are written back, r115.12); without any, the epic's planned points are carried as one placeholder.
        let stories=[];try{stories=((await call('plan-epic-stories',{teamId:H.team.Id,epicId:x.id})).stories)||[];}catch(_){}
        if(stories.length)e.workstreams=stories.map(g=>{const m=P.members.find(u=>String(u.id).slice(0,15)===String(g.assigneeId).slice(0,15));return wsBase({id:uid('w'),name:g.name,priority:e.priority,engId:m?m.id:'',engName:m?m.name:g.assigneeName,engIds:m?[m.id]:[],engNames:m?[m.name]:(g.assigneeName?[g.assigneeName]:[]),days:g.days,sprint:'',line,storyId:g.id,storyNo:g.no,...(g.ws===false?{wi:true}:{})});});
        else e.workstreams=x.points>0?[{id:uid('w'),name:'Planned in GUS',priority:0,engId:'',engName:'',engIds:[],engNames:[],days:x.points,sprint:'',line}].map(w=>(w.priority=e.priority,w)):[];
        msg=`Added GUS epic “${x.name}” to the table${moved?`, moved to ${moved.releaseName}${moved.build?` (build ${moved.build})`:''} in GUS`:''}. ${stories.length?(n=>{const ws=stories.filter(g=>g.ws!==false).length,wi=stories.length-ws;return `Brought in ${[ws?`${ws} workstream${ws===1?'':'s'} (“WS:” stories)`:'',wi?`${wi} work item${wi===1?'':'s'}`:''].filter(Boolean).join(' and ')} already on the epic.`;})():'It has no stories in GUS yet: add workstreams here.'}`;
      }else{
        const name=el.querySelector('[data-n].hub-inline').value.trim(),releaseId=el.querySelector('[data-r]').value,line=el.querySelector('[data-l]').value,leadId=el.querySelector('[data-o]').value,qaId=el.querySelector('[data-qa]').value,pri=el.querySelector('[data-pri]').value,leadName=(P.members.find(m=>m.id===leadId)||{}).name||'';
        if(!name){el.querySelector('[data-n]').focus();throw new Error('Enter the epic name.');}
        if(name.length>EPIC_NAME_MAX){el.querySelector('[data-n]').focus();throw new Error(`Epic name is ${name.length} characters; GUS allows at most ${EPIC_NAME_MAX}. Shorten it by ${name.length-EPIC_NAME_MAX}.`);}
        if(!leadId){el.querySelector('[data-o]').focus();throw new Error('Select the development lead.');}
        const th1=el.querySelector('[data-th]').value.trim();if(!th1){el.querySelector('[data-th]').focus();throw new Error('Enter the theme. It is required for every epic.');}
        if(pri===''||!Number.isFinite(Number(pri))){el.querySelector('[data-pri]').focus();throw new Error('Select the epic priority.');}
        detach();
        const r=await call('plan-create-epic',{teamId:H.team.Id,epic:{name,releaseId:line==='BTL'?'':releaseId,leadId,roles:qaId?{qa:qaId}:{},priority:Number(pri),description:cleanRich(el.querySelector('[data-desc]').innerHTML),project:{gusId:pr.gusId,name:pr.name,method:pr.method}}});
        pr.gusId=r.projectGusId||pr.gusId;
        const rr=rel.find(x=>x.id===releaseId);e=newEpic(pr.id);e.name=name;e.gusId=r.gusId;e.releaseId=rr?rr.id:'';e.releaseName=rr?rr.name:'';e.owners=[leadId];e.ownerNames=[leadName];e.roles=qaId?{qa:{id:qaId,name:(P.members.find(m=>m.id===qaId)||{}).name||''}}:{};e.line=line;e.priority=Number(pri);e.theme=th1;e.description=r.description||'';
        if(rows.length)e.workstreams=[];else e.workstreams.forEach(w=>{w.line=line;w.priority=e.priority;});
        msg=r.created?`Created epic “${name}” in GUS.`:`Epic “${name}” already existed in GUS and was linked.`;
      }
      if(!P.gsnap)snapGus();
      pl.epics.push(e);made.epic=e;P.gsnap.set(e.gusId,JSON.stringify(gusSnap(e)));
      if(filtersOn(P.view)){Object.assign(P.view,{q:'',tok:[],flag:'',release:[],line:[],eng:[],theme:[],col:{}});saveFilters();drawTools();}
      setCollapsed('p:'+pr.id,false);setCollapsed('e:'+e.id,false);drawKeep();queueSave();flashRow(e);
    }
    // Workstreams: each becomes a parent story in GUS. A retry only creates the ones still missing.
    if(rows.length)detach();
    for(const x of rows){
      if(made.ws.has(x.r))continue;
      let r;
      try{r=await call('plan-create-workstream',{teamId:H.team.Id,workstream:{epicGusId:e.gusId,name:x.name,assigneeId:x.engId,tagId,days:x.days,projectShort:projShort(pr)}});}
      catch(err){throw new Error(`The epic is in the table, but workstream “${x.name}” was not created in GUS: ${String(err&&err.message||err)} Fix it and press the button again; workstreams already created are kept.`);}
      const m=eng.find(g=>g.id===x.engId),w={id:uid('w'),gusId:r.gusId,name:x.name,priority:e.priority==null?0:e.priority,engId:m?m.id:'',engName:m?m.name:'',engIds:m?[m.id]:[],engNames:m?[m.name]:[],days:x.days,sprint:'',line:e.line};
      e.workstreams.push(w);if(r.created)w.gb=wsVals(w);made.ws.set(x.r,w);if(r.warnings&&r.warnings.length)window.toast?.('Themes were not fully applied: '+r.warnings[0],true);
      try{localStorage.setItem(tagKey,tagId);}catch(_){}
    }
    closeModal();drawKeep();flashRow(e);
    const kept=await persistNow(e,pr);
    window.toast?.(kept?(msg||`Added workstreams to “${e.name}”.`):`${msg||`Added workstreams to “${e.name}”.`} It is in GUS, but saving the plan for other users failed: use Retry at the top of the table.`,!kept);
  });
  el.querySelector('.nd-modal').classList.add('pl-cr-epic');
  const nm=el.querySelector('textarea[data-n]'),cnt=el.querySelector('[data-cnt]'),errEl=el.querySelector('.pl-cr-err');
  el._ready=()=>{const v=q=>{const x=el.querySelector(q);return x?String(x.value||'').trim():'';};
    if(!v('[data-th]'))return false;
    if(md==='pick')return !!v('[data-xe]');
    const L=v('textarea[data-n]').length;return L>0&&L<=EPIC_NAME_MAX&&!!v('[data-o]')&&v('[data-pri]')!=='';};
  fitSuggest(nm,EPIC_NAME_MAX,el.querySelector('[data-efit]'),'Epic name');
  nm.oninput=()=>{const L=nm.value.trim().length,over=L>EPIC_NAME_MAX;cnt.textContent=`${L} / ${EPIC_NAME_MAX}`;cnt.classList.toggle('over',over);nm.classList.toggle('bad',over);errEl.textContent=over?`Epic name is ${L} characters; GUS allows at most ${EPIC_NAME_MAX}. Shorten it by ${L-EPIC_NAME_MAX}.`:'';errEl.hidden=!over;};
  const xSel=el.querySelector('[data-xe]'),xInfo=el.querySelector('[data-xi]'),pc=el.querySelector('[data-pcnt]'),okb=el.querySelector('[data-ok]'),note=el.querySelector('.pl-cr-foot .note'),wsr=el.querySelector('[data-wsrows]'),tagBox=el.querySelector('[data-tagbox]'),wsSec=wsr.closest('.pl-cr-s');
  const dis=document.createElement('p');dis.className='pl-cr-disc';dis.setAttribute('role','note');dis.hidden=true;
  dis.innerHTML='<b>User stories come in as workstreams.</b> Stories already filed on the epic in GUS are brought in as read-only workstreams (name, owner, days). They are never renamed or changed in GUS from here. Add more below, or later with + on the epic.';
  xInfo.after(dis);
  const filled=()=>[...wsr.querySelectorAll('[data-wn]')].filter(i=>i.value.trim()).length;
  const sync=()=>{dis.hidden=md!=='pick';const f=filled();tagBox.hidden=!f||!!lastTag;el._gate=md==='new'||f>0;el._sync();el._deny();
    okb.dataset.label=okb.textContent=md==='pick'?(f?'Add epic & create workstreams':'Add epic'):'Create in GUS';
    note.textContent=md==='pick'?(f?'Adds the epic to this table and creates the workstreams in GUS.':'Adds the existing GUS epic to this table; nothing new is created.'):(f?`Creates the epic and ${f} workstream${f>1?'s':''} in GUS.`:'Created in GUS immediately when you confirm.');};
  const showX=()=>{const x=xeps.find(g=>g.id===xSel.value);xInfo.textContent=x?[x.teamId&&String(x.teamId).slice(0,15)!==String(H.team.Id).slice(0,15)&&`Epic of team ${x.teamName||'another team'}: only its project is changed; nothing else on it is edited`,x.projectId&&x.projectId!==pr.gusId&&`Currently in project “${x.projectName||x.projectId}” — will be tagged to this project when saved to GUS`,x.leadName&&'Lead: '+x.leadName,x.releaseName&&'Release: '+x.releaseName,x.points&&x.points+' days planned'].filter(Boolean).join('  ·  '):'';xInfo.title=xInfo.textContent;const fo=!!(x&&x.teamId&&String(x.teamId).slice(0,15)!==String(H.team.Id).slice(0,15));wsSec.hidden=md==='pick'&&fo;if(wsSec.hidden){wsr.querySelectorAll('input').forEach(i=>{i.value='';});sync();}};
  xSel.onchange=showX;
  // Search all of GUS (not just this project): by the W-number of a work item in the epic, an epic Id/link, or epic name. Results are added to the list and can be tagged to this project.
  const fq=el.querySelector('[data-fq]'),fnote=el.querySelector('[data-fnote]');let fseq=0;
  const xlabel=g=>g.name+(g.projectId===pr.gusId&&pr.gusId?'':` — ${g.projectName||'no project'}${g.teamName?' · '+g.teamName:''}`);
  const fill=(keep)=>{const inPlan=new Set(pl.epics.map(e=>e.gusId).filter(Boolean)),L=xeps.filter(g=>!inPlan.has(g.id));
    xSel.innerHTML=`<option value="">${L.length?'Select an epic…':'No epics found'}</option>`+L.map(g=>opt(g.id,xlabel(g),g.id===keep)).join('');showX();};
  const runFind=async()=>{const q=fq.value.trim(),my=++fseq;if(q.length<3){fnote.textContent='Type at least 3 characters.';return;}
    fnote.textContent='Searching GUS…';try{const r=await call('plan-find-epics',{teamId:H.team.Id,query:q});if(my!==fseq)return;
      const have=new Set(xeps.map(g=>g.id));(r.epics||[]).forEach(g=>{if(!have.has(g.id))xeps.push(g);});
      const inPlan=new Set(pl.epics.map(e=>e.gusId).filter(Boolean)),hits=(r.epics||[]).filter(g=>!inPlan.has(g.id));
      fnote.textContent=hits.length?`${hits.length} found${r.note?' · '+r.note:''}`:((r.epics||[]).length?'Already in the table':(r.note||'No epics found'));
      fill(hits[0]&&hits[0].id);if(hits.length===1)xSel.value=hits[0].id;showX();}
    catch(e){if(my===fseq)fnote.textContent=String(e&&e.message||e).slice(0,90);}};
  el.querySelector('[data-fgo]').onclick=runFind;fq.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();ev.stopPropagation();if(!ev.isComposing)runFind();}});
  const setMode=k=>{md=k;showX();
    el.querySelectorAll('[data-mode]').forEach(b=>{const on=b.dataset.mode===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));});
    el.querySelectorAll('.pl-cr-new').forEach(n=>{n.hidden=k!=='new';});el.querySelectorAll('.pl-cr-pick').forEach(n=>{n.hidden=k!=='pick';});
    sync();(k==='pick'?xSel:el.querySelector('[data-n].hub-inline')).focus();};
  el.querySelectorAll('[data-mode]').forEach(b=>{b.onclick=()=>setMode(b.dataset.mode);});
  const wadd=el.querySelector('[data-wadd]'),wlabel=()=>{wadd.textContent=wsr.children.length?'+ Add workstream':'Add Workstreams';};
  wadd.onclick=()=>{if(wsr.children.length>=10)return;wsr.insertAdjacentHTML('beforeend',wsRow());wlabel();wsr.lastElementChild.querySelector('input').focus();sync();};
  wsr.addEventListener('input',sync);
  wsr.addEventListener('click',ev=>{const x=ev.target.closest('[data-wx]');if(!x)return;x.closest('.pl-wsr').remove();wlabel();sync();});
  // Description: contenteditable rich text; sanitised to formatting tags only, on paste and on submit.
  const ed=el.querySelector('[data-desc]');let rng=null;
  if(ed){
    const bar=ed.previousElementSibling;
    bar.addEventListener('mousedown',ev=>{if(ev.target.closest('[data-cmd]'))ev.preventDefault();});
    bar.addEventListener('click',ev=>{const b=ev.target.closest('[data-cmd]');if(!b)return;ed.focus();
      if(b.dataset.cmd==='link'){const s=getSelection();if(s.rangeCount)rng=s.getRangeAt(0).cloneRange();const u=(window.prompt('Link URL (https://…)','https://')||'').trim();if(!/^(https?:\/\/|mailto:)/i.test(u))return;ed.focus();const s2=getSelection();if(rng){s2.removeAllRanges();s2.addRange(rng);}
        if(s2.isCollapsed)document.execCommand('insertHTML',false,`<a href="${esc(u)}">${esc(u)}</a>`);else document.execCommand('createLink',false,u);return;}
      document.execCommand(b.dataset.cmd,false,null);});
    ed.addEventListener('paste',ev=>{const cd=ev.clipboardData;if(!cd)return;ev.preventDefault();const h=cd.getData('text/html');document.execCommand('insertHTML',false,h?cleanRich(h):esc(cd.getData('text/plain')).replace(/\n/g,'<br>'));});
    ed.addEventListener('keydown',ev=>{if((ev.metaKey||ev.ctrlKey)&&!ev.altKey){const k={b:'bold',i:'italic',u:'underline'}[ev.key.toLowerCase()];if(k){ev.preventDefault();document.execCommand(k,false,null);}}});
  }
  gusEpicsAll().then(r=>{const inPlan=new Set(pl.epics.map(e=>e.gusId).filter(Boolean)),own=(r.epics||[]).filter(g=>!inPlan.has(g.id)&&pr.gusId&&g.projectId===pr.gusId),found=xeps.filter(g=>!own.some(o=>o.id===g.id));xeps=own.concat(found);const had=xSel.value;
    xSel.innerHTML=xeps.length?`<option value="">Select an epic…</option>`+xeps.map(g=>opt(g.id,g.name,false)).join(''):opt('',pr.gusId?'No other epics of this project — use Find above for any GUS epic':'Use Find above to add any GUS epic',true);
    if(found.length)fill(had);
    pc.textContent=`${xeps.length-found.length} of this project not yet in the table`;},e=>{xSel.innerHTML=opt('','Could not load GUS epics',true);pc.textContent=String(e&&e.message||e).slice(0,60);});
  setMode('new');
}
// ── Export template / import (xlsx) ────────────────────────────────────────
// Engineers for planning/allocation: non-leaders plus leaders the backend flags (Ram/Jayant on MQ & MAPS, Jayant on VegaCache).
/** Everyone on the team's GUS roster (leaders and people hidden from capacity too), sorted by name: used where a workstream owner is picked. */
const allMem=()=>P.members.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));
const isEng=m=>!(P.plan&&(P.plan.hiddenEng||[]).includes(m.id))&&(H.leaderRank(m.name)<0||m.alloc||m.extra);
/** Engineers added from other CFS teams live in the plan (extraEng); mirror them into P.members so every picker and the capacity model see them. */
const syncExtraEng=()=>{if(!P.plan||!P.members)return;P.members=P.members.filter(m=>!m.extra);const have=new Map(P.members.map(m=>[m.id,m]));(P.plan.extraEng||[]).forEach(x=>{const m=have.get(x.id);if(m)m.alloc=true;else P.members.push({id:x.id,name:x.name,role:'Engineer',extra:true,alloc:true});});};
const IO_COLS=['Method Name (V2MOM Field in Project)','Measure Name (project in GUS)','Project (short form)','Epic Name','Workstream','Epic Owner','Workstream Owner(s)','WS Est (days)','ATL/BTL','Priority','Sprint','Planned Release'];
const IO_ROWS=300;
const projShort=p=>{const s=String(p.short||'').trim(),n=String(p.name||'');if(!s||/^\[/.test(s)||(n.length>30&&n.slice(0,30).trim()===s))return shortProj(n||s);return s;}; // a short that is just the cut-off name (or keeps the "[HRP]" tag) is re-derived: "[HRP] M1.1.1 HRP meets…" → "HRP M1.1.1"
const EPIC_NAME_MAX=80; // ADM_Epic__c.Name length in GUS
const PROJECT_NAME_MAX=80; // PPM_Project__c.Name length in GUS
const projLabel=p=>{const sh=projShort(p),n=p.name||'',code=sh.replace(/^[A-Za-z]{2,6}\s+(?=[A-Za-z]?\d)/,'');return !n||n===sh?sh:(n.toLowerCase().startsWith(sh.toLowerCase())||n.toLowerCase().startsWith(code.toLowerCase()))?n:sh+' — '+n;};
function ioLists(){
  const pl=P.plan,eng=P.members.filter(isEng).map(m=>m.name).sort();
  return {methods:[...new Set(pl.projects.map(p=>(p.method||'').trim()).filter(Boolean))].sort(),projects:pl.projects.map(projShort),releases:P.refs.releases.map(r=>r.name),eng,line:['ABL','BTL'],pri:[0,1,2,3,4,5].map(n=>'P'+n),status:STAT};
}
function exportTemplate(){
  const pl=P.plan,L=ioLists(),prj=new Map(pl.projects.map(p=>[p.id,p]));
  const rows=[IO_COLS.slice()];
  for(const e of pl.epics){
    const p=prj.get(e.projectId)||{},names=(e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean);
    const ws=e.workstreams.length?e.workstreams:[null];
    ws.forEach((w,j)=>{const f=j===0,wn=w?(w.engNames&&w.engNames.length?w.engNames:wsEngs(w).map(memName)).filter(Boolean):[];
      rows.push([f?(p.method||''):'',f?(p.name||''):'',projShort(p),e.name||'',w?w.name:'',f?names.join(', '):'',wn.join(', '),w&&w.days?w.days:'',w?wl(e,w):(f?e.line:''),f?'P'+(e.priority==null?0:e.priority):'',w?w.sprint:'',f?(e.releaseName||(P.refs.releases.find(r=>r.id===e.releaseId)||{}).name||''):'']);});
  }
  const lcols=[['V2MOM Methods',L.methods],['Projects',L.projects],['Planned releases',L.releases],['Engineers',L.eng],['ATL/BTL',L.line],['Priority',L.pri]];
  const lrows=[lcols.map(c=>c[0])],lh=Math.max(...lcols.map(c=>c[1].length));
  for(let i=0;i<lh;i++)lrows.push(lcols.map(c=>c[1][i]==null?'':c[1][i]));
  const rng=(c,n)=>`Lists!$${c}$2:$${c}$${Math.max(2,n+1)}`,last=Math.max(rows.length+IO_ROWS,IO_ROWS);
  const V=(col,c,n,o)=>Object.assign({sqref:`${col}2:${col}${last}`,formula:rng(c,n)},o);
  const help=[['Release Planning template'],[''],['One row per workstream. Rows with the same Project + Epic Name belong to the same epic.'],['Epic-level columns (Epic Owner, ATL/BTL, Priority, Planned Release) are read from the first row that has a value for that epic. Method Name and Measure Name are read once per project.'],[''],
    ['Column','Expected value'],
    [IO_COLS[0],'The V2MOM method this project supports. Pick from the V2MOM Methods list or type a new one. Saved on the project (V2MOM Method field in GUS). Fill it once per project.'],[IO_COLS[1],'Full measure / project name as in GUS. Required only for a new project.'],[IO_COLS[2],'Short form such as HRP M1.1.3. Pick from the Lists sheet, or type a new one (then also fill Measure Name).'],[IO_COLS[3],'Required.'],[IO_COLS[4],'Workstream / feature name. Leave empty for an epic without workstreams.'],
    [IO_COLS[5],'Engineer names exactly as on the Engineers list; separate several with commas.'],[IO_COLS[6],'Same as Epic Owner.'],[IO_COLS[7],'Days, a number of 0 or more. The epic effort is calculated by the dashboard as the sum of its ATL (ABL) workstreams and saved to GUS as the epic Planned Effort; there is no epic effort column.'],
    [IO_COLS[8],'ABL (above the line, also accepted as ATL) or BTL. A BTL epic makes all its workstreams BTL. Only ABL work counts toward capacity and is saved to GUS.'],[IO_COLS[9],'P0 to P5 (a plain number also works).'],[IO_COLS[10],'Free text, e.g. a sprint name.'],[IO_COLS[11],'Optional: a planned release name from the Releases list. Blank keeps the current release (new epics get the default).'],
    [''],['Blank cells never overwrite what the plan already has for an existing epic or project. Older templates (with Epic Status, Theme, WS Status, Doc link, HRP/CFS V2MOM columns) can still be imported.'],
    [''],['Importing merges into the plan: an epic that already exists (same project and name) has its fields updated and its workstreams replaced by the rows in the file; epics that are not in the file are left alone.']];
  const bytes=PlanIO.write({sheets:[
    {name:'Plan',header:true,freeze:true,wrap:[0,1],rows,widths:[44,34,16,34,30,28,28,12,10,10,16,16],validations:[
      V('A','A',L.methods.length,{title:'V2MOM method',prompt:'Pick a V2MOM method, or type a new one. Saved on the project.',error:'Not in the V2MOM Methods list; it will be saved as typed.',warn:true}),
      V('C','B',L.projects.length,{title:'Project',prompt:'Pick a project short form, or type a new one.',error:'Not an existing project. A new project will be created if you also fill Measure Name.',warn:true}),
      V('F','D',L.eng.length,{title:'Owners',prompt:'Engineer name; separate several with commas.',error:'Use engineer names from the Engineers list (comma-separated for several).',warn:true}),
      V('G','D',L.eng.length,{title:'Owners',prompt:'Engineer name; separate several with commas.',error:'Use engineer names from the Engineers list (comma-separated for several).',warn:true}),
      V('I','E',2,{error:'Use ABL or BTL.'}),V('J','F',6,{error:'Use P0 to P5.'}),V('L','C',L.releases.length,{warn:true,error:'Not a known release name.'})]},
    {name:'Lists',header:true,rows:lrows,widths:[50,28,24,28,10,10]},
    {name:'Instructions',header:true,rows:help,widths:[40,110],wrap:[1]}]});
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  a.href=url;a.download=`release-plan-${(H.team.short||H.team.Name||'team').replace(/[^\w.-]+/g,'-')}-${new Date().toISOString().slice(0,10)}.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
// Parse + validate the rows of the Plan sheet. Returns {issues, epics, stats}; nothing is changed until applyImport.
function checkImport(sheet){
  const pl=P.plan,issues=[],add=(sev,row,msg)=>issues.push({sev,row,msg});
  const norm=x=>String(x==null?'':x).replace(/\s+/g,' ').trim().toLowerCase();
  const strip=x=>norm(x).replace(/\s*\(.*?\)\s*/g,' ').replace(/\s+/g,' ').trim();
  const ALIAS={proj:['project short form','project','short form'],pname:['measure name','measure','project name'],epic:['epic name','epic'],ws:['workstream','workstream name','feature'],eo:['epic owner','epic owners'],wo:['workstream owner','workstream owners','ws owner','ws owners'],days:['ws est','ws days','days','ws effort'],line:['atl/btl','abl/btl','atl btl','line'],sprint:['sprint'],pri:['priority'],stat:['epic status','status'],rel:['planned release','release'],theme:['theme'],wst:['ws status','workstream status'],doc:['doc link','doc'],hrp:['hrp v2mom method'],v2m:['cfs v2mom'],method:['method name','v2mom method','v2mom field in project','method']};
  // The header row is the first row (within the top 15) that has an Epic Name column; rows above it (titles, notes) are ignored.
  let hr=0;for(let i=0;i<Math.min(sheet.length,15);i++){if((sheet[i]||[]).some(c=>ALIAS.epic.includes(strip(c)))){hr=i;break;}}
  const head=(sheet[hr]||[]).map(strip);
  const ci={};for(const k of Object.keys(ALIAS))ci[k]=head.findIndex(h=>ALIAS[k].includes(h));
  if(ci.epic<0||ci.proj<0&&ci.pname<0){add('error',hr+1,'Header row not recognised. Use “Export template” and keep its column headers (Project, Epic Name, … ).');return {issues,epics:[],stats:{}};}
  const get=(r,k)=>ci[k]<0?'':String(r[ci[k]]==null?'':r[ci[k]]).trim();
  const projBy=new Map(),projects=[...pl.projects];
  const findProj=(sh,nm)=>projects.find(p=>(sh&&norm(projShort(p))===norm(sh))||(nm&&norm(p.name)===norm(nm)))||null;
  const members=P.members.filter(isEng),byName=new Map(members.map(m=>[norm(m.name),m]));
  const names=(txt,row,what)=>{const ids=[],nm=[];for(const part of String(txt||'').split(/[,;\n]/).map(x=>x.trim()).filter(Boolean)){let m=byName.get(norm(part));if(!m){const q=norm(part),hits=members.filter(x=>norm(x.name).startsWith(q));if(q&&hits.length===1){m=hits[0];add('warn',row,`${what}: “${part}” was matched to ${m.name}.`);}}if(m){if(!ids.includes(m.id)){ids.push(m.id);nm.push(m.name);}}else add('error',row,`${what}: “${part}” is not an engineer on this team${(()=>{const q=norm(part).split(' ')[0]||'~',h=members.filter(x=>norm(x.name).includes(q));return h.length&&h.length<4?' (did you mean '+h.map(x=>x.name).join(' / ')+'?)':'';})()}.`);}return {ids,nm};};
  const groups=new Map(),newProj=new Map(),methods=new Map();
  let last=null,carried=0;
  for(let i=hr+1;i<sheet.length;i++){
    const r=sheet[i]||[],row=i+1;if(!r.some(c=>String(c==null?'':c).trim()))continue;
    let sh=get(r,'proj'),pn=get(r,'pname'),en=get(r,'epic');
    // Merged cells / blank repeats: a blank Epic Name or Project continues the epic above, so its workstream rows stay grouped.
    if(!en){
      const hasWs=get(r,'ws')||get(r,'days')||get(r,'wo')||get(r,'sprint');
      if(last&&hasWs&&((!sh&&!pn)||(sh&&sh===last.sh)||(pn&&pn===last.pn))){en=last.en;sh=last.sh;pn=last.pn;carried++;}
      else{add('error',row,last&&hasWs?'Epic Name is blank and the Project differs from the epic above; fill the Epic Name.':'Epic Name is required.');continue;}
    }else if(!sh&&!pn){
      if(last){sh=last.sh;pn=last.pn;carried++;}else{add('error',row,'Project is required (short form or measure name).');continue;}
    }
    last={sh,pn,en};
    let pr=findProj(sh,pn),pkey;
    if(pr)pkey=pr.id;else{
      const gh=P.refs.projects.find(x=>norm(x.name)===norm(pn));
      pkey='new:'+norm(sh||pn);
      if(!newProj.has(pkey)){
        if(!pn&&!gh){add('error',row,`New project “${sh}” needs a Measure name (project in GUS).`);}
        else{newProj.set(pkey,{id:uid('p'),name:pn||(gh&&gh.name)||sh,short:sh||shortProj(pn),theme:'',gusId:gh?gh.id:'',programId:gh&&gh.programId,programName:gh&&gh.programName});add('warn',row,`New project “${sh||pn}” will be created${gh?' (linked to the GUS project of the same name)':''}.`);}
      }
      if(!newProj.has(pkey))continue;
      pr=newProj.get(pkey);
    }
    const mv=get(r,'method');if(mv&&!methods.has(pr.id))methods.set(pr.id,mv.slice(0,1000));
    const key=pkey+'|'+norm(en);let g=groups.get(key);
    if(!g){g={pr,name:en,row,line:'',pri:null,status:'',rel:null,eo:null,ws:[]};groups.set(key,g);}
    const take=(f,v)=>{if(v===''||v==null)return;if(g[f]===''||g[f]==null)g[f]=v;else if(String(g[f])!==String(v))add('warn',row,`Epic “${en}”: ${f==='eo'?'Epic Owner':f==='rel'?'Planned Release':f==='pri'?'Priority':f==='line'?'ATL/BTL':'Status'} differs between rows; the first value (${f==='eo'?g.eo.nm.join(', '):f==='rel'?g.rel.name:f==='pri'?'P'+g.pri:g[f]}) is used.`);};
    const ln=get(r,'line').toUpperCase();let rowLine='';if(ln){if(ln==='ABL'||ln==='ATL')rowLine='ABL';else if(ln==='BTL')rowLine='BTL';else add('error',row,`ATL/BTL: “${get(r,'line')}” is not valid (use ABL or BTL).`);if(rowLine&&!g.line)g.line=rowLine;}
    let rowPri=null;const pv=get(r,'pri');if(pv){const m=/^p?\s*(\d{1,4})$/i.exec(pv);if(m){rowPri=Number(m[1]);g.pri=g.pri==null?rowPri:Math.min(g.pri,rowPri);}else add('error',row,`Priority: “${pv}” is not valid (use P0 to P5).`);}
    const eo=get(r,'eo');if(eo){const o=names(eo,row,'Epic Owner(s)');if(o.ids.length){if(!g.eo)g.eo={ids:[],nm:[]};o.ids.forEach((id,k)=>{if(!g.eo.ids.includes(id)){g.eo.ids.push(id);g.eo.nm.push(o.nm[k]);}});}}
    const sv=get(r,'stat');if(sv){const hit=STAT.find(x=>norm(x)===norm(sv));if(hit){if(!g.status)g.status=hit;}else add('error',row,`Epic Status: “${sv}” is not valid (use ${STAT.join(', ')}).`);}
    const rv=get(r,'rel');if(rv&&!g.rel){const hit=P.refs.releases.find(x=>norm(x.name)===norm(rv));if(hit)g.rel=hit;else add('warn',row,`Planned Release: “${rv}” is not a known release; it is ignored.`);}
    const dv=get(r,'doc');if(dv&&!g.doc){if(/^https?:\/\//i.test(dv))g.doc=dv;else add('warn',row,`Doc link: “${dv}” must start with http:// or https://; it is ignored.`);}
    [['theme','theme'],['hrp','hrp'],['v2m','v2mom']].forEach(([k,f])=>{const v=get(r,k);if(v&&!g[f])g[f]=v.slice(0,80);});
    let wsv='';const wv=get(r,'wst');if(wv){const hit=STAT.find(x=>norm(x)===norm(wv));if(hit)wsv=hit;else add('error',row,`WS Status: “${wv}” is not valid (use ${STAT.join(', ')}).`);}
    const wn=get(r,'ws'),wd=get(r,'days'),wo=get(r,'wo'),sp=get(r,'sprint');
    if(wn||wd||wo||sp){
      let d=0;if(wd!==''){d=Number(String(wd).replace(',','.').replace(/\s*d(ays?)?$/i,''));if(!isFinite(d)||d<0||d>5000){add('error',row,`WS Est: “${wd}” must be a number of days between 0 and 5000.`);d=0;}}
      if(!wn)add('warn',row,'Row has effort or owners but no Workstream name; it is imported as an unnamed workstream.');
      if(g.ws.some(x=>wn&&norm(x.name)===norm(wn)))add('warn',row,`Workstream “${wn}” appears twice in epic “${en}”.`);
      const o=names(wo,row,'Workstream Owner(s)');
      g.ws.push({name:wn,days:d,pri:rowPri,line:rowLine,sprint:sp,status:wsv,ids:o.ids,nm:o.nm});
    }
  }
  const epics=[...groups.values()];
  for(const g of epics){
    if(!g.line)add('warn',g.row,`Epic “${g.name}” has no ATL/BTL value; ${pl.epics.some(e=>e.projectId===g.pr.id&&norm(e.name)===norm(g.name))?'its current value is kept':'it is imported as BTL'}.`);}
  if(!epics.length&&!issues.some(x=>x.sev==='error'))add('error',1,'No epic rows found in the file.');
  if(pl.epics.length+epics.filter(g=>!pl.epics.some(e=>e.projectId===g.pr.id&&norm(e.name)===norm(g.name))).length>300)add('error',1,'The plan would exceed 300 epics.');
  const isNew=g=>!pl.epics.some(e=>e.projectId===g.pr.id&&norm(e.name)===norm(g.name));
  return {issues,epics,newProj,methods,stats:{epics:epics.length,created:epics.filter(isNew).length,updated:epics.filter(g=>!isNew(g)).length,ws:epics.reduce((a,g)=>a+g.ws.length,0),projects:newProj.size,carried,removed:pl.epics.filter(e=>!epics.some(g=>g.pr.id===e.projectId&&norm(g.name)===norm(e.name))).length,removedGus:pl.epics.filter(e=>e.gusId&&!epics.some(g=>g.pr.id===e.projectId&&norm(g.name)===norm(e.name))).length}};
}
function applyImport(res){
  // Clean import: the file is the source of truth. Epics not in the file are removed from the plan (epics already saved in GUS stay in GUS);
  // epics that match by project + name keep their GUS link, release and status; order follows the file.
  const pl=P.plan,norm=x=>String(x==null?'':x).replace(/\s+/g,' ').trim().toLowerCase(),prev=pl.epics.slice(),out=[];
  for(const p of res.newProj.values())pl.projects.push(p);
  for(const [id,m] of res.methods||[]){const p=pl.projects.find(x=>x.id===id);if(p)p.method=m;}
  for(const g of res.epics){
    let e=prev.find(x=>x.projectId===g.pr.id&&norm(x.name)===norm(g.name)&&!out.includes(x));
    if(!e){e=newEpic(g.pr.id);e.name=g.name;e.workstreams=[];}
    if(g.pri!=null)e.priority=g.pri;
    if(g.status)e.status=g.status;if(g.rel){e.releaseId=g.rel.id;e.releaseName=g.rel.name;}if(g.theme)e.theme=g.theme;if(g.doc)e.doc=g.doc;if(g.hrp)e.hrp=g.hrp;if(g.v2mom)e.v2mom=g.v2mom;
    e.owners=g.eo?g.eo.ids:[];e.ownerNames=g.eo?g.eo.nm:[];
    const base=g.line||e.line,old=e.workstreams;
    e.workstreams=g.ws.map(x=>{const o=old.find(w=>x.name&&norm(w.name)===norm(x.name));return Object.assign({},o||{},{id:o?o.id:uid('w'),name:x.name,priority:x.pri!=null?x.pri:(o?o.priority:0),days:x.days,line:x.line||base,sprint:x.sprint,status:x.status||(o&&o.status)||'',engIds:x.ids,engNames:x.nm,engId:x.ids[0]||'',engName:x.nm[0]||''});});
    e.line=base;deriveLine(e);out.push(e);
  }
  pl.epics=out;
  draw();queueSave();
  // Self-check: the plan must equal what the file said (workstream count and total days per epic).
  const bad=[];res.epics.forEach((g,i)=>{const e=out[i],sum=a=>Math.round(a.reduce((t,d)=>t+d,0)*100);if(!e||e.workstreams.length!==g.ws.length||sum(e.workstreams.map(w=>w.days))!==sum(g.ws.map(w=>w.days)))bad.push(g.name);});
  return bad;
}
function openImport(file,opener){
  PlanIO.read(file).then(book=>{
    const name=Object.keys(book).find(n=>/^plan$/i.test(n))||Object.keys(book)[0],res=checkImport(book[name]||[]);
    const errs=res.issues.filter(x=>x.sev==='error'),warns=res.issues.filter(x=>x.sev==='warn'),st=res.stats;
    const list=(a,t)=>a.length?`<h4>${t} (${a.length})</h4><ul class="pl-iss">${a.slice(0,80).map(x=>`<li><b>Row ${x.row}</b> ${esc(x.msg)}</li>`).join('')}${a.length>80?`<li>… and ${a.length-80} more</li>`:''}</ul>`:'';
    const sum=st.epics?`<p class="note">${st.epics} epic(s) and ${st.ws} workstream(s) in the file (${st.created} new, ${st.updated} matched to existing epics)${st.projects?` · ${st.projects} new project(s)`:''}${st.carried?` · ${st.carried} row(s) grouped under the epic above (blank Epic/Project cell)`:''}.</p><p class="pl-iss-bad">This is a clean import: ${st.removed} epic(s) currently in the plan that are not in the file will be removed${st.removedGus?` (${st.removedGus} already in GUS stay there; they are only dropped from this plan)`:''}.</p>`:'';
    const prev=res.epics.length?`<details class="pl-prev"><summary>Preview grouping (${res.epics.length} epics)</summary><ul class="pl-iss">${res.epics.slice(0,150).map(g=>`<li><b>${esc(projShort(g.pr))}</b> · ${esc(g.name)} <small>${g.line||'—'}${g.pri!=null?' · P'+g.pri:''}</small><ul>${g.ws.map(w=>`<li>${esc(w.name||'(unnamed)')} — ${fmt(w.days)}d${w.nm.length?' · '+esc(w.nm.join(', ')):''}${w.sprint?' · '+esc(w.sprint):''}</li>`).join('')||'<li>(no workstreams)</li>'}</ul></li>`).join('')}</ul></details>`:'';
    const el=openModal('Import release plan',`${sum}${errs.length?`<p class="pl-iss-bad">Fix ${errs.length} error(s) in the file and import again. Nothing was changed.</p>`:`<p class="pl-iss-ok">No errors found.${warns.length?' Review the warnings below, then import.':''}</p>`}${list(errs,'Errors')}${list(warns,'Warnings')}${prev}<div class="pl-iss-btns"><button type="button" class="button" data-close>${errs.length?'Close':'Cancel'}</button>${errs.length?'':'<button type="button" class="button primary" data-do-import>Replace plan with this file</button>'}</div>`,opener);
    const go=el.querySelector('[data-do-import]');if(go)go.onclick=()=>{const bad=applyImport(res);closeModal();P.state='dirty';flush().then(()=>window.toast?.(P.state==='saved'?`Imported ${st.epics} epic(s) and ${st.ws} workstream(s) and saved to the backend for the whole team.${bad.length?' Check the mismatched epics: '+bad.slice(0,3).join(', ')+'.':''}`:'Imported, but the plan could not be saved to the backend. Use Retry.',P.state!=='saved'));};
  }).catch(err=>openModal('Import release plan',`<p class="pl-iss-bad">${esc(err&&err.message||'The file could not be read.')}</p><div class="pl-iss-btns"><button type="button" class="button" data-close>Close</button></div>`,opener));
}
// Inline confirmation popover, shown just above the button that was clicked.
function confirmAt(btn,msg,onOk){
  document.querySelectorAll('.pl-confirm').forEach(x=>x.remove());
  const d=document.createElement('div');d.className='pl-confirm';d.setAttribute('role','alertdialog');d.setAttribute('aria-label',msg);
  d.innerHTML=`<p>${esc(msg)}</p><div><button type="button" class="button small" data-no>Cancel</button><button type="button" class="button small danger" data-yes>Delete</button></div>`;
  H.popHost().appendChild(d);
  const r=btn.getBoundingClientRect(),w=d.offsetWidth,h=d.offsetHeight;
  d.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left+r.width/2-w/2))+'px';d.style.top=(r.top-h-8<8?r.bottom+8:r.top-h-8)+'px';
  const close=()=>{d.remove();document.removeEventListener('mousedown',away,true);document.removeEventListener('keydown',key,true);btn.focus();};
  const away=ev=>{if(!d.contains(ev.target))close();},key=ev=>{if(ev.key==='Escape'){ev.stopPropagation();close();}};
  d.querySelector('[data-no]').onclick=close;d.querySelector('[data-yes]').onclick=()=>{close();onOk();};
  document.addEventListener('mousedown',away,true);document.addEventListener('keydown',key,true);d.querySelector('[data-no]').focus();
}
const defRel=()=>{const r=P.refs.releases.reduce((b,x)=>!b||relNum(x)>relNum(b)?x:b,null);return r?{releaseId:r.id,releaseName:r.name}:{releaseId:'',releaseName:''};};
const newEpic=pid=>({id:uid('e'),projectId:pid,name:'',line:'ABL',priority:0,...defRel(),gusId:'',owners:[],ownerNames:[],workstreams:[{id:uid('w'),name:'',priority:0,engId:'',engName:'',engIds:[],engNames:[],days:0,sprint:'',line:'ABL'}]});
const prj0=e=>P.plan.projects.find(p=>p.id===e.projectId)||null;
const memName=id=>{const m=P.members.find(x=>x.id===id);if(m)return m.name;for(const e of (P.plan&&P.plan.epics)||[]){const i=(e.owners||[]).indexOf(id);if(i>=0&&e.ownerNames&&e.ownerNames[i])return e.ownerNames[i];}return '';}; // an owner who is not on the team roster keeps the name GUS gave
/** Epics already in the plan with no owner get their development lead (or GUS owner) from GUS, saved to the shared plan without writing back to GUS. */
async function fillLeads(){
  const pl=P.plan;if(!pl)return;const need=pl.epics.filter(e=>e.gusId&&!e.foreign&&(!(e.owners&&e.owners.length)||e.roles===undefined));if(!need.length)return;
  const my=P.seq,id=H.team.Id;
  try{const r=await call('plan-epic-leads',{teamId:id,ids:need.map(e=>e.gusId)});if(id!==H.team.Id||P.plan!==pl)return;
    let n=0;need.forEach(e=>{const l=r.leads&&r.leads[e.gusId];if(l&&!(e.owners&&e.owners.length)){e.owners=[l.leadId];e.ownerNames=[l.leadName];n++;}const ro=r.roles&&r.roles[e.gusId];if(e.roles===undefined&&ro){e.roles=ro;n++;}});
    if(n){snapGus();drawKeep();queueSave();}}catch(_){}
}
/** Epics created from the planner are the only ones whose workstreams can be traced in GUS ("WS: " title, R<release>_<team>_Workstream theme). Imported GUS epics never are. */
const fromPlanner=e=>e.gusId&&!e.foreign&&!e.imported&&!e.workstreams.some(w=>w.name==='Planned in GUS');
async function fetchWs(quiet){
  const pl=P.plan;if(!pl)return;const eps=pl.epics.filter(fromPlanner);if(!eps.length)return;const id=H.team.Id;
  try{const r=await call('plan-epic-workstreams',{teamId:id,ids:eps.map(e=>e.gusId)});if(id!==H.team.Id||P.plan!==pl)return;
    let n=0;eps.forEach(e=>(r.byEpic&&r.byEpic[e.gusId]||[]).forEach(g=>{
      if(e.workstreams.some(w=>w.gusId&&String(w.gusId).slice(0,15)===String(g.gusId).slice(0,15)))return;
      const own=e.workstreams.find(w=>!w.gusId&&w.name&&w.name.trim().toLowerCase()===g.name.toLowerCase());
      if(own){own.gusId=g.gusId;n++;return;}
      const m=P.members.find(x=>String(x.id).slice(0,15)===String(g.assigneeId).slice(0,15));
      const blank=e.workstreams.findIndex(w=>!w.name&&!w.gusId&&!(w.days>0));if(blank>=0)e.workstreams.splice(blank,1);
      e.workstreams.push({id:uid('w'),gusId:g.gusId,name:g.name,priority:e.priority,engId:m?m.id:'',engName:m?m.name:g.assigneeName,engIds:m?[m.id]:[],engNames:m?[m.name]:(g.assigneeName?[g.assigneeName]:[]),days:g.days,sprint:'',line:e.line});n++;}));
    if(n){snapGus();drawKeep();queueSave();}
    setTimeout(gusPoll,300);
    if(!quiet)window.toast?.(n?`Fetched ${n} workstream${n===1?'':'s'} from GUS.`:'No new workstreams found in GUS for epics created from this planner.',false);
  }catch(x){if(!quiet)window.toast?.('Could not fetch workstreams: '+x.message,true);}
}
const wsNoteGone=()=>{try{return localStorage.getItem('pl-wsnote-x')==='1';}catch(_){return false;}};
const wsEngs=w=>w.engIds&&w.engIds.length?w.engIds:(w.engId?[w.engId]:[]);
/** Who carries a workstream's days: its own engineers, else the epic's owners (two owners = half each). */
/** r115.22: a row is a workstream ("WS:" story, or made here, which GUS files as "WS: <name>") unless GUS says it is another work item (w.wi). The GUS epic-points placeholder is neither. */
/* r115.23: where a hidden child row goes back. `after` is the id of the row above it when it was hidden ('^' = it was first); a neighbour that is itself still hidden is followed up the chain. -1 = append. */
const kidSlot=(e,a)=>{for(let n=0;a&&n<1000;n++){if(a==='^')return 0;const i=e.workstreams.findIndex(y=>y.id===a);if(i>=0)return i+1;const h=(e.subs||[]).find(y=>y.id===a);a=h&&h.after;}return -1;};
/* r115.27 (user, 10 Dec 2026): child items are listed under the workstream they are linked to in GUS (x.parent, from ADM_Parent_Work__c), behind its + button. */
const kidK=x=>String((x&&(x.storyId||x.gusId))||'').slice(0,15),kidP=x=>String((x&&x.parent)||(P.kidMap&&P.kidMap.get(kidK(x)))||'').slice(0,15),kidsUnder=(e,w)=>{const k=kidK(w);return k?(e.subs||[]).filter(x=>kidP(x)===k):[];};
/* Display order with child rows: each one after the row it was hidden under (`after`, following the chain), first for '^', else at the end. Rows are wrapped {__kid,w}. */
const kidMerge=(e,list,kl)=>{const out=list.slice(),pos=x=>{let a=x.after;for(let n=0;a&&n<1000;n++){if(a==='^')return 0;const i=out.findIndex(y=>(y&&y.__kid?y.w.id:y&&y.id)===a);if(i>=0)return i+1;const h=(e.subs||[]).find(y=>y.id===a);a=h&&h.after;}return out.length;};
  for(const x of kl)out.splice(pos(x),0,{__kid:true,w:x});return out;};
/* A read-only child row: label, name, GUS link, engineers, days, status, sprint. No inputs and no data-w, so no edit, drag or delete handler can act on it. */
const kidRow=(e,x,cols,depth)=>{const g0=String(x.storyId||x.gusId||''),g=/^[a-zA-Z0-9]{15,18}$/.test(g0)?g0:'',ro=t=>`<span class="pl-kidv">${esc(t||'')}</span>`,ln=wl(e,x);
  const names=wsEngs(x).map(id=>memName(id)||'').filter(Boolean),en=names.length?names:(x.engNames||[]).filter(Boolean);
  const ci=cols.indexOf('name'),merge=ci>0&&cols[ci-1]==='project',wm=merge&&cols[ci+1]==='ws',wo=wm&&cols[ci+2]==='owners';
  const wsc=`<div class="pl-nmw pl-wsw pl-kidw"><span class="pl-kidk" title="Child item: a user story linked under a workstream in GUS. Shown because the Child items switch is on; read-only, and not counted in totals or capacity.">↳ Child</span><span class="pl-kidn" title="${esc(x.name||'')}">${esc(x.name||'(unnamed)')}</span>${g?`<a class="pl-open-gus" href="${H.GUS}ADM_Work__c/${esc(g)}/view" target="_blank" rel="noopener" title="Open this child item in GUS" aria-label="Open child item ${esc(x.name||'')} in GUS"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3h6v6M17 3l-8 8M14 11v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`:''}</div>`;
  const cell=k=>k==='ws'?`<td class="c-ws"${wm?` colspan="${wo?4:3}"`:''}>${wsc}</td>`:k==='engs'?`<td class="c-engs">${ro(en.join(', '))}</td>`:k==='days'?`<td class="c-days">${ro(x.days?fmt(x.days)+'d':'')}</td>`:k==='wstatus'?`<td class="c-wstatus">${ro(x.status)}</td>`:k==='sprint'?`<td class="c-sprint">${ro(x.sprint)}</td>`:k==='line'?`<td class="c-line">${ro(ln)}</td>`:`<td class="c-${k}"></td>`;
  const tds=cols.map(k=>wm&&(k==='project'||k==='name'||(k==='owners'&&wo))?'':cell(k)).join('');
  return `<tr data-e="${esc(e.id)}" data-kid="${esc(x.id)}" style="--pc:${projColor(e.projectId)}" class="pl-kid ${ln==='ABL'?'abl':'btl'}${depth}">${tds}<td class="pl-g-act"></td></tr>`;};
const isWi=w=>!!(w&&w.wi),isPh=w=>!!(w&&w.name==='Planned in GUS'&&!w.gusId&&!w.storyId),isWs=w=>!!w&&!isWi(w)&&!isPh(w);
/** Workstream-column search: "WS:" lists workstreams only and "WI:" work items only, each optionally followed by text to match; plain text matches both. */
const wsKindHit=(w,t)=>{const m=/^\s*(ws|wi)\s*:\s*(.*)$/i.exec(t||'');if(!m)return String(w.name||'').toLowerCase().includes(t);if((m[1].toLowerCase()==='ws')!==isWs(w)||(m[1].toLowerCase()==='wi'&&!isWi(w)))return false;return String(w.name||'').toLowerCase().includes(m[2].trim());};
const wsNames=w=>wsEngs(w).map(id=>memName(id)||(id===w.engId?w.engName:'')||'Engineer');
const shortProj=n=>{n=String(n||'').replace(/^\s*\[([A-Za-z]{2,6})\]\s*/,'$1 ');if(/^[^:]{1,30}:/.test(n))return n.split(':')[0].trim();const m=n.match(/^(?:[A-Za-z]{2,6}\s+)?[A-Za-z]?\d+(?:\.\d+)+/);return m?m[0]:(n||'(unnamed project)');};
const msLabel=(ids,empty)=>{const n=ids.map(memName).filter(Boolean);return n.length?(n.length>1?`${n[0].split(' ')[0]} +${n.length-1}`:n[0]):empty;};
const roleOpts=(e,k)=>{const r=e.roles&&e.roles[k],cur=r&&r.id||'',mem=allMem();return `<option value="">Unassigned</option>`+mem.map(m=>`<option value="${esc(m.id)}"${m.id===cur?' selected':''}>${esc(m.name)}</option>`).join('')+(cur&&!mem.some(m=>m.id===cur)?`<option value="${esc(cur)}" selected>${esc(r.name||cur)}</option>`:'');};
// Avatars are memoised for the session (cleared when a roster arrives) so a 500-row grid never re-resolves the same person twice.
const avCache=new Map();document.addEventListener('hub-people',()=>avCache.clear());
const avHtml=(id,name,size)=>{const k=id+'|'+name+'|'+size;let h=avCache.get(k);if(h===undefined){h=H.avatarHtml?H.avatarHtml(id,name,size):'';avCache.set(k,h);}return h;};
/** The people behind a multi-select cell: [{id,name}], unknown ids dropped; `named` is the display name for a single saved person who is not on the roster. */
const msPeople=(ids,named)=>ids.map(id=>({id,name:memName(id)||(ids.length===1&&named)||''})).filter(p=>p.name);
const MS_MAX=3,MS_CHEV='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg>';
/** Avatar stack (photo, else initials) with a +N chip; an empty dashed circle when nobody is assigned. */
const msInner=ps=>(ps.length?`<span class="pl-avs" aria-hidden="true">${ps.slice(0,MS_MAX).map(p=>avHtml(p.id,p.name,22)).join('')}${ps.length>MS_MAX?`<i class="pl-av-more">+${ps.length-MS_MAX}</i>`:''}</span>`:'<span class="pl-av-empty" aria-hidden="true">+</span>')+MS_CHEV;
const msTip=(ps,empty)=>ps.length?ps.map(p=>p.name).join('\n'):empty;
const msel=(f,ids,label,empty,named)=>{const ps=msPeople(ids,named);
  return `<div class="cs ms" data-ms="${f}"><button type="button" class="cs-btn pl-msb" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label+': '+(ps.length?ps.map(p=>p.name).join(', '):'Unassigned'))}" title="${esc(msTip(ps,'Unassigned'))}">${msInner(ps)}</button></div>`;};
const BKEY='ri-board-cols';let memBoard;
const boardCols=all=>{let v=memBoard;if(v===undefined){try{v=JSON.parse(localStorage.getItem(BKEY));}catch(_){}}const k=Array.isArray(v)?v.filter(x=>all.includes(x)):[];return k.concat(all.filter(x=>!k.includes(x)));};
const setBoardCols=l=>{memBoard=l;try{localStorage.setItem(BKEY,JSON.stringify(l));}catch(_){}};
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const r2=n=>Math.round(n*100)/100,fmt=n=>String(r2(Number(n)||0));
const iso=d=>d.toISOString().slice(0,10);
const dmy=s=>{const d=new Date(s+'T00:00:00');return isNaN(d)?'':d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});};
const relDates=r=>r.start&&r.end?`${dmy(r.start)} - ${dmy(r.end)}`:r.start?`from ${dmy(r.start)}`:'no dates';
const relLabel=r=>`${r.name} (${relDates(r)})`;
function fillRel(){const s=document.querySelector('#pl-rel'),w=P.plan.window,rs=(P.refs&&P.refs.releases)||[];if(!s)return;
  s.innerHTML=`<option value="">Custom dates</option>`+(w.releaseId&&!rs.some(x=>x.id===w.releaseId)?`<option value="${esc(w.releaseId)}" selected>Saved release (${esc(dmy(w.start))} - ${esc(dmy(w.end))})</option>`:'')+rs.map(r=>`<option value="${esc(r.id)}"${r.id===w.releaseId?' selected':''}>${esc(relLabel(r))}</option>`).join('');
  document.querySelector('#pl-start').value=w.start;document.querySelector('#pl-end').value=w.end;
  const wn=document.querySelector('#pl-win');if(wn)wn.hidden=!!w.releaseId;
  const rv=document.querySelector('#pl-rel-v'),o=s.selectedOptions[0],m=o&&/^(.*?) (\(.*\))$/.exec(o.textContent);
  if(rv)rv.innerHTML=m?`<span class="pl-rel-n">${esc(m[1])}</span><small>${esc(m[2])}</small>`:`<span class="pl-rel-n">${esc(o?o.textContent:'')}</span>`;
  const mn=document.querySelector('#pl-rel-m');
  if(mn)mn.innerHTML=[...s.options].map(x=>{const q=/^(.*?) \((.*)\)$/.exec(x.textContent);return `<button type="button" role="option" class="pl-rel-o${x.selected?' on':''}" data-rel-v="${esc(x.value)}" aria-selected="${x.selected}"><span class="pl-rel-n">${esc(q?q[1]:x.textContent)}</span>${q?`<small>${esc(q[2])}</small>`:''}</button>`;}).join('');}
const relMenu=open=>{const b=document.querySelector('#pl-rel-v'),m=document.querySelector('#pl-rel-m');if(!b||!m)return;m.hidden=!open;b.setAttribute('aria-expanded',String(!!open));};
document.addEventListener('click',e=>{const t=e.target;if(!t.closest)return;
  if(t.closest('#pl-rel-v')){const m=document.querySelector('#pl-rel-m');relMenu(m&&m.hidden);return;}
  const o=t.closest('.pl-rel-o');if(o){relMenu(false);const sel=document.querySelector('#pl-rel');if(sel){sel.value=o.dataset.relV;pickRel(o.dataset.relV);}return;}
  relMenu(false);});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const m=document.querySelector('#pl-rel-m');if(m&&!m.hidden){relMenu(false);e.stopImmediatePropagation();}},true);
/** Move the plan to a new window. Engineers whose Total days still equal the old window's weekdays follow the new window; leave, holidays, on-call and custom totals are never touched. */
function setWindow(next){const o=P.plan.window,was=o&&o.start&&o.end?workdays(o.start,o.end):null;P.plan.window=next;
  if(was!=null&&next.start&&next.end&&workdays(next.start,next.end)!==was)for(const p of Object.values(P.plan.people||{}))if(p&&p.total===was)delete p.total;}
/** A linked planned release can change in GUS (e.g. its end date moves): bring the saved window in line. */
function syncWindowToRelease(){const w=P.plan.window,r=w.releaseId&&((P.refs&&P.refs.releases)||[]).find(x=>x.id===w.releaseId);
  if(!r||!r.start||!r.end||(r.start===w.start&&r.end===w.end))return false;setWindow({start:r.start,end:r.end,releaseId:r.id});return true;}
function pickRel(id){const r=((P.refs&&P.refs.releases)||[]).find(x=>x.id===id);if(!P.plan)return;
  if(!r){P.plan.window.releaseId='';fillRel();queueSave();return;}
  if(!r.start||!r.end){window.toast?.('That planned release has no dates in GUS; enter the dates manually.',true);P.plan.window.releaseId='';fillRel();queueSave();return;}
  setWindow({start:r.start,end:r.end,releaseId:r.id});fillRel();drawSummary();queueSave();}
const emptyPlan=()=>{const s=new Date(),e=new Date(Date.now()+91*864e5);return {window:{start:iso(s),end:iso(e)},people:{},projects:[],epics:[],hiddenProjects:[],lastCommit:null};};

// ── Capacity model (pure, recomputed on every edit) ─────────────────────────
function workdays(start,end){
  if(!start||!end||start>end)return 0;
  const a=new Date(start+'T00:00:00Z'),b=new Date(end+'T00:00:00Z');let n=0;
  for(let d=a;d<=b;d=new Date(d.getTime()+864e5)){const w=d.getUTCDay();if(w&&w<6)n++;}
  return n;
}
const themeOf=pr=>(pr&&(pr.theme||(/^[^:]{1,30}:/.test(pr.name||'')?pr.name.split(':')[0].trim():'')))||'Unthemed';
// A workstream counts as ATL/ABL only when it is itself tagged ATL (and its epic is not BTL); everything else is BTL.
const wl=(e,w)=>w?(e.line!=='BTL'&&w.line==='ABL'?'ABL':'BTL'):(e.line==='BTL'?'BTL':'ABL');
const deriveLine=e=>{if(!e.workstreams.length){e.line=e.line==='BTL'?'BTL':'ABL';return;}e.line=e.workstreams.some(w=>w.line==='ABL')?'ABL':'BTL';};
const epicDays=e=>r2(e.workstreams.filter(w=>wl(e,w)==='ABL').reduce((a,w)=>a+(w.days||0),0));
const epicTheme=e=>e.theme||themeOf((P.plan.projects.find(p=>p.id===e.projectId))||null);
const STAT=['Planned','In Progress','Completed','On Hold'];
const statOpts=v=>`<option value="">Status</option>`+STAT.map(x=>`<option value="${x}"${x===v?' selected':''}>${x}</option>`).join('');
const docOk=u=>/^https?:\/\/\S+$/i.test(String(u||'').trim());
/** One distinct colour per project (by its order in the plan), used for the left bar of its rows. */
const PROJ_PAL=['#e6194b','#3cb44b','#4363d8','#f58231','#911eb4','#00a6a6','#f032e6','#9a6324','#808000','#000075','#fabe0b','#008080','#7f3fbf','#ff6f91'];
const projColor=id=>{const i=P.plan.projects.findIndex(p=>p.id===id);return i<0?'#a8b7c7':i<PROJ_PAL.length?PROJ_PAL[i]:`hsl(${Math.round(i*137.508)%360} 70% 42%)`;};
function model(){
  const pl=P.plan,wd=workdays(pl.window.start,pl.window.end),prj=new Map(pl.projects.map(p=>[p.id,p]));
  const eng=new Map();
  const row=(id,name)=>{if(!eng.has(id))eng.set(id,{id,name,total:0,leave:0,holiday:0,oncall:0,avail:0,abl:0,btl:0,cap:true,th:new Map()});return eng.get(id);};
  for(const m of P.members)if(isEng(m)){const x=row(m.id,m.name),pp=pl.people[m.id]||{};x.leave=pp.leave||0;x.holiday=pp.holiday||0;x.oncall=pp.oncall||0;x.total=pp.total!=null?pp.total:wd;x.avail=Math.max(0,x.total-x.leave-x.holiday-x.oncall);}
  const themes=new Map(),pris=new Map();let ablT=0,btlT=0;
  for(const e of pl.epics){
    const slices=e.workstreams.filter(w=>(w.days||0)>0).map(w=>({ids:wsEngs(w),d:w.days,nm:w.engName,k:wl(e,w)==='ABL'?'abl':'btl'}));
    for(const {ids,d,nm,k} of slices){const share=d/(ids.length||1),t=epicTheme(e);
      for(const id0 of ids.length?ids:['']){const id=id0&&(pl.hiddenEng||[]).includes(id0)?'':id0; /* removed from the plan: their days count as Unassigned (r115.13) */const x=id?row(id,memName(id)||nm||'Engineer'):row('none','Unassigned');if(!id)x.cap=false;x[k]+=share;
        const tm=x.th.get(t)||x.th.set(t,{abl:0,btl:0,ep:new Map()}).get(t),ep=tm.ep.get(e.id)||tm.ep.set(e.id,{name:e.name||'Untitled epic',abl:0,btl:0}).get(e.id);tm[k]+=share;ep[k]+=share;}
      if(!themes.has(t))themes.set(t,{name:t,abl:0,btl:0});
      const pn=Math.max(0,Number(e.priority)||0);if(!pris.has(pn))pris.set(pn,{name:'P'+pn+(pn===0?' (highest)':''),n:pn,abl:0,btl:0});pris.get(pn)[k]+=d;
      if(k==='abl')ablT+=d;else btlT+=d;themes.get(t)[k]+=d;}
  }
  const rows=[...eng.values()],avail=rows.reduce((a,x)=>a+x.avail,0);
  return {wd,rows,avail,abl:r2(ablT),btl:r2(btlT),total:r2(ablT+btlT),themes:[...themes.values()].sort((a,b)=>(b.abl+b.btl)-(a.abl+a.btl)),pris:[...pris.values()].sort((a,b)=>a.n-b.n)};
}
// ── Release Planning Summary (read-only roll-up of the plan) ───────────────
const TCOL=['#f59e0b','#2f6fdd','#12b981','#9333ea','#06b6d4','#e11d74','#6366f1','#84cc16','#64748b'];
const PCOL={0:'#b3261e',1:'#e8890c',2:'#1b73b3',3:'#6b7f93',b:'#b8c4d2'};
const bucketOf=e=>e.line!=='ABL'?'b':Math.min(e.priority==null?0:Number(e.priority)||0,3);
function rpsModel(list){
  const pl=P.plan,prj=new Map(pl.projects.map(p=>[p.id,p])),B={0:0,1:0,2:0,3:0,b:0},T=new Map();let abl=0;
  for(const e of (list||pl.epics)){const d=epicDays(e),b=bucketOf(e);B[b]+=d;
    if(e.line==='ABL'){abl+=d;const t=epicTheme(e);if(!T.has(t))T.set(t,{name:t,days:0,epics:0});const x=T.get(t);x.days+=d;x.epics++;}}
  return {B,abl:r2(abl),themes:[...T.values()].sort((a,b)=>b.days-a.days)};
}
const pctOf=(n,d)=>d?Math.round(n/d*100):0;
function drawRps(){
  const el=P.el&&P.el.querySelector('#pl-rps');if(!el||!P.plan)return;
  // Open/closed for every fold in these views, by a stable key (engineer, epic or group id), so a redraw after a save, a teammate's edit or a GUS sync never collapses what someone is reading. This visit only.
  const RO=P.rvOpen||(P.rvOpen=new Map()),dop=(k,def)=>` data-ok="${esc(k)}"${def===true||(RO.has(k)?RO.get(k):def)?' open':''}`;
  const col=i=>TCOL[i%TCOL.length];
  const card=(k,label,val,sub,colr)=>`<button type="button" class="pl-rk" data-rps="${k}" style="--c:${colr}">${icon(({abl:'flag',btl:'clock',total:'chart'})[k]||'stack',({abl:'green',btl:'amber',total:'violet'})[k]||'blue')}<span>${label}</span><b>${fmt(val)}<small> d</small></b><em>${sub}</em><i>Full screen →</i></button>`;
  const pl=P.plan,M=model(),all=pl.epics,rn=e=>e.releaseName||(P.refs.releases.find(r=>r.id===e.releaseId)||{}).name||'No planned release';
  // Universal filters for every summary tab; they narrow the epics (and so the workstreams) that each tab is built from.
  if(!P.rf)P.rf={q:'',project:'',theme:'',line:'',pri:'',eng:'',status:'',rel:'',group:''};
  if(P.rv==='epics'&&!P.rfEpDef){P.rfEpDef=1;if(!P.rf.group)P.rf.group='outcome';if(!P.rf.elabel)P.rf.elabel='goal';} // Epic review opens grouped by Outcome, showing the SMART goal
  const F=P.rf,pm0=new Map(pl.projects.map(p=>[p.id,p])),pn0=e=>(pm0.get(e.projectId)||{}).name||'No project',pr0=e=>e.priority==null?0:Number(e.priority)||0,en0=e=>[...new Set([...(e.owners||[]),...e.workstreams.flatMap(wsEngs)])];
  const uniq=f=>[...new Set(all.map(f))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
  const FO={project:uniq(pn0).map(v=>[v,v]),theme:uniq(epicTheme).map(v=>[v,v]),line:[['ABL','Above the line (ABL)'],['BTL','Below the line (BTL)']],pri:uniq(pr0).map(v=>[String(v),'P'+v]),eng:[...new Set(all.flatMap(en0))].map(id=>[id,memName(id)||'Engineer']).sort((a,b)=>a[1].localeCompare(b[1])),status:uniq(e=>e.status||'Planned').map(v=>[v,v]),rel:uniq(rn).map(v=>[v,v])};
  Object.keys(FO).forEach(k=>{if(F[k]&&!FO[k].some(o=>o[0]===F[k]))F[k]='';});
  const epics=all.filter(e=>{const q=F.q.trim().toLowerCase();return (!q||[e.name,epicTheme(e),pn0(e),e.status,...e.workstreams.map(w=>w.name)].some(x=>String(x||'').toLowerCase().includes(q)))&&(!F.project||pn0(e)===F.project)&&(!F.theme||epicTheme(e)===F.theme)&&(!F.line||(F.line==='ABL')===(e.line==='ABL'))&&(!F.pri||String(pr0(e))===F.pri)&&(!F.eng||en0(e).includes(F.eng))&&(!F.status||(e.status||'Planned')===F.status)&&(!F.rel||rn(e)===F.rel);});
  const m=rpsModel(epics),{B}=m,tot=m.abl;
  // Click-to-sort column headings for every summary tab: first click ascending, second descending, third back to the default order.
  const actR=Object.keys(ROLES).filter(k=>gridCols().includes('r_'+k)); // a GUS people field added as a planner column also shows in the summary
  const RS=P.rs||(P.rs={}),SV={project:e=>pn0(e),proj:e=>pn0(e),epic:e=>e.name||'',title:e=>e.name||'',rel:e=>rn(e),line:e=>e.line==='ABL'?0:1,gus:e=>e.gusId?1:0,lead:e=>owners(e),owner:e=>owners(e),pts:e=>epicDays(e),effort:e=>epicDays(e),theme:e=>epicTheme(e),pri:pr0,status:e=>e.status||'Planned',prog:e=>prog(e),...Object.fromEntries(Object.keys(ROLES).map(k=>['r_'+k,e=>roleName(e,k)]))};
  const rsCmp=tab=>{const s=RS[tab],f=s&&SV[s.k];if(!f)return null;return (a,b)=>{const x=f(a),y=f(b),c=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),undefined,{numeric:true});return s.dir==='desc'?-c:c;};};
  const rsort=(tab,l)=>{const c=rsCmp(tab);return c?l.slice().sort(c):l.slice();};
  const rsBtn=(tab,k,label)=>{const s=RS[tab],on=s&&s.k===k;return `<button type="button" class="pl-rs${on?' on':''}" data-rsort="${tab}:${k}" title="Sort by ${esc(label)}">${esc(label)}<i aria-hidden="true">${on?(s.dir==='asc'?'▲':'▼'):'↕'}</i></button>`;};
  const rsAria=(tab,k)=>{const s=RS[tab];return s&&s.k===k?(s.dir==='asc'?'ascending':'descending'):'none';};
  const rsTh=(tab,k,label)=>`<th aria-sort="${rsAria(tab,k)}">${rsBtn(tab,k,label)}</th>`;
  const rm=new Map();epics.forEach(e=>{const k=rn(e);if(!rm.has(k))rm.set(k,{name:k,n:0,abl:0,btl:0});const x=rm.get(k);x.n++;x[e.line==='ABL'?'abl':'btl']+=epicDays(e);});
  const byRel=[...rm.values()].sort((a,b)=>b.n-a.n),sm=new Map();epics.forEach(e=>sm.set(e.status||'No status',(sm.get(e.status||'No status')||0)+1));const byStat=[...sm.entries()];
  const noOwner=epics.filter(e=>!(e.owners||[]).length).length,noRel=epics.filter(e=>!e.releaseId).length,unas=epics.reduce((a,e)=>a+e.workstreams.filter(w=>!wsEngs(w).length).length,0),inGus=epics.filter(e=>e.gusId).length,load=M.avail?Math.round(M.total/M.avail*100):0;
  const hm=[['Epics',epics.length],['ABL / BTL',epics.filter(e=>e.line==='ABL').length+' / '+epics.filter(e=>e.line!=='ABL').length],['In GUS / draft',inGus+' / '+(epics.length-inGus)],['Capacity used',load+'%',load>100?'bad':''],['No owner',noOwner,noOwner?'warn':''],['No release',noRel,noRel?'warn':''],['Unassigned workstreams',unas,unas?'warn':'']];
  const prjm=new Map(pl.projects.map(p=>[p.id,p])),saved=epics.filter(e=>e.gusId),lc=pl.lastCommit&&pl.lastCommit.at?new Date(pl.lastCommit.at).toLocaleString():'';
  const owners=e=>(e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean).join(', ')||'—';
  const GF={line:e=>e.line==='ABL'?'Above the line (ABL)':'Below the line (BTL)',project:pn0,theme:epicTheme,outcome:e=>(e.outcome||'').trim()||'No outcome',priority:e=>'P'+pr0(e),release:rn,status:e=>e.status||'Planned',owner:owners},gfn=GF[F.group]||null;
  const savedHtml=`<section class="pl-card pl-saved"><h3>${icon('database','teal')} Saved epics <small>${saved.length} of ${epics.length} in GUS${lc?' · last saved '+esc(lc):''}</small></h3>${epics.length?`<table class="pl-rps-t"><thead><tr>${rsTh('saved','project','Project')}${rsTh('saved','epic','Epic')}${rsTh('saved','rel','Release')}${rsTh('saved','line','ATL/BTL')}${rsTh('saved','gus','GUS')}${rsTh('saved','lead','Development Lead')}${actR.map(k=>rsTh('saved','r_'+k,ROLES[k])).join('')}${rsTh('saved','pts','Planned Story Points')}</tr></thead><tbody>${(gfn?rsort('saved',epics).sort((a,b)=>String(gfn(a)).localeCompare(String(gfn(b)),undefined,{numeric:true})):rsort('saved',epics)).map((e,i,arr)=>{const p=prjm.get(e.projectId)||{},gh=gfn&&(i===0||gfn(arr[i-1])!==gfn(e))?`<tr class="pl-grp-h"><td colspan="${7+actR.length}">${esc(gfn(e))} <small>${arr.filter(x=>gfn(x)===gfn(e)).length}</small></td></tr>`:'';return gh+`<tr><td>${p.gusId?`<a class="pl-gus" href="${H.GUS}PPM_Project__c/${esc(p.gusId)}/view" target="_blank" rel="noopener">${esc(p.name||'project')} ↗</a>`:esc(p.name||'—')}</td><td>${esc(e.name||'(unnamed)')}</td><td>${esc(rn(e))}</td><td>${esc(e.line)}</td><td>${e.gusId?`<a class="pl-gus" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener">Open in GUS ↗</a>`:'<em class="pl-draft">Not saved to GUS</em>'}</td><td>${esc((e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean).join(', ')||'—')}</td>${actR.map(k=>`<td>${esc(roleName(e,k)||'—')}</td>`).join('')}<td>${fmt(epicDays(e))}</td></tr>`;}).join('')}</tbody></table>`:'<p class="note">No epics yet.</p>'}</section>`;
  const pts=n=>fmt(n)+'p',ts=m.themes.filter(t=>t.days>0),tcol=n=>col(Math.max(0,m.themes.findIndex(t=>t.name===n)));
  const R=46,C=2*Math.PI*R;let off=0;
  const arcs=ts.map(t=>{const len=t.days/tot*C,a=`<circle class="pl-arc" data-rps="t:${esc(t.name)}" cx="60" cy="60" r="${R}" fill="none" stroke="${tcol(t.name)}" stroke-width="18" stroke-dasharray="${Math.max(0,len-1.2)} ${C-Math.max(0,len-1.2)}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"><title>${esc(t.name)}: ${pts(t.days)}</title></circle>`,ang=(off+len/2)/C*2*Math.PI-Math.PI/2,lb=t.days/tot>=0.04?`<text class="pl-arc-l" x="${(60+R*Math.cos(ang)).toFixed(1)}" y="${(60+R*Math.sin(ang)+2.2).toFixed(1)}" text-anchor="middle">${fmt(t.days)}</text>`:'';off+=len;return a+lb;}).join('');
  const donut=`<section class="pl-card pl-donut-card"><h3>${icon('chart','violet')} Theme Payload Distribution</h3><p class="note">Click slice or theme to open full screen view</p>${ts.length?`<div class="pl-donut"><svg viewBox="0 0 120 120" role="img" aria-label="Planned points by theme" style="stroke:none">${arcs}<text x="60" y="58" text-anchor="middle" class="pl-dn">${fmt(tot)}</text><text x="60" y="71" text-anchor="middle" class="pl-dl">PLANNED PTS</text></svg></div><h4 class="pl-sub">All themes (${ts.length})</h4><div class="pl-theme-leg">${ts.map(t=>`<button type="button" data-rps="t:${esc(t.name)}"><i style="background:${tcol(t.name)}"></i><span title="${esc(t.name)}">${esc(t.name)}</span><b>${pts(t.days)}</b></button>`).join('')}</div>`:'<p class="note">No above-the-line effort planned yet.</p>'}</section>`;
  const pl2=(k,label,val,c)=>`<button type="button" class="pl-plabel" data-rps="${k}" style="color:${c}">${label}: ${fmt(val)} Pts${k==='abl'||k==='btl'?'':` (${pctOf(val,tot)}%)`}</button>`;
  const seg=(b,l)=>B[b]>0?`<i style="width:${B[b]/((tot+B.b)||1)*100}%;background:${PCOL[b]}" title="${l}: ${fmt(B[b])} pts"></i>`:'';
  const prio=`<section class="pl-card pl-prio-card"><h3>${icon('flag','rose')} Priority &amp; Strategic Investment Breakdown</h3><p class="note">High-level resource commitment across release goals</p>
    <div class="pl-plabels">${pl2('p0','P0 Critical Path',B[0],PCOL[0])}${pl2('p1','P1 High',B[1],PCOL[1])}${pl2('p2','P2 Medium',B[2],'#7c3aed')}${pl2('p3','P3+ Low',B[3],PCOL[3])}${pl2('btl','BTL Effort',B.b,PCOL[3])}</div>
    <div class="pl-pbar">${seg(0,'P0')}${seg(1,'P1')}${seg(2,'P2')}${seg(3,'P3+')}${seg('b','BTL')}</div>
    <h4 class="pl-sub">Strategic themes portfolio (${ts.length} theme${ts.length===1?'':'s'}) <small>Click any card to open full screen view</small></h4>
    <div class="pl-tcards">${ts.map(t=>`<button type="button" class="pl-tcard" data-rps="t:${esc(t.name)}" style="--c:${tcol(t.name)}"><span class="pl-tc-h"><b>${esc(t.name)}</b><em>${pts(t.days)} (${pctOf(t.days,tot)}%)</em></span><span class="pl-tc-bar"><i style="width:${pctOf(t.days,tot)}%"></i></span><span class="pl-tc-f"><small>${t.epics} Epic${t.epics===1?'':'s'}</small><u>Open Full Screen ⤢</u></span></button>`).join('')||'<p class="note">No themes yet.</p>'}</div></section>`;
  const prank=e=>e.priority==null?0:Number(e.priority)||0,epos=new Map(epics.map((e,i)=>[e,i])),ablEpics=epics.filter(e=>e.line==='ABL').sort((a,b)=>prank(a)-prank(b)||epos.get(a)-epos.get(b)); // same priority: the order the user set
  const ecard=e=>{const ws=e.workstreams,own=owners(e),th=epicTheme(e);
    return `<button type="button" class="pl-ecard" data-rps="e:${esc(e.id)}"><span class="pl-ec-top"><em class="pl-ec-th" style="--c:${tcol(th)}">${esc(th)}</em><span><em class="pl-ec-p">P${prank(e)}</em><em class="pl-ec-pts">${fmt(epicDays(e))} pts</em></span></span><b class="pl-ec-n">${esc(e.name||'(unnamed)')}</b>
    <span class="pl-ec-ws"><span class="pl-ec-wh"><small>WORKSTREAMS</small><small>${ws.length} ITEM${ws.length===1?'':'S'}</small></span>${ws.slice(0,2).map(w=>`<span class="pl-ec-w"><span>• ${esc(w.name||'(unnamed)')}</span><i>${fmt(w.days||0)}p</i></span>`).join('')}${ws.length>2?`<small class="pl-ec-more">+ ${ws.length-2} more workstreams…</small>`:''}${ws.length?'':'<small class="pl-ec-more">No workstreams yet</small>'}</span>
    <span class="pl-ec-f"><small>${own==='—'?'Unassigned':esc(own)}${actR.map(k=>roleName(e,k)?` · ${esc(ROLES[k])}: ${esc(roleName(e,k))}`:'').join('')}</small><u>Open Full Screen ⤢</u></span></button>`;};
  const health=`<section class="pl-card"><h3>${icon('health','green')} Planning health</h3><div class="pl-hm">${hm.map(([l,v,t])=>`<div class="${t||''}"><b>${v}</b><span>${l}</span></div>`).join('')}</div></section>`;
  const SC={'Planned':'#6b7f93','In Progress':'#1b73b3','Completed':'#2e844a','On Hold':'#c67b25'};
  const prog=e=>{const ws=e.workstreams;return ws.length?Math.round(ws.filter(w=>w.status==='Completed').length/ws.length*100):0;};
  const ring=n=>`<span class="pl-ring" style="--p:${n}" title="${n}% of workstreams completed"><b>${n}%</b></span>`;
  const BCOLS={
    pri:['Priority','64px',(e)=>`<select class="pl-br-p" data-bpri="${esc(e.id)}" aria-label="Priority of ${esc(e.name||'epic')}">${priOpts(e.priority)}</select>`],
    epic:['Epic','minmax(200px,3fr)',(e)=>`<span class="pl-br-n"><b title="${esc(e.name)}">${esc(e.name||'(unnamed epic)')}</b><small>${esc(epicTheme(e))}</small></span>`],
    rel:['Planned release','minmax(110px,1.2fr)',(e)=>`<span class="pl-br-r">${esc(rn(e))}</span>`],
    status:['Status','92px',(e)=>{const st=e.status||'Planned';return `<span class="pl-br-s" style="--c:${SC[st]||'#6b7f93'}">${esc(st)}</span>`;}],
    prog:['Progress','52px',(e)=>ring(prog(e))],
    effort:['Effort','52px',(e)=>`<span class="pl-br-d">${fmt(epicDays(e))}<i>d</i></span>`],
    owner:['Owner','minmax(110px,1.2fr)',(e)=>{const own=owners(e);return `<span class="pl-br-o" title="${esc(own)}">${own==='—'?'<em>Unassigned</em>':esc(own)}</span>`;}],
    ...Object.fromEntries(actR.map(k=>['r_'+k,[ROLES[k],'minmax(100px,1fr)',e=>{const n=roleName(e,k);return `<span class="pl-br-o" title="${esc(n)}">${n?esc(n):'<em>—</em>'}</span>`;}]])),
    proj:['Project (Measure)','minmax(70px,.8fr)',(e)=>{const pj=prjm.get(e.projectId)||{};return `<span class="pl-br-j" title="${esc(pj.name||'')}">${esc(pj.short||shortProj(pj.name||'')||'—')}</span>`;}]};
  const bcols=boardCols(Object.keys(BCOLS)),bcss='18px '+bcols.map(k=>BCOLS[k][1]).join(' ');
  const brow=(e,i)=>`<div class="pl-br" draggable="true" data-be="${esc(e.id)}" style="--pc:${projColor(e.projectId)}"><span class="pl-br-g" aria-hidden="true">⋮⋮</span>${bcols.map(k=>BCOLS[k][2](e)).join('')}</div>`;
  const grp=(label,list)=>`<div class="pl-bg" data-bg="${label[0]}"><h4>${label} <small>${list.length}</small></h4>${list.map(brow).join('')||'<p class="note">Nothing here.</p>'}</div>`;
  const ord=l=>{const c=rsCmp('board');return l.slice().sort(c?(a,b)=>c(a,b)||prank(a)-prank(b):(a,b)=>prank(a)-prank(b)||epics.indexOf(a)-epics.indexOf(b));};
  const sm2=new Map();epics.forEach(e=>sm2.set(e.status||'Planned',(sm2.get(e.status||'Planned')||0)+1));const stc=[...sm2.entries()].map(([k,v])=>`<span class="pl-bl"><i style="background:${SC[k]||'#6b7f93'}"></i>${esc(k)} ${v}</span>`).join('');
  const boardHtml=`<section class="pl-card pl-board" style="--bc:${bcss}"><div class="pl-bd-top"><h3>${icon('board','teal')} Priority board</h3><div class="pl-bl-row">${stc}</div><p class="note" title="Drag an epic onto another to take its priority and place, or change the priority in the list. Changes save automatically.">Drag an epic onto another to take its priority and place, or change the priority in the list. Changes save automatically.</p><small class="pl-bd-n">${epics.length} epics</small></div><div class="pl-bh" title="Drag a column heading to reorder the columns"><span></span>${bcols.map(k=>`<span class="pl-bh-c" draggable="true" data-bcol="${k}" aria-sort="${rsAria('board',k)}">${rsBtn('board',k,BCOLS[k][0])}</span>`).join('')}</div>${(gfn&&F.group!=='line'?[...new Set(ord(epics).map(gfn))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true})).map(k=>grp(String(k),ord(epics.filter(e=>gfn(e)===k)))):[grp('Above the line (ABL)',ord(epics.filter(e=>e.line==='ABL'))),grp('Below the line (BTL)',ord(epics.filter(e=>e.line!=='ABL')))]).join('')}</section>`;
  // Per engineer: every epic they work on (by priority), with their workstreams, days and the ABL/BTL split.
  const engMap=new Map();
  epics.forEach(e=>e.workstreams.forEach(w=>{if(!(w.name&&w.name.trim())&&!(w.days>0))return;const ids=wsEngs(w).length?wsEngs(w):[''],share=(w.days||0)/ids.length;
    ids.forEach(id=>{const k=id||'~',x=engMap.get(k)||{id,name:id?(memName(id)||'Engineer'):'Unassigned',eps:new Map(),abl:0,btl:0};
      if(wl(e,w)==='ABL')x.abl+=share;else x.btl+=share;
      const r=x.eps.get(e.id)||{e,ws:[]};r.ws.push({w,share});x.eps.set(e.id,r);engMap.set(k,x);});}));
  const ESV={name:x=>x.name,epics:x=>x.eps.size,abl:x=>x.abl,btl:x=>x.btl},es=RS.eng&&ESV[RS.eng.k]?RS.eng:null;
  const engList=[...engMap.values()].filter(x=>!F.eng||x.id===F.eng).sort((a,b)=>{const u=(a.id===''?1:0)-(b.id===''?1:0);if(u)return u;if(es){const x=ESV[es.k](a),y=ESV[es.k](b),c=typeof x==='number'?x-y:String(x).localeCompare(String(y));if(c)return es.dir==='desc'?-c:c;}return a.name.localeCompare(b.name);});
  const bwRows=model().rows,bwOf=id=>bwRows.find(r=>String(r.id)===String(id)),ep0=e=>e.priority==null?0:e.priority;
  const EVG={outcome:'Outcome',project:'Measure',theme:'Theme',line:'Line',priority:'Priority',release:'Release',status:'Status',owner:'Owner'}; // label shown before a group heading
  const evStat=(l,v,c)=>`<span class="pl-ev-s${c?' '+c:''}"><small>${l}</small><b>${v}</b></span>`;
  const engHtml=`<section class="pl-card pl-eng"><h3>${icon('users','blue')} Engineer View <small>${engList.filter(x=>x.id).length} engineers</small><span class="pl-ev-ctl"><button type="button" class="text-button" data-evall="1">Expand all</button><button type="button" class="text-button" data-evall="0">Collapse all</button></span></h3><div class="pl-rs-bar" role="group" aria-label="Sort engineers"><small>Sort engineers by</small>${rsBtn('eng','name','Name')}${rsBtn('eng','epics','Epics')}${rsBtn('eng','abl','Prioritised (ABL)')}${rsBtn('eng','btl','Not priority (BTL)')}</div><p class="note">Each engineer: bandwidth, then their epics by priority. Open an epic to see their workstreams with priority, sprint, status and days.</p>${engList.length?engList.map(x=>{
    const bw=x.id?bwOf(x.id):null,av=bw&&bw.cap?bw.avail:0,un=bw&&bw.cap?Math.max(0,r2(av-x.abl-x.btl)):0,pc=d=>av?Math.round(d/av*100):0,pa=pc(x.abl),pb=pc(x.btl),foc=String(P.evFocus)===String(x.id)&&P.evFocus!=null;
    const stats=bw&&bw.cap?`<div class="pl-ev-bw">${evStat('Total',fmt(bw.total)+'d')}${evStat('Leave',fmt(bw.leave||0)+'d')}${evStat('Holidays',fmt(bw.holiday||0)+'d')}${evStat('On-call',fmt(bw.oncall||0)+'d')}${evStat('Available',fmt(av)+'d','b')}${evStat('Prioritised (ABL)',`${fmt(r2(x.abl))}d · ${pa}%`,'a')}${evStat('Not Priority (BTL)',`${fmt(r2(x.btl))}d · ${pb}%`,'t')}${evStat(av-x.abl-x.btl<-0.001?'Over by':'Remaining',`${fmt(Math.abs(r2(av-x.abl-x.btl)))}d · ${Math.max(0,100-pa-pb)}%`,av-x.abl-x.btl<-0.001?'o':'f')}<span class="pl-alloc-bar pl-ev-bar"><i class="a" style="width:${Math.min(pa,100)}%"></i><i class="b" style="width:${Math.max(0,Math.min(pb,100-pa))}%"></i></span></div>`:`<div class="pl-ev-bw"><span class="note">${x.id?'No availability set for this engineer.':'Work with no engineer assigned.'}</span></div>`;
    return `<details class="pl-ev${foc?' pl-ev-foc':''}" data-ev="${esc(x.id)}" style="--pc:hsl(${[...String(x.id||'~')].reduce((h,c)=>(h*31+c.charCodeAt(0))%360,7)} 55% 45%)"${dop('ev:'+x.id,foc||false)}><summary class="pl-ev-h"><span class="pl-ev-who">${x.id&&H.avatarHtml?H.avatarHtml(x.id,x.name,24):''}<b>${esc(x.name)}</b></span>${stats}<em class="pl-ev-cnt">${x.eps.size} epic${x.eps.size===1?'':'s'}</em></summary>${[...x.eps.values()].sort((a,b)=>(gfn?String(gfn(a.e)).localeCompare(String(gfn(b.e)),undefined,{numeric:true}):0)||prank(a.e)-prank(b.e)).map(({e,ws},i,arr)=>{const hdr=gfn&&(i===0||gfn(arr[i-1].e)!==gfn(e))?(()=>{const g=String(gfn(e)),none=/^No (outcome|project)$/.test(g);return `<div class="pl-ev-g${none?' none':''}"><small>${esc(EVG[F.group]||'Group')}</small><span>${esc(g)}</span></div>`;})():'';const d=ws.reduce((t,r)=>t+r.share,0);
      return hdr+`<details class="pl-ev-e"${dop('eve:'+x.id+':'+e.id,foc||false)}><summary class="pl-ev-en"><em class="pl-ec-p">P${prank(e)}</em><b>${esc(e.name||'(unnamed epic)')}</b><small>${esc(shortProj((prjm.get(e.projectId)||{}).name))} · ${esc(epicTheme(e))}</small><i class="${wl(e,null)==='ABL'?'abl':'btl'}">${wl(e,null)}</i><u>${ws.length} ws · ${fmt(r2(d))}d</u></summary><div class="pl-ev-wh"><span>Workstream</span><span>Priority</span><span>ATL/BTL</span><span>Sprint</span><span>Status</span><span>Days</span></div>${ws.map(({w,share})=>`<span class="pl-ev-w"><span>${esc(w.name||'(unnamed workstream)')}</span><em class="pl-ec-p">P${esc(w.priority==null?prank(e):w.priority)}</em><i class="${wl(e,w)==='ABL'?'abl':'btl'}">${wl(e,w)}</i><span>${esc(w.sprint||'—')}</span><span>${esc(w.status||'Planned')}</span><u>${fmt(r2(share))}d${wsEngs(w).length>1?'<small> of '+fmt(w.days||0)+'</small>':''}</u></span>`).join('')}</details>`;}).join('')}</details>`;}).join(''):'<p class="note">No workstreams are assigned yet.</p>'}</section>`;
  // Executive view: one headline, then one section at a time (Overview is open by default) instead of a stack of collapsed cards.
  P.rvEpicIds=epics.map(e=>e.id);
  const RV=[['overview','Overview'],['board','Priority board',epics.length],['epics','Epic review',epics.length],['eng','Engineer View',engList.filter(x=>x.id).length],['saved','GUS Summary',saved.length+'/'+epics.length]];
  const rv=RV.some(x=>x[0]===P.rv)?P.rv:'overview',abl=epics.filter(e=>e.line==='ABL').length;
  const risks=[noOwner&&`${noOwner} epic${noOwner===1?'':'s'} without an owner`,noRel&&`${noRel} without a release`,unas&&`${unas} unassigned workstream${unas===1?'':'s'}`,load>100&&`capacity ${load}% used`].filter(Boolean);
  const headline=`<div class="pl-rv-head ${risks.length?'warn':'ok'}"><b>${abl} epic${abl===1?'':'s'}</b> planned above the line${epics.length>abl?` (plus ${epics.length-abl} below the line, shown separately)`:''}, <b>${fmt(tot)} pts</b> across ${ts.length} theme${ts.length===1?'':'s'}. ${risks.length?'<b>Needs attention:</b> '+esc(risks.join(' · '))+'.':'No planning gaps found.'} </div>`;
  // Data for "AI Plan Summary": read when the button is pressed, so it always matches the filters shown.
  P.rvAi=()=>({team:H.team.Name,release:(()=>{const x=[...epics.reduce((q,e)=>e.releaseName?q.set(e.releaseName,(q.get(e.releaseName)||0)+1):q,new Map())].sort((u,v)=>v[1]-u[1])[0];return x?x[0]:'Release plan';})(),
    window:((pl.window||{}).start&&(pl.window||{}).end)?pl.window.start+' to '+pl.window.end:'',tot,ablN:abl,B,btlPts:r2(B.b+B[3]),load,avail:M.avail,planned:M.total,room:r2(M.avail-M.total),wsN:epics.reduce((a,e)=>a+e.workstreams.length,0),unas,risks,
    themes:ts.map(t=>({name:t.name,days:t.days,epics:t.epics,color:tcol(t.name)})),
    people:engList.filter(x=>x.id).map(x=>{const bw=bwOf(x.id),av=bw&&bw.cap?bw.avail:0;return {name:x.name,avail:r2(av),abl:r2(x.abl),btl:r2(x.btl),epics:x.eps.size};}),
    unDays:(g=>g?r2(g.abl+g.btl):0)(engList.find(x=>!x.id)),
    projects:(()=>{const q=new Map();epics.forEach(e=>{const k=shortProj((prjm.get(e.projectId)||{}).name)||'No project',x=q.get(k)||{name:k,n:0,abl:0,btl:0};x.n++;x[e.line==='ABL'?'abl':'btl']+=epicDays(e);q.set(k,x);});return [...q.values()].sort((u,v)=>v.abl-u.abl);})(),
    statuses:byStat.map(([k,v])=>({name:k,n:v})),
    sprints:(()=>{const q=new Map();epics.forEach(e=>e.workstreams.forEach(w=>{if(wl(e,w)!=='ABL'||!(w.days>0))return;const k=w.sprint||'Unscheduled';q.set(k,(q.get(k)||0)+w.days);}));return [...q.entries()].sort((u,v)=>(u[0]==='Unscheduled')-(v[0]==='Unscheduled')||String(u[0]).localeCompare(String(v[0]),undefined,{numeric:true})).map(([name,days])=>({name,days:r2(days)}));})(),
    gaps:{noOwner:epics.filter(e=>!(e.owners||[]).length).map(e=>e.name||'(unnamed epic)').slice(0,8),noRel:epics.filter(e=>!e.releaseId).map(e=>e.name||'(unnamed epic)').slice(0,8),over:engList.filter(x=>x.id).filter(x=>{const bw=bwOf(x.id);return bw&&bw.cap&&x.abl+x.btl>bw.avail+0.001;}).map(x=>x.name).slice(0,10)},
    epics:epics.slice().sort((a,b)=>prank(a)-prank(b)).map(e=>({id:e.id,name:e.name||'(unnamed epic)',theme:epicTheme(e),pri:prank(e),line:e.line==='ABL'?'ABL':'BTL',owner:owners(e),status:e.status||'Planned',pts:epicDays(e),project:shortProj((prjm.get(e.projectId)||{}).name),ws:e.workstreams.length,prog:prog(e),release:rn(e),wsList:e.workstreams.filter(w=>w.name||w.days>0).map(w=>({n:w.name||'(unnamed)',d:w.days||0,st:w.status||'Planned',sp:w.sprint||'',eng:wsEngs(w).map(i=>memName(i)).filter(Boolean)})).slice(0,14),goal:(flat0(e.smartGoal)||txt0(e.description)).slice(0,240),wsNames:e.workstreams.map(w=>w.name).filter(Boolean).slice(0,6)}))});
  const rvTab=([k,l,n])=>`<button type="button" role="tab" data-rv="${k}" aria-selected="${rv===k}">${l}${n!=null?` <small>${n}</small>`:''}</button>`,RVL=['overview','epics','eng'],RVR=['board','saved'],rvOf=ks=>ks.map(k=>RV.find(x=>x[0]===k)).filter(Boolean).map(rvTab).join('');
  const nav=`<div class="pl-rv-nav" role="tablist" aria-label="Release summary view"><span class="pl-rv-nl">${rvOf(RVL)}</span><span class="pl-rv-nr">${rvOf(RVR)}</span></div>`; // Overview, Epic review, Engineer View on the left; Priority board and GUS Summary on the right
  const ablN=epics.filter(e=>e.line==='ABL').length,wsN=epics.reduce((a,e)=>a+e.workstreams.length,0),engN=new Set(epics.flatMap(en0)).size,room=r2(M.avail-M.total);
  // Key metrics: one compact panel, closed by default (open state kept for this visit only). The summary line carries the headline numbers; open it for two groups of small tiles.
  const gapN=noOwner+noRel+unas,capC=load>100?'#b3261e':load>85?'#c67b25':'#2e844a';
  const kd=(k,label,val,sub,c)=>`<button type="button" class="pl-mt pl-mt-k" data-rps="${k}" style="--c:${c}" title="${esc(sub)} · open full screen"><span>${label}</span><b>${fmt(val)}<small> Pts</small></b><em>${sub}</em></button>`;
  const ht=(l,v,sub,c,bar)=>`<div class="pl-mt" style="--c:${c}"><span>${l}</span><b>${v}</b>${bar!=null?`<i class="pl-ht-b"><u style="width:${Math.min(100,bar)}%"></u></i>`:''}<em>${sub}</em></div>`;
  const sumI=(l,v,c)=>`<span class="pl-mx-i"${c?` style="--c:${c}"`:''}><em>${l}</em><b>${v}</b></span>`;
  const stripH=`<details class="pl-mx"${P.mxOpen?' open':''}><summary><span class="pl-mx-h">Key metrics</span>${sumI('ABL payload',fmt(tot)+' Pts')}${sumI('P0',fmt(B[0])+' Pts')}${sumI('Epics',ablN+' ABL · '+(epics.length-ablN)+' BTL')}${sumI('Capacity',load+'%',capC)}${sumI('Gaps',gapN,gapN?'#c67b25':'#2e844a')}<u class="pl-mx-t">${P.mxOpen?'Hide details':'Show details'}</u></summary>
    <div class="pl-mx-g"><h4>Payload</h4><div class="pl-mx-row">${kd('abl','Total ABL',tot,`${ablN} epic${ablN===1?'':'s'} above the line`,'#176b91')}${kd('p0','P0 Critical',B[0],pctOf(B[0],tot)+'% of planned',PCOL[0])}${kd('p1','P1 High',B[1],pctOf(B[1],tot)+'% of planned',PCOL[1])}${kd('p2','P2 Medium',B[2],pctOf(B[2],tot)+'% of planned','#0d9488')}${kd('btl','BTL / P3+',r2(B.b+B[3]),'below line / backlog',PCOL[3])}</div></div>
    <div class="pl-mx-g"><h4>Plan health</h4><div class="pl-mx-row">${ht('Epics',epics.length,`${ablN} ABL · ${epics.length-ablN} BTL`,'#1b73b3')}${ht('Workstreams',wsN,unas?unas+' unassigned':'all assigned',unas?'#c67b25':'#2e844a')}${ht('Engineers',engN,'on these epics','#176b91')}${ht('In GUS',inGus+' / '+epics.length,(epics.length-inGus)+' draft','#0d9488',pctOf(inGus,epics.length))}${ht('Capacity used',load+'%',fmt(M.total)+'d of '+fmt(M.avail)+'d',capC,load)}${ht(room<0?'Over capacity':'Headroom',fmt(Math.abs(room))+'d',room<0?'beyond availability':'available, unplanned',room<0?'#b3261e':'#0d9488')}${ht('No owner',noOwner,noOwner?'epics need an owner':'all owned',noOwner?'#c67b25':'#2e844a')}${ht('No release',noRel,noRel?'epics need a release':'all have one',noRel?'#c67b25':'#2e844a')}</div></div></details>`;
  const fsel=(k,label)=>`<label class="pl-rf"><span>${label}</span><select data-rf="${k}" aria-label="Filter by ${label}"><option value="">All</option>${FO[k].map(([v,l])=>opt(v,l,F[k]===v)).join('')}</select></label>`;
  const activeF=['q','project','theme','line','pri','eng','status','rel'].some(k=>F[k]),active=activeF||!!(window.PlCf&&PlCf.any());
  // One "Filters (n)" button replaces the row of dropdowns. Epic review filters Theme, ATL/BTL, Priority and Status
  // from its column pick-lists, so those four only appear there when a filter set on another tab is still applied.
  const FK=[['project','Project (Measure)'],['rel','Release'],['eng','Engineer'],['theme','Theme'],['line','ATL/BTL'],['pri','Priority'],['status','Status']],colK=['theme','line','pri','status'];
  const fks=FK.filter(([k])=>rv!=='epics'||!colK.includes(k)||F[k]),fn=FK.filter(([k])=>F[k]).length;
  const fpop=`<span class="pl-rf pl-rf-fm"><span>Filters</span><button type="button" class="pl-rf-fb${fn?' on':''}" data-rfpop aria-expanded="${!!P.rfPop}" aria-haspopup="true">Filters${fn?` <b>${fn}</b>`:''}<i aria-hidden="true">▾</i></button><span class="pl-rf-pop" role="group" aria-label="More filters"${P.rfPop?'':' hidden'}>${fks.map(([k,l])=>fsel(k,l)).join('')}${rv==='epics'?'<small class="pl-rf-pn">Theme, ATL/BTL, Priority and Status: use the pick-lists under the column headings.</small>':''}</span></span>`;
  const fbar=`<div class="pl-rfbar" role="group" aria-label="Filters for all summary views"><label class="pl-rf pl-rf-q"><span>Search</span><input type="search" data-rf="q" value="${esc(F.q)}" placeholder="Epic, workstream, theme…" aria-label="Search epics and workstreams"></label>${fpop}${['board','eng','saved','epics'].includes(rv)?`<label class="pl-rf pl-rf-view pl-rf-first"><span>Group by</span><select data-rf="group" aria-label="Group by">${[['','Default'],['none','None'],['line','ATL/BTL'],['project','Project'],['theme','Theme'],['outcome','Outcome'],['priority','Priority'],['release','Release'],['status','Status'],['owner','Owner']].map(([v,l])=>opt(v,l,F.group===v)).join('')}</select></label>`:''}${rv==='epics'&&F.group==='outcome'?`<label class="pl-rf pl-rf-view"><span>Epic row shows</span><select data-rf="elabel" aria-label="Epic row shows">${[['name','Epic name'],['goal','SMART goal']].map(([v,l])=>opt(v,l,(F.elabel||'name')===v)).join('')}</select></label>`:''}<span class="pl-rf-n">Showing ${epics.length} of ${all.length} epics</span>${active?'<button type="button" class="text-button" data-rf-clear>Clear filters</button>':''}</div>`;
  const stCls=st=>({'In Progress':'ip','Completed':'dn','On Hold':'oh'})[st]||'pl';
  const epvRow=e=>{const ws=e.workstreams,st=e.status||'Planned',pn=prank(e);
    return `<details class="pl-epv-e"${dop('epv:'+e.id,false)}><summary><span class="pl-epv-n"><b>${esc(F.group==='outcome'&&F.elabel==='goal'&&flat0(e.smartGoal)?flat0(e.smartGoal):(e.name||'(unnamed epic)'))}</b><small>${ws.length} workstream${ws.length===1?'':'s'} · ${esc(shortProj((prjm.get(e.projectId)||{}).name))} · ${esc(rn(e))}</small></span><span class="pl-epv-t">${esc(epicTheme(e))}</span><span class="pl-epv-p p${Math.min(pn,3)}">P${pn}</span><span class="pl-epv-l ${e.line==='ABL'?'abl':'btl'}">${e.line==='ABL'?'ABL':'BTL'}</span><span class="pl-epv-o">${esc(owners(e))}</span><span class="pl-epv-s ${stCls(st)}">${esc(st)}</span><span class="pl-epv-d">${fmt(e.line==="ABL"?epicDays(e):ws.reduce((n,w)=>n+(Number(w.days)||0),0))} pts</span><span class="pl-epv-act">${F.group==='outcome'?'':actBtn(e)}${cmBtn(e)}${sgRowBtn(e,null)}${e.gusId?`<a class="pl-epv-go pl-epv-gus" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener" title="Open epic in GUS" aria-label="Open ${esc(e.name||'epic')} in GUS"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.5h5.5V9M16.5 3.5 9.5 10.5M14.5 12v3.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15.5V7.5A1.5 1.5 0 0 1 5 6h3.5"/></svg></a>`:''}<button type="button" class="pl-epv-go" data-rps="e:${esc(e.id)}" title="Open full screen" aria-label="Open ${esc(e.name||'epic')} full screen"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5h4.5V8M16.5 3.5 11.5 8.5M8 16.5H3.5V12M3.5 16.5l5-5"/></svg></button></span></summary>${ws.length?ws.map(w=>`<div class="pl-epv-w"><span class="pl-epv-n"><i>└</i>${esc(w.name||'(unnamed)')}</span><span class="pl-epv-t">${esc(epicTheme(e))}</span><span class="pl-epv-p p${Math.min(pn,3)}">P${pn}</span><span class="pl-epv-l ${wl(e,w)==='ABL'?'abl':'btl'}">${wl(e,w)==='ABL'?'ABL':'BTL'}</span><span class="pl-epv-o">${esc(wsNames(w).join(', ')||'Unassigned')}</span><span class="pl-epv-s ${stCls(w.status||'Planned')}">${esc(w.status||'Planned')}</span><span class="pl-epv-d">${fmt(w.days)} pts</span><span></span></div>`).join(''):'<p class="note pl-epv-none">No workstreams.</p>'}</details>`;};
  const pmno=e=>{const p=prjm.get(e.projectId);return p?(mNo(projShort(p))||mNo(p.name)):null;},pord=new Map(pl.epics.map((e,i)=>[e.id,i])),byMeas=(a,b)=>mCmp(pmno(a),pmno(b))||prank(a)-prank(b)||(pord.get(a.id)??1e9)-(pord.get(b.id)??1e9); // ties keep the order the user set in the planner
  const epvBase=RS.epics?rsort('epics',epics):epics.slice().sort(byMeas),gmin=new Map();
  if(gfn)epvBase.forEach(e=>{const k=gfn(e),n=pmno(e);if(!gmin.has(k)||mCmp(n,gmin.get(k))<0)gmin.set(k,n);});
  const byMeasGrp=['outcome','project'].includes(F.group),epvList=gfn?epvBase.slice().sort((a,b)=>{const ka=gfn(a),kb=gfn(b);return (byMeasGrp&&ka!==kb?mCmp(gmin.get(ka),gmin.get(kb)):0)||String(ka).localeCompare(String(kb),undefined,{numeric:true})||(RS.epics?0:byMeas(a,b));}):epvBase;
  { // Prev/Next in the full screen epic view: outcome by outcome (same order as Epic review grouped by Outcome), each outcome first, then its epics
    const ok=GF.outcome,om=new Map();epvBase.forEach(e=>{const k=ok(e),n=pmno(e);if(!om.has(k)||mCmp(n,om.get(k))<0)om.set(k,n);});
    const ord=epvBase.slice().sort((a,b)=>{const ka=ok(a),kb=ok(b);return ka===kb?(RS.epics?0:byMeas(a,b)):mCmp(om.get(ka),om.get(kb))||String(ka).localeCompare(String(kb),undefined,{numeric:true});}),g=new Map();
    ord.forEach(e=>{const k=ok(e);if(!g.has(k))g.set(k,[]);g.get(k).push(e.id);});P.oseq=[...g].flatMap(([k,ids])=>[{o:k,ids},...ids.map(id=>({e:id,o:k}))]);}
  const epvAbl=gfn?epvList:epvList.filter(e=>e.line==='ABL'),epvBtl=gfn?[]:epvList.filter(e=>e.line!=='ABL'),btlOf=e=>e.workstreams.reduce((n,w)=>n+(Number(w.days)||0),0),btlPts=epvBtl.reduce((n,e)=>n+btlOf(e),0);
  const epvGrouped=()=>{const m=new Map();epvAbl.forEach(e=>{const k=gfn(e);if(!m.has(k))m.set(k,[]);m.get(k).push(e);});return [...m].map(([k,es])=>`<details class="pl-epv-grp" data-gk="${esc(k)}"${dop('g:'+(F.group||'')+':'+k,false)}><summary class="pl-grp-h pl-epv-g"><b class="pl-epv-gt">${esc(k)}</b>${F.group==='outcome'?[...new Map(es.map(e=>prjm.get(e.projectId)).filter(Boolean).map(p=>[projShort(p),p])).entries()].map(([m,p])=>`<em class="pl-epv-gm" tabindex="0" data-tip-meas="${esc(p.id)}">${esc(m)}</em>`).join(''):''}<small>${es.length} epic${es.length===1?'':'s'} · ${fmt(es.reduce((n,e)=>n+epicDays(e),0))} pts</small></summary><div class="pl-epv-gb">${es.map(epvRow).join('')}</div></details>`).join('');};
  const epvBody=(gfn?epvGrouped():epvAbl.map(epvRow).join('')||(epvBtl.length?'<p class="note">No above-the-line epics match the filters.</p>':'<p class="note">No epics match the filters.</p>'))+
    (epvBtl.length?`<div class="pl-grp-h pl-epv-g pl-epv-btlh">Below the line <small>${epvBtl.length} epic${epvBtl.length===1?'':'s'} · ${fmt(btlPts)} pts · not counted in the payload</small></div><div class="pl-epv-btl">${epvBtl.map(epvRow).join('')}</div>`:'');
  const EPVC=[['theme','Theme'],['pri','Priority'],['line','ATL/BTL'],['owner','Owner(s)'],['status','Status'],['pts','Points']],EPVW={theme:'minmax(90px,1fr)',pri:'70px',line:'72px',owner:'minmax(120px,1.4fr)',status:'92px',pts:'70px'};
  if(!P.epvHide){try{P.epvHide=JSON.parse(localStorage.getItem('ri-epv-hide')||'[]');}catch(_){P.epvHide=[];}}
  const epvHide=new Set(P.epvHide),epvCols='minmax(260px,4fr) '+EPVC.filter(c=>!epvHide.has(c[0])).map(c=>EPVW[c[0]]).join(' ')+' 112px',epvCls=EPVC.map((c,i)=>epvHide.has(c[0])?' hc-'+(i+2):'').join('');
  const epvCm=`<span class="pl-epv-cm"><button type="button" class="text-button" data-epvcm aria-expanded="${!!P.epvCmOpen}">Columns</button><span class="pl-epv-cmp" role="group" aria-label="Columns shown"${P.epvCmOpen?'':' hidden'}>${EPVC.map(c=>`<label><input type="checkbox" data-epvc="${c[0]}"${epvHide.has(c[0])?'':' checked'}> ${c[1]}</label>`).join('')}</span></span>`;
  const epicsHtml=`<section class="pl-card pl-epv${epvCls}" style="--epvcols:${epvCols}"><h3>${icon('stack','violet')} Epic review <small>${ablN} above the line · ${fmt(tot)} ABL pts${epics.length>ablN?` · ${epics.length-ablN} below the line · ${fmt(r2(epics.filter(e=>e.line!=='ABL').reduce((n,e)=>n+e.workstreams.reduce((m,w)=>m+(Number(w.days)||0),0),0)))} BTL pts`:''}</small><span class="pl-ev-ctl">${epvCm}<button type="button" class="text-button" data-evall="1">Expand all</button><button type="button" class="text-button" data-evall="0">Collapse all</button></span></h3><p class="note">Click an epic to expand its workstreams; ⤢ opens the epic full screen. Use the filters and Group by above to narrow the list.</p><div class="pl-epv-h"><span aria-sort="${rsAria('epics','title')}">${rsBtn('epics','title','Title / workstream')}</span><span aria-sort="${rsAria('epics','theme')}">${rsBtn('epics','theme','Theme')}</span><span aria-sort="${rsAria('epics','pri')}">${rsBtn('epics','pri','Priority')}</span><span>ATL/BTL</span><span aria-sort="${rsAria('epics','owner')}">${rsBtn('epics','owner','Owner(s)')}</span><span aria-sort="${rsAria('epics','status')}">${rsBtn('epics','status','Status')}</span><span aria-sort="${rsAria('epics','pts')}">${rsBtn('epics','pts','Points')}</span><span></span></div>${epvBody}</section>`;
  const bodies={epics:epicsHtml,overview:`${stripH}<div class="pl-rps-top">${donut}${prio}</div>`,board:boardHtml,saved:savedHtml,eng:engHtml};
  el.innerHTML=`<div class="pl-rv-bar">${nav}${headline}</div>`+(rv==='board'||rv==='saved'?(activeF?'<p class="note pl-rf-held">Filters from other tabs are still applied here. <button type="button" class="text-button" data-rf-clear>Clear them</button></p>':''):fbar)+`<div class="pl-rv-body">${bodies[rv]}</div>`;
  el.querySelectorAll('.pl-rfbar select').forEach(x=>H.customSelect(x));if(window.PlCf)PlCf.apply(el);
  if(rv==='eng'&&P.evFocus!=null){const f=[...el.querySelectorAll('[data-ev]')].find(n=>n.dataset.ev===String(P.evFocus));P.evFocus=null;if(f)f.scrollIntoView({block:'start'});}
  if(!el.dataset.board){el.dataset.board='1';let drag=null;
    const clr=()=>el.querySelectorAll('.pl-br-over').forEach(x=>x.classList.remove('pl-br-over'));
    el.addEventListener('dragstart',ev=>{const r=ev.target.closest&&ev.target.closest('.pl-br');if(!r)return;drag=r.dataset.be;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',drag);r.classList.add('pl-br-drag');});
    let bfrom=null;const bclr=()=>el.querySelectorAll('.pl-bh-over').forEach(x=>x.classList.remove('pl-bh-over'));
    el.addEventListener('dragstart',ev=>{const h=ev.target.closest&&ev.target.closest('[data-bcol]');if(!h)return;bfrom=h.dataset.bcol;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',bfrom);});
    el.addEventListener('dragover',ev=>{const h=ev.target.closest&&ev.target.closest('[data-bcol]');if(!bfrom||!h)return;ev.preventDefault();bclr();if(h.dataset.bcol!==bfrom)h.classList.add('pl-bh-over');});
    el.addEventListener('drop',ev=>{const h=ev.target.closest&&ev.target.closest('[data-bcol]');if(!bfrom||!h)return;ev.preventDefault();const to=h.dataset.bcol,l=boardCols([...el.querySelectorAll('[data-bcol]')].map(x=>x.dataset.bcol)),f=bfrom;bfrom=null;bclr();if(to===f)return;l.splice(l.indexOf(f),1);l.splice(l.indexOf(to),0,f);setBoardCols(l);drawRps();});
    el.addEventListener('dragend',()=>{bfrom=null;bclr();drag=null;clr();el.querySelectorAll('.pl-br-drag').forEach(x=>x.classList.remove('pl-br-drag'));});
    el.addEventListener('dragover',ev=>{const r=ev.target.closest&&ev.target.closest('.pl-br');if(!drag||!r||r.dataset.be===drag)return;const d=findE(drag),t=findE(r.dataset.be);if(!d||!t||(d.line==='ABL')!==(t.line==='ABL'))return;ev.preventDefault();clr();r.classList.add('pl-br-over');});
    el.addEventListener('drop',ev=>{const r=ev.target.closest&&ev.target.closest('.pl-br');if(!drag||!r)return;ev.preventDefault();const d=findE(drag),t=findE(r.dataset.be);drag=null;clr();if(!d||!t||d===t||(d.line==='ABL')!==(t.line==='ABL'))return;
      d.priority=t.priority==null?0:t.priority;const a=P.plan.epics;a.splice(a.indexOf(d),1);a.splice(a.indexOf(t),0,d);queueSave();drawKeep();});
    el.addEventListener('click',ev=>{const fb=ev.target.closest&&ev.target.closest('[data-rfpop]');if(fb){P.rfPop=!P.rfPop;const p=fb.nextElementSibling;if(p)p.hidden=!P.rfPop;fb.setAttribute('aria-expanded',String(!!P.rfPop));return;}});
    document.addEventListener('mousedown',ev=>{if(!P.rfPop||!ev.target.closest)return;if(ev.target.closest('.pl-rf-fm')||ev.target.closest('.cs-menu'))return;P.rfPop=false;el.querySelectorAll('.pl-rf-pop').forEach(p=>p.hidden=true);el.querySelectorAll('[data-rfpop]').forEach(b=>b.setAttribute('aria-expanded','false'));});
    document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&P.rfPop){P.rfPop=false;el.querySelectorAll('.pl-rf-pop').forEach(p=>p.hidden=true);}});
    el.addEventListener('click',ev=>{const b=ev.target.closest&&ev.target.closest('[data-rsort]');if(!b)return;const [t,k]=b.dataset.rsort.split(':'),c=(P.rs||(P.rs={}))[t];if(!c||c.k!==k)P.rs[t]={k,dir:'asc'};else if(c.dir==='asc')c.dir='desc';else delete P.rs[t];drawRps();});
    el.addEventListener('toggle',ev=>{const d=ev.target;if(!d.matches||!d.matches('details[data-ok]'))return;(P.rvOpen||(P.rvOpen=new Map())).set(d.dataset.ok,d.open);},true);
    el.addEventListener('change',ev=>{const cc=ev.target.closest&&ev.target.closest('input[data-epvc]');if(cc){const h=new Set(P.epvHide);cc.checked?h.delete(cc.dataset.epvc):h.add(cc.dataset.epvc);P.epvHide=[...h];try{localStorage.setItem('ri-epv-hide',JSON.stringify(P.epvHide));}catch(_){}P.epvCmOpen=true;drawRps();return;}const s=ev.target.closest&&ev.target.closest('select[data-rf]');if(s){P.rf[s.dataset.rf]=s.value;drawRps();return;}});
    el.addEventListener('input',ev=>{const s=ev.target.closest&&ev.target.closest('input[data-rf]');if(!s)return;P.rf.q=s.value;clearTimeout(P.rft);P.rft=setTimeout(()=>{drawRps();const n=el.querySelector('input[data-rf="q"]');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length);}},250);});
    el.addEventListener('change',ev=>{const sel=ev.target.closest&&ev.target.closest('[data-bpri]');if(!sel)return;const e=findE(sel.dataset.bpri);if(!e)return;e.priority=Math.max(0,Math.round(Number(sel.value)||0));queueSave();drawKeep();});}
}
function openRps(k,opener){
  const pl=P.plan,prj=new Map(pl.projects.map(p=>[p.id,p]));let title,list;
  if(k.startsWith('o:')){openOutcome(k.slice(2),opener);return;}
  if(k.startsWith('e:')){const e=findE(k.slice(2));if(!e)return;
    openModal(e.name||'(unnamed epic)',`${e.smartGoal?`<p class="pl-mo-goal"><b>SMART goal</b>${esc(e.smartGoal)}</p>`:`<p class="pl-mo-goal"><b>SMART goal</b><em class="pl-ls-sg pl-ls-sgm" data-sg-miss="${esc(e.id)}" role="button" tabindex="0">◎ SMART goal missing — add it in the planner</em></p>`}<div class="pl-mo-chips"><span class="pl-mo-c t">${esc(epicTheme(e))}</span><span class="pl-mo-c p">P${esc(e.priority==null?0:e.priority)}</span><span class="pl-mo-c ${e.line==='ABL'?'a':'b'}" title="${e.line==='ABL'?'Above the line':'Below the line'}">${e.line==='ABL'?'ATL':'BTL'} · ${fmt(epicDays(e))}d</span><span class="pl-mo-c">${esc((prj.get(e.projectId)||{}).name||'—')}</span><span class="pl-mo-c">${fmt(epicDays(e))} pts</span><span class="pl-mo-c">${e.workstreams.length} workstream${e.workstreams.length===1?'':'s'}</span></div><div class="pl-mo-scroll"><table class="pl-rps-t pl-rps-m"><thead><tr><th>Workstream</th><th>Priority</th><th>Engineers</th><th>Sprint</th><th>Status</th><th>ATL/BTL</th><th class="num">Days</th></tr></thead><tbody>${e.workstreams.map(w=>`<tr class="${w.flag==='new'?'pl-ws-new':w.flag==='changed'?'pl-ws-chg':''}"><td>${esc(w.name||'(unnamed)')}${w.flag==='new'?' <em class="pl-rv-tag new">New</em>':w.flag==='changed'?' <em class="pl-rv-tag upd">Changed</em>':''}</td><td><span class="pl-mo-c p">P${esc(w.priority==null?0:w.priority)}</span></td><td>${wsNames(w).map(n=>`<span class="pl-mo-c">${esc(n)}</span>`).join(' ')||'—'}</td><td>${esc(w.sprint||'—')}</td><td>${esc(w.status||'—')}</td><td><span class="pl-ls-l ${e.line==='ABL'?'a':'b'}">${e.line==='ABL'?'ATL':'BTL'}</span></td><td class="num">${fmt(w.days||0)}</td></tr>`).join('')||'<tr><td colspan="7" class="note">No workstreams yet.</td></tr>'}</tbody></table></div>`,opener,true);oseqNav('e:'+e.id,opener);return;}
  if(k==='abl'){title='Total payload (ABL)';list=pl.epics.filter(e=>e.line==='ABL');}
  else if(k==='btl'){title='BTL effort';list=pl.epics.filter(e=>e.line!=='ABL');}
  else if(k[0]==='p'){title=(k[1]==='3'?'P3+':'P'+k[1])+' epics';list=pl.epics.filter(e=>bucketOf(e)===Number(k[1]));}
  else{const t=k.slice(2);title='Theme: '+t;list=pl.epics.filter(e=>e.line==='ABL'&&epicTheme(e)===t);}
  list=[...list].sort((a,b)=>(a.priority==null?0:a.priority)-(b.priority==null?0:b.priority));
  const eng=e=>[...new Set(e.workstreams.flatMap(wsNames))].join(', ')||'—';
  const tp=r2(list.reduce((t,e)=>t+epicDays(e),0));
  const nA=list.filter(e=>e.line==='ABL').length,nB=list.length-nA,mx=Math.max(1,...list.map(epicDays)),pa=list.length?Math.round(nA/list.length*100):0;
  const ini=n=>String(n).split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
  const tile=(k,v,sub,cl='')=>`<div class="pl-ls-t ${cl}"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`;
  const row=e=>{const pj=prj.get(e.projectId)||{},sh=pj.name?projShort(pj):'',pn=pj.name?String(pj.name).replace(/^\s*[A-Za-z]{2,5}\s+M?\d+(?:\.\d+)+\s*[-–—:]\s*/,''):'',en=eng(e),d=epicDays(e),pr=e.priority==null?0:e.priority;
    return `<tr class="pl-ls-r ${e.line==='ABL'?'a':'b'}"><td><span class="pl-ls-p p${Math.min(pr,3)}">P${esc(pr)}</span></td><td class="pl-ls-e"><b>${esc(e.name||'(unnamed)')}</b>${e.smartGoal?`<em class="pl-ls-sg" data-tip-goal="${esc(e.id)}" tabindex="0" aria-label="Show SMART goal">◎ SMART goal</em>`:`<em class="pl-ls-sg pl-ls-sgm" data-sg-miss="${esc(e.id)}" role="button" tabindex="0" title="Go to this epic in the planner to add one">◎ SMART goal missing</em>`}</td><td class="pl-ls-pj">${sh?`<span class="pl-ls-code">${esc(sh)}</span>`:''}<span>${esc(pn||pj.name||'—')}</span></td><td><span class="pl-ls-rel">${esc(e.releaseName||'—')}</span></td><td><span class="pl-ls-l ${e.line==='ABL'?'a':'b'}">${esc(e.line)}</span></td><td class="pl-ls-en">${en==='—'?'—':en.split(', ').map(n=>`<span class="pl-ls-eng" title="${esc(n)}"><i>${esc(ini(n))}</i>${esc(n)}</span>`).join('')}</td><td class="pl-ls-d"><b>${fmt(d)}</b><span class="pl-ls-bar"><i style="width:${Math.max(4,Math.round(d/mx*100))}%"></i></span></td></tr>`;};
  openModal(title,list.length?`<div class="pl-ls-tiles">${tile('Epics',list.length,list.length===1?'in this view':'in this view')}${tile('Points',fmt(tp),'planned effort','pts')}${tile('Above the line',nA,pa+'% of epics','a')}${tile('Below the line',nB,(100-pa)+'% of epics','b')}<div class="pl-ls-split" role="img" aria-label="${nA} ABL, ${nB} BTL"><i class="a" style="width:${pa}%"></i><i class="b" style="width:${100-pa}%"></i></div></div><div class="pl-mo-scroll"><table class="pl-rps-t pl-rps-m pl-ls"><colgroup><col class="c-p"><col class="c-e"><col class="c-pj"><col class="c-rel"><col class="c-ln"><col class="c-en"><col class="c-d"></colgroup><thead><tr><th>P</th><th>Epic</th><th>Project</th><th>Release</th><th>ATL/BTL</th><th>Engineers</th><th>Days</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`:'<p class="note">No epics.</p>',opener,true);
}
function setTab(t){P.tab=t;const q=s=>P.el.querySelector(s);q('#pl-main').hidden=t!=='plan';q('#pl-rps').hidden=t!=='rps';P.el.querySelectorAll('[data-tab]').forEach(b=>{const on=b.dataset.tab===t;b.classList.toggle('on',on);b.setAttribute('aria-selected',on);});if(t==='rps')drawRps();}
const tone=pct=>pct>100?'over':pct>85?'warn':'ok';

// ── Persistence ─────────────────────────────────────────────────────────────
const stateText=()=>({idle:'',dirty:'Saving…',saving:'Saving…',saved:'✓ Saved '+P.stateAt,conflict:(P.clashTicks||0)>6?'Last edit not saved. <button type="button" class="text-button" data-reload title="Note your last edit, reload, then re-enter it. Everything saved earlier is kept.">Reload</button>':'Merging a teammate’s edit…',error:'Could not save. <button type="button" class="text-button" data-retry>Retry</button>'}[P.state]||'');
/** The save status lives in the top bar, just before the team dropdown. */
function stateEl(){let c=document.getElementById('pl-state');if(!c){const t=document.querySelector('.topbar-right .hub-team');if(!t)return null;c=document.createElement('span');c.id='pl-state';c.className='pl-state';c.setAttribute('role','status');c.setAttribute('aria-live','polite');t.parentNode.insertBefore(c,t);}return c;}
/** Header label next to the team picker: when the shared plan was last saved to GUS Apps; it flashes softly on each new save. */
function showSaved(d,flash){const n=document.getElementById('ri-saved');if(!n||!d)return;const t=new Date(d);if(isNaN(t))return;n.hidden=false;n.textContent='Saved '+t.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});n.title='Saved to GUS Apps '+t.toLocaleString();n.classList.remove('flash');if(flash){void n.offsetWidth;n.classList.add('flash');}}
function setState(s){P.state=s;if(s==='saved')P.clashTicks=0;try{syncCommitBtn();}catch(_){}if(s==='saved'){P.stateAt=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});showSaved(new Date(),true);}const c=stateEl();if(c){c.className='pl-state '+s;c.innerHTML=stateText();}if(P.gsPaint)P.gsPaint();if(s==='error'||s==='conflict'){clearTimeout(P.nfT);P.nfT=setTimeout(()=>{if(P.state==='error')notify('autosave','error','Plan not saved','Your last change is kept in this browser. Retry saves it again.');else if(P.state==='conflict'){const c=P.clash||{};notify('autosave','error',`${c.who||'A teammate'} edited the plan at the same time`,`${c.what?'Changed: '+c.what+'. ':''}Your edit is kept and merges on the next sync.`);}},15000);}else if(s==='saved'){clearTimeout(P.nfT);notify('autosave','ok');}}
// Auto-save: every edit is saved quietly in the background shortly after the last change, and a 2-minute heartbeat retries anything still unsaved.
const AUTOSAVE_MS=0,HEARTBEAT_MS=120000;
// Typing saves 1.5 s after the last keystroke; leaving the field (change/blur), any click-through action and leaving the tab save at once. Each save then syncs the changed epics and workstreams to GUS.
const TYPING_SAVE_MS=1500;
function queueSave(ms){setState('dirty');clearTimeout(P.timer);P.timer=setTimeout(()=>{if(P.plan&&P.el&&P.el.isConnected)flush(true);},typeof ms==='number'?ms:AUTOSAVE_MS);}
document.addEventListener('focusout',e=>{if(!P.plan||!P.el||!P.el.isConnected||P.state!=='dirty')return;const t=e.target;if(t&&t.closest&&(t.closest('.pl-grid,#pl-mb,.pl-card,[data-f],.pl-modal,.pl-acp,.pl-sgp,[role=dialog]')||t.matches('input,select,textarea,[contenteditable]')))queueSave(0);},true); // leaving any field (also in dialogs and pop-ups) saves at once; syncGus then pushes the saved epics, workstreams and projects to GUS
setInterval(()=>{if(P.plan&&P.el&&P.el.isConnected&&(P.state==='dirty'||P.state==='error'))flush(true);},HEARTBEAT_MS);
setInterval(()=>{if(!P.plan||!P.el||!P.el.isConnected||!/^(error|conflict)$/.test(P.state)||document.hidden||(window.apiRateLimited&&window.apiRateLimited()))return;if(Date.now()-(P.errAt||0)>=10000)flush(true);},5000); // a save that failed (GUS Apps slow or offline) is sent again by itself every 10 s; the edit stays in this browser meanwhile
/** Keep the dashboard current with GUS: a quiet two-way sync every minute while the planner is open and nothing is unsaved, and whenever the tab comes back into view. */
const AUTO_PULL_MS=300000; // background Pull from GUS at most every 5 minutes (it reads every epic; once a minute kept GUS Apps busy and rate limited)
const gusPoll=()=>{if(P.plan&&P.el&&P.el.isConnected&&P.state==='saved'&&!P.autoBusy&&!document.hidden&&!(window.apiRateLimited&&window.apiRateLimited())&&cadPullDue()&&!document.querySelector('.pl-modal,.nd-overlay')){P.autoBusy=true;P.autoPullAt=Date.now();P.cadPull=nextPullAt(Date.now()+1000);Promise.resolve(refreshFromGus(null,true)).catch(()=>{}).finally(()=>{P.autoBusy=false;});}};
setInterval(gusPoll,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(cadOf().pull&&Date.now()-(P.autoPullAt||0)>60000)P.cadPull=Date.now();setTimeout(gusPoll,500);}else if(P.plan&&/^(dirty|error)$/.test(P.state))flush(true).catch(()=>{});}); // leaving the tab saves at once
// Only warn when the plan really differs from what was last saved (a stale 'dirty'/'error' flag with nothing to lose must not block a reload); also push any pending save out now.
// Only a person's own edits warrant the "Reload site?" prompt: values the page fills in by itself on load (GUS sync, derived fields) are rebuilt on the next load, so they must not trigger it.
['input','change','drop','click','keydown'].forEach(t=>document.addEventListener(t,ev=>{if(ev.isTrusted&&P.el&&ev.target&&ev.target.closest&&ev.target.closest('#pl-planner,.pl-modal,.pl-pop,.pl-mspop'))P.userEdit=true;},true));
window.addEventListener('beforeunload',ev=>{if(!P.plan||!P.userEdit||!/^(dirty|saving|error)$/.test(P.state))return;let diff=true;try{diff=P.base==null||JSON.stringify(P.plan)!==P.base;}catch(_){}if(!diff)return;if(P.state!=='saving')try{flush(true);}catch(_){}ev.preventDefault();ev.returnValue='';});
// Edits to epics that exist in GUS are written through to GUS after each plan save (administrators only).
const gusProj=e=>((P.plan&&P.plan.projects||[]).find(p=>p.id===e.projectId)||{}).gusId||'';
// A BTL epic is not in its planned release in GUS: the dashboard keeps the release, GUS gets none, and switching back to ABL tags it again (r111).
const gusRel=e=>e.line==='BTL'?'':(e.releaseId||'');
// Planned effort sent to GUS (user, 11 Dec 2026): an ABL epic sends its ABL workstreams plus its ABL child items (hidden rows keep their days: in GUS the
// workstream they sit under usually has none), never BTL rows. The backend Save to GUS review (effortOf(e,false)) and hygiene count the same. A BTL epic keeps all its days.
const gusEff=e=>{const abl=e.line!=='BTL';return Math.round([...e.workstreams,...(e.subs||[])].filter(w=>!abl||(w.line||e.line)==='ABL').reduce((a,w)=>a+(Number(w.days)||0),0)*100)/100;};
const gusSnap=e=>({name:e.name||'',projectId:gusProj(e),leadId:(e.owners&&e.owners[0])||'',releaseId:gusRel(e),roles:Object.fromEntries(Object.keys(ROLES).map(k=>[k,(e.roles&&e.roles[k]&&e.roles[k].id)||''])),effort:gusEff(e),outcome:(e.outcome||'').trim(),doc:docOk(e.doc)?String(e.doc).trim():''});
// A teammate's edit that arrived by merge is synced to GUS by their browser: mark it as already sent here, so ten open copies do not all write it again.
function adoptGs(oldBase,mine,saved){try{if(!P.gsnap)snapGus();const ob=new Map(((oldBase&&oldBase.epics)||[]).map(e=>[e.id,e])),mm=new Map(((mine&&mine.epics)||[]).map(e=>[e.id,e]));
  for(const e of (saved.epics||[])){if(!e.gusId)continue;const b=ob.get(e.id),m=mm.get(e.id);if(!b||!m)continue;const bj=JSON.stringify(gusSnap(b)),sj=JSON.stringify(gusSnap(e));
    if(sj!==bj&&JSON.stringify(gusSnap(m))===bj&&P.gsnap.get(e.gusId)===bj)P.gsnap.set(e.gusId,sj);}}catch(_){}}
function snapGus(){P.gsnap=new Map((P.plan?P.plan.epics:[]).filter(e=>e.gusId).map(e=>[e.gusId,JSON.stringify(gusSnap(e))]));}
/** Move an epic to another project: the dashboard updates now; the GUS write happens in the background sync (workstreams, priority and engineers stay with the epic). */
function moveEpicDlg(id,opener){
  const e=findE(id),pl=P.plan;if(!e)return;
  const rows=pl.projects.filter(p=>p.id!==e.projectId).map(p=>{const dis=e.gusId&&!p.gusId;return `<button type="button" class="pl-mv-p" data-mv="${esc(p.id)}"${dis?' disabled title="This project is not in GUS yet, so a GUS epic cannot move there"':''}><b>${esc(p.name||'(unnamed project)')}</b><small>${p.gusId?'In GUS':'Draft'}${dis?' · unavailable':''}</small></button>`;}).join('');
  const el=openModal('Move epic to project',`<p class="note">“${esc(e.name||'(unnamed epic)')}” keeps its workstreams, priority and engineers.${e.gusId?' The new project is also written to GUS.':''}</p><div class="pl-mv-l">${rows||'<p class="note">No other projects.</p>'}</div><div class="nd-actions"><button type="button" class="button" data-close>Cancel</button></div>`,opener);
  el.addEventListener('click',ev=>{const b=ev.target.closest&&ev.target.closest('[data-mv]');if(!b||b.disabled)return;
    e.projectId=b.dataset.mv;collapsed().delete('p:'+e.projectId);try{localStorage.setItem(colKey(),JSON.stringify([...collapsed()]));}catch(_){}
    closeModal();drawKeep();queueSave();window.toast?.(`Moved to ${(pl.projects.find(p=>p.id===e.projectId)||{}).name||'project'}${e.gusId?'; updating GUS…':'.'}`,false);});
}
/** SMART goal popover on the epic row: drafts an executive-ready goal (GUS Apps AI from name, workstreams and GUS description), user edits and saves; saved to the plan and the top of the GUS epic description. */
/** Action Log: quick action items per epic (action, owner, ETA). Stored on the epic in the plan; one modal serves a single epic or all epics. */
const openActs=e=>(e.actions||[]).filter(a=>!a.done).length;
const actBtn=e=>{const all=(e.actions||[]).length,n=openActs(e),c=all-n,sum=all?`${n} open · ${c} closed`:'';return `<span class="pl-sgw pl-acw"><button type="button" class="pl-sg pl-ac${n?' has':all?' closed':''}" data-ac="${esc(e.id)}" aria-haspopup="dialog" aria-label="Action Log for ${esc(e.name)}${all?` (${sum})`:''}" title="${all?'Action Log: '+sum+' — click to review':'Action Log: add an action item'}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="12" height="14" rx="2"/><path d="M7.5 3.5V2.5h5v1M7.5 9.5l1.6 1.6 3.2-3.4M7.5 14h5"/></svg>${n?`<b class="pl-ac-n">${n}</b>`:all?'<b class="pl-ac-n ok">✓</b>':''}</button></span>`;};
const isoLocal=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
/** Today plus n working days (Mon–Fri) as YYYY-MM-DD: the default ETA of a new action item. */
const etaDefault=(n=3)=>{const d=new Date();while(n>0){d.setDate(d.getDate()+1);if(d.getDay()%6)n--;}return isoLocal(d);};
/** Small popover next to the epic's Action Log icon: a long action box, owner + ETA below it, and a ✓ to save. */
function actionPop(epicId,opener,editId){
  const e=findE(epicId);if(!e)return;document.querySelector('.pl-sgp')?.remove();
  const mem=allMem(),today=isoLocal(new Date());let ed=editId&&(e.actions||[]).find(x=>x.id===editId)||null,adding=!(e.actions||[]).length||!!ed;
  const pop=document.createElement('div');pop.className='pl-sgp pl-acp';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Action Log');
  const list=()=>{const it=(e.actions||[]).slice().sort((x,y)=>(x.done-y.done)||String(x.eta||'9999').localeCompare(String(y.eta||'9999')));
    return it.length?`<ul class="pl-acp-l">${it.map(a=>`<li class="${a.done?'done':''}${ed&&ed.id===a.id?' editing':''}${!a.done&&a.eta&&a.eta<today?' late':''}" data-aid="${esc(a.id)}"><input type="checkbox" data-al-x${a.done?' checked':''} aria-label="Done"><span class="pl-acp-t" data-al-edit title="Click to edit" tabindex="0">${esc(a.text)}</span><small>${esc(a.ownerName||'—')} · ${esc((a.eta||'—').slice(5))}</small><button type="button" class="pl-ib" data-al-del aria-label="Delete action item" title="Delete">×</button></li>`).join('')}</ul>`:'';};
  const paint=()=>{const own=ed?ed.ownerId:e.owners&&e.owners[0]||'';pop.innerHTML=`<div class="pl-acp-h"><div><b>Action Log</b><small>${esc(e.name||'(unnamed epic)')}</small></div><div class="pl-acp-hb">${adding?`<button type="button" class="pl-acp-ok" data-al-add aria-label="${ed?'Save changes':'Save action item'}" title="${ed?'Save changes':'Save'}">✓</button>`:'<button type="button" class="button small" data-al-new>+ Add</button>'}<button type="button" class="pl-acp-x" data-al-close aria-label="Close" title="Close">×</button></div></div>${list()||'<p class="pl-sgp-n">No action items yet.</p>'}${adding?`<div class="pl-acp-box"><input class="hub-inline pl-acp-t0" type="text" maxlength="300" data-al-t placeholder="Action item…" aria-label="Action item" value="${esc(ed?ed.text:'')}"><div class="pl-acp-r"><select class="hub-inline" data-al-o aria-label="Owner"><option value="">Owner</option>${mem.map(m=>`<option value="${esc(m.id)}"${m.id===own?' selected':''}>${esc(m.name)}</option>`).join('')}</select><input class="hub-inline" type="date" data-al-d value="${esc(ed?ed.eta:etaDefault())}" aria-label="ETA"></div>${ed?'<button type="button" class="text-button pl-acp-cx" data-al-cancel>Editing — cancel</button>':''}</div>`:''}`;const ti=pop.querySelector('[data-al-t]');if(ti)ti.focus();const l=pop.querySelector('.pl-acp-l');if(l)l.scrollTop=0;};
  H.popHost().appendChild(pop);paint();
  const r=opener.getBoundingClientRect(),w=Math.min(480,innerWidth-24);pop.style.width=w+'px';pop.style.left=Math.max(12,Math.min(r.left,innerWidth-w-12))+'px';pop.style.top=Math.min(r.bottom+8,Math.max(12,innerHeight-pop.offsetHeight-12))+'px';
  const close=()=>{pop.remove();document.removeEventListener('mousedown',away,true);document.removeEventListener('keydown',key,true);try{opener.focus();}catch(_){}draw();};
  const away=ev=>{if(!pop.contains(ev.target)&&!ev.target.closest('.pl-acw'))close();},key=ev=>{if(ev.key==='Escape'){ev.stopImmediatePropagation();ev.preventDefault();close();}};
  document.addEventListener('mousedown',away,true);document.addEventListener('keydown',key,true);
  const add=()=>{const ti=pop.querySelector('[data-al-t]');if(!ti)return;const tx=ti.value.replace(/\s+/g,' ').trim();if(!tx){ti.focus();return;}
    const oid=pop.querySelector('[data-al-o]').value,eta=pop.querySelector('[data-al-d]').value,ownerName=oid?memName(oid):'';
    if(ed)Object.assign(ed,{text:tx,ownerId:oid,ownerName,eta});else(e.actions||(e.actions=[])).push({id:uid('a'),text:tx,ownerId:oid,ownerName,eta,done:false});ed=null;adding=false;queueSave();paint();};
  pop.addEventListener('click',ev=>{const t=ev.target;
    if(t.closest('[data-al-add]'))return add();
    if(t.closest('[data-al-cancel]')){ed=null;adding=!(e.actions||[]).length;paint();return;}
    if(t.closest('[data-al-new]')){adding=true;paint();return;}
    if(t.closest('[data-al-close]')){close();return;}
    const li=t.closest('li[data-aid]');if(!li)return;const a=(e.actions||[]).find(x=>x.id===li.dataset.aid);if(!a)return;
    if(t.closest('[data-al-del]')){e.actions=e.actions.filter(x=>x!==a);if(ed===a)ed=null;if(!e.actions.length)adding=true;queueSave();paint();}
    else if(t.closest('[data-al-x]')){a.done=t.checked;queueSave();paint();}
    else if(t.closest('[data-al-edit]')){ed=a;adding=true;paint();}});
  pop.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.matches('[data-al-t],[data-al-d]')){ev.preventDefault();add();}else if(ev.key==='Enter'&&ev.target.matches('[data-al-edit]')){const a=(e.actions||[]).find(x=>x.id===ev.target.closest('li').dataset.aid);if(a){ed=a;adding=true;paint();}}});
}
/** Comments button: the epic's GUS Chatter thread, opened inline like the Action Log. Disabled until the epic exists in GUS. */
/** Technical document of an epic (r115.12): green doc with a tick opens the saved link; red doc with a cross asks for the link, saved to the epic Doc link and to GUS Google_Doc_URL__c. */
const docBtn=e=>docOk(e.doc)?`<span class="pl-docw"><a class="pl-doc ok" href="${esc(e.doc)}" target="_blank" rel="noopener" data-doc-open="${esc(e.id)}" title="Open the technical document" aria-label="Open the technical document for ${esc(e.name||'this epic')}"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M5 2.5h7l3.5 3.5v11.5H5z" fill="#2e844a"/><path d="M12 2.5V6h3.5" fill="#91db8b"/><path d="M7.6 11.6l1.8 1.8 3.4-3.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a><button type="button" class="pl-doc-ed" data-doc="${esc(e.id)}" aria-haspopup="dialog" title="Edit or remove the document link" aria-label="Edit or remove the technical document link for ${esc(e.name||'this epic')}"><svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 3.5l3 3L7 16H4v-3z"/></svg></button></span>`
  :`<button type="button" class="pl-doc no" data-doc="${esc(e.id)}" aria-haspopup="dialog" title="No technical document: add the link" aria-label="Add the technical document link for ${esc(e.name||'this epic')}"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M5 2.5h7l3.5 3.5v11.5H5z" fill="#c23934"/><path d="M12 2.5V6h3.5" fill="#fe9339"/><path d="M8 9.5l4 4M12 9.5l-4 4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
function openDocPop(e,anchor){document.querySelector('.pl-docpop')?.remove();const d=document.createElement('div');d.className='pl-docpop';d.setAttribute('role','dialog');d.setAttribute('aria-label','Technical document link');
  d.setAttribute('aria-modal','true');d.innerHTML=`<label>Technical document link<input type="url" placeholder="https://docs.google.com/document/d/..." maxlength="255" value="${esc(e.doc||'')}"></label><div class="pl-docpop-err" role="alert"></div><div class="pl-docpop-b">${docOk(e.doc)?'<button type="button" class="button" data-rm>Remove link</button>':''}<button type="button" class="button" data-x>Cancel</button><button type="button" class="button primary" data-ok>Save</button></div>`;
  document.body.appendChild(d);const r=anchor.getBoundingClientRect();d.style.top=Math.min(innerHeight-140,r.bottom+6)+'px';d.style.left=Math.max(8,Math.min(innerWidth-380,r.left-160))+'px';
  const inp=d.querySelector('input'),err=d.querySelector('.pl-docpop-err'),close=()=>{d.remove();document.removeEventListener('mousedown',out,true);anchor.focus?.();},out=ev=>{if(!d.contains(ev.target))close();};
  const ok=()=>{const u=inp.value.trim();if(!docOk(u)){err.textContent='Paste a full link starting with https://';inp.focus();return;}if(u.length>255){err.textContent='GUS allows at most 255 characters.';return;}
    e.doc=u;d.remove();document.removeEventListener('mousedown',out,true);cadMark&&cadMark(['e:'+e.id]);draw();queueSave();window.toast?.('Document link saved; sending to GUS.',false);};
  d.querySelector('[data-ok]').onclick=ok;d.querySelector('[data-x]').onclick=close;{const rm=d.querySelector('[data-rm]');if(rm)rm.onclick=()=>{e.doc='';d.remove();document.removeEventListener('mousedown',out,true);cadMark&&cadMark(['e:'+e.id]);draw();queueSave();window.toast?.('Document link removed; clearing it in GUS.',false);};}d.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.stopPropagation();close();return;}if(ev.key!=='Tab')return;const f=[...d.querySelectorAll('input,button')];const i=f.indexOf(document.activeElement);if(ev.shiftKey&&i<=0){ev.preventDefault();f[f.length-1].focus();}else if(!ev.shiftKey&&i===f.length-1){ev.preventDefault();f[0].focus();}});inp.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();ok();}else if(ev.key==='Escape'){ev.stopPropagation();close();}};
  setTimeout(()=>document.addEventListener('mousedown',out,true),0);inp.focus();}
const cmBtn=e=>{const n=P.chat&&P.chat.get(e.id)||0,ok=!!e.gusId;return `<span class="pl-sgw pl-cmw"><button type="button" class="pl-sg pl-cm${n?' has':''}" data-cm="${esc(e.id)}" aria-haspopup="dialog"${ok?'':' disabled'} aria-label="Comments for ${esc(e.name)}${n?` (${n})`:''}" title="${ok?'Comments: the GUS Chatter thread of this epic':'Comments need the epic to exist in GUS (create it first)'}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5z"/></svg>${n?`<b class="pl-ac-n">${n}</b>`:''}</button></span>`;};
const ago=iso=>{const t=Date.parse(iso);if(!t)return '';const m=Math.max(0,Math.round((Date.now()-t)/60000));if(m<1)return 'just now';if(m<60)return m+' min ago';const h=Math.round(m/60);if(h<24)return h+' h ago';const d=Math.round(h/24);return d<8?d+' d ago':new Date(t).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});};
function commentsPop(epicId,opener){
  const e=findE(epicId);if(!e||!e.gusId)return;document.querySelector('.pl-sgp')?.remove();
  const pop=document.createElement('div');pop.className='pl-sgp pl-acp pl-cmp';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Comments');
  let posts=null,err='',busy=false,replyTo=null,sug=[],sugAt=-1,seq=0;const mentions=new Map(); // name → id for the @mentions chosen in this draft
  const av=a=>a.photo?`<img class="pl-cm-av" src="${esc(a.photo)}" alt="" loading="lazy">`:`<span class="pl-cm-av">${esc((a.name||'?').split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase())}</span>`;
  const chip=v=>esc(v).replace(/@[A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*){0,2}/g,m=>`<span class="pl-cm-m">${m}</span>`),txt=ps=>ps.map(x=>x.t==='mention'?`<span class="pl-cm-m">${esc(x.v)}</span>`:x.t==='link'&&/^https?:/i.test(x.url||'')?`<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.v)}</a>`:chip(x.v)).join('').replace(/\n/g,'<br>');
  const one=(x,top)=>`<li class="${top?'pl-cm-p':'pl-cm-r'}" data-pid="${esc(x.id)}">${av(x.by)}<div><div class="pl-cm-h"><b>${esc(x.by.name)}</b><small>${esc(ago(x.at))}</small>${top?`<button type="button" class="pl-cm-rb" data-cm-reply="${esc(x.id)}">↩ Reply</button>`:''}</div><div class="pl-cm-t">${txt(x.parts)}</div></div></li>`;
  const thread=()=>err?`<p class="pl-sgp-n pl-cm-err">${esc(err)}</p>`:posts===null?'<p class="pl-sgp-n">Loading the GUS thread…</p>':posts.length?`<ul class="pl-cm-l">${posts.map(x=>one(x,true)+(x.replies||[]).map(y=>one(y,false)).join('')+(x.moreReplies?'<li class="pl-cm-more">More replies in GUS</li>':'')).join('')}</ul>`:'<p class="pl-sgp-n">No comments yet. Start the thread below.</p>';
  const paint=()=>{const keep=pop.querySelector('[data-cm-t]'),v=keep?keep.value:'',pos=keep?keep.selectionStart:0,had=document.activeElement===keep;
    pop.innerHTML=`<div class="pl-acp-h"><div><b>Comments · GUS Chatter</b><small class="pl-cm-ep" title="${esc(e.name||'')}">${esc(e.name||'(unnamed epic)')}</small></div><div class="pl-acp-hb"><button type="button" class="pl-acp-ok" data-cm-post aria-label="Post to GUS Chatter" title="Post to GUS Chatter (Ctrl/⌘+Enter)"${busy?' disabled':''}>${busy?'…':'✓'}</button><button type="button" class="pl-acp-x" data-cm-close aria-label="Close" title="Close">×</button></div></div>${thread()}<div class="pl-acp-box pl-cm-box">${replyTo?`<div class="pl-cm-rt">Replying to <b>${esc(replyTo.by.name)}</b> <button type="button" class="text-button" data-cm-rx>cancel</button></div>`:''}<textarea class="hub-inline" rows="2" maxlength="4000" data-cm-t placeholder="Comment to GUS… @ to mention" aria-label="Comment"></textarea><div class="pl-cm-sug" data-cm-sug hidden></div></div>`;
    const t=pop.querySelector('[data-cm-t]');t.value=v;if(had||!keep){t.focus();try{t.setSelectionRange(pos,pos);}catch(_){}}
    const l=pop.querySelector('.pl-cm-l');if(l)l.scrollTop=l.scrollHeight;place();};
  const place=()=>{const r=opener.getBoundingClientRect(),w=Math.min(760,Math.round(innerWidth*.62),innerWidth-24);pop.style.width=w+'px';pop.style.left=Math.max(12,Math.min(r.left,innerWidth-w-12))+'px';pop.style.top=Math.max(12,Math.min(r.bottom+8,innerHeight-pop.offsetHeight-12))+'px';};
  H.popHost().appendChild(pop);paint();
  const load=async()=>{const my=++seq;err='';try{const r=await call('epic-chat-read',{epicId:e.gusId});if(my!==seq)return;posts=r.posts||[];P.chat=P.chat||new Map();P.chat.set(e.id,posts.length);}catch(x){if(my!==seq)return;posts=posts||[];err='Could not read the GUS thread: '+x.message;}paint();};
  load();
  const close=()=>{seq++;pop.remove();document.removeEventListener('mousedown',away,true);document.removeEventListener('keydown',key,true);try{opener.focus();}catch(_){}draw();};
  const away=ev=>{if(!pop.contains(ev.target)&&!ev.target.closest('.pl-cmw'))close();},key=ev=>{if(ev.key==='Escape'){ev.stopImmediatePropagation();ev.preventDefault();close();}};
  document.addEventListener('mousedown',away,true);document.addEventListener('keydown',key,true);
  const segments=text=>{const names=[...mentions.keys()].filter(n=>text.includes('@'+n)).sort((a,b)=>b.length-a.length);if(!names.length)return [{t:'text',v:text}];
    const re=new RegExp('@('+names.map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')','g'),out=[];let i=0,m;
    while((m=re.exec(text))){if(m.index>i)out.push({t:'text',v:text.slice(i,m.index)});out.push({t:'mention',id:mentions.get(m[1]),name:m[1]});i=m.index+m[0].length;}
    if(i<text.length)out.push({t:'text',v:text.slice(i)});return out;};
  const send=async()=>{const t=pop.querySelector('[data-cm-t]'),v=t.value.replace(/\s+$/,'');if(!v.trim()||busy){t.focus();return;}
    busy=true;paint();
    try{const r=await call('epic-chat-post',{teamId:H.team&&H.team.Id,epicId:e.gusId,segments:segments(v),replyTo:replyTo?replyTo.id:''});
      const had=mentions.size;pop.querySelector('[data-cm-t]').value='';mentions.clear();replyTo=null;busy=false;window.toast?.(r&&r.plain&&had?'Posted to GUS. In this session @mentions show as text and do not notify.':'Posted to the GUS Chatter feed of this epic.',false);await load();}
    catch(x){busy=false;paint();const t2=pop.querySelector('[data-cm-t]');t2.value=v;window.toast?.('GUS did not take the comment: '+x.message,true);}};
  let tm;const suggest=()=>{const t=pop.querySelector('[data-cm-t]'),box=pop.querySelector('[data-cm-sug]'),pre=t.value.slice(0,t.selectionStart),m=/(?:^|\s)@([^\s@][^@\n]{0,40})$/.exec(pre);clearTimeout(tm);
    if(!m||m[1].trim().length<2){box.hidden=true;sug=[];return;}const term=m[1].trim(),my=++seq;
    tm=setTimeout(async()=>{try{const r=await call('epic-chat-users',{q:term});if(my!==seq)return;sug=r.users||[];sugAt=sug.length?0:-1;
      box.hidden=!sug.length;box.innerHTML=sug.map((u,i)=>`<button type="button" class="pl-cm-u${i===0?' on':''}" data-cm-u="${i}">${H.avatarHtml?H.avatarHtml(u.id,u.name,20):''}<span>${esc(u.name)}</span><small>${esc(u.title)}</small></button>`).join('');box.dataset.term=term;}catch(_){box.hidden=true;}},220);};
  const pick=i=>{const u=sug[i],t=pop.querySelector('[data-cm-t]'),box=pop.querySelector('[data-cm-sug]');if(!u)return;const pos=t.selectionStart,pre=t.value.slice(0,pos),at=pre.lastIndexOf('@'+box.dataset.term);if(at<0)return;
    t.value=t.value.slice(0,at)+'@'+u.name+' '+t.value.slice(pos);mentions.set(u.name,u.id);const np=at+u.name.length+2;t.setSelectionRange(np,np);box.hidden=true;sug=[];t.focus();};
  pop.addEventListener('input',ev=>{if(ev.target.matches('[data-cm-t]'))suggest();});
  pop.addEventListener('click',ev=>{const t=ev.target;
    if(t.closest('[data-cm-post]'))return send();
    if(t.closest('[data-cm-close]'))return close();
    if(t.closest('[data-cm-rx]')){replyTo=null;paint();return;}
    const rb=t.closest('[data-cm-reply]');if(rb){replyTo=(posts||[]).find(x=>x.id===rb.dataset.cmReply)||null;paint();return;}
    const u=t.closest('[data-cm-u]');if(u)pick(+u.dataset.cmU);});
  pop.addEventListener('keydown',ev=>{if(!ev.target.matches('[data-cm-t]'))return;const box=pop.querySelector('[data-cm-sug]');
    if(!box.hidden&&sug.length){if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();sugAt=(sugAt+(ev.key==='ArrowDown'?1:-1)+sug.length)%sug.length;box.querySelectorAll('.pl-cm-u').forEach((b,i)=>b.classList.toggle('on',i===sugAt));return;}
      if(ev.key==='Enter'||ev.key==='Tab'){ev.preventDefault();pick(Math.max(sugAt,0));return;}if(ev.key==='Escape'){ev.stopPropagation();box.hidden=true;return;}}
    if(ev.key==='Enter'&&(ev.metaKey||ev.ctrlKey)){ev.preventDefault();send();}});
}
/** Hovering the Comments button previews the latest GUS Chatter messages; clicking opens the thread to post. */
let cmHov,cmTm,cmCard;
const cmHide=()=>{clearTimeout(cmTm);cmHov=null;if(cmCard){cmCard.remove();cmCard=null;}};
document.addEventListener('mouseover',ev=>{const b=ev.target.closest&&ev.target.closest('.pl-cm:not(:disabled)');
  if(!b){if(cmHov&&!(ev.target.closest&&ev.target.closest('.pl-cmh')))cmHide();return;}
  if(cmHov===b||document.querySelector('.pl-cmp'))return;cmHide();cmHov=b;
  cmTm=setTimeout(async()=>{const e=findE(b.dataset.cm);if(!e||!b.isConnected||cmHov!==b)return;
    const card=cmCard=document.createElement('div');card.className='pl-cmh';card.innerHTML='<small>Loading GUS comments…</small>';H.popHost().appendChild(card);
    const r=b.getBoundingClientRect();card.style.left=Math.max(12,Math.min(r.left,innerWidth-472))+'px';card.style.top=(r.bottom+6)+'px';
    try{const x=await call('epic-chat-read',{epicId:e.gusId});if(cmCard!==card)return;const all=(x.posts||[]).flatMap(p=>[p,...(p.replies||[])]).sort((a,c)=>String(a.at).localeCompare(String(c.at))).slice(-3);
      P.chat=P.chat||new Map();const n=(x.posts||[]).length;if(P.chat.get(e.id)!==n){P.chat.set(e.id,n);if(n&&!b.querySelector('.pl-ac-n')){b.classList.add('has');b.insertAdjacentHTML('beforeend',`<b class="pl-ac-n">${n}</b>`);}}
      card.innerHTML=all.length?all.map(m=>`<div class="pl-cmh-m"><b>${esc(m.by.name)}</b><small>${esc(ago(m.at))}</small><div>${esc(m.parts.map(q=>q.v).join('').slice(0,220))}</div></div>`).join('')+'<small class="pl-cmh-f">Click to open and reply</small>':'<small>No comments yet. Click to start the thread.</small>';}
    catch(x){if(cmCard===card)card.innerHTML=`<small>Could not read GUS: ${esc(x.message)}</small>`;}},400);});
document.addEventListener('click',ev=>{if(ev.target.closest&&ev.target.closest('.pl-cm'))cmHide();},true);
function openActionLog(epicId,opener){
  const pl=P.plan,today=isoLocal(new Date());
  const fmtD=d=>{if(!d)return '—';const x=new Date(d+'T00:00:00');return isNaN(x)?d:x.toLocaleDateString(undefined,{day:'numeric',month:'short'});};
  const body=()=>{const items=pl.epics.flatMap(e=>(e.actions||[]).map(a=>({e,a}))).sort((x,y)=>(x.a.done-y.a.done)||String(x.a.eta||'9999').localeCompare(String(y.a.eta||'9999')));
    const open=items.filter(x=>!x.a.done).length;
    return items.length?`<p class="note">${open} open · ${items.length-open} closed. Add an item with the <b>Action Log</b> icon on an epic row.</p><div class="pl-alg" role="list"><div class="pl-alg-h" aria-hidden="true"><span></span><span>Action item</span><span>Epic</span><span>Owner</span><span>ETA</span><span></span></div>${items.map(({e,a})=>`<div class="pl-alg-r${a.done?' done':''}${!a.done&&a.eta&&a.eta<today?' late':''}" role="listitem" data-ae="${esc(e.id)}" data-aid="${esc(a.id)}"><input type="checkbox" data-al-x${a.done?' checked':''} aria-label="Done"><span class="pl-alg-t" data-al-edit title="Click to edit" tabindex="0">${esc(a.text)}</span><span class="pl-alg-e" title="${esc(e.name)}">${esc(e.name||'(unnamed epic)')}</span><span class="pl-alg-o" title="${esc(a.ownerName||'No owner')}">${a.ownerId&&H.avatarHtml?H.avatarHtml(a.ownerId,a.ownerName,22):esc(a.ownerName?a.ownerName.split(/\s+/).map(w=>w[0]).join('').slice(0,2):'—')}</span><span class="pl-alg-d">${esc(fmtD(a.eta))}</span><button type="button" class="pl-ib" data-al-del aria-label="Delete action item" title="Delete">×</button></div>`).join('')}</div>`:'<p class="note">No action items yet. Use the Action Log icon on an epic row to add one.</p>';};
  const el=openModal('Action Log — all epics',body(),opener,true);el.querySelector('.pl-modal').classList.add('pl-modal-al');
  const paint=()=>{el.querySelector('#pl-mb').innerHTML=body();drawKeep();};
  el.addEventListener('click',ev=>{const t=ev.target,row=t.closest('[data-aid]');if(!row)return;const e=findE(row.dataset.ae),a=e&&(e.actions||[]).find(x=>x.id===row.dataset.aid);if(!a)return;
    if(t.closest('[data-al-del]')){e.actions=e.actions.filter(x=>x!==a);queueSave();paint();}
    else if(t.closest('[data-al-x]')){a.done=t.checked;queueSave();paint();}
    else if(t.closest('[data-al-edit]')){closeModal();drawKeep();const ic=P.el.querySelector(`.pl-ac[data-ac="${e.id}"]`),host=ic&&ic.closest('.pl-acw');if(host){host.scrollIntoView({block:'center'});actionPop(e.id,host,a.id);}}});
}
function outcomePop(id,opener){
  const e=findE(id);if(!e)return;document.querySelector('.pl-sgp')?.remove();
  const pop=document.createElement('div');pop.className='pl-sgp pl-ocp';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Outcome');
  pop.innerHTML=`<h4>Outcome <small>${esc(e.name||'(unnamed epic)')}</small></h4><textarea rows="6" maxlength="500" placeholder="The outcome this epic and its measure drive." aria-label="Outcome"></textarea><p class="pl-sgp-n">Saved in the plan and written at once as the first line of the GUS Epic Health Comments (Outcome: …).</p><div class="pl-sgp-a"><button type="button" class="button" data-ocp-x>Close</button>${e.outcome?'<button type="button" class="button" data-ocp-clear>Clear</button>':''}<button type="button" class="button primary" data-ocp-save>Save</button></div>`;
  H.popHost().appendChild(pop);
  const r=opener.getBoundingClientRect(),w=Math.min(460,innerWidth-24);pop.style.width=w+'px';pop.style.left=Math.max(12,Math.min(r.left,innerWidth-w-12))+'px';
  pop.style.top=Math.min(r.bottom+8,Math.max(12,innerHeight-pop.offsetHeight-12))+'px';
  const ta=pop.querySelector('textarea');ta.value=e.outcome||'';ta.focus();
  const close=()=>{pop.remove();document.removeEventListener('mousedown',away,true);document.removeEventListener('keydown',key,true);try{opener.focus();}catch(_){}};
  const away=ev=>{if(!pop.contains(ev.target)&&!ev.target.closest('.pl-ocw'))close();},key=ev=>{if(ev.key==='Escape'){ev.stopImmediatePropagation();ev.preventDefault();close();}};
  document.addEventListener('mousedown',away,true);document.addEventListener('keydown',key,true);
  const put=v=>{e.outcome=v;if(P.gsnap&&e.gusId)P.gsnap.delete(e.gusId);queueSave();window.toast?.(v?'Outcome saved to the plan and sent to the GUS Epic Health Comments.':'Outcome cleared; the Outcome line is removed from GUS.',false);close();drawKeep();};
  pop.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;
    if(b.matches('[data-ocp-x]'))close();
    else if(b.matches('[data-ocp-clear]'))put('');
    else if(b.matches('[data-ocp-save]'))put(ta.value.replace(/\s+/g,' ').trim());});
}
const SGTOK=new Map(); /* newest SMART goal save per epic: an older retry never overwrites it */
function smartGoalPop(id,opener,edit){
  const e=findE(id);if(!e)return;document.querySelector('.pl-sgp')?.remove();
  const pop=document.createElement('div');pop.className='pl-sgp';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','SMART goal');
  pop.innerHTML=`<h4>SMART goal <small>${esc(e.name||'(unnamed epic)')}</small></h4><textarea rows="4" maxlength="500" placeholder="One sentence: the change, its metric and target, and the deadline." aria-label="SMART goal" ${e.smartGoal&&!edit?' readonly':''}></textarea><p class="pl-sgp-n" role="status"></p><div class="pl-sgp-a"><button type="button" class="button" data-sgp-x>Close</button><button type="button" class="button" data-sgp-gen>${e.smartGoal?'Redraft':'Draft'}</button><button type="button" class="button" data-sgp-ed${e.smartGoal&&!edit?'':' hidden'}>✎ Edit</button><button type="button" class="button primary" data-sgp-save${e.smartGoal&&!edit?' hidden':''}>Save</button></div>`;
  H.popHost().appendChild(pop);
  const r=opener.getBoundingClientRect(),w=Math.min(420,innerWidth-24);pop.style.width=w+'px';pop.style.left=Math.max(12,Math.min(r.left,innerWidth-w-12))+'px';
  const ta=pop.querySelector('textarea'),note=pop.querySelector('.pl-sgp-n'),sv=pop.querySelector('[data-sgp-save]'),ed=pop.querySelector('[data-sgp-ed]'),gen=pop.querySelector('[data-sgp-gen]');
  const below=r.bottom+8;pop.style.top=Math.min(below,Math.max(12,innerHeight-pop.offsetHeight-12))+'px';
  const close=()=>{pop.remove();document.removeEventListener('mousedown',away,true);document.removeEventListener('keydown',key,true);try{opener.focus();}catch(_){}};
  const away=ev=>{if(!pop.contains(ev.target)&&!ev.target.closest('.pl-sgw'))close();},key=ev=>{if(ev.key==='Escape'){ev.stopImmediatePropagation();ev.preventDefault();close();}};
  document.addEventListener('mousedown',away,true);document.addEventListener('keydown',key,true);
  const editable=()=>{ta.readOnly=false;sv.hidden=false;ed.hidden=true;ta.focus();};
  const clean=t=>String(t||'').replace(/```[a-z]*/gi,'').replace(/\*\*|__/g,'').split(/\n\s*\n/)[0].replace(/^\s*(?:SMART\s+goal|goal)\s*[:\-–]\s*/i,'').replace(/^["'“”]+|["'“”]+$/g,'').replace(/\s+/g,' ').trim();
  const words=t=>t.split(/\s+/).filter(Boolean).length;
  const draft=async()=>{
    gen.disabled=sv.disabled=true;gen.textContent='Generating…';ta.value='';ta.readOnly=true;ta.placeholder='Generating…';pop.classList.add('pl-sgp-busy');note.textContent='Generating SMART goal from the epic name, workstreams and GUS description…';
    const pr=P.plan.projects.find(p=>p.id===e.projectId);
    try{const r=await call('plan-smart-goal-gen',{teamId:H.team.Id,epic:{name:e.name,gusId:e.gusId||'',release:e.releaseName||'',end:((P.refs&&P.refs.releases||[]).find(x=>x.id===e.releaseId)||{}).end||(P.plan.window&&P.plan.window.end)||'',project:pr&&pr.name||'',workstreams:e.workstreams.filter(x=>x.name&&x.name.trim()).map(x=>({name:x.name,days:x.days}))}});
      let ai=false;try{ai=typeof window.AppletAI?.complete==='function'&&window.AppletAI.isAvailable()===true;}catch(_){}
      if(!ai){note.textContent='GUS Apps AI is not available in this session, so no draft was made. Write the goal as one sentence: change, metric, deadline.';ta.readOnly=false;sv.hidden=false;ed.hidden=true;return;}
      let goal='',msg=r.prompt;
      for(let n=0;n<2&&!goal;n++){
        const ctl=new AbortController(),to=setTimeout(()=>ctl.abort(),60000);
        try{const out=await window.AppletAI.complete('release-summary',{message:msg,systemPromptOverride:r.system,signal:ctl.signal}),g=clean(out&&(out.text||out.answer||out.message));
          if(g&&words(g)<=r.maxWords+15&&words(g)>=8)goal=g;else msg=r.prompt+`\n\nYour previous reply was not one sentence of at most ${r.maxWords} words. Reply with the single sentence only.`;}
        finally{clearTimeout(to);}}
      if(!goal)throw Error('the AI reply was not a short single sentence; try Redraft');
      ta.value=goal;ta.readOnly=false;sv.hidden=false;ed.hidden=true;note.textContent=`${words(goal)} words (target ≤ ${r.maxWords})${r.descriptionUsed?' · used the GUS epic description':''} · Review, edit and Save.`;}
    catch(err){note.textContent='Could not draft: '+err.message;ta.readOnly=false;sv.hidden=false;ed.hidden=true;}
    finally{gen.disabled=sv.disabled=false;gen.textContent='Redraft';ta.placeholder='One sentence: the change, its metric and target, and the deadline.';pop.classList.remove('pl-sgp-busy');ta.focus();}};
  pop.addEventListener('click',async ev=>{const b=ev.target.closest('button');if(!b)return;
    if(b.matches('[data-sgp-x]'))close();
    else if(b.matches('[data-sgp-gen]'))draft();
    else if(b.matches('[data-sgp-ed]'))editable();
    else if(b.matches('[data-sgp-save]')){
      const g=ta.value.replace(/\r/g,'').split('\n').map(l=>l.replace(/[ \t]+/g,' ').trim()).filter(Boolean).join('\n');if(!g){note.textContent='Write or draft a goal first.';return;}
      sv.disabled=true;e.smartGoal=g;queueSave();
      /* The dialog closes at once; the GUS write runs in the background and is sent again (it is the same text, so a repeat is harmless) when the host cuts it off with 502/503/504. */
      if(e.gusId){const gid0=e.gusId,tok=(SGTOK.get(gid0)||0)+1;SGTOK.set(gid0,tok);SYNC.save++;syncBadge();
        (async()=>{let err;for(let n=0;n<4;n++){if(SGTOK.get(gid0)!==tok){err=null;break;}try{await call('plan-smart-goal-save',{teamId:H.team.Id,gusId:gid0,goal:g});err=null;break;}catch(x){err=x;if(!isSlow(x))break;await wait(600*(n+1));}}
          SYNC.save--;syncBadge();
          window.toast?.(err?'Saved in the plan, but GUS was not updated: '+err.message:'SMART goal saved to the plan and the GUS epic description.',!!err);})();}
      else window.toast?.('SMART goal saved to the plan; it is written to the GUS epic description when the epic is committed.',false);
      close();drawKeep();}});
  if(e.smartGoal){ta.value=e.smartGoal;if(edit)editable();}else draft();
}
const wsVals=w=>({name:(w.name||'').trim(),assigneeId:wsEngs(w)[0]||'',days:Number(w.days)||0});
/** The GUS story a workstream writes to: its planner story, or the GUS story it was pulled from (imported epics; r115.12). */
const wsGid=w=>(w&&(w.gusId||w.storyId))||'';
/** A workstream made from a GUS story holds GUS's values, so they are its baseline: a later dashboard edit is sent to GUS (r115.12). */
const wsBase=w=>(w.gb=wsVals(w),w);
/** A row pulled from GUS (story link, no planner story) has no gb until it is edited; its last GUS agreement is the gf mirror. Seed gb from it so an
 *  edit already saved on the dashboard is sent (r115.12). A difference that is only the "WS:"/punctuation form of the same name is not an edit. */
function seedStoryGb(w){if(!w||w.gb||w.gusId||!w.storyId||!w.gf||w.gf.bname==null)return false;const v=wsVals(w),nm=x=>String(x||'').replace(/^WS:\s*/i,'').replace(/\s+/g,' ').trim(),bn=nm(w.gf.bname),dn=nm(v.name);
  /* only a name edit is caught up: the same name (WS: prefix or spacing aside), or a title the dashboard clipped at 120 characters, is not an edit. Older owner and days
     differences are not sent unasked (owners were often planning picks while these rows were read-only, and days of a GUS-made story are its story points); a person can
     send them from Pull from GUS. Every edit made from now on is sent (the onInput/picker guards set gb before the edit). */
  w.gb={name:bn===dn||(dn.length>=110&&bn.startsWith(dn))?v.name:String(w.gf.bname).trim(),assigneeId:v.assigneeId,days:v.days};return true;}
/** Write dashboard edits of already-linked workstreams to their GUS stories; returns how many were updated. */
async function pushWsEdits(list){
  const pl=P.plan;if(!pl||!list.length)return 0;const todo=[];pl.epics.forEach(e=>e.workstreams.forEach(w=>{if(list.includes(w)&&wsGid(w)&&(w.name||'').trim())todo.push([e,w]);}));if(!todo.length)return 0;
  let sent=[];const vals=[];try{const r=await callSliced('plan-sync-workstreams',{teamId:H.team.Id,items:sent=todo.map(([e,w],i)=>{const v=vals[i]=wsVals(w),g=w.gb||{},o={gusId:wsGid(w)};if(v.name!==g.name)o.name=v.name;if(v.name!==g.name||v.days!==g.days)o.epicName=e.name||'';if(v.assigneeId!==g.assigneeId)o.assigneeId=v.assigneeId;if(v.days!==g.days)o.days=v.days;return o;})/* only the changed fields: a days change never sends the name (the server reads the story's own subject for its details), so it cannot rename the story (r115.11) */},'items',todo.length<=8?2:10,'save',SAVE_PAR);
    let ok=0;r.results.forEach((x,i)=>{if(x.ok){const w=todo[i][1],g=w.gb||vals[i],o=sent[i];w.gb={name:'name' in o?o.name:g.name,assigneeId:'assigneeId' in o?o.assigneeId:g.assigneeId,days:'days' in o?o.days:g.days};ok++;}/* the baseline takes only what GUS accepted; an edit typed while the call ran stays pending */else window.toast?.(`GUS did not update workstream “${todo[i][1].name}”: ${x.err}`,true);});
    if(ok)window.toast?.(`Updated ${ok} workstream${ok>1?'s':''} in GUS.`,false);return ok;}
  catch(x){window.toast?.('GUS workstream update failed: '+x.message,true);return 0;}}
/** After a save: push workstream edits (name, owner, days) made since the last agreement with GUS. */
async function syncWsEdits(){
  const pl=P.plan;if(!pl||P.noGusSync)return;const list=[];
  pl.epics.forEach(e=>{if(e.gusId&&!e.foreign)e.workstreams.forEach(w=>{seedStoryGb(w);if(wsMineOk(w)&&wsGid(w)&&w.gb&&!sameJson(w.gb,wsVals(w)))list.push(w);});});
  if(list.length&&await pushWsEdits(list))queueSave();}
const sameJson=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
/** Pull the current GUS state of the plan's linked projects (title, method), epics (name, project, release) and workstreams (name, owner, days, new ones), show what differs, and apply only what the user ticks. GUS is the source of truth. */
/** GUS story status -> dashboard workstream status. */
const gStat=v=>{v=String(v||'').toLowerCase();return /^(closed|completed?|fixed|done|resolved)/.test(v)?'Completed':/^(in progress|ready for review|in review|pending release|qa in progress)/.test(v)?'In Progress':/^(waiting|on hold|blocked)/.test(v)?'On Hold':v?'Planned':'';};
/** GUS-only read fields (health, summary, dates...) are mirrored straight onto the dashboard record: nothing to review, nothing edited on the dashboard. Returns true when something changed. */
const gfDrop=(gf,drop)=>{if(drop)drop.forEach(k=>{delete gf[k];});return gf;};
const mirrorGf=(o,gf)=>{let d=false;const nv=Object.assign({},o.gf);for(const k of Object.keys(gf)){const v=String(gf[k]==null?'':gf[k]);if(nv[k]!==v){nv[k]=v;d=true;}}if(d)o.gf=nv;return d;};
/** Three-way rule for automatic pulls: a field is pulled only when GUS changed since the dashboard last saw it (baseline b<key> in gf) AND the dashboard value is still that baseline. Dashboard edits, pending or saved, are never overwritten. */
const flat0=v=>String(v||'').replace(/^\s*SMART Goal:\s*/i,'').replace(/\s+/g,' ').trim();
const txt0=h=>{const d=document.createElement('div');d.innerHTML=String(h||'');return (d.textContent||'').replace(/\s+/g,' ').trim();};
/** Visible state of the GUS -> dashboard sync (running / last synced / failed), kept across redraws. */
const gsHtml=()=>{const g=P.gsync||{};const hm=g.at?g.at.replace(/:\d\d(?=\s|$)/,''):'';return g.s==='run'?`<span class="pl-gs-dot run"></span>Syncing…`:g.s==='err'?`<span class="pl-gs-dot err" title="GUS sync failed${g.at?' at '+g.at:''}"></span>Sync failed ${hm}`:g.at?`<span class="pl-gs-dot ok" title="Synced from GUS at ${g.at}${g.n?`, ${g.n} updated`:''}"></span>Synced ${hm}${g.n?` · ${g.n}`:''}`:'';};
const setGs=(s,n)=>{const g=P.gsync=Object.assign(P.gsync||{},{s});if(s!=='run'){g.t=Date.now();}if(s!=='run')g.at=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});if(n!=null)g.n=n;const el=document.getElementById('pl-gus-stat');if(el)el.innerHTML=gsHtml();};
/** Epic review deck: the template lives in deck.js; this only maps the plan to its data. */
/** Deck data for the planner. `live` (optional) is a read-only GUS reading laid over the display values; the plan itself is never changed by it. */
function planDeckData(scope,mode,live){
  const pl=P.plan;if(!pl)return null;
  const prj=new Map(pl.projects.map(p=>[p.id,p])),hid=new Set(pl.hiddenProjects||[]),only=scope==='summary'&&P.rvEpicIds?new Set(P.rvEpicIds):null,k15=v=>String(v||'').slice(0,15);
  const lv=new Map(((live&&live.epics)||[]).map(x=>[k15(x.id),x])),st=new Map();
  Object.values((live&&live.stories)||{}).forEach(a=>(a||[]).forEach(g=>st.set(k15(g.gusId),g)));
  const epics=pl.epics.filter(e=>!hid.has(e.projectId)&&(!only||only.has(e.id))).map(e=>{const p=prj.get(e.projectId),g=e.gf||{},x=e.gusId?lv.get(k15(e.gusId)):null,xg=(x&&x.gf)||{};
    return {id:e.id,gusId:e.gusId,name:(x&&x.name)||e.name,health:x?(xg.health||''):(g.health||''),owner:(e.ownerNames||[]).join(', '),points:epicDays(e),theme:e.theme||'',outcome:(e.outcome||'').trim(),line:e.line,priority:x&&x.priority!=null?x.priority:e.priority,
      project:p?projLabel(p):'',goal:flat0(x?(x.smartGoal||e.smartGoal):e.smartGoal)||txt0(e.description),start:x?(xg.start||''):(g.start||''),end:x?(xg.end||''):(g.end||''),
      workItems:(e.workstreams||[]).map(w=>{const sg=w.storyId?st.get(k15(w.storyId)):null;return {id:w.storyNo||'WS',url:w.storyId?H.GUS+'ADM_Work__c/'+w.storyId+'/view':'',name:w.name,subject:w.name,status:(sg&&sg.status)||w.status||'Planned',assignee:wsNames(w).join(', '),days:w.days||0};})};});
  // Presentation order: Project / Measure number ascending (M1.1.1, M1.1.3, M1.2.4 …), then the planner's own order; epics without a measure go last.
  {const pm=new Map(pl.projects.map(p=>[p.id,mNo(projShort(p))||mNo(p.name)])),ix=new Map(epics.map((e,i)=>[e,i])),byId=new Map(pl.epics.map(e=>[e.id,e]));epics.sort((a,b)=>mCmp(pm.get((byId.get(a.id)||{}).projectId),pm.get((byId.get(b.id)||{}).projectId))||ix.get(a)-ix.get(b));}
  const rel=[...pl.epics.reduce((m,e)=>e.releaseName?m.set(e.releaseName,(m.get(e.releaseName)||0)+1):m,new Map())].sort((a,b)=>b[1]-a[1])[0];
  return {team:H.team.Name,release:rel?rel[0]:'Release plan',start:(pl.window||{}).start,end:(pl.window||{}).end,gusUrl:H.GUS,epics,mode:mode==='review'?'review':'planning',group:P.view.group==='outcome'?'outcome':'',notes:{...((pl.deck||{}).notes||{})},asks:((pl.deck||{}).asks||[]).map(x=>({...x}))};
}
function presentPlan(act,scope,mode,btn){
  const pl=P.plan;if(!pl||!window.EpicDeck){window.toast?.('The presentation is not available yet.',true);return;}
  const data=planDeckData(scope,mode);
  if(!data.epics.length){window.toast?.('There are no epics to present.',true);return;}
  if(act==='download'){if(btn)btn.disabled=true;window.EpicDeck.download(data).then(n=>window.toast?.('Saved '+n,false)).catch(err=>window.toast?.(err.message,true)).finally(()=>{if(btn)btn.disabled=false;});}
  else window.EpicDeck.open(data,{api:(a,b)=>call(a,b||{}),
    // Refresh reads the linked epics from GUS (read-only) and redraws; it does not touch the plan, so nothing is overwritten.
    refresh:async()=>{const ids=data.epics.map(e=>e.gusId).filter(Boolean);let live=null;
      if(ids.length)live=await call('plan-refresh-epics',{teamId:H.team.Id,ids,projectIds:[]});
      const nd=planDeckData(scope,mode,live);nd.mode=undefined;return nd;},
    onChange:d=>{pl.deck={notes:{...(pl.deck||{}).notes,...d.notes},asks:d.asks};queueSave();}});
}
/** One workstream per GUS story per epic: copies that share a story id (from overlapping pulls, or a pull racing the create-in-GUS) are folded into the first. Returns how many were removed. */
function dedupeWs(pl){let n=0;const k=v=>String(v||'').slice(0,15);(pl&&pl.epics||[]).forEach(e=>{const seen=new Map(),keep=[];
  (e.workstreams||[]).forEach(w=>{const ids=[w.gusId,w.storyId].filter(Boolean).map(k);const hit=ids.map(i=>seen.get(i)).find(Boolean);
    if(hit){if(!hit.gusId&&w.gusId)hit.gusId=w.gusId;if(!hit.storyId&&w.storyId)hit.storyId=w.storyId;n++;return;}
    ids.forEach(i=>seen.set(i,w));keep.push(w);});
  if(keep.length!==(e.workstreams||[]).length)e.workstreams=keep;});return n;}
let pulling=null;
/** Pull reads GUS only after the dashboard's own waiting changes have been sent, so the dialog lists genuine GUS-side changes, not our backlog. */
async function gusFlushBeforePull(){if(!P.plan||P.noGusSync)return;try{adoptOrphanWs();for(let i=0;i<20&&cadRunning;i++)await wait(500);if(gusMine().length)await cadPush();for(let i=0;i<20&&cadRunning;i++)await wait(500);}catch(_){/* Pull still runs; anything unsent stays queued */}}
function refreshFromGus(btn,auto){if(pulling)return pulling; // a second pull while one is reading/reviewing would add every new story twice
  setGs('run');pulling=(async()=>{try{if(P.plan&&dedupeWs(P.plan))queueSave();P.pullFailed=0;await gusFlushBeforePull();await refreshFromGusRun(btn,auto);if(P.plan&&dedupeWs(P.plan)){queueSave();draw();}setGs(P.pullFailed?'err':'ok');}catch(e){setGs('err');throw e;}finally{pulling=null;}})();return pulling;}
/** What Pull from GUS can sync, per entity. `on` marks the critical fields proposed by default; the rest are offered but unticked. */
const SYNC_DEF={
  /* 4th item: 2 = an edit made on the dashboard is also sent to GUS (two-way); 1 = GUS to dashboard only; 0 = dashboard to GUS only (edits GUS). Shown beside each option. */
  p:{label:'Project',fields:[['pname','Title',1,1],['pmethod','V2MOM method',1,1],['pprog','Program',1,1],['pmove','Move into this team’s program',1,0],['plink','Link an unlinked project to its GUS project',1,1]]},
  e:{label:'Epic',fields:[['name','Name',1,2],['project','Project',1,2],['release','Planned release',1,2],['eowner','Owner (development lead)',1,2],...Object.keys(ROLES).map(k=>['erole_'+k,ROLES[k],1,2]),['epri','Priority',1,2],['esmart','SMART goal',0,2],['edesc','Description',0,2],['edoc','Technical document link',1,2],['etheme','Theme',1,1],['eeffort','Planned effort (days)',1,2]]},
  w:{label:'Workstreams (user stories)',fields:[['wname','Name',1,2],['wdays','Days / points',1,2],['wown','Owner',1,2],['wnew','New or linked workstreams',1,1],['wstat','Status',0,1]]}};
const SYNC_DIR={2:['both ways','Changes made on the dashboard are also sent to GUS, and changes made in GUS are pulled to the dashboard.'],1:['1-way, from GUS','Changes made in GUS are pulled to the dashboard. The dashboard never writes this field to GUS.'],0:['1-way, to GUS','Sent from the dashboard to GUS only when you tick it.']};
/** Identity fields that the dashboard already mirrors with GUS (edits go to GUS): a difference at first sight is a GUS change, so it is pulled. Other fields start from a quiet baseline. */
const IDENT=new Set(['pname','pmethod','name','project','release']);
// A linked project's title is read-only on the dashboard (renamed in GUS only), so GUS always wins; a stale baseline must never hide a rename.
const GUS_OWNED=new Set(['pname']);
/** Epic themes compare as a set: case, order and ',' or ';' separators do not matter. GUS may hold several; the dashboard keeps them as one text joined with ', '. */
const thKey=v=>String(Array.isArray(v)?v.join(','):v||'').split(/[,;]/).map(x=>x.trim().toLowerCase()).filter(Boolean).sort().join('|');
const SYNC_ALIAS={wnews:'wnew',wlink:'wnew',wmove:'wnew',wgone:'wnew'};
const syncSet=()=>{const saved=P.plan&&P.plan.syncFields,out=new Set();for(const k of Object.keys(SYNC_DEF))for(const [f,,on] of SYNC_DEF[k].fields)if(saved?(saved[k]||[]).includes(f):on)out.add(f);return out;};
/** Pull from GUS: first offers every GUS epic tagged to the planned release (any team, any program) that is not on the dashboard yet, as a tick list (all ticked); then the usual diff of what is already on the dashboard. */
async function pullEntry(btn){
  const pl=P.plan,k15=v=>String(v||'').slice(0,15),rid=k15(pl.window&&pl.window.releaseId);
  let list=[];btn.disabled=true;
  try{
    const r=await (async()=>{SYNC.pull++;syncBadge();try{return await gusEpicsAll();}finally{SYNC.pull--;syncBadge();}})(),inPlan=new Set(pl.epics.map(e=>k15(e.gusId)).filter(Boolean));
    list=(r.epics||[]).filter(g=>!inPlan.has(k15(g.id))&&(!rid||k15(g.releaseId)===rid));
  }catch(_){/* the normal pull below still works */}
  finally{btn.disabled=false;}
  if(!list.length)return syncFieldsDialog(btn);
  const byProj=new Map();list.forEach(g=>{const k=g.projectId||'';(byProj.get(k)||byProj.set(k,{name:g.projectName||'(no project in GUS)',items:[]}).get(k)).items.push(g);});
  const groups=[...byProj.values()].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  const relName=(list[0]&&list[0].releaseName)||'the planned release';
  const el=openModal('Pull from GUS: epics in '+relName,`<p class="note">These GUS epics are tagged to <b>${esc(relName)}</b> (any team, any program) and are not on the dashboard yet. Untick what you do not want. Their projects are brought in with them and their user stories become workstreams. Nothing is written to GUS.</p>
    <div class="pl-imp-bar"><b data-imp-n></b><button type="button" class="button small" data-imp-all>Select all</button><button type="button" class="button small" data-imp-none>Unselect all</button></div>
    <div class="pl-imp-list">${groups.map(gr=>`<fieldset class="pl-imp-g"><legend>${esc(gr.name)} <small>${gr.items.length} epic${gr.items.length===1?'':'s'}</small></legend>${gr.items.map(g=>`<label class="pl-imp-i"><input type="checkbox" data-imp="${esc(g.id)}" checked><span>${esc(g.name)}</span><small>${esc(g.leadName||'No owner')}${g.teamName?' · '+esc(g.teamName):''}</small></label>`).join('')}</fieldset>`).join('')}</div>
    <p class="pl-del-err" role="alert" hidden></p>
    <div class="nd-actions"><button type="button" class="button" data-skip>Skip, only sync what is on the dashboard</button><button type="button" class="button primary" data-impgo>Import</button></div>`,btn,true);
  const boxes=()=>[...el.querySelectorAll('[data-imp]')],go=el.querySelector('[data-impgo]'),err=el.querySelector('.pl-del-err');
  const sync=()=>{const n=boxes().filter(b=>b.checked).length;el.querySelector('[data-imp-n]').textContent=`${n} of ${list.length} selected`;go.textContent=n?`Import ${n} epic${n===1?'':'s'}`:'Import';go.disabled=!n;};
  el.addEventListener('change',e=>{if(e.target.matches('[data-imp]'))sync();});
  el.querySelector('[data-imp-all]').onclick=()=>{boxes().forEach(b=>b.checked=true);sync();};
  el.querySelector('[data-imp-none]').onclick=()=>{boxes().forEach(b=>b.checked=false);sync();};
  el.querySelector('[data-skip]').onclick=()=>{closeModal();syncFieldsDialog(btn);};
  sync();
  go.onclick=async()=>{
    const pick=new Set(boxes().filter(b=>b.checked).map(b=>b.dataset.imp)),chosen=list.filter(g=>pick.has(g.id));if(!chosen.length)return;
    go.disabled=true;err.hidden=true;let done=0,noStories=0,i=0;
    const one=async g=>{
      let pr=g.projectId?pl.projects.find(x=>x.gusId&&k15(x.gusId)===k15(g.projectId)):pl.projects.find(x=>!x.gusId&&!x.name&&x.short==='No project yet');
      // Epics with no project in GUS share one holding project (no name, so nothing is created in GUS for it); move each epic to a real project afterwards
      if(!pr){pr=g.projectId?{id:uid('p'),name:g.projectName||'GUS project',short:shortProj(g.projectName||''),theme:'',gusId:g.projectId,method:g.method||'',programId:g.programId||'',programName:g.programName||''}:{id:uid('p'),name:'',short:'No project yet',theme:'',gusId:'',method:'',programId:'',programName:''};pl.projects.push(pr);}
      const e=newEpic(pr.id);e.name=g.name;e.gusId=g.id;e.imported=true;e.foreign=!!(g.teamId&&k15(g.teamId)!==k15(H.team.Id));e.releaseId=g.releaseId;e.releaseName=g.releaseName;e.line='ABL';e.priority=g.priority!=null?g.priority:0;
      e.owners=g.leadId?[g.leadId]:[];e.ownerNames=g.leadId?[g.leadName]:[];e.roles=g.roles||{};e.theme=Array.isArray(g.themes)?g.themes.join(', ').slice(0,200):(e.theme||'');
      let stories=[];try{stories=((await call('plan-epic-stories',{teamId:H.team.Id,epicId:g.id})).stories)||[];}catch(_){}
      if(stories.length)e.workstreams=stories.map(x=>{const m=P.members.find(u=>k15(u.id)===k15(x.assigneeId));return wsBase({id:uid('w'),name:x.name,priority:e.priority,engId:m?m.id:'',engName:m?m.name:x.assigneeName,engIds:m?[m.id]:[],engNames:m?[m.name]:(x.assigneeName?[x.assigneeName]:[]),days:x.days,sprint:'',line:e.line,storyId:x.id,storyNo:x.no});});
      else{noStories++;e.workstreams=g.points>0?[{id:uid('w'),name:'Planned in GUS',priority:e.priority,engId:'',engName:'',engIds:[],engNames:[],days:g.points,sprint:'',line:e.line}]:[];}
      pl.epics.push(e);done++;go.textContent=`Importing ${done} of ${chosen.length}…`;
    };
    try{await Promise.all([0,1].map(async()=>{while(i<chosen.length)await one(chosen[i++]);}));}
    catch(x){err.textContent=String(x&&x.message||x)+` ${done} imported before the error.`;err.hidden=false;if(!done){go.disabled=false;return;}}
    closeModal();if(!P.gsnap)snapGus();pl.epics.forEach(e=>{if(e.gusId)P.gsnap.set(e.gusId,JSON.stringify(gusSnap(e)));});
    draw();queueSave();window.toast?.(`Imported ${done} epic${done===1?'':'s'} and their projects from GUS.${noStories?` ${noStories} had no user stories yet.`:''} Epics with no theme in GUS need one before Save to GUS.`,false);
  };
}
function syncFieldsDialog(btn){
  const cur=syncSet(),sec=(k,open)=>{const d=SYNC_DEF[k];const rows=d.fields.map(([f,l,,dr])=>{const [dt,dh]=SYNC_DIR[dr]||SYNC_DIR[1];return `<label class="pgs-f" title="${esc(dh)}"><input type="checkbox" data-sf="${k}:${f}"${cur.has(f)?' checked':''}><span>${esc(l)} <small class="pgs-d">(${dt})</small></span></label>`;}).join('');
    return k==='w'?`<details class="pgs-sec"${open?' open':''}><summary>${esc(d.label)} <small>(collapsed — expand to choose)</small></summary><div class="pgs-grid">${rows}</div></details>`:`<div class="pgs-sec"><h4>${esc(d.label)}</h4><div class="pgs-grid">${rows}</div></div>`;};
  const el=openModal('Pull from GUS — what to sync',`<p class="note">Only items already on the dashboard are checked, and only fields that changed in GUS are brought over. Critical fields are proposed; tick more if needed.</p>${sec('p')}${sec('e')}${sec('w')}<div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" data-sfgo>Continue</button></div>`,btn);
  el.querySelector('[data-sfgo]').onclick=()=>{const o={p:[],e:[],w:[]};el.querySelectorAll('[data-sf]:checked').forEach(x=>{const [k,f]=x.dataset.sf.split(':');o[k].push(f);});
    const prev=JSON.stringify(P.plan.syncFields||null);P.plan.syncFields=o;if(JSON.stringify(o)!==prev)queueSave();closeModal();refreshFromGus(btn,false);};
}
async function refreshFromGusRun(btn,auto){const hb=auto||!H.busy?null:H.busy('Reading the latest from GUS…');try{return await refreshFromGusRun0(btn,auto);}finally{if(hb)hb();}}
async function refreshFromGusRun0(btn,auto,dry){
  const pl=P.plan;if(!pl)return;const mine=pl.epics.filter(e=>e.gusId),gp=pl.projects.filter(p=>p.gusId);
  if(!mine.length&&!gp.length){if(!auto)window.toast?.('No projects or epics on the dashboard are linked to GUS yet.',false);return;}
  if(btn){btn.disabled=true;btn.dataset.t=btn.textContent;btn.textContent='Checking GUS…';}
  let r;try{r=await refreshChunked(mine.map(e=>e.gusId),gp.map(p=>p.gusId));const nf=(r.failedIds||[]).length;P.pullFailed=nf;if(nf){notify('pull','error','Pull from GUS: '+nf+' epic'+(nf>1?'s':'')+' could not be read',r.error,{ids:r.failedIds});if(!auto)window.toast?.('Pull from GUS read part of the plan: '+nf+' epic'+(nf>1?'s':'')+' could not be read (see Notifications & Sync).',true,{quiet:true});}else{notify('pull','ok','Pull from GUS finished');if(!auto)window.toast?.('Pull from GUS finished: review the changes.',false);}}catch(err){notify('pull','error','Pull from GUS failed',err.message,{ids:mine.map(e=>e.gusId)});if(!auto)window.toast?.('Could not read GUS: '+err.message,true,{quiet:true});return;}finally{if(btn){btn.disabled=false;btn.textContent=btn.dataset.t;}}
  const by=new Map((r.epics||[]).map(x=>[x.id,x])),gone=[],k15=v=>String(v||'').slice(0,15),unread=new Set((r.failedIds||[]).map(k15));
  // Technical document (r115.12): an epic with no link on the dashboard takes the GUS Google Doc link quietly, and the GUS snapshot records it so it is not sent back.
  if(!dry){if(!P.gsnap)snapGus();let dd=false;for(const e of mine){const g=by.get(e.gusId);if(!g||!docOk(g.docUrl)||docOk(e.doc))continue;e.doc=String(g.docUrl).trim();dd=true;
    try{const sn=JSON.parse(P.gsnap.get(e.gusId)||'null');if(sn){sn.doc=e.doc;P.gsnap.set(e.gusId,JSON.stringify(sn));}}catch(_){}}if(dd){draw();queueSave();}}
  let ch=[],gfDirty=false,docPend=null,kidMoved=false;const bq=[];const wb=(l,st,drop)=>mirrorGf(l,gfDrop({bname:st.name||'',bdays:String(st.days||0),bowner:k15(st.assigneeId),bstatus:gStat(st.status)},drop));
  // Project titles and methods (also for projects that have no epics yet).
  const gprj=new Map((r.projects||[]).map(x=>[k15(x.id),x]));
  (r.epics||[]).forEach(x=>{if(x.projectId&&!gprj.has(k15(x.projectId)))gprj.set(k15(x.projectId),{id:x.projectId,name:x.projectName,method:x.method});});
  for(const p of gp){const g=gprj.get(k15(p.gusId));if(!g)continue;
    if(g.gf&&mirrorGf(p,g.gf))gfDirty=true;
    if(g.name&&g.name!==p.name)ch.push({who:projLabel(p),p,f:'pname',label:'Project title',from:p.name||'—',to:g.name,g});
    if((g.method||'')!==(p.method||'')&&(g.method||p.method))ch.push({who:projLabel(p),p,f:'pmethod',label:'V2MOM method',from:p.method||'—',to:g.method||'—',g});
    if(g.programId&&k15(g.programId)!==k15(p.programId)&&!(g.programName&&g.programName===p.programName))ch.push({who:projLabel(p),p,f:g.inProgram===false?'pmove':'pprog',label:g.inProgram===false?'Move project to this team’s program (edits GUS)':'Program',from:p.programName||'—',to:g.programName||'—',g});}
  // Projects the team's epics use that sit in another program: link the epic's dashboard project and move it into the team's program (only on tick).
  for(const fp of (r.foreignProjects||[])){if(pl.projects.some(p=>p.gusId&&k15(p.gusId)===k15(fp.id)))continue;
    const ids=new Set((fp.epicIds||[]).map(k15)),ep=pl.epics.filter(e=>e.gusId&&ids.has(k15(e.gusId))),p=ep.map(e=>pl.projects.find(x=>x.id===e.projectId)).find(x=>x&&!x.gusId);
    if(p)ch.push({who:projLabel(p),p,f:'pmove',label:'Link to GUS project and move it to this team’s program (edits GUS)',from:(p.name||'—')+' (not linked)',to:fp.name+' · '+(fp.programName||'other program'),g:fp});}
  // Dashboard projects not linked to GUS yet: link them to the team-program project with the same name (or the only one that starts with it), so they get the GUS title and mapping.
  {const nz=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),taken=new Set(pl.projects.filter(p=>p.gusId).map(p=>k15(p.gusId))),refs=((P.refs&&P.refs.projects)||[]).filter(x=>!taken.has(k15(x.id)));
   for(const p of pl.projects){if(p.gusId)continue;const ks=[nz(p.name),nz(p.short)].filter(Boolean);if(!ks.length)continue;
     let hit=refs.filter(x=>ks.includes(nz(x.name)));if(hit.length!==1)hit=refs.filter(x=>ks.some(k=>nz(x.name).startsWith(k+' ')));
     if(hit.length===1){const g=hit[0];ch.push({who:projLabel(p),p,f:'plink',label:'Link to GUS project',from:(p.name||'—')+' (not linked)',to:g.name,g:{...g,name:g.name,method:g.method||'',programId:g.programId,programName:g.programName}});}}}
  // A story moved to another epic in GUS: its workstream moves with it (keeping its baseline and edits) instead of being added again and left behind on the old epic.
  const elsewhere=(e,id)=>{for(const o of pl.epics){if(o===e)continue;const w=o.workstreams.find(x=>(x.gusId&&k15(x.gusId)===k15(id))||(x.storyId&&k15(x.storyId)===k15(id)));if(w)return {o,w};}return null;};
  /* r115.22 (user, 10 Dec 2026): every story on the epic is a plan row and syncs both ways; a "WS:" story is a workstream, any other is a work item (w.wi). The kind follows GUS quietly, it is a label and never a change to approve. */
  const kindOf=(l,st)=>{if(dry)return;const wi=!!(st&&st.ws===false);if(!!l.wi!==wi){if(wi)l.wi=true;else delete l.wi;gfDirty=true;}},newLbl=st=>st&&st.ws===false?'New work item (GUS story)':'New workstream (GUS “WS:” story)';
  const addNew=(e,who,f,label,gw)=>{const m=elsewhere(e,gw.gusId);if(m&&m.o.gusId&&!m.o.foreign)ch.push({e,w:m.w,src:m.o,who,f:'wmove',label:'Workstream moved in GUS',from:(m.o.name||'(unnamed)')+' › '+(m.w.name||gw.name),to:(e.name||'(unnamed)')+' › '+(gw.name||m.w.name),gw});else ch.push({e,who,f,label,from:'—',to:gw.name,gw});};
  for(const e of mine){const g=by.get(e.gusId);if(!g){if(!unread.has(k15(e.gusId)))gone.push(e);continue;}
    /* r115.23 (user, 10 Dec 2026): a story linked under a workstream in GUS (a child item) is not a plan row. Its row moves quietly to e.subs: hidden from the grid,
       counts, capacity and exports but kept in the saved plan, and moved back if GUS unlinks it. A child story is never added. */
    const ofEpic=m=>(m&&(m[e.gusId]||m[Object.keys(m).find(k=>k15(k)===k15(e.gusId))||'']))||[],gAll=[...ofEpic(r.stories),...ofEpic(r.workstreams)];
    const kids=new Set(gAll.filter(x=>x.child&&x.ws===false).map(x=>k15(x.gusId))),rk=x=>k15(x.storyId||x.gusId),parOf=new Map(gAll.filter(x=>x.child&&x.parent).map(x=>[k15(x.gusId),k15(x.parent)]));
    if(!dry){if(kids.size){const out=e.workstreams.filter(x=>rk(x)&&kids.has(rk(x)));if(out.length){out.forEach(x=>{const i=e.workstreams.indexOf(x);x.after=i>0?e.workstreams[i-1].id:'^';});e.workstreams=e.workstreams.filter(x=>!out.includes(x));e.subs=(e.subs||[]).concat(out);gfDirty=true;kidMoved=true;}}
      if(r.childOk&&e.subs&&e.subs.length){const known=new Set(gAll.map(x=>k15(x.gusId))),back=e.subs.filter(x=>known.has(rk(x))&&!kids.has(rk(x)));
        if(back.length){back.forEach(x=>{const at=kidSlot(e,x.after);delete x.after;delete x.parent;if(at<0)e.workstreams.push(x);else e.workstreams.splice(at,0,x);});e.subs=e.subs.filter(x=>!back.includes(x));if(!e.subs.length)delete e.subs;gfDirty=true;kidMoved=true;}}
      // r115.27: remember the workstream each hidden child sits under in GUS, so it can be listed under that row
      if(r.childOk&&e.subs)for(const x of e.subs){const p=parOf.get(rk(x));if(p&&x.parent!==p){x.parent=p;gfDirty=true;kidMoved=true;}}}
    const cur=pl.projects.find(p=>p.id===e.projectId),pn=cur?cur.name:'—',rn=e.releaseName||(P.refs&&P.refs.releases.find(x=>x.id===e.releaseId)||{}).name||'—',who=e.name||'(unnamed)';
    if(g.gf&&mirrorGf(e,g.gf))gfDirty=true;
    if(g.name&&g.name!==e.name)ch.push({e,who,f:'name',label:'Epic name',from:e.name||'—',to:g.name,g});
    if(g.projectId&&gusProj(e)!==g.projectId)ch.push({e,who,f:'project',label:'Project',from:pn,to:g.projectName||'—',g});
    // BTL epics are not in a planned release in GUS: one GUS still has in a release is a difference (Dashboard → GUS removes it; GUS → Dashboard makes it ABL in that release).
    if(e.line==='BTL'){if(g.releaseId)ch.push({e,who,f:'release',btlTag:true,label:'Planned release (BTL epic still in it in GUS)',from:'BTL: not in a release',to:(g.releaseName||g.releaseId)+' (makes it ABL)',g});}
    else if((g.releaseId||'')!==(e.releaseId||''))ch.push({e,who,f:'release',label:'Release',from:rn,to:g.releaseName||'No release',g});
    if(g.roles)for(const k of Object.keys(ROLES)){const gr=g.roles[k],cr=(e.roles||{})[k];if(k15((gr||{}).id||'')!==k15((cr||{}).id||''))ch.push({e,who,f:'erole_'+k,label:ROLES[k],from:(cr&&(cr.name||memName(cr.id)))||'—',to:(gr&&gr.name)||'—',g});}
    {const le=((e.owners||[]).map(k15));if(g.leadId&&!le.includes(k15(g.leadId)))ch.push({e,who,f:'eowner',label:'Development Lead',from:(e.ownerNames&&e.ownerNames[0])||memName((e.owners||[])[0])||'—',to:g.leadName||g.leadId,g});
     if(g.priority!=null&&e.priority!==g.priority)ch.push({e,who,f:'epri',label:'Priority',from:e.priority==null?'—':'P'+e.priority,to:'P'+g.priority,g});
     const flat=v=>String(v||'').replace(/^\s*SMART Goal:\s*/i,'').replace(/\s+/g,' ').trim();
     if(flat(g.smartGoal)!==flat(e.smartGoal)&&(g.smartGoal||e.smartGoal))ch.push({e,who,f:'esmart',label:'SMART goal',from:flat(e.smartGoal)||'—',to:flat(g.smartGoal)||'—',g});
     const txt=h=>{const d=document.createElement('div');d.innerHTML=String(h||'');return (d.textContent||'').replace(/\s+/g,' ').trim();};
     if(e.description&&txt(e.description)!==txt(g.descriptionHtml))ch.push({e,who,f:'edesc',label:'Description',from:txt(e.description).slice(0,120)||'—',to:txt(g.descriptionHtml).slice(0,120)||'—',g});
     {const gd=docOk(g.docUrl)?String(g.docUrl).trim():'',dd=docOk(e.doc)?String(e.doc).trim():'';if(gd&&gd!==dd)ch.push({e,who,f:'edoc',label:'Technical document link',from:dd||'—',to:gd||'—',g});else if(!gd&&dd&&g.docUrl!==undefined&&!(docPend||(docPend=cadPending())).has(e.id)){let sn={};try{sn=JSON.parse((P.gsnap&&P.gsnap.get(e.gusId))||'{}');}catch(_){}if((e.gf&&e.gf.bdoc===dd)||sn.doc===dd)ch.push({e,who,f:'edoc',docGone:true,unsure:true,label:'Technical document link removed in GUS',from:dd,to:'— (removed in GUS)',g});}} /* GUS had the dashboard link (baseline or last agreed) and has none now: reported, never cleared or re-sent without a person (r115.14) */ /* the epic document link is compared like the other epic fields (r115.13) */
     /* r115.45: the themes GUS holds on the epic. A GUS epic with no theme (or a read that failed: themes undefined) never blanks the dashboard theme. */
     if(Array.isArray(g.themes)&&g.themes.length&&thKey(g.themes)!==thKey(e.theme))ch.push({e,who,f:'etheme',label:'Theme',from:String(e.theme||'').trim()||'—',to:g.themes.join(', '),g});
     /* r115.48: the epic's planned effort in GUS (Planned Story Points) against the days the dashboard sends (ABL workstreams + ABL child items). Nothing is applied by itself: a person picks the direction per row. */
     if(e.line==='ABL'&&!e.foreign&&g.points>0&&!(e.workstreams.length===1&&e.workstreams[0].name==='Planned in GUS'&&!e.workstreams[0].gusId&&!e.workstreams[0].storyId)&&Math.abs(gusEff(e)-g.points)>0.001)ch.push({e,who,f:'eeffort',label:'Planned effort (days)',from:String(gusEff(e)),to:String(g.points),g});
     const ph=e.workstreams.length===1&&e.workstreams[0].name==='Planned in GUS'&&!e.workstreams[0].gusId&&!e.workstreams[0].storyId?e.workstreams[0]:null;
     if(ph&&g.points>0&&Math.abs((Number(ph.days)||0)-g.points)>0.001)ch.push({e,w:ph,who,f:'wdays',label:'Epic estimate (days)',from:String(ph.days||0),to:String(g.points),gw:{days:g.points}});}
    // Imported epics: their GUS user stories are workstreams (edits sent to GUS, r115.12), compared by story.
    if(!fromPlanner(e)){const gs=(r.stories&&r.stories[e.gusId])||(r.stories&&r.stories[Object.keys(r.stories).find(k=>k15(k)===k15(e.gusId))||''])||[];
      if(gs.length){const seenS=new Set();
        const nn=v=>String(v||'').replace(/^WS:\s*/i,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
        for(const st of gs){if(kids.has(k15(st.gusId)))continue;let l=e.workstreams.find(x=>x.storyId&&k15(x.storyId)===k15(st.gusId))||e.workstreams.find(x=>!seenS.has(x)&&x.gusId&&k15(x.gusId)===k15(st.gusId));
          // Already on the dashboard without a story link (same story or same name): treat as existing, link it quietly, and only report real differences.
          if(!l){l=e.workstreams.find(x=>!seenS.has(x)&&!x.storyId&&!x.gusId&&nn(x.name)&&nn(x.name)===nn(st.name));}
          if(l&&!l.storyId&&!l.gusId)l.storyId=st.gusId;
          if(l){seenS.add(l);bq.push([l,st]);kindOf(l,st);const sw=who+' › '+(l.name||st.name),gw={...st,name:st.name,days:st.days,assigneeId:st.assigneeId,assigneeName:st.assigneeName};
            if(st.name&&st.name!==l.name)ch.push({e,w:l,who,f:'wname',label:'Workstream name',from:l.name||'—',to:st.name,gw});
            if(Math.abs((Number(l.days)||0)-st.days)>0.001)ch.push({e,w:l,who:sw,f:'wdays',label:'Workstream days',from:String(l.days||0),to:String(st.days),gw});
            const lo=wsNames(l).join(', ')||'—';if(st.assigneeName&&st.assigneeName!==lo&&!wsEngs(l).some(id=>k15(id)===k15(st.assigneeId)))ch.push({e,w:l,who:sw,f:'wown',label:'Workstream owner',from:lo,to:st.assigneeName,gw});
            {const gst=gStat(st.status);if(gst&&gst!==(l.status||''))ch.push({e,w:l,who:sw,f:'wstat',label:'Workstream status',from:l.status||'—',to:gst+' ('+st.status+')',gw:{...st,mapped:gst}});}}
          else addNew(e,who,'wnews',newLbl(st),st);}
        if(r.storiesOk&&gs.length<200)e.workstreams.filter(x=>(x.storyId||x.gusId)&&!seenS.has(x)&&!gs.some(st=>k15(st.gusId)===k15(x.storyId||x.gusId))).forEach(x=>ch.push({e,w:x,who,f:'wgone',label:'Workstream no longer on this epic in GUS',from:x.name||'workstream',to:'(removed from the dashboard)',gw:{}}));}
      continue;}
    // Workstreams: only epics created from the planner can be traced in GUS.
    const gws=(r.workstreams&&r.workstreams[e.gusId])||(r.workstreams&&r.workstreams[Object.keys(r.workstreams).find(k=>k15(k)===k15(e.gusId))||''])||[];
    const seen=new Set();
    for(const w of gws){if(kids.has(k15(w.gusId)))continue;const l=e.workstreams.find(x=>x.gusId&&k15(x.gusId)===k15(w.gusId));
      if(l){seen.add(l);kindOf(l,{ws:true});
        if(w.name&&w.name!==l.name)ch.push({e,w:l,who,f:'wname',label:'Workstream name',from:l.name||'—',to:w.name,gw:w});
        if(w.days>0&&Math.abs((Number(l.days)||0)-w.days)>0.001)ch.push({e,w:l,who:who+' › '+(l.name||w.name),f:'wdays',label:'Workstream days',from:String(l.days||0),to:String(w.days),gw:w});
        const lo=wsNames(l).join(', ')||'—';if(w.assigneeName&&w.assigneeName!==lo&&!wsEngs(l).some(id=>k15(id)===k15(w.assigneeId)))ch.push({e,w:l,who:who+' › '+(l.name||w.name),f:'wown',label:'Workstream owner',from:lo,to:w.assigneeName,gw:w});}
      else{const own=e.workstreams.find(x=>!x.gusId&&x.name&&x.name.trim().toLowerCase()===String(w.name).toLowerCase());
        if(own){seen.add(own);ch.push({e,w:own,who,f:'wlink',label:'Workstream',from:own.name+' (not linked)',to:w.name+' (link to GUS)',gw:w});}
        else addNew(e,who,'wnew','New workstream',w);}}
    {const gsAll=(r.stories&&(r.stories[e.gusId]||r.stories[Object.keys(r.stories).find(k=>k15(k)===k15(e.gusId))||'']))||[];if(r.wsOk&&r.storiesOk&&gws.length<200&&gsAll.length<200)e.workstreams.filter(x=>(x.gusId||x.storyId)&&!seen.has(x)&&!gsAll.some(st=>k15(st.gusId)===k15(x.gusId||x.storyId))).forEach(x=>ch.push({e,w:x,who,f:'wgone',label:'Workstream no longer on this epic in GUS',from:x.name||'workstream',to:'(removed from the dashboard)',gw:{}}));}
    // User stories filed directly in GUS on this epic are workstreams too (the "WS:" title prefix only marks the ones created from the dashboard): same delta rules.
    {const nn=v=>String(v||'').replace(/^WS:\s*/i,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),inWs=new Set(gws.map(w=>k15(w.gusId))),seenU=new Set();
     const gs=(r.stories&&(r.stories[e.gusId]||r.stories[Object.keys(r.stories).find(k=>k15(k)===k15(e.gusId))||'']))||[];
     for(const st of gs){if(inWs.has(k15(st.gusId))||kids.has(k15(st.gusId)))continue;
       let l=e.workstreams.find(x=>!seenU.has(x)&&((x.storyId&&k15(x.storyId)===k15(st.gusId))||(x.gusId&&k15(x.gusId)===k15(st.gusId))))||e.workstreams.find(x=>!seenU.has(x)&&!seen.has(x)&&!x.storyId&&!x.gusId&&nn(x.name)&&nn(x.name)===nn(st.name));
       if(l){seenU.add(l);bq.push([l,st]);kindOf(l,st);if(!l.storyId&&!l.gusId)l.storyId=st.gusId;
         if(l.storyId&&!l.gusId){const sw=who+' › '+(l.name||st.name),gw={...st};
           if(st.name&&st.name!==l.name)ch.push({e,w:l,who,f:'wname',label:'Workstream name',from:l.name||'—',to:st.name,gw});
           if(Math.abs((Number(l.days)||0)-st.days)>0.001)ch.push({e,w:l,who:sw,f:'wdays',label:'Workstream days',from:String(l.days||0),to:String(st.days),gw});
           const lo=wsNames(l).join(', ')||'—';if(st.assigneeName&&st.assigneeName!==lo&&!wsEngs(l).some(id=>k15(id)===k15(st.assigneeId)))ch.push({e,w:l,who:sw,f:'wown',label:'Workstream owner',from:lo,to:st.assigneeName,gw});
           const gst=gStat(st.status);if(gst&&gst!==(l.status||''))ch.push({e,w:l,who:sw,f:'wstat',label:'Workstream status',from:l.status||'—',to:gst+' ('+st.status+')',gw:{...st,mapped:gst}});}}
       else addNew(e,who,'wnews',newLbl(st),st);}}}
  {const moved=new Set(ch.filter(c=>c.f==='wmove').map(c=>c.w));ch=ch.filter(c=>!(c.f==='wgone'&&moved.has(c.w)));}
  if(gfDirty)queueSave();
  if(kidMoved)requestAnimationFrame(()=>{if(P.el&&P.el.isConnected&&P.plan===pl)drawKeep();}); // rows hidden or shown again (r115.23)
  const effRows=e=>[...e.workstreams,...(e.subs||[])].filter(w=>(w.line||e.line)==='ABL');   // r115.48: the rows whose days make up the epic's planned effort
  const applyIdx=on=>{let n=0;const touched=new Set();
    ch.forEach((c,i)=>{if(!on.has(i))return;const e=c.e,g=c.g,w=c.w,gw=c.gw;n++;
      if(c.f==='pname'){const old=c.p.name||'';if(!c.p.short||c.p.short===shortProj(old))c.p.short=shortProj(g.name);c.p.name=g.name;}
      else if(c.f==='pmethod')c.p.method=g.method||'';
      else if(c.f==='wstat')c.w.status=gw.mapped;
      else if(c.f==='pgf')c.p.gf=Object.assign({},c.p.gf,{[c.k]:String((g.gf||{})[c.k]||'')});
      else if(c.f==='egf')e.gf=Object.assign({},e.gf,{[c.k]:String((g.gf||{})[c.k]||'')});
      else if(c.f==='pprog'){c.p.programId=g.programId||'';c.p.programName=g.programName||'';}
      else if(c.f==='plink'){c.p.gusId=g.id;c.p.programId=g.programId||'';c.p.programName=g.programName||'';if(g.name&&g.name!==c.p.name){if(!c.p.short||c.p.short===shortProj(c.p.name||''))c.p.short=shortProj(g.name);c.p.name=g.name;}if(g.method&&!c.p.method)c.p.method=g.method;}
      else if(c.f==='eowner'){const m=P.members.find(u=>k15(u.id)===k15(g.leadId));const id=m?m.id:g.leadId,nm=m?m.name:g.leadName;const rest=(e.owners||[]).map((o,k)=>({o,n:(e.ownerNames||[])[k]||memName(o)})).filter(x=>k15(x.o)!==k15(id)).slice(1);e.owners=[id,...rest.map(x=>x.o)];e.ownerNames=[nm,...rest.map(x=>x.n)];}
      else if(/^erole_/.test(c.f)){const k=c.f.slice(6),gr=(g.roles||{})[k],m=gr&&P.members.find(u=>k15(u.id)===k15(gr.id));e.roles=e.roles||{};if(gr)e.roles[k]={id:m?m.id:gr.id,name:m?m.name:gr.name};else delete e.roles[k];}
      else if(c.f==='epri')e.priority=g.priority;
      else if(c.f==='esmart')e.smartGoal=g.smartGoal||'';
      else if(c.f==='eeffort'){const rr=effRows(e);if(rr.length===1&&!wsGid(rr[0]))rr[0].days=Math.max(0,Math.round(((Number(rr[0].days)||0)+(g.points-gusEff(e)))*100)/100);}
      else if(c.f==='etheme')e.theme=(g.themes||[]).join(', ').slice(0,200);
      else if(c.f==='edesc')e.description=g.descriptionHtml||'';
      else if(c.f==='edoc'){if(docOk(g.docUrl))e.doc=String(g.docUrl).trim();else if(c.docGone){e.doc='';try{const sn=JSON.parse((P.gsnap&&P.gsnap.get(e.gusId))||'null');if(sn){sn.doc='';P.gsnap.set(e.gusId,JSON.stringify(sn));}}catch(_){}}}
      else if((c.f==='wnews'||c.f==='wnew')&&gw&&gw.gusId&&e.workstreams.some(x=>k15(x.gusId)===k15(gw.gusId)||k15(x.storyId)===k15(gw.gusId))){/* already on the epic: never add a copy */}
      else if(c.f==='wnews'){const m=P.members.find(x=>k15(x.id)===k15(gw.assigneeId));
        e.workstreams=e.workstreams.filter(x=>!(x.name==='Planned in GUS'&&!x.gusId&&!x.storyId));
        e.workstreams.push(wsBase({id:uid('w'),name:gw.name,priority:e.priority,engId:m?m.id:'',engName:m?m.name:gw.assigneeName,engIds:m?[m.id]:[],engNames:m?[m.name]:(gw.assigneeName?[gw.assigneeName]:[]),days:gw.days,sprint:'',line:e.line,storyId:gw.gusId,storyNo:gw.no,...(gw.ws===false?{wi:true}:{})}));}
      else if(c.f==='name')e.name=g.name;
      else if(c.f==='release'){e.releaseId=g.releaseId||'';e.releaseName=g.releaseName||'';if(c.btlTag&&g.releaseId){e.line='ABL';e.workstreams.forEach(x=>{x.line='ABL';});}}   /* tagged to a release in GUS means above the line */
      else if(c.f==='project'){let p=pl.projects.find(x=>x.gusId===g.projectId);
        if(!p){p={id:uid('p'),name:g.projectName||'GUS project',short:shortProj(g.projectName||''),theme:'',gusId:g.projectId,method:g.method||'',programId:g.programId||'',programName:g.programName||''};pl.projects.push(p);}
        e.projectId=p.id;}
      else if(c.f==='wname')w.name=gw.name;
      else if(c.f==='wdays')w.days=gw.days;
      else if(c.f==='wown'){const m=P.members.find(x=>k15(x.id)===k15(gw.assigneeId));w.engId=m?m.id:'';w.engName=m?m.name:gw.assigneeName;w.engIds=m?[m.id]:[];w.engNames=m?[m.name]:[gw.assigneeName];}
      else if(c.f==='wmove'){const src=c.src;src.workstreams=src.workstreams.filter(x=>x!==w);const blank=e.workstreams.findIndex(x=>!x.name&&!x.gusId&&!(x.days>0));if(blank>=0)e.workstreams.splice(blank,1);e.workstreams=e.workstreams.filter(x=>!(x.name==='Planned in GUS'&&!x.gusId&&!x.storyId));e.workstreams.push(w);if(src.gusId)touched.add(src);}
      else if(c.f==='wgone'){e.workstreams=e.workstreams.filter(x=>x!==w);}
      else if(c.f==='wlink'){w.gusId=gw.gusId;if(gw.days>0&&!(w.days>0))w.days=gw.days;}
      else if(c.f==='wnew'){const m=P.members.find(x=>k15(x.id)===k15(gw.assigneeId));
        const blank=e.workstreams.findIndex(x=>!x.name&&!x.gusId&&!(x.days>0));if(blank>=0)e.workstreams.splice(blank,1);
        {const nw={id:uid('w'),gusId:gw.gusId,name:gw.name,priority:e.priority,engId:m?m.id:'',engName:m?m.name:gw.assigneeName,engIds:m?[m.id]:[],engNames:m?[m.name]:(gw.assigneeName?[gw.assigneeName]:[]),days:gw.days,sprint:'',line:e.line};
          nw.gb=wsVals(nw);e.workstreams.push(nw);}} /* added from GUS: its values are GUS's, so they are its baseline and a later dashboard edit is sent to GUS */
      if(e&&e.gusId)touched.add(e);});
    if(!P.gsnap)snapGus();touched.forEach(e=>P.gsnap.set(e.gusId,JSON.stringify(gusSnap(e))));
    return n;};
  // Automatic two-way sync: GUS changes flow to the dashboard when the dashboard side is untouched, dashboard edits flow to GUS when GUS is untouched; true conflicts are left for the Pull dialog.
  const wv=wsVals;
  const FW={wname:'name',wown:'assigneeId',wdays:'days'},FE={name:'name',release:'releaseId',project:'projectId'};
  const bl=c=>{const K=k15,wsFirst=w=>K((w.engIds&&w.engIds[0])||w.engId||''),isStory=c.w&&c.w.storyId&&!c.w.gusId,
      B={pname:[c.p,'name',()=>c.p.name,()=>c.g.name],pmethod:[c.p,'method',()=>c.p.method,()=>c.g.method],pprog:[c.p,'program',()=>K(c.p.programId),()=>K(c.g.programId)],
         name:[c.e,'name',()=>c.e.name,()=>c.g.name],project:[c.e,'project',()=>K(gusProj(c.e)),()=>K(c.g.projectId)],release:[c.e,'release',()=>c.e.releaseId,()=>c.g.releaseId],
         eowner:[c.e,'lead',()=>K((c.e.owners||[])[0]),()=>K(c.g.leadId)],...Object.fromEntries(Object.keys(ROLES).map(k=>['erole_'+k,[c.e,'role_'+k,()=>K(((c.e.roles||{})[k]||{}).id),()=>K(((c.g.roles||{})[k]||{}).id)]])),epri:[c.e,'priority',()=>String(c.e.priority==null?'':c.e.priority),()=>String(c.g.priority)],
         esmart:[c.e,'smart',()=>flat0(c.e.smartGoal),()=>flat0(c.g.smartGoal)],edesc:[c.e,'desc',()=>txt0(c.e.description).slice(0,300),()=>txt0(c.g.descriptionHtml).slice(0,300)],edoc:[c.e,'doc',()=>docOk(c.e.doc)?String(c.e.doc).trim():'',()=>docOk(c.g.docUrl)?String(c.g.docUrl).trim():''],etheme:[c.e,'theme',()=>thKey(c.e.theme),()=>thKey(c.g.themes)],eeffort:[c.e,'effort',()=>String(gusEff(c.e)),()=>String(c.g.points)]};
      if(isStory)Object.assign(B,{wname:[c.w,'name',()=>c.w.name,()=>c.gw.name],wdays:[c.w,'days',()=>String(c.w.days||0),()=>String(c.gw.days)],wown:[c.w,'owner',()=>wsFirst(c.w),()=>K(c.gw.assigneeId)],wstat:[c.w,'status',()=>c.w.status||'',()=>gStat(c.gw.status)]});
      const b=B[c.f];if(!b||(['wname','wdays','wown','wstat'].includes(c.f)&&!isStory))return null;return {base:b[0]&&b[0].gf?b[0].gf['b'+b[1]]:undefined,dash:b[2](),gus:b[3](),o:b[0],k:b[1]};};
  // A GUS value the user was shown in the Pull dialog and did not apply (unticked or Cancel) is recorded per field as gf.x<field>. The automatic pull skips it, so the
  // user's choice to keep the dashboard value is never undone in the background; the next manual Pull still offers it. A new GUS value clears the effect.
  const dKey=x=>x&&x.o&&/^[a-z_]+$/i.test(x.k)?'x'+x.k.replace(/_/g,''):'', // letters only: the server keeps gf keys matching [a-zA-Z] (role_qa -> xroleqa)
    dismissed=c=>{const x=bl(c),k=dKey(x);return !!k&&!!x.o.gf&&x.o.gf[k]!==undefined&&x.o.gf[k]===String(x.gus);};
  // Epics the dashboard files under a different project than GUS does are always flagged (whoever changed it last), with a one-click fix.
  {const had=P.projDiff&&P.projDiff.size;P.projDiff=new Map(ch.filter(c=>c.f==='project'&&c.e).map(c=>[c.e.id,c]));if(had||P.projDiff.size)requestAnimationFrame(()=>{if(P.el&&P.el.isConnected&&P.plan===pl)draw();});}
  // Only fields whose GUS value changed since the dashboard last saw them are reported; a first sighting or an unchanged GUS value is not a GUS change.
  {const want=syncSet();ch=ch.filter(c=>want.has(SYNC_ALIAS[c.f]||c.f));}
  // A field never seen before (no baseline) that differs is still shown in the Pull dialog, unticked, so a GUS edit is never hidden; the automatic pull leaves it alone.
  ch=ch.filter(c=>{const x=bl(c);if(x&&x.base===undefined&&!IDENT.has(c.f)&&!GUS_OWNED.has(c.f)&&!(c.f==='etheme'&&!String(c.e.theme||'').trim()))c.unsure=true;return true;}).filter(c=>{const x=bl(c);return !x||c.docGone||GUS_OWNED.has(c.f)||x.base===undefined||x.base!==x.gus;});
  if(dry)return ch.length; // Save to GUS asks only how many differences remain (nothing is applied or sent)
  // A linked workstream whose owner differs from GUS and that has no baseline: the dashboard owner is sent to GUS when there is evidence it is the newer edit (this browser edited it, or GUS still holds the generic team user). Otherwise the row is listed, unticked.
  const tuOwn=c=>c.f==='wown'&&c.w&&c.w.gusId&&c.gw&&!!wsEngs(c.w)[0]&&/team user\s*$/i.test(c.gw.assigneeName||'');/* GUS still holds the generic team user and the dashboard names a real owner: the Pull dialog defaults to Dashboard → GUS even when a baseline exists, and a person confirms it (r115.11) */
  const ownEv=c=>c.f==='wown'&&c.w&&c.w.gusId&&!c.w.gb&&c.gw&&!!wsEngs(c.w)[0]&&(wsMineOk(c.w)||/team user\s*$/i.test(c.gw.assigneeName||''))&&!(P.wsFail&&P.wsFail.get(c.w.id));
  if(!P.noGusSync){const fix=ch.filter(ownEv);
    if(fix.length){try{const r=await callSliced('plan-sync-workstreams',{teamId:H.team.Id,items:fix.map(c=>({gusId:c.w.gusId,assigneeId:wsEngs(c.w)[0]}))},'items',10,'save',SAVE_PAR),done=new Set();
        r.results.forEach((x,i)=>{if(x.ok){const c=fix[i];done.add(c);mirrorGf(c.w,{bowner:k15(wsEngs(c.w)[0])});}});
        if(done.size){ch=ch.filter(c=>!done.has(c));queueSave();if(!auto)window.toast?.(`Sent ${done.size} workstream owner${done.size>1?'s':''} from the dashboard to GUS.`,false);}}
      catch(_){/* left in the list below */}}}
  ch.forEach(c=>{if(c.f==='wown'&&c.w&&c.w.gusId&&!c.w.gb)c.unsure=true;});   // no baseline and no evidence: list unticked, never pull silently
  const dirOf=c=>{
    if(c.unsure||c.docGone||dismissed(c)||c.btlTag||tuOwn(c))return 'skip';   /* tuOwn: GUS holds the team user over a real dashboard owner, so the automatic Pull leaves it to a person (the dialog defaults it to Dashboard → GUS; r115.11) */ // a BTL epic in a GUS release: a person decides (never flipped to ABL or untagged quietly)
    if(c.f==='pname'||c.f==='pmethod'||c.f==='pgf'||c.f==='egf'||c.f==='wnew'||c.f==='wlink'||c.f==='wmove'||c.f==='wgone')return 'pull';
    if(c.f==='pmove')return 'skip'; // edits GUS: only on an explicit tick
    if(c.f==='etheme'&&!String(c.e.theme||'').trim())return 'pull'; // nothing on the dashboard to lose: fill it from GUS
    if(['plink','wnews','wnew','wlink','wmove','wgone'].includes(c.f))return 'pull';
    {const x=bl(c);if(x){if(GUS_OWNED.has(c.f))return 'pull';if(x.base===undefined)return IDENT.has(c.f)?'pull':'skip';return x.base!==x.gus&&x.base===x.dash?'pull':'skip';}}
    if(c.w&&c.w.storyId&&!c.w.gusId)return 'skip';
    if(c.f==='wdays'&&c.w&&!c.w.gusId)return 'skip';
    if(FE[c.f]&&c.e){let b={};try{b=JSON.parse((P.gsnap&&P.gsnap.get(c.e.gusId))||'{}');}catch(_){}const k=FE[c.f];const cur=k==='projectId'?gusProj(c.e):k==='name'?(c.e.name||''):(c.e.releaseId||'');return 'pull';}
    if(FW[c.f]&&c.w){const k=FW[c.f],b=c.w.gb;if(!b)return k==='assigneeId'?'skip':'pull';/* no baseline: never replace a dashboard owner silently */const cur=wv(c.w)[k],gv=k==='name'?c.gw.name:k==='days'?c.gw.days:c.gw.assigneeId;
      if(cur===b[k]||(k==='assigneeId'&&String(cur).slice(0,15)===String(b[k]).slice(0,15)))return 'pull';if(gv===b[k]||(k==='assigneeId'&&String(gv).slice(0,15)===String(b[k]).slice(0,15)))return 'push';return 'pull';}
    return 'skip';};
  // Baselines record the GUS values the dashboard has now dealt with. Items with a change the user did not apply (Cancel, or unticked) keep their old
  // baseline, so the same GUS edit is offered again by the next Pull instead of being silently treated as seen.
  // Kept per field: only the baseline of a field whose change was not applied stays old. A change with no field baseline (structural) keeps its own item's baselines.
  const rebase=(applied)=>{let d=false;const keepAll=new Set(),keepF=new Map();ch.forEach((c,i)=>{if(applied&&applied.has(i))return;const x=bl(c);
      if(x&&x.o){if(!keepF.has(x.o))keepF.set(x.o,new Set());keepF.get(x.o).add('b'+x.k);}else{const o=c.w||c.e||c.p;if(o)keepAll.add(o);}});
    for(const p of gp){if(keepAll.has(p))continue;const g=gprj.get(k15(p.gusId));if(g&&mirrorGf(p,gfDrop({bname:g.name||'',bmethod:g.method||'',bprogram:k15(g.programId)},keepF.get(p))))d=true;}
    for(const e of mine){if(keepAll.has(e))continue;const g=by.get(e.gusId);if(g&&mirrorGf(e,gfDrop({bname:g.name||'',bproject:k15(g.projectId),brelease:g.releaseId||'',blead:k15(g.leadId),...Object.fromEntries(Object.keys(ROLES).map(k=>['brole_'+k,k15(((g.roles||{})[k]||{}).id)])),bpriority:String(g.priority==null?'':g.priority),bsmart:flat0(g.smartGoal),bdesc:txt0(g.descriptionHtml).slice(0,300),bdoc:docOk(g.docUrl)?String(g.docUrl).trim():'',...(Array.isArray(g.themes)?{btheme:thKey(g.themes)}:{})},keepF.get(e))))d=true;}
    bq.forEach(([l,st])=>{if(!keepAll.has(l)&&wb(l,st,keepF.get(l)))d=true;});
    // Applied fields drop their dismissed marker.
    if(applied)ch.forEach((c,i)=>{if(!applied.has(i))return;const x=bl(c),k=dKey(x);if(k&&x.o.gf&&k in x.o.gf){const nv=Object.assign({},x.o.gf);delete nv[k];x.o.gf=nv;d=true;}});
    if(d)queueSave();};
  if(auto){
    const pull=new Set(),push=[];ch.forEach((c,i)=>{const d=dirOf(c);if(d==='pull')pull.add(i);else if(d==='push'&&c.f in FW)push.push(c);});
    const n=pull.size?applyIdx(pull):0;
    rebase(new Set([...pull,...ch.map((c,i)=>i).filter(i=>dirOf(ch[i])==='push')]));
    // Workstreams in agreement (or just reconciled) get a fresh baseline so later edits on either side are recognised.
    const pushed=await pushWsEdits(push.map(c=>c.w));
    const seenG=new Set(bq.map(x=>x[0]));pl.epics.forEach(e=>e.workstreams.forEach(w=>{if((w.gusId||(w.storyId&&seenG.has(w)))&&!(ch.some(c=>c.w===w)&&!(pull.has(ch.findIndex(c=>c.w===w))||push.some(c=>c.w===w))))w.gb=wv(w);}));
    if(n||pushed||push.length){draw();queueSave();if(n)window.toast?.(`Updated ${n} item${n>1?'s':''} from GUS.`,false);}
    else if(pl.epics.some(e=>e.workstreams.some(w=>(w.gusId||(w.storyId&&seenG.has(w)))&&!sameJson(w.gb,wv(w))))){queueSave();}
    return;}
  if(!ch.length)rebase();
  else{let d=false;ch.forEach(c=>{const x=bl(c),k=dKey(x);if(k&&mirrorGf(x.o,{[k]:String(x.gus)}))d=true;});if(d)queueSave();}
  const EP_PUSH=c=>c.f==='eeffort'||c.f==='edoc'||c.f==='name'||c.f==='project'||c.f==='release'||c.f==='eowner'||/^erole_/.test(c.f);
  const blank=v=>!v||v==='–'||v==='—';
  const canPush=c=>{if(blank(c.from))return false;
    if(FW[c.f]&&c.w&&wsGid(c.w))return (c.f!=='wown'||!!wsEngs(c.w)[0])&&(c.f!=='wdays'||Number(c.w.days)>0)&&(c.f!=='wname'||!!(c.w.name||'').trim());
    if(c.e&&!c.w&&c.e.gusId&&!c.e.foreign&&!P.noGusSync&&EP_PUSH(c)){if(c.f==='project'){const p=pl.projects.find(x=>x.id===c.e.projectId);return !!(p&&p.gusId);}if(c.f==='eowner')return !!(c.e.owners&&c.e.owners[0]);return true;}
    return false;};
  // Default direction: the dashboard value goes to GUS, except when the baseline shows only GUS changed since the dashboard last agreed (then GUS is newer).
  const defDir=c=>{if(!canPush(c))return 'pull';if(c.f==='eeffort'){const rr=effRows(c.e);if(rr.length!==1||wsGid(rr[0]))return 'push';}   /* r115.48: GUS → Dashboard cannot set days on several or story-linked workstreams */
  if(c.btlTag)return 'push';   /* the BTL choice on the dashboard is deliberate: by default it is taken out of the release in GUS */if(tuOwn(c))return 'push';if(FW[c.f]&&c.w&&c.w.gb){const k=FW[c.f],cur=wsVals(c.w)[k],b=c.w.gb[k];if(cur===b||(k==='assigneeId'&&String(cur).slice(0,15)===String(b).slice(0,15)))return 'pull';}
    if(c.e&&!c.w&&EP_PUSH(c)){try{const sn=JSON.parse((P.gsnap&&P.gsnap.get(c.e.gusId))||'null'),cu=gusSnap(c.e);if(sn){const same=c.f==='name'?cu.name===sn.name:c.f==='project'?cu.projectId===sn.projectId:c.f==='release'?cu.releaseId===sn.releaseId:c.f==='eowner'?cu.leadId===sn.leadId:c.f==='eeffort'?cu.effort===sn.effort:(cu.roles||{})[c.f.slice(6)]===(sn.roles||{})[c.f.slice(6)];if(same)return 'pull';}}catch(_){}}
    return 'push';};
  const body=ch.length?`<p class="note">GUS differs from the dashboard for ${ch.length} item(s). For each row pick a direction: <b>Dashboard → GUS</b> writes the dashboard value to GUS, <b>GUS → Dashboard</b> brings the GUS value here. The value that will be kept is highlighted. Untick a row to skip it, then press Save.</p><div class="pgf-bar"><button type="button" class="button" data-rdir="push">All: Dashboard → GUS</button> <button type="button" class="button" data-rdir="pull">All: GUS → Dashboard</button> <button type="button" class="button" data-rsel="1">Select all</button> <button type="button" class="button" data-rsel="0">Unselect all</button> <span class="note" data-rcount></span></div><div class="pl-mo-scroll"><table class="pl-rps-t pl-rps-m pgf-t"><thead><tr><th><input type="checkbox" data-rall checked aria-label="Select or unselect all shown"></th><th>Item</th><th>Field</th><th>Dashboard</th><th>GUS</th><th>Direction</th><th>Result</th></tr><tr class="pgf-row"><th></th><th><input type="search" data-rfc="1" placeholder="Filter item" aria-label="Filter item"></th><th><select data-rfc="2" aria-label="Filter field"><option value="">All fields</option>${[...new Set(ch.map(c=>c.label))].sort().map(l=>`<option>${esc(l)}</option>`).join('')}</select></th><th><input type="search" data-rfc="3" placeholder="Filter dashboard" aria-label="Filter dashboard value"></th><th><input type="search" data-rfc="4" placeholder="Filter GUS" aria-label="Filter GUS value"></th><th></th><th></th></tr></thead><tbody>${ch.map((c,i)=>{const pu=canPush(c),dd=defDir(c);return `<tr data-dir="${dd}"><td><input type="checkbox" data-rc="${i}"${c.unsure&&!pu?'':' checked'} aria-label="Apply ${esc(c.label)} change"></td><td class="pl-mo-n">${esc(c.who)}</td><td>${c.label}${c.unsure&&!pu?'<small class="note" style="display:block">First check: tick to take the GUS value</small>':''}</td><td class="pgf-d">${esc(c.from)}</td><td class="pgf-g"><b>${esc(c.to)}</b></td><td>${pu?`<span class="pgf-tg" role="radiogroup" aria-label="Direction for ${esc(c.label)}"><label><input type="radio" name="rd${i}" data-rd="${i}" value="push"${dd==='push'?' checked':''}><span>Dashboard → GUS</span></label><label><input type="radio" name="rd${i}" data-rd="${i}" value="pull"${dd==='pull'?' checked':''}><span>GUS → Dashboard</span></label></span>`:`<span class="pgf-tg one"><span>GUS → Dashboard</span></span>`}</td><td class="pgf-r" data-rr="${i}" aria-live="polite"></td></tr>`;}).join('')}</tbody></table></div>`:pgOk(pl,gp,mine,gprj,r);
  const el=openModal('Pull from GUS',body+(gone.length?`<p class="note">${gone.length} item(s) were not found in GUS and are unchanged: ${esc(gone.map(e=>e.name||'(unnamed)').join(', '))}.</p>`:'')+`<div class="nd-actions"><button type="button" class="button" data-close>${ch.length?'Cancel':'Close'}</button>${ch.length?'<button type="button" class="button primary" data-rapply>Apply selected</button>':''}</div>`,btn,true);
  const ap=el.querySelector('[data-rapply]');if(!ap)return;
  {const rows=[...el.querySelectorAll('tbody tr')],cnt=el.querySelector('[data-rcount]'),all=el.querySelector('[data-rall]'),vis=()=>rows.filter(r=>!r.hidden);
   const upd=()=>{const v=vis(),on=v.filter(r=>r.querySelector('[data-rc]').checked).length,tot=rows.filter(r=>r.querySelector('[data-rc]').checked).length;if(cnt)cnt.textContent=`${v.length} shown of ${rows.length} · ${tot} ticked`;if(all){all.checked=!!v.length&&on===v.length;all.indeterminate=on>0&&on<v.length;}ap.textContent=tot?`Apply selected (${tot})`:'Apply selected';ap.disabled=!tot;};
   const filt=()=>{const f=[...el.querySelectorAll('[data-rfc]')].map(i=>String(i.value||'').toLowerCase());rows.forEach(r=>{const t=[...r.cells];r.hidden=!(1<5&&[1,2,3,4].every(k=>!f[k-1]||(k===2?t[k].textContent.toLowerCase()===f[k-1]:t[k].textContent.toLowerCase().includes(f[k-1]))));});upd();};
   const setVis=on=>{vis().forEach(r=>{r.querySelector('[data-rc]').checked=on;});upd();};
   el.querySelectorAll('[data-rfc]').forEach(i=>{i.oninput=filt;i.onchange=filt;});
   el.querySelectorAll('[data-rdir]').forEach(b=>{b.onclick=()=>{vis().forEach(r=>{const d=r.querySelector(`[data-rd][value="${b.dataset.rdir}"]`);if(d){d.checked=true;r.dataset.dir=b.dataset.rdir;}});};});
   el.addEventListener('change',ev=>{const t=ev.target;if(t.matches&&t.matches('[data-rd]'))t.closest('tr').dataset.dir=t.value;});
   el.querySelectorAll('[data-rsel]').forEach(b=>{b.onclick=()=>setVis(b.dataset.rsel==='1');});
   if(all)all.onchange=()=>setVis(all.checked);
   rows.forEach(r=>{r.querySelector('[data-rc]').addEventListener('change',upd);});upd();}
  const dirOfRow=i=>{const d=el.querySelector(`[data-rd="${i}"]:checked`);return d&&canPush(ch[i])?d.value:'pull';};
  const stat=(i,t,ok)=>{const c=el.querySelector(`[data-rr="${i}"]`);if(c){c.textContent=t;c.className='pgf-r '+(ok?'ok':'bad');}};
  let busy=false;
  ap.onclick=async()=>{if(ap.dataset.done){closeModal();return;}if(busy)return;
    const on=new Set([...el.querySelectorAll('[data-rc]:checked')].map(x=>+x.dataset.rc)),fails=[],movedIdx=[],sentIdx=[];if(!on.size)return;
    busy=true;ap.disabled=true;ap.textContent='Saving…';el.querySelectorAll('[data-rc],[data-rd],[data-rsel],[data-rdir],[data-rall]').forEach(x=>{x.disabled=true;});
    on.forEach(i=>stat(i,'Waiting…',true));
    for(const i of [...on]){const c=ch[i];if(c.f!=='pmove')continue;on.delete(i);
      try{const m=await call('plan-move-project',{teamId:H.team.Id,project:{gusId:(c.g&&c.g.id)||c.p.gusId}});c.p.gusId=(c.g&&c.g.id)||c.p.gusId;c.p.programId=m.programId||'';c.p.programName=m.programName||'';if(c.g&&c.g.name&&c.g.name!==c.p.name){if(!c.p.short||c.p.short===shortProj(c.p.name||''))c.p.short=shortProj(c.g.name);c.p.name=c.g.name;}if(c.g&&c.g.method&&!c.p.method)c.p.method=c.g.method;movedIdx.push(i);stat(i,'✓ Moved in GUS',true);}catch(err){fails.push(err.message);stat(i,'✗ '+err.message,false);}}
    // Dashboard → GUS. Workstream rows are written straight to their stories (batches of 5; GUS Apps cuts a request off at 25 s) and recorded as agreed.
    const pushIdx=[...on].filter(i=>dirOfRow(i)==='push');pushIdx.forEach(i=>on.delete(i));
    const wsP=pushIdx.filter(i=>ch[i].w),epP=pushIdx.filter(i=>!ch[i].w);
    if(wsP.length){
      const nameToo=new Set(wsP.filter(i=>ch[i].f==='wname').map(i=>ch[i].w));
      const items=wsP.map(i=>{const c=ch[i],w=c.w,e=pl.epics.find(x=>x.workstreams.includes(w))||{},o={gusId:wsGid(w)};
        if(c.f==='wname'){o.name=(w.name||'').trim();o.epicName=e.name||'';}
        else if(c.f==='wdays'){o.name=nameToo.has(w)?(w.name||'').trim():(c.gw&&c.gw.name)||(w.name||'').trim();o.epicName=e.name||'';o.days=Number(w.days)||0;}   /* the GUS name unless the name row is sent too: sending days must never rename the story */
        else o.assigneeId=wsEngs(w)[0];return o;});
      wsP.forEach(i=>stat(i,'Sending to GUS…',true));
      try{
        /* Slices of 2 stories run side by side and each row is confirmed as soon as its slice returns: no request nears GUS Apps' 25 s limit and no row waits for the slowest (a failed slice is split and retried by callSliced). */
        const done=(k,x)=>{const i=wsP[k],c=ch[i];if(x&&x.ok){const key=FW[c.f],g=c.gw||{},b=c.w.gb||{};const dv=wsVals(c.w),same=['name','days','assigneeId'].every(k=>k===key||(g[k]==null?'':String(g[k]))===(dv[k]==null?'':String(dv[k])));if(c.w.gb||same)c.w.gb={name:b.name!=null?b.name:dv.name,days:b.days!=null?b.days:dv.days,assigneeId:b.assigneeId!=null?b.assigneeId:dv.assigneeId,[key]:dv[key]};   /* fields not sent keep their old baseline (or the dashboard value), never the GUS value: otherwise the background sync would push them */sentIdx.push(i);stat(i,'✓ Saved to GUS',true);}else{fails.push(`“${c.who}” (${c.label}): ${(x&&x.err)||'GUS did not answer for this row'}`);stat(i,'✗ '+((x&&x.err)||'not saved'),false);}};
        const SL=2,starts=[];for(let q=0;q<items.length;q+=SL)starts.push(q);
        await pool(starts,SAVE_PAR,async q=>{const part=items.slice(q,q+SL);
          try{const r=await callSliced('plan-sync-workstreams',{teamId:H.team.Id,items:part},'items',SL,'save',1);part.forEach((_,j)=>done(q+j,(r.results||[])[j]));}
          catch(err){part.forEach((_,j)=>{const i=wsP[q+j],c=ch[i];fails.push(`“${c.who}” (${c.label}): ${err.message}`);stat(i,'✗ '+err.message+' (it may have reached GUS; Pull again to check)',false);});}});}
      catch(err){wsP.forEach(i=>stat(i,'✗ '+err.message+' (some values may have reached GUS; Pull again to check)',false));fails.push('Sending to GUS failed: '+err.message);}}
    // Epic rows: the GUS value becomes the "already sent" snapshot for that field, so the dashboard value is what is pending; the normal push then writes it and the row is confirmed once nothing is pending.
    if(epP.length){epP.forEach(i=>stat(i,'Sending to GUS…',true));
      if(!P.gsnap)snapGus();if(!P.gqMine)P.gqMine=new Set();
      epP.forEach(i=>{const c=ch[i],e=c.e,g=c.g||{};let sn=null;try{sn=JSON.parse(P.gsnap.get(e.gusId)||'null');}catch(_){}sn=sn||gusSnap(e);
        if(c.f==='name')sn.name=g.name||'';else if(c.f==='project')sn.projectId=g.projectId||'';else if(c.f==='release')sn.releaseId=g.releaseId||'';else if(c.f==='eowner')sn.leadId=g.leadId||'';else if(c.f==='edoc')sn.doc=docOk(g.docUrl)?String(g.docUrl).trim():'';else if(c.f==='eeffort')sn.effort='gus';else if(/^erole_/.test(c.f)){const k=c.f.slice(6);sn.roles=Object.assign({},sn.roles);sn.roles[k]=((g.roles||{})[k]||{}).id||'';}
        P.gsnap.set(e.gusId,JSON.stringify(sn));P.gqMine.add(e.id);});
      try{if(/^(dirty|error|conflict)$/.test(P.state))await flush(true);await cadPush(true);}catch(_){}
      const pend=cadPending();
      epP.forEach(i=>{const c=ch[i];let sentOk=false;try{sentOk=!P.noGusSync&&!pend.has(c.e.id)&&P.gsnap.get(c.e.gusId)===JSON.stringify(gusSnap(c.e));}catch(_){}   /* saved only when GUS now holds the dashboard state: a refused or skipped update is not a save */
        if(sentOk){sentIdx.push(i);stat(i,'✓ Saved to GUS',true);}else{fails.push(`“${c.who}” (${c.label}) was not confirmed by GUS (refused, or still queued)`);stat(i,'✗ Not confirmed by GUS; the difference stays until it is saved',false);}});}
    // GUS → Dashboard. An epic effort has no field of its own on the dashboard: it can follow GUS only when one ABL workstream holds the days (otherwise a person edits the workstream days).
    for(const i of [...on]){const c=ch[i];if(c.f!=='eeffort')continue;const rr=effRows(c.e),after=rr.length===1?(Number(rr[0].days)||0)+(c.g.points-gusEff(c.e)):0;const linked=rr.length===1&&!!wsGid(rr[0]);if(rr.length!==1||linked||after<0){on.delete(i);fails.push(`“${c.who}” (${c.label}): GUS → Dashboard cannot set the days here (${linked?'the one ABL workstream is linked to a GUS story, so changing its days would be sent to that story':'it needs exactly one ABL workstream; this epic has '+rr.length}). Use Dashboard → GUS, or edit the workstream days.`);stat(i,'✗ Not applied: '+(linked?'the workstream is linked to a GUS story':rr.length+' ABL workstreams'),false);}}
    const n=applyIdx(on);on.forEach(i=>stat(i,'Saving to dashboard…',true));
    rebase(new Set([...on,...movedIdx,...sentIdx]));
    if(n||sentIdx.length||movedIdx.length){draw();queueSave();}
    // A row is only marked done once the dashboard itself holds the value: the plan is saved now and checked against the saved copy, so a pulled value cannot come back in the next Pull.
    if(on.size){let saved=false;for(let t=0;t<3&&!saved;t++){try{await flush(true);}catch(_){}
        try{saved=P.state==='saved'&&!!P.base&&!(window.PlanOps&&PlanOps.diffOps(JSON.parse(P.base),P.plan).length);}catch(_){}
        if(!saved&&t<2)await new Promise(r=>setTimeout(r,800*(t+1)));}
      on.forEach(i=>stat(i,saved?'✓ Saved to dashboard':'✗ Applied here but not saved yet; it will retry (keep this page open)',saved));
      if(!saved)fails.push('The dashboard has not confirmed the save yet');}
    const sent=sentIdx.length;window.toast?.((`${sent?`Saved ${sent} dashboard value${sent>1?'s':''} to GUS. `:''}${n?`${fails.some(f=>/dashboard has not/.test(f))?'Applied':'Saved'} ${n} item${n>1?'s':''} to the dashboard from GUS.`:''}${fails.length?' '+fails.length+' not done (see Result).':''}`).trim()||'Nothing to do.',!!fails.length);
    busy=false;ap.disabled=false;ap.dataset.done='1';ap.textContent=fails.length?'Close (some rows not saved)':'Done';};
}

/** Pull from GUS with nothing to apply: one line of result, any project that needs action called out, and a compact checked list (problems first). */
function pgOk(pl,gp,mine,gprj,r){
  const rows=pl.projects.map(p=>{const g=p.gusId?gprj.get(k15(p.gusId)):null,st=!p.gusId?'Not linked to GUS':!g?'Not found in GUS':'Matches';return {p,g,st,bad:st!=='Matches'};}).sort((a,b)=>b.bad-a.bad);
  const bad=rows.filter(x=>x.bad),ren=x=>x.g&&x.g.name&&x.g.name!==x.p.name;
  return `<p class="pl-iss-ok pgo-ok">✓ Everything matches GUS: ${gp.length} project${gp.length===1?'':'s'}, ${mine.length} epic${mine.length===1?'':'s'} and their workstreams. Nothing to apply.</p>`
    +(r.projectsError?`<p class="pgo-warn">GUS could not return the linked projects: ${esc(r.projectsError)}</p>`:'')
    +(bad.length?`<p class="pgo-warn"><b>${bad.length} project${bad.length>1?'s were':' was'} not checked</b> because ${bad.length>1?'they are':'it is'} not in GUS: ${esc(bad.map(x=>x.p.name||'(unnamed)').join(', '))}. Link ${bad.length>1?'them':'it'} to a GUS project in the planner to include ${bad.length>1?'them':'it'}.</p>`:'')
    +`<details class="pgs-sec pgo"${bad.length?' open':''}><summary>Projects checked <small>${rows.length-bad.length} of ${rows.length} in GUS</small></summary><table class="pgo-t" data-nocf><thead><tr><th>Project</th><th>GUS program</th><th>Status</th></tr></thead><tbody>${rows.map(x=>`<tr class="${x.bad?'bad':''}"><td><span class="pgo-n">${esc(x.p.name||'(unnamed)')}</span>${ren(x)?`<small>In GUS: ${esc(x.g.name)}</small>`:''}</td><td>${x.g?esc(x.g.programName||'—'):'—'}</td><td><span class="pgo-st">${x.st}</span>${x.p.gusId?` <a class="pgo-a" href="${H.GUS}PPM_Project__c/${esc(x.p.gusId)}/view" target="_blank" rel="noopener" aria-label="Open ${esc(x.p.name||'project')} in GUS">Open in GUS ↗</a>`:''}</td></tr>`).join('')}</tbody></table></details>`;
}

/** GUS push status: pushes run one after another (queue), and the header chip shows queued / syncing / synced with times. Click it for the recent history. */
const GSL=()=>P.gslog||(P.gslog=[]);
const tm=d=>new Date(d).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'});
function gsChip(){let c=document.getElementById('pl-gs');if(!c){const t=document.getElementById('pl-state')||stateEl()||document.querySelector('.topbar-right');if(!t)return null;c=document.createElement('button');c.type='button';c.id='pl-gs';c.className='pl-gs';c.setAttribute('aria-live','polite');(t.classList.contains('topbar-right')?t.prepend(c):t.after(c));c.addEventListener('click',()=>{P.gsOpen=!P.gsOpen;gsPaint();});}return c;}
function gsPaint(){const c=gsChip();if(!c)return;const g=P.gs||{state:'idle'},log=GSL();
  const txt=g.state==='queued'?'GUS: waiting…':g.state==='syncing'&&g.step==='commit'?`GUS: saving ${g.done||0} of ${g.total} epics…`:g.state==='syncing'?`GUS: sending ${g.step||''}${g.total?' ('+g.total+' epic'+(g.total===1?'':'s')+')':''}…`:g.state==='error'?'GUS: needs attention':log.length?'GUS: synced '+tm(log[0].at):'GUS: in sync';
  c.className='pl-gs '+(g.state||'idle');c.title='GUS push status. Click for history.';
  c.innerHTML=`<i class="pl-gs-d"></i><span>${esc(txt)}</span>${g.state==='syncing'||g.state==='queued'?'<b class="pl-gs-bar"></b>':''}`;
  let pop=document.getElementById('pl-gs-pop');if(pop)pop.remove();
  if(P.gsOpen){pop=document.createElement('div');pop.id='pl-gs-pop';pop.className='pl-gs-pop';pop.innerHTML=`<b>Pushes to GUS</b><small>Edits save to the dashboard first, then go to GUS one push at a time.</small>${log.length?`<ul>${log.slice(0,12).map(x=>`<li class="${x.ok?'ok':'bad'}"><time>${esc(tm(x.at))}</time><span>${x.n?x.n+' epic'+(x.n===1?'':'s'):'Workstreams'}${x.bad?` · ${x.bad} failed`:''}${x.err?' · '+esc(x.err):''}</span><em>${Math.max(0.1,x.ms/1000).toFixed(1)}s</em></li>`).join('')}</ul>`:'<p>Nothing sent yet in this session.</p>'}`;c.after(pop);}}
P.gsPaint=gsPaint;
// ── Notifications & Sync: one top-bar icon. Its panel shows the save / sync statuses and, below them, every failure of this session (kept in this
// page). A failure opens to its full GUS message, the epics it touched (open in GUS / show in the plan), what to do and a Retry.
const NF={list:null,open:false,sel:'',html:''},k15n=v=>String(v||'').slice(0,15);
const nfAll=()=>NF.list||(NF.list=[]);
const nfSave=()=>{}; // kept in memory for this page only (no new browser storage)
const nfTeam=()=>(H.team&&H.team.Id)||'';
const nfMine=()=>nfAll().filter(n=>!n.team||n.team===nfTeam());
const NFKIND={pull:'Pull from GUS',commit:'Save to GUS',push:'Sync to GUS',autosave:'Plan save',app:'Message'};
/** Record a failure (level 'error') or a success ('ok': marks earlier failures of the same kind as resolved). */
function notify(kind,level,title,detail,meta){
  const L=nfAll(),now=Date.now(),team=nfTeam();
  if(level==='ok'){let ch=false;L.forEach(n=>{if(n.kind===kind&&n.team===team&&!n.fixed&&kind!=='app'){n.fixed=now;ch=true;}});if(ch)nfSave();nfPaint();return;}
  const d=String(detail||'').slice(0,4000),ids=((meta&&meta.ids)||[]).filter(Boolean).slice(0,200);
  const dup=L.find(n=>n.team===team&&n.kind===kind&&n.title===title&&n.detail===d&&!n.fixed&&now-n.at<15*60000);
  if(dup){dup.at=now;dup.n=(dup.n||1)+1;dup.seen=NF.open;if(ids.length)dup.ids=ids;}
  else L.unshift({id:now.toString(36)+Math.random().toString(36).slice(2,6),team,kind,title:String(title||'').slice(0,300),detail:d,ids,at:now,n:1,seen:false});
  L.length=Math.min(L.length,40);nfSave();nfPaint();
}
window.addEventListener('ri-toast',e=>{const x=e.detail||{};if(x.error&&x.text)notify('app','error',String(x.text).slice(0,300),'');});
// Short, specific next step; names the affected epic(s) or workstream when known. Most failures clear on the next save or sync.
const nfHint=(t,names)=>{t=String(t||'');const ws=(t.match(/workstream “([^”]{1,60})”/)||[])[1],on=names&&names.length?names.slice(0,2).map(x=>'“'+x+'”').join(', ')+(names.length>2?` +${names.length-2} more`:''):ws?'workstream “'+ws+'”':'';
  if(/same time|someone else changed|conflict|revision/i.test(t))return 'Nothing to do: it clears on the next sync. Retry to merge now.';
  if(/50[234]|25 s|time.?out|took too long|gateway/i.test(t))return `GUS was slow${on?' on '+on:''}. Nothing was lost; it retries on the next sync, or Retry now.`;
  if(/413|too large/i.test(t))return 'Request too large. Retry: it is sent in smaller pieces.';
  if(/40[13]|sign.?in|session|auth|login/i.test(t))return 'GUS session expired. Reload the page to sign in, then Retry.';
  if(/another team|does not belong|not under one of this team|not a workstream/i.test(t))return `${on||'This record'} belongs to another team. Change it in GUS, or move it under one of this team’s epics.`;
  if(/required|cannot be empty|invalid|field_|validation|insufficient/i.test(t))return `GUS refused a field${on?' on '+on:''}. Fix the field named above, then Retry.`;
  return on?`Open ${on} in GUS to check it, then Retry.`:'Retry. If it fails again, Copy details and share them with the ReleaseIQ owners.';};
const nfAgo=t=>{const s=Math.round((Date.now()-t)/1000);return s<60?'just now':s<3600?Math.round(s/60)+' min ago':new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});};
const nfEpic=id=>{const pl=P.plan;if(!pl)return null;return pl.epics.find(e=>e.id===id||(e.gusId&&k15n(e.gusId)===k15n(id)))||null;};
function nfBtn(){let b=document.getElementById('ri-nf');if(b)return b;const t=document.querySelector('.topbar-right');if(!t)return null;
  b=document.createElement('button');b.type='button';b.id='ri-nf';b.className='ri-nf';b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');
  const at=document.getElementById('ri-saved')||t.querySelector('.hub-team');at?t.insertBefore(b,at):t.prepend(b);
  b.addEventListener('click',()=>{NF.open=!NF.open;if(NF.open)nfMine().forEach(n=>n.seen=true),nfSave();NF.html='';nfPaint();if(NF.open)setTimeout(()=>document.querySelector('#ri-nf-pop [data-nf-first]')?.focus(),0);});return b;}
function nfStatus(){const busy=SYNC.save>0||SYNC.pull>0||P.state==='saving'||P.state==='dirty'||(P.gs&&/syncing|queued/.test(P.gs.state))||(P.gsync&&P.gsync.s==='run')||(P.run&&P.run.state==='running');
  const open=nfMine().filter(n=>!n.fixed),bad=open.length||P.state==='error'||P.state==='conflict';return {busy,bad,open,unseen:open.filter(n=>!n.seen).length};}
// What each Sync row stands for, in plain words (shown under the row name).
// Two places hold the plan: the ReleaseIQ dashboard (saved at once, shared with teammates) and the GUS records themselves (epics and workstream stories).
const NFDESC={Dashboard:()=>'Your edits are saved in ReleaseIQ at once and shared with teammates. Each edit then goes to GUS (below).',
  'GUS records':()=>{const c=typeof cadOf==='function'?cadOf():{pull:0};
    return 'Epics and workstream stories in GUS, updated a few seconds after each edit.'+(c.pull?` Changes made in GUS come back every ${c.pull} min.`:' Changes made directly in GUS come in with Pull now.');},
  Connection:()=>'If it drops, edits wait in this browser and are sent when it is back.'};
function nfRows(){const sv=document.getElementById('ri-saved'),lg=document.getElementById('ri-lastgus'),g=P.gsync||{},gs=P.gs||{},log=GSL(),cn=document.getElementById('connection'),row=(k,lab,val,tip,act)=>`<li class="ri-nf-st ri-nf-st2 ${k}"${tip?` title="${esc(tip)}"`:''}><i></i><b>${esc(lab)}</b><em>${val}${act||''}</em><small>${esc(tip&&k==='bad'&&lab==='Dashboard'?tip:(NFDESC[lab]?NFDESC[lab]():''))}</small></li>`,hm=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  const st=P.state,plan=st==='saving'||st==='dirty'?row('run','Dashboard','Saving…'):st==='error'?row('bad','Dashboard','Not saved','','<button type="button" class="text-button" data-nf-act="flush">Retry</button>'):st==='conflict'?((P.clashTicks||0)>6?row('bad','Dashboard','Reload needed','Your last edit is not saved yet: note it, Reload, then re-enter it. Everything saved earlier is kept.','<button type="button" class="text-button" data-nf-act="reload">Reload</button>'):row('run','Dashboard',`Merging ${esc((P.clash&&P.clash.who)||'a teammate')}’s edit…`,'','<button type="button" class="text-button" data-nf-act="flush">Retry</button>')):row('ok','Dashboard',sv&&!sv.hidden?esc(sv.textContent):'Saved',sv&&sv.title);
  // One GUS line: the latest of pull and push, or what is running now.
  const last=Math.max(log.length?log[0].at:0,g.t||0),SL=window.RI_SLOW||{},slowNote=SL.n&&SL.at>last&&Date.now()-SL.at<120000?'GUS is slow, retrying…':'',tip=(lg&&lg.title||'')+(slowNote?`${lg&&lg.title?'\n':''}GUS was slow ${SL.n} time${SL.n>1?'s':''} recently; requests are retried automatically.`:'');
  const gus=P.run&&P.run.state==='running'?row('run','GUS records',`Saving ${P.run.done||0} of ${P.run.total||0}…`,tip):g.s==='run'||/syncing|queued/.test(gs.state)?row('run','GUS records','Syncing…',tip):gs.state==='error'?row('bad','GUS records','Sync failed',tip,'<button type="button" class="text-button" data-nf-act="push">Retry</button>'):g.s==='err'?row('bad','GUS records','Sync failed',tip,'<button type="button" class="text-button" data-nf-act="pull">Retry</button>'):slowNote?row('run','GUS records',slowNote,tip):row('ok','GUS records',last?'In sync · '+esc(hm(last)):'In sync',tip);
  const down=cn&&cn.textContent&&/fail|error|not |lost|expired|sign in/i.test(cn.textContent)?row('bad','Connection',esc(cn.textContent.trim())):'';
  return plan+gus+down;}
function nfItem(n){const on=NF.sel===n.id,ep=(n.ids||[]).map(i=>({i,e:nfEpic(i)}));const kind=NFKIND[n.kind]||'Message';
  const body=on?`<div class="ri-nf-d" id="ri-nf-d-${esc(n.id)}"><p class="ri-nf-msg">${esc(n.detail||n.title)}</p>
    <p class="ri-nf-hint"><b>What to do</b>${esc(nfHint(n.detail+' '+n.title,ep.map(x=>x.e&&x.e.name).filter(Boolean)))}</p>
    ${ep.length?`<div class="ri-nf-eps"><b>Affected epics (${ep.length})</b><ul>${ep.slice(0,30).map(({i,e})=>{const g=(e&&e.gusId)||(/^[a-zA-Z0-9]{15,18}$/.test(i)?i:'');return `<li><span>${esc(e?e.name||'(unnamed epic)':i)}</span>${e?`<button type="button" class="text-button" data-nf-show="${esc(e.id)}">Show in plan</button>`:''}${g?`<a href="${H.GUS}ADM_Epic__c/${esc(g)}/view" target="_blank" rel="noopener">Open in GUS ↗</a>`:''}</li>`;}).join('')}</ul>${ep.length>30?`<small>and ${ep.length-30} more</small>`:''}</div>`:''}
    <div class="ri-nf-acts">${n.fixed?'':(n.kind in {pull:1,commit:1,push:1,autosave:1})?`<button type="button" class="button small primary" data-nf-act="${n.kind==='autosave'?(/someone else/i.test(n.title)?'reload':'flush'):n.kind}" data-nf-id="${esc(n.id)}">Retry ${esc(kind)}</button>`:''}<button type="button" class="button small" data-nf-copy="${esc(n.id)}">Copy details</button><button type="button" class="button small" data-nf-del="${esc(n.id)}">Dismiss</button></div></div>`:'';
  return `<li class="ri-nf-i${n.fixed?' fixed':''}${on?' on':''}"><button type="button" class="ri-nf-h" aria-expanded="${on}"${on?` aria-controls="ri-nf-d-${esc(n.id)}"`:''} data-nf-sel="${esc(n.id)}"><i></i><span><b>${esc(n.title)}</b><small>${esc(kind)} · ${esc(nfAgo(n.at))}${n.n>1?` · ${n.n} times`:''}${n.fixed?' · resolved':''}</small></span><em aria-hidden="true">${on?'▾':'▸'}</em></button>${body}</li>`;}
function nfPaint(tick){const b=nfBtn();if(!b)return;const s=nfStatus(),k=s.bad?'bad':s.busy?'run':'ok';
  {let lv=document.getElementById('ri-nf-live');if(!lv){lv=document.createElement('span');lv.id='ri-nf-live';lv.className='ri-nf-live';lv.setAttribute('role','status');lv.setAttribute('aria-live','polite');b.after(lv);}const t=P.state==='error'?'Could not save the plan.':P.state==='conflict'?'Merging a teammate’s edit.':s.busy?'Saving and syncing…':s.open.length?s.open.length+' sync failure'+(s.open.length>1?'s':'')+'. Open Notifications and Sync.':'All saved and synced.';if(lv.textContent!==t)lv.textContent=t;} // screen readers hear the status the hidden chips used to announce
  b.className='ri-nf '+k;b.setAttribute('aria-expanded',String(NF.open));
  const lab='Notifications and sync: '+(s.busy?'syncing':'all saved')+(s.open.length?`, ${s.open.length} failure${s.open.length>1?'s':''}`:'');b.setAttribute('aria-label',lab);b.title=lab;
  const bh=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/></svg><i class="ri-nf-dot"></i>${s.unseen?`<b class="ri-nf-n">${s.unseen>9?'9+':s.unseen}</b>`:''}<span class="ri-nf-t">${s.busy?'Syncing…':s.open.length?'Needs attention':'All synced'}</span>`;
  if(b.dataset.h!==bh){b.innerHTML=bh;b.dataset.h=bh;}
  let pop=document.getElementById('ri-nf-pop');
  if(!NF.open){if(pop)pop.remove();NF.html='';return;}
  if(tick&&pop&&pop.contains(document.activeElement)&&document.activeElement!==pop.querySelector('[data-nf-first]'))return; // no timed repaint while the user works in the panel
  const L=nfMine(),html=`<div class="ri-nf-head"><h3 id="ri-nf-title">Sync</h3><button type="button" class="ri-nf-x" data-nf-close aria-label="Close" data-nf-first>×</button></div>
    <ul class="ri-nf-sts" aria-label="Status">${nfRows()}</ul>
    ${L.length?`<section aria-label="Problems"><h4>Problems${s.open.length?` <small>${s.open.length} open</small>`:''}<button type="button" class="text-button" data-nf-clear>${L.some(n=>n.fixed)?'Clear resolved':'Clear all'}</button></h4><ul class="ri-nf-list">${L.map(nfItem).join('')}</ul></section>`:''}`;
  if(!pop){pop=document.createElement('div');pop.id='ri-nf-pop';pop.className='ri-nf-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-labelledby','ri-nf-title');document.body.append(pop);pop.addEventListener('click',nfClick);pop.addEventListener('keydown',e=>{if(e.key==='Escape'){NF.open=false;nfPaint();b.focus();}});}
  const r=b.getBoundingClientRect();pop.style.top=Math.round(r.bottom+6)+'px';pop.style.right=Math.max(8,Math.round(window.innerWidth-r.right))+'px';
  if(html!==NF.html){const f=document.activeElement&&pop.contains(document.activeElement)?document.activeElement.getAttribute('data-nf-sel')||'':'';pop.innerHTML=html;NF.html=html;if(f)pop.querySelector(`[data-nf-sel="${CSS.escape(f)}"]`)?.focus();}}
function nfClick(e){const t=e.target,L=nfAll(),q=a=>t.closest('['+a+']')?.getAttribute(a);
  if(t.closest('[data-nf-close]')){NF.open=false;nfPaint();document.getElementById('ri-nf')?.focus();return;}
  let v;
  if((v=q('data-nf-sel'))!=null){NF.sel=NF.sel===v?'':v;nfPaint();return;}
  if((v=q('data-nf-del'))!=null){NF.list=L.filter(n=>n.id!==v);nfSave();nfPaint();return;}
  if(t.closest('[data-nf-clear]')){const tm0=nfTeam(),anyFixed=nfMine().some(n=>n.fixed);NF.list=L.filter(n=>n.team&&n.team!==tm0||(anyFixed&&!n.fixed));nfSave();nfPaint();return;}
  if((v=q('data-nf-copy'))!=null){const n=L.find(x=>x.id===v);if(!n)return;const txt=`${n.title}\n${NFKIND[n.kind]||''} · ${new Date(n.at).toLocaleString()} · team ${n.team}\n${n.detail||''}\n${(n.ids||[]).map(i=>{const x=nfEpic(i);return '- '+(x?x.name+' ':'')+(x&&x.gusId||i);}).join('\n')}`;
    (navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(()=>window.toast?.('Details copied.',false),()=>window.prompt('Copy the details:',txt));return;}
  if((v=q('data-nf-show'))!=null){NF.open=false;nfPaint();const row=P.el&&P.el.querySelector(`tr[data-e="${CSS.escape(v)}"]`);
    if(!row){window.toast?.('This epic is hidden by the current filters or view. Clear the filters to see it.',false,{quiet:true});return;}
    row.closest('details')?.setAttribute('open','');row.scrollIntoView({block:'center',behavior:'smooth'});row.classList.add('ri-nf-flash');setTimeout(()=>row.classList.remove('ri-nf-flash'),2600);return;}
  if((v=q('data-nf-act'))!=null){const id=t.closest('[data-nf-id]')?.getAttribute('data-nf-id'),n=id&&L.find(x=>x.id===id);NF.open=false;nfPaint();
    if(v==='pull')document.getElementById('pl-refresh-gus')?.click();
    else if(v==='commit')document.getElementById('pl-commit')?.click();
    else if(v==='push'){if(P.gsFail){if(n&&n.ids&&n.ids.length)n.ids.forEach(i=>P.gsFail.delete(i));else P.gsFail.clear();}P.gsAll=true;gsPush();}
    else if(v==='flush')flush();
    else if(v==='reload')load(P.el);}}
document.addEventListener('mousedown',e=>{if(NF.open&&!e.target.closest('#ri-nf,#ri-nf-pop')){NF.open=false;nfPaint();}},true);
window.addEventListener('resize',()=>{if(NF.open){NF.html='';nfPaint();}});
setInterval(()=>nfPaint(true),1500);
document.addEventListener('mousedown',e=>{if(P.gsOpen&&!e.target.closest('#pl-gs,#pl-gs-pop')){P.gsOpen=false;gsPaint();}},true);
function gsPush(){
  if(P.run&&P.run.mine&&P.run.state==='running'){P.gsHeld=true;return Promise.resolve();}
  P.gs=P.gs||{state:'idle'};if(P.gs.state==='idle'||P.gs.state==='done'||P.gs.state==='error')P.gs.state='queued';gsPaint();
  const run=async()=>{const g=P.gs;g.state='syncing';g.step='epics';g.total=0;gsPaint();const t0=Date.now();let err='',n=0,bad=0;
    try{await Promise.all([syncGus(),(async()=>{await syncWs();await syncWsEdits();})()]);/* epics and workstreams go to GUS side by side */n=(P.gsLast||{}).n||0;bad=(P.gsLast||{}).bad||0;err=(P.gsLast||{}).err||'';}catch(e){err=String(e&&e.message||e);}
    const ok=!err&&!bad;if(!ok)notify('push','error',bad?`Sync to GUS: ${bad} epic${bad>1?'s':''} not updated in GUS`:'Sync to GUS failed',err||'GUS refused the change for these epics; see the messages listed with them.',{ids:[...(P.gsFail||new Map()).keys()]});else if(n)notify('push','ok');if(n||bad||err)GSL().unshift({at:Date.now(),n,bad,err,ok,ms:Date.now()-t0});GSL().length=Math.min(GSL().length,30);
    g.state=ok?'done':'error';if(P.gsq===q)g.state=ok?'done':'error';gsPaint();syncCommitBtn();if(!err)rsAfterSync(P.gsSlow);else rsSet([...RS].filter(([,v])=>v.s==='saved').map(([id])=>id),'err');};
  const q=P.gsq=(P.gsq||Promise.resolve()).then(run,run);return q;
}
// ── GUS sync schedule ──
// Edits save to ReleaseIQ at once (that is what lets many people edit together); the write to GUS runs on a team-wide schedule, every 5 minutes by default,
// on clock boundaries so every open copy shows the same countdown. Pull from GUS runs on its own schedule, half a period later, and when the tab is shown again.
const CAD_PULL=[[5,'5 min'],[10,'10 min'],[15,'15 min'],[0,'Off']];
// Edits go to GUS as soon as they are saved (no schedule). Pull from GUS is team-wide (stored in the shared plan), Off by default and run by hand (a plan from before r93 is reset to Off once, v: 2).
function cadOf(){const s=(P.plan&&P.plan.sync)||{},ok=(L,v)=>L.some(x=>x[0]===v);return {push:typeof s.push==='number'?s.push:5,pull:s.v===2&&ok(CAD_PULL,s.pull)?s.pull:0,v:2};}
const nextPullAt=now=>{const m=cadOf().pull;if(!m)return 0;const p=m*60000,o=Math.round(p/2);return Math.floor((now-o)/p)*p+p+o;};
// Each browser pulls a few seconds after the shared boundary (its own random 0-20 s), so a whole team does not call GUS in the same second.
P.cadJit=P.cadJit==null?Math.round(Math.random()*20000):P.cadJit;
const cadPullDue=()=>{const m=cadOf().pull;if(!m)return false;if(!P.cadPull)P.cadPull=nextPullAt(Date.now());return Date.now()>=P.cadPull+P.cadJit;};
const hmTxt=t=>t?new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
const mmss=ms=>{const t=Math.max(0,Math.ceil(ms/1000));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');};
const cadRowTip=()=>'Saved in ReleaseIQ. Saving to GUS now…';
// Which edits are this browser's to send. Workstreams are created/updated in GUS only by the browser that edited them (or one that adopts an abandoned edit).
P.wsMine=P.wsMine||new Set();P.gqMine=P.gqMine||new Set();P.wsFail=P.wsFail||new Map();
const wsMineOk=w=>P.wsMine.has(w.id);
function cadMark(ids){if(!P.plan)return;const by=new Map(P.plan.epics.map(e=>[e.id,e])),wsE=new Map();P.plan.epics.forEach(e=>e.workstreams.forEach(w=>wsE.set(w.id,e)));
  // Also catch edits made outside the row diff (imports, bulk changes): every workstream that differs from the last save is this person's.
  try{const b=JSON.parse(P.base||'null');if(b){const bw=new Map();(b.epics||[]).forEach(e=>(e.workstreams||[]).forEach(w=>bw.set(w.id,JSON.stringify(w))));P.plan.epics.forEach(e=>e.workstreams.forEach(w=>{if(bw.get(w.id)!==JSON.stringify(w))P.wsMine.add(w.id);}));}}catch(_){}
  const now=Date.now(),eids=new Set();
  for(const id of ids){if(id.startsWith('w:')){const e=wsE.get(id.slice(2));P.wsMine.add(id.slice(2));if(e)eids.add(e.id);}else eids.add(id.slice(2));}
  for(const id of eids){const e=by.get(id);if(!e||!e.gusId||e.foreign)continue;gqStamp(id,now);}gqKeep();}
// What is waiting for GUS in this browser: epics whose GUS fields changed, and its own new or edited workstreams.
const wsPend=w=>wsMineOk(w)&&(wsGid(w)?!!(w.gb&&!sameJson(w.gb,wsVals(w))):!!(w.name&&w.name.trim()&&!w.storyId&&w.name!=='Planned in GUS'));
function cadPending(){const out=new Set();if(!P.plan||P.noGusSync)return out;if(!P.gsnap)snapGus();const F=P.gsFail||new Map(),WF=P.wsFail||(P.wsFail=new Map());
  for(const e of P.plan.epics){if(!e.gusId||e.foreign)continue;const j=JSON.stringify(gusSnap(e));if(P.gsnap.get(e.gusId)!==j&&F.get(e.gusId)!==j){out.add(e.id);continue;}
    if(e.workstreams.some(w=>wsPend(w)&&WF.get(w.id)!==JSON.stringify(w)))out.add(e.id);}
  return out;}
// Rows that cannot go to GUS (no GUS epic yet) get their tick as soon as they are saved.
function rsLocal(){const by=new Map((P.plan?P.plan.epics:[]).map(e=>[e.id,e])),ws=new Map();(P.plan?P.plan.epics:[]).forEach(e=>e.workstreams.forEach(w=>ws.set(w.id,e)));const loc=[];
  for(const [id,v] of RS){if(v.s!=='saved')continue;const e=id.startsWith('w:')?ws.get(id.slice(2)):by.get(id.slice(2));if(!e||!e.gusId||e.foreign)loc.push(id);}if(loc.length)rsSet(loc,'local');}
// This page's own "waiting for GUS" entries: P.gqSt (epic id -> the stamps this page wrote), also kept in sessionStorage so they survive a reload of this tab
// (not shared with other tabs): {e:{epicId:[stamps]}, w:[own workstream ids], gone:1 once the page was unloaded}.
P.gqSt=P.gqSt||new Map();P.gqWs=P.gqWs||new Set();P.gqMerged=P.gqMerged||new Set();
const gqKey=()=>H.team&&H.team.Id?'cfs.plan.gqMine.'+H.team.Id:null;
function gqStamp(id,t){P.plan.gq=P.plan.gq||{};P.plan.gq[id]=t;P.gqMine.add(id);P.gqSt.set(id,[...(P.gqSt.get(id)||[]),t].slice(-3));}
function gqKeep(){try{const k=gqKey(),pl=P.plan;if(!k||!pl)return;const o={},w=[];if(pl.gq)for(const id of P.gqMine||[])if(pl.gq[id]!=null&&P.gqSt.has(id))o[id]=P.gqSt.get(id);
  if(Object.keys(o).length){pl.epics.forEach(e=>{if(o[e.id])e.workstreams.forEach(x=>{if(P.wsMine.has(x.id))w.push(x.id);});});sessionStorage.setItem(k,JSON.stringify({e:o,w:w.slice(0,2000),...(P.gqGone?{gone:1}:{})}));}else sessionStorage.removeItem(k);}catch(_){}}
// The page is going away (reload, close, navigation; also inside the GUS Apps frame): mark the record so the next page in this tab may take it back. Requests cut off by the unload finish after this and may rewrite the record: P.gqGone keeps the mark.
window.addEventListener('pagehide',()=>{P.gqGone=1;try{const k=gqKey(),o=k&&JSON.parse(sessionStorage.getItem(k)||'null');if(o&&o.e){o.gone=1;sessionStorage.setItem(k,JSON.stringify(o));}}catch(_){}});
window.addEventListener('pageshow',e=>{if(e.persisted){P.gqGone=0;gqKeep();}}); // restored from the back/forward cache: this page is alive again, drop the gone mark
/** On every planner load: this page's unsent saves to GUS stay pending (a load rebuilds the "already in GUS" snapshot from the dashboard, which would hide them),
 *  and after this tab reloads (the record is marked gone; a duplicated tab whose original is still open is not) the previous page's ones are taken back at once.
 *  Only entries nobody else has taken over (the stamp still matches) are taken, re-stamped and saved like an adopt so no other planner also takes them;
 *  only this tab's own workstreams are marked, so a teammate's new workstream is never created twice. */
function gqReclaim(){try{const k=gqKey(),pl=P.plan;if(!k||!pl||P.noGusSync)return 0;
  if(!P.gqMerged.has(k)){P.gqMerged.add(k);const o=JSON.parse(sessionStorage.getItem(k)||'null');
    if(o&&o.gone&&o.e&&typeof o.e==='object'){for(const [id,a] of Object.entries(o.e))if(Array.isArray(a))P.gqSt.set(id,[...(P.gqSt.get(id)||[]),...a.filter(Number.isFinite)].slice(-3));(Array.isArray(o.w)?o.w:[]).forEach(x=>P.gqWs.add(x));}}
  if(!P.gqSt.size||!pl.gq)return 0;if(!P.gsnap)snapGus();const now=Date.now();let n=0;
  for(const [id,a] of [...P.gqSt]){if(pl.gq[id]==null||!a.includes(pl.gq[id]))continue;const e=pl.epics.find(x=>x.id===id);if(!e||!e.gusId||e.foreign)continue;
    P.gsnap.delete(e.gusId);e.workstreams.forEach(w=>{if(P.gqWs.has(w.id))P.wsMine.add(w.id);});gqStamp(id,now);n++;}
  if(n){gqKeep();queueSave();gusSoon(1500);}return n;}catch(_){return 0;}}
// After a save to GUS: clear this browser's entries in the shared "waiting for GUS" list once they are in GUS.
function cadClear(t0){const pl=P.plan;if(!pl||!pl.gq||P.noGusSync)return;const pend=cadPending();let d=false;
  const here=new Set(pl.epics.map(e=>e.id));for(const id of [...P.gqMine]){if(pend.has(id)||!here.has(id))continue; // another team's entry (team switch) stays this page's
  if(pl.gq[id]!=null&&pl.gq[id]<=t0){delete pl.gq[id];d=true;}P.gqMine.delete(id);P.gqSt.delete(id);}
  if(d){if(!Object.keys(pl.gq).length)delete pl.gq;queueSave();}gqKeep();}
// An edit whose browser closed before its save to GUS: after 2 minutes any open planner takes it over (after a random pause and a fresh read, so two planners rarely both take it).
async function cadAdopt(){const pl=P.plan;if(!pl||!pl.gq||P.cadAdopting||P.noGusSync)return false;const late=Date.now()-120000;
  const ids=Object.entries(pl.gq).filter(([id,t])=>t<late&&!P.gqMine.has(id)).map(x=>x[0]);if(!ids.length)return false;
  P.cadAdopting=true;try{await wait(Math.random()*45000);const g=await call('plan-get',{teamId:H.team.Id});const gq=(g&&g.plan&&g.plan.gq)||{};
    const take=ids.filter(id=>gq[id]!=null&&gq[id]===pl.gq[id]);if(!take.length||!P.plan||P.plan!==pl)return false;
    if(!P.gsnap)snapGus();const now=Date.now();for(const id of take){const e=pl.epics.find(x=>x.id===id);if(!e)continue;if(e.gusId)P.gsnap.delete(e.gusId);e.workstreams.forEach(w=>P.wsMine.add(w.id));gqStamp(id,now);}
    gqKeep();queueSave();return true;}catch(_){return false;}finally{P.cadAdopting=false;}}
let cadRunning=false;
/** A saved workstream edit (dashboard differs from GUS baseline) that no open browser is sending (its editor closed before the push, and nothing is queued for its epic) is taken over at once. */
function adoptOrphanWs(){const pl=P.plan;if(!pl||P.noGusSync)return 0;let n=0;pl.epics.forEach(e=>{if(!e.gusId||e.foreign)return;e.workstreams.forEach(w=>{seedStoryGb(w);if(!P.wsMine.has(w.id)&&wsGid(w)&&w.gb&&!sameJson(w.gb,wsVals(w))&&!(pl.gq&&pl.gq[e.id]!=null&&!P.gqMine.has(e.id))){P.wsMine.add(w.id);n++;}});});return n;}
// What this browser has to send: its own edits (and ones it adopted). A teammate's edits are sent by the teammate's browser.
const gusMine=()=>{const m=P.gqMine||new Set(),by=new Map((P.plan?P.plan.epics:[]).map(e=>[e.id,e]));return [...cadPending()].filter(id=>m.has(id)||(by.get(id)||{workstreams:[]}).workstreams.some(wsMineOk));};
// One save to GUS at a time: an edit saved while one is running is sent right after it.
async function cadPush(manual){if(!P.plan)return;if(cadRunning){P.cadAgain=true;if(manual)P.gsAll=true;return;}cadRunning=true;P.cadAgain=false;const t0=Date.now();if(manual)P.gsAll=true;
  try{if(/^(dirty|error|conflict)$/.test(P.state))await flush(true);await gsPush();P.cadLast=Date.now();
    const slow=(P.gsSlow&&P.gsSlow.size)||(window.apiRateLimited&&window.apiRateLimited());
    // Mark a workstream refused only when the workstream step really ran (not held behind a Save to GUS run or an earlier pass) and it is not being typed in.
    const ran=!P.gsHeld&&(P.wsRan||0)>=t0,ae=document.activeElement,typing=id=>!!(ae&&ae.closest&&ae.closest(`tr[data-wr="${id}"]`));
    if(!P.noGusSync&&!slow&&ran){const bad=[];for(const e of P.plan.epics){if(!e.gusId||e.foreign)continue;for(const w of e.workstreams)if(wsPend(w)&&!typing(w.id)&&P.wsFail.get(w.id)!==JSON.stringify(w)){P.wsFail.set(w.id,JSON.stringify(w));bad.push('w:'+w.id);}}if(bad.length)rsSet(bad,'err');}
    cadClear(t0);P.gusErrN=slow||(P.gsLast&&P.gsLast.err)?(P.gusErrN||0)+1:0;}catch(_){P.gusErrN=(P.gusErrN||0)+1;}finally{cadRunning=false;cadPaint();if(P.cadAgain){P.cadAgain=false;setTimeout(()=>{if(gusMine().length)cadPush();},200);}}}
// Instant save to GUS: a moment after each successful save to ReleaseIQ (so a burst of typing goes as one write), this browser writes the changed epic and workstream fields to GUS.
function gusSoon(ms){if(!P.plan||P.noGusSync)return;clearTimeout(P.gusT);P.gusT=setTimeout(()=>{if(!P.plan)return;if(window.apiRateLimited&&window.apiRateLimited()){gusSoon(5000);return;}if(gusMine().length)cadPush();else rsAfterSync();},ms==null?150:ms);} // nothing left for GUS (e.g. a save that only recorded what GUS now holds): its rows are done
// Safety net: anything of this browser's still waiting (GUS was slow or refused the call, a workstream name was being typed) is retried, with a growing pause after errors; abandoned edits are adopted.
setInterval(()=>{if(!P.plan||!P.el||!P.el.isConnected)return;const now=Date.now();
  if(!cadRunning&&now-(P.gusTry||0)>Math.min(60000,3000*Math.pow(2,P.gusErrN||0))&&!(window.apiRateLimited&&window.apiRateLimited())&&!/^(saving|dirty)$/.test(P.state)){P.gusTry=now;
    adoptOrphanWs();
    if(gusMine().length&&!editing())cadPush();else if(now-(P.adoptTry||0)>60000){P.adoptTry=now;cadAdopt().then(t=>{if(t)setTimeout(()=>cadPush(),1500);});}}
  cadPaint();},1000);
// Leaving a workstream name: it can now be created in GUS.
document.addEventListener('focusout',ev=>{if(P.el&&ev.target&&P.el.contains(ev.target)&&ev.target.closest&&ev.target.closest('tr[data-wr]'))gusSoon(200);});
// Closing the tab with edits that have not reached GUS: send them now and ask the browser to confirm leaving.
window.addEventListener('beforeunload',ev=>{if(!P.plan)return;const mine=gusMine();if(!mine.length)return;try{cadPush();}catch(_){}ev.preventDefault();ev.returnValue='';});
// Small dimensional tiles for the schedule bar, drawn like the side-bar glyphs: gradient tile, lower edge, gloss, white cloud and arrow.
const CAD_CLK='<svg class="pl-cad-clk" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.3 1.5"/></svg>';
function cadIco(d){const t=d==='up'?['#7cc8ff','#2c7fd8','#1d5fa6']:['#7fe3d6','#1fa59a','#13766e'],id='cadg-'+d,a=d==='up'?'M24 37V22m-6 5 6-6 6 6':'M24 21v15m-6-5 6 6 6-6';
  return `<span class="pl-cad-ico" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t[0]}"/><stop offset="1" stop-color="${t[1]}"/></linearGradient><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect x="3" y="6" width="42" height="40" rx="12" fill="${t[2]}"/><rect x="3" y="3" width="42" height="40" rx="12" fill="url(#${id})"/><path d="M6 17C6 8 13 4 24 4s18 4 18 13c-6-5-12-6-18-6S12 12 6 17z" fill="url(#${id}g)"/><g style="filter:drop-shadow(0 1.5px 0 rgba(0,0,0,.28))"><path d="M15 31a6 6 0 0 1 1-11.9A8.5 8.5 0 0 1 32.6 17 6.5 6.5 0 0 1 34 30" fill="#fff" opacity=".95"/><path d="${a}" stroke="${t[2]}" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></svg></span>`;}
function cadPaint(){const el=P.el&&P.el.querySelector('#pl-cad');if(!el||!P.plan)return;const c=cadOf(),now=Date.now(),pend=gusMine().length,gs=P.gs||{},busy=cadRunning||gs.state==='syncing'||gs.state==='queued';
  const lastPush=P.cadLast||((GSL()[0]||{}).at)||0,lastPull=(P.gsync&&P.gsync.t)||P.autoPullAt||0,pulling=P.autoBusy||(P.gsync&&P.gsync.s==='run');
  const sel=(k,L,v)=>`<select class="pl-cad-sel" data-cad="${k}" aria-label="How often changes are pulled from GUS" title="Pull changes from GUS every…">${L.map(([m,l])=>`<option value="${m}"${m===v?' selected':''}>${l}</option>`).join('')}</select>`;
  const pill=(k,t,tip)=>`<b class="pl-cad-st ${k}"${tip?` title="${tip}"`:''}><i aria-hidden="true"></i>${t}</b>`,
    tm=(k,on,off)=>on?`<span class="pl-cad-tm" title="Next pull from GUS in">${CAD_CLK}<time data-cad-t="${k}"></time></span>`:`<span class="pl-cad-tm off">${off}</span>`;
  const up=busy?pill('run','Saving'):P.noGusSync?pill('wait','Via teammate','Your edits go to GUS through a teammate who can write to GUS'):pend?pill('wait',`${pend} waiting`,'Retried automatically; Save now sends them at once'):pill('ok','In sync','Each saved edit is written to GUS within a few seconds');
  const dn=(pulling?pill('run','Pulling'):pill('ok','Up to date'))+(c.pull&&!pulling?tm('pull',true,''):'');
  // From GUS on the left, To GUS on the right; the middle shows a running sync (the Save to GUS run shows its own bar there instead).
  const runOn=P.run&&P.run.state==='running',mids=[];
  if(busy&&!runOn)mids.push(`Saving to GUS · ${gs.step==='workstreams'?'workstreams':`${gs.total||''} epic${gs.total===1?'':'s'}`.trim()}`);
  if(pulling)mids.push('Pulling from GUS');
  const mid=mids.length?`<div class="pl-cad-mid" role="status"><span>${mids.join(' · ')}</span><progress aria-label="${mids.join(', ')}"></progress></div>`:'';
  const h=`<div class="pl-cad-r pull">${cadIco('dn')}<em>From GUS</em>${dn}${lastPull?`<span class="pl-cad-l" title="Last pulled from GUS">${hmTxt(lastPull)}</span>`:''}${sel('pull',CAD_PULL,c.pull)}</div>`+mid+
    `<div class="pl-cad-r push">${cadIco('up')}<em>To GUS</em>${up}${lastPush?`<span class="pl-cad-l" title="Last saved to GUS">${hmTxt(lastPush)}</span>`:''}<button type="button" class="text-button" data-cad-now="push"${busy||!pend?' disabled':''}>Save now</button></div>`;
  // Save to GUS and Pull from GUS (the planner's own buttons) sit at the end of their row; they are moved, not copied, so their handlers and state stay.
  const cm=document.getElementById('pl-commit'),rf=document.getElementById('pl-refresh-gus');
  if(el.dataset.h!==h){const f=document.activeElement&&el.contains(document.activeElement)?document.activeElement:null;
    if(!(f&&f.tagName==='SELECT')){const k=f&&f.dataset.cadNow;el.dataset.h=h;el.innerHTML=h;if(k){const nb=el.querySelector(`[data-cad-now="${k}"]`);if(nb)nb.focus();}
      var refocus=f&&(f===cm||f===rf)?f:null;}}
  {const ru=el.querySelector(':scope>.pl-cad-r.push'),rd=el.querySelector(':scope>.pl-cad-r.pull');if(cm&&ru&&cm.parentNode!==ru)ru.appendChild(cm);if(rf&&rd&&rf.parentNode!==rd)rd.appendChild(rf);if(refocus)refocus.focus();}
  const tl=el.querySelector('[data-cad-t="pull"]');
  if(tl)tl.textContent=mmss((P.cadPull||nextPullAt(now))+P.cadJit-now);} // counts down to when this browser actually pulls (shared time plus its own few seconds)
document.addEventListener('click',ev=>{const b=ev.target.closest&&ev.target.closest('[data-cad-now]');if(!b||!P.plan)return;if(b.dataset.cadNow==='push')cadPush(true);else document.getElementById('pl-refresh-gus')?.click();});
document.addEventListener('change',ev=>{const s=ev.target.closest&&ev.target.closest('select[data-cad]');if(!s||!P.plan)return;if(s.dataset.cad!=='pull')return;const c=cadOf();c.pull=Number(s.value);P.plan.sync=c;P.cadPull=0;
  window.toast?.((c.pull?`Changes are now pulled from GUS every ${CAD_PULL.find(x=>x[0]===c.pull)[1]}.`:'Automatic Pull from GUS is off. Use Pull now.'),false);
  queueSave(0);s.blur();cadPaint();});
// GUS was slow for some epics: they stay unsynced and are sent again in 30 s (no error shown).
function gsLater(){clearTimeout(P.gsLaterT);P.gsLaterT=setTimeout(()=>{if(P.plan&&!(window.apiRateLimited&&window.apiRateLimited()))gsPush();else gsLater();},30000);}
async function syncGus(){
  if(!P.plan||P.noGusSync)return;if(!P.gsnap)snapGus();
  P.gsLast={n:0,bad:0,err:''};P.gsSlow=null;
  const F=P.gsFail=P.gsFail||new Map(); // an epic GUS refused stays unsynced but is not re-sent (or re-toasted) on every autosave until it changes again
  const all=P.gsAll;P.gsAll=false;const todo=P.plan.epics.filter(e=>{if(!e.gusId||e.foreign||(!all&&!P.gqMine.has(e.id)))return false;const j=JSON.stringify(gusSnap(e));return P.gsnap.get(e.gusId)!==j&&F.get(e.gusId)!==j;});if(!todo.length)return;
  const sent=todo.map(e=>({e,s:gusSnap(e)}));P.gsLast.n=sent.length;if(P.gs){P.gs.total=sent.length;P.gsPaint&&P.gsPaint();}
  try{
    const r=await callSliced('plan-sync-epics',{teamId:H.team.Id,epics:sent.map(x=>{let was={};try{was=JSON.parse(P.gsnap.get(x.e.gusId)||'{}');}catch(_){}const o={gusId:x.e.gusId,...x.s};for(const k of ['name','leadId','releaseId','effort','outcome'])if(k in was&&JSON.stringify(x.s[k])===JSON.stringify(was[k]))delete o[k];if(x.s.doc===(was.doc||''))delete o.doc;/* the doc link only when it changed; an empty one never clears GUS unless GUS last agreed on a link (r115.12) *//* only the fields that changed since GUS last agreed */if(!x.s.projectId||x.s.projectId===was.projectId)delete o.projectId;const rl={};for(const k of Object.keys(ROLES)){const now=(x.s.roles||{})[k]||'',old=(was.roles||{})[k];if(now!==(old||'')&&!(now===''&&old===undefined))rl[k]=now;}if(Object.keys(rl).length)o.roles=rl;else delete o.roles;return o;})},'epics',sent.length<=8?2:10,'save',SAVE_PAR);
    let bad=0,slow=0;P.gsSlow=new Set();r.results.forEach((x,i)=>{if(x.ok){P.gsnap.set(sent[i].e.gusId,JSON.stringify(sent[i].s));F.delete(sent[i].e.gusId);}else if(isSlow(x.err)){slow++;P.gsSlow.add(sent[i].e.id);}else{F.set(sent[i].e.gusId,JSON.stringify(sent[i].s));bad++;P.gsLast.bad++;P.gsLast.err=x.err||'';window.toast?.(`GUS did not update “${sent[i].e.name}”: ${x.err}`,true);}});
    const okN=sent.length-bad-slow;if(!bad&&okN)window.toast?.(`Updated ${okN} epic${okN>1?'s':''} in GUS.`,false);
    if(slow)gsLater();
  }catch(e){if(/restricted/i.test(e.message))P.noGusSync=true;else if(isSlow(e)){P.gsSlow=new Set(sent.map(x=>x.e.id));gsLater();}else {P.gsLast.err=e.message;window.toast?.('GUS update failed: '+e.message,true);}}
}
/** Save a plan to GUS Apps in small requests (a plan in one request exceeds the host limit, HTTP 413): the epics that differ from `baseJson` in groups, each changed plan field alone, then the epic order. Halves the piece size on every 413. Returns the last response. */
function planSaveParts(plan,baseJson,whole){
  const lim=P.chunk||24000;
  if(whole.length<Math.min(lim,24000)&&!P.patch413)return [{plan}];
  let base;try{base=JSON.parse(baseJson||'null')||{epics:[]};}catch(_){base={epics:[]};}
  const old=new Map((base.epics||[]).map(e=>[e.id,JSON.stringify(e)])),{epics,...rest}=plan,groups=[[]];let n=0;
  for(const e of epics.filter(e=>old.get(e.id)!==JSON.stringify(e))){const l=JSON.stringify(e).length;if(n&&n+l>lim){groups.push([]);n=0;}groups[groups.length-1].push(e);n+=l;}
  const out=groups.filter(g=>g.length).map(g=>({patch:{epics:g}}));let rp={},rn=0;const fl=()=>{if(Object.keys(rp).length)out.push({patch:{restPart:rp}});rp={};rn=0;};
  for(const [k,v] of Object.entries(rest)){if(JSON.stringify(v)===JSON.stringify(base[k]))continue;const l=JSON.stringify(v===undefined?null:v).length+k.length;if(rn&&rn+l>lim)fl();rp[k]=v===undefined?null:v;rn+=l;}fl();
  out.push({patch:{order:epics.map(e=>e.id),keep:Object.keys(rest)}});return out;
}
async function planSaveChunked(plan,revision,baseJson){
  const whole=JSON.stringify(plan);let rev=revision;
  for(;;){
    try{let r;for(const part of planSaveParts(plan,baseJson,whole)){r=await call('plan-save',{teamId:H.team.Id,...part,revision:rev});rev=r.revision;}return r;}
    catch(e){if(!/413/.test(e.message)||(P.patch413&&(P.chunk||24000)<=1500))throw e;P.chunk=P.patch413?Math.max(1500,Math.floor((P.chunk||24000)/2)):P.chunk;P.patch413=1;}
  }
}
/** Save the plan to the shared backend right now (not after the autosave delay), so what was just created in GUS shows for every user of the team. If someone else saved first, add this epic to their latest plan and retry once. */
async function persistNow(epic,project){
  clearTimeout(P.timer);setState('dirty');
  await flush(true);
  if(P.state==='saved')return true;
  if(P.state!=='conflict')return false;
  try{
    const g=await call('plan-get',{teamId:H.team.Id}),sp=g.plan,spBase=JSON.stringify(sp);
    if(!sp.epics.some(x=>x.id===epic.id||(x.gusId&&x.gusId===epic.gusId))){
      if(!sp.projects.some(x=>x.id===project.id))sp.projects.push(project);
      sp.epics.push(epic);
    }
    const r=await planSaveChunked(sp,g.revision,spBase);
    P.plan=r.plan.window&&r.plan.window.start?r.plan:{...r.plan,window:emptyPlan().window};P.rev=r.revision;P.plan.epics.forEach(deriveLine);setBase();snapGus();draw();setState('saved');
    return true;
  }catch(_){setState('error');return false;}
}
/** + on an epic row: a new empty workstream line (ABL unless the epic is BTL) at the end of its list, edited in place. Once it has a name it is created in GUS in the background. */
function addWsRow(e){
  const w={id:uid('w'),name:'',priority:e.priority||0,...ownerDefault(e),days:0,sprint:'',line:e.line==='BTL'?'BTL':'ABL'};
  e.workstreams.push(w);setCollapsed('p:'+e.projectId,false);setCollapsed('e:'+e.id,false);draw();queueSave();
  const i=P.el.querySelector(`tr[data-wr="${w.id}"] [data-f="name"]`);if(i){i.scrollIntoView({block:'nearest'});i.focus();}
}
/** Workstreams with a name that exist only in the plan are created in GUS as "WS: " stories under their epic, in the background. */
async function syncWs(){
  const pl=P.plan;if(!pl||P.wsBusy)return;P.wsRan=Date.now();
  const todo=[];pl.epics.forEach(e=>{if(e.gusId&&!e.foreign)e.workstreams.forEach(w=>{if(wsMineOk(w)&&w.name&&w.name.trim()&&!w.gusId&&!w.storyId&&w.name!=='Planned in GUS'&&!(document.activeElement&&document.activeElement.closest&&document.activeElement.closest(`tr[data-wr="${w.id}"]`)&&document.activeElement.matches('[data-f="name"]')))todo.push([e,w]);});});
  if(!todo.length)return;const tags=(P.refs&&P.refs.tags)||[],key='ri-ws-tag-'+H.team.Id,tagId=defTag(tags,key)||(tags[0]&&tags[0].id)||'';
  if(!tagId){window.toast?.('Workstreams could not be created in GUS: no product tag is available for this team.',true);return;}
  P.wsBusy=true;let ok=0,bad=0;
  for(const [e,w] of todo){
    try{const pr=pl.projects.find(x=>x.id===e.projectId)||{name:''};
      const sent=wsVals(w);
      const r=await call('plan-create-workstream',{teamId:H.team.Id,workstream:{epicGusId:e.gusId,name:w.name.trim(),assigneeId:wsEngs(w)[0]||'',tagId,days:w.days||0,projectShort:projShort(pr)}});
      if(P.plan!==pl)break;w.gusId=r.gusId;if(r.created)w.gb=sent;/* GUS now holds what was sent; an owner or days edit made later is a change to send (without this baseline it was never pushed) */ok++;}
    catch(x){bad++;window.toast?.(`GUS did not create workstream “${w.name}”: ${x.message}`,true);}
  }
  P.wsBusy=false;
  if(ok){window.toast?.(`Created ${ok} workstream${ok>1?'s':''} in GUS and saved for the whole team.`,false);snapGus();queueSave();}
}
/** The plan as last agreed with the server: the common ancestor for merging when two people edit at once. */
function setBase(){P.base=P.plan?JSON.stringify(P.plan):null;}
/** Someone else saved first. Merge their changes with ours; silent when nothing overlaps, otherwise keep ours and say what overlapped. */
// Who saved the crossing change and which items it touched (short, for the notice).
function clashOf(base,theirs){const b=new Map(((base&&base.epics)||[]).map(e=>[e.id,JSON.stringify(e)])),ch=((theirs&&theirs.epics)||[]).filter(e=>b.get(e.id)!==JSON.stringify(e)).map(e=>'“'+String(e.name||'(unnamed epic)').slice(0,40)+'”');
  const what=ch.length?ch.slice(0,2).join(', ')+(ch.length>2?` +${ch.length-2} more`:''):'plan settings';return {who:(theirs&&theirs.savedBy&&theirs.savedBy.name)||'',what};}
async function reconcile(my,quiet,tries){
  const M=window.PlanMerge;tries=tries||0;
  try{
    if(!M||!P.base)throw new Error('changed');
    const g=await call('plan-get',{teamId:H.team.Id});if(my!==P.seq)return;
    try{P.clash=clashOf(JSON.parse(P.base),g.plan);}catch(_){}
    const mine=JSON.stringify(P.plan),out=M.merge3(JSON.parse(P.base),P.plan,g.plan);
    const r=await planSaveChunked(out.plan,g.revision,JSON.stringify(g.plan));if(my!==P.seq)return;
    const keep=JSON.parse(mine),saved=r.plan.window&&r.plan.window.start?r.plan:{...r.plan,window:emptyPlan().window};
    const typed=JSON.stringify(P.plan)!==mine;
    P.plan=typed?M.merge3(keep,P.plan,saved).plan:saved;P.rev=r.revision;P.base=JSON.stringify(saved);P.plan.epics.forEach(deriveLine);
    if(!P.gsnap)snapGus();
    draw();setState(typed?'dirty':'saved');if(typed)queueSave();
    rsSet([...RS].filter(([,v])=>v.s==='saving').map(([id])=>id),'saved');
    if(out.conflicts.length)conflictDialog(out.conflicts);
    rsLocal();cadPaint();
  }catch(e){if(my!==P.seq)return;if(/changed/i.test(e.message)&&tries<2&&M&&P.base){await wait(800+Math.random()*1600);if(my!==P.seq)return;return reconcile(my,quiet,tries+1);} // another save crossed again: merge again
    setState(/changed/i.test(e.message)?'conflict':'error');if(!quiet&&!/changed/i.test(e.message))window.toast?.(e.message,true);}
}
const fmtV=v=>v==null||v===''?'(empty)':typeof v==='object'?JSON.stringify(v):String(v);
function setAt(node,path,val){
  for(let i=0;i<path.length-1;i++){const k=path[i];node=Array.isArray(node)?node.find(x=>x&&x.id===k):node&&node[k];if(!node)return false;}
  node[path[path.length-1]]=val;return true;
}
/** Only shown when a teammate changed the very same value we did: our value was kept, and each overlap can be switched to theirs. */
function conflictDialog(list){
  const fields=list.filter(c=>c.field);
  if(!fields.length){window.toast?.('Kept, because it was deleted and edited at the same time: '+list.map(c=>c.label).join('; '),true);return;}
  const el=openModal('A teammate edited the same thing',`<p class="note">Your changes and a teammate's were saved together. These values were changed by both of you, so yours were kept. Tick any you would rather replace with theirs.</p>
  <div class="pl-cf">${fields.map((c,i)=>`<label class="pl-cf-r"><input type="checkbox" data-i="${i}"><span><b>${esc(c.label)}</b> · ${esc(c.field)}<br><span class="pl-cf-m">You: ${esc(fmtV(c.mine))}</span> <span class="pl-cf-t">Theirs: ${esc(fmtV(c.theirs))}</span></span></label>`).join('')}</div>
  <div class="nd-actions"><button type="button" class="button" data-close>Keep mine</button><button type="button" class="button primary" id="pl-cf-ok">Use ticked theirs</button></div>`,null);
  el.querySelector('#pl-cf-ok').onclick=()=>{
    let n=0;el.querySelectorAll('input:checked').forEach(b=>{const c=fields[+b.dataset.i];if(setAt(P.plan,c.p,c.theirs))n++;});
    closeModal();if(n){P.plan.epics.forEach(deriveLine);draw();queueSave();}
  };
}
/** Per-row save status in the grid (like the VegaCache onboarding table): spinner while an edited epic saves to GUS Apps and then syncs to GUS, a green tick once it is in GUS (plan-only and BTL rows: once saved), a red mark if GUS refused it. */
const RS=new Map(); // 'e:<epicId>' (epic fields) or 'w:<workstreamId>' -> {s:'saving'|'saved'|'gus'|'err', at}
// Which rows changed since the last save: an epic's own fields light its row, a workstream edit lights that workstream's row.
function rsDiff(base,plan){const out=[];const own=e=>{const {workstreams,...r}=e;return JSON.stringify(r);},bw=new Map(),be=new Map();
  for(const e of (base.epics||[])){be.set(e.id,own(e));for(const w of (e.workstreams||[]))bw.set(w.id,JSON.stringify(w));}
  for(const e of plan.epics){if(be.get(e.id)!==own(e))out.push('e:'+e.id);for(const w of (e.workstreams||[]))if(bw.get(w.id)!==JSON.stringify(w))out.push('w:'+w.id);}return out;}
const rsSet=(ids,s)=>{const t=Date.now();for(const id of ids)RS.set(id,{s,at:t});rsPaint();};
function rsPaint(){if(!P.el||!P.el.isConnected)return;const now=Date.now();
  for(const [id,v] of RS){if((v.s==='gus'||v.s==='local')&&now-v.at>8000){RS.delete(id);}} // a refused change keeps its red mark and Retry until it reaches GUS
  P.el.querySelectorAll('.pl-rst').forEach(x=>{if(!RS.has(x.dataset.rs)){if(x.nextElementSibling&&x.nextElementSibling.matches('.pl-rst-retry'))x.nextElementSibling.remove();x.remove();}});
  for(const [id,v] of RS){const ws=id.startsWith('w:'),td=P.el.querySelector(ws?`tr[data-wr="${CSS.escape(id.slice(2))}"] td.c-ws`:`tr[data-e="${CSS.escape(id.slice(2))}"] td.c-name`);if(!td)continue;let i=td.querySelector('.pl-rst');if(!i){i=document.createElement('span');i.className='pl-rst';i.dataset.rs=id;i.setAttribute('role','status');const inp=ws&&td.querySelector('input'),nw=!ws&&td.querySelector('.pl-nmw');if(inp)inp.after(i);else if(nw)nw.appendChild(i);else td.appendChild(i);} // epics: at the end of the icon line, after + WS
    const k=v.s==='gus'||v.s==='local'?'ok':v.s==='err'?'bad':v.s==='saved'?'wait':'run',lab=v.s==='saving'?'Saving this change…':v.s==='saved'?cadRowTip():v.s==='gus'?'Saved to GUS':v.s==='local'?'Saved. This epic is not in GUS yet: Save to GUS creates it.':'GUS did not accept this change. Open Notifications for the reason.';
    if(i.dataset.k!==k){i.dataset.k=k;i.className='pl-rst '+k+(k==='ok'&&now-v.at<1500?' fx':'');i.innerHTML=k==='ok'||k==='wait'?'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>':k==='bad'?'!':'';
      const nx=i.nextElementSibling,has=nx&&nx.matches('.pl-rst-retry');
      if(k==='bad'&&!has){const b=document.createElement('button');b.type='button';b.className='pl-rst-retry';b.dataset.rsRetry=id;b.textContent='Retry';b.title='Send this change to GUS again';b.setAttribute('aria-label','Retry saving this '+(ws?'workstream':'epic')+' to GUS');i.after(b);}
      else if(k!=='bad'&&has)nx.remove();}
    if(i.title!==lab){i.title=lab;i.setAttribute('aria-label',lab);}}}
setInterval(rsPaint,800);
// Retry next to a red mark: clear the refusal so this browser sends the epic or workstream again now (it waits for the next edit otherwise).
function rsRetry(id){const ws=id.startsWith('w:'),k=id.slice(2);
  if(ws){(P.wsFail||new Map()).delete(k);(P.wsMine||(P.wsMine=new Set())).add(k);}
  else{const e=P.plan&&P.plan.epics.find(x=>x.id===k);if(e&&e.gusId&&P.gsFail)P.gsFail.delete(e.gusId);(P.gqMine||(P.gqMine=new Set())).add(k);}
  rsSet([id],'saved');cadPush(true);}
document.addEventListener('click',ev=>{const b=ev.target.closest&&ev.target.closest('.pl-rst-retry');if(!b)return;ev.preventDefault();ev.stopPropagation();rsRetry(b.dataset.rsRetry);},true);
// Teammates' saves arriving while someone is typing: the data updates at once (edits find their row by id), the grid redraws as soon as no cell is being edited, so focus and the typed text are never lost.
const modalOpen=()=>[...document.querySelectorAll('[role=dialog],.pl-modal')].some(x=>x.offsetParent||x.getClientRects().length);
const editing=()=>{const a=document.activeElement;return !!(a&&P.el&&P.el.contains(a)&&a.matches('input,select,textarea,[contenteditable]'));};
function softDraw(){if(editing()||modalOpen())P.pendDraw=true;else{P.pendDraw=false;drawKeep();}}
setInterval(()=>{if(P.pendDraw&&P.el&&P.el.isConnected&&!editing()&&!modalOpen()){P.pendDraw=false;drawKeep();}},1500);
// Full refresh every 90 s for changes made outside the journal (GUS ids after Save to GUS, deletes): taken as-is when nothing is waiting to save, otherwise merged silently.
let livePoll=0;setInterval(async()=>{if(livePoll||!P.plan||!P.el||!P.el.isConnected||document.hidden||P.state!=='saved'||(window.apiRateLimited&&window.apiRateLimited())||!H.team)return;
  livePoll=1;const seq=P.seq,base=P.base;try{const g=await call('plan-get',{teamId:H.team.Id});if(seq!==P.seq||base!==P.base||P.state!=='saved'||!g||!g.plan)return;
    const saved=g.plan.window&&g.plan.window.start?g.plan:{...g.plan,window:emptyPlan().window},sj=JSON.stringify(saved);P.rev=g.revision;for(const id of ((g.edits&&g.edits.recent)||[]))P.ej.ids.add(id);
    if(g.edits)maybeCompact(g.edits.n,g.edits.oldest,g.edits.at);if(sj===P.base)return;
    const mine=JSON.stringify(P.plan)!==P.base;adoptGs(JSON.parse(P.base),P.plan,saved);P.plan=mine&&window.PlanMerge?window.PlanMerge.merge3(JSON.parse(P.base),P.plan,saved).plan:JSON.parse(sj);P.base=sj;P.plan.epics.forEach(deriveLine);if(mine)queueSave();softDraw();}
  catch(_){/* quiet: the next poll or save catches up */}finally{livePoll=0;}},90000);
// After a GUS sync: every row that was saved is now either in GUS (tick) or refused (red); a slow GUS keeps it spinning until the retry.
function rsAfterSync(slowIds){const F=P.gsFail||new Map(),by=new Map((P.plan?P.plan.epics:[]).map(e=>[e.id,e]));const ok=[],bad=[];
  for(const [id,v] of RS){if(v.s!=='saved')continue;if(id.startsWith('w:')){ok.push(id);continue;}const e=by.get(id.slice(2));if(!e){RS.delete(id);continue;}if(slowIds&&slowIds.has(e.id))continue;(e.gusId&&F.has(e.gusId)?bad:ok).push(id);}
  rsSet(ok,'gus');rsSet(bad,'err');}
// ── Edit journal (the VegaCache delta model) ──
// Each save sends only the fields this person changed as a small edit; the server appends it without any revision check, so saves never clash.
// Teammates' edits arrive every few seconds and are applied wherever this browser has no unsaved change of the same field; the later edit of a field wins.
P.cid=P.cid||('t'+Math.random().toString(36).slice(2,12));P.ej=P.ej||{cur:0,ids:new Set()};P.seenAt=P.seenAt||new Map();
const editId=()=>(Date.now().toString(36)+Math.random().toString(36).slice(2,10)).slice(0,24);
function ejSeed(g){const e=(g&&g.edits)||{};P.ej={cur:Math.max(0,(Number(e.at)||Date.now())-30000),ids:new Set(Array.isArray(e.recent)?e.recent:[])};P.seenAt=new Map();}
function applyTeam(edits){const O=window.PlanOps;if(!O||!P.plan||!edits||!edits.length)return 0;let base;try{base=JSON.parse(P.base||'null');}catch(_){base=null;}if(!base)return 0;
  const oldBase=JSON.parse(P.base),mine=JSON.parse(JSON.stringify(P.plan)),dirty=new Set(O.diffOps(oldBase,P.plan).map(O.opKey));let n=0;
  for(const e of edits){if(!e||!e.id||P.ej.ids.has(e.id)||!Array.isArray(e.ops))continue;P.ej.ids.add(e.id);
    const ops=e.ops.filter(op=>{const k=O.opKey(op);if((P.seenAt.get(k)||0)>e.at)return false;P.seenAt.set(k,e.at);return true;});if(!ops.length)continue;
    O.applyOps(base,ops);O.applyOps(P.plan,ops,op=>!dirty.has(O.opKey(op)));n++;}
  if(!n)return 0;P.base=JSON.stringify(base);adoptGs(oldBase,mine,base);P.plan.epics.forEach(deriveLine);softDraw();cadPaint();return n;}
// Folding the journal into the full copy runs in the background from any open planner (one wins; nobody waits for it).
function maybeCompact(n,oldest,now){if(!n||!H.team||Date.now()-(P.compactAt||0)<60000)return;if(n<15&&!(oldest&&now-oldest>90000))return;P.compactAt=Date.now();
  const tid=H.team.Id;setTimeout(()=>{if(!(window.apiRateLimited&&window.apiRateLimited()))call('plan-compact',{teamId:tid}).catch(()=>{});},Math.random()*20000);}
setInterval(async()=>{if(P.ejBusy||!P.plan||!P.base||!P.el||!P.el.isConnected||document.hidden||!H.team||!window.PlanOps||(window.apiRateLimited&&window.apiRateLimited()))return;
  P.ejBusy=1;const seq=P.seq;try{const r=await call('plan-edits',{teamId:H.team.Id,after:P.ej.cur,cid:P.cid});if(seq!==P.seq||!r)return;applyTeam(r.edits||[]);P.ej.cur=Math.max(P.ej.cur,Number(r.cur)||0);maybeCompact(r.n,r.oldest,(Number(r.cur)||0)+30000);}
  catch(_){/* quiet: the next poll catches up */}finally{P.ejBusy=0;}},6000);
async function flush(quiet){
  clearTimeout(P.timer);if(P.inflight)await P.inflight;if(P.state!=='dirty'&&P.state!=='error'&&P.state!=='conflict')return P.inflight;
  const O=window.PlanOps;if(!O||!P.base)return flushWhole(quiet);
  const my=P.seq;setState('saving');
  if(dedupeWs(P.plan))draw();
  let rsIds=[];try{const b=JSON.parse(P.base||'null');if(b)rsIds=rsDiff(b,P.plan);}catch(_){}
  cadMark(rsIds);
  const sent=JSON.stringify(P.plan),ops=O.diffOps(JSON.parse(P.base),P.plan);
  if(rsIds.length<=60)rsSet(rsIds,'saving');else rsIds=[];
  // About 18 KB per request, so no request is near the GUS Apps size limit.
  const chunks=[];{let cur=[],n=0;for(const op of ops){const l=JSON.stringify(op).length;if(cur.length&&(n+l>18000||cur.length>=400)){chunks.push(cur);cur=[];n=0;}cur.push(op);n+=l;}if(cur.length)chunks.push(cur);}
  P.inflight=(async()=>{for(const c of chunks){const r=await call('plan-edit',{teamId:H.team.Id,edit:{id:editId(),cid:P.cid,ops:c}});if(my!==P.seq)return;
      const b=JSON.parse(P.base);O.applyOps(b,c);P.base=JSON.stringify(b);for(const op of c)P.seenAt.set(O.opKey(op),Number(r&&r.at)||Date.now());P.myEditAt=Date.now();}})().then(()=>{if(my!==P.seq)return;
    rsSet(rsIds.filter(id=>(RS.get(id)||{}).s==='saving'),'saved');if(P.state==='saving'){const left=O.diffOps(JSON.parse(P.base),P.plan).length;setState(left?'dirty':'saved');if(left)queueSave(400);if(JSON.stringify(P.plan)===sent)P.userEdit=false;}rsLocal();cadPaint();gusSoon();},
    e=>{if(my!==P.seq)return;setState('error');P.errAt=Date.now();if(!quiet)window.toast?.(e.message,true);});
  return P.inflight;
}
/** Fallback when the edit journal script is missing (old cached page): the earlier whole-plan save. */
async function flushWhole(quiet){
  clearTimeout(P.timer);if(P.inflight)await P.inflight;if(P.state!=='dirty'&&P.state!=='error'&&P.state!=='conflict')return P.inflight;
  const my=P.seq;setState('saving');
  if(dedupeWs(P.plan))draw(); // duplicate workstreams bloat the save past the GUS Apps request limit (HTTP 413): fold them first
  let rsIds=[];try{const b=JSON.parse(P.base||'null');if(b)rsIds=rsDiff(b,P.plan);}catch(_){}
  cadMark(rsIds);
  const sent=JSON.stringify(P.plan);
  if(rsIds.length<=60)rsSet(rsIds,'saving');else rsIds=[]; // a bulk change (import, pull) does not light up every row
  // A large plan does not fit in one GUS Apps request (HTTP 413): send only the epics that changed since the last save.
  // Sent in chunks of about 40 KB so no single request exceeds the GUS Apps size limit (HTTP 413); only the last chunk carries the order and the other plan fields.
  // The size of one request adapts: it starts at 24 KB and halves every time GUS Apps answers HTTP 413 (down to 1.5 KB, one epic at a time). The plan fields (people, projects, order) go in their own last request.
  const lim=()=>P.chunk||24000;
  const parts=()=>{if(sent.length<Math.min(lim(),24000)&&!P.patch413)return [{plan:P.plan}];try{const base=JSON.parse(P.base||'null')||{epics:[]};const old=new Map((base.epics||[]).map(e=>[e.id,JSON.stringify(e)])),{epics,...rest}=P.plan,ch=epics.filter(e=>old.get(e.id)!==JSON.stringify(e)),groups=[[]];let n=0;
      for(const e of ch){const l=JSON.stringify(e).length;if(n&&n+l>lim()){groups.push([]);n=0;}groups[groups.length-1].push(e);n+=l;}
      const out=groups.filter(g=>g.length).map(g=>({patch:{epics:g}}));let rp={},rn=0;const flushRest=()=>{if(Object.keys(rp).length)out.push({patch:{restPart:rp}});rp={};rn=0;};
      for(const [k,v] of Object.entries(rest)){if(JSON.stringify(v)===JSON.stringify(base[k]))continue;const l=JSON.stringify(v===undefined?null:v).length+k.length;if(rn&&rn+l>lim())flushRest();rp[k]=v===undefined?null:v;rn+=l;}flushRest();
      out.push({patch:{order:epics.map(e=>e.id),keep:Object.keys(rest)}});return out;}catch(_){return [{plan:P.plan}];}};
  // Normal inline edits send only what this person changed (before/after); the server merges it into teammates' saves, so nobody has to reload.
  const change=(()=>{try{const base=JSON.parse(P.base||'null');if(!base||!window.PlanMerge)return null;const bm=new Map((base.epics||[]).map(e=>[e.id,e])),pm=new Map(P.plan.epics.map(e=>[e.id,e])),epics=[];
      for(const e of P.plan.epics){const b=bm.get(e.id);if(!b||JSON.stringify(b)!==JSON.stringify(e))epics.push({id:e.id,before:b||null,after:e});}
      for(const b of (base.epics||[]))if(!pm.has(b.id))epics.push({id:b.id,before:b,after:null});
      const {epics:_a,...pr}=P.plan,{epics:_b,...br}=base,rest={};for(const k of new Set([...Object.keys(pr),...Object.keys(br)]))if(JSON.stringify(pr[k])!==JSON.stringify(br[k]))rest[k]={before:br[k]===undefined?null:br[k],after:pr[k]===undefined?null:pr[k]};
      const o=P.plan.epics.map(e=>e.id),bo=(base.epics||[]).map(e=>e.id),c={epics,rest,...(JSON.stringify(o.filter(id=>bm.has(id)))!==JSON.stringify(bo.filter(id=>pm.has(id)))?{order:o,baseOrder:bo}:{})};
      return JSON.stringify(c).length<Math.min(lim(),24000)?c:null;}catch(_){return null;}})();
  const send=async()=>{if(change){const r=await call('plan-save',{teamId:H.team.Id,change});r.merged=true;return r;}let rev=P.rev,r;for(const part of parts()){r=await call('plan-save',{teamId:H.team.Id,...part,revision:rev});rev=r.revision;}return r;};
  P.inflight=send().then(r=>{if(my!==P.seq)return;P.rev=r.revision;
    if(r.merged&&r.plan){const saved=r.plan.window&&r.plan.window.start?r.plan:{...r.plan,window:emptyPlan().window},sj=JSON.stringify(saved);
      if(sj!==sent){const typed=JSON.stringify(P.plan)!==sent;try{adoptGs(JSON.parse(P.base||'null'),JSON.parse(sent),saved);}catch(_){}P.plan=typed?window.PlanMerge.merge3(JSON.parse(sent),P.plan,saved).plan:JSON.parse(sj);P.plan.epics.forEach(deriveLine);if(!P.gsnap)snapGus();softDraw();}
      P.base=sj;if((r.conflicts||[]).length)conflictDialog(r.conflicts);}
    else P.base=sent;rsSet(rsIds.filter(id=>(RS.get(id)||{}).s==='saving'),'saved');if(P.state==='saving'){setState('saved');if(JSON.stringify(P.plan)===sent)P.userEdit=false;}rsLocal();cadPaint();gusSoon();},e=>{if(my!==P.seq)return;if(/changed|could not be verified/i.test(e.message))return reconcile(my,quiet);setState('error');if(/413/.test(e.message)&&(!P.patch413||lim()>1500)){if(P.patch413)P.chunk=Math.max(1500,Math.floor(lim()/2));P.patch413=1;const n=dedupeWs(P.plan);if(n)draw();queueSave();window.toast?.('The plan is large: saving it in smaller pieces'+(n?' ('+n+' duplicate workstream'+(n===1?'':'s')+' removed)':'')+'…',false);return;}if(!quiet)window.toast?.(e.message+(/413/.test(e.message)?' - the plan is '+Math.round(sent.length/1024)+' KB; the largest piece sent was '+Math.round(Math.max(...parts().map(x=>JSON.stringify(x).length))/1024)+' KB'+(()=>{const b=[...P.plan.epics].map(x=>[JSON.stringify(x).length,x.name]).sort((p,q)=>q[0]-p[0])[0];return b?'; the largest epic is “'+String(b[1]||'').slice(0,40)+'” at '+Math.round(b[0]/1024*10)/10+' KB.':'.';})():''),true);});
  return P.inflight;
}

// ── Rendering ───────────────────────────────────────────────────────────────
const opt=(v,l,sel)=>`<option value="${esc(v)}"${sel?' selected':''}>${esc(l)}</option>`;
const KPI_ACT={'Available':'all','ABL epics':'abl','BTL epics':'btl','Planned ABL':'abl','Planned BTL':'btl','Total planned':'all','ATL (Planned)':'abl','BTL (Planned, not priority)':'btl','Headroom (ABL)':'abl','Over capacity':'abl','Time off & on-call':'off','Over-allocated':'over','Unassigned effort':'unassigned','Incomplete epics':'incomplete','Pending GUS save':'pending','Remaining capacity':'free','Saved in GUS':'saved'};
const KPI_HINT={all:'Show every epic',abl:'Show above-the-line work',btl:'Show below-the-line work',off:'Show epics worked by engineers with time off or on-call',over:'Show epics of over-allocated engineers',unassigned:'Show epics with workstreams that have days but no engineer',incomplete:'Show epics missing an owner or an estimate',pending:'Show ABL epics not yet saved to GUS',free:'Show epics of engineers who still have unplanned capacity',saved:'Show epics already saved in GUS'};
const kpi=(label,val,sub,cls='',ic='chart',tone='blue',chip='')=>{const a=KPI_ACT[label]||'';return `<div class="pl-kpi pl-t-${tone} ${cls}${a&&P.view.kpi===a?' pl-kpi-on':''}"${a?` data-kpi="${a}" role="button" tabindex="0" title="${KPI_HINT[a]} in the grid" aria-pressed="${P.view.kpi===a}"`:''}>${icon(ic,tone)}<div class="pl-kpi-b"><span>${esc(label)}</span><b>${val}</b><small title="${esc(String(sub).replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|quot|#39);/g,(m,k)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"})[k]))}">${sub}</small></div>${chip?`<em class="pl-chip">${esc(chip)}</em>`:''}</div>`;};
/** Rich hover card for an engineer's allocation: section chips, then their themes and epics. */
function engTipHtml(x){
  const av=x.avail,pc=d=>av?Math.round(d/av*100):0,pa=pc(x.abl),pb=pc(x.btl),pf=Math.max(0,100-pa-pb);
  const ths=[...x.th.entries()].sort((a,b)=>(b[1].abl+b[1].btl)-(a[1].abl+a[1].btl));
  const chip=(c,t)=>`<span class="pl-tc ${c}">${t}</span>`;
  const body=ths.length?ths.slice(0,6).map(([t,v],i)=>{const eps=[...v.ep.values()].sort((a,b)=>(b.abl+b.btl)-(a.abl+a.btl));
    return `<div class="pl-tt-th"><div class="pl-tt-thh"><i style="background:${TCOL[i%TCOL.length]}"></i><b>${esc(t)}</b><span>${fmt(r2(v.abl+v.btl))}d · ${eps.length} epic${eps.length===1?'':'s'}</span></div><ul>${eps.slice(0,5).map(e=>`<li><span>${esc(e.name)}</span>${e.abl?chip('a',`ABL ${fmt(r2(e.abl))}d`):''}${e.btl?chip('b',`BTL ${fmt(r2(e.btl))}d`):''}</li>`).join('')}${eps.length>5?`<li class="more">+${eps.length-5} more</li>`:''}</ul></div>`;}).join('')+(ths.length>6?`<p class="more">+${ths.length-6} more themes</p>`:''):'<p class="more">No epics assigned in this planning window.</p>';
  const sum=`<span class="pl-tt-sub">${fmt(av)}d available of ${fmt(x.total)}d</span>`;
  return `<div class="pl-tt-h"><b>${esc(x.name)}</b>${sum}</div><div class="pl-tt-kpis">${chip('a',`<span title="Prioritised (ABL)">ABL</span> ${fmt(r2(x.abl))}d · ${pa}%`)}${chip('b',`<span title="Planned, Not Priority (BTL)">BTL</span> ${fmt(r2(x.btl))}d · ${pb}%`)}${chip('f',`Remaining ${pf}%`)}</div><div class="pl-tt-sec">Epics</div>${body}<div class="pl-tt-foot">${chip('t',`Total ${pa+pb+pf}%`)}<button type="button" class="pl-tt-go" data-eng-detail="${esc(x.id)}">Detailed summary →</button></div>`;
}
let ttEl=null;
document.addEventListener('mouseover',e=>{const h=e.target.closest&&e.target.closest('[data-tip-eng],[data-tip-meas],[data-tip-goal],[data-tip-meth],[data-tip-desc]'),inTip=e.target.closest&&e.target.closest('.pl-tt');
  if(h||inTip){clearTimeout(P.ttT);P.ttT=0;}
  if(h){if(!(ttEl&&ttEl.dataset.for===tipKey(h))){if(h.dataset.tipMeth||h.dataset.tipMeas){if(P.ttSf!==tipKey(h)){clearTimeout(P.ttS);P.ttSf=tipKey(h);P.ttS=setTimeout(()=>{if(h.isConnected)showTip(h);},1000);}}else showTip(h);}}
  else if(!inTip){clearTimeout(P.ttS);P.ttSf='';}
  if(!h&&ttEl&&!P.ttPin&&!inTip&&!P.ttT)P.ttT=setTimeout(()=>{P.ttT=0;if(!P.ttPin)hideTip();},350);});
document.addEventListener('focusin',e=>{const h=e.target.closest&&e.target.closest('[data-tip-eng],[data-tip-meas],[data-tip-goal],[data-tip-meth],[data-tip-desc]');if(h)showTip(h);});
document.addEventListener('focusout',e=>{if(!P.ttPin&&!(e.relatedTarget&&e.relatedTarget.closest&&e.relatedTarget.closest('.pl-tt')))hideTip();});document.addEventListener('click',e=>{const h=e.target.closest&&e.target.closest('[data-tip-eng],[data-tip-meas],[data-tip-goal],[data-tip-meth],[data-tip-desc]');if(h&&(h.dataset.tipGoal||h.dataset.tipMeth||h.dataset.tipDesc)){hideTip();return;}if(h){if(!(ttEl&&ttEl.dataset.for===tipKey(h)))showTip(h);P.ttPin=!!ttEl;return;}if(P.ttPin&&!(e.target.closest&&e.target.closest('.pl-tt')))hideTip();});document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip();});window.addEventListener('scroll',hideTip,true);
const openEngDetail=b=>{if(!P.el)return;hideTip();P.rv='eng';P.evFocus=b.dataset.engDetail;setTab('rps');};
document.addEventListener('mousedown',e=>{const b=e.target.closest&&e.target.closest('[data-eng-detail]');if(!b)return;e.preventDefault();e.stopPropagation();P.engGo=Date.now();openEngDetail(b);},true);
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-eng-detail]');if(!b)return;if(P.engGo&&Date.now()-P.engGo<1000){P.engGo=0;return;}openEngDetail(b);});
function hideTip(){clearTimeout(P.ttT);P.ttT=0;P.ttPin=false;if(ttEl){ttEl.remove();ttEl=null;}}
const tipKey=h=>h.dataset.tipDesc?'d:'+h.dataset.tipDesc:h.dataset.tipMeth?'v:'+h.dataset.tipMeth:h.dataset.tipGoal?'g:'+h.dataset.tipGoal:h.dataset.tipMeas?'m:'+h.dataset.tipMeas:h.dataset.tipEng;
/** Hover card for a project (HRP measure): number, title, V2MOM refs, goals and dates from the HRP V2MOM Tracker. */
const hrpBody=t=>{const out=[];let ul=null;const end=()=>{if(ul){out.push(`<ul class="pl-mt-ul">${ul.join('')}</ul>`);ul=null;}};
  String(t||'').split('\n').forEach(l=>{const x=l.trim();if(!x){end();return;}const m=x.match(/^(?:[-•*]|\d+[).])\s*(.+)$/);
    if(m){(ul=ul||[]).push(`<li><span>${esc(m[1])}</span></li>`);return;}end();
    out.push(/:$/.test(x)&&x.length<60?`<div class="pl-tt-sec">${esc(x.slice(0,-1))}</div>`:`<p class="pl-mt-p">${esc(x)}</p>`);});end();return out.join('');};
const hrpFind=code=>{const M=P.hrp&&P.hrp.measures;if(!M)return null;if(M[code])return {m:M[code]};const parent=code.split('.').slice(0,3).join('.');return code!==parent&&M[parent]?{m:M[parent],parent:true}:null;};
const loadHrp=()=>{if(P.hrp||P.hrpP)return;P.hrpP=call('hrp-measures',{}).then(r=>{P.hrp=r&&r.measures?r:{measures:{}};}).catch(()=>{P.hrp={measures:{},failed:true};}).then(()=>{P.hrpP=null;if(ttEl&&/^m:/.test(ttEl.dataset.for||'')){const h=document.querySelector(`[data-tip-meas="${CSS.escape(ttEl.dataset.for.slice(2))}"]`);if(h)showTip(h);}});};
/** Hover card for a project (HRP measure): number, title, status, owners, V2MOM refs and the measure text, read live from the HRP FY27 V2MOM in GUS. */
function measTipHtml(p){
  const code=((projShort(p)||p.name||'').match(/M(\d+(?:\.\d+)+)/i)||[])[1]||'',refs=(p.method||'').split('|').map(x=>x.trim()).filter(Boolean);
  const hit=hrpFind(code),g=hit&&hit.m,st=g&&g.status,stc=/off/i.test(st||'')?'o':/risk/i.test(st||'')?'r':/on track|complete/i.test(st||'')?'g':'';
  const fb=!g&&(window.HRP_MEASURES||{})[code];
  const body=g?(hit.parent?`<p class="pl-mt-p more">Part of measure ${esc(g.code)}.</p>`:'')+hrpBody(g.body):fb?fb.sections.map(s=>`<div class="pl-tt-sec">${esc(s.h)}</div>`+(s.items?`<ul class="pl-mt-ul">${s.items.map(i=>`<li><span>${esc(i)}</span></li>`).join('')}</ul>`:`<dl class="pl-mt-kv">${s.kv.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`)).join(''):
    (!P.hrp?'<p class="more">Loading measure details from the HRP V2MOM…</p>':'<p class="more">No matching measure found in the HRP FY27 V2MOM'+(P.hrp.failed?' (could not read GUS)':'')+'.</p>');
  return `<div class="pl-tt-h"><b>${esc(g?g.title:fb?fb.title:(p.name||projShort(p)))}</b><span class="pl-tc t">${esc(code?'HRP M'+code:projShort(p))}</span></div>`
    +(st||(g&&g.owners.length)?`<div class="pl-mt-refs">${st?`<span class="pl-mt-st ${stc}">${esc(st)}</span>`:''}${g&&g.owners.length?`<small>Owners</small><span class="pl-mt-own">${esc(g.owners.join(', '))}</span>`:''}</div>`:'')
    +(refs.length?`<div class="pl-mt-refs"><small>V2MOM</small>${refs.map(r=>`<span class="pl-tc a">${esc(r)}</span>`).join('')}</div>`:'')
    +(fb&&fb.scope&&!g?`<div class="pl-tt-sec">Scope</div><div class="pl-mt-scope">${fb.scope.map(x=>`<span class="pl-tc f">${esc(x)}</span>`).join('')}</div>`:'')
    +`<div class="pl-mt-body">${body}</div>`
    +`<div class="pl-tt-foot"><span class="pl-tt-sub">${g?'Live from HRP FY27 V2MOM (GUS)':'HRP V2MOM Tracker'}</span><a class="pl-tt-go" href="${esc(window.HRP_TRACKER_URL||'#')}" target="_blank" rel="noopener">Open tracker ↗</a></div>`;
}
/** Hover card for an epic's saved SMART goal: epic name, then the goal just below it. */
function goalTipHtml(e){
  const pr=P.plan.projects.find(p=>p.id===e.projectId),meta=[pr&&pr.name,e.releaseName].filter(Boolean).join(' · ');
  return `<div class="pl-tt-h"><b>${esc(e.name||'(unnamed epic)')}</b></div>${meta?`<div class="pl-sgt-meta">${esc(meta)}</div>`:''}<div class="pl-sgt"><span class="pl-sgt-k"><svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="3.6"/><circle cx="10" cy="10" r=".9" fill="currentColor"/></svg>SMART goal</span><p>${esc(e.smartGoal).replace(/\n/g,'<br>')}</p></div><div class="pl-tt-foot"><small class="pl-sgt-hint">Click the target to view or edit</small></div>`;
}
const loadV2m=()=>{if(P.v2m||P.v2mP)return;P.v2mP=call('v2mom-measures',{}).then(r=>{P.v2m=r&&r.measures?r:{measures:{},failed:['all']};}).catch(()=>{P.v2m={measures:{},failed:['all']};}).then(()=>{P.v2mP=null;if(ttEl&&/^v:/.test(ttEl.dataset.for||'')){const h=document.querySelector(`[data-tip-meth="${CSS.escape(ttEl.dataset.for.slice(2))}"]`);if(h)showTip(h);}});};
/** Hover card for a project's V2MOM method references (HPS, T&I, T&P): each reference with the measure name, owner and cross reference, read live from the V2MOM sheets. */
function methTipHtml(p){
  const refs=(p.method||'').split(/\s*\|\s*|\r?\n/).map(x=>x.trim()).filter(Boolean),M=P.v2m&&P.v2m.measures||{};
  const rows=refs.map(r=>{const m=/^\s*(HPS|T\s*&\s*P|T\s*&\s*I|TP|TI|Meir)\b[\s:-]*M?\s*(\d+(?:\.\d+)*)/i.exec(r),k=m?m[1].toUpperCase().replace(/\s/g,'').replace(/^TP$/,'T&P').replace(/^TI$/,'T&I').replace(/^MEIR$/,'T&I'):'',hit=m&&M[k+' '+m[2]],code=m?k+' '+m[2]:r;
    const pend=!P.v2m,src=m&&(P.v2m&&P.v2m.sources||[]).includes(k);
    return `<li class="pl-mv-i"><span class="pl-mv-code">${esc(code)}</span><div class="pl-mv-t">${hit?`<b>${esc(hit.title)}</b><small>${hit.owner?'Owner: '+esc(hit.owner):''}${hit.owner&&hit.xref?' · ':''}${hit.xref?'Maps to '+esc(hit.xref):''}</small>`:`<em>${pend&&m?'Loading measure name…':m&&!src?'No source sheet is connected for '+esc(k)+' yet.':m&&(P.v2m.failed||[]).some(f=>f===k||f==='all')?'Sheet not readable from here.':m?'Measure name not found in the sheet.':'No measure sheet is connected for this reference.'}</em>`}</div></li>`;}).join('');
  return `<div class="pl-tt-h"><b>V2MOM methods</b><span class="pl-tc t">${refs.length}</span></div><div class="pl-mt-refs"><small>${esc(p.name||'')}</small></div><ul class="pl-mv-l2">${rows||'<li><em>No method set.</em></li>'}</ul>${P.v2m&&P.v2m.failed&&P.v2m.failed.length?`<div class="pl-tt-foot"><small class="pl-sgt-hint">The ${esc(P.v2m.failed.join(', '))} V2MOM sheet${P.v2m.failed.length>1?'s are':' is'} not readable from here (no Google Sheets access), so measure names cannot be shown.</small></div>`:''}`;
}
document.addEventListener('mousemove',e=>{P.mx=e.clientX;P.my=e.clientY;},{passive:true});
/** Hover card for the epic icon: the GUS epic Description (rich text, read live and cached), styled like the SMART goal card. */
function descTipHtml(e,st){
  const pr=P.plan.projects.find(p=>p.id===e.projectId),meta=[pr&&pr.name,e.releaseName].filter(Boolean).join(' · ');
  const body=st==='loading'?'<p class="pl-dsc-i">Loading the GUS description…</p>':st==='error'?'<p class="pl-dsc-i">The description could not be read from GUS.</p>':st?`<div class="pl-dsc-b">${st}</div>`:'<p class="pl-dsc-i">No description on this epic in GUS.</p>';
  return `<div class="pl-tt-h"><b>${esc(e.name||'(unnamed epic)')}</b></div>${meta?`<div class="pl-sgt-meta">${esc(meta)}</div>`:''}<div class="pl-sgt pl-dsc"><span class="pl-sgt-k"><svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 5h12M4 9h12M4 13h8"/></svg>Description</span>${body}</div>`;
}
function showTip(host){
  if(host.dataset.tipDesc){const e=findE(host.dataset.tipDesc);if(!e)return;P.descC=P.descC||new Map();const key=tipKey(host),hit=P.descC.get(e.gusId||e.id);
    hideTip();ttEl=document.createElement('div');ttEl.className='pl-tt pl-tt-goal pl-tt-desc';ttEl.dataset.for=key;ttEl.setAttribute('role','tooltip');
    ttEl.innerHTML=descTipHtml(e,hit&&Date.now()-hit.t<120000?hit.html:(e.gusId?'loading':e.description?esc(String(e.description)):''));H.popHost().appendChild(ttEl);
    const place=()=>{if(!ttEl||ttEl.dataset.for!==key)return;const r=host.getBoundingClientRect(),w=ttEl.offsetWidth,h=ttEl.offsetHeight;let top=r.bottom+8;if(top+h>innerHeight-8)top=Math.max(8,r.top-h-8);ttEl.style.left=Math.min(Math.max(8,r.left-12),innerWidth-w-8)+'px';ttEl.style.top=top+'px';};place();
    if(e.gusId&&!(hit&&Date.now()-hit.t<120000))call('plan-epic-desc',{teamId:H.team.Id,id:e.gusId}).then(r=>{const html=r&&r.html||'';P.descC.set(e.gusId,{html,t:Date.now()});if(ttEl&&ttEl.dataset.for===key){ttEl.innerHTML=descTipHtml(e,html);place();}}).catch(()=>{if(ttEl&&ttEl.dataset.for===key){ttEl.innerHTML=descTipHtml(e,'error');place();}});
    return;}
  if(host.dataset.tipMeth){const p=P.plan.projects.find(x=>x.id===host.dataset.tipMeth);if(!p||!p.method)return;
    hideTip();loadV2m();ttEl=document.createElement('div');ttEl.className='pl-tt pl-tt-meth';ttEl.dataset.for=tipKey(host);ttEl.setAttribute('role','tooltip');ttEl.innerHTML=methTipHtml(p);H.popHost().appendChild(ttEl);
    const r=host.getBoundingClientRect(),w=ttEl.offsetWidth,h=ttEl.offsetHeight;let top=r.bottom+8;if(top+h>innerHeight-8)top=Math.max(8,r.top-h-8);
    ttEl.style.left=Math.min(Math.max(8,r.left-12),innerWidth-w-8)+'px';ttEl.style.top=top+'px';return;}
  if(host.dataset.tipGoal){const e=findE(host.dataset.tipGoal);if(!e||!e.smartGoal)return;
    hideTip();ttEl=document.createElement('div');ttEl.className='pl-tt pl-tt-goal';ttEl.dataset.for=tipKey(host);ttEl.setAttribute('role','tooltip');ttEl.innerHTML=goalTipHtml(e);H.popHost().appendChild(ttEl);
    const r=host.getBoundingClientRect(),w=ttEl.offsetWidth,h=ttEl.offsetHeight;let top=r.bottom+8;if(top+h>innerHeight-8)top=Math.max(8,r.top-h-8);
    ttEl.style.left=Math.min(Math.max(8,r.left-12),innerWidth-w-8)+'px';ttEl.style.top=top+'px';return;}
  const mp=host.dataset.tipMeas?P.plan.projects.find(p=>p.id===host.dataset.tipMeas):null,x=mp?null:(P.engRows&&P.engRows.find(r=>String(r.id)===host.dataset.tipEng));if(!mp&&(!x||!x.cap)){return;}
  hideTip();ttEl=document.createElement('div');ttEl.className='pl-tt';ttEl.dataset.for=tipKey(host);ttEl.setAttribute('role','tooltip');if(mp)loadHrp();ttEl.innerHTML=mp?measTipHtml(mp):engTipHtml(x);if(mp)ttEl.classList.add('pl-tt-meas');H.popHost().appendChild(ttEl);
  const r=host.getBoundingClientRect(),w=ttEl.offsetWidth,h=ttEl.offsetHeight;
  let left=Math.min(Math.max(8,mp?r.left-4:r.right-w),innerWidth-w-8),top=r.top-h-8;if(top<8)top=Math.min(r.bottom+8,innerHeight-h-8);
  if(mp&&P.mx!=null){ // P card opens to the right of the pointer, flipping left / clamping vertically near the screen edges
    left=P.mx+18;if(left+w>innerWidth-8)left=Math.max(8,P.mx-w-18);
    top=Math.min(Math.max(8,P.my-Math.min(h/2,60)),Math.max(8,innerHeight-h-8));}
  ttEl.style.left=left+'px';ttEl.style.top=top+'px';
}
/** Extra planning-risk tiles: capacity lost to time off, engineers planned beyond availability, effort with no engineer, epics missing an owner or estimate. */
const extraKpis=m=>{const cap=m.rows.filter(x=>x.cap),sum=k=>r2(cap.reduce((a,x)=>a+(x[k]||0),0)),lost=r2(sum('leave')+sum('holiday')+sum('oncall')),
  over=cap.filter(x=>x.abl+x.btl>x.avail+0.001),un=m.rows.find(x=>!x.cap),unD=un?r2(un.abl+un.btl):0,
  inc=P.plan.epics.filter(e=>!(e.owners&&e.owners.length)||!e.workstreams.some(w=>(w.days||0)>0)),short=a=>a.slice(0,2).map(x=>esc(x.name.split(' ')[0])).join(', ')+(a.length>2?` +${a.length-2}`:'');
  return {off:kpi('Time off & on-call',fmt(lost)+'<i>d</i>',`${fmt(sum('leave'))} leave · ${fmt(sum('holiday'))} holidays · ${fmt(sum('oncall'))} on-call`,'','calendar','amber','RoB/KTLO'),
   over:kpi('Over-allocated',String(over.length)+'<i> eng</i>',over.length?`Planned beyond availability: ${short(over)}`:'Everyone is within availability',over.length?'over':'ok','users',over.length?'rose':'green',over.length?'Review':'Balanced'),
   un:kpi('Unassigned effort',fmt(unD)+'<i>d</i>',unD?'Workstreams with days but no engineer':'Every workstream has an engineer',unD?'warn':'ok','risk',unD?'amber':'green',unD?'Assign':'Covered'),
   inc:kpi('Incomplete epics',String(inc.length)+'<i> of '+P.plan.epics.length+'</i>',inc.length?'Missing an owner or an estimate':'All epics have an owner and an estimate',inc.length?'warn':'ok','scope',inc.length?'amber':'green',inc.length?'Fix':'Complete'),
   pend:(()=>{const abl=P.plan.epics.filter(e=>e.line==='ABL'),pend=abl.filter(e=>!e.gusId).length;
     return kpi('Pending GUS save',String(pend)+'<i> of '+abl.length+' ABL</i>',!abl.length?'No above-the-line epics yet':pend?`${pend} ABL epic${pend===1?'':'s'} not yet created in GUS`:'All ABL epics are saved in GUS',pend?'warn':'ok','database',pend?'amber':'green',!abl.length?'Plan':pend?'Review & save':'In sync');})()};};
/** Chat chip on an initiative: total GUS Chatter posts over all its epics. Clicking filters the grid to those epics; Esc clears. */
const projChat=pid=>{const n=P.plan.epics.reduce((t,e)=>t+(e.projectId===pid&&P.chat&&P.chat.get(e.id)||0),0);if(!n)return '';const on=P.view.flag==='chat'&&P.view.chatPid===pid;
  return `<button type="button" class="pl-pj-chat${on?' on':''}" data-chat-p="${esc(pid)}" aria-pressed="${on}" aria-label="${n} comment${n===1?'':'s'} across the epics of this project. ${on?'Press to show all epics':'Show only epics with comments'}" title="${n} comment${n===1?'':'s'} on this project's epics. ${on?'Click or press Esc to show all':'Click to show only those epics'}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5z"/></svg><b>${n}</b></button>`;};
function clearChatFilter(){const V=P.view;if(V.flag!=='chat')return false;V.flag='';V.chatPid='';V.kpi='';drawSummary();drawTools();drawPlanner();wire();return true;}
function toggleChatFilter(pid){const V=P.view;if(V.flag==='chat'&&V.chatPid===pid){clearChatFilter();return;}
  Object.assign(V,{q:'',tok:[],release:[],line:[],eng:[],theme:[],col:{}});saveFilters();V.flag='chat';V.chatPid=pid;V.kpi='';setCollapsed('p:'+pid,false);drawSummary();drawTools();drawPlanner();wire();}
document.addEventListener('keydown',ev=>{if(ev.key!=='Escape'||!P.plan||P.view.flag!=='chat')return;if(document.querySelector('.nd-overlay,.hub-confirm-ov,.pl-confirm,.pl-mspop,.pl-cmp,.cs.open,.ms.open'))return;cmHide();if(clearChatFilter()){ev.stopImmediatePropagation();ev.preventDefault();}},true);
/** Pressing Esc twice quickly refreshes the page (after any pending edit is saved). */
let escAt=0;
document.addEventListener('keydown',ev=>{if(ev.key!=='Escape'||ev.repeat||!P.el||!P.el.isConnected)return;const now=Date.now(),dbl=now-escAt<700;escAt=dbl?0:now;if(!dbl)return;
  const go=()=>{try{(window.top||window).location.reload();}catch(_){location.reload();}};
  if(P.plan&&(P.state==='dirty'||P.state==='saving')){window.toast?.('Saving your changes, then refreshing…',false);flush().then(()=>{if(P.state==='saved'||P.state==='idle')go();else window.toast?.('Could not save the plan, so the page was not refreshed.',true);});}
  else if(P.state==='conflict'||P.state==='error')window.toast?.('Resolve the save problem first; the page was not refreshed so nothing is lost.',true);
  else go();},true);
/** Comment counts for every GUS-linked epic, in batches, so the badges show without hovering each epic. */
async function loadChatCounts(){const pl=P.plan,my=P.seq;if(!pl)return;const eps=pl.epics.filter(e=>e.gusId);if(!eps.length)return;P.chat=P.chat||new Map();
  try{for(let i=0;i<eps.length;i+=100){const part=eps.slice(i,i+100),r=await call('epic-chat-counts',{epicIds:part.map(e=>e.gusId)});if(my!==P.seq||P.plan!==pl)return;part.forEach(e=>P.chat.set(e.id,r.counts[String(e.gusId).slice(0,15)]||0));}
    drawPlanner();wire();}catch(_){}}
/** A summary tile filters the grid below to the data behind it; clicking the active tile again clears the filter. */
function applyKpi(a){
  const V=P.view,cap=(P.engRows||[]).filter(x=>x.cap);
  if(V.kpi===a){Object.assign(V,{q:'',tok:[],release:[],line:[],eng:[],theme:[],col:{}});saveFilters();}
  else{
    let eng=[];
    if(a==='over')eng=cap.filter(x=>x.abl+x.btl>x.avail+0.001).map(x=>x.id);
    if(a==='free')eng=cap.filter(x=>x.avail-x.abl>0.001).map(x=>x.id);
    if(a==='off')eng=cap.filter(x=>(x.leave||0)+(x.holiday||0)+(x.oncall||0)>0).map(x=>x.id);
    if((a==='over'||a==='off'||a==='free')&&!eng.length){window.toast?.(a==='over'?'No engineers are over-allocated.':a==='free'?'No engineer has unplanned capacity left.':'No engineer has time off or on-call.',false);return;}
    Object.assign(V,{q:'',tok:[],release:[],line:a==='abl'?['ABL']:a==='btl'?['BTL']:[],eng,theme:[],col:{}});saveFilters();
    V.flag=['unassigned','incomplete','pending','saved'].includes(a)?a:'';V.kpi=a;
  }
  drawSummary();drawTools();drawPlanner();wire();
  const g=P.el.querySelector('#pl-planner');if(g&&P.tab!=='rps')g.scrollIntoView({block:'nearest'});
}
// Epics are created in GUS when added and most edits sync automatically; this button creates ABL drafts (e.g. imported) and re-saves project, priority and description.
// The badge counts only what needs this button: new ABL epics, and epics GUS refused on the automatic sync. Every other edit saves and syncs by itself.
function syncCommitBtn(){const b=P.el&&P.el.querySelector('#pl-commit');if(!b||!P.plan)return;const F=P.gsFail||new Map(),nw=P.plan.epics.filter(e=>!e.gusId&&e.line==='ABL').length,nf=P.plan.epics.filter(e=>e.gusId&&!e.foreign&&F.has(e.gusId)).length,n=nw+nf;
  const tip=n?`${n} change${n>1?'s':''} need${n>1?'':'s'} Save to GUS: ${[nw?nw+' new epic'+(nw>1?'s':''):'',nf?nf+' epic'+(nf>1?'s':'')+' GUS did not accept':''].filter(Boolean).join(', ')}. Other edits go to GUS on the schedule shown above the plan.`:'Nothing needs Save to GUS. Edits go to GUS on the schedule shown above the plan. Use Save to GUS to create new epics or to re-check every epic against GUS.';
  const html=`Save to GUS${n?`<span class="pl-cnt" aria-hidden="true">${n}</span>`:''}`;if(b.innerHTML!==html)b.innerHTML=html;b.title=tip;b.setAttribute('aria-label',n?`Save to GUS, ${n} pending`:'Save to GUS');b.hidden=false;syncBadge();}
function drawSummary(){
  syncCommitBtn();
  if(P.tab==='rps')drawRps();
  const el=P.el&&P.el.querySelector('#pl-sum');if(!el)return;
  const m=model();P.engRows=m.rows;const pctA=m.avail?Math.round(m.abl/m.avail*100):0,pctT=m.avail?Math.round(m.total/m.avail*100):0,head=r2(m.avail-m.abl);
  const maxT=Math.max(1,...m.themes.map(t=>t.abl+t.btl)),maxP=Math.max(1,...m.pris.map(t=>t.abl+t.btl));
  const x=extraKpis(m),E=P.plan.epics,nA=E.filter(e=>e.line==='ABL').length,nB=E.length-nA,free=Math.max(0,r2(m.avail-m.abl)),eng=m.rows.filter(r=>r.cap).length,saved=E.filter(e=>e.gusId).length,open=P.open.kpis,
    grp=(t,cl,tiles)=>`<div class="pl-kg ${cl}">${t?`<h4>${t}</h4>`:''}<div class="pl-kpis">${tiles}</div></div>`;
  const kpiBox=`<section class="pl-kbox${open?'':' collapsed'}"><h3><button type="button" class="pl-fold" data-fold="kpis" aria-expanded="${open}"><span aria-hidden="true">${open?'▾':'▸'}</span> Planning metrics</button><span class="pl-kbrief"><b>${fmt(m.abl)}d</b> ABL · <b>${fmt(m.btl)}d</b> BTL · <b>${fmt(free)}d</b> remaining · <b>${pctA}%</b> of ${fmt(m.avail)}d used</span><small>${open?'Collapse':'Expand'}</small></h3>${open?`<div class="pl-kgs">`
    +grp('','one',kpi('Available',fmt(m.avail)+'<i>d</i>',`${m.wd} working days × ${eng} engineers, less leaves, holidays and on-call`,'','users','blue')+kpi('ATL (Planned)',fmt(m.abl)+'<i>d</i>',`${pctA}% of available · counts toward allocation`,tone(pctA),'chart','violet')+kpi('BTL (Planned, not priority)',fmt(m.btl)+'<i>d</i>','not counted in allocation or remaining','','chart','blue')+kpi('Remaining capacity',fmt(free)+'<i>d</i>','available less ATL planned','','users','blue')+x.over+x.un+x.inc+x.pend)
    +`</div>`:''}</section>`;
  el.innerHTML=kpiBox+`
  <div class="pl-sum-grid"><section class="pl-card${P.open.theme?'':' collapsed'}"><h3><button type="button" class="pl-fold" data-fold="theme" aria-expanded="${P.open.theme}"><span aria-hidden="true">${P.open.theme?'▾':'▸'}</span> ${icon('chart','violet')} ${P.sumBy==='pri'?'By priority':'By theme / method'}</button>${P.open.theme?`<span class="pl-sumby" role="group" aria-label="Break down planned days by"><button type="button" data-sumby="theme" aria-pressed="${P.sumBy!=='pri'}">Theme / method</button><button type="button" data-sumby="pri" aria-pressed="${P.sumBy==='pri'}">Priority</button></span>`:''}<small>${P.open.theme?'Collapse':'Expand'}</small></h3><div class="pl-chart">${(P.sumBy==='pri'?m.pris:m.themes).length?(P.sumBy==='pri'?m.pris:m.themes).map(t=>{const mx=P.sumBy==='pri'?maxP:maxT;return `<div class="pl-bar-row"><span class="pl-bar-l" title="${esc(t.name)}">${esc(t.name)}</span><div class="pl-bar"><i class="abl" style="width:${t.abl/mx*100}%"></i><i class="btl" style="width:${t.btl/mx*100}%"></i></div><span class="pl-bar-v">${fmt(t.abl)}<small> ABL</small> · ${fmt(t.btl)}<small> BTL</small></span></div>`;}).join(''):'<p class="note">Add effort to workstreams to see the split.</p>'}<p class="pl-legend"><i class="abl"></i>ABL <i class="btl"></i>BTL</p></div></section>
  <section class="pl-card${P.open.eng?'':' collapsed'}"><h3><button type="button" class="pl-fold" data-fold="eng" aria-expanded="${P.open.eng}"><span aria-hidden="true">${P.open.eng?'▾':'▸'}</span> ${icon('users','blue')} Engineer bandwidth</button><small>${P.open.eng?'Collapse':'Expand'}</small></h3><div class="pl-eng" role="table" aria-label="Engineer bandwidth"><div class="pl-eng-h" role="row"><span>Engineer</span><span class="b">Total</span><span>Leave</span><span>Holidays</span><span>On-call</span><span class="b">Available</span><span class="b">Prioritised (ABL)</span><span title="Planned, Not Priority (BTL)">Not Priority (BTL)</span><span class="pl-alloc-h">Allocation % <small><i class="a"></i>Prioritised (ABL) <i class="b"></i>Planned, Not Priority (BTL) <i class="f"></i>Remaining</small></span></div>${m.rows.length?m.rows.slice().sort((p,q)=>{const k=r=>r.cap?(r.avail?(r.abl+r.btl)/r.avail:((r.abl+r.btl)?999:0)):-1;return k(q)-k(p)||String(p.name).localeCompare(String(q.name));}).map(x=>{const pct=x.avail?Math.round((x.abl+x.btl)/x.avail*100):((x.abl+x.btl)?999:0),pa=x.avail?Math.round(x.abl/x.avail*100):0,pb=x.avail?Math.round(x.btl/x.avail*100):0,pf=Math.max(0,100-pa-pb),sa=Math.min(pa,100),sb=Math.max(0,Math.min(pb,100-sa));
    return `<div class="pl-eng-r${x.cap?'':' pl-eng-un'}${!x.cap&&P.view.kpi==='unassigned'?' pl-eng-un-on':''}" role="row"${x.cap?'':' data-kpi="unassigned" tabindex="0" title="Show epics with unassigned workstream effort"'}><span class="pl-eng-n" title="${esc(x.name)}">${H.avatarHtml?H.avatarHtml(x.id,x.name,22):''}<span>${esc(x.name)}</span>${x.cap?`<button type="button" class="pl-eng-rmc" data-eng-rmc="${esc(x.id)}" aria-label="Remove ${esc(x.name)} from plan" title="Remove ${esc(x.name)} from this plan's capacity (also removed from Leaves &amp; on-call)">Remove from Plan</button>`:''}</span><span class="b">${x.cap?fmt(x.total):'—'}</span><span>${x.cap?fmt(x.leave||0):'—'}</span><span>${x.cap?fmt(x.holiday||0):'—'}</span><span>${x.cap?fmt(x.oncall||0):'—'}</span><span class="b">${x.cap?fmt(x.avail):'—'}</span><span class="b">${fmt(x.abl)}</span><span>${fmt(x.btl)}</span><span class="pl-alloc ${x.cap?tone(x.avail?Math.round(x.abl/x.avail*100):(x.abl?999:0)):'over'}" tabindex="0" data-tip-eng="${esc(x.id)}" aria-label="${x.cap?`${esc(x.name)}: Prioritised (ABL) ${fmt(x.abl)}d = ${pa}%, Planned, Not Priority (BTL) ${fmt(x.btl)}d = ${pb}%, Remaining ${pf}%, of ${fmt(x.avail)}d available`:'No availability set'}">${x.cap?`<span class="pl-alloc-bar"><i class="a" style="width:${sa}%"></i><i class="b" style="width:${sb}%"></i></span><b><em class="a">ABL - ${pa>=999?'—':pa+'%'} (${fmt(x.abl)}d)</em>, <em class="b">BTL - ${pb}% (${fmt(x.btl)}d)</em>, <em class="f">Remaining - ${pf}% (${fmt(Math.max(0,x.avail-x.abl-x.btl))}d)</em></b>`:'<b>unassigned</b>'}</span></div>`;}).join(''):'<p class="note">No team members loaded.</p>'}${(()=>{const cr=m.rows.filter(x=>x.cap&&x.avail),av=cr.reduce((t,x)=>t+x.avail,0),ta=cr.reduce((t,x)=>t+x.abl,0),tb=cr.reduce((t,x)=>t+x.btl,0);if(!av)return '';const qa=Math.round(ta/av*100),qb=Math.round(tb/av*100),qf=Math.max(0,100-qa-qb);return `<div class="pl-eng-r pl-eng-tot" role="row"><span class="pl-eng-n">Team total</span><span class="b">${fmt(cr.reduce((t,x)=>t+x.total,0))}</span><span>${fmt(cr.reduce((t,x)=>t+(x.leave||0),0))}</span><span>${fmt(cr.reduce((t,x)=>t+(x.holiday||0),0))}</span><span>${fmt(cr.reduce((t,x)=>t+(x.oncall||0),0))}</span><span class="b">${fmt(av)}</span><span class="b">${fmt(ta)}</span><span>${fmt(tb)}</span><span class="pl-alloc ${tone(qa)}"><span class="pl-alloc-bar"><i class="a" style="width:${Math.min(qa,100)}%"></i><i class="b" style="width:${Math.max(0,Math.min(qb,100-qa))}%"></i></span><b><em class="a">ABL - ${qa}% (${fmt(ta)}d)</em>, <em class="b">BTL - ${qb}% (${fmt(tb)}d)</em>, <em class="f">Remaining - ${qf}% (${fmt(Math.max(0,av-ta-tb))}d)</em></b></span></div>`;})()}</div></section></div>`;
}
// Projects / Epics menus: sortable columns, per-column filters, and the scroll position survives every redraw.
const PCOLS=['short','name','method'],ECOLS=['short','name','lead','release'];
const epicCells=e=>{const pj=findP(e.projectId)||{};return {short:projShort(pj)||'',name:e.name||'',lead:(e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean)[0]||'',release:e.releaseName||''};};
function menuView(kind){
  const isP=kind==='p',st=(isP?P.ps:P.es)||{},fl=(isP?P.pf:P.ef)||{},cols=isP?PCOLS:ECOLS,cell=isP?(p=>({short:p.short||'',name:p.name||'',method:p.method||''})):epicCells;
  let l=(isP?P.plan.projects:P.plan.epics).filter(x=>{const c=cell(x);return cols.every(k=>{const q=String(fl[k]||'').trim().toLowerCase();return !q||String(c[k]).toLowerCase().includes(q);});});
  if(st.k)l=[...l].sort((a,b)=>st.d*String(cell(a)[st.k]).localeCompare(String(cell(b)[st.k]),undefined,{numeric:true,sensitivity:'base'}));
  return l;
}
const sortBtn=(kind,k,label)=>{const st=(kind==='p'?P.ps:P.es)||{},on=st.k===k;return `<button type="button" class="pl-sort${on?' on':''}" data-sort="${kind}:${k}" aria-label="Sort by ${esc(label)}"${on?` aria-sort="${st.d>0?'ascending':'descending'}"`:''}>${esc(label)}<i aria-hidden="true">${on?(st.d>0?'▲':'▼'):'↕'}</i></button>`;};
const filtIn=(kind,k,label)=>`<input type="search" class="hub-inline pl-mf" data-filt="${kind}:${k}" placeholder="Filter" aria-label="Filter ${esc(label)}" value="${esc(((kind==='p'?P.pf:P.ef)||{})[k]||'')}">`;
function keepMenuScroll(fn){
  const top=[...document.querySelectorAll('.pl-pmenu')].map(m=>m.scrollTop),a=document.activeElement,fk=a&&a.dataset&&a.dataset.filt,pos=fk&&a.selectionStart;
  if(fk)a.blur();
  fn();
  document.querySelectorAll('.pl-pmenu').forEach((m,i)=>{if(top[i]!=null)m.scrollTop=top[i];});
  if(fk){const n=document.querySelector(`[data-filt="${fk}"]`);if(n){n.focus();try{n.setSelectionRange(pos,pos);}catch(_){/* not a text input */}}}
}

// ---- Row windowing: a big plan keeps only the rows near the viewport in the DOM (each row carries native selects/inputs, and thousands of them leave Chrome painting blank tiles). Spacer rows keep the scroll height.
const WIN_MIN=120,WIN_BUF=45;
const rowEst=h=>{if(/class="pl-g-proj|class="pl-g-grp|pl-g-sep/.test(h.slice(0,200)))return 34;if(/data-wr=/.test(h.slice(0,120)))return 30;const m=/class="pl-goalin[^>]*>([^<]*)</.exec(h);return /pl-brk/.test(h)?62+(m?20*Math.max(0,Math.ceil(m[1].length/45)-1):0):m?33+18*Math.max(0,Math.ceil(m[1].length/55)-1):33;}; // a wrapped SMART goal adds lines
function winHtml(rows,span){
  P.win=null;if(rows.length<WIN_MIN)return rows.join('');
  const hs=rows.map(rowEst);const hk=h=>rowEst(h),pre=[0];hs.forEach((h,i)=>pre.push(pre[i]+h));
  P.win={rows:rows.map((h,i)=>h.replace('<tr','<tr data-ri="'+i+'"')),hs,pre,span,lo:0,hi:0,set:false};
  return '<tr class="pl-sp pl-sp-t" aria-hidden="true"><td colspan="'+span+'" style="height:0;padding:0;border:0"></td></tr><tr class="pl-sp pl-sp-b" aria-hidden="true"><td colspan="'+span+'" style="height:'+pre[rows.length]+'px;padding:0;border:0"></td></tr>';
}
/** Bring the DOM rows in line with the scroll position: drop rows that left the buffered range, add the ones that entered it (no full rebuild, so focus and open controls survive). */
function winSync(force,depth=0){
  const W=P.win,wrap=P.el&&P.el.querySelector('.pl-grid-wrap'),tb=wrap&&wrap.querySelector('tbody');if(!W||!tb||!wrap.isConnected)return;
  const top=tb.querySelector('.pl-sp-t'),bot=tb.querySelector('.pl-sp-b');if(!top||!bot)return;
  const n=W.rows.length,st=Math.max(0,wrap.getBoundingClientRect().top-tb.getBoundingClientRect().top),vh=wrap.clientHeight||innerHeight;
  const find=y=>{let a=0,b=n;while(a<b){const m=(a+b)>>1;if(W.pre[m+1]<=y)a=m+1;else b=m;}return Math.min(a,n-1);};
  const lo=Math.max(0,find(st)-WIN_BUF),hi=Math.min(n,find(st+vh)+WIN_BUF+1);
  if(!force&&W.set&&lo>=W.lo&&hi<=W.hi&&W.hi-W.lo<=(hi-lo)+WIN_BUF*3)return;
  const nlo=W.set?Math.min(lo,W.lo):lo,nhi=W.set?Math.max(hi,W.hi):hi;
  // keep what is already there when it is contiguous with the new range, otherwise start over
  const keepOld=W.set&&lo<=W.hi&&hi>=W.lo;
  let a,b;
  if(keepOld){a=lo;b=hi;
    tb.querySelectorAll('tr[data-ri]').forEach(tr=>{const i=+tr.dataset.ri;if(i<a||i>=b)tr.remove();});
    const have=new Set([...tb.querySelectorAll('tr[data-ri]')].map(t=>+t.dataset.ri));
    let h1='',h2='';for(let i=a;i<b;i++)if(!have.has(i)){if(i<W.lo)h1+=W.rows[i];else h2+=W.rows[i];}
    if(h1)top.insertAdjacentHTML('afterend',h1);if(h2)bot.insertAdjacentHTML('beforebegin',h2);
  }else{a=lo;b=hi;tb.querySelectorAll('tr[data-ri]').forEach(tr=>tr.remove());top.insertAdjacentHTML('afterend',W.rows.slice(a,b).join(''));}
  W.lo=a;W.hi=b;W.set=true;
  // measure what is really there, so spacers (and later estimates) match the true heights
  const trs=tb.querySelectorAll('tr[data-ri]');let ch=false;trs.forEach(tr=>{const i=+tr.dataset.ri,h=tr.offsetHeight;if(h&&Math.abs(h-W.hs[i])>0.5){W.hs[i]=h;ch=true;}});
  if(ch){let s=0;W.pre=[0];W.hs.forEach(h=>{s+=h;W.pre.push(s);});}
  top.firstChild.style.height=W.pre[a]+'px';bot.firstChild.style.height=(W.pre[n]-W.pre[b])+'px';
  tb.querySelectorAll('select:not(.cs-native)').forEach(x=>{try{H.customSelect(x);}catch(_){}});
  // estimates were off: positions moved, so re-check the range against the corrected heights
  if(ch&&depth<4)winSync(false,depth+1);
}
function winWire(){
  const W=P.win,wrap=P.el&&P.el.querySelector('.pl-grid-wrap');if(!W||!wrap)return;
  if(P.winH)removeEventListener('resize',P.winH);let q=0;P.winH=()=>{if(q)return;q=requestAnimationFrame(()=>{q=0;winSync();});};wrap.addEventListener('scroll',P.winH,{passive:true});addEventListener('resize',P.winH);
  winSync(true);
}
function drawPlanner(){
  const el=P.el.querySelector('#pl-planner'),pl=P.plan,rel=P.refs.releases;
  const projOpts=sel=>pl.projects.map(p=>opt(p.id,p.name||'(unnamed project)',p.id===sel)).join('');
  const engOpts=sel=>'<option value="">Unassigned</option>'+allMem().map(m=>opt(m.id,m.name,m.id===sel)).join('');
  const V=P.view,prj=new Map(pl.projects.map(p=>[p.id,p])),q=(/^\s*([a-z0-9]+)\s*:/i.exec(V.q)&&SA[/^\s*([a-z0-9]+)/i.exec(V.q)[1].toLowerCase()]?'':V.q.trim().toLowerCase()),colF=Object.entries(V.col||{}).filter(([k,v])=>v&&v.trim()&&gridCols().includes(k)).map(([k,v])=>[k,v.trim().toLowerCase()]),filtering=!!(q||colF.length||V.flag||V.tok.length||MF.some(k=>V[k].length));
  const FLAG={unassigned:e=>e.workstreams.some(w=>(w.days||0)>0&&!wsEngs(w).length),incomplete:e=>!(e.owners&&e.owners.length)||!e.workstreams.some(w=>(w.days||0)>0),pending:e=>e.line==='ABL'&&!e.gusId,saved:e=>!!e.gusId,chat:e=>e.projectId===V.chatPid&&((P.chat&&P.chat.get(e.id))||0)>0};
  const match=e=>{const p=prj.get(e.projectId);
    if(V.flag&&FLAG[V.flag]&&!FLAG[V.flag](e))return false;
    if(V.release.length&&!V.release.includes(e.releaseId))return false;if(V.line.length&&!(e.workstreams.length?e.workstreams.some(w=>V.line.includes(wl(e,w))):V.line.includes(e.line)))return false;
    if(V.eng.length&&!e.workstreams.some(w=>wsEngs(w).some(i=>V.eng.includes(i))))return false;if(V.theme.length&&!V.theme.includes(epicTheme(e)))return false;
    if(!tokOk(e,p))return false;
    if(colF.some(([k,t])=>k==='ws'?!e.workstreams.some(w=>wsKindHit(w,t)):!colText(k,e,p).includes(t)))return false;
    if(q&&!((e.name||'')+' '+(p&&p.name||'')+' '+e.workstreams.map(w=>w.name).join(' ')).toLowerCase().includes(q))return false;return true;};
  const tokOk=(e,p)=>{const by={};V.tok.forEach(t=>(by[t.k]=by[t.k]||[]).push(t));return Object.keys(by).every(k=>{const vs=skVals(k,e,p).map(x=>String(x).toLowerCase());return by[k].some(t=>{const v=t.v.toLowerCase();return t.x?vs.includes(v):vs.some(x=>x.includes(v));});});};
  const shown=pl.epics.filter(match);
  const cnt=P.el.querySelector('#pl-count');if(cnt)cnt.textContent=filtering?`${shown.length} of ${pl.epics.length} epics${V.flag?' · '+({unassigned:'unassigned effort',incomplete:'incomplete',pending:'pending GUS save',saved:'saved in GUS',chat:'with comments'})[V.flag]:''}`:`${pl.epics.length} epic${pl.epics.length===1?'':'s'}`;
  // Outcome rows: BTL days are always 0 under an outcome, so they show the count of priority (ABL) epics instead.
  const gsum=(es,out)=>{const d=l=>fmt(es.filter(e=>e.line===l).reduce((a,e)=>a+epicDays(e),0)),np=es.filter(e=>e.line==='ABL').length;return `<span class="pl-gsum"><i>${es.length} epic${es.length===1?'':'s'}</i>${out?`<i class="pri" title="Priority epics: above the line (ABL)">${np} priority</i>`:''}<i class="abl">ABL ${d('ABL')}d</i>${out?'':`<i class="btl">BTL ${d('BTL')}d</i>`}</span>`;};
  const cols=gridCols();
  const gridHtml=()=>{
    const sel=(f,html,lbl)=>`<select class="sp-select pl-g" aria-label="${lbl}" data-f="${f}">${html}</select>`;
    const rows=[],fold=collapsed();
    let depth='';
    const emit=e=>{
      // Workstream-level column searches (Workstream, WS Owners, WS Est, WS status, sprint) also hide the epic's workstreams that do not match, and open a folded epic so its matches show (user, 8 Dec 2026).
      const wsF=colF.filter(([k])=>WS_COLS.has(k)),wl0=wsF.length?e.workstreams.filter(w=>wsF.every(([k,t])=>k==='ws'?wsKindHit(w,t):wsColText(k,w).includes(t))):e.workstreams;
      const cE=!wsF.length&&fold.has('e:'+e.id)&&e.workstreams.length>0;
      /* Show workstream child items (r115.24, user 10 Dec 2026): session-only view switch; hidden child rows (e.subs) are listed read-only where they were hidden from. Never counted in totals or capacity. */
      /* r115.27: a child linked to a row in this epic is listed under that row only when its + is open; one whose parent is not a row here (or not known yet) keeps its old place. */
      const kOk=w=>!wsF.length||wsF.every(([k,t])=>k==='ws'?wsKindHit(w,t):wsColText(k,w).includes(t)),rowK=new Set(e.workstreams.map(kidK).filter(Boolean));
      const kl=V.kids&&e.subs&&e.subs.length?e.subs.filter(x=>kOk(x)&&!(kidP(x)&&rowK.has(kidP(x)))):[],wl1=kl.length?kidMerge(e,wl0,kl):wl0;
      const ws=cE?[null]:[null,...wl1]; // the epic is its own row; every (matching) workstream is listed under it on a row of its own
      ws.forEach((w,j)=>{
        if(w&&w.__kid){rows.push(kidRow(e,w.w,cols,depth));return;}
        const first=j===0,tail=j===ws.length-1;
        const kU=w&&V.kids?kidsUnder(e,w).filter(kOk):[],kO=kU.length>0&&!!(P.kidOpen&&P.kidOpen.has(e.id+'|'+w.id));
        const kBtn=kU.length?`<button type="button" class="pl-kidtg" data-kid-open="${esc(e.id+'|'+w.id)}" aria-expanded="${kO}" aria-label="${kO?'Hide':'Show'} ${kU.length} child item${kU.length===1?'':'s'} of ${esc(w.name||'this row')}" title="${kO?'Hide':'Show'} the ${kU.length} child item${kU.length===1?'':'s'} linked under this ${isWi(w)?'work item':'workstream'} in GUS">${kO?'−':'+'}</button>`:'';
        const txt=(f,v,ph,max,w2)=>`<input class="hub-inline" type="text" aria-label="${esc(ph)}" data-f="${f}" value="${esc(v||'')}" maxlength="${max}" placeholder="${esc(ph)}" style="width:${w2}px">`;
        const EPIC_CELLS=['name','owners','line','priority','theme','ws','estimate',...Object.keys(ROLES).map(k=>'r_'+k)],tdE=(k,h)=>first&&EPIC_CELLS.includes(k)?`<td class="c-${k}">${h}</td>`:`<td class="c-${k}"></td>`, // an epic row only carries its name, owner, ATL/BTL, priority and theme; the rest lives on the workstream rows
          tdW=(k,h)=>w?`<td class="c-${k}" data-w="${esc(w.id)}">${h}</td>`:`<td class="c-${k}"></td>`;
        const C={
          project:()=>tdE('project',sel('projectId',pl.projects.map(p=>`<option value="${esc(p.id)}" data-short="${esc(p.short||shortProj(p.name))}"${p.id===e.projectId?' selected':''}>${esc(p.name||'(unnamed project)')}</option>`).join(''),'Project')),
          name:()=>tdE('name',`<div class="pl-nmw"><button type="button" class="pl-ib pl-grip pl-egrip" draggable="true" data-egrip="${esc(e.id)}" aria-label="Move epic: drag up or down within its project (or press Up/Down)" title="Drag to reorder this epic within its project"><svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="7" cy="4.5" r="1.7"/><circle cx="13" cy="4.5" r="1.7"/><circle cx="7" cy="10" r="1.7"/><circle cx="13" cy="10" r="1.7"/><circle cx="7" cy="15.5" r="1.7"/><circle cx="13" cy="15.5" r="1.7"/></g></svg></button>${e.workstreams.length?`<button type="button" class="pl-caret" data-fold-row="e:${esc(e.id)}" aria-expanded="${!cE}" aria-label="${cE?'Expand':'Collapse'} workstreams" title="${cE?'Show':'Hide'} workstreams">${cE?'▸':'▾'}</button>`:'<span class="pl-caret" style="visibility:hidden" aria-hidden="true">▾</span>'}<i class="pl-ty pl-ty-e${e.workstreams.some(x=>x.name&&x.name.trim())?'':' pl-ty-miss'}" ${e.gusId||e.description?`data-tip-desc="${esc(e.id)}" tabindex="0"`:`title="Epic${e.workstreams.some(x=>x.name&&x.name.trim())?'':': no workstreams yet'}"`} aria-label="Epic${e.workstreams.some(x=>x.name&&x.name.trim())?'':', no workstreams yet'}">E</i>${V.group==='outcome'&&V.elabel==='theme'?`<div class="pl-goalin${e.theme?'':' pl-nogoal'}" tabindex="0" role="note" aria-label="Theme of epic ${esc(e.name||'')}" title="Epic: ${esc(e.name||'(unnamed)')}">${esc(e.theme||e.name||'')}</div>`:V.group==='outcome'&&V.elabel!=='name'?`<div class="pl-goalin" role="button" tabindex="0" data-goal-open="${esc(e.id)}" aria-label="SMART goal for epic ${esc(e.name||'')}. Press Enter to edit." title="Epic: ${esc(e.name||'(unnamed)')}">${esc(flat0(e.smartGoal)||e.name||'')}</div>`:`<input class="hub-inline" type="text" aria-label="Epic name" data-f="name" style="width:${Math.min(Math.max(String(e.name||'').length+3,14),90)}ch" value="${esc(e.name)}" title="${esc(e.name)}" maxlength="${EPIC_NAME_MAX}" placeholder="Epic name">`}${V.group==='outcome'?(e.gusId?`<a class="pl-open-gus pl-og1" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener" title="Open this epic in GUS" aria-label="Open epic ${esc(e.name)} in GUS"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3h6v6M17 3l-8 8M14 11v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`:'')+'<span class="pl-brk" aria-hidden="true"></span>':''}${pdOk(e)?`<button type="button" class="pl-pdiff" data-pfix="${esc(e.id)}" title="GUS has this epic under project ${esc(P.projDiff.get(e.id).g.projectName||'another project')}. Click to move it there${pl.projects.some(x=>x.gusId&&String(x.gusId).slice(0,15)===String(P.projDiff.get(e.id).g.projectId).slice(0,15))?'':' (the project is imported from GUS first)'}.">⚠ GUS: ${esc(P.projDiff.get(e.id).g.projectName||'other project')} · Move</button>`:''}${V.group==='outcome'?`<span class="pl-acts"><span class="pl-acts-pop pl-acts-inl" role="group" aria-label="Epic actions"><span class="pl-sgw"><button type="button" class="pl-sg${e.smartGoal?' has':''}" data-sg="${esc(e.id)}" aria-haspopup="dialog" aria-label="SMART Goal for ${esc(e.name)}${e.smartGoal?' (saved)':''}"${e.smartGoal?` data-tip-goal="${esc(e.id)}"`:' title="SMART Goal: draft one"'}><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="3.6"/><circle cx="10" cy="10" r=".9" fill="currentColor"/></svg></button><button type="button" class="pl-sg-pen" data-sg="${esc(e.id)}" data-sg-edit aria-label="Edit SMART goal for ${esc(e.name)}" title="Edit SMART goal">✎</button></span><span class="pl-sgw pl-ocw"><button type="button" class="pl-sg pl-oc${e.outcome?' has':''}" data-oc="${esc(e.id)}" aria-haspopup="dialog" aria-label="Outcome for ${esc(e.name)}${e.outcome?' (saved)':''}" title="${e.outcome?esc('Outcome: '+e.outcome):'Outcome: add one'}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17V3"/><path d="M5 4h10l-2.5 3.5L15 11H5"/></svg></button></span>${actBtn(e)}${cmBtn(e)}${sgRowBtn(e,null)}${docBtn(e)}</span></span>`:`${e.gusId?`<a class="pl-open-gus" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener" title="Open this epic in GUS" aria-label="Open epic ${esc(e.name)} in GUS"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3h6v6M17 3l-8 8M14 11v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`:''}<span class="pl-sgw"><button type="button" class="pl-sg${e.smartGoal?' has':''}" data-sg="${esc(e.id)}" aria-haspopup="dialog" aria-label="SMART Goal for ${esc(e.name)}${e.smartGoal?' (saved)':''}"${e.smartGoal?` data-tip-goal="${esc(e.id)}"`:' title="SMART Goal: draft one"'}><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="3.6"/><circle cx="10" cy="10" r=".9" fill="currentColor"/></svg></button><button type="button" class="pl-sg-pen" data-sg="${esc(e.id)}" data-sg-edit aria-label="Edit SMART goal for ${esc(e.name)}" title="Edit SMART goal">✎</button></span><span class="pl-sgw pl-ocw"><button type="button" class="pl-sg pl-oc${e.outcome?' has':''}" data-oc="${esc(e.id)}" aria-haspopup="dialog" aria-label="Outcome for ${esc(e.name)}${e.outcome?' (saved)':''}" title="${e.outcome?esc('Outcome: '+e.outcome):'Outcome: add one'}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17V3"/><path d="M5 4h10l-2.5 3.5L15 11H5"/></svg></button></span>${actBtn(e)}${cmBtn(e)}${sgRowBtn(e,null)}${docBtn(e)}`}<button type="button" class="pl-addws" data-add-ws aria-label="Add workstream to ${esc(e.name||'this epic')}" title="Add a workstream to this epic"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg><span class="pl-aw-l">Workstream</span><span class="pl-aw-s">WS</span></button></div>`),
          ws:()=>cE?tdE('ws',`<span class="pl-wscount">${(()=>{const a=e.workstreams.filter(isWi).length,b=e.workstreams.filter(isWs).length;return [b||!a?`${b} workstream${b===1?'':'s'}`:'',a?`${a} work item${a===1?'':'s'}`:'',V.kids&&e.subs&&e.subs.length?`${e.subs.length} child item${e.subs.length===1?'':'s'}`:''].filter(Boolean).join(' · ');})()} · ${fmt(e.workstreams.reduce((a,x)=>a+(x.days||0),0))}d</span>`):tdW('ws',`<div class="pl-nmw pl-wsw"><button type="button" class="pl-ib pl-grip" draggable="true" data-grip aria-label="Move workstream: drag within this epic or into another epic (or press Up/Down)" title="Drag to move this workstream, within this epic or into another"><svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="7" cy="5" r="1.4"/><circle cx="13" cy="5" r="1.4"/><circle cx="7" cy="10" r="1.4"/><circle cx="13" cy="10" r="1.4"/><circle cx="7" cy="15" r="1.4"/><circle cx="13" cy="15" r="1.4"/></g></svg></button>${kBtn}${isWs(w)?'<span class="pl-wsk" title="WS: Workstream. A planned piece of work on this epic: a GUS story titled “WS:”, or one added here. User stories linked under it in GUS are its child items: turn on the Child items switch and press its +.">WS:</span>':isWi(w)?'<span class="pl-wik" title="WI: Work item. A user story or bug filed directly on this epic in GUS and pulled into the dashboard. It is not a workstream; it syncs both ways like one.">WI:</span>':''}<input class="hub-inline" type="text" aria-label="${isWi(w)?'Work item':'Workstream'}${isWs(w)?' (WS:)':''}" data-f="name" value="${esc(w&&w.name)}" maxlength="251" placeholder="Workstream">${w?sgRowBtn(e,w):''}</div>`),
          owners:()=>tdE('owners',msel('owners',e.owners||[],'Development Lead','Owners')),
          priority:()=>first?tdE('priority',sel('priority',priOpts(e.priority),'Epic priority')):tdW('priority',sel('priority',priOpts(w.priority==null?e.priority:w.priority),'Workstream priority')),
          estimate:()=>tdE('estimate',`<output class="pl-days pl-ro" data-eff aria-label="Epic effort (sum of workstream effort, ATL only)" title="Sum of workstream effort. Counted only when the epic is ABL (above the line); saved to GUS as Planned Story Points.">${epicDays(e)?fmt(epicDays(e)):'0'}</output>`),
          status:()=>tdE('status',sel('status',statOpts(e.status),'Epic status')),
          engs:()=>tdW('engs',msel('engIds',w?wsEngs(w):[],'Engineers','Unassigned')),
          days:()=>tdW('days',`<input class="hub-inline pl-days ${w&&w.days?'pl-eff-set':'pl-eff-empty'}" type="number" min="0" max="1000" step="0.5" aria-label="Effort in days" data-f="days" value="${w&&w.days?fmt(w.days):''}" placeholder="Days">`),
          sprint:()=>tdW('sprint',`<input class="hub-inline" type="text" list="pl-sprints" aria-label="Tentative sprint" data-f="sprint" value="${esc(w&&w.sprint)}" maxlength="60" placeholder="Sprint">`),
          release:()=>tdE('release',sel('releaseId',`<option value="">Planned release…</option>${rel.map(r=>opt(r.id,r.name,r.id===e.releaseId)).join('')}${e.releaseId&&!rel.some(r=>r.id===e.releaseId)?opt(e.releaseId,e.releaseName||e.releaseId,true):''}`,'Planned release')),
          line:()=>{const ln=wl(e,w),btn=v=>`<button type="button" class="${ln===v?'on '+v.toLowerCase():''}" data-line="${v}" aria-pressed="${ln===v}">${v}</button>`,h=`<span class="pl-line" role="group" aria-label="ATL/BTL for this ${w?'workstream':'epic'}">${btn('ABL')}${btn('BTL')}</span>`;return w?tdW('line',h):tdE('line',h);},
          theme:()=>tdE('theme',txt('theme',e.theme,'Theme (required)',80,110).replace('class="hub-inline"',`class="hub-inline pl-th${e.theme&&e.theme.trim()?'':' pl-need'}" aria-required="true"`)),
          wstatus:()=>tdW('wstatus',sel('status',statOpts(w&&w.status),'Workstream status')),
          doc:()=>tdE('doc',txt('doc',e.doc,'Doc link',300,120)+(docOk(e.doc)?` <a href="${esc(e.doc)}" target="_blank" rel="noopener" aria-label="Open doc">↗</a>`:'')),
          gus:()=>tdE('gus',e.gusId?`<a class="pl-gus" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener">GUS ↗</a>`:'<em class="pl-draft">Draft</em>'),
          hrp:()=>tdE('hrp',txt('hrp',e.hrp,'HRP method',80,90)),
          v2mom:()=>tdE('v2mom',txt('v2mom',e.v2mom,'CFS V2MOM',80,80)),
          ...Object.fromEntries(Object.keys(ROLES).map(k=>['r_'+k,()=>tdE('r_'+k,msel('role_'+k,e.roles&&e.roles[k]&&e.roles[k].id?[e.roles[k].id]:[],ROLES[k],'Unassigned',e.roles&&e.roles[k]&&e.roles[k].id?(memName(e.roles[k].id)||e.roles[k].name||''):''))])),
          pmethod:()=>{const m=(prj0(e)||{}).method||'';return tdE('pmethod',`<span class="pl-pm" title="${esc(m)}">${esc(m||'—')}</span>`);}
        };
        const ci=cols.indexOf('name'),merge=ci>0&&cols[ci-1]==='project'; // no project short form on epic rows: the epic name takes its place at the left
        const wmerge=merge&&!!w&&cols[ci+1]==='ws'; // a workstream row starts at the left edge too, one step in from its epic
        const wown=wmerge&&cols[ci+2]==='owners'; // the epic-owner cell is empty on a workstream row: the workstream name field takes it too
        const ep=cols.map(k=>wmerge?(k==='project'||k==='name'||(k==='owners'&&wown)?'':k==='ws'?C[k]().replace('<td class="c-ws"','<td class="c-ws" colspan="'+(wown?4:3)+'"'):C[k]()):k==='project'&&merge?'':k==='name'&&merge?C[k]().replace('<td class="c-name"','<td class="c-name" colspan="2"'):C[k]()).join(''),wc='';
        const ico=d=>`<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`,ib=(cls,attr,lbl,d,on)=>`<button type="button" class="pl-ib ${cls}${on?'':' pl-ib-off'}" ${on?attr:'tabindex="-1" disabled'} aria-label="${lbl}" title="${lbl}">${ico(d)}</button>`;
        const act=`<td class="pl-g-act"><span class="pl-acts"${w?` data-w="${esc(w.id)}"`:''}>${ib('pl-rm','data-del-ws','Delete workstream','<circle cx="10" cy="10" r="7"/><path d="M7.5 7.5l5 5M12.5 7.5l-5 5"/>',!!w)}${ib('pl-mv','data-move-epic','Move to project…','<path d="M3 10h13M12 5l5 5-5 5"/>',first)}${ib('pl-trash','data-del-epic','Delete epic','<path d="M4 6h12M8 6V4h4v2M6 6l.8 10h6.4L14 6M8.5 9v4M11.5 9v4"/>',first)}</span></td>`;
        rows.push(`<tr data-e="${esc(e.id)}"${w?` data-wr="${esc(w.id)}"`:''} style="--pc:${projColor(e.projectId)}" class="${wl(e,w)==='ABL'?'abl':'btl'}${first?' pl-g-first':''}${depth}">${ep}${wc}${act}</tr>`);
        if(kO)for(const x of kU)rows.push(kidRow(e,x,cols,depth));
      });
    };
    const byP=new Map(pl.projects.map(p=>[p.id,[]]));
    shown.forEach(e=>{if(!byP.has(e.projectId))byP.set(e.projectId,[]);byP.get(e.projectId).push(e);});
    const projRow=(pid,es,open,fk,sub)=>{fk=fk||'p:'+pid;const p=prj.get(pid);return `<tr class="pl-g-proj" data-p="${esc(pid)}" data-ne="${es.length?1:0}" style="--pc:${projColor(pid)}"><td colspan="${cols.length+1}"><div class="pl-pj-bar"><div class="pl-pj-l"><button type="button" class="pl-caret" data-fold-row="${esc(fk)}" aria-expanded="${open}" aria-label="${open?'Collapse':'Expand'} project" title="${open?'Collapse':'Expand'}">${open?'▾':'▸'}</button><span class="pl-pj-t">${p&&p.method?`${P.mOpen.has(pid)?`<span class="pl-pj-m" data-tip-meth="${esc(pid)}" tabindex="0">${esc(p.method)}</span>`:''}`:''}<i class="pl-ty pl-ty-p${es.length?'':' pl-ty-miss'}" data-tip-meas="${esc(pid)}" tabindex="0" aria-label="Project measure details${es.length?'':', no epics yet'}">P</i><b class="pl-pj-n">${esc(p?projLabel(p):'(no project)')}</b>${p&&p.gusId?`<a class="pl-open-gus pl-open-inline" href="${H.GUS}PPM_Project__c/${esc(p.gusId)}/view" target="_blank" rel="noopener" title="Open this project in GUS" aria-label="Open project ${esc(p.name)} in GUS"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3h6v6M17 3l-8 8M14 11v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`:''}${projChat(pid)}</span></div><div class="pl-pj-r">${p&&p.method?`<button type="button" class="pl-pj-mt" data-m-toggle="${esc(pid)}" aria-expanded="${P.mOpen.has(pid)}" data-tip-meth="${esc(pid)}">V2MOM Ref ${P.mOpen.has(pid)?'▾':'▸'}</button>`:''}${gsum(es,true)}${p?`<button type="button" class="button small pl-pj-add${es.length?'':' pl-pj-add-empty'}" data-proj-add-epic>+ Epic</button>`:''}${p&&!sub?`<button type="button" class="button small pl-pj-del" data-proj-del aria-label="Delete project" title="Delete project">🗑</button>`:''}</div></div></td></tr>`;};
    // A project search alone also lists matching projects that have no epics yet.
    const pOnly=pid=>!q&&!V.flag&&!V.tok.length&&!MF.some(k=>V[k].length)&&colF.length>0&&colF.every(([k])=>k==='project')&&colText('project',{workstreams:[]},prj.get(pid)).includes(colF[0][1]);
    const GROUPS={priority:'Priority',line:'ATL/BTL',outcome:'Outcome',theme:'Theme',wsowner:'Workstream owner',eowner:'Development Lead',method:'V2MOM method'};
    const names=a=>[...new Set(a.filter(Boolean))];
    const gOf=e=>{const p=prj.get(e.projectId)||{};switch(V.group){
      case 'priority':{const n=Math.max(0,Number(e.priority)||0);return [n,'Priority P'+n+(n===0?' (highest)':''),n];}
      case 'line':return [e.line||'BTL',(e.line==='ABL'?'ATL (above the line)':'BTL (below the line)'),e.line==='ABL'?0:1];
      case 'outcome':{const o=(e.outcome||'').trim();return [o?o.toLowerCase():'—',o||'No outcome',o?1:2];}
      case 'theme':{const t=epicTheme(e)||'';return [t||'—',t||'No theme',t?1:2];}
      case 'wsowner':{const n=names(e.workstreams.flatMap(w=>wsEngs(w).map(memName)));return [n.join(', ')||'—',n.join(', ')||'Unassigned',n.length?1:2];}
      case 'eowner':{const n=names((e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)));return [n.join(', ')||'—',n.join(', ')||'No epic owner',n.length?1:2];}
      default:{const m=(p.method||'').trim();return [m||'—',m||'No V2MOM method',m?1:2];}}};
    const gMeas=es=>V.group==='outcome'?[...new Map(es.filter(e=>prj.get(e.projectId)).map(e=>[e.projectId,prj.get(e.projectId)])).values()]:[];
    const grpRow=(k,label,es,open)=>`<tr class="pl-g-proj pl-g-pri${V.group==='outcome'?' pl-g-out':''}" data-grp="${esc(String(k))}" style="--pc:#5b7fa6"><td colspan="${cols.length+1}"><div class="pl-pj-bar"><div class="pl-pj-l"><button type="button" class="pl-caret" data-fold-row="g:${esc(V.group+':'+String(k))}" aria-expanded="${open}" aria-label="${open?'Collapse':'Expand'} ${esc(label)}" title="${open?'Collapse':'Expand'}">${open?'▾':'▸'}</button><span class="pl-pj-t"><b class="pl-pj-n" title="${esc(label)}">${esc(label)}</b>${gMeas(es).length?`<small class="pl-g-meas">${gMeas(es).map(m=>`<span data-tip-meas="${esc(m.id)}" tabindex="0" aria-label="Measure ${esc(m.name||projShort(m))}">${esc(projShort(m))}</span>`).join('')}</small>`:''}</span></div><div class="pl-pj-r">${gsum(es,V.group==='outcome')}</div></div></td></tr>`;
    P.gkeys=[];
    // A group seen for the first time starts collapsed, unless it holds the epic being edited (an edit that moves the epic into a new group keeps it in view).
    const hot=(()=>{const a=document.activeElement;return a&&P.el&&P.el.contains(a)?a.closest('tr[data-e]')?.dataset.e:null;})();
    const seenOpen=(k,es)=>{const sn=P.colSeen||(P.colSeen=new Set());if(P.reveal&&es.some(e=>e.id===P.reveal)){sn.add(k);fold.delete(k);return true;}if(!sn.has(k)&&hot&&es.some(e=>e.id===hot)){sn.add(k);fold.delete(k);return true;}return !foldSeen(fold,k).has(k);};
    if(GROUPS[V.group]){
      const by=new Map();shown.forEach(e=>{const [k,label,ord]=gOf(e);if(!by.has(k))by.set(k,{label,ord,k,es:[]});by.get(k).es.push(e);});
      // Grouped by outcome, groups (and the measures and epics inside them) still follow the HRP measure number: M1.1.1 < M1.2.4 < M1.2.10 < M2.2.1.
      const mno=pid=>{const p=prj.get(pid)||{},m=/(\d+(?:\.\d+)*)/.exec(projShort(p)||p.name||'');return m?m[1].split('.').map(Number):null;};
      const cmpNo=(x,y)=>{if(x&&y){for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]??-1)-(y[i]??-1);if(d)return d;}return 0;}return x?-1:y?1:0;};
      const lowNo=es=>es.map(e=>mno(e.projectId)).filter(Boolean).sort(cmpNo)[0]||null;
      if(V.group==='outcome')by.forEach(g=>{g.es.sort((a,b)=>cmpNo(mno(a.projectId),mno(b.projectId)));g.no=lowNo(g.es);});
      [...by.values()].sort((a,b)=>a.ord-b.ord||(V.group==='outcome'?cmpNo(a.no,b.no):0)||(V.group==='priority'?a.k-b.k:String(a.label).localeCompare(String(b.label)))).forEach(g=>{const gk=V.group+':'+g.k;P.gkeys.push(gk);const open=seenOpen('g:'+gk,g.es);rows.push(grpRow(g.k,g.label,g.es,open));depth=V.group==='outcome'?(V.ogrp==='projects'?' pl-d-op':' pl-d-o'):'';
        if(open&&V.group==='outcome'&&V.ogrp==='projects'){const bp=new Map();g.es.forEach(e=>{if(!bp.has(e.projectId))bp.set(e.projectId,[]);bp.get(e.projectId).push(e);});
          bp.forEach((pes,pid)=>{const fk='op:'+g.k+'|'+pid,po=seenOpen(fk,pes);rows.push(projRow(pid,pes,po,fk,true).replace('class="pl-g-proj"','class="pl-g-proj pl-g-sub"'));if(po)pes.forEach(emit);});}
        else if(open)g.es.forEach(emit);});
    }else{depth='';const ents=[...byP].filter(([pid,es])=>!(filtering&&!es.length&&!pOnly(pid))),withE=ents.filter(([,es])=>es.length),noE=ents.filter(([,es])=>!es.length); // projects with epics first, those without below a thin separator
      const num=pid=>{const p=prj.get(pid)||{},m=/(\d+(?:\.\d+)*)/.exec(projShort(p)||p.name||'');return m?m[1].split('.').map(Number):null;};
      const byNo=([a],[b])=>{const x=num(a),y=num(b);if(x&&y){for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]??-1)-(y[i]??-1);if(d)return d;}return 0;}return x?-1:y?1:0;}; // measure / short-form numbers: M1.1.1 < M1.2.4 < M1.2.10 < M2.2.1
      withE.sort(byNo);noE.sort(byNo);
      const one=(es,pid)=>{const open=!fold.has('p:'+pid);rows.push(projRow(pid,es,open));if(open)es.forEach(emit);};
      withE.forEach(([pid,es])=>one(es,pid));
      if(withE.length&&noE.length)rows.push(`<tr class="pl-g-sep" aria-hidden="true"><td colspan="${cols.length+1}"><span>Projects\\Measures without Epics · ${noE.length}</span></td></tr>`);
      noE.forEach(([pid,es])=>one(es,pid));}
    const prjs=new Map(pl.projects.map(p=>[p.id,p]));
    const emenu=P.epicsOpen?`<div class="pl-pmenu pl-emenu" role="dialog" aria-label="Epics"><div class="pl-pm-h"><b>Epics <small>${pl.epics.length}</small></b><button type="button" class="pl-pm-x" data-epics-toggle aria-label="Close epics" title="Close">×</button></div>${P.esel&&P.esel.size?`<div class="pl-selbar" role="region" aria-label="Selected epics"><b>${P.esel.size} selected</b><button type="button" class="button small" data-esel-clear>Clear</button><button type="button" class="button small pl-danger" data-esel-del><svg class="flat-i" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg> Delete selected</button></div>`:''}<div class="pl-eh"><span><input type="checkbox" class="pl-psel" data-esel-all aria-label="Select all epics" title="Select all"${P.esel&&P.esel.size&&menuView('e').length&&menuView('e').every(e=>P.esel.has(e.id))?' checked':''}></span><span>${sortBtn('e','short','Project Shortform')}</span><span>${sortBtn('e','name','Epic name')}</span><span>${sortBtn('e','lead','Development lead')}</span><span>${sortBtn('e','release','Release')}</span><span></span></div><div class="pl-eh pl-pf"><span></span><span>${filtIn('e','short','Project Shortform')}</span><span>${filtIn('e','name','Epic name')}</span><span>${filtIn('e','lead','Development lead')}</span><span>${filtIn('e','release','Release')}</span><span></span></div>${pl.epics.length?menuView('e').map(e=>{const pj=prjs.get(e.projectId)||{},own=(e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean)[0]||'—';return `<div class="pl-erow" data-goto-epic="${esc(e.id)}" tabindex="0" role="button" title="${esc(e.name)} — click to show in the table"><span><input type="checkbox" class="pl-psel" data-esel="${esc(e.id)}"${P.esel&&P.esel.has(e.id)?' checked':''} aria-label="Select epic" title="Select epic"></span><span title="${esc(pj.name||'')}">${esc(projShort(pj)||'—')}</span><span>${esc(e.name||'(unnamed)')}</span><span title="${esc(own)}">${esc(own)}</span><span title="${esc(e.releaseName||'')}">${esc(e.releaseName||'—')}</span><span class="pl-pact">${e.gusId?`<a class="pl-gus" href="${H.GUS}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener">GUS ↗</a>`:'<em class="pl-draft">Draft</em>'}</span></div>`;}).join(''):'<p class="note">No epics yet. Use + Epic to add one.</p>'}<p class="note">Click an epic to jump to it in the table. Hover to see full text.</p></div>`:'';
    const pmenu=P.projOpen?`<div class="pl-pmenu" role="dialog" aria-label="Projects"><div class="pl-pm-h"><b>Projects</b><button type="button" class="pl-pm-x" data-proj-toggle aria-label="Close projects" title="Close">×</button></div>${P.sel&&P.sel.size?`<div class="pl-selbar" role="region" aria-label="Selected projects"><b>${P.sel.size} selected</b><button type="button" class="button small" data-psel-clear>Clear</button><button type="button" class="button small pl-danger" data-psel-del><svg class="flat-i" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg> Delete selected</button></div>`:''}<div class="pl-ph"><span><input type="checkbox" class="pl-psel" data-psel-all-cb aria-label="Select all projects" title="Select all"${P.sel&&P.sel.size&&menuView('p').length&&menuView('p').every(p=>P.sel.has(p.id))?' checked':''}></span><span>${sortBtn('p','short','Project Shortform')}</span><span>${sortBtn('p','name','Project name')}</span><span>${sortBtn('p','method','V2MOM method')}</span><span></span></div><div class="pl-ph pl-pf"><span></span><span>${filtIn('p','short','Project Shortform')}</span><span>${filtIn('p','name','Project name')}</span><span>${filtIn('p','method','V2MOM method')}</span><span></span></div>${menuView('p').map(p=>`<span class="pl-pchip" data-p="${esc(p.id)}"><input type="checkbox" class="pl-psel" data-psel="${esc(p.id)}"${P.sel&&P.sel.has(p.id)?' checked':''} aria-label="Select project" title="Select project"><input class="hub-inline pl-pshort" type="text" placeholder="e.g. HRP M1.1.3" aria-label="Project Shortform" title="${esc(p.short||'')}" data-f="short" value="${esc(p.short||'')}" maxlength="60"><input class="hub-inline pl-pname" type="text" list="pl-projects" placeholder="Project name (type to link a GUS project)" aria-label="Project name" title="${esc(p.name)}${p.gusId?' (exists in GUS; rename it in GUS)':''}" data-f="name" value="${esc(p.name)}" maxlength="${PROJECT_NAME_MAX}"${p.gusId?' readonly':''}><input class="hub-inline pl-pmeth" type="text" placeholder="V2MOM method" aria-label="V2MOM method for this project" title="${esc(p.method||'')}${p.gusId?' (saved to the GUS project on commit)':''}" data-f="method" value="${esc(p.method||'')}" maxlength="1000"><span class="pl-pact">${p.gusId?`<a class="pl-gus" href="${H.GUS}PPM_Project__c/${esc(p.gusId)}/view" target="_blank" rel="noopener">GUS ↗</a>`:'<em class="pl-draft">New</em>'}<button type="button" class="pl-pbtn" data-add-epic aria-label="Add epic to this project" title="Add epic to this project"><svg class="flat-i" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" class="pl-pbtn pl-pbtn-del" data-del-proj aria-label="Delete project" title="Delete project"><svg class="flat-i" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg></button></span></span>`).join('')}<p class="note">Project names that exist in GUS are read-only (rename them in GUS). The shortform is a label kept in this plan only. The V2MOM method is saved to the GUS project when you commit the plan. Hover a field to see its full text.</p></div>`:'';

    // One merged hierarchy header: the project/epic/workstream cells share one left edge, so their headers do too ("Project › Epic › Workstream", or "Priority › Epic › Workstream" when grouped by priority, and so on).
    const gridHead=()=>{
      const mi=cols.indexOf('name'),mg=mi>0&&cols[mi-1]==='project',span=mg?(cols[mi+1]==='ws'?3:2):0;
      const goalM=V.group==='outcome'&&V.elabel!=='name'&&V.elabel!=='theme',themeM=V.group==='outcome'&&V.elabel==='theme',lead=(GROUPS[V.group]||'Project'),trail=[goalM?'SMART goal':themeM?'Theme':'Epic'].concat(span===3?['Workstream']:[]);
      const path=[lead].concat(V.group==='outcome'&&V.ogrp==='projects'?['Project']:[],trail);
      const keys=['project','name'].concat(span===3?['ws']:[]),ph=['Project',goalM?'SMART goal':themeM?'Theme':'Epic','Workstream'];
      const cf=(k,t)=>`<input type="search" class="pl-cf" data-cf="${k}" value="${esc((V.col||{})[k]||'')}" placeholder="${esc(t)}" aria-label="Filter ${esc(t)}" autocomplete="off">`;
      let h='',f='';
      for(let i=0;i<cols.length;i++){const k=cols[i];
        if(mg&&i===mi-1){h+=`<th class="c-name pl-hmerge" colspan="${span}" scope="colgroup">${path.map(esc).join('<i aria-hidden="true"> › </i>')}</th>`;f+=`<th class="c-name pl-hmerge" colspan="${span}"><div class="pl-cfw">${keys.map((x,j)=>cf(x,ph[j])).join('')}</div></th>`;i+=span-1;continue;}
        h+=`<th class="c-${k}">${esc(GCOL[k])}</th>`;f+=`<th class="c-${k}">${cf(k,'Search')}</th>`;}
      return `<thead><tr>${h}<th class="c-actions">Actions</th></tr><tr class="pl-cf-row">${f}<th class="c-actions">${colF.length?'<button type="button" class="pl-cf-clear" data-cf-clear title="Clear column searches" aria-label="Clear column searches">Clear</button>':''}</th></tr>`;
    };
    const anyOpen=(GROUPS[V.group]?(P.gkeys||[]):pl.projects.map(p=>p.id)).some(k=>!fold.has((GROUPS[V.group]?'g:':'p:')+k))||(!GROUPS[V.group]&&!pl.projects.length);
    return `<div class="pl-grid-tools tbm-bar"><label class="pl-sw" title="Child items: show a + on each workstream that has user stories linked under it in GUS; press + to list them. Read-only, never counted in totals or capacity."><input type="checkbox" role="switch" data-kids${V.kids?' checked':''}><span class="pl-sw-t" aria-hidden="true"></span><span class="pl-sw-l">Child items${(()=>{const n=pl.epics.reduce((a,x)=>a+((x.subs&&x.subs.length)||0),0);return n?` (${n})`:'';})()}</span></label>${TbMenu.html('Edit',
      TbMenu.item('id="pl-add-proj"','+ Project','Add a project (V2MOM measure)')+TbMenu.item('data-proj-toggle','Projects','Open the projects list')+TbMenu.item('data-epics-toggle','Epics','Open the epics list'),{title:'Edit: add projects, open the project and epic lists'})}${TbMenu.html('Data',
      TbMenu.item('data-v2mom-open','V2MOM import','Create projects from a V2MOM sheet, link or HTML')+TbMenu.item('id="pl-backlog"','TD &amp; CARR backlog','Pull open items into an epic as workstreams')+TbMenu.item('id="pl-import"','Import plan from file','Excel template (.xlsx)')+TbMenu.item('id="pl-export"','Export template','Current plan with column headers and lists')+TbMenu.item('id="pl-rm-hrp"','Remove shared HRP projects','Deletes every project and its epics, this team only'),{title:'Data: import, export and clean-up'})}${TbMenu.html('View',
      `<label class="tbm-f"><input type="checkbox" data-fit${fitOn()?' checked':''}> <span>Fit table to the screen (smaller text)</span></label><label class="tbm-f"><span>Group by</span> <select class="hub-inline" data-v="group" aria-label="Group planner rows by"><option value="project"${V.group&&V.group!=='project'&&/^(outcome|priority|line|theme|wsowner|eowner|method)$/.test(V.group)?'':' selected'}>Project</option><option value="outcome"${V.group==='outcome'?' selected':''}>Outcome</option><option value="priority"${V.group==='priority'?' selected':''}>Priority</option><option value="line"${V.group==='line'?' selected':''}>ATL/BTL</option><option value="theme"${V.group==='theme'?' selected':''}>Theme</option><option value="wsowner"${V.group==='wsowner'?' selected':''}>Workstream owner</option><option value="eowner"${V.group==='eowner'?' selected':''}>Development Lead</option><option value="method"${V.group==='method'?' selected':''}>V2MOM method</option></select></label>${V.group==='outcome'?`<label class="tbm-f"><span>Outcome layout</span> <select class="hub-inline" data-v="ogrp" aria-label="Outcome view layout"><option value="epics"${V.ogrp==='projects'?'':' selected'}>Outcome → Epics</option><option value="projects"${V.ogrp==='projects'?' selected':''}>Outcome → Projects → Epics</option></select></label><label class="tbm-f"><span>Epic row shows</span> <select class="hub-inline" data-v="elabel" aria-label="Epic row shows SMART goal, theme or epic name"><option value="goal"${V.elabel==='name'?'':' selected'}>SMART goal</option><option value="theme"${V.elabel==='theme'?' selected':''}>Theme</option><option value="name"${V.elabel==='name'?' selected':''}>Epic name</option></select></label>`:''}${defViewHtml(V)}`+TbMenu.item('data-cols-toggle','Columns','Choose and order the grid columns')+TbMenu.item('id="pl-actlog"','Action Log','Action items across all epics'),{title:'View: columns, grouping and the action log'})}<span class="tbm"><button type="button" class="button tbm-b" data-fold-all="${anyOpen?1:0}" title="${anyOpen?'Collapse every group':'Expand every group and epic'}"><span>${anyOpen?'Collapse all':'Expand all'}</span></button></span><span class="tbm"><button type="button" class="button tbm-b" id="pl-fs-menu" aria-pressed="${document.querySelector('.pl-fs-on')?'true':'false'}" title="${document.querySelector('.pl-fs-on')?'Exit full screen':'Full screen'}"><span class="tb-t">${document.querySelector('.pl-fs-on')?'Exit full screen':'Full screen'}</span></button></span><span class="pl-pwrap tbm-anchor">${pmenu}</span><span class="pl-pwrap tbm-anchor">${emenu}</span><span class="pl-cols tbm-anchor">${P.colsOpen?`<div class="pl-cols-menu" role="menu">${[...cols,...Object.keys(GCOL).filter(k=>!cols.includes(k))].map(k=>{const on=cols.includes(k),i=cols.indexOf(k);return `<div class="pl-colrow" data-colrow="${k}"${on?' draggable="true"':''}><span class="pl-colgrip" aria-hidden="true">${on?'⠿':''}</span><label><input type="checkbox" data-col="${k}"${on?' checked':''}> ${esc(GCOL[k])}</label>${on?`<button type="button" class="pl-colmv" data-colmv="${k}" data-d="-1" aria-label="Move ${esc(GCOL[k])} left"${i===0?' disabled':''}>▲</button><button type="button" class="pl-colmv" data-colmv="${k}" data-d="1" aria-label="Move ${esc(GCOL[k])} right"${i===cols.length-1?' disabled':''}>▼</button>`:''}</div>`;}).join('')}<div class="pl-cols-foot"><button type="button" class="pl-cols-reset" data-cols-reset>Reset to default</button><button type="button" class="button primary" data-cols-done>Done</button></div></div>`:''}</span></div><div class="pl-grid-wrap"><table class="pl-grid"><colgroup>${cols.map(k=>`<col class="${k==='name'||k==='ws'?'w-grow':'w-fit'}">`).join('')}<col class="w-fit"></colgroup>${gridHead()}</thead><tbody>${winHtml(rows,cols.length+1)||`<tr><td colspan="${cols.length+1}" class="note">${pl.projects.length?'No epics match the filters.':'No epics yet.'}</td></tr>`}</tbody></table></div>`;};
  el.innerHTML=`<datalist id="pl-projects">${P.refs.projects.map(p=>`<option value="${esc(p.name)}"></option>`).join('')}</datalist><datalist id="pl-sprints">${P.refs.sprints.map(s=>`<option value="${esc(s.name)}"></option>`).join('')}</datalist>`+
    (!pl.projects.length?'<div class="empty-state hub-empty pl-empty"><h3>No projects yet</h3><p>Use + Project, then + Epic on the project row, or Import a filled template.</p></div>':'')+gridHtml();
  hoistTools();winWire();
}
// The grid action buttons (+ Epic, + Project, Projects, Columns) live on the filter bar's right so everything sits on one line.
function hoistTools(){
  const box=P.el.querySelector('#pl-tools'),gt=P.el.querySelector('#pl-planner .pl-grid-tools');if(!box)return;
  box.querySelectorAll(':scope > .pl-grid-tools').forEach(x=>{if(x!==gt)x.remove();});if(gt)box.appendChild(gt);
}
/** Redraw the grid for a fold/unfold without flicker: keep the scroll position and switch row transitions off for the redraw, so rows that are rebuilt under the pointer don't fade between their normal and hover looks. */
/** Selector for a row, so a redraw can keep that very row where the user clicked it (grouped views rebuild every row). */
/** "Save as my default view": stores Group by (and the Outcome layout and epic label) for this user. */
const viewOf=V=>({group:V.group||'project',...(V.group==='outcome'?{ogrp:V.ogrp==='projects'?'projects':'epics',elabel:V.elabel==='name'||V.elabel==='theme'?V.elabel:'goal'}:{})});
const defViewHtml=V=>{const d=H.planView&&H.planView(),cur=viewOf(V),same=!!d&&JSON.stringify(viewOf(d))===JSON.stringify(cur);
  return `<div class="tbm-f pl-defv"><button type="button" class="text-button" data-defview="save"${same?' disabled':''} title="Open the planner with this Group by every time (saved for you only)">${same?'✓ This is your default view':'★ Save as my default view'}</button>${d?`<button type="button" class="text-button" data-defview="clear" title="Go back to grouping by Project when the planner opens">Reset default</button>`:''}</div>`;};
function rowSel(tr){if(!tr||!tr.dataset)return '';const d=tr.dataset;return d.wr?'tr[data-wr="'+d.wr+'"]':d.e?'tr[data-e="'+d.e+'"]:not([data-wr])':d.p?'tr[data-p="'+d.p+'"]':d.grp!==undefined?'tr[data-grp="'+d.grp+'"]':'';}
function quietDraw(anchorTr){const pe=P.el.querySelector('#pl-planner'),sy=window.scrollY,sc=[];const aSel=rowSel(anchorTr),aTop=aSel?anchorTr.getBoundingClientRect().top:0;for(let n=pe;n;n=n.parentElement)if(n.scrollTop)sc.push([n,n.scrollTop]);const gw=pe&&pe.querySelector('.pl-grid-wrap'),gt=gw?gw.scrollTop:0,gl=gw?gw.scrollLeft:0; // the grid's own scroller is rebuilt by a redraw (full-screen view scrolls inside it), so keep its position too
  // the rebuilt rows must not replay their fade-in (pl-still, until the next full draw) and the row the pointer is on keeps its full opacity
  const on=pe&&pe.querySelector('tr:hover')||pe.querySelector('tr.pl-row-on'),key=on?(on.dataset.wr?'[data-wr="'+on.dataset.wr+'"]':on.dataset.e?'[data-e="'+on.dataset.e+'"]:not([data-wr])':on.dataset.p?'[data-p="'+on.dataset.p+'"]':''):'';
  if(pe)pe.classList.add('pl-nofx','pl-still');drawPlanner();wire();fitGrid();window.scrollTo(window.scrollX,sy);sc.forEach(([n,t])=>{n.scrollTop=t;});const nw=pe&&pe.querySelector('.pl-grid-wrap');if(nw){nw.scrollTop=gt;nw.scrollLeft=gl;}
  if(pe&&aSel){try{const a=pe.querySelector(aSel);if(a){const d=a.getBoundingClientRect().top-aTop;if(Math.abs(d)>1){if(nw&&nw.scrollHeight>nw.clientHeight+1)nw.scrollTop+=d;else window.scrollBy(0,d);}}}catch(_){/* row gone */}}
  if(pe&&key){try{const r=pe.querySelector('tr'+key);if(r)r.classList.add('pl-row-on');}catch(_){/* row gone */}}
  if(pe){clearTimeout(P.nofxT);P.nofxT=setTimeout(()=>pe.classList.remove('pl-nofx'),350);}}
const wire=()=>{P.el.querySelectorAll('#pl-planner select').forEach(s=>H.customSelect(s));wireColFilters();};
let cfTimer;
/** Inline column searches: update the filter and redraw the grid, keeping focus and caret in the box being typed in. */
function wireColFilters(){const root=P.el.querySelector('#pl-planner');if(!root)return;
  const redraw=(focus,pos,keep=true)=>{if(!P.plan)return;drawTools();drawPlanner();wire();if(focus&&keep){const i=P.el.querySelector(`.pl-cf[data-cf="${focus}"]`);if(i){i.focus();try{i.setSelectionRange(pos,pos);}catch(_){}}}};
  root.querySelectorAll('.pl-cf').forEach(i=>{const go=()=>{const k=i.dataset.cf,pos=i.selectionStart;P.view.col=P.view.col||{};P.view.col[k]=i.value;clearTimeout(cfTimer);cfTimer=setTimeout(()=>redraw(k,pos,document.activeElement===i),150);};
    i.addEventListener('input',ev=>{if(!ev.isComposing)go();}); // wait for IME composition to finish
    i.addEventListener('compositionstart',()=>clearTimeout(cfTimer));i.addEventListener('compositionend',go);});
  const c=root.querySelector('[data-cf-clear]');if(c)c.onclick=()=>{P.view.col={};redraw();const f=P.el.querySelector('.pl-cf');if(f)f.focus();};}
function drawTools(){
  const box=P.el.querySelector('#pl-tools'),pl=P.plan;if(!box||!pl)return;const V=P.view;
  const themes=[...new Set(pl.epics.map(epicTheme))].sort(),engs=P.members.filter(isEng);
  restoreFilters();V.q='';V.tok=[];
  const mfLabel=(k,list)=>{const sel=V[k];if(!sel.length)return 'All';const nm=v=>(list.find(x=>x[0]===v)||[v,v])[1];return sel.length===1?nm(sel[0]):sel.length+' selected';};
  const sel=(k,label,list)=>`<div class="pl-tf pl-mf${V[k].length?' on':''}" data-mf="${k}"><span>${label}</span><button type="button" class="pl-mf-btn" aria-haspopup="true" aria-expanded="false" aria-label="${label} filter"><b>${esc(mfLabel(k,list))}</b><i aria-hidden="true">▾</i></button><div class="pl-mf-pop" hidden><input type="search" class="hub-inline" placeholder="Search ${label.toLowerCase()}…" aria-label="Search ${label}"><div class="pl-mf-acts"><button type="button" data-mf-all>Select all</button><button type="button" data-mf-none>Clear</button></div><ul>${list.map(([v,l])=>`<li data-t="${esc(String(l).toLowerCase())}"><label><input type="checkbox" value="${esc(v)}"${V[k].includes(v)?' checked':''}> <span>${esc(l)}</span></label></li>`).join('')||'<li class="note">Nothing to filter yet</li>'}</ul></div></div>`;
  const rels=[...new Map(pl.epics.filter(e=>e.releaseId).map(e=>[e.releaseId,e.releaseName||(P.refs.releases.find(r=>r.id===e.releaseId)||{}).name||e.releaseId])).entries()];
  const keepGt=box.querySelector(':scope > .pl-grid-tools');
  // The Release / ATL-BTL / Engineer / Theme filters were replaced by the column filters; drop any value saved earlier so nothing filters invisibly.
  if(MF.some(k=>V[k].length)){MF.forEach(k=>{V[k]=[];});saveFilters();}
  box.innerHTML='';
  if(keepGt)box.appendChild(keepGt);
  box.querySelectorAll('select').forEach(x=>H.customSelect(x));
  const lists={};MF.forEach(k=>{const w=box.querySelector(`[data-mf=${k}]`);if(w)lists[k]=[...w.querySelectorAll('li input')].map(i=>[i.value,i.nextElementSibling.textContent]);});
  const refresh=w=>{const k=w.dataset.mf;w.classList.toggle('on',V[k].length>0);w.querySelector('.pl-mf-btn b').textContent=mfLabel(k,lists[k]||[]);const c=box.querySelector('[data-clear-view]');if(c){const on=filtersOn(V);c.disabled=!on;c.classList.toggle('pl-clear-on',on);}drawPlanner();wire();};
  const closeAll=()=>box.querySelectorAll('.pl-mf-pop').forEach(p=>{p.hidden=true;p.parentNode.querySelector('.pl-mf-btn').setAttribute('aria-expanded','false');});
  box.onclick=e=>{const w=e.target.closest('.pl-mf');if(!w)return;const k=w.dataset.mf;
    if(e.target.closest('.pl-mf-btn')){const pop=w.querySelector('.pl-mf-pop'),open=pop.hidden;closeAll();if(open){pop.hidden=false;w.querySelector('.pl-mf-btn').setAttribute('aria-expanded','true');const q=pop.querySelector('input[type=search]');q.focus();}return;}
    if(e.target.closest('[data-mf-all]')){V[k]=[...w.querySelectorAll('li:not([hidden]) input')].map(i=>i.value);w.querySelectorAll('li input').forEach(i=>{i.checked=V[k].includes(i.value);});saveFilters();refresh(w);return;}
    if(e.target.closest('[data-mf-none]')){V[k]=[];w.querySelectorAll('li input').forEach(i=>{i.checked=false;});saveFilters();refresh(w);return;}};
  box.onchange=e=>{const i=e.target.closest('.pl-mf li input');if(!i)return;const w=i.closest('.pl-mf'),k=w.dataset.mf;V[k]=[...w.querySelectorAll('li input:checked')].map(x=>x.value);saveFilters();refresh(w);};
  box.addEventListener('input',e=>{const q=e.target.closest('.pl-mf-pop input[type=search]');if(!q)return;const t=q.value.trim().toLowerCase();q.closest('.pl-mf-pop').querySelectorAll('li[data-t]').forEach(li=>{li.hidden=!!t&&!li.dataset.t.includes(t);});});
  box.onkeydown=e=>{if(e.key==='Escape'&&e.target.closest('.pl-mf')){const w=e.target.closest('.pl-mf');closeAll();w.querySelector('.pl-mf-btn').focus();e.stopPropagation();}};
  if(!P.mfDoc){P.mfDoc=true;document.addEventListener('mousedown',e=>{if(e.target.closest('.pl-mf'))return;document.querySelectorAll('.pl-mf-pop').forEach(p=>{p.hidden=true;});});}
}
// Global search: "kind:text" tokens (project:, epic:, ws: (workstreams), wi: (work items), eng:, owner:, status:, atl:/btl:, sprint:, release:, theme:, method:).
// Type 3+ characters to get suggestions across every kind, or a short form such as "eng:" to list just that kind. Tokens AND across kinds and OR within one.
const SK={project:'Project (Measure)',method:'Method',epic:'Epic',ws:'Workstream',wi:'Work item',eng:'Engineer',owner:'Development Lead',status:'Status',line:'ATL/BTL',sprint:'Sprint',release:'Release',theme:'Theme'};
const SA={project:'project',proj:'project',p:'project',measure:'project',method:'method',m:'method',epic:'epic',e:'epic',workstream:'ws',ws:'ws',w:'ws',workitem:'wi',wi:'wi',item:'wi',engineer:'eng',eng:'eng',en:'eng',owner:'owner',lead:'owner',dl:'owner',status:'status',st:'status',atl:'line',btl:'line',line:'line',sprint:'sprint',sp:'sprint',release:'release',rel:'release',theme:'theme'};
const uniq=a=>[...new Set(a.map(x=>String(x==null?'':x).trim()).filter(Boolean))];
/** Lower-case searchable text of one grid column for an epic (epic-level value plus all of its workstreams). */
const WS_COLS=new Set(['ws','engs','days','wstatus','sprint']);
/** Text of one workstream for a workstream-level column search (lower case). */
function wsColText(k,w){let t='';
  switch(k){case 'ws':t=w.name||'';break;case 'engs':t=wsEngs(w).map((id,i)=>memName(id)||(w.engNames||[])[i]||(w.engId===id?w.engName:'')).join(' ');break;
    case 'days':t=String(w.days||'');break;case 'wstatus':t=w.status||'';break;case 'sprint':t=w.sprint||'';break;}
  return t.toLowerCase();}
function colText(k,e,p){const ws=e.workstreams||[],sk=n=>skVals(n,e,p).join(' ');let t='';
  switch(k){
    case 'project':t=sk('project');break;case 'name':t=(e.name||'')+' '+flat0(e.smartGoal);break;case 'ws':t=sk('ws');break;case 'owners':t=sk('owner');break;case 'engs':t=sk('eng');break;
    case 'days':t=ws.map(w=>w.days||'').join(' ');break;case 'estimate':t=String(epicDays(e));break;case 'line':t=sk('line')+(e.line==='ABL'?' above':' below');break;
    case 'priority':t='P'+(e.priority==null?0:e.priority);break;case 'status':t=e.status||'Planned';break;case 'wstatus':t=ws.map(w=>w.status||'').join(' ');break;case 'sprint':t=sk('sprint');break;case 'release':t=sk('release');break;
    case 'theme':t=sk('theme');break;case 'gus':t=e.gusId?'gus saved':'draft';break;case 'doc':t=e.doc||'';break;case 'hrp':t=e.hrp||'';break;case 'v2mom':t=e.v2mom||'';break;case 'pmethod':t=sk('method');break;
    default:if(/^r_/.test(k))t=roleName(e,k.slice(2));
  }return t.toLowerCase();}
function skVals(k,e,p){const ws=e.workstreams||[];
  switch(k){
    case 'project':return p?[projLabel(p),p.name,projShort(p)]:[];
    case 'method':return p&&p.method?[p.method]:[];
    case 'epic':return [e.name];
    case 'ws':return ws.filter(isWs).map(w=>w.name);
    case 'wi':return ws.filter(isWi).map(w=>w.name);
    case 'eng':return uniq(ws.flatMap(w=>wsEngs(w).map((id,i)=>memName(id)||(w.engNames||[])[i]||(w.engId===id?w.engName:''))));
    case 'owner':return uniq((e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)));
    case 'status':return uniq([e.status||'Planned',...ws.map(w=>w.status)]);
    case 'line':return uniq(ws.length?ws.map(w=>wl(e,w)):[e.line]).flatMap(l=>l==='ABL'?['ABL','ATL']:[l]);
    case 'sprint':return uniq(ws.map(w=>w.sprint));
    case 'release':return e.releaseName?[e.releaseName]:[];
    case 'theme':return [epicTheme(e)];
  }return [];}
function skSuggest(query){const m=/^\s*([a-z0-9]+)\s*:\s*(.*)$/i.exec(query),kind=m&&SA[m[1].toLowerCase()],text=(kind?m[2]:query).trim().toLowerCase();
  if(!kind&&text.length<3)return [];
  const prj=new Map(P.plan.projects.map(p=>[p.id,p])),kinds=kind?[kind]:Object.keys(SK),out=[];
  kinds.forEach(k=>{const cnt=new Map();
    P.plan.epics.forEach(e=>{const seen=new Set();(k==='project'?[projLabel(prj.get(e.projectId)||{name:'',short:''})].filter(Boolean):skVals(k,e,prj.get(e.projectId))).forEach(v=>{if(!seen.has(v)&&!(k==='line'&&v==='ATL')&&(!text||v.toLowerCase().includes(text)||(k==='line'&&((v==='ABL'&&('atl'.startsWith(text)||'above the line'.includes(text)))||(v==='BTL'&&'below the line'.includes(text)))))){seen.add(v);cnt.set(v,(cnt.get(v)||0)+1);}});});
    if(k==='project'){/* project labels only; method has its own kind */}
    const arr=[...cnt.entries()].sort((a,b)=>(b[0].toLowerCase().startsWith(text)-a[0].toLowerCase().startsWith(text))||b[1]-a[1]||a[0].localeCompare(b[0],undefined,{numeric:true}));
    arr.slice(0,kind?12:4).forEach(([v,n])=>out.push({k,v,n}));});
  return out.slice(0,kind?12:16);}
/** Moves one epic under the project GUS has it in: the dashboard project linked to that GUS project, or the GUS project imported as a new dashboard project (it keeps the program GUS has it in). */
function fixProject(eid){const c=P.projDiff&&P.projDiff.get(eid),pl=P.plan;if(!c||!pl)return false;const g=c.g,e=pl.epics.find(x=>x.id===eid),k15=v=>String(v||'').slice(0,15);if(!e)return false;
  let p=pl.projects.find(x=>x.gusId&&k15(x.gusId)===k15(g.projectId));
  if(!p){p={id:uid('p'),name:g.projectName||'GUS project',short:shortProj(g.projectName||''),theme:'',gusId:g.projectId,method:g.method||'',programId:g.programId||'',programName:g.programName||''};pl.projects.push(p);}
  e.projectId=p.id;P.projDiff.delete(eid);if(!P.gsnap)snapGus();if(e.gusId&&P.gsnap)P.gsnap.set(e.gusId,JSON.stringify(gusSnap(e)));return true;}
const pdOk=e=>{const c=P.projDiff&&P.projDiff.get(e.id);return !!c&&String(gusProj(e)).slice(0,15)!==String(c.g.projectId).slice(0,15);};
function drawPdiff(){const box=P.el&&P.el.querySelector('#pl-tools');if(!box)return;const old=box.querySelector('.pl-pdiff-bar');if(old)old.remove();
  const live=P.plan?P.plan.epics.filter(pdOk).map(e=>e.id):[];if(!live.length)return;
  box.insertAdjacentHTML('beforeend',`<div class="pl-pdiff-bar" role="status"><b>${live.length} epic${live.length===1?'':'s'} filed under a different project than in GUS.</b> <span>Move them to the GUS project (a project not yet on the dashboard is imported from GUS first).</span> <button type="button" class="button primary" data-pfix-all>Move all ${live.length} to GUS projects</button></div>`);
  box.querySelector('[data-pfix-all]').onclick=()=>{let n=0;live.forEach(id=>{if(fixProject(id))n++;});if(n){queueSave();draw();window.toast?.(`Moved ${n} epic${n===1?'':'s'} to the project GUS has them in.`,false);}};}
// Fit all columns: when the grid is wider than its frame at 100% browser zoom, shrink it (never below 60%) so every column is visible without sideways scrolling. On by default; View > "Fit all columns" turns it off.
const fitOut=()=>!!(P.view&&P.view.group==='outcome'),FITKEY='ri-fit-cols-v2',fitOn=()=>{try{return localStorage.getItem(FITKEY)==='1';}catch(_){return false;}};
// The table's scroll area ends at the bottom of the window (it starts below the header, tabs, sync bar and project strip, so a fixed "window height minus 150 px" left the last rows below the screen).
function fitGridHeight(w){if(!w||!w.isConnected)return;const r=w.getBoundingClientRect(),top=r.top+window.scrollY;
  /* Room that must stay below the grid (panel padding, footer): measured, so the page is never taller than the window. When GUS Apps sizes its frame to the page, any surplus grows the page again on every resize and it scrolls forever. */
  const full=!!w.closest('.pl-fs-on'),below=full?24:Math.max(24,Math.ceil(document.body.getBoundingClientRect().bottom+window.scrollY-(r.bottom+window.scrollY)));
  let h=Math.max(320,Math.floor(window.innerHeight-top-below));if(w.style.maxHeight!==h+'px')w.style.setProperty('max-height',h+'px','important');
  /* anything the measure missed (a margin that collapses out of the body): take the surplus off once, so the page is never taller than the window */
  if(!full){const over=document.documentElement.scrollHeight-window.innerHeight;if(over>1&&h>320){h=Math.max(320,h-over);w.style.setProperty('max-height',h+'px','important');}}}
window.addEventListener('resize',()=>{clearTimeout(P.fitHT);P.fitHT=setTimeout(()=>fitGridHeight(P.el&&P.el.querySelector('.pl-grid-wrap')),120);});
function wswSet(g,w){/* the epic title may run into the Workstream column only when that column is right after it: measure that cell on an epic row, never a workstream row whose cell spans several columns (r115.26) */const c=[...g.querySelectorAll('tr[data-e]>td.c-name+td.c-ws')].find(x=>x.colSpan===1);const v=(c?Math.round(c.getBoundingClientRect().width/(Number(g.style.zoom)||1)):0)+'px';if(w._wsw!==v){w._wsw=v;w.style.setProperty('--wsw',v);}}
function fitGrid(){const g=P.el&&P.el.querySelector('.pl-grid'),w=g&&g.closest('.pl-grid-wrap');if(!g||!w)return;fitGridHeight(w);w.style.setProperty('--wrapw',w.clientWidth+'px');wswSet(g,w);
  if(!fitOn()){if(g.style.zoom)g.style.zoom='';return;}
  // scrollWidth is the unzoomed natural width, so the zoom is computed without resetting it first (no flash); a tiny change keeps the current zoom so expanding or collapsing rows never makes the grid twitch
  const avail=w.clientWidth,need=g.scrollWidth,cur=Number(g.style.zoom)||1;if(avail<=40)return;
  const want=need>avail+2?Math.max(.6,Math.floor(avail/need*100)/100):1;
  if(Math.abs(want-cur)<.03&&(want>=cur||need*cur<=avail+2))return;
  g.style.zoom=want<1?String(want):'';}
// The grid grows after first paint (leads, workstreams, chat counts, fonts) and with the window, so refit whenever its rows change or the window resizes.
let fitT=0;const fitSoon=()=>{if(!fitOn()&&!fitOut()&&!(P.el&&P.el.querySelector('.pl-grid')&&P.el.querySelector('.pl-grid').style.zoom))return;clearTimeout(fitT);fitT=setTimeout(()=>{if(H.current==='plan'&&P.el&&P.el.isConnected)fitGrid();},120);};
// the Workstream width under the outcome title follows every redraw (columns moved or hidden), with Fit on or off (r115.26)
let wswT=0;new MutationObserver(()=>{clearTimeout(wswT);wswT=setTimeout(()=>{const g=H.current==='plan'&&P.el&&P.el.isConnected&&P.el.querySelector('.pl-grid'),w=g&&g.closest('.pl-grid-wrap');if(w)wswSet(g,w);},60);}).observe(document.body,{childList:true,subtree:true});
addEventListener('resize',fitSoon);
new MutationObserver(fitSoon).observe(document.body,{childList:true,subtree:true,characterData:true});
/** Child items (r115.29): a hidden child item lists under its workstream when GUS links it there. A child without a saved parent (no Pull since r115.27)
 *  has its parent read from GUS (read-only, each time the switch turns on; kept in P.kidMap, never saved) when the switch is on, so it no longer waits for a Pull. A child whose parent is not a row stays as it is. */
async function kidLink(){const pl=P.plan,tid=H.team&&H.team.Id;if(!pl||!tid)return;if(P.kidBusy)return;
  const need=[...new Set(pl.epics.flatMap(e=>(e.subs||[]).filter(x=>!kidP(x)).map(kidK)).filter(Boolean))];if(!need.length)return;
  let r;P.kidBusy=1;try{r=await call('plan-child-parents',{teamId:tid,ids:need});}catch(_){return;}finally{P.kidBusy=0;}
  if(!r||!r.parents)return;if(P.plan!==pl)return;let n=0;
  P.kidMap=P.kidMap||new Map();pl.epics.forEach(e=>(e.subs||[]).forEach(x=>{const p=r.parents[kidK(x)];if(p&&!kidP(x)&&/^[a-zA-Z0-9]{15}$/.test(p)){P.kidMap.set(kidK(x),p);n++;}}));   // in memory only: never saved, so a Pull still saves x.parent
  if(n&&P.view&&P.view.kids)drawKeep();}
document.addEventListener('change',e=>{const c=e.target.closest&&e.target.closest('[data-kids]');if(!c||!P.el||!P.el.contains(c))return;P.view.kids=c.checked;drawKeep();if(c.checked)kidLink();const n=P.el.querySelector('[data-kids]');if(n)n.focus();});
document.addEventListener('change',e=>{const c=e.target.closest&&e.target.closest('[data-fit]');if(!c)return;try{localStorage.setItem(FITKEY,c.checked?'1':'0');}catch(_){}fitGrid();});
/** A full redraw that leaves the page exactly where it was (window and inner scrollers), with no fade-in replay: used after a drag-and-drop so the screen does not jump. */
function drawKeep(){const pe=P.el.querySelector('#pl-planner'),sx=window.scrollX,sy=window.scrollY,sc=[];for(let n=pe;n;n=n.parentElement)if(n.scrollTop)sc.push([n,n.scrollTop]);const gw=pe&&pe.querySelector('.pl-grid-wrap'),gt=gw?gw.scrollTop:0,gl=gw?gw.scrollLeft:0,back=()=>{const w=pe&&pe.querySelector('.pl-grid-wrap');if(w){w.scrollTop=gt;w.scrollLeft=gl;}};
  if(pe)pe.classList.add('pl-nofx','pl-still');draw();if(pe)pe.classList.add('pl-nofx','pl-still');
  window.scrollTo(sx,sy);sc.forEach(([n,t])=>{n.scrollTop=t;});back();requestAnimationFrame(()=>{window.scrollTo(sx,sy);sc.forEach(([n,t])=>{n.scrollTop=t;});back();});
  if(pe){clearTimeout(P.nofxT);P.nofxT=setTimeout(()=>pe.classList.remove('pl-nofx'),350);}}
function draw(){const pe=P.el.querySelector('#pl-planner');if(pe)pe.classList.remove('pl-still');drawSummary();drawTools();drawPlanner();drawPdiff();wire();fitGrid();rsPaint();}

const closeMs=()=>document.querySelectorAll('.ms.open').forEach(w=>{w.classList.remove('open');w.querySelector('.cs-btn').setAttribute('aria-expanded','false');});
document.addEventListener('click',e=>{if(!e.target.closest('.ms'))closeMs();
  const w=e.target.closest('.pl-grid .cs.open,.pl-grid .ms.open');if(w){const b=w.querySelector('.cs-btn'),m=w.querySelector('.cs-menu'),r=b.getBoundingClientRect();m.style.position='fixed';m.style.left=Math.min(r.left,innerWidth-m.offsetWidth-8)+'px';m.style.right='auto';m.style.top=(r.bottom+4>innerHeight-200?Math.max(8,r.top-m.offsetHeight-4):r.bottom+4)+'px';}});
addEventListener('scroll',ev=>{if(ev.target.closest&&ev.target.closest('.cs-menu,.pl-mspop'))return;closeMsPop();document.querySelectorAll('.pl-grid .cs.open').forEach(w=>{w.classList.remove('open');});closeMs();},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMs();});
// Esc leaves the "comments on this project's epics" filter and returns to the full list (unless a dialog or popup is open and takes the key first).
window.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||!P.plan||!P.view||P.view.flag!=='chat'||!P.el||!P.el.isConnected)return;if(document.querySelector('.nd-overlay,.hub-confirm-ov,.pl-confirm,.pl-mspop,.pl-pmenu,.pl-pop,.pl-tt-pin'))return;if(clearChatFilter())e.preventDefault();},true);
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('.pl-kpi[data-kpi]')){e.preventDefault();applyKpi(e.target.dataset.kpi);}});
// ── Edits ───────────────────────────────────────────────────────────────────
const findE=id=>P.plan.epics.find(e=>e.id===id),findP=id=>P.plan.projects.find(p=>p.id===id);
function closeMsPop(){document.querySelectorAll('.pl-mspop').forEach(x=>x.remove());}
function openMsPop(btn,c){
  closeMsPop();const wd=btn.closest('.ms'),f=wd.dataset.ms;let cur;
  if(c.w){const e=findE(c.e),w=e&&e.workstreams.find(x=>x.id===c.w);if(!w)return;cur=wsEngs(w);}else if(c.e){const e=findE(c.e);if(!e)return;cur=f.startsWith('role_')?(e.roles&&e.roles[f.slice(5)]?[e.roles[f.slice(5)].id]:[]):e.owners||[];}else return;
  const role=f.startsWith('role_')?f.slice(5):'',ttl=role?ROLES[role]:f==='owners'?'Development Lead':'Workstream owners',mem=f==='owners'?P.members.filter(isEng):allMem(),pop=document.createElement('div');pop.className='pl-mspop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',ttl);
  const held=role&&cur[0]&&!mem.some(m=>String(m.id).slice(0,15)===String(cur[0]).slice(0,15))?[{id:cur[0],name:((findE(c.e).roles||{})[role]||{}).name||cur[0]}]:[];
  pop.innerHTML=`<b>${esc(ttl)}</b><div class="pl-ms-l">${[...held,...mem].map(m=>`<label><input type="checkbox" value="${esc(m.id)}"${cur.some(x=>String(x).slice(0,15)===String(m.id).slice(0,15))?' checked':''}> ${esc(m.name)}</label>`).join('')||'<p class="note">No team members</p>'}</div><div class="pl-ms-a"><button type="button" class="button" data-x>Cancel</button><button type="button" class="button primary" data-ok>Save</button></div>`;
  H.popHost().appendChild(pop);
  const r=btn.getBoundingClientRect(),h=pop.offsetHeight,w=pop.offsetWidth;
  pop.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';pop.style.top=(r.top-h-6>=8?r.top-h-6:Math.min(r.bottom+6,innerHeight-h-8))+'px';
  const off=ev=>{if(!pop.contains(ev.target)&&!btn.contains(ev.target))end();},esc_=ev=>{if(ev.key==='Escape'){end();btn.focus();}};
  function end(){pop.remove();document.removeEventListener('mousedown',off,true);document.removeEventListener('keydown',esc_,true);}
  document.addEventListener('mousedown',off,true);document.addEventListener('keydown',esc_,true);
  pop.querySelector('[data-x]').onclick=end;
  if(role)pop.addEventListener('change',ev=>{if(ev.target.checked)pop.querySelectorAll('input:checked').forEach(i=>{if(i!==ev.target)i.checked=false;});});// one person per role
  pop.querySelector('[data-ok]').onclick=()=>{const ids=[...pop.querySelectorAll('input:checked')].map(i=>i.value);
    if(c.w){const e=findE(c.e),w=e&&e.workstreams.find(x=>x.id===c.w);if(w){if(wsGid(w)&&!w.gb&&!seedStoryGb(w))w.gb=wsVals(w);/* baseline before the first owner pick, so it is sent to GUS (r115.11) */w.engIds=ids;w.engId=ids[0]||'';w.engName=memName(ids[0]);w.engNames=ids.map(memName);}}
    else if(role){const e=findE(c.e);if(e&&(ids[0]||'')!==(cur[0]||'')){e.roles=e.roles||{};if(ids[0])e.roles[role]={id:ids[0],name:memName(ids[0])||''};else delete e.roles[role];}}
    else{const e=findE(c.e);if(e){e.owners=ids;e.ownerNames=ids.map(memName);}}
    {const ps=msPeople(ids);btn.innerHTML=msInner(ps);btn.title=msTip(ps,'Unassigned');btn.setAttribute('aria-label',ttl+': '+(ps.length?ps.map(p=>p.name).join(', '):'Unassigned'));}end();drawSummary();queueSave();};
  pop.querySelector('input')?.focus();
}
const ctxOf=t=>{const w=t.closest('[data-w]'),e=t.closest('[data-e]'),p=t.closest('[data-p]');return {w:w&&w.dataset.w,e:e&&e.dataset.e,p:p&&p.dataset.p};};
function redrawCols(){const m=P.el.querySelector('.pl-cols-menu'),top=m?m.scrollTop:0;drawPlanner();wire();const n=P.el.querySelector('.pl-cols-menu');if(n)n.scrollTop=top;}
function wireColDrag(el){let from=null;
  el.addEventListener('dragstart',ev=>{const r=ev.target.closest&&ev.target.closest('[data-colrow][draggable]');if(!r)return;from=r.dataset.colrow;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',from);});
  el.addEventListener('dragover',ev=>{const r=ev.target.closest&&ev.target.closest('[data-colrow][draggable]');if(from&&r){ev.preventDefault();el.querySelectorAll('.pl-coldrop').forEach(x=>x.classList.remove('pl-coldrop'));r.classList.add('pl-coldrop');}});
  el.addEventListener('drop',ev=>{const r=ev.target.closest&&ev.target.closest('[data-colrow][draggable]');if(!from||!r)return;ev.preventDefault();const to=r.dataset.colrow,cur=gridCols();if(to!==from&&cur.includes(from)&&cur.includes(to)){cur.splice(cur.indexOf(from),1);cur.splice(cur.indexOf(to),0,from);setGridCols(cur);}from=null;redrawCols();});
  el.addEventListener('dragend',()=>{from=null;el.querySelectorAll('.pl-coldrop').forEach(x=>x.classList.remove('pl-coldrop'));});}
function onInput(ev){
  {const ft=ev.target.closest&&ev.target.closest('[data-filt]');if(ft&&P.plan){const [kd,k]=ft.dataset.filt.split(':'),key=kd==='p'?'pf':'ef';P[key]={...(P[key]||{}),[k]:ft.value};keepMenuScroll(()=>{drawPlanner();wire();});return;}}
  if(ev.target.closest&&ev.target.closest('[data-col]'))return;
  const vt=ev.target.closest&&ev.target.closest('[data-v]');if(vt){P.view[vt.dataset.v]=vt.value;if(vt.dataset.v==='group'||vt.tagName==='SELECT')drawTools();drawPlanner();wire();return;}
  const t=ev.target.closest('[data-f]');if(!t||!P.plan)return;
  const f=t.dataset.f,c=ctxOf(t),v=t.value;let structural=false;
  if(c.w){const e=findE(c.e),w=e&&e.workstreams.find(x=>x.id===c.w);if(!w)return;
    // A GUS-linked workstream with no GUS baseline (added by Pull from GUS, or linked to an existing story) records its values before this first edit as the baseline,
    // so the edited field is sent to GUS and the row stays "waiting for GUS" until GUS takes it (without it the edit was saved here only, with a green tick; user, 8 Dec 2026).
    if(wsGid(w)&&!w.gb&&['name','days','engId'].includes(f)&&!seedStoryGb(w))w.gb=wsVals(w);
    if(f==='days'){w.days=Math.max(0,Number(v)||0);t.classList.toggle('pl-eff-set',w.days>0);t.classList.toggle('pl-eff-empty',!(w.days>0));const b=(t.closest('.pl-epic')||P.el).querySelector(`[data-e="${e.id}"] [data-eff]`)||t.closest('.pl-epic')?.querySelector('[data-eff]');if(b)b.textContent=fmt(epicDays(e));}
    else if(f==='priority')w.priority=v===''?null:Math.max(0,Math.round(Number(v)));
    else if(f==='engId'){w.engId=v;w.engName=(P.members.find(m=>m.id===v)||{}).name||'';}
    else w[f]=v;}
  else if(c.e){const e=findE(c.e);if(!e)return;
    if(f==='priority')e.priority=v===''?null:Math.max(0,Math.round(Number(v)));
    else if(f.startsWith('role_')){const k=f.slice(5);if(ROLES[k]){e.roles=e.roles||{};if(v)e.roles[k]={id:v,name:memName(v)||''};else delete e.roles[k];}}
    else if(f==='doc')e.doc=/^https?:\/\//i.test(v)||v===''?v:e.doc;
    else if(f==='releaseId'){e.releaseId=v;e.releaseName=(P.refs.releases.find(r=>r.id===v)||{}).name||'';}
    else if(f==='projectId'){e.projectId=v;structural=true;}
    else{e[f]=v;if(f==='theme')t.classList.toggle('pl-need',!v.trim());}}
  else if(c.p){const p=findP(c.p);if(!p)return;
    if(f==='name'){p.name=v;const hit=P.refs.projects.find(x=>x.name===v);if(hit){p.gusId=hit.id;p.programId=hit.programId;p.programName=hit.programName;structural=true;}else if(p.gusId){p.gusId='';}}
    else p[f]=v;}
  if(structural&&ev.type==='change')draw();else drawSummary();
  queueSave(ev.type==='input'?TYPING_SAVE_MS:0);
}
function toggleFs(force){
  // On the Planned Release Summary the whole summary (tabs, filters, Group by and the table) goes full screen; on the planner, the planner box does.
  const box=P.el&&P.el.querySelector(P.tab==='rps'||(force===false&&P.el.querySelector('#pl-rps.pl-fs-on'))?'#pl-rps':'#pl-fs');if(!box)return;const on=force==null?!box.classList.contains('pl-fs-on'):force;
  P.el.querySelectorAll('.pl-fs-on').forEach(x=>{if(x!==box)x.classList.remove('pl-fs-on');});box.classList.toggle('pl-fs-on',on);document.body.classList.toggle('pl-fs-lock',on);
  const t=on?'Exit full screen':'Full screen';for(const b of P.el.querySelectorAll('#pl-fs-btn,#pl-fs-menu')){b.title=t;b.setAttribute('aria-label',t);const x=b.querySelector('.tb-t,b');if(x)x.textContent=t;b.setAttribute('aria-pressed',String(on));}
  try{if(on&&(!navigator.userActivation||navigator.userActivation.isActive)&&!document.fullscreenElement&&box.requestFullscreen)box.requestFullscreen().catch(()=>{});else if(!on&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});}catch(_){}
}
document.addEventListener('fullscreenchange',()=>{const host=H.popHost();document.querySelectorAll('.nd-overlay,.hub-confirm-ov,.pl-tt,#ui-tooltip,#toasts,.pl-confirm,.pl-mspop').forEach(x=>{if(x.parentNode!==host)host.appendChild(x);});if(!document.fullscreenElement)toggleFs(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.pl-fs-on')&&!document.querySelector('.nd-overlay,.hub-confirm-ov,.pl-confirm,.pl-mspop,.pl-sgp')&&!document.querySelector('.cs.open,.ms.open')){toggleFs(false);e.stopImmediatePropagation();}},true);
function onClick(ev){
  const t=ev.target,c=ctxOf(t),pl=P.plan;
  if(t.closest('#pl-fs-btn,#pl-fs-menu'))return toggleFs();
  const ct=t.closest('input[data-col]');if(ct){const cur=gridCols(),k=ct.dataset.col,n=ct.checked?[...cur.filter(x=>x!==k),k]:cur.filter(x=>x!==k);if(n.length)setGridCols(n);redrawCols();return;}
  if(t.closest('.pl-colrow')&&!t.closest('button'))return;
  if(t.closest('[data-cols-done]')){P.colsOpen=false;drawPlanner();wire();return;}
  const mv=t.closest('[data-colmv]');if(mv){const cur=gridCols(),i=cur.indexOf(mv.dataset.colmv),j=i+Number(mv.dataset.d);if(i>=0&&j>=0&&j<cur.length){[cur[i],cur[j]]=[cur[j],cur[i]];setGridCols(cur);}redrawCols();P.el.querySelector(`[data-colmv="${mv.dataset.colmv}"][data-d="${mv.dataset.d}"]:not([disabled])`)?.focus();return;}
  if(t.closest('[data-cols-toggle]')){P.colsOpen=!P.colsOpen;drawPlanner();wire();return;}
  if(t.closest('[data-cols-reset]')){setGridCols(null);redrawCols();return;}
  if(!t.closest('a[href]')&&((P.colsOpen&&!t.closest('.pl-cols'))||((P.projOpen||P.epicsOpen)&&!t.closest('.pl-pwrap,.nd-overlay,.hub-confirm-ov')))){P.colsOpen=false;P.projOpen=false;P.epicsOpen=false;drawPlanner();wire();}
  if(t.closest('[data-reload]'))return load(P.el);
  if(t.closest('[data-retry]'))return flush();
  if(!pl)return;
  const dmt=t.closest('[data-dm-toggle]');
  document.querySelectorAll('.pl-dm').forEach(m=>{const open=dmt&&m.contains(dmt)&&m.querySelector('.pl-dm-list').hidden;m.querySelector('.pl-dm-list').hidden=!open;m.querySelector('[data-dm-toggle]').setAttribute('aria-expanded',String(open));});
  if(dmt)return;
  if(t.closest('#pl-export')){exportTemplate();return;}
  {const sb=t.closest('[data-sort]');if(sb){const [kd,k]=sb.dataset.sort.split(':'),key=kd==='p'?'ps':'es',cur=P[key]||{};P[key]=cur.k===k?(cur.d>0?{k,d:-1}:{}):{k,d:1};keepMenuScroll(()=>{drawPlanner();wire();});return;}
   const cb=t.closest('[data-psel]');if(cb){P.sel=P.sel||new Set();cb.checked?P.sel.add(cb.dataset.psel):P.sel.delete(cb.dataset.psel);keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-psel-all-cb]')){const on=t.closest('[data-psel-all-cb]').checked;P.sel=P.sel||new Set();menuView('p').forEach(p=>on?P.sel.add(p.id):P.sel.delete(p.id));keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-psel-clear]')){P.sel=new Set();keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-psel-del]')){delProjectsDlg([...(P.sel||[])],t.closest('[data-psel-del]'));return;}
   const eb=t.closest('[data-esel]');if(eb){P.esel=P.esel||new Set();eb.checked?P.esel.add(eb.dataset.esel):P.esel.delete(eb.dataset.esel);keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-esel-all]')){const on=t.closest('[data-esel-all]').checked;P.esel=P.esel||new Set();menuView('e').forEach(e=>on?P.esel.add(e.id):P.esel.delete(e.id));keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-esel-clear]')){P.esel=new Set();keepMenuScroll(()=>{drawPlanner();wire();});return;}
   if(t.closest('[data-esel-del]')){delEpicsDlg([...(P.esel||[])],t.closest('[data-esel-del]'));return;}}
  if(t.closest('#pl-rm-hrp')){rmHrpDlg(t.closest('#pl-rm-hrp'));return;}
  if(t.closest('[data-wsnote-x]')){try{localStorage.setItem('pl-wsnote-x','1');}catch(_){}P.el.querySelector('#pl-wsnote')?.remove();return;}
  if(t.closest('#pl-fetchws')){fetchWs(false);return;}
  if(t.closest('#pl-refresh-gus')){pullEntry(t.closest('#pl-refresh-gus'));return;}
  if(t.closest('[data-cm]')){const b=t.closest('[data-cm]');if(!b.disabled)commentsPop(b.dataset.cm,b.closest('.pl-cmw'));return;}
  if(t.closest('[data-ac]')){const b=t.closest('[data-ac]');actionPop(b.dataset.ac,b.closest('.pl-acw'));return;}
  {const mb=t.closest('[data-more]');if(mb){openRowMenu(mb);return;}}
  if(t.closest('#pl-actlog'))return openActionLog(null,t.closest('#pl-actlog'));
  if(t.closest('[data-sgr-e]')){const b=t.closest('[data-sgr-e]');sgRowPop(b.dataset.sgrE,b.dataset.sgrW,b.closest('.pl-sgrw'));return;}
  if(t.closest('[data-oc]')){const b=t.closest('[data-oc]');outcomePop(b.dataset.oc,b.closest('.pl-ocw'));return;}
  if(t.closest('[data-goal-open]')){const gi=t.closest('[data-goal-open]');smartGoalPop(gi.dataset.goalOpen,gi.closest('.pl-nmw'),true);return;}
  if(t.closest('[data-sg]')){const b=t.closest('[data-sg]');smartGoalPop(b.dataset.sg,b.closest('.pl-sgw'),b.hasAttribute('data-sg-edit'));return;}
  const kt=t.closest('[data-kid-open]');if(kt){const k=kt.dataset.kidOpen;P.kidOpen=P.kidOpen||new Set();if(P.kidOpen.has(k))P.kidOpen.delete(k);else P.kidOpen.add(k);quietDraw(kt.closest('tr'));const n=P.el.querySelector(`[data-kid-open="${CSS.escape(k)}"]`);if(n)n.focus();return;}
  if(t.closest('[data-move-epic]')){moveEpicDlg(c.e,t.closest('[data-move-epic]'));return;}
  if(t.closest('#pl-backlog')){openBacklog(t.closest('#pl-backlog'));return;}
  if(t.closest('#pl-import')){P.el.querySelector('#pl-import-file').click();return;}
  if(t.closest('#pl-add-proj')){newProjectAt(t.closest('#pl-add-proj'));return;}
  const mb=t.closest('.ms .cs-btn');if(mb){openMsPop(mb,c);return;}
  const tb=t.closest('[data-tab]');if(tb){setTab(tb.dataset.tab);return;}
  const rp=t.closest('[data-rps]');if(rp){openRps(rp.dataset.rps,rp);return;}
  if(t.closest('[data-epvcm]')){P.epvCmOpen=!P.epvCmOpen;const pp=P.el.querySelector('.pl-epv-cmp');if(pp)pp.hidden=!P.epvCmOpen;t.closest('[data-epvcm]').setAttribute('aria-expanded',String(!!P.epvCmOpen));return;}
  const eva=t.closest('[data-evall]');if(eva){P.el.querySelectorAll('.pl-eng details,.pl-epv details').forEach(d=>{d.open=eva.dataset.evall==='1';});return;}
  if(t.closest('[data-rf-clear]')){Object.assign(P.rf,{q:'',project:'',theme:'',line:'',pri:'',eng:'',status:'',rel:''});if(window.PlCf)PlCf.clear();drawRps();return;}
  const rvb=t.closest('[data-rv]');if(rvb){P.rv=rvb.dataset.rv;drawRps();return;}const sb=t.closest('[data-sumby]');if(sb){P.sumBy=sb.dataset.sumby;drawSummary();requestAnimationFrame(()=>fitGridHeight(P.el&&P.el.querySelector('.pl-grid-wrap')));return;}
  const fd=t.closest('[data-fold]')||(t.closest('#pl-sum h3')?.querySelector('[data-fold]'))||(t.closest('.pl-card>h3>small,.pl-kbox>h3>small,.pl-kbox>h3>.pl-kbrief')?.parentElement.querySelector('[data-fold]'));if(fd){const k=fd.dataset.fold,on=!P.open[k];if(on&&['kpis','theme','eng'].includes(k))['kpis','theme','eng'].forEach(o=>{P.open[o]=false;});P.open[k]=on;drawSummary();requestAnimationFrame(()=>fitGridHeight(P.el&&P.el.querySelector('.pl-grid-wrap')));return;}   /* the summary changed height: the table fills the window again, never keeps the height it got while a panel was open (user, 14 Dec 2026) */
  const fa=t.closest('[data-fold-all]');if(fa){const c=collapsed();c.clear();if(fa.dataset.foldAll==='1'){pl.projects.forEach(p=>c.add('p:'+p.id));(P.gkeys||[]).forEach(k=>c.add('g:'+k));if(P.colSeen)[...P.colSeen].forEach(k=>{if(/^(g|op):/.test(k))P.colSeen.delete(k);});}try{localStorage.setItem(colKey(),JSON.stringify([...c]));}catch(_){}drawPlanner();wire();return;}
  const mt=t.closest('[data-m-toggle]');if(mt){const k=mt.dataset.mToggle;if(P.mOpen.has(k))P.mOpen.delete(k);else P.mOpen.add(k);drawPlanner();wire();return;}
  {const pf=t.closest('[data-pfix]');if(pf){if(fixProject(pf.dataset.pfix)){queueSave();draw();window.toast?.('Moved the epic to the project GUS has it in.',false);}return;}}
  const fr=t.closest('[data-fold-row]')||(t.closest('tr.pl-g-proj')&&!t.closest('button,a,input,select,textarea,label,summary,[contenteditable],[data-tip-meas],[data-tip-meth]')&&t.closest('tr.pl-g-proj').querySelector('[data-fold-row]'));if(fr){const k=fr.dataset.foldRow;setCollapsed(k,!collapsed().has(k));quietDraw(fr.closest('tr'));return;}
  if(t.closest('[data-proj-add-epic]')){newEpicAt(c.p);return;}
  if(t.closest('[data-epics-toggle]')){P.epicsOpen=!P.epicsOpen;if(P.epicsOpen)P.projOpen=false;drawPlanner();wire();return;}
  const ge=t.closest('[data-goto-epic]');if(ge&&!t.closest('a')){const id=ge.dataset.gotoEpic,ee=findE(id);if(ee){setCollapsed('p:'+ee.projectId,false);setCollapsed('e:'+id,false);}P.epicsOpen=false;drawPlanner();wire();const row=P.el.querySelector(`[data-e="${id}"]`);if(row){row.scrollIntoView({block:'center'});row.classList.add('pl-flash');setTimeout(()=>row.classList.remove('pl-flash'),2600);}return;}
  if(t.closest('[data-proj-toggle]')){P.projOpen=!P.projOpen;if(P.projOpen)P.epicsOpen=false;drawPlanner();wire();return;}
  const cp=t.closest('[data-chat-p]');if(cp){toggleChatFilter(cp.dataset.chatP);return;}
  const rmc=t.closest('[data-eng-rmc]');if(rmc){const id=rmc.dataset.engRmc,nm=(P.members.find(g=>g.id===id)||{}).name||'this engineer';H.confirm({title:'Remove from Plan?',message:`Remove ${nm} from this plan's capacity? Their leave and on-call days are cleared in Leaves & on-call. The GUS team roster and their workstream assignments are not changed; you can add them back from Leaves & on-call.`,ok:'Remove',cancel:'Cancel'}).then(ok=>{if(!ok)return;removeEng(id);drawSummary();queueSave();window.toast?.(nm+' removed from the plan.',false);});return;}
  const kp=t.closest('[data-kpi]');if(kp){applyKpi(kp.dataset.kpi);return;}
  {const dv=t.closest('[data-defview]');if(dv&&!dv.disabled){const clear=dv.dataset.defview==='clear',v=clear?null:viewOf(P.view),G={project:'Project',outcome:'Outcome',priority:'Priority',line:'ATL/BTL',theme:'Theme',wsowner:'Workstream owner',eowner:'Development Lead',method:'V2MOM method'};dv.disabled=true;
    const done=H.setPlanView(v);if(P.el&&P.el.isConnected){drawTools();drawPlanner();wire();} /* the browser copy is set at once, so the menu shows the new default straight away */
    done.then(ok=>window.toast?.(clear?'Default view reset: the planner opens grouped by Project.':ok?`Saved: the planner opens grouped by ${G[v.group]} for you.`:(H.planView&&H.planView()?'Saved in this browser only (the backup copy in your settings did not save).':'Could not save your default view.'),!ok&&!clear));return;}}
  if(t.closest('[data-clear-view]')){P.view=Object.assign(P.view,{q:'',tok:[],release:[],line:[],eng:[],theme:[],col:{}});saveFilters();drawTools();drawPlanner();wire();return;}
  if(t.closest('#pl-save')){const b=t.closest('#pl-save');b.disabled=true;P.state='dirty';flush().then(()=>{b.disabled=false;if(P.state==='saved')window.toast?.('Plan saved to GUS Apps for the whole team.');else window.toast?.('Could not save the plan.',true);},()=>{b.disabled=false;});return;}
  {const ap=t.closest('[data-ai-plan]');if(ap){if(P.tab!=='rps')drawRps();if(!window.PlanAiDeck||!P.rvAi){window.toast?.('The plan summary deck is not available yet.',true);return;}
    window.PlanAiDeck.run(P.rvAi(),ap).then(r=>window.toast?.('Saved '+r.name+(r.note?' · '+r.note:''),!!r.note&&false),err=>window.toast?.(err.message,true));return;}}
  {const dk=t.closest('#pl-present,[data-deck]');if(dk)return presentPlan(dk.dataset.deck||'present',dk.dataset.scope,dk.dataset.mode,dk);}
  if(t.closest('#pl-leaves'))return openLeaves();
  if(t.closest('#pl-commit'))return openCommit(false);
  if(t.closest('[data-add-epic]')){const e=newEpic(c.p);pl.epics.push(e);draw();queueSave();P.el.querySelector(`[data-e="${e.id}"] .pl-ename`)?.focus();return;}
  if(t.closest('[data-doc]')){const e=findE(t.closest('[data-doc]').dataset.doc);if(e)openDocPop(e,t.closest('[data-doc]'));return;}
  if(t.closest('[data-doc-open]'))return;
  if(t.closest('[data-add-ws]')){const e=findE(c.e);if(e)addWsRow(e);return;}
  const line=t.closest('[data-line]');if(line){const e=findE(c.e);if(e){const v=line.dataset.line,w=c.w&&e.workstreams.find(x=>x.id===c.w);if(w){e.workstreams.forEach(x=>{x.line=x.line||e.line;});w.line=v;deriveLine(e);}else{e.line=v;e.workstreams.forEach(x=>{x.line=v;});}drawKeep();queueSave(); /* r115.21: flipping ABL/BTL keeps the page where it was (draw() jumped to the top) */
    const sel=(c.w?`tr[data-wr="${CSS.escape(c.w)}"]`:`tr[data-e="${CSS.escape(c.e)}"]:not([data-wr])`)+` [data-line="${v}"]`;P.el.querySelector(sel)?.focus({preventScroll:true});}return;}
  if(t.closest('[data-del-ws]')){const e=findE(c.e),w=e&&e.workstreams.find(x=>x.id===c.w);if(!e||!w)return;if(w.gusId)delItemDlg('ws',e,w,t.closest('[data-del-ws]'));else{e.workstreams=e.workstreams.filter(x=>x.id!==c.w);draw();queueSave();}return;}
  if(t.closest('[data-del-epic]')){const e=findE(c.e);if(!e)return;const go=()=>{pl.epics=pl.epics.filter(x=>x.id!==c.e);draw();queueSave();};if(!e.gusId&&!e.name&&!epicDays(e))go();else if(e.gusId)delItemDlg('epic',e,null,t.closest('[data-del-epic]'));else confirmAt(t.closest('[data-del-epic]'),'Delete this epic and its workstreams?',go);return;}
  if(t.closest('[data-del-proj]')){delProjectDlg(c.p,t.closest('[data-del-proj]'));return;}
  if(t.closest('[data-proj-del]')){delProjectDlg(c.p,t.closest('[data-proj-del]'));return;}
}

// ── Dialogs ─────────────────────────────────────────────────────────────────
let modal=null;
/** "SMART goal missing" in lists and dialogs: leave the dialog and jump to that epic's row in the planner. */
// Go to row (Suggestions inbox): open the project, the group (grouped views) and the epic, clear filters only if they hide the row,
// then highlight the epic or workstream row and focus the field the suggestion is about, ready to edit.
const SG_FIELD={'ws-no-days':'days','ws-no-engineer':'engs','epic-no-owner':'owners','epic-no-release':'release','epic-no-project':'project','ws-duplicate':'ws','drift-ws':'ws','drift-epic':'name'};
const GOTO_FOCUS='input:not([type=hidden]):not(:disabled):not([tabindex="-1"]),select:not(.cs-native):not(:disabled):not([tabindex="-1"]),textarea:not(:disabled),button:not(:disabled):not([tabindex="-1"]),[contenteditable="true"]';
function gotoRow(id,wid,rule){const ee=findE(id);closeModal();hideTip();setTab('plan');if(!ee)return;
  setCollapsed('p:'+ee.projectId,false);setCollapsed('e:'+id,false);P.epicsOpen=false;P.reveal=id;
  const inDom=()=>wid?(P.el.querySelector(`tr[data-wr="${CSS.escape(wid)}"]`)||P.el.querySelector(`td[data-w="${CSS.escape(wid)}"]`)?.closest('tr')):P.el.querySelector(`tr[data-e="${CSS.escape(id)}"]:not([data-wr])`);
  // Big plans (WIN_MIN+ rows) keep only the rows near the scroll position in the DOM: find the row in P.win, scroll to it, then sync the window.
  const inWin=()=>{const W=P.win;if(!W)return -1;return W.rows.findIndex(h=>{const tag=h.slice(0,h.indexOf('>'));return wid?(tag.includes(`data-wr="${wid}"`)||h.includes(`data-w="${wid}"`)):(tag.includes(`data-e="${id}"`)&&!tag.includes('data-wr='));});};
  const bring=i=>{const W=P.win,wrap=P.el.querySelector('.pl-grid-wrap'),tb=wrap&&wrap.querySelector('tbody');if(!W||!tb)return;const y=W.pre[i];
    if(wrap.scrollHeight>wrap.clientHeight+1)wrap.scrollTop=Math.max(0,y-wrap.clientHeight/2);else window.scrollTo({top:Math.max(0,tb.getBoundingClientRect().top+scrollY+y-innerHeight/2)});winSync(true);};
  const find=()=>{let r=inDom();if(r)return r;const i=inWin();if(i<0)return null;bring(i);return inDom();};
  let row=null;
  try{drawPlanner();wire();row=find();
    if(!row&&inWin()<0&&filtersOn(P.view)){const V=P.view;V.q='';V.col={};V.tok=[];V.chatPid='';MF.forEach(k=>{V[k]=[];});saveFilters();drawTools();drawSummary();drawPlanner();wire();row=find();if(row)window.toast?.('Filters were cleared to show this row.',false);}}
  finally{P.reveal=null;}
  if(!row){window.toast?.('That row is not in the plan any more. Refresh the suggestions.',true);return;}
  const c=SG_FIELD[rule],cell0=c&&(wid?row.querySelector(`td.c-${c}[data-w="${CSS.escape(wid)}"]`):row.querySelector(`td.c-${c}`)),ctl=cell0&&cell0.querySelector(GOTO_FOCUS),cell=ctl?cell0:null,
    tgt=ctl||row.querySelector(`[data-f="name"]${wid?'':':not([data-w] *)'}`)||row.querySelector(GOTO_FOCUS);
  clearTimeout(P.gotoT);P.el.querySelectorAll('.pl-goto').forEach(x=>x.classList.remove('pl-goto'));P.el.querySelectorAll('.pl-goto-cell').forEach(x=>x.classList.remove('pl-goto-cell'));
  row.scrollIntoView({block:'center'});row.classList.remove('pl-flash');void row.offsetWidth;row.classList.add('pl-flash','pl-goto');if(cell)cell.classList.add('pl-goto-cell');
  if(tgt){tgt.focus({preventScroll:true});if(tgt.select&&tgt.tagName==='INPUT')tgt.select();}
  if(c&&!cell)window.toast?.('The row is highlighted. Its field for this suggestion is not shown in this view.',false);
  setTimeout(()=>row.classList.remove('pl-flash'),2600);P.gotoT=setTimeout(()=>{row.classList.remove('pl-goto');cell&&cell.classList.remove('pl-goto-cell');},6000);}
function gotoMissingGoal(id){const ee=findE(id);closeModal();hideTip();setTab('plan');if(ee){setCollapsed('p:'+ee.projectId,false);setCollapsed('e:'+id,false);}P.epicsOpen=false;drawPlanner();wire();const row=P.el.querySelector(`[data-e="${id}"]`);if(row){row.scrollIntoView({block:'center'});row.classList.add('pl-flash');setTimeout(()=>row.classList.remove('pl-flash'),2600);}}
document.addEventListener('click',e=>{const m=e.target.closest&&e.target.closest('[data-sg-miss]');if(m){e.preventDefault();gotoMissingGoal(m.dataset.sgMiss);}});
document.addEventListener('keydown',e=>{if(e.key!=='Enter'&&e.key!==' ')return;const m=e.target.closest&&e.target.closest('[data-sg-miss]');if(m){e.preventDefault();gotoMissingGoal(m.dataset.sgMiss);}});
function closeModal(){if(!modal)return false;document.removeEventListener('keydown',modal.key,true);modal.el.remove();modal.opener&&modal.opener.focus&&modal.opener.focus();modal=null;return true;}
/* Suggestions inbox (r111): the one place where agent work becomes real. Hygiene checks (backend/hygiene.js, live GUS reads) and imported agent
 * proposals (releaseiq-monthly-review) are listed with their evidence. A person approves, edits or dismisses each one; nothing changes before that.
 * Approve uses the planner's own edit paths (owner, Pull from GUS, Save to GUS), so GUS is written only the way it always is. */
const SG={n:null,team:'',at:0,last:null,hiddenOpen:false,st:new Map(),type:'',sel:new Set(),run:false,q:Promise.resolve(),focus:''};   // type: the type filter ('' = all); sel: selected suggestion keys (bulk actions, r115)   // st: suggestion key -> {s:'busy'|'ok'|'err', t:text} while an approved action runs (shown on its card)
const SG_ST_ICON={busy:'<span class="pl-sg-spin" aria-hidden="true"></span>',ok:'<span class="pl-sg-tick" aria-hidden="true">✓</span>',err:'<span class="pl-sg-bad" aria-hidden="true">!</span>'};
const sgStatus=k=>{const x=SG.st.get(k);return x?`<div class="pl-sg-st pl-sg-st-${x.s}" role="status" aria-live="polite">${SG_ST_ICON[x.s]||''}<span>${esc(x.t)}</span></div>`:'';};
const SG_SEV=[['high','High'],['medium','Medium'],['low','Low']];
function sgBadge(){const b=document.getElementById('pl-inbox');if(!b)return;const s=b.querySelector('.pl-ib-n');if(!s)return;const n=SG.team===H.team.Id?SG.n:null;s.textContent=n?String(n):'';s.hidden=!n;b.setAttribute('aria-label','Suggestions'+(n?': '+n+' to review':''));}
async function sgLoad(){const tid=H.team.Id,r=await call('suggest-list',{teamId:tid});if(H.team.Id!==tid)return null;SG.team=tid;SG.at=Date.now();SG.last=r;for(const [k,x] of SG.st)if(x.s!=='busy')SG.st.delete(k);SG.n=(r.findings||[]).length;sgBadge();sgRows();return r;}
/** Count for the badge: once per team every 10 minutes, after the plan has loaded (a few read-only GUS queries). */
function sgSoon(){const tid=H.team.Id;let n=0;const t=setInterval(()=>{if(H.team.Id!==tid||++n>40){clearInterval(t);return;}if(!P.plan)return;clearInterval(t);if(SG.team===tid&&Date.now()-SG.at<600000){sgBadge();return;}sgLoad().catch(()=>{});},1500);}
function sgVal(v){if(v==null||v==='')return '—';if(Array.isArray(v))return v.length?v.map(sgVal).join(', '):'—';if(typeof v==='object')return Object.entries(v).map(([k,x])=>k+': '+sgVal(x)).join('; ');return String(v);}
// Evidence as one short line (r114, same layout as the Agents slide): "Dashboard: no days · GUS: planned release 268 · Open in GUS ↗".
const SG_LBL={days:'days',engineers:'engineer',owners:'owner',developmentLead:'Development Lead',plannedRelease:'planned release',release:'release',releaseId:'release',projectId:'project',line:'',sameAs:'same name as',alsoIn:'also linked from',waitingSince:'waiting since',gusId:'GUS id',health:'health',month:'month',name:'Name',engineer:'Engineer',plannedEffort:'Planned effort',project:'Project'};
const sgNone=v=>v==null||v===''||v===0||(Array.isArray(v)&&!v.length);
function sgSide(side,o){
  if(o===null)return side+': could not be read';
  if(!o||typeof o!=='object')return '';
  const ps=Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>{const l=k in SG_LBL?SG_LBL[k]:k;if(k==='waitingSince')v=String(v).slice(0,16).replace('T',' ');return sgNone(v)?'no '+(l||k):(l?l+' ':'')+sgVal(v);});
  return ps.length?side+': '+ps.join(', '):'';
}
function sgEvidence(f){
  const ev=f.evidence||{};
  if(f.rule==='monthly-draft'){const xs=ev.evidence||[];return xs.length?`<details class="pl-sg-evd"><summary>From ${xs.length} work item${xs.length===1?'':'s'} that moved in ${esc(ev.month||'')}</summary><ul>${xs.map(x=>`<li>${x.link?`<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.label)} ↗</a>`:esc(x.label)}</li>`).join('')}</ul></details>`:'';}
  if(/^drift-/.test(f.rule)){
    const pairs=Object.entries(ev).filter(([,v])=>v&&typeof v==='object'&&!Array.isArray(v)&&('dashboard' in v||'gus' in v));
    return pairs.map(([k,v])=>`<span class="pl-sg-kv"><b>${esc(SG_LBL[k]||k)}</b> Dashboard: ${esc(sgVal(v.dashboard))}${v.dashboardWithBtl!=null&&v.dashboardWithBtl!==v.dashboard?` (${esc(sgVal(v.dashboardWithBtl))} with BTL)`:''}${v.toGus!=null&&v.toGus!==v.dashboard?` (${esc(sgVal(v.toGus))} with child items: what Save to GUS sends)`:''} · GUS: ${esc(sgVal(v.gus))}</span>`);
  }
  return [sgSide('Dashboard',ev.dashboard),sgSide('GUS',ev.gus)].filter(Boolean).map(esc);
}
// The card's primary action ('' when there is none). Bulk approve (r115) covers the ones a person can approve right here.
function sgPrimary(f){const e=f.epic&&findE(f.epic.id);
  if(f.rule==='monthly-draft')return 'draft';
  if(f.rule==='epic-no-owner'&&f.proposal&&f.proposal.ownerId&&e)return 'owner';
  if(f.rule==='drift-epic'&&sgEffOnly(f,e))return 'effort';   // r115.29: only the planned effort differs, so it can be approved here
  if(/^drift-/.test(f.rule))return 'pull';
  if(f.rule==='gus-stuck')return 'push';
  if(f.rule==='btl-in-release'&&e&&e.gusId&&e.line==='BTL')return 'untag';
  return '';}
// A linked ABL epic of this team whose planned effort differs from GUS (r115.29). sgEffOnly: nothing else differs.
const sgEff=(f,e)=>!!(f&&f.rule==='drift-epic'&&f.evidence&&f.evidence.plannedEffort&&e&&e.gusId&&!e.foreign&&e.line==='ABL');
const sgEffOnly=(f,e)=>sgEff(f,e)&&Object.keys(f.evidence).filter(k=>f.evidence[k]&&typeof f.evidence[k]==='object'&&('dashboard' in f.evidence[k]||'gus' in f.evidence[k])).every(k=>k==='plannedEffort');
const SG_BULK={effort:'Save selected efforts to GUS',untag:'Remove selected from the GUS release',owner:'Set selected owners',draft:'Save selected drafts'};
const sgFree=f=>{const s=(SG.st.get(f.key)||{}).s;return s!=='busy'&&s!=='ok';};
// Row suggestions (r115): the Suggestions icon on an epic row (epic-level suggestions) or a workstream row (that workstream's).
// Only active suggestions (SG.last.findings): dismissed and done ones live in hiddenList and are never shown on a row.
const SG_RANK={high:3,medium:2,low:1};let SG_IX=null,SG_IXof=null;
function sgRowList(eid,wid){const r=SG.team===H.team.Id&&SG.last;if(!r||!Array.isArray(r.findings))return [];
  if(SG_IXof!==r.findings){SG_IX=new Map();SG_IXof=r.findings;for(const f of r.findings){if(!f||!f.epic||!f.epic.id)continue;const k=f.epic.id+'|'+(f.workstream&&f.workstream.id||'');if(!SG_IX.has(k))SG_IX.set(k,[]);SG_IX.get(k).push(f);}}
  return SG_IX.get(eid+'|'+(wid||''))||[];}
function sgRowInner(eid,wid,name){const fs=sgRowList(eid,wid);if(!fs.length)return '';
  const top=fs.reduce((a,f)=>(SG_RANK[f.severity]||0)>(SG_RANK[a]||0)?f.severity:a,'low'),n=fs.length,what=wid?'workstream':'epic';
  return `<button type="button" class="pl-sg pl-sgr pl-sgr-${esc(top)}" data-sgr-e="${esc(eid)}" data-sgr-w="${esc(wid||'')}" aria-haspopup="dialog" aria-label="${n} suggestion${n===1?'':'s'} for ${esc(name||'this '+what)}" title="${n} suggestion${n===1?'':'s'} for this ${what}: ${esc(fs.map(f=>f.rule).join(', '))}"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2.5a5 5 0 0 0-3 9v2h6v-2a5 5 0 0 0-3-9z"/><path d="M7.5 16h5M8.5 18h3"/></svg><b class="pl-ac-n">${n}</b></button>`;}
const sgRowBtn=(e,w)=>`<span class="pl-sgw pl-sgrw" data-sgr-slot="${esc(e.id)}|${esc(w&&w.id||'')}">${sgRowInner(e.id,w&&w.id,w?w.name:e.name)}</span>`;
/** Redraw every row icon in place after the suggestions change (load, dismiss, approve). */
function sgRows(){const em=new Map(((P.plan&&P.plan.epics)||[]).map(e=>[e.id,e]));document.querySelectorAll('[data-sgr-slot]').forEach(sl=>{const [eid,wid]=sl.dataset.sgrSlot.split('|'),e=em.get(eid),w=e&&wid?(e.workstreams||[]).find(x=>x.id===wid):null;const h=sgRowInner(eid,wid,w?w.name:e&&e.name);if(sl.innerHTML!==h)sl.innerHTML=h;});}
function sgRowPop(eid,wid,opener){const fs=sgRowList(eid,wid);document.querySelector('.pl-sgp')?.remove();if(!fs.length)return;
  const e=findE(eid),w=e&&wid?(e.workstreams||[]).find(x=>x.id===wid):null;
  const pop=document.createElement('div');pop.className='pl-sgp pl-sgrp';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Suggestions for this '+(w?'workstream':'epic'));
  const sep='<i aria-hidden="true"> · </i>',item=f=>{const ev=sgEvidence(f),parts=f.rule==='monthly-draft'?[]:(Array.isArray(ev)?ev:[]),lk=f.workstream&&f.workstream.link||f.epic&&f.epic.link;
    return `<li class="pl-sgr-it pl-sg-${esc(f.severity)}"><div class="pl-sgr-h"><span class="pl-sg-chip">${esc(f.rule)}</span> <b>${esc(f.what)}</b></div>${parts.length||lk?`<div class="pl-sgr-ev">${parts.join(sep)}${lk?`${parts.length?sep:''}<a href="${esc(lk)}" target="_blank" rel="noopener">Open in GUS ↗</a>`:''}</div>`:''}<button type="button" class="button small" data-sgr-open="${esc(f.key)}">Review in Suggestions</button></li>`;};
  pop.innerHTML=`<h4>Suggestions <small>${esc(w?w.name||'(unnamed workstream)':e&&e.name||'(unnamed epic)')}</small></h4><ul class="pl-sgr-l">${fs.map(item).join('')}</ul><p class="pl-sgp-n">Approve or dismiss them in Suggestions. Nothing changes from here.</p><div class="pl-sgp-a"><button type="button" class="button" data-sgr-x>Close</button></div>`;
  H.popHost().appendChild(pop);
  const r=opener.getBoundingClientRect(),wd=Math.min(460,innerWidth-24);pop.style.width=wd+'px';pop.style.left=Math.max(12,Math.min(r.left,innerWidth-wd-12))+'px';
  pop.style.top=Math.min(r.bottom+8,Math.max(12,innerHeight-pop.offsetHeight-12))+'px';
  const close=(back=true)=>{pop.remove();document.removeEventListener('mousedown',away,true);window.removeEventListener('keydown',key,true);if(back)try{opener.querySelector('button')?.focus();}catch(_){}};
  const away=ev=>{if(!pop.isConnected){close(false);return;}if(!pop.contains(ev.target)&&!ev.target.closest('.pl-sgrw'))close(false);},key=ev=>{if(!pop.isConnected){close(false);return;}if(ev.key==='Escape'){ev.stopImmediatePropagation();ev.preventDefault();close();}};   // a replaced popover only removes its listeners
  document.addEventListener('mousedown',away,true);window.addEventListener('keydown',key,true);   // window capture: runs before the planner's document-level Escape handlers (full screen, chat filter)
  pop.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;if(b.matches('[data-sgr-x]')){close();return;}
    const k=b.dataset.sgrOpen;if(k){close(false);SG.type='';SG.focus=k;openInbox(document.getElementById('pl-inbox')||opener);}});
  pop.querySelector('[data-sgr-open]')?.focus();}
/** Inbox opened from a row: scroll to that card, mark it and focus its first button. */
function sgHit(el,done){const k=SG.focus;if(!k||!el)return;const li=el.querySelector(`[data-sg-item="${CSS.escape(k)}"]`);if(!li){if(done)SG.focus='';return;}SG.focus=''; // done: the list has loaded, so a card that is gone (resolved elsewhere) is not focused later
  li.classList.add('pl-sg-hit');li.scrollIntoView({block:'center'});(li.querySelector('.pl-sg-acts button')||li.querySelector('input,button'))?.focus();setTimeout(()=>li.classList.remove('pl-sg-hit'),2600);}   // not running and not done: can be selected
function sgActions(f){
  const b=(a,l,p)=>`<button type="button" class="button small${p?' primary':''}" data-sg-do="${a}" data-sg-key="${esc(f.key)}">${l}</button>`,e=f.epic&&findE(f.epic.id),out=[],a=sgPrimary(f);
  if(a)out.push(b(a,{draft:'Approve draft',owner:'Approve: owner '+esc(f.proposal&&f.proposal.value||''),effort:'Save effort to GUS',pull:'Open Pull from GUS',push:'Resend to GUS',untag:'Approve: remove from the GUS release'}[a],true));
  if(a!=='effort'&&sgEff(f,e))out.push(b('effort','Save effort to GUS'));   // other fields differ too: Pull from GUS stays first
  if(a==='effort')out.push(b('effortpull','Sync Effort from GUS'));   // r115.47: the other direction. It only opens the Pull from GUS review: a person decides there, nothing changes on the dashboard by itself
  if(e)out.push(b('goto','Go to row'));
  out.push(b('dismiss','Dismiss'));
  return out.join('');
}
function sgItem(f){
  const gl=(u,l)=>u?`<a href="${esc(u)}" target="_blank" rel="noopener">${l} ↗</a>`:'';
  const links=[gl(f.epic&&f.epic.link,f.workstream&&f.workstream.link?'Epic in GUS':'Open in GUS'),gl(f.workstream&&f.workstream.link,'Story in GUS')].filter(Boolean);
  const ev=sgEvidence(f),parts=Array.isArray(ev)?ev:[];
  const draft=f.rule==='monthly-draft'?`${ev}<label class="pl-sg-lbl"><span>Draft ${esc(f.evidence.month)} update: edit before approving</span><textarea rows="2" maxlength="4000" data-sg-text="${esc(f.key)}">${esc(f.evidence.text||'')}</textarea></label><small class="pl-sg-note">Approving saves it as the Release Review draft. It reaches GUS only when someone opens it in Release Review and selects Save update.${f.source?' Drafted by '+esc(f.source)+'.':''}</small>`:'';
  const wm=f.rule!=='monthly-draft'&&/^(.+?)\s+(differs from GUS: .+)$/.exec(String(f.what||'')),title=wm?wm[1]:f.what,why=wm?wm[2]:'';   // r115.47: the reason is a chip before the name
  const st=(SG.st.get(f.key)||{}).s,acts=st==='busy'||st==='ok'?'':sgActions(f);
  // With no Approve button, say what to fix; with one, the button says it.
  const fix=f.proposal&&f.rule!=='monthly-draft'&&acts&&!sgPrimary(f)?`<span class="pl-sg-fix">${esc(f.proposal.action)}</span>`:'';
  // Compact card (r115): line 1 is the chip and title, line 2 the evidence (cut to one line, full text in its tooltip) with the GUS links kept visible.
  const sep='<i aria-hidden="true"> · </i>',evt=[...parts,fix].filter(Boolean).join(sep),tip=evt.replace(/<[^>]*>/g,'');
  const line=evt||links.length?`<div class="pl-sg-ev">${evt?`<span class="pl-sg-evt" title="${tip}">${evt}</span>`:''}${links.length?`<span class="pl-sg-evl">${evt?sep:''}${links.join(sep)}</span>`:''}</div>`:'';
  return `<li class="pl-sg-it pl-sg-${esc(f.severity)}${st?' pl-sg-is-'+st:''}" data-sg-item="${esc(f.key)}"><div class="pl-sg-h">${sgFree(f)?`<input type="checkbox" class="pl-sg-pick" data-sg-pick="${esc(f.key)}" aria-label="Select: ${esc(f.what)}"${SG.sel.has(f.key)?' checked':''}>`:''}<span class="pl-sg-chip"${f.about?` title="${esc(f.about)}" tabindex="0"`:''}>${esc(f.rule)}</span>${f.about?`<span class="pl-sg-sr">${esc(f.about)}</span>`:''}${why?`<span class="pl-sg-chip pl-sg-why">${esc(why)}</span>`:''}<b title="${esc(f.what)}">${esc(title)}</b></div>${line}${draft}${sgStatus(f.key)}${acts?`<div class="pl-sg-acts">${acts}</div>`:''}</li>`;
}
function sgBody(r){
  if(!r)return '<p role="status">Checking the plan against GUS…</p>';
  const fs=r.findings||[],intro=`<p class="pl-sg-intro">Checks and agents propose; you decide. Nothing changes until you approve it here. Every suggestion shows its evidence.${r.month?` <span class="pl-sg-mo">Review month ${esc(r.month)}</span>`:''}</p>`;
  const warn=r.gusError?`<div class="note warning">GUS could not be read (${esc(r.gusError)}). Only the checks that need no GUS ran.</div>`:(r.skipped&&r.skipped.length?`<div class="note">Skipped: ${esc(r.skipped.join(', '))}.</div>`:'');
  const tools=`<div class="pl-sg-tools"><button type="button" class="button small" data-sg-do="refresh">Refresh</button><button type="button" class="button small" data-sg-do="import">Import proposals file</button><input type="file" accept=".json,application/json" data-sg-file hidden>${r.hidden?`<button type="button" class="text-button" data-sg-do="hidden">${SG.hiddenOpen?'Hide':'Show'} dismissed and done (${r.hidden})</button>`:''}</div>`;
  if(SG.type&&!fs.some(f=>f.rule===SG.type))SG.type='';
  const shown=SG.type?fs.filter(f=>f.rule===SG.type):fs;
  const bulk=fs.length?`${sgFilters(fs)}<div class="pl-sg-bulk"><label class="pl-sg-all"><input type="checkbox" data-sg-all> Select all shown</label><span class="pl-sg-cnt" aria-live="polite"></span><button type="button" class="button small primary" data-sg-do="bulk-approve" disabled>Approve selected</button><button type="button" class="button small" data-sg-do="bulk-dismiss" disabled>Dismiss selected</button></div>`:'';
  const groups=SG_SEV.map(([k,l])=>{const xs=shown.filter(f=>f.severity===k);return xs.length?`<h3 class="pl-sg-g">${l} <span>${xs.length}</span></h3><ul class="pl-sg-l">${xs.map(sgItem).join('')}</ul>`:'';}).join('');
  const hid=SG.hiddenOpen&&r.hiddenList&&r.hiddenList.length?`<h3 class="pl-sg-g">Dismissed and done</h3><ul class="pl-sg-l pl-sg-hid">${r.hiddenList.map(h=>`<li class="pl-sg-it"><div class="pl-sg-h"><span class="pl-sg-chip">${esc(h.rule)}</span>${esc(h.what)}</div><div class="pl-sg-about">${esc(h.mark.kind)}${h.mark.by?' by '+esc(h.mark.by):''} · ${esc(String(h.mark.at||'').slice(0,10))}${h.mark.note?' · '+esc(h.mark.note):''}</div><div class="pl-sg-acts"><button type="button" class="button small" data-sg-do="undo" data-sg-key="${esc(h.key)}">Restore</button></div></li>`).join('')}</ul>`:'';
  return intro+warn+tools+bulk+(fs.length?groups:'<p class="pl-sg-empty">Nothing to review. The plan matches GUS for every check that ran.</p>')+hid;
}
// Type filter chips: one per rule with its count, "All" first.
function sgFilters(fs){const m=new Map();fs.forEach(f=>m.set(f.rule,(m.get(f.rule)||0)+1));const c=(t,l,n)=>`<button type="button" class="pl-sg-ft${SG.type===t?' on':''}" data-sg-type="${esc(t)}" aria-pressed="${SG.type===t}">${l} <span>${n}</span></button>`;
  return `<div class="pl-sg-flt" role="group" aria-label="Show one type of suggestion">${c('','All',fs.length)}${[...m].sort((a,b)=>b[1]-a[1]).map(([t,n])=>c(t,esc(t),n)).join('')}</div>`;}
// Bulk bar state from the selection: counts, button labels, and the Select all shown box.
function sgBulkSync(el){const fs=(SG.last&&SG.last.findings)||[],live=new Set(fs.map(f=>f.key));for(const k of SG.sel)if(!live.has(k))SG.sel.delete(k);
  const q=s=>el.querySelector(s),c=q('.pl-sg-cnt');if(!c)return;const sel=fs.filter(f=>SG.sel.has(f.key)&&sgFree(f)),ap=sel.filter(f=>SG_BULK[sgPrimary(f)]),kinds=new Set(ap.map(sgPrimary));
  c.textContent=sel.length?`${sel.length} selected`:'';const a=q('[data-sg-do="bulk-approve"]'),d=q('[data-sg-do="bulk-dismiss"]');
  a.disabled=!!SG.run||!ap.length;a.textContent=ap.length?`${kinds.size===1?SG_BULK[[...kinds][0]]:'Approve selected'} (${ap.length})`:'Approve selected';
  d.disabled=!!SG.run||!sel.length;d.textContent='Dismiss selected'+(sel.length?` (${sel.length})`:'');
  const boxes=[...el.querySelectorAll('.pl-sg-l:not(.pl-sg-hid) .pl-sg-pick')],all=q('[data-sg-all]');if(all){all.checked=!!boxes.length&&boxes.every(x=>x.checked);all.indeterminate=!all.checked&&boxes.some(x=>x.checked);all.disabled=!boxes.length;}}
function sgPaint(el,r,keep){const mb=el&&el.querySelector('#pl-mb');if(!mb)return;const sc=[mb,mb.parentNode],top=keep||sc.map(n=>n.scrollTop);mb.innerHTML=sgBody(r);sc.forEach((n,i)=>{n.scrollTop=top[i];});sgBulkSync(el);sgHit(el,!!(r&&Array.isArray(r.findings)));return top;} // the inbox list scrolls inside #pl-mb: keep its position across repaints
async function openInbox(opener){
  const el=openModal('Suggestions',sgBody(SG.team===H.team.Id?SG.last:null),opener,true);el.querySelector('.pl-modal').classList.add('pl-inbx');setTimeout(()=>sgHit(el,!!SG.last),0);if(H.team&&H.team.Name)el.querySelector('#pl-mt').insertAdjacentHTML('afterend',`<small class="pl-sg-sub">${esc(H.team.Name)}</small>`);
  const find=k=>((SG.last&&SG.last.findings)||[]).find(f=>f.key===k);
  // Every suggest-* write rewrites the team's whole suggestion record (revision check, no lock), so they run one at a time: parallel writes could drop each other's marks.
  const write=(a,d)=>{const p=SG.q.then(()=>call(a,d));SG.q=p.catch(()=>{});return p;};   // SG.q is module level: a reopened inbox waits for the earlier run
  const reload=async quiet=>{const top=quiet?null:sgPaint(el,null);try{sgPaint(el,await sgLoad(),top||undefined);}catch(e){el.querySelector('#pl-mb').innerHTML=`<div class="note warning">Could not load suggestions: ${esc(e.message||e)}</div>`;}};
  // Progress on the card itself: a spinner while the change runs, a tick when it is confirmed, then the card leaves the list (it stays under Dismissed and done).
  const card=(k,st,t)=>{if(st)SG.st.set(k,{s:st,t});else SG.st.delete(k);const li=el.querySelector(`[data-sg-item="${CSS.escape(k)}"]`),f=find(k);if(li&&f){const n=document.createElement('div');n.innerHTML=sgItem(f);li.replaceWith(n.firstElementChild);}};
  const finish=async(k,how,t)=>{card(k,'ok',t);
    await Promise.all([wait(2200),write('suggest-resolve',{teamId:H.team.Id,key:k,how}).catch(()=>{/* GUS already has the change: the check clears on the next refresh anyway */})]);SG.st.delete(k);await drop(k,{kind:'resolved',note:how});};
  // Take one card out of the open list in place (swipe right, then the gap closes): no refetch, no repaint, the dialog stays open and keeps its scroll.
  const drop=async(k,mark)=>{SG.st.delete(k);const li=el.querySelector(`.pl-sg-l:not(.pl-sg-hid) [data-sg-item="${CSS.escape(k)}"]`);
    if(li){const ul=li.parentNode,g=parseFloat(getComputedStyle(ul).rowGap)||0,still=matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(!still){li.style.height=li.offsetHeight+'px';li.classList.add('pl-sg-out');await wait(260);li.classList.add('pl-sg-gone');li.style.height='0px';li.style.marginBottom=(-g)+'px';await wait(220);}
      li.remove();const h=ul.previousElementSibling,n=ul.querySelectorAll('.pl-sg-it').length;
      if(!n){ul.remove();h&&h.classList.contains('pl-sg-g')&&h.remove();}else{const c=h&&h.querySelector('span');if(c)c.textContent=n;}}
    const r=SG.last;if(r){const f=(r.findings||[]).find(x=>x.key===k);r.findings=(r.findings||[]).filter(x=>x.key!==k);
      if(f){r.hidden=(r.hidden||0)+1;(r.hiddenList=r.hiddenList||[]).unshift({key:k,what:f.what,rule:f.rule,mark:{kind:mark.kind,at:new Date().toISOString(),note:mark.note||''}});}
      const tb=el.querySelector('[data-sg-do="hidden"]');if(tb)tb.textContent=`${SG.hiddenOpen?'Hide':'Show'} dismissed and done (${r.hidden})`;
      else if(r.hidden){const t=el.querySelector('.pl-sg-tools');t&&t.insertAdjacentHTML('beforeend',`<button type="button" class="text-button" data-sg-do="hidden">Show dismissed and done (${r.hidden})</button>`);}
      if(!r.findings.length&&!el.querySelector('.pl-sg-empty')){const t=el.querySelector('.pl-sg-tools');t&&t.insertAdjacentHTML('afterend','<p class="pl-sg-empty">Nothing to review. The plan matches GUS for every check that ran.</p>');}
      SG.n=r.findings.length;sgBadge();sgRows();SG.sel.delete(k);
      if(SG.hiddenOpen||(SG.type&&!r.findings.some(x=>x.rule===SG.type))||!r.findings.length)sgPaint(el,r);   // the shown type ran out: back to All
      else{const fl=el.querySelector('.pl-sg-flt');if(fl)fl.outerHTML=sgFilters(r.findings);sgBulkSync(el);}}};
  const pool=async(xs,n,fn)=>{let i=0;await Promise.all(Array.from({length:Math.min(n,xs.length)},async()=>{while(i<xs.length)await fn(xs[i++]);}));};
  const relOf=f=>(f.evidence&&f.evidence.gus&&f.evidence.gus.plannedRelease)||'the planned release';
  // Remove BTL epics from their GUS planned release: one save and one GUS push for the whole list, then each card shows its own result.
  const untagMany=async list=>{const ok=[];
    for(const f of list){const e=findE(f.epic.id);if(!e||e.line!=='BTL'||!e.gusId){card(f.key,'err','The epic is not BTL any more. Refresh.');continue;}ok.push([f,e]);}
    if(!ok.length)return;if(!P.gsnap)snapGus();
    for(const [f,e] of ok){const sn=gusSnap(e);P.gsnap.set(e.gusId,JSON.stringify({...sn,releaseId:'gus'}));card(f.key,'busy',`Removing it from ${relOf(f)} in GUS…`);}   // GUS still has a release: only the release differs, so only it is sent
    try{cadMark(ok.map(([,e])=>'e:'+e.id));queueSave(0);await flush(true);const held=!!(P.run&&P.run.mine&&P.run.state==='running');await gsPush();if(held){ok.forEach(([f])=>card(f.key,'err','A Save to GUS run is in progress. This change is sent when it ends; select Refresh then to confirm.'));return;}}
    catch(x){ok.forEach(([f])=>card(f.key,'err','Could not send it to GUS: '+String(x&&x.message||x)+'. Try again.'));return;}
    const F=P.gsFail||new Map(),pend=cadPending();
    await pool(ok,8,async([f,e])=>{const fail=F.has(e.gusId);if(fail||pend.has(e.id)){card(f.key,'err',fail?'GUS did not accept the change for this epic. See the sync messages, then try again.':'It is not in GUS yet: it is still waiting to be sent. Try again in a moment.');return;}
      await finish(f.key,'approved: removed from the GUS planned release',`Done: removed from ${relOf(f)} in GUS.`);});};
  // Save the dashboard's planned effort (days) to the GUS epic's Planned Story Points (r115.29): only that field is sent, through the same epic sync as an edit.
  const effortMany=async list=>{const ok=[];
    for(const f of list){const e=findE(f.epic.id);if(!sgEff(f,e)){card(f.key,'err','The epic is not a linked ABL epic of this team any more. Refresh.');continue;}ok.push([f,e]);}
    if(!ok.length)return;if(!P.gsnap)snapGus();
    for(const [f,e] of ok){const sn=gusSnap(e);let base=null;try{base=JSON.parse(P.gsnap.get(e.gusId)||'null');}catch(_){}P.gsnap.set(e.gusId,JSON.stringify({...(base||sn),effort:'gus'}));card(f.key,'busy',`Saving ${fmt(sn.effort)} days to GUS…`);}   // only the effort baseline changes: an edit to another field not sent yet stays pending and goes with it (review r115.29)
    try{cadMark(ok.map(([,e])=>'e:'+e.id));queueSave(0);await flush(true);const held=!!(P.run&&P.run.mine&&P.run.state==='running');await gsPush();if(held){ok.forEach(([f])=>card(f.key,'err','A Save to GUS run is in progress. This change is sent when it ends; select Refresh then to confirm.'));return;}}
    catch(x){ok.forEach(([f])=>card(f.key,'err','Could not send it to GUS: '+String(x&&x.message||x)+'. Try again.'));return;}
    const F=P.gsFail||new Map(),pend=cadPending();
    await pool(ok,8,async([f,e])=>{const fail=F.has(e.gusId);if(fail||pend.has(e.id)){card(f.key,'err',fail?'GUS did not accept the change for this epic. See the sync messages, then try again.':'It is not in GUS yet: it is still waiting to be sent. Try again in a moment.');return;}
      await finish(f.key,'approved: planned effort saved to GUS',`Done: GUS planned effort is now ${fmt(gusSnap(e).effort)}.`);});};
  // Set owners to the GUS Development Lead: one plan save for the whole list.
  const ownerMany=async list=>{const ok=[];
    for(const f of list){const e=findE(f.epic.id);if(!e){card(f.key,'err','The epic is no longer in the plan. Refresh.');continue;}if((e.owners||[]).length){card(f.key,'err','The epic has an owner now. Refresh.');continue;}
      const m=P.members.find(u=>String(u.id).slice(0,15)===String(f.proposal.ownerId).slice(0,15)),id=m?m.id:f.proposal.ownerId,nm=m?m.name:f.proposal.value;e.owners=[id];e.ownerNames=[nm];ok.push([f,nm]);}
    if(!ok.length)return;drawSummary();drawKeep();ok.forEach(([f])=>card(f.key,'busy','Setting the owner…'));queueSave(0);await flush(true);
    if(/^(error|conflict|dirty)$/.test(String(P.state||''))){ok.forEach(([f])=>card(f.key,'err','The plan did not save, so the owner is not set yet. Try again.'));return;}
    await pool(ok,8,([f,nm])=>finish(f.key,'approved: owner set to the GUS Development Lead','Done: owner set to '+nm+'.'));};
  // Save a monthly draft as the Release Review draft. In a bulk run an existing draft is never replaced without asking: that card says so instead.
  const draftOne=async(f,ask)=>{const k=f.key,ta=el.querySelector(`[data-sg-text="${CSS.escape(k)}"]`),text=ta?ta.value:f.evidence.text;if(f.evidence)f.evidence.text=text;   // a card redraw keeps the typed text
    let r=await write('suggest-approve-draft',{teamId:H.team.Id,key:k,text});
    if(r&&r.conflict){if(!ask){card(k,'err',`A ${r.month} draft already exists for this epic. Approve this one on its own to choose which to keep.`);return;}
      const ok=await H.confirm({title:'A draft already exists',message:`There is already a saved ${r.month} draft for this epic:\n\n${String(r.existing).slice(0,600)}\n\nReplace it with this one?`,ok:'Replace',cancel:'Keep existing',danger:true});if(!ok)return;r=await write('suggest-approve-draft',{teamId:H.team.Id,key:k,text,replace:true});}
    if(f.evidence)f.evidence.text=text;card(k,'ok','Done: saved as the Release Review draft. Open it in Release Review and select Save update to send it to GUS.');await wait(2600);SG.st.delete(k);await drop(k,{kind:'resolved',note:'approved: saved as the Release Review draft'});};
  el.addEventListener('change',ev=>{const p=ev.target.closest('[data-sg-pick]');if(p){if(p.checked)SG.sel.add(p.dataset.sgPick);else SG.sel.delete(p.dataset.sgPick);sgBulkSync(el);return;}
    const a=ev.target.closest('[data-sg-all]');if(a){el.querySelectorAll('.pl-sg-l:not(.pl-sg-hid) .pl-sg-pick').forEach(x=>{x.checked=a.checked;if(a.checked)SG.sel.add(x.dataset.sgPick);else SG.sel.delete(x.dataset.sgPick);});sgBulkSync(el);}});
  el.addEventListener('change',async ev=>{const inp=ev.target.closest('[data-sg-file]');if(!inp||!inp.files[0])return;try{const j=JSON.parse(await inp.files[0].text()),proposals=Array.isArray(j)?j:(j&&j.proposals);if(!Array.isArray(proposals))throw Error('The file has no "proposals" list.');const r=await write('suggest-import',{teamId:H.team.Id,proposals});window.toast?.(`${r.imported} proposal${r.imported===1?'':'s'} added to the inbox for review.`,false);await reload();}catch(e){window.toast?.('Import failed: '+(e.message||e),true);}finally{inp.value='';}});
  el.addEventListener('click',async ev=>{
    const ft=ev.target.closest('[data-sg-type]');if(ft){SG.type=ft.dataset.sgType;SG.sel.clear();sgPaint(el,SG.last,[0,0]);return;}
    const btn=ev.target.closest('[data-sg-do]');if(!btn||btn.disabled)return;const act=btn.dataset.sgDo,k=btn.dataset.sgKey,f=k&&find(k);
    if(act==='refresh'){reload();return;}
    if(act==='import'){el.querySelector('[data-sg-file]').click();return;}
    if(act==='hidden'){SG.hiddenOpen=!SG.hiddenOpen;sgPaint(el,SG.last);return;}
    if(/^bulk-/.test(act)&&SG.run)return;
    btn.disabled=true;
    try{
      if(act==='bulk-dismiss'){SG.run=true;sgBulkSync(el);const ks=[...SG.sel].filter(k=>{const x=find(k);return x&&sgFree(x);});SG.sel.clear();let n=0;
        /* one request marks the whole selection, then every card leaves together (not one by one) */
        if(ks.length){ks.forEach(k=>card(k,'busy','Dismissing…'));try{await write('suggest-dismiss',{teamId:H.team.Id,keys:ks});n=ks.length;await Promise.all(ks.map(k=>drop(k,{kind:'dismissed'})));}catch(x){ks.forEach(k=>card(k,'err','Could not dismiss: '+String(x&&x.message||x)));}}
        const bad=ks.length-n;window.toast?.(bad?`${n} dismissed; ${bad} could not be dismissed (see the card${bad===1?'':'s'}).`:`${n} dismissed. Each one comes back if its evidence changes; Restore is under Dismissed and done.`,!!bad);return;}
      if(act==='bulk-approve'){const fs=[...SG.sel].map(find).filter(x=>x&&sgFree(x)&&SG_BULK[sgPrimary(x)]);if(!fs.length)return;
        const by=a=>fs.filter(x=>sgPrimary(x)===a),ef=by('effort'),u=by('untag'),o=by('owner'),d=by('draft'),pl=(n,w)=>n+' '+w+(n===1?'':'s'),rest=SG.sel.size-fs.length;
        const msg=[ef.length&&`Save the dashboard planned effort of ${pl(ef.length,'epic')} to GUS (Planned Story Points only). This writes to GUS.`,u.length&&`Remove ${pl(u.length,'BTL epic')} from the GUS planned release. This writes to GUS.`,o.length&&`Set the owner of ${pl(o.length,'epic')} to the GUS Development Lead (saved in ReleaseIQ).`,d.length&&`Save ${pl(d.length,'monthly draft')} as Release Review drafts. Nothing is sent to GUS; a draft that would replace a saved one is skipped.`,rest>0&&`${pl(rest,'other selected suggestion')} ha${rest===1?'s':'ve'} no approve action here and stay${rest===1?'s':''} selected.`].filter(Boolean).join('\n\n');
        if(!await H.confirm({title:`Approve ${pl(fs.length,'suggestion')}?`,message:msg,ok:'Approve',cancel:'Cancel'}))return;
        // Keep typed draft text, then mark every confirmed card queued at once so nobody can start it twice.
        for(const x of d){const ta=el.querySelector(`[data-sg-text="${CSS.escape(x.key)}"]`);if(ta&&x.evidence)x.evidence.text=ta.value;}
        SG.run=true;fs.forEach(x=>{SG.sel.delete(x.key);card(x.key,'busy','Queued…');});sgBulkSync(el);
        await effortMany(ef);await untagMany(u);await ownerMany(o);await pool(d,2,async x=>{try{await draftOne(x,false);}catch(e){card(x.key,'err','Could not save the draft: '+String(e&&e.message||e));}});return;}
      if(act==='undo'){await write('suggest-dismiss',{teamId:H.team.Id,key:k,undo:true});const li=btn.closest('.pl-sg-it');if(li){li.classList.add('pl-sg-out');await wait(260);}await reload(true);return;}
      if(!f)throw Error('This suggestion is no longer listed. Refresh.');
      if(act==='dismiss'){await write('suggest-dismiss',{teamId:H.team.Id,key:k});await drop(k,{kind:'dismissed'});window.toast?.('Dismissed. It comes back if the evidence changes.',false);return;}
      if(act==='goto'){gotoRow(f.epic.id,f.workstream&&f.workstream.id,f.rule);return;}
      if(act==='pull'){closeModal();document.getElementById('pl-refresh-gus')?.click();return;}
      if(act==='push'){closeModal();cadPush(true);window.toast?.('Resending waiting edits to GUS.',false);return;}
      if(act==='effort'){await effortMany([f]);return;}
      if(act==='effortpull'){closeModal();document.getElementById('pl-refresh-gus')?.click();window.toast?.('Review the GUS differences and choose, per row, whether the dashboard takes the GUS value or the dashboard value goes to GUS.',false);return;}
      if(act==='untag'){await untagMany([f]);return;}
      if(act==='owner'){await ownerMany([f]);return;}
      if(act==='draft'){await draftOne(f,true);return;}
    }catch(e){window.toast?.(String(e.message||e),true);}
    finally{btn.disabled=false;if(/^bulk-/.test(act)){SG.run=false;for(const [k,v] of [...SG.st])if(v.s==='busy'&&v.t==='Queued…')card(k,'err','Not run: the bulk action stopped early. Try again.');sgBulkSync(el);}}
  });
  if(!(SG.team===H.team.Id&&SG.last&&Date.now()-SG.at<60000))reload();
}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('#pl-inbox');if(b&&P.plan)openInbox(b);});
document.addEventListener('mouseover',e=>{const i=e.target.closest&&e.target.closest('.pl-pmenu input');if(i)i.title=i.value;});
// Deleting in GUS needs a written reason (10+ characters); the server rejects a delete without one and records it in the audit log.
const WHY_MIN=10;
const whyHtml=()=>`<label class="pl-why"><span>Justification <small>(required, kept in the audit log)</small></span><textarea data-why rows="2" maxlength="500" placeholder="Why is this being deleted in GUS?" aria-label="Justification for deleting in GUS"></textarea></label>`;
const whyVal=el=>{const w=el.querySelector('[data-why]');return w?w.value.replace(/\s+/g,' ').trim():'';};
// Deleting an epic in GUS: GUS Apps stops any request after 25 s, so each workstream story is its own request, then the epic. A workstream that is
// gone from GUS leaves the dashboard at once, so pressing the button again after a timeout carries on where it stopped.
async function gusDelEpic(e,why,step){
  const cur=()=>findE(e.id)||e,ws=cur().workstreams.filter(x=>x.gusId);let i=0;
  for(const w of ws){i++;step&&step(`Deleting workstream ${i} of ${ws.length} in GUS…`);
    await call('plan-delete-workstream',{teamId:H.team.Id,workstream:{gusId:w.gusId,name:w.name||''},justification:why});
    const c=cur();c.workstreams=c.workstreams.filter(x=>x.id!==w.id);queueSave();}
  step&&step('Deleting the epic in GUS…');
  try{return await call('plan-delete-epic',{teamId:H.team.Id,epic:{gusId:e.gusId,name:e.name||'',workstreamIds:[]},justification:why});}
  catch(x){if(i){const m=String(x&&x.message||x);throw new Error(m+` (${i} workstream${i>1?'s were':' was'} already deleted in GUS and removed here.)`);}throw x;}
}
const delErr=x=>{const m=String(x&&x.message||x);return /HTTP 50[234]|timed out|took too long|slow to answer/i.test(m)?'GUS took too long to answer. Anything already deleted stays deleted; press the button again to carry on from where it stopped.':m;};
// Removing an epic or workstream that already exists in GUS: the user chooses between taking it off the dashboard only (GUS keeps it) and deleting it in GUS as well.
function delItemDlg(kind,e,w,opener){
  const pl=P.plan,isWs=kind==='ws',label=isWs?(w.name||'(unnamed workstream)'):(e.name||'(unnamed epic)'),canGus=isWs?!!w.gusId:!e.foreign;
  const el=openModal(isWs?'Remove workstream':'Remove epic',`<p><b>${esc(label)}</b></p>
    <p class="note">${isWs?'This workstream is also a story in GUS.':'This epic is also in GUS'+(e.workstreams.length?`, with ${e.workstreams.length} workstream${e.workstreams.length===1?'':'s'}`:'')+'.'} Where should it be removed?</p>
    <label class="pl-del-row"><input type="radio" name="dsc" value="dash" checked><span><b>Remove from the dashboard only</b> — it stays in GUS.</span></label>
    ${canGus?`<label class="pl-del-row"><input type="radio" name="dsc" value="gus"><span><b>Delete in GUS as well</b> — removes it from GUS and the dashboard.</span></label>
    <div data-ack hidden><label class="pl-del-row pl-del-ack"><input type="checkbox" data-ackc><span>I understand this permanently deletes ${isWs?'the story':'the epic'} in GUS and cannot be undone. GUS only allows it when no other work items are under it${isWs?'':' (its own workstream stories are deleted with it)'}. ${isWs?'':'If GUS does not allow the delete, the epic is untagged from its planned release and marked Never instead.'}</span></label>${whyHtml()}</div>`:`<p class="note">This epic belongs to another team, so it can only be removed from the dashboard.</p>`}
    <p class="pl-del-err" role="alert" hidden></p>
    <div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" data-idel>Remove from dashboard</button></div>`,opener);
  const radios=[...el.querySelectorAll('[name=dsc]')],ack=el.querySelector('[data-ackc]'),go=el.querySelector('[data-idel]'),err=el.querySelector('.pl-del-err');
  const gus=()=>{const r=radios.find(x=>x.checked);return !!r&&r.value==='gus';};
  const sync=()=>{const g=gus();const a=el.querySelector('[data-ack]');if(a)a.hidden=!g;go.textContent=g?'Delete in GUS and dashboard':'Remove from dashboard';go.disabled=g&&!(ack&&ack.checked&&whyVal(el).length>=WHY_MIN);go.classList.toggle('pl-danger',g);};
  radios.forEach(r=>r.addEventListener('change',()=>{if(ack)ack.checked=false;sync();}));ack&&ack.addEventListener('change',sync);el.querySelector('[data-why]')&&el.querySelector('[data-why]').addEventListener('input',sync);sync();
  go.onclick=async()=>{err.hidden=true;go.disabled=true;const g=gus();let msg=`Removed “${label}” from the dashboard.`;
    try{
      if(g){
        let r={};
        if(isWs)r=await call('plan-delete-workstream',{teamId:H.team.Id,workstream:{gusId:w.gusId,name:w.name||''},justification:whyVal(el)});
        else r=await gusDelEpic(e,whyVal(el),t=>{go.textContent=t;});
        msg=r&&r.closed?`GUS does not let you delete “${label}”, so ${isWs?`it was set to status Never${r.untagged?' and untagged from the epic':''} in GUS`:`it was untagged from its planned release${r.status?` and marked ${r.status}`:''} in GUS`} and removed from the dashboard. GUS said: ${r.reason||'not permitted'}. Delete it in GUS yourself if your profile allows it.`:`Deleted “${label}” in GUS and removed it from the dashboard.`;
      }
      const pl=P.plan,ce=findE(e.id)||e; // the plan may have been refreshed from a teammate's save while GUS was working
      if(isWs)ce.workstreams=ce.workstreams.filter(x=>x.id!==w.id);else{pl.epics=pl.epics.filter(x=>x.id!==e.id);if(e.gusId&&g)pl.deleted=[...(pl.deleted||[]).filter(d=>String(d.gusId).slice(0,15)!==String(e.gusId).slice(0,15)),{gusId:e.gusId}];}
      closeModal();draw();queueSave();window.toast?.(msg,false);
    }catch(x){err.textContent=delErr(x)+' It was kept on the dashboard.';err.hidden=false;draw();sync();}};
}
// Projects with epics: warn first and require an explicit "I have re-validated" tick before anything is removed from the dashboard.
function revalHtml(eps){const n=eps.length;if(!n)return '';return `<div class="pl-del-warn" role="alert"><b>Re-validate before you remove.</b> ${n===1?'This has 1 epic':`These have ${n} epics`} on this dashboard that will be removed too:<ul>${eps.slice(0,6).map(e=>`<li>${esc(e.name||'Untitled epic')}</li>`).join('')}${n>6?`<li>and ${n-6} more</li>`:''}</ul>Check ${n===1?'its':'their'} release, status and work items first, then confirm below.</div>
    <label class="pl-del-row"><input type="checkbox" data-revc><span>I have re-validated ${n===1?'this epic':`these ${n} epics`} and want ${n===1?'it':'them'} removed from this dashboard.</span></label>`;}
// Delete several epics at once: off this dashboard only, or in GUS as well (acknowledgement + justification, audited per epic).
function delEpicsDlg(ids,opener){
  const pl=P.plan,eps=ids.map(findE).filter(Boolean);if(!eps.length)return;
  const gusEps=eps.filter(e=>e.gusId&&!e.foreign),nWs=gusEps.reduce((n,e)=>n+e.workstreams.filter(x=>x.gusId).length,0);
  const el=openModal('Delete selected epics',`<p>Remove <b>${eps.length}</b> epic${eps.length===1?'':'s'} from <b>${esc(H.team.Name||'this team')}</b>'s dashboard?</p>
    <ul class="pl-del-list">${eps.slice(0,8).map(e=>`<li>${esc(e.name||'(unnamed epic)')}${e.gusId?'':' <em class="pl-draft">Draft</em>'}</li>`).join('')}${eps.length>8?`<li>and ${eps.length-8} more</li>`:''}</ul>
    <label class="pl-del-row"><input type="radio" name="dsc" value="dash" checked><span><b>Remove from the dashboard only</b> — anything already in GUS stays in GUS.</span></label>
    ${gusEps.length?`<label class="pl-del-row"><input type="radio" name="dsc" value="gus"><span><b>Delete in GUS as well</b> — ${gusEps.length} epic${gusEps.length===1?'':'s'} in GUS${nWs?` and ${nWs} workstream stor${nWs===1?'y':'ies'}`:''}.${gusEps.length<eps.length?' Drafts and other teams\' epics are only removed from the dashboard.':''}</span></label>
    <div data-ack hidden><label class="pl-del-row pl-del-ack"><input type="checkbox" data-ackc><span>I understand this permanently deletes the epics in GUS and cannot be undone. GUS only allows it when no other work items are under an epic; any it refuses stay on the dashboard.</span></label>${whyHtml()}</div>`:'<p class="note">None of these epics can be deleted in GUS (drafts or other teams\' epics), so they are only removed from the dashboard.</p>'}
    <p class="pl-del-err" role="alert" hidden></p>
    <div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" data-edel>Remove from dashboard</button></div>`,opener);
  const radios=[...el.querySelectorAll('[name=dsc]')],ack=el.querySelector('[data-ackc]'),go=el.querySelector('[data-edel]'),err=el.querySelector('.pl-del-err');
  const gus=()=>{const r=radios.find(x=>x.checked);return !!r&&r.value==='gus';};
  const sync=()=>{const g=gus(),a=el.querySelector('[data-ack]');if(a)a.hidden=!g;go.textContent=g?`Delete ${eps.length} in GUS and dashboard`:`Remove ${eps.length} from dashboard`;go.disabled=g&&!(ack&&ack.checked&&whyVal(el).length>=WHY_MIN);go.classList.toggle('pl-danger',g);};
  radios.forEach(r=>r.addEventListener('change',()=>{if(ack)ack.checked=false;sync();}));ack&&ack.addEventListener('change',sync);el.querySelector('[data-why]')&&el.querySelector('[data-why]').addEventListener('input',sync);sync();
  go.onclick=async()=>{err.hidden=true;go.disabled=true;const g=gus(),why=whyVal(el),done=new Set(),failed=[];let retired=0;
    for(const e of eps){
      if(g&&e.gusId&&!e.foreign){
        try{const r=await gusDelEpic(e,why,t=>{go.textContent=`${e.name||'Epic'}: ${t}`;});if(r&&r.closed)retired++;}
        catch(x){failed.push(`${e.name||'(unnamed epic)'}: ${delErr(x)}`);continue;}
      }
      done.add(e.id);
    }
    if(done.size){pl.epics=pl.epics.filter(e=>!done.has(e.id));P.esel=new Set([...(P.esel||[])].filter(id=>!done.has(id)));draw();queueSave();}
    const what=g?'Deleted':'Removed',where=g?' (in GUS where it exists) and from the dashboard':' from the dashboard';
    if(failed.length){err.innerHTML=`${esc(what)} ${done.size} of ${eps.length}. Kept on the dashboard:<br>${failed.map(esc).join('<br>')}`;err.hidden=false;go.disabled=true;go.textContent='Done';window.toast?.(`${failed.length} epic${failed.length===1?'':'s'} could not be deleted and ${failed.length===1?'was':'were'} kept.`,true);return;}
    closeModal();window.toast?.(`${what} ${done.size} epic${done.size===1?'':'s'}${where}.${retired?` GUS would not delete ${retired}, so ${retired===1?'it was':'they were'} untagged from the planned release and marked Never/Canceled instead.`:''}`,false);};
}
// Delete several projects at once from this team's dashboard (with their epics). GUS and other teams are untouched.
function delProjectsDlg(ids,opener,title){
  const pl=P.plan,set=new Set(ids.filter(id=>findP(id)));if(!set.size)return;
  const nE=pl.epics.filter(e=>set.has(e.projectId)).length;
  const el=openModal(title||'Delete selected projects',`<p>Delete <b>${set.size}</b> project${set.size===1?'':'s'}${nE?` and their <b>${nE}</b> epic${nE===1?'':'s'}`:''} from <b>${esc(H.team.Name||'this team')}</b>'s dashboard?</p>
    <p class="note">Only this team's dashboard is affected: other teams keep shared projects and nothing is deleted in GUS.</p>
    ${revalHtml(pl.epics.filter(e=>set.has(e.projectId)))}
    <div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary pl-danger" data-rmgo>Delete ${set.size}</button></div>`,opener);
  const rmgo=el.querySelector('[data-rmgo]'),rv=el.querySelector('[data-revc]');if(rv){rmgo.disabled=true;rv.addEventListener('change',()=>{rmgo.disabled=!rv.checked;});}
  el.querySelector('[data-rmgo]').onclick=()=>{if(rv&&!rv.checked)return;pl.projects=pl.projects.filter(p=>!set.has(p.id));pl.epics=pl.epics.filter(e=>!set.has(e.projectId));pl.hiddenProjects=[...new Set([...(pl.hiddenProjects||[]),...set])];P.sel=new Set();closeModal();draw();queueSave();window.toast?.(`Deleted ${set.size} project${set.size===1?'':'s'} from this dashboard.`);};
}
// "Remove shared HRP projects": removes every project (and its epics) from this team's dashboard.
function rmHrpDlg(opener){
  const all=P.plan.projects.map(p=>p.id);
  if(!all.length){window.toast?.('There are no projects on this dashboard.');return;}
  delProjectsDlg(all,opener,'Remove all projects');
}
// Remove a project from the dashboard. By default GUS is untouched; the admin can also delete the project in GUS (explicit acknowledgement).
function delProjectDlg(pid,opener){
  const pl=P.plan,p=findP(pid);if(!p)return;
  const n=pl.epics.filter(e=>e.projectId===pid).length,inGus=!!p.gusId;
  const el=openModal('Delete project',`<p><b>${esc(projLabel(p))}</b></p>
    <p class="note">This removes the project${n?` and its ${n} epic${n===1?'':'s'}`:''} from this dashboard. Anything already in GUS stays in GUS.</p>
    ${revalHtml(pl.epics.filter(e=>e.projectId===pid))}
    ${inGus?`<label class="pl-del-row"><input type="checkbox" data-gus><span>Also delete this project from GUS</span></label>
    <div data-ack hidden><label class="pl-del-row pl-del-ack"><input type="checkbox" data-ackc><span>I understand this permanently deletes the project and its epics shown above in GUS and cannot be undone. GUS only allows it when no other epics or work items are left under them.</span></label>${whyHtml()}</div>`:''}
    <p class="pl-del-err" role="alert" hidden></p>
    <div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" data-pdel>Remove from dashboard</button></div>`,opener);
  const gus=el.querySelector('[data-gus]'),ack=el.querySelector('[data-ackc]'),rev=el.querySelector('[data-revc]'),go=el.querySelector("[data-pdel]"),err=el.querySelector('.pl-del-err');
  const sync=()=>{const g=!!(gus&&gus.checked);el.querySelector('[data-ack]')&&(el.querySelector('[data-ack]').hidden=!g);go.textContent=g?'Delete from dashboard and GUS':'Remove from dashboard';go.disabled=(g&&!(ack&&ack.checked&&whyVal(el).length>=WHY_MIN))||(!!rev&&!rev.checked);go.classList.toggle('pl-danger',g);};
  gus&&gus.addEventListener('change',()=>{if(ack)ack.checked=false;sync();});ack&&ack.addEventListener('change',sync);el.querySelector('[data-why]')&&el.querySelector('[data-why]').addEventListener('input',sync);rev&&rev.addEventListener('change',sync);sync();
  go.onclick=async()=>{if(rev&&!rev.checked)return;err.hidden=true;go.disabled=true;let warn=false,msg=`Removed “${projLabel(p)}” from the dashboard.`;
    try{
      if(gus&&gus.checked){const why=whyVal(el),done=new Set();
        // GUS refuses to delete a project that still has epics, so this dashboard's epics in it (already re-validated above) are deleted in GUS first.
        for(const e of pl.epics.filter(x=>x.projectId===pid&&x.gusId&&!x.foreign)){
          try{const r=await gusDelEpic(e,why,t=>{go.textContent=`${e.name||'Epic'}: ${t}`;});if(r&&r.closed)throw new Error('GUS would not delete it, so it was untagged from the release and marked '+(r.status||'closed')+' instead; it still blocks deleting the project');done.add(e.id);}
          catch(x){if(done.size){pl.epics=pl.epics.filter(y=>!done.has(y.id));draw();queueSave();}throw new Error(`Epic “${e.name||'(unnamed)'}” could not be deleted in GUS: ${delErr(x)}`);}}
        if(done.size){pl.epics=pl.epics.filter(y=>!done.has(y.id));queueSave();}
        await call('plan-delete-project',{teamId:H.team.Id,project:{gusId:p.gusId,name:projLabel(p)},justification:why});msg=`Deleted “${projLabel(p)}” from GUS and the dashboard.`;}
      pl.projects=pl.projects.filter(x=>x.id!==pid);pl.epics=pl.epics.filter(e=>e.projectId!==pid);pl.hiddenProjects=[...new Set([...(pl.hiddenProjects||[]),pid])]; // hidden for this team only; other teams keep the shared project
      closeModal();draw();queueSave();window.toast?.(msg,warn);
    }catch(e){err.textContent=String(e&&e.message||e)+(gus&&gus.checked?' The project was kept on the dashboard.':'');err.hidden=false;sync();}};
}
/** Prev/Next bar for the full screen epic and outcome views. Order: each outcome (overview first), then its epics, then the next outcome. */
function oseqNav(cur,opener){
  const seq=P.oseq||[],i=seq.findIndex(x=>(x.e?'e:'+x.e:'o:'+x.o)===cur),mb=document.getElementById('pl-mb');if(i<0||!mb||seq.length<2)return;
  const key=x=>x?(x.e?'e:'+x.e:'o:'+x.o):'',lab=x=>x?(x.e?(findE(x.e)||{}).name||'(unnamed epic)':'Outcome: '+x.o):'',it=seq[i],grp=seq.find(x=>!x.e&&x.o===it.o),pos=it.e?grp.ids.indexOf(it.e)+1:0;
  const prev=seq[i-1],next=seq[i+1],bar=document.createElement('div');bar.className='pl-onav';bar.setAttribute('role','navigation');bar.setAttribute('aria-label','Previous and next epic');
  bar.innerHTML=`<button type="button" class="button small" data-onav="${esc(key(prev))}" ${prev?'':'disabled'} title="${esc(lab(prev))}">‹ Prev</button><span class="pl-onav-c"><b title="${esc(it.o)}">${esc(it.o)}</b><small>${it.e?`Epic ${pos} of ${grp.ids.length}`:`Outcome · ${grp.ids.length} epic${grp.ids.length===1?'':'s'}`}</small></span><button type="button" class="button small" data-onav="${esc(key(next))}" ${next?'':'disabled'} title="${esc(lab(next))}">${next&&!next.e?'Next outcome ›':'Next ›'}</button>`;
  mb.parentNode.insertBefore(bar,mb);
  const go=k=>{if(k)openRps(k,opener);};bar.addEventListener('click',ev=>{const b=ev.target.closest('[data-onav]');if(b&&!b.disabled)go(b.dataset.onav);});
  const ov=bar.closest('.nd-overlay');if(ov)ov.addEventListener('keydown',ev=>{if(ev.target.closest&&ev.target.closest('input,textarea,select,[contenteditable]'))return;if(ev.key==='ArrowRight'&&next){ev.preventDefault();go(key(next));}else if(ev.key==='ArrowLeft'&&prev){ev.preventDefault();go(key(prev));}});
  const f=bar.querySelector('[data-onav]:not([disabled])');if(f&&ov&&!ov.contains(document.activeElement))f.focus({preventScroll:true});
}
/** Outcome overview: the outcome, its measures and totals, and its epics in order (click one to open it). */
function openOutcome(o,opener){
  const g=(P.oseq||[]).find(x=>!x.e&&x.o===o);if(!g)return;const es=g.ids.map(findE).filter(Boolean),prj=new Map(P.plan.projects.map(p=>[p.id,p]));
  const pts=r2(es.reduce((n,e)=>n+epicDays(e),0)),abl=es.filter(e=>e.line==='ABL').length,meas=[...new Set(es.map(e=>(prj.get(e.projectId)||{}).name).filter(Boolean))];
  openModal('Outcome: '+o,`<div class="pl-oview-h"><small>Outcome</small><b>${esc(o)}</b></div><div class="pl-mo-chips"><span class="pl-mo-c">${es.length} epic${es.length===1?'':'s'}</span><span class="pl-mo-c a">${abl} ATL</span>${es.length-abl?`<span class="pl-mo-c b">${es.length-abl} BTL</span>`:''}<span class="pl-mo-c">${fmt(pts)} pts</span>${meas.map(m=>`<span class="pl-mo-c">${esc(m)}</span>`).join('')}</div>
    <div class="pl-mo-scroll"><table class="pl-rps-t pl-rps-m pl-oview"><thead><tr><th>Epic</th><th>Priority</th><th>Owner(s)</th><th>ATL/BTL</th><th class="num">Workstreams</th><th class="num">Pts</th></tr></thead><tbody>${es.map(e=>`<tr data-rps="e:${esc(e.id)}" tabindex="0" title="Open this epic"><td><b>${esc(e.name||'(unnamed epic)')}</b>${flat0(e.smartGoal)?`<small class="pl-oview-g">${esc(flat0(e.smartGoal))}</small>`:''}</td><td><span class="pl-mo-c p">P${esc(e.priority==null?0:e.priority)}</span></td><td>${esc((e.ownerNames&&e.ownerNames.length?e.ownerNames:(e.owners||[]).map(memName)).filter(Boolean).join(', ')||'—')}</td><td><span class="pl-ls-l ${e.line==='ABL'?'a':'b'}">${e.line==='ABL'?'ATL':'BTL'}</span></td><td class="num">${e.workstreams.length}</td><td class="num">${fmt(epicDays(e))}</td></tr>`).join('')}</tbody></table></div>`,opener,true);
  const mb=document.getElementById('pl-mb');if(mb){mb.addEventListener('click',ev=>{const r=ev.target.closest('tr[data-rps]');if(r){ev.stopPropagation();openRps(r.dataset.rps,opener);}});mb.addEventListener('keydown',ev=>{const r=ev.target.closest&&ev.target.closest('tr[data-rps]');if(r&&ev.key==='Enter'){ev.stopPropagation();openRps(r.dataset.rps,opener);}});}
  oseqNav('o:'+o,opener);
}
function openModal(title,body,opener,wide){
  closeModal();const el=document.createElement('div');el.className='nd-overlay';
  el.innerHTML=`<div class="nd-modal pl-modal${wide?' pl-modal-wide':''}" role="dialog" aria-modal="true" aria-labelledby="pl-mt"><div class="nd-head"><h2 id="pl-mt">${esc(title)}</h2><button type="button" class="nd-x" data-close aria-label="Close">×</button></div><div id="pl-mb">${body}</div></div>`;
  H.popHost().appendChild(el);
  // Typing in a form field marks the dialog dirty; leaving it by backdrop click, Esc, × or Cancel then asks first. Save/Create buttons call closeModal() directly.
  let dirty=false;el.addEventListener('input',e=>{const t=e.target;if(t&&!/^(checkbox|radio|file)$/.test(t.type||''))dirty=true;});
  let asking=false;const leave=async()=>{if(asking)return;if(dirty){asking=true;const ok=await H.confirm({title:'Unsaved changes',message:'You have unsaved changes. Leave without saving?',ok:'Leave',cancel:'Stay',danger:true});asking=false;if(!ok)return;}closeModal();};
  modal={el,opener,key:e=>{if(e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();if(!document.querySelector('.hub-confirm-ov'))leave();}}};document.addEventListener('keydown',modal.key,true);
  el.addEventListener('click',e=>{if(e.target===el||e.target.closest('[data-close]'))leave();});
  (el.querySelector('input,button.primary')||el.querySelector('[data-close]')).focus();return el;
}
// TD & CARR import: same dialog pattern as Add epic. Items come from the team's open list, pasted W-/TD- ids or a GUS report; the
// chosen ones are created as workstream stories under an epic, so they are planned in that epic's release.
async function openBacklog(opener){
  const pl=P.plan;if(!pl)return;
  const epics=pl.epics.filter(e=>e.gusId&&!e.foreign),tags=(P.refs&&P.refs.tags)||[],id=H.team.Id,tagKey='ri-ws-tag-'+id;
  if(!epics.length){window.toast?.('Add at least one epic that exists in GUS first; items are pulled into an epic.',true);return;}
  const MAXSEL=25,S={md:'team',lists:{team:null,ids:null,report:null},sel:new Map(),q:'',kind:'',note:{},tags:[]};
  const cur=()=>S.lists[S.md]||[];
  // Already on this dashboard: the item's GUS epic, or the epic holding a workstream for it, is one of the plan's epics (or a plan workstream already carries its number).
  const k15=v=>String(v||'').slice(0,15),dashIds=new Set(pl.epics.map(e=>k15(e.gusId)).filter(Boolean)),dashNames=new Set(pl.epics.map(e=>e.name));
  const planWs=new Map();pl.epics.forEach(e=>(e.workstreams||[]).forEach(w=>{const m=String((w.storyNo||'')+' '+(w.name||'')).match(/\b(W-\d{5,}|TD-\d{3,})\b/i);if(m)planWs.set(m[1].toUpperCase(),e.name||'an epic');}));
  const dashOf=x=>(x.epicId&&dashIds.has(k15(x.epicId))?x.epic:'')||(x.workstream&&dashNames.has(x.workstream)?x.workstream:'')||planWs.get(String(x.key).toUpperCase())||'';
  const blocked=x=>!!(x.workstream||dashOf(x));
  const alreadyTxt=x=>{const d=dashOf(x);return d?'On dashboard: '+d:x.workstream?'Workstream in '+x.workstream:x.epic?'In epic '+x.epic+' (not on dashboard)':'';};
  const seen=new Map(),epicOpts=epics.map(e=>{let l=`${e.name||'Untitled epic'}${e.releaseName?' — '+e.releaseName:''}`;const n=(seen.get(l)||0)+1;seen.set(l,n);if(n>1)l+=` (${e.gusId.slice(-5)})`;return {label:l,gusId:e.gusId};}),pickEpic=v=>(epicOpts.find(o=>o.label===String(v).trim())||{}).gusId||'';
  const body=crSection('Items to import',`<div class="pl-cr-seg" role="tablist" aria-label="Item source"><button type="button" role="tab" data-mode="team">Team’s open items</button><button type="button" role="tab" data-mode="ids">W-ID / TD list</button><button type="button" role="tab" data-mode="report">GUS report</button></div>`+
      crField('Find in the list','<span data-lcnt></span>','<input class="hub-inline" type="search" data-noenter data-bq placeholder="Filter by id, title, owner or status" autocomplete="off" aria-label="Filter items">','s12 pl-bl-team')+
      crField('W-numbers or TD numbers','one per line or comma separated; max 200','<span class="pl-cr-find"><textarea class="hub-inline" rows="3" data-bids placeholder="W-12345678&#10;TD-0350171" aria-label="W-IDs and TD numbers"></textarea><button type="button" class="button" data-bgo="ids">Find</button></span>','s12 pl-bl-ids')+
      crField('GUS report export','in the report: Export › Details Only › .csv, then choose the file (or a .txt of the copied rows); up to 500 items','<input class="hub-inline" type="file" data-noenter data-bfile accept=".csv,.txt,.tsv,text/csv,text/plain" aria-label="Exported GUS report file">','s12 pl-bl-report')+
      crField('Or a GUS report link','tried live; works only where GUS Apps can run reports','<span class="pl-cr-find"><input class="hub-inline" type="text" data-noenter data-brep placeholder="https://…/lightning/r/Report/00O…/view" autocomplete="off" aria-label="GUS report link"><button type="button" class="button" data-bgo="report">Load</button></span>','s12 pl-bl-report')+
      '<p class="pl-cr-pinfo s12" data-bmsg role="status"></p><div class="pl-bl-list s12" data-blist></div>')+
    crSection('Pull into',crField('Epic','type to filter, then pick one; its planned release is the release the items are planned in',`<input class="hub-inline" type="text" data-noenter data-bep list="pl-bl-eps" placeholder="Search and select an epic…" autocomplete="off" aria-label="Epic to pull the items into"><datalist id="pl-bl-eps">${epicOpts.map(o=>`<option value="${esc(o.label)}">`).join('')}</datalist>`,'s12')+
      `<details class="pl-cr-new pl-cr-more s12"><summary>Additional details</summary><div class="pl-cr-g">`+
      crField('Product tag','required by GUS; used when the item has no tag of this team',`<select class="hub-inline" data-btag><option value="">Select a tag…</option>${tags.map(t=>opt(t.id,t.name,t.id===defTag(tags,tagKey))).join('')}</select>`,'s12')+
      crField('Assignee','the person importing the items','<input class="hub-inline" type="text" value="You (the person importing)" disabled aria-label="Assignee">','s12')+`</div></details>`);
  const el=crDialog('Import TD & CARR items','Pick open CARR and TD items, or bring them in by W-ID or from a GUS report, and pull them into an epic as workstreams. Nothing is written to GUS until you confirm.',body,'Pull into epic',async(el,fail,detach)=>{
    const items=[...S.sel.values()];if(!items.length)throw new Error('Select at least one item.');
    if(!pickEpic(el.querySelector('[data-bep]').value)){el.querySelector('[data-bep]').focus();throw new Error('Choose the epic to pull the items into: start typing and pick one from the list.');}
    const epicGusId=pickEpic(el.querySelector('[data-bep]').value),tagId=el.querySelector('[data-btag]').value;
    if(!tagId){el.querySelector('[data-btag]').focus();throw new Error('Select a product tag. GUS requires one on every story.');}
    try{localStorage.setItem(tagKey,tagId);}catch(_){}
    detach();
    const r=await call('plan-backlog-assign',{teamId:id,assign:{epicGusId,tagId,items:items.map(x=>({id:x.id,kind:x.kind}))}});
    const okN=r.results.filter(x=>x.ok).length,bad=r.results.filter(x=>!x.ok);
    if(!okN)throw new Error(bad[0]?bad[0].error:'Nothing was pulled in.');
    closeModal();window.toast?.(`${okN} item${okN===1?'':'s'} pulled in as workstreams.${(epics.find(x=>x.gusId===epicGusId)||{}).imported?' Refresh the epic to see them in the plan.':''}${bad.length?' '+bad.length+' failed: '+bad[0].error:''}`,bad.length>0);
    fetchWs(false);
  });
  el.querySelector('.nd-modal').classList.add('pl-cr-bl');
  const $=s=>el.querySelector(s),msg=t=>{$('[data-bmsg]').textContent=t||'';};
  const shown=()=>{const q=S.q.toLowerCase();return cur().filter(x=>!q||(x.key+' '+x.title+' '+x.owner+' '+x.status+' '+x.tag).toLowerCase().includes(q));};
  const drawList=()=>{
    const all=cur(),list=shown(),box=$('[data-blist]');
    $('[data-lcnt]').textContent=all.length?`${list.length} of ${all.length}`:'';
    if(!all.length){box.innerHTML=S.lists[S.md]?'<p class="note">No items.</p>':'';}
    else box.innerHTML=`<table class="nofit nosort nopage pl-bl-t" data-nocf><colgroup><col class="c-ck"><col class="c-it"><col><col class="c-al"></colgroup><thead><tr><th class="pl-bl-ck"><input type="checkbox" data-noenter data-ball aria-label="Select all shown" ${list.some(x=>!blocked(x))&&list.filter(x=>!blocked(x)).every(x=>S.sel.has(x.id))?'checked':''}></th><th>Item</th><th>Subject / deliverable</th><th>Already</th></tr></thead><tbody>${list.map(x=>`<tr${blocked(x)?' class="pl-bl-off"':''}><td class="pl-bl-ck"><input type="checkbox" data-noenter data-bi="${esc(x.id)}" ${S.sel.has(x.id)?'checked':''} ${blocked(x)?'disabled':''} aria-label="Select ${esc(x.key)}"></td><td><b>${esc(x.key)}</b><small>${x.kind==='td'?'TD':'Work'}</small></td><td><div class="pl-bl-ti" title="${esc(x.title)}">${esc(x.title)}</div></td><td class="pl-bl-al${blocked(x)?' on':''}" title="${esc(alreadyTxt(x))}">${esc(alreadyTxt(x))}</td></tr>`).join('')}</tbody></table>`;
    const n=S.sel.size,ok=$('[data-ok]');const here=cur().filter(x=>S.sel.has(x.id)).length;ok.dataset.label=n?`Pull ${n} item${n===1?'':'s'} into epic`:'Pull into epic';if(n>here)$('[data-bmsg]').textContent=`${S.note[S.md]||''}${S.note[S.md]?' · ':''}${n-here} selected in other sources`;if(!ok.disabled)ok.textContent=ok.dataset.label;
    el._sync();
  };
  el._ready=()=>S.sel.size>0&&!!pickEpic($('[data-bep]').value);
  const setMode=k=>{S.md=k;S.q='';$('[data-bq]').value='';
    el.querySelectorAll('[data-mode]').forEach(b=>{const on=b.dataset.mode===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));});
    el.querySelectorAll('.pl-bl-team,.pl-bl-ids,.pl-bl-report').forEach(f=>{f.hidden=!f.classList.contains('pl-bl-'+k);});
    msg(S.note[k]||'');drawList();if(k==='team'&&!S.lists.team)loadTeam();};
  const take=(k,r,label)=>{S.lists[k]=r.items;const miss=(r.missing||[]).length;
    S.note[k]=`${label}${miss?` · not found or not yours (${miss}): ${r.missing.slice(0,8).join(', ')}${miss>8?'…':''}`:''}${r.truncated?' · only the first 500 rows were read':''}`;
    if(S.md===k)msg(S.note[k]);drawList();};
  async function loadTeam(){msg('Loading open items from GUS…');
    try{const r=await call('plan-backlog',{teamId:id});if(id!==H.team.Id||!el.isConnected)return;S.lists.team=[...r.carr,...r.td];S.tags=r.tags||[];
      S.note.team=`${r.carr.length} open CARR and ${r.td.length} TDs for ${H.team.Name}`;if(S.md==='team')msg(S.note.team);drawList();}
    catch(e){msg('Could not load the team’s items: '+e.message);}}
  el.addEventListener('click',async e=>{
    const mb=e.target.closest('[data-mode]');if(mb){setMode(mb.dataset.mode);return;}
    const g=e.target.closest('[data-bgo]');if(!g)return;const k=g.dataset.bgo;g.disabled=true;msg(k==='ids'?'Looking the items up…':'Running the report…');
    try{if(k==='ids'){const r=await call('plan-backlog-resolve',{teamId:id,text:$('[data-bids]').value});take('ids',r,`${r.items.length} found`);}
      else{const r=await call('plan-backlog-report',{teamId:id,report:$('[data-brep]').value});take('report',r,`${r.items.length} item${r.items.length===1?'':'s'} from “${r.report||'report'}”`);}}
    catch(err){msg(err.message);}finally{g.disabled=false;}
  });
  el.addEventListener('change',async e=>{
    if(e.target.matches('[data-bfile]')){const f=e.target.files&&e.target.files[0];if(!f)return;
      if(f.size>2e6){msg('That file is too large (2 MB max). Export Details Only with fewer columns.');return;}
      msg('Reading '+f.name+'…');
      try{const r=await call('plan-backlog-resolve',{teamId:id,text:await f.text()});take('report',r,`${r.items.length} found in ${f.name}`);}catch(err){msg(err.message);}return;}
    if(e.target.matches('[data-ball]')){let capped=false;shown().filter(x=>!blocked(x)).forEach(x=>{if(!e.target.checked)S.sel.delete(x.id);else if(S.sel.size<MAXSEL)S.sel.set(x.id,x);else capped=true;});drawList();if(capped)msg(`Up to ${MAXSEL} items can be pulled at a time; the rest were not selected.`);return;}
    const c=e.target.closest('[data-bi]');if(!c)return;const x=cur().find(i=>i.id===c.dataset.bi);if(!x)return;if(c.checked&&S.sel.size>=MAXSEL){c.checked=false;msg(`Up to ${MAXSEL} items can be pulled at a time.`);return;}c.checked?S.sel.set(x.id,x):S.sel.delete(x.id);drawList();});
  el.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-brep]')){e.preventDefault();$('[data-bgo=report]').click();}});
  el.addEventListener('input',e=>{if(e.target.matches('[data-bq]')){S.q=e.target.value;drawList();}});
  setMode('team');
}
/** Remove an engineer from this plan's capacity (Leaves & on-call and the Engineer bandwidth chart share it, r115.13): hides a team member (hiddenEng), drops an added one (extraEng) and clears their leave/on-call row; the GUS roster and workstream assignments are unchanged. */
function removeEng(id){const pl=P.plan;pl.extraEng=(pl.extraEng||[]).filter(g=>g.id!==id);if(!(pl.hiddenEng||[]).includes(id))pl.hiddenEng=[...(pl.hiddenEng||[]),id];delete pl.people[id];syncExtraEng();}
function openLeaves(){
  const m=P.members.filter(isEng),wd=workdays(P.plan.window.start,P.plan.window.end);
  const el=openModal('Leaves, holidays & on-call',`<p class="note">Days off for each engineer inside the planning window (${esc(P.plan.window.start)} → ${esc(P.plan.window.end)}, ${wd} working days). On-call is the effort each engineer spends on rotation (not available for planned work). Total days default to the weekdays in the window and can be edited per engineer. Available days = total − leave − holidays − on-call.</p>
  <div class="pl-leaves"><div class="pl-leaves-h"><span>Engineer</span><span><b>Total (days)</b></span><span>Leave (days)</span><span>Holidays (days)</span><span>On-call (days)</span><span><b>Available</b></span><span></span></div>${m.map(x=>{const p=P.plan.people[x.id]||{};return `<div class="pl-leaves-r" data-id="${esc(x.id)}"><span>${esc(x.name)}</span><input class="hub-inline pl-total" type="number" min="0" max="366" step="0.5" inputmode="decimal" aria-label="Total days for ${esc(x.name)}" data-k="total" title="Weekdays in the planning window; edit if this engineer joins or leaves part-way" value="${fmt(p.total!=null?p.total:wd)}"><input class="hub-inline" type="number" min="0" max="${wd}" step="0.5" inputmode="decimal" aria-label="Leave days for ${esc(x.name)}" data-k="leave" value="${p.leave?fmt(p.leave):''}"><input class="hub-inline" type="number" min="0" max="${wd}" step="0.5" inputmode="decimal" aria-label="Holiday days for ${esc(x.name)}" data-k="holiday" value="${p.holiday?fmt(p.holiday):''}"><input class="hub-inline" type="number" min="0" max="${wd}" step="0.5" inputmode="decimal" aria-label="On-call days for ${esc(x.name)}" data-k="oncall" value="${p.oncall?fmt(p.oncall):''}"><b data-av>${fmt(Math.max(0,(p.total!=null?p.total:wd)-(p.leave||0)-(p.holiday||0)-(p.oncall||0)))}</b><button type="button" class="pl-ib pl-rm" data-eng-rm="${esc(x.id)}" aria-label="Remove ${esc(x.name)} from planning" title="Remove from planning">×</button></div>`;}).join('')||'<p class="note">No team members loaded.</p>'}</div>
  <div class="pl-eng-add"><label>Add engineer <select class="hub-inline" id="pl-eng-pick" aria-label="Add an engineer from any CFS team"><option value="">Loading CFS team members…</option></select></label><button type="button" class="button" id="pl-eng-add" disabled>Add</button></div><p class="note">Pick anyone on a CFS team. Removing only hides an engineer from this plan's capacity; the GUS team roster is unchanged, and existing workstream assignments are kept.</p>
  <div class="nd-actions"><button type="button" class="button" data-close>Cancel</button><button type="button" class="button primary" id="pl-leaves-save">Save</button></div>`,document.getElementById('pl-leaves'));
  el.addEventListener('input',e=>{const r=e.target.closest('.pl-leaves-r');if(!r)return;const v=k=>Math.max(0,Number(r.querySelector(`[data-k=${k}]`).value)||0);r.querySelector('[data-av]').textContent=fmt(Math.max(0,(r.querySelector('[data-k=total]').value===''?wd:v('total'))-v('leave')-v('holiday')-v('oncall')));});
  const saveRows=()=>{
    el.querySelectorAll('.pl-leaves-r').forEach(r=>{const id=r.dataset.id,g=k=>Math.max(0,Number(r.querySelector(`[data-k=${k}]`).value)||0),leave=g('leave'),holiday=g('holiday'),oncall=g('oncall'),tv=r.querySelector('[data-k=total]').value,total=tv===''?wd:g('total'),custom=total!==wd;
      if(leave||holiday||oncall||custom){const o={name:(P.members.find(x=>x.id===id)||{}).name||'',leave,holiday,oncall};if(custom)o.total=total;P.plan.people[id]=o;}else delete P.plan.people[id];});
  };
  const reopen=()=>{saveRows();closeModal();drawSummary();queueSave();openLeaves();};
  el.addEventListener('click',e=>{const x=e.target.closest('[data-eng-rm]');if(!x)return;removeEng(x.dataset.engRm);reopen();});
  (async()=>{const pick=el.querySelector('#pl-eng-pick'),add=el.querySelector('#pl-eng-add');try{
    if(!P.allMem)P.allMem=Promise.all((H.teams||[]).map(t=>call('hub-members',{teamId:t.Id}).then(r=>r.members||[],()=>[])));
    const lists=await P.allMem;if(!pick.isConnected)return;const cur=new Set(P.members.filter(isEng).map(g=>g.id)),seen=new Map();
    lists.flat().forEach(g=>{if(g&&g.id&&!cur.has(g.id)&&!seen.has(g.id))seen.set(g.id,g.name);});
    const opts=[...seen].sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
    pick.innerHTML='<option value="">'+(opts.length?'Select a team member…':'Everyone on CFS teams is already included')+'</option>'+opts.map(([id,n])=>`<option value="${esc(id)}">${esc(n)}</option>`).join('');
    pick.onchange=()=>{add.disabled=!pick.value;};
    add.onclick=()=>{const id=pick.value,n=seen.get(id);if(!id)return;const ro=P.members.find(g=>g.id===id&&!g.extra);
      P.plan.hiddenEng=(P.plan.hiddenEng||[]).filter(h=>h!==id);
      if((!ro||H.leaderRank(ro.name)>=0)&&!(P.plan.extraEng||[]).some(g=>g.id===id))P.plan.extraEng=[...(P.plan.extraEng||[]),{id,name:n}];
      syncExtraEng();reopen();};
  }catch(_){pick.innerHTML='<option value="">Could not load team members</option>';}})();
  el.querySelector('#pl-leaves-save').onclick=()=>{saveRows();
    closeModal();drawSummary();queueSave();
  };
}
async function openCommit(btl){
  const opener=document.getElementById('pl-commit');await flush();
  if(P.state==='conflict'||P.state==='error')return window.toast?.('Resolve the save problem before saving to GUS.',true);
  if(runActive(P.run))return window.toast?.(P.run.mine?'Your Save to GUS is still running; progress is shown at the top of the planner.':`${P.run.by||'A teammate'} is saving to GUS right now (${P.run.total?Math.round(100*(P.run.done||0)/P.run.total):0}%). Save again when it completes.`,true);
  const el=openModal('Save to GUS','<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Checking the plan…</div>',opener);
  el.querySelector('.nd-modal').classList.add('pl-cm');
  try{
    let gdiff=0;const dq=refreshFromGusRun0(null,true,true).then(n=>{gdiff=+n||0;},()=>{});
    const {preview}=await previewChunked(btl);await dq;const it=preview.items.filter(x=>x.action!=='unchanged'),bl=preview.blockers.length,inSync=preview.items.length-it.length;
    const rels=[...new Set(it.map(x=>x.release).filter(Boolean))],tot=it.reduce((a,x)=>a+(Number(x.effort)||0),0),nc=it.filter(x=>x.action==='create').length,nu=it.filter(x=>x.action==='update').length,nn=inSync,np=new Set(it.filter(x=>x.projectAction==='create-or-link').map(x=>x.project)).size;
    const wsRows=x=>(x.workstreams||[]).length?`<table class="pl-rv-ws"><thead><tr><th>Workstream</th><th>Engineer(s)</th><th>Days</th><th>Status</th></tr></thead><tbody>${x.workstreams.map(w=>`<tr><td>${esc(w.name||'(unnamed)')}</td><td>${esc(w.eng||'Unassigned')}</td><td>${fmt(w.days)}</td><td>${esc(w.status||'—')}</td></tr>`).join('')}</tbody></table>`:'<p class="note">No workstreams.</p>';
    const kv=(k,v)=>v?`<span><i>${k}</i>${esc(v)}</span>`:'';
    const stat=(n,l)=>`<div><b>${n}</b><span>${l}</span></div>`;
    const cmFix=h=>gdiff>0?`<div class="cm-diff" role="alert"><b>${gdiff} workstream or epic field${gdiff===1?'':'s'} still differ${gdiff===1?'s':''} between the dashboard and GUS</b><span>The epic save below does not cover these. Review them, pick which side wins for each (Dashboard → GUS or GUS → Dashboard) and save; every row shows its result.</span><button type="button" class="button primary" data-cmp>Review ${gdiff} difference${gdiff===1?'':'s'}</button></div>`+h.replace('Everything is already saved to GUS','Epics are saved to GUS').replace(/so there is nothing to update/,'so no epic needs saving'):h;
    el.querySelector('#pl-mb').innerHTML=cmFix(`<div class="cm-bar">${it.length?`<p class="cm-head"><b>${it.length} epic${it.length===1?'':'s'} to save</b><span>${[nc?nc+' new':'',nu?nu+' updated':'',nn?nn+' already in sync':'',np?np+' new project'+(np===1?'':'s'):''].filter(Boolean).join(' · ')}</span></p>`:'<span></span>'}<label class="pl-btl-opt"><input type="checkbox" id="pl-incl-btl"${btl?' checked':''}><span>Include below-the-line (BTL) epics</span></label></div>
    ${bl?`<div class="cm-fix" role="alert"><b>Fix ${bl} epic${bl===1?'':'s'} before you can save</b><ul>${preview.blockers.slice(0,6).map(x=>`<li><span>${esc(x.name)}</span> ${x.problems.map(p=>`<em>${esc(p)}</em>`).join('')}</li>`).join('')}${bl>6?`<li class="more">+${bl-6} more, open the red rows below</li>`:''}</ul></div>`:''}
    ${(()=>{const w=it.filter(x=>(x.warnings||[]).length);return w.length?`<p class="note" title="${esc(w.slice(0,12).map(x=>(x.name||'(unnamed)')+': '+x.warnings.join('; ')).join('\n'))}">${w.length} epic${w.length===1?'':'s'} ${w.length===1?'has':'have'} incomplete details (theme, effort or release). They are saved to GUS as they are; hover for the list.</p>`:'';})()}
    ${it.length?`<div class="cm-meta"><span class="cm-rel"><i>Planned release${rels.length===1?'':'s'}</i>${rels.map(r=>`<em>${esc(r)}</em>`).join('')||'<em>None set</em>'}</span><details class="cm-how"><summary>How this works</summary><p>Nothing is written to GUS until you accept. Only new or changed epics are sent; a new workstream on a saved epic updates that epic's effort and description and never creates another epic. Each epic is created or updated under its planned release with its project, priority, planned effort, development lead and a description of the plan details.${preview.skipped?` ${preview.skipped} below-the-line epic(s) stay in the dashboard.`:''}</p></details></div>`:`<div class="pl-rv-empty"><b>${inSync?'Everything is already saved to GUS':'Nothing to save yet'}</b><span>${inSync?`${inSync} epic${inSync===1?' is':'s are'} in sync with GUS, so there is nothing to update. The plan itself has been saved to GUS Apps.${preview.skipped?` ${preview.skipped} below-the-line epic(s) are not included; tick the box above to include them.`:''}`:preview.skipped?`${preview.skipped} below-the-line epic(s) are not included. Tick the box above to include them.`:'No epics are above the line (ABL) yet. Mark an epic ABL in the planner, then come back.'}</span></div>`}
    ${it.length?`<div class="cm-list">${it.slice().sort((p,q)=>(q.problems.length>0)-(p.problems.length>0)).map(x=>`<details class="pl-rv${x.problems.length?' bad':''}"><summary><b title="${esc(x.name||'')}">${esc(x.name||'(unnamed epic)')}</b>${x.problems.length?`<span class="pl-rv-tag fix">${x.problems.length} to fix</span>`:''}<span class="pl-rv-tag ${x.action==='create'?'new':'upd'}">${x.action==='create'?'Create':x.action==='update'?'Update':'Unchanged'}</span><span class="pl-rv-eff">${fmt(x.effort)} days</span></summary>
      <div class="pl-rv-kv">${kv('Project',(x.project||'—')+(x.projectAction==='create-or-link'?' (created or linked)':''))}${kv('Program',x.program||'—')}${kv('Planned release',x.release||'—')}${kv('Priority',x.priority==null?'—':String(x.priority))}${kv('Owner(s)',(x.owners||[]).join(', '))}${kv('Status',x.status)}${kv('Theme',x.theme)}${kv('HRP',x.hrp)}${kv('V2MOM',x.v2mom)}${kv('Design doc',x.doc)}</div>
      ${x.action==='create'?'<p class="pl-rv-why"><b>New epic.</b> It does not exist in GUS yet, so it will be created.</p>':x.action==='update'?`<div class="pl-rv-why"><b>Already in GUS. This save will update it:</b><ul>${(x.delta&&x.delta.length?x.delta:['Epic details changed']).map(d=>`<li>${esc(d)}</li>`).join('')}</ul></div>`:''}
      ${wsRows(x)}${x.problems.map(p=>`<em>⚠ ${esc(p)}</em>`).join('')}</details>`).join('')}</div>`:''}
    <div class="cm-foot">${it.length&&!bl?`<label class="pl-ack"><input type="checkbox" id="pl-ack"><span>I have reviewed this summary and accept creating/updating the ${it.length} epic${it.length===1?'':'s'} in GUS under the planned release${rels.length===1?'':'s'} shown.</span></label>`:it.length&&bl?`<span class="note">Saving is switched off until the ${bl} epic${bl===1?'':'s'} above ${bl===1?'is':'are'} fixed.</span>`:'<span></span>'}<div class="nd-actions"><button type="button" class="button" data-close>${it.length?'Cancel':'Close'}</button>${it.length?'<button type="button" class="button primary" id="pl-confirm" disabled>Accept &amp; create in GUS</button>':''}</div></div>`);
    el.querySelector('[data-cmp]')&&(el.querySelector('[data-cmp]').onclick=()=>{closeModal();refreshFromGus(document.getElementById('pl-refresh-gus')||document.createElement('button'),false);});
    const ack=el.querySelector('#pl-ack'),cf=el.querySelector('#pl-confirm');if(ack)ack.onchange=()=>{cf.disabled=!ack.checked;};
    el.querySelector('#pl-incl-btl').onchange=ev=>{closeModal();openCommit(ev.target.checked);};
    if(cf)cf.onclick=async e=>{cf.disabled=true;const ids=it.map(x=>x.epicId),id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      const tid=H.team.Id;let st=null,why='';try{st=await call('plan-gsrun-set',{teamId:tid,run:{id,start:true,state:'running',total:ids.length,done:0,failed:0,startedAt:Date.now()}});}catch(e){why=String(e&&e.message||e);try{const g=await call('plan-gsrun-get',{teamId:tid});if(g&&g.run&&g.run.id!==id&&runActive(g.run))st={busy:true,run:g.run};else if(g&&g.run&&g.run.id===id&&g.run.state==='running')st={run:g.run};}catch(_){}}
      if(!st||!st.run){cf.disabled=false;window.toast?.('Could not start Save to GUS (another save may be starting). Nothing was written; try again in a moment.'+(why?' '+why:''),true);return;} // fail closed: never write GUS without holding the team's run
      if(st&&st.busy){P.run=Object.assign({},st.run,{mine:false});closeModal();runPaint();window.toast?.(`${st.run.by||'Someone'} is already saving to GUS. Progress is shown on the dashboard; save again when it completes.`,true);return;}
      RUN.lost='';P.run={id,teamId:tid,by:(st&&st.run&&st.run.by)||'',state:'running',total:ids.length,done:0,failed:0,startedAt:Date.now(),beat:Date.now(),mine:true};P.runResult=null;P.runDismiss='';
      closeModal();runPaint();
      commitChunked(btl,ids).then(r=>{P.runResult=r;draw();window.toast?.(r.failed?`Saved to GUS with ${r.failed} failed.`:'Completed saving to GUS.',!!r.failed);runPaint();},err=>{runPush({state:'error',failed:ids.length,finishedAt:Date.now(),note:String(err&&err.message||err)},true);window.toast?.('Save to GUS failed: '+(err&&err.message),true);runPaint();});};
  }catch(err){el.querySelector('#pl-mb').innerHTML=`<p class="nd-msg error">${esc(err.message)}</p><div class="nd-actions"><button type="button" class="button" data-close>Close</button></div>`;}
}
function showResult(r){ // details of a finished Save to GUS; the plan already holds the GUS ids, so nothing is reloaded
  const ok=r.results.filter(x=>x.ok).length;
  openModal(r.failed?'Saved with errors':'Saved to GUS',`<p class="note">${ok} of ${r.results.length} epic(s) saved to GUS${r.failed?`; ${r.failed} failed and can be retried — saved ones are not duplicated`:''}.${r.saveError?` The draft could not record the GUS ids (${esc(r.saveError)}); reload before retrying.`:''}</p>
  <div class="pl-review">${r.results.map(x=>`<div class="pl-review-r${x.ok?'':' bad'}"><b>${esc(x.name)}</b><span>${x.ok?esc([x.project,x.action,x.note].filter(Boolean).join(' · ')):'⚠ '+esc(x.error)}</span>${x.gusId?`<a class="pl-gus" href="${H.GUS}ADM_Epic__c/${esc(x.gusId)}/view" target="_blank" rel="noopener">Open in GUS ↗</a>`:''}</div>`).join('')}</div>
  <div class="nd-actions"><button type="button" class="button primary" data-close>Done</button></div>`,null);
}

// ── Page ────────────────────────────────────────────────────────────────────
// The shared HRP projects exist in each team's own GUS program: link them here by exact name so epics commit under the team's own project.
// One measure, one row: dashboard projects with the same name (a seeded HRP measure and the same measure imported with its epics) are merged into the one with the most epics.
function mergeDuplicateProjects(){
  const pl=P.plan;if(!pl)return 0;const nk=p=>String(p.name||'').trim().toLowerCase();let n=0;
  const count=id=>pl.epics.filter(e=>e.projectId===id).length,groups=new Map();
  for(const p of pl.projects){const k=nk(p);if(!k)continue;(groups.get(k)||groups.set(k,[]).get(k)).push(p);}
  for(const list of groups.values()){if(list.length<2)continue;
    const keep=[...list].sort((a,b)=>count(b.id)-count(a.id)||(b.gusId?1:0)-(a.gusId?1:0))[0];
    for(const d of list){if(d===keep)continue;
      pl.epics.forEach(e=>{if(e.projectId===d.id)e.projectId=keep.id;});
      for(const f of ['gusId','programId','programName','method','short','theme'])if(!keep[f]&&d[f])keep[f]=d[f];
      pl.projects.splice(pl.projects.indexOf(d),1);n++;}}
  return n;
}
function linkSharedProjects(){
  const r=linkSharedProjects0()||0;return r+mergeDuplicateProjects();
}
function linkSharedProjects0(){
  const prog=P.refs&&P.refs.program,com=P.refs&&P.refs.common;if(!(prog||com)||!P.plan)return;let n=0;
  // HRP measures live once in the common program when GUS has it: link (or re-link a team copy) to that one.
  if(com){const cn=new Map((P.refs.projects||[]).filter(r=>r.programId===com.id).map(r=>[r.name,r]));
    for(const p of P.plan.projects){if(p.gusId&&p.programId===com.id)continue;const r=cn.get(p.name);if(r){p.gusId=r.id;p.programId=com.id;p.programName=com.name;n++;}}}
  if(!prog)return n;
  const byName=new Map((P.refs.projects||[]).filter(r=>r.programId===prog.id).map(r=>[r.name,r]));
  for(const p of P.plan.projects){if(!/^hrp-m/.test(p.id)||(p.gusId&&(p.programId===prog.id||(com&&p.programId===com.id))))continue;const r=byName.get(p.name);if(r){p.gusId=r.id;p.programId=prog.id;p.programName=prog.name;n++;}}
  return n;
}
/** One "⋯" button per row opens this menu; each item presses the row's own (hidden) action button, so every action keeps its existing handler and confirmation. */
function closeRowMenu(){const m=document.getElementById('pl-rowmenu');if(m){const o=m._opener;m.remove();if(o)o.setAttribute('aria-expanded','false');}}
function openRowMenu(btn){
  const was=document.getElementById('pl-rowmenu'),same=was&&was._opener===btn;closeRowMenu();if(same)return;
  const items=[...btn.parentElement.querySelectorAll('.pl-ib:not(.pl-ib-off):not([data-more]):not(.pl-grip)')];if(!items.length)return;
  const m=document.createElement('div');m.id='pl-rowmenu';m.className='pl-rowmenu';m.setAttribute('role','menu');m._opener=btn;btn.setAttribute('aria-expanded','true');
  items.forEach(it=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.className='pl-rm-i'+(/trash|pl-rm/.test(it.className)?' bad':'');b.innerHTML=it.innerHTML+'<span></span>';b.lastChild.textContent=it.getAttribute('aria-label')||it.title;b.onclick=ev=>{ev.stopPropagation();closeRowMenu();it.click();};m.appendChild(b);});
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect(),w=m.offsetWidth,h=m.offsetHeight;m.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';m.style.top=(r.bottom+h+8>innerHeight&&r.top>h+8?r.top-h-4:r.bottom+4)+'px';
  m.querySelector('button').focus();
}
document.addEventListener('mousedown',e=>{if(!e.target.closest('#pl-rowmenu,[data-more]'))closeRowMenu();},true);
document.addEventListener('keydown',e=>{const m=document.getElementById('pl-rowmenu');if(!m)return;if(e.key==='Escape'){e.preventDefault();const o=m._opener;closeRowMenu();o&&o.focus();}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const l=[...m.querySelectorAll('button')],i=l.indexOf(document.activeElement);l[(i+(e.key==='ArrowDown'?1:-1)+l.length)%l.length].focus();}},true);
addEventListener('scroll',closeRowMenu,true);addEventListener('resize',closeRowMenu);
async function load(el){
  const my=++P.seq;clearTimeout(P.timer);P.state='idle';P.plan=null;el.classList.add('pl-loading');
  el.querySelector('#pl-sum').innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading plan…</div>';el.querySelector('#pl-planner').innerHTML='';
  try{
    // The saved plan comes from the store (fast) and is shown first; the GUS lookups (releases, programs, projects, people) fill in behind it so a slow GUS never blocks or times out the page.
    const id=H.team.Id,noRefs={releases:[],programs:[],projects:[],sprints:[],warnings:[]};
    const refsP=call('plan-refs',{teamId:id}).catch(e=>({...noRefs,warnings:[e.message]})),memP=H.members().catch(()=>[]);
    const vP=!P.viewDef&&H.loadPlanView?H.loadPlanView().catch(()=>null):null;
    const g=await call('plan-get',{teamId:id});
    if(vP&&!P.viewDef){P.viewDef=1;const v=await vP;if(v)Object.assign(P.view,v);} // this user's saved default view (Group by), applied once per visit; later changes in the menu are kept for the session
    if(my!==P.seq)return;
    P.noGusSync=false;P.plan=g.plan.window.start?g.plan:{...g.plan,window:emptyPlan().window};setTimeout(()=>{snapGus();gqReclaim();if(P.view&&P.view.kids)kidLink();},0);P.rev=g.revision;setBase();ejSeed(g);if(g.edits)maybeCompact(g.edits.n,g.edits.oldest,g.edits.at);P.plan.epics.forEach(deriveLine);if(dedupeWs(P.plan))setTimeout(()=>{if(P.plan)queueSave();},2000);P.refs=noRefs;P.members=[];
    {const n=document.getElementById('ri-lastgus');if(n){const lc=P.plan.lastCommit,t=lc&&lc.at?new Date(lc.at):null;n.textContent=t?'GUS saved '+t.toLocaleDateString([],{month:'short',day:'numeric'})+', '+t.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';n.title=t?`Last saved to GUS ${t.toLocaleString()} (${lc.created} created, ${lc.updated} updated)`:'';}}
    fillRel();syncCommitBtn();draw();setState('idle');showSaved(g.updatedAt,false);el.classList.remove('pl-loading');
    el.querySelector('#pl-warn').innerHTML='<p class="note pl-warn">Loading GUS lists…</p>';
    const [refs,members]=await Promise.all([refsP,memP]);
    if(my!==P.seq)return;
    P.refs=refs;P.members=members;syncExtraEng();const linked=(linkSharedProjects()||0)+(syncWindowToRelease()?1:0);
    const w=refs.warnings||[];el.querySelector('#pl-warn').innerHTML=w.length?`<p class="note pl-warn">Some GUS lists did not load (${esc(w.join('; '))}). Pickers may be incomplete.</p>`:'';
    fillRel();syncCommitBtn();draw();if(linked)queueSave();
    fillLeads();fetchWs(true);loadChatCounts();
  }catch(e){if(my===P.seq)el.querySelector('#pl-sum').innerHTML=`<div class="empty-state hub-empty"><h3>Could not load the plan</h3><p>${esc(e.message)}</p></div>`;}
  finally{if(my===P.seq)el.classList.remove('pl-loading');}
}
// Sideways-scroll cue: when the planner grid is wider than its frame, show a fade and a round arrow on the hidden side (click to scroll that way).
(function(){
  let tick=0;const cue={};
  const mk=side=>{const b=document.createElement('button');b.type='button';b.className='pl-more pl-more-'+side;b.hidden=true;b.setAttribute('aria-label',side==='r'?'Slide for actions: more columns to the right: scroll right':'More columns to the left: scroll left');b.title=side==='r'?'Scroll right for more columns and actions: + Epic, + Workstream, Delete':'More columns to the left';b.innerHTML=side==='r'?'<span>Slide for Actions</span>&#8250;':'&#8249;';
    b.onclick=()=>{const w=cue.wrap;if(w)w.scrollBy({left:(side==='r'?1:-1)*Math.max(200,w.clientWidth*.7),behavior:'smooth'});};document.body.appendChild(b);return b;};
  function update(){
    tick=0;cue.r=cue.r||mk('r');cue.l=cue.l||mk('l');
    const w=H.current==='plan'?document.querySelector('.pl-grid-wrap'):null;cue.wrap=w;
    if(!w){cue.r.hidden=cue.l.hidden=true;return;}
    const R=w.getBoundingClientRect(),top=Math.max(R.top,0),bot=Math.min(R.bottom,innerHeight),vis=bot-top>40,max=w.scrollWidth-w.clientWidth;
    const place=(b,on,x)=>{b.hidden=!(on&&vis);if(b.hidden)return;b.style.top=Math.round((top+bot)/2-(b.offsetHeight||28)/2)+'px';b.style.left=x+'px';};
    place(cue.r,max>4&&w.scrollLeft<max-4,Math.round(R.right-(cue.r.offsetWidth||96)-6));place(cue.l,w.scrollLeft>4,Math.round(R.left+6));
  }
  const q=()=>{if(!tick)tick=requestAnimationFrame(update);};
  addEventListener('scroll',q,true);addEventListener('resize',q);setInterval(q,700);
})();

/** Several teams ticked: one read-only roll-up. Projects (measures) are merged across teams by measure number, so the epics of every team sit under the same project or outcome; the grouping is selectable and always sorted by measure number ascending. Editing and saving stay single-team. */
let mSeq=0;
const MGROUPS={project:'Project / measure',outcome:'Outcome',team:'Team',theme:'Theme',priority:'Priority',line:'ATL/BTL',owner:'Development Lead',method:'V2MOM method'};
const mNo=t=>{const m=/(\d+(?:\.\d+)*)/.exec(t||'');return m?m[1].split('.').map(Number):null;};
const mCmp=(x,y)=>{if(x&&y){for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]??-1)-(y[i]??-1);if(d)return d;}return 0;}return x?-1:y?1:0;};
const MCOLS={project:'Project (Measure)',name:'Epic Name',ws:'Workstreams',theme:'Theme',owners:'Development Lead',estimate:'Epic Est',line:'ATL/BTL',priority:'Priority',team:'Team',outcome:'Outcome',release:'Release',pmethod:'V2MOM method (project)'},MKEY='pl-multi-cols';
/** Roll-up columns start as the team planner's own columns (same order) and can be changed; a choice made here is remembered separately. */
const mCols=()=>{let v=null;try{v=JSON.parse(localStorage.getItem(MKEY));}catch(_){}if(Array.isArray(v)&&P.mcols===undefined)P.mcols=v;v=P.mcols;const ok=k=>MCOLS[k];if(Array.isArray(v)&&v.filter(ok).length)return v.filter(ok);const t=gridCols().filter(ok);return t.length?t:['project','name','ws','theme','owners','estimate','line','priority'];};
const setMCols=l=>{P.mcols=l||null;try{if(l)localStorage.setItem(MKEY,JSON.stringify(l));else localStorage.removeItem(MKEY);}catch(_){}};
async function renderMulti(el,cached){
  const my=++mSeq,teams=H.team.multi;P.el=null;P.plan=null;P.state='idle';clearTimeout(P.timer);
  const head=`<div class="executive-heading"><div><h2>${icon('plan','green')} Release Planning (Quarterly)</h2><p>Read-only roll-up of ${teams.length} teams. Pick a single team in the filter to edit its plan.</p></div></div>`;
  if(!cached)el.innerHTML=`<div class="pl-multi">${head}<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading ${teams.length} plans…</div></div>`;
  // One team at a time (GUS Apps allows 25 s per request, so several heavy plans in parallel time out); a failed team is retried once and loaded plans are kept for the session.
  const mc=P.mc||(P.mc=new Map());let got=cached;
  if(!got){got=[];for(const t of teams){let r=mc.get(t.Id);
    for(let a=0;!r&&a<2;a++){const ld=el.querySelector('.hub-loading');if(ld)ld.lastChild.textContent=` Loading ${t.Name} (${got.length+1} of ${teams.length})…`;
      try{const x=await call('plan-get',{teamId:t.Id});if(my!==mSeq)return;r={t,pl:x.plan,at:x.updatedAt};mc.set(t.Id,r);}catch(e){if(my!==mSeq)return;if(a)r={t,err:e.message||String(e)};}}
    got.push(r);}}
  if(my!==mSeq||!el.isConnected||!H.team.multi)return;
  const days=e=>(e.workstreams||[]).reduce((n,w)=>n+(Number(w.days)||0),0),fmt=n=>Math.round(n*10)/10;
  // One flat list of epics, each tagged with its team and a project key shared across teams (measure number, else the normalised name).
  const rows=[],pkeys=new Map();
  got.filter(g=>g.pl).forEach(({t,pl})=>{const pj=new Map((pl.projects||[]).map(x=>[x.id,x]));
    (pl.epics||[]).forEach(e=>{const pr=pj.get(e.projectId),sh=pr?projShort(pr):'',no=mNo(sh)||mNo(pr&&pr.name),key=pr?(no?'n:'+no.join('.'):'t:'+String(pr.name||sh).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()):'none';
      if(!pkeys.has(key))pkeys.set(key,{key,no,label:pr?projLabel(pr):'(no project)',short:pr?projShort(pr):'(no project)',tip:pr?[projLabel(pr),pr.method?'V2MOM method: '+pr.method:'',pr.theme?'Theme: '+pr.theme:''].filter(Boolean).join('\n'):'',method:(pr&&pr.method||'').trim()});
      rows.push({e,t,pk:pkeys.get(key),days:days(e)});});});
  const state=P.mview||(P.mview={group:'project',fold:new Set()});
  const gOf=r=>{const e=r.e;switch(state.group){
    case 'outcome':{const o=(e.outcome||'').trim();return {k:o.toLowerCase()||'—',label:o||'No outcome',ord:o?1:2,no:null};}
    case 'team':return {k:r.t.Id,label:r.t.Name,ord:1};
    case 'theme':{const v=(e.theme||'').trim();return {k:v||'—',label:v||'No theme',ord:v?1:2};}
    case 'priority':{const n=Math.max(0,Number(e.priority)||0);return {k:n,label:'Priority P'+n+(n===0?' (highest)':''),ord:1,n};}
    case 'line':return {k:e.line==='ABL'?'ABL':'BTL',label:e.line==='ABL'?'ATL (above the line)':'BTL (below the line)',ord:e.line==='ABL'?0:1};
    case 'owner':{const v=(e.ownerNames||[]).join(', ');return {k:v||'—',label:v||'No epic owner',ord:v?1:2};}
    case 'method':{const v=r.pk.method;return {k:v||'—',label:v||'No V2MOM method',ord:v?1:2};}
    default:return {k:r.pk.key,label:r.pk.label,ord:r.pk.no?1:2,no:r.pk.no};}};
  const groups=new Map();rows.forEach(r=>{const g=gOf(r);if(!groups.has(g.k))groups.set(g.k,{...g,rs:[]});groups.get(g.k).rs.push(r);});
  // Inside every group: measure number ascending, then priority, team and epic name. Groups: measure number for project/outcome, otherwise their natural order.
  const inner=(a,b)=>mCmp(a.pk.no,b.pk.no)||(Number(a.e.priority)||0)-(Number(b.e.priority)||0)||String(a.t.Name).localeCompare(b.t.Name)||String(a.e.name||'').localeCompare(String(b.e.name||''));
  groups.forEach(g=>{g.rs.sort(inner);if(state.group==='outcome')g.no=g.rs.map(r=>r.pk.no).filter(Boolean).sort(mCmp)[0]||null;});
  const gsorted=[...groups.values()].sort((a,b)=>a.ord-b.ord||(state.group==='project'||state.group==='outcome'?mCmp(a.no,b.no):0)||(state.group==='priority'?a.n-b.n:0)||String(a.label).localeCompare(String(b.label)));
  const cols=mCols(),span=Math.max(1,cols.length);
  const epicLink=e=>e.gusId?`<a href="${esc(H.GUS)}ADM_Epic__c/${esc(e.gusId)}/view" target="_blank" rel="noopener">${esc(e.name||'(unnamed epic)')}</a>`:esc(e.name||'(unnamed epic)');
  const CELL={project:r=>state.group==='outcome'&&r.pk.tip?`<span class="pl-mshort" title="${esc(r.pk.tip)}" tabindex="0">${esc(r.pk.short)}</span>`:esc(r.pk.label),name:r=>epicLink(r.e),team:r=>esc(r.t.short||r.t.Name),outcome:r=>esc((r.e.outcome||'').trim()||'—'),theme:r=>esc(r.e.theme||''),owners:r=>esc((r.e.ownerNames||[]).join(', ')),ws:r=>String((r.e.workstreams||[]).length),estimate:r=>String(fmt(r.days)),line:r=>r.e.line==='BTL'?'BTL':'ABL',priority:r=>r.e.priority==null?'':'P'+r.e.priority,release:r=>esc(r.e.releaseName||''),pmethod:r=>esc(r.pk.method||'')};
  const epicRow=r=>`<tr>${cols.map(k=>`<td${k==='estimate'||k==='ws'?' class="num"':''}>${CELL[k](r)}</td>`).join('')}</tr>`;
  const body=gsorted.map(g=>{const k=String(g.k),open=!state.fold.has(k),d=g.rs.reduce((n,r)=>n+r.days,0),tn=new Set(g.rs.map(r=>r.t.Id)).size;
    return `<tr class="pl-m-pj"><th colspan="${span}"><button type="button" class="pl-caret" data-mg="${esc(k)}" aria-expanded="${open}" aria-label="${open?'Collapse':'Expand'} ${esc(g.label)}">${open?'▾':'▸'}</button> ${esc(g.label)} <small>${g.rs.length} epic${g.rs.length===1?'':'s'} · ${tn} team${tn===1?'':'s'} · ${fmt(d)} days</small></th></tr>`+(open?g.rs.map(epicRow).join(''):'');}).join('');
  state.keys=gsorted.map(g=>String(g.k));
  const bad=got.filter(g=>g.err).map(g=>`<p class="note pl-warn">Could not load ${esc(g.t.Name)}: ${esc(g.err)} <button type="button" class="text-button" data-mretry>Retry</button></p>`).join('');
  const ok=got.filter(g=>g.pl),all=rows.map(r=>r.e);
  el.innerHTML=`<div class="pl-multi">${head}${bad}
  <div class="pl-m-sum"><div><b>${ok.length}</b><span>teams</span></div><div><b>${all.length}</b><span>epics</span></div><div><b>${all.filter(e=>e.line!=='BTL').length}</b><span>above the line</span></div><div><b>${fmt(rows.reduce((n,r)=>n+r.days,0))}</b><span>planned days</span></div></div>
  <div class="pl-m-bar"><label>Group by <select class="hub-inline" data-mgroup aria-label="Group epics by">${Object.entries(MGROUPS).map(([v,l])=>`<option value="${v}"${state.group===v?' selected':''}>${esc(l)}</option>`).join('')}</select></label><button type="button" class="button small" data-mall="collapse">Collapse all</button><button type="button" class="button small" data-mall="expand">Expand all</button><span class="pl-m-cw"><button type="button" class="button small" data-mcols aria-haspopup="true" aria-expanded="false">Columns</button><div class="pl-m-cm" hidden>${Object.entries(MCOLS).map(([k,l])=>`<label><input type="checkbox" data-mcol="${k}"${cols.includes(k)?' checked':''}> ${esc(l)}</label>`).join('')}<button type="button" class="text-button" data-mcol-reset>Same as team view</button></div></span><small>Epics of every selected team sit together; groups and epics follow the project / measure number ascending.</small></div>
  ${rows.length?`<section class="table-card pl-m-team"><table class="pl-m-table"><thead><tr>${cols.map(k=>`<th${k==='estimate'||k==='ws'?' class="num"':''}>${esc(MCOLS[k])}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></section>`:'<p class="note">No epics planned yet in the selected teams.</p>'}</div>`;
  el.onchange=ev=>{const sel=ev.target.closest&&ev.target.closest('[data-mgroup]');if(sel){state.group=sel.value;state.fold.clear();renderMultiDraw(el);return;}
    const c=ev.target.closest&&ev.target.closest('[data-mcol]');if(c){const on=[...el.querySelectorAll('[data-mcol]:checked')].map(x=>x.dataset.mcol),cur=mCols().filter(k=>on.includes(k));setMCols([...cur,...on.filter(k=>!cur.includes(k))]);P.mmenu=true;renderMultiDraw(el);}};
  el.onclick=ev=>{const t=ev.target,q=s=>t.closest&&t.closest(s);
    if(P.mmenu&&!q('.pl-m-cw')){P.mmenu=false;const m=el.querySelector('.pl-m-cm');if(m)m.hidden=true;}
    if(q('[data-mretry]')){P.mc=new Map([...P.mc].filter(([,v])=>v.pl));P.mdata=null;renderMulti(el);return;}
    const all=q('[data-mall]');if(all){if(all.dataset.mall==='collapse')(state.keys||[]).forEach(k=>state.fold.add(k));else state.fold.clear();renderMultiDraw(el);return;}
    if(q('[data-mcols]')){P.mmenu=!P.mmenu;const m=el.querySelector('.pl-m-cm');if(m)m.hidden=!P.mmenu;return;}
    if(q('[data-mcol-reset]')){setMCols(null);P.mmenu=true;renderMultiDraw(el);return;}
    const b=q('[data-mg]');if(!b)return;const k=b.dataset.mg;if(state.fold.has(k))state.fold.delete(k);else state.fold.add(k);renderMultiDraw(el);};
  {const m=el.querySelector('.pl-m-cm');if(m)m.hidden=!P.mmenu;}
  P.mdata={got};
}
/** Redraw the roll-up from the plans already loaded (no reload when the grouping or a fold changes). */
function renderMultiDraw(el){if(P.mdata)return renderMulti(el,P.mdata.got);}
H.register({id:'plan',label:'Release Planning (Quarterly)',icon:'plan',tone:'green',desc:'Plan projects, epics and effort against team capacity',needsTeam:true,multi:true,
  stat:()=>({text:'Planned vs available capacity, ABL and BTL'}),
  render(el){
    if(H.team.multi)return renderMulti(el);
    P.el=el;sgSoon();
    el.innerHTML=`<div class="executive-heading"><div><h2>${icon('plan','green')} Release Planning (Quarterly)</h2><p>Plan projects, epics and workstreams for ${esc(H.team.Name)}. Effort is in days; epics above the line (ABL) are saved to GUS when you confirm.</p></div><div class="heading-actions"><span class="pl-state-anchor" hidden></span><div class="pl-dates"><label>Planned Release <span class="pl-relw"><select class="hub-inline" id="pl-rel" aria-label="Planned release"></select><button type="button" class="pl-rel-v" id="pl-rel-v" aria-haspopup="listbox" aria-expanded="false" aria-label="Choose planned release"></button><div class="pl-rel-m" id="pl-rel-m" role="listbox" hidden></div></span></label><span class="pl-win" id="pl-win"><label>Release Window <input type="date" class="hub-inline" id="pl-start" aria-label="Release Window start"></label><span aria-hidden="true">→</span><input type="date" class="hub-inline" id="pl-end" aria-label="Release Window end"></span></div><button type="button" class="button pl-hb pl-hb-leaves" id="pl-leaves" title="Leaves &amp; on-call: record each engineer's leave, holidays and on-call days. They reduce the days an engineer has available, which drives the allocation bars, headroom and over-allocation flags."><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg> Leaves &amp; on-call</button><button type="button" class="button pl-hb" id="pl-inbox" aria-haspopup="dialog" title="Suggestions: plan checks against GUS and agent proposals, each with its evidence. Nothing changes until you approve it.">Suggestions <span class="pl-ib-n" hidden></span></button><button type="button" class="button pl-hb" id="pl-refresh-gus" title="Pull from GUS: bring in changes people made directly in GUS (epic names, projects, releases, workstreams). You see each difference first; nothing in the plan changes until you apply it. A quiet automatic pull also runs on the schedule shown above the plan.">Pull from GUS</button><button type="button" class="button primary" id="pl-commit" title="Save to GUS: creates new epics in GUS and re-sends any change GUS did not accept. Edits to existing epics go to GUS on the schedule shown above the plan. You review the list before anything is written.">Save to GUS</button><button type="button" class="button pl-hb pl-hb-ic" id="pl-present" aria-label="Present" title="Present the plan as an epic review: one slide per epic with its workstreams, owners, effort and checks. Switch to the Monthly review view for progress and risks."><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8M8 9l3 3 5-5"/></svg><span class="tb-t">Present</span></button><button type="button" class="button pl-hb pl-hb-ic" aria-label="Download deck" data-deck="download" title="Download the epic review as a standalone HTML file you can open or share without ReleaseIQ."><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/></svg><span class="tb-t">Download deck</span></button><button type="button" class="button pl-hb pl-hb-ic" data-ai-plan aria-label="AI Plan Summary" title="AI Plan Summary: download the Planned Release Summary as AI summarised HTML slides, with plan at a glance, priority and theme payload, one slide per theme, risks and asks"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20v-6M9 20V9M14 20v-4M3 20h12M18 3l1.1 2.9L22 7l-2.9 1.1L18 11l-1.1-2.9L14 7l2.9-1.1z"/></svg><span class="tb-t">AI Plan Summary</span></button><button type="button" class="button pl-hb pl-hb-ic" id="pl-fs-btn" aria-pressed="false" aria-label="Full screen" title="Full screen: show projects and epics full screen"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span class="tb-t">Full screen</span></button></div></div>
    <div id="pl-sbar" class="pl-sbar"><div id="pl-cad" class="pl-cad" role="group" aria-label="GUS sync schedule"></div></div>
    <div id="pl-warn"></div>
    <div class="pl-tabs" role="tablist" aria-label="Release planning views"><button type="button" role="tab" data-tab="plan" class="on" aria-selected="true"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><path d="M3 8.5h14M8 8.5V16"/></svg>Release Planner</button><button type="button" role="tab" data-tab="rps" aria-selected="false"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16V9M10 16V4M16 16v-5"/></svg>Planned Release Summary</button></div>
    <div id="pl-main"><div id="pl-sum"></div>
    <section id="pl-fs" class="pl-fs"><div class="pl-hdr"><div class="pl-planner-h"><h3>${icon('plan','green')} V2MOM Measures &amp; Epics Plan</h3><span class="pl-planner-btns"><input type="file" id="pl-import-file" accept=".xlsx" hidden></span></div><div id="pl-tools" class="pl-tools"></div></div><div id="pl-planner"></div></section></div><div id="pl-rps" hidden></div>`;
    {const hd=el.querySelector('.executive-heading'),tb=el.querySelector('.pl-tabs'),ac=hd&&hd.querySelector('.heading-actions');if(hd&&tb&&ac){tb.title='Plan projects, epics and workstreams for '+H.team.Name+'. Effort is in days; epics above the line (ABL) are saved to GUS when you confirm.';tb.appendChild(ac);hd.remove();}const sb=el.querySelector('#pl-sbar');if(tb&&sb)tb.after(sb);}
    P.tab='plan';
    // Review & push to GUS is limited to the plan administrators (also enforced by the backend); disabled until the backend confirms.
        el.oninput=onInput;
    el.onchange=ev=>{if(ev.target.id==='pl-rel'){pickRel(ev.target.value);return;}if(ev.target.closest('#pl-start,#pl-end')){const s=el.querySelector('#pl-start').value,e=el.querySelector('#pl-end').value;if(P.plan&&P.plan.window.releaseId){P.plan.window.releaseId='';const rs=el.querySelector('#pl-rel');if(rs)rs.value='';}if(s&&e&&s<=e&&P.plan){setWindow({start:s,end:e});drawSummary();queueSave();}else if(s&&e&&s>e)window.toast?.('End date must be on or after the start date.',true);return;}onInput(ev);};
    document.querySelectorAll('#pl-back').forEach(x=>x.remove());
    const bar=document.querySelector('.dashboard-bar');if(bar){const bk=document.createElement('a');bk.href='#/home';bk.id='pl-back';bk.className='pl-back';bk.title='Back to Team Hub — Team Hub for this team';bk.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4 6 10l6 6M6 10h10"/></svg><span>Back to Team Hub</span>';
      bk.onclick=async ev=>{ev.preventDefault();if(P.state==='dirty'&&!await H.confirm({title:'Unsaved changes',message:'You have unsaved changes. Leave without saving?',ok:'Leave',cancel:'Stay',danger:true}))return;if(P.state==='dirty')P.state='saved';const m=location.pathname.match(/^.*\/applets\/cfs-release-review-tracker\//);if(m){try{(window.top||window).location.assign(m[0]);}catch(_){location.assign(m[0]);}}else H.go('home');};bar.appendChild(bk);H.placeTeam?.();}el.onclick=onClick;wireDrag(el);wireColDrag(el);el.querySelector('#pl-import-file').onchange=ev=>{const f=ev.target.files[0];ev.target.value='';if(f)f.arrayBuffer().then(b=>openImport(b,el.querySelector('#pl-import')));};load(el);
  }});
H.onEsc('plan',()=>{
  if(modal){closeModal();return true;}
  if(P.tab==='rps'&&P.rf&&['q','project','theme','line','pri','eng','status','rel'].some(k=>P.rf[k])){Object.assign(P.rf,{q:'',project:'',theme:'',line:'',pri:'',eng:'',status:'',rel:''});drawRps();return true;}
  const V=P.view;if(V&&(V.q||V.kpi||['tok','release','line','eng','theme'].some(k=>(V[k]||[]).length)||Object.values(V.col||{}).some(Boolean))){Object.assign(V,{q:'',tok:[],release:[],line:[],eng:[],theme:[],col:{}});saveFilters();draw();return true;}
  return false;});

window.addEventListener('hub:team',()=>{closeModal();clearTimeout(P.timer);});
document.addEventListener('toggle',ev=>{const d=ev.target;if(d&&d.classList&&d.classList.contains('pl-mx')){P.mxOpen=d.open;const t=d.querySelector('.pl-mx-t');if(t)t.textContent=d.open?'Hide details':'Show details';}},true); // Key metrics open/closed: this visit only

/** Hovering a project, epic or workstream name shows its full text in a bright tooltip; clicking a row keeps it at full opacity. */
(()=>{let nt=null,tm=0,cur=null;const off=()=>{clearTimeout(tm);tm=0;cur=null;if(nt){nt.remove();nt=null;}};
  const host=e=>e.target.closest&&e.target.closest('.pl-grid input[data-f="name"],.pl-grid .pl-pj-n,.pl-grid input[data-pf="name"]');
  document.addEventListener('mouseover',e=>{const h=host(e);if(h&&h===cur)return;off();if(!h)return;const t=(h.value!=null&&h.tagName==='INPUT'?h.value:h.textContent||'').trim();if(!t||document.activeElement===h)return;
    cur=h;tm=setTimeout(()=>{tm=0;if(!h.isConnected)return;nt=document.createElement('div');nt.className='pl-nt';nt.setAttribute('role','tooltip');nt.textContent=t;H.popHost().appendChild(nt);
      const r=h.getBoundingClientRect(),w=nt.offsetWidth,ht=nt.offsetHeight;const tr=h.closest('tr'),rr=tr?tr.getBoundingClientRect():r;let L=r.right+12;if(L+w>innerWidth-8)L=Math.max(8,innerWidth-w-8);nt.style.left=L+'px';nt.style.top=Math.min(Math.max(8,r.top+(r.height-ht)/2),innerHeight-ht-8)+'px';},1500);});
  document.addEventListener('focusin',e=>{if(host(e))off();});window.addEventListener('scroll',off,true);document.addEventListener('mousedown',off);
  document.addEventListener('click',e=>{const tr=e.target.closest&&e.target.closest('.pl-grid tbody tr');if(!tr||!tr.isConnected)return;document.querySelectorAll('.pl-grid tr.pl-row-on').forEach(x=>x!==tr&&x.classList.remove('pl-row-on'));tr.classList.add('pl-row-on');});
})();
})();

/* Column filters for the Planned Release Summary tabs (Priority board, Epic review, Engineer View). Saved Epics and the full-screen list are real tables and use colfilter.js.
 * A filter row sits under each header; rows are hidden in the DOM, and the values survive redraws. */
window.PlCf=(()=>{
  const S={epics:{},board:{},eng:{}};
  const norm=t=>String(t||'').replace(/\s+/g,' ').trim().toLowerCase();
  const txt=n=>{if(!n)return '';let t=n.textContent;n.querySelectorAll('select').forEach(x=>{t+=' '+((x.selectedOptions[0]||{}).textContent||'');});return norm(t);};
  // Pick-list columns (Theme, Priority, ATL/BTL, Status) match exact values; the others are free-text filters.
  const PICK=new Set(['theme','priority','atl/btl','status']);
  const val=n=>{if(!n)return '';const s=n.querySelector('select');return norm(s?((s.selectedOptions[0]||{}).textContent||''):n.textContent);};
  const pickOk=(set,cells)=>cells.some(c=>set.has(val(c)));
  const closePk=()=>document.querySelectorAll('.pl-cfpk-pop:not([hidden])').forEach(p=>{p.hidden=true;const b=p.previousElementSibling;if(b)b.setAttribute('aria-expanded','false');});
  document.addEventListener('mousedown',ev=>{if(ev.target.closest&&!ev.target.closest('.pl-cfpk'))closePk();});
  document.addEventListener('keydown',ev=>{if(ev.key==='Escape')closePk();});
  const pick=(tab,i,l,vals,run)=>{const w=document.createElement('span');w.className='pl-cfpk';
    const cur=()=>S[tab][i] instanceof Set?S[tab][i]:new Set();
    const b=document.createElement('button');b.type='button';b.className='pl-cfi pl-cfpk-b';b.setAttribute('aria-haspopup','true');b.setAttribute('aria-expanded','false');b.setAttribute('aria-label','Filter '+l);
    const lab=()=>{const s=cur(),n=s.size;b.textContent=n?(n===1?vals.find(v=>v[0]===[...s][0])?.[1]||'1 selected':n+' selected'):'All';b.classList.toggle('on',!!n);};
    const pop=document.createElement('span');pop.className='pl-cfpk-pop';pop.hidden=true;pop.setAttribute('role','group');pop.setAttribute('aria-label',l+' values');
    vals.forEach(([k,t])=>{const o=document.createElement('label'),x=document.createElement('input');x.type='checkbox';x.checked=cur().has(k);x.addEventListener('change',()=>{const s=new Set(cur());x.checked?s.add(k):s.delete(k);S[tab][i]=s.size?s:'';lab();run();});o.appendChild(x);o.appendChild(document.createTextNode(' '+t));pop.appendChild(o);});
    if(!vals.length){const e=document.createElement('small');e.textContent='No values';pop.appendChild(e);}
    const clr=document.createElement('button');clr.type='button';clr.className='text-button';clr.textContent='Clear';clr.addEventListener('click',()=>{S[tab][i]='';pop.querySelectorAll('input').forEach(x=>x.checked=false);lab();run();});pop.appendChild(clr);
    b.addEventListener('click',ev=>{ev.stopPropagation();const was=!pop.hidden;closePk();if(!was){pop.hidden=false;b.setAttribute('aria-expanded','true');}});
    ['keydown','mousedown'].forEach(e=>{w.addEventListener(e,ev=>ev.stopPropagation());});w.addEventListener('mousedown',()=>{document.querySelectorAll('.pl-cfpk-pop:not([hidden])').forEach(p=>{if(!w.contains(p)){p.hidden=true;}});});
    w.appendChild(b);w.appendChild(pop);lab();return w;};
  const distinct=(cells)=>{const m=new Map();cells.forEach(c=>{const v=val(c);if(!v)return;if(!m.has(v)){const s=c.querySelector('select');m.set(v,(s?((s.selectedOptions[0]||{}).textContent||''):c.textContent).replace(/\s+/g,' ').trim());}});
    return [...m].sort((a,b)=>a[1].localeCompare(b[1],undefined,{numeric:true}));};
  const row=(tab,hdr,labels,run,cellsOf)=>{
    const r=document.createElement('div');r.className=hdr.className+' pl-cfrow';r.setAttribute('role','group');r.setAttribute('aria-label','Column filters');
    labels.forEach((l,i)=>{const c=document.createElement('span');if(l&&cellsOf&&PICK.has(norm(l))){if(typeof S[tab][i]==='string'&&S[tab][i])S[tab][i]='';c.appendChild(pick(tab,i,l,distinct(cellsOf(i)),run));}else if(l){if(S[tab][i] instanceof Set)S[tab][i]='';const inp=document.createElement('input');inp.type='search';inp.className='pl-cfi';inp.placeholder='Filter';inp.autocomplete='off';inp.value=S[tab][i]||'';inp.setAttribute('aria-label','Filter '+l);
      ['click','keydown','mousedown'].forEach(e=>inp.addEventListener(e,ev=>ev.stopPropagation()));
      inp.addEventListener('input',()=>{S[tab][i]=norm(inp.value);run();});c.appendChild(inp);}r.appendChild(c);});
    hdr.after(r);return r;};
  const active=tab=>Object.keys(S[tab]).filter(k=>S[tab][k]);
  const labelsOf=h=>[...h.children].map(c=>{const t=norm(c.textContent);return t?c.textContent.replace(/[↕↑↓▲▼]/g,'').trim():'';});
  function epics(el){const h=el.querySelector('.pl-epv-h');if(!h)return;
    const run=()=>{const ids=active('epics');el.querySelectorAll('.pl-epv-e').forEach(d=>{const sm=d.querySelector('summary'),ws=[...d.querySelectorAll('.pl-epv-w')];
      const ok=ids.every(i=>{const f=S.epics[i];if(f instanceof Set)return pickOk(f,[sm.children[i],...ws.map(w=>w.children[i])]);return txt(sm.children[i]).includes(f)||ws.some(w=>txt(w.children[i]).includes(f));});d.hidden=!ok;});
      el.querySelectorAll('.pl-epv-g').forEach(g=>{let n=g.nextElementSibling,any=false;while(n&&!n.classList.contains('pl-epv-g')){if(n.classList.contains('pl-epv-e')&&!n.hidden)any=true;n=n.nextElementSibling;}g.hidden=!!ids.length&&!any;});
      el.querySelectorAll('details.pl-epv-grp').forEach(g=>{g.hidden=!!ids.length&&![...g.querySelectorAll('.pl-epv-e')].some(e=>!e.hidden);});};
    const cells=i=>[...el.querySelectorAll('.pl-epv-e')].flatMap(d=>[d.querySelector('summary').children[i],...[...d.querySelectorAll('.pl-epv-w')].map(w=>w.children[i])]).filter(Boolean);
    row('epics',h,labelsOf(h).map((l,i,all)=>i===all.length-1?'':l),run,cells);run();}
  function board(el){const h=el.querySelector('.pl-bh');if(!h)return;
    const run=()=>{const ids=active('board');el.querySelectorAll('.pl-br').forEach(r=>{r.hidden=!ids.every(i=>S.board[i] instanceof Set?pickOk(S.board[i],[r.children[i]]):txt(r.children[i]).includes(S.board[i]));});};
    row('board',h,[''].concat(labelsOf(h).slice(1)),run,i=>[...el.querySelectorAll('.pl-br')].map(r=>r.children[i]).filter(Boolean));run();}
  function eng(el){const root=el.querySelector('.pl-eng'),h=root&&root.querySelector('.pl-rs-bar');if(!h)return;
    const run=()=>{const f=S.eng,who=f[0]||'',ep=f[1]||'';root.querySelectorAll('details.pl-ev').forEach(d=>{const nm=norm((d.querySelector('.pl-ev-who')||{}).textContent),eps=[...d.querySelectorAll('.pl-ev-e')];
      eps.forEach(e=>{e.hidden=!!ep&&!norm(e.textContent).includes(ep);});
      d.hidden=(!!who&&!nm.includes(who))||(!!ep&&!eps.some(e=>!e.hidden));});};
    const r=document.createElement('div');r.className='pl-rs-bar pl-cfrow pl-cfrow-eng';r.setAttribute('role','group');r.setAttribute('aria-label','Column filters');
    [['Engineer',0],['Epic / project / theme',1]].forEach(([l,i])=>{const lab=document.createElement('label');lab.className='pl-cfl';lab.innerHTML='<small></small>';lab.firstChild.textContent=l;const inp=document.createElement('input');inp.type='search';inp.className='pl-cfi';inp.placeholder='Filter';inp.autocomplete='off';inp.value=S.eng[i]||'';inp.setAttribute('aria-label','Filter '+l);
      inp.addEventListener('input',()=>{S.eng[i]=norm(inp.value);run();});lab.appendChild(inp);r.appendChild(lab);});
    h.after(r);run();}
  return {apply(el){epics(el);board(el);eng(el);},any(){return Object.values(S).some(t=>Object.values(t).some(Boolean));},clear(){Object.keys(S).forEach(k=>S[k]={});}};
})();
document.addEventListener('keydown',ev=>{const g=ev.target&&ev.target.closest&&ev.target.closest('[data-goal-open]');if(g&&ev.key==='Enter'){ev.preventDefault();g.click();}});

/** Outcome grouping: the per-epic icons live in one "..." menu so the SMART goal gets the width. */
(function(){const closeActs=()=>{document.querySelectorAll('.pl-acts-pop:not([hidden]):not(.pl-acts-inl)').forEach(p=>{p.hidden=true;const b=p.previousElementSibling;if(b)b.setAttribute('aria-expanded','false');});};
document.addEventListener('click',ev=>{const t=ev.target.closest&&ev.target.closest('[data-acts]');const open=document.querySelector('.pl-acts-pop:not([hidden]):not(.pl-acts-inl)');
 if(t){ev.preventDefault();ev.stopPropagation();const pop=t.nextElementSibling,was=open===pop;closeActs();if(!was&&pop){pop.hidden=false;t.setAttribute('aria-expanded','true');const r=t.getBoundingClientRect();pop.style.left=Math.max(8,Math.min(r.left,innerWidth-pop.offsetWidth-8))+'px';pop.style.top=Math.min(r.bottom+4,innerHeight-pop.offsetHeight-8)+'px';}return;}
 if(open){if(ev.target.closest('.pl-acts-pop'))setTimeout(closeActs,0);else closeActs();}},true);
window.addEventListener('keydown',ev=>{if(ev.key==='Escape')closeActs();},true);
window.addEventListener('scroll',closeActs,true);})();
