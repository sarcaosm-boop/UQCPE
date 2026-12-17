export type ArahPrediksi = 'UP' | 'DOWN';
export type Direction = ArahPrediksi;

export type SlotOutcome = 'BENAR' | 'SALAH' | 'SERI';

export type WhaleTrapSignal =
  | 'NONE'
  | 'BULL_TRAP_SHORT'
  | 'BEAR_TRAP_LONG'
  | 'ABSORPTION';

export type MarketBadgeId =
  | 'BULL_TRAP'
  | 'BEAR_TRAP'
  | 'WHALE_ABSORPTION'
  | 'VAR_SUPPORT'
  | 'REVERSAL_UP'
  | 'REVERSAL_DOWN'
  | 'BULL_MOMENTUM'
  | 'BEAR_MOMENTUM'
  | 'VOLATILITY_SQUEEZE'
  | 'VWAP_MAGNET';

export interface ActiveMarketBadge {
  id: MarketBadgeId;
  label: string;
  tone: 'bullish' | 'bearish' | 'warning' | 'neutral';
  probabilityPct?: number;
  invalidationPrice?: number;
  expiresAtMs?: number;
}

export interface MarketMicrostructure {
  obi20: number;
  takerBuySellRatio: number;
  takerImbalance: number;
  oiDeltaPct: number;
  bidWallLogDist: number;
  askWallLogDist: number;
  bidWallStrength: number;
  askWallStrength: number;
  depthConnected: boolean;
  futuresConnected: boolean;
  fetchedAtMs: number;
}

export type DataSourceType =
  | 'binance-vision'
  | 'binance-api'
  | 'offline-gbm'
  | 'simulation';

export interface Candle1m {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface UqcpePhysicsParams {
  hbar_5m: number;
  v_drift: number;
  tilt: number;
  expectedMoveBps: number;
}

export interface HistorySlotEntry {
  slotStartMs: number;
  slotEndMs: number;
  openPrice: number;
  closePrice: number;
  predictedDirection: ArahPrediksi;
  status: SlotOutcome;
  evaluatedAtMs: number;
  isBackfilled?: boolean;
  whaleTrapSignal?: WhaleTrapSignal;
  initialWinProbPct: number;
  isQualifiedSignal: boolean;
  signalTags: string[];
  microstructureUsed: boolean;
}

export interface ActiveSlotState {
  slotStartMs: number;
  slotEndMs: number;
  openPrice: number;
  currentPrediction: ArahPrediksi;
  next5mPrediction: ArahPrediksi;
  next10mPrediction: ArahPrediksi;
  initialWinProbPct: number;
  next5mConfidencePct: number;
  next10mConfidencePct: number;
  winProbabilityPct: number; // Persentase peluang BENAR (1% - 99%)
  lossProbabilityPct: number; // Persentase peluang SALAH (100 - winProbabilityPct)
  isQualifiedSignal: boolean;
  signalTags: string[];
  microstructureUsed: boolean;
  whaleTrapSignal?: WhaleTrapSignal;
  activeBadges: ActiveMarketBadge[];
  lastEvaluatedMinuteMs: number;
  lastUpdatedMs: number;
}

export interface PersistedRollerData {
  version: number;
  history: HistorySlotEntry[];
  activeSlot: ActiveSlotState | null;
}
