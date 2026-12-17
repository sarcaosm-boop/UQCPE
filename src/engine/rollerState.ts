import {
  evaluasiSinyalPasarDinamis,
  kunciPrediksiSebelumSlot,
} from '../engine/uqcpe5m';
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
export const DEFAULT_QUALIFIED_THRESHOLD = 58;
export const DEFAULT_CONFIDENCE_THRESHOLD = DEFAULT_QUALIFIED_THRESHOLD;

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

export interface AccuracyBreakdownStats {
  total: number;
  benar: number;
  salah: number;
  seri: number;
  decided: number;
  overallAccuracyPct: number;
  overallAccuracyFormatted: string;
  qualifiedTotal: number;
  qualifiedBenar: number;
  qualifiedSalah: number;
  qualifiedSeri: number;
  qualifiedDecided: number;
  qualifiedAccuracyPct: number;
  qualifiedAccuracyFormatted: string;
}

export function computeAccuracyStats(
  entries: HistorySlotEntry[],
  threshold = DEFAULT_QUALIFIED_THRESHOLD
): AccuracyBreakdownStats {
  let benar = 0;
  let salah = 0;
  let seri = 0;
  let qualifiedBenar = 0;
  let qualifiedSalah = 0;
  let qualifiedSeri = 0;
  let qualifiedTotal = 0;

  for (const e of entries) {
    if (e.status === 'BENAR') benar++;
    else if (e.status === 'SALAH') salah++;
    else seri++;

    const initProb = e.initialWinProbPct ?? 50;
    const isQual =
      threshold === DEFAULT_QUALIFIED_THRESHOLD
        ? e.isQualifiedSignal ?? initProb >= threshold
        : initProb >= threshold;

    if (isQual) {
      qualifiedTotal++;
      if (e.status === 'BENAR') qualifiedBenar++;
      else if (e.status === 'SALAH') qualifiedSalah++;
      else qualifiedSeri++;
    }
  }

  const decided = benar + salah;
  const overallAccuracyPct =
    decided > 0 ? Math.round((benar / decided) * 100) : 0;
  const overallAccuracyFormatted =
    decided > 0 ? ((benar / decided) * 100).toFixed(1) : '0.0';

  const qualifiedDecided = qualifiedBenar + qualifiedSalah;
  const qualifiedAccuracyPct =
    qualifiedDecided > 0
      ? Math.round((qualifiedBenar / qualifiedDecided) * 100)
      : 0;
  const qualifiedAccuracyFormatted =
    qualifiedDecided > 0
      ? ((qualifiedBenar / qualifiedDecided) * 100).toFixed(1)
      : '0.0';

  return {
    total: entries.length,
    benar,
    salah,
    seri,
    decided,
    overallAccuracyPct,
    overallAccuracyFormatted,
    qualifiedTotal,
    qualifiedBenar,
    qualifiedSalah,
    qualifiedSeri,
    qualifiedDecided,
    qualifiedAccuracyPct,
    qualifiedAccuracyFormatted,
  };
}

export interface AuditRowStat {
  key: string;
  label: string;
  total: number;
  benar: number;
  salah: number;
  seri: number;
  decided: number;
  accuracyPct: number;
  accuracyFormatted: string;
}

export const AUDIT_SIGNAL_META: Array<{ id: string; label: string }> = [
  { id: 'BULL_TRAP', label: '⚠️ Bull Trap' },
  { id: 'BEAR_TRAP', label: '🐋 Bear Trap' },
  { id: 'WHALE_ABSORPTION', label: '🛡️ Whale Absorption' },
  { id: 'REVERSAL_UP', label: '🔄 Reversal Up' },
  { id: 'REVERSAL_DOWN', label: '🔄 Reversal Down' },
  { id: 'BULL_MOMENTUM', label: '🚀 Bull Momentum' },
  { id: 'BEAR_MOMENTUM', label: '🔻 Bear Momentum' },
];

function summarizeSubset(
  key: string,
  label: string,
  subset: HistorySlotEntry[]
): AuditRowStat {
  let benar = 0;
  let salah = 0;
  let seri = 0;
  for (const e of subset) {
    if (e.status === 'BENAR') benar++;
    else if (e.status === 'SALAH') salah++;
    else seri++;
  }
  const decided = benar + salah;
  return {
    key,
    label,
    total: subset.length,
    benar,
    salah,
    seri,
    decided,
    accuracyPct: decided > 0 ? Math.round((benar / decided) * 100) : 0,
    accuracyFormatted:
      decided > 0 ? ((benar / decided) * 100).toFixed(1) : '0.0',
  };
}

function getEffectiveSignalTags(entry: HistorySlotEntry): string[] {
  if (Array.isArray(entry.signalTags) && entry.signalTags.length > 0) {
    return entry.signalTags;
  }
  if (entry.whaleTrapSignal === 'BULL_TRAP_SHORT') return ['BULL_TRAP'];
  if (entry.whaleTrapSignal === 'BEAR_TRAP_LONG') return ['BEAR_TRAP'];
  if (entry.whaleTrapSignal === 'ABSORPTION') return ['WHALE_ABSORPTION'];
  return [];
}

export function computeAuditBreakdown(entries: HistorySlotEntry[]): {
  tiers: AuditRowStat[];
  signals: AuditRowStat[];
} {
  const tierDefs = [
    { key: '50-54', label: '50–54% (Zona Hening)', min: 0, max: 54 },
    { key: '55-59', label: '55–59% (Menengah)', min: 55, max: 59 },
    { key: '60+', label: '≥60% (Keyakinan Tinggi)', min: 60, max: 100 },
  ];

  const tiers = tierDefs.map((t) =>
    summarizeSubset(
      t.key,
      t.label,
      entries.filter((e) => {
        const p = e.initialWinProbPct ?? 50;
        return p >= t.min && p <= t.max;
      })
    )
  );

  const signals = AUDIT_SIGNAL_META.map((s) =>
    summarizeSubset(
      s.id,
      s.label,
      entries.filter((e) => getEffectiveSignalTags(e).includes(s.id))
    )
  );

  return { tiers, signals };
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

export function findOpenSlotBerjalan(
  candles: Candle1m[],
  slotStartMs: number
): number {
  if (candles.length === 0) return 0;
  for (let i = 0; i < candles.length; i++) {
    if (candles[i].timestamp >= slotStartMs) {
      return candles[i].open;
    }
  }
  return candles[candles.length - 1].close;
}

export function findCloseForSlot(
  candles: Candle1m[],
  slotStartMs: number,
  slotEndMs: number
): number {
  const inside = candles.filter(
    (c) => c.timestamp >= slotStartMs && c.timestamp < slotEndMs
  );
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

    const inputCandles =
      candlesSebelumSlot.length > 0
        ? candlesSebelumSlot
        : candles.slice(0, 15);
    const locked = kunciPrediksiSebelumSlot(inputCandles, openPrice);
    const preBadges = evaluasiSinyalPasarDinamis(
      inputCandles,
      slotStartMs,
      openPrice,
      locked.currentSlot,
      locked.initialWinProbPct,
      []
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
      initialWinProbPct: locked.initialWinProbPct,
      isQualifiedSignal:
        locked.initialWinProbPct >= DEFAULT_QUALIFIED_THRESHOLD,
      signalTags: preBadges.map((b) => b.id),
      microstructureUsed: false,
    });
  }

  return backfilled;
}

function normalizeHistoryEntry(entry: HistorySlotEntry): HistorySlotEntry {
  const initialWinProbPct = entry.initialWinProbPct ?? 50;
  const isQualifiedSignal =
    entry.isQualifiedSignal ?? initialWinProbPct >= DEFAULT_QUALIFIED_THRESHOLD;
  const signalTags = Array.isArray(entry.signalTags)
    ? entry.signalTags
    : getEffectiveSignalTags(entry);

  return {
    ...entry,
    initialWinProbPct,
    isQualifiedSignal,
    signalTags,
    microstructureUsed: entry.microstructureUsed ?? false,
  };
}

export function loadPersistedRollerData(): PersistedRollerData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedRollerData;
    if (!parsed || !Array.isArray(parsed.history)) return null;

    const normalizedHistory = parsed.history.map(normalizeHistoryEntry);
    let normalizedActive = parsed.activeSlot;
    if (normalizedActive) {
      const initProb = normalizedActive.initialWinProbPct ?? 50;
      normalizedActive = {
        ...normalizedActive,
        initialWinProbPct: initProb,
        isQualifiedSignal:
          normalizedActive.isQualifiedSignal ??
          initProb >= DEFAULT_QUALIFIED_THRESHOLD,
        signalTags: Array.isArray(normalizedActive.signalTags)
          ? normalizedActive.signalTags
          : (normalizedActive.activeBadges ?? []).map((b) => b.id),
        microstructureUsed: normalizedActive.microstructureUsed ?? false,
        activeBadges: Array.isArray(normalizedActive.activeBadges)
          ? normalizedActive.activeBadges
          : [],
        lastUpdatedMs: normalizedActive.lastUpdatedMs ?? Date.now(),
      };
    }

    return {
      version: parsed.version ?? 1,
      history: normalizedHistory,
      activeSlot: normalizedActive,
    };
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
  const updatedHistory = savedHistory.map(normalizeHistoryEntry);

  if (savedActive && savedActive.slotEndMs <= currentSlotStart) {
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
      const initProb =
        savedActive.initialWinProbPct ?? savedActive.winProbabilityPct ?? 50;
      const tags =
        Array.isArray(savedActive.signalTags) &&
        savedActive.signalTags.length > 0
          ? savedActive.signalTags
          : (savedActive.activeBadges ?? []).map((b) => b.id);

      updatedHistory.push({
        slotStartMs: savedActive.slotStartMs,
        slotEndMs: savedActive.slotEndMs,
        openPrice: savedActive.openPrice,
        closePrice,
        predictedDirection: savedActive.currentPrediction,
        status,
        evaluatedAtMs: savedActive.slotEndMs,
        whaleTrapSignal: savedActive.whaleTrapSignal,
        initialWinProbPct: initProb,
        isQualifiedSignal:
          savedActive.isQualifiedSignal ??
          initProb >= DEFAULT_QUALIFIED_THRESHOLD,
        signalTags: tags,
        microstructureUsed: savedActive.microstructureUsed ?? false,
      });
      existingEndSet.add(savedActive.slotEndMs);
    }
  }

  updatedHistory.sort((a, b) => a.slotEndMs - b.slotEndMs);
  return updatedHistory;
}
