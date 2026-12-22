'use strict';
// MUST (r115.39 review): GUS Apps removed its review-verdict route, so scripts/deploy.py check_verdict is the gate before promote.
// It must refuse a verdict for another commit, a non-approval, blocking issues, malformed JSON and a dirty working tree.
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),HEAD='f4a998f0123456789abcdef0123456789abcdef0';
function gate(content,head=HEAD,dirty=[]){
  const f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'riq-gate-')),'v.json');fs.writeFileSync(f,content);
  const code='import sys,json;sys.path.insert(0,"scripts");import deploy\ntry:\n deploy.check_verdict(sys.argv[1],sys.argv[2],json.loads(sys.argv[3]));print("OK")\nexcept RuntimeError as e:print("NO",e)';
  const r=spawnSync('python3',['-c',code,f,head,JSON.stringify(dirty)],{cwd:ROOT,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);return r.stdout.trim();
}
const ok={recommendation:'ApproveWithCaveats',reviewedCommit:'f4a998f',blockingIssues:[],caveats:[]};
test('an approval for this exact commit with a clean tree passes',()=>{
  assert.equal(gate(JSON.stringify(ok)),'OK');assert.equal(gate(JSON.stringify({...ok,recommendation:'Approve',reviewedCommit:HEAD})),'OK');
});
test('a verdict for another commit is refused (no stale approval can promote a new build)',()=>{
  assert.match(gate(JSON.stringify({...ok,reviewedCommit:'c3d0cb5'})),/^NO .*not f4a998f/);
  for(const rc of [undefined,'',null,'f4a','f4a998fZ'])assert.match(gate(JSON.stringify({...ok,reviewedCommit:rc})),/^NO /,String(rc));
});
test('Reject, blocking issues and malformed verdicts are refused',()=>{
  assert.match(gate(JSON.stringify({...ok,recommendation:'Reject'})),/^NO .*not an approval/);
  assert.match(gate(JSON.stringify({...ok,blockingIssues:['x']})),/^NO .*blocking/);
  assert.match(gate(JSON.stringify({...ok,blockingIssues:undefined})),/^NO .*blocking/);
  assert.match(gate('{not json'),/^NO .*JSON/);assert.match(gate('[1]'),/^NO .*object/);
});
test('uncommitted changes are refused',()=>{assert.match(gate(JSON.stringify(ok),HEAD,['public/hub.js']),/^NO .*uncommitted/);});
