const DATA_ENDPOINT = "https://ojyswaxuqwnqilrvtjll.supabase.co/functions/v1/school-results";
const AUTH_ENDPOINT = "https://ojyswaxuqwnqilrvtjll.supabase.co/functions/v1/school-student-auth";
const TEACHER_ENDPOINT = "https://ojyswaxuqwnqilrvtjll.supabase.co/functions/v1/school-teacher-api";
const SYNC_ENDPOINT = "https://ojyswaxuqwnqilrvtjll.supabase.co/functions/v1/mozaik-sync";
const PUBLIC_KEY = "sb_publishable_mI94i3exzVPlHveGFX1WOw_1Ucab3_f";
const PAGE_SOURCE = "cardinal-mozaik-console";
const EXT_SOURCE = "cardinal-mozaik-extension";
const $ = id => document.getElementById(id);

const state = {
  loginMode: "email",
  email: "",
  teacherToken: localStorage.getItem("results_teacher_token") || "",
  studentToken: sessionStorage.getItem("results_student_token") || "",
  teacherAssignments: [],
  groupStats: {},
  currentAssignment: null,
  currentStudents: [],
  currentStudent: null,
  detailGroup: "",
  extensionReady: false,
  extensionVersion: "",
  syncLinks: [],
  dashboardGroup: localStorage.getItem("results_dashboard_group") || "",
  passingThreshold: 60,
  dashboardTerm: ['1','2','3'].includes(localStorage.getItem('results_dashboard_term')) ? localStorage.getItem('results_dashboard_term') : '1',
  schoolYear: Number(new URLSearchParams(location.search).get('annee') || localStorage.getItem('results_school_year')) || null,
  schoolYearRevision: 0,
  yearContext: null,
};

const pendingExtension = new Map();
let toastTimer = null;

async function api(endpoint, payload) {
  const body = {...payload};
  if (state.schoolYear && String(endpoint).startsWith('https://ojyswaxuqwnqilrvtjll.supabase.co/functions/')) body.schoolYear ??= state.schoolYear;
  const res = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", apikey: PUBLIC_KEY },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok || !data.ok) throw new Error(data.message || "Une erreur est survenue.");
  return data;
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
}
function formatNumber(v, digits = 2) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return Number.isInteger(n) ? String(n) : n.toLocaleString("fr-CA", { maximumFractionDigits: digits });
}
function competenceLabel(k) {
  return k === "lecture" ? "Lire" : k === "ecriture" ? "Écrire" : k === "oral" ? "Communiquer oralement" : "Compétence";
}
function competencyArray(k) {
  return k === "lecture" ? ["Lecture"] : k === "ecriture" ? ["Écriture"] : k === "oral" ? ["Communication orale"] : [];
}
function today() { return new Date().toISOString().slice(0, 10); }
function show(el, on = true) { el?.classList.toggle("hidden", !on); }
function decimalPlaces(value) {
  const s = String(value ?? "");
  if (!s.includes(".")) return 0;
  return s.split(".")[1].replace(/0+$/, "").length;
}
function notify(message, type = "success") {
  const el = $("toast");
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.className = `toast ${type}`;
  toastTimer = setTimeout(() => el.classList.add("hidden"), type === "error" ? 7000 : 4200);
}

async function loadBrandIcon() {
  try {
    const r = await fetch("assets/sync-icon.b64", { cache: "force-cache" });
    if (!r.ok) return;
    const b64 = (await r.text()).trim();
    const src = "data:image/png;base64," + b64;
    document.querySelectorAll("[data-sync-icon]").forEach(img => img.src = src);
    const fav = $("syncFavicon");
    if (fav) fav.href = src;
  } catch {}
}
loadBrandIcon();

function announceExtension(ok, version = "") {
  state.extensionReady = ok;
  state.extensionVersion = version || state.extensionVersion;
  const el = $("extensionStatus");
  if (!el) return;
  el.classList.toggle("ok", ok);
  el.textContent = ok ? `Extension v${state.extensionVersion || "?"}` : "Extension non détectée";
}
function pingExtension() {
  window.postMessage({ source: PAGE_SOURCE, type: "MOZAIK_EXTENSION_PING" }, location.origin);
}
window.addEventListener("message", e => {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== EXT_SOURCE) return;
  if (e.data.type === "MOZAIK_EXTENSION_READY") {
    announceExtension(true, String(e.data.version || ""));
    return;
  }
  if (e.data.type === "MOZAIK_EXTENSION_RESULT") {
    const id = String(e.data.requestId || "");
    const pending = pendingExtension.get(id);
    if (!pending) return;
    pendingExtension.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(e.data.result);
  }
});
function sendToExtension(payload) {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => {
      pendingExtension.delete(requestId);
      reject(new Error("La synchronisation avec Mozaïk a expiré. Vérifie que le portail est ouvert et connecté."));
    }, 180000);
    pendingExtension.set(requestId, { resolve, reject, timer });
    window.postMessage({ source: PAGE_SOURCE, type: "MOZAIK_EXTENSION_SYNC", requestId, payload }, location.origin);
  });
}

const bootView = $("bootView");
const loginView = $("loginView");
const studentView = $("studentView");
const teacherView = $("teacherView");
const loginForm = $("loginForm");
const emailInput = $("emailInput");
const credentialBlock = $("credentialBlock");
const credentialLabel = $("credentialLabel");
const credentialInput = $("credentialInput");
const credentialHint = $("credentialHint");
const loginBtn = $("loginBtn");
const loginError = $("loginError");
const logoutBtn = $("logoutBtn");
const authExtra = document.createElement("div");
authExtra.id = "authExtra";
credentialBlock.appendChild(authExtra);

function buttonLabel() {
  if (state.loginMode === "email") return "Continuer";
  if (state.loginMode === "activate") return "Activer mon compte";
  if (state.loginMode === "reset") return "Choisir ce nouveau mot de passe";
  return "Se connecter";
}
function setLoading(on, label = "Chargement...") {
  loginBtn.disabled = on;
  loginBtn.textContent = on ? label : buttonLabel();
}
function clearError() { loginError.textContent = ""; show(loginError, false); }
function showError(m) { loginError.textContent = m; show(loginError, true); }
function resetCredentialUi() {
  show(credentialBlock, false);
  credentialInput.value = "";
  authExtra.innerHTML = "";
  credentialHint.textContent = "";
}
function addPasswordFields(reset = false) {
  authExtra.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label class="field-label" for="newPassword">${reset ? "Nouveau mot de passe" : "Crée un mot de passe"}</label><input id="newPassword" class="input" type="password" autocomplete="new-password"></div><div><label class="field-label" for="confirmPassword">Confirme le mot de passe</label><input id="confirmPassword" class="input" type="password" autocomplete="new-password"></div></div><div class="hint">Minimum 8 caractères.</div>`;
}
function configureMode(mode) {
  state.loginMode = mode;
  show(credentialBlock, true);
  authExtra.innerHTML = "";
  credentialInput.value = "";
  if (mode === "teacher") {
    credentialLabel.textContent = "Mot de passe enseignant";
    credentialInput.type = "password";
    credentialInput.autocomplete = "current-password";
    credentialHint.textContent = "Utilise le mot de passe de cette plateforme.";
  } else if (mode === "password") {
    credentialLabel.textContent = "Mot de passe";
    credentialInput.type = "password";
    credentialInput.autocomplete = "current-password";
    credentialHint.textContent = "Ton compte est déjà activé.";
    authExtra.innerHTML = '<button id="forgotBtn" class="btn btn-ghost" style="margin-top:8px" type="button">Mot de passe oublié?</button>';
    $("forgotBtn").onclick = () => configureMode("reset");
  } else if (mode === "activate") {
    credentialLabel.textContent = "Numéro de fiche";
    credentialInput.inputMode = "numeric";
    credentialHint.textContent = "Première connexion : entre ton numéro de fiche, puis choisis ton mot de passe.";
    addPasswordFields(false);
  } else if (mode === "reset") {
    credentialLabel.textContent = "Numéro de fiche";
    credentialInput.inputMode = "numeric";
    credentialHint.textContent = "Confirme ton identité avec ton numéro de fiche.";
    addPasswordFields(true);
  }
  loginBtn.textContent = buttonLabel();
  credentialInput.focus();
}

loginForm.addEventListener("submit", async e => {
  e.preventDefault();
  clearError();
  try {
    if (state.loginMode === "email") {
      const email = emailInput.value.trim().toLowerCase();
      if (!email.includes("@")) throw new Error("Entre ton adresse courriel complète.");
      state.email = email;
      setLoading(true, "Vérification...");
      if (email.endsWith("@educ.cscapitale.qc.ca")) {
        const d = await api(AUTH_ENDPOINT, { action: "mode", email });
        configureMode(d.mode);
      } else {
        configureMode("teacher");
      }
      return;
    }
    if (state.loginMode === "teacher") {
      setLoading(true, "Connexion...");
      const d = await api(TEACHER_ENDPOINT, { action: "login", email: state.email, password: credentialInput.value });
      state.teacherToken = d.token;
      localStorage.setItem("results_teacher_token", d.token);
      await loadTeacherDashboard();
      return;
    }
    if (state.loginMode === "password") {
      setLoading(true, "Connexion...");
      const d = await api(AUTH_ENDPOINT, { action: "login", email: state.email, password: credentialInput.value });
      state.studentToken = d.token;
      sessionStorage.setItem("results_student_token", d.token);
      await loadStudentDashboard();
      return;
    }
    if (state.loginMode === "activate" || state.loginMode === "reset") {
      const p = $("newPassword")?.value || "";
      const c = $("confirmPassword")?.value || "";
      if (p.length < 8) throw new Error("Choisis un mot de passe d’au moins 8 caractères.");
      if (p !== c) throw new Error("Les deux mots de passe ne sont pas identiques.");
      setLoading(true, "Enregistrement...");
      const d = await api(AUTH_ENDPOINT, {
        action: state.loginMode === "activate" ? "activate" : "reset",
        email: state.email,
        fiche: credentialInput.value.trim(),
        password: p,
      });
      state.studentToken = d.token;
      sessionStorage.setItem("results_student_token", d.token);
      await loadStudentDashboard();
    }
  } catch (err) {
    showError(err.message || "Une erreur est survenue.");
  } finally {
    setLoading(false);
  }
});

emailInput.addEventListener("input", () => {
  if (state.loginMode !== "email") {
    state.loginMode = "email";
    resetCredentialUi();
    loginBtn.textContent = "Continuer";
    clearError();
  }
});

logoutBtn.addEventListener("click", async () => {
  if(state.teacherToken&&!await prepareAssignmentNavigation())return;
  const old = state.teacherToken;
  localStorage.removeItem("results_teacher_token");
  sessionStorage.removeItem("results_student_token");
  Object.assign(state, { teacherToken: "", studentToken: "", loginMode: "email", email: "" });
  emailInput.value = "";
  resetCredentialUi();
  show(bootView, false);
  show(studentView, false);
  show(teacherView, false);
  show(loginView, true);
  show(logoutBtn, false);
  if (old) {
    try { await api(TEACHER_ENDPOINT, { action: "logout", token: old }); } catch {}
  }
});

async function loadStudentDashboard() {
  const d = await api(DATA_ENDPOINT, { action: "studentDashboard", token: state.studentToken });
  show(bootView, false);
  show(loginView, false);
  show(teacherView, false);
  show(studentView, true);
  show(logoutBtn, true);
  $("studentName").textContent = d.user.name;
  $("studentMeta").textContent = `${d.user.email} · Groupe ${d.user.group}`;
  const graded = d.assignments.filter(a => a.result && a.result.grade !== null);
  $("studentSummary").innerHTML = `<strong>${graded.length}</strong><span>résultat${graded.length === 1 ? "" : "s"}</span>`;
  $("studentAssignments").innerHTML = d.assignments.length ? d.assignments.map(a => `
    <article class="card student-card">
      <div class="eyebrow">${a.result ? "Travail corrigé" : "Travail"}</div>
      <h2>${esc(a.title)}</h2>
      <div class="meta-row">
        ${a.schoolYearLabel ? `<span class="pill gray">${esc(a.schoolYearLabel)} · Groupe ${esc(a.group)}${a.archived ? ' · Archive' : ''}</span>` : ''}
        <span class="pill">${(a.competencies || []).map(esc).join(" · ") || "Français"}</span>
        ${a.weight !== null ? `<span class="pill gray">${a.weight}%</span>` : ""}
      </div>
      ${a.result ? `<h3>${a.result.grade === null ? "Non noté" : `${formatNumber(a.result.grade)} / ${formatNumber(a.maxScore)}`}</h3>${a.result.feedback ? `<p>${esc(a.result.feedback)}</p>` : ""}` : `<p class="muted">Aucun résultat publié.</p>`}
    </article>`).join("") : '<div class="card" style="padding:28px">Aucun travail publié pour le moment.</div>';
}

function setTeacherSection(name) {
  state.teacherSection = name;
  show($("teacherDashboard"), name === "dashboard");
  show($("assignmentsView"), name === "assignments");
  show($("assignmentDetail"), name === "detail");
  show($("groupOverviewView"), name === "overview");
  if (name === 'overview') window.CardinalGroupOverview?.show();
  document.querySelectorAll(".nav-item[data-teacher-view]").forEach(b => b.classList.toggle("active", b.dataset.teacherView === name));
}

document.querySelectorAll(".nav-item[data-teacher-view]").forEach(b => b.onclick = async () => {
  if (!await prepareAssignmentNavigation()) return;
  if (state.teacherDataYear !== state.schoolYear) await refreshTeacherData();
  state.navigationRevision = (state.navigationRevision || 0) + 1;
  if (b.dataset.teacherView === "dashboard") {
    setTeacherSection("dashboard");
    renderDashboard();
  } else if (b.dataset.teacherView === 'overview') {
    setTeacherSection('overview');
  } else {
    setTeacherSection("assignments");
    renderAssignmentList();
  }
  setGroupRoute("", state.dashboardGroup, "push", b.dataset.teacherView);
});

document.querySelectorAll(".group-nav").forEach(b => b.onclick = () => selectDashboardGroup(b.dataset.group, true));

function setGroupRoute(assignmentId = "", group = state.dashboardGroup, mode = "push", section = "assignments") {
  const url = new URL(location.href);
  if (state.schoolYear) url.searchParams.set('annee', String(state.schoolYear));
  if (assignmentId) url.searchParams.set("travail", assignmentId);
  else url.searchParams.delete("travail");
  if (group) url.searchParams.set("groupe", group);
  else url.searchParams.delete("groupe");
  url.searchParams.set("vue", assignmentId ? "detail" : section);
  history[mode === "replace" ? "replaceState" : "pushState"]({ travail: assignmentId || null, groupe: group, vue: section }, "", url);
}

function activateAssignmentGroup(group, resetFilters = false) {
  group = String(group || "");
  state.dashboardGroup = group;
  localStorage.setItem("results_dashboard_group", group);
  document.querySelectorAll(".group-nav").forEach(b => b.classList.toggle("active", b.dataset.group === group));
  $("assignmentGroupFilter").value = group;
  if (resetFilters) {
    $("assignmentSearch").value = "";
    $("assignmentCompetenceFilter").value = "";
  }
}

async function prepareAssignmentNavigation() {
  if (window.cardinalActiveSync) { notify('Termine ou annule l’envoi Mozaïk avant de changer de travail.', 'error'); return false; }
  if(state.teacherSection==='overview'&&window.CardinalGroupOverview)return window.CardinalGroupOverview.prepareNavigation();
  if (state.teacherSection !== "detail" || !state.currentAssignment) return true;
  try {
    const active = document.activeElement;
    if (active?.classList?.contains("grade-input")) await commitGrade(active);
    const started = Date.now();
    while (document.querySelector(".grade-input.saving")) {
      if (Date.now() - started > 7000) throw new Error("Une note est encore en cours d’enregistrement. Réessaie après sa sauvegarde.");
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    if (document.querySelector(".grade-input.error")) throw new Error("Corrige la note en erreur avant de quitter ce travail.");
    if (typeof window.cardinalFlushPendingAssignmentSaves === "function") {
      let timer;
      try {
        await Promise.race([window.cardinalFlushPendingAssignmentSaves(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Les paramètres sont encore en cours d’enregistrement.")), 7000);
        })]);
      } finally { clearTimeout(timer); }
    } else if (typeof collectAssignment === "function") {
      const form = collectAssignment();
      if (!state.currentAssignment.id || Object.keys(form).some(key => JSON.stringify(form[key]) !== JSON.stringify(state.currentAssignment[key]))) {
        throw new Error("Enregistre les paramètres du travail avant de quitter.");
      }
    }
    return true;
  } catch (error) {
    notify(error.message, "error");
    return false;
  }
}

async function selectDashboardGroup(group, openAssignments = false, routeMode = "push") {
  if (!await prepareAssignmentNavigation()) {
    $("assignmentGroupFilter").value = state.dashboardGroup;
    return false;
  }
  state.navigationRevision = (state.navigationRevision || 0) + 1;
  if (state.teacherDataYear !== state.schoolYear && state.schoolYear) await refreshTeacherData();
  const overview = state.teacherSection === 'overview';
  activateAssignmentGroup(group || state.dashboardGroup, true);
  if (overview) {
    setTeacherSection('overview');
  } else if (openAssignments) {
    setTeacherSection("assignments");
    renderAssignmentList();
  } else {
    setTeacherSection("dashboard");
    renderDashboard();
  }
  setGroupRoute("", state.dashboardGroup, routeMode, overview ? 'overview' : openAssignments ? "assignments" : "dashboard");
  window.dispatchEvent?.(new CustomEvent("cardinal-group-changed", { detail: { group: state.dashboardGroup } }));
  return true;
}

async function beginAssignmentOpen() {
  if (!await prepareAssignmentNavigation()) return null;
  state.navigationRevision = (state.navigationRevision || 0) + 1;
  return state.navigationRevision;
}

function acceptAssignmentOpen(data, revision, requestedGroup = "") {
  if (revision !== state.navigationRevision) return false;
  if (data.context) window.CardinalSchoolYears?.adopt(data.context);
  const groups = data.assignment.groups || [];
  const group = groups.includes(requestedGroup) ? requestedGroup : groups.includes(state.dashboardGroup) ? state.dashboardGroup : groups[0] || "";
  activateAssignmentGroup(group);
  state.currentAssignment = data.assignment;
  state.detailGroup = group;
  return true;
}

function dashboardGroups() {
  const groups = new Set(activeAssignmentGroups());
  for (const a of state.teacherAssignments || []) for (const g of a.groups || []) if (g) groups.add(String(g));
  return [...groups].sort((a,b) => a.localeCompare(b, 'fr', {numeric:true, sensitivity:'base'}));
}
function activeAssignmentGroups() {
  return Object.keys(state.groupStats || {}).filter(g => g && Number(state.groupStats[g]) > 0).sort((a,b) => a.localeCompare(b, 'fr', {numeric:true, sensitivity:'base'}));
}

let studentTargetRevision = 0;
async function openAssignmentStudent(assignmentId, email) {
  const targetRevision = ++studentTargetRevision, token = state.teacherToken;
  try {
    const opened = await openAssignment(assignmentId);
    if (opened === false || targetRevision !== studentTargetRevision || token !== state.teacherToken || state.currentAssignment?.id !== assignmentId || state.teacherSection !== 'detail') return false;
    const student = state.currentStudents.find(s => s.email === email);
    if (!student || !state.currentAssignment.groups.includes(student.group)) {
      notify('Cet élève ne figure pas dans la liste de ce travail.', 'error'); return false;
    }
    state.detailGroup = student.group;
    activateAssignmentGroup(student.group);
    $('detailGroupSelect').value = student.group;
    $('studentSearch').value = '';
    $('gradeFilter').value = 'all';
    renderGradeRows();
    const row = [...$('studentRows').querySelectorAll('tr[data-email]')].find(r => r.dataset.email === email);
    if (!row) return false;
    row.classList.add('grade-row-target');
    row.scrollIntoView({ block: 'center', behavior: 'auto' });
    const input = row.querySelector('.grade-input');
    if (input && !input.disabled) {
      input.setAttribute('aria-label', `Note de ${student.name}`);
      input.focus({ preventScroll: true }); input.select();
    }
    setGroupRoute(assignmentId, student.group, 'replace', 'detail');
    return true;
  } catch (error) { notify(error.message, 'error'); return false; }
}

async function refreshTeacherData({ renderViews = false } = {}) {
  // An older read (e.g. navigation before an import) must not restore an obsolete catalogue.
  const requestId = state.teacherDataRequestId = (state.teacherDataRequestId || 0) + 1;
  const year = state.schoolYear, revision = state.schoolYearRevision, token = state.teacherToken;
  const d = await api(TEACHER_ENDPOINT, { action: "teacherDashboard", token, schoolYear: year });
  if (requestId !== state.teacherDataRequestId || revision !== state.schoolYearRevision || year !== state.schoolYear || token !== state.teacherToken) return false;
  if (d.context) {
    state.schoolYear = d.context.year; state.yearContext = d.context; state.teacherDataYear = d.context.year;
    window.CardinalSchoolYears?.adopt(d.context);
  }
  state.teacherAssignments = d.assignments || [];
  state.groupStats = d.groups || {};
  state.teacherEmail = d.user?.email || '';
  const saved = localStorage.getItem('results_passing_threshold:' + state.teacherEmail);
  const threshold = saved === null || saved === '' ? 60 : Number(saved);
  state.passingThreshold = Number.isFinite(threshold) && threshold >= 0 && threshold <= 100 ? threshold : 60;
  window.CardinalGroupUI?.refresh();
  // Imports opt in: reading the catalogue alone does not repaint the cards.
  // Keep the active group's term/search/competency filters; never touch the grade editor.
  if (renderViews) {
    renderDashboard();
    renderAssignmentList();
  }
  return true;
}

async function loadTeacherDashboard() {
  await refreshTeacherData();
  show(bootView, false);
  show(loginView, false);
  show(studentView, false);
  show(teacherView, true);
  show(logoutBtn, true);
  setTeacherSection("dashboard");
  renderDashboard();
  renderAssignmentList();
  setTimeout(pingExtension, 150);
}

function renderDashboard() {
  const groups = dashboardGroups();
  if (!groups.includes(state.dashboardGroup)) {
    state.dashboardGroup = activeAssignmentGroups()[0] || groups[0] || '';
    localStorage.setItem('results_dashboard_group', state.dashboardGroup);
  }
  const selected = state.dashboardGroup;
  document.querySelectorAll(".group-nav").forEach(b => b.classList.toggle("active", b.dataset.group === selected));
  $("groupStats").innerHTML = groups.map(g => `
    <button class="card stat-card stat-button ${g === selected ? "selected" : ""}" data-dashboard-group="${g}" type="button">
      <div class="eyebrow">Groupe ${g}</div>
      <div class="big">${state.groupStats[g] || 0}</div>
      <div class="muted">élèves</div>
    </button>`).join("") || '<div class="card group-empty">Aucun groupe disponible. Les groupes apparaîtront avec les listes d’élèves.</div>';
  document.querySelectorAll("[data-dashboard-group]").forEach(b => b.onclick = () => selectDashboardGroup(b.dataset.dashboardGroup, false));

  const term = Number(state.dashboardTerm || 1);
  $('dashboardTermSelect').value = String(term);
  const kinds = ["lecture", "ecriture", "oral"];
  $("weightOverview").innerHTML = kinds.map(k => {
    const total = state.teacherAssignments
      .filter(a => a.groups.includes(selected) && Number(a.term || 1) === term && a.competenceKind === k)
      .reduce((sum, a) => sum + Number(a.weight || 0), 0);
    const pct = Math.min(total, 100);
    return `<div class="card weight-card"><div class="eyebrow">Étape ${term}</div><h3>${competenceLabel(k)}</h3><div class="progress"><span style="width:${pct}%"></span></div><div class="weight-line"><strong>${formatNumber(total)} / 100 %</strong><span class="muted">${total > 100 ? `+${formatNumber(total - 100)} %` : `${formatNumber(Math.max(0, 100 - total))} % restant`}</span></div></div>`;
  }).join("");

  const list = state.teacherAssignments.filter(a => a.groups.includes(selected) && Number(a.term || 1) === term).slice(0, 8);
  $("recentTitle").textContent = `Travaux du groupe ${selected}`;
  $("recentAssignments").innerHTML = assignmentCards(list);
  wireAssignmentCards($("recentAssignments"));
}

function assignmentCards(list) {
  if (!list.length) return '<div class="card" style="padding:28px">Aucun travail pour ce groupe.</div>';
  return list.map(a => `
    <article class="card assignment-card" data-id="${a.id}">
      <div>
        <h3>${esc(a.title)}</h3>
        <div class="assignment-meta">
          <span class="pill">${competenceLabel(a.competenceKind)}</span>
          <span class="pill gray">Étape ${a.term || "à choisir"}</span>
          <span class="pill gray">${a.reportCardEnabled === false ? "Non porté au bulletin" : a.reportCardEnabled === true ? "Porté au bulletin" : "Bulletin à vérifier"}</span>
          ${a.reportCardEnabled && a.weight == null ? '<span class="pill amber">Pondération à vérifier</span>' : ""}
          ${a.weight !== null ? `<span class="pill gray">${formatNumber(a.weight)} %</span>` : ""}
          <span class="pill ${a.mozaikSyncStatus === "synced" ? "green" : a.mozaikSyncStatus === "dirty" ? "amber" : a.mozaikSyncStatus === "error" ? "red" : "gray"}">${a.mozaikSyncStatus === "synced" ? "Mozaïk synchronisé" : a.mozaikSyncStatus === "dirty" ? "Modifié" : a.mozaikSyncStatus === "error" ? "Erreur Mozaïk" : "Non synchronisé"}</span>
        </div>
      </div>
      <div class="assignment-side">
        <div class="metric"><strong>${a.gradedCount}/${a.studentCount}</strong><span class="muted">notes</span></div>
        <div class="metric"><strong>${formatGradePercent(a.average, a.maxScore)}</strong><span class="muted">moyenne</span></div>
      </div>
    </article>`).join("");
}

function wireAssignmentCards(root) {
  root?.querySelectorAll(".assignment-card").forEach(c => c.onclick = () => openAssignment(c.dataset.id));
}

function renderAssignmentList() {
  const q = $("assignmentSearch")?.value.trim().toLowerCase() || "";
  const g = state.dashboardGroup || "";
  const term = Number(state.dashboardTerm || 1);
  $('assignmentTermFilter').value = String(term);
  $("assignmentGroupFilter").value = g;
  const heading = document.querySelector("#assignmentsView h1");
  if (heading) heading.textContent = `Travaux du groupe ${g}`;
  const k = $("assignmentCompetenceFilter")?.value || "";
  const list = state.teacherAssignments.filter(a => (!q || a.title.toLowerCase().includes(q)) && (!g || a.groups.includes(g)) && (!k || a.competenceKind === k) && Number(a.term || 1) === term);
  $("assignmentList").innerHTML = assignmentCards(list);
  wireAssignmentCards($("assignmentList"));
}

["assignmentSearch", "assignmentCompetenceFilter"].forEach(id => $(id)?.addEventListener("input", renderAssignmentList));
$("assignmentGroupFilter")?.addEventListener("input", () => selectDashboardGroup($("assignmentGroupFilter").value, true));
$("showAllAssignments").onclick = () => selectDashboardGroup(state.dashboardGroup, true);
async function selectDashboardTerm(value) {
  if (!['1','2','3'].includes(String(value))) return;
  if (await prepareAssignmentNavigation()) {
    state.dashboardTerm = String(value);
    localStorage.setItem('results_dashboard_term', state.dashboardTerm);
    renderDashboard(); renderAssignmentList();
  } else {
    $('dashboardTermSelect').value = $('assignmentTermFilter').value = state.dashboardTerm || '1';
  }
}
$('dashboardTermSelect').addEventListener('change', () => selectDashboardTerm($('dashboardTermSelect').value));
$('assignmentTermFilter').addEventListener('change', () => selectDashboardTerm($('assignmentTermFilter').value));

async function newAssignment() {
  if (!await prepareAssignmentNavigation()) return false;
  if (state.yearContext && !state.yearContext.isActive) { notify('Crée les nouveaux travaux dans l’année active.', 'error'); return false; }
  const activeGroups = activeAssignmentGroups();
  if (!activeGroups.length) { notify('Aucun groupe actif. Charge une liste d’élèves avant de créer un travail.', 'error'); return false; }
  const revision = state.navigationRevision = (state.navigationRevision || 0) + 1;
  const {schoolYear,teacherToken,dashboardGroup}=state;
  let proposedTerm=null;
  try {
    const preference=await api(TEACHER_ENDPOINT,{action:'importTerm',token:teacherToken,schoolYear});
    if(Number(preference.year)===Number(schoolYear)&&[1,2,3].includes(preference.term)) proposedTerm=preference.term;
  } catch { /* Leave the choice open when no preference can be verified. */ }
  if (revision!==state.navigationRevision || teacherToken!==state.teacherToken ||
      dashboardGroup!==state.dashboardGroup || schoolYear!==state.schoolYear) return false;
  state.creationOperationId = crypto.randomUUID();
  state.currentAssignment = {
    id: null,
    schoolYear: state.schoolYear,
    readOnly: false,
    isActiveYear: true,
    title: "Nouveau travail",
    competencies: ["Lecture"],
    competenceKind: "lecture",
    weight: null,
    maxScore: 10,
    groups: [activeGroups.includes(state.dashboardGroup) ? state.dashboardGroup : activeGroups[0]],
    published: false,
    instructions: "",
    term: proposedTerm,
    activityDate: today(),
    activityType: "Évaluation",
    reportCardEnabled: true,
    resultsVisible: false,
    showInSchedule: true,
    homework: false,
    period: 3,
    mozaikSyncStatus: "not_synced",
  };
  state.currentStudents = [];
  state.detailGroup = state.currentAssignment.groups[0];
  setTeacherSection("detail");
  fillWorkPage();
  $("workSettings").open = true;
  renderGradeRows();
  $("syncMozaikBtn").disabled = true;
}
$("newAssignmentBtn").onclick = newAssignment;
$("newAssignmentBtn2").onclick = newAssignment;

$("backToAssignments").onclick = async () => {
  if (!await prepareAssignmentNavigation()) return;
  const revision = state.navigationRevision = (state.navigationRevision || 0) + 1;
  const group = state.detailGroup || state.dashboardGroup;
  await refreshTeacherData();
  if (revision !== state.navigationRevision) return;
  activateAssignmentGroup(group);
  setTeacherSection("assignments");
  renderAssignmentList();
  setGroupRoute("", group);
};

async function openAssignment(id) {
  const revision = await beginAssignmentOpen();
  if (revision === null) return false;
  const d = await api(TEACHER_ENDPOINT, { action: "teacherAssignment", token: state.teacherToken, assignmentId: id });
  if (d.splitRequired) {
    const selected = await window.CardinalGestionImports?.resolveOldWork(d);
    return selected ? openAssignment(selected) : false;
  }
  if (!acceptAssignmentOpen(d, revision)) return false;
  state.currentStudents = d.students || [];
  setTeacherSection("detail");
  fillWorkPage();
  renderGradeRows();
  await refreshSyncState();
  setTimeout(pingExtension, 100);
  return true;
}

function updateVisibilityLabels() {
  const published = $("topPublishedToggle").checked;
  const mozaik = $("topMozaikVisibleToggle").checked;
  $("platformVisibilityText").textContent = published ? "Visible" : "Masqué";
  $("mozaikVisibilityText").textContent = mozaik ? "Visible" : "Masqué";
}

function fillWorkPage() {
  const a = state.currentAssignment;
  if (!a) return;
  window.CardinalGroupUI?.refresh();
  if (state.gradeViewAssignmentId !== a.id) {
    state.gradeViewAssignmentId = a.id;
    $("gradeFilter").value = 'all';
    $("studentSearch").value = '';
  }
  $("failureThreshold").value = String(state.passingThreshold ?? 60);
  $("workTitle").textContent = a.title;
  $("splitAssignmentBtn")?.classList.toggle('hidden', !a.id || a.groups.length < 2);
  $("saveAssignmentBtn").disabled = !!a.id && a.groups.length > 1;
  $("detailGroupSelect").innerHTML = a.groups.map(g => `<option value="${g}">Groupe ${g}</option>`).join("");
  $("detailGroupSelect").value = state.detailGroup || a.groups[0] || "";
  $("editTitle").value = a.title || "";
  $("editCompetenceKind").value = a.competenceKind || "lecture";
  const typeSelect=$("editActivityType");
  typeSelect.querySelector('option[data-existing-type]')?.remove();
  const type=a.activityType||'Évaluation';
  if(![...typeSelect.options].some(option=>option.value===type)){
    const option=document.createElement('option');
    option.dataset.existingType='1';option.value=type;option.textContent=type;
    typeSelect.append(option);
  }
  typeSelect.value=type;
  $("editMaxScore").value = a.maxScore ?? "";
  $("editWeight").value = a.weight ?? "";
  $("editTerm").value = String(a.term ?? "");
  $("editActivityDate").value = a.activityDate || "";
  $("editPeriod").value = a.period || 3;
  $("topPublishedToggle").checked = !!a.published;
  $("topMozaikVisibleToggle").checked = !!a.resultsVisible;
  $("editReportCard").checked = !!a.reportCardEnabled;
  updateWorkSummary();
  $("editShowSchedule").checked = a.showInSchedule !== false;
  $("editHomework").checked = !!a.homework;
  $("editInstructions").value = a.instructions || "";
  document.querySelectorAll("#groupChoices input").forEach(i => {
    i.checked = a.groups.includes(i.value);
    i.disabled = !!a.id;
  });
  $("syncMozaikBtn").disabled = !a.id || !(a.maxScore > 0);
  updateVisibilityLabels();
  window.CardinalSchoolYears?.applyAssignmentAccess(a);
}

function updateWorkSummary(){
  const bulletin=$('editReportCard').checked;
  const weight=$('editWeight').value;
  const term=$('editTerm').value;
  const max=Number($('editMaxScore').value);
  const check=bulletin && weight==='';
  const pill=(text,style='gray')=>'<span class="pill '+style+'">'+esc(text)+'</span>';
  $('workMeta').innerHTML=pill(competenceLabel($('editCompetenceKind').value),'')+
    pill('Étape '+(term||'à choisir'))+pill($('editActivityType').value)+
    pill(bulletin?'Porté au bulletin':'Non porté au bulletin')+
    (check?pill('Pondération à vérifier','amber'):weight!==''?pill(formatNumber(Number(weight))+' %'):'')+
    pill(max>0?'Note sur '+formatNumber(max):'Maximum à compléter');
  $('editWeightNotice').textContent=check?'Vérifie la pondération avant l’envoi à Mozaïk.':'';
}
for(const id of ['editReportCard','editWeight','editTerm','editActivityType','editMaxScore','editCompetenceKind']){
  $(id).addEventListener('input',updateWorkSummary);
}
function collectAssignment() {
  const kind = $("editCompetenceKind").value;
  return {
    id: state.currentAssignment?.id || null,
    title: $("editTitle").value.trim(),
    competenceKind: kind,
    competencies: competencyArray(kind),
    weight: $("editWeight").value === "" ? null : Number($("editWeight").value),
    maxScore: String($("editMaxScore").value).trim() === "" ? null : Number($("editMaxScore").value),
    importState: String($("editMaxScore").value).trim() === "" ? "metadata_only" : "ready",
    groups: [...document.querySelectorAll("#groupChoices input:checked")].map(i => i.value),
    published: $("topPublishedToggle").checked,
    instructions: $("editInstructions").value,
    term: Number($("editTerm").value),
    activityDate: $("editActivityDate").value,
    activityType: $("editActivityType").value,
    reportCardEnabled: $("editReportCard").checked,
    resultsVisible: $("topMozaikVisibleToggle").checked,
    showInSchedule: $("editShowSchedule").checked,
    homework: $("editHomework").checked,
    period: Number($("editPeriod").value || 3),
  };
}

let assignmentSavePromise = null;
let assignmentSaveError = null;
async function saveAssignmentSettings({ quiet = false } = {}) {
  if (assignmentSavePromise) return assignmentSavePromise;
  const payload = collectAssignment();
  if (payload.term===0) throw new Error('Choisis une étape pour le travail.');
  if (!payload.id) state.creationOperationId ||= crypto.randomUUID();
  const operationId = payload.id ? undefined : state.creationOperationId;
  assignmentSaveError = null;
  assignmentSavePromise = (async () => {
    if (!quiet) $("saveState").textContent = "Enregistrement…";
    let d = await api(TEACHER_ENDPOINT, { action: "saveAssignment", token: state.teacherToken, assignment: payload, operationId });
    if (d.previewRequired) {
      if (!window.CardinalAssignmentActions?.reviewPreview) throw new Error("Actualise Gestion pour afficher l’aperçu des notes.");
      d = await window.CardinalAssignmentActions.reviewPreview(d);
    }
    const id = d.assignments?.find(a => a.groupCode === state.dashboardGroup)?.id || d.assignmentId || d.id;
    const updated = await api(TEACHER_ENDPOINT, { action: "teacherAssignment", token: state.teacherToken, assignmentId: id });
    state.currentAssignment = updated.assignment;
    state.currentStudents = updated.students || state.currentStudents;
    state.detailGroup = state.currentAssignment.groups.includes(state.detailGroup) ? state.detailGroup : state.currentAssignment.groups[0];
    state.creationOperationId = null;
    fillWorkPage();
    renderGradeRows();
    await refreshTeacherData();
    await refreshSyncState();
    $("saveState").textContent = "Enregistré";
    return state.currentAssignment;
  })();
  try { return await assignmentSavePromise; }
  catch (error) { assignmentSaveError = error; $("saveState").textContent = "Modifications non enregistrées"; throw error; }
  finally { assignmentSavePromise = null; }
}
window.cardinalFlushPendingAssignmentSaves = async () => {
  if (assignmentSavePromise) await assignmentSavePromise;
  if (assignmentSaveError) throw assignmentSaveError;
};

$("saveAssignmentBtn").onclick = async () => {
  try {
    await saveAssignmentSettings();
    notify("Paramètres enregistrés.");
  } catch (e) {
    $("saveState").textContent = "";
    notify(e.message, "error");
  }
};

async function saveTopVisibility() {
  updateVisibilityLabels();
  if (!state.currentAssignment?.id) return;
  try {
    $("saveState").textContent = "Enregistrement...";
    await saveAssignmentSettings({ quiet: true });
    $("saveState").textContent = "Enregistré";
    notify("Visibilité mise à jour.");
  } catch (e) {
    fillWorkPage();
    notify(e.message, "error");
  }
}
$("topPublishedToggle").addEventListener("change", saveTopVisibility);
$("topMozaikVisibleToggle").addEventListener("change", saveTopVisibility);

$("detailGroupSelect").onchange = async () => {
  state.detailGroup = $("detailGroupSelect").value;
  renderGradeRows();
  await refreshSyncState();
};
let gradeViewRevision = 0;
async function changeGradeView() {
  const revision = ++gradeViewRevision;
  const assignmentId = state.currentAssignment?.id, navigation = state.navigationRevision;
  if (!await prepareAssignmentNavigation() || revision !== gradeViewRevision || assignmentId !== state.currentAssignment?.id || navigation !== state.navigationRevision) return;
  renderGradeRows();
}
$("studentSearch").addEventListener("input", changeGradeView);
$("gradeFilter").addEventListener("change", changeGradeView);
$("failureThreshold").addEventListener("change", async () => {
  const value = Number($("failureThreshold").value);
  if ($("failureThreshold").value === '' || !Number.isFinite(value) || value < 0 || value > 100) {
    $("failureThreshold").value = String(state.passingThreshold ?? 60);
    notify('Le seuil doit être entre 0 et 100 %.', 'error'); return;
  }
  state.passingThreshold = value;
  localStorage.setItem('results_passing_threshold:' + (state.teacherEmail || ''), String(value));
  await changeGradeView();
});

function gradePercentage(grade, max) {
  if (grade === null || grade === undefined || grade === '' || max === null || max === undefined || max === '') return null;
  const n = Number(grade), denominator = Number(max);
  return Number.isFinite(n) && n >= 0 && Number.isFinite(denominator) && denominator > 0 && Number.isFinite(n / denominator * 100) ? n / denominator * 100 : null;
}
function formatGradePercent(grade, max, threshold) {
  const value = gradePercentage(grade, max);
  if (value === null) return '—';
  // A failing boundary value must not be rounded up to a displayed passing score.
  const display = threshold !== undefined && value < threshold && Math.round(value * 10) / 10 >= threshold ? Math.floor(value * 100) / 100 : value;
  return `${formatNumber(display, 2)} %`;
}
function isFailingGrade(grade, max, threshold = 60) {
  const percentage = gradePercentage(grade, max);
  return percentage !== null && percentage < threshold;
}
function passingThreshold() {
  const raw = $("failureThreshold")?.value;
  const n = raw === '' || raw == null ? Number(state.passingThreshold ?? 60) : Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 60;
}
function updateGradeSummary() {
  const group = state.currentStudents.filter(s => !state.detailGroup || s.group === state.detailGroup);
  const threshold = passingThreshold(), max = state.currentAssignment?.maxScore;
  const failures = group.filter(s => isFailingGrade(s.grade, max, threshold)).length;
  const ungraded = group.filter(s => s.grade === null || s.grade === undefined || s.grade === '').length;
  const rendered = [...$('studentRows').querySelectorAll('tr[data-email]')];
  const count = rendered.length ? rendered.filter(row => !row.hidden).length : visibleStudents().length;
  if ($('gradeSummary')) $('gradeSummary').textContent = `${count} / ${group.length} élèves affichés · ${failures} échec${failures > 1 ? 's' : ''} · ${ungraded} non noté${ungraded > 1 ? 's' : ''}`;
}
function updateGradeRowState(input, grade) {
  const row = input.closest('tr');
  const failing = isFailingGrade(grade, state.currentAssignment?.maxScore, passingThreshold());
  row?.classList.toggle('grade-failing', failing);
  const badge = row?.querySelector('.grade-status');
  if (badge) { badge.textContent = failing ? 'Échec' : ''; badge.hidden = !failing; }
}
function syncGradeFilterRows() {
  const onlyFailures = $('gradeFilter')?.value === 'failures';
  for (const row of $('studentRows').querySelectorAll('tr[data-email]')) {
    const s = state.currentStudents.find(s => s.email === row.dataset.email);
    const input = row.querySelector('.grade-input');
    if (!s || !input) continue;
    updateGradeRowState(input, s.grade);
    // Keep the focused editor in place until the teacher leaves it.
    row.hidden = onlyFailures && !isFailingGrade(s.grade, state.currentAssignment.maxScore, passingThreshold()) && !row.contains(document.activeElement) && !input.classList.contains('error') && !input.classList.contains('saving');
  }
  const empty = $('gradeFilterEmpty');
  if (empty) empty.hidden = [...$('studentRows').querySelectorAll('tr[data-email]')].some(row => !row.hidden);
  updateGradeSummary();
}

function gradeValue(raw, max) {
  let s = String(raw ?? "").trim();
  if (!s) return { grade: null, text: "" };
  if (s.includes("/")) s = s.split("/")[0].trim();
  s = s.replace(/\s/g, "").replace(",", ".");
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error("Entre une note valide.");
  if (n < 0 || n > Number(max)) throw new Error(`La note doit être entre 0 et ${formatNumber(max)}.`);
  return { grade: n, text: formatNumber(n, 3) };
}
function updatePercent(input, grade) {
  const td = input.closest("tr")?.querySelector(".percent-value");
  if (td) td.textContent = formatGradePercent(grade, state.currentAssignment.maxScore, passingThreshold());
  updateGradeRowState(input, grade);
}
function visibleStudents() {
  const q = $("studentSearch").value.trim().toLowerCase();
  const g = state.detailGroup;
  return state.currentStudents
    .filter(s => (!g || s.group === g) && (!q || String(s.name || '').toLowerCase().includes(q) || String(s.email || '').toLowerCase().includes(q)) && ($('gradeFilter')?.value !== 'failures' || isFailingGrade(s.grade, state.currentAssignment.maxScore, passingThreshold())))
    .sort((a, b) => String(a.lastName || a.name || '').localeCompare(String(b.lastName || b.name || ''), "fr", { sensitivity: "base" }) || String(a.firstName || '').localeCompare(String(b.firstName || ''), "fr", { sensitivity: "base" }));
}
function renderGradeRows() {
  if (!state.currentAssignment) return;
  const list = visibleStudents();
  const max = state.currentAssignment.maxScore;
  $("studentRows").innerHTML = list.length ? list.map(s => `
    <tr data-email="${esc(s.email)}" class="${isFailingGrade(s.grade, max, passingThreshold()) ? 'grade-failing' : ''}">
      <td class="student-last">${esc(s.lastName || s.name)}</td>
      <td>${esc(s.firstName || "")}</td>
      <td><div class="grade-input-wrap"><input class="grade-input" type="text" inputmode="decimal" autocomplete="off" ${max > 0 ? '' : 'disabled aria-label="Complète le maximum du travail"'} data-email="${esc(s.email)}" data-original-value="${esc(s.grade == null ? '' : formatNumber(s.grade, 3))}" value="${s.grade == null ? "" : formatNumber(s.grade, 3)}"><span class="max-score">/ ${max > 0 ? formatNumber(max) : 'À compléter'}</span></div></td>
      <td><span class="percent-value">${formatGradePercent(s.grade, max, passingThreshold())}</span><span class="grade-status"${isFailingGrade(s.grade, max, passingThreshold()) ? '' : ' hidden'}>${isFailingGrade(s.grade, max, passingThreshold()) ? 'Échec' : ''}</span></td>
      <td><button class="detail-btn" tabindex="-1" data-email="${esc(s.email)}" type="button">•••</button></td>
    </tr>`).join("") + '<tr id="gradeFilterEmpty" hidden><td colspan="5" class="grade-empty">Aucun échec pour cette sélection.</td></tr>' : `<tr><td colspan="5" class="grade-empty">${$('gradeFilter')?.value === 'failures' ? 'Aucun échec pour cette sélection.' : 'Aucun élève pour cette sélection.'}</td></tr>`;
  updateGradeSummary();
  wireGradeInputs();
  window.CardinalSchoolYears?.applyAssignmentAccess(state.currentAssignment);
}
function wireGradeInputs() {
  const inputs = [...document.querySelectorAll(".grade-input")];
  inputs.forEach((input, index) => {
    input.addEventListener("focus", () => input.select());
    input.addEventListener("input", () => {
      if (input.value.includes(".")) {
        const p = input.selectionStart;
        input.value = input.value.replace(/\./g, ",");
        try { input.setSelectionRange(p, p); } catch {}
      }
      try {
        updatePercent(input, gradeValue(input.value, state.currentAssignment.maxScore).grade);
      } catch {
        updatePercent(input, null);
      }
    });
    input.addEventListener("blur", async () => { await commitGrade(input); syncGradeFilterRows(); });
    input.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== "Tab") return;
      e.preventDefault();
      commitGrade(input);
      const dir = e.shiftKey ? -1 : 1;
      let nextIndex = index + dir;
      while (inputs[nextIndex]?.closest('tr')?.hidden) nextIndex += dir;
      const next = inputs[nextIndex];
    if (next) {
        next.focus();
        next.select();
      }
    });
  });
  document.querySelectorAll(".detail-btn").forEach(b => b.onclick = () => openStudentDialog(b.dataset.email));
}
async function commitGrade(input) {
  if (input.cardinalSavePending) {
    const desired = input.value;
    const assignmentId = state.currentAssignment?.id, token = state.teacherToken;
    await input.cardinalSavePending;
    if (assignmentId !== state.currentAssignment?.id || token !== state.teacherToken) return;
    input.value = desired;
    return commitGrade(input);
  }
  const task = performGradeCommit(input);
  input.cardinalSavePending = task;
  try { await task; }
  finally { if (input.cardinalSavePending === task) delete input.cardinalSavePending; }
}
async function performGradeCommit(input) {
  if (state.currentAssignment?.readOnly) return;
  const assignmentId = state.currentAssignment?.id, token = state.teacherToken;
  const email = input.dataset.email;
  const s = state.currentStudents.find(x => x.email === email);
  if (!s) return;
  // Preserve full stored precision when the rendered field was never changed.
  if (input.dataset.originalValue !== undefined && input.value.trim() === input.dataset.originalValue.trim()) {
    input.classList.remove('error');
    updatePercent(input, s.grade); syncGradeFilterRows(); return;
  }
  let parsed;
  try {
    parsed = gradeValue(input.value, state.currentAssignment.maxScore);
  } catch (e) {
    input.classList.add("error");
    $("gradeSaveState").textContent = e.message;
    setTimeout(() => {
      input.value = s.grade === null ? "" : formatNumber(s.grade, 3);
      input.classList.remove("error");
      updatePercent(input, s.grade);
    }, 1000);
    return;
  }
  const old = s.grade;
  if ((old === null && parsed.grade === null) || (old !== null && parsed.grade !== null && Number(old) === Number(parsed.rawGrade ?? parsed.grade))) {
    input.value = old === null ? '' : formatNumber(old, 3);
    input.dataset.originalValue = input.value;
    updatePercent(input, old);
    syncGradeFilterRows();
    return;
  }
  s.grade = parsed.grade;
  input.value = parsed.text;
  input.dataset.originalValue = parsed.text;
  input.classList.remove("error", "saved");
  input.classList.add("saving");
  updatePercent(input, parsed.grade);
  $("gradeSaveState").textContent = "Enregistrement...";
  try {
    await api(TEACHER_ENDPOINT, {
      action: "saveResult",
      token,
      assignmentId,
      schoolYear: state.currentAssignment.schoolYear,
      email: s.email,
      response: s.response,
      grade: parsed.grade,
      rawGrade: parsed.rawGrade,
      feedback: s.feedback,
      visible: s.visible !== false,
    });
    if (assignmentId !== state.currentAssignment?.id || token !== state.teacherToken) { input.classList.remove('saving'); return; }
    input.classList.add("saved");
    input.dataset.originalValue = parsed.text;
    $("gradeSaveState").textContent = "Enregistré";
    state.currentAssignment.mozaikSyncStatus = "dirty";
    // A status read failure must not undo a grade already acknowledged by the server.
    try { await refreshSyncState(); } catch {}
    input.classList.remove('saving');
    syncGradeFilterRows();
    setTimeout(() => input.classList.remove("saved"), 700);
  } catch (e) {
    s.grade = old;
    input.value = old === null ? "" : formatNumber(old, 3);
    input.dataset.originalValue = input.value;
    input.classList.remove("saving");
    input.classList.add("error");
    updatePercent(input, old);
    syncGradeFilterRows();
    $("gradeSaveState").textContent = e.message;
  }
}

function openStudentDialog(email) {
  const s = state.currentStudents.find(x => x.email === email);
  if (!s) return;
  state.currentStudent = s;
  $("dialogStudentMeta").textContent = `Groupe ${s.group} · ${s.email}`;
  $("dialogStudentName").textContent = s.name;
  $("dialogResponse").textContent = s.response || "Aucune réponse enregistrée.";
  $("dialogFeedback").value = s.feedback || "";
  $("dialogFeedback").disabled = !!state.currentAssignment?.readOnly;
  $("saveFeedbackBtn").disabled = !!state.currentAssignment?.readOnly;
  $("resultDialog").showModal();
}
$("closeResultDialog").onclick = () => $("resultDialog").close();
$("saveFeedbackBtn").onclick = async () => {
  if (state.currentAssignment?.readOnly) return;
  const s = state.currentStudent;
  if (!s) return;
  try {
    const feedback = $("dialogFeedback").value;
    await api(TEACHER_ENDPOINT, {
      action: "saveResult",
      token: state.teacherToken,
      assignmentId: state.currentAssignment.id,
      email: s.email,
      response: s.response,
      grade: s.grade,
      feedback,
      visible: true,
    });
    s.feedback = feedback;
    $("resultDialog").close();
    notify("Rétroaction enregistrée.");
  } catch (e) {
    notify(e.message, "error");
  }
};

async function refreshSyncState() {
  if (!state.currentAssignment?.id) return;
  const assignmentId = state.currentAssignment.id;
  const group = state.detailGroup;
  const revision = state.navigationRevision;
  try {
    const d = await api(SYNC_ENDPOINT, { action: "status", teacherToken: state.teacherToken, assignmentId });
    if (revision !== state.navigationRevision || assignmentId !== state.currentAssignment?.id || group !== state.detailGroup) return;
    state.syncLinks = d.links || [];
    state.pendingSyncJobs = (d.pendingJobs || []).filter(job => job.groupCode === group);
    const resumeButton = $("resumeMozaikBtn");
    if (resumeButton) {
      const onePending = state.pendingSyncJobs.length === 1 ? state.pendingSyncJobs[0] : null;
      resumeButton.classList.toggle('hidden', !onePending);
      resumeButton.dataset.jobId = onePending?.jobId || '';
    }
    const recoverButton = $("recoverMozaikBtn");
    if (recoverButton) {
      const onePending = state.pendingSyncJobs.length === 1 ? state.pendingSyncJobs[0] : null;
      recoverButton.classList.toggle('hidden', !onePending);
      recoverButton.dataset.jobId = onePending?.jobId || '';
    }
    const cancelButton = $("cancelMozaikBtn");
    if (cancelButton) {
      // Only one known pending job for this exact assignment and group may be cancelled.
      // The authenticated backend independently decides whether any grade write is possible.
      const pending = state.pendingSyncJobs.length === 1 ? state.pendingSyncJobs[0] : null;
      const permitted = pending && ['claimed', 'planned'].includes(String(pending.phase || ''));
      cancelButton.classList.toggle('hidden', !permitted);
      cancelButton.dataset.jobId = permitted ? String(pending.jobId) : '';
    }
    const link = state.syncLinks.find(x => x.group_code === state.detailGroup);
    const btn = $("syncMozaikBtn");
    if (!link) {
      $("syncState").textContent = "Pas encore synchronisé avec Mozaïk.";
      btn.textContent = "Envoyer dans Mozaïk";
      return;
    }
    if (link.sync_status === "synced") {
      $("syncState").textContent = `Synchronisé${link.last_result_count != null ? ` · ${link.last_result_count} note${Number(link.last_result_count) === 1 ? "" : "s"}` : ""}`;
      btn.textContent = "Mettre à jour Mozaïk";
    } else if (link.sync_status === "dirty") {
      $("syncState").textContent = "Modifications non synchronisées.";
      btn.textContent = "Mettre à jour Mozaïk";
    } else if (link.sync_status === "error") {
      $("syncState").textContent = link.last_error ? `Dernière erreur : ${link.last_error}` : "La dernière synchronisation a échoué.";
      btn.textContent = "Réessayer la synchro";
    } else {
      $("syncState").textContent = "Synchronisation en attente.";
      btn.textContent = "Envoyer dans Mozaïk";
    }
  } catch (e) {
    if (revision !== state.navigationRevision || assignmentId !== state.currentAssignment?.id || group !== state.detailGroup) return;
    $("syncState").textContent = e.message;
  }
}

function validateMozaikGrades() {
  const rows = state.currentStudents.filter(s => s.group === state.detailGroup && s.grade !== null && s.grade !== undefined);
  const tooPrecise = rows.filter(s => decimalPlaces(Number(s.grade)) > 1);
  if (tooPrecise.length) {
    throw new Error(`${tooPrecise.length} note${tooPrecise.length === 1 ? " comporte" : "s comportent"} plus d’une décimale. Corrige-les avant la synchro Mozaïk.`);
  }
}

$("syncMozaikBtn").onclick = async () => {
  if (!state.currentAssignment?.id) return;
  const btn = $("syncMozaikBtn");
  let job = null;
  let completed = false;
  try {
    btn.disabled = true;
    btn.textContent = "Préparation...";
    $("syncState").textContent = "Préparation de la synchronisation...";
    pingExtension();
    await new Promise(r => setTimeout(r, 220));
    if (!state.extensionReady) throw new Error("Extension Chrome non détectée. Recharge l’extension puis cette page.");

    await saveAssignmentSettings({ quiet: true });
    const group = state.detailGroup;
    if (!group) throw new Error("Choisis un groupe.");
    validateMozaikGrades();

    await api(SYNC_ENDPOINT, {
      action: "prepare",
      teacherToken: state.teacherToken,
      assignmentId: state.currentAssignment.id,
      groupCode: group,
      settings: {
        term: Number(state.currentAssignment.term || 1),
        activityDate: state.currentAssignment.activityDate || today(),
        period: Number(state.currentAssignment.period || 3),
        weight: state.currentAssignment.weight ?? 0,
        competenceKind: state.currentAssignment.competenceKind,
        reportCardEnabled: !!state.currentAssignment.reportCardEnabled,
        resultsVisible: !!state.currentAssignment.resultsVisible,
        showInSchedule: state.currentAssignment.showInSchedule !== false,
        homework: !!state.currentAssignment.homework,
      },
    });
    job = await api(SYNC_ENDPOINT, { action: "claimLatest", teacherToken: state.teacherToken });

    btn.textContent = "Connexion à Mozaïk...";
    $("syncState").textContent = "Mozaïk s’ouvre automatiquement. Connecte-toi au besoin, la synchronisation continuera toute seule.";
    const result = await sendToExtension({...job.payload, syncJob:{jobId:job.jobId,claimToken:job.claimToken,endpoint:SYNC_ENDPOINT,apiKey:PUBLIC_KEY}});

    let completeResponse;
    try {
      completeResponse = await api(SYNC_ENDPOINT, {
        action: "complete",
        jobId: job.jobId,
        claimToken: job.claimToken,
        success: result?.success === true,
        activityId: result?.activityId || "",
        competenceCode: result?.competenceCode || "",
        syncedCount: result?.syncedCount || 0,
        verified: result?.verified === true,
        verifiedCount: result?.verifiedCount ?? 0,
        message: result?.message || "",
      });
      completed = true;
    } catch (completeError) {
      if (result?.success) {
        throw new Error(`Mozaïk a reçu les notes, mais la plateforme n’a pas pu enregistrer la confirmation. Vérifie Mozaïk avant de réessayer. ${completeError.message}`);
      }
      throw completeError;
    }

    if (!result?.success) throw new Error(result?.message || completeResponse?.message || "La synchronisation a échoué.");

    const label = result.competenceLabel || competenceLabel(state.currentAssignment.competenceKind);
    $("syncState").textContent = `Synchronisation réussie : ${result.syncedCount} note${result.syncedCount === 1 ? "" : "s"} envoyée${result.syncedCount === 1 ? "" : "s"} · ${label}.`;
    notify(`Synchronisation réussie : ${result.syncedCount} note${result.syncedCount === 1 ? "" : "s"} envoyée${result.syncedCount === 1 ? "" : "s"} dans Mozaïk.`);
    await refreshSyncState();
  } catch (e) {
    if (job && !completed) {
      try {
        await api(SYNC_ENDPOINT, {
          action: "complete",
          jobId: job.jobId,
          claimToken: job.claimToken,
          success: false,
          activityId: "",
          competenceCode: "",
          syncedCount: 0,
          message: e.message,
        });
      } catch {}
    }
    $("syncState").textContent = e.message;
    notify(e.message, "error");
  } finally {
    btn.disabled = false;
    await refreshSyncState();
  }
};

(async function restore() {
  show(loginView, false);
  show(studentView, false);
  show(teacherView, false);
  show(bootView, true);
  if (state.teacherToken) {
    try {
      await loadTeacherDashboard();
      return;
    } catch {
      localStorage.removeItem("results_teacher_token");
      state.teacherToken = "";
    }
  }
  if (state.studentToken) {
    try {
      await loadStudentDashboard();
      return;
    } catch {
      sessionStorage.removeItem("results_student_token");
      state.studentToken = "";
    }
  }
  show(bootView, false);
  show(loginView, true);
  show(logoutBtn, false);
})();
