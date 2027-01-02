/* ============================================================
   Lumina Studio — MediaPipe Face Landmarker & WebGL Beauty Engine
   468+ facial landmarks, WebGL Frequency Separation skin smoothing,
   and GPU-accelerated local warp (瘦臉 / 拉皮緊緻 / 大眼)
   ============================================================ */

import { applyFrequencySeparationSkinWebGL } from './webgl-engine.js';

const VISION_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM_BASE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEGMENTER_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

// Canonical MediaPipe Face Mesh landmark contour indices
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
export const LEFT_EYE = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
export const RIGHT_EYE = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];
export const LEFT_EYEBROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
export const RIGHT_EYEBROW = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
export const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
export const LEFT_UNDER_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 128, 121, 120, 119, 118, 117, 111];
export const RIGHT_UNDER_EYE = [362, 382, 381, 380, 374, 373, 390, 249, 263, 340, 346, 347, 348, 349, 350, 357];
export const LEFT_NASOLABIAL = [129, 203, 206, 216, 212];
export const RIGHT_NASOLABIAL = [358, 423, 426, 436, 432];
export const INNER_LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
export const NOSE_BRIDGE = [168, 6, 197, 195, 5, 4];
export const LEFT_NOSE_SIDE = [193, 122, 196, 3, 236, 198];
export const RIGHT_NOSE_SIDE = [417, 351, 419, 248, 456, 420];

let landmarkerInstance = null;
let landmarkerPromise = null;
let segmenterInstance = null;
let segmenterPromise = null;
let cachedVisionModule = null;

async function loadVisionModule() {
  if (!cachedVisionModule) {
    cachedVisionModule = await import(VISION_BUNDLE_URL);
  }
  return cachedVisionModule;
}

/**
 * Lazily initialize the MediaPipe FaceLandmarker singleton.
 */
export async function initFaceLandmarker() {
  if (landmarkerInstance) return landmarkerInstance;
  if (landmarkerPromise) return landmarkerPromise;

  landmarkerPromise = (async () => {
    const vision = await loadVisionModule();
    const { FilesetResolver, FaceLandmarker } = vision;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

    try {
      landmarkerInstance = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_MODEL_URL,
          delegate: 'GPU'
        },
        runningMode: 'IMAGE',
        numFaces: 8,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false
      });
    } catch {
      landmarkerInstance = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_MODEL_URL,
          delegate: 'CPU'
        },
        runningMode: 'IMAGE',
        numFaces: 8,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false
      });
    }
    return landmarkerInstance;
  })();

  try {
    return await landmarkerPromise;
  } catch (err) {
    landmarkerPromise = null;
    throw err;
  }
}

/**
 * Lazily initialize the MediaPipe ImageSegmenter (Selfie Segmenter) singleton.
 */
export async function initImageSegmenter() {
  if (segmenterInstance) return segmenterInstance;
  if (segmenterPromise) return segmenterPromise;

  segmenterPromise = (async () => {
    const vision = await loadVisionModule();
    const { FilesetResolver, ImageSegmenter } = vision;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

    try {
      segmenterInstance = await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: SEGMENTER_MODEL_URL,
          delegate: 'GPU'
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    } catch {
      segmenterInstance = await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: SEGMENTER_MODEL_URL,
          delegate: 'CPU'
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    }
    return segmenterInstance;
  })();

  try {
    return await segmenterPromise;
  } catch (err) {
    segmenterPromise = null;
    throw err;
  }
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Segment the person foreground from the background.
 * Returns an offscreen HTMLCanvasElement alpha mask (or null on error).
 */
export async function segmentPerson(canvas, faces = []) {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
  let result = null;
  try {
    const segmenter = await initImageSegmenter();
    result = segmenter.segment(canvas);
    const masks = result?.confidenceMasks;
    if (!masks || masks.length === 0) return null;

    // Selfie segmenter: index 1 is person when 2 masks exist; otherwise index 0
    const maskObj = masks.length >= 2 ? masks[1] : masks[0];
    const mw = maskObj.width;
    const mh = maskObj.height;
    const raw = maskObj.getAsFloat32Array();
    if (!raw || raw.length === 0) return null;

    // Auto-verify polarity using detected nose tip (landmark #1)
    let invert = false;
    if (faces && faces.length > 0 && faces[0]?.[1]) {
      const nose = faces[0][1];
      const nx = Math.max(0, Math.min(mw - 1, Math.round(nose.x * (mw - 1))));
      const ny = Math.max(0, Math.min(mh - 1, Math.round(nose.y * (mh - 1))));
      const val = raw[ny * mw + nx];
      if (val < 0.5) invert = true;
    }

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = mw;
    maskCanvas.height = mh;
    const mctx = maskCanvas.getContext('2d');
    const imgData = mctx.createImageData(mw, mh);
    const d = imgData.data;

    for (let i = 0; i < mw * mh; i += 1) {
      const p = invert ? (1 - raw[i]) : raw[i];
      // Smooth ramp for C1-continuous displacement falloff in the WebGL warp shader
      const alpha = Math.round(smoothstep(0.30, 0.75, p) * 255);
      const o = i * 4;
      d[o] = 255;
      d[o + 1] = 255;
      d[o + 2] = 255;
      d[o + 3] = alpha;
    }
    mctx.putImageData(imgData, 0, 0);
    return maskCanvas;
  } catch (err) {
    console.warn('MediaPipe Selfie Segmenter failed:', err);
    return null;
  } finally {
    if (result?.confidenceMasks) {
      result.confidenceMasks.forEach((m) => {
        try { m.close(); } catch { /* ignore */ }
      });
    }
  }
}

/**
 * Detect facial landmarks on an HTMLCanvasElement.
 * Returns Array<Array<{x, y, z}>> (empty array if no face or on error).
 */
export async function detectFaces(canvas) {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return [];
  try {
    const landmarker = await initFaceLandmarker();
    const result = landmarker.detect(canvas);
    return Array.isArray(result?.faceLandmarks) ? result.faceLandmarks : [];
  } catch (err) {
    console.warn('MediaPipe FaceLandmarker detection failed:', err);
    return [];
  }
}

/* ============================================================
   Skin Mask Helpers & Beauty Compositing
   ============================================================ */
function tracePolygon(ctx, landmarks, indices, width, height) {
  if (!indices.length) return;
  ctx.beginPath();
  for (let i = 0; i < indices.length; i += 1) {
    const pt = landmarks[indices[i]];
    if (!pt) continue;
    const px = pt.x * width;
    const py = pt.y * height;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function buildSkinMaskCanvas(faces, width, height) {
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const mctx = mask.getContext('2d');

  // Compute feather scale relative to canvas size
  const feather = Math.max(4, Math.min(20, Math.round(Math.min(width, height) * 0.014)));
  const featurePad = Math.max(3, Math.round(feather * 0.55));

  // Fill face oval with soft feathering
  mctx.save();
  mctx.fillStyle = '#FFFFFF';
  mctx.filter = `blur(${feather}px)`;
  faces.forEach((lm) => {
    tracePolygon(mctx, lm, FACE_OVAL, width, height);
    mctx.fill();
  });
  mctx.restore();

  // Punch out eyes, eyebrows, and lips so features stay crisp
  mctx.save();
  mctx.globalCompositeOperation = 'destination-out';
  mctx.fillStyle = '#000000';
  mctx.strokeStyle = '#000000';
  mctx.lineJoin = 'round';
  mctx.lineWidth = featurePad * 2;
  mctx.filter = `blur(${Math.max(2, Math.round(feather * 0.45))}px)`;
  faces.forEach((lm) => {
    [LEFT_EYE, RIGHT_EYE, LEFT_EYEBROW, RIGHT_EYEBROW, LIPS].forEach((group) => {
      tracePolygon(mctx, lm, group, width, height);
      mctx.fill();
      mctx.stroke();
    });
  });
  mctx.restore();

  return mask;
}

/**
 * Apply skin-masked smoothing (磨皮), conservative auto-blemish dampening (自動去斑),
 * and warm-white brightening (美白) strictly inside the detected skin regions.
 */
export function applySkinMaskBeauty(ctx, sourceCanvas, faces, beauty, filterStr, drawRect) {
  if (!faces || faces.length === 0) return;
  const {
    smooth = 0,
    texturePreserve = 60,
    whiten = 0,
    autoBlemish = false,
    darkCircles = 0,
    nasolabial = 0,
    eyeBrighten = 0,
    blush = 0,
    faceLight = 0,
    antiShine = 0,
    contour = 0,
    browEnhance = 0,
    lipTint = 0,
    teethWhiten = 0
  } = beauty;
  const hasAny = smooth > 0 || whiten > 0 || autoBlemish || darkCircles > 0 || nasolabial > 0
    || eyeBrighten > 0 || blush > 0 || faceLight > 0 || antiShine > 0 || contour > 0
    || browEnhance > 0 || lipTint > 0 || teethWhiten > 0;
  if (!hasAny) return;

  const w = Math.max(1, Math.round(drawRect.w));
  const h = Math.max(1, Math.round(drawRect.h));
  const dx = drawRect.x;
  const dy = drawRect.y;

  const skinMask = buildSkinMaskCanvas(faces, w, h);

  // 1. 磨皮 — Commercial-grade WebGL Bilateral Filter + Frequency Separation (with 2D fallback)
  if (smooth > 0) {
    let appliedWebGL = false;
    const region = document.createElement('canvas');
    region.width = w;
    region.height = h;
    region.getContext('2d').drawImage(ctx.canvas, dx, dy, drawRect.w, drawRect.h, 0, 0, w, h);

    const glSkin = applyFrequencySeparationSkinWebGL(region, skinMask, smooth / 100, texturePreserve);
    if (glSkin) {
      ctx.save();
      ctx.drawImage(glSkin, dx, dy, drawRect.w, drawRect.h);
      ctx.restore();
      appliedWebGL = true;
    }

    if (!appliedWebGL) {
      const blurPx = 1.6 + (smooth / 100) * 6.5;
      const layer = document.createElement('canvas');
      layer.width = w;
      layer.height = h;
      const lctx = layer.getContext('2d');

      lctx.save();
      lctx.filter = `${filterStr ? `${filterStr} ` : ''}blur(${blurPx.toFixed(1)}px)`;
      lctx.drawImage(sourceCanvas, 0, 0, w, h);
      lctx.restore();

      lctx.save();
      lctx.globalCompositeOperation = 'destination-in';
      lctx.drawImage(skinMask, 0, 0);
      lctx.restore();

      ctx.save();
      ctx.globalAlpha = Math.min(0.82, smooth / 100 * 0.78);
      ctx.drawImage(layer, dx, dy, drawRect.w, drawRect.h);
      ctx.restore();
    }
  }

  // 2. 自動去斑 — Two-scale Difference-of-Gaussians small-spot detector (preserves facial shadows)
  if (autoBlemish) {
    const scale = Math.min(1, 640 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * scale));
    const sh = Math.max(1, Math.round(h * scale));

    const origSmall = document.createElement('canvas');
    origSmall.width = sw;
    origSmall.height = sh;
    const octx = origSmall.getContext('2d');
    octx.drawImage(ctx.canvas, dx, dy, drawRect.w, drawRect.h, 0, 0, sw, sh);

    const tightR = Math.max(2, Math.round(Math.min(sw, sh) * 0.0055));
    const wideR = Math.max(6, tightR * 3);

    const blurTight = document.createElement('canvas');
    blurTight.width = sw;
    blurTight.height = sh;
    const btctx = blurTight.getContext('2d');
    btctx.filter = `blur(${tightR}px)`;
    btctx.drawImage(origSmall, 0, 0);
    btctx.filter = 'none';

    const blurWide = document.createElement('canvas');
    blurWide.width = sw;
    blurWide.height = sh;
    const bwctx = blurWide.getContext('2d');
    bwctx.filter = `blur(${wideR}px)`;
    bwctx.drawImage(origSmall, 0, 0);
    bwctx.filter = 'none';

    const maskSmall = document.createElement('canvas');
    maskSmall.width = sw;
    maskSmall.height = sh;
    const msctx = maskSmall.getContext('2d');
    msctx.drawImage(skinMask, 0, 0, sw, sh);

    try {
      const origData = octx.getImageData(0, 0, sw, sh);
      const tightData = btctx.getImageData(0, 0, sw, sh);
      const wideData = bwctx.getImageData(0, 0, sw, sh);
      const maskData = msctx.getImageData(0, 0, sw, sh);
      const od = origData.data;
      const bt = tightData.data;
      const bw = wideData.data;
      const md = maskData.data;
      const out = new Uint8ClampedArray(od.length);

      for (let i = 0; i < od.length; i += 4) {
        const maskAlpha = md[i + 3] / 255;
        if (maskAlpha < 0.2) continue;

        const lumO = od[i] * 0.299 + od[i + 1] * 0.587 + od[i + 2] * 0.114;
        const lumTight = bt[i] * 0.299 + bt[i + 1] * 0.587 + bt[i + 2] * 0.114;
        const lumWide = bw[i] * 0.299 + bw[i + 1] * 0.587 + bw[i + 2] * 0.114;

        // Small dark spots/freckles vs small red acne spots
        const localDrop = lumTight - lumO;
        const redExcess = (od[i] - od[i + 1]) - (bt[i] - bt[i + 1]);
        const spotScore = smoothstep(9, 26, localDrop) + smoothstep(6, 20, redExcess) * 0.65;
        // Reject broad facial shadows, nose borders, and dark glasses rims
        const flatnessGate = 1.0 - smoothstep(7, 16, Math.abs(lumTight - lumWide));
        const strength = Math.min(0.75, spotScore * flatnessGate * 0.72) * maskAlpha;

        if (strength > 0.02) {
          out[i] = bt[i];
          out[i + 1] = bt[i + 1];
          out[i + 2] = bt[i + 2];
          out[i + 3] = Math.round(strength * 255);
        }
      }

      const patchCanvas = document.createElement('canvas');
      patchCanvas.width = sw;
      patchCanvas.height = sh;
      patchCanvas.getContext('2d').putImageData(new ImageData(out, sw, sh), 0, 0);

      ctx.save();
      ctx.filter = 'blur(1px)';
      ctx.drawImage(patchCanvas, dx, dy, drawRect.w, drawRect.h);
      ctx.restore();
    } catch {
      // Ignore pixel access errors if canvas is tainted
    }
  }

  // 3. 美白 — Skin-masked warm-white brightness lift (won't wash out hair/backdrop)
  if (whiten > 0) {
    const tint = document.createElement('canvas');
    tint.width = w;
    tint.height = h;
    const tctx = tint.getContext('2d');
    tctx.fillStyle = '#FFF9F4';
    tctx.fillRect(0, 0, w, h);
    tctx.globalCompositeOperation = 'destination-in';
    tctx.drawImage(skinMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.65, (whiten / 100) * 0.62);
    ctx.drawImage(tint, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.18, (whiten / 100) * 0.16);
    ctx.drawImage(tint, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 4. Targeted localized facial retouching (dark circles, nasolabial, eye brighten, blush)
  applyTargetedFaceRetouch(ctx, sourceCanvas, faces, beauty, filterStr, drawRect, skinMask);
}

function tracePolyline(ctx, landmarks, indices, width, height) {
  if (!indices.length) return;
  ctx.beginPath();
  for (let i = 0; i < indices.length; i += 1) {
    const pt = landmarks[indices[i]];
    if (!pt) continue;
    const px = pt.x * width;
    const py = pt.y * height;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
}

/**
 * Targeted localized facial retouching powered by 468+ MediaPipe landmarks:
 * - 去黑眼圈／眼袋 (darkCircles)
 * - 淡化法令紋 (nasolabial)
 * - 亮眼 (eyeBrighten)
 * - 自然氣色腮紅 (blush)
 */
export function applyTargetedFaceRetouch(ctx, sourceCanvas, faces, beauty, filterStr, drawRect, existingSkinMask = null) {
  if (!faces || faces.length === 0) return;
  const {
    darkCircles = 0,
    nasolabial = 0,
    eyeBrighten = 0,
    blush = 0,
    faceLight = 0,
    antiShine = 0,
    contour = 0,
    browEnhance = 0,
    lipTint = 0,
    lipColor = '#D15B66',
    teethWhiten = 0
  } = beauty;
  if (darkCircles <= 0 && nasolabial <= 0 && eyeBrighten <= 0 && blush <= 0
    && faceLight <= 0 && antiShine <= 0 && contour <= 0 && browEnhance <= 0
    && lipTint <= 0 && teethWhiten <= 0) return;

  const w = Math.max(1, Math.round(drawRect.w));
  const h = Math.max(1, Math.round(drawRect.h));
  const dx = drawRect.x;
  const dy = drawRect.y;
  const skinMask = existingSkinMask || buildSkinMaskCanvas(faces, w, h);

  // 1. 去黑眼圈／眼袋 (Under-eye smoothing + warm peach concealer lift)
  if (darkCircles > 0) {
    const s = darkCircles / 100;
    const ueMask = document.createElement('canvas');
    ueMask.width = w;
    ueMask.height = h;
    const uctx = ueMask.getContext('2d');
    const feather = Math.max(4, Math.min(18, Math.round(Math.min(w, h) * 0.014)));

    uctx.save();
    uctx.fillStyle = '#FFFFFF';
    uctx.filter = `blur(${feather}px)`;
    faces.forEach((lm) => {
      tracePolygon(uctx, lm, LEFT_UNDER_EYE, w, h);
      uctx.fill();
      tracePolygon(uctx, lm, RIGHT_UNDER_EYE, w, h);
      uctx.fill();
    });
    uctx.restore();

    // Exclude actual eye opening & lower lashes
    uctx.save();
    uctx.globalCompositeOperation = 'destination-out';
    uctx.fillStyle = '#000000';
    uctx.strokeStyle = '#000000';
    uctx.lineWidth = Math.max(2, Math.round(feather * 0.6));
    uctx.filter = `blur(${Math.max(2, Math.round(feather * 0.35))}px)`;
    faces.forEach((lm) => {
      tracePolygon(uctx, lm, LEFT_EYE, w, h);
      uctx.fill();
      uctx.stroke();
      tracePolygon(uctx, lm, RIGHT_EYE, w, h);
      uctx.fill();
      uctx.stroke();
    });
    uctx.restore();

    // Soft blur layer to smooth eye-bag shadow transition
    const blurLayer = document.createElement('canvas');
    blurLayer.width = w;
    blurLayer.height = h;
    const bctx = blurLayer.getContext('2d');
    bctx.save();
    bctx.filter = `${filterStr ? `${filterStr} ` : ''}blur(${(2.5 + s * 6).toFixed(1)}px)`;
    bctx.drawImage(sourceCanvas, 0, 0, w, h);
    bctx.restore();
    bctx.globalCompositeOperation = 'destination-in';
    bctx.drawImage(ueMask, 0, 0);

    ctx.save();
    ctx.globalAlpha = Math.min(0.65, s * 0.62);
    ctx.drawImage(blurLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    // Warm peach concealer lift (neutralizes cool/bluish dark circles)
    const concealer = document.createElement('canvas');
    concealer.width = w;
    concealer.height = h;
    const cctx = concealer.getContext('2d');
    cctx.fillStyle = '#FFE4D1';
    cctx.fillRect(0, 0, w, h);
    cctx.globalCompositeOperation = 'destination-in';
    cctx.drawImage(ueMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.75, s * 0.72);
    ctx.drawImage(concealer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.24, s * 0.22);
    ctx.drawImage(concealer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 2. 淡化法令紋 (Soft crease lightening along nasolabial folds)
  if (nasolabial > 0) {
    const s = nasolabial / 100;
    const nlMask = document.createElement('canvas');
    nlMask.width = w;
    nlMask.height = h;
    const nctx = nlMask.getContext('2d');

    nctx.save();
    nctx.strokeStyle = '#FFFFFF';
    nctx.lineCap = 'round';
    nctx.lineJoin = 'round';
    faces.forEach((lm) => {
      const fw = Math.hypot((lm[454].x - lm[234].x) * w, (lm[454].y - lm[234].y) * h);
      const bandW = Math.max(6, fw * 0.065);
      nctx.lineWidth = bandW;
      nctx.filter = `blur(${Math.max(3, Math.round(bandW * 0.45))}px)`;
      tracePolyline(nctx, lm, LEFT_NASOLABIAL, w, h);
      nctx.stroke();
      tracePolyline(nctx, lm, RIGHT_NASOLABIAL, w, h);
      nctx.stroke();
    });
    nctx.restore();

    nctx.save();
    nctx.globalCompositeOperation = 'destination-out';
    nctx.fillStyle = '#000000';
    nctx.filter = 'blur(2px)';
    faces.forEach((lm) => {
      tracePolygon(nctx, lm, LIPS, w, h);
      nctx.fill();
    });
    nctx.restore();

    const smoothBand = document.createElement('canvas');
    smoothBand.width = w;
    smoothBand.height = h;
    const sctx = smoothBand.getContext('2d');
    sctx.save();
    sctx.filter = `${filterStr ? `${filterStr} ` : ''}blur(${(3 + s * 6).toFixed(1)}px)`;
    sctx.drawImage(sourceCanvas, 0, 0, w, h);
    sctx.restore();
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(nlMask, 0, 0);

    ctx.save();
    ctx.globalAlpha = Math.min(0.68, s * 0.65);
    ctx.drawImage(smoothBand, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    const lift = document.createElement('canvas');
    lift.width = w;
    lift.height = h;
    const lctx = lift.getContext('2d');
    lctx.fillStyle = '#FFF0E4';
    lctx.fillRect(0, 0, w, h);
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(nlMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.62, s * 0.58);
    ctx.drawImage(lift, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 3. 亮眼 (Crisp eye brightening & clarity strictly inside eye contours)
  if (eyeBrighten > 0) {
    const s = eyeBrighten / 100;
    const eyeMask = document.createElement('canvas');
    eyeMask.width = w;
    eyeMask.height = h;
    const ectx = eyeMask.getContext('2d');
    ectx.save();
    ectx.fillStyle = '#FFFFFF';
    ectx.filter = 'blur(2px)';
    faces.forEach((lm) => {
      tracePolygon(ectx, lm, LEFT_EYE, w, h);
      ectx.fill();
      tracePolygon(ectx, lm, RIGHT_EYE, w, h);
      ectx.fill();
    });
    ectx.restore();

    const eyeLayer = document.createElement('canvas');
    eyeLayer.width = w;
    eyeLayer.height = h;
    const elctx = eyeLayer.getContext('2d');
    elctx.save();
    elctx.filter = `${filterStr ? `${filterStr} ` : ''}brightness(1.12) contrast(1.14) saturate(1.06)`;
    elctx.drawImage(sourceCanvas, 0, 0, w, h);
    elctx.restore();
    elctx.globalCompositeOperation = 'destination-in';
    elctx.drawImage(eyeMask, 0, 0);

    ctx.save();
    ctx.globalAlpha = Math.min(0.85, s * 0.85);
    ctx.drawImage(eyeLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 4. 自然氣色腮紅 (Soft rose-peach cheek warmth masked to skin)
  if (blush > 0) {
    const s = blush / 100;
    const blushLayer = document.createElement('canvas');
    blushLayer.width = w;
    blushLayer.height = h;
    const blctx = blushLayer.getContext('2d');

    faces.forEach((lm) => {
      const fw = Math.hypot((lm[454].x - lm[234].x) * w, (lm[454].y - lm[234].y) * h);
      const r = Math.max(12, fw * 0.16);
      const centers = [
        { x: (lm[117].x + lm[205].x) * 0.5 * w, y: (lm[117].y + lm[205].y) * 0.5 * h },
        { x: (lm[346].x + lm[425].x) * 0.5 * w, y: (lm[346].y + lm[425].y) * 0.5 * h }
      ];
      centers.forEach(({ x, y }) => {
        const g = blctx.createRadialGradient(x, y, r * 0.08, x, y, r);
        g.addColorStop(0, 'rgba(232, 130, 118, 0.72)');
        g.addColorStop(0.55, 'rgba(232, 130, 118, 0.28)');
        g.addColorStop(1, 'rgba(232, 130, 118, 0)');
        blctx.fillStyle = g;
        blctx.beginPath();
        blctx.arc(x, y, r, 0, Math.PI * 2);
        blctx.fill();
      });
    });

    blctx.globalCompositeOperation = 'destination-in';
    blctx.drawImage(skinMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.62, s * 0.58);
    ctx.drawImage(blushLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 5. 人臉補光 (Studio soft fill light strictly on face oval, never blowing out background)
  if (faceLight > 0) {
    const s = faceLight / 100;
    const lightMask = document.createElement('canvas');
    lightMask.width = w;
    lightMask.height = h;
    const lmctx = lightMask.getContext('2d');
    const feather = Math.max(8, Math.min(36, Math.round(Math.min(w, h) * 0.03)));

    lmctx.save();
    lmctx.filter = `blur(${feather}px)`;
    faces.forEach((lm) => {
      const cx = lm[1].x * w;
      const cy = (lm[1].y * 0.7 + lm[168].y * 0.3) * h;
      const fw = Math.hypot((lm[454].x - lm[234].x) * w, (lm[454].y - lm[234].y) * h);
      const fh = Math.hypot((lm[152].x - lm[10].x) * h, (lm[152].y - lm[10].y) * w);
      const rx = Math.max(24, fw * 0.78);
      const ry = Math.max(28, fh * 0.72);
      const g = lmctx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.15, cx, cy, Math.max(rx, ry));
      g.addColorStop(0, '#FFF7EE');
      g.addColorStop(0.65, 'rgba(255, 244, 232, 0.75)');
      g.addColorStop(1, 'rgba(255, 244, 232, 0)');
      lmctx.fillStyle = g;
      lmctx.beginPath();
      lmctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      lmctx.fill();
    });
    lmctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.85, s * 0.80);
    ctx.drawImage(lightMask, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.24, s * 0.22);
    ctx.drawImage(lightMask, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 6. 去油光 (Suppress specular T-zone shine hotspots toward local matte skin tone)
  if (antiShine > 0) {
    const s = antiShine / 100;
    const scale = Math.min(1, 640 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * scale));
    const sh = Math.max(1, Math.round(h * scale));

    const origSmall = document.createElement('canvas');
    origSmall.width = sw;
    origSmall.height = sh;
    const octx = origSmall.getContext('2d');
    octx.drawImage(ctx.canvas, dx, dy, drawRect.w, drawRect.h, 0, 0, sw, sh);

    const blurSmall = document.createElement('canvas');
    blurSmall.width = sw;
    blurSmall.height = sh;
    const bctx = blurSmall.getContext('2d');
    bctx.filter = `blur(${Math.max(4, Math.round(Math.min(sw, sh) * 0.025))}px)`;
    bctx.drawImage(origSmall, 0, 0);
    bctx.filter = 'none';

    const maskSmall = document.createElement('canvas');
    maskSmall.width = sw;
    maskSmall.height = sh;
    maskSmall.getContext('2d').drawImage(skinMask, 0, 0, sw, sh);

    try {
      const origData = octx.getImageData(0, 0, sw, sh);
      const blurData = bctx.getImageData(0, 0, sw, sh);
      const maskData = maskSmall.getContext('2d').getImageData(0, 0, sw, sh);
      const od = origData.data;
      const bd = blurData.data;
      const md = maskData.data;
      const out = new Uint8ClampedArray(od.length);

      for (let i = 0; i < od.length; i += 4) {
        const ma = md[i + 3] / 255;
        if (ma < 0.15) continue;
        const lumO = od[i] * 0.299 + od[i + 1] * 0.587 + od[i + 2] * 0.114;
        const lumB = bd[i] * 0.299 + bd[i + 1] * 0.587 + bd[i + 2] * 0.114;
        const lumWeight = smoothstep(188, 238, lumO);
        const diffWeight = smoothstep(6, 26, lumO - lumB);
        const factor = Math.min(0.55, lumWeight * diffWeight * 0.55) * s * ma;
        if (factor > 0.01) {
          out[i] = Math.round(bd[i] * 0.98);
          out[i + 1] = Math.round(bd[i + 1] * 0.98);
          out[i + 2] = Math.round(bd[i + 2] * 0.98);
          out[i + 3] = Math.round(factor * 255);
        }
      }

      const patch = document.createElement('canvas');
      patch.width = sw;
      patch.height = sh;
      patch.getContext('2d').putImageData(new ImageData(out, sw, sh), 0, 0);
      ctx.save();
      ctx.filter = 'blur(3px)';
      ctx.drawImage(patch, dx, dy, drawRect.w, drawRect.h);
      ctx.restore();
    } catch {
      // Ignore if tainted
    }
  }

  // 7. 立體修容 (Nose bridge + forehead/chin highlights, nose sides + outer jaw shadows)
  if (contour > 0) {
    const s = contour / 100;

    // Shadows (multiply, masked to skinMask)
    const shLayer = document.createElement('canvas');
    shLayer.width = w;
    shLayer.height = h;
    const shctx = shLayer.getContext('2d');

    faces.forEach((lm) => {
      const fw = Math.hypot((lm[454].x - lm[234].x) * w, (lm[454].y - lm[234].y) * h);
      shctx.save();
      shctx.strokeStyle = 'rgba(92, 62, 48, 0.75)';
      shctx.lineCap = 'round';
      shctx.lineJoin = 'round';
      shctx.lineWidth = Math.max(4, fw * 0.055);
      shctx.filter = `blur(${Math.max(4, Math.round(fw * 0.032))}px)`;
      tracePolyline(shctx, lm, LEFT_NOSE_SIDE, w, h);
      shctx.stroke();
      tracePolyline(shctx, lm, RIGHT_NOSE_SIDE, w, h);
      shctx.stroke();

      shctx.lineWidth = Math.max(8, fw * 0.11);
      shctx.strokeStyle = 'rgba(84, 56, 44, 0.65)';
      shctx.filter = `blur(${Math.max(6, Math.round(fw * 0.055))}px)`;
      tracePolyline(shctx, lm, [172, 136, 150], w, h);
      shctx.stroke();
      tracePolyline(shctx, lm, [397, 365, 379], w, h);
      shctx.stroke();
      shctx.restore();
    });
    shctx.globalCompositeOperation = 'destination-in';
    shctx.drawImage(skinMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(0.45, s * 0.42);
    ctx.drawImage(shLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    // Highlights (soft-light + subtle screen, masked to skinMask)
    const hiLayer = document.createElement('canvas');
    hiLayer.width = w;
    hiLayer.height = h;
    const hictx = hiLayer.getContext('2d');

    faces.forEach((lm) => {
      const fw = Math.hypot((lm[454].x - lm[234].x) * w, (lm[454].y - lm[234].y) * h);
      hictx.save();
      hictx.strokeStyle = '#FFF9F2';
      hictx.lineCap = 'round';
      hictx.lineJoin = 'round';
      hictx.lineWidth = Math.max(3, fw * 0.042);
      hictx.filter = `blur(${Math.max(3, Math.round(fw * 0.025))}px)`;
      tracePolyline(hictx, lm, NOSE_BRIDGE, w, h);
      hictx.stroke();

      hictx.filter = `blur(${Math.max(6, Math.round(fw * 0.045))}px)`;
      hictx.fillStyle = '#FFF9F2';
      // Forehead center (151) & chin (199)
      [[151, 0.14], [199, 0.085]].forEach(([idx, ratio]) => {
        const pt = lm[idx];
        if (!pt) return;
        hictx.beginPath();
        hictx.ellipse(pt.x * w, pt.y * h, fw * ratio, fw * ratio * 0.65, 0, 0, Math.PI * 2);
        hictx.fill();
      });
      hictx.restore();
    });
    hictx.globalCompositeOperation = 'destination-in';
    hictx.drawImage(skinMask, 0, 0);

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.62, s * 0.58);
    ctx.drawImage(hiLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 8. 眉毛加深 (Darken & sharpen eyebrows strictly inside brow masks)
  if (browEnhance > 0) {
    const s = browEnhance / 100;
    const browMask = document.createElement('canvas');
    browMask.width = w;
    browMask.height = h;
    const bmctx = browMask.getContext('2d');
    bmctx.save();
    bmctx.fillStyle = '#FFFFFF';
    bmctx.filter = 'blur(2.5px)';
    faces.forEach((lm) => {
      tracePolygon(bmctx, lm, LEFT_EYEBROW, w, h);
      bmctx.fill();
      tracePolygon(bmctx, lm, RIGHT_EYEBROW, w, h);
      bmctx.fill();
    });
    bmctx.restore();

    const browLayer = document.createElement('canvas');
    browLayer.width = w;
    browLayer.height = h;
    const brctx = browLayer.getContext('2d');
    brctx.save();
    brctx.filter = `${filterStr ? `${filterStr} ` : ''}brightness(0.76) contrast(1.28)`;
    brctx.drawImage(sourceCanvas, 0, 0, w, h);
    brctx.restore();
    brctx.globalCompositeOperation = 'destination-in';
    brctx.drawImage(browMask, 0, 0);

    ctx.save();
    ctx.globalAlpha = Math.min(0.82, s * 0.78);
    ctx.drawImage(browLayer, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 9. 自然潤唇 (Natural lip tint — per-face adaptive shade when available)
  if (lipTint > 0) {
    const s = lipTint / 100;
    const lipMask = document.createElement('canvas');
    lipMask.width = w;
    lipMask.height = h;
    const lpctx = lipMask.getContext('2d');
    const usePerFaceAdaptive = lipColor === 'adaptive' && Array.isArray(beauty.faceProfiles);
    lpctx.save();
    lpctx.filter = 'blur(2.5px)';
    faces.forEach((lm, idx) => {
      lpctx.fillStyle = usePerFaceAdaptive
        ? (beauty.faceProfiles[idx]?.adaptiveLipHex || beauty.resolvedLipColor || '#C97B7E')
        : (beauty.resolvedLipColor || lipColor || '#C97B7E');
      tracePolygon(lpctx, lm, LIPS, w, h);
      lpctx.fill();
    });
    lpctx.restore();

    // Punch out inner mouth / teeth
    lpctx.save();
    lpctx.globalCompositeOperation = 'destination-out';
    lpctx.fillStyle = '#000000';
    lpctx.filter = 'blur(1.5px)';
    faces.forEach((lm) => {
      tracePolygon(lpctx, lm, INNER_LIPS, w, h);
      lpctx.fill();
    });
    lpctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(0.24, s * 0.22);
    ctx.drawImage(lipMask, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.32, s * 0.30);
    ctx.drawImage(lipMask, dx, dy, drawRect.w, drawRect.h);
    ctx.restore();
  }

  // 10. 牙齒美白 (De-yellow & brighten tooth pixels inside INNER_LIPS only)
  if (teethWhiten > 0) {
    const s = teethWhiten / 100;
    const scale = Math.min(1, 640 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * scale));
    const sh = Math.max(1, Math.round(h * scale));

    const mouthMask = document.createElement('canvas');
    mouthMask.width = sw;
    mouthMask.height = sh;
    const mmctx = mouthMask.getContext('2d');
    mmctx.save();
    mmctx.fillStyle = '#FFFFFF';
    mmctx.filter = 'blur(1.5px)';
    faces.forEach((lm) => {
      tracePolygon(mmctx, lm, INNER_LIPS, sw, sh);
      mmctx.fill();
    });
    mmctx.restore();

    const mouthSrc = document.createElement('canvas');
    mouthSrc.width = sw;
    mouthSrc.height = sh;
    const msctx = mouthSrc.getContext('2d');
    msctx.drawImage(ctx.canvas, dx, dy, drawRect.w, drawRect.h, 0, 0, sw, sh);

    try {
      const srcData = msctx.getImageData(0, 0, sw, sh);
      const mData = mmctx.getImageData(0, 0, sw, sh);
      const sd = srcData.data;
      const md = mData.data;
      const out = new Uint8ClampedArray(sd.length);

      for (let i = 0; i < sd.length; i += 4) {
        const ma = md[i + 3] / 255;
        if (ma < 0.15) continue;
        const r = sd[i];
        const g = sd[i + 1];
        const b = sd[i + 2];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        // Target brighter, slightly yellow teeth while ignoring dark mouth cavities/red tongues
        if (lum > 105 && r >= b - 8 && (r - g) < 55) {
          const boost = 1 + 0.28 * s;
          out[i] = Math.min(255, Math.round(r * (1 + 0.12 * s)));
          out[i + 1] = Math.min(255, Math.round(g * (1 + 0.18 * s)));
          out[i + 2] = Math.min(255, Math.round(b * boost));
          out[i + 3] = Math.round(Math.min(0.9, s * 0.85) * ma * 255);
        }
      }

      const patch = document.createElement('canvas');
      patch.width = sw;
      patch.height = sh;
      patch.getContext('2d').putImageData(new ImageData(out, sw, sh), 0, 0);
      ctx.save();
      ctx.drawImage(patch, dx, dy, drawRect.w, drawRect.h);
      ctx.restore();
    } catch {
      // Ignore if tainted
    }
  }
}

/* ============================================================
   WebGL Local Face Warp (瘦臉 / 拉皮緊緻 / 大眼)
   ============================================================ */
const MAX_WARPS = 24;

const VERTEX_SHADER_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
    // Flip Y so UV (0,0) aligns with top-left canvas/MediaPipe coordinates
    v_uv = vec2(a_pos.x * 0.5 + 0.5, 1.0 - (a_pos.y * 0.5 + 0.5));
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;
  uniform sampler2D u_mask;
  uniform float u_useMask;
  uniform float u_aspect;
  uniform int u_count;
  // xy = center UV, z = radius (normalized height units), w = mode (0 = directional push, 1 = radial enlarge)
  uniform vec4 u_posRadius[${MAX_WARPS}];
  // mode 0: xy = displacement vector in UV space; mode 1: x = strength
  uniform vec2 u_delta[${MAX_WARPS}];

  void main() {
    vec2 uv = v_uv;
    float wMask = u_useMask > 0.5 ? texture2D(u_mask, v_uv).a : 1.0;
    for (int i = 0; i < ${MAX_WARPS}; i++) {
      if (i >= u_count) break;
      vec4 pr = u_posRadius[i];
      vec2 center = pr.xy;
      float r = pr.z;
      float mode = pr.w;
      if (r <= 0.0001) continue;

      vec2 diff = (uv - center) * vec2(u_aspect, 1.0);
      float dist2 = dot(diff, diff);
      float r2 = r * r;
      if (dist2 < r2) {
        float t = 1.0 - dist2 / r2;
        float k = t * t;
        if (mode > 0.5) {
          float strength = u_delta[i].x;
          uv -= (uv - center) * (k * strength);
        } else {
          // Weight directional cheek/jaw displacement by the smooth person mask so background stays locked
          uv -= u_delta[i] * (k * wMask);
        }
      }
    }
    gl_FragColor = texture2D(u_tex, clamp(uv, 0.0, 1.0));
  }
`;

let glResources = null;

function getWebGLResources() {
  if (glResources) return glResources;
  const glCanvas = document.createElement('canvas');
  const gl = glCanvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const compile = (type, src) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('WebGL shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('WebGL program link error:', gl.getProgramInfoLog(program));
    return null;
  }

  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 1, -1, -1, 1,
    -1, 1, 1, -1, 1, 1
  ]), gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const makeTexture = () => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  };

  const texture = makeTexture();
  const maskTexture = makeTexture();
  const maskBuf = document.createElement('canvas');

  glResources = {
    canvas: glCanvas,
    maskBuf,
    gl,
    program,
    texture,
    maskTexture,
    uTex: gl.getUniformLocation(program, 'u_tex'),
    uMask: gl.getUniformLocation(program, 'u_mask'),
    uUseMask: gl.getUniformLocation(program, 'u_useMask'),
    uAspect: gl.getUniformLocation(program, 'u_aspect'),
    uCount: gl.getUniformLocation(program, 'u_count'),
    uPosRadius: gl.getUniformLocation(program, 'u_posRadius'),
    uDelta: gl.getUniformLocation(program, 'u_delta')
  };
  return glResources;
}

function distAspect(a, b, aspect) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * Apply GPU-accelerated WebGL local face warping (瘦臉, 拉皮緊緻, 大眼) onto `canvas`.
 * When `protectBg && personMaskCanvas`, only the person foreground is warped and
 * composited onto an untouched, edge-infilled background so straight lines never distort.
 */
export function applyFaceWarpWebGL(canvas, faces, beauty, drawRect, personMaskCanvas = null, protectBg = true) {
  if (!faces || faces.length === 0) return;
  const slim = beauty.slim || 0;
  const lift = beauty.lift || 0;
  const eye = beauty.eye || 0;
  const slimNose = beauty.slimNose || 0;
  if (slim <= 0 && lift <= 0 && eye <= 0 && slimNose <= 0) return;

  const res = getWebGLResources();
  if (!res) return;

  const cw = canvas.width;
  const ch = canvas.height;
  if (cw === 0 || ch === 0) return;

  const aspect = cw / ch;
  const toCanvasUV = (pt) => ({
    x: (drawRect.x + pt.x * drawRect.w) / cw,
    y: (drawRect.y + pt.y * drawRect.h) / ch
  });

  const useBgProtection = Boolean(protectBg && personMaskCanvas);
  const { gl, canvas: glCanvas, maskBuf, program, texture, maskTexture } = res;
  if (glCanvas.width !== cw || glCanvas.height !== ch) {
    glCanvas.width = cw;
    glCanvas.height = ch;
    gl.viewport(0, 0, cw, ch);
  }

  gl.useProgram(program);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  // Upload person mask once for all face passes
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTexture);
  if (useBgProtection) {
    if (maskBuf.width !== cw || maskBuf.height !== ch) {
      maskBuf.width = cw;
      maskBuf.height = ch;
    }
    const mctx = maskBuf.getContext('2d');
    mctx.clearRect(0, 0, cw, ch);
    mctx.save();
    mctx.filter = 'blur(4px)';
    mctx.drawImage(personMaskCanvas, drawRect.x, drawRect.y, drawRect.w, drawRect.h);
    mctx.restore();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskBuf);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  }

  gl.uniform1i(res.uTex, 0);
  gl.uniform1i(res.uMask, 1);
  gl.uniform1f(res.uUseMask, useBgProtection ? 1.0 : 0.0);
  gl.uniform1f(res.uAspect, aspect);

  const posRadius = new Float32Array(MAX_WARPS * 4);
  const delta = new Float32Array(MAX_WARPS * 2);
  const ctx = canvas.getContext('2d');

  // Execute one WebGL warp pass per face so group photos never hit the MAX_WARPS cap
  faces.forEach((lm) => {
    posRadius.fill(0);
    delta.fill(0);
    let count = 0;

    const pushOp = (cx, cy, r, mode, dx, dy) => {
      if (count >= MAX_WARPS || r <= 0.0001) return;
      posRadius[count * 4] = cx;
      posRadius[count * 4 + 1] = cy;
      posRadius[count * 4 + 2] = r;
      posRadius[count * 4 + 3] = mode;
      delta[count * 2] = dx;
      delta[count * 2 + 1] = dy;
      count += 1;
    };

    const leftCheekEdge = toCanvasUV(lm[234]);
    const rightCheekEdge = toCanvasUV(lm[454]);
    const faceWidth = Math.max(0.02, distAspect(leftCheekEdge, rightCheekEdge, aspect));

    const forehead = toCanvasUV(lm[10]);
    const chin = toCanvasUV(lm[152]);
    const noseTip = toCanvasUV(lm[1]);
    const centerLineX = (noseTip.x + chin.x) * 0.5;

    const upRawX = forehead.x - chin.x;
    const upRawY = forehead.y - chin.y;
    const upLen = Math.hypot(upRawX, upRawY) || 1;
    const upX = upRawX / upLen;
    const upY = upRawY / upLen;

    // 1. 大眼 (Radial enlarge centered on each eye — capped natural)
    if (eye > 0) {
      const eyePairs = [[33, 133], [362, 263]];
      const eyeStrength = (eye / 100) * 0.20;
      eyePairs.forEach(([outerIdx, innerIdx]) => {
        const p1 = toCanvasUV(lm[outerIdx]);
        const p2 = toCanvasUV(lm[innerIdx]);
        const ecx = (p1.x + p2.x) * 0.5;
        const ecy = (p1.y + p2.y) * 0.5;
        const eyeWidth = Math.max(0.01, distAspect(p1, p2, aspect));
        pushOp(ecx, ecy, eyeWidth * 1.12, 1.0, eyeStrength, 0);
      });
    }

    // 2. 瘦臉 (Lower-jaw & chin-side anchors — natural cap prevents pointy-chin distortion)
    if (slim > 0) {
      const jawIndices = [172, 136, 150, 397, 365, 379];
      const slimStrength = (slim / 100) * 0.052;
      const radius = faceWidth * 0.22;
      jawIndices.forEach((idx) => {
        const pt = toCanvasUV(lm[idx]);
        const anchorX = pt.x + (centerLineX - pt.x) * 0.15;
        const dirX = centerLineX - anchorX;
        const dirY = (chin.y - pt.y) * 0.14;
        pushOp(anchorX, pt.y, radius, 0.0, dirX * slimStrength, dirY * slimStrength);
      });
    }

    // 3. 拉皮緊緻 (Subtle lower-cheek & outer-eye lift — capped natural)
    if (lift > 0) {
      const cheekIndices = [172, 136, 397, 365];
      const liftAmount = (lift / 100) * 0.042 * faceWidth;
      const radius = faceWidth * 0.22;
      cheekIndices.forEach((idx) => {
        const pt = toCanvasUV(lm[idx]);
        const inwardX = (centerLineX - pt.x) * (lift / 100) * 0.035;
        pushOp(pt.x, pt.y, radius, 0.0, upX * liftAmount + inwardX, upY * liftAmount);
      });

      [33, 263].forEach((idx) => {
        const pt = toCanvasUV(lm[idx]);
        pushOp(pt.x, pt.y, faceWidth * 0.14, 0.0, upX * liftAmount * 0.35, upY * liftAmount * 0.35);
      });
    }

    // 4. 縮鼻翼 (Gentle inward pull on alar wings 129 / 358 toward nose tip)
    if (slimNose > 0) {
      const noseStrength = (slimNose / 100) * 0.075;
      const radius = faceWidth * 0.14;
      [129, 358].forEach((idx) => {
        const pt = toCanvasUV(lm[idx]);
        pushOp(pt.x, pt.y, radius, 0.0, (noseTip.x - pt.x) * noseStrength, 0);
      });
    }

    if (count === 0) return;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);

    gl.uniform1i(res.uCount, count);
    gl.uniform4fv(res.uPosRadius, posRadius);
    gl.uniform2fv(res.uDelta, delta);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    ctx.save();
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(glCanvas, 0, 0);
    ctx.restore();
  });
}

/* ============================================================
   Optional Landmark Contours Preview Overlay
   ============================================================ */
export function drawFaceLandmarksOverlay(ctx, faces, drawRect) {
  if (!faces || faces.length === 0) return;
  const groups = [
    { indices: FACE_OVAL, color: 'rgba(255, 248, 245, 0.85)', width: 2 },
    { indices: LEFT_EYE, color: 'rgba(253, 173, 154, 0.95)', width: 2 },
    { indices: RIGHT_EYE, color: 'rgba(253, 173, 154, 0.95)', width: 2 },
    { indices: LEFT_EYEBROW, color: 'rgba(255, 215, 150, 0.9)', width: 1.8 },
    { indices: RIGHT_EYEBROW, color: 'rgba(255, 215, 150, 0.9)', width: 1.8 },
    { indices: LIPS, color: 'rgba(140, 78, 63, 0.95)', width: 2 }
  ];

  ctx.save();
  ctx.translate(drawRect.x, drawRect.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  faces.forEach((lm) => {
    groups.forEach(({ indices, color, width }) => {
      tracePolygon(ctx, lm, indices, drawRect.w, drawRect.h);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, width * (Math.min(drawRect.w, drawRect.h) / 900));
      ctx.stroke();
    });
  });

  ctx.restore();
}

/* ============================================================
   Adaptive Face Profile Analysis (Skin, Lip, Under-Eye, Shine)
   ============================================================ */
function toHex(r, g, b) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [c(r), c(g), c(b)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function clampNeed(v) {
  return Number(Math.max(0.30, Math.min(1.0, v)).toFixed(2));
}

function getMedianRgbFromSamples(samples) {
  if (!samples.length) return null;
  samples.sort((a, b) => a.lum - b.lum);
  const start = Math.floor(samples.length * 0.25);
  const end = Math.max(start + 1, Math.ceil(samples.length * 0.75));
  const mid = samples.slice(start, end);
  let sr = 0; let sg = 0; let sb = 0;
  mid.forEach((p) => { sr += p.r; sg += p.g; sb += p.b; });
  return { r: sr / mid.length, g: sg / mid.length, b: sb / mid.length };
}

function analyzeSingleFace(fullData, sw, sh, lm) {
  const readPx = (x, y) => {
    const cx = Math.max(0, Math.min(sw - 1, x));
    const cy = Math.max(0, Math.min(sh - 1, y));
    const i = (cy * sw + cx) * 4;
    const r = fullData[i];
    const g = fullData[i + 1];
    const b = fullData[i + 2];
    return { r, g, b, lum: r * 0.299 + g * 0.587 + b * 0.114 };
  };

  // 1. Cheek skin tone + roughness + redness
  const cheekIndices = [117, 205, 346, 425, 118, 347];
  const skinSamples = [];
  let roughSum = 0;
  let roughCount = 0;

  cheekIndices.forEach((idx) => {
    const pt = lm[idx];
    if (!pt) return;
    const px = Math.round(pt.x * sw);
    const py = Math.round(pt.y * sh);
    for (let dy = -3; dy <= 3; dy += 1) {
      for (let dx = -3; dx <= 3; dx += 1) {
        const p = readPx(px + dx, py + dy);
        if (p.lum > 68 && p.lum < 238) {
          skinSamples.push(p);
          const pRight = readPx(px + dx + 1, py + dy);
          const pDown = readPx(px + dx, py + dy + 1);
          const localMean = (p.lum + pRight.lum + pDown.lum) / 3;
          roughSum += Math.abs(p.lum - localMean);
          roughCount += 1;
        }
      }
    }
  });

  const skinRgb = getMedianRgbFromSamples(skinSamples) || { r: 220, g: 173, b: 144 };
  const skinLum = skinRgb.r * 0.299 + skinRgb.g * 0.587 + skinRgb.b * 0.114;
  const skinRedness = (skinRgb.r - skinRgb.g) / Math.max(1, skinRgb.r + skinRgb.g + skinRgb.b);
  const skinRoughness = roughCount > 0 ? roughSum / roughCount : 5;
  const skinHex = toHex(skinRgb.r, skinRgb.g, skinRgb.b);
  const suggestedSkinColors = [
    toHex(skinRgb.r * 1.10, skinRgb.g * 1.09, skinRgb.b * 1.08),
    skinHex,
    toHex(skinRgb.r * 0.94, skinRgb.g * 0.91, skinRgb.b * 0.88)
  ];

  // 2. Native lip tone (LIPS minus INNER_LIPS)
  const lipMaskCanvas = document.createElement('canvas');
  lipMaskCanvas.width = sw;
  lipMaskCanvas.height = sh;
  const lmctx = lipMaskCanvas.getContext('2d');
  lmctx.fillStyle = '#FFFFFF';
  tracePolygon(lmctx, lm, LIPS, sw, sh);
  lmctx.fill();
  lmctx.globalCompositeOperation = 'destination-out';
  lmctx.fillStyle = '#000000';
  tracePolygon(lmctx, lm, INNER_LIPS, sw, sh);
  lmctx.fill();
  const lipMaskData = lmctx.getImageData(0, 0, sw, sh).data;

  const lipSamples = [];
  for (let i = 0; i < sw * sh; i += 1) {
    if (lipMaskData[i * 4 + 3] > 180) {
      const o = i * 4;
      const r = fullData[o];
      const g = fullData[o + 1];
      const b = fullData[o + 2];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum > 45 && lum < 235) lipSamples.push({ r, g, b, lum });
    }
  }
  const lipRgb = getMedianRgbFromSamples(lipSamples) || { r: 196, g: 120, b: 122 };
  const lipHex = toHex(lipRgb.r, lipRgb.g, lipRgb.b);
  const lipRedness = (lipRgb.r - lipRgb.g) / Math.max(1, lipRgb.r + lipRgb.g + lipRgb.b);
  const adaptiveLipHex = toHex(lipRgb.r * 1.08, lipRgb.g * 0.95, lipRgb.b * 0.95);

  // 3. Under-eye darkness vs cheek skin
  const ueMaskCanvas = document.createElement('canvas');
  ueMaskCanvas.width = sw;
  ueMaskCanvas.height = sh;
  const uctx = ueMaskCanvas.getContext('2d');
  uctx.fillStyle = '#FFFFFF';
  tracePolygon(uctx, lm, LEFT_UNDER_EYE, sw, sh);
  uctx.fill();
  tracePolygon(uctx, lm, RIGHT_UNDER_EYE, sw, sh);
  uctx.fill();
  uctx.globalCompositeOperation = 'destination-out';
  uctx.fillStyle = '#000000';
  tracePolygon(uctx, lm, LEFT_EYE, sw, sh);
  uctx.fill();
  tracePolygon(uctx, lm, RIGHT_EYE, sw, sh);
  uctx.fill();
  const ueMaskData = uctx.getImageData(0, 0, sw, sh).data;

  const ueSamples = [];
  for (let i = 0; i < sw * sh; i += 1) {
    if (ueMaskData[i * 4 + 3] > 180) {
      const o = i * 4;
      const r = fullData[o];
      const g = fullData[o + 1];
      const b = fullData[o + 2];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum > 40 && lum < 238) ueSamples.push({ r, g, b, lum });
    }
  }
  const ueRgb = getMedianRgbFromSamples(ueSamples) || skinRgb;
  const underEyeLum = ueRgb.r * 0.299 + ueRgb.g * 0.587 + ueRgb.b * 0.114;
  const darkCircleDelta = Math.max(0, skinLum - underEyeLum);

  // 4. T-zone shine ratio (151 forehead, 168/6/4 nose bridge & tip)
  const tZoneIndices = [151, 168, 6, 4];
  let tTotal = 0;
  let tBright = 0;
  tZoneIndices.forEach((idx) => {
    const pt = lm[idx];
    if (!pt) return;
    const px = Math.round(pt.x * sw);
    const py = Math.round(pt.y * sh);
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const p = readPx(px + dx, py + dy);
        tTotal += 1;
        if (p.lum > 195) tBright += 1;
      }
    }
  });
  const shineRatio = tTotal > 0 ? tBright / tTotal : 0;

  const smoothNeed = clampNeed(0.30 + smoothstep(2.0, 9.0, skinRoughness) * 0.70);
  const whitenNeed = clampNeed(1.0 - smoothstep(145, 200, skinLum) * 0.70);
  const lightNeed = clampNeed(1.0 - smoothstep(130, 185, skinLum) * 0.70);
  const blushNeed = clampNeed(1.0 - smoothstep(0.08, 0.22, skinRedness) * 0.70);
  const lipNeed = clampNeed(1.0 - smoothstep(0.11, 0.26, lipRedness) * 0.70);
  const darkCircleNeed = clampNeed(0.30 + smoothstep(4, 24, darkCircleDelta) * 0.70);
  const shineNeed = clampNeed(0.30 + smoothstep(0.02, 0.22, shineRatio) * 0.70);

  const tags = [];
  if (skinLum < 138) tags.push('臉部偏暗');
  else if (skinLum > 182) tags.push('膚色白皙');
  else tags.push('光線適中');

  if (skinRoughness < 3.6) tags.push('膚質細緻');
  if (lipRedness > 0.17 || skinRedness > 0.15) tags.push('氣色紅潤');
  if (darkCircleDelta > 15) tags.push('眼下微暗');
  if (shineRatio > 0.10) tags.push('T字微亮');

  return {
    skinHex,
    suggestedSkinColors,
    lipHex,
    adaptiveLipHex,
    skinLum,
    skinRedness,
    skinRoughness,
    lipRedness,
    darkCircleDelta,
    shineRatio,
    smoothNeed,
    whitenNeed,
    lightNeed,
    blushNeed,
    lipNeed,
    darkCircleNeed,
    shineNeed,
    summary: tags.slice(0, 3).join(' · ')
  };
}

/**
 * Analyze all detected faces in one shared snapshot (supports group photos cleanly).
 */
export function analyzeFaceProfiles(workCanvas, faces) {
  if (!workCanvas || !faces || faces.length === 0) return [];
  const w = workCanvas.width;
  const h = workCanvas.height;
  const scale = Math.min(1, 360 / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));

  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext('2d');
  sctx.drawImage(workCanvas, 0, 0, sw, sh);

  let fullData;
  try {
    fullData = sctx.getImageData(0, 0, sw, sh).data;
  } catch {
    return [];
  }

  return faces.map((lm) => analyzeSingleFace(fullData, sw, sh, lm));
}

/**
 * Backward-compatible single-face profile helper.
 */
export function analyzeFaceProfile(workCanvas, faces) {
  return analyzeFaceProfiles(workCanvas, faces)[0] || null;
}
