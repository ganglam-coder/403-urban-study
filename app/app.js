/* LA Urban Study — core: state, maps, views, time, focus.
 * The page is organised on four axes:
 *   THEME (sidebar)  what is colored: current status, ethnicity, zoning, neighborhoods, infrastructure
 *   VIEW  (top bar)  what it is drawn on: Map, Satellite (photo of the year), Lots (today's lots by use)
 *   YEAR  (slider)   when: picks the photo, and filters neighborhoods / infrastructure / buildings
 *   FOCUS (click)    where: the clicked neighborhood, lot or item stays highlighted in every view
 * Everything area-specific lives in areas/<id>/. Other modules: config, layers, panels, legend, export. */
'use strict';

const qs = new URLSearchParams(location.search);
const DATA_FILES = ['boundary', 'mask', 'buildings', 'parcels', 'zoning', 'roads', 'rail', 'water_lines', 'water_areas', 'green', 'power',
  'infrastructure', 'ethnicity_neighborhoods', 'ethnicity_blocks', 'holc', 'buildings_recon', 'stations', 'neighborhoods', 'lot_blocks', 'aeroway'];
const THEMES = [
  { id: 'status', title: 'Current status', sub: 'Buildings, transport, green' },
  { id: 'ethnicity', title: 'Ethnicity', sub: 'Census 1940–2020 · timeline', time: true },
  { id: 'zoning', title: 'Zoning', sub: '2024 regional zoning' },
  { id: 'nb', title: 'Neighborhoods', sub: 'History depth · timeline', time: true },
  { id: 'infra', title: 'Infrastructure', sub: 'Periods · timeline', time: true },
  { id: 'fn', title: 'Building functions', sub: 'One use at a time · timeline', time: true },
  { id: 'fg', title: 'Figure-ground', sub: 'Black & white · timeline', time: true },
];
const STATUS = [['st-bld', 'Buildings by function'], ['st-lots', 'Lots (parcels)'], ['roads', 'Roads & highways'], ['st-rail', 'Freight rail & yards'],
  ['st-metro', 'Metro A Line (light rail)'], ['st-air', 'Airport runways & taxiways'], ['st-green', 'Greenery, river & channels', 'water'], ['st-power', 'Power lines & substations'],
  ['nb-line', 'Neighborhood outlines', 'lbl-nb']];
const VIEW_NAME = { map: 'Map', satellite: 'Aerial photo', lots: 'Lots' };
const FOCUS_OP = { map: [0.3, 0.16], satellite: [0.5, 0.1], lots: [0.45, 0.12] };   // [dim outside, tint inside]

const state = {
  areaId: qs.get('area'), cfg: null, base: '', data: {}, content: {}, maps: {},
  theme: THEMES.some(t => t.id === qs.get('theme')) ? qs.get('theme') : 'status', view: 'map', compare: 'single', year: 0,
  labels: true, overlay: {}, lotOpts: { merge: true, shaped: false, infra: true, bld: false, outline: false }, fnSel: 'all',
  toggles: Object.fromEntries(STATUS.map(s => [s[0], true])), ethMode: 'nb', showHolc: false, recon: true,
  focus: null, legend: null, hidden: new Set(), hover: null, exports: [],
};

// 'no-cache' = ask the server whether the file changed, so an update is never hidden by an old copy
async function getJSON(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
const empty = () => ({ type: 'FeatureCollection', features: [] });

async function boot() {
  const index = await getJSON('areas/index.json');
  state.areaId = state.areaId || index[0].id;
  const sel = $('area-select');
  index.forEach(a => sel.add(new Option(a.title, a.id, false, a.id === state.areaId)));
  sel.onchange = () => { location.search = `?area=${sel.value}`; };
  const B = state.base = `areas/${state.areaId}/`;
  const cfg = state.cfg = await getJSON(B + 'area.json');
  setMilestones(cfg.milestones);
  Object.assign(SHAPER, cfg.shapers);
  document.title = `${cfg.title} — LA Urban Study`;
  $('area-title').textContent = cfg.title;
  $('area-subtitle').textContent = cfg.subtitle || '';
  await Promise.all(DATA_FILES.map(async f => { state.data[f] = await getJSON(f === 'neighborhoods' ? B + 'neighborhoods.geojson' : `${B}web/${f}.geojson`).catch(empty); }));
  const opt = (p, fb) => getJSON(B + p).catch(() => fb);
  [state.content.neighborhoods, state.content.infrastructure, state.content.sources, state.content.nbStats, state.content.ethHistory, state.content.booms, state.content.boomText, state.content.ethPast, state.content.changes, state.content.changeText] =
    await Promise.all([opt('content/neighborhoods.json', {}), opt('content/infrastructure.json', []), opt('content/sources.json', []), opt('web/nb_stats.json', {}), opt('web/eth_history.json', {}),
      opt('web/booms.json', { booms: [] }), opt('content/booms.json', {}), opt('content/eth_past.json', {}), opt('web/changes.json', {}), opt('content/changes.json', {})]);
  // layers this area doesn't have are left out of the list and the legend
  const none = { 'st-metro': !state.data.rail.features.some(f => f.properties.kind === 'metro'), 'st-air': !state.data.aeroway.features.length };
  STATUS.splice(0, STATUS.length, ...STATUS.filter(s => !none[s[0]]));
  state.data.neighborhoods.features.forEach(f => { f.properties.founded = (state.content.neighborhoods[f.properties.id] || {}).founded || 1950; });
  // label names follow the content file; "renamed": [year, name] switches the label from that year on
  // [route number, year opened] for freeways that are infrastructure items
  state.roadYears = state.content.infrastructure.flatMap(i => (i.select || []).filter(s => s.layer === 'roads' && s.prop === 'ref' && s.contains).map(s => [s.contains, i.year]));
  const infoOf = Object.fromEntries(state.content.infrastructure.map(i => [i.id, i]));
  state.data.infrastructure.features.forEach(f => {
    const p = f.properties, it = infoOf[p.id] || {};
    p.period = Math.max(0, periodOf(p.year));
    if (it.short) p.short = it.short;
    if (it.renamed) [p.y1, p.n1] = it.renamed;
  });
  const cy = [...new Set(Object.values(state.content.ethHistory).flatMap(h => Object.keys(h).map(Number)))].sort((a, b) => a - b);
  if (cy.length) CENSUS.splice(0, CENSUS.length, ...cy);
  state.data.buildings.features.forEach(f => { f.properties.m2 = Math.round(areaM2(f.geometry)); });   // footprint, for the large-building boom
  state.timeline = cfg.timeline;
  state.yearMin = Math.min(1860, MILESTONES[0][0] - 9);
  state.yearMax = state.year = state.timeline.at(-1).year;

  $('sources-list').innerHTML = '<ul>' + state.content.sources.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener">${s.title}</a>${s.note ? ` — ${s.note}` : ''}</li>`).join('') + '</ul>';
  buildThemeTabs();
  buildTimebar();
  createMaps();
  bindPanels();
  bindToolbar();
  bindLegend();
  bindExport();
}

const tileUrl = t => t.type === 'frames' ? new URL(`${state.base}tiles/${t.year}/{z}/{x}/{y}.webp`, location.href).href.replace(/%7B/g, '{').replace(/%7D/g, '}') : t.url;
const photoFor = Y => [...state.timeline].reverse().find(t => t.year <= Y) || state.timeline[0];
const paneB = () => state.view === 'satellite' ? 'lots' : state.view;
const themeObj = () => THEMES.find(t => t.id === state.theme);
// overlay sliders are kept per theme: "what" is 'theme' (theme colors) or 'lots' (lots on the photo)
const ovKey = (view, what = 'theme') => `${state.theme}|${view}|${what}`;
const ovOf = (view, what) => state.overlay[ovKey(view, what)] || 0;
const themeTime = () => themeObj().time && !(state.theme === 'ethnicity' && state.ethMode === 'blocks');
const usesTime = () => state.view === 'satellite' || state.compare !== 'single' || (themeTime() && (state.view === 'map' || ovOf(state.view) > 0));

/* ------------------------------------------------------------------ what is visible */
function themeGroups() {
  switch (state.theme) {
    case 'status': return [...STATUS.filter(s => state.toggles[s[0]]).flatMap(s => [s[0], s[2]]), state.toggles.roads && 'lbl-roads'].filter(Boolean);
    case 'ethnicity': return state.ethMode === 'blocks' ? ['eth-blocks', 'plain-bld', 'nb-line', 'lbl-nb'] : ['eth-nb', 'plain-bld', 'nb-line', 'lbl-eth'];
    case 'zoning': return ['zoning', 'roads', 'lbl-roads'];
    case 'nb': return [state.showHolc ? 'holc' : 'nb', 'nb-hit', 'nb-line', 'plain-bld', 'roads', state.showHolc ? 'lbl-nb' : 'lbl-nbyear'];
    // no road names here: freeways are named by the infrastructure labels, and only once they are built
    case 'infra': return ['infra', state.recon && 'recon', 'water', 'roads', 'lbl-infra'].filter(Boolean);
    case 'fn': return ['fn', state.fnSel !== 'all' && 'fn-ctx', 'lbl-roads'].filter(Boolean);
    case 'fg': return ['fg', state.recon && 'fg-recon'].filter(Boolean);
  }
  return [];
}
function visibleGroups(view) {
  const s = new Set(['*']);
  if (state.labels) s.add('labels');
  const tg = themeGroups();
  const lotGroups = () => state.lotOpts.merge ? ['lots-merged', 'block-hit'] : ['lots-parcels'];
  // a click selects the merged lot in every view (the single parcel only when "Merge lots" is off)
  if (state.lotOpts.merge) s.add('block-hit');
  if (view === 'map') [...(state.theme === 'fg' ? [] : ['basemap', 'mask']), 'outline', ...tg].forEach(g => s.add(g));
  else {
    if (view === 'satellite') {
      ['photo', 'outline'].forEach(g => s.add(g));
      if (ovOf('satellite', 'lots') > 0) lotGroups().forEach(g => s.add(g));
    }
    if (view === 'lots') {
      const o = state.lotOpts;
      ['lots', ...lotGroups()].forEach(g => s.add(g));
      [['shaped', 'lots-shaped'], ['infra', 'lots-infra'], ['bld', 'lots-bld'], ['outline', 'outline']].forEach(([k, g]) => o[k] && s.add(g));
    }
    if (ovOf(view) > 0) tg.forEach(g => s.add('ov:' + g));
    if (state.theme === 'nb') s.add('nb-hit');
  }
  return s;
}

// year filters: only the themes with a timeline are filtered by year
function yearFilters(Y) {
  const f = {};
  if (state.theme === 'nb') {
    ['nb-age', 'nb-year-label', 'nb-fill'].forEach(id => f[id] = ['<=', ['get', 'founded'], Y]);
    f['buildings-plain'] = ['<=', BYEAR, Y];
  }
  if (state.theme === 'infra') {
    f['bld-period'] = ['<=', BYEAR, Y];
    f['recon-period'] = ['all', ['<=', ['get', 'built'], Y], ['>', ['coalesce', ['get', 'gone'], 9999], Y], ['>=', ['get', 'conf'], 0.45]];
    const t = ['all', ['<=', ['get', 'year'], Y], ['>', ['coalesce', ['get', 'end'], 9999], Y]];
    ['infra-area', 'infra-line', 'infra-line-casing', 'infra-point', 'infra-label', 'infra-label-pt'].forEach(id => f[id] = t);
    // today's street grid as context, without freeways (they appear as infrastructure in the year they opened)
    f.roads = f['roads-casing'] = ['!', ['in', ['get', 'cls'], ['literal', ['freeway', 'ramp']]]];
  }
  if (state.ethNone) f['eth-label'] = NEVER;
  if (state.theme === 'ethnicity' && state.ethMode !== 'blocks') f['buildings-plain'] = ['<=', BYEAR, Y];   // only the buildings standing that year
  if (!hasPhoto(Y)) f['fn-lot'] = NEVER;   // no aerial photo yet: lot uses unknown
  if (state.theme === 'zoning') f.roads = ['in', ['get', 'cls'], ['literal', ['freeway', 'arterial']]];
  // freeway names only from the year the freeway opened (matched to infrastructure items by route number)
  if (usesTime()) {
    const future = state.roadYears.filter(([, y]) => y > Y).map(([ref]) => ['in', ref, ['coalesce', ['get', 'ref'], '']]);
    if (future.length) f['road-label'] = ['!', ['any', ...future]];
  }
  if (state.theme === 'fn') {
    const sel = state.fnSel, built = ['<=', BYEAR, Y];
    f['fn-lot'] = sel === 'all' ? ['in', fnCodeExpr(Y), ['literal', Object.values(FN_CODE)]] : ['==', fnCodeExpr(Y), FN_CODE[sel]];
    f['fn-bld'] = sel === 'all' ? built : ['all', built, ['==', ['get', 'cat'], sel]];
    f['fn-ctx'] = ['all', built, ['!=', ['get', 'cat'], sel]];
  }
  if (state.theme === 'fg') {
    f['fg-bld'] = ['<=', BYEAR, Y];
    f['fg-recon'] = ['all', ['<=', ['get', 'built'], Y], ['>', ['coalesce', ['get', 'gone'], 9999], Y], ['>=', ['get', 'conf'], 0.45]];
  }
  return f;
}
// legend: switched-off rows become filters; the hovered row dims everything else
function legendFilters() {
  const f = {};
  (state.legend ? state.legend.rows : []).forEach(r => {
    if (!r.t || !state.hidden.has(r.l)) return;
    Object.entries(r.t).forEach(([id, e]) => (f[id] = f[id] || []).push(['!', e]));
  });
  return f;
}
// a lot's use in the photo year nearest before Y (two characters per photo year in the "h" history code)
const NEVER = ['==', ['get', '__never__'], 'x'];   // a filter that matches nothing (plain false would be dropped)
const hasPhoto = Y => state.timeline[0].year <= Y;
const photoIndex = Y => state.timeline.indexOf(photoFor(Y));
const fnCodeExpr = Y => ['slice', ['coalesce', ['get', 'h'], ''], photoIndex(Y) * 2, photoIndex(Y) * 2 + 1];
const fnLotColor = Y => ['match', fnCodeExpr(Y), ...Object.entries(FN_CODE).flatMap(([k, c]) => [c, mix(FN[k][0], '#ffffff', 0.3)]), '#dddddd'];
// after a rename: "new name (old name)"
const infraLabel = Y => ['concat', ['case', ['all', ['has', 'y1'], ['>=', Y, ['get', 'y1']]], ['concat', ['get', 'n1'], ' (', ['get', 'short'], ')'], ['get', 'short']], ' · ',
  ['to-string', ['case', ['all', ['has', 'y1'], ['>=', Y, ['get', 'y1']]], ['get', 'y1'], ['get', 'year']]]];
const scale = (v, k) => k === 1 ? v : typeof v === 'number' ? v * k : ['*', v, k];

function applyToMap(map, view) {
  if (!map || !map._ready) return;
  const Y = state.year, vis = visibleGroups(view), dyn = yearFilters(Y), hide = legendFilters();
  const legendLayers = new Set((state.legend ? state.legend.rows : []).flatMap(r => Object.keys(r.t || {})));
  // a selected building boom highlights its buildings like a hovered legend row
  const boomT = state.boom && state.theme === 'infra' && !state.hover ? { 'bld-period': ['all', inRange(BYEAR, state.boom.start, state.boom.end + 1), ...(state.boom.kind === 'big' ? [['>=', ['coalesce', ['get', 'm2'], 0], state.content.booms.method.big_m2]] : [])] } : null;
  const hover = state.hover || (boomT && { t: boomT });
  const hov = (hover && hover.t) || {}, photo = 'img-' + photoFor(Y).year, ov = ovOf(view), lov = ovOf('satellite', 'lots');
  for (const l of state.layerSpecs) {
    const m = l.metadata, id = l.id;
    let on = id.startsWith('img-') ? vis.has('photo') && id === photo && hasPhoto(Y) : vis.has(m.g) || (vis.has('ov:' + m.g) && (m.ov || m.g.startsWith('lbl-')));
    if ((!state.labels || (state.theme === 'fg' && view === 'map')) && (l.type === 'symbol' || id === 'reflabels')) on = false;
    map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    if (!on) continue;
    const parts = [m.f, dyn[id], ...(hide[id] || [])].filter(Boolean);
    if (!state.hover && boomT && m.gc && !boomT[id] && !id.startsWith('infra')) parts.push(NEVER);   // a selected boom: only its buildings, no reconstructions
    // hovering a period: infrastructure of other periods is not drawn at all (buildings of other periods turn grey)
    if (state.hover && id.startsWith('infra') && legendLayers.has(id)) parts.push(hov[id] || NEVER);
    if (l.type !== 'raster' && l.type !== 'background') map.setFilter(id, parts.length ? (parts.length === 1 ? parts[0] : ['all', ...parts]) : null);
    if (id === 'fn-lot') map.setPaintProperty(id, 'fill-color', fnLotColor(Y));
    if (id.startsWith('infra-label')) map.setLayoutProperty(id, 'text-field', infraLabel(Y));
    // grey-out hover: the hovered legend row keeps its color, everything else in the legend turns light grey
    const grey = m.gc && hover && (legendLayers.has(id) || boomT);
    if (m.gc) map.setPaintProperty(id, m.gc[0], !grey ? m.gc[1] : hov[id] ? ['case', hov[id], m.gc[1], m.gc[2]] : m.gc[2]);
    if (m.op) {
      let k = view === 'satellite' && m.lot ? lov : view !== 'map' && m.ov ? ov : 1;
      if (state.theme === 'infra' && m.g === 'roads') k *= 0.45;
      let v = scale(m.op[1], k);
      // opaque lot fills fade by color (stacked lots would add up if faded by opacity)
      const byColor = m.fc && view === 'lots';
      if (m.fc) map.setPaintProperty(id, 'fill-color', !byColor ? m.fc : hov[id] ? ['case', hov[id], m.fc, '#f1f0ed'] : hover && legendLayers.has(id) ? '#f1f0ed' : m.fc);
      if (!byColor && !m.gc && hov[id]) v = ['case', hov[id], v, scale(v, 0.1)];
      else if (!byColor && !m.gc && hover && legendLayers.has(id)) v = scale(v, 0.1);
      if (state.ethNone && id === 'eth-nb') v = 0;   // blank, but neighborhoods stay clickable for their pies
      map.setPaintProperty(id, m.op[0], v);
    }
  }
  map.setPaintProperty('basemap', 'raster-opacity', state.theme === 'zoning' ? 1 : 0.75);
  const [dim, tint] = FOCUS_OP[view];
  map.setPaintProperty('focus-mask', 'fill-opacity', dim);
  map.setPaintProperty('focus-fill', 'fill-opacity', tint);
}

function applyMaps() {
  const { a, b } = state.maps;
  if (state.compare === 'single') applyToMap(a, state.view);
  else { applyToMap(a, 'satellite'); applyToMap(b, paneB()); }
}
// ethnicity colors follow the census year of the slider (2000, 2010 or 2020)
function syncEthYear() {
  const c = state.theme === 'ethnicity' && state.ethMode !== 'blocks' ? censusOf(state.year) : 2020;
  state.ethNone = c === null;          // no census in this decade: the map stays blank
  if (c === null || state.ethYear === c) return;
  state.ethYear = c;
  state.data.ethnicity_neighborhoods.features.forEach(({ properties: p }) => {
    const raw = (state.content.ethHistory[p.id] || {})[c];
    if (!raw) return;
    const h = ethRec(raw), keys = ethKeys(c), main = keys.reduce((a, k) => (h[k] || 0) > (h[a] || 0) ? k : a, keys[0]);
    Object.keys(ETH).forEach(k => { p[k] = h[k] || 0; });
    p.pop = h.pop;
    Object.assign(p, h.pop >= 200 ? { main, share: +(h[main] / h.pop).toFixed(3), main_label: main === 'nonwhite' ? 'Non-white' : ETH[main][1].split(' ')[0] } : { main: 'other', share: 0, main_label: 'few residents' });
  });
  Object.values(state.maps).forEach(m => m.getSource('ethnicity_neighborhoods') && m.getSource('ethnicity_neighborhoods').setData(state.data.ethnicity_neighborhoods));
}
function applyAll() {
  syncEthYear();
  state.legend = legendModel(state.compare === 'single' ? state.view : paneB());
  applyMaps();
  updateTimebar();
  renderLegend();
}

/* ------------------------------------------------------------------ maps & toolbar */
function mapOptions(container, extra) {
  const b = bbox(state.data.boundary.features);
  return { container, style: baseStyle(), bounds: [[b[0], b[1]], [b[2], b[3]]], fitBoundsOptions: { padding: 40 }, maxZoom: 19.5, minZoom: 10,
    hash: false, preserveDrawingBuffer: true, ...extra };
}
function createMaps() {
  state.layerSpecs = baseStyle().layers;
  const a = state.maps.a = new maplibregl.Map(mapOptions('map-a', { attributionControl: { compact: true } }));
  a.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
  a.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'top-left');
  a.on('load', () => { a._ready = true; applyAll(); fitBoundary(0); bindInteractions(a); });
}
function ensureMapB() {
  if (state.maps.b) return state.maps.b;
  const a = state.maps.a;
  const b = state.maps.b = new maplibregl.Map(mapOptions('map-b', { bounds: undefined, center: a.getCenter(), zoom: a.getZoom(), bearing: a.getBearing(), attributionControl: false }));
  let lock = false;
  const sync = (s, d) => () => { if (lock) return; lock = true; d.jumpTo({ center: s.getCenter(), zoom: s.getZoom(), bearing: s.getBearing(), pitch: s.getPitch() }); lock = false; };
  a.on('move', sync(a, b)); b.on('move', sync(b, a));
  b.on('load', () => { b._ready = true; applyAll(); bindInteractions(b); });
  return b;
}
function resizeMaps() {
  setTimeout(() => { Object.values(state.maps).forEach(m => m.resize()); if (state.compare === 'swipe') setSwipe(state.swipe || 0.5); updateFrame(); }, 30);
}

function setCompare(mode) {
  state.compare = mode;
  const bEl = $('map-b');
  $('maps').classList.toggle('side', mode === 'side');
  ['pane-label-a', 'pane-label-b'].forEach(id => $(id).classList.toggle('hidden', mode === 'single'));
  bEl.classList.toggle('hidden', mode === 'single');
  $('swipe-handle').classList.toggle('hidden', mode !== 'swipe');
  bEl.style.clipPath = '';
  if (mode !== 'single') { ensureMapB(); if (mode === 'swipe') setSwipe(0.5); }
  resizeMaps();
  syncButtons();
  renderPanel();
  applyAll();
}
function setSwipe(frac) {
  state.swipe = Math.max(0, Math.min(1, frac));
  const x = state.swipe * $('maps').getBoundingClientRect().width;
  $('map-b').style.clipPath = `inset(0 0 0 ${x}px)`;
  $('swipe-handle').style.left = x + 'px';
}
function setView(v) {
  state.view = v;
  syncButtons();
  renderPanel();
  applyAll();
}
function syncButtons() {
  const shown = state.compare === 'single' ? state.view : paneB();
  document.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('active', x.dataset.view === shown));
  document.querySelectorAll('[data-compare]').forEach(x => x.classList.toggle('active', x.dataset.compare === state.compare));
  $('labels-toggle').classList.toggle('active', state.labels);
}
function bindToolbar() {
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
  document.querySelectorAll('[data-compare]').forEach(b => b.onclick = () => setCompare(b.dataset.compare));
  $('labels-toggle').onclick = () => { state.labels = !state.labels; syncButtons(); applyAll(); };
  const h = $('swipe-handle');
  let drag = false;
  h.onpointerdown = e => { drag = true; h.setPointerCapture(e.pointerId); };
  h.onpointermove = e => { if (drag) { const r = $('maps').getBoundingClientRect(); setSwipe((e.clientX - r.left) / r.width); } };
  h.onpointerup = () => { drag = false; };
  document.querySelector('#info .close').onclick = () => setFocus(null);
  // Esc removes the export frame (back to the whole view, the Export panel stays open), then clears the selection
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.target.closest('input, textarea')) return;
    if (!$('export').classList.contains('hidden') && state.frame.ratio !== 'full') { state.frame.ratio = 'full'; syncFrameUI(); }
    else if (state.focus) setFocus(null);
  });
  window.addEventListener('resize', resizeMaps);
  // the dock (time slider + legend) sets how much room the info card leaves at the bottom
  new ResizeObserver(() => document.body.style.setProperty('--dock-h', $('dock').offsetHeight + 'px')).observe($('dock'));
  // the toolbar wraps onto a second line when the map is narrow; the cards start below it
  new ResizeObserver(() => document.body.style.setProperty('--tool-h', $('view-toggles').offsetHeight + 'px')).observe($('view-toggles'));
  syncButtons();
}

/* ------------------------------------------------------------------ time slider */
function buildTimebar() {
  const s = $('time-slider'), span = state.yearMax - state.yearMin;
  Object.assign(s, { min: state.yearMin, max: state.yearMax, value: state.year });
  s.oninput = () => setYear(+s.value);
  const pos = y => `${(y - state.yearMin) / span * 100}%`;
  $('ruler-ticks').innerHTML = state.timeline.map(t => `<span class="tick" style="left:${pos(t.year)}" data-y="${t.year}" title="Aerial photo ${t.year}">${t.year}</span>`).join('') +
    state.content.booms.booms.map(b => `<i class="boom-band" style="left:${pos(b.start)};width:${(b.end + 1 - b.start) / span * 100}%" title="Building boom ${b.start}–${b.end}"></i>`).join('') +
    MILESTONES.map((m, i) => `<i class="ms" style="left:${pos(m[0])};background:${PERIODS[i + 1].color}" data-y="${m[0]}" title="${m[0]}: ${m[1]}"></i>`).join('');
  // when each piece of infrastructure was built, named under the ruler (two staggered rows so neighbours don't collide)
  $('ruler-ms').innerHTML = MILESTONES.map((m, i) => `<span class="ms-l r${i % 3}" style="left:${pos(m[0])}" data-y="${m[0]}" title="${m[1]} built ${m[0]}"><i style="background:${PERIODS[i + 1].color}"></i>${m[0]} ${m[1]}</span>`).join('');
  $('ruler-ms').onclick = e => { const y = e.target.closest('[data-y]'); if (y) setYear(+y.dataset.y); };
  $('ruler-ticks').onclick = e => { const y = e.target.dataset.y; if (y) setYear(+y); };
  $('timebar-toggle').onclick = () => { $('timebar').classList.toggle('collapsed'); try { localStorage.setItem('timebarCollapsed', $('timebar').classList.contains('collapsed') ? '1' : ''); } catch (_) {} };
  try { if (localStorage.getItem('timebarCollapsed')) $('timebar').classList.add('collapsed'); } catch (_) {}
}
function setYear(y) {
  state.year = Math.max(state.yearMin, Math.min(state.yearMax, y));
  $('time-slider').value = state.year;
  applyAll();
  if (['nb', 'infra', 'ethnicity', 'fn'].includes(state.theme)) renderPanel();
  if (state.focus && state.focus.kind === 'lot') markLotStep();
}
function updateTimebar() {
  $('timebar').classList.toggle('hidden', !usesTime());
  const p = photoFor(state.year), Y = state.year;
  const sat = state.view === 'satellite' || state.compare !== 'single';
  $('time-label').textContent = Y;
  const c = censusOf(Y);
  const none = `no data for ${Y}`;
  $('time-source').textContent = sat ? (hasPhoto(Y) ? `photo ${p.year} · ${p.source}` : `no aerial photo before ${state.timeline[0].year}`) :
    state.theme === 'infra' ? PERIODS[periodOf(Y)].label : state.theme === 'ethnicity' ? (c === null ? `${none}: no census in the ${Math.floor(Y / 10) * 10}s (data: ${CENSUS.join(', ')})` : `Census ${c}${c === 1940 ? ' · counted only White / non-White' : ''}`) :
    state.theme === 'fn' ? (hasPhoto(Y) ? `lot uses read from the ${p.year} photo · buildings standing in ${Y}` : `no aerial photo before ${state.timeline[0].year}: lot uses unknown · buildings standing in ${Y}`) : state.theme === 'fg' ? `buildings standing in ${Y}` : '';
  document.querySelectorAll('#ruler-ticks .tick').forEach(sp => sp.classList.toggle('on', sat && +sp.dataset.y === p.year));
  $('pane-label-a').textContent = `Aerial photo · ${p.year}`;
  $('pane-label-b').textContent = VIEW_NAME[paneB()] + (paneB() === 'map' ? ` · ${themeObj().title}` : '');
}

/* ------------------------------------------------------------------ focus: the selected place, kept across views */
function focusData() {
  const f = state.focus;
  if (!f) return empty();
  const feats = f.features.map(x => ({ type: 'Feature', properties: { part: 'shape' }, geometry: x.geometry }));
  const rings = f.features.flatMap(x => x.geometry.type === 'Polygon' ? [x.geometry.coordinates[0]] : x.geometry.type === 'MultiPolygon' ? x.geometry.coordinates.map(p => p[0]) : []);
  if (rings.length) feats.push({ type: 'Feature', properties: { part: 'mask' }, geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...rings] } });
  return { type: 'FeatureCollection', features: feats };
}
function setFocus(kind, id, features, maxZoom = 18, name = '') {
  state.focus = kind ? { kind, id, features, name } : null;
  const data = focusData();
  Object.values(state.maps).forEach(m => m.getSource('focus') && m.getSource('focus').setData(data));
  if (!kind && state.boom) { state.boom = null; applyAll(); }
  if (!kind) state.change = null;
  if (!kind) { $('info').classList.add('hidden'); document.querySelectorAll('[data-nb].active').forEach(b => b.classList.remove('active')); }
  else zoomTo(features, maxZoom);
  renderPanel();
}
function zoomTo(features, maxZoom = 18) {
  const b = bbox(features), map = state.maps.a;
  const dock = $('dock').offsetHeight, side = state.compare === 'side';
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { maxZoom, duration: 700,
    padding: { top: 70, left: 40, bottom: dock + 30, right: side ? 40 : Math.min(PANELS.info.w + 70, map.getContainer().clientWidth * 0.5) } });
}
// the whole study area, centred in the free part of the map (or in the export frame when one is open)
function fitBoundary(duration = 700) {
  const map = state.maps.a, b = bbox(state.data.boundary.features), c = map.getContainer();
  // the time slider covers the bottom; an open legend covers the right side, not the whole width
  const tb = $('timebar').offsetHeight, lg = $('legend'), tall = lg.offsetHeight > Math.max(tb, 80);
  let padding = { top: $('view-toggles').offsetHeight + 30, left: 40, right: tall ? lg.offsetWidth + 40 : 40, bottom: (tall ? tb : $('dock').offsetHeight) + 40 };
  if (!$('export').classList.contains('hidden') && state.frame.ratio !== 'full') {
    const f = frameRect(), m = Math.min(f.w, f.h) * 0.04;
    padding = { top: f.y + m, left: f.x + m, bottom: c.clientHeight - f.y - f.h + m, right: c.clientWidth - f.x - f.w + m };
  }
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding, bearing: 0, pitch: 0, duration });
}

/* ------------------------------------------------------------------ clicks */
const HIT = ['stations', 'nb-fill', 'eth-nb', 'infra-line', 'infra-point', 'infra-area', 'recon-period', 'buildings', 'bld-period', 'buildings-plain',
  'lots-bld', 'block-hit', 'lots-hit', 'zoning-fill', 'eth-blocks', 'holc-fill', 'fn-bld', 'fg-bld'];
function bindInteractions(map) {
  const hits = e => map.queryRenderedFeatures(e.point, { layers: HIT.filter(l => map.getLayoutProperty(l, 'visibility') === 'visible') });
  let hoverId = null;
  map.on('mousemove', e => {
    const fs = hits(e), nb = fs.find(f => f.layer.id === 'nb-fill');
    map.getCanvas().style.cursor = fs.length ? 'pointer' : '';
    if (hoverId && (!nb || nb.id !== hoverId)) { map.setFeatureState({ source: 'neighborhoods', id: hoverId }, { hover: false }); hoverId = null; }
    if (nb && nb.id !== hoverId) map.setFeatureState({ source: 'neighborhoods', id: hoverId = nb.id }, { hover: true });
  });
  map.on('click', e => {
    const fs = hits(e);
    const by = ids => fs.find(x => ids.includes(x.layer.id));
    const st = by(['stations']), nb = by(['nb-fill', 'eth-nb']), rc = by(['recon-period']);
    const bld = by(['buildings', 'bld-period', 'buildings-plain', 'lots-bld', 'fn-bld', 'fg-bld']), blk = by(['block-hit']);
    const inf = by(['infra-line', 'infra-point']) || (!bld && !rc && by(['infra-area']));
    const lot = by(['lots-hit']), other = by(['zoning-fill', 'eth-blocks', 'holc-fill']);
    if (st) { popup(map, e.lngLat, `<b>${st.properties.name}</b><br>Metro A Line station`); return map.easeTo({ center: e.lngLat, zoom: Math.max(map.getZoom(), 16) }); }
    if (nb) return selectNeighborhood(nb.properties.id);
    if (inf) return showInfra(inf.properties.id);
    if (rc) { setFocus('feature', null, [rc], 19); return popup(map, e.lngLat, `<b>Reconstructed building</b> <span class="confidence">confidence ${rc.properties.conf}</span><br>Seen ${rc.properties.built}–${rc.properties.gone - 1}<br><span class="muted">${rc.properties.note || ''}</span>`); }
    if (other) { setFocus('feature', null, [other], 17); return popup(map, e.lngLat, featureHTML(other)); }
    if (blk) return showBlock(blk.properties.bid, bld);
    if (lot) return showLot(lot.properties.lid, bld);
  });
}
const popup = (map, ll, html) => new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(ll).setHTML(html).addTo(map);

boot().catch(e => { console.error(e); $('theme-panel').innerHTML = `<p style="color:#c00">Failed to load: ${e.message}</p>`; });
