/* Palettes, categories and small helpers shared by every module. */
'use strict';

// building / lot function (merged categories)
const FN = {
  residential: ['#f2c230', 'Residential (houses & apartments)'], commercial: ['#e03b2f', 'Commercial / retail'],
  office: ['#f28cb1', 'Office'], industrial: ['#5b3f8f', 'Industrial / warehouse'], education: ['#13a89e', 'School / education'],
  religious: ['#8c4a1f', 'Religious'], institutional: ['#2e86de', 'Institutional (hospital, care)'],
  government: ['#0b2e59', 'Government / public'], recreation: ['#ff8f1f', 'Recreation / club'], utility: ['#5f6670', 'Utility / oil & gas'],
  parking: ['#b8b8b8', 'Parking'], agriculture: ['#b9a23a', 'Agriculture / nursery'], other: ['#d6d0c4', 'Other'], unknown: ['#e6e3dc', 'Unknown'],
  airfield: ['#8fa3ad', 'Airfield'], field: ['#9fbf5a', 'Farm field (seen on photo)'], vacant: ['#d9c9a3', 'Open / vacant land (seen on photo)'],
};
const GREEN = '#a8d8a0', WATER = '#8ecae6', FOCUS = '#e4007c';
const ETH = {
  hisp: ['#d95f02', 'Hispanic / Latino'], white: ['#1b9e77', 'White (non-Hispanic)'], black: ['#7570b3', 'Black (non-Hispanic)'],
  asian: ['#e7298a', 'Asian (non-Hispanic)'], nhpi: ['#66a61e', 'Pacific Islander'], other: ['#a6761d', 'Other / two or more'],
  nonwhite: ['#6b5b95', 'Non-white (1940 count: Black, Japanese, other)'],
};
// one census record -> counts per ETH key; 1940 only counted White / non-White (most Mexican Americans were counted as White)
const ethRec = h => h.w40 !== undefined ? { white: h.w40, nonwhite: h.nw40, pop: h.pop } : { ...h, nonwhite: 0 };
const ethKeys = y => y === 1940 ? ['white', 'nonwhite'] : Object.keys(ETH).filter(k => k !== 'nonwhite');
const ethLabel = (k, y) => y === 1940 && k === 'white' ? 'White (1940 count, incl. most Mexican Americans)' : ETH[k][1];
// zoning: same colors as the functions; [color, label, SCAG classes]
const ZONES = [
  [FN.residential[0], 'Residential (single, multi, mobile)', ['res_single', 'res_multi', 'res_mobile', 'res']],
  ['#f08a4b', 'Mixed use', ['mixed']], [FN.commercial[0], 'Commercial & services', ['commercial']], [FN.office[0], 'Office', ['office']],
  [FN.government[0], 'Public facilities', ['public']], [FN.education[0], 'Education', ['education']],
  ['#9c88c9', 'Light industrial / warehousing', ['industrial_light']], [FN.industrial[0], 'Industrial (general)', ['industrial']],
  ['#352057', 'Heavy industrial', ['industrial_heavy']], [FN.utility[0], 'Transportation & utilities', ['transport']],
  [GREEN, 'Open space & recreation', ['open']], [WATER, 'Water', ['water']], ['#ece8df', 'Vacant', ['vacant']], ['#f4f2ee', 'Not zoned / unknown', ['unknown']],
];
const HOLC = { A: ['#76a865', 'A — "Best"'], B: ['#7cb5bd', 'B — "Still desirable"'], C: ['#ffff00', 'C — "Definitely declining"'], D: ['#d9838d', 'D — "Hazardous" (redlined)'] };

// infrastructure milestones split time into periods
// (area.json -> milestones: [[year, name], ...]; filled at start-up)
const MILESTONES = [], PERIODS = [];
const RAMP = ['#1a0b2e', '#3b0f4f', '#5f1a6e', '#8a2a77', '#b23a6e', '#d4555c', '#ec7d4b', '#f7ab55', '#fcd885'];
function setMilestones(list) {
  MILESTONES.splice(0, MILESTONES.length, ...list);
  const n = list.length;
  PERIODS.splice(0, PERIODS.length, ...[...list, null].map((b, i) => {
    const a = list[i - 1], t = i / n * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(t));
    return { from: a ? a[0] : -1e9, to: b ? b[0] : 1e9, color: mix(RAMP[k], RAMP[k + 1], t - k),
      label: !a ? `Before ${b[1]} (pre-${b[0]})` : !b ? `After ${a[1]} (${a[0]}–)` : `${a[0]}–${b[0] - 1}: after ${a[1]}, before ${b[1]}` };
  }));
}
const periodOf = y => PERIODS.findIndex(p => y >= p.from && y < p.to);
const periodExpr = yr => ['step', yr, PERIODS[0].color, ...MILESTONES.flatMap((m, i) => [m[0], PERIODS[i + 1].color])];
const inRange = (yr, a, b) => ['all', ['>=', yr, a], ['<', yr, b]];
const BYEAR = ['coalesce', ['get', 'yb'], ['get', 'yb_est'], 2000];

// neighborhoods: earlier first development = deeper color
const NB_STOPS = [[1840, '#2b0a1f'], [1915, '#5e1840'], [1925, '#93305f'], [1935, '#c4628a'], [1950, '#e3a7bf'], [1970, '#f6e1e9']];
const NB_BINS = [[0, 1900, 'Before 1900'], [1900, 1925, '1900–1924'], [1925, 1930, '1925–1929'], [1930, 1940, '1930s'], [1940, 1960, '1940s–50s'], [1960, 3000, '1960 or later']];
function nbColor(y) {
  for (let i = 0; i < NB_STOPS.length - 1; i++) if (y <= NB_STOPS[i + 1][0]) return mix(NB_STOPS[i][1], NB_STOPS[i + 1][1], Math.max(0, (y - NB_STOPS[i][0]) / (NB_STOPS[i + 1][0] - NB_STOPS[i][0])));
  return NB_STOPS.at(-1)[1];
}

// lot history codes written by scripts/build_lots.py (function + evidence per photo year)
const HCODE = {
  R: ['Residential', FN.residential[0]], C: ['Commercial / retail', FN.commercial[0]], O: ['Office', FN.office[0]],
  I: ['Industrial / warehouse', FN.industrial[0]], E: ['School / education', FN.education[0]], G: ['Religious', FN.religious[0]],
  N: ['Institutional', FN.institutional[0]], V: ['Government / public', FN.government[0]], X: ['Recreation / club', FN.recreation[0]],
  U: ['Utility / oil & gas', FN.utility[0]], P: ['Parking', FN.parking[0]], A: ['Agriculture / nursery', FN.agriculture[0]],
  Z: ['Other', FN.other[0]], Y: ['Airfield', FN.airfield[0]], F: ['Agricultural field', '#c9dba0'], L: ['Open / vacant land', '#eadfc4'], W: ['River / water', '#9cc9e6'],
  T: ['Rail / road corridor', '#9a9a9a'], B: ['Built up (use unknown)', '#7a7a7a'], '?': ['No photo coverage', '#eeeeee'],
};
const EVID = { r: ['record', 'Dated record: Assessor year built or documented infrastructure'], p: ['from photo', 'Inferred from the aerial photo of that year'], g: ['guess', 'Estimated (missing year, or today\'s use assumed)'] };
// function key -> lot-history code, and the census years with ethnicity data
const FN_CODE = { residential: 'R', commercial: 'C', office: 'O', industrial: 'I', education: 'E', religious: 'G', institutional: 'N', government: 'V',
  recreation: 'X', utility: 'U', parking: 'P', agriculture: 'A', other: 'Z', airfield: 'Y', field: 'F', vacant: 'L' };
const CENSUS = [2000, 2010, 2020];   // replaced at start-up by the years in eth_history.json
// a census covers its own decade (1940 -> 1940-49); a year with no census in its decade has no data (null), never a borrowed year
const censusOf = Y => CENSUS.find(c => c <= Y && Y < c + 10) ?? null;
// area.json -> shapers can name the local river and channel
const SHAPER = { river: 'the river', channel: 'a flood channel', freeway: 'a freeway', rail: 'a railroad', road: 'a diagonal or curved road' };

/* ---------- helpers */
const $ = id => document.getElementById(id);
const matchExpr = (prop, table, fb = '#ccc') => ['match', ['get', prop], ...Object.entries(table).flatMap(([k, v]) => [k, v[0]]), fb];
function mix(a, b, t) {
  const full = h => h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h;
  const p = h => [1, 3, 5].map(i => parseInt(full(h).slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
function bbox(features) {
  let b = [180, 90, -180, -90];
  const walk = c => typeof c[0] === 'number' ? (b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]) : c.forEach(walk);
  features.forEach(f => walk(f.geometry.coordinates));
  return b;
}
function areaM2(geom) {
  const ring = r => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += (r[i + 1][0] - r[i][0]) * (r[i][1] + r[i + 1][1]); return Math.abs(s) / 2; };
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const a = polys.reduce((s, pl) => s + ring(pl[0]) - pl.slice(1).reduce((t, h) => t + ring(h), 0), 0);
  return a * 111320 * 111320 * Math.cos(polys[0][0][0][1] * Math.PI / 180);
}
const lon2x = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
const lat2y = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
const mPerPx = (lat, zoom) => 40075016.686 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** zoom);   // metres per CSS pixel
const bars = rows => '<div class="bars">' + rows.map(([label, v, tot, c]) =>
  `<div class="bar"><span>${label}</span><div class="track"><div class="fill" style="width:${v / tot * 100}%;background:${c}"></div></div><span class="pct">${Math.round(v / tot * 100)}%</span></div>`).join('') + '</div>';
// pie chart: rows = [[value, color, label]]
function pie(rows, size = 96) {
  const tot = rows.reduce((a, r) => a + r[0], 0) || 1, R = size / 2;
  let a0 = -Math.PI / 2, out = '';
  rows.filter(r => r[0] > 0).forEach(([v, c, l]) => {
    const a1 = a0 + v / tot * 2 * Math.PI, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = a => `${R + R * Math.cos(a)},${R + R * Math.sin(a)}`;
    out += v >= tot ? `<circle cx="${R}" cy="${R}" r="${R}" fill="${c}"><title>${l} 100%</title></circle>` :
      `<path d="M${R},${R} L${p(a0)} A${R},${R} 0 ${big} 1 ${p(a1)} Z" fill="${c}" stroke="#fff" stroke-width="1"><title>${l} ${Math.round(v / tot * 100)}%</title></path>`;
    a0 = a1;
  });
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${out}</svg>`;
}
const srcList = s => s && s.length ? `<ol class="src-list">${s.map(x => `<li><a href="${x.url}" target="_blank" rel="noopener">${x.title}</a></li>`).join('')}</ol>` : '';
const tl = t => t && t.length ? `<ul class="timeline-list">${t.map(x => `<li><b>${x.year}</b> — ${x.text}</li>`).join('')}</ul>` : '';
