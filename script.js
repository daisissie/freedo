const STORAGE_VALUES_KEY = 'freedo_ui_values_v1';
const API_BASE =
  window.location.port === '5000' &&
  (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
    ? ''
    : 'http://127.0.0.1:5000';

const config = [
  { key: 'total',   label: 'A_total',   min: 0, max: 220, step: 1, value: 0 },
  { key: 'living',  label: 'A_living',  min: 0, max: 90,  step: 1, value: 0 },
  { key: 'kitchen', label: 'A_kitchen', min: 0, max: 40,  step: 1, value: 0 },
  { key: 'bed1',    label: 'A_bed1',    min: 0, max: 80,  step: 1, value: 0 },
  { key: 'bath',    label: 'A_bath',    min: 0, max: 20,  step: 1, value: 0 },
];

// Room colours matching styles.css vars (warm palette)
const CURVE_STYLES = {
  boundary: { fill: 'rgba(31,111,105,0.05)', stroke: 'rgba(31,111,105,0.45)', dash: [6,3], width: 1.5 },
  room:     { fill: 'rgba(217,119,50,0.10)', stroke: 'rgba(217,119,50,0.7)',  dash: [],    width: 1.2 },
};

const values = Object.fromEntries(config.map(i => [i.key, i.value]));
const controlRefs = {};

const controlsEl     = document.getElementById('controls');
const sliderTemplate = document.getElementById('sliderTemplate');
const syncGhBtn      = document.getElementById('syncGhBtn');
const clearBtn       = document.getElementById('clearBtn');
const syncGhStatus   = document.getElementById('syncGhStatus');
const totalScoreEl   = document.getElementById('totalScore');
const scoreLevelEl   = document.getElementById('scoreLevel');
const analysisEl     = document.getElementById('analysis');
const modelStatusEl  = document.getElementById('modelStatus');
const statusDot      = document.getElementById('statusDot');

// ── Canvas ────────────────────────────────────────────────────────────────────
let canvas, ctx;

function initCanvas() {
  const stage = document.getElementById('modelStage');
  canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:1;';
  stage.appendChild(canvas);
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', () => { resizeCanvas(); drawCurves(); });
}

function resizeCanvas() {
  const stage = document.getElementById('modelStage');
  const r = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width  = Math.max(200, r.width)  * dpr;
  canvas.height = Math.max(200, r.height) * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ── Draw ──────────────────────────────────────────────────────────────────────
let currentCurves = [];

function drawCurves() {
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width  / dpr;
  const H = canvas.height / dpr;
  ctx.clearRect(0, 0, W, H);

  if (!currentCurves.length) {
    ctx.fillStyle = 'rgba(23,34,41,0.18)';
    ctx.font = '13px "DM Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('— 请填写参数后点击 Submit —', W / 2, H / 2);
    return;
  }

  // bounding box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  currentCurves.forEach(c => {
    (c.pts || c).forEach(([x, y]) => {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    });
  });

  const PAD = 56;
  const scale = Math.min(
    (W - PAD * 2) / ((maxX - minX) || 1),
    (H - PAD * 2) / ((maxY - minY) || 1)
  );
  const offX = PAD + ((W - PAD * 2) - (maxX - minX) * scale) / 2;
  const offY = PAD + ((H - PAD * 2) - (maxY - minY) * scale) / 2;

  const tx = x => offX + (x - minX) * scale;
  const ty = y => H - (offY + (y - minY) * scale);

  // draw boundary first, then rooms
  const sorted = [
    ...currentCurves.filter(c => c.type === 'boundary'),
    ...currentCurves.filter(c => c.type !== 'boundary'),
  ];

  sorted.forEach(c => {
    const pts   = c.pts || c;
    const style = CURVE_STYLES[c.type] || CURVE_STYLES.room;
    const label = c.label || '';

    ctx.beginPath();
    pts.forEach(([x, y], j) => j === 0 ? ctx.moveTo(tx(x), ty(y)) : ctx.lineTo(tx(x), ty(y)));
    ctx.closePath();

    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth   = style.width;
    ctx.setLineDash(style.dash);
    ctx.stroke();
    ctx.setLineDash([]);

    // label
    if (label && pts.length > 2) {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const fs = Math.max(10, Math.min(13, scale * 1.2));
      ctx.font = 'bold ' + fs + 'px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(label).width;

      // pill background
      ctx.fillStyle = c.type === 'boundary'
        ? 'rgba(31,111,105,0.08)'
        : 'rgba(255,255,255,0.72)';
      roundRect(ctx, tx(cx) - tw/2 - 5, ty(cy) - fs/2 - 4, tw + 10, fs + 8, 5);
      ctx.fill();

      ctx.fillStyle = c.type === 'boundary'
        ? 'rgba(31,111,105,0.7)'
        : 'rgba(23,34,41,0.75)';
      ctx.fillText(label, tx(cx), ty(cy));
    }
  });

  // dimension annotations on boundary
  const boundary = currentCurves.find(c => c.type === 'boundary');
  if (boundary) {
    const pts = boundary.pts || boundary;
    const bW = Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0]));
    const bH = Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1]));
    ctx.font = '10px "DM Mono", monospace';
    ctx.fillStyle = 'rgba(23,34,41,0.3)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(bW.toFixed(1) + ' m', tx(minX + bW / 2), ty(maxY) + 10);
    ctx.save();
    ctx.translate(tx(minX) - 14, ty(minY + bH / 2));
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'bottom';
    ctx.fillText(bH.toFixed(1) + ' m', 0, 0);
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ── Controls ──────────────────────────────────────────────────────────────────
function buildControls() {
  config.forEach((item, index) => {
    const clone = sliderTemplate.content.cloneNode(true);
    const row         = clone.querySelector('.slider-row');
    const name        = clone.querySelector('.slider-name');
    const numberInput = clone.querySelector('.slider-number');
    const input       = clone.querySelector('.slider-input');

    name.textContent      = item.label;
    numberInput.value     = String(values[item.key]);
    numberInput.step      = String(item.step);
    numberInput.min       = String(item.min);
    numberInput.max       = String(item.max);
    input.min             = String(item.min);
    input.max             = String(item.max);
    input.step            = String(item.step);
    input.value           = String(values[item.key]);
    controlRefs[item.key] = { input, numberInput, min: item.min, max: item.max };
    row.style.animationDelay = (index * 0.07) + 's';

    input.addEventListener('input',  e => setVal(item.key, Number(e.target.value)));
    input.addEventListener('change', e => setVal(item.key, Number(e.target.value)));
    numberInput.addEventListener('input',  e => { if (e.target.value !== '') setVal(item.key, Number(e.target.value)); });
    numberInput.addEventListener('change', e => {
      if (e.target.value === '') { e.target.value = String(values[item.key]); return; }
      setVal(item.key, Number(e.target.value));
    });
    numberInput.addEventListener('blur', () => { numberInput.value = String(values[item.key]); });
    controlsEl.appendChild(clone);
  });
}

function setVal(key, raw) {
  const ref = controlRefs[key];
  if (!ref || !Number.isFinite(raw)) return;
  const next = Math.min(ref.max, Math.max(ref.min, raw));
  values[key] = next;
  ref.input.value = String(next);
  ref.numberInput.value = String(next);
  saveSession();
  renderUI();
}

// ── Status dot ────────────────────────────────────────────────────────────────
function setDot(state) {
  if (!statusDot) return;
  statusDot.className = 'status-dot';
  if (state === 'active') statusDot.classList.add('is-active');
  else if (state === 'error') statusDot.classList.add('is-error');
}

// ── Submit ────────────────────────────────────────────────────────────────────
let inFlight = false;
let _title = '待提交', _detail = '请填写参数后点击 Submit';

async function submitToCompute() {
  if (inFlight) return;
  inFlight = true;
  _title  = '计算中';
  _detail = '正在生成布局...';
  setDot('active');
  if (syncGhStatus) syncGhStatus.textContent = '提交中...';
  renderUI();

  const payload = {
    A_total:   values.total,
    A_living:  values.living,
    A_kitchen: values.kitchen,
    A_bed1:    values.bed1,
    A_bath:    values.bath,
  };

  try {
    const res = await fetch(API_BASE + '/api/compute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '未知错误');

    currentCurves = data.curves || [];
    drawCurves();

    const warn = data.warning && data.warning !== 'OK' ? data.warning : '';
    _title  = '已生成';
    _detail = warn || (currentCurves.length + ' 个房间');
    setDot(warn ? 'error' : 'active');
    if (syncGhStatus) syncGhStatus.textContent = warn || ('完成 ✓  ' + new Date().toLocaleTimeString('zh-CN', {hour12:false}));
    if (modelStatusEl) modelStatusEl.textContent = currentCurves.length + ' objects';

  } catch (err) {
    _title  = '失败';
    _detail = err.message;
    setDot('error');
    if (syncGhStatus) syncGhStatus.textContent = '失败: ' + err.message;
  } finally {
    inFlight = false;
    renderUI();
  }
}

// ── Render UI ─────────────────────────────────────────────────────────────────
function renderUI() {
  if (totalScoreEl) totalScoreEl.textContent = _title;
  if (scoreLevelEl) scoreLevelEl.textContent = _detail;
  renderAnalysis();
}

function renderAnalysis() {
  if (!analysisEl) return;
  const roomSum  = values.living + values.kitchen + values.bed1 + values.bath;
  const total    = values.total;
  const util     = total > 0 && roomSum > 0 ? Math.round((roomSum / total) * 100) : 0;
  const spare    = Math.max(0, +(total - roomSum).toFixed(1));
  const overflow = roomSum > total && total > 0;

  const items = [];
  if (total    > 0) items.push('<p><strong>总面积</strong>'  + total          + ' m²</p>');
  if (total    > 0) items.push('<p><strong>利用率</strong>'  + util           + '%</p>');
  if (values.living  > 0) items.push('<p><strong>客厅</strong>'    + values.living  + ' m²</p>');
  if (values.kitchen > 0) items.push('<p><strong>厨房</strong>'    + values.kitchen + ' m²</p>');
  if (values.bed1    > 0) items.push('<p><strong>卧室</strong>'    + values.bed1    + ' m²</p>');
  if (values.bath    > 0) items.push('<p><strong>卫生间</strong>'  + values.bath    + ' m²</p>');

  if (overflow) {
    items.push('<p class="warn"><strong>⚠ 溢出</strong>超出 ' + (roomSum - total).toFixed(1) + ' m²</p>');
  } else if (spare > 0 && total > 0) {
    items.push('<p><strong>剩余</strong>' + spare + ' m²</p>');
  }

  analysisEl.innerHTML = items.length
    ? items.join('')
    : '<p style="color:rgba(23,34,41,0.3)">填写参数后将显示分析数据</p>';
}

// ── Session ───────────────────────────────────────────────────────────────────
function saveSession() {
  try { localStorage.setItem(STORAGE_VALUES_KEY, JSON.stringify(values)); } catch (_) {}
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(STORAGE_VALUES_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    config.forEach(item => {
      if (item.key in saved && Number.isFinite(Number(saved[item.key]))) {
        values[item.key] = Math.min(item.max, Math.max(item.min, Number(saved[item.key])));
      }
    });
  } catch (_) { localStorage.removeItem(STORAGE_VALUES_KEY); }
}

// ── Boot ──────────────────────────────────────────────────────────────────────
restoreSession();
buildControls();
initCanvas();
setDot('idle');
renderUI();

if (syncGhBtn) syncGhBtn.addEventListener('click', submitToCompute);
if (clearBtn) {
  clearBtn.addEventListener('click', () => {
    config.forEach(item => setVal(item.key, 0));
    currentCurves = [];
    drawCurves();
    _title  = '已清零';
    _detail = '请重新填写参数';
    setDot('idle');
    if (syncGhStatus) syncGhStatus.textContent = '已清零';
    if (modelStatusEl) modelStatusEl.textContent = '';
    localStorage.removeItem(STORAGE_VALUES_KEY);
    renderUI();
  });
}