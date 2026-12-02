/* The map style. Each layer carries metadata used by applyToMap (app.js):
 *   g  = group (decides when it is visible)   ov = may be shown as a theme overlay on photo / lots
 *   op = [opacity property, base value]       f  = static filter (combined with year + legend filters) */
'use strict';

function baseStyle() {
  const d = state.data, L = [];
  const sources = {
    basemap: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
      maxzoom: 16, tileSize: 256, attribution: 'Basemap © Esri, HERE, Garmin, © OpenStreetMap contributors' },
    reflabels: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16, tileSize: 256 },
    focus: { type: 'geojson', data: focusData() },
  };
  state.timeline.forEach(t => sources[`img-${t.year}`] = { type: 'raster', tiles: [tileUrl(t)], tileSize: 256, attribution: t.source,
    maxzoom: t.type === 'frames' ? 18 : (t.maxzoom || 19), ...(t.type === 'frames' ? { bounds: bbox(d.mask.features) } : {}) });
  DATA_FILES.forEach(k => sources[k] = { type: 'geojson', data: d[k] });
  sources.neighborhoods.promoteId = 'id';
  sources.parcels.promoteId = 'lid';

  const add = (g, layer, meta = {}) => {
    layer.metadata = { g, ...meta };
    if (meta.f) layer.filter = meta.f;
    layer.layout = { ...layer.layout, visibility: 'none' };   // applyToMap switches on what is needed, so nothing else is downloaded
    L.push(layer);
  };
  const fill = (id, source, color, op, g, meta = {}) => add(g, { id, type: 'fill', source, paint: { 'fill-color': color, 'fill-opacity': op } }, { op: ['fill-opacity', op], ...meta });
  const font = ['Open Sans Semibold'], halo = { 'text-halo-color': 'rgba(255,255,255,.92)', 'text-halo-width': 1.7 };
  const geom = t => ['==', ['geometry-type'], t];

  // ---- bases
  add('*', { id: 'bg', type: 'background', paint: { 'background-color': '#f6f4ef' } });
  add('basemap', { id: 'basemap', type: 'raster', source: 'basemap', paint: { 'raster-opacity': 0.75 } });
  state.timeline.forEach(t => add('photo', { id: `img-${t.year}`, type: 'raster', source: `img-${t.year}`, paint: { 'raster-fade-duration': 0 } }));
  add('lots', { id: 'lots-bg', type: 'background', paint: { 'background-color': '#ffffff' } });

  // ---- theme fills (bottom)
  fill('zoning-fill', 'zoning', ['match', ['get', 'cls'], ...ZONES.flatMap(z => z[2].flatMap(c => [c, z[0]])), '#f4f2ee'], 0.5, 'zoning', { ov: 1 });
  add('zoning', { id: 'zoning-line', type: 'line', source: 'zoning', minzoom: 15, paint: { 'line-color': '#fff', 'line-width': 0.4 } });
  fill('eth-blocks', 'ethnicity_blocks', matchExpr('main', ETH), ['interpolate', ['linear'], ['get', 'share'], 0.3, 0.25, 0.9, 0.85], 'eth-blocks', { ov: 1 });
  fill('eth-nb', 'ethnicity_neighborhoods', matchExpr('main', ETH), ['interpolate', ['linear'], ['get', 'share'], 0.3, 0.3, 0.9, 0.8], 'eth-nb', { ov: 1 });
  fill('nb-age', 'neighborhoods', ['interpolate', ['linear'], ['get', 'founded'], ...NB_STOPS.flat()], 0.8, 'nb', { ov: 1 });
  fill('holc-fill', 'holc', matchExpr('grade', HOLC), 0.6, 'holc', { ov: 1 });
  add('holc', { id: 'holc-line', type: 'line', source: 'holc', paint: { 'line-color': '#333', 'line-width': 0.8 } });
  fill('green', 'green', ['match', ['get', 'kind'], 'golf', '#b7dfa5', 'nature', '#8fcf8f', 'cemetery', '#c9dcc0', GREEN], 0.85, 'st-green');
  fill('water-a', 'water_areas', WATER, 1, 'water');
  add('water', { id: 'water-l', type: 'line', source: 'water_lines', paint: { 'line-color': '#4ea8de', 'line-width': ['match', ['get', 'kind'], 'river', 3, 1.2] } }, { op: ['line-opacity', 1] });

  fill('aero-a', 'aeroway', '#8fa3ad', 0.15, 'st-air', { f: ['==', ['get', 'kind'], 'aerodrome'] });
  add('st-air', { id: 'aero-l', type: 'line', source: 'aeroway', layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#8fa3ad',
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, ['match', ['get', 'kind'], 'runway', 2.2, 0.8], 18, ['match', ['get', 'kind'], 'runway', 110, 36]] } },
  { f: ['in', ['get', 'kind'], ['literal', ['runway', 'taxiway']]], op: ['line-opacity', 1] });

  // ---- lots view: lots colored by today's use, outlined where infrastructure shaped them
  // lot = one parcel, or (merged) neighbouring same-use parcels joined within a block (every car road splits them)
  const lotColor = ['match', ['get', 'cat'], ...Object.entries(FN).flatMap(([k, v]) => [k, mix(v[0], '#ffffff', 0.25)]), '#eeeeee'];
  const lotLineW = ['interpolate', ['linear'], ['zoom'], 13, 0.2, 17, 1];
  fill('lot-fill', 'parcels', lotColor, 1, 'lots-parcels', { lot: 1, fc: lotColor });
  add('lots-parcels', { id: 'lot-line', type: 'line', source: 'parcels', paint: { 'line-color': '#ffffff', 'line-width': lotLineW } }, { lot: 1, op: ['line-opacity', 1] });
  fill('block-fill', 'lot_blocks', lotColor, 1, 'lots-merged', { lot: 1, fc: lotColor });
  add('lots-merged', { id: 'block-line', type: 'line', source: 'lot_blocks', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 2] } }, { lot: 1, op: ['line-opacity', 1] });
  add('lots-shaped', { id: 'lot-shaped', type: 'line', source: 'parcels', paint: { 'line-color': '#111', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 2] } },
    { f: ['in', ['get', 'ls'], ['literal', ['shaped', 'corridor']]], op: ['line-opacity', 1] });
  const now = ['all', ['!', ['has', 'end']], ['!=', ['get', 'fg'], 0]];
  fill('lots-infra-a', 'infrastructure', ['match', ['get', 'kind'], 'water', '#a9cbe6', '#c4c4c4'], 1, 'lots-infra', { f: ['all', geom('Polygon'), now] });
  add('lots-infra', { id: 'lots-infra-l', type: 'line', source: 'infrastructure', layout: { 'line-cap': 'butt' },
    paint: { 'line-color': ['match', ['get', 'kind'], 'water', '#7fb2d9', 'rail', '#4b4b4b', '#2f2f2f'],
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, ['*', ['coalesce', ['get', 'w'], 3], 0.8], 18, ['*', ['coalesce', ['get', 'w'], 3], 14]] } },
  { f: ['all', geom('LineString'), now], op: ['line-opacity', 1] });
  fill('lots-bld', 'buildings', '#111', 1, 'lots-bld');

  // ---- parcels, roads, rail, power (current status)
  add('st-lots', { id: 'parcels', type: 'line', source: 'parcels', minzoom: 14, paint: { 'line-color': '#b9b3a6', 'line-width': 0.4 } });
  const roadW = ['match', ['get', 'cls'], 'freeway', 5, 'ramp', 2, 'arterial', 2.6, 'collector', 1.6, 'local', 1, 'service', 0.5, 0.8];
  const lw = k => ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['*', roadW, 0.45 * k], 17, ['*', roadW, 2.6 * k]];
  add('roads', { id: 'roads-casing', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9a9488', 'line-width': lw(1) } },
    { f: ['in', ['get', 'cls'], ['literal', ['freeway', 'arterial', 'collector']]], op: ['line-opacity', 1] });
  add('roads', { id: 'roads', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['match', ['get', 'cls'], 'freeway', '#f4a259', 'ramp', '#f7c59f', 'arterial', '#fff1c1', '#ffffff'], 'line-width': lw(0.75) } },
  { f: ['!=', ['get', 'cls'], 'path'], op: ['line-opacity', 1] });
  add('st-rail', { id: 'rail-freight', type: 'line', source: 'rail', paint: { 'line-color': '#4a4a4a', 'line-width': ['match', ['get', 'kind'], 'freight', 1.8, 0.8], 'line-dasharray': [3, 1.5] } },
    { f: ['in', ['get', 'kind'], ['literal', ['freight', 'yard']]], op: ['line-opacity', 1] });
  add('st-rail', { id: 'rail-former', type: 'line', source: 'rail', paint: { 'line-color': '#8a8a8a', 'line-width': 1, 'line-dasharray': [1, 2] } }, { f: ['==', ['get', 'kind'], 'former'] });
  add('st-metro', { id: 'rail-metro', type: 'line', source: 'rail', paint: { 'line-color': '#0072bc', 'line-width': 3 } }, { f: ['==', ['get', 'kind'], 'metro'], op: ['line-opacity', 1] });
  add('st-metro', { id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#0072bc', 'circle-stroke-width': 2.5 } }, { op: ['circle-opacity', 1] });
  add('st-power', { id: 'power-line', type: 'line', source: 'power', paint: { 'line-color': '#c1121f', 'line-width': 1, 'line-dasharray': [4, 2] } },
    { f: ['==', ['get', 'kind'], 'line'], op: ['line-opacity', 0.8] });
  fill('power-site', 'power', '#c1121f', 0.35, 'st-power', { f: ['in', ['get', 'kind'], ['literal', ['substation', 'plant']]] });

  // ---- buildings
  fill('buildings', 'buildings', matchExpr('cat', FN), 1, 'st-bld', { ov: 1 });
  add('st-bld', { id: 'buildings-edge', type: 'line', source: 'buildings', minzoom: 16, paint: { 'line-color': 'rgba(0,0,0,.28)', 'line-width': 0.5 } });
  fill('buildings-plain', 'buildings', '#6f695f', 0.4, 'plain-bld');
  // gc = [color property, color, grey]: hovering a legend row turns the other features grey instead of fading them
  fill('bld-period', 'buildings', periodExpr(BYEAR), 1, 'infra', { ov: 1, gc: ['fill-color', periodExpr(BYEAR), '#e2e0db'] });
  fill('recon-period', 'buildings_recon', periodExpr(['get', 'built']), 0.85, 'recon', { ov: 1, gc: ['fill-color', periodExpr(['get', 'built']), '#e2e0db'] });

  // ---- building functions over time: lots by their use in the photo year (colors set in applyToMap), buildings standing then
  fill('fn-lot', 'parcels', '#ccc', 0.85, 'fn', { ov: 1 });
  fill('fn-bld', 'buildings', ['match', ['get', 'cat'], ...Object.entries(FN).flatMap(([k, v]) => [k, mix(v[0], '#000000', 0.3)]), '#555'], 1, 'fn', { ov: 1 });
  fill('fn-ctx', 'buildings', '#c9c4ba', 0.5, 'fn-ctx');

  // ---- figure-ground: black buildings on white, nothing else
  add('fg', { id: 'fg-bg', type: 'background', paint: { 'background-color': '#ffffff' } });
  fill('fg-bld', 'buildings', '#000', 1, 'fg', { ov: 1 });
  fill('fg-recon', 'buildings_recon', '#000', 1, 'fg-recon', { ov: 1 });

  // ---- infrastructure, colored by the period it opened
  const pColor = ['match', ['get', 'period'], ...PERIODS.flatMap((p, i) => [i, p.color]), PERIODS[0].color];
  const iw = k => ['interpolate', ['linear'], ['zoom'], 12, ['+', ['coalesce', ['get', 'w'], 3], k], 17, ['+', ['*', ['coalesce', ['get', 'w'], 3], 3], k * 1.7]];
  fill('infra-area', 'infrastructure', pColor, 0.5, 'infra', { f: geom('Polygon'), ov: 1, gc: ['fill-color', pColor, '#e2e0db'] });
  add('infra', { id: 'infra-line-casing', type: 'line', source: 'infrastructure', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#111', 'line-width': iw(3) } },
    { f: geom('LineString'), op: ['line-opacity', 1], ov: 1, gc: ['line-color', '#111', '#c9c7c2'] });
  add('infra', { id: 'infra-line', type: 'line', source: 'infrastructure', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': pColor, 'line-width': iw(0) } },
    { f: geom('LineString'), op: ['line-opacity', 1], ov: 1, gc: ['line-color', pColor, '#d6d4cf'] });
  add('infra', { id: 'infra-point', type: 'circle', source: 'infrastructure', paint: { 'circle-radius': 9, 'circle-color': pColor, 'circle-stroke-color': '#111', 'circle-stroke-width': 2 } },
    { f: geom('Point'), op: ['circle-opacity', 1], ov: 1, gc: ['circle-color', pColor, '#d6d4cf'] });

  // ---- hit layers, outlines, focus
  fill('lots-hit', 'parcels', '#000', 0, '*', { op: null });
  fill('block-hit', 'lot_blocks', '#000', 0, 'block-hit', { op: null });
  fill('nb-fill', 'neighborhoods', '#b5446e', ['case', ['boolean', ['feature-state', 'hover'], false], 0.16, 0.03], 'nb-hit', { op: null });
  add('nb-line', { id: 'nb-line', type: 'line', source: 'neighborhoods', paint: { 'line-color': '#5b1f38', 'line-width': 1.2, 'line-dasharray': [3, 1.5] } });
  fill('mask', 'mask', '#f6f4ef', 0.6, 'mask', { op: null });
  add('outline', { id: 'boundary', type: 'line', source: 'boundary', paint: { 'line-color': '#d00000', 'line-width': 2.5 } });
  fill('focus-mask', 'focus', '#000', 0.4, '*', { f: ['==', ['get', 'part'], 'mask'], op: null });
  fill('focus-fill', 'focus', FOCUS, 0.2, '*', { f: ['==', ['get', 'part'], 'shape'], op: null });
  add('*', { id: 'focus-line', type: 'line', source: 'focus', paint: { 'line-color': FOCUS, 'line-width': 3 } }, { f: ['==', ['get', 'part'], 'shape'] });

  // ---- text (all switched by the "Labels" button)
  add('labels', { id: 'reflabels', type: 'raster', source: 'reflabels', paint: { 'raster-opacity': 0.9 } });
  const sz = ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 14];
  add('lbl-nb', { id: 'nb-label', type: 'symbol', source: 'neighborhoods', layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': sz, 'text-max-width': 8 },
    paint: { 'text-color': '#2b1020', ...halo } });
  add('lbl-nbyear', { id: 'nb-year-label', type: 'symbol', source: 'neighborhoods', layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['to-string', ['get', 'founded']]],
    'text-font': font, 'text-size': sz, 'text-max-width': 8 }, paint: { 'text-color': '#1d0b15', ...halo } });
  add('lbl-eth', { id: 'eth-label', type: 'symbol', source: 'ethnicity_neighborhoods', layout: { 'text-font': font, 'text-size': 11.5, 'text-max-width': 10,
    'text-field': ['case', ['>', ['get', 'share'], 0], ['concat', ['get', 'name'], '\n', ['get', 'main_label'], ' ', ['to-string', ['round', ['*', ['get', 'share'], 100]]], '%'], ['concat', ['get', 'name'], '\n(few residents)']] },
  paint: { 'text-color': '#111', ...halo } });
  const it = ['concat', ['get', 'short'], ' · ', ['to-string', ['get', 'year']]];
  add('lbl-infra', { id: 'infra-label', type: 'symbol', source: 'infrastructure',
    layout: { 'text-field': it, 'text-font': font, 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 16, 13], 'symbol-placement': 'line', 'text-max-angle': 50,
      'symbol-spacing': 260, 'text-padding': 1 }, paint: { 'text-color': '#111', ...halo } }, { f: geom('LineString'), gc: ['text-color', '#111', '#b9b7b2'] });
  // names of freeways and main roads, readable at every zoom (the basemap hides them when zoomed out)
  const roadLbl = (id, cls, minzoom) => add('lbl-roads', { id, type: 'symbol', source: 'roads', minzoom, layout: { 'symbol-placement': 'line', 'text-font': font,
    'text-max-angle': 40, 'symbol-spacing': 320, 'text-field': ['case', ['has', 'ref'], ['concat', ['get', 'ref'], ' · ', ['get', 'name']], ['coalesce', ['get', 'name'], '']],
    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 16, 12.5] }, paint: { 'text-color': '#4a3b26', ...halo } }, { f: ['==', ['get', 'cls'], cls] });
  roadLbl('road-label', 'freeway', 0);
  roadLbl('road-label-art', 'arterial', 14);
  add('lbl-infra', { id: 'infra-label-pt', type: 'symbol', source: 'infrastructure', layout: { 'text-field': it, 'text-font': font, 'text-size': 11, 'text-offset': [0, 1.3], 'text-max-width': 10 },
    paint: { 'text-color': '#111', ...halo } }, { f: ['!=', ['geometry-type'], 'LineString'], gc: ['text-color', '#111', '#b9b7b2'] });

  return { version: 8, glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf', sources, layers: L };
}
