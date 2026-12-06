/* Field-level plan edits (the VegaCache delta model): every save is a small list of ops appended to the team's edit journal,
 * so two people saving at once never clash. Readers replay the ops in server-time order on top of the last full copy; the later edit of the same field wins.
 * diffOps(base, plan) -> ops   applyOps(plan, ops, keep?) -> plan (in place; keep(op) false skips an op)   opKey(op) -> what the op writes */
(function(g){
'use strict';
const isO=v=>v&&typeof v==='object'&&!Array.isArray(v);
const J=v=>JSON.stringify(v===undefined?null:v);
const idArr=a=>Array.isArray(a)&&a.every(x=>isO(x)&&x.id!=null);
const prim=a=>Array.isArray(a)&&a.every(x=>x==null||typeof x!=='object');
const BAD=new Set(['__proto__','constructor','prototype']);
const okKey=k=>typeof k==='string'&&k.length>0&&k.length<=80&&!BAD.has(k);
// Kept by the server only: never sent as an edit.
const SERVER=new Set(['epics','editCur','savedBy','_undelete']);
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
// Ids in `ids` order, then any not listed in the order they had (one order op).
function orderOf(cur,ids){
  const want=ids.filter(id=>cur.some(x=>x&&x.id===id));if(!want.length)return cur;
  const by=new Map(cur.map(x=>[x&&x.id,x])),slots=[];cur.forEach((x,i)=>{if(x&&want.includes(x.id))slots.push(i);});
  const out=cur.slice();slots.forEach((s,i)=>{out[s]=by.get(want[i]);});return out;
}
function expectOrder(baseIds,planIds){const have=new Set(baseIds);return baseIds.filter(id=>planIds.includes(id)).concat(planIds.filter(id=>!have.has(id)));}
function diffOps(base,plan){
  base=isO(base)?base:{};plan=isO(plan)?plan:{};const ops=[];
  const be=Array.isArray(base.epics)?base.epics:[],pe=Array.isArray(plan.epics)?plan.epics:[],bm=new Map(be.map(e=>[e.id,e])),pm=new Map(pe.map(e=>[e.id,e]));
  for(const e of pe){const b=bm.get(e.id);
    if(!b){ops.push({o:'ea',e:e.id,v:clone(e)});continue;}
    if(J(b)===J(e))continue;
    for(const k of new Set([...Object.keys(b),...Object.keys(e)])){if(k==='id'||k==='workstreams'||!okKey(k))continue;if(J(b[k])!==J(e[k]))ops.push(e[k]===undefined?{o:'ef',e:e.id,k,d:1}:{o:'ef',e:e.id,k,v:clone(e[k])});}
    const bw=Array.isArray(b.workstreams)?b.workstreams:[],pw=Array.isArray(e.workstreams)?e.workstreams:[],bwm=new Map(bw.map(w=>[w.id,w])),pwm=new Map(pw.map(w=>[w.id,w]));
    for(const w of pw){const x=bwm.get(w.id);if(!x){ops.push({o:'wa',e:e.id,w:w.id,v:clone(w)});continue;}
      for(const k of new Set([...Object.keys(x),...Object.keys(w)])){if(k==='id'||!okKey(k))continue;if(J(x[k])!==J(w[k]))ops.push(w[k]===undefined?{o:'wf',e:e.id,w:w.id,k,d:1}:{o:'wf',e:e.id,w:w.id,k,v:clone(w[k])});}}
    for(const x of bw)if(!pwm.has(x.id))ops.push({o:'wd',e:e.id,w:x.id});
    const bi=bw.map(w=>w.id),pi=pw.map(w=>w.id);if(J(expectOrder(bi,pi))!==J(pi))ops.push({o:'wo',e:e.id,ids:pi});
  }
  for(const b of be)if(!pm.has(b.id))ops.push({o:'ed',e:b.id});
  {const bi=be.map(e=>e.id),pi=pe.map(e=>e.id);if(J(expectOrder(bi,pi))!==J(pi))ops.push({o:'eo',ids:pi});}
  for(const k of new Set([...Object.keys(base),...Object.keys(plan)])){
    if(SERVER.has(k)||!okKey(k))continue;let a=base[k],b=plan[k];if(J(a)===J(b))continue;
    if(k==='deleted'){const g=x=>(Array.isArray(x)?x:[]).map(d=>d&&d.gusId).filter(Boolean),ga=g(a),gb=g(b);ops.push({o:'dl',add:gb.filter(x=>!ga.includes(x)),rem:ga.filter(x=>!gb.includes(x))});continue;}
    // gq (epics waiting for GUS) always goes entry by entry, so two planners adding or clearing entries never wipe each other's.
    if(k==='gq'&&(a==null||isO(a))&&(b==null||isO(b))){a=a||{};b=b||{};}
    if(isO(a)&&isO(b)){for(const s of new Set([...Object.keys(a),...Object.keys(b)])){if(!okKey(s))continue;if(J(a[s])!==J(b[s]))ops.push(b[s]===undefined?{o:'rs',k,s,d:1}:{o:'rs',k,s,v:clone(b[s])});}continue;}
    if(Array.isArray(a)&&Array.isArray(b)&&idArr(a)&&idArr(b)&&(a.length||b.length)){
      const am=new Map(a.map(x=>[x.id,x])),bmm=new Map(b.map(x=>[x.id,x]));
      for(const x of b){if(J(am.get(x.id))!==J(x))ops.push({o:'ri',k,id:x.id,v:clone(x)});}
      for(const x of a)if(!bmm.has(x.id))ops.push({o:'ri',k,id:x.id,d:1});
      const ai=a.map(x=>x.id),bi=b.map(x=>x.id);if(J(expectOrder(ai,bi))!==J(bi))ops.push({o:'ro',k,ids:bi});continue;}
    if(prim(a)&&prim(b)){ops.push({o:'rp',k,add:b.filter(x=>!a.includes(x)),rem:a.filter(x=>!b.includes(x))});continue;}
    ops.push(b===undefined?{o:'rk',k,d:1}:{o:'rk',k,v:clone(b)});
  }
  return ops;
}
// What an op writes: an edit with an older server time than the last one applied to the same thing is skipped by a browser that already shows the newer one.
function opKey(op){switch(op&&op.o){
  case 'ea':case 'ed':return 'e:'+op.e;case 'ef':return 'e:'+op.e+':'+op.k;case 'wa':case 'wd':return 'w:'+op.e+':'+op.w;case 'wf':return 'w:'+op.e+':'+op.w+':'+op.k;
  case 'wo':return 'wo:'+op.e;case 'eo':return 'eo';case 'rs':return 'r:'+op.k+':'+op.s;case 'ri':return 'r:'+op.k+':'+op.id;case 'ro':return 'ro:'+op.k;case 'dl':return 'dl:'+[...(op.add||[]),...(op.rem||[])].join(',');default:return 'r:'+(op&&op.k);}}
function applyOps(plan,ops,keep){
  if(!isO(plan))plan={};if(!Array.isArray(plan.epics))plan.epics=[];
  for(const op of (Array.isArray(ops)?ops:[])){
    if(!isO(op)||(keep&&!keep(op)))continue;
    const E=()=>plan.epics.find(x=>x&&x.id===op.e),set=(o,k)=>{if(!okKey(k))return;if(op.d)delete o[k];else o[k]=clone(op.v);};
    switch(op.o){
      // Adds only add: a replayed add never overwrites what was written to that epic or workstream since (a GUS id, a later edit).
      case 'ea':{if(!isO(op.v)||op.v.id!==op.e)break;if(!plan.epics.some(x=>x&&x.id===op.e))plan.epics.push(clone(op.v));break;}
      case 'ed':plan.epics=plan.epics.filter(x=>!(x&&x.id===op.e));break;
      case 'ef':{const e=E();if(e&&op.k!=='id'&&op.k!=='workstreams')set(e,op.k);break;}
      case 'wa':{const e=E();if(!e||!isO(op.v)||op.v.id!==op.w)break;e.workstreams=Array.isArray(e.workstreams)?e.workstreams:[];if(!e.workstreams.some(x=>x&&x.id===op.w))e.workstreams.push(clone(op.v));break;}
      case 'wd':{const e=E();if(e&&Array.isArray(e.workstreams))e.workstreams=e.workstreams.filter(x=>!(x&&x.id===op.w));break;}
      case 'wf':{const e=E(),w=e&&Array.isArray(e.workstreams)&&e.workstreams.find(x=>x&&x.id===op.w);if(w&&op.k!=='id')set(w,op.k);break;}
      case 'wo':{const e=E();if(e&&Array.isArray(e.workstreams)&&Array.isArray(op.ids))e.workstreams=orderOf(e.workstreams,op.ids);break;}
      case 'eo':if(Array.isArray(op.ids))plan.epics=orderOf(plan.epics,op.ids);break;
      case 'dl':{const cur=Array.isArray(plan.deleted)?plan.deleted:[],rem=new Set((op.rem||[]).map(x=>String(x).slice(0,15)));const out=cur.filter(d=>d&&!rem.has(String(d.gusId).slice(0,15)));
        for(const x of (op.add||[]))if(typeof x==='string'&&!out.some(d=>String(d.gusId).slice(0,15)===x.slice(0,15)))out.push({gusId:x});plan.deleted=out;break;}
      case 'rs':{if(!okKey(op.k)||SERVER.has(op.k))break;if(!isO(plan[op.k]))plan[op.k]={};set(plan[op.k],op.s);break;}
      case 'ri':{if(!okKey(op.k)||SERVER.has(op.k))break;const cur=Array.isArray(plan[op.k])?plan[op.k]:[],i=cur.findIndex(x=>x&&x.id===op.id);
        if(op.d){if(i>=0)cur.splice(i,1);}else if(isO(op.v)&&op.v.id===op.id){if(i>=0)cur[i]=clone(op.v);else cur.push(clone(op.v));}plan[op.k]=cur;break;}
      case 'ro':if(okKey(op.k)&&Array.isArray(plan[op.k])&&Array.isArray(op.ids))plan[op.k]=orderOf(plan[op.k],op.ids);break;
      case 'rp':{if(!okKey(op.k)||SERVER.has(op.k))break;const cur=Array.isArray(plan[op.k])?plan[op.k]:[],rem=new Set(op.rem||[]);plan[op.k]=cur.filter(x=>!rem.has(x)).concat((op.add||[]).filter(x=>(x==null||typeof x!=='object')&&!cur.includes(x)));break;}
      case 'rk':if(okKey(op.k)&&!SERVER.has(op.k))set(plan,op.k);break;
    }
  }
  return plan;
}
const api={diffOps,applyOps,opKey};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.PlanOps=api;
})(typeof window!=='undefined'?window:globalThis);
