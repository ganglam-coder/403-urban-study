/* Export drawer: a framed window (aspect ratio, saved + named windows), rendered off-screen at 4K, zipped as PNGs. */
'use strict';

const winKey = () => 'exportWindows:' + state.areaId;
const loadWindows = () => { try { return JSON.parse(localStorage.getItem(winKey()) || '[]'); } catch (_) { return []; } };
const saveWindows = w => { try { localStorage.setItem(winKey(), JSON.stringify(w)); } catch (_) {} };

function bindExport() {
  const F = state.frame = { ratio: 'full', orient: 'landscape', cw: 3, ch: 2, size: 3840, extras: true };
  $('export-toggle').onclick = () => toggleExport();
  $('export-close').onclick = () => toggleExport(false);
  // one export renders at a time: they share the year and the highlighted legend row
  const run = fn => async () => {
    if (state.busy) return;
    const bs = document.querySelectorAll('.ex-act');
    state.busy = true; bs.forEach(b => { b.disabled = true; });
    try { await fn(); } finally { state.busy = false; bs.forEach(b => { b.disabled = false; }); applyMaps(); }
  };
  $('export-add').onclick = run(() => addView());
  $('export-row-one').onclick = run(() => addView(pickedRow(), $('export-row-one')));
  $('export-zip').onclick = exportZip;
  $('export-clear').onclick = () => { state.exports.forEach(x => URL.revokeObjectURL(x.url)); state.exports = []; renderExports(); };
  $('ex-ratio').onchange = e => { F.ratio = e.target.value; syncFrameUI(); };
  $('ex-noframe').onclick = () => { F.ratio = 'full'; syncFrameUI(); };
  $('ex-orient').onclick = e => { const o = e.target.dataset.o; if (o) { F.orient = o; syncFrameUI(); } };
  $('ex-cw').oninput = $('ex-ch').oninput = () => { F.cw = Math.max(0.1, +$('ex-cw').value || 1); F.ch = Math.max(0.1, +$('ex-ch').value || 1); syncFrameUI(); };
  $('ex-size').onchange = e => { F.size = +e.target.value; syncFrameUI(); };
  $('ex-extras').onchange = e => { F.extras = e.target.checked; };
  $('ex-wsave').onclick = saveWindow;
  $('export-series').onclick = run(addYearSeries);
  $('export-rows-each').onclick = run(addRowViews);
  $('export-rows-series').onclick = run(addRowSeries);
  $('ex-yearsets').onclick = e => { const s = e.target.dataset.set; if (s) $('ex-years').value = yearSet(s).join(', '); };
  state.maps.a.on('move', updateFrame);
  window.addEventListener('beforeunload', e => { if (state.exports.length) { e.preventDefault(); e.returnValue = ''; } });
  syncFrameUI();
  renderWindows();
  renderExports();
}
function toggleExport(open) {
  const was = !$('export').classList.contains('hidden'), now = open === undefined ? !was : open;
  ['#export', '#tray', '.edge[data-panel="export"]', '.edge[data-panel="tray"]'].forEach(q => document.querySelector(q).classList.toggle('hidden', !now));
  if (now && !was) ['export', 'tray'].forEach(id => PANELS[id].collapsed && collapsePanel(id, false));
  resizeMaps();
}

/* ---------- the frame */
function frameAspect() {
  const F = state.frame, c = state.maps.a.getContainer();
  if (F.ratio === 'full') return c.clientWidth / c.clientHeight;
  if (F.ratio === 'custom') return F.cw / F.ch;
  const [w, h] = F.ratio.split(':').map(Number);
  return F.orient === 'portrait' ? Math.min(w, h) / Math.max(w, h) : Math.max(w, h) / Math.min(w, h);
}
// the frame is centred on map A, so its centre is the map centre
function frameRect() {
  const c = state.maps.a.getContainer(), W = c.clientWidth, H = c.clientHeight, r = frameAspect();
  if (state.frame.ratio === 'full') return { x: 0, y: 0, w: W, h: H };
  const mw = Math.max(100, W - 80), mh = Math.max(100, H - 130);
  const w = Math.min(mw, mh * r), h = w / r;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
function outSize() {
  const r = frameAspect() * (state.compare === 'side' ? 2 : 1), L = state.frame.size;
  return r >= 1 ? [L, Math.round(L / r)] : [Math.round(L * r), L];
}
function syncFrameUI() {
  const F = state.frame;
  $('ex-ratio').value = F.ratio;
  $('ex-orient').classList.toggle('hidden', ['full', 'custom', '1:1'].includes(F.ratio));
  $('ex-orient').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.o === F.orient));
  $('ex-custom').classList.toggle('hidden', F.ratio !== 'custom');
  $('ex-noframe').classList.toggle('hidden', F.ratio === 'full');
  $('ex-cw').value = F.cw; $('ex-ch').value = F.ch;
  updateFrame();
}
function updateFrame() {
  const el = $('frame');
  if (!el || !state.maps.a) return;
  const open = !$('export').classList.contains('hidden');
  el.classList.toggle('hidden', !open);
  if (!open) return;
  const f = frameRect(), [w, h] = outSize();
  Object.assign(el.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
  el.classList.toggle('full', state.frame.ratio === 'full');
  $('frame-label').textContent = `${w} × ${h} px`;
}

/* ---------- saved windows: the framed place, reusable for any drawing */
function camera() {
  const m = state.maps.a, c = m.getCenter();
  return { center: [c.lng, c.lat], z1000: m.getZoom() + Math.log2(1000 / frameRect().w), bearing: m.getBearing() };
}
function saveWindow() {
  const name = $('ex-wname').value.trim() || `Window ${loadWindows().length + 1}`;
  const F = state.frame, w = loadWindows().filter(x => x.name !== name);
  w.push({ name, ...camera(), ratio: F.ratio, orient: F.orient, cw: F.cw, ch: F.ch });
  saveWindows(w);
  $('ex-wname').value = '';
  renderWindows();
}
function applyWindow(w) {
  Object.assign(state.frame, { ratio: w.ratio, orient: w.orient, cw: w.cw, ch: w.ch });
  syncFrameUI();
  state.maps.a.jumpTo({ center: w.center, bearing: w.bearing, zoom: w.z1000 + Math.log2(frameRect().w / 1000) });
}
function renderWindows() {
  const w = loadWindows();
  $('ex-windows').innerHTML = w.length ? w.map((x, i) => `<div class="win"><button data-apply="${i}" title="Move the map to this window">${x.name}</button>
    <span class="muted small">${x.ratio === 'custom' ? `${x.cw}:${x.ch}` : x.ratio === 'full' ? 'whole view' : x.ratio + (x.ratio === '1:1' ? '' : ' ' + x.orient)}</span>
    <button data-del="${i}" class="x" title="Delete">×</button></div>`).join('') : '<p class="muted small">None yet. Frame a place, name it and save; then apply it to any other drawing.</p>';
  $('ex-windows').onclick = e => {
    const a = e.target.dataset.apply, d = e.target.dataset.del;
    if (a !== undefined) applyWindow(w[+a]);
    if (d !== undefined) { w.splice(+d, 1); saveWindows(w); renderWindows(); }
  };
}

/* ---------- off-screen rendering */
const once = (m, ev, ms = 45000) => new Promise(res => { const t = setTimeout(res, ms); m.once(ev, () => { clearTimeout(t); res(); }); });
// wait until every tile of the new view has loaded and drawn (two quiet checks in a row)
async function settled(m, ms = 60000) {
  const t0 = Date.now();
  let quiet = 0;
  while (quiet < 2 && Date.now() - t0 < ms) {
    m.triggerRepaint();
    await new Promise(r => setTimeout(r, 400));
    quiet = m.loaded() && m.areTilesLoaded() ? quiet + 1 : 0;
  }
  await new Promise(r => { m.once('render', r); m.triggerRepaint(); setTimeout(r, 1000); });
}
async function renderView(view, pxW, pxH, cam) {
  const pr = 2, div = document.createElement('div');
  div.style.cssText = `position:fixed;left:-20000px;top:0;width:${pxW / pr}px;height:${pxH / pr}px`;
  document.body.appendChild(div);
  const m = new maplibregl.Map({ container: div, style: baseStyle(), center: cam.center, bearing: cam.bearing, zoom: cam.z1000 + Math.log2(pxW / pr / 1000),
    pixelRatio: pr, maxCanvasSize: [8192, 8192], preserveDrawingBuffer: true, interactive: false, attributionControl: false, fadeDuration: 0, maxZoom: 22 });
  try {
    await once(m, 'load');
    // a slow (or background) tab may need longer: wait until the style is really there
    for (let i = 0; i < 600 && !m.isStyleLoaded(); i++) await new Promise(r => setTimeout(r, 300));
    if (!m.isStyleLoaded()) throw new Error('the map did not finish loading');
    m._ready = true;
    applyToMap(m, view);
    await settled(m);
    const c = document.createElement('canvas');
    c.width = pxW; c.height = pxH;
    c.getContext('2d').drawImage(m.getCanvas(), 0, 0, pxW, pxH);
    return { canvas: c, mpp: mPerPx(cam.center[1], m.getZoom()) / pr };
  } finally { m.remove(); div.remove(); }
}

function viewTitle() {
  const p = photoFor(state.year).year, theme = themeObj().title + (state.theme === 'nb' && state.showHolc ? ' · 1939 HOLC' : '');
  const t = v => v === 'satellite' ? `Aerial photo ${p}` : v === 'lots' ? 'Lots by use' : theme + (usesTime() ? ` · ${state.year}` : '');
  return state.compare === 'single' ? t(state.view) : `${t('satellite')} | ${t(paneB())}`;
}

// row = a legend row to highlight (as when hovering it)
async function addView(row = null, btn = $('export-add')) {
  const H0 = state.hover, label0 = btn.textContent;
  btn.disabled = true; btn.textContent = 'Rendering…';
  try {
    if (row) state.hover = row;
    const [W, H] = outSize(), cam = camera(), out = document.createElement('canvas');
    out.width = W; out.height = H;
    const g = out.getContext('2d');
    let mpp;
    if (state.compare === 'single') { const r = await renderView(state.view, W, H, cam); g.drawImage(r.canvas, 0, 0); mpp = r.mpp; }
    else if (state.compare === 'side') {
      const half = Math.round(W / 2), a = await renderView('satellite', half, H, cam), b = await renderView(paneB(), W - half, H, cam);
      g.drawImage(a.canvas, 0, 0); g.drawImage(b.canvas, half, 0); mpp = a.mpp;
      g.fillStyle = '#fff'; g.fillRect(half - 2, 0, 4, H);
    } else {
      const a = await renderView('satellite', W, H, cam), b = await renderView(paneB(), W, H, cam), f = frameRect();
      const x = Math.round(Math.max(0, Math.min(1, ((state.swipe || 0.5) * $('maps').clientWidth - f.x) / f.w)) * W);
      g.drawImage(a.canvas, 0, 0); g.drawImage(b.canvas, x, 0, W - x, H, x, 0, W - x, H); mpp = a.mpp;
      g.fillStyle = '#fff'; g.fillRect(x - 2, 0, 4, H);
    }
    if (state.frame.extras) drawExtras(g, W, H, mpp, row);
    await addExportItem(viewTitle() + (row ? ` · ${rowHead(row.l)}` : ''), out);
  } catch (e) {
    console.error(e);
    note('This view could not be rendered (' + e.message + ').');
  } finally { state.hover = H0; btn.disabled = false; btn.textContent = label0; }
}

// title, legend and scale bar drawn into the image, sized to its resolution
// hl: the highlighted legend row; the other rows are drawn grey, as on the map
function drawExtras(g, W, H, mpp, hl) {
  const u = Math.max(W, H) / 1600, pad = 14 * u, box = (x, y, w, h) => { g.fillStyle = 'rgba(255,255,255,.93)'; g.fillRect(x, y, w, h); };
  g.textBaseline = 'middle';
  const title = `${state.cfg.title} — ${viewTitle()}${hl ? ` · ${rowHead(hl.l)}` : ''}`;
  g.font = `600 ${20 * u}px "Source Serif 4", Georgia, serif`;
  box(pad, pad, g.measureText(title).width + 2 * pad, 40 * u);
  g.fillStyle = '#1d1d1f'; g.fillText(title, 2 * pad, pad + 20 * u);
  const m = state.legend;
  if (m && m.rows.length) {
    const rows = m.rows.filter(r => !state.hidden.has(r.l)), rh = 20 * u;
    g.font = `${13 * u}px Inter, sans-serif`;
    const w = Math.max(...rows.map(r => g.measureText(r.l).width)) + 50 * u, h = (rows.length + 1) * rh + pad, y0 = pad + 52 * u;
    box(pad, y0, w, h);
    g.fillStyle = '#6b6b70'; g.font = `600 ${11.5 * u}px Inter, sans-serif`; g.fillText(m.title.toUpperCase(), 2 * pad, y0 + rh * 0.7);
    rows.forEach((r, i) => {
      const y = y0 + (i + 1.2) * rh + rh / 2;
      const dim = hl && r.t && r.l !== hl.l;
      g.font = `${r.kind === 'head' || (hl && r.l === hl.l) ? '600 ' : ''}${13 * u}px Inter, sans-serif`;
      if (r.kind !== 'head') { g.fillStyle = dim ? '#dcdad5' : r.c; r.kind === 'line' ? g.fillRect(2 * pad, y - 2.5 * u, 16 * u, 5 * u) : g.fillRect(2 * pad, y - 7 * u, 16 * u, 14 * u); }
      g.fillStyle = dim ? '#a9a7a2' : '#1d1d1f'; g.fillText(r.l, 2 * pad + (r.kind === 'head' ? 0 : 26 * u), y);
    });
  }
  const nice = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(v => v / mpp > 120 * u) || 5000, bw = nice / mpp, by = H - pad - 16 * u;
  g.font = `${13 * u}px Inter, sans-serif`;
  box(pad, by - 12 * u, bw + 90 * u, 30 * u);
  g.fillStyle = '#1d1d1f'; g.fillRect(2 * pad, by, bw, 5 * u);
  g.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, 2 * pad + bw + 10 * u, by + 3 * u);
  const src = 'Sources: LA County, SCAG, US Census, OpenStreetMap, UCSB Library, Esri';
  g.font = `${11 * u}px Inter, sans-serif`;
  const sw = g.measureText(src).width;
  box(W - sw - 3 * pad, H - pad - 26 * u, sw + 2 * pad, 26 * u);
  g.fillStyle = '#6b6b70'; g.fillText(src, W - sw - 2 * pad, H - pad - 13 * u);
}

/* ---------- time series: the framed view at several years, laid out in a row (or column / grid) */
const yearSet = s => s === 'census' ? CENSUS : s === 'ms' ? MILESTONES.map(m => m[0]) : state.timeline.map(t => t.year);
function seriesYears() {
  const typed = $('ex-years').value.match(/\d{4}/g);
  const ys = typed ? typed.map(Number) : yearSet(state.theme === 'ethnicity' ? 'census' : 'photo');
  return [...new Set(ys)].filter(y => y >= state.yearMin && y <= state.yearMax).sort((a, b) => a - b);
}
// one image of several drawings side by side; frames = [{ head, sub, set() }] in order
async function addSeries(frames, name, btn, busy, layout) {
  const Y0 = state.year, H0 = state.hover, view = state.compare === 'single' ? state.view : 'satellite';
  btn.disabled = true;
  const label0 = btn.textContent;
  try {
    const n = frames.length, cols = layout === 'row' ? n : layout === 'col' ? 1 : Math.min(4, n), rows = Math.ceil(n / cols);
    const r = frameAspect(), pw = Math.round(Math.min(1600, Math.max(900, state.frame.size / 3))), ph = Math.round(pw / r), cam = camera();
    const u = pw / 1000, gap = Math.round(24 * u), lab = Math.round(70 * u), head = Math.round(90 * u), legW = Math.round(360 * u);
    const out = document.createElement('canvas');
    out.width = cols * pw + (cols + 1) * gap + legW; out.height = head + rows * (ph + lab + gap) + gap;
    const g = out.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
    let mpp, legend;
    for (let i = 0; i < n; i++) {
      btn.textContent = `${busy} ${i + 1}/${n}…`;
      frames[i].set();
      legend = state.legend;
      const sub = frames[i].sub ? frames[i].sub() : '';
      const res = await renderView(view, pw, ph, cam);
      mpp = res.mpp;
      const x = gap + (i % cols) * (pw + gap), y = head + Math.floor(i / cols) * (ph + lab + gap);
      g.drawImage(res.canvas, x, y);
      g.strokeStyle = '#d6d3cc'; g.lineWidth = Math.max(1, u); g.strokeRect(x, y, pw, ph);
      g.textBaseline = 'middle'; g.fillStyle = '#1d1d1f'; g.font = `600 ${34 * u}px "Source Serif 4", Georgia, serif`;
      g.fillText(fitText(g, frames[i].head, pw), x, y + ph + 26 * u);
      g.fillStyle = '#6b6b70'; g.font = `${17 * u}px Inter, sans-serif`;
      g.fillText(fitText(g, sub, pw), x, y + ph + 54 * u);
    }
    const theme = themeObj().title + (state.theme === 'fn' ? ` · ${state.fnSel === 'all' ? 'all functions' : FN[state.fnSel][1]}` : '');
    const title = `${state.cfg.title} — ${view === 'map' ? theme : view === 'satellite' ? 'Aerial photos' + (ovOf('satellite') > 0 ? ` + ${theme}` : '') : 'Lots'} · ${name}`;
    g.textBaseline = 'middle'; g.fillStyle = '#1d1d1f'; g.font = `600 ${38 * u}px "Source Serif 4", Georgia, serif`;
    g.fillText(title, gap, head / 2);
    const lx = out.width - legW;
    if (legend && legend.rows.length) drawLegend(g, lx, head, legW - gap, u, { ...legend, title: legend.title.split(' · ')[0] });
    // scale bar under the legend
    const nice = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(v => v / mpp > 120 * u) || 5000, bw = nice / mpp, by = out.height - gap - 20 * u;
    g.fillStyle = '#1d1d1f'; g.fillRect(lx, by, bw, 6 * u);
    g.font = `${16 * u}px Inter, sans-serif`; g.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, lx + bw + 10 * u, by + 3 * u);
    await addExportItem(title.split(' — ')[1], out);
  } catch (e) {
    console.error(e);
    note('The series could not be rendered (' + e.message + ').');
  } finally {
    state.hover = H0;
    setYear(Y0);
    btn.disabled = false; btn.textContent = label0;
  }
}
function addYearSeries() {
  const years = seriesYears();
  if (!years.length) return note('Type some years first, e.g. 1928, 1947, 1965.');
  return addSeries(years.map(y => ({ head: String(y), set: () => setYear(y), sub: () => $('time-source').textContent })),
    `${years[0]}–${years.at(-1)} (${years.length} years)`, $('export-series'), 'Rendering year', $('ex-layout').value);
}

/* ---------- legend rows (e.g. infrastructure periods): one drawing per row, highlighted as when hovering it */
const liveRows = () => (state.legend ? state.legend.rows : []).filter(r => r.t && !state.hidden.has(r.l));
const rowHead = l => l.split(':')[0];
const rowSub = l => l.includes(':') ? l.split(':').slice(1).join(':').trim() : '';
function renderRowPicker() {
  const sel = $('ex-row');
  if (!sel) return;
  const rows = liveRows(), cur = sel.selectedOptions[0] && sel.selectedOptions[0].textContent;
  sel.innerHTML = rows.map((r, i) => `<option value="${i}">${r.l}</option>`).join('');
  sel.value = String(Math.max(0, rows.findIndex(r => r.l === cur)));
  $('ex-rows').classList.toggle('hidden', !rows.length);
}
const pickedRow = () => liveRows()[+$('ex-row').value] || null;
async function addRowViews() {
  const rows = liveRows(), btn = $('export-rows-each'), H0 = state.hover, label0 = btn.textContent;
  btn.disabled = true;
  try {
    for (let i = 0; i < rows.length; i++) { btn.textContent = `Rendering ${i + 1}/${rows.length}…`; await addView(rows[i]); }
  } finally { state.hover = H0; applyMaps(); btn.disabled = false; btn.textContent = label0; }
}
function addRowSeries() {
  const rows = liveRows();
  return addSeries(rows.map(r => ({ head: rowHead(r.l), sub: () => rowSub(r.l), set: () => { state.hover = r; } })),
    `${state.legend.title.split(' · ')[0]}, each highlighted (${rows.length})`, $('export-rows-series'), 'Rendering', $('ex-row-layout').value);
}
function fitText(g, s, w) { while (s.length > 4 && g.measureText(s).width > w) s = s.slice(0, -2); return s; }
function drawLegend(g, x, y, w, u, m) {
  const rows = m.rows.filter(r => !state.hidden.has(r.l)), rh = 26 * u;
  g.textBaseline = 'middle';
  g.fillStyle = '#6b6b70'; g.font = `600 ${15 * u}px Inter, sans-serif`; g.fillText(fitText(g, m.title.toUpperCase(), w), x, y + rh / 2);
  rows.forEach((r, i) => {
    const yy = y + (i + 1.4) * rh;
    g.font = `${r.kind === 'head' ? '600 ' : ''}${16 * u}px Inter, sans-serif`;
    if (r.kind !== 'head') { g.fillStyle = r.c; r.kind === 'line' ? g.fillRect(x, yy - 3 * u, 20 * u, 6 * u) : g.fillRect(x, yy - 9 * u, 20 * u, 18 * u); }
    g.fillStyle = '#1d1d1f'; g.fillText(fitText(g, r.l, w - 30 * u), x + (r.kind === 'head' ? 0 : 30 * u), yy);
  });
}

/* the whole timeline of one lot as one sheet: a cut-out per photo year with its use, and the infrastructure built nearby
 * since the previous photo. lot = { name, sub: [..], geometry, h } */
async function exportLotTimeline(lot, layout) {
  const n = state.timeline.length, cols = layout === 'row' ? n : layout === 'col' ? 1 : Math.min(4, n), rows = Math.ceil(n / cols);
  const near = nearbyInfra(lot.geometry, 600);
  const built = state.timeline.map((t, i) => near.filter(x => x.year <= t.year && x.year > (i ? state.timeline[i - 1].year : -1e9)));
  const cw = 600, ch = 440, line = 30, lab = 84 + Math.max(...built.map(b => b.length)) * line, gap = 24, head = 110;
  const out = document.createElement('canvas');
  out.width = cols * cw + (cols + 1) * gap; out.height = head + rows * (ch + lab + gap);
  const g = out.getContext('2d'), W = out.width - 2 * gap;
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
  g.textBaseline = 'middle'; g.fillStyle = '#1d1d1f'; g.font = '600 36px "Source Serif 4", Georgia, serif';
  g.fillText(fitText(g, `${lot.name} — timeline`, W), gap, 40);
  g.font = '22px Inter, sans-serif'; g.fillStyle = '#6b6b70';
  g.fillText(fitText(g, lot.sub.filter(Boolean).join(' · '), W), gap, 84);
  for (let i = 0; i < n; i++) {
    const t = state.timeline[i], c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    await drawLotCrop(c, lot.geometry, t);
    const x = gap + (i % cols) * (cw + gap), y = head + Math.floor(i / cols) * (ch + lab + gap);
    g.drawImage(c, x, y);
    const code = (lot.h || '').slice(i * 2, i * 2 + 2), hc = HCODE[code[0]] || HCODE['?'], ev = EVID[code[1]] || EVID.g;
    g.fillStyle = '#1d1d1f'; g.font = '600 28px Inter, sans-serif'; g.fillText(String(t.year), x, y + ch + 24);
    g.fillStyle = hc[1]; g.fillRect(x, y + ch + 46, 24, 24);
    g.fillStyle = '#1d1d1f'; g.font = '24px Inter, sans-serif'; g.fillText(`${hc[0]}  ·  ${ev[0]}`, x + 34, y + ch + 58);
    built[i].forEach((b, k) => {
      const yy = y + ch + 94 + k * line;
      g.fillStyle = PERIODS[Math.max(0, periodOf(b.year))].color; g.beginPath(); g.arc(x + 12, yy, 7, 0, 7); g.fill();
      g.fillStyle = '#6b6b70'; g.font = '20px Inter, sans-serif'; g.fillText(fitText(g, `${b.year} ${b.short || b.name} built nearby`, cw - 34), x + 34, yy);
    });
  }
  await addExportItem(`Lot timeline — ${lot.name}`, out);
  toggleExport(true);
}

/* ---------- the drawings to download */
async function addExportItem(title, canvas) {
  try {
    const blob = await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('empty')), 'image/png'));
    state.exports.push({ title, blob, url: URL.createObjectURL(blob), w: canvas.width, h: canvas.height, on: true });
  } catch (e) { return note('This image could not be captured (a photo server blocked it). Try another year or view.'); }
  renderExports();
  $('export-toggle').classList.add('pulse');
  setTimeout(() => $('export-toggle').classList.remove('pulse'), 700);
}
function note(msg) { const el = $('export-msg'); el.textContent = msg; el.classList.remove('hidden'); setTimeout(() => el.classList.add('hidden'), 6000); }
const fileName = t => t.replace(/[\\/:*?"<>|·]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90);
function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const ticked = () => state.exports.filter(x => x.on);
function syncDownload() {
  const n = ticked().length;
  $('export-count').textContent = state.exports.length;
  $('export-zip').disabled = !n;
  $('export-zip').textContent = !n ? 'Download' : n === 1 ? 'Download 1 drawing (.png)' : `Download ${n} drawings (.zip)`;
  $('export-clear').classList.toggle('hidden', !state.exports.length);
}
function renderExports() {
  const list = $('export-list'), esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  list.innerHTML = state.exports.length ? state.exports.map((x, i) => `<div class="export-item${x.on ? '' : ' off'}">
    <a href="${x.url}" target="_blank" title="Open full size"><img src="${x.url}" alt="${esc(x.title)}"></a>
    <label title="Include in the download"><input type="checkbox" data-on="${i}" ${x.on ? 'checked' : ''}></label>
    <input class="name" value="${esc(x.title)}" data-i="${i}" aria-label="File name">
    <span class="muted small">${x.w} × ${x.h} px</span>
    <span class="item-btns"><button class="btn-small" data-save="${i}" title="Download only this drawing">Download</button><button class="btn-small" data-del="${i}" title="Remove from the list">Remove</button></span></div>`).join('')
    : '<p class="muted small">Nothing yet. Every drawing you add with a <b>+</b> button appears here, and the Download button above saves the ticked ones.</p>';
  list.querySelectorAll('.name').forEach(el => el.onchange = () => { state.exports[+el.dataset.i].title = el.value; });
  list.querySelectorAll('[data-on]').forEach(el => el.onchange = () => { state.exports[+el.dataset.on].on = el.checked; el.closest('.export-item').classList.toggle('off', !el.checked); syncDownload(); });
  list.querySelectorAll('[data-save]').forEach(b => b.onclick = () => { const x = state.exports[+b.dataset.save]; saveFile(x.blob, fileName(x.title) + '.png'); });
  list.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { URL.revokeObjectURL(state.exports[+b.dataset.del].url); state.exports.splice(+b.dataset.del, 1); renderExports(); });
  syncDownload();
}
async function exportZip() {
  const items = ticked();
  if (items.length === 1) return saveFile(items[0].blob, fileName(items[0].title) + '.png');
  const zip = new JSZip();
  items.forEach((x, i) => zip.file(`${String(i + 1).padStart(2, '0')} ${fileName(x.title)}.png`, x.blob));
  saveFile(await zip.generateAsync({ type: 'blob' }), `${state.cfg.id || 'study'}-export-${new Date().toISOString().slice(0, 10)}.zip`);
}
