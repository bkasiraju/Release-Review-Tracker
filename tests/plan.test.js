'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plan=require('../backend/plan'),{handleRequest}=require('../backend');
const T='a00B0000000w4ZhIAI',REL='a1EEE00000REL0001A',PROG='a1FEE00000PROG001A',ENG='005EE00000ENG0001A';
const mkStore=()=>{const mem={};let n=0;return {shared:true,mem,async get(t,id){return mem[id]||null;},async put(t,id,v,exp){const cur=mem[id];if(exp!==undefined&&(cur?.revision??null)!==exp)throw Error('This record changed. Reload and try again.');mem[id]={...v,revision:'r'+(++n),updatedAt:'now'};return mem[id];}};};
const draft=()=>({window:{start:'2026-11-16',end:'2027-01-29'},people:{[ENG]:{name:'Ann',leave:3,holiday:2}},
  projects:[{id:'p1',name:'M1: Baseline',programId:PROG,programName:'Program A',theme:'M1'}],
  epics:[{id:'e1',projectId:'p1',name:'ABL epic',theme:'Reliability',line:'ABL',priority:2,releaseId:REL,releaseName:'MQ 266',workstreams:[{id:'w1',name:'API',engId:ENG,engName:'Ann',days:6.5},{id:'w2',name:'Tests',engId:ENG,engName:'Ann',days:3}]},
         {id:'e2',projectId:'p1',name:'BTL epic',theme:'Reliability',line:'BTL',workstreams:[{id:'w3',name:'x',days:4}]}]});
const sfMock=(log,opts={})=>({async query(q){log.push(['q',q]);if(/FROM ADM_Planned_Release__c/.test(q))return {records:[{Id:REL}]};if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};if(/FROM PPM_Program__c/.test(q))return {records:/HRP - 268/.test(q)?[]:[{Id:PROG,Name:'MQ - 268'}]};if(/FROM PPM_Project__c WHERE Id = 'a1PEE00000PRJ0001A' AND Program__c (=|IN \() ?'/.test(q)&&q.includes(PROG))return {records:[{Id:'a1PEE00000PRJ0001A'}]};return {records:[]};},
  async create(o,f){log.push(['c',o,f]);if(opts.failEpic&&o==='ADM_Epic__c')return {success:false,errors:['BAD']};return {success:true,id:o==='PPM_Project__c'?'a1PEE00000PRJ0001A':'a0XEE00000EPC0001A'};},
  async update(o,id,f){log.push(['u',o,id,f]);return {success:true};}});
test('plan is cleaned: bad ids, negative days and oversize text are dropped',()=>{
  const c=plan.cleanPlan({people:{"x' OR 1":{leave:5},[ENG]:{leave:-2,holiday:'3'}},epics:[{name:'a'.repeat(400),line:'zzz',releaseId:'bad id',workstreams:[{days:-4,engId:'nope'}]}]});
  assert.deepEqual(Object.keys(c.people),[ENG]);assert.equal(c.people[ENG].leave,0);assert.equal(c.people[ENG].holiday,3);assert.equal(c.people[ENG].oncall,0);assert.equal(plan.cleanPlan({people:{[ENG]:{oncall:'4.5'}}}).people[ENG].oncall,4.5);
  assert.equal(c.epics[0].name.length,255);assert.equal(c.epics[0].line,'BTL');assert.equal(c.epics[0].releaseId,'');assert.equal(c.epics[0].workstreams[0].days,0);assert.equal(c.epics[0].workstreams[0].engId,'');
});
test('an epic keeps every one of its GUS stories as workstreams (more than 40), so Pull from GUS does not list them again',()=>{
  const ws=Array.from({length:46},(_,i)=>({id:'w'+i,name:'Story '+i,storyId:'a07EE00002tM'+String(i).padStart(3,'0')+'AAA',days:1}));
  const c=plan.cleanPlan({epics:[{id:'e1',name:'KTLO',workstreams:ws}]});
  assert.equal(c.epics[0].workstreams.length,46);assert.equal(c.epics[0].workstreams[45].storyId,'a07EE00002tM045AAA');
});
test('no workstream is ever dropped: an epic with 2500 workstreams keeps all of them (user, 8 Dec 2026)',()=>{
  const ws=Array.from({length:2500},(_,i)=>({id:'w'+i,name:'WS '+i,days:1}));
  const c=plan.cleanPlan({epics:[{id:'e1',name:'Big',workstreams:ws}]});
  assert.equal(c.epics[0].workstreams.length,2500);assert.equal(c.epics[0].workstreams[2499].name,'WS 2499');
});
test('plan round-trips through the handler per team and rejects stale revisions',async()=>{
  const store=mkStore(),ctx=(b)=>({request:{body:b},sf:{},gus:{},store});
  const s1=await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));assert.equal(s1.ok,true);
  const g=await handleRequest(ctx({action:'plan-get',teamId:T}));assert.equal(g.payload.plan.epics.length,2);
  const stale=await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));assert.equal(stale.ok,false);
  assert.equal((await handleRequest(ctx({action:'plan-get',teamId:'bad id'}))).ok,false);
});
test('review only covers ABL epics and reports blockers',()=>{
  const d=plan.cleanPlan(draft());const r=plan.review(d,new Set([REL]),{id:PROG,name:'MQ - 268'});
  assert.equal(r.items.length,1);assert.equal(r.skipped,1);assert.equal(r.items[0].effort,9.5);assert.deepEqual(r.blockers,[]);
  d.epics[0].releaseId='';d.epics[0].workstreams.forEach(w=>w.days=0);
  {const rv=plan.review(d,new Set([REL]),{id:PROG,name:'MQ - 268'});assert.deepEqual(rv.blockers,[]);assert.equal(rv.items[0].warnings.length,2);} // missing release / effort no longer block saving
  assert.match(plan.review(plan.cleanPlan(draft()),new Set([REL]),null).blockers[0].problems[0],/No “268” program/);
});
test('commit creates project then epic for ABL only, saves effort, and stores GUS ids so a retry updates',async()=>{
  const store=mkStore(),log=[];await plan.savePlan(store,T,draft(),null);
  const pre=await plan.commitPlan(sfMock(log),store,T,false);assert.equal(pre.preview.items.length,1);assert.equal(log.filter(x=>x[0]!=='q').length,0);
  const r=await plan.commitPlan(sfMock(log),store,T,true);assert.equal(r.failed,0);
  const writes=log.filter(x=>x[0]==='c');assert.deepEqual(writes.map(w=>w[1]),['PPM_Project__c','ADM_Epic__c']);
  assert.deepEqual(writes[0][2],{Name:'M1: Baseline',Program__c:PROG});
  const {Description__c:desc,...core}=writes[1][2];
  assert.deepEqual(core,{Name:'ABL epic',Team__c:T,Project__c:'a1PEE00000PRJ0001A',Planned_Release__c:REL,Planned_Story_Points__c:9.5,Priority__c:2});
  assert.match(desc,/Workstreams:/);assert.match(desc,/Planned release:<\/b> /);
  const saved=(await plan.getPlan(store,T)).plan;assert.equal(saved.epics[0].gusId,'a0XEE00000EPC0001A');assert.equal(saved.epics[1].gusId,'');assert.equal(saved.projects[0].gusId,'a1PEE00000PRJ0001A');
  const log2=[];await plan.commitPlan(sfMock(log2),store,T,true);assert.equal(log2.filter(x=>x[0]==='c').length,0);assert.equal(log2.filter(x=>x[0]==='u').length,0);
});
test('BTL epics are untagged from their GUS planned release and tagged again when ABL (dashboard keeps the release)',async()=>{
  const store=mkStore();await plan.savePlan(store,T,draft(),null);await plan.commitPlan(sfMock([]),store,T,true,true,true);
  const flip=async line=>{const cur=await plan.getPlan(store,T),pl=cur.plan;pl.epics[0].line=line;pl.epics[0].workstreams.forEach(w=>{w.line=line;});await plan.savePlan(store,T,pl,cur.revision);
    const log=[];await plan.commitPlan(sfMock(log),store,T,true,true,true);return log.filter(x=>x[0]==='u'&&x[1]==='ADM_Epic__c'&&x[2]==='a0XEE00000EPC0001A').map(x=>x[3]);};
  const off=await flip('BTL');assert.ok(off.length&&off.every(f=>'Planned_Release__c' in f?f.Planned_Release__c===null:true)&&off.some(f=>f.Planned_Release__c===null),JSON.stringify(off));
  assert.equal((await plan.getPlan(store,T)).plan.epics[0].releaseId,REL,'the dashboard keeps the release');
  const on=await flip('ABL');assert.ok(on.some(f=>f.Planned_Release__c===REL),JSON.stringify(on));
});
test('Save to GUS without BTL epics still removes a BTL epic from its GUS planned release, and only when GUS still has it',async()=>{
  const store=mkStore();await plan.savePlan(store,T,draft(),null);await plan.commitPlan(sfMock([]),store,T,true,true,true);
  const cur=await plan.getPlan(store,T),pl=cur.plan;pl.epics[0].line='BTL';pl.epics[0].workstreams.forEach(w=>{w.line='BTL';});await plan.savePlan(store,T,pl,cur.revision);
  const live=rel=>{const m=sfMock([]),q=m.query;m.query=async s=>/Planned_Release__r.Name, Planned_Story_Points__c[^]*FROM ADM_Epic__c WHERE Id IN/.test(s)?{records:[{Id:'a0XEE00000EPC0001A',Planned_Release__c:rel,Planned_Release__r:rel?{Name:'MQ 268'}:null}]}:q(s);return m;};
  const pre=await plan.commitPlan(live(REL),store,T,false,false);const it=pre.preview.items.find(i=>i.untag);assert.deepEqual(it.workstreams,[],'the review dialog lists workstreams for every item');
  assert.ok(it&&/removed from planned release MQ 268/.test(it.delta[0]),JSON.stringify(pre.preview.items));
  const m=live(REL),log=[];m.update=async(o,id,f)=>{log.push([o,id,f]);return {success:true};};
  const r=await plan.commitPlan(m,store,T,true,false,true);assert.equal(r.failed,0);
  assert.ok(log.length&&log.every(x=>x[0]==='ADM_Epic__c'&&JSON.stringify(x[2])==='{"Planned_Release__c":null}'),'only the release is cleared; nothing else of a BTL epic is written: '+JSON.stringify(log));
  assert.ok(!(await plan.commitPlan(live(null),store,T,false,false)).preview.items.some(i=>i.untag),'already out of the release: nothing to do');
});
test('commit refuses blocked plans and a failed epic leaves no id so it can be retried',async()=>{
  const store=mkStore(),bad=draft();bad.epics[0].name='';await plan.savePlan(store,T,bad,null);
  await assert.rejects(()=>plan.commitPlan(sfMock([]),store,T,true),/Fix 1 epic/);
  const store2=mkStore();await plan.savePlan(store2,T,draft(),null);
  const r=await plan.commitPlan(sfMock([],{failEpic:true}),store2,T,true);assert.equal(r.failed,1);assert.equal((await plan.getPlan(store2,T)).plan.epics[0].gusId,'');
  assert.equal((await plan.getPlan(store2,T)).plan.projects[0].gusId,'a1PEE00000PRJ0001A'); // created project is remembered so the retry reuses it
});
test('default team preference is kept per user in the settings journal',async()=>{
  const store=mkStore(),{handleRequest}=require('../backend'),sf={userId:'005EE00000USER001A',async query(){return {records:[]};}};
  const call=b=>handleRequest({request:{body:b},sf,gus:{},store});
  assert.equal((await call({action:'pref-get'})).payload.defaultTeam,null);
  assert.equal((await call({action:'pref-set',defaultTeam:T})).ok,true);
  assert.equal((await call({action:'pref-get'})).payload.defaultTeam,T);
  assert.equal((await call({action:'pref-set',defaultTeam:null})).ok,true);
  assert.equal((await call({action:'pref-get'})).payload.defaultTeam,null);
  assert.equal((await call({action:'pref-set',defaultTeam:"x' OR 1"})).ok,false);
  // default planner view: saved on its own, never wipes the default team (and the team never wipes the view)
  assert.equal((await call({action:'pref-set',defaultTeam:T})).ok,true);
  assert.equal((await call({action:'pref-set',planView:{group:'outcome',ogrp:'projects',elabel:'theme'}})).ok,true);
  let p=(await call({action:'pref-get'})).payload;assert.equal(p.defaultTeam,T);assert.deepEqual(p.planView,{group:'outcome',ogrp:'projects',elabel:'theme'});
  assert.equal((await call({action:'pref-set',defaultTeam:null})).ok,true);
  assert.deepEqual((await call({action:'pref-get'})).payload.planView,{group:'outcome',ogrp:'projects',elabel:'theme'});
  assert.equal((await call({action:'pref-set',planView:{group:'theme<script>'}})).ok,false);
  assert.equal((await call({action:'pref-set',planView:null})).ok,true);
  p=(await call({action:'pref-get'})).payload;assert.equal(p.planView,null);
  // r115.44 (user, 22 Dec 2026): Product Tag per team is this user's own saved setting; one team is saved at a time and merged (review r115.44), other settings kept
  const A='a1Bxx0000000002AAA',B='a1Bxx0000000001AAA',TM='0TEEE0000000001',TM2='0TEEE0000000002';
  assert.deepEqual((await call({action:'pref-get'})).payload.tags,{});
  assert.equal((await call({action:'pref-set',defaultTeam:T})).ok,true);assert.equal((await call({action:'pref-set',planView:{group:'theme'}})).ok,true);
  assert.equal((await call({action:'pref-set',tagTeam:TM,tag:A+','+B+','+A})).ok,true);
  assert.equal((await call({action:'pref-set',tagTeam:TM2,tag:A})).ok,true);
  p=(await call({action:'pref-get'})).payload;assert.deepEqual(p.tags,{[TM]:B+','+A,[TM2]:A},'sorted, deduplicated, and a second team is merged in, never replacing the first');assert.equal(p.defaultTeam,T);assert.deepEqual(p.planView,{group:'theme'});
  assert.equal((await call({action:'pref-set',tagTeam:TM2,tag:''})).ok,true);
  assert.deepEqual((await call({action:'pref-get'})).payload.tags,{[TM]:B+','+A},'clearing one team keeps the others');
  assert.equal((await call({action:'pref-set',defaultTeam:null})).ok,true);assert.equal((await call({action:'pref-set',planView:null})).ok,true);
  assert.deepEqual((await call({action:'pref-get'})).payload.tags,{[TM]:B+','+A},'other settings never wipe the tags');
  for(const [tm,tg] of [[TM,"x' OR 1"],['bad key',A],[TM+'AAA',A],[TM,Array(21).fill(0).map((_,i)=>'a1Bxx00000000'+String(i).padStart(2,'0')+'AAA').join(',')]])
    assert.equal((await call({action:'pref-set',tagTeam:tm,tag:tg})).ok,false,'refused: '+JSON.stringify([tm,tg]).slice(0,60));
  assert.deepEqual((await call({action:'pref-get'})).payload.tags,{[TM]:B+','+A},'a refused save changes nothing');
  // two tabs saving at once: a revision clash is retried on a fresh read, so neither team is lost
  await Promise.all([call({action:'pref-set',tagTeam:TM2,tag:B}),call({action:'pref-set',tagTeam:'0TEEE0000000003',tag:A})]);
  assert.deepEqual((await call({action:'pref-get'})).payload.tags,{[TM]:B+','+A,[TM2]:B,'0TEEE0000000003':A},'parallel saves for two teams both land');
});

test('cleanPlan keeps workstream priority', () => {
  const c = require('../backend/plan.js').cleanPlan;
  const out = c({ epics: [{ id: 'e1', projectId: 'p1', workstreams: [{ id: 'w1', priority: 2 }, { id: 'w2', priority: '' }] }] });
  assert.equal(out.epics[0].workstreams[0].priority, 2);
  assert.equal(out.epics[0].workstreams[1].priority, null);
});

test('cleanPlan keeps sheet-parity fields and rejects non-http docs', () => {
  const c = require('../backend/plan.js').cleanPlan;
  const o = c({ epics: [{ id: 'e1', projectId: 'p1', theme: 'Feature GA', hrp: '5.5', v2mom: '5.5.2', estimate: 35, status: 'In Progress', doc: 'javascript:alert(1)', owners: [], workstreams: [{ id: 'w1', status: 'Bogus', engIds: [] }] }] }).epics[0];
  assert.equal(o.theme, 'Feature GA'); assert.equal(o.v2mom, '5.5.2'); assert.equal(o.estimate, 35);
  assert.equal(o.status, 'In Progress'); assert.equal(o.doc, ''); assert.equal(o.workstreams[0].status, '');
});

test('review includes below-the-line epics only when asked', () => {
  const { review } = require('../backend/plan.js');
  const plan = { projects: [{ id: 'p1', name: 'M1: X', gusId: '' }], epics: [
    { id: 'e1', projectId: 'p1', name: 'A', line: 'ABL', workstreams: [{ days: 1 }] },
    { id: 'e2', projectId: 'p1', name: 'B', line: 'BTL', workstreams: [{ days: 1 }] }] };
  assert.equal(review(plan, null, { id: 'x', name: 'P' }, false).items.length, 1);
  const all = review(plan, null, { id: 'x', name: 'P' }, true);
  assert.equal(all.items.length, 2); assert.equal(all.skipped, 0);
});
test('incremental saves send only deltas and never duplicate epics',async()=>{
  const store=mkStore(),log=[],sf=()=>sfMock(log),writes=()=>log.filter(x=>x[0]==='c'||x[0]==='u');
  await plan.savePlan(store,T,draft(),null);
  // 1. first full save creates project + epic
  let r=await plan.commitPlan(sf(),store,T,true);assert.equal(writes().length,2);
  // 2. immediate re-save with no edits: nothing is sent
  log.length=0;let pre=await plan.commitPlan(sf(),store,T,false);assert.equal(pre.preview.items[0].action,'unchanged');assert.deepEqual(pre.preview.counts,{create:0,update:0,unchanged:1});
  r=await plan.commitPlan(sf(),store,T,true);assert.equal(writes().length,0);assert.equal(r.results[0].skipped,true);
  // 3. new workstream on a saved epic: one update (effort grows), no create
  let g=await plan.getPlan(store,T),p=g.plan;p.epics[0].workstreams.push({id:'w9',name:'Docs',days:3,engIds:[],engNames:[]});await plan.savePlan(store,T,p,g.revision);
  log.length=0;pre=await plan.commitPlan(sf(),store,T,false);const it=pre.preview.items[0];assert.equal(it.action,'update');assert.deepEqual(it.workstreams.map(w=>w.flag),['unchanged','unchanged','new']);assert.match(it.delta[0],/New workstream: Docs/);
  r=await plan.commitPlan(sf(),store,T,true);assert.equal(log.filter(x=>x[0]==='c').length,0);const u=log.filter(x=>x[0]==='u');assert.equal(u.length,1);assert.equal(u[0][3].Planned_Story_Points__c,12.5);
  // 4. and again: nothing
  log.length=0;await plan.commitPlan(sf(),store,T,true);assert.equal(writes().length,0);
  // 5. changed days on one workstream: update only
  g=await plan.getPlan(store,T);p=g.plan;p.epics[0].workstreams[0].days=8;await plan.savePlan(store,T,p,g.revision);
  log.length=0;pre=await plan.commitPlan(sf(),store,T,false);assert.deepEqual(pre.preview.items[0].workstreams.map(w=>w.flag),['changed','unchanged','unchanged']);await plan.commitPlan(sf(),store,T,true);assert.equal(log.filter(x=>x[0]==='u').length,1);assert.equal(log.filter(x=>x[0]==='c').length,0);
  // 6. new epic alongside an unchanged one: only the new epic is created
  g=await plan.getPlan(store,T);p=g.plan;p.epics.push({id:'e5',projectId:'p1',name:'Second epic',theme:'Reliability',line:'ABL',releaseId:REL,releaseName:'MQ 266',workstreams:[{id:'w5',name:'A',days:2}]});await plan.savePlan(store,T,p,g.revision);
  log.length=0;await plan.commitPlan(sf(),store,T,true);assert.deepEqual(writes().map(w=>w[0]+w[1]),['cADM_Epic__c']);
  // 7. a BTL workstream is not part of the ABL save, so adding one is not a delta
  g=await plan.getPlan(store,T);p=g.plan;p.epics[0].workstreams.push({id:'w6',name:'Later',days:5,line:'BTL'});await plan.savePlan(store,T,p,g.revision);
  log.length=0;await plan.commitPlan(sf(),store,T,true);assert.equal(writes().length,0);
  // 8. two unsaved epics with the same name are blocked rather than linked to one GUS epic
  const d=plan.cleanPlan(draft());d.epics.push({...d.epics[0],id:'e7'});{const rv=plan.review(d,new Set([REL]),{id:PROG,name:'x'});assert.match(rv.items[0].warnings.join(' '),/same name/);}
});
test('createProject / createEpic write the mandatory GUS fields and reuse duplicates',async()=>{
  const log=[],sf=sfMock(log);
  const p=await plan.createProject(sf,T,{name:'M9: New',method:'Method X'});
  assert.equal(p.created,true);assert.equal(p.programId,PROG);
  assert.deepEqual(log.find(x=>x[0]==='c'&&x[1]==='PPM_Project__c')[2],{Name:'M9: New',Program__c:PROG,V2MOM_Method__c:'Method X'});
  const e=await plan.createEpic(sf,T,{name:'Epic A',releaseId:REL,effort:5,leadId:ENG,priority:0,project:{gusId:'a1PEE00000PRJ0001A'}});
  assert.equal(e.created,true);
  const f=log.find(x=>x[0]==='c'&&x[1]==='ADM_Epic__c')[2];
  assert.equal(f.Team__c,T);assert.equal(f.Project__c,'a1PEE00000PRJ0001A');assert.equal(f.Planned_Release__c,REL);assert.equal(f.Development_Lead__c,ENG);assert.equal(f.OwnerId,ENG);assert.equal(f.Planned_Story_Points__c,5);
  await assert.rejects(plan.createEpic(sf,T,{name:'E',leadId:ENG,priority:0,releaseId:REL,project:{gusId:'a1PEE00000OTHER01A'}}),/not in this team's program/);   // another team's project is never used
  await assert.rejects(plan.createProject(sf,T,{name:'M8: Elsewhere',programName:'Other Team - 268'}),/Only this team's program/);   // new projects are only created in the team's own program
  await assert.rejects(plan.createEpic(sf,T,{name:'E',releaseId:REL,project:{gusId:'a1PEE00000PRJ0001A'}}),/development lead/);
  await assert.rejects(plan.createEpic(sf,T,{name:'E',leadId:ENG,releaseId:REL,project:{gusId:'a1PEE00000PRJ0001A'}}),/priority/);
  await assert.rejects(plan.createEpic(sf,T,{name:'',releaseId:REL,project:{gusId:'a1PEE00000PRJ0001A'}}),/epic name/);
  const l2=[],e2=await plan.createEpic(sfMock(l2),T,{name:'No release',leadId:ENG,priority:0,releaseId:'',project:{gusId:'a1PEE00000PRJ0001A'}});
  assert.equal(e2.created,true);assert.equal('Planned_Release__c' in l2.find(x=>x[0]==='c'&&x[1]==='ADM_Epic__c')[2],false);
  await assert.rejects(plan.createEpic(sf,T,{name:'x'.repeat(81),leadId:ENG,releaseId:REL,project:{gusId:'a1PEE00000PRJ0001A'}}),/at most 80/);
  await assert.rejects(plan.createEpic(sf,T,{name:'E',leadId:ENG,releaseId:'a1EEE00000OTHER01A',project:{gusId:'a1PEE00000PRJ0001A'}}),/planned releases/);
  await assert.rejects(plan.createEpic(sfMock([],{failEpic:true}),T,{name:'E2',leadId:ENG,priority:0,releaseId:REL,project:{gusId:'a1PEE00000PRJ0001A'}}),/rejected the epic/);
});
test('syncEpics writes grid edits to GUS epics of this team only and reports failures',async()=>{
  const log=[],base=sfMock(log),sf={...base,async query(q){if(/FROM ADM_Epic__c/.test(q))return {records:/a0XEE00000EPC0001A/.test(q)?[{Id:'a0XEE00000EPC0001A'}]:[]};return base.query(q);}};
  const r=await plan.syncEpics(sf,T,[{gusId:'a0XEE00000EPC0001A',name:'Renamed',leadId:ENG,releaseId:'',effort:7.5},{gusId:'a0XEE00000OTHER01',name:'x'},{gusId:'a0XEE00000EPC0001A',name:'y'.repeat(81)}]);
  assert.deepEqual(r.results.map(x=>x.ok),[true,false,false]);
  assert.deepEqual(log.find(x=>x[0]==='u'&&x[1]==='ADM_Epic__c')[3],{Name:'Renamed',Development_Lead__c:ENG,OwnerId:ENG,Planned_Release__c:null,Planned_Story_Points__c:7.5});
  assert.match(r.results[1].err,/does not belong/);assert.match(r.results[2].err,/at most 80/);
});

test('syncEpics moves an epic to an existing GUS project (any program); refreshEpics reads current GUS values',async()=>{
  const PJ='a1PEE00000PRJ0001A',BAD='a1PEE00000PRJ0002A',EP='a0XEE00000EPC0001A',upd=[];
  const sf={async query(q){
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
      if(/FROM PPM_Program__c/.test(q))return {records:[{Id:'a1QEE00000PRG0001A',Name:'MQ - 2026 Q4'}]};
      if(/FROM PPM_Project__c/.test(q))return {records:q.includes(PJ)?[{Id:PJ}]:[]};
      if(/FROM ADM_Epic__c WHERE Id IN/.test(q))return {records:[{Id:EP,Name:'E',Project__c:PJ,Project__r:{Name:'HRP M1',Program__c:'a1QEE00000PRG0001A'},Planned_Release__c:'',OwnerId:''}]};
      if(/FROM ADM_Epic__c/.test(q))return {records:[{Id:EP}]};
      return {records:[]};},
    async update(o,id,f){upd.push(f);return {success:true};}};
  const r=await plan.syncEpics(sf,T,[{gusId:EP,projectId:PJ},{gusId:EP,projectId:BAD}]);
  assert.deepEqual(r.results.map(x=>x.ok),[true,false]);assert.equal(upd.length,1);assert.equal(upd[0].Project__c,PJ);assert.match(r.results[1].err,/does not exist in GUS/);
  const g=await plan.refreshEpics(sf,T,[EP,'junk']);assert.equal(g.epics[0].projectId,PJ);assert.equal(g.epics[0].projectName,'HRP M1');
});

test('refreshEpics returns project title/program, epic priority/points/SMART goal/description and every story, even for a project outside the team program',async()=>{
  const EP='a0XEE00000EPC0001A',PJ='a1PEE00000PRJ0001A',log=[];
  const sf={async query(q){log.push(q);
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
      if(/FROM PPM_Program__c/.test(q))return {records:[{Id:'a1QEE00000PRG0001A',Name:'MQ - 268'}]};
      if(/FROM PPM_Project__c/.test(q))return {records:[{Id:PJ,Name:'GCP Migration',V2MOM_Method__c:'M',Program__c:'a1QEE00000OTHER01A',Program__r:{Name:'Other - 268'}}]};
      if(/FROM ADM_Epic__c WHERE Id IN/.test(q))return {records:[{Id:EP,Name:'E',Project__c:PJ,Project__r:{Name:'GCP Migration',Program__c:'a1QEE00000PRG0001A',Program__r:{Name:'MQ - 268'}},Planned_Story_Points__c:9,Priority__c:2,Description__c:'<p>SMART Goal: Ship it</p><p>Body text</p>',Development_Lead__c:'005EE00000LEAD01AA',Development_Lead__r:{Name:'Ann'}}]};
      if(/FROM ADM_Work__c WHERE Epic__c IN/.test(q)&&!/WS: /.test(q))return {records:[{Id:'a07EE00000STORY1AAA',Name:'W-1',Subject__c:'Do it',Epic__c:EP,Status__c:'In Progress',Story_Points__c:3,Details__c:'',Assignee__c:'005EE00000ENG001AAA',Assignee__r:{Name:'Bob'}},{Id:'a07EE00000STORY2AAA',Name:'W-2',Subject__c:'WS: Plan it',Epic__c:EP,Status__c:'New',Story_Points__c:1,Details__c:'',Assignee__c:null}]};
      return {records:[]};}};
  const r=await plan.refreshEpics(sf,T,[EP],[PJ]);
  assert.equal(r.projects[0].name,'GCP Migration');assert.equal(r.projects[0].programName,'Other - 268');assert.equal(r.projects[0].inProgram,false);
  const e=r.epics[0];assert.equal(e.priority,2);assert.equal(e.points,9);assert.equal(e.smartGoal,'Ship it');assert.match(e.descriptionHtml,/Body text/);assert.equal(e.leadName,'Ann');
  assert.equal(r.stories[EP][0].name,'Do it');assert.equal(r.stories[EP][0].days,3);assert.equal(r.stories[EP][0].assigneeName,'Bob');
  assert.equal(r.stories[EP][1].ws,true);assert.equal(r.stories[EP][1].name,'Plan it');
  assert.equal(r.stories[EP][0].ws,false,'a story without "WS:" in its title is a work item, not a workstream (r115.21)');
});
test('child stories (linked under a workstream in GUS) are tagged child on Pull and never offered on import; a failed child read is reported (r115.23)',async()=>{
  const EP='a0XEE00000EPC0001A',W1='a07EE00000S0001AAA',W2='a07EE00000S0002AAA',W3='a07EE00000S0003AAA';let fail=false;
  const W4='a07EE00000S0004AAA',rows=[{Id:W1,Name:'W-1',Subject__c:'WS: Parent',Epic__c:EP,Status__c:'New',Story_Points__c:0},{Id:W2,Name:'W-2',Subject__c:'Child of W-1',Epic__c:EP,Status__c:'New',Story_Points__c:2},{Id:W3,Name:'W-3',Subject__c:'Top level story',Epic__c:EP,Status__c:'New',Story_Points__c:1},{Id:W4,Name:'W-4',Subject__c:'WS: Nested workstream',Epic__c:EP,Status__c:'New',Story_Points__c:1}];
  const sf={async query(q){
      if(/FROM ADM_Parent_Work__c/.test(q)){if(fail)throw new Error('no access');assert.match(q,/Child_Work__c IN \(/);assert.match(q,/Parent_Work__c FROM/);return {records:[W2,W4].filter(w=>q.includes(w)).map(w=>({Child_Work__c:w,Parent_Work__c:W1}))};}
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
      if(/FROM ADM_Epic__c WHERE Id IN/.test(q))return {records:[{Id:EP,Name:'E'}]};
      if(/FROM ADM_Work__c WHERE Epic__c/.test(q))return {records:/WS: %/.test(q)?rows.slice(0,1):rows};
      return {records:[]};}};
  const r=await plan.refreshEpics(sf,T,[EP]);
  assert.equal(r.childOk,true);
  assert.deepEqual(r.stories[EP].map(x=>[x.gusId,!!x.child,x.ws]),[[W1,false,true],[W2,true,false],[W3,false,false],[W4,true,true]],'the child story is listed (so it is never taken as gone) and tagged child');
  assert.deepEqual(r.stories[EP].filter(x=>x.child).map(x=>x.parent),[W1.slice(0,15),W1.slice(0,15)],'each child carries the 15-character id of the work item it sits under (r115.27)');
  const s=await plan.epicStories(sf,T,EP);assert.deepEqual(s.stories.map(x=>x.id).sort(),[W1,W3,W4].sort(),'importing an epic never offers its child work items; a "WS:" story is always offered, even under another story');
  fail=true;const r2=await plan.refreshEpics(sf,T,[EP]);assert.equal(r2.childOk,false,'a failed child read is reported, so no row is moved');assert.ok(r2.stories[EP].every(x=>!x.child));
});
test('cleanPlan keeps hidden child rows (subs) with the row rules; the GUS delta does not count them as removed (r115.23)',()=>{
  const p=plan.cleanPlan({epics:[{id:'e1',name:'E',gusId:'a3QEE00000EPX001AA',workstreams:[{id:'w1',name:'WS',days:2}],subs:[{id:'w2',name:'Child',storyId:'a07EE00000STORY2AAA',wi:true,days:3,junk:'x'},null]}]});
  const e=p.epics[0];assert.equal(e.workstreams.length,1);assert.equal(e.subs.length,2);assert.equal(e.subs[0].name,'Child');assert.equal(e.subs[0].days,3);assert.equal(e.subs[0].wi,true);assert.equal(e.subs[0].junk,undefined);
  assert.equal(plan.cleanPlan({epics:[{id:'e1',workstreams:[],subs:[]}]}).epics[0].subs,undefined,'no empty subs list');
  const po=require('../backend/plan-ops'),next={...p,epics:[{...e,workstreams:[],subs:[...e.subs,e.workstreams[0]]}]},ops=po.diffOps(p,next);
  assert.deepEqual(ops.map(o=>o.o).sort(),['ef','wd'],'moving a row to subs is one field edit and one row removal');
  const after=po.applyOps(JSON.parse(JSON.stringify(p)),ops);assert.deepEqual(after.epics[0].workstreams,[]);assert.ok(after.epics[0].subs.some(w=>w.id==='w1'),'the hidden row is kept in the saved plan');
});
test('rows hidden as child items still count in the epic effort written to GUS, so hiding never lowers Planned_Story_Points__c (r115.23)',()=>{
  const e={line:'ABL',workstreams:[{id:'w1',days:2,line:'ABL'}],subs:[{id:'w2',days:3,line:'ABL'}]};
  assert.equal(plan.effortOf(e,false),5);assert.equal(plan.effortOf({line:'ABL',workstreams:[{id:'w1',days:2,line:'ABL'},{id:'w2',days:3,line:'ABL'}]},false),5,'same effort before and after the row is hidden');
  const p=plan.cleanPlan({epics:[{id:'e1',name:'E',workstreams:[],subs:[{id:'w2',name:'Child',after:'w1'},{id:'w3',name:'First',after:'^'}]}]});
  assert.deepEqual(p.epics[0].subs.map(w=>w.after),['w1','^'],'cleanPlan keeps where a hidden row goes back');
  const p2=plan.cleanPlan({epics:[{id:'e1',name:'E',workstreams:[],subs:[{id:'w2',name:'Child',parent:'a07EE00000WSX00'},{id:'w3',name:'Bad',parent:'x"><script>'}]}]});
  assert.deepEqual(p2.epics[0].subs.map(w=>w.parent),['a07EE00000WSX00',undefined],'cleanPlan keeps the GUS parent of a hidden child (r115.27) and drops anything that is not a 15-character id');
});
test('createWorkstream makes a parent User Story with the R<release>_<team>_Workstream theme, idempotently',async()=>{
  const EP='a0XEE00000EPC0001A',TAG='a1TEE00000TAG0001A',log=[],themes=new Map(),assigned=new Set();let nid=0,work=null;
  const sf={async query(q){log.push(['q',q]);
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
      if(/FROM ADM_Epic__c/.test(q))return {records:q.includes(EP)?[{Id:EP,Name:'E'}]:[]};
      if(/FROM ADM_Product_Tag__c/.test(q))return {records:q.includes(TAG)?[{Id:TAG}]:[]};
      if(/FROM RecordType/.test(q))return {records:[{Id:'0129000000006gDAAQ'}]};
      if(/FROM ADM_Work__c/.test(q))return {records:work?[{Id:work}]:[]};
      if(/FROM ADM_Theme__c/.test(q)){const n=/Name = '((?:[^'\\]|\\.)*)'/.exec(q)[1];return {records:themes.has(n)?[{Id:themes.get(n)}]:[]};}
      if(/FROM ADM_Theme_Assignment__c/.test(q)){const m=/Theme__c = '(\w+)' AND Work__c = '(\w+)'/.exec(q);return {records:assigned.has(m[1]+m[2])?[{Id:'x'}]:[]};}
      return {records:[]};},
    async create(o,f){log.push(['c',o,f]);const id=o.slice(4,7)+'EE0000000'+String(++nid).padStart(6,'0');
      if(o==='ADM_Work__c')work=id;if(o==='ADM_Theme__c')themes.set(f.Name,id);if(o==='ADM_Theme_Assignment__c')assigned.add(f.Theme__c+f.Work__c);return {success:true,id};}};
  const inp={epicGusId:EP,name:'API changes',assigneeId:ENG,tagId:TAG,};
  const r=await plan.createWorkstream(sf,T,inp);
  const w=log.find(x=>x[0]==='c'&&x[1]==='ADM_Work__c')[2];
  assert.deepEqual(w,{Subject__c:'WS: API changes',Epic__c:EP,Scrum_Team__c:T,RecordTypeId:'0129000000006gDAAQ',Product_Tag__c:TAG,Details__c:'Workstream "API changes" of epic "E". Engineers add their work items as child stories of this story (Parent).',Assignee__c:ENG});
  assert.equal(r.created,true);assert.deepEqual(r.themes,['R268_MQ_Workstream']);assert.equal(log.filter(x=>x[1]==='ADM_Theme_Assignment__c').length,1);
  const again=await plan.createWorkstream(sf,T,inp);   // retry: nothing duplicated
  assert.equal(again.created,false);assert.equal(log.filter(x=>x[0]==='c').length,3);
  await assert.rejects(plan.createWorkstream(sf,T,{...inp,epicGusId:'a0XEE00000OTHER01A'}),/does not belong/);
  await assert.rejects(plan.createWorkstream(sf,T,{...inp,tagId:'a1TEE00000OTHER01A'}),/product tag/);
  await assert.rejects(plan.createWorkstream(sf,T,{...inp,tagId:''}),/product tag/);
  await assert.rejects(plan.createWorkstream(sf,T,{...inp,epicGusId:''}),/not in GUS yet/);
  await assert.rejects(plan.createWorkstream(sf,T,{...inp,name:' '}),/workstream name/);
});

test('listEpics returns the team epics for the add-existing picker',async()=>{
  const sf={async query(q){if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};if(/FROM PPM_Program__c/.test(q))return {records:[{Id:PROG,Name:'MQ - 268'}]};if(/FROM ADM_Epic_Theme_Assignment__c/.test(q))return {records:[{Epic__c:'a3QEE000002pXaH2AU',Theme__r:{Name:'Resilience'}},{Epic__c:'a3QEE000002pXaH2AU',Theme__r:{Name:'HRP Core'}}]};assert.match(q,new RegExp(`Team__c = '${T}'`));return {records:[{Id:'a3QEE000002pXaH2AU',Name:'E1',Project__c:'a1PEE00000PRJ0001A',Project__r:{Name:'M1',V2MOM_Method__c:'meth',Program__c:PROG,Program__r:{Name:'MQ - 268'}},Planned_Release__c:REL,Planned_Release__r:{Name:'MQ 268'},Development_Lead__c:ENG,Development_Lead__r:{Name:'Ann'},Planned_Story_Points__c:12}]};}};
  const r=await plan.listEpics(sf,T);
  assert.deepEqual(r.epics[0],{id:'a3QEE000002pXaH2AU',name:'E1',teamId:'',teamName:'',projectId:'a1PEE00000PRJ0001A',projectName:'M1',method:'meth',programId:PROG,programName:'MQ - 268',releaseId:REL,releaseName:'MQ 268',leadId:ENG,leadName:'Ann',points:12,themes:['Resilience','HRP Core']});
});

test('refreshEpics returns the GUS epic themes; a failed theme read leaves themes undefined (never taken as none) (r115.45)',async()=>{
  const EP='a0XEE00000EPC0001A',EP2='a0XEE00000EPC0002A';let fail=false;
  const sf={async query(q){
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
      if(/FROM ADM_Epic_Theme_Assignment__c/.test(q)){if(fail)throw new Error('no access');assert.match(q,/ORDER BY Theme__r.Name/);return {records:[{Epic__c:EP,Theme__r:{Name:'HRP Core'}},{Epic__c:EP,Theme__r:{Name:'Resilience'}},{Epic__c:EP,Theme__r:{Name:'Resilience'}}]};}
      if(/FROM ADM_Epic__c WHERE Id IN/.test(q)&&/Description__c/.test(q))return {records:[{Id:EP,Name:'E'},{Id:EP2,Name:'E2'}]};
      return {records:[]};}};
  const r=await plan.refreshEpics(sf,T,[EP,EP2]);
  assert.deepEqual(r.epics.find(e=>e.id===EP).themes,['HRP Core','Resilience']);
  assert.deepEqual(r.epics.find(e=>e.id===EP2).themes,[]);
  fail=true;const r2=await plan.refreshEpics(sf,T,[EP,EP2]);assert.equal(r2.epics[0].themes,undefined);
  assert.equal(plan.cleanPlan({projects:[],epics:[{id:'e1',name:'E',theme:'A, '.repeat(40)}]}).epics[0].theme.length>80,true);
});
test('listEpics hides only names starting with two underscores (the _ must be escaped in SOQL LIKE)',async()=>{
  let epicQ='';const sf={async query(q){if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};if(/FROM PPM_Program__c/.test(q))return {records:[]};if(/NOT Name LIKE/.test(q))epicQ=q;return {records:[]};}};
  await plan.listEpics(sf,T);assert.ok(epicQ.includes("NOT Name LIKE '\\_\\_%'"),epicQ);
});
test('epics keep the project GUS has them under, whichever program it sits in',async()=>{
  const row=pg=>({Id:'a3QEE000002pXaH2AU',Name:'E1',Project__c:'a1PEE00000PRJ0009A',Project__r:{Name:'Foreign',Program__c:pg,Program__r:{Name:'X - 268'}},Planned_Release__c:REL,Development_Lead__c:ENG,Planned_Story_Points__c:3});
  const mk=pg=>({async query(q){if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};if(/FROM PPM_Program__c/.test(q))return {records:[{Id:PROG,Name:'MQ - 268'}]};return {records:[row(pg)]};}});
  let e=(await plan.listEpics(mk('a1QEE00000OTHERPRG'),T)).epics[0];assert.equal(e.projectId,'a1PEE00000PRJ0009A');assert.equal(e.projectName,'Foreign');assert.equal(e.programId,'a1QEE00000OTHERPRG');assert.equal(e.name,'E1');
  e=(await plan.listEpics(mk(PROG),T)).epics[0];assert.equal(e.projectId,'a1PEE00000PRJ0009A');
});
test('deleteProject only deletes an empty project in the team program',async()=>{
  const PID='a1PEE00000PRJ0001A',del=[];
  const mk=(o={})=>({async query(q){if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};if(/FROM PPM_Program__c/.test(q))return {records:[{Id:PROG,Name:'MQ - 268'}]};if(/FROM PPM_Project__c/.test(q))return {records:o.foreign?[]:[{Id:PID,Name:'M9: Gone'}]};if(/COUNT\(\)/.test(q))return {totalSize:o.epics||0,records:[]};return {records:[]};},
    async delete(obj,id){if(o.refuse)throw new Error('insufficient access rights');del.push([obj,id]);}});
  const r=await plan.deleteProject(mk(),T,{gusId:PID});assert.equal(r.deleted,true);assert.deepEqual(del,[['PPM_Project__c',PID]]);
  await assert.rejects(plan.deleteProject(mk({epics:2}),T,{gusId:PID}),/still has 2 epics/);
  await assert.rejects(plan.deleteProject(mk({foreign:true}),T,{gusId:PID}),/not in this team/);
  await assert.rejects(plan.deleteProject(mk({refuse:true}),T,{gusId:PID}),/refused to delete/);
  await assert.rejects(plan.deleteProject(mk(),T,{gusId:'bad id'}),/not in GUS/);
  assert.equal(del.length,1);
});

test('createWorkstream tags the story with R<release>_<team>_Workstream, reusing an org-wide theme and never leaking HTML',async()=>{
  const EP='a0XEE00000EPC0001A',TAG='a1TEE00000TAG0001A',THEME='a0pEE000001Dfb3YAC';let work=null;const created=[],assigned=[];
  const mk=(o={})=>({async query(q){
      if(/FROM ADM_Epic__c/.test(q))return {records:[{Id:EP,Name:'E',Planned_Release__r:o.rel?{Name:o.rel}:null}]};
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:o.team||'Message Queue'}]};
      if(/FROM ADM_Product_Tag__c/.test(q))return {records:[{Id:TAG}]};
      if(/FROM RecordType/.test(q))return {records:[{Id:'0129000000006gDAAQ'}]};
      if(/FROM ADM_Work__c/.test(q))return {records:work?[{Id:work}]:[]};
      if(/FROM ADM_Theme__c/.test(q))return {records:o.exists&&!q.includes('Scrum_Team__c')?[{Id:THEME}]:[]};
      return {records:[]};},
    async create(obj,f){if(obj==='ADM_Work__c'){work='a0WEE0000000000001';return {success:true,id:work};}
      if(obj==='ADM_Theme__c'){created.push(f.Name);return o.fail?{success:false,errors:['A <a href="/x">theme</a> <img src=x denied']}:{success:true,id:'a0pEE000000000NEW1'};}
      assigned.push(f.Theme__c);return {success:true,id:'a0qEE0000000000001'};}});
  const inp={epicGusId:EP,name:'API',tagId:TAG};
  let r=await plan.createWorkstream(mk({exists:true}),T,inp);   // theme owned elsewhere: reused, nothing created
  assert.deepEqual(r.themes,['R268_MQ_Workstream']);assert.deepEqual(r.warnings,[]);assert.deepEqual(created,[]);assert.deepEqual(assigned,[THEME]);
  work=null;r=await plan.createWorkstream(mk({rel:'MAPS 269',team:'Managed Async Processing Service (MAPS)'}),'a00B0000000w4ZiIAI',inp);   // release + team vary
  assert.deepEqual(created,['R269_MAPS_Workstream']);
  work=null;r=await plan.createWorkstream(mk({fail:true}),T,inp);
  assert.ok(r.warnings.length===1&&!/[<>]/.test(r.warnings[0]),JSON.stringify(r.warnings));
});

test('workstream theme short forms per team; unmapped team warns and applies no theme; duplicate wording and object errors are handled',async()=>{
  const EP='a0XEE00000EPC0001A',TAG='a1TEE00000TAG0001A',THEME='a0pEE000001Dfb3YAC';let work,team,created,assigned,first;
  const mk=(o={})=>({async query(q){
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:team}]};
      if(/FROM ADM_Epic__c/.test(q))return {records:[{Id:EP,Name:'E'}]};
      if(/FROM ADM_Product_Tag__c/.test(q))return {records:[{Id:TAG}]};
      if(/FROM RecordType/.test(q))return {records:[{Id:'0129000000006gDAAQ'}]};
      if(/FROM ADM_Work__c/.test(q))return {records:work?[{Id:work}]:[]};
      if(/FROM ADM_Theme__c/.test(q)){return {records:o.race&&!first?[{Id:THEME}]:[]};}
      return {records:[]};},
    async create(obj,f){if(obj==='ADM_Work__c'){work='a0WEE0000000000001';return {success:true,id:work};}
      if(obj==='ADM_Theme__c'){created.push(f.Name);first=false;return o.race?{success:false,errors:[{message:'duplicate value found: Name duplicates value on record',statusCode:'DUPLICATE_VALUE'}]}:{success:true,id:'a0pEE000000000NEW1'};}
      assigned.push(f.Theme__c);return {success:true,id:'a0qEE0000000000001'};}});
  const run=async(name,o,id)=>{work=null;team=name;created=[];assigned=[];first=false;return plan.createWorkstream(mk(o),id,{epicGusId:EP,name:'API',tagId:TAG});};
  const ids=['a00B0000000w4ZjIAI','a00B0000000w4ZkIAI','a00B0000000w4ZlIAI','a00B0000000w4ZmIAI','a00B0000000w4ZnIAI','a00B0000000w4ZoIAI'];
  const cases=[['Message Queue','MQ'],['Managed Async Processing Service (MAPS)','MAPS'],['VegaCache FACE','VC-FACE'],['VegaStore','VS'],['Caching Services','VC']];
  for(const [i,[n,sh]] of cases.entries()){const r=await run(n,{},ids[i]);assert.deepEqual(r.themes,[`R268_${sh}_Workstream`],n);assert.deepEqual(created,[`R268_${sh}_Workstream`]);}
  const u=await run('Some Other Team',{},ids[5]);   // no short form: no shared catch-all theme
  assert.deepEqual(u.themes,[]);assert.equal(u.warnings.length,1);assert.match(u.warnings[0],/no theme short form/);assert.deepEqual(created,[]);assert.deepEqual(assigned,[]);
  first=true;work=null;team='Message Queue';created=[];assigned=[];   // lost a creation race: GUS answers DUPLICATE_VALUE, theme is re-found
  const rr=await plan.createWorkstream(mk({race:true}),'a00B0000000w4ZpIAI',{epicGusId:EP,name:'API',tagId:TAG});
  assert.deepEqual(created,['R268_MQ_Workstream']);   // create really ran and lost the race
  assert.deepEqual(rr.warnings,[]);assert.deepEqual(assigned,[THEME]);
});

test('theme short forms need whole words, and GUS error objects read as text',async()=>{
  const EP='a0XEE00000EPC0001A',TAG='a1TEE00000TAG0001A';
  const sf=team=>({async query(q){
      if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:team}]};
      if(/FROM ADM_Epic__c/.test(q))return {records:[{Id:EP,Name:'E'}]};
      if(/FROM ADM_Product_Tag__c/.test(q))return {records:[{Id:TAG}]};
      if(/FROM RecordType/.test(q))return {records:[{Id:'0129000000006gDAAQ'}]};
      return {records:[]};},
    async create(o){return o==='ADM_Work__c'?{success:false,errors:[{message:'<b>Field</b> required',statusCode:'REQUIRED_FIELD_MISSING'},{statusCode:'ONLY_CODE'}]}:{success:true,id:'a0pEE000000000NEW1'};}});
  await assert.rejects(plan.createWorkstream(sf('Roadmaps Team'),'a00B0000000w4ZqIAI',{epicGusId:EP,name:'API',tagId:TAG}),e=>/Field required, ONLY_CODE/.test(e.message)&&!/[<>]|\[object/.test(e.message));
  const ok=(team,id)=>({...sf(team),async create(o){return {success:true,id:'a0WEE0000000000001'};}});
  const r=await plan.createWorkstream(ok('Roadmaps Team'),'a00B0000000w4ZrIAI',{epicGusId:EP,name:'API',tagId:TAG});
  assert.deepEqual(r.themes,[]);assert.match(r.warnings[0],/no theme short form/);
  const v=await plan.createWorkstream(ok('VegaCache Interface'),'a00B0000000w4ZsIAI',{epicGusId:EP,name:'API2',tagId:TAG});
  assert.deepEqual(v.themes,['R268_VC_Workstream']);   // \bface\b does not match "Interface"
});

test('SMART goal: saved at the top of the GUS description (replacing the old one); draft falls back to a template; epic must be the team\'s',async()=>{
  const EP='a0XEE00000EPC0001A',upd=[];
  const sf={async query(q){return {records:q.includes(EP)?[{Id:EP,Name:'E',Description__c:'SMART Goal: old goal\n\nBody text'}]:[]};},async update(o,id,f){upd.push(f);return {success:true};}};
  await plan.saveSmartGoal(sf,T,EP,'Deliver X by R268.');
  assert.equal(upd[0].Description__c,'SMART Goal: Deliver X by R268.\n\nBody text');
  await assert.rejects(()=>plan.saveSmartGoal(sf,T,'a0XEE00000EPC0002A','g'),/does not belong/);
  const g=await plan.generateSmartGoal(sf,T,{name:'Queue hardening',release:'R268',workstreams:[{name:'Retry',days:3}],gusId:EP});
  assert.match(g.prompt,/EPIC TITLE: Queue hardening/);assert.match(g.prompt,/Retry \(3d\)/);assert.match(g.prompt,/Body text/);assert.doesNotMatch(g.prompt,/old goal/);assert.equal(g.descriptionUsed,true);assert.equal(g.maxWords,45);
  assert.equal(plan.withSmartGoal('x',''),'x');
});

test('Outcome: first line of Epic Health Comments is set, replaced, kept apart from the rest and removable', () => {
  const { withOutcome, outcomeOf, cleanPlan } = require('../backend/plan.js');
  assert.equal(withOutcome('', 'Faster restores'), 'Outcome: Faster restores');
  assert.equal(withOutcome('Nov: on track\nDec: risk', 'Faster restores'), 'Outcome: Faster restores\nNov: on track\nDec: risk');
  assert.equal(withOutcome('Outcome: old\nNov: on track', 'New one'), 'Outcome: New one\nNov: on track');
  assert.equal(withOutcome('Outcome: old\nNov: on track', ''), 'Nov: on track');
  assert.equal(withOutcome('Outcome: only', ''), '');
  assert.equal(withOutcome('Outcome: a\n\nNov', 'a  b\nc'), 'Outcome: a b c\nNov');
  assert.equal(outcomeOf('Outcome: Faster restores\nNov: x'), 'Faster restores');
  assert.equal(outcomeOf('Nov: x'), '');
  const p = cleanPlan({ projects: [], epics: [{ id: 'e1', name: 'E', outcome: '  Safer \n upgrades ' }] });
  assert.equal(p.epics[0].outcome, 'Safer upgrades');
});

test('Epic action items are sanitised and kept with the epic', () => {
  const { cleanPlan } = require('../backend/plan.js');
  const p = cleanPlan({ projects: [], epics: [{ id: 'e1', name: 'E', actions: [{ id: 'a1', text: ' Fix it ', ownerName: 'Sam', eta: '2026-12-01', done: 1 }, { text: '' }, { text: 'No date', eta: 'soon' }] }] });
  assert.equal(p.epics[0].actions.length, 2);
  assert.deepEqual([p.epics[0].actions[0].text, p.epics[0].actions[0].eta, p.epics[0].actions[0].done], ['Fix it', '2026-12-01', true]);
  assert.equal(p.epics[0].actions[1].eta, '');
});

test('cleanPlan keeps presenter notes and asks, bounded and typed',()=>{
  const p=plan.cleanPlan({window:{},people:[],projects:[],epics:[],deck:{notes:{e1:'hello','bad key':'x',e2:'  '},asks:[{type:'Decision',q:'Q',d:'D',who:'W'},{type:'zzz',q:'Two'},{q:''}]}});
  assert.deepEqual(p.deck.notes,{e1:'hello'});assert.equal(p.deck.asks.length,2);assert.equal(p.deck.asks[1].type,'Ask');
});
test('Quality Lead: kept by cleanPlan, written on create and sync (clear only when asked), read by epicLeads',async()=>{
  const QA='005EE00000QA0001AA';
  const c=plan.cleanPlan({epics:[{id:'e1',projectId:'p1',name:'E',roles:{qa:{id:QA,name:'Q Lead'},bogus:{id:QA},design:{id:'nope'}}},{id:'e2',projectId:'p1',name:'F'}]});
  assert.deepEqual(c.epics[0].roles,{qa:{id:QA,name:'Q Lead'}});assert.equal('roles' in c.epics[1],false); // unknown epics stay "not read from GUS yet"
  const l=[];await plan.createEpic(sfMock(l),T,{name:'With QA',leadId:ENG,priority:0,releaseId:REL,roles:{qa:QA},project:{gusId:'a1PEE00000PRJ0001A'}});
  assert.equal(l.find(x=>x[0]==='c'&&x[1]==='ADM_Epic__c')[2].Quality_Lead__c,QA);
  const log=[],base=sfMock(log),sf={...base,async query(q){if(/FROM ADM_Epic__c/.test(q)&&/WHERE Id (=|IN)/.test(q))return {records:[{Id:'a0XEE00000EPC0001A'}]};return base.query(q);}};
  await plan.syncEpics(sf,T,[{gusId:'a0XEE00000EPC0001A',roles:{qa:QA,design:''}},{gusId:'a0XEE00000EPC0001A',name:'Only name'}]);
  const ups=log.filter(x=>x[0]==='u'&&x[1]==='ADM_Epic__c');
  assert.equal(ups[0][3].Quality_Lead__c,QA);assert.equal(ups[0][3].Design_Lead__c,null);
  assert.equal('Quality_Lead__c' in ups[1][3],false); // an epic synced without roles never touches them in GUS
  const el={...base,async query(q){if(/Quality_Lead__c/.test(q)&&/FROM ADM_Epic__c/.test(q))return {records:[{Id:'a0XEE00000EPC0001A',Development_Lead__c:ENG,Development_Lead__r:{Name:'D'},Quality_Lead__c:QA,Quality_Lead__r:{Name:'Q Lead'}}]};return base.query(q);}};
  const r=await plan.epicLeads(el,T,['a0XEE00000EPC0001A']);assert.deepEqual(r.roles['a0XEE00000EPC0001A'],{qa:{id:QA,name:'Q Lead'}});
});
test('shared HRP program: HRP measures resolve to the common project, other names stay in the team program, teams cannot create in it',async()=>{
  plan.__resetCommon();const HRP='a1FEE00000HRP0001A',HP='a1PEE00000HRPP001A',NAME='HRP M1.1.1 - HRP meets all defined goals on the E360 dashboard',log=[];
  const sf={async query(q){log.push(q);
    if(/FROM ADM_Scrum_Team__c/.test(q))return {records:[{Name:'Message Queue'}]};
    if(/FROM PPM_Program__c/.test(q))return {records:[/HRP - 268/.test(q)?{Id:HRP,Name:'HRP - 268'}:{Id:PROG,Name:'MQ - 268'}]};
    if(/FROM PPM_Project__c WHERE Name = /.test(q)&&q.includes(HRP)&&q.includes('HRP M1.1.1'))return {records:[{Id:HP}]};
    if(/FROM PPM_Project__c WHERE Id = /.test(q)&&q.includes(HP)&&q.includes(HRP))return {records:[{Id:HP}]};
    return {records:[]};},
    async create(o,f){log.push(['c',o,f]);return {success:true,id:'a1PEE00000NEW0001A'};},async update(){return {success:true};}};
  const a=await plan.createProject(sf,T,{name:NAME});assert.equal(a.gusId,HP);assert.equal(a.created,false);assert.equal(a.programId,HRP);   // shared measure: reused, never copied into the team program
  const b=await plan.createProject(sf,T,{name:'M9: Team only'});assert.equal(b.created,true);assert.equal(b.programId,PROG);                         // non-HRP names still go to the team program
  const c=await plan.createProject(sf,T,{gusId:HP,name:NAME});assert.equal(c.gusId,HP);                                                          // a team may link the shared project
  await assert.rejects(plan.createProject(sf,T,{name:'M7: New',programName:'HRP - 268'}),/not an HRP measure/);                                    // but not add to it
  const m=await plan.moveProject({...sf,async query(q){return /FROM PPM_Project__c WHERE Id/.test(q)?{records:[{Id:HP,Name:NAME,Program__c:HRP}]}:sf.query(q);}},T,{gusId:HP});assert.equal(m.moved,false);assert.equal(m.programId,HRP);   // never pulled into one team's program
  plan.__resetCommon();
});
test('deferred commit writes GUS only, returns the GUS ids for the browser to save, and does not rewrite the plan',async()=>{
  const store=mkStore(),log=[];await plan.savePlan(store,T,draft(),null);const before=(await plan.getPlan(store,T)).revision;
  const r=await plan.commitPlan(sfMock(log),store,T,true,false,true,['e1'],true);
  assert.equal(r.failed,0);assert.equal(r.plan,undefined);
  assert.deepEqual(r.records.projects,{p1:'a1PEE00000PRJ0001A'});
  assert.equal(r.records.epics.e1.gusId,'a0XEE00000EPC0001A');assert.match(r.records.epics.e1.synced.hash,/^[0-9a-f]{24}$/);
  assert.equal((await plan.getPlan(store,T)).revision,before,'the dashboard plan is not rewritten per epic');
  assert.deepEqual(log.filter(x=>x[0]==='c').map(x=>x[1]),['PPM_Project__c','ADM_Epic__c']);
});

test('Outcome: kept below the SMART goal at the top of the GUS Description (plain and rich text), and stripped on read', async () => {
  const { withOutcomeDesc, withSmartGoal, descHead, epicDescription } = plan;
  assert.equal(withOutcomeDesc('SMART Goal: G\n\nBody', 'Faster  restores'), 'SMART Goal: G\n\nOutcome: Faster restores\n\nBody');
  assert.equal(withOutcomeDesc('Body', 'O'), 'Outcome: O\n\nBody');
  assert.equal(withOutcomeDesc('SMART Goal: G\n\nOutcome: old\n\nBody', 'new'), 'SMART Goal: G\n\nOutcome: new\n\nBody');
  assert.equal(withOutcomeDesc('SMART Goal: G\n\nOutcome: old\n\nBody', ''), 'SMART Goal: G\n\nBody');
  assert.equal(withOutcomeDesc('<p>SMART Goal: G</p><p>Body &amp; more</p>', 'A<B'), '<p>SMART Goal: G</p><p>Outcome: A&lt;B</p><p>Body &amp; more</p>');
  assert.equal(withSmartGoal('Outcome: O\n\nBody', 'New goal'), 'SMART Goal: New goal\n\nOutcome: O\n\nBody');
  assert.deepEqual(descHead('<p>SMART Goal: G</p><p>Outcome: O &amp; P</p><p>Body</p>'), { goal: 'G', outcome: 'O & P', rest: '<p>Body</p>' });
  const e = { name: 'E', line: 'ABL', smartGoal: 'G', outcome: 'O', description: '<p>Body</p>', workstreams: [] };
  assert.equal(epicDescription(e, null, false), '<p>SMART Goal: G</p><p>Outcome: O</p><p>Body</p>');
  const gen = epicDescription({ ...e, description: '', releaseName: 'MQ 268', ownerNames: ['A B'], workstreams: [{ id: 'w', name: 'WS <1>', days: 5, engNames: ['C D'], line: 'ABL' }] }, { name: 'HRP M1.1.3 - Availability', short: 'HRP M1.1.3' }, false);
  assert.equal(gen, '<p>SMART Goal: G</p><p>Outcome: O</p><p><b>Measure:</b> HRP M1.1.3 - Availability (HRP M1.1.3)<br><b>Planned release:</b> MQ 268<br><b>Line:</b> Above the line (ABL)<br><b>Owner(s):</b> A B<br><b>Planned effort:</b> 5 days</p><p><b>Workstreams:</b></p><ul><li>WS &lt;1&gt; | C D | 5d</li></ul><p>Created from the ReleaseIQ release plan.</p>');
  assert.deepEqual(descHead(gen).goal, 'G'); assert.equal(withOutcomeDesc(gen, 'O2'), gen.replace('Outcome: O<', 'Outcome: O2<'));
  assert.equal(epicDescription({ ...e, smartGoal: '', outcome: '' }, null, false), '<p>Body</p>');
  // dashboard edit: Epic Health Comments and Description written together
  const EP = 'a0XEE00000EPC0001A', upd = [];
  const sf = { async query(q) { if (/Epic_Health_Comments__c, Description__c/.test(q)) return { records: [{ Id: EP, Epic_Health_Comments__c: 'Nov: ok', Description__c: 'SMART Goal: G\n\nBody' }] }; return { records: [{ Id: EP }] }; }, async update(o, id, f) { upd.push(f); return { success: true }; } };
  const r = await plan.syncEpics(sf, T, [{ gusId: EP, outcome: 'Faster restores' }]);
  assert.equal(r.results[0].ok, true, r.results[0].err);
  const last = upd[upd.length - 1];
  assert.equal(last.Epic_Health_Comments__c, 'Outcome: Faster restores\nNov: ok');
  assert.equal(last.Description__c, 'SMART Goal: G\n\nOutcome: Faster restores\n\nBody');
});

test('Outcome / SMART goal edits replace only their own blocks: repeated edits never append, duplicates collapse, body untouched', () => {
  const { withOutcomeDesc, withSmartGoal } = plan;
  const body = '<p>Body <b>rich</b></p><p>Outcome: in the body stays</p>';
  let d = body;
  for (const o of ['one', 'two', 'three']) d = withOutcomeDesc(d, o);
  for (const g of ['g1', 'g2']) d = withSmartGoal(d, g);
  d = withOutcomeDesc(d, 'final');
  assert.equal(d, '<p>SMART Goal: g2</p><p>Outcome: final</p>' + body);
  assert.equal(withOutcomeDesc('Outcome: a\n\nOutcome: b\n\nSMART Goal: G\n\nBody', 'c'), 'SMART Goal: G\n\nOutcome: c\n\nBody');
  assert.equal(withSmartGoal(withOutcomeDesc('Body', ''), ''), 'Body');
});

test('Description header parsing never swallows the body: single-newline goal, GUS-rewritten rich header, over-long capture', () => {
  const { withOutcomeDesc, descHead } = plan;
  // plain goal followed directly by rich body: the goal stops where HTML starts
  assert.equal(withOutcomeDesc('SMART Goal: G\n<p>Body <a href="x">link</a></p>', 'O'), '<p>SMART Goal: G</p><p>Outcome: O</p><p>Body <a href="x">link</a></p>');
  // GUS editor rewrites: styled paragraph, div, and both lines in one paragraph
  assert.equal(withOutcomeDesc('<p style="margin:0">SMART Goal: G</p><p>Outcome: old</p><p>Body</p>', 'new'), '<p>SMART Goal: G</p><p>Outcome: new</p><p>Body</p>');
  assert.deepEqual(descHead('<div>SMART Goal: G</div><div>Outcome: O</div><p>B</p>'), { goal: 'G', outcome: 'O', rest: '<p>B</p>' });
  assert.equal(withOutcomeDesc('<p>SMART Goal: G<br>Outcome: old</p><p>Body</p>', 'new'), '<p>SMART Goal: G</p><p>Outcome: new</p><p>Body</p>');
  // a capture too long to be a header is left as body
  const long = 'SMART Goal: ' + 'x '.repeat(1500);
  assert.equal(descHead(long).rest, long);
});

test('Plain-text header: a bare "<" (as in "<250 ms") is text, not a tag: no truncation and no duplicate blocks on repeated edits', () => {
  const { withOutcomeDesc, withSmartGoal, descHead } = plan;
  const d0 = 'SMART Goal: Reduce p95 to <250 ms by Q4\n\nOutcome: X\n\nProject: P';
  assert.deepEqual(descHead(d0), { goal: 'Reduce p95 to <250 ms by Q4', outcome: 'X', rest: 'Project: P' });
  let d = d0; for (const o of ['<5 min restores', 'Y', '<1% errors']) d = withOutcomeDesc(d, o);
  assert.equal(d, 'SMART Goal: Reduce p95 to <250 ms by Q4\n\nOutcome: <1% errors\n\nProject: P');
  assert.equal(withSmartGoal(d, 'p99 <300 ms'), 'SMART Goal: p99 <300 ms\n\nOutcome: <1% errors\n\nProject: P');
  assert.equal(descHead('Outcome: <5 min restores\n\nBody').outcome, '<5 min restores');
});

test('syncEpics and syncWorkstreams cost a fixed number of GUS calls per batch: one check each and one composite update',async()=>{
  const E=['a0XEE00000EPC0001A','a0XEE00000EPC0002A','a0XEE00000EPC0003A'],W=['a07EE00000WRK0001A','a07EE00000WRK0002A'],qs=[],reqs=[],ups=[];
  const sf={async query(q){qs.push(q);if(/FROM ADM_Planned_Release__c/.test(q))return {records:[]};if(/FROM ADM_Epic__c/.test(q))return {records:E.slice(0,2).map(Id=>({Id}))};
      if(/FROM ADM_Work__c/.test(q))return {records:W.map(Id=>({Id,Subject__c:'WS: Old',Details__c:'Work (planned 2 days)'}))};return {records:[]};},
    async request(o){reqs.push(o);const b=JSON.parse(o.body);return b.records.map(r=>r.OwnerId==='005EE00000BAD001AA'?{id:r.Id,success:false,errors:[{message:'inactive owner'}]}:{id:r.Id,success:true,errors:[]});},
    async update(o,id,f){ups.push([id,f]);return {success:true};}};
  const r=await plan.syncEpics(sf,T,[{gusId:E[0],name:'A'},{gusId:E[1],name:'B',leadId:'005EE00000BAD001AA'},{gusId:E[2],name:'C'}]);
  assert.deepEqual(r.results.map(x=>x.ok),[true,true,false]);assert.match(r.results[2].err,/does not belong/);
  assert.equal(qs.filter(q=>/FROM ADM_Epic__c/.test(q)).length,1);
  // one call for both epics; GUS refused the owner of B, so B alone is sent again without it
  assert.equal(reqs.length,1);assert.equal(reqs[0].method,'PATCH');assert.match(reqs[0].url,/composite\/sobjects$/);assert.equal(JSON.parse(reqs[0].body).records.length,2);
  assert.equal(JSON.parse(reqs[0].body).allOrNone,false);assert.deepEqual(ups.map(([id,f])=>[id,f.Name,'OwnerId' in f]),[[E[1],'B',false]]);
  // the epic technical document goes to GUS Google_Doc_URL__c; a non-link is refused (r115.12)
  {reqs.length=0;ups.length=0;const d=await plan.syncEpics(sf,T,[{gusId:E[0],doc:'https://docs.google.com/document/d/x/edit'},{gusId:E[1],doc:'not a link'}]);
   assert.deepEqual(d.results.map(x=>x.ok),[true,false]);const rec=reqs.length?JSON.parse(reqs[0].body).records[0]:ups[0][1];assert.equal(rec.Google_Doc_URL__c,'https://docs.google.com/document/d/x/edit');}
  qs.length=0;reqs.length=0;
  const w=await plan.syncWorkstreams(sf,T,[{gusId:W[0],name:'New',days:3,epicName:'E'},{gusId:W[1],assigneeId:ENG}]);
  // an Investigation or Bug under the epic (shown by Pull from GUS) is edited like a user story (r115.13; W-23232683 was refused)
  {const wq=qs.filter(q=>/FROM ADM_Work__c/.test(q));assert.ok(wq.length&&wq.every(q=>/'User Story', 'Bug', 'Investigation'/.test(q)),wq.join('\n'));}
  assert.deepEqual(w.results.map(x=>x.ok),[true,true]);assert.equal(qs.length,1);assert.equal(reqs.length,1);
  assert.deepEqual(JSON.parse(reqs[0].body).records.map(x=>x.attributes.type),['ADM_Work__c','ADM_Work__c']);assert.equal(JSON.parse(reqs[0].body).records[0].Subject__c,'WS: New');
  // a days-only change never renames the story: no Subject__c, and the details template uses the story's own name (r115.11)
  {const sf3={...sf,async query(q){qs.push(q);return {records:[{Id:W[0],Subject__c:'WS: Old name',Details__c:'Free text'}]};}};reqs.length=0;ups.length=0;
   const d=await plan.syncWorkstreams(sf3,T,[{gusId:W[0],days:4,epicName:'E'}]);assert.deepEqual(d.results.map(x=>x.ok),[true]);
   const rec=reqs.length?JSON.parse(reqs[0].body).records[0]:ups[0][1];assert.ok(!('Subject__c' in rec),'no rename');assert.match(rec.Details__c,/Old name/);assert.match(rec.Details__c,/4/);}
  // a story written in GUS (no "WS: " title, no planned marker): its days are its story points, so they are written there, and a rename keeps its subject form (r115.12)
  {const sf4={...sf,async query(q){qs.push(q);return {records:[{Id:W[0],Subject__c:'GUS made story',Details__c:'Own text'}]};}};reqs.length=0;ups.length=0;
   const d=await plan.syncWorkstreams(sf4,T,[{gusId:W[0],name:'GUS made story ++',days:5,epicName:'E'}]);assert.deepEqual(d.results.map(x=>x.ok),[true]);
   const rec=reqs.length?JSON.parse(reqs[0].body).records[0]:ups[0][1];assert.equal(rec.Subject__c,'GUS made story ++');assert.equal(rec.Story_Points__c,5);assert.ok(!('Details__c' in rec),'own details kept');}
  // a workstream written in GUS as "WS:Name" (no space) keeps that exact prefix on rename (r115.22)
  {const sf5={...sf,async query(q){qs.push(q);return {records:[{Id:W[0],Subject__c:'WS:Alpha',Details__c:'Own text'}]};}};reqs.length=0;ups.length=0;
   const d=await plan.syncWorkstreams(sf5,T,[{gusId:W[0],name:'Alpha 2'}]);assert.deepEqual(d.results.map(x=>x.ok),[true]);
   const rec=reqs.length?JSON.parse(reqs[0].body).records[0]:ups[0][1];assert.equal(rec.Subject__c,'WS:Alpha 2');}
  // an unreadable composite answer: written again one by one (an update is safe to repeat)
  const sf2={...sf,async request(){return {status:500};}};ups.length=0;
  const r2=await plan.syncEpics(sf2,T,[{gusId:E[0],name:'A'},{gusId:E[1],name:'B'}]);assert.deepEqual(r2.results.map(x=>x.ok),[true,true]);assert.equal(ups.length,2);
});
test('syncEpics writes the outcome with the other fields: a refused outcome never fails the name, owner or release',async()=>{
  const E=['a0XEE00000EPC0001A','a0XEE00000EPC0002A'],bodies=[],retried=[];
  const sf={async query(q){if(/FROM ADM_Planned_Release__c/.test(q))return {records:[]};if(/Epic_Health_Comments__c/.test(q))return {records:E.map(Id=>({Id,Epic_Health_Comments__c:'old',Description__c:''}))};if(/FROM ADM_Epic__c/.test(q))return {records:E.map(Id=>({Id}))};return {records:[]};},
    async request(o){const b=JSON.parse(o.body);bodies.push(b.records);return b.records.map(r=>'Epic_Health_Comments__c' in r&&r.Id===E[1]?{id:r.Id,success:false,errors:[{message:'field is read-only'}]}:{id:r.Id,success:true,errors:[]});},
    async update(o,id,f){retried.push({id,f});return {success:true};}};
  const r=await plan.syncEpics(sf,T,[{gusId:E[0],name:'A',outcome:'Ship it'},{gusId:E[1],name:'B',outcome:'Ship it'}]);
  // one merged write (name + outcome); the record GUS refused is written again without the outcome
  assert.equal(bodies.length,1);assert.equal(bodies[0].length,2);assert.ok(bodies[0].every(x=>x.Name&&/^Outcome: Ship it/.test(x.Epic_Health_Comments__c)));assert.deepEqual(retried,[{id:E[1],f:{Name:'B'}}]);
  assert.deepEqual(r.results.map(x=>x.ok),[true,false]);assert.match(r.results[1].err,/^Outcome not written/);
  // the outcome cannot be read: the core fields are still written
  const u2=[],sf2={...sf,async query(q){if(/Epic_Health_Comments__c/.test(q))throw Error('No such column');return sf.query(q);},async update(o,id,f){u2.push(f);return {success:true};}};
  const r2=await plan.syncEpics(sf2,T,[{gusId:E[0],name:'A',outcome:'x'}]);assert.deepEqual(u2,[{Name:'A'}]);assert.match(r2.results[0].err,/^Outcome not written/);
  // the epic is not read back: nothing is written over its comments, and the outcome is reported as not written so it is sent again
  const ups=[],sf3={...sf,async query(q){if(/Epic_Health_Comments__c/.test(q))return {records:[]};return sf.query(q);},async update(o,id,f){ups.push(f);return {success:true};}};
  const r3=await plan.syncEpics(sf3,T,[{gusId:E[0],name:'A',outcome:'x'}]);assert.deepEqual(ups,[{Name:'A'}]);assert.match(r3.results[0].err,/could not be read back/);
});

test('childParents (r115.29) reads the GUS parent of hidden child items read-only, refuses bad ids and reports a failed read', async () => {
  const planner = require('../backend/plan'), seen = [];
  const sf = { query: async q => { seen.push(q); return { records: [{ Child_Work__c: 'a07EE00000STY03AAA', Parent_Work__c: 'a07EE00000WSX00AAA' }, { Child_Work__c: 'a07EE00000STY04AAA', Parent_Work__c: null }] }; } };
  const r = await planner.childParents(sf, 'a00B0000000w4ZhIAI', ['a07EE00000STY03', "x') OR Id != ('", 'a07EE00000STY04']);
  assert.deepEqual(r, { parents: { a07EE00000STY03: 'a07EE00000WSX00' } });
  assert.equal(seen.length, 1); assert.ok(!seen[0].includes('OR Id'), 'a bad id never reaches the query'); assert.match(seen[0], /^SELECT Child_Work__c, Parent_Work__c FROM ADM_Parent_Work__c/);
  assert.deepEqual(await planner.childParents({ query: async () => { throw Error('no access'); } }, 'a00B0000000w4ZhIAI', ['a07EE00000STY03']), { failed: true });
});
