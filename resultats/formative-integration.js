(() => {
  if (window.__cardinalFormativeIntegrationV08) return;
  window.__cardinalFormativeIntegrationV08 = true;

  const PAGE_SOURCE = 'cardinal-formative-console';
  const EXT_SOURCE = 'cardinal-formative-extension';
  const pending = new Map();
  let formativeReady = false;
  let currentImport = null;
  let lockedDestinationId = '';
  let lastIncomingKey = '';
  let importRevision = 0;
  let preparedPreview = null;
  let confirmedImport = null;
  let frozenGroup = '';
  let frozenYear = null;
  let termOwner = '', proposedTerm = '', termApplied = false;
  function sourceTerm() { return String(currentImport?.term ?? '').trim(); }
  function setTermMode(existing) {
    const select = document.getElementById('formativeTerm');
    const once = document.getElementById('formativeTermOnce');
    const explicit = sourceTerm();
    const locked = !!existing || !!explicit;
    select.disabled = locked;
    once.disabled = locked;
    once.parentElement.hidden = locked;
    if (!existing && explicit) select.value = explicit;
    document.getElementById('formativeTermInfo').textContent = existing ? 'Étape du travail conservée.'
      : explicit ? 'Étape fournie par la source.' : 'Proposée pour tous tes groupes après confirmation.';
  }
  async function suggestTerm(payload) {
    const owner = termOwner, year = frozenYear;
    try {
      const r = await api(TEACHER_ENDPOINT,{action:'importTerm',token:owner,schoolYear:year});
      if (payload !== currentImport || state.teacherToken !== owner || year !== state.schoolYear || Number(r.year)!==Number(year)) return;
      proposedTerm = [1,2,3].includes(r.term) ? String(r.term) : '';
      const select = document.getElementById('formativeTerm');
      if (!select.disabled && !termApplied && !select.value && !preparedPreview) select.value=proposedTerm;
    } catch { /* Le champ vide impose un choix manuel. */ }
  }
  let importBusy = false;
  let confirmingTerm = false;
  function lockImport(working, confirming=false) {
    confirmingTerm = confirming;
    for(const id of ['closeFormativeDialog','cancelFormativeImport']) document.getElementById(id).disabled = confirming;
    const body = document.getElementById('formativeImportDialog')?.querySelector?.('.formative-dialog-body');
    if (body) body.inert = working || !!confirmedImport;
  }
  let pendingCatalogBusy = false;
  let pendingCatalogPayload = null;
  const excludedEmails = new Set();

  function importableQuestions(snapshot) {
    const questions=snapshot.questions || [];
    const parents=new Set([...questions,...(snapshot.hierarchy || [])].map(q=>String(q.parentId || '')).filter(Boolean));
    return questions.filter(q=>!parents.has(String(q.id)));
  }

  function escF(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
  }
  function normF(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  }
  function shortTitle(text, max = 92) {
    const s = String(text || '').replace(/\s+/g,' ').trim();
    return s.length > max ? s.slice(0,max-1).trim() + '…' : s;
  }
  function formativeRequest(action, payload = {}) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('Le connecteur Formative a expiré. Vérifie que Formative est ouvert et connecté.'));
      }, 180000);
      pending.set(requestId, { resolve, reject, timer });
      window.postMessage({ source: PAGE_SOURCE, type: 'FORMATIVE_EXTENSION_REQUEST', requestId, action, payload }, location.origin);
    });
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== EXT_SOURCE) return;
    const data = event.data;
    if (data.type === 'FORMATIVE_EXTENSION_READY') {
      formativeReady = true;
      renderFormativeCard();
      return;
    }
    if (data.type === 'FORMATIVE_EXTENSION_RESULT') {
      const p = pending.get(String(data.requestId || ''));
      if (!p) return;
      pending.delete(String(data.requestId || ''));
      clearTimeout(p.timer);
      p.resolve(data.result || { ok:false, message:'Aucune réponse du connecteur Formative.' });
      return;
    }
    if (data.type === 'FORMATIVE_IMPORT_AVAILABLE' && data.payload?.formativeId) {
      const key = `${data.payload.formativeId}|${data.payload.assignmentId}|${data.payload.sectionId}`;
      if (document.getElementById('formativeImportDialog')?.open) {
        invalidatePreview();
        document.getElementById('formativeImportDialog').close();
      }
      confirmedImport = null;
      currentImport = data.payload;
      pendingCatalogPayload = null;
      sessionStorage.setItem('pending_formative_import', JSON.stringify(data.payload));
      if (key !== lastIncomingKey || !document.getElementById('formativeImportDialog')?.open) {
        lastIncomingKey = key;
        tryShowPendingImport();
      }
    }
  });

  function ensureUi() {
    if (!document.getElementById('formativeCard')) {
      const card = document.createElement('div');
      card.id = 'formativeCard';
      card.className = 'card formative-card hidden';
      card.innerHTML = `
        <div class="formative-card-main">
          <div class="eyebrow">Formative</div>
          <h3 id="formativeCardTitle">Aucun lien Formative</h3>
          <p id="formativeCardMeta" class="muted">Associe ce travail à une question Formative pour importer ou renvoyer les notes.</p>
        </div>
        <div class="formative-card-actions">
          <button id="formativeAssociateBtn" class="btn btn-ghost" type="button">Associer à Formative ouvert</button>
          <button id="formativePullBtn" class="btn btn-ghost hidden" type="button">Importer depuis Formative</button>
          <button id="formativePushBtn" class="btn btn-primary hidden" type="button">Envoyer vers Formative</button>
        </div>`;
      const gradeCard = document.querySelector('#assignmentDetail .grade-card');
      gradeCard?.parentNode?.insertBefore(card, gradeCard);

      card.querySelector('#formativeAssociateBtn').onclick = associateCurrentAssignment;
      card.querySelector('#formativePullBtn').onclick = pullCurrentAssignment;
      card.querySelector('#formativePushBtn').onclick = pushCurrentAssignment;
    }

    if (!document.getElementById('formativeImportDialog')) {
      const dialog = document.createElement('dialog');
      dialog.id = 'formativeImportDialog';
      dialog.className = 'dialog formative-dialog';
      dialog.dataset.cardinalNativeDestinationV2 = '1';
      dialog.innerHTML = `
        <div class="dialog-head">
          <div><div class="eyebrow">Import Formative</div><h2 id="formativeDialogTitle">Importer des notes</h2></div>
          <button id="closeFormativeDialog" class="icon-btn" type="button">×</button>
        </div>
        <div class="formative-dialog-body">
          <div class="formative-summary" id="formativeSummary"></div>
          <section class="formative-section"><h3>1. Questions</h3>
            <div class="field-label">Questions à importer</div>
            <div id="formativeQuestionList" class="formative-question-list"></div>
            <div id="formativeSelectedTotal" class="hint"></div>
          </section><section class="formative-section"><h3>2. Destination et total de points</h3>
          <div class="formative-destination">
            <label class="field-label" for="formativeDestination">Destination</label>
            <select id="formativeDestination" class="select"></select>
            <p id="formativeDestinationSummary" class="hint"></p>
          </div>
          <label class="field-label" for="formativeScaleMode">Total de points</label>
          <select id="formativeScaleMode" class="select"><option value="origin">Maximum d’origine</option><option value="hundred">Convertir sur 100 points</option></select>
          <p id="formativeScaleSummary" class="hint"></p>
          <div class="formative-settings-grid">
            <div class="span2"><label class="field-label" for="formativeWorkTitle">Titre du travail</label><input id="formativeWorkTitle" class="input" type="text"></div>
            <div><label class="field-label" for="formativeCompetence">Compétence</label><select id="formativeCompetence" class="select"><option value="lecture">Lire</option><option value="ecriture">Écrire</option><option value="oral">Communiquer oralement</option></select></div>
            <div><label class="field-label" for="formativeType">Type</label><select id="formativeType" class="select"><option>SAÉ</option><option>Évaluation</option><option>Lecture</option><option>Test</option><option>Examen</option><option>Travail</option><option>Autre</option></select></div>
            <div><label class="field-label" for="formativeWeight">Pondération (%)</label><input id="formativeWeight" placeholder="À vérifier" class="input" type="number" min="0" max="100" step="0.1"></div>
            <div><label class="field-label" for="formativeTerm">Étape</label><select id="formativeTerm" class="select"><option value="">Choisir une étape…</option><option value="1">Étape 1</option><option value="2">Étape 2</option><option value="3">Étape 3</option></select>
              <small id="formativeTermInfo"></small>
              <label><input type="checkbox" id="formativeTermOnce"> Pour ce travail seulement</label></div>
            <div><label class="field-label" for="formativeDate">Date</label><input id="formativeDate" class="input" type="date"></div>
            <div><label class="field-label" for="formativePeriod">Période</label><input id="formativePeriod" class="input" type="number" min="1" max="20" value="3"></div>
          </div>
          <div class="formative-options">
            <label class="switch-line"><input id="formativeVisible" type="checkbox"> Visible aux élèves et parents</label>
            <label class="switch-line"><input id="formativeReportCard" type="checkbox"> Porté au bulletin</label>
            <label class="switch-line hidden"><input id="formativeSyncMozaik" type="checkbox"> Synchroniser ensuite dans Mozaïk</label>
          </div>
          </section><section class="formative-section"><h3>3. Aperçu avant import</h3><div id="formativePreview" aria-live="polite">Les notes seront comparées à la demande, avant confirmation.</div></section>
          <div id="formativeImportWarning" class="alert alert-error hidden"></div>
        </div>
        <div class="dialog-actions">
          <span id="formativeImportState" class="save-state"></span>
          <button id="cancelFormativeImport" class="btn btn-ghost" type="button">Annuler</button>
          <button id="confirmFormativeImport" class="btn btn-primary" type="button">Prévisualiser les notes</button>
        </div>`;
      document.body.appendChild(dialog);
      dialog.addEventListener('cancel',event=>{if(confirmingTerm)event.preventDefault();});
      dialog.querySelector('#closeFormativeDialog').onclick = () => dialog.close();
      dialog.querySelector('#formativeTerm').onchange = event => {termApplied = true; proposedTerm = event.target.value;};
      dialog.querySelector('#cancelFormativeImport').onclick = () => dialog.close();
      dialog.querySelector('#formativeDestination').addEventListener('change', fillSettingsFromDestination);
      dialog.querySelector('#formativeQuestionList').addEventListener('change', updateSelectedTotal);
      dialog.querySelector('#confirmFormativeImport').onclick = confirmImport;
      dialog.querySelector('#formativeScaleMode').addEventListener('change', () => { invalidatePreview(); updateScaleSummary(); });
      dialog.addEventListener('input', event => { if (event.target?.id !== 'confirmFormativeImport') invalidatePreview(); });
      dialog.addEventListener('change', event => {
        if (!['formativeDestination','formativeScaleMode'].includes(event.target?.id) && !event.target?.closest?.('#formativeQuestionList')) invalidatePreview();
      });
      dialog.addEventListener('close', invalidatePreview);
    }
  }

  function questionLabel(q) {
    const n = q.number ? `Q${q.number}` : 'Question';
    return `${n} - ${shortTitle(q.label || '')}`;
  }
  function cleanFormativeTitle(title) {
    return String(title || 'Travail Formative').replace(/^questions?\s+évaluées?\s*[-:]\s*/i,'').trim() || 'Travail Formative';
  }
  function selectedQuestionIds() {
    return [...document.querySelectorAll('#formativeQuestionList input[type="checkbox"]:checked')].map(x => x.value);
  }
  function selectedQuestions() {
    const ids = new Set(selectedQuestionIds());
    return (currentImport?.questions || []).filter(q => ids.has(String(q.id)));
  }
  function updateSelectedTotal() {
    invalidatePreview();
    const qs = selectedQuestions();
    const max = qs.every(q => q.possiblePoints !== null && q.possiblePoints !== undefined && Number.isFinite(Number(q.possiblePoints))) ? qs.reduce((s,q) => s + Number(q.possiblePoints),0) : null;
    const incomplete = (currentImport?.students || []).filter(s => qs.some(q => {
      const a = (s.answers || []).find(x => String(x.questionId) === String(q.id));
      return a?.points === null || a?.points === undefined || !Number.isFinite(Number(a.points));
    })).length;
    const el = document.getElementById('formativeSelectedTotal');
    if (el) el.textContent = qs.length ? `${qs.length} question${qs.length===1?'':'s'} · note sur ${maxLabel(max)}${incomplete ? ` · ${incomplete} élève${incomplete===1?'':'s'} incomplet${incomplete===1?'':'s'} (non écrasé${incomplete===1?'':'s'})` : ''}` : 'Choisis au moins une question.';
    updateScaleSummary();
    const title = document.getElementById('formativeWorkTitle');
    const dest = document.getElementById('formativeDestination');
    if (title && dest?.value === '' && qs.length === 1) {
      const q = qs[0];
      const base = cleanFormativeTitle(currentImport?.title);
      title.value = q.label && q.label.length < 70 ? q.label : `${base} - Q${q.number || ''}`.replace(/ - Q$/,'');
    }
  }

  function assignmentForDestination(id) {
    return (state.teacherAssignments || []).find(a => String(a.id) === String(id));
  }
  function fillFieldsFromAssignment(a) {
    if (!a) return;
    document.getElementById('formativeWorkTitle').value = a.title || '';
    document.getElementById('formativeCompetence').value = a.competenceKind || 'lecture';
    document.getElementById('formativeType').value = [...document.getElementById('formativeType').options].some(o => o.value === a.activityType) ? a.activityType : 'Autre';
    document.getElementById('formativeWeight').value = a.weight ?? '';
    document.getElementById('formativeTerm').value = String(a.term || 1);
    document.getElementById('formativeDate').value = a.activityDate || '';
    document.getElementById('formativePeriod').value = a.period || 3;
    document.getElementById('formativeVisible').checked = !!a.published || !!a.resultsVisible;
    document.getElementById('formativeReportCard').checked = !!a.reportCardEnabled;
  }
  function fillSettingsFromDestination() {
    invalidatePreview();
    const select = document.getElementById('formativeDestination');
    const a = assignmentForDestination(select.value);
    if (a) fillFieldsFromAssignment(a);
    else {
      document.getElementById('formativeWorkTitle').value = cleanFormativeTitle(currentImport?.title);
      document.getElementById('formativeCompetence').value = 'lecture';
      document.getElementById('formativeType').value = 'SAÉ';
      document.getElementById('formativeWeight').value = '';
      document.getElementById('formativeTerm').value = proposedTerm;
      document.getElementById('formativeDate').value = today();
      document.getElementById('formativePeriod').value = '3';
      document.getElementById('formativeVisible').checked = false;
      document.getElementById('formativeReportCard').checked = currentImport?.reportCardEnabled??true;
      updateSelectedTotal();
    }
    setDestinationMode(a);
  }

  function destinationScopeError(a, group) {
    if (!a) return 'Ce travail n’est plus disponible. Rouvre l’import pour actualiser la liste.';
    if (a.groups?.length !== 1) return 'Ce travail est partagé entre plusieurs groupes. Sépare ses groupes avant d’importer les notes.';
    if (String(a.groups[0]) !== group) return `Ce travail appartient au groupe ${a.groups[0]}, mais les notes viennent du groupe ${group}. Choisis un travail du groupe ${group}.`;
    if (a.schoolYear != null && String(a.schoolYear) !== String(state.schoolYear)) return 'Ce travail appartient à une autre année scolaire. Choisis un travail de l’année active.';
    return '';
  }
  function showImportModal(snapshot, destinationId = '', suggestDestination = true) {
    if(state.yearContext && (!state.yearContext.isActive||state.yearContext.readOnly)){notify('Choisis l’année active pour importer depuis Formative.','error');return;}
    const sourceGroup = String(snapshot.groupCode || '').trim();
    const explicitDestination = destinationId ? assignmentForDestination(destinationId) || (state.currentAssignment?.id === destinationId ? state.currentAssignment : null) : null;
    const scopeError = !sourceGroup ? 'Le groupe source n’a pas été identifié. Rouvre l’envoi depuis la classe Formative concernée.' : destinationId ? destinationScopeError(explicitDestination, sourceGroup) : '';
    if (scopeError) {
      invalidatePreview(); currentImport = null;
      sessionStorage.removeItem('pending_formative_import');
      document.getElementById('formativeImportDialog')?.close();
      notify(scopeError, 'error'); return;
    }
    ensureUi();
    invalidatePreview();
    confirmedImport = null;
    currentImport = JSON.parse(JSON.stringify(snapshot));
    pendingCatalogPayload = currentImport;
    excludedEmails.clear();
    // The sending Formative class is authoritative; the dashboard may still show another group.
    frozenGroup = sourceGroup;
    frozenYear = state.schoolYear;
    termOwner = state.teacherToken;
    proposedTerm = ''; termApplied = false;
    document.getElementById('formativeTermOnce').checked = false;
    if (!sourceTerm() && !destinationId) suggestTerm(currentImport);
    lockedDestinationId = destinationId || '';
    const linked = (state.teacherAssignments || []).filter(a => a.formativeId === snapshot.formativeId && !destinationScopeError(a, frozenGroup)
      && (!a.formativeSectionId || !snapshot.sectionId || a.formativeSectionId === snapshot.sectionId)
      && (!a.formativeAssignmentId || !snapshot.assignmentId || a.formativeAssignmentId === snapshot.assignmentId));
    const suggestedDestinationId = suggestDestination && linked.length === 1 ? String(linked[0].id) : '';
    const initialDestinationId = destinationId || suggestedDestinationId;
    const dialog = document.getElementById('formativeImportDialog');
    const body = dialog.querySelector('.formative-dialog-body');
    if (body) body.inert = false;
    dialog.dataset.cardinalNativeDestinationV2 = '1';
    document.getElementById('formativeDialogTitle').textContent = snapshot.title || 'Importer depuis Formative';
    document.getElementById('formativeSummary').innerHTML = `<strong>${escF(snapshot.sectionTitle || `Groupe ${sourceGroup}`)}</strong><span>Destination : groupe ${escF(sourceGroup)} · ${snapshot.students?.length || 0} élèves détectés</span>`;

    const questions = importableQuestions(snapshot);
    let defaults = questions.filter(q => Number(q.gradedCount || 0) > 0).map(q => String(q.id));
    if (!defaults.length && questions[0]) defaults = [String(questions[0].id)];
    if (initialDestinationId) {
      const existing = assignmentForDestination(initialDestinationId) || state.currentAssignment;
      if (existing?.formativeId === snapshot.formativeId && existing?.formativeQuestionIds?.length) {
        const available=new Set(questions.map(q=>String(q.id)));
        const retained=existing.formativeQuestionIds.map(String).filter(id=>available.has(id));
        if(retained.length)defaults=retained;
      }
    }
    const defaultSet = new Set(defaults);
    document.getElementById('formativeQuestionList').innerHTML = questions.map(q => `
      <label class="formative-question">
        <input type="checkbox" value="${escF(q.id)}" ${defaultSet.has(String(q.id)) ? 'checked' : ''}>
        <span><strong>${escF(questionLabel(q))}</strong><small>${maxLabel(q.possiblePoints)} pt${Number(q.possiblePoints)===1?'':'s'} · ${Number(q.gradedCount||0)}/${snapshot.students?.length || snapshot.studentCount || 0} notés</small></span>
      </label>`).join('');

    const available = (state.teacherAssignments || []).filter(a => (a.groups || []).map(String).includes(frozenGroup) && (a.schoolYear == null || String(a.schoolYear) === String(frozenYear)));
    const dest = document.getElementById('formativeDestination');
    dest.innerHTML = `<option value="">Créer un nouveau travail</option>` + available.map(a => `<option value="${escF(a.id)}"${a.groups.length > 1 ? ' disabled' : ''}>${escF(a.title)}${a.groups.length > 1 ? ' · Séparer les groupes avant d’importer' : ''} · Étape ${escF(a.term || 1)} · ${escF(a.activityDate || "Date à compléter")} · ${escF(maxLabel(a.maxScore))}</option>`).join('');
    if (destinationId) {
      if (![...dest.options].some(o => o.value === destinationId)) {
        const a = explicitDestination;
        if (a?.id) dest.add(new Option(a.title, a.id));
      }
      dest.value = destinationId;
      dest.disabled = true;
      fillFieldsFromAssignment(explicitDestination);
    } else {
      dest.disabled = false;
      dest.value = suggestedDestinationId;
      fillSettingsFromDestination();
    }
    setDestinationMode(assignmentForDestination(dest.value) || (destinationId ? state.currentAssignment : null));
    document.getElementById('formativeSyncMozaik').checked = false;
    document.getElementById('formativeImportWarning').classList.add('hidden');
    document.getElementById('formativeImportState').textContent = '';
    updateSelectedTotal();
    if (!dialog.open) dialog.showModal();
  }

  async function tryShowPendingImport() {
    if (document.getElementById('formativeImportDialog')?.open) return;
    // An initial [] is not evidence that the teacher has no existing works.
    if (!state?.teacherToken || !state.schoolYear || state.teacherDataYear !== state.schoolYear || pendingCatalogBusy) return;
    let payload = currentImport;
    if (!payload) {
      try { payload = JSON.parse(sessionStorage.getItem('pending_formative_import') || 'null'); } catch {}
    }
    if (payload?.formativeId) {
      currentImport = payload;
      if (pendingCatalogPayload === payload) return;
      pendingCatalogPayload = payload;
      pendingCatalogBusy = true;
      const token = state.teacherToken, year = state.schoolYear, yearRevision = state.schoolYearRevision;
      try {
        // Refresh once per incoming import, not once per polling tick.
        const loaded = await refreshTeacherData();
        if (currentImport !== payload || token !== state.teacherToken || year !== state.schoolYear || yearRevision !== state.schoolYearRevision) return;
        if (loaded === false) throw new Error('Le chargement des travaux a été interrompu.');
        showImportModal(payload, '');
      } catch (error) {
        if (currentImport === payload && token === state.teacherToken && yearRevision === state.schoolYearRevision) notify(`Impossible de charger les travaux : ${error.message || error}. Réessaie l’envoi depuis Formative.`, 'error');
      } finally { pendingCatalogBusy = false; }
    }
  }

  function maxLabel(value) {
    return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? 'À compléter' : formatNumber(Number(value));
  }
  function invalidatePreview() {
    importRevision++;
    preparedPreview = null;
    const button = document.getElementById('confirmFormativeImport');
    if (button) { button.textContent = 'Prévisualiser les notes'; button.disabled = false; }
    const preview = document.getElementById('formativePreview');
    if (preview) preview.textContent = 'Prévisualise les notes avec les choix actuels avant de confirmer.';
  }
  function setDestinationMode(a) {
    const ids = ['formativeWorkTitle','formativeCompetence','formativeType','formativeWeight','formativeTerm','formativeDate','formativePeriod','formativeVisible','formativeReportCard'];
    ids.forEach(id => { document.getElementById(id).disabled = !!a; });
    setTermMode(a);
    if(!a&&typeof currentImport?.reportCardEnabled==='boolean')document.getElementById('formativeReportCard').disabled=true;
    document.getElementById('formativeDestinationSummary').textContent = a
      ? `Maximum actuel : ${maxLabel(a.maxScore)} · Pondération conservée : ${a.weight === null || a.weight === undefined ? 'À compléter' : formatNumber(a.weight) + ' %'}. Les paramètres du travail sont conservés.`
      : `Nouveau travail du groupe ${frozenGroup}.`;
    document.getElementById('formativeScaleMode').value = a?.formativeScaleMode === 'hundred' ? 'hundred' : 'origin';
    updateScaleSummary();
  }
  function updateScaleSummary() {
    const qs = selectedQuestions();
    const max = qs.length && qs.every(q => q.possiblePoints !== null && q.possiblePoints !== undefined && Number.isFinite(Number(q.possiblePoints)))
      ? qs.reduce((sum,q) => sum + Number(q.possiblePoints),0) : null;
    document.getElementById('formativeScaleSummary').textContent = `Maximum d’origine : ${maxLabel(max)} points · Cible : ${document.getElementById('formativeScaleMode').value === 'hundred' ? '100' : maxLabel(max)} points. Le serveur valide le total dans l’aperçu.`;
  }
  function renderPreview(preview) {
    const labels = {add:'Ajoutées',replace:'Remplacées',rescale:'Remises à l’échelle',unchanged:'Identiques',blocked:'Conservées / bloquées'};
    const counts = preview.counts || {};
    counts.modified = ['add','replace','rescale'].reduce((sum,key) => sum + Number(counts[key] || 0), 0);
    const sourceEmails = new Set((currentImport?.students || []).map(s => String(s.email || '').trim().toLowerCase()).filter(Boolean));
    const rows = [...(preview.rows || [])].sort((a,b) => {
      const surname = row => String(row.lastName || row.name || row.email || '').trim().split(/\s+/).slice(-1)[0];
      return surname(a).localeCompare(surname(b),'fr') || String(a.name || a.email).localeCompare(String(b.name || b.email),'fr');
    });
    const grade = (value,max) => value === null || value === undefined ? 'Non noté' : `${maxLabel(value)}/${maxLabel(max)}`;
    document.getElementById('formativePreview').innerHTML = `${(preview.warnings || []).map(message => `<p class="alert alert-error">${escF(message)}</p>`).join('')}<p>Maximum source : ${escF(maxLabel(preview.sourceMaxScore))} · Nouveau maximum : ${escF(maxLabel(preview.targetMaxScore))}</p><div class="formative-preview-counts">${Object.entries(labels).map(([key,label]) => `<button type="button" class="btn btn-ghost" data-preview-filter="${key}">${label} : ${Number(counts[key] || 0)}</button>`).join('')}<button type="button" class="btn btn-ghost" data-preview-filter="">Toutes · ${Number(counts.modified || 0)} modifications</button></div><div class="formative-preview-scroll"><table class="formative-preview-table"><thead><tr><th>Importer</th><th>Élève</th><th>Action</th><th>Avant → après</th><th>Motif</th></tr></thead><tbody>${rows.map(row => `<tr data-preview-action="${escF(row.action)}"><td>${sourceEmails.has(row.email) ? `<input type="checkbox" data-import-email="${escF(row.email)}" aria-label="Importer la note de ${escF(row.name || row.email)}" ${excludedEmails.has(row.email) ? "" : "checked"}>` : "—"}</td><td>${escF(row.name || row.email)}</td><td>${escF(labels[row.action] || row.action)}</td><td>${escF(grade(row.beforeGrade,row.beforeMax))} → ${escF(grade(row.afterGrade,row.targetMaxScore ?? preview.targetMaxScore))}</td><td>${escF(row.reason || '')}</td></tr>`).join('')}</tbody></table></div>`;
    document.getElementById('formativePreview').onchange = event => {
      const email = event.target?.dataset?.importEmail;
      if (!email) return;
      event.target.checked ? excludedEmails.delete(email) : excludedEmails.add(email);
      importRevision++; preparedPreview = null;
      document.getElementById('confirmFormativeImport').textContent = 'Recalculer l’aperçu';
      document.getElementById('formativeImportState').textContent = 'La sélection a changé : recalcule l’aperçu avant de confirmer. Les anciennes notes exclues restent conservées et seront remises à l’échelle si le maximum change.';
    };
    document.getElementById('formativePreview').onclick = event => {
      const filter = event.target.closest?.('[data-preview-filter]');
      if (!filter) return;
      document.querySelectorAll('#formativePreview [data-preview-action]').forEach(row => { row.hidden = !!filter.dataset.previewFilter && row.dataset.previewAction !== filter.dataset.previewFilter; });
    };
  }
  async function revealConfirmedImport(receipt) {
    const isCurrent = () => confirmedImport === receipt && currentImport === receipt.payload &&
      importRevision === receipt.revision && state.teacherToken === receipt.token &&
      state.schoolYear === receipt.year && state.schoolYearRevision === receipt.yearRevision &&
      state.navigationRevision === receipt.navigation;
    if (!isCurrent()) return;
    const btn = document.getElementById('confirmFormativeImport');
    const stateEl = document.getElementById('formativeImportState');
    const warning = document.getElementById('formativeImportWarning');
    stateEl.textContent = 'Import enregistré. Actualisation de la liste…';
    warning.classList.add('hidden');
    const body = document.getElementById('formativeImportDialog').querySelector('.formative-dialog-body');
    if (body) body.inert = true; // Confirmation is already committed; only refresh/cancel remain.
    try {
      const refreshed = await refreshTeacherData({renderViews:true});
      if (!isCurrent()) return;
      if (refreshed === false) throw new Error('Le chargement de la liste a été interrompu.');
    } catch (error) {
      if (!isCurrent()) return;
      btn.textContent = 'Actualiser la liste';
      warning.textContent = 'Import enregistré, mais la liste n’a pas pu être actualisée. ' + (error?.message || error);
      warning.classList.remove('hidden');
      stateEl.textContent = 'L’import est déjà enregistré. Réessayer actualise seulement la liste, sans renvoyer les notes.';
      return;
    }
    // Clear the pending import only after the refreshed catalogue is displayed.
    sessionStorage.removeItem('pending_formative_import'); currentImport = null; confirmedImport = null;
    document.getElementById('formativeImportDialog').close();
    try {
      const opened = await openAssignment(receipt.result.assignmentId);
      if (opened === false) {
        notify('Import enregistré et liste actualisée. Le travail n’a pas été ouvert; retrouve-le dans la liste de son groupe.');
      } else notify(`Formative : ${receipt.result.importedCount || 0} note(s) importée(s).`);
    } catch (error) {
      notify('Import enregistré et liste actualisée, mais le travail n’a pas pu être ouvert. ' + (error?.message || error), 'error');
    }
  }
  async function confirmImport() {
    if (!currentImport || importBusy) return;
    const btn = document.getElementById('confirmFormativeImport');
    if (confirmedImport) {
      importBusy = true; btn.disabled = true;
      try { await revealConfirmedImport(confirmedImport); }
      finally { importBusy = false; btn.disabled = false; }
      return;
    }
    const stateEl = document.getElementById('formativeImportState');
    const warning = document.getElementById('formativeImportWarning');
    const ids = selectedQuestionIds();
    if (!ids.length) { warning.textContent = 'Choisis au moins une question.'; warning.classList.remove('hidden'); return; }
    const dest = document.getElementById('formativeDestination').value || lockedDestinationId || '';
    const a = assignmentForDestination(dest) || (lockedDestinationId && state.currentAssignment?.id === dest ? state.currentAssignment : null);
    const visible = document.getElementById('formativeVisible').checked;
    const kind = document.getElementById('formativeCompetence').value;
    const settings = a ? currentSettings(a) : {
      title: document.getElementById('formativeWorkTitle').value.trim(), competenceKind:kind, competencies:competencyArray(kind),
      weight: document.getElementById('formativeWeight').value === '' ? null : Number(document.getElementById('formativeWeight').value),
      term:Number(document.getElementById('formativeTerm').value),activityDate:document.getElementById('formativeDate').value || today(),
      activityType:document.getElementById('formativeType').value,published:visible,resultsVisible:visible,
      reportCardEnabled:document.getElementById('formativeReportCard').checked,showInSchedule:true,homework:false,
      period:Number(document.getElementById('formativePeriod').value || 3),instructions:'',groups:[frozenGroup]
    };
    if (termOwner !== state.teacherToken || frozenYear !== state.schoolYear) {
      warning.textContent = 'Session modifiée. Rouvre l’import.'; warning.classList.remove('hidden'); return;
    }
    if (!a && ![1,2,3].includes(settings.term)) {
      warning.textContent = sourceTerm() ? 'Étape invalide dans la source.' : 'Choisis une étape.';
      warning.classList.remove('hidden'); return;
    }
    const termChoice = a ? undefined : {term:settings.term,once:document.getElementById('formativeTermOnce').checked};
    if (!settings.title) { warning.textContent = 'Entre un titre pour le travail.'; warning.classList.remove('hidden'); return; }
    const revision = importRevision;
    const token = state.teacherToken, year = state.schoolYear, yearRevision = state.schoolYearRevision, navigation = state.navigationRevision;
    const confirming = !!preparedPreview;
    try {
      importBusy = true; lockImport(true, confirming); btn.disabled = true; warning.classList.add('hidden');
      if (String(currentImport.groupCode || '').trim() !== frozenGroup) throw new Error('Le groupe source a changé. Rouvre l’import depuis Formative.');
      if (dest) {
        const scopeError = destinationScopeError(a, frozenGroup);
        if (scopeError) throw new Error(scopeError);
      }
      const version=String(state.extensionVersion || '').split('.').map(Number);
      if ((version[0] || 0)<1 || version[0]===1 && ((version[1] || 0)<3 || version[1]===3 && (version[2] || 0)<24)) throw new Error('Cardinal 1.3.24 est requis pour vérifier les questions et leurs sous-parties. Recharge l’extension mise à jour.');
      if (!Array.isArray(currentImport.hierarchy)) {
        stateEl.textContent = 'Actualisation des questions et de leurs sous-parties…';
        const previous=currentImport;
        const fresh=await formativeRequest('pull',{formativeId:previous.formativeId});
        if(revision!==importRevision)return;
        if(!fresh?.ok || !Array.isArray(fresh.payload?.hierarchy))throw new Error(fresh?.message || 'La source Formative doit être relue pour vérifier les sous-parties.');
        if(['formativeId','assignmentId','sectionId','groupCode'].some(key=>String(fresh.payload[key] || '')!==String(previous[key] || '')))throw new Error('La classe Formative ouverte a changé. Rouvre l’import depuis la bonne classe.');
        if(token!==state.teacherToken || year!==state.schoolYear || yearRevision!==state.schoolYearRevision || navigation!==state.navigationRevision) return;
        const oldTerm = String(previous.term??'').trim(), freshTerm = String(fresh.payload.term??'').trim();
        if (oldTerm && freshTerm && oldTerm!==freshTerm) throw new Error('Étapes sources contradictoires. Rouvre le fichier actualisé.');
        const explicit = freshTerm || oldTerm;
        const oldBulletin=previous.reportCardEnabled,newBulletin=fresh.payload.reportCardEnabled;
        if(!dest&&oldBulletin!=null&&newBulletin!=null&&oldBulletin!==newBulletin)
          throw new Error('Portée au bulletin contradictoire. Rouvre la source actualisée.');
        const bulletin=newBulletin??oldBulletin;
        showImportModal({...fresh.payload,term:explicit||null,reportCardEnabled:bulletin},dest,false);
        if(!dest){
          document.getElementById('formativeReportCard').checked=bulletin??settings.reportCardEnabled;
          document.getElementById('formativeWeight').value=settings.weight??'';
          document.getElementById('formativeType').value=settings.activityType;
          document.getElementById('formativeWorkTitle').value=settings.title;
          document.getElementById('formativeCompetence').value=settings.competenceKind;
          document.getElementById('formativeDate').value=settings.activityDate;
          document.getElementById('formativePeriod').value=settings.period;
          document.getElementById('formativeVisible').checked=settings.published;
        }
        if (!dest && !explicit) {
          proposedTerm=String(settings.term); termApplied=true;
          document.getElementById('formativeTerm').value=proposedTerm;
          document.getElementById('formativeTermOnce').checked=termChoice.once;
        }
        stateEl.textContent='Questions actualisées. Prévisualise les notes avant de confirmer.';
        return;
      }
      stateEl.textContent = confirming ? 'Importation…' : 'Préparation de l’aperçu…';
      if(frozenYear!==state.schoolYear)throw new Error('L’année a changé. Rouvre l’import depuis la bonne année.');
      const result = await api(TEACHER_ENDPOINT, confirming
        ? {action:'formativeConfirm',token:state.teacherToken,schoolYear:frozenYear,previewId:preparedPreview.previewId}
        : {action:'formativePreview',token:state.teacherToken,schoolYear:frozenYear,formative:currentImport,termChoice,selectedEmails:excludedEmails.size ? (currentImport.students || []).map(s => String(s.email || '').trim().toLowerCase()).filter(email => email && !excludedEmails.has(email)) : undefined,selectedQuestionIds:ids,destinationAssignmentId:dest,scaleMode:document.getElementById('formativeScaleMode').value || 'origin',settings});
      if (revision !== importRevision || !currentImport || token !== state.teacherToken || year !== state.schoolYear || yearRevision !== state.schoolYearRevision || navigation !== state.navigationRevision) return;
      if (result?.ok === false) throw new Error(result.message || result.error || 'Import Formative impossible.');
      if (!confirming) {
        if (!result?.previewId || !result?.preview) throw new Error('Le serveur n’a pas fourni un aperçu valide.');
        if (!a && Number(result.preview.importedTerm)!==settings.term) throw new Error('Étape non confirmée par le serveur. Actualise Gestion.');
        if(!a&&typeof result.preview.importedBulletin==='boolean'&&result.preview.importedBulletin!==settings.reportCardEnabled)
          throw new Error('Portée au bulletin non confirmée. Actualise Gestion.');
        preparedPreview = {previewId:result.previewId,expiresAt:result.expiresAt};
        renderPreview(result.preview); btn.textContent = 'Confirmer l’import'; stateEl.textContent = 'Étape '+settings.term+' · '+(settings.reportCardEnabled?'Porté au bulletin · '+(settings.weight==null?'Pondération à vérifier':settings.weight+' %'):'Non porté au bulletin')+' — '+(a || sourceTerm() || termChoice.once ? 'Préférence inchangée.' : 'Ce choix sera retenu après confirmation.')+' Vérifie les changements avant de confirmer.';
      } else {
        if (!result?.assignmentId) throw new Error('Le serveur n’a pas confirmé le travail importé.');
        confirmedImport = {result, payload:currentImport, revision, token, year, yearRevision, navigation};
        await revealConfirmedImport(confirmedImport);
      }
    } catch (error) {
      if (revision !== importRevision) return;
      const definitive=/aperçu.*(?:expiré|introuvable)|notes ou les paramètres ont changé|prépare un nouvel aperçu|prépare-le à nouveau/i.test(error?.message || '');
      if (!confirming || definitive) invalidatePreview();
      else btn.textContent = 'Réessayer la confirmation';
      warning.textContent = error?.message || String(error); warning.classList.remove('hidden'); stateEl.textContent = confirming ? 'La confirmation peut être réessayée sans créer un deuxième travail.' : '';
    } finally { importBusy = false; lockImport(false); btn.disabled = false; }
  }
  function onGroupChanged() {
    invalidatePreview();
    const dialog = document.getElementById('formativeImportDialog');
    if (!dialog?.open) return;
    currentImport = null;
    sessionStorage.removeItem('pending_formative_import'); dialog.close();
    notify('Le groupe a changé. Rouvre l’import Formative pour vérifier sa destination.', 'error');
  }
  document.addEventListener('cardinal-group-changed', onGroupChanged);
  window.addEventListener('cardinal-group-changed', onGroupChanged);

  function currentSettings(a) {
    return {
      title: a.title,
      competenceKind: a.competenceKind,
      competencies: a.competencies || competencyArray(a.competenceKind),
      weight: a.weight,
      term: a.term || 1,
      activityDate: a.activityDate ?? null,
      activityType: a.activityType || 'Évaluation',
      published: !!a.published,
      resultsVisible: !!a.resultsVisible,
      reportCardEnabled: !!a.reportCardEnabled,
      showInSchedule: a.showInSchedule !== false,
      homework: !!a.homework,
      period: a.period || 3,
      instructions: a.instructions || ''
    };
  }

  async function pullCurrentAssignment() {
    const a = state.currentAssignment;
    if (!a?.formativeId) return;
    const revision = importRevision;
    const group = state.dashboardGroup;
    const btn = document.getElementById('formativePullBtn');
    try {
      btn.disabled = true;
      btn.textContent = 'Importation...';
      const r = await formativeRequest('pull', { formativeId: a.formativeId });
      if (!r?.ok || !r.payload) throw new Error(r?.message || 'Impossible de lire Formative.');
      if (revision !== importRevision || state.currentAssignment?.id !== a.id || state.dashboardGroup !== group) return;
      showImportModal(r.payload, a.id);
    } catch (error) { notify(error?.message || String(error), 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Importer depuis Formative'; }
  }

  async function pushCurrentAssignment() {
    const a = state.currentAssignment;
    const qids = a?.formativeQuestionIds || [];
    if (!a?.formativeId || qids.length !== 1) {
      notify('L’envoi vers Formative est disponible seulement lorsqu’un travail est lié à une seule question.', 'error');
      return;
    }
    const q = (a.formativeQuestionMeta || []).find(x => String(x.id) === String(qids[0]));
    if (q && Math.abs(Number(q.possiblePoints) - Number(a.maxScore)) > 1e-9) {
      notify(`La question Formative vaut ${formatNumber(q.possiblePoints)} points, mais ce travail est sur ${formatNumber(a.maxScore)}. Importe d’abord depuis Formative pour réaligner le total.`, 'error');
      return;
    }
    const btn = document.getElementById('formativePushBtn');
    const grades = state.currentStudents
      .filter(s => (!state.detailGroup || s.group === state.detailGroup) && s.grade !== null && s.grade !== undefined)
      .map(s => ({ email:s.email, grade:Number(s.grade) }));
    if (!grades.length) {
      notify('Aucune note à envoyer vers Formative.', 'error');
      return;
    }
    const qLabel = q?.number ? `Q${q.number}` : 'la question liée';
    if (!window.confirm(`Envoyer ${grades.length} note${grades.length === 1 ? '' : 's'} vers ${qLabel} dans Formative? Les notes déjà présentes dans Formative seront remplacées.`)) return;
    try {
      btn.disabled = true;
      btn.textContent = 'Envoi...';
      const r = await formativeRequest('push', { formativeId:a.formativeId, questionId:qids[0], grades });
      if (!r?.ok) throw new Error(r?.message || 'Formative n’a pas confirmé la mise à jour.');
      notify(`Formative : ${r.updatedCount || 0} note${Number(r.updatedCount||0)===1?'':'s'} mise${Number(r.updatedCount||0)===1?'':'s'} à jour.`);
      renderFormativeCard();
    } catch (error) { notify(error?.message || String(error), 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Envoyer vers Formative'; }
  }

  async function associateCurrentAssignment() {
    if (!state.currentAssignment?.id) return;
    const assignmentId = state.currentAssignment.id;
    const revision = importRevision;
    const group = state.dashboardGroup;
    const btn = document.getElementById('formativeAssociateBtn');
    try {
      btn.disabled = true;
      btn.textContent = 'Lecture...';
      const r = await formativeRequest('captureActive', {});
      if (!r?.ok || !r.payload) throw new Error(r?.message || 'Aucun Formative ouvert n’a été trouvé.');
      if (revision !== importRevision || state.currentAssignment?.id !== assignmentId || state.dashboardGroup !== group) return;
      showImportModal(r.payload, assignmentId);
    } catch (error) { notify(error?.message || String(error), 'error'); }
    finally { btn.disabled = false; btn.textContent = state.currentAssignment?.formativeId ? 'Changer le lien' : 'Associer à Formative ouvert'; }
  }

  function renderFormativeCard() {
    ensureUi();
    const card = document.getElementById('formativeCard');
    if (!card) return;
    const detailVisible = document.getElementById('assignmentDetail') && !document.getElementById('assignmentDetail').classList.contains('hidden');
    card.classList.toggle('hidden', !detailVisible || !state.currentAssignment);
    if (!state.currentAssignment) return;
    const a = state.currentAssignment;
    const linked = !!a.formativeId;
    const title = document.getElementById('formativeCardTitle');
    const meta = document.getElementById('formativeCardMeta');
    const associate = document.getElementById('formativeAssociateBtn');
    const pull = document.getElementById('formativePullBtn');
    const push = document.getElementById('formativePushBtn');
    associate.textContent = linked ? 'Changer le lien' : 'Associer à Formative ouvert';
    const yearBlocked=!!a.readOnly||a.isActiveYear===false;
    associate.disabled = !formativeReady||yearBlocked;
    pull.classList.toggle('hidden', !linked);
    push.classList.toggle('hidden', !linked);
    if (!linked) {
      title.textContent = 'Aucun lien Formative';
      meta.textContent = formativeReady ? 'Ouvre le Formative voulu dans l’onglet Réponses, puis associe-le à ce travail.' : 'Extension Formative non détectée.';
      return;
    }
    title.textContent = a.formativeTitle || 'Formative lié';
    const qs = a.formativeQuestionMeta || [];
    meta.textContent = qs.length ? qs.map(q => `${q.number ? `Q${q.number}` : 'Question'} · ${maxLabel(q.possiblePoints)} pt${Number(q.possiblePoints)===1?'':'s'}`).join(' + ') : `${a.formativeQuestionIds?.length || 0} question(s) liée(s)`;
    push.disabled = !formativeReady || yearBlocked || (a.formativeQuestionIds || []).length !== 1;
    pull.disabled = !formativeReady || yearBlocked;
    push.title = (a.formativeQuestionIds || []).length === 1 ? '' : 'L’envoi vers Formative exige un lien vers une seule question.';
  }

  ensureUi();
  try {
    const originalFill = fillWorkPage;
    fillWorkPage = function(...args) {
      const out = originalFill.apply(this,args);
      setTimeout(renderFormativeCard,0);
      return out;
    };
  } catch {}
  window.postMessage({ source: PAGE_SOURCE, type:'FORMATIVE_EXTENSION_PING' }, location.origin);
  setTimeout(renderFormativeCard, 200);
  setInterval(() => {
    renderFormativeCard();
    if (sessionStorage.getItem('pending_formative_import')) tryShowPendingImport();
  }, 1200);
})();
