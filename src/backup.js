'use strict';
// Automatische Sicherungen auf diesem Gerät (IndexedDB). Ergänzen den Abgleich: Wer etwas verliert, findet es hier wieder.
(function () {
  const DB = 'tagwerk-backup';
  const STORE = 'snaps';
  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  let dbp = null;
  let lastHash = null;
  let lastAt = 0;
  let busy = Promise.resolve();

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('kein IndexedDB')); return; }
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore(STORE, { keyPath: 't' }); };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h) + ':' + s.length; };

  function counts(json) {
    try {
      const o = JSON.parse(json);
      return { todos: (o.todos || []).length, minutes: (o.minutes || []).length, projects: (o.projects || []).length };
    } catch (e) { return { todos: 0, minutes: 0, projects: 0 }; }
  }

  /** Bewahrt Sicherungen: 3 Stunden lang alle, 2 Tage stündlich, 30 Tage täglich (höchstens 160 Stück). */
  async function prune(db, now) {
    const all = await req(db.transaction(STORE).objectStore(STORE).getAllKeys());
    const keep = new Set();
    const seen = new Set();
    for (const t of all.slice().sort((a, b) => b - a)) {
      const age = now - t;
      let bucket = null;
      if (age <= 3 * HOUR) bucket = 't' + t;
      else if (age <= 2 * DAY) bucket = 'h' + Math.floor(t / HOUR);
      else if (age <= 30 * DAY) bucket = 'd' + Math.floor(t / DAY);
      if (bucket && !seen.has(bucket) && keep.size < 160) { seen.add(bucket); keep.add(t); }
    }
    const drop = all.filter((t) => !keep.has(t));
    if (!drop.length) return;
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    for (const t of drop) store.delete(t);
  }

  /**
   * Legt eine Sicherung an. force=false: höchstens alle 10 Minuten; force=true: immer sofort.
   * Gleiche Stände werden nie doppelt gespeichert.
   */
  function add(json, label, force) {
    const run = async () => {
      const now = Date.now();
      const minGap = force ? 0 : 10 * 60000;
      const h = hash(json);
      if (h === lastHash || now - lastAt < minGap) return false;
      const db = await open();
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      await req(store.put({ t: now, label: label || 'automatisch', h, n: counts(json), json }));
      lastHash = h;
      lastAt = now;
      await prune(db, now);
      return true;
    };
    busy = busy.then(run).catch(() => false);
    return busy;
  }
  async function list() {
    const db = await open();
    const rows = await req(db.transaction(STORE).objectStore(STORE).getAll());
    return rows.map((r) => ({ t: r.t, label: r.label, n: r.n })).sort((a, b) => b.t - a.t);
  }
  async function get(t) {
    const db = await open();
    const r = await req(db.transaction(STORE).objectStore(STORE).get(t));
    return r ? r.json : null;
  }
  window.TagwerkBackup = { add, list, get };
})();

