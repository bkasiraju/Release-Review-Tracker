/* Three-way merge of release plans, so two people editing at once keep each other's changes.
 * merge3(base, mine, theirs) -> {plan, conflicts:[{path,label,mine,theirs}]}
 * Changes that do not overlap merge silently; when both sides changed the same value differently, mine wins and the overlap is reported. */
(function(g){
'use strict';
const isO=v=>v&&typeof v==='object'&&!Array.isArray(v);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const idArr=a=>Array.isArray(a)&&a.length>0&&a.every(x=>isO(x)&&x.id!=null);
const prim=a=>Array.isArray(a)&&a.every(x=>x==null||typeof x!=='object');
// Bookkeeping that every open copy of the planner rewrites on its own (GUS baselines, sync stamps): never a teammate's edit, so it never raises an overlap alert. Theirs (already saved) wins.
const SYS=new Set(['gf','gb','lastCommit','gusAt','syncedAt','updatedAt','synced']);
const core=v=>Array.isArray(v)?v.map(core):isO(v)?Object.fromEntries(Object.entries(v).filter(([k])=>!SYS.has(k)).map(([k,x])=>[k,core(x)])):v;
const nm=v=>isO(v)?(v.name||v.text||''):'';
// The GUS save queue (epic id -> time it was queued) is rewritten by every open planner. Merge it per epic: the side that changed an entry wins;
// when both did, the later time wins (a clear loses to a newer stamp). Never an overlap alert.
function mergeGq(b,a,t){
  b=isO(b)?b:{};a=isO(a)?a:{};t=isO(t)?t:{};const out={};
  for(const k of new Set([...Object.keys(b),...Object.keys(a),...Object.keys(t)])){
    const vb=b[k],va=a[k],vt=t[k];let v;
    if(va===vt)v=va;else if(va===vb)v=vt;else if(vt===vb)v=va;else v=Math.max(Number(va)||0,Number(vt)||0)||undefined;
    if(v!==undefined)out[k]=v;
  }
  return Object.keys(out).length?out:undefined;
}
function merge3(base,mine,theirs){
  const conflicts=[];
  const m=(b,a,t,path,label)=>{
    if(eq(a,t))return a;
    if(eq(b,a))return t;
    if(eq(b,t))return a;
    if(isO(a)&&isO(t)){
      const bb=isO(b)?b:{},out={},lab=nm(a)||nm(t)||label;
      for(const k of new Set([...Object.keys(a),...Object.keys(t)])){
        const inA=k in a,inT=k in t;
        if(SYS.has(k)){const v=inT?t[k]:a[k];if(v!==undefined)out[k]=v;continue;}
        if(k==='gq'&&!path.length){const v=mergeGq(bb.gq,a.gq,t.gq);if(v!==undefined)out.gq=v;continue;}
        if(!inA&&!(k in bb)){out[k]=t[k];continue;}
        if(!inT&&!(k in bb)){out[k]=a[k];continue;}
        const v=m(bb[k],inA?a[k]:undefined,inT?t[k]:undefined,path.concat(k),lab);
        if(v!==undefined)out[k]=v;
      }
      return out;
    }
    if(Array.isArray(a)&&Array.isArray(t)&&(idArr(a)||a.length===0)&&(idArr(t)||t.length===0)){
      const bb=Array.isArray(b)?b:[],bm=new Map(bb.map(x=>[x.id,x])),am=new Map(a.map(x=>[x.id,x])),tm=new Map(t.map(x=>[x.id,x]));
      const sameOrder=eq(bb.map(x=>x.id),a.map(x=>x.id));
      const order=sameOrder?t.map(x=>x.id).concat(a.filter(x=>!tm.has(x.id)&&!bm.has(x.id)).map(x=>x.id)):a.map(x=>x.id).concat(t.filter(x=>!am.has(x.id)&&!bm.has(x.id)).map(x=>x.id));
      const out=[];
      for(const id of new Set(order.concat(a.map(x=>x.id),t.map(x=>x.id)))){
        const x=am.get(id),y=tm.get(id),z=bm.get(id);
        if(x&&y){out.push(m(z,x,y,path.concat(id),nm(x)||label));continue;}
        const kept=x||y;if(!kept)continue;
        if(!z){out.push(kept);continue;}
        if(eq(z,kept)||eq(core(z),core(kept)))continue;
        conflicts.push({p:path.concat(id),path:path.concat(id).join('/'),label:(nm(kept)||label||'item')+' (deleted by '+(x?'someone else':'you')+', but edited by '+(x?'you':'someone else')+')',mine:x?'edited':'(deleted)',theirs:y?'edited':'(deleted)',deleted:true});
        out.push(kept);
      }
      return out;
    }
    if(prim(a)&&prim(t)&&(Array.isArray(b)||b==null)){
      const bb=Array.isArray(b)?b:[],drop=new Set(bb.filter(x=>!a.includes(x)||!t.includes(x)));
      return [...new Set([...a,...t])].filter(x=>!drop.has(x)||(a.includes(x)&&t.includes(x)&&!bb.includes(x)));
    }
    conflicts.push({p:path.slice(),path:path.join('/'),label:label||path[path.length-1]||'',field:path[path.length-1]||'',mine:a,theirs:t});
    return a;
  };
  const plan=m(base,mine,theirs,[],'');
  return {plan,conflicts};
}
const api={merge3};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.PlanMerge=api;
})(typeof window!=='undefined'?window:globalThis);
