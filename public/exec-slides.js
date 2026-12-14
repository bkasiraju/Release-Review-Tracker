/* Executive Slides: a release readout deck (title slide + one slide per team) in the CFS readout format:
 *   left "<wins> Wins 🏆" (GUS epics of the wins release: latest AI summarised update, latest epic update, health),
 *   right top "<plans> Plans 🚀" (planner epics of the plans release, in plan order),
 *   right bottom "Dependencies and Risks" (🔗 Dependencies / ⚠️ Risks from the updates and Path to Green).
 * Every text box is editable on the slide; Save shares the deck with everyone (backend xs-save, revision-checked). Generate saves the new
 * deck straight away; later edits are saved with Save.
 * Generation uses the GUS Apps AI when available and a grounded no-AI draft otherwise; it never invents items.
 * Look and export follow the readout template (scripts/build_xs_template.py) on a widescreen 13.333 x 7.5 in slide: the in-app slides
 * place every box from window.XS_LAYOUTS (template EMU), and "Download PowerPoint" fills the template's own slide XML (window.XS_TPL,
 * loaded on demand) so the .pptx uses the template master, layouts, pictures and text formats. Panel text starts at 14pt and shrinks to fit (down to 7pt),
 * and the same scale is written into the .pptx. */
(function(){
'use strict';
const H=window.Hub;if(!H)return;const {esc,icon,call}=H;
const VER=((document.currentScript&&/[?&]v=([^&#]+)/.exec(document.currentScript.src))||[])[1]||'';
const XL=()=>window.XS_LAYOUTS||null;
const DEF_TEAMS=[t=>t.short==='MQ'||/^Message Queue$/i.test(t.Name),t=>t.short==='MAPS'||/Managed Async Processing/i.test(t.Name),t=>/^Caching Services$/i.test(t.Name)];
const LABEL=t=>/^Caching Services$/i.test(t.Name)?'Caching Services':t.short==='MQ'||/^Message Queue$/i.test(t.Name)?'Message Queue (MQ)':t.short==='MAPS'?'MAPS':(t.Name||t.short||'Team');
const S={ver:'v1',notes:'',edits:0,wins:'266',plans:'268',teams:null,deck:null,revision:null,dirty:false,busy:false,savedAt:'',savedBy:'',el:null,present:-1,_end:null};
/* r115.18 (user, 8 Dec 2026): the teams follow the TEAM picker (one team, the ticked teams, or the combined CFS readout for All teams),
   and each scope has its own saved deck. 'all' keeps the original deck ids, so the decks saved before r115.18 still open. */
const scopeOf=tm=>!tm||(tm.Id==='all'&&!tm.multi)?'all':tm.multi?tm.multi.map(t=>t.Id).sort().join(','):tm.Id;
const scopeTeams=tm=>{const teams=H.teams||[];if(tm&&tm.multi)return tm.multi.map(t=>t.Id);if(tm&&tm.Id!=='all')return [tm.Id];return DEF_TEAMS.map(f=>teams.find(f)).filter(Boolean).map(t=>t.Id);};
const tag=s=>{let h=0x811c9dc5;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return h.toString(36);}; // FNV-1a: deck ids allow [a-z0-9-] only
const deckId=(ver=S.ver)=>(ver==='v2'?'v2-r':'r')+S.wins+'-'+S.plans+(S.scope&&S.scope!=='all'?'-t'+tag(S.scope):'');
const isV2=()=>!!(S.deck&&S.deck.format==='v2');
let V2=null;const v2=()=>V2||(V2=window.XS_V2_INIT?window.XS_V2_INIT({esc,clip,strip,firstSentence,LABEL,call,S,evidence,workText,hasEv,needsReview,REVIEW_ASK,noCounts,wd,tag,when,crisp,segments,andList}):null);
const VERS={v1:'V1 · Readout template',v2:'V2 · Executive review'};
/* Field paths ("title", "cards.2.body", "steps.0.p") into a slide object. */
const setF=(o,path,v)=>{const k=String(path).split('.');if(k.some(x=>x==='__proto__'||x==='constructor'||x==='prototype'))return;for(let j=0;j<k.length-1;j++){o=o&&o[k[j]];if(o==null||typeof o!=='object')return;}if(o)o[k[k.length-1]]=v;};
const edVal=n=>n.classList.contains('xs-ed1')?n.textContent.replace(/\s+/g,' ').trim():n.innerHTML;
const ai=()=>{try{return typeof window.AppletAI?.complete==='function'&&window.AppletAI.isAvailable()===true;}catch(_){return false;}};
const li=(items,none)=>items.length?'<ul>'+items.map(x=>`<li>${x.lead?`<b>${esc(x.lead)}</b>${x.text?': ':''}`:''}${esc(x.text||'')}</li>`).join('')+'</ul>':`<ul><li>${esc(none||'')}</li></ul>`;
const clip=(s,n)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n).replace(/\s+\S*$/,'').replace(/[\s,;:|–—-]+$/,''):s;};   // never an ellipsis on a slide (user, 14 Dec 2026)
/* Short, crisp, goal-driven slide text (user, 14 Dec 2026: "no cutting off text with ...", "short and crisp", "no epic words, these are
   priorities"). goalVoice drops label prefixes and "This epic involves the work required to ..." (the plan's verb leads instead) and calls
   an epic an initiative. segments splits run-on GUS text (no full stops) before a capitalised action verb. crisp keeps one sentence of at
   most max words, cutting at a clause boundary (or a whole word) and ending with a full stop: never an ellipsis. */
const VERBS='Add|Allow|Automate|Build|Change|Create|Define|Deliver|Delete|Design|Enable|Enhance|Ensure|Expand|Extend|Fix|Implement|Improve|Increase|Integrate|Introduce|Launch|Migrate|Monitor|Move|Onboard|Optimi[sz]e|Provide|Publish|Reduce|Refactor|Remove|Replace|Run|Ship|Show|Support|Track|Trigger|Update|Upgrade|Validate';
const cap=t=>t.charAt(0).toUpperCase()+t.slice(1);
const goalVoice=t=>{t=String(t==null?'':t).replace(/\s+/g,' ').trim().replace(/\s*(?:…|\.{3,})/g,' ').trim()
    .replace(/^(?:description|summary|overview|goal|smart goal|objective|outcome|purpose)\s*[:–-]\s*/i,'').replace(/^[Dd]escription\s+(?=[A-Z])/,'');
  const m=t.match(/^(?:this|the)\s+epics?\s+(?:involves|is about|focuses on|aims to|will|is to|is for|delivers?)\s+(?:the\s+)?(?:(?:work|effort|changes?)\s+(?:required|needed|necessary)\s+to\s+)?/i);
  if(m&&new RegExp('^(?:'+VERBS+')\\b','i').test(t.slice(m[0].length)))t=cap(t.slice(m[0].length));
  return t.replace(/\b([Aa])\s+epic\b/g,'$1n initiative').replace(/\bEpics\b/g,'Initiatives').replace(/\bepics\b/gi,'initiatives').replace(/\bEpic\b/g,'Initiative').replace(/\bepic\b/gi,'initiative');};
const segments=s=>String(s||'').replace(/\s+/g,' ').split(/(?<=[.!?])\s+/).flatMap(x=>x.split(new RegExp('(?<=[a-z0-9)])\\s+(?=(?:'+VERBS+')\\s)')).reduce((o,p)=>{if(o.length&&o[o.length-1].split(' ').length<4)o[o.length-1]+=' '+p;else o.push(p);return o;},[])).map(x=>x.trim()).filter(Boolean);   // a lead-in under 4 words ("Delivered") stays with its text
const STOPW=/^(?:and|or|but|to|the|of|for|with|a|an|in|on|by|as|at|from|that|which|so|also|into|via|is|are|be|will|their|its|our|this|these|when|where|while)$/i;
const crisp=(t,max=24)=>{t=goalVoice(t);t=(segments(t)[0]||'').replace(/[\s,;:–—-]+$/,'');if(!t)return '';
  const w=t.split(' ');if(w.length>max){let cut=0;
    for(let i=8;i<=max&&i<w.length;i++){if(/[,;:)]$/.test(w[i-1])||/^(?:when|where|which|while|so|because|including|alongside|plus|whereas|–|—|-)$/i.test(w[i]))cut=i;}
    let k=cut||max;while(k>4&&STOPW.test(w[k-1].replace(/[,;:]$/,'')))k--;t=w.slice(0,k).join(' ').replace(/[\s,;:–—-]+$/,'');}
  return /[.!?)"”]$/.test(t)?t:t+'.';};
const andList=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
const strip=s=>String(s||'').replace(/^\s*\[[^\]]*\]\s*/,'').replace(/^\s*\[[^\]]*\]\s*/,'').trim();   // "[MQ 266] [GA] Name" -> "Name"
const firstSentence=s=>{s=String(s||'').replace(/^\s*(?:[A-Z][a-z]+(?: \d{4})?:\s*)/,'').trim();const m=s.match(/^(.{20,260}?[.!?])(\s|$)/);return m?m[1]:clip(s,220);};
const sentencesWith=(s,re)=>String(s||'').split(/(?<=[.!?])\s+|\s*\d+\.\s+/).map(x=>x.trim()).filter(x=>x.length>15&&re.test(x));

/* ---------- drafting ---------- */
/* Work items of an epic (user, 13 Dec 2026): when an epic has no monthly update and no saved AI summary, its GUS work items and their status say what moved. */
/* Wins are told as outcome, impact and the actual work, never as counts of work items (user, 13 Dec 2026). The evidence gives the AI each
   listed item's title and GUS details; counts are not sent. */
const wd=(t,d)=>clip(t,100)+(d?` (${clip(d,160)})`:'');
const workEv=w=>w?`${w.closedTitles.length?`work delivered: ${w.closedTitles.map((x,j)=>wd(x,(w.closedDetails||[])[j])).join('; ')}`:''}${w.openTitles.length?`${w.closedTitles.length?' | ':''}work in progress: ${w.openTitles.map((x,j)=>wd(x,(w.openDetails||[])[j])).join('; ')}`:''}`:'';
const workText=w=>!w||!(w.closed||w.inProgress)||!(w.closedTitles.length||w.openTitles.length)?'':w.closedTitles.length?`Delivered ${w.closedTitles.slice(0,2).join('; ')}.`:`In progress: ${w.openTitles.slice(0,2).join('; ')}.`;
/* AI safety net: a clause that only counts work items ("with all 4 work items closed") is removed; the outcome sentence stays. */
const noCounts=t=>String(t||'').replace(/[,;]?\s*(?:with\s+|and\s+)?(?:all\s+|only\s+)?(?:\d+|the)(?:\s+of\s+\d+)?\s+(?:core\s+|remaining\s+)?work[\s-]?items?\s+(?:were\s+|are\s+)?(?:closed|done|completed?|in progress|remain(?:s|ing)? open)(?:,?\s+including\b[^.;]*)?/gi,'').replace(/\s+([.;,])/g,'$1').replace(/^[\s,;:]+/,'').trim();
const hasEv=e=>!!(e.ai||e.update||(e.work&&(e.work.closed||e.work.inProgress)));   // work items count as evidence only when something closed or moved (review r115.31)
/* Epics with no evidence (no update, no AI summary, no work item closed or moving) stay on the slide, marked for the team to review and
   update in GUS (user, 13 Dec 2026: "rather add them as ask user to review and update if required"). Never drafted as a win. */
const needsReview=src=>src.winsEpics.filter(e=>!hasEv(e));
const REVIEW_ASK='no GUS update or work-item movement yet. Please review and update in GUS if required.';
function reviewItems(src){
  const n=needsReview(src),out=n.slice(0,3).map(e=>({lead:'⚠️ Review: '+clip(strip(e.name),60),text:(e.health?`GUS health ${e.health}; `:'')+REVIEW_ASK}));
  if(n.length>3)out.push({lead:`⚠️ ${n.length-3} more to review`,text:clip(n.slice(3).map(e=>strip(e.name)).join('; '),240)});
  return out;
}
function draftNoAi(src){
  const done=e=>/complete/i.test(e.health),ok=e=>/on track|complete/i.test(e.health);
  const wins=src.winsEpics.filter(hasEv).sort((a,b)=>(done(b)-done(a))||(ok(b)-ok(a))).slice(0,5).map(e=>({lead:clip(strip(e.name),70),text:clip(e.ai&&e.ai.headline?e.ai.headline:e.update?firstSentence(e.update):workText(e.work),210)}));
  const plans=src.planEpics.filter(e=>e.line==='ATL').concat(src.planEpics.filter(e=>e.line!=='ATL')).slice(0,4).map(e=>({lead:clip(strip(e.name),70),text:crisp(e.outcome||e.smartGoal||'',22)||(e.ws&&e.ws.length?crisp('Planned work: '+andList(e.ws.slice(0,3)),22):'No goal or outcome in the plan yet: add the SMART goal.')}));
  const deps=[],risks=[];
  for(const e of src.winsEpics.concat([])){
    for(const s of sentencesWith(e.update+' '+e.pathToGreen,/\bdepend|\bblocked on|\bwaiting (?:on|for)|\bneeds? (?:from|support)|\bpartner team|\bupstream/i))if(deps.length<2&&!deps.some(d=>d.text===s))deps.push({lead:clip(strip(e.name),50),text:clip(s,115)});
    if(/watch|blocked|at risk|red|yellow/i.test(e.health)&&risks.length<2)risks.push({lead:clip(strip(e.name),50)+' ('+e.health+')',text:clip(e.pathToGreen||firstSentence(e.update),115)});
  }
  for(const e of src.winsEpics)if(risks.length<2)for(const s of sentencesWith(e.update,/\brisk|\bdelay|\bslip|\bregression|\bconcern/i))if(risks.length<2&&!risks.some(r=>r.text===s))risks.push({lead:clip(strip(e.name),50),text:clip(s,115)});
  return {wins,plans,deps,risks};
}
const SYSTEM='You write one slide of an executive release readout for engineering leadership. Use ONLY the supplied evidence; never invent work, numbers, dates, teams or people. '+
 'Reply with a JSON object only: {"wins":[{"lead":"","text":""}],"plans":[...],"dependencies":[...],"risks":[...]}. '+
 '"lead" is a 2-6 word bold phrase naming the item; "text" is one crisp sentence (at most 22 words) with the concrete outcome or metric from the evidence. '+
 'wins: 3-5 most significant delivered or near-delivered results of the wins release (prefer Completed / On Track epics and the AI summarised accomplishments). Write each win as the OUTCOME and IMPACT (what now works, for whom, what improved) and the actual work delivered, inferred from the epic goal, its updates and the titles and details of its delivered work items. NEVER report counts of work items (no "N of M work items", "all work items closed", "with the core work item closed") and never list work-item titles verbatim as the result. '+
 'plans: 3-4 items from the plans list, keeping the given order (ATL items first as listed), stated as the goal or outcome this initiative will achieve (from its goal, outcome and workstreams; e.g. "The goal is to…", or a strong verb), never "This epic covers/involves" and never the word epic. '+
 'dependencies: 0-2 items only where the evidence names a dependency on another team, service or decision; empty array otherwise. '+
 'risks: 0-2 items only where the evidence shows Watch/Blocked health, a slip, a regression or an open concern; empty array otherwise. '+
 'For dependencies and risks the panel is small and must stay as readable as the wins and plans panels: "lead" at most 4 words and "text" ONE short sentence of at most 14 words (the blocker and what it affects, no background). No markdown.';
function evidence(team,src){
  const w=src.winsEpics.slice(0,24).map(e=>`- ${strip(e.name)} | health: ${e.health||'n/a'}${e.goal?` | goal: ${clip(e.goal,240)}`:''}${e.ai&&e.ai.headline?` | AI headline: ${clip(e.ai.headline,240)}`:''}${e.ai&&e.ai.accomplishments.length?` | AI accomplishments: ${e.ai.accomplishments.map(x=>clip(x,200)).join(' ; ')}`:''}${e.update?` | latest update: ${clip(e.update,420)}`:''}${e.pathToGreen?` | path to green: ${clip(e.pathToGreen,220)}`:''}${e.work?` | ${workEv(e.work)}`:''}`).join('\n');
  const p=src.planEpics.slice(0,30).map(e=>`${e.rank}. [${e.line}${e.priority!==''?' P'+e.priority:''}] ${strip(e.name)}${e.smartGoal?` | goal: ${clip(e.smartGoal,260)}`:''}${e.outcome?` | outcome: ${clip(e.outcome,200)}`:''}${e.ws&&e.ws.length?` | workstreams: ${e.ws.join('; ')}`:''}`).join('\n');
  return `TEAM: ${team}\nWINS RELEASE ${src.wins} (${src.winReleases.join(', ')||'none'}), GUS epics:\n${w||'(none)'}\n\nPLANS RELEASE ${src.plans} (planner, in plan order):\n${p||'(none)'}`;
}
/* Draft cache version: changes whenever the prompt or the reply rules change, so an old draft is never reused under new rules. */
const RV1=tag(SYSTEM+'|parse-2');
/* Full date and time of a cached draft, with its age, for the cache question (user, 14 Dec 2026). */
const whenFull=iso=>{const d=new Date(iso);if(isNaN(d))return 'an earlier date';const m=Math.max(0,Math.round((Date.now()-d)/60000)),age=m<60?`${m} min ago`:m<2880?`${Math.round(m/60)} h ago`:`${Math.round(m/1440)} days ago`;
  return d.toLocaleString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})+` (${age})`;};
/* Every Generate reads GUS for all picked teams first; ok() is false for a team whose read failed. */
async function readAll(pick,fmt,rv,note){const out=new Map();
  for(const t of pick){note(`${LABEL(t)}: reading GUS and the planner…`);try{out.set(t.Id,{src:await call('xs-source',{teamId:t.Id,wins:S.wins,plans:S.plans,fmt,rv})});}catch(e){out.set(t.Id,{err:e});}}
  return out;}
/* Asked on Regenerate when saved AI drafts exist for some picked teams (user, 14 Dec 2026): use them, or fetch the new GUS updates and rewrite.
   GUS was just read: a team only has a usable draft when nothing the AI sees changed since then. Resolves 'cache', 'fresh' or null (cancel). */
function askCache(pick,reads){
  const hits=pick.filter(t=>{const r=reads.get(t.Id);return r&&r.src&&r.src.cached&&r.src.cached.draft;}),rest=pick.filter(t=>!hits.includes(t)&&reads.get(t.Id)&&reads.get(t.Id).src),bad=pick.filter(t=>!reads.get(t.Id)||reads.get(t.Id).err);
  if(!hits.length)return Promise.resolve('fresh');
  return new Promise(res=>{
    const prev=document.activeElement,ov=document.createElement('div');ov.className='hub-confirm-ov';
    const row=t=>{const c=reads.get(t.Id).src.cached;return `<tr><td>${esc(LABEL(t))}</td><td>${esc(whenFull(c.at))}</td><td>${esc(c.by||'not recorded')}</td></tr>`;};
    ov.innerHTML=`<div class="hub-confirm xs-cache" role="dialog" aria-modal="true" aria-labelledby="xs-cc-t" aria-describedby="xs-cc-m" style="width:min(640px,100%)"><h2 id="xs-cc-t">Saved slides found (cache)</h2>
      <div class="hub-confirm-m" id="xs-cc-m"><p>GUS was read again just now. ${hits.length===1?'This team has':'These teams have'} an AI draft from before, and nothing on ${hits.length===1?'its':'their'} epics, updates or work items changed since then:</p>
      <table class="xs-cc-t" data-nocf style="width:100%;border-collapse:collapse;font-size:12.5px;margin:0 0 8px"><thead><tr><th style="text-align:left">Team</th><th style="text-align:left">Cached on</th><th style="text-align:left">Generated by</th></tr></thead><tbody>${hits.map(row).join('')}</tbody></table>
      ${rest.length?`<p>${esc(rest.map(LABEL).join(', '))}: GUS changed (or no saved draft), so ${rest.length===1?'it is':'they are'} written again from the new updates either way.</p>`:''}
      ${bad.length?`<p>Could not read GUS for ${esc(bad.map(LABEL).join(', '))}: ${bad.length===1?'it is':'they are'} reported as not drafted.</p>`:''}
      <p><b>Use cached slides</b> reuses ${hits.length===1?'that draft':'those drafts'} (no AI tokens). <b>Fetch new updates and rewrite</b> reads GUS once more and writes ${hits.length===1?'it':'them'} again with AI.</p></div>
      <div class="hub-confirm-b"><button type="button" class="button" data-cc="0">Cancel</button><button type="button" class="button" data-cc="fresh">Fetch new updates and rewrite</button><button type="button" class="button primary" data-cc="cache">Use cached slides</button></div></div>`;
    const done=v=>{document.removeEventListener('keydown',key,true);ov.remove();try{prev&&prev.focus&&prev.focus();}catch(_){}res(v);};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(null);}
      else if(e.key==='Tab'){const b=[...ov.querySelectorAll('button')],i=b.indexOf(document.activeElement);if(i<0){e.preventDefault();b[e.shiftKey?b.length-1:0].focus();}else if(e.shiftKey&&i===0){e.preventDefault();b[b.length-1].focus();}else if(!e.shiftKey&&i===b.length-1){e.preventDefault();b[0].focus();}}};
    ov.addEventListener('click',e=>{const b=e.target.closest('[data-cc]');if(b)done(b.dataset.cc==='0'?null:b.dataset.cc);});   // a click outside the dialog does nothing (review r115.34)
    document.addEventListener('keydown',key,true);document.body.appendChild(ov);ov.querySelector('[data-cc="cache"]').focus();
  });}
const when=iso=>{const d=new Date(iso);return isNaN(d)?'earlier':d.toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});};
function parseAi(out){
  const t=String(out&&(out.text||out.content||out.message)||out||''),m=t.match(/\{[\s\S]*\}/);if(!m)throw Error('no JSON');const j=JSON.parse(m[0]);
  const L=(a,n)=>(Array.isArray(a)?a:[]).map(x=>({lead:clip(x&&x.lead,80),text:crisp(noCounts(x&&x.text),26)})).filter(x=>x.lead||x.text).slice(0,n);
  const short=a=>a.map(x=>({lead:clip(x.lead,50),text:crisp(x.text,16)})),r={wins:L(j.wins,6),plans:L(j.plans,6),deps:short(L(j.dependencies||j.deps,2)),risks:short(L(j.risks,2))};if(!r.wins.length&&!r.plans.length)throw Error('empty');return r;
}
async function draftTeam(t,useAi,note,pre){
  if(pre&&pre.err)throw pre.err;
  if(!pre)note(`${LABEL(t)}: reading GUS and the planner…`);
  const src=pre&&pre.src||await call('xs-source',{teamId:t.Id,wins:S.wins,plans:S.plans,fmt:'v1',rv:RV1});
  let d=null,how='draft';
  // GUS is read fresh every time; when nothing the AI sees changed since the last AI draft (any user), that draft is reused: no tokens (user, 13 Dec 2026)
  if(useAi&&!S.fresh&&src.cached&&src.cached.draft){try{d=parseAi(JSON.stringify(src.cached.draft));how='cache';note(`${LABEL(t)}: no GUS change since the AI draft of ${when(src.cached.at)}${src.cached.by?' by '+src.cached.by:''}, reusing it (no AI call).`);}catch(_){d=null;}}
  if(useAi&&!d){note(`${LABEL(t)}: writing with AI…`);for(let n=0;n<2&&!d;n++){try{const m=evidence(LABEL(t),src)+(n?'\n\nYour previous reply was not valid JSON. Reply with the JSON object only.':''),out=await window.AppletAI.complete('release-summary',{message:m,systemPromptOverride:SYSTEM});window.XS_USE&&window.XS_USE.rec(SYSTEM+m,String(out&&(out.text||out.content||out.message)||out||''));d=parseAi(out);how='ai';}catch(_){/* retry, then draft */}}
    if(how==='ai'&&src.complete&&src.fp)call('xs-draft-put',{fmt:'v1',teamId:t.Id,wins:S.wins,plans:S.plans,fp:src.fp,rv:RV1,draft:{wins:d.wins,plans:d.plans,dependencies:d.deps,risks:d.risks}}).catch(()=>{/* not cached: the next Generate writes it again */});}
  if(!d)d=draftNoAi(src);const rv=reviewItems(src);if(rv.length){d.wins=d.wins.concat(rv);note(`${LABEL(t)}: ${needsReview(src).length} epic${needsReview(src).length===1?'':'s'} with no GUS update or work-item movement are marked ⚠️ Review on the slide.`);}if(src.summaryNote)note(LABEL(t)+': '+src.summaryNote);if(src.workNote)note(LABEL(t)+': '+src.workNote);
  const stats=`${src.winsEpics.length} epics in ${src.winReleases.join(', ')||'no '+S.wins+' release'} · ${src.planEpics.length} planned in ${src.planReleases.join(', ')||S.plans}${src.planFrom==='gus'?' (GUS epics: no ReleaseIQ plan for this release)':''}`;
  return {kind:'team',teamId:t.Id,title:LABEL(t),subtitle:stats,winsTitle:`${S.wins} Wins 🏆`,plansTitle:`${S.plans} Plans 🚀`,riskTitle:'Dependencies and Risks',
    wins:li(d.wins,src.winReleases.length?`No epics with GUS evidence in ${src.winReleases.join(', ')} yet.`:`No GUS release with ${S.wins} in its name for this team.`),plans:li(d.plans,src.planError?`Plans could not be read (${src.planError}); generate again.`:src.planReleases.length?`No planner or GUS epics in ${src.planReleases.join(', ')} yet.`:`No GUS release with ${S.plans} in its name and no planner epics for it yet.`),deps:li(d.deps.slice(0,2),'None reported in the GUS updates.'),risks:li(d.risks.slice(0,2),'None reported in the GUS updates.'),_how:how};
}

/* ---------- rendering ---------- */
const ed=(f,html,cls)=>`<div class="xs-ed ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-multiline="true" aria-label="${esc(f)}">${html}</div>`;
const edl=(f,txt,cls)=>`<div class="xs-ed1 ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-label="${esc(f)}">${esc(txt||'')}</div>`;
const pc=(v,t)=>(v/t*100).toFixed(3)+'%';
const at=(r,cls,inner,extra)=>{const [W,Hh]=XL().size;return `<div class="xs-box ${cls}" style="left:${pc(r[0],W)};top:${pc(r[1],Hh)};width:${pc(r[2],W)};height:${pc(r[3],Hh)}"${extra||''}>${inner}</div>`;};
function art(kind){
  const L=XL()[kind],[W,Hh]=XL().size;
  return `<div class="xs-art" aria-hidden="true">${L.art.map(a=>a.t==='img'?`<img alt="" draggable="false" src="./${esc(a.src)}${VER?'?v='+esc(VER):''}" style="left:${pc(a.x,W)};top:${pc(a.y,Hh)};width:${pc(a.w,W)};height:${pc(a.h,Hh)}${a.fh?';transform:scaleX(-1)':''}">`
    :`<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none"><path d="${esc(a.d)}" fill="${esc(a.fill)}"/></svg>`).join('')}</div>`;
}
/* Panel text box: inside the white card, below its header, with the template's text insets (EMU). */
function textBox(body,head,ins){const top=Math.max(body[1],head[1]+head[3])+ins[0];return [body[0]+ins[1],top,body[2]-2*ins[1],body[1]+body[3]-top-ins[2]];}
function slideHtml(s,i){
  const L=XL();if(!L)return '';
  if(s.kind==='title')return `<section class="xs-slide xs-title" data-xi="${i}" style="background:${L.title.bg}">${art('title')}${at(L.titleBoxes.title,'xs-tbox',edl('title',s.title,'xs-tt')+`<div class="xs-ts">${edl('subtitle',s.subtitle)}</div>`)}</section>`;
  const B=L.teamBoxes,ins=[90000,68575,68575];
  return `<section class="xs-slide xs-team" data-xi="${i}" style="background:${L.team.bg}">${art('team')}
    ${at(B.title,'xs-ttl xs-af',edl('title',s.title))}
    ${at(B.wins,'xs-card','')}${at(B.plans,'xs-card','')}${at(B.risk,'xs-card','')}
    ${at(B.winsHead,'xs-hd xs-af',edl('winsTitle',s.winsTitle))}${at(B.plansHead,'xs-hd xs-af',edl('plansTitle',s.plansTitle))}${at(B.riskHead,'xs-hd xs-af',edl('riskTitle',s.riskTitle))}
    ${at(textBox(B.wins,B.winsHead,ins),'xs-pb xs-fit',ed('wins',s.wins),' data-p="wins"')}
    ${at(textBox(B.plans,B.plansHead,ins),'xs-pb xs-fit',ed('plans',s.plans),' data-p="plans"')}
    ${at(textBox(B.risk,B.riskHead,[60000,68575,68575]),'xs-pb xs-fit xs-risk-pb',`<div class="xs-sub">🔗 Dependencies -</div>${ed('deps',s.deps)}<div class="xs-sub">⚠️ Risks</div>${ed('risks',s.risks)}`,' data-p="risk"')}
  </section>${s.subtitle?`<p class="xs-cap">${esc(LABEL0(s))}GUS evidence: ${esc(s.subtitle)}</p>`:''}`;
}
const LABEL0=s=>s.title?s.title+' · ':'';
function thanksHtml(){const L=XL();return L?`<section class="xs-slide xs-thanks" style="background:${L.thanks.bg}">${art('thanks')}${at(L.thanksBoxes.title,'xs-thx xs-af','Thank you!')}</section>`:'';}
/* Panel text starts at 14pt (k=1.4; the template's 10pt is k=1) and shrinks in 5% steps until it fits its box, down to 7pt;
   still too long -> flagged for the editor. */
function fit(root){
  (root||S.el)?.querySelectorAll('.xs-fit').forEach(n=>{const kmax=+n.dataset.kmax||KMAX,kmin=+n.dataset.kmin||0.7;let k=kmax;n.style.setProperty('--k',String(k));
    while(n.scrollHeight>n.clientHeight+1&&k>kmin+0.01){k=Math.round((k-0.05)*100)/100;n.style.setProperty('--k',String(k));}
    n.dataset.k=String(k);const over=n.scrollHeight>n.clientHeight+1;n.classList.toggle('xs-over',over);n.title=over?'Too much text for this box: shorten it (it is cut off on the slide)':'';});
}
const KMAX=1.4;let fitT=0;const fitSoon=sec=>{clearTimeout(fitT);fitT=setTimeout(()=>fit(sec),120);};

/* ---------- PowerPoint export (the template's own parts) ---------- */
function loadTpl(){
  if(window.XS_TPL)return Promise.resolve(window.XS_TPL);
  return new Promise((res,rej)=>{const sc=document.createElement('script');sc.src='./xs-template.js'+(VER?'?v='+encodeURIComponent(VER):'');sc.async=true;
    sc.onload=()=>window.XS_TPL?res(window.XS_TPL):rej(Error('the slide template did not load'));sc.onerror=()=>rej(Error('the slide template did not load'));document.head.appendChild(sc);});
}
const xe=t=>String(t==null?'':t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/** Slide-text HTML -> paragraphs [{bullet, runs:[{t,b,i,u}]}]; parsed in a detached document (nothing runs or loads). */
function paras(html){
  const body=new DOMParser().parseFromString('<!doctype html><body>'+String(html||''),'text/html').body,out=[];let cur=null;
  const flush=()=>{if(cur){const r=cur.runs;if(r.length){r[0].t=r[0].t.replace(/^\s+/,'');r[r.length-1].t=r[r.length-1].t.replace(/\s+$/,'');}if(r.some(x=>x.t))out.push(cur);}cur=null;};
  const walk=(n,f)=>{for(const c of n.childNodes){
    if(c.nodeType===3){const t=c.nodeValue.replace(/\s+/g,' ');if(!t||(!cur&&!t.trim()))continue;if(!cur)cur={bullet:f.li,runs:[]};cur.runs.push({t,b:f.b,i:f.i,u:f.u});}
    else if(c.nodeType===1){const tg=c.tagName.toLowerCase();if(tg==='br'){flush();continue;}const blk=/^(li|p|div|ul|ol)$/.test(tg);if(blk)flush();
      walk(c,{b:f.b||tg==='b'||tg==='strong',i:f.i||tg==='i'||tg==='em',u:f.u||tg==='u',li:f.li||tg==='li'});if(blk)flush();}}};
  walk(body,{b:false,i:false,u:false,li:false});flush();return out;
}
const SFS='<a:latin typeface="Salesforce Sans"/><a:ea typeface="Salesforce Sans"/><a:cs typeface="Salesforce Sans"/><a:sym typeface="Salesforce Sans"/>';
const runX=(r,sz,force)=>`<a:r><a:rPr lang="en" sz="${sz}"${r.b||force?' b="1"':''}${r.i?' i="1"':''}${r.u?' u="sng"':''}><a:solidFill><a:srgbClr val="1D1C1D"/></a:solidFill>${SFS}</a:rPr><a:t>${xe(r.t)}</a:t></a:r>`;
const SP=v=>`<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${v}"/></a:spcAft>`;
const plainP=(runs,sz,marL)=>`<a:p><a:pPr indent="0" lvl="0" marL="${marL||0}" rtl="0" algn="l">${SP(0)}<a:buNone/></a:pPr>${runs}<a:endParaRPr sz="${sz}">${SFS}</a:endParaRPr></a:p>`;
/* Paragraph formats of the template's three panels (marL / indent / space after, EMU and 1/100 pt). */
const FMT={wins:[91396,-109167,1000],plans:[457200,-292069,1000],risk:[457200,-292100,0]};
function bodyX(html,sz,fmt,lead){
  const [marL,ind,aft]=fmt,k=sz/1000;
  return paras(html).map(p=>p.bullet?`<a:p><a:pPr indent="${ind}" lvl="0" marL="${marL}" rtl="0" algn="l">${SP(Math.round(aft*k))}<a:buClr><a:srgbClr val="1D1C1D"/></a:buClr><a:buSzPts val="${sz}"/><a:buFont typeface="Salesforce Sans"/><a:buChar char="●"/></a:pPr>${p.runs.map(r=>runX(r,sz)).join('')}<a:endParaRPr sz="${sz}">${SFS}</a:endParaRPr></a:p>`
    :plainP(p.runs.map(r=>runX(r,sz)).join(''),sz,lead?0:marL)).join('');
}
function headX(tpl,text){
  const m=/^([\s\S]*?)\s*((?:\p{Extended_Pictographic}|\uFE0F|\u200D)+)\s*$/u.exec(String(text||'')),t=m?m[1]:String(text||''),emo=m?m[2]:'';
  return `<a:p><a:pPr indent="0" lvl="0" marL="0" rtl="0" algn="ctr">${SP(0)}<a:buNone/></a:pPr>${tpl.replace('{sz}',()=>'1400').replace('{text}',()=>xe(t+(emo?' ':'')))}${emo?`<a:r><a:rPr b="1" lang="en" sz="1600"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="Verdana"/><a:ea typeface="Verdana"/><a:cs typeface="Verdana"/><a:sym typeface="Verdana"/></a:rPr><a:t>${xe(emo)}</a:t></a:r>`:''}</a:p>`;
}
const fill=(xml,map)=>xml.replace(/\{\{([A-Z_]+)\}\}/g,(m0,k)=>k in map?map[k]:m0);
/** Build the .pptx bytes: {slides, scale(i,panel)} -> Uint8Array. Pure apart from the template, media and PlanIO.zip (tests call it). */
function buildPptx(tpl,deck,scale,media){
  const P=tpl.parts,enc=new TextEncoder(),files=[],RT='http://schemas.openxmlformats.org/officeDocument/2006/relationships/',PK='http://schemas.openxmlformats.org/package/2006/relationships';
  const sz=(i,p)=>{const k=Number(scale(i,p))||1;return Math.max(700,Math.min(1000*KMAX,Math.round(1000*k/50)*50));};
  const slides=[];
  deck.slides.forEach((s,i)=>{
    if(s.kind==='title'){slides.push([fill(P['@slideTitle'],{TITLE:xe(s.title),SUB:xe(s.subtitle)}),1]);return;}
    const empty=plainP('',1000),w=sz(i,'wins'),pl=sz(i,'plans'),rk=sz(i,'risk');
    const label=(e,t)=>plainP(`<a:r><a:rPr lang="en" sz="${rk}"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill>${SFS}</a:rPr><a:t>${e}</a:t></a:r><a:r><a:rPr b="1" lang="en" sz="${rk}">${SFS}</a:rPr><a:t>${t}</a:t></a:r>`,rk);
    slides.push([fill(P['@slideTeam'],{TITLE:xe(s.title),
      WINS:empty+bodyX(s.wins,w,FMT.wins),PLANS:empty+bodyX(s.plans,pl,FMT.plans),
      RISKS:label('🔗','Dependencies - ')+bodyX(s.deps,rk,FMT.risk)+plainP('',rk)+label('⚠️','Risks')+bodyX(s.risks,rk,FMT.risk),
      WINS_T:headX(P['@headRun'],s.winsTitle),PLANS_T:headX(P['@headRun'],s.plansTitle),RISK_T:headX(P['@headRun'],s.riskTitle)}),2]);
  });
  slides.push([P['@slideThanks'],3]);
  const ct=['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',P['@ctDefaults']];
  const ov=(n,t)=>ct.push(`<Override PartName="/${n}" ContentType="application/vnd.openxmlformats-officedocument.${t}"/>`);
  const put=(n,x)=>files.push([n,typeof x==='string'?enc.encode(x):x]);
  put('_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  put('ppt/presentation.xml',P['ppt/presentation.xml'].replace('{{SLDIDS}}','<p:sldIdLst>'+slides.map((_,i)=>`<p:sldId id="${256+i}" r:id="rIdS${i+1}"/>`).join('')+'</p:sldIdLst>'));ov('ppt/presentation.xml','presentationml.presentation.main+xml');
  const extra=[['ppt/presProps.xml','rIdP','presProps','presentationml.presProps+xml'],['ppt/viewProps.xml','rIdV','viewProps','presentationml.viewProps+xml'],['ppt/tableStyles.xml','rIdTS','tableStyles','presentationml.tableStyles+xml']].filter(x=>P[x[0]]);
  put('ppt/_rels/presentation.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PK}"><Relationship Id="rIdM" Type="${RT}slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rIdT" Type="${RT}theme" Target="theme/theme1.xml"/>`
    +extra.map(x=>`<Relationship Id="${x[1]}" Type="${RT}${x[2]}" Target="${x[0].slice(4)}"/>`).join('')+slides.map((_,i)=>`<Relationship Id="rIdS${i+1}" Type="${RT}slide" Target="slides/slide${i+1}.xml"/>`).join('')+P['@presRelsFonts']+'</Relationships>');
  for(const x of extra){put(x[0],P[x[0]]);ov(x[0],x[3]);}
  put('ppt/slideMasters/slideMaster1.xml',P['ppt/slideMasters/slideMaster1.xml']);put('ppt/slideMasters/_rels/slideMaster1.xml.rels',P['ppt/slideMasters/_rels/slideMaster1.xml.rels']);ov('ppt/slideMasters/slideMaster1.xml','presentationml.slideMaster+xml');
  for(const n of [1,2,3]){put(`ppt/slideLayouts/slideLayout${n}.xml`,P[`ppt/slideLayouts/slideLayout${n}.xml`]);put(`ppt/slideLayouts/_rels/slideLayout${n}.xml.rels`,P[`ppt/slideLayouts/_rels/slideLayout${n}.xml.rels`]);ov(`ppt/slideLayouts/slideLayout${n}.xml`,'presentationml.slideLayout+xml');}
  put('ppt/theme/theme1.xml',P['ppt/theme/theme1.xml']);ov('ppt/theme/theme1.xml','theme+xml');
  slides.forEach(([x,lay],i)=>{put(`ppt/slides/slide${i+1}.xml`,x);put(`ppt/slides/_rels/slide${i+1}.xml.rels`,`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}slideLayout" Target="../slideLayouts/slideLayout${lay}.xml"/></Relationships>`);ov(`ppt/slides/slide${i+1}.xml`,'presentationml.slide+xml');});
  for(const [n,b64] of Object.entries(tpl.fonts||{})){const bin=atob(b64),u=new Uint8Array(bin.length);for(let j=0;j<bin.length;j++)u[j]=bin.charCodeAt(j);put(n,u);}
  for(const [n,u] of Object.entries(media))put('ppt/media/'+n,u);
  ct.push('</Types>');files.unshift(['[Content_Types].xml',enc.encode(ct.join(''))]);
  return window.PlanIO.zip(files);
}
/* Download formats (user, 14 Dec 2026: "Provide option to download slides (both v1 and v2) as google slides/pptx format as user to select the format n download").
   PowerPoint: V1 fills the CFS readout template, V2 is built from its slides (window.XSPptx: every box, text and picture an editable shape).
   Google Slides: ReleaseIQ has no Google sign-in, so it cannot create the deck in the user's Drive; it downloads the same .pptx, named for
   Google Slides, and links to Google Slides, where Upload converts it into a Google Slides deck. HTML (V2): the standalone presentation. */
const GSLIDES='https://docs.google.com/presentation/u/0/';
const fileName=(base,ext,gs)=>(String(base||'Release-Readout').replace(/[^\w.-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'')||'Release-Readout').slice(0,80)+(gs?'-Google-Slides':'')+ext;
function saveFile(bytes,name,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([bytes],{type}));
  a.href=url;a.download=name;a.rel='noopener';a.style.display='none';a.addEventListener('click',e=>e.stopPropagation());document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
const PPTX='application/vnd.openxmlformats-officedocument.presentationml.presentation';
function gsDone(name,n){status(`Downloaded ${name} (${n} slides) for Google Slides. In Google Slides choose Open file picker (the folder icon) > Upload and pick this file: Google turns it into an editable Google Slides deck.`);
  const st=S.el&&S.el.querySelector('#xs-status');if(st){const a=document.createElement('a');a.href=GSLIDES;a.target='_blank';a.rel='noopener noreferrer';a.className='xs-gs-link';a.textContent=' Open Google Slides ↗';st.appendChild(a);}}
const FMTS={pptx:['PowerPoint (.pptx)','Opens in PowerPoint and Keynote; every text box can be edited.'],gslides:['Google Slides','Downloads a .pptx made for Google Slides, then links to Google Slides: Upload the file there and Google turns it into an editable Google Slides deck.'],html:['HTML presentation (.html)','One file that opens in any browser: arrows to move, F for full screen.']};
function askFormat(){
  const keys=isV2()?['pptx','gslides','html']:['pptx','gslides'],cur=keys.includes(S.dlFmt)?S.dlFmt:'pptx';
  return new Promise(res=>{
    const prev=document.activeElement,ov=document.createElement('div');ov.className='hub-confirm-ov';
    ov.innerHTML=`<div class="hub-confirm xs-pick xs-dlg" role="dialog" aria-modal="true" aria-labelledby="xs-dl-t"><h2 id="xs-dl-t">Download slides</h2>
      <div class="hub-confirm-m"><p>${esc(isV2()?VERS.v2:VERS.v1)}: choose a format.</p><div role="radiogroup" aria-label="Format">${keys.map(k=>`<label class="xs-opt"><input type="radio" name="xs-dl" value="${k}" ${k===cur?'checked':''}><div><b>${esc(FMTS[k][0])}</b><span>${esc(FMTS[k][1])}</span></div></label>`).join('')}</div></div>
      <div class="hub-confirm-b"><button type="button" class="button" data-dl="0">Cancel</button><button type="button" class="button primary" data-dl="1">Download</button></div></div>`;
    const done=v=>{document.removeEventListener('keydown',key,true);ov.remove();try{prev&&prev.focus&&prev.focus();}catch(_){}res(v);};
    const pick=()=>{const r=ov.querySelector('input[name=xs-dl]:checked');return r?r.value:null;};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(null);}
      else if(e.key==='Enter'&&e.target.matches&&e.target.matches('input[name=xs-dl]')){e.preventDefault();done(pick());}
      else if(e.key==='Tab'){const b=[ov.querySelector('input[name=xs-dl]:checked'),...ov.querySelectorAll('button')].filter(Boolean),i=b.indexOf(document.activeElement);if(i<0){e.preventDefault();b[0].focus();}else if(e.shiftKey&&i===0){e.preventDefault();b[b.length-1].focus();}else if(!e.shiftKey&&i===b.length-1){e.preventDefault();b[0].focus();}}};
    ov.addEventListener('click',e=>{const b=e.target.closest('[data-dl]');if(b)done(b.dataset.dl==='1'?pick():null);});
    document.addEventListener('keydown',key,true);(H.popHost?H.popHost():document.body).appendChild(ov);ov.querySelector('input[name=xs-dl]:checked')?.focus();
  });}
async function download(){
  if(!S.deck||S.busy)return;const f=await askFormat();if(!f)return;S.dlFmt=f;   // session only: no stored preference
  if(f==='html')return downloadHtml();
  return isV2()?downloadPptxV2(f==='gslides'):downloadPptx(f==='gslides');
}
async function downloadPptxV2(gs){
  if(!S.deck||!isV2()||!v2())return;readBack();const b=S.el.querySelector('#xs-dl');if(b){b.disabled=true;b.textContent='Building…';}
  try{if(!window.XSPptx||!window.PlanIO||typeof window.PlanIO.zip!=='function')throw Error('the file writer is not loaded');
    const t=S.deck.slides.find(x=>x.kind==='x2title'),r=await window.XSPptx.fromHtml(V2.exportHtml(S.deck),t&&t.title),name=fileName((t&&t.title)||'Executive review '+S.wins,'.pptx',gs);
    saveFile(r.bytes,name,PPTX);if(gs)gsDone(name,r.slides);else status(`Downloaded ${name} (${r.slides} slides, V2 executive review, widescreen; every box and text can be edited).`);}
  catch(e){status((gs?'Google Slides file':'PowerPoint')+' not built: '+e.message,true);}
  finally{if(b){b.disabled=false;b.textContent='Download';}}
}
async function downloadPptx(gs){
  if(!S.deck)return;readBack();const b=S.el.querySelector('#xs-dl');if(b){b.disabled=true;b.textContent='Building…';}
  try{
    if(!window.PlanIO||typeof window.PlanIO.zip!=='function')throw Error('the file writer is not loaded');
    const tpl=await loadTpl(),media={};
    await Promise.all(tpl.media.map(async m=>{const r=await fetch('./'+m+(VER?'?v='+encodeURIComponent(VER):''),{credentials:'same-origin'});if(!r.ok)throw Error('picture '+m+' did not load ('+r.status+')');media[m]=new Uint8Array(await r.arrayBuffer());}));
    const scale=(i,p)=>{const n=S.el.querySelector(`.xs-slide[data-xi="${i}"] [data-p="${p}"]`);return n?n.dataset.k:1;};
    const bytes=buildPptx(tpl,S.deck,scale,media),t=S.deck.slides.find(x=>x.kind==='title');
    const name=fileName(t?t.title+' '+t.subtitle:'Release Readout '+S.wins,'.pptx',gs);
    saveFile(bytes,name,PPTX);if(gs)gsDone(name,S.deck.slides.length+1);else status(`Downloaded ${name} (${S.deck.slides.length+1} slides on the readout template, widescreen).`);
  }catch(e){status((gs?'Google Slides file':'PowerPoint')+' not built: '+e.message,true);}
  finally{if(b){b.disabled=false;b.textContent='Download';}}
}
function status(msg,bad){const n=S.el&&S.el.querySelector('#xs-status');if(n){n.textContent=msg||'';n.classList.toggle('bad',!!bad);}if(msg&&!bad)S.busyMsg=msg;const m=S.el&&S.el.querySelector('#xs-busy-msg');if(m&&msg)m.textContent=msg;} // the busy card on the slide area repeats the progress line
function savedLine(){return S.dirty?'Unsaved changes':S.savedAt?`Saved ${new Date(S.savedAt).toLocaleString()}${S.savedBy?' by '+S.savedBy:''}`:S.deck?'Not saved yet':'';}
function paint(){
  const el=S.el;if(!el)return;if(S._end)S._end();const teams=H.teams||[];
  if(!S.teams)S.teams=scopeTeams(H.team);
  v2();
  el.innerHTML=`<div class="executive-heading"><div><h2>${icon('publish','amber')} Executive Slides</h2><p>Release readout: ${esc(S.wins)} wins from GUS epic updates and AI summarised updates, ${esc(S.plans)} plans from the planner. Click any text on a slide to edit it, then Save.</p></div></div>
  <div class="xs-bar"><div class="xs-fmt" role="group" aria-label="Slide format">${Object.entries(VERS).map(([k,v])=>`<button type="button" data-xv="${k}" aria-pressed="${S.ver===k}" ${S.busy?'disabled':''}>${esc(v)}</button>`).join('')}</div><label>Wins release <input id="xs-w" class="xs-rel" value="${esc(S.wins)}" inputmode="numeric" maxlength="3" aria-label="Wins release" ${S.busy?'disabled':''}></label>
    <label>Plans release <input id="xs-p" class="xs-rel" value="${esc(S.plans)}" inputmode="numeric" maxlength="3" aria-label="Plans release" ${S.busy?'disabled':''}></label>
    <details class="xs-teams"><summary>Teams: ${esc(S.teams.map(id=>{const t=teams.find(x=>x.Id===id);return t?LABEL(t):'';}).filter(Boolean).join(', ')||'none')}</summary><div class="xs-tlist">${teams.map(t=>`<label><input type="checkbox" data-xt="${esc(t.Id)}" ${S.teams.includes(t.Id)?'checked':''} ${S.busy?'disabled':''}> ${esc(LABEL(t))}</label>`).join('')}</div></details>
    <span class="toolbar-spacer"></span>
    <button class="button primary" id="xs-gen" ${S.busy?'disabled':''}>${S.deck?'Regenerate':'Generate slides'}</button>
    <button class="button" id="xs-save" ${S.deck&&S.dirty&&!S.busy?'':'disabled'}>Save</button>
    <button class="button" id="xs-show" ${S.deck?'':'disabled'}>Present</button>
    <button class="button" id="xs-dl" aria-haspopup="dialog" title="PowerPoint, Google Slides${S.ver==='v2'?' or HTML':''}" ${S.deck&&!S.busy?'':'disabled'}>Download</button>
    <button class="button" id="xs-print" ${S.deck?'':'disabled'}>Print / PDF</button></div>
  <div class="xs-state"><span id="xs-status" role="status" aria-live="polite"></span><span id="xs-saved">${esc(savedLine())}</span>${ai()?'':'<span class="xs-noai">AI is not available here: Generate builds a draft from the same GUS evidence.</span>'}</div>
  <div class="xs-deck" id="xs-deck"${S.busy?' inert aria-busy="true"':''}>${S.busy?`<div class="xs-busy" role="status" aria-live="polite"><span class="executive-spinner" aria-hidden="true"></span><b id="xs-busy-msg">${esc(S.busyMsg||'Working…')}</b></div>`:''}${!XL()?'<div class="empty-state hub-empty"><h3>The slide template did not load</h3><p>Reload the page.</p></div>':S.deck?(isV2()?(V2?S.deck.slides.map((s,i)=>V2.slideHtml(s,i,S.deck)).join(''):'<div class="empty-state hub-empty"><h3>The V2 slide format did not load</h3><p>Reload the page.</p></div>'):S.deck.slides.map(slideHtml).join('')+thanksHtml()+(window.XS_USE&&window.XS_USE.line(S.deck)?`<p class="xs-use" style="font-size:11px;color:#706E6B;margin:6px 2px">${esc(window.XS_USE.line(S.deck))}</p>`:'')):`<div class="empty-state hub-empty"><h3>No saved ${esc(VERS[S.ver])} deck for ${esc(S.wins)} / ${esc(S.plans)} yet</h3><p>Pick the releases and teams, then Generate slides (you choose V1 or V2 there).</p></div>`}</div>`;
  if(S.deck)requestAnimationFrame(()=>fit(el));
}
function readBack(){
  if(!S.deck||!S.el)return;
  S.el.querySelectorAll('.xs-slide[data-xi]').forEach(sec=>{const s=S.deck.slides[+sec.dataset.xi];if(!s)return;sec.querySelectorAll('[data-xf]').forEach(n=>setF(s,n.dataset.xf,edVal(n)));});
}
/* Ends the busy lock on the page now shown without repainting (a repaint would drop text typed during a save; the page may also have been re-rendered while busy). */
function unlock(){const el=S.el;if(!el)return;const d=el.querySelector('#xs-deck');if(d){d.removeAttribute('inert');d.removeAttribute('aria-busy');}el.querySelectorAll('[data-xv],.xs-rel,[data-xt],#xs-gen').forEach(n=>{n.disabled=false;});paintKeep();}
function paintKeep(){const b=S.el&&S.el.querySelector('#xs-save');if(b){b.textContent='Save';b.disabled=!S.dirty;}}
function markDirty(){if(!S.dirty){S.dirty=true;const b=S.el.querySelector('#xs-save');if(b&&!S.busy)b.disabled=false;}const n=S.el.querySelector('#xs-saved');if(n)n.textContent=savedLine();}

async function load(){
  S.busy=true;S.deck=null;S.revision=null;S.dirty=false;S.savedAt='';S.savedBy='';paint();status('Loading the saved deck…');
  S.notes='';try{const r=await call('xs-get',{deckId:deckId()});S.deck=r.deck||null;if(S.deck){S.deck.format=S.deck.format==='v2'?'v2':'v1';if(S.deck.format!==S.ver)S.deck=null;else if(S.ver==='v2')S.notes=S.deck.notes||'';}S.revision=r.revision??null;S.savedAt=r.updatedAt||'';S.savedBy=r.savedBy||'';S.busy=false;paint();status('');}
  catch(e){S.busy=false;paint();status('Could not load the saved deck: '+e.message,true);}
}
async function generate(){if(S.busy)return;
  const teams=(H.teams||[]).filter(t=>S.teams.includes(t.Id)),pick=S.teams.map(id=>teams.find(t=>t.Id===id)).filter(Boolean);
  if(!pick.length){status('Pick at least one team.',true);return;}
  const ch=await pickFormat();if(!ch)return;
  if(ch.ver!==S.ver){if(S.dirty&&!(await H.confirm({title:'Unsaved changes',message:'Switching to '+VERS[ch.ver]+' drops the edits you have not saved on this deck. Continue?',ok:'Switch',cancel:'Stay',danger:true})))return;S.ver=ch.ver;await load();}
  S.fresh=!!ch.fresh;   // session-only: write every team with AI even when its GUS evidence did not change
  if(ch.typed||ch.notes||S.ver!=='v2')S.notes=ch.notes;   // an untouched, still-empty box (notes fetch not back yet) keeps the notes loaded with the V2 deck
  if(S.ver==='v2')return generateV2(pick);
  if(S.deck&&(S.dirty||S.savedAt)&&!(await H.confirm({title:'Regenerate slides?',message:'This replaces the text on every slide with a new draft. The new draft is saved at once and replaces the saved deck for everyone.',ok:'Regenerate',cancel:'Keep my slides',danger:true})))return;
  readBack();const title=S.deck&&S.deck.slides.find(s=>s.kind==='title');
  window.XS_USE&&window.XS_USE.reset();S.busy=true;paint();const useAi=ai();let reads=await readAll(pick,'v1',RV1,m=>status(m));
  if(useAi&&!S.fresh){status('GUS read for every team. Saved slides found: choose to use them or rewrite…');const c=await askCache(pick,reads);if(!c){S.busy=false;paint();status('Generate cancelled: the slides were not changed.');return;}S.fresh=c==='fresh';if(S.fresh)reads=await readAll(pick,'v1',RV1,m=>status(m));}
  const slides=[title?{...title}:{kind:'title',title:S.scope&&S.scope!=='all'?pick.map(LABEL).join(', '):'CFS Teams',subtitle:`${S.wins} Release Readout`}],fails=[];let nAi=0;
  let nCache=0;for(const t of pick){try{const s=await draftTeam(t,useAi,m=>status(m),reads.get(t.Id));if(s._how==='ai')nAi++;if(s._how==='cache')nCache++;delete s._how;slides.push(s);}catch(e){fails.push(LABEL(t)+': '+e.message);}}
  S.deck={wins:S.wins,plans:S.plans,slides,usage:window.XS_USE?window.XS_USE.get():undefined};S.busy=false;S.dirty=true;paint();
  const what=`${slides.length-1} team slide${slides.length===2?'':'s'} drafted${useAi?` (${nAi} with AI${nCache?`, ${nCache} reused: no GUS change since their last AI draft`:''}${nAi+nCache<slides.length-1?', the rest from the GUS evidence':''})`:' from the GUS evidence'}.${fails.length?' Not drafted: '+fails.join('; ')+'.':''}`;
  if(slides.length<2){status(what,true);return;}
  status(what+' Saving…',!!fails.length);await save(what+' ');   // saved for everyone straight away; edit and Save again any time
}
async function generateV2(pick){
  if(!v2()){status('The V2 slide format did not load. Reload the page.',true);return;}
  if(S.deck&&(S.dirty||S.savedAt)&&!(await H.confirm({title:'Regenerate slides?',message:'This replaces every V2 slide with a new draft. The new draft is saved at once and replaces the saved deck for everyone.',ok:'Regenerate',cancel:'Keep my slides',danger:true})))return;
  readBack();const t0=S.deck&&S.deck.format==='v2'&&S.deck.slides.find(s=>s.kind==='x2title');
  window.XS_USE&&window.XS_USE.reset();S.busy=true;paint();const useAi=ai();let r;
  let reads=await readAll(pick,'v2',V2.rv,m=>status(m));
  if(useAi&&!S.fresh){status('GUS read for every team. Saved slides found: choose to use them or rewrite…');const c=await askCache(pick,reads);if(!c){S.busy=false;paint();status('Generate cancelled: the slides were not changed.');return;}S.fresh=c==='fresh';if(S.fresh)reads=await readAll(pick,'v2',V2.rv,m=>status(m));}
  try{r=await V2.draft(pick,S.notes,useAi,m=>status(m),t0?{...t0}:null,reads);}catch(e){S.busy=false;paint();status('Not drafted: '+e.message,true);return;}
  S.deck={format:'v2',wins:S.wins,plans:S.plans,notes:S.notes,slides:r.slides,usage:window.XS_USE?window.XS_USE.get():undefined};S.busy=false;S.dirty=true;paint();
  const what=`${r.slides.length} V2 slides drafted for ${r.teams-r.fails.length} team${r.teams-r.fails.length===1?'':'s'}${useAi?` (${r.nAi} with AI${r.nCache?`, ${r.nCache} reused: no GUS change since their last AI draft`:''}${r.nAi+(r.nCache||0)<r.teams-r.fails.length?', the rest from the GUS evidence':''})`:' from the GUS evidence'}${r.priFb?` (priorities for ${r.priFb} team${r.priFb===1?'':'s'} follow the plan-order draft: the AI cards did not match the plan epics)`:''}${r.issues?`, ${r.issues} recent issue${r.issues===1?'':'s'} from your notes`:''}.${r.fails.length?' Not drafted: '+r.fails.join('; ')+'.':''}`;
  if(r.fails.length===r.teams){status(what,true);return;}
  status(what+' Saving…',!!r.fails.length);await save(what+' ');
}
/* Asked on every Generate: which format (V1 readout template / V2 executive review) and, for V2, optional notes on recent issues. */
function pickFormat(){
  return new Promise(res=>{
    const prev=document.activeElement,ov=document.createElement('div');ov.className='hub-confirm-ov';
    ov.innerHTML=`<div class="hub-confirm xs-pick" role="dialog" aria-modal="true" aria-labelledby="xs-pk-t"><h2 id="xs-pk-t">Generate slides: pick the format</h2>
      <label class="xs-opt"><input type="radio" name="xs-v" value="v1" ${S.ver==='v1'?'checked':''}><div><b>${esc(VERS.v1)}</b><span>The CFS readout PowerPoint template: a title slide, one slide per team (${esc(S.wins)} wins, ${esc(S.plans)} plans, dependencies and risks), Thank you. Download as PowerPoint or Google Slides.</span></div></label>
      <label class="xs-opt"><input type="radio" name="xs-v" value="v2" ${S.ver==='v2'?'checked':''}><div><b>${esc(VERS.v2)}</b><span>The executive review deck: title with agenda, ${esc(S.wins)} accomplishment cards per team, recent issues, ${esc(S.plans)} priorities with a flagship card. Download as PowerPoint, Google Slides or HTML.</span></div></label>
      <div class="xs-pk-notes" ${S.ver==='v2'?'':'hidden'}><label for="xs-pk-n"><b>Recent issues (optional)</b></label>
        <textarea id="xs-pk-n" maxlength="4000" placeholder="One issue per paragraph, e.g.&#10;Customer A (Sev 1): what happened, why, and the impact.&#10;Stabilized: what was done&#10;Next: what comes next&#10;Bottom line: the lesson">${esc(S.notes)}</textarea>
        <p class="xs-hint">GUS has no record of these, so they come only from what you type here. Leave empty for no recent issue slides.</p></div>
      <label class="xs-fresh" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0 0;font-size:13px"><input type="checkbox" id="xs-pk-fresh"><span><b>Write fresh with AI</b>: GUS is always read again. When a team's epics, updates and work items did not change since its last AI draft (up to 7 days), you are asked whether to use that cached draft or rewrite it. Tick to rewrite every team without asking.</span></label>
      <div class="hub-confirm-b"><button type="button" class="button" data-pk="0">Cancel</button><button type="button" class="button primary" data-pk="1">Generate</button></div></div>`;
    const val=()=>(ov.querySelector('input[name=xs-v]:checked')||{}).value||S.ver;
    const done=ok=>{document.removeEventListener('keydown',key,true);const r=ok?{ver:val(),notes:String(ov.querySelector('#xs-pk-n').value||'').slice(0,4000),typed,fresh:!!(ov.querySelector('#xs-pk-fresh')||{}).checked}:null;ov.remove();try{prev&&prev.focus&&prev.focus();}catch(_){}res(r);};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(false);}};
    /* Picking V2 from a V1 session fills the box with the notes saved on the V2 deck (unless the user already typed some), so they are not lost on Regenerate */
    const ta=ov.querySelector('#xs-pk-n');let typed=false,asked=false;ta.addEventListener('input',()=>{typed=true;});
    ov.addEventListener('change',()=>{ov.querySelector('.xs-pk-notes').hidden=val()!=='v2';
      if(val()==='v2'&&S.ver!=='v2'&&!asked&&!typed&&!ta.value){asked=true;call('xs-get',{deckId:deckId('v2')}).then(r=>{const n=r&&r.deck&&r.deck.format==='v2'&&r.deck.notes;if(n&&!typed&&!ta.value&&ov.isConnected)ta.value=String(n).slice(0,4000);}).catch(()=>{});}});
    ov.addEventListener('click',e=>{const b=e.target.closest('[data-pk]');if(b)done(b.dataset.pk==='1');else if(e.target===ov)done(false);});
    document.addEventListener('keydown',key,true);(H.popHost?H.popHost():document.body).appendChild(ov);ov.querySelector('input[name=xs-v]:checked')?.focus();
  });
}
function downloadHtml(){
  if(!S.deck||!isV2()||!v2())return;readBack();
  const t=S.deck.slides.find(x=>x.kind==='x2title'),name=((t&&t.title)||'Executive review '+S.wins).replace(/[^\w.-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,80)+'.html';
  saveFile(V2.exportHtml(S.deck),name,'text/html');
  status(`Downloaded ${name} (${S.deck.slides.length} slides, V2 executive review: open it in a browser; arrows to move, F for full screen, print for PDF).`);
}
async function save(pre){pre=typeof pre==='string'?pre:'';
  if(!S.deck||S.busy)return;readBack();S.busy=true;const b=S.el.querySelector('#xs-save');if(b){b.disabled=true;b.textContent='Saving…';}
  const e0=S.edits;
  try{const r=await call('xs-save',{deckId:deckId(),deck:S.deck,revision:S.revision});S.revision=r.revision;S.savedAt=r.updatedAt;S.busy=false;
    if(S.edits!==e0){S.dirty=false;markDirty();unlock();status(pre+'Saved. You typed more while saving: Save again to keep that too.');return;}S.dirty=false;
    const g=await call('xs-get',{deckId:deckId()}).catch(()=>null);if(g&&g.deck&&S.edits===e0){S.deck=g.deck;S.revision=g.revision;S.savedBy=g.savedBy||'';}
    paint();status(pre+'Saved. Everyone opening '+S.wins+' / '+S.plans+' ('+VERS[S.ver]+') sees this deck; edit any text and Save again.');window.toast?.('Executive slides saved',false);}
  catch(e){S.busy=false;unlock();status(pre+'Not saved: '+e.message+' Your slides are still here: Save to try again.',true);}
}
function present(){
  if(S.present>=0)return;readBack();const deck=S.el.querySelector('#xs-deck');if(!deck)return;S.present=0;deck.classList.add('xs-show');
  const show=()=>deck.querySelectorAll('.xs-slide').forEach((s,i)=>s.classList.toggle('on',i===S.present));show();
  const n=deck.querySelectorAll('.xs-slide').length,key=e=>{if(!deck.isConnected){end();return;}if(e.target.closest&&e.target.closest('[contenteditable]'))return;if(['ArrowRight','PageDown',' '].includes(e.key)){S.present=Math.min(n-1,S.present+1);show();e.preventDefault();}else if(['ArrowLeft','PageUp'].includes(e.key)){S.present=Math.max(0,S.present-1);show();e.preventDefault();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end();}};
  const end=()=>{S._end=null;window.removeEventListener('keydown',key,true);deck.classList.remove('xs-show');deck.querySelectorAll('.xs-slide').forEach(s=>s.classList.remove('on'));S.present=-1;if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});};
  S._end=end;window.addEventListener('keydown',key,true);
  const fs=()=>{if(!document.fullscreenElement){document.removeEventListener('fullscreenchange',fs);if(S.present>=0)end();}};
  if(deck.requestFullscreen)deck.requestFullscreen().then(()=>document.addEventListener('fullscreenchange',fs)).catch(()=>{});
}
function bind(el){
  el.addEventListener('click',e=>{const t=e.target;
    if(t.closest('#xs-gen'))generate();else if(t.closest('#xs-save'))save();else if(t.closest('#xs-show'))present();else if(t.closest('#xs-dl'))download();
    else if(t.closest('[data-xv]')){const v=t.closest('[data-xv]').dataset.xv;if(v!==S.ver&&!S.busy)(async()=>{if(S.dirty&&!(await H.confirm({title:'Unsaved changes',message:'Switching format drops the edits you have not saved. Continue?',ok:'Switch',cancel:'Stay',danger:true})))return;S.ver=v;load();})();}
    else if(t.closest('#xs-print')){readBack();document.body.classList.add('xs-printing');window.print();setTimeout(()=>document.body.classList.remove('xs-printing'),500);}
    else if(S.present>=0&&t.closest('.xs-show')&&!t.closest('[contenteditable]')){const n=el.querySelectorAll('.xs-slide').length;S.present=(S.present+1)%n;el.querySelectorAll('.xs-slide').forEach((s,i)=>s.classList.toggle('on',i===S.present));}});
  el.addEventListener('input',e=>{const n=e.target.closest('[data-xf]');if(!n)return;const sec=n.closest('.xs-slide'),sl=S.deck&&sec&&S.deck.slides[+sec.dataset.xi];if(sl)setF(sl,n.dataset.xf,edVal(n));S.edits++;markDirty();if(sec)fitSoon(sec);});
  el.addEventListener('drop',e=>{if(e.target.closest&&e.target.closest('[data-xf]'))e.preventDefault();});   // dropped HTML would skip the text-only paste
  el.addEventListener('paste',e=>{const n=e.target.closest&&e.target.closest('[data-xf]');if(!n)return;e.preventDefault();const t=(e.clipboardData||window.clipboardData).getData('text/plain');document.execCommand('insertText',false,t);});
  el.addEventListener('keydown',e=>{const n=e.target.closest&&e.target.closest('.xs-ed1');if(n&&e.key==='Enter'){e.preventDefault();n.blur();}
    if(e.target.closest&&e.target.closest('[data-xf]')&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(S.dirty)save();}});
  el.addEventListener('change',async e=>{const t=e.target;
    if(t.matches('[data-xt]')){S.teams=[...el.querySelectorAll('[data-xt]:checked')].map(x=>x.dataset.xt);const sm=el.querySelector('.xs-teams summary');if(sm)sm.textContent='Teams: '+((H.teams||[]).filter(x=>S.teams.includes(x.Id)).map(LABEL).join(', ')||'none');}
    else if(t.matches('.xs-rel')){if(S.busy){el.querySelector('#xs-w').value=S.wins;el.querySelector('#xs-p').value=S.plans;return;}const w=el.querySelector('#xs-w').value.trim(),p=el.querySelector('#xs-p').value.trim();if(!/^\d{3}$/.test(w)||!/^\d{3}$/.test(p)){status('Releases are three digits, e.g. 266 and 268.',true);return;}
      if(S.dirty&&!(await H.confirm({title:'Unsaved changes',message:'Switching releases drops the edits you have not saved. Continue?',ok:'Switch',cancel:'Stay',danger:true}))){el.querySelector('#xs-w').value=S.wins;el.querySelector('#xs-p').value=S.plans;return;}
      S.wins=w;S.plans=p;load();}});
}
window.addEventListener('beforeunload',e=>{if(S.dirty&&S.el&&S.el.isConnected){e.preventDefault();e.returnValue='';}});
H.register({id:'xslides',label:'Executive Slides',icon:'publish',tone:'amber',desc:'Release readout slides: wins from GUS updates, plans from the planner',needsTeam:false,
  stat:()=>({text:'Executive release readout slides (editable, saved for everyone)'}),
  render(host){if(S._end)S._end();host.innerHTML='<div class="xs-page"></div>';const el=host.firstChild;S.el=el;bind(el);
    const sc=scopeOf(H.team);if(S.scope!==sc&&!S.busy){if(S.scope!==undefined&&S.dirty){const was=S.scope;H.confirm({title:'Unsaved changes',message:'The slides for the previous team have edits you have not saved. Switching team drops them. Continue?',ok:'Switch',cancel:'Stay',danger:true}).then(ok=>{if(ok){if(scopeOf(H.team)!==sc||!el.isConnected)return;S.scope=sc;S.teams=scopeTeams(H.team);S.deck=null;S.dirty=false;load();}else H.setTeam(was==='all'?'all':was.includes(',')?was.split(','):was);});paint();return;}
      S.scope=sc;S.teams=scopeTeams(H.team);S.deck=null;S.dirty=false;}
    if(S.deck&&(S.dirty||S.busy)){paint();return;}load();}});
window.RI_XS=S;window.RI_XS_PPTX={buildPptx,paras};window.RI_XS_V2=()=>v2();   // tests
})();
