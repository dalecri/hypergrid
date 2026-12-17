/* =====================================================================
   VIEW: picks the iPad (touch) view or the PC (desk) view
   It checks the input type, not the screen width: an iPad in landscape is
   as wide as a laptop. The switch in the ... menu overrides the choice and
   is remembered on this device. Loads first, so the right look shows at once.
   ===================================================================== */
'use strict';

const VIEW_KEY = 'hypergrid_view';   // where the manual choice is remembered

const HGView = {
  // 'touch' or 'desk'
  current: 'touch',

  // What this device looks like: a finger screen or a mouse
  detect() {
    return window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'desk';
  },

  apply(view) {
    this.current = view;
    document.body.classList.toggle('view-touch', view === 'touch');
    document.body.classList.toggle('view-desk', view === 'desk');
  },

  // Called by the "Switch view" menu button
  toggle() {
    const next = this.current === 'touch' ? 'desk' : 'touch';
    try { localStorage.setItem(VIEW_KEY, next); } catch (_) {}
    this.apply(next);
  },

  init() {
    let saved = null;
    try { saved = localStorage.getItem(VIEW_KEY); } catch (_) {}
    this.apply(saved === 'touch' || saved === 'desk' ? saved : this.detect());
  }
};

HGView.init();
