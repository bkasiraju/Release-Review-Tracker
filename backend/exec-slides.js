'use strict';
/* Executive Slides (release readout deck).
 *   xs-source {teamId, wins:'266', plans:'268'}  evidence for one team slide (read-only):
 *     wins  = GUS epics in the team's planned release(s) whose name holds <wins> as its own number (relHas: "MQ 266", "266 - CARE",
 *             "[266] Scale Center"): health, Path to Green, the latest dated update, the latest saved AI summary (any fingerprint: the slide
 *             wants the newest text, not a cache hit) and `work` (workOf: what the epic's GUS work items show, for epics with no update)
 *     plans = planner epics whose release name holds <plans>, in plan order (order is never changed); when the team has no planner
 *             epics there, the GUS epics of that release in GUS priority order (planFrom 'gus')
 *   xs-get / xs-save {deckId, deck, revision}  the edited deck, shared with the team (ContentStore 'settings', key xs-<deckId>).
 * Two formats: V1 readout template (deck id r<wins>-<plans>) and V2 executive review (deck id v2-r<wins>-<plans>, kinds x2title/x2cards/x2issue).
 * Slide text is stored as a small HTML subset (b/strong/i/em/u/br/ul/ol/li/p/div/span, no attributes); everything else is stripped here. */
const {parseComments,plainText}=require('./comments');
const SF_ID=/^[a-zA-Z0-9]{15,18}$/,REL=/^[0-9]{3}$/,DECK=/^[a-z0-9-]{1,40}$/;
const tx=v=>typeof v==='string'?v:(v&&v.text)||'';
/* Slide text is never cut off with an ellipsis (user, 14 Dec 2026): a long text ends at its last full sentence inside n, else at a word. */
const clip=(s,n)=>{s=String(s||'').replace(/\s+/g,' ').trim();if(s.length<=n)return s;const c=s.slice(0,n),se=Math.max(c.lastIndexOf('. '),c.lastIndexOf('! '),c.lastIndexOf('? '));if(se>n*0.4)return c.slice(0,se+1);const sp=c.lastIndexOf(' ');return (sp>0?c.slice(0,sp):c).replace(/[\s,;:|–—-]+$/,'');};
/* Plan header fields typed into a goal or outcome ("Eng owners (text only): A, B | Priority: High", "Outcome:", "Description") are not
   content: the tile shows only what the work delivers (user, 14 Dec 2026). */
const META_END='(?=\\s*(?:\\||\\n|$)|\\s+(?:priority|outcome|goal|smart goal|description|status|objective)\\s*:)';
const noMeta=s=>String(s==null?'':s)
  .replace(new RegExp('(^|\\||\\n)[ \\t]*(?:eng(?:ineering)?\\s+)?(?:owners?|dri|pm|em|tpm|assignees?|leads?)\\b[^:|\\n]{0,30}:[^|\\n]*?'+META_END,'gi'),'$1')
  .replace(new RegExp('(^|\\||\\n)[ \\t]*(?:priority|status|health|theme|line)\\s*:[ \\t]*(?:P\\d|high(?:est)?|medium|low(?:est)?|critical|normal|major|minor|on track|at risk|watch|blocked|not started|completed?|ABL|BTL|ATL)\\b\\.?'+META_END,'gi'),'$1')
  .replace(/\s*\|\s*/g,'\n').replace(/(^|\n)[ \t]*(?:outcome|goal|smart goal|objective|purpose|summary|overview|deliverables|description)[ \t]*[:–-][ \t]*/gi,'$1').replace(/^\s*[Dd]escription\s+(?=[A-Z])/,'').trim();
const wsNames=(e,nn)=>(Array.isArray(e.workstreams)?e.workstreams:[]).filter(w=>w&&w.name&&!w.wi).slice(0,6).map(w=>nn(clip(String(w.name).replace(/^\s*(?:WS|WI)\s*:\s*/i,''),90))).filter(Boolean);

async function rows(sf,soql){let p=await sf.query(soql);const out=[...(p.records||[])];while(p.done===false&&p.nextRecordsUrl&&sf.queryMore){p=await sf.queryMore(p.nextRecordsUrl);out.push(...(p.records||[]));}return out;}
function latestUpdate(raw){
  const txt=String(raw||'');if(!txt.trim())return '';
  try{const secs=(parseComments(txt,new Date().getFullYear()).sections||[]).filter(x=>x&&x.text&&x.text.trim()),last=secs.slice().sort((a,b)=>String(b.effectiveMonth||b.month||'').localeCompare(String(a.effectiveMonth||a.month||'')))[0];if(last)return clip(last.text,900);}catch(_){/* fall through */}
  return clip(plainText(txt),900);
}
/** A release name holds the release number as its own number ("268 - CARE", "[268] Scale Center", "GCP BDS-268"), not inside another (2680, 1268). */
const relHas=(name,n)=>new RegExp('(^|[^0-9])'+n+'([^0-9]|$)').test(String(name||''));
// Closed without delivering (Closed - Duplicate / Defunct / No Fix ...) is never a win (review r115.31).
const NOT_DONE=/duplicate|defunct|no fix|never|not a bug|not reproducible|won'?t fix|cancel/i;
const DONE=/^(closed|completed|fixed)/i,MOVING=/in progress|code review|ready for review|qa in progress|waiting|triaged|integrate|pending release|qa complete/i;
/** Work-item evidence of one epic: counts, the latest closed titles and what is in progress (newest first; titles only, no people). */
function workOf(list){
  list=list||[];if(!list.length)return null;
  list=list.filter(w=>!NOT_DONE.test(w.Status__c||''));if(!list.length)return null;
  const done=list.filter(w=>DONE.test(w.Status__c||'')),moving=list.filter(w=>!DONE.test(w.Status__c||'')&&MOVING.test(w.Status__c||''));
  const t=w=>clip(plainText(w.Subject__c||'').replace(/^\s*(?:WS|WI)\s*:\s*/i,''),140);
  const pick=(a,n)=>{const seen=new Set(),out=[];for(const w of a){const k=t(w);if(k&&!seen.has(k)&&out.length<n){seen.add(k);out.push(w);}}return out;};
  const c=pick(done,5),o=pick(moving,3),r={total:list.length,closed:done.length,inProgress:moving.length,closedTitles:c.map(t),openTitles:o.map(t)};
  // ids of the listed items (not sent to the browser): their GUS details give the AI the context of what was delivered (user, 13 Dec 2026)
  Object.defineProperty(r,'_ids',{value:{c:c.map(w=>w.Id).filter(Boolean),o:o.map(w=>w.Id).filter(Boolean)},enumerable:false});
  return r;
}
/* Removes people from slide evidence: @mentions, the team members' full names, and their first names when written as a name (capitalised,
 * not a common word). What the person did stays, told about "the team". */
const NOT_NAME=new Set(('will mark may june april august grace hope joy bill pat max art rich chase case lane dawn sky rose faith summer win wins plan plans team page sam grant frank ruby aurora iris jade victor hunter ray sterling chip gene ivy amber hazel jasper sage cliff dean drew rob guy king '+
  'kafka redis mesh nova atlas apollo phoenix orion titan falcon helix spark storm flash echo delta sigma').split(' '));
const reEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function noNames(names){
  const full=[...new Set((names||[]).map(n=>String(n||'').replace(/\s+/g,' ').trim()).filter(n=>n.length>=4&&/\s/.test(n)))].sort((a,b)=>b.length-a.length);
  const first=[...new Set(full.map(n=>n.split(' ')[0]).filter(f=>f.length>=3&&/^[A-Z][a-z]+$/.test(f)&&!NOT_NAME.has(f.toLowerCase())))];
  const reFull=full.length?new RegExp('\\b(?:'+full.map(reEsc).join('|')+')\\b','gi'):null,reFirst=first.length?new RegExp('\\b(?:'+first.map(reEsc).join('|')+')\\b(?:\'s)?','g'):null;
  return t=>{t=String(t==null?'':t);if(!t)return t;
    t=t.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,'').replace(/@\[[^\]]{1,60}\]|(?<![\w.])@[A-Za-z][\w.'-]*(?:\s[A-Z][\w'-]+)?/g,'the team');
    if(reFull)t=t.replace(reFull,'the team');if(reFirst)t=t.replace(reFirst,m=>/'s$/.test(m)?"the team's":'the team');
    return t.replace(/\bthe team(?:\s*(?:,|&|and|\/)\s*the team)+/gi,'the team').replace(/\(\s*the team\s*\)/gi,'')
      .replace(/\b(?:owners?|assignees?|cc|dri|poc)\s*:?\s*the team\s*[.;,]?\s*/gi,'').replace(/[,;]?\s*\b(?:thanks|thank you|kudos|shout-?outs?)\b(?:\s+to)?\s+the team\b/gi,'')   // "Owner: <name>." / "cc @x" lines say nothing once the name is gone
      .replace(/\s+([.;,])/g,'$1').replace(/^[\s.;,:]+/,'').replace(/^the team\b/,'The team').replace(/\s{2,}/g,' ').trim();};
}
const detailText=h=>clip(plainText(String(h||'')).replace(/https?:\/\/\S+/g,'').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,'').replace(/\b(?:TD|Link|Links?)\s*:\s*/gi,'').replace(/\s*[()]\s*[()]\s*/g,' '),220);
async function source({sf,store,planner},b){
  const teamId=String(b&&b.teamId||''),wins=String(b&&b.wins||''),plans=String(b&&b.plans||'');
  if(!SF_ID.test(teamId))throw Error('Unknown team.');if(!REL.test(wins)||!REL.test(plans))throw Error('Releases must be three digits, e.g. 266 and 268.');
  // The release number may sit anywhere in the name (user, 13 Dec 2026): "MQ 266", "268 - CARE", "GCP BDS-268", "[268] Scale Center",
  // "Warden AIOps Platform 266 Planned Release". Matching only names ending in " 266" left 6 teams with no slide content.
  const rel=await rows(sf,`SELECT Id, Name FROM ADM_Planned_Release__c WHERE Team__c = '${teamId}' AND (Name LIKE '%${wins}%' OR Name LIKE '%${plans}%') LIMIT 50`);
  const winRel=rel.filter(r=>relHas(r.Name,wins)),planRel=rel.filter(r=>relHas(r.Name,plans));
  // Slides never name people (user, 13 Dec 2026): the team's GUS member names and @mentions are taken out of every text before it is sent.
  let rosterErr=false;
  const members=await rows(sf,`SELECT Member_Name__r.Name FROM ADM_Scrum_Team_Member__c WHERE Scrum_Team__c = '${teamId}' LIMIT 200`).catch(()=>{rosterErr=true;return [];});   // a failed read is reported and never cached (review r115.33)
  const nn=noNames(members.map(m=>(m.Member_Name__r||{}).Name));
  let epics=[];
  if(winRel.length)epics=await rows(sf,`SELECT Id, Name, toLabel(Health__c), Priority__c, Description__c, Epic_Health_Comments__c, Path_to_Green__c, Project__r.Name, Planned_Release__r.Name FROM ADM_Epic__c WHERE Planned_Release__c IN (${winRel.map(r=>`'${r.Id}'`).join(',')}) ORDER BY Priority__c NULLS LAST, Name LIMIT 60`);
  // Saved AI summaries, 8 reads at a time (GUS Apps rate-limits bursts; the whole request must finish inside 25 s).
  const summaries=new Array(epics.length).fill(null);let at=0;
  const t0=Date.now();let skipped=0,readErrors=0;
  await Promise.all(Array.from({length:Math.min(8,epics.length)},async()=>{while(at<epics.length){if(Date.now()-t0>12000){skipped=epics.length-at;at=epics.length;break;}const k=at++;try{const d=await store.get('settings','eas-'+epics[k].Id.slice(0,15));if(d&&d.epicSummary&&d.epicSummary.summary)summaries[k]={...d.epicSummary.summary,generatedAt:d.epicSummary.generatedAt};}catch(_){readErrors++;}}}));
  // Work items under each wins epic (read-only): what moved, for an epic with no monthly update or saved AI summary (user, 13 Dec 2026).
  const work=new Map();let workNote='';
  if(epics.length&&Date.now()-t0<16000)try{
    const wi=await rows(sf,`SELECT Id, Epic__c, Subject__c, Status__c, LastModifiedDate FROM ADM_Work__c WHERE Epic__c IN (${epics.map(e=>`'${e.Id}'`).join(',')}) AND Status__c NOT IN ('Never', 'Duplicate') ORDER BY LastModifiedDate DESC LIMIT 3000`);
    if(wi.length>=3000)workNote='Over 3000 work items: the counts cover the 3000 changed most recently only.';
    for(const w of wi)if(w.Epic__c){const k=String(w.Epic__c).slice(0,15);if(!work.has(k))work.set(k,[]);work.get(k).push(w);}
  }catch(e){workNote='Work items could not be read ('+clip(e.message,120)+'); epics without an update use their GUS health only.';}
  const wk=epics.map(e=>workOf(work.get(String(e.Id).slice(0,15))));
  // GUS details of the listed work items (read-only, at most 8 per epic), so wins can say what was delivered and why it matters, not a count.
  const ids=[...new Set(wk.flatMap(w=>w?[...w._ids.c,...w._ids.o]:[]))].filter(x=>SF_ID.test(x)),det=new Map();
  if(ids.length&&Date.now()-t0<15000)try{
    const parts=[];for(let i=0;i<ids.length;i+=100)parts.push(ids.slice(i,i+100));
    await Promise.all(parts.map(async p=>{for(const r of await rows(sf,`SELECT Id, Details__c FROM ADM_Work__c WHERE Id IN (${p.map(x=>`'${x}'`).join(',')})`))det.set(r.Id,detailText(r.Details__c));}));
  }catch(e){workNote=workNote||'Work item details could not be read ('+clip(e.message,120)+'); the slides use their titles only.';}
  for(const w of wk)if(w){w.closedDetails=w._ids.c.map(i=>det.get(i)||'');w.openDetails=w._ids.o.map(i=>det.get(i)||'');}
  for(const w of wk)if(w){for(const k of ['closedTitles','openTitles','closedDetails','openDetails'])w[k]=w[k].map(nn);}
  const winsOut=epics.map((e,i)=>{const s=summaries[i]||{};return {id:e.Id,work:wk[i],goal:clip(nn(noMeta(plainText(e.Description__c||'').replace(/^\s*(?:SMART Goal|Deliverables)\s*:\s*/i,''))),400),name:e.Name||'',health:e.Health__c||'',priority:e.Priority__c||'',project:(e.Project__r||{}).Name||'',release:(e.Planned_Release__r||{}).Name||'',
    update:nn(latestUpdate(e.Epic_Health_Comments__c)),pathToGreen:nn(clip(plainText(e.Path_to_Green__c||''),600)),
    ai:summaries[i]?{headline:nn(clip(s.headline,300)),accomplishments:(s.accomplishments||[]).slice(0,6).map(x=>nn(clip(tx(x),300))),inProgress:(s.inProgress||[]).slice(0,4).map(x=>nn(clip(tx(x),300))),planForward:(s.planForward||[]).slice(0,4).map(x=>nn(clip(tx(x),300))),learnings:(s.learnings||[]).slice(0,3).map(x=>nn(clip(tx(x),300))),generatedAt:s.generatedAt||''}:null};});
  let plansOut=[],planError='';if(Date.now()-t0>=20000)planError='Plans were not read in time; generate again.';else
  try{const r=await planner.getPlan(store,teamId,null,false),pl=r&&r.plan;
    if(pl){const prj=new Map((pl.projects||[]).map(p=>[p.id,p.name||'']));plansOut=(pl.epics||[]).filter(e=>relHas(e.releaseName,plans)||planRel.some(x=>String(x.Id).slice(0,15)===String(e.releaseId||'').slice(0,15)))
      .map((e,i)=>({rank:i+1,id:e.id,gusId:e.gusId||'',name:e.name||'',smartGoal:nn(clip(noMeta(String(e.smartGoal||'').replace(/^\s*SMART Goal:\s*/i,'')),700)),priority:e.priority==null?'':e.priority,line:e.line==='ABL'?'ATL':'BTL',outcome:nn(clip(noMeta(e.outcome),400)),ws:wsNames(e,nn),project:prj.get(e.projectId)||'',release:e.releaseName||''}));}}
  catch(e){planError=clip(e.message,200);}
  // A linked planner epic with no SMART goal and no outcome takes its GUS Description (read-only), so its priority tile is never empty (user, 14 Dec 2026).
  let goalErr=false;const bare=plansOut.filter(e=>!e.smartGoal&&!e.outcome&&SF_ID.test(e.gusId)).slice(0,60);
  if(bare.length&&Date.now()-t0<20000)try{const g=new Map((await rows(sf,`SELECT Id, Description__c FROM ADM_Epic__c WHERE Id IN (${[...new Set(bare.map(e=>e.gusId))].map(i=>`'${i}'`).join(',')})`)).map(r=>[String(r.Id).slice(0,15),r.Description__c]));
    for(const e of bare){const d=g.get(e.gusId.slice(0,15));if(d)e.smartGoal=nn(clip(noMeta(plainText(d).replace(/^\s*SMART Goal:\s*/i,'')),700));}}catch(_){goalErr=true;}
  // No ReleaseIQ plan for this release (user, 13 Dec 2026: Scale Platform, Proactive Intelligence, Trust 360 plan in GUS only): use the GUS
  // epics of the plans release, read-only, in GUS priority order. A GUS planned release holds ABL epics only (BTL epics are untagged).
  let planFrom=plansOut.length?'plan':'';
  if(!plansOut.length&&planRel.length&&!planError&&Date.now()-t0<20000)try{
    const ge=await rows(sf,`SELECT Id, Name, Priority__c, Description__c, Project__r.Name, Planned_Release__r.Name FROM ADM_Epic__c WHERE Planned_Release__c IN (${planRel.map(r=>`'${r.Id}'`).join(',')}) ORDER BY Priority__c NULLS LAST, Name LIMIT 60`);
    plansOut=ge.map((e,i)=>({rank:i+1,id:e.Id,gusId:e.Id,name:e.Name||'',smartGoal:nn(clip(noMeta(plainText(e.Description__c||'').replace(/^\s*SMART Goal:\s*/i,'')),700)),priority:e.Priority__c==null?'':e.Priority__c,line:'ATL',outcome:'',ws:[],project:(e.Project__r||{}).Name||'',release:(e.Planned_Release__r||{}).Name||''}));
    if(plansOut.length)planFrom='gus';
  }catch(e){planError=planError||clip(e.message,200);}
  const out={teamId,wins,plans,planFrom,winReleases:winRel.map(r=>r.Name),planReleases:planRel.map(r=>r.Name),winsEpics:winsOut,planEpics:plansOut,planError,workNote,summaryNote:skipped||readErrors?`${skipped+readErrors} AI summar${skipped+readErrors===1?'y':'ies'} could not be read in time${readErrors?' (read errors)':''}; those epics use their GUS update only.`:''};
  if(rosterErr)out.summaryNote=(out.summaryNote?out.summaryNote+' ':'')+'The team member list could not be read, so names may remain: check the slides before sharing.';
  // Draft cache (user, 13 Dec 2026: "dont generate same slides for every user ... fetch the deltas every time"): GUS is read fresh on every
  // Generate; fp is a hash of exactly the evidence the AI sees. When it equals the fp of the last AI draft for this team, release pair and
  // format (and the prompt version rv, and the draft is under DRAFT_TTL old), that draft comes back as `cached` and no AI call is needed.
  // A partial read (skipped summaries, failed work or plan read) is never cached or served from the cache.
  out.complete=!skipped&&!readErrors&&!workNote&&!planError&&!rosterErr&&!goalErr;
  out.fp=fpOf(out);
  const fmt=String(b&&b.fmt||''),rv=String(b&&b.rv||'');
  if(out.complete&&FMT.test(fmt)&&RV.test(rv))try{const c=await store.get('settings',draftKey(fmt,teamId,wins,plans));
    if(c&&c.xsDraft&&c.xsDraft.fp===out.fp&&c.xsDraft.rv===rv&&Date.now()-Date.parse(c.xsDraft.at)<DRAFT_TTL)out.cached={draft:c.xsDraft.draft,at:c.xsDraft.at,by:String(c.xsDraft.by||'').slice(0,80)};}catch(_){/* no cache: write a new draft */}
  return out;
}
const crypto=require('crypto');
const FMT=/^v[12]$/,RV=/^[a-z0-9]{1,16}$/,FP=/^[a-f0-9]{64}$/,DRAFT_TTL=7*24*3600e3;
const draftKey=(fmt,teamId,wins,plans)=>`xsd-${fmt}-${wins}-${plans}-${String(teamId).slice(0,15)}`;
/** Hash of the evidence the slides are drafted from (not the notes about how it was read, which only say whether it is complete). */
const fpOf=s=>crypto.createHash('sha256').update(JSON.stringify([s.teamId.slice(0,15),s.wins,s.plans,s.planFrom,s.winReleases,s.planReleases,s.winsEpics,s.planEpics])).digest('hex');
/** Saves the AI draft of one team slide under the evidence fingerprint it was written from. The draft is only ever read back by the
 *  browser, which runs it through the same checks as a fresh AI reply (parseAi / aiCards grounding, escaping), so it is stored as data. */
async function draftPut(store,b,by){
  const fmt=String(b&&b.fmt||''),teamId=String(b&&b.teamId||''),wins=String(b&&b.wins||''),plans=String(b&&b.plans||''),fp=String(b&&b.fp||''),rv=String(b&&b.rv||'');
  if(!FMT.test(fmt)||!SF_ID.test(teamId)||!REL.test(wins)||!REL.test(plans)||!FP.test(fp)||!RV.test(rv))throw Error('Bad draft cache request.');
  const draft=b&&b.draft;if(!draft||typeof draft!=='object'||Array.isArray(draft))throw Error('Bad draft.');
  if(JSON.stringify(draft).length>60000)throw Error('Draft too large.');
  const k=draftKey(fmt,teamId,wins,plans),old=await store.get('settings',k).catch(()=>null);
  await store.put('settings',k,{id:k,xsDraft:{fp,rv,at:new Date().toISOString(),by:String(by||'').slice(0,80),draft}},old&&old.revision!==undefined?old.revision:null);
  return {saved:true};
}

const OK_TAG=/^(b|strong|i|em|u|br|ul|ol|li|p|div|span)$/i;
/** One linear pass: only exact allow-listed tags are emitted (as bare <tag> / </tag>, attributes dropped); every other '<', '>' and stray '&'
 *  is escaped as text, so removed pieces can never join into a new tag and an unclosed tag stays text. */
function cleanHtml(h){
  const src=String(h||'').slice(0,20000).replace(/<(script|style|iframe|object|embed|svg|math|template|textarea|title|noscript)\b[\s\S]*?<\/\1\s*>/gi,'').replace(/<!--[\s\S]*?-->/g,'');
  const TAG=/^<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s[^<>]*)?\/?>/,ENT=/^&(?:[a-zA-Z][a-zA-Z0-9]{1,30}|#[0-9]{1,7}|#x[0-9a-fA-F]{1,6});/;let out='';
  const open=[];   // tags are kept balanced: a closer with no open match is dropped, a closer of an outer tag closes the inner ones, and
                   // anything left open is closed at the end, so slide text can never close (or leave open) the slide's own markup
  for(let i=0;i<src.length;){
    const c=src[i];
    if(c==='<'){const m=TAG.exec(src.slice(i,i+400));if(m){if(OK_TAG.test(m[2])){const t=m[2].toLowerCase();
        if(t==='br'){if(!m[1])out+='<br>';}
        else if(!m[1]){if(open.length<40){open.push(t);out+=`<${t}>`;}}
        else{const k=open.lastIndexOf(t);if(k>=0)while(open.length>k)out+=`</${open.pop()}>`;}}
      i+=m[0].length;continue;}out+='&lt;';i++;continue;}
    if(c==='>'){out+='&gt;';i++;continue;}
    if(c==='&'){const m=ENT.exec(src.slice(i,i+40));if(m){out+=m[0];i+=m[0].length;continue;}out+='&amp;';i++;continue;}
    if(c==='"'){out+='&quot;';i++;continue;}
    out+=c;i++;
  }
  while(open.length)out+=`</${open.pop()}>`;
  return out;
}
const cleanText=s=>clip(String(s||'').replace(/<[^>]*>/g,''),300);
const TONE=/^(blue|green|orange|red|flag)$/;
const arr=(a,n)=>(Array.isArray(a)?a:[]).slice(0,n);
const cleanCard=c=>(c=c&&typeof c==='object'?c:{},{tone:TONE.test(String(c.tone))?String(c.tone):'blue',icon:clip(cleanText(c.icon),16),title:cleanText(c.title),tag:cleanText(c.tag),statV:clip(cleanText(c.statV),40),statL:cleanText(c.statL),body:cleanHtml(c.body)});
/** Format V2 (executive review) slides: exactly these fields, text cleaned like V1. */
function cleanV2(s){
  if(s.kind==='x2title')return {kind:'x2title',kicker:cleanText(s.kicker),title:cleanText(s.title),subtitle:cleanText(s.subtitle),agenda:arr(s.agenda,6).map(cleanText),meta:cleanText(s.meta)};
  if(s.kind==='x2issue')return {kind:'x2issue',kicker:cleanText(s.kicker),headline:cleanText(s.headline),steps:arr(s.steps,3).map(x=>({e:clip(cleanText(x&&x.e),16),h:cleanText(x&&x.h),p:cleanText(x&&x.p)})),fix:cleanHtml(s.fix),next:cleanHtml(s.next),lesson:cleanHtml(s.lesson)};
  return {kind:'x2cards',teamId:SF_ID.test(String(s.teamId||''))?String(s.teamId):'',title:cleanText(s.title),subtitle:cleanText(s.subtitle),cards:arr(s.cards,8).map(cleanCard)};
}
function cleanUsage(u){u=u&&typeof u==='object'?u:null;if(!u)return undefined;const n=v=>{v=Math.round(Number(v));return Number.isFinite(v)&&v>=0?Math.min(v,1e9):0;};return {calls:n(u.calls),inTok:n(u.inTok),outTok:n(u.outTok)};}
function cleanDeck(d){
  d=cleanDeck0(d);return d;}
function cleanDeck0(d){
  d=d&&typeof d==='object'?d:{};const usage=cleanUsage(d.usage),withU=o=>usage?{...o,usage}:o;
  const v2=d.format==='v2';
  if(v2)return withU({format:'v2',wins:REL.test(String(d.wins))?String(d.wins):'',plans:REL.test(String(d.plans))?String(d.plans):'',notes:String(d.notes||'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').slice(0,4000),
    slides:arr(d.slides,40).map(s=>cleanV2(s&&typeof s==='object'?s:{}))});
  const slides=(Array.isArray(d.slides)?d.slides:[]).slice(0,40).map(s=>({kind:s&&s.kind==='title'?'title':'team',teamId:SF_ID.test(String(s&&s.teamId||''))?String(s.teamId):'',title:cleanText(s&&s.title),subtitle:cleanText(s&&s.subtitle),
    winsTitle:cleanText(s&&s.winsTitle),plansTitle:cleanText(s&&s.plansTitle),riskTitle:cleanText(s&&s.riskTitle),wins:cleanHtml(s&&s.wins),plans:cleanHtml(s&&s.plans),deps:cleanHtml(s&&s.deps),risks:cleanHtml(s&&s.risks)}));
  return withU({format:'v1',wins:REL.test(String(d.wins))?String(d.wins):'',plans:REL.test(String(d.plans))?String(d.plans):'',slides});
}
const key=id=>{id=String(id||'');if(!DECK.test(id))throw Error('Unknown deck.');return 'xs-'+id;};
async function get(store,b){const d=await store.get('settings',key(b&&b.deckId));return d&&d.deck?{deck:d.deck,revision:d.revision,updatedAt:d.updatedAt||'',savedBy:d.savedBy||''}:{deck:null,revision:d?d.revision:null};}
async function save(store,b,user){
  const k=key(b&&b.deckId),deck=cleanDeck(b&&b.deck),old=await store.get('settings',k);
  const want=b&&b.revision!==undefined?b.revision:null;
  if((old?old.revision:null)!==want)throw Error('Someone else saved this deck since you opened it. Reload to see their version (copy your edits first).');
  const r=await store.put('settings',k,{id:k,deck,savedBy:clip(user,80)},old?old.revision:null);
  const now=await store.get('settings',k);
  return {saved:true,revision:(now&&now.revision)||(r&&r.revision)||null,updatedAt:(now&&now.updatedAt)||new Date().toISOString()};
}
module.exports={noMeta,clip,source,get,save,draftPut,noNames,cleanHtml,cleanDeck,relHas,workOf,DRAFT_TTL};
