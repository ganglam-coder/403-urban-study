/* Sidebar (theme tabs, view options, theme panel) and the info cards for neighborhoods, infrastructure and lots. */
'use strict';

function buildThemeTabs() {
  $('themes').innerHTML = THEMES.map(t => `<button data-theme="${t.id}" class="${t.id === state.theme ? 'active' : ''}">${t.title}<small>${t.sub}</small></button>`).join('');
  $('themes').onclick = e => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    if (b.dataset.theme === state.theme) return;
    state.theme = b.dataset.theme;
    state.hidden.clear();
    // keep the buttons themselves, so that a double click is still one
    document.querySelectorAll('#themes [data-theme]').forEach(x => x.classList.toggle('active', x === b));
    renderPanel();
    applyAll();
  };
  $('themes').ondblclick = e => { if (e.target.closest('[data-theme]')) fitBoundary(); };
  renderPanel();
}

const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach(el => el[ev] = () => fn(el));

function renderPanel() {
  $('view-panel').innerHTML = viewBox();
  on('.overlay-range', 'oninput', el => { state.overlay[el.dataset.k] = el.value / 100; applyAll(); });
  on('[data-lotopt]', 'onchange', el => { state.lotOpts[el.dataset.lotopt] = el.checked; applyAll(); });
  on('#focus-clear', 'onclick', () => setFocus(null));
  $('theme-panel').innerHTML = themePanel() + keyPeriods(state.theme);
  on('input[data-group]', 'onchange', el => { state.toggles[el.dataset.group] = el.checked; applyAll(); });
  on('input[name=eth]', 'onchange', el => { state.ethMode = el.value; applyAll(); });
  on('#holc-toggle', 'onchange', el => { state.showHolc = el.checked; state.hidden.clear(); applyAll(); });
  on('#recon-toggle', 'onchange', el => { state.recon = el.checked; applyAll(); });
  on('[data-nb]', 'onclick', el => selectNeighborhood(el.dataset.nb));
  on('[data-infra]', 'onclick', el => showInfra(el.dataset.infra));
  on('[data-boom]', 'onclick', el => showBoom(el.dataset.boom));
  on('[data-change]', 'onclick', el => showChange(el.dataset.change));
  on('[data-census]', 'onclick', el => setYear(+el.dataset.census));
  on('[data-fn]', 'onclick', el => { state.fnSel = el.dataset.fn; state.hidden.clear(); renderPanel(); applyAll(); });
  if (state.focus && state.focus.kind === 'nb') document.querySelectorAll('[data-nb]').forEach(b => b.classList.toggle('active', b.dataset.nb === state.focus.id));
}

// the "view" box: what the current view shows, the theme overlay, and the focused place
function viewBox() {
  const v = state.compare === 'single' ? state.view : paneB();
  let h = `<div class="viewbox"><div class="vb-title">${state.compare === 'single' ? VIEW_NAME[v] : `Compare: aerial photo | ${VIEW_NAME[v]}`}</div>`;
  const lotRows = ks => ks.map(([k, l]) => `<label class="layer-row"><input type="checkbox" data-lotopt="${k}" ${state.lotOpts[k] ? 'checked' : ''}> ${l}</label>`).join('');
  const merge = ['merge', 'Merge lots by block (same-use parcels joined; every road a car can use, rail and river split them, footpaths do not)'];
  if (v === 'lots') h += `<p class="muted small">Today's lots, colored by their use.</p>` +
    lotRows([merge, ['shaped', 'Outline lots shaped by infrastructure'], ['infra', 'Infrastructure (roads, rail, river)'], ['bld', 'Buildings (figure-ground)'], ['outline', 'Study-area outline']]);
  // sliders are remembered per theme, so each theme keeps its own mix
  const range = (key, label) => `<label class="layer-row ov">${label}<input type="range" class="overlay-range" data-k="${key}" min="0" max="100" step="5" value="${Math.round((state.overlay[key] || 0) * 100)}"></label>`;
  if (v === 'map' && ['status', 'infra', 'fn', 'fg'].includes(state.theme)) h += lotRows([merge]);
  const satPane = state.compare !== 'single' || v === 'satellite';
  if (satPane) h += range(ovKey('satellite', 'lots'), 'Lots (by use) on the photo') + (ovOf('satellite', 'lots') > 0 ? lotRows([merge]) : '');
  const ovView = state.compare === 'single' ? (v === 'map' ? null : v) : 'satellite';
  if (ovView) h += range(ovKey(ovView), `“${themeObj().title}” colors on top`);
  if (state.focus && state.focus.name) h += `<div class="focus-row"><span class="sw-inline" style="background:${FOCUS}"></span>Focus: <b>${state.focus.name}</b><button id="focus-clear" class="btn-small">Clear</button></div>`;
  return h + '</div>';
}

function themePanel() {
  const d = state.data, Y = state.year;
  switch (state.theme) {
    case 'status': {
      const c = {};
      d.buildings.features.forEach(f => { c[f.properties.cat] = (c[f.properties.cat] || 0) + 1; });
      return `<h2>Current status</h2><p class="muted">${d.buildings.features.length.toLocaleString()} buildings from LA County's 2020 building outlines, each tagged with the use of its lot in the County Assessor roll. Click any lot or building for its history.</p>
        <h3>Layers</h3>${STATUS.map(([g, l]) => `<label class="layer-row"><input type="checkbox" data-group="${g}" ${state.toggles[g] ? 'checked' : ''}> ${l}</label>`).join('')}
        <h3>Building functions</h3>${Object.entries(FN).filter(([k]) => c[k]).map(([k, [col, l]]) => `<div class="layer-row"><span class="sw" style="background:${col}"></span>${l}<span class="count">${c[k].toLocaleString()}</span></div>`).join('')}`;
    }
    case 'ethnicity': {
      const c = state.ethMode === 'blocks' ? 2020 : censusOf(Y);
      return `<h2>Ethnicity</h2><p class="muted">Each neighborhood is colored by its largest group (Hispanic or Latino of any race; other groups non-Hispanic). Darker = larger majority. Move the year slider to step through the censuses (${CENSUS.join(', ')}). Click a neighborhood for pie charts of every census.</p>
        ${c === null ? `<p class="note-none">No census data for ${Y} (no census in the ${Math.floor(Y / 10) * 10}s), so the map is blank. Pick a census year:</p>` : ''}
        ${state.ethMode === 'blocks' ? '' : `<div class="seg">${CENSUS.map(y => `<button data-census="${y}" class="${y === c ? 'active' : ''}">${y}</button>`).join('')}</div>`}
        <h3>Detail</h3>${[['nb', `By neighborhood (${CENSUS[0]}–2020)`], ['blocks', 'By census block (2020 only, finer grain)']].map(([v, l]) => `<label class="layer-row"><input type="radio" name="eth" value="${v}" ${state.ethMode === v ? 'checked' : ''}> ${l}</label>`).join('')}
        <p class="muted small">Before 2020 the counts come from census tracts, shared out to neighborhoods by where people live (before 2000: by the houses standing that year), so they are estimates. 1940 counted only White and non-White people, and most Mexican Americans were counted as White. 1950–1970 tract tables are only in NHGIS, which needs a free account; none exist for the 1920s–30s (Los Angeles was first split into tracts in 1940).</p>
        ${c === null ? '' : `<h3>Neighborhoods · ${c}</h3><div class="nb-list">${d.ethnicity_neighborhoods.features.slice().sort((a, b) => b.properties.pop - a.properties.pop).map(({ properties: p }) =>
          `<button data-nb="${p.id}"><span class="sw" style="background:${ETH[p.main][0]}"></span>${p.name}<span class="meta">${p.share ? `${ETH[p.main][1].split(' ')[0]} ${Math.round(p.share * 100)}%` : 'few residents'} · ${p.pop.toLocaleString()} ppl</span></button>`).join('')}</div>`}`;
    }
    case 'zoning': {
      const a = {};
      d.zoning.features.forEach(f => { const z = ZONES.find(z => z[2].includes(f.properties.cls)) || ZONES.at(-1); a[z[1]] = (a[z[1]] || 0) + (f.properties.area_m2 || 0); });
      const tot = Object.values(a).reduce((x, y) => x + y, 0) || 1;
      return `<h2>Zoning</h2><p class="muted">Each city uses its own zone codes; this map uses SCAG's 2024 regional dataset, which puts every local zone into one shared set of classes, colored like the building functions. Colors are see-through so the streets show. Click a zone for its local code (e.g. R1N, ML, CCA).</p>
        <h3>Share of zoned land</h3>${bars(ZONES.filter(z => a[z[1]]).sort((x, y) => a[y[1]] - a[x[1]]).map(z => [z[1], a[z[1]], tot, z[0]]))}`;
    }
    case 'nb':
      return `<h2>Neighborhoods</h2><p class="muted">Shaded by the depth of their history: <b>the earlier a neighborhood was first developed, the deeper its color</b>. Move the year slider to watch them appear (buildings grow with them). Click a neighborhood for its history and land-use mix.</p>
        <label class="layer-row"><input type="checkbox" id="holc-toggle" ${state.showHolc ? 'checked' : ''}> Show the 1939 HOLC "redlining" grades instead</label>
        <div class="nb-list">${d.neighborhoods.features.slice().sort((a, b) => a.properties.founded - b.properties.founded).map(({ properties: p }) =>
          `<button data-nb="${p.id}" class="${p.founded > Y ? 'future' : ''}"><span class="sw" style="background:${nbColor(p.founded)}"></span>${p.name}<span class="meta">${p.founded} · ${p.jurisdiction.replace('City of ', '')}</span></button>`).join('')}</div>`;
    case 'infra': {
      const counts = PERIODS.map(() => 0);
      d.buildings.features.forEach(f => { const y = f.properties.yb || f.properties.yb_est; if (y && y <= Y) counts[periodOf(y)]++; });
      const tot = counts.reduce((a, b) => a + b, 0) || 1;
      const items = state.content.infrastructure.filter(x => !x.natural).sort((x, y) => x.year - y.year);
      return `<h2>Infrastructure</h2><p class="muted">Infrastructure sorted by year built splits time into periods; <b>every building takes the color of the period it was built in</b>, and every infrastructure line the color of the period it opened. Move the year slider to see the area at any time.</p>
        <label class="layer-row"><input type="checkbox" id="recon-toggle" ${state.recon ? 'checked' : ''}> Include demolished buildings (traced from old photos, speculative)</label>
        <h3>Periods · buildings standing in ${Y}</h3>
        <div class="period-list">${PERIODS.map((p, i) => `<div class="period ${i > periodOf(Y) ? 'future' : ''}"><span class="sw" style="background:${p.color}"></span><div><div>${p.label}</div>
          <div class="period-bar"><div style="width:${counts[i] / tot * 100}%;background:${p.color}"></div></div><div class="muted small">${counts[i].toLocaleString()} buildings</div></div></div>`).join('')}</div>
        ${boomList()}
        <h3>All infrastructure</h3><div class="nb-list">${items.map(it => `<button data-infra="${it.id}" class="${it.year > Y ? 'future' : ''}"><span class="sw" style="background:${PERIODS[Math.max(0, periodOf(it.year))].color}"></span>${it.name}<span class="meta">${it.year_label || it.year}</span></button>`).join('')}</div>`;
    }
    case 'fn': {
      const sel = state.fnSel, st = fnStats(), i = photoIndex(Y);
      const keys = Object.keys(FN_CODE).filter(k => st.some(y => y[k]));
      const one = k => `<button data-fn="${k}" class="${sel === k ? 'active' : ''}"><span class="sw" style="background:${k === 'all' ? 'linear-gradient(90deg,#f2c230,#e03b2f,#5b3f8f)' : FN[k][0]}"></span>${k === 'all' ? 'All functions' : FN[k][1]}${k === 'all' ? '' : `<span class="meta">${Math.round((st[i][k] || 0) / 1e4)} ha in ${state.timeline[i].year}</span>`}</button>`;
      return `<h2>Building functions</h2><p class="muted">Pick one use to see only it. The lots show what each lot was used for in the aerial photo of that year (read from the photos, and from the Assessor's year built); darker shapes are the buildings standing that year. Move the year slider to watch the use grow or shrink.</p>
        <div class="nb-list fn-list">${['all', ...keys].map(one).join('')}</div>
        <h3>${sel === 'all' ? 'Land in each use' : FN[sel][1]} · by photo year</h3>${fnChart(st, sel, i)}
        <p class="muted small">Hectares of lot land in this use, from the lot histories. Today's lots are used for every year, so old lot lines are approximate.</p>`;
    }
    case 'fg':
      return `<h2>Figure-ground</h2><p class="muted">Every building in black on white, with no streets, rail or labels: the built mass of the area. Move the year slider to see it at any time (buildings appear in the year they were built).</p>
        <label class="layer-row"><input type="checkbox" id="recon-toggle" ${state.recon ? 'checked' : ''}> Include demolished buildings (traced from old photos, speculative)</label>`;
  }
  return '';
}

/* ------------------------------------------------------------------ building booms (scripts/build_booms.py) */
const infraName = (id, fb) => ((state.content.infrastructure.find(i => i.id === id) || {}).short || fb);
const boomSpan = b => `${b.start}–${b.end}${b.after ? ` · after ${infraName(b.after.id, b.after.short)}` : ''}${b.before ? `, before ${infraName(b.before.id, b.before.short)}` : ''}`;
function boomList() {
  const bs = state.content.booms.booms;
  if (!bs.length) return '';
  return `<h3>Building booms · found in the data</h3><p class="muted small">Years when far more buildings (or far more large-building floor area) went up than usual. Click one for what was built and why.</p>
    <div class="nb-list">${bs.map(b => `<button data-boom="${b.id}" class="boom-btn${state.boom && state.boom.id === b.id ? ' active' : ''}"><span class="sw" style="background:${PERIODS[Math.max(0, periodOf(b.start))].color}"></span>${(state.content.boomText[b.id] || {}).title || (b.kind === 'big' ? 'Large buildings' : 'Many buildings')}<span class="meta">${boomSpan(b)} · ${b.n.toLocaleString()} buildings</span></button>`).join('')}</div>`;
}
function showBoom(id) {
  const b = state.content.booms.booms.find(x => x.id === id), t = state.content.boomText[id] || {}, M = state.content.booms.method;
  if (!b) return;
  state.boom = b;
  setYear(b.end);
  const rows = o => Object.entries(o).map(([k, v]) => [v, (FN[k] || FN.unknown)[0], (FN[k] || FN.unknown)[1]]);
  const top = (o, tot) => Object.entries(o).slice(0, 4).map(([k, v]) => `${(FN[k] || FN.unknown)[1].split(' (')[0]} ${Math.round(v / tot * 100)}%`).join(' · ');
  const keys = [...new Set([...Object.keys(b.by_count), ...Object.keys(b.by_area)])];
  let html = `<div class="kicker">Building boom · ${b.kind === 'big' ? `large buildings (over ${M.big_m2.toLocaleString()} m²)` : 'number of buildings'}</div>
    <h2>${t.title || 'Building boom'}</h2><p class="muted">${boomSpan(b)}</p>
    <table><tr><td>New buildings</td><td>${b.n.toLocaleString()} (${Math.round(b.share * 100)}% of all ${b.kind === 'big' ? 'large-building floor area' : 'buildings'} standing today)</td></tr>
    <tr><td>Footprint</td><td>${(b.m2 / 1e4).toFixed(1)} ha · ${b.avg_m2.toLocaleString()} m² on average</td></tr>
    <tr><td>Where</td><td>${Object.entries(b.where).slice(0, 4).map(([k, v]) => `${k} (${v})`).join(', ')}</td></tr></table>
    <h3 class="sub">Functions of the new buildings</h3>
    <div class="pies two"><div class="pie">${pie(rows(b.by_count))}<b>By number</b><span>${top(b.by_count, b.n)}</span></div>
      <div class="pie">${pie(rows(b.by_area))}<b>By floor area</b><span>${top(b.by_area, b.m2)}</span></div></div>
    <div class="pie-key">${keys.map(k => `<span><i style="background:${(FN[k] || FN.unknown)[0]}"></i>${(FN[k] || FN.unknown)[1]}</span>`).join('')}</div>`;
  if (t.why) html += `<h3 class="sub">Why so much building then?</h3>${t.why.map(p => `<p>${p}</p>`).join('')}`;
  else html += `<p class="muted">No research written yet: add it to content/booms.json under "${id}".</p>`;
  if (b.near && b.near.length) html += `<h3 class="sub">Is it next to infrastructure?</h3><p class="muted small">Median distance of the boom's buildings to each piece of infrastructure open by ${b.end}, against other ${b.kind === 'big' ? 'large ' : ''}buildings. Below 1 = built closer to it than usual.</p>
    <table class="near">${b.near.map(n => `<tr><td>${infraName(n.id, n.short)} (${n.year})</td><td>${(n.median_m / 1000).toFixed(1)} km vs ${(n.median_rest_m / 1000).toFixed(1)} km</td><td class="${n.ratio < 0.9 ? 'hi' : ''}">${n.ratio.toFixed(2)}</td></tr>`).join('')}</table>`;
  html += srcList(t.sources) + `<p class="muted small">Found automatically: a year counts as a boom year when the 5-year total of new ${b.kind === 'big' ? 'large-building floor area' : 'buildings'} is over ${M.k}× its average. Only buildings standing today are counted, so early booms are undercounted.</p>`;
  openInfo(html);
  renderPanel();
  applyAll();
}

/* ------------------------------------------------------------------ key periods of change (scripts/build_changes.py) */
const USE = k => FN[k] || { water: [WATER, 'River / water'], corridor: ['#9a9a9a', 'Rail / road corridor'], traced: ['#555', 'Traced from old photos (use unknown)'] }[k] || FN.unknown;
const changeTitle = (mod, x) => (state.content.changeText[`${mod}-${x.start}`] || {}).title;
function keyPeriods(mod) {
  const d = state.content.changes[mod];
  if (!d) return '';
  const keys = d.intervals.filter(x => x.key);
  return `<h3>Key periods · found in the data</h3><p class="muted small">Intervals that changed more than ${d.k}× as fast as usual (${d.unit}). Click one for what changed and why.</p>
    <div class="nb-list">${keys.map(x => `<button data-change="${mod}-${x.start}" class="boom-btn${state.change === `${mod}-${x.start}` ? ' active' : ''}"><span class="sw" style="background:${FOCUS}"></span>${changeTitle(mod, x) || 'Key period'}<span class="meta">${x.start}–${x.end} · ${x.ratio}× the usual pace</span></button>`).join('')}</div>`;
}
// bars of change per decade for every interval of a module; key ones pink, the open one in the accent color
function changeChart(d, cur) {
  const W = 330, H = 120, n = d.intervals.length, bw = W / n - 4, max = Math.max(...d.intervals.map(x => x.rate)) || 1;
  const my = H - 16 - d.median / max * (H - 30);
  return `<svg class="fn-chart" viewBox="0 0 ${W} ${H}" width="100%">${d.intervals.map((x, i) => {
    const h = x.rate / max * (H - 30), X = i * (W / n) + 2;
    return `<rect x="${X}" y="${H - 16 - h}" width="${bw}" height="${h}" fill="${x === cur ? FOCUS : x.key ? '#e9a3c6' : '#cfccc5'}"><title>${x.start}–${x.end}: ${x.rate}</title></rect>
      <text x="${X + bw / 2}" y="${H - 4}" text-anchor="middle" class="${x === cur ? 'on' : ''}">${String(x.start).slice(2)}</text>`;
  }).join('')}<line x1="0" x2="${W}" y1="${my}" y2="${my}" stroke="#111" stroke-dasharray="3 3" stroke-width=".8"/></svg>`;
}
function showChange(id) {
  const [mod, s] = id.split('-'), d = state.content.changes[mod], x = d && d.intervals.find(i => String(i.start) === s), t = state.content.changeText[id] || {};
  if (!x) return;
  state.change = id;
  setYear(Math.min(state.yearMax, x.end));
  const pieOf = o => pie(Object.entries(o).map(([k, v]) => [Math.abs(v), USE(k)[0], USE(k)[1]]), 84);
  const keyOf = ks => `<div class="pie-key">${[...new Set(ks)].map(k => `<span><i style="background:${USE(k)[0]}"></i>${USE(k)[1]}</span>`).join('')}</div>`;
  const nm = k => USE(k)[1].split(' (')[0];
  const top = o => Object.entries(o).slice(0, 3).map(([k, v]) => `${nm(k)} ${Math.abs(v).toFixed(0)} ha`).join(' · ');
  let body = '';
  if (mod === 'fn') body = `<table><tr><td>Land that changed use</td><td>${x.changed_ha} ha</td></tr><tr><td>Biggest switches</td><td>${x.moves.slice(0, 3).map(([a, b, v]) => `${nm(a)} → ${nm(b)} ${v} ha`).join('<br>')}</td></tr></table>
    <h3 class="sub">Where the land came from, and what it became</h3><div class="pies two"><div class="pie">${pieOf(x.losses)}<b>Lost</b><span>${top(x.losses)}</span></div>
    <div class="pie">${pieOf(x.gains)}<b>Gained</b><span>${top(x.gains)}</span></div></div>${keyOf([...Object.keys(x.losses), ...Object.keys(x.gains)])}`;
  if (mod === 'fg') body = `<table><tr><td>Footprint built</td><td>${x.added_ha} ha</td></tr><tr><td>Footprint removed</td><td>${x.removed_ha} ha</td></tr><tr><td>Standing in ${x.end}</td><td>${x.standing_ha} ha</td></tr></table>
    <h3 class="sub">What the new footprint was</h3><div class="pies"><div class="pie">${pieOf(x.added_by)}<b>Built ${x.start}–${x.end}</b><span>${top(x.added_by)}</span></div></div>${keyOf(Object.keys(x.added_by))}`;
  if (mod === 'ethnicity') {
    const sp = (sh, y) => `<div class="pie">${pie(Object.entries(sh).map(([k, v]) => [v, ETH[k][0], ethLabel(k, y)]), 84)}<b>${y}</b><span>${Object.entries(sh).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${ETH[k][1].split(' ')[0]} ${Math.round(v)}%`).join(' · ')}</span></div>`;
    const ks = [...new Set([...Object.keys(x.shares0), ...Object.keys(x.shares1)])];
    body = `<table><tr><td>Residents</td><td>${x.pop0.toLocaleString()} → ${x.pop1.toLocaleString()}</td></tr><tr><td>Share who would have to switch group to match</td><td>${x.dissimilarity}% (${x.compared})</td></tr></table>
      <h3 class="sub">The whole study area, before and after</h3><div class="pies two">${sp(x.shares0, x.start)}${sp(x.shares1, x.end)}</div>
      <div class="pie-key">${ks.map(k => `<span><i style="background:${ETH[k][0]}"></i>${ETH[k][1]}</span>`).join('')}</div>`;
  }
  if (mod === 'nb') body = `<table><tr><td>First developed</td><td>${x.names.join(', ')}</td></tr></table>`;
  let html = `<div class="kicker">Key period · ${themeObj().title} · found in the data</div><h2>${t.title || 'Key period'}</h2>
    <p class="muted">${x.start}–${x.end} · ${x.ratio}× the usual pace of change</p>${body}
    <h3 class="sub">Change in every interval</h3>${changeChart(d, x)}<p class="muted small">Bars: ${d.unit}. Dashed line: the usual (median) pace. Pink: key periods.</p>`;
  html += t.why ? `<h3 class="sub">Why so much change then?</h3>${t.why.map(p => `<p>${p}</p>`).join('')}` : `<p class="muted">No research written yet: add it to content/changes.json under "${id}".</p>`;
  openInfo(html + srcList(t.sources));
  renderPanel();
}

/* ------------------------------------------------------------------ building functions: land in each use per photo year */
function fnStats() {
  if (state.fnStatsCache) return state.fnStatsCache;
  const code2k = Object.fromEntries(Object.entries(FN_CODE).map(([k, c]) => [c, k]));
  const st = state.timeline.map(() => ({}));
  // condominium parcels lie stacked on one outline: each counts for its share, so the ground is counted once
  const key = g => JSON.stringify(g.coordinates), n = {};
  state.data.parcels.features.forEach(f => { const k = key(f.geometry); n[k] = (n[k] || 0) + 1; });
  state.data.parcels.features.forEach(f => {
    const h = f.properties.h || '', a = areaM2(f.geometry) / n[key(f.geometry)];
    st.forEach((y, i) => { const k = code2k[h[i * 2]]; if (k) y[k] = (y[k] || 0) + a; });
  });
  return state.fnStatsCache = st;
}
function fnChart(st, sel, cur) {
  const W = 330, H = 150, n = st.length, bw = W / n - 6, keys = Object.keys(FN_CODE);
  const val = y => sel === 'all' ? keys.reduce((a, k) => a + (y[k] || 0), 0) : (y[sel] || 0);
  const max = Math.max(...st.map(val)) || 1;
  const bars = st.map((y, i) => {
    const x = i * (W / n) + 3;
    let top = H - 18, out = '';
    (sel === 'all' ? keys : [sel]).forEach(k => {
      const h = (y[k] || 0) / max * (H - 34);
      if (h > 0) { top -= h; out += `<rect x="${x}" y="${top}" width="${bw}" height="${h}" fill="${FN[k][0]}"><title>${FN[k][1]}: ${Math.round((y[k] || 0) / 1e4)} ha</title></rect>`; }
    });
    return out + `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle" class="${i === cur ? 'on' : ''}">${String(state.timeline[i].year).slice(2)}</text>` +
      (sel === 'all' ? '' : `<text x="${x + bw / 2}" y="${top - 3}" text-anchor="middle" class="v">${Math.round(val(y) / 1e4)}</text>`) +
      (i === cur ? `<rect x="${x - 2}" y="2" width="${bw + 4}" height="${H - 18}" fill="none" stroke="#111" stroke-width="1.2" rx="2"/>` : '');
  }).join('');
  return `<svg class="fn-chart" viewBox="0 0 ${W} ${H}" width="100%">${bars}</svg>`;
}

/* ------------------------------------------------------------------ info cards */
function openInfo(html) { $('info-body').innerHTML = html; $('info').classList.remove('hidden'); collapseInfo(false); $('info-body').scrollTop = 0; }

function selectNeighborhood(id) {
  const f = state.data.neighborhoods.features.find(x => x.properties.id === id);
  if (!f) return;
  const p = f.properties, h = state.content.neighborhoods[id] || {};
  const eth = state.data.ethnicity_neighborhoods.features.find(x => x.properties.id === id);
  const lu = state.content.nbStats[id];
  setFocus('nb', id, [f], 16, p.name);
  let html = `<div class="kicker">${p.jurisdiction || ''}</div><h2>${p.name}</h2>`;
  if (h.founded) html += `<p class="muted">First developed: <b>${h.founded}</b>${h.founded_note ? ` — ${h.founded_note}` : ''}</p>`;
  if (h.summary) html += `<p>${h.summary}</p>`;
  if (lu) {
    const tot = Object.values(lu).reduce((a, b) => a + b, 0) || 1;
    html += `<h3 class="sub">Land use · share of area</h3>` + bars(Object.entries(lu).map(([k, v]) => [k === 'streets' ? 'Streets, rail & river' : (FN[k] || FN.unknown)[1], v, tot, k === 'streets' ? '#bdbdbd' : (FN[k] || FN.unknown)[0]]));
    html += `<p class="muted small">Lot area by today's Assessor use; the rest is street, rail or river land.</p>`;
  }
  if (h.timeline) html += `<h3 class="sub">Timeline</h3>` + tl(h.timeline);
  html += `<table><tr><td>Area</td><td>${p.area_km2} km²</td></tr><tr><td>Boundary source</td><td>${p.source || ''}</td></tr></table>` + srcList(h.sources);
  if (!h.summary) html += `<p class="muted">No history written yet: add it to content/neighborhoods.json.</p>`;
  const eh = state.content.ethHistory[id];
  if (eh) {
    const ys = CENSUS.filter(y => eh[y] && eh[y].pop > 0), used = new Set(ys.flatMap(ethKeys));
    html += `<h3 class="sub">Ethnicity at each census</h3><div class="pies">${ys.map(y => {
      const c = ethRec(eh[y]);
      return `<div class="pie${state.theme === 'ethnicity' && censusOf(state.year) === y ? ' on' : ''}" data-census="${y}">${pie(ethKeys(y).map(k => [c[k] || 0, ETH[k][0], ethLabel(k, y)]), 84)}<b>${y}</b><span>${(c.pop || 0).toLocaleString()} residents${y === 1940 ? ' · White / non-White only' : ''}</span></div>`;
    }).join('')}</div><div class="pie-key">${[...used].map(k => `<span><i style="background:${ETH[k][0]}"></i>${ETH[k][1]}</span>`).join('')}</div>
    <p class="muted small">Estimates: tract counts shared out to the neighborhood. In 1940 most Mexican Americans were counted as White. No tract data exist before 1940; 1950–1970 need an NHGIS account.</p>`;
  }
  openInfo(html);
  on('.pie[data-census]', 'onclick', el => setYear(+el.dataset.census));
}

function showInfra(id) {
  const it = state.content.infrastructure.find(x => x.id === id);
  if (!it) return;
  const fs = state.data.infrastructure.features.filter(f => f.properties.id === id);
  if (fs.length) setFocus('infra', id, fs, 16, it.name);
  const per = PERIODS[Math.max(0, periodOf(it.year))];
  openInfo(`<div class="kicker">${it.category} · built ${it.year_label || it.year}</div><h2>${it.name}</h2>
    <p class="muted"><span class="sw-inline" style="background:${per.color}"></span>Opens the period: ${per.label}</p>
    ${it.confidence ? `<span class="confidence">date confidence: ${it.confidence}</span>` : ''}<p>${it.summary || ''}</p>${tl(it.timeline)}${srcList(it.sources)}`);
}

function buildingHTML(f) {
  const p = f.properties, fn = FN[p.cat] || FN.unknown, y = p.yb || p.yb_est;
  return `<b>${p.fn || fn[1]}</b><br>${p.addr || ''}<br><span class="muted">Year built:</span> ${p.yb || `${p.yb_est} <span class="confidence">estimated</span>`}` +
    (y ? `<br><span class="muted">Period:</span> ${PERIODS[periodOf(y)].label}` : '');
}
function featureHTML(f) {
  const p = f.properties;
  if (f.layer.id === 'zoning-fill') return `<b>${p.label}</b><br>${p.city}: local zone <b>${p.local || '—'}</b><br><span class="muted">SCAG code ${p.scag}</span>`;
  if (f.layer.id === 'holc-fill') return `<b>HOLC area ${p.holc_id || ''} — grade ${p.grade}</b><br>${p.name || ''}${p.desc ? `<p style="max-width:280px">${p.desc}</p>` : ''}`;
  return `<b>Census block ${p.GEOID}</b><br>${p.pop} residents` + bars(Object.keys(ETH).filter(k => p[k] > 0).map(k => [ETH[k][1], p[k], p.pop || 1, ETH[k][0]]));
}

/* ------------------------------------------------------------------ lot card with its photo timeline */
const SHAPE_TEXT = { shaped: 'Lot shaped by infrastructure', corridor: 'Infrastructure corridor', edge: 'Lot along infrastructure', odd: 'Irregular lot', grid: 'Regular grid lot' };

function showLot(lid, bld) {
  const f = state.data.parcels.features.find(x => x.properties.lid === lid);
  if (!f) return;
  const p = f.properties, fn = FN[p.cat] || FN.unknown;
  setFocus('lot', lid, [f], 19, p.addr ? p.addr.replace(/ (LONG BEACH|CARSON|LOS ANGELES|COMPTON|RANCHO DOMINGUEZ).*$/, '') : 'Lot ' + (p.ain || lid));
  let html = `<div class="kicker">${SHAPE_TEXT[p.ls] || 'Lot'}${p.lb && ['shaped', 'corridor'].includes(p.ls) ? ` · by ${SHAPER[p.lb]}${p.ly ? ` (built ${p.ly})` : ''}` : ''}</div>
    <h2>${p.addr || 'Lot ' + (p.ain || lid)}</h2>
    <table><tr><td>Use today (Assessor)</td><td><span class="sw-inline" style="background:${fn[0]}"></span>${p.fn || fn[1]}</td></tr>
    <tr><td>Year built</td><td>${p.yb || '—'}</td></tr><tr><td>Lot area</td><td>${Math.round(areaM2(f.geometry)).toLocaleString()} m²</td></tr>
    ${p.ain ? `<tr><td>Assessor ID</td><td>${p.ain}</td></tr>` : ''}</table>`;
  if (bld) html += `<div class="hint">${buildingHTML(bld)}</div>`;
  html += `<h3 class="sub">Timeline of this lot</h3>${LOT_EXPORT}
    <p class="muted small">Click a step to see that year's aerial photo. <span class="confidence">record</span> dated record · <span class="confidence">from photo</span> read from the photo · <span class="confidence">guess</span> estimate.</p>
    <div class="lot-timeline">${lotTimeline(f.geometry, p.h)}</div>`;
  openInfo(html);
  markLotStep();
  bindLotSteps(f.geometry);
  bindLotExport({ name: p.addr || 'Lot ' + (p.ain || lid), geometry: f.geometry, h: p.h,
    sub: [`${SHAPE_TEXT[p.ls] || ''}${p.lb && ['shaped', 'corridor'].includes(p.ls) ? ' by ' + SHAPER[p.lb] : ''}`, `use today: ${p.fn || fn[1]}`, state.cfg.title] });
}
const LOT_EXPORT = `<div class="lot-export"><select id="lot-layout" aria-label="Layout"><option value="row">One row</option><option value="col">One column</option><option value="grid" selected>Grid (4 across)</option></select>
  <button id="lot-export" class="btn-primary">+ Add whole timeline to export</button></div>`;
function bindLotExport(lot) {
  const btn = $('lot-export');
  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = 'Rendering…';
    try { await exportLotTimeline(lot, $('lot-layout').value); } finally { btn.disabled = false; btn.textContent = '+ Add whole timeline to export'; }
  };
}
// photo steps with the nearby infrastructure slotted in at the year it was built
function lotTimeline(geom, h) {
  const ev = nearbyInfra(geom, 600);
  return state.timeline.map((t, i) => {
    const c = (h || '').slice(i * 2, i * 2 + 2), hc = HCODE[c[0]] || HCODE['?'], e = EVID[c[1]] || EVID.g;
    const prev = i ? state.timeline[i - 1].year : -1e9;
    return ev.filter(x => x.year > prev && x.year <= t.year).map(x => `<div class="lot-event" data-infra="${x.id}"><i style="background:${PERIODS[Math.max(0, periodOf(x.year))].color}"></i><b>${x.year}</b> ${x.name} <span class="muted">· built ${x.year_label || x.year} · ${x.d < 30 ? 'next to this lot' : `${Math.round(x.d / 10) * 10} m away`}</span></div>`).join('') +
      `<div class="lot-step" data-i="${i}"><canvas width="300" height="220"></canvas><div class="lot-step-text"><b>${t.year}</b><br>
        <span class="sw-inline" style="background:${hc[1]}"></span>${hc[0]}<br><span class="confidence" title="${e[1]}">${e[0]}</span></div></div>`;
  }).join('') + ev.filter(x => x.year > state.timeline.at(-1).year).map(x => `<div class="lot-event" data-infra="${x.id}"><b>${x.year}</b> ${x.name} built</div>`).join('');
}
function nearbyInfra(geom, maxD) {
  const b = bbox([{ geometry: geom }]), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, k = Math.cos(cy * Math.PI / 180);
  const best = {};
  state.data.infrastructure.features.forEach(f => {
    let d = Infinity;
    const walk = c => typeof c[0] === 'number' ? (d = Math.min(d, Math.hypot((c[0] - cx) * k, c[1] - cy) * 111320)) : c.forEach(walk);
    walk(f.geometry.coordinates);
    const id = f.properties.id;
    if (d < maxD && (!best[id] || d < best[id])) best[id] = d;
  });
  return Object.entries(best).map(([id, d]) => ({ ...(state.content.infrastructure.find(x => x.id === id) || {}), id, d })).filter(x => x.year && !x.natural).sort((a, b) => a.year - b.year);
}
function bindLotSteps(geom) {
  document.querySelectorAll('.lot-step').forEach(el => {
    const t = state.timeline[+el.dataset.i];
    el.onclick = () => { if (state.compare === 'single' && state.view !== 'satellite') setView('satellite'); setYear(t.year); };
    drawLotCrop(el.querySelector('canvas'), geom, t);
  });
  document.querySelectorAll('.lot-event').forEach(el => el.onclick = () => showInfra(el.dataset.infra));
}

// a merged lot: same-use lots joined within a block
function showBlock(bid, bld) {
  const f = state.data.lot_blocks.features.find(x => x.properties.bid === bid);
  if (!f) return;
  const p = f.properties, fn = FN[p.cat] || FN.unknown;
  setFocus('lot', 'b' + bid, [f], 18, `${fn[1].split(' (')[0]} lot`);
  let html = `<div class="kicker">Merged lot · ${p.n} parcel${p.n > 1 ? 's' : ''}</div><h2>${fn[1]}</h2>
    <table><tr><td>Use today (Assessor)</td><td><span class="sw-inline" style="background:${fn[0]}"></span>${fn[1]}</td></tr>
    <tr><td>Area</td><td>${(p.m2 / 1e4).toFixed(2)} ha</td></tr><tr><td>Years built</td><td>${p.yb0 ? (p.yb0 === p.yb1 ? p.yb0 : `${p.yb0}–${p.yb1}`) : '—'}</td></tr>
    ${p.lb && ['shaped', 'corridor'].includes(p.ls) ? `<tr><td>Shape</td><td>cut by ${SHAPER[p.lb]}${p.ly ? ` (${p.ly})` : ''}</td></tr>` : ''}</table>
    <p class="muted small">Neighbouring lots with the same use, joined within a block: every road a car can use (down to alleys and service roads), rail and the river split them; footpaths do not. Turn off "Merge lots" to click single parcels.</p>`;
  if (bld) html += `<div class="hint">${buildingHTML(bld)}</div>`;
  html += `<h3 class="sub">Timeline</h3>${LOT_EXPORT}<p class="muted small">Uses follow the largest parcel. Click a step to see that year's aerial photo.</p><div class="lot-timeline">${lotTimeline(f.geometry, p.h)}</div>`;
  openInfo(html);
  markLotStep();
  bindLotSteps(f.geometry);
  bindLotExport({ name: `${fn[1].split(' (')[0]} lot ${bid}`, geometry: f.geometry, h: p.h, sub: [`merged lot, ${p.n} parcel${p.n > 1 ? 's' : ''}`, `${(p.m2 / 1e4).toFixed(2)} ha`, state.cfg.title] });
}
function markLotStep() {
  const y = photoFor(state.year).year, sat = state.view === 'satellite' || state.compare !== 'single';
  document.querySelectorAll('.lot-step').forEach(el => el.classList.toggle('on', sat && state.timeline[+el.dataset.i].year === y));
}

const tileCache = new Map();
const loadTile = url => {
  if (!tileCache.has(url)) tileCache.set(url, new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; }));
  return tileCache.get(url);
};
// the photo around a lot, with everything outside the lot faded so it reads as a cut-out
async function drawLotCrop(canvas, geom, entry) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, b = bbox([{ geometry: geom }]);
  g.fillStyle = '#eee'; g.fillRect(0, 0, W, H);
  let z = entry.type === 'frames' ? 18 : (entry.maxzoom || 19);
  while (z > 12 && (lon2x(b[2], z) - lon2x(b[0], z)) * 1.35 > W * 1.1) z--;
  const cx = (lon2x(b[0], z) + lon2x(b[2], z)) / 2, cy = (lat2y(b[1], z) + lat2y(b[3], z)) / 2;
  const s = Math.min(W / Math.max((lon2x(b[2], z) - lon2x(b[0], z)) * 1.35, 40), H / Math.max((lat2y(b[1], z) - lat2y(b[3], z)) * 1.35, 40));
  const x0 = cx - W / 2 / s, y0 = cy - H / 2 / s, tmpl = tileUrl(entry), tiles = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W / s) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H / s) / 256); ty++) tiles.push([tx, ty, tmpl.replace('{z}', z).replace('{x}', tx).replace('{y}', ty)]);
  const ims = await Promise.all(tiles.map(t => loadTile(t[2])));
  ims.forEach((im, i) => im && g.drawImage(im, (tiles[i][0] * 256 - x0) * s, (tiles[i][1] * 256 - y0) * s, 256 * s + 0.5, 256 * s + 0.5));
  if (!ims.some(Boolean)) { g.fillStyle = '#999'; g.font = `${W / 14}px Inter, sans-serif`; g.textAlign = 'center'; g.fillText('no photo here', W / 2, H / 2); }
  const path = new Path2D();
  (geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates).forEach(pl => pl.forEach(r => r.forEach(([lo, la], k) =>
    path[k ? 'lineTo' : 'moveTo']((lon2x(lo, z) - x0) * s, (lat2y(la, z) - y0) * s))));
  const out = new Path2D(); out.rect(0, 0, W, H); out.addPath(path);
  g.fillStyle = 'rgba(255,255,255,.72)'; g.fill(out, 'evenodd');
  g.strokeStyle = '#d00000'; g.lineWidth = W / 100; g.stroke(path);
}
