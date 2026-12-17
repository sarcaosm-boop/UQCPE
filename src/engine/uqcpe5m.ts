import type {
  ActiveMarketBadge,
  ArahPrediksi,
  Candle1m,
  MarketBadgeId,
  MarketMicrostructure,
  UqcpePhysicsParams,
  WhaleTrapSignal,
} from '../types/roller';

const N_INTERVALS = 288.0; // 1 hari = 288 x 5 menit
const K0_5M = 1.85 * N_INTERVALS;
const M_NET = 2.65;
const G_REF = -0.005;
const U_MAX = 0.15;
const N_GRID = 128;

export interface HasilKunciPraSlot {
  currentSlot: ArahPrediksi;
  next5mSlot: ArahPrediksi;
  next10mSlot: ArahPrediksi;
  initialWinProbPct: number;
  next5mConfidencePct: number;
  next10mConfidencePct: number;
  whaleTrapSignal: WhaleTrapSignal;
  microstructureUsed: boolean;
  physics: UqcpePhysicsParams;
}

export interface HasilProbabilitasBerjalan {
  winProbabilityPct: number;
  lossProbabilityPct: number;
  expectedMoveBps: number;
  bohmianFlux: number;
  microstructureUsed: boolean;
  physics: UqcpePhysicsParams;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function computeEma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const alpha = 2.0 / (period + 1.0);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = alpha * values[i] + (1.0 - alpha) * ema;
  }
  return ema;
}

/**
 * Ekstraksi parameter fisika pasar & pola perilaku Whale dari candle yang SUDAH TERTUTUP
 * plus injeksi mikrostruktur Order Book & Futures real-time.
 */
interface ExtractedMarketParams {
  hbar5m: number;
  vDrift: number;
  tiltTotal: number;
  whaleTrapSignal: WhaleTrapSignal;
  whaleScore: number;
  cleanOfi5m: number;
  atr14: number;
  ema9: number;
  swingHigh20: number;
  swingLow20: number;
  avgVol20: number;
}

function ekstrakParameterPasarDanWhale(
  closedCandles: Candle1m[],
  microstructure?: MarketMicrostructure
): ExtractedMarketParams {
  const recent = closedCandles.slice(-60);
  if (recent.length === 0) {
    return {
      hbar5m: 0.00025,
      vDrift: 0,
      tiltTotal: 0,
      whaleTrapSignal: 'NONE',
      whaleScore: 0,
      cleanOfi5m: 0,
      atr14: 0,
      ema9: 0,
      swingHigh20: 0,
      swingLow20: 0,
      avgVol20: 1,
    };
  }

  const last = recent[recent.length - 1];
  const hargaSekarang = last.close;

  // 1. Volatilitas & Konstanta Planck Pasar (hbar_5m)
  const logRets: number[] = [];
  const trueRanges: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const prevC = Math.max(recent[i - 1].close, 1e-8);
    logRets.push(Math.log(recent[i].close / prevC));
    const tr = Math.max(
      recent[i].high - recent[i].low,
      Math.abs(recent[i].high - prevC),
      Math.abs(recent[i].low - prevC)
    );
    trueRanges.push(tr);
  }

  const meanRet =
    logRets.reduce((a, b) => a + b, 0) / Math.max(logRets.length, 1);
  const varRet =
    logRets.reduce((acc, r) => acc + (r - meanRet) ** 2, 0) /
    Math.max(logRets.length, 1);
  const std1m = Math.max(Math.sqrt(varRet), 1e-5);
  const atr14 =
    trueRanges.slice(-14).reduce((a, b) => a + b, 0) /
    Math.max(Math.min(trueRanges.length, 14), 1);

  const last20 = recent.slice(-20);
  const avgVol20 = Math.max(
    last20.reduce((s, c) => s + c.volume, 0) / Math.max(last20.length, 1),
    1e-8
  );
  const last5 = recent.slice(-5);
  const relVol5 = clamp(
    last5.reduce((s, c) => s + c.volume, 0) /
      Math.max(last5.length, 1) /
      avgVol20,
    0.3,
    4.0
  );
  const avgRangeRatio =
    recent
      .slice(-10)
      .reduce((s, c) => s + (c.high - c.low) / Math.max(c.close, 1e-8), 0) /
    Math.max(Math.min(recent.length, 10), 1);

  const hbar5m = clamp(
    std1m * Math.sqrt(5.0) * (avgRangeRatio / relVol5),
    0.00025,
    0.005
  );

  // 2. Deteksi Kebiasaan Whale: Liquidity Sweep + Wick Rejection (3 lilin terakhir)
  const priorSwingWindow = recent.slice(-23, -3);
  const swingHigh20 =
    priorSwingWindow.length > 0
      ? Math.max(...priorSwingWindow.map((c) => c.high))
      : Math.max(...last20.map((c) => c.high));
  const swingLow20 =
    priorSwingWindow.length > 0
      ? Math.min(...priorSwingWindow.map((c) => c.low))
      : Math.min(...last20.map((c) => c.low));

  const last3 = recent.slice(-3);
  let sweepScore = 0;
  let absorptionPenalty = 0;

  for (const c of last3) {
    const range = Math.max(c.high - c.low, 1e-8);
    const body = Math.abs(c.close - c.open);
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const volRatio = c.volume / avgVol20;

    // Bull Trap: Whale menyapu puncak lokal (Stop-Hunt High) lalu menolak turun dengan sumbu atas panjang
    if (c.high > swingHigh20 && upperWick / range > 0.5 && volRatio > 1.35) {
      sweepScore -= (upperWick / range) * Math.min(volRatio, 3.0) * 0.45;
    }
    // Bear Trap (Wyckoff Spring): Whale menyapu lembah lokal lalu menyerap jual dengan sumbu bawah panjang
    if (c.low < swingLow20 && lowerWick / range > 0.5 && volRatio > 1.35) {
      sweepScore += (lowerWick / range) * Math.min(volRatio, 3.0) * 0.45;
    }

    // Effort vs Result: Volume besar (>1.8x) tapi badan lilin kecil (<0.35 ATR) -> Absorpsi tersembunyi
    if (volRatio > 1.8 && body < 0.35 * Math.max(atr14, 1e-8)) {
      const dir = c.close >= c.open ? 1 : -1;
      absorptionPenalty -= dir * 0.18 * Math.min(volRatio / 2.0, 1.5);
    }
  }

  // 3. Struktur Multi-Candle (Pergeseran Titik Tengah HL2 & Tekanan Close 5 Lilin)
  const hl2Start = (last5[0].high + last5[0].low) / 2.0;
  const hl2End = (last.high + last.low) / 2.0;
  const structureShift = Math.log(
    Math.max(hl2End, 1e-8) / Math.max(hl2Start, 1e-8)
  );

  // Net Buying Pressure yang sudah dibersihkan dari ekor jebakan (wick-adjusted)
  const cleanOfi5m =
    last5.reduce((acc, c) => {
      const range = Math.max(c.high - c.low, 1e-8);
      const bodyRatio = (c.close - c.open) / range;
      const upperWickRatio = (c.high - Math.max(c.open, c.close)) / range;
      const lowerWickRatio = (Math.min(c.open, c.close) - c.low) / range;
      const wickNet = lowerWickRatio - upperWickRatio; // Sumbu bawah dukung naik, sumbu atas tekan turun
      const volWeight = Math.min(c.volume / avgVol20, 2.5);
      return acc + (0.65 * bodyRatio + 0.35 * wickNet) * volWeight;
    }, 0) / Math.max(last5.length, 1);

  const closes = recent.map((c) => c.close);
  const ema9 = computeEma(closes, 9);
  const ema21 = computeEma(closes, 21);

  // Injeksi Mikrostruktur Order Book (obi20) & Futures Taker Flow
  const obiTerm = microstructure?.depthConnected
    ? 0.14 * clamp(microstructure.obi20, -1, 1)
    : 0;
  const takerTerm = microstructure?.futuresConnected
    ? 0.12 *
      clamp(Math.log(Math.max(microstructure.takerBuySellRatio, 0.25)), -1, 1)
    : 0;

  let rawVDrift =
    0.14 * cleanOfi5m +
    0.06 * Math.log(Math.max(ema9, 1e-8) / Math.max(ema21, 1e-8)) +
    14.0 * structureShift +
    0.24 * sweepScore +
    absorptionPenalty +
    obiTerm +
    takerTerm;

  // Redaman short-covering: jika harga/dorongan naik disertai penurunan Open Interest (oiDeltaPct < -0.15%)
  if (
    microstructure?.futuresConnected &&
    microstructure.oiDeltaPct < -0.15 &&
    (rawVDrift > 0 || structureShift > 0)
  ) {
    rawVDrift *= 0.55;
  }

  const vDrift = clamp(rawVDrift, -0.45, 0.45);

  // 4. Kemiringan Potensial Pemulih (VWAP 30m)
  const last30 = recent.slice(-30);
  const totalVol30 = Math.max(
    last30.reduce((s, c) => s + c.volume, 0),
    1e-8
  );
  const vwap30 =
    last30.reduce(
      (s, c) => s + ((c.high + c.low + c.close) / 3.0) * c.volume,
      0
    ) / totalVol30;
  const tiltTotal = clamp(
    0.18 * Math.log(hargaSekarang / Math.max(vwap30, 1e-8)),
    -0.15,
    0.15
  );

  let whaleTrapSignal: WhaleTrapSignal = 'NONE';
  if (sweepScore <= -0.25) whaleTrapSignal = 'BULL_TRAP_SHORT';
  else if (sweepScore >= 0.25) whaleTrapSignal = 'BEAR_TRAP_LONG';
  else if (Math.abs(absorptionPenalty) >= 0.12) whaleTrapSignal = 'ABSORPTION';

  return {
    hbar5m,
    vDrift,
    tiltTotal,
    whaleTrapSignal,
    whaleScore: sweepScore + absorptionPenalty,
    cleanOfi5m,
    atr14,
    ema9,
    swingHigh20,
    swingLow20,
    avgVol20,
  };
}

export function fftRadix2(
  re: Float64Array,
  im: Float64Array,
  invert: boolean
): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2.0 * Math.PI) / len) * (invert ? 1.0 : -1.0);
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let k = 0; k < len / 2; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + len / 2] * wRe - im[i + k + len / 2] * wIm;
        const vIm = re[i + k + len / 2] * wIm + im[i + k + len / 2] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + len / 2] = uRe - vRe;
        im[i + k + len / 2] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
  if (invert) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

interface WaveHorizonOutput {
  phi: number;
  uGrid: Float64Array;
  rho: Float64Array;
  psiRe: Float64Array;
  psiIm: Float64Array;
  du: number;
}

function jalankanSolverGelombang(
  hbar5m: number,
  vDrift: number,
  tiltTotal: number,
  horizonFractions: number[],
  microstructure?: MarketMicrostructure
): WaveHorizonOutput[] {
  const du = (2.0 * U_MAX) / N_GRID;
  const uGrid = new Float64Array(N_GRID);
  const kFreq = new Float64Array(N_GRID);
  const vEff = new Float64Array(N_GRID);

  const hasDepth = Boolean(microstructure?.depthConnected);
  const askStrength = hasDepth ? microstructure!.askWallStrength : 0;
  const bidStrength = hasDepth ? microstructure!.bidWallStrength : 0;
  const askDist = hasDepth ? microstructure!.askWallLogDist : 0;
  const bidDist = hasDepth ? microstructure!.bidWallLogDist : 0;

  for (let i = 0; i < N_GRID; i++) {
    const u = -U_MAX + i * du;
    uGrid[i] = u;
    const k = i < N_GRID / 2 ? i : i - N_GRID;
    kFreq[i] = (2.0 * Math.PI * k) / (N_GRID * du);

    // Potensial Penghalang/Magnet Tembok Order Book (W_OB)
    const wAsk =
      askStrength > 0
        ? askStrength * 0.04 * Math.exp(-Math.pow((u - askDist) / 0.0015, 2))
        : 0;
    const wBid =
      bidStrength > 0
        ? -bidStrength * 0.04 * Math.exp(-Math.pow((u - bidDist) / 0.0015, 2))
        : 0;

    vEff[i] = 0.5 * K0_5M * u * u + tiltTotal * u + wAsk + wBid;
  }

  const omega0 = Math.sqrt(K0_5M / M_NET);
  const sigmaU = Math.sqrt(hbar5m / (2.0 * M_NET * omega0));

  const psiRe = new Float64Array(N_GRID);
  const psiIm = new Float64Array(N_GRID);
  let normSq = 0;
  for (let i = 0; i < N_GRID; i++) {
    const val = Math.exp(-(uGrid[i] * uGrid[i]) / (4.0 * sigmaU * sigmaU));
    psiRe[i] = val;
    normSq += val * val * du;
  }
  const norm = Math.sqrt(Math.max(normSq, 1e-18));
  for (let i = 0; i < N_GRID; i++) psiRe[i] /= norm;

  const outputs: WaveHorizonOutput[] = [];
  let prevPhi = 1.0;

  for (const frac of horizonFractions) {
    const steps = 6;
    const dt = ((1.0 / N_INTERVALS) * Math.max(frac, 0.05)) / steps;
    const kinRe = new Float64Array(N_GRID);
    const kinIm = new Float64Array(N_GRID);

    for (let j = 0; j < N_GRID; j++) {
      const phase =
        -((hbar5m * kFreq[j] * kFreq[j]) / (2.0 * M_NET) + vDrift * kFreq[j]) *
        dt;
      kinRe[j] = Math.cos(phase);
      kinIm[j] = Math.sin(phase);
    }

    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < N_GRID; i++) {
        const rho = psiRe[i] * psiRe[i] + psiIm[i] * psiIm[i];
        const ang = -((vEff[i] + G_REF * rho) / hbar5m) * (dt / 2.0);
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        const r = psiRe[i] * c - psiIm[i] * sn;
        const im = psiRe[i] * sn + psiIm[i] * c;
        psiRe[i] = r;
        psiIm[i] = im;
      }

      fftRadix2(psiRe, psiIm, false);
      for (let j = 0; j < N_GRID; j++) {
        const r = psiRe[j] * kinRe[j] - psiIm[j] * kinIm[j];
        const im = psiRe[j] * kinIm[j] + psiIm[j] * kinRe[j];
        psiRe[j] = r;
        psiIm[j] = im;
      }
      fftRadix2(psiRe, psiIm, true);

      for (let i = 0; i < N_GRID; i++) {
        const rho = psiRe[i] * psiRe[i] + psiIm[i] * psiIm[i];
        const ang = -((vEff[i] + G_REF * rho) / hbar5m) * (dt / 2.0);
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        const r = psiRe[i] * c - psiIm[i] * sn;
        const im = psiRe[i] * sn + psiIm[i] * c;
        psiRe[i] = r;
        psiIm[i] = im;
      }
    }

    const rhoArr = new Float64Array(N_GRID);
    const snapPsiRe = new Float64Array(N_GRID);
    const snapPsiIm = new Float64Array(N_GRID);
    let sumRho = 0;
    for (let i = 0; i < N_GRID; i++) {
      rhoArr[i] = psiRe[i] * psiRe[i] + psiIm[i] * psiIm[i];
      sumRho += rhoArr[i] * du;
    }
    const normFactor = Math.sqrt(Math.max(sumRho, 1e-18));
    let meanU = 0;
    for (let i = 0; i < N_GRID; i++) {
      rhoArr[i] /= Math.max(sumRho, 1e-18);
      snapPsiRe[i] = psiRe[i] / normFactor;
      snapPsiIm[i] = psiIm[i] / normFactor;
      meanU += uGrid[i] * rhoArr[i] * du;
    }
    let varU = 0;
    for (let i = 0; i < N_GRID; i++) {
      varU += (uGrid[i] - meanU) ** 2 * rhoArr[i] * du;
    }
    let kumulatifPhi = 0;
    for (let i = 0; i < N_GRID; i++) {
      kumulatifPhi += Math.exp(uGrid[i] - 0.5 * varU) * rhoArr[i] * du;
    }

    outputs.push({
      phi: kumulatifPhi / prevPhi,
      uGrid,
      rho: rhoArr,
      psiRe: snapPsiRe,
      psiIm: snapPsiIm,
      du,
    });
    prevPhi = kumulatifPhi;
  }

  return outputs;
}

/**
 * 1. DIJALANKAN SEBELUM WAKTU PREDIKSI BERJALAN:
 * Mengunci arah UP/DOWN untuk slot baru berdasarkan candle yang sudah tertutup sebelum slot dimulai.
 */
export function kunciPrediksiSebelumSlot(
  candlesSebelumSlot: Candle1m[],
  openSlotBaru: number,
  microstructure?: MarketMicrostructure
): HasilKunciPraSlot {
  const { hbar5m, vDrift, tiltTotal, whaleTrapSignal } =
    ekstrakParameterPasarDanWhale(candlesSebelumSlot, microstructure);

  const hargaRef =
    candlesSebelumSlot[candlesSebelumSlot.length - 1]?.close ?? openSlotBaru;
  const res = jalankanSolverGelombang(
    hbar5m,
    vDrift,
    tiltTotal,
    [1.0, 1.0, 1.0],
    microstructure
  );

  const pPredCurrent = hargaRef * res[0].phi;
  const pPredNext5m = pPredCurrent * res[1].phi;
  const pPredNext10m = pPredNext5m * res[2].phi;

  const currentSlot: ArahPrediksi =
    pPredCurrent >= openSlotBaru ? 'UP' : 'DOWN';
  const next5mSlot: ArahPrediksi =
    pPredNext5m >= pPredCurrent ? 'UP' : 'DOWN';
  const next10mSlot: ArahPrediksi =
    pPredNext10m >= pPredNext5m ? 'UP' : 'DOWN';

  const hitProbAtThreshold = (
    horizonIdx: number,
    thresholdPrice: number,
    direction: ArahPrediksi
  ): number => {
    const horizon = res[horizonIdx];
    const uReq = Math.log(
      Math.max(thresholdPrice, 1e-8) / Math.max(hargaRef, 1e-8)
    );
    let probUp = 0;
    for (let i = 0; i < N_GRID; i++) {
      const uStart = horizon.uGrid[i];
      const uEnd = i + 1 < N_GRID ? horizon.uGrid[i + 1] : uStart + horizon.du;
      if (uReq <= uStart) {
        probUp += horizon.rho[i] * horizon.du;
      } else if (uReq < uEnd) {
        const fracCell = clamp((uEnd - uReq) / horizon.du, 0, 1);
        probUp += fracCell * horizon.rho[i] * horizon.du;
      }
    }
    probUp = clamp(probUp, 0.05, 0.95);
    const rawWin = direction === 'UP' ? probUp : 1.0 - probUp;
    return Math.round(clamp(rawWin * 100, 50, 95));
  };

  // Hitung luas peluang gelombang (∫ |ψ(u)|² du) untuk ketiga horizon sekaligus (50%–95%)
  const initialWinProbPct = hitProbAtThreshold(0, openSlotBaru, currentSlot);
  const next5mConfidencePct = hitProbAtThreshold(1, pPredCurrent, next5mSlot);
  const next10mConfidencePct = hitProbAtThreshold(2, pPredNext5m, next10mSlot);

  const microstructureUsed = Boolean(
    microstructure &&
      (microstructure.depthConnected || microstructure.futuresConnected)
  );

  return {
    currentSlot,
    next5mSlot,
    next10mSlot,
    initialWinProbPct,
    next5mConfidencePct,
    next10mConfidencePct,
    whaleTrapSignal,
    microstructureUsed,
    physics: {
      hbar_5m: hbar5m,
      v_drift: vDrift,
      tilt: tiltTotal,
      expectedMoveBps: (res[0].phi - 1.0) * 10000.0,
    },
  };
}

/**
 * 2. DIJALANKAN SETIAP 30 DETIK SELAMA SLOT BERJALAN:
 * TIDAK mengubah arah prediksi; hanya menghitung ulang persentase BENAR / SALAH secara live.
 */
export function hitungProbabilitasBerjalan(
  semuaCandles: Candle1m[],
  waktuSekarangMs: number,
  slotEndMs: number,
  openSlotBerjalan: number,
  arahTerkunci: ArahPrediksi,
  microstructure?: MarketMicrostructure
): HasilProbabilitasBerjalan {
  const { hbar5m, vDrift, tiltTotal, whaleScore, cleanOfi5m } =
    ekstrakParameterPasarDanWhale(semuaCandles, microstructure);
  const hargaSekarang =
    semuaCandles[semuaCandles.length - 1]?.close ?? openSlotBerjalan;

  const sisaMs = Math.max(slotEndMs - waktuSekarangMs, 6_000);
  const fraksiSisa = clamp(sisaMs / 300_000, 0.02, 1.0);

  const res = jalankanSolverGelombang(
    hbar5m,
    vDrift,
    tiltTotal,
    [fraksiSisa],
    microstructure
  );
  const { uGrid, rho, psiRe, psiIm, du } = res[0];

  // 1. Probabilitas Gelombang Geometris (probGeo) dengan Interpolasi Fraksional Sub-Grid
  const uReq = Math.log(
    Math.max(openSlotBerjalan, 1e-8) / Math.max(hargaSekarang, 1e-8)
  );
  let probCloseAboveOpen = 0;
  for (let i = 0; i < N_GRID; i++) {
    const uStart = uGrid[i];
    const uEnd = i + 1 < N_GRID ? uGrid[i + 1] : uStart + du;
    if (uReq <= uStart) {
      probCloseAboveOpen += rho[i] * du;
    } else if (uReq < uEnd) {
      const fracCell = clamp((uEnd - uReq) / du, 0, 1);
      probCloseAboveOpen += fracCell * rho[i] * du;
    }
  }
  probCloseAboveOpen = clamp(probCloseAboveOpen, 0.01, 0.99);
  const baseProbGeo =
    arahTerkunci === 'UP' ? probCloseAboveOpen : 1.0 - probCloseAboveOpen;

  // 2. Fluks Probabilitas Bohmian (J) pada titik uReq: Im(ψ* ∂_u ψ)
  const rawIdx = Math.round((uReq - uGrid[0]) / du);
  const idxReq = Math.max(1, Math.min(N_GRID - 2, rawIdx));
  const dPsiRe = (psiRe[idxReq + 1] - psiRe[idxReq - 1]) / (2.0 * du);
  const dPsiIm = (psiIm[idxReq + 1] - psiIm[idxReq - 1]) / (2.0 * du);
  const bohmianFlux =
    (hbar5m / M_NET) * (psiRe[idxReq] * dPsiIm - psiIm[idxReq] * dPsiRe);

  const dLock = arahTerkunci === 'UP' ? 1 : -1;
  const bohmianFluxBias = clamp(
    dLock * Math.tanh(bohmianFlux * 120.0) * 0.08,
    -0.08,
    0.08
  );
  const probGeo = clamp(baseProbGeo + bohmianFluxBias, 0.01, 0.99);

  // 3. Skor Keyakinan Variabel Struktural (cVar) + mikrostruktur order book/taker
  const obiBoost = microstructure?.depthConnected
    ? 0.8 * microstructure.obi20
    : 0;
  const takerBoost = microstructure?.futuresConnected
    ? 0.6 * microstructure.takerImbalance
    : 0;
  const rawConviction =
    dLock *
    (3.2 * vDrift +
      2.4 * whaleScore +
      1.5 * cleanOfi5m +
      obiBoost +
      takerBoost -
      2.0 * tiltTotal);
  const cVar = clamp(1 / (1 + Math.exp(-rawConviction)), 0.12, 0.94);

  // 4. Gabungkan cVar dengan probGeo menggunakan peluruhan waktu alphaVar
  const alphaVar = Math.pow(fraksiSisa, 0.55);
  const blendedWinProb = alphaVar * cVar + (1 - alphaVar) * probGeo;

  const winProbabilityPct = Math.round(clamp(blendedWinProb * 100, 1, 99));
  const lossProbabilityPct = 100 - winProbabilityPct;
  const microstructureUsed = Boolean(
    microstructure &&
      (microstructure.depthConnected || microstructure.futuresConnected)
  );

  return {
    winProbabilityPct,
    lossProbabilityPct,
    expectedMoveBps: (res[0].phi - 1.0) * 10000.0,
    bohmianFlux,
    microstructureUsed,
    physics: {
      hbar_5m: hbar5m,
      v_drift: vDrift,
      tilt: tiltTotal,
      expectedMoveBps: (res[0].phi - 1.0) * 10000.0,
    },
  };
}

const BADGE_PRIORITY: Record<MarketBadgeId, number> = {
  BULL_TRAP: 1,
  BEAR_TRAP: 2,
  WHALE_ABSORPTION: 3,
  VAR_SUPPORT: 4,
  REVERSAL_UP: 5,
  REVERSAL_DOWN: 6,
  BULL_MOMENTUM: 7,
  BEAR_MOMENTUM: 8,
  VOLATILITY_SQUEEZE: 9,
  VWAP_MAGNET: 10,
};

/**
 * 3. MESIN DETEKSI PERINGATAN DINAMIS, PEMBALIKAN ARAH & MOMENTUM 5m
 * Dijalankan saat pra-slot dan diperbarui setiap 30 detik.
 */
export function evaluasiSinyalPasarDinamis(
  candles: Candle1m[],
  nowMs: number,
  openPrice: number,
  arahTerkunci: ArahPrediksi,
  winProbabilityPct: number,
  prevBadges: ActiveMarketBadge[] = []
): ActiveMarketBadge[] {
  const recent = candles.slice(-60);
  if (recent.length === 0) return [];

  const {
    hbar5m,
    vDrift,
    tiltTotal,
    cleanOfi5m,
    atr14,
    ema9,
    swingHigh20,
    swingLow20,
    avgVol20,
  } = ekstrakParameterPasarDanWhale(recent);

  const last = recent[recent.length - 1];
  const last3 = recent.slice(-3);
  const hargaSekarang = last.close;
  const safeAtr = Math.max(atr14, 1e-8);
  const badgeMap = new Map<MarketBadgeId, ActiveMarketBadge>();

  // 1. Cek Momentum Mikro-Rezim 5-Menitan (termasuk histeresis pembatalan dari prevBadges)
  const hadBullMom = prevBadges.some((b) => b.id === 'BULL_MOMENTUM');
  const hadBearMom = prevBadges.some((b) => b.id === 'BEAR_MOMENTUM');

  const bullMomTriggered =
    vDrift >= 0.16 && cleanOfi5m > 0.35 && hargaSekarang > ema9;
  const bullMomMaintained =
    hadBullMom && !(vDrift < 0.08 || hargaSekarang < ema9);
  const isBullMomentum = bullMomTriggered || bullMomMaintained;

  const bearMomTriggered =
    vDrift <= -0.16 && cleanOfi5m < -0.35 && hargaSekarang < ema9;
  const bearMomMaintained =
    hadBearMom && !(vDrift > -0.08 || hargaSekarang > ema9);
  const isBearMomentum = bearMomTriggered || bearMomMaintained;

  if (isBullMomentum) {
    badgeMap.set('BULL_MOMENTUM', {
      id: 'BULL_MOMENTUM',
      label: '🚀 Bull Momentum',
      tone: 'bullish',
    });
  }
  if (isBearMomentum) {
    badgeMap.set('BEAR_MOMENTUM', {
      id: 'BEAR_MOMENTUM',
      label: '🔻 Bear Momentum',
      tone: 'bearish',
    });
  }

  // 2. Evaluasi Persistensi & Pembatalan Otomatis (prevBadges untuk Whale & Reversal & Squeeze & VWAP)
  for (const prev of prevBadges) {
    if (prev.expiresAtMs !== undefined && nowMs >= prev.expiresAtMs) {
      continue;
    }

    if (prev.id === 'BULL_TRAP') {
      if (
        prev.invalidationPrice === undefined ||
        hargaSekarang <= prev.invalidationPrice
      ) {
        badgeMap.set('BULL_TRAP', prev);
      }
    } else if (prev.id === 'BEAR_TRAP') {
      if (
        prev.invalidationPrice === undefined ||
        hargaSekarang >= prev.invalidationPrice
      ) {
        badgeMap.set('BEAR_TRAP', prev);
      }
    } else if (prev.id === 'WHALE_ABSORPTION') {
      if (
        prev.invalidationPrice === undefined ||
        Math.abs(hargaSekarang - prev.invalidationPrice) <= 0.6 * safeAtr
      ) {
        badgeMap.set('WHALE_ABSORPTION', prev);
      }
    } else if (prev.id === 'REVERSAL_UP') {
      if (
        !isBullMomentum &&
        (prev.invalidationPrice === undefined ||
          hargaSekarang >= prev.invalidationPrice)
      ) {
        badgeMap.set('REVERSAL_UP', prev);
      }
    } else if (prev.id === 'REVERSAL_DOWN') {
      if (
        !isBearMomentum &&
        (prev.invalidationPrice === undefined ||
          hargaSekarang <= prev.invalidationPrice)
      ) {
        badgeMap.set('REVERSAL_DOWN', prev);
      }
    }
  }

  // 3. Deteksi Perilaku Whale Baru (expiresAtMs = nowMs + 5 * 60_000)
  const whaleExpireMs = nowMs + 5 * 60_000;
  for (const c of last3) {
    const range = Math.max(c.high - c.low, 1e-8);
    const body = Math.abs(c.close - c.open);
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const volRatio = c.volume / Math.max(avgVol20, 1e-8);

    if (
      c.high > swingHigh20 &&
      upperWick / range > 0.5 &&
      volRatio > 1.35 &&
      hargaSekarang <= c.high
    ) {
      badgeMap.set('BULL_TRAP', {
        id: 'BULL_TRAP',
        label: '⚠️ Waspada Jebakan Whale',
        tone: 'warning',
        invalidationPrice: c.high,
        expiresAtMs: whaleExpireMs,
      });
    }

    const bearTrapInvalidation = c.low - 0.6 * safeAtr;
    if (
      c.low < swingLow20 &&
      lowerWick / range > 0.5 &&
      volRatio > 1.35 &&
      hargaSekarang >= bearTrapInvalidation
    ) {
      badgeMap.set('BEAR_TRAP', {
        id: 'BEAR_TRAP',
        label: '🐋 Serapan Whale (Bear Trap)',
        tone: 'bullish',
        invalidationPrice: bearTrapInvalidation,
        expiresAtMs: whaleExpireMs,
      });
    }

    if (
      volRatio > 1.8 &&
      body < 0.35 * safeAtr &&
      Math.abs(hargaSekarang - c.close) <= 0.6 * safeAtr
    ) {
      badgeMap.set('WHALE_ABSORPTION', {
        id: 'WHALE_ABSORPTION',
        label: '🛡️ Tembok Order Whale',
        tone: 'warning',
        invalidationPrice: c.close,
        expiresAtMs: whaleExpireMs,
      });
    }
  }

  // 4. Penopang Variabel Saat Posisi Berlawanan (VAR_SUPPORT)
  const isOpposing =
    openPrice > 0 &&
    ((arahTerkunci === 'UP' && hargaSekarang < openPrice) ||
      (arahTerkunci === 'DOWN' && hargaSekarang > openPrice));
  if (isOpposing && winProbabilityPct >= 55) {
    badgeMap.set('VAR_SUPPORT', {
      id: 'VAR_SUPPORT',
      label:
        arahTerkunci === 'UP'
          ? '⚡ Variabel Menopang Rebound'
          : '⚡ Variabel Menopang Koreksi Turun',
      tone: arahTerkunci === 'UP' ? 'bullish' : 'bearish',
      probabilityPct: winProbabilityPct,
    });
  } else {
    badgeMap.delete('VAR_SUPPORT');
  }

  // 5. Kemungkinan Berbalik Arah Jelas Naik vs. Turun (REVERSAL_UP & REVERSAL_DOWN)
  const lastRange = Math.max(last.high - last.low, 1e-8);
  const lastUpperWick = last.high - Math.max(last.open, last.close);
  const lastLowerWick = Math.min(last.open, last.close) - last.low;
  const lastVolRatio = last.volume / Math.max(avgVol20, 1e-8);
  const isGreenReversalVol = last.close > last.open && lastVolRatio > 1.25;
  const isRedReversalVol = last.close < last.open && lastVolRatio > 1.25;

  if (
    !isBullMomentum &&
    tiltTotal <= -0.05 &&
    hargaSekarang < ema9 &&
    (lastLowerWick / lastRange >= 0.45 || isGreenReversalVol || vDrift > 0.03)
  ) {
    const revUpScore =
      Math.min(Math.abs(tiltTotal) / 0.12, 1) * 0.45 +
      (lastLowerWick / lastRange) * 0.35 +
      Math.max(cleanOfi5m, 0) * 0.2;
    const probPct = Math.round(clamp(52 + revUpScore * 36, 52, 88));
    const invUp = Math.min(...last3.map((c) => c.low)) - 0.35 * safeAtr;
    if (hargaSekarang >= invUp) {
      badgeMap.set('REVERSAL_UP', {
        id: 'REVERSAL_UP',
        label: `🔄 Potensi Pantulan Naik (${probPct}%)`,
        tone: 'bullish',
        probabilityPct: probPct,
        invalidationPrice: invUp,
        expiresAtMs: nowMs + 5 * 60_000,
      });
    }
  }

  if (
    !isBearMomentum &&
    tiltTotal >= 0.05 &&
    hargaSekarang > ema9 &&
    (lastUpperWick / lastRange >= 0.45 || isRedReversalVol || vDrift < -0.03)
  ) {
    const revDownScore =
      Math.min(Math.abs(tiltTotal) / 0.12, 1) * 0.45 +
      (lastUpperWick / lastRange) * 0.35 +
      Math.max(-cleanOfi5m, 0) * 0.2;
    const probPct = Math.round(clamp(52 + revDownScore * 36, 52, 88));
    const invDown = Math.max(...last3.map((c) => c.high)) + 0.35 * safeAtr;
    if (hargaSekarang <= invDown) {
      badgeMap.set('REVERSAL_DOWN', {
        id: 'REVERSAL_DOWN',
        label: `🔄 Potensi Pembalikan Turun (${probPct}%)`,
        tone: 'bearish',
        probabilityPct: probPct,
        invalidationPrice: invDown,
        expiresAtMs: nowMs + 5 * 60_000,
      });
    }
  }

  // 6. Volatilitas Squeeze & Tarikan VWAP
  const avgRange3 =
    last3.reduce((acc, c) => acc + (c.high - c.low), 0) /
    Math.max(last3.length, 1);
  const hadSqueeze = prevBadges.some((b) => b.id === 'VOLATILITY_SQUEEZE');
  if (
    (hbar5m < 0.00055 && avgRange3 < 0.5 * safeAtr) ||
    (hadSqueeze && avgRange3 <= 1.2 * safeAtr)
  ) {
    badgeMap.set('VOLATILITY_SQUEEZE', {
      id: 'VOLATILITY_SQUEEZE',
      label: '🗜️ Kompresi Siap Breakout',
      tone: 'neutral',
    });
  }

  const hadVwapMagnet = prevBadges.some((b) => b.id === 'VWAP_MAGNET');
  if (
    (Math.abs(tiltTotal) >= 0.09 && tiltTotal * vDrift < 0) ||
    (hadVwapMagnet && Math.abs(tiltTotal) >= 0.04)
  ) {
    badgeMap.set('VWAP_MAGNET', {
      id: 'VWAP_MAGNET',
      label: '🧲 Tarikan VWAP',
      tone: 'neutral',
    });
  }

  return Array.from(badgeMap.values()).sort(
    (a, b) => BADGE_PRIORITY[a.id] - BADGE_PRIORITY[b.id]
  );
}
