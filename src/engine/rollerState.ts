import { kunciPrediksiSebelumSlot } from '../engine/uqcpe5m';
import type {
  ActiveSlotState,
  ArahPrediksi,
  Candle1m,
  HistorySlotEntry,
  PersistedRollerData,
  SlotOutcome,
  WhaleTrapSignal,
} from '../types/roller';

export const STORAGE_KEY = 'btc_5m_roller_state_v1';
export const FIVE_MINUTES_MS = 300_000;
export const ONE_MINUTE_MS = 60_000;

const INDONESIAN_MONTHS = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
];

export function getSlotStartMs(timeMs: number): number {
  return Math.floor(timeMs / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;
}

export function getSlotEndMs(timeMs: number): number {
  return getSlotStartMs(timeMs) + FIVE_MINUTES_MS;
}

export function formatSlotHHMM(timeMs: number): string {
  const d = new Date(timeMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatIndonesianDateUpper(timeMs: number): string {
  const d = new Date(timeMs);
  const day = d.getDate();
  const month = INDONESIAN_MONTHS[d.getMonth()] ?? 'JANUARI';
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatUSD(value: number): string {
  if (!Number.isFinite(value)) return '$0.00';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function evaluateSlotOutcome(
  predicted: ArahPrediksi,
  openPrice: number,
  closePrice: number
): SlotOutcome {
  if (closePrice === openPrice) return 'SERI';
  if (predicted === 'UP' && closePrice > openPrice) return 'BENAR';
  if (predicted === 'DOWN' && closePrice < openPrice) return 'BENAR';
  return 'SALAH';
}

export function computeAccuracyStats(entries: HistorySlotEntry[]) {
  let benar = 0;
  let salah = 0;
  let seri = 0;
  for (const e of entries) {
    if (e.status === 'BENAR') benar++;
    else if (e.status === 'SALAH') salah++;
    else seri++;
  }
  const decided = benar + salah;
  const accuracyPct = decided > 0 ? Math.round((benar / decided) * 100) : 0;
  const accuracyFormatted =
    decided > 0 ? ((benar / decided) * 100).toFixed(1) : '0.0';
  return {
    total: entries.length,
    benar,
    salah,
    seri,
    decided,
    accuracyPct,
    accuracyFormatted,
  };
}

export function formatRemainingMMSS(slotEndMs: number, nowMs: number): string {
  const remainingSec = Math.max(0, Math.floor((slotEndMs - nowMs) / 1000));
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function formatWhaleLabel(signal?: WhaleTrapSignal): string {
  switch (signal) {
    case 'BULL_TRAP_SHORT':
      return '⚠️ Waspada Jebakan Whale (Bull Trap)';
    case 'BEAR_TRAP_LONG':
      return '🐋 Serapan Whale (Potensi Pantulan Naik)';
    case 'ABSORPTION':
      return '🛡️ Tembok Order Whale Terdeteksi';
    default:
      return '✅ Kondisi Pasar Normal';
  }
}

export function findOpenSlotBerjalan(candles: Candle1m[], slotStartMs: number): number {
  if (candles.length === 0) return 0;
  for (let i = 0; i < candles.length; i++) {
    if (candles[i].timestamp >= slotStartMs) {
      return candles[i].open;
    }
  }
  return candles[candles.length - 1].close;
}

export function findCloseForSlot(candles: Candle1m[], slotStartMs: number, slotEndMs: number): number {
  const inside = candles.filter((c) => c.timestamp >= slotStartMs && c.timestamp < slotEndMs);
  if (inside.length > 0) {
    return inside[inside.length - 1].close;
  }
  const beforeEnd = candles.filter((c) => c.timestamp < slotEndMs);
  if (beforeEnd.length > 0) {
    return beforeEnd[beforeEnd.length - 1].close;
  }
  return candles[candles.length - 1]?.close ?? 0;
}

/**
 * Instant Backfill (Pra-Slot Lock):
 * Mengisi 3 slot kelipatan 5 menit sebelumnya dengan mengunci prediksi
 * menggunakan candle yang SUDAH TERTUTUP sebelum slot masing-masing dimulai (zero lookahead).
 */
export function performInstantBackfill(
  candles: Candle1m[],
  nowMs: number
): HistorySlotEntry[] {
  if (candles.length < 15) return [];

  const currentSlotStart = getSlotStartMs(nowMs);
  const backfilled: HistorySlotEntry[] = [];

  for (let offset = 3; offset >= 1; offset--) {
    const slotStartMs = currentSlotStart - offset * FIVE_MINUTES_MS;
    const slotEndMs = slotStartMs + FIVE_MINUTES_MS;

    const candlesSebelumSlot = candles.filter((c) => c.timestamp < slotStartMs);
    const slotCandles = candles.filter(
      (c) => c.timestamp >= slotStartMs && c.timestamp < slotEndMs
    );

    const openPrice =
      slotCandles.length > 0
        ? slotCandles[0].open
        : candlesSebelumSlot[candlesSebelumSlot.length - 1]?.close ??
          candles[0].open;
    const closePrice =
      slotCandles.length > 0
        ? slotCandles[slotCandles.length - 1].close
        : openPrice;

    const locked = kunciPrediksiSebelumSlot(
      candlesSebelumSlot.length > 0 ? candlesSebelumSlot : candles.slice(0, 15),
      openPrice
    );

    const status = evaluateSlotOutcome(locked.currentSlot, openPrice, closePrice);

    backfilled.push({
      slotStartMs,
      slotEndMs,
      openPrice,
      closePrice,
      predictedDirection: locked.currentSlot,
      status,
      evaluatedAtMs: slotEndMs,
      isBackfilled: true,
      whaleTrapSignal: locked.whaleTrapSignal,
    });
  }

  return backfilled;
}

export function loadPersistedRollerData(): PersistedRollerData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedRollerData;
    if (!parsed || !Array.isArray(parsed.history)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePersistedRollerData(data: PersistedRollerData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function clearPersistedRollerData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Reconcile any completed slots that elapsed between the saved activeSlot and current time.
 */
export function reconcileElapsedSlots(
  savedHistory: HistorySlotEntry[],
  savedActive: ActiveSlotState | null,
  candles: Candle1m[],
  nowMs: number
): HistorySlotEntry[] {
  const currentSlotStart = getSlotStartMs(nowMs);
  const existingEndSet = new Set(savedHistory.map((h) => h.slotEndMs));
  const updatedHistory = [...savedHistory];

  if (savedActive && savedActive.slotEndMs <= currentSlotStart) {
    // Evaluate the saved active slot that has now closed
    if (!existingEndSet.has(savedActive.slotEndMs)) {
      const closePrice = findCloseForSlot(
        candles,
        savedActive.slotStartMs,
        savedActive.slotEndMs
      );
      const status = evaluateSlotOutcome(
        savedActive.currentPrediction,
        savedActive.openPrice,
        closePrice
      );
      updatedHistory.push({
        slotStartMs: savedActive.slotStartMs,
        slotEndMs: savedActive.slotEndMs,
        openPrice: savedActive.openPrice,
        closePrice,
        predictedDirection: savedActive.currentPrediction,
        status,
        evaluatedAtMs: savedActive.slotEndMs,
        whaleTrapSignal: savedActive.whaleTrapSignal,
      });
      existingEndSet.add(savedActive.slotEndMs);
    }
  }

  updatedHistory.sort((a, b) => a.slotEndMs - b.slotEndMs);
  return updatedHistory;
}
