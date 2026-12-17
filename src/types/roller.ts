export type ArahPrediksi = 'UP' | 'DOWN';
export type Direction = ArahPrediksi;

export type SlotOutcome = 'BENAR' | 'SALAH' | 'SERI';

export type WhaleTrapSignal =
  | 'NONE'
  | 'BULL_TRAP_SHORT'
  | 'BEAR_TRAP_LONG'
  | 'ABSORPTION';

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
  winProbabilityPct: number;   // Persentase peluang BENAR (1% - 99%)
  lossProbabilityPct: number;  // Persentase peluang SALAH (100 - winProbabilityPct)
  whaleTrapSignal?: WhaleTrapSignal;
  lastEvaluatedMinuteMs: number;
  lastUpdatedMs?: number;
}

export interface PersistedRollerData {
  version: number;
  history: HistorySlotEntry[];
  activeSlot: ActiveSlotState | null;
}
