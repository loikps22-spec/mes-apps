/* Stockage local pour les apps hébergées sur GitHub.
   Remplace la base de données de Claude : tout est gardé sur cet appareil (localStorage).
   Sur claude.ai, window.claude existe déjà et ce fichier ne fait rien. */
(function () {
  if (window.claude && typeof window.claude.use === 'function') return;
  var APP = (document.currentScript && document.currentScript.dataset.app) || 'app';
  var P = 'mesapps:' + APP + ':';
  var subs = [];
  var meta = { fromCache: false, hasPendingWrites: false };
  var clone = function (v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
  var read = function (path) { try { var s = localStorage.getItem(P + path); return s == null ? undefined : JSON.parse(s); } catch (e) { return undefined; } };
  var docSnap = function (path) {
    var v = read(path), id = path.split('/').pop();
    return { id: id, ref: { path: path }, exists: v !== undefined, data: function () { return clone(v); }, metadata: meta };
  };
  var colKeys = function (col) {
    var pre = P + col + '/', out = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(pre) === 0 && k.slice(pre.length).indexOf('/') < 0) out.push(col + '/' + k.slice(pre.length));
    }
    return out;
  };
  var fire = function (path) {
    var col = path.split('/').slice(0, -1).join('/');
    subs.slice().forEach(function (s) { if (path == null || s.path === path || s.col === col) setTimeout(s.run, 0); });
  };
  window.addEventListener('storage', function (e) { if (!e.key || e.key.indexOf(P) === 0) subs.slice().forEach(function (s) { setTimeout(s.run, 0); }); });

  function Query(col, ord, lim) { this.col = col; this.ord = ord || null; this.lim = lim || 0; }
  Query.prototype.orderBy = function (field, dir) { return new Query(this.col, { f: field, d: dir === 'desc' ? -1 : 1 }, this.lim); };
  Query.prototype.limit = function (n) { return new Query(this.col, this.ord, n); };
  Query.prototype._snap = function () {
    var docs = colKeys(this.col).map(docSnap).filter(function (d) { return d.exists; });
    var o = this.ord;
    if (o) docs.sort(function (a, b) { var x = a.data()[o.f], y = b.data()[o.f]; return (x < y ? -1 : x > y ? 1 : 0) * o.d; });
    if (this.lim) docs = docs.slice(0, this.lim);
    return { docs: docs, size: docs.length, empty: !docs.length, metadata: meta, forEach: function (f) { docs.forEach(f); } };
  };
  Query.prototype.get = function () { return Promise.resolve(this._snap()); };
  Query.prototype.onSnapshot = function (cb, err) {
    var self = this, s = { col: this.col, run: function () { try { cb(self._snap()); } catch (e) { if (err) err(e); } } };
    subs.push(s); setTimeout(s.run, 0);
    return function () { subs = subs.filter(function (x) { return x !== s; }); };
  };

  function Doc(path) { this.path = path; this.id = path.split('/').pop(); }
  Doc.prototype.get = function () { return Promise.resolve(docSnap(this.path)); };
  Doc.prototype.set = function (data, opt) {
    var v = (opt && opt.merge) ? Object.assign({}, read(this.path) || {}, data) : data;
    try { localStorage.setItem(P + this.path, JSON.stringify(v)); }
    catch (e) { var q = new Error('Stockage plein'); q.code = 'quota_exceeded'; return Promise.reject(q); }
    fire(this.path); return Promise.resolve();
  };
  Doc.prototype.update = function (data) { return this.set(data, { merge: true }); };
  Doc.prototype.delete = function () { localStorage.removeItem(P + this.path); fire(this.path); return Promise.resolve(); };
  Doc.prototype.onSnapshot = function (cb, err) {
    var p = this.path, s = { path: p, run: function () { try { cb(docSnap(p)); } catch (e) { if (err) err(e); } } };
    subs.push(s); setTimeout(s.run, 0);
    return function () { subs = subs.filter(function (x) { return x !== s; }); };
  };
  Doc.prototype.acquire = function () { return Promise.resolve({ acquired: true, release: function () { return Promise.resolve(); } }); };

  var db = { collection: function (c) { return new Query(c); }, doc: function (p) { return new Doc(p); } };
  var downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: 'application/octet-stream' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = o.filename || 'fichier';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return Promise.resolve();
    }
  };
  window.claude = { local: true, use: function (name) { return Promise.resolve(name === 'db' ? db : name === 'downloads' ? downloads : null); } };

  /* Bouton d'import dans l'app (nécessaire sur iPhone : l'icône de l'écran d'accueil
     a son propre stockage, séparé de Safari). Affiché quand l'app est vide, ou avec ?import dans l'adresse. */
  var hasData = function () { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(P) === 0) return true; } return false; };
  function importBar() {
    if (hasData() && !/[?&#]import/.test(location.href)) return;
    var bar = document.createElement('div');
    bar.setAttribute('style', 'position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:99999;display:flex;gap:8px;align-items:center;padding:12px;border-radius:14px;background:#0b4f9e;color:#fff;font:600 15px/1.3 system-ui,-apple-system,sans-serif;box-shadow:0 6px 24px #0006');
    bar.innerHTML = '<span style="flex:1">Importer mes données dans cette app</span>' +
      '<label style="background:#fff;color:#0b4f9e;padding:9px 12px;border-radius:10px;cursor:pointer">Choisir le fichier<input type="file" accept=".json,application/json" style="display:none"></label>' +
      '<button type="button" aria-label="Fermer" style="background:none;border:0;color:#fff;font-size:22px;padding:0 4px">×</button>';
    bar.querySelector('button').onclick = function () { bar.remove(); };
    bar.querySelector('input').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (t) {
        var j = JSON.parse(t), src = (j && j.localStorage) || {}, n = 0;
        Object.keys(src).forEach(function (k) { if (k.indexOf(P) === 0) { localStorage.setItem(k, JSON.stringify(src[k])); n++; } });
        if (!n) { alert('Ce fichier ne contient pas de données pour cette app.'); return; }
        alert('Import réussi (' + n + ' éléments).'); location.replace(location.pathname);
      }).catch(function () { alert('Ce fichier ne peut pas être importé.'); });
    };
    document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', importBar); else importBar();
})();
