/* =====================================================================
   MIXER: side panel for the selected track
   Volume, tone, space, crunch, mute and pump.
   ===================================================================== */
'use strict';

function pushMix(t) {
  if (liveGraph) {
    liveGraph.syncTrack(t, state.tracks[t], state.bpm, audioCtx.currentTime);
    liveGraph.updateMute(state.tracks, audioCtx.currentTime);
  }
  recordEvent('mix', clone(state.tracks));
  save();
}

function renderSide() {
  const t = runtime.selTrack;
  const cfg = state.tracks[t];
  const w = $('#ed-side');
  w.innerHTML = '';
  w.style.setProperty('--accent', TRACK_META[t].color);
  w.appendChild(el('div', 'side-title', TRACK_META[t].name));
  [['vol', 'Volume'], ['tone', 'Dark · Bright'], ['space', 'Dry · Echo'], ['crunch', 'Clean · Crunch']].forEach(([key, label]) => {
    const row = el('label', 'knob', `<span>${label}</span><input type="range" min="0" max="100" value="${Math.round(cfg[key] * 100)}">`);
    const inp = row.querySelector('input');
    inp.addEventListener('input', () => { cfg[key] = inp.value / 100; pushMix(t); });
    w.appendChild(row);
  });
  const tg = el('div', 'side-tog');
  const mb = el('button', 'mute' + (cfg.mute ? ' on' : ''), 'MUTE');
  mb.addEventListener('click', () => toggleMute(t));
  tg.appendChild(mb);
  if (t > 0) {
    const pb = el('button', cfg.sidechain ? 'on' : '', 'PUMP');
    pb.addEventListener('click', () => { cfg.sidechain = !cfg.sidechain; pushMix(t); renderSide(); });
    tg.appendChild(pb);
  }
  w.appendChild(tg);
}
