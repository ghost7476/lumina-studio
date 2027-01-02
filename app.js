/* ============================================================
   Lumina Studio — Web & PWA Photo Editor
   Pure client-side HTML5 Canvas engine (zero dependencies)
   ============================================================ */

import {
  detectFaces,
  segmentPerson,
  analyzeFaceProfiles,
  applySkinMaskBeauty,
  applyFaceWarpWebGL,
  drawFaceLandmarksOverlay
} from './face-beauty.js';
import {
  renderColorPipelineWebGL,
  parseCubeLut,
  createProceduralLut3D
} from './webgl-engine.js';
import {
  analyzePhotoStats,
  computeAutoEnhance,
  drawHistogramCanvas,
  applySeamlessSpotHealing
} from './smart-engine.js';
import {
  parseExifFromBuffer,
  renderExifFrame,
  buildCurveLut256,
  sampleMonotoneCurve,
  isCurveIdentity,
  CURVE_PRESETS,
  applyPortraitBackgroundEffect,
  loadCustomPresets,
  saveCustomPreset,
  deleteCustomPreset,
  saveDraftToDB,
  loadDraftFromDB,
  clearDraftFromDB
} from './studio-pro.js';

const HSL_CHANNELS = [
  { name: '紅', hex: '#E04F5F' },
  { name: '橘（膚色）', hex: '#F08C4B' },
  { name: '黃', hex: '#E6C245' },
  { name: '綠', hex: '#54A867' },
  { name: '青', hex: '#3BAAB5' },
  { name: '藍', hex: '#4B7FE0' },
  { name: '紫', hex: '#8C64D9' },
  { name: '洋紅', hex: '#D95AA0' }
];

const BUILTIN_LUTS = [
  { id: 'lut-kodak-2383', name: '電影柯達 2383' },
  { id: 'lut-fuji-eterna', name: '富士 Eterna 底片' }
];

const createDefaultHsl = () => Array.from({ length: 8 }, () => ({ h: 0, s: 0, l: 0 }));

const TOOL_META = {
  crop: { label: '裁切', icon: 'crop', badge: '裁切與旋轉' },
  filter: { label: '濾鏡', icon: 'photo_filter', badge: '濾鏡即時預覽' },
  adjust: { label: '調色', icon: 'tune', badge: '調色即時預覽' },
  beauty: { label: '美顏', icon: 'face_retouching_natural', badge: '美顏即時預覽' },
  overlay: { label: '文字/貼紙', icon: 'text_fields', badge: '拖曳文字或貼紙調整位置' },
  draw: { label: '畫筆', icon: 'brush', badge: '在照片上自由塗鴉' },
  mosaic: { label: '馬賽克', icon: 'blur_on', badge: '在畫布塗抹馬賽克' },
  collage: { label: '拼圖', icon: 'dashboard', badge: '多圖拼圖模式' },
  social: { label: '配圖/相框', icon: 'aspect_ratio', badge: '社群比例與 EXIF 相框' },
  batch: { label: '批次處理', icon: 'dynamic_feed', badge: '批次壓縮與浮水印' }
};

const DRAW_BRUSHES = [
  { id: 'pen', name: '畫筆', icon: 'draw' },
  { id: 'highlighter', name: '螢光筆', icon: 'stylus_highlighter' },
  { id: 'rainbow', name: '彩虹筆', icon: 'looks' },
  { id: 'glow', name: '發光筆', icon: 'flare' },
  { id: 'eraser', name: '橡皮擦', icon: 'ink_eraser' }
];

const DRAW_COLORS = [
  { hex: '#FF4D6D', name: '草莓紅' },
  { hex: '#FF8C42', name: '橘子橙' },
  { hex: '#FFD166', name: '太陽黃' },
  { hex: '#4ECDC4', name: '薄荷綠' },
  { hex: '#38B000', name: '草地綠' },
  { hex: '#48CAE4', name: '天空藍' },
  { hex: '#3A86FF', name: '寶石藍' },
  { hex: '#9B5DE5', name: '葡萄紫' },
  { hex: '#FF85C0', name: '泡泡粉' },
  { hex: '#FFFFFF', name: '純白' },
  { hex: '#2B2B2B', name: '炭黑' },
  { hex: '#8D5524', name: '可可棕' }
];

const THEME_META_COLOR = {
  'warm-light': '#8C4E3F',
  'clean-light': '#2563EB',
  'soft-dark': '#18191E',
  'warm-dark': '#1A1410'
};

const FILTER_CATEGORIES = [
  { id: 'all', name: '全部' },
  { id: 'portrait', name: '人像' },
  { id: 'film', name: '底片' },
  { id: 'cinema', name: '電影' },
  { id: 'travel', name: '風景美食' }
];

const FILTERS = [
  { id: 'none', name: '原圖', category: 'all', css: '', swatch: 'linear-gradient(135deg,#e8c9b5,#b9846d,#594036)' },

  // 人像與日常柔光 (portrait)
  {
    id: 'warm-cream', name: '暖陽奶油', category: 'portrait',
    css: 'sepia(0.18) saturate(1.12) brightness(1.06) contrast(0.96)',
    swatch: 'linear-gradient(135deg,#fde4c8,#d99a77,#7c5442)',
    overlay: { tintColor: '#FFDDB8', tintMode: 'soft-light', tintAlpha: 0.24 }
  },
  {
    id: 'soft-portrait', name: '柔光人像', category: 'portrait',
    css: 'brightness(1.06) contrast(0.92) saturate(1.06) sepia(0.08)',
    swatch: 'linear-gradient(135deg,#f8dfd6,#e2b0a2,#8b5e57)',
    overlay: { tintColor: '#FFE5DC', tintMode: 'screen', tintAlpha: 0.14 }
  },
  {
    id: 'peach-cream', name: '蜜桃奶油', category: 'portrait',
    css: 'brightness(1.07) contrast(0.91) saturate(1.08) sepia(0.10) hue-rotate(-4deg)',
    swatch: 'linear-gradient(135deg,#ffe2d4,#f2a794,#a8675c)',
    overlay: { tintColor: '#FFC8B4', tintMode: 'soft-light', tintAlpha: 0.32, matte: { color: '#3A2824', alpha: 0.12 } }
  },
  {
    id: 'milk-tea', name: '法式奶茶', category: 'portrait',
    css: 'sepia(0.24) saturate(0.84) brightness(1.03) contrast(0.94)',
    swatch: 'linear-gradient(135deg,#ead8c5,#bfa185,#765c47)',
    overlay: { tintColor: '#D8B899', tintMode: 'soft-light', tintAlpha: 0.30, matte: { color: '#2F2620', alpha: 0.14 } }
  },
  {
    id: 'sakura-glow', name: '初戀粉櫻', category: 'portrait',
    css: 'brightness(1.09) contrast(0.93) saturate(1.05) hue-rotate(-10deg)',
    swatch: 'linear-gradient(135deg,#ffe8f0,#f2b8cb,#9d6b7c)',
    overlay: { splitGradient: ['#FFD1E1', '#FFF0F5'], tintMode: 'soft-light', tintAlpha: 0.36 }
  },
  {
    id: 'morning-mist', name: '晨霧透白', category: 'portrait',
    css: 'brightness(1.12) contrast(0.86) saturate(0.88)',
    swatch: 'linear-gradient(135deg,#f6f7f9,#d9e1e8,#8a9aa8)',
    overlay: { tintColor: '#EEF4FA', tintMode: 'screen', tintAlpha: 0.18, matte: { color: '#2B3238', alpha: 0.16 } }
  },
  {
    id: 'clean-skin', name: '自然素顏', category: 'portrait',
    css: 'brightness(1.05) contrast(1.02) saturate(1.04)',
    swatch: 'linear-gradient(135deg,#fbf1eb,#e5c5b4,#9c7b6b)',
    overlay: { tintColor: '#FFE8DC', tintMode: 'soft-light', tintAlpha: 0.16 }
  },

  // 日系與底片膠捲 (film)
  {
    id: 'japanese', name: '日系清新', category: 'film',
    css: 'brightness(1.08) contrast(0.90) saturate(0.92) hue-rotate(-6deg)',
    swatch: 'linear-gradient(135deg,#d9ebe7,#a3c7c0,#5a7875)',
    overlay: { tintColor: '#C5E6DF', tintMode: 'soft-light', tintAlpha: 0.25 }
  },
  {
    id: 'vintage', name: '復古膠片', category: 'film',
    css: 'sepia(0.42) contrast(1.08) brightness(0.97) saturate(0.88)',
    swatch: 'linear-gradient(135deg,#d8be98,#9c714c,#423225)',
    overlay: { tintColor: '#C79B68', tintMode: 'soft-light', tintAlpha: 0.28, vignette: 0.26 }
  },
  {
    id: 'fuji-classic', name: '富士青綠', category: 'film',
    css: 'contrast(1.06) saturate(0.94) brightness(1.01) hue-rotate(-8deg)',
    swatch: 'linear-gradient(135deg,#d6e7e0,#5d8c82,#223d3a)',
    overlay: { splitGradient: ['#CFE8DF', '#1F5C58'], tintMode: 'soft-light', tintAlpha: 0.34, matte: { color: '#1E2D2B', alpha: 0.10 } }
  },
  {
    id: 'kodak-gold', name: '柯達金黃', category: 'film',
    css: 'sepia(0.28) saturate(1.18) brightness(1.04) contrast(1.06)',
    swatch: 'linear-gradient(135deg,#fce39f,#d99a3e,#6e4318)',
    overlay: { tintColor: '#FFCA6B', tintMode: 'soft-light', tintAlpha: 0.32, vignette: 0.16 }
  },
  {
    id: 'polaroid-fade', name: '拍立得微褪', category: 'film',
    css: 'contrast(0.86) brightness(1.04) saturate(0.82) sepia(0.20)',
    swatch: 'linear-gradient(135deg,#ebe6d1,#9caea5,#4c4d44)',
    overlay: { splitGradient: ['#F2E6BE', '#3A6B69'], tintMode: 'soft-light', tintAlpha: 0.28, matte: { color: '#333630', alpha: 0.24 }, vignette: 0.18 }
  },
  {
    id: 'showa-retro', name: '昭和懷舊', category: 'film',
    css: 'sepia(0.48) contrast(1.14) brightness(0.94) saturate(0.92)',
    swatch: 'linear-gradient(135deg,#d4a97d,#8a5330,#382218)',
    overlay: { tintColor: '#A96B3D', tintMode: 'overlay', tintAlpha: 0.22, matte: { color: '#291B14', alpha: 0.16 }, vignette: 0.40 }
  },
  {
    id: 'hk-neon-90s', name: '港風夜色', category: 'film',
    css: 'contrast(1.18) saturate(1.12) brightness(0.95) hue-rotate(-10deg)',
    swatch: 'linear-gradient(135deg,#4ea89e,#8a3236,#18242b)',
    overlay: { splitGradient: ['#28A096', '#9E2A2B'], tintMode: 'soft-light', tintAlpha: 0.44, vignette: 0.32 }
  },

  // 電影與氛圍感 (cinema)
  {
    id: 'mono', name: '黑白電影', category: 'cinema',
    css: 'grayscale(1) contrast(1.18) brightness(1.02)',
    swatch: 'linear-gradient(135deg,#e5e7eb,#737373,#171717)',
    overlay: { vignette: 0.24 }
  },
  {
    id: 'cool-city', name: '冷調城市', category: 'cinema',
    css: 'contrast(1.10) saturate(0.90) hue-rotate(14deg) brightness(0.99)',
    swatch: 'linear-gradient(135deg,#cbd5e1,#64748b,#1e293b)',
    overlay: { tintColor: '#6D8DB8', tintMode: 'soft-light', tintAlpha: 0.22 }
  },
  {
    id: 'teal-orange', name: '青橙電影', category: 'cinema',
    css: 'contrast(1.16) saturate(1.18) brightness(0.98)',
    swatch: 'linear-gradient(135deg,#f29c50,#2b8a91,#0e2d36)',
    overlay: { splitGradient: ['#FF9A4D', '#0D7A8A'], tintMode: 'soft-light', tintAlpha: 0.48, vignette: 0.24 }
  },
  {
    id: 'cyber-neon', name: '賽博霓虹', category: 'cinema',
    css: 'contrast(1.22) saturate(1.42) brightness(0.96)',
    swatch: 'linear-gradient(135deg,#ff4fd8,#4f7cff,#120e36)',
    overlay: { splitGradient: ['#EC4899', '#2563EB'], tintMode: 'overlay', tintAlpha: 0.32, vignette: 0.30 }
  },
  {
    id: 'nordic-matte', name: '北歐冷淡', category: 'cinema',
    css: 'saturate(0.68) contrast(0.92) brightness(1.03)',
    swatch: 'linear-gradient(135deg,#dde3e8,#8d9eab,#3f4d59)',
    overlay: { tintColor: '#8CA3B5', tintMode: 'soft-light', tintAlpha: 0.28, matte: { color: '#262E36', alpha: 0.20 } }
  },
  {
    id: 'morandi-soft', name: '莫蘭迪灰', category: 'cinema',
    css: 'saturate(0.62) contrast(0.88) brightness(1.02) sepia(0.08)',
    swatch: 'linear-gradient(135deg,#d8cec8,#9d918b,#5e5652)',
    overlay: { tintColor: '#B5A8A0', tintMode: 'soft-light', tintAlpha: 0.26, matte: { color: '#332E2B', alpha: 0.22 } }
  },
  {
    id: 'golden-hour', name: '日落餘暉', category: 'cinema',
    css: 'sepia(0.24) saturate(1.26) brightness(1.03) contrast(1.05)',
    swatch: 'linear-gradient(135deg,#ffcb7d,#e87a4a,#6b3124)',
    overlay: { splitGradient: ['#FFB347', '#D95B43'], tintMode: 'soft-light', tintAlpha: 0.42, vignette: 0.18 }
  },

  // 風景、美食與藝術 (travel)
  {
    id: 'forest-moody', name: '森林森系', category: 'travel',
    css: 'brightness(0.94) contrast(1.10) saturate(0.88) hue-rotate(-14deg)',
    swatch: 'linear-gradient(135deg,#8ea382,#3c5e42,#1f2d22)',
    overlay: { splitGradient: ['#6E8F64', '#2C3D28'], tintMode: 'soft-light', tintAlpha: 0.36, vignette: 0.28 }
  },
  {
    id: 'ocean-breeze', name: '海島藍調', category: 'travel',
    css: 'brightness(1.06) saturate(1.22) contrast(1.04) hue-rotate(8deg)',
    swatch: 'linear-gradient(135deg,#7dd3fc,#0ea5e9,#d6c39c)',
    overlay: { splitGradient: ['#38BDF8', '#E9D5A1'], tintMode: 'soft-light', tintAlpha: 0.30 }
  },
  {
    id: 'foodie-vivid', name: '美食增色', category: 'travel',
    css: 'brightness(1.05) contrast(1.08) saturate(1.32) sepia(0.10)',
    swatch: 'linear-gradient(135deg,#ffd180,#e85d3f,#7a2e1d)',
    overlay: { tintColor: '#FFAA66', tintMode: 'soft-light', tintAlpha: 0.24 }
  },
  {
    id: 'silver-noir', name: '高反差銀鹽', category: 'travel',
    css: 'grayscale(1) contrast(1.48) brightness(0.96)',
    swatch: 'linear-gradient(135deg,#f5f5f5,#4a4a4a,#0a0a0a)',
    overlay: { vignette: 0.38 }
  },
  {
    id: 'sepia-mono', name: '暖褐古典黑白', category: 'travel',
    css: 'grayscale(1) sepia(0.36) contrast(1.14) brightness(1.01)',
    swatch: 'linear-gradient(135deg,#e5d8c8,#8c735b,#2e231a)',
    overlay: { tintColor: '#C4A484', tintMode: 'soft-light', tintAlpha: 0.22, vignette: 0.28 }
  }
];

const STICKER_CATEGORIES = [
  { id: 'all', name: '全部' },
  { id: 'daily', name: '日常氛圍' },
  { id: 'cute', name: '可愛打卡' }
];

const IMAGE_STICKERS = [
  { id: 'sparkles', name: '閃耀星光', category: 'daily', src: './assets/stickers/sparkles.png' },
  { id: 'heart', name: '緞帶愛心', category: 'daily', src: './assets/stickers/heart.png' },
  { id: 'latte', name: '冰拿鐵', category: 'daily', src: './assets/stickers/latte.png' },
  { id: 'camera', name: '復古相機', category: 'daily', src: './assets/stickers/camera.png' },
  { id: 'bow', name: '粉嫩蝴蝶結', category: 'daily', src: './assets/stickers/bow.png' },
  { id: 'bouquet', name: '小花束', category: 'daily', src: './assets/stickers/bouquet.png' },
  { id: 'sun-cloud', name: '暖陽雲朵', category: 'daily', src: './assets/stickers/sun-cloud.png' },
  { id: 'polaroid', name: '拍立得', category: 'daily', src: './assets/stickers/polaroid.png' },
  { id: 'sakura', name: '櫻花', category: 'daily', src: './assets/stickers/sakura.png' },
  { id: 'good-day', name: 'GOOD DAY', category: 'cute', src: './assets/stickers/good-day.png' },
  { id: 'daily-stamp', name: 'DAILY 郵票', category: 'cute', src: './assets/stickers/daily-stamp.png' },
  { id: 'cat', name: '小奶油貓', category: 'cute', src: './assets/stickers/cat.png' },
  { id: 'bear', name: '泰迪小熊', category: 'cute', src: './assets/stickers/bear.png' },
  { id: 'rainbow', name: '星光彩虹', category: 'cute', src: './assets/stickers/rainbow.png' },
  { id: 'crown', name: '珍珠小皇冠', category: 'cute', src: './assets/stickers/crown.png' },
  { id: 'sunglasses', name: '復古墨鏡', category: 'cute', src: './assets/stickers/sunglasses.png' },
  { id: 'cake', name: '草莓蛋糕', category: 'cute', src: './assets/stickers/cake.png' },
  { id: 'love-bubble', name: '愛心對話框', category: 'cute', src: './assets/stickers/love-bubble.png' }
];

const LIP_COLORS = [
  { id: 'adaptive', hex: null, name: '原生提亮（依本圖唇色）' },
  { id: 'bean', hex: '#C46D6A', name: '豆沙粉' },
  { id: 'peach', hex: '#DC6B4A', name: '暖元氣橘' },
  { id: 'rose', hex: '#B54858', name: '復古玫紅' }
];

const BEAUTY_PRESETS = [
  {
    id: 'natural',
    name: '自然微修',
    values: {
      smooth: 25, whiten: 12, faceLight: 15, antiShine: 15,
      darkCircles: 35, nasolabial: 20, contour: 0,
      slim: 0, lift: 0, eye: 0, slimNose: 0,
      eyeBrighten: 30, browEnhance: 10, blush: 0, lipTint: 0, teethWhiten: 0
    }
  },
  {
    id: 'clean-matte',
    name: '俐落質感',
    values: {
      smooth: 18, whiten: 8, faceLight: 22, antiShine: 30,
      darkCircles: 45, nasolabial: 25, contour: 22,
      slim: 15, lift: 15, eye: 0, slimNose: 0,
      eyeBrighten: 25, browEnhance: 42, blush: 0, lipTint: 0, teethWhiten: 20
    }
  },
  {
    id: 'portrait',
    name: '通透寫真',
    values: {
      smooth: 42, whiten: 28, faceLight: 35, antiShine: 25,
      darkCircles: 50, nasolabial: 30, contour: 25,
      slim: 20, lift: 20, eye: 15, slimNose: 12,
      eyeBrighten: 42, browEnhance: 20, blush: 18, lipTint: 14, teethWhiten: 25
    }
  },
  {
    id: 'vitality',
    name: '元氣自拍',
    values: {
      smooth: 35, whiten: 22, faceLight: 30, antiShine: 20,
      darkCircles: 40, nasolabial: 20, contour: 20,
      slim: 30, lift: 28, eye: 25, slimNose: 15,
      eyeBrighten: 48, browEnhance: 22, blush: 22, lipTint: 16, teethWhiten: 30
    }
  }
];

const SOCIAL_PRESETS = [
  { id: 'none', name: '原始比例', ratio: null },
  { id: 'ig-post', name: 'IG 貼文 1:1', ratio: 1 },
  { id: 'ig-story', name: 'IG 限動 9:16', ratio: 9 / 16 },
  { id: 'threads', name: 'Threads 4:5', ratio: 4 / 5 },
  { id: 'yt-thumb', name: 'YT 縮圖 16:9', ratio: 16 / 9 }
];

const createDefaultCurves = () => ({
  rgb: [[0, 0], [1, 1]],
  r: [[0, 0], [1, 1]],
  g: [[0, 0], [1, 1]],
  b: [[0, 0], [1, 1]]
});

const createDefaultGrade = () => ({
  shadowHue: 210,
  shadowSat: 0,
  midHue: 40,
  midSat: 0,
  highHue: 38,
  highSat: 0
});

const DEFAULT_PARAMS = () => ({
  beauty: {
    smooth: 25,
    texturePreserve: 60,
    whiten: 15,
    faceLight: 0,
    antiShine: 0,
    darkCircles: 0,
    nasolabial: 0,
    contour: 0,
    eyeBrighten: 0,
    browEnhance: 0,
    blush: 0,
    lipTint: 0,
    lipColor: 'adaptive',
    teethWhiten: 0,
    lift: 0,
    slim: 0,
    eye: 0,
    slimNose: 0,
    autoBlemish: false,
    manualSpot: false,
    protectBg: true,
    bokeh: 0,
    bgExposure: 0,
    bgSat: 0,
    cutoutMode: 'original',
    cutoutColor: '#FFFFFF'
  },
  filter: {
    id: 'none',
    intensity: 80,
    lutId: 'none'
  },
  adjust: {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    dehaze: 0,
    clarity: 0,
    vibrance: 0,
    saturation: 0,
    warmth: 0,
    tint: 0,
    vignette: 0,
    grain: 0,
    bloom: 0,
    halation: 0,
    hsl: createDefaultHsl(),
    curves: createDefaultCurves(),
    grade: createDefaultGrade()
  },
  crop: {
    ratio: 'free',
    rotate: 0,
    straighten: 0,
    flipX: false
  },
  overlay: {
    items: []
  },
  draw: {
    brush: 'pen',
    color: '#FF4D6D',
    size: 12,
    opacity: 100,
    strokes: []
  },
  mosaic: {
    brushSize: 32,
    blockSize: 16,
    strokes: []
  },
  social: {
    preset: 'none',
    bgColor: '#FFF8F5',
    frameStyle: 'none',
    frameCamera: '',
    frameMeta: '',
    frameDot: true
  },
  spots: []
});

const state = {
  theme: localStorage.getItem('lumina-theme') || 'warm-light',
  layout: localStorage.getItem('lumina-layout') || 'classic',
  mode: localStorage.getItem('lumina-mode') || (window.innerWidth <= 900 ? 'easy' : 'pro'),
  easyTab: 'beauty',
  easyBeautyPreset: null,
  activeTool: 'beauty',
  comparing: false,
  compareSplit: 0.5,
  isDraggingCompare: false,
  compareOrigCanvas: null,
  compareEditedCanvas: null,
  zoom: 1,
  panX: 0,
  panY: 0,
  isPanning: false,
  panStart: { x: 0, y: 0, panX: 0, panY: 0 },
  spaceHeld: false,
  imageName: 'Lumina_範例人像.jpg',
  sourceCanvas: null,
  params: DEFAULT_PARAMS(),
  history: [],
  historyIndex: -1,
  draggingOverlayId: null,
  dragOffset: { x: 0, y: 0 },
  isPaintingMosaic: false,
  activeMosaicStroke: null,
  isPaintingDraw: false,
  activeDrawStroke: null,
  selectedColor: '#FFFFFF',
  overlayDraftText: '暖陽日常',
  overlayDraftSize: 56,
  stickerTab: 'all',
  stickerDraftSize: 150,
  stickerImgCache: {},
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
  personMaskCanvas: null,
  faceProfile: null,
  faceProfiles: [],
  faceStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'none' | 'error'
  faceCacheKey: '',
  showLandmarks: false,
  sourceVersion: 0,
  exporting: false,
  filterCategory: 'all',
  beautyTab: 'skin',
  spotBrushSize: 14,
  spotStrength: 78,
  spotMode: 'auto', // 'auto' | 'color'
  suggestedSkinColors: ['#E8C2A8', '#DCAD90', '#CFA082'],
  spotColor: '#DCAD90',
  adjustTab: 'basic',
  activeHslIndex: 1,
  photoStats: null,
  smartBannerDismissed: false,
  customLut: null,
  proceduralLuts: {},
  userImportedCount: 0,
  curveChannel: 'rgb',
  customPresets: loadCustomPresets(),
  copiedRecipe: null,
  exif: null,
  selectedOverlayId: null,
  overlayDragMode: null, // 'move' | 'scale' | 'rotate'
  overlayDragStart: null,
  snapGuideX: false,
  snapGuideY: false,
  peekingOriginal: false,
  overlayDraftStyle: 'plain', // 'plain' | 'pill' | 'outline'
  overlayDraftFont: 'sans', // 'sans' | 'serif' | 'mono'
  bgSegmenting: false,
  pendingDraft: null,
  draftSaveTimer: null,
  batchPresetId: 'none'
};

// DOM references
const dom = {};

function cacheDom() {
  const ids = [
    'brand-menu-btn', 'brand-popover', 'mobile-pwa-btn', 'mobile-pwa-text',
    'image-file-input', 'pwa-status-btn', 'pwa-status-text',
    'undo-btn', 'redo-btn', 'auto-enhance-btn', 'compare-btn',
    'theme-btn', 'theme-popover', 'shortcuts-btn', 'export-btn',
    'tool-rail', 'canvas-stage', 'canvas-viewport', 'canvas-frame',
    'draft-banner', 'draft-restore-btn', 'draft-dismiss-btn', 'draft-banner-text',
    'smart-banner', 'smart-banner-apply', 'smart-banner-text', 'smart-banner-close',
    'editor-canvas', 'compare-badge', 'compare-divider', 'compare-handle', 'mode-badge', 'mode-badge-text', 'drop-overlay',
    'image-name', 'image-dims', 'stage-hint',
    'zoom-out-btn', 'zoom-in-btn', 'zoom-fit-btn', 'zoom-label',
    'inspector-panel', 'sheet-handle', 'inspector-icon', 'inspector-title',
    'tool-reset-btn', 'inspector-body',
    'footer-compare-btn', 'footer-reset-all-btn',
    'export-modal', 'export-close-btn', 'export-cancel-btn', 'export-copy-btn', 'export-confirm-btn',
    'export-filename', 'export-format', 'export-quality-field', 'export-quality',
    'export-quality-val', 'export-meta',
    'shortcuts-modal', 'shortcuts-close-btn', 'shortcuts-ok-btn',
    'toast'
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

function isOverlayActive() {
  return state.activeTool === 'overlay' || (state.mode === 'easy' && state.easyTab === 'sticker');
}

function isDrawBrushActive() {
  return state.activeTool === 'draw' || (state.mode === 'easy' && state.easyTab === 'draw');
}

function applyMode(mode, { persist = true, silent = false } = {}) {
  if (mode !== 'easy' && mode !== 'pro') mode = 'pro';
  state.mode = mode;
  document.documentElement.setAttribute('data-mode', mode);
  if (persist) {
    try { localStorage.setItem('lumina-mode', mode); } catch { /* ignore */ }
  }
  document.querySelectorAll('[data-mode-btn]').forEach((btn) => {
    const active = btn.dataset.modeBtn === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (dom['inspector-panel']) {
    dom['inspector-panel'].classList.remove('collapsed', 'sheet-collapsed');
  }
  renderInspector();
  renderCanvas();
  if (!silent) {
    showToast(mode === 'easy' ? '已切換為「一鍵模式」（小白快速修圖）' : '已切換為「專業模式」（完整工作站）');
  }
}

function applyLayout() {
  state.layout = 'classic';
  document.documentElement.setAttribute('data-layout', 'classic');
  if (dom['inspector-panel']) {
    dom['inspector-panel'].classList.remove('collapsed');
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
  scheduleDraftSave();
}

function scheduleDraftSave() {
  if (!state.sourceCanvas) return;
  if (state.userImportedCount === 0 && state.history.length < 2) return;
  clearTimeout(state.draftSaveTimer);
  state.draftSaveTimer = setTimeout(() => {
    try {
      const draft = {
        imageName: state.imageName,
        params: cloneParams(state.params),
        exif: state.exif || null,
        savedAt: Date.now(),
        sourceDataUrl: state.userImportedCount > 0
          ? state.sourceCanvas.toDataURL('image/jpeg', 0.84)
          : null
      };
      saveDraftToDB(draft);
    } catch {
      // ignore draft serialization errors
    }
  }, 900);
}

function mergeParamsWithDefaults(saved) {
  const def = DEFAULT_PARAMS();
  if (!saved || typeof saved !== 'object') return def;
  const merged = {
    ...def,
    ...saved,
    beauty: { ...def.beauty, ...(saved.beauty || {}) },
    filter: { ...def.filter, ...(saved.filter || {}) },
    adjust: {
      ...def.adjust,
      ...(saved.adjust || {}),
      hsl: Array.isArray(saved.adjust?.hsl) && saved.adjust.hsl.length === 8
        ? saved.adjust.hsl
        : def.adjust.hsl,
      curves: saved.adjust?.curves ? { ...def.adjust.curves, ...saved.adjust.curves } : def.adjust.curves,
      grade: saved.adjust?.grade ? { ...def.adjust.grade, ...saved.adjust.grade } : def.adjust.grade
    },
    crop: { ...def.crop, ...(saved.crop || {}) },
    overlay: { ...def.overlay, ...(saved.overlay || {}) },
    draw: {
      ...def.draw,
      ...(saved.draw || {}),
      strokes: Array.isArray(saved.draw?.strokes) ? saved.draw.strokes : []
    },
    mosaic: { ...def.mosaic, ...(saved.mosaic || {}) },
    social: { ...def.social, ...(saved.social || {}) },
    spots: Array.isArray(saved.spots) ? saved.spots : []
  };
  return merged;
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
  // Parse JPEG EXIF asynchronously without blocking image display
  state.exif = null;
  if (file.arrayBuffer) {
    file.arrayBuffer().then((buf) => {
      const exif = parseExifFromBuffer(buf);
      if (exif) {
        state.exif = exif;
        if (!state.params.social.frameCamera && exif.cameraLine) {
          state.params.social.frameCamera = exif.cameraLine;
        }
        if (!state.params.social.frameMeta && exif.metaLine) {
          state.params.social.frameMeta = exif.metaLine;
        }
        if (state.activeTool === 'social') {
          renderInspector();
          if (state.params.social.frameStyle !== 'none') renderCanvas();
        }
      }
    }).catch(() => {});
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
      state.userImportedCount += 1;
      state.detectedFaces = [];
      state.personMaskCanvas = null;
      state.faceProfile = null;
      state.faceProfiles = [];
      state.faceCacheKey = '';
      state.faceStatus = 'idle';
      state.showLandmarks = false;
      state.smartBannerDismissed = false;
      state.selectedOverlayId = null;
      state.imageName = file.name || 'clipboard-image.png';
      state.params = DEFAULT_PARAMS();
      if (state.exif) {
        state.params.social.frameCamera = state.exif.cameraLine || '';
        state.params.social.frameMeta = state.exif.metaLine || '';
      }
      state.history = [];
      state.historyIndex = -1;
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      updateSmartDiagnosis(c);
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(`已匯入：${state.imageName}`);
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

function updateSmartDiagnosis(canvas) {
  const stats = analyzePhotoStats(canvas);
  state.photoStats = stats;
  if (!dom['smart-banner']) return;
  if (stats && stats.diagnosis && !state.smartBannerDismissed) {
    dom['smart-banner-text'].textContent = stats.diagnosis.suggestionLabel;
    dom['smart-banner'].hidden = false;
  } else {
    dom['smart-banner'].hidden = true;
  }
}

function getActiveLutObject() {
  const lutId = state.params.filter.lutId;
  if (!lutId || lutId === 'none') return null;
  if (lutId === 'custom') return state.customLut;
  if (!state.proceduralLuts[lutId]) {
    state.proceduralLuts[lutId] = createProceduralLut3D(lutId);
  }
  return state.proceduralLuts[lutId];
}

function applySmartAutoEnhance() {
  if (!state.sourceCanvas) return;
  const stats = state.photoStats || analyzePhotoStats(state.sourceCanvas);
  const { adjustPatch, reasons } = computeAutoEnhance(stats, {
    hasFaces: state.detectedFaces.length > 0,
    faceLum: state.faceProfile ? state.faceProfile.skinLum : null
  });
  Object.assign(state.params.adjust, adjustPatch);
  if (dom['smart-banner']) dom['smart-banner'].hidden = true;
  state.smartBannerDismissed = true;
  pushHistory();
  if (state.activeTool === 'adjust') renderInspector();
  renderCanvas();
  showToast(`已智慧調色：${reasons.join('、')}`);
}

function switchActiveTool(toolId) {
  state.activeTool = toolId;
  dom['tool-rail'].querySelectorAll('.tool-btn').forEach((b) => {
    const active = b.dataset.tool === toolId;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
    b.querySelector('.material-symbols-outlined').classList.toggle('fill-icon', active);
  });
  dom['inspector-panel'].classList.remove('collapsed', 'sheet-collapsed');
  renderInspector();
  renderCanvas();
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
    state.personMaskCanvas = null;
    state.faceProfile = null;
    state.faceProfiles = [];
    state.faceStatus = faces.length > 0 ? 'ready' : 'none';
    if (faces.length === 0) {
      state.showLandmarks = false;
      // Smart auto-route: non-portrait imported photos switch gently to 調色
      if (state.userImportedCount > 0 && state.activeTool === 'beauty') {
        switchActiveTool('adjust');
        showToast('未偵測到人臉，已自動切換至「調色」工具');
        return;
      }
    } else {
      const profiles = analyzeFaceProfiles(snap, faces);
      state.faceProfiles = profiles;
      state.faceProfile = profiles[0] || null;
      if (profiles[0]) {
        state.suggestedSkinColors = profiles[0].suggestedSkinColors;
        state.spotColor = profiles[0].suggestedSkinColors[1];
      }
      const mask = await segmentPerson(snap, faces);
      if (state.faceCacheKey !== cacheKey) return;
      state.personMaskCanvas = mask;
    }
  } catch {
    if (state.faceCacheKey !== cacheKey) return;
    state.detectedFaces = [];
    state.personMaskCanvas = null;
    state.faceProfile = null;
    state.faceProfiles = [];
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

function applyFilterGradeOverlay(ctx, preset, intensity, drawRect) {
  if (!preset || !preset.overlay || intensity <= 0) return;
  const ov = preset.overlay;
  const { x, y, w, h } = drawRect;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Matte lifted blacks (for film / Polaroid / Nordic / Morandi styles)
  if (ov.matte && ov.matte.alpha > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighten';
    ctx.globalAlpha = Math.max(0, Math.min(1, ov.matte.alpha * intensity));
    ctx.fillStyle = ov.matte.color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Split-tone gradient or solid color tint
  if (ov.splitGradient && ov.splitGradient.length === 2) {
    ctx.save();
    ctx.globalCompositeOperation = ov.tintMode || 'soft-light';
    ctx.globalAlpha = Math.max(0, Math.min(1, (ov.tintAlpha || 0.25) * intensity));
    const grad = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
    grad.addColorStop(0, ov.splitGradient[0]);
    grad.addColorStop(1, ov.splitGradient[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  } else if (ov.tintColor) {
    ctx.save();
    ctx.globalCompositeOperation = ov.tintMode || 'soft-light';
    ctx.globalAlpha = Math.max(0, Math.min(1, (ov.tintAlpha || 0.2) * intensity));
    ctx.fillStyle = ov.tintColor;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Optional preset vignette
  if (ov.vignette && ov.vignette > 0) {
    ctx.save();
    const vg = ctx.createRadialGradient(
      x + w / 2, y + h / 2, Math.min(w, h) * 0.30,
      x + w / 2, y + h / 2, Math.max(w, h) * 0.72
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(18,12,8,${Math.min(0.85, ov.vignette * intensity).toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  ctx.restore();
}

function clampPan() {
  if (state.zoom <= 1) {
    state.panX = 0;
    state.panY = 0;
    return;
  }
  const vp = dom['canvas-viewport'];
  const frame = dom['canvas-frame'];
  if (!vp || !frame) return;
  const scaledW = frame.offsetWidth * state.zoom;
  const scaledH = frame.offsetHeight * state.zoom;
  const maxX = Math.max(0, (scaledW - vp.clientWidth) / 2 + 80);
  const maxY = Math.max(0, (scaledH - vp.clientHeight) / 2 + 80);
  state.panX = Math.max(-maxX, Math.min(maxX, state.panX));
  state.panY = Math.max(-maxY, Math.min(maxY, state.panY));
}

function applyViewportTransform() {
  clampPan();
  const frame = dom['canvas-frame'];
  const vp = dom['canvas-viewport'];
  const canvas = dom['editor-canvas'];
  if (!frame || !vp || !canvas) return;

  canvas.style.transform = '';
  frame.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;

  const isDrawTool = isDrawBrushActive() || state.activeTool === 'mosaic' || (state.activeTool === 'beauty' && state.params.beauty.manualSpot);
  const isOverlayTool = isOverlayActive() && state.params.overlay.items.length > 0;
  const showGrab = state.spaceHeld || (state.zoom > 1 && !isDrawTool && !isOverlayTool);

  vp.classList.toggle('cursor-grabbing', state.isPanning);
  vp.classList.toggle('cursor-grab', !state.isPanning && showGrab);
  canvas.classList.toggle('cursor-crosshair', !state.spaceHeld && !state.isPanning && isDrawTool);
  canvas.classList.toggle('cursor-move', !state.spaceHeld && !state.isPanning && isOverlayTool && !isDrawTool);

  if (dom['zoom-label']) {
    dom['zoom-label'].textContent = `${Math.round(state.zoom * 100)}%`;
  }
}

function compositeCompareSplit() {
  const canvas = dom['editor-canvas'];
  const orig = state.compareOrigCanvas;
  const edited = state.compareEditedCanvas;
  if (!canvas || !orig || !edited) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const splitX = Math.max(0, Math.min(w, Math.round(w * state.compareSplit)));

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(edited, 0, 0);
  if (splitX > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    ctx.drawImage(orig, 0, 0);
    ctx.restore();
  }
  if (dom['compare-divider']) {
    dom['compare-divider'].style.setProperty('--split', `${(state.compareSplit * 100).toFixed(2)}%`);
  }
}

function getStickerImage(src) {
  if (!src) return null;
  let img = state.stickerImgCache[src];
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      renderCanvas();
    };
    img.src = src;
    state.stickerImgCache[src] = img;
  }
  return img;
}

function getOverlayFontFamily(fontKey) {
  if (fontKey === 'serif') return '"Noto Serif TC", Georgia, serif';
  if (fontKey === 'mono') return '"Red Hat Mono", ui-monospace, monospace';
  return '"Instrument Sans", "Noto Sans TC", sans-serif';
}

function getOverlayBounds(item, ctx) {
  if (item.type === 'text') {
    const fontFamily = getOverlayFontFamily(item.font);
    ctx.save();
    ctx.font = `700 ${item.size}px ${fontFamily}`;
    const tw = Math.max(item.size, ctx.measureText(item.text || '').width);
    ctx.restore();
    const padX = item.style === 'pill' ? item.size * 0.42 : item.size * 0.14;
    const padY = item.style === 'pill' ? item.size * 0.24 : item.size * 0.12;
    return { halfW: tw / 2 + padX, halfH: item.size * 0.56 + padY };
  }
  if (item.type === 'image-sticker') {
    const img = getStickerImage(item.src);
    const aspect = (img && img.complete && img.naturalWidth > 0)
      ? img.naturalWidth / img.naturalHeight
      : 1;
    const w = aspect >= 1 ? item.size : item.size * aspect;
    const h = aspect >= 1 ? item.size / aspect : item.size;
    return { halfW: w / 2, halfH: h / 2 };
  }
  return { halfW: item.size * 0.55, halfH: item.size * 0.55 };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function renderDrawLayer(targetCtx, outW, outH, strokes) {
  if (!strokes || strokes.length === 0) return;
  const layer = document.createElement('canvas');
  layer.width = outW;
  layer.height = outH;
  const lctx = layer.getContext('2d');
  const scale = Math.max(0.25, Math.min(outW, outH) / 900);

  strokes.forEach((stroke) => {
    const pts = stroke.points;
    if (!pts || pts.length === 0) return;
    const brush = stroke.brush || 'pen';
    const baseSize = Math.max(2, (stroke.size || 12) * scale);
    const baseAlpha = Math.max(0.08, Math.min(1, (stroke.opacity ?? 100) / 100));
    const color = stroke.color || '#FF4D6D';

    lctx.save();
    lctx.lineCap = 'round';
    lctx.lineJoin = 'round';

    if (brush === 'eraser') {
      lctx.globalCompositeOperation = 'destination-out';
      lctx.globalAlpha = 1;
      lctx.strokeStyle = 'rgba(0,0,0,1)';
      lctx.fillStyle = 'rgba(0,0,0,1)';
      lctx.lineWidth = baseSize * 1.4;
    } else if (brush === 'highlighter') {
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = baseAlpha * 0.45;
      lctx.strokeStyle = color;
      lctx.fillStyle = color;
      lctx.lineWidth = baseSize * 1.9;
    } else if (brush === 'glow') {
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = baseAlpha;
      lctx.strokeStyle = '#FFFFFF';
      lctx.fillStyle = '#FFFFFF';
      lctx.lineWidth = Math.max(2, baseSize * 0.55);
      lctx.shadowColor = color;
      lctx.shadowBlur = baseSize * 1.8;
    } else {
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = baseAlpha;
      lctx.strokeStyle = color;
      lctx.fillStyle = color;
      lctx.lineWidth = baseSize;
    }

    if (brush === 'rainbow') {
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = baseAlpha;
      lctx.lineWidth = baseSize;
      let hue = 0;
      if (pts.length === 1) {
        lctx.fillStyle = `hsl(${hue}, 95%, 58%)`;
        lctx.beginPath();
        lctx.arc(pts[0][0] * outW, pts[0][1] * outH, baseSize / 2, 0, Math.PI * 2);
        lctx.fill();
      } else {
        for (let i = 1; i < pts.length; i += 1) {
          const x0 = pts[i - 1][0] * outW;
          const y0 = pts[i - 1][1] * outH;
          const x1 = pts[i][0] * outW;
          const y1 = pts[i][1] * outH;
          hue = (hue + 9) % 360;
          lctx.strokeStyle = `hsl(${hue}, 95%, 58%)`;
          lctx.beginPath();
          lctx.moveTo(x0, y0);
          lctx.lineTo(x1, y1);
          lctx.stroke();
        }
      }
      lctx.restore();
      return;
    }

    if (pts.length === 1) {
      const r = lctx.lineWidth / 2;
      lctx.beginPath();
      lctx.arc(pts[0][0] * outW, pts[0][1] * outH, r, 0, Math.PI * 2);
      lctx.fill();
    } else {
      lctx.beginPath();
      lctx.moveTo(pts[0][0] * outW, pts[0][1] * outH);
      for (let i = 1; i < pts.length - 1; i += 1) {
        const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * outW;
        const my = ((pts[i][1] + pts[i + 1][1]) / 2) * outH;
        lctx.quadraticCurveTo(pts[i][0] * outW, pts[i][1] * outH, mx, my);
      }
      const last = pts[pts.length - 1];
      lctx.lineTo(last[0] * outW, last[1] * outH);
      lctx.stroke();
    }
    lctx.restore();
  });

  targetCtx.save();
  targetCtx.drawImage(layer, 0, 0);
  targetCtx.restore();
}

function buildDrawControlsHtml(d) {
  const activeBrush = d.brush || 'pen';
  const activeColor = (d.color || '#FF4D6D').toUpperCase();
  const isRainbow = activeBrush === 'rainbow';
  const isEraser = activeBrush === 'eraser';
  const strokeCount = (d.strokes || []).length;

  return `
    <div class="control-group">
      <p class="helper-text">直接用手指或滑鼠在照片上畫畫吧！橡皮擦只會擦掉塗鴉，不會弄壞照片。</p>
      <span class="section-label">選擇畫筆</span>
      <div class="draw-brush-grid">
        ${DRAW_BRUSHES.map((b) => `
          <button type="button" class="chip-btn draw-brush-btn ${activeBrush === b.id ? 'active' : ''}" data-draw-brush="${b.id}" aria-pressed="${activeBrush === b.id}">
            <span class="material-symbols-outlined" aria-hidden="true">${b.icon}</span>
            <span>${b.name}</span>
          </button>
        `).join('')}
      </div>
    </div>

    ${!isEraser ? `
    <div class="control-group ${isRainbow ? 'is-muted' : ''}">
      <div class="slider-head">
        <span class="section-label" style="margin:0;">顏色盤</span>
        ${isRainbow ? '<span class="accent-text" style="font-size:12px;">彩虹筆自動變色</span>' : ''}
      </div>
      <div class="draw-color-grid">
        ${DRAW_COLORS.map((c) => `
          <button type="button" class="draw-swatch ${activeColor === c.hex.toUpperCase() && !isRainbow ? 'active' : ''}" data-draw-color="${c.hex}" title="${c.name}" aria-label="${c.name}" style="background:${c.hex};"></button>
        `).join('')}
        <label class="draw-swatch draw-swatch-custom" title="自選顏色" aria-label="自選顏色">
          <input type="color" id="draw-custom-color" value="${activeColor}">
          <span class="material-symbols-outlined" aria-hidden="true">colorize</span>
        </label>
      </div>
    </div>
    ` : ''}

    <div class="control-group">
      ${sliderHtml({ key: 'draw.size', label: isEraser ? '橡皮擦大小' : '筆刷粗細', min: 4, max: 64, value: d.size, unit: 'px' })}
      ${!isEraser ? sliderHtml({ key: 'draw.opacity', label: '不透明度', min: 20, max: 100, value: d.opacity ?? 100, unit: '%' }) : ''}
    </div>

    <div class="control-group">
      <div class="draw-action-row">
        <button type="button" class="btn btn-secondary btn-block" id="undo-draw-btn" ${strokeCount === 0 ? 'disabled' : ''}>
          <span class="material-symbols-outlined" aria-hidden="true">undo</span>
          <span>復原一筆</span>
        </button>
        <button type="button" class="btn btn-secondary btn-block" id="clear-draw-btn" ${strokeCount === 0 ? 'disabled' : ''}>
          <span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span>
          <span>清空塗鴉</span>
        </button>
      </div>
      ${strokeCount > 0 ? `<p class="helper-text" style="text-align:center;">目前已有 ${strokeCount} 筆塗鴉</p>` : ''}
    </div>
  `;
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

  const { rotate, straighten = 0, flipX, ratio } = state.params.crop;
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

  // Build rotated / straightened / flipped base image with automatic zoom-to-fill when straightened
  const work = document.createElement('canvas');
  work.width = cropW;
  work.height = cropH;
  const wctx = work.getContext('2d');
  wctx.save();
  wctx.translate(cropW / 2, cropH / 2);
  const totalRad = ((rotate + straighten) * Math.PI) / 180;
  wctx.rotate(totalRad);
  if (Math.abs(straighten) > 0.05) {
    const absRad = (Math.abs(straighten) * Math.PI) / 180;
    const aspect = Math.max(baseDim.w / baseDim.h, baseDim.h / baseDim.w);
    const fillScale = Math.cos(absRad) + Math.sin(absRad) * aspect;
    wctx.scale(fillScale, fillScale);
  }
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

  if (socialPreset && socialPreset.ratio) {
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

  // Cache unedited baseline frame when split-screen comparing
  let origSnap = null;
  if (state.comparing && !state.exporting) {
    origSnap = document.createElement('canvas');
    origSnap.width = outW;
    origSnap.height = outH;
    const octx = origSnap.getContext('2d');
    if (socialPreset && socialPreset.ratio) {
      octx.fillStyle = state.params.social.bgColor;
      octx.fillRect(0, 0, outW, outH);
    }
    octx.drawImage(work, drawX, drawY, drawW, drawH);
  }

  // Social background fill
  if (socialPreset && socialPreset.ratio) {
    ctx.fillStyle = state.params.social.bgColor;
    ctx.fillRect(0, 0, outW, outH);
  }

  // Hold-to-peek original (`\` key)
  if (state.peekingOriginal && !state.exporting) {
    ctx.drawImage(work, drawX, drawY, drawW, drawH);
    dom['mode-badge-text'].textContent = '按住檢視原圖';
    dom['compare-badge'].hidden = true;
    dom['compare-divider'].hidden = true;
    applyViewportTransform();
    updateCanvasMeta();
    return;
  } else if (dom['mode-badge-text']) {
    dom['mode-badge-text'].textContent = state.mode === 'easy'
      ? '一鍵模式 · 點選即完成'
      : TOOL_META[state.activeTool].badge;
  }

  // Trigger async MediaPipe face detection when source or crop/orientation changes
  const faceKey = `${state.sourceVersion}|${ratio}|${rotate}|${flipX}|${Math.round(straighten)}`;
  if (!state.exporting && faceKey !== state.faceCacheKey) {
    runFaceDetection(work, faceKey);
  }

  const hasFaces = state.detectedFaces.length > 0;
  const drawRect = { x: drawX, y: drawY, w: drawW, h: drawH };

  // Unified WebGL tonal pipeline (WB, Exposure, Highlights/Shadows, Curves, Dehaze, Clarity, Vibrance, HSL, 3-Way Grade, 3D LUT, Bloom, Halation, Grain, Vignette)
  const activeLut = getActiveLutObject();
  const filterStrength = (state.params.filter.id === 'none' && !activeLut) ? 1 : state.params.filter.intensity / 100;
  const curveLutData = !isCurveIdentity(state.params.adjust.curves)
    ? buildCurveLut256(state.params.adjust.curves)
    : null;
  const glGraded = renderColorPipelineWebGL(work, {
    adjust: state.params.adjust,
    lut: activeLut,
    lutStrength: filterStrength,
    curveLutData
  });
  const gradedSource = glGraded || work;

  // CSS preset filter string (used only for 2D filter presets; adjust already handled in WebGL when glGraded succeeds)
  const activeFilterPreset = FILTERS.find((f) => f.id === state.params.filter.id);
  const filterStr = glGraded
    ? (activeFilterPreset && activeFilterPreset.css ? activeFilterPreset.css : '')
    : buildFilterString(hasFaces);

  // Draw graded image & optional 2D preset filter blend
  ctx.save();
  ctx.drawImage(gradedSource, drawX, drawY, drawW, drawH);
  if (filterStr && (!glGraded || (activeFilterPreset && activeFilterPreset.id !== 'none'))) {
    ctx.globalAlpha = Math.max(0, Math.min(1, filterStrength));
    ctx.filter = filterStr;
    ctx.drawImage(gradedSource, drawX, drawY, drawW, drawH);
  }
  ctx.restore();

  // Apply preset split-tone / matte / vignette color-grading overlay
  if (activeFilterPreset && activeFilterPreset.id !== 'none') {
    applyFilterGradeOverlay(ctx, activeFilterPreset, filterStrength, drawRect);
  }

  const b = state.params.beauty;
  if (hasFaces) {
    const resolvedLipColor = b.lipColor === 'adaptive'
      ? (state.faceProfile?.adaptiveLipHex || '#C97B7E')
      : b.lipColor;
    // Precision MediaPipe skin-mask beauty with WebGL Frequency Separation smoothing
    applySkinMaskBeauty(ctx, gradedSource, state.detectedFaces, { ...b, resolvedLipColor, faceProfiles: state.faceProfiles }, filterStr, drawRect);
    // GPU-accelerated WebGL local face warp (瘦臉 / 拉皮緊緻 / 大眼) with optional background protection
    applyFaceWarpWebGL(canvas, state.detectedFaces, b, drawRect, state.personMaskCanvas, b.protectBg);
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

  // Portrait depth bokeh & one-click cutout background replacement
  const hasBgEffect = (b.bokeh || 0) > 0
    || (b.bgExposure || 0) !== 0
    || (b.bgSat || 0) !== 0
    || (b.cutoutMode && b.cutoutMode !== 'original');
  if (hasBgEffect && state.personMaskCanvas) {
    const bgResult = applyPortraitBackgroundEffect(canvas, state.personMaskCanvas, {
      bokeh: b.bokeh || 0,
      bgExposure: b.bgExposure || 0,
      bgSat: b.bgSat || 0,
      cutoutMode: b.cutoutMode || 'original',
      customColor: b.cutoutColor || '#FFFFFF'
    });
    if (bgResult !== canvas) {
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(bgResult, 0, 0);
    }
  }

  // Manual spot healing — frequency-aware seamless texture cloning
  if (state.params.spots.length > 0) {
    state.params.spots.forEach((spot) => {
      applySeamlessSpotHealing(ctx, spot, outW, outH);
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

  // Vignette fallback (when WebGL color pipeline is unavailable)
  if (!glGraded && state.params.adjust.vignette > 0) {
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

  // Snap center guide lines during overlay drag
  if (isOverlayActive() && !state.exporting && (state.snapGuideX || state.snapGuideY)) {
    ctx.save();
    ctx.strokeStyle = 'rgba(200, 78, 63, 0.85)';
    ctx.lineWidth = Math.max(1.5, outW * 0.002);
    ctx.setLineDash([8, 6]);
    if (state.snapGuideX) {
      ctx.beginPath();
      ctx.moveTo(outW / 2, 0);
      ctx.lineTo(outW / 2, outH);
      ctx.stroke();
    }
    if (state.snapGuideY) {
      ctx.beginPath();
      ctx.moveTo(0, outH / 2);
      ctx.lineTo(outW, outH / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Text & Sticker Overlays (with rotation, opacity, pill/outline styles & live handles)
  state.params.overlay.items.forEach((item) => {
    const ox = item.x * outW;
    const oy = item.y * outH;
    const rotRad = ((item.rotation || 0) * Math.PI) / 180;
    const alpha = item.opacity ?? 1;
    const bounds = getOverlayBounds(item, ctx);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rotRad);
    ctx.globalAlpha = Math.max(0.05, Math.min(1, alpha));

    if (item.type === 'text') {
      const fontFamily = getOverlayFontFamily(item.font);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${item.size}px ${fontFamily}`;

      if (item.style === 'pill') {
        const isLightText = (item.color || '#FFFFFF').toUpperCase() === '#FFFFFF';
        ctx.fillStyle = isLightText ? 'rgba(30,24,20,0.72)' : 'rgba(255,250,245,0.88)';
        drawRoundedRectPath(ctx, -bounds.halfW, -bounds.halfH, bounds.halfW * 2, bounds.halfH * 2, Math.min(bounds.halfH, 999));
        ctx.fill();
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, 0, 1);
      } else if (item.style === 'outline') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(3, item.size * 0.14);
        ctx.strokeStyle = (item.color || '#FFFFFF').toUpperCase() === '#3E3023' ? '#FFFFFF' : 'rgba(28,22,18,0.86)';
        ctx.strokeText(item.text, 0, 0);
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, 0, 0);
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.28)';
        ctx.shadowBlur = 10;
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, 0, 0);
      }
    } else if (item.type === 'image-sticker') {
      const img = getStickerImage(item.src);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.shadowColor = 'rgba(28,20,16,0.18)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.drawImage(img, -bounds.halfW, -bounds.halfH, bounds.halfW * 2, bounds.halfH * 2);
      }
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${item.size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(item.text, 0, 0);
    }

    // Selection bounding box + scale & rotate handles
    if (isOverlayActive() && !state.exporting && state.selectedOverlayId === item.id) {
      ctx.globalAlpha = 1;
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      const bw = bounds.halfW + 6;
      const bh = bounds.halfH + 6;
      const handleR = Math.max(9, Math.round(Math.min(outW, outH) * 0.014));
      const rotStem = Math.max(26, Math.round(Math.min(outW, outH) * 0.042));

      ctx.strokeStyle = '#8C4E3F';
      ctx.lineWidth = Math.max(2, outW * 0.0025);
      ctx.strokeRect(-bw, -bh, bw * 2, bh * 2);

      // Rotate stem & knob (top center)
      ctx.beginPath();
      ctx.moveTo(0, -bh);
      ctx.lineTo(0, -bh - rotStem);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, -bh - rotStem, handleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Scale knob (bottom right)
      ctx.fillStyle = '#8C4E3F';
      ctx.beginPath();
      ctx.arc(bw, bh, handleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.5, outW * 0.002);
      ctx.stroke();
    }
    ctx.restore();
  });

  // Freehand Brush / Doodle Layer (isolated offscreen canvas so eraser never touches photo)
  if (state.params.draw && state.params.draw.strokes.length > 0) {
    renderDrawLayer(ctx, outW, outH, state.params.draw.strokes);
  }

  // Optional EXIF photography museum frame (final composite step)
  const frameStyle = state.params.social?.frameStyle || 'none';
  if (frameStyle !== 'none' && !state.comparing) {
    const framed = renderExifFrame(canvas, {
      style: frameStyle,
      cameraText: state.params.social.frameCamera,
      metaText: state.params.social.frameMeta,
      showDot: state.params.social.frameDot !== false
    }, state.exif);
    if (framed !== canvas) {
      canvas.width = framed.width;
      canvas.height = framed.height;
      canvas.getContext('2d').drawImage(framed, 0, 0);
    }
  }

  // Optional facial landmarks contour preview (never baked into exports)
  if (hasFaces && state.showLandmarks && state.activeTool === 'beauty' && !state.exporting) {
    drawFaceLandmarksOverlay(ctx, state.detectedFaces, drawRect);
  }

  // Interactive split-screen before/after compare composite
  if (state.comparing && !state.exporting && origSnap) {
    const editedSnap = document.createElement('canvas');
    editedSnap.width = outW;
    editedSnap.height = outH;
    editedSnap.getContext('2d').drawImage(canvas, 0, 0);
    state.compareOrigCanvas = origSnap;
    state.compareEditedCanvas = editedSnap;
    dom['compare-badge'].hidden = false;
    dom['compare-divider'].hidden = false;
    compositeCompareSplit();
  } else {
    dom['compare-badge'].hidden = true;
    dom['compare-divider'].hidden = true;
  }

  // Apply viewport pan & zoom transform
  applyViewportTransform();
  updateCanvasMeta();

  // Refresh live histogram canvas when 調色 panel is open
  if (state.activeTool === 'adjust' && !state.exporting) {
    const histEl = document.getElementById('live-histogram');
    if (histEl) drawHistogramCanvas(histEl, canvas);
  }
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

const EASY_FILTER_IDS = [
  'none', 'japanese', 'warm-cream', 'fuji-classic', 'kodak-gold',
  'teal-orange', 'milk-tea', 'golden-hour', 'forest-moody', 'mono'
];

const EASY_BEAUTY_DESCS = {
  natural: '柔和提亮、保留原生膚質',
  'clean-matte': '去油光修容、俐落立體感',
  portrait: '清透光感、微修五官氣色',
  vitality: '元氣紅潤、自然亮眼'
};

function renderEasyInspector() {
  dom['inspector-icon'].textContent = 'auto_awesome';
  dom['inspector-title'].textContent = '一鍵快速修圖';
  dom['mode-badge-text'].textContent = '一鍵模式 · 點選即完成';

  const body = dom['inspector-body'];
  const p = state.params;
  const tab = state.easyTab || 'beauty';
  const tabs = [
    { id: 'beauty', name: '一鍵變美' },
    { id: 'filter', name: '風格濾鏡' },
    { id: 'frame', name: '景深相框' },
    { id: 'sticker', name: '貼紙文字' },
    { id: 'draw', name: '塗鴉畫筆' },
    { id: 'crop', name: '裁切匯出' }
  ];

  const easyFilters = EASY_FILTER_IDS
    .map((id) => FILTERS.find((f) => f.id === id))
    .filter(Boolean);

  let content = '';
  if (tab === 'beauty') {
    content = `
      <div class="control-group">
        <button type="button" class="btn btn-primary btn-block easy-hero-btn" id="easy-auto-enhance-btn">
          <span class="material-symbols-outlined" aria-hidden="true">auto_fix_high</span>
          <span>一鍵智慧調色（救光影與白平衡）</span>
        </button>
        <p class="helper-text">${state.faceStatus === 'ready' ? `已偵測 ${state.detectedFaces.length} 張人臉，套用美顏時會依膚況自動微調。` : '匯入人像即可啟用 468 點智慧美顏，非人像也可用上方智慧調色。'}</p>
      </div>
      <div class="control-group">
        <span class="section-label">一鍵美顏風格</span>
        <div class="easy-preset-grid">
          ${BEAUTY_PRESETS.map((bp) => `
            <button type="button" class="easy-preset-card ${state.easyBeautyPreset === bp.id ? 'active' : ''}" data-easy-beauty="${bp.id}">
              <span class="easy-preset-title">${bp.name}</span>
              <span class="easy-preset-sub">${EASY_BEAUTY_DESCS[bp.id] || '自然推薦'}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" class="chip-btn ${state.easyBeautyPreset === 'none' ? 'active' : ''}" data-easy-beauty="none">
          <span class="material-symbols-outlined" aria-hidden="true">block</span>
          <span>原圖（關閉美顏）</span>
        </button>
        ${toggleHtml({ key: 'beauty.autoBlemish', icon: 'auto_fix_high', title: '自動去斑', desc: '柔和淡化細小斑點，不傷臉部光影', checked: p.beauty.autoBlemish })}
      </div>
    `;
  } else if (tab === 'filter') {
    content = `
      <div class="control-group">
        ${sliderHtml({ key: 'filter.intensity', label: '濾鏡強度', value: p.filter.intensity, unit: '%' })}
        <span class="section-label">精選人氣濾鏡</span>
        <div class="chip-grid">
          ${easyFilters.map((f) => `
            <button type="button" class="chip-btn ${p.filter.id === f.id ? 'active' : ''}" data-easy-filter="${f.id}">
              <span class="filter-swatch" style="background:${f.swatch}"></span>
              <span>${f.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">電影級 3D LUT</span>
        <div class="lut-chip-row">
          ${BUILTIN_LUTS.map((l) => `
            <button type="button" class="chip-btn ${p.filter.lutId === l.id ? 'active' : ''}" data-lut-id="${l.id}">
              <span class="material-symbols-outlined" aria-hidden="true">movie_filter</span>
              <span>${l.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  } else if (tab === 'frame') {
    const bokehPresets = [
      { val: 0, name: '關閉景深' },
      { val: 40, name: '柔和散景' },
      { val: 80, name: '單眼大光圈' }
    ];
    const cutouts = [
      { id: 'original', name: '保留原景' },
      { id: 'transparent', name: '透明去背' },
      { id: 'white', name: '證件白底' },
      { id: 'cream', name: '奶油暖底' },
      { id: 'gradient', name: '棚拍漸層' }
    ];
    const frames = [
      { id: 'none', name: '無相框' },
      { id: 'leica', name: '徠卡白邊' },
      { id: 'fuji', name: '富士底片' },
      { id: 'polaroid', name: '拍立得' },
      { id: 'cinema-dark', name: '暗夜膠片' }
    ];
    content = `
      <div class="control-group">
        <span class="section-label">一鍵人像景深</span>
        <div class="chip-grid chip-grid-3">
          ${bokehPresets.map((bp) => `
            <button type="button" class="chip-btn ${(p.beauty.bokeh || 0) === bp.val ? 'active' : ''}" data-easy-bokeh="${bp.val}">
              <span>${bp.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">一鍵去背換底</span>
        <div class="chip-grid chip-grid-3">
          ${cutouts.map((c) => `
            <button type="button" class="chip-btn ${(p.beauty.cutoutMode || 'original') === c.id ? 'active' : ''}" data-cutout-mode="${c.id}">
              <span>${c.name}</span>
            </button>
          `).join('')}
        </div>
        ${state.bgSegmenting ? `<p class="helper-text">人物輪廓分析中，請稍候...</p>` : ''}
      </div>
      <div class="control-group">
        <span class="section-label">攝影白邊相框（EXIF）</span>
        <div class="chip-grid chip-grid-3">
          ${frames.map((fs) => `
            <button type="button" class="chip-btn ${(p.social.frameStyle || 'none') === fs.id ? 'active' : ''}" data-frame-style="${fs.id}">
              <span>${fs.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  } else if (tab === 'sticker') {
    content = `
      <div class="control-group">
        <span class="section-label">快速加文字</span>
        <div class="preset-save-row">
          <input id="overlay-text-input" type="text" value="${state.overlayDraftText}" placeholder="輸入一句話...">
          <button type="button" class="btn btn-primary btn-xs" id="easy-add-text-btn">加入</button>
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">可愛手繪貼紙（點擊即放上畫布）</span>
        <div class="sticker-grid">
          ${IMAGE_STICKERS.map((s) => `
            <button type="button" class="sticker-btn" data-sticker-id="${s.id}" title="${s.name}" aria-label="加入貼紙 ${s.name}">
              <img src="${s.src}" alt="${s.name}" loading="lazy">
            </button>
          `).join('')}
        </div>
      </div>
      ${p.overlay.items.length > 0 ? `
        <div class="control-group">
          <span class="section-label">已加入圖層 (${p.overlay.items.length})</span>
          <div class="overlay-list">
            ${p.overlay.items.map((it) => `
              <div class="list-item" data-select-overlay="${it.id}" style="cursor:pointer;">
                <span class="list-item-text">
                  ${it.type === 'image-sticker'
                    ? `<img class="list-item-thumb" src="${it.src}" alt=""><span>${it.name}</span>`
                    : it.text}
                </span>
                <button type="button" class="btn btn-tertiary btn-xs" data-remove-overlay="${it.id}">刪除</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;
  } else if (tab === 'draw') {
    content = buildDrawControlsHtml(p.draw);
  } else {
    const ratios = ['free', '1:1', '4:5', '9:16', '16:9'];
    content = `
      <div class="control-group">
        <span class="section-label">快速裁切比例</span>
        <div class="chip-grid chip-grid-3">
          ${ratios.map((r) => `
            <button type="button" class="chip-btn ${p.crop.ratio === r ? 'active' : ''}" data-crop-ratio="${r}">
              <span>${r === 'free' ? '自由' : r}</span>
            </button>
          `).join('')}
        </div>
        <div class="chip-grid chip-grid-3">
          <button type="button" class="chip-btn" id="rotate-left-btn"><span class="material-symbols-outlined">rotate_left</span><span>左旋</span></button>
          <button type="button" class="chip-btn" id="rotate-right-btn"><span class="material-symbols-outlined">rotate_right</span><span>右旋</span></button>
          <button type="button" class="chip-btn ${p.crop.flipX ? 'active' : ''}" id="flip-x-btn"><span class="material-symbols-outlined">flip</span><span>翻轉</span></button>
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">水平線微調拉直</span>
        <label class="slider-field">
          <div class="slider-head">
            <span>傾斜角度</span>
            <span class="mono-text accent-text" id="straighten-val">${Number(p.crop.straighten || 0).toFixed(1)}°</span>
          </div>
          <input id="straighten-input" type="range" min="-45" max="45" step="0.5" value="${p.crop.straighten || 0}">
        </label>
      </div>
      <div class="control-group">
        <span class="section-label">完成匯出</span>
        <div class="chip-grid">
          <button type="button" class="btn btn-secondary btn-block" id="easy-copy-btn">
            <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
            <span>複製圖片</span>
          </button>
          <button type="button" class="btn btn-primary btn-block" id="easy-export-btn">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>
            <span>下載成品</span>
          </button>
        </div>
      </div>
    `;
  }

  body.innerHTML = `
    <div class="easy-tab-bar" role="tablist" aria-label="一鍵模式功能">
      ${tabs.map((t) => `
        <button type="button" role="tab" aria-selected="${tab === t.id}" class="filter-cat-pill ${tab === t.id ? 'active' : ''}" data-easy-tab="${t.id}">${t.name}</button>
      `).join('')}
    </div>
    ${content}
    <button type="button" class="easy-switch-pro-btn" id="easy-to-pro-btn">
      <span class="material-symbols-outlined" aria-hidden="true">tune</span>
      <span>想微調細節？切換至「專業模式」→</span>
    </button>
  `;

  bindInspectorEvents();
  bindEasyInspectorEvents(body);
}

function bindEasyInspectorEvents(body) {
  body.querySelectorAll('[data-easy-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.easyTab = btn.dataset.easyTab;
      renderInspector();
      renderCanvas();
      applyViewportTransform();
    });
  });

  const autoBtn = body.querySelector('#easy-auto-enhance-btn');
  if (autoBtn) autoBtn.addEventListener('click', applySmartAutoEnhance);

  body.querySelectorAll('[data-easy-beauty]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.easyBeauty;
      state.easyBeautyPreset = id;
      if (id === 'none') {
        Object.assign(state.params.beauty, {
          smooth: 0, whiten: 0, faceLight: 0, antiShine: 0,
          darkCircles: 0, nasolabial: 0, contour: 0,
          slim: 0, lift: 0, eye: 0, slimNose: 0,
          eyeBrighten: 0, browEnhance: 0, blush: 0, lipTint: 0, teethWhiten: 0,
          autoBlemish: false
        });
        pushHistory();
        renderInspector();
        renderCanvas();
        showToast('已關閉美顏，回到原圖膚質');
        return;
      }
      const preset = BEAUTY_PRESETS.find((bp) => bp.id === id);
      if (!preset) return;
      const pfs = state.faceProfiles;
      const scaled = { ...preset.values, lipColor: 'adaptive' };
      if (pfs && pfs.length > 0) {
        const avg = (k) => pfs.reduce((sum, pf) => sum + pf[k], 0) / pfs.length;
        scaled.smooth = Math.round(scaled.smooth * avg('smoothNeed'));
        scaled.whiten = Math.round(scaled.whiten * avg('whitenNeed'));
        scaled.faceLight = Math.round(scaled.faceLight * avg('lightNeed'));
        scaled.antiShine = Math.round(scaled.antiShine * avg('shineNeed'));
        scaled.darkCircles = Math.round(scaled.darkCircles * avg('darkCircleNeed'));
        scaled.blush = Math.round(scaled.blush * avg('blushNeed'));
        scaled.lipTint = Math.round(scaled.lipTint * avg('lipNeed'));
      }
      Object.assign(state.params.beauty, scaled);
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(`已一鍵套用「${preset.name}」`);
    });
  });

  body.querySelectorAll('[data-easy-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.filter.id = btn.dataset.easyFilter;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  body.querySelectorAll('[data-easy-bokeh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.easyBokeh);
      state.params.beauty.bokeh = val;
      if (val > 0) state.params.beauty.cutoutMode = 'original';
      if (val > 0 && !state.personMaskCanvas && !state.bgSegmenting) {
        ensurePersonMask();
      }
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  const easyAddText = body.querySelector('#easy-add-text-btn');
  if (easyAddText) {
    easyAddText.addEventListener('click', () => {
      const txt = state.overlayDraftText.trim();
      if (!txt) {
        showToast('請先輸入文字內容');
        return;
      }
      const id = `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      state.params.overlay.items.push({
        id,
        type: 'text',
        text: txt,
        size: 56,
        color: '#FFFFFF',
        style: 'pill',
        font: 'sans',
        rotation: 0,
        opacity: 1,
        x: 0.5,
        y: 0.78
      });
      state.selectedOverlayId = id;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }

  const easyCopy = body.querySelector('#easy-copy-btn');
  if (easyCopy) easyCopy.addEventListener('click', copyCanvasToClipboard);
  const easyExport = body.querySelector('#easy-export-btn');
  if (easyExport) easyExport.addEventListener('click', openExportModal);

  const toProBtn = body.querySelector('#easy-to-pro-btn');
  if (toProBtn) {
    toProBtn.addEventListener('click', () => applyMode('pro'));
  }
}

function renderInspector() {
  if (state.mode === 'easy') {
    renderEasyInspector();
    return;
  }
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
    const beautyTab = state.beautyTab || 'skin';
    const isSkinTab = beautyTab === 'skin';
    const isReshapeTab = beautyTab === 'reshape';
    const isBgTab = beautyTab === 'bg';
    const cutoutModes = [
      { id: 'original', name: '保留原景' },
      { id: 'transparent', name: '透明去背' },
      { id: 'white', name: '證件白底' },
      { id: 'blue', name: '證件藍底' },
      { id: 'cream', name: '奶油暖底' },
      { id: 'gradient', name: '棚拍漸層' }
    ];
    body.innerHTML = `
      <div class="control-group">
        <div class="list-item">
          <span class="toggle-card-title">
            <span class="material-symbols-outlined ${state.faceStatus === 'ready' ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">${faceIcon}</span>
            <span>${faceBanner}</span>
          </span>
        </div>
        ${state.faceProfiles.length > 1 ? `
          <div class="list-item">
            <span class="toggle-card-title">
              <span class="material-symbols-outlined accent-icon" aria-hidden="true">groups</span>
              <span class="helper-text">已自動啟用多人最佳化（${state.faceProfiles.length} 人獨立唇色與塑形）</span>
            </span>
          </div>
        ` : (state.faceProfile ? `
          <div class="list-item">
            <span class="toggle-card-title">
              <span class="swatch-pair">
                <span class="swatch" style="background:${state.faceProfile.skinHex}" title="偵測膚色 ${state.faceProfile.skinHex}"></span>
                <span class="swatch" style="background:${state.faceProfile.lipHex}" title="偵測唇色 ${state.faceProfile.lipHex}"></span>
              </span>
              <span class="helper-text">偵測：${state.faceProfile.summary}</span>
            </span>
          </div>
        ` : '')}
        <span class="section-label">一鍵美顏預設</span>
        <div class="chip-grid">
          ${BEAUTY_PRESETS.map((bp) => `
            <button type="button" class="chip-btn" data-beauty-preset="${bp.id}">
              <span>${bp.name}</span>
            </button>
          `).join('')}
        </div>
        <div class="filter-cat-bar" role="tablist" aria-label="美顏分類">
          <button type="button" role="tab" aria-selected="${isSkinTab}" class="filter-cat-pill ${isSkinTab ? 'active' : ''}" data-beauty-tab="skin">膚質光影</button>
          <button type="button" role="tab" aria-selected="${isReshapeTab}" class="filter-cat-pill ${isReshapeTab ? 'active' : ''}" data-beauty-tab="reshape">五官氣色</button>
          <button type="button" role="tab" aria-selected="${isBgTab}" class="filter-cat-pill ${isBgTab ? 'active' : ''}" data-beauty-tab="bg">背景景深</button>
        </div>
      </div>
      ${isBgTab ? `
        <div class="control-group">
          <div class="list-item">
            <span class="toggle-card-title">
              <span class="material-symbols-outlined ${state.personMaskCanvas ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">${state.personMaskCanvas ? 'verified' : 'person_search'}</span>
              <span class="helper-text">${state.bgSegmenting ? '正在分析人物輪廓...' : (state.personMaskCanvas ? '人物輪廓已就緒 · 可自由調整散景與底色' : '尚未建立人物遮罩（調整時會自動偵測）')}</span>
            </span>
          </div>
          <button type="button" class="btn btn-secondary btn-block" id="detect-person-btn" ${state.bgSegmenting ? 'disabled' : ''}>
            <span class="material-symbols-outlined" aria-hidden="true">person_check</span>
            <span>${state.bgSegmenting ? '分析中...' : (state.personMaskCanvas ? '重新偵測人物輪廓' : '偵測人物輪廓')}</span>
          </button>
        </div>
        <div class="control-group">
          <span class="section-label">單眼級背景景深（Bokeh）</span>
          ${sliderHtml({ key: 'beauty.bokeh', label: '背景虛化強度', min: 0, max: 100, value: p.beauty.bokeh || 0 })}
          ${sliderHtml({ key: 'beauty.bgExposure', label: '背景明暗', min: -50, max: 50, value: p.beauty.bgExposure || 0 })}
          ${sliderHtml({ key: 'beauty.bgSat', label: '背景飽和度', min: -100, max: 50, value: p.beauty.bgSat || 0 })}
        </div>
        <div class="control-group">
          <span class="section-label">一鍵去背／證件照換底</span>
          <div class="chip-grid chip-grid-3">
            ${cutoutModes.map((m) => `
              <button type="button" class="chip-btn ${(p.beauty.cutoutMode || 'original') === m.id ? 'active' : ''}" data-cutout-mode="${m.id}">
                <span>${m.name}</span>
              </button>
            `).join('')}
          </div>
          <label class="field">
            <span>自訂底色</span>
            <input id="cutout-color-input" type="color" value="${p.beauty.cutoutColor || '#FFFFFF'}">
          </label>
          <p class="helper-text">選「透明去背」後，於匯出選擇 <strong>PNG</strong> 格式即可下載去背透明圖。</p>
        </div>
      ` : isSkinTab ? `
        <div class="control-group">
          ${sliderHtml({ key: 'beauty.faceLight', label: '人臉補光', value: p.beauty.faceLight })}
          ${sliderHtml({ key: 'beauty.smooth', label: '磨皮（保邊高低頻）', value: p.beauty.smooth })}
          ${sliderHtml({ key: 'beauty.texturePreserve', label: '保留肌膚質感', value: p.beauty.texturePreserve, unit: '%' })}
          ${sliderHtml({ key: 'beauty.whiten', label: '美白', value: p.beauty.whiten })}
          ${sliderHtml({ key: 'beauty.antiShine', label: '去油光', value: p.beauty.antiShine })}
          ${sliderHtml({ key: 'beauty.darkCircles', label: '去黑眼圈／眼袋', value: p.beauty.darkCircles })}
          ${sliderHtml({ key: 'beauty.nasolabial', label: '淡化法令紋', value: p.beauty.nasolabial })}
          ${sliderHtml({ key: 'beauty.contour', label: '立體修容', value: p.beauty.contour })}
        </div>
        <div class="control-group">
          <span class="section-label">瑕疵修復與偵測</span>
          ${toggleHtml({ key: 'beauty.autoBlemish', icon: 'auto_fix_high', title: '自動去斑', desc: '柔和淡化細小斑點與膚色不均', checked: p.beauty.autoBlemish })}
          ${toggleHtml({ key: 'beauty.manualSpot', icon: 'touch_app', title: '手動點選去斑', desc: '開啟後點擊畫布瑕疵處修補', checked: p.beauty.manualSpot })}
          ${p.beauty.manualSpot ? `
            <div class="spot-panel">
              <label class="slider-field">
                <div class="slider-head">
                  <span>去斑筆刷大小</span>
                  <span class="mono-text accent-text" id="spot-size-val">${state.spotBrushSize}px</span>
                </div>
                <input id="spot-size-input" type="range" min="6" max="44" value="${state.spotBrushSize}">
              </label>
              <label class="slider-field">
                <div class="slider-head">
                  <span>修復強度</span>
                  <span class="mono-text accent-text" id="spot-strength-val">${state.spotStrength}%</span>
                </div>
                <input id="spot-strength-input" type="range" min="20" max="100" value="${state.spotStrength}">
              </label>
              <div class="filter-cat-bar" role="group" aria-label="去斑取色方式">
                <button type="button" class="filter-cat-pill ${state.spotMode === 'auto' ? 'active' : ''}" data-spot-mode="auto">無縫紋理修補</button>
                <button type="button" class="filter-cat-pill ${state.spotMode === 'color' ? 'active' : ''}" data-spot-mode="color">建議膚色遮瑕</button>
              </div>
              <div class="color-row" aria-label="建議膚色">
                <span class="helper-text">建議膚色</span>
                ${state.suggestedSkinColors.map((hex, i) => `
                  <button type="button" class="color-dot ${state.spotMode === 'color' && state.spotColor.toUpperCase() === hex.toUpperCase() ? 'active' : ''}" data-spot-color="${hex}" style="background:${hex}" title="${['偏亮膚色', '臉頰基準膚色', '暖深膚色'][i]} (${hex})" aria-label="建議膚色 ${hex}"></button>
                `).join('')}
                <input id="spot-color-picker" class="spot-color-input" type="color" value="${state.spotColor}" title="自訂膚色">
              </div>
            </div>
          ` : ''}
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
      ` : `
        <div class="control-group">
          ${sliderHtml({ key: 'beauty.slim', label: '瘦臉', value: p.beauty.slim })}
          ${sliderHtml({ key: 'beauty.lift', label: '拉皮緊緻', value: p.beauty.lift })}
          ${sliderHtml({ key: 'beauty.eye', label: '大眼', value: p.beauty.eye })}
          ${sliderHtml({ key: 'beauty.slimNose', label: '縮鼻翼', value: p.beauty.slimNose })}
          ${sliderHtml({ key: 'beauty.eyeBrighten', label: '亮眼', value: p.beauty.eyeBrighten })}
          ${sliderHtml({ key: 'beauty.browEnhance', label: '眉毛加深', value: p.beauty.browEnhance })}
          ${sliderHtml({ key: 'beauty.blush', label: '自然氣色', value: p.beauty.blush })}
          ${sliderHtml({ key: 'beauty.lipTint', label: '自然潤唇', value: p.beauty.lipTint })}
          <div class="color-row" aria-label="唇色選擇">
            ${LIP_COLORS.map((c) => {
              const val = c.id === 'adaptive' ? 'adaptive' : c.hex;
              const bg = c.id === 'adaptive' ? (state.faceProfile?.adaptiveLipHex || '#C97B7E') : c.hex;
              return `<button type="button" class="color-dot ${p.beauty.lipColor === val ? 'active' : ''}" data-lip-color="${val}" style="background:${bg}" title="${c.name}" aria-label="${c.name}"></button>`;
            }).join('')}
          </div>
          ${sliderHtml({ key: 'beauty.teethWhiten', label: '牙齒美白', value: p.beauty.teethWhiten })}
          <p class="helper-text">已限制變形幅度在自然範圍內，避免臉型過度拉尖。</p>
        </div>
        <div class="control-group">
          <span class="section-label">變形保護</span>
          ${toggleHtml({ key: 'beauty.protectBg', icon: 'wallpaper', title: '背景保護（防拉伸）', desc: '瘦臉與拉皮時鎖定背景不被拉歪', checked: p.beauty.protectBg })}
        </div>
      `}
    `;
  } else if (state.activeTool === 'filter') {
    const visibleFilters = state.filterCategory === 'all'
      ? FILTERS
      : FILTERS.filter((f) => f.id === 'none' || f.category === state.filterCategory);
    body.innerHTML = `
      <div class="control-group">
        ${sliderHtml({ key: 'filter.intensity', label: '濾鏡 / LUT 強度', value: p.filter.intensity, unit: '%' })}
      </div>
      <div class="control-group lut-section">
        <span class="section-label">3D LUT (.cube) 專業調色</span>
        <div class="lut-chip-row">
          ${BUILTIN_LUTS.map((l) => `
            <button type="button" class="chip-btn ${p.filter.lutId === l.id ? 'active' : ''}" data-lut-id="${l.id}">
              <span class="material-symbols-outlined" aria-hidden="true">movie_filter</span>
              <span>${l.name}</span>
            </button>
          `).join('')}
        </div>
        <label class="btn btn-secondary btn-block" for="lut-file-input">
          <span class="material-symbols-outlined" aria-hidden="true">upload_file</span>
          <span>${state.customLut ? `已載入：${state.customLut.title}` : '匯入 .cube 3D LUT 檔'}</span>
        </label>
        <input id="lut-file-input" type="file" accept=".cube,.txt" hidden>
        ${p.filter.lutId !== 'none' ? `<button type="button" class="btn btn-tertiary btn-xs" id="clear-lut-btn">停用 3D LUT</button>` : ''}
      </div>
      <div class="control-group">
        <div class="filter-cat-bar" role="tablist" aria-label="濾鏡分類">
          ${FILTER_CATEGORIES.map((cat) => `
            <button type="button" role="tab" aria-selected="${state.filterCategory === cat.id}" class="filter-cat-pill ${state.filterCategory === cat.id ? 'active' : ''}" data-filter-cat="${cat.id}">${cat.name}</button>
          `).join('')}
        </div>
        <div class="filter-grid-scroll">
          <div class="chip-grid">
            ${visibleFilters.map((f) => `
              <button type="button" class="chip-btn ${p.filter.id === f.id ? 'active' : ''}" data-filter-id="${f.id}">
                <span class="filter-swatch" style="background:${f.swatch}"></span>
                <span>${f.name}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  } else if (state.activeTool === 'adjust') {
    const tab = state.adjustTab || 'basic';
    const hi = state.activeHslIndex;
    const ch = p.adjust.hsl[hi] || { h: 0, s: 0, l: 0 };
    const chMeta = HSL_CHANNELS[hi];
    const gr = p.adjust.grade || createDefaultGrade();
    const curveCh = state.curveChannel || 'rgb';
    const gradeMeta = [
      { key: 'shadow', label: '陰影色偏', hueKey: 'shadowHue', satKey: 'shadowSat' },
      { key: 'mid', label: '中間調色偏', hueKey: 'midHue', satKey: 'midSat' },
      { key: 'high', label: '亮部色偏', hueKey: 'highHue', satKey: 'highSat' }
    ];
    body.innerHTML = `
      <div class="control-group">
        <button type="button" class="btn btn-primary btn-block" id="panel-auto-enhance-btn">
          <span class="material-symbols-outlined" aria-hidden="true">auto_fix_high</span>
          <span>一鍵智慧調色（光影與白平衡）</span>
        </button>
        <div class="histogram-box">
          <div class="slider-head">
            <span class="section-label">即時亮度直方圖</span>
            <span class="helper-text">${state.photoStats ? state.photoStats.diagnosis.summary : ''}</span>
          </div>
          <canvas id="live-histogram" class="histogram-canvas" width="260" height="54"></canvas>
        </div>
        <div class="filter-cat-bar" role="tablist" aria-label="調色分頁">
          <button type="button" role="tab" aria-selected="${tab === 'basic'}" class="filter-cat-pill ${tab === 'basic' ? 'active' : ''}" data-adjust-tab="basic">基礎光影</button>
          <button type="button" role="tab" aria-selected="${tab === 'curve'}" class="filter-cat-pill ${tab === 'curve' ? 'active' : ''}" data-adjust-tab="curve">曲線/分級</button>
          <button type="button" role="tab" aria-selected="${tab === 'hsl'}" class="filter-cat-pill ${tab === 'hsl' ? 'active' : ''}" data-adjust-tab="hsl">HSL 分色</button>
          <button type="button" role="tab" aria-selected="${tab === 'presets'}" class="filter-cat-pill ${tab === 'presets' ? 'active' : ''}" data-adjust-tab="presets">我的配方</button>
        </div>
      </div>
      ${tab === 'basic' ? `
        <div class="control-group">
          ${sliderHtml({ key: 'adjust.exposure', label: '曝光', min: -50, max: 50, value: p.adjust.exposure })}
          ${sliderHtml({ key: 'adjust.highlights', label: '高光救回', min: -50, max: 50, value: p.adjust.highlights })}
          ${sliderHtml({ key: 'adjust.shadows', label: '陰影提亮', min: -50, max: 50, value: p.adjust.shadows })}
          ${sliderHtml({ key: 'adjust.contrast', label: '對比', min: -50, max: 50, value: p.adjust.contrast })}
          ${sliderHtml({ key: 'adjust.brightness', label: '亮度', min: -50, max: 50, value: p.adjust.brightness })}
          ${sliderHtml({ key: 'adjust.dehaze', label: '去霧通透', min: -30, max: 80, value: p.adjust.dehaze })}
          ${sliderHtml({ key: 'adjust.clarity', label: '清晰度', min: -50, max: 80, value: p.adjust.clarity })}
        </div>
        <div class="control-group">
          <span class="section-label">色彩與氛圍</span>
          ${sliderHtml({ key: 'adjust.warmth', label: '色溫', min: -50, max: 50, value: p.adjust.warmth })}
          ${sliderHtml({ key: 'adjust.tint', label: '色調（綠／洋紅）', min: -50, max: 50, value: p.adjust.tint })}
          ${sliderHtml({ key: 'adjust.vibrance', label: '自然鮮豔（護膚）', min: -50, max: 50, value: p.adjust.vibrance })}
          ${sliderHtml({ key: 'adjust.saturation', label: '飽和度', min: -50, max: 50, value: p.adjust.saturation })}
          ${sliderHtml({ key: 'adjust.vignette', label: '暗角', min: 0, max: 100, value: p.adjust.vignette })}
        </div>
        <div class="control-group">
          <span class="section-label">底片質感（WebGL）</span>
          ${sliderHtml({ key: 'adjust.grain', label: '35mm 底片顆粒', min: 0, max: 100, value: p.adjust.grain || 0 })}
          ${sliderHtml({ key: 'adjust.bloom', label: '黑柔焦光暈 (Pro-Mist)', min: 0, max: 100, value: p.adjust.bloom || 0 })}
          ${sliderHtml({ key: 'adjust.halation', label: '底片高光紅暈 (Halation)', min: 0, max: 100, value: p.adjust.halation || 0 })}
        </div>
      ` : tab === 'curve' ? `
        <div class="control-group">
          <span class="section-label">RGB 色調曲線</span>
          <div class="filter-cat-bar" role="tablist" aria-label="曲線頻道">
            ${[
              { id: 'rgb', name: 'RGB 總覽' },
              { id: 'r', name: '紅' },
              { id: 'g', name: '綠' },
              { id: 'b', name: '藍' }
            ].map((c) => `
              <button type="button" class="filter-cat-pill ${curveCh === c.id ? 'active' : ''}" data-curve-ch="${c.id}">${c.name}</button>
            `).join('')}
          </div>
          <div class="curve-editor-wrap">
            <canvas id="tone-curve-canvas" class="tone-curve-canvas" width="248" height="248"></canvas>
            <p class="helper-text">點擊空白處新增控制點 · 拖曳調整 · 雙擊中間點刪除</p>
          </div>
          <div class="chip-grid chip-grid-3">
            ${Object.entries(CURVE_PRESETS).map(([id, pr]) => `
              <button type="button" class="chip-btn" data-curve-preset="${id}"><span>${pr.name}</span></button>
            `).join('')}
          </div>
        </div>
        <div class="control-group">
          <span class="section-label">三向色彩分級（陰影 / 中間調 / 亮部）</span>
          ${gradeMeta.map((g) => `
            <div class="grade-row">
              <div class="grade-head">
                <span><span class="grade-swatch" id="grade-swatch-${g.key}" style="background:hsl(${gr[g.hueKey]}, ${Math.max(20, gr[g.satKey])}%, 58%)"></span>${g.label}</span>
                <span class="mono-text accent-text" id="grade-sat-val-${g.key}">${gr[g.satKey]}%</span>
              </div>
              <input class="hue-slider" type="range" min="0" max="360" value="${gr[g.hueKey]}" data-grade-hue="${g.key}" aria-label="${g.label}色相">
              <input type="range" min="0" max="100" value="${gr[g.satKey]}" data-grade-sat="${g.key}" aria-label="${g.label}濃度">
            </div>
          `).join('')}
        </div>
      ` : tab === 'presets' ? `
        <div class="control-group">
          <span class="section-label">儲存目前調色為配方</span>
          <div class="preset-save-row">
            <input id="preset-name-input" type="text" placeholder="例如：日系海邊清透" maxlength="32">
            <button type="button" class="btn btn-primary btn-xs" id="save-preset-btn">儲存</button>
          </div>
          <div class="chip-grid">
            <button type="button" class="chip-btn" id="copy-recipe-btn">
              <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
              <span>複製參數</span>
            </button>
            <button type="button" class="chip-btn" id="paste-recipe-btn" ${state.copiedRecipe ? '' : 'disabled'}>
              <span class="material-symbols-outlined" aria-hidden="true">content_paste</span>
              <span>貼上參數</span>
            </button>
          </div>
        </div>
        <div class="control-group">
          <span class="section-label">已儲存的配方 (${state.customPresets.length})</span>
          ${state.customPresets.length === 0 ? `<p class="helper-text">調好喜歡的光影與濾鏡後，點擊上方「儲存」即可重複套用或用於批次處理。</p>` : `
            <div class="overlay-list">
              ${state.customPresets.map((pr) => `
                <div class="list-item">
                  <span class="list-item-text">${pr.name}</span>
                  <span class="preset-item-actions">
                    <button type="button" class="btn btn-secondary btn-xs" data-apply-preset="${pr.id}">套用</button>
                    <button type="button" class="btn btn-tertiary btn-xs" data-delete-preset="${pr.id}">刪除</button>
                  </span>
                </div>
              `).join('')}
            </div>
          `}
          <div class="chip-grid">
            <button type="button" class="chip-btn" id="export-presets-json-btn" ${state.customPresets.length === 0 ? 'disabled' : ''}>
              <span class="material-symbols-outlined" aria-hidden="true">download</span>
              <span>匯出 JSON</span>
            </button>
            <label class="chip-btn" for="import-presets-json-input" style="cursor:pointer;">
              <span class="material-symbols-outlined" aria-hidden="true">upload</span>
              <span>匯入 JSON</span>
            </label>
            <input id="import-presets-json-input" type="file" accept=".json" hidden>
          </div>
        </div>
      ` : `
        <div class="control-group">
          <span class="section-label">選擇色相頻道：${chMeta.name}</span>
          <div class="hsl-color-bar" role="group" aria-label="HSL 8色頻道">
            ${HSL_CHANNELS.map((c, idx) => `
              <button type="button" class="hsl-dot ${idx === hi ? 'active' : ''}" data-hsl-idx="${idx}" style="background:${c.hex}" title="${c.name}" aria-label="${c.name}"></button>
            `).join('')}
          </div>
          <label class="slider-field">
            <div class="slider-head">
              <span>色相偏移</span>
              <span class="mono-text accent-text" id="hsl-h-val">${ch.h}</span>
            </div>
            <input id="hsl-h-input" type="range" min="-30" max="30" value="${ch.h}">
          </label>
          <label class="slider-field">
            <div class="slider-head">
              <span>飽和度</span>
              <span class="mono-text accent-text" id="hsl-s-val">${ch.s}</span>
            </div>
            <input id="hsl-s-input" type="range" min="-100" max="100" value="${ch.s}">
          </label>
          <label class="slider-field">
            <div class="slider-head">
              <span>明度</span>
              <span class="mono-text accent-text" id="hsl-l-val">${ch.l}</span>
            </div>
            <input id="hsl-l-input" type="range" min="-100" max="100" value="${ch.l}">
          </label>
          <button type="button" class="btn btn-secondary btn-xs" id="reset-hsl-channel-btn">重設「${chMeta.name}」</button>
          <p class="helper-text">小技巧：選擇「橘（膚色）」提高明度並微降飽和，可只提亮膚色而不影響天空與植物。</p>
        </div>
      `}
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
        <span class="section-label">水平線微調拉直</span>
        <label class="slider-field">
          <div class="slider-head">
            <span>傾斜角度（自動裁邊防黑角）</span>
            <span class="mono-text accent-text" id="straighten-val">${Number(p.crop.straighten || 0).toFixed(1)}°</span>
          </div>
          <input id="straighten-input" type="range" min="-45" max="45" step="0.5" value="${p.crop.straighten || 0}">
        </label>
        ${Math.abs(p.crop.straighten || 0) > 0.05 ? `<button type="button" class="btn btn-secondary btn-xs" id="straighten-reset-btn">水平歸零</button>` : ''}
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
    const selected = p.overlay.items.find((it) => it.id === state.selectedOverlayId);
    body.innerHTML = `
      ${selected ? `
        <div class="control-group">
          <div class="selected-overlay-card">
            <div class="slider-head">
              <span class="section-label">已選取：${selected.type === 'image-sticker' ? selected.name : selected.text}</span>
              <button type="button" class="btn btn-tertiary btn-xs" id="dup-overlay-btn">複製</button>
            </div>
            <label class="slider-field">
              <div class="slider-head">
                <span>大小</span>
                <span class="mono-text accent-text" id="sel-ov-size-val">${Math.round(selected.size)}px</span>
              </div>
              <input id="sel-ov-size-input" type="range" min="20" max="420" value="${Math.round(selected.size)}">
            </label>
            <label class="slider-field">
              <div class="slider-head">
                <span>旋轉角度</span>
                <span class="mono-text accent-text" id="sel-ov-rot-val">${Math.round(selected.rotation || 0)}°</span>
              </div>
              <input id="sel-ov-rot-input" type="range" min="-180" max="180" value="${Math.round(selected.rotation || 0)}">
            </label>
            <label class="slider-field">
              <div class="slider-head">
                <span>不透明度</span>
                <span class="mono-text accent-text" id="sel-ov-op-val">${Math.round((selected.opacity ?? 1) * 100)}%</span>
              </div>
              <input id="sel-ov-op-input" type="range" min="10" max="100" value="${Math.round((selected.opacity ?? 1) * 100)}">
            </label>
          </div>
        </div>
      ` : ''}
      <div class="control-group">
        <span class="section-label">新增文字</span>
        <label class="field">
          <span>文字內容</span>
          <input id="overlay-text-input" type="text" value="${state.overlayDraftText}" placeholder="輸入要加上的文字">
        </label>
        <div class="filter-cat-bar" role="group" aria-label="文字樣式">
          ${[
            { id: 'plain', name: '無底陰影' },
            { id: 'pill', name: '膠囊底框' },
            { id: 'outline', name: '描邊外框' }
          ].map((s) => `
            <button type="button" class="filter-cat-pill ${state.overlayDraftStyle === s.id ? 'active' : ''}" data-text-style="${s.id}">${s.name}</button>
          `).join('')}
        </div>
        <div class="filter-cat-bar" role="group" aria-label="文字字型">
          ${[
            { id: 'sans', name: '黑體' },
            { id: 'serif', name: '明體' },
            { id: 'mono', name: '等寬' }
          ].map((f) => `
            <button type="button" class="filter-cat-pill ${state.overlayDraftFont === f.id ? 'active' : ''}" data-text-font="${f.id}">${f.name}</button>
          `).join('')}
        </div>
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
        <div class="filter-cat-bar" role="tablist" aria-label="貼紙分類">
          ${STICKER_CATEGORIES.map((cat) => `
            <button type="button" role="tab" aria-selected="${state.stickerTab === cat.id}" class="filter-cat-pill ${state.stickerTab === cat.id ? 'active' : ''}" data-sticker-tab="${cat.id}">${cat.name}</button>
          `).join('')}
        </div>
        <label class="slider-field">
          <div class="slider-head">
            <span>貼紙大小</span>
            <span class="mono-text accent-text" id="sticker-size-val">${state.stickerDraftSize}px</span>
          </div>
          <input id="sticker-size-input" type="range" min="60" max="320" value="${state.stickerDraftSize}">
        </label>
        <div class="sticker-grid">
          ${IMAGE_STICKERS
            .filter((s) => state.stickerTab === 'all' || s.category === state.stickerTab)
            .map((s) => `
              <button type="button" class="sticker-btn" data-sticker-id="${s.id}" title="${s.name}" aria-label="加入貼紙 ${s.name}">
                <img src="${s.src}" alt="${s.name}" loading="lazy">
              </button>
            `).join('')}
        </div>
      </div>
      <div class="control-group">
        <span class="section-label">已加入圖層 (${p.overlay.items.length})</span>
        <p class="helper-text">點選圖層可直接在畫布拖曳、縮放（右下圓點）與旋轉（上方圓點），靠近中央會自動磁吸。</p>
        <div class="overlay-list">
          ${p.overlay.items.map((it) => `
            <div class="list-item" data-select-overlay="${it.id}" style="cursor:pointer;${it.id === state.selectedOverlayId ? 'border-color:var(--primary);' : ''}">
              <span class="list-item-text">
                ${it.type === 'image-sticker'
                  ? `<img class="list-item-thumb" src="${it.src}" alt=""><span>${it.name}</span>`
                  : it.text}
              </span>
              <button type="button" class="btn btn-tertiary btn-xs" data-remove-overlay="${it.id}">刪除</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  } else if (state.activeTool === 'draw') {
    body.innerHTML = buildDrawControlsHtml(p.draw);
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
    const frameStyles = [
      { id: 'none', name: '無相框' },
      { id: 'leica', name: '徠卡白邊' },
      { id: 'fuji', name: '富士底片' },
      { id: 'polaroid', name: '拍立得' },
      { id: 'cinema-dark', name: '暗夜膠片' }
    ];
    body.innerHTML = `
      <div class="control-group">
        <span class="section-label">攝影白邊相框（EXIF）</span>
        <div class="exif-chip">
          <span class="material-symbols-outlined ${state.exif ? 'accent-icon' : 'muted-icon'}" aria-hidden="true">photo_camera</span>
          <span>${state.exif ? `已讀取：${state.exif.cameraLine || 'EXIF'} ${state.exif.metaLine ? `· ${state.exif.metaLine}` : ''}` : '無 EXIF 資訊（可手動輸入參數）'}</span>
        </div>
        <div class="chip-grid chip-grid-3">
          ${frameStyles.map((fs) => `
            <button type="button" class="chip-btn ${(p.social.frameStyle || 'none') === fs.id ? 'active' : ''}" data-frame-style="${fs.id}">
              <span>${fs.name}</span>
            </button>
          `).join('')}
        </div>
        ${(p.social.frameStyle && p.social.frameStyle !== 'none') ? `
          <label class="field">
            <span>機身 / 標題</span>
            <input id="frame-camera-input" type="text" value="${p.social.frameCamera || ''}" placeholder="${state.exif?.cameraLine || 'LUMINA STUDIO'}">
          </label>
          <label class="field">
            <span>拍攝參數</span>
            <input id="frame-meta-input" type="text" value="${p.social.frameMeta || ''}" placeholder="${state.exif?.metaLine || '35mm  f/1.8  1/250s  ISO 200'}">
          </label>
        ` : ''}
      </div>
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
        <p class="helper-text">切換範本後會自動置中留白，匯出時即為標準社群比例與相框。</p>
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
          <span>套用調色配方</span>
          <select id="batch-preset-select">
            <option value="none" ${state.batchPresetId === 'none' ? 'selected' : ''}>不套用調色（僅壓縮／浮水印）</option>
            <option value="current" ${state.batchPresetId === 'current' ? 'selected' : ''}>套用目前畫布的調色與濾鏡</option>
            ${state.customPresets.map((pr) => `
              <option value="${pr.id}" ${state.batchPresetId === pr.id ? 'selected' : ''}>配方：${pr.name}</option>
            `).join('')}
          </select>
        </label>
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
  if (state.activeTool === 'adjust') {
    const histEl = document.getElementById('live-histogram');
    if (histEl && dom['editor-canvas']) {
      drawHistogramCanvas(histEl, dom['editor-canvas']);
    }
  }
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
    const unit = (key.startsWith('mosaic.') || key === 'draw.size')
      ? 'px'
      : ((key === 'filter.intensity' || key === 'beauty.texturePreserve' || key === 'draw.opacity') ? '%' : '');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      setParamByPath(key, v);
      if (valEl) valEl.textContent = `${v}${unit}`;
      if (key === 'beauty.bokeh' && v > 0 && !state.personMaskCanvas && !state.bgSegmenting) {
        ensurePersonMask();
      }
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

  // Beauty presets (adaptive scaling — averages across all faces in group photos)
  body.querySelectorAll('[data-beauty-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = BEAUTY_PRESETS.find((bp) => bp.id === btn.dataset.beautyPreset);
      if (!preset) return;
      const pfs = state.faceProfiles;
      const scaled = { ...preset.values, lipColor: 'adaptive' };
      if (pfs && pfs.length > 0) {
        const avg = (k) => pfs.reduce((sum, p) => sum + p[k], 0) / pfs.length;
        scaled.smooth = Math.round(scaled.smooth * avg('smoothNeed'));
        scaled.whiten = Math.round(scaled.whiten * avg('whitenNeed'));
        scaled.faceLight = Math.round(scaled.faceLight * avg('lightNeed'));
        scaled.antiShine = Math.round(scaled.antiShine * avg('shineNeed'));
        scaled.darkCircles = Math.round(scaled.darkCircles * avg('darkCircleNeed'));
        scaled.blush = Math.round(scaled.blush * avg('blushNeed'));
        scaled.lipTint = Math.round(scaled.lipTint * avg('lipNeed'));
      }
      Object.assign(state.params.beauty, scaled);
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(pfs.length > 1
        ? `已依 ${pfs.length} 人膚況最佳化套用「${preset.name}」`
        : (pfs.length === 1 ? `已依膚況自適應套用「${preset.name}」` : `已套用「${preset.name}」`));
    });
  });
  body.querySelectorAll('[data-lip-color]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.params.beauty.lipColor = dot.dataset.lipColor;
      if (state.params.beauty.lipTint === 0) {
        state.params.beauty.lipTint = 30;
      }
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  body.querySelectorAll('[data-beauty-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.beautyTab = btn.dataset.beautyTab;
      renderInspector();
    });
  });
  const detectPersonBtn = body.querySelector('#detect-person-btn');
  if (detectPersonBtn) {
    detectPersonBtn.addEventListener('click', () => ensurePersonMask(true));
  }
  body.querySelectorAll('[data-cutout-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.beauty.cutoutMode = btn.dataset.cutoutMode;
      if (btn.dataset.cutoutMode !== 'original' && !state.personMaskCanvas && !state.bgSegmenting) {
        ensurePersonMask();
      }
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  const cutoutColorIn = body.querySelector('#cutout-color-input');
  if (cutoutColorIn) {
    cutoutColorIn.addEventListener('input', () => {
      state.params.beauty.cutoutColor = cutoutColorIn.value;
      state.params.beauty.cutoutMode = 'custom';
      if (!state.personMaskCanvas && !state.bgSegmenting) ensurePersonMask();
      renderCanvas();
    });
    cutoutColorIn.addEventListener('change', () => pushHistory());
  }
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

  // Manual spot healing settings
  const spotSizeIn = body.querySelector('#spot-size-input');
  if (spotSizeIn) {
    spotSizeIn.addEventListener('input', () => {
      state.spotBrushSize = Number(spotSizeIn.value);
      const valEl = body.querySelector('#spot-size-val');
      if (valEl) valEl.textContent = `${state.spotBrushSize}px`;
    });
  }
  const spotStrIn = body.querySelector('#spot-strength-input');
  if (spotStrIn) {
    spotStrIn.addEventListener('input', () => {
      state.spotStrength = Number(spotStrIn.value);
      const valEl = body.querySelector('#spot-strength-val');
      if (valEl) valEl.textContent = `${state.spotStrength}%`;
    });
  }
  body.querySelectorAll('[data-spot-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.spotMode = btn.dataset.spotMode;
      renderInspector();
    });
  });
  body.querySelectorAll('[data-spot-color]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.spotColor = dot.dataset.spotColor;
      state.spotMode = 'color';
      renderInspector();
    });
  });
  const spotPicker = body.querySelector('#spot-color-picker');
  if (spotPicker) {
    spotPicker.addEventListener('change', () => {
      state.spotColor = spotPicker.value;
      state.spotMode = 'color';
      renderInspector();
    });
  }

  // Filter category tabs, presets & 3D LUT controls
  body.querySelectorAll('[data-lut-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.lutId;
      state.params.filter.lutId = state.params.filter.lutId === id ? 'none' : id;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  const lutInput = body.querySelector('#lut-file-input');
  if (lutInput) {
    lutInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state.customLut = parseCubeLut(String(reader.result || ''));
          state.params.filter.lutId = 'custom';
          pushHistory();
          renderInspector();
          renderCanvas();
          showToast(`已載入 3D LUT：${state.customLut.title}`);
        } catch (err) {
          showToast(err.message || '無法解析 .cube 檔案');
        }
      };
      reader.readAsText(file);
    });
  }
  const clearLutBtn = body.querySelector('#clear-lut-btn');
  if (clearLutBtn) {
    clearLutBtn.addEventListener('click', () => {
      state.params.filter.lutId = 'none';
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }

  // Adjust panel: Smart Auto Enhance, Basic/HSL tabs & 8-channel HSL controls
  const panelAutoBtn = body.querySelector('#panel-auto-enhance-btn');
  if (panelAutoBtn) panelAutoBtn.addEventListener('click', applySmartAutoEnhance);

  body.querySelectorAll('[data-adjust-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.adjustTab = btn.dataset.adjustTab;
      renderInspector();
      const histEl = document.getElementById('live-histogram');
      if (histEl) drawHistogramCanvas(histEl, dom['editor-canvas']);
    });
  });

  // Tone Curve Editor & 3-Way Color Grading
  bindToneCurveEditor(body);
  body.querySelectorAll('[data-curve-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.curveChannel = btn.dataset.curveCh;
      renderInspector();
    });
  });
  body.querySelectorAll('[data-curve-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pr = CURVE_PRESETS[btn.dataset.curvePreset];
      if (!pr) return;
      state.params.adjust.curves = {
        rgb: pr.rgb.map((pt) => [...pt]),
        r: pr.r.map((pt) => [...pt]),
        g: pr.g.map((pt) => [...pt]),
        b: pr.b.map((pt) => [...pt])
      };
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(`已套用曲線「${pr.name}」`);
    });
  });
  ['shadow', 'mid', 'high'].forEach((zone) => {
    const hueEl = body.querySelector(`[data-grade-hue="${zone}"]`);
    const satEl = body.querySelector(`[data-grade-sat="${zone}"]`);
    const swatchEl = body.querySelector(`#grade-swatch-${zone}`);
    const valEl = body.querySelector(`#grade-sat-val-${zone}`);
    const gr = state.params.adjust.grade || createDefaultGrade();
    state.params.adjust.grade = gr;
    const hueKey = `${zone}Hue`;
    const satKey = `${zone}Sat`;
    const updateSwatch = () => {
      if (swatchEl) swatchEl.style.background = `hsl(${gr[hueKey]}, ${Math.max(20, gr[satKey])}%, 58%)`;
      if (valEl) valEl.textContent = `${gr[satKey]}%`;
    };
    if (hueEl) {
      hueEl.addEventListener('input', () => {
        gr[hueKey] = Number(hueEl.value);
        updateSwatch();
        renderCanvas();
      });
      hueEl.addEventListener('change', () => pushHistory());
    }
    if (satEl) {
      satEl.addEventListener('input', () => {
        gr[satKey] = Number(satEl.value);
        updateSwatch();
        renderCanvas();
      });
      satEl.addEventListener('change', () => pushHistory());
    }
  });

  // Custom Presets (Save / Apply / Delete / Copy / Paste / Export JSON / Import JSON)
  const savePresetBtn = body.querySelector('#save-preset-btn');
  if (savePresetBtn) {
    savePresetBtn.addEventListener('click', () => {
      const nameIn = body.querySelector('#preset-name-input');
      const name = (nameIn?.value || '').trim() || `我的配方 ${state.customPresets.length + 1}`;
      saveCustomPreset(name, {
        adjust: state.params.adjust,
        filter: state.params.filter
      });
      state.customPresets = loadCustomPresets();
      renderInspector();
      showToast(`已儲存配方「${name}」`);
    });
  }
  const copyRecipeBtn = body.querySelector('#copy-recipe-btn');
  if (copyRecipeBtn) {
    copyRecipeBtn.addEventListener('click', () => {
      state.copiedRecipe = {
        adjust: cloneParams(state.params.adjust),
        filter: cloneParams(state.params.filter)
      };
      renderInspector();
      showToast('已複製目前調色與濾鏡參數');
    });
  }
  const pasteRecipeBtn = body.querySelector('#paste-recipe-btn');
  if (pasteRecipeBtn) {
    pasteRecipeBtn.addEventListener('click', () => {
      if (!state.copiedRecipe) return;
      state.params.adjust = cloneParams(state.copiedRecipe.adjust);
      state.params.filter = cloneParams(state.copiedRecipe.filter);
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已貼上調色參數');
    });
  }
  body.querySelectorAll('[data-apply-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pr = state.customPresets.find((x) => x.id === btn.dataset.applyPreset);
      if (!pr) return;
      const defAdj = DEFAULT_PARAMS().adjust;
      state.params.adjust = {
        ...defAdj,
        ...cloneParams(pr.adjust),
        curves: pr.adjust?.curves ? cloneParams(pr.adjust.curves) : defAdj.curves,
        grade: pr.adjust?.grade ? cloneParams(pr.adjust.grade) : defAdj.grade
      };
      state.params.filter = { ...DEFAULT_PARAMS().filter, ...cloneParams(pr.filter || {}) };
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(`已套用配方「${pr.name}」`);
    });
  });
  body.querySelectorAll('[data-delete-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.customPresets = deleteCustomPreset(btn.dataset.deletePreset);
      if (state.batchPresetId === btn.dataset.deletePreset) state.batchPresetId = 'none';
      renderInspector();
      showToast('已刪除配方');
    });
  });
  const exportPresetsBtn = body.querySelector('#export-presets-json-btn');
  if (exportPresetsBtn) {
    exportPresetsBtn.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.customPresets, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lumina-presets.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('已匯出配方檔 lumina-presets.json');
    });
  }
  const importPresetsIn = body.querySelector('#import-presets-json-input');
  if (importPresetsIn) {
    importPresetsIn.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '[]'));
          if (!Array.isArray(parsed)) throw new Error('格式錯誤');
          let count = 0;
          parsed.forEach((item) => {
            if (item && item.adjust) {
              saveCustomPreset(item.name || '匯入配方', item);
              count += 1;
            }
          });
          state.customPresets = loadCustomPresets();
          renderInspector();
          showToast(`已匯入 ${count} 組配方`);
        } catch {
          showToast('無法解析配方 JSON 檔案');
        }
      };
      reader.readAsText(file);
    });
  }
  body.querySelectorAll('[data-hsl-idx]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.activeHslIndex = Number(dot.dataset.hslIdx);
      renderInspector();
      const histEl = document.getElementById('live-histogram');
      if (histEl) drawHistogramCanvas(histEl, dom['editor-canvas']);
    });
  });
  ['h', 's', 'l'].forEach((prop) => {
    const el = body.querySelector(`#hsl-${prop}-input`);
    if (!el) return;
    const valEl = body.querySelector(`#hsl-${prop}-val`);
    el.addEventListener('input', () => {
      const v = Number(el.value);
      state.params.adjust.hsl[state.activeHslIndex][prop] = v;
      if (valEl) valEl.textContent = String(v);
      renderCanvas();
    });
    el.addEventListener('change', () => pushHistory());
  });
  const resetHslBtn = body.querySelector('#reset-hsl-channel-btn');
  if (resetHslBtn) {
    resetHslBtn.addEventListener('click', () => {
      state.params.adjust.hsl[state.activeHslIndex] = { h: 0, s: 0, l: 0 };
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }

  body.querySelectorAll('[data-filter-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterCategory = btn.dataset.filterCat;
      renderInspector();
    });
  });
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
  const straightenIn = body.querySelector('#straighten-input');
  if (straightenIn) {
    const valEl = body.querySelector('#straighten-val');
    straightenIn.addEventListener('input', () => {
      const v = Number(straightenIn.value);
      state.params.crop.straighten = v;
      if (valEl) valEl.textContent = `${v.toFixed(1)}°`;
      renderCanvas();
    });
    straightenIn.addEventListener('change', () => {
      pushHistory();
      renderInspector();
    });
  }
  const straightenReset = body.querySelector('#straighten-reset-btn');
  if (straightenReset) {
    straightenReset.addEventListener('click', () => {
      state.params.crop.straighten = 0;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }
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
  const selItem = state.params.overlay.items.find((it) => it.id === state.selectedOverlayId);
  const selSizeIn = body.querySelector('#sel-ov-size-input');
  if (selSizeIn && selItem) {
    selSizeIn.addEventListener('input', () => {
      selItem.size = Number(selSizeIn.value);
      body.querySelector('#sel-ov-size-val').textContent = `${Math.round(selItem.size)}px`;
      renderCanvas();
    });
    selSizeIn.addEventListener('change', () => pushHistory());
  }
  const selRotIn = body.querySelector('#sel-ov-rot-input');
  if (selRotIn && selItem) {
    selRotIn.addEventListener('input', () => {
      selItem.rotation = Number(selRotIn.value);
      body.querySelector('#sel-ov-rot-val').textContent = `${Math.round(selItem.rotation)}°`;
      renderCanvas();
    });
    selRotIn.addEventListener('change', () => pushHistory());
  }
  const selOpIn = body.querySelector('#sel-ov-op-input');
  if (selOpIn && selItem) {
    selOpIn.addEventListener('input', () => {
      selItem.opacity = Number(selOpIn.value) / 100;
      body.querySelector('#sel-ov-op-val').textContent = `${selOpIn.value}%`;
      renderCanvas();
    });
    selOpIn.addEventListener('change', () => pushHistory());
  }
  const dupBtn = body.querySelector('#dup-overlay-btn');
  if (dupBtn && selItem) {
    dupBtn.addEventListener('click', () => {
      const copy = {
        ...cloneParams(selItem),
        id: `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        x: Math.min(0.92, selItem.x + 0.05),
        y: Math.min(0.92, selItem.y + 0.05)
      };
      state.params.overlay.items.push(copy);
      state.selectedOverlayId = copy.id;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }
  body.querySelectorAll('[data-text-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.overlayDraftStyle = btn.dataset.textStyle;
      if (selItem && selItem.type === 'text') {
        selItem.style = state.overlayDraftStyle;
        pushHistory();
        renderCanvas();
      }
      renderInspector();
    });
  });
  body.querySelectorAll('[data-text-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.overlayDraftFont = btn.dataset.textFont;
      if (selItem && selItem.type === 'text') {
        selItem.font = state.overlayDraftFont;
        pushHistory();
        renderCanvas();
      }
      renderInspector();
    });
  });
  body.querySelectorAll('[data-select-overlay]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-remove-overlay]')) return;
      state.selectedOverlayId = row.dataset.selectOverlay;
      renderInspector();
      renderCanvas();
    });
  });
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
      if (selItem && selItem.type === 'text') {
        selItem.color = state.selectedColor;
        pushHistory();
        renderCanvas();
      }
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
      const id = `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      state.params.overlay.items.push({
        id,
        type: 'text',
        text: txt,
        size: state.overlayDraftSize,
        color: state.selectedColor,
        style: state.overlayDraftStyle,
        font: state.overlayDraftFont,
        rotation: 0,
        opacity: 1,
        x: 0.5,
        y: 0.78
      });
      state.selectedOverlayId = id;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  }
  body.querySelectorAll('[data-sticker-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.stickerTab = tab.dataset.stickerTab;
      renderInspector();
    });
  });
  const stickerSizeIn = body.querySelector('#sticker-size-input');
  if (stickerSizeIn) {
    stickerSizeIn.addEventListener('input', () => {
      state.stickerDraftSize = Number(stickerSizeIn.value);
      body.querySelector('#sticker-size-val').textContent = `${state.stickerDraftSize}px`;
    });
  }
  body.querySelectorAll('[data-sticker-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sticker = IMAGE_STICKERS.find((s) => s.id === btn.dataset.stickerId);
      if (!sticker) return;
      getStickerImage(sticker.src);
      const id = `ov-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      state.params.overlay.items.push({
        id,
        type: 'image-sticker',
        src: sticker.src,
        name: sticker.name,
        size: state.stickerDraftSize,
        rotation: 0,
        opacity: 1,
        x: 0.5,
        y: 0.25
      });
      state.selectedOverlayId = id;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  body.querySelectorAll('[data-remove-overlay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.removeOverlay;
      state.params.overlay.items = state.params.overlay.items.filter((i) => i.id !== id);
      if (state.selectedOverlayId === id) state.selectedOverlayId = null;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });

  // Brush / Doodle controls
  body.querySelectorAll('[data-draw-brush]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.draw.brush = btn.dataset.drawBrush;
      renderInspector();
    });
  });

  body.querySelectorAll('[data-draw-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.draw.color = btn.dataset.drawColor;
      if (state.params.draw.brush === 'rainbow' || state.params.draw.brush === 'eraser') {
        state.params.draw.brush = 'pen';
      }
      renderInspector();
    });
  });

  const drawCustomColor = body.querySelector('#draw-custom-color');
  if (drawCustomColor) {
    drawCustomColor.addEventListener('input', () => {
      state.params.draw.color = drawCustomColor.value;
      if (state.params.draw.brush === 'rainbow' || state.params.draw.brush === 'eraser') {
        state.params.draw.brush = 'pen';
      }
      body.querySelectorAll('[data-draw-color]').forEach((b) => b.classList.remove('active'));
    });
    drawCustomColor.addEventListener('change', () => {
      renderInspector();
    });
  }

  const undoDrawBtn = body.querySelector('#undo-draw-btn');
  if (undoDrawBtn) {
    undoDrawBtn.addEventListener('click', () => {
      if (state.params.draw.strokes.length === 0) return;
      state.params.draw.strokes.pop();
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已復原上一筆');
    });
  }

  const clearDrawBtn = body.querySelector('#clear-draw-btn');
  if (clearDrawBtn) {
    clearDrawBtn.addEventListener('click', () => {
      state.params.draw.strokes = [];
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast('已清空所有塗鴉');
    });
  }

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

  // Social presets & EXIF frame
  body.querySelectorAll('[data-frame-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.social.frameStyle = btn.dataset.frameStyle;
      pushHistory();
      renderInspector();
      renderCanvas();
    });
  });
  const frameCamIn = body.querySelector('#frame-camera-input');
  if (frameCamIn) {
    frameCamIn.addEventListener('input', () => {
      state.params.social.frameCamera = frameCamIn.value;
      renderCanvas();
    });
    frameCamIn.addEventListener('change', () => pushHistory());
  }
  const frameMetaIn = body.querySelector('#frame-meta-input');
  if (frameMetaIn) {
    frameMetaIn.addEventListener('input', () => {
      state.params.social.frameMeta = frameMetaIn.value;
      renderCanvas();
    });
    frameMetaIn.addEventListener('change', () => pushHistory());
  }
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
  const bPreset = body.querySelector('#batch-preset-select');
  if (bPreset) {
    bPreset.addEventListener('change', () => {
      state.batchPresetId = bPreset.value;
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

async function ensurePersonMask(force = false) {
  if (state.bgSegmenting || !state.sourceCanvas) return;
  if (state.personMaskCanvas && !force) return;
  state.bgSegmenting = true;
  if (state.activeTool === 'beauty') renderInspector();
  try {
    const mask = await segmentPerson(state.sourceCanvas, state.detectedFaces);
    if (mask) {
      state.personMaskCanvas = mask;
      showToast('已建立人物輪廓遮罩');
    } else {
      showToast('未能偵測到清晰人物輪廓');
    }
  } catch {
    showToast('人物分割模型載入失敗，請確認網路連線');
  } finally {
    state.bgSegmenting = false;
    if (state.activeTool === 'beauty') renderInspector();
    renderCanvas();
  }
}

function bindToneCurveEditor(body) {
  const curveCanvas = body.querySelector('#tone-curve-canvas');
  if (!curveCanvas) return;
  const ctx = curveCanvas.getContext('2d');
  const ch = state.curveChannel || 'rgb';
  const chColors = { rgb: '#F6EDE4', r: '#F26B6B', g: '#63D487', b: '#6CA6F8' };
  const pad = 12;
  const cw = curveCanvas.width - pad * 2;
  const chH = curveCanvas.height - pad * 2;

  const ensureCurves = () => {
    if (!state.params.adjust.curves) state.params.adjust.curves = createDefaultCurves();
    if (!Array.isArray(state.params.adjust.curves[ch]) || state.params.adjust.curves[ch].length < 2) {
      state.params.adjust.curves[ch] = [[0, 0], [1, 1]];
    }
    return state.params.adjust.curves[ch];
  };

  const toCanvas = (pt) => [pad + pt[0] * cw, pad + (1 - pt[1]) * chH];
  const fromCanvas = (cx, cy) => [
    Math.max(0, Math.min(1, (cx - pad) / cw)),
    Math.max(0, Math.min(1, 1 - (cy - pad) / chH))
  ];

  const drawCurve = () => {
    const pts = ensureCurves();
    const samples = sampleMonotoneCurve(pts, 256);
    ctx.clearRect(0, 0, curveCanvas.width, curveCanvas.height);
    ctx.fillStyle = '#1B1816';
    ctx.fillRect(0, 0, curveCanvas.width, curveCanvas.height);

    // Subtle 4x4 grid
    ctx.strokeStyle = 'rgba(255,248,240,0.10)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i += 1) {
      const gx = pad + (cw * i) / 4;
      const gy = pad + (chH * i) / 4;
      ctx.beginPath(); ctx.moveTo(gx, pad); ctx.lineTo(gx, pad + chH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(pad + cw, gy); ctx.stroke();
    }

    // Diagonal baseline
    ctx.strokeStyle = 'rgba(255,248,240,0.22)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, pad + chH);
    ctx.lineTo(pad + cw, pad);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active spline
    ctx.strokeStyle = chColors[ch] || '#F6EDE4';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 256; i += 1) {
      const x = pad + (i / 255) * cw;
      const y = pad + (1 - samples[i] / 255) * chH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Control points
    pts.forEach((p, idx) => {
      const [px, py] = toCanvas(p);
      ctx.fillStyle = (idx === 0 || idx === pts.length - 1) ? '#FFFFFF' : (chColors[ch] || '#FFFFFF');
      ctx.strokeStyle = '#1B1816';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  };

  drawCurve();

  let dragIdx = -1;
  const getLocal = (e) => {
    const r = curveCanvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * curveCanvas.width, ((e.clientY - r.top) / r.height) * curveCanvas.height];
  };

  curveCanvas.addEventListener('pointerdown', (e) => {
    const [cx, cy] = getLocal(e);
    const pts = ensureCurves();
    let hit = -1;
    let best = 16;
    pts.forEach((p, i) => {
      const [px, py] = toCanvas(p);
      const d = Math.hypot(px - cx, py - cy);
      if (d < best) { best = d; hit = i; }
    });
    if (hit === -1 && pts.length < 10) {
      const np = fromCanvas(cx, cy);
      pts.push(np);
      pts.sort((a, b) => a[0] - b[0]);
      hit = pts.findIndex((p) => p === np);
      drawCurve();
      renderCanvas();
    }
    if (hit !== -1) {
      dragIdx = hit;
      curveCanvas.setPointerCapture(e.pointerId);
    }
  });

  curveCanvas.addEventListener('pointermove', (e) => {
    if (dragIdx === -1) return;
    const [cx, cy] = getLocal(e);
    const pts = ensureCurves();
    const [nx, ny] = fromCanvas(cx, cy);
    if (dragIdx === 0) {
      pts[0][0] = 0;
      pts[0][1] = ny;
    } else if (dragIdx === pts.length - 1) {
      pts[dragIdx][0] = 1;
      pts[dragIdx][1] = ny;
    } else {
      const minX = pts[dragIdx - 1][0] + 0.03;
      const maxX = pts[dragIdx + 1][0] - 0.03;
      pts[dragIdx][0] = Math.max(minX, Math.min(maxX, nx));
      pts[dragIdx][1] = ny;
    }
    drawCurve();
    renderCanvas();
  });

  const endDrag = () => {
    if (dragIdx !== -1) {
      dragIdx = -1;
      pushHistory();
    }
  };
  curveCanvas.addEventListener('pointerup', endDrag);
  curveCanvas.addEventListener('pointercancel', endDrag);

  curveCanvas.addEventListener('dblclick', (e) => {
    const [cx, cy] = getLocal(e);
    const pts = ensureCurves();
    for (let i = 1; i < pts.length - 1; i += 1) {
      const [px, py] = toCanvas(pts[i]);
      if (Math.hypot(px - cx, py - cy) < 16) {
        pts.splice(i, 1);
        drawCurve();
        renderCanvas();
        pushHistory();
        break;
      }
    }
  });
}

/* ============================================================
   Batch Compression & Watermark Download
   ============================================================ */
async function runBatchProcessing() {
  if (state.batchFiles.length === 0) return;
  const { format, quality, maxWidth, watermark } = state.batchOptions;
  const ext = format === 'image/png' ? 'png' : (format === 'image/webp' ? 'webp' : 'jpg');

  let recipe = null;
  if (state.batchPresetId === 'current') {
    recipe = { adjust: cloneParams(state.params.adjust), filter: cloneParams(state.params.filter) };
  } else if (state.batchPresetId !== 'none') {
    recipe = state.customPresets.find((pr) => pr.id === state.batchPresetId) || null;
  }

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
          const srcC = document.createElement('canvas');
          srcC.width = w;
          srcC.height = h;
          srcC.getContext('2d').drawImage(img, 0, 0, w, h);

          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');

          if (recipe) {
            const curveLut = recipe.adjust?.curves && !isCurveIdentity(recipe.adjust.curves)
              ? buildCurveLut256(recipe.adjust.curves)
              : null;
            const graded = renderColorPipelineWebGL(srcC, {
              adjust: recipe.adjust || {},
              lut: null,
              curveLutData: curveLut
            });
            const base = graded || srcC;
            ctx.drawImage(base, 0, 0, w, h);
            const fPreset = FILTERS.find((f) => f.id === recipe.filter?.id);
            if (fPreset && fPreset.id !== 'none' && fPreset.css) {
              const fStr = (recipe.filter.intensity ?? 80) / 100;
              ctx.save();
              ctx.globalAlpha = fStr;
              ctx.filter = fPreset.css;
              ctx.drawImage(base, 0, 0, w, h);
              ctx.restore();
              applyFilterGradeOverlay(ctx, fPreset, fStr, { x: 0, y: 0, w, h });
            }
          } else {
            ctx.drawImage(srcC, 0, 0, w, h);
          }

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
  const viewport = dom['canvas-viewport'];
  const canvas = dom['editor-canvas'];
  const compareHandle = dom['compare-handle'];

  const updateCompareFromEvent = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = (e.clientX - rect.left) / rect.width;
    state.compareSplit = Math.max(0.02, Math.min(0.98, ratio));
    compositeCompareSplit();
  };

  if (compareHandle) {
    compareHandle.addEventListener('pointerdown', (e) => {
      if (!state.comparing || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      state.isDraggingCompare = true;
      compareHandle.setPointerCapture(e.pointerId);
      updateCompareFromEvent(e);
    });
    compareHandle.addEventListener('pointermove', (e) => {
      if (!state.isDraggingCompare) return;
      updateCompareFromEvent(e);
    });
    const endHandle = () => { state.isDraggingCompare = false; };
    compareHandle.addEventListener('pointerup', endHandle);
    compareHandle.addEventListener('pointercancel', endHandle);
  }

  const activePointers = new Map();
  let lastPinchDist = null;

  const startPan = (e) => {
    state.isPanning = true;
    state.panStart = {
      x: e.clientX,
      y: e.clientY,
      panX: state.panX,
      panY: state.panY
    };
    viewport.setPointerCapture(e.pointerId);
    applyViewportTransform();
  };

  // Pan by dragging anywhere inside the viewport (when zoomed, Space held, or middle-mouse)
  viewport.addEventListener('pointerdown', (e) => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      state.isPanning = false;
      state.draggingOverlayId = null;
      state.isPaintingMosaic = false;
      state.isPaintingDraw = false;
      return;
    }

    const isMiddle = e.button === 1;
    if (isMiddle) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    if (state.spaceHeld) {
      e.preventDefault();
      startPan(e);
      return;
    }

    // If clicking empty background outside canvas while zoomed, allow panning immediately
    if (e.target !== canvas) {
      if (state.zoom > 1) startPan(e);
      return;
    }

    if (state.comparing) {
      if (state.zoom <= 1) {
        e.preventDefault();
        state.isDraggingCompare = true;
        viewport.setPointerCapture(e.pointerId);
        updateCompareFromEvent(e);
      } else {
        startPan(e);
      }
      return;
    }

    const pt = getNormalizedCanvasPoint(e);

    if (state.activeTool === 'beauty' && state.params.beauty.manualSpot) {
      const rNorm = state.spotBrushSize / Math.max(320, Math.min(canvas.width, canvas.height));
      state.params.spots.push({
        x: pt.x,
        y: pt.y,
        rNorm,
        mode: state.spotMode,
        color: state.spotColor,
        strength: state.spotStrength
      });
      pushHistory();
      renderInspector();
      renderCanvas();
      showToast(state.spotMode === 'color' ? '已用建議膚色柔化修補' : '已智慧取樣周圍膚色修補');
      return;
    }

    if (isDrawBrushActive()) {
      state.isPaintingDraw = true;
      state.activeDrawStroke = {
        brush: state.params.draw.brush || 'pen',
        color: state.params.draw.color || '#FF4D6D',
        size: state.params.draw.size || 12,
        opacity: state.params.draw.opacity ?? 100,
        points: [[pt.x, pt.y]]
      };
      state.params.draw.strokes.push(state.activeDrawStroke);
      canvas.setPointerCapture(e.pointerId);
      renderCanvas();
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

    if (isOverlayActive() && state.params.overlay.items.length > 0) {
      const outW = canvas.width;
      const outH = canvas.height;
      const ctx = canvas.getContext('2d');
      const px = pt.x * outW;
      const py = pt.y * outH;
      const hitPad = Math.max(22, Math.round(Math.min(outW, outH) * 0.032));

      // First check active selection handles (rotate & scale)
      const sel = state.params.overlay.items.find((it) => it.id === state.selectedOverlayId);
      if (sel) {
        const ox = sel.x * outW;
        const oy = sel.y * outH;
        const rad = ((sel.rotation || 0) * Math.PI) / 180;
        const cos = Math.cos(-rad);
        const sin = Math.sin(-rad);
        const lx = (px - ox) * cos - (py - oy) * sin;
        const ly = (px - ox) * sin + (py - oy) * cos;
        const b = getOverlayBounds(sel, ctx);
        const bw = b.halfW + 6;
        const bh = b.halfH + 6;
        const rotStem = Math.max(26, Math.round(Math.min(outW, outH) * 0.042));

        if (Math.hypot(lx, ly - (-bh - rotStem)) <= hitPad) {
          state.draggingOverlayId = sel.id;
          state.overlayDragMode = 'rotate';
          canvas.setPointerCapture(e.pointerId);
          return;
        }
        if (Math.hypot(lx - bw, ly - bh) <= hitPad) {
          state.draggingOverlayId = sel.id;
          state.overlayDragMode = 'scale';
          state.overlayDragStart = {
            dist: Math.max(12, Math.hypot(px - ox, py - oy)),
            size: sel.size
          };
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }

      // Hit-test overlay bodies from topmost to bottommost
      for (let i = state.params.overlay.items.length - 1; i >= 0; i -= 1) {
        const it = state.params.overlay.items[i];
        const ox = it.x * outW;
        const oy = it.y * outH;
        const rad = ((it.rotation || 0) * Math.PI) / 180;
        const cos = Math.cos(-rad);
        const sin = Math.sin(-rad);
        const lx = (px - ox) * cos - (py - oy) * sin;
        const ly = (px - ox) * sin + (py - oy) * cos;
        const b = getOverlayBounds(it, ctx);
        if (Math.abs(lx) <= b.halfW + 16 && Math.abs(ly) <= b.halfH + 16) {
          state.selectedOverlayId = it.id;
          state.draggingOverlayId = it.id;
          state.overlayDragMode = 'move';
          state.dragOffset = { x: it.x - pt.x, y: it.y - pt.y };
          canvas.setPointerCapture(e.pointerId);
          renderInspector();
          renderCanvas();
          return;
        }
      }

      // Clicked empty space: clear selection
      if (state.selectedOverlayId) {
        state.selectedOverlayId = null;
        renderInspector();
        renderCanvas();
      }
    }

    // Default when zoomed: drag directly on the photo to pan
    if (state.zoom > 1) {
      startPan(e);
    }
  });

  viewport.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.size === 2 && lastPinchDist) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (dist > 8) {
        const scale = dist / lastPinchDist;
        state.zoom = Math.max(0.4, Math.min(4, Number((state.zoom * scale).toFixed(2))));
        lastPinchDist = dist;
        applyViewportTransform();
      }
      return;
    }

    if (state.isDraggingCompare) {
      updateCompareFromEvent(e);
      return;
    }
    if (state.isPanning) {
      state.panX = state.panStart.panX + (e.clientX - state.panStart.x);
      state.panY = state.panStart.panY + (e.clientY - state.panStart.y);
      applyViewportTransform();
      return;
    }
    if (!state.isPaintingMosaic && !state.isPaintingDraw && !state.draggingOverlayId) return;
    const pt = getNormalizedCanvasPoint(e);

    if (state.isPaintingDraw && state.activeDrawStroke) {
      const pts = state.activeDrawStroke.points;
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(pt.x - prev[0], pt.y - prev[1]) >= 0.0022) {
        pts.push([pt.x, pt.y]);
        renderCanvas();
      }
    } else if (state.isPaintingMosaic && state.activeMosaicStroke) {
      state.activeMosaicStroke.points.push([pt.x, pt.y]);
      renderCanvas();
    } else if (state.draggingOverlayId) {
      const target = state.params.overlay.items.find((i) => i.id === state.draggingOverlayId);
      if (!target) return;
      const mode = state.overlayDragMode || 'move';
      if (mode === 'rotate') {
        const dx = (pt.x - target.x) * canvas.width;
        const dy = (pt.y - target.y) * canvas.height;
        target.rotation = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);
        if (target.rotation > 180) target.rotation -= 360;
        if (target.rotation < -180) target.rotation += 360;
        // Snap gently near 0 / 90 / -90
        if (Math.abs(target.rotation) <= 4) target.rotation = 0;
        const rotVal = dom['inspector-body']?.querySelector('#sel-ov-rot-val');
        const rotIn = dom['inspector-body']?.querySelector('#sel-ov-rot-input');
        if (rotVal) rotVal.textContent = `${target.rotation}°`;
        if (rotIn) rotIn.value = String(target.rotation);
      } else if (mode === 'scale' && state.overlayDragStart) {
        const dx = (pt.x - target.x) * canvas.width;
        const dy = (pt.y - target.y) * canvas.height;
        const dist = Math.max(12, Math.hypot(dx, dy));
        target.size = Math.max(20, Math.min(420, Math.round(state.overlayDragStart.size * (dist / state.overlayDragStart.dist))));
        const szVal = dom['inspector-body']?.querySelector('#sel-ov-size-val');
        const szIn = dom['inspector-body']?.querySelector('#sel-ov-size-input');
        if (szVal) szVal.textContent = `${target.size}px`;
        if (szIn) szIn.value = String(target.size);
      } else {
        let nx = Math.max(0.05, Math.min(0.95, pt.x + state.dragOffset.x));
        let ny = Math.max(0.05, Math.min(0.95, pt.y + state.dragOffset.y));
        state.snapGuideX = Math.abs(nx - 0.5) < 0.018;
        state.snapGuideY = Math.abs(ny - 0.5) < 0.018;
        if (state.snapGuideX) nx = 0.5;
        if (state.snapGuideY) ny = 0.5;
        target.x = nx;
        target.y = ny;
      }
      renderCanvas();
    }
  });

  const endPointer = (e) => {
    if (e && activePointers.has(e.pointerId)) {
      activePointers.delete(e.pointerId);
    }
    if (activePointers.size < 2) {
      lastPinchDist = null;
    }
    if (state.isDraggingCompare) {
      state.isDraggingCompare = false;
    }
    if (state.isPanning) {
      state.isPanning = false;
      applyViewportTransform();
    }
    if (state.isPaintingMosaic) {
      state.isPaintingMosaic = false;
      state.activeMosaicStroke = null;
      pushHistory();
      renderInspector();
    }
    if (state.isPaintingDraw) {
      state.isPaintingDraw = false;
      state.activeDrawStroke = null;
      pushHistory();
      renderInspector();
    }
    if (state.draggingOverlayId) {
      state.draggingOverlayId = null;
      state.overlayDragMode = null;
      state.overlayDragStart = null;
      state.snapGuideX = false;
      state.snapGuideY = false;
      pushHistory();
      renderCanvas();
    }
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('auxclick', (e) => {
    if (e.button === 1) e.preventDefault();
  });

  // Smooth mouse wheel zoom up to 400%
  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    state.zoom = Math.max(0.4, Math.min(4, Number((state.zoom + delta).toFixed(2))));
    applyViewportTransform();
  }, { passive: false });
}

/* ============================================================
   Reset & Compare & Export
   ============================================================ */
function resetCurrentTool() {
  const def = DEFAULT_PARAMS();
  if (state.mode === 'easy') {
    const t = state.easyTab || 'beauty';
    if (t === 'beauty') {
      state.params.beauty = { ...def.beauty, smooth: 0, whiten: 0 };
      state.params.spots = [];
      state.easyBeautyPreset = null;
    } else if (t === 'filter') {
      state.params.filter = def.filter;
    } else if (t === 'frame') {
      state.params.beauty.bokeh = 0;
      state.params.beauty.cutoutMode = 'original';
      state.params.social.frameStyle = 'none';
    } else if (t === 'sticker') {
      state.params.overlay = def.overlay;
      state.selectedOverlayId = null;
    } else if (t === 'draw') {
      state.params.draw = def.draw;
    } else if (t === 'crop') {
      state.params.crop = def.crop;
    }
    pushHistory();
    renderInspector();
    renderCanvas();
    showToast('已重設目前項目');
    return;
  }
  const tool = state.activeTool;
  if (tool === 'beauty') {
    state.params.beauty = {
    smooth: 0, texturePreserve: 60, whiten: 0, faceLight: 0, antiShine: 0, darkCircles: 0, nasolabial: 0, contour: 0,
    eyeBrighten: 0, browEnhance: 0, blush: 0, lipTint: 0, lipColor: 'adaptive', teethWhiten: 0,
    lift: 0, slim: 0, eye: 0, slimNose: 0,
    autoBlemish: false, manualSpot: false, protectBg: true
  };
    state.params.spots = [];
  } else if (tool === 'filter') {
    state.params.filter = def.filter;
  } else if (tool === 'adjust') {
    state.params.adjust = def.adjust;
  } else if (tool === 'crop') {
    state.params.crop = def.crop;
  } else if (tool === 'overlay') {
    state.params.overlay = def.overlay;
  } else if (tool === 'draw') {
    state.params.draw = def.draw;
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
  state.params.beauty = {
    smooth: 0, texturePreserve: 60, whiten: 0, faceLight: 0, antiShine: 0, darkCircles: 0, nasolabial: 0, contour: 0,
    eyeBrighten: 0, browEnhance: 0, blush: 0, lipTint: 0, lipColor: 'adaptive', teethWhiten: 0,
    lift: 0, slim: 0, eye: 0, slimNose: 0,
    autoBlemish: false, manualSpot: false, protectBg: true
  };
  state.collageImages = [];
  pushHistory();
  renderInspector();
  renderCanvas();
  showToast('已重設全部調整');
}

function toggleCompare() {
  state.comparing = !state.comparing;
  state.isDraggingCompare = false;
  if (state.comparing) {
    state.compareSplit = 0.5;
  }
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

async function copyCanvasToClipboard() {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    showToast('此瀏覽器不支援直接複製圖片，請改用下載');
    return;
  }
  const prevComparing = state.comparing;
  state.comparing = false;
  state.exporting = true;
  renderCanvas();
  dom['editor-canvas'].toBlob(async (blob) => {
    state.exporting = false;
    state.comparing = prevComparing;
    renderCanvas();
    if (!blob) {
      showToast('複製失敗，請重試');
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      closeExportModal();
      showToast('已複製成品到剪貼簿，可直接 Ctrl+V 貼給朋友！');
    } catch {
      showToast('剪貼簿權限受限，請改用「立即下載」');
    }
  }, 'image/png');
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
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    dom['pwa-status-text'].textContent = '安裝 App';
    dom['pwa-status-btn'].title = '點擊將 Lumina Studio 安裝到桌面或主畫面';
    if (dom['mobile-pwa-text']) {
      dom['mobile-pwa-text'].textContent = '安裝 Lumina Studio App';
    }
  });

  const handlePwaInstallClick = async () => {
    if (!state.deferredInstallPrompt) {
      showToast('已支援離線快取；手機可從瀏覽器「分享／選單」→「加入主畫面」安裝');
      return;
    }
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    if (res.outcome === 'accepted') {
      dom['pwa-status-text'].textContent = '已安裝';
      if (dom['mobile-pwa-text']) dom['mobile-pwa-text'].textContent = '已安裝';
      showToast('Lumina Studio 已安裝完成');
    }
    state.deferredInstallPrompt = null;
    if (dom['brand-popover']) {
      dom['brand-popover'].hidden = true;
      dom['brand-menu-btn'].setAttribute('aria-expanded', 'false');
    }
  };

  dom['pwa-status-btn'].addEventListener('click', handlePwaInstallClick);
  if (dom['mobile-pwa-btn']) {
    dom['mobile-pwa-btn'].addEventListener('click', handlePwaInstallClick);
  }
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
      renderInspector();
      renderCanvas();
    });
  });

  // Dual mode switcher (一鍵模式 / 專業模式)
  document.querySelectorAll('[data-mode-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyMode(btn.dataset.modeBtn);
    });
  });

  // Mobile sheet swipe/drag handle (no tap-to-toggle; swipe up/down on handle or title bar)
  const panelEl = dom['inspector-panel'];
  const headerEl = panelEl?.querySelector('.inspector-header');
  const setSheetState = (next) => {
    panelEl.classList.remove('sheet-collapsed', 'sheet-expanded');
    if (next === 'collapsed') panelEl.classList.add('sheet-collapsed');
    else if (next === 'expanded') panelEl.classList.add('sheet-expanded');
  };
  const getSheetState = () => {
    if (panelEl.classList.contains('sheet-collapsed')) return 'collapsed';
    if (panelEl.classList.contains('sheet-expanded')) return 'expanded';
    return 'default';
  };
  const attachSheetDrag = (el) => {
    if (!el || !panelEl) return;
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      if (window.innerWidth > 900) return;
      if (el === headerEl && e.target.closest('button')) return;
      drag = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startH: panelEl.getBoundingClientRect().height,
        startState: getSheetState(),
        dy: 0
      };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.dy = e.clientY - drag.startY;
      if (Math.abs(drag.dy) <= 6) return;
      panelEl.classList.add('sheet-dragging');
      if (drag.startState === 'collapsed' && drag.dy < -8) {
        panelEl.classList.remove('sheet-collapsed');
      }
      const maxH = Math.round(window.innerHeight * 0.6);
      const nextH = Math.max(56, Math.min(maxH, drag.startH - drag.dy));
      panelEl.style.maxHeight = `${nextH}px`;
    });
    const finishDrag = (e) => {
      if (!drag || (e && e.pointerId !== drag.pointerId)) return;
      const { dy, startState } = drag;
      drag = null;
      panelEl.classList.remove('sheet-dragging');
      panelEl.style.maxHeight = '';
      if (Math.abs(dy) < 24) {
        setSheetState(startState);
        return;
      }
      let next = startState;
      if (dy >= 24) {
        // Swiped down
        next = (startState === 'expanded' && dy <= 140) ? 'default' : 'collapsed';
      } else if (dy <= -24) {
        // Swiped up
        next = (startState === 'collapsed' && dy >= -140) ? 'default' : 'expanded';
      }
      setSheetState(next);
    };
    el.addEventListener('pointerup', finishDrag);
    el.addEventListener('pointercancel', finishDrag);
  };
  attachSheetDrag(dom['sheet-handle']);
  attachSheetDrag(headerEl);

  // Brand icon popover (App name & PWA install button)
  if (dom['brand-menu-btn'] && dom['brand-popover']) {
    dom['brand-menu-btn'].addEventListener('click', (e) => {
      e.stopPropagation();
      const open = dom['brand-popover'].hidden;
      dom['brand-popover'].hidden = !open;
      dom['brand-menu-btn'].setAttribute('aria-expanded', String(open));
      if (open && !dom['theme-popover'].hidden) {
        dom['theme-popover'].hidden = true;
        dom['theme-btn'].setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Theme popover
  dom['theme-btn'].addEventListener('click', (e) => {
    e.stopPropagation();
    const open = dom['theme-popover'].hidden;
    dom['theme-popover'].hidden = !open;
    dom['theme-btn'].setAttribute('aria-expanded', String(open));
    if (open && dom['brand-popover'] && !dom['brand-popover'].hidden) {
      dom['brand-popover'].hidden = true;
      dom['brand-menu-btn'].setAttribute('aria-expanded', 'false');
    }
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
    if (dom['brand-popover'] && !dom['brand-popover'].hidden && !dom['brand-popover'].contains(e.target) && !dom['brand-menu-btn'].contains(e.target)) {
      dom['brand-popover'].hidden = true;
      dom['brand-menu-btn'].setAttribute('aria-expanded', 'false');
    }
  });

  // Undo / Redo / Auto Enhance / Compare / Reset
  dom['undo-btn'].addEventListener('click', undo);
  dom['redo-btn'].addEventListener('click', redo);
  if (dom['auto-enhance-btn']) dom['auto-enhance-btn'].addEventListener('click', applySmartAutoEnhance);
  if (dom['smart-banner-apply']) dom['smart-banner-apply'].addEventListener('click', applySmartAutoEnhance);
  if (dom['smart-banner-close']) {
    dom['smart-banner-close'].addEventListener('click', () => {
      state.smartBannerDismissed = true;
      dom['smart-banner'].hidden = true;
    });
  }
  dom['compare-btn'].addEventListener('click', toggleCompare);
  dom['footer-compare-btn'].addEventListener('click', toggleCompare);
  dom['compare-badge'].addEventListener('click', toggleCompare);
  dom['tool-reset-btn'].addEventListener('click', resetCurrentTool);
  dom['footer-reset-all-btn'].addEventListener('click', resetAll);

  // Zoom controls
  dom['zoom-out-btn'].addEventListener('click', () => {
    state.zoom = Math.max(0.4, Number((state.zoom - 0.2).toFixed(2)));
    applyViewportTransform();
  });
  dom['zoom-in-btn'].addEventListener('click', () => {
    state.zoom = Math.min(4, Number((state.zoom + 0.2).toFixed(2)));
    applyViewportTransform();
  });
  dom['zoom-fit-btn'].addEventListener('click', () => {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyViewportTransform();
  });

  // Export modal
  dom['export-btn'].addEventListener('click', openExportModal);
  dom['export-close-btn'].addEventListener('click', closeExportModal);
  dom['export-cancel-btn'].addEventListener('click', closeExportModal);
  if (dom['export-copy-btn']) dom['export-copy-btn'].addEventListener('click', copyCanvasToClipboard);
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

  // Shortcuts modal
  const openShortcuts = () => { if (dom['shortcuts-modal']) dom['shortcuts-modal'].hidden = false; };
  const closeShortcuts = () => { if (dom['shortcuts-modal']) dom['shortcuts-modal'].hidden = true; };
  if (dom['shortcuts-btn']) dom['shortcuts-btn'].addEventListener('click', openShortcuts);
  if (dom['shortcuts-close-btn']) dom['shortcuts-close-btn'].addEventListener('click', closeShortcuts);
  if (dom['shortcuts-ok-btn']) dom['shortcuts-ok-btn'].addEventListener('click', closeShortcuts);
  if (dom['shortcuts-modal']) {
    dom['shortcuts-modal'].addEventListener('click', (e) => {
      if (e.target === dom['shortcuts-modal']) closeShortcuts();
    });
  }

  // Draft restore banner
  if (dom['draft-restore-btn']) {
    dom['draft-restore-btn'].addEventListener('click', () => {
      const draft = state.pendingDraft;
      if (!draft) return;
      dom['draft-banner'].hidden = true;
      state.pendingDraft = null;
      const applyRestored = () => {
        state.params = mergeParamsWithDefaults(draft.params);
        state.exif = draft.exif || null;
        state.imageName = draft.imageName || state.imageName;
        state.history = [];
        state.historyIndex = -1;
        pushHistory();
        renderInspector();
        renderCanvas();
        showToast('已恢復上次未完成的草稿');
      };
      if (draft.sourceDataUrl) {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          state.sourceCanvas = c;
          state.sourceVersion += 1;
          state.userImportedCount += 1;
          state.detectedFaces = [];
          state.personMaskCanvas = null;
          state.faceCacheKey = '';
          updateSmartDiagnosis(c);
          applyRestored();
        };
        img.src = draft.sourceDataUrl;
      } else {
        applyRestored();
      }
    });
  }
  if (dom['draft-dismiss-btn']) {
    dom['draft-dismiss-btn'].addEventListener('click', () => {
      dom['draft-banner'].hidden = true;
      state.pendingDraft = null;
      clearDraftFromDB();
    });
  }

  // Clipboard paste image (Ctrl+V)
  window.addEventListener('paste', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        const blob = items[i].getAsFile();
        if (blob) {
          e.preventDefault();
          const named = new File([blob], `clipboard-${Date.now()}.png`, { type: blob.type });
          loadImageFile(named);
          showToast('已從剪貼簿貼上圖片');
        }
        break;
      }
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space' && !state.spaceHeld) {
      e.preventDefault();
      state.spaceHeld = true;
      applyViewportTransform();
    } else if (e.key === '\\' && !state.peekingOriginal) {
      state.peekingOriginal = true;
      renderCanvas();
    } else if (e.key === '?') {
      openShortcuts();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copyCanvasToClipboard();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      redo();
    } else if (e.key === 'Escape') {
      closeExportModal();
      closeShortcuts();
      dom['theme-popover'].hidden = true;
      if (dom['brand-popover']) {
        dom['brand-popover'].hidden = true;
        dom['brand-menu-btn'].setAttribute('aria-expanded', 'false');
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state.spaceHeld) {
      state.spaceHeld = false;
      state.isPanning = false;
      applyViewportTransform();
    } else if (e.key === '\\' && state.peekingOriginal) {
      state.peekingOriginal = false;
      renderCanvas();
    }
  });
}

function loadDemoPortrait() {
  const img = new Image();
  img.onload = () => {
    // Only apply if user hasn't already imported their own photo
    if (state.sourceVersion !== 0) return;
    const maxDim = 1400;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (w > maxDim || h > maxDim) {
      const s = maxDim / Math.max(w, h);
      w = Math.round(w * s);
      h = Math.round(h * s);
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);

    state.sourceCanvas = c;
    state.sourceVersion += 1;
    state.imageName = 'Lumina_範例人像.jpg';
    state.detectedFaces = [];
    state.personMaskCanvas = null;
    state.faceProfile = null;
    state.faceProfiles = [];
    state.faceCacheKey = '';
    updateSmartDiagnosis(c);
    pushHistory();
    renderCanvas();
  };
  img.onerror = () => {
    if (state.sourceVersion !== 0 || state.sourceCanvas) return;
    state.sourceCanvas = createDemoPortraitCanvas();
    updateSmartDiagnosis(state.sourceCanvas);
    pushHistory();
    renderCanvas();
  };
  img.src = './assets/demo-portrait.jpg?v=13';
}

function init() {
  cacheDom();
  applyTheme(state.theme);
  applyLayout();
  applyMode(state.mode, { persist: false, silent: true });
  bindGlobalEvents();
  bindCanvasPointerEvents();
  setupPWA();
  loadDemoPortrait();
  // Check for auto-saved draft in IndexedDB
  loadDraftFromDB().then((draft) => {
    if (draft && draft.params && dom['draft-banner']) {
      state.pendingDraft = draft;
      const mins = Math.max(1, Math.round((Date.now() - (draft.savedAt || Date.now())) / 60000));
      if (dom['draft-banner-text']) {
        const label = mins < 60 ? `${mins} 分鐘前` : `${Math.round(mins / 60)} 小時前`;
        dom['draft-banner-text'].textContent = `偵測到 ${label}的未完成草稿（${draft.imageName || '照片'}）· 點擊恢復`;
      }
      dom['draft-banner'].hidden = false;
    }
  }).catch(() => {});
}

init();
