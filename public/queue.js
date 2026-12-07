'use strict';
// Parallel I/O across epics; one active task per epic prevents self-overwrites.
(function(root){
 class EpicQueue{
  constructor(limit=4){this.limit=limit;this.pending=[];this.active=new Set();this.running=0;}
  add(key,run,priority=false){return new Promise((resolve,reject)=>{const task={key,run,resolve,reject};priority?this.pending.unshift(task):this.pending.push(task);this.drain();});}
  drain(){
   /* a key may be a list (a fetch page of several epics): the task waits until none of its keys is active, and holds them all */
   const keys=t=>Array.isArray(t.key)?t.key:[t.key];
   while(this.running<this.limit){const i=this.pending.findIndex(t=>!keys(t).some(k=>this.active.has(k)));if(i<0)break;const t=this.pending.splice(i,1)[0];keys(t).forEach(k=>this.active.add(k));this.running++;
    Promise.resolve().then(t.run).then(t.resolve,t.reject).finally(()=>{keys(t).forEach(k=>this.active.delete(k));this.running--;this.drain();});
   }
  }
 }
 if(typeof module==='object'&&module.exports)module.exports={EpicQueue};else root.EpicQueue=EpicQueue;
})(typeof globalThis!=='undefined'?globalThis:window);
