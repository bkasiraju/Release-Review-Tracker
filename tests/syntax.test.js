const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const dir=path.join(__dirname,'..','public');
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.js')))
  test('public/'+f+' parses',()=>{const r=spawnSync(process.execPath,['--check',path.join(dir,f)],{encoding:'utf8'});assert.strictEqual(r.status,0,r.stderr);});
// About deck slide 7 (r115.16): public/journey.html is generated from docs/slides/ReleaseIQ-Journey.html and keeps the generic role characters only.
test('public/journey.html is current and has no game-character names',()=>{const r=spawnSync('python3',[path.join(__dirname,'..','scripts','build_journey.py'),'--check'],{encoding:'utf8'});assert.strictEqual(r.status,0,r.stdout+r.stderr);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,'journey.html'),'utf8'),/mario|peach|luigi|mushroom|toadstool|princess|\btoad\b|nintendo/i);});
