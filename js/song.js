/* =====================================================================
   SONG: the song strip
   Chains parts (scenes) into a full song under the clip grid.
   ===================================================================== */
'use strict';

/* =====================================================================
   SONG STRIP (chain parts into a full song)
   ===================================================================== */
function renderSong() {
  const w = $('#song-strip');
  w.innerHTML = '';
  const tog = el('button', 'tog' + (state.song.on ? ' on' : ''), 'SONG');
  tog.addEventListener('click', () => {
    state.song.on = !state.song.on;
    if (runtime.isPlaying) {
      runtime.songActive = state.song.on && state.song.parts.length > 0;
      runtime.songIdx = -1;
      runtime.partStart = -1e9;  // jump into part 1 on the next bar
    }
    save();
    renderSong();
  });
  w.appendChild(tog);

  const chips = el('div', 'chips');
  state.song.parts.forEach((s, i) => {
    const c = el('button', 'chip', String(s + 1));
    c.dataset.i = i;
    c.style.setProperty('--c', DEG_COLORS[s % 7]);
    c.addEventListener('click', () => {  // tap a part to remove it
      remember();
      state.song.parts.splice(i, 1);
      save();
      renderSong();
    });
    chips.appendChild(c);
  });
  w.appendChild(chips);

  const add = el('button', '', `+ ${runtime.selScene + 1}`);
  add.addEventListener('click', () => {
    remember();
    state.song.parts.push(runtime.selScene);
    save();
    renderSong();
    w.scrollLeft = w.scrollWidth;
  });
  w.appendChild(add);

  const bars = el('select');
  [1, 2, 4, 8].forEach((b) => bars.appendChild(new Option(`${b} bar${b > 1 ? 's' : ''} each`, b)));
  bars.value = state.song.bars;
  bars.addEventListener('change', () => {
    remember();
    state.song.bars = parseInt(bars.value, 10);
    save();
  });
  w.appendChild(bars);
}
