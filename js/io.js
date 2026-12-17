/* =====================================================================
   IO: files in and out
   Records what you play and rebuilds it offline as a WAV file.
   Project file save/open buttons are wired up in main.js (initTop).
   ===================================================================== */
'use strict';

/* =====================================================================
   RECORDING TO WAV (rebuilt offline from what you played)
   ===================================================================== */
function recordEvent(type, payload) {
  if (!runtime.isRecording) return;
  runtime.recEvents.push({ stepOffset: Math.max(0, runtime.totalSteps - runtime.recStart), type, payload });
}

function toggleRecording() {
  ensureAudio();
  if (runtime.rendering) return;
  if (runtime.isRecording) { finishWavRecording(); return; }
  const v = $('#sel-rec').value;
  runtime.wavFile = null;
  const songRec = v === 'song' && state.song.parts.length > 0;
  runtime.recTarget = songRec ? state.song.parts.length * state.song.bars : (parseInt(v, 10) || 8);
  runtime.isRecording = true;
  runtime.recEvents = [];
  runtime.recSnap = clone(state);

  if (songRec) {
    if (runtime.isPlaying) stopTransport();
    runtime.isRecording = true;
    state.song.on = true;
    renderSong();
    startTransport(true);
  } else if (!runtime.isPlaying) {
    startTransport(false);
  } else {
    runtime.recStart = runtime.totalSteps + mod(-runtime.totalSteps, 16);
    recordEvent('clips', { active: [...runtime.active], starts: [...runtime.starts] });
    recordEvent('mix', clone(state.tracks));
  }
  updateRecUI();
}

async function finishWavRecording() {
  if (!runtime.isRecording) return;
  runtime.isRecording = false;
  runtime.rendering = true;
  updateRecUI();
  try {
    const snap = runtime.recSnap || clone(state);
    const steps = clamp(runtime.totalSteps - runtime.recStart, 16, runtime.recTarget * 16);
    const bars = Math.max(1, Math.round(steps / 16));
    const total = bars * 16;
    const stepDur = 60 / snap.bpm / 4;
    const sampleRate = 44100;
    const totalSec = total * stepDur + 2.0;
    const off = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);
    const g = new SoundGraph(off, snap);
    const glide = { val: null };

    const byStep = new Map();
    runtime.recEvents.forEach((ev) => {
      if (!byStep.has(ev.stepOffset)) byStep.set(ev.stepOffset, []);
      byStep.get(ev.stepOffset).push(ev);
    });

    let active = [...runtime.active];
    let starts = [0, 0, 0, 0, 0, 0];
    for (let s = 0; s < total; s++) {
      const stepInBar = s % 16;
      const swing = stepInBar % 2 === 1 ? (snap.swing / 100) * 0.5 * stepDur : 0;
      const tSec = s * stepDur + swing + 0.02;
      (byStep.get(s) || []).forEach((ev) => {
        if (ev.type === 'clips') {
          active = [...ev.payload.active];
          starts = ev.payload.starts.map((x) => x - runtime.recStart);
        } else if (ev.type === 'mix') {
          snap.tracks = ev.payload;
          g.applyMix(snap.tracks, snap.bpm, Math.max(0, tSec - 0.01));
        }
      });
      const cd = chordDegAt(snap, active, starts, s);
      for (let t = 0; t < 6; t++) {
        const si = active[t];
        const clip = si !== null && snap.grid[si] ? snap.grid[si][t] : null;
        if (clip) scheduleTrack(g, snap, t, clip, s, starts[t], tSec, stepDur, glide, cd);
      }
    }

    const buffer = await off.startRendering();
    const blob = audioBufferToWav(buffer);
    const name = `hypergrid-${snap.bpm}bpm-${bars}bars.wav`;
    runtime.wavFile = new File([blob], name, { type: 'audio/wav' });
  } catch (err) {
    console.error(err);
  }
  runtime.rendering = false;
  updateRecUI();
}

// Uses the iPad share sheet when it can (Save to Files, AirDrop...), otherwise downloads
async function saveWav() {
  const f = runtime.wavFile;
  if (!f) return;
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], title: f.name });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  downloadBlob(f, f.name);
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function audioBufferToWav(buffer) {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length * numCh * 2 + 44;
  const view = new DataView(new ArrayBuffer(len));
  const chans = [];
  for (let i = 0; i < numCh; i++) chans.push(buffer.getChannelData(i));
  let o = 0;
  const str = (s) => { for (let i = 0; i < s.length; i++) view.setUint8(o++, s.charCodeAt(i)); };
  str('RIFF'); view.setUint32(o, len - 8, true); o += 4;
  str('WAVE'); str('fmt ');
  view.setUint32(o, 16, true); o += 4;
  view.setUint16(o, 1, true); o += 2;
  view.setUint16(o, numCh, true); o += 2;
  view.setUint32(o, buffer.sampleRate, true); o += 4;
  view.setUint32(o, buffer.sampleRate * numCh * 2, true); o += 4;
  view.setUint16(o, numCh * 2, true); o += 2;
  view.setUint16(o, 16, true); o += 2;
  str('data'); view.setUint32(o, len - o - 4, true); o += 4;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const s = clamp(chans[ch][i], -1, 1);
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}
