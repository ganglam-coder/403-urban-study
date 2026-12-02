/* Legend. Each row knows which features it stands for (t = {layerId: test}), so hovering a row highlights
 * them on the map and clicking a row switches them off and on. */
'use strict';

const row = (c, l, t, kind = 'fill') => ({ c, l, t, kind });
const eq = (p, v) => ['==', ['get', p], v];
const all = ids => Object.fromEntries(ids.map(id => [id, true]));

function themeLegend() {
  switch (state.theme) {
    case 'status': return { title: 'Current status', rows: [
      ...Object.entries(FN).filter(([k]) => !['unknown', 'other', 'field', 'vacant', 'airfield'].includes(k)).map(([k, [c, l]]) => row(c, l, { buildings: eq('cat', k) })),
      row('#f4a259', 'Freeway', { roads: eq('cls', 'freeway'), 'roads-casing': eq('cls', 'freeway') }, 'line'),
      row('#fff1c1', 'Arterial road', { roads: eq('cls', 'arterial'), 'roads-casing': eq('cls', 'arterial') }, 'line'),
      row('#4a4a4a', 'Freight rail', all(['rail-freight']), 'line'),
      ...(STATUS.some(s => s[0] === 'st-metro') ? [row('#0072bc', 'Metro A Line', all(['rail-metro', 'stations']), 'line')] : []),
      ...(STATUS.some(s => s[0] === 'st-air') ? [row('#8fa3ad', 'Runway / taxiway', all(['aero-a', 'aero-l']), 'line')] : []),
      row(GREEN, 'Park / green space', all(['green'])), row(WATER, 'River / channel / basin', all(['water-a', 'water-l'])),
      row('#c1121f', 'Power line / substation', all(['power-line', 'power-site']), 'line')] };
    case 'ethnicity': if (state.ethNone) return { title: `No census data for ${state.year}`, rows: [], note: `Census data exist for ${CENSUS.join(', ')}; each covers its decade. Other years are left blank.` };
      return { title: `Largest group · Census ${state.ethYear || 2020}`, note: 'Darker color = larger majority',
      rows: ethKeys(state.ethYear || 2020).map(k => row(ETH[k][0], ethLabel(k, state.ethYear), { 'eth-nb': eq('main', k), 'eth-blocks': eq('main', k), 'eth-label': eq('main', k) })) };
    case 'zoning': return { title: 'Zoning (SCAG class)', note: 'Same colors as the building functions.',
      rows: ZONES.map(([c, l, cls]) => row(c, l, { 'zoning-fill': ['in', ['get', 'cls'], ['literal', cls]] })) };
    case 'nb':
      if (state.showHolc) return { title: 'HOLC grade (1939)', rows: Object.entries(HOLC).map(([k, [c, l]]) => row(c, l, { 'holc-fill': eq('grade', k), 'holc-line': eq('grade', k) })) };
      return { title: `First developed · ${state.year}`, note: 'Deeper color = longer history',
        rows: NB_BINS.map(([a, b, l]) => { const t = inRange(['get', 'founded'], a, b); return row(nbColor(Math.max(a, 1844) + (b - a > 100 ? 0 : (b - a) / 2)), l, { 'nb-age': t, 'nb-year-label': t, 'nb-fill': t }); }) };
    case 'infra': return { title: `Built in period · ${state.year}`, note: 'Buildings and infrastructure take the color of the period they were built in.',
      rows: PERIODS.map((p, i) => {
        const pi = eq('period', i);
        return row(p.color, p.label, { 'bld-period': inRange(BYEAR, p.from, p.to), 'recon-period': inRange(['get', 'built'], p.from, p.to),
          'infra-area': pi, 'infra-line': pi, 'infra-line-casing': pi, 'infra-point': pi, 'infra-label': pi, 'infra-label-pt': pi });
      }) };
    case 'fn': {
      const code = ['slice', ['coalesce', ['get', 'h'], ''], photoIndex(state.year) * 2, photoIndex(state.year) * 2 + 1];
      const keys = state.fnSel === 'all' ? Object.keys(FN_CODE).filter(k => fnStats().some(y => y[k])) : [state.fnSel];
      const rows = keys.map(k => row(FN[k][0], FN[k][1], { 'fn-lot': ['==', code, FN_CODE[k]], 'fn-bld': eq('cat', k) }));
      if (state.fnSel !== 'all') rows.push(row('#c9c4ba', 'Other buildings', all(['fn-ctx'])));
      return { title: hasPhoto(state.year) ? `Lots by use · ${photoFor(state.year).year} photo` : `Buildings by use · ${state.year} (no photo yet)`, note: 'Pale = the lot, dark = its buildings standing that year.', rows };
    }
    case 'fg': return { title: `Figure-ground · ${state.year}`, rows: [row('#000', 'Building standing', all(['fg-bld'])),
      ...(state.recon ? [row('#000', 'Demolished building (traced from old photos)', all(['fg-recon']))] : [])] };
  }
  return null;
}

function legendModel(view) {
  const theme = themeLegend();
  if (view === 'map') return theme;
  const withOverlay = m => ovOf(view) > 0 && theme ? { ...m, rows: [...m.rows, { kind: 'head', l: theme.title }, ...theme.rows] } : m;
  const cats = new Set(state.data.parcels.features.map(f => f.properties.cat));
  const lotRows = Object.entries(FN).filter(([k]) => cats.has(k)).map(([k, [c, l]]) => row(mix(c, '#ffffff', 0.25), l, { 'lot-fill': eq('cat', k), 'block-fill': eq('cat', k) }));
  if (view === 'satellite') {
    const lots = ovOf('satellite', 'lots') > 0 ? { title: 'Lots by use (today)', rows: lotRows } : null;
    return lots ? withOverlay(lots) : ovOf(view) > 0 ? theme : null;
  }
  const o = state.lotOpts, rows = [...lotRows];
  if (o.shaped) rows.push(row('#111', 'Lot shaped by infrastructure (outline)', all(['lot-shaped']), 'line'));
  if (o.infra) rows.push(row('#2f2f2f', 'Road / rail', { 'lots-infra-l': ['!=', ['get', 'kind'], 'water'], 'lots-infra-a': ['!=', ['get', 'kind'], 'water'] }, 'line'),
    row('#7fb2d9', 'River / channel', { 'lots-infra-l': eq('kind', 'water'), 'lots-infra-a': eq('kind', 'water') }));
  if (o.bld) rows.push(row('#111', 'Building', all(['lots-bld'])));
  return withOverlay({ title: 'Lots by use (today)', rows, note: 'LA County parcels with their Assessor use.' });
}

function renderLegend() {
  if (typeof renderRowPicker === 'function') renderRowPicker();
  const el = $('legend'), m = state.legend;
  if (!m) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="legend-head"><h4>${m.title}</h4><span class="legend-toggle" title="Collapse / expand"></span></div>
    <div class="legend-body">${m.rows.map((r, i) => r.kind === 'head' ? `<h4 class="legend-sub">${r.l}</h4>` :
      `<div class="row${r.t ? ' live' : ''}${state.hidden.has(r.l) ? ' off' : ''}" data-i="${i}"><span class="sw${r.kind === 'line' ? ' line' : ''}" style="background:${r.c}"></span>${r.l}</div>`).join('')}
    ${m.note ? `<p class="muted">${m.note}</p>` : ''}${m.rows.some(r => r.t) ? '<p class="muted hint-line">Hover to highlight · click to switch off/on</p>' : ''}</div>`;
}

function bindLegend() {
  const el = $('legend');
  const rowOf = e => { const r = e.target.closest('.row.live'); return r && state.legend.rows[+r.dataset.i]; };
  el.addEventListener('click', e => {
    if (e.target.closest('.legend-head')) {
      el.classList.toggle('collapsed');
      try { localStorage.setItem('legendCollapsed', el.classList.contains('collapsed') ? '1' : ''); } catch (_) {}
      return;
    }
    const r = rowOf(e);
    if (!r) return;
    state.hidden.has(r.l) ? state.hidden.delete(r.l) : state.hidden.add(r.l);
    state.hover = null;
    applyAll();
  });
  // (while an export renders, the highlight belongs to the export)
  el.addEventListener('mouseover', e => { if (state.busy) return; const r = rowOf(e); if (r !== state.hover && !(r && state.hidden.has(r.l))) { state.hover = r || null; applyMaps(); } });
  el.addEventListener('mouseleave', () => { if (state.hover && !state.busy) { state.hover = null; applyMaps(); } });
  try { if (localStorage.getItem('legendCollapsed')) el.classList.add('collapsed'); } catch (_) {}
}
