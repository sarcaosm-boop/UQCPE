import { useCallback, useEffect, useRef, useState } from 'react';
import { BitcoinRollerWidget } from './components/BitcoinRollerWidget';
import { HistoryRecapModal } from './components/HistoryRecapModal';
import { PhysicsTelemetryBar } from './components/PhysicsTelemetryBar';
import {
  clearPersistedRollerData,
  DEFAULT_CONFIDENCE_THRESHOLD,
  evaluateSlotOutcome,
  findOpenSlotBerjalan,
  getSlotEndMs,
  getSlotStartMs,
  loadPersistedRollerData,
  ONE_MINUTE_MS,
  performInstantBackfill,
  reconcileElapsedSlots,
  savePersistedRollerData,
} from './engine/rollerState';
import {
  evaluasiSinyalPasarDinamis,
  hitungProbabilitasBerjalan,
  kunciPrediksiSebelumSlot,
} from './engine/uqcpe5m';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  createNeutralMicrostructure,
  fetchLatestCandles1m,
  fetchMarketMicrostructure,
  synthesizeNextMinuteCandle,
} from './services/binanceService';
import type {
  ActiveSlotState,
  Candle1m,
  DataSourceType,
  HistorySlotEntry,
  MarketMicrostructure,
  UqcpePhysicsParams,
} from './types/roller';

const HALF_MINUTE_MS = 30_000;

export default function App() {
  const isOnline = useOnlineStatus();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [simOffsetMs, setSimOffsetMs] = useState<number>(0);
  const [livePrice, setLivePrice] = useState<number>(0);
  const [dataSource, setDataSource] =
    useState<DataSourceType>('binance-vision');
  const [history, setHistory] = useState<HistorySlotEntry[]>([]);
  const [activeSlot, setActiveSlot] = useState<ActiveSlotState | null>(null);
  const [physics, setPhysics] = useState<UqcpePhysicsParams | null>(null);
  const [microstructure, setMicrostructure] = useState<MarketMicrostructure>(
    () => createNeutralMicrostructure()
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [isRecapOpen, setIsRecapOpen] = useState<boolean>(false);

  // Refs for atomic access inside timers & handlers
  const candlesRef = useRef<Candle1m[]>([]);
  const historyRef = useRef<HistorySlotEntry[]>([]);
  const activeSlotRef = useRef<ActiveSlotState | null>(null);
  const physicsRef = useRef<UqcpePhysicsParams | null>(null);
  const microstructureRef = useRef<MarketMicrostructure>(
    createNeutralMicrostructure()
  );
  const simOffsetMsRef = useRef<number>(0);
  const lastProcessedMinuteRef = useRef<number>(
    Math.floor(Date.now() / ONE_MINUTE_MS) * ONE_MINUTE_MS
  );
  const lastProcessedHalfMinuteRef = useRef<number>(
    Math.floor(Date.now() / HALF_MINUTE_MS) * HALF_MINUTE_MS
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

  /**
   * Mengunci slot baru menggunakan Phase 1 (kunciPrediksiSebelumSlot)
   * berdasarkan candle yang SUDAH TERTUTUP sebelum slotStartMs.
   */
  const lockNewSlot = useCallback(
    (
      allCandles: Candle1m[],
      slotStartMs: number,
      slotEndMs: number,
      openPrice: number,
      currentNowMs: number,
      micro?: MarketMicrostructure
    ): { active: ActiveSlotState; physics: UqcpePhysicsParams } => {
      const closedBeforeSlot = allCandles.filter(
        (c) => c.timestamp < slotStartMs
      );
      const locked = kunciPrediksiSebelumSlot(
        closedBeforeSlot.length > 0 ? closedBeforeSlot : allCandles,
        openPrice,
        micro
      );

      // Hitung probabilitas berjalan pada menit saat ini tanpa mengubah arah terkunci
      const running = hitungProbabilitasBerjalan(
        allCandles,
        currentNowMs,
        slotEndMs,
        openPrice,
        locked.currentSlot,
        micro
      );

      const activeBadges = evaluasiSinyalPasarDinamis(
        allCandles,
        currentNowMs,
        openPrice,
        locked.currentSlot,
        running.winProbabilityPct,
        []
      );

      return {
        active: {
          slotStartMs,
          slotEndMs,
          openPrice,
          currentPrediction: locked.currentSlot,
          next5mPrediction: locked.next5mSlot,
          next10mPrediction: locked.next10mSlot,
          initialWinProbPct: locked.initialWinProbPct,
          next5mConfidencePct: locked.next5mConfidencePct,
          next10mConfidencePct: locked.next10mConfidencePct,
          winProbabilityPct: running.winProbabilityPct,
          lossProbabilityPct: running.lossProbabilityPct,
          isQualifiedSignal:
            locked.initialWinProbPct >= DEFAULT_CONFIDENCE_THRESHOLD,
          signalTags: activeBadges.map((b) => b.id),
          microstructureUsed: locked.microstructureUsed,
          whaleTrapSignal: locked.whaleTrapSignal,
          activeBadges,
          lastEvaluatedMinuteMs:
            Math.floor(currentNowMs / ONE_MINUTE_MS) * ONE_MINUTE_MS,
          lastUpdatedMs: currentNowMs,
        },
        physics: running.physics,
      };
    },
    []
  );

  const syncWithLiveFeed = useCallback(
    async (isInitialMount = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      try {
        const currentNowMs = Date.now();
        const [candlesSettled, microSettled] = await Promise.allSettled([
          fetchLatestCandles1m(currentNowMs),
          fetchMarketMicrostructure(),
        ]);

        const result =
          candlesSettled.status === 'fulfilled'
            ? candlesSettled.value
            : await fetchLatestCandles1m(currentNowMs);
        const freshMicro =
          microSettled.status === 'fulfilled'
            ? microSettled.value
            : createNeutralMicrostructure(currentNowMs);

        microstructureRef.current = freshMicro;
        setMicrostructure(freshMicro);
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
          workingHistory = reconcileElapsedSlots(
            workingHistory,
            currentActive,
            freshCandles,
            currentNowMs
          );
          currentActive = null;
        }

        let nextActive: ActiveSlotState;
        let nextPhysics: UqcpePhysicsParams;

        if (currentActive && currentActive.slotEndMs === slotEndMs) {
          // Migrasi otomatis state lama dari localStorage jika keyakinan awal belum tersimpan
          const needsConfidenceMigration =
            currentActive.winProbabilityPct === undefined ||
            currentActive.initialWinProbPct === undefined ||
            currentActive.next5mConfidencePct === undefined ||
            currentActive.next10mConfidencePct === undefined;

          let initialWinProbPct = currentActive.initialWinProbPct;
          let next5mConfidencePct = currentActive.next5mConfidencePct;
          let next10mConfidencePct = currentActive.next10mConfidencePct;

          if (needsConfidenceMigration) {
            const closedBeforeSlot = freshCandles.filter(
              (c) => c.timestamp < slotStartMs
            );
            const recomputedPre = kunciPrediksiSebelumSlot(
              closedBeforeSlot.length > 0 ? closedBeforeSlot : freshCandles,
              currentActive.openPrice
            );
            initialWinProbPct =
              initialWinProbPct ?? recomputedPre.initialWinProbPct;
            next5mConfidencePct =
              next5mConfidencePct ?? recomputedPre.next5mConfidencePct;
            next10mConfidencePct =
              next10mConfidencePct ?? recomputedPre.next10mConfidencePct;
          }

          // Slot masih berjalan: arah TERKUNCI tidak diubah, hanya update probabilitas live
          const running = hitungProbabilitasBerjalan(
            freshCandles,
            currentNowMs,
            slotEndMs,
            currentActive.openPrice,
            currentActive.currentPrediction,
            freshMicro
          );
          const activeBadges = evaluasiSinyalPasarDinamis(
            freshCandles,
            currentNowMs,
            currentActive.openPrice,
            currentActive.currentPrediction,
            running.winProbabilityPct,
            currentActive.activeBadges ?? []
          );
          const resolvedInitialProb = initialWinProbPct ?? 50;
          nextActive = {
            ...currentActive,
            initialWinProbPct: resolvedInitialProb,
            next5mConfidencePct: next5mConfidencePct ?? 50,
            next10mConfidencePct: next10mConfidencePct ?? 50,
            isQualifiedSignal:
              currentActive.isQualifiedSignal ??
              resolvedInitialProb >= DEFAULT_CONFIDENCE_THRESHOLD,
            signalTags:
              Array.isArray(currentActive.signalTags) &&
              currentActive.signalTags.length > 0
                ? currentActive.signalTags
                : activeBadges.map((b) => b.id),
            microstructureUsed:
              currentActive.microstructureUsed || running.microstructureUsed,
            whaleTrapSignal: currentActive.whaleTrapSignal ?? 'NONE',
            activeBadges,
            winProbabilityPct: running.winProbabilityPct,
            lossProbabilityPct: running.lossProbabilityPct,
            lastEvaluatedMinuteMs: minuteBucketMs,
            lastUpdatedMs: currentNowMs,
          };
          nextPhysics = running.physics;
        } else {
          // Slot baru dimulai: kunci arah pra-slot dari candle tertutup sebelumnya
          const openPrice = findOpenSlotBerjalan(freshCandles, slotStartMs);
          const lockedResult = lockNewSlot(
            freshCandles,
            slotStartMs,
            slotEndMs,
            openPrice,
            currentNowMs,
            freshMicro
          );
          nextActive = lockedResult.active;
          nextPhysics = lockedResult.physics;
        }

        lastProcessedMinuteRef.current = minuteBucketMs;
        lastProcessedHalfMinuteRef.current =
          Math.floor(currentNowMs / HALF_MINUTE_MS) * HALF_MINUTE_MS;
        setNowMs(currentNowMs);
        commitState(
          workingHistory,
          nextActive,
          freshCandles,
          nextPhysics,
          latestPrice,
          true
        );
      } finally {
        isFetchingRef.current = false;
        setIsLoading(false);
      }
    },
    [commitState, lockNewSlot]
  );

  // Pembaruan probabilitas tiap setengah menit (:30) tanpa mengubah arah terkunci
  const refreshHalfMinuteProbability = useCallback(
    async (effectiveNowMs: number) => {
      if (isFetchingRef.current || simOffsetMsRef.current !== 0) return;
      const currentActive = activeSlotRef.current;
      if (!currentActive || effectiveNowMs >= currentActive.slotEndMs) return;

      isFetchingRef.current = true;
      try {
        const [candlesSettled, microSettled] = await Promise.allSettled([
          fetchLatestCandles1m(effectiveNowMs),
          fetchMarketMicrostructure(),
        ]);

        if (simOffsetMsRef.current !== 0) return;
        const res =
          candlesSettled.status === 'fulfilled'
            ? candlesSettled.value
            : await fetchLatestCandles1m(effectiveNowMs);
        const freshMicro =
          microSettled.status === 'fulfilled'
            ? microSettled.value
            : microstructureRef.current;

        microstructureRef.current = freshMicro;
        setMicrostructure(freshMicro);

        const freshCandles = res.candles;
        const latestPrice =
          freshCandles[freshCandles.length - 1]?.close ?? 0;
        if (latestPrice <= 0) return;

        const running = hitungProbabilitasBerjalan(
          freshCandles,
          effectiveNowMs,
          currentActive.slotEndMs,
          currentActive.openPrice,
          currentActive.currentPrediction,
          freshMicro
        );

        const activeBadges = evaluasiSinyalPasarDinamis(
          freshCandles,
          effectiveNowMs,
          currentActive.openPrice,
          currentActive.currentPrediction,
          running.winProbabilityPct,
          currentActive.activeBadges ?? []
        );

        const nextActive: ActiveSlotState = {
          ...currentActive,
          microstructureUsed:
            currentActive.microstructureUsed || running.microstructureUsed,
          activeBadges,
          winProbabilityPct: running.winProbabilityPct,
          lossProbabilityPct: running.lossProbabilityPct,
          lastUpdatedMs: effectiveNowMs,
        };

        setDataSource(res.source);
        commitState(
          historyRef.current,
          nextActive,
          freshCandles,
          running.physics,
          latestPrice,
          true
        );
      } finally {
        isFetchingRef.current = false;
      }
    },
    [commitState]
  );

  // Initial load + instant backfill
  useEffect(() => {
    void syncWithLiveFeed(true);
  }, [syncWithLiveFeed]);

  // Real-time 1s clock watcher for exact :00 minute tick (+650ms close settle) & :30 half-minute probability tick
  useEffect(() => {
    let minuteDelayTimer: number | null = null;

    const timer = window.setInterval(() => {
      const effectiveNow = Date.now() + simOffsetMsRef.current;
      setNowMs(effectiveNow);

      const minuteBucketMs =
        Math.floor(effectiveNow / ONE_MINUTE_MS) * ONE_MINUTE_MS;
      const halfMinuteBucketMs =
        Math.floor(effectiveNow / HALF_MINUTE_MS) * HALF_MINUTE_MS;

      if (simOffsetMsRef.current === 0) {
        if (minuteBucketMs > lastProcessedMinuteRef.current) {
          lastProcessedMinuteRef.current = minuteBucketMs;
          lastProcessedHalfMinuteRef.current = halfMinuteBucketMs;
          if (minuteDelayTimer !== null) {
            window.clearTimeout(minuteDelayTimer);
          }
          // Jeda 650ms setelah pergantian menit :00 agar candle Binance 100% tertutup di server
          minuteDelayTimer = window.setTimeout(() => {
            void syncWithLiveFeed(false);
          }, 650);
        } else if (halfMinuteBucketMs > lastProcessedHalfMinuteRef.current) {
          lastProcessedHalfMinuteRef.current = halfMinuteBucketMs;
          void refreshHalfMinuteProbability(effectiveNow);
        }
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      if (minuteDelayTimer !== null) {
        window.clearTimeout(minuteDelayTimer);
      }
    };
  }, [syncWithLiveFeed, refreshHalfMinuteProbability]);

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
      let nextActive: ActiveSlotState;
      let nextPhysics: UqcpePhysicsParams;

      if (nextNowMs >= baseActive.slotEndMs) {
        // Evaluasi & tutup slot sebelumnya
        const closePrice = latestCandle.open;
        const status = evaluateSlotOutcome(
          baseActive.currentPrediction,
          baseActive.openPrice,
          closePrice
        );
        const alreadyRecorded = baseHistory.some(
          (h) => h.slotEndMs === baseActive.slotEndMs
        );
        if (!alreadyRecorded) {
          const initProb = baseActive.initialWinProbPct ?? 50;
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
              whaleTrapSignal: baseActive.whaleTrapSignal,
              initialWinProbPct: initProb,
              isQualifiedSignal:
                baseActive.isQualifiedSignal ??
                initProb >= DEFAULT_CONFIDENCE_THRESHOLD,
              signalTags:
                baseActive.signalTags ??
                (baseActive.activeBadges ?? []).map((b) => b.id),
              microstructureUsed: baseActive.microstructureUsed ?? false,
            },
          ];
        }

        // Kunci prediksi baru untuk slot berikutnya (Phase 1)
        const nextSlotStartMs = getSlotStartMs(nextNowMs);
        const nextSlotEndMs = getSlotEndMs(nextNowMs);
        const lockedResult = lockNewSlot(
          nextCandles,
          nextSlotStartMs,
          nextSlotEndMs,
          latestCandle.open,
          nextNowMs,
          microstructureRef.current
        );
        nextActive = lockedResult.active;
        nextPhysics = lockedResult.physics;
      } else {
        // Masih di dalam slot: pertahankan arah terkunci, perbarui probabilitas live (Phase 2)
        const running = hitungProbabilitasBerjalan(
          nextCandles,
          nextNowMs,
          baseActive.slotEndMs,
          baseActive.openPrice,
          baseActive.currentPrediction,
          microstructureRef.current
        );
        const activeBadges = evaluasiSinyalPasarDinamis(
          nextCandles,
          nextNowMs,
          baseActive.openPrice,
          baseActive.currentPrediction,
          running.winProbabilityPct,
          baseActive.activeBadges ?? []
        );
        nextActive = {
          ...baseActive,
          activeBadges,
          winProbabilityPct: running.winProbabilityPct,
          lossProbabilityPct: running.lossProbabilityPct,
          lastEvaluatedMinuteMs:
            Math.floor(nextNowMs / ONE_MINUTE_MS) * ONE_MINUTE_MS,
          lastUpdatedMs: nextNowMs,
        };
        nextPhysics = running.physics;
      }

      return {
        nextNowMs,
        nextCandles,
        nextHistory,
        nextActive,
        nextPhysics,
        nextLivePrice: latestCandle.close,
      };
    },
    [lockNewSlot]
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
            (targetEndMs -
              Math.floor(workingNow / ONE_MINUTE_MS) * ONE_MINUTE_MS) /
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
          whaleTrapSignal={activeSlot?.whaleTrapSignal ?? 'NONE'}
          microstructure={microstructure}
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
