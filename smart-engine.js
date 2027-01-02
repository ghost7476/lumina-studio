/* ============================================================
   Lumina Studio — Computational Photography Smart Engine
   - Fast histogram + Gray-World white balance + haze diagnosis
   - One-click conservative Auto Enhance preset generator
   - Frequency-aware seamless texture cloning spot healing
   ============================================================ */

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return [220, 173, 144];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

/**
 * Compute luminance histogram, clipping ratios, Gray-World color cast,
 * dark-channel haze score, and human-friendly Traditional Chinese diagnosis.
 */
export function analyzePhotoStats(canvas) {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
  const maxDim = 320;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  const sw = Math.max(1, Math.round(canvas.width * scale));
  const sh = Math.max(1, Math.round(canvas.height * scale));

  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext('2d');
  sctx.drawImage(canvas, 0, 0, sw, sh);

  let data;
  try {
    data = sctx.getImageData(0, 0, sw, sh).data;
  } catch {
    return null;
  }

  const total = sw * sh;
  const hist = new Uint32Array(256);
  let sumLum = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let wbCount = 0;
  let darkChSum = 0;
  let shadowClip = 0;
  let highClip = 0;

  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const lum = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
    hist[clamp(lum, 0, 255)] += 1;
    sumLum += lum;
    if (lum <= 18) shadowClip += 1;
    if (lum >= 242) highClip += 1;

    // Gray-World color cast on midtone non-clipped pixels only
    if (lum > 35 && lum < 225) {
      sumR += r;
      sumG += g;
      sumB += b;
      wbCount += 1;
    }

    darkChSum += Math.min(r, g, b);
  }

  const percentile = (p) => {
    const target = total * p;
    let acc = 0;
    for (let i = 0; i < 256; i += 1) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };

  const p2 = percentile(0.02);
  const p10 = percentile(0.10);
  const p50 = percentile(0.50);
  const p90 = percentile(0.90);
  const p98 = percentile(0.98);
  const meanLum = sumLum / total;
  const contrastSpread = p98 - p2;
  const shadowClipRatio = shadowClip / total;
  const highlightClipRatio = highClip / total;

  // Color cast (positive castTemp => image is too cool/blue, needs warming)
  let castTemp = 0;
  let castTint = 0;
  if (wbCount > total * 0.15) {
    const avgR = sumR / wbCount;
    const avgG = sumG / wbCount;
    const avgB = sumB / wbCount;
    const avgAll = (avgR + avgG + avgB) / 3 || 1;
    castTemp = clamp(((avgB - avgR) / avgAll) * 65, -24, 24);
    castTint = clamp(((avgG - (avgR + avgB) * 0.5) / avgAll) * 58, -18, 18);
  }

  // Atmospheric haze estimate: elevated dark channel minimum & narrow black floor
  const avgDarkCh = darkChSum / total;
  const hazeScore = clamp((p10 - 20) / 85, 0, 1) * 0.55 + clamp((avgDarkCh - 35) / 90, 0, 1) * 0.45;

  const isUnderexposed = meanLum < 108 || p50 < 100;
  // Only flag overexposure on genuinely blown-out highlights (not bright studio walls/sweaters)
  const isOverexposed = highlightClipRatio > 0.16;
  const isBacklit = shadowClipRatio > 0.12 && p90 > 205;
  // Avoid mistaking clean light-toned studio portraits for atmospheric haze
  const isHazy = hazeScore > 0.36 && p10 > 38 && contrastSpread < 165 && highlightClipRatio < 0.08 && meanLum < 165;
  const hasColorCast = Math.abs(castTemp) > 7 || Math.abs(castTint) > 6;

  const tags = [];
  if (isBacklit) tags.push('逆光高反差');
  else if (isUnderexposed) tags.push('整體偏暗');
  else if (isOverexposed) tags.push('高光偏亮');

  if (isHazy) tags.push('畫面微霧');
  if (hasColorCast) {
    if (castTemp > 7) tags.push('色調偏冷');
    else if (castTemp < -7) tags.push('色調偏暖');
    else if (castTint > 6) tags.push('略帶偏綠');
  }
  if (contrastSpread < 150 && !isHazy) tags.push('層次偏平');

  const summary = tags.length > 0 ? tags.slice(0, 2).join(' · ') : '光影均衡';
  const suggestionLabel = tags.length > 0
    ? `偵測到${summary} · 一鍵智慧調色`
    : '光影不錯 · 一鍵智慧調色更通透';

  return {
    hist,
    p2,
    p10,
    p50,
    p90,
    p98,
    meanLum,
    contrastSpread,
    shadowClipRatio,
    highlightClipRatio,
    castTemp,
    castTint,
    hazeScore,
    diagnosis: {
      summary,
      suggestionLabel,
      isBacklit,
      isUnderexposed,
      isOverexposed,
      isHazy,
      hasColorCast,
      needsEnhance: tags.length > 0
    }
  };
}

/**
 * Generate a bright, clean, non-darkening Auto Enhance patch from photo statistics.
 * Accepts either boolean `hasFaces` or `{ hasFaces, faceLum }`.
 */
export function computeAutoEnhance(stats, options = {}) {
  const hasFaces = typeof options === 'boolean' ? options : Boolean(options?.hasFaces);
  const faceLum = (typeof options === 'object' && options !== null && typeof options.faceLum === 'number')
    ? options.faceLum
    : null;

  if (!stats) {
    return {
      adjustPatch: { exposure: 4, shadows: 12, highlights: 0, contrast: 6, dehaze: 0, clarity: 6, vibrance: 10 },
      reasons: ['通透提亮', '細節微調']
    };
  }

  const d = stats.diagnosis || {};
  const reasons = [];
  const patch = {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    dehaze: 0,
    clarity: 0,
    vibrance: 0,
    warmth: 0,
    tint: 0
  };

  // Exposure: prioritize face luminance for portraits; never darken light studio scenes unnecessarily
  if (hasFaces && faceLum !== null) {
    if (faceLum < 146) {
      patch.exposure = Math.round(clamp((152 - faceLum) * 0.28, 3, 22));
      reasons.push('人臉補光');
    } else if (stats.highlightClipRatio > 0.16 && faceLum > 195) {
      patch.exposure = -Math.round(clamp((faceLum - 190) * 0.18, 2, 6));
      reasons.push('過曝收斂');
    }
  } else {
    if (stats.meanLum < 126) {
      patch.exposure = Math.round(clamp((128 - stats.meanLum) * 0.25, 3, 22));
      reasons.push('曝光提亮');
    } else if (stats.highlightClipRatio > 0.18) {
      patch.exposure = -Math.round(clamp((stats.highlightClipRatio - 0.15) * 40, 2, 8));
      reasons.push('過曝收斂');
    }
  }

  // Shadow recovery: gently lift dark areas for a clean, airy feel
  if (stats.p10 < 62 || stats.shadowClipRatio > 0.06 || d.isBacklit || (faceLum !== null && faceLum < 140)) {
    const faceBoost = (faceLum !== null && faceLum < 140) ? 10 : 0;
    patch.shadows = Math.round(clamp((68 - stats.p10) * 0.48 + (d.isBacklit ? 14 : 0) + faceBoost, 10, 32));
    reasons.push('暗部提亮');
  }

  // Highlight recovery: only pull back genuinely bright peaks (> 224)
  if (stats.p90 > 224 || stats.highlightClipRatio > 0.08) {
    patch.highlights = Math.round(clamp(-((Math.max(0, stats.p90 - 216)) * 0.65 + stats.highlightClipRatio * 65), -28, -5));
    reasons.push('高光救回');
  }

  // Dehaze: only apply when image is genuinely hazy so light backgrounds never get darkened
  if (d.isHazy) {
    patch.dehaze = Math.round(clamp((stats.hazeScore - 0.28) * (hasFaces ? 32 : 52), 6, hasFaces ? 14 : 24));
    reasons.push('通透去霧');
  }

  // Gentle crispness without muddying shadows
  if (stats.contrastSpread < 180) {
    patch.contrast = Math.round(clamp((185 - stats.contrastSpread) * 0.12, 4, 10));
    patch.clarity = Math.round(clamp((180 - stats.contrastSpread) * (hasFaces ? 0.08 : 0.14), 4, hasFaces ? 8 : 14));
    if (!reasons.includes('通透去霧')) reasons.push('層次強化');
  } else {
    patch.clarity = hasFaces ? 4 : 6;
  }

  // Conservative Gray-World white balance (keeps natural studio warmth intact)
  if (Math.abs(stats.castTemp) > 6.5) {
    patch.warmth = Math.round(clamp(stats.castTemp * 0.35, -10, 10));
    reasons.push('自動白平衡');
  }
  if (Math.abs(stats.castTint) > 6.5) {
    patch.tint = Math.round(clamp(stats.castTint * 0.32, -8, 8));
    if (!reasons.includes('自動白平衡')) reasons.push('自動白平衡');
  }

  // Skin-safe vibrance boost
  patch.vibrance = hasFaces ? 10 : 15;

  // Already well-balanced photos still get a fresh, subtly brighter micro-polish
  if (patch.exposure === 0 && patch.shadows === 0 && patch.dehaze === 0) {
    patch.exposure = 4;
    patch.shadows = 10;
    patch.clarity = Math.max(patch.clarity, 6);
    if (reasons.length === 0) {
      reasons.push('通透提亮', '細節微調');
    } else if (!reasons.includes('通透提亮')) {
      reasons.unshift('通透提亮');
    }
  }

  return {
    adjustPatch: patch,
    reasons: reasons.length > 0 ? reasons.slice(0, 4) : ['通透提亮', '細節微調']
  };
}

/**
 * Draw a clean live luminance histogram inside the 調色 inspector.
 */
export function drawHistogramCanvas(canvas, sourceCanvas) {
  if (!canvas || !sourceCanvas) return;
  const stats = analyzePhotoStats(sourceCanvas);
  if (!stats) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  let maxVal = 1;
  // Ignore extreme 0/255 spike clipping when scaling visual height
  for (let i = 4; i < 252; i += 1) {
    if (stats.hist[i] > maxVal) maxVal = stats.hist[i];
  }

  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue('--primary').trim() || '#8C4E3F';
  const muted = cs.getPropertyValue('--outline-variant').trim() || '#C4AE9D';

  ctx.fillStyle = muted;
  ctx.globalAlpha = 0.28;
  ctx.fillRect(w * 0.25, 0, 1, h);
  ctx.fillRect(w * 0.5, 0, 1, h);
  ctx.fillRect(w * 0.75, 0, 1, h);

  ctx.globalAlpha = 0.78;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i < 256; i += 1) {
    const x = (i / 255) * w;
    const norm = Math.min(1, stats.hist[i] / maxVal);
    const y = h - norm * (h - 6);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * Frequency-aware seamless texture cloning spot healing.
 * - 'auto': picks the cleanest of 8 nearby donor patches, matches ring illumination
 *           (Poisson-inspired DC offset), and blends donor micro-texture with a smooth
 *           cosine radial feather so pores & grain stay 100% authentic.
 * - 'color': blends the selected concealer tone while keeping original high-frequency skin grain.
 */
export function applySeamlessSpotHealing(ctx, spot, outW, outH) {
  const px = Math.max(0, Math.min(outW - 1, Math.round(spot.x * outW)));
  const py = Math.max(0, Math.min(outH - 1, Math.round(spot.y * outH)));
  const rNorm = spot.rNorm || spot.r || 0.018;
  const radius = Math.max(6, Math.round(rNorm * Math.min(outW, outH)));
  const str = (spot.strength != null ? spot.strength : 78) / 100;

  const size = radius * 2 + 1;
  const tx0 = Math.max(0, px - radius);
  const ty0 = Math.max(0, py - radius);
  const tw = Math.min(outW, px + radius + 1) - tx0;
  const th = Math.min(outH, py + radius + 1) - ty0;
  if (tw < 4 || th < 4) return;

  let targetImg;
  try {
    targetImg = ctx.getImageData(tx0, ty0, tw, th);
  } catch {
    return;
  }
  const td = targetImg.data;

  // Compute target boundary ring mean RGB (pixels between 0.72r and 1.0r)
  let trSum = 0; let tgSum = 0; let tbSum = 0; let tCount = 0;
  for (let y = 0; y < th; y += 1) {
    for (let x = 0; x < tw; x += 1) {
      const dx = (tx0 + x) - px;
      const dy = (ty0 + y) - py;
      const d = Math.hypot(dx, dy) / radius;
      if (d >= 0.70 && d <= 1.02) {
        const i = (y * tw + x) * 4;
        trSum += td[i];
        tgSum += td[i + 1];
        tbSum += td[i + 2];
        tCount += 1;
      }
    }
  }
  if (tCount === 0) return;
  const tMeanR = trSum / tCount;
  const tMeanG = tgSum / tCount;
  const tMeanB = tbSum / tCount;
  const tMeanLum = tMeanR * 0.299 + tMeanG * 0.587 + tMeanB * 0.114;

  if (spot.mode === 'color' && spot.color) {
    const [cr, cg, cb] = hexToRgb(spot.color);
    const out = new Uint8ClampedArray(td);
    for (let y = 0; y < th; y += 1) {
      for (let x = 0; x < tw; x += 1) {
        const dx = (tx0 + x) - px;
        const dy = (ty0 + y) - py;
        const dNorm = Math.hypot(dx, dy) / radius;
        if (dNorm >= 1) continue;
        const feather = dNorm <= 0.25 ? 1 : (0.5 + 0.5 * Math.cos(((dNorm - 0.25) / 0.75) * Math.PI));
        const alpha = feather * str * 0.72;
        const i = (y * tw + x) * 4;
        // Preserve subtle original micro-texture using neighbor deviation
        const nx = Math.min(tw - 1, Math.max(0, x + (x > 0 ? -1 : 1)));
        const ni = (y * tw + nx) * 4;
        const grain = ((td[i] - td[ni]) * 0.25);
        out[i] = clamp(Math.round(td[i] * (1 - alpha) + (cr + grain) * alpha), 0, 255);
        out[i + 1] = clamp(Math.round(td[i + 1] * (1 - alpha) + (cg + grain) * alpha), 0, 255);
        out[i + 2] = clamp(Math.round(td[i + 2] * (1 - alpha) + (cb + grain) * alpha), 0, 255);
      }
    }
    ctx.putImageData(new ImageData(out, tw, th), tx0, ty0);
    return;
  }

  // Evaluate 8 donor patch candidates around the spot and pick the cleanest matching texture
  const distOffset = Math.max(radius * 2.15, 14);
  let bestData = null;
  let bestScore = Infinity;
  let bestOffset = [0, 0, 0];

  for (let k = 0; k < 8; k += 1) {
    const ang = (k / 8) * Math.PI * 2;
    const cx = Math.round(px + Math.cos(ang) * distOffset);
    const cy = Math.round(py + Math.sin(ang) * distOffset);
    const sx0 = cx - Math.floor(tw / 2);
    const sy0 = cy - Math.floor(th / 2);
    if (sx0 < 0 || sy0 < 0 || sx0 + tw > outW || sy0 + th > outH) continue;

    let dImg;
    try {
      dImg = ctx.getImageData(sx0, sy0, tw, th);
    } catch {
      continue;
    }
    const dd = dImg.data;
    let sumLum = 0;
    let sumLum2 = 0;
    let cnt = 0;
    let drSum = 0; let dgSum = 0; let dbSum = 0; let rCnt = 0;

    for (let y = 0; y < th; y += 2) {
      for (let x = 0; x < tw; x += 2) {
        const i = (y * tw + x) * 4;
        const lum = dd[i] * 0.299 + dd[i + 1] * 0.587 + dd[i + 2] * 0.114;
        sumLum += lum;
        sumLum2 += lum * lum;
        cnt += 1;

        const d = Math.hypot(x - tw / 2, y - th / 2) / radius;
        if (d >= 0.65 && d <= 1.05) {
          drSum += dd[i];
          dgSum += dd[i + 1];
          dbSum += dd[i + 2];
          rCnt += 1;
        }
      }
    }
    if (cnt === 0 || rCnt === 0) continue;
    const mean = sumLum / cnt;
    const variance = Math.max(0, sumLum2 / cnt - mean * mean);
    const std = Math.sqrt(variance);
    const lumDiff = Math.abs(mean - tMeanLum);
    // Prefer low-variance (blemish-free) patches close in tone to the target boundary
    const score = std * 1.65 + lumDiff * 1.15;

    if (score < bestScore) {
      bestScore = score;
      bestData = dd;
      bestOffset = [
        tMeanR - drSum / rCnt,
        tMeanG - dgSum / rCnt,
        tMeanB - dbSum / rCnt
      ];
    }
  }

  if (!bestData) return;

  // Seamless Poisson-inspired offset clone with cosine radial feather
  const out = new Uint8ClampedArray(td);
  const [offR, offG, offB] = bestOffset;
  const maxShift = 42;
  const sOffR = clamp(offR, -maxShift, maxShift);
  const sOffG = clamp(offG, -maxShift, maxShift);
  const sOffB = clamp(offB, -maxShift, maxShift);

  for (let y = 0; y < th; y += 1) {
    for (let x = 0; x < tw; x += 1) {
      const dx = (tx0 + x) - px;
      const dy = (ty0 + y) - py;
      const dNorm = Math.hypot(dx, dy) / radius;
      if (dNorm >= 1) continue;

      const feather = dNorm <= 0.30 ? 1 : (0.5 + 0.5 * Math.cos(((dNorm - 0.30) / 0.70) * Math.PI));
      const alpha = feather * str;
      const i = (y * tw + x) * 4;

      const nr = clamp(bestData[i] + sOffR, 0, 255);
      const ng = clamp(bestData[i + 1] + sOffG, 0, 255);
      const nb = clamp(bestData[i + 2] + sOffB, 0, 255);

      out[i] = Math.round(td[i] * (1 - alpha) + nr * alpha);
      out[i + 1] = Math.round(td[i + 1] * (1 - alpha) + ng * alpha);
      out[i + 2] = Math.round(td[i + 2] * (1 - alpha) + nb * alpha);
    }
  }

  ctx.putImageData(new ImageData(out, tw, th), tx0, ty0);
}
