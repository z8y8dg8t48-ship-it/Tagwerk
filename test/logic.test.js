'use strict';
// Kern-Tests (der ursprüngliche Testsatz ging mit der Arbeitsumgebung verloren; hier die wichtigsten Prüfungen plus die neuen Funktionen).
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/logic.js');

test('normalize: Standardlisten, Fristen + Nachfassen je Projekt, idempotent', () => {
  const s = L.normalize(null);
  assert.ok(s.projects.length >= 1);
  const names = L.listsOf(s, s.projects[0].id).map((l) => l.name);
  assert.equal(names[0], 'Fristen');
  assert.ok(names.includes('Nachfassen'));
  const again = L.normalize(JSON.parse(JSON.stringify(s)));
  assert.equal(again.lists.length, s.lists.length);
});

test('merge: neuerer Stand gewinnt, Löschvermerke wirken, Mitschriften verlieren keinen Text', () => {
  const a = L.normalize(null);
  const pid = a.projects[0].id;
  a.todos.push({ id: 't1', text: 'alt', date: '2026-11-25', listId: null, projectId: pid, done: false, order: 1, updatedAt: 10 });
  a.minutes.push({ id: 'm1', projectId: pid, title: 'JF', date: '2026-11-25', start: '', end: '', participants: [], body: 'Punkt 1\nPunkt 2', updatedAt: 10 });
  const b = L.normalize(JSON.parse(JSON.stringify(a)));
  b.todos[0].text = 'neu'; b.todos[0].updatedAt = 20;
  b.minutes[0].body = 'Punkt 1\nPunkt 2\nPunkt 3 (anderes Gerät)'; b.minutes[0].updatedAt = 5; // älterer Stempel, aber mehr Text (Uhr geht nach)
  const m = L.merge(a, b);
  assert.equal(m.todos.find((t) => t.id === 't1').text, 'neu');
  assert.match(m.minutes[0].body, /Punkt 3/);
  // widersprüchliche Fassungen: beide bleiben erhalten
  const c = L.normalize(JSON.parse(JSON.stringify(a)));
  c.minutes[0].body = 'Ganz anderer Text'; c.minutes[0].updatedAt = 30;
  const m2 = L.merge(a, c);
  assert.match(m2.minutes[0].body, /^Ganz anderer Text/);
  assert.match(m2.minutes[0].body, /andere Fassung/);
  assert.match(m2.minutes[0].body, /Punkt 2/);
  // Zusammenführung läuft auf beiden Geräten auf dasselbe Ergebnis hinaus (kein erneutes Anhängen)
  const m3 = L.merge(c, m2);
  assert.equal((m3.minutes[0].body.match(/andere Fassung/g) || []).length, 1);
});

test('mergeMinutes: Fragen werden vereinigt, Titel ergänzt', () => {
  const a = { id: 'm', title: '', body: 'x', updatedAt: 2, questions: [{ id: 'q1', text: 'A?', done: false }] };
  const b = { id: 'm', title: 'Besprechung', body: 'x', updatedAt: 1, questions: [{ id: 'q2', text: 'B?', done: true }] };
  const r = L.mergeMinutes(a, b, 100);
  assert.equal(r.title, 'Besprechung');
  assert.deepEqual(r.questions.map((q) => q.id), ['q1', 'q2']);
});

test('reconcileJournal: fehlende Mitschrift kommt zurück, gelöschte nicht, jüngere Journalfassung ersetzt, ältere ergänzt', () => {
  const s = L.normalize(null);
  const pid = s.projects[0].id;
  s.minutes.push({ id: 'm1', projectId: pid, title: 'JF', date: '2026-11-25', start: '', end: '', participants: [], body: 'A', updatedAt: 100 });
  s.minutes.push({ id: 'm2', projectId: pid, title: 'Alt', date: '2026-11-25', start: '', end: '', participants: [], body: 'Bestand', updatedAt: 500 });
  s.deleted.m3 = 900;
  const entries = [
    { id: 'm1', projectId: pid, title: 'JF', date: '2026-11-25', body: 'A\nB (nur im Journal)', at: 200 },               // jünger → ersetzt
    { id: 'm2', projectId: pid, title: 'Alt', date: '2026-11-25', body: 'Journaltext', at: 300 },                         // älter → angehängt
    { id: 'm3', projectId: pid, title: 'Gelöscht', date: '2026-11-25', body: 'x', at: 800 },                              // Löschvermerk jünger → bleibt weg
    { id: 'm4', projectId: pid, title: 'Verloren', date: '2026-11-25', body: 'wichtig', at: 700 },                        // fehlt im Bestand → zurück
    { id: 'm5', projectId: pid, title: 'Absichtlich', date: '2026-11-25', body: 'x', at: 700, deleted: true },            // auf diesem Gerät gelöscht → bleibt weg
    { id: 'm6', projectId: pid, title: 'Nach Löschung bearbeitet', date: '2026-11-25', body: 'neu', at: 1000 },           // Löschvermerk älter als Eingabe → zurück
  ];
  s.deleted.m6 = 950;
  const res = L.reconcileJournal(s, entries, 2000);
  assert.deepEqual(res.restored.sort(), ['Nach Löschung bearbeitet', 'Verloren']);
  assert.deepEqual(res.merged.sort(), ['Alt', 'JF']);
  assert.equal(s.minutes.find((m) => m.id === 'm1').body, 'A\nB (nur im Journal)');
  assert.match(s.minutes.find((m) => m.id === 'm2').body, /^Bestand[\s\S]*Journaltext$/);
  assert.equal(s.minutes.some((m) => m.id === 'm3'), false);
  assert.equal(s.minutes.some((m) => m.id === 'm5'), false);
  assert.ok(s.minutes.find((m) => m.id === 'm6').updatedAt > 950);
  assert.equal('m6' in s.deleted, false);
  // zweiter Lauf mit identischem Journal: keine weiteren Änderungen
  const again = L.reconcileJournal(s, entries, 3000);
  assert.deepEqual(again, { restored: [], merged: [] });
});

test('parseMail: Frist, Kurzfassung, Nachfassen', () => {
  const rows = L.parseMail('(1) Objektplanung\n- Kanallängsschnitt liefern wir bereits bis zum 13.11.2026.\nBitte teilen Sie uns mit, ob vier Ausfertigungen benötigt werden.', '2026-11-06');
  assert.equal(rows[0].kind, 'frist');
  assert.equal(rows[0].date, '2026-11-13');
  assert.equal(rows[0].text, 'Objektplanung: Kanallängsschnitt liefern');
  assert.equal(rows[1].kind, 'nachfassen');
});

test('todosOnDate: Reihenfolge Fristen, Priorisierte, Geplant, Nachfassen, intern', () => {
  const s = L.normalize(null);
  const pid = s.projects[0].id;
  const fl = s.lists.find((l) => l.followup).id, dl = s.lists.find((l) => l.deadline).id;
  s.projects.push({ id: 'in', name: 'Intern', code: 'IN', color: '#999', order: 2, internal: true });
  const mk = (id, extra) => Object.assign({ id, text: id, date: '2026-11-10', listId: null, projectId: pid, done: false, order: 1 }, extra);
  s.todos.push(mk('intern', { projectId: 'in' }), mk('follow', { listId: fl }), mk('plan'), mk('frist', { listId: dl }), mk('prio', { prio: true }));
  assert.deepEqual(L.todosOnDate(s, '2026-11-10').map((t) => t.id), ['frist', 'prio', 'plan', 'follow', 'intern']);
});

test('Arbeitswoche Mo–Do: Ansicht, Schritte und Übertrag überspringen Fr–So', () => {
  L.setWorkdays([1, 2, 3, 4]);
  try {
    assert.deepEqual(L.daysForSpan('2026-11-26', 'work'), ['2026-11-26', '2026-11-30', '2026-12-01', '2026-12-02']); // Do, Mo, Di, Mi
    assert.equal(L.stepWorkday('2026-11-26', 1), '2026-11-30');
    assert.equal(L.workdayFrom('2026-11-27'), '2026-11-30'); // Freitag → Montag
    const s = L.normalize(null);
    s.todos.push({ id: 'a', text: 'offen', date: '2026-11-26', listId: null, projectId: s.projects[0].id, done: false, order: 1 });
    assert.equal(L.rollover(s, '2026-11-27'), 1); // am Freitag
    assert.equal(s.todos[0].date, '2026-11-30');
    // bereits auf einen (jetzt freien) Freitag übertragene Aufgabe wandert weiter, eine bewusst auf Freitag gelegte bleibt
    s.todos.push({ id: 'b', text: 'übertragen', date: '2026-11-27', origDate: '2026-11-25', listId: null, projectId: s.projects[0].id, done: false, order: 2 },
      { id: 'c', text: 'bewusst Freitag', date: '2026-11-27', listId: null, projectId: s.projects[0].id, done: false, order: 3 });
    assert.equal(L.rollover(s, '2026-11-27'), 1);
    assert.equal(s.todos.find((t) => t.id === 'b').date, '2026-11-30');
    assert.equal(s.todos.find((t) => t.id === 'c').date, '2026-11-27');
    assert.deepEqual(L.cleanWorkdays([5, 5, 9, '2', 0]), [2, 5]);
    assert.deepEqual(L.cleanWorkdays([]), [1, 2, 3, 4, 5]);
    assert.deepEqual(L.normalize({ settings: { workdays: [1, 2, 3, 4] } }).settings.workdays, [1, 2, 3, 4]);
  } finally { L.setWorkdays(L.DEFAULT_WORKDAYS); }
  assert.equal(L.daysForSpan('2026-11-26', 'work').length, 5);
});

test('Urlaub: Tage blockiert, Übertrag springt dahinter, Abgleich und Normalisierung', () => {
  const s = L.normalize({ vacations: [{ id: 'v1', from: '2026-12-04', to: '2026-12-01', note: 'Weihnachten' }, { id: 'bad', from: 'x', to: '2026-12-01' }] });
  assert.deepEqual(s.vacations.map((v) => [v.from, v.to]), [['2026-12-01', '2026-12-04']]);
  assert.ok(L.vacationOn(s, '2026-12-02'));
  assert.equal(L.vacationOn(s, '2026-12-05'), null);
  assert.equal(L.availableFrom(s, '2026-12-02'), '2026-12-07'); // Fr 04. Urlaub, Sa/So frei → Mo 07.
  s.todos.push({ id: 'a', text: 'offen', date: '2026-11-30', listId: null, projectId: s.projects[0].id, done: false, order: 1 });
  L.rollover(s, '2026-12-02');
  assert.equal(s.todos[0].date, '2026-12-07');
  const other = L.normalize(null);
  assert.equal(L.merge(other, s).vacations.length, 1);
  assert.equal(JSON.parse(L.uploadText(s)).vacations.length, 1);
});

test('Papierkorb: Aufgabe und Mitschrift löschen, abgleichen, wiederherstellen', () => {
  const s = L.normalize(null);
  const pid = s.projects[0].id;
  const list = s.lists.find((l) => l.projectId === pid && !l.deadline && !l.followup);
  s.todos.push({ id: 't1', text: 'Wichtig', date: null, listId: list.id, projectId: pid, done: false, order: 1, notes: 'n' });
  s.minutes.push({ id: 'm1', projectId: pid, title: 'JF', date: '2026-12-10', start: '', end: '', participants: [], body: 'Text' });
  const T = Date.now();
  L.touch(s, T - 100);
  L.toBin(s, 'todo', s.todos.filter((t) => t.id === 't1'), T);
  L.toBin(s, 'minute', s.minutes, T);
  s.todos = []; s.minutes = [];
  L.touch(s, T);
  assert.ok(s.deleted.t1 && s.deleted.m1);
  // anderes Gerät mit altem Stand: Löschung setzt sich durch, Papierkorb kommt mit
  const other = L.normalize(JSON.parse(JSON.stringify(s)));
  const back = L.normalize(JSON.parse(L.uploadText(s)));
  assert.equal(back.bin.length, 2);
  const t = L.restoreFromBin(back, back.bin.find((b) => b.kind === 'todo').id, pid, T + 50);
  assert.equal(t.text, 'Wichtig'); assert.equal(t.notes, 'n'); assert.equal(t.listId, list.id);
  L.restoreFromBin(back, back.bin[0].id, pid, T + 50);
  assert.equal(back.bin.length, 0);
  assert.equal(back.minutes[0].body, 'Text');
  // Wiederherstellung schlägt den alten Löschvermerk beim Abgleich
  const m = L.merge(other, back);
  assert.ok(m.todos.some((x) => x.id === 't1'));
  assert.ok(m.minutes.some((x) => x.id === 'm1'));
  // Liste inzwischen gelöscht → erste Aufgabenliste; alte Einträge > 60 Tage fallen weg
  const s2 = L.normalize({ bin: [{ id: 'b', kind: 'todo', item: { id: 'x', text: 'a', listId: 'weg', projectId: 'unbekannt' }, at: 1 }] });
  assert.equal(s2.bin.length, 0);
});
