'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const {handleRequest}=require('../backend');
const T='a00B0000000w4ZhIAI';
const mkStore=()=>{const mem={};let n=0;return {shared:true,mem,async get(t,id){return mem[id]||null;},async put(t,id,v,exp){const cur=mem[id];if(exp!==undefined&&(cur?.revision??null)!==exp)throw Error('This record changed. Reload and try again.');mem[id]={...v,revision:'r'+(++n),updatedAt:'now'};return mem[id];}};};
const draft=()=>({window:{start:'2026-11-16',end:'2027-01-29'},projects:[{id:'p1',name:'M1: Baseline'}],
  epics:[1,2,3].map(i=>({id:'e'+i,projectId:'p1',name:'Epic '+i,theme:'R',line:'ABL',workstreams:[{id:'w'+i,name:'WS '+i,days:1}]}))});
test('the server and browser copies of the plan merge are the same file',()=>{
  const r=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');assert.equal(r('backend/plan-merge.js'),r('public/plan-merge.js'));
});
test('ten people editing different values at once all land without a reload',async()=>{
  const store=mkStore(),ctx=b=>({request:{body:b},sf:{},gus:{},store});
  const s0=await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));assert.equal(s0.ok,true);
  const base=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;
  // Every person loaded the same plan and changes one value; nobody has the newer revision.
  const edits=[['e1','name','Renamed 1'],['e2','theme','G'],['e3','priority',2],['e1','ws','w1',5],['e2','ws','w2',7],['e3','ws','w3',9],['e1','theme','B'],['e2','name','Renamed 2'],['e3','name','Renamed 3'],['add']];
  for(const ed of edits){const before=base.epics.find(e=>e.id===ed[0]);let c;
    if(ed[0]==='add')c={epics:[{id:'e9',before:null,after:{id:'e9',projectId:'p1',name:'New',theme:'R',line:'ABL',workstreams:[]}}],rest:{}};
    else{const after=JSON.parse(JSON.stringify(before));if(ed[1]==='ws')after.workstreams.find(w=>w.id===ed[2]).days=ed[3];else after[ed[1]]=ed[2];c={epics:[{id:ed[0],before,after}],rest:{}};}
    const r=await handleRequest(ctx({action:'plan-save',teamId:T,change:c}));assert.equal(r.ok,true,JSON.stringify(r));}
  const p=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan,e=id=>p.epics.find(x=>x.id===id);
  assert.equal(e('e1').name,'Renamed 1');assert.equal(e('e1').theme,'B');assert.equal(e('e2').theme,'G');assert.equal(e('e2').name,'Renamed 2');
  assert.equal(e('e3').priority,2);assert.equal(e('e3').name,'Renamed 3');
  assert.deepEqual(p.epics.map(x=>x.workstreams[0]&&x.workstreams[0].days),[5,7,9,undefined]);assert.ok(e('e9'));
});
test('a save that crosses a teammate write is re-merged on the server',async()=>{
  const store=mkStore(),ctx=b=>({request:{body:b},sf:{},gus:{},store});
  await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const base=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan;
  const put=store.put.bind(store);let once=true;
  store.put=async(t,id,v,exp)=>{if(once){once=false;const cur=store.mem[id];const pl=JSON.parse(JSON.stringify(cur.plan));pl.epics[1].name='Teammate';await put(t,id,{plan:pl},cur.revision);}return put(t,id,v,exp);};
  const after={...base.epics[0],name:'Mine'};
  const r=await handleRequest(ctx({action:'plan-save',teamId:T,change:{epics:[{id:'e1',before:base.epics[0],after}],rest:{}}}));assert.equal(r.ok,true,JSON.stringify(r));
  assert.deepEqual(r.payload.plan.epics.slice(0,2).map(e=>e.name),['Mine','Teammate']);
});
test('same value changed by two people: the later save wins and the overlap is reported',async()=>{
  const store=mkStore(),ctx=b=>({request:{body:b},sf:{},gus:{},store});
  await handleRequest(ctx({action:'plan-save',teamId:T,plan:draft(),revision:null}));
  const base=(await handleRequest(ctx({action:'plan-get',teamId:T}))).payload.plan,b=base.epics[0];
  await handleRequest(ctx({action:'plan-save',teamId:T,change:{epics:[{id:'e1',before:b,after:{...b,name:'A'}}],rest:{}}}));
  const r=await handleRequest(ctx({action:'plan-save',teamId:T,change:{epics:[{id:'e1',before:b,after:{...b,name:'B'}}],rest:{}}}));
  assert.equal(r.payload.plan.epics[0].name,'B');assert.equal(r.payload.conflicts.length,1);assert.equal(r.payload.conflicts[0].theirs,'A');
});
test('the shared GUS queue merges per epic: a clear loses to a newer stamp and never raises an overlap',async()=>{
  const {merge3}=require('../backend/plan-merge');
  let r=merge3({gq:{e1:1}},{},{gq:{e1:5}});assert.deepEqual(r.plan.gq,{e1:5});assert.equal(r.conflicts.length,0);
  r=merge3({gq:{e1:1}},{},{gq:{e1:1}});assert.equal(r.plan.gq,undefined);
  r=merge3({gq:{e1:1}},{gq:{e1:3,e2:2}},{gq:{e1:5}});assert.deepEqual(r.plan.gq,{e1:5,e2:2});assert.equal(r.conflicts.length,0);
  assert.doesNotThrow(()=>merge3({x:1},{},{x:[{id:1}]}));
  // through the server: A clears e1 while B re-stamped it
  const store=mkStore(),ctx=b=>({request:{body:b},sf:{},gus:{},store});
  const d=draft();await handleRequest(ctx({action:'plan-save',teamId:T,plan:{...d,gq:{e1:1000}}}));
  await handleRequest(ctx({action:'plan-save',teamId:T,change:{epics:[],rest:{gq:{before:{e1:1000},after:{e1:2000}}}}}));
  const r2=await handleRequest(ctx({action:'plan-save',teamId:T,change:{epics:[],rest:{gq:{before:{e1:1000},after:null}}}}));
  assert.equal(r2.ok,true,JSON.stringify(r2.error));assert.deepEqual(r2.payload.plan.gq,{e1:2000});
});
