/* Hub pages backed by GUS: Bugs, Team Dependencies, Rotations. Each registers itself with Hub. */
(function(){
'use strict';
const H=window.Hub,{esc,icon,call}=H;
const chipBtn=(attr,val,label,on)=>`<button class="hub-chip${on?' on':''}" ${attr}="${esc(val)}" aria-pressed="${on}">${esc(label)}</button>`;
const loading=el=>{el.innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading from GUS…</div>';};
const failed=(el,e)=>{el.innerHTML=`<div class="empty-state hub-empty"><h3>Could not load from GUS</h3><p>${esc(e.message)}</p></div>`;};
const heading=(ic,tone,title,sub,actions='')=>`<div class="executive-heading"><div><h2>${icon(ic,tone)} ${esc(title)}</h2><p>${esc(sub)}</p></div><div class="heading-actions">${actions}</div></div>`;
const age=d=>{const n=Math.floor((Date.now()-new Date(d))/864e5);return n<1?'today':n+'d';};
const refreshBtn='<button class="button primary" data-refresh title="Reload from GUS"><span data-icon3d="sync" data-tone="blue"></span> Refresh</button>';
const edits={fn:null,bound:new WeakSet()};
// Hub pages share one container: bind the edit listener once and route to the active page.
const bindPage=(el,fn)=>{edits.fn=fn;if(!edits.bound.has(el)){edits.bound.add(el);H.bindEdit(el,(...a)=>edits.fn&&edits.fn(...a));}};
const withIcons=el=>el.querySelectorAll('[data-icon3d]').forEach(n=>{n.outerHTML=icon(n.dataset.icon3d,n.dataset.tone);});

// ── Bugs (Trust Champion–style SLA board) ───────────────────────────────────
let bugTeam='';
const B={pri:new Set(['P0','P1','P2']),closed:false,status:'',who:'',q:'',bugs:[],sla:[],champ:null,members:[],pick:null,sel:'all',pg:1,size:25,seq:0,wk:null,wkSeq:0,trendData:null};
const PCLS=p=>p==='P0'?'rem':p==='P1'?'warn':'add';
const STATES={breached:'Breached',risk:'At risk',warn:'Warning',ok:'Within SLA'};
const inMember=b=>!B.who||(B.who==='none'?!b.assigneeId:b.assigneeId===B.who);
const bugRows=()=>{const q=B.q.toLowerCase();return (B.wk&&B.wk.bugs||B.bugs).filter(b=>inMember(b)&&(!B.status||b.status===B.status)&&(!q||(b.name+' '+b.subject).toLowerCase().includes(q)));};
const remaining=i=>i.remaining==null?'—':i.remaining<0?`${i.remaining.toFixed(1)}d (overdue)`:`${i.remaining.toFixed(1)}d`;
const statusSel=(b,pick)=>`<select class="hub-inline" data-edit="ADM_Work__c" data-id="${esc(b.id)}" data-field="Status__c" data-prev="${esc(b.status)}" data-label="${esc(b.name)} status" aria-label="Status of ${esc(b.name)}">${H.options(pick?pick.workStatus:[],b.status)}</select>`;
const whoSel=b=>`<select class="hub-inline" data-edit="ADM_Work__c" data-type="ref" data-id="${esc(b.id)}" data-field="Assignee__c" data-prev="${esc(b.assigneeId||'')}" data-label="${esc(b.name)} assignee" aria-label="Assignee of ${esc(b.name)}"><option value="">Unassigned</option>${B.members.map(m=>`<option value="${esc(m.id)}"${m.id===b.assigneeId?' selected':''}>${esc(m.name)}</option>`).join('')}${b.assigneeId&&!B.members.some(m=>m.id===b.assigneeId)?`<option value="${esc(b.assigneeId)}" selected>${esc(b.assignee)}</option>`:''}</select>`;
const link=b=>`<a class="bug-link" href="${H.GUS}ADM_Work__c/${esc(b.id)}/view" target="_blank" rel="noopener noreferrer">${esc(b.name)}</a>${H.nudgeBtn(b)}`;
function cardCounts(c){
  const items=c.items.filter(inMember);
  if(c.id==='perdev'){const over=new Set(items.map(i=>i.assigneeId)).size;return {a:over,b:B.who?(over?0:1):c.ok,la:'Over',lb:'OK',items,cls:['breached','ok']};}
  const n=s=>items.filter(i=>i.state===s).length;return {a:n('breached'),b:n('risk')+n('warn'),c:n('ok'),la:'Breached',lb:'At risk',lc:'OK',items,cls:['breached','risk','ok']};
}
/** Pager shared by both bug tables: slices to the current page and renders Prev/Next plus a page-size picker. */
function bugPage(all){const pages=Math.max(1,Math.ceil(all.length/B.size));B.pg=Math.min(Math.max(B.pg,1),pages);return all.slice((B.pg-1)*B.size,B.pg*B.size);}
function bugPager(total){
  if(total<=25)return '';
  const pages=Math.ceil(total/B.size),from=(B.pg-1)*B.size+1,to=Math.min(total,B.pg*B.size);
  return `<div class="tf-pager" role="navigation" aria-label="Bug pages"><span>${from}–${to} of ${total}</span><label>Per page <select class="hub-inline" data-bug-size aria-label="Rows per page">${[25,50,100].map(n=>`<option${n===B.size?' selected':''}>${n}</option>`).join('')}</select></label><button type="button" class="button small" data-bug-page="${B.pg-1}" ${B.pg<=1?'disabled':''}>‹ Prev</button><b>Page ${B.pg} / ${pages}</b><button type="button" class="button small" data-bug-page="${B.pg+1}" ${B.pg>=pages?'disabled':''}>Next ›</button></div>`;
}
function drawTiles(el){
  const tiles=B.sla.map(c=>{const k=cardCounts(c),on=B.sel===c.id;
    const nums=k.c==null?`<span class="sla-n breached"><b>${k.a}</b>${k.la}</span><span class="sla-n ok"><b>${k.b}</b>${k.lb}</span>`:`<span class="sla-n breached"><b>${k.a}</b>${k.la}</span><span class="sla-n risk"><b>${k.b}</b>${k.lb}</span><span class="sla-n ok"><b>${k.c}</b>${k.lc}</span>`;
    return `<button class="sla-tile${on?' on':''}${k.a?' bad':''}" data-sla="${c.id}" aria-pressed="${on}"><strong>${esc(c.label)}</strong><small>${esc(c.note)}</small><span class="sla-nums">${nums}</span></button>`;}).join('')+
    `<div class="sla-tile soon" aria-disabled="true"><strong>Code coverage</strong><small>Aggregate · target 70%</small><span class="sla-nums"><span class="sla-n"><b>—</b>Coming soon</span></span></div>`;
  el.querySelector('#sla-tiles').innerHTML=tiles;
}
/** Server-side-paged tables sort their full row list (not just the visible page): state per table id, headers carry data-hk="id:key". */
const DSORT={},DKEY=(st,cls)=>st&&st.key,SLA_RANK={breached:0,risk:1,warn:2,ok:3};
const dget={
  queue:{sla:b=>SLA_RANK[b.state],priority:b=>b.priority,status:b=>b.status,name:b=>b.name,subject:b=>b.subject,assignee:b=>b.assignee,age:b=>b.age,remaining:b=>b.remaining,urgency:b=>b.urgency},
  bugs:{name:b=>b.name,subject:b=>b.subject,priority:b=>b.priority,status:b=>b.status,assignee:b=>b.assignee,points:b=>b.points,build:b=>b.build,age:b=>b.created?-Date.parse(b.created):null},
  tds:{name:t=>t.name,deliverable:t=>t.deliverable,other:t=>t._o,status:t=>t.status,due:t=>t.deliverBy,build:t=>{const n=parseFloat(t.build);return isNaN(n)?t.build:n;},stories:t=>t.dependentStory||t.providerStory},
  tf:{name:r=>r.name,subject:r=>r.subject,assignee:r=>r.assignee||'',found:r=>r.found,scheduled:r=>r.scheduled,age:r=>r.age,status:r=>r.status}
};
const dsort=(rows,id,kind)=>{const st=DSORT[id];if(!st)return rows;const g=dget[kind][st.key];if(!g)return rows;const d=st.dir==='desc'?-1:1;
  const v=x=>{const y=g(x);return y==null||y===''||(typeof y==='number'&&isNaN(y))?null:typeof y==='number'?y:String(y).toLowerCase();};
  return rows.map((r,i)=>({r,i,v:v(r)})).sort((a,b)=>{if(a.v==null||b.v==null)return a.v==null&&b.v==null?a.i-b.i:a.v==null?1:-1;const c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),undefined,{numeric:true});return d*c||a.i-b.i;}).map(x=>x.r);};
const dth=(id,key,label,cls)=>{const st=DSORT[id],on=st&&st.key===key;return `<th class="hs${on?' hs-on':''}${cls?' '+cls:''}" data-hk="${id}:${key}" tabindex="0" role="columnheader" title="Click to sort"${on?` aria-sort="${st.dir==='desc'?'descending':'ascending'}"`:''}>${label}</th>`;};
document.addEventListener('click',e=>dToggle(e));document.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')dToggle(e);});
function dToggle(e){
  const th=e.target.closest&&e.target.closest('th[data-hk]');if(!th)return;e.preventDefault();
  const [id,key]=th.dataset.hk.split(':'),cur=DSORT[id];DSORT[id]={key,dir:cur&&cur.key===key&&cur.dir==='asc'?'desc':'asc'};
  if(id==='tds'){if(T.data)drawTds(document);return;}
  if(id==='patch'||id==='main'){TF.pg[id]=1;if(TF.data)drawTests(document);}else{B.pg=1;if(document.querySelector('#bug-queue'))drawQueue(document);}
}
function drawQueue(el){
  const host=el.querySelector('#bug-queue'),pr=B.pick?B.pick.priority:['P0','P1','P2','P3','P4'];
  const card=B.sla.find(c=>c.id===B.sel);
  el.querySelector('#bug-allbar').classList.toggle('hidden',!!card);
  if(card){
    const items=dsort(cardCounts(card).items,'queue','queue');
    host.innerHTML=`<div class="filterbar"><div class="epic-toolbar-title"><h2>${esc(card.label)} — Priority Queue <span class="count-pill">${items.length}</span></h2></div><span class="sla-legend"><i class="dot breached"></i>Breached <i class="dot risk"></i>Critical / At Risk <i class="dot warn"></i>Warning <i class="dot ok"></i>Within SLA</span><span class="toolbar-spacer"></span><button class="button small" data-sel="all">Back to all bugs</button></div>
    <div class="table-scroll"><table><thead><tr><th>#</th>${dth('queue','sla','SLA')}${dth('queue','priority','Priority')}${dth('queue','status','GUS status')}${dth('queue','name','Work item')}${dth('queue','subject','Subject')}${dth('queue','assignee','Assignee')}${dth('queue','age','Age (days)','num')}${dth('queue','remaining','Remaining','num')}${dth('queue','urgency','Urgency','num')}</tr></thead><tbody>${items.length?bugPage(items).map((b,n)=>`<tr><td>${(B.pg-1)*B.size+n+1}</td><td><i class="dot ${b.state}" title="${STATES[b.state]}"></i></td><td>${b.priority?`<span class="sp-chip ${PCLS(b.priority)}">${esc(b.priority)}</span>`:'—'}</td><td>${statusSel(b,B.pick)}</td><td>${link(b)}</td><td class="sp-subject">${esc(b.subject)}</td><td>${whoSel(b)}</td><td class="num">${b.age}</td><td class="num ${b.state==='breached'?'late':''}">${remaining(b)}</td><td class="num">${b.urgency}</td></tr>`).join(''):'<tr><td colspan="10"><div class="empty-state hub-empty"><h3>Nothing here</h3><p>No items in this queue.</p></div></td></tr>'}</tbody></table></div>${bugPager(items.length)}`;
    return;
  }
  const rows=dsort(bugRows(),'bugs','bugs');
  const wkBar=B.wk?`<div class="bt-filter" role="status"><span>Bugs <b>${B.wk.kind}</b> in the week of <b>${esc(B.wk.start)}</b> · all priorities and statuses${B.wk.truncated?' · first 500':''}</span><button type="button" class="button small" data-wk-clear>Clear filter</button></div>`:'';
  host.innerHTML=wkBar+`<div class="table-scroll"><table><thead><tr>${dth('bugs','name','Bug')}${dth('bugs','subject','Subject')}${dth('bugs','priority','Priority')}${dth('bugs','status','Status')}${dth('bugs','assignee','Assignee')}${dth('bugs','points','Pts','num')}${dth('bugs','build','Found in')}${dth('bugs','age','Age','num')}</tr></thead><tbody>${rows.length?bugPage(rows).map(b=>`<tr><td>${link(b)}</td><td class="sp-subject">${esc(b.subject)}</td>
  <td><select class="hub-inline" data-edit="ADM_Work__c" data-id="${esc(b.id)}" data-field="Priority__c" data-prev="${esc(b.priority)}" data-label="${esc(b.name)} priority" aria-label="Priority of ${esc(b.name)}">${H.options(pr,b.priority)}</select></td><td>${statusSel(b,B.pick)}</td><td>${whoSel(b)}</td>
  <td class="num"><input class="hub-inline num" type="number" min="0" step="0.5" data-edit="ADM_Work__c" data-type="num" data-id="${esc(b.id)}" data-field="Story_Points__c" data-prev="${b.points==null?'':esc(b.points)}" data-label="${esc(b.name)} points" aria-label="Story points of ${esc(b.name)}" value="${b.points==null?'':esc(b.points)}"></td><td>${esc(b.build)}</td><td class="num">${age(b.created)}</td></tr>`).join(''):`<tr><td colspan="8"><div class="empty-state hub-empty"><h3>No bugs match</h3><p>No ${B.wk?'matching':[...B.pri].join('/')||'selected'} bugs for ${esc(H.team.short)} with these filters.</p></div></td></tr>`}</tbody></table></div>${bugPager(rows.length)}`;
  el.querySelector('#bug-count').textContent=rows.length;el.querySelector('#bug-allbar h2').firstChild.textContent=B.wk?(B.wk.kind==='closed'?'Closed bugs ':'Opened bugs '):'Open bugs ';
  el.querySelector('#bug-counts').innerHTML=['P0','P1','P2'].map(p=>`<span class="sp-chip ${PCLS(p)}">${p} ${B.bugs.filter(b=>b.priority===p&&inMember(b)).length}</span>`).join('');
  const sts=[...new Set(B.bugs.map(b=>b.status))].sort();el.querySelector('#bug-status').innerHTML='<option value="">All statuses</option>'+sts.map(s=>`<option${s===B.status?' selected':''}>${esc(s)}</option>`).join('');
}
function drawChamp(el){
  const c=B.champ&&B.champ.champion;
  el.querySelector('#bug-champ').innerHTML=c?`<span class="champ on" title="Trust Champion">🏆 ${esc(c.name)}</span>`:'<span class="champ">No Trust Champion defined</span>';
  const s=el.querySelector('#bug-champ-set');s.innerHTML='<option value="">Set Trust Champion…</option>'+B.members.map(m=>`<option value="${esc(m.id)}"${c&&c.id===m.id?' selected':''}>${esc(m.name)}</option>`).join('');
}

function drawTrend(el,t){
  const host=el.querySelector('#bug-trend');if(!host)return;
  if(!t||!t.weeks||!t.weeks.length){host.innerHTML='<div class="empty-state hub-empty"><p>Trend unavailable.</p></div>';return;}
  const w=t.weeks,sum=k=>w.reduce((a,x)=>a+x[k],0),op=sum('opened'),cl=sum('closed'),net=op-cl,last=w[w.length-1].backlog,first=w[0].backlog;
  const W=Math.max(560,Math.round(host.clientWidth||760)),Ht=190,L=34,R=38,T=14,Bt=28,iw=W-L-R,ih=Ht-T-Bt,n=w.length,slot=iw/n,bw=Math.min(16,slot/2-3);
  const mx=Math.max(4,...w.map(x=>Math.max(x.opened,x.closed))),mb=Math.max(1,...w.map(x=>x.backlog)),y=v=>T+ih-v/mx*ih,yb=v=>T+ih-v/mb*ih,cx=i=>L+slot*i+slot/2;
  const grid=[0,.5,1].map(f=>`<line x1="${L}" x2="${W-R}" y1="${T+ih-f*ih}" y2="${T+ih-f*ih}" class="bt-g"/><text x="${L-6}" y="${T+ih-f*ih+4}" text-anchor="end" class="bt-ax">${Math.round(mx*f)}</text><text x="${W-R+6}" y="${T+ih-f*ih+4}" class="bt-ax bt-axb">${Math.round(mb*f)}</text>`).join('');
  const hit=(k,x,xx,v,c)=>`<rect x="${xx}" y="${y(v)}" width="${bw}" height="${T+ih-y(v)}" rx="3" class="${c}${B.wk&&B.wk.kind===k&&B.wk.start===x.start?' bt-sel':''}${v?' bt-hit':''}"${v?` data-wk="${x.start}" data-kind="${k}" tabindex="0" role="button" aria-label="Show ${v} bug${v===1?'':'s'} ${k} the week of ${x.start}"`:''}/>`;
  const bars=w.map((x,i)=>`<g><title>Week of ${x.start}: ${x.opened} opened, ${x.closed} closed, backlog ${x.backlog}. Click a bar to list those bugs.</title>${hit('opened',x,cx(i)-bw-1,x.opened,'bt-o')}${hit('closed',x,cx(i)+1,x.closed,'bt-c')}<text x="${cx(i)}" y="${Ht-10}" text-anchor="middle" class="bt-ax">${esc(x.start.slice(5).replace('-','/'))}</text></g>`).join('');
  const line=w.map((x,i)=>`${i?'L':'M'}${cx(i).toFixed(1)} ${yb(x.backlog).toFixed(1)}`).join(' '),dots=w.map((x,i)=>`<circle cx="${cx(i)}" cy="${yb(x.backlog)}" r="3" class="bt-d"/>`).join('');
  const tile=(l,v,c,sub)=>`<div class="bt-tile ${c||''}"><span>${l}</span><b>${v}</b><small>${sub||''}</small></div>`;
  const ob=t.openBy||{};
  host.innerHTML=`<div class="bt-tiles">${tile('Opened',op,'o','12 weeks')}${tile('Closed',cl,'c','12 weeks')}${tile('Net',(net>0?'+':'')+net,net>0?'bad':'good',net>0?'backlog growing':net<0?'backlog shrinking':'flat')}${tile('Open backlog now',t.openNow,'',`${last-first>=0?'+':''}${last-first} vs 12 weeks ago`)}${tile('Open by priority',['P0','P1','P2','P3','P4'].map(p=>`<button type="button" class="bt-p ${PCLS(p)}" data-tp="${p}" title="Show open ${p} bugs">${p} ${ob[p]||0}</button>`).join(''),'wide','')}</div>
  <svg class="bt-svg" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Bugs opened and closed per week with open backlog">${grid}${bars}<path d="${line}" class="bt-l"/>${dots}</svg>
  <div class="bt-legend"><span><i class="bt-o"></i>Opened</span><span><i class="bt-c"></i>Closed</span><span><i class="bt-lg"></i>Open backlog (right axis)</span>${t.truncated?'<span class="note">Counts capped at 2,000 per series.</span>':''}</div>`;
  B.trendData=t;host._bt=t;if(!host._btRs){host._btRs=1;let tm;window.addEventListener('resize',()=>{clearTimeout(tm);tm=setTimeout(()=>{if(host.isConnected&&host._bt&&Math.abs(host.clientWidth-host._btW)>40)drawTrend(el,host._bt);},200);});}host._btW=host.clientWidth;
}
/** Clicking a trend bar lists the bugs opened/closed that week in the table below; clicking it again clears the filter. */
async function pickWeek(el,kind,start){
  if(B.wk&&B.wk.kind===kind&&B.wk.start===start){B.wk=null;B.pg=1;drawQueue(el);drawTrend(el,B.trendData);return;}
  const my=++B.wkSeq;B.sel='all';B.pg=1;B.status='';
  el.querySelector('#bug-queue').innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading bugs from GUS…</div>';
  try{const r=await call('hub-bug-trend-items',{teamId:H.team.Id,kind,start});if(my!==B.wkSeq)return;B.wk=r;}
  catch(e){if(my!==B.wkSeq)return;B.wk=null;window.toast?.('Could not load bugs for that week: '+e.message,true);}
  drawBugs(el);drawTrend(el,B.trendData);el.querySelector('#bug-allbar').scrollIntoView({block:'nearest',behavior:'smooth'});
}
function drawBugs(el){drawTiles(el);drawQueue(el);}
async function loadBugs(el){
  B.wk=null;const my=++B.seq;el.querySelector('#bug-queue').innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading bugs from GUS…</div>';
  try{
    const id=H.team.Id;
    // Draw as each piece arrives: the table needs bugs + members + picklists; SLA tiles and the champion fill in when ready.
    call('hub-bug-trend',{teamId:id}).then(t=>{if(my===B.seq)drawTrend(el,t);},e=>{const h=el.querySelector('#bug-trend');if(h&&my===B.seq)h.innerHTML=`<div class="empty-state hub-empty"><p>Trend unavailable: ${esc(e.message)}</p></div>`;});
    const pSla=call('hub-sla',{teamId:id}).catch(e=>({cards:[],error:e.message})),pChamp=call('hub-champion',{teamId:id}).catch(()=>null);
    const [r,members,pick]=await Promise.all([call('hub-bugs',{teamId:id,priorities:[...B.pri],includeClosed:B.closed}),H.members().catch(()=>[]),H.picklists().catch(()=>null)]);
    if(my!==B.seq)return;B.bugs=r.bugs;B.members=members;B.pick=pick;B.pg=1;
    el.querySelector('#bug-who').innerHTML='<option value="">All members</option><option value="none">Unassigned</option>'+members.map(m=>`<option value="${esc(m.id)}"${m.id===B.who?' selected':''}>${esc(m.name)}</option>`).join('');
    drawBugs(el);
    if(r.truncated)window.toast?.('Showing the first 500 bugs. Narrow the filters.',false);
    pChamp.then(champ=>{if(my!==B.seq)return;B.champ=champ;drawChamp(el);});
    const sla=await pSla;if(my!==B.seq)return;B.sla=sla.cards||[];drawBugs(el);
    if(sla.error)window.toast?.('SLA tiles unavailable: '+sla.error,true);
  }catch(e){if(my===B.seq)el.querySelector('#bug-queue').innerHTML=`<div class="empty-state hub-empty"><h3>Could not load bugs</h3><p>${esc(e.message)}</p></div>`;}
}
H.register({id:'bugs',label:'Bugs',icon:'bug',tone:'rose',desc:'SLA board and open P0–P2 bugs for the team',needsTeam:true,
  stat:home=>home?{big:home.bugs.P0+home.bugs.P1+home.bugs.P2,text:'open P0–P2 bugs',chips:['P0','P1','P2'].map(p=>`<span class="sp-chip ${PCLS(p)}">${p} ${home.bugs[p]}</span>`).join('')}:{text:'Open P0–P2 bugs for the team'},
  render(el){
    el.innerHTML=heading('bug','rose','Bugs',`SLA board for ${H.team.Name}. Click a tile for its priority queue; edit status, assignee, priority and points inline — changes save to GUS immediately.`,refreshBtn)+
    `<section class="table-card"><div class="filterbar bug-head"><label class="hub-field">Team<select class="sp-select" disabled aria-label="Team (set in the top filter)"><option>${esc(H.team.short||H.team.Name)}</option></select></label><label class="hub-field">Member<select id="bug-who" class="sp-select" aria-label="Member filter"><option value="">All members</option></select></label><span class="hub-field">Trust Champion<span id="bug-champ"></span></span><label class="hub-field">Set champion<select id="bug-champ-set" class="sp-select" aria-label="Set Trust Champion"></select></label></div>
    <div id="sla-tiles" class="sla-tiles" role="group" aria-label="SLA tiles"></div></section>
    <section class="table-card bt-card"><div class="filterbar"><div class="epic-toolbar-title"><h2>Bug trend · last 12 weeks</h2></div><span class="note">Opened vs closed per week, with the open backlog</span></div><div id="bug-trend" class="bt-body"><div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading trend…</div></div></section>
    <section class="table-card"><div class="filterbar" id="bug-allbar"><div class="epic-toolbar-title"><h2>Open bugs <span class="count-pill" id="bug-count">0</span></h2></div><div class="hub-chips" aria-label="Priority">${['P0','P1','P2','P3','P4'].map(p=>chipBtn('data-pri',p,p,B.pri.has(p))).join('')}</div><span id="bug-counts" class="sp-chips"></span><span class="toolbar-spacer"></span><select id="bug-status" class="sp-select" aria-label="Status filter"></select><label class="hub-check"><input type="checkbox" id="bug-closed"${B.closed?' checked':''}> Include closed</label><div class="search-box"><svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input id="bug-q" placeholder="Search bugs…" aria-label="Search bugs" value="${esc(B.q)}"></div></div><div id="bug-queue"></div><div class="table-footer"><span>Source: GUS · ADM_Work__c (Bug, Investigation) · ${esc(H.team.Name)} · SLA thresholds and urgency are computed in the dashboard</span></div></section>`;
    if(bugTeam!==H.team.Id){bugTeam=H.team.Id;B.who='';B.status='';B.sel='all';}
    withIcons(el);
    el.onclick=e=>{
      const wc=e.target.closest('[data-wk-clear]');if(wc){B.wk=null;B.pg=1;drawQueue(el);if(B.trendData)drawTrend(el,B.trendData);return;}
      const tp=e.target.closest('[data-tp]');if(tp){B.wk=null;B.sel='all';B.pg=1;B.pri=new Set([tp.dataset.tp]);el.querySelectorAll('[data-pri]').forEach(b=>{const on=B.pri.has(b.dataset.pri);b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});loadBugs(el);el.querySelector('#bug-allbar').scrollIntoView({block:'start',behavior:'smooth'});return;}
      const wb=e.target.closest('[data-wk]');if(wb){pickWeek(el,wb.dataset.kind,wb.dataset.wk);return;}
      const c=e.target.closest('[data-pri]');if(c){B.wk=null;B.pg=1;const p=c.dataset.pri;B.pri.has(p)?B.pri.delete(p):B.pri.add(p);c.classList.toggle('on',B.pri.has(p));c.setAttribute('aria-pressed',String(B.pri.has(p)));loadBugs(el);return;}
      const pgb=e.target.closest('[data-bug-page]');if(pgb&&!pgb.disabled){B.pg=+pgb.dataset.bugPage;drawQueue(el);el.querySelector('#bug-queue').scrollIntoView({block:'start'});return;}
      const t=e.target.closest('[data-sla]');if(t){B.pg=1;B.sel=B.sel===t.dataset.sla?'all':t.dataset.sla;drawBugs(el);return;}
      const s=e.target.closest('[data-sel]');if(s){B.pg=1;B.sel=s.dataset.sel;drawBugs(el);return;}
      if(e.target.closest('[data-refresh]'))loadBugs(el);};
    el.addEventListener('keydown',e=>{const wb=(e.key==='Enter'||e.key===' ')&&e.target.closest&&e.target.closest('[data-wk]');if(wb){e.preventDefault();pickWeek(el,wb.dataset.kind,wb.dataset.wk);}});
    el.addEventListener('change',e=>{if(e.target.matches('[data-bug-size]')){B.size=+e.target.value;B.pg=1;drawQueue(el);}});
    el.querySelector('#bug-closed').onchange=e=>{B.pg=1;B.closed=e.target.checked;loadBugs(el);};
    el.querySelector('#bug-status').onchange=e=>{B.pg=1;B.status=e.target.value;drawQueue(el);};
    el.querySelector('#bug-who').onchange=e=>{B.pg=1;B.who=e.target.value;drawBugs(el);};
    el.querySelector('#bug-q').oninput=e=>{B.pg=1;B.q=e.target.value;drawQueue(el);};
    el.querySelector('#bug-champ-set').onchange=async e=>{const m=B.members.find(x=>x.id===e.target.value);
      try{const r=await call('hub-champion-save',{teamId:H.team.Id,champion:m?{id:m.id,name:m.name}:null,revision:B.champ&&B.champ.revision});B.champ=r;H.bust&&H.bust();drawChamp(el);window.toast?.(m?`Trust Champion set to ${m.name}`:'Trust Champion cleared',false);}
      catch(err){window.toast?.('Could not save Trust Champion: '+err.message,true);drawChamp(el);}};
    bindPage(el,(id,field,val)=>{
      const lists=[B.bugs,...(B.wk?[B.wk.bugs]:[]),...B.sla.map(c=>c.items)];
      for(const l of lists)for(const b of l)if(b.id===id){if(field==='Priority__c')b.priority=val;else if(field==='Status__c')b.status=val;else if(field==='Assignee__c'){b.assigneeId=val;b.assignee=(B.members.find(m=>m.id===val)||{}).name||'';}else if(field==='Story_Points__c')b.points=val;}
      drawTiles(el);if(!B.sla.some(c=>c.id===B.sel)){el.querySelector('#bug-counts').innerHTML=['P0','P1','P2'].map(p=>`<span class="sp-chip ${PCLS(p)}">${p} ${B.bugs.filter(x=>x.priority===p&&inMember(x)).length}</span>`).join('');}});
    loadBugs(el);
  }});

// ── Team dependencies ───────────────────────────────────────────────────────
const T={dir:'outgoing',data:null,pick:null,seq:0,q:'',status:'',team:'',build:'',due:'',group:'',shut:new Set()};
const TD_GROUPS={'':'No grouping',other:'Other team',status:'Status',build:'Target build',due:'Deliver by'};
const todayIso=()=>new Date().toISOString().slice(0,10);
const dueBucket=t=>{if(!t.deliverBy)return 'No date';const d=todayIso();if(t.deliverBy<d)return 'Overdue';const in30=new Date(Date.now()+30*864e5).toISOString().slice(0,10);return t.deliverBy<=in30?'Next 30 days':'Later';};
const tdKey=(t,g)=>g==='other'?(t._o||'—'):g==='status'?(t.status||'—'):g==='build'?(t.build||'No build'):dueBucket(t);
function drawTds(el){
  const all=T.data[T.dir].map(t=>Object.assign({},t,{_o:t[T.dir==='outgoing'?'providerTeam':'dependentTeam']||''})),st=T.pick?T.pick.tdStatus:[];
  const q=T.q.trim().toLowerCase(),d0=todayIso(),in30=new Date(Date.now()+30*864e5).toISOString().slice(0,10);
  const uniq=f=>[...new Set(all.map(f).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
  const teams=uniq(t=>t._o),builds=uniq(t=>t.build).reverse(),stats=uniq(t=>t.status);
  if(T.team&&!teams.includes(T.team))T.team='';if(T.build&&!builds.includes(T.build))T.build='';if(T.status&&!stats.includes(T.status))T.status='';
  let list=all.filter(t=>(!q||[t.name,t.deliverable,t._o,t.dependentStory,t.providerStory,t.status,t.build].join(' ').toLowerCase().includes(q))&&(!T.status||t.status===T.status)&&(!T.team||t._o===T.team)&&(!T.build||t.build===T.build)&&(!T.due||(T.due==='overdue'?t.deliverBy&&t.deliverBy<d0:T.due==='soon'?t.deliverBy&&t.deliverBy>=d0&&t.deliverBy<=in30:!t.deliverBy)));
  const other=T.dir==='outgoing'?'providerTeam':'dependentTeam';
  el.querySelector('#td-tabs').innerHTML=['outgoing','incoming'].map(d=>`<button data-dir="${d}" class="${d===T.dir?'selected':''}" aria-pressed="${d===T.dir}">${d==='outgoing'?'Outgoing':'Incoming'} <span class="count-pill">${T.data[d].length}</span></button>`).join('');
  el.querySelector('#td-hint').textContent=T.dir==='outgoing'?`${H.team.short} depends on these teams to deliver.`:`These teams depend on ${H.team.short} to deliver.`;
  const opt=(arr,cur,all0)=>`<option value="">${all0}</option>`+arr.map(v=>`<option value="${esc(v)}"${v===cur?' selected':''}>${esc(v)}</option>`).join('');
  const fb=el.querySelector('#td-filters');
  if(fb){const act=document.activeElement&&document.activeElement.id==='td-q';
    fb.innerHTML=`<input id="td-q" class="hub-inline" type="search" placeholder="Search TD, deliverable, team, story" aria-label="Search dependencies" value="${esc(T.q)}"><select id="td-fs" class="hub-inline" aria-label="Status">${opt(stats,T.status,'All statuses')}</select><select id="td-ft" class="hub-inline" aria-label="${T.dir==='outgoing'?'Provider':'Dependent'} team">${opt(teams,T.team,T.dir==='outgoing'?'All provider teams':'All dependent teams')}</select><select id="td-fb" class="hub-inline" aria-label="Target build">${opt(builds,T.build,'All builds')}</select><span class="hub-chips" aria-label="Deliver by">${[['overdue','Overdue'],['soon','Next 30 days'],['none','No date']].map(([k,l])=>`<button type="button" class="sp-chip${T.due===k?' on':''}" data-td-due="${k}" aria-pressed="${T.due===k}">${l}</button>`).join('')}</span><label class="td-grp-l">Group by <select id="td-grp" class="hub-inline" aria-label="Group by">${Object.entries(TD_GROUPS).map(([k,l])=>`<option value="${k}"${k===T.group?' selected':''}>${l}</option>`).join('')}</select></label>${T.group?'<button type="button" class="button small" data-td-all="open">Expand all</button><button type="button" class="button small" data-td-all="shut">Collapse all</button>':''}<span class="toolbar-spacer"></span><span class="note" id="td-count">${list.length} of ${all.length}</span>${(T.q||T.status||T.team||T.build||T.due)?'<button type="button" class="button small" data-td-clear>Clear filters</button>':''}`;
    if(act){const i=fb.querySelector('#td-q');i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  const sk=DSORT.tds;if(sk)list=dsort(list,'tds','tds');
  const g=T.group;if(g){const keyed=new Map();list.forEach(t=>{const k=tdKey(t,g);(keyed.get(k)||keyed.set(k,[]).get(k)).push(t);});
    const order=[...keyed.keys()].sort((a,b)=>{if(g==='due'){const o=['Overdue','Next 30 days','Later','No date'];return o.indexOf(a)-o.indexOf(b);}const e=x=>x==='—'||x==='No build';if(e(a)||e(b))return e(a)-e(b);return g==='build'?String(b).localeCompare(String(a),undefined,{numeric:true}):String(a).localeCompare(String(b),undefined,{numeric:true});});
    list=order.map(k=>({k,rows:keyed.get(k)}));}
  const head=el.querySelector('#td-head');if(head)head.innerHTML=`<tr>${dth('tds','name','TD')}${dth('tds','deliverable','Deliverable')}${dth('tds','other',T.dir==='outgoing'?'Provider team':'Other team')}${dth('tds','status','Status')}${dth('tds','due','Deliver by')}${dth('tds','build','Target build')}${dth('tds','stories','Stories')}</tr>`;
  const tbl=el.querySelector('#td-body').closest('table');tbl.classList.add('td-t','nopage');
  if(g){const bar=tbl.closest('.table-scroll')&&tbl.closest('.table-scroll').nextElementSibling;if(bar&&bar.classList.contains('dom-pager'))bar.remove();}
  const row=t=>{const late=t.deliverBy&&t.deliverBy<d0;return `<tr><td><a href="${H.GUS}ADM_Team_Dependency__c/${esc(t.id)}/view" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a></td><td class="sp-subject" title="${esc(t.deliverable)}">${esc(t.deliverable.slice(0,160))}</td><td>${esc(t[other])}</td>
  <td><select class="hub-inline" data-edit="ADM_Team_Dependency__c" data-id="${esc(t.id)}" data-field="Dependency_Status__c" data-prev="${esc(t.status)}" data-label="${esc(t.name)} status" aria-label="Status of ${esc(t.name)}">${H.options(st,t.status)}</select></td>
  <td><input class="hub-inline${late?' late':''}" type="date" data-edit="ADM_Team_Dependency__c" data-type="date" data-id="${esc(t.id)}" data-field="Deliver_By__c" data-prev="${esc(t.deliverBy||'')}" data-label="${esc(t.name)} deliver-by" aria-label="Deliver by for ${esc(t.name)}" value="${esc(t.deliverBy||'')}"></td>
  <td>${esc(t.build)}</td>
  <td>${[[t.dependentStory,t.dependentStoryId],[t.providerStory,t.providerStoryId]].filter(x=>x[0]).map(([n,id])=>id?`<a href="${H.GUS}ADM_Work__c/${esc(id)}/view" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`:esc(n)).join(' → ')}</td></tr>`;};
  const none=T.data[T.dir].length?'No dependencies match':`No open ${T.dir} dependencies`,why=T.data[T.dir].length?'Try clearing the filters or search.':`Nothing outstanding for ${esc(H.team.short)}.`;
  el.querySelector('#td-body').innerHTML=(g?list.length:list.length)?(g?list.map(x=>{const shut=T.shut.has(g+':'+x.k);return `<tr class="td-grp-row"><td colspan="7"><button type="button" class="td-grp-b" data-td-grp="${esc(g+':'+x.k)}" aria-expanded="${!shut}"><span aria-hidden="true">${shut?'▸':'▾'}</span> <b>${esc(x.k)}</b> <span class="count-pill">${x.rows.length}</span></button></td></tr>${shut?'':x.rows.map(row).join('')}`;}).join(''):list.map(row).join('')):`<tr><td colspan="7"><div class="empty-state hub-empty"><h3>${none}</h3><p>${why}</p></div></td></tr>`;
}
async function loadTds(el){
  const my=++T.seq;el.querySelector('#td-body').innerHTML='<tr><td colspan="7" class="hub-loading">Loading dependencies from GUS…</td></tr>';
  try{const [d,p]=await Promise.all([call('hub-tds',{teamId:H.team.Id}),H.picklists().catch(()=>null)]);if(my!==T.seq)return;T.data=d;T.pick=p;drawTds(el);}
  catch(e){if(my===T.seq)el.querySelector('#td-body').innerHTML=`<tr><td colspan="7"><div class="empty-state hub-empty"><h3>Could not load dependencies</h3><p>${esc(e.message)}</p></div></td></tr>`;}
}
H.register({id:'tds',label:'Team Dependencies',icon:'td',tone:'amber',desc:'Incoming and outgoing team dependencies',needsTeam:true,
  stat:home=>home?{big:home.tds.incoming+home.tds.outgoing,text:'open team dependencies',chips:`<span class="sp-chip add">In ${home.tds.incoming}</span><span class="sp-chip warn">Out ${home.tds.outgoing}</span>`}:{text:'Incoming and outgoing team dependencies'},
  render(el){
    el.innerHTML=heading('td','amber','Team Dependencies',`Open TDs for ${H.team.Name}. Edit status and deliver-by date inline; changes save to GUS immediately.`,refreshBtn)+
    `<section class="table-card"><div class="filterbar"><div class="epic-toolbar-title"><h2>Dependencies</h2></div><nav class="sp-tabs" id="td-tabs" aria-label="Direction"></nav><span id="td-hint" class="note"></span></div><div class="filterbar td-filters" id="td-filters"></div><div class="table-scroll td-scroll"><table class="td-t nopage"><thead id="td-head"><tr><th>TD</th><th>Deliverable</th><th>Other team</th><th>Status</th><th>Deliver by</th><th>Target build</th><th>Stories</th></tr></thead><tbody id="td-body"></tbody></table></div><div class="table-footer"><span>Source: GUS · ADM_Team_Dependency__c · ${esc(H.team.Name)}</span></div></section>`;
    withIcons(el);
    el.onclick=e=>{const b=e.target.closest('[data-dir]');if(b&&T.data){T.dir=b.dataset.dir;T.team='';T.status='';T.build='';drawTds(el);}if(e.target.closest('[data-refresh]'))loadTds(el);
      const du=e.target.closest('[data-td-due]');if(du&&T.data){T.due=T.due===du.dataset.tdDue?'':du.dataset.tdDue;drawTds(el);}
      if(e.target.closest('[data-td-clear]')&&T.data){T.q=T.status=T.team=T.build=T.due='';drawTds(el);}
      const ga=e.target.closest('[data-td-all]');if(ga&&T.data){if(ga.dataset.tdAll==='open')T.shut.clear();else el.querySelectorAll('[data-td-grp]').forEach(b=>T.shut.add(b.dataset.tdGrp));drawTds(el);return;}
      const gb=e.target.closest('[data-td-grp]');if(gb&&T.data){const k=gb.dataset.tdGrp;T.shut.has(k)?T.shut.delete(k):T.shut.add(k);drawTds(el);}};
    el.oninput=e=>{if(e.target.id==='td-q'&&T.data){T.q=e.target.value;drawTds(el);}};
    el.onchange=e=>{const id=e.target.id;if(!T.data)return;if(id==='td-fs')T.status=e.target.value;else if(id==='td-ft')T.team=e.target.value;else if(id==='td-fb')T.build=e.target.value;else if(id==='td-grp')T.group=e.target.value;else return;drawTds(el);};
    bindPage(el,(id,field,val)=>{const t=[...(T.data?.outgoing||[]),...(T.data?.incoming||[])].find(x=>x.id===id);if(!t)return;if(field==='Dependency_Status__c')t.status=val;else if(field==='Deliver_By__c')t.deliverBy=val;});
    loadTds(el);
  }});

// ── Test failures (Patch / Main) ────────────────────────────────────────────
const TF={data:null,pick:null,members:[],who:'',q:'',kind:'',pg:{patch:1,main:1},seq:0},TF_PAGE=25;
const tfAll=()=>[...(TF.data?.patch||[]),...(TF.data?.main||[])];
const tfRows=rows=>{const q=TF.q.toLowerCase();return rows.filter(r=>(!TF.who||(TF.who==='none'?!r.assigneeId:r.assigneeId===TF.who))&&(!q||(r.name+' '+r.subject+' '+r.assignee).toLowerCase().includes(q)));};
const build=(b,patch)=>b?`<span class="tf-build ${patch?'patch':'main'}">${esc(b)}</span>`:'—';
function tfPager(cls,total,pg){
  const pages=Math.ceil(total/TF_PAGE);if(pages<2)return '';
  const from=(pg-1)*TF_PAGE+1,to=Math.min(total,pg*TF_PAGE);
  return `<div class="tf-pager" role="navigation" aria-label="${cls} pages"><span>${from}–${to} of ${total}</span><button type="button" class="button small" data-tf-page="${cls}:${pg-1}" ${pg<=1?'disabled':''}>‹ Prev</button><b>Page ${pg} / ${pages}</b><button type="button" class="button small" data-tf-page="${cls}:${pg+1}" ${pg>=pages?'disabled':''}>Next ›</button></div>`;
}
function tfSection(title,cls,desc,all,pick){
  if(!all.length)return '';all=dsort(all,cls,'tf');
  const pages=Math.ceil(all.length/TF_PAGE),pg=TF.pg[cls]=Math.min(Math.max(TF.pg[cls]||1,1),pages),rows=all.slice((pg-1)*TF_PAGE,pg*TF_PAGE);
  return `<section class="tf-section ${cls}"><div class="tf-head"><b>${title}</b><span class="count-pill">${all.length}</span><span>${esc(desc)}</span></div><div class="table-scroll"><table class="tf-table" style="table-layout:fixed;width:100%;min-width:1060px"><colgroup><col style="width:180px"><col><col style="width:150px"><col style="width:90px"><col style="width:100px"><col style="width:90px"><col style="width:150px"></colgroup><thead><tr>${dth(cls,'name','ID')}${dth(cls,'subject','Subject')}${dth(cls,'assignee','Assignee')}${dth(cls,'found','Found in')}${dth(cls,'scheduled','Scheduled')}${dth(cls,'age','Age')}${dth(cls,'status','Status')}</tr></thead><tbody>${rows.map(r=>`<tr><td><a href="${H.GUS}ADM_Work__c/${esc(r.id)}/view" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>${H.nudgeBtn(r)}</td><td class="sp-subject" style="max-width:none;white-space:normal" title="${esc(r.subject)}">${esc(r.subject.slice(0,140))}</td><td>${esc(r.assignee||'Unassigned')}</td><td>${build(r.found,r.found.includes('.'))}</td><td>${build(r.scheduled,r.scheduled.includes('.'))}</td><td class="${r.age>14?'tf-stale':''}">${r.age<1?'today':r.age+' days'}</td><td><select class="hub-inline" style="width:100%;max-width:100%;min-width:0" data-edit="ADM_Work__c" data-id="${esc(r.id)}" data-field="Status__c" data-prev="${esc(r.status)}" data-label="${esc(r.name)} status" aria-label="Status of ${esc(r.name)}">${H.options(pick?pick.workStatus:[],r.status)}</select></td></tr>`).join('')}</tbody></table></div>${tfPager(cls,all.length,pg)}</section>`;
}
function drawTests(el){
  const d=TF.data,patch=TF.kind==='main'?[]:tfRows(d.patch),main=TF.kind==='patch'?[]:tfRows(d.main);
  el.querySelector('#tf-chips').innerHTML=`<button type="button" class="sp-chip rem tf-filter${TF.kind==='patch'?' on':''}" data-tf-kind="patch" aria-pressed="${TF.kind==='patch'}" title="Show only Patch TFs">${d.patch.length} Patch TFs</button><button type="button" class="sp-chip add tf-filter${TF.kind==='main'?' on':''}" data-tf-kind="main" aria-pressed="${TF.kind==='main'}" title="Show only Main TFs">${d.main.length} Main TFs</button>${TF.kind?'<button type="button" class="button small" data-tf-kind="">Show all</button>':''}${d.truncated?'<span class="sp-chip warn">Showing first 500</span>':''}`;
  el.querySelector('#tf-body').innerHTML=(patch.length||main.length)?tfSection('Patch Open TFs','patch','Scheduled for a patch build — fix before the patch ships',patch,TF.pick)+tfSection('Main Open TFs','main','Open on main release, oldest first — don’t let these become patch TFs',main,TF.pick):`<div class="empty-state hub-empty"><h3>No open test failures</h3><p>Nothing matches for ${esc(H.team.short)}.</p></div>`;
}
async function loadTests(el){
  const my=++TF.seq;el.querySelector('#tf-body').innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner" aria-hidden="true"></span> Loading test failures from GUS…</div>';
  try{const [d,p,m]=await Promise.all([call('hub-tests',{teamId:H.team.Id}),H.picklists().catch(()=>null),H.members().catch(()=>[])]);if(my!==TF.seq)return;TF.data=d;TF.pick=p;TF.members=m;
    el.querySelector('#tf-who').innerHTML='<option value="">All assignees</option><option value="none">Unassigned</option>'+m.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');el.querySelector('#tf-who').value=TF.who;drawTests(el);}
  catch(e){if(my===TF.seq)failed(el.querySelector('#tf-body'),e);}
}
H.register({id:'tests',label:'Test Failures',icon:'flask',tone:'rose',desc:'Open test failures: patch first, then main',needsTeam:true,
  render(el){
    el.innerHTML=heading('flask','rose','Test Failures',`Open test failures for ${H.team.Name}. Edit status inline; changes save to GUS immediately.`,refreshBtn)+
    `<section class="table-card"><div class="filterbar"><input id="tf-q" class="hub-inline" placeholder="Search name or subject" aria-label="Search test failures" value="${esc(TF.q)}"><select id="tf-who" class="hub-inline" aria-label="Assignee"></select><span id="tf-chips" class="tf-chips"></span></div><div id="tf-body"></div></section>`;
    withIcons(el);
    el.onclick=e=>{
      if(e.target.closest('[data-refresh]'))return loadTests(el);
      const k=e.target.closest('[data-tf-kind]');if(k&&TF.data){const v=k.dataset.tfKind;TF.kind=TF.kind===v?'':v;TF.pg={patch:1,main:1};return drawTests(el);}
      const g=e.target.closest('[data-tf-page]');if(g&&TF.data){const [c,n]=g.dataset.tfPage.split(':');TF.pg[c]=+n;drawTests(el);el.querySelector('.tf-section.'+c)?.scrollIntoView({block:'start'});}
    };
    H.onEsc('tests',()=>{if(TF.kind){TF.kind='';TF.pg={patch:1,main:1};if(TF.data)drawTests(el);return true;}return false;});
    el.querySelector('#tf-q').oninput=e=>{TF.q=e.target.value;TF.pg={patch:1,main:1};if(TF.data)drawTests(el);};
    el.querySelector('#tf-who').onchange=e=>{TF.who=e.target.value;TF.pg={patch:1,main:1};if(TF.data)drawTests(el);};
    bindPage(el,(id,field,val)=>{const r=tfAll().find(x=>x.id===id);if(r&&field==='Status__c')r.status=val;});
    loadTests(el);
  }});

// ── Rotations ───────────────────────────────────────────────────────────────
const KINDS=[['pd','PD on-call','rotation','violet'],['trusthero','Trust Hero','flag','amber']];
const R={rota:{pd:[],trusthero:[]},revision:null,team:null,members:[]};
const iso=d=>d.toISOString().slice(0,10);
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
/** Parse pasted rota lines such as "Nov 10 - Nov 16: Jane Doe" or "2026-11-10 to 2026-11-16 Jane Doe". */
function parseRota(text){
  const year=new Date().getFullYear(),rows=[];
  for(const line of String(text).split(/\n/)){
    const dates=[];let rest=line.replace(/(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?(?:,?\s*(\d{4}))?|([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?/g,(m,y,mo,d,d2,m2,y2,m3,d3,y3)=>{
      let Y,M,D;if(y){Y=+y;M=+mo;D=+d;}else if(d2){Y=+y2||year;M=MONTHS.indexOf(m2.toLowerCase())+1;D=+d2;}else{Y=+y3||year;M=MONTHS.indexOf(m3.toLowerCase())+1;D=+d3;}
      if(M<1||M>12||D<1||D>31)return m;dates.push(`${Y}-${String(M).padStart(2,'0')}-${String(D).padStart(2,'0')}`);return ' ';});
    const name=rest.replace(/[:\-–—>|•*_~`]+|\bto\b|<@[^>]*\|?|>/gi,' ').replace(/\s+/g,' ').trim();
    if(!dates.length||!name)continue;
    const start=dates[0],end=dates[1]||iso(new Date(new Date(start+'T00:00:00Z').getTime()+6*864e5));
    rows.push({name,start,end:end<start?start:end,backup:''});
  }
  return rows;
}
let rotaChain=Promise.resolve();
function saveRota(el,quiet){return rotaChain=rotaChain.then(()=>doSaveRota(el,quiet));}
async function doSaveRota(el,quiet){
  try{
    const r=await call('hub-rotation-save',{teamId:R.team,rota:R.rota,revision:R.revision});
    R.rota=r.rota;R.revision=r.revision;H.bust&&H.bust();if(!quiet)window.toast?.('Rotation saved to GUS Apps');drawRota(el,true);
  }catch(e){window.toast?.('Could not save rotation: '+e.message,true);loadRota(el);}
}
function shiftRow(kind,r,i){const now=H.currentRota([r]);return `<tr class="${now?'now':''}"><td><input class="hub-inline" list="rota-names" data-rk="${kind}" data-i="${i}" data-f="name" value="${esc(r.name)}" aria-label="Name"></td><td><input class="hub-inline" type="date" data-rk="${kind}" data-i="${i}" data-f="start" value="${esc(r.start)}" aria-label="Start"></td><td><input class="hub-inline" type="date" data-rk="${kind}" data-i="${i}" data-f="end" value="${esc(r.end)}" aria-label="End"></td><td>${now?'<span class="sp-chip ok">On now</span>':''}</td><td><button class="icon-button" data-rdel="${kind}:${i}" aria-label="Remove shift">×</button></td></tr>`;}
function drawRota(el){
  const t=iso(new Date());
  el.querySelector('#rota-cards').innerHTML=KINDS.map(([k,label,ic,tone])=>{
    const rows=R.rota[k],now=H.currentRota(rows),next=rows.find(r=>r.start>t);
    return `<section class="table-card rota-card"><div class="filterbar"><div class="epic-toolbar-title"><h2>${icon(ic,tone)} ${label}</h2></div><span class="toolbar-spacer"></span><button class="button small" data-radd="${k}"><span data-icon3d="plus" data-tone="green"></span> Add shift</button></div>
    <div class="rota-now"><div><span class="hub-eyebrow">On now</span><strong>${now?esc(now.name):'Not set'}</strong><small>${now?`${esc(now.start)} → ${esc(now.end)}`:'No shift covers today'}</small></div><div><span class="hub-eyebrow">Up next</span><strong>${next?esc(next.name):'—'}</strong><small>${next?`${esc(next.start)} → ${esc(next.end)}`:''}</small></div></div>
    <div class="table-scroll"><table><thead><tr><th>Name</th><th>Start</th><th>End</th><th></th><th></th></tr></thead><tbody>${rows.length?rows.map((r,i)=>shiftRow(k,r,i)).join(''):'<tr><td colspan="5"><div class="empty-state hub-empty"><p>No shifts yet. Add a shift or import the rota below.</p></div></td></tr>'}</tbody></table></div></section>`;}).join('');
  el.querySelector('#rota-cards').querySelectorAll('[data-icon3d]').forEach(n=>{n.outerHTML=icon(n.dataset.icon3d,n.dataset.tone);});
  el.querySelector('#rota-names').innerHTML=R.members.map(m=>`<option value="${esc(m.name)}">`).join('');
}
async function loadRota(el){
  el.querySelector('#rota-cards').innerHTML='<div class="hub-loading" role="status"><span class="executive-spinner"></span> Loading rotation…</div>';
  R.team=H.team.Id;
  try{const [r,ms]=await Promise.all([call('hub-rotation',{teamId:R.team}),H.members().catch(()=>[])]);if(R.team!==H.team.Id)return;R.rota=r.rota;R.revision=r.revision;R.members=ms;drawRota(el);}
  catch(e){failed(el.querySelector('#rota-cards'),e);}
}
const PD={team:'',open:new Set(),threads:new Map(),sums:new Map()};
const pdAge=iso=>{const d=Math.floor((Date.now()-new Date(iso))/864e5);return d<1?'today':d===1?'yesterday':d+'d ago';};
const PDCOLS=[['at','Triggered'],['name','Alert'],['kind','Type'],['severity','Sev'],['urgency','Urgency'],['scope','Scope / DC'],['client','Affected client'],['meaning','What it means'],['actions','Action items'],['service','Service'],['replies','Thread']];
PD.sort={key:'at',dir:'desc'};
const SEVRANK={P0:0,P1:1,P2:2,P3:3,P4:4};
function sortPd(list){
  const {key,dir}=PD.sort,d=dir==='desc'?-1:1,v=a=>key==='severity'?(a.severity in SEVRANK?SEVRANK[a.severity]:9):key==='replies'?a.replies||0:String(a[key]||'').toLowerCase(),none=a=>key!=='replies'&&key!=='severity'&&!a[key];
  return [...list].sort((x,y)=>{if(none(x)!==none(y))return none(x)?1:-1;const p=v(x),q=v(y);return (typeof p==='number'?p-q:p.localeCompare(q,undefined,{numeric:true}))*d;});
}
const pdTh=(k,l)=>{const on=PD.sort.key===k;return `<th aria-sort="${on?(PD.sort.dir==='asc'?'ascending':'descending'):'none'}"><button type="button" class="sp-sort${on?' on':''}" data-pdsort="${k}" title="Sort by ${esc(l)}">${esc(l)}</button></th>`;};
const pdWhen=iso=>{const d=new Date(iso);return d.toLocaleDateString([],{month:'short',day:'numeric'})+' '+d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});};
const pdLinkify=t=>esc(t).replace(/(https?:\/\/[^\s<)]+)/g,'<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
function threadRow(ts){
  const t=PD.threads.get(ts);let h;
  if(!t)h='<span class="muted">Loading conversation…</span>';
  else if(t.error)h=`<span class="pd-err">Could not load the thread: ${esc(t.error)}</span>`;
  else h=(t.messages.length?t.messages.map(m=>`<li><div class="pd-m-h"><b>${esc(m.who)}</b>${m.bot?' <span class="pd-bot">app</span>':''}<span class="muted"> · ${esc(pdWhen(m.at))}</span></div><div class="pd-m-t">${pdLinkify(m.text)}</div></li>`).join(''):'<li class="muted">No replies.</li>')+`</ul><a class="pd-open" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">Open thread in Slack ↗</a>`;
  return `<tr class="pd-thread"><td colspan="12">${t&&!t.error?'<ul class="pd-convo">':'<div>'}${h}${t&&!t.error?'':'</div>'}</td></tr>`;
}
async function loadThread(el,ts){
  try{const r=await call('hub-pd-thread',{teamId:PD.team,ts});PD.threads.set(ts,r);}catch(e){PD.threads.set(ts,{error:e.message});}
  if(PD.open.has(ts))drawPd(el);
}
// Hover card: overall summary and next steps of an alert's thread.
let pdTipEl=null,pdTipTimer=0,pdTipFor='';
const pdTipHide=()=>{clearTimeout(pdTipTimer);pdTipFor='';if(pdTipEl){pdTipEl.remove();pdTipEl=null;}};
function pdTipDraw(row,ts){
  if(pdTipFor!==ts||!row.isConnected)return;
  const r=PD.sums.get(ts),el=pdTipEl||(pdTipEl=Object.assign(document.createElement('div'),{className:'pd-tip',role:'tooltip'}));
  let h;
  if(!r)h='<div class="pd-tip-h">Thread summary</div><p class="muted">Summarizing the thread…</p>';
  else if(r.error)h=`<div class="pd-tip-h">Thread summary</div><p class="pd-err">${esc(r.error)}</p>`;
  else h=`<div class="pd-tip-h">Thread summary<span class="muted"> · ${r.replies} repl${r.replies===1?'y':'ies'}${r.lastAt?', last '+esc(pdWhen(r.lastAt))+(r.lastBy?' by '+esc(r.lastBy):''):''}</span></div>${r.summary?`<p>${esc(r.summary)}</p>`:`<p class="muted">${esc(r.note||'No summary available.')}</p>`}${r.next&&r.next.length?`<div class="pd-tip-h">Next steps</div><ol>${r.next.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>`:''}<div class="pd-tip-f">${r.ai?'AI-generated from the Slack thread. ':''}Click the replies to read the full conversation.</div>`;
  el.innerHTML=h;if(!el.isConnected)document.body.appendChild(el);
  const b=row.getBoundingClientRect(),w=Math.min(420,innerWidth-24);el.style.width=w+'px';
  const x=Math.max(12,Math.min(innerWidth-w-12,b.left+80)),hh=el.offsetHeight;let y=b.bottom+6;if(y+hh>innerHeight-12)y=Math.max(12,b.top-hh-6);
  el.style.left=x+'px';el.style.top=y+'px';
}
async function pdTipShow(el,row){
  const ts=row.dataset.pdts;if(!ts||pdTipFor===ts)return;pdTipFor=ts;pdTipDraw(row,ts);
  if(!PD.sums.has(ts)){try{PD.sums.set(ts,await call('hub-pd-summary',{teamId:PD.team,ts}));}catch(e){PD.sums.set(ts,{error:e.message});}}
  pdTipDraw(row,ts);
}
function drawPd(el){
  const r=PD.r,body=el.querySelector('#pd-body');if(!r||!body)return;
    const A=sortPd(r.alerts),by=k=>A.filter(a=>a.kind===k).length,p1=A.filter(a=>/^P[01]$/.test(a.severity)).length,sum=el.querySelector('#pd-sum');
    sum.innerHTML=A.length?`<span class="mchip"><b>${A.length}</b> alerts</span>${p1?`<span class="mchip bk"><b>${p1}</b> P0/P1</span>`:''}${['Availability','Latency','Remediation','Infrastructure','Incident','Alert'].filter(by).map(k=>`<span class="mchip">${k} <b>${by(k)}</b></span>`).join('')}`:'';
    const dt=pdWhen;
    body.innerHTML=A.length?`<div class="table-scroll"><table class="pd-table"><thead><tr>${PDCOLS.map(([k,l])=>pdTh(k,l)).join('')}<th>Links</th></tr></thead><tbody>${A.map(a=>{const dash='<span class="muted">—</span>',lk=(h,t)=>h?`<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${t}</a>`:'';return `<tr data-pdts="${esc(a.ts)}" data-pdrep="${a.replies||0}"><td class="pd-when" title="${esc(new Date(a.at).toLocaleString())}">${esc(dt(a.at))}<span class="muted">${pdAge(a.at)}</span></td><td class="pd-title"><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" title="${esc(a.title)}">${esc(a.name||a.title)}</a></td><td>${esc(a.kind)}</td><td>${a.severity?`<span class="pd-sev ${esc(a.severity.toLowerCase())}">${esc(a.severity)}</span>`:dash}</td><td>${esc(a.urgency)||dash}</td><td class="pd-scope">${esc(a.scope)||dash}</td><td class="pd-scope">${esc(a.client)||dash}</td><td class="pd-txt">${esc(a.meaning)||dash}</td><td class="pd-txt">${esc(a.actions)||dash}</td><td class="pd-svc">${esc((a.service||'').replace(/^GUS:\s*/,''))||dash}</td><td class="pd-thcell">${a.replies?`<button type="button" class="pd-thr-btn" data-pdthr="${esc(a.ts)}" aria-expanded="${PD.open.has(a.ts)}">${a.replies} repl${a.replies>1?'ies':'y'} ${PD.open.has(a.ts)?'▴':'▾'}</button>`:'<span class="muted">No replies</span>'} ${lk(a.slack,'↗')}${a.reviewStarted?' <span class="pd-pir" title="Post-incident review already started">PIR</span>':''}</td><td class="pd-links">${lk(a.url,'PagerDuty')}${a.argus?' · '+lk(a.argus,'Argus'):''}</td></tr>${PD.open.has(a.ts)?threadRow(a.ts):''}`;}).join('')}</tbody></table></div>`:`<div class="empty-state hub-empty"><p>No PagerDuty alerts in the last ${r.days} days.</p></div>`;
}
async function loadPd(el,fresh,quiet){
  const body=el.querySelector('#pd-body'),sub=el.querySelector('#pd-sub');if(!body)return;if(fresh)PD.sums.clear();{const sm=el.querySelector('#pd-sum');if(sm)sm.innerHTML='';}if(PD.team!==H.team.Id){PD.open.clear();PD.threads.clear();PD.sums.clear();}PD.team=H.team.Id;
  try{
    const r=await call('hub-pd-alerts',fresh?{teamId:PD.team,fresh:true}:{teamId:PD.team});if(PD.team!==H.team.Id)return;
    if(!r.configured){body.innerHTML='<div class="empty-state hub-empty"><p>No PagerDuty channel is linked to this team yet.</p></div>';sub.textContent='';return;}
    sub.innerHTML=`Updated ${new Date(r.fetchedAt||Date.now()).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · auto-refreshes every 3 min · Last ${r.days} days · <a href="${esc(r.channel.url)}" target="_blank" rel="noopener noreferrer">${esc(r.channel.name)}</a>`;
    PD.r=r;drawPd(el);
  }catch(e){if(quiet&&PD.r)return;sub.textContent='';body.innerHTML=`<div class="empty-state hub-empty"><p>PagerDuty alerts are unavailable: ${esc(e.message)}</p></div>`;}
}
H.register({id:'rotations',label:'Trust Champion',icon:'rotation',tone:'violet',desc:'PD on-call and Trust Hero rota',needsTeam:true,
  stat:(home,x)=>({big:x&&x.pd?x.pd.name.split(' ')[0]:'—',text:x&&x.th?`PD on-call · Trust Hero ${x.th.name.split(' ')[0]}`:'PD on-call and Trust Hero rota'}),
  render(el){
    el.innerHTML=heading('rotation','violet','Trust Champion — PagerDuty alerts',`PagerDuty alerts for ${H.team.Name}, read from its PagerDuty Slack channel.`,refreshBtn)+
    `<section class="table-card pd-alerts" id="pd-alerts"><div class="filterbar"><div class="epic-toolbar-title"><h2>PagerDuty alerts</h2></div><span class="pd-sub" id="pd-sub"></span></div><div id="pd-sum" class="pd-sum"></div><div id="pd-body" class="pd-body"><div class="hub-loading" role="status"><span class="executive-spinner"></span> Loading alerts…</div></div></section>`;
    withIcons(el);
    el.onmouseover=e=>{const row=e.target.closest&&e.target.closest('tr[data-pdts]');if(!row||+row.dataset.pdrep<1||(e.relatedTarget&&row.contains(e.relatedTarget)))return;clearTimeout(pdTipTimer);pdTipTimer=setTimeout(()=>pdTipShow(el,row),350);};
    el.onmouseout=e=>{const row=e.target.closest&&e.target.closest('tr[data-pdts]');if(!row||(e.relatedTarget&&row.contains(e.relatedTarget)))return;pdTipHide();};
    window.addEventListener('scroll',pdTipHide,{capture:true,passive:true});
    el.onclick=e=>{if(e.target.closest('[data-refresh]')){PD.threads.clear();PD.sums.clear();PD.open.forEach(ts=>loadThread(el,ts));return loadPd(el,true);}
      const th=e.target.closest('[data-pdthr]');if(th){pdTipHide();const ts=th.dataset.pdthr;if(PD.open.has(ts)){PD.open.delete(ts);drawPd(el);}else{PD.open.add(ts);drawPd(el);if(!PD.threads.has(ts))loadThread(el,ts);}return;}const t=e.target.closest('[data-pdsort]');if(t){const k=t.dataset.pdsort;PD.sort=PD.sort.key===k?{key:k,dir:PD.sort.dir==='asc'?'desc':'asc'}:{key:k,dir:k==='at'||k==='replies'?'desc':'asc'};drawPd(el);}};
    loadPd(el);
    clearInterval(PD.timer);PD.timer=setInterval(()=>{if(!el.isConnected){clearInterval(PD.timer);return;}if(!document.hidden&&H.team&&H.team.Id===PD.team)loadPd(el,true,true);},180000);
  }});
H.__parseRota=parseRota;
})();

/* About (r115.5): one-page gist of ReleaseIQ. Static text only, no GUS calls, no people's names. Six uniform sections; every card is icon + title + one short line.
 * References link to the files in the ReleaseIQ Git repo (user request, 7 Dec 2026). */
(function(){
'use strict';
const H=window.Hub;if(!H)return;
const REPO='https://github.com/bkasiraju/Release-Review-Tracker/blob/main/';
const T=n=>window.ReviewIcons&&window.ReviewIcons.tile?window.ReviewIcons.tile(n):H.icon(n);
const card=(ic,title,text,go)=>`<${go?`button type="button" data-go="${go}"`:'div'} class="ab-c">${T(ic)}<span><b>${title}</b><small>${text}</small></span></${go?'button':'div'}>`;
const sec=(ic,title,body,cls='')=>`<section class="ab-s"><h3 class="ab-h">${T(ic)}${title}</h3><div class="ab-g ${cls}">${body}</div></section>`;
const FEATURES=[['plan','Planning','Rank epics, ABL/BTL, capacity in days, Save to GUS.','plan'],['review','Review','Monthly health, updates and Path to Green per epic.','epics'],['v2mom','V2MOM','HRP updates per measure and team; confirm, export.','status'],['slides','Slides','Executive readout decks with PowerPoint download.','xslides'],
  ['sprint','Sprints','Sprint pulse, say/do and daily standup.','sprints'],['td','Dependencies','Incoming and outgoing team dependencies.','tds'],['bug','Bugs · Tests','SLA board, P0–P2 bugs and test failures.','bugs'],['trust','Trust Champion','PD on-call and Trust Hero rota.','rotations']];
const AGENTS=[['review','AI Summary','Done, in progress and risks for 3 months.'],['chron','Monthly drafts','Written from the work items that moved.'],['trust','Suggestions inbox','Hygiene and drift fixes: approve or dismiss.'],
  ['plan','Row hints','Open suggestions on each planner row.'],['agent','Agent skills','Ask, hygiene, onboard, capacity, readout.'],['clock','Daily agents','Hygiene daily, digest weekly, evidence monthly.']];
const PLAN=['Project, Outcome, Theme and Engineer views','Drag to rank; plan order is saved at once','Capacity in days after leave and on-call','Pull from / Save to GUS with a clear diff'];
const REVIEW=['Every release epic with GUS health','Missing-update alerts for the month','AI drafts grounded in GUS evidence','Review, then publish dated updates'];
const ROLES=[['EM','Capacity, overload and health at a glance.'],['PO','Rank, ABL/BTL and outcomes, synced to GUS.'],['Engineer','Your workstreams; updates drafted for you.'],['TPM','Cross-team review, HRP export, exec slides.']];
const PRINCIPLES=[['src','GUS is the source of truth'],['agent','Agents propose, people approve'],['review','Every output shows its evidence']];
const REFS=[['Release Notes','What changed in each build','RELEASE_NOTES.md'],['README','Setup and how it works','README.md'],['Agent skills','Install the six ReleaseIQ skills','agent-skills/README.md'],
  ['Testing','MUST and good-to-have tiers','docs/TESTING.md'],['Rollback','Golden live build restore','ROLLBACK.md'],['Engineering guide','Rules and design notes','AGENTS.md']];
/* About slides (r115.7, user request 7 Dec 2026): the Intro and swimlane slides from docs/slides, built natively as a 2-page deck at the top. Static constants only. */
const LANES=[["Plan", "Shape the release", "#2ee6a6", [["Plan", "#2ee6a6", "Shape the quarter, epic by epic.", "<svg viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"17\" rx=\"3\"/><path d=\"M3 10h18M8 2v4M16 2v4M8 15h3\"/></svg>"], ["Epics", "#7aa7ff", "Projects and workstreams, your order.", "<svg viewBox=\"0 0 24 24\"><path d=\"M12 3 3 8l9 5 9-5z\"/><path d=\"m3 13 9 5 9-5\"/></svg>"], ["ABL / BTL", "#ffb21e", "Above or below the line, GUS too.", "<svg viewBox=\"0 0 24 24\"><path d=\"M3 12h18\"/><path d=\"m8 8 4-4 4 4M8 16l4 4 4-4\"/></svg>"], ["Capacity", "#7aa7ff", "Days per engineer vs the plan.", "<svg viewBox=\"0 0 24 24\"><circle cx=\"9\" cy=\"8\" r=\"3.500\"/><path d=\"M2.500 20c.6-3.500 3-5.500 6.500-5.500s5.900 2 6.500 5.500M17 8v6M14 11h6\"/></svg>"]]], ["Execute", "Deliver, stay in sync", "#1fd0e8", [["Sprints", "#ff6b8b", "Standups and goals, current.", "<svg viewBox=\"0 0 24 24\"><path d=\"M4 12a8 8 0 0 1 14-5.300M20 12a8 8 0 0 1-14 5.300\"/><path d=\"M18 3v4h-4M6 21v-4h4\"/></svg>"], ["Dependencies", "#1fd0e8", "Spot blockers before they bite.", "<svg viewBox=\"0 0 24 24\"><circle cx=\"6\" cy=\"6\" r=\"2.500\"/><circle cx=\"18\" cy=\"18\" r=\"2.500\"/><circle cx=\"18\" cy=\"6\" r=\"2.500\"/><path d=\"M8.500 6h7M6 8.500v3a3 3 0 0 0 3 3h6.500\"/></svg>"], ["GUS Sync", "#ff6b8b", "Instant save, Pull and Retry.", "<svg viewBox=\"0 0 24 24\"><path d=\"M4 8h13l-3-3M20 16H7l3 3\"/></svg>"], ["Teams", "#b78bff", "Each team gets its own space.", "<svg viewBox=\"0 0 24 24\"><circle cx=\"9\" cy=\"8\" r=\"3.500\"/><path d=\"M2.500 20c.6-3.500 3-5.500 6.500-5.500s5.900 2 6.500 5.500\"/><path d=\"M16 5a3 3 0 0 1 0 6M18 14.500c2 .7 3.200 2.500 3.500 5.500\"/></svg>"]]], ["Review", "Monthly health, checked", "#b78bff", [["Review", "#b78bff", "Monthly health, one clear view.", "<svg viewBox=\"0 0 24 24\"><circle cx=\"11\" cy=\"11\" r=\"6\"/><path d=\"m20 20-4.5-4.5M9 11l1.5 1.5L13.500 9.500\"/></svg>"], ["Quality", "#2ee6a6", "Test and bug health at a glance.", "<svg viewBox=\"0 0 24 24\"><path d=\"M12 3 4 6v6c0 5 3.400 8 8 9 4.600-1 8-4 8-9V6z\"/><path d=\"m9 12 2 2 4-4\"/></svg>"], ["Suggestions", "#1fd0e8", "Checks propose, you approve.", "<svg viewBox=\"0 0 24 24\"><path d=\"M4 4h16v12H8l-4 4z\"/><path d=\"m9 10 2 2 4-4\"/></svg>"]]], ["Report", "Tell the story", "#ffb21e", [["AI Slides", "#b78bff", "V1 readout and V2 exec review.", "<svg viewBox=\"0 0 24 24\"><path d=\"m12 3 1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM19 17l.8 2.200L22 20l-2.200.8L19 23l-.8-2.200L16 20l2.200-.8z\"/></svg>"], ["Epic Deck", "#ffb21e", "Goal, epics and workstreams.", "<svg viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M7 9h10M7 13h6M12 17v4M8 21h8\"/></svg>"], ["V2MOM", "#7aa7ff", "Goals tied to measurable results.", "<svg viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"1.500\"/></svg>"]]], ["Improve", "Learn and tighten", "#ff6b8b", [["Agent Skills", "#2ee6a6", "Six read-only skills, one zip.", "<svg viewBox=\"0 0 24 24\"><rect x=\"5\" y=\"7\" width=\"14\" height=\"12\" rx=\"3\"/><path d=\"M12 3v4M9 12h.01M15 12h.01M9 16h6M2 12v3M22 12v3\"/></svg>"], ["Audit", "#ffb21e", "Who changed what, and when.", "<svg viewBox=\"0 0 24 24\"><path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M14 3v5h5M9 13h7M9 17h5\"/></svg>"]]]];
const INTRO=[['#f0606f','#c2303f','⚠','The problem',['Release plans are split across <b>sheets, GUS and slides</b>, and drift apart','Monthly epic updates are <b>manual, late and uneven</b>','Capacity is guessed; <b>over-commitment</b> shows up late','Exec readouts and V2MOM updates are <b>rebuilt by hand</b> every time']],
  ['#3fd08f','#16935f','✦','How ReleaseIQ solves it',['<b>Plan:</b> rank epics and workstreams, ABL/BTL, capacity in days, Save to GUS','<b>Review:</b> AI drafts monthly updates from the work items that moved; you approve and publish','<b>Report:</b> V2MOM → HRP export and executive slides in minutes','<b>Agents:</b> hygiene, GUS drift and nudges land in a Suggestions inbox; nothing changes without a person']],
  ['#5aa2ff','#2c62d8','☁','Where it is hosted',['<b>GUS Apps</b> (internal Salesforce applet), signed in with your GUS session','<b>GUS is the source of truth:</b> epics, work items and updates are read from and written to GUS','Shared plans and drafts in the <b>GUS Apps store</b>','Agent skills run in <b>Claude Code</b>; slides and docs on <b>GitHub Pages</b>']]];
const list=(ic,title,xs)=>`<div class="ab-l">${T(ic)}<div><b>${title}</b><ul>${xs.map(x=>`<li>${x}</li>`).join('')}</ul></div></div>`;
/* Slides 3-6 (user request 7 Dec 2026): the former About sections, one per slide. [icon, title, subtitle, grid class, body] */
const SLIDES=()=>[['home','What it does','Every release workspace in one place','ab-4',FEATURES.map(f=>card(...f)).join('')],
  ['agent','Agentic features','Agents propose, people approve','ab-3',AGENTS.map(f=>card(...f)).join('')],
  ['plan','Planner and Review','Plan the release, then review every epic','ab-2',list('plan','Planner',PLAN)+list('review','Review',REVIEW)],
  ['people','Who it helps','One view for every role','ab-4',ROLES.map(([r,x])=>card('people',r,x)).join('')]];
const TITLES=['What ReleaseIQ is','Plan, Execute, Review, Report, Improve'];
function deck(){
  const more=SLIDES(),N=3+more.length;
  const p1=`<div class="abd-p" data-p="0" role="group" aria-roledescription="slide" aria-label="1 of ${N}: What ReleaseIQ is"><div class="abd-top"><img src="./logo.svg?v=5.0.0-GA-3" alt="" width="54" height="54"><div><h2>ReleaseIQ</h2><small>Every release. Every team. One place.</small></div>
    <div class="abd-pills">${PRINCIPLES.map(([,t])=>`<span>${t}</span>`).join('')}</div></div>
    <p class="abd-lead">ReleaseIQ is the release cockpit for engineering teams: <b>plan the quarter, review every epic each month and report to leadership</b>, straight from GUS, with AI agents that draft and people who approve.</p>
    <div class="abd-cols">${INTRO.map(([a,b,g,h,xs],i)=>`<div class="abd-col" style="--a:${a};--b:${b}"><h3><i aria-hidden="true">${g}</i>${h}</h3><ul>${xs.map(x=>`<li>${x}</li>`).join('')}</ul></div>`).join('')}</div></div>`;
  const p2=`<div class="abd-p" data-p="1" role="group" aria-roledescription="slide" aria-label="2 of ${N}: Plan, Execute, Review, Report, Improve" hidden><div class="abd-lanes">${LANES.map(([n,sub,c,ts],i)=>`<div class="abd-lane" style="--lc:${c}"><div class="abd-lh"><b>${i+1}</b><span>${n}<small>${sub}</small></span></div><div class="abd-lt">${ts.map(([t,tc,em,svg])=>`<div class="abd-t" style="--c:${tc}"><span class="abd-ic" aria-hidden="true">${svg}</span><span><b>${t}</b><small>${em}</small></span></div>`).join('')}</div></div>`).join('')}</div></div>`;
  const rest=more.map(([ic,t,sub,cls,body],n)=>`<div class="abd-p abd-sec" data-p="${n+2}" role="group" aria-roledescription="slide" aria-label="${n+3} of ${N}: ${t}" hidden><div class="abd-sh">${T(ic)}<div><h3>${t}</h3><small>${sub}</small></div></div><div class="ab-g ${cls}">${body}</div></div>`).join('');
  /* Slide 7 (r115.16): the Journey slide (public/journey.html, generated by scripts/build_journey.py), framed on slide 7 only. */
  const lu=`<div class="abd-p abd-lu-p" data-p="${N-1}" role="group" aria-roledescription="slide" aria-label="${N} of ${N}: Every role, every phase" hidden><div class="abd-lu"><iframe class="abd-lu-f" aria-label="Animated journey of each role through Plan, Execute, Review and Report. Keys 1 to 4 pick a role, Space pauses." data-src="./journey.html?v=9.0.0-GA-r115.23"></iframe></div></div>`;
  const names=[...TITLES,...more.map(x=>x[1]),'Every role, every phase'];
  return `<section class="abd" aria-roledescription="carousel" aria-label="ReleaseIQ at a glance" tabindex="0" data-n="${N}"><div class="abd-pages">${p1}${p2}${rest}${lu}</div>
    <nav class="abd-nav"><button type="button" class="abd-b" data-abd="-1" aria-label="Previous slide">‹</button><span class="abd-dots">${names.map((t,i)=>`<button type="button" class="abd-dot${i?'':' on'}" data-abd-go="${i}" aria-label="Slide ${i+1}: ${t}"${i?'':' aria-current="true"'}></button>`).join('')}</span><span class="abd-n" aria-live="polite">1 / ${N}</span><button type="button" class="abd-b" data-abd="1" aria-label="Next slide">›</button><button type="button" class="abd-pres" data-abd-fs aria-pressed="false" title="Present full screen (F)"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V3h4M17 7V3h-4M3 13v4h4M17 13v4h-4"/></svg><span>Present</span></button></nav></section>`;}
function wireDeck(el){const d=el.querySelector('.abd');if(!d)return;let at=0,fs=false;const N=+d.dataset.n||1,pres=d.querySelector('[data-abd-fs]');
  /* Present (r115.16): the deck fills the screen (browser full screen when the frame allows it, otherwise a fixed overlay) and each slide is zoomed to fit. */
  const fit=()=>{d.querySelectorAll('.abd-p').forEach(p=>{p.style.zoom='';});if(!fs)return;const p=d.querySelector(`.abd-p[data-p="${at}"]`);if(!p||p.classList.contains('abd-lu-p'))return;const box=d.querySelector('.abd-pages'),W=box.clientWidth-48,Hh=box.clientHeight-24,w=p.offsetWidth||1,h=p.offsetHeight||1;p.style.zoom=String(Math.max(.5,Math.min(W/w,Hh/h,2.4)));};
  /* slide 7 (r115.16): the Journey slide loads when opened, so it starts from the first role, and unloads when left */
  const anim=()=>{const f=d.querySelector('.abd-lu-f');if(!f)return;if(at===N-1){if(!f.getAttribute('src')){f.onload=()=>{try{if(at===N-1)f.contentWindow.focus();}catch(_){}};f.src=f.dataset.src;}}else if(f.getAttribute('src')){if(document.activeElement===f)d.focus({preventScroll:true});f.removeAttribute('src');}};
  /* keys pressed inside the Journey frame come back as messages: arrows move slides, F presents */
  const onMsg=e=>{const f=d.querySelector('.abd-lu-f');if(!f||e.source!==f.contentWindow||e.origin!==location.origin||!e.data||!e.data.riq)return;const k=e.data.riq;if(k==='ArrowRight'||k==='PageDown')show(at+1);else if(k==='ArrowLeft'||k==='PageUp')show(at-1);else if(k==='Home')show(0);else if(k==='End')show(N-1);else if(k==='f')setFs(!fs);else if(k==='Escape'&&fs)setFs(false);};window.addEventListener('message',onMsg);
  const show=i=>{at=(i+N)%N;d.querySelectorAll('.abd-p').forEach(p=>{p.hidden=+p.dataset.p!==at;});d.querySelectorAll('.abd-dot').forEach((b,k)=>{b.classList.toggle('on',k===at);if(k===at)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});d.querySelector('.abd-n').textContent=(at+1)+' / '+N;anim();requestAnimationFrame(fit);};
  const setFs=on=>{if(on===fs)return;fs=on;d.classList.toggle('abd-fs',on);document.documentElement.classList.toggle('abd-presenting',on);pres.setAttribute('aria-pressed',String(on));pres.title=on?'Exit full screen (Esc)':'Present full screen (F)';pres.querySelector('span').textContent=on?'Exit':'Present';
    try{if(on&&d.requestFullscreen&&!document.fullscreenElement)d.requestFullscreen().catch(()=>{});else if(!on&&document.fullscreenElement===d)document.exitFullscreen().catch(()=>{});}catch(_){}
    if(on)d.focus({preventScroll:true});requestAnimationFrame(fit);};
  const onFsc=()=>{if(fs&&document.fullscreenElement!==d&&!document.fullscreenElement)setFs(false);else requestAnimationFrame(fit);},onRsz=()=>{if(fs)fit();};
  document.addEventListener('fullscreenchange',onFsc);window.addEventListener('resize',onRsz);
  H.onEsc('about',()=>{if(!fs||!d.isConnected)return false;setFs(false);return true;}); // the Hub's page Escape handler runs first, so Esc goes through it
  d.addEventListener('click',e=>{if(e.target.closest('[data-abd-fs]')){setFs(!fs);return;}const b=e.target.closest('[data-abd],[data-abd-go]');if(!b)return;show(b.dataset.abdGo!=null?+b.dataset.abdGo:at+ +b.dataset.abd);});
  d.addEventListener('keydown',e=>{if(e.target.closest('input,textarea,select'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'||(fs&&(e.key==='PageDown'||e.key==='PageUp'))){e.preventDefault();show(at+(e.key==='ArrowRight'||e.key==='PageDown'?1:-1));}else if(e.key==='Home'&&fs){e.preventDefault();show(0);}else if(e.key==='End'&&fs){e.preventDefault();show(N-1);}else if((e.key==='f'||e.key==='F')&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();setFs(!fs);}});
  /* leaving the About page stops the animation and the presentation */
  const mo=new MutationObserver(()=>{if(!d.isConnected){mo.disconnect();window.removeEventListener('message',onMsg);document.removeEventListener('fullscreenchange',onFsc);window.removeEventListener('resize',onRsz);if(fs){fs=false;document.documentElement.classList.remove('abd-presenting');try{if(document.fullscreenElement===d)document.exitFullscreen();}catch(_){}}}});mo.observe(document.body,{childList:true,subtree:true});}
function build(){return `<section class="ab" aria-label="About ReleaseIQ">
  ${deck()}
  ${sec('book','References',REFS.map(([t,x,f])=>`<a class="ab-c ab-ref" href="${REPO}${f}" target="_blank" rel="noopener noreferrer" title="Open ${f} in Git">${T('book')}<span><b>${t} <i aria-hidden="true">↗</i></b><small>${x}</small></span></a>`).join(''),'ab-3')}
</section>`;}
H.register({id:'about',label:'About ReleaseIQ',icon:'stack',tone:'blue',desc:'What ReleaseIQ is, its features and who it helps',needsTeam:false,render(el){el.innerHTML=build();wireDeck(el);}});
})();
