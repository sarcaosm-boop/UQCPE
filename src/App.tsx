import { useCallback, useEffect, useRef, useState } from 'react';
import { BitcoinRollerWidget } from './components/BitcoinRollerWidget';
import { HistoryRecapModal } from './components/HistoryRecapModal';
import { PhysicsTelemetryBar } from './components/PhysicsTelemetryBar';
import {
  clearPersistedRollerData,
  evaluateSlotOutcome,
  findCloseForSlot,
  findOpenSlotBerjalan,
  FIVE_MINUTES_MS,
  getSlotEndMs,
  getSlotStartMs,
  loadPersistedRollerData,
  ONE_MINUTE_MS,
  performInstantBackfill,
  reconcileElapsedSlots,
  savePersistedRollerData,
} from './engine/rollerState';
import { hitungPrediksi } from './engine/uqcpe5m';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  fetchLatestCandles1m,
  synthesizeNextMinuteCandle,
} from './services/binanceService';
import type {
  ActiveSlotState,
  Candle1m,
  DataSourceType,
  HistorySlotEntry,
  UqcpePhysicsParams,
} from './types/roller';

export default function App() {
  const isOnline = useOnlineStatus();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [simOffsetMs, setSimOffsetMs] = useState<number>(0);
  const [livePrice, setLivePrice] = useState<number>(0);
  const [dataSource, setDataSource] = useState<DataSourceType>('binance-vision');
  const [history, setHistory] = useState<HistorySlotEntry[]>([]);
  const [activeSlot, setActiveSlot] = useState<ActiveSlotState | null>(null);
  const [physics, setPhysics] = useState<UqcpePhysicsParams | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [isRecapOpen, setIsRecapOpen] = useState<boolean>(false);

  // Refs for atomic access inside timers & handlers
  const candlesRef = useRef<Candle1m[]>([]);
  const historyRef = useRef<HistorySlotEntry[]>([]);
  const activeSlotRef = useRef<ActiveSlotState | null>(null);
  const physicsRef = useRef<UqcpePhysicsParams | null>(null);
  const simOffsetMsRef = useRef<number>(0);
  const lastProcessedMinuteRef = useRef<number>(
    Math.floor(Date.now() / ONE_MINUTE_MS) * ONE_MINUTE_MS
  );
  const isFetchingRef = useRef<boolean>(false);

  const commitState = useCallback(
    (
      nextHistory: HistorySlotEntry[],
      nextActive: ActiveSlotState,
      nextCandles: Candle1m[],
      nextPhysics: UqcpePhysicsParams,
      nextLivePrice: number,
      persist = true
    ) => {
      historyRef.current = nextHistory;
      activeSlotRef.current = nextActive;
      candlesRef.current = nextCandles;
      physicsRef.current = nextPhysics;

      setHistory(nextHistory);
      setActiveSlot(nextActive);
      setPhysics(nextPhysics);
      setLivePrice(nextLivePrice);

      if (persist) {
        savePersistedRollerData({
          version: 1,
          history: nextHistory,
          activeSlot: nextActive,
        });
      }
    },
    []
  );

  const syncWithLiveFeed = useCallback(
    async (isInitialMount = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      try {
        const currentNowMs = Date.now();
        const result = await fetchLatestCandles1m(currentNowMs);
        setDataSource(result.source);

        const freshCandles = result.candles;
        const latestPrice =
          freshCandles[freshCandles.length - 1]?.close ?? 0;

        const slotStartMs = getSlotStartMs(currentNowMs);
        const slotEndMs = getSlotEndMs(currentNowMs);
        const minuteBucketMs =
          Math.floor(currentNowMs / ONE_MINUTE_MS) * ONE_MINUTE_MS;

        let workingHistory = historyRef.current;
        let currentActive = activeSlotRef.current;

        if (isInitialMount) {
          const persisted = loadPersistedRollerData();
          if (!persisted) {
            // Instant Backfill: 3 slot kelipatan 5 menit sebelumnya
            workingHistory = performInstantBackfill(freshCandles, currentNowMs);
            currentActive = null;
          } else {
            workingHistory = reconcileElapsedSlots(
              persisted.history,
              persisted.activeSlot,
              freshCandles,
              currentNowMs
            );
            currentActive = persisted.activeSlot;
          }
        } else if (currentActive && currentActive.slotEndMs <= slotStartMs) {
          // 5-minute slot closed in real time
          workingHistory = reconcileElapsedSlots(
            workingHistory,
            currentActive,
            freshCandles,
            currentNowMs
          );
          currentActive = null;
        }

        const openPrice =
          currentActive && currentActive.slotEndMs === slotEndMs
            ? currentActive.openPrice
            : findOpenSlotBerjalan(freshCandles, slotStartMs);

        const pred = hitungPrediksi(freshCandles, currentNowMs, openPrice);

        const nextActive: ActiveSlotState = {
          slotStartMs,
          slotEndMs,
          openPrice,
          currentPrediction: pred.currentSlot,
          next5mPrediction: pred.next5mSlot,
          next10mPrediction: pred.next10mSlot,
          lastEvaluatedMinuteMs: minuteBucketMs,
        };

        lastProcessedMinuteRef.current = minuteBucketMs;
        setNowMs(currentNowMs);
        commitState(
          workingHistory,
          nextActive,
          freshCandles,
          pred.physics,
          latestPrice,
          true
        );
      } finally {
        isFetchingRef.current = false;
        setIsLoading(false);
      }
    },
    [commitState]
  );

  // Initial load + backfill
  useEffect(() => {
    void syncWithLiveFeed(true);
  }, [syncWithLiveFeed]);

  // Real-time 1s clock watcher for exact :00 minute tick & 5m roller shift + 15s live price refresh
  useEffect(() => {
    let priceTickCounter = 0;

    const timer = window.setInterval(() => {
      const effectiveNow = Date.now() + simOffsetMsRef.current;
      const minuteBucketMs =
        Math.floor(effectiveNow / ONE_MINUTE_MS) * ONE_MINUTE_MS;

      if (simOffsetMsRef.current === 0) {
        if (minuteBucketMs > lastProcessedMinuteRef.current) {
          lastProcessedMinuteRef.current = minuteBucketMs;
          priceTickCounter = 0;
          void syncWithLiveFeed(false);
        } else {
          priceTickCounter += 1;
          // Refresh live BTC/USDT price every 15s between :00 ticks
          if (priceTickCounter >= 15 && !isFetchingRef.current) {
            priceTickCounter = 0;
            void fetchLatestCandles1m(effectiveNow).then((res) => {
              if (simOffsetMsRef.current !== 0) return;
              const latest = res.candles[res.candles.length - 1]?.close;
              if (latest && latest > 0) {
                setLivePrice(latest);
                setDataSource(res.source);
                candlesRef.current = res.candles;
              }
            });
          }
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [syncWithLiveFeed]);

  // Step forward 1 simulated minute
  const stepSimulatedMinute = useCallback(
    (
      baseCandles: Candle1m[],
      baseHistory: HistorySlotEntry[],
      baseActive: ActiveSlotState,
      baseNowMs: number,
      vDriftHint: number
    ) => {
      const nextNowMs = baseNowMs + ONE_MINUTE_MS;
      const nextCandles = synthesizeNextMinuteCandle(
        baseCandles,
        nextNowMs,
        vDriftHint
      );
      const latestCandle = nextCandles[nextCandles.length - 1];

      let nextHistory = baseHistory;
      let nextSlotStartMs = baseActive.slotStartMs;
      let nextSlotEndMs = baseActive.slotEndMs;
      let nextOpenPrice = baseActive.openPrice;

      // Did we cross a 5-minute boundary?
      if (nextNowMs >= baseActive.slotEndMs) {
        const closePrice = latestCandle.open; // Close of previous 5m slot = open of new slot minute
        const status = evaluateSlotOutcome(
          baseActive.currentPrediction,
          baseActive.openPrice,
          closePrice
        );
        const alreadyRecorded = baseHistory.some(
          (h) => h.slotEndMs === baseActive.slotEndMs
        );
        if (!alreadyRecorded) {
          nextHistory = [
            ...baseHistory,
            {
              slotStartMs: baseActive.slotStartMs,
              slotEndMs: baseActive.slotEndMs,
              openPrice: baseActive.openPrice,
              closePrice,
              predictedDirection: baseActive.currentPrediction,
              status,
              evaluatedAtMs: baseActive.slotEndMs,
            },
          ];
        }
        nextSlotStartMs = getSlotStartMs(nextNowMs);
        nextSlotEndMs = getSlotEndMs(nextNowMs);
        nextOpenPrice = latestCandle.open;
      }

      const pred = hitungPrediksi(nextCandles, nextNowMs, nextOpenPrice);
      const nextActive: ActiveSlotState = {
        slotStartMs: nextSlotStartMs,
        slotEndMs: nextSlotEndMs,
        openPrice: nextOpenPrice,
        currentPrediction: pred.currentSlot,
        next5mPrediction: pred.next5mSlot,
        next10mPrediction: pred.next10mSlot,
        lastEvaluatedMinuteMs:
          Math.floor(nextNowMs / ONE_MINUTE_MS) * ONE_MINUTE_MS,
      };

      return {
        nextNowMs,
        nextCandles,
        nextHistory,
        nextActive,
        nextPhysics: pred.physics,
        nextLivePrice: latestCandle.close,
      };
    },
    []
  );

  const handleSimulatePlus1m = () => {
    const currentActive = activeSlotRef.current;
    if (!currentActive || candlesRef.current.length === 0) return;

    setIsSimulating(true);
    try {
      const currentEffectiveNow = Date.now() + simOffsetMsRef.current;
      const stepped = stepSimulatedMinute(
        candlesRef.current,
        historyRef.current,
        currentActive,
        currentEffectiveNow,
        physicsRef.current?.v_drift ?? 0
      );

      const nextOffset = simOffsetMsRef.current + ONE_MINUTE_MS;
      simOffsetMsRef.current = nextOffset;
      setSimOffsetMs(nextOffset);
      setNowMs(stepped.nextNowMs);

      commitState(
        stepped.nextHistory,
        stepped.nextActive,
        stepped.nextCandles,
        stepped.nextPhysics,
        stepped.nextLivePrice,
        true
      );
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSimulateClose5m = () => {
    const currentActive = activeSlotRef.current;
    if (!currentActive || candlesRef.current.length === 0) return;

    setIsSimulating(true);
    try {
      let workingNow = Date.now() + simOffsetMsRef.current;
      let workingCandles = candlesRef.current;
      let workingHistory = historyRef.current;
      let workingActive = currentActive;
      let workingPhysics = physicsRef.current;
      let workingPrice = livePrice;
      let addedOffset = 0;

      const targetEndMs = currentActive.slotEndMs;
      const stepsNeeded = Math.max(
        1,
        Math.min(
          5,
          Math.ceil(
            (targetEndMs - Math.floor(workingNow / ONE_MINUTE_MS) * ONE_MINUTE_MS) /
              ONE_MINUTE_MS
          )
        )
      );

      for (let i = 0; i < stepsNeeded; i++) {
        const res = stepSimulatedMinute(
          workingCandles,
          workingHistory,
          workingActive,
          workingNow,
          workingPhysics?.v_drift ?? 0
        );
        workingNow = res.nextNowMs;
        workingCandles = res.nextCandles;
        workingHistory = res.nextHistory;
        workingActive = res.nextActive;
        workingPhysics = res.nextPhysics;
        workingPrice = res.nextLivePrice;
        addedOffset += ONE_MINUTE_MS;
      }

      simOffsetMsRef.current += addedOffset;
      setSimOffsetMs(simOffsetMsRef.current);
      setNowMs(workingNow);

      if (workingPhysics) {
        commitState(
          workingHistory,
          workingActive,
          workingCandles,
          workingPhysics,
          workingPrice,
          true
        );
      }
    } finally {
      setIsSimulating(false);
    }
  };

  const handleResetToLive = () => {
    simOffsetMsRef.current = 0;
    setSimOffsetMs(0);
    setIsLoading(true);
    void syncWithLiveFeed(false);
  };

  const handleResetHistory = () => {
    clearPersistedRollerData();
    const currentActive = activeSlotRef.current;
    if (currentActive && physicsRef.current) {
      commitState(
        [],
        currentActive,
        candlesRef.current,
        physicsRef.current,
        livePrice,
        true
      );
    } else {
      historyRef.current = [];
      setHistory([]);
    }
  };

  return (
    <main className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-x-hidden bg-[#0D1117] px-4 py-6">
      {/* Ambient dark backdrop glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(247,147,26,0.08),transparent_55%),radial-gradient(ellipse_at_bottom,rgba(88,166,255,0.06),transparent_60%)]"
      />

      <div className="relative z-10 flex w-full flex-col items-center">
        <BitcoinRollerWidget
          nowMs={nowMs}
          livePrice={livePrice}
          isLoading={isLoading}
          history={history}
          activeSlot={activeSlot}
          onOpenRecap={() => setIsRecapOpen(true)}
        />

        <PhysicsTelemetryBar
          physics={physics}
          dataSource={dataSource}
          simOffsetMinutes={Math.round(simOffsetMs / ONE_MINUTE_MS)}
          isSimulating={isSimulating}
          onSimulatePlus1m={handleSimulatePlus1m}
          onSimulateClose5m={handleSimulateClose5m}
          onResetToLive={handleResetToLive}
        />
      </div>

      {/* Offline Status Toast */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl border border-[#D29922]/50 bg-[#161B22]/95 px-3 py-2 text-xs font-semibold text-[#D29922] shadow-lg backdrop-blur-md"
        >
          <span
            className="h-2 w-2 rounded-full bg-[#D29922] animate-live-dot"
            aria-hidden="true"
          />
          Mode Offline — Generator Brownian aktif
        </div>
      )}

      <HistoryRecapModal
        isOpen={isRecapOpen}
        onClose={() => setIsRecapOpen(false)}
        history={history}
        nowMs={nowMs}
        onResetHistory={handleResetHistory}
      />
    </main>
  );
}
