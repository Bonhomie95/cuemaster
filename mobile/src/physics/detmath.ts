/**
 * Maths that gives the same bits on every phone and on the server. Math.sin, cos, atan2, exp,
 * log and pow (and `**`) are each engine's own: Hermes on a phone and V8 on the referee
 * disagreed in the last bit on 1–10% of inputs, and a 1e-16 m difference at shot 4 grew into a
 * different game by shot 17, so the referee refused a rack the phone had won. These are FreeBSD
 * msun's routines (Android's own libm has the same sin, cos and atan2, V8 the same exp, and
 * Java's StrictMath the same exp and pow), built from + - * / and sqrt only, which IEEE 754
 * makes exact everywhere.
 * Anything that decides where the balls go (physics, the computer's shots, placement checks)
 * uses these, never Math's own.
 */
const view = new DataView(new ArrayBuffer(8));
/** The upper 32 bits of x: sign, exponent and the top of the mantissa. */
function high(x: number) {
  view.setFloat64(0, x);
  return view.getUint32(0);
}
function setHigh(x: number, h: number) {
  view.setFloat64(0, x);
  view.setUint32(0, h >>> 0);
  return view.getFloat64(0);
}
/** 2^k for -1022 <= k <= 1023. */
function twoTo(k: number) {
  view.setUint32(0, (0x3ff + k) << 20);
  view.setUint32(4, 0);
  return view.getFloat64(0);
}

/**
 * Math.hypot as V8 and Hermes both compute it (scaled by the largest, Kahan-summed), so the
 * referee still agrees with older apps, which call Math.hypot, wherever it did before.
 */
export function hypot(x: number, y: number, z?: number, w?: number) {
  const a = Math.abs(x),
    b = Math.abs(y),
    c = z === undefined ? 0 : Math.abs(z),
    d = w === undefined ? 0 : Math.abs(w);
  let max = 0;
  if (a > max) max = a;
  if (b > max) max = b;
  if (c > max) max = c;
  if (d > max) max = d;
  if (max === Infinity) return Infinity;
  if (a !== a || b !== b || c !== c || d !== d) return NaN;
  if (max === 0) return 0;
  let q = a / max,
    sum = q * q,
    comp = 0,
    t = 0,
    p = 0;
  q = b / max;
  t = q * q - comp;
  p = sum + t;
  comp = p - sum - t;
  sum = p;
  if (z !== undefined) {
    q = c / max;
    t = q * q - comp;
    p = sum + t;
    comp = p - sum - t;
    sum = p;
    if (w !== undefined) {
      q = d / max;
      t = q * q - comp;
      p = sum + t;
      comp = p - sum - t;
      sum = p;
    }
  }
  return Math.sqrt(sum) * max;
}

// k_sin.c, k_cos.c: |x| <= pi/4, y the tail of a reduced argument.
const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10;
function kSin(x: number, y: number, tail: boolean) {
  const z = x * x,
    w = z * z,
    r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6),
    v = z * x;
  return tail ? x - (z * (0.5 * y - v * r) - y - v * S1) : x + v * (S1 + z * r);
}
const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11;
function kCos(x: number, y: number) {
  const z = x * x,
    w = z * z,
    r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6)),
    hz = 0.5 * z,
    v = 1 - hz;
  return v + (1 - v - hz + (z * r - x * y));
}
// e_rem_pio2.c, medium case: exact for |x| < 2^20·pi/2 (any finite x stays deterministic).
const PIO4 = 7.85398163397448278999e-1,
  invpio2 = 6.36619772367581382433e-1,
  pio2_1 = 1.57079632673412561417,
  pio2_1t = 6.07710050650619224932e-11,
  pio2_2 = 6.0771005063039659766e-11,
  pio2_2t = 2.02226624879595063154e-21,
  pio2_3 = 2.0222662487111664558e-21,
  pio2_3t = 8.47842766036889956997e-32;
let y0 = 0,
  y1 = 0;
function remPio2(x: number) {
  const fn = Math.round(x * invpio2),
    j = (high(x) >>> 20) & 0x7ff;
  let r = x - fn * pio2_1,
    w = fn * pio2_1t;
  y0 = r - w;
  if (j - ((high(y0) >>> 20) & 0x7ff) > 16) {
    let t = r;
    w = fn * pio2_2;
    r = t - w;
    w = fn * pio2_2t - (t - r - w);
    y0 = r - w;
    if (j - ((high(y0) >>> 20) & 0x7ff) > 49) {
      t = r;
      w = fn * pio2_3;
      r = t - w;
      w = fn * pio2_3t - (t - r - w);
      y0 = r - w;
    }
  }
  y1 = r - y0 - w;
  return fn & 3;
}
export function sin(x: number) {
  if (Math.abs(x) <= PIO4) return x === 0 ? x : kSin(x, 0, false);
  if (!Number.isFinite(x)) return NaN;
  const n = remPio2(x);
  return n === 0
    ? kSin(y0, y1, true)
    : n === 1
      ? kCos(y0, y1)
      : n === 2
        ? -kSin(y0, y1, true)
        : -kCos(y0, y1);
}
export function cos(x: number) {
  if (Math.abs(x) <= PIO4) return kCos(x, 0);
  if (!Number.isFinite(x)) return NaN;
  const n = remPio2(x);
  return n === 0
    ? kCos(y0, y1)
    : n === 1
      ? -kSin(y0, y1, true)
      : n === 2
        ? -kCos(y0, y1)
        : kSin(y0, y1, true);
}

// s_atan.c, e_atan2.c
const atanhi = [
    4.63647609000806093515e-1, 7.85398163397448278999e-1,
    9.82793723247329054082e-1, 1.570796326794896558,
  ],
  atanlo = [
    2.26987774529616870924e-17, 3.06161699786838301793e-17,
    1.39033110312309984516e-17, 6.12323399573676603587e-17,
  ],
  aT = [
    3.33333333333329318027e-1, -1.99999999998764832476e-1,
    1.42857142725034663711e-1, -1.1111110405462355788e-1,
    9.09088713343650656196e-2, -7.69187620504482999495e-2,
    6.66107313738753120669e-2, -5.83357013379057348645e-2,
    4.97687799461593236017e-2, -3.6531572744216915527e-2,
    1.62858201153657823623e-2,
  ];
export function atan(x: number) {
  const ax = Math.abs(x);
  if (!(ax < 7.378697629483821e19)) {
    // |x| >= 2^66, or NaN
    if (ax !== ax) return x + x;
    return x > 0 ? atanhi[3] + atanlo[3] : -atanhi[3] - atanlo[3];
  }
  let id = -1,
    t = x;
  if (ax < 0.4375) {
    if (ax < 7.450580596923828e-9) return x;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) {
      id = 0;
      t = (2 * ax - 1) / (2 + ax);
    } else {
      id = 1;
      t = (ax - 1) / (ax + 1);
    }
  } else if (ax < 2.4375) {
    id = 2;
    t = (ax - 1.5) / (1 + 1.5 * ax);
  } else {
    id = 3;
    t = -1 / ax;
  }
  const z = t * t,
    w = z * z,
    s1 =
      z *
      (aT[0] +
        w * (aT[2] + w * (aT[4] + w * (aT[6] + w * (aT[8] + w * aT[10]))))),
    s2 = w * (aT[1] + w * (aT[3] + w * (aT[5] + w * (aT[7] + w * aT[9]))));
  if (id < 0) return t - t * (s1 + s2);
  const r = atanhi[id] - (t * (s1 + s2) - atanlo[id] - t);
  return x < 0 ? -r : r;
}
const PI = 3.141592653589793116,
  PI_LO = 1.2246467991473531772e-16,
  PIO2 = 1.570796326794896558;
const negative = (v: number) => v < 0 || (v === 0 && 1 / v < 0);
export function atan2(y: number, x: number) {
  if (x !== x || y !== y) return x + y;
  if (x === 1) return atan(y);
  const m = (negative(y) ? 1 : 0) | (negative(x) ? 2 : 0);
  if (y === 0) return m < 2 ? y : m === 2 ? PI : -PI;
  if (x === 0) return m & 1 ? -PIO2 : PIO2;
  if (!Number.isFinite(x)) {
    if (!Number.isFinite(y)) return [PIO4, -PIO4, 3 * PIO4, -3 * PIO4][m];
    return [0, -0, PI, -PI][m];
  }
  if (!Number.isFinite(y)) return m & 1 ? -PIO2 : PIO2;
  const k = ((high(y) & 0x7fffffff) - (high(x) & 0x7fffffff)) >> 20;
  let z: number,
    q = m;
  if (k > 60) {
    z = PIO2 + 0.5 * PI_LO;
    q = m & 1;
  } else if (m & 2 && k < -60) z = 0;
  else z = atan(Math.abs(y / x));
  return q === 0
    ? z
    : q === 1
      ? -z
      : q === 2
        ? PI - (z - PI_LO)
        : z - PI_LO - PI;
}

// e_exp.c
const ln2HI = 6.9314718036912381649e-1,
  ln2LO = 1.90821492927058770002e-10,
  invln2 = 1.442695040888963387,
  P1 = 1.66666666666666019037e-1,
  P2 = -2.77777777770155933842e-3,
  P3 = 6.61375632143793436117e-5,
  P4 = -1.6533902205465251539e-6,
  P5 = 4.13813679705723846039e-8;
export function exp(x: number) {
  const hx = high(x),
    neg = hx >>> 31,
    ax = hx & 0x7fffffff;
  if (ax >= 0x40862e42) {
    if (ax >= 0x7ff00000) return x !== x ? x + x : neg ? 0 : x;
    if (x > 7.09782712893383973096e2) return Infinity;
    if (x < -7.4513321910194110842e2) return 0;
  }
  let hi = 0,
    lo = 0,
    k = 0;
  if (ax > 0x3fd62e42) {
    if (ax < 0x3ff0a2b2) {
      hi = neg ? x + ln2HI : x - ln2HI;
      lo = neg ? -ln2LO : ln2LO;
      k = neg ? -1 : 1;
    } else {
      k = Math.trunc(invln2 * x + (neg ? -0.5 : 0.5));
      hi = x - k * ln2HI;
      lo = k * ln2LO;
    }
    x = hi - lo;
  } else if (ax < 0x3e300000) return 1 + x;
  const t = x * x,
    c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - (lo - (x * c) / (2 - c) - hi);
  if (k >= -1021) return k === 1024 ? y * 2 * twoTo(1023) : y * twoTo(k);
  return y * twoTo(k + 1000) * twoTo(-1000);
}

// e_pow.c: within a last bit of every engine's own pow, where exp(y·log x) strayed by several.
const lowWord = (x: number) => (view.setFloat64(0, x), view.getUint32(4));
function clearLow(x: number) {
  view.setFloat64(0, x);
  view.setUint32(4, 0);
  return view.getFloat64(0);
}
const dp_h1 = 5.84962487220764160156e-1,
  dp_l1 = 1.35003920212974897128e-8,
  L1 = 5.99999999999994648725e-1,
  L2 = 4.28571428578550184252e-1,
  L3 = 3.33333329818377432918e-1,
  L4 = 2.72728123808534006489e-1,
  L5 = 2.30660745775561754067e-1,
  L6 = 2.06975017800338417784e-1,
  lg2 = 6.93147180559945286227e-1,
  lg2_h = 6.93147182464599609375e-1,
  lg2_l = -1.90465429995776804525e-9,
  ovt = 8.0085662595372944372e-17,
  cp = 9.61796693925975554329e-1,
  cp_h = 9.61796700954437255859e-1,
  cp_l = -7.02846165095275826516e-9,
  ivln2_h = 1.44269502162933349609,
  ivln2_l = 1.92596299112661746887e-8;
export function pow(x: number, y: number) {
  const hx = high(x) | 0,
    lx = lowWord(x),
    hy = high(y) | 0,
    ly = lowWord(y),
    iy = hy & 0x7fffffff;
  let ix = hx & 0x7fffffff;
  if ((iy | ly) === 0) return 1;
  if (hx === 0x3ff00000 && lx === 0) return 1;
  if (
    ix > 0x7ff00000 ||
    (ix === 0x7ff00000 && lx !== 0) ||
    iy > 0x7ff00000 ||
    (iy === 0x7ff00000 && ly !== 0)
  )
    return x + y;
  // 0: y is not an integer, 1: an odd integer, 2: an even one (only asked for x < 0)
  let yisint = 0;
  if (hx < 0) {
    if (iy >= 0x43400000) yisint = 2;
    else if (iy >= 0x3ff00000) {
      const k = (iy >> 20) - 0x3ff;
      if (k > 20) {
        const j = ly >>> (52 - k);
        if ((j << (52 - k)) >>> 0 === ly) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        const j = iy >> (20 - k);
        if (j << (20 - k) === iy) yisint = 2 - (j & 1);
      }
    }
  }
  if (ly === 0) {
    if (iy === 0x7ff00000) {
      if (((ix - 0x3ff00000) | lx) === 0) return 1;
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0;
      return hy < 0 ? -y : 0;
    }
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x;
    if (hy === 0x40000000) return x * x;
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x);
  }
  let ax = Math.abs(x);
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    let z = hy < 0 ? 1 / ax : ax;
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yisint) === 0) z = NaN;
      else if (yisint === 1) z = -z;
    }
    return z;
  }
  let n = (hx >>> 31) - 1;
  if ((n | yisint) === 0) return NaN;
  const s = (n | (yisint - 1)) === 0 ? -1 : 1;
  let t1: number, t2: number;
  if (iy > 0x41e00000) {
    // |y| > 2^31
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0;
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0;
    }
    if (ix < 0x3fefffff) return hy < 0 ? s * Infinity : s * 0;
    if (ix > 0x3ff00000) return hy > 0 ? s * Infinity : s * 0;
    const t = ax - 1,
      w = t * t * (0.5 - t * (0.3333333333333333 - t * 0.25)),
      u = ivln2_h * t,
      v = t * ivln2_l - w * invln2;
    t1 = clearLow(u + v);
    t2 = v - (t1 - u);
  } else {
    n = 0;
    if (ix < 0x00100000) {
      ax *= 9007199254740992;
      n -= 53;
      ix = high(ax) | 0;
    }
    n += (ix >> 20) - 0x3ff;
    const j = ix & 0x000fffff;
    ix = j | 0x3ff00000;
    let k = 0;
    if (j <= 0x3988e) k = 0;
    else if (j < 0xbb67a) k = 1;
    else {
      n += 1;
      ix -= 0x00100000;
    }
    ax = setHigh(ax, ix);
    const bp = k ? 1.5 : 1,
      dp_h = k ? dp_h1 : 0,
      dp_l = k ? dp_l1 : 0;
    let u = ax - bp,
      v = 1 / (ax + bp);
    const ss = u * v,
      s_h = clearLow(ss);
    let t_h = setHigh(0, ((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18)),
      t_l = ax - (t_h - bp);
    const s_l = v * (u - s_h * t_h - s_h * t_l);
    let s2 = ss * ss,
      r =
        s2 *
        s2 *
        (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += s_l * (s_h + ss);
    s2 = s_h * s_h;
    t_h = clearLow(3 + s2 + r);
    t_l = r - (t_h - 3 - s2);
    u = s_h * t_h;
    v = s_l * t_h + t_l * ss;
    const p_h = clearLow(u + v),
      p_l = v - (p_h - u),
      z_h = cp_h * p_h,
      z_l = cp_l * p_h + p_l * cp + dp_l;
    t1 = clearLow(z_h + z_l + dp_h + n);
    t2 = z_l - (t1 - n - dp_h - z_h);
  }
  // (y1 + y2)·(t1 + t2), then 2^that
  const y1 = clearLow(y);
  const p_l = (y - y1) * t1 + y * t2;
  let p_h = y1 * t1,
    z = p_l + p_h,
    j = high(z) | 0;
  const i = lowWord(z);
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0) return s * Infinity;
    if (p_l + ovt > z - p_h) return s * Infinity;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - 0xc090cc00) | i) !== 0) return s * 0;
    if (p_l <= z - p_h) return s * 0;
  }
  const ii = j & 0x7fffffff;
  let k = (ii >> 20) - 0x3ff;
  n = 0;
  if (ii > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    const t = setHigh(0, n & ~(0x000fffff >> k));
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    p_h -= t;
  }
  let t = clearLow(p_l + p_h);
  const u = t * lg2_h,
    v = (p_l - (t - p_h)) * lg2 + t * lg2_l;
  z = u + v;
  const w = v - (z - u);
  t = z * z;
  t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  const r = (z * t1) / (t1 - 2) - (w + z * w);
  z = 1 - (r - z);
  j = (high(z) | 0) + (n << 20);
  if (j >> 20 <= 0) {
    // the result is below the normal range: scalbn(z, n)
    const e = ((high(z) >>> 20) & 0x7ff) + n;
    z =
      e <= -54
        ? 0
        : setHigh(z, (high(z) & 0x800fffff) | ((e + 54) << 20)) *
          5.551115123125783e-17;
  } else z = setHigh(z, j);
  return s * z;
}
