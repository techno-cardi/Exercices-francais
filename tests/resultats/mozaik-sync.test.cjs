const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const worker=fs.readFileSync(path.resolve(process.env.CARDINAL_EXTENSION_DIR||path.resolve(__dirname,'../../../cardinal-v1332'),'legacy-service-worker.js'),'utf8');
const source=worker.slice(worker.indexOf('async function syncInsideMozaik('),worker.indexOf('// ===== background-v081.js'));
function setup(options={}) {
 const g={code:'101',establishmentId:'school',groupCourseId:'course2026',groupMatterId:'matter2026',subjectCode:'FR'};
 const activity={id:'activity-1',idGroupe:'matter2026',codeEtape:'1',titre:'Original',custom:'preserve',parametresEvaluation:{evaluee:true,competence:'1',noteMaximale:10,ponderation:15,porteeAuBulletin:true,custom:'preserve'}};
 let persistedPhase='';let rows={customEnvelope:'preserve',eleves:options.nativeRows??[{fiche:1,resultat:'5',commentaire:'retained'},{fiche:2,resultat:options.outsideGrade??'8',special:{code:'ABS'}},{fiche:3,resultat:'ABS',extra:'keep'}]};
 const phases=[];const writes=[];let updates=0,created=null;
 const payload={confirmedReview:true,group:g,assignment:{id:'a1',title:'Renamed',term:1,activityDate:'2026-10-26',period:1,maxScore:20,weight:15,reportCardEnabled:true,competenceKind:'lecture'},results:[{email:'a@educ.cscapitale.qc.ca',name:'A',grade:12}],link:{activityId:'activity-1'},syncJob:{jobId:'j1',claimToken:'secret',endpoint:'https://backend/checkpoint',apiKey:'public'}};
 const context={console,setTimeout:f=>{f();return 1},globalThis:{CardinalMozaikMembersV1312:{read:async()=>options.members||[{fiche:1,courriel:'a@educ.cscapitale.qc.ca'}]}},fetch:async(url,init)=>{
 const body=init.body?JSON.parse(init.body):null;let out;
 if(url==='https://backend/checkpoint') {const rank=['creating','created','planned','parameters_verified','results_verified','verified'];if(persistedPhase&&rank.indexOf(body.checkpoint.phase)<rank.indexOf(persistedPhase)) return response({ok:false,message:'invalid_job_phase'},409);phases.push(body);out={ok:true,checkpoint:body.checkpoint};if(options.stopApproval&&body.checkpoint.reviewConfirmed===true)return response({ok:false,message:'approval unavailable'},409);if(options.stopPhase===body.checkpoint.phase) return response({ok:false,message:'interrupted'},409);persistedPhase=body.checkpoint.phase;if(options.checkpointHandler){try{out={ok:true,checkpoint:await options.checkpointHandler(body.checkpoint)};}catch(error){return response({ok:false,message:error.message},409);}}}
 else if(url.endsWith('/competences')) out=[{code:'1',description:'lecture'}];
 else if(url.includes('/planifications/')) out={activites:[{id:activity.id},...(created?[{id:created.id}]:[])]};
 else if(url.includes('/resultats/')) {if(init.method==='PUT'){writes.push(body);rows=body;if(options.enrichRows) rows={...body,eleves:body.eleves.map(row=>({...row,descriptionCote:null,estCote:false,noteEquivalente:null,reussite:null})).reverse()};}out=options.readRows||rows;}
 else if(init.method==='PUT') {if(options.activityNetworkFailure)throw Error('network lost');if(options.activityRejected)return response({message:'invalid'},400);updates++;Object.assign(activity,{...body,parametresEvaluation:{...activity.parametresEvaluation,...body.parametresEvaluation,evaluee:true}});if(options.deriveLegend){if(activity.parametresEvaluation.porteeAuBulletin)delete activity.parametresEvaluation.legende;else activity.parametresEvaluation.legende='MEN';}if(options.wrongWeight) activity.parametresEvaluation.ponderation=99;if(options.omitNullCategory)delete activity.parametresEvaluation.idCategoriePonderation;out=activity;}
 else if(init.method==='POST') {if(!options.allowCreate)throw Error('unexpected create');created={...body,id:'12a5792a-a167-4032-8507-03bad69f4877',idGroupe:g.groupMatterId};out={id:created.id};}
 else out=options.missing?[]:[activity,...(created?[created]:[])];
 return response(out);
 }};
 function response(data,status=200){return{ok:status<400,status,text:async()=>JSON.stringify(data)}}
 vm.createContext(context);vm.runInContext(source+';globalThis.run=syncInsideMozaik',context);
 return {payload,phases,writes,activity,run:()=>context.globalThis.run(payload,'token'),get updates(){return updates}};
}
test('linked renamed activity preserves all result rows and unknown fields, rescaling outside numeric rows once',async()=>{const s=setup();const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes[0].eleves.length,3);assert.equal(s.writes[0].customEnvelope,'preserve');assert.equal(s.writes[0].eleves[0].commentaire,'retained');assert.equal(s.writes[0].eleves[1].resultat,'16');assert.equal(s.writes[0].eleves[2].resultat,'ABS');assert.equal(s.activity.custom,'preserve');assert.equal(s.activity.parametresEvaluation.custom,'preserve');assert.equal(s.phases.at(-1).checkpoint.phase,'verified');});
test('preview explicitly exposes rounded outside scores while preserving zero and special states',async()=>{const s=setup({nativeRows:[{fiche:2,resultat:'8'},{fiche:3,resultat:'0'},{fiche:4,resultat:'ABS'}]});s.activity.parametresEvaluation.noteMaximale=30;s.payload.assignment.maxScore=40;s.payload.reviewOnly=true;const out=await s.run();assert.equal(out.previewRequired,true,out.message);const rows=out.preview.rows;assert.equal(rows.find(r=>r.fiche===2).afterGrade,'10.7');assert.equal(rows.find(r=>r.fiche===2).beforeGrade,'8');assert.equal(rows.find(r=>r.fiche===3).afterGrade,'0');assert.equal(rows.find(r=>r.fiche===4).afterGrade,'ABS');assert.equal(s.writes.length,0)});
test('missing linked activity never adopts title or creates replacement',async()=>{const s=setup({missing:true});const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0);assert.equal(s.updates,0);});
test('existing work retains its planned title and period while updating grades and scale',async()=>{const s=setup();s.activity.periode=3;s.payload.assignment.period=1;s.payload.reviewOnly=true;const out=await s.run();assert.equal(out.previewRequired,true,out.message);assert.equal(out.preview.activityAfter.titre,'Original');assert.equal(out.preview.activityAfter.periode,3);assert.equal(out.preview.activityAfter.parametresEvaluation.noteMaximale,20)});
test('an omitted empty category is equivalent to null after Mozaik saves settings',async()=>{const s=setup({omitNullCategory:true});const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes.length,1)});
test('server-computed result fields and reordered rows do not cause false failures or duplicate writes on resume',async()=>{const s=setup({enrichRows:true});const out=await s.run();assert.equal(out.success,true,out.message);s.payload.checkpoint=s.phases.at(-1).checkpoint;const resumed=await s.run();assert.equal(resumed.success,true,resumed.message);assert.equal(s.writes.length,1)});
test('changed preexisting result metadata remains protected',async()=>{const o={nativeRows:[{fiche:1,resultat:'5',reussite:false}]};const s=setup(o);s.payload.reviewOnly=true;const p=await s.run();s.payload.checkpoint=p.checkpoint;o.readRows={customEnvelope:'preserve',eleves:[{fiche:1,resultat:'5',reussite:true}]};const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0)});
test('result conflict reports safe field names and counts without exposing grades',async()=>{const options={};const s=setup(options);s.payload.reviewOnly=true;const preview=await s.run();s.payload.checkpoint=preview.checkpoint;options.readRows={customEnvelope:'preserve',eleves:[],statistiques:{moyenne:99}};const out=await s.run();assert.equal(out.success,false);assert.match(out.message,/eleves/);assert.match(out.message,/statistiques/);assert.equal(out.message.includes('99'),false);assert.equal(s.writes.length,0)});
test('computed statistics changing between reads does not prevent reviewing unchanged grades',async()=>{const options={nativeRows:[]};const s=setup(options);s.payload.reviewOnly=true;const first=await s.run();s.payload.checkpoint=first.checkpoint;options.readRows={customEnvelope:'preserve',eleves:[],statistiques:{moyenne:null}};const second=await s.run();assert.equal(second.previewRequired,true,second.message);assert.equal(s.writes.length,0);assert.equal(s.updates,0)});

test('a changed activity identifies conflicting fields without exposing their contents',async()=>{
 const s=setup();s.payload.reviewOnly=true;const preview=await s.run();
 s.payload.checkpoint=preview.checkpoint;s.payload.reviewOnly=false;s.activity.titre='External edit';
 const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0);assert.equal(s.updates,0);
 assert.deepEqual(Array.from(out.diagnostics.changedActivityFields),['titre']);assert.equal(JSON.stringify(out.diagnostics).includes('External edit'),false);
});

test('database object key ordering does not change the approved activity',async()=>{
 const s=setup();s.payload.reviewOnly=true;const preview=await s.run();
 const reorder=v=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).reverse().map(k=>[k,reorder(v[k])])):v;
 s.payload.checkpoint=reorder(preview.checkpoint);s.payload.reviewOnly=false;
 const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes.length,1);
});

test('empty optional Mozaik metadata can be null, omitted or empty without a false edit conflict',async()=>{
 for(const empty of [undefined,'']) {
 const s=setup();s.activity.notePrivee=null;s.activity.notePublique=null;s.activity.parametresEvaluation.idCategoriePonderation=null;
 s.payload.reviewOnly=true;const preview=await s.run();s.payload.checkpoint=preview.checkpoint;s.payload.reviewOnly=false;
 s.activity.notePrivee=empty;s.activity.notePublique=empty;s.activity.parametresEvaluation.idCategoriePonderation=empty;
 const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes.length,1);
 }
});

test('nonempty private notes and category edits remain protected against overwrites',async()=>{
 for(const field of ['notePrivee','notePublique','idCategoriePonderation']) {
 const s=setup();s.activity.notePrivee=null;s.activity.notePublique=null;s.activity.parametresEvaluation.idCategoriePonderation=null;
 s.payload.reviewOnly=true;const preview=await s.run();s.payload.checkpoint=preview.checkpoint;s.payload.reviewOnly=false;
 if(field==='idCategoriePonderation')s.activity.parametresEvaluation[field]='category-other';else s.activity[field]='Keep this change';
 const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0);
 }
});
test('weight mismatch blocks result publication',async()=>{const s=setup({wrongWeight:true});const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0);});
test('durable initial/target checkpoint happens before first parameter write',async()=>{const s=setup({stopPhase:'planned'});const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0);});
test('missing claimed job cannot publish',async()=>{const s=setup();delete s.payload.syncJob;const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0);});
test('retry after parameter write uses frozen initial/target and never rescales twice',async()=>{const options={stopPhase:'parameters_verified'};const s=setup(options);assert.equal((await s.run()).success,false);assert.equal(s.activity.parametresEvaluation.noteMaximale,20);s.payload.checkpoint=s.phases.find(x=>x.checkpoint.phase==='planned').checkpoint;delete options.stopPhase;const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes[0].eleves[1].resultat,'16');s.payload.checkpoint=s.phases.at(-1).checkpoint;const retry=await s.run();assert.equal(retry.success,true,retry.message);assert.equal(s.writes.length,1);});
test('explicit linked competence wins over inferred title/kind',async()=>{const s=setup();s.payload.assignment.competenceCode='1';s.payload.assignment.competenceKind='oral';const out=await s.run();assert.equal(out.success,true,out.message)});
test('imported unknown visibility and bulletin metadata preserve native values',async()=>{const s=setup();s.payload.assignment.sourceMetadata={maxScore:10,weight:null,reportCardEnabled:null,resultsVisible:null,showInSchedule:null,homework:null};s.payload.assignment.reportCardEnabled=false;s.payload.assignment.weight=null;s.payload.assignment.resultsVisible=false;s.activity.parametresEvaluation.resultatsDisponibles=true;s.activity.afficheeDansHoraire=true;const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.activity.parametresEvaluation.porteeAuBulletin,true);assert.equal(s.activity.parametresEvaluation.ponderation,15);assert.equal(s.activity.parametresEvaluation.resultatsDisponibles,true);assert.equal(s.activity.afficheeDansHoraire,true)});

test('overflowing outside numeric grades block before parameters or result writes',async()=>{const s=setup({outsideGrade:'9'.repeat(310)});const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0)});
test('same maximum/title/weight still updates and verifies changed visibility and scheduling',async()=>{const s=setup();s.activity.titre='Renamed';s.activity.parametresEvaluation.noteMaximale=20;s.activity.parametresEvaluation.resultatsDisponibles=false;s.activity.dateActivite='2025-01-01';s.activity.afficheeDansHoraire=false;s.payload.assignment.resultsVisible=true;s.payload.assignment.showInSchedule=true;const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.updates,1);assert.equal(s.activity.parametresEvaluation.resultatsDisponibles,true);assert.equal(s.activity.dateActivite,'2026-10-26');assert.equal(s.activity.afficheeDansHoraire,true)});
test('review-only existing activity freezes complete preview including outside rescale without native writes',async()=>{const s=setup();s.payload.reviewOnly=true;const out=await s.run();assert.equal(out.previewRequired,true,out.message);assert.equal(s.updates,0);assert.equal(s.writes.length,0);assert.equal(out.checkpoint.phase,'planned');assert.equal(out.preview.rows.length,3);const row=out.preview.rows.find(r=>r.fiche===2);assert.equal(row.source,'preserved');assert.equal(row.beforeGrade,'8');assert.equal(row.afterGrade,'16');assert.equal(row.action,'rescaled')});
test('review-only new activity makes no native creation or checkpoint creation',async()=>{const s=setup();s.payload.reviewOnly=true;s.payload.link=null;const out=await s.run();assert.equal(out.previewRequired,true,out.message);assert.equal(out.checkpoint,null);assert.equal(s.phases.length,0);assert.equal(s.updates,0);assert.equal(s.writes.length,0)});
test('an explicitly requested new destination may share the linked activity title without creating during preview',async()=>{const s=setup();s.activity.titre='Renamed';s.payload.reviewOnly=true;s.payload.link=null;s.payload.previousLink={activityId:'activity-1'};const out=await s.run();assert.equal(out.previewRequired,true,out.message);assert.equal(s.phases.length,0);assert.equal(s.writes.length,0)});
test('an explicit new destination creates once, records its identity and verifies grades',async()=>{const s=setup({allowCreate:true,nativeRows:[]});s.activity.titre='Renamed';s.payload.link=null;s.payload.previousLink={activityId:'activity-1'};const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(out.activityId,'12a5792a-a167-4032-8507-03bad69f4877');assert.equal(s.phases.find(p=>p.checkpoint.phase==='created').checkpoint.activityId,'12a5792a-a167-4032-8507-03bad69f4877');assert.equal(s.phases.at(-1).checkpoint.phase,'verified');assert.equal(s.writes.length,1);s.payload.checkpoint=s.phases.at(-1).checkpoint;const again=await s.run();assert.equal(again.success,true,again.message);assert.equal(s.writes.length,1)});
test('unconfirmed job always returns preview instead of native writes',async()=>{const s=setup();delete s.payload.confirmedReview;const out=await s.run();assert.equal(out.previewRequired,true,out.message);assert.equal(s.updates,0);assert.equal(s.writes.length,0)});

test('confirmed review must be durably recorded before the first native write',async()=>{const options={};const s=setup(options);s.payload.reviewOnly=true;const review=await s.run();s.payload.checkpoint=review.checkpoint;s.payload.reviewOnly=false;s.payload.confirmedReview=true;options.stopApproval=true;const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0)});

test('unevaluated planned activity with missing maximum and empty results previews and accepts completed Gestion scale',async()=>{const s=setup({nativeRows:[]});s.activity.parametresEvaluation.noteMaximale=null;s.activity.parametresEvaluation.evaluee=false;s.payload.assignment.maxScore=40;s.payload.reviewOnly=true;const preview=await s.run();assert.equal(preview.previewRequired,true,preview.message);assert.equal(preview.preview.activityBefore.parametresEvaluation.noteMaximale,null);assert.equal(preview.preview.activityBefore.parametresEvaluation.evaluee,false);assert.equal(preview.preview.activityAfter.parametresEvaluation.noteMaximale,40);assert.equal(preview.preview.activityAfter.parametresEvaluation.evaluee,true);assert.equal(s.updates,0);s.payload.checkpoint=preview.checkpoint;s.payload.reviewOnly=false;const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.activity.parametresEvaluation.noteMaximale,40);assert.equal(s.writes[0].eleves[0].resultat,'12')});
test('missing native maximum preserves outside special states while publishing incoming graded rows',async()=>{const s=setup({nativeRows:[{fiche:2,resultat:'ABS',special:{code:'absent'}}]});s.activity.parametresEvaluation.noteMaximale=null;s.activity.parametresEvaluation.evaluee=false;s.payload.assignment.maxScore=40;const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes[0].eleves.find(row=>row.fiche===2).resultat,'ABS');assert.equal(s.writes[0].eleves.find(row=>row.fiche===2).special.code,'absent')});
test('an incoming numeric grade never silently overrides an existing absence or letter grade',async()=>{for(const row of [{fiche:1,resultat:'ABS'},{fiche:1,resultat:'A',estCote:true},{fiche:1,resultat:null,estCote:true},{fiche:1,resultat:null,special:{code:'ABS'}}]){const s=setup({nativeRows:[row]});const out=await s.run();assert.equal(out.success,false);assert.match(out.message,/état|cote|absence/i);assert.equal(s.writes.length,0);assert.equal(s.updates,0)}});
test('unknown or zero native maximum blocks outside numeric grades including zero before any native writes',async()=>{for(const maximum of [null,0])for(const grade of ['0','8']){const s=setup({nativeRows:[{fiche:2,resultat:grade}]});s.activity.parametresEvaluation.noteMaximale=maximum;s.activity.parametresEvaluation.evaluee=false;s.payload.assignment.maxScore=40;const out=await s.run();assert.equal(out.success,false);assert.equal(s.updates,0);assert.equal(s.writes.length,0);assert.equal(s.phases.length,0)}});

for(const source of ['gestion','mozaik']) test('explicit weight authority '+source+' is used by actual complete sync',async()=>{
 const s=setup();s.payload.assignment.weightSource=source;s.payload.assignment.weight=39;s.activity.parametresEvaluation.ponderation=45;
 s.payload.reviewOnly=true;const preview=await s.run();assert.equal(preview.weightChoiceVersion,1);assert.equal(preview.weightSource,source);
 assert.equal(preview.preview.activityAfter.parametresEvaluation.ponderation,source==='gestion'?39:45);
 s.payload.checkpoint=preview.checkpoint;s.payload.reviewOnly=false;
 const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.writes.length,1);
 assert.equal(s.activity.parametresEvaluation.ponderation,source==='gestion'?39:45);
});
test('native activity HTTP 400 is durably rejected before any grade writes',async()=>{
 const s=setup({activityRejected:true});const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0);
 assert.equal(s.phases.at(-1).checkpoint.activityWrite.state,'rejected');
 assert.equal(s.phases.at(-1).checkpoint.activityWrite.httpStatus,400);
});
test('lost native activity response remains uncertain and never proceeds to grade writes',async()=>{
 const s=setup({activityNetworkFailure:true});const out=await s.run();assert.equal(out.success,false);assert.equal(s.writes.length,0);
 assert.equal(s.phases.at(-1).checkpoint.activityWrite.state,'inflight');
});
test('repeated verification of a completed send does not write notes twice',async()=>{
 const s=setup();s.payload.assignment.weightSource='gestion';const first=await s.run();assert.equal(first.success,true,first.message);
 s.payload.checkpoint=s.phases.at(-1).checkpoint;const retry=await s.run();assert.equal(retry.success,true,retry.message);assert.equal(s.writes.length,1);
});

test('switching from non-bulletin to Gestion bulletin ignores old native-only legend',async()=>{
 const s=setup({deriveLegend:true});s.activity.parametresEvaluation.porteeAuBulletin=false;s.activity.parametresEvaluation.ponderation=null;s.activity.parametresEvaluation.legende='MEN';
 s.payload.assignment.weightSource='gestion';s.payload.assignment.reportCardEnabled=true;s.payload.assignment.weight=39;
 const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.activity.parametresEvaluation.ponderation,39);assert.equal(s.writes.length,1);
});
test('choosing non-bulletin Mozaik never turns it into a bulletin work from Gestion',async()=>{
 const s=setup({deriveLegend:true});s.activity.parametresEvaluation.porteeAuBulletin=false;s.activity.parametresEvaluation.ponderation=null;s.activity.parametresEvaluation.legende='MEN';
 s.payload.assignment.weightSource='mozaik';s.payload.assignment.reportCardEnabled=true;s.payload.assignment.weight=39;
 const out=await s.run();assert.equal(out.success,true,out.message);assert.equal(s.activity.parametresEvaluation.ponderation,null);assert.equal(s.activity.parametresEvaluation.porteeAuBulletin,false);
});

test('alignment accepts independent Mozaik maximum and Gestion weight without changing proportions',async()=>{
 const s=setup({nativeRows:[]});s.activity.parametresEvaluation.noteMaximale=100;
 Object.assign(s.payload.assignment,{maxScore:70,weight:39,weightSource:'gestion',maximumSource:'mozaik',alignmentVersion:1});
 s.payload.results[0].grade=56;s.payload.reviewOnly=true;
 const out=await s.run();assert.equal(out.previewRequired,true,out.message);
 assert.equal(out.preview.activityAfter.parametresEvaluation.noteMaximale,100);
 assert.equal(out.preview.activityAfter.parametresEvaluation.ponderation,39);
 assert.equal(out.preview.rows[0].afterGrade,'80');
 assert.equal(out.checkpoint.target.gestion.maxScore,100);
 assert.equal(out.checkpoint.target.gestion.results[0].grade,80);
 assert.equal(s.writes.length,0);
});
test('alignment preserves canonical base instead of repeatedly rounding converted points',async()=>{
 const s=setup({nativeRows:[]});s.activity.parametresEvaluation.noteMaximale=3;
 Object.assign(s.payload.assignment,{maxScore:100,weightSource:'mozaik',maximumSource:'mozaik',alignmentVersion:1});
 Object.assign(s.payload.results[0],{grade:33.3,baseScore:1,baseMax:3,baseSource:'gestion'});
 s.payload.reviewOnly=true;const out=await s.run();assert.equal(out.previewRequired,true,out.message);
 assert.equal(out.preview.rows[0].afterGrade,'1');
 assert.equal(out.checkpoint.target.gestion.results[0].grade,1);
});
test('alignment refuses invalid remote maximum rather than inventing a scale',async()=>{
 for(const value of [null,0,-1,{},[],true,'', 'oops',1001]){
  const s=setup({nativeRows:[]});s.activity.parametresEvaluation.noteMaximale=value;
  Object.assign(s.payload.assignment,{weightSource:'gestion',maximumSource:'mozaik',alignmentVersion:1});
  s.payload.reviewOnly=true;const out=await s.run();assert.equal(out.success,false,JSON.stringify(value));
  assert.equal(s.updates,0);assert.equal(s.writes.length,0);
 }
});

test('native review, persisted target and verified activity respect the selected term independently of weight',async()=>{
 for(const term of [1,2]){
  const s=setup();
  Object.assign(s.payload.assignment,{term,termChoice:{source:term===1?'mozaik':'gestion',gestionTerm:2,expectedTerm:1,activityId:'activity-1'},weightSource:'mozaik',maximumSource:'gestion',alignmentVersion:1});
  s.payload.reviewOnly=true;
  const review=await s.run();
  assert.equal(review.success,true,review.message);assert.equal(review.preview.activityBefore.codeEtape,'1');
  assert.equal(review.preview.activityAfter.codeEtape,String(term));assert.equal(s.updates,0);assert.equal(s.writes.length,0);
  Object.assign(s.payload,{checkpoint:review.checkpoint,reviewOnly:false});
  const result=await s.run();assert.equal(result.success,true,result.message);assert.equal(result.verified,true);assert.equal(s.activity.codeEtape,String(term));
 }
});
