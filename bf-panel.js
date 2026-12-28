/* PolyTrack Run Improver - page script. Loaded before the game. */
(function () {
  if (window.__bfLoaded) return;
  window.__bfLoaded = true;
  var SCRIPT_BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : location.href;

  // ------------------------------------------------------------------ input format
  // One line per change: "<ms>,<keys>"  e.g.  10,wa   124,w   300,
  // <ms> = millisecond (since the start of the run) at which the held keys become <keys>.
  // w = forward, a = left, s = brake/reverse, d = right, r = reset. Empty keys = nothing held.
  var KEYBIT = { w: 1, d: 2, s: 4, a: 8, r: 16 };
  function maskToKeys(m) { return (m & 1 ? 'w' : '') + (m & 8 ? 'a' : '') + (m & 4 ? 's' : '') + (m & 2 ? 'd' : '') + (m & 16 ? 'r' : ''); }
  function masksToText(masks, len) {
    var out = [], prev = 0, n = len || masks.length;
    for (var i = 0; i < n; i++) { if (masks[i] !== prev) { out.push(i + ',' + maskToKeys(masks[i])); prev = masks[i]; } }
    return out.join('\n');
  }
  function textToMasks(text) {
    var toks = String(text).split(/[\s;]+/).filter(Boolean), ev = [], last = 0;
    for (var i = 0; i < toks.length; i++) {
      var m = /^(\d+),([wasdrWASDR]*)$/.exec(toks[i]);
      if (!m) throw new Error('Cannot read "' + toks[i] + '". Use lines like 10,wa');
      var mask = 0, ks = m[2].toLowerCase();
      for (var k = 0; k < ks.length; k++) mask |= KEYBIT[ks[k]];
      ev.push([parseInt(m[1], 10), mask]); if (parseInt(m[1], 10) > last) last = parseInt(m[1], 10);
    }
    ev.sort(function (a, b) { return a[0] - b[0]; });
    var masks = new Uint8Array(last + 2), cur = 0, p = 0;
    for (var f = 0; f < masks.length; f++) { while (p < ev.length && ev[p][0] <= f) { cur = ev[p][1]; p++; } masks[f] = cur; }
    return masks;
  }

  // The car state is a variable-length record (after a 4-byte car id); the pressed keys are its last byte.
  function controlsIndex(u) {
    var fl = u[11], i = 12;
    if (fl & 2) i += 3;
    i += 2 + 12 + 16;
    var imp = u[i]; i += 1 + 4 * imp;
    for (var w = 0; w < 4; w++) if (fl & (8 << w)) i += 24;
    return i + 64 + 4;
  }

  // ------------------------------------------------------------------ capture (hooks the game's physics worker)
  var cars = {}, current = { track: null, lastRun: null, lastFinished: null };
  window.__bfInit = null;
  var OrigWorker = window.Worker;
  window.Worker = function (url, opts) {
    var w = new OrigWorker(url, opts), post = w.postMessage.bind(w);
    w.postMessage = function (m, t) {
      try {
        if (m && m.messageType === 0 && m.trackParts && !window.__bfInit) window.__bfInit = m;
        if (m && m.messageType === 3 && m.carRecording == null) {
          cars[m.carId] = { id: m.carId, masks: [], last: 0, finished: false, finishFrames: -1 };
          current.track = { trackData: m.trackData, mountainVertices: m.mountainVertices, mountainOffset: m.mountainOffset };
          current.lastRun = cars[m.carId]; ui.refresh();
        }
      } catch (e) {}
      return post(m, t);
    };
    w.addEventListener('message', function (e) {
      try {
        var d = e.data;
        if (!d || d.messageType !== 10 || !d.carStateBuffers) return;
        for (var i = 0; i < d.carStateBuffers.length; i++) {
          var u = new Uint8Array(d.carStateBuffers[i]);
          if (u.length < 60) continue;
          var id = (u[0] | u[1] << 8 | u[2] << 16 | u[3] << 24) >>> 0, car = cars[id];
          if (!car || car.finished) continue;
          var fr = u[4] | u[5] << 8 | u[6] << 16;
          if (fr <= car.last) { car.masks = []; }
          car.masks[fr - 1] = u[controlsIndex(u)] & 31; car.last = fr;
          if (u[11] & 2) { car.finished = true; car.finishFrames = u[12] | u[13] << 8 | u[14] << 16; current.lastFinished = car; ui.refresh(); }
        }
      } catch (e) {}
    });
    return w;
  };
  window.Worker.prototype = OrigWorker.prototype;

  // ------------------------------------------------------------------ engine
  function improve(opts) {
    var NW = opts.workers || Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1));
    var slice = opts.sliceMs || 2500, workers = [], stopped = false, t0 = performance.now();
    function say(o) { if (opts.onProgress) opts.onProgress(o); }
    function call(w, msg) {
      return new Promise(function (res, rej) {
        w.onmessage = function (e) { var d = e.data; if (!d || d.bf === 'pong') return; if (d.bf === 'err') rej(new Error(d.msg)); else res(d); };
        w.onerror = function (e) { rej(new Error('worker error: ' + (e.message || e))); };
        w.postMessage(msg);
      });
    }
    function stopAll() { for (var i = 0; i < workers.length; i++) try { workers[i].terminate(); } catch (e) {} }
    var done = (async function () {
      try {
        if (!window.__bfInit) throw new Error('The game has not finished loading yet.');
        var init = Object.assign({}, window.__bfInit, { isRealtime: false });
        for (var i = 0; i < NW; i++) { var w = new OrigWorker(SCRIPT_BASE + 'bf_worker.js'); w.postMessage(init); workers.push(w); }
        say({ phase: 'Starting ' + NW + ' worker(s)...' });
        await Promise.all(workers.map(function (w) {
          return new Promise(function (res) { var iv = setInterval(function () { w.postMessage({ bf: 'ping' }); }, 200); w.onmessage = function (e) { if (e.data && e.data.bf === 'pong') { clearInterval(iv); res(); } }; });
        }));
        var tr = opts.track, C = opts.masks;
        await Promise.all(workers.map(function (w, k) { return call(w, { bf: 'setup', trackData: tr.trackData, mountainVertices: tr.mountainVertices, mountainOffset: tr.mountainOffset, target: opts.target == null ? -1 : opts.target, seed: 1234 + k * 7919 }); }));
        say({ phase: 'Replaying your run...' });
        var v = await call(workers[0], { bf: 'verify', C: C });
        if (v.E < 0) throw new Error('Your run does not finish (or reach the target) when replayed here. The recording may be incomplete.');
        var E0 = v.E, E = E0; C = C.slice(0, E0);
        say({ phase: 'Preparing fast restore points...', E: E, E0: E0 });
        var cal = await call(workers[0], { bf: 'calibrate', C: C, E: E, variants: 10, margin: 3 });
        await Promise.all(workers.map(function (w) { return call(w, { bf: 'baseline', C: C, E: E, pages: cal.pages }); }));
        var bestC = C, tried = 0, passed = 0, acc = 0;
        say({ phase: 'Searching', E: E, E0: E0, tried: 0, passed: 0, acc: 0, elapsed: 0 });
        while (!stopped && (performance.now() - t0) / 1000 < (opts.maxSeconds || 3600)) {
          var rs = await Promise.all(workers.map(function (w) { return call(w, { bf: 'improve', slice: slice }); }));
          var win = -1;
          for (var k = 0; k < rs.length; k++) { tried += rs[k].tried; passed += rs[k].passed; acc += rs[k].acc; if (rs[k].improved && rs[k].E < E) { E = rs[k].E; bestC = rs[k].C; win = k; } }
          if (win >= 0) {
            await Promise.all(workers.map(function (w, k) { return k === win ? Promise.resolve() : call(w, { bf: 'rebase', C: bestC, E: E }); }));
          }
          say({ phase: 'Searching', E: E, E0: E0, tried: tried, passed: passed, acc: acc, elapsed: (performance.now() - t0) / 1000, C: bestC });
        }
        return { E0: E0, E: E, masks: bestC };
      } finally { stopAll(); }
    })();
    return { stop: function () { stopped = true; }, done: done };
  }

  // ------------------------------------------------------------------ small panel
  var ui = (function () {
    var box, status, area, btnImprove, btnPaste, btnStop, btnCopy, head, body, job = null, result = null, collapsed = true;
    function el(tag, css, txt) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (txt) e.textContent = txt; return e; }
    function fmt(f) { return (f / 1000).toFixed(3) + ' s'; }
    function build() {
      box = el('div', 'position:fixed;left:8px;bottom:8px;z-index:2147483647;font:13px/1.35 monospace;color:#fff;background:rgba(15,20,45,.92);border:1px solid #3a4a8a;border-radius:6px;max-width:330px;');
      head = el('div', 'padding:5px 9px;cursor:pointer;user-select:none;', 'Run improver (click)');
      body = el('div', 'padding:6px 9px;display:none;');
      status = el('div', 'margin-bottom:6px;white-space:pre-wrap;', '');
      var row = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;');
      function btn(t, fn) { var b = el('button', 'font:12px monospace;padding:3px 7px;cursor:pointer;', t); b.addEventListener('click', function (e) { e.stopPropagation(); fn(); b.blur(); }); row.appendChild(b); return b; }
      btnImprove = btn('Improve my last run', function () { startFromRun(); });
      btnPaste = btn('Improve pasted inputs', function () { startFromText(); });
      btnStop = btn('Stop', function () { if (job) job.stop(); });
      btnCopy = btn('Copy result', function () { copyResult(); });
      area = el('textarea', 'width:100%;height:90px;box-sizing:border-box;font:12px monospace;', '');
      area.placeholder = 'Paste inputs here, one change per line:\n10,wa\n124,w\n300,';
      ['keydown', 'keyup', 'keypress'].forEach(function (t) { area.addEventListener(t, function (e) { e.stopPropagation(); }); });
      body.appendChild(status); body.appendChild(row); body.appendChild(area);
      box.appendChild(head); box.appendChild(body); document.body.appendChild(box);
      head.addEventListener('click', function () { collapsed = !collapsed; body.style.display = collapsed ? 'none' : 'block'; });
      refresh();
    }
    function refresh() {
      if (!box) return;
      var r = current.lastFinished;
      if (!job) status.textContent = r ? ('Last finished run: ' + fmt(r.finishFrames) + '. Press "Improve my last run".') : 'Finish a run on a track, then press "Improve my last run" (or paste inputs below).';
      btnImprove.disabled = !!job || !r; btnPaste.disabled = !!job; btnStop.disabled = !job; btnCopy.disabled = !result;
    }
    function progress(p) {
      if (p.E == null) { status.textContent = p.phase; return; }
      status.textContent = p.phase + '\nstart: ' + fmt(p.E0) + '   best: ' + fmt(p.E) + '   gained: ' + ((p.E0 - p.E) / 1000).toFixed(3) + ' s\ntried ' + (p.tried || 0) + ', promising ' + (p.passed || 0) + ', accepted ' + (p.acc || 0) + '\n' + Math.round(p.elapsed || 0) + ' s';
      if (p.C) { result = { masks: p.C, E: p.E }; area.value = masksToText(p.C, p.E); btnCopy.disabled = false; }
    }
    function run(masks, tag) {
      if (!current.track) { status.textContent = 'Start the track first (drive it once) so I know which track this is.'; return; }
      result = null;
      job = improve({ track: current.track, masks: masks, onProgress: progress });
      refresh();
      job.done.then(function (r) { status.textContent = 'Finished.\nstart: ' + fmt(r.E0) + '   best: ' + fmt(r.E) + '   gained: ' + ((r.E0 - r.E) / 1000).toFixed(3) + ' s\nThe improved inputs are in the box below.'; result = { masks: r.masks, E: r.E }; area.value = masksToText(r.masks, r.E); })
        ['catch'](function (e) { status.textContent = 'Error: ' + e.message; })
        ['finally'](function () { job = null; refresh(); });
    }
    function startFromRun() { var r = current.lastFinished; if (!r) return; var m = new Uint8Array(r.masks.length); for (var i = 0; i < m.length; i++) m[i] = r.masks[i] || 0; run(m); }
    function startFromText() { try { run(textToMasks(area.value)); } catch (e) { status.textContent = 'Error: ' + e.message; } }
    function copyResult() { area.select(); try { navigator.clipboard.writeText(area.value); } catch (e) { document.execCommand('copy'); } status.textContent = 'Copied.'; }
    document.addEventListener('DOMContentLoaded', build);
    return { refresh: refresh };
  })();

  // ------------------------------------------------------------------ block the online leaderboard server
  try {
    var X = XMLHttpRequest.prototype, oOpen = X.open;
    X.open = function (m, u) { if (String(u).indexOf('vps.kodub.com') >= 0) arguments[1] = 'https://blocked.invalid/'; return oOpen.apply(this, arguments); };
    var oFetch = window.fetch;
    if (oFetch) window.fetch = function (u) { if (String((u && u.url) || u).indexOf('vps.kodub.com') >= 0) return Promise.reject(new TypeError('blocked')); return oFetch.apply(this, arguments); };
  } catch (e) {}

  window.BF = { improve: improve, masksToText: masksToText, textToMasks: textToMasks, state: current, cars: cars };
})();
