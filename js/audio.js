/* =====================================================================
   AUDIO: every sound the app makes
   Synths, drums, FX, the per-track knobs, the pump (sidechain) and the scheduler
   that decides what plays on every 16th step. iOS sound unlock is in ensureAudio().
   ===================================================================== */
'use strict';

/* =====================================================================
   SOUND ENGINE (Web Audio, shared by live play and WAV export)
   ===================================================================== */
function createNoiseBuffer(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function createReverbImpulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}
function makeDistortionCurve(drive) {
  const k = drive * 95;
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = Math.tanh(1 + k * 0.06) || 1;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = drive <= 0.01 ? x : Math.tanh(x * (1 + k * 0.06)) / norm;
  }
  return curve;
}

// Turns the 3 friendly knobs into real effect settings
function trackMix(cfg) {
  return {
    cutoff: 180 * Math.pow(100, cfg.tone),
    res: 1.2 + cfg.tone * 0.8,
    drive: cfg.crunch * 0.8,
    revMix: cfg.space * 0.55,
    delayMix: cfg.space * 0.35,
    delayFb: 0.2 + cfg.space * 0.35,
    pan: cfg.pan || 0
  };
}

class SoundGraph {
  constructor(ctx, p) {
    this.ctx = ctx;
    this.noiseBuf = createNoiseBuffer(ctx, 2.0);
    this.reverbConv = ctx.createConvolver();
    this.reverbConv.buffer = createReverbImpulse(ctx, 1.5, 2.6);

    this.glueComp = ctx.createDynamicsCompressor();
    this.glueComp.threshold.value = -14;
    this.glueComp.knee.value = 10;
    this.glueComp.ratio.value = 3.5;
    this.glueComp.attack.value = 0.008;
    this.glueComp.release.value = 0.14;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.06;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = MASTER_VOLUME;

    this.reverbConv.connect(this.glueComp);
    this.glueComp.connect(this.limiter);
    this.limiter.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.channels = p.tracks.map((cfg) => this.buildChannel(cfg, p.bpm));
    this.updateMute(p.tracks, ctx.currentTime);
  }

  buildChannel(cfg, bpm) {
    const ctx = this.ctx;
    const m = trackMix(cfg);
    const input = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = m.cutoff;
    filter.Q.value = m.res;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(m.drive);
    shaper.oversample = '2x';
    const sidechainGain = ctx.createGain();

    const delay = ctx.createDelay(2.0);
    delay.delayTime.value = (60 / bpm) * 0.75;
    const delayFb = ctx.createGain();
    delayFb.gain.value = m.delayFb;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 4600;
    const delayWet = ctx.createGain();
    delayWet.gain.value = m.delayMix;
    delay.connect(delayFilter);
    delayFilter.connect(delayFb);
    delayFb.connect(delay);
    delayFilter.connect(delayWet);

    const revWet = ctx.createGain();
    revWet.gain.value = m.revMix;
    revWet.connect(this.reverbConv);

    const panner = ctx.createStereoPanner();
    panner.pan.value = m.pan;
    const fader = ctx.createGain();
    fader.gain.value = cfg.vol;

    input.connect(filter);
    filter.connect(shaper);
    shaper.connect(sidechainGain);
    sidechainGain.connect(panner);
    sidechainGain.connect(delay);
    sidechainGain.connect(revWet);
    delayWet.connect(panner);
    panner.connect(fader);
    fader.connect(this.glueComp);

    return { input, filter, shaper, sidechainGain, delay, delayFb, delayWet, revWet, panner, fader, lastDrive: m.drive };
  }

  syncTrack(i, cfg, bpm, time) {
    const ch = this.channels[i];
    if (!ch) return;
    const m = trackMix(cfg);
    ch.filter.frequency.setTargetAtTime(m.cutoff, time, 0.015);
    ch.filter.Q.setTargetAtTime(m.res, time, 0.015);
    if (Math.abs(ch.lastDrive - m.drive) > 0.005) {
      ch.shaper.curve = makeDistortionCurve(m.drive);
      ch.lastDrive = m.drive;
    }
    ch.delay.delayTime.setTargetAtTime((60 / bpm) * 0.75, time, 0.02);
    ch.delayFb.gain.setTargetAtTime(m.delayFb, time, 0.015);
    ch.delayWet.gain.setTargetAtTime(m.delayMix, time, 0.015);
    ch.revWet.gain.setTargetAtTime(m.revMix, time, 0.015);
    ch.panner.pan.setTargetAtTime(m.pan, time, 0.015);
  }

  updateMute(tracks, time) {
    const anySolo = tracks.some((t) => t.solo);
    tracks.forEach((t, i) => {
      const audible = anySolo ? t.solo : !t.mute;
      this.channels[i].fader.gain.setTargetAtTime(audible ? t.vol : 0, time, 0.01);
    });
  }

  applyMix(tracks, bpm, time) {
    tracks.forEach((cfg, i) => this.syncTrack(i, cfg, bpm, time));
    this.updateMute(tracks, time);
  }

  // PUMP: other tracks duck every time the kick hits
  duck(time, tracks, bpm) {
    const dur = Math.min(0.24, (60 / bpm) * 0.55);
    tracks.forEach((t, i) => {
      if (i === 0 || !t.sidechain) return;
      const g = this.channels[i].sidechainGain.gain;
      g.cancelScheduledValues(time);
      g.setValueAtTime(1.0, time);
      g.linearRampToValueAtTime(0.14, time + 0.008);
      g.exponentialRampToValueAtTime(1.0, time + dur);
    });
  }

  /* ---------------- INSTRUMENTS ---------------- */
  triggerDrum(row, time, vel, tracks, bpm) {
    const ctx = this.ctx;
    const dest = this.channels[0].input;
    const v = clamp(vel, 0.05, 1);
    if (row === 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175, time);
      osc.frequency.exponentialRampToValueAtTime(52, time + 0.042);
      osc.frequency.exponentialRampToValueAtTime(36, time + 0.26);
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(1.15 * v, time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
      const click = ctx.createOscillator();
      const cg = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1400, time);
      click.frequency.exponentialRampToValueAtTime(180, time + 0.016);
      cg.gain.setValueAtTime(0.42 * v, time);
      cg.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
      osc.connect(g); g.connect(dest);
      click.connect(cg); cg.connect(dest);
      osc.start(time); osc.stop(time + 0.32);
      click.start(time); click.stop(time + 0.02);
      this.duck(time, tracks, bpm);
    } else if (row === 1) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1780, time);
      bp.Q.value = 1.1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, time);
      ng.gain.linearRampToValueAtTime(0.85 * v, time + 0.003);
      ng.gain.linearRampToValueAtTime(0.25 * v, time + 0.015);
      ng.gain.linearRampToValueAtTime(0.75 * v, time + 0.024);
      ng.gain.exponentialRampToValueAtTime(0.001, time + 0.21);
      noise.connect(bp); bp.connect(ng); ng.connect(dest);
      noise.start(time); noise.stop(time + 0.23);
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, time);
      osc.frequency.exponentialRampToValueAtTime(110, time + 0.07);
      og.gain.setValueAtTime(0.65 * v, time);
      og.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      osc.connect(og); og.connect(dest);
      osc.start(time); osc.stop(time + 0.1);
    } else if (row === 2 || row === 3) {
      const dur = row === 2 ? 0.055 : 0.28;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime((row === 2 ? 0.45 : 0.42) * v, time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);
      noise.connect(hp); hp.connect(g); g.connect(dest);
      noise.start(time); noise.stop(time + dur + 0.02);
    } else if (row === 4) {
      const car = ctx.createOscillator();
      const modu = ctx.createOscillator();
      const modG = ctx.createGain();
      const g = ctx.createGain();
      car.type = 'sawtooth';
      modu.type = 'square';
      car.frequency.setValueAtTime(920, time);
      car.frequency.exponentialRampToValueAtTime(140, time + 0.13);
      modu.frequency.setValueAtTime(410, time);
      modG.gain.setValueAtTime(520, time);
      modG.gain.exponentialRampToValueAtTime(10, time + 0.12);
      g.gain.setValueAtTime(0.42 * v, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
      modu.connect(modG); modG.connect(car.frequency);
      car.connect(g); g.connect(dest);
      car.start(time); modu.start(time);
      car.stop(time + 0.15); modu.stop(time + 0.15);
    } else {
      [1180, 1765, 2640].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, time);
        g.gain.setValueAtTime((0.28 / (idx + 1)) * v, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + 0.22 - idx * 0.04);
        osc.connect(g); g.connect(dest);
        osc.start(time); osc.stop(time + 0.24);
      });
    }
  }

  triggerBass(midi, time, durSec, vel) {
    const ctx = this.ctx;
    const dest = this.channels[1].input;
    const freq = midiToFreq(midi);
    const v = clamp(vel, 0.05, 1);
    const end = time + Math.max(0.06, durSec);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, time);
    const car = ctx.createOscillator();
    car.type = 'sawtooth';
    car.frequency.setValueAtTime(freq, time);
    const modu = ctx.createOscillator();
    modu.type = 'sine';
    modu.frequency.setValueAtTime(freq * 2, time);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 4.2 * v, time);
    modGain.gain.exponentialRampToValueAtTime(freq * 0.35, Math.min(end, time + 0.18));
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.75 * v, time + 0.008);
    env.gain.setValueAtTime(0.68 * v, Math.max(time + 0.01, end - 0.02));
    env.gain.exponentialRampToValueAtTime(0.001, end + 0.04);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;
    const carGain = ctx.createGain();
    carGain.gain.value = 0.52;
    modu.connect(modGain); modGain.connect(car.frequency);
    sub.connect(subGain); car.connect(carGain);
    subGain.connect(env); carGain.connect(env);
    env.connect(dest);
    [sub, car, modu].forEach((o) => { o.start(time); o.stop(end + 0.05); });
  }

  triggerChords(midi, time, durSec, vel) {
    const ctx = this.ctx;
    const dest = this.channels[2].input;
    const freq = midiToFreq(midi);
    const v = clamp(vel, 0.05, 1);
    const end = time + Math.max(0.08, durSec);
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0.001, time);
    vg.gain.linearRampToValueAtTime(0.16 * v, time + 0.022);
    vg.gain.setValueAtTime(0.14 * v, Math.max(time + 0.025, end - 0.03));
    vg.gain.exponentialRampToValueAtTime(0.001, end + 0.08);
    vg.connect(dest);
    [-25, -11, 0, 11, 25].forEach((cents) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(cents, time);
      osc.connect(vg);
      osc.start(time);
      osc.stop(end + 0.09);
    });
  }

  triggerLead(midi, time, durSec, vel, glideRef) {
    const ctx = this.ctx;
    const dest = this.channels[3].input;
    const freq = midiToFreq(midi);
    const v = clamp(vel, 0.05, 1);
    const end = time + Math.max(0.06, durSec);
    const startFreq = glideRef && glideRef.val ? glideRef.val : freq;
    if (glideRef) glideRef.val = freq;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'square';
    o1.frequency.setValueAtTime(startFreq, time);
    o1.frequency.exponentialRampToValueAtTime(freq, time + 0.042);
    o2.frequency.setValueAtTime(startFreq * 1.004, time);
    o2.frequency.exponentialRampToValueAtTime(freq * 1.004, time + 0.042);
    const mix2 = ctx.createGain();
    mix2.gain.value = 0.35;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.48 * v, time + 0.01);
    env.gain.setValueAtTime(0.42 * v, Math.max(time + 0.015, end - 0.02));
    env.gain.exponentialRampToValueAtTime(0.001, end + 0.05);
    o1.connect(env); o2.connect(mix2); mix2.connect(env);
    env.connect(dest);
    [o1, o2].forEach((o) => { o.start(time); o.stop(end + 0.06); });
  }

  triggerPluck(midi, time, durSec, vel) {
    const ctx = this.ctx;
    const dest = this.channels[4].input;
    const freq = midiToFreq(midi);
    const v = clamp(vel, 0.05, 1);
    const decay = clamp(durSec, 0.09, 0.26);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'triangle';
    o2.type = 'sawtooth';
    o1.frequency.setValueAtTime(freq, time);
    o2.frequency.setValueAtTime(freq * 2, time);
    const o2g = ctx.createGain();
    o2g.gain.value = 0.28;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 4.2;
    lp.frequency.setValueAtTime(Math.min(14000, freq * 14), time);
    lp.frequency.exponentialRampToValueAtTime(Math.max(280, freq * 1.6), time + decay * 0.85);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.62 * v, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.001, time + decay);
    o1.connect(lp); o2.connect(o2g); o2g.connect(lp);
    lp.connect(env); env.connect(dest);
    [o1, o2].forEach((o) => { o.start(time); o.stop(time + decay + 0.02); });
  }

  triggerFx(row, time, vel, root) {
    const ctx = this.ctx;
    const dest = this.channels[5].input;
    const v = clamp(vel, 0.05, 1);
    const baseFreq = midiToFreq(60 + root);
    if (row === 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 4, time);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.5, time + 0.11);
      g.gain.setValueAtTime(0.45 * v, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
      osc.connect(g); g.connect(dest);
      osc.start(time); osc.stop(time + 0.13);
    } else if (row === 1) {
      const osc = ctx.createOscillator();
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.0;
      bp.frequency.setValueAtTime(300, time);
      bp.frequency.exponentialRampToValueAtTime(6500, time + 0.42);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseFreq * 0.5, time);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 4, time + 0.42);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, time);
      g.gain.exponentialRampToValueAtTime(0.48 * v, time + 0.39);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.44);
      osc.connect(g); noise.connect(bp); bp.connect(g); g.connect(dest);
      osc.start(time); noise.start(time);
      osc.stop(time + 0.45); noise.stop(time + 0.45);
    } else if (row === 2) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      [1, 2.5, 1.5, 3.2, 2.0].forEach((mult, idx) => osc.frequency.setValueAtTime(baseFreq * mult, time + idx * 0.022));
      g.gain.setValueAtTime(0.36 * v, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
      osc.connect(g); g.connect(dest);
      osc.start(time); osc.stop(time + 0.13);
    } else {
      const formants = row === 3 ? [750, 1220, 2650] : row === 4 ? [440, 2250, 2950] : [420, 820, 2500];
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseFreq * 0.96, time);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.02, time + 0.05);
      osc.frequency.setValueAtTime(baseFreq, time + 0.14);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(0.55 * v, time + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.24);
      formants.forEach((f, idx) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f, time);
        bp.Q.value = idx === 0 ? 5.5 : 7.0;
        const fg = ctx.createGain();
        fg.gain.value = idx === 0 ? 1.0 : idx === 1 ? 0.72 : 0.36;
        osc.connect(bp); bp.connect(fg); fg.connect(env);
      });
      env.connect(dest);
      osc.start(time); osc.stop(time + 0.26);
    }
  }
}

/* =====================================================================
   SCHEDULER: decides what plays on every 16th-step
   ===================================================================== */
let audioCtx = null;
let liveGraph = null;
let schedulerTimer = null;
let nextStepTime = 0;
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;
const liveGlide = { val: null };

function ensureAudio() {
  if (!audioCtx) {
    // Lets sound play even when the iPad's silent switch is on (Safari 17+)
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    liveGraph = new SoundGraph(audioCtx, state);
    // iOS: play one silent sample inside this first tap so sound is fully unlocked
    try {
      const buf = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      src.start(0);
    } catch (_) {}
  }
  if (audioCtx.state !== 'running') audioCtx.resume();
}

// Which chord number is playing right now (bass and arp follow this)
function chordDegAt(p, active, starts, absStep) {
  const s = active[2];
  const clip = s !== null && p.grid[s] ? p.grid[s][2] : null;
  if (!clip) return 0;
  const pos = mod(absStep - starts[2], clip.per * 4);
  return clip.prog[Math.floor(pos / clip.per)] ?? 0;
}

function scheduleTrack(graph, p, t, clip, absStep, start, time, stepDur, glideRef, chordDeg) {
  const kind = TRACK_META[t].kind;
  const pos = mod(absStep - start, clipLen(clip, t));

  if (kind === 'drums' || kind === 'fx') {
    for (let r = 0; r < 6; r++) {
      const c = clip.steps[r][pos];
      if (c && c.on && (c.prob >= 1 || Math.random() <= c.prob)) {
        if (kind === 'drums') graph.triggerDrum(r, time, c.vel, p.tracks, p.bpm);
        else graph.triggerFx(r, time, c.vel, p.root);
      }
    }
    return;
  }

  if (kind === 'chords') {
    const idx = Math.floor(pos / clip.per);
    const within = pos % clip.per;
    let hit = false;
    let dur = 1;
    if (clip.style === 'hold') { hit = within === 0; dur = clip.per; }
    else if (clip.style === 'pulse') { hit = within % 4 === 0; dur = 3; }
    else { hit = within % 4 === 2; dur = 1; }
    if (hit) chordMidis(p, clip.prog[idx], clip.spice).forEach((m) => graph.triggerChords(m, time, dur * stepDur * 0.94, 0.88));
    return;
  }

  if (kind === 'bass' && clip.mode === 'follow') {
    const scale = chordScale(p);
    const base = trackBase(p, 1);
    const shift = chordDeg >= 4 ? -7 : 0;
    for (let r = 0; r < 3; r++) {
      const c = clip.steps[r][pos];
      if (!c.on) continue;
      let len = 1;
      while (len < 4 && !clip.steps.some((row) => row[(pos + len) % 16].on)) len++;
      const d = (r === 2 ? chordDeg : r === 1 ? chordDeg + 4 : chordDeg + 7) + shift;
      graph.triggerBass(degToMidi(d, base, scale), time, len * stepDur * 0.92, c.vel);
    }
    return;
  }

  if (kind === 'pluck' && clip.arp && clip.arp.on) {
    const c = clip.arpSteps[0][pos];
    if (!c.on) return;
    const rate = clip.arp.rate;
    if (rate === 8 && pos % 2) return;
    const subs = rate === 32 ? 2 : 1;
    const degs = chordDegs(chordDeg, false);
    const pool = [...degs, degs[0] + 7].map((d) => degToMidi(d, trackBase(p, 4), chordScale(p)));
    const seq = clip.arp.dir === 'down' ? [...pool].reverse()
      : clip.arp.dir === 'updown' ? [...pool, ...pool.slice(1, -1).reverse()]
      : pool;
    for (let k = 0; k < subs; k++) {
      const tick = Math.floor((absStep * subs + k) / (rate === 8 ? 2 : 1));
      const noteDur = rate === 8 ? stepDur * 1.8 : (stepDur / subs) * 0.9;
      graph.triggerPluck(seq[tick % seq.length], time + k * (stepDur / subs), noteDur, c.vel);
    }
    return;
  }

  // Drawn notes (bass DRAW, lead, pluck without arp)
  const scale = moodScale(p);
  const base = trackBase(p, t);
  clip.notes.forEach((n) => {
    if (n.start !== pos) return;
    const m = degToMidi(n.deg, base, scale);
    const ds = n.dur * stepDur * 0.94;
    if (t === 1) graph.triggerBass(m, time, ds, n.vel);
    else if (t === 3) graph.triggerLead(m, time, ds, n.vel, glideRef);
    else if (t === 4) graph.triggerPluck(m, time, ds, n.vel);
  });
}

function queueScene(s) {
  for (let t = 0; t < 6; t++) {
    if (state.grid[s][t]) runtime.queued[t] = s;
    else if (runtime.active[t] !== null) runtime.queued[t] = -1;
    else runtime.queued[t] = null;
  }
}
function activateSceneNow(s) {
  for (let t = 0; t < 6; t++) {
    runtime.active[t] = state.grid[s][t] ? s : null;
    runtime.queued[t] = null;
    runtime.starts[t] = 0;
  }
}

function schedulerTick() {
  if (!runtime.isPlaying || !audioCtx) return;
  while (nextStepTime < audioCtx.currentTime + SCHEDULE_AHEAD_SEC) {
    const stepInBar = runtime.totalSteps % 16;
    const stepDur = 60 / state.bpm / 4;

    if (stepInBar === 0) {
      // Song mode: move to the next part when this one is done
      const parts = state.song.parts;
      if (runtime.songActive && parts.length && runtime.totalSteps - runtime.partStart >= state.song.bars * 16) {
        runtime.songIdx = (runtime.songIdx + 1) % parts.length;
        runtime.partStart = runtime.totalSteps;
        queueScene(parts[runtime.songIdx]);
      }
      // Clips you launched start on the next bar so they stay in time
      let changed = false;
      for (let t = 0; t < 6; t++) {
        if (runtime.queued[t] !== null) {
          runtime.active[t] = runtime.queued[t] === -1 ? null : runtime.queued[t];
          runtime.starts[t] = runtime.totalSteps;
          runtime.queued[t] = null;
          changed = true;
        }
      }
      if (changed) {
        recordEvent('clips', { active: [...runtime.active], starts: [...runtime.starts] });
        requestAnimationFrame(renderMatrixStates);
      }
      if (runtime.isRecording && runtime.totalSteps - runtime.recStart >= runtime.recTarget * 16) {
        finishWavRecording();
      }
    }

    const swing = stepInBar % 2 === 1 ? (state.swing / 100) * 0.5 * stepDur : 0;
    const playTime = nextStepTime + swing;
    const cd = chordDegAt(state, runtime.active, runtime.starts, runtime.totalSteps);
    for (let t = 0; t < 6; t++) {
      const s = runtime.active[t];
      const clip = s !== null ? state.grid[s][t] : null;
      if (clip) scheduleTrack(liveGraph, state, t, clip, runtime.totalSteps, runtime.starts[t], playTime, stepDur, liveGlide, cd);
    }

    runtime.currentStep = stepInBar;
    runtime.totalSteps++;
    nextStepTime += stepDur;
  }
}

function startTransport(useSong) {
  ensureAudio();
  if (runtime.isPlaying) return;
  runtime.songActive = !!(useSong && state.song.parts.length);
  if (runtime.songActive) {
    runtime.songIdx = 0;
    runtime.partStart = 0;
    activateSceneNow(state.song.parts[0]);
  } else {
    for (let t = 0; t < 6; t++) {
      if (runtime.queued[t] !== null) {
        runtime.active[t] = runtime.queued[t] === -1 ? null : runtime.queued[t];
        runtime.queued[t] = null;
      }
    }
  }
  runtime.starts.fill(0);
  runtime.isPlaying = true;
  runtime.totalSteps = 0;
  runtime.currentStep = 0;
  liveGlide.val = null;
  nextStepTime = audioCtx.currentTime + 0.05;
  if (runtime.isRecording) {
    runtime.recStart = 0;
    runtime.recEvents = [];
    recordEvent('clips', { active: [...runtime.active], starts: [...runtime.starts] });
    recordEvent('mix', clone(state.tracks));
  }
  schedulerTick();
  schedulerTimer = setInterval(schedulerTick, LOOKAHEAD_MS);
  updateTransportUI();
  renderMatrixStates();
}

function stopTransport() {
  runtime.isPlaying = false;
  runtime.songActive = false;
  clearInterval(schedulerTimer);
  schedulerTimer = null;
  runtime.currentStep = 0;
  liveGlide.val = null;
  if (runtime.isRecording) finishWavRecording();
  updateTransportUI();
  renderMatrixStates();
}

function togglePlay() {
  if (runtime.isPlaying) stopTransport();
  else startTransport(state.song.on);
}

// The round button on a clip: start it, or stop it if it's already playing
function launchClip(s, t) {
  ensureAudio();
  if (!state.grid[s][t]) return;
  runtime.selScene = s;
  runtime.selTrack = t;
  if (!runtime.isPlaying) {
    runtime.active[t] = s;
    runtime.queued[t] = null;
    startTransport(false);
  } else if (runtime.active[t] === s && runtime.queued[t] === null) {
    runtime.queued[t] = -1;
  } else {
    runtime.queued[t] = s;
  }
  renderAll();
}

// The ▶ button at the end of a row: play that whole part
function launchScene(s) {
  ensureAudio();
  runtime.selScene = s;
  if (!runtime.isPlaying) {
    activateSceneNow(s);
    startTransport(false);
  } else {
    queueScene(s);
  }
  renderAll();
}

/* =====================================================================
   PREVIEW SOUNDS (when you tap things)
   ===================================================================== */
function now() { ensureAudio(); return audioCtx.currentTime; }
function previewDeg(t, deg) {
  const time = now();
  const m = degToMidi(deg, trackBase(state, t), moodScale(state));
  if (t === 1) liveGraph.triggerBass(m, time, 0.25, 0.9);
  else if (t === 3) liveGraph.triggerLead(m, time, 0.28, 0.9, null);
  else if (t === 4) liveGraph.triggerPluck(m, time, 0.22, 0.9);
}
function previewChord(deg, spice) {
  const time = now();
  chordMidis(state, deg, spice).forEach((m) => liveGraph.triggerChords(m, time, 0.6, 0.85));
}
function previewRow(t, r) {
  const time = now();
  const kind = TRACK_META[t].kind;
  if (kind === 'drums') liveGraph.triggerDrum(r, time, 0.95, state.tracks, state.bpm);
  else if (kind === 'fx') liveGraph.triggerFx(r, time, 0.95, state.root);
  else if (kind === 'bass') {
    const d = r === 2 ? 0 : r === 1 ? 4 : 7;
    liveGraph.triggerBass(degToMidi(d, trackBase(state, 1), chordScale(state)), time, 0.3, 0.9);
  } else if (kind === 'pluck') {
    liveGraph.triggerPluck(degToMidi(0, trackBase(state, 4), chordScale(state)), time, 0.2, 0.85);
  }
}
