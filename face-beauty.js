/* ============================================================
   Lumina Studio — MediaPipe Face Landmarker & WebGL Beauty Engine
   468+ facial landmarks, feathered skin-mask smoothing/whitening,
   and GPU-accelerated local warp (瘦臉 / 拉皮緊緻 / 大眼)
   ============================================================ */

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
export const LEFT_UPPER_LID = [33, 246, 161, 160, 159, 158, 157, 173, 133];
export const RIGHT_UPPER_LID = [362, 398, 384, 385, 386, 387, 388, 466, 263];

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
        numFaces: 3,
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
        numFaces: 3,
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
      // Tighter threshold excludes background foliage/sky pixels bordering the jawline
      const alpha = Math.round(smoothstep(0.45, 0.85, p) * 255);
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
 * Build a clean unwarped background canvas with smooth inward edge infill
 * so slimming/lifting the face never leaves ghosting or stretches straight background lines.
 */
function buildCleanBackgroundCanvas(sourceCanvas, personMaskCanvas, drawRect) {
  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;

  // 0. Dilate cutout mask outward (~7–10px) so no cheek/earlobe rim remains in bgOnly
  const maxSmall = 360;
  const scale = Math.min(1, maxSmall / Math.max(cw, ch));
  const sw = Math.max(1, Math.round(cw * scale));
  const sh = Math.max(1, Math.round(ch * scale));

  const dilatedMask = document.createElement('canvas');
  dilatedMask.width = sw;
  dilatedMask.height = sh;
  const dctx = dilatedMask.getContext('2d');
  dctx.save();
  dctx.filter = 'blur(5px)';
  dctx.drawImage(personMaskCanvas, drawRect.x * scale, drawRect.y * scale, drawRect.w * scale, drawRect.h * scale);
  dctx.restore();
  try {
    const md = dctx.getImageData(0, 0, sw, sh);
    const data = md.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i + 3] = data[i + 3] > 18 ? 255 : 0;
    }
    dctx.putImageData(md, 0, 0);
  } catch {
    // Ignore if tainted
  }

  // 1. Background-only canvas (punch out dilated mask with gentle feather)
  const bgOnly = document.createElement('canvas');
  bgOnly.width = cw;
  bgOnly.height = ch;
  const bctx = bgOnly.getContext('2d');
  bctx.drawImage(sourceCanvas, 0, 0);

  bctx.save();
  bctx.globalCompositeOperation = 'destination-out';
  bctx.filter = 'blur(1.5px)';
  bctx.drawImage(dilatedMask, 0, 0, cw, ch);
  bctx.restore();

  // 2. Multi-pass inward infill on a compact offscreen buffer (~360px max)
  const infill = document.createElement('canvas');
  infill.width = sw;
  infill.height = sh;
  const ictx = infill.getContext('2d');
  ictx.drawImage(bgOnly, 0, 0, sw, sh);

  const scratch = document.createElement('canvas');
  scratch.width = sw;
  scratch.height = sh;
  const sctx = scratch.getContext('2d');

  [3, 7, 14, 24].forEach((radius) => {
    sctx.clearRect(0, 0, sw, sh);
    sctx.save();
    sctx.filter = `blur(${radius}px)`;
    sctx.drawImage(infill, 0, 0);
    sctx.restore();

    try {
      const sd = sctx.getImageData(0, 0, sw, sh);
      const data = sd.data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 8) {
          data[i + 3] = 255;
        }
      }
      sctx.putImageData(sd, 0, 0);
    } catch {
      // Ignore if tainted
    }

    // Keep previously known pixels crisp on top of newly filled hole
    sctx.drawImage(infill, 0, 0);
    ictx.clearRect(0, 0, sw, sh);
    ictx.drawImage(scratch, 0, 0);
  });

  // 3. Composite untouched sharp background right on top of the infill
  const cleanBg = document.createElement('canvas');
  cleanBg.width = cw;
  cleanBg.height = ch;
  const cctx = cleanBg.getContext('2d');
  cctx.drawImage(sourceCanvas, 0, 0); // safety fallback behind any unfilled deep interior
  cctx.drawImage(infill, 0, 0, cw, ch);
  cctx.drawImage(bgOnly, 0, 0);
  return cleanBg;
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
  const { smooth = 0, whiten = 0, autoBlemish = false } = beauty;
  if (smooth <= 0 && whiten <= 0 && !autoBlemish) return;

  const w = Math.max(1, Math.round(drawRect.w));
  const h = Math.max(1, Math.round(drawRect.h));
  const dx = drawRect.x;
  const dy = drawRect.y;

  const skinMask = buildSkinMaskCanvas(faces, w, h);

  // 1. 磨皮 — Feathered skin-masked bilateral-like soft blur
  if (smooth > 0) {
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

  // 2. 自動去斑 — Conservative localized dark-spot suppression inside skin mask
  if (autoBlemish) {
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
    bctx.filter = `blur(${Math.max(3, Math.round(Math.min(sw, sh) * 0.018))}px)`;
    bctx.drawImage(origSmall, 0, 0);
    bctx.filter = 'none';

    const maskSmall = document.createElement('canvas');
    maskSmall.width = sw;
    maskSmall.height = sh;
    const msctx = maskSmall.getContext('2d');
    msctx.drawImage(skinMask, 0, 0, sw, sh);

    try {
      const origData = octx.getImageData(0, 0, sw, sh);
      const blurData = bctx.getImageData(0, 0, sw, sh);
      const maskData = msctx.getImageData(0, 0, sw, sh);
      const od = origData.data;
      const bd = blurData.data;
      const md = maskData.data;
      const out = new Uint8ClampedArray(od.length);

      for (let i = 0; i < od.length; i += 4) {
        const maskAlpha = md[i + 3] / 255;
        if (maskAlpha < 0.15) continue;

        const lumO = od[i] * 0.299 + od[i + 1] * 0.587 + od[i + 2] * 0.114;
        const lumB = bd[i] * 0.299 + bd[i + 1] * 0.587 + bd[i + 2] * 0.114;
        const diff = lumB - lumO;

        // Only lift localized darker spots within a conservative range so moles/features stay natural
        if (diff > 7 && diff < 56) {
          const strength = Math.min(0.68, ((diff - 7) / 36) * 0.68) * maskAlpha;
          out[i] = bd[i];
          out[i + 1] = bd[i + 1];
          out[i + 2] = bd[i + 2];
          out[i + 3] = Math.round(strength * 255);
        }
      }

      const patchCanvas = document.createElement('canvas');
      patchCanvas.width = sw;
      patchCanvas.height = sh;
      patchCanvas.getContext('2d').putImageData(new ImageData(out, sw, sh), 0, 0);

      ctx.save();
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

  // 4. Targeted localized facial retouching (dark circles, nasolabial, eye brighten, blush, double eyelid)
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
 * - 自然雙眼皮 (doubleEyelid)
 */
export function applyTargetedFaceRetouch(ctx, sourceCanvas, faces, beauty, filterStr, drawRect, existingSkinMask = null) {
  if (!faces || faces.length === 0) return;
  const {
    darkCircles = 0,
    nasolabial = 0,
    eyeBrighten = 0,
    blush = 0,
    doubleEyelid = 0
  } = beauty;
  if (darkCircles <= 0 && nasolabial <= 0 && eyeBrighten <= 0 && blush <= 0 && doubleEyelid <= 0) return;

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

  // 5. 自然雙眼皮 (Soft tapered crease along upper eyelids)
  if (doubleEyelid > 0) {
    const s = doubleEyelid / 100;
    const drawLidCrease = (lm, lidIndices) => {
      const upRawX = (lm[10].x - lm[152].x) * w;
      const upRawY = (lm[10].y - lm[152].y) * h;
      const upLen = Math.hypot(upRawX, upRawY) || 1;
      const upX = upRawX / upLen;
      const upY = upRawY / upLen;

      const outer = lm[lidIndices[0]];
      const inner = lm[lidIndices[lidIndices.length - 1]];
      const eyeW = Math.hypot((inner.x - outer.x) * w, (inner.y - outer.y) * h);
      const maxOffset = Math.max(2, eyeW * 0.145);
      const pts = [];

      for (let i = 0; i < lidIndices.length; i += 1) {
        const pt = lm[lidIndices[i]];
        if (!pt) continue;
        const t = i / (lidIndices.length - 1);
        const arch = Math.sin(t * Math.PI); // 0 at corners, 1 at center
        const offset = maxOffset * (0.25 + 0.75 * arch);
        pts.push({
          x: dx + pt.x * w + upX * offset,
          y: dy + pt.y * h + upY * offset
        });
      }
      if (pts.length < 3) return;

      const strokeCurve = () => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i += 1) {
          const mx = (pts[i].x + pts[i + 1].x) * 0.5;
          const my = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.stroke();
      };

      const lineW = Math.max(1.2, eyeW * 0.032);

      // Soft warm-brown crease shadow
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.strokeStyle = `rgba(92, 54, 42, ${(s * 0.52).toFixed(3)})`;
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.filter = `blur(${Math.max(1, lineW * 0.65).toFixed(1)}px)`;
      strokeCurve();
      ctx.restore();

      // Subtle upper-lid highlight right above crease
      ctx.save();
      ctx.translate(upX * lineW * 1.15, upY * lineW * 1.15);
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = `rgba(255, 238, 224, ${(s * 0.24).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, lineW * 0.75);
      ctx.lineCap = 'round';
      ctx.filter = `blur(${Math.max(1, lineW * 0.7).toFixed(1)}px)`;
      strokeCurve();
      ctx.restore();
    };

    faces.forEach((lm) => {
      drawLidCrease(lm, LEFT_UPPER_LID);
      drawLidCrease(lm, RIGHT_UPPER_LID);
    });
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
  uniform float u_aspect;
  uniform int u_count;
  // xy = center UV, z = radius (normalized height units), w = mode (0 = directional push, 1 = radial enlarge)
  uniform vec4 u_posRadius[${MAX_WARPS}];
  // mode 0: xy = displacement vector in UV space; mode 1: x = strength
  uniform vec2 u_delta[${MAX_WARPS}];

  void main() {
    vec2 uv = v_uv;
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
          uv -= u_delta[i] * k;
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
  const gl = glCanvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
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

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  glResources = {
    canvas: glCanvas,
    gl,
    program,
    texture,
    uTex: gl.getUniformLocation(program, 'u_tex'),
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

  const posRadius = new Float32Array(MAX_WARPS * 4);
  const delta = new Float32Array(MAX_WARPS * 2);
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

  faces.forEach((lm) => {
    const leftCheekEdge = toCanvasUV(lm[234]);
    const rightCheekEdge = toCanvasUV(lm[454]);
    const faceWidth = Math.max(0.02, distAspect(leftCheekEdge, rightCheekEdge, aspect));

    const forehead = toCanvasUV(lm[10]);
    const chin = toCanvasUV(lm[152]);
    const noseTip = toCanvasUV(lm[1]);
    const centerLineX = (noseTip.x + chin.x) * 0.5;

    // Face-aligned up vector for accurate lift even on tilted heads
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

      // Subtle outer-eye / temple lift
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
  });

  if (count === 0) return;

  const useBgProtection = Boolean(protectBg && personMaskCanvas);
  let sourceForGL = canvas;
  let cleanBgCanvas = null;

  if (useBgProtection) {
    cleanBgCanvas = buildCleanBackgroundCanvas(canvas, personMaskCanvas, drawRect);

    const fgCanvas = document.createElement('canvas');
    fgCanvas.width = cw;
    fgCanvas.height = ch;
    const fctx = fgCanvas.getContext('2d');
    fctx.drawImage(canvas, 0, 0);
    fctx.save();
    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(personMaskCanvas, drawRect.x, drawRect.y, drawRect.w, drawRect.h);
    fctx.restore();
    sourceForGL = fgCanvas;
  }

  const { gl, canvas: glCanvas, program, texture } = res;
  if (glCanvas.width !== cw || glCanvas.height !== ch) {
    glCanvas.width = cw;
    glCanvas.height = ch;
    gl.viewport(0, 0, cw, ch);
  }

  gl.useProgram(program);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, useBgProtection);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceForGL);

  gl.uniform1i(res.uTex, 0);
  gl.uniform1f(res.uAspect, aspect);
  gl.uniform1i(res.uCount, count);
  gl.uniform4fv(res.uPosRadius, posRadius);
  gl.uniform2fv(res.uDelta, delta);

  gl.drawArrays(gl.TRIANGLES, 0, 6);

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.clearRect(0, 0, cw, ch);
  if (useBgProtection && cleanBgCanvas) {
    ctx.drawImage(cleanBgCanvas, 0, 0);
  }
  ctx.drawImage(glCanvas, 0, 0);
  ctx.restore();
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
