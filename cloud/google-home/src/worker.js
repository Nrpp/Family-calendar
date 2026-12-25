// Google Home propio para el calendario familiar.
//
// Google Home  ──(OAuth + fulfillment)──▶  este Worker  ◀──(WebSocket saliente)──  Raspberry Pi
//
// - La Raspberry se conecta ella sola a /pi (con la clave FC_SECRET) y se queda escuchando: en casa no
//   se abre nada nuevo.
// - Cada orden de «Control por voz» es un interruptor (SWITCH + OnOff) en Google Home.
// - Para vincular la cuenta de Google se pide el PIN de la familia, que comprueba la propia Raspberry.
// - Sin límites de órdenes por minuto (solo los del plan gratis de Cloudflare, muy por encima).
import { DurableObject } from 'cloudflare:workers';

const CLIENT_ID = 'calendario-familiar';
const REDIRECTS = [/^https:\/\/oauth-redirect\.googleusercontent\.com\/r\/[\w.-]+$/, /^https:\/\/oauth-redirect-sandbox\.googleusercontent\.com\/r\/[\w.-]+$/];
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}
const sha = async text => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const rand = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
function same(a, b) { a = String(a || ''); b = String(b || ''); if (!a || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// El secreto del cliente OAuth se saca de FC_SECRET: así solo hay una clave que guardar
const clientSecret = env => hmac(env.FC_SECRET, 'google-client').then(h => h.slice(0, 40));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(body) {
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Calendario familiar</title><style>body{font-family:system-ui,sans-serif;background:#eef2f8;margin:0;display:grid;place-items:center;min-height:100vh}
.c{background:#fff;border-radius:22px;padding:28px;max-width:340px;box-shadow:0 10px 40px #0002;text-align:center}h1{font-size:1.3rem}
input{font-size:1.6rem;text-align:center;letter-spacing:.3em;width:100%;box-sizing:border-box;padding:.5rem;border:1px solid #ccd;border-radius:12px}
button{margin-top:14px;width:100%;padding:.8rem;font-size:1.05rem;border:0;border-radius:12px;background:#0a84ff;color:#fff}.e{color:#c00}</style>
<div class="c">${body}</div></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });
}

export default {
  async fetch(req, env) {
    if (!env.FC_SECRET || env.FC_SECRET.length < 24) return new Response('Falta la clave FC_SECRET (npx wrangler secret put FC_SECRET)', { status: 500 });
    const url = new URL(req.url);
    const stub = env.HOUSE.get(env.HOUSE.idFromName('casa'));
    if (url.pathname === '/') return page('<h1>🏠 Calendario familiar</h1><p>Este es el enlace del calendario con Google Home.</p>');
    if (url.pathname === '/privacidad') return page(`<h1>Política de privacidad</h1><div style="text-align:left;font-size:.95rem;line-height:1.45">
      <p>«Calendario familiar» es un proyecto privado de una familia para manejar con la voz la pantalla del calendario de su casa. No es un servicio público.</p>
      <p><b>Qué datos se usan:</b> solo los nombres de las órdenes de voz (por ejemplo «Calendario») y las peticiones de Google Home para activarlas. No se guardan grabaciones, ni datos personales, ni la cuenta de Google.</p>
      <p><b>Dónde:</b> en Cloudflare (este servicio) y en el calendario de la propia casa. No se comparten con nadie ni se usan para publicidad.</p>
      <p><b>Cómo borrarlos:</b> desvinculando «Calendario familiar» en la app Google Home, que borra los permisos.</p></div>`);
    if (['/pi', '/auth', '/token', '/fulfillment'].includes(url.pathname)) return stub.fetch(req);
    return new Response('No encontrado', { status: 404 });
  }
};

export class House extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.pending = new Map();
    // El «ping» de la Raspberry se contesta sin despertar al objeto (gratis)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  pi() { return this.ctx.getWebSockets('pi')[0] || null; }
  ask(msg, ms = 6000) {
    const ws = this.pi(); if (!ws) return Promise.resolve(null);
    const rid = rand(8);
    return new Promise(resolve => {
      const t = setTimeout(() => { this.pending.delete(rid); resolve(null); }, ms);
      this.pending.set(rid, r => { clearTimeout(t); this.pending.delete(rid); resolve(r); });
      try { ws.send(JSON.stringify(Object.assign({ rid }, msg))); } catch (e) { clearTimeout(t); resolve(null); }
    });
  }

  async fetch(req) {
    const url = new URL(req.url), p = url.pathname;
    if (p === '/pi') return this.piConnect(req);
    if (p === '/auth') return this.auth(req, url);
    if (p === '/token') return this.token(req);
    if (p === '/fulfillment') return this.fulfill(req);
    return new Response('No encontrado', { status: 404 });
  }

  // ---- La Raspberry
  piConnect(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Solo WebSocket', { status: 426 });
    const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!same(auth, this.env.FC_SECRET)) return new Response('Clave incorrecta', { status: 401 });
    for (const old of this.ctx.getWebSockets('pi')) try { old.close(4000, 'Otra conexión'); } catch (e) {}
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, ['pi']);
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, data) {
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (m.t === 'devices' && Array.isArray(m.list)) {
      const list = m.list.filter(d => d && d.id && d.name).slice(0, 200).map(d => ({ id: String(d.id).slice(0, 40), name: String(d.name).slice(0, 60) }));
      await this.ctx.storage.put('devices', list);
      return;
    }
    if (m.rid && this.pending.has(m.rid)) this.pending.get(m.rid)(m);
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'adiós'); } catch (e) {} }
  webSocketError() {}

  // ---- OAuth (vincular la cuenta de Google)
  async auth(req, url) {
    const q = req.method === 'POST' ? Object.fromEntries(await req.formData()) : Object.fromEntries(url.searchParams);
    const { client_id, redirect_uri, state = '', response_type } = q;
    if (client_id !== CLIENT_ID || response_type !== 'code' || !REDIRECTS.some(r => r.test(redirect_uri || ''))) return page('<h1>Enlace no válido</h1>');
    const form = err => page(`<h1>🏠 Calendario familiar</h1><p>Para conectar Google Home, escribe el <b>PIN de la familia</b>.</p>
      ${err ? `<p class="e">${esc(err)}</p>` : ''}<form method="post"><input name="pin" inputmode="numeric" autocomplete="off" maxlength="8" autofocus required>
      <input type="hidden" name="client_id" value="${esc(client_id)}"><input type="hidden" name="redirect_uri" value="${esc(redirect_uri)}">
      <input type="hidden" name="state" value="${esc(state)}"><input type="hidden" name="response_type" value="code"><button>Conectar</button></form>`);
    if (req.method !== 'POST') return form('');
    const fails = (await this.ctx.storage.get('pinFails')) || { n: 0, t: Date.now() };
    if (Date.now() - fails.t > 15 * 60e3) { fails.n = 0; fails.t = Date.now(); }
    if (fails.n >= 5) return form('Demasiados intentos. Espera 15 minutos.');
    const r = await this.ask({ t: 'checkPin', pin: String(q.pin || '').slice(0, 8) });
    if (!r) return form('La Raspberry no está conectada. Enciéndela y vuelve a probar.');
    if (!r.ok) { fails.n++; await this.ctx.storage.put('pinFails', fails); return form('PIN incorrecto'); }
    await this.ctx.storage.delete('pinFails');
    const code = rand();
    await this.ctx.storage.put('code:' + await sha(code), { exp: Date.now() + 5 * 60e3, redirect_uri });
    const to = new URL(redirect_uri); to.searchParams.set('code', code); to.searchParams.set('state', state);
    return Response.redirect(to.toString(), 302);
  }
  async token(req) {
    if (req.method !== 'POST') return json({ error: 'invalid_request' }, 400);
    const ct = req.headers.get('Content-Type') || '';
    const q = ct.includes('json') ? await req.json() : Object.fromEntries(await req.formData());
    let id = q.client_id, sec = q.client_secret;
    const basic = (req.headers.get('Authorization') || '').match(/^Basic\s+(.+)$/i);
    if (basic) { const [a, b] = atob(basic[1]).split(':'); id = decodeURIComponent(a); sec = decodeURIComponent(b || ''); }
    if (id !== CLIENT_ID || !same(sec, await clientSecret(this.env))) return json({ error: 'invalid_client' }, 401);
    const S = this.ctx.storage;
    const issueAccess = async () => { const at = rand(); await S.put('at:' + await sha(at), { exp: Date.now() + 24 * 3600e3 }); return at; };
    if (q.grant_type === 'authorization_code') {
      const key = 'code:' + await sha(q.code || ''), c = await S.get(key);
      if (!c || c.exp < Date.now()) return json({ error: 'invalid_grant' }, 400);
      await S.delete(key);
      const rt = rand(); await S.put('rt:' + await sha(rt), { at: Date.now() });
      return json({ token_type: 'Bearer', access_token: await issueAccess(), refresh_token: rt, expires_in: 24 * 3600 });
    }
    if (q.grant_type === 'refresh_token') {
      if (!(await S.get('rt:' + await sha(q.refresh_token || '')))) return json({ error: 'invalid_grant' }, 400);
      // Limpieza de tokens caducados de vez en cuando
      if (Math.random() < 0.1) { const all = await S.list({ prefix: 'at:' }); for (const [k, v] of all) if (v.exp < Date.now()) await S.delete(k); }
      return json({ token_type: 'Bearer', access_token: await issueAccess(), expires_in: 24 * 3600 });
    }
    return json({ error: 'unsupported_grant_type' }, 400);
  }

  // ---- Lo que pide Google Home
  async fulfill(req) {
    if (req.method !== 'POST') return json({ error: 'POST' }, 405);
    const at = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const tok = at && await this.ctx.storage.get('at:' + await sha(at));
    if (!tok || tok.exp < Date.now()) return json({ error: 'invalid_token' }, 401);
    const body = await req.json(), requestId = body.requestId, input = (body.inputs || [])[0] || {};
    const devices = (await this.ctx.storage.get('devices')) || [];
    const online = !!this.pi();
    switch (input.intent) {
      case 'action.devices.SYNC':
        return json({ requestId, payload: { agentUserId: 'familia', devices: devices.map(d => ({
          id: d.id, type: 'action.devices.types.SWITCH', traits: ['action.devices.traits.OnOff'],
          name: { name: d.name, defaultNames: [d.name] }, willReportState: false,
          attributes: { commandOnlyOnOff: true },
          deviceInfo: { manufacturer: 'Calendario familiar', model: 'orden de voz' }
        })) } });
      case 'action.devices.QUERY': {
        const out = {};
        for (const d of (input.payload && input.payload.devices) || []) out[d.id] = { online, on: false, status: online ? 'SUCCESS' : 'OFFLINE' };
        return json({ requestId, payload: { devices: out } });
      }
      case 'action.devices.EXECUTE': {
        const ok = [], off = [], ws = this.pi();
        for (const c of (input.payload && input.payload.commands) || []) {
          const wantsOn = (c.execution || []).some(e => e.command === 'action.devices.commands.OnOff' && e.params && e.params.on !== false);
          for (const d of c.devices || []) {
            if (!ws) { off.push(d.id); continue; }
            if (wantsOn) try { ws.send(JSON.stringify({ t: 'press', id: d.id })); } catch (e) { off.push(d.id); continue; }
            ok.push(d.id);
          }
        }
        const commands = [];
        if (ok.length) commands.push({ ids: ok, status: 'SUCCESS', states: { online: true, on: false } });
        if (off.length) commands.push({ ids: off, status: 'OFFLINE', errorCode: 'deviceOffline' });
        return json({ requestId, payload: { commands } });
      }
      case 'action.devices.DISCONNECT': {
        for (const pre of ['at:', 'rt:']) { const all = await this.ctx.storage.list({ prefix: pre }); for (const k of all.keys()) await this.ctx.storage.delete(k); }
        return json({});
      }
    }
    return json({ requestId, payload: { errorCode: 'notSupported' } });
  }
}
