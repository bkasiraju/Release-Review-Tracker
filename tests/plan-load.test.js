'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('vm'),fs=require('fs'),path=require('path');
// A load-time error in public/plan.js leaves the Planner unregistered, so the hub silently shows Home at #/plan.
test('public/plan.js loads and registers the planner page',()=>{
  const mk=()=>new Proxy(function(){},{get:(t,k)=>k===Symbol.toPrimitive?()=>'':k==='length'?0:mk(),apply:()=>mk(),construct:()=>mk(),set:()=>true});
  const store={},reg=[];
  const ctx={console,setTimeout,clearTimeout,setInterval:()=>0,MutationObserver:class{observe(){}disconnect(){}},ResizeObserver:class{observe(){}disconnect(){}},localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}},sessionStorage:{getItem:()=>null,setItem(){}}};
  ctx.Hub=new Proxy({register:p=>reg.push(p.id),esc:s=>String(s),icon:()=>'',call:async()=>({}),team:{Id:'a',Name:'t'}},{get:(t,k)=>k in t?t[k]:mk()});
  Object.assign(ctx,{window:ctx,document:mk(),location:{hash:'#/plan'},history:mk(),navigator:{},addEventListener(){},matchMedia:()=>mk()});
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','public','plan.js'),'utf8'),ctx,{filename:'plan.js'});
  assert.ok(reg.includes('plan'));
});
