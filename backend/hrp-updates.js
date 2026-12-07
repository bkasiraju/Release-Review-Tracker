'use strict';
/* V2MOM → HRP V2 tracker hand-off (r115).
 * One update per review month × HRP measure × team group, with its owner. Agents propose, people approve:
 * a generated update is a Draft until a person reviews (and may edit) it and presses Confirm. Only confirmed
 * updates are exported in the HRP ingest format. Nothing is written to GUS or to the HRP tracker from here.
 *
 * Settings records (shared app store, never the repo):
 *   v2mom-owners          {groups:[{id,label,teams:[team names],owner}]}  owner override per team group
 *   hrpu-<hash>           one reviewed update (month, measure code, team group)                        */
const crypto=require('crypto');
const {validMonth}=require('./comments');
const OWNERS='v2mom-owners';
const clip=(v,n)=>String(v==null?'':v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,' ').trim().slice(0,n);
const line=(v,n)=>clip(v,n).replace(/\s+/g,' ');
const CODE=/^\d+(?:\.\d+){1,4}$/;
const idOf=(month,key)=>'hrpu-'+crypto.createHash('sha256').update(month+'|'+key).digest('hex').slice(0,32);

function cleanGroups(groups){
  if(!Array.isArray(groups)||groups.length>50)throw Error('Use up to 50 team groups.');
  const seen=new Set();
  return groups.map((g,i)=>{
    const teams=[...new Set((Array.isArray(g&&g.teams)?g.teams:[]).map(t=>line(t,120)).filter(Boolean))].slice(0,30);
    if(!teams.length)throw Error('Each team group needs at least one team.');
    for(const t of teams){const k=t.toLowerCase();if(seen.has(k))throw Error('A team can be in only one group: '+t+'.');seen.add(k);}
    return {id:line(g.id,40)||'g'+(i+1),label:line(g.label,120)||teams.join(' + '),teams,owner:line(g.owner,120)};
  });
}
async function ownersGet(store){const r=await store.get('settings',OWNERS);return {groups:(r&&r.v2momOwners&&r.v2momOwners.groups)||[],revision:r?r.revision:null};}
async function ownersSave(store,b){
  const cur=await store.get('settings',OWNERS);
  if((cur?cur.revision:null)!==(b.revision==null?null:b.revision))throw Error('Owners changed in another window. Reload and try again.');
  const groups=cleanGroups(b.groups);
  const saved=await store.put('settings',OWNERS,{id:OWNERS,v2momOwners:{groups}},cur?cur.revision:null);
  return {groups,revision:saved.revision};
}
function cleanKey(k){const s=line(k,400);if(!s)throw Error('Missing update key.');return s;}
/** Saved review state for the given keys (one record per key). */
async function updatesGet(store,b){
  const month=validMonth(b.month);if(!Array.isArray(b.keys)||b.keys.length>300)throw Error('Ask for up to 300 updates.');
  const keys=[...new Set(b.keys.map(cleanKey))],ids=keys.map(k=>idOf(month,k));
  const rows=typeof store.getMany==='function'?await store.getMany('settings',ids):new Map(await Promise.all(ids.map(async id=>[id,await store.get('settings',id)])));
  const items={};keys.forEach((k,i)=>{const r=rows.get(ids[i]);if(r&&r.hrpUpdate)items[k]={...r.hrpUpdate,revision:r.revision};});
  return {month,items};
}
/** Save one update as reviewed. status 'confirmed' records who confirmed it and when; 'draft' reopens it. */
async function updateSave(store,b,by){
  const month=validMonth(b.month),key=cleanKey(b.key),x=b.item||{};
  const status=x.status==='confirmed'?'confirmed':'draft',text=clip(x.text,900).replace(/[ \t]+/g,' ');
  if(status==='confirmed'&&text.split(/\s+/).filter(Boolean).length<4)throw Error('Write the update before confirming it.');
  if(status==='confirmed'&&!line(by,80))throw Error('Could not confirm who you are in GUS. Reconnect and try again; the update was not confirmed.');
  const code=line(x.measureCode,20);if(code&&!CODE.test(code))throw Error('Invalid HRP measure code.');
  const teams=[...new Set((Array.isArray(x.teams)?x.teams:[]).map(t=>line(t,120)).filter(Boolean))].slice(0,30);
  const epicIds=[...new Set((Array.isArray(x.epicIds)?x.epicIds:[]).map(String).filter(id=>/^[a-zA-Z0-9]{15,18}$/.test(id)))].slice(0,300);
  const id=idOf(month,key),cur=await store.get('settings',id);
  if((cur?cur.revision:null)!==(b.revision==null?null:b.revision))throw Error('This update was changed by someone else. Reload it before saving.');
  const now=new Date().toISOString();
  const item={month,key,measureCode:code,measureId:line(x.measureId,18),measureTitle:line(x.measureTitle,300),measureLabel:line(x.measureLabel,300),
    teamGroup:line(x.teamGroup,200),teams,owner:line(x.owner,120),text,draft:clip(x.draft,900),epicIds,status,
    updatedAt:now,updatedBy:line(by,80),confirmedAt:status==='confirmed'?now:'',confirmedBy:status==='confirmed'?line(by,80):''};
  const saved=await store.put('settings',id,{id,hrpUpdate:item},cur?cur.revision:null);
  return {key,item:{...item,revision:saved.revision}};
}
module.exports={ownersGet,ownersSave,updatesGet,updateSave,__test:{cleanGroups,idOf}};
