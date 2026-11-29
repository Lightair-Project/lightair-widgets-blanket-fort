// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Blanket Fort's theme (four seasons) and icons, shared by every widget in the pack.
var BF = (function () {
  var root = document.documentElement;
  var P = {
    autumn: ['#F6EEDD', '#3B2A20', '#A8472D', '#55694D', '#E3D3B4'],
    winter: ['#EAF0F2', '#22313A', '#2F6283', '#4F7A76', '#CBD8DD'],
    spring: ['#F4F1DF', '#33402B', '#A63F66', '#4F7A38', '#DDE3BE'],
    summer: ['#FBF1D5', '#3E3220', '#A8461A', '#2F6F69', '#F0DDA6']
  };
  function theme(f) {
    var c = P[f.season] || P.autumn;
    var acc = f.accent && String(f.accent).toLowerCase() !== '#a8472d' ? f.accent : c[2];
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--paper', c[0]); set('--ink', c[1]); set('--acc', acc); set('--sage', c[3]); set('--wool', c[4]);
    set('--s', String((+f.textSize || 100) / 100));
    set('--pa', String((f.plateOpacity == null ? 96 : +f.plateOpacity) / 100));
    root.classList.toggle('still', f.ambience === false);
  }
  Kit.onFields(theme);

  var paths = {
    follow: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    sub: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
    paid: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5v9M9.6 10.4c0-1.6 4.8-1.6 4.8 0S9.6 12.4 9.6 14s4.8 1.6 4.8 0',
    gift: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20',
    cheer: 'M12 3l8 6-8 12L4 9zM4 9h16M9 9l3 12 3-12',
    raid: 'M5 21V4M5 5h13l-3 4.5 3 4.5H5',
    redeem: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5C8.5 7.5 8 3.5 11 4.5c1 .5 1 3 1 3zM12 7.5c3.5 0 4-4 1-3-1 .5-1 3-1 3z',
    chat: 'M4 5h16v11H11l-4 4v-4H4z'
  };
  function icon(name, size) {
    var s = size || 22;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (paths[name] || '') + '"/></svg>';
  }
  var NAMES = ['#A8472D', '#2F6F69', '#2C5F9E', '#7A4F9A', '#8A5A00', '#A03A5E'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  // months from an event's headline: "7 months" (or '')
  function months(e) { return e && Kit.kind(e) === 'sub' ? Kit.amount(e) : ''; }
  // what an event says under the name
  function line(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'followed';
      case 'sub': return a ? 'subscribed, ' + a : 'subscribed';
      case 'paid': return 'sent ' + a;
      case 'cheer': return 'cheered ' + a;
      case 'raid': return 'raided with ' + (e.kind.viewers || 0);
      case 'redeem': return 'picked ' + (e.headline || e.text || 'a reward');
      default: return '';
    }
  }
  function dots(n, on, cls) {
    var h = '';
    for (var i = 0; i < n; i++) h += '<i class="' + (cls || 'sd') + (i === on ? ' on' : '') + '"></i>';
    return h;
  }
  return { icon: icon, nameColour: nameColour, line: line, months: months, dots: dots };
})();

// Blanket Fort pomodoro: focus rounds with tea breaks. Its state lives in Lightair's storage
// (phase, round, running, endAt, remaining), so it survives the page reloading.
// Buttons: start, pause, skip (to the next part), reset.
var CIRC = 2 * Math.PI * 82;
function cfg() {
  var f = Kit.fields();
  return {
    focus: Math.max(1, +f.focusMin || 25) * 60000, brk: Math.max(1, +f.breakMin || 5) * 60000,
    long: Math.max(1, +f.longBreakMin || 15) * 60000, rounds: Math.max(1, Math.min(8, +f.rounds || 4))
  };
}
function total(phase, c) { return phase === 'focus' ? c.focus : phase === 'long' ? c.long : c.brk; }
function state() {
  var c = cfg(), phase = Kit.get('phase', 'focus'), round = Math.min(c.rounds, Math.max(1, +Kit.get('round', 1))), running = Kit.get('running', false);
  var tot = total(phase, c), end = Kit.get('endAt', null), rem = Kit.get('remaining', null);
  var ms = running && end ? end - Date.now() : rem != null ? rem : tot;
  return { c: c, phase: phase, round: round, running: running, total: tot, ms: Math.max(0, ms) };
}
// the part after this one; it carries on by itself, except after the last long break
function advance() {
  var s = state(), now = Date.now();
  if (s.phase === 'focus') {
    var p = s.round >= s.c.rounds ? 'long' : 'break';
    Kit.put('phase', p); Kit.put('running', true); Kit.put('endAt', now + total(p, s.c)); Kit.put('remaining', null);
  } else if (s.phase === 'break') {
    Kit.put('phase', 'focus'); Kit.put('round', s.round + 1); Kit.put('running', true); Kit.put('endAt', now + s.c.focus); Kit.put('remaining', null);
  } else {
    Kit.put('phase', 'focus'); Kit.put('round', 1); Kit.put('running', false); Kit.put('endAt', null); Kit.put('remaining', null);
  }
}
function draw() {
  var s = state(), c = s.c;
  var el = Math.max(0, Math.min(1, 1 - s.ms / s.total));
  document.getElementById('left').textContent = clk(Math.ceil(s.ms / 1000));
  var ring = document.getElementById('ring');
  ring.setAttribute('stroke-dasharray', CIRC.toFixed(1));
  ring.setAttribute('stroke-dashoffset', (CIRC * (1 - el)).toFixed(1));
  var ph = document.getElementById('phase');
  ph.textContent = s.phase === 'focus' ? 'Focus' : s.phase === 'long' ? 'Long break' : 'Tea break';
  document.getElementById('round').textContent = s.phase === 'focus' ? 'Round ' + s.round + ' of ' + c.rounds : s.phase === 'long' ? 'All ' + c.rounds + ' rounds done' : 'Rest after round ' + s.round;
  var h = '';
  for (var i = 1; i <= c.rounds; i++) {
    var cls = s.phase === 'focus' ? (i < s.round ? 'd' : i === s.round ? 'n' : '') : (i <= s.round ? 'd' : '');
    h += '<i class="dt ' + cls + '"></i>';
  }
  document.getElementById('dots').innerHTML = h;
  var then = s.phase === 'focus' ? (s.round >= c.rounds ? 'then a ' + Math.round(c.long / 60000) + ' minute long break' : 'then a ' + Math.round(c.brk / 60000) + ' minute tea break')
    : s.phase === 'long' ? 'well done, you did it' : 'then round ' + (s.round + 1) + ' of ' + c.rounds;
  document.getElementById('then').textContent = then;
  if (s.running && s.ms <= 0) advance();
}
lightair.on('button', function (name) {
  var s = state();
  if (name === 'start' && !s.running) { Kit.put('running', true); Kit.put('endAt', Date.now() + (s.ms || s.total)); Kit.put('remaining', null); }
  if (name === 'pause' && s.running) { Kit.put('running', false); Kit.put('remaining', s.ms); Kit.put('endAt', null); }
  if (name === 'skip') advance();
  if (name === 'reset') { Kit.put('phase', 'focus'); Kit.put('round', 1); Kit.put('running', false); Kit.put('endAt', null); Kit.put('remaining', null); }
  draw();
});
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 250);

// minutes always two digits: 04:32
function clk(s) { var c = Kit.clock(s); return /^\d:/.test(c) ? "0" + c : c; }
