/* =====================================================================
   GRID: the clip matrix
   Track headers across the top, parts (scenes) down the side, clips in the middle.
   ===================================================================== */
'use strict';

/* =====================================================================
   CLIP GRID
   ===================================================================== */
function visibleSceneCount() {
  let last = -1;
  for (let s = 0; s < SCENES; s++) if (state.grid[s].some(Boolean)) last = s;
  return clamp(Math.max(last + 2, runtime.selScene + 1, 4), 1, SCENES);
}

function miniHtml(clip, t) {
  const kind = TRACK_META[t].kind;
  if (kind === 'chords') return clip.prog.map((d) => `<i style="background:${DEG_COLORS[d]}"></i>`).join('');
  let html = '';
  for (let c = 0; c < 16; c++) {
    let v = 0;
    if (kind === 'drums' || kind === 'fx') v = clip.steps.reduce((a, row) => a + (row[c].on ? 1 : 0), 0);
    else if (kind === 'bass' && clip.mode === 'follow') v = clip.steps.some((row) => row[c].on) ? 2 : 0;
    else if (kind === 'pluck' && clip.arp && clip.arp.on) v = clip.arpSteps[0][c].on ? 2 : 0;
    else v = clip.notes.filter((n) => c >= n.start && c < n.start + n.dur).length * 2;
    html += `<span style="height:${clamp(v * 34, 15, 100)}%"></span>`;
  }
  return html;
}

function selectClip(s, t) {
  runtime.selScene = s;
  runtime.selTrack = t;
  runtime.chordSlot = 0;
  autoFitView();
  renderAll();
}

function toggleMute(t) {
  state.tracks[t].mute = !state.tracks[t].mute;
  pushMix(t);
  renderMatrix();
  renderSide();
}

function renderMatrix() {
  const m = $('#matrix');
  m.innerHTML = '';
  TRACK_META.forEach((tm, t) => {
    const h = el('div', 'thdr' + (runtime.selTrack === t ? ' sel' : ''),
      `<span class="tname">${tm.name}</span><button class="mute ${state.tracks[t].mute ? 'on' : ''}">M</button>`);
    h.style.setProperty('--accent', tm.color);
    h.addEventListener('click', (e) => {
      if (e.target.closest('.mute')) { toggleMute(t); return; }
      selectClip(runtime.selScene, t);
    });
    m.appendChild(h);
  });
  m.appendChild(el('div', 'thdr scene-h', '<span>PART</span>'));

  const n = visibleSceneCount();
  for (let s = 0; s < n; s++) {
    for (let t = 0; t < 6; t++) {
      const clip = state.grid[s][t];
      const cell = el('div', 'cell ' + (clip ? 'filled' : 'empty'));
      cell.dataset.s = s;
      cell.dataset.t = t;
      cell.style.setProperty('--accent', TRACK_META[t].color);
      if (clip) {
        cell.innerHTML = `
          <div class="cell-name">${escapeHtml(clip.name)}</div>
          <div class="cell-mini">${miniHtml(clip, t)}</div>
          <button class="cell-go">▶</button>
          <div class="cell-prog" id="prog-${s}-${t}"></div>`;
      }
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.cell-go')) { launchClip(s, t); return; }
        selectClip(s, t);
      });
      m.appendChild(cell);
    }
    const b = el('button', 'btn-scene', `▶ ${s + 1}`);
    b.id = `sc-btn-${s}`;
    b.addEventListener('click', () => launchScene(s));
    m.appendChild(b);
  }
  renderMatrixStates();
}

function renderMatrixStates() {
  document.querySelectorAll('.cell').forEach((cell) => {
    const s = +cell.dataset.s;
    const t = +cell.dataset.t;
    const playing = runtime.isPlaying && runtime.active[t] === s;
    cell.classList.toggle('playing', playing);
    cell.classList.toggle('queued', runtime.queued[t] === s || (playing && runtime.queued[t] === -1));
    cell.classList.toggle('sel', runtime.selScene === s && runtime.selTrack === t);
    const go = cell.querySelector('.cell-go');
    if (go) go.textContent = playing ? '■' : '▶';
    const prog = cell.querySelector('.cell-prog');
    if (prog && !playing) prog.style.width = '0%';
  });
  for (let s = 0; s < SCENES; s++) {
    const b = document.getElementById(`sc-btn-${s}`);
    if (b) b.classList.toggle('live', runtime.isPlaying && runtime.active.some((a) => a === s));
  }
}
