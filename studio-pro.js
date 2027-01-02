/* ============================================================
   Lumina Studio — Pro Photography & Workflow Engine
   - Pure JS JPEG EXIF Parser (zero dependencies)
   - Leica / Fuji / Polaroid / Cinema-Dark EXIF Frame Renderer
   - Monotone Cubic Spline Tone Curve LUT Generator
   - Portrait Depth Bokeh & One-Click Cutout Compositor
   - Custom Preset Storage (localStorage)
   - Auto-Draft Persistence (IndexedDB)
   ============================================================ */

/* ============================================================
   1. Pure JS JPEG EXIF Parser (APP1 / TIFF IFD0 + ExifIFD)
   ============================================================ */
function readAscii(view, offset, length) {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i += 1) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

function readIfdValue(view, entryOffset, tiffStart, littleEndian) {
  const tag = view.getUint16(entryOffset, littleEndian);
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  const valueOffsetPos = entryOffset + 8;

  const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const size = (typeSizes[type] || 1) * count;
  const dataOffset = size <= 4
    ? valueOffsetPos
    : tiffStart + view.getUint32(valueOffsetPos, littleEndian);

  if (dataOffset < 0 || dataOffset + size > view.byteLength) {
    return { tag, value: null };
  }

  let value = null;
  if (type === 2) {
    value = readAscii(view, dataOffset, count);
  } else if (type === 3) {
    value = count === 1
      ? view.getUint16(dataOffset, littleEndian)
      : Array.from({ length: Math.min(count, 4) }, (_, i) => view.getUint16(dataOffset + i * 2, littleEndian));
  } else if (type === 4) {
    value = count === 1
      ? view.getUint32(dataOffset, littleEndian)
      : view.getUint32(dataOffset, littleEndian);
  } else if (type === 5) {
    const num = view.getUint32(dataOffset, littleEndian);
    const den = view.getUint32(dataOffset + 4, littleEndian);
    value = den !== 0 ? num / den : 0;
  } else if (type === 10) {
    const num = view.getInt32(dataOffset, littleEndian);
    const den = view.getInt32(dataOffset + 4, littleEndian);
    value = den !== 0 ? num / den : 0;
  }
  return { tag, value };
}

function readIfd(view, ifdOffset, tiffStart, littleEndian) {
  const tags = {};
  if (ifdOffset <= 0 || ifdOffset + 2 > view.byteLength) return tags;
  const entryCount = view.getUint16(ifdOffset, littleEndian);
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifdOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const { tag, value } = readIfdValue(view, entryOffset, tiffStart, littleEndian);
    if (value !== null) tags[tag] = value;
  }
  return tags;
}

function formatExposureTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec >= 0.99) {
    return `${sec % 1 === 0 ? sec.toFixed(0) : sec.toFixed(1)}s`;
  }
  const denom = Math.round(1 / sec);
  return denom >= 2 ? `1/${denom}s` : `${sec.toFixed(2)}s`;
}

function formatDateLabel(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : raw.slice(0, 10);
}

/**
 * Parse EXIF metadata from a JPEG ArrayBuffer.
 * Returns null if not a JPEG or if no EXIF block is found.
 */
export function parseExifFromBuffer(arrayBuffer) {
  try {
    if (!arrayBuffer || arrayBuffer.byteLength < 12) return null;
    const view = new DataView(arrayBuffer);
    if (view.getUint16(0, false) !== 0xFFD8) return null;

    let offset = 2;
    const len = view.byteLength;
    while (offset + 4 <= len) {
      const marker = view.getUint16(offset, false);
      if (marker === 0xFFDA || marker === 0xFFD9) break;
      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2 || offset + 2 + segLen > len) break;

      if (marker === 0xFFE1) {
        const header = readAscii(view, offset + 4, 6);
        if (header === 'Exif') {
          const tiffStart = offset + 10;
          if (tiffStart + 8 > len) return null;
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (!littleEndian && byteOrder !== 0x4D4D) return null;
          if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002A) return null;
          const ifd0Offset = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
          const ifd0 = readIfd(view, ifd0Offset, tiffStart, littleEndian);

          const exifPtr = ifd0[0x8769];
          const exifIfd = Number.isFinite(exifPtr)
            ? readIfd(view, tiffStart + exifPtr, tiffStart, littleEndian)
            : {};

          const make = String(ifd0[0x010F] || '').trim();
          const model = String(ifd0[0x0110] || '').trim();
          const lens = String(exifIfd[0xA434] || '').trim();
          const focalNum = exifIfd[0x920A];
          const fNum = exifIfd[0x829D];
          const expNum = exifIfd[0x829A];
          const isoRaw = exifIfd[0x8827];
          const isoVal = Array.isArray(isoRaw) ? isoRaw[0] : isoRaw;
          const date = formatDateLabel(exifIfd[0x9003] || ifd0[0x0132] || '');

          const focal = Number.isFinite(focalNum) && focalNum > 0
            ? `${Math.round(focalNum)}mm`
            : '';
          const aperture = Number.isFinite(fNum) && fNum > 0
            ? `f/${fNum % 1 === 0 ? fNum.toFixed(0) : Number(fNum.toFixed(1))}`
            : '';
          const shutter = formatExposureTime(expNum);
          const iso = Number.isFinite(isoVal) && isoVal > 0 ? `ISO ${isoVal}` : '';

          let cameraLine = '';
          if (make && model) {
            cameraLine = model.toUpperCase().startsWith(make.toUpperCase())
              ? model
              : `${make} ${model}`;
          } else {
            cameraLine = model || make || '';
          }

          const metaParts = [focal, aperture, shutter, iso].filter(Boolean);
          const metaLine = metaParts.join('  ');
          if (!cameraLine && !metaLine && !lens && !date) return null;

          return {
            make,
            model,
            lens,
            focal,
            aperture,
            shutter,
            iso,
            date,
            cameraLine,
            metaLine
          };
        }
      }
      offset += 2 + segLen;
    }
  } catch {
    return null;
  }
  return null;
}

/* ============================================================
   2. EXIF Photography Frame Renderer
   ============================================================ */
export function renderExifFrame(photoCanvas, frameParams = {}, exif = null) {
  const style = frameParams.style || 'none';
  if (!photoCanvas || style === 'none') return photoCanvas;

  const pw = photoCanvas.width;
  const ph = photoCanvas.height;
  const unit = Math.min(pw, ph);
  const cameraText = (frameParams.cameraText || exif?.cameraLine || 'LUMINA STUDIO').trim();
  const metaText = (frameParams.metaText || exif?.metaLine || 'SHOT ON DIGITAL · 35MM').trim();
  const showDot = frameParams.showDot !== false;

  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');

  if (style === 'leica') {
    const pad = Math.round(unit * 0.045);
    const foot = Math.round(unit * 0.145);
    out.width = pw + pad * 2;
    out.height = ph + pad + foot;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(photoCanvas, pad, pad, pw, ph);

    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = Math.max(1, Math.round(unit * 0.002));
    ctx.strokeRect(pad, pad, pw, ph);

    const cy = ph + pad + foot * 0.52;
    const titleSize = Math.max(14, Math.round(unit * 0.036));
    const metaSize = Math.max(11, Math.round(unit * 0.025));

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    let textX = pad + Math.round(unit * 0.005);
    if (showDot) {
      const dotR = Math.max(4, Math.round(titleSize * 0.24));
      ctx.fillStyle = '#C83E37';
      ctx.beginPath();
      ctx.arc(textX + dotR, cy, dotR, 0, Math.PI * 2);
      ctx.fill();
      textX += dotR * 2 + Math.round(titleSize * 0.42);
    }
    ctx.fillStyle = '#1E1A18';
    ctx.font = `700 ${titleSize}px "Instrument Sans", "Noto Sans TC", sans-serif`;
    ctx.fillText(cameraText, textX, cy);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#6E6660';
    ctx.font = `500 ${metaSize}px "Red Hat Mono", "Instrument Sans", monospace`;
    ctx.fillText(metaText, out.width - pad - Math.round(unit * 0.005), cy);
    return out;
  }

  if (style === 'fuji') {
    const pad = Math.round(unit * 0.055);
    const foot = Math.round(unit * 0.16);
    out.width = pw + pad * 2;
    out.height = ph + pad + foot;

    ctx.fillStyle = '#FCF9F4';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(photoCanvas, pad, pad, pw, ph);

    const cx = out.width / 2;
    const lineY = ph + pad + foot * 0.30;
    const titleSize = Math.max(13, Math.round(unit * 0.032));
    const metaSize = Math.max(10, Math.round(unit * 0.023));

    ctx.strokeStyle = 'rgba(62,48,35,0.18)';
    ctx.lineWidth = Math.max(1, Math.round(unit * 0.002));
    ctx.beginPath();
    ctx.moveTo(cx - unit * 0.18, lineY);
    ctx.lineTo(cx + unit * 0.18, lineY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2B241F';
    ctx.font = `600 ${titleSize}px "Alata", "Instrument Sans", "Noto Sans TC", sans-serif`;
    ctx.fillText(cameraText.toUpperCase(), cx, ph + pad + foot * 0.54);

    ctx.fillStyle = '#7A6F66';
    ctx.font = `500 ${metaSize}px "Red Hat Mono", "Instrument Sans", monospace`;
    ctx.fillText(metaText, cx, ph + pad + foot * 0.78);
    return out;
  }

  if (style === 'polaroid') {
    const pad = Math.round(unit * 0.06);
    const foot = Math.round(unit * 0.23);
    out.width = pw + pad * 2;
    out.height = ph + pad + foot;

    ctx.fillStyle = '#FAF7F2';
    ctx.fillRect(0, 0, out.width, out.height);

    ctx.save();
    ctx.shadowColor = 'rgba(30,22,16,0.16)';
    ctx.shadowBlur = Math.round(unit * 0.018);
    ctx.drawImage(photoCanvas, pad, pad, pw, ph);
    ctx.restore();

    ctx.strokeStyle = 'rgba(40,30,20,0.08)';
    ctx.lineWidth = Math.max(1, Math.round(unit * 0.002));
    ctx.strokeRect(pad, pad, pw, ph);

    const cx = out.width / 2;
    const titleSize = Math.max(15, Math.round(unit * 0.038));
    const metaSize = Math.max(11, Math.round(unit * 0.023));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3E3228';
    ctx.font = `600 ${titleSize}px "Noto Sans TC", "Instrument Sans", sans-serif`;
    ctx.fillText(cameraText, cx, ph + pad + foot * 0.44);

    ctx.fillStyle = '#8A7D72';
    ctx.font = `500 ${metaSize}px "Red Hat Mono", monospace`;
    const subLine = exif?.date && !frameParams.metaText ? `${exif.date} · ${metaText}` : metaText;
    ctx.fillText(subLine, cx, ph + pad + foot * 0.68);
    return out;
  }

  // 'cinema-dark'
  const pad = Math.round(unit * 0.065);
  const foot = Math.round(unit * 0.15);
  out.width = pw + pad * 2;
  out.height = ph + pad + foot;

  ctx.fillStyle = '#141210';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(photoCanvas, pad, pad, pw, ph);

  ctx.strokeStyle = 'rgba(227,197,152,0.22)';
  ctx.lineWidth = Math.max(1, Math.round(unit * 0.002));
  ctx.strokeRect(pad, pad, pw, ph);

  const cy = ph + pad + foot * 0.52;
  const titleSize = Math.max(13, Math.round(unit * 0.031));
  const metaSize = Math.max(11, Math.round(unit * 0.023));

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F3ECE2';
  ctx.font = `600 ${titleSize}px "Instrument Sans", "Noto Sans TC", sans-serif`;
  ctx.fillText(cameraText.toUpperCase(), pad, cy);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#E3C598';
  ctx.font = `500 ${metaSize}px "Red Hat Mono", monospace`;
  ctx.fillText(metaText, out.width - pad, cy);
  return out;
}

/* ============================================================
   3. Tone Curve (Fritsch-Carlson Monotone Cubic Hermite Spline)
   ============================================================ */
export const CURVE_PRESETS = {
  linear: {
    name: '線性',
    rgb: [[0, 0], [1, 1]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0], [1, 1]]
  },
  's-curve': {
    name: '經典 S',
    rgb: [[0, 0], [0.25, 0.2], [0.5, 0.5], [0.75, 0.8], [1, 1]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0], [1, 1]]
  },
  fade: {
    name: '底片褪色',
    rgb: [[0, 0.08], [0.22, 0.20], [0.55, 0.56], [0.85, 0.88], [1, 0.96]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0.03], [0.5, 0.50], [1, 0.95]]
  },
  'soft-high': {
    name: '柔亮空氣',
    rgb: [[0, 0.03], [0.3, 0.34], [0.65, 0.72], [1, 1]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0], [1, 1]]
  },
  punch: {
    name: '高反差',
    rgb: [[0, 0], [0.2, 0.12], [0.5, 0.52], [0.8, 0.89], [1, 1]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0], [1, 1]]
  }
};

export function sampleMonotoneCurve(points, samples = 256) {
  const out = new Uint8Array(samples);
  const pts = (Array.isArray(points) && points.length >= 2 ? points : [[0, 0], [1, 1]])
    .map((p) => [Math.max(0, Math.min(1, Number(p[0]) || 0)), Math.max(0, Math.min(1, Number(p[1]) || 0))])
    .sort((a, b) => a[0] - b[0]);

  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);

  if (n === 2) {
    const dx = Math.max(1e-5, xs[1] - xs[0]);
    for (let i = 0; i < samples; i += 1) {
      const x = i / (samples - 1);
      let y;
      if (x <= xs[0]) y = ys[0];
      else if (x >= xs[1]) y = ys[1];
      else y = ys[0] + ((x - xs[0]) / dx) * (ys[1] - ys[0]);
      out[i] = Math.round(Math.max(0, Math.min(1, y)) * 255);
    }
    return out;
  }

  // Fritsch-Carlson tangents
  const dx = new Array(n - 1);
  const m = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = Math.max(1e-5, xs[i + 1] - xs[i]);
    m[i] = (ys[i + 1] - ys[i]) / dx[i];
  }
  const tangents = new Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const sum = a * a + b * b;
      if (sum > 9) {
        const t = 3 / Math.sqrt(sum);
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  let seg = 0;
  for (let i = 0; i < samples; i += 1) {
    const x = i / (samples - 1);
    let y;
    if (x <= xs[0]) {
      y = ys[0];
    } else if (x >= xs[n - 1]) {
      y = ys[n - 1];
    } else {
      while (seg < n - 2 && x > xs[seg + 1]) seg += 1;
      const h = dx[seg];
      const t = (x - xs[seg]) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      y = h00 * ys[seg] + h10 * h * tangents[seg] + h01 * ys[seg + 1] + h11 * h * tangents[seg + 1];
    }
    out[i] = Math.round(Math.max(0, Math.min(1, y)) * 255);
  }
  return out;
}

export function isCurveIdentity(curves) {
  if (!curves) return true;
  const channels = ['rgb', 'r', 'g', 'b'];
  for (const ch of channels) {
    const pts = curves[ch];
    if (!pts || pts.length === 0) continue;
    if (pts.length !== 2) return false;
    if (Math.abs(pts[0][0]) > 0.004 || Math.abs(pts[0][1]) > 0.004) return false;
    if (Math.abs(pts[1][0] - 1) > 0.004 || Math.abs(pts[1][1] - 1) > 0.004) return false;
  }
  return true;
}

/**
 * Pack RGB + Master curves into a 256x1 RGBA Uint8Array (R, G, B, Master).
 */
export function buildCurveLut256(curves) {
  const lutR = sampleMonotoneCurve(curves?.r);
  const lutG = sampleMonotoneCurve(curves?.g);
  const lutB = sampleMonotoneCurve(curves?.b);
  const lutM = sampleMonotoneCurve(curves?.rgb);
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i += 1) {
    const o = i * 4;
    data[o] = lutR[i];
    data[o + 1] = lutG[i];
    data[o + 2] = lutB[i];
    data[o + 3] = lutM[i];
  }
  return data;
}

/* ============================================================
   4. Portrait Background Bokeh & One-Click Cutout Compositor
   ============================================================ */
export function applyPortraitBackgroundEffect(sourceCanvas, maskCanvas, bgParams = {}) {
  if (!sourceCanvas || !maskCanvas) return sourceCanvas;
  const bokeh = Number(bgParams.bokeh) || 0;
  const bgExposure = Number(bgParams.bgExposure) || 0;
  const bgSat = Number(bgParams.bgSat) || 0;
  const cutoutMode = bgParams.cutoutMode || 'original';
  const customColor = bgParams.customColor || '#FFFFFF';

  if (bokeh === 0 && bgExposure === 0 && bgSat === 0 && cutoutMode === 'original') {
    return sourceCanvas;
  }

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');

  // Background layer
  if (cutoutMode === 'white') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  } else if (cutoutMode === 'blue') {
    ctx.fillStyle = '#3B82C4';
    ctx.fillRect(0, 0, w, h);
  } else if (cutoutMode === 'cream') {
    ctx.fillStyle = '#F7EFE6';
    ctx.fillRect(0, 0, w, h);
  } else if (cutoutMode === 'gradient') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.38, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    grad.addColorStop(0, '#FFF5EA');
    grad.addColorStop(0.55, '#E9D6C4');
    grad.addColorStop(1, '#B99880');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (cutoutMode === 'custom') {
    ctx.fillStyle = customColor;
    ctx.fillRect(0, 0, w, h);
  } else if (cutoutMode === 'original') {
    ctx.save();
    const filters = [];
    if (bokeh > 0) {
      const blurPx = (bokeh / 100) * Math.max(4, Math.min(w, h) * 0.028);
      filters.push(`blur(${blurPx.toFixed(1)}px)`);
    }
    if (bgExposure !== 0) {
      filters.push(`brightness(${Math.max(0.25, 1 + bgExposure / 100).toFixed(3)})`);
    }
    if (bgSat !== 0) {
      filters.push(`saturate(${Math.max(0, 1 + bgSat / 100).toFixed(3)})`);
    }
    if (filters.length > 0) ctx.filter = filters.join(' ');
    const bleed = bokeh > 0 ? Math.ceil((bokeh / 100) * Math.min(w, h) * 0.04) : 0;
    ctx.drawImage(sourceCanvas, -bleed, -bleed, w + bleed * 2, h + bleed * 2);
    ctx.restore();
  }
  // cutoutMode === 'transparent' keeps out background clear

  // Foreground cutout with soft feather mask
  const fg = document.createElement('canvas');
  fg.width = w;
  fg.height = h;
  const fctx = fg.getContext('2d');
  fctx.drawImage(sourceCanvas, 0, 0, w, h);
  fctx.globalCompositeOperation = 'destination-in';
  fctx.save();
  fctx.filter = `blur(${Math.max(1, Math.min(w, h) * 0.002).toFixed(1)}px)`;
  fctx.drawImage(maskCanvas, 0, 0, w, h);
  fctx.restore();
  fctx.globalCompositeOperation = 'source-over';

  ctx.drawImage(fg, 0, 0);
  return out;
}

/* ============================================================
   5. Custom Presets Storage (localStorage)
   ============================================================ */
const PRESETS_KEY = 'lumina-custom-presets-v1';

export function loadCustomPresets() {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPreset(name, recipe) {
  const list = loadCustomPresets();
  const preset = {
    id: `preset-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    name: String(name || '我的配方').trim().slice(0, 32),
    createdAt: Date.now(),
    adjust: JSON.parse(JSON.stringify(recipe.adjust || {})),
    filter: JSON.parse(JSON.stringify(recipe.filter || { id: 'none', intensity: 80, lutId: 'none' }))
  };
  list.unshift(preset);
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
  return preset;
}

export function deleteCustomPreset(id) {
  const next = loadCustomPresets().filter((p) => p.id !== id);
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

/* ============================================================
   6. Auto-Draft Persistence (IndexedDB)
   ============================================================ */
const DRAFT_DB_NAME = 'lumina-studio-db';
const DRAFT_STORE = 'drafts';
const DRAFT_KEY = 'latest';

function openDraftDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DRAFT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DRAFT_STORE)) {
          db.createObjectStore(DRAFT_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDraftToDB(draft) {
  const db = await openDraftDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).put(draft, DRAFT_KEY);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); resolve(false); };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadDraftFromDB() {
  const db = await openDraftDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DRAFT_STORE, 'readonly');
      const req = tx.objectStore(DRAFT_STORE).get(DRAFT_KEY);
      req.onsuccess = () => { db.close(); resolve(req.result || null); };
      req.onerror = () => { db.close(); resolve(null); };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearDraftFromDB() {
  const db = await openDraftDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).delete(DRAFT_KEY);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); resolve(false); };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
