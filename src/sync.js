'use strict';
// OneDrive-Abgleich: Anmeldung (OAuth-Code-Flow mit PKCE, ohne Geheimnis), Datei im App-Ordner, Zusammenführen pro Element.
// Läuft nur, wenn die App von einer https-Adresse (oder localhost) geladen wurde.
(function () {
  const L = window.Logic;
  const KEY = 'tagwerk-sync';
  const PKCE_KEY = 'tagwerk-pkce';
  const BASE_SCOPES = 'offline_access User.Read Files.ReadWrite.AppFolder';
  // Zusätzliche Berechtigungen nur, wenn eine Funktion sie braucht (Outlook-Kalender, gekennzeichnete Mails)
  const scopes = () => [BASE_SCOPES, ...((cfg && cfg.extraScopes) || [])].join(' ');
  const FILE = 'tagwerk.json';
  const GRAPH = 'https://graph.microsoft.com/v1.0';
  const LOGIN = 'https://login.microsoftonline.com';
  const hosted = /^https?:$/.test(location.protocol);

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  let cfg = load();
  const saveCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* Speicher gesperrt */ } };

  let status = { kind: 'off', text: '' };
  let running = false;
  let again = false;
  let timer = null;
  let newerApp = false;
  let interval = null;
  let statusEl = null;

  const redirectUri = () => location.origin + location.pathname;
  const connected = () => !!(cfg.refresh || cfg.access || cfg.expired);
  const configured = () => !!(cfg.clientId && cfg.tenant);
  const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

  // ---------- Status ----------
  // Ampel: ok = grün (alles in der Cloud), pending/busy = gelb (Änderungen warten/werden übertragen), offline = grau, error = rot
  const STAT_TEXT = { off: '', busy: 'gleiche ab …', pending: 'Änderungen warten', offline: 'offline', ok: '', error: '' };
  const STAT_TITLE = {
    ok: 'Alles in der Cloud', busy: 'Abgleich läuft', pending: 'Lokale Änderungen sind noch nicht in der Cloud',
    offline: 'Keine Verbindung – Änderungen werden nachgeholt', error: 'Fehler beim Abgleich',
  };
  function paint(el) {
    el.dataset.kind = status.kind;
    if (!connected() && status.kind !== 'error') { el.replaceChildren(); el.title = ''; return; }
    const kind = status.kind === 'off' ? 'pending' : status.kind;
    const label = STAT_TEXT[kind] || status.text || '';
    const dot = document.createElement('span');
    dot.className = 'sdot';
    el.dataset.kind = kind;
    el.replaceChildren(dot, document.createTextNode(kind === 'ok' ? status.text : label || status.text));
    el.title = (STAT_TITLE[kind] || '') + (status.text && kind !== 'ok' ? ': ' + status.text : status.text ? ' · ' + status.text : '') + ' – klicken zum Abgleichen';
  }
  function setStatus(kind, text) {
    status = { kind, text };
    document.querySelectorAll('.syncstat').forEach(paint);
    const info = document.getElementById('sync-info');
    if (info) info.textContent = infoText();
  }
  function infoText() {
    if (!hosted) return 'Der Abgleich funktioniert nur in der gehosteten Web-App (https), nicht in dieser lokalen Datei und nicht in der Desktop-App.';
    if (!configured()) return 'Client-ID und Verzeichnis-ID eintragen, dann „Mit Microsoft verbinden“.';
    if (!connected()) return 'Nicht verbunden.';
    const st = window.TagwerkApp && window.TagwerkApp.getState();
    const last = st && st.sync && st.sync.last ? ' Letzter Abgleich: ' + fmtTime.format(new Date(st.sync.last)) + ' Uhr.' : '';
    return (status.kind === 'error' ? 'Fehler: ' + status.text : status.kind === 'offline' ? 'Offline – wird nachgeholt.' : 'Verbunden' + (cfg.account ? ' als ' + cfg.account : '') + '.') + last;
  }

  // ---------- Anmeldung (PKCE) ----------
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

  async function login(silent) {
    if (!hosted) return;
    if (silent !== true) { delete cfg.silentFailed; saveCfg(); }
    if (!configured()) { setStatus('error', 'Client-ID und Verzeichnis-ID fehlen'); return; }
    const verifier = rand();
    const state = rand();
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, silent: silent === true }));
    const q = new URLSearchParams({
      client_id: cfg.clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query',
      scope: scopes(), state, code_challenge: challenge, code_challenge_method: 'S256', prompt: silent === true ? 'none' : 'select_account',
    });
    if (silent === true && cfg.account) q.set('login_hint', cfg.account);
    location.assign(LOGIN + '/' + encodeURIComponent(cfg.tenant) + '/oauth2/v2.0/authorize?' + q);
  }

  async function tokenRequest(params) {
    const res = await fetch(LOGIN + '/' + encodeURIComponent(cfg.tenant) + '/oauth2/v2.0/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(Object.assign({ client_id: cfg.clientId, scope: scopes() }, params)),
    });
    const data = await res.json().catch(() => ({}));
    if (params.grant_type === 'authorization_code') { cfg.authAt = Date.now(); delete cfg.silentFailed; }
    if (!res.ok || !data.access_token) {
      const err = new Error(data.error_description ? data.error_description.split('\r')[0] : 'Anmeldung fehlgeschlagen (' + res.status + ')');
      err.auth = true;
      if (params.grant_type === 'refresh_token') {
        // Refresh-Tokens von Web-Apps (SPA) laufen bei Microsoft nach 24 Stunden ab: neu anmelden
        cfg.expired = true; delete cfg.refresh; delete cfg.access; delete cfg.exp; saveCfg();
        err.message = 'Anmeldung abgelaufen – tippen zum Erneuern';
      }
      throw err;
    }
    delete cfg.expired;
    cfg.access = data.access_token;
    cfg.exp = Date.now() + (data.expires_in || 3600) * 1000;
    if (data.refresh_token) cfg.refresh = data.refresh_token;
    try {
      const claims = JSON.parse(atob(data.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.upn || claims.preferred_username || claims.unique_name) cfg.account = claims.upn || claims.preferred_username || claims.unique_name;
    } catch (e) { /* Konto-Anzeige ist optional */ }
    saveCfg();
  }

  /** Verarbeitet die Rückkehr von der Microsoft-Anmeldung (?code=…&state=…). */
  async function handleRedirect() {
    const q = new URLSearchParams(location.search);
    if (!q.has('code') && !q.has('error')) return false;
    const saved = (() => { try { return JSON.parse(sessionStorage.getItem(PKCE_KEY)); } catch (e) { return null; } })();
    history.replaceState(null, '', location.pathname);
    if (!saved || saved.state !== q.get('state')) return false;
    sessionStorage.removeItem(PKCE_KEY);
    if (q.has('error')) {
      if (saved.silent) { cfg.silentFailed = true; delete cfg.access; delete cfg.exp; saveCfg(); }
      const quiet = saved.silent && /login_required|interaction_required|consent_required|account_selection_required/.test(q.get('error'));
      setStatus('error', quiet ? 'Anmeldung abgelaufen – tippen zum Erneuern' : (q.get('error_description') || q.get('error')).split('\r')[0]);
      return true;
    }
    try {
      await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: saved.verifier });
      return true;
    } catch (e) { setStatus('error', e.message); return true; }
  }

  async function accessToken() {
    if (cfg.access && cfg.exp && cfg.exp - 60000 > Date.now()) return cfg.access;
    if (!cfg.refresh) { const e = new Error('Anmeldung abgelaufen – tippen zum Erneuern'); e.auth = true; throw e; }
    await tokenRequest({ grant_type: 'refresh_token', refresh_token: cfg.refresh });
    return cfg.access;
  }

  // ---------- Graph ----------
  const itemUrl = () => GRAPH + '/me/drive/special/approot:/' + FILE;
  async function graph(url, opts, retry) {
    const res = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + (await accessToken()) }, opts && opts.headers) }));
    if (res.status === 401 && !retry) { cfg.exp = 0; return graph(url, opts, true); }
    return res;
  }
  async function getMeta() {
    const res = await graph(itemUrl());
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('OneDrive: ' + res.status);
    return res.json();
  }
  async function getContent() {
    const res = await graph(itemUrl() + ':/content');
    if (!res.ok) throw new Error('OneDrive: ' + res.status);
    return res.text();
  }
  /** Schreibt die Datei. Mit etag nur, wenn sie sich seitdem nicht geändert hat; ohne etag nur, wenn es sie noch nicht gibt. */
  async function putContent(text, etag) {
    const headers = { 'Content-Type': 'application/json' };
    if (etag) headers['If-Match'] = etag;
    const res = await graph(itemUrl() + ':/content' + (etag ? '' : '?@microsoft.graph.conflictBehavior=fail'), { method: 'PUT', headers, body: text });
    if (res.status === 412 || res.status === 409) { const e = new Error('Konflikt'); e.conflict = true; throw e; }
    if (!res.ok) throw new Error('OneDrive: ' + res.status);
    return res.json();
  }

  // ---------- Abgleich ----------
  async function syncNow() {
    if (!hosted || !configured() || !connected() || !window.TagwerkApp) return;
    if (running) { again = true; return; }
    running = true;
    setStatus('busy');
    try {
      let merged = null;
      let usedFp = null;
      for (let attempt = 0; attempt < 4 && !merged; attempt++) {
        const app = window.TagwerkApp;
        app.stamp();
        const st = app.getState();
        usedFp = L.fingerprint(st);
        if (app.backup) app.backup('vor Abgleich');
        const meta = await getMeta();
        let next = st;
        let remoteFp = null;
        if (meta) {
          if (meta.eTag !== st.sync.etag) {
            const rawRemote = JSON.parse(await getContent());
            if (Number.isFinite(rawRemote.app) && rawRemote.app > L.APP) newerApp = true;
            const remote = L.normalize(rawRemote);
            remoteFp = L.fingerprint(remote);
            if (!st.sync.etag && L.isPristine(st)) {
              next = remote; // frisch installiert: Stand der Gegenseite übernehmen
              next.settings = st.settings;
              next.sync = Object.assign({}, st.sync); // Kopie: der lebende Stand behält seinen eigenen Merkzettel
              L.rehash(next);
            } else next = L.merge(st, remote);
          } else remoteFp = st.sync.fp;
        }
        const nextFp = L.fingerprint(next); // Stand zum Zeitpunkt des Hochladens (spätere Eingaben sind darin nicht enthalten)
        const needUpload = !meta || nextFp !== remoteFp;
        let etag = meta ? meta.eTag : null;
        if (needUpload) {
          try {
            const text = L.uploadText(next);
            if (text.length > 3.5 * 1024 * 1024) throw new Error('Datei zu groß für den einfachen Upload');
            etag = (await putContent(text, meta ? meta.eTag : null)).eTag;
          } catch (e) {
            if (e.conflict) continue; // zwischenzeitlich hat ein anderes Gerät geschrieben: neu laden und erneut zusammenführen
            throw e;
          }
        }
        next.sync.etag = etag;
        next.sync.fp = nextFp;
        next.sync.last = Date.now();
        merged = next;
      }
      if (!merged) throw new Error('Abgleich wegen gleichzeitiger Änderungen abgebrochen, später erneut');
      const app = window.TagwerkApp;
      let live = app.getState();
      app.stamp();
      if (merged !== live && L.fingerprint(live) !== usedFp) {
        // Während des Abgleichs wurde etwas geändert (neue Mitschrift, abgehakte Aufgabe …): mit dem Ergebnis zusammenführen statt es zu verwerfen
        const result = L.merge(live, merged);
        result.sync = Object.assign({}, merged.sync, { hashes: result.sync.hashes });
        merged = result;
      }
      live = app.getState();
      if (merged !== live) app.setState(merged);
      else app.save();
      setStatus('ok', fmtTime.format(new Date()));
      // Dieses Gerät läuft mit veraltetem Programmcode (Tab/App seit Tagen offen): im Hintergrund neu laden
      if (newerApp && document.hidden && !document.querySelector('dialog[open]')) { newerApp = false; location.reload(); }
    } catch (e) {
      if (e.auth) { setStatus('error', e.message); trySilent(); }
      else if (!navigator.onLine || e instanceof TypeError) setStatus('offline', 'offline');
      else setStatus('error', e.message);
    } finally {
      running = false;
      if (again) { again = false; schedule(2000); }
    }
  }

  /** Erneuert eine abgelaufene Anmeldung ohne Eingabe (prompt=none), höchstens alle 10 Minuten und nur, wenn gerade nichts bearbeitet wird. */
  function trySilent(force) {
    if (!hosted || !configured() || cfg.silentFailed || (cfg.refresh && !force)) return;
    const last = Number(sessionStorage.getItem('tagwerk-silent')) || 0;
    if (Date.now() - last < 10 * 60 * 1000) return;
    const a = document.activeElement;
    if (document.querySelector('dialog[open]') || (a && /^(input|textarea|select)$/i.test(a.tagName))) return;
    sessionStorage.setItem('tagwerk-silent', String(Date.now()));
    try { window.TagwerkApp.save(); } catch (e) { /* weiter */ }
    login(true);
  }

  /** Microsoft beendet Anmeldungen von Web-Apps fest nach 24 h: kurz vorher in einem ruhigen Moment still erneuern. */
  function maybeRenew() {
    if (!hosted || !configured() || !connected() || cfg.expired) return;
    if (!cfg.authAt) { cfg.authAt = Date.now(); saveCfg(); return; }
    if (Date.now() - cfg.authAt > 22.5 * 3600 * 1000) trySilent(true);
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(syncNow, ms);
  }
  /** Wird nach jedem lokalen Speichern gerufen: stößt den Abgleich an, wenn sich etwas geändert hat. */
  function changed() {
    if (!hosted || !configured() || !connected() || !window.TagwerkApp) return;
    const st = window.TagwerkApp.getState();
    if (L.fingerprint(st) !== st.sync.fp) { if (status.kind === 'ok' || status.kind === 'off') setStatus('pending', ''); schedule(4000); }
  }

  function disconnect() {
    delete cfg.access; delete cfg.refresh; delete cfg.exp; delete cfg.account; delete cfg.expired; delete cfg.authAt; delete cfg.silentFailed;
    saveCfg();
    const st = window.TagwerkApp && window.TagwerkApp.getState();
    if (st) { st.sync.etag = null; st.sync.fp = null; st.sync.last = null; window.TagwerkApp.save(); }
    clearInterval(interval);
    setStatus('off');
  }

  // ---------- Oberfläche (Einstellungsdialog) ----------
  function wireDialog() {
    const $ = (id) => document.getElementById(id);
    if (!$('sync-client')) return;
    $('sync-redirect').textContent = hosted ? redirectUri() : '(nur in der gehosteten Web-App)';
    $('sync-client').value = cfg.clientId || '';
    $('sync-tenant').value = cfg.tenant || '';
    const sync = () => { cfg.clientId = $('sync-client').value.trim(); cfg.tenant = $('sync-tenant').value.trim(); saveCfg(); setStatus(status.kind, status.text); };
    $('sync-client').addEventListener('input', sync);
    $('sync-tenant').addEventListener('input', sync);
    $('sync-connect').addEventListener('click', () => { sync(); login(); });
    $('sync-now').addEventListener('click', () => syncNow());
    $('sync-disconnect').addEventListener('click', disconnect);
    if (!hosted) document.querySelectorAll('#sync-fields input, #sync-fields button').forEach((el) => { el.disabled = true; });
    $('sync-info').textContent = infoText();
  }

  function el() {
    const s = document.createElement('span');
    s.className = 'syncstat';
    s.dataset.kind = status.kind;
    s.setAttribute('role', 'status');
    paint(s);
    s.addEventListener('click', () => { if (status.kind === 'error' && !cfg.refresh) login(); else syncNow(); });
    return s;
  }

  async function start() {
    wireDialog();
    if (hosted && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    if (!hosted) return;
    const back = await handleRedirect();
    if (!configured() || !connected()) { setStatus('off'); return; }
    syncNow();
    maybeRenew();
    interval = setInterval(() => { if (!document.hidden) { maybeRenew(); syncNow(); } }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { maybeRenew(); syncNow(); } });
    window.addEventListener('online', () => syncNow());
    if (back) window.TagwerkApp.toast('Mit OneDrive verbunden.');
  }

  // ---------- Zusatzfunktionen über Microsoft Graph (Kalender, Mail) ----------
  const hasScopes = (list) => list.every((x) => ((cfg && cfg.extraScopes) || []).includes(x));
  /** Berechtigungen ergänzen: einmal neu anmelden (Microsoft fragt nach der Zustimmung). */
  function addScopes(list) {
    cfg.extraScopes = [...new Set([...(cfg.extraScopes || []), ...list])];
    saveCfg();
    try { window.TagwerkApp.save(); } catch (e) { /* weiter */ }
    login();
  }
  function removeScopes(list) {
    cfg.extraScopes = (cfg.extraScopes || []).filter((x) => !list.includes(x));
    saveCfg();
  }
  /** GET auf Graph (relativ zu /v1.0), Ergebnis als JSON; wirft bei Fehlern mit verständlicher Meldung. */
  async function graphGet(path, headers) {
    if (!hosted) throw new Error('Nur in der gehosteten Web-App verfügbar.');
    if (!configured() || !connected()) throw new Error('Nicht mit Microsoft verbunden (Einstellungen → OneDrive).');
    const res = await graph(GRAPH + path, { headers: headers || {} });
    if (res.status === 403) { const e = new Error('Keine Berechtigung – bitte in den Einstellungen erneut freigeben.'); e.forbidden = true; throw e; }
    if (!res.ok) throw new Error('Microsoft Graph: ' + res.status);
    return res.json();
  }

  window.TagwerkSync = { start, changed, syncNow, login, disconnect, statusEl: el, status: () => status, hasScopes, addScopes, removeScopes, graphGet, connected: () => hosted && configured() && connected() };
})();

