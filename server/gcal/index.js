'use strict';
// Escribir en Google Calendar mediante un script de Google Apps Script que la familia pega en su cuenta.
// Las direcciones ICS secretas solo sirven para leer; este script es el que crea, cambia y borra.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEMPLATE = fs.readFileSync(path.join(__dirname, 'script.gs'), 'utf8');

// El id del calendario va dentro de su dirección ICS secreta: .../calendar/ical/<id>/private-xxx/basic.ics
function calIdFromUrl(u) {
  const m = String(u || '').match(/calendar\.google\.com\/calendar\/ical\/([^/]+)\//i);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
}

function createGcal({ store }) {
  const sec = () => (store.secrets.gcal = store.secrets.gcal || {});
  function key() { if (!sec().key) { sec().key = crypto.randomBytes(24).toString('base64url'); store.saveNow(); } return sec().key; }
  const script = () => TEMPLATE.replace('__CLAVE__', key());

  async function call(payload, url = sec().url) {
    if (!url) throw new Error('Google Calendar no está conectado');
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30000);
    let res, txt;
    try {
      // Google responde con una redirección: fetch la sigue y trae la respuesta del script
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: key() }, payload)), redirect: 'follow', signal: ctrl.signal });
      txt = await res.text();
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'Google tarda demasiado en responder' : 'No se pudo conectar con Google: ' + e.message); }
    finally { clearTimeout(t); }
    let j;
    try { j = JSON.parse(txt); } catch (e) {
      if (/accounts\.google\.com|ServiceLogin|Iniciar sesión|Sign in/i.test(txt)) throw new Error('El script no está abierto a «Cualquier usuario». Revisa el paso 4.');
      throw new Error('La dirección no es la del script (debe acabar en /exec)');
    }
    if (j.error === 'clave') throw new Error('La clave del script no coincide: vuelve a copiar el script desde la app');
    if (j.error) throw new Error(j.error);
    return j;
  }

  async function connect(url) {
    url = String(url || '').trim();
    const testOk = process.env.FC_GCAL_TEST === '1' && /^http:\/\/127\.0\.0\.1:\d+\/exec$/.test(url); // solo para pruebas
    if (!testOk && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('Pega la dirección de la «Aplicación web»: empieza por https://script.google.com/macros/s/ y acaba en /exec');
    const r = await call({ a: 'list' }, url);
    sec().url = url; sec().calendars = r.calendars || []; sec().tz = r.tz; sec().at = Date.now();
    store.save();
    return r;
  }
  function disconnect() { delete sec().url; delete sec().calendars; store.save(); }
  async function refreshList() { if (!sec().url) return; try { const r = await call({ a: 'list' }); sec().calendars = r.calendars || []; store.save(); } catch (e) { console.warn('[google]', e.message); } }

  // Qué calendarios ICS de la app se pueden escribir: los de Google que están en la cuenta conectada
  function writable(feeds) {
    if (!sec().url) return [];
    const ids = new Set((sec().calendars || []).map(c => c.id));
    return (feeds || []).filter(f => ids.has(calIdFromUrl(f.url))).map(f => f.id);
  }
  function status(feeds) {
    const google = (feeds || []).filter(f => calIdFromUrl(f.url));
    return { connected: !!sec().url, calendars: (sec().calendars || []).length, writable: writable(feeds), googleFeeds: google.map(f => f.id) };
  }

  const save = (feed, ev, id) => call({ a: 'save', cal: calIdFromUrl(feed.url), ev, id: id || '' });
  const remove = (feed, id) => call({ a: 'delete', cal: calIdFromUrl(feed.url), id });

  return { script, connect, disconnect, refreshList, writable, status, save, remove, calIdFromUrl };
}

module.exports = { createGcal, calIdFromUrl };
