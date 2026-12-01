/* LA Urban Study — generic study-area viewer.
 * Everything area-specific lives in areas/<id>/ (area.json + web/*.geojson + content/*.json + tiles/).
 */
'use strict';

const qs = new URLSearchParams(location.search);
const state = {
  areaId: qs.get('area') || null,
  cfg: null,
  base: '',
  theme: qs.get('theme') || 'status',
  view: 'map',          // map | satellite | figure
  compare: 'single',    // single | side | swipe
  tIndex: 0,
  content: { neighborhoods: {}, infrastructure: [] },
  data: {},
  maps: {},
  selectedNb: null,
};

/* ------------------------------------------------------------------ palettes */
const FN = {
  res_single: ['#f2c14e', 'Single-family house'],
  res_multi: ['#ee8a45', 'Multi-family housing'],
  res_mobile: ['#d9b38c', 'Mobile home'],
  commercial: ['#e4572e', 'Commercial / retail'],
  office: ['#b8336a', 'Office'],
  industrial: ['#5e548e', 'Industrial / manufacturing'],
  warehouse: ['#9f86c0', 'Warehouse / logistics'],
  education: ['#2a9d8f', 'School / education'],
  religious: ['#7fb069', 'Religious'],
  institutional: ['#3d84a8', 'Institutional (hospital, care)'],
  government: ['#1d4e89', 'Government / public'],
  recreation: ['#57a773', 'Recreation / club'],
  utility: ['#555b6e', 'Utility / oil & gas'],
  parking: ['#bdbdbd', 'Parking structure'],
  agriculture: ['#a7c957', 'Agriculture / nursery'],
  other: ['#cfcfcf', 'Other'],
  unknown: ['#d9d9d9', 'Unknown'],
};
const ETH = {
  hisp: ['#d95f02', 'Hispanic / Latino'],
  white: ['#1b9e77', 'White (non-Hispanic)'],
  black: ['#7570b3', 'Black (non-Hispanic)'],
  asian: ['#e7298a', 'Asian (non-Hispanic)'],
  nhpi: ['#66a61e', 'Pacific Islander'],
  other: ['#a6761d', 'Other / two or more'],
};
const ZONE = {
  res_single: ['#ffe08a', 'Single-family residential'],
  res_multi: ['#f4a259', 'Multi-family residential'],
  res_mobile: ['#e9c46a', 'Mobile home parks'],
  res: ['#fcd581', 'Residential (general)'],
  mixed: ['#f28482', 'Mixed use'],
  commercial: ['#e63946', 'Commercial & services'],
  office: ['#c9184a', 'General office'],
  public: ['#4d96ff', 'Public facilities'],
  education: ['#2a9d8f', 'Education'],
  industrial_light: ['#b5a3d6', 'Light industrial / warehousing'],
  industrial: ['#8e7dbe', 'Industrial (general)'],
  industrial_heavy: ['#5a4a78', 'Heavy industrial'],
  transport: ['#8d99ae', 'Transportation & utilities'],
  open: ['#74c69d', 'Open space & recreation'],
  water: ['#4ea8de', 'Water'],
  vacant: ['#e5e5e5', 'Vacant'],
  unknown: ['#f1f1f1', 'Not zoned / unknown'],
};
const HOLC = { A: ['#76a865', 'A — "Best"'], B: ['#7cb5bd', 'B — "Still desirable"'], C: ['#ffff00', 'C — "Definitely declining"'], D: ['#d9838d', 'D — "Hazardous" (redlined)'] };
// infrastructure age ramp: older = darker
const AGE_STOPS = [1860, '#140a24', 1900, '#33164f', 1930, '#5e2470', 1950, '#93306e', 1965, '#c7475f', 1985, '#ea7b4b', 2000, '#f6b74e', 2010, '#ffe39a'];

const matchExpr = (prop, table, fallback = '#ccc') => ['match', ['get', prop], ...Object.entries(table).flatMap(([k, v]) => [k, v[0]]), fallback];

/* ------------------------------------------------------------------ boot */
async function boot() {
  const index = await getJSON('areas/index.json');
  state.areaId = state.areaId || index[0].id;
  const sel = document.getElementById('area-select');
  index.forEach(a => sel.add(new Option(a.title, a.id, false, a.id === state.areaId)));
  sel.onchange = () => { location.search = `?area=${sel.value}`; };

  state.base = `areas/${state.areaId}/`;
  state.cfg = await getJSON(state.base + 'area.json');
  const cfg = state.cfg;
  document.title = `${cfg.title} — LA Urban Study`;
  document.getElementById('area-title').textContent = cfg.title;
  document.getElementById('area-subtitle').textContent = cfg.subtitle || '';

  const files = ['boundary', 'mask', 'buildings', 'parcels', 'zoning', 'roads', 'rail', 'water_lines', 'water_areas', 'green',
    'power', 'jurisdictions', 'calenviroscreen', 'infrastructure', 'ethnicity_neighborhoods', 'ethnicity_blocks', 'holc',
    'buildings_recon', 'stations'];
  await Promise.all(files.map(async f => {
    state.data[f] = await getJSON(`${state.base}web/${f}.geojson`).catch(() => ({ type: 'FeatureCollection', features: [] }));
  }));
  state.data.neighborhoods = await getJSON(state.base + 'neighborhoods.geojson');
  state.content.neighborhoods = await getJSON(state.base + 'content/neighborhoods.json').catch(() => ({}));
  state.content.infrastructure = await getJSON(state.base + 'content/infrastructure.json').catch(() => ([]));
  state.content.sources = await getJSON(state.base + 'content/sources.json').catch(() => ([]));

  // timeline: default to the most recent year
  state.timeline = cfg.timeline;
  state.tIndex = state.timeline.length - 1;

  buildThemeTabs();
  buildTimebar();
  buildSources();
  createMaps();
  bindToolbar();
}

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.json();
}

/* ------------------------------------------------------------------ map style */
function bbox(fc) {
  let b = [180, 90, -180, -90];
  const walk = c => { if (typeof c[0] === 'number') { b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; } else c.forEach(walk); };
  fc.features.forEach(f => walk(f.geometry.coordinates));
  return b;
}

function tileUrlFor(entry) {
  if (entry.type === 'frames') return location.href.replace(/[^/]*$/, '') + `${state.base}tiles/${entry.year}/{z}/{x}/{y}.webp`;
  return entry.url;
}

function rasterSources() {
  const s = {};
  state.timeline.forEach(t => {
    s[`img-${t.year}`] = { type: 'raster', tiles: [tileUrlFor(t)], tileSize: 256, maxzoom: t.type === 'frames' ? 18 : (t.maxzoom || 19),
      ...(t.type === 'frames' ? { bounds: bbox(state.data.mask) } : {}), attribution: t.source };
  });
  return s;
}

function baseStyle() {
  const d = state.data;
  const sources = {
    carto: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16,
      tileSize: 256, attribution: 'Basemap © Esri, HERE, Garmin, © OpenStreetMap contributors' },
    ...rasterSources(),
  };
  ['boundary', 'mask', 'buildings', 'parcels', 'zoning', 'roads', 'rail', 'water_lines', 'water_areas', 'green', 'power',
    'jurisdictions', 'calenviroscreen', 'infrastructure', 'ethnicity_neighborhoods', 'ethnicity_blocks', 'holc', 'buildings_recon', 'stations', 'neighborhoods']
    .forEach(k => { sources[k] = { type: 'geojson', data: d[k], ...(k === 'buildings' || k === 'parcels' || k === 'neighborhoods' ? { promoteId: k === 'neighborhoods' ? 'id' : undefined } : {}) }; });
  sources.neighborhoods.promoteId = 'id';

  const L = [];
  const add = (layer, theme) => { layer.metadata = { theme }; L.push(layer); };
  // --- backgrounds
  add({ id: 'bg', type: 'background', paint: { 'background-color': '#f6f4ef' } }, '*');
  add({ id: 'carto', type: 'raster', source: 'carto', paint: { 'raster-opacity': 0.7 } }, 'map');
  state.timeline.forEach(t => add({ id: `img-${t.year}`, type: 'raster', source: `img-${t.year}`, layout: { visibility: 'none' },
    paint: { 'raster-fade-duration': 0 } }, 'satellite'));
  add({ id: 'fg-bg', type: 'background', layout: { visibility: 'none' }, paint: { 'background-color': '#ffffff' } }, 'figure');

  // --- thematic polygons (bottom)
  add({ id: 'zoning-fill', type: 'fill', source: 'zoning', paint: { 'fill-color': matchExpr('cls', ZONE), 'fill-opacity': 0.85 } }, 'zoning');
  add({ id: 'zoning-line', type: 'line', source: 'zoning', minzoom: 15, paint: { 'line-color': '#fff', 'line-width': 0.4 } }, 'zoning');
  add({ id: 'eth-blocks', type: 'fill', source: 'ethnicity_blocks', paint: {
    'fill-color': matchExpr('main', ETH), 'fill-opacity': ['interpolate', ['linear'], ['get', 'share'], 0.3, 0.25, 0.9, 0.85] } }, 'ethnicity-blocks');
  add({ id: 'eth-nb', type: 'fill', source: 'ethnicity_neighborhoods', paint: {
    'fill-color': matchExpr('main', ETH), 'fill-opacity': ['interpolate', ['linear'], ['get', 'share'], 0.3, 0.3, 0.9, 0.8] } }, 'ethnicity');
  add({ id: 'ces-fill', type: 'fill', source: 'calenviroscreen', paint: {
    'fill-color': ['interpolate', ['linear'], ['get', 'CIscoreP'], 0, '#fff5eb', 50, '#fdae6b', 75, '#e6550d', 90, '#a63603', 100, '#5a1a01'],
    'fill-opacity': 0.75 } }, 'env');
  add({ id: 'ces-line', type: 'line', source: 'calenviroscreen', paint: { 'line-color': '#fff', 'line-width': 1 } }, 'env');
  add({ id: 'holc-fill', type: 'fill', source: 'holc', paint: { 'fill-color': matchExpr('grade', HOLC), 'fill-opacity': 0.6 } }, 'holc');
  add({ id: 'holc-line', type: 'line', source: 'holc', paint: { 'line-color': '#333', 'line-width': 0.8 } }, 'holc');

  add({ id: 'green', type: 'fill', source: 'green', paint: { 'fill-color': ['match', ['get', 'kind'], 'golf', '#b7dfa5', 'nature', '#8fcf8f', 'cemetery', '#c9dcc0', '#a8d8a0'], 'fill-opacity': 0.85 } }, 'status');
  add({ id: 'water-a', type: 'fill', source: 'water_areas', paint: { 'fill-color': '#8ecae6' } }, 'status');
  add({ id: 'water-l', type: 'line', source: 'water_lines', paint: { 'line-color': '#4ea8de', 'line-width': ['match', ['get', 'kind'], 'river', 3, 1.2] } }, 'status');

  // --- parcels / lots
  add({ id: 'parcels', type: 'line', source: 'parcels', minzoom: 14, paint: { 'line-color': '#b9b3a6', 'line-width': 0.4 } }, 'status-lots');

  // --- roads & rail
  const roadW = ['match', ['get', 'cls'], 'freeway', 5, 'ramp', 2, 'arterial', 2.6, 'collector', 1.6, 'local', 1, 'service', 0.5, 'path', 0.6, 0.8];
  add({ id: 'roads-casing', type: 'line', source: 'roads', filter: ['in', ['get', 'cls'], ['literal', ['freeway', 'arterial', 'collector']]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#9a9488', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['*', roadW, 0.45], 17, ['*', roadW, 2.6]], 'line-gap-width': 0 } }, 'status-roads');
  add({ id: 'roads', type: 'line', source: 'roads', filter: ['!=', ['get', 'cls'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['match', ['get', 'cls'], 'freeway', '#f4a259', 'ramp', '#f7c59f', 'arterial', '#fff1c1', '#ffffff'],
      'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['*', roadW, 0.3], 17, ['*', roadW, 2]] } }, 'status-roads');
  add({ id: 'rail-freight', type: 'line', source: 'rail', filter: ['in', ['get', 'kind'], ['literal', ['freight', 'yard']]],
    paint: { 'line-color': '#4a4a4a', 'line-width': ['match', ['get', 'kind'], 'freight', 1.8, 0.8], 'line-dasharray': [3, 1.5] } }, 'status-rail');
  add({ id: 'rail-former', type: 'line', source: 'rail', filter: ['==', ['get', 'kind'], 'former'],
    paint: { 'line-color': '#8a8a8a', 'line-width': 1, 'line-dasharray': [1, 2] } }, 'status-rail');
  add({ id: 'rail-metro', type: 'line', source: 'rail', filter: ['==', ['get', 'kind'], 'metro'],
    paint: { 'line-color': '#0072bc', 'line-width': 3 } }, 'status-metro');
  add({ id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#0072bc', 'circle-stroke-width': 2.5 } }, 'status-metro');
  add({ id: 'power-line', type: 'line', source: 'power', filter: ['==', ['get', 'kind'], 'line'],
    paint: { 'line-color': '#c1121f', 'line-width': 1, 'line-dasharray': [4, 2], 'line-opacity': 0.8 } }, 'status-power');
  add({ id: 'power-site', type: 'fill', source: 'power', filter: ['in', ['get', 'kind'], ['literal', ['substation', 'plant']]],
    paint: { 'fill-color': '#c1121f', 'fill-opacity': 0.35, 'fill-outline-color': '#c1121f' } }, 'status-power');

  // --- buildings (current)
  add({ id: 'buildings', type: 'fill', source: 'buildings', paint: { 'fill-color': matchExpr('cat', FN), 'fill-outline-color': 'rgba(0,0,0,.25)' } }, 'status-buildings');
  add({ id: 'buildings-plain', type: 'fill', source: 'buildings', paint: { 'fill-color': '#9d968a', 'fill-opacity': 0.55 } }, 'plain-buildings');

  // --- infrastructure by age
  const ageColor = ['interpolate', ['linear'], ['get', 'year'], ...AGE_STOPS];
  add({ id: 'infra-area', type: 'fill', source: 'infrastructure', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': ageColor, 'fill-opacity': 0.55, 'fill-outline-color': ageColor } }, 'infra');
  add({ id: 'infra-line-casing', type: 'line', source: 'infrastructure', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['+', ['coalesce', ['get', 'w'], 3], 2], 17, ['+', ['*', ['coalesce', ['get', 'w'], 3], 3], 3]] } }, 'infra');
  add({ id: 'infra-line', type: 'line', source: 'infrastructure', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ageColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['coalesce', ['get', 'w'], 3], 17, ['*', ['coalesce', ['get', 'w'], 3], 3]] } }, 'infra');
  add({ id: 'infra-point', type: 'circle', source: 'infrastructure', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 9, 'circle-color': ageColor, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }, 'infra');

  // --- figure-ground
  add({ id: 'fg-lots', type: 'line', source: 'parcels', layout: { visibility: 'none' }, paint: { 'line-color': '#9a9a9a', 'line-width': 0.45 } }, 'figure');
  add({ id: 'fg-infra-a', type: 'fill', source: 'infrastructure', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: 'none' },
    paint: { 'fill-color': ['match', ['get', 'kind'], 'water', '#c9d7e3', '#d4d4d4'], 'fill-outline-color': '#b5b5b5' } }, 'figure');
  add({ id: 'fg-infra-l', type: 'line', source: 'infrastructure', filter: ['==', ['geometry-type'], 'LineString'], layout: { visibility: 'none', 'line-cap': 'butt' },
    paint: { 'line-color': ['match', ['get', 'kind'], 'water', '#c9d7e3', 'rail', '#bdbdbd', '#cfcfcf'],
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, ['*', ['coalesce', ['get', 'w'], 3], 0.8], 18, ['*', ['coalesce', ['get', 'w'], 3], 14]] } }, 'figure');
  add({ id: 'fg-recon', type: 'fill', source: 'buildings_recon', layout: { visibility: 'none' }, paint: { 'fill-color': '#000' } }, 'figure');
  add({ id: 'fg-buildings', type: 'fill', source: 'buildings', layout: { visibility: 'none' }, paint: { 'fill-color': '#000' } }, 'figure');

  // --- neighbourhoods (interactive) & outlines
  add({ id: 'nb-fill', type: 'fill', source: 'neighborhoods', paint: { 'fill-color': '#b5446e',
    'fill-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.28, ['boolean', ['feature-state', 'hover'], false], 0.16, 0.04] } }, 'nb');
  add({ id: 'nb-line', type: 'line', source: 'neighborhoods', paint: { 'line-color': '#5b1f38', 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, 1.2], 'line-dasharray': [3, 1.5] } }, 'nb-outline');
  add({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#f6f4ef', 'fill-opacity': 0.6 } }, 'mask');
  add({ id: 'boundary', type: 'line', source: 'boundary', paint: { 'line-color': '#d00000', 'line-width': 2.5 } }, 'outline');
  add({ id: 'nb-label', type: 'symbol', source: 'neighborhoods', layout: { 'text-field': ['get', 'name'], 'text-font': ['Open Sans Semibold'],
    'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 14], 'text-max-width': 8, 'symbol-placement': 'point' },
    paint: { 'text-color': '#2b1020', 'text-halo-color': 'rgba(255,255,255,.9)', 'text-halo-width': 1.6 } }, 'nb-outline');
  add({ id: 'eth-label', type: 'symbol', source: 'ethnicity_neighborhoods', layout: { 'text-field': ['case', ['>', ['get', 'share'], 0], ['concat', ['get', 'name'], '\n', ['get', 'main_label'], ' ', ['to-string', ['round', ['*', ['get', 'share'], 100]]], '%'], ['concat', ['get', 'name'], '\n(few residents)']],
    'text-font': ['Open Sans Semibold'], 'text-size': 11.5, 'text-max-width': 10 },
    paint: { 'text-color': '#111', 'text-halo-color': 'rgba(255,255,255,.92)', 'text-halo-width': 1.6 } }, 'ethnicity');
  const infraText = ['concat', ['get', 'short'], ' · ', ['to-string', ['get', 'year']]];
  add({ id: 'infra-label', type: 'symbol', source: 'infrastructure', minzoom: 13, filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'text-field': infraText, 'text-font': ['Open Sans Semibold'], 'text-size': 11, 'symbol-placement': 'line', 'text-max-angle': 30 },
    paint: { 'text-color': '#111', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } }, 'infra');
  add({ id: 'infra-label-pt', type: 'symbol', source: 'infrastructure', filter: ['!=', ['geometry-type'], 'LineString'],
    layout: { 'text-field': infraText, 'text-font': ['Open Sans Semibold'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-max-width': 10 },
    paint: { 'text-color': '#111', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } }, 'infra');

  return { version: 8, glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf', sources, layers: L };
}

/* ------------------------------------------------------------------ themes */
const THEMES = [
  { id: 'status', title: 'Current status', sub: 'Buildings, transport, green, water' },
  { id: 'ethnicity', title: 'Ethnicity', sub: '2020 Census by neighborhood' },
  { id: 'zoning', title: 'Zoning', sub: '2024 regional zoning' },
  { id: 'nb', title: 'Neighborhoods', sub: 'Click for history' },
  { id: 'infra', title: 'Infrastructure', sub: 'Colored by year built' },
  { id: 'env', title: 'Environment & 1939 HOLC', sub: 'Pollution burden, redlining' },
];
// which layer groups are visible per theme in the "map" view
const THEME_LAYERS = {
  status: ['status', 'status-roads', 'status-rail', 'status-metro', 'status-power', 'status-buildings', 'status-lots', 'nb-outline', 'mask', 'outline', 'map'],
  ethnicity: ['ethnicity', 'nb-outline-only', 'mask', 'outline', 'map', 'plain-buildings-faint'],
  zoning: ['zoning', 'mask', 'outline', 'map', 'status-roads-major'],
  nb: ['nb', 'nb-outline', 'plain-buildings', 'status', 'status-roads', 'mask', 'outline', 'map'],
  infra: ['infra', 'plain-buildings', 'status', 'mask', 'outline', 'map'],
  env: ['env', 'mask', 'outline', 'map'],
};
const statusToggles = [
  { group: 'status-buildings', label: 'Buildings by function', on: true },
  { group: 'status-lots', label: 'Lots (parcels)', on: true },
  { group: 'status-roads', label: 'Roads & highways', on: true },
  { group: 'status-rail', label: 'Freight rail & yards', on: true },
  { group: 'status-metro', label: 'Metro A Line (light rail)', on: true },
  { group: 'status', label: 'Greenery, river & channels', on: true },
  { group: 'status-power', label: 'Power lines & substations', on: true },
  { group: 'nb-outline', label: 'Neighborhood outlines', on: true },
];
state.toggles = Object.fromEntries(statusToggles.map(t => [t.group, t.on]));
state.envMode = 'ces';
state.ethMode = 'nb';

function buildThemeTabs() {
  const nav = document.getElementById('themes');
  nav.innerHTML = '';
  THEMES.forEach(t => {
    const b = document.createElement('button');
    b.innerHTML = `${t.title}<small>${t.sub}</small>`;
    b.className = t.id === state.theme ? 'active' : '';
    b.onclick = () => { state.theme = t.id; if (state.view !== 'map') setView('map'); buildThemeTabs(); applyAll(); };
    nav.appendChild(b);
  });
  renderPanel();
}

function visibleGroups() {
  if (state.view === 'satellite') return new Set(['satellite', 'outline-opt', 'nb-outline-opt']);
  if (state.view === 'figure') return new Set(['figure']);
  const g = new Set(THEME_LAYERS[state.theme]);
  if (state.theme === 'status') statusToggles.forEach(t => { if (!state.toggles[t.group]) g.delete(t.group); });
  if (state.theme === 'ethnicity' && state.ethMode === 'blocks') { g.delete('ethnicity'); g.add('ethnicity-blocks'); g.add('nb-outline'); }
  if (state.theme === 'env' && state.envMode === 'holc') { g.delete('env'); g.add('holc'); }
  if (state.theme === 'ethnicity' && state.ethMode === 'nb') g.add('nb-outline');
  return g;
}

/* apply visibility + filters to one map for a given view kind */
function applyToMap(map, view) {
  if (!map || !map.isStyleLoaded()) return;
  const saved = state.view;
  state.view = view;
  const g = visibleGroups();
  state.view = saved;
  const Y = state.timeline[state.tIndex].year;
  const fgOpts = { lots: chk('fg-lots'), infra: chk('fg-infra'), recon: chk('fg-recon'), outline: chk('fg-outline') };
  map.getStyle().layers.forEach(l => {
    const theme = l.metadata && l.metadata.theme;
    let vis;
    if (theme === '*') vis = true;
    else if (l.id.startsWith('img-')) vis = view === 'satellite' && l.id === `img-${Y}`;
    else if (theme === 'figure') {
      vis = view === 'figure' && (l.id === 'fg-bg' || l.id === 'fg-buildings' ||
        (l.id === 'fg-lots' && fgOpts.lots) || (l.id.startsWith('fg-infra') && fgOpts.infra) || (l.id === 'fg-recon' && fgOpts.recon));
    } else if (l.id === 'boundary') vis = view === 'map' || (view === 'figure' ? fgOpts.outline : true);
    else if (l.id === 'mask') vis = view === 'map';
    else if (l.id === 'buildings-plain') vis = view === 'map' && (g.has('plain-buildings') || g.has('plain-buildings-faint'));
    else if (l.id.startsWith('roads') && g.has('status-roads-major')) vis = true;
    else vis = g.has(theme);
    map.setLayoutProperty(l.id, 'visibility', vis ? 'visible' : 'none');
  });
  if (view === 'map' && map.getLayer('buildings-plain')) map.setPaintProperty('buildings-plain', 'fill-opacity', state.theme === 'ethnicity' ? 0.25 : 0.55);
  if (map.getLayer('roads') ) {
    const majorOnly = view === 'map' && state.theme === 'zoning';
    map.setFilter('roads', majorOnly ? ['in', ['get', 'cls'], ['literal', ['freeway', 'arterial']]] : ['!=', ['get', 'cls'], 'path']);
  }
  // time filters (figure-ground) -------------------------------------------
  const builtBy = ['<=', ['coalesce', ['get', 'yb'], ['get', 'yb_est'], 2000], Y];
  map.setFilter('fg-buildings', builtBy);
  map.setFilter('fg-lots', ['<=', ['coalesce', ['get', 'lot_year'], ['get', 'yb'], 9999], Y]);
  const minConf = +document.getElementById('fg-conf').value;
  map.setFilter('fg-recon', ['all', ['<=', ['get', 'built'], Y], ['>', ['coalesce', ['get', 'gone'], 9999], Y], ['>=', ['get', 'conf'], minConf]]);
  const infraT = ['all', ['<=', ['get', 'year'], Y], ['>', ['coalesce', ['get', 'end'], 9999], Y], ['!=', ['get', 'fg'], 0]];
  map.setFilter('fg-infra-a', ['all', ['==', ['geometry-type'], 'Polygon'], infraT]);
  map.setFilter('fg-infra-l', ['all', ['==', ['geometry-type'], 'LineString'], infraT]);
  // infrastructure theme shows only current features (end null)
  const infraNow = ['!', ['has', 'end']];
  map.setFilter('infra-area', ['all', ['==', ['geometry-type'], 'Polygon'], infraNow]);
  map.setFilter('infra-line', ['all', ['==', ['geometry-type'], 'LineString'], infraNow]);
  map.setFilter('infra-line-casing', ['all', ['==', ['geometry-type'], 'LineString'], infraNow]);
  map.setFilter('infra-point', ['all', ['==', ['geometry-type'], 'Point'], infraNow]);
  map.setFilter('infra-label', ['all', ['==', ['geometry-type'], 'LineString'], infraNow]);
  map.setFilter('infra-label-pt', ['all', ['!=', ['geometry-type'], 'LineString'], infraNow]);
}
const chk = id => document.getElementById(id).checked;

function applyAll() {
  const { a, b } = state.maps;
  if (state.compare === 'single') applyToMap(a, state.view);
  else { applyToMap(a, 'satellite'); applyToMap(b, 'figure'); }
  updateTimebar();
  renderLegend();
}

/* ------------------------------------------------------------------ maps */
function createMaps() {
  const b = bbox(state.data.boundary);
  const opts = el => ({ container: el, style: baseStyle(), bounds: [[b[0], b[1]], [b[2], b[3]]], fitBoundsOptions: { padding: 40 },
    maxZoom: 19.5, minZoom: 10, attributionControl: { compact: true }, hash: false });
  const a = new maplibregl.Map(opts('map-a'));
  a.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
  a.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  state.maps.a = a;
  a.on('load', () => { applyAll(); bindInteractions(a); });
}

function ensureMapB() {
  if (state.maps.b) return state.maps.b;
  const el = document.getElementById('map-b');
  el.classList.remove('hidden');
  const a = state.maps.a;
  const b = new maplibregl.Map({ container: el, style: baseStyle(), center: a.getCenter(), zoom: a.getZoom(), bearing: a.getBearing(),
    maxZoom: 19.5, minZoom: 10, attributionControl: false });
  state.maps.b = b;
  // two-way sync
  let lock = false;
  const sync = (src, dst) => () => { if (lock) return; lock = true; dst.jumpTo({ center: src.getCenter(), zoom: src.getZoom(), bearing: src.getBearing(), pitch: src.getPitch() }); lock = false; };
  a.on('move', sync(a, b));
  b.on('move', sync(b, a));
  b.on('load', () => { applyAll(); bindInteractions(b); });
  return b;
}

function setCompare(mode) {
  state.compare = mode;
  document.querySelectorAll('[data-compare]').forEach(x => x.classList.toggle('active', x.dataset.compare === mode));
  const maps = document.getElementById('maps');
  const bEl = document.getElementById('map-b');
  const handle = document.getElementById('swipe-handle');
  maps.classList.toggle('side', mode === 'side');
  ['pane-label-a', 'pane-label-b'].forEach(id => document.getElementById(id).classList.toggle('hidden', mode === 'single'));
  if (mode === 'single') {
    bEl.classList.add('hidden');
    handle.classList.add('hidden');
    bEl.style.clipPath = '';
  } else {
    if (state.view === 'map') setView('satellite', true);
    const b = ensureMapB();
    bEl.classList.remove('hidden');
    handle.classList.toggle('hidden', mode !== 'swipe');
    if (mode === 'swipe') setSwipe(0.5); else bEl.style.clipPath = '';
    setTimeout(() => { state.maps.a.resize(); b.resize(); b.jumpTo({ center: state.maps.a.getCenter(), zoom: state.maps.a.getZoom() }); }, 30);
  }
  setTimeout(() => state.maps.a.resize(), 30);
  document.querySelectorAll('[data-view]').forEach(x => {
    x.disabled = mode !== 'single' && x.dataset.view === 'map';
    x.classList.toggle('active', mode === 'single' ? x.dataset.view === state.view : x.dataset.view !== 'map');
  });
  applyAll();
}

function setSwipe(frac) {
  const stage = document.getElementById('maps').getBoundingClientRect();
  const x = Math.max(0, Math.min(1, frac)) * stage.width;
  document.getElementById('map-b').style.clipPath = `inset(0 0 0 ${x}px)`;
  document.getElementById('swipe-handle').style.left = x + 'px';
}

function setView(v, silent) {
  state.view = v;
  document.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('active', x.dataset.view === v));
  if (!silent) applyAll();
}

function bindToolbar() {
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { if (state.compare !== 'single') setCompare('single'); setView(b.dataset.view); });
  document.querySelectorAll('[data-compare]').forEach(b => b.onclick = () => setCompare(b.dataset.compare));
  const h = document.getElementById('swipe-handle');
  let drag = false;
  h.addEventListener('pointerdown', e => { drag = true; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointermove', e => { if (!drag) return; const r = document.getElementById('maps').getBoundingClientRect(); setSwipe((e.clientX - r.left) / r.width); });
  h.addEventListener('pointerup', () => { drag = false; });
  ['fg-lots', 'fg-infra', 'fg-recon', 'fg-outline', 'fg-conf'].forEach(id => document.getElementById(id).onchange = applyAll);
  document.querySelector('#info .close').onclick = closeInfo;
  window.addEventListener('resize', () => { if (state.compare === 'swipe') setSwipe(0.5); });
}

/* ------------------------------------------------------------------ timebar (the "ruler") */
function buildTimebar() {
  const s = document.getElementById('time-slider');
  s.max = state.timeline.length - 1;
  s.value = state.tIndex;
  s.oninput = () => { state.tIndex = +s.value; applyAll(); };
  const ticks = document.getElementById('ruler-ticks');
  ticks.innerHTML = '';
  state.timeline.forEach((t, i) => {
    const sp = document.createElement('span');
    sp.style.left = `${(i / (state.timeline.length - 1)) * 100}%`;
    sp.textContent = t.decade;
    sp.title = `Photo: ${t.year}`;
    sp.onclick = () => { s.value = i; s.oninput(); };
    ticks.appendChild(sp);
  });
}

function updateTimebar() {
  const show = state.view !== 'map' || state.compare !== 'single';
  document.getElementById('timebar').classList.toggle('hidden', !show);
  document.body.classList.toggle('timebar-open', show);
  const t = state.timeline[state.tIndex];
  document.getElementById('time-label').textContent = t.decade === t.year ? `${t.year}` : `${t.decade}  ·  photo ${t.year}`;
  document.getElementById('time-source').textContent = t.source;
  document.querySelectorAll('#ruler-ticks span').forEach((sp, i) => sp.classList.toggle('on', i === state.tIndex));
  document.getElementById('fg-options').classList.toggle('hidden', !(state.view === 'figure' || state.compare !== 'single'));
  const la = document.getElementById('pane-label-a'), lb = document.getElementById('pane-label-b');
  la.textContent = `Aerial photo · ${t.year}`;
  lb.textContent = `Figure-ground · ${t.year}`;
}

/* ------------------------------------------------------------------ side panel */
function renderPanel() {
  const p = document.getElementById('theme-panel');
  const cfg = state.cfg;
  if (state.theme === 'status') {
    const n = state.data.buildings.features.length;
    p.innerHTML = `<h2>Current status</h2>
      <p class="muted">${n.toLocaleString()} buildings from LA County's 2020 building outlines. Each one is tagged with the use of its lot in the County Assessor roll. Click any building for details.</p>
      <h3>Layers</h3>
      ${statusToggles.map(t => `<label class="layer-row"><input type="checkbox" data-group="${t.group}" ${state.toggles[t.group] ? 'checked' : ''}> ${t.label}</label>`).join('')}
      <h3>Building functions</h3>
      ${functionCounts()}`;
    p.querySelectorAll('input[data-group]').forEach(i => i.onchange = () => { state.toggles[i.dataset.group] = i.checked; applyAll(); });
  } else if (state.theme === 'ethnicity') {
    p.innerHTML = `<h2>Ethnicity</h2>
      <p class="muted">Each neighborhood is colored by its largest group in the 2020 Census (redistricting file P2, Hispanic or Latino by race), summed from census blocks. Darker color means that group is a larger majority. Click a neighborhood for the full breakdown.</p>
      <h3>Detail</h3>
      <label class="layer-row"><input type="radio" name="eth" value="nb" ${state.ethMode === 'nb' ? 'checked' : ''}> By neighborhood</label>
      <label class="layer-row"><input type="radio" name="eth" value="blocks" ${state.ethMode === 'blocks' ? 'checked' : ''}> By census block (finer grain)</label>
      <h3>Neighborhoods</h3>${ethList()}`;
    p.querySelectorAll('input[name=eth]').forEach(i => i.onchange = () => { state.ethMode = i.value; applyAll(); });
    bindNbList(p);
  } else if (state.theme === 'zoning') {
    p.innerHTML = `<h2>Zoning</h2>
      <p class="muted">Long Beach, Carson and Los Angeles each use their own zone codes. This map uses SCAG's 2024 regional dataset, which puts every lot's local zone into one shared set of classes. Click a lot to see its local code (e.g. R1N, ML, CCA).</p>
      ${zoningShares()}`;
  } else if (state.theme === 'nb') {
    p.innerHTML = `<h2>Neighborhoods</h2>
      <p class="muted">Click a neighborhood on the map or in the list to read its history. Long Beach boundaries are the City's official ones. The Carson pieces (Cota, Lincoln Village, Dominguez Industrial District, rail yards) are drawn for this study.</p>
      ${nbList()}`;
    bindNbList(p);
  } else if (state.theme === 'infra') {
    const items = state.content.infrastructure.filter(x => !x.end).sort((x, y) => x.year - y.year);
    p.innerHTML = `<h2>Infrastructure</h2>
      <p class="muted">Major infrastructure is colored by the year it was built: <b>older is darker</b>. Click an item on the map or in the list for its construction history.</p>
      <div class="nb-list">${items.map(it => `<button data-infra="${it.id}"><span class="sw" style="background:${ageColorJS(it.year)}"></span>${it.name}<span class="meta">${it.year_label || it.year}</span></button>`).join('')}</div>`;
    p.querySelectorAll('[data-infra]').forEach(b => b.onclick = () => { showInfra(b.dataset.infra, true); });
  } else if (state.theme === 'env') {
    p.innerHTML = `<h2>Environment &amp; 1939 HOLC</h2>
      <label class="layer-row"><input type="radio" name="env" value="ces" ${state.envMode === 'ces' ? 'checked' : ''}> CalEnviroScreen 4.0 pollution burden (by census tract)</label>
      <label class="layer-row"><input type="radio" name="env" value="holc" ${state.envMode === 'holc' ? 'checked' : ''}> 1939 HOLC "redlining" grades</label>
      <p class="muted" style="margin-top:10px">CalEnviroScreen ranks every California census tract by pollution exposure and population vulnerability. Freeways, rail yards and refineries put tracts here in the state's highest percentiles. The 1939 Home Owners' Loan Corporation map shows how federal appraisers graded neighborhoods for mortgage risk, often explicitly by race.</p>`;
    p.querySelectorAll('input[name=env]').forEach(i => i.onchange = () => { state.envMode = i.value; applyAll(); });
  }
}

function functionCounts() {
  const c = {};
  state.data.buildings.features.forEach(f => { c[f.properties.cat] = (c[f.properties.cat] || 0) + 1; });
  return Object.entries(FN).filter(([k]) => c[k]).map(([k, [col, label]]) =>
    `<div class="layer-row"><span class="sw" style="background:${col}"></span>${label}<span class="count">${c[k].toLocaleString()}</span></div>`).join('');
}

function zoningShares() {
  const a = {};
  state.data.zoning.features.forEach(f => { a[f.properties.cls] = (a[f.properties.cls] || 0) + (f.properties.area_m2 || 0); });
  const tot = Object.values(a).reduce((x, y) => x + y, 0) || 1;
  return '<h3>Share of zoned land</h3><div class="bars">' + Object.entries(ZONE).filter(([k]) => a[k]).sort((x, y) => a[y[0]] - a[x[0]])
    .map(([k, [col, label]]) => `<div class="bar"><span>${label}</span><div class="track"><div class="fill" style="width:${a[k] / tot * 100}%;background:${col}"></div></div><span class="pct">${Math.round(a[k] / tot * 100)}%</span></div>`).join('') + '</div>';
}

function nbList() {
  return '<div class="nb-list">' + state.data.neighborhoods.features.map(f => {
    const p = f.properties;
    return `<button data-nb="${p.id}"><span class="sw" style="background:#b5446e"></span>${p.name}<span class="meta">${p.jurisdiction.replace('City of ', '')}</span></button>`;
  }).join('') + '</div>';
}

function ethList() {
  return '<div class="nb-list">' + state.data.ethnicity_neighborhoods.features.slice().sort((a, b) => b.properties.pop - a.properties.pop).map(f => {
    const p = f.properties;
    return `<button data-nb="${p.id}"><span class="sw" style="background:${ETH[p.main][0]}"></span>${p.name}<span class="meta">${ETH[p.main][1].split(' ')[0]} ${Math.round(p.share * 100)}% · ${p.pop.toLocaleString()} ppl</span></button>`;
  }).join('') + '</div>';
}

function bindNbList(p) {
  p.querySelectorAll('[data-nb]').forEach(b => b.onclick = () => selectNeighborhood(b.dataset.nb, true));
}

/* ------------------------------------------------------------------ interaction */
function bindInteractions(map) {
  const clickable = ['nb-fill', 'eth-nb', 'eth-blocks', 'infra-line', 'infra-area', 'infra-point', 'buildings', 'zoning-fill', 'ces-fill', 'holc-fill', 'stations', 'fg-buildings', 'fg-recon'];
  let hoverId = null;
  map.on('mousemove', e => {
    const fs = map.queryRenderedFeatures(e.point, { layers: clickable.filter(l => map.getLayer(l)) });
    map.getCanvas().style.cursor = fs.length ? 'pointer' : '';
    const nb = fs.find(f => f.layer.id === 'nb-fill');
    if (hoverId && (!nb || nb.id !== hoverId)) { map.setFeatureState({ source: 'neighborhoods', id: hoverId }, { hover: false }); hoverId = null; }
    if (nb && nb.id !== hoverId) { hoverId = nb.id; map.setFeatureState({ source: 'neighborhoods', id: hoverId }, { hover: true }); }
  });
  map.on('click', e => {
    const fs = map.queryRenderedFeatures(e.point, { layers: clickable.filter(l => map.getLayer(l)) });
    if (!fs.length) return;
    const f = fs[0];
    const id = f.layer.id;
    if (id === 'nb-fill' || id === 'eth-nb') return selectNeighborhood(f.properties.id);
    if (id.startsWith('infra')) return showInfra(f.properties.id);
    popupFor(map, e.lngLat, f);
  });
}

function popupFor(map, lngLat, f) {
  const p = f.properties;
  let html = '';
  const id = f.layer.id;
  if (id === 'buildings' || id === 'fg-buildings') {
    const fn = FN[p.cat] || FN.unknown;
    html = `<b>${p.fn || fn[1]}</b><br>${p.addr || ''}<br><span class="muted">Year built:</span> ${p.yb || 'unknown'}${p.h ? ` · <span class="muted">height</span> ${p.h} m` : ''}`;
  } else if (id === 'fg-recon') {
    html = `<b>Reconstructed building</b> <span class="muted">(confidence ${p.conf})</span><br>${p.note || ''}`;
  } else if (id === 'zoning-fill') {
    html = `<b>${p.label}</b><br>${p.city}: local zone <b>${p.local || '—'}</b><br><span class="muted">SCAG code ${p.scag}</span>`;
  } else if (id === 'eth-blocks') {
    html = `<b>Census block ${p.GEOID}</b><br>${p.pop} residents<br>` + ethBars(p, true);
  } else if (id === 'ces-fill') {
    html = `<b>Census tract ${p.tract}</b><br>CalEnviroScreen percentile: <b>${Math.round(p.CIscoreP)}</b><br>Pollution burden: ${Math.round(p.PollutionP)} pct · Diesel PM: ${Math.round(p.dieselP)} · Traffic: ${Math.round(p.trafficP)} · Asthma: ${Math.round(p.asthmaP)}`;
  } else if (id === 'holc-fill') {
    html = `<b>HOLC area ${p.holc_id || ''} — grade ${p.grade}</b><br>${p.name || ''}${p.desc ? `<p style="max-width:280px">${p.desc}</p>` : ''}`;
  } else if (id === 'stations') {
    html = `<b>${p.name}</b><br>Metro A Line station`;
  }
  if (html) new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(lngLat).setHTML(html).addTo(map);
}

function selectNeighborhood(id, fly) {
  const map = state.maps.a;
  if (state.selectedNb) map.setFeatureState({ source: 'neighborhoods', id: state.selectedNb }, { selected: false });
  state.selectedNb = id;
  map.setFeatureState({ source: 'neighborhoods', id }, { selected: true });
  const f = state.data.neighborhoods.features.find(x => x.properties.id === id);
  if (fly && f) { const b = bbox({ features: [f] }); map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 16 }); }
  const h = state.content.neighborhoods[id] || {};
  const eth = state.data.ethnicity_neighborhoods.features.find(x => x.properties.id === id);
  const p = f ? f.properties : {};
  let html = `<div class="kicker">${p.jurisdiction || ''}</div><h2>${p.name || id}</h2>`;
  if (h.summary) html += `<p>${h.summary}</p>`;
  if (h.timeline && h.timeline.length) html += `<h3 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">Timeline</h3><ul class="timeline-list">${h.timeline.map(t => `<li><b>${t.year}</b> — ${t.text}</li>`).join('')}</ul>`;
  if (eth) html += `<h3 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">2020 Census — ${eth.properties.pop.toLocaleString()} residents</h3>` + ethBars(eth.properties);
  html += `<table><tr><td>Area</td><td>${p.area_km2} km²</td></tr><tr><td>Boundary source</td><td>${p.source || ''}</td></tr></table>`;
  if (h.sources && h.sources.length) html += `<ol class="src-list">${h.sources.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener">${s.title}</a></li>`).join('')}</ol>`;
  if (!h.summary) html += `<p class="muted">No history written yet for this neighborhood: add it to content/neighborhoods.json.</p>`;
  openInfo(html);
  document.querySelectorAll('[data-nb]').forEach(b => b.classList.toggle('active', b.dataset.nb === id));
}

function ethBars(p, compact) {
  const tot = p.pop || 1;
  const rows = Object.keys(ETH).map(k => [k, p[k] || 0]).sort((a, b) => b[1] - a[1]).filter(r => !compact || r[1] > 0);
  return '<div class="bars">' + rows.map(([k, v]) => `<div class="bar"><span>${ETH[k][1]}</span><div class="track"><div class="fill" style="width:${v / tot * 100}%;background:${ETH[k][0]}"></div></div><span class="pct">${Math.round(v / tot * 100)}%</span></div>`).join('') + '</div>';
}

function showInfra(id, fly) {
  const it = state.content.infrastructure.find(x => x.id === id);
  if (!it) return;
  if (fly) {
    const fs = state.data.infrastructure.features.filter(f => f.properties.id === id);
    if (fs.length) { const b = bbox({ features: fs }); state.maps.a.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 16 }); }
  }
  let html = `<div class="kicker">${it.category} · built ${it.year_label || it.year}</div><h2>${it.name}</h2>`;
  if (it.confidence) html += `<span class="confidence">date confidence: ${it.confidence}</span>`;
  html += `<p>${it.summary || ''}</p>`;
  if (it.timeline) html += `<ul class="timeline-list">${it.timeline.map(t => `<li><b>${t.year}</b> — ${t.text}</li>`).join('')}</ul>`;
  if (it.sources) html += `<ol class="src-list">${it.sources.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener">${s.title}</a></li>`).join('')}</ol>`;
  openInfo(html);
}

function openInfo(html) { document.getElementById('info-body').innerHTML = html; document.getElementById('info').classList.remove('hidden'); }
function closeInfo() {
  document.getElementById('info').classList.add('hidden');
  if (state.selectedNb) { state.maps.a.setFeatureState({ source: 'neighborhoods', id: state.selectedNb }, { selected: false }); state.selectedNb = null; }
}

/* ------------------------------------------------------------------ legend */
function ageColorJS(y) {
  for (let i = 0; i < AGE_STOPS.length - 2; i += 2) {
    const [y0, c0, y1, c1] = [AGE_STOPS[i], AGE_STOPS[i + 1], AGE_STOPS[i + 2], AGE_STOPS[i + 3]];
    if (y <= y0) return c0;
    if (y <= y1) return mix(c0, c1, (y - y0) / (y1 - y0));
  }
  return AGE_STOPS[AGE_STOPS.length - 1];
}
function mix(a, b, t) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function renderLegend() {
  const el = document.getElementById('legend');
  const sw = (c, l) => `<div class="row"><span class="sw" style="background:${c}"></span>${l}</div>`;
  let h = '';
  if (state.view === 'figure' || state.compare !== 'single') {
    h = `<h4>Figure-ground</h4>${sw('#000', 'Building')}${sw('#fff;border:1px solid #9a9a9a', 'Lot (parcel line)')}${sw('#cfcfcf', 'Road / rail infrastructure')}${sw('#c9d7e3', 'River / channel')}
      <p class="muted" style="margin:6px 0 0;max-width:230px">Existing buildings are shown from their Assessor year built. Demolished buildings are reconstructed from the aerial photograph of the same year.</p>`;
  } else if (state.view === 'satellite') {
    h = '';
  } else if (state.theme === 'status') {
    h = `<h4>Transport &amp; landscape</h4>
      <div class="row"><span class="sw" style="background:#f4a259"></span>Freeway</div>
      <div class="row"><span class="sw" style="background:#fff1c1"></span>Arterial road</div>
      <div class="row"><span class="sw" style="background:repeating-linear-gradient(90deg,#4a4a4a 0 6px,transparent 6px 9px);height:4px;border:none"></span>Freight rail</div>
      <div class="row"><span class="sw" style="background:#0072bc;height:4px;border:none"></span>Metro A Line</div>
      <div class="row"><span class="sw" style="background:#a8d8a0"></span>Park / green space</div>
      <div class="row"><span class="sw" style="background:#8ecae6"></span>River / channel / basin</div>
      <div class="row"><span class="sw" style="background:#c1121f;opacity:.6"></span>Power line / substation</div>`;
  } else if (state.theme === 'ethnicity') {
    h = '<h4>Largest group (2020)</h4>' + Object.values(ETH).map(([c, l]) => sw(c, l)).join('') + '<p class="muted" style="margin:6px 0 0">Darker color = larger majority</p>';
  } else if (state.theme === 'zoning') {
    const present = new Set(state.data.zoning.features.map(f => f.properties.cls));
    h = '<h4>Zoning (SCAG class)</h4>' + Object.entries(ZONE).filter(([k]) => present.has(k)).map(([, [c, l]]) => sw(c, l)).join('');
  } else if (state.theme === 'infra') {
    const grad = AGE_STOPS.filter((_, i) => i % 2).join(',');
    h = `<h4>Year built</h4><div class="ramp" style="background:linear-gradient(90deg,${grad})"></div><div class="ramp-labels"><span>1860s</span><span>1930</span><span>1965</span><span>2010</span></div><p class="muted" style="margin:6px 0 0">Older infrastructure is darker</p>`;
  } else if (state.theme === 'env') {
    h = state.envMode === 'holc' ? '<h4>HOLC grade (1939)</h4>' + Object.values(HOLC).map(([c, l]) => sw(c, l)).join('')
      : `<h4>CalEnviroScreen percentile</h4><div class="ramp" style="background:linear-gradient(90deg,#fff5eb,#fdae6b,#e6550d,#a63603,#5a1a01)"></div><div class="ramp-labels"><span>0</span><span>50</span><span>75</span><span>100</span></div>`;
  }
  el.innerHTML = h;
}

function buildSources() {
  const list = state.content.sources || [];
  document.getElementById('sources-list').innerHTML = '<ul>' + list.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener">${s.title}</a>${s.note ? ` — ${s.note}` : ''}</li>`).join('') + '</ul>';
}

boot().catch(e => { console.error(e); document.getElementById('theme-panel').innerHTML = `<p style="color:#c00">Failed to load: ${e.message}</p>`; });
