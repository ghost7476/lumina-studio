/* ============================================================
   Lumina Studio — Web & PWA Photo Editor
   Pure client-side HTML5 Canvas engine (zero dependencies)
   ============================================================ */

import {
  detectFaces,
  applySkinMaskBeauty,
  applyFaceWarpWebGL,
  drawFaceLandmarksOverlay
} from './face-beauty.js';

const TOOL_META = {
  crop: { label: '裁切', icon: 'crop', badge: '裁切與旋轉' },
  filter: { label: '濾鏡', icon: 'photo_filter', badge: '濾鏡即時預覽' },
  adjust: { label: '調色', icon: 'tune', badge: '調色即時預覽' },
  beauty: { label: '美顏', icon: 'face_retouching_natural', badge: '美顏即時預覽' },
  overlay: { label: '文字/貼紙', icon: 'text_fields', badge: '拖曳文字或貼紙調整位置' },
  mosaic: { label: '馬賽克', icon: 'blur_on', badge: '在畫布塗抹馬賽克' },
  collage: { label: '拼圖', icon: 'dashboard', badge: '多圖拼圖模式' },
  social: { label: '社群配圖', icon: 'aspect_ratio', badge: '社群比例預覽' },
  batch: { label: '批次處理', icon: 'dynamic_feed', badge: '批次壓縮與浮水印' }
};

const THEME_META_COLOR = {
  'warm-light': '#8C4E3F',
  'clean-light': '#2563EB',
  'soft-dark': '#18191E',
  'warm-dark': '#1A1410'
};

const FILTERS = [
  { id: 'none', name: '原圖', css: '', swatch: 'linear-gradient(135deg,#e8c9b5,#b9846d,#594036)' },
  { id: 'warm-cream', name: '暖陽奶油', css: 'sepia(0.18) saturate(1.12) brightness(1.06) contrast(0.96)', swatch: 'linear-gradient(135deg,#fde4c8,#d99a77,#7c5442)' },
  { id: 'japanese', name: '日系清新', css: 'brightness(1.08) contrast(0.9) saturate(0.92) hue-rotate(-6deg)', swatch: 'linear-gradient(135deg,#d9ebe7,#a3c7c0,#5a7875)' },
  { id: 'soft-portrait', name: '柔光人像', css: 'brightness(1.06) contrast(0.92) saturate(1.06) sepia(0.08)', swatch: 'linear-gradient(135deg,#f8dfd6,#e2b0a2,#8b5e57)' },
  { id: 'vintage', name: '復古膠片', css: 'sepia(0.42) contrast(1.08) brightness(0.97) saturate(0.88)', swatch: 'linear-gradient(135deg,#d8be98,#9c714c,#423225)' },
  { id: 'mono', name: '黑白電影', css: 'grayscale(1) contrast(1.18) brightness(1.02)', swatch: 'linear-gradient(135deg,#e5e7eb,#737373,#171717)' },
  { id: 'cool-city', name: '冷調城市', css: 'contrast(1.1) saturate(0.9) hue-rotate(14deg) brightness(0.99)', swatch: 'linear-gradient(135deg,#cbd5e1,#64748b,#1e293b)' }
];

const STICKERS = ['✨', '🤍', '🌿', '☕', '📷', '🎀', '☀️', '⭐', '🌸', '🔥'];

const SOCIAL_PRESETS = [
  { id: 'none', name: '原始比例', ratio: null },
  { id: 'ig-post', name: 'IG 貼文 1:1', ratio: 1 },
  { id: 'ig-story', name: 'IG 限動 9:16', ratio: 9 / 16 },
  { id: 'threads', name: 'Threads 4:5', ratio: 4 / 5 },
  { id: 'yt-thumb', name: 'YT 縮圖 16:9', ratio: 16 / 9 }
];

const DEFAULT_PARAMS = () => ({
  beauty: {
    smooth: 35,
    whiten: 20,
    lift: 18,
    slim: 22,
    eye: 15,
    autoBlemish: false,
    manualSpot: false
  },
  filter: {
    id: 'none',
    intensity: 80
  },
  adjust: {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    exposure: 0,
    vignette: 0
  },
  crop: {
    ratio: 'free',
    rotate: 0,
    flipX: false
  },
  overlay: {
    items: []
  },
  mosaic: {
    brushSize: 32,
    blockSize: 16,
    strokes: []
  },
  social: {
    preset: 'none',
    bgColor: '#FFF8F5'
  },
  spots: []
});

const state = {
  theme: localStorage.getItem('lumina-theme') || 'warm-light',
  layout: localStorage.getItem('lumina-layout') || 'classic',
  activeTool: 'beauty',
  comparing: false,
  zoom: 1,
  imageName: 'Lumina_範例人像.png',
  sourceCanvas: null,
  params: DEFAULT_PARAMS(),
  history: [],
  historyIndex: -1,
  draggingOverlayId: null,
  dragOffset: { x: 0, y: 0 },
  isPaintingMosaic: false,
  activeMosaicStroke: null,
  selectedColor: '#FFFFFF',
  overlayDraftText: '暖陽日常',
  overlayDraftSize: 56,
  collageImages: [],
  collageLayout: '2h',
  collageGap: 16,
  collageBg: '#FFF8F5',
  batchFiles: [],
  batchOptions: {
    format: 'image/jpeg',
    quality: 85,
    maxWidth: 1600,
    watermark: 'Lumina Studio'
  },
  deferredInstallPrompt: null,
  toastTimer: null,
  detectedFaces: [],
  faceStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'none' | 'error'
  faceCacheKey: '',
  showLandmarks: false,
  sourceVersion: 0,
  exporting: false
};

// DOM references
const dom = {};

function cacheDom() {
  const ids = [
    'image-file-input', 'pwa-status-btn', 'pwa-status-text',
    'undo-btn', 'redo-btn', 'compare-btn', 'inspector-toggle-btn',
    'theme-btn', 'theme-popover', 'export-btn',
    'tool-rail', 'canvas-stage', 'canvas-viewport', 'canvas-frame',
    'editor-canvas', 'compare-badge', 'mode-badge', 'mode-badge-text', 'drop-overlay',
    'image-name', 'image-dims', 'stage-hint',
    'zoom-out-btn', 'zoom-in-btn', 'zoom-fit-btn', 'zoom-label',
    'inspector-panel', 'sheet-handle', 'inspector-icon', 'inspector-title',
    'tool-reset-btn', 'panel-close-btn', 'inspector-body',
    'footer-compare-btn', 'footer-reset-all-btn',
    'export-modal', 'export-close-btn', 'export-cancel-btn', 'export-confirm-btn',
    'export-filename', 'export-format', 'export-quality-field', 'export-quality',
    'export-quality-val', 'export-meta', 'toast'
  ];
  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
}

const cloneParams = (obj) => JSON.parse(JSON.stringify(obj));

function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, 2200);
}

/* ============================================================
   Theme & Layout Mode
   ============================================================ */
function applyTheme(theme) {
  if (!THEME_META_COLOR[theme]) theme = 'warm-light';
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('lumina-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META_COLOR[theme]);

  document.querySelectorAll('.theme-option').forEach((btn) => {
    const active = btn.dataset.themeValue === theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

function applyLayout(layout) {
  if (layout !== 'classic' && layout !== 'focus') layout = 'classic';
  state.layout = layout;
  document.documentElement.setAttribute('data-layout', layout);
  localStorage.setItem('lumina-layout', layout);
  document.querySelectorAll('[data-layout-btn]').forEach((btn) => {
    const active = btn.dataset.layoutBtn === layout;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (layout === 'classic') {
    dom['inspector-panel'].classList.remove('collapsed');
    dom['inspector-toggle-btn'].setAttribute('aria-expanded', 'true');
  }
}

/* ============================================================
   History (Undo / Redo)
   ============================================================ */
function pushHistory() {
  const snapshot = cloneParams(state.params);
  if (state.historyIndex < state.history.length - 1) {
    state.history = state.history.slice(0, state.historyIndex + 1);
  }
  state.history.push(snapshot);
  if (state.history.length > 30) {
    state.history.shift();
  }
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  dom['undo-btn'].disabled = state.historyIndex <= 0;
  dom['redo-btn'].disabled = state.historyIndex >= state.history.length - 1;
}

function undo() {
  if (state.historyIndex <= 0) return;
  state.historyIndex -= 1;
  state.params = cloneParams(state.history[state.historyIndex]);
  updateHistoryButtons();
  renderInspector();
  renderCanvas();
  showToast('已復原');
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) return;
  state.historyIndex += 1;
  state.params = cloneParams(state.history[state.historyIndex]);
  updateHistoryButtons();
  renderInspector();
  renderCanvas();
  showToast('已重做');
}

/* ============================================================
   Default Demo Portrait Artwork (100% Local Canvas)
   ============================================================ */
function createDemoPortraitCanvas() {
  const w = 900;
  const h = 1200;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Warm sunlit studio backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, '#F5DFD0');
  bgGrad.addColorStop(0.55, '#E4BEAA');
  bgGrad.addColorStop(1, '#BE8B76');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft window sunbeam glow
  const glow = ctx.createRadialGradient(w * 0.25, h * 0.22, 40, w * 0.25, h * 0.22, 560);
  glow.addColorStop(0, 'rgba(255, 248, 238, 0.78)');
  glow.addColorStop(1, 'rgba(255, 248, 238, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative studio arch
  ctx.fillStyle = 'rgba(255, 244, 236, 0.32)';
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.44, 300, Math.PI, 0);
  ctx.lineTo(w / 2 + 300, h);
  ctx.lineTo(w / 2 - 300, h);
  ctx.closePath();
  ctx.fill();

  // Back hair silhouette
  ctx.fillStyle = '#3B2821';
  ctx.beginPath();
  ctx.ellipse(w / 2, 470, 215, 260, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shoulders / Cream knit top
  const shirtGrad = ctx.createLinearGradient(w * 0.25, 820, w * 0.75, h);
  shirtGrad.addColorStop(0, '#FFF4EC');
  shirtGrad.addColorStop(1, '#E6CBB9');
  ctx.fillStyle = shirtGrad;
  ctx.beginPath();
  ctx.ellipse(w / 2, 1140, 340, 310, 0, Math.PI, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Neck
  const neckGrad = ctx.createLinearGradient(w / 2 - 70, 680, w / 2 + 70, 860);
  neckGrad.addColorStop(0, '#ECC5AE');
  neckGrad.addColorStop(1, '#D7A38A');
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.roundRect(w / 2 - 64, 650, 128, 220, 56);
  ctx.fill();

  // Neck shadow
  ctx.fillStyle = 'rgba(130, 74, 54, 0.18)';
  ctx.beginPath();
  ctx.ellipse(w / 2, 712, 78, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face shape with warm lighting
  const faceGrad = ctx.createRadialGradient(w / 2 - 48, 455, 25, w / 2, 500, 240);
  faceGrad.addColorStop(0, '#FBE2D1');
  faceGrad.addColorStop(0.6, '#F1C7B0');
  faceGrad.addColorStop(1, '#DDA58B');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 148, 430);
  ctx.bezierCurveTo(w / 2 - 150, 600, w / 2 - 90, 712, w / 2, 718);
  ctx.bezierCurveTo(w / 2 + 90, 712, w / 2 + 150, 600, w / 2 + 148, 430);
  ctx.bezierCurveTo(w / 2 + 145, 290, w / 2 - 145, 290, w / 2 - 148, 430);
  ctx.closePath();
  ctx.fill();

  // Soft blush cheeks
  const addBlush = (cx, cy) => {
    const b = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
    b.addColorStop(0, 'rgba(214, 118, 102, 0.30)');
    b.addColorStop(1, 'rgba(214, 118, 102, 0)');
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fill();
  };
  addBlush(w / 2 - 82, 548);
  addBlush(w / 2 + 82, 548);

  // Subtle demo freckles/spots (to demonstrate spot removal!)
  ctx.fillStyle = 'rgba(138, 86, 66, 0.36)';
  [[w / 2 - 70, 562, 3.2], [w / 2 - 58, 574, 2.5], [w / 2 + 68, 558, 3.0], [w / 2 + 84, 570, 2.2]].forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  // Eyebrows
  ctx.strokeStyle = '#4E342A';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 102, 444);
  ctx.quadraticCurveTo(w / 2 - 64, 428, w / 2 - 28, 442);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 + 28, 442);
  ctx.quadraticCurveTo(w / 2 + 64, 428, w / 2 + 102, 444);
  ctx.stroke();

  // Eyes
  const drawEye = (cx, cy) => {
    ctx.fillStyle = '#FFFDFB';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 29, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#412B22';
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1E1410';
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx - 4.5, cy - 4, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#332018';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 31, cy + 1);
    ctx.quadraticCurveTo(cx, cy - 22, cx + 31, cy + 1);
    ctx.stroke();
  };
  drawEye(w / 2 - 62, 486);
  drawEye(w / 2 + 62, 486);

  // Nose
  ctx.strokeStyle = 'rgba(148, 92, 70, 0.45)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(w / 2 + 2, 498);
  ctx.quadraticCurveTo(w / 2 + 10, 558, w / 2 - 2, 570);
  ctx.quadraticCurveTo(w / 2 - 14, 576, w / 2 - 20, 569);
  ctx.stroke();

  // Soft smiling lips
  ctx.fillStyle = '#C96F66';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 48, 622);
  ctx.quadraticCurveTo(w / 2, 608, w / 2 + 48, 622);
  ctx.quadraticCurveTo(w / 2, 658, w / 2 - 48, 622);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(110, 48, 42, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 44, 624);
  ctx.quadraticCurveTo(w / 2, 634, w / 2 + 44, 624);
  ctx.stroke();

  // Front hair swoop
  ctx.fillStyle = '#432D24';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 165, 455);
  ctx.bezierCurveTo(w / 2 - 180, 290, w / 2 - 20, 215, w / 2 + 120, 285);
  ctx.bezierCurveTo(w / 2 + 175, 315, w / 2 + 178, 410, w / 2 + 162, 468);
  ctx.bezierCurveTo(w / 2 + 126, 360, w / 2 + 48, 338, w / 2 - 16, 355);
  ctx.bezierCurveTo(w / 2 - 90, 376, w / 2 - 138, 405, w / 2 - 165, 455);
  ctx.closePath();
  ctx.fill();

  // Subtle highlight on hair
  ctx.strokeStyle = 'rgba(255, 224, 200, 0.28)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(w / 2 - 20, 410, 120, Math.PI * 1.15, Math.PI * 1.55);
  ctx.stroke();

  // Subtle watermark corner tag
  ctx.fillStyle = 'rgba(62, 48, 35, 0.35)';
  ctx.font = '500 22px "Instrument Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('範例圖片 · 可匯入你的照片', 36, h - 38);

  return c;
}

/* ============================================================
   Image Loading
   ============================================================ */
function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('請選擇圖片檔案');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1800;
      let { naturalWidth: w, naturalHeight: h } = img;
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);

      state.sourceCanvas = c;
      state.sourceVersion += 1;
      state.detectedFaces = [];
      state.faceCacheKey = '';
      state.faceStatus = 'idle';
      state.showLandmarks = false;
      state.imageName = file.name;
      state.params = DEFAULT_PARAMS();
      state.history = [];
      state.historyIndex = -1;
      state.zoom = 1;
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(`已匯入：${file.name}`);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

/* ============================================================
   Canvas Rendering Pipeline
   ============================================================ */
function getTransformedDimensions(srcW, srcH, rotate) {
  return (rotate % 180 === 0) ? { w: srcW, h: srcH } : { w: srcH, h: srcW };
}

function getRatioValue(ratioStr) {
  const map = { '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9 };
  return map[ratioStr] || null;
}

function updateStageHint() {
  if (!dom['stage-hint']) return;
  if (state.faceStatus === 'loading') {
    dom['stage-hint'].textContent = 'AI 人臉偵測中...';
  } else if (state.faceStatus === 'ready') {
    dom['stage-hint'].textContent = `已偵測 ${state.detectedFaces.length} 張人臉（468+ 特徵點）`;
  } else if (state.faceStatus === 'none') {
    dom['stage-hint'].textContent = '未偵測到真實人臉（匯入真人照片即可啟用 468 點精準美顏）';
  } else if (state.faceStatus === 'error') {
    dom['stage-hint'].textContent = 'AI 人臉模型載入失敗（使用基礎美顏模式）';
  } else {
    dom['stage-hint'].textContent = '可直接拖曳圖片至畫布匯入';
  }
}

async function runFaceDetection(workCanvas, cacheKey) {
  if (cacheKey === state.faceCacheKey) return;
  state.faceCacheKey = cacheKey;
  state.faceStatus = 'loading';
  updateStageHint();
  if (state.activeTool === 'beauty') renderInspector();

  // Copy pixels into a stable canvas in case workCanvas is reused
  const snap = document.createElement('canvas');
  snap.width = workCanvas.width;
  snap.height = workCanvas.height;
  snap.getContext('2d').drawImage(workCanvas, 0, 0);

  try {
    const faces = await detectFaces(snap);
    if (state.faceCacheKey !== cacheKey) return;
    state.detectedFaces = faces;
    state.faceStatus = faces.length > 0 ? 'ready' : 'none';
    if (faces.length === 0) state.showLandmarks = false;
  } catch {
    if (state.faceCacheKey !== cacheKey) return;
    state.detectedFaces = [];
    state.faceStatus = 'error';
    state.showLandmarks = false;
  }

  updateStageHint();
  if (state.activeTool === 'beauty') renderInspector();
  renderCanvas();
}

function buildFilterString(useSkinMask = false) {
  const a = state.params.adjust;
  const b = state.params.beauty;
  const whitenBoost = useSkinMask ? 0 : b.whiten * 0.32;
  const satOffset = useSkinMask ? 0 : b.whiten * 0.08;
  const bright = 1 + (a.brightness + a.exposure * 0.8 + whitenBoost) / 100;
  const contrast = 1 + (a.contrast + (useSkinMask ? 0 : b.lift * 0.1)) / 100;
  const sat = 1 + (a.saturation - satOffset) / 100;
  const parts = [
    `brightness(${Math.max(0.2, bright).toFixed(3)})`,
    `contrast(${Math.max(0.2, contrast).toFixed(3)})`,
    `saturate(${Math.max(0, sat).toFixed(3)})`
  ];
  if (a.warmth > 0) parts.push(`sepia(${(a.warmth * 0.005).toFixed(3)})`);
  if (a.warmth < 0) parts.push(`hue-rotate(${(a.warmth * 0.25).toFixed(1)}deg)`);

  const preset = FILTERS.find((f) => f.id === state.params.filter.id);
  if (preset && preset.css) {
    parts.push(preset.css);
  }
  return parts.join(' ');
}

function renderCollageToCanvas(canvas) {
  const imgs = state.collageImages;
  const w = 1200;
  const h = 1200;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = state.collageBg;
  ctx.fillRect(0, 0, w, h);

  if (imgs.length === 0) {
    ctx.fillStyle = '#6D5C4D';
    ctx.font = '600 34px "Instrument Sans", "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('請在右側「拼圖」面板匯入 2～4 張圖片', w / 2, h / 2 - 12);
    ctx.font = '400 22px "Instrument Sans", "Noto Sans TC", sans-serif';
    ctx.fillText('目前先以範例畫布顯示', w / 2, h / 2 + 34);
    ctx.textAlign = 'left';
    return;
  }

  const g = state.collageGap;
  let slots = [];
  if (state.collageLayout === '2h') {
    const cw = (w - g * 3) / 2;
    const ch = h - g * 2;
    slots = [
      [g, g, cw, ch],
      [g * 2 + cw, g, cw, ch]
    ];
  } else if (state.collageLayout === '2v') {
    const cw = w - g * 2;
    const ch = (h - g * 3) / 2;
    slots = [
      [g, g, cw, ch],
      [g, g * 2 + ch, cw, ch]
    ];
  } else if (state.collageLayout === '3l') {
    const cw = (w - g * 3) / 2;
    const ch = (h - g * 3) / 2;
    slots = [
      [g, g, cw, h - g * 2],
      [g * 2 + cw, g, cw, ch],
      [g * 2 + cw, g * 2 + ch, cw, ch]
    ];
  } else {
    const cw = (w - g * 3) / 2;
    const ch = (h - g * 3) / 2;
    slots = [
      [g, g, cw, ch],
      [g * 2 + cw, g, cw, ch],
      [g, g * 2 + ch, cw, ch],
      [g * 2 + cw, g * 2 + ch, cw, ch]
    ];
  }

  slots.forEach(([sx, sy, sw, sh], idx) => {
    const img = imgs[idx % imgs.length];
    const scale = Math.max(sw / img.naturalWidth, sh / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = sx + (sw - dw) / 2;
    const dy = sy + (sh - dh) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 12);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  });
}

function renderCanvas() {
  const canvas = dom['editor-canvas'];
  const ctx = canvas.getContext('2d');

  if (state.activeTool === 'collage' && state.collageImages.length > 0 && !state.comparing) {
    renderCollageToCanvas(canvas);
    updateCanvasMeta();
    return;
  }

  const src = state.sourceCanvas;
  if (!src) return;

  const { rotate, flipX, ratio } = state.params.crop;
  const baseDim = getTransformedDimensions(src.width, src.height, rotate);

  // Determine cropped region
  let cropW = baseDim.w;
  let cropH = baseDim.h;
  const targetRatio = getRatioValue(ratio);
  if (targetRatio) {
    if (cropW / cropH > targetRatio) {
      cropW = Math.round(cropH * targetRatio);
    } else {
      cropH = Math.round(cropW / targetRatio);
    }
  }

  // Build rotated/flipped base image
  const work = document.createElement('canvas');
  work.width = cropW;
  work.height = cropH;
  const wctx = work.getContext('2d');
  wctx.save();
  wctx.translate(cropW / 2, cropH / 2);
  wctx.rotate((rotate * Math.PI) / 180);
  if (flipX) wctx.scale(-1, 1);
  wctx.drawImage(src, -src.width / 2, -src.height / 2);
  wctx.restore();

  // Handle social preset framing
  const socialPreset = SOCIAL_PRESETS.find((p) => p.id === state.params.social.preset);
  let outW = cropW;
  let outH = cropH;
  let drawX = 0;
  let drawY = 0;
  let drawW = cropW;
  let drawH = cropH;

  if (!state.comparing && socialPreset && socialPreset.ratio) {
    const r = socialPreset.ratio;
    if (cropW / cropH > r) {
      outW = cropW;
      outH = Math.round(cropW / r);
    } else {
      outH = cropH;
      outW = Math.round(cropH * r);
    }
    const pad = Math.round(Math.min(outW, outH) * 0.06);
    const availW = outW - pad * 2;
    const availH = outH - pad * 2;
    const s = Math.min(availW / cropW, availH / cropH);
    drawW = cropW * s;
    drawH = cropH * s;
    drawX = (outW - drawW) / 2;
    drawY = (outH - drawH) / 2;
  }

  canvas.width = outW;
  canvas.height = outH;
  ctx.clearRect(0, 0, outW, outH);

  // Original comparison view
  if (state.comparing) {
    ctx.drawImage(work, 0, 0);
    dom['compare-badge'].hidden = false;
    updateCanvasMeta();
    return;
  }
  dom['compare-badge'].hidden = true;

  // Social background fill
  if (socialPreset && socialPreset.ratio) {
    ctx.fillStyle = state.params.social.bgColor;
    ctx.fillRect(0, 0, outW, outH);
  }

  // Trigger async MediaPipe face detection when source or crop/orientation changes
  const faceKey = `${state.sourceVersion}|${ratio}|${rotate}|${flipX}`;
  if (!state.exporting && faceKey !== state.faceCacheKey) {
    runFaceDetection(work, faceKey);
  }

  const hasFaces = state.detectedFaces.length > 0;
  const drawRect = { x: drawX, y: drawY, w: drawW, h: drawH };

  // Filter + Adjust (+ global whitening only when no skin mask is available)
  const filterStr = buildFilterString(hasFaces);
  const filterStrength = state.params.filter.id === 'none' ? 1 : state.params.filter.intensity / 100;

  // Draw base un-filtered image first (for blending filter intensity)
  ctx.save();
  ctx.drawImage(work, drawX, drawY, drawW, drawH);
  ctx.globalAlpha = Math.max(0, Math.min(1, filterStrength));
  ctx.filter = filterStr;
  ctx.drawImage(work, drawX, drawY, drawW, drawH);
  ctx.restore();

  const b = state.params.beauty;
  if (hasFaces) {
    // Precision MediaPipe skin-mask beauty (avoids eyes, eyebrows, lips)
    applySkinMaskBeauty(ctx, work, state.detectedFaces, b, filterStr, drawRect);
    // GPU-accelerated WebGL local face warp (瘦臉 / 拉皮緊緻 / 大眼)
    applyFaceWarpWebGL(canvas, state.detectedFaces, b, drawRect);
  } else {
    // Basic fallback for vector demo artwork / non-face photos
    if (b.smooth > 0 || b.autoBlemish) {
      const smoothAlpha = Math.min(0.55, (b.smooth + (b.autoBlemish ? 18 : 0)) / 145);
      const blurPx = 2 + (b.smooth / 100) * 6;
      ctx.save();
      ctx.globalAlpha = smoothAlpha;
      ctx.filter = `${filterStr} blur(${blurPx.toFixed(1)}px)`;
      ctx.drawImage(work, drawX, drawY, drawW, drawH);
      ctx.restore();
    }

    if (b.slim > 0 || b.lift > 0) {
      const scaleX = 1 - b.slim * 0.00055;
      const scaleY = 1 + b.lift * 0.00035;
      if (Math.abs(1 - scaleX) > 0.001 || Math.abs(1 - scaleY) > 0.001) {
        const snap = document.createElement('canvas');
        snap.width = outW;
        snap.height = outH;
        snap.getContext('2d').drawImage(canvas, 0, 0);
        ctx.save();
        ctx.fillStyle = (socialPreset && socialPreset.ratio) ? state.params.social.bgColor : '#F3F2F0';
        ctx.translate(outW / 2, outH / 2);
        ctx.scale(scaleX, scaleY);
        ctx.drawImage(snap, -outW / 2, -outH / 2);
        ctx.restore();
      }
    }

    if (b.eye > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = b.eye / 220;
      const rg = ctx.createRadialGradient(outW * 0.5, outH * 0.41, 20, outW * 0.5, outH * 0.41, Math.min(outW, outH) * 0.22);
      rg.addColorStop(0, '#FFFFFF');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, outW, outH);
      ctx.restore();
    }
  }

  // Manual spot healing (radial neighboring color patch)
  if (state.params.spots.length > 0) {
    state.params.spots.forEach(({ x, y, r }) => {
      const px = Math.max(0, Math.min(outW - 1, Math.round(x * outW)));
      const py = Math.max(0, Math.min(outH - 1, Math.round(y * outH)));
      const radius = Math.max(8, r * Math.min(outW, outH));
      const sx = Math.max(0, Math.min(outW - 1, Math.round(px + radius * 1.3)));
      const sample = ctx.getImageData(sx, py, 1, 1).data;
      const g = ctx.createRadialGradient(px, py, radius * 0.1, px, py, radius);
      g.addColorStop(0, `rgba(${sample[0]},${sample[1]},${sample[2]},0.92)`);
      g.addColorStop(1, `rgba(${sample[0]},${sample[1]},${sample[2]},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Mosaic brush strokes
  if (state.params.mosaic.strokes.length > 0) {
    const mosaicSource = document.createElement('canvas');
    mosaicSource.width = outW;
    mosaicSource.height = outH;
    mosaicSource.getContext('2d').drawImage(canvas, 0, 0);

    state.params.mosaic.strokes.forEach((stroke) => {
      const bs = Math.max(4, stroke.blockSize || 16);
      const rad = Math.max(8, stroke.brushSize || 28);
      stroke.points.forEach(([nx, ny]) => {
        const cx = nx * outW;
        const cy = ny * outH;
        const startX = Math.max(0, Math.floor((cx - rad) / bs) * bs);
        const startY = Math.max(0, Math.floor((cy - rad) / bs) * bs);
        const endX = Math.min(outW, cx + rad);
        const endY = Math.min(outH, cy + rad);
        const mctx = mosaicSource.getContext('2d');
        for (let y = startY; y < endY; y += bs) {
          for (let x = startX; x < endX; x += bs) {
            const dx = x + bs / 2 - cx;
            const dy = y + bs / 2 - cy;
            if (dx * dx + dy * dy <= rad * rad) {
              const p = mctx.getImageData(Math.min(outW - 1, x), Math.min(outH - 1, y), 1, 1).data;
              ctx.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`;
              ctx.fillRect(x, y, bs, bs);
            }
          }
        }
      });
    });
  }

  // Vignette effect
  if (state.params.adjust.vignette > 0) {
    const strength = state.params.adjust.vignette / 100;
    const vg = ctx.createRadialGradient(
      outW / 2, outH / 2, Math.min(outW, outH) * 0.28,
      outW / 2, outH / 2, Math.max(outW, outH) * 0.72
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(20,14,10,${(strength * 0.68).toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, outW, outH);
  }

  // Text & Sticker Overlays
  state.params.overlay.items.forEach((item) => {
    const ox = item.x * outW;
    const oy = item.y * outH;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (item.type === 'text') {
      ctx.font = `700 ${item.size}px "Instrument Sans", "Noto Sans TC", sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, ox, oy);
    } else {
      ctx.font = `${item.size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(item.text, ox, oy);
    }
    ctx.restore();
  });

  // Optional facial landmarks contour preview (never baked into exports)
  if (hasFaces && state.showLandmarks && state.activeTool === 'beauty' && !state.exporting) {
    drawFaceLandmarksOverlay(ctx, state.detectedFaces, drawRect);
  }

  // Apply CSS zoom preview
  canvas.style.transform = `scale(${state.zoom})`;
  canvas.classList.toggle('cursor-crosshair', state.activeTool === 'mosaic' || (state.activeTool === 'beauty' && state.params.beauty.manualSpot));
  canvas.classList.toggle('cursor-move', state.activeTool === 'overlay' && state.params.overlay.items.length > 0);
  updateCanvasMeta();
}

function updateCanvasMeta() {
  const c = dom['editor-canvas'];
  dom['image-name'].textContent = state.imageName;
  dom['image-dims'].textContent = `${c.width} × ${c.height}`;
  dom['zoom-label'].textContent = `${Math.round(state.zoom * 100)}%`;
  dom['export-meta'].textContent = `輸出尺寸：${c.width} × ${c.height} px`;
}

/* ============================================================
   Inspector Rendering (All 9 Tools)
   ============================================================ */
function sliderHtml({ key, label, min = 0, max = 100, value, unit = '' }) {
  return `
    <label class="slider-field">
      <div class="slider-head">
        <span>${label}</span>
        <span class="mono-text accent-text" data-val-for="${key}">${value}${unit}</span>
      </div>
      <input type="range" min="${min}" max="${max}" value="${value}" data-slider="${key}">
    </label>
  `;
}

function toggleHtml({ key, icon, title, desc = '', checked }) {
  return `
    <div class="toggle-card" data-toggle-card="${key}">
      <div class="toggle-card-info">
        <div class="toggle-card-title">
          <span class="material-symbols-outlined ${checked ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">${icon}</span>
          <span>${title}</span>
        </div>
        ${desc ? `<span class="toggle-card-desc">${desc}</span>` : ''}
      </div>
      <button type="button" class="switch" role="switch" aria-checked="${checked}" data-toggle="${key}"></button>
    </div>
  `;
}

function renderInspector() {
  const meta = TOOL_META[state.activeTool];
  dom['inspector-icon'].textContent = meta.icon;
  dom['inspector-title'].textContent = meta.label;
  dom['mode-badge-text'].textContent = meta.badge;

  const body = dom['inspector-body'];
  const p = state.params;

  if (state.activeTool === 'beauty') {
    let faceBanner = '尚未偵測到真人臉 · 請匯入真人照片';
    let faceIcon = 'face_retouching_off';
    if (state.faceStatus === 'loading') {
      faceBanner = 'AI 人臉偵測中（MediaPipe 468+ 點）...';
      faceIcon = 'hourglass_top';
    } else if (state.faceStatus === 'ready') {
      faceBanner = `已偵測 ${state.detectedFaces.length} 張人臉 · 468+ 特徵點精準模式`;
      faceIcon = 'face';
    } else if (state.faceStatus === 'error') {
      faceBanner = 'AI 模型載入失敗 · 暫以基礎模式預覽';
      faceIcon = 'cloud_off';
    }
    const landmarkDisabled = state.detectedFaces.length === 0;
    body.innerHTML = `
      <div class="control-group">
        <div class="list-item">
          <span class="toggle-card-title">
            <span class="material-symbols-outlined ${state.faceStatus === 'ready' ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">${faceIcon}</span>
            <span>${faceBanner}</span>
          </span>
        </div>
        ${sliderHtml({ key: 'beauty.smooth', label: '磨皮', value: p.beauty.smooth })}
        ${sliderHtml({ key: 'beauty.whiten', label: '美白', value: p.beauty.whiten })}
        ${sliderHtml({ key: 'beauty.lift', label: '拉皮緊緻', value: p.beauty.lift })}
        ${sliderHtml({ key: 'beauty.slim', label: '瘦臉', value: p.beauty.slim })}
        ${sliderHtml({ key: 'beauty.eye', label: '大眼', value: p.beauty.eye })}
      </div>
      <div class="control-group">
        <span class="section-label">瑕疵修復與偵測</span>
        ${toggleHtml({ key: 'beauty.autoBlemish', icon: 'auto_fix_high', title: '自動去斑', desc: '柔和淡化細小斑點與膚色不均', checked: p.beauty.autoBlemish })}
        ${toggleHtml({ key: 'beauty.manualSpot', icon: 'touch_app', title: '手動點選去斑', desc: '開啟後點擊畫布瑕疵處修補', checked: p.beauty.manualSpot })}
        <div class="toggle-card" id="landmarks-toggle-card" ${landmarkDisabled ? 'style="opacity:0.5;cursor:not-allowed;"' : ''}>
          <div class="toggle-card-info">
            <div class="toggle-card-title">
              <span class="material-symbols-outlined ${state.showLandmarks && !landmarkDisabled ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">grid_on</span>
              <span>顯示人臉特徵點</span>
            </div>
            <span class="toggle-card-desc">${landmarkDisabled ? '匯入真人照片偵測成功後可檢視' : '預覽臉部輪廓與五官遮罩範圍'}</span>
          </div>
          <button type="button" class="switch" role="switch" aria-checked="${state.showLandmarks && !landmarkDisabled}" ${landmarkDisabled ? 'disabled' : ''}></button>
        </div>
        ${p.spots.length > 0 ? `<button type="button" class="btn btn-secondary btn-xs" id="clear-spots-btn">清除手動修補點 (${p.spots.length})</button>` : ''}
      </div>
    `;
  } else if (state.activeTool === 'filter') {
    body.innerHTML = `
      <div class="control-group">
        <span class="section-label">預設濾鏡</span>
        <div class="chip-grid">
          ${FILTERS.map((f) => `
            <button type="button" class="chip-btn ${p.filter.id === f.id ? 'active' : ''}" data-filter-id="${f.id}">
              <span class="filter-swatch" style="background:${f.swatch}"></span>
              <span>${f.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        ${sliderHtml({ key: 'filter.intensity', label: '濾鏡強度', value: p.filter.intensity, unit: '%' })}
      </div>
    `;
  } else if (state.activeTool === 'adjust') {
    body.innerHTML = `
      <div class="control-group">
        ${sliderHtml({ key: 'adjust.brightness', label: '亮度', min: -50, max: 50, value: p.adjust.brightness })}
        ${sliderHtml({ key: 'adjust.contrast', label: '對比', min: -50, max: 50, value: p.adjust.contrast })}
        ${sliderHtml({ key: 'adjust.saturation', label: '飽和度', min: -50, max: 50, value: p.adjust.saturation })}
        ${sliderHtml({ key: 'adjust.warmth', label: '色溫', min: -50, max: 50, value: p.adjust.warmth })}
        ${sliderHtml({ key: 'adjust.exposure', label: '曝光', min: -50, max: 50, value: p.adjust.exposure })}
        ${sliderHtml({ key: 'adjust.vignette', label: '暗角', min: 0, max: 100, value: p.adjust.vignette })}
      </div>
    `;
  } else if (state.activeTool === 'crop') {
    const ratios = ['free', '1:1', '4:5', '9:16', '16:9'];
    body.innerHTML = `
      <div class="control-group">
        <span class="section-label">裁切比例</span>
        <div class="chip-grid chip-grid-3">
          ${ratios.map((r) => `
            <button type="button" class="chip-btn ${p.crop.ratio === r ? 'active' : ''}" data-crop-ratio="${r}">
              <span>${r === 'free' ? '自由' : r}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">旋轉與翻轉</span>
        <div class="chip-grid chip-grid-3">
          <button type="button" class="chip-btn" id="rotate-left-btn">
            <span class="material-symbols-outlined">rotate_left</span>
            <span>左旋 90°</span>
          </button>
          <button type="button" class="chip-btn" id="rotate-right-btn">
            <span class="material-symbols-outlined">rotate_right</span>
            <span>右旋 90°</span>
          </button>
          <button type="button" class="chip-btn ${p.crop.flipX ? 'active' : ''}" id="flip-x-btn">
            <span class="material-symbols-outlined">flip</span>
            <span>水平翻轉</span>
          </button>
        </div>
      </div>
    `;
  } else if (state.activeTool === 'overlay') {
    const colors = ['#FFFFFF', '#3E3023', '#8C4E3F', '#E63946', '#F4A261', '#2563EB'];
    body.innerHTML = `
      <div class="control-group">
        <span class="section-label">新增文字</span>
        <label class="field">
          <span>文字內容</span>
          <input id="overlay-text-input" type="text" value="${state.overlayDraftText}" placeholder="輸入要加上的文字">
        </label>
        <label class="slider-field">
          <div class="slider-head">
            <span>文字大小</span>
            <span class="mono-text accent-text" id="overlay-size-val">${state.overlayDraftSize}px</span>
          </div>
          <input id="overlay-size-input" type="range" min="20" max="140" value="${state.overlayDraftSize}">
        </label>
        <div class="color-row">
          ${colors.map((c) => `
            <button type="button" class="color-dot ${state.selectedColor === c ? 'active' : ''}" data-overlay-color="${c}" style="background:${c}" aria-label="文字顏色 ${c}"></button>
          `).join('')}
        </div>
        <button type="button" class="btn btn-primary btn-block" id="add-text-btn">加入文字到畫布</button>
      </div>
      <div class="control-group">
        <span class="section-label">常用貼紙</span>
        <div class="sticker-grid">
          ${STICKERS.map((s) => `<button type="button" class="sticker-btn" data-sticker="${s}">${s}</button>`).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">已加入圖層 (${p.overlay.items.length})</span>
        <p class="helper-text">直接在畫布上拖曳文字或貼紙即可移動位置。</p>
        <div class="overlay-list">
          ${p.overlay.items.map((it) => `
            <div class="list-item">
              <span class="list-item-text">${it.text}</span>
              <button type="button" class="btn btn-tertiary btn-xs" data-remove-overlay="${it.id}">刪除</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  } else if (state.activeTool === 'mosaic') {
    body.innerHTML = `
      <div class="control-group">
        <p class="helper-text">直接用滑鼠或手指在畫布上塗抹即可打上像素馬賽克。</p>
        ${sliderHtml({ key: 'mosaic.brushSize', label: '筆刷大小', min: 10, max: 80, value: p.mosaic.brushSize, unit: 'px' })}
        ${sliderHtml({ key: 'mosaic.blockSize', label: '顆粒大小', min: 6, max: 36, value: p.mosaic.blockSize, unit: 'px' })}
        <button type="button" class="btn btn-secondary btn-block" id="clear-mosaic-btn" ${p.mosaic.strokes.length === 0 ? 'disabled' : ''}>清除所有馬賽克</button>
      </div>
    `;
  } else if (state.activeTool === 'collage') {
    const layouts = [
      { id: '2h', name: '左右 2 格' },
      { id: '2v', name: '上下 2 格' },
      { id: '3l', name: '左 1 右 2' },
      { id: '4', name: '四宮格' }
    ];
    body.innerHTML = `
      <div class="control-group">
        <label class="btn btn-primary btn-block" for="collage-file-input">
          <span class="material-symbols-outlined">add_photo_alternate</span>
          <span>選擇多張拼圖照片 (${state.collageImages.length})</span>
        </label>
        <input id="collage-file-input" type="file" accept="image/*" multiple hidden>
        <span class="section-label">拼圖版型</span>
        <div class="chip-grid">
          ${layouts.map((l) => `
            <button type="button" class="chip-btn ${state.collageLayout === l.id ? 'active' : ''}" data-collage-layout="${l.id}">
              <span>${l.name}</span>
            </button>
          `).join('')}
        </div>
        <label class="slider-field">
          <div class="slider-head">
            <span>框線間距</span>
            <span class="mono-text accent-text" id="collage-gap-val">${state.collageGap}px</span>
          </div>
          <input id="collage-gap-input" type="range" min="0" max="48" value="${state.collageGap}">
        </label>
        <label class="field">
          <span>背景色</span>
          <input id="collage-bg-input" type="color" value="${state.collageBg}">
        </label>
        ${state.collageImages.length > 0 ? `<button type="button" class="btn btn-secondary btn-block" id="clear-collage-btn">清除拼圖並返回單張</button>` : ''}
      </div>
    `;
  } else if (state.activeTool === 'social') {
    const bgs = ['#FFF8F5', '#FFFFFF', '#F3F2F0', '#18191E', '#FFEADB'];
    body.innerHTML = `
      <div class="control-group">
        <span class="section-label">社群尺寸範本</span>
        <div class="chip-grid">
          ${SOCIAL_PRESETS.map((s) => `
            <button type="button" class="chip-btn ${p.social.preset === s.id ? 'active' : ''}" data-social-preset="${s.id}">
              <span>${s.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">留白背景色</span>
        <div class="color-row">
          ${bgs.map((c) => `
            <button type="button" class="color-dot ${p.social.bgColor === c ? 'active' : ''}" data-social-bg="${c}" style="background:${c}" aria-label="背景色 ${c}"></button>
          `).join('')}
        </div>
        <p class="helper-text">切換範本後會自動置中留白，匯出時即為標準社群比例。</p>
      </div>
    `;
  } else if (state.activeTool === 'batch') {
    const opt = state.batchOptions;
    body.innerHTML = `
      <div class="control-group">
        <label class="btn btn-secondary btn-block" for="batch-file-input">
          <span class="material-symbols-outlined">upload_file</span>
          <span>選擇多張圖片 (${state.batchFiles.length})</span>
        </label>
        <input id="batch-file-input" type="file" accept="image/*" multiple hidden>
        <div class="batch-list">
          ${state.batchFiles.map((f) => `
            <div class="list-item"><span class="list-item-text">${f.name}</span><span class="mono-text muted-text">${Math.round(f.size / 1024)}KB</span></div>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        <label class="field">
          <span>輸出格式</span>
          <select id="batch-format">
            <option value="image/jpeg" ${opt.format === 'image/jpeg' ? 'selected' : ''}>JPEG</option>
            <option value="image/webp" ${opt.format === 'image/webp' ? 'selected' : ''}>WebP</option>
            <option value="image/png" ${opt.format === 'image/png' ? 'selected' : ''}>PNG</option>
          </select>
        </label>
        <label class="slider-field">
          <div class="slider-head">
            <span>壓縮品質</span>
            <span class="mono-text accent-text" id="batch-quality-val">${opt.quality}%</span>
          </div>
          <input id="batch-quality" type="range" min="20" max="100" value="${opt.quality}">
        </label>
        <label class="field">
          <span>最大寬度 (px)</span>
          <input id="batch-maxwidth" type="number" min="320" max="4096" value="${opt.maxWidth}">
        </label>
        <label class="field">
          <span>右下角浮水印文字（可留空）</span>
          <input id="batch-watermark" type="text" value="${opt.watermark}" placeholder="例如 @lumina">
        </label>
        <button type="button" class="btn btn-primary btn-block" id="run-batch-btn" ${state.batchFiles.length === 0 ? 'disabled' : ''}>開始批次處理並下載</button>
      </div>
    `;
  }

  bindInspectorEvents();
}

function setParamByPath(path, val) {
  const [group, key] = path.split('.');
  state.params[group][key] = val;
}

function getParamByPath(path) {
  const [group, key] = path.split('.');
  return state.params[group][key];
}

function bindInspectorEvents() {
  const body = dom['inspector-body'];

  // Sliders
  body.querySelectorAll('[data-slider]').forEach((input) => {
    const key = input.dataset.slider;
    const valEl = body.querySelector(`[data-val-for="${key}"]`);
    const unit = key.startsWith('mosaic.') ? 'px' : (key === 'filter.intensity' ? '%' : '');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      setParamByPath(key, v);
      if (valEl) valEl.textContent = `${v}${unit}`;
      renderCanvas();
    });
    input.addEventListener('change', () => pushHistory());
  });

  // Toggles
  body.querySelectorAll('[data-toggle-card]').forEach((card) => {
    const key = card.dataset.toggleCard;
    card.addEventListener('click', (e) => {
      e.preventDefault();
      const next = !getParamByPath(key);
      setParamByPath(key, next);
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  // Beauty clear spots & landmarks preview toggle
  const landmarksCard = body.querySelector('#landmarks-toggle-card');
  if (landmarksCard && state.detectedFaces.length > 0) {
    landmarksCard.addEventListener('click', (e) => {
      e.preventDefault();
      state.showLandmarks = !state.showLandmarks;
      renderInspector();
      renderCanvas();
    });
  }
  const clearSpotsBtn = body.querySelector('#clear-spots-btn');
  if (clearSpotsBtn) {
    clearSpotsBtn.addEventListener('click', () => {
      state.params.spots = [];
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已清除手動修補點');
    });
  }

  // Filter presets
  body.querySelectorAll('[data-filter-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.filter.id = btn.dataset.filterId;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  // Crop controls
  body.querySelectorAll('[data-crop-ratio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.crop.ratio = btn.dataset.cropRatio;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  const rotL = body.querySelector('#rotate-left-btn');
  if (rotL) {
    rotL.addEventListener('click', () => {
      state.params.crop.rotate = (state.params.crop.rotate + 270) % 360;
      pushHistory();
      renderCanvas();
    });
  }
  const rotR = body.querySelector('#rotate-right-btn');
  if (rotR) {
    rotR.addEventListener('click', () => {
      state.params.crop.rotate = (state.params.crop.rotate + 90) % 360;
      pushHistory();
      renderCanvas();
    });
  }
  const flipX = body.querySelector('#flip-x-btn');
  if (flipX) {
    flipX.addEventListener('click', () => {
      state.params.crop.flipX = !state.params.crop.flipX;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }

  // Overlay controls
  const textIn = body.querySelector('#overlay-text-input');
  if (textIn) textIn.addEventListener('input', () => { state.overlayDraftText = textIn.value; });
  const sizeIn = body.querySelector('#overlay-size-input');
  if (sizeIn) {
    sizeIn.addEventListener('input', () => {
      state.overlayDraftSize = Number(sizeIn.value);
      body.querySelector('#overlay-size-val').textContent = `${state.overlayDraftSize}px`;
    });
  }
  body.querySelectorAll('[data-overlay-color]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.selectedColor = dot.dataset.overlayColor;
      renderInspector();
    });
  });
  const addTextBtn = body.querySelector('#add-text-btn');
  if (addTextBtn) {
    addTextBtn.addEventListener('click', () => {
      const txt = state.overlayDraftText.trim();
      if (!txt) {
        showToast('請先輸入文字內容');
        return;
      }
      state.params.overlay.items.push({
        id: `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        type: 'text',
        text: txt,
        size: state.overlayDraftSize,
        color: state.selectedColor,
        x: 0.5,
        y: 0.78
      });
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }
  body.querySelectorAll('[data-sticker]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.overlay.items.push({
        id: `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        type: 'sticker',
        text: btn.dataset.sticker,
        size: 86,
        color: '#FFFFFF',
        x: 0.5,
        y: 0.25
      });
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  body.querySelectorAll('[data-remove-overlay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.removeOverlay;
      state.params.overlay.items = state.params.overlay.items.filter((i) => i.id !== id);
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  // Mosaic clear
  const clearMosaicBtn = body.querySelector('#clear-mosaic-btn');
  if (clearMosaicBtn) {
    clearMosaicBtn.addEventListener('click', () => {
      state.params.mosaic.strokes = [];
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已清除馬賽克');
    });
  }

  // Collage controls
  const collageInput = body.querySelector('#collage-file-input');
  if (collageInput) {
    collageInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) return;
      Promise.all(files.map((f) => new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.src = reader.result;
        };
        reader.readAsDataURL(f);
      }))).then((imgs) => {
        state.collageImages = imgs;
        renderInspector();
        renderCanvas();
        showToast(`已載入 ${imgs.length} 張拼圖圖片`);
      });
    });
  }
  body.querySelectorAll('[data-collage-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.collageLayout = btn.dataset.collageLayout;
      renderInspector();
      renderCanvas();
    });
  });
  const gapIn = body.querySelector('#collage-gap-input');
  if (gapIn) {
    gapIn.addEventListener('input', () => {
      state.collageGap = Number(gapIn.value);
      body.querySelector('#collage-gap-val').textContent = `${state.collageGap}px`;
      renderCanvas();
    });
  }
  const bgIn = body.querySelector('#collage-bg-input');
  if (bgIn) {
    bgIn.addEventListener('input', () => {
      state.collageBg = bgIn.value;
      renderCanvas();
    });
  }
  const clearCollageBtn = body.querySelector('#clear-collage-btn');
  if (clearCollageBtn) {
    clearCollageBtn.addEventListener('click', () => {
      state.collageImages = [];
      renderInspector();
      renderCanvas();
    });
  }

  // Social presets
  body.querySelectorAll('[data-social-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.social.preset = btn.dataset.socialPreset;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  body.querySelectorAll('[data-social-bg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.social.bgColor = btn.dataset.socialBg;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  // Batch controls
  const batchInput = body.querySelector('#batch-file-input');
  if (batchInput) {
    batchInput.addEventListener('change', (e) => {
      state.batchFiles = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
      renderInspector();
    });
  }
  const bFmt = body.querySelector('#batch-format');
  if (bFmt) bFmt.addEventListener('change', () => { state.batchOptions.format = bFmt.value; });
  const bQual = body.querySelector('#batch-quality');
  if (bQual) {
    bQual.addEventListener('input', () => {
      state.batchOptions.quality = Number(bQual.value);
      body.querySelector('#batch-quality-val').textContent = `${state.batchOptions.quality}%`;
    });
  }
  const bWidth = body.querySelector('#batch-maxwidth');
  if (bWidth) bWidth.addEventListener('change', () => { state.batchOptions.maxWidth = Math.max(320, Number(bWidth.value) || 1600); });
  const bWm = body.querySelector('#batch-watermark');
  if (bWm) bWm.addEventListener('input', () => { state.batchOptions.watermark = bWm.value; });
  const runBatchBtn = body.querySelector('#run-batch-btn');
  if (runBatchBtn) runBatchBtn.addEventListener('click', runBatchProcessing);
}

/* ============================================================
   Batch Compression & Watermark Download
   ============================================================ */
async function runBatchProcessing() {
  if (state.batchFiles.length === 0) return;
  const { format, quality, maxWidth, watermark } = state.batchOptions;
  const ext = format === 'image/png' ? 'png' : (format === 'image/webp' ? 'webp' : 'jpg');
  showToast(`開始處理 ${state.batchFiles.length} 張圖片...`);

  for (let i = 0; i < state.batchFiles.length; i += 1) {
    const file = state.batchFiles[i];
    await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let w = img.naturalWidth;
          let h = img.naturalHeight;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          if (watermark.trim()) {
            const fontSize = Math.max(16, Math.round(w * 0.032));
            ctx.font = `600 ${fontSize}px "Instrument Sans", "Noto Sans TC", sans-serif`;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.fillText(watermark.trim(), w - fontSize * 0.8 + 1, h - fontSize * 0.6 + 1);
            ctx.fillStyle = 'rgba(255,255,255,0.88)';
            ctx.fillText(watermark.trim(), w - fontSize * 0.8, h - fontSize * 0.6);
          }

          c.toBlob((blob) => {
            if (blob) {
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              const baseName = file.name.replace(/\.[^.]+$/, '');
              a.href = url;
              a.download = `${baseName}-lumina.${ext}`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            resolve();
          }, format, quality / 100);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  showToast('批次處理完成，已開始下載');
}

/* ============================================================
   Canvas Pointer Interactions (Spot Healing / Mosaic / Overlay Drag)
   ============================================================ */
function getNormalizedCanvasPoint(e) {
  const rect = dom['editor-canvas'].getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
  };
}

function bindCanvasPointerEvents() {
  const canvas = dom['editor-canvas'];

  canvas.addEventListener('pointerdown', (e) => {
    if (state.comparing) return;
    const pt = getNormalizedCanvasPoint(e);

    if (state.activeTool === 'beauty' && state.params.beauty.manualSpot) {
      state.params.spots.push({ x: pt.x, y: pt.y, r: 0.028 });
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已修補選取點');
      return;
    }

    if (state.activeTool === 'mosaic') {
      state.isPaintingMosaic = true;
      state.activeMosaicStroke = {
        brushSize: state.params.mosaic.brushSize,
        blockSize: state.params.mosaic.blockSize,
        points: [[pt.x, pt.y]]
      };
      state.params.mosaic.strokes.push(state.activeMosaicStroke);
      canvas.setPointerCapture(e.pointerId);
      renderCanvas();
      return;
    }

    if (state.activeTool === 'overlay' && state.params.overlay.items.length > 0) {
      // Find nearest overlay item
      let closest = null;
      let minDist = 0.14;
      state.params.overlay.items.forEach((it) => {
        const d = Math.hypot(it.x - pt.x, it.y - pt.y);
        if (d < minDist) {
          minDist = d;
          closest = it;
        }
      });
      if (closest) {
        state.draggingOverlayId = closest.id;
        state.dragOffset = { x: closest.x - pt.x, y: closest.y - pt.y };
        canvas.setPointerCapture(e.pointerId);
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.isPaintingMosaic && !state.draggingOverlayId) return;
    const pt = getNormalizedCanvasPoint(e);

    if (state.isPaintingMosaic && state.activeMosaicStroke) {
      state.activeMosaicStroke.points.push([pt.x, pt.y]);
      renderCanvas();
    } else if (state.draggingOverlayId) {
      const target = state.params.overlay.items.find((i) => i.id === state.draggingOverlayId);
      if (target) {
        target.x = Math.max(0.05, Math.min(0.95, pt.x + state.dragOffset.x));
        target.y = Math.max(0.05, Math.min(0.95, pt.y + state.dragOffset.y));
        renderCanvas();
      }
    }
  });

  const endPointer = () => {
    if (state.isPaintingMosaic) {
      state.isPaintingMosaic = false;
      state.activeMosaicStroke = null;
      pushHistory();
      renderInspector();
    }
    if (state.draggingOverlayId) {
      state.draggingOverlayId = null;
      pushHistory();
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
}

/* ============================================================
   Reset & Compare & Export
   ============================================================ */
function resetCurrentTool() {
  const def = DEFAULT_PARAMS();
  const tool = state.activeTool;
  if (tool === 'beauty') {
    state.params.beauty = { smooth: 0, whiten: 0, lift: 0, slim: 0, eye: 0, autoBlemish: false, manualSpot: false };
    state.params.spots = [];
  } else if (tool === 'filter') {
    state.params.filter = def.filter;
  } else if (tool === 'adjust') {
    state.params.adjust = def.adjust;
  } else if (tool === 'crop') {
    state.params.crop = def.crop;
  } else if (tool === 'overlay') {
    state.params.overlay = def.overlay;
  } else if (tool === 'mosaic') {
    state.params.mosaic = def.mosaic;
  } else if (tool === 'social') {
    state.params.social = def.social;
  } else if (tool === 'collage') {
    state.collageImages = [];
  } else if (tool === 'batch') {
    state.batchFiles = [];
  }
  pushHistory();
  renderInspector();
  renderCanvas();
  showToast(`已重設「${TOOL_META[tool].label}」`);
}

function resetAll() {
  state.params = DEFAULT_PARAMS();
  state.params.beauty = { smooth: 0, whiten: 0, lift: 0, slim: 0, eye: 0, autoBlemish: false, manualSpot: false };
  state.collageImages = [];
  pushHistory();
  renderInspector();
  renderCanvas();
  showToast('已重設全部調整');
}

function toggleCompare() {
  state.comparing = !state.comparing;
  dom['compare-btn'].setAttribute('aria-pressed', String(state.comparing));
  dom['compare-btn'].classList.toggle('active', state.comparing);
  dom['footer-compare-btn'].setAttribute('aria-pressed', String(state.comparing));
  dom['footer-compare-btn'].classList.toggle('active', state.comparing);
  renderCanvas();
}

function openExportModal() {
  updateCanvasMeta();
  dom['export-modal'].hidden = false;
}

function closeExportModal() {
  dom['export-modal'].hidden = true;
}

function downloadCanvasImage() {
  const fmt = dom['export-format'].value;
  const q = Number(dom['export-quality'].value) / 100;
  const ext = fmt === 'image/png' ? 'png' : (fmt === 'image/webp' ? 'webp' : 'jpg');
  const rawName = dom['export-filename'].value.trim() || 'lumina-edited';
  const prevComparing = state.comparing;
  state.comparing = false;
  state.exporting = true;
  renderCanvas();
  dom['editor-canvas'].toBlob((blob) => {
    state.exporting = false;
    state.comparing = prevComparing;
    renderCanvas();
    if (!blob) {
      showToast('匯出失敗，請重試');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rawName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    closeExportModal();
    showToast(`已匯出 ${rawName}.${ext}`);
  }, fmt, q);
}

/* ============================================================
   PWA Registration & Install Prompt
   ============================================================ */
function setupPWA() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    dom['pwa-status-text'].textContent = '安裝 App';
    dom['pwa-status-btn'].title = '點擊將 Lumina Studio 安裝到桌面或主畫面';
  });

  dom['pwa-status-btn'].addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) {
      showToast('已支援離線快取，可從瀏覽器選單加到主畫面');
      return;
    }
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    if (res.outcome === 'accepted') {
      dom['pwa-status-text'].textContent = '已安裝';
      showToast('Lumina Studio 已安裝完成');
    }
    state.deferredInstallPrompt = null;
  });
}

/* ============================================================
   Global UI Binding & Init
   ============================================================ */
function bindGlobalEvents() {
  // File import
  dom['image-file-input'].addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadImageFile(file);
    e.target.value = '';
  });

  // Drag & Drop import
  let dragDepth = 0;
  dom['canvas-stage'].addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    dom['drop-overlay'].hidden = false;
  });
  dom['canvas-stage'].addEventListener('dragover', (e) => e.preventDefault());
  dom['canvas-stage'].addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dom['drop-overlay'].hidden = true;
  });
  dom['canvas-stage'].addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dom['drop-overlay'].hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) loadImageFile(file);
  });

  // Tool switching
  dom['tool-rail'].querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTool = btn.dataset.tool;
      dom['tool-rail'].querySelectorAll('.tool-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        if (active) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
        b.querySelector('.material-symbols-outlined').classList.toggle('fill-icon', active);
      });
      dom['inspector-panel'].classList.remove('collapsed', 'sheet-collapsed');
      dom['inspector-toggle-btn'].setAttribute('aria-expanded', 'true');
      renderInspector();
      renderCanvas();
    });
  });

  // Layout mode switcher
  document.querySelectorAll('[data-layout-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLayout(btn.dataset.layoutBtn);
      showToast(btn.dataset.layoutBtn === 'classic' ? '已切換為經典版型' : '已切換為專注畫布');
    });
  });

  // Focus mode inspector toggle
  dom['inspector-toggle-btn'].addEventListener('click', () => {
    const collapsed = dom['inspector-panel'].classList.toggle('collapsed');
    dom['inspector-toggle-btn'].setAttribute('aria-expanded', String(!collapsed));
  });
  dom['panel-close-btn'].addEventListener('click', () => {
    dom['inspector-panel'].classList.add('collapsed');
    dom['inspector-toggle-btn'].setAttribute('aria-expanded', 'false');
  });

  // Mobile sheet handle
  dom['sheet-handle'].addEventListener('click', () => {
    dom['inspector-panel'].classList.toggle('sheet-collapsed');
  });

  // Theme popover
  dom['theme-btn'].addEventListener('click', (e) => {
    e.stopPropagation();
    const open = dom['theme-popover'].hidden;
    dom['theme-popover'].hidden = !open;
    dom['theme-btn'].setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.theme-option').forEach((opt) => {
    opt.addEventListener('click', () => {
      applyTheme(opt.dataset.themeValue);
      dom['theme-popover'].hidden = true;
      dom['theme-btn'].setAttribute('aria-expanded', 'false');
    });
  });
  document.addEventListener('click', (e) => {
    if (!dom['theme-popover'].hidden && !dom['theme-popover'].contains(e.target) && !dom['theme-btn'].contains(e.target)) {
      dom['theme-popover'].hidden = true;
      dom['theme-btn'].setAttribute('aria-expanded', 'false');
    }
  });

  // Undo / Redo / Compare / Reset
  dom['undo-btn'].addEventListener('click', undo);
  dom['redo-btn'].addEventListener('click', redo);
  dom['compare-btn'].addEventListener('click', toggleCompare);
  dom['footer-compare-btn'].addEventListener('click', toggleCompare);
  dom['tool-reset-btn'].addEventListener('click', resetCurrentTool);
  dom['footer-reset-all-btn'].addEventListener('click', resetAll);

  // Zoom controls
  dom['zoom-out-btn'].addEventListener('click', () => {
    state.zoom = Math.max(0.4, Number((state.zoom - 0.15).toFixed(2)));
    renderCanvas();
  });
  dom['zoom-in-btn'].addEventListener('click', () => {
    state.zoom = Math.min(2.5, Number((state.zoom + 0.15).toFixed(2)));
    renderCanvas();
  });
  dom['zoom-fit-btn'].addEventListener('click', () => {
    state.zoom = 1;
    renderCanvas();
  });

  // Export modal
  dom['export-btn'].addEventListener('click', openExportModal);
  dom['export-close-btn'].addEventListener('click', closeExportModal);
  dom['export-cancel-btn'].addEventListener('click', closeExportModal);
  dom['export-confirm-btn'].addEventListener('click', downloadCanvasImage);
  dom['export-format'].addEventListener('change', () => {
    dom['export-quality-field'].hidden = dom['export-format'].value === 'image/png';
  });
  dom['export-quality'].addEventListener('input', () => {
    dom['export-quality-val'].textContent = `${dom['export-quality'].value}%`;
  });
  dom['export-modal'].addEventListener('click', (e) => {
    if (e.target === dom['export-modal']) closeExportModal();
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      redo();
    } else if (e.key === 'Escape') {
      closeExportModal();
      dom['theme-popover'].hidden = true;
    }
  });
}

function init() {
  cacheDom();
  applyTheme(state.theme);
  applyLayout(state.layout);
  state.sourceCanvas = createDemoPortraitCanvas();
  pushHistory();
  bindGlobalEvents();
  bindCanvasPointerEvents();
  renderInspector();
  renderCanvas();
  setupPWA();
}

init();
