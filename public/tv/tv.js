/* Página de la tele: pregunta a la Raspberry cada poco si hay un aviso y lo enseña en grande.
   JavaScript sencillo a propósito: el navegador de las teles Samsung antiguas es viejo. */
(function () {
  var q = location.search.replace(/^\?/, '').split('&').reduce(function (o, p) { var kv = p.split('='); o[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); return o; }, {});
  var KEY = q.k || '';
  var $ = function (id) { return document.getElementById(id); };
  var DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var offset = 0, shownId = '', members = {}, actx = null;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var okPhoto = function (p) { return typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };

  function av(m) {
    if (!m) return '';
    var c = /^#[0-9a-f]{3,8}$/i.test(m.color || '') ? m.color : '#7ee0ff';
    return '<span class="av" style="background:' + c + '">' + (okPhoto(m.photo) ? '<img src="' + m.photo + '">' : esc(m.emoji || m.name.charAt(0))) + '</span>';
  }

  function chime() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var t = actx.currentTime + 0.05;
      [880, 1108.7, 1318.5].forEach(function (f, i) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.frequency.value = f; g.gain.setValueAtTime(0, t + i * 0.18); g.gain.linearRampToValueAtTime(0.25, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.18 + 1.2);
        o.connect(g); g.connect(actx.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 1.3);
      });
    } catch (e) { /* sin sonido */ }
  }

  function tick() {
    var d = new Date(Date.now() + offset);
    $('clock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var dt = DAYS[d.getDay()] + ', ' + d.getDate() + ' de ' + MONTHS[d.getMonth()];
    $('date').textContent = dt.charAt(0).toUpperCase() + dt.slice(1);
  }

  var until = 0, total = 0;
  function render(s) {
    members = {}; (s.members || []).forEach(function (m) { members[m.id] = m; });
    $('fam').textContent = s.family || '';
    var a = s.a;
    if (!a) { $('ann').className = 'hidden'; $('idle').className = ''; shownId = ''; return; }
    $('idle').className = 'hidden';
    if (a.id !== shownId) {
      shownId = a.id;
      $('a-emoji').textContent = a.emoji || '📣';
      $('a-text').textContent = a.text || '';
      var from = members[a.from], t = new Date(a.ts);
      $('a-from').innerHTML = (from ? av(from) + ' ' + esc(from.name) + ' · ' : '') + pad(t.getHours()) + ':' + pad(t.getMinutes());
      $('ann').className = ''; void $('ann').offsetWidth; $('ann').className = 'in';
      total = Math.max(1000, s.until - s.serverTime); until = Date.now() + total;
      chime();
    }
    var ans = a.answers || {}, html = '';
    for (var id in ans) if (members[id]) html += '<div>' + av(members[id]) + esc(members[id].name) + ': ' + esc(ans[id]) + '</div>';
    $('a-ans').innerHTML = html;
  }
  function bar() {
    if (!shownId || !total) return;
    var p = Math.max(0, Math.min(1, (until - Date.now()) / total));
    $('a-bar').style.transform = 'scaleX(' + p + ')';
  }

  function poll() {
    var x = new XMLHttpRequest();
    x.open('GET', '/api/tv/state?k=' + encodeURIComponent(KEY) + '&a=' + encodeURIComponent(q.a || '') + '&_=' + Date.now());
    x.timeout = 5000;
    x.onload = function () { try { var s = JSON.parse(x.responseText); offset = s.serverTime - Date.now(); render(s); } catch (e) {} setTimeout(poll, 1500); };
    x.onerror = x.ontimeout = function () { setTimeout(poll, 4000); };
    x.send();
  }
  tick(); setInterval(tick, 1000); setInterval(bar, 200); poll();
})();
