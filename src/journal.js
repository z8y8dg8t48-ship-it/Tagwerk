'use strict';
// Mitschriften-Journal: jede Eingabe in einer Mitschrift landet sofort und dauerhaft in einer eigenen Datenbank auf diesem Gerät
// (IndexedDB, unabhängig vom Datenbestand und vom Abgleich). Beim Start und nach jedem Abgleich wird der Bestand damit
// abgeglichen: Was im Journal steht, aber im Bestand fehlt oder dort kürzer/älter ist, wird zurückgeholt – Text geht nicht verloren.
(function () {
  const DB = 'tagwerk-journal';
  const MAX_VERSIONS = 60;   // je Mitschrift
  const MAX_AGE = 90 * 24 * 3600 * 1000;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('kein IndexedDB')); return; }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('latest', { keyPath: 'id' }); // jüngster Stand je Mitschrift
        const v = db.createObjectStore('versions', { keyPath: 'k', autoIncrement: true }); // Verlauf
        v.createIndex('mid', 'id');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blockiert'));
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  const tx = (db, stores, mode) => db.transaction(stores, mode);
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  const get = (store, key) => new Promise((res, rej) => { const r = store.get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (source, range) => new Promise((res, rej) => { const r = source.getAll(range); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });

  const sig = (m) => JSON.stringify([m.title, m.date, m.start, m.end, m.participants, m.body, m.questions || []]);

  /**
   * Schreibt den aktuellen Stand einer Mitschrift ins Journal.
   * rec = {id, projectId, title, date, start, end, participants, body, questions?}; at = Zeitpunkt (ms).
   * Gleicher Inhalt wie zuletzt → kein neuer Eintrag. Liefert true, wenn geschrieben wurde.
   */
  async function write(rec, at, label) {
    if (!rec || typeof rec.id !== 'string') return false;
    const db = await open();
    const t = tx(db, ['latest', 'versions'], 'readwrite');
    const latest = t.objectStore('latest');
    const prev = await get(latest, rec.id);
    const entry = {
      id: rec.id, projectId: rec.projectId || (prev && prev.projectId) || null,
      title: String(rec.title || ''), date: rec.date || '', start: rec.start || '', end: rec.end || '',
      participants: Array.isArray(rec.participants) ? rec.participants : [],
      body: String(rec.body || ''), questions: Array.isArray(rec.questions) ? rec.questions : [],
      at: at || Date.now(), label: label || '', deleted: false,
    };
    if (prev && !prev.deleted && sig(prev) === sig(entry)) { t.abort(); return false; }
    latest.put(entry);
    const versions = t.objectStore('versions');
    versions.add(Object.assign({}, entry));
    // Verlauf begrenzen
    const mine = await all(versions.index('mid'), IDBKeyRange.only(rec.id));
    const old = mine.sort((a, b) => a.at - b.at);
    const cutoff = Date.now() - MAX_AGE;
    old.slice(0, Math.max(0, old.length - MAX_VERSIONS)).forEach((v) => versions.delete(v.k));
    old.slice(-MAX_VERSIONS).filter((v) => v.at < cutoff).slice(0, -5).forEach((v) => versions.delete(v.k));
    await done(t);
    return true;
  }
  /** Markiert eine Mitschrift als absichtlich gelöscht (bleibt im Verlauf, wird aber nicht mehr zurückgeholt). */
  async function markDeleted(id, at) {
    const db = await open();
    const t = tx(db, ['latest'], 'readwrite');
    const latest = t.objectStore('latest');
    const prev = await get(latest, id);
    if (prev) { prev.deleted = true; prev.deletedAt = at || Date.now(); latest.put(prev); }
    await done(t);
  }
  /** Alle jüngsten Stände (auch gelöschte, gekennzeichnet). */
  async function latestAll() {
    const db = await open();
    return all(tx(db, ['latest'], 'readonly').objectStore('latest'));
  }
  /** Verlauf einer Mitschrift, neueste zuerst. */
  async function versionsOf(id) {
    const db = await open();
    const rows = await all(tx(db, ['versions'], 'readonly').objectStore('versions').index('mid'), IDBKeyRange.only(id));
    return rows.sort((a, b) => b.at - a.at);
  }
  window.TagwerkJournal = { write, markDeleted, latestAll, versionsOf };
})();
