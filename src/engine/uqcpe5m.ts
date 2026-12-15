import type { Candle1m, Direction, PredictionResult } from '../types/roller';

// Konstanta Model UQCPE-5m (Split-Step Fourier Gross-Pitaevskii-Bohmian)
export const N_INTERVALS = 288.0; // 1 hari = 288 × 5 menit
export const K0_5M = 1.85 * N_INTERVALS; // 532.8
export const M_NET = 2.65;
export const G_REF = -0.005;
export const U_MAX = 0.15;
export const N_GRID = 256;
export const DU = (2 * U_MAX) / N_GRID;

const HORIZON_STEPS = 8;

// Precompute grid u and wavevector k for N_GRID = 256
const GRID_U = new Float64Array(N_GRID);
const GRID_K = new Float64Array(N_GRID);

(() => {
  const lengthL = 2 * U_MAX;
  const dk = (2 * Math.PI) / lengthL;
  for (let i = 0; i < N_GRID; i++) {
    GRID_U[i] = -U_MAX + i * DU;
    const freqIdx = i <= N_GRID / 2 ? i : i - N_GRID;
    GRID_K[i] = freqIdx * dk;
  }
})();

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function computeEMA(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const seedCount = Math.min(period, values.length);
  let ema = 0;
  for (let i = 0; i < seedCount; i++) ema += values[i];
  ema /= seedCount;

  const k = 2 / (period + 1);
  for (let i = seedCount; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

/**
 * Pure Radix-2 Cooley-Tukey Complex FFT / IFFT in-place on Float64Array
 */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);

    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let k = 0; k < halfLen; k++) {
        const idx1 = i + k;
        const idx2 = idx1 + halfLen;

        const uRe = re[idx1];
        const uIm = im[idx1];

        const vRe = re[idx2] * wRe - im[idx2] * wIm;
        const vIm = re[idx2] * wIm + im[idx2] * wRe;

        re[idx1] = uRe + vRe;
        im[idx1] = uIm + vIm;
        re[idx2] = uRe - vRe;
        im[idx2] = uIm - vIm;

        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1.0 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Mesin Rumus Prediksi Mandiri: UQCPE-5m
 * Split-Step Fourier Solver 1-dimensi untuk persamaan gelombang non-linear
 * Gross-Pitaevskii-Bohmian + Koreksi Konveksitas Itô (3 Horizon).
 */
export function hitungPrediksi(
  dataCandle: Candle1m[],
  waktuSekarangMs: number,
  openSlotBerjalan: number
): PredictionResult {
  if (!dataCandle || dataCandle.length === 0) {
    const fallbackPrice = openSlotBerjalan > 0 ? openSlotBerjalan : 96000;
    return {
      currentSlot: 'UP',
      next5mSlot: 'UP',
      next10mSlot: 'UP',
      P_pred_current: fallbackPrice,
      P_pred_next5m: fallbackPrice,
      P_pred_next10m: fallbackPrice,
      hargaSekarang: fallbackPrice,
      openSlotBerjalan: fallbackPrice,
      physics: {
        hbar_5m: 0.0002,
        v_drift: 0,
        tilt_total: 0,
        expectedMoveBps: 0,
        std_1m: 0.0005,
        avgRangeRatio: 0.001,
        relVol: 1,
        ofiProxy5m: 0,
        ema9: fallbackPrice,
        ema21: fallbackPrice,
        vwap30: fallbackPrice,
        fraksiSisaSlot: 1.0,
      },
    };
  }

  const hargaSekarang = dataCandle[dataCandle.length - 1].close;
  const effectiveOpen = openSlotBerjalan > 0 ? openSlotBerjalan : dataCandle[dataCandle.length - 1].open;

  // 1. Ekstraksi Parameter Fisika dari Candle 1-Menit
  // a) Standar deviasi log-return 1-menit (std_1m)
  const logReturns: number[] = [];
  for (let i = 1; i < dataCandle.length; i++) {
    const prev = dataCandle[i - 1].close;
    const curr = dataCandle[i].close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }
  const muR = mean(logReturns);
  let varR = 0;
  for (let i = 0; i < logReturns.length; i++) {
    const diff = logReturns[i] - muR;
    varR += diff * diff;
  }
  const std_1m = logReturns.length > 0 ? Math.max(Math.sqrt(varR / logReturns.length), 1e-6) : 1e-4;

  // b) Rata-rata rasio rentang (high - low) / close dari 10 lilin terakhir
  const last10 = dataCandle.slice(-10);
  const avgRangeRatio = mean(
    last10.map((c) => (c.high - c.low) / Math.max(c.close, 1e-8))
  );

  // c) Volume rata-rata 20 lilin terakhir & volume relatif 5 lilin terakhir
  const last20 = dataCandle.slice(-20);
  const avgVol20 = Math.max(mean(last20.map((c) => c.volume)), 1e-8);
  const last5 = dataCandle.slice(-5);
  const meanVol5 = mean(last5.map((c) => c.volume));
  const relVol = clamp(meanVol5 / avgVol20, 0.3, 4.0);

  // Konstanta Planck Pasar 5m
  const hbar_5m = clamp(
    std_1m * Math.sqrt(5) * (avgRangeRatio / relVol),
    0.0002,
    0.005
  );

  // d) Kecepatan Drift Kinetik (v_drift)
  const ofiProxy5m = mean(
    last5.map(
      (c) => ((c.close - c.open) / (c.high - c.low + 1e-8)) * (c.volume / avgVol20)
    )
  );
  const closes = dataCandle.map((c) => c.close);
  const ema9 = computeEMA(closes, 9);
  const ema21 = computeEMA(closes, 21);
  const emaRatio = ema21 > 0 ? ema9 / ema21 : 1.0;
  const v_drift = clamp(
    0.18 * ofiProxy5m + 0.12 * Math.log(Math.max(emaRatio, 1e-8)),
    -0.45,
    0.45
  );

  // e) Kemiringan Potensial (tilt_total) menggunakan VWAP_30
  const last30 = dataCandle.slice(-30);
  let pvSum = 0;
  let volSum = 0;
  for (let i = 0; i < last30.length; i++) {
    const c = last30[i];
    const tp = (c.high + c.low + c.close) / 3;
    pvSum += tp * c.volume;
    volSum += c.volume;
  }
  const vwap30 = volSum > 0 ? pvSum / volSum : hargaSekarang;
  const tilt_total = clamp(
    0.35 * Math.log(Math.max(hargaSekarang, 1e-8) / Math.max(vwap30, 1e-8)),
    -0.15,
    0.15
  );

  // 2. Potensial Efektif V_eff(u) & Inisialisasi Eigenstate Dasar Harmonik Stasioner
  const vEff = new Float64Array(N_GRID);
  const psiRe = new Float64Array(N_GRID);
  const psiIm = new Float64Array(N_GRID);

  const omega0 = Math.sqrt(K0_5M / M_NET);
  const sigmaU = Math.sqrt(hbar_5m / (2 * M_NET * omega0));
  const denom = 4 * sigmaU * sigmaU;

  let probIntegral = 0;
  for (let i = 0; i < N_GRID; i++) {
    const u = GRID_U[i];
    vEff[i] = 0.5 * K0_5M * u * u + tilt_total * u;
    const amp = Math.exp(-(u * u) / denom);
    psiRe[i] = amp;
    psiIm[i] = 0;
    probIntegral += amp * amp * DU;
  }

  const normFactor = 1.0 / Math.sqrt(Math.max(probIntegral, 1e-16));
  for (let i = 0; i < N_GRID; i++) {
    psiRe[i] *= normFactor;
  }

  // 3. Evolusi Split-Step Fourier Berurutan untuk 3 Horizon + Koreksi Konveksitas Itô
  const evolveAndMeasure = (horizonFraction: number): number => {
    const dt = ((1.0 / N_INTERVALS) * horizonFraction) / HORIZON_STEPS;
    const halfDt = dt * 0.5;

    for (let step = 0; step < HORIZON_STEPS; step++) {
      // Half-step potential 1
      for (let i = 0; i < N_GRID; i++) {
        const re = psiRe[i];
        const im = psiIm[i];
        const prob = re * re + im * im;
        const phase = -((vEff[i] + G_REF * prob) / hbar_5m) * halfDt;
        const c = Math.cos(phase);
        const s = Math.sin(phase);
        psiRe[i] = re * c - im * s;
        psiIm[i] = re * s + im * c;
      }

      // Full-step kinetic & advection in Fourier space
      fftRadix2(psiRe, psiIm, false);
      for (let m = 0; m < N_GRID; m++) {
        const k = GRID_K[m];
        const kineticDisp = (hbar_5m * k * k) / (2 * M_NET) + v_drift * k;
        const phaseK = -kineticDisp * dt;
        const c = Math.cos(phaseK);
        const s = Math.sin(phaseK);
        const re = psiRe[m];
        const im = psiIm[m];
        psiRe[m] = re * c - im * s;
        psiIm[m] = re * s + im * c;
      }
      fftRadix2(psiRe, psiIm, true);

      // Half-step potential 2
      for (let i = 0; i < N_GRID; i++) {
        const re = psiRe[i];
        const im = psiIm[i];
        const prob = re * re + im * im;
        const phase = -((vEff[i] + G_REF * prob) / hbar_5m) * halfDt;
        const c = Math.cos(phase);
        const s = Math.sin(phase);
        psiRe[i] = re * c - im * s;
        psiIm[i] = re * s + im * c;
      }
    }

    // Normalisasi densitas rho = |psi|^2
    const rho = new Float64Array(N_GRID);
    let totalIntegral = 0;
    for (let i = 0; i < N_GRID; i++) {
      const p = psiRe[i] * psiRe[i] + psiIm[i] * psiIm[i];
      rho[i] = p;
      totalIntegral += p * DU;
    }

    const invIntegral = 1.0 / Math.max(totalIntegral, 1e-16);
    const invSqrtIntegral = Math.sqrt(invIntegral);
    let meanU = 0;
    for (let i = 0; i < N_GRID; i++) {
      psiRe[i] *= invSqrtIntegral;
      psiIm[i] *= invSqrtIntegral;
      rho[i] *= invIntegral;
      meanU += GRID_U[i] * rho[i] * DU;
    }

    let varU = 0;
    for (let i = 0; i < N_GRID; i++) {
      const duDiff = GRID_U[i] - meanU;
      varU += duDiff * duDiff * rho[i] * DU;
    }

    // Pengali ekspektasi terkoreksi konveksitas Itô
    let phiKumulatif = 0;
    for (let i = 0; i < N_GRID; i++) {
      phiKumulatif += Math.exp(GRID_U[i] - 0.5 * varU) * rho[i] * DU;
    }
    return phiKumulatif;
  };

  const remainderSeconds = (waktuSekarangMs / 1000) % 300;
  const fraksiSisaSlot = clamp(300 - remainderSeconds, 30, 300) / 300.0;

  const phi0 = evolveAndMeasure(fraksiSisaSlot);
  const phi1 = evolveAndMeasure(1.0);
  const phi2 = evolveAndMeasure(1.0);

  const P_pred_current = hargaSekarang * phi0;
  const P_pred_next5m = hargaSekarang * phi1;
  const P_pred_next10m = hargaSekarang * phi2;

  const currentSlot: Direction = P_pred_current > effectiveOpen ? 'UP' : 'DOWN';
  const next5mSlot: Direction = P_pred_next5m > P_pred_current ? 'UP' : 'DOWN';
  const next10mSlot: Direction = P_pred_next10m > P_pred_next5m ? 'UP' : 'DOWN';

  const expectedMoveBps =
    effectiveOpen > 0 ? ((P_pred_current - effectiveOpen) / effectiveOpen) * 10000 : 0;

  return {
    currentSlot,
    next5mSlot,
    next10mSlot,
    P_pred_current,
    P_pred_next5m,
    P_pred_next10m,
    hargaSekarang,
    openSlotBerjalan: effectiveOpen,
    physics: {
      hbar_5m,
      v_drift,
      tilt_total,
      expectedMoveBps,
      std_1m,
      avgRangeRatio,
      relVol,
      ofiProxy5m,
      ema9,
      ema21,
      vwap30,
      fraksiSisaSlot,
    },
  };
}
