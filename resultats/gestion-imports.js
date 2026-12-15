(() => {
  'use strict';
  if (window.CardinalGestionImports) return;
  let session = null;
  const pending = new Map();
  let lastDestinationWeightInfo = null; // Only this chooser's current activity, never a reused group preference.
  const el = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
  function cleanup() {
    const old = session;
    session = null;
    for (const [id, item] of pending) {
      clearTimeout(item.timer); pending.delete(id); item.resolve(null);
    }
    old?.resolveCopy?.(null);
    old?.resolveDestination?.(false);
  }
  function close() { cleanup(); el('gestionImportsDialog')?.close(); }
  function valid(s) {
    return session === s && el('gestionImportsDialog')?.open && s.token === state.teacherToken &&
      s.group === String(state.dashboardGroup || '') && s.schoolYear === state.schoolYear && s.navigation === state.navigationRevision &&
      (!['split','destination'].includes(s.kind) || s.assignmentId === state.currentAssignment?.id);
  }
  function create(kind, title) {
    close();
    let dialog = el('gestionImportsDialog');
    if (!dialog) {
      dialog = document.createElement('dialog'); dialog.id = 'gestionImportsDialog';
      dialog.className = 'dialog formative-dialog';
      dialog.innerHTML = '<div class="dialog-head"><h2 id="gestionImportsTitle"></h2><button type="button" class="icon-btn" id="gestionImportsClose" aria-label="Fermer">×</button></div><div class="formative-dialog-body"><p id="gestionImportsScope" class="hint"></p><div id="gestionImportsContent"></div><p id="gestionImportsError" class="alert" role="alert"></p></div><div class="dialog-actions"><button type="button" class="btn btn-ghost" id="gestionImportsCancel">Annuler</button><button type="button" class="btn btn-primary" id="gestionImportsSubmit"></button></div>';
      document.body.appendChild(dialog);
      dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
      dialog.addEventListener('cancel', e=>{if(session?.confirming)e.preventDefault();else cleanup();});
      el('gestionImportsClose').onclick = close; el('gestionImportsCancel').onclick = close;
      el('gestionImportsSubmit').onclick = submit; el('gestionImportsContent').onchange = change;
      el('gestionImportsContent').oninput = e=>{if(e.target.dataset.onlyWeight!==undefined)change(e);};
    }
    session = {kind, schoolYear:state.schoolYear,group:String(state.dashboardGroup || ''), navigation:state.navigationRevision, token:state.teacherToken, busy:false, previewId:null, choices:new Map(), defaultBulletin:true, resultGroups:{}, unresolved:[]};
    el('gestionImportsContent').inert=false;
    el('gestionImportsCancel').disabled=el('gestionImportsClose').disabled=false;
    el('gestionImportsTitle').textContent = title;
    el('gestionImportsScope').textContent = `Groupe ${session.group}`;
    el('gestionImportsContent').textContent = 'Lecture en cours…';
    el('gestionImportsError').textContent = '';
    el('gestionImportsSubmit').textContent = 'Prévisualiser'; el('gestionImportsSubmit').disabled = true;
    dialog.showModal(); return session;
  }
  function error(s, value) { if (valid(s)) el('gestionImportsError').textContent = value?.message || String(value); }
  function request(s, action, data) { return api(TEACHER_ENDPOINT, {action, token:s.token,schoolYear:s.schoolYear, ...data}); }
  function invalidate(s) {
    s.previewId = null; el('gestionImportsError').textContent = '';
    el('gestionImportsSubmit').textContent = s.kind === 'copies' ? 'Ouvrir ce groupe' : 'Prévisualiser';
  }
  function change(event) {
    const s = session, node = event.target;
    if (!s || !valid(s) || s.busy || s.confirmedResult) return;
    if (s.kind === 'destination') {
      if (node.dataset.destination !== undefined) {
        s.destination = s.destinationOptions?.includes(node.value) ? node.value : '';
        s.previewId = null;
        el('gestionImportsSubmit').textContent = 'Continuer vers l’aperçu';
        updateButton(s);
      }
      return;
    }
    invalidate(s);
    if (node.dataset.batchTerm !== undefined) s.defaultTerm = node.value;
    else if (node.dataset.batchOnce !== undefined) s.once = node.checked;
    else if (node.dataset.batchBulletin !== undefined) s.defaultBulletin=node.value==='yes';
    else if (node.dataset.onlyBulletin !== undefined) {
      const item=s.choices.get(node.dataset.onlyBulletin);
      if(item?.mode==='create') item.onlyBulletin=node.value===''?null:node.value==='yes';
    } else if (node.dataset.onlyWeight !== undefined) {
      const item=s.choices.get(node.dataset.onlyWeight);
      if(item?.mode==='create')item.onlyWeight=node.value.trim();
      updateButton(s);
      return;
    } else if (node.dataset.onlyType !== undefined) {
      const item=s.choices.get(node.dataset.onlyType);
      if(item?.mode==='create') item.onlyType=node.value;
    } else if (node.dataset.onlyTerm !== undefined) {
      const item = s.choices.get(node.dataset.onlyTerm);
      if(item?.mode==='create') item.onlyTerm=node.value || null;
    } else if (node.dataset.activity !== undefined) {
      const id = node.dataset.activity, row = s.rows?.find(r => r.activityId === id);
      if (!row?.selectable) return;
      if (!node.value) s.choices.delete(id);
      else if (node.value === 'create') s.choices.set(id, {activityId:id, mode:'create'});
      else if (node.value.startsWith('associate:') && row.candidates?.some(c => c.id === node.value.slice(10))) s.choices.set(id, {activityId:id, mode:'associate', assignmentId:node.value.slice(10)});
    } else if (node.dataset.email !== undefined) {
      if (s.groups.includes(node.value)) s.resultGroups[node.dataset.email] = node.value;
      else delete s.resultGroups[node.dataset.email];
    } else if (node.dataset.formative !== undefined) s.formativeGroupCode = s.groups.includes(node.value) ? node.value : undefined;
    else if (node.dataset.copy !== undefined) s.selectedCopy = s.copies.find(c => c.assignmentId === node.value)?.assignmentId;
    if(s.kind==='mozaik' && node.dataset.batchOnce===undefined){
      const content=el('gestionImportsContent');
      const key=Object.keys(node.dataset)[0];
      const scroll=content.closest?.('.formative-dialog-body');
      const top=scroll?.scrollTop, listTop=content.querySelector?.('.gestion-metadata-list')?.scrollTop;
      metadataRows(s);
      const replacement=Array.from(content.querySelectorAll?.('select')||[]).find(n=>n.dataset[key]===node.dataset[key]);
      replacement?.focus({preventScroll:true});
      if(scroll)scroll.scrollTop=top;
      if(listTop)content.querySelector('.gestion-metadata-list').scrollTop=listTop;
    }
    updateButton(s);
  }
  function updateButton(s) {
    let ready = true;
    if (s.kind === 'mozaik') ready = s.complete === true && s.choices.size > 0;
    if (s.kind === 'split') ready = !s.unresolved.some(email => !s.resultGroups[email]) && (!s.formativeRequired || !!s.formativeGroupCode) && !s.hardBlocked;
    if (s.kind === 'copies') ready = !!s.selectedCopy;
    if (s.kind === 'destination') ready = s.complete === true && !!s.destination;
    el('gestionImportsSubmit').disabled = s.busy || !ready;
  }
  function bridge(s) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {pending.delete(requestId); reject(new Error('Le connecteur Mozaïk ne répond pas. Vérifie que l’extension Cardinal est active et Mozaïk connecté.'));}, 90000);
      pending.set(requestId, {resolve, reject, timer, session:s});
      window.postMessage({source:'cardinal-mozaik-console', type:'MOZAIK_EXTENSION_PLANNED_ACTIVITIES', requestId, groupCode:s.group}, location.origin);
    });
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== 'cardinal-mozaik-extension' || event.data.type !== 'MOZAIK_EXTENSION_PLANNED_ACTIVITIES_RESULT') return;
    const id = String(event.data.requestId || ''), item = pending.get(id);
    if (!item) return;
    pending.delete(id); clearTimeout(item.timer);
    item.resolve(valid(item.session) ? event.data.result : null);
  });
  window.addEventListener('cardinal-group-changed', close);
  const hasSourceTerm = row => String(row.metadata?.term ?? '').trim() !== '';
  const termOptions = (value,label) => '<option value="">'+label+'</option>'+[1,2,3].map(t =>
    '<option value="'+t+'"'+(Number(value)===t?' selected':'')+'>Étape '+t+'</option>').join('');
  function missingTerm(s){
    return s.rows.some(r=>s.choices.get(r.activityId)?.mode==='create' && !hasSourceTerm(r) && !s.choices.get(r.activityId).onlyTerm);
  }
  const types=['Évaluation','SAÉ','Dictée','Lecture','Test','Examen','Travail','Autre'];
  const bulletinLabel=value=>value===true?'Oui':value===false?'Non':'À vérifier';
  const bulletinOptions=value=>'<option value="yes"'+(value===true?' selected':'')+'>Oui</option><option value="no"'+(value===false?' selected':'')+'>Non</option>';
  const hasType=m=>String(m.activityType??'').trim()!=='';
  const hasBulletin=m=>m.reportCardEnabled!=null;
  function proposedSettings(s,row,choice){
    const m=row.metadata||{};
    return {
      term:hasSourceTerm(row)?m.term:(choice.onlyTerm||s.defaultTerm),
      reportCardEnabled:m.reportCardEnabled??choice.onlyBulletin??s.defaultBulletin,
      activityType:hasType(m)?m.activityType:(choice.onlyType||'Évaluation'),
      weight:String(m.weight??'').trim()!==''?m.weight:choice.onlyWeight
    };
  }
  function weightLabel(a){
    if(a.reportCardEnabled!==true)return '';
    const value=String(a.weight??'').trim();
    return value!==''&&Number(value)>=0&&Number(value)<=100 ? ' · '+esc(value.replace('.',','))+' %' :
      ' · <strong class="gestion-weight-warning">Pondération à vérifier</strong>';
  }
  function settingsLine(a){
    return 'Étape '+esc(a.term||'à choisir')+' · '+esc(a.activityType||'Type à vérifier')+' · '+(a.reportCardEnabled===false?'Non porté au bulletin':a.reportCardEnabled===true?'Porté au bulletin':'Bulletin à vérifier')+weightLabel(a);
  }
  function rowSettings(s,row,choice){
    const m=row.metadata||{},id=esc(row.activityId);
    if(choice?.mode!=='create'){
      const existing=row.candidates?.find(c=>c.id===choice?.assignmentId);
      return '<p class="hint">Mozaïk · '+settingsLine(m)+'</p>'+
        (existing?'<p><strong>Conservé dans Gestion</strong> · '+settingsLine(existing)+'</p>':'');
    }
    const a=proposedSettings(s,row,choice);
    const weight=a.reportCardEnabled!==true?'':String(m.weight??'').trim()!==''?
      '<p class="hint">Pondération Mozaïk'+weightLabel(a)+'</p>':
      '<label class="gestion-weight-entry">Pondération (%) <input class="input" inputmode="decimal" placeholder="Pondération à vérifier"  data-only-weight="'+id+'" value="'+esc(choice.onlyWeight??'')+'"><span class="hint">Facultatif · de 0 à 100</span></label>';
    const item=(label,content)=>'<div><span class="field-label">'+label+'</span>'+content+'</div>';
    const fromSource=value=>'<span class="gestion-source">'+esc(value)+' · Mozaïk</span>';
    return '<div class="gestion-import-fields">'+
      item('Étape',hasSourceTerm(row)?fromSource('Étape '+m.term):
        '<select class="select" aria-label="Étape pour ce travail seulement" data-only-term="'+id+'">'+termOptions(choice.onlyTerm,s.defaultTerm?'Étape '+s.defaultTerm+' · lot':'Choisir une étape…')+'</select>')+
      item('Type',hasType(m)?fromSource(m.activityType):
        '<select class="select" aria-label="Type de travail" data-only-type="'+id+'">'+types.map(t=>'<option'+(a.activityType===t?' selected':'')+'>'+t+'</option>').join('')+'</select>')+
      item('Porté au bulletin',hasBulletin(m)?fromSource(bulletinLabel(m.reportCardEnabled)):
        '<select class="select" aria-label="Porté au bulletin pour ce travail seulement" data-only-bulletin="'+id+'"><option value="">'+bulletinLabel(s.defaultBulletin)+' · lot</option>'+bulletinOptions(choice.onlyBulletin)+'</select>')+
      '</div>'+weight;
  }
  function metadataRows(s) {
    const labels = {linked:'✅ Déjà importé', already_exists:'✅ Déjà présent · association à vérifier', missing:'À importer', ambiguous:'Correspondance à vérifier'};
    const missing = s.rows.filter(row => row.status === 'missing' && row.selectable);
    const termPreference = s.rows.some(row=>row.selectable && !hasSourceTerm(row)) ?
      '<p><label>Étape <select class="select" data-batch-term>'+termOptions(s.defaultTerm,'Choisir une étape…')+'</select></label> '+
      '<label><input type="checkbox" data-batch-once'+(s.once?' checked':'')+'> Pour cet import seulement</label></p>' : '';
    const bulletinPreference=s.rows.some(row=>row.selectable&&!hasBulletin(row.metadata||{}))?
      '<p><label>Porté au bulletin <select class="select" data-batch-bulletin>'+bulletinOptions(s.defaultBulletin)+'</select></label></p>':'';
    const preference=(termPreference||bulletinPreference)?
      '<section class="gestion-import-defaults"><h3>Si Mozaïk ne précise rien</h3><div class="gestion-batch-fields">'+termPreference+bulletinPreference+'</div>'+
      '<span class="hint">Les valeurs déjà indiquées sont conservées. Tu peux ajuster chaque proposition par travail.</span></section>':'';
    const rank = row => row.status === 'missing' ? 0 : row.status === 'linked' ? 2 : 1;
    const rows = [...s.rows].sort((a,b) => rank(a)-rank(b));
    el('gestionImportsContent').innerHTML = preference + `<p>${missing.length} ${missing.length === 1 ? 'travail manquant' : 'travaux manquants'}. Import des paramètres uniquement, sans notes.</p><button type="button" class="btn btn-ghost" id="gestionImportsAllMissing"${!s.complete || !missing.length ? ' disabled' : ''}>Importer tous les manquants (${missing.length})</button>` +
      (s.complete ? '' : '<p class="alert">Liste Mozaïk incomplète : import bloqué. Ferme puis recharge la liste.</p>') +
      '<div class="gestion-metadata-list">' + (rows.length ? rows.map(row => {
        const m = row.metadata || {}, selected = s.choices.get(row.activityId);
        const label = row.status === 'ambiguous' && row.candidates?.length === 1 ? '✅ Déjà présent · association à vérifier' : labels[row.status] || row.status;
        return `<section class="formative-section"><h3>${esc(row.title || 'Sans titre')}</h3><p>${esc(label)} · ${m.maxScore == null || Number(m.maxScore) <= 0 ? 'À compléter' : esc(m.maxScore) + ' points'} · ${esc(m.activityDate || 'Date absente')}</p>` +
          (row.selectable ? `<label>Action <select class="select" data-activity="${esc(row.activityId)}"><option value="">Ne pas importer</option><option value="create"${selected?.mode === 'create' ? ' selected' : ''}>Créer un nouveau travail</option>${(row.candidates || []).map(c => `<option value="associate:${esc(c.id)}"${selected?.assignmentId === c.id ? ' selected' : ''}>Associer : ${esc(c.title)} · ${esc(c.activityDate || 'sans date')} · étape ${esc(c.term ?? '—')} · ${esc(c.maxScore ?? '—')} points</option>`).join('')}</select></label>` +
            rowSettings(s,row,selected) : rowSettings(s,row,null)+'<p>Association existante à conserver ou à vérifier dans le travail.</p>') + '</section>';
      }).join('') : '<p>Aucun travail Mozaïk dans cette portée.</p>') + '</div>';
    el('gestionImportsAllMissing').onclick = async () => {
      if (!valid(s) || s.busy || !s.complete || !missing.length) return;
      invalidate(s);
      const previous = s.choices;
      s.choices = new Map(missing.map(row=>[row.activityId, {activityId:row.activityId, mode:'create',onlyTerm:previous.get(row.activityId)?.onlyTerm,onlyBulletin:previous.get(row.activityId)?.onlyBulletin,onlyType:previous.get(row.activityId)?.onlyType,onlyWeight:previous.get(row.activityId)?.onlyWeight}]));
      metadataRows(s); updateButton(s); await submit();
    };
  }
  async function openMozaik() {
    const s = create('mozaik', 'Importer des travaux Mozaïk'); s.busy = true;
    try {
      const version=String(state.extensionVersion || '').split('.').map(Number);
      if (!state.extensionReady || (version[0] || 0)<1 || version[0]===1 && ((version[1] || 0)<3 || version[1]===3 && (version[2] || 0)<24)) throw new Error('Active Cardinal 1.3.24 pour lire les travaux Mozaïk, puis réessaie.');
      const result = await bridge(s); if (!valid(s) || !result) return;
      if (result.ok !== true) throw new Error(result.message || 'Lecture Mozaïk impossible.');
      if (String(result.scope?.groupCode || '') !== s.group) throw new Error('La réponse Mozaïk appartient à un autre groupe.');
      s.scope = result.scope; s.activities = result.activities; s.complete = result.complete === true;
      const response = await request(s, 'mozaikPreview', {scope:s.scope, activities:s.activities, complete:s.complete});
      if (!valid(s)) return;
      s.rows = response.preview?.rows || [];
      if (s.rows.some(r=>r.selectable && !hasSourceTerm(r))) {
        try {
          const t = await request(s,'importTerm',{});
          if(Number(t.year)===Number(s.schoolYear) && [1,2,3].includes(t.term)) s.defaultTerm=t.term;
        } catch { /* choix manuel disponible */ }
        if (!valid(s)) return;
      }
      for (const row of s.rows) if (row.status === 'missing' && row.selectable) s.choices.set(row.activityId, {activityId:row.activityId, mode:'create'});
      el('gestionImportsScope').textContent = `Groupe ${s.group} · Année ${s.scope.schoolYear} · Matière ${s.scope.subjectId}`;
      metadataRows(s);
    } catch (e) {error(s, e);} finally {if (valid(s)) {s.busy = false; updateButton(s);}}
  }
  const blockerLabels = {unresolved_formative_group:'Choisis le groupe historique de l’association Formative.', unresolved_link_group:'Un lien Mozaïk sans groupe doit être vérifié.', unresolved_legacy_mozaik_link:'Un ancien lien Mozaïk doit être vérifié.', split_active_sync_job:'Un envoi Mozaïk est encore actif.', split_unhandled_dependency:'Une référence historique doit être vérifiée.'};
  function splitRows(s, preview) {
    s.groups = (preview.groups || []).map(g => String(g.groupCode));
    // Keep resolved choices visible so the teacher can correct an attribution before confirming.
    s.unresolved = [...new Set([...s.unresolved, ...(preview.unresolvedEmails || [])])];
    s.formativeRequired = (preview.blockers || []).includes('unresolved_formative_group') || !!s.formativeGroupCode;
    s.hardBlocked = (preview.blockers || []).some(b => b !== 'unresolved_formative_group');
    const options = selected => '<option value="">Choisir le groupe historique</option>' + s.groups.map(g => `<option value="${esc(g)}"${selected === g ? ' selected' : ''}>Groupe ${esc(g)}</option>`).join('');
    el('gestionImportsContent').innerHTML = '<p>Chaque groupe recevra un travail indépendant. Vérifie le groupe historique des notes et associations avant de confirmer.</p>' +
      '<ul>' + (preview.groups || []).map(g => `<li>Groupe ${esc(g.groupCode)} : ${esc(g.resultCount)} notes, ${esc(g.linkCount)} liens Mozaïk</li>`).join('') + '</ul>' +
      s.unresolved.map(email => `<label class="field-label">${esc(email)}<select class="select" data-email="${esc(email)}">${options(s.resultGroups[email])}</select></label>`).join('') +
      (s.formativeRequired ? `<label class="field-label">Association Formative<select class="select" data-formative="1">${options(s.formativeGroupCode)}</select></label>` : '') +
      (preview.blockers || []).map(b => `<p class="alert">${esc(blockerLabels[b] || 'Une référence historique nécessite une vérification avant la séparation : ' + b)}</p>`).join('');
  }
  async function prepareSplit(s) {
    const response = await request(s, 'splitPreview', {assignmentId:s.assignmentId, resultGroups:s.resultGroups, ...(s.formativeGroupCode ? {formativeGroupCode:s.formativeGroupCode} : {})});
    if (!valid(s)) return;
    splitRows(s, response.preview || {});
    s.previewId = response.preview?.canConfirm === true ? response.previewId : null;
    el('gestionImportsSubmit').textContent = s.previewId ? 'Confirmer la séparation' : 'Prévisualiser les attributions';
  }
  async function splitCurrent() {
    const a = state.currentAssignment;
    if (!a?.id || !Array.isArray(a.groups) || a.groups.length < 2) return;
    const s = create('split', 'Séparer cet ancien travail partagé'); s.assignmentId = a.id; s.busy = true;
    try {await prepareSplit(s);} catch (e) {error(s, e);} finally {if (valid(s)) {s.busy = false; updateButton(s);}}
  }
  function resolveOldWork(response) {
    const s = create('copies', 'Choisir le groupe du travail');
    s.copies = (response.copies || []).filter(c => c.assignmentId && c.groupCode);
    el('gestionImportsContent').innerHTML = '<p>Ce travail a été séparé. Choisis la copie à ouvrir.</p><label>Groupe<select class="select" data-copy="1"><option value="">Choisir un groupe</option>' + s.copies.map(c => `<option value="${esc(c.assignmentId)}">Groupe ${esc(c.groupCode)}</option>`).join('') + '</select></label>';
    el('gestionImportsSubmit').textContent = 'Ouvrir ce groupe'; updateButton(s);
    return new Promise(resolve => {s.resolveCopy = resolve;});
  }
  async function submit() {
    const s = session; if (!s || !valid(s) || s.busy || el('gestionImportsSubmit').disabled) return;
    if (s.kind === 'copies') {const resolve = s.resolveCopy; s.resolveCopy = null; const id = s.selectedCopy; close(); resolve?.(id); return;}
    s.busy = true; updateButton(s); el('gestionImportsError').textContent = '';
    if (s.kind==='mozaik') {
      s.confirming=!!s.previewId;
      el('gestionImportsContent').inert=true;
      el('gestionImportsCancel').disabled=el('gestionImportsClose').disabled=s.confirming;
    }
    try {
      if (s.kind === 'destination') {
        const picked = (s.rows || []).find(row => String(row.activityId) === String(s.destination));
        const metadata = picked?.metadata || {};
        lastDestinationWeightInfo = {
          assignmentId: String(s.assignmentId || ''),
          groupCode: String(s.group || ''),
          activityId: s.destination === '__create__' ? null : String(s.destination || ''),
          isNew: s.destination === '__create__',
          term: metadata.term ?? null,
          weight: metadata.weight ?? null,
          maxScore: metadata.maxScore ?? null,
          reportCardEnabled: metadata.reportCardEnabled ?? null,
          capturedAt: Date.now()
        };
        if (s.linkedActivity && s.destination !== s.linkedActivity) {
          const chosen={previousActivityId:s.linkedActivity,activityId:s.destination==='__create__' ? null : s.destination};
          const resolve=s.resolveDestination; s.resolveDestination=null; close(); resolve?.(chosen); return;
        }
        if (s.destination !== '__create__' && s.destination !== s.linkedActivity) {
          if (!s.previewId) {
            const response = await request(s, 'mozaikPreview', {scope:s.scope,activities:s.activities,complete:s.complete,selections:[{activityId:s.destination,mode:'associate',assignmentId:s.assignmentId}]});
            if (!valid(s)) return;
            if (!response.previewId) throw new Error('La destination n’a pas pu être vérifiée. Recharge la liste.');
            s.previewId = response.previewId;
          }
          // Store only the chosen association. The subsequent native preview still precedes all grade writes.
          await request(s, 'mozaikConfirm', {previewId:s.previewId});
          if (!valid(s)) return;
        }
        const resolve = s.resolveDestination; s.resolveDestination = null;
        close(); resolve?.(true); return;
      }
      if (!s.previewId) {
        if (s.kind === 'split') await prepareSplit(s);
        else {
          if (missingTerm(s) && !s.defaultTerm) throw new Error('Choisis une étape pour les nouveaux travaux.');
          const termChoice={term:s.defaultTerm||null,once:!!s.once};
          const response = await request(s, 'mozaikPreview', {scope:s.scope, activities:s.activities, complete:s.complete, termChoice, defaults:{reportCardEnabled:s.defaultBulletin}, selections:Array.from(s.choices.values())});
          if (!valid(s)) return;
          const terms=new Map((response.preview?.importedTerms||[]).map(item=>[item.id,item.term]));
          const settings=new Map((response.preview?.importedSettings||[]).map(item=>[item.id,item]));
          for(const row of s.rows){
            const selected=s.choices.get(row.activityId);
            if(selected?.mode!=='create')continue;
            const expected=proposedSettings(s,row,selected),actual=settings.get(row.activityId);
            if (Number(terms.get(row.activityId))!==Number(expected.term) || Number(actual?.term)!==Number(expected.term))
              throw new Error('Étape non confirmée par le serveur. Actualise Gestion.');
            const raw=String(expected.weight??'').trim().replace(',','.');
            if(expected.reportCardEnabled===true && (raw===''?actual.weight!=null:actual.weight==null || Number(raw)!==Number(actual.weight)))
              throw new Error('Pondération non confirmée par le serveur. Vérifie ce travail.');
            if (actual.reportCardEnabled!==expected.reportCardEnabled || actual.activityType!==expected.activityType)
              throw new Error('Type ou portée au bulletin non confirmé. Actualise Gestion avant de poursuivre.');
          }
          s.previewId = response.previewId;
          if (!s.previewId) throw new Error('Aucune modification à confirmer. Recharge la liste.');
          el('gestionImportsContent').innerHTML = '<p>'+s.choices.size+(s.choices.size===1?' travail sélectionné':' travaux sélectionnés')+' pour le groupe '+esc(s.group)+'.</p><ul>' +
            Array.from(s.choices.values()).map(choice=>{
              const item=settings.get(choice.activityId);
              const action=choice.mode==='create'?'Nouveau travail non publié':'Association · paramètres et notes de Gestion conservés';
              return '<li><strong>'+esc(s.rows.find(r=>r.activityId===choice.activityId)?.title)+'</strong> · '+action+
                (item?'<br>'+settingsLine(item).replace(/^Étape/,'étape'):'')+'</li>';
            }).join('')+'</ul><p>Aucune note importée. Aucun changement dans Mozaïk.</p>';
          el('gestionImportsContent').innerHTML += missingTerm(s) && !s.once ?
            '<p>Étape '+esc(s.defaultTerm)+' retenue pour tous tes groupes après confirmation.</p>' : '<p>Préférence inchangée.</p>';
          el('gestionImportsContent').innerHTML += '<button type="button" class="btn btn-ghost" id="editBatchTerms">Modifier avant de confirmer</button>';
          el('editBatchTerms').onclick=()=>{if(valid(s)&&!s.busy&&!s.confirmedResult){invalidate(s);metadataRows(s);updateButton(s);}};
          el('gestionImportsSubmit').textContent = 'Confirmer l’import des travaux';
        }
      } else {
        // Keep the successful receipt if only the subsequent catalogue read fails.
        // Retrying then performs a read, never another metadata/grade confirmation.
        const result = s.confirmedResult || await request(s, s.kind === 'split' ? 'splitConfirm' : 'mozaikConfirm', {previewId:s.previewId});
        if (!valid(s)) return;
        s.confirmedResult = result;
        const refreshed = await refreshTeacherData({renderViews:true});
        if (!valid(s)) return;
        if (refreshed === false) throw new Error('Le chargement de la liste a été interrompu.');
        const copies = (result.assignments || []).map(copy => ({...copy, assignmentId:copy.assignmentId || copy.id}));
        close();
        if (s.kind === 'split' && copies.length) {const id = await resolveOldWork({copies}); if (id) await openAssignment(id);}
        else if (typeof notify === 'function') notify('Travaux Mozaïk importés.');
      }
    } catch (e) {if (valid(s)) {
      if (s.confirmedResult) {
        error(s, new Error('Import enregistré, mais la liste n’a pas pu être actualisée. Réessaie l’actualisation : aucun travail ne sera recréé. ' + (e?.message || e)));
        el('gestionImportsSubmit').textContent = 'Actualiser la liste';
      } else error(s, e);
    }}
    finally {if (valid(s)) {
      s.busy = false; s.confirming=false;
      el('gestionImportsContent').inert=!!s.confirmedResult;
      el('gestionImportsCancel').disabled=el('gestionImportsClose').disabled=false;
      updateButton(s);
    }}
  }
  async function loadDestination(s) {
    s.busy = true;
    try {
      const result = await bridge(s); if (!valid(s) || !result) return;
      if (result.ok !== true || result.complete !== true) throw new Error(result.message || 'Liste Mozaïk incomplète : aucune création ni publication. Réessaie la lecture.');
      if (String(result.scope?.groupCode || '') !== s.group) throw new Error('La liste Mozaïk appartient à un autre groupe.');
      s.scope=result.scope; s.activities=result.activities; s.complete=true;
      const response=await request(s,'mozaikPreview',{scope:s.scope,activities:s.activities,complete:true});
      if (!valid(s)) return;
      s.rows=response.preview?.rows || [];
      if(!Array.isArray(response.preview?.links)) throw new Error('Impossible de vérifier les associations Mozaïk. Actualise Gestion des notes.');
      const actualLinks=response.preview.links.filter(link=>link.assignmentId===s.assignmentId && String(link.groupCode)===s.group);
      if(actualLinks.length>1) throw new Error('Plusieurs associations Mozaïk existent pour ce travail. Vérifie ses liens avant l’envoi.');
      const actual=actualLinks[0];
      if(actual && ['schoolYear','schoolId','subjectId','mozaikGroupId'].some(key=>!actual[key] || String(actual[key])!==String(s.scope[key])))
        throw new Error('Le lien Mozaïk existant doit être vérifié pour ce groupe et cette année avant un nouvel envoi.');
      const linked=s.rows.filter(row=>row.assignmentId===s.assignmentId);
      if (linked.length>1) throw new Error('Plusieurs associations Mozaïk existent pour ce travail. Vérifie ses liens avant l’envoi.');
      if(actual && (linked.length!==1 || String(linked[0].activityId)!==String(actual.activityId)))
        throw new Error('Le travail Mozaïk lié est introuvable dans la liste de ce groupe. Vérifie cette association avant de continuer.');
      if(!actual && linked.length) throw new Error('Les associations Mozaïk ont changé. Actualise la liste avant de continuer.');
      s.linkedActivity=linked[0]?.activityId || '';
      const available=s.rows.filter(row=>row.selectable || row.activityId===s.linkedActivity);
      s.destinationOptions=available.map(row=>row.activityId);
      s.destinationOptions.push('__create__');
      s.destination=s.linkedActivity;
      const ordered=[...available].sort((a,b)=>String(b.metadata?.activityDate||'').localeCompare(String(a.metadata?.activityDate||'')) || String(a.title).localeCompare(String(b.title),'fr',{numeric:true}));
      el('gestionImportsScope').textContent=`Groupe ${s.group} · ${state.currentAssignment.title} · Année ${s.scope.schoolYear}`;
      el('gestionImportsContent').innerHTML='<p>Choisis le travail qui recevra les notes. Son titre peut être différent de celui dans Gestion.</p><label class="field-label" for="mozaikDestination">Travail dans Mozaïk</label><select id="mozaikDestination" class="select" data-destination="1">'+
        (linked.length?'':'<option value="">Choisir un travail…</option>')+ordered.map(row=>`<option value="${esc(row.activityId)}"${row.activityId===s.destination?' selected':''}>${esc(row.title)} · ${esc(row.metadata?.activityDate||'Date à compléter')} · Étape ${esc(row.metadata?.term??'—')} · ${esc(row.metadata?.maxScore??'—')} points · Bulletin ${bulletinLabel(row.metadata?.reportCardEnabled)}</option>`).join('')+
        '<option value="__create__">＋ Créer un nouveau travail dans Mozaïk</option></select><p class="muted">'+(linked.length?'Association existante retrouvée. ':'')+'L’aperçu suivant montrera les changements de paramètres et de notes avant leur envoi.</p>';
      el('gestionImportsSubmit').textContent='Continuer vers l’aperçu';
    } catch(e) {error(s,e);} finally {if(valid(s)){s.busy=false;updateButton(s);}}
  }
  function chooseMozaikDestination(assignmentId) {
    lastDestinationWeightInfo = null;
    if (state.currentAssignment?.id !== assignmentId || state.currentAssignment.groups?.length !== 1 || String(state.currentAssignment.groups[0]) !== String(state.detailGroup || state.dashboardGroup)) return Promise.reject(new Error('Choisis un travail indépendant du bon groupe.'));
    const s=create('destination','Destination dans Mozaïk');s.assignmentId=assignmentId;
    const promise=new Promise(resolve=>{s.resolveDestination=resolve;});
    loadDestination(s);
    return promise;
  }
  window.CardinalGestionImports = {openMozaik, splitCurrent, resolveOldWork, chooseMozaikDestination, getLastDestinationWeightInfo: () => lastDestinationWeightInfo};
  if (el('importMozaikWorks')) el('importMozaikWorks').onclick = openMozaik;
  if (el('splitAssignmentBtn')) el('splitAssignmentBtn').onclick = splitCurrent;
})();
