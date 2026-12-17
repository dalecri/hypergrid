/* =====================================================================
   EDITOR: chords
   Chord buttons 1 to 7 and the ready-made progressions.
   ===================================================================== */
'use strict';

function renderChordEditor(body, clip) {
  const wrap = el('div', 'ch-wrap');

  const slots = el('div', 'ch-slots');
  clip.prog.forEach((d, i) => {
    const b = el('button', 'ch-slot' + (i === runtime.chordSlot ? ' sel' : ''), String(d + 1));
    b.style.setProperty('--c', DEG_COLORS[d]);
    b.addEventListener('click', () => {
      runtime.chordSlot = i;
      previewChord(d, clip.spice);
      renderEditor();
    });
    slots.appendChild(b);
  });

  const pickRow = el('div', 'ch-pick');
  for (let d = 0; d < 7; d++) {
    const b = el('button', 'cbtn', String(d + 1));
    b.style.setProperty('--c', DEG_COLORS[d]);
    b.addEventListener('click', () => {
      remember();
      clip.prog[runtime.chordSlot] = d;
      previewChord(d, clip.spice);
      runtime.chordSlot = (runtime.chordSlot + 1) % 4;  // jump to the next slot
      changed();
    });
    pickRow.appendChild(b);
  }

  const pre = el('div', 'ch-pre');
  PROGRESSIONS.forEach((p) => {
    const b = el('button', '', p.label);
    b.addEventListener('click', () => {
      remember();
      clip.prog = [...p.prog];
      clip.spice = !!p.spice;
      runtime.chordSlot = 0;
      previewChord(p.prog[0], clip.spice);
      changed();
    });
    pre.appendChild(b);
  });

  wrap.append(slots, pickRow, pre);
  body.appendChild(wrap);
}

/* ---------- Track sound panel (right side) ---------- */
