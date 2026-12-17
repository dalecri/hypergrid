/* =====================================================================
   EDITOR: safe notes grid
   Only in-key notes exist here, so nothing can sound wrong.
   Colours show the scale degree of each note.
   ===================================================================== */
'use strict';

function noteRows() { return moodScale(state).length + 3; }

function autoFitView() {
  const t = runtime.selTrack;
  const clip = state.grid[runtime.selScene][t];
  if (!clip || !clip.notes || !clip.notes.length) return;
  const rows = noteRows();
  const degs = clip.notes.map((n) => n.deg);
  const lo = Math.min(...degs);
  const hi = Math.max(...degs);
  const v = runtime.view[t];
  if (lo >= v && hi <= v + rows - 1) return;
  runtime.view[t] = hi - lo < rows ? Math.min(lo, Math.max(hi - rows + 1, lo - 1)) : lo;
}

function renderSafeGrid(body, clip, t) {
  const wrap = el('div', 'sg-wrap');
  const cv = document.createElement('canvas');
  wrap.appendChild(cv);
  body.appendChild(wrap);
  sg = { cv, wrap, clip, t, keyW: 48, drag: null, dirty: true, lastPos: -2 };

  const metrics = () => {
    const r = wrap.getBoundingClientRect();
    const w = Math.max(200, r.width);
    const h = Math.max(120, r.height);
    const rows = noteRows();
    return { w, h, rows, stepW: (w - sg.keyW) / 16, rowH: h / rows };
  };
  const rowToDeg = (row, rows) => runtime.view[t] + (rows - 1 - row);
  const findNote = (x, y) => {
    const m = metrics();
    const deg = rowToDeg(Math.floor(y / m.rowH), m.rows);
    const exact = (x - sg.keyW) / m.stepW;
    for (let i = clip.notes.length - 1; i >= 0; i--) {
      const n = clip.notes[i];
      if (n.deg === deg && exact >= n.start && exact < n.start + n.dur) return n;
    }
    return null;
  };
  const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const { x, y } = local(e);
    const m = metrics();
    const row = clamp(Math.floor(y / m.rowH), 0, m.rows - 1);
    const deg = rowToDeg(row, m.rows);
    if (x < sg.keyW) { previewDeg(t, deg); return; }  // tap the coloured dots to hear a note
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    const step = clamp(Math.floor((x - sg.keyW) / m.stepW), 0, 15);
    const hit = findNote(x, y);
    remember();
    if (hit) {
      sg.drag = { mode: 'move', n: hit, x0: x, y0: y, s0: hit.start, d0: hit.deg, moved: false };
      previewDeg(t, hit.deg);
    } else {
      const nn = N(deg, step, 1, 0.9);
      clip.notes.push(nn);
      sg.drag = { mode: 'draw', n: nn, s0: step };
      previewDeg(t, deg);
    }
    sg.dirty = true;
  });

  cv.addEventListener('pointermove', (e) => {
    if (!sg || !sg.drag) return;
    const { x, y } = local(e);
    const m = metrics();
    const d = sg.drag;
    if (d.mode === 'draw') {
      const cur = clamp(Math.floor((x - sg.keyW) / m.stepW), d.s0, 15);
      d.n.dur = cur - d.s0 + 1;  // drag right to make the note longer
    } else {
      if (Math.abs(x - d.x0) + Math.abs(y - d.y0) > 8) d.moved = true;
      if (!d.moved) return;
      d.n.start = clamp(d.s0 + Math.round((x - d.x0) / m.stepW), 0, 16 - d.n.dur);
      const nd = clamp(d.d0 - Math.round((y - d.y0) / m.rowH), runtime.view[t], runtime.view[t] + m.rows - 1);
      if (nd !== d.n.deg) { d.n.deg = nd; previewDeg(t, nd); }
    }
    sg.dirty = true;
  });

  const end = () => {
    if (!sg || !sg.drag) return;
    const d = sg.drag;
    if (d.mode === 'move' && !d.moved) clip.notes = clip.notes.filter((n) => n !== d.n);  // tap a note to delete it
    sg.clip = clip;
    sg.drag = null;
    sg.dirty = true;
    save();
    renderMatrix();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}

function drawSafeGrid(playPos) {
  if (!sg || !sg.cv.isConnected) return;
  const { cv, wrap, t, keyW } = sg;
  const clip = state.grid[runtime.selScene][t];
  if (!clip) return;
  const rect = wrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(200, rect.width);
  const h = Math.max(120, rect.height);
  if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);

  const scale = moodScale(state);
  const len = scale.length;
  const rows = len + 3;
  const stepW = (w - keyW) / 16;
  const rowH = h / rows;
  const view = runtime.view[t];

  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, w, h);

  // Rows: each colour is one note of the mood; the brightest rows are "home"
  for (let r = 0; r < rows; r++) {
    const deg = view + (rows - 1 - r);
    const i = mod(deg, len);
    const col = DEG_COLORS[i % DEG_COLORS.length];
    const y = r * rowH;
    ctx.fillStyle = hexToRgba(col, i === 0 ? 0.16 : 0.06);
    ctx.fillRect(keyW, y, w - keyW, rowH);
    ctx.fillStyle = '#151822';
    ctx.fillRect(0, y, keyW - 1, rowH);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(keyW / 2, y + rowH / 2, i === 0 ? Math.min(11, rowH * 0.36) : Math.min(7, rowH * 0.26), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1b1f2b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + rowH);
    ctx.lineTo(w, y + rowH);
    ctx.stroke();
  }

  // Columns and playhead
  for (let c = 0; c < 16; c++) {
    const x = keyW + c * stepW;
    if (c === playPos) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.fillRect(x, 0, stepW, h);
    }
    ctx.strokeStyle = c % 4 === 0 ? '#353b50' : '#191d28';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Notes
  clip.notes.forEach((n) => {
    const r = view + rows - 1 - n.deg;
    const x = keyW + n.start * stepW;
    if (r < 0 || r >= rows) {
      // note is off screen: little arrow shows which way
      ctx.fillStyle = '#9ba4bc';
      const ax = x + stepW / 2;
      ctx.beginPath();
      if (r < 0) { ctx.moveTo(ax - 5, 9); ctx.lineTo(ax + 5, 9); ctx.lineTo(ax, 3); }
      else { ctx.moveTo(ax - 5, h - 9); ctx.lineTo(ax + 5, h - 9); ctx.lineTo(ax, h - 3); }
      ctx.fill();
      return;
    }
    const col = DEG_COLORS[mod(n.deg, len) % DEG_COLORS.length];
    roundRect(ctx, x + 2, r * rowH + 3, Math.max(8, n.dur * stepW - 4), Math.max(6, rowH - 6), 6);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.55 + n.vel * 0.45;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
  });

  ctx.restore();
}

/* ---------- Chord editor: 4 slots + 7 chord buttons + presets ---------- */
