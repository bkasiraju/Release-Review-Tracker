'use strict';
const {timebox}=require('./timebox');
/** Deleting in GUS is permanent: the caller must say why, and the reason is kept in the audit log. */
function requireWhy(b){const j=String(b&&b.justification||'').replace(/\s+/g,' ').trim();if(j.length<10)throw Error('Enter a justification (at least 10 characters) before deleting in GUS.');b.justification=j.slice(0,500);}
const {Gus,safeError,validId}=require('./gus');const {ContentStore}=require('./store');const {Service}=require('./service');const sprint=require('./sprint');const hub=require('./hub');const planner=require('./plan');
const pref=require('./pref');const post=require('./post');const audit=require('./audit');
// Anyone signed in to GUS may review and save plans and create records; GUS itself still enforces its own permissions.
async function canCommit(){return true;}
function connection(ctx){
  const roots=[['ctx',ctx],['request',ctx.request],['invocation',ctx.invocation],['runtime',ctx.runtime],['context',ctx.context],['applet',ctx.applet],['auth',ctx.auth],['user',ctx.user],['salesforce',ctx.salesforce],['request.context',ctx.request?.context]].filter(([,r])=>r&&typeof r==='object');
  // Prefer delegated clients across every known host root before the generic facade.
  // Request bodies and headers are deliberately never inspected for connections.
  const keys=['userConnection','viewerConnection','userSf','viewerSf','sfAsUser','sfUser','connectionAsUser','orgAsUser','salesforceUser','salesforceConnection','connection','conn','jsforce','sf'];
  for(const key of keys)for(const [path,root] of roots){const client=root[key];if(client&&typeof client.query==='function')return {sf:client,source:path==='ctx'?key:path+'.'+key};}
  if(typeof ctx.query==='function')return {sf:ctx,source:'ctx'};
  if(typeof ctx.salesforce?.query==='function')return {sf:ctx.salesforce,source:'salesforce'};
  return {sf:null,source:'none'};
}
// Background jobs: GUS Apps cuts any single request off at 25 s, so long GUS syncs run as a job. job-start answers at once with an id and the work
// carries on; the page polls job-status (each poll is instant) and is told when it finishes. Results are held in memory for 15 minutes.
const JOBS=new Map(),JOB_ACTIONS=new Set(['plan-commit','plan-refresh-epics','plan-gus-epics','plan-sync-epics','plan-sync-workstreams','plan-epic-workstreams','plan-epic-stories','plan-find-epics','plan-epic-leads','plan-refs','suggest-list']),JOB_TTL=15*60*1000;
function sweepJobs(){const now=Date.now();for(const [id,j] of JOBS)if(j.finishedAt&&now-j.finishedAt>JOB_TTL||now-j.startedAt>60*60*1000)JOBS.delete(id);while(JOBS.size>200)JOBS.delete(JOBS.keys().next().value);}
function jobStart(ctx,b){
  const inner=b.job;if(!inner||typeof inner!=='object'||Array.isArray(inner)||!JOB_ACTIONS.has(inner.action))throw Error('This action cannot run in the background.');
  sweepJobs();const id=require('crypto').randomBytes(12).toString('hex'),j={id,action:inner.action,state:'running',startedAt:Date.now()};JOBS.set(id,j);
  const req=ctx.request||ctx;
  Promise.resolve().then(()=>handleRequest({...ctx,request:{...req,body:inner}})).then(r=>{j.result=r;j.state=r&&r.ok===false?'failed':'done';},e=>{j.result={ok:false,error:safeError(e)};j.state='failed';}).finally(()=>{j.finishedAt=Date.now();});
  return {jobId:id,state:'running'};
}
function jobStatus(b){
  const j=JOBS.get(String(b.jobId||''));
  if(!j)return {state:'lost',error:'The background job is no longer available (the server restarted or the result expired). Check GUS, then run it again.'};
  const out={jobId:j.id,action:j.action,state:j.state,elapsedMs:(j.finishedAt||Date.now())-j.startedAt};
  if(j.finishedAt){out.result=j.result;}
  return out;
}
async function handleRequest(ctx){
  try{
    const req=ctx.request||ctx;let b=req.body||{};if(typeof b==='string')b=JSON.parse(b);
    if(!b||typeof b!=='object'||Array.isArray(b))throw Error('Invalid request.');
    if(b.action==='job-start')return {ok:true,payload:jobStart(ctx,b)};
    if(b.action==='job-status')return {ok:true,payload:jobStatus(b)};
    const {sf,source}=connection(ctx),gus=ctx.gus||new Gus(sf),store=ctx.store||new ContentStore(sf,{shared:true}),service=new Service(store,gus,{shared:store.shared===true,readOnly:ctx.demo===true,googleSheets:ctx.googleSheets||ctx.google?.sheets});
    const action=b.action;
    if(ctx.demo&&!['connection','state','work-items','preview','executive','executive-blurb','executive-plan','list-catalog','epic-brief','v2mom-owners-get','hrp-updates-get','hrp-measures'].includes(action))throw Error('Sample preview is read-only. Open the GUS Apps deployment to save changes.');
    try{await service.applyTeams();}catch{/* built-in teams still work */}
    let payload;
    switch(action){
      case 'connection':{
        if(!ctx.gus)await sf.query('SELECT Id FROM ADM_Epic__c LIMIT 1');
        let who={};if(typeof sf?.identity==='function'){try{who=await sf.identity();}catch{/* Identity permission is optional. */}}
        payload={connected:true,source,username:who.username||null,organizationId:who.organization_id||null,storage:store.shared?'Shared GUS ContentVersion':'GUS ContentVersion',sharedBackend:store.shared===true,demo:!!ctx.demo,testMode:!!ctx.testMode,conditionalWrites:typeof sf?.request==='function',methods:Object.keys(sf||{}).filter(k=>typeof sf[k]==='function'),version:'5.0.0-GA',canCommit:await canCommit(sf,ctx),userIdKnown:!!(sf&&sf.userId)};break;
      }
      case 'state':payload=await service.state();break;
      case 'list-catalog':payload={lists:(gus.definitions||require('./list-definitions')).map(d=>({name:d.developerName,label:d.label,url:'https://gus.lightning.force.com/lightning/o/ADM_Epic__c/list?filterName='+encodeURIComponent(d.developerName),verifiedAt:d.verifiedAt}))};break;
      case 'inspect-list':payload=await gus.resolveEpicInputs(b.links);break;
      case 'team-releases':payload={releases:await gus.teamPlannedReleases(b.teamId)};break;
      case 'use-planned-release':payload=await service.usePlannedRelease(b);break;
      case 'review-defaults':payload=await service.reviewDefaults();break;
      case 'set-review-default':payload=await service.setReviewDefault(b);break;
      case 'teams-config':payload=await service.teamsConfig();break;
      case 'save-team':payload=await service.saveTeam(b);break;
      case 'delete-team':payload=await service.deleteTeam(b);break;
      case 'team-leaders':payload=await service.teamLeaders(sf,b);break;
      case 'team-lookup':{const q=String(b.q||'').trim();if(q.length<2||!/^[A-Za-z0-9 .&():_\/-]+$/.test(q))throw Error('Type at least 2 letters of the GUS scrum team name.');payload={teams:((await sf.query(`SELECT Id, Name FROM ADM_Scrum_Team__c WHERE Active__c = true AND Name LIKE '%${q}%' ORDER BY Name LIMIT 20`)).records||[]).map(t=>({id:t.Id,name:t.Name}))};break;}
      case 'save-release':payload=await service.saveRelease(b);break;
      case 'delete-release':payload=await service.deleteRelease(b);break;
      case 'save-v2mom-mapping':payload=await service.saveMapping(b);break;
      case 'save-v2mom-reference':payload=await service.saveReference(b);break;
      case 'save-path-to-green':payload=await service.savePath(b);break;
      case 'epic-status-options':payload={options:await gus.epicStatusOptions()};break;
      case 'save-epic-status':payload=await service.saveEpicStatus(b);break;
      case 'save-review-status':payload=await service.saveReviewStatus(b);break;
      case 'save-settings':payload=await service.saveSettings(b);break;
      case 'fetch':payload=await service.fetch(b.releaseId,{cursor:b.cursor,count:b.count,fetchRevision:b.fetchRevision,automatic:b.automatic===true});break;
      case 'finish-fetch':payload=await service.finishFetch(b);break;
      case 'save-draft':payload=await service.saveDraft(b);break;
      case 'publish-month':payload=await service.publishMonth(b);break;
      case 'set-year':payload=await service.setYear(b);break;
      case 'monthly-summary':payload=await service.monthlySummary(b);break;
      case 'xs-source':payload=await require('./exec-slides').source({sf,store,planner},b);break;
      case 'xs-draft-put':{if(service.readOnly)throw Error('Sample preview is read-only.');const a=await audit.actor(sf).catch(()=>null);payload=await require('./exec-slides').draftPut(store,b,a&&a.name||'');break;}
      case 'xs-get':payload=await require('./exec-slides').get(store,b);break;
      case 'xs-save':{if(service.readOnly)throw Error('Sample preview is read-only.');const a=await audit.actor(sf).catch(()=>null);payload=await require('./exec-slides').save(store,b,a&&a.name||'');break;}
      case 'epic-brief':payload=await require('./epic-brief').brief({sf,store,service},b);break;
      case 'epic-summary-get':payload=await require('./epic-summary').get(service,b);break;
      case 'epic-summary-get-many':payload=await require('./epic-summary').getMany(service,b);break;
      case 'epic-summary-save':payload=await require('./epic-summary').save(service,b);break;
      case 'executive-cache-save':payload=await require('./summary-cache').save(service,b);break;
      case 'measure-summary-cache':payload=await require('./summary-cache').measure(service,b);break;
      case 'executive-plan':payload=await service.executivePlan(b);break;
      case 'executive-blurb':payload=await service.executiveBlurb(b);break;
      case 'executive':payload=await service.executive(b);break;
      case 'slack-nudge':case 'slack-nudge-plan':{const {nudgeIds,prepareNudge,nudgePlan}=require('./nudge'),ids=nudgeIds(b),saved={};for(let i=0;i<ids.length;i+=100){const chunk=ids.slice(i,i+100);if(typeof store.getMany==='function'){for(const [id,e] of await store.getMany('epic',chunk))if(e)saved[id]=e;}else for(const id of chunk){const e=await store.get('epic',id);if(e)saved[id]=e;}}payload=action==='slack-nudge-plan'?await nudgePlan(gus,b,saved):await prepareNudge(gus,ctx.slack,b,saved);break;}
      case 'sprint-teams':payload=await sprint.getTeams(sf);break;
      case 'sprint-initial':payload=await sprint.getInitial(sf,b.teamId,b.tagId);break;
      case 'sprint-sprints':payload=await sprint.getSprints(sf,b.teamId);break;
      case 'sprint-data':payload=await sprint.loadSprintData(sf,b.teamId,b.sprintId,b.tagId);break;
      case 'sprint-next':payload=await sprint.getNextSprint(sf,b.teamId,b.sprintId);break;
      case 'sprint-move-next':payload=await sprint.moveToNextSprint(sf,b.teamId,b.sprintId,b.ids);break;
      case 'sprint-history':payload=await sprint.getHistory(sf,b.teamId);break;
      case 'hub-people':payload=await hub.getPeople(sf,ctx.slack,String(b.group||''),store);break;
      case 'hub-roster-save':{if(service.readOnly)throw Error('Sample preview is read-only.');const a=await audit.actor(sf).catch(()=>null);payload=await hub.rosterSave(store,b,a&&a.name!=='Unknown user'?a.name:'');break;}
      case 'hub-tests':payload=await hub.getTests(sf,b.teamId,b.tagId);break;
      case 'post-users':payload=await post.searchUsers(sf,b.q);break;
      case 'post-slack':payload=await post.slackTarget(sf,ctx.slack,b.userId);{const sc=require('./slack-channels'),L=await sc.list(sf,store);payload.channels=L.teams.filter(t=>t.channel).map(t=>({teamId:t.teamId,team:t.name,name:t.channel.name||t.channel.id}));payload.canSend=!!payload.slackUserId&&payload.channels.length>0&&!!ctx.slack&&(typeof ctx.slack.postMessage==='function'||typeof ctx.slack.apiCall==='function');}break;
      case 'slack-channels':payload=await require('./slack-channels').list(sf,store);break;
      case 'slack-channels-save':payload=await require('./slack-channels').save(sf,store,ctx.slack,b);break;
      case 'deck-slack-send':payload=await post.sendDeckSlack(sf,ctx.slack,store,b);break;
      case 'post-slack-send':payload=await post.sendSlack(sf,ctx.slack,store,b);break;
      case 'runtime-capabilities':{ // names only (no values or data): which calls the host exposes, to find a way to post real Chatter mentions
        const names=o=>{const out=new Set();for(let x=o,i=0;x&&x!==Object.prototype&&i<4;x=Object.getPrototypeOf(x),i++)for(const k of Object.getOwnPropertyNames(x))try{if(k!=='constructor'&&typeof o[k]==='function')out.add(k);}catch{/* getter */}return [...out].sort();};
        const keys=o=>o&&typeof o==='object'?Object.keys(o).sort():[];
        payload={source,sf:names(sf),ctxFunctions:names(ctx),ctxKeys:keys(ctx),salesforceKeys:keys(ctx.salesforce),requestKeys:keys(ctx.request),sfKeys:keys(sf),hasConnectRest:typeof sf?.request==='function',chatterType:typeof sf?.chatter,chatter:sf&&sf.chatter?names(sf.chatter):[],chatterKeys:keys(sf&&sf.chatter),chatterSigs:Object.fromEntries(['post','comment','getFeed','getComments'].map(k=>{try{const f=sf.chatter[k];return [k,typeof f==='function'?{len:f.length,src:String(f).slice(0,900)}:typeof f];}catch(e){return [k,'err'];}})),slack:ctx.slack?names(ctx.slack):[]};break;}
      case 'epic-chat-read':payload=await require('./epic-chat').read(sf,b);break;
      case 'epic-chat-post':payload=await require('./epic-chat').post(sf,b);break;
      case 'epic-chat-counts':payload=await require('./epic-chat').counts(sf,b);break;
      case 'epic-chat-users':payload=await require('./epic-chat').users(sf,b);break;
      case 'post-chatter':payload=await post.postChatter(sf,b);break;
      case 'hub-teams':payload=await hub.getTeams(sf);break;
      case 'suggest-list':payload=await require('./suggest').list({sf,store,planner},b);break;
      case 'suggest-import':case 'suggest-dismiss':case 'suggest-resolve':case 'suggest-approve-draft':{if(service.readOnly)throw Error('Sample preview is read-only.');const sg=require('./suggest'),a=await audit.actor(sf).catch(()=>null),by=a&&a.name!=='Unknown user'?a.name:'';
        payload=action==='suggest-import'?await sg.importProposals({store,planner},b,by):action==='suggest-dismiss'?await sg.dismiss(store,b,by):action==='suggest-resolve'?await sg.resolve(store,b,by):await sg.approveDraft({store,planner,service},b,by);break;}
      case 'sal-list':payload=await require('./actions').list(store,b.teamId);break;
      case 'sal-save':payload=await require('./actions').save(store,sf,b.teamId,b);break;
      case 'sal-resolve':payload=await require('./actions').resolve(store,b.teamId,b);break;
      case 'sal-edit':payload=await require('./actions').update(store,sf,b.teamId,b);break;
      case 'sal-eta':payload=await require('./actions').setEta(store,b.teamId,b);break;
      case 'sal-delete':payload=await require('./actions').remove(store,b.teamId,b);break;
      case 'hub-tags':payload=await hub.getTags(sf,b.teamId);break;
      case 'hub-members':payload=await hub.getMembers(sf,b.teamId,b.tagId);break;
      case 'hub-home':payload=await hub.getHome(sf,b.teamId,b.tagId);break;
      case 'hub-bugs':payload=await hub.getBugs(sf,b.teamId,b);break;
      case 'hub-bug-trend':payload=await hub.getBugTrend(sf,b.teamId,b.tagId);break;
      case 'hub-bug-trend-items':payload=await hub.getBugTrendItems(sf,b.teamId,b);break;
      case 'hub-sla':payload=await hub.getSla(sf,b.teamId,b.tagId);break;
      case 'hub-pd-alerts':payload=await require('./pagerduty').getAlerts(sf,ctx.slack,b.teamId,b.fresh===true);break;
      case 'hub-pd-thread':payload=await require('./pagerduty').getThread(sf,ctx.slack,b.teamId,b.ts);break;
      case 'hub-pd-summary':payload=await require('./pagerduty').summarize(sf,ctx.slack,b.teamId,b.ts,b.fresh===true);break;
      case 'hub-champion':payload=await hub.getChampion(store,b.teamId);break;
      case 'hub-champion-save':payload=await hub.saveChampion(store,b.teamId,b.champion,b.revision);break;
      case 'audit-log':payload=await audit.read(store,b);break;
      case 'pref-get':payload=await pref.getPref(sf,store);break;
      case 'pref-set':payload='tagTeam' in b?await pref.setPref(sf,store,null,undefined,{team:b.tagTeam,value:b.tag||''}):'planView' in b?await pref.setPref(sf,store,null,b.planView||null):await pref.setPref(sf,store,b.defaultTeam||null);break;
      case 'plan-get':payload=await planner.getPlan(store,b.teamId,async()=>{const e=require('./teams.config').entryFor(await planner.teamName(sf,b.teamId));return !!(e&&e.noSharedProjects);});break;
      case 'plan-edit':{const a=await audit.actor(sf).catch(()=>null);payload=await planner.editPlan(store,b.teamId,b.edit,a&&a.name!=='Unknown user'?a:null);break;}
      case 'plan-edits':payload=await planner.planEdits(store,b.teamId,b.after,typeof b.cid==='string'?b.cid.slice(0,40):'');break;
      case 'plan-compact':{payload=await planner.compactPlan(store,b.teamId);if(payload.folded&&payload.people)await timebox(audit.recordFold(store,b.teamId,payload.people,payload.auditChanges),8000);delete payload.people;break;}
      case 'plan-save':{for(const o of [b.plan,b.patch&&b.patch.rest,b.patch&&b.patch.restPart,b.change&&b.change.rest])if(o&&typeof o==='object'){delete o.editCur;delete o._undelete;}const by=await audit.actor(sf).then(a=>a&&a.name!=='Unknown user'?a.name:'',()=>'');payload=b.change?await planner.savePlanChange(store,b.teamId,b.change,b.undelete,by):await planner.savePlan(store,b.teamId,b.patch?await planner.applyPatch(store,b.teamId,b.patch):b.plan,b.revision,b.undelete,by);break;}
      case 'plan-refs':payload=await planner.getRefs(sf,b.teamId);break;
      case 'plan-commit':payload=await planner.commitPlan(sf,store,b.teamId,b.confirm===true,b.includeBtl===true,b.confirm===true?b.acknowledged===true:undefined,Array.isArray(b.only)?b.only.slice(0,50):undefined,b.defer===true);break;
      case 'plan-v2mom-parse':{const v2=require('./v2mom-import'),sheets=b.sheets&&typeof b.sheets==='object'?b.sheets:await v2.readSheetUrl(b.url,b.tabs,ctx.googleSheets||ctx.google?.sheets);const parsed=v2.parseSheets(sheets,{owners:b.owners});const prog=await planner.resolveProgram(sf,b.teamId,'').catch(()=>null);payload={...parsed,teamProgram:prog};break;}
      case 'plan-v2mom-import':payload=await planner.importV2mom(sf,store,b.teamId,b);break;
      case 'plan-program-projects':payload=await planner.programProjects(sf,b.teamId,b.programName);break;
      case 'plan-create-project':payload=await planner.createProject(sf,b.teamId,b.project);break;
      case 'plan-gsrun-get':case 'plan-gsrun-set':{ // shared "Save to GUS" run state for the team, so every open dashboard shows the same progress
        const tid=String(b.teamId||'');if(!/^[a-zA-Z0-9]{15,18}$/.test(tid))throw Error('Team required.');
        const cur=await store.get('settings','gsrun-'+tid),run=(cur&&cur.run)||null,live=r=>r&&r.state==='running'&&Date.now()-(r.beat||0)<150000;
        if(b.action==='plan-gsrun-get'){if(cur&&!cur.snapshot&&store.putSnapshot){try{await store.putSnapshot('settings','gsrun-'+tid,{run,snapshot:true},cur.revision);}catch(_){/* another browser converted it first */}}payload={run};break;} // one-time move of an r84 run record (journal of every heartbeat) to a trimmed snapshot
        const x=b.run||{};let by=String(x.by||'');if(typeof sf?.identity==='function'){try{by=(await sf.identity()).username||by;}catch{}}
        const n=v=>Math.max(0,Math.min(100000,Number(v)||0));
        if(x.start&&live(run)&&run.id!==x.id){payload={busy:true,run};break;}
        const nr={id:String(x.id||'').slice(0,40),by:by.slice(0,80),state:['running','done','error'].includes(x.state)?x.state:'running',total:n(x.total),done:n(x.done),failed:n(x.failed),startedAt:n(x.startedAt),beat:Date.now(),finishedAt:x.state==='running'?0:Date.now(),note:String(x.note||'').slice(0,200)};
        if(run&&run.id===nr.id&&!x.start&&run.state!=='running'){payload={run};break;}
        // Only the run that holds the record may update it: a stale browser (laptop woke up, another tab) whose run was replaced is told it lost the lock and stops.
        if(!x.start&&(!run||run.id!==nr.id)){payload={lost:true,run};break;}
        await (store.putSnapshot||store.put).call(store,'settings','gsrun-'+tid,{run:nr,snapshot:true},cur?cur.revision:null);
        if(x.start){const chk=await store.get('settings','gsrun-'+tid);if(!chk||!chk.run||chk.run.id!==nr.id){payload={busy:true,run:chk&&chk.run};break;}}
        payload={run:nr};break;}
      case 'plan-sync-epics':payload=await planner.syncEpics(sf,b.teamId,b.epics);break;
      case 'v2mom-measures':payload=await require('./v2mom-measures').getMeasures(ctx.googleSheets||ctx.google?.sheets,!!b.refresh);break;
      case 'hrp-measures':payload=await require('./hrp').getMeasures(sf,!!b.refresh);break;
      case 'v2mom-owners-get':payload=await require('./hrp-updates').ownersGet(store);break;
      case 'v2mom-owners-save':{if(service.readOnly)throw Error('Sample preview is read-only.');payload=await require('./hrp-updates').ownersSave(store,b);break;}
      case 'hrp-updates-get':payload=await require('./hrp-updates').updatesGet(store,b);break;
      case 'hrp-update-save':{if(service.readOnly)throw Error('Sample preview is read-only.');const a=await audit.actor(sf||(ctx.testMode===true&&ctx.testIdentity)||null).catch(()=>null);payload=await require('./hrp-updates').updateSave(store,b,a&&a.name!=='Unknown user'?a.name:'');break;}
      case 'plan-smart-goal-gen':payload=await planner.generateSmartGoal(sf,b.teamId,b.epic);break;
      case 'plan-smart-goal-save':payload=await planner.saveSmartGoal(sf,b.teamId,b.gusId,b.goal);break;
      case 'plan-refresh-epics':payload=await planner.refreshEpics(sf,b.teamId,b.ids,b.projectIds);break;
      case 'plan-gus-epics':payload=await planner.listEpics(sf,b.teamId,b.after,store,b.limit);break;
      case 'plan-find-epics':payload=await planner.findEpics(sf,b.teamId,b.query);break;
      case 'plan-sync-workstreams':payload=await planner.syncWorkstreams(sf,b.teamId,b.items);break;
      case 'plan-create-workstream':payload=await planner.createWorkstream(sf,b.teamId,b.workstream);break;
      case 'plan-epic-desc':payload=await planner.epicDescriptionHtml(sf,b.teamId,b.id);break;
      case 'plan-adopt-epic':payload=await planner.adoptEpic(sf,b.teamId,b.epic,store);break;
      case 'plan-create-epic':payload=await planner.createEpic(sf,b.teamId,b.epic);break;
      case 'plan-epic-stories':payload=await planner.epicStories(sf,b.teamId,b.epicId);break;
      case 'plan-epic-workstreams':payload=await planner.epicWorkstreams(sf,b.teamId,b.ids);break;
      case 'plan-child-parents':payload=await planner.childParents(sf,b.teamId,b.ids);break;
      case 'plan-epic-leads':payload=await planner.epicLeads(sf,b.teamId,b.ids);break;
      case 'plan-delete-epic':requireWhy(b);payload=await planner.deleteEpic(sf,b.teamId,b.epic,store);break;
      case 'plan-backlog':payload=await planner.listBacklog(sf,b.teamId);break;
      case 'plan-backlog-resolve':payload=await planner.resolveItems(sf,b.teamId,b);break;
      case 'plan-backlog-report':payload=await planner.reportItems(sf,b.teamId,b.report);break;
      case 'plan-backlog-assign':payload=await planner.assignBacklog(sf,b.teamId,b.assign);break;
      case 'plan-move-workstream':payload=await planner.moveWorkstream(sf,b.teamId,b.workstream);break;
      case 'plan-delete-workstream':requireWhy(b);payload=await planner.deleteWorkstream(sf,b.teamId,b.workstream);break;
      case 'plan-move-project':payload=await planner.moveProject(sf,b.teamId,b.project);break;
      case 'plan-delete-project':requireWhy(b);payload=await planner.deleteProject(sf,b.teamId,b.project,store);break;
      case 'hub-tds':payload=await hub.getTds(sf,b.teamId,b.tagId);break;
      case 'hub-picklists':payload=await hub.getPicklists(sf);break;
      case 'hub-rotation':payload=await hub.getRotation(store,b.teamId);break;
      case 'hub-rotation-save':payload=await hub.saveRotation(store,b.teamId,b.rota,b.revision);break;
      case 'gus-update':payload=await hub.updateGus(sf,b.updates);break;
      case 'work-items':payload=await gus.workItems(validId(b.epicId));break;
      case 'preview':payload=await service.preview(b.releaseId,validId(b.epicId));break;
      case 'sync':if(!Array.isArray(b.approved)||!b.approved.length||b.approved.length>1)throw Error('Review the preview before syncing.');payload=await service.sync(b.releaseId,b.approved);break;
      default:throw Error('Unknown dashboard action.');
    }
    // Who changed what: one audit event per successful change, bounded so it can never hold up the response.
    // The host may stop work once the response is sent, so the event is written before replying (capped at 20s); a failure is reported to the page, never thrown.
    let auditNote;
    if(audit.audited(action)){const done=await timebox(audit.record(store,sf,ctx,action,b,payload,service),20000,'timeout');
      if(done===false)auditNote={ok:false,error:audit.failure()||'The event could not be written.'};else if(done==='timeout')auditNote={ok:false,error:'Writing the event took too long.'};}
    if(payload&&payload.auditChanges)delete payload.auditChanges;
    return auditNote?{ok:true,payload,audit:auditNote}:{ok:true,payload};
  }catch(e){return {ok:false,error:safeError(e)};}
}
module.exports={handleRequest,executionContext:'USER',handlerExecutionContext:'USER'};
