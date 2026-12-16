'use strict';
/*
 * Reine Logik ohne DOM- und Electron-Abhängigkeit – dadurch per `npm test` prüfbar.
 * Datumswerte sind immer lokale Kalendertage als 'YYYY-MM-DD'.
 *
 * Datenmodell (Version 2)
 *   projects: [{id, name, color}]                    → Tabs unten
 *   lists:    [{id, projectId, name, order}]         → Listen eines Projekts (unteres Panel)
 *   todos:    [{id, text, date|null, listId|null, projectId|null, done, order,
 *               origDate?, doneAt?, recurId?}]
 *   minutes[].questions?: [{id, text, done}]  – Fragen/Klärungen zur Besprechung
 *             Mit Datum → erscheint in der Tagesspalte; ohne Datum → liegt in seiner Liste.
 *   recurs:   [{id, text, projectId, freq, interval, start, through, until?}]
 *   settings: {accent, mode, span, workdays: [1..7]}  – je Gerät (nicht abgeglichen)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAYS_VISIBLE = 5;
  const DEFAULT_ACCENT = '#e2231a';
  const FREQS = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
  const DEFAULT_LISTS = ['Irgendwann', 'Wunschliste', 'Einkaufen', 'Ideen', 'Filme'];
  const pad = (n) => String(n).padStart(2, '0');

  function toISO(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseISO(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(iso, n) {
    const d = parseISO(iso);
    d.setDate(d.getDate() + n); // Kalendertage, daher sommerzeitfest
    return toISO(d);
  }
  function daysBetween(a, b) {
    const [ya, ma, da] = a.split('-').map(Number);
    const [yb, mb, db] = b.split('-').map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
  }
  function todayISO(now) {
    return toISO(now || new Date());
  }
  function visibleDays(startISO, count) {
    const n = count || DAYS_VISIBLE;
    const out = [];
    for (let i = 0; i < n; i++) out.push(addDays(startISO, i));
    return out;
  }
  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // ---------- Zustand ----------
  const SPANS = ['work', 'full']; // 5 Arbeitstage ab heute (Sa/So ausgeblendet) | 7 Tage ab heute
  function emptyState() {
    return {
      version: 2,
      projects: [],
      lists: [],
      todos: [],
      recurs: [],
      minutes: [], // Mitschriften von Besprechungen
      bin: [], // Papierkorb für einzelne Aufgaben/Mitschriften: [{id, kind:'todo'|'minute', item, at}] – 60 Tage
      vacations: [], // Urlaub/Abwesenheit: [{id, from, to, note}] – Tage sind blockiert und markiert
      learn: [], // Lernbeispiele (E-Mail → Aufgaben): bestätigte Zeilen samt Korrekturen
      deleted: {}, // Löschvermerke für den Abgleich: { id: Zeitpunkt }
      sync: { hashes: {}, etag: null, fp: null, last: null }, // nur lokal
      settings: { accent: DEFAULT_ACCENT, mode: 'auto', span: 'work', workdays: DEFAULT_WORKDAYS.slice() },
    };
  }

  /** Erster Tag des Monats (ISO) zu einem beliebigen Datum. */
  function monthStart(iso) { return iso.slice(0, 8) + '01'; }
  /** Erster Tag des Monats n Monate vor/nach dem Monat von iso. */
  function addMonths(iso, n) {
    const d = parseISO(iso);
    return toISO(new Date(d.getFullYear(), d.getMonth() + n, 1));
  }
  /** Monatsraster (Woche beginnt Montag): { first, weeks: [[iso × 7], …] } */
  function monthGrid(iso) {
    const first = monthStart(iso);
    const d = parseISO(first);
    const offset = (d.getDay() + 6) % 7;
    const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const start = addDays(first, -offset);
    const weeks = [];
    for (let w = 0; w < Math.ceil((offset + days) / 7); w++) {
      weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
    }
    return { first, weeks };
  }

  function cleanSubs(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x.text === 'string' && x.text.trim())
      .slice(0, 100)
      .map((x) => ({ id: typeof x.id === 'string' ? x.id : uid(), text: x.text.slice(0, 500), done: !!x.done }));
  }
  /** Fragen einer Mitschrift: wie Unteraufgaben, zusätzlich Verweis auf die daraus angelegte Nachfassen-Aufgabe. */
  function cleanQuestions(raw) {
    const out = cleanSubs(raw);
    out.forEach((q, i) => { const src = raw.filter((x) => x && typeof x.text === 'string' && x.text.trim())[i]; if (src && typeof src.taskId === 'string') q.taskId = src.taskId; });
    return out;
  }
  const cleanNotes = (n) => (typeof n === 'string' ? n.slice(0, 20000) : '');
  /** {done, total} der Unteraufgaben */
  function subtaskProgress(t) {
    const subs = t.subtasks || [];
    return { done: subs.filter((x) => x.done).length, total: subs.length };
  }

  /** Jedes Projekt hat genau eine Liste „Fristen“ (deadline: true), ganz links. */
  function ensureDeadlineLists(s) {
    ensureDeadlineOnly(s);
    ensureFollowLists(s);
  }
  /** Jedes Projekt hat außerdem eine Liste „Nachfassen“ (followup: true), rechts neben der ersten Aufgabenliste. */
  function ensureFollowLists(s) {
    for (const p of s.projects) {
      const mine = s.lists.filter((l) => l.projectId === p.id).sort((a, b) => a.order - b.order);
      if (mine.some((l) => l.followup)) continue;
      const named = mine.find((l) => /^(nachfassen|rückmeldungen?)$/i.test(l.name.trim()) && !l.deadline);
      if (named) { named.followup = true; continue; }
      const rest = mine.filter((l) => !l.deadline);
      const base = rest[0];
      let order;
      if (!base) order = mine.length ? Math.max(...mine.map((l) => l.order)) + 1 : 2;
      else { const next = rest[1]; order = next ? (base.order + next.order) / 2 : base.order + 1; }
      s.lists.push({ id: 'nachfassen-' + p.id, projectId: p.id, name: 'Nachfassen', order, followup: true });
    }
  }
  function ensureDeadlineOnly(s) {
    for (const p of s.projects) {
      const mine = s.lists.filter((l) => l.projectId === p.id);
      if (mine.some((l) => l.deadline)) continue;
      const named = mine.find((l) => l.name.trim().toLowerCase() === 'fristen');
      if (named) { named.deadline = true; continue; }
      const min = mine.length ? Math.min(...mine.map((l) => l.order)) : 1;
      s.lists.push({ id: 'fristen-' + p.id, projectId: p.id, name: 'Fristen', order: mine.length ? min - 1 : 1, deadline: true });
    }
  }
  const deadlineListIds = (state) => new Set((state.lists || []).filter((l) => l.deadline).map((l) => l.id));
  const followListIds = (state) => new Set((state.lists || []).filter((l) => l.followup).map((l) => l.id));
  const isFollow = (state, t) => !!t.listId && followListIds(state).has(t.listId);
  /** Offene Aufgaben einer Nachfassen-Liste: erst die mit Datum (nach Datum), dann die ohne. */
  /** Heute abgehakt? Erledigte Aufgaben bleiben bis zum Tagesende durchgestrichen an ihrem Platz (nur wenn `today` übergeben wird). */
  function doneToday(t, today) {
    return !!(today && t.done && typeof t.doneAt === 'string' && toISO(new Date(t.doneAt)) === today);
  }
  const showOpen = (t, today) => !t.done || doneToday(t, today);
  const doneLast = (a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1);
  function followOf(state, listId, today) {
    return state.todos.filter((t) => t.listId === listId && showOpen(t, today)).sort((a, b) => {
      const dl = doneLast(a, b); if (dl) return dl;
      if (!!a.date !== !!b.date) return a.date ? -1 : 1;
      return a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.order - b.order;
    });
  }
  const isDeadline = (state, t) => !!t.listId && deadlineListIds(state).has(t.listId);
  /** Offene Fristen einer Fristen-Liste, nach Datum. */
  function fristenOf(state, listId, today) {
    return state.todos.filter((t) => t.listId === listId && showOpen(t, today))
      .sort((a, b) => doneLast(a, b) || (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  }
  /** Offene Fristen, deren Datum vor `today` liegt (ältere zuerst) – für den Hinweis auf dem heutigen Tag. */
  function overdueFristen(state, today) {
    const ids = deadlineListIds(state);
    const arch = archivedIds(state);
    return state.todos.filter((t) => !t.done && t.date && t.date < today && t.listId && ids.has(t.listId) && !arch.has(t.projectId))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  }
  // ---------- Arbeitswoche (einstellbar: welche Wochentage zählen, 1 = Montag … 7 = Sonntag) ----------
  const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];
  let WORKDAYS = new Set(DEFAULT_WORKDAYS);
  /** Bereinigt eine Wochentagsauswahl: 1–7, eindeutig, sortiert; leer → Mo–Fr. */
  function cleanWorkdays(arr) {
    const out = [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b);
    return out.length ? out : DEFAULT_WORKDAYS.slice();
  }
  /** Setzt die Arbeitswoche für alle Datumsfunktionen (wird aus den Einstellungen des Geräts gespeist). */
  function setWorkdays(arr) { WORKDAYS = new Set(cleanWorkdays(arr)); return [...WORKDAYS]; }
  const isoWeekday = (iso) => { const d = parseISO(iso).getDay(); return d === 0 ? 7 : d; };
  /** Kein Arbeitstag (Wochenende bzw. freier Tag laut Einstellung). */
  const isWeekend = (iso) => !WORKDAYS.has(isoWeekday(iso));
  /** Nächster Arbeitstag ab iso (iso selbst, wenn es einer ist). */
  function workdayFrom(iso) { let d = iso; while (isWeekend(d)) d = addDays(d, 1); return d; }
  /** Einen Arbeitstag vor (dir = 1) oder zurück (dir = -1). */
  function stepWorkday(iso, dir) { let d = addDays(iso, dir); while (isWeekend(d)) d = addDays(d, dir); return d; }
  const isISO = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseISO(v).getTime());
  // ---------- Papierkorb für Aufgaben und Mitschriften ----------
  /** Legt gelöschte Aufgaben/Mitschriften in den Papierkorb (Kopie samt aller Felder). */
  function toBin(state, kind, items, now) {
    if (!state.bin) state.bin = [];
    for (const it of items) state.bin.push({ id: 'bin-' + it.id + '-' + now, kind, item: JSON.parse(JSON.stringify(it)), at: now });
  }
  /**
   * Holt einen Papierkorb-Eintrag zurück. Fehlt das Projekt (gelöscht/archiviert) oder die Liste, landet das Element im
   * Ersatzprojekt bzw. in der ersten Aufgabenliste. Liefert das wiederhergestellte Element oder null.
   */
  function restoreFromBin(state, binId, fallbackProjectId, now) {
    const b = (state.bin || []).find((x) => x.id === binId);
    if (!b) return null;
    const it = JSON.parse(JSON.stringify(b.item));
    const proj = state.projects.find((p) => p.id === it.projectId && !p.trashed);
    if (!proj) it.projectId = fallbackProjectId || (state.projects.find((p) => !p.trashed && !p.archived) || {}).id;
    const col = b.kind === 'todo' ? state.todos : state.minutes;
    if (col.some((x) => x.id === it.id)) it.id = uid(); // existiert (z. B. schon wiederhergestellt): als Kopie
    if (b.kind === 'todo' && it.listId && !state.lists.some((l) => l.id === it.listId && l.projectId === it.projectId)) {
      const first = state.lists.filter((l) => l.projectId === it.projectId).sort((a, c) => a.order - c.order).find((l) => !l.deadline && !l.followup);
      it.listId = it.date ? null : (first ? first.id : null);
      if (!it.listId && !it.date) it.date = todayISO();
    }
    it.updatedAt = (now || Date.now()) + 1;
    delete state.deleted[it.id];
    col.push(it);
    state.bin = state.bin.filter((x) => x !== b);
    return it;
  }

  // ---------- Urlaub ----------
  /** Urlaubseintrag für einen Tag (oder null). */
  function vacationOn(state, iso) {
    return (state.vacations || []).find((v) => v.from <= iso && iso <= v.to) || null;
  }
  /** Nächster Tag ab iso, der Arbeitstag und kein Urlaub ist (iso selbst, wenn passend). */
  function availableFrom(state, iso) {
    let d = workdayFrom(iso);
    for (let i = 0; i < 800 && vacationOn(state, d); i++) d = workdayFrom(addDays(d, 1));
    return d;
  }
  /** Sichtbare Tage ab base: work = eine Arbeitswoche (freie Tage ausgeblendet), full = 7 Tage. Der erste Tag steht vorn. */
  function daysForSpan(baseISO, span) {
    if (span !== 'work') return visibleDays(baseISO, 7);
    const out = [];
    let d = workdayFrom(baseISO);
    while (out.length < WORKDAYS.size) { out.push(d); d = stepWorkday(d, 1); }
    return out;
  }

  /** Legt beim allerersten Start ein Projekt mit fünf Listen an. */
  function ensureDefaults(s) {
    if (!s.projects.length) {
      const p = { id: uid(), name: 'Meine Listen', code: 'ML', color: '#8f8f8f' };
      s.projects.push(p);
      DEFAULT_LISTS.forEach((name, i) => s.lists.push({ id: uid(), projectId: p.id, name, order: i + 1 }));
    }
    renumberProjects(s);
    if (s.projects.every((p) => p.archived || p.trashed)) { for (const k of ['archived', 'archivedAt', 'trashed', 'trashedAt']) delete s.projects[0][k]; } // mindestens ein aktives Projekt
  }
  /** Reihenfolge der Projekt-Reiter: nach `order` (fehlt es, ans Ende), danach lückenlos 1, 2, 3 … */
  function renumberProjects(s) {
    const idx = new Map(s.projects.map((p, i) => [p.id, i]));
    s.projects.sort((a, b) => (Number.isFinite(a.order) ? a.order : Infinity) - (Number.isFinite(b.order) ? b.order : Infinity) || idx.get(a.id) - idx.get(b.id));
    s.projects.forEach((p, i) => { p.order = i + 1; });
  }
  /** Verschiebt ein Projekt an die Stelle `index` (0 = ganz links), gezählt ohne das verschobene Projekt. */
  function reorderProjects(s, id, index) {
    renumberProjects(s);
    const p = s.projects.find((x) => x.id === id);
    if (!p) return false;
    const others = s.projects.filter((x) => x.id !== id);
    others.splice(Math.max(0, Math.min(index, others.length)), 0, p);
    s.projects = others;
    s.projects.forEach((x, i) => { x.order = i + 1; });
    return true;
  }

  /**
   * Übernimmt Felder, die diese Programmversion nicht kennt (von neueren Versionen), unverändert.
   * Sonst gingen sie beim Laden verloren und der Abgleich würde sie auf allen Geräten löschen.
   */
  const KNOWN = {
    project: ['id', 'name', 'code', 'color', 'updatedAt', 'order', 'internal', 'trashed', 'trashedAt', 'archived', 'archivedAt', 'status', 'statusLevel', 'statusAt'],
    list: ['id', 'projectId', 'name', 'order', 'deadline', 'followup', 'updatedAt'],
    todo: ['id', 'text', 'date', 'listId', 'projectId', 'done', 'order', 'origDate', 'doneAt', 'recurId', 'prio', 'updatedAt', 'notes', 'subtasks', 'prep', 'prepFor'],
    recur: ['id', 'text', 'projectId', 'freq', 'interval', 'start', 'through', 'until', 'prio', 'updatedAt', 'notes', 'subtasks'],
    minute: ['id', 'projectId', 'title', 'date', 'start', 'end', 'participants', 'body', 'questions', 'created', 'updatedAt'],
    vacation: ['id', 'from', 'to', 'note', 'updatedAt'],
    bin: ['id', 'kind', 'item', 'at', 'updatedAt'],
    learn: ['id', 'kind', 'src', 'f', 'k', 'inc', 'date', 'text', 'sug', 'pre', 'sk', 'updatedAt'],
  };
  function carryExtra(src, dst, known) {
    for (const k of Object.keys(src)) {
      if (known.includes(k) || k.startsWith('_')) continue;
      const v = src[k];
      if (v !== undefined && typeof v !== 'function') dst[k] = v;
    }
  }

  /** Macht aus beliebigem geladenem JSON einen gültigen Zustand (inkl. Umzug von Version 1). */
  function normalize(raw) {
    const s = emptyState();
    if (!raw || typeof raw !== 'object') { ensureDefaults(s); ensureDeadlineLists(s); return s; }
    const migrate = !(raw.version >= 2);

    if (raw.settings && typeof raw.settings === 'object') {
      if (typeof raw.settings.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.settings.accent)) s.settings.accent = raw.settings.accent;
      if (['auto', 'light', 'dark'].includes(raw.settings.mode)) s.settings.mode = raw.settings.mode;
      if (SPANS.includes(raw.settings.span)) s.settings.span = raw.settings.span;
      if (Array.isArray(raw.settings.workdays)) s.settings.workdays = cleanWorkdays(raw.settings.workdays);
      else if (raw.settings.span === 'rolling') s.settings.span = 'work';
    }
    if (Array.isArray(raw.projects)) {
      for (const p of raw.projects) {
        if (p && typeof p.id === 'string' && typeof p.name === 'string') {
          const proj = { id: p.id, name: p.name, code: cleanCode(p.code) || deriveCode(p.name), color: typeof p.color === 'string' ? p.color : '#8a8a8a' };
          if (Number.isFinite(p.updatedAt)) proj.updatedAt = p.updatedAt;
          if (Number.isFinite(p.order)) proj.order = p.order;
          if (p.internal) proj.internal = true;
          if (p.trashed) { proj.trashed = true; if (typeof p.trashedAt === 'string') proj.trashedAt = p.trashedAt; }
          if (p.archived) { proj.archived = true; if (typeof p.archivedAt === 'string') proj.archivedAt = p.archivedAt; }
          if (typeof p.status === 'string' && p.status.trim()) proj.status = p.status.trim().slice(0, 600);
          if (['ok', 'warn', 'bad'].includes(p.statusLevel)) proj.statusLevel = p.statusLevel;
          if (typeof p.statusAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.statusAt)) proj.statusAt = p.statusAt;
          carryExtra(p, proj, KNOWN.project);
          s.projects.push(proj);
        }
      }
    }
    const projectIds = new Set(s.projects.map((p) => p.id));

    if (Array.isArray(raw.lists)) {
      for (const l of raw.lists) {
        if (l && typeof l.id === 'string' && typeof l.name === 'string' && projectIds.has(l.projectId)) {
          const list = { id: l.id, projectId: l.projectId, name: l.name, order: Number.isFinite(l.order) ? l.order : s.lists.length + 1 };
          if (l.deadline) list.deadline = true;
          if (l.followup && !l.deadline) list.followup = true;
          if (Number.isFinite(l.updatedAt)) list.updatedAt = l.updatedAt;
          carryExtra(l, list, KNOWN.list);
          s.lists.push(list);
        }
      }
    }
    // Version 1 kannte nur Projekte: jedes bekommt eine Liste „Aufgaben“.
    const migratedList = {};
    if (migrate) {
      for (const p of s.projects) {
        const l = { id: uid(), projectId: p.id, name: 'Aufgaben', order: 1 };
        s.lists.push(l);
        migratedList[p.id] = l.id;
      }
    }
    ensureDeadlineLists(s);
    const listIds = new Set(s.lists.map((l) => l.id));

    if (Array.isArray(raw.todos)) {
      for (const t of raw.todos) {
        if (!t || typeof t.id !== 'string' || typeof t.text !== 'string') continue;
        const date = typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : null;
        let listId = listIds.has(t.listId) ? t.listId : null;
        const projectId = projectIds.has(t.projectId) ? t.projectId : null;
        if (migrate && !date && projectId) listId = migratedList[projectId];
        const todo = {
          id: t.id,
          text: t.text,
          date: date || (listId ? null : todayISO()), // weder Tag noch Liste → heute
          listId,
          projectId: listId ? (s.lists.find((l) => l.id === listId).projectId) : projectId,
          done: !!t.done,
          order: Number.isFinite(t.order) ? t.order : 0,
        };
        if (typeof t.origDate === 'string') todo.origDate = t.origDate;
        if (typeof t.doneAt === 'string') todo.doneAt = t.doneAt;
        if (typeof t.recurId === 'string') todo.recurId = t.recurId;
        if (t.prio) todo.prio = true;
        if (Number.isInteger(t.prep) && t.prep > 0 && t.prep <= 30) todo.prep = t.prep;   // Frist: Vorbereitung n Arbeitstage vorher
        if (typeof t.prepFor === 'string') todo.prepFor = t.prepFor;                     // Vorbereitungsaufgabe zu dieser Frist
        if (Number.isFinite(t.updatedAt)) todo.updatedAt = t.updatedAt;
        const notes = cleanNotes(t.notes);
        if (notes) todo.notes = notes;
        const subs = cleanSubs(t.subtasks);
        if (subs.length) todo.subtasks = subs;
        carryExtra(t, todo, KNOWN.todo);
        s.todos.push(todo);
      }
    }
    if (Array.isArray(raw.recurs)) {
      for (const r of raw.recurs) {
        if (!r || typeof r.id !== 'string' || typeof r.text !== 'string' || !FREQS.includes(r.freq)) continue;
        if (typeof r.start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.start)) continue;
        const rule = {
          id: r.id, text: r.text, projectId: projectIds.has(r.projectId) ? r.projectId : null,
          freq: r.freq, interval: Math.max(1, Math.min(99, Math.floor(r.interval) || 1)),
          start: r.start, through: typeof r.through === 'string' ? r.through : null,
        };
        if (typeof r.until === 'string') rule.until = r.until;
        if (r.prio) rule.prio = true;
        if (Number.isFinite(r.updatedAt)) rule.updatedAt = r.updatedAt;
        const rnotes = cleanNotes(r.notes);
        if (rnotes) rule.notes = rnotes;
        const rsubs = cleanSubs(r.subtasks);
        if (rsubs.length) rule.subtasks = rsubs;
        carryExtra(r, rule, KNOWN.recur);
        s.recurs.push(rule);
      }
    }
    if (Array.isArray(raw.minutes)) {
      for (const m of raw.minutes) {
        if (!m || typeof m.id !== 'string') continue;
        // Mitschrift ohne (noch vorhandenes) Projekt nie verwerfen: dem ersten Projekt zuordnen
        const pid = projectIds.has(m.projectId) ? m.projectId : (s.projects[0] && s.projects[0].id);
        if (!pid) continue;
        const min = {
          id: m.id, projectId: pid,
          title: typeof m.title === 'string' ? m.title.slice(0, 200) : '',
          date: typeof m.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : todayISO(),
          start: cleanTime(m.start), end: cleanTime(m.end),
          participants: cleanPeople(m.participants),
          body: typeof m.body === 'string' ? m.body.slice(0, 200000) : '',
        };
        if (typeof m.created === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.created)) min.created = m.created; // Tag der Anlage (Schreib-Modus bis Tagesende)
        const qs = cleanQuestions(m.questions);
        if (qs.length) min.questions = qs; // Fragen/Klärungen während der Besprechung (eigene Checkliste)
        if (Number.isFinite(m.updatedAt)) min.updatedAt = m.updatedAt;
        carryExtra(m, min, KNOWN.minute);
        s.minutes.push(min);
      }
    }
    if (Array.isArray(raw.bin)) {
      const limit = Date.now() - BIN_DAYS * 86400000;
      for (const b of raw.bin) {
        if (!b || typeof b.id !== 'string' || !['todo', 'minute'].includes(b.kind) || !b.item || typeof b.item.id !== 'string' || !Number.isFinite(b.at) || b.at < limit) continue;
        const it = { id: b.id, kind: b.kind, item: b.item, at: b.at };
        if (Number.isFinite(b.updatedAt)) it.updatedAt = b.updatedAt;
        s.bin.push(it);
      }
    }
    if (Array.isArray(raw.vacations)) {
      for (const v of raw.vacations) {
        if (!v || typeof v.id !== 'string' || !isISO(v.from) || !isISO(v.to)) continue;
        const it = { id: v.id, from: v.from <= v.to ? v.from : v.to, to: v.from <= v.to ? v.to : v.from, note: typeof v.note === 'string' ? v.note.slice(0, 80) : '' };
        if (Number.isFinite(v.updatedAt)) it.updatedAt = v.updatedAt;
        carryExtra(v, it, KNOWN.vacation);
        s.vacations.push(it);
      }
    }
    if (Array.isArray(raw.learn)) {
      for (const e of raw.learn) {
        if (!e || typeof e.id !== 'string' || typeof e.src !== 'string') continue;
        const it = { id: e.id, kind: typeof e.kind === 'string' ? e.kind : 'mail', src: e.src.slice(0, 600), f: Array.isArray(e.f) ? e.f.filter((x) => typeof x === 'string').slice(0, 80) : [],
          k: typeof e.k === 'string' ? e.k : 'offen', inc: e.inc !== false, date: typeof e.date === 'string' ? e.date : null,
          text: typeof e.text === 'string' ? e.text.slice(0, 300) : '', sug: typeof e.sug === 'string' ? e.sug.slice(0, 300) : '', pre: typeof e.pre === 'string' ? e.pre : '', sk: typeof e.sk === 'string' ? e.sk : '' };
        if (Number.isFinite(e.updatedAt)) it.updatedAt = e.updatedAt;
        carryExtra(e, it, KNOWN.learn);
        s.learn.push(it);
      }
      // Nur die jüngsten 400 Beispiele behalten
      if (s.learn.length > 400) { s.learn.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)); s.learn = s.learn.slice(-400); }
    }
    if (raw.deleted && typeof raw.deleted === 'object') {
      for (const [id, at] of Object.entries(raw.deleted)) if (Number.isFinite(at)) s.deleted[id] = at;
    }
    if (raw.sync && typeof raw.sync === 'object') {
      const y = raw.sync;
      if (y.hashes && typeof y.hashes === 'object') s.sync.hashes = y.hashes;
      if (typeof y.etag === 'string') s.sync.etag = y.etag;
      if (typeof y.fp === 'string') s.sync.fp = y.fp;
      if (Number.isFinite(y.last)) s.sync.last = y.last;
    }
    ensureDefaults(s);
    ensureDeadlineLists(s);
    return s;
  }

  // ---------- Abgleich zwischen Geräten ----------
  const APP = 20261107; // Stand des Programms; wandert in die Abgleich-Datei, damit veraltete Geräte sich erneuern
  const BIN_DAYS = 60;
  const COLS = ['projects', 'lists', 'todos', 'recurs', 'minutes', 'learn', 'vacations', 'bin'];
  const TOMBSTONE_DAYS = 90;
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }
  function hashItem(x) {
    const o = Object.assign({}, x);
    delete o.updatedAt;
    return hashString(stable(o));
  }
  /**
   * Stempelt geänderte und neue Elemente mit `now` und vermerkt entfernte als gelöscht.
   * Gibt true zurück, wenn sich etwas geändert hat. Wird vor jedem Speichern aufgerufen.
   */
  function touch(state, now) {
    const prev = state.sync.hashes || {};
    const next = {};
    let changed = false;
    for (const col of COLS) {
      for (const item of state[col] || []) {
        const h = hashItem(item);
        next[item.id] = h;
        if (prev[item.id] !== h || !Number.isFinite(item.updatedAt)) {
          item.updatedAt = now;
          delete state.deleted[item.id];
          changed = true;
        }
      }
    }
    for (const id of Object.keys(prev)) {
      if (!(id in next) && !(id in state.deleted)) { state.deleted[id] = now; changed = true; }
    }
    const cutoff = now - TOMBSTONE_DAYS * 86400000;
    for (const [id, at] of Object.entries(state.deleted)) if (at < cutoff) delete state.deleted[id];
    state.sync.hashes = next;
    return changed;
  }
  /** Nach „Rückgängig“: alles, was sich gegenüber `oldState` unterscheidet, gilt als jetzt geändert (und nicht als gelöscht). */
  function markChanged(newState, oldState, now) {
    const old = new Map();
    for (const col of COLS) for (const it of oldState[col] || []) old.set(it.id, hashItem(it));
    for (const col of COLS) {
      for (const it of newState[col] || []) {
        if (old.get(it.id) !== hashItem(it)) { it.updatedAt = now; delete newState.deleted[it.id]; }
      }
    }
  }
  /**
   * „Rückgängig“ nur für das, was eine Aktion verändert hat (before → after), im aktuellen Stand `cur`.
   * Alles, was inzwischen anderweitig dazukam oder sich änderte (neue Mitschrift, abgehakte Aufgabe, Abgleich), bleibt unangetastet.
   */
  function revertChanges(cur, before, after, now) {
    const clone = (x) => JSON.parse(JSON.stringify(x));
    for (const col of COLS) {
      const b = new Map((before[col] || []).map((x) => [x.id, x]));
      const a = new Map((after[col] || []).map((x) => [x.id, x]));
      if (!cur[col]) cur[col] = [];
      for (const [id, bi] of b) {
        const ai = a.get(id);
        if (ai && hashItem(ai) === hashItem(bi)) continue; // von der Aktion nicht berührt
        const idx = cur[col].findIndex((x) => x.id === id);
        const copy = clone(bi);
        copy.updatedAt = now;
        if (idx < 0) cur[col].push(copy);
        else if (ai && hashItem(cur[col][idx]) !== hashItem(ai)) continue; // inzwischen anders geändert: nicht überschreiben
        else cur[col][idx] = copy;
        delete cur.deleted[id];
      }
      for (const [id, ai] of a) {
        if (b.has(id)) continue; // von der Aktion neu angelegt: wieder entfernen, falls unverändert
        const idx = cur[col].findIndex((x) => x.id === id);
        if (idx >= 0 && hashItem(cur[col][idx]) === hashItem(ai)) cur[col].splice(idx, 1);
      }
    }
  }
  /**
   * Holt aus einem älteren Stand (`old`) alles zurück, was im aktuellen Stand fehlt – ohne etwas zu überschreiben.
   * Mit `apply=false` wird nur gezählt. Gibt {projects, lists, todos, recurs, minutes} zurück.
   */
  function restoreMissing(cur, old, now, apply) {
    const out = {};
    const have = new Set();
    for (const col of COLS) for (const it of cur[col] || []) have.add(it.id);
    // Projekte zuerst, damit Mitschriften und Aufgaben einen Platz haben
    for (const col of ['projects', 'lists', 'recurs', 'todos', 'minutes', 'learn', 'vacations', 'bin']) {
      out[col] = 0;
      for (const it of old[col] || []) {
        if (have.has(it.id)) continue;
        out[col]++;
        if (!apply) continue;
        const copy = JSON.parse(JSON.stringify(it));
        copy.updatedAt = now;
        cur[col].push(copy);
        have.add(it.id);
        delete cur.deleted[it.id];
      }
    }
    return out;
  }
  /** Hält Merkzettel und Stand der Elemente zusammen (nach dem Übernehmen von Fremddaten). */
  function rehash(state) {
    const next = {};
    for (const col of COLS) for (const item of state[col] || []) next[item.id] = hashItem(item);
    state.sync.hashes = next;
  }
  /** Fingerabdruck dessen, was zwischen Geräten abgeglichen wird (Elemente + Zeitstempel + Löschvermerke). */
  function fingerprint(state) {
    const parts = [];
    for (const col of COLS) for (const it of state[col] || []) parts.push(it.id + ':' + (it.updatedAt || 0));
    for (const [id, at] of Object.entries(state.deleted)) parts.push('x' + id + ':' + at);
    return hashString(parts.sort().join('|'));
  }
  /** Frisch installiert und noch nichts erfasst? Dann übernimmt der erste Abgleich den Stand der Gegenseite. */
  function isPristine(state) {
    return !state.todos.length && !state.recurs.length && !state.minutes.length && state.projects.length === 1 && state.projects[0].name === 'Meine Listen'
      && !Object.keys(state.deleted).length
      && state.lists.every((l) => l.deadline || l.followup || DEFAULT_LISTS.includes(l.name));
  }
  /** Fasst pro Projekt mehrere Fristen-Listen (auf zwei Geräten getrennt entstanden) zu einer zusammen. */
  function dedupeDeadlineLists(state) {
    for (const flag of ['deadline', 'followup']) for (const p of state.projects) {
      const dl = state.lists.filter((l) => l.projectId === p.id && l[flag]).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (dl.length < 2) continue;
      const keep = dl[0];
      for (const extra of dl.slice(1)) {
        for (const t of state.todos) if (t.listId === extra.id) t.listId = keep.id;
        state.lists = state.lists.filter((l) => l !== extra);
      }
    }
  }
  /** Vereinigt zwei Stände: pro Element gewinnt der jüngere Zeitstempel, Löschvermerke zählen mit. Einstellungen und lokaler Sync-Stand bleiben lokal. */
  function merge(local, remote) {
    const deleted = Object.assign({}, remote.deleted);
    for (const [id, at] of Object.entries(local.deleted)) deleted[id] = Math.max(deleted[id] || 0, at);
    const out = { version: 2, settings: local.settings, deleted, sync: Object.assign({}, local.sync) };
    for (const col of COLS) {
      const byId = new Map();
      for (const it of remote[col] || []) byId.set(it.id, it);
      const items = [];
      const seen = new Set();
      for (const it of local[col] || []) {
        const other = byId.get(it.id);
        seen.add(it.id);
        if (col === 'minutes' && other) items.push(mergeMinutes(it, other, Date.now()));
        else items.push(other && (other.updatedAt || 0) > (it.updatedAt || 0) ? other : it);
      }
      for (const it of remote[col] || []) if (!seen.has(it.id)) items.push(it);
      out[col] = items.filter((it) => !(deleted[it.id] >= (it.updatedAt || 0)));
    }
    for (const col of COLS) for (const it of out[col]) if (deleted[it.id] < (it.updatedAt || 0)) delete deleted[it.id];
    dedupeDeadlineLists(out);
    const res = normalize(JSON.parse(JSON.stringify(out)));
    res.sync = Object.assign({}, local.sync); // eigene Kopie: der lebende Stand behält seinen Merkzettel (sonst würden später Eingegangenes und Lokales verwechselt)
    rehash(res);
    return res;
  }
  /** Der Inhalt, der in die Datei im Netz geschrieben wird (ohne lokalen Sync-Stand und ohne gerätespezifische Einstellungen). */
  function uploadText(state) {
    const o = { version: 2, app: APP, projects: state.projects, lists: state.lists, todos: state.todos, recurs: state.recurs, minutes: state.minutes, learn: state.learn || [], vacations: state.vacations || [], bin: state.bin || [], deleted: state.deleted };
    return JSON.stringify(o);
  }


  // ---------- Mitschriften: verlustfreies Zusammenführen ----------
  const normText = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  function fmtStamp(ms) {
    const d = new Date(ms || Date.now());
    const p2 = (n) => String(n).padStart(2, '0');
    return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  /**
   * Zwei Fassungen derselben Mitschrift zusammenführen, ohne Text zu verlieren:
   * Die jüngere gewinnt; enthält sie den Text der älteren nicht, wird dieser als „andere Fassung“ angehängt
   * (ist die ältere eine Obermenge der jüngeren, zählt die ältere als vollständiger Text). Fragen werden vereinigt.
   */
  function mergeMinutes(a, b, now) {
    if (!a) return b;
    if (!b) return a;
    const [win, lose] = (b.updatedAt || 0) > (a.updatedAt || 0) ? [b, a] : [a, b];
    const out = Object.assign({}, win);
    const wb = normText(win.body), lb = normText(lose.body);
    let changed = false;
    if (lb && lb !== wb && !wb.includes(lb)) {
      if (lb.includes(wb)) out.body = lose.body; // die „ältere“ ist die vollständigere (Uhren der Geräte weichen ab)
      else out.body = String(win.body || '').replace(/\s+$/, '') + '\n\n— andere Fassung (zusammengeführt ' + fmtStamp(now) + ') —\n' + String(lose.body || '').replace(/^\s+/, '');
      changed = true;
    }
    const qs = [...(win.questions || [])];
    for (const q of lose.questions || []) if (!qs.some((x) => x.id === q.id || normText(x.text) === normText(q.text))) { qs.push(q); changed = true; }
    if (qs.length) out.questions = qs;
    if (!normText(out.title) && normText(lose.title)) { out.title = lose.title; changed = true; }
    if (changed) out.updatedAt = Math.max(win.updatedAt || 0, lose.updatedAt || 0, now || 0) + 1;
    return out;
  }
  const minuteSig = (m) => JSON.stringify([m.title || '', m.date || '', m.start || '', m.end || '', m.participants || [], m.body || '', m.questions || []]);
  /**
   * Journal (jüngste Stände je Mitschrift von diesem Gerät) mit dem Bestand abgleichen.
   * Fehlt eine Mitschrift im Bestand, kommt sie zurück – außer sie wurde absichtlich gelöscht (Journal-Kennzeichen,
   * oder Löschvermerk jünger als die letzte Eingabe). Ist die Journal-Fassung jünger, ersetzt sie den Bestand; ist der Bestand
   * jünger, aber ohne den Journaltext, wird dieser angehängt. Liefert {restored:[Titel], merged:[Titel]}.
   */
  function reconcileJournal(state, entries, now) {
    const res = { restored: [], merged: [] };
    const projectIds = new Set(state.projects.map((p) => p.id));
    for (const e of entries || []) {
      if (!e || typeof e.id !== 'string') continue;
      const m = state.minutes.find((x) => x.id === e.id);
      const tomb = state.deleted[e.id] || 0;
      const title = normText(e.title) || 'ohne Titel';
      const fromJournal = () => ({ id: e.id, projectId: projectIds.has(e.projectId) ? e.projectId : (state.projects[0] && state.projects[0].id), title: e.title || '', date: e.date || todayISO(), start: e.start || '', end: e.end || '',
        participants: cleanPeople(e.participants), body: String(e.body || ''), questions: cleanQuestions(e.questions), updatedAt: e.at || now });
      if (!m) {
        if (e.deleted || tomb >= (e.at || 0) || (!normText(e.body) && !normText(e.title))) continue;
        const nm = fromJournal();
        if (!nm.projectId) continue;
        if (!nm.questions.length) delete nm.questions;
        nm.updatedAt = Math.max(e.at || 0, tomb + 1, now || 0);
        state.minutes.push(nm);
        delete state.deleted[e.id];
        res.restored.push(title);
        continue;
      }
      if (e.deleted) continue;
      const j = fromJournal();
      if (!j.questions.length) delete j.questions;
      if (minuteSig(j) === minuteSig(m)) continue;
      if ((e.at || 0) > (m.updatedAt || 0)) {
        Object.assign(m, { title: j.title, date: j.date, start: j.start, end: j.end, participants: j.participants, body: j.body });
        if (j.questions) m.questions = j.questions; else delete m.questions;
        m.updatedAt = Math.max(e.at, now || 0);
        res.merged.push(title);
      } else {
        const merged = mergeMinutes(m, Object.assign(j, { updatedAt: e.at || 0 }), now);
        if (minuteSig(merged) !== minuteSig(m)) { Object.assign(m, merged); res.merged.push(title); }
      }
    }
    return res;
  }

  // ---------- Aufgaben aus Mitschriften ----------
  // Eine übernommene Zeile bekommt am Ende die Marke ⟦T:schlüssel⟧; in „Lesen“ erscheint dafür ein Aufgaben-Schild.
  const MARK_RE = /\s*⟦T:([0-9a-z]{6,12})⟧/g;
  const taskKey = (id) => String(id).replace(/[^0-9a-z]/gi, '').toLowerCase().slice(0, 10);
  const stripTaskMarks = (text) => String(text || '').replace(MARK_RE, '');
  /** Zerlegt Text in [{text}|{mark}] – die Marken stehen für verknüpfte Aufgaben. */
  function splitTaskMarks(text) {
    const s = String(text || '');
    const parts = [];
    let last = 0;
    s.replace(MARK_RE, (m, k, i) => { if (i > last) parts.push({ text: s.slice(last, i) }); parts.push({ mark: k }); last = i + m.length; return m; });
    if (last < s.length) parts.push({ text: s.slice(last) });
    return parts;
  }

  // ---------- Mitschriften ----------
  /** Teilnehmer: Liste aus {name, org}; alte Texte („A, B“) werden zerlegt. */
  function cleanPeople(v) {
    let arr = [];
    if (typeof v === 'string') arr = v.split(/[,;\n]/).map((n) => ({ name: n, org: '' }));
    else if (Array.isArray(v)) arr = v;
    const out = [];
    for (const x of arr) {
      if (!x || typeof x !== 'object') continue;
      const name = typeof x.name === 'string' ? x.name.trim().slice(0, 120) : '';
      const org = typeof x.org === 'string' ? x.org.trim().slice(0, 160) : '';
      if (name || org) out.push({ name, org });
      if (out.length >= 80) break;
    }
    return out;
  }
  function cleanTime(v) {
    return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
  }
  /** Mitschriften eines Projekts, neueste Besprechung zuerst. */
  function minutesOf(state, projectId) {
    return state.minutes.filter((m) => m.projectId === projectId)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.start || '').localeCompare(a.start || '')) || (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  /**
   * Text einer Mitschrift in Blöcke zerlegen. Unterstützt: # / ## / ### Überschriften, "- " Aufzählung,
   * "1. " Nummerierung, "- [ ]" / "- [x]" Checkliste, "---" Trennlinie, sonst Absätze. Inline-Auszeichnung via tokenize().
   */
  function parseBlocks(text) {
    const blocks = [];
    let cur = null;
    const flush = () => { cur = null; };
    for (const raw of String(text || '').split('\n')) {
      const line = raw.replace(/\s+$/, '');
      let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { blocks.push({ t: 'h', level: m[1].length, text: m[2] }); flush(); continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push({ t: 'hr' }); flush(); continue; }
      if ((m = /^\s*[-*•]\s+\[( |x|X)\]\s+(.*)$/.exec(line))) {
        if (!cur || cur.t !== 'ul') { cur = { t: 'ul', items: [] }; blocks.push(cur); }
        cur.items.push({ text: m[2], task: m[1] !== ' ' });
        continue;
      }
      if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) {
        if (!cur || cur.t !== 'ul') { cur = { t: 'ul', items: [] }; blocks.push(cur); }
        cur.items.push({ text: m[1], task: null });
        continue;
      }
      if ((m = /^\s*(\d+)[.)]\s+(.*)$/.exec(line))) {
        if (!cur || cur.t !== 'ol') { cur = { t: 'ol', items: [], start: Number(m[1]) }; blocks.push(cur); }
        cur.items.push({ text: m[2], task: null });
        continue;
      }
      if (cur && cur.t === 'p') cur.text += '\n' + line;
      else { cur = { t: 'p', text: line }; blocks.push(cur); }
    }
    return blocks;
  }

  // ---------- Sortierung ----------
  const byOrder = (a, b) => a.order - b.order;

  /** IDs archivierter Projekte – ihre Aufgaben erscheinen weder im Kalender noch in Suche und „Erledigt“. */
  function archivedIds(state) { return new Set(state.projects.filter((p) => p.archived || p.trashed).map((p) => p.id)); }
  /** Tagesreihenfolge: Fristen, Priorisierte, geplante Aufgaben, Nachfassen, interne Aufgaben. */
  function dayRank(state, intern) {
    const dl = deadlineListIds(state), fl = followListIds(state);
    intern = intern || internalIds(state);
    return (t) => (t.listId && dl.has(t.listId) ? 0 : t.prio ? 1 : t.listId && fl.has(t.listId) ? 3 : intern.has(t.projectId) ? 4 : 2);
  }
  function todosOnDate(state, iso, today) {
    const arch = archivedIds(state);
    const intern = internalIds(state);
    const rank = dayRank(state, intern);
    return state.todos.filter((t) => t.date === iso && showOpen(t, today) && !arch.has(t.projectId)).sort((a, b) => doneLast(a, b) || (rank(a) - rank(b)) || a.order - b.order);
  }
  function internalIds(state) { return new Set(state.projects.filter((p) => p.internal).map((p) => p.id)); }
  function todosInList(state, listId, today) {
    return state.todos.filter((t) => !t.date && t.listId === listId && showOpen(t, today)).sort((a, b) => doneLast(a, b) || byOrder(a, b));
  }
  /** Alle erledigten Aufgaben, zuletzt abgehakte zuerst. Ohne Zeitstempel (Altdaten) ganz unten. */
  function doneTodos(state) {
    const arch = archivedIds(state);
    return state.todos
      .filter((t) => t.done && !arch.has(t.projectId))
      .sort((a, b) => {
        const x = a.doneAt || '', y = b.doneAt || '';
        return x < y ? 1 : x > y ? -1 : a.text < b.text ? -1 : 1;
      });
  }
  /** Offene Aufgaben eines Projekts: datierte und die in seinen Listen. */
  function openCountForProject(state, projectId) {
    const listIds = new Set(state.lists.filter((l) => l.projectId === projectId).map((l) => l.id));
    return state.todos.filter((t) => !t.done && (t.projectId === projectId || (t.listId && listIds.has(t.listId)))).length;
  }
  /** Verschiebt eine Unteraufgabe auf die Position index (ohne die Unteraufgabe selbst gezählt). */
  function reorderSubtasks(todo, id, index) {
    const subs = todo.subtasks || [];
    const from = subs.findIndex((x) => x.id === id);
    if (from < 0) return false;
    const [item] = subs.splice(from, 1);
    subs.splice(Math.max(0, Math.min(index, subs.length)), 0, item);
    return true;
  }
  /** Montag der Woche von iso. */
  function weekStart(iso) { return addDays(iso, -((parseISO(iso).getDay() + 6) % 7)); }
  /** Kürzel-Vorschlag aus dem Projektnamen (max. 5 Zeichen, Großbuchstaben). */
  function deriveCode(name) {
    const words = String(name).split(/[^0-9A-Za-zÄÖÜäöüß]+/).filter(Boolean);
    if (!words.length) return 'PRJ';
    const code = words.length > 1 ? words.map((w) => w[0]).join('') : words[0];
    return code.slice(0, words.length > 1 ? 5 : 4).toUpperCase();
  }
  const cleanCode = (c) => (typeof c === 'string' ? c.replace(/\s+/g, '').slice(0, 10) : '');

  function nextOrder(state, iso) {
    const list = state.todos.filter((t) => t.date === iso);
    return list.length ? Math.max(...list.map((t) => t.order)) + 1 : 1;
  }
  function nextOrderInList(state, listId) {
    const list = state.todos.filter((t) => !t.date && t.listId === listId);
    return list.length ? Math.max(...list.map((t) => t.order)) + 1 : 1;
  }
  function listsOf(state, projectId) {
    return state.lists.filter((l) => l.projectId === projectId).sort(byOrder);
  }
  /** Alle offenen, datierten Aufgaben eines Projekts, nach Datum sortiert ("Geplant"). */
  function plannedForProject(state, projectId, today) {
    return state.todos
      .filter((t) => t.projectId === projectId && t.date && showOpen(t, today) && !isDeadline(state, t) && !isFollow(state, t))
      .sort((a, b) => doneLast(a, b) || (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  }

  /**
   * Offene Aufgaben aus der Vergangenheit rutschen auf `today`.
   * Sie landen oben, die ältesten ganz oben. Gibt die Anzahl verschobener Aufgaben zurück.
   * Erledigte, undatierte (Listen) und wiederkehrende Aufgaben bleiben unangetastet
   * (Wiederholungen würden sich sonst Tag für Tag stapeln).
   */
  function rollover(state, today) {
    // Offene Aufgaben rutschen auf den nächsten Arbeitstag: an Arbeitstagen auf heute, an freien Tagen (z. B. Freitag bei
    // einer Mo–Do-Woche oder am Wochenende) auf den nächsten Arbeitstag. Nichts bleibt zurück.
    const target = availableFrom(state, today); // Urlaubstage sind blockiert: Übertrag springt auf den ersten Tag danach
    const arch = archivedIds(state);
    // Überfällig: Datum vor heute – oder eine bereits übertragene Aufgabe (origDate), die auf einem freien Tag vor dem Ziel liegt
    // (z. B. nach Änderung der Arbeitswoche); bewusst auf einen freien Tag gelegte Aufgaben bleiben dort bis zum Folgetag.
    const late = state.todos
      .filter((t) => !t.done && !t.recurId && t.date && (t.date < today || (t.origDate && t.date < target && (isWeekend(t.date) || vacationOn(state, t.date)))) && !isDeadline(state, t) && !arch.has(t.projectId))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
    if (!late.length) return 0;
    const existing = state.todos.filter((t) => t.date === target && !late.includes(t));
    let top = existing.length ? Math.min(...existing.map((t) => t.order)) : 1;
    for (let i = late.length - 1; i >= 0; i--) {
      const t = late[i];
      if (!t.origDate) t.origDate = t.date;
      t.date = target;
      top -= 1;
      t.order = top;
      // Der Übertrag ist kein Bearbeiten: Merkzettel mitführen, damit `touch` keinen neuen
      // Zeitstempel vergibt. Sonst gewinnt ein tagelang offenes Gerät beim Abgleich gegen
      // ein „Erledigt“ von einem anderen Gerät – erledigte Aufgaben tauchten wieder auf.
      if (state.sync && state.sync.hashes && t.id in state.sync.hashes) state.sync.hashes[t.id] = hashItem(t);
    }
    return late.length;
  }

  function orderForIndex(sortedList, index) {
    const before = index > 0 ? sortedList[index - 1].order : null;
    const after = index < sortedList.length ? sortedList[index].order : null;
    if (before === null && after === null) return 1;
    if (before === null) return after - 1;
    if (after === null) return before + 1;
    return (before + after) / 2;
  }

  /** Verschiebt eine Aufgabe auf einen Tag an eine Position (Index ohne die Aufgabe selbst). */
  function moveTodo(state, id, iso, index) {
    const t = state.todos.find((x) => x.id === id);
    if (!t) return false;
    const list = todosOnDate(state, iso).filter((x) => x.id !== id);
    const i = index == null ? list.length : Math.max(0, Math.min(index, list.length));
    // Priorisierte stehen immer oben: die Reihenfolge wird nur innerhalb der eigenen Gruppe bestimmt.
    const tier = dayRank(state);
    const group = list.filter((x) => tier(x) === tier(t));
    t.order = orderForIndex(group, list.slice(0, i).filter((x) => tier(x) === tier(t)).length);
    if (t.date !== iso) delete t.origDate;
    t.date = iso;
    return true;
  }

  /** Legt eine Aufgabe in eine Liste (ohne Datum). Das Projekt der Liste wird übernommen. */
  function moveToList(state, id, listId, index) {
    const t = state.todos.find((x) => x.id === id);
    const l = state.lists.find((x) => x.id === listId);
    if (!t || !l) return false;
    const items = todosInList(state, listId).filter((x) => x.id !== id);
    const i = index == null ? items.length : Math.max(0, Math.min(index, items.length));
    t.order = orderForIndex(items, i);
    t.date = null;
    t.listId = listId;
    t.projectId = l.projectId;
    delete t.origDate;
    return true;
  }

  /** Ordnet eine Liste innerhalb ihres Projekts neu ein (Index ohne die Liste selbst). */
  function reorderLists(state, listId, index) {
    const l = state.lists.find((x) => x.id === listId);
    if (!l) return false;
    const others = listsOf(state, l.projectId).filter((x) => x.id !== listId);
    const i = Math.max(0, Math.min(index, others.length));
    l.order = orderForIndex(others, i);
    return true;
  }

  // ---------- Wiederholungen ----------
  function occursOn(rule, iso) {
    if (iso < rule.start) return false;
    if (rule.until && iso > rule.until) return false;
    const n = Math.max(1, rule.interval || 1);
    const s = parseISO(rule.start);
    const d = parseISO(iso);
    const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    switch (rule.freq) {
      case 'daily': return daysBetween(rule.start, iso) % n === 0;
      case 'weekdays': return d.getDay() >= 1 && d.getDay() <= 5;
      case 'weekly': return d.getDay() === s.getDay() && (daysBetween(rule.start, iso) / 7) % n === 0;
      case 'monthly': {
        const months = (d.getFullYear() - s.getFullYear()) * 12 + d.getMonth() - s.getMonth();
        return months % n === 0 && d.getDate() === Math.min(s.getDate(), dim);
      }
      case 'yearly': {
        const years = d.getFullYear() - s.getFullYear();
        return years % n === 0 && d.getMonth() === s.getMonth() && d.getDate() === Math.min(s.getDate(), dim);
      }
      default: return false;
    }
  }

  /** Erzeugt echte Aufgaben für alle Wiederholungstermine bis einschließlich heute. */
  function materialize(state, today) {
    let created = 0;
    const floor = addDays(today, -400); // sehr alte Serien nicht rückwirkend füllen
    const arch = archivedIds(state);
    for (const r of state.recurs) {
      if (arch.has(r.projectId)) continue;
      let d = r.through ? addDays(r.through, 1) : r.start;
      if (d < floor) d = floor;
      for (; d <= today; d = addDays(d, 1)) {
        if (!occursOn(r, d)) continue;
        if (state.todos.some((t) => t.recurId === r.id && t.date === d)) continue;
        const t = {
          id: uid(), text: r.text, date: d, listId: null, projectId: r.projectId || null,
          done: false, order: nextOrder(state, d), recurId: r.id,
        };
        if (r.prio) t.prio = true;
        if (r.notes) t.notes = r.notes;
        if (r.subtasks && r.subtasks.length) t.subtasks = r.subtasks.map((x) => ({ id: uid(), text: x.text, done: false }));
        state.todos.push(t);
        created++;
      }
      if (!r.through || r.through < today) r.through = today;
    }
    return created;
  }

  /** Noch nicht erzeugte Wiederholungen an einem zukünftigen Tag (blass dargestellt). */
  function virtualOn(state, iso, today) {
    if (iso <= today) return [];
    const arch = archivedIds(state);
    return state.recurs.filter((r) => !arch.has(r.projectId) && occursOn(r, iso) && !state.todos.some((t) => t.recurId === r.id && t.date === iso));
  }

  // ---------- Suche ----------
  function search(state, query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const arch = archivedIds(state);
    return state.todos
      .filter((t) => !arch.has(t.projectId) && (t.text.toLowerCase().includes(q)
        || (t.notes || '').toLowerCase().includes(q)
        || (t.subtasks || []).some((x) => x.text.toLowerCase().includes(q))))
      .sort((a, b) => (a.done - b.done) || ((a.date || '9999') < (b.date || '9999') ? -1 : 1))
      .slice(0, 60);
  }

  /**
   * Vorbereitungsaufgaben zu Fristen pflegen: Frist mit `prep: n` → eine Aufgabe „Vorbereiten: …“ n Arbeitstage vorher
   * (nicht vor heute). Ändert sich die Frist, wandert die Vorbereitung mit; ist die Frist weg, erledigt oder ohne Vorlauf,
   * verschwindet eine noch offene Vorbereitung. Liefert die Zahl der Änderungen.
   */
  function syncPreps(state, today, now) {
    let n = 0;
    const dl = deadlineListIds(state);
    const byFor = new Map(state.todos.filter((t) => t.prepFor).map((t) => [t.prepFor, t]));
    for (const f of state.todos) {
      if (!(f.prep > 0) || f.done || !f.date || !f.listId || !dl.has(f.listId)) continue;
      let d = f.date;
      for (let i = 0; i < f.prep; i++) d = stepWorkday(d, -1);
      if (d < today) d = today > f.date ? f.date : today;
      const text = 'Vorbereiten: ' + f.text;
      const notes = 'Vorbereitung für die Frist am ' + f.date.split('-').reverse().join('.') + '.';
      const p = byFor.get(f.id);
      if (!p) {
        state.todos.push({ id: uid(), text, date: d, listId: null, projectId: f.projectId, done: false, order: nextOrder(state, d), prepFor: f.id, notes });
        n++;
      } else if (!p.done && (p.date !== d || p.text !== text || p.projectId !== f.projectId || p.notes !== notes)) {
        // Datum nur nachführen, solange die Vorbereitung nicht von Hand verschoben/übertragen wurde
        if (!p.origDate) p.date = d;
        p.text = text; p.projectId = f.projectId; p.notes = notes; n++;
      }
    }
    const fristen = new Map(state.todos.map((t) => [t.id, t]));
    const before = state.todos.length;
    state.todos = state.todos.filter((t) => {
      if (!t.prepFor || t.done) return true;
      const f = fristen.get(t.prepFor);
      return !!(f && !f.done && f.prep > 0 && f.listId && dl.has(f.listId));
    });
    return n + (before - state.todos.length);
  }

  /**
   * Suche mit Filtern. f = {projectId?, kind?: ''|'frist'|'follow'|'prio'|'minute', status?: 'open'|'all'|'done', from?, to?}.
   * Liefert {todos, minutes}. Ohne Suchbegriff wird nur gefiltert (sofern ein Filter gesetzt ist).
   */
  function searchFiltered(state, query, f) {
    f = f || {};
    const q = String(query || '').trim().toLowerCase();
    const filtered = !!(f.projectId || f.kind || (f.status && f.status !== 'open') || f.from || f.to);
    if (!q && !filtered) return { todos: [], minutes: [] };
    const arch = archivedIds(state);
    const dl = deadlineListIds(state), fl = followListIds(state);
    const has = (v) => !q || String(v || '').toLowerCase().includes(q);
    const inRange = (d) => (!f.from || (d && d >= f.from)) && (!f.to || (d && d <= f.to));
    const todos = f.kind === 'minute' ? [] : state.todos.filter((t) => {
      if (arch.has(t.projectId)) return false;
      if (f.projectId && t.projectId !== f.projectId) return false;
      const st = f.status || 'open';
      if (st === 'open' && t.done) return false;
      if (st === 'done' && !t.done) return false;
      if (f.kind === 'frist' && !(t.listId && dl.has(t.listId))) return false;
      if (f.kind === 'follow' && !(t.listId && fl.has(t.listId))) return false;
      if (f.kind === 'prio' && !t.prio) return false;
      if ((f.from || f.to) && !inRange(t.date)) return false;
      return has(t.text) || has(t.notes) || (t.subtasks || []).some((x) => has(x.text));
    }).sort((a, b) => (a.done - b.done) || ((a.date || '9999') < (b.date || '9999') ? -1 : 1)).slice(0, 150);
    const minutes = f.kind && f.kind !== 'minute' ? [] : state.minutes.filter((m) => {
      if (arch.has(m.projectId)) return false;
      if (f.projectId && m.projectId !== f.projectId) return false;
      if ((f.from || f.to) && !inRange(m.date)) return false;
      return has(m.title) || has(m.body) || (m.participants || []).some((x) => has(x.name) || has(x.org)) || (m.questions || []).some((x) => has(x.text));
    }).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 60);
    return { todos, minutes };
  }

  /** Suche im Archiv: archivierte Projekte (Name, Kürzel, Sachstand), ihre Aufgaben (auch erledigte) und Mitschriften. */
  function searchArchive(state, query) {
    const q = String(query || '').trim().toLowerCase();
    const arch = state.projects.filter((p) => p.archived && !p.trashed);
    const ids = new Set(arch.map((p) => p.id));
    const has = (v) => String(v || '').toLowerCase().includes(q);
    if (!q) return { projects: arch, todos: [], minutes: [] };
    return {
      projects: arch.filter((p) => has(p.name) || has(p.code) || has(p.status)),
      todos: state.todos.filter((t) => ids.has(t.projectId) && (has(t.text) || has(t.notes) || (t.subtasks || []).some((x) => has(x.text))))
        .sort((a, b) => (a.done - b.done) || ((a.date || '9999') < (b.date || '9999') ? -1 : 1)).slice(0, 100),
      minutes: state.minutes.filter((m) => ids.has(m.projectId) && (has(m.title) || has(m.body) || m.participants.some((x) => has(x.name) || has(x.org)))).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 100),
    };
  }

  /** ISO-Kalenderwoche (Montag als Wochenbeginn, Woche 1 enthält den ersten Donnerstag). */
  function isoWeek(iso) {
    const d = parseISO(iso);
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() - ((t.getDay() + 6) % 7) + 3); // Donnerstag der Woche
    const jan4 = new Date(t.getFullYear(), 0, 4);
    const week = 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
    return { year: t.getFullYear(), week };
  }

  // ---------- Text: Überschriften, Auszeichnung, Schnelleingabe ----------
  const isHeading = (text) => /^#\s+\S/.test(text);
  const headingText = (text) => text.replace(/^#\s+/, '');

  /** Zerlegt Text in Abschnitte: text, bold, italic, link. Nur http(s) und mailto werden zu Links. */
  function tokenize(text) {
    const out = [];
    const re = /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/[^\s]+)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ t: 'text', text: text.slice(last, m.index) });
      if (m[1]) out.push({ t: 'link', text: m[1], href: m[2] });
      else if (m[3]) {
        let url = m[3];
        const trail = (url.match(/[.,;:!?)]+$/) || [''])[0];
        if (trail) url = url.slice(0, -trail.length);
        out.push({ t: 'link', text: url, href: url });
        if (trail) out.push({ t: 'text', text: trail });
      } else if (m[4]) out.push({ t: 'bold', text: m[4] });
      else out.push({ t: 'italic', text: m[5] });
      last = re.lastIndex;
    }
    if (last < text.length) out.push({ t: 'text', text: text.slice(last) });
    return out;
  }

  const WEEKDAYS = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
  const normName = (s) => s.toLowerCase().replace(/\s+/g, '');

  /**
   * Schnelleingabe: "Zahnarzt anrufen #Praxis @morgen"
   *  #Projekt – Projektname (Leerzeichen im Namen weglassen), nur wenn das Projekt existiert
   *  @heute, @morgen, @übermorgen, @mo … @so (nächster solcher Tag), @24.12. oder @24.12.2026
   */
  function parseInput(input, projects, todayIso) {
    let text = input;
    let projectId;
    let date;
    const tokens = input.match(/[#@][^\s#@]+/g) || [];
    for (const tok of tokens) {
      const body = tok.slice(1);
      if (tok[0] === '#') {
        const p = (projects || []).find((x) => normName(x.name) === normName(body));
        if (p && projectId === undefined) {
          projectId = p.id;
          text = text.replace(tok, '');
        }
      } else if (date === undefined) {
        const d = parseDateToken(body, todayIso);
        if (d) {
          date = d;
          text = text.replace(tok, '');
        }
      }
    }
    let prio = false;
    if (/^!+\s*\S/.test(text)) { prio = true; text = text.replace(/^!+\s*/, ''); }
    text = text.replace(/\s{2,}/g, ' ').trim();
    const out = { text };
    if (prio) out.prio = true;
    if (projectId !== undefined) out.projectId = projectId;
    if (date !== undefined) out.date = date;
    return out;
  }

  function parseDateToken(body, todayIso) {
    const b = body.toLowerCase();
    if (b === 'heute') return todayIso;
    if (b === 'morgen') return addDays(todayIso, 1);
    if (b === 'übermorgen' || b === 'uebermorgen') return addDays(todayIso, 2);
    if (b in WEEKDAYS) {
      const cur = parseISO(todayIso).getDay();
      let diff = (WEEKDAYS[b] - cur + 7) % 7;
      if (diff === 0) diff = 7;
      return addDays(todayIso, diff);
    }
    const m = b.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/);
    if (m) {
      const day = +m[1];
      const mon = +m[2];
      const now = parseISO(todayIso);
      let year = m[3] ? +m[3] : now.getFullYear();
      let d = new Date(year, mon - 1, day);
      if (d.getMonth() !== mon - 1 || d.getDate() !== day) return null;
      if (!m[3] && toISO(d) < todayIso) {
        year += 1;
        d = new Date(year, mon - 1, day);
        if (d.getMonth() !== mon - 1) return null;
      }
      return toISO(d);
    }
    return null;
  }


  // ---------- E-Mail-Text → Aufgabenvorschläge ----------
  const MAIL_VERB = /(liefer|send|übersend|übermittel|vorleg|\bleg\w* .*\bvor\b|einreich|übergeb|übergab|überreich|erstell|einarbeit|arbeit\w* .*\bein\b|prüf|abstimm|nachreich|zuarbeit|klär|anfrag|beauftrag|freigab|fertigstell|abgeben|schick|terminier|vereinbar|organisier|benötig|brauch|erwart|erhalt|mitteil|bestätig|zusend|aufstell|\bstell\w* .*\bauf\b|\bpass\w* .*\ban\b|anpass|überarbeit|ergänz|korrigier|rückmeld|zurückmeld|bereitstell|abschließ|durchführ|beantrag|vorbereit|bitte|bitten|nachfass|erinner|einplan|berücksichtig|vorlage|umsetz|\bsetz\w* .*\bum\b|einhalt|\bhalt\w* .*\bein\b|zurückzieh|\bzieh\w* .*\bzurück\b|verwend|entscheid)/i;
  const MAIL_SKIP = /(klarstellung|\bbetraf\b|bezog ich|halten wir fest|zur kenntnis|vielen dank|sehr geehrte|freundliche|hochachtung|bei rückfragen|mit besten|beste grüße|viele grüße|anbei finden|ist das korrekt|ziel ist|nehmen wir .*kenntnis|verfahren wir wie)/i;
  const MAIL_COND = /^(bei|wenn|falls|sollte|sofern|ab)\b/i;
  const MAIL_ASK = /\b(bitte|bitten|bittet|bitt)\b/i;
  // Wir warten auf etwas von der Gegenseite → Nachfassen (auch mit Datum)
  const MAIL_WAIT = /\b(benötigen wir|brauchen wir|erwarten wir|erhalten wir|bitten wir|bitte ich|teilen sie .*mit|wir bitten|sie erhalten|von ihnen|durch sie|ihrerseits|rückmeldung|freigabe durch|entscheidung)\b/i;
  const MAIL_DEADLINE = /(\bbis( spätestens)?( zum| zu| zur| Ende| einschließlich| auf| zu dem)?|spätestens|\bFrist\b|\bvor dem\b|fällig|\bwährend\b)\s*(am|zum|dem|den)?\s*$/i;
  const MAIL_ABBR = /^(z|b|u|d|a|ca|nr|abs|kap|bzw|ggf|inkl|vgl|usw|etc|hr|fr|dr|prof|st|tel|bsp|evtl|sog|zzgl|ggü)$/i;
  const MAIL_LABEL_STOP = /^(zunächst|ergänzend|außerdem|zudem|hinweis|bitte|vielen|wie|bei|mit|für|da|wenn|ob|dass|zu den|zur|zum|in|im|am|nach|vor|von|ziel)\b/i;
  // Füllwörter, die in einer Kurzfassung nichts beitragen
  const MAIL_FILLER = /\b(wie (in der vk|in der videokonferenz|besprochen|vereinbart|gewünscht|abgestimmt|angekündigt|zugesagt|üblich|bisher)( vereinbart| besprochen| abgestimmt)?|bereits|zunächst|nochmals|nochmal|hingegen|ergänzend|kurzfristige?n?|möglichst|gern|gerne|selbstverständlich|natürlich|hiermit|nun|daher|dann|auch|noch|jedoch|allerdings|grundsätzlich|entsprechend|umgehend|zeitnah|insgesamt|kurz|ebenfalls|wie folgt|im weiteren verfahren|in kürze|wie unten beschrieben|doch|also)\b/gi;
  const MAIL_SUBCLAUSE = /,\s*(da|weil|um|damit|sodass|so dass|wobei|sofern|sobald|falls|wenn|nachdem|bevor|obwohl|also|sie erhalten|wie)\b.*$/i;
  const MAIL_PARTICLES = 'ein|auf|an|vor|ab|zurück|um|nach|mit|fertig|bereit|durch|zu|aus|bei|weiter|fest|zusammen|frei|nachträglich';
  const MAIL_FEATURE_WORDS = /[a-zäöüß]{3,}/g;

  function mailSentences(line) {
    const out = [];
    let start = 0;
    const re = /([.!?])\s+(?=[A-ZÄÖÜ(„"“])/g;
    let m;
    while ((m = re.exec(line))) {
      const before = line.slice(start, m.index).split(/\s+/).pop();
      if (m[1] === '.' && MAIL_ABBR.test(before.replace(/[()„“"]/g, ''))) continue;
      out.push(line.slice(start, m.index + 1).trim());
      start = m.index + m[0].length;
    }
    const rest = line.slice(start).trim();
    if (rest) out.push(rest);
    return out;
  }
  function mailDates(text, today) {
    const found = [];
    const re = /(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2})(?!\d)|(?![\d]))/g;
    let m;
    while ((m = re.exec(text))) {
      const d = +m[1], mo = +m[2];
      if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      let y = m[3] ? +m[3] : +today.slice(0, 4);
      if (m[3] && m[3].length === 2) y += 2000;
      let iso = y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (!m[3] && iso < addDays(today, -30)) iso = (y + 1) + iso.slice(4);
      if (Number.isNaN(new Date(iso + 'T00:00:00').getTime()) || parseISO(iso).getDate() !== d) continue;
      found.push({ iso, start: m.index, end: m.index + m[0].length });
    }
    return found;
  }
  /** Partizip II → Infinitiv (geprüft → prüfen, eingearbeitet → einarbeiten, übersandt → übersenden). */
  function mailInfinitive(part) {
    const w = part.toLowerCase();
    const irregular = { übersandt: 'übersenden', gesandt: 'senden', versandt: 'versenden', zugesandt: 'zusenden', gegeben: 'geben', übergeben: 'übergeben', abgegeben: 'abgeben', vorgelegt: 'vorlegen', beschrieben: 'beschreiben', entschieden: 'entscheiden', erhalten: 'erhalten', bestätigt: 'bestätigen', beantragt: 'beantragen' };
    if (irregular[w]) return irregular[w];
    const m = /^((?:[a-zäöü]+)?)ge([a-zäöüß]+?)(t|en)$/.exec(w);
    if (!m) return null;
    const stem = m[2];
    return m[1] + stem + (/(er|el|e)$/.test(stem) ? 'n' : 'en');
  }
  const mailCap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
  function mailTidy(t) {
    return t.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/[,;:\s]+$/g, '').replace(/^[,;:\s]+/, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
  }
  /**
   * Kurzfassung eines Satzes als Aufgabenstichpunkt („Kanallängsschnitt … liefern“ statt „… liefern wir bereits bis zum …“).
   * Regelbasiert; `drop` sind gelernte Streichwörter (Kleinschreibung).
   */
  function mailSummary(sent, opts) {
    opts = opts || {};
    let t = ' ' + String(sent || '').replace(/\s+/g, ' ').trim() + ' ';
    const today = opts.today || todayISO();
    // Datumsangaben samt Vorwort entfernen
    t = t.replace(/\b(bis( spätestens)?( zum| zu| zur| ende| einschließlich| auf| zu dem)?|spätestens|am|zum|vor dem|ab( dem)?|seit( dem)?)\s+(\d{1,2}\.\s?\d{1,2}\.(\s?\d{2,4})?)/gi, ' ');
    t = t.replace(/\b(vom|am|seit)\s+\d{1,2}\.\s?\d{1,2}\.(\s?\d{2,4})?/gi, ' ');
    t = t.replace(/\d{1,2}\.\s?\d{1,2}\.(\s?\d{4})?(?!\d)/g, ' ');
    t = t.replace(/\b(in|ab|bis) kw\s?\d{1,2}\b/gi, ' ');
    t = t.replace(/\s+/g, ' ');
    // Klammern und Nebensätze (Begründungen) weg – sie bleiben in der Notiz erhalten
    t = t.replace(/\s*\([^)]*\)/g, ' ');
    t = t.replace(MAIL_SUBCLAUSE, '');
    t = t.replace(/^\s*(da|weil|nachdem|sobald|wenn|falls|sofern|obwohl|sollte|soweit)\b[^,]*,\s*/i, '');
    t = t.replace(/\s+/g, ' ').trim();
    t = t.replace(/[.!?]+\s*$/, '').trim();
    let m;
    let out = null;
    // „Bei einer Freigabe …“ → „Freigabe erhalten“
    if ((m = /^(bei|nach|mit) (einer|der|ihrer|einem|dem)? ?(freigabe|rückmeldung|zustimmung|entscheidung|bestätigung|beauftragung|antwort|stellungnahme|auftragserteilung|genehmigung)\b(.*)$/i.exec(t))) out = mailCap(m[3]) + (m[4] && m[4].trim().split(/\s+/).length <= 6 ? ' ' + m[4].trim() : '') + ' erhalten';
    // „Können/werden wir X verb“ → „X verb“
    else if ((m = /^(?:(.*?),?\s)?(können|werden|wollen|möchten|müssen|sollen|dürfen) wir (?:ihnen )?(.+?)\s+([a-zäöüß]+)$/i.exec(t))) out = m[3] + ' ' + m[4] + (m[1] && m[1].split(/\s+/).length <= 4 ? ' (' + m[1] + ')' : '');
    // „Bitte teilen Sie uns mit, ob …“ → „Klären: ob …“
    else if ((m = /^bitte (teilen|geben) sie (uns|mir)( bitte)? (mit|bescheid|an|bekannt),?\s*(.*)$/i.exec(t))) out = 'Klären: ' + m[5];
    else if ((m = /^bitte (senden|übersenden|übermitteln|schicken|stellen) sie (uns|mir)( bitte)? (.*?)( zur verfügung| zu| bereit)?$/i.exec(t))) out = m[4] + ' von der Gegenseite';
    else if ((m = /^bitte (.*?)\s+sie\b\s*(.*)$/i.exec(t))) out = mailCap(m[2] + ' ' + m[1]);
    // „Wir bitten X um Y“ → „Y von X“
    else if ((m = /^wir bitten (.+?) um (.+)$/i.exec(t))) out = m[2] + ' von ' + m[1];
    else if ((m = /^wir bitten um (.+)$/i.exec(t))) out = m[1] + ' von der Gegenseite';
    // „X bitte ich, Y zu tun“ → „Y tun (X)“
    else if ((m = /^(.+?) bitte ich,?\s+(.+?)\s+zu\s+([a-zäöüß]+)$/i.exec(t))) out = m[2] + ' ' + m[3] + ' (' + m[1].split(/\s+/).slice(0, 2).join(' ') + ')';
    // Passiv: „X werden geprüft und eingearbeitet“ → „X prüfen und einarbeiten“
    else if ((m = /^(.+?) (werden|wird|wurden|wurde) (.+)$/i.exec(t)) && /(ge\w+(t|en)|\w+(iert))\b/.test(m[3])) {
      const verbs = [];
      const rest = m[3].replace(/\b((?:[a-zäöü]+)?ge[a-zäöüß]+(?:t|en)|[a-zäöüß]+iert)\b/gi, (w) => { const inf = mailInfinitive(w) || w; verbs.push(inf); return ''; }).replace(/\bund\b\s*$/, '').replace(/^\s*(und|sowie)\b/, '');
      out = m[1] + ' ' + mailTidy(rest) + ' ' + verbs.join(' und ');
    }
    // „Für X benötigen wir Y“ → „Y erhalten (für X)“
    else if ((m = /^(?:(für|zur|zum) (.+?) )?(benötigen|brauchen|erwarten) wir (.+)$/i.exec(t))) out = m[4] + ' erhalten';
    // „Die X verb wir (Ihnen) Y“ → „X Y verb“
    else if ((m = /^(.+?) ([a-zäöüß]+(?:en|n|t)) wir\b\s*(?:ihnen |hessen mobil |ihnen allen )?(.*)$/i.exec(t)) && !/^(wir|die ergebnisse)$/i.test(m[1])) {
      let obj = m[1], verb = m[2].toLowerCase(), rest = m[3];
      const pm = new RegExp('\\b(' + MAIL_PARTICLES + ')$', 'i').exec(rest);
      if (pm) { verb = pm[1].toLowerCase() + verb; rest = rest.slice(0, pm.index); }
      out = obj + ' ' + rest + ' ' + verb;
    }
    // „verb wir (Ihnen) X“ (Satz beginnt mit Verb oder Umstandsangabe) → „X verb“
    else if ((m = /^(?:(.*?),?\s)?([a-zäöüß]+(?:en|n)) wir\b\s*(?:ihnen |hessen mobil )?(.*)$/i.exec(t)) && m[2].length > 3) {
      let verb = m[2].toLowerCase(), rest = m[3], lead = m[1] || '';
      const pm = new RegExp('\\b(' + MAIL_PARTICLES + ')$', 'i').exec(rest);
      if (pm) { verb = pm[1].toLowerCase() + verb; rest = rest.slice(0, pm.index); }
      out = rest + ' ' + verb + (lead && lead.split(/\s+/).length <= 5 ? ' (' + lead.replace(/^(wie|bei|für|zur|zum|nach)\s+/i, '') + ')' : '');
    }
    // „Wir verb X“ → „X verb“
    else if ((m = /^wir (\w+(?:en|n)) (.*)$/i.exec(t))) {
      let verb = m[1].toLowerCase(), rest = m[2];
      const pm = new RegExp('\\b(' + MAIL_PARTICLES + ')$', 'i').exec(rest);
      if (pm) { verb = pm[1].toLowerCase() + verb; rest = rest.slice(0, pm.index); }
      out = rest + ' ' + verb;
    }
    if (!out) out = t;
    out = ' ' + out + ' ';
    out = out.replace(MAIL_FILLER, ' ');
    // Gelernte Streichwörter
    if (opts.drop && opts.drop.length) {
      const re = new RegExp('\\b(' + opts.drop.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'gi');
      out = out.replace(re, ' ');
    }
    out = mailTidy(out);
    out = out.replace(/^(die|der|das|den|dem|des|eine|einen|einem|einer|ein|unsere|unseren|unser|unserem|unserer|ihre|ihren|ihrem|ihrer|diese|diesen|diesem|dieser|dieses)\s+/i, '');
    out = out.replace(/\s+(und|sowie|oder)$/i, '').replace(/^(und|sowie|oder)\s+/i, '');
    out = mailTidy(out);
    if (out.length > 120) {
      const cut = out.slice(0, 118);
      out = cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)) + '…';
    }
    return mailCap(out);
  }

  // ---------- Lernen aus Korrekturen ----------
  /** Merkmale eines Satzes für die Einordnung (Wortstämme, kurz, plus Signale). */
  function mailFeatures(sent, flags) {
    flags = flags || {};
    const f = new Set();
    const words = String(sent || '').toLowerCase().match(MAIL_FEATURE_WORDS) || [];
    for (const w of words) f.add('w:' + w.slice(0, 6));
    if (flags.date) f.add('#date');
    if (flags.deadlineWord) f.add('#bis');
    if (MAIL_ASK.test(sent)) f.add('#bitte');
    if (MAIL_WAIT.test(sent)) f.add('#wait');
    if (/\bwir\b/i.test(sent)) f.add('#wir');
    if (/\bsie\b/i.test(sent)) f.add('#sie');
    if (MAIL_COND.test(sent.trim())) f.add('#cond');
    if (/\b(werden|wird) \w+/i.test(sent)) f.add('#passiv');
    return [...f];
  }
  const MAIL_KINDS = ['frist', 'termin', 'offen', 'nachfassen'];
  /**
   * Ein kleines, naives Bayes-Modell aus den bestätigten Zeilen (state.learn).
   * Vorhersage: Art und ob die Zeile angelegt wird. Regeln dienen als Vorwissen,
   * das mit wachsender Zahl ähnlicher Beispiele zurücktritt. Zusätzlich gelernt:
   * Streichwörter (aus Kürzungen des Textes), ob das Präfix „Label:“ bleibt,
   * und wörtliche Übernahmen bei wiederkehrenden Sätzen.
   */
  function mailModel(examples) {
    const ex = (examples || []).filter((e) => e && e.kind === 'mail' && typeof e.src === 'string');
    const kindCount = {}, incCount = { 1: 0, 0: 0 };
    const fk = {}, fi = {};
    const vocab = new Set();
    const dropStat = {};
    let prefixKept = 0, prefixDropped = 0;
    const exact = new Map();
    for (const e of ex) {
      const feats = e.f && e.f.length ? e.f : mailFeatures(e.src, { date: !!e.date, deadlineWord: e.k === 'frist' });
      const k = MAIL_KINDS.includes(e.k) ? e.k : 'offen';
      const inc = e.inc === false ? 0 : 1;
      kindCount[k] = (kindCount[k] || 0) + 1;
      incCount[inc]++;
      for (const f of feats) {
        vocab.add(f);
        fk[f] = fk[f] || {}; fk[f][k] = (fk[f][k] || 0) + 1;
        fi[f] = fi[f] || { 1: 0, 0: 0 }; fi[f][inc]++;
      }
      if (typeof e.text === 'string' && typeof e.sug === 'string' && inc) {
        const final = new Set((e.text.toLowerCase().match(MAIL_FEATURE_WORDS) || []));
        for (const w of (e.sug.toLowerCase().match(MAIL_FEATURE_WORDS) || [])) {
          dropStat[w] = dropStat[w] || { d: 0, k: 0 };
          if (final.has(w)) dropStat[w].k++; else dropStat[w].d++;
        }
        if (e.pre) { if (e.text.toLowerCase().startsWith(e.pre.toLowerCase())) prefixKept++; else prefixDropped++; }
      }
      exact.set(e.src.replace(/\s+/g, ' ').trim().toLowerCase(), { text: inc && e.text ? e.text : null, kind: k, include: !!inc });
    }
    const n = ex.length;
    const V = Math.max(1, vocab.size);
    const drop = Object.entries(dropStat).filter(([, s]) => s.d + s.k >= 2 && s.d / (s.d + s.k) >= 0.7).map(([w]) => w);
    const dropPrefix = prefixKept + prefixDropped >= 3 && prefixDropped / (prefixKept + prefixDropped) >= 0.7;
    function predictKind(feats, ruleKind) {
      if (n < 5) return { kind: ruleKind, learned: false };
      const scores = {};
      for (const k of MAIL_KINDS) {
        let s = Math.log(((kindCount[k] || 0) + 1) / (n + MAIL_KINDS.length));
        for (const f of feats) s += Math.log((((fk[f] || {})[k] || 0) + 0.5) / ((kindCount[k] || 0) + 0.5 * V));
        if (k === ruleKind) s += Math.log(1 + 40 / (n + 10)); // Vorwissen aus den Regeln, tritt mit vielen Beispielen zurück
        scores[k] = s;
      }
      const best = MAIL_KINDS.reduce((a, b) => (scores[b] > scores[a] ? b : a));
      return { kind: best, learned: best !== ruleKind };
    }
    function predictInclude(feats, ruleInc) {
      if (n < 5) return ruleInc;
      const sc = {};
      for (const inc of [1, 0]) {
        let s = Math.log((incCount[inc] + 1) / (n + 2));
        for (const f of feats) s += Math.log((((fi[f] || {})[inc] || 0) + 0.5) / (incCount[inc] + 0.5 * V));
        if ((inc === 1) === !!ruleInc) s += Math.log(1 + 40 / (n + 10));
        sc[inc] = s;
      }
      return sc[1] >= sc[0];
    }
    return { n, drop, dropPrefix, exact, predictKind, predictInclude };
  }
  /** Lernbeispiel aus einer bestätigten Zeile. `row` ist die Zeile nach den Änderungen des Nutzers, `sug` der ursprüngliche Vorschlag. */
  function mailExample(row, sug, now) {
    return {
      id: uid(), kind: 'mail', src: String(row.source || '').slice(0, 600), f: row.features || [],
      k: row.kind, inc: row.include !== false, date: row.date || null,
      text: String(row.text || '').slice(0, 300), sug: sug ? String(sug.text || '').slice(0, 300) : '', pre: row.prefix || '',
      sk: sug ? sug.kind : '', updatedAt: now,
    };
  }
  /**
   * Zerlegt einen E-Mail-Text in Vorschläge: Fristen („bis …“), Geplantes (Datum), Aufgaben ohne Datum
   * und Nachfassen (Bitten an die Gegenseite, Dinge, auf die wir warten).
   * Regelbasiert und ohne Netz; die Vorschläge werden vor dem Anlegen geprüft. Mit `model` (aus mailModel)
   * fließen die bisherigen Korrekturen ein.
   * Ergebnis: [{ text, date|null, kind, source, include, prefix, features, rule: {kind, include, text} }]
   */
  function parseMail(raw, today, model) {
    const rows = [];
    let heading = '';
    const lines = String(raw || '').replace(/\r/g, '').split('\n').map((x) => x.replace(/​/g, '').trim());
    for (let line of lines) {
      if (!line) continue;
      if (/^>/.test(line)) continue; // zitierte Mail
      const hm = /^\(?\d+[.)]\)?\s+(.{2,60})$/.exec(line);
      if (hm && !/[.!?:]$/.test(hm[1]) && !MAIL_VERB.test(hm[1])) { heading = hm[1].trim(); continue; }
      line = line.replace(/^[-–•*]\s+/, '');
      let label = '';
      const lm = /^([^:.]{2,40}):\s+(\S.*)$/.exec(line);
      if (lm && lm[1].split(/\s+/).length <= 4 && !MAIL_LABEL_STOP.test(lm[1]) && !/^\d/.test(lm[1])) { label = lm[1].trim(); line = lm[2]; }
      else if (/:$/.test(line)) continue;
      const prefix = label || heading;
      for (const sent of mailSentences(line)) {
        if (MAIL_SKIP.test(sent)) continue;
        const dates = mailDates(sent, today).map((d) => {
          const before = sent.slice(Math.max(0, d.start - 40), d.start);
          const dl = MAIL_DEADLINE.test(before);
          return Object.assign(d, { kind: dl ? 'frist' : (d.iso >= today ? 'termin' : 'ref') });
        });
        const usable = dates.filter((d) => d.kind !== 'ref');
        const askSent = MAIL_ASK.test(sent) || (MAIL_WAIT.test(sent) && !/\b(legen|liefern|senden|übersenden|übergeben|übermitteln|stellen|arbeiten) wir\b/i.test(sent));
        if (!usable.length && !MAIL_VERB.test(sent)) continue;
        const cond = (t) => MAIL_COND.test(t.replace(/^\s+/, ''));
        const MAIL_WAITWORD = /^(bei|nach|mit) (einer|der|ihrer|einem|dem)? ?(freigabe|rückmeldung|zustimmung|entscheidung|bestätigung|beauftragung|antwort|stellungnahme|auftragserteilung|genehmigung)\b/i;
        let carry = '';
        const push = (seg, d, cont) => {
          const waiting = MAIL_WAITWORD.test(seg.trim());
          const ask = askSent || waiting;
          const ruleKind = ask ? 'nachfassen' : d ? d.kind : 'offen';
          const feats = mailFeatures(seg, { date: !!d, deadlineWord: !!d && d.kind === 'frist' });
          const ruleInc = waiting || !cond(seg);
          const pre = prefix && !(model && model.dropPrefix) ? prefix + ': ' : '';
          const key = seg.replace(/\s+/g, ' ').trim().toLowerCase();
          let sum = mailSummary(seg, { today, drop: model ? model.drop : [] });
          // Folgeabschnitt eines Satzes mit mehreren Daten ohne eigenes Verb: Verb des ersten Abschnitts übernehmen
          if (cont && carry && !/\b(wir|sie)\b/i.test(seg) && !MAIL_VERB.test(seg)) sum = sum.replace(/^(.+?)(\s*\(.*\))?$/, '$1 ' + carry + '$2');
          if (!cont) { const vm = /\b([a-zäöüß]+(?:en|n))\s*(\(.*\))?$/i.exec(sum); carry = vm && !/^(und|von|den|dem|einen|einem)$/.test(vm[1]) ? vm[1] : ''; }
          const seen = model && model.exact.get(key);
          const summary = seen && seen.text ? seen.text : pre + sum;
          const pk = seen ? { kind: seen.kind, learned: seen.kind !== ruleKind } : model ? model.predictKind(feats, ruleKind) : { kind: ruleKind, learned: false };
          const inc = seen ? seen.include : model ? model.predictInclude(feats, ruleInc) : ruleInc;
          rows.push({ text: summary, date: d ? d.iso : null, kind: pk.kind, source: seg.trim(), include: inc, prefix: prefix ? prefix + ': ' : '', features: feats,
            rule: { kind: ruleKind, include: ruleInc, text: pre + mailSummary(seg, { today }) }, learned: !!seen || pk.learned || inc !== ruleInc });
        };
        if (usable.length <= 1) push(sent, usable[0], false);
        else {
          let from = 0;
          usable.forEach((d, i) => {
            const to = i === usable.length - 1 ? sent.length : d.end;
            let seg = sent.slice(from, to).replace(/^[,;\s]+/, '');
            seg = seg.replace(/^(und|sowie|oder)\s+/i, '');
            push(seg, d, i > 0);
            from = d.end;
          });
        }
      }
    }
    const seen = new Set();
    return rows.filter((r) => { const k = r.text + '|' + r.date; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  return {
    DAYS_VISIBLE, DEFAULT_ACCENT, FREQS,
    toISO, parseISO, addDays, daysBetween, todayISO, visibleDays, uid,
    emptyState, normalize, ensureDefaults, monthStart, addMonths, monthGrid, ensureDeadlineLists, ensureFollowLists, followOf, isFollow, dayRank, doneToday, syncPreps, searchFiltered, cleanQuestions, toBin, restoreFromBin, vacationOn, availableFrom, mergeMinutes, reconcileJournal, minuteSig, mailSummary, mailFeatures, mailModel, mailExample, MAIL_KINDS, touch, markChanged, revertChanges, restoreMissing, rehash, fingerprint, isPristine, merge, uploadText, hashItem, isDeadline, fristenOf, overdueFristen, daysForSpan, workdayFrom, stepWorkday, isWeekend, isoWeekday, setWorkdays, cleanWorkdays, DEFAULT_WORKDAYS, SPANS, doneTodos, openCountForProject, reorderSubtasks, weekStart, deriveCode, cleanCode, cleanSubs, subtaskProgress,
    todosOnDate, todosInList, listsOf, plannedForProject, nextOrder, nextOrderInList,
    rollover, orderForIndex, moveTodo, moveToList, reorderLists,
    occursOn, materialize, virtualOn, search,
    isHeading, headingText, tokenize, parseInput, minutesOf, parseBlocks, cleanTime, cleanPeople, archivedIds, internalIds, searchArchive, APP, taskKey, stripTaskMarks, splitTaskMarks, parseMail, isoWeek, reorderProjects, renumberProjects,
  };
});

