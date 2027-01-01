// Recipe page behaviour: tick-off lists, servings scaling (+ Bring link), cooking timers, keep-screen-on, print.
// The home page loads it too, for the timers: a timer shows and rings on every page, whichever recipe started it.
(function () {
  'use strict';
  var key = 'rezepte:' + location.pathname;
  function load() { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
  var stored = true;  // false when the browser cannot store: then timers live on this page only
  function save() { try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) { stored = false; } }
  var st = load(); st.i = st.i || []; st.s = st.s || []; st.t = st.t || [];
  var calm = window.matchMedia('(prefers-reduced-motion:reduce)');

  // --- hold to confirm: for taps that would lose something (running timer, all ticks) ---
  // needed() false = a normal tap is enough; otherwise hold for HOLD ms. A short tap shows a bubble above the button.
  var HOLD = 600, DONE = 750;
  var tip, tipTimer;
  function hideTip() { clearTimeout(tipTimer); if (tip) tip.hidden = true; }
  // The one bubble for all hold buttons. finger = {x, y} of a touch: then it is bigger and sits above the finger,
  // because everything on the button itself is covered. ms = how long it stays (none: until the next change).
  function showTip(btn, text, state, finger, ms) {
    if (!tip) {
      tip = document.createElement('div'); tip.setAttribute('aria-hidden', 'true');
      tip.style.setProperty('--hold', HOLD + 'ms'); document.body.appendChild(tip);
    }
    clearTimeout(tipTimer);
    if (tip.hidden || !tip.className) { tip.className = 'holdtip'; tip.hidden = false; }
    tip.textContent = text;
    tip.classList.toggle('big', !!finger);
    tip.classList.toggle('done', state === 'done');
    var r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth;
    if (state !== 'done') {  // a finished one stays where it was, even when the button is already gone
      var mid = finger ? Math.max(r.left, Math.min(r.right, finger.x)) : r.left + r.width / 2;
      var top = finger ? Math.min(r.top - 14, finger.y - 56) - h : r.top - h - 9, side = false;
      if (finger && top < 8) {  // no room above: beside the finger, on the roomier side
        side = true; top = Math.max(8, finger.y - h / 2); mid = finger.x > vw / 2 ? finger.x - 48 - w / 2 : finger.x + 48 + w / 2;
      }
      tip._mid = mid; tip.style.top = top + 'px'; tip.classList.toggle('side', side);
    }
    var left = Math.max(8, Math.min(vw - w - 8, tip._mid - w / 2));
    tip.style.left = left + 'px';
    tip.style.setProperty('--arrow', Math.max(14, Math.min(w - 14, tip._mid - left)) + 'px');
    void tip.offsetWidth; tip.classList.toggle('press', state === 'press');
    if (ms) tipTimer = setTimeout(hideTip, ms);
  }
  function hint(btn, finger) { showTip(btn, 'Gedrückt halten', '', finger, 1800); }
  document.addEventListener('pointerdown', hideTip, true);
  window.addEventListener('scroll', function () { if (tip && !tip.classList.contains('done')) hideTip(); }, { passive: true });
  // says: [while holding, when it worked]
  function hold(btn, needed, act, says) {
    var timer = null, swallow = false, firedTimer, finger = null;
    btn.classList.add('hold');
    btn.style.setProperty('--hold', HOLD + 'ms');
    function start() {
      if (timer || !needed()) return;
      btn.classList.add('holding'); btn.classList.toggle('touch', !!finger);
      if (finger) showTip(btn, says[0], 'press', finger);
      timer = setTimeout(function () { end(); swallow = true; fired(); act(true); }, HOLD);
    }
    // it worked: a green tick covers the button for a moment, plus a short buzz where the browser can (not on iPhones)
    function fired() {
      if (navigator.vibrate) navigator.vibrate(60);
      if (finger) showTip(btn, says[1], 'done', finger, 1500);
      btn.classList.remove('fired'); void btn.offsetWidth; btn.classList.add('fired');
      clearTimeout(firedTimer); firedTimer = setTimeout(function () { btn.classList.remove('fired'); }, DONE);
    }
    function end() { clearTimeout(timer); timer = null; btn.classList.remove('holding'); }
    btn.addEventListener('pointerdown', function (e) {
      swallow = false; if (e.button !== 0) return;
      finger = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : null;
      start();
      if (timer) try { btn.setPointerCapture(e.pointerId); } catch (er) {}
    });
    // a finger or mouse may drift while holding; only clearly leaving the button cancels
    btn.addEventListener('pointermove', function (e) {
      if (!timer) return;
      var r = btn.getBoundingClientRect(), x = e.clientX, y = e.clientY, d = 24;
      if (x < r.left - d || x > r.right + d || y < r.top - d || y > r.bottom + d) { end(); hint(btn, finger); }
    });
    // forget a finished hold shortly after release, in case the browser sends no click for it
    btn.addEventListener('pointerup', function () {
      if (finger && timer) hint(btn, finger);
      else if (finger && swallow) { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 1000); }  // time to see it once the finger is gone
      setTimeout(function () { swallow = false; }, 400);
    });
    btn.addEventListener('pointercancel', function () { if (timer) hideTip(); });
    ['pointerup', 'pointercancel', 'blur'].forEach(function (n) { btn.addEventListener(n, end); });
    btn.addEventListener('contextmenu', function (e) { if (timer || swallow) e.preventDefault(); });
    btn.addEventListener('keydown', function (e) {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if (e.repeat) { e.preventDefault(); return; }
      swallow = false; finger = null;
      if (needed()) { e.preventDefault(); start(); }
    });
    btn.addEventListener('keyup', function (e) {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if (timer) { e.preventDefault(); end(); hint(btn); } else if (swallow) { e.preventDefault(); swallow = false; }
    });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (swallow) { swallow = false; return; }
      // detail 0 = click from a screen reader or voice control, which cannot hold
      if (!needed() || e.detail === 0) act(); else hint(btn, finger);
    });
  }

  // --- ingredients tick-off ---
  var boxes = document.querySelectorAll('ul.check input');
  boxes.forEach(function (b, i) {
    b.checked = st.i.indexOf(i) > -1;
    b.addEventListener('change', function () {
      b.classList.toggle('just', b.checked);
      st.i = []; boxes.forEach(function (x, j) { if (x.checked) st.i.push(j); }); save(); canReset();
    });
  });

  // --- steps tick-off, first open step is highlighted ---
  var steps = document.querySelectorAll('ol.steps li');
  function canReset() { var r = document.getElementById('reset'); if (r) r.disabled = !(st.i.length + st.s.length); }
  function mark() {
    canReset();
    var cur = false;
    steps.forEach(function (li, i) {
      var d = st.s.indexOf(i) > -1;
      li.classList.toggle('done', d);
      li.classList.toggle('current', !d && !cur);
      if (!d && !cur) cur = true;
      li.setAttribute('aria-checked', d);
    });
  }
  steps.forEach(function (li, i) {
    li.setAttribute('role', 'checkbox'); li.tabIndex = 0;
    function t() { var k = st.s.indexOf(i); if (k > -1) st.s.splice(k, 1); else st.s.push(i); li.classList.toggle('just', k < 0); save(); mark(); }
    li.addEventListener('click', function (e) { if (e.target.closest('a,button')) return; t(); });
    li.addEventListener('keydown', function (e) { if (e.target !== li) return; if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); t(); } });
  });
  mark();
  var reset = document.getElementById('reset');
  if (reset) {
    hold(reset, function () { return st.i.length + st.s.length > 0; }, function () {
      st.i = []; st.s = []; save(); boxes.forEach(function (b) { b.checked = false; }); mark();
    }, ['Zurücksetzen', 'Zurückgesetzt']);
  }

  // --- servings ---
  var out = document.getElementById('servings');
  var bring = document.getElementById('bring');
  var note = document.querySelector('.scaled-note');
  if (out) {
    var base = +out.dataset.base, n = st.n || base;
    var qtys = document.querySelectorAll('.qty[data-a]');
    var FR = [[.25, '¼'], [.5, '½'], [.75, '¾']];
    var num = function (v, unit) {
      var u = unit.split(' ')[0];
      if (u === 'g' || u === 'ml') {
        if (v >= 1000) return String(Math.round(v / 50) * 50);
        if (v >= 100) return String(Math.round(v / 10) * 10);
        if (v >= 20) return String(Math.round(v / 5) * 5);
        return String(Math.round(v));
      }
      if (!u && v >= 1) return String(Math.round(v));
      if (u === 'l' || u === 'kg') return String(Math.round(v * 10) / 10).replace('.', ',');
      var w = Math.floor(v), f = v - w, q = Math.round(f * 4) / 4;
      if (q === 1) { w++; q = 0; }
      var fr = ''; FR.forEach(function (p) { if (p[0] === q) fr = p[1]; });
      if (!w && !fr) return '¼';
      return (w ? String(w) : '') + fr;
    };
    // Changed digits roll to the new value; the element ends up as plain text again.
    var roll = function (el, to, up, animate) {
      var from = el._v == null ? el.textContent : el._v;
      el._v = to; clearTimeout(el._t);
      el.textContent = to;
      if (!animate || from === to || calm.matches) return;
      el.textContent = '';
      var shift = from.length - to.length;
      to.split('').forEach(function (c, i) {
        var old = from[i + shift] || '';
        if (c === old || !/[\d¼½¾]/.test(c)) { el.appendChild(document.createTextNode(c)); return; }
        var r = document.createElement('span'), a = document.createElement('span');
        r.className = 'roll' + (up ? '' : ' down'); a.textContent = c; r.appendChild(a);
        if (/[\d¼½¾]/.test(old)) { var o = document.createElement('i'); o.textContent = old; o.setAttribute('aria-hidden', 'true'); r.appendChild(o); }
        el.appendChild(r);
      });
      el._t = setTimeout(function () { el.textContent = to; }, 400);
    };
    function render(dir) {
      roll(out, String(n), dir > 0, !!dir);
      var k = n / base;
      qtys.forEach(function (q) {
        if (!q.dataset.o) q.dataset.o = q.textContent;
        if (k === 1) { roll(q, q.dataset.o, dir > 0, !!dir); return; }
        var d = q.dataset, a = +d.a * k, s = d.pre + num(a, d.unit);
        if (d.b) s += '–' + num(+d.b * k, d.unit);
        roll(q, s + (d.unit ? ' ' + d.unit : ''), dir > 0, !!dir);
      });
      if (bring) bring.href = 'https://api.getbring.com/rest/bringrecipes/deeplink?url=' + encodeURIComponent(bring.dataset.page) +
        '&source=web&baseQuantity=' + base + '&requestedQuantity=' + n;
      if (note) { note.hidden = n === base; note.querySelector('.sn').textContent = n; }
    }
    document.querySelector('.stepper .dec').addEventListener('click', function () { if (n > 1) { n--; st.n = n; save(); render(-1); } });
    document.querySelector('.stepper .inc').addEventListener('click', function () { if (n < 24) { n++; st.n = n; save(); render(1); } });
    render();
  }

  var timers = [];
  // --- keep screen on: by button, and by itself while a timer runs, so the phone does not lock and the alarm rings ---
  var w = document.getElementById('wake'), lock = null, asking = false, manual = false;
  // switched off by hand: holds on the next page too, until all timers are gone
  var off = false; try { off = !!sessionStorage.getItem('rezepte-wach-aus'); } catch (e) {}
  function setOff(v) { off = v; try { if (v) sessionStorage.setItem('rezepte-wach-aus', '1'); else sessionStorage.removeItem('rezepte-wach-aus'); } catch (e) {} }
  function wantAwake() {
    // a timer nobody answers stops counting 10 minutes after it rang, to save the battery
    return !off && (manual || timers.some(function (t) { return t.end > Date.now() - 600000; }));
  }
  function showAwake() { if (w) w.setAttribute('aria-pressed', String(!!lock)); }
  function syncAwake() {
    if (!('wakeLock' in navigator)) return;
    if (!timers.length && !manual && off) setOff(false);
    if (!wantAwake()) { if (lock) { var l = lock; lock = null; l.release(); showAwake(); } return; }
    if (lock || asking || document.visibilityState !== 'visible') return;
    asking = true;
    navigator.wakeLock.request('screen').then(function (l) {
      asking = false; lock = l; showAwake();
      l.addEventListener('release', function () { if (lock === l) { lock = null; showAwake(); } });
      if (!wantAwake()) syncAwake();
    }, function () { asking = false; });  // refused, e.g. low battery: the next tap tries again
  }
  if ('wakeLock' in navigator) {
    if (w) {
      w.hidden = false;
      w.addEventListener('click', function () { if (lock) { manual = false; setOff(true); } else { manual = true; setOff(false); } syncAwake(); });
    }
    document.addEventListener('visibilitychange', syncAwake);
    document.addEventListener('pointerdown', function (e) { if (!w || !w.contains(e.target)) syncAwake(); });
  }

  // --- timers ---
  var bar = document.getElementById('timerbar'), audio;
  // several tabs know the same timer: only one of them beeps
  function myTurn() {
    try {
      if (Date.now() - localStorage.getItem('rezepte-piep') < 3000) return false;
      if (audio && audio.state === 'running') localStorage.setItem('rezepte-piep', Date.now());
    } catch (e) {}
    return true;
  }
  function beep() {
    if (!myTurn()) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, .35, .7].forEach(function (t) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(.0001, audio.currentTime + t);
        g.gain.exponentialRampToValueAtTime(.4, audio.currentTime + t + .02);
        g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + t + .3);
        o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .32);
      });
    } catch (e) {}
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  }
  function fmt(s) { s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
  // One row per timer: step number, name, time, +1, stop. Rows are updated in place and every column has a
  // fixed width, so the buttons never move. New rows go on top: the bar grows upwards, older rows stay put.
  var say = document.getElementById('timersay'), COLORS = 4;
  var chipsAll = [].slice.call(document.querySelectorAll('button.timer'));
  function running(t) { return t.end > Date.now(); }
  // Each recipe keeps its timers in its own entry. t.key says which; a timer of another recipe has no t.btn here.
  function pack(k) {
    return timers.filter(function (t) { return t.key === k; }).map(function (t) {
      return { b: t.b, name: t.name, end: t.end, total: t.total, c: t.c, step: t.step, min: t.min, from: t.from, at: t.at };
    });
  }
  function keep(k) {
    if (k && k !== key) {
      try { var o = JSON.parse(localStorage.getItem(k)) || {}; o.t = pack(k); localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}
    } else { st.t = pack(key); save(); }
    syncAwake();
  }
  // Extra time that makes sense for the length of the timer in the recipe. "extra" shows only where there is room.
  function plusSteps(min) {
    var s = min < 10 ? [1, 3] : min < 30 ? [5, 1] : min < 60 ? [5, 10] : [10, 30];
    return s.map(function (m, i) { return { m: m, extra: i > 0 }; }).sort(function (a, b) { return a.m - b.m; });
  }
  function plusText(m) { return m === 1 ? 'eine Minute mehr' : m + ' Minuten mehr'; }
  function row(t) {
    var el = document.createElement('div');
    el.innerHTML = '<button type="button" class="go"><b></b><span></span></button><time></time>' +
      plusSteps(t.min).map(function (p) {
        return '<button type="button" class="plus' + (p.extra ? ' extra' : '') + '" data-m="' + p.m + '">+' + p.m + '<small>Min.</small></button>';
      }).join('') + '<button type="button" class="x"></button>';
    t.el = el; t.go = el.children[0]; t.time = el.children[1]; t.x = el.lastChild; t.plus = [].slice.call(el.querySelectorAll('.plus'));
    t.label = t.go.children[1]; t.el.dataset.b = t.b;
    el.className = 't tc' + t.c;
    t.go.children[0].textContent = t.step; t.label.textContent = t.name;
    if (!t.btn) {
      var f = document.createElement('small'); f.textContent = t.from; t.label.insertBefore(f, t.label.firstChild); el.classList.add('far');
    }
    t.go.setAttribute('aria-label', t.name + ', zu Schritt ' + t.step + (t.btn ? '' : ' von ' + t.from));
    t.go.onclick = function () {
      if (!t.btn) { location.href = t.key.slice(8) + '#zeit-' + t.b; return; }
      t.btn.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
    };
    // like stop: hold while the timer runs, a tap is enough once it rings
    t.plus.forEach(function (b) {
      var m = +b.dataset.m;
      hold(b, function () { return running(t); }, function () {
        if (running(t)) { t.end += m * 60000; t.total += m * 60000; } else { t.end = Date.now() + m * 60000; t.total = m * 60000; }
        t.next = 0; keep(t.key); draw();
        say.textContent = t.name + ': ' + plusText(m);
        t.el.classList.remove('more'); void t.el.offsetWidth; t.el.classList.add('more');
      }, ['+' + m + ' Min.', '+' + m + ' Min.']);
    });
    hold(t.x, function () { return running(t); }, function (held) { stop(t, held); }, ['Stoppen', 'Gestoppt']);
    bar.insertBefore(el, bar.firstChild);
  }
  function add(t) {
    if (t.btn) {
      t.key = key; t.b = chipsAll.indexOf(t.btn); t.name = t.btn.dataset.name; t.min = +t.btn.dataset.min;
      t.from = document.querySelector('h1').textContent;
      t.step = Array.prototype.indexOf.call(steps, t.btn.closest('li')) + 1;
      t.btn.classList.add('running', 'tc' + t.c);
    }
    timers.push(t); row(t); fit();
  }
  function fit() {
    bar.hidden = !bar.children.length;
    document.documentElement.style.setProperty('--timerbar', bar.offsetHeight + 'px');
  }
  window.addEventListener('resize', fit);
  function draw() {
    timers.forEach(function (t) {
      var left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000)), on = left > 0;
      if (t.shown === left + '/' + t.total) return;
      t.shown = left + '/' + t.total;
      t.el.classList.toggle('ring', !on);
      t.time.textContent = on ? fmt(left) : 'Fertig';
      t.x.textContent = on ? '✕' : 'OK';
      t.plus.forEach(function (b) { b.setAttribute('aria-label', t.name + ': ' + plusText(+b.dataset.m) + (on ? ', gedrückt halten' : '')); });
      t.x.setAttribute('aria-label', t.name + (on ? ': stoppen, gedrückt halten' : ': fertig, schließen'));
      var p = Math.min(100, Math.max(0, 100 - left * 100000 / t.total)).toFixed(2) + '%';
      if (t.btn) t.btn.style.setProperty('--p', p);
      t.el.style.setProperty('--p', p);
    });
  }
  // gone: it was stopped on another page, so nothing is left to store
  // held: the row says "Gestoppt" for a moment, then folds away
  function stop(t, held, gone) {
    var i = timers.indexOf(t); if (i < 0) return;
    timers.splice(i, 1);
    if (held) {
      t.el.classList.add('gone'); t.time.textContent = 'Gestoppt'; say.textContent = t.name + ': gestoppt';
      setTimeout(function () {
        t.el.style.height = t.el.offsetHeight + 'px'; void t.el.offsetWidth; t.el.classList.add('fold');
        setTimeout(function () { t.el.remove(); fit(); }, calm.matches ? 0 : 200);
      }, DONE);
    } else t.el.remove();
    if (t.btn) { t.btn.classList.remove('running', 'tc' + t.c); t.btn.style.removeProperty('--p'); }
    fit(); if (!gone) keep(t.key);
  }
  function tick() {
    var now = Date.now(), ring = false;
    timers.forEach(function (t) {
      if (t.end > now) return;
      if (!t.next) say.textContent = 'Timer fertig: ' + t.name;
      if (!t.next || now >= t.next) { t.next = now + 10000; ring = true; }
    });
    if (ring) beep();
    if (lock && !wantAwake()) syncAwake();
    draw();
  }
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { sync(); tick(); } });
  function wakeAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume(); } catch (e) {} }
  ['pointerdown', 'click'].forEach(function (n) { document.addEventListener(n, function () { if (timers.length) wakeAudio(); }); });

  chipsAll.forEach(function (btn) {
    function mine() { return timers.filter(function (t) { return t.btn === btn; })[0]; }
    // tap starts; while it runs, stopping needs a hold; once it rings, a tap is enough
    hold(btn, function () { var t = mine(); return !!t && running(t); }, function (held) {
      var t = mine();
      if (t) { stop(t, held); return; }
      wakeAudio();
      var ms = Math.round(btn.dataset.min * 60) * 1000, used = timers.map(function (x) { return x.c; }), c = 0;
      while (c < COLORS && used.indexOf(c) > -1) c++;
      if (c === COLORS) c = timers.length % COLORS;
      add({ btn: btn, at: Date.now(), end: Date.now() + ms, total: ms, c: c }); keep(); draw();
    }, ['Stoppen', 'Gestoppt']);
  });
  // Bring this page in line with what is stored: timers of all recipes, also after one was changed in another tab or
  // before coming back here. Ones that ended over an hour ago are dropped.
  function sync() {
    if (!stored) return;
    var want = {}, list = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (k.indexOf('rezepte:/') !== 0) continue;
        var o; try { o = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
        (o && o.t || []).forEach(function (t) {
          if (!(t.end > Date.now() - 3600000)) return;
          var btn = k === key ? chipsAll[t.b] : null;
          if (k === key && !(btn && btn.dataset.name === t.name)) return;
          want[k + '#' + t.b] = t; list.push({ k: k, t: t, btn: btn });
        });
      }
    } catch (e) { return; }
    timers.slice().forEach(function (t) { if (!want[t.key + '#' + t.b]) stop(t, false, true); });
    list.sort(function (a, b) { return (a.t.at || 0) - (b.t.at || 0); }).forEach(function (x) {
      var o = x.t, t = timers.filter(function (t) { return t.key === x.k && t.b === o.b; })[0];
      if (t) { if (t.end !== o.end) { t.end = o.end; t.total = o.total; t.next = 0; } return; }
      add({ btn: x.btn, key: x.k, b: o.b, name: o.name, at: o.at, end: o.end, total: o.total, c: o.c, step: o.step || '•', min: o.min || o.total / 60000, from: o.from || 'Anderes Rezept' });
    });
    st.t = pack(key); syncAwake(); draw();
  }
  window.addEventListener('storage', function (e) { if (!e.key || e.key.indexOf('rezepte:/') === 0) sync(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) { sync(); tick(); } });
  sync(); tick();
  // came from a timer row on another page: show its step
  var at = /^#zeit-(\d+)$/.exec(location.hash);
  if (at && chipsAll[+at[1]]) {
    chipsAll[+at[1]].scrollIntoView({ block: 'center' });
    history.replaceState(null, '', location.pathname + location.search);
  }

  // --- print, video (load YouTube only when opened) ---
  var p = document.getElementById('print'); if (p) p.addEventListener('click', function () { window.print(); });
  var v = document.querySelector('.video-wrap');
  if (v) v.addEventListener('toggle', function () { var f = v.querySelector('iframe'); if (v.open && !f.src) f.src = f.dataset.src; });
})();
