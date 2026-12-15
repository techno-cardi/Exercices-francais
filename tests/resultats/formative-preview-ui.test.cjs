const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
function harness() {
  const elements = new Map();
  const listeners = {};
  function element(id) {
    if (!elements.has(id)) elements.set(id, { id, parentElement:{}, value:'', textContent:'', innerHTML:'', checked:false, disabled:false, open:false, dataset:{}, options:[], classList:{add(){},remove(){},contains(){return false;},toggle(){}}, addEventListener(type,fn){this[type]=fn;}, showModal(){this.open=true;}, close(){this.open=false;}, add(o){this.options.push(o);}, querySelector(){return null;} });
    return elements.get(id);
  }
  let selected = [{value:'q1'}];
  const calls = []; const notifications = []; const opened = [];
  const assignment = {id:'a1',title:'Travail conservé',groups:['101'],weight:15,term:2,activityDate:'2026-10-01',maxScore:30,formativeScaleMode:'hundred',competenceKind:'lecture',activityType:'Test'};
  const state={teacherToken:'token',extensionVersion:'1.3.24',teacherAssignments:[assignment],currentAssignment:assignment,dashboardGroup:'101',detailGroup:'101'};
  const document = {getElementById:element,querySelector(){return null;},querySelectorAll(){return selected;},addEventListener(t,f){listeners[t]=f;}};
  const window = {addEventListener(t,f){listeners[t]=f;},postMessage(message){this.lastRequest=message;}};
  const context={window,document,state,console,location:{origin:'http://local'},crypto:require('node:crypto').webcrypto,sessionStorage:{getItem(){return null;},setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){},setInterval(){},today:()=> '2026-10-26',formatNumber:String,competencyArray:()=>[1],TEACHER_ENDPOINT:'teacher',api:async(e,p)=>{calls.push(p);return context.response;},notify:(...a)=>notifications.push(a),openAssignment:async id=>opened.push(id),refreshTeacherData:async()=>true,fillWorkPage(){},Option:function(text,value){this.text=text;this.value=value;}};
  const source=fs.readFileSync(path.join(__dirname,'../../resultats/formative-integration.js'),'utf8').replace(/\}\)\(\);\s*$/, 'window.testUi = {showImportModal,tryShowPendingImport,confirmImport,fillSettingsFromDestination,updateSelectedTotal,pullCurrentAssignment,associateCurrentAssignment};})();');
  vm.runInNewContext(source,context);
  const snapshot={formativeId:'f1',term:2,groupCode:'101',title:'Formative source',sectionTitle:'Groupe 101',hierarchy:[{id:'q1',parentId:null,kind:'question'}],questions:[{id:'q1',possiblePoints:30,gradedCount:1,label:'Question'}],students:[]};
  context.response={ok:true,previewId:'p1',expiresAt:'2026-10-27',preview:{importedTerm:2,rows:[{email:'z@x',name:'Zoé Zola',action:'replace',beforeGrade:20,afterGrade:80,beforeMax:30,targetMaxScore:100},{email:'a@x',name:'Anne Abel',action:'blocked',reason:'Résultat incomplet',beforeGrade:null,afterGrade:null,beforeMax:30,targetMaxScore:100}],counts:{add:0,replace:1,rescale:0,unchanged:0,blocked:1,modified:1},sourceMaxScore:30,targetMaxScore:100,scaleMode:'hundred'}};
  return {ui:window.testUi,window,element,context,calls,listeners,snapshot,opened,notifications};
}
test('existing destination previews before confirming and preserves native settings',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');
 await h.ui.confirmImport();
 assert.equal(h.calls[0].action,'formativePreview');assert.equal(h.calls[0].scaleMode,'hundred');assert.equal(h.calls[0].settings.weight,15);assert.equal(h.opened.length,0);
 assert.equal(h.element('confirmFormativeImport').textContent,'Confirmer l’import');
 assert.match(h.element('formativePreview').innerHTML,/20\/30/);assert.match(h.element('formativePreview').innerHTML,/80\/100/);assert.match(h.element('formativePreview').innerHTML,/Résultat incomplet/);
 assert.ok(h.element('formativePreview').innerHTML.indexOf('Anne Abel')<h.element('formativePreview').innerHTML.indexOf('Zoé Zola'));
 h.context.response={ok:true,assignmentId:'a1',importedCount:1,counts:{}};await h.ui.confirmImport();
 assert.equal(h.calls[1].action,'formativeConfirm');assert.equal(h.calls[1].previewId,'p1');assert.deepEqual(h.opened,['a1']);
});

test('excluding a student prepares a new preview before confirmation',async()=>{
 const h=harness();h.snapshot.students=[{email:'z@x'}];h.ui.showImportModal(h.snapshot,'a1');await h.ui.confirmImport();
 assert.match(h.element('formativePreview').innerHTML,/data-import-email="z@x"/);
 const node={dataset:{importEmail:'z@x'},checked:false};
 h.element('formativePreview').onchange({target:node});await h.ui.confirmImport();
 assert.equal(h.calls[1].action,'formativePreview');
 assert.deepEqual(Array.from(h.calls[1].selectedEmails),[]);
});

test('lost confirmation response retries the same operation instead of creating a new work',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'');await h.ui.confirmImport();
 h.context.api=async(e,p)=>{h.calls.push(p);throw new Error('Connexion interrompue');};
 await h.ui.confirmImport();await h.ui.confirmImport();
 assert.deepEqual(h.calls.map(c=>c.action),['formativePreview','formativeConfirm','formativeConfirm']);
 assert.equal(h.calls[1].previewId,h.calls[2].previewId);
});

test('expired confirmation can prepare a fresh preview without changing a selection',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');await h.ui.confirmImport();
 h.context.api=async(e,p)=>{h.calls.push(p);throw new Error('Cet aperçu a expiré. Prépare-le à nouveau.');};await h.ui.confirmImport();
 await h.ui.confirmImport();assert.equal(h.calls[2].action,'formativePreview');
});

test('old extension is refused before preparing or confirming grades',async()=>{
 const h=harness();h.context.state.extensionVersion='1.3.23';h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();assert.equal(h.calls.length,0);assert.match(h.element('formativeImportWarning').textContent,/1\.3\.24/);
});

test('legacy pending source is re-read once with its exact class before preview',async()=>{
 const h=harness();const old={...h.snapshot};delete old.hierarchy;h.ui.showImportModal(old);const work=h.ui.confirmImport();const request=h.window.lastRequest;
 assert.equal(request.action,'pull');assert.equal(h.calls.length,0);
 h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_EXTENSION_RESULT',requestId:request.requestId,result:{ok:true,payload:h.snapshot}}});await work;
 assert.match(h.element('formativeImportState').textContent,/actualisées/);await h.ui.confirmImport();assert.equal(h.calls[0].action,'formativePreview');
});

test('multipart parent totals are hidden while leaf questions remain selectable',()=>{
 const h=harness();h.snapshot.questions=[{id:'parent',label:'Total parent',possiblePoints:10,gradedCount:1},{id:'q1',parentId:'parent',label:'Sous-question',possiblePoints:10,gradedCount:1}];h.ui.showImportModal(h.snapshot);
 assert.doesNotMatch(h.element('formativeQuestionList').innerHTML,/value="parent"/);assert.match(h.element('formativeQuestionList').innerHTML,/value="q1" checked/);
});
test('changing a question invalidates preview without making a request',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');await h.ui.confirmImport();h.ui.updateSelectedTotal();assert.equal(h.calls.length,1);await h.ui.confirmImport();assert.equal(h.calls[1].action,'formativePreview');
});
test('group changes discard late previews and require reopening',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');let resolve;h.context.api=(e,p)=>{h.calls.push(p);return new Promise(r=>resolve=r);};const work=h.ui.confirmImport();h.listeners['cardinal-group-changed']({detail:{group:'102'}});resolve(h.context.response);await work;assert.equal(h.element('formativeImportDialog').open,false);assert.notEqual(h.element('confirmFormativeImport').textContent,'Confirmer l’import');await h.ui.confirmImport();assert.equal(h.calls.length,1);
});
test('preview errors never fall back to legacy writes',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');h.context.api=async(e,p)=>{h.calls.push(p);throw new Error('Serveur indisponible');};await h.ui.confirmImport();assert.deepEqual(h.calls.map(c=>c.action),['formativePreview']);assert.match(h.element('formativeImportWarning').textContent,/Serveur indisponible/);
});
test('missing maxima remain incomplete and existing settings stay read-only',()=>{
 const h=harness();h.context.state.teacherAssignments[0].maxScore=null;h.ui.showImportModal(h.snapshot,'a1');assert.match(h.element('formativeDestinationSummary').textContent,/À compléter/);assert.equal(h.element('formativeWeight').disabled,true);assert.equal(h.element('formativeImportDialog').dataset.cardinalNativeDestinationV2,'1');
});

test('unknown question maximum displays incomplete instead of a fabricated zero',()=>{
 const h=harness();h.snapshot.questions[0].possiblePoints=null;h.ui.showImportModal(h.snapshot);assert.match(h.element('formativeSelectedTotal').textContent,/À compléter/);assert.match(h.element('formativeQuestionList').innerHTML,/À compléter/);
});
test('a late extension pull cannot reopen an import after navigating away',async()=>{
 const h=harness();h.context.state.currentAssignment.formativeId='f1';const pulling=h.ui.pullCurrentAssignment();const request=h.window.lastRequest;h.context.state.currentAssignment={id:'a2',groups:['102']};h.context.state.dashboardGroup='102';h.listeners['cardinal-group-changed']({detail:{group:'102'}});h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_EXTENSION_RESULT',requestId:request.requestId,result:{ok:true,payload:h.snapshot}}});await pulling;assert.equal(h.element('formativeImportDialog').open,false);assert.equal(h.calls.length,0);
});
test('new imports use the frozen current group and origin scale by default',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();assert.equal(h.calls[0].settings.reportCardEnabled,true);assert.equal(h.calls[0].settings.weight,null);assert.equal(h.calls[0].scaleMode,'origin');assert.equal(h.calls[0].destinationAssignmentId,'');assert.deepEqual(Array.from(h.calls[0].settings.groups),['101']);
});
test('incomplete existing dates stay missing in preview settings',async()=>{
 const h=harness();h.context.state.teacherAssignments[0].activityDate=null;h.ui.showImportModal(h.snapshot,'a1');await h.ui.confirmImport();assert.equal(h.calls[0].settings.activityDate,null);
});
test('a single known Formative link proposes its current-group destination without locking selection',()=>{
 const h=harness();h.context.state.teacherAssignments[0].formativeId='f1';h.ui.showImportModal(h.snapshot);assert.equal(h.element('formativeDestination').value,'a1');assert.equal(h.element('formativeDestination').disabled,false);assert.equal(h.element('formativeScaleMode').value,'hundred');
});
test('preview warnings expose changed links as escaped text before confirmation',async()=>{
 const h=harness();h.context.response.preview.warnings=['Le lien sera remplacé <script>'];h.ui.showImportModal(h.snapshot,'a1');await h.ui.confirmImport();assert.match(h.element('formativePreview').innerHTML,/Le lien sera remplacé &lt;script&gt;/);assert.doesNotMatch(h.element('formativePreview').innerHTML,/<script>/);
});

test('shared historical works cannot be selected or suggested as import destinations',()=>{
 const h=harness();h.context.state.teacherAssignments[0].groups=['101','102'];h.context.state.teacherAssignments[0].formativeId='f1';h.ui.showImportModal(h.snapshot);
 assert.equal(h.element('formativeDestination').value,'');
 assert.match(h.element('formativeDestination').innerHTML,/<option value="a1" disabled>.*Séparer les groupes/);
});

test('preview derives the modification count from add, replace and rescale totals',async()=>{
 const h=harness();delete h.context.response.preview.counts.modified;h.context.response.preview.counts.add=26;h.context.response.preview.counts.replace=0;
 h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();
 assert.match(h.element('formativePreview').innerHTML,/Toutes · 26 modifications/);
});

test('global import helper preserves native preview and confirmation labels',()=>{
 const h=harness();h.ui.showImportModal(h.snapshot);let apply;
 h.context.MutationObserver=class {constructor(fn){apply=fn;}observe(){}};
 h.context.requestAnimationFrame=fn=>fn();h.context.sessionStorage.getItem=()=>JSON.stringify({formativeId:'f1'});
 h.context.document.querySelectorAll=()=>[];
 h.context.document.querySelector=()=>({});
 h.element('formativeSummary').appendChild=()=>{};
 h.context.document.createElement=()=>({dataset:{}});
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../resultats/formative-global-v01.js'),'utf8'),h.context);
 apply();assert.equal(h.element('confirmFormativeImport').textContent,'Prévisualiser les notes');
});

test('Formative source group wins over a stale dashboard group with the same work title',async()=>{
 const h=harness();h.snapshot.groupCode='32';h.snapshot.sectionTitle='Groupe 32';
 h.context.state.dashboardGroup='31';h.context.state.detailGroup='31';
 h.context.state.teacherAssignments=[
  {id:'work31',title:'Examen',groups:['31'],formativeId:'f1',maxScore:30},
  {id:'work32',title:'Examen',groups:['32'],formativeId:'f1',maxScore:30}
 ];
 h.ui.showImportModal(h.snapshot);
 assert.equal(h.element('formativeDestination').value,'work32');
 assert.doesNotMatch(h.element('formativeDestination').innerHTML,/work31/);
 await h.ui.confirmImport();
 assert.equal(h.calls[0].destinationAssignmentId,'work32');
 assert.equal(h.calls[0].formative.groupCode,'32');
});

test('an explicitly linked work from another group cannot open or preview',async()=>{
 const h=harness();h.snapshot.groupCode='32';h.ui.showImportModal(h.snapshot,'a1');
 assert.equal(h.element('formativeImportDialog').open,false);
 await h.ui.confirmImport();assert.equal(h.calls.length,0);
 assert.match(h.notifications.flat().join(' '),/groupe/);
});

test('missing source group never falls back to the selected dashboard',()=>{
 const h=harness();delete h.snapshot.groupCode;h.ui.showImportModal(h.snapshot);
 assert.equal(h.element('formativeImportDialog').open,false);
 assert.match(h.notifications.flat().join(' '),/groupe/);
});

test('a destination changed to another group is rejected before any preview request',async()=>{
 const h=harness();h.ui.showImportModal(h.snapshot,'a1');
 h.context.state.teacherAssignments[0].groups=['102'];await h.ui.confirmImport();
 assert.equal(h.calls.length,0);assert.match(h.element('formativeImportWarning').textContent,/groupe/);
});

function pendingHarness() {
 const h=harness();Object.assign(h.context.state,{schoolYear:2026,schoolYearRevision:1,teacherDataYear:undefined,teacherAssignments:[]});
 h.context.sessionStorage.getItem=()=>JSON.stringify(h.snapshot);
 let finish;let reads=0;
 h.context.refreshTeacherData=()=>{reads++;return new Promise(resolve=>{finish=()=>{h.context.state.teacherAssignments=[{id:'fresh',title:'Travail chargé',groups:['101'],formativeId:'f1',maxScore:30}];resolve(true);};});};
 return Object.assign(h,{reads:()=>reads,finish:()=>finish()});
}

test('pending import waits for initial dashboard then one fresh catalog before opening',async()=>{
 const h=pendingHarness();await h.ui.tryShowPendingImport();
 assert.equal(h.element('formativeImportDialog').open,false);assert.equal(h.reads(),0);
 h.context.state.teacherDataYear=2026;
 const opening=h.ui.tryShowPendingImport();h.ui.tryShowPendingImport();h.ui.tryShowPendingImport();
 assert.equal(h.element('formativeImportDialog').open,false);assert.equal(h.reads(),1);
 h.finish();await opening;
 assert.equal(h.element('formativeDestination').value,'fresh');assert.equal(h.element('formativeImportDialog').open,true);
});

test('school year changes discard a late catalog and do not reopen the old import',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;
 const opening=h.ui.tryShowPendingImport();h.context.state.schoolYearRevision++;h.context.state.schoolYear=2025;
 h.finish();await opening;assert.equal(h.element('formativeImportDialog').open,false);
});

test('catalog failure never offers a misleading empty list or retries on every timer tick',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;let reads=0;
 h.context.refreshTeacherData=async()=>{reads++;throw new Error('Connexion interrompue');};
 await h.ui.tryShowPendingImport();await h.ui.tryShowPendingImport();await h.ui.tryShowPendingImport();
 assert.equal(reads,1);assert.equal(h.element('formativeImportDialog').open,false);
 assert.match(h.notifications.flat().join(' '),/Connexion interrompue/);
});

test('new work uses source group even when dashboard selection differs',async()=>{
 const h=harness();h.snapshot.groupCode='32';h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();
 assert.deepEqual(Array.from(h.calls[0].settings.groups),['32']);
});

test('ambiguous links and different Formative sections are never suggested automatically',()=>{
 const h=harness();h.snapshot.sectionId='section32';
 h.context.state.teacherAssignments=[{id:'a',groups:['101'],formativeId:'f1',formativeSectionId:'other'}, {id:'oldYear',groups:['101'],formativeId:'f1',schoolYear:2025}];
 h.context.state.schoolYear=2026;h.ui.showImportModal(h.snapshot);
 assert.equal(h.element('formativeDestination').value,'');assert.doesNotMatch(h.element('formativeDestination').innerHTML,/oldYear/);
 h.context.state.teacherAssignments=[{id:'a',groups:['101'],formativeId:'f1'}, {id:'b',groups:['101'],formativeId:'f1'}];h.ui.showImportModal(h.snapshot);
 assert.equal(h.element('formativeDestination').value,'');
});

test('logout during catalog refresh discards the pending dialog',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;const opening=h.ui.tryShowPendingImport();
 h.context.state.teacherToken='';h.finish();await opening;assert.equal(h.element('formativeImportDialog').open,false);
});

test('closing a prepared import does not reopen it on the polling timer',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;const opening=h.ui.tryShowPendingImport();h.finish();await opening;
 h.element('formativeImportDialog').close();await h.ui.tryShowPendingImport();
 assert.equal(h.element('formativeImportDialog').open,false);assert.equal(h.reads(),1);
});

test('an actually empty loaded catalog offers new work after the refresh completes',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;
 h.context.refreshTeacherData=async()=>true;await h.ui.tryShowPendingImport();
 assert.equal(h.element('formativeImportDialog').open,true);assert.equal(h.element('formativeDestination').value,'');
 assert.match(h.element('formativeDestination').innerHTML,/Créer un nouveau travail/);
});

test('a newer import arriving during catalog refresh replaces the old request',async()=>{
 const h=pendingHarness();h.context.state.teacherDataYear=2026;const opening=h.ui.tryShowPendingImport();
 h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_IMPORT_AVAILABLE',payload:{...h.snapshot,groupCode:'32'}}});
 h.finish();await opening;assert.equal(h.element('formativeImportDialog').open,false);
 const next=h.ui.tryShowPendingImport();h.finish();await next;
 assert.match(h.element('formativeSummary').innerHTML,/Destination : groupe 32/);assert.equal(h.reads(),2);
});


test('Formative confirmation refreshes all work cards before opening its saved work',async()=>{
 const h=harness();const events=[];h.context.refreshTeacherData=async o=>{events.push(['catalogue',o?.renderViews]);return true;};h.context.openAssignment=async id=>{events.push(['open',id]);};
 h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();h.context.response={ok:true,assignmentId:'new',importedCount:1};await h.ui.confirmImport();
 assert.deepEqual(events,[['catalogue',true],['open','new']]);
});
test('Formative committed import retries only catalogue read if refresh fails',async()=>{
 const h=harness();h.context.refreshTeacherData=async()=>{throw Error('network read failed')};h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();h.context.response={ok:true,assignmentId:'new',importedCount:1};await h.ui.confirmImport();
 assert.equal(h.element('formativeImportDialog').open,true);assert.match(h.element('confirmFormativeImport').textContent,/Actualiser/);assert.match(h.element('formativeImportState').textContent,/enregistr/);
 h.context.refreshTeacherData=async()=>true;await h.ui.confirmImport();assert.deepEqual(h.calls.map(c=>c.action),['formativePreview','formativeConfirm']);assert.deepEqual(h.opened,['new']);assert.equal(h.element('formativeImportDialog').open,false);
});
test('Formative refresh response cannot reopen work after changing group',async()=>{
 const h=harness();let finish;h.context.refreshTeacherData=()=>new Promise(r=>finish=r);h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();h.context.response={ok:true,assignmentId:'new',importedCount:1};const work=h.ui.confirmImport();await new Promise(setImmediate);
 h.context.state.dashboardGroup='102';h.listeners['cardinal-group-changed']();finish?.(true);await work;assert.deepEqual(h.opened,[]);
});
test('Formative committed import never confirms again on double click during reload',async()=>{
 const h=harness();let finish;h.context.refreshTeacherData=()=>new Promise(r=>finish=r);h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();h.context.response={ok:true,assignmentId:'new',importedCount:1};const work=h.ui.confirmImport();await new Promise(setImmediate);await h.ui.confirmImport();finish?.(true);await work;assert.equal(h.calls.filter(c=>c.action==='formativeConfirm').length,1);assert.deepEqual(h.opened,['new']);
});

test('late Formative confirmation never refreshes or opens in another login session',async()=>{
 const h=harness();let finish,reads=0;h.context.refreshTeacherData=async()=>{reads++;return true};h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();
 h.context.api=async(e,p)=>{h.calls.push(p);return new Promise(r=>finish=r)};const work=h.ui.confirmImport();await new Promise(setImmediate);h.context.state.teacherToken='other-session';finish({ok:true,assignmentId:'new',importedCount:1});await work;
 assert.equal(reads,0);assert.deepEqual(h.opened,[]);
});
test('a saved Formative work whose detail fails to open stays a successful import',async()=>{
 const h=harness();h.context.openAssignment=async()=>{throw Error('detail failed')};h.ui.showImportModal(h.snapshot);await h.ui.confirmImport();h.context.response={ok:true,assignmentId:'new',importedCount:1};await h.ui.confirmImport();await h.ui.confirmImport();
 assert.equal(h.calls.filter(c=>c.action==='formativeConfirm').length,1);assert.equal(h.element('formativeImportDialog').open,false);assert.match(h.notifications.flat().join(' '),/Import enregistré et liste actualisée/);
});

for(const [initial,fresh,expected,label] of [['',1,'1','source explicite récente'],[1,3,'blocage','conflit entre fichiers'],[null,null,'3','choix ponctuel conservé']]){
 test('relecture avant import Formative — '+label,async()=>{
  const h=harness();h.context.state.schoolYear=2026;
  const prior={...h.snapshot,term:initial};delete prior.hierarchy;
  h.context.api=async(e,p)=>p.action==='importTerm'?{term:2,year:2026}:h.context.response;
  h.ui.showImportModal(prior);await new Promise(setImmediate);
  if(!initial){
    assert.equal(h.element('formativeTerm').value,'2');
    h.element('formativeTerm').value='3';
    h.element('formativeTermOnce').checked=true;
  }
  const work=h.ui.confirmImport(),request=h.window.lastRequest;
  h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_EXTENSION_RESULT',requestId:request.requestId,result:{ok:true,payload:{...h.snapshot,term:fresh}}}});
  await work;await new Promise(setImmediate);
  if(expected==='blocage'){assert.match(h.element('formativeImportWarning').textContent,/contradictoires/);return;}
  assert.equal(h.element('formativeTerm').value,expected);
  assert.equal(h.element('formativeTerm').disabled,!!fresh);
  if(!fresh)assert.equal(h.element('formativeTermOnce').checked,true);
 });
}
test('Formative sans préférence exige un premier choix et protège une confirmation en cours',async()=>{
 const h=harness();h.context.state.schoolYear=2026;
 let done;
 h.context.api=async(e,p)=>{
   if(p.action==='importTerm')return {term:null,year:2026};
   if(p.action==='formativeConfirm')return new Promise(res=>done=res);
   h.calls.push(p);return h.context.response;
 };
 h.ui.showImportModal({...h.snapshot,term:null});await new Promise(setImmediate);
 await h.ui.confirmImport();assert.equal(h.calls.length,0);
 assert.match(h.element('formativeImportWarning').textContent,/étape/);
 h.element('formativeTerm').value='2';h.element('formativeTermOnce').checked=true;
 await h.ui.confirmImport();assert.equal(h.calls[0].termChoice.once,true);
 const waiting=h.ui.confirmImport();
 assert.equal(h.element('cancelFormativeImport').disabled,true);
 done({ok:true,assignmentId:'new',importedCount:2});await waiting;
 assert.equal(h.element('cancelFormativeImport').disabled,false);
});

test('la relecture ne rétablit pas une association écartée au profit de Créer',async()=>{
 const h=harness();h.context.state.schoolYear=2026;h.context.state.teacherAssignments[0].formativeId='f1';
 const old={...h.snapshot,term:null};delete old.hierarchy;
 h.context.api=async(e,p)=>{if(p.action==='importTerm')return {year:2026,term:2};h.calls.push(p);return {previewId:'new',preview:{...h.context.response.preview,importedTerm:3}}};
 h.ui.showImportModal(old);await new Promise(setImmediate);
 assert.equal(h.element('formativeDestination').value,'a1');
 h.element('formativeDestination').value='';h.ui.fillSettingsFromDestination();
 h.element('formativeTerm').value='3';h.element('formativeTermOnce').checked=true;
 const work=h.ui.confirmImport(),request=h.window.lastRequest;
 h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_EXTENSION_RESULT',requestId:request.requestId,result:{ok:true,payload:{...old,hierarchy:h.snapshot.hierarchy}}}});
 await work;await new Promise(setImmediate);await h.ui.confirmImport();
 assert.equal(h.element('formativeDestination').value,'');assert.equal(h.calls[0].destinationAssignmentId,'');
 assert.equal(h.calls[0].settings.term,3);assert.equal(h.calls[0].termChoice.once,true);
});

test('a new Formative work keeps an explicit No',async()=>{
 const h=harness();h.ui.showImportModal({...h.snapshot,reportCardEnabled:false});await h.ui.confirmImport();
 assert.equal(h.calls[0].settings.reportCardEnabled,false);
});

test('reloading an old Formative snapshot preserves false and the entered weight and rejects conflicting source values',async()=>{
 for(const [previous,fresh] of [[false,undefined],[undefined,undefined],[undefined,false],[false,true]]){
  const h=harness(),old={...h.snapshot,reportCardEnabled:previous};delete old.hierarchy;
  h.ui.showImportModal(old);h.element('formativeWeight').value='15';
  if(fresh!==false)h.element('formativeReportCard').checked=false;
  const work=h.ui.confirmImport();const request=h.window.lastRequest;
  h.listeners.message({source:h.window,origin:'http://local',data:{source:'cardinal-formative-extension',type:'FORMATIVE_EXTENSION_RESULT',requestId:request.requestId,result:{ok:true,payload:{...h.snapshot,reportCardEnabled:fresh}}}});await work;
  if(previous===false&&fresh===true){
    assert.match(h.element('formativeImportWarning').textContent,/contradictoire/);assert.equal(h.calls.length,0);
  }else{
    assert.equal(h.element('formativeReportCard').checked,false);
    assert.equal(Number(h.element('formativeWeight').value),15);
    await h.ui.confirmImport();assert.equal(h.calls[0].settings.reportCardEnabled,false);
    assert.equal(h.calls[0].settings.weight,15);
  }
 }
});
