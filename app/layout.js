/* Side windows (sidebar, info card, legend, Export, drawings to download): drag the edge to change the width,
 * press the arrow on the edge to collapse. Widths and collapsed state are remembered in this browser. */
'use strict';

const PANELS = {               // dir: +1 = the window is left of its edge (dragging right widens it), -1 = right of it
  sidebar: { dir: 1, min: 240, max: 640, w: 340, arrow: true },
  export: { dir: -1, min: 250, max: 560, w: 310, arrow: true },
  tray: { dir: -1, min: 180, max: 640, w: 250, arrow: true },
  info: { dir: -1, min: 280, max: 900, w: 380 },      // collapses with its own button
  legend: { dir: -1, min: 190, max: 560, w: 270 },    // collapses by clicking its title
};
const panelKey = id => 'panel:' + id;
const savePanel = id => { try { localStorage.setItem(panelKey(id), JSON.stringify({ w: PANELS[id].w, c: !!PANELS[id].collapsed })); } catch (_) {} };

function setPanelWidth(id, w) {
  const P = PANELS[id];
  P.w = Math.round(Math.max(P.min, Math.min(P.max, w)));
  $(id).style.width = P.w + 'px';
}
function collapsePanel(id, c) {
  PANELS[id].collapsed = c;
  $(id).classList.toggle('collapsed-x', c);
  const b = document.querySelector(`.edge[data-panel="${id}"] button`);
  if (b) {
    b.textContent = (PANELS[id].dir > 0) === c ? '›' : '‹';
    b.title = b.ariaLabel = c ? 'Show this window' : 'Hide this window';
  }
  savePanel(id);
  resizeMaps();
}
function bindPanels() {
  document.querySelectorAll('.edge').forEach(el => {
    const id = el.dataset.panel, P = PANELS[id];
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(panelKey(id)) || '{}'); } catch (_) {}
    setPanelWidth(id, saved.w || P.w);
    if (P.arrow) {
      const b = document.createElement('button');
      b.onpointerdown = e => e.stopPropagation();
      b.onclick = () => collapsePanel(id, !P.collapsed);
      el.append(b);
      collapsePanel(id, !!saved.c);
    }
    let x0 = null, w0 = 0;
    el.onpointerdown = e => { if (P.collapsed) return; x0 = e.clientX; w0 = P.w; el.setPointerCapture(e.pointerId); el.classList.add('drag'); e.preventDefault(); };
    el.onpointermove = e => {
      if (x0 === null) return;
      // the map keeps at least 320 px; floating windows may not leave the map
      const stage = $('stage').clientWidth, room = ['info', 'legend'].includes(id) ? stage - 90 : P.w + stage - 320;
      setPanelWidth(id, Math.min(w0 + (e.clientX - x0) * P.dir, Math.max(P.min, room)));
      updateFrame();
    };
    el.onpointerup = el.onpointercancel = () => { if (x0 === null) return; x0 = null; el.classList.remove('drag'); savePanel(id); resizeMaps(); };
  });
  $('info-collapse').onclick = () => collapseInfo(!$('info').classList.contains('min'));
}
function collapseInfo(c) {
  const h = document.querySelector('#info-body h2');
  $('info-min').textContent = h ? h.textContent : 'Details';
  $('info').classList.toggle('min', c);
}
