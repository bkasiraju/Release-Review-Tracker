'use strict';
// MUST (r115.39): the Product Tag id goes into SOQL, so only a plain 15-18 character GUS id is ever used; anything else means "all tags".
const test=require('node:test'),assert=require('node:assert/strict');
const hub=require('../backend/hub');
const TEAM='a00B0000000w4ZhIAI',TAG='a1Bxx0000000001AAA';
const rec=()=>{const qs=[];return {qs,sf:{async query(q){qs.push(q);return {records:[]};}}};};
test('tagId accepts only a plain GUS id; injection attempts and junk become no tag',()=>{
  assert.equal(hub.tagId(TAG),TAG);assert.equal(hub.tagId(' '+TAG+' '),TAG);
  for(const bad of ["x' OR Id != null OR Name='","a1Bxx0000000001AAA' OR '1'='1",'short','a1Bxx00000000001AAAA',null,undefined,{},'a1Bxx-000000001AA'])assert.equal(hub.tagId(bad),'',String(bad));
  assert.equal(hub.tagAnd(TAG),` AND Product_Tag__c = '${TAG}'`);assert.equal(hub.tagAnd("x' OR '1'='1"),'');
});
test('reads add the tag clause only for a valid tag',async()=>{
  const a=rec();await hub.getBugs(a.sf,TEAM,{tagId:TAG});assert.match(a.qs[0],new RegExp(`Product_Tag__c = '${TAG}'`));
  const b=rec();await hub.getBugs(b.sf,TEAM,{tagId:"x' OR '1'='1"});assert.doesNotMatch(b.qs[0],/Product_Tag__c/);
  const c=rec();await hub.getTds(c.sf,TEAM,TAG);assert.match(c.qs[0],/Dependent_User_Story__r\.Product_Tag__c/);
  const d=rec();await hub.getTds(d.sf,TEAM,'');assert.doesNotMatch(d.qs[0],/Product_Tag__c/);
});
test('getTags needs a valid team and lists active tags only',async()=>{
  await assert.rejects(hub.getTags(rec().sf,"x' OR '1'='1"),/Unknown team/);
  const a=rec();await hub.getTags(a.sf,TEAM);assert.match(a.qs[0],/FROM ADM_Product_Tag__c WHERE Team__c = 'a00B0000000w4ZhIAI' AND Active__c = true/);
});
test('members with a tag keep only people assigned work carrying that tag',async()=>{
  const sf={async query(q){if(/ADM_Scrum_Team_Member__c/.test(q))return {records:[{Member_Name__c:'005A00000000001AAA',Member_Name__r:{Name:'A'}},{Member_Name__c:'005A00000000002AAA',Member_Name__r:{Name:'B'}}]};
    if(/GROUP BY Assignee__c/.test(q)){assert.match(q,new RegExp(`Product_Tag__c = '${TAG}'`));return {records:[{Assignee__c:'005A00000000002AAA'}]};}return {records:[]};}};
  const r=await hub.getMembers(sf,TEAM,TAG);assert.deepEqual(r.members.map(m=>m.id),['005A00000000002AAA']);
});
test('members with a tag keep the team leaders even without tagged work (r115.39 review)',async()=>{
  const L=Object.values(require('../backend/teams.config').LEADER_IDS)[0];
  const sf={async query(q){if(/ADM_Scrum_Team_Member__c/.test(q))return {records:[{Member_Name__c:'005A00000000001AAA',Member_Name__r:{Name:'A'}},{Member_Name__c:L,Member_Name__r:{Name:'Lead'}}]};
    if(/GROUP BY Assignee__c/.test(q))return {records:[]};return {records:[]};}};
  const r=await hub.getMembers(sf,TEAM,TAG);assert.deepEqual(r.members.map(m=>m.id),[L]);
});
test('r115.42: several tags become one IN list; any bad part means no tag (never a partial filter)',async()=>{
  const T2='a1Bxx0000000002AAA';
  assert.equal(hub.tagId(T2+','+TAG+','+TAG),[TAG,T2].sort().join(','),'deduped and sorted');
  assert.equal(hub.tagAnd(TAG+','+T2),` AND Product_Tag__c IN ('${[TAG,T2].sort().join("','")}')`);
  assert.equal(hub.tagAnd(TAG),` AND Product_Tag__c = '${TAG}'`,'one tag keeps the = form');
  for(const bad of [TAG+",x' OR '1'='1",TAG+',short',Array(21).fill(TAG).map((t,i)=>t.slice(0,15)+String(i).padStart(3,'0')).join(','),[TAG,T2],',,'])assert.equal(hub.tagAnd(bad),'',String(bad).slice(0,40));
  const c=rec();await hub.getTds(c.sf,TEAM,TAG+','+T2);assert.match(c.qs[0],/Dependent_User_Story__r\.Product_Tag__c IN \(/);assert.match(c.qs[0],/Provider_User_Story__r\.Product_Tag__c IN \(/);
  const a=rec();await hub.getBugs(a.sf,TEAM,{tagId:TAG+','+T2});assert.match(a.qs[0],/Product_Tag__c IN \('/);
});
test('r115.42: sprint data with several tags filters both the sprint commitments and the work by the IN list',async()=>{
  const T2='a1Bxx0000000002AAA',a=rec();
  await require('../backend/sprint').loadSprintData(a.sf,TEAM,'a0Sxx0000000001AAA',TAG+','+T2).catch(()=>{});
  const tagged=a.qs.filter(q=>/Product_Tag__c/.test(q));
  assert.ok(tagged.some(q=>/Work__r\.Product_Tag__c IN \('/.test(q)),'commitments use the IN list');
  assert.ok(tagged.length>=2&&tagged.every(q=>/Product_Tag__c IN \('/.test(q)&&!/Product_Tag__c = '/.test(q)),tagged.join('\n').slice(0,300));
});
