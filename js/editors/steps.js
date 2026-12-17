/* =====================================================================
   EDITOR: bottom panel + step grid
   renderEditor() picks the right editor for the selected clip.
   The step grid is used for drums, FX, follow bass and arp steps.
   ===================================================================== */
'use strict';

/* =====================================================================
   EDITOR (bottom area)
   ===================================================================== */
let stepCols = null;   // step-grid cells grouped by column (for the moving playhead)
let sg = null;         // the safe-notes grid currently on screen

function seg(options, value, onPick) {
  const w = el('div', 'seg');
  options.forEach(([v, label]) => {
    const b = el('button', v === value ? 'on' : '', label);
    b.addEventListener('click', () => onPick(v));
    w.appendChild(b);
  });
  return w;
}

function changed() { save(); renderMatrix(); renderEditor(); }

function renderEditor() {
  stepCols = null;
  sg = null;
  const t = runtime.selTrack;
  const s = runtime.selScene;
  const tm = TRACK_META[t];
  const clip = state.grid[s][t];
  const bar = $('#ed-bar');
  const body = $('#ed-body');
  bar.innerHTML = '';
  body.innerHTML = '';
  $('#editor').style.setProperty('--accent', tm.color);

  bar.appendChild(el('span', 'pill', `${tm.name} · ${s + 1}`));

  if (!clip) {
    const w = el('div', 'empty-prompt');
    const bNew = el('button', '', '+ NEW');
    bNew.addEventListener('click', () => { remember(); state.grid[s][t] = newClip(t); changed(); });
    const bDice = el('button', '', '🎲 SURPRISE');
    bDice.addEventListener('click', () => { remember(); state.grid[s][t] = diceClip(t); autoFitView(); changed(); });
    w.append(bNew, bDice);
    body.appendChild(w);
    renderSide();
    return;
  }

  const name = el('input');
  name.type = 'text';
  name.id = 'ed-name';
  name.maxLength = 14;
  name.value = clip.name;
  name.addEventListener('input', () => { clip.name = name.value.toUpperCase(); save(); renderMatrix(); });
  bar.appendChild(name);

  // Controls that depend on the track type
  const ctrls = el('div', 'ctrls');
  const kind = tm.kind;
  const usesNoteGrid = kind === 'lead' || (kind === 'bass' && clip.mode === 'draw') || (kind === 'pluck' && !(clip.arp && clip.arp.on));

  if (kind === 'bass') {
    ctrls.appendChild(seg([['follow', 'FOLLOW CHORDS'], ['draw', 'DRAW']], clip.mode, (v) => {
      remember(); clip.mode = v; autoFitView(); changed();
    }));
  }
  if (kind === 'chords') {
    ctrls.appendChild(seg([['hold', 'HOLD'], ['pulse', 'PULSE'], ['stabs', 'STABS']], clip.style, (v) => { remember(); clip.style = v; changed(); }));
    ctrls.appendChild(seg([[16, 'SLOW'], [8, 'FAST']], clip.per, (v) => { remember(); clip.per = v; changed(); }));
    const sp = el('button', clip.spice ? 'on' : '', 'SPICE');
    sp.addEventListener('click', () => { remember(); clip.spice = !clip.spice; previewChord(clip.prog[runtime.chordSlot], clip.spice); changed(); });
    ctrls.appendChild(sp);
  }
  if (kind === 'pluck') {
    const arpOn = clip.arp && clip.arp.on;
    const ab = el('button', arpOn ? 'on' : '', 'ARP');
    ab.addEventListener('click', () => { remember(); clip.arp.on = !clip.arp.on; autoFitView(); changed(); });
    ctrls.appendChild(ab);
    if (arpOn) {
      ctrls.appendChild(seg([['up', 'UP'], ['down', 'DOWN'], ['updown', 'BOUNCE']], clip.arp.dir, (v) => { remember(); clip.arp.dir = v; changed(); }));
      ctrls.appendChild(seg([[8, '1x'], [16, '2x'], [32, '4x']], clip.arp.rate, (v) => { remember(); clip.arp.rate = v; changed(); }));
    }
  }
  if (usesNoteGrid) {
    const up = el('button', '', '▲');
    const dn = el('button', '', '▼');
    up.addEventListener('click', () => { runtime.view[t] = clamp(runtime.view[t] + 2, -7, 14); if (sg) sg.dirty = true; });
    dn.addEventListener('click', () => { runtime.view[t] = clamp(runtime.view[t] - 2, -7, 14); if (sg) sg.dirty = true; });
    ctrls.append(dn, up);
  }
  bar.appendChild(ctrls);

  // Tools: dice, vary, copy, paste, clear
  const tools = el('div', 'tools');
  const mk = (label, fn) => { const b = el('button', '', label); b.addEventListener('click', fn); tools.appendChild(b); return b; };
  mk('🎲', () => {
    remember();
    const fresh = diceClip(t);
    // Bass in DRAW mode gets a drawn bassline instead of a follow pattern
    if (kind === 'bass' && clip.mode === 'draw') { fresh.mode = 'draw'; fresh.notes = makeMelody().map((n) => ({ ...n, deg: n.deg - 3 })); }
    // Pluck with ARP off gets a drawn melody
    if (kind === 'pluck' && !(clip.arp && clip.arp.on)) { fresh.arp.on = false; fresh.notes = makeMelody(); }
    state.grid[s][t] = fresh;
    autoFitView();
    changed();
  });
  mk('VARY', () => { remember(); varyClip(clip, t); changed(); });
  mk('COPY', () => { runtime.clipboard = { kind, data: clone(clip) }; });
  mk('PASTE', () => {
    if (!runtime.clipboard || runtime.clipboard.kind !== kind) return;
    remember();
    state.grid[s][t] = clone(runtime.clipboard.data);
    autoFitView();
    changed();
  });
  mk('CLEAR', () => {
    remember();
    state.grid[s][t] = null;
    if (runtime.active[t] === s) runtime.active[t] = null;
    if (runtime.queued[t] === s) runtime.queued[t] = null;
    changed();
  });
  bar.appendChild(tools);

  // Main editing area
  if (kind === 'drums') renderStepGrid(body, clip.steps, DRUM_ROWS, (r) => previewRow(t, r));
  else if (kind === 'fx') renderStepGrid(body, clip.steps, FX_ROWS, (r) => previewRow(t, r));
  else if (kind === 'chords') renderChordEditor(body, clip);
  else if (kind === 'bass' && clip.mode === 'follow') renderStepGrid(body, clip.steps, BASS_ROWS, (r) => previewRow(t, r));
  else if (kind === 'pluck' && clip.arp && clip.arp.on) renderStepGrid(body, clip.arpSteps, ARP_ROWS, (r) => previewRow(t, r));
  else renderSafeGrid(body, clip, t);

  renderSide();
}

/* ---------- Step grid: tap or drag across squares ---------- */
function renderStepGrid(body, steps, labels, onPreview) {
  const g = el('div', 'sgrid');
  g.style.gridTemplateRows = `repeat(${labels.length}, 1fr)`;
  stepCols = Array.from({ length: 16 }, () => []);
  labels.forEach((lab, r) => {
    const row = el('div', 'srow2');
    const lb = el('button', 'slbl', lab);
    lb.addEventListener('click', () => onPreview(r));
    row.appendChild(lb);
    for (let c = 0; c < 16; c++) {
      const cell = steps[r][c];
      const st = el('div', 'st' + (cell.on ? ' on' : '') + (Math.floor(c / 4) % 2 === 0 ? ' beat' : ''));
      st.dataset.r = r;
      st.dataset.c = c;
      st.style.setProperty('--o', 0.45 + 0.55 * (cell.vel || 0.9));
      row.appendChild(st);
      stepCols[c].push(st);
    }
    g.appendChild(row);
  });

  let paint = null;
  const apply = (st) => {
    const r = +st.dataset.r;
    const c = +st.dataset.c;
    const cell = steps[r][c];
    if (cell.on === paint.target) return;
    cell.on = paint.target;
    if (cell.on) { cell.prob = 1; cell.vel = cell.vel || 0.9; onPreview(r); }
    st.classList.toggle('on', cell.on);
  };
  g.addEventListener('pointerdown', (e) => {
    const st = e.target.closest('.st');
    if (!st) return;
    e.preventDefault();
    remember();
    paint = { target: !steps[+st.dataset.r][+st.dataset.c].on };
    apply(st);
    try { g.setPointerCapture(e.pointerId); } catch (_) {}
  });
  g.addEventListener('pointermove', (e) => {
    if (!paint) return;
    // Finds the square under your finger, so dragging works on iPad
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const st = hit && hit.closest ? hit.closest('.st') : null;
    if (st && g.contains(st)) apply(st);
  });
  const end = () => {
    if (!paint) return;
    paint = null;
    save();
    renderMatrix();
  };
  g.addEventListener('pointerup', end);
  g.addEventListener('pointercancel', end);
  body.appendChild(g);
}

/* ---------- Safe-notes grid: every row is a note that fits ---------- */
