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
