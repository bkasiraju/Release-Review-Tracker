'use strict';
const {createHash}=require('crypto');
const VERSION='executive-delta-v1',HOUR=3600000;
// RESULT changes only when the summary prompt changes: cached epic/measure text is regenerated, GUS snapshots and work caches stay warm.
const RESULT='crisp-1';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,40);
const key=(kind,value)=>'sum-'+kind+'-'+hash(value);
const fresh=time=>{const age=Date.now()-Date.parse(time);return Number.isFinite(age)&&age>=0&&age<HOUR;};
// Exclude fetch times, storage revisions and table preferences: these are not delivery evidence.
function signature(e){return hash(e?{name:e.name,health:e.health,comments:e.comments,project:e.project,team:e.team,pathToGreen:e.pathToGreen,extra:e.extra,year:e.year,yearMapping:e.yearMapping,completion:e.completion,actual:e.actual,closed:e.closed}:null);}
async function many(store,type,ids){const all=new Map();for(let i=0;i<ids.length;i+=100){const part=ids.slice(i,i+100),rows=typeof store.getMany==='function'?await store.getMany(type,part):new Map(await Promise.all(part.map(async id=>[id,await store.get(type,id)])));for(const [id,row] of rows)all.set(id,row);}return all;}
async function put(store,id,value,old){if(store.readOnly)return null;try{return await store.put('settings',id,{id,...value},old?.revision??null);}catch{return null;}}
// A dashboard-fetched epic may predate or omit the goal fields; reusing it would falsely report a missing Description/Success Criteria.
const hasPolicyFields=e=>!!e&&['Description__c','Success_Criteria__c'].every(f=>Object.prototype.hasOwnProperty.call(e.extra||{},f));
async function snapshots(service,ids,releases,month){
 if(service.readOnly)return service.gus.epics(ids,require('./review-policy').FIELDS);
 const saved=await many(service.store,'epic',ids),keys=ids.map(id=>key('snapshot',[id,month])),cached=await many(service.store,'settings',keys),rows=new Map(),stale=[],missing=[];
 for(const id of ids){const old=saved.get(id),entry=cached.get(key('snapshot',[id,month])),s=entry?.summarySnapshot;
  if(s?.version===VERSION&&fresh(s.checkedAt)&&s.localSignature===signature(old)&&s.epic.fetchedAt===old?.fetchedAt&&hasPolicyFields(s.epic))rows.set(id,s.epic);
  else if(old&&fresh(old.fetchedAt)&&hasPolicyFields(old))rows.set(id,old);
  else stale.push(id);
 }
 for(let i=0;i<stale.length;i+=50){const batch=stale.slice(i,i+50),out=await service.gus.epics(batch,require('./review-policy').FIELDS);const seen=new Set(out.epics.map(e=>e.id));for(const id of batch)if(!seen.has(id))missing.push(id);for(const e of out.epics){const old=saved.get(e.id),r=releases.find(r=>r.epicIds.includes(e.id));rows.set(e.id,{...old,...e,year:old?.year??r.year,yearMapping:old?.yearMapping||{}});}}
 for(let i=0;i<stale.length;i+=4)await Promise.all(stale.slice(i,i+4).map(async id=>{const cacheId=key('snapshot',[id,month]),entry=cached.get(cacheId),old=saved.get(id),epic=rows.get(id);if(!epic)return;await put(service.store,cacheId,{summarySnapshot:{version:VERSION,checkedAt:new Date(Date.now()).toISOString(),localSignature:signature(old),epic}},entry);}));
 return {epics:ids.filter(id=>rows.has(id)).map(id=>rows.get(id)),missing};
}
async function work(service,id,month,epicFetchedAt){if(service.readOnly)return service.gus.workItems(id,{details:true,month});const cacheId=key('work',[id,month]),entry=await service.store.get('settings',cacheId);if(entry?.summaryWork?.version===VERSION&&fresh(entry.summaryWork.checkedAt)&&entry.summaryWork.epicFetchedAt===epicFetchedAt)return entry.summaryWork.value;const value=await service.gus.workItems(id,{details:true,month});if(value.truncated||value.historyTruncated)throw Error('Delivery evidence is incomplete. No partial executive update was generated.');await put(service.store,cacheId,{summaryWork:{version:VERSION,checkedAt:new Date(Date.now()).toISOString(),epicFetchedAt,value}},entry);return value;}
function resultId(id,month){return key('epic',[id,month]);}
function cleanResult(payload,result){const {ai,aiUsage,cacheTicket,cacheHit,aiNotice,aiRejectedDraft,...base}=payload;return {...base,blurb:result.blurb,draftReady:true,mode:result.mode||'sdk',generatedAt:new Date(Date.now()).toISOString()};}
async function prepare(service,data,sources,payload){if(service.readOnly||sources.length!==1)return payload;const id=resultId(sources[0].epicId,data.month),entry=await service.store.get('settings',id),fingerprint=hash([VERSION,RESULT,data.month,sources]);
 if(entry?.summaryAnalysis?.version===VERSION&&entry.summaryAnalysis.fingerprint===fingerprint&&entry.summaryAnalysis.result)return {...entry.summaryAnalysis.result,cacheHit:true,cacheFingerprint:fingerprint,aiAttempted:false};
 const locals=await many(service.store,'epic',[sources[0].epicId]),analysis={version:VERSION,kind:'epic',month:data.month,epicIds:[sources[0].epicId],fingerprint,sources,payload,localSignatures:{[sources[0].epicId]:signature(locals.get(sources[0].epicId))}};
 const stored=await put(service.store,id,{summaryAnalysis:analysis},entry);return {...payload,cacheFingerprint:fingerprint,...(stored?{cacheTicket:{id,fingerprint}}:{cacheNotice:'Shared summary cache is temporarily unavailable; this result is retained for this page session.'})};
}
async function scope(service,data){const month=require('./comments').validMonth(data.month);if(!Array.isArray(data.releaseIds)||!data.releaseIds.length||data.releaseIds.length>100)throw Error('Select releases for the summary cache.');const releases=await Promise.all(data.releaseIds.map(id=>service.release(id)));return {month,releases,ids:new Set(releases.flatMap(r=>r.epicIds))};}
async function ensureCurrent(service,analysis){const locals=await many(service.store,'epic',analysis.epicIds);if(analysis.epicIds.some(id=>analysis.localSignatures[id]!==signature(locals.get(id))))throw Error('Epic evidence changed during generation; the old result was not cached. Generate again using the latest evidence.');}
async function save(service,data){const {month,ids}=await scope(service,data),ticket=data.ticket;if(!ticket||!/^sum-(epic|measure)-[a-f0-9]{40}$/.test(ticket.id||''))throw Error('Invalid summary cache ticket.');const entry=await service.store.get('settings',ticket.id),a=entry?.summaryAnalysis;if(a?.version!==VERSION||a.month!==month||a.fingerprint!==ticket.fingerprint||a.epicIds.some(id=>!ids.has(id)))throw Error('Summary evidence changed; cache save was skipped.');await ensureCurrent(service,a);
 if(a.dependencies)for(const dep of a.dependencies){const current=await service.store.get('settings',resultId(dep.id,month));if(current?.summaryAnalysis?.fingerprint!==dep.fingerprint||current?.summaryAnalysis?.result?.blurb!==dep.blurb)throw Error('An epic summary changed during consolidation; cache save was skipped.');}
 const text=String(data.blurb||'');const sources=a.sources.map(s=>({...s,comments:[s.comments,s.requestedMonth,...(s.reportedMonths||[])].join(' ')})),issue=require('./executive').executiveIssue(text,sources,a.payload.grounding||a.payload.ai?.grounding);if(issue)throw Error('Summary cache validation: '+issue);const result=cleanResult(a.payload,{blurb:text,mode:data.mode==='assisted'?'assisted':'sdk'}),updated=await put(service.store,ticket.id,{summaryAnalysis:{...a,result}},entry);if(!updated)throw Error('Shared summary cache save failed; this page retains the generated result.');return {...result,cacheFingerprint:a.fingerprint};
}
async function measure(service,data){const {month,ids}=await scope(service,data);if(!Array.isArray(data.epicIds)||!data.epicIds.length||data.epicIds.length>500||data.epicIds.some(id=>!ids.has(id)))throw Error('Select current epics for this measure.');const epicIds=[...new Set(data.epicIds)].sort(),entries=await many(service.store,'settings',epicIds.map(id=>resultId(id,month))),analyses=epicIds.map(id=>entries.get(resultId(id,month))?.summaryAnalysis);
 // A team group (one owner, several teams) consolidates into one update per measure.
 const teams=Array.isArray(data.teams)&&data.teams.length?[...new Set(data.teams.map(String))].sort():[data.team];if(teams.length>30)throw Error('Use up to 30 teams per group.');
 if(analyses.some(a=>a?.version!==VERSION||!a.result||a.result.measure!==data.measure||!teams.includes(a.result.team)))return {cacheUnavailable:true};
 const dependencies=analyses.map((a,i)=>({id:epicIds[i],fingerprint:a.fingerprint,blurb:a.result.blurb})),fingerprint=hash([VERSION,RESULT,month,data.measure,teams,dependencies]),id=key('measure',[month,data.measure,teams,epicIds]),entry=await service.store.get('settings',id);for(const a of analyses)await ensureCurrent(service,a);
 if(entry?.summaryAnalysis?.version===VERSION&&entry.summaryAnalysis.fingerprint===fingerprint&&entry.summaryAnalysis.result)return {cachedResult:{...entry.summaryAnalysis.result,cacheHit:true,aiAttempted:false}};
 const sources=analyses.flatMap(a=>a.sources),grounding={month,contextLabels:teams,updates:sources.flatMap(s=>s.updates||[]),undated:sources.map(s=>s.undated).filter(Boolean),work:sources.flatMap(s=>s.work||[])},payload={measure:data.measure,team:data.team||teams.join(' + '),grounding},localSignatures=Object.assign({},...analyses.map(a=>a.localSignatures)),analysis={version:VERSION,kind:'measure',month,epicIds,dependencies,fingerprint,sources,payload,localSignatures};const stored=await put(service.store,id,{summaryAnalysis:analysis},entry);return stored?{cacheTicket:{id,fingerprint}}:{cacheUnavailable:true};
}
module.exports={RESULT,VERSION,HOUR,hash,signature,fresh,snapshots,work,prepare,save,measure};
