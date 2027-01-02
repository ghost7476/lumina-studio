/* ============================================================
   Lumina Studio — WebGL Computational Color & Skin Engine
   - Unified tonal pipeline (WB Temp/Tint, Exposure, Highlights,
     Shadows, Brightness, Contrast, Dehaze, Clarity, Vibrance,
     Saturation, 8-channel HSL, 3D LUT trilinear, Vignette)
   - Standard .cube 3D LUT parser + built-in studio LUTs
   - Edge-preserving Bilateral Filter + Frequency Separation skin
   ============================================================ */

/* ============================================================
   3D LUT Parsing & Built-In Procedural Studio LUTs
   ============================================================ */
function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

/**
 * Parse a standard Adobe / DaVinci Resolve .cube 3D LUT text file.
 * Packs the 3D cube into a 2D tiled RGBA atlas of width=(size*size), height=size
 * for universal WebGL 1.0 compatibility.
 *
 * Returns { title, size, data: Uint8Array } or throws an Error if invalid.
 */
export function parseCubeLut(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('LUT 檔案內容為空');
  }
  const lines = text.split(/\r?\n/);
  let title = '自訂 3D LUT';
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const entries = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;

    if (raw.startsWith('TITLE')) {
      const m = raw.match(/^TITLE\s+"?(.*?)"?$/);
      if (m && m[1]) title = m[1].trim();
      continue;
    }
    if (raw.startsWith('LUT_3D_SIZE')) {
      const parts = raw.split(/\s+/);
      size = parseInt(parts[1], 10) || 0;
      continue;
    }
    if (raw.startsWith('LUT_1D_SIZE')) {
      throw new Error('目前僅支援 3D LUT (.cube) 格式');
    }
    if (raw.startsWith('DOMAIN_MIN')) {
      const p = raw.split(/\s+/).slice(1).map(Number);
      if (p.length === 3 && p.every(Number.isFinite)) domainMin = p;
      continue;
    }
    if (raw.startsWith('DOMAIN_MAX')) {
      const p = raw.split(/\s+/).slice(1).map(Number);
      if (p.length === 3 && p.every(Number.isFinite)) domainMax = p;
      continue;
    }

    const nums = raw.split(/\s+/);
    if (nums.length >= 3) {
      const r = Number(nums[0]);
      const g = Number(nums[1]);
      const b = Number(nums[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        entries.push(r, g, b);
      }
    }
  }

  if (size < 2 || size > 65) {
    throw new Error('無效的 LUT_3D_SIZE（支援範圍 2–65）');
  }
  const expected = size * size * size;
  if (entries.length < expected * 3) {
    throw new Error(`LUT 資料不足：預期 ${expected} 筆 RGB，實際 ${Math.floor(entries.length / 3)} 筆`);
  }

  // .cube ordering: r varies fastest, then g, then b
  // Atlas layout: x = b * size + r, y = g (height = size, width = size * size)
  const atlasW = size * size;
  const atlasH = size;
  const data = new Uint8Array(atlasW * atlasH * 4);
  const spanR = (domainMax[0] - domainMin[0]) || 1;
  const spanG = (domainMax[1] - domainMin[1]) || 1;
  const spanB = (domainMax[2] - domainMin[2]) || 1;

  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        const srcIdx = (b * size * size + g * size + r) * 3;
        const rr = clamp01((entries[srcIdx] - domainMin[0]) / spanR);
        const gg = clamp01((entries[srcIdx + 1] - domainMin[1]) / spanG);
        const bb = clamp01((entries[srcIdx + 2] - domainMin[2]) / spanB);
        const ax = b * size + r;
        const ay = g;
        const dstIdx = (ay * atlasW + ax) * 4;
        data[dstIdx] = Math.round(rr * 255);
        data[dstIdx + 1] = Math.round(gg * 255);
        data[dstIdx + 2] = Math.round(bb * 255);
        data[dstIdx + 3] = 255;
      }
    }
  }

  return { title, size, data };
}

function sCurve(v, strength) {
  // Smooth S-curve around 0.5 preserving [0, 1]
  const c = v - 0.5;
  const curved = v + c * (1 - 4 * c * c) * strength;
  return clamp01(curved);
}

/**
 * Generate built-in 17^3 studio 3D LUTs packed into the same 2D atlas format.
 */
export function createProceduralLut3D(presetId) {
  const size = 17;
  const atlasW = size * size;
  const atlasH = size;
  const data = new Uint8Array(atlasW * atlasH * 4);
  let title = 'Kodak 2383 電影';

  for (let bi = 0; bi < size; bi += 1) {
    for (let gi = 0; gi < size; gi += 1) {
      for (let ri = 0; ri < size; ri += 1) {
        let r = ri / (size - 1);
        let g = gi / (size - 1);
        let b = bi / (size - 1);
        const lum = r * 0.299 + g * 0.587 + b * 0.114;

        if (presetId === 'lut-kodak-2383') {
          title = '電影柯達 2383';
          // Classic film print emulation: deep teal shadows, creamy warm highlights, rich S-curve
          r = sCurve(r, 0.42);
          g = sCurve(g, 0.34);
          b = sCurve(b, 0.30);
          const shadowW = clamp01(1 - lum * 1.9);
          const highW = clamp01((lum - 0.42) * 1.7);
          r += highW * 0.055 - shadowW * 0.032;
          g += highW * 0.020 + shadowW * 0.012;
          b -= highW * 0.052 - shadowW * 0.040;
          // Gentle saturation & subtle print toe lift
          const nl = r * 0.299 + g * 0.587 + b * 0.114;
          r = nl + (r - nl) * 1.12;
          g = nl + (g - nl) * 1.06;
          b = nl + (b - nl) * 1.08;
          r = r * 0.96 + 0.018;
          g = g * 0.96 + 0.020;
          b = b * 0.95 + 0.024;
        } else if (presetId === 'lut-fuji-eterna') {
          title = '富士 Eterna 底片';
          // Muted cinema film: lifted shadows, emerald-cyan foliage, soft highlight roll-off
          r = r * 0.92 + 0.04;
          g = g * 0.93 + 0.042;
          b = b * 0.92 + 0.045;
          r = sCurve(r, -0.14);
          g = sCurve(g, -0.10);
          b = sCurve(b, -0.12);
          const shadowW = clamp01(1 - lum * 1.8);
          const midGreen = Math.max(0, g - Math.max(r, b));
          // Shift greens gently toward serene Fuji blue-green
          r -= midGreen * 0.12 + shadowW * 0.016;
          g += midGreen * 0.03 + shadowW * 0.014;
          b += midGreen * 0.14 + shadowW * 0.022;
          const nl = r * 0.299 + g * 0.587 + b * 0.114;
          r = nl + (r - nl) * 0.86;
          g = nl + (g - nl) * 0.88;
          b = nl + (b - nl) * 0.90;
          // Soft warm roll-off in highlights
          const hi = clamp01((lum - 0.6) * 2.5);
          r += hi * 0.025;
          b -= hi * 0.028;
        }

        const ax = bi * size + ri;
        const ay = gi;
        const dstIdx = (ay * atlasW + ax) * 4;
        data[dstIdx] = Math.round(clamp01(r) * 255);
        data[dstIdx + 1] = Math.round(clamp01(g) * 255);
        data[dstIdx + 2] = Math.round(clamp01(b) * 255);
        data[dstIdx + 3] = 255;
      }
    }
  }

  return { title, size, data };
}

/* ============================================================
   Shared WebGL Helpers
   ============================================================ */
const QUAD_VS = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
    v_uv = vec2(a_pos.x * 0.5 + 0.5, 1.0 - (a_pos.y * 0.5 + 0.5));
  }
`;

const BLUR_FS = `
  precision mediump float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;
  uniform vec2 u_dir;
  void main() {
    vec3 sum = texture2D(u_tex, v_uv).rgb * 0.227027;
    sum += texture2D(u_tex, clamp(v_uv + u_dir * 1.384615, 0.0, 1.0)).rgb * 0.316216;
    sum += texture2D(u_tex, clamp(v_uv - u_dir * 1.384615, 0.0, 1.0)).rgb * 0.316216;
    sum += texture2D(u_tex, clamp(v_uv + u_dir * 3.230769, 0.0, 1.0)).rgb * 0.070270;
    sum += texture2D(u_tex, clamp(v_uv - u_dir * 3.230769, 0.0, 1.0)).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const COLOR_PIPELINE_FS = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;
  uniform sampler2D u_blurTex;
  uniform sampler2D u_lutTex;

  uniform float u_aspect;
  uniform float u_exposure;
  uniform float u_brightness;
  uniform float u_contrast;
  uniform float u_highlights;
  uniform float u_shadows;
  uniform float u_dehaze;
  uniform float u_clarity;
  uniform float u_vibrance;
  uniform float u_saturation;
  uniform float u_temp;
  uniform float u_tint;
  uniform float u_vignette;
  uniform vec3 u_hsl[8];
  uniform float u_hasHsl;
  uniform float u_lutSize;
  uniform float u_lutStrength;
  uniform sampler2D u_curveTex;
  uniform float u_hasCurve;
  uniform vec3 u_gradeShadow;
  uniform vec3 u_gradeMid;
  uniform vec3 u_gradeHigh;
  uniform float u_hasGrade;
  uniform float u_bloom;
  uniform float u_halation;
  uniform float u_grain;
  uniform vec2 u_res;

  float getLum(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  vec3 rgb2hsl(vec3 c) {
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float l = (maxC + minC) * 0.5;
    float h = 0.0;
    float s = 0.0;
    float d = maxC - minC;
    if (d > 1e-5) {
      s = l > 0.5 ? d / max(1e-5, 2.0 - maxC - minC) : d / max(1e-5, maxC + minC);
      if (maxC == c.r) {
        h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
      } else if (maxC == c.g) {
        h = (c.b - c.r) / d + 2.0;
      } else {
        h = (c.r - c.g) / d + 4.0;
      }
      h /= 6.0;
    }
    return vec3(h, s, l);
  }

  float hue2rgb(float p, float q, float t) {
    if (t < 0.0) t += 1.0;
    if (t > 1.0) t -= 1.0;
    if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
    if (t < 0.5) return q;
    if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    return p;
  }

  vec3 hsl2rgb(vec3 hsl) {
    float h = hsl.x;
    float s = hsl.y;
    float l = hsl.z;
    if (s <= 1e-5) return vec3(l);
    float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
    float p = 2.0 * l - q;
    return vec3(
      hue2rgb(p, q, h + 1.0 / 3.0),
      hue2rgb(p, q, h),
      hue2rgb(p, q, h - 1.0 / 3.0)
    );
  }

  float hueDistDeg(float a, float b) {
    float d = abs(a - b);
    return min(d, 360.0 - d);
  }

  vec3 sampleLut3D(vec3 color, float size) {
    vec3 c = clamp(color, 0.0, 1.0);
    float maxIdx = size - 1.0;
    float bScaled = c.b * maxIdx;
    float slice0 = floor(bScaled);
    float slice1 = min(maxIdx, slice0 + 1.0);
    float fracB = bScaled - slice0;

    float atlasW = size * size;
    float u0 = (slice0 * size + c.r * maxIdx + 0.5) / atlasW;
    float u1 = (slice1 * size + c.r * maxIdx + 0.5) / atlasW;
    float v = (c.g * maxIdx + 0.5) / size;

    vec3 col0 = texture2D(u_lutTex, vec2(u0, v)).rgb;
    vec3 col1 = texture2D(u_lutTex, vec2(u1, v)).rgb;
    return mix(col0, col1, fracB);
  }

  void main() {
    vec4 baseSample = texture2D(u_tex, v_uv);
    vec3 c = baseSample.rgb;
    vec3 localBlur = texture2D(u_blurTex, v_uv).rgb;

    // 1. White balance (Temperature & Tint)
    if (abs(u_temp) > 0.001 || abs(u_tint) > 0.001) {
      float t = u_temp * 0.0042;
      float tn = u_tint * 0.0038;
      c.r *= (1.0 + t);
      c.b *= (1.0 - t);
      c.g *= (1.0 - tn);
      c.r *= (1.0 + tn * 0.35);
      c.b *= (1.0 + tn * 0.35);
    }

    // 2. Photographic Exposure (EV)
    if (abs(u_exposure) > 0.001) {
      c *= pow(2.0, u_exposure * 0.025);
    }

    // 3. Shadows & Highlights recovery
    float lum = getLum(clamp(c, 0.0, 1.0));
    if (abs(u_shadows) > 0.001) {
      float shMask = 1.0 - smoothstep(0.05, 0.58, lum);
      float shAmt = u_shadows * 0.011;
      c += c * (shAmt * shMask) + vec3(shAmt * 0.18 * shMask);
    }
    if (abs(u_highlights) > 0.001) {
      float hiMask = smoothstep(0.45, 0.96, lum);
      float hiAmt = u_highlights * 0.011;
      c += (vec3(1.0) - c) * (hiAmt * hiMask) * 0.35 + vec3(hiAmt * 0.32 * hiMask);
    }

    // 4. Brightness & smooth S-curve Contrast
    if (abs(u_brightness) > 0.001) {
      c += u_brightness * 0.0065;
    }
    c = clamp(c, 0.0, 1.0);
    if (abs(u_contrast) > 0.001) {
      float k = u_contrast * 0.014;
      vec3 d = c - 0.5;
      c = clamp(c + d * (1.0 - 4.0 * d * d) * k + d * (k * 0.35), 0.0, 1.0);
    }

    // 4.5. Tone Curve (Master .a + R/G/B .rgb LUT)
    if (u_hasCurve > 0.5) {
      float mR = texture2D(u_curveTex, vec2(clamp(c.r, 0.0, 1.0), 0.5)).a;
      float mG = texture2D(u_curveTex, vec2(clamp(c.g, 0.0, 1.0), 0.5)).a;
      float mB = texture2D(u_curveTex, vec2(clamp(c.b, 0.0, 1.0), 0.5)).a;
      c.r = texture2D(u_curveTex, vec2(clamp(mR, 0.0, 1.0), 0.5)).r;
      c.g = texture2D(u_curveTex, vec2(clamp(mG, 0.0, 1.0), 0.5)).g;
      c.b = texture2D(u_curveTex, vec2(clamp(mB, 0.0, 1.0), 0.5)).b;
    }

    // 5. Dehaze (atmospheric veil subtraction + gentle brightness compensation so image stays airy)
    if (abs(u_dehaze) > 0.001) {
      float dh = u_dehaze / 100.0;
      float localMin = min(localBlur.r, min(localBlur.g, localBlur.b));
      float veil = smoothstep(0.08, 0.85, localMin) * 0.30 * dh;
      c = clamp((c - veil) / max(0.28, 1.0 - veil), 0.0, 1.0);
      if (dh > 0.0) {
        c = clamp(c * (1.0 + dh * 0.10), 0.0, 1.0);
      }
      float dl = getLum(c);
      c = clamp(mix(vec3(dl), c, 1.0 + dh * 0.22), 0.0, 1.0);
    }

    // 6. Clarity (midtone-weighted local micro-contrast)
    if (abs(u_clarity) > 0.001) {
      float cl = u_clarity / 100.0;
      float clMask = 1.0 - abs(getLum(c) * 2.0 - 1.0);
      vec3 detail = c - localBlur;
      c = clamp(c + detail * (cl * 0.95 * (0.35 + 0.65 * clMask)), 0.0, 1.0);
    }

    // 7. Vibrance (skin-tone aware) & Saturation
    if (abs(u_vibrance) > 0.001) {
      float maxC = max(c.r, max(c.g, c.b));
      float minC = min(c.r, min(c.g, c.b));
      float curSat = maxC - minC;
      vec3 hslV = rgb2hsl(c);
      float skinProtect = 1.0 - 0.55 * (1.0 - smoothstep(8.0, 42.0, hueDistDeg(hslV.x * 360.0, 28.0)));
      float vibAmt = (u_vibrance / 100.0) * (1.0 - curSat) * (u_vibrance > 0.0 ? skinProtect : 1.0);
      float vl = getLum(c);
      c = clamp(mix(vec3(vl), c, 1.0 + vibAmt * 0.95), 0.0, 1.0);
    }
    if (abs(u_saturation) > 0.001) {
      float sl = getLum(c);
      c = clamp(mix(vec3(sl), c, 1.0 + u_saturation * 0.015), 0.0, 1.0);
    }

    // 8. 8-channel HSL Selective Color Grading
    if (u_hasHsl > 0.5) {
      vec3 hsl = rgb2hsl(c);
      float deg = hsl.x * 360.0;
      float centers[8];
      centers[0] = 0.0;   // Red
      centers[1] = 30.0;  // Orange (skin tone!)
      centers[2] = 60.0;  // Yellow
      centers[3] = 120.0; // Green
      centers[4] = 180.0; // Aqua / Cyan
      centers[5] = 220.0; // Blue
      centers[6] = 275.0; // Purple
      centers[7] = 325.0; // Magenta

      float dh = 0.0;
      float ds = 0.0;
      float dl = 0.0;
      float satGate = smoothstep(0.03, 0.22, hsl.y);

      for (int i = 0; i < 8; i++) {
        float dist = hueDistDeg(deg, centers[i]);
        float w = max(0.0, 1.0 - dist / 40.0);
        w = w * w * (3.0 - 2.0 * w);
        if (w > 0.001) {
          dh += u_hsl[i].x * w;
          ds += u_hsl[i].y * w;
          dl += u_hsl[i].z * w;
        }
      }

      hsl.x = fract(hsl.x + (dh / 360.0) * satGate);
      if (ds >= 0.0) {
        hsl.y = clamp(hsl.y + (ds / 100.0) * (1.0 - hsl.y) * 0.9 * satGate, 0.0, 1.0);
      } else {
        hsl.y = clamp(hsl.y * (1.0 + (ds / 100.0)), 0.0, 1.0);
      }
      hsl.z = clamp(hsl.z + (dl / 100.0) * 0.34 * satGate * (0.25 + 0.75 * sin(hsl.z * 3.14159)), 0.0, 1.0);
      c = hsl2rgb(hsl);
    }

    // 8.5. 3-Way Color Grading (Shadows / Midtones / Highlights)
    if (u_hasGrade > 0.5) {
      float gLum = getLum(c);
      float wSh = 1.0 - smoothstep(0.08, 0.55, gLum);
      float wHi = smoothstep(0.45, 0.92, gLum);
      float wMid = max(0.0, 1.0 - abs(gLum - 0.5) * 2.0);
      c = clamp(c + u_gradeShadow * wSh + u_gradeMid * wMid + u_gradeHigh * wHi, 0.0, 1.0);
    }

    // 9. 3D LUT trilinear grading
    if (u_lutSize > 1.5 && u_lutStrength > 0.001) {
      vec3 lutColor = sampleLut3D(c, u_lutSize);
      c = mix(c, lutColor, clamp(u_lutStrength, 0.0, 1.0));
    }

    // 9.5. Pro-Mist Bloom & Film Halation
    if (u_bloom > 0.001 || u_halation > 0.001) {
      float bLum = getLum(localBlur);
      float glowMask = smoothstep(0.56, 0.98, bLum);
      if (u_bloom > 0.001) {
        c = 1.0 - (1.0 - c) * (1.0 - clamp(localBlur * glowMask * u_bloom * 0.65, 0.0, 0.85));
      }
      if (u_halation > 0.001) {
        float haloMask = smoothstep(0.64, 0.99, bLum);
        c = clamp(c + vec3(1.0, 0.36, 0.14) * haloMask * u_halation * 0.42, 0.0, 1.0);
      }
    }

    // 9.8. 35mm Organic Film Grain (midtone-weighted)
    if (u_grain > 0.001) {
      vec2 gCoord = floor(v_uv * u_res * 0.72);
      float n1 = fract(sin(dot(gCoord, vec2(12.9898, 78.233))) * 43758.5453);
      float n2 = fract(sin(dot(gCoord + 17.3, vec2(39.3468, 11.135))) * 24634.6345);
      float grainVal = (n1 + n2 - 1.0);
      float grLum = getLum(c);
      float grWeight = 0.35 + 0.65 * sin(grLum * 3.14159);
      c = clamp(c + grainVal * (u_grain * 0.095 * grWeight), 0.0, 1.0);
    }

    // 10. Elliptical Vignette
    if (u_vignette > 0.001) {
      vec2 p = (v_uv - 0.5) * vec2(u_aspect > 1.0 ? 1.0 : u_aspect, u_aspect > 1.0 ? 1.0 / u_aspect : 1.0);
      float dist = length(p) * 1.45;
      float vig = smoothstep(0.45, 1.28, dist) * (u_vignette / 100.0) * 0.72;
      c = mix(c, vec3(0.07, 0.05, 0.035), vig);
    }

    gl_FragColor = vec4(clamp(c, 0.0, 1.0), baseSample.a);
  }
`;

const SKIN_FREQ_SEP_FS = `
  precision mediump float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;
  uniform sampler2D u_mask;
  uniform vec2 u_texel;
  uniform float u_smooth;
  uniform float u_texPreserve;

  void main() {
    vec4 origSample = texture2D(u_tex, v_uv);
    float maskA = texture2D(u_mask, v_uv).a;
    if (maskA < 0.01 || u_smooth < 0.005) {
      gl_FragColor = origSample;
      return;
    }

    vec3 orig = origSample.rgb;
    float radius = 1.6 + u_smooth * 2.4;
    float sigmaColor = 0.065 + u_smooth * 0.095;
    float invTwoSigmaC2 = 1.0 / max(0.0002, 2.0 * sigmaColor * sigmaColor);

    // Edge-preserving bilateral filter (low frequency — smooth tone, crisp edges)
    vec3 bilatSum = orig * 1.0;
    float bilatW = 1.0;

    // Fine 3x3 Gaussian-like mean for extracting authentic micro-pores (high frequency)
    vec3 fineSum = orig * 0.25;
    float fineW = 0.25;

    for (int y = -3; y <= 3; y++) {
      for (int x = -3; x <= 3; x++) {
        if (x == 0 && y == 0) continue;
        float fx = float(x);
        float fy = float(y);
        float d2 = fx * fx + fy * fy;
        float spW = exp(-d2 / 8.5);
        vec3 s = texture2D(u_tex, clamp(v_uv + vec2(fx, fy) * u_texel * radius, 0.0, 1.0)).rgb;
        vec3 diff = s - orig;
        float r2 = dot(diff, diff);
        float rngW = exp(-r2 * invTwoSigmaC2);
        float w = spW * rngW;
        bilatSum += s * w;
        bilatW += w;

        if (abs(fx) <= 1.5 && abs(fy) <= 1.5) {
          vec3 sf = texture2D(u_tex, clamp(v_uv + vec2(fx, fy) * u_texel * 1.25, 0.0, 1.0)).rgb;
          float fw = exp(-d2 / 2.0) * 0.14;
          fineSum += sf * fw;
          fineW += fw;
        }
      }
    }

    vec3 lowFreq = bilatSum / bilatW;
    vec3 fineBlur = fineSum / fineW;
    vec3 highFreq = orig - fineBlur;

    // Frequency Separation recombination: smooth lowFreq + real skin pores highFreq
    vec3 reconstructed = clamp(lowFreq + highFreq * clamp(u_texPreserve, 0.0, 1.0), 0.0, 1.0);
    float blend = clamp(u_smooth * 0.88 * maskA, 0.0, 1.0);
    gl_FragColor = vec4(mix(orig, reconstructed, blend), origSample.a);
  }
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('WebGL shader error:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('WebGL link error:', gl.getProgramInfoLog(prog));
    return null;
  }
  return prog;
}

function createLinearTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

function setupQuad(gl, prog) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 1, -1, -1, 1,
    -1, 1, 1, -1, 1, 1
  ]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  return buf;
}

/* ============================================================
   Unified Color Pipeline Renderer
   ============================================================ */
let colorCtx = null;

function getColorPipelineContext() {
  if (colorCtx) return colorCtx;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const blurProg = linkProgram(gl, QUAD_VS, BLUR_FS);
  const mainProg = linkProgram(gl, QUAD_VS, COLOR_PIPELINE_FS);
  if (!blurProg || !mainProg) return null;

  const quadBuf = setupQuad(gl, mainProg);
  const srcTex = createLinearTexture(gl);
  const lutTex = createLinearTexture(gl);
  const curveTex = createLinearTexture(gl);
  const blurTexA = createLinearTexture(gl);
  const blurTexB = createLinearTexture(gl);

  const fboA = gl.createFramebuffer();
  const fboB = gl.createFramebuffer();

  // Initialize 1x1 dummy LUT & Curve textures
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.bindTexture(gl.TEXTURE_2D, curveTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 128]));

  colorCtx = {
    canvas,
    gl,
    blurProg,
    mainProg,
    quadBuf,
    srcTex,
    lutTex,
    curveTex,
    blurTexA,
    blurTexB,
    fboA,
    fboB,
    blurW: 0,
    blurH: 0,
    lastLutRef: null,
    uBlurTex: gl.getUniformLocation(blurProg, 'u_tex'),
    uBlurDir: gl.getUniformLocation(blurProg, 'u_dir'),
    uMain: {
      tex: gl.getUniformLocation(mainProg, 'u_tex'),
      blurTex: gl.getUniformLocation(mainProg, 'u_blurTex'),
      lutTex: gl.getUniformLocation(mainProg, 'u_lutTex'),
      curveTex: gl.getUniformLocation(mainProg, 'u_curveTex'),
      hasCurve: gl.getUniformLocation(mainProg, 'u_hasCurve'),
      gradeShadow: gl.getUniformLocation(mainProg, 'u_gradeShadow'),
      gradeMid: gl.getUniformLocation(mainProg, 'u_gradeMid'),
      gradeHigh: gl.getUniformLocation(mainProg, 'u_gradeHigh'),
      hasGrade: gl.getUniformLocation(mainProg, 'u_hasGrade'),
      bloom: gl.getUniformLocation(mainProg, 'u_bloom'),
      halation: gl.getUniformLocation(mainProg, 'u_halation'),
      grain: gl.getUniformLocation(mainProg, 'u_grain'),
      res: gl.getUniformLocation(mainProg, 'u_res'),
      aspect: gl.getUniformLocation(mainProg, 'u_aspect'),
      exposure: gl.getUniformLocation(mainProg, 'u_exposure'),
      brightness: gl.getUniformLocation(mainProg, 'u_brightness'),
      contrast: gl.getUniformLocation(mainProg, 'u_contrast'),
      highlights: gl.getUniformLocation(mainProg, 'u_highlights'),
      shadows: gl.getUniformLocation(mainProg, 'u_shadows'),
      dehaze: gl.getUniformLocation(mainProg, 'u_dehaze'),
      clarity: gl.getUniformLocation(mainProg, 'u_clarity'),
      vibrance: gl.getUniformLocation(mainProg, 'u_vibrance'),
      saturation: gl.getUniformLocation(mainProg, 'u_saturation'),
      temp: gl.getUniformLocation(mainProg, 'u_temp'),
      tint: gl.getUniformLocation(mainProg, 'u_tint'),
      vignette: gl.getUniformLocation(mainProg, 'u_vignette'),
      hsl: gl.getUniformLocation(mainProg, 'u_hsl'),
      hasHsl: gl.getUniformLocation(mainProg, 'u_hasHsl'),
      lutSize: gl.getUniformLocation(mainProg, 'u_lutSize'),
      lutStrength: gl.getUniformLocation(mainProg, 'u_lutStrength')
    }
  };
  return colorCtx;
}

function bindQuadForProgram(gl, prog, quadBuf) {
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
}

/**
 * Run the full WebGL tonal grading + HSL + 3D LUT + Vignette pipeline on `sourceCanvas`.
 * Returns the rendered WebGL canvas, or null if WebGL is unavailable.
 */
function hueSatToRgbOffset(hueDeg, satPct, strength = 0.16) {
  const s = clamp01((Number(satPct) || 0) / 100);
  if (s <= 0.001) return [0, 0, 0];
  const h = (((Number(hueDeg) || 0) % 360) + 360) % 360;
  const rad = (h * Math.PI) / 180;
  // Balanced zero-mean RGB shift around hue circle
  const r = Math.cos(rad);
  const g = Math.cos(rad - (2 * Math.PI) / 3);
  const b = Math.cos(rad + (2 * Math.PI) / 3);
  const amp = s * strength;
  return [r * amp, g * amp, b * amp];
}

export function renderColorPipelineWebGL(sourceCanvas, { adjust = {}, lut = null, lutStrength = 0, curveLutData = null } = {}) {
  if (!sourceCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) return null;
  const ctx = getColorPipelineContext();
  if (!ctx) return null;

  const { gl, canvas, blurProg, mainProg, quadBuf, srcTex, lutTex, curveTex, blurTexA, blurTexB, fboA, fboB, uMain } = ctx;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  // Upload source canvas (flipY=false so screen UV aligns cleanly with top-left)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

  // Allocate compact quarter/half-res blur FBOs for fast Dehaze & Clarity
  const bw = Math.max(32, Math.round(w * 0.25));
  const bh = Math.max(32, Math.round(h * 0.25));
  if (ctx.blurW !== bw || ctx.blurH !== bh) {
    ctx.blurW = bw;
    ctx.blurH = bh;
    gl.bindTexture(gl.TEXTURE_2D, blurTexA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blurTexA, 0);

    gl.bindTexture(gl.TEXTURE_2D, blurTexB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blurTexB, 0);
  }

  const needsLocalBlur = Math.abs(adjust.clarity || 0) > 0.01
    || Math.abs(adjust.dehaze || 0) > 0.01
    || (adjust.bloom || 0) > 0.01
    || (adjust.halation || 0) > 0.01;
  if (needsLocalBlur) {
    gl.useProgram(blurProg);
    bindQuadForProgram(gl, blurProg, quadBuf);
    gl.viewport(0, 0, bw, bh);

    // Horizontal pass into fboA
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(ctx.uBlurTex, 0);
    gl.uniform2f(ctx.uBlurDir, 2.2 / bw, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Vertical pass into fboB
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, blurTexA);
    gl.uniform2f(ctx.uBlurDir, 0.0, 2.2 / bh);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // Upload 3D LUT texture when changed
  if (lut && lut.size && lut.data) {
    if (ctx.lastLutRef !== lut) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.size * lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
      ctx.lastLutRef = lut;
    }
  }

  // Prepare 8-channel HSL array
  const hslArr = new Float32Array(24);
  let hasHsl = false;
  if (Array.isArray(adjust.hsl)) {
    for (let i = 0; i < 8; i += 1) {
      const ch = adjust.hsl[i];
      if (!ch) continue;
      hslArr[i * 3] = ch.h || 0;
      hslArr[i * 3 + 1] = ch.s || 0;
      hslArr[i * 3 + 2] = ch.l || 0;
      if (Math.abs(ch.h || 0) > 0.01 || Math.abs(ch.s || 0) > 0.01 || Math.abs(ch.l || 0) > 0.01) {
        hasHsl = true;
      }
    }
  }

  // Upload 256x1 RGBA curve LUT when active
  const hasCurve = Boolean(curveLutData && curveLutData.length === 256 * 4);
  if (hasCurve) {
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveLutData);
  }

  // 3-way color grading offsets
  const gr = adjust.grade || {};
  const gSh = hueSatToRgbOffset(gr.shadowHue, gr.shadowSat, 0.14);
  const gMid = hueSatToRgbOffset(gr.midHue, gr.midSat, 0.12);
  const gHi = hueSatToRgbOffset(gr.highHue, gr.highSat, 0.14);
  const hasGrade = (gr.shadowSat || 0) > 0 || (gr.midSat || 0) > 0 || (gr.highSat || 0) > 0;

  // Main pass to default framebuffer
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.useProgram(mainProg);
  bindQuadForProgram(gl, mainProg, quadBuf);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.uniform1i(uMain.tex, 0);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, needsLocalBlur ? blurTexB : srcTex);
  gl.uniform1i(uMain.blurTex, 1);

  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.uniform1i(uMain.lutTex, 2);

  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, curveTex);
  gl.uniform1i(uMain.curveTex, 3);

  gl.uniform1f(uMain.aspect, w / h);
  gl.uniform1f(uMain.exposure, adjust.exposure || 0);
  gl.uniform1f(uMain.brightness, adjust.brightness || 0);
  gl.uniform1f(uMain.contrast, adjust.contrast || 0);
  gl.uniform1f(uMain.highlights, adjust.highlights || 0);
  gl.uniform1f(uMain.shadows, adjust.shadows || 0);
  gl.uniform1f(uMain.dehaze, adjust.dehaze || 0);
  gl.uniform1f(uMain.clarity, adjust.clarity || 0);
  gl.uniform1f(uMain.vibrance, adjust.vibrance || 0);
  gl.uniform1f(uMain.saturation, adjust.saturation || 0);
  gl.uniform1f(uMain.temp, adjust.warmth || 0);
  gl.uniform1f(uMain.tint, adjust.tint || 0);
  gl.uniform1f(uMain.vignette, adjust.vignette || 0);
  gl.uniform3fv(uMain.hsl, hslArr);
  gl.uniform1f(uMain.hasHsl, hasHsl ? 1.0 : 0.0);
  gl.uniform1f(uMain.lutSize, lut && lut.size ? lut.size : 0.0);
  gl.uniform1f(uMain.lutStrength, lut && lut.size ? clamp01(lutStrength) : 0.0);
  gl.uniform1f(uMain.hasCurve, hasCurve ? 1.0 : 0.0);
  gl.uniform3f(uMain.gradeShadow, gSh[0], gSh[1], gSh[2]);
  gl.uniform3f(uMain.gradeMid, gMid[0], gMid[1], gMid[2]);
  gl.uniform3f(uMain.gradeHigh, gHi[0], gHi[1], gHi[2]);
  gl.uniform1f(uMain.hasGrade, hasGrade ? 1.0 : 0.0);
  gl.uniform1f(uMain.bloom, clamp01((adjust.bloom || 0) / 100));
  gl.uniform1f(uMain.halation, clamp01((adjust.halation || 0) / 100));
  gl.uniform1f(uMain.grain, clamp01((adjust.grain || 0) / 100));
  gl.uniform2f(uMain.res, w, h);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  return canvas;
}

/* ============================================================
   WebGL Bilateral Filter + Frequency Separation Skin Smoothing
   ============================================================ */
let skinCtx = null;

function getSkinFreqContext() {
  if (skinCtx) return skinCtx;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const prog = linkProgram(gl, QUAD_VS, SKIN_FREQ_SEP_FS);
  if (!prog) return null;
  const quadBuf = setupQuad(gl, prog);
  const tex = createLinearTexture(gl);
  const maskTex = createLinearTexture(gl);

  skinCtx = {
    canvas,
    gl,
    prog,
    quadBuf,
    tex,
    maskTex,
    uTex: gl.getUniformLocation(prog, 'u_tex'),
    uMask: gl.getUniformLocation(prog, 'u_mask'),
    uTexel: gl.getUniformLocation(prog, 'u_texel'),
    uSmooth: gl.getUniformLocation(prog, 'u_smooth'),
    uTexPreserve: gl.getUniformLocation(prog, 'u_texPreserve')
  };
  return skinCtx;
}

/**
 * Apply commercial-grade Bilateral + Frequency Separation skin smoothing strictly inside `skinMaskCanvas`.
 * Returns the processed WebGL canvas, or null if WebGL is unavailable.
 */
export function applyFrequencySeparationSkinWebGL(sourceCanvas, skinMaskCanvas, smoothNorm, texturePreservePct = 60) {
  if (!sourceCanvas || !skinMaskCanvas || smoothNorm <= 0) return null;
  const ctx = getSkinFreqContext();
  if (!ctx) return null;

  const { gl, canvas, prog, quadBuf, tex, maskTex } = ctx;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  if (w === 0 || h === 0) return null;

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.useProgram(prog);
  bindQuadForProgram(gl, prog, quadBuf);

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, skinMaskCanvas);

  gl.uniform1i(ctx.uTex, 0);
  gl.uniform1i(ctx.uMask, 1);
  gl.uniform2f(ctx.uTexel, 1 / w, 1 / h);
  gl.uniform1f(ctx.uSmooth, clamp01(smoothNorm));
  gl.uniform1f(ctx.uTexPreserve, clamp01(texturePreservePct / 100));

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  return canvas;
}
