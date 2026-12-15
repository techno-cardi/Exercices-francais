const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function harness(){
 const nodes=new Map(),listeners={},calls=[],opened=[];
 function el(id){if(!nodes.has(id))nodes.set(id,{id,innerHTML:'',textContent:'',disabled:false,open:false,value:'',dataset:{},addEventListener(t,f){this['on'+t]=f;},showModal(){this.open=true;},close(){this.open=false;this.onclose?.();}});return nodes.get(id);}
 const window={addEventListener(t,f){listeners[t]=f;},postMessage(m){this.sent=m;}};
 const state={teacherToken:'t',schoolYear:2026,extensionReady:true,extensionVersion:'1.3.24',dashboardGroup:'101',detailGroup:'101',navigationRevision:1,currentAssignment:{id:'old',groups:['101','102'],title:'Ancien'}};
 const context={window,state,document:{getElementById(id){return id==='gestionImportsDialog' ? nodes.get(id)||null : el(id);},createElement(){return el('gestionImportsDialog');},body:{appendChild(){}}},location:{origin:'https://local'},crypto:require('node:crypto').webcrypto,setTimeout(){return 1;},clearTimeout(){},TEACHER_ENDPOINT:'api',api:async(e,p)=>{if(p.action==='importTerm') return {term:2,year:2026};calls.push(p);const r=context.response;if(p.action==='mozaikPreview'&&p.selections&&r?.preview){
   r.preview.importedTerms=p.selections.map(item=>({id:item.activityId,term:item.onlyTerm||p.termChoice?.term}));
   r.preview.importedSettings=p.selections.map(item=>({id:item.activityId,term:item.onlyTerm||p.termChoice?.term,activityType:item.onlyType||'Évaluation',reportCardEnabled:item.onlyBulletin??p.defaults?.reportCardEnabled,weight:null}));
 }if(p.action==='mozaikPreview'&&r?.preview&&!('links' in r.preview)){const links=(r.preview.rows||[]).filter(row=>row.assignmentId).map(row=>({assignmentId:row.assignmentId,activityId:row.activityId,groupCode:'101',schoolYear:'2026',schoolId:'s',subjectId:'f',mozaikGroupId:'g'}));return {...r,preview:{...r.preview,links}}}return r;},refreshTeacherData:async()=>{},openAssignment:async id=>opened.push(id),notify(){}};
 const source=fs.readFileSync(path.join(__dirname,'../../resultats/gestion-imports.js'),'utf8').replace(/\}\)\(\);\s*$/,'window.testImports={submit,change};})();');
 vm.runInNewContext(source,context);
 return{context,window,state,el,listeners,calls,opened,ui:window.testImports};
}
function deliver(h,result){h.listeners.message({source:h.window,origin:'https://local',data:{source:'cardinal-mozaik-extension',type:'MOZAIK_EXTENSION_PLANNED_ACTIVITIES_RESULT',requestId:h.window.sent.requestId,result}});}
function snapshot(){return{ok:true,scope:{groupCode:'101',schoolYear:'2026',schoolId:'s',subjectId:'f',mozaikGroupId:'g'},activities:[],complete:true};}

test('destination chooser lists all selectable activities even with a different title and associates without grade writes',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];
 h.context.response={preview:{rows:[{activityId:'existing',title:'Titre différent',selectable:true,metadata:{term:1,maxScore:40}}]}};
 const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
 assert.match(h.el('gestionImportsContent').innerHTML,/Titre différent/);assert.equal(h.el('gestionImportsSubmit').disabled,true);
 h.ui.change({target:{dataset:{destination:'1'},value:'existing'}});
 h.context.api=async(e,p)=>{h.calls.push(p);return p.action==='mozaikPreview'?{previewId:'association',preview:{}}:{assignments:[]};};
 await h.ui.submit();assert.equal(await choosing,true);
 assert.deepEqual(h.calls.map(p=>p.action),['mozaikPreview','mozaikPreview','mozaikConfirm']);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].selections)),[{activityId:'existing',mode:'associate',assignmentId:'old'}]);
});

test('explicit create selection does not create a Gestion work or send notes',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];h.context.response={preview:{rows:[]}};
 const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
 h.ui.change({target:{dataset:{destination:'1'},value:'__create__'}});await h.ui.submit();
 assert.equal(await choosing,true);assert.deepEqual(h.calls.map(p=>p.action),['mozaikPreview']);
});

test('a linked work still offers another unlinked activity and creation while keeping its current destination selected',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];h.context.response={preview:{rows:[
  {activityId:'linked',title:'Actuellement lié',assignmentId:'old',status:'linked',selectable:false,metadata:{term:1,maxScore:40}},
  {activityId:'other',title:'Autre travail',status:'missing',selectable:true,metadata:{term:1,maxScore:40}},
  {activityId:'foreign',title:'Déjà associé ailleurs',assignmentId:'different',status:'linked',selectable:false,metadata:{term:1,maxScore:40}}
 ]}};
 const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
 const html=h.el('gestionImportsContent').innerHTML;
 assert.match(html,/Actuellement lié/);assert.match(html,/Autre travail/);assert.match(html,/Créer un nouveau travail/);assert.doesNotMatch(html,/Déjà associé ailleurs/);
 h.listeners['cardinal-group-changed']();assert.equal(await choosing,false);
});
test('changing the linked destination records only a choice and does not modify the association yet',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];h.context.response={preview:{rows:[
  {activityId:'linked',title:'Actuellement lié',assignmentId:'old',status:'linked',selectable:false,metadata:{}},
  {activityId:'other',title:'Autre travail',status:'missing',selectable:true,metadata:{}}
 ]}};
 const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
 h.ui.change({target:{dataset:{destination:'1'},value:'other'}});await h.ui.submit();
 assert.deepEqual(JSON.parse(JSON.stringify(await choosing)),{previousActivityId:'linked',activityId:'other'});
 assert.deepEqual(h.calls.map(p=>p.action),['mozaikPreview']);
});
test('requesting creation for a linked work defers creation and preserves the existing association',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];h.context.response={preview:{rows:[{activityId:'linked',title:'Actuellement lié',assignmentId:'old',status:'linked',selectable:false,metadata:{}}]}};
 const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
 h.ui.change({target:{dataset:{destination:'1'},value:'__create__'}});await h.ui.submit();
 assert.deepEqual(JSON.parse(JSON.stringify(await choosing)),{previousActivityId:'linked',activityId:null});
 assert.deepEqual(h.calls.map(p=>p.action),['mozaikPreview']);
});


test('destination chooser blocks incomplete catalogs and cancels without creating',async()=>{
 const h=harness();h.state.currentAssignment.groups=['101'];const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');
 deliver(h,{...snapshot(),complete:false});await new Promise(setImmediate);
 assert.equal(h.el('gestionImportsSubmit').disabled,true);assert.equal(h.calls.length,0);
 h.listeners['cardinal-group-changed']();assert.equal(await choosing,false);
});
test('missing or historically ambiguous existing links cannot silently select creation',async()=>{
 for(const link of [
  {assignmentId:'old',activityId:'lost',groupCode:'101',schoolYear:'2026',schoolId:'s',subjectId:'f',mozaikGroupId:'g'},
  {assignmentId:'old',activityId:'old-legacy',groupCode:'101',schoolYear:null,schoolId:null,subjectId:null,mozaikGroupId:null}
 ]){
  const h=harness();h.state.currentAssignment.groups=['101'];h.context.response={preview:{rows:[],links:[link]}};
  const choosing=h.window.CardinalGestionImports.chooseMozaikDestination('old');deliver(h,snapshot());await new Promise(setImmediate);
  assert.equal(h.el('gestionImportsSubmit').disabled,true);assert.match(h.el('gestionImportsError').textContent,/lien|introuvable/i);
  h.listeners['cardinal-group-changed']();assert.equal(await choosing,false);
 }
});
test('compact Mozaik list sorts missing first and bulk action selects only confirmed missing works',async()=>{
 const h=harness();h.context.response={preview:{rows:[
  {activityId:'linked',title:'Existing linked',status:'linked',selectable:false},
  {activityId:'similar',title:'Similar title',status:'already_exists',selectable:true,candidates:[{id:'a',title:'A'}]},
  {activityId:'missing',title:'Missing work',status:'missing',selectable:true}
 ]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;
 const html=h.el('gestionImportsContent').innerHTML;
 assert.match(html,/✅ Déjà importé/);assert.match(html,/✅ Déjà présent/);assert.match(html,/gestion-metadata-list/);
 assert.match(html,/1 travail manquant/);assert.doesNotMatch(html,/travails/);
 assert.ok(html.indexOf('Missing work')<html.indexOf('Existing linked'));
 assert.match(html,/Importer tous les manquants/);
 h.ui.change({target:{dataset:{activity:'similar'},value:'associate:a'}});
 h.ui.change({target:{dataset:{activity:'missing'},value:''}});
 h.context.response={previewId:'bulk',preview:{}};
 await h.el('gestionImportsAllMissing').onclick();
 const selections=h.calls.at(-1).selections;
 assert.deepEqual(JSON.parse(JSON.stringify(selections)),[{activityId:'missing',mode:'create'}]);
 assert.equal(h.calls.at(-1).action,'mozaikPreview');
 assert.equal(h.el('gestionImportsSubmit').textContent,'Confirmer l’import des travaux');
});
test('metadata import lists first, previews selected metadata, then confirms',async()=>{
 const h=harness();h.context.response={preview:{rows:[{activityId:'m',title:'<Titre>',status:'missing',selectable:true,metadata:{maxScore:null}}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;
 assert.equal(h.calls[0].action,'mozaikPreview');assert.equal(h.calls[0].selections,undefined);
 assert.match(h.el('gestionImportsContent').innerHTML,/&lt;Titre&gt;/);assert.match(h.el('gestionImportsContent').innerHTML,/À compléter/);
 h.context.response={previewId:'p',preview:{rows:[]}};await h.ui.submit();assert.equal(h.calls[1].action,'mozaikPreview');assert.equal(h.calls[1].selections[0].mode,'create');
 h.context.response={assignments:[{assignmentId:'new',groupCode:'101'}]};await h.ui.submit();assert.equal(h.calls[2].action,'mozaikConfirm');assert.equal(h.calls[2].previewId,'p');
});
test('ambiguous candidates never become an automatic selection',async()=>{
 const h=harness();h.context.response={preview:{rows:[{activityId:'m',title:'Même titre',status:'ambiguous',selectable:true,candidates:[{id:'a',title:'A'},{id:'b',title:'B'}]}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;await h.ui.submit();assert.equal(h.calls.length,1);
 h.ui.change({target:{dataset:{activity:'m'},value:'associate:b'}});h.context.response={previewId:'p',preview:{rows:[]}};await h.ui.submit();assert.equal(h.calls[1].selections[0].assignmentId,'b');
});
test('closing or switching groups rejects late extension responses',async()=>{
 const h=harness();const work=h.window.CardinalGestionImports.openMozaik();h.state.dashboardGroup='102';h.listeners['cardinal-group-changed']();deliver(h,snapshot());await work;assert.equal(h.calls.length,0);assert.equal(h.el('gestionImportsDialog').open,false);
});
test('split attribution must produce a new preview before confirmation',async()=>{
 const h=harness();h.context.response={previewId:'p',preview:{groups:[{groupCode:'101',resultCount:0,linkCount:0},{groupCode:'102',resultCount:1,linkCount:0}],unresolvedEmails:['x@x'],blockers:[],canConfirm:false}};
 await h.window.CardinalGestionImports.splitCurrent();assert.match(h.el('gestionImportsContent').innerHTML,/x@x/);
 h.ui.change({target:{dataset:{email:'x@x'},value:'102'}});h.context.response={previewId:'p2',preview:{groups:[],unresolvedEmails:[],blockers:[],canConfirm:true}};await h.ui.submit();assert.equal(h.calls[1].action,'splitPreview');assert.equal(h.calls[1].resultGroups['x@x'],'102');
 h.context.response={assignments:[]};await h.ui.submit();assert.equal(h.calls[2].action,'splitConfirm');assert.equal(h.calls[2].previewId,'p2');
});
test('old shared route requires an explicit live copy choice and does not navigate',async()=>{
 const h=harness();const choice=h.window.CardinalGestionImports.resolveOldWork({copies:[{assignmentId:'a',groupCode:'101'},{assignmentId:null,groupCode:'102'}]});
 await h.ui.submit();assert.equal(h.el('gestionImportsDialog').open,true);
 h.ui.change({target:{dataset:{copy:'1'},value:'a'}});await h.ui.submit();assert.equal(await choice,'a');assert.deepEqual(h.opened,[]);
});
test('incomplete metadata reads cannot prepare an import',async()=>{
 const h=harness();h.context.response={preview:{rows:[{activityId:'m',status:'missing',selectable:true,metadata:{}}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,{...snapshot(),complete:false});await work;
 assert.equal(h.el('gestionImportsSubmit').disabled,true);await h.ui.submit();assert.equal(h.calls.length,1);assert.match(h.el('gestionImportsContent').innerHTML,/Liste Mozaïk incomplète/);
});
test('late server preview cannot populate a modal after navigation',async()=>{
 const h=harness();let resolve;h.context.api=(e,p)=>{h.calls.push(p);return new Promise(r=>resolve=r);};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await Promise.resolve();
 h.state.dashboardGroup='102';h.listeners['cardinal-group-changed']();
 resolve({previewId:'late',preview:{rows:[{title:'Late title',status:'missing',selectable:true}]}});await work;
 assert.equal(h.el('gestionImportsDialog').open,false);assert.doesNotMatch(h.el('gestionImportsContent').innerHTML,/Late title/);
});
test('escape cancellation releases an old-route resolver with null',async()=>{
 const h=harness();const result=h.window.CardinalGestionImports.resolveOldWork({copies:[{assignmentId:'a',groupCode:'101'}]});h.el('gestionImportsDialog').oncancel();assert.equal(await result,null);
});

test('uncertain metadata confirmation retries the same stored operation',async()=>{
 const h=harness();h.context.response={preview:{rows:[{activityId:'m',title:'Essai',status:'missing',selectable:true,metadata:{maxScore:10}}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;
 h.context.response={previewId:'stable',preview:{}};await h.ui.submit();
 h.context.api=async(e,p)=>{h.calls.push(p);throw Error('Connexion interrompue');};
 await h.ui.submit();await h.ui.submit();
 assert.equal(h.calls.at(-1).action,'mozaikConfirm');assert.equal(h.calls.at(-1).previewId,'stable');
 assert.equal(h.calls.at(-2).previewId,'stable');
});


async function readyMetadataImport(){
 const h=harness();h.context.response={preview:{rows:[{activityId:'m',title:'Essai',status:'missing',selectable:true,metadata:{maxScore:10}}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;
 h.context.response={previewId:'prepared',preview:{}};await h.ui.submit();h.context.response={assignments:[{id:'new',groupCode:'101'}]};return h;
}
test('Mozaik metadata import refreshes the displayed cards after confirmation',async()=>{const h=await readyMetadataImport();const views=[];h.context.refreshTeacherData=async options=>{views.push(options?.renderViews);return true;};await h.ui.submit();assert.deepEqual(views,[true]);assert.equal(h.el('gestionImportsDialog').open,false);});
test('Mozaik committed metadata import retries only the view refresh',async()=>{const h=await readyMetadataImport();h.context.refreshTeacherData=async()=>{throw Error('failed read')};await h.ui.submit();assert.equal(h.el('gestionImportsDialog').open,true);assert.match(h.el('gestionImportsSubmit').textContent,/Actualiser/);h.context.refreshTeacherData=async()=>true;await h.ui.submit();assert.equal(h.calls.filter(c=>c.action==='mozaikConfirm').length,1);assert.equal(h.el('gestionImportsDialog').open,false);});
test('Mozaik abandoned refresh does not close a new group dialog',async()=>{const h=await readyMetadataImport();let finish;h.context.refreshTeacherData=()=>new Promise(r=>finish=r);const work=h.ui.submit();await new Promise(setImmediate);h.state.dashboardGroup='102';h.listeners['cardinal-group-changed']();finish(true);await work;assert.equal(h.opened.length,0);});

test('Mozaïk, étape de lot, exception et verrou de confirmation',async()=>{
 const h=harness();
 h.context.response={preview:{rows:[{activityId:'m',title:'Un',status:'missing',selectable:true,metadata:{}},{activityId:'n',title:'Deux',status:'missing',selectable:true,metadata:{term:1}},{activityId:'o',title:'Trois',status:'missing',selectable:true,metadata:{}}]}};
 const work=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await work;
 h.ui.change({target:{dataset:{batchTerm:''},value:'3'}});
 h.ui.change({target:{dataset:{onlyTerm:'m'},value:'2'}});
 let endPreview, endConfirm;
 h.context.api=async(e,p)=>{
   if(p.action==='mozaikPreview'){
     assert.equal(p.termChoice.term,'3');assert.equal(p.selections.find(s=>s.activityId==='m').onlyTerm,'2');
     return new Promise(res=>endPreview=res);
   }
   return new Promise(res=>endConfirm=res);
 };
 const busy=h.ui.submit();assert.equal(h.el('gestionImportsContent').inert,true);
 const terms=[{id:'m',term:2},{id:'n',term:1},{id:'o',term:3}];
 endPreview({previewId:'p',preview:{importedTerms:terms,importedSettings:terms.map(t=>({...t,reportCardEnabled:true,activityType:'Évaluation'}))}});await busy;
 const summary=h.el('gestionImportsContent').innerHTML;
 assert.match(summary,/Étape 3 retenue/);assert.match(summary,/étape 1/);assert.match(summary,/étape 2/);
 const next=h.ui.submit();assert.equal(h.el('gestionImportsCancel').disabled,true);
 endConfirm({assignments:[]});await next;
});

test('Mozaïk presents the effective defaults and keeps explicit No, type and term locked',async()=>{
 const h=harness();h.context.response={preview:{rows:[
  {activityId:'a',title:'First',status:'missing',selectable:true,metadata:{term:'1',reportCardEnabled:false,activityType:'Dictée'}},
  {activityId:'b',title:'Second',status:'missing',selectable:true,metadata:{term:null,reportCardEnabled:null,weight:null}}]}};
 const promise=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await promise;
 const html=h.el('gestionImportsContent').innerHTML;
 assert.match(html,/Étape 1 · Mozaïk/);assert.match(html,/Non · Mozaïk/);assert.match(html,/Dictée · Mozaïk/);
 assert.doesNotMatch(html,/data-only-(?:term|type|bulletin)="a"/);
 assert.match(html,/Étape 2 · lot/);assert.match(html,/Oui · lot/);assert.match(html,/Pondération à vérifier/);
 h.ui.change({target:{dataset:{batchTerm:''},value:'3'}});
 h.ui.change({target:{dataset:{batchBulletin:''},value:'no'}});
 const changed=h.el('gestionImportsContent').innerHTML;
 assert.match(changed,/Étape 3 · lot/);assert.match(changed,/Non · lot/);assert.match(changed,/Étape 1 · Mozaïk/);
});
test('bulk action retains exceptions, shows the final settings and blocks a stale server',async()=>{
 const h=harness();h.context.response={preview:{rows:[{activityId:'a',title:'New',status:'missing',selectable:true,metadata:{}}]}};
 const promise=h.window.CardinalGestionImports.openMozaik();deliver(h,snapshot());await promise;
 h.ui.change({target:{dataset:{onlyBulletin:'a'},value:'no'}});
 h.ui.change({target:{dataset:{onlyType:'a'},value:'Test'}});
 h.context.response={previewId:'p',preview:{}};
 await h.el('gestionImportsAllMissing').onclick();
 const request=h.calls.at(-1);
 assert.equal(request.defaults.reportCardEnabled,true);assert.equal(request.selections[0].onlyBulletin,false);
 assert.match(h.el('gestionImportsContent').innerHTML,/étape 2 · Test · Non porté au bulletin/);
 h.el('editBatchTerms').onclick();
 h.context.api=async()=>({previewId:'stale',preview:{importedTerms:[{id:'a',term:2}],importedSettings:[{id:'a',term:2,reportCardEnabled:true,activityType:'Test'}]}});
 await h.ui.submit();assert.match(h.el('gestionImportsError').textContent,/bulletin/);
 assert.equal(h.el('gestionImportsSubmit').textContent,'Prévisualiser');
});
