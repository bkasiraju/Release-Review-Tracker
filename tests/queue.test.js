const {test}=require('node:test'),assert=require('node:assert/strict');const {EpicQueue}=require('../public/queue');
test('background queue bounds parallelism, serializes an epic, and continues after failure',async()=>{
 const queue=new EpicQueue(4);let active=0,peak=0;const keys=new Set(),order=[];
 const run=(key,fail=false)=>queue.add(key,async()=>{assert.ok(!keys.has(key));keys.add(key);peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,8));keys.delete(key);active--;order.push(key);if(fail)throw Error('network');return key;});
 const result=await Promise.allSettled([run('a',true),run('a'),run('b'),run('c'),run('d'),run('e')]);
 assert.equal(peak,4);assert.equal(result[0].status,'rejected');assert.equal(result[1].status,'fulfilled');assert.equal(order.length,6);
});

test('a task with a list of keys waits for, and holds, every one of them', async () => {
  const q = new EpicQueue(4), log = [], gate = () => { let r; const p = new Promise(x => { r = x; }); return [p, r]; };
  const [h1, free1] = gate(), [h2, free2] = gate();
  const save = q.add('epic:b', async () => { log.push('save'); await h1; log.push('save-end'); });
  const page = q.add(['epic:a', 'epic:b', 'epic:c'], async () => { log.push('page'); await h2; log.push('page-end'); });
  await q.add('epic:d', async () => { log.push('other'); });
  assert.deepEqual(log, ['save', 'other']);              // the page waits for epic:b; unrelated work still runs
  free1(); await save; await new Promise(r => setTimeout(r, 0));
  const c = q.add('epic:c', async () => { log.push('c'); });   // added while the page runs: must wait for it
  await new Promise(r => setTimeout(r, 5)); assert.ok(!log.includes('c'));
  free2(); await Promise.all([page, c]);
  assert.deepEqual(log, ['save', 'other', 'save-end', 'page', 'page-end', 'c']);
});
