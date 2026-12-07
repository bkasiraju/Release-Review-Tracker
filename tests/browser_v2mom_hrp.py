# V2MOM → HRP V2 tracker (r115): 26 epics across 3 HRP measures. Generate, every grouping, Edit + Confirm, Owners, Export JSON/CSV, no horizontal overflow.
import os,json,tempfile,subprocess,copy,time
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
os.chdir(Path(__file__).resolve().parents[1])
MEAS=['[HRP] M1.2.4 AZ Failure Resilience via Static Stability','[HRP] M1.2.5 Support ACRC for Disaster Recovery','HRP M5.5.1 Adoption: 100% GCP']
OUT=['Dynamic traffic distribution to prevent hot keys','Client optimizations for higher throughput','DR coverage for prod cells']
with tempfile.TemporaryDirectory() as tmp:
 seed=json.loads(subprocess.check_output(['node','-e','process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))']));templates=list(seed['remote'].values());seed['remote']={};seed['docs']={k:v for k,v in seed['docs'].items() if not k.startswith('epic:')};ids=[]
 for i in range(26):
  e=copy.deepcopy(templates[i%len(templates)]);e['id']='a0B'+str(i+1).zfill(12);e['name']=f'Reliability epic {i+1}';e['project']=MEAS[i%3];e['team']=['VegaCache','Message Queue (MQ)'][i%2];e['comments']='Outcome: '+OUT[i%3]+'\n'+(e.get('comments') or '');ids.append(e['id']);seed['remote'][e['id']]=e;seed['docs']['epic:'+e['id']]=copy.deepcopy(e)
 for k,r in seed['docs'].items():
  if k.startswith('release:'):r['epicIds']=ids;r['inputLinks']='\n'.join(ids)
 f=Path(tmp)/'data.json';f.write_text(json.dumps(seed));server=subprocess.Popen(['node','server.js','--fixture'],env={**os.environ,'PORT':'8398','CFS_FIXTURE_FILE':str(f)},stdout=subprocess.PIPE,text=True)
 try:
  assert 'Release Review:' in server.stdout.readline()
  with sync_playwright() as p:
   b=p.chromium.launch();page=b.new_context(viewport={'width':1800,'height':1200},accept_downloads=True).new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("window.AppletAI={isAvailable:()=>true,complete:async(_,o)=>{await new Promise(r=>setTimeout(r,200));if(o.message.includes('All epic summaries:'))return {text:'Reliability validation is progressing, with partner readiness still pending.'};return {text:'Regional validation remains in progress.'};}};")
   page.goto('http://127.0.0.1:8398');expect(page.locator('#epic-count')).to_have_text('26')
   page.goto('http://127.0.0.1:8398/#/status');expect(page.locator('#v2-release option').first).to_be_attached()
   assert '26 epics are planned' in page.locator('#executive-status').inner_text()
   page.locator('#v2-month').fill('2026-11');page.locator('#v2-month').dispatch_event('change');expect(page.locator('#review-month')).to_have_value('2026-11')
   t=time.time();page.locator('#generate-executive').click();expect(page.locator('#method-summary .v2u')).to_have_count(3,timeout=60000);assert time.time()-t<30
   for el in page.locator('.v2u>p').all():assert 0<len(el.inner_text())<=500
   expect(page.locator('#v2-export-json')).to_be_disabled()
   c=page.locator('.v2u').first;c.locator('[data-v2=edit]').click();page.locator('.v2u-ed').fill('Static stability validation is progressing for AZ failover; partner readiness remains pending.');page.locator('[data-v2=confirm-edit]').click()
   expect(c.locator('.v2-ok')).to_be_visible();page.locator('.v2u').nth(1).locator('[data-v2=confirm]').click();expect(page.locator('.v2u .v2-ok')).to_have_count(2);expect(page.locator('#v2-export-json')).to_be_enabled()
   with page.expect_download() as d:page.locator('#v2-export-json').click()
   j=json.loads(Path(d.value.path()).read_text());assert j['format']=='hrp-v2mom-monthly-update' and j['target']=='hrpV2momTrackerV2' and len(j['updates'])==2
   u=j['updates'][0];assert u['hrpMeasureShort']=='HRP 1.2.4' and u['month']=='2026-11' and u['monthlyUpdate'].startswith('Static stability') and len(u['gusEpicIds'])>1
   with page.expect_download() as d:page.locator('#v2-export-csv').click()
   csv=Path(d.value.path()).read_text(encoding='utf-8-sig').splitlines();assert csv[0].startswith('month,hrpMeasureShort') and len(csv)==3
   page.locator('#generate-method').click();expect(page.locator('#generate-method')).to_be_enabled(timeout=60000);expect(page.locator('.v2u .v2-ok')).to_have_count(2);c=page.locator('.v2u').first;c.locator('[data-v2=reopen]').click();expect(c.locator('.v2-dr')).to_be_visible();c.locator('[data-v2=confirm]').click();expect(c.locator('.v2-ok')).to_be_visible()
   page.locator('.v2u-src').first.locator('summary').click();expect(page.locator('.v2u-src .v2-oc-h').first).to_have_text(OUT[0])
   for g,n in [('measure-team',3),('team',1),('outcome',3),('epic',1)]:
    page.select_option('#v2-group',g);expect(page.locator('.v2-sec')).to_have_count(n)
   page.select_option('#v2-group','measure-outcome')
   page.locator('#v2-owners').click();dlg=page.locator('.v2-own-dlg');expect(dlg).to_be_visible();assert dlg.locator('.cf-in').count()==0
   dlg.locator('[data-f=label]').fill('Caching Services');[x.check() for x in dlg.locator('[data-t]').all()];dlg.locator('[data-f=owner]').fill('Test Owner');dlg.locator('[data-x=save]').click();expect(dlg).to_be_hidden()
   page.locator('#generate-executive').click();expect(page.locator('.v2u-own').first).to_have_text('Test Owner',timeout=60000);expect(page.locator('.v2u-team').first).to_have_text('Caching Services')
   for w in [1280,1440,2000]:
    page.set_viewport_size({'width':w,'height':1000});page.wait_for_timeout(150);assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),w
   assert not errors,errors
   b.close()
 finally:server.terminate();server.wait(timeout=10)
print('browser_v2mom_hrp: ok')
