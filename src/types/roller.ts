export type Direction = 'UP' | 'DOWN';

export type SlotOutcome = 'BENAR' | 'SALAH';

export type DataSourceType = 'binance-vision' | 'binance-api' | 'offline-gbm' | 'simulation';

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
  tilt_total: number;
  expectedMoveBps: number;
  std_1m: number;
  avgRangeRatio: number;
  relVol: number;
  ofiProxy5m: number;
  ema9: number;
  ema21: number;
  vwap30: number;
  fraksiSisaSlot: number;
}

export interface PredictionResult {
  currentSlot: Direction;
  next5mSlot: Direction;
  next10mSlot: Direction;
  P_pred_current: number;
  P_pred_next5m: number;
  P_pred_next10m: number;
  hargaSekarang: number;
  openSlotBerjalan: number;
  physics: UqcpePhysicsParams;
}

export interface HistorySlotEntry {
  slotStartMs: number;
  slotEndMs: number;
  openPrice: number;
  closePrice: number;
  predictedDirection: Direction;
  status: SlotOutcome;
  evaluatedAtMs: number;
  isBackfilled?: boolean;
}

export interface ActiveSlotState {
  slotStartMs: number;
  slotEndMs: number;
  openPrice: number;
  currentPrediction: Direction;
  next5mPrediction: Direction;
  next10mPrediction: Direction;
  lastEvaluatedMinuteMs: number;
}

export interface PersistedRollerData {
  version: number;
  history: HistorySlotEntry[];
  activeSlot: ActiveSlotState | null;
}
