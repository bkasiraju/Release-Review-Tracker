const t=require('node:test'),a=require('node:assert'),x=require('../backend/exec-slides.js');
const TEAM='a00B0000000w4ZhIAI';
t('slide text keeps only safe formatting (shared deck: no stored XSS)',()=>{
  const h=x.cleanHtml('<ul onclick="x()"><li><b style="c">Lead</b>: text<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:1">l</a><svg onload=1><circle/></svg></li></ul><iframe src=//e></iframe>');
  a.ok(!/script|onerror|onclick|onload|<img|<a |<svg|iframe|javascript|style=/i.test(h),h);a.ok(h.includes('<ul><li><b>Lead</b>: text'),h);
  a.ok(!/<[a-z]+\s/i.test(x.cleanHtml('<div class="x" data-a=1><span id=z>t</span></div>')));
});
t('sanitizer bypasses from review stay text',()=>{
  for(const bad of ['<<x>img src=x onerror=alert(1)>','x <img src=x onerror=alert(1)//','<scr<script>x</script>ipt>alert(1)</script>','<b<img src=x onerror=1>>','<<b>img onerror=1>','<b title="a>b" onclick=1>t</b>','&lt;img src=x onerror=1&gt;','<svg/onload=1>','<IMG SRC=x ONERROR=1>']){
    const h=x.cleanHtml(bad),wrapped='<div>'+h+'</div>';
    a.ok(!/<(?!\/?(?:b|strong|i|em|u|br|ul|ol|li|p|div|span)>)/i.test(h),bad+' -> '+h);
    a.ok(!/<[a-z]+[^>]*\son[a-z]+=/i.test(wrapped),bad+' -> '+h);}
  a.equal(x.cleanHtml('a &amp; b & c <br> d'),'a &amp; b &amp; c <br> d');
});
t('deck is bounded and typed',()=>{const d=x.cleanDeck({wins:'266',plans:'26x',slides:[{kind:'team',teamId:'bad id',title:'<b>T</b>',wins:'<p>w</p>'},...Array(50).fill({kind:'title',title:'x'})]});
  a.equal(d.plans,'');a.equal(d.slides.length,40);a.equal(d.slides[0].teamId,'');a.equal(d.slides[0].title,'T');a.equal(d.slides[0].wins,'<p>w</p>');});
t('save checks the revision and stores the cleaned deck',async()=>{const m=new Map();const store={get:async(_,k)=>m.get(k)||null,put:async(_,k,v,rev)=>{const o=m.get(k);if((o?o.revision:null)!==rev)throw Error('changed');m.set(k,{...v,revision:'r'+(+(o&&o.revision||'r0').slice(1)+1)});}};
  const r=await x.save(store,{deckId:'r266-268',deck:{wins:'266',plans:'268',slides:[{kind:'team',wins:'<script>1</script><b>ok</b>'}]},revision:null},'Ann');a.equal(r.revision,'r1');
  a.equal((await x.get(store,{deckId:'r266-268'})).deck.slides[0].wins,'<b>ok</b>');
  await a.rejects(x.save(store,{deckId:'r266-268',deck:{slides:[]},revision:null}),/Someone else saved/);
  await a.rejects(x.get(store,{deckId:'../plan-x'}),/Unknown deck/);});
t('source is read-only, validates input and keeps plan order',async()=>{const qs=[];
  const sf={query:async q=>{qs.push(q);if(q.includes('ADM_Planned_Release__c'))return {records:[{Id:'a0HEE0000000R266',Name:'MQ 266'},{Id:'a0HEE0000000R268',Name:'MQ 268'}]};
    return {records:[{Id:'a3QEE0000000EP1AAA',Name:'[MQ 266] Win',Health__c:'Completed',Epic_Health_Comments__c:'<p><b>Nov 2026</b>: shipped X.</p><p><b>Oct 2026</b>: older.</p>',Path_to_Green__c:''}]};},
    update:async()=>{throw Error('no writes');},create:async()=>{throw Error('no writes');}};
  const store={get:async(_,k)=>k==='eas-a3QEE0000000EP1'?{epicSummary:{fingerprint:'old',summary:{headline:'H',accomplishments:[{text:'did X',refs:[]}]}}}:null};
  const planner={getPlan:async()=>({plan:{projects:[],epics:[{id:'e2',name:'B',releaseName:'MQ 268',line:'ABL'},{id:'e1',name:'A',releaseName:'MQ 268',line:'BTL'},{id:'e3',name:'C',releaseName:'MQ 266'}]}})};
  const r=await x.source({sf,store,planner},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r.winsEpics[0].update,'shipped X.');a.equal(r.winsEpics[0].ai.headline,'H');a.deepEqual(r.winsEpics[0].ai.accomplishments,['did X']);
  a.deepEqual(r.planEpics.map(e=>e.id),['e2','e1']);a.deepEqual(r.planEpics.map(e=>e.line),['ATL','BTL']);
  a.ok(qs.every(q=>/^SELECT /.test(q)));
  await a.rejects(x.source({sf,store,planner},{teamId:"x' OR Id!='",wins:'266',plans:'268'}),/Unknown team/);
  await a.rejects(x.source({sf,store,planner},{teamId:TEAM,wins:"266' OR",plans:'268'}),/three digits/);});
t('slide text is always balanced: crafted closers cannot break out of the slide box',()=>{
  const bal=h=>{const st=[];for(const m of h.matchAll(/<(\/?)([a-z]+)>/g)){if(m[2]==='br')continue;if(!m[1])st.push(m[2]);else if(st.pop()!==m[2])return false;}return !st.length;};
  for(const bad of ['</div></div></section><div class="x">','<div><div>open','<b><i>x</b>y</i>','</ul></li><li>z','<ul><li>a</ul></div></div>','<p>'.repeat(80)+'x','</span></span>a<span>'])
    {const h=x.cleanHtml(bad);a.ok(bal(h),bad+' -> '+h);}
  a.equal(x.cleanHtml('</div></div></section><b>x'),'<b>x</b>');
  a.equal(x.cleanHtml('<b><i>x</b>y</i>'),'<b><i>x</i></b>y');
  a.equal(x.cleanHtml('a<br/>b</br>'),'a<br>b');
  a.equal(x.cleanHtml('<ul><li><b>Lead</b>: t</li></ul>'),'<ul><li><b>Lead</b>: t</li></ul>');
  a.equal(x.cleanDeck({slides:[{wins:'<div>x'}]}).slides[0].wins,'<div>x</div>');
});
t('V2 executive review deck keeps only its typed fields, cleaned like V1',()=>{
  const d=x.cleanDeck({format:'v2',wins:'266',plans:'268',notes:'Issue A\u0007\n\nStabilized: x',extra:'drop',slides:[
    {kind:'x2title',kicker:'<b>MQ</b>',title:'T',agenda:Array(9).fill('<i>a</i>'),meta:'m',evil:'<script>'},
    {kind:'x2cards',teamId:TEAM,title:'C',cards:[...Array(10)].map((_,i)=>({tone:i?'flag':'navy;x',icon:'🎯<img src=x onerror=1>',title:'<b>t</b>',statV:'1'.repeat(60),body:'<ul onclick=1><li>ok<script>1</script></li><img src=x onerror=1>'}))},
    {kind:'x2issue',kicker:'K',headline:'<svg onload=1>H',steps:Array(5).fill({e:'📈',h:'h',p:'<b>p</b>'}),fix:'<li>f',next:'<a href=javascript:1>n</a>',lesson:'<b>L</b>'},
    {kind:'whatever',title:'x'}]});
  a.equal(d.format,'v2');a.equal(d.notes,'Issue A\n\nStabilized: x');a.ok(!('extra' in d));
  a.deepEqual(Object.keys(d.slides[0]).sort(),['agenda','kicker','kind','meta','subtitle','title']);a.equal(d.slides[0].kicker,'MQ');a.equal(d.slides[0].agenda.length,6);
  const c=d.slides[1];a.equal(c.cards.length,8);a.equal(c.cards[0].tone,'blue');a.equal(c.cards[1].tone,'flag');a.equal(c.cards[0].title,'t');a.ok(c.cards[0].statV.length<=40);
  for(const k of c.cards)a.ok(!/<(?!\/?(?:b|strong|i|em|u|br|ul|ol|li|p|div|span)>)|onclick|onerror|script/i.test(k.body+k.icon),k.body+k.icon);
  const i=d.slides[2];a.equal(i.steps.length,3);a.equal(i.steps[0].p,'p');a.ok(!/svg|onload/.test(i.headline));a.ok(!/href|<a/.test(i.next));a.equal(i.fix,'<li>f</li>');
  a.equal(d.slides[3].kind,'x2cards');
  a.equal(x.cleanDeck({slides:[]}).format,'v1');
});
/* MUST (user, 13 Dec 2026): slides for 1 or many teams find the team's releases whatever the name format, and an epic with no monthly update
   or saved AI summary is summarised from its GUS work items and their status. */
t('release names: the number may sit anywhere, but never inside a longer number',()=>{
  for(const n of ['MQ 268','268 - CARE','GCP BDS-268','[268] Scale Center','268 Warden AIOps Platform','Warden AIOps Platform 268 Planned Release'])a.ok(x.relHas(n,'268'),n);
  for(const n of ['MQ 266','12680','MQ 2681','[2268] X'])a.ok(!x.relHas(n,'268'),n);
});
t('source: "266 - CARE" style releases are found, and an epic with no update or AI summary carries its work items',async()=>{
  const q=[];const sf={query:async s=>{q.push(s);
    if(/FROM ADM_Planned_Release__c/.test(s))return {records:[{Id:'aBQEE0000008aaaAAA',Name:'266 - CARE'},{Id:'aBQEE0000008bbbAAA',Name:'268 - CARE'},{Id:'aBQEE0000008cccAAA',Name:'2660 other'}]};
    if(/FROM ADM_Epic__c/.test(s))return {records:[{Id:'a3QEE00000EP001AAA',Name:'Quiet epic',Health__c:'On Track',Epic_Health_Comments__c:''}]};
    if(/SELECT Id, Details__c FROM ADM_Work__c/.test(s))return {records:[{Id:'a07EE00000WI001AAA',Details__c:'<p>Moves reads to the new cache tier, see https://x.example/doc ask jo.doe@example.com</p>'},{Id:'a07EE00000WI002AAA',Details__c:''}]};
    if(/FROM ADM_Work__c/.test(s))return {records:[{Id:'a07EE00000WI001AAA',Epic__c:'a3QEE00000EP001AAA',Subject__c:'WS: Ship the cache',Status__c:'Closed'},{Id:'a07EE00000WI002AAA',Epic__c:'a3QEE00000EP001AAA',Subject__c:'Tune limits',Status__c:'In Progress'},{Id:'a07EE00000WI003AAA',Epic__c:'a3QEE00000EP001AAA',Subject__c:'Later',Status__c:'New'}]};
    return {records:[]};}};
  const store={get:async()=>null},planner={getPlan:async()=>({plan:{projects:[],epics:[{id:'e1',name:'Plan epic',releaseName:'268 - CARE',line:'ABL'},{id:'e2',name:'Other',releaseName:'270 - CARE'}]}})};
  const r=await x.source({sf,store,planner},{teamId:TEAM,wins:'266',plans:'268'});
  a.deepEqual(r.winReleases,['266 - CARE']);a.deepEqual(r.planReleases,['268 - CARE']);
  a.ok(/Name LIKE '%266%'/.test(q[0]),q[0]);const qe=q.find(s=>/FROM ADM_Epic__c/.test(s));a.ok(/IN \('aBQEE0000008aaaAAA'\)/.test(qe),'only the 266 release, not 2660');
  a.deepEqual(r.winsEpics[0].work,{total:3,closed:1,inProgress:1,closedTitles:['Ship the cache'],openTitles:['Tune limits'],closedDetails:['Moves reads to the new cache tier, see ask'],openDetails:['']});
  a.ok(!JSON.stringify(r).includes('_ids'),'work item ids stay on the server');a.ok(q.some(s=>/SELECT Id, Details__c FROM ADM_Work__c WHERE Id IN \('a07EE00000WI001AAA','a07EE00000WI002AAA'\)/.test(s)),'details of the listed items only');
  a.deepEqual(r.planEpics.map(e=>e.name),['Plan epic']);a.equal(r.workNote,'');
});
t('source: a failed work-item read is reported, and the slide still drafts from the epics',async()=>{
  const sf={query:async s=>{if(/FROM ADM_Planned_Release__c/.test(s))return {records:[{Id:'aBQEE0000008aaaAAA',Name:'MQ 266'}]};if(/FROM ADM_Epic__c/.test(s))return {records:[{Id:'a3QEE00000EP001AAA',Name:'E'}]};if(/FROM ADM_Work__c/.test(s))throw Error('timeout');return {records:[]};}};
  const r=await x.source({sf,store:{get:async()=>null},planner:{getPlan:async()=>null}},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r.winsEpics.length,1);a.equal(r.winsEpics[0].work,null);a.match(r.workNote,/Work items could not be read/);
});
t('source: a team with no ReleaseIQ plan for the plans release gets the GUS epics of that release as plans (user, 13 Dec 2026)',async()=>{
  const q=[];const sf={query:async s=>{q.push(s);
    if(/FROM ADM_Planned_Release__c/.test(s))return {records:[{Id:'aBQEE0000008aaaAAA',Name:'266 - Scale360'},{Id:'aBQEE0000008bbbAAA',Name:'268 - Scale360'}]};
    if(/FROM ADM_Epic__c/.test(s)&&/bbbAAA/.test(s))return {records:[{Id:'a3QEE00000PL001AAA',Name:'GUS plan epic',Priority__c:'P1',Description__c:'SMART Goal: Cut p99 by half.',Project__r:{Name:'Proj'},Planned_Release__r:{Name:'268 - Scale360'}}]};
    return {records:[]};}};
  const r=await x.source({sf,store:{get:async()=>null},planner:{getPlan:async()=>null}},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r.planFrom,'gus');a.equal(r.planEpics.length,1);
  a.deepEqual({n:r.planEpics[0].name,g:r.planEpics[0].smartGoal,l:r.planEpics[0].line,r:r.planEpics[0].rank},{n:'GUS plan epic',g:'Cut p99 by half.',l:'ATL',r:1});
  a.ok(q.some(s=>/FROM ADM_Epic__c WHERE Planned_Release__c IN \('aBQEE0000008bbbAAA'\)/.test(s)),'only the 268 release');
  // a team with planner epics in the release keeps them and never reads GUS plans
  const q2=[];const sf2={query:async s=>{q2.push(s);return /FROM ADM_Planned_Release__c/.test(s)?{records:[{Id:'aBQEE0000008bbbAAA',Name:'268 - Scale360'}]}:{records:[{Id:'a3QEE00000PL001AAA',Name:'GUS plan epic'}]};}};
  const r2=await x.source({sf:sf2,store:{get:async()=>null},planner:{getPlan:async()=>({plan:{projects:[],epics:[{id:'e1',name:'Plan epic',releaseName:'268 - Scale360',line:'ABL'}]}})}},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r2.planFrom,'plan');a.deepEqual(r2.planEpics.map(e=>e.name),['Plan epic']);a.ok(!q2.some(s=>/FROM ADM_Epic__c/.test(s)));
});
t('workOf: closed without delivering (duplicate, defunct, no fix) is never counted as a win (review r115.31)',()=>{
  const w=x.workOf([{Subject__c:'Real fix',Status__c:'Closed'},{Subject__c:'Dup',Status__c:'Closed - Duplicate'},{Subject__c:'Gone',Status__c:'Closed - Defunct'},{Subject__c:'WAD',Status__c:'Closed - No Fix - Working as Designed'},{Subject__c:'Tune',Status__c:'In Progress'}]);
  a.deepEqual(w,{total:2,closed:1,inProgress:1,closedTitles:['Real fix'],openTitles:['Tune']});
  a.equal(x.workOf([{Subject__c:'Dup',Status__c:'Closed - Duplicate'}]),null,'only non-delivered closes: no work evidence');
});
t('source: a failed plan read is reported and never replaced by GUS plans',async()=>{
  const q=[];const sf={query:async s=>{q.push(s);return /FROM ADM_Planned_Release__c/.test(s)?{records:[{Id:'aBQEE0000008bbbAAA',Name:'268 - X'}]}:{records:[{Id:'a3QEE00000PL001AAA',Name:'GUS plan epic'}]};}};
  const r=await x.source({sf,store:{get:async()=>null},planner:{getPlan:async()=>{throw Error('store down');}}},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r.planEpics.length,0);a.match(r.planError,/store down/);a.equal(r.planFrom,'');a.ok(!q.some(s=>/FROM ADM_Epic__c/.test(s)));
});
t('AI wins: a clause that only counts work items is removed, the outcome stays (user, 13 Dec 2026)',()=>{
  const src=require('fs').readFileSync(require('path').join(__dirname,'../public/exec-slides.js'),'utf8'),m=src.match(/const noCounts=(t=>[^\n]+);/);a.ok(m);
  const noCounts=eval(m[1]);
  a.equal(noCounts('Governor Limit Insights cleared pilot and GA rollout gates, with all 3 work items closed.'),'Governor Limit Insights cleared pilot and GA rollout gates.');
  a.equal(noCounts('Opt-out settings are On Track with 17 of 18 work items closed; only the settings page gate remains open.'),'Opt-out settings are On Track; only the settings page gate remains open.');
  a.equal(noCounts('The PSL limit per org rose from 5 to 20, with the core work item closed.'),'The PSL limit per org rose from 5 to 20.');
  a.equal(noCounts('Customers can now opt out from Settings.'),'Customers can now opt out from Settings.');
});
/* MUST (user, 13 Dec 2026): "dont generate same slides for every user ... fetch the deltas everytime". GUS is read on every Generate; the AI
   draft of a team is reused (no AI call) only while the evidence fingerprint, the prompt version and the 7-day TTL all still match. */
t('draft cache: same evidence reuses the draft; a GUS change, a new prompt, an old draft or a partial read do not',async()=>{
  let upd='Shipped the cache tier.',workFails=false,rosterFails=false;const mem=new Map();
  const sf={query:async s=>{if(/FROM ADM_Planned_Release__c/.test(s))return {records:[{Id:'aBQEE0000008aaaAAA',Name:'MQ 266'}]};
    if(/FROM ADM_Epic__c/.test(s))return {records:[{Id:'a3QEE00000EP001AAA',Name:'E',Health__c:'On Track',Epic_Health_Comments__c:upd}]};
    if(/ADM_Scrum_Team_Member__c/.test(s)&&rosterFails)throw Error('timeout');
    if(/FROM ADM_Work__c/.test(s)){if(workFails)throw Error('timeout');return {records:[]};}return {records:[]};}};
  const store={get:async(_,k)=>mem.get(k)||null,put:async(_,k,v,rev)=>{const o=mem.get(k);if((o?o.revision:null)!==rev)throw Error('conflict');mem.set(k,{...v,revision:String(Math.random())});return {};}};
  const ctx={sf,store,planner:{getPlan:async()=>null}},b={teamId:TEAM,wins:'266',plans:'268',fmt:'v1',rv:'abc1'};
  const r1=await x.source(ctx,b);a.equal(r1.complete,true);a.match(r1.fp,/^[a-f0-9]{64}$/);a.equal(r1.cached,undefined);
  await x.draftPut(store,{...b,fp:r1.fp,draft:{wins:[{lead:'Cache tier',text:'Reads are faster.'}]}},'Test Reviewer');
  const r2=await x.source(ctx,b);a.equal(r2.fp,r1.fp,'same evidence, same fingerprint');a.deepEqual(r2.cached.draft.wins[0].lead,'Cache tier');a.equal(r2.cached.by,'Test Reviewer','who saved the draft is recorded');
  a.equal((await x.source(ctx,{...b,fmt:'v2'})).cached,undefined,'V1 and V2 drafts are separate');
  a.equal((await x.source(ctx,{...b,rv:'abc2'})).cached,undefined,'a new prompt version writes a new draft');
  const k=[...mem.keys()][0];mem.get(k).xsDraft.at=new Date(Date.now()-x.DRAFT_TTL-1000).toISOString();a.equal((await x.source(ctx,b)).cached,undefined,'past the TTL');
  mem.get(k).xsDraft.at=new Date().toISOString();upd='Shipped the cache tier to all regions.';
  const r3=await x.source(ctx,b);a.notEqual(r3.fp,r1.fp);a.equal(r3.cached,undefined,'a GUS update (the delta) means a new draft');
  upd='Shipped the cache tier.';workFails=true;const r4=await x.source(ctx,b);a.equal(r4.complete,false);a.equal(r4.cached,undefined,'a partial read is never served from the cache');
  workFails=false;rosterFails=true;const r5=await x.source(ctx,b);a.equal(r5.complete,false,'a failed team member read is never cached (names may remain)');a.ok(/member list could not be read/.test(r5.summaryNote));
  for(const bad of [{...b,fp:'x'},{...b,fp:r1.fp,fmt:'v3'},{...b,fp:r1.fp,rv:'A B'},{...b,fp:r1.fp,draft:[1]},{...b,fp:r1.fp,draft:{x:'y'.repeat(70000)}}])await a.rejects(x.draftPut(store,{draft:{},...bad}));
});
t('GUS text on slides never names team members (user, 13 Dec 2026: no team members on slides)',()=>{const nn=x.noNames(['Ravi Kumar','Jane Doe']);
  a.equal(nn('Ravi Kumar shipped the cache tier.'),'The team shipped the cache tier.');
  a.equal(nn("Owner: Jane Doe. Fixed by Ravi's change."),"Fixed by the team's change.");
  a.equal(nn('Moved reads (Jane Doe) to the cache.'),'Moved reads to the cache.');
  a.ok(!/jdoe|@/.test(nn('Shipped it, thanks @jdoe and @[Jane Doe].')));
  a.equal(nn('Shipped it, thanks @jdoe and Jane Doe.'),'Shipped it.','thank-you clauses go with the names');
  a.equal(x.noNames(['Grant Lee'])('Grant access to the queue.'),'Grant access to the queue.','a first name that is also a word is kept');
  a.equal(nn('Mail jo@example.com about it.'),'Mail about it.','an email address is removed, never turned into a mention');
  a.equal(nn('Will review the Kafka plan.'),'Will review the Kafka plan.','ordinary words are kept');
  a.equal(x.noNames([])('Ravi shipped it.'),'Ravi shipped it.','no roster: text unchanged except mentions');
});
/* MUST (user, 14 Dec 2026): "No cutting off text with ...", "short and crisp", "Eng owners / Priority is not required", "no epic words, these are
   priorities", and a priority tile is never empty. */
t('slide text: no ellipsis, no plan header fields, crisp goal-driven lines',()=>{
  a.equal(x.clip('One sentence here. Two is longer than the limit allows for sure',40),'One sentence here.');
  a.ok(!/…/.test(x.clip('word '.repeat(200),500)));
  a.equal(x.noMeta('Eng owners (text only): the team | Priority: High\nOutcome: Implementation Health covers Data Model.'),'Implementation Health covers Data Model.');
  a.equal(x.noMeta('Eng owners (text only): Jane Doe, Ravi | Priority: P1 Outcome: Cut p99 by half.'),'Cut p99 by half.');
  a.equal(x.noMeta('Goal: Map runtime metrics to org metadata.'),'Map runtime metrics to org metadata.');
  a.equal(x.noMeta('Priority is to cut latency by half.'),'Priority is to cut latency by half.','ordinary text is kept');
  const src=require('fs').readFileSync(require('path').join(__dirname,'../public/exec-slides.js'),'utf8'),i=src.indexOf('const VERBS='),j=src.indexOf('\n',src.indexOf('const andList='));
  const f=new Function(src.slice(i,j)+';return {crisp,segments,goalVoice};')();
  const raw='Description This epic involves the work required to support the existing features and users and also enable on demand metadata collection when the user requests for the report in the Core Slack integration of trust 360 where we need to trigger a emoticon Enhance error messaging on the Slack agent to show the user what error is happening Delete metadata aft…';
  a.equal(f.crisp(raw),'Support the existing features and users and also enable on demand metadata collection.');
  a.deepEqual(f.segments(f.goalVoice(raw)).slice(1,2).map(s=>f.crisp(s)),['Enhance error messaging on the Slack agent to show the user what error is happening.']);
  a.equal(f.crisp('This epic covers Data Model and Reliability.'),'This initiative covers Data Model and Reliability.');
  for(const t of [raw,'Goal: Automatically map runtime metrics to org metadata so the team can explain every spike, join-ability across all tenants, with qualified findings for each customer…'])
    {const c=f.crisp(t);a.ok(!/…|\.\.\.|\bepic\b/i.test(c)&&c.split(' ').length<=24&&/\.$/.test(c),c);}
});
t('source: plan header fields are dropped, workstreams are sent, and a linked epic with no goal takes its GUS Description',async()=>{
  const q=[];const sf={query:async s=>{q.push(s);if(/FROM ADM_Planned_Release__c/.test(s))return {records:[{Id:'aBQEE0000008bbbAAA',Name:'268 - X'}]};
    if(/SELECT Id, Description__c FROM ADM_Epic__c WHERE Id IN/.test(s))return {records:[{Id:'a3QEE00000PL002AAA',Description__c:'<p>SMART Goal: Cut API p99 latency by half for every tenant.</p>'}]};return {records:[]};}};
  const planner={getPlan:async()=>({plan:{projects:[],epics:[
    {id:'e1',name:'Health',releaseName:'268 - X',line:'ABL',outcome:'Eng owners (text only): Jane Doe | Priority: High\nOutcome: Implementation Health covers Data Model.',workstreams:[{name:'WS: Data model checks'},{name:'Tune',wi:true}]},
    {id:'e2',gusId:'a3QEE00000PL002AAA',name:'Latency',releaseName:'268 - X',line:'ABL',workstreams:[]}]}})};
  const r=await x.source({sf,store:{get:async()=>null},planner},{teamId:TEAM,wins:'266',plans:'268'});
  a.equal(r.planEpics[0].outcome,'Implementation Health covers Data Model.');a.deepEqual(r.planEpics[0].ws,['Data model checks'],'workstreams only, prefix dropped');
  a.equal(r.planEpics[1].smartGoal,'Cut API p99 latency by half for every tenant.');a.ok(q.some(s=>/WHERE Id IN \('a3QEE00000PL002AAA'\)/.test(s)));a.equal(r.complete,true);
});
