/* =====================================================================
   STATE: the project, autosave and undo
   Also holds small helpers and the music maths used everywhere.
   Every change saves a snapshot first, so undo can step back (limit in config.js).
   ===================================================================== */
'use strict';

/* =====================================================================
   SMALL HELPERS
   ===================================================================== */
const $ = (sel) => document.querySelector(sel);
const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;
const clone = (o) => JSON.parse(JSON.stringify(o));
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* =====================================================================
   MUSIC MATHS (hidden from you: notes are stored as "steps in the mood")
   ===================================================================== */
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
const moodScale = (p) => (MOODS[p.mood] || MOODS[0]).scale;
// Chords always need 7 notes, so the "Simple" mood borrows Moody's chords
const chordScale = (p) => { const s = moodScale(p); return s.length === 7 ? s : MOODS[0].scale; };

// Turn "step number in the mood" into a real pitch
function degToMidi(deg, base, scale) {
  const n = scale.length;
  const o = Math.floor(deg / n);
  return base + o * 12 + scale[deg - o * n];
}
const trackBase = (p, t) => 12 * (TRACK_META[t].baseOct + 1) + p.root;

function chordDegs(deg, spice) {
  const d = deg >= 4 ? deg - 7 : deg;  // keep high chords from going too high
  const out = [d, d + 2, d + 4];
  if (spice) out.push(d + 6);
  return out;
}
function chordMidis(p, deg, spice) {
  return chordDegs(deg, spice).map((d) => degToMidi(d, trackBase(p, 2), chordScale(p)));
}

/* =====================================================================
   CLIPS: making, rolling the dice, and varying
   ===================================================================== */
const emptySteps = (rows) => Array.from({ length: rows }, () =>
  Array.from({ length: 16 }, () => ({ on: false, vel: 0.9, prob: 1 })));

function makeSteps(rows, spec) {
  const s = emptySteps(rows);
  spec.forEach(([r, list, vel = 0.92, prob = 1]) => {
    list.forEach((x) => {
      if (Array.isArray(x)) s[r][x[0]] = { on: true, vel: x[1] ?? vel, prob: x[2] ?? prob };
      else s[r][x] = { on: true, vel, prob };
    });
  });
  return s;
}
const ALL16 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const N = (deg, start, dur, vel = 0.9) => ({ deg, start, dur, vel });

function newClip(t) {
  switch (TRACK_META[t].kind) {
    case 'drums':  return { name: 'BEAT', steps: emptySteps(6) };
    case 'fx':     return { name: 'FX', steps: emptySteps(6) };
    case 'bass':   return { name: 'BASS', mode: 'follow', steps: emptySteps(3), notes: [] };
    case 'chords': return { name: 'CHORDS', prog: [0, 5, 2, 6], per: 16, style: 'hold', spice: false };
    case 'lead':   return { name: 'LEAD', notes: [] };
    case 'pluck':  return { name: 'PLUCK', notes: [], arp: { on: true, dir: 'up', rate: 16 }, arpSteps: makeSteps(1, [[0, ALL16, 0.85]]) };
  }
  return null;
}

// How many 16th-steps a clip lasts before it loops
const clipLen = (clip, t) => (TRACK_META[t].kind === 'chords' ? clip.per * 4 : 16);

function setOn(steps, r, c, vel = 0.9) { steps[r][c] = { on: true, vel, prob: 1 }; }

function makeMelody() {
  const rhythm = pick([
    [0, 2, 4, 6, 8, 10, 12, 14],
    [0, 3, 6, 8, 11, 14],
    [0, 2, 3, 4, 8, 10, 11, 12],
    [0, 4, 6, 8, 12, 14],
    [0, 1, 2, 4, 8, 9, 10, 12]
  ]);
  let d = pick([0, 2, 4, 7]);
  const notes = [];
  rhythm.forEach((st, i) => {
    const next = rhythm[i + 1] ?? 16;
    const dur = clamp(pick([1, 1, 2, 2, 3]), 1, next - st);
    if (i === rhythm.length - 1) d = pick([0, 4, 7]);
    notes.push(N(d, st, dur, st % 4 === 0 ? 1 : 0.85));
    d = clamp(d + pick([-2, -1, -1, 0, 1, 1, 2, 3, -3]), 0, 9);
  });
  return notes;
}

// The dice button: a brand new idea that is always in key
function diceClip(t) {
  const kind = TRACK_META[t].kind;
  const c = newClip(t);
  c.name = pick(NAMES[kind]);
  if (kind === 'drums') {
    const s = c.steps;
    setOn(s, 0, 0, 1); setOn(s, 0, 8, 1);
    [3, 6, 10, 11, 14].forEach((x) => chance(0.35) && setOn(s, 0, x, 1));
    setOn(s, 1, 4, 0.95); setOn(s, 1, 12, 0.95);
    if (chance(0.25)) setOn(s, 1, 15, 0.7);
    const hat = pick(['8', '16', 'off']);
    for (let x = 0; x < 16; x++) {
      if (hat === '8' && x % 2 === 0) setOn(s, 2, x, 0.75);
      if (hat === '16') setOn(s, 2, x, x % 2 ? 0.5 : 0.8);
      if (hat === 'off' && x % 4 === 2) setOn(s, 2, x, 0.8);
    }
    if (chance(0.6)) { setOn(s, 3, pick([2, 6]), 0.7); setOn(s, 3, pick([10, 14]), 0.7); }
    if (chance(0.5)) setOn(s, 4, pick([7, 11, 15]), 0.8);
    if (chance(0.3)) setOn(s, 5, pick([1, 5, 9, 13]), 0.7);
  } else if (kind === 'fx') {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) setOn(c.steps, Math.floor(Math.random() * 6), Math.floor(Math.random() * 16), 0.85);
  } else if (kind === 'bass') {
    pick([[0, 3, 6, 8, 11, 14], [0, 4, 8, 12], [0, 2, 4, 6, 8, 10, 12, 14], [0, 6, 8, 14], [0, 3, 8, 11], [0, 7, 8, 10, 14]])
      .forEach((x) => setOn(c.steps, 2, x, 1));
    for (let x = 1; x < 16; x += 2) if (!c.steps[2][x].on && chance(0.18)) setOn(c.steps, 0, x, 0.85);
    if (chance(0.5)) { const x = pick([6, 10, 14]); if (!c.steps[2][x].on) setOn(c.steps, 1, x, 0.9); }
  } else if (kind === 'chords') {
    const p = pick(PROGRESSIONS);
    c.prog = [...p.prog];
    c.spice = !!p.spice;
    c.style = pick(['hold', 'pulse', 'stabs']);
    c.per = pick([16, 16, 8]);
  } else if (kind === 'lead') {
    c.notes = makeMelody();
  } else if (kind === 'pluck') {
    c.arp = { on: true, dir: pick(['up', 'down', 'updown']), rate: pick([8, 16, 16, 32]) };
    const tmpl = pick([ALL16, [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15], [0, 2, 4, 6, 8, 10, 12, 14]]);
    c.arpSteps = makeSteps(1, [[0, tmpl, 0.85]]);
  }
  return c;
}

// The vary button: small changes to what's already there
function varyClip(clip, t) {
  const kind = TRACK_META[t].kind;
  if (kind === 'drums' || kind === 'fx') {
    for (let i = 0; i < 2; i++) {
      const r = kind === 'drums' ? 1 + Math.floor(Math.random() * 5) : Math.floor(Math.random() * 6);
      const c = Math.floor(Math.random() * 16);
      const cell = clip.steps[r][c];
      clip.steps[r][c] = { on: !cell.on, vel: cell.vel || 0.85, prob: 1 };
    }
  } else if (kind === 'chords') {
    const slot = 1 + Math.floor(Math.random() * 3);
    clip.prog[slot] = pick([1, 2, 3, 4, 5, 6].filter((x) => x !== clip.prog[slot]));
  } else if (kind === 'bass' && clip.mode === 'follow') {
    const c = 1 + Math.floor(Math.random() * 15);
    const r = pick([0, 2]);
    clip.steps[r][c] = { on: !clip.steps[r][c].on, vel: 0.9, prob: 1 };
  } else if (kind === 'pluck' && clip.arp && clip.arp.on) {
    if (chance(0.4)) clip.arp.dir = pick(['up', 'down', 'updown'].filter((d) => d !== clip.arp.dir));
    else { const c = 1 + Math.floor(Math.random() * 15); clip.arpSteps[0][c].on = !clip.arpSteps[0][c].on; }
  } else {
    if (!clip.notes.length) { clip.notes = makeMelody(); return; }
    const n = pick(clip.notes);
    n.deg = clamp(n.deg + pick([-2, -1, 1, 2]), -7, 16);
    if (chance(0.3)) {
      const free = ALL16.filter((s) => !clip.notes.some((x) => s >= x.start && s < x.start + x.dur));
      if (free.length) clip.notes.push(N(n.deg + pick([-1, 1, 2]), pick(free), 1, 0.85));
    }
  }
}

/* =====================================================================
   DEMO PROJECT (F Moody = Ab major notes, 4 parts that make a song)
   ===================================================================== */
function defaultTracks() {
  // tone = dark..bright, space = dry..echo, crunch = clean..dirty, sidechain = PUMP button
  return [
    { vol: 0.92, pan: 0,     mute: false, solo: false, tone: 0.95, space: 0.12, crunch: 0.35, sidechain: false },
    { vol: 0.85, pan: 0,     mute: false, solo: false, tone: 0.55, space: 0.05, crunch: 0.5,  sidechain: true },
    { vol: 0.6,  pan: -0.08, mute: false, solo: false, tone: 0.75, space: 0.5,  crunch: 0.25, sidechain: true },
    { vol: 0.66, pan: 0.08,  mute: false, solo: false, tone: 0.85, space: 0.45, crunch: 0.4,  sidechain: true },
    { vol: 0.62, pan: -0.14, mute: false, solo: false, tone: 0.8,  space: 0.5,  crunch: 0.2,  sidechain: true },
    { vol: 0.7,  pan: 0.14,  mute: false, solo: false, tone: 0.85, space: 0.55, crunch: 0.3,  sidechain: true }
  ];
}

function createEmptyProject() {
  return {
    v: 2,
    bpm: DEFAULT_BPM,
    swing: 10,
    root: EMPTY_ROOT,
    mood: EMPTY_MOOD,
    tracks: defaultTracks(),
    song: { on: false, parts: [], bars: 4 },
    grid: Array.from({ length: SCENES }, () => Array(6).fill(null))
  };
}

function createDemoProject() {
  const p = createEmptyProject();
  p.root = DEMO_ROOT;
  p.mood = DEMO_MOOD;
  const g = p.grid;

  // PART 1: INTRO
  g[0][2] = { name: 'GLASS PADS', prog: [0, 5, 2, 6], per: 16, style: 'hold', spice: true };
  g[0][4] = { name: 'SPARKLE', notes: [], arp: { on: true, dir: 'up', rate: 16 }, arpSteps: makeSteps(1, [[0, ALL16, 0.8]]) };
  g[0][5] = { name: 'VOX DUST', steps: makeSteps(6, [[0, [0, [14, 0.8, 0.75]], 0.85], [3, [6], 0.9], [4, [12], 0.85, 0.85]]) };

  // PART 2: VERSE
  g[1][0] = { name: 'BOUNCE', steps: makeSteps(6, [[0, [0, 6, 8, 14], 1], [1, [4, 12], 0.95], [2, [0, 2, 4, 6, 8, 10, 12, 14], 0.75], [3, [10], 0.7, 0.8]]) };
  g[1][1] = { name: 'ROOT PULSE', mode: 'follow', steps: makeSteps(3, [[2, [0, 3, 6, 8, 11, 14], 1], [0, [7, 15], 0.8]]), notes: [] };
  g[1][2] = { name: 'NIGHT STABS', prog: [0, 5, 2, 6], per: 16, style: 'stabs', spice: false };
  g[1][4] = { name: 'SLOW ARP', notes: [], arp: { on: true, dir: 'updown', rate: 8 }, arpSteps: makeSteps(1, [[0, ALL16, 0.8]]) };

  // PART 3: DROP
  g[2][0] = { name: 'BREAK PUNCH', steps: makeSteps(6, [
    [0, [0, 3, 7, 8, 10, 14], 1],
    [1, [4, 12, [15, 0.7, 0.75]], 1],
    [2, ALL16, 0.72, 0.9],
    [3, [6, 14], 0.85],
    [4, [3, 11], 0.85, 0.85],
    [5, [[1, 0.7, 0.6], [9, 0.75, 0.7]], 0.75, 0.7]
  ]) };
  g[2][1] = { name: 'OCTAVE JUMP', mode: 'follow', steps: makeSteps(3, [[2, [0, 2, 4, 6, 8, 10, 12, 14], 1], [0, [1, 3, 5, 7, 9, 11, 13, 15], 0.85]]), notes: [] };
  g[2][2] = { name: 'NEON PULSE', prog: [0, 5, 2, 6], per: 16, style: 'pulse', spice: true };
  g[2][3] = { name: 'LASER HOOK', notes: [N(4, 0, 2), N(6, 2, 2), N(7, 4, 3, 1), N(6, 7, 1, 0.85), N(4, 8, 2), N(3, 10, 2), N(2, 12, 2), N(4, 14, 2, 1)] };
  g[2][4] = { name: 'CANDY ARP', notes: [], arp: { on: true, dir: 'up', rate: 16 }, arpSteps: makeSteps(1, [[0, [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], 0.85]]) };
  g[2][5] = { name: 'RISER POP', steps: makeSteps(6, [[0, [0, 8], 0.9], [1, [12], 0.95], [2, [[6, 0.8, 0.75]], 0.8, 0.75], [3, [2], 0.9], [5, [10], 0.9]]) };

  // PART 4: BREAK
  g[3][0] = { name: 'HALF-TIME', steps: makeSteps(6, [[0, [0, 7, 10], 1], [1, [8], 1], [2, [0, 4, 8, 12, [14, 0.6, 0.8], [15, 0.8, 0.8]], 0.75], [5, [4, 12], 0.85, 0.9]]) };
  g[3][1] = { name: 'DEEP WAVE', mode: 'follow', steps: makeSteps(3, [[2, [0, 10], 1], [1, [6], 0.9]]), notes: [] };
  g[3][2] = { name: 'DRONE', prog: [0, 5, 2, 6], per: 16, style: 'hold', spice: true };
  g[3][3] = { name: 'CRYING SAW', notes: [N(7, 0, 4, 0.95), N(6, 4, 2), N(4, 6, 4, 0.95), N(3, 10, 2, 0.88), N(2, 12, 4, 0.95)] };
  g[3][5] = { name: 'VOX CHOP', steps: makeSteps(6, [[3, [0, 10], 0.95], [4, [3, 14], 0.9], [5, [6], 0.95], [2, [[12, 0.85, 0.85]], 0.85, 0.85]]) };

  p.song = { on: false, parts: [0, 1, 2, 2, 3, 2], bars: 4 };
  return p;
}

/* =====================================================================
   STATE, AUTOSAVE AND UNDO
   ===================================================================== */
function isValidProject(p) {
  return p && p.v === 2 && Array.isArray(p.grid) && p.grid.length === SCENES && Array.isArray(p.tracks) && p.tracks.length === 6;
}
function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return isValidProject(p) ? p : null;
  } catch (_) { return null; }
}

let state = loadFromStorage() || createDemoProject();

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }, 200);
}

const runtime = {
  isPlaying: false,
  currentStep: 0,
  totalSteps: 0,
  active: [null, null, null, null, null, null],  // which part each track is playing
  starts: [0, 0, 0, 0, 0, 0],                    // when each clip started (for long chord clips)
  queued: [null, null, null, null, null, null],  // null = nothing, -1 = stop, 0..7 = part
  selTrack: 2,
  selScene: 0,
  chordSlot: 0,
  view: [0, 0, 0, 0, 0, 0],                      // lowest visible row in the note grid
  clipboard: null,
  songActive: false,
  songIdx: 0,
  partStart: 0,
  isRecording: false,
  rendering: false,
  recTarget: 8,
  recStart: 0,
  recEvents: [],
  recSnap: null,
  wavFile: null
};

// Undo keeps the music (clips, song, key, tempo) but not the sliders
let undoStack = [];
let redoStack = [];
const snapshot = () => JSON.stringify({ grid: state.grid, song: state.song, bpm: state.bpm, root: state.root, mood: state.mood });

function remember() {
  undoStack.push(snapshot());
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  redoStack = [];
  updateUndoUI();
}
function restore(json) {
  Object.assign(state, JSON.parse(json));
  for (let t = 0; t < 6; t++) {
    const a = runtime.active[t];
    if (a !== null && !state.grid[a][t]) runtime.active[t] = null;
    const q = runtime.queued[t];
    if (q !== null && q !== -1 && !state.grid[q][t]) runtime.queued[t] = null;
  }
  if (liveGraph) liveGraph.applyMix(state.tracks, state.bpm, audioCtx.currentTime);
  save();
  syncTop();
  renderAll();
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  restore(undoStack.pop());
  updateUndoUI();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
  updateUndoUI();
}
function updateUndoUI() {
  $('#btn-undo').disabled = !undoStack.length;
  $('#btn-redo').disabled = !redoStack.length;
}
