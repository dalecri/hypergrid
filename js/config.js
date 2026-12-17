/* =====================================================================
   CONFIG: every knob you might want to change lives here
   Tempo range, undo size, track names and colours, moods and chord presets.
   Colours and sizes for the screen live in css/base.css, touch.css and desk.css.
   ===================================================================== */
'use strict';

/* =====================================================================
   EASY KNOBS: change these numbers to tweak how the app behaves
   ===================================================================== */
const DEFAULT_BPM = 134;      // starting speed for new projects (matches your sample packs)
const MIN_BPM = 70;           // slowest tempo allowed
const MAX_BPM = 180;          // fastest tempo allowed
const BPM_STEP = 2;           // how much the - and + buttons change the tempo
const MASTER_VOLUME = 0.84;   // overall loudness (0 to 1)
const UNDO_LIMIT = 60;        // how many undo steps are kept
const SCENES = 8;             // how many part rows exist in the grid
const STORAGE_KEY = 'hypergrid_project_v1';   // where the autosave lives on this device

// One colour per chord / note number (1 to 7)
const DEG_COLORS = ['#ff5c8a', '#ffb347', '#ffe066', '#7cf29a', '#5ce1ff', '#8f7bff', '#e07bff'];

/* =====================================================================
   TRACKS, MOODS AND CHORD PRESETS
   ===================================================================== */
// baseOct = which octave a track's notes start from (higher = higher pitch)
const TRACK_META = [
  { name: 'DRUMS',  kind: 'drums',  color: '#ff2a85' },
  { name: 'BASS',   kind: 'bass',   color: '#00e5ff', baseOct: 1 },
  { name: 'CHORDS', kind: 'chords', color: '#b84dff', baseOct: 3 },
  { name: 'LEAD',   kind: 'lead',   color: '#a6ff00', baseOct: 4 },
  { name: 'PLUCK',  kind: 'pluck',  color: '#ff7b00', baseOct: 4 },
  { name: 'FX',     kind: 'fx',     color: '#3b82f6' }
];

const DRUM_ROWS = ['Kick', 'Clap', 'Hat', 'Open hat', 'Zap', 'Bell'];
const FX_ROWS   = ['Blip', 'Rise', 'Glitch', 'Vox A', 'Vox E', 'Vox O'];
const BASS_ROWS = ['High', 'Mid', 'Low'];
const ARP_ROWS  = ['Play'];

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];   // key names (flats, so you see Ab)

// "Mood" = which notes are allowed. Every note on the grid is always in the mood.
const MOODS = [
  { label: 'Moody',  scale: [0, 2, 3, 5, 7, 8, 10] },
  { label: 'Happy',  scale: [0, 2, 4, 5, 7, 9, 11] },
  { label: 'Dreamy', scale: [0, 2, 4, 6, 7, 9, 11] },
  { label: 'Dark',   scale: [0, 1, 3, 5, 7, 8, 10] },
  { label: 'Simple', scale: [0, 3, 5, 7, 10] }
];

// Ready-made chord sequences (numbers are chord buttons 1 to 7, minus one)
const PROGRESSIONS = [
  { label: 'Hopeful', prog: [0, 4, 5, 3] },
  { label: 'Night',   prog: [0, 5, 2, 6] },
  { label: 'Dreamy',  prog: [3, 4, 2, 5], spice: true },
  { label: 'Bounce',  prog: [0, 3, 0, 4] },
  { label: 'Tense',   prog: [0, 1, 0, 6] },
  { label: 'Lift',    prog: [5, 3, 0, 4] }
];

const NAMES = {
  drums: ['BOUNCE', 'PUNCH', 'SKIP', 'STOMP', 'RATTLE'],
  fx: ['SPARKS', 'GLITCHES', 'VOX DUST', 'ZAPS'],
  bass: ['WOBBLE', 'PULSE', 'ROLL', 'THUMP'],
  chords: ['GLOW', 'HAZE', 'NEON', 'DRIFT'],
  lead: ['HOOK', 'LINE', 'SPARK', 'CALL'],
  pluck: ['TWINKLE', 'RIPPLE', 'DRIP', 'CANDY']
};

// Demo song key: F + Moody = the same notes as Ab major, so the demo fits your Ab sample packs
const DEMO_ROOT = 5;          // 0 = C ... 5 = F ... 8 = Ab
const DEMO_MOOD = 0;          // 0 Moody, 1 Happy, 2 Dreamy, 3 Dark, 4 Simple
// New empty projects start here
const EMPTY_ROOT = 8;         // Ab
const EMPTY_MOOD = 1;         // Happy (major)
