'use strict';
(function () {
  const L = window.Logic;
  const ACCENTS = [['Rot', '#e2231a'], ['Blaugrün', '#2d6a73'], ['Violett', '#7c4dde'], ['Blau', '#2f6fdb'], ['Grün', '#2e8b57'], ['Orange', '#e07b1a'], ['Schwarz', '#262626']];
  const PROJECT_COLORS = ['#e0523f', '#e8873a', '#d4a72c', '#5aa469', '#3aa6a0', '#4a86d8', '#8a6cd0', '#c8629a', '#8f8f8f'];

  // ---------- Speicher: Electron (Datei) oder Browser (localStorage) ----------
  const storage = window.api || {
    load: async () => localStorage.getItem('tagwerk-daten'),
    save: async (json) => { localStorage.setItem('tagwerk-daten', json); return true; },
  };

  let state = L.emptyState();
  let today = L.todayISO();
  const ui = { offset: 0, view: 'week', month: null, mode: 'closed', projectId: null, page: 0, reorder: false, renamingList: null, focus: null, showDone: false, mStart: null, mCount: 0, mTarget: null };
  let drag = null; // {kind:'todo'|'list', id}

  let saveTimer = null;
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 150); }
  let saveWarned = false;
  function backup(label, force, json) {
    if (!window.TagwerkBackup) return;
    try { window.TagwerkBackup.add(json || JSON.stringify(state), label, force); } catch (e) { /* Sicherung ist optional */ }
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { L.syncPreps(state, today, Date.now()); } catch (e) { console.error(e); } // Vorbereitungsaufgaben zu Fristen
    L.touch(state, Date.now()); // Änderungszeitpunkte und Löschvermerke für den Abgleich zwischen Geräten
    const json = JSON.stringify(state);
    const done = Promise.resolve().then(() => storage.save(json)).catch((e) => {
      console.error('Speichern fehlgeschlagen', e);
      if (!saveWarned) { saveWarned = true; toast('Achtung: Die Daten konnten nicht gespeichert werden (Speicher voll oder gesperrt). Bitte unter „Sicherungen“ eine Datei herunterladen.'); }
    });
    backup('automatisch', false, json);
    if (window.TagwerkSync) window.TagwerkSync.changed();
    return done;
  }
  window.addEventListener('pagehide', flush);

  // ---------- Hilfsfunktionen ----------
  const $ = (sel) => document.querySelector(sel);
  const fmtWeekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
  const fmtDate = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtShort = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' });
  const fmtUnderF = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: 'short' });
  const fmtUnder = (iso) => fmtUnderF.format(L.parseISO(iso)).replace(/\./g, '').replace(/\s+/g, ' ').trim(); // „08 Nov“
  const fmtMonth = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
  const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
  const fmtMon = new Intl.DateTimeFormat('de-DE', { month: 'short' });
  const fmtFull = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const fmtMid = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
    mini: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="11" width="7" height="7" rx="1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    sync: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    sun: '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>',
    'chev-l': '<path d="M15 18l-6-6 6-6"/>',
    'chev-r': '<path d="M9 18l6-6-6-6"/>',
    'dbl-l': '<path d="M11 17l-5-5 5-5M18 17l-5-5 5-5"/>',
    'dbl-r': '<path d="M13 17l5-5-5-5M6 17l5-5-5-5"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    reorder: '<path d="M7 7l-4 5 4 5M17 7l4 5-4 5M3 12h18"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    'chev-d': '<path d="M6 9l6 6 6-6"/>',
    'chev-u': '<path d="M18 15l-6-6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    _x: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    note: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  };
  function icon(name) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name]; // feste, eigene Konstanten
    return svg;
  }
  function ibtn(name, label, onclick, extra) {
    return h('button', { type: 'button', class: 'ibtn' + (extra ? ' ' + extra : ''), title: label, 'aria-label': label, onclick, tabindex: extra === 'ghost' ? '-1' : null, 'aria-hidden': extra === 'ghost' ? 'true' : null }, icon(name));
  }

  /** Lesbare Schriftfarbe auf einer Projektfarbe. */
  function textOn(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.62 ? '#1f1f1f' : '#fff';
  }
  function badge(p) {
    const b = h('span', { class: 'pbadge', title: p.name }, p.code || L.deriveCode(p.name));
    if (p.internal) { b.classList.add('outline'); b.style.color = p.color; b.style.borderColor = p.color; }
    else { b.style.background = p.color; b.style.color = textOn(p.color); }
    return b;
  }

  const isFollow = (t) => !t.done && !!t.listId && !!(listById(t.listId) && listById(t.listId).followup);
  const isFrist = (t) => !t.done && !!t.listId && !!(listById(t.listId) && listById(t.listId).deadline);
  const span = () => state.settings.span || 'work';
  /** Datum anzeigen; Wochenenden brauchen die 7-Tage-Ansicht. */
  function showDate(iso) {
    ui.offset = L.daysBetween(today, iso);
    if (span() === 'work' && L.isWeekend(iso)) { state.settings.span = 'full'; saveSoon(); }
  }

  const projectById = (id) => state.projects.find((p) => p.id === id);
  const listById = (id) => state.lists.find((l) => l.id === id);
  const activeProjects = () => state.projects.filter((p) => !p.archived && !p.trashed);
  const firstActive = () => activeProjects()[0] || state.projects[0];
  const curProject = () => { const p = projectById(ui.projectId); return p && !p.archived && !p.trashed ? p : firstActive(); };
  // „Geplant“ steht links, sobald das Projekt datierte Aufgaben hat (ab dem zweiten Projekt und auf der Projektseite immer).
  const showPlanned = () => ui.mode === 'max' || activeProjects().indexOf(curProject()) > 0 || L.plannedForProject(state, curProject().id).length > 0;
  const mobileMq = window.matchMedia ? window.matchMedia('(max-width: 700px)') : { matches: false };
  if (mobileMq.addEventListener) mobileMq.addEventListener('change', () => render());
  const isMobile = () => !!mobileMq.matches;
  /** Spalten pro Seite im unteren Bereich: richtet sich nach der Fensterbreite (3 bis 6). */
  const perPage = () => (isMobile() ? 999 : Math.max(3, Math.min(6, Math.floor((window.innerWidth - 92) / 220))));
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - lastW) > 40) { lastW = window.innerWidth; render(); } });
  const PLANNED = { planned: true, id: 'planned' };
  const SACH = { sachstand: true, id: 'sachstand' }; // Spalte „Sachstand“ ganz hinten
  const MINUTES = { minutes: true, id: 'minutes' }; // Platzhalter-Spalte „Mitschriften“ hinter „Fristen“

  let toastTimer = null;
  function toast(message, undoFn) {
    const el = $('#toast');
    el.textContent = message;
    if (undoFn) {
      const b = h('button', { type: 'button', class: 'toast-btn' }, 'Rückgängig');
      b.addEventListener('click', () => { undoFn(); el.hidden = true; });
      el.append(' ', b);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, undoFn ? 7000 : 3500);
  }

  function withUndo(message, mutate) {
    const before = JSON.parse(JSON.stringify(state));
    backup('vor ' + message.replace(/\.$/, ''), true);
    mutate();
    const after = JSON.parse(JSON.stringify(state));
    saveSoon();
    render();
    toast(message, () => {
      // nur zurücknehmen, was diese Aktion verändert hat; alles Spätere (neue Mitschrift, Abgleich …) bleibt erhalten
      L.revertChanges(state, before, after, Date.now());
      state = L.normalize(JSON.parse(JSON.stringify(state)));
      if (!projectById(ui.projectId)) ui.projectId = firstActive().id;
      saveSoon();
      render();
    });
  }

  /** Rendert erst nach dem nächsten Klick (oder kurzer Wartezeit) – sonst geht der Klick verloren, der den Fokus entzogen hat. */
  let laterPending = false;
  function renderLater() {
    if (laterPending) return;
    laterPending = true;
    let tm = null;
    const go = () => {
      if (!laterPending) return;
      laterPending = false;
      window.removeEventListener('click', onClick, true);
      clearTimeout(tm);
      render();
    };
    const onClick = () => setTimeout(go, 0);
    window.addEventListener('click', onClick, true);
    tm = setTimeout(go, 1200);
  }

  // ---------- Aufgaben-Operationen ----------
  function addTodo(raw, where) {
    const parsed = L.parseInput(raw, activeProjects(), today);
    if (!parsed.text) return false;
    let date = parsed.date !== undefined ? parsed.date : where.date || null;
    const list = where.listId ? listById(where.listId) : null;
    const projectId = parsed.projectId !== undefined ? parsed.projectId : list ? list.projectId : null;
    if (list && parsed.date === undefined) date = null;
    const ask = !!list && !list.followup && parsed.date === undefined; // in Listen ohne @Datum: nachfragen (Nachfassen: Datum optional)
    if (list && list.deadline && !date) date = L.addDays(today, 7); // Vorschlag für Fristen, im Dialog änderbar
    if (!date && !list) date = today;
    const todo = {
      id: L.uid(), text: parsed.text, date, listId: list ? list.id : null, projectId, done: false,
      order: date ? L.nextOrder(state, date) : L.nextOrderInList(state, list.id),
    };
    if (parsed.prio) todo.prio = true;
    state.todos.push(todo);
    saveSoon();
    if (ask && !L.isHeading(todo.text)) setTimeout(() => askDate(todo.id, !!(list && list.deadline)), 0);
    else if (!list && parsed.projectId === undefined && !L.isHeading(todo.text) && activeProjects().length && !window.__tagwerkNoPick) setTimeout(() => askProject(todo.id), 0);
    return true;
  }

  // ---------- Seitenfenster (von rechts hereingeschoben, Kalender bleibt links bedienbar) ----------
  /** Speichert (falls nötig) und schließt ein Seitenfenster. */
  function saveDrawer(o) {
    if (!o.open) return;
    const form = o.querySelector('form');
    const save = o.id === 'edit-dialog' || o.id === 'project-dialog' || (o._isDirty && o._isDirty());
    if (save && form.checkValidity()) form.requestSubmit();
    if (o.open) o.close();
  }
  const openDrawers = () => [...document.querySelectorAll('dialog.drawer[open]:not(.slide-out)')];
  // Seitenleisten gleiten beim Schließen genauso schnell hinaus, wie sie hereingeschoben werden
  const nativeClose = HTMLDialogElement.prototype.close;
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  HTMLDialogElement.prototype.close = function close(rv) {
    if (this.classList.contains('drawer') && this.open && this.classList.contains('slide-in') && !reduceMotion()) {
      if (this._closing) return;
      this.classList.add('slide-out');
      this._closing = setTimeout(() => { this._closing = null; this.classList.remove('slide-out'); nativeClose.call(this, rv); }, 220);
      return;
    }
    nativeClose.call(this, rv);
  };
  /**
   * Bestimmt die Seite für ein Seitenfenster: rechts, solange dort nichts anderes offen ist, sonst links.
   * Das Fenster selbst (neu befüllt) wird vorher gespeichert; exclusive schließt alle anderen.
   * Muss vor dem Umsetzen des Kontexts (editCtx usw.) aufgerufen werden.
   */
  function placeDrawer(dlg, exclusive) {
    saveDrawer(dlg);
    if (exclusive) { openDrawers().forEach(saveDrawer); return 'right'; }
    const others = openDrawers().filter((o) => o !== dlg);
    const rightTaken = others.some((o) => !o.classList.contains('left'));
    const side = rightTaken ? 'left' : 'right';
    if (side === 'left') others.filter((o) => o.classList.contains('left')).forEach(saveDrawer);
    return side;
  }
  let drawerFresh = false;
  function openDrawer(dlg, side) {
    if (dlg._closing) { clearTimeout(dlg._closing); dlg._closing = null; }
    dlg.classList.remove('slide-in', 'slide-out');
    dlg.classList.toggle('left', side === 'left');
    dlg.show();
    void dlg.offsetWidth;
    dlg.classList.add('slide-in');
    drawerFresh = true;
    setTimeout(() => { drawerFresh = false; }, 0);
  }
  function wireDrawer(dlg) {
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      const ev = new Event('cancel', { cancelable: true });
      dlg.dispatchEvent(ev);
      if (!ev.defaultPrevented) dlg.close();
    });
  }
  document.querySelectorAll('dialog.drawer').forEach(wireDrawer);
  // Klick in den Hintergrund schließt die Seitenfenster und speichert (Kästchen, Eingabefelder, Menüs bleiben ausgenommen)
  let downInDialog = false;
  document.addEventListener('mousedown', (e) => { downInDialog = !!e.target.closest('dialog'); }, true);
  document.addEventListener('click', (e) => {
    if (drawerFresh || downInDialog || !openDrawers().length) return;
    if (!e.target.isConnected) return;
    if (e.target.closest('dialog, .menu, .calpop, .toast, input, textarea, select, .check')) return;
    openDrawers().forEach(saveDrawer);
  });

  const BUILD = '2026-12-16 · Menü, Abgleich-Ampel, Outlook, Fristen-Vorlauf, Mehrfachauswahl, Suche mit Filtern';
  $('#build-info').textContent = 'Stand: ' + BUILD;

  // ---------- Dialog: Projekt abfragen (Aufgaben, die außerhalb eines Projekts entstehen) ----------
  const pickDlg = $('#pick-dialog');
  let pickCtx = null;
  function askProject(id) {
    const t = state.todos.find((x) => x.id === id);
    if (!t || pickDlg.open || dateDlg.open) return;
    pickCtx = id;
    $('#pick-task').textContent = t.text;
    $('#pick-list').replaceChildren(...activeProjects().map((p) => {
      const b = h('button', { type: 'button', class: 'pickbtn', onclick: () => choose(p.id) }, p.name, ' ', badge(p));
      return b;
    }));
    pickDlg.showModal();
    // Fokus auf die Überschrift: weitertippende Zeichen (Leertaste/Enter) wählen sonst versehentlich ein Projekt
    const hd = pickDlg.querySelector('h2');
    hd.tabIndex = -1;
    hd.focus();
  }
  function choose(projectId) {
    const t = state.todos.find((x) => x.id === pickCtx);
    pickCtx = null;
    pickDlg.close();
    if (t && projectId) { t.projectId = projectId; saveSoon(); ui.focus = t.date ? 'day-' + t.date : null; render(); }
    else if (t && t.date) { const f = document.querySelector('[data-focus="day-' + t.date + '"]'); if (f) f.focus(); }
  }
  $('#pick-none').addEventListener('click', () => choose(null));
  pickDlg.addEventListener('close', () => { pickCtx = null; });

  // ---------- Dialog: Datum abfragen ----------
  const dateDlg = $('#date-dialog');
  let dateCtx = null;
  function askDate(id, mustHave) {
    const t = state.todos.find((x) => x.id === id);
    if (!t || dateDlg.open) return;
    dateCtx = { id, mustHave };
    $('#date-heading').textContent = mustHave ? 'Frist bis wann?' : 'Wann soll das erledigt werden?';
    $('#date-task').textContent = t.text;
    $('#date-input').value = t.date || '';
    $('#date-none').hidden = mustHave;
    dateDlg.showModal();
    $('#date-input').focus();
  }
  dateDlg.addEventListener('click', (e) => {
    const q = e.target.closest('button[data-quick]');
    if (q) $('#date-input').value = L.addDays(today, Number(q.dataset.quick));
  });
  dateDlg.addEventListener('close', () => { dateCtx = null; if (ui.lastFill) ui.focus = ui.lastFill; ui.lastFill = null; render(); });
  $('#date-none').addEventListener('click', () => dateDlg.close());
  $('#date-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = dateCtx && state.todos.find((x) => x.id === dateCtx.id);
    const v = $('#date-input').value;
    if (t && v) {
      t.date = v;
      t.order = L.nextOrder(state, v);
      delete t.origDate;
      saveSoon();
    }
    dateDlg.close();
  });
  function toggleTodo(id) {
    const t = state.todos.find((x) => x.id === id);
    if (!t) return;
    if (!t.done) {
      withUndo('Erledigt – abgelegt unter „Erledigt“.', () => { t.done = true; t.doneAt = new Date().toISOString(); delete t.origDate; });
    } else {
      t.done = false;
      delete t.doneAt;
      L.rollover(state, today);
      saveSoon();
      render();
    }
  }
  function deleteTodo(id) {
    if (!state.todos.some((x) => x.id === id)) return;
    withUndo('Aufgabe gelöscht – im Papierkorb.', () => { L.toBin(state, 'todo', state.todos.filter((x) => x.id === id), Date.now()); state.todos = state.todos.filter((x) => x.id !== id); });
  }
  function removeRule(id) {
    state.recurs = state.recurs.filter((r) => r.id !== id);
    for (const t of state.todos) if (t.recurId === id) delete t.recurId;
  }

  // ---------- Darstellung ----------
  function applySettings() {
    const root = document.documentElement;
    root.dataset.mode = state.settings.mode;
    root.style.setProperty('--accent', state.settings.accent);
    L.setWorkdays(state.settings.workdays);
  }
  const WD_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const workdaysLabel = () => {
    const wd = L.cleanWorkdays(state.settings.workdays);
    const consecutive = wd.every((d, i) => i === 0 || d === wd[i - 1] + 1);
    return wd.length === 7 ? 'Mo–So' : consecutive && wd.length > 2 ? WD_NAMES[wd[0] - 1] + '–' + WD_NAMES[wd[wd.length - 1] - 1] : wd.map((d) => WD_NAMES[d - 1]).join(' ');
  };
  const isDark = () => state.settings.mode === 'dark' || (state.settings.mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  /** Die festen Reiter rechts (Übersicht … Archiv) bekommen so viele Zeilen wie die Projekt-Reiter, höchstens vier. */
  function fitTail() {
    const bar = document.querySelector('.tabs');
    if (!bar || isMobile()) return;
    const tail = bar.querySelector('.tail');
    const pt = bar.querySelector('.ptabs');
    if (!tail || !pt) return;
    // Kleinste Zeilenzahl, bei der die Projekt-Reiter nicht mehr Zeilen brauchen als die festen Reiter haben
    for (let rows = 1; rows <= 4; rows++) {
      tail.style.setProperty('--rows', rows);
      const rowH = (tail.querySelector('.ptab') || bar).getBoundingClientRect().height || 40;
      const need = Math.max(1, Math.round(pt.getBoundingClientRect().height / rowH));
      if (need <= rows) break;
    }
  }
  window.addEventListener('resize', fitTail);
  /** Seitenfenster enden oberhalb der Projektleiste, damit alle Projekte sichtbar und bedienbar bleiben. */
  function syncTabsHeight() {
    const bar = document.querySelector('.tabs');
    if (bar) document.documentElement.style.setProperty('--tabs-h', Math.ceil(bar.getBoundingClientRect().height) + 'px');
  }
  window.addEventListener('resize', syncTabsHeight);

  // ---------- Mini-Ansicht „Heute“ ----------
  const isMini = () => /^#mini\b/.test(location.hash);
  function openMini() {
    const url = location.href.split('#')[0] + '#mini';
    const w = window.api ? null : window.open(url, 'tagwerk-heute', 'popup,width=380,height=640');
    if (w) { try { w.focus(); } catch (e) { /* egal */ } flush(); return; }
    location.hash = 'mini'; // kein eigenes Fenster möglich (Handy, Popup-Sperre): dieses Fenster umschalten
  }
  function leaveMini() {
    // Hauptfenster noch offen: dorthin wechseln und das Mini-Fenster schließen
    if (window.opener && !window.opener.closed) { try { window.opener.focus(); } catch (e) { /* egal */ } window.close(); return; }
    const base = location.href.split('#')[0];
    // Eigenes Mini-Fenster (Popup): Vollansicht in einem normal großen Fenster öffnen, Mini schließen
    if (window.name === 'tagwerk-heute') {
      flush();
      const w = window.open(base, 'tagwerk-haupt');
      if (w) { try { w.focus(); } catch (e) { /* egal */ } window.close(); return; }
      try { window.moveTo(0, 0); window.resizeTo(screen.availWidth, screen.availHeight); } catch (e) { /* nicht erlaubt */ }
    }
    history.replaceState(null, '', base);
    render();
  }
  window.addEventListener('hashchange', () => render());
  function miniView() {
    const d = L.parseISO(today);
    const over = L.overdueFristen(state, today);
    const todos = L.todosOnDate(state, today);
    const items = h('ul', { class: 'items' }, [
      ...over.map((t) => todoItem(t, { showProject: true, overdue: true })),
      ...todos.map((t) => todoItem(t, { showProject: true })),
    ]);
    for (const r of L.virtualOn(state, today, today)) items.append(virtualItem(r));
    const vac = L.vacationOn(state, today);
    const col = h('section', { class: 'day today mini-day' + (vac ? ' vacation' : ''), 'data-date': today },
      h('header', { class: 'mini-head' },
        h('div', {}, h('div', { class: 'col-date' }, fmtDate.format(d)), h('h2', { class: 'col-name' }, 'Heute · ' + fmtWeekday.format(d))),
        h('button', { type: 'button', class: 'ibtn', title: 'Vollansicht', 'aria-label': 'Vollansicht', onclick: leaveMini }, '⤢')),
      vac ? h('p', { class: 'mini-vac' }, '☀ ' + (vac.note || 'Urlaub')) : null,
      eventsBlock(today),
      items,
      fillArea('mini-' + today, true, (raw) => addTodo(raw, { date: today })));
    wireTodoDrop(col, items, (id, idx) => L.moveTodo(state, id, today, idx));
    return col;
  }
  // Mehrere Fenster (Vollansicht + Mini): Änderungen des anderen Fensters übernehmen
  window.addEventListener('storage', (e) => {
    if (e.key !== 'tagwerk-daten' || !e.newValue) return;
    let incoming;
    try { incoming = L.normalize(JSON.parse(e.newValue)); } catch (err) { return; }
    if (saveTimer) { state = L.merge(state, incoming); saveSoon(); } else state = incoming;
    if (!document.querySelector('dialog[open]') && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) render();
  });

  function render() {
    const app = $('#app');
    if (isMini()) {
      document.body.classList.add('mini');
      applySettings();
      app.dataset.view = 'mini';
      app.replaceChildren(miniView());
      document.title = 'Heute · Tagwerk';
      ensureCalendar(today, today);
      selBar();
      return;
    }
    document.body.classList.remove('mini');
    document.title = 'Tagwerk';
    const scrolls = [...app.querySelectorAll('.days, .mgrid, .lists')].map((el) => el.scrollTop);
    applySettings();
    try { const cp = curProject(); if (cp && localStorage.getItem('tagwerk-projekt') !== cp.id) localStorage.setItem('tagwerk-projekt', cp.id); } catch (e) { /* ohne Speicher */ }
    app.dataset.view = ui.mode;
    app.dataset.mview = ui.view;
    app.replaceChildren(topBar(), ui.view === 'month' ? monthArea() : weekArea(), band(), listsArea(), tabsBar());
    fitTail();
    syncTabsHeight();
    if (isMobile()) { const act = document.querySelector('.tabs [aria-current="page"]'); if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' }); }
    [...app.querySelectorAll('.days, .mgrid, .lists')].forEach((el, i) => { if (scrolls[i]) el.scrollTop = scrolls[i]; });
    if (ui.mTarget) applyMonthTarget(false);
    selBar();
    if (ui.view !== 'month') { const ds = [...app.querySelectorAll('.day[data-date]')].map((x) => x.dataset.date).sort(); if (ds.length) ensureCalendar(ds[0], ds[ds.length - 1]); }
    if (ui.focus) {
      const el = document.querySelector('[data-focus="' + ui.focus + '"]');
      if (el) {
        el.focus();
        if (ui.focus === 'rename') el.select();
        else if (el.setSelectionRange) { const n = el.value.length; el.setSelectionRange(n, n); }
      }
      ui.focus = null;
    }
  }

  /** n = ±1: ein Tag (in der 5-Tage-Ansicht ein Arbeitstag), sonst n Tage. */
  function shift(n) {
    if (span() === 'work' && Math.abs(n) === 1) {
      const base = L.workdayFrom(L.addDays(today, ui.offset));
      ui.offset = L.daysBetween(today, L.stepWorkday(base, n));
    } else ui.offset += n;
    render();
  }
  const MROW = 104;
  const MCHUNK = 12;
  /** Stellt sicher, dass die Woche von iso im geladenen Wochenbereich liegt. true = Bereich neu gesetzt. */
  function ensureMonthRange(iso) {
    const t = L.weekStart(iso);
    if (!ui.mStart || t < L.addDays(ui.mStart, 14) || t > L.addDays(ui.mStart, (ui.mCount - 4) * 7)) {
      ui.mStart = L.addDays(t, -10 * 7);
      ui.mCount = 26;
      return true;
    }
    return false;
  }
  function monthAnchor(first) {
    const wd = (L.parseISO(first).getDay() + 6) % 7;
    const mon = L.weekStart(first);
    return wd >= 4 ? L.addDays(mon, 7) : mon;
  }
  function applyMonthTarget(smooth) {
    const t = ui.mTarget;
    ui.mTarget = null;
    const grid = document.querySelector('.mgrid');
    const cell = t && grid && grid.querySelector('.mcell[data-date="' + L.weekStart(t.iso) + '"]');
    if (cell) grid.scrollTo({ top: Math.max(0, cell.offsetTop - t.above * cell.offsetHeight), behavior: smooth ? 'smooth' : 'auto' });
  }
  /** Scrollt die Monatsansicht so, dass die Woche von iso oben steht (above Wochen darüber bleiben sichtbar). */
  function gotoMonthWeek(iso, above) {
    const changed = ensureMonthRange(iso);
    ui.mTarget = { iso, above: above || 0 };
    if (changed || !document.querySelector('.mgrid')) render(); else applyMonthTarget(true);
  }
  function shiftMonth(n) {
    ui.month = L.addMonths(ui.month, n);
    const t = document.querySelector('.mtitle');
    if (t) t.textContent = fmtMonth.format(L.parseISO(ui.month));
    gotoMonthWeek(monthAnchor(ui.month), 0);
  }
  function setView(v) {
    if (ui.view === v) return;
    if (ui.mode === 'max') ui.mode = 'open';
    if (v === 'month') {
      const base = L.addDays(today, ui.offset);
      ui.month = L.monthStart(base);
      ensureMonthRange(base);
      ui.mTarget = { iso: base, above: 1 };
    } else ui.offset = ui.month === L.monthStart(today) ? 0 : L.daysBetween(today, ui.month);
    ui.view = v;
    render();
  }
  function goToDay(iso) { ui.view = 'week'; showDate(iso); render(); }

  function topBar() {
    const syncStat = window.TagwerkSync ? window.TagwerkSync.statusEl() : null;
    // Aufgeräumte Kopfzeile: Suche, Menü, Abgleich-Ampel
    const left = h('div', { class: 'bar-left' },
      ibtn('search', 'Suchen (/)', openSearch),
      ibtn('menu', 'Menü', (e) => showMenu(e.currentTarget, [
        { label: '✉  E-Mail → Aufgaben …', run: () => openMail() },
        ...(window.api ? [] : [{ label: '▣  Mini-Ansicht „Heute“', run: openMini }]),
        { label: '☀  Urlaub …', run: () => openVacations() },
        { label: '⚙  Einstellungen …', run: openPrefs },
        { label: '⟲  Sicherungen / Wiederherstellung …', run: openBackups },
        { label: '⤓  Daten sichern (Download)', run: exportData },
        { label: '⤒  Sicherung laden …', run: () => $('#import-file').click() },
        { label: (isDark() ? '◐  Helles Design' : '◑  Dunkles Design'), run: () => { state.settings.mode = isDark() ? 'light' : 'dark'; saveSoon(); render(); } },
        { label: '?  Bedienung', run: () => $('#help-dialog').showModal() },
      ])),
      syncStat);
    const segBtn = (label, v) => h('button', { type: 'button', 'aria-pressed': String(ui.view === v), onclick: () => setView(v) }, label);
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ansicht' }, segBtn('Woche', 'week'), segBtn('Monat', 'month'));
    const month = ui.view === 'month';
    const spanBtn = (label, v, title) => h('button', { type: 'button', title, 'aria-pressed': String(span() === v), onclick: () => { state.settings.span = v; saveSoon(); render(); } }, label);
    const spanSeg = h('div', { class: 'seg' + (month ? ' ghost' : ''), role: 'group', 'aria-label': 'Sichtbare Tage', 'aria-hidden': month ? 'true' : null, inert: month ? true : null },
      spanBtn(L.cleanWorkdays(state.settings.workdays).length + ' Tage', 'work', 'Arbeitswoche ab heute (' + workdaysLabel() + '), freie Tage ausgeblendet – einstellbar unter Einstellungen'), spanBtn('7 Tage', 'full', 'Sieben Tage ab heute'));
    const right = h('div', { class: 'bar-right' }, spanSeg, seg,
      ibtn('dbl-l', 'Eine Woche zurück', () => shift(-7), month ? 'ghost' : 'nav'),
      ibtn('chev-l', month ? 'Einen Monat zurück' : 'Einen Tag zurück', () => (month ? shiftMonth(-1) : shift(-1)), 'nav'),
      ibtn('chev-r', month ? 'Einen Monat vor' : 'Einen Tag vor', () => (month ? shiftMonth(1) : shift(1)), 'nav'),
      ibtn('dbl-r', 'Eine Woche vor', () => shift(7), month ? 'ghost' : 'nav'),
      ibtn('calendar', 'Zu Datum springen', (e) => openDatePicker(e.currentTarget)),
      ibtn('layout', ui.mode === 'max' ? 'Zurück zur Wochenansicht' : 'Projektseite (Listen groß)', () => {
        ui.mode = ui.mode === 'max' ? 'open' : 'max';
        ui.page = 0;
        render();
      }, ui.mode === 'max' ? 'on' : ''));
    return h('header', { class: 'bar' }, left, h('div', { class: 'brand' }, 'Tagwerk'), right);
  }

  function edgeBig(name, label, fn) { return h('button', { type: 'button', class: 'edge-big', title: label, 'aria-label': label, onclick: fn }, icon(name)); }
  function edgeSmall(name, label, fn) { return h('button', { type: 'button', class: 'edge-small', title: label, 'aria-label': label, onclick: fn }, icon(name)); }


  function wireDayScroll(el, startIdx) {
    const jump = () => { el.scrollLeft = startIdx * el.clientWidth; };
    jump(); requestAnimationFrame(jump); setTimeout(jump, 60);
    let ticking = false;
    el.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const w = Math.max(1, el.clientWidth);
        const idx = Math.round(el.scrollLeft / w);
        const col = el.children[idx];
        if (!col || !col.dataset.date) return;
        ui.offset = L.daysBetween(today, col.dataset.date);
        if (idx < 6) {
          const add = 21;
          const first = stepDay(ui.dStart, -add);
          el.prepend(...mobileDays(first, add).map((d) => dayColumn(d, 0)));
          ui.dStart = first; ui.dCount += add;
          el.scrollLeft += add * w;
        } else if (idx > el.children.length - 7) {
          const add = 21;
          const from = stepDay(ui.dStart, ui.dCount);
          el.append(...mobileDays(from, add).map((d) => dayColumn(d, 0)));
          ui.dCount += add;
        }
      });
    }, { passive: true });
  }
  /** Handy: ein „unendliches“ Fenster aus Tagen; wird beim Wischen an beiden Enden nachgeladen. */
  const stepDay = (iso, n) => (span() === 'work' ? L.stepWorkday(iso, n) : L.addDays(iso, n));
  function mobileDays(start, count) { const out = []; let d = start; for (let i = 0; i < count; i++) { out.push(d); d = stepDay(d, 1); } return out; }
  function weekArea() {
    const mobile = isMobile();
    let days;
    let startIdx = 0;
    if (mobile) {
      const base = span() === 'work' ? L.workdayFrom(L.addDays(today, ui.offset)) : L.addDays(today, ui.offset);
      const sig = span();
      if (!ui.dStart || ui.dSpan !== sig || base < stepDay(ui.dStart, 3) || base > stepDay(ui.dStart, ui.dCount - 4)) {
        ui.dStart = stepDay(base, -14); ui.dCount = 40; ui.dSpan = sig;
      }
      days = mobileDays(ui.dStart, ui.dCount);
      startIdx = Math.max(0, days.indexOf(base));
    } else days = L.daysForSpan(L.addDays(today, ui.offset), span());
    const daysEl = h('div', { class: 'days' }, days.map((d, i) => dayColumn(d, mobile ? 0 : i)));
    if (!mobile && days.length > 5) daysEl.classList.add('dense');
    if (!mobile) daysEl.style.gridTemplateColumns = 'repeat(' + days.length + ', minmax(150px, 1fr))';
    else wireDayScroll(daysEl, startIdx);
    return h('section', { class: 'week' },
      h('div', { class: 'edge edge-left' },
        edgeBig('chev-l', 'Einen Tag zurück', () => shift(-1)),
        edgeSmall('dbl-l', 'Eine Woche zurück', () => shift(-7)),
        edgeSmall('home', 'Zu heute', () => { ui.offset = 0; render(); })),
      daysEl,
      h('div', { class: 'edge edge-right' },
        edgeBig('chev-r', 'Einen Tag vor', () => shift(1)),
        edgeSmall('dbl-r', 'Eine Woche vor', () => shift(7)),
        edgeSmall('calendar', 'Zu Datum springen', (e) => openDatePicker(e.currentTarget))));
  }

  /** „ · KW 43“ am ersten sichtbaren Tag und an jedem Montag. */
  const kwLabel = (iso, first) => (first || L.parseISO(iso).getDay() === 1 ? h('span', { class: 'kw' }, ' · KW ' + L.isoWeek(iso).week) : null);
  function dayColumn(iso, idx) {
    const d = L.parseISO(iso);
    const items = h('ul', { class: 'items' }, [
      ...(iso === today ? L.overdueFristen(state, today).map((t) => todoItem(t, { showProject: true, overdue: true })) : []),
      ...L.todosOnDate(state, iso).map((t) => todoItem(t, { showProject: true })),
    ]);
    for (const r of L.virtualOn(state, iso, today)) items.append(virtualItem(r));
    const vac = L.vacationOn(state, iso);
    const col = h('section', { class: 'day' + (iso === today ? ' today' : '') + (iso < today ? ' past' : '') + (vac ? ' vacation' : ''), 'data-date': iso },
      h('header', { class: 'col-head' },
        h('div', { class: 'col-date' }, fmtDate.format(d), kwLabel(iso, idx === 0)),
        h('h2', { class: 'col-name' }, fmtWeekday.format(d)),
        vac ? h('button', { type: 'button', class: 'vac-tag', title: 'Urlaub ' + fmtShortDate(vac.from) + ' – ' + fmtShortDate(vac.to) + ' (bearbeiten)', onclick: () => openVacations(vac.id) }, '☀ ' + (vac.note || 'Urlaub')) : null),
      eventsBlock(iso),
      items,
      fillArea('day-' + iso, iso >= today, (raw) => addTodo(raw, { date: iso })));
    wireTodoDrop(col, items, (id, idx) => L.moveTodo(state, id, iso, idx));
    return col;
  }

  /** „noch 3 T.“ unter dem Datum einer Frist */
  function daysLeft(iso) {
    const n = L.daysBetween(today, iso);
    const txt = n < 0 ? 'seit ' + -n + ' T.' : n === 0 ? 'heute' : n === 1 ? 'morgen' : 'in ' + n + ' T.';
    return h('span', { class: 'days-left' + (n <= 2 ? ' soon' : ''), title: n < 0 ? 'Frist überschritten' : 'Noch ' + n + ' Tag' + (n === 1 ? '' : 'e') + ' bis zur Frist' }, txt);
  }

  // ---------- Mehrfachauswahl (Strg-/⌘-Klick, Shift-Klick für Bereiche) ----------
  const selected = new Set();
  let lastSel = null;
  function toggleSelect(id, li, range) {
    if (range && lastSel && li.parentElement) {
      const ids = [...li.parentElement.querySelectorAll('.todo[data-id]')].map((x) => x.dataset.id);
      const a = ids.indexOf(lastSel), b = ids.indexOf(id);
      if (a >= 0 && b >= 0) { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) selected.add(ids[i]); lastSel = id; render(); return; }
    }
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    lastSel = id;
    render();
  }
  function clearSelection() { if (!selected.size) return; selected.clear(); lastSel = null; render(); }
  function selBar() {
    const old = document.getElementById('selbar');
    for (const id of [...selected]) if (!state.todos.some((t) => t.id === id)) selected.delete(id);
    if (!selected.size) { if (old) old.remove(); return; }
    const items = () => state.todos.filter((t) => selected.has(t.id));
    const date = h('input', { type: 'date', 'aria-label': 'Verschieben auf Datum', title: 'Verschieben auf …' });
    date.addEventListener('change', () => {
      if (!date.value) return;
      const d = date.value;
      withUndo(selected.size + ' Aufgabe(n) auf ' + fmtShort.format(L.parseISO(d)) + ' verschoben.', () => {
        for (const t of items()) {
          const l = t.listId && listById(t.listId);
          if (!(l && (l.deadline || l.followup))) t.listId = null;
          t.date = d; delete t.origDate; t.order = L.nextOrder(state, d);
        }
      });
      clearSelection();
    });
    const proj = h('select', { 'aria-label': 'Projekt ändern' }, h('option', { value: '' }, 'Projekt …'),
      ...state.projects.filter((p) => !p.archived && !p.trashed).map((p) => h('option', { value: p.id }, p.name)));
    proj.addEventListener('change', () => {
      const pid = proj.value;
      if (!pid) return;
      withUndo(selected.size + ' Aufgabe(n) nach „' + projectById(pid).name + '“ verschoben.', () => {
        L.ensureDeadlineLists(state);
        const pl = L.listsOf(state, pid);
        for (const t of items()) {
          const l = t.listId && listById(t.listId);
          t.projectId = pid;
          if (l && l.deadline) t.listId = (pl.find((x) => x.deadline) || {}).id || null;
          else if (l && l.followup) t.listId = (pl.find((x) => x.followup) || {}).id || null;
          else if (!t.date) t.listId = (pl.find((x) => !x.deadline && !x.followup) || {}).id || null;
          else t.listId = null;
          if (!t.date && !t.listId) t.date = today;
        }
      });
      clearSelection();
    });
    const bar = h('div', { id: 'selbar', class: 'selbar', role: 'toolbar', 'aria-label': 'Auswahl' },
      h('strong', {}, selected.size + ' ausgewählt'),
      h('label', {}, 'Verschieben auf ', date),
      proj,
      h('button', { type: 'button', onclick: () => { withUndo(selected.size + ' Aufgabe(n) erledigt.', () => { for (const t of items()) if (!t.done) { t.done = true; t.doneAt = new Date().toISOString(); delete t.origDate; } }); clearSelection(); } }, '✓ Abhaken'),
      h('button', { type: 'button', class: 'danger', onclick: () => { const n = selected.size; withUndo(n + ' Aufgabe(n) gelöscht – im Papierkorb.', () => { L.toBin(state, 'todo', items(), Date.now()); state.todos = state.todos.filter((t) => !selected.has(t.id)); }); clearSelection(); } }, 'Löschen'),
      h('button', { type: 'button', class: 'x', title: 'Auswahl aufheben (Esc)', 'aria-label': 'Auswahl aufheben', onclick: clearSelection }, '×'));
    if (old) old.replaceWith(bar); else document.body.append(bar);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected.size && !document.querySelector('dialog[open]')) { e.preventDefault(); clearSelection(); } });

  // ---------- Outlook-Kalender (nur lesend, je Gerät ein-/ausschaltbar) ----------
  const CAL_KEY = 'tagwerk-kalender';
  const calOn = () => { try { return localStorage.getItem(CAL_KEY) === '1'; } catch (e) { return false; } };
  const calCache = { from: '', to: '', at: 0, events: [], loading: false, error: '' };
  function ensureCalendar(from, to) {
    if (!calOn() || !window.TagwerkSync || !window.TagwerkSync.connected() || !window.TagwerkSync.hasScopes(['Calendars.Read'])) return;
    const fresh = Date.now() - calCache.at < 10 * 60000;
    if (calCache.loading || (fresh && calCache.from <= from && calCache.to >= to)) return;
    calCache.loading = true;
    const f = L.addDays(from, -7), t = L.addDays(to, 14);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
    const path = '/me/calendarView?startDateTime=' + f + 'T00:00:00&endDateTime=' + L.addDays(t, 1) + 'T00:00:00&$top=400&$orderby=start/dateTime&$select=subject,start,end,isAllDay,location,showAs,isCancelled';
    window.TagwerkSync.graphGet(path, { Prefer: 'outlook.timezone="' + tz + '"' }).then((data) => {
      calCache.events = (data.value || []).filter((e) => !e.isCancelled).map((e) => ({
        subject: e.subject || '(ohne Betreff)', allDay: !!e.isAllDay, start: e.start.dateTime, end: e.end.dateTime,
        location: e.location && e.location.displayName ? e.location.displayName : '', showAs: e.showAs,
      }));
      Object.assign(calCache, { from: f, to: t, at: Date.now(), error: '' });
    }).catch((e) => { calCache.error = e.message; calCache.at = Date.now(); }).finally(() => {
      calCache.loading = false;
      // Neu zeichnen, sobald nichts in Bearbeitung ist (Dialog offen / Eingabe aktiv → später erneut versuchen)
      const tryRender = (n) => {
        if (!document.querySelector('dialog[open]') && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) render();
        else if (n < 60) setTimeout(() => tryRender(n + 1), 1000);
      };
      tryRender(0);
    });
  }
  function eventsOn(iso) {
    if (!calOn()) return [];
    return calCache.events.filter((e) => {
      const s = e.start.slice(0, 10), en = e.end.slice(0, 10);
      return e.allDay ? s <= iso && iso < en : s <= iso && iso <= en && !(en === iso && e.end.slice(11, 16) === '00:00' && s !== iso);
    }).sort((a, b) => (b.allDay - a.allDay) || (a.start < b.start ? -1 : 1));
  }
  function eventsBlock(iso) {
    const ev = eventsOn(iso);
    if (!ev.length) return null;
    return h('ul', { class: 'events', 'aria-label': 'Outlook-Termine' }, ev.map((e) => {
      const time = e.allDay ? 'ganztägig' : (e.start.slice(0, 10) === iso ? e.start.slice(11, 16) : '…') + '–' + (e.end.slice(0, 10) === iso ? e.end.slice(11, 16) : '…');
      return h('li', { class: 'event' + (e.showAs === 'free' ? ' free' : '') + (e.allDay ? ' allday' : ''), title: e.subject + (e.location ? ' · ' + e.location : '') + ' (' + time + ')' },
        h('span', { class: 'etime' }, time), h('span', { class: 'esub' }, e.subject), e.location ? h('span', { class: 'eloc' }, e.location) : null);
    }));
  }

  function virtualItem(rule) {
    return h('li', { class: 'todo virtual', title: 'Wiederkehrende Aufgabe – anklicken für Details', onclick: () => openRule(rule.id) },
      h('span', { class: 'check ghost', 'aria-hidden': 'true' }, icon('check')),
      h('span', { class: 'todo-text' }, rule.text));
  }

  function fillArea(focusKey, canAdd, add) {
    const f = h('div', { class: 'fill' });
    if (!canAdd) return f;
    const inp = h('input', {
      class: 'row-input', type: 'text', maxlength: '500', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Neue Aufgabe', title: 'Kürzel: #Projekt, @morgen, @fr, @24.12.', 'data-focus': focusKey,
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        const v = inp.value;
        inp.value = '';
        if (add(v)) { ui.focus = focusKey; ui.lastFill = focusKey; render(); }
      } else if (e.key === 'Escape') inp.blur();
    });
    inp.addEventListener('blur', () => {
      const v = inp.value;
      inp.value = '';
      if (v.trim() && add(v)) renderLater();
    });
    f.addEventListener('mousedown', (e) => { if (e.target !== inp) { e.preventDefault(); inp.focus(); } });
    f.append(inp);
    return f;
  }

  // ---------- Aufgabenzeile ----------
  /** Legt aus Mitschrift-Text eine Aufgabe im Projekt an (ohne Datum: Liste „Aufgaben“ des Projekts). */
  function taskFromText(text, projectId) {
    const list = L.listsOf(state, projectId).find((l) => !l.deadline && !l.followup);
    const todo = { id: L.uid(), text: text.slice(0, 500), date: list ? null : today, listId: list ? list.id : null, projectId, done: false,
      order: list ? L.nextOrderInList(state, list.id) : L.nextOrder(state, today) };
    state.todos.push(todo);
    saveSoon();
    return todo;
  }
  /** Text mit Aufgaben-Schildern statt der ⟦T:…⟧-Marken. */
  function richMarks(text) {
    const frag = document.createDocumentFragment();
    for (const p of L.splitTaskMarks(text)) {
      if (p.text !== undefined) { frag.append(rich(p.text)); continue; }
      const t = state.todos.find((x) => L.taskKey(x.id) === p.mark);
      if (!t) continue;
      frag.append(' ', h('button', { type: 'button', class: 'tbadge' + (t.done ? ' done' : ''), title: 'Aufgabe öffnen: ' + t.text,
        onclick: (e) => { e.stopPropagation(); openEdit(t.id); } }, t.done ? '✓ Aufgabe' : '→ Aufgabe'));
    }
    return frag;
  }
  function rich(text) {
    const frag = document.createDocumentFragment();
    for (const tk of L.tokenize(text)) {
      if (tk.t === 'text') frag.append(tk.text);
      else if (tk.t === 'bold') frag.append(h('b', {}, tk.text));
      else if (tk.t === 'italic') frag.append(h('i', {}, tk.text));
      else frag.append(h('a', { href: tk.href, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' }, tk.text));
    }
    return frag;
  }

  /** Handschriftliches Durchstreichen: je Textzeile ein leichter Bogen (nach unten offen), rechts tiefer endend; Variante je Aufgabe. */
  const STRIKES = [[0.55, 0.22, 0.78], [0.5, 0.18, 0.74], [0.58, 0.26, 0.82]];
  function strike(t, textEl) {
    let hsh = 0; for (const ch of String(t.id)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'strike'); svg.setAttribute('aria-hidden', 'true');
    const draw = () => {
      if (!textEl.isConnected) return;
      const box = textEl.getBoundingClientRect();
      if (!box.width) return;
      const range = document.createRange();
      const rects = [];
      const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        if (!n.textContent.trim() || (n.parentElement && n.parentElement.closest('.pbadge, .strike, .frist-flag'))) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.width > 2) rects.push(r);
      }
      const lines = [];
      for (const r of rects) {
        const l = lines.find((x) => Math.abs(x.top - r.top) < 4);
        if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right); l.bottom = Math.max(l.bottom, r.bottom); }
        else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
      }
      svg.setAttribute('viewBox', '0 0 ' + box.width + ' ' + box.height);
      svg.style.width = box.width + 'px'; svg.style.height = box.height + 'px';
      svg.replaceChildren(...lines.map((l, i) => {
        const v = STRIKES[(hsh + i) % STRIKES.length];
        const x1 = l.left - box.left - 3, x2 = l.right - box.left + 3, y0 = l.top - box.top, hgt = l.bottom - l.top;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M' + x1.toFixed(1) + ' ' + (y0 + hgt * v[0]).toFixed(1) + ' Q ' + ((x1 + x2) / 2).toFixed(1) + ' ' + (y0 + hgt * v[1]).toFixed(1) + ' ' + x2.toFixed(1) + ' ' + (y0 + hgt * v[2]).toFixed(1));
        return path;
      }));
    };
    requestAnimationFrame(draw);
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => draw()); ro.observe(textEl); }
    return svg;
  }
  function withStrike(t, heading, el) { if (t.done && !heading) el.appendChild(strike(t, el)); return el; }
  function checkBox(t, extra) {
    return h('button', {
      type: 'button', class: 'check' + (extra ? ' ' + extra : ''), role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': 'Erledigt',
      title: t.done ? 'Als offen markieren' : 'Als erledigt markieren',
      onclick: (e) => { e.stopPropagation(); strikeThen(e.currentTarget, t); },
    }, icon('check'));
  }
  /** Beim Abhaken: Haken setzen, Titel handschriftlich durchstreichen, dann erst (0,45 s) die Aufgabe nach „Erledigt“ verschieben. */
  function strikeThen(btn, t) {
    const li = btn.closest('.todo');
    if (t.done || !li || reduceMotion()) { toggleTodo(t.id); return; }
    if (li.dataset.pending) return;
    li.dataset.pending = '1';
    li.classList.add('done');
    btn.setAttribute('aria-checked', 'true');
    const textEl = li.querySelector('.todo-text');
    if (textEl && !textEl.querySelector('.strike')) textEl.appendChild(strike(t, textEl));
    setTimeout(() => { if (state.todos.some((x) => x.id === t.id && !x.done)) toggleTodo(t.id); }, 450);
  }

  function indicators(t) {
    const out = [];
    if (t.notes) out.push(h('span', { class: 'ind', title: 'Mit Notiz' }, icon('note')));
    const sp = L.subtaskProgress(t);
    if (sp.total) out.push(h('span', { class: 'ind' + (sp.done === sp.total ? ' all' : ''), title: sp.done + ' von ' + sp.total + ' Unteraufgaben erledigt' }, sp.done + '/' + sp.total));
    return out;
  }

  function todoItem(t, opts) {
    const heading = L.isHeading(t.text);
    const p = t.projectId ? projectById(t.projectId) : null;
    const frist = isFrist(t);
    const li = h('li', { class: 'todo' + (t.done ? ' done' : '') + (heading ? ' heading' : '') + (frist ? ' frist' : '') + (isFollow(t) ? ' follow' : '') + (opts.overdue ? ' overdue' : '') + (p && p.internal && !t.prio && !frist && !isFollow(t) ? ' internal' : ''), 'data-id': t.id, draggable: t.done || opts.overdue ? null : 'true', tabindex: '0', title: 'Klicken für Details' });
    const meta = indicators(t);
    if (!t.done && t.origDate && t.origDate !== t.date) {
      meta.push(h('span', { class: 'carried', title: 'Weitergeschoben von ' + fmtShort.format(L.parseISO(t.origDate)) }, '↪'));
    }
    const parts = [
      heading ? null : opts.datePrefix && t.date ? h('span', { class: 'lead' }, checkBox(t), h('span', { class: 'date-under', title: 'Datum' }, fmtUnder(t.date)), isFrist(t) ? daysLeft(t.date) : null) : checkBox(t),
      opts.time ? h('span', { class: 'date-prefix' }, fmtTime.format(opts.time)) : null,
      withStrike(t, heading, h('span', { class: 'todo-text' }, opts.overdue ? h('span', { class: 'frist-flag', title: 'Frist abgelaufen am ' + fmtShort.format(L.parseISO(t.date)) }, 'seit ' + fmtShort.format(L.parseISO(t.date))) : null, t.prio && !heading ? h('span', { class: 'prio', title: 'Hohe Priorität' }, '!') : null, rich(heading ? L.headingText(t.text) : t.text), opts.showProject && p && !heading ? badge(p) : null)),
      meta.length ? h('span', { class: 'todo-meta' }, meta) : null,
    ];
    li.append(...parts.filter(Boolean));

    if (selected.has(t.id)) li.classList.add('selected');
    li.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); e.stopPropagation(); toggleSelect(t.id, li, e.shiftKey); return; }
      if (e.target.closest('a, .check')) return;
      if (selected.size) { toggleSelect(t.id, li, false); return; } // während einer Auswahl: Klick wählt mit aus
      openEdit(t.id);
    });
    li.addEventListener('keydown', (e) => {
      if (e.target !== li) return;
      if (e.key === ' ' && !heading) { e.preventDefault(); toggleTodo(t.id); }
      else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); openEdit(t.id); }
    });
    li.addEventListener('dragstart', (e) => {
      drag = { kind: 'todo', id: t.id };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', t.id);
      li.classList.add('dragging');
    });
    li.addEventListener('dragend', () => { drag = null; clearMarks(); li.classList.remove('dragging'); });
    return li;
  }

  // ---------- Monatsansicht (endloser Kalender) ----------
  const MONTH_MAX = 3;
  function monthChip(t, overdue) {
    const heading = L.isHeading(t.text);
    const p = t.projectId ? projectById(t.projectId) : null;
    const li = h('li', { class: 'mchip' + (t.done ? ' done' : '') + (heading ? ' heading' : '') + (isFrist(t) ? ' frist' : '') + (isFollow(t) ? ' follow' : '') + (overdue ? ' overdue' : '') + (p && p.internal && !t.prio && !isFollow(t) ? ' internal' : ''), 'data-id': t.id, draggable: overdue ? null : 'true', title: 'Klicken für Details' },
      heading ? null : checkBox(t, 'small'),
      overdue ? h('span', { class: 'frist-flag' }, '!') : null,
      withStrike(t, heading, h('span', { class: 'mtext' }, t.prio && !heading ? h('span', { class: 'prio' }, '!') : null, rich(heading ? L.headingText(t.text) : t.text))),
      p && !heading ? badge(p) : null);
    li.addEventListener('click', (e) => { e.stopPropagation(); if (!e.target.closest('a, .check')) openEdit(t.id); });
    li.addEventListener('dragstart', (e) => {
      drag = { kind: 'todo', id: t.id };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', t.id);
      li.classList.add('dragging');
    });
    li.addEventListener('dragend', () => { drag = null; clearMarks(); li.classList.remove('dragging'); });
    return li;
  }
  /** Kompakte Punkte je Tag (am Handy statt der Textzeilen). */
  function monthDots(iso, total) {
    const items = [...(iso === today ? L.overdueFristen(state, today) : []), ...L.todosOnDate(state, iso)].filter((t) => !L.isHeading(t.text));
    const dots = items.slice(0, 4).map((t) => {
      const p = t.projectId ? projectById(t.projectId) : null;
      const d = h('i', { class: 'mdot' + (t.done ? ' done' : '') + (isFrist(t) ? ' frist' : '') });
      if (!isFrist(t)) d.style.background = p ? p.color : 'var(--muted)';
      return d;
    });
    const more = total - dots.length;
    return h('span', { class: 'mdots', 'aria-hidden': 'true' }, dots, more > 0 ? h('b', {}, '+' + more) : null);
  }
  function monthCell(iso) {
    const d = L.parseISO(iso);
    const chips = [...(iso === today ? L.overdueFristen(state, today).map((t) => monthChip(t, true)) : []), ...L.todosOnDate(state, iso).map((t) => monthChip(t))];
    for (const r of L.virtualOn(state, iso, today)) {
      chips.push(h('li', { class: 'mchip virtual', title: 'Wiederkehrende Aufgabe', onclick: (e) => { e.stopPropagation(); openRule(r.id); } }, h('span', { class: 'mtext' }, r.text)));
    }
    const rest = chips.length - MONTH_MAX;
    const cell = h('div', {
      class: 'mcell' + ((d.getFullYear() * 12 + d.getMonth()) % 2 ? ' alt' : '') + (iso === today ? ' today' : '') + (iso < today ? ' past' : '') + (L.vacationOn(state, iso) ? ' vacation' : ''),
      'data-date': iso, title: 'Klicken: diesen Tag in der Woche öffnen', onclick: () => goToDay(iso),
    },
    h('span', { class: 'mnum' }, d.getDate()),
    L.vacationOn(state, iso) ? h('span', { class: 'mvac', title: L.vacationOn(state, iso).note || 'Urlaub' }, '☀ ' + (L.vacationOn(state, iso).note || 'Urlaub')) : null,
    d.getDay() === 1 ? h('span', { class: 'mkw', title: 'Kalenderwoche ' + L.isoWeek(iso).week }, 'KW ' + L.isoWeek(iso).week) : null,
    d.getDate() === 1 ? h('span', { class: 'mmon' }, fmtMon.format(d).replace('.', '')) : null,
    h('ul', { class: 'mitems' }, chips.slice(0, MONTH_MAX)),
    monthDots(iso, chips.length),
    rest > 0 ? h('button', { type: 'button', class: 'mmore', onclick: (e) => { e.stopPropagation(); goToDay(iso); } }, '+ ' + rest + ' weitere') : null);
    cell.addEventListener('dragover', (e) => {
      if (!drag || drag.kind !== 'todo') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      cell.classList.add('drop-target');
    });
    cell.addEventListener('dragleave', (e) => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('drop-target'); });
    cell.addEventListener('drop', (e) => {
      if (!drag || drag.kind !== 'todo') return;
      e.preventDefault();
      const id = drag.id;
      drag = null;
      clearMarks();
      L.moveTodo(state, id, iso, null);
      saveSoon();
      render();
    });
    return cell;
  }
  const monthCells = (startISO, weeks) => Array.from({ length: weeks * 7 }, (_, i) => monthCell(L.addDays(startISO, i)));

  /** Beim Scrollen nachladen (oben und unten, ohne Sprung) und den Monatstitel mitführen. */
  function onMonthScroll(grid, title) {
    const first = grid.firstElementChild;
    if (!first) return;
    const rowH = first.offsetHeight || MROW;
    if (grid.scrollTop < rowH * 3) {
      ui.mStart = L.addDays(ui.mStart, -MCHUNK * 7);
      ui.mCount += MCHUNK;
      grid.prepend(...monthCells(ui.mStart, MCHUNK));
      grid.scrollTop += MCHUNK * rowH;
    } else if (grid.scrollHeight - grid.scrollTop - grid.clientHeight < rowH * 3) {
      grid.append(...monthCells(L.addDays(ui.mStart, ui.mCount * 7), MCHUNK));
      ui.mCount += MCHUNK;
    }
    const row = Math.floor((grid.scrollTop + rowH / 2) / rowH);
    const cell = grid.children[Math.min(grid.children.length - 1, row * 7 + 3)];
    const m = cell && L.monthStart(cell.dataset.date);
    if (m && m !== ui.month) { ui.month = m; title.textContent = fmtMonth.format(L.parseISO(m)); }
  }
  function monthArea() {
    if (!ui.mStart) ensureMonthRange(L.addDays(today, ui.offset));
    const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const grid = h('div', { class: 'mgrid' }, monthCells(ui.mStart, ui.mCount));
    const title = h('h2', { class: 'mtitle' }, fmtMonth.format(L.parseISO(ui.month)));
    grid.addEventListener('scroll', () => onMonthScroll(grid, title));
    return h('section', { class: 'month', 'aria-label': 'Monatsansicht' },
      h('div', { class: 'edge edge-left' },
        edgeBig('chev-l', 'Einen Monat zurück', () => shiftMonth(-1)),
        edgeSmall('home', 'Zu heute', () => { ui.month = L.monthStart(today); gotoMonthWeek(today, 1); })),
      h('div', { class: 'mwrap' },
        title,
        h('div', { class: 'mweekdays' }, names.map((n) => h('div', {}, n))),
        grid),
      h('div', { class: 'edge edge-right' },
        edgeBig('chev-r', 'Einen Monat vor', () => shiftMonth(1)),
        edgeSmall('calendar', 'Zu Datum springen', (e) => openDatePicker(e.currentTarget))));
  }

  // ---------- Ziehen und Ablegen ----------
  function clearMarks() {
    document.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
    document.querySelectorAll('.insert-before, .insert-after, .insert-left, .insert-right').forEach((x) => x.classList.remove('insert-before', 'insert-after', 'insert-left', 'insert-right'));
  }
  function dropIndex(ul, y) {
    const items = [...ul.querySelectorAll(':scope > .todo:not(.virtual):not(.overdue)')].filter((el) => el.dataset.id !== (drag && drag.id));
    let idx = items.length;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) { idx = i; break; }
    }
    return { items, idx };
  }
  function wireTodoDrop(zone, ul, onDrop) {
    zone.addEventListener('dragover', (e) => {
      if (!drag || drag.kind !== 'todo') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      zone.classList.add('drop-target');
      const { items, idx } = dropIndex(ul, e.clientY);
      if (idx < items.length) items[idx].classList.add('insert-before');
      else if (items.length) items[items.length - 1].classList.add('insert-after');
    });
    zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) clearMarks(); });
    zone.addEventListener('drop', (e) => {
      if (!drag || drag.kind !== 'todo') return;
      e.preventDefault();
      const { idx } = dropIndex(ul, e.clientY);
      const id = drag.id;
      drag = null;
      clearMarks();
      onDrop(id, idx);
      saveSoon();
      render();
    });
  }

  // ---------- Seitenwechsel beim Ziehen ----------
  // Wer eine Liste oder Aufgabe zieht, kann sie auf eine andere Seite des Projekts mitnehmen: kurz am Rand der Spalten
  // oder auf den Seitenpfeilen verweilen, dann blättert die Ansicht weiter.
  let flipTimer = null;
  let flipDir = 0;
  function clearFlip() { clearTimeout(flipTimer); flipTimer = null; flipDir = 0; }
  function armFlip(dir, delay) {
    if (!drag || (drag.kind !== 'list' && drag.kind !== 'todo') || !dir) { clearFlip(); return; }
    if (flipDir === dir && flipTimer) return;
    clearFlip();
    flipDir = dir;
    flipTimer = setTimeout(() => {
      flipTimer = null; flipDir = 0;
      const { pages } = pageInfo();
      const next = Math.max(0, Math.min(pages - 1, ui.page + dir));
      if (next === ui.page) return;
      ui.page = next;
      render();
    }, delay || 650);
  }
  function flipTarget(btn, dir) {
    btn.addEventListener('dragover', (e) => { if (drag && (drag.kind === 'list' || drag.kind === 'todo')) { e.preventDefault(); armFlip(dir, 350); } });
    btn.addEventListener('dragleave', clearFlip);
    return btn;
  }
  document.addEventListener('dragend', clearFlip);
  document.addEventListener('drop', clearFlip, true);

  // ---------- Band und Listen ----------
  /** Wunschbreite einer Spalte (px) nach ihrem Inhalt: kurze Aufgaben → schmal, lange Texte → breit. */
  const COL_MIN = 170, COL_MAX = 400;
  function colWidth(entry) {
    const p = curProject();
    let items;
    if (entry.minutes) items = state.minutes.filter((m) => m.projectId === p.id).map((m) => m.title || '');
    else if (entry.sachstand) items = [p.status || ''];
    else if (entry.planned) items = L.plannedForProject(state, p.id).map((t) => t.text);
    else items = state.todos.filter((t) => t.listId === entry.id && !t.done).map((t) => t.text);
    // maßgeblich ist die längste Zeile, abgefedert durch den Durchschnitt (eine einzelne Überlänge sprengt nicht alles)
    const lens = items.map((t) => L.stripTaskMarks(String(t || '')).length);
    if (!lens.length) return COL_MIN;
    const max = Math.max(...lens), avg = lens.reduce((a, b) => a + b, 0) / lens.length;
    const chars = Math.min(max, avg * 1.6 + 12);
    return Math.round(Math.max(COL_MIN, Math.min(COL_MAX, 120 + chars * 4.2)));
  }
  /** Spalten auf Seiten verteilen: so viele, wie nach Wunschbreite nebeneinander passen (mindestens zwei, höchstens sieben). */
  function pageInfo() {
    const lists = L.listsOf(state, curProject().id);
    // Reihenfolge: Fristen, Geplant, eigene Listen („Aufgaben“), Mitschriften
    const entries = [];
    if (lists.length && lists[0].deadline) entries.push(lists[0]);
    if (showPlanned()) entries.push(PLANNED);
    entries.push(...lists.filter((l) => !(l.deadline && entries.includes(l))), MINUTES, SACH);
    const widths = entries.map(colWidth);
    const avail = Math.max(300, window.innerWidth - 92);
    const pagesArr = [];
    if (isMobile()) pagesArr.push(entries.map((e, i) => i));
    else {
      let cur = [], sum = 0;
      entries.forEach((e, i) => {
        if (cur.length && (sum + widths[i] > avail && cur.length >= 2 || cur.length >= 7)) { pagesArr.push(cur); cur = []; sum = 0; }
        cur.push(i); sum += widths[i];
      });
      if (cur.length) pagesArr.push(cur);
    }
    const pages = Math.max(1, pagesArr.length);
    ui.page = Math.max(0, Math.min(ui.page, pages - 1));
    const idx = pagesArr[ui.page] || [];
    return { lists, entries, pages, pagesArr, widths, per: idx.length || perPage(), pageOf: (id) => Math.max(0, pagesArr.findIndex((pg) => pg.some((i) => entries[i].id === id))) };
  }
  /** Anzahl der Spalten unten (für die Punkte beim Wischen auf dem Handy). */
  function mobileColCount() {
    return pageInfo().entries.length;
  }

  function band() {
    if (ui.showDone || ui.showArchive || ui.showTrash || ui.showOverview) {
      return h('div', { class: 'band' },
        h('div', { class: 'left' }, ui.mode === 'max' ? null : ibtn(ui.mode === 'closed' ? 'chev-u' : 'chev-d', ui.mode === 'closed' ? 'Listen einblenden' : 'Listen ausblenden', () => {
          ui.mode = ui.mode === 'closed' ? 'open' : 'closed';
          render();
        })),
        h('span', { class: 'band-title' }, ui.showOverview ? 'Übersicht · Sachstände' : ui.showTrash ? 'Papierkorb' : ui.showArchive ? 'Archiv' : 'Erledigt'));
    }
    const { pages } = pageInfo();
    const proj = curProject();
    if (ui.mproj !== proj.id) { ui.mproj = proj.id; ui.mcol = 0; }
    const dots = !isMobile() ? null : h('div', { class: 'dots' }, Array.from({ length: mobileColCount() }, (_, i) =>
      h('button', { type: 'button', class: 'dotbtn' + (i === (ui.mcol || 0) ? ' on' : ''), 'aria-label': 'Spalte ' + (i + 1), onclick: () => {
        const el = document.querySelector('.lists');
        if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
      } })));
    // Am Desktop: Seitenwechsel über Pfeile rechts in der Leiste (nur, wenn es mehr als eine Seite gibt)
    const pager = isMobile() || pages < 2 ? [] : [
      flipTarget(h('button', { type: 'button', class: 'ibtn', title: 'Vorherige Spalten', 'aria-label': 'Vorherige Spalten', disabled: ui.page === 0 ? true : null, onclick: () => { ui.page = Math.max(0, ui.page - 1); render(); } }, icon('chev-l')), -1),
      h('span', { class: 'pageno', 'aria-live': 'polite' }, (ui.page + 1) + '/' + pages),
      flipTarget(h('button', { type: 'button', class: 'ibtn', title: 'Weitere Spalten', 'aria-label': 'Weitere Spalten', disabled: ui.page >= pages - 1 ? true : null, onclick: () => { ui.page = Math.min(pages - 1, ui.page + 1); render(); } }, icon('chev-r')), 1),
    ];
    const el = h('div', { class: 'band colored' },
      h('div', { class: 'left' }, ui.mode === 'max' ? null : ibtn(ui.mode === 'closed' ? 'chev-u' : 'chev-d', ui.mode === 'closed' ? 'Listen einblenden' : 'Listen ausblenden', () => {
        ui.mode = ui.mode === 'closed' ? 'open' : 'closed';
        render();
      }), h('span', { class: 'band-name' }, proj.name)),
      dots,
      h('div', { class: 'right' }, ...pager,
        ibtn('expand', ui.mode === 'max' ? 'Projektseite schließen' : 'Projektseite öffnen', () => { ui.mode = ui.mode === 'max' ? 'open' : 'max'; ui.page = 0; render(); }, 'pa-max' + (ui.mode === 'max' ? ' on' : '')),
        ibtn('pencil', 'Projekt umbenennen / Farbe …', () => openProjectDialog(proj.id), 'pa'),
        ibtn('archive', 'Projekt archivieren', () => archiveProject(proj.id), 'pa'),
        ibtn('trash', 'Projekt löschen (Papierkorb)', () => deleteProject(proj.id), 'pa'),
        h('button', { type: 'button', class: 'ibtn reorder-btn' + (ui.reorder ? ' on' : ''), title: ui.reorder ? 'Reihenfolge ändern beenden' : 'Reihenfolge der Listen ändern', 'aria-label': 'Reihenfolge der Listen ändern', 'aria-pressed': String(!!ui.reorder), onclick: () => { ui.reorder = !ui.reorder; render(); } }, icon('reorder')),
        ibtn('plus', 'Neue Liste', addList)));
    el.style.setProperty('--band-bg', proj.color);
    el.style.setProperty('--band-fg', textOn(proj.color));
    return el;
  }

  function addList() {
    const p = curProject();
    const lists = L.listsOf(state, p.id);
    const l = { id: L.uid(), projectId: p.id, name: 'Neue Liste', order: lists.length ? lists[lists.length - 1].order + 1 : 1 };
    state.lists.push(l);
    if (ui.mode === 'closed') ui.mode = 'open';
    ui.page = pageInfo().pageOf(l.id);
    ui.mcol = 999;
    ui.renamingList = l.id;
    ui.focus = 'rename';
    saveSoon();
    render();
  }

  function deleteList(l) {
    if (l.deadline) { toast('Die Liste „Fristen“ gehört zu jedem Projekt und kann nicht gelöscht werden.'); return; }
    if (l.followup) { toast('Die Liste „Nachfassen“ gehört zu jedem Projekt und kann nicht gelöscht werden.'); return; }
    const n = L.todosInList(state, l.id).length;
    if (n && !window.confirm('Liste „' + l.name + '“ mit ' + n + ' Aufgabe(n) löschen?')) return;
    withUndo('Liste gelöscht – Aufgaben im Papierkorb.', () => {
      L.toBin(state, 'todo', state.todos.filter((t) => t.listId === l.id && !t.date && !t.done), Date.now());
      state.todos = state.todos.filter((t) => !(t.listId === l.id && !t.date));
      for (const t of state.todos) if (t.listId === l.id) t.listId = null;
      state.lists = state.lists.filter((x) => x.id !== l.id);
    });
  }

  function listsArea() {
    if (ui.showOverview) return overviewArea();
    if (ui.showTrash) return trashArea();
    if (ui.showArchive) return archiveArea();
    if (ui.showDone) return doneArea();
    const p = curProject();
    const { entries, pagesArr, widths } = pageInfo();
    const cols = [];
    const idx = pagesArr[ui.page] || [];
    const visible = idx.map((i) => entries[i]);
    visible.forEach((l) => cols.push(l.minutes ? minutesColumn(p) : l.sachstand ? sachstandColumn(p) : l.planned ? plannedColumn(p) : listColumn(l)));
    const section = h('section', { class: 'lists', 'aria-label': 'Listen von ' + p.name }, cols);
    section.style.setProperty('--cols', String(visible.length));
    // Dynamische Spaltenbreiten: Anteil nach Textinhalt der Aufgaben
    if (!isMobile()) section.style.gridTemplateColumns = idx.map((i) => 'minmax(150px, ' + widths[i] + 'fr)').join(' ');
    section.addEventListener('dragover', (e) => {
      if (!drag || (drag.kind !== 'list' && drag.kind !== 'todo')) return;
      const r = section.getBoundingClientRect();
      const edge = Math.min(90, r.width * 0.1);
      armFlip(e.clientX < r.left + edge ? -1 : e.clientX > r.right - edge ? 1 : 0);
    });
    if (isMobile()) {
      // Wischen: ein Fenster pro Spalte; Punkte im Band folgen der Position, Position bleibt beim Neuzeichnen erhalten
      const place = () => { section.scrollLeft = Math.min(ui.mcol || 0, cols.length - 1) * section.clientWidth; };
      requestAnimationFrame(() => { place(); });
      let t = null;
      section.addEventListener('scroll', () => {
        clearTimeout(t);
        t = setTimeout(() => {
          const i = Math.round(section.scrollLeft / Math.max(1, section.clientWidth));
          if (i === ui.mcol) return;
          ui.mcol = i;
          document.querySelectorAll('.band .dotbtn').forEach((d, k) => d.classList.toggle('on', k === i));
        }, 60);
      }, { passive: true });
    }
    return section;
  }

  // ---------- Sachstand ----------
  const LEVELS = [['', 'Ohne Ampel'], ['ok', 'Läuft'], ['warn', 'Achtung'], ['bad', 'Kritisch']];
  function sachstandColumn(p) {
    const lvl = h('div', { class: 'lvls', role: 'group', 'aria-label': 'Ampel' }, LEVELS.map(([v, label]) =>
      h('button', { type: 'button', class: 'lvl' + (v ? ' lvl-' + v : ' lvl-none'), title: label, 'aria-label': label, 'aria-pressed': String((p.statusLevel || '') === v),
        onclick: () => { if (v) p.statusLevel = v; else delete p.statusLevel; p.statusAt = today; saveSoon(); render(); } })));
    let body;
    if (ui.editStatus === p.id) {
      const ta = h('textarea', { class: 'sach-edit', maxlength: '600', rows: '7', 'data-focus': 'sach', 'aria-label': 'Sachstand', placeholder: 'Aktueller Stand in wenigen Worten …' });
      ta.value = p.status || '';
      let done = false;
      const finish = (commit, immediate) => {
        if (done) return;
        done = true;
        ui.editStatus = null;
        const v = ta.value.trim();
        if (commit && v !== (p.status || '')) {
          if (v) p.status = v; else delete p.status;
          p.statusAt = today;
          saveSoon();
        }
        if (immediate) render(); else renderLater();
      };
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true, true); }
      });
      ta.addEventListener('blur', () => finish(true, false));
      body = [ta, h('p', { class: 'sach-hint' }, 'Kurz und bündig – Strg+Enter oder Klick daneben speichert.')];
    } else {
      body = [
        h('div', { class: 'sach-text' + (p.status ? '' : ' empty'), tabindex: '0', title: 'Klicken zum Bearbeiten',
          onclick: () => { ui.editStatus = p.id; ui.focus = 'sach'; render(); },
          onkeydown: (e) => { if (e.key === 'Enter') { ui.editStatus = p.id; ui.focus = 'sach'; render(); } } },
        p.status || 'Aktuellen Stand in wenigen Worten beschreiben …'),
        p.statusAt ? h('p', { class: 'sach-meta' }, 'Stand: ' + fmtFull.format(L.parseISO(p.statusAt))) : null,
      ];
    }
    return h('section', { class: 'list-col sach-col' + (p.statusLevel ? ' sach-' + p.statusLevel : '') },
      h('div', { class: 'list-head' }, h('h3', { class: 'sach-title' }, 'Sachstand'), lvl),
      ...body,
      h('div', { class: 'fill' }));
  }

  // ---------- Übersicht: Sachstände aller Projekte ----------
  const LEVEL_TEXT = { ok: 'läuft', warn: 'Achtung', bad: 'kritisch' };
  /** Erscheint das Projekt in der Übersicht? Intern: nein. „Sonstige …“: standardmäßig nein. Sonst nach Haken im Projektfenster. */
  const overviewDefault = (name) => !/^sonstig/i.test(String(name || '').trim());
  const inOverview = (p) => !p.internal && (typeof p.overview === 'boolean' ? p.overview : overviewDefault(p.name));
  function overviewArea() {
    const root = h('section', { class: 'lists overview-view', 'aria-label': 'Sachstände aller Projekte' });
    const ps = activeProjects().filter(inOverview);
    const grid = h('div', { class: 'ovgrid' }, ps.map((p) => {
      const open = L.openCountForProject(state, p.id);
      const card = h('div', { class: 'ovcard' + (p.statusLevel ? ' ov-' + p.statusLevel : ''), role: 'button', tabindex: '0', title: 'Projekt öffnen',
        onclick: () => openProjectFromOverview(p.id), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProjectFromOverview(p.id); } } },
        h('div', { class: 'ovhead' },
          h('span', { class: 'ovname' }, p.name),
          badge(p),
          h('span', { class: 'ovlvl lvl-' + (p.statusLevel || 'none'), title: p.statusLevel ? LEVEL_TEXT[p.statusLevel] : 'ohne Ampel' })),
        h('div', { class: 'ovtext' + (p.status ? '' : ' empty') }, p.status || 'Noch kein Sachstand'),
        h('div', { class: 'ovmeta' }, (p.statusAt ? 'Stand ' + fmtFull.format(L.parseISO(p.statusAt)) + ' · ' : '') + open + ' offen'));
      card.style.setProperty('--c', p.color);
      return card;
    }));
    root.append(h('div', { class: 'ov-wrap' }, ps.length ? grid : h('p', { class: 'arch-empty' }, 'Keine Projekte (interne Projekte erscheinen hier nicht).')));
    return root;
  }
  function openProjectFromOverview(id) {
    ui.projectId = id; ui.showOverview = false; ui.showDone = false; ui.showArchive = false; ui.showTrash = false;
    ui.page = 0; ui.mcol = 0;
    if (ui.mode === 'closed') ui.mode = 'open';
    ui.mproj = null;
    // Die Spalte „Sachstand“ ist die letzte der Seite: dorthin blättern
    ui.page = pageInfo().pageOf('sachstand');
    render();
  }

  // ---------- Archiv ----------
  function archiveProject(id) {
    const p = projectById(id);
    if (!p || p.archived) return;
    if (activeProjects().length <= 1) { toast('Das letzte aktive Projekt kann nicht archiviert werden.'); return; }
    withUndo('Projekt „' + p.name + '“ archiviert (Reiter „Archiv“).', () => {
      p.archived = true;
      p.archivedAt = today;
      ui.projectId = firstActive().id;
      ui.page = 0;
      ui.reorder = false;
    });
  }
  function restoreProject(id) {
    const p = projectById(id);
    if (!p) return;
    delete p.archived;
    delete p.archivedAt;
    delete p.trashed;
    delete p.trashedAt;
    ui.projectId = p.id;
    ui.showArchive = false;
    ui.showTrash = false; ui.showOverview = false;
    ui.showDone = false;
    ui.archiveProject = null;
    ui.page = 0;
    saveSoon();
    render();
    toast('Projekt „' + p.name + '“ wiederhergestellt.');
  }
  const projectStats = (p) => ({ todos: state.todos.filter((t) => t.projectId === p.id).length, minutes: state.minutes.filter((m) => m.projectId === p.id).length });
  function archiveArea() {
    const root = h('section', { class: 'lists archive-view', 'aria-label': 'Archiv' });
    const open = ui.archiveProject && projectById(ui.archiveProject);
    if (open && open.archived && !open.trashed) { root.append(archiveDetail(open)); return root; }
    ui.archiveProject = null;
    const results = h('div', { class: 'arch-results' });
    const inp = h('input', { type: 'search', class: 'arch-search', placeholder: 'Archiv durchsuchen: Projekte, Aufgaben, Mitschriften …', 'aria-label': 'Archiv durchsuchen', 'data-focus': 'archsearch', autocomplete: 'off' });
    inp.value = ui.archiveQuery || '';
    const draw = () => results.replaceChildren(archiveResults(ui.archiveQuery || ''));
    inp.addEventListener('input', () => { ui.archiveQuery = inp.value; draw(); });
    draw();
    root.append(h('div', { class: 'arch-wrap' }, inp, results));
    return root;
  }
  function projectCard(p) {
    const st = projectStats(p);
    const bar = h('span', { class: 'abar' });
    bar.style.setProperty('--c', p.color);
    return h('div', { class: 'acard' }, bar,
      h('div', { class: 'abody' },
        h('div', { class: 'atitle' }, p.name, ' ', badge(p)),
        h('div', { class: 'ameta' }, (p.archivedAt ? 'archiviert am ' + fmtFull.format(L.parseISO(p.archivedAt)) + ' · ' : '') + st.todos + ' Aufgaben · ' + st.minutes + ' Mitschriften'),
        p.status ? h('div', { class: 'astatus' }, p.status) : null),
      h('div', { class: 'aact' },
        h('button', { type: 'button', onclick: () => { ui.archiveProject = p.id; render(); } }, 'Ansehen'),
        h('button', { type: 'button', onclick: () => restoreProject(p.id) }, 'Wiederherstellen')));
  }
  function todoRow(t) {
    return h('li', { class: 'arow', tabindex: '0', onclick: () => openEdit(t.id), onkeydown: (e) => { if (e.key === 'Enter') openEdit(t.id); } },
      h('span', { class: 'abox', 'aria-hidden': 'true' }, t.done ? '☑' : '☐'),
      t.date ? h('span', { class: 'ad' }, fmtFull.format(L.parseISO(t.date))) : null,
      h('span', { class: 'at' + (t.done ? ' done-text' : '') }, L.isHeading(t.text) ? L.headingText(t.text) : t.text));
  }
  function minuteRow(m, withProject) {
    const p = withProject ? projectById(m.projectId) : null;
    return h('li', { class: 'arow', tabindex: '0', onclick: () => openMinute(m.id), onkeydown: (e) => { if (e.key === 'Enter') openMinute(m.id); } },
      h('span', { class: 'abox', 'aria-hidden': 'true' }, '✎'),
      h('span', { class: 'ad' }, fmtFull.format(L.parseISO(m.date))),
      h('span', { class: 'at' }, m.title || 'Besprechung'), p ? badge(p) : null);
  }
  function archiveResults(query) {
    const r = L.searchArchive(state, query);
    const out = document.createDocumentFragment();
    const sec = (title, kids) => { if (kids.length) out.append(h('h3', { class: 'asec' }, title), h('div', { class: 'agrid' }, kids)); };
    if (!state.projects.some((p) => p.archived && !p.trashed)) {
      out.append(h('p', { class: 'arch-empty' }, 'Das Archiv ist leer. Projekte archivieren Sie über das Archiv-Symbol rechts in der farbigen Leiste; sie verschwinden dann aus Kalender, Reitern und Suche, bleiben hier aber durchsuchbar.'));
      return out;
    }
    sec('Projekte', r.projects.map(projectCard));
    if (r.todos.length) out.append(h('h3', { class: 'asec' }, 'Aufgaben'), h('ul', { class: 'alist' }, r.todos.map((t) => {
      const li = todoRow(t);
      const pr = projectById(t.projectId);
      if (pr) li.append(badge(pr));
      return li;
    })));
    if (r.minutes.length) out.append(h('h3', { class: 'asec' }, 'Mitschriften'), h('ul', { class: 'alist' }, r.minutes.map((m) => minuteRow(m, true))));
    if (!r.projects.length && !r.todos.length && !r.minutes.length) out.append(h('p', { class: 'arch-empty' }, 'Nichts gefunden.'));
    return out;
  }
  function archiveDetail(p) {
    const wrap = h('div', { class: 'arch-wrap arch-detail' });
    wrap.append(h('div', { class: 'adhead' },
      h('button', { type: 'button', class: 'aback', onclick: () => { ui.archiveProject = null; render(); } }, '← Archiv'),
      h('h2', {}, p.name, ' ', badge(p)),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', onclick: () => restoreProject(p.id) }, 'Wiederherstellen'),
      h('button', { type: 'button', class: 'danger', onclick: () => { ui.archiveProject = null; deleteProject(p.id); } }, 'Endgültig löschen')));
    if (p.status) wrap.append(h('h3', { class: 'asec' }, 'Sachstand' + (p.statusAt ? ' (' + fmtFull.format(L.parseISO(p.statusAt)) + ')' : '')), h('p', { class: 'astatus big' }, p.status));
    const mins = L.minutesOf(state, p.id);
    if (mins.length) wrap.append(h('h3', { class: 'asec' }, 'Mitschriften'), h('ul', { class: 'alist' }, mins.map((m) => minuteRow(m, false))));
    const groups = L.listsOf(state, p.id).map((l) => [l.name, state.todos.filter((t) => t.listId === l.id)]);
    groups.push(['Ohne Liste', state.todos.filter((t) => t.projectId === p.id && !t.listId)]);
    for (const [name, todos] of groups) {
      if (!todos.length) continue;
      todos.sort((a, b) => (a.done - b.done) || ((a.date || '9999') < (b.date || '9999') ? -1 : 1) || a.order - b.order);
      wrap.append(h('h3', { class: 'asec' }, name), h('ul', { class: 'alist' }, todos.map(todoRow)));
    }
    return wrap;
  }

  // ---------- Mitschriften ----------
  const fmtMin = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const personText = (x) => (x.org ? x.name + ' – ' + x.org : x.name);
  const timeSpan = (m) => (m.start && m.end ? m.start + '–' + m.end : m.start ? 'ab ' + m.start : m.end ? 'bis ' + m.end : '');
  function minutesColumn(p) {
    const list = L.minutesOf(state, p.id);
    const items = h('ul', { class: 'items minutes' }, list.map((m) => {
      const li = h('li', { class: 'mcard', tabindex: '0', title: [m.title || 'Besprechung', fmtMin.format(L.parseISO(m.date)) + (timeSpan(m) ? ', ' + timeSpan(m) + ' Uhr' : ''), m.participants.length ? 'Teilnehmer: ' + m.participants.map(personText).join('; ') : ''].filter(Boolean).join('\n') },
        h('span', { class: 'mc-title' }, m.title || 'Besprechung'),
        h('span', { class: 'mc-date' }, fmtFull.format(L.parseISO(m.date))));
      li.addEventListener('click', () => openMinute(m.id));
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMinute(m.id); } });
      return li;
    }));
    return h('section', { class: 'list-col minutes-col' },
      h('div', { class: 'list-head' }, h('h3', { class: 'minutes-title', title: 'Mitschriften von Besprechungen' }, 'Mitschriften'),
        list.length ? h('button', { type: 'button', class: 'minall', title: 'Alle Mitschriften dieses Projekts als eine Word-Datei', 'aria-label': 'Alle Mitschriften als Word-Datei', onclick: () => exportAllMinutes(p) }, icon('download'), ' Word') : null),
      h('button', { type: 'button', class: 'newmin', onclick: () => openMinute(null) }, '+ Neue Mitschrift'),
      list.length ? items : h('p', { class: 'mhint' }, 'Hier stehen Protokolle und Notizen aus Besprechungen mit Datum, Zeit und Teilnehmern.'),
      h('div', { class: 'fill' }));
  }

  function plannedColumn(p) {
    const items = h('ul', { class: 'items' }, L.plannedForProject(state, p.id).map((t) => todoItem(t, { datePrefix: true })));
    for (const r of state.recurs.filter((x) => x.projectId === p.id)) {
      items.append(h('li', { class: 'todo virtual', title: 'Wiederkehrende Aufgabe – anklicken für Details', onclick: () => openRule(r.id) },
        h('span', { class: 'check ghost', 'aria-hidden': 'true' }, icon('check')),
        h('span', { class: 'todo-text' }, r.text)));
    }
    return h('div', { class: 'list-col planned' },
      h('div', { class: 'list-head' }, h('h3', { class: 'planned-title', title: 'Alle datierten, offenen Aufgaben dieses Projekts' }, 'Geplant')),
      items,
      h('div', { class: 'fill' }));
  }

  function dayLabel(key) {
    if (key === 'alt') return 'Früher';
    if (key === today) return 'Heute';
    if (key === L.addDays(today, -1)) return 'Gestern';
    return fmtDate.format(L.parseISO(key));
  }
  /** Bereich „Erledigt“: alle abgehakten Aufgaben, zuletzt erledigte zuerst. */
  function doneArea() {
    const root = h('section', { class: 'lists done-view', 'aria-label': 'Erledigte Aufgaben' });
    const all = L.doneTodos(state);
    if (!all.length) {
      root.append(h('p', { class: 'done-empty' }, 'Noch nichts erledigt. Abgehakte Aufgaben erscheinen hier, die zuletzt erledigten oben.'));
      return root;
    }
    const wrap = h('div', { class: 'done-list' });
    let key = null;
    let ul = null;
    for (const t of all) {
      const when = t.doneAt ? new Date(t.doneAt) : null;
      const k = when ? L.toISO(when) : 'alt';
      if (k !== key) {
        key = k;
        wrap.append(h('h3', { class: 'done-day' }, dayLabel(k)));
        ul = h('ul', { class: 'items' });
        wrap.append(ul);
      }
      ul.append(todoItem(t, { showProject: true, time: when }));
    }
    root.append(wrap);
    return root;
  }

  function listColumn(l) {
    const items = h('ul', { class: 'items' }, (l.deadline ? L.fristenOf(state, l.id) : l.followup ? L.followOf(state, l.id) : L.todosInList(state, l.id)).map((t) => todoItem(t, l.deadline || l.followup ? { datePrefix: true } : {})));
    let headContent;
    if (ui.renamingList === l.id) {
      const inp = h('input', { class: 'head-input', type: 'text', maxlength: '40', 'data-focus': 'rename', 'aria-label': 'Listenname' });
      inp.value = l.name;
      let finished = false;
      const finish = (commit, immediate) => {
        if (finished) return;
        finished = true;
        ui.renamingList = null;
        const v = inp.value.trim();
        if (commit && v && v !== l.name) { l.name = v; saveSoon(); }
        if (immediate) render(); else renderLater();
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true, true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
      });
      inp.addEventListener('blur', () => finish(true, false));
      headContent = inp;
    } else {
      headContent = l.deadline
        ? h('h3', { class: 'frist-title', title: 'Fristen: stehen rot im Kalender, wandern nicht mit und mahnen, bis sie erledigt sind' }, l.name)
        : h('h3', { title: 'Doppelklick zum Umbenennen', ondblclick: () => { ui.renamingList = l.id; ui.focus = 'rename'; render(); } }, l.name);
    }
    const customs = L.listsOf(state, l.projectId).filter((x) => !x.deadline);
    const ci = customs.findIndex((x) => x.id === l.id);
    const mv = (dir, label, glyph) => h('button', { type: 'button', class: 'lmv', title: label, 'aria-label': label, disabled: ci + dir < 0 || ci + dir >= customs.length ? true : null, onclick: () => moveListBy(l, dir) }, glyph);
    const head = h('div', { class: 'list-head' + (ui.reorder ? ' draggable' : '') },
      ui.reorder && !l.deadline && !l.followup ? h('button', { type: 'button', class: 'x', title: 'Liste löschen', 'aria-label': 'Liste löschen', onclick: () => deleteList(l) }, '×') : null,
      ui.reorder && !l.deadline ? h('span', { class: 'lmove' }, mv(-1, 'Liste nach links (auch auf die vorige Seite)', '‹'), mv(1, 'Liste nach rechts (auch auf die nächste Seite)', '›')) : null,
      headContent);
    const col = h('section', { class: 'list-col', 'data-list': l.id }, head, items, fillArea('list-' + l.id, true, (raw) => addTodo(raw, { listId: l.id })));

    wireTodoDrop(col, items, l.deadline
      ? (id) => {
        const t = state.todos.find((x) => x.id === id);
        if (!t) return;
        if (!t.date) t.date = L.addDays(today, 7);
        t.listId = l.id;
        t.projectId = l.projectId;
        delete t.origDate;
      }
      : (id, idx) => L.moveToList(state, id, l.id, idx));

    if (ui.reorder) {
      head.setAttribute('draggable', 'true');
      head.addEventListener('dragstart', (e) => {
        drag = { kind: 'list', id: l.id };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', l.id);
      });
      head.addEventListener('dragend', () => { drag = null; clearMarks(); });
      col.addEventListener('dragover', (e) => {
        if (!drag || drag.kind !== 'list' || drag.id === l.id) return;
        e.preventDefault();
        clearMarks();
        const r = col.getBoundingClientRect();
        col.classList.add(e.clientX > r.left + r.width / 2 ? 'insert-right' : 'insert-left');
      });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) clearMarks(); });
      col.addEventListener('drop', (e) => {
        if (!drag || drag.kind !== 'list' || drag.id === l.id) return;
        e.preventDefault();
        const r = col.getBoundingClientRect();
        const right = e.clientX > r.left + r.width / 2;
        const others = L.listsOf(state, l.projectId).filter((x) => x.id !== drag.id);
        const i = others.findIndex((x) => x.id === l.id) + (right ? 1 : 0);
        L.reorderLists(state, drag.id, i);
        drag = null;
        clearMarks();
        saveSoon();
        render();
      });
    }
    return col;
  }

  /** Verschiebt eine Liste um eine Stelle (über Seitengrenzen hinweg); die Ansicht folgt der Liste. */
  function moveListBy(l, dir) {
    const lists = L.listsOf(state, l.projectId);
    const customs = lists.filter((x) => !x.deadline);
    const ci = customs.findIndex((x) => x.id === l.id);
    if (ci < 0 || ci + dir < 0 || ci + dir >= customs.length) return;
    L.reorderLists(state, l.id, (lists.some((x) => x.deadline) ? 1 : 0) + ci + dir);
    saveSoon();
    ui.page = pageInfo().pageOf(l.id);
    render();
  }

  // ---------- Projekt-Tabs ----------
  function tabsBar() {
    const tabs = activeProjects().map((p) => {
      const active = !ui.showDone && !ui.showArchive && !ui.showTrash && !ui.showOverview && p.id === curProject().id;
      const count = L.openCountForProject(state, p.id);
      const el = h('div', { class: 'ptab proj' + (p.internal ? ' internal' : ''), 'aria-current': active ? 'page' : null, title: p.internal ? 'Internes Projekt' : null },
        h('button', { type: 'button', class: 'tabmain', onclick: () => {
          // Klick auf das bereits geöffnete Projekt klappt es wieder zu, sonst wird es geöffnet
          if (active && ui.mode === 'open') { ui.mode = 'closed'; ui.reorder = false; render(); return; }
          ui.projectId = p.id; ui.showDone = false; ui.showArchive = false; ui.showTrash = false; ui.showOverview = false; ui.page = 0; ui.reorder = false; ui.mode = 'open'; render();
        } }, p.name, ' ', h('span', { class: 'count' }, count)));
      el.style.setProperty('--pc', p.color || '#8f8f8f');
      // Reiter per Ziehen umsortieren
      el.setAttribute('draggable', 'true');
      el.addEventListener('dragstart', (e) => {
        drag = { kind: 'tab', id: p.id };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', p.id);
      });
      el.addEventListener('dragend', () => { drag = null; clearMarks(); });
      el.addEventListener('dragover', (e) => {
        if (drag && drag.kind === 'tab' && drag.id !== p.id) {
          e.preventDefault();
          clearMarks();
          const r = el.getBoundingClientRect();
          el.classList.add(e.clientX > r.left + r.width / 2 ? 'insert-right' : 'insert-left');
        } else if (drag && drag.kind === 'todo') { e.preventDefault(); el.classList.add('drop-target'); }
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-target', 'insert-left', 'insert-right'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('drop-target');
        if (drag && drag.kind === 'tab') {
          if (drag.id !== p.id) {
            const r = el.getBoundingClientRect();
            const right = e.clientX > r.left + r.width / 2;
            const others = state.projects.filter((x) => x.id !== drag.id);
            L.reorderProjects(state, drag.id, others.findIndex((x) => x.id === p.id) + (right ? 1 : 0));
            saveSoon();
          }
          drag = null;
          clearMarks();
          render();
          return;
        }
        if (!drag || drag.kind !== 'todo') return;
        const first = L.listsOf(state, p.id).find((l) => !l.deadline && !l.followup);
        if (!first) { toast('Dieses Projekt hat noch keine Liste.'); return; }
        L.moveToList(state, drag.id, first.id, null);
        drag = null;
        saveSoon();
        render();
        toast('In „' + p.name + ' › ' + first.name + '“ abgelegt.');
      });
      return el;
    });
    const doneTab = h('div', { class: 'ptab donetab', 'aria-current': ui.showDone ? 'page' : null },
      h('button', { type: 'button', class: 'tabmain', onclick: () => { if (ui.showDone && ui.mode === 'open') { ui.mode = 'closed'; render(); return; } ui.showDone = true; ui.showArchive = false; ui.showTrash = false; ui.showOverview = false; ui.reorder = false; if (ui.mode === 'closed') ui.mode = 'open'; render(); } },
        'Erledigt ', h('span', { class: 'count' }, state.todos.filter((t) => t.done).length)));
    const plus = h('div', { class: 'ptab' }, h('button', { type: 'button', class: 'tabmain', title: 'Neues Projekt', 'aria-label': 'Neues Projekt', onclick: () => openProjectDialog(null) }, '+'));
    // Auf „+“ ablegen = ans Ende verschieben
    plus.addEventListener('dragover', (e) => { if (drag && drag.kind === 'tab') { e.preventDefault(); clearMarks(); plus.classList.add('insert-left'); } });
    plus.addEventListener('dragleave', () => plus.classList.remove('insert-left'));
    plus.addEventListener('drop', (e) => {
      if (!drag || drag.kind !== 'tab') return;
      e.preventDefault();
      L.reorderProjects(state, drag.id, state.projects.length);
      drag = null;
      clearMarks();
      saveSoon();
      render();
    });
    tabs.push(plus);
    const ovTab = h('div', { class: 'ptab archtab ovtab', 'aria-current': ui.showOverview ? 'page' : null },
      h('button', { type: 'button', class: 'tabmain', title: 'Sachstände aller Projekte', onclick: () => { if (ui.showOverview && ui.mode === 'open') { ui.mode = 'closed'; render(); return; } ui.showOverview = true; ui.showArchive = false; ui.showTrash = false; ui.showDone = false; ui.reorder = false; if (ui.mode === 'closed') ui.mode = 'open'; render(); } }, 'Übersicht'));
    const archTab = h('div', { class: 'ptab archtab', 'aria-current': ui.showArchive ? 'page' : null },
      h('button', { type: 'button', class: 'tabmain', title: 'Archivierte Projekte durchsuchen', onclick: () => { ui.showArchive = true; ui.showDone = false; ui.showTrash = false; ui.showOverview = false; ui.reorder = false; ui.archiveProject = null; ui.focus = 'archsearch'; if (ui.mode === 'closed') ui.mode = 'open'; render(); } },
        'Archiv ', h('span', { class: 'count' }, state.projects.filter((p) => p.archived && !p.trashed).length)));
    const trashTab = h('div', { class: 'ptab archtab trashtab', 'aria-current': ui.showTrash ? 'page' : null },
      h('button', { type: 'button', class: 'tabmain', title: 'Gelöschte Aufgaben, Mitschriften und Projekte wiederherstellen', onclick: () => { if (ui.showTrash && ui.mode === 'open') { ui.mode = 'closed'; render(); return; } ui.showTrash = true; ui.showArchive = false; ui.showDone = false; ui.showOverview = false; ui.reorder = false; if (ui.mode === 'closed') ui.mode = 'open'; render(); } },
        'Papierkorb ', h('span', { class: 'count' }, state.projects.filter((p) => p.trashed).length + (state.bin || []).length)));
    return h('footer', { class: 'tabs' }, h('div', { class: 'ptabs' }, tabs), h('div', { class: 'tail' }, ovTab, doneTab, trashTab, archTab), h('div', { class: 'tabhelp' }, ibtn('help', 'Bedienung', () => $('#help-dialog').showModal())));
  }
  function moreIcon() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>';
    return svg;
  }

  function deleteProject(id) {
    const p = projectById(id);
    if (!p || p.trashed) return;
    if (!p.archived && activeProjects().length <= 1) { toast('Das letzte aktive Projekt kann nicht gelöscht werden.'); return; }
    withUndo('Projekt „' + p.name + '“ in den Papierkorb verschoben.', () => {
      p.trashed = true;
      p.trashedAt = today;
      ui.projectId = firstActive().id;
      ui.page = 0;
      ui.reorder = false;
    });
  }
  /** Löscht ein Projekt samt Listen, Listenaufgaben und Mitschriften endgültig. */
  function purgeProject(id) {
    const p = projectById(id);
    if (!p) return;
    const n = state.todos.filter((t) => t.projectId === id).length;
    const nm = state.minutes.filter((m) => m.projectId === id).length;
    if (!window.confirm('Projekt „' + p.name + '“ mit ' + n + ' Aufgabe(n) und ' + nm + ' Mitschrift(en) endgültig löschen? Das lässt sich nicht rückgängig machen.')) return;
    withUndo('Projekt endgültig gelöscht.', () => {
      const listIds = new Set(state.lists.filter((l) => l.projectId === id).map((l) => l.id));
      state.todos = state.todos.filter((t) => !(listIds.has(t.listId) && !t.date));
      for (const t of state.todos) { if (listIds.has(t.listId)) t.listId = null; if (t.projectId === id) t.projectId = null; }
      for (const r of state.recurs) if (r.projectId === id) r.projectId = null;
      state.lists = state.lists.filter((l) => !listIds.has(l.id));
      state.minutes = state.minutes.filter((m) => m.projectId !== id);
      state.projects = state.projects.filter((x) => x.id !== id);
    });
  }
  function binRestore(b) {
    let it = null;
    withUndo((b.kind === 'todo' ? 'Aufgabe' : 'Mitschrift') + ' wiederhergestellt.', () => { it = L.restoreFromBin(state, b.id, curProject().id, Date.now()); });
    if (it && b.kind === 'minute' && window.TagwerkJournal) window.TagwerkJournal.write(Object.assign({}, it, { questions: it.questions || [] }), Date.now(), 'aus Papierkorb').catch(() => {});
    if (it) {
      const p = projectById(it.projectId);
      toast((b.kind === 'todo' ? 'Aufgabe „' + it.text.slice(0, 40) + '“' : 'Mitschrift „' + (it.title || 'ohne Titel') + '“') + ' ist wieder da' + (p ? ' (' + p.name + (it.date && b.kind === 'todo' ? ', ' + fmtShort.format(L.parseISO(it.date)) : '') + ')' : '') + '.');
    }
  }
  function binPurge(ids) {
    withUndo(ids.length === 1 ? 'Endgültig gelöscht.' : ids.length + ' Einträge endgültig gelöscht.', () => { state.bin = (state.bin || []).filter((x) => !ids.includes(x.id)); });
  }
  function binSection() {
    const items = (state.bin || []).slice().sort((a, b) => b.at - a.at);
    if (!items.length) return null;
    const fmtAt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return h('div', { class: 'bin' },
      h('div', { class: 'bin-head' }, h('h3', {}, 'Gelöschte Aufgaben und Mitschriften'), h('span', { class: 'bin-hint' }, 'werden 60 Tage aufbewahrt'),
        h('button', { type: 'button', class: 'danger', onclick: () => { if (window.confirm('Alle ' + items.length + ' Einträge endgültig löschen?')) binPurge(items.map((x) => x.id)); } }, 'Papierkorb leeren')),
      h('ul', { class: 'bin-list' }, items.map((b) => {
        const it = b.item;
        const p = projectById(it.projectId);
        const what = b.kind === 'todo' ? it.text : (it.title || 'Mitschrift ohne Titel');
        const meta = [b.kind === 'todo' ? 'Aufgabe' : 'Mitschrift', p ? p.name + (p.trashed ? ' (Projekt gelöscht)' : '') : 'ohne Projekt',
          b.kind === 'todo' && it.date ? 'für ' + fmtShort.format(L.parseISO(it.date)) : b.kind === 'minute' && it.date ? 'vom ' + fmtShort.format(L.parseISO(it.date)) : '',
          'gelöscht ' + fmtAt.format(new Date(b.at))].filter(Boolean).join(' · ');
        return h('li', { class: 'bin-row' },
          h('span', { class: 'bin-kind', 'aria-hidden': 'true' }, b.kind === 'todo' ? '☐' : '✎'),
          h('div', { class: 'bin-main' }, h('div', { class: 'bin-text' }, L.stripTaskMarks(String(what)).slice(0, 160)), h('div', { class: 'bin-meta' }, meta)),
          h('button', { type: 'button', onclick: () => binRestore(b) }, 'Wiederherstellen'),
          h('button', { type: 'button', class: 'danger', title: 'Endgültig löschen', 'aria-label': 'Endgültig löschen', onclick: () => binPurge([b.id]) }, '×'));
      })));
  }
  function trashArea() {
    const root = h('section', { class: 'lists archive-view', 'aria-label': 'Papierkorb' });
    const gone = state.projects.filter((p) => p.trashed);
    const bin = binSection();
    if (!gone.length && !bin) { root.append(h('div', { class: 'arch-wrap' }, h('p', { class: 'arch-empty' }, 'Der Papierkorb ist leer. Gelöschte Aufgaben, Mitschriften und Projekte landen hier und lassen sich zurückholen.'))); return root; }
    if (!gone.length) { root.append(h('div', { class: 'arch-wrap' }, bin)); return root; }
    root.append(h('div', { class: 'arch-wrap' }, bin, gone.length && bin ? h('h3', { class: 'bin-sub' }, 'Gelöschte Projekte') : null, h('div', { class: 'agrid' }, gone.map((p) => {
      const st = projectStats(p);
      const bar = h('span', { class: 'abar' });
      bar.style.setProperty('--c', p.color);
      return h('div', { class: 'acard' }, bar,
        h('div', { class: 'abody' },
          h('div', { class: 'atitle' }, p.name, ' ', badge(p)),
          h('div', { class: 'ameta' }, (p.trashedAt ? 'gelöscht am ' + fmtFull.format(L.parseISO(p.trashedAt)) + ' · ' : '') + st.todos + ' Aufgaben · ' + st.minutes + ' Mitschriften')),
        h('div', { class: 'aact' },
          h('button', { type: 'button', onclick: () => restoreProject(p.id) }, 'Wiederherstellen'),
          h('button', { type: 'button', class: 'danger', onclick: () => purgeProject(p.id) }, 'Endgültig löschen')));
    }))));
    return root;
  }

  // ---------- Dialog: Mitschrift ----------
  function setupMinute(minDlg) {
  const q = (sel) => minDlg.querySelector(sel);
  const minBody = q('#min-body');
  let minCtx = null;
  let minDirty = false;
  // Fragen/Klärungen: eigene Checkliste zur Mitschrift (Arbeitskopie bis zum Speichern)
  let minQuestions = [];
  const qNew = q('#min-q-new');
  let qDrag = null;
  const clearQMarks = () => q('#min-questions').querySelectorAll('.ins-before, .ins-after').forEach((x) => x.classList.remove('ins-before', 'ins-after'));
  function qDropIndex(y) {
    const lis = [...q('#min-questions').children].filter((x) => x.dataset.id !== qDrag);
    let idx = lis.length;
    for (let i = 0; i < lis.length; i++) { const r = lis[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { idx = i; break; } }
    return { lis, idx };
  }
  q('#min-questions').addEventListener('dragover', (e) => {
    if (!qDrag) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; clearQMarks();
    const { lis, idx } = qDropIndex(e.clientY);
    if (idx < lis.length) lis[idx].classList.add('ins-before'); else if (lis.length) lis[lis.length - 1].classList.add('ins-after');
  });
  q('#min-questions').addEventListener('drop', (e) => {
    if (!qDrag) return;
    e.preventDefault();
    const { idx } = qDropIndex(e.clientY);
    const from = minQuestions.findIndex((x) => x.id === qDrag);
    if (from >= 0) { const [it] = minQuestions.splice(from, 1); minQuestions.splice(idx > from ? idx : idx, 0, it); minDirty = true; draftSoon(); }
    qDrag = null; clearQMarks(); drawQuestions();
  });
  function addQuestion() {
    const v = qNew.value.trim();
    qNew.value = '';
    if (!v) return false;
    minQuestions.push({ id: L.uid(), text: v.slice(0, 500), done: false });
    minDirty = true; draftSoon();
    return true;
  }
  /** Offene Fragen als Aufgaben in die Liste „Nachfassen“ des Projekts der Mitschrift. */
  function questionsToFollow(list) {
    if (!minCtx) return;
    const pid = minCtx.projectId;
    const todo = list.filter((x) => !x.done && x.text.trim() && !(x.taskId && state.todos.some((t) => t.id === x.taskId)));
    if (!todo.length) { toast('Keine offenen Fragen ohne Aufgabe.'); return; }
    const title = q('#min-title').value.trim() || 'Besprechung';
    const d = q('#min-date').value;
    withUndo(todo.length + (todo.length === 1 ? ' Frage' : ' Fragen') + ' nach „Nachfassen“ übernommen.', () => {
      L.ensureDeadlineLists(state);
      const fl = L.listsOf(state, pid).find((l) => l.followup);
      for (const x of todo) {
        const t = { id: L.uid(), text: x.text.trim().slice(0, 500), date: null, listId: fl ? fl.id : null, projectId: pid, done: false,
          order: fl ? L.nextOrderInList(state, fl.id) : 0, notes: 'Aus Mitschrift „' + title + '“' + (d ? ' vom ' + fmtShort.format(L.parseISO(d)) + (d.slice(0, 4) ? d.slice(0, 4) : '') : '') + '.' };
        if (!t.listId) { t.date = today; t.order = L.nextOrder(state, today); }
        state.todos.push(t);
        x.taskId = t.id;
      }
    });
    minDirty = true; draftSoon();
    drawQuestions();
  }
  q('#min-q-follow').addEventListener('click', () => questionsToFollow(minQuestions));
  function drawQuestions(focusNew) {
    q('#min-q-follow').hidden = !minQuestions.some((x) => !x.done && !(x.taskId && state.todos.some((t) => t.id === x.taskId)));
    q('#minq-count').textContent = minQuestions.length ? minQuestions.filter((x) => x.done).length + '/' + minQuestions.length : '';
    q('#min-questions').replaceChildren(...minQuestions.map((it) => {
      const inp = h('input', { type: 'text', class: 'sub-input' + (it.done ? ' done' : ''), maxlength: '500', 'aria-label': 'Frage' });
      inp.value = it.text;
      inp.addEventListener('input', () => { it.text = inp.value; minDirty = true; draftSoon(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); qNew.focus(); } });
      inp.addEventListener('blur', () => { if (inp.value.trim()) return; minQuestions = minQuestions.filter((x) => x !== it); minDirty = true; drawQuestions(); });
      const grip = h('span', { class: 'grip', title: 'Ziehen zum Umsortieren', 'aria-hidden': 'true' }, '⠿');
      const li = h('li', { 'data-id': it.id }, grip,
        h('button', { type: 'button', class: 'check small' + (it.done ? ' on' : ''), role: 'checkbox', 'aria-checked': String(it.done), 'aria-label': 'Frage geklärt',
          onclick: () => { it.done = !it.done; minDirty = true; draftSoon(); drawQuestions(); } }, icon('check')),
        inp,
        it.taskId && state.todos.some((t) => t.id === it.taskId)
          ? h('span', { class: 'qlinked', title: 'Steht als Aufgabe in „Nachfassen“' }, '↩ Nachfassen')
          : it.done ? null : h('button', { type: 'button', class: 'qfollow', title: 'Als Aufgabe in „Nachfassen“ anlegen', 'aria-label': 'Als Aufgabe in Nachfassen anlegen', onclick: () => questionsToFollow([it]) }, '→'),
        h('button', { type: 'button', class: 'del', title: 'Frage entfernen', 'aria-label': 'Frage entfernen', onclick: () => { minQuestions = minQuestions.filter((x) => x !== it); minDirty = true; draftSoon(); drawQuestions(); } }, '×'));
      grip.addEventListener('mousedown', () => { li.draggable = true; });
      li.addEventListener('dragstart', (e) => { qDrag = it.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.id); li.classList.add('dragging'); });
      li.addEventListener('dragend', () => { qDrag = null; li.draggable = false; li.classList.remove('dragging'); clearQMarks(); });
      return li;
    }));
    if (focusNew) qNew.focus();
  }
  qNew.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (addQuestion()) drawQuestions(true); } });
  qNew.addEventListener('blur', () => { if (qNew.value.trim() && addQuestion()) drawQuestions(); });
  const questionsText = () => (minQuestions.length ? ['Fragen:', ...minQuestions.map((x) => (x.done ? '☑ ' : '☐ ') + x.text)] : []);
  // Entwurf: Jede Eingabe landet sofort in einem eigenen Speicher; geht die Seite verloren (iOS beendet Apps im Hintergrund), kommt der Text beim nächsten Start zurück.
  const DRAFT_KEY = 'tagwerk-entwurf-mitschrift';
  let draftTimer = null;
  function draftNow() {
    clearTimeout(draftTimer);
    if (!minCtx || !minDirty) return;
    journalNow();
    const body = minBody.value;
    const title = q('#min-title').value;
    if (!body.trim() && !title.trim()) return;
    const cur = minCtx.id ? state.minutes.find((x) => x.id === minCtx.id) : null;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        id: minCtx.id, projectId: minCtx.projectId, title, date: q('#min-date').value, start: q('#min-start').value, end: q('#min-end').value,
        participants: readPeople(), body, questions: minQuestions, at: Date.now(), base: cur ? cur.updatedAt || 0 : 0,
      }));
    } catch (e) { /* Speicher gesperrt */ }
  }
  const draftSoon = () => { clearTimeout(draftTimer); draftTimer = setTimeout(draftNow, 400); };
  // Journal: jeder Stand der Mitschrift wird dauerhaft im Gerät festgehalten (IndexedDB), unabhängig von Speichern und Abgleich
  const fmtSec = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  let journalAt = 0;
  function journalInfo(err) {
    const el = q('#min-saved');
    if (!el) return;
    if (!window.TagwerkJournal) { el.textContent = 'Journal in diesem Browser nicht verfügbar.'; return; }
    const cloud = state.sync && state.sync.last ? 'Cloud-Abgleich ' + fmtTime.format(new Date(state.sync.last)) : 'kein Cloud-Abgleich';
    el.textContent = (err ? 'Journal: Schreiben fehlgeschlagen! ' : journalAt ? 'Im Gerät gesichert ' + fmtSec.format(new Date(journalAt)) + ' · ' : 'Journal bereit · ') + cloud;
    el.classList.toggle('warn', !!err);
  }
  function minRecord() {
    return { id: minCtx.id, projectId: minCtx.projectId, title: q('#min-title').value, date: q('#min-date').value, start: q('#min-start').value, end: q('#min-end').value,
      participants: readPeople(), body: minBody.value, questions: minQuestions.map((x) => Object.assign({}, x)) };
  }
  function journalNow(label) {
    if (!minCtx || !window.TagwerkJournal) return;
    const rec = minRecord();
    if (!rec.body.trim() && !rec.title.trim()) return;
    window.TagwerkJournal.write(rec, Date.now(), label || '').then((w) => { if (w) { journalAt = Date.now(); journalInfo(); } }).catch((e) => { console.error('Journal', e); journalInfo(true); });
  }
  const draftClear = () => { clearTimeout(draftTimer); try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignorieren */ } };
  window.addEventListener('pagehide', draftNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) draftNow(); });

  /** Zeigt formatierten Text (Überschriften, Listen, fett, kursiv, Links) als DOM. */
  function blocksView(text) {
    const out = document.createDocumentFragment();
    const bl = L.parseBlocks(text);
    if (!bl.length) { out.append(h('p', { class: 'mempty' }, 'Noch kein Text.')); return out; }
    for (const b of bl) {
      if (b.t === 'h') out.append(h('h' + (b.level + 2), { class: 'mh' }, richMarks(b.text)));
      else if (b.t === 'hr') out.append(h('hr'));
      else if (b.t === 'p') out.append(h('p', {}, richMarks(b.text)));
      else {
        const lis = b.items.map((it) => h('li', { class: it.task === null ? null : 'task' + (it.task ? ' done' : '') },
          it.task === null ? null : h('span', { class: 'tbox', 'aria-hidden': 'true' }, it.task ? '☑' : '☐'), richMarks(it.text)));
        out.append(h(b.t, { class: b.t === 'ul' && b.items.some((i) => i.task !== null) ? 'tasks' : null, start: b.t === 'ol' && b.start !== 1 ? String(b.start) : null }, lis));
      }
    }
    return out;
  }
  // Neue Mitschrift: bleibt am Tag der Anlage im Modus „Schreiben“, bis man selbst auf „Lesen“ wechselt; ab dem Folgetag „Lesen“.
  const MODE_KEY = 'tagwerk-mitschrift-lesen';
  const readChoices = () => { try { return JSON.parse(localStorage.getItem(MODE_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function minWriteMode(m) {
    if ((m.created || '') !== today) return false;
    return readChoices()[m.id] !== today;
  }
  function minModeChoice(read) {
    if (!minCtx) return;
    const c = readChoices();
    for (const k of Object.keys(c)) if (c[k] !== today) delete c[k]; // alte Einträge aufräumen
    if (read) c[minCtx.id] = today; else delete c[minCtx.id];
    try { localStorage.setItem(MODE_KEY, JSON.stringify(c)); } catch (e) { /* ohne Speicher */ }
  }
  function minSetPreview(on) {
    minBody.hidden = on;
    q('#min-preview').hidden = !on;
    q('#min-tools').hidden = on;
    q('#min-mode-edit').setAttribute('aria-pressed', String(!on));
    q('#min-mode-view').setAttribute('aria-pressed', String(on));
    if (on) {
      const people = readPeople();
      const tbl = people.length
        ? h('table', { class: 'ptable' }, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Firma / Gemeinde / Behörde'))),
          h('tbody', {}, people.map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, x.org)))))
        : null;
      q('#min-preview').replaceChildren(...[tbl, blocksView(minBody.value)].filter(Boolean));
    }
  }
  const peopleBox = q('#min-people');
  function personRow(x) {
    const name = h('input', { type: 'text', class: 'pname', maxlength: '120', placeholder: 'Name', 'aria-label': 'Name', autocomplete: 'off', list: 'name-list' });
    const org = h('input', { type: 'text', class: 'porg', maxlength: '160', placeholder: 'Firma / Gemeinde / Behörde', 'aria-label': 'Firma, Gemeinde oder Behörde', autocomplete: 'off', list: 'org-list' });
    name.value = x ? x.name : '';
    org.value = x ? x.org : '';
    const fillOrg = () => { // bekannte Person: Firma übernehmen
      if (org.value.trim()) return;
      const known = state.minutes.flatMap((mm) => mm.participants).find((q) => q.name.toLowerCase() === name.value.trim().toLowerCase() && q.org);
      if (known) org.value = known.org;
    };
    name.addEventListener('change', fillOrg);
    name.addEventListener('input', () => { if (state.minutes.some((mm) => mm.participants.some((q) => q.name === name.value))) fillOrg(); });
    const grip = h('span', { class: 'pgrip', draggable: 'true', title: 'Zum Umsortieren ziehen', 'aria-label': 'Teilnehmer verschieben' }, '⠿');
    const row = h('div', { class: 'prow' }, grip, name, org, h('button', { type: 'button', class: 'x', title: 'Teilnehmer entfernen', 'aria-label': 'Teilnehmer entfernen', onclick: () => { row.remove(); minDirty = true; } }, '×'));
    const next = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const rows = [...peopleBox.children];
      const i = rows.indexOf(row);
      if (e.target === name) { org.focus(); return; }
      if (i === rows.length - 1) addPerson(true); else rows[i + 1].querySelector('.pname').focus();
    };
    name.addEventListener('keydown', next);
    org.addEventListener('keydown', next);
    grip.addEventListener('dragstart', (e) => {
      pDrag = row;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'teilnehmer');
      try { e.dataTransfer.setDragImage(row, 10, 14); } catch (err) { /* optional */ }
      row.classList.add('dragging');
    });
    grip.addEventListener('dragend', () => { pDrag = null; row.classList.remove('dragging'); clearPMarks(); });
    return row;
  }
  // Teilnehmer per Ziehen am Griff umsortieren (die Reihenfolge gilt auch im „Lesen“-Text und im Word-Export)
  let pDrag = null;
  const clearPMarks = () => peopleBox.querySelectorAll('.ins-before, .ins-after').forEach((x) => x.classList.remove('ins-before', 'ins-after'));
  function pDropTarget(y) {
    const rows = [...peopleBox.children].filter((r) => r !== pDrag);
    for (const r of rows) { const b = r.getBoundingClientRect(); if (y < b.top + b.height / 2) return { row: r, before: true }; }
    return rows.length ? { row: rows[rows.length - 1], before: false } : null;
  }
  peopleBox.addEventListener('dragover', (e) => {
    if (!pDrag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearPMarks();
    const t = pDropTarget(e.clientY);
    if (t) t.row.classList.add(t.before ? 'ins-before' : 'ins-after');
  });
  peopleBox.addEventListener('drop', (e) => {
    if (!pDrag) return;
    e.preventDefault();
    const t = pDropTarget(e.clientY);
    clearPMarks();
    if (t) { if (t.before) t.row.before(pDrag); else t.row.after(pDrag); minDirty = true; if (!q('#min-preview').hidden) minSetPreview(true); }
    pDrag = null;
  });
  function addPerson(focus) {
    const r = personRow(null);
    peopleBox.append(r);
    if (focus) r.querySelector('.pname').focus();
  }
  function fillPeople(list) {
    // Vorschläge nach Häufigkeit (jüngere Mitschriften zuerst), Namen mit Firma als Zusatz
    const freq = (arr) => { const m = new Map(); arr.forEach((v, i) => { if (v) m.set(v, (m.get(v) || 0) + 1 + 1 / (i + 2)); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]); };
    const recent = state.minutes.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const people = recent.flatMap((mm) => mm.participants);
    const orgOf = new Map();
    for (const p of people) if (p.org && !orgOf.has(p.name)) orgOf.set(p.name, p.org);
    $('#org-list').replaceChildren(...freq(people.map((p) => p.org)).map((o) => h('option', { value: o })));
    $('#name-list').replaceChildren(...freq(people.map((p) => p.name)).map((n) => h('option', { value: n, label: orgOf.get(n) || '' })));
    peopleBox.replaceChildren(...(list.length ? list : [null]).map(personRow));
  }
  const readPeople = () => L.cleanPeople([...peopleBox.children].map((r) => ({ name: r.querySelector('.pname').value, org: r.querySelector('.porg').value })));
  q('#min-people-add').addEventListener('click', () => addPerson(true));
  q('#min-project').addEventListener('change', (e) => { if (!minCtx) return; minCtx.projectId = e.target.value; minDirty = true; draftSoon(); if (!q('#min-tpl-wrap').hidden) fillTemplates(true); });
  // Vorlagen: „wie letzte Besprechung“ – Titel, Teilnehmer, Gliederung (Überschriften) und offene Fragen übernehmen
  function fillTemplates(show) {
    const wrap = q('#min-tpl-wrap');
    const sel = q('#min-template');
    const seen = new Set();
    const prev = state.minutes.filter((m) => m.projectId === minCtx.projectId && m.id !== minCtx.id).sort((a, b) => (a.date + (a.start || '') < b.date + (b.start || '') ? 1 : -1))
      .filter((m) => { const k = (m.title || '').trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
    wrap.hidden = !show || !prev.length;
    sel.replaceChildren(h('option', { value: '' }, 'Leer'), ...prev.map((m) => h('option', { value: m.id }, 'Wie „' + (m.title || 'ohne Titel') + '“ vom ' + fmtShort.format(L.parseISO(m.date)))));
    sel.value = '';
  }
  q('#min-template').addEventListener('change', (e) => {
    const src = state.minutes.find((m) => m.id === e.target.value);
    if (!src) return;
    if ((minBody.value.trim() || minQuestions.length) && !window.confirm('Text und Fragen durch die Vorlage ersetzen?')) { e.target.value = ''; return; }
    q('#min-title').value = src.title || '';
    fillPeople(src.participants || []);
    const heads = String(src.body || '').split('\n').filter((l) => /^#{1,3}\s/.test(l));
    minBody.value = heads.length ? heads.join('\n\n') + '\n' : '';
    minQuestions = (src.questions || []).filter((x) => !x.done).map((x) => ({ id: L.uid(), text: x.text, done: false }));
    drawQuestions();
    minDirty = true; draftSoon();
    toast('Vorlage übernommen: Titel, Teilnehmer, ' + heads.length + ' Überschrift' + (heads.length === 1 ? '' : 'en') + ', ' + minQuestions.length + ' offene Frage' + (minQuestions.length === 1 ? '' : 'n') + '.');
  });

  function openMinuteIn(id, side, draft) {
    const m = id ? state.minutes.find((x) => x.id === id) : null;
    if (id && !m) return;
    minCtx = { id: id || (draft && typeof draft.id === 'string' && draft.id) || L.uid(), fresh: !m, projectId: m ? m.projectId : (draft && projectById(draft.projectId) ? draft.projectId : curProject().id) };
    journalAt = 0;
    q('#min-heading').textContent = m ? 'Mitschrift' : 'Neue Mitschrift';
    // Projekt wählbar: aktive Projekte (plus das bisherige, falls archiviert)
    const projs = state.projects.filter((p) => !p.trashed && (!p.archived || p.id === minCtx.projectId)).sort((a, b) => a.order - b.order);
    q('#min-project').replaceChildren(...projs.map((p) => h('option', { value: p.id }, p.name + (p.archived ? ' (archiviert)' : ''))));
    q('#min-project').value = minCtx.projectId;
    const now = new Date();
    q('#min-title').value = m ? m.title : '';
    q('#min-date').value = m ? m.date : today;
    q('#min-start').value = m ? m.start : String(now.getHours()).padStart(2, '0') + ':' + String(Math.floor(now.getMinutes() / 5) * 5).padStart(2, '0');
    q('#min-end').value = m ? m.end : '';
    fillPeople(m ? m.participants : []);
    minBody.value = m ? m.body : '';
    minQuestions = m && m.questions ? m.questions.map((x) => Object.assign({}, x)) : [];
    drawQuestions();
    q('#min-delete').hidden = !m;
    fillTemplates(!m && !draft);
    minDirty = false;
    minSetPreview(!!m && !!m.body && !minWriteMode(m));
    if (draft) {
      q('#min-title').value = draft.title || '';
      q('#min-date').value = draft.date || today;
      q('#min-start').value = draft.start || '';
      q('#min-end').value = draft.end || '';
      fillPeople(draft.participants || []);
      minBody.value = draft.body || '';
      minQuestions = Array.isArray(draft.questions) ? draft.questions.filter((x) => x && typeof x.text === 'string').map((x) => Object.assign({ id: x.id || L.uid(), text: x.text, done: !!x.done }, x.taskId ? { taskId: x.taskId } : {})) : [];
      drawQuestions();
      minDirty = true;
      minSetPreview(false);
    }
    openDrawer(minDlg, side);
    journalInfo();
    if (!m && !draft) q('#min-title').focus();
  }
  minDlg.addEventListener('input', () => { minDirty = true; draftSoon(); });
  q('#min-mode-edit').addEventListener('click', () => { minModeChoice(false); minSetPreview(false); minBody.focus(); });
  q('#min-mode-view').addEventListener('click', () => { minModeChoice(true); minSetPreview(true); });
  q('#min-preview').addEventListener('dblclick', () => { minSetPreview(false); minBody.focus(); });
  /** Verwerfen: Das Journal auf den gespeicherten Stand zurücksetzen, damit verworfener Text nicht beim nächsten Start zurückkommt. */
  function journalDiscard() {
    if (!minCtx || !window.TagwerkJournal) return;
    const m = state.minutes.find((x) => x.id === minCtx.id);
    if (m) window.TagwerkJournal.write(Object.assign({}, m, { questions: m.questions || [] }), Date.now(), 'verworfen').catch(() => {});
    else window.TagwerkJournal.markDeleted(minCtx.id, Date.now()).catch(() => {});
  }
  const minClose = () => { minDlg.close(); minCtx = null; minDirty = false; draftClear(); };
  minDlg.addEventListener('cancel', (e) => {
    if (minDirty && !window.confirm('Änderungen an der Mitschrift verwerfen?')) { e.preventDefault(); return; }
    if (minDirty) journalDiscard();
  });
  minDlg.addEventListener('close', () => { if (!minDlg.open) { minCtx = null; minDirty = false; draftClear(); } });
  q('#min-cancel').addEventListener('click', () => {
    if (minDirty && !window.confirm('Änderungen an der Mitschrift verwerfen?')) return;
    if (minDirty) journalDiscard();
    minClose();
  });
  q('#min-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!minCtx) return;
    const date = q('#min-date').value;
    const start = q('#min-start').value;
    const end = q('#min-end').value;
    if (!date) { toast('Bitte ein Datum wählen.'); return; }
    if (start && end && end < start) { toast('Das Ende liegt vor dem Start.'); return; }
    const data = { title: q('#min-title').value.trim(), date, start, end, participants: readPeople(), body: minBody.value.replace(/\s+$/, '') };
    const qs = minQuestions.filter((x) => x.text.trim()).map((x) => Object.assign({ id: x.id, text: x.text.trim().slice(0, 500), done: !!x.done }, x.taskId ? { taskId: x.taskId } : {}));
    if (qs.length) data.questions = qs;
    const m = state.minutes.find((x) => x.id === minCtx.id);
    const movedTo = m && m.projectId !== minCtx.projectId && projectById(minCtx.projectId) ? projectById(minCtx.projectId) : null;
    if (m) { Object.assign(m, data, { projectId: minCtx.projectId }); if (!qs.length) delete m.questions; }
    if (movedTo) setTimeout(() => toast('Mitschrift nach „' + movedTo.name + '“ verschoben.'), 0);
    else state.minutes.push(Object.assign({ id: minCtx.id, projectId: minCtx.projectId, created: today }, data));
    if (window.TagwerkJournal) window.TagwerkJournal.write(Object.assign({ id: minCtx.id, projectId: minCtx.projectId }, data, { questions: qs }), Date.now(), 'gespeichert').catch(() => {});
    saveSoon();
    minDirty = false;
    minClose();
    render();
    backup('Mitschrift gespeichert', true);
  });
  q('#min-delete').addEventListener('click', () => {
    const id = minCtx && minCtx.id;
    minDirty = false;
    if (id && window.TagwerkJournal) window.TagwerkJournal.markDeleted(id, Date.now()).catch(() => {});
    minClose();
    if (id) withUndo('Mitschrift gelöscht – im Papierkorb.', () => { L.toBin(state, 'minute', state.minutes.filter((x) => x.id === id), Date.now()); state.minutes = state.minutes.filter((x) => x.id !== id); });
  });
  q('#min-copy').addEventListener('click', async () => {
    const lines = ['# ' + (q('#min-title').value.trim() || 'Besprechung')];
    const d = q('#min-date').value;
    const t = timeSpan({ start: q('#min-start').value, end: q('#min-end').value });
    lines.push('Datum: ' + (d ? fmtMin.format(L.parseISO(d)) : '') + (t ? ', ' + t : ''));
    const people = readPeople();
    if (people.length) lines.push('Teilnehmer:', ...people.map((x) => '- ' + personText(x)));
    const text = lines.join('\n') + '\n\n' + L.stripTaskMarks(minBody.value) + (minQuestions.length ? '\n\n' + questionsText().join('\n') : '');
    try { await navigator.clipboard.writeText(text); toast('Mitschrift kopiert.'); } catch (err) { toast('Kopieren war nicht möglich.'); }
  });

  /** Eine Mitschrift in das Format des Word-Exports bringen. */
  function minuteDoc(m) {
    return {
      title: (m.title || '').trim() || 'Besprechung',
      project: (projectById(m.projectId) || curProject()).name,
      dateText: m.date ? new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(L.parseISO(m.date)) : '',
      timeText: timeSpan(m) ? timeSpan(m) + ' Uhr' : '',
      participants: m.participants || [],
      body: L.stripTaskMarks(m.body || '') + (m.questions && m.questions.length ? '\n\n## Fragen\n' + m.questions.map((x) => (x.done ? '☑ ' : '☐ ') + x.text).join('\n') : ''),
    };
  }
  function downloadDocx(bytes, name) {
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const safeName = (t) => t.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  /** Alle Mitschriften eines Projekts chronologisch in einer Word-Datei. */
  window.exportAllMinutes = function exportAllMinutes(p) {
    if (!window.Docx) { toast('Der Word-Export ist hier nicht verfügbar.'); return; }
    const list = L.minutesOf(state, p.id).slice().sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
    if (!list.length) { toast('Keine Mitschriften in diesem Projekt.'); return; }
    const fmtD = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const first = fmtD.format(L.parseISO(list[0].date)), last = fmtD.format(L.parseISO(list[list.length - 1].date));
    const bytes = window.Docx.buildMany({
      title: 'Besprechungsprotokolle',
      project: p.name,
      intro: list.length + ' Mitschrift' + (list.length === 1 ? '' : 'en') + (list.length > 1 ? ' vom ' + first + ' bis ' + last : ' vom ' + first) + ', Stand ' + fmtD.format(new Date()) + '.',
      items: list.map(minuteDoc),
    });
    downloadDocx(bytes, 'Besprechungsprotokolle ' + (safeName(p.name) || 'Projekt') + ' ' + today + '.docx');
    toast('Word-Datei mit ' + list.length + ' Mitschrift' + (list.length === 1 ? '' : 'en') + ' erstellt.');
  };
  q('#min-word').addEventListener('click', () => {
    if (!window.Docx) { toast('Der Word-Export ist hier nicht verfügbar.'); return; }
    const date = q('#min-date').value;
    const title = q('#min-title').value.trim() || 'Besprechung';
    const bytes = window.Docx.build({
      title,
      project: (projectById(minCtx ? minCtx.projectId : curProject().id) || curProject()).name,
      dateText: date ? new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(L.parseISO(date)) : '',
      timeText: timeSpan({ start: q('#min-start').value, end: q('#min-end').value }) ? timeSpan({ start: q('#min-start').value, end: q('#min-end').value }) + ' Uhr' : '',
      participants: readPeople(),
      body: L.stripTaskMarks(minBody.value) + (minQuestions.length ? '\n\n## Fragen\n' + minQuestions.map((x) => (x.done ? '☑ ' : '☐ ') + x.text).join('\n') : ''),
    });
    const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Mitschrift';
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'Mitschrift ' + (date || today) + ' ' + safe + '.docx' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Word-Datei erstellt.');
  });

  // Formatierung im Textfeld (Markdown-Auszeichnung)
  function taEdit(fn) {
    const r = fn(minBody.value, minBody.selectionStart, minBody.selectionEnd);
    minBody.value = r.value;
    minBody.setSelectionRange(r.start, r.end);
    minBody.focus();
    minDirty = true;
  }
  const LINE_TEST = { h1: /^# /, h2: /^## /, ul: /^[-*•] (?!\[[ xX]\])/, ol: /^\d+[.)] /, task: /^[-*•] \[[ xX]\] / };
  const LINE_STRIP = /^(#{1,3} |[-*•] \[[ xX]\] |[-*•] |\d+[.)] )/;
  function prefixLines(kind) {
    taEdit((v, s, e) => {
      const a = v.lastIndexOf('\n', s - 1) + 1;
      const end = e > s && v[e - 1] === '\n' ? e - 1 : e;
      let b = v.indexOf('\n', end);
      if (b < 0) b = v.length;
      const lines = v.slice(a, b).split('\n');
      const filled = lines.filter((l) => l.trim());
      const allHave = filled.length > 0 && filled.every((l) => LINE_TEST[kind].test(l));
      let n = 0;
      const mark = (k, i) => (k === 'h1' ? '# ' : k === 'h2' ? '## ' : k === 'ul' ? '- ' : k === 'task' ? '- [ ] ' : i + '. ');
      const out = !filled.length ? [mark(kind, 1)] : lines.map((l) => {
        if (!l.trim()) return l;
        const bare = l.replace(LINE_STRIP, '');
        if (allHave) return bare;
        n += 1;
        return mark(kind, n) + bare;
      });
      const text = out.join('\n');
      const caret = filled.length ? null : a + text.length; // leere Zeile: Cursor hinter die Markierung, nichts markieren
      return { value: v.slice(0, a) + text + v.slice(b), start: caret === null ? a : caret, end: caret === null ? a + text.length : caret };
    });
  }
  function wrapSel(mark) {
    taEdit((v, s, e) => {
      const m = mark.length;
      const sel = v.slice(s, e);
      if (sel.length >= 2 * m && sel.startsWith(mark) && sel.endsWith(mark) && !(m === 1 && sel.startsWith('**'))) {
        return { value: v.slice(0, s) + sel.slice(m, -m) + v.slice(e), start: s, end: e - 2 * m };
      }
      if (s >= m && v.slice(s - m, s) === mark && v.slice(e, e + m) === mark && !(m === 1 && (v[s - 2] === '*' || v[e + 1] === '*'))) {
        return { value: v.slice(0, s - m) + sel + v.slice(e + m), start: s - m, end: e - m };
      }
      return { value: v.slice(0, s) + mark + sel + mark + v.slice(e), start: s + m, end: e + m };
    });
  }
  function insertLink() {
    taEdit((v, s, e) => {
      const sel = v.slice(s, e);
      if (/^https?:\/\/\S+$/.test(sel)) { const t = '[Link](' + sel + ')'; return { value: v.slice(0, s) + t + v.slice(e), start: s + 1, end: s + 5 }; }
      const label = sel || 'Text';
      const t = '[' + label + '](https://)';
      const urlStart = s + label.length + 3;
      return { value: v.slice(0, s) + t + v.slice(e), start: urlStart, end: urlStart + 8 };
    });
  }
  /** Markierten Text (oder die Zeile des Cursors) als Aufgabe(n) anlegen; der Text bleibt, am Zeilenende steht eine Marke zur Verknüpfung. */
  function convertToTasks() {
    if (!minCtx || !projectById(minCtx.projectId)) return;
    const made = [];
    let skipped = 0;
    taEdit((v, s, e) => {
      const a = s > 0 ? v.lastIndexOf('\n', s - 1) + 1 : 0;
      const eEff = e > s && v[e - 1] === '\n' ? e - 1 : e;
      let b = v.indexOf('\n', eEff);
      if (b < 0) b = v.length;
      const lines = v.slice(a, b).split('\n');
      const partial = lines.length === 1 && e > s ? v.slice(s, e) : null; // markierter Teil einer Zeile = Aufgabentext
      const clean = (t) => L.stripTaskMarks(t).replace(/^\s*(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,3}\s+)?/, '').trim();
      const out = lines.map((line) => {
        const text = clean(partial !== null ? partial : line);
        if (!text || /^(-{3,}|\*{3,})$/.test(text)) return line;
        if (L.splitTaskMarks(line).some((p) => p.mark)) { skipped += 1; return line; }
        const todo = taskFromText(text, minCtx.projectId);
        made.push(todo);
        return line.replace(/\s+$/, '') + ' ⟦T:' + L.taskKey(todo.id) + '⟧';
      });
      const joined = out.join('\n');
      return { value: v.slice(0, a) + joined + v.slice(b), start: a, end: a + joined.length };
    });
    if (!made.length) { toast(skipped ? 'Diese Zeile ist schon eine Aufgabe.' : 'Zeile markieren oder Cursor in eine Zeile mit Text setzen.'); return; }
    toast(made.length === 1 ? 'Aufgabe angelegt (Liste „Aufgaben“).' : made.length + ' Aufgaben angelegt (Liste „Aufgaben“).');
    render();
    if (made.length === 1) setTimeout(() => askDate(made[0].id, false), 0);
  }
  q('#min-tools').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-fmt]');
    if (!b) return;
    const f = b.dataset.fmt;
    if (f === 'b') wrapSel('**');
    else if (f === 'i') wrapSel('*');
    else if (f === 'link') insertLink();
    else if (f === 'totask') convertToTasks();
    else if (f === 'hr') taEdit((v, s, e2) => { const t = (s > 0 && v[s - 1] !== '\n' ? '\n' : '') + '---\n'; return { value: v.slice(0, e2) + t + v.slice(e2), start: e2 + t.length, end: e2 + t.length }; });
    else prefixLines(f);
  });
  minBody.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      if (e.key === 'b' || e.key === 'B') { e.preventDefault(); wrapSel('**'); return; }
      if (e.key === 'i' || e.key === 'I') { e.preventDefault(); wrapSel('*'); return; }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); convertToTasks(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && minBody.selectionStart === minBody.selectionEnd) {
      const v = minBody.value;
      const s = minBody.selectionStart;
      const a = v.lastIndexOf('\n', s - 1) + 1;
      const m = /^(\s*)([-*•]\s+(?:\[[ xX]\]\s+)?|(\d+)([.)])\s+)(.*)$/.exec(v.slice(a, s));
      if (!m) return;
      e.preventDefault();
      if (!m[5].trim()) { taEdit((val) => ({ value: val.slice(0, a) + val.slice(s), start: a, end: a })); return; }
      const next = '\n' + m[1] + (m[3] ? (Number(m[3]) + 1) + m[4] + ' ' : m[2].replace(/\[[xX]\]/, '[ ]'));
      taEdit((val) => ({ value: val.slice(0, s) + next + val.slice(s), start: s + next.length, end: s + next.length }));
    }
  });
  minDlg._isDirty = () => minDirty;
  return { open: openMinuteIn, dlg: minDlg };
  }
  const minA = setupMinute($('#min-dialog'));
  const minDlg2 = $('#min-dialog').cloneNode(true);
  minDlg2.id = 'min-dialog-2';
  document.body.append(minDlg2);
  const minB = setupMinute(minDlg2);
  wireDrawer(minDlg2);
  function openMinute(id, draft) {
    const m = id ? state.minutes.find((x) => x.id === id) : null;
    if (id && !m) return;
    const inst = minA.dlg.open ? minB : minA;
    const side = placeDrawer(inst.dlg);
    inst.open(id, side, draft);
  }
  /** Beim Start: einen nicht gespeicherten Mitschrift-Entwurf wieder öffnen. */
  function restoreMinuteDraft() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('tagwerk-entwurf-mitschrift')); } catch (e) { d = null; }
    if (!d || typeof d !== 'object' || Date.now() - (d.at || 0) > 14 * 86400000) return false;
    const cur = d.id ? state.minutes.find((x) => x.id === d.id) : null;
    if (d.id && !cur) { d.id = null; } // Mitschrift inzwischen weg: als neue anlegen
    if (cur && String(cur.body || '').replace(/\s+$/, '') === String(d.body || '').replace(/\s+$/, '') && String(cur.title || '').trim() === String(d.title || '').trim()) { try { localStorage.removeItem('tagwerk-entwurf-mitschrift'); } catch (e) { /* egal */ } return false; }
    openMinute(d.id, d);
    toast('Nicht gespeicherte Mitschrift wiederhergestellt – bitte prüfen und speichern.');
    return true;
  }

  // ---------- Kontextmenü ----------
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function showMenu(anchor, entries) {
    closeMenu();
    menuEl = h('div', { class: 'menu', role: 'menu' }, entries.map((e) =>
      h('button', { type: 'button', role: 'menuitem', class: 'menu-item' + (e.danger ? ' danger' : ''), onclick: () => { closeMenu(); e.run(); } }, e.label)));
    document.body.append(menuEl);
    const r = anchor.getBoundingClientRect();
    const mw = menuEl.offsetWidth;
    menuEl.style.left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)) + 'px';
    if (r.top > window.innerHeight / 2) menuEl.style.bottom = window.innerHeight - r.top + 4 + 'px';
    else menuEl.style.top = r.bottom + 4 + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(ev) {
      if (menuEl && !menuEl.contains(ev.target)) closeMenu();
      document.removeEventListener('mousedown', off);
    }), 0);
  }

  // ---------- Dialog: Aufgabe / Wiederholung ----------
  let editCtx = null;
  const editDlg = $('#edit-dialog');
  const syncInterval = () => { $('#edit-interval-wrap').hidden = ['', 'weekdays'].includes($('#edit-freq').value); };
  $('#edit-freq').addEventListener('change', syncInterval);

  /** Das Objekt, dessen Notizen/Unteraufgaben der Dialog gerade zeigt (Aufgabe oder Serie). */
  const editTarget = () => (!editCtx ? null : editCtx.kind === 'rule' ? state.recurs.find((x) => x.id === editCtx.id) : state.todos.find((x) => x.id === editCtx.id));
  const subNew = $('#edit-sub-new');
  let subDrag = null;
  const clearSubMarks = () => document.querySelectorAll('#edit-subs .ins-before, #edit-subs .ins-after').forEach((x) => x.classList.remove('ins-before', 'ins-after'));
  function subDropIndex(y) {
    const lis = [...$('#edit-subs').children].filter((x) => x.dataset.id !== subDrag);
    let idx = lis.length;
    for (let i = 0; i < lis.length; i++) {
      const r = lis[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) { idx = i; break; }
    }
    return { lis, idx };
  }
  $('#edit-subs').addEventListener('dragover', (e) => {
    if (!subDrag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearSubMarks();
    const { lis, idx } = subDropIndex(e.clientY);
    if (idx < lis.length) lis[idx].classList.add('ins-before');
    else if (lis.length) lis[lis.length - 1].classList.add('ins-after');
  });
  $('#edit-subs').addEventListener('drop', (e) => {
    if (!subDrag) return;
    e.preventDefault();
    const o = editTarget();
    const { idx } = subDropIndex(e.clientY);
    if (o && L.reorderSubtasks(o, subDrag, idx)) saveSoon();
    subDrag = null;
    clearSubMarks();
    drawSubs();
  });
  function addSub() {
    const o = editTarget();
    const v = subNew.value.trim();
    subNew.value = '';
    if (!o || !v) return false;
    (o.subtasks = o.subtasks || []).push({ id: L.uid(), text: v.slice(0, 500), done: false });
    saveSoon();
    return true;
  }
  function drawSubs(focusNew) {
    const o = editTarget();
    const subs = (o && o.subtasks) || [];
    $('#subs-count').textContent = subs.length ? subs.filter((x) => x.done).length + '/' + subs.length : '';
    $('#edit-subs').replaceChildren(...subs.map((sub) => {
      const inp = h('input', { type: 'text', class: 'sub-input' + (sub.done ? ' done' : ''), maxlength: '500', 'aria-label': 'Unteraufgabe' });
      inp.value = sub.text;
      inp.addEventListener('input', () => { sub.text = inp.value; saveSoon(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); subNew.focus(); } });
      inp.addEventListener('blur', () => {
        if (inp.value.trim()) return;
        o.subtasks = o.subtasks.filter((x) => x !== sub);
        if (!o.subtasks.length) delete o.subtasks;
        saveSoon();
        drawSubs();
      });
      const grip = h('span', { class: 'grip', title: 'Ziehen zum Umsortieren', 'aria-hidden': 'true' }, '⠿');
      const li = h('li', { 'data-id': sub.id },
        grip,
        h('button', { type: 'button', class: 'check small' + (sub.done ? ' on' : ''), role: 'checkbox', 'aria-checked': String(sub.done), 'aria-label': 'Unteraufgabe erledigt',
          onclick: () => { sub.done = !sub.done; saveSoon(); drawSubs(); } }, icon('check')),
        inp,
        h('button', { type: 'button', class: 'del', title: 'Unteraufgabe entfernen', 'aria-label': 'Unteraufgabe entfernen',
          onclick: () => { o.subtasks = o.subtasks.filter((x) => x !== sub); if (!o.subtasks.length) delete o.subtasks; saveSoon(); drawSubs(); } }, '×'));
      grip.addEventListener('mousedown', () => { li.draggable = true; });
      li.addEventListener('dragstart', (e) => {
        subDrag = sub.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', sub.id);
        li.classList.add('dragging');
      });
      li.addEventListener('dragend', () => { subDrag = null; li.draggable = false; li.classList.remove('dragging'); clearSubMarks(); });
      return li;
    }));
    if (focusNew) subNew.focus();
  }
  subNew.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (addSub()) drawSubs(true); }
  });
  subNew.addEventListener('blur', () => { if (subNew.value.trim() && addSub()) drawSubs(); });
  $('#edit-prio').addEventListener('change', (e) => {
    const o = editTarget();
    if (!o) return;
    if (e.target.checked) o.prio = true; else delete o.prio;
    saveSoon();
  });
  $('#edit-notes').addEventListener('input', (e) => {
    fitNotes();
    const o = editTarget();
    if (!o) return;
    if (e.target.value) o.notes = e.target.value; else delete o.notes;
    saveSoon();
  });
  editDlg.addEventListener('close', () => {
    if (editDlg.open) return;
    if (editCtx && editCtx.fresh) { // neue, leer gebliebene Aufgabe verwerfen
      const t = state.todos.find((x) => x.id === editCtx.id);
      if (t && !String(t.text).trim()) state.todos = state.todos.filter((x) => x !== t);
    }
    editCtx = null; render();
  });

  function fillEdit(text, date, listId, rule, ruleOnly, side, projectId) {
    $('#edit-text').placeholder = ruleOnly ? 'Wiederkehrende Aufgabe …' : 'Aufgabe …';
    const o = editTarget();
    $('#edit-notes').value = (o && o.notes) || '';
    $('#edit-prio').checked = !!(o && o.prio);
    subNew.value = '';
    drawSubs();
    $('#edit-text').value = text;
    $('#edit-date').value = date || '';
    $('#edit-date-wrap').hidden = ruleOnly;
    $('#edit-datequick').hidden = ruleOnly;
    $('#edit-list-wrap').hidden = ruleOnly;
    const sel = $('#edit-project');
    sel.replaceChildren(h('option', { value: '' }, '– kein Projekt –'),
      ...state.projects.filter((p) => (!p.archived && !p.trashed) || p.id === projectId).map((p) => h('option', { value: p.id }, p.name)));
    sel.value = projectId || '';
    $('#edit-frist').checked = !!(listId && listById(listId) && listById(listId).deadline);
    $('#edit-follow').checked = !!(listId && listById(listId) && listById(listId).followup);
    $('#edit-checks').hidden = ruleOnly;
    $('#edit-where').hidden = ruleOnly;
    $('#edit-kind').value = $('#edit-frist').checked ? 'frist' : $('#edit-follow').checked ? 'follow' : $('#edit-prio').checked ? 'prio' : '';
    $('#edit-prep').value = String((o && o.prep) || 0);
    editWhere();
    $('#edit-freq').value = rule ? rule.freq : '';
    $('#edit-interval').value = rule ? rule.interval : 1;
    syncInterval();
    openDrawer(editDlg, side);
    $('#edit-text').select();
    requestAnimationFrame(fitNotes);
  }
  /** Notizfeld wächst mit dem Text, aber nur so weit, dass Löschen/Abbrechen/Speichern noch ins Fenster passen. */
  function fitNotes() {
    const ta = $('#edit-notes');
    if (!editDlg.open || !ta.offsetParent) return;
    const MIN = 96;
    const keep = editDlg.scrollTop;
    ta.style.height = MIN + 'px';
    const form = ta.closest('form') || editDlg;
    const cs = getComputedStyle(editDlg);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const rest = form.offsetHeight - MIN;                   // Höhe aller übrigen Inhalte
    const avail = editDlg.clientHeight - pad - rest - 8;    // Platz, der für die Notizen bleibt
    ta.style.height = 'auto';
    const natural = ta.scrollHeight + 2;
    ta.style.height = Math.max(MIN, Math.min(natural, avail)) + 'px';
    editDlg.scrollTop = keep;
  }
  window.addEventListener('resize', () => fitNotes());
  /** Wohin die Aufgabe nach dem Speichern kommt (Hinweis unter den Feldern). */
  // Ein Feld „Art“ steuert die (versteckten) Kästchen Priorität / Frist / Nachfassen
  $('#edit-kind').addEventListener('change', (e) => {
    const k = e.target.value;
    $('#edit-frist').checked = k === 'frist';
    $('#edit-follow').checked = k === 'follow';
    const prio = $('#edit-prio');
    if (prio.checked !== (k === 'prio')) { prio.checked = k === 'prio'; prio.dispatchEvent(new Event('change')); }
    if (k === 'frist' && !$('#edit-date').value) $('#edit-date').value = L.addDays(today, 7);
    editWhere();
  });
  function editWhere() {
    const proj = $('#edit-project').value;
    const frist = $('#edit-frist');
    const follow = $('#edit-follow');
    frist.disabled = !proj; follow.disabled = !proj;
    if (!proj) { frist.checked = false; follow.checked = false; }
    const kindSel = $('#edit-kind');
    [...kindSel.options].forEach((o) => { if (o.value === 'frist' || o.value === 'follow') o.disabled = !proj; });
    if (!proj && (kindSel.value === 'frist' || kindSel.value === 'follow')) kindSel.value = '';
    $('#edit-prep-wrap').hidden = !frist.checked;
    const date = $('#edit-date').value;
    $('#edit-where').textContent = !proj ? 'Ohne Projekt: erscheint im Kalender' + (date ? '' : ' (heute)') + '.'
      : frist.checked ? 'Landet in „Fristen“ des Projekts (rot im Kalender).'
      : follow.checked ? 'Landet in „Nachfassen“ des Projekts' + (date ? ' und am Tag im Kalender (unter den geplanten Aufgaben).' : ' (Datum ist optional).')
      : date ? '' : 'Ohne Datum: landet in „Aufgaben“ des Projekts.';
  }
  ['#edit-project', '#edit-frist', '#edit-follow', '#edit-date'].forEach((sel) => $(sel).addEventListener('input', editWhere));
  ['#edit-project', '#edit-frist', '#edit-follow', '#edit-date'].forEach((sel) => $(sel).addEventListener('change', editWhere));
  $('#edit-frist').addEventListener('change', () => { if ($('#edit-frist').checked) { $('#edit-follow').checked = false; editWhere(); } });
  $('#edit-follow').addEventListener('change', () => { if ($('#edit-follow').checked) { $('#edit-frist').checked = false; editWhere(); } });
  $('#edit-datequick').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-d]');
    if (!b) return;
    const v = b.dataset.d;
    $('#edit-date').value = v === 'heute' ? today : v === 'morgen' ? L.addDays(today, 1) : '';
    $('#edit-date').dispatchEvent(new Event('input', { bubbles: true }));
  });
  function openEdit(id) {
    const t = state.todos.find((x) => x.id === id);
    if (!t) return;
    // zweiter Klick auf dieselbe Aufgabe: Seitenleiste wieder schließen (und speichern)
    if (editDlg.open && !editDlg.classList.contains('slide-out') && editCtx && editCtx.kind === 'todo' && editCtx.id === id) { saveDrawer(editDlg); return; }
    const side = placeDrawer(editDlg);
    editCtx = { kind: 'todo', id };
    fillEdit(t.text, t.date, t.listId, t.recurId ? state.recurs.find((r) => r.id === t.recurId) : null, false, side, t.projectId);
  }

  /** Großer +-Button: neue Aufgabe mit allen Feldern (Titel, Projekt, Datum, Frist, Unteraufgaben …). */
  function openNew() {
    const p = curProject();
    const list = p ? L.listsOf(state, p.id).find((l) => !l.deadline && !l.followup) : null;
    const t = { id: L.uid(), text: '', date: list ? null : today, listId: list ? list.id : null, projectId: p ? p.id : null, done: false,
      order: list ? L.nextOrderInList(state, list.id) : L.nextOrder(state, today) };
    state.todos.push(t);
    const side = placeDrawer(editDlg, true);
    editCtx = { kind: 'todo', id: t.id, fresh: true };
    fillEdit('', t.date, t.listId, null, false, side, t.projectId);
    $('#edit-text').focus();
  }
  $('#fab').addEventListener('click', openNew);
  function openRule(id) {
    const r = state.recurs.find((x) => x.id === id);
    if (!r) return;
    if (editDlg.open && !editDlg.classList.contains('slide-out') && editCtx && editCtx.kind === 'rule' && editCtx.id === id) { saveDrawer(editDlg); return; }
    const side = placeDrawer(editDlg);
    editCtx = { kind: 'rule', id };
    fillEdit(r.text, null, null, r, true, side);
  }
  $('#edit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editCtx) return;
    if (document.activeElement === subNew) addSub();
    const text = $('#edit-text').value.trim();
    if (!text) return;
    const freq = $('#edit-freq').value;
    const interval = Math.max(1, Math.min(99, parseInt($('#edit-interval').value, 10) || 1));
    if (editCtx.kind === 'rule') {
      const r = state.recurs.find((x) => x.id === editCtx.id);
      if (r) {
        if (!freq) removeRule(r.id);
        else { r.text = text; r.freq = freq; r.interval = interval; }
      }
    } else {
      const t = state.todos.find((x) => x.id === editCtx.id);
      if (!t) { editDlg.close(); return; }
      // Ziel: Frist → „Fristen“; Datum → „Geplant“ (kein Listenplatz); ohne Datum → „Aufgaben“ des Projekts
      const projId = $('#edit-project').value || null;
      const frist = $('#edit-frist').checked && !!projId;
      const follow = !frist && $('#edit-follow').checked && !!projId;
      let date = $('#edit-date').value || null;
      let newList = null;
      if (projId) {
        const pl = L.listsOf(state, projId);
        if (frist) {
          const dl = pl.find((l) => l.deadline);
          newList = dl ? dl.id : null;
          if (!date) date = L.addDays(today, 7);
        } else if (follow) {
          const fl = pl.find((l) => l.followup);
          newList = fl ? fl.id : null;
        } else if (!date) {
          const cur = t.listId && listById(t.listId);
          const keep = cur && cur.projectId === projId && !cur.deadline && !cur.followup ? cur : pl.find((l) => !l.deadline && !l.followup);
          newList = keep ? keep.id : null;
        }
      }
      if (!date && !newList) date = today;
      if (date !== t.date || newList !== t.listId) {
        t.order = date ? L.nextOrder(state, date) : L.nextOrderInList(state, newList);
        if (date !== t.date) delete t.origDate;
      }
      t.text = text;
      t.date = date;
      t.listId = newList;
      t.projectId = projId;
      const prep = frist ? parseInt($('#edit-prep').value, 10) || 0 : 0;
      if (prep > 0) t.prep = prep; else delete t.prep;
      // Aufgabe in einer Liste gespeichert, die Listen sind aber eingeklappt: aufklappen, damit sie sichtbar ist
      if (newList && ui.mode === 'closed') { ui.mode = 'open'; ui.projectId = projId; }
      const rule = t.recurId ? state.recurs.find((r) => r.id === t.recurId) : null;
      if (freq) {
        if (rule) { rule.freq = freq; rule.interval = interval; }
        else if (t.date) {
          const r = { id: L.uid(), text, projectId: t.projectId, freq, interval, start: t.date, through: t.date > today ? t.date : today };
          state.recurs.push(r);
          t.recurId = r.id;
        } else toast('Eine Wiederholung braucht ein Datum.');
      } else if (rule) removeRule(rule.id);
    }
    saveSoon();
    editDlg.close();
    render();
  });
  $('#edit-cancel').addEventListener('click', () => { editDlg.close(); render(); });
  $('#edit-delete').addEventListener('click', () => {
    const ctx = editCtx;
    editDlg.close();
    if (!ctx || ctx.fresh) return;
    if (ctx.kind === 'todo') deleteTodo(ctx.id);
    else withUndo('Wiederholung gelöscht.', () => removeRule(ctx.id));
  });

  // ---------- Dialog: Projekt ----------
  let projectEditId = null;
  let pickedColor = PROJECT_COLORS[0];
  const projDlg = $('#project-dialog');
  function swatches(container, colors, picked, onPick) {
    container.replaceChildren(...colors.map((c) => {
      const b = h('button', { type: 'button', class: 'swatch', 'aria-label': 'Farbe ' + c, 'aria-pressed': String(c === picked) });
      b.style.setProperty('--dot', c);
      b.addEventListener('click', () => onPick(c));
      return b;
    }));
  }
  function drawProjectSwatches() { swatches($('#project-colors'), PROJECT_COLORS, pickedColor, (c) => { pickedColor = c; drawProjectSwatches(); }); }
  let ovTouched = false;
  $('#project-overview').addEventListener('change', () => { ovTouched = true; });
  /** Übernimmt den Haken „In der Übersicht anzeigen“ nur dann dauerhaft, wenn er vom Standard abweicht oder geändert wurde. */
  function setOverviewFlag(p) {
    const want = ovTouched ? $('#project-overview').checked : (typeof p.overview === 'boolean' ? p.overview : overviewDefault(p.name));
    if (want === overviewDefault(p.name)) delete p.overview; else p.overview = want;
  }
  function openProjectDialog(id) {
    placeDrawer(projDlg, true);
    projectEditId = id || null;
    const p = id ? projectById(id) : null;
    $('#project-dialog-title').textContent = p ? 'Projekt bearbeiten' : 'Neues Projekt';
    $('#project-name').value = p ? p.name : '';
    $('#project-code').value = p ? p.code : '';
    codeTouched = !!p;
    $('#project-internal').checked = !!(p && p.internal);
    $('#project-overview').checked = p ? inOverview(p) : true;
    ovTouched = false;
    $('#project-name').setCustomValidity('');
    pickedColor = p ? p.color : PROJECT_COLORS[state.projects.length % PROJECT_COLORS.length];
    drawProjectSwatches();
    openDrawer(projDlg, 'right');
    $('#project-name').focus();
  }
  let codeTouched = false;
  $('#project-code').addEventListener('input', () => { codeTouched = true; });
  $('#project-name').addEventListener('input', (e) => { if (!codeTouched) $('#project-code').value = e.target.value.trim() ? L.deriveCode(e.target.value) : ''; });
  const normName = (s) => s.toLowerCase().replace(/\s+/g, '');
  $('#project-name').addEventListener('input', (e) => e.target.setCustomValidity(''));
  $('#project-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const nameEl = $('#project-name');
    const name = nameEl.value.trim();
    if (!name) return;
    const code = L.cleanCode($('#project-code').value).toUpperCase();
    if (!code) { $('#project-code').focus(); return; }
    if (state.projects.some((p) => p.id !== projectEditId && normName(p.name) === normName(name))) {
      nameEl.setCustomValidity('Ein Projekt mit diesem Namen gibt es schon.');
      nameEl.reportValidity();
      return;
    }
    if (projectEditId) {
      const p = projectById(projectEditId);
      p.name = name;
      p.code = code;
      p.color = pickedColor;
      if ($('#project-internal').checked) p.internal = true; else delete p.internal;
      setOverviewFlag(p);
    } else {
      const p = { id: L.uid(), name, code, color: pickedColor, order: state.projects.length + 1 };
      if ($('#project-internal').checked) p.internal = true;
      setOverviewFlag(p);
      state.projects.push(p);
      state.lists.push({ id: L.uid(), projectId: p.id, name: 'Aufgaben', order: 1 });
      L.ensureDeadlineLists(state);
      ui.projectId = p.id;
      ui.page = 0;
    }
    saveSoon();
    projDlg.close();
    render();
  });
  $('#project-cancel').addEventListener('click', () => projDlg.close());

  // ---------- Dialog: Einstellungen ----------
  function drawWorkdays() {
    const wd = new Set(L.cleanWorkdays(state.settings.workdays));
    $('#pref-workdays').replaceChildren(...WD_NAMES.map((n, i) => {
      const cb = h('input', { type: 'checkbox', value: String(i + 1) });
      cb.checked = wd.has(i + 1);
      cb.addEventListener('change', () => {
        const sel = [...$('#pref-workdays').querySelectorAll('input:checked')].map((x) => Number(x.value));
        if (!sel.length) { cb.checked = true; toast('Mindestens ein Arbeitstag muss gewählt sein.'); return; }
        state.settings.workdays = sel;
        applySettings();
        saveSoon();
        const moved = L.rollover(state, today); // offene Aufgaben auf einem jetzt freien Tag rutschen zum nächsten Arbeitstag
        if (moved) toast(moved + ' offene Aufgabe' + (moved === 1 ? '' : 'n') + ' auf den nächsten Arbeitstag (' + L.workdayFrom(today) + ') verschoben.');
        render();
      });
      return h('label', { class: 'wd' + (i >= 5 ? ' we' : '') }, cb, ' ', n);
    }));
  }
  // ---------- Urlaub ----------
  const fmtShortDate = (iso) => new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(L.parseISO(iso));
  function vacDays(v) { let n = 0; for (let d = v.from; d <= v.to; d = L.addDays(d, 1)) if (!L.isWeekend(d)) n++; return n; }
  function drawVacations(focusId) {
    const list = (state.vacations || []).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
    $('#vac-list').replaceChildren(...list.map((v) => {
      const from = h('input', { type: 'date', value: v.from, 'aria-label': 'Von' }); from.value = v.from;
      const to = h('input', { type: 'date', value: v.to, 'aria-label': 'Bis' }); to.value = v.to;
      const note = h('input', { type: 'text', maxlength: '80', placeholder: 'Urlaub', 'aria-label': 'Bezeichnung' }); note.value = v.note || '';
      const upd = () => {
        if (!from.value || !to.value) return;
        withUndo('Urlaub geändert.', () => {
          v.from = from.value <= to.value ? from.value : to.value; v.to = from.value <= to.value ? to.value : from.value; v.note = note.value.trim().slice(0, 80);
          L.rollover(state, today);
        });
        drawVacations();
      };
      from.addEventListener('change', upd); to.addEventListener('change', upd); note.addEventListener('change', upd);
      const row = h('li', { class: 'vrow' + (v.to < today ? ' past' : '') + (v.id === focusId ? ' focus' : '') },
        h('div', { class: 'vdates' }, from, h('span', {}, '–'), to),
        note,
        h('span', { class: 'vmeta' }, vacDays(v) + ' Arbeitstag' + (vacDays(v) === 1 ? '' : 'e')),
        h('button', { type: 'button', class: 'del', title: 'Urlaub entfernen', 'aria-label': 'Urlaub entfernen', onclick: () => { withUndo('Urlaub entfernt.', () => { state.vacations = state.vacations.filter((x) => x !== v); }); drawVacations(); } }, '×'));
      return row;
    }));
    $('#vac-empty').hidden = list.length > 0;
  }
  function addVacation() {
    const from = $('#vac-from').value, to = $('#vac-to').value || from;
    if (!from) { toast('Bitte ein Startdatum wählen.'); return; }
    const v = { id: L.uid(), from: from <= to ? from : to, to: from <= to ? to : from, note: $('#vac-note').value.trim().slice(0, 80) };
    let moved = 0;
    withUndo('Urlaub eingetragen.', () => {
      if (!state.vacations) state.vacations = [];
      state.vacations.push(v);
      // Offene, geplante Aufgaben (keine Fristen) in den Urlaubstagen auf den ersten Arbeitstag danach legen
      const after = L.availableFrom(state, L.addDays(v.to, 1));
      for (const t of state.todos) {
        if (!t.done && t.date && t.date >= v.from && t.date <= v.to && t.date >= today && !L.isDeadline(state, t)) { t.date = after; t.order = L.nextOrder(state, after); moved++; }
      }
      L.rollover(state, today);
    });
    $('#vac-from').value = ''; $('#vac-to').value = ''; $('#vac-note').value = '';
    drawVacations();
    const fr = state.todos.filter((t) => !t.done && t.date && t.date >= v.from && t.date <= v.to && L.isDeadline(state, t)).length;
    toast('Urlaub ' + fmtShortDate(v.from) + ' – ' + fmtShortDate(v.to) + ' eingetragen' + (moved ? ', ' + moved + ' Aufgabe' + (moved === 1 ? '' : 'n') + ' auf den ' + fmtShortDate(L.availableFrom(state, L.addDays(v.to, 1))) + ' verschoben' : '') + (fr ? '. Achtung: ' + fr + ' Frist' + (fr === 1 ? '' : 'en') + ' im Urlaub!' : '.'));
  }
  function openVacations(focusId) {
    placeDrawer($('#vac-dialog'), true);
    openDrawer($('#vac-dialog'), 'right');
    drawVacations(focusId);
    if (!focusId) $('#vac-from').focus();
  }
  $('#vac-add').addEventListener('click', addVacation);
  $('#vac-from').addEventListener('change', () => { if (!$('#vac-to').value || $('#vac-to').value < $('#vac-from').value) $('#vac-to').value = $('#vac-from').value; });
  $('#pref-vacations').addEventListener('click', () => { $('#prefs-dialog').close(); openVacations(); });

  $('#pref-cal').addEventListener('change', (e) => {
    if (e.target.checked) {
      if (!window.TagwerkSync || !window.TagwerkSync.connected()) { e.target.checked = false; toast('Dafür erst unter Einstellungen mit Microsoft (OneDrive) verbinden.'); return; }
      try { localStorage.setItem(CAL_KEY, '1'); } catch (err) { /* ohne Speicher */ }
      if (!window.TagwerkSync.hasScopes(['Calendars.Read'])) {
        if (!window.confirm('Für die Outlook-Termine fragt Microsoft einmal nach der Berechtigung „Kalender lesen“. Jetzt anmelden?')) { e.target.checked = false; try { localStorage.removeItem(CAL_KEY); } catch (err) { /* egal */ } return; }
        window.TagwerkSync.addScopes(['Calendars.Read']);
        return;
      }
      calCache.at = 0;
      render();
    } else {
      try { localStorage.removeItem(CAL_KEY); } catch (err) { /* egal */ }
      render();
    }
  });
  function openPrefs() {
    $('#pref-cal').checked = calOn();
    placeDrawer($('#prefs-dialog'), true);
    $('#pref-mode').value = state.settings.mode;
    drawWorkdays();
    drawAccentSwatches();
    openDrawer($('#prefs-dialog'), 'right');
  }
  function drawAccentSwatches() {
    swatches($('#accent-colors'), ACCENTS.map((a) => a[1]), state.settings.accent, (c) => {
      state.settings.accent = c;
      saveSoon();
      applySettings();
      drawAccentSwatches();
    });
    [...$('#accent-colors').children].forEach((b, i) => { b.title = ACCENTS[i][0]; b.setAttribute('aria-label', 'Akzentfarbe ' + ACCENTS[i][0]); });
  }
  $('#pref-mode').addEventListener('change', (e) => {
    state.settings.mode = e.target.value;
    saveSoon();
    applySettings();
  });
  $('#prefs-form').addEventListener('submit', () => render());

  // ---------- Suche ----------
  function openSearch() {
    $('#search-input').value = '';
    $('#search-results').replaceChildren();
    $('#search-count').textContent = '';
    const sp = $('#sf-project');
    const keep = sp.value;
    sp.replaceChildren(h('option', { value: '' }, 'Alle Projekte'), ...state.projects.filter((p) => !p.archived && !p.trashed).map((p) => h('option', { value: p.id }, p.name)));
    sp.value = keep && projectById(keep) ? keep : '';
    $('#search-dialog').showModal();
    $('#search-input').focus();
    runSearch();
  }
  function runSearch() {
    const f = { projectId: $('#sf-project').value, kind: $('#sf-kind').value, status: $('#sf-status').value, from: $('#sf-from').value, to: $('#sf-to').value };
    const res = L.searchFiltered(state, $('#search-input').value, f);
    const rows = [
      ...res.todos.map((t) => {
        let where = '';
        const p = projectById(t.projectId);
        const l = t.listId && listById(t.listId);
        if (t.date) where = fmtMid.format(L.parseISO(t.date)) + (p ? ' · ' + p.name : '') + (l && (l.deadline || l.followup) ? ' · ' + l.name : '');
        else if (l) where = (p ? p.name + ' › ' : '') + l.name;
        return h('li', {}, h('button', { type: 'button', onclick: () => jumpTo(t) },
          h('span', { class: t.done ? 'done-text' : '' }, L.isHeading(t.text) ? L.headingText(t.text) : t.text),
          h('span', { class: 'where' }, where)));
      }),
      ...res.minutes.map((m) => {
        const p = projectById(m.projectId);
        return h('li', { class: 'smin' }, h('button', { type: 'button', onclick: () => { $('#search-dialog').close(); openMinute(m.id); } },
          h('span', {}, '✎ ' + (m.title || 'Mitschrift')),
          h('span', { class: 'where' }, fmtMid.format(L.parseISO(m.date)) + (p ? ' · ' + p.name : ''))));
      }),
    ];
    $('#search-results').replaceChildren(...rows);
    const n = res.todos.length + res.minutes.length;
    const any = $('#search-input').value.trim() || f.projectId || f.kind || f.status !== 'open' || f.from || f.to;
    const parts = [];
    if (res.todos.length) parts.push(res.todos.length + ' Aufgabe' + (res.todos.length === 1 ? '' : 'n'));
    if (res.minutes.length) parts.push(res.minutes.length + ' Mitschrift' + (res.minutes.length === 1 ? '' : 'en'));
    $('#search-count').textContent = any ? (n ? parts.join(', ') : 'Nichts gefunden.') : '';
  }
  $('#search-input').addEventListener('input', runSearch);
  ['#sf-project', '#sf-kind', '#sf-status', '#sf-from', '#sf-to'].forEach((s) => $(s).addEventListener('change', runSearch));
  $('#search-form').addEventListener('submit', (e) => e.preventDefault());
  function jumpTo(t) {
    $('#search-dialog').close();
    ui.showDone = !!t.done;
    ui.showArchive = false;
    ui.showTrash = false; ui.showOverview = false;
    if (t.done) { if (ui.mode === 'closed') ui.mode = 'open'; }
    else if (t.date) {
      ui.view = 'week';
      showDate(t.date);
      if (ui.mode === 'max') ui.mode = 'open';
    } else if (t.listId) {
      const l = listById(t.listId);
      ui.projectId = l.projectId;
      if (ui.mode === 'closed') ui.mode = 'open';
      const idx = L.listsOf(state, l.projectId).findIndex((x) => x.id === l.id);
      ui.page = pageInfo().pageOf(l.id);
    }
    render();
  }

  // ---------- Datum wählen, Sichern / Laden ----------
  let calPop = null;
  function closeCal() { if (calPop) { calPop.remove(); calPop = null; document.removeEventListener('mousedown', calOutside, true); } }
  function calOutside(e) { if (calPop && !calPop.contains(e.target)) closeCal(); }
  function openDatePicker(anchor) {
    closeMenu();
    if (calPop) { closeCal(); return; }
    const sel = ui.view === 'month' ? ui.month : L.addDays(today, ui.offset);
    let cur = L.monthStart(sel);
    calPop = h('div', { class: 'calpop', role: 'dialog', 'aria-label': 'Zu Datum springen' });
    document.body.append(calPop);
    const go = (iso) => {
      closeCal();
      if (ui.showDone || ui.showArchive || ui.showTrash) { ui.showDone = false; ui.showArchive = false; ui.showTrash = false; ui.showOverview = false; }
      if (ui.view === 'month') { ui.month = L.monthStart(iso); gotoMonthWeek(iso, 1); return; }
      showDate(iso);
      render();
    };
    const draw = () => {
      const start = L.weekStart(cur);
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const iso = L.addDays(start, i);
        cells.push(h('button', { type: 'button', class: 'cday' + (iso.slice(0, 7) !== cur.slice(0, 7) ? ' other' : '') + (iso === today ? ' today' : '') + (iso === sel ? ' sel' : ''), onclick: () => go(iso) }, String(parseInt(iso.slice(8), 10))));
      }
      calPop.replaceChildren(
        h('div', { class: 'calhead' },
          ibtn('chev-l', 'Vorheriger Monat', () => { cur = L.addMonths(cur, -1); draw(); }),
          h('span', { class: 'caltitle' }, fmtMonth.format(L.parseISO(cur))),
          ibtn('chev-r', 'Nächster Monat', () => { cur = L.addMonths(cur, 1); draw(); })),
        h('div', { class: 'calgrid calwd' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => h('span', {}, x))),
        h('div', { class: 'calgrid' }, cells),
        h('button', { type: 'button', class: 'calnow', onclick: () => go(today) }, 'Heute'));
    };
    draw();
    const r = anchor.getBoundingClientRect();
    const w = 252;
    calPop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    calPop.style.top = Math.min(window.innerHeight - 330, r.bottom + 6) + 'px';
    setTimeout(() => document.addEventListener('mousedown', calOutside, true), 0);
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'tagwerk-' + today + '.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Datensicherung heruntergeladen.');
  }
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.todos)) throw new Error('kein Tagwerk-Backup');
      const next = L.normalize(data);
      if (!window.confirm('Alle aktuellen Daten durch die Sicherung ersetzen? (' + next.todos.length + ' Aufgaben, ' + next.projects.length + ' Projekte)')) return;
      withUndo('Sicherung geladen.', () => { next.sync = state.sync; next.deleted = state.deleted; state = next; ui.projectId = firstActive().id; ui.page = 0; ui.offset = 0; });
    } catch (err) {
      toast('Die Datei konnte nicht gelesen werden.');
    }
  });

  // ---------- Sicherungen und Wiederherstellung ----------
  const fmtSnap = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const missingText = (m) => [m.minutes && m.minutes + (m.minutes === 1 ? ' Mitschrift' : ' Mitschriften'), m.todos && m.todos + (m.todos === 1 ? ' Aufgabe' : ' Aufgaben'), m.projects && m.projects + (m.projects === 1 ? ' Projekt' : ' Projekte'), (m.lists || m.recurs) && ((m.lists || 0) + (m.recurs || 0)) + ' Listen/Regeln'].filter(Boolean).join(', ');
  /** Holt aus einem älteren Stand zurück, was jetzt fehlt – ohne etwas zu überschreiben. */
  function restoreFrom(oldRaw, what) {
    let old;
    try { old = L.normalize(typeof oldRaw === 'string' ? JSON.parse(oldRaw) : oldRaw); } catch (e) { toast('Die Sicherung konnte nicht gelesen werden.'); return; }
    const miss = L.restoreMissing(state, old, Date.now(), false);
    const txt = missingText(miss);
    if (!txt) { toast('Es fehlt nichts: Alles aus dieser Sicherung ist schon vorhanden.'); return; }
    if (!window.confirm('Aus ' + what + ' zurückholen: ' + txt + '?\nVorhandenes wird nicht verändert.')) return;
    backup('vor Wiederherstellung', true);
    L.restoreMissing(state, old, Date.now(), true);
    state = L.normalize(JSON.parse(JSON.stringify(state)));
    saveSoon();
    render();
    drawBackups();
    toast('Zurückgeholt: ' + txt + '.');
  }
  async function drawBackups() {
    const ul = $('#backup-list');
    if (!window.TagwerkBackup) { ul.replaceChildren(h('li', { class: 'hint' }, 'Automatische Sicherungen sind in diesem Browser nicht verfügbar.')); return; }
    let rows = [];
    try { rows = await window.TagwerkBackup.list(); } catch (e) { /* leer */ }
    if (!rows.length) { ul.replaceChildren(h('li', { class: 'hint' }, 'Noch keine Sicherung vorhanden.')); return; }
    const out = [];
    for (const r of rows.slice(0, 60)) {
      let miss = null;
      try { miss = L.restoreMissing(state, L.normalize(JSON.parse(await window.TagwerkBackup.get(r.t))), 0, false); } catch (e) { /* ohne Vergleich */ }
      const txt = miss ? missingText(miss) : '';
      out.push(h('li', { class: 'brow' + (txt ? ' has-missing' : '') },
        h('div', { class: 'bmain' },
          h('strong', {}, fmtSnap.format(new Date(r.t))), ' ', h('span', { class: 'bmeta' }, r.label),
          h('div', { class: 'bmeta' }, r.n.projects + ' Projekte · ' + r.n.todos + ' Aufgaben · ' + r.n.minutes + ' Mitschriften'),
          txt ? h('div', { class: 'bmiss' }, 'Fehlt jetzt: ' + txt) : null),
        txt ? h('button', { type: 'button', onclick: async () => restoreFrom(await window.TagwerkBackup.get(r.t), 'der Sicherung vom ' + fmtSnap.format(new Date(r.t))) }, 'Fehlendes zurückholen') : null));
    }
    ul.replaceChildren(...out);
  }
  function openBackups() {
    placeDrawer($('#backup-dialog'), true);
    openDrawer($('#backup-dialog'), 'right');
    drawBackups();
    drawJournal();
  }
  // Mitschriften-Verlauf aus dem Journal
  async function drawJournal() {
    const sel = $('#jr-minute');
    const ul = $('#jr-versions');
    ul.replaceChildren();
    if (!window.TagwerkJournal) { sel.replaceChildren(h('option', { value: '' }, 'Journal nicht verfügbar')); return; }
    let rows = [];
    try { rows = await window.TagwerkJournal.latestAll(); } catch (e) { /* leer */ }
    rows.sort((a, b) => b.at - a.at);
    sel.replaceChildren(h('option', { value: '' }, rows.length ? '– Mitschrift wählen –' : 'Noch keine Einträge'),
      ...rows.map((r) => h('option', { value: r.id }, (r.date ? fmtFull.format(L.parseISO(r.date)) + ' ' : '') + (r.title.trim() || 'ohne Titel') + (state.minutes.some((m) => m.id === r.id) ? '' : r.deleted ? ' (gelöscht)' : ' (fehlt im Bestand)'))));
  }
  async function drawJournalVersions(id) {
    const ul = $('#jr-versions');
    ul.replaceChildren();
    if (!id) return;
    let vs = [];
    try { vs = await window.TagwerkJournal.versionsOf(id); } catch (e) { /* leer */ }
    const cur = state.minutes.find((m) => m.id === id);
    ul.replaceChildren(...vs.map((v) => {
      const same = cur && L.minuteSig(Object.assign({}, v, { questions: v.questions || [] })) === L.minuteSig(Object.assign({}, cur, { questions: cur.questions || [] }));
      return h('li', { class: 'brow' + (same ? ' same' : '') },
        h('div', { class: 'bmain' }, h('strong', {}, fmtSnap.format(new Date(v.at))), ' ', h('span', { class: 'bmeta' }, (v.label || '') + (same ? ' · aktueller Stand' : '')),
          h('div', { class: 'bmeta' }, v.body.length + ' Zeichen · ' + (v.questions || []).length + ' Fragen · ' + (v.body.trim().split(/\n/)[0] || '').slice(0, 70))),
        same ? null : h('button', { type: 'button', onclick: () => restoreJournalVersion(v) }, cur ? 'Diese Fassung übernehmen' : 'Wiederherstellen'));
    }));
    if (!vs.length) ul.replaceChildren(h('li', { class: 'hint' }, 'Kein Verlauf vorhanden.'));
  }
  function restoreJournalVersion(v) {
    withUndo('Mitschrift aus dem Verlauf übernommen.', () => {
      let m = state.minutes.find((x) => x.id === v.id);
      const pid = projectById(v.projectId) ? v.projectId : curProject().id;
      if (!m) { m = { id: v.id, projectId: pid }; state.minutes.push(m); delete state.deleted[v.id]; }
      Object.assign(m, { title: v.title || '', date: v.date || today, start: v.start || '', end: v.end || '', participants: v.participants || [], body: v.body || '' });
      if (v.questions && v.questions.length) m.questions = v.questions.map((x) => Object.assign({}, x)); else delete m.questions;
    });
    if (window.TagwerkJournal) window.TagwerkJournal.write(Object.assign({}, v, { questions: v.questions || [] }), Date.now(), 'aus Verlauf').catch(() => {});
    drawJournalVersions(v.id);
  }
  $('#jr-minute').addEventListener('change', (e) => drawJournalVersions(e.target.value));
  $('#backup-export').addEventListener('click', exportData);
  $('#backup-file').addEventListener('click', () => $('#restore-file').click());
  $('#restore-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { restoreFrom(await file.text(), 'der Datei „' + file.name + '“'); } catch (err) { toast('Die Datei konnte nicht gelesen werden.'); }
  });


  // ---------- E-Mail → Aufgaben ----------
  const KIND_LABEL = { frist: 'Frist', termin: 'Geplant (mit Datum)', offen: 'Aufgabe (ohne Datum)', nachfassen: 'Nachfassen / Rückmeldung' };
  let mailRows = [];
  let mailSuggested = new Map(); // source → ursprünglicher Vorschlag (für das Lernen)
  let mailModelCache = null;
  function mailModel() {
    if (!mailModelCache) mailModelCache = L.mailModel(state.learn || []);
    return mailModelCache;
  }
  function mailCount() { return mailRows.filter((r) => r.include && r.text.trim()).length; }
  function drawMailRows() {
    const box = $('#mail-rows');
    const out = mailRows.map((r) => {
      const date = h('input', { type: 'date', value: r.date || '', 'aria-label': 'Datum', onchange: (e) => { r.date = e.target.value || null; } });
      date.value = r.date || '';
      date.hidden = r.kind === 'offen';
      const text = h('textarea', { rows: '2', class: 'mtext', 'aria-label': 'Text', maxlength: '500', oninput: (e) => { r.text = e.target.value; } });
      text.value = r.text;
      const kind = h('select', { 'aria-label': 'Art', onchange: (e) => {
        r.kind = e.target.value;
        if (r.kind === 'offen') r.date = null; else if (!r.date && r.kind !== 'nachfassen') r.date = L.addDays(today, 7);
        date.value = r.date || ''; date.hidden = r.kind === 'offen';
      } }, Object.keys(KIND_LABEL).map((k) => h('option', { value: k }, KIND_LABEL[k])));
      kind.value = r.kind;
      const cb = h('input', { type: 'checkbox', 'aria-label': 'Anlegen', onchange: (e) => { r.include = e.target.checked; row.classList.toggle('off', !r.include); updateMailBtn(); } });
      cb.checked = r.include;
      const src = r.source && r.source.trim() !== r.text.trim() ? h('div', { class: 'msrc', title: 'Originalsatz aus der E-Mail (wird als Notiz gespeichert)' }, r.source) : null;
      const mark = r.ai ? h('span', { class: 'mmark', title: 'Vorschlag der KI' }, 'KI') : r.learned ? h('span', { class: 'mmark', title: 'Aus deinen bisherigen Korrekturen gelernt' }, '✦') : null;
      const row = h('li', { class: 'mrow' + (r.include ? '' : ' off') }, cb, h('div', { class: 'mfields' }, h('div', { class: 'mline' }, kind, date, mark), text, src),
        h('button', { type: 'button', class: 'mdel', title: 'Zeile entfernen', 'aria-label': 'Zeile entfernen', onclick: () => { r.removed = true; mailRows = mailRows.filter((x) => x !== r); mailRemoved.push(r); drawMailRows(); } }, '×'));
      return row;
    });
    box.replaceChildren(...out);
    $('#mail-empty').hidden = mailRows.length > 0 || !$('#mail-text').value.trim();
    updateMailBtn();
  }
  let mailRemoved = [];
  function updateMailBtn() {
    const n = mailCount();
    const b = $('#mail-create');
    b.textContent = n ? n + ' Aufgabe' + (n === 1 ? '' : 'n') + ' anlegen' : 'Anlegen';
    b.disabled = !n || !$('#mail-project').value;
    $('#mail-project').classList.toggle('need', !$('#mail-project').value);
    const m = mailModel();
    $('#mail-learn-info').textContent = m.n ? 'Gelernt aus ' + m.n + ' bestätigten Zeilen' + (m.drop.length ? ', Streichwörter: ' + m.drop.slice(0, 6).join(', ') + (m.drop.length > 6 ? ' …' : '') : '') + '.' : 'Noch keine Korrekturen gelernt – jede Änderung vor dem Anlegen wird gemerkt.';
  }
  function analyseMail() {
    mailRows = L.parseMail($('#mail-text').value, today, mailModel());
    mailRemoved = [];
    mailSuggested = new Map(mailRows.map((r) => [r.source, { text: r.text, kind: r.kind }]));
    drawMailRows();
  }
  function openMail(preset) {
    const dlg = $('#mail-dialog');
    const sel = $('#mail-project');
    sel.replaceChildren(h('option', { value: '' }, '– Projekt wählen –'), ...activeProjects().map((p) => h('option', { value: p.id }, p.name)));
    sel.value = '';
    if (typeof preset === 'string') $('#mail-text').value = preset;
    mailModelCache = null;
    $('#mail-ai').hidden = !aiConfig().key;
    $('#mail-ai-hint').hidden = !!aiConfig().key;
    placeDrawer(dlg, true);
    openDrawer(dlg, 'right');
    analyseMail();
    $('#mail-project').focus();
  }
  // --- Optionale KI (eigener Schlüssel, bleibt im Gerät) ---
  const AI_KEY = 'tagwerk-ki';
  const AI_DEFAULT_MODEL = { anthropic: 'claude-haiku-5-5', openai: 'gpt-4o-mini' };
  function aiConfig() {
    try { const c = JSON.parse(localStorage.getItem(AI_KEY) || '{}'); return { provider: c.provider || 'anthropic', key: c.key || '', model: c.model || '' }; } catch (e) { return { provider: 'anthropic', key: '', model: '' }; }
  }
  function saveAiConfig(c) { try { localStorage.setItem(AI_KEY, JSON.stringify(c)); } catch (e) { /* kein Speicher */ } }
  function aiExamples() {
    const ex = (state.learn || []).filter((e) => e.kind === 'mail' && e.inc && e.text).slice(-12);
    const no = (state.learn || []).filter((e) => e.kind === 'mail' && !e.inc).slice(-4);
    return [...ex, ...no].map((e) => 'Satz: ' + e.src + '\n→ ' + (e.inc ? JSON.stringify({ text: e.text, kind: e.k, date: e.date || null }) : 'keine Aufgabe')).join('\n');
  }
  function aiSystemPrompt(projectName) {
    return [
      'Du extrahierst Aufgaben aus einer E-Mail für ein deutsches Ingenieur- und Planungsbüro. Projekt: „' + projectName + '“. Heute ist ' + today + '.',
      'Antworte NUR mit JSON: {"rows":[{"text":"…","kind":"frist|termin|offen|nachfassen","date":"JJJJ-MM-TT"|null,"source":"Originalsatz","include":true|false}]}',
      'Arten: frist = Termin, bis zu dem WIR (das Büro) etwas liefern/erledigen müssen („bis zum …“); termin = Aufgabe an einem bestimmten Tag ohne Fristcharakter; offen = Zusage/Aufgabe ohne Datum; nachfassen = wir warten auf etwas von der Gegenseite (Freigabe, Entscheidung, Beauftragung, Antwort) oder bitten die Gegenseite um etwas – Datum hier nur, wenn genannt.',
      'text: knapper Stichpunkt in Nominal-/Infinitivform, höchstens 12 Wörter, am Anfang das Thema als Präfix „Thema: “, wenn die Mail Überschriften oder Zeilenmarken hat (z. B. „Verkehrsführung: Verkehrszeichenplan fertigstellen“). Keine Höflichkeitsfloskeln, keine Kenntnisnahmen, keine Klarstellungen, keine reinen Informationen.',
      'source: der Originalsatz wörtlich aus der Mail. include: false bei unsicheren oder bedingten Punkten („falls…“).',
      'Ein Satz mit mehreren Terminen ergibt mehrere Zeilen. Vergangene Daten sind keine Termine.',
      aiExamples() ? 'Beispiele, wie der Nutzer Zeilen bisher formuliert und eingeordnet hat (bitte Stil und Einordnung übernehmen):\n' + aiExamples() : '',
    ].filter(Boolean).join('\n\n');
  }
  /** Übernimmt eine KI-Antwort (JSON mit rows) in die Zeilen; wirft bei unbrauchbarem Inhalt. */
  function applyAiAnswer(raw) {
    const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
    const data = JSON.parse(json);
    const rows = (Array.isArray(data.rows) ? data.rows : []).map((r) => ({
      text: String(r.text || '').slice(0, 300),
      kind: L.MAIL_KINDS.includes(r.kind) ? r.kind : 'offen',
      date: typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null,
      source: String(r.source || r.text || '').slice(0, 600),
      include: r.include !== false,
      prefix: '', features: L.mailFeatures(String(r.source || ''), { date: !!r.date, deadlineWord: r.kind === 'frist' }),
      ai: true,
    })).filter((r) => r.text.trim());
    rows.forEach((r) => { if (r.kind === 'offen') r.date = null; });
    if (!rows.length) throw new Error('Die KI hat keine Aufgaben geliefert.');
    mailRows = rows; mailRemoved = [];
    mailSuggested = new Map(rows.map((r) => [r.source, { text: r.text, kind: r.kind }]));
    drawMailRows();
    return rows;
  }
  /** Ohne Schlüssel: Auftrag für einen beliebigen KI-Chat (ChatGPT, Claude, Copilot …) in die Zwischenablage, Antwort zurück einfügen. */
  async function copyAiPrompt() {
    const text = $('#mail-text').value.trim();
    if (!text) { toast('Erst den E-Mail-Text einfügen.'); return; }
    const proj = projectById($('#mail-project').value);
    const prompt = aiSystemPrompt(proj ? proj.name : 'unbekannt') + '\n\nHier die E-Mail:\n"""\n' + text + '\n"""';
    $('#mail-paste-wrap').hidden = false;
    try { await navigator.clipboard.writeText(prompt); toast('Auftrag kopiert – in einen KI-Chat einfügen, dessen Antwort unten einfügen.'); }
    catch (e) { $('#mail-paste').value = prompt; $('#mail-paste').select(); toast('Zwischenablage nicht verfügbar – Text im Feld markiert, bitte selbst kopieren.'); }
  }
  async function aiAnalyse() {
    const cfg = aiConfig();
    if (!cfg.key) { toast('Kein KI-Schlüssel hinterlegt (Einstellungen).'); return; }
    const text = $('#mail-text').value.trim();
    if (!text) return;
    const proj = projectById($('#mail-project').value);
    const btn = $('#mail-ai');
    btn.disabled = true; btn.textContent = 'KI arbeitet …';
    try {
      const sys = aiSystemPrompt(proj ? proj.name : 'unbekannt');
      let raw;
      const model = cfg.model || AI_DEFAULT_MODEL[cfg.provider] || AI_DEFAULT_MODEL.anthropic;
      if (cfg.provider === 'openai') {
        const res = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
          body: JSON.stringify({ model, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sys }, { role: 'user', content: text }] }) });
        if (!res.ok) throw new Error('OpenAI: ' + res.status + ' ' + (await res.text()).slice(0, 200));
        raw = (await res.json()).choices[0].message.content;
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model, max_tokens: 4000, system: sys, messages: [{ role: 'user', content: text }] }) });
        if (!res.ok) throw new Error('Anthropic: ' + res.status + ' ' + (await res.text()).slice(0, 200));
        raw = (await res.json()).content.map((c) => c.text || '').join('');
      }
      const rows = applyAiAnswer(raw);
      toast(rows.length + ' Vorschläge von der KI – bitte prüfen.');
    } catch (e) {
      toast('KI-Auswertung fehlgeschlagen: ' + (e && e.message ? e.message : e));
    } finally {
      btn.disabled = false; btn.textContent = 'Mit KI zusammenfassen';
    }
  }
  // Gekennzeichnete Outlook-Mails (Microsoft Graph, Berechtigung „Mail lesen“)
  const MAIL_DONE_KEY = 'tagwerk-mails-uebernommen';
  const mailDone = () => { try { return JSON.parse(localStorage.getItem(MAIL_DONE_KEY) || '[]'); } catch (e) { return []; } };
  async function showFlagged() {
    const S = window.TagwerkSync;
    const ul = $('#mail-outlook-list');
    if (!S || !S.connected()) { toast('Dafür erst unter Einstellungen mit Microsoft (OneDrive) verbinden.'); return; }
    if (!S.hasScopes(['Mail.Read'])) {
      if (!window.confirm('Für gekennzeichnete Mails fragt Microsoft einmal nach der Berechtigung „E-Mails lesen“. Jetzt anmelden?')) return;
      S.addScopes(['Mail.Read']);
      return;
    }
    ul.hidden = false;
    ul.replaceChildren(h('li', { class: 'hint' }, 'Lade gekennzeichnete Mails …'));
    try {
      const data = await S.graphGet("/me/messages?$filter=flag/flagStatus eq 'flagged'&$top=40&$select=id,subject,from,receivedDateTime,bodyPreview");
      const list = (data.value || []).sort((a, b) => (a.receivedDateTime < b.receivedDateTime ? 1 : -1));
      const doneIds = mailDone();
      if (!list.length) { ul.replaceChildren(h('li', { class: 'hint' }, 'Keine gekennzeichneten Mails gefunden.')); return; }
      const fmtD = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      ul.replaceChildren(...list.map((m) => h('li', {}, h('button', { type: 'button', class: doneIds.includes(m.id) ? 'taken' : '', onclick: () => takeMail(m) },
        h('span', { class: 'osub' }, (doneIds.includes(m.id) ? '✓ ' : '') + (m.subject || '(ohne Betreff)')),
        h('span', { class: 'ometa' }, ((m.from && m.from.emailAddress && (m.from.emailAddress.name || m.from.emailAddress.address)) || '') + ' · ' + fmtD.format(new Date(m.receivedDateTime)))))));
    } catch (e) {
      ul.replaceChildren(h('li', { class: 'hint' }, 'Fehler: ' + e.message));
    }
  }
  async function takeMail(m) {
    try {
      const full = await window.TagwerkSync.graphGet('/me/messages/' + encodeURIComponent(m.id) + '?$select=subject,body,from', { Prefer: 'outlook.body-content-type="text"' });
      let text = String((full.body && full.body.content) || '').replace(/\r/g, '');
      // Ältere, zitierte Nachrichten abschneiden („Von: … Gesendet: …“ bzw. „From: … Sent: …“)
      const cut = text.search(/\n\s*(Von|From):[^\n]*\n\s*(Gesendet|Sent|Datum|Date):/);
      if (cut > 0) text = text.slice(0, cut);
      $('#mail-text').value = text.trim();
      $('#mail-outlook-list').hidden = true;
      const ids = mailDone(); if (!ids.includes(m.id)) ids.push(m.id);
      try { localStorage.setItem(MAIL_DONE_KEY, JSON.stringify(ids.slice(-300))); } catch (e) { /* egal */ }
      analyseMail();
      toast('Mail „' + (m.subject || '') + '“ übernommen – Projekt wählen und Vorschläge prüfen.');
    } catch (e) { toast('Mail konnte nicht geladen werden: ' + e.message); }
  }
  (function setupMail() {
    $('#mail-outlook').addEventListener('click', showFlagged);
    let tm = null;
    const ta = $('#mail-text');
    ta.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(analyseMail, 350); });
    ta.addEventListener('paste', () => setTimeout(analyseMail, 0));
    $('#mail-project').addEventListener('change', updateMailBtn);
    $('#mail-clear').addEventListener('click', () => { ta.value = ''; analyseMail(); ta.focus(); });
    $('#mail-ai').addEventListener('click', aiAnalyse);
    $('#mail-copy').addEventListener('click', copyAiPrompt);
    $('#mail-paste-apply').addEventListener('click', () => {
      try { const n = applyAiAnswer($('#mail-paste').value).length; $('#mail-paste').value = ''; toast(n + ' Vorschläge aus der KI-Antwort übernommen – bitte prüfen.'); }
      catch (e) { toast('Antwort nicht lesbar – es wird die JSON-Antwort des KI-Chats erwartet.'); }
    });
    $('#mail-form').addEventListener('submit', (e) => {
      const submitter = e.submitter;
      if (!submitter || submitter.id !== 'mail-create') return; // Abbrechen schließt nur
      const rows = mailRows.filter((r) => r.include && r.text.trim());
      if (!rows.length) { e.preventDefault(); return; }
      const projId = $('#mail-project').value;
      const proj = projectById(projId);
      if (!proj) { e.preventDefault(); return; }
      withUndo(rows.length + (rows.length === 1 ? ' Aufgabe' : ' Aufgaben') + ' aus E-Mail angelegt.', () => {
        L.ensureDeadlineLists(state);
        const lists = L.listsOf(state, projId);
        const dl = lists.find((l) => l.deadline);
        const open = lists.find((l) => !l.deadline && !l.followup);
        const fol = lists.find((l) => l.followup);
        for (const r of rows) {
          let date = r.kind === 'offen' ? null : r.kind === 'nachfassen' ? (r.date || null) : (r.date || L.addDays(today, 7));
          let listId = null;
          if (r.kind === 'frist') listId = dl ? dl.id : null;
          else if (r.kind === 'nachfassen') listId = fol ? fol.id : null;
          else if (r.kind === 'offen') listId = open ? open.id : null;
          if (!date && !listId) date = today;
          const todo = { id: L.uid(), text: r.text.trim().slice(0, 500), date, listId, projectId: projId, done: false,
            order: date ? L.nextOrder(state, date) : L.nextOrderInList(state, listId) };
          if (r.source && r.source.trim() !== r.text.trim() && r.source.length <= 1000) todo.notes = r.source.trim();
          state.todos.push(todo);
        }
        // Lernen: jede geprüfte Zeile (auch abgewählte und entfernte) wird als Beispiel gemerkt
        if (!state.learn) state.learn = [];
        const now = Date.now();
        const all = [...mailRows.filter((r) => r.text.trim()), ...mailRemoved.map((r) => Object.assign({}, r, { include: false }))];
        for (const r of all) {
          const sug = mailSuggested.get(r.source) || null;
          const ex = L.mailExample(r, sug, now);
          const i = state.learn.findIndex((x) => x.kind === 'mail' && x.src === ex.src);
          if (i >= 0) ex.id = state.learn[i].id, state.learn[i] = ex; else state.learn.push(ex);
        }
        if (state.learn.length > 400) state.learn = state.learn.slice(-400);
        mailModelCache = null;
        ui.projectId = projId; ui.showOverview = false; ui.showDone = false; ui.showArchive = false; ui.showTrash = false;
        if (ui.mode === 'closed') ui.mode = 'open';
      });
      $('#mail-text').value = '';
      mailRows = []; mailRemoved = [];
    });
    // Einstellungen: KI
    const cfg = aiConfig();
    $('#ai-provider').value = cfg.provider; $('#ai-key').value = cfg.key; $('#ai-model').value = cfg.model;
    const upd = () => {
      const c = { provider: $('#ai-provider').value, key: $('#ai-key').value.trim(), model: $('#ai-model').value.trim() };
      saveAiConfig(c);
      $('#ai-model').placeholder = 'Standard: ' + AI_DEFAULT_MODEL[c.provider];
    };
    ['#ai-provider', '#ai-key', '#ai-model'].forEach((sel) => { $(sel).addEventListener('input', upd); $(sel).addEventListener('change', upd); });
    $('#ai-model').placeholder = 'Standard: ' + AI_DEFAULT_MODEL[cfg.provider];
    $('#ai-forget').addEventListener('click', () => {
      const n = (state.learn || []).filter((e) => e.kind === 'mail').length;
      if (!n) { toast('Es sind keine gelernten Korrekturen vorhanden.'); return; }
      if (!window.confirm(n + ' gelernte Korrekturen zur E-Mail-Erkennung löschen?')) return;
      withUndo('Gelernte Korrekturen gelöscht.', () => { state.learn = (state.learn || []).filter((e) => e.kind !== 'mail'); });
      mailModelCache = null;
    });
  })();

  // ---------- Tageswechsel, Tastatur ----------
  function checkNewDay(announce) {
    const now = L.todayISO();
    const changed = now !== today;
    if (changed) today = now;
    const made = L.materialize(state, today);
    const moved = L.rollover(state, today);
    if (moved || made) saveSoon();
    const ziel = 'auf heute';
    if (moved && announce) toast(moved === 1 ? '1 offene Aufgabe ' + ziel + ' verschoben.' : moved + ' offene Aufgaben ' + ziel + ' verschoben.');
    if ((changed || moved || made) && !document.querySelector('dialog[open]') && document.activeElement && document.activeElement.tagName !== 'INPUT') render();
  }
  setInterval(() => checkNewDay(true), 30000);
  window.addEventListener('focus', () => checkNewDay(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNewDay(true); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.settings.mode === 'auto') render(); });

  // Klick auf den abgedunkelten Hintergrund neben einem Fenster schließt es (wie Esc; ungespeicherte Mitschriften fragen vorher nach)
  document.querySelectorAll('dialog').forEach((dlg) => {
    let downOnBackdrop = false;
    const outside = (e) => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    dlg.addEventListener('mousedown', (e) => { downOnBackdrop = e.target === dlg && outside(e); });
    dlg.addEventListener('click', (e) => {
      if (!downOnBackdrop || e.target !== dlg || !outside(e)) return;
      downOnBackdrop = false;
      const ev = new Event('cancel', { cancelable: true });
      dlg.dispatchEvent(ev);
      if (!ev.defaultPrevented) dlg.close();
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); closeCal(); }
    if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]:modal')) {
      const dr = document.querySelector('dialog.drawer[open]');
      if (dr) { const ev = new Event('cancel', { cancelable: true }); dr.dispatchEvent(ev); if (!ev.defaultPrevented) dr.close(); return; }
    }
    if (document.querySelector('dialog[open]:not(.drawer)')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (!typing && e.key === '/')) { e.preventDefault(); openSearch(); return; }
    if (typing || ui.mode === 'max') return;
    const month = ui.view === 'month';
    if (e.key === 'ArrowLeft') (month ? shiftMonth(-1) : shift(-1));
    else if (e.key === 'ArrowRight') (month ? shiftMonth(1) : shift(1));
    else if (e.key === 'Home') { ui.offset = 0; ui.month = L.monthStart(today); if (month) gotoMonthWeek(today, 1); else render(); }
  });

  // ---------- Mitschriften-Journal mit dem Bestand abgleichen ----------
  let reconciling = false;
  async function reconcileJournal() {
    if (!window.TagwerkJournal || reconciling) return null;
    reconciling = true;
    try {
      const entries = await window.TagwerkJournal.latestAll();
      const res = L.reconcileJournal(state, entries, Date.now());
      const n = res.restored.length + res.merged.length;
      if (n) {
        L.touch(state, Date.now());
        saveSoon();
        if (!document.querySelector('dialog[open]')) render();
        backup('Mitschriften aus Journal', true);
        const names = [...res.restored, ...res.merged].slice(0, 3).map((t) => '„' + t + '“').join(', ');
        toast((res.restored.length ? res.restored.length + ' Mitschrift' + (res.restored.length === 1 ? '' : 'en') + ' aus dem Journal wiederhergestellt' : '') +
          (res.restored.length && res.merged.length ? ', ' : '') + (res.merged.length ? res.merged.length + ' Mitschrift' + (res.merged.length === 1 ? '' : 'en') + ' um Journaltext ergänzt' : '') + ': ' + names + '.');
        for (const e of entries) { const m = state.minutes.find((x) => x.id === e.id); if (m) window.TagwerkJournal.write(Object.assign({}, m, { questions: m.questions || [] }), Date.now(), 'abgeglichen').catch(() => {}); }
      }
      return res;
    } catch (e) { console.error('Journal-Abgleich', e); return null; } finally { reconciling = false; }
  }

  // ---------- Schnittstelle für den Abgleich (sync.js) ----------
  window.TagwerkApp = {
    getState: () => state,
    /** Übernimmt einen zusammengeführten Stand und zeichnet neu. */
    setState(next) {
      state = next;
      if (!projectById(ui.projectId)) ui.projectId = firstActive().id;
      saveSoon();
      if (!document.querySelector('dialog[open]') && !(document.activeElement && document.activeElement.tagName === 'INPUT')) render();
      reconcileJournal(); // Nach jedem Abgleich: nichts aus dem Gerätejournal darf fehlen
    },
    reconcileJournal,
    stamp() { L.touch(state, Date.now()); },
    backup: (label, force) => backup(label, force),
    save: flush,
    toast,
    openPrefs,
    openBackups,
  };

  // ---------- Start ----------
  (async function init() {
    let loadError = false;
    try {
      const raw = await storage.load();
      try { state = L.normalize(raw ? JSON.parse(raw) : null); } catch (e) {
        // Unlesbare Daten nie überschreiben: erst als eigene Kopie ablegen
        if (!window.api && raw) { try { localStorage.setItem('tagwerk-unlesbar-' + Date.now(), raw); } catch (e2) { /* voll */ } }
        throw e;
      }
    } catch (e) {
      console.error('Daten konnten nicht gelesen werden', e);
      state = L.normalize(null);
      loadError = true;
    }
    if (!window.api && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    ui.projectId = firstActive().id;
    try { const lp = localStorage.getItem('tagwerk-projekt'); const pp = lp && projectById(lp); if (pp && !pp.archived && !pp.trashed) ui.projectId = pp.id; } catch (e) { /* ohne Speicher */ }
    today = L.todayISO();
    ui.month = L.monthStart(today);
    L.materialize(state, today);
    const moved = L.rollover(state, today);
    saveSoon();
    render();
    try { await reconcileJournal(); } catch (e) { console.error(e); }
    // Die Mini-Ansicht im eigenen Fenster gleicht nicht selbst ab – das übernimmt das Hauptfenster (gemeinsamer Speicher)
    if (window.TagwerkSync && !(isMini() && window.opener)) window.TagwerkSync.start();
    if (!isMini()) { try { restoreMinuteDraft(); } catch (e) { console.error(e); } }
    if (loadError) toast('Die gespeicherten Daten waren nicht lesbar. Eine Kopie wurde aufgehoben; unter „Sicherungen“ lässt sich ein früherer Stand zurückholen.');
    else if (moved) toast((moved === 1 ? '1 offene Aufgabe' : moved + ' offene Aufgaben') + (L.isWeekend(today) ? ' auf den nächsten Arbeitstag verschoben.' : ' auf heute verschoben.'));
  })();
})();

