const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const shared=fs.readFileSync('supabase/functions/_shared/school-years.ts','utf8').replace(/^export /gm,'');
const source=stripTypeScriptTypes(shared+'\n'+fs.readFileSync('supabase/functions/mozaik-sync/index.ts','utf8').replace(/^import .*;\r?\n/gm,''));
function load(){const context={TextEncoder,crypto,btoa,Date,console,Deno:{serve(){}},Response};vm.createContext(context);vm.runInContext(source+';globalThis.api={checkpoint,complete,competenceForSync,reconcileStale,cancelUnwritten,mozaikScope,resume,prepare,validateDestinationSwitch};',context);return context.api;}
test('pre-write cancellation authenticates the teacher and uses the dedicated guarded RPC',async()=>{const calls=[];const c={rpc:async(name,args)=>{calls.push({name,args});return{data:{mode:'cancelled',jobId:'j'}}},from(table){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='school_teacher_sessions'?{teacher_email:'t',expires_at:'2099-01-01'}:{email:'t',active:true}})}}};const result=await load().cancelUnwritten(c,{teacherToken:'teacher',jobId:'j'});assert.equal(calls[0]?.name,'cardinal_cancel_unwritten_mozaik_job');assert.equal(calls[0]?.args.p_teacher,'t');assert.equal(result.mode,'cancelled')});
function db(){const calls=[];return{calls,rpc:async(name,args)=>{calls.push({name,args});return{data:{success:true,syncedCount:1},error:null}},from(){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'j',status:'claimed',claim_hash:require('node:crypto').createHash('sha256').update('secret').digest('hex')}}),update(){calls.push({legacy:true});return this},upsert(){calls.push({legacy:true});return this}}}};}
test('success cannot finalize without re-read verification',async()=>{const c=db();await assert.rejects(()=>load().complete(c,{jobId:'j',claimToken:'secret',success:true,activityId:'a',syncedCount:1}),/vérifi|verification/i);assert.equal(c.calls.length,0)});
test('complete delegates claim/revision/activity/count checks to atomic database finalization',async()=>{const c=db();await load().complete(c,{jobId:'j',claimToken:'secret',success:true,activityId:'a',syncedCount:1,verified:true,verifiedCount:1});assert.equal(c.calls[0]?.name,'cardinal_finish_mozaik_job');assert.equal(c.calls.some(x=>x.legacy),false)});



test('explicit resume reloads the immutable journal only for its teacher',async()=>{const calls=[];const c={rpc:async(name,args)=>{calls.push({name,args});return{data:{jobId:'j',claimToken:'new',payload:{checkpoint:{phase:'planned'}}}}},from(table){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='school_teacher_sessions'?{teacher_email:'t',expires_at:'2099-01-01'}:{email:'t',active:true}})}}};const result=await load().resume(c,{teacherToken:'teacher',jobId:'j'});assert.equal(calls[0]?.name,'cardinal_resume_mozaik_job');assert.equal(result.payload.checkpoint.phase,'planned')});



test('sync scope derives actual year consistently from course and matter, with no calendar fallback',()=>{const api=load();const g={establishment_id:'s',group_course_id:'s2024course',group_matter_id:'s2024matter',subject_code:'FR'};assert.equal(api.mozaikScope('101',g).schoolYear,'2024');assert.throws(()=>api.mozaikScope('101',{...g,group_course_id:'s2026course'}),/année/i);assert.throws(()=>api.mozaikScope('101',{...g,group_matter_id:'unknown'}),/année/i)});

test('explicit stale recovery authenticates teacher and uses the reconciliation RPC',async()=>{const calls=[];const c={rpc:async(name,args)=>{calls.push({name,args});return{data:{mode:'reconcile',jobId:'j',payload:{checkpoint:{phase:'planned'}}}}},from(table){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='school_teacher_sessions'?{teacher_email:'t',expires_at:'2099-01-01'}:{email:'t',active:true}})}}};const result=await load().reconcileStale(c,{teacherToken:'teacher',jobId:'j'});assert.equal(calls[0]?.name,'cardinal_reconcile_mozaik_job');assert.equal(result.mode,'reconcile');assert.equal(result.payload.checkpoint.phase,'planned')});

test('explicit competence kind with a cleared assignment code never revives an obsolete linked code',()=>{const fn=load().competenceForSync;assert.equal(fn({mozaik_competence_kind:'oral',mozaik_competence_code:null},{competence_code:'lecture-code'}).competenceCode,'');assert.equal(fn({mozaik_competence_kind:'oral',mozaik_competence_code:'oral-code'},{competence_code:'lecture-code'}).competenceCode,'oral-code');assert.equal(fn({mozaik_competence_kind:null,mozaik_competence_code:null},{competence_code:'legacy-code'}).competenceCode,'legacy-code')});
test('destination switch rejects stale links, invalid targets and conflicting or ambiguous owners',()=>{
 const f=load().validateDestinationSwitch,s={groupCode:'31',schoolYear:'2026',schoolId:'s',subjectId:'FR',mozaikGroupId:'g'},l={activity_id:'old'};
 const target='12a5792a-a167-4032-8507-03bad69f4877',c={previousActivityId:'old',activityId:target};
 assert.equal(f(c,l,s,[],'a').activityId,target);
 assert.equal(f({...c,activityId:null},l,s,[],'a').activityId,null);
 assert.throws(()=>f({...c,previousActivityId:'stale'},l,s,[],'a'),/chang/i);
 assert.throws(()=>f({...c,activityId:'bad'},l,s,[],'a'),/invalide/i);
 assert.throws(()=>f(c,l,s,[{assignment_id:'b',group_code:'31',activity_id:target}],'a'),/association/i);
 assert.throws(()=>f(c,l,s,[{assignment_id:'b',group_code:'31',activity_id:target,school_year:'2026',school_id:'s',subject_id:'FR',mozaik_group_id:'g'}],'a'),/association/i);
});

function annualPrepareHarness(){
 const tables={school_teacher_sessions:[{teacher_email:'t',token_hash:require('node:crypto').createHash('sha256').update('teacher').digest('hex'),expires_at:'2099-01-01'}],school_teachers:[{email:'t',active:true}],
  school_assignments:[{id:'a',school_year:2026,group_codes:['31'],max_score:20}],
  school_mozaik_groups:[{group_code:'31',establishment_id:'s',group_course_id:'s2026-course-31',group_matter_id:'s2026-matter-31',subject_code:'FR'}],school_mozaik_links:[],
  school_students:[{email:'next@test.invalid',group_code:'31',active:true}],
  school_results:[{assignment_id:'a',student_email:'historic@test.invalid',grade:12}],
  school_year_enrollments:[{school_year:2026,student_email:'historic@test.invalid',group_code:'31',name:'Historical',active:true}]};
 const catalog={activeYear:2026,enforced:true,years:[{year:2026,status:'open'},{year:2027,status:'open'}]},writes=[];
 const client={async rpc(name){assert.equal(name,'cardinal_year_catalog');return{data:structuredClone(catalog)};},from(table){let rows=tables[table]||[];const q={select(){return q;},eq(k,v){rows=rows.filter(r=>r[k]===v);return q;},not(k,op,v){rows=rows.filter(r=>r[k]!==v);return q;},update(p){writes.push({table,update:p});return q;},insert(p){writes.push({table,insert:p});return q;},maybeSingle:async()=>({data:rows[0]||null}),then(resolve,reject){return Promise.resolve({data:rows,count:rows.length}).then(resolve,reject);}};return q;}};
 return{client,tables,catalog,writes,body:{teacherToken:'teacher',assignmentId:'a',groupCode:'31',schoolYear:2026}};
}

test('archived work and reopened nonactive year cannot prepare a job using the reused group code',async()=>{
 for(const status of ['archived','open']){
  const h=annualPrepareHarness();h.catalog.activeYear=2027;h.catalog.years[0].status=status;
  await assert.rejects(load().prepare(h.client,h.body),status==='archived'?/archivée/:/année active/);
  assert.equal(h.writes.length,0);
 }
});

test('annual assignment scope rejects explicit year mismatch and mismatched external year before writes',async()=>{
 const h=annualPrepareHarness();await assert.rejects(load().prepare(h.client,{...h.body,schoolYear:2027}),/autre année/);assert.equal(h.writes.length,0);
 Object.assign(h.tables.school_mozaik_groups[0],{group_course_id:'s2027-course-31',group_matter_id:'s2027-matter-31'});
 await assert.rejects(load().prepare(h.client,h.body),/autre année/);assert.equal(h.writes.length,0);
});

test('departed historical result is not silently omitted from a Mozaik batch',async()=>{
 const h=annualPrepareHarness();h.tables.school_year_enrollments[0].active=false;
 await assert.rejects(load().prepare(h.client,h.body),/notes historiques/);assert.equal(h.writes.length,0);
 assert.equal(h.tables.school_results[0].grade,12);
});

test('replacement and creation freeze the previous link without updating it during preparation',async()=>{
 for(const activityId of ['12a5792a-a167-4032-8507-03bad69f4877',null]){
  const h=annualPrepareHarness();Object.assign(h.tables.school_assignments[0],{revision:4,term:1,mozaik_period:3,activity_date:'2026-10-27',mozaik_competence_kind:'lecture',weight:30});
  h.tables.school_mozaik_links.push({assignment_id:'a',group_code:'31',activity_id:'old',competence_code:'old-code',school_year:'2026',school_id:'s',subject_id:'FR',mozaik_group_id:'s2026-matter-31'});
  const out=await load().prepare(h.client,{...h.body,termChoice:{activityId,expectedTerm:activityId?2:null,gestionTerm:1,source:activityId?'mozaik':'gestion'},destination:{previousActivityId:'old',activityId}});
  const job=h.writes.find(x=>x.table==='school_mozaik_sync_jobs'&&x.insert).insert;
  assert.equal(job.payload.previousLink.activityId,'old');assert.equal(job.payload.link?.activityId||null,activityId);assert.equal(job.payload.assignment.competenceCode,'');
  assert.equal(out.mode,activityId?'update':'create');assert.equal(h.writes.some(x=>x.table==='school_mozaik_links'),false);
 }
});

test('alignment prepare freezes both sources and canonical bases and acknowledges the new protocol',async()=>{
 const h=annualPrepareHarness();
 Object.assign(h.tables.school_assignments[0],{revision:4,term:1,mozaik_period:3,activity_date:'2026-11-13',mozaik_competence_kind:'lecture',weight:39,report_card_enabled:true});
 Object.assign(h.tables.school_results[0],{base_score:6,base_max:10,base_source:'formative'});
 h.tables.school_mozaik_links.push({assignment_id:'a',group_code:'31',activity_id:'remote'});
 const out=await load().prepare(h.client,{...h.body,termChoice:{activityId:'remote',source:'mozaik',expectedTerm:2,gestionTerm:1},weightSource:'mozaik',maximumSource:'mozaik',alignmentVersion:1});
 const p=h.writes.find(x=>x.insert)?.insert.payload;
 assert.equal(out.alignmentVersionAccepted,1);assert.equal(out.maximumSourceAccepted,'mozaik');
 assert.equal(p.assignment.alignmentVersion,1);assert.equal(p.assignment.maximumSource,'mozaik');
 assert.equal(p.results[0].baseScore,6);assert.equal(p.results[0].baseMax,10);assert.equal(p.results[0].baseSource,'formative');
});
test('new alignment is explicit and cannot borrow a maximum from a nonexistent activity',async()=>{
 for(const body of [{weightSource:'gestion',alignmentVersion:1},{weightSource:'gestion',maximumSource:'mozaik',alignmentVersion:1},{weightSource:'gestion',maximumSource:'gestion',alignmentVersion:2}]){
  const h=annualPrepareHarness();Object.assign(h.tables.school_assignments[0],{revision:4,term:1,mozaik_period:3,activity_date:'2026-11-13',mozaik_competence_kind:'lecture',weight:39,report_card_enabled:true});
  await assert.rejects(load().prepare(h.client,{...h.body,...body}),/maximum|alignement|activité/);assert.equal(h.writes.length,0);
 }
});

function termsFixture(){
 const h=annualPrepareHarness();
 Object.assign(h.tables.school_assignments[0],{term:2,revision:7,activity_date:'2026-12-10',mozaik_period:3,weight:25,report_card_enabled:true});
 h.tables.school_mozaik_links=[{assignment_id:'a',group_code:'31',activity_id:'native'}];
 const termChoice={source:'mozaik',gestionTerm:2,expectedTerm:1,activityId:'native'};
 Object.assign(h.body,{termChoice,alignmentVersion:1,weightSource:'gestion',maximumSource:'gestion'});
 return h;
}
test('choosing the term is independent of maximum and bulletin, and never moves Gestion',async()=>{
 for(const source of ['gestion','mozaik']) for(const weightSource of ['gestion','mozaik']){
  const h=termsFixture();h.body.termChoice.source=source;h.body.weightSource=weightSource;
  const result=await load().prepare(h.client,h.body);
  const a=h.writes.find(x=>x.insert).insert.payload.assignment;
  assert.equal(a.term,source==='gestion'?2:1);
  assert.deepEqual({...result.termChoiceAccepted},h.body.termChoice);
  assert.equal(a.termChoice.gestionTerm,2);
  assert.equal(h.tables.school_assignments[0].term,2);
  assert.ok(h.writes.every(x=>x.table==='school_mozaik_sync_jobs'));
 }
});
test('old clients, changed work, stale Gestion term and missing native term cannot implicitly move a work',async()=>{
 for(const change of [null,{activityId:'wrong'},{gestionTerm:1},{expectedTerm:null},{expectedTerm:4},{source:'other'}]){
  const h=termsFixture();
  if(change)Object.assign(h.body.termChoice,change);else delete h.body.termChoice;
  await assert.rejects(load().prepare(h.client,h.body),/étape/i);assert.equal(h.writes.length,0);
 }
 const h=termsFixture();Object.assign(h.body.termChoice,{source:'gestion',expectedTerm:null});
 const result=await load().prepare(h.client,h.body);
 assert.equal(result.termChoiceAccepted.source,'gestion');
});
test('checkpoint blocks a stale native term and altered target before any write',async()=>{
 const job={terms:termsFixture().body.termChoice,target:'1',activity:'native',confirmed:false};
 const h=termsFixture();
 h.tables.school_mozaik_sync_jobs=[{...job,id:'job',claim_hash:require('node:crypto').createHash('sha256').update('abc').digest('hex'),status:'claimed'}];
 let writes=0;h.client.rpc=async name=>{assert.equal(name,'cardinal_checkpoint_mozaik_job');writes++;return{data:{}};};
 const send=(before,after,token='abc')=>load().checkpoint(h.client,{jobId:'job',claimToken:token,checkpoint:{phase:'planned',initial:{activity:{codeEtape:before}},target:{activity:{codeEtape:after}}}});
 await assert.rejects(send(2,'1'),/étape/i);
 await assert.rejects(send('1',2),/étape/i);
 await assert.rejects(send('1',1,'other'),/étape/i);
 assert.equal(writes,0);
 await send(1,'1');assert.equal(writes,1);
 const row=h.tables.school_mozaik_sync_jobs[0];
 row.terms={...job.terms,source:'gestion'};row.target='2';
 await send('1',2);assert.equal(writes,2);
 row.terms=null;
 await assert.rejects(send(1,2),/étape/i);assert.equal(writes,2);
 row.confirmed=true;await send(1,2);assert.equal(writes,3);
});
