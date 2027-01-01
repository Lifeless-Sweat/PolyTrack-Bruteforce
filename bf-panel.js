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
          current.lastRun = cars[m.carId]; ui.refresh(true);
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
          if (u[11] & 2) { car.finished = true; car.finishFrames = u[12] | u[13] << 8 | u[14] << 16; current.lastFinished = car; ui.refresh(true); }
        }
      } catch (e) {}
    });
    return w;
  };
  window.Worker.prototype = OrigWorker.prototype;

  // ------------------------------------------------------------------ engine
  function improve(opts) {
    var NW = opts.workers || Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    var slice = opts.sliceMs || 2500, workers = [], stopped = false, t0 = performance.now();
    function secs() { return Math.round((performance.now() - t0) / 1000); }
    function say(o) { o.elapsed = o.elapsed == null ? (performance.now() - t0) / 1000 : o.elapsed; if (opts.onProgress) opts.onProgress(o); }
    function call(w, msg) {
      return new Promise(function (res, rej) {
        w.onmessage = function (e) { var d = e.data; if (!d || d.bf === 'pong') return; if (d.bf === 'err') rej(new Error(d.msg)); else if (d.err) rej(new Error(d.err)); else res(d); };
        w.onerror = function (e) { rej(new Error('A worker crashed (' + (e.message || 'probably out of memory') + '). Try fewer workers.')); };
        w.postMessage(msg);
      });
    }
    function stopAll() { for (var i = 0; i < workers.length; i++) try { workers[i].terminate(); } catch (e) {} }
    var done = (async function () {
      try {
        if (!window.__bfInit) throw new Error('The game has not finished loading yet.');
        var init = Object.assign({}, window.__bfInit, { isRealtime: false });
        say({ phase: 'Starting ' + NW + ' worker(s)...' });
        for (var i = 0; i < NW; i++) { var w = new OrigWorker(SCRIPT_BASE + 'bf_worker.js'); w.postMessage(init); workers.push(w); }
        await Promise.all(workers.map(function (w) {
          return new Promise(function (res) { var iv = setInterval(function () { w.postMessage({ bf: 'ping' }); }, 200); w.onmessage = function (e) { if (e.data && e.data.bf === 'pong') { clearInterval(iv); res(); } }; });
        }));
        var tr = opts.track, C = opts.masks;
        await Promise.all(workers.map(function (w, k) { return call(w, { bf: 'setup', trackData: tr.trackData, mountainVertices: tr.mountainVertices, mountainOffset: tr.mountainOffset, target: opts.target == null ? -1 : opts.target, seed: 1234 + k * 7919 }); }));
        say({ phase: 'Replaying your run (1/2)...' });
        var prep = await call(workers[0], { bf: 'prepare', C: C, margin: 6 });
        if (prep.E < 0) throw new Error('Your run does not reach the finish when replayed here. The recording may have gaps (for example if the tab was slow or in the background while you drove). Finish a clean run with this tab in front and try again.');
        var E0 = prep.E, E = E0; C = C.slice(0, E0);
        var note = (opts.expectFrames && Math.abs(opts.expectFrames - E0) > 1) ? ('Note: the game timed your run at ' + opts.expectFrames + ' ms but the replay here gives ' + E0 + ' ms, so the copy is not exact.') : '';
        say({ phase: 'Preparing the search (2/2)...', E: E, E0: E0, note: note });
        await Promise.all(workers.map(function (w) { return call(w, { bf: 'baseline', C: C, E: E, pages: prep.pages }); }));
        var bestC = C, tried = 0, passed = 0, acc = 0;
        say({ phase: 'Searching', E: E, E0: E0, tried: 0, passed: 0, acc: 0, note: note });
        while (!stopped && (performance.now() - t0) / 1000 < (opts.maxSeconds || 3600)) {
          var rs = await Promise.all(workers.map(function (w) { return call(w, { bf: 'improve', slice: slice }); }));
          var win = -1;
          for (var k = 0; k < rs.length; k++) { tried += rs[k].tried; passed += rs[k].passed; acc += rs[k].acc; if (rs[k].improved && rs[k].E < E) { E = rs[k].E; bestC = rs[k].C; win = k; } }
          if (win >= 0) await Promise.all(workers.map(function (w, k) { return k === win ? Promise.resolve() : call(w, { bf: 'rebase', C: bestC, E: E }); }));
          say({ phase: 'Searching', E: E, E0: E0, tried: tried, passed: passed, acc: acc, C: bestC, note: note });
        }
        return { E0: E0, E: E, masks: bestC, note: note };
      } finally { stopAll(); }
    })();
    return { stop: function () { stopped = true; }, done: done };
  }


  // ------------------------------------------------------------------ drive a track from scratch (no run needed)
  function searchAlone(opts) {
    var NW = opts.workers || Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    var beamW = opts.beam || 48, seg = opts.seg || 100, actions = [1, 9, 3, 0, 8, 2, 4];
    var workers = [], stopped = false, t0 = performance.now();
    function say(o) { o.elapsed = (performance.now() - t0) / 1000; if (opts.onProgress) opts.onProgress(o); }
    function call(w, msg) {
      return new Promise(function (res, rej) {
        w.onmessage = function (e) { var d = e.data; if (!d || d.bf === 'pong') return; if (d.bf === 'err') rej(new Error(d.msg)); else res(d); };
        w.onerror = function (e) { rej(new Error('A worker crashed (' + (e.message || 'probably out of memory') + '). Try fewer workers.')); };
        w.postMessage(msg);
      });
    }
    function stopAll() { for (var i = 0; i < workers.length; i++) try { workers[i].terminate(); } catch (e) {} }
    var done = (async function () {
      try {
        if (!window.__bfInit) throw new Error('The game has not finished loading yet.');
        var init = Object.assign({}, window.__bfInit, { isRealtime: false });
        say({ phase: 'Starting ' + NW + ' worker(s)...' });
        for (var i = 0; i < NW; i++) { var w = new OrigWorker(SCRIPT_BASE + 'bf_worker.js'); w.postMessage(init); workers.push(w); }
        await Promise.all(workers.map(function (w) {
          return new Promise(function (res) { var iv = setInterval(function () { w.postMessage({ bf: 'ping' }); }, 200); w.onmessage = function (e) { if (e.data && e.data.bf === 'pong') { clearInterval(iv); res(); } }; });
        }));
        var tr = opts.track, meshes = {}, detectors = {};
        window.__bfInit.trackParts.forEach(function (p) { meshes[p.id] = p.vertices; if (p.detector) detectors[p.id] = { type: p.detector.type, center: Array.prototype.slice.call(p.detector.center), size: Array.prototype.slice.call(p.detector.size) }; });
        await Promise.all(workers.map(function (w, k) { return call(w, { bf: 'setup', trackData: tr.trackData, mountainVertices: tr.mountainVertices, mountainOffset: tr.mountainOffset, target: -1, seed: 99 + k * 7919 }); }));
        say({ phase: 'Reading the track...' });
        var fi = await Promise.all(workers.map(function (w) { return call(w, { bf: 'field', meshes: meshes, detectors: detectors, g: 1.5, stepMax: 2.0, gapMax: 3 }); }));
        var info = fi[0], conn = info.stages.filter(function (s) { return s.connected; }).length;
        say({ phase: 'Track read: ' + conn + ' of ' + info.stages.length + ' stretches follow the road' });
        var cal = await call(workers[0], { bf: 'bcalibrate', runs: 3, frames: 12000, margin: 8 });
        var pages = cal.pages;
        var roots = await Promise.all(workers.map(function (w) { return call(w, { bf: 'bsetpages', pages: pages }); }));
        var beam = [{ delta: roots[0].root, id: 0 }], all = [{ parent: -1, action: -1 }];
        var saves = [], limits = new Map(), bestEver = -1e9, localBest = -1e9, itLocal = 0, recoveries = 0, it = 0, best = null, cellFirst = new Map(), lineageSteps = Math.max(2, Math.round(1200 / seg)), total = info.total || 1, topProg = 0;
        while (!stopped && (performance.now() - t0) / 1000 < (opts.maxSeconds || 900)) {
          it++;
          var chunks = Array.from({ length: NW }, function () { return []; });
          beam.forEach(function (nd, i) { chunks[i % NW].push(nd); });
          var rs = await Promise.all(chunks.map(function (c, wi) { return c.length === 0 ? Promise.resolve({ children: [], leak: { grew: false, pages: [] } }) : call(workers[wi], { bf: 'bexpand', nodes: c.map(function (x) { return { delta: x.delta }; }), actions: actions, seg: seg, keep: beamW * 3 }); }));
          var leaked = new Set(), grew = false;
          rs.forEach(function (r) { if (r.leak.grew) grew = true; r.leak.pages.forEach(function (p) { leaked.add(p); }); });
          if (grew) throw new Error('This track makes the physics use more memory than the fast restore supports.');
          if (leaked.size > 0) {
            var oldPages = pages, set = new Set(pages);
            leaked.forEach(function (p) { for (var k = -1; k <= 1; k++) set.add(p + k); });
            pages = Array.from(set).filter(function (p) { return p >= 0; }).sort(function (a, b) { return a - b; });
            var oldSet = new Set(oldPages), added = pages.filter(function (p) { return !oldSet.has(p); });
            var got = await call(workers[0], { bf: 'bgetpages', pages: added });
            var baseOf = new Map(added.map(function (p, i) { return [p, got.data[i]]; })), oldIdx = new Map(oldPages.map(function (p, i) { return [p, i]; }));
            var seenNodes = new Set();
            var allNodes = beam.slice(); saves.forEach(function (sv) { sv.nodes.forEach(function (nd) { allNodes.push(nd); }); });
            allNodes.forEach(function (nd) {
              if (seenNodes.has(nd)) return; seenNodes.add(nd);
              var nu = new Uint8Array(pages.length * 4096);
              pages.forEach(function (p, i) { if (oldIdx.has(p)) nu.set(nd.delta.subarray(oldIdx.get(p) * 4096, oldIdx.get(p) * 4096 + 4096), i * 4096); else nu.set(baseOf.get(p), i * 4096); });
              nd.delta = nu;
            });
            await Promise.all(workers.map(function (w) { return call(w, { bf: 'bsetpages', pages: pages }); }));
            it--; continue;
          }
          var kids = [];
          rs.forEach(function (r, wi) { r.children.forEach(function (ch) { kids.push({ delta: ch.delta, parent: chunks[wi][ch.ni].id, action: ch.ai, score: ch.score, dc: ch.dc }); }); });
          var frameNow = it * seg;
          kids.forEach(function (k) {
            k.pos = Math.floor(k.dc.x / 6) + ',' + Math.floor(k.dc.y / 6) + ',' + Math.floor(k.dc.z / 6);
            k.cell = k.pos + ',' + Math.floor(Math.max(0, k.dc.speed) / 30);
            var first = cellFirst.get(k.pos);
            k.rank = k.score + 0.02 * k.dc.speed - ((first !== undefined && frameNow - first > 1500) ? 1000 : 0);
            var lim = limits.get(k.pos); if (lim !== undefined && k.dc.speed > lim) k.rank -= (k.dc.speed - lim) * 1.0;
          });
          kids.sort(function (a, b) { return b.rank - a.rank; });
          var fins = kids.filter(function (k) { return k.dc.fin; });
          if (fins.length) {
            fins.sort(function (a, b) { return a.dc.ff - b.dc.ff; });
            var f = fins[0]; all.push({ parent: f.parent, action: f.action }); best = { id: all.length - 1, ff: f.dc.ff };
            break;
          }
          var seen = new Set(), next = [], perCell = new Map(), perLine = new Map();
          for (var q = 0; q < kids.length && next.length < beamW; q++) {
            var k = kids[q], pc = perCell.get(k.cell) || 0; if (pc >= 2) continue;
            var anc = k.parent; for (var z = 0; z < lineageSteps && all[anc].parent !== -1; z++) anc = all[anc].parent;
            var lc = perLine.get(anc) || 0; if (lc >= 3) continue;
            var key = Math.round(k.dc.x / 0.7) + ',' + Math.round(k.dc.z / 0.7) + ',' + Math.round(k.dc.speed / 2) + ',' + Math.round(k.dc.qy * 6) + ',' + Math.round(k.dc.qw * 6);
            if (seen.has(key)) continue; seen.add(key);
            k.id = all.length; all.push({ parent: k.parent, action: k.action, pos: k.pos, speed: k.dc.speed });
            if (!cellFirst.has(k.pos)) cellFirst.set(k.pos, frameNow);
            perCell.set(k.cell, pc + 1); perLine.set(anc, lc + 1); next.push(k);
          }
          if (next.length === 0) throw new Error('The search ran out of ideas (every attempt crashed).');
          beam = next; topProg = Math.max(topProg, next[0].score);
          if (next[0].score > bestEver + 2) { bestEver = next[0].score; recoveries = 0; }
          if (next[0].score > localBest + 2) { localBest = next[0].score; itLocal = it; }
          if (it % 10 === 0) saves.push({ it: it, nodes: next.slice(0, 12) });
          if (it - itLocal >= 20 && saves.length >= 2) {
            recoveries++;
            if (recoveries > 60) throw new Error('Stuck: the search could not get past one spot. Try a different track or a wider search.');
            var an = next[0].id;
            for (var z2 = 0; z2 < 40 && all[an] && all[an].parent !== -1; z2++) {
              var nd2 = all[an]; if (nd2.pos !== undefined) { var cur = limits.get(nd2.pos); var nl = Math.max(25, nd2.speed * 0.8); if (cur === undefined || nl < cur) limits.set(nd2.pos, nl); }
              an = nd2.parent;
            }
            var idx = Math.max(0, saves.length - 1 - Math.min(saves.length - 1, 1 + Math.floor(recoveries / 2)));
            beam = saves[idx].nodes.slice(); it = saves[idx].it; saves.length = idx + 1; localBest = beam[0].score; itLocal = it;
            say({ phase: 'Stuck - rewinding and trying another line (' + recoveries + ')', sim: (it * seg) / 1000, pct: Math.max(0, Math.min(99, Math.round(100 * bestEver / total))), speed: 0, pos: [0, 0, 0], cp: 0 });
            continue;
          }
          if (opts.debug) window.__bfDbg = { all: all, top: next[0].id, seg: seg, actions: actions };
          if (it % 5 === 0) say({ phase: 'Driving from scratch', sim: (it * seg) / 1000, pct: Math.max(0, Math.min(99, Math.round(100 * next[0].score / total))), speed: next[0].dc.speed, pos: [next[0].dc.x, next[0].dc.y, next[0].dc.z], cp: next[0].dc.cp, up: 1 - 2 * (next[0].dc.qx * next[0].dc.qx + next[0].dc.qz * next[0].dc.qz), fl: next[0].dc.fl });
        }
        if (!best) throw new Error(stopped ? 'Stopped before a finish was found.' : 'No finish found in time. Try a longer time limit.');
        var acts = [], id = best.id;
        while (all[id].parent !== -1 || all[id].action !== -1) { acts.push(all[id].action); id = all[id].parent; }
        acts.reverse();
        var ctrl = [];
        acts.forEach(function (a) { for (var k = 0; k < seg; k++) ctrl.push(actions[a]); });
        return { masks: Uint8Array.from(ctrl.slice(0, best.ff)), E: best.ff, stages: info.stages };
      } finally { stopAll(); }
    })();
    return { stop: function () { stopped = true; }, done: done };
  }

  // ------------------------------------------------------------------ small panel
  var ui = (function () {
    var box, status, area, workersBox, beamBox, keepBox, btnImprove, btnPaste, btnScratch, btnStop, btnCopy, head, body, job = null, result = null, collapsed = true, sticky = false;
    function el(tag, css, txt) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (txt) e.textContent = txt; return e; }
    function fmt(f) { return (f / 1000).toFixed(3) + ' s'; }
    function noKeys(e) { ['keydown', 'keyup', 'keypress'].forEach(function (t) { e.addEventListener(t, function (x) { x.stopPropagation(); }); }); return e; }
    function btn(parent, t, fn) { var b = el('button', 'font:12px monospace;padding:3px 7px;cursor:pointer;', t); b.addEventListener('click', function (e) { e.stopPropagation(); fn(); b.blur(); }); parent.appendChild(b); return b; }
    function section(title, note) { var d = el('div', 'border-top:1px solid #3a4a8a;margin-top:6px;padding-top:5px;'); d.appendChild(el('div', 'font-weight:bold;', title)); if (note) d.appendChild(el('div', 'font-size:11px;color:#aab;margin-bottom:4px;', note)); return d; }
    function build() {
      box = el('div', 'position:fixed;left:8px;bottom:8px;z-index:2147483647;font:13px/1.35 monospace;color:#fff;background:rgba(15,20,45,.94);border:1px solid #3a4a8a;border-radius:6px;width:340px;max-height:90vh;overflow:auto;');
      head = el('div', 'padding:5px 9px;cursor:pointer;user-select:none;', 'Run improver (click)');
      body = el('div', 'padding:6px 9px;display:none;');
      status = el('div', 'margin-bottom:4px;white-space:pre-wrap;', '');
      var s1 = section('1. Improve a run', 'Finish a run on a track (or paste inputs), then press a button.');
      var r1 = el('div', 'display:flex;flex-wrap:wrap;gap:4px;');
      btnImprove = btn(r1, 'Improve my last run', function () { startFromRun(); });
      btnPaste = btn(r1, 'Improve pasted inputs', function () { startFromText(); });
      s1.appendChild(r1);
      var s2 = section('2. Search from scratch (experimental)', 'Drives the track you started with no run needed. Works best on simple tracks; may not finish hard ones.');
      var r2 = el('div', 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;');
      btnScratch = btn(r2, 'Search this track from scratch', function () { startScratch(); });
      r2.appendChild(el('span', 'font-size:12px;', 'branches:')); beamBox = noKeys(el('input', 'width:40px;font:12px monospace;')); beamBox.type = 'number'; beamBox.min = 8; beamBox.max = 200; beamBox.value = 48; r2.appendChild(beamBox);
      var lab = el('label', 'font-size:12px;display:flex;align-items:center;gap:3px;'); keepBox = el('input', ''); keepBox.type = 'checkbox'; keepBox.checked = true; lab.appendChild(keepBox); lab.appendChild(document.createTextNode('then keep improving it')); r2.appendChild(lab);
      s2.appendChild(r2);
      var s3 = section('Controls');
      var r3 = el('div', 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:4px;');
      btnStop = btn(r3, 'Stop', function () { if (job) job.stop(); });
      btnCopy = btn(r3, 'Copy result', function () { copyResult(); });
      r3.appendChild(el('span', 'font-size:12px;', 'workers:')); workersBox = noKeys(el('input', 'width:34px;font:12px monospace;')); workersBox.type = 'number'; workersBox.min = 1; workersBox.max = 8; workersBox.placeholder = 'auto'; r3.appendChild(workersBox);
      s3.appendChild(r3);
      area = noKeys(el('textarea', 'width:100%;height:80px;box-sizing:border-box;font:12px monospace;', ''));
      area.placeholder = 'Inputs, one change per line:\n10,wa\n124,w\n300,';
      s3.appendChild(area);
      body.appendChild(status); body.appendChild(s1); body.appendChild(s2); body.appendChild(s3);
      box.appendChild(head); box.appendChild(body); document.body.appendChild(box);
      head.addEventListener('click', function () { collapsed = !collapsed; body.style.display = collapsed ? 'none' : 'block'; });
      refresh(true);
    }
    function refresh(idle) {
      if (!box) return;
      var r = current.lastFinished;
      if (idle && !job && !sticky) status.textContent = r ? ('Last finished run: ' + fmt(r.finishFrames) + '.') : (current.track ? 'Track ready. Finish a run to improve it, or search from scratch.' : 'Start a track first.');
      btnImprove.disabled = !!job || !r; btnPaste.disabled = !!job; btnScratch.disabled = !!job || !current.track; btnStop.disabled = !job; btnCopy.disabled = !result;
    }
    function progress(p) {
      var t = '(' + Math.round(p.elapsed || 0) + ' s)';
      if (p.sim != null) { status.textContent = p.phase + ' ' + t + '\ndriven ' + p.sim.toFixed(1) + ' s of the track, about ' + p.pct + '% of the way'; return; }
      if (p.E == null) { status.textContent = p.phase + '  ' + t; return; }
      status.textContent = p.phase + '  ' + t + '\nstart: ' + fmt(p.E0) + '   best: ' + fmt(p.E) + '   gained: ' + ((p.E0 - p.E) / 1000).toFixed(3) + ' s\ntried ' + (p.tried || 0) + ', promising ' + (p.passed || 0) + ', accepted ' + (p.acc || 0) + (p.note ? '\n' + p.note : '');
      if (p.C) { result = { masks: p.C, E: p.E }; area.value = masksToText(p.C, p.E); btnCopy.disabled = false; }
    }
    function runImprove(masks, expect, prefix) {
      result = null; sticky = false;
      var nw = parseInt(workersBox.value, 10) || undefined;
      job = improve({ track: current.track, masks: masks, expectFrames: expect, workers: nw, onProgress: function (p) { if (prefix) p.phase = prefix + p.phase; progress(p); } });
      refresh();
      job.done.then(function (r) {
        var g = ((r.E0 - r.E) / 1000).toFixed(3);
        status.textContent = (r.E < r.E0 ? 'Done. Gained ' + g + ' s' : 'Done. No faster version found yet - try again, or let it run longer.') + '\nstart: ' + fmt(r.E0) + '   best: ' + fmt(r.E) + (r.note ? '\n' + r.note : '') + '\nThe inputs are in the box below.';
        result = { masks: r.masks, E: r.E }; area.value = masksToText(r.masks, r.E); sticky = true;
      })['catch'](function (e) { status.textContent = 'Error: ' + e.message; sticky = true; })
        ['finally'](function () { job = null; refresh(); });
    }
    function startFromRun() {
      var r = current.lastFinished; if (!r) return;
      if (!current.track) { status.textContent = 'Start the track first so I know which track this is.'; return; }
      var m = new Uint8Array(r.masks.length), holes = 0, prev = 0;
      for (var i = 0; i < m.length; i++) { if (r.masks[i] === undefined) { holes++; m[i] = prev; } else { m[i] = r.masks[i]; prev = m[i]; } }
      runImprove(m, r.finishFrames);
      if (holes > 0) status.textContent = 'Warning: ' + holes + ' frames of your run were missed by the recorder (tab too slow?). Results may not match.\n' + status.textContent;
    }
    function startFromText() {
      if (!current.track) { status.textContent = 'Start the track first so I know which track this is.'; return; }
      try { runImprove(textToMasks(area.value), null); } catch (e) { status.textContent = 'Error: ' + e.message; }
    }
    function startScratch() {
      if (!current.track) { status.textContent = 'Start the track first so I know which track this is.'; return; }
      result = null; sticky = false;
      var nw = parseInt(workersBox.value, 10) || undefined, beam = Math.max(8, Math.min(200, parseInt(beamBox.value, 10) || 48));
      var best = 0;
      var sj = searchAlone({ track: current.track, workers: nw, beam: beam, seg: 100, maxSeconds: 1500, onProgress: function (p) { if (p.pct != null) best = Math.max(best, p.pct); progress(p); } });
      job = sj; refresh();
      sj.done.then(function (r) {
        area.value = masksToText(r.masks, r.E);
        result = { masks: r.masks, E: r.E };
        if (keepBox.checked) { job = null; runImprove(r.masks, null, 'Found a ' + fmt(r.E) + ' run. Improving it: '); }
        else { status.textContent = 'Found a run of ' + fmt(r.E) + '. The inputs are in the box below.'; sticky = true; job = null; refresh(); }
      })['catch'](function (e) {
        if (/^Stopped/.test(e.message)) { status.textContent = 'Stopped. It got about ' + best + '% of the way.'; sticky = true; job = null; refresh(); return; }
        status.textContent = 'Could not finish the track from scratch (' + e.message + ')\nIt got about ' + best + '% of the way. Hard tracks (tight sections, jumps) are beyond it for now: drive a run yourself and use "Improve my last run".';
        sticky = true; job = null; refresh();
      });
    }
    function copyResult() { area.select(); try { navigator.clipboard.writeText(area.value); } catch (e) { document.execCommand('copy'); } status.textContent = 'Copied.'; }
    document.addEventListener('DOMContentLoaded', build);
    return { refresh: function (idle) { if (idle) sticky = false; refresh(idle); }, text: function () { return status ? status.textContent : ''; } };
  })();

  // ------------------------------------------------------------------ block the online leaderboard server
  try {
    var X = XMLHttpRequest.prototype, oOpen = X.open;
    X.open = function (m, u) { if (String(u).indexOf('vps.kodub.com') >= 0) arguments[1] = 'https://blocked.invalid/'; return oOpen.apply(this, arguments); };
    var oFetch = window.fetch;
    if (oFetch) window.fetch = function (u) { if (String((u && u.url) || u).indexOf('vps.kodub.com') >= 0) return Promise.reject(new TypeError('blocked')); return oFetch.apply(this, arguments); };
  } catch (e) {}

  window.BF = { statusText: function () { return ui.text(); }, improve: improve, searchAlone: searchAlone, masksToText: masksToText, textToMasks: textToMasks, state: current, cars: cars };
})();
