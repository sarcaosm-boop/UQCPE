import type { Candle1m, DataSourceType } from '../types/roller';

const BINANCE_VISION_URL =
  'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=60';
const BINANCE_FALLBACK_URL =
  'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=60';

const LAST_PRICE_CACHE_KEY = 'btc_5m_roller_last_price';

export interface FetchCandlesResult {
  candles: Candle1m[];
  source: DataSourceType;
  fetchedAtMs: number;
}

type RawBinanceKline = [
  number,
  string,
  string,
  string,
  string,
  string,
  ...unknown[]
];

function parseBinanceKlines(raw: RawBinanceKline[]): Candle1m[] {
  return raw.map((k) => ({
    timestamp: Number(k[0]),
    open: parseFloat(k[1]),
    high: parseFloat(k[2]),
    low: parseFloat(k[3]),
    close: parseFloat(k[4]),
    volume: parseFloat(k[5]),
  }));
}

async function fetchWithTimeout(url: string, timeoutMs = 5500): Promise<Response> {
  const controller = new AbortController();
  const id = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(id);
  }
}

function getCachedLastPrice(): number {
  try {
    const raw = localStorage.getItem(LAST_PRICE_CACHE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 1000) return parsed;
    }
  } catch {
    // ignore storage access issues
  }
  return 96450;
}

export function cacheLastPrice(price: number): void {
  if (!Number.isFinite(price) || price <= 0) return;
  try {
    localStorage.setItem(LAST_PRICE_CACHE_KEY, String(price));
  } catch {
    // ignore
  }
}

/**
 * Box-Muller standard normal sample
 */
function randn(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Realistic Geometric Brownian Motion 1-minute candlestick generator
 * Used strictly as offline fallback when network/Binance APIs are unreachable.
 */
export function generateRealisticBrownianCandles(
  count = 60,
  endTimeMs = Date.now(),
  anchorPrice?: number
): Candle1m[] {
  const latestMinuteMs = Math.floor(endTimeMs / 60000) * 60000;
  const startPrice = anchorPrice && anchorPrice > 0 ? anchorPrice : getCachedLastPrice();
  const sigma1m = 0.00075;
  const drift1m = 0.00001;

  // Generate backwards-safe path and shift so final close is near startPrice
  const closes: number[] = [startPrice];
  for (let i = 1; i < count; i++) {
    const z = randn();
    const prev = closes[i - 1];
    const next = prev * Math.exp(drift1m - 0.5 * sigma1m * sigma1m + sigma1m * z);
    closes.push(next);
  }

  const candles: Candle1m[] = [];
  let prevClose = closes[0];
  for (let i = 0; i < count; i++) {
    const ts = latestMinuteMs - (count - 1 - i) * 60000;
    const open = i === 0 ? prevClose * (1 + randn() * 0.0002) : prevClose;
    const close = closes[i];
    const wickUp = Math.abs(randn()) * 0.00045 * close;
    const wickDown = Math.abs(randn()) * 0.00045 * close;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    const baseVol = 18 + Math.abs(randn()) * 24 + (Math.abs(close - open) / open) * 25000;

    candles.push({
      timestamp: ts,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Number(baseVol.toFixed(4)),
    });
    prevClose = close;
  }

  return candles;
}

/**
 * Synthesize next 1-minute candle for simulation controls (+1m / Close 5m slot)
 */
export function synthesizeNextMinuteCandle(
  existingCandles: Candle1m[],
  targetMinuteMs: number,
  vDriftHint = 0
): Candle1m[] {
  const last = existingCandles[existingCandles.length - 1];
  const basePrice = last ? last.close : getCachedLastPrice();

  // Estimate recent volatility
  let sumSq = 0;
  let n = 0;
  for (let i = Math.max(1, existingCandles.length - 15); i < existingCandles.length; i++) {
    const r = Math.log(existingCandles[i].close / existingCandles[i - 1].close);
    sumSq += r * r;
    n++;
  }
  const sigma1m = n > 0 ? Math.min(0.0025, Math.max(0.0004, Math.sqrt(sumSq / n))) : 0.00075;
  const drift = (vDriftHint / 288) * 0.15;
  const z = randn();
  const close = basePrice * Math.exp(drift - 0.5 * sigma1m * sigma1m + sigma1m * z);
  const open = basePrice;
  const wickUp = Math.abs(randn()) * sigma1m * 0.65 * close;
  const wickDown = Math.abs(randn()) * sigma1m * 0.65 * close;
  const high = Math.max(open, close) + wickUp;
  const low = Math.min(open, close) - wickDown;

  const avgVol =
    existingCandles.length > 0
      ? existingCandles.slice(-10).reduce((acc, c) => acc + c.volume, 0) /
        Math.min(10, existingCandles.length)
      : 25;

  const nextCandle: Candle1m = {
    timestamp: Math.floor(targetMinuteMs / 60000) * 60000,
    open: Number(open.toFixed(2)),
    high: Number(high.toFixed(2)),
    low: Number(low.toFixed(2)),
    close: Number(close.toFixed(2)),
    volume: Number((avgVol * (0.65 + Math.random() * 0.9)).toFixed(4)),
  };

  return [...existingCandles.slice(-59), nextCandle];
}

/**
 * Fetch 60 latest 1-minute BTC/USDT candles from Binance Vision -> Binance API -> Offline GBM
 */
export async function fetchLatestCandles1m(anchorNowMs = Date.now()): Promise<FetchCandlesResult> {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!isOffline) {
    try {
      const res = await fetchWithTimeout(BINANCE_VISION_URL);
      if (res.ok) {
        const data = (await res.json()) as RawBinanceKline[];
        if (Array.isArray(data) && data.length > 0) {
          const candles = parseBinanceKlines(data);
          cacheLastPrice(candles[candles.length - 1].close);
          return { candles, source: 'binance-vision', fetchedAtMs: Date.now() };
        }
      }
    } catch {
      // Fallback to api.binance.com
    }

    try {
      const res = await fetchWithTimeout(BINANCE_FALLBACK_URL);
      if (res.ok) {
        const data = (await res.json()) as RawBinanceKline[];
        if (Array.isArray(data) && data.length > 0) {
          const candles = parseBinanceKlines(data);
          cacheLastPrice(candles[candles.length - 1].close);
          return { candles, source: 'binance-api', fetchedAtMs: Date.now() };
        }
      }
    } catch {
      // Fallback to offline GBM
    }
  }

  return {
    candles: generateRealisticBrownianCandles(60, anchorNowMs),
    source: 'offline-gbm',
    fetchedAtMs: Date.now(),
  };
}
