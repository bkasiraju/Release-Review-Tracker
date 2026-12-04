/* Executive Slides: a release readout deck (title slide + one slide per team) in the CFS readout format:
 *   left "<wins> Wins 🏆" (GUS epics of the wins release: latest AI summarised update, latest epic update, health),
 *   right top "<plans> Plans 🚀" (planner epics of the plans release, in plan order),
 *   right bottom "Dependencies and Risks" (🔗 Dependencies / ⚠️ Risks from the updates and Path to Green).
 * Every text box is editable on the slide; Save shares the deck with everyone (backend xs-save, revision-checked).
 * Generation uses the GUS Apps AI when available and a grounded no-AI draft otherwise; it never invents items. */
(function(){
'use strict';
const H=window.Hub;if(!H)return;const {esc,icon,call}=H;
const DEF_TEAMS=[t=>t.short==='MQ'||/^Message Queue$/i.test(t.Name),t=>t.short==='MAPS'||/Managed Async Processing/i.test(t.Name),t=>/^Caching Services$/i.test(t.Name)];
const LABEL=t=>/^Caching Services$/i.test(t.Name)?'Caching Services':t.short==='MQ'||/^Message Queue$/i.test(t.Name)?'Message Queue (MQ)':t.short==='MAPS'?'MAPS':(t.Name||t.short||'Team');
const S={edits:0,wins:'266',plans:'268',teams:null,deck:null,revision:null,dirty:false,busy:false,savedAt:'',savedBy:'',el:null,present:-1};
const deckId=()=>'r'+S.wins+'-'+S.plans;
const ai=()=>{try{return typeof window.AppletAI?.complete==='function'&&window.AppletAI.isAvailable()===true;}catch(_){return false;}};
const li=(items,none)=>items.length?'<ul>'+items.map(x=>`<li>${x.lead?`<b>${esc(x.lead)}</b>${x.text?': ':''}`:''}${esc(x.text||'')}</li>`).join('')+'</ul>':`<ul><li>${esc(none||'')}</li></ul>`;
const clip=(s,n)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'')+'…':s;};
const strip=s=>String(s||'').replace(/^\s*\[[^\]]*\]\s*/,'').replace(/^\s*\[[^\]]*\]\s*/,'').trim();   // "[MQ 266] [GA] Name" -> "Name"
const firstSentence=s=>{s=String(s||'').replace(/^\s*(?:[A-Z][a-z]+(?: \d{4})?:\s*)/,'').trim();const m=s.match(/^(.{20,260}?[.!?])(\s|$)/);return m?m[1]:clip(s,220);};
const sentencesWith=(s,re)=>String(s||'').split(/(?<=[.!?])\s+|\s*\d+\.\s+/).map(x=>x.trim()).filter(x=>x.length>15&&re.test(x));

/* ---------- drafting ---------- */
function draftNoAi(src){
  const done=e=>/complete/i.test(e.health),ok=e=>/on track|complete/i.test(e.health);
  const wins=src.winsEpics.filter(e=>e.ai||e.update).sort((a,b)=>(done(b)-done(a))||(ok(b)-ok(a))).slice(0,5).map(e=>({lead:clip(strip(e.name),70),text:clip(e.ai&&e.ai.headline?e.ai.headline:firstSentence(e.update),210)}));
  const plans=src.planEpics.filter(e=>e.line==='ATL').concat(src.planEpics.filter(e=>e.line!=='ATL')).slice(0,4).map(e=>({lead:clip(strip(e.name),70),text:clip(e.smartGoal||e.outcome||'',140)}));
  const deps=[],risks=[];
  for(const e of src.winsEpics.concat([])){
    for(const s of sentencesWith(e.update+' '+e.pathToGreen,/\bdepend|\bblocked on|\bwaiting (?:on|for)|\bneeds? (?:from|support)|\bpartner team|\bupstream/i))if(deps.length<3&&!deps.some(d=>d.text===s))deps.push({lead:clip(strip(e.name),50),text:clip(s,130)});
    if(/watch|blocked|at risk|red|yellow/i.test(e.health)&&risks.length<3)risks.push({lead:clip(strip(e.name),50)+' ('+e.health+')',text:clip(e.pathToGreen||firstSentence(e.update),130)});
  }
  for(const e of src.winsEpics)if(risks.length<3)for(const s of sentencesWith(e.update,/\brisk|\bdelay|\bslip|\bregression|\bconcern/i))if(risks.length<3&&!risks.some(r=>r.text===s))risks.push({lead:clip(strip(e.name),50),text:clip(s,130)});
  return {wins,plans,deps,risks};
}
const SYSTEM='You write one slide of an executive release readout for engineering leadership. Use ONLY the supplied evidence; never invent work, numbers, dates, teams or people. '+
 'Reply with a JSON object only: {"wins":[{"lead":"","text":""}],"plans":[...],"dependencies":[...],"risks":[...]}. '+
 '"lead" is a 2-6 word bold phrase naming the item; "text" is one crisp sentence (at most 22 words) with the concrete outcome or metric from the evidence. '+
 'wins: 3-5 most significant delivered or near-delivered results of the wins release (prefer Completed / On Track epics and the AI summarised accomplishments). '+
 'plans: 3-4 items from the plans list, keeping the given order (ATL items first as listed), stated as the goal. '+
 'dependencies: 0-3 items only where the evidence names a dependency on another team, service or decision; empty array otherwise. '+
 'risks: 0-3 items only where the evidence shows Watch/Blocked health, a slip, a regression or an open concern; empty array otherwise. No markdown.';
function evidence(team,src){
  const w=src.winsEpics.slice(0,24).map(e=>`- ${strip(e.name)} | health: ${e.health||'n/a'}${e.ai&&e.ai.headline?` | AI headline: ${clip(e.ai.headline,240)}`:''}${e.ai&&e.ai.accomplishments.length?` | AI accomplishments: ${e.ai.accomplishments.map(x=>clip(x,200)).join(' ; ')}`:''}${e.update?` | latest update: ${clip(e.update,420)}`:''}${e.pathToGreen?` | path to green: ${clip(e.pathToGreen,220)}`:''}`).join('\n');
  const p=src.planEpics.slice(0,30).map(e=>`${e.rank}. [${e.line}${e.priority!==''?' P'+e.priority:''}] ${strip(e.name)}${e.smartGoal?` | goal: ${clip(e.smartGoal,260)}`:''}${e.outcome?` | outcome: ${clip(e.outcome,160)}`:''}`).join('\n');
  return `TEAM: ${team}\nWINS RELEASE ${src.wins} (${src.winReleases.join(', ')||'none'}), GUS epics:\n${w||'(none)'}\n\nPLANS RELEASE ${src.plans} (planner, in plan order):\n${p||'(none)'}`;
}
function parseAi(out){
  const t=String(out&&(out.text||out.content||out.message)||out||''),m=t.match(/\{[\s\S]*\}/);if(!m)throw Error('no JSON');const j=JSON.parse(m[0]);
  const L=(a,n)=>(Array.isArray(a)?a:[]).map(x=>({lead:clip(x&&x.lead,80),text:clip(x&&x.text,260)})).filter(x=>x.lead||x.text).slice(0,n);
  const r={wins:L(j.wins,6),plans:L(j.plans,6),deps:L(j.dependencies||j.deps,4),risks:L(j.risks,4)};if(!r.wins.length&&!r.plans.length)throw Error('empty');return r;
}
async function draftTeam(t,useAi,note){
  note(`${LABEL(t)}: reading GUS and the planner…`);
  const src=await call('xs-source',{teamId:t.Id,wins:S.wins,plans:S.plans});
  let d=null,how='draft';
  if(useAi){note(`${LABEL(t)}: writing with AI…`);for(let n=0;n<2&&!d;n++){try{d=parseAi(await window.AppletAI.complete('release-summary',{message:evidence(LABEL(t),src)+(n?'\n\nYour previous reply was not valid JSON. Reply with the JSON object only.':''),systemPromptOverride:SYSTEM}));how='ai';}catch(_){/* retry, then draft */}}}
  if(!d)d=draftNoAi(src);if(src.summaryNote)note(LABEL(t)+': '+src.summaryNote);
  const stats=`${src.winsEpics.length} epics in ${src.winReleases.join(', ')||'no '+S.wins+' release'} · ${src.planEpics.length} planned in ${src.planReleases.join(', ')||S.plans}`;
  return {kind:'team',teamId:t.Id,title:LABEL(t),subtitle:stats,winsTitle:`${S.wins} Wins 🏆`,plansTitle:`${S.plans} Plans 🚀`,riskTitle:'Dependencies and Risks',
    wins:li(d.wins),plans:li(d.plans),deps:li(d.deps.slice(0,2),'None reported in the GUS updates.'),risks:li(d.risks.slice(0,3),'None reported in the GUS updates.'),_how:how};
}

/* ---------- rendering ---------- */
const ed=(f,html,cls)=>`<div class="xs-ed ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-multiline="true" aria-label="${esc(f)}">${html}</div>`;
const edl=(f,txt,cls)=>`<div class="xs-ed1 ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-label="${esc(f)}">${esc(txt||'')}</div>`;
function slideHtml(s,i){
  if(s.kind==='title')return `<section class="xs-slide xs-title" data-xi="${i}"><div class="xs-logo">salesforce</div><div class="xs-tbar"></div>${edl('title',s.title,'xs-tt')}${edl('subtitle',s.subtitle,'xs-ts')}</section>`;
  return `<section class="xs-slide" data-xi="${i}"><div class="xs-head">${edl('title',s.title,'xs-h')}<div class="xs-logo">salesforce</div></div>
    <div class="xs-body"><div class="xs-panel xs-wins">${edl('winsTitle',s.winsTitle,'xs-pt')}${ed('wins',s.wins)}</div>
    <div class="xs-right"><div class="xs-panel xs-plans">${edl('plansTitle',s.plansTitle,'xs-pt')}${ed('plans',s.plans)}</div>
    <div class="xs-panel xs-risk">${edl('riskTitle',s.riskTitle,'xs-pt')}<div class="xs-sub">🔗 Dependencies</div>${ed('deps',s.deps)}<div class="xs-sub">⚠️ Risks</div>${ed('risks',s.risks)}</div></div></div>
    <div class="xs-foot">${edl('subtitle',s.subtitle,'xs-fs')}</div></section>`;
}
function status(msg,bad){const n=S.el&&S.el.querySelector('#xs-status');if(n){n.textContent=msg||'';n.classList.toggle('bad',!!bad);}}
function savedLine(){return S.dirty?'Unsaved changes':S.savedAt?`Saved ${new Date(S.savedAt).toLocaleString()}${S.savedBy?' by '+S.savedBy:''}`:S.deck?'Not saved yet':'';}
function paint(){
  const el=S.el;if(!el)return;const teams=H.teams||[];
  if(!S.teams)S.teams=DEF_TEAMS.map(f=>teams.find(f)).filter(Boolean).map(t=>t.Id);
  el.innerHTML=`<div class="executive-heading"><div><h2>${icon('publish','amber')} Executive Slides</h2><p>Release readout: ${esc(S.wins)} wins from GUS epic updates and AI summarised updates, ${esc(S.plans)} plans from the planner. Click any text on a slide to edit it, then Save.</p></div></div>
  <div class="xs-bar"><label>Wins release <input id="xs-w" class="xs-rel" value="${esc(S.wins)}" inputmode="numeric" maxlength="3" aria-label="Wins release"></label>
    <label>Plans release <input id="xs-p" class="xs-rel" value="${esc(S.plans)}" inputmode="numeric" maxlength="3" aria-label="Plans release"></label>
    <details class="xs-teams"><summary>Teams: ${esc(S.teams.map(id=>{const t=teams.find(x=>x.Id===id);return t?LABEL(t):'';}).filter(Boolean).join(', ')||'none')}</summary><div class="xs-tlist">${teams.map(t=>`<label><input type="checkbox" data-xt="${esc(t.Id)}" ${S.teams.includes(t.Id)?'checked':''}> ${esc(LABEL(t))}</label>`).join('')}</div></details>
    <span class="toolbar-spacer"></span>
    <button class="button primary" id="xs-gen" ${S.busy?'disabled':''}>${S.deck?'Regenerate':'Generate slides'}</button>
    <button class="button" id="xs-save" ${S.deck&&S.dirty&&!S.busy?'':'disabled'}>Save</button>
    <button class="button" id="xs-show" ${S.deck?'':'disabled'}>Present</button>
    <button class="button" id="xs-print" ${S.deck?'':'disabled'}>Print / PDF</button></div>
  <div class="xs-state"><span id="xs-status" role="status" aria-live="polite"></span><span id="xs-saved">${esc(savedLine())}</span>${ai()?'':'<span class="xs-noai">AI is not available here: Generate builds a draft from the same GUS evidence.</span>'}</div>
  <div class="xs-deck" id="xs-deck">${S.deck?S.deck.slides.map(slideHtml).join(''):`<div class="empty-state hub-empty"><h3>No saved deck for ${esc(S.wins)} / ${esc(S.plans)} yet</h3><p>Pick the releases and teams, then Generate slides.</p></div>`}</div>`;
}
function readBack(){
  if(!S.deck||!S.el)return;
  S.el.querySelectorAll('.xs-slide').forEach(sec=>{const s=S.deck.slides[+sec.dataset.xi];if(!s)return;sec.querySelectorAll('[data-xf]').forEach(n=>{const f=n.dataset.xf;s[f]=n.classList.contains('xs-ed1')?n.textContent.replace(/\s+/g,' ').trim():n.innerHTML;});});
}
function paintKeep(){const b=S.el&&S.el.querySelector('#xs-save');if(b){b.textContent='Save';b.disabled=!S.dirty;}}
function markDirty(){if(!S.dirty){S.dirty=true;const b=S.el.querySelector('#xs-save');if(b)b.disabled=false;}const n=S.el.querySelector('#xs-saved');if(n)n.textContent=savedLine();}

async function load(){
  S.busy=true;S.deck=null;S.revision=null;S.dirty=false;S.savedAt='';S.savedBy='';paint();status('Loading the saved deck…');
  try{const r=await call('xs-get',{deckId:deckId()});S.deck=r.deck||null;S.revision=r.revision??null;S.savedAt=r.updatedAt||'';S.savedBy=r.savedBy||'';S.busy=false;paint();status('');}
  catch(e){S.busy=false;paint();status('Could not load the saved deck: '+e.message,true);}
}
async function generate(){
  const teams=(H.teams||[]).filter(t=>S.teams.includes(t.Id)),pick=S.teams.map(id=>teams.find(t=>t.Id===id)).filter(Boolean);
  if(!pick.length){status('Pick at least one team.',true);return;}
  if(S.deck&&(S.dirty||S.savedAt)&&!(await H.confirm({title:'Regenerate slides?',message:'This replaces the text on every slide with a new draft. Your edits (and the saved deck once you Save) are replaced.',ok:'Regenerate',cancel:'Keep my slides',danger:true})))return;
  readBack();const title=S.deck&&S.deck.slides.find(s=>s.kind==='title');
  S.busy=true;paint();const useAi=ai(),slides=[title?{...title}:{kind:'title',title:`CFS Teams — ${S.plans} Release Readout`,subtitle:`${S.wins} Wins · ${S.plans} Plans · ${pick.map(LABEL).join(' · ')}`}],fails=[];let nAi=0;
  for(const t of pick){try{const s=await draftTeam(t,useAi,m=>status(m));if(s._how==='ai')nAi++;delete s._how;slides.push(s);}catch(e){fails.push(LABEL(t)+': '+e.message);}}
  S.deck={wins:S.wins,plans:S.plans,slides};S.busy=false;S.dirty=true;paint();
  status(`${slides.length-1} team slide${slides.length===2?'':'s'} drafted${useAi?` (${nAi} with AI${nAi<slides.length-1?', the rest from the GUS evidence':''})`:' from the GUS evidence'}. Review and edit, then Save.${fails.length?' Not drafted: '+fails.join('; '):''}`,!!fails.length);
}
async function save(){
  if(!S.deck)return;readBack();S.busy=true;const b=S.el.querySelector('#xs-save');if(b){b.disabled=true;b.textContent='Saving…';}
  const e0=S.edits;
  try{const r=await call('xs-save',{deckId:deckId(),deck:S.deck,revision:S.revision});S.revision=r.revision;S.savedAt=r.updatedAt;S.busy=false;
    if(S.edits!==e0){S.dirty=false;markDirty();paintKeep();status('Saved. You typed more while saving: Save again to keep that too.');return;}S.dirty=false;
    const g=await call('xs-get',{deckId:deckId()}).catch(()=>null);if(g&&g.deck&&S.edits===e0){S.deck=g.deck;S.revision=g.revision;S.savedBy=g.savedBy||'';}
    paint();status('Saved. Everyone opening '+S.wins+' / '+S.plans+' sees this deck.');window.toast?.('Executive slides saved',false);}
  catch(e){S.busy=false;if(b){b.disabled=false;b.textContent='Save';}status('Not saved: '+e.message,true);}
}
function present(){
  if(S.present>=0)return;readBack();const deck=S.el.querySelector('#xs-deck');if(!deck)return;S.present=0;deck.classList.add('xs-show');
  const show=()=>deck.querySelectorAll('.xs-slide').forEach((s,i)=>s.classList.toggle('on',i===S.present));show();
  const n=deck.querySelectorAll('.xs-slide').length,key=e=>{if(!deck.isConnected){end();return;}if(e.target.closest&&e.target.closest('[contenteditable]'))return;if(['ArrowRight','PageDown',' '].includes(e.key)){S.present=Math.min(n-1,S.present+1);show();e.preventDefault();}else if(['ArrowLeft','PageUp'].includes(e.key)){S.present=Math.max(0,S.present-1);show();e.preventDefault();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end();}};
  const end=()=>{window.removeEventListener('keydown',key,true);deck.classList.remove('xs-show');deck.querySelectorAll('.xs-slide').forEach(s=>s.classList.remove('on'));S.present=-1;if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});};
  window.addEventListener('keydown',key,true);
  const fs=()=>{if(!document.fullscreenElement){document.removeEventListener('fullscreenchange',fs);if(S.present>=0)end();}};
  if(deck.requestFullscreen)deck.requestFullscreen().then(()=>document.addEventListener('fullscreenchange',fs)).catch(()=>{});
}
function bind(el){
  el.addEventListener('click',e=>{const t=e.target;
    if(t.closest('#xs-gen'))generate();else if(t.closest('#xs-save'))save();else if(t.closest('#xs-show'))present();
    else if(t.closest('#xs-print')){readBack();document.body.classList.add('xs-printing');window.print();setTimeout(()=>document.body.classList.remove('xs-printing'),500);}
    else if(S.present>=0&&t.closest('.xs-show')&&!t.closest('[contenteditable]')){const n=el.querySelectorAll('.xs-slide').length;S.present=(S.present+1)%n;el.querySelectorAll('.xs-slide').forEach((s,i)=>s.classList.toggle('on',i===S.present));}});
  el.addEventListener('input',e=>{const n=e.target.closest('[data-xf]');if(!n)return;const sec=n.closest('.xs-slide'),sl=S.deck&&sec&&S.deck.slides[+sec.dataset.xi];if(sl)sl[n.dataset.xf]=n.classList.contains('xs-ed1')?n.textContent.replace(/\s+/g,' ').trim():n.innerHTML;S.edits++;markDirty();});
  el.addEventListener('paste',e=>{const n=e.target.closest&&e.target.closest('[data-xf]');if(!n)return;e.preventDefault();const t=(e.clipboardData||window.clipboardData).getData('text/plain');document.execCommand('insertText',false,t);});
  el.addEventListener('keydown',e=>{const n=e.target.closest&&e.target.closest('.xs-ed1');if(n&&e.key==='Enter'){e.preventDefault();n.blur();}
    if(e.target.closest&&e.target.closest('[data-xf]')&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(S.dirty)save();}});
  el.addEventListener('change',async e=>{const t=e.target;
    if(t.matches('[data-xt]')){S.teams=[...el.querySelectorAll('[data-xt]:checked')].map(x=>x.dataset.xt);const sm=el.querySelector('.xs-teams summary');if(sm)sm.textContent='Teams: '+((H.teams||[]).filter(x=>S.teams.includes(x.Id)).map(LABEL).join(', ')||'none');}
    else if(t.matches('.xs-rel')){const w=el.querySelector('#xs-w').value.trim(),p=el.querySelector('#xs-p').value.trim();if(!/^\d{3}$/.test(w)||!/^\d{3}$/.test(p)){status('Releases are three digits, e.g. 266 and 268.',true);return;}
      if(S.dirty&&!(await H.confirm({title:'Unsaved changes',message:'Switching releases drops the edits you have not saved. Continue?',ok:'Switch',cancel:'Stay',danger:true}))){el.querySelector('#xs-w').value=S.wins;el.querySelector('#xs-p').value=S.plans;return;}
      S.wins=w;S.plans=p;load();}});
}
window.addEventListener('beforeunload',e=>{if(S.dirty&&S.el&&S.el.isConnected){e.preventDefault();e.returnValue='';}});
H.register({id:'xslides',label:'Executive Slides',icon:'publish',tone:'amber',desc:'Release readout slides: wins from GUS updates, plans from the planner',needsTeam:false,
  stat:()=>({text:'Executive release readout slides (editable, saved for everyone)'}),
  render(host){host.innerHTML='<div class="xs-page"></div>';const el=host.firstChild;S.el=el;bind(el);if(S.deck&&(S.dirty||S.busy)){paint();return;}load();}});
window.RI_XS=S;   // tests
})();
