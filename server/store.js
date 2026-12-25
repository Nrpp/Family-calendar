'use strict';
// Almacén JSON ligero (sin dependencias nativas: ideal para Raspberry Pi).
// Escrituras atómicas y con "debounce" para no desgastar la tarjeta SD.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.FC_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');

fs.mkdirSync(PHOTO_DIR, { recursive: true });

const uid = () => crypto.randomBytes(6).toString('base64url');

// Colecciones tipo lista y documentos tipo objeto.
const LISTS = [
  'members', 'events', 'notes', 'boards', 'chores', 'rewards', 'pointsLog',
  'shopping', 'meals', 'countdowns', 'polls', 'capsules', 'photos', 'timers',
  'routines', 'gratitude', 'extEvents'
,
  // herramientas de casa (public/shared/house.js)
  'pantry', 'staples', 'plants', 'maint', 'pets', 'car', 'stash', 'loans', 'bins', 'meds', 'medkit', 'health', 'docs', 'bills', 'expenses', 'piggy', 'wishes', 'recipes', 'movies', 'plans', 'books', 'packing', 'school', 'habits', 'goals', 'reminders', 'contacts',
  // invitados: vienen a menudo; se detecta si están en casa, pero no usan el mando
  'guests'
];
const OBJECTS = ['settings', 'board', 'moods', 'statuses'];

function today(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function seed() {
  const m1 = uid(), m2 = uid(), m3 = uid();
  return {
    settings: {
      familyName: 'Nuestra familia',
      pin: String(Math.floor(1000 + Math.random() * 9000)),
      requirePin: true,
      allowRemotePairing: false, // emparejar móviles nuevos desde fuera de casa (por Internet)
      location: { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
      quality: 'auto',          // auto | lite | balanced | ultra
      theme: 'blanco',          // blanco | nube | aurora | atardecer | oceano | bosque | noche | navidad | caramelo | auto | photo
      nightStart: '23:00',
      nightEnd: '07:00',
      nightMode: true,
      screensaverMin: 15,
      weekStart: 1,
      wifi: { ssid: '', pass: '', enc: 'WPA' },
      icsFeeds: [],
      sound: true,
      rotateHome: false
    },
    board: { strokes: [], bg: 'glass' },
    moods: {},
    statuses: {},
    members: [
      { id: m1, name: 'Mamá', color: '#ff6b9a', emoji: '🌸', birthday: '' },
      { id: m2, name: 'Papá', color: '#4fc3f7', emoji: '🚀', birthday: '' },
      { id: m3, name: 'Peque', color: '#ffd166', emoji: '🦖', birthday: '' }
    ],
    events: [
      { id: uid(), demo: true, title: 'Cena familiar', start: today(0) + 'T21:00', end: today(0) + 'T22:00', allDay: false, memberIds: [m1, m2, m3], location: 'Casa', notes: '', repeat: { freq: 'weekly', interval: 1 }, created: Date.now() },
      { id: uid(), demo: true, title: 'Natación', start: today(1) + 'T17:30', end: today(1) + 'T18:30', allDay: false, memberIds: [m3], location: 'Polideportivo', notes: 'Llevar gafas', repeat: { freq: 'none' }, created: Date.now() }
    ],
    notes: [
      { id: uid(), demo: true, text: '¡Bienvenidos a vuestro nuevo calendario! Escanead el QR de Ajustes para usar el móvil como mando ✨', color: 'yellow', author: m1, pinned: true, reactions: {}, created: Date.now() }
    ],
    boards: [],
    chores: [
      { id: uid(), title: 'Poner la mesa', memberId: m3, points: 5, freq: 'daily', emoji: '🍽️', lastDone: '', doneBy: '' },
      { id: uid(), title: 'Sacar la basura', memberId: '', points: 10, freq: 'daily', emoji: '🗑️', lastDone: '', doneBy: '' }
    ],
    rewards: [
      { id: uid(), title: 'Elegir la peli del viernes', cost: 30, emoji: '🎬' },
      { id: uid(), title: '30 min extra de juego', cost: 50, emoji: '🎮' }
    ],
    pointsLog: [],
    shopping: [
      { id: uid(), text: 'Leche', qty: '2', cat: 'lácteos', done: false, created: Date.now() },
      { id: uid(), text: 'Pan', qty: '', cat: 'panadería', done: false, created: Date.now() }
    ],
    meals: [],
    countdowns: [],
    polls: [],
    capsules: [],
    photos: [],
    timers: [],
    routines: [
      { id: uid(), name: 'Rutina de mañana', memberId: m3, emoji: '☀️', steps: [
        { id: uid(), text: 'Lavarse la cara', emoji: '💧' },
        { id: uid(), text: 'Vestirse', emoji: '👕' },
        { id: uid(), text: 'Desayunar', emoji: '🥣' },
        { id: uid(), text: 'Lavarse los dientes', emoji: '🪥' },
        { id: uid(), text: 'Preparar la mochila', emoji: '🎒' }
      ], progress: {} }
    ],
    gratitude: [],
    extEvents: []
  };
}

let state;
let secrets = { tokens: {} };

function load() {
  try {
    state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    state = seed();
    console.log('[store] Base de datos nueva creada. PIN del mando:', state.settings.pin);
  }
  const base = seed();
  for (const k of LISTS) if (!Array.isArray(state[k])) state[k] = [];
  for (const k of OBJECTS) if (!state[k] || typeof state[k] !== 'object') state[k] = base[k];
  state.settings = Object.assign({}, base.settings, state.settings);
  if (!Array.isArray(state.board.strokes)) state.board.strokes = [];
  secrets = state._secrets || { tokens: {} };
  delete state._secrets;
  saveNow();
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 800);
}
function saveNow() {
  clearTimeout(saveTimer);
  const tmp = DB_FILE + '.tmp';
  const out = Object.assign({}, state, { _secrets: secrets });
  fs.writeFileSync(tmp, JSON.stringify(out));
  fs.renameSync(tmp, DB_FILE);
}

// Deep merge para documentos. Un valor null borra la clave.
function merge(target, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v === null) delete target[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) merge(target[k], v);
    else target[k] = v;
  }
  return target;
}

/** Aplica una operación genérica. Devuelve el nombre de la colección cambiada o null. */
function applyOp(o) {
  if (!o || typeof o.col !== 'string') return null;
  const { col, op } = o;
  if (LISTS.includes(col) && col !== 'extEvents') {
    const list = state[col];
    if (op === 'add') {
      const item = Object.assign({}, o.item);
      item.id = item.id || uid();
      item.created = item.created || Date.now();
      list.push(item);
      if (list.length > 2000) list.splice(0, list.length - 2000);
    } else if (op === 'update') {
      const it = list.find(x => x.id === o.id);
      if (!it) return null;
      merge(it, o.patch);
      it.id = o.id;
    } else if (op === 'remove') {
      const i = list.findIndex(x => x.id === o.id);
      if (i < 0) return null;
      list.splice(i, 1);
    } else if (op === 'reorder' && Array.isArray(o.ids)) {
      list.sort((a, b) => o.ids.indexOf(a.id) - o.ids.indexOf(b.id));
    } else if (op === 'clearDone') {
      state[col] = list.filter(x => !x.done);
    } else return null;
    save();
    return col;
  }
  if (OBJECTS.includes(col) && op === 'merge') {
    merge(state[col], o.patch);
    save();
    return col;
  }
  return null;
}

/** Versión pública de una colección (la cápsula del tiempo oculta el mensaje hasta su fecha). */
function publicCol(col) {
  if (col === 'members') {
    // «locked»: tiene PIN propio (el PIN, cifrado, se queda en los secretos)
    const pins = secrets.memberPins || {};
    return state.members.map(m => pins[m.id] ? Object.assign({}, m, { locked: true }) : (m.locked ? Object.assign({}, m, { locked: false }) : m));
  }
  if (col === 'capsules') {
    const t = today();
    return state.capsules.map(c => c.openDate <= t ? c : Object.assign({}, c, { message: '', locked: true }));
  }
  if (col === 'photos') {
    // Fotos guardadas por la app + las de la carpeta del USB (sin repetir y sin las ocultas)
    const hidden = new Set(state.settings.hiddenPhotos || []);
    const mine = state.photos.filter(p => !p.usb || extra.photoFiles().has(p.file));
    const known = new Set(mine.map(p => p.file));
    const usb = extra.usbPhotos().filter(p => !known.has(p.file));
    return mine.concat(usb).filter(p => !hidden.has(p.id)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  }
  return state[col];
}
// La carpeta del USB la inyecta index.js
const extra = { usbPhotos: () => [], photoFiles: () => new Set() };
function publicState() {
  const out = {};
  for (const k of LISTS.concat(OBJECTS)) out[k] = publicCol(k);
  return out;
}

module.exports = {
  DATA_DIR, PHOTO_DIR, LISTS, OBJECTS, uid, today,
  load, save, saveNow, applyOp, publicCol, publicState, merge, extra,
  get state() { return state; },
  get secrets() { return secrets; }
};
