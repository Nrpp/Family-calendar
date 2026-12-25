'use strict';
// Puente Matter: la Raspberry aparece en Google Home como un grupo de «enchufes» (uno por orden de voz).
// «Ok Google, enciende Calendario» (o una rutina «enséñame el calendario») enciende el enchufe; aquí se
// avisa al servidor y el enchufe se vuelve a apagar solo, para que se pueda repetir.
// Va en un proceso aparte (lo lanza server/voice.js) para que, si falla, el calendario siga funcionando.
const path = require('path');

const send = m => { try { process.send && process.send(m); } catch (e) {} };
let main;
try { main = require('@matter/main'); } catch (e) { send({ t: 'error', code: 'missing', text: 'Falta la librería de Google Home (Matter). Ejecuta: bash scripts/calendario.sh actualizar' }); process.exit(0); }
const { Endpoint, Environment, ServerNode, VendorId, Logger } = main;
const { BridgedDeviceBasicInformationServer } = require('@matter/main/behaviors/bridged-device-basic-information');
const { OnOffPlugInUnitDevice } = require('@matter/main/devices/on-off-plug-in-unit');
const { AggregatorEndpoint } = require('@matter/main/endpoints/aggregator');

const DIR = process.env.FC_MATTER_DIR || path.join(process.cwd(), 'data', 'matter');
const env = Environment.default;
env.vars.set('path.root', DIR);
env.vars.set('storage.path', DIR);
if (process.env.FC_MATTER_IFACE) env.vars.set('mdns.networkInterface', process.env.FC_MATTER_IFACE); // solo la red de casa
try { Logger.defaultLogLevel = Number(process.env.FC_MATTER_LOG || 4); } catch (e) {} // solo errores

const clean = s => String(s || '').replace(/[^\p{L}\p{N} .,'¡!¿?-]/gu, '').trim().slice(0, 32) || 'Calendario';

async function run(list, cfg) {
  const server = await ServerNode.create({
    id: 'calendario',
    network: { port: cfg.port || 5540 },
    commissioning: { passcode: cfg.passcode, discriminator: cfg.discriminator },
    productDescription: { name: 'Calendario familiar', deviceType: AggregatorEndpoint.deviceType },
    basicInformation: {
      vendorName: 'Calendario familiar', vendorId: VendorId(0xfff1), productId: 0x8000,
      nodeLabel: 'Calendario', productName: 'Calendario familiar', productLabel: 'Calendario familiar',
      serialNumber: 'fc-' + cfg.serial, uniqueId: cfg.serial,
    },
  });
  const agg = new Endpoint(AggregatorEndpoint, { id: 'ordenes' });
  await server.add(agg);
  const eps = new Map();
  for (const b of list) {
    const ep = new Endpoint(OnOffPlugInUnitDevice.with(BridgedDeviceBasicInformationServer), {
      id: 'o' + String(b.id).replace(/[^\w]/g, '').slice(0, 20),
      bridgedDeviceBasicInformation: { nodeLabel: clean(b.name), productName: 'Orden de voz', productLabel: clean(b.name), serialNumber: 'fc-' + String(b.id).slice(0, 20), reachable: true },
    });
    await agg.add(ep); eps.set(b.id, ep);
    let t = 0;
    ep.events.onOff.onOff$Changed.on(on => {
      if (!on) return;
      send({ t: 'press', id: b.id });
      clearTimeout(t);
      t = setTimeout(() => ep.set({ onOff: { onOff: false } }).catch(() => {}), 1500); // como un pulsador
    });
  }
  const report = () => {
    const c = server.state.commissioning;
    send({ t: 'state', commissioned: !!c.commissioned, fabrics: Object.values(c.fabrics || {}).map(f => f.label || ('Red ' + f.fabricIndex)),
      qr: c.pairingCodes.qrPairingCode, manual: c.pairingCodes.manualPairingCode });
  };
  server.lifecycle.commissioned.on(report);
  server.lifecycle.decommissioned.on(report);
  try { server.events.commissioning.fabricsChanged.on(report); } catch (e) {}
  // FC_MATTER_OFFLINE=1: solo para pruebas sin red (no se anuncia a Google Home)
  if (process.env.FC_MATTER_OFFLINE === '1') { let pc = {}; try { pc = server.state.commissioning.pairingCodes || {}; } catch (e) {} send({ t: 'state', commissioned: false, fabrics: [], qr: pc.qrPairingCode || 'MT:PRUEBA', manual: pc.manualPairingCode || '0000-000-0000' }); }
  else { await server.start(); report(); }
  process.on('message', async m => {
    if (m && m.t === 'state' && process.env.FC_MATTER_OFFLINE !== '1') report();
    if (m && m.t === 'sim' && process.env.FC_MATTER_OFFLINE === '1') { const ep = eps.get(m.id); if (ep) ep.set({ onOff: { onOff: true } }).then(() => setTimeout(() => send({ t: 'simState', id: m.id, on: ep.state.onOff.onOff }), 2000)).catch(e => send({ t: 'error', code: 'sim', text: e.message })); }
    if (m && m.t === 'reset') { try { await server.erase(); } catch (e) {} send({ t: 'reset-done' }); process.exit(0); }
  });
  const stop = () => server.close().catch(() => {}).finally(() => process.exit(0));
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

process.once('message', m => {
  if (!m || m.t !== 'start') return;
  run(m.list || [], m.cfg || {}).catch(e => { send({ t: 'error', code: 'start', text: String(e && e.message || e) }); setTimeout(() => process.exit(1), 200); });
});
send({ t: 'ready' });
