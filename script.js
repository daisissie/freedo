const config = [
  { key: 'total', label: '房间整体面积', min: 40, max: 220, step: 1, value: 120, unit: 'm²' },
  { key: 'living', label: '客厅面积', min: 10, max: 90, step: 1, value: 30, unit: 'm²' },
  { key: 'kitchen', label: '厨房面积', min: 4, max: 40, step: 1, value: 14, unit: 'm²' },
  { key: 'bedroom', label: '卧室面积', min: 8, max: 80, step: 1, value: 22, unit: 'm²' },
  { key: 'bathroom', label: '卫生间面积', min: 3, max: 20, step: 1, value: 8, unit: 'm²' }
];

const values = Object.fromEntries(config.map((item) => [item.key, item.value]));
const controlsEl = document.getElementById('controls');
const sliderTemplate = document.getElementById('sliderTemplate');
const modelStage = document.getElementById('modelStage');
const totalScoreEl = document.getElementById('totalScore');
const scoreLevelEl = document.getElementById('scoreLevel');
const analysisEl = document.getElementById('analysis');

buildControls();
renderAll();

function buildControls() {
  config.forEach((item, index) => {
    const clone = sliderTemplate.content.cloneNode(true);
    const row = clone.querySelector('.slider-row');
    const name = clone.querySelector('.slider-name');
    const value = clone.querySelector('.slider-value');
    const input = clone.querySelector('.slider-input');

    name.textContent = item.label;
    value.textContent = `${item.value} ${item.unit}`;

    input.min = String(item.min);
    input.max = String(item.max);
    input.step = String(item.step);
    input.value = String(item.value);
    input.setAttribute('data-key', item.key);

    row.style.animationDelay = `${index * 0.08}s`;

    input.addEventListener('input', (event) => {
      const next = Number(event.target.value);
      values[item.key] = next;
      value.textContent = `${next} ${item.unit}`;
      renderAll();
    });

    controlsEl.appendChild(clone);
  });
}

function renderAll() {
  const adjusted = getAdjustedRooms();
  renderModel(adjusted);

  const score = computeScore(adjusted);
  totalScoreEl.textContent = String(score.total);
  scoreLevelEl.textContent = score.level;

  renderAnalysis(adjusted, score);
}

function getAdjustedRooms() {
  const roomKeys = ['living', 'kitchen', 'bedroom', 'bathroom'];
  const roomSum = roomKeys.reduce((sum, key) => sum + values[key], 0);
  const targetTotal = values.total;

  if (roomSum <= targetTotal) {
    return {
      living: values.living,
      kitchen: values.kitchen,
      bedroom: values.bedroom,
      bathroom: values.bathroom,
      total: targetTotal,
      spare: Number((targetTotal - roomSum).toFixed(1))
    };
  }

  const scale = targetTotal / roomSum;

  return {
    living: roundArea(values.living * scale),
    kitchen: roundArea(values.kitchen * scale),
    bedroom: roundArea(values.bedroom * scale),
    bathroom: roundArea(values.bathroom * scale),
    total: targetTotal,
    spare: 0
  };
}

function roundArea(num) {
  return Number(num.toFixed(1));
}

function renderModel(data) {
  const stageRect = modelStage.getBoundingClientRect();
  const widthBase = Math.max(280, stageRect.width - 40);
  const heightBase = Math.max(240, stageRect.height - 40);

  const side = Math.sqrt(data.total) * 23;
  const boxWidth = Math.min(widthBase, side * 1.15);
  const boxHeight = Math.min(heightBase, side * 0.9);

  const totalRoom = data.living + data.kitchen + data.bedroom + data.bathroom;
  const safeRoomTotal = Math.max(totalRoom, 1);

  const leftColRatio = (data.living + data.bedroom) / safeRoomTotal;
  const leftColWidth = boxWidth * clamp(leftColRatio, 0.4, 0.72);
  const rightColWidth = boxWidth - leftColWidth;

  const livingHeight = (data.living / Math.max(data.living + data.bedroom, 1)) * boxHeight;
  const bedroomHeight = boxHeight - livingHeight;

  const kitchenHeight = (data.kitchen / Math.max(data.kitchen + data.bathroom, 1)) * boxHeight;
  const bathroomHeight = boxHeight - kitchenHeight;

  const rooms = [
    {
      key: 'living',
      label: '客厅',
      color: 'var(--living)',
      x: 0,
      y: 0,
      w: leftColWidth,
      h: livingHeight,
      area: data.living
    },
    {
      key: 'bedroom',
      label: '卧室',
      color: 'var(--bedroom)',
      x: 0,
      y: livingHeight,
      w: leftColWidth,
      h: bedroomHeight,
      area: data.bedroom
    },
    {
      key: 'kitchen',
      label: '厨房',
      color: 'var(--kitchen)',
      x: leftColWidth,
      y: 0,
      w: rightColWidth,
      h: kitchenHeight,
      area: data.kitchen
    },
    {
      key: 'bathroom',
      label: '卫生间',
      color: 'var(--bathroom)',
      x: leftColWidth,
      y: kitchenHeight,
      w: rightColWidth,
      h: bathroomHeight,
      area: data.bathroom
    }
  ];

  modelStage.innerHTML = '';

  const box = document.createElement('div');
  box.className = 'layout-box';
  box.style.width = `${boxWidth}px`;
  box.style.height = `${boxHeight}px`;

  rooms.forEach((room) => {
    const roomEl = document.createElement('div');
    roomEl.className = 'room';
    roomEl.style.left = `${room.x}px`;
    roomEl.style.top = `${room.y}px`;
    roomEl.style.width = `${Math.max(room.w, 48)}px`;
    roomEl.style.height = `${Math.max(room.h, 44)}px`;
    roomEl.style.background = `linear-gradient(145deg, ${room.color}, rgba(23,34,41,0.5))`;

    roomEl.innerHTML = `<span>${room.label}</span><small>${room.area}m²</small>`;
    box.appendChild(roomEl);
  });

  modelStage.appendChild(box);
}

function computeScore(data) {
  const roomTotal = data.living + data.kitchen + data.bedroom + data.bathroom;
  const utilization = roomTotal / data.total;
  const scoreUsage = clamp(100 - Math.abs(utilization - 0.92) * 170, 48, 100);

  const ratios = {
    living: data.living / roomTotal,
    kitchen: data.kitchen / roomTotal,
    bedroom: data.bedroom / roomTotal,
    bathroom: data.bathroom / roomTotal
  };

  const targets = {
    living: 0.34,
    kitchen: 0.16,
    bedroom: 0.34,
    bathroom: 0.12
  };

  const balancePenalty =
    Math.abs(ratios.living - targets.living) +
    Math.abs(ratios.kitchen - targets.kitchen) +
    Math.abs(ratios.bedroom - targets.bedroom) +
    Math.abs(ratios.bathroom - targets.bathroom);

  const scoreBalance = clamp(100 - balancePenalty * 220, 42, 100);

  const minPass =
    Number(data.living >= 16) +
    Number(data.kitchen >= 7) +
    Number(data.bedroom >= 12) +
    Number(data.bathroom >= 4);
  const scoreBaseline = 55 + minPass * 11.25;

  const total = Math.round(scoreUsage * 0.35 + scoreBalance * 0.4 + scoreBaseline * 0.25);

  let level = '可优化';
  if (total >= 85) {
    level = '优秀配置';
  } else if (total >= 70) {
    level = '均衡良好';
  }

  return {
    total,
    level,
    utilization: Math.round(utilization * 100),
    ratios
  };
}

function renderAnalysis(data, score) {
  const roomTotal = data.living + data.kitchen + data.bedroom + data.bathroom;
  const lines = [];

  lines.push(`<p><strong>面积利用率：</strong>${score.utilization}%（房间总面积 ${roomTotal.toFixed(1)}m² / 总面积 ${data.total}m²）</p>`);

  if (data.spare > 0) {
    lines.push(`<p><strong>剩余可规划面积：</strong>${data.spare}m²，可考虑玄关、收纳或走廊优化。</p>`);
  } else {
    lines.push('<p><strong>当前状态：</strong>各房间面积已贴合总面积，空间分配较紧凑。</p>');
  }

  const maxRoom = [
    { name: '客厅', value: data.living },
    { name: '厨房', value: data.kitchen },
    { name: '卧室', value: data.bedroom },
    { name: '卫生间', value: data.bathroom }
  ].sort((a, b) => b.value - a.value)[0];

  lines.push(`<p><strong>主导空间：</strong>${maxRoom.name}占比最高，建议确保动线不被压缩。</p>`);

  if (score.total < 70) {
    lines.push('<p><strong>建议：</strong>优先提升客厅或卧室面积，并将厨房维持在总面积的 12%-20%。</p>');
  } else if (score.total < 85) {
    lines.push('<p><strong>建议：</strong>当前均衡度不错，可微调卫生间与厨房比重来拉升总分。</p>');
  } else {
    lines.push('<p><strong>建议：</strong>户型结构较优，后续可根据采光和储物需求做功能细化。</p>');
  }

  analysisEl.innerHTML = lines.join('');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

window.addEventListener('resize', renderAll);
