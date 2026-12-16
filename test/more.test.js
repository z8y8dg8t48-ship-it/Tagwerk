'use strict';
// Erweiterter Testsatz: Datumslogik, Eingabe, Wiederholungen, Übertrag, Reihenfolge, Abgleich, Suche, Fristen-Vorlauf, Mitschriften.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/logic.js');

const base = () => {
  const s = L.normalize(null);
  const pid = s.projects[0].id;
  const lists = L.listsOf(s, pid);
  return { s, pid, dl: lists.find((l) => l.deadline), fl: lists.find((l) => l.followup), first: lists.find((l) => !l.deadline && !l.followup) };
};
const todo = (id, extra) => Object.assign({ id, text: id, date: '2026-12-16', listId: null, done: false, order: 1 }, extra);

// ---------- Datum ----------
test('Datum: addDays über Monats-/Jahresgrenzen und Sommerzeit, daysBetween, isoWeek', () => {
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.addDays('2026-03-28', 2), '2026-03-30'); // Zeitumstellung
  assert.equal(L.addDays('2028-02-28', 1), '2028-02-29'); // Schaltjahr
  assert.equal(L.daysBetween('2026-12-16', '2027-01-05'), 20);
  assert.equal(L.daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.deepEqual(L.isoWeek('2026-12-16'), { year: 2026, week: 51 });
  assert.deepEqual(L.isoWeek('2027-01-01'), { year: 2026, week: 53 });
});

test('Arbeitstage: Standard Mo–Fr, Schritte überspringen das Wochenende', () => {
  assert.equal(L.isWeekend('2026-12-19'), true);
  assert.equal(L.workdayFrom('2026-12-19'), '2026-12-21');
  assert.equal(L.stepWorkday('2026-12-18', 1), '2026-12-21');
  assert.equal(L.stepWorkday('2026-12-21', -1), '2026-12-18');
  assert.deepEqual(L.daysForSpan('2026-12-18', 'work'), ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
  assert.equal(L.daysForSpan('2026-12-18', 'full').length, 7);
});

// ---------- Schnelleingabe ----------
test('parseInput: #Projekt, @Datum, ! Priorität', () => {
  const projects = [{ id: 'p1', name: 'K39' }, { id: 'p2', name: 'Büro' }];
  const r = L.parseInput('! Plan senden #K39 @morgen', projects, '2026-12-16');
  assert.deepEqual(r, { text: 'Plan senden', prio: true, projectId: 'p1', date: '2026-12-17' });
  assert.equal(L.parseInput('Termin @24.12.', projects, '2026-12-16').date, '2026-12-24');
  assert.equal(L.parseInput('Termin @5.1.', projects, '2026-12-16').date, '2027-01-05'); // vergangen → nächstes Jahr
  assert.equal(L.parseInput('Termin @31.2.', projects, '2026-12-16').date, undefined);
  assert.equal(L.parseInput('Ohne #Unbekannt', projects, '2026-12-16').text, 'Ohne #Unbekannt');
  assert.equal(L.parseInput('Meeting @fr', projects, '2026-12-16').date, '2026-12-18');
});

// ---------- Wiederholungen ----------
test('Wiederholungen: wöchentlich, monatlich (Monatsende), werktags, materialize ohne Dubletten', () => {
  const weekly = { start: '2026-12-02', freq: 'weekly', interval: 2 };
  assert.equal(L.occursOn(weekly, '2026-12-16'), true);
  assert.equal(L.occursOn(weekly, '2026-12-09'), false);
  const monthly = { start: '2026-01-31', freq: 'monthly', interval: 1 };
  assert.equal(L.occursOn(monthly, '2026-02-28'), true);
  assert.equal(L.occursOn({ start: '2026-12-01', freq: 'weekdays' }, '2026-12-19'), false);
  const { s, pid } = base();
  s.recurs.push({ id: 'r1', text: 'Wochenbericht', projectId: pid, freq: 'daily', interval: 1, start: '2026-12-14' });
  assert.equal(L.materialize(s, '2026-12-16'), 3);
  assert.equal(L.materialize(s, '2026-12-16'), 0);
  assert.equal(L.virtualOn(s, '2026-12-17', '2026-12-16').length, 1);
});

// ---------- Übertrag ----------
test('rollover: überfällige Aufgaben auf heute, Fristen und erledigte bleiben, origDate wird gesetzt', () => {
  const { s, pid, dl } = base();
  s.todos.push(todo('alt', { date: '2026-12-10', projectId: pid }), todo('frist', { date: '2026-12-10', listId: dl.id, projectId: pid }), todo('fertig', { date: '2026-12-10', projectId: pid, done: true }));
  assert.equal(L.rollover(s, '2026-12-16'), 1);
  const alt = s.todos.find((t) => t.id === 'alt');
  assert.equal(alt.date, '2026-12-16');
  assert.equal(alt.origDate, '2026-12-10');
  assert.equal(s.todos.find((t) => t.id === 'frist').date, '2026-12-10');
  assert.deepEqual(L.overdueFristen(s, '2026-12-16').map((t) => t.id), ['frist']);
});

// ---------- Reihenfolge ----------
test('moveTodo / moveToList: Position, Listenwechsel löscht Datum', () => {
  const { s, pid, first } = base();
  s.todos.push(todo('a', { projectId: pid, order: 1 }), todo('b', { projectId: pid, order: 2 }), todo('c', { projectId: pid, order: 3 }));
  L.moveTodo(s, 'c', '2026-12-16', 0);
  assert.deepEqual(L.todosOnDate(s, '2026-12-16').map((t) => t.id), ['c', 'a', 'b']);
  L.moveTodo(s, 'a', '2026-12-17', 0);
  assert.equal(s.todos.find((t) => t.id === 'a').date, '2026-12-17');
  L.moveToList(s, 'b', first.id, 0);
  const b = s.todos.find((t) => t.id === 'b');
  assert.equal(b.date, null);
  assert.equal(b.listId, first.id);
});

// ---------- Abgleich ----------
test('touch + merge: Löschvermerke, neuere Änderung gewinnt, Fingerprint ändert sich', () => {
  const { s, pid } = base();
  s.todos.push(todo('x', { projectId: pid }));
  L.touch(s, 1000);
  const fp1 = L.fingerprint(s);
  const other = L.normalize(JSON.parse(JSON.stringify(s)));
  s.todos = [];
  L.touch(s, 2000);
  assert.ok(s.deleted.x >= 2000);
  assert.notEqual(L.fingerprint(s), fp1);
  // anderes Gerät hat x nicht verändert → Löschung setzt sich durch
  assert.equal(L.merge(other, s).todos.some((t) => t.id === 'x'), false);
  // anderes Gerät hat x danach verändert → Änderung gewinnt gegen die ältere Löschung
  other.todos[0].text = 'geändert'; L.touch(other, 3000);
  assert.equal(L.merge(s, other).todos.find((t) => t.id === 'x').text, 'geändert');
});

test('normalize: unbekannte Felder bleiben erhalten (Vorwärtskompatibilität), kaputte Einträge fallen weg', () => {
  const { s, pid } = base();
  s.todos.push(todo('x', { projectId: pid, zukunft: { a: 1 } }), { id: 5, text: null });
  const back = L.normalize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.todos.find((t) => t.id === 'x').zukunft, { a: 1 });
  assert.equal(back.todos.length, 1);
});

// ---------- Suche mit Filtern ----------
test('searchFiltered: Begriff, Projekt, Art, Status, Zeitraum, Mitschriften', () => {
  const { s, pid, dl, fl } = base();
  s.projects.push({ id: 'p2', name: 'K39', code: 'K39', color: '#36c', order: 2 });
  L.ensureDeadlineLists(s);
  const dl2 = L.listsOf(s, 'p2').find((l) => l.deadline);
  s.todos.push(
    todo('f1', { text: 'Vergabe übergeben', listId: dl.id, projectId: pid, date: '2026-12-20' }),
    todo('f2', { text: 'Plan liefern', listId: dl2.id, projectId: 'p2', date: '2027-01-10' }),
    todo('n1', { text: 'Freigabe einholen', listId: fl.id, projectId: pid, date: null }),
    todo('d1', { text: 'Plan erledigt', projectId: pid, done: true }),
    todo('p1', { text: 'Wichtig', projectId: pid, prio: true }));
  s.minutes.push({ id: 'm', projectId: 'p2', title: 'Jour fixe', date: '2026-12-10', start: '', end: '', participants: [{ name: 'Marquordt', org: 'Hessen Mobil' }], body: 'Plan besprochen' });
  const ids = (r) => r.todos.map((t) => t.id).sort();
  assert.deepEqual(ids(L.searchFiltered(s, '', { kind: 'frist' })), ['f1', 'f2']);
  assert.deepEqual(ids(L.searchFiltered(s, '', { kind: 'frist', projectId: 'p2' })), ['f2']);
  assert.deepEqual(ids(L.searchFiltered(s, '', { kind: 'frist', from: '2026-12-01', to: '2026-12-31' })), ['f1']);
  assert.deepEqual(ids(L.searchFiltered(s, 'plan', {})), ['f2']);
  assert.deepEqual(ids(L.searchFiltered(s, 'plan', { status: 'all' })), ['d1', 'f2']);
  assert.deepEqual(ids(L.searchFiltered(s, '', { kind: 'follow' })), ['n1']);
  assert.deepEqual(ids(L.searchFiltered(s, '', { kind: 'prio' })), ['p1']);
  assert.equal(L.searchFiltered(s, 'hessen', { kind: 'minute' }).minutes.length, 1);
  assert.deepEqual(L.searchFiltered(s, '', {}), { todos: [], minutes: [] });
});

// ---------- Fristen-Vorlauf ----------
test('syncPreps: Vorbereitung n Arbeitstage vorher, wandert mit, verschwindet ohne Vorlauf', () => {
  const { s, pid, dl } = base();
  s.todos.push(todo('f', { text: 'Vergabeunterlagen', listId: dl.id, projectId: pid, date: '2026-12-21', prep: 3 }));
  L.syncPreps(s, '2026-12-10', 1);
  let p = s.todos.find((t) => t.prepFor === 'f');
  assert.equal(p.text, 'Vorbereiten: Vergabeunterlagen');
  assert.equal(p.date, '2026-12-16'); // Mo 21. − 3 Arbeitstage = Mi 16.
  s.todos.find((t) => t.id === 'f').date = '2026-12-28';
  L.syncPreps(s, '2026-12-10', 2);
  p = s.todos.find((t) => t.prepFor === 'f');
  assert.equal(p.date, '2026-12-23');
  assert.equal(s.todos.filter((t) => t.prepFor === 'f').length, 1, 'keine Dublette');
  // Vorlauf liegt in der Vergangenheit → heute
  s.todos.push(todo('g', { listId: dl.id, projectId: pid, date: '2026-12-11', prep: 5 }));
  L.syncPreps(s, '2026-12-10', 3);
  assert.equal(s.todos.find((t) => t.prepFor === 'g').date, '2026-12-10');
  // Vorlauf entfernt → offene Vorbereitung verschwindet; erledigte bleibt
  delete s.todos.find((t) => t.id === 'f').prep;
  s.todos.find((t) => t.prepFor === 'g').done = true;
  s.todos = s.todos.filter((t) => t.id !== 'g');
  L.syncPreps(s, '2026-12-10', 4);
  assert.equal(s.todos.some((t) => t.prepFor === 'f'), false);
  assert.equal(s.todos.some((t) => t.prepFor === 'g'), true);
  // prep übersteht normalize
  s.todos.push(todo('h', { listId: dl.id, projectId: pid, prep: 2 }));
  assert.equal(L.normalize(JSON.parse(JSON.stringify(s))).todos.find((t) => t.id === 'h').prep, 2);
});

// ---------- Mitschriften ----------
test('Mitschriften: Fragen behalten den Verweis auf die Nachfassen-Aufgabe, parseBlocks erkennt Struktur', () => {
  const { s, pid } = base();
  s.minutes.push({ id: 'm', projectId: pid, title: 'JF', date: '2026-12-16', body: 'x', questions: [{ id: 'q', text: 'Wer?', done: false, taskId: 't1' }, { id: 'r', text: 'Wann?', done: true }] });
  const m = L.normalize(JSON.parse(JSON.stringify(s))).minutes[0];
  assert.equal(m.questions[0].taskId, 't1');
  assert.equal('taskId' in m.questions[1], false);
  const blocks = L.parseBlocks('# Titel\nText\n- a\n- b\n1. eins\n- [x] fertig');
  assert.deepEqual(blocks.map((b) => b.t), ['h', 'p', 'ul', 'ol', 'ul']);
});

test('E-Mail-Erkennung: zitierte Zeilen und Grußformeln werden ignoriert', () => {
  const rows = L.parseMail('Sehr geehrte Damen und Herren,\n> Die Pläne liefern wir bis zum 20.12.2026.\nMit freundlichen Grüßen', '2026-12-16');
  assert.equal(rows.length, 0);
});
