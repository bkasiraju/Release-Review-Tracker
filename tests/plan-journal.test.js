'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const {handleRequest}=require('../backend');
const {diffOps,applyOps}=require('../public/plan-ops.js');
const T='a00B0000000w4ZhIAI';
// A store whose journal rows live in a fake ContentVersion table (the plan record itself is kept in memory as in the other plan tests).
const mkStore=()=>{const mem={},rows=[];let n=0,seq=0;
  const sf={async query(q){const m=q.match(/Title = '([^']+)'/);const t=m&&m[1];const out=rows.filter(r=>r.Title===t).sort((a,b)=>b.seq-a.seq);return {records:out,done:true};},
    async delete(o,id){const i=rows.findIndex(r=>r.ContentDocumentId===id);if(i>=0)rows.splice(i,1);return {success:true};}};
  return {shared:true,mem,rows,sf,title:(t,id)=>'CFSMonthlyReview_v1_'+t+'_'+id,
    async createVersion(v){const id='068'+String(++seq).padStart(15,'0');rows.push({...v,Id:id,ContentDocumentId:'069'+String(seq).padStart(15,'0'),CreatedDate:new Date().toISOString(),seq});return {id};},
    async get(t,id){return mem[id]||null;},
    async put(t,id,v,exp){const cur=mem[id];if(exp!==undefined&&(cur?.revision??null)!==exp)throw Error('This record changed. Reload and try again.');mem[id]={...v,revision:'r'+(++n),updatedAt:'now'};return mem[id];}};};
const draft=()=>({window:{start:'2026-11-16',end:'2027-01-29'},projects:[{id:'p1',name:'M1: Baseline'}],
  epics:[1,2,3].map(i=>({id:'e'+i,projectId:'p1',name:'Epic '+i,theme:'R',line:'ABL',workstreams:[{id:'w'+i,name:'WS '+i,days:1}]}))});
const ctxOf=store=>b=>({request:{body:b},sf:{},gus:{},store});
let eid=0;const edit=(ops,cid='tab1')=>({id:'ed'+String(++eid).padStart(8,'0'),cid,ops});

test('the server and browser copies of the plan ops are the same file',()=>{
  const r=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');assert.equal(r('backend/plan-ops.js'),r('public/plan-ops.js'));
});
test('diff then apply reproduces the edited plan',()=>{
  const a=draft(),b=JSON.parse(JSON.stringify(a));
  b.epics[0].name='X';b.epics[1].workstreams[0].days=4;b.epics[1].workstreams.push({id:'w9',name:'New',days:2});b.epics.splice(2,1);
  b.epics.unshift({id:'e7',projectId:'p1',name:'Seven',workstreams:[]});b.people={U1:{name:'A'}};b.hiddenEng=['005x'];b.deleted=[{gusId:'a1x000000000001AAA'}];b.sync={push:5,pull:0,v:2};delete b.epics[0].theme;
  const out=applyOps(JSON.parse(JSON.stringify(a)),diffOps(a,b));assert.deepEqual(out,b);
});
test('ten people saving at once: every edit lands, nobody gets a conflict, no revision check',async()=>{
  const store=mkStore(),ctx=ctxOf(store);
  assert.equal((await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}))).ok,true);
  const base=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;
  const changes=[p=>{p.epics[0].name='R1';},p=>{p.epics[1].theme='G';},p=>{p.epics[2].priority=2;},p=>{p.epics[0].workstreams[0].days=5;},p=>{p.epics[1].workstreams[0].days=7;},
    p=>{p.epics[2].workstreams[0].days=9;},p=>{p.epics[0].theme='B';},p=>{p.epics[1].name='R2';},p=>{p.epics[2].name='R3';},p=>{p.epics.push({id:'e9',projectId:'p1',name:'New',line:'ABL',workstreams:[]});}];
  const rs=await Promise.all(changes.map((f,i)=>{const mine=JSON.parse(JSON.stringify(base));f(mine);return handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(diffOps(base,mine),'tab'+i)}));}));
  rs.forEach(r=>assert.equal(r.ok,true,JSON.stringify(r)));
  const p=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan,e=id=>p.epics.find(x=>x.id===id);
  assert.equal(e('e1').name,'R1');assert.equal(e('e1').theme,'B');assert.equal(e('e2').theme,'G');assert.equal(e('e2').name,'R2');assert.equal(e('e3').priority,2);assert.equal(e('e3').name,'R3');
  assert.deepEqual(p.epics.map(x=>x.workstreams[0]&&x.workstreams[0].days),[5,7,9,undefined]);assert.ok(e('e9'));
  // A teammate's open planner gets the edits it did not make, not its own.
  const pe=(await handleRequest(ctx({action:'plan-edits',teamId:T,after:0,cid:'tab0'}))).payload;assert.equal(pe.edits.length,9);assert.equal(pe.own.length,1);
});
test('same field from two people: the later save wins, silently',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const base=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;
  for(const nm of ['A','B']){const m=JSON.parse(JSON.stringify(base));m.epics[0].name=nm;await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(diffOps(base,m))}));await new Promise(r=>setTimeout(r,3));}
  assert.equal((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.epics[0].name,'B');
});
test('a retried edit (same id) is applied once; a half-written edit is ignored',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const ed=edit([{o:'wa',e:'e1',w:'w5',v:{id:'w5',name:'Once',days:1}}]);
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:ed}));await handleRequest(ctx({action:'plan-edit',teamId:T,edit:ed}));
  store.rows.push({Title:'CFSMonthlyReview_v1_settings_pedit-'+T,Description:'cfse1:zzzzzzzzzz.abc:0:2:xxxx',seq:999,ContentDocumentId:'069000000000000999'});
  const p=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;assert.equal(p.epics[0].workstreams.filter(w=>w.id==='w5').length,1);
});
test('fold writes settled edits into the full copy, deletes their rows, and keeps newer ones in the journal',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'ef',e:'e1',k:'name',v:'Old edit'}])}));
  const realNow=Date.now;Date.now=()=>realNow()+60000;
  try{
    await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'ef',e:'e2',k:'name',v:'New edit'}])}));
    const r=await handleRequest(ctx({action:'plan-compact',teamId:T}));assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.payload.folded,1);
    assert.equal(store.mem['plan-'+T].plan.epics[0].name,'Old edit');assert.equal(store.mem['plan-'+T].plan.epics[1].name,'Epic 2');assert.equal(store.rows.filter(x=>/pedit/.test(x.Title)).length,1);
    const p=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;assert.equal(p.epics[0].name,'Old edit');assert.equal(p.epics[1].name,'New edit');
    // An old browser's full save does not move the cursor back or drop folded edits.
    await handleRequest(ctx({action:'plan-save',teamId:T,plan:{...p,editCur:1},revision:store.mem['plan-'+T].revision}));
    assert.ok(store.mem['plan-'+T].plan.editCur>1);
  }finally{Date.now=realNow;}
});
test('pull from GUS is off by default and for plans saved before the setting was global',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:{...draft(),sync:{push:5,pull:5}},revision:null}));
  assert.deepEqual((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.sync,{push:5,pull:0,v:2});
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'rk',k:'sync',v:{push:15,pull:10,v:2}}])}));
  assert.deepEqual((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.sync,{push:15,pull:10,v:2});
});
test('the first epic waiting for GUS is kept (whole gq list in one edit), and entries for unknown epics are dropped',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const id=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.epics[0].id,t=Date.now()-1000;
  const r=await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'rk',k:'gq',v:{[id]:t,nosuch:t}}])}));assert.equal(r.ok,true,JSON.stringify(r.error));
  assert.deepEqual((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.gq,{[id]:t});
});
test('two planners adding or clearing epics waiting for GUS never wipe each other (gq goes entry by entry)',async()=>{
  assert.deepEqual(diffOps({epics:[]},{epics:[],gq:{e1:5}}),[{o:'rs',k:'gq',s:'e1',v:5}]);
  assert.deepEqual(diffOps({epics:[],gq:{e1:5}},{epics:[]}),[{o:'rs',k:'gq',s:'e1',d:1}]);
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const g=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan,[a,b]=g.epics.map(e=>e.id),t=Date.now()-1000;assert.ok(a&&b);
  const {gq:_,...base}=g;await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(diffOps(base,{...base,gq:{[a]:t}}))}));
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(diffOps(base,{...base,gq:{[b]:t+1}}))}));
  assert.deepEqual((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.gq,{[a]:t,[b]:t+1});
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(diffOps({...base,gq:{[a]:t}},base))}));
  assert.deepEqual((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.gq,{[b]:t+1});
});
test('plan edits are refused when malformed',async()=>{
  const store=mkStore(),ctx=ctxOf(store);
  for(const ops of [[],[{o:'zz'}],[{o:'ef',e:'__proto__',k:'x',v:1}]]){const r=await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit(ops)}));assert.equal(r.ok,false);}
  assert.equal((await handleRequest(ctx({action:'plan-edit',teamId:T,edit:{id:'bad id',ops:[{o:'rk',k:'x',v:1}]}}))).ok,false);
});
test('edit values are cleaned like a full save before teammates receive them (no markup, unknown fields or bad links)',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const bad='<img src=x onerror=alert(1)>';
  const r=await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'ef',e:'e1',k:'description',v:bad},{o:'ef',e:'e1',k:'doc',v:'javascript:alert(1)'},{o:'ef',e:'e2',k:'name',v:'x'.repeat(400)},
    {o:'ea',e:'e8',v:{id:'e8',projectId:'p1',name:'Evil',description:bad,onclick:bad,workstreams:[{id:'w8',name:'W',evil:bad}]}},{o:'rk',k:'evilKey',v:bad}],'tabX')}));
  assert.equal(r.ok,true,JSON.stringify(r));
  const pe=(await handleRequest(ctx({action:'plan-edits',teamId:T,after:0,cid:'other'}))).payload,ops=pe.edits[0].ops,s=JSON.stringify(ops);
  assert.ok(!s.includes('onerror')&&!s.includes('javascript:')&&!s.includes('evilKey'),s);
  assert.equal(ops.find(o=>o.o==='ef'&&o.e==='e2').v.length,255);
  const p=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;assert.ok(!JSON.stringify(p).includes('onerror'));assert.ok(p.epics.find(e=>e.id==='e8'));
});
test('the journal cursor cannot be pushed ahead through any save path',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:{...draft(),editCur:9e15},revision:null}));
  assert.ok(!(store.mem['plan-'+T].plan.editCur>Date.now()));
  const rev=store.mem['plan-'+T].revision;
  await handleRequest(ctx({action:'plan-save',teamId:T,change:{rest:{editCur:{before:0,after:9e15}}},revision:rev}));
  assert.ok(!(store.mem['plan-'+T].plan.editCur>Date.now()));
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'ef',e:'e1',k:'name',v:'Still here'}])}));
  assert.equal((await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan.epics[0].name,'Still here');
});
test('a journal read that hits the row limit never moves the cursor past edits it did not see',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  await handleRequest(ctx({action:'plan-edit',teamId:T,edit:edit([{o:'ef',e:'e1',k:'name',v:'Seen'}])}));
  const realQ=store.sf.query;store.sf.query=async q=>{const r=await realQ(q);const recs=[...r.records];while(recs.length<2000)recs.push({Title:'x',Description:'junk',CreatedDate:new Date().toISOString()});return {records:recs,done:true};};
  const realNow=Date.now;Date.now=()=>realNow()+60000;
  try{const r=await handleRequest(ctx({action:'plan-compact',teamId:T}));assert.equal(r.payload.folded,0);
    const g=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload;assert.ok(!(g.plan.editCur>0),String(g.plan.editCur));}
  finally{Date.now=realNow;store.sf.query=realQ;}
});
test('Save to GUS refuses to use a plan read without the journal',async()=>{
  const store=mkStore();store.sf.query=async()=>{throw Error('down');};
  const {getPlan}=require('../backend/plan');
  await assert.rejects(()=>getPlan(store,T,null,true),/could not be read/);
  assert.ok((await getPlan(store,T)).plan);
});
test('an open planner\'s poll that hits the row limit does not move its cursor past edits it did not get',async()=>{
  const store=mkStore(),ctx=ctxOf(store);await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const realQ=store.sf.query;store.sf.query=async q=>{const r=await realQ(q);const recs=[...r.records];while(recs.length<2000)recs.push({Title:'x',Description:'junk',CreatedDate:new Date().toISOString()});return {records:recs,done:true};};
  try{const pe=(await handleRequest(ctx({action:'plan-edits',teamId:T,after:12345,cid:'x'}))).payload;assert.ok(pe.cur<=12345||pe.cur===0,String(pe.cur));}
  finally{store.sf.query=realQ;}
  const pe=(await handleRequest(ctx({action:'plan-edits',teamId:T,after:0,cid:'x'}))).payload;assert.ok(pe.cur>Date.now()-60000);
});
