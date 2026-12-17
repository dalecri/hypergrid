/* =====================================================================
   MAIN: starts the app
   Top bar, the animation loop (playheads, beat dots), keyboard shortcuts,
   then START at the bottom runs everything in order. Loads last.
   ===================================================================== */
'use strict';

/* =====================================================================
   TOP BAR
   ===================================================================== */
function initTop() {
  const selRoot = $('#sel-root');
  NOTE_NAMES.forEach((n, i) => selRoot.appendChild(new Option(n, i)));
  const selMood = $('#sel-mood');
  MOODS.forEach((m, i) => selMood.appendChild(new Option(m.label, i)));

  $('#btn-play').addEventListener('click', togglePlay);

  const setBpm = (v) => {
    state.bpm = clamp(v, MIN_BPM, MAX_BPM);
    $('#bpm-val').textContent = state.bpm;
    if (liveGraph) liveGraph.applyMix(state.tracks, state.bpm, audioCtx.currentTime);
    save();
  };
  $('#bpm-dn').addEventListener('click', () => setBpm(state.bpm - BPM_STEP));
  $('#bpm-up').addEventListener('click', () => setBpm(state.bpm + BPM_STEP));

  selRoot.addEventListener('change', () => {
    remember();
    state.root = parseInt(selRoot.value, 10);
    save();
    renderEditor();
    previewChord(0, false);
  });
  selMood.addEventListener('change', () => {
    remember();
    state.mood = parseInt(selMood.value, 10);
    save();
    autoFitView();
    renderEditor();
    previewChord(0, false);
  });

  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);
  $('#btn-rec').addEventListener('click', toggleRecording);
  $('#btn-wav').addEventListener('click', saveWav);

  // Menu
  const menu = $('#menu');
  $('#btn-menu').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });

  $('#m-save').addEventListener('click', () => {
    menu.hidden = true;
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `hypergrid-${state.bpm}bpm.hypergrid.json`);
  });
  const fileLoad = $('#file-load');
  $('#m-open').addEventListener('click', () => { menu.hidden = true; fileLoad.click(); });
  fileLoad.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = JSON.parse(reader.result);
        if (isValidProject(p)) replaceProject(p);
      } catch (_) {}
    };
    reader.readAsText(file);
    fileLoad.value = '';
  });
  $('#m-demo').addEventListener('click', () => { menu.hidden = true; replaceProject(createDemoProject()); });
  $('#m-empty').addEventListener('click', () => { menu.hidden = true; replaceProject(createEmptyProject()); });
  $('#m-view').addEventListener('click', () => { menu.hidden = true; HGView.toggle(); if (sg) sg.dirty = true; renderAll(); });

  syncTop();
  updateUndoUI();
}

function replaceProject(p) {
  remember();
  if (runtime.isPlaying) stopTransport();
  state = p;
  activateSceneNow(0);
  runtime.selScene = 0;
  if (liveGraph) liveGraph.applyMix(state.tracks, state.bpm, audioCtx.currentTime);
  save();
  syncTop();
  autoFitView();
  renderAll();
}

function syncTop() {
  $('#bpm-val').textContent = state.bpm;
  $('#sel-root').value = state.root;
  $('#sel-mood').value = state.mood;
}

function updateTransportUI() {
  const b = $('#btn-play');
  b.textContent = runtime.isPlaying ? '■ STOP' : '▶ PLAY';
  b.classList.toggle('playing', runtime.isPlaying);
}

function updateRecUI() {
  const b = $('#btn-rec');
  b.classList.toggle('recording', runtime.isRecording);
  if (runtime.rendering) b.textContent = 'MAKING WAV';
  else if (!runtime.isRecording) b.textContent = '● REC';
  $('#btn-wav').hidden = !runtime.wavFile || runtime.isRecording || runtime.rendering;
}

function renderAll() {
  renderMatrix();
  renderSong();
  renderEditor();
}

/* =====================================================================
   ANIMATION LOOP (playheads, progress bars, beat dots)
   ===================================================================== */
function visualLoop() {
  const beat = Math.floor(runtime.currentStep / 4);
  document.querySelectorAll('.bdot').forEach((d, i) => d.classList.toggle('on', runtime.isPlaying && i === beat));

  const last = runtime.totalSteps - 1;
  if (runtime.isPlaying) {
    for (let t = 0; t < 6; t++) {
      const s = runtime.active[t];
      const clip = s !== null ? state.grid[s][t] : null;
      const prog = clip ? document.getElementById(`prog-${s}-${t}`) : null;
      if (prog) {
        const len = clipLen(clip, t);
        prog.style.width = ((mod(last - runtime.starts[t], len) + 1) / len) * 100 + '%';
      }
    }
  }

  // Playhead inside the editor
  const t = runtime.selTrack;
  const clip = state.grid[runtime.selScene][t];
  const here = runtime.isPlaying && clip && runtime.active[t] === runtime.selScene;
  const pos = here ? mod(last - runtime.starts[t], clipLen(clip, t)) : -1;

  if (stepCols) stepCols.forEach((col, c) => col.forEach((st) => st.classList.toggle('now', here && pos % 16 === c)));

  if (sg) {
    const p16 = here ? pos % 16 : -1;
    if (sg.dirty || p16 !== sg.lastPos) {
      drawSafeGrid(p16);
      sg.dirty = false;
      sg.lastPos = p16;
    }
  }

  if (clip && TRACK_META[t].kind === 'chords') {
    const idx = here ? Math.floor(pos / clip.per) : -1;
    document.querySelectorAll('.ch-slot').forEach((b, i) => b.classList.toggle('now', i === idx));
  }

  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('now', runtime.songActive && +c.dataset.i === runtime.songIdx));

  if (runtime.isRecording) {
    const done = Math.max(0, Math.floor((runtime.totalSteps - runtime.recStart) / 16));
    $('#btn-rec').textContent = `■ ${Math.min(runtime.recTarget, done + 1)}/${runtime.recTarget}`;
  }

  requestAnimationFrame(visualLoop);
}

/* =====================================================================
   KEYBOARD (optional, for when a keyboard is attached)
   ===================================================================== */
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  }
});

window.addEventListener('resize', () => { if (sg) sg.dirty = true; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {} }
});

/* =====================================================================
   START
   ===================================================================== */
activateSceneNow(0);
initTop();
autoFitView();
renderAll();
requestAnimationFrame(visualLoop);
