'use strict';
// Google Home propio: la Raspberry se conecta ella sola (WebSocket saliente) al Worker de Cloudflare
// (cloud/google-home) y se queda escuchando. En casa no se abre nada.
const crypto = require('crypto');
const WebSocket = require('ws');

function createCloudVoice({ store, getUrl, buttons, press, checkPin, onState = () => {}, log = () => {} }) {
  const state = { configured: false, connected: false, error: '', url: '', since: 0 };
  let ws = null, retryT = 0, pingT = 0, wait = 3000, stopped = true, lastUrl = '';

  function secret() {
    const s = store.secrets.cloudVoice = store.secrets.cloudVoice || {};
    if (!s.key) { s.key = crypto.randomBytes(24).toString('base64url'); store.saveNow && store.saveNow(); }
    return s.key;
  }
  const clientSecret = () => crypto.createHmac('sha256', secret()).update('google-client').digest('hex').slice(0, 40);
  const clean = u => String(u || '').trim().replace(/\/+$/, '');
  const set = patch => { Object.assign(state, patch); onState(); };

  function sendDevices() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: 'devices', list: buttons().filter(b => b && b.id && b.name).map(b => ({ id: b.id, name: String(b.name).trim() })) }));
  }
  function connect() {
    clearTimeout(retryT);
    const base = clean(getUrl());
    state.url = base; state.configured = !!base;
    if (!base || stopped) { set({ connected: false }); return; }
    if (!/^(https:\/\/[\w.-]+|http:\/\/(localhost|127\.0\.0\.1):\d+)$/.test(base)) { set({ connected: false, error: 'La dirección tiene que empezar por https://' }); return; }
    let c;
    try { c = new WebSocket(base.replace(/^http/, 'ws') + '/pi', { headers: { Authorization: 'Bearer ' + secret() }, handshakeTimeout: 15000 }); }
    catch (e) { set({ connected: false, error: e.message }); return schedule(); }
    ws = c;
    c.on('open', () => {
      wait = 3000; set({ connected: true, error: '', since: Date.now() }); log('Google Home (nube): conectado');
      sendDevices();
      clearInterval(pingT); pingT = setInterval(() => { try { c.send('ping'); } catch (e) {} }, 30e3);
    });
    c.on('unexpected-response', (req, res) => { set({ error: res.statusCode === 401 ? 'La clave no coincide con la de Cloudflare (FC_SECRET).' : `La nube contestó ${res.statusCode}. ¿Está bien la dirección?` }); try { c.terminate(); } catch (e) {} });
    c.on('message', data => {
      const t = String(data); if (t === 'pong') return;
      let m; try { m = JSON.parse(t); } catch (e) { return; }
      if (m.t === 'press') { const b = buttons().find(x => x.id === m.id); if (b) { log('Google Home (nube): ' + b.name); press(b); } }
      else if (m.t === 'checkPin') c.send(JSON.stringify({ rid: m.rid, ok: !!checkPin(String(m.pin || '')) }));
    });
    c.on('error', e => { if (!state.error) state.error = e.message; });
    c.on('close', code => {
      clearInterval(pingT);
      if (ws === c) ws = null;
      set({ connected: false, error: code === 4000 ? 'Otra Raspberry se ha conectado con la misma clave.' : state.error });
      schedule();
    });
  }
  function schedule() { if (stopped) return; clearTimeout(retryT); retryT = setTimeout(connect, wait); wait = Math.min(wait * 2, 5 * 60e3); }

  function refresh() {
    const u = clean(getUrl());
    if (u !== lastUrl) { lastUrl = u; stopped = !u; wait = 3000; if (ws) { try { ws.close(); } catch (e) {} ws = null; } state.error = ''; connect(); }
    else sendDevices();
    if (!u) set({ configured: false, connected: false, url: '' });
  }
  function stop() { stopped = true; clearTimeout(retryT); clearInterval(pingT); if (ws) try { ws.close(); } catch (e) {} ws = null; }
  // Datos para la consola de Google y Cloudflare (solo para la app, con sesión)
  function info() { return { key: secret(), clientId: 'calendario-familiar', clientSecret: clientSecret(), url: clean(getUrl()) }; }
  return { refresh, stop, info, state: () => Object.assign({}, state), sendDevices };
}

module.exports = { createCloudVoice };
