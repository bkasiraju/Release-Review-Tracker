/* Executive Slides, format V2 "Executive review": the layout of the executive review HTML deck the user supplied (title slide with agenda,
 * accomplishment cards per team, dark "recent issue" slides, priorities with a flagship card), authored on a 1600 x 900 design grid.
 * Only the layout and styling are reproduced here; every word on the slides comes from GUS / the planner or from what the user types.
 *   window.XS_V2_INIT(ctx) -> {css, slideHtml(s,i,deck,ro), draft(teams, notes, note), exportHtml(deck)}
 * Slide kinds (backend/exec-slides.js cleanDeck keeps exactly these fields):
 *   x2title  {kicker,title,subtitle,agenda:[],meta}
 *   x2cards  {teamId,title,subtitle,cards:[{tone:blue|green|orange|red|flag,icon,title,tag,statV,statL,body(html)}]}
 *   x2issue  {kicker,headline,steps:[{e,h,p}],fix(html),next(html),lesson(html)}
 * AI drafts use only the supplied evidence; a stat is kept only when its numbers appear in that evidence. Without AI the draft is built
 * from the same evidence (no invented numbers). */
(function(){
'use strict';
const U=s=>s.replace(/(-?\d*\.?\d+)U\b/g,'calc($1*var(--u))');
/* Every colour carries !important: lite.css forces #000 on text elements (body :where(div,span,...)). */
const CSS=U(`
html body .xs-slide.x2{background:#fff;border-radius:6px}
html body .x2-in{position:absolute;inset:0;--u:calc(100cqw/1600);display:flex;flex-direction:column;padding:52U 72U 0;background:#fff;color:#181818;font-family:"SF Sans","Salesforce Sans",-apple-system,"Helvetica Neue",Arial,sans-serif;overflow:hidden;line-height:1.25;text-align:left}
html body .x2-in *{color:inherit!important;box-sizing:border-box}
html body .x2-in .xs-ed,html body .x2-in .xs-ed1{outline:none;min-width:12U}
html body .x2-in .xs-ed1:empty::before{content:attr(data-ph);opacity:.45}
html body .x2-logo{position:absolute;right:64U;top:58U;width:92U;height:64U}
html body .x2-in h1{margin:0;font-size:50U;font-weight:700;color:#032D60!important;line-height:1.1;letter-spacing:-.01em;max-width:1300U}
html body .x2-sub{font-size:25U;font-weight:700;color:#014486!important;margin-top:8U}
html body .x2-body{flex:1;margin-top:30U;min-height:0;padding-bottom:6U;display:flex}
html body .x2-foot{height:48U;flex:0 0 48U;display:flex;justify-content:space-between;align-items:center;font-size:13U;color:#706E6B!important}
html body .x2-grid{display:grid;gap:20U;flex:1;min-height:0;min-width:0;grid-auto-rows:minmax(0,1fr)}
html body .x2-grid.n1{grid-template-columns:1fr}html body .x2-grid.n2{grid-template-columns:1fr 1fr}html body .x2-grid.n3{grid-template-columns:repeat(3,1fr)}
html body .x2-grid.n4{grid-template-columns:1fr 1fr}html body .x2-grid.n5{grid-template-columns:repeat(6,1fr)}html body .x2-grid.n5>:nth-child(-n+3){grid-column:span 2}html body .x2-grid.n5>:nth-child(n+4){grid-column:span 3}
html body .x2-grid.n6{grid-template-columns:repeat(3,1fr)}html body .x2-grid.n7,html body .x2-grid.n8{grid-template-columns:repeat(4,1fr)}
html body .x2-grid.fl{grid-template-columns:400U 1fr}html body .x2-grid.fl>.x2-grid{grid-column:2}
html body .x2-card{--k:1;--ac:#0176D3;position:relative;overflow:hidden;min-height:0;background:#F8FAFD;border:1px solid #DDE3EA;border-radius:14U;padding:calc(22U*var(--k)) 26U 18U 34U}
html body .x2-card::before{content:"";position:absolute;left:0;top:20U;bottom:20U;width:7U;border-radius:0 4U 4U 0;background:var(--ac)}
html body .x2-card.green{--ac:#2E844A}html body .x2-card.orange{--ac:#DD7A01}html body .x2-card.red{--ac:#C23934}
html body .x2-card h3{margin:0;display:flex;gap:10U;align-items:baseline;font-size:calc(23U*var(--k));font-weight:700;color:#032D60!important;line-height:1.2}
html body .x2-card h3 .x2-ic{flex:0 0 auto}html body .x2-card h3 .x2-t{flex:1}
html body .x2-tag{display:inline-block;margin-top:calc(8U*var(--k));font-size:calc(13U*var(--k));font-weight:700;color:var(--ac)!important;background:color-mix(in srgb,var(--ac) 12%,white);padding:4U 11U;border-radius:999px}
html body .x2-tag.xs-ed1:empty{display:none}html body .x2-card:hover .x2-tag.xs-ed1:empty,html body .x2-tag.xs-ed1:empty:focus{display:inline-block}
html body .x2-stat{display:flex;align-items:baseline;gap:14U;margin-top:calc(14U*var(--k));padding:calc(12U*var(--k)) 18U;border-radius:10U;background:color-mix(in srgb,var(--ac) 9%,white)}
html body .x2-stat .x2-v{font-size:calc(42U*var(--k));font-weight:700;color:var(--ac)!important;line-height:1;white-space:nowrap}
html body .x2-stat .x2-l{font-size:calc(17U*var(--k));line-height:1.3}
html body .x2-b{margin-top:calc(12U*var(--k));font-size:calc(17U*var(--k));line-height:1.42}
html body .x2-b ul{list-style:none;margin:0;padding:0}html body .x2-b li{margin:0 0 calc(8U*var(--k));padding-left:4U}
html body .x2-b ul ul{margin-top:calc(6U*var(--k));padding-left:30U;list-style:circle}html body .x2-b ul ul li{font-size:.91em;color:#3a3a3a!important;margin-bottom:5U}
html body .x2-b b,html body .x2-b strong{color:inherit!important}
html body .x2-card.flag{background:#032D60;border:0;border-radius:18U;padding:34U 34U 28U;color:#fff!important;display:flex;flex-direction:column}
html body .x2-card.flag::before{display:none}
html body .x2-card.flag .x2-pill{align-self:flex-start;background:#0176D3;color:#fff!important;font-size:14U;font-weight:700;letter-spacing:.05em;padding:6U 16U;border-radius:999px}
html body .x2-card.flag h3{color:#fff!important;font-size:calc(38U*var(--k));margin-top:22U;line-height:1.12}
html body .x2-card.flag .x2-tag{background:none;padding:0;font-size:calc(20U*var(--k));font-style:italic;font-weight:400;color:#C7E1FF!important;margin-top:10U}
html body .x2-card.flag .x2-b{margin-top:calc(24U*var(--k));font-size:calc(19U*var(--k))}html body .x2-card.flag .x2-b li{margin-bottom:calc(14U*var(--k))}
html body .x2-card.flag .x2-b ul ul li{color:#D8E8F8!important}
html body .x2-card.flag .x2-stat{background:rgba(255,255,255,.1)}html body .x2-card.flag .x2-stat .x2-v{color:#9FD4FF!important}
html body .x2-title .x2-in{background:#032D60;color:#fff!important;justify-content:center;padding:0 120U}
html body .x2-title .x2-logo{top:70U;right:90U;width:120U;height:84U}
html body .x2-kicker{font-size:22U;font-weight:700;color:#9FD4FF!important;letter-spacing:.08em;text-transform:uppercase}
html body .x2-big{font-size:64U;font-weight:700;margin-top:16U;line-height:1.12;max-width:1250U}
html body .x2-tsub{font-size:27U;margin-top:22U;opacity:.92}
html body .x2-agenda{display:flex;gap:14U;margin-top:28U;flex-wrap:wrap}html body .x2-agenda>div{border:1.5px solid rgba(255,255,255,.4);border-radius:999px;padding:8U 18U;font-size:17U}
html body .x2-bar{height:10U;background:#0176D3;margin:64U -120U 32U}
html body .x2-meta{font-size:20U;line-height:1.6}
html body .x2-issue .x2-in{--k:1;background:radial-gradient(1200px 600px at 85% -10%,#0B4A8F 0%,#032D60 55%,#021B3A 100%);color:#fff!important}
html body .x2-chip{display:inline-flex;align-items:center;gap:10U;align-self:flex-start;background:#C23934;color:#fff!important;font-size:15U;font-weight:700;letter-spacing:.1em;padding:7U 16U;border-radius:999px;text-transform:uppercase}
html body .x2-chip .x2-dot{width:9U;height:9U;border-radius:50%;background:#fff}
html body .x2-hl{font-size:calc(46U*var(--k));font-weight:700;line-height:1.12;margin-top:18U;max-width:1340U}
html body .x2-chain{display:flex;align-items:stretch;margin-top:calc(28U*var(--k))}
html body .x2-step{flex:1;min-width:0;padding:calc(22U*var(--k)) 28U;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:16U}
html body .x2-step:last-child{background:linear-gradient(160deg,rgba(194,57,52,.55),rgba(194,57,52,.25));border-color:#FF8A80;box-shadow:0 0 40U rgba(255,90,80,.35)}
html body .x2-step .x2-n{font-size:13U;font-weight:700;letter-spacing:.12em;color:#9FD4FF!important}
html body .x2-step .x2-e{font-size:calc(44U*var(--k));margin-top:6U;line-height:1.1}
html body .x2-step .x2-h{font-size:calc(28U*var(--k));font-weight:700;margin-top:6U}
html body .x2-step .x2-p{font-size:calc(20U*var(--k));line-height:1.4;color:#D8E8F8!important;margin-top:10U}
html body .x2-arrow{flex:0 0 54U;display:flex;align-items:center;justify-content:center;font-size:34U;color:#FF8A80!important}
html body .x2-lower{display:grid;grid-template-columns:1fr 1.4fr;gap:22U;margin-top:calc(20U*var(--k))}
html body .x2-panel{border-radius:16U;padding:calc(22U*var(--k)) 26U}
html body .x2-panel h3{margin:0 0 4U;font-size:calc(22U*var(--k));font-weight:700;letter-spacing:.04em;text-transform:uppercase}
html body .x2-panel.fix{background:rgba(46,132,74,.22);border:1px solid rgba(120,220,150,.45)}html body .x2-panel.fix h3{color:#8FE3A8!important}
html body .x2-panel.next{background:#fff;color:#181818!important}html body .x2-panel.next h3{color:#0176D3!important}
html body .x2-panel .x2-b{font-size:calc(21U*var(--k));margin-top:calc(16U*var(--k))}html body .x2-panel .x2-b li{margin-bottom:calc(14U*var(--k))}
html body .x2-lesson{margin-top:calc(18U*var(--k));display:flex;align-items:center;gap:18U;background:linear-gradient(90deg,rgba(27,150,255,.30),rgba(27,150,255,.06));border-left:6U solid #1B96FF;border-radius:12U;padding:calc(18U*var(--k)) 26U;font-size:calc(22U*var(--k));line-height:1.35}
html body .x2-lesson .x2-lic{font-size:34U}html body .x2-lesson b,html body .x2-lesson strong{color:#9FD4FF!important}html body .x2-lesson .xs-ed{flex:1}
html body .x2-issue .x2-spacer{flex:1}html body .x2-issue .x2-foot{color:#9FB3CC!important}
html body .x2-in .xs-ed:hover,html body .x2-in .xs-ed1:hover{background:rgba(27,150,255,.10);border-radius:3px}
html body .x2-in .xs-ed:focus,html body .x2-in .xs-ed1:focus{box-shadow:0 0 0 2px #1B96FF;border-radius:3px}
html body .x2-in .xs-fit.xs-over,html body .x2-card.xs-over{box-shadow:inset 0 -4px 0 #C23934}
html body .xs-deck.xs-show .xs-over,body.xs-printing .xs-over{box-shadow:none!important}
html body .xs-fmt{display:inline-flex;border:1px solid #c9d6e2;border-radius:8px;overflow:hidden}
html body .xs-fmt button{border:0;background:#fff;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer;color:#16324a!important}
html body .xs-fmt button[aria-pressed=true]{background:#e8f4fd;font-weight:700;color:#014486!important}
html body .xs-pick{width:min(620px,100%)}html body .xs-pick label.xs-opt{display:flex;gap:10px;align-items:flex-start;border:1px solid #c9d6e2;border-radius:10px;padding:10px 12px;margin:0 0 8px;cursor:pointer}
html body .xs-pick label.xs-opt:has(input:checked){border-color:#0176D3;background:#f3f9fe}html body .xs-pick .xs-opt b{display:block;font-size:14px;color:#032d60!important}
html body .xs-pick .xs-opt span{font-size:12.5px;line-height:1.4;color:#16324a!important}
html body .xs-pick textarea{width:100%;min-height:130px;font:inherit;font-size:13px;padding:8px;border:1px solid #c9d6e2;border-radius:8px;resize:vertical}
html body .xs-pick .xs-hint{font-size:12px;color:#475569!important;margin:4px 0 0}
`);
const LOGO='<svg class="x2-logo" viewBox="0 0 120 84" aria-hidden="true"><g fill="#1B96FF" stroke="none"><circle cx="38" cy="34" r="24"/><circle cx="64" cy="26" r="22"/><circle cx="88" cy="38" r="22"/><circle cx="30" cy="54" r="20"/><circle cx="58" cy="58" r="22"/><circle cx="86" cy="56" r="20"/></g><text x="60" y="50" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="17" font-style="italic" fill="#fff" stroke="none">salesforce</text></svg>';
const TONES=['blue','green','orange'];

window.XS_V2_INIT=function(ctx){
  const {esc,clip,strip,firstSentence,LABEL}=ctx;
  if(!document.getElementById('xs-v2-css')){const st=document.createElement('style');st.id='xs-v2-css';st.textContent=CSS;document.head.appendChild(st);}
  /* ro = read-only (HTML export): plain elements instead of editable boxes. */
  const E=ro=>({
    t:(f,txt,cls,ph)=>ro?`<div class="${cls||''}">${esc(txt||'')}</div>`:`<div class="xs-ed1 ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-label="${esc(ph||f)}" data-ph="${esc(ph||'')}">${esc(txt||'')}</div>`,
    h:(f,html,cls,ph)=>ro?`<div class="${cls||''}">${html||''}</div>`:`<div class="xs-ed ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-multiline="true" aria-label="${esc(ph||f)}">${html||''}</div>`});
  const footer=(deck,i)=>{const t=(deck.slides||[]).find(x=>x.kind==='x2title');return `<div class="x2-foot"><span>${esc(clip((t&&t.title)||'Executive review',140))} | Salesforce Internal</span><span>${i+1}</span></div>`;};
  function card(c,p,e){
    const fl=c.tone==='flag';
    return `<div class="x2-card ${esc(c.tone||'blue')} xs-fit" data-kmin="0.55" data-kmax="1">${fl?'<span class="x2-pill">FLAGSHIP</span>':''}
      <h3>${fl?'':`<span class="x2-ic">${e.t(p+'.icon',c.icon,'','icon')}</span>`}${e.t(p+'.title',c.title,'x2-t','Card title')}</h3>
      ${e.t(p+'.tag',c.tag,'x2-tag','tag')}
      ${c.statV?`<div class="x2-stat"><div class="x2-v">${e.t(p+'.statV',c.statV,'','stat')}</div><div class="x2-l">${e.t(p+'.statL',c.statL,'','stat label')}</div></div>`:''}
      ${e.h(p+'.body',c.body,'x2-b','card text')}</div>`;
  }
  function slideHtml(s,i,deck,ro){
    const e=E(ro),xi=ro?'':` data-xi="${i}"`;
    if(s.kind==='x2title')return `<section class="xs-slide x2 x2-title"${xi}><div class="x2-in">${LOGO}${e.t('kicker',s.kicker,'x2-kicker','kicker')}${e.t('title',s.title,'x2-big','title')}${e.t('subtitle',s.subtitle,'x2-tsub','subtitle')}
      <div class="x2-agenda">${(s.agenda||[]).map((a,j)=>e.t('agenda.'+j,a,'','agenda item')).join('')}</div><div class="x2-bar"></div>${e.t('meta',s.meta,'x2-meta','team')}</div></section>`;
    if(s.kind==='x2issue'){
      const st=(s.steps||[]).slice(0,3).filter(x=>!ro||(x&&(x.h||x.p)));   /* the export drops empty steps */
      return `<section class="xs-slide x2 x2-issue"${xi}><div class="x2-in xs-fit" data-kmin="0.6" data-kmax="1">${LOGO}<span class="x2-chip"><span class="x2-dot"></span>Recent issue ·&nbsp;${e.t('kicker',s.kicker,'','customer / severity')}</span>
        ${e.t('headline',s.headline,'x2-hl','headline')}
        <div class="x2-chain">${st.map((x,j)=>`${j?'<div class="x2-arrow">➜</div>':''}<div class="x2-step"><div class="x2-n">STEP ${j+1}</div>${e.t(`steps.${j}.e`,x.e,'x2-e','icon')}${e.t(`steps.${j}.h`,x.h,'x2-h','step')}${e.t(`steps.${j}.p`,x.p,'x2-p','what happened')}</div>`).join('')}</div>
        <div class="x2-lower"><div class="x2-panel fix"><h3>🧯 Stabilized</h3>${e.h('fix',s.fix,'x2-b','stabilized')}</div><div class="x2-panel next"><h3>🎯 Next steps</h3>${e.h('next',s.next,'x2-b','next steps')}</div></div>
        ${s.lesson||!ro?`<div class="x2-lesson"><span class="x2-lic">💡</span>${e.h('lesson',s.lesson,'','bottom line')}</div>`:''}<div class="x2-spacer"></div>${footer(deck,i)}</div></section>`;
    }
    const cs=s.cards||[],fl=cs.length>1&&cs[0].tone==='flag';
    const grid=fl?`<div class="x2-grid fl">${card(cs[0],'cards.0',e)}<div class="x2-grid n${Math.min(cs.length-1,8)}">${cs.slice(1).map((c,j)=>card(c,'cards.'+(j+1),e)).join('')}</div></div>`
      :`<div class="x2-grid n${Math.min(cs.length,8)||1}">${cs.map((c,j)=>card(c,'cards.'+j,e)).join('')}</div>`;
    return `<section class="xs-slide x2 x2-cards"${xi}><div class="x2-in">${LOGO}${e.t('title',s.title,'','slide title').replace('<div','<h1').replace(/<\/div>$/,'</h1>')}${e.t('subtitle',s.subtitle,'x2-sub','subtitle')}
      <div class="x2-body">${grid}</div>${footer(deck,i)}</div></section>`;
  }

  /* ---------- drafting ---------- */
  const ul=items=>'<ul>'+items.map(x=>`<li>${x.ic?esc(x.ic)+' ':''}${x.lead?`<b>${esc(x.lead)}:</b> `:''}${esc(x.text||'')}${x.sub&&x.sub.length?'<ul>'+x.sub.map(t=>`<li>${esc(t)}</li>`).join('')+'</ul>':''}</li>`).join('')+'</ul>';
  const tone=h=>/complete/i.test(h)?'green':/watch|risk|yellow/i.test(h)?'orange':/block|red/i.test(h)?'red':'blue';
  const hIcon=h=>/complete/i.test(h)?'✅':/watch|risk|yellow/i.test(h)?'⚠️':/block|red/i.test(h)?'⛔':'🚀';
  const sentences=s=>String(s||'').split(/(?<=[.!?])\s+/).map(x=>x.trim()).filter(x=>x.length>15);
  function winCardsNoAi(src){
    const done=e=>/complete/i.test(e.health),ok=e=>/on track|complete/i.test(e.health);
    return src.winsEpics.filter(e=>e.ai||e.update).sort((a,b)=>(done(b)-done(a))||(ok(b)-ok(a))).slice(0,8).map(e=>{
      const items=[];
      if(e.ai&&e.ai.headline)items.push({ic:'💡',lead:'Outcome',text:clip(e.ai.headline,200)});
      for(const a of (e.ai&&e.ai.accomplishments)||[])if(items.length<4)items.push({ic:'✅',text:clip(a,170)});
      if(items.length<2)for(const x of sentences(e.update))if(items.length<4&&!items.some(y=>y.text===clip(x,170)))items.push({ic:'📌',text:clip(x,170)});
      return {tone:tone(e.health),icon:hIcon(e.health),title:clip(strip(e.name),70),tag:[e.health,e.project].filter(Boolean).join(' · '),statV:'',statL:'',body:ul(items)};});
  }
  function planCardsNoAi(src){
    return src.planEpics.slice(0,11).map((e,j)=>({tone:j===0?'flag':TONES[(j-1)%3],icon:'🎯',title:clip(strip(e.name),80),
      tag:j===0?clip(e.smartGoal||e.outcome||'',140):[e.line,e.priority!==''?'P'+e.priority:'',e.project].filter(Boolean).join(' · '),statV:'',statL:'',
      body:ul([...(j?[{ic:'🎯',lead:'Goal',text:clip(e.smartGoal||'',220)}]:[]),...(e.outcome?[{ic:'📈',lead:'Outcome',text:clip(e.outcome,160)}]:[]),...(j===0&&e.project?[{ic:'📁',text:clip(e.project,80)}]:[])].filter(x=>x.text))}));
  }
  const SYS='You write slides of an executive review deck for VP / SVP leadership. Use ONLY the supplied evidence; never invent work, numbers, dates, customers, teams or people. '+
    'Reply with one JSON object only: {"wins":[{"theme":"","cards":[CARD]}],"priorities":[{"theme":"","cards":[CARD]}]} where CARD is '+
    '{"icon":"one emoji","title":"","tag":"short status phrase","stat":{"v":"","l":""},"bullets":[{"ic":"one emoji","lead":"","text":"","sub":[""]}]}. '+
    'wins: 1-2 slides, each with a short theme (e.g. "Powering the Platform") and 2-4 cards, one card per significant delivered or near-delivered result of the wins release (prefer Completed / On Track epics and AI summarised accomplishments). '+
    'priorities: 1-2 slides of 3-5 cards from the plans list, KEEPING THE GIVEN ORDER; the first card of the first slide is the top-ranked item (shown as the flagship); every priority CARD also has "rank": the number of its line in the plans list, and "epic": that line\'s epic name copied exactly (without the number or the [ATL P0] part). '+
    '"title" 3-8 words; "tag" a status such as "Pilot complete" or "GA in 268" only if the evidence says so, else the health; "stat" only when the evidence states that number (copy it exactly), else {"v":"","l":""}; '+
    '2-5 bullets per card, "lead" 1-4 words (optional), "text" one crisp sentence (at most 22 words), "sub" 0-2 short sub-points. No markdown.';
  const SYS_ISSUE='You turn the user\'s notes about recent production issues into executive "recent issue" slides. Use ONLY the notes; never add facts, numbers, customers or causes. '+
    'Reply with one JSON object only: {"issues":[{"kicker":"","headline":"one punchy sentence","steps":[{"e":"emoji","h":"2-3 words","p":"one sentence"}],"stabilized":[{"ic":"emoji","text":""}],"next":[{"ic":"emoji","text":""}],"lesson":"one sentence bottom line, may be empty"}]}. '+
    '"kicker": the customer and severity exactly as the notes name them, else "". One issue per issue described in the notes (at most 4); 1-3 steps that tell how it happened (the last one the impact), only what the notes say. No markdown.';
  /* Grounding text: only the evidence prose (names, AI summaries, updates, goals): no record IDs, ranks, timestamps or release lists. */
  const evText=src=>[...src.winsEpics.flatMap(e=>[e.name,e.ai&&e.ai.headline,...((e.ai&&e.ai.accomplishments)||[]),e.update,e.pathToGreen]),...src.planEpics.flatMap(e=>[e.name,e.smartGoal,e.outcome])].filter(Boolean).join(' \n ').toLowerCase();
  const words=s=>String(s||'').toLowerCase().match(/[a-z]{4,}/g)||[];
  const nums=s=>String(s||'').match(/\d+(?:[.,]\d+)*/g)||[];
  const hasNum=(n,h)=>new RegExp('(^|[^\\d.,])'+n.replace(/[.,]/g,'[.,]')+'(?!\\d|[.,]\\d)').test(h);
  /* Every number (whole, on number boundaries) of a text appears in h. */
  const numsIn=(t,h)=>nums(t).every(n=>hasNum(n,h));
  /* A stat is kept only when it has a number, every number of it is in the evidence and every word of its value and label is too. */
  const grounded=(v,h,l)=>{v=String(v||'').trim();if(!v||!nums(v).length)return false;return numsIn(v,h)&&numsIn(l,h)&&[...words(v),...words(l)].every(w=>h.includes(w));};
  function aiCards(list,h,fallbackTone){
    return (Array.isArray(list)?list:[]).slice(0,8).map((c,j)=>{const st=c&&c.stat||{},keep=grounded(st.v,h,st.l);
      return {rank:c&&c.rank,epic:clip(c&&c.epic,200),tone:fallbackTone(j),icon:clip(c&&c.icon,8),title:clip(c&&c.title,90),tag:clip(c&&c.tag,80),statV:keep?clip(st.v,30):'',statL:keep?clip(st.l,90):'',
        body:ul((Array.isArray(c&&c.bullets)?c.bullets:[]).slice(0,6).map(b=>({ic:clip(b&&b.ic,8),lead:clip(b&&b.lead,40),text:clip(b&&b.text,220),sub:(Array.isArray(b&&b.sub)?b.sub:[]).slice(0,3).map(x=>clip(x,140)).filter(Boolean)})).filter(b=>b.text||b.lead))};}).filter(c=>c.title);
  }
  const parseJson=out=>{const t=String(out&&(out.text||out.content||out.message)||out||''),m=t.match(/\{[\s\S]*\}/);if(!m)throw Error('no JSON');return JSON.parse(m[0]);};
  async function ask(sys,msg){let last;for(let n=0;n<2;n++){try{return parseJson(await window.AppletAI.complete('release-summary',{message:msg+(n?'\n\nYour previous reply was not valid JSON. Reply with the JSON object only.':''),systemPromptOverride:sys}));}catch(e){last=e;}}throw last||Error('AI failed');}
  /* AI priority cards are put back in plan order by their "rank" (unknown or repeated ranks are dropped); the flagship is always the
     rank-1 plan epic. If the AI left that one out, null: the caller uses the no-AI priorities, which follow the plan exactly. */
  function aiPriorities(list,src,h){
    const ranks=src.planEpics.slice(0,11).map(e=>String(e.rank)),seen=new Set(),themes=[];
    /* A card must name its ranked epic: the AI copies the epic name of its plans line into "epic", and it has to equal the plan epic at that rank
       (case and spacing aside). A card naming another epic, or none, is dropped, never relabelled. */
    const norm=x=>String(x||'').toLowerCase().replace(/\s+/g,' ').trim(),names=(c,j)=>!!norm(c.epic)&&norm(c.epic)===norm(strip(src.planEpics[j].name));
    const cs=(Array.isArray(list)?list:[]).slice(0,2).flatMap(w=>{themes.push(clip(w&&w.theme,80));return aiCards(w&&w.cards,h,()=>'blue');})
      .map(c=>({c,j:ranks.indexOf(String(c.rank).replace(/\D/g,''))})).filter(x=>x.j>=0&&names(x.c,x.j)&&!seen.has(x.j)&&seen.add(x.j)).sort((a,b)=>a.j-b.j);
    if(!cs.length||cs[0].j!==0)return null;
    const out=cs.map(({c,j},k)=>{const {rank,epic,...rest}=c;return {...rest,title:clip(strip(src.planEpics[j].name),80)||rest.title,tone:k===0?'flag':TONES[(k-1)%3]};});   // matched cards show the plan epic's own name
    return [{theme:themes[0]||'',cards:out.slice(0,5)}].concat(out.length>5?[{theme:themes[1]||'',cards:out.slice(5,11)}]:[]);
  }
  const chunk=(a,n)=>{const out=[];for(let j=0;j<a.length;j+=n)out.push(a.slice(j,j+n));return out;};
  async function teamSlides(t,src,useAi,note){
    const name=LABEL(t);let wins=null,pri=null,aiPri=null,answered=false,how='draft';
    if(useAi){note(`${name}: writing the V2 slides with AI…`);try{const j=await ask(SYS,ctx.evidence(name,src)),h=evText(src);answered=true;
      wins=(Array.isArray(j.wins)?j.wins:[]).slice(0,2).map(w=>({theme:clip(w&&w.theme,80),cards:aiCards(w&&w.cards,h,k=>TONES[k%3]).slice(0,4).map(({rank,epic,...c})=>c)})).filter(w=>w.cards.length);
      pri=aiPri=aiPriorities(j.priorities,src,h);
      if(wins.length||pri)how='ai';}catch(_){wins=pri=null;}}
    if(!wins||!wins.length){const c=winCardsNoAi(src);wins=chunk(c,4).slice(0,2).map(cs=>({theme:'',cards:cs}));}
    if(!pri||!pri.length){const c=planCardsNoAi(src);pri=c.length?[{theme:'',cards:c.slice(0,5)}].concat(c.length>5?[{theme:'',cards:c.slice(5,11)}]:[]):[];}
    const projects=cs=>[...new Set(cs.map(c=>(c.tag||'').split(' · ')[1]).filter(Boolean))].slice(0,2).join(' · ');
    const acc=wins.map((w,k)=>({kind:'x2cards',teamId:t.Id,title:`${name} ${ctx.S.wins} Accomplishments`,subtitle:w.theme||projects(w.cards)||(wins.length>1?`Highlights (${k+1} of ${wins.length})`:'Highlights'),cards:w.cards}));
    const pr=pri.map((w,k)=>({kind:'x2cards',teamId:t.Id,title:`${ctx.S.plans} Priorities`,subtitle:w.theme||(pri.length>1?`${name} (${k+1} of ${pri.length})`:name),cards:w.cards}));
    if(!acc.length)acc.push({kind:'x2cards',teamId:t.Id,title:`${name} ${ctx.S.wins} Accomplishments`,subtitle:'Highlights',cards:[{tone:'blue',icon:'ℹ️',title:'No updates found',tag:'',statV:'',statL:'',body:ul([{text:`No GUS epic updates in ${src.winReleases.join(', ')||'a '+ctx.S.wins+' release'} yet.`}])}]});
    return {acc,pr,how,priFb:answered&&!aiPri&&src.planEpics.length>0};
  }
  /* Notes -> issue slides without AI: one paragraph per issue; "Stabilized:", "Next:" and "Bottom line:" / "Lesson:" lines are recognised. */
  function issuesNoAi(notes){
    return String(notes||'').split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean).slice(0,4).map(p=>{
      const lines=p.split(/\n/).map(x=>x.trim()).filter(Boolean),pick=re=>{const out=[];for(const l of lines){const m=l.match(re);if(m)out.push(...m[1].split(/\s*;\s*|(?<=[.!?])\s+/).filter(Boolean));}return out;};
      const fix=pick(/^(?:stabili[sz]ed|mitigat\w*|fix)\s*:\s*(.+)$/i),next=pick(/^(?:next(?: steps)?)\s*:\s*(.+)$/i),lesson=pick(/^(?:bottom line|lesson|takeaway)\s*:\s*(.+)$/i).join(' ');
      const rest=lines.filter(l=>!/^(?:stabili[sz]ed|mitigat\w*|fix|next(?: steps)?|bottom line|lesson|takeaway)\s*:/i.test(l));
      /* "Kicker: text" only when the colon is followed by a space and the kicker is not a URL scheme ("At 10:30 ..." is not a kicker) */
      const head=rest.shift()||'',m0=head.match(/^([^:]{2,60}):\s+(.+)$/),m=m0&&!/^https?$/i.test(m0[1].trim())?m0:null,kicker=m?m[1]:'',all=((m?m[2]:head)+' '+rest.join(' ')).split(/(?<=[.!?])\s+/).map(x=>x.trim()).filter(Boolean);
      /* the first sentence is the headline, the rest fill the three steps (anything past the third goes into the third); the user's words only */
      const headline=all.shift()||'',st=all.length>3?[all[0],all[1],all.slice(2).join(' ')]:all;
      return {kind:'x2issue',kicker:clip(kicker,60),headline:clip(headline,160),steps:[0,1,2].map(j=>({e:['📈','⚙️','🚨'][j],h:'',p:clip(st[j]||'',st[j]&&j===2?400:200)})),
        fix:ul(fix.slice(0,4).map(x=>({ic:'🧯',text:clip(x,160)}))),next:ul(next.slice(0,4).map(x=>({ic:'🎯',text:clip(x,160)}))),lesson:lesson?`<b>Bottom line:</b> ${esc(clip(lesson,240))}`:''};});
  }
  async function issueSlides(notes,useAi,note){
    notes=String(notes||'').trim();if(!notes)return [];
    if(useAi){note('Recent issues: writing with AI from your notes…');try{const j=await ask(SYS_ISSUE,'NOTES:\n'+notes.slice(0,4000));
      /* Checked against the notes: any text with a number the notes do not have is dropped; the kicker is kept only if the notes name every word of it. */
      const nt=notes.toLowerCase(),ok=t=>numsIn(t,nt),okK=t=>ok(t)&&words(t).every(w=>nt.includes(w)),tx=(v,n)=>{const t=clip(v,n);return ok(t)?t:'';};
      const L=a=>ul((Array.isArray(a)?a:[]).slice(0,4).map(b=>({ic:clip(b&&b.ic,8),text:tx(b&&b.text,180)})).filter(b=>b.text));
      const out=(Array.isArray(j.issues)?j.issues:[]).slice(0,4).map(x=>{const st=(Array.isArray(x&&x.steps)?x.steps:[]).slice(0,3).map(s=>({e:clip(s&&s.e,8),h:tx(s&&s.h,40),p:tx(s&&s.p,220)})).filter(s=>s.p);
        while(st.length<3)st.push({e:'',h:'',p:''});const k=clip(x&&x.kicker,60),ls=tx(x&&x.lesson,240);
        return {kind:'x2issue',kicker:okK(k)?k:'',headline:tx(x&&x.headline,160),steps:st,fix:L(x&&x.stabilized),next:L(x&&x.next),lesson:ls?`<b>Bottom line:</b> ${esc(ls)}`:''};}).filter(x=>x.headline);
      if(out.length)return out;}catch(_){/* draft below */}}
    return issuesNoAi(notes);
  }
  /* Whole deck: title, every team's accomplishments, recent issues (from the user's notes), every team's priorities. */
  async function draft(pick,notes,useAi,note,title){
    const acc=[],pr=[],fails=[];let nAi=0,priFb=0;
    for(const t of pick){try{note(`${LABEL(t)}: reading GUS and the planner…`);const src=await ctx.call('xs-source',{teamId:t.Id,wins:ctx.S.wins,plans:ctx.S.plans});
      if(src.summaryNote)note(LABEL(t)+': '+src.summaryNote);const r=await teamSlides(t,src,useAi,note);if(r.how==='ai')nAi++;if(r.priFb)priFb++;acc.push(...r.acc);pr.push(...r.pr);}
      catch(e){fails.push(LABEL(t)+': '+e.message);}}
    const iss=await issueSlides(notes,useAi,note),names=pick.map(LABEL),W=ctx.S.wins,P=ctx.S.plans;
    const agenda=[`🏆 ${W} Accomplishments`,...(iss.length?['🔥 Recent Issues']:[]),`🎯 ${P} Priorities`];
    /* Regenerate keeps the user's title slide text (like V1); the agenda follows the new deck */
    const t0=title?{...title,kind:'x2title',agenda}:{kind:'x2title',kicker:names.join(' · '),title:`${names.length===1?names[0].replace(/\s*\(.*\)$/,'')+' ':''}${W} Accomplishments${iss.length?', Recent Issues':''} & ${P} Top Priorities`,
      subtitle:'Executive review',agenda,meta:names.join(', ')};
    return {slides:[t0,...acc,...iss,...pr],nAi,priFb,fails,teams:pick.length,issues:iss.length};
  }

  /* ---------- standalone HTML (one file: the slides, this CSS, keyboard / click navigation, print = one slide per page) ---------- */
  function exportHtml(deck){
    const t=(deck.slides||[]).find(x=>x.kind==='x2title'),title=esc((t&&t.title)||'Executive review');
    const base='*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;background:#1b1b1b;overflow:hidden}#deck{position:absolute;left:50%;top:50%;width:1600px;height:900px;transform-origin:center center}'+
      'html body .xs-slide{position:absolute;inset:0;container-type:inline-size;display:none;overflow:hidden}html body .xs-slide.on{display:block}'+
      '#progress{position:fixed;left:0;bottom:0;height:4px;background:#0176D3;z-index:5}@media print{@page{size:1600px 900px;margin:0}html,body{background:#fff;overflow:visible;height:auto}#deck{position:static;transform:none!important}'+
      'html body .xs-slide{display:block!important;position:relative;width:1600px;height:900px;break-after:page}#progress{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
    const js='const d=document.getElementById("deck"),s=[...d.querySelectorAll(".xs-slide")],pr=document.getElementById("progress");let c=Math.min(Math.max(parseInt(location.hash.slice(1),10)||1,1),s.length)-1;'+
      'function fit(){const k=Math.min(innerWidth/1600,innerHeight/900);d.style.transform="translate(-50%,-50%) scale("+k+")";}'+
      /* shrink-to-fit, as in the app: each .xs-fit box steps --k down from data-kmax to data-kmin until its text fits */
      'function fitText(){s.forEach(x=>{const was=x.classList.contains("on");x.classList.add("on");x.querySelectorAll(".xs-fit").forEach(n=>{const a=+n.dataset.kmax||1,b=+n.dataset.kmin||0.6;let k=a;n.style.setProperty("--k",String(k));'+
      'while(n.scrollHeight>n.clientHeight+1&&k>b+0.01){k=Math.round((k-0.05)*100)/100;n.style.setProperty("--k",String(k));}});if(!was)x.classList.remove("on");});}'+
      'function show(i){c=Math.min(Math.max(i,0),s.length-1);s.forEach((x,j)=>x.classList.toggle("on",j===c));pr.style.width=((c+1)/s.length*100)+"%";history.replaceState(null,"","#"+(c+1));}'+
      'addEventListener("resize",fit);addEventListener("keydown",e=>{if(["ArrowRight","ArrowDown","PageDown"," "].includes(e.key)){e.preventDefault();show(c+1);}else if(["ArrowLeft","ArrowUp","PageUp"].includes(e.key)){e.preventDefault();show(c-1);}'+
      'else if(e.key==="Home")show(0);else if(e.key==="End")show(s.length-1);else if(e.key==="f"||e.key==="F"){document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();}});'+
      'addEventListener("click",e=>show(e.clientX>innerWidth/2?c+1:c-1));fit();fitText();show(c);if(document.fonts)document.fonts.ready.then(fitText);';
    return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<!-- Generated by ReleaseIQ Executive Slides (V2 executive review). Navigate: arrows / Space / PageUp / PageDown / Home / End, click left or right half, F = fullscreen. Print (landscape, no margins) gives one slide per page. -->
<style>${base}${CSS}</style></head><body><div id="deck">
${(deck.slides||[]).map((s,i)=>slideHtml(s,i,deck,true)).join('\n')}
</div><div id="progress"></div><script>${js}</script></body></html>`;
  }
  return {css:CSS,slideHtml,draft,exportHtml,issuesNoAi,grounded};
};
})();
