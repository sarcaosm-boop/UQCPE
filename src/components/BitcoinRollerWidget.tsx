import React from 'react';
import {
  computeAccuracyStats,
  FIVE_MINUTES_MS,
  formatIndonesianDateUpper,
  formatRemainingMMSS,
  formatSlotHHMM,
  formatUSD,
} from '../engine/rollerState';
import type {
  ActiveMarketBadge,
  ActiveSlotState,
  HistorySlotEntry,
} from '../types/roller';
import { DirectionIndicator } from './DirectionIndicator';

interface BitcoinRollerWidgetProps {
  nowMs: number;
  livePrice: number;
  isLoading: boolean;
  history: HistorySlotEntry[];
  activeSlot: ActiveSlotState | null;
  onOpenRecap: () => void;
}

export const BitcoinRollerWidget: React.FC<BitcoinRollerWidgetProps> = ({
  nowMs,
  livePrice,
  isLoading,
  history,
  activeSlot,
  onOpenRecap,
}) => {
  const dateLabel = formatIndonesianDateUpper(nowMs);
  const currentRunningHHMM = formatSlotHHMM(nowMs);

  const recentThree = history.slice(-3);
  const paddedHistory: (HistorySlotEntry | null)[] =
    recentThree.length < 3
      ? [...Array(3 - recentThree.length).fill(null), ...recentThree]
      : recentThree;

  const {
    benar,
    salah,
    seri,
    overallAccuracyPct,
    qualifiedDecided,
    qualifiedAccuracyPct,
  } = computeAccuracyStats(history);

  const currentSlotEndMs = activeSlot
    ? activeSlot.slotEndMs
    : Math.floor(nowMs / FIVE_MINUTES_MS) * FIVE_MINUTES_MS + FIVE_MINUTES_MS;

  const currentTargetHHMM = formatSlotHHMM(currentSlotEndMs);
  const next5mTargetHHMM = formatSlotHHMM(currentSlotEndMs + FIVE_MINUTES_MS);
  const next10mTargetHHMM = formatSlotHHMM(
    currentSlotEndMs + 2 * FIVE_MINUTES_MS
  );
  const remainingMMSS = formatRemainingMMSS(currentSlotEndMs, nowMs);

  // Price difference vs active slot Open
  const openPrice = activeSlot?.openPrice ?? 0;
  const hasPriceDelta = openPrice > 0 && livePrice > 0;
  const priceDiff = hasPriceDelta ? livePrice - openPrice : 0;
  const pctDiff = hasPriceDelta ? (priceDiff / openPrice) * 100 : 0;
  const absDiffFormatted = Math.abs(priceDiff).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  let deltaText = 'Menunggu harga pembukaan...';
  let deltaClass = 'text-[#8B949E]';
  if (hasPriceDelta) {
    if (priceDiff > 0) {
      deltaText = `+$${absDiffFormatted} (+${pctDiff.toFixed(2)}%) di atas Open`;
      deltaClass = 'text-[#3FB950]';
    } else if (priceDiff < 0) {
      deltaText = `-$${absDiffFormatted} (${pctDiff.toFixed(2)}%) di bawah Open`;
      deltaClass = 'text-[#F85149]';
    } else {
      deltaText = '$0.00 (0.00%) sama dengan Open';
      deltaClass = 'text-[#8B949E]';
    }
  }

  const winProb = activeSlot?.winProbabilityPct ?? 50;
  const lossProb = activeSlot?.lossProbabilityPct ?? 100 - winProb;
  const initialProb = activeSlot?.initialWinProbPct ?? winProb;
  const isQuietZone = Boolean(activeSlot && initialProb < 58);
  const visibleBadges = (activeSlot?.activeBadges ?? []).slice(0, 2);

  const getBadgeToneClass = (tone: ActiveMarketBadge['tone']): string => {
    switch (tone) {
      case 'bullish':
        return 'border-[#3FB950]/45 bg-[#3FB950]/12 text-[#3FB950]';
      case 'bearish':
        return 'border-[#F85149]/45 bg-[#F85149]/12 text-[#F85149]';
      case 'warning':
        return 'border-[#F7931A]/45 bg-[#F7931A]/12 text-[#F7931A]';
      case 'neutral':
      default:
        return 'border-[#58A6FF]/40 bg-[#58A6FF]/10 text-[#58A6FF]';
    }
  };

  return (
    <section
      aria-label="Bitcoin 5-Minute Roller Widget"
      className="w-full max-w-[440px] rounded-[24px] border border-[#30363D] bg-[#161B22]/90 p-5 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-xl"
    >
      {/* 1. HEADER WIDGET */}
      <header className="flex items-start justify-between gap-3 border-b border-[#30363D]/80 pb-4">
        <div className="min-w-0">
          <h1 className="text-[17px] font-extrabold tracking-tight text-[#F0F6FC] leading-snug">
            {dateLabel}
          </h1>
          <p className="mt-0.5 text-[11px] font-medium text-[#8B949E]">
            Tanggal, Bulan, Tahun
          </p>
        </div>

        <div className="flex flex-col items-end shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-extrabold tracking-wider text-[#F0F6FC]">
              BITCOIN
            </span>
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F7931A] text-white shadow-[0_0_10px_rgba(247,147,26,0.35)]"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
                <path d="M14.7 11.4c.8-.5 1.3-1.3 1.1-2.5-.2-1.5-1.4-2.1-3.1-2.3V4.8h-1.2v1.8h-.9V4.8H9.4v1.8H7v1.3h.9c.5 0 .7.2.7.5v7.1c0 .3-.2.5-.6.5H7v1.4h2.4v1.8h1.2v-1.8h.9v1.8h1.2v-1.8c2.2-.1 3.6-.8 3.9-2.8.2-1.4-.4-2.3-1.9-2.7zm-4.1-3.5h1.5c1 0 1.7.4 1.7 1.3 0 1-.8 1.4-1.8 1.4h-1.4V7.9zm1.7 7.9h-1.7v-3.1h1.7c1.2 0 2 .4 2 1.5s-.8 1.6-2 1.6z" />
              </svg>
            </span>
          </div>

          <div className="mt-0.5 font-mono-tabular text-sm font-bold text-[#F7931A]">
            {isLoading && livePrice <= 0 ? 'Memuat...' : formatUSD(livePrice)}
          </div>

          <span className="mt-1 inline-flex items-center rounded-full border border-[#30363D] bg-[#0D1117]/80 px-2.5 py-0.5 text-[10px] font-medium text-[#8B949E] whitespace-nowrap">
            Live 30s Tick • Kelipatan 5 Menit
          </span>
        </div>
      </header>

      {/* 2. HEADER KOLOM TABEL */}
      <div className="mt-3.5 grid grid-cols-[1.15fr_0.9fr_1.15fr] items-center px-2.5 pb-1.5 text-[10px] font-bold tracking-wider text-[#8B949E] uppercase">
        <span>JAM</span>
        <span className="col-span-2 text-right">PREDIKSI (UP / DOWN)</span>
      </div>

      {/* 3. ZONA 1 — RIWAYAT / HISTORY (3 BARIS TERATAS) */}
      <div className="mt-1">
        <div className="px-2.5 pb-1 text-[9.5px] font-semibold tracking-widest text-[#6E7681] uppercase">
          RIWAYAT / HISTORY
        </div>
        <div className="divide-y divide-[#30363D]/50 rounded-2xl border border-[#30363D]/60 bg-[#0D1117]/40">
          {paddedHistory.map((item, idx) => {
            if (!item) {
              return (
                <div
                  key={`empty-${idx}`}
                  className="grid grid-cols-[1.15fr_0.9fr_1.15fr] items-center px-3 py-2.5 text-xs"
                >
                  <span className="font-mono-tabular text-sm font-semibold text-[#484F58]">
                    --:--
                  </span>
                  <div className="flex justify-center">
                    <DirectionIndicator direction={null} />
                  </div>
                  <div className="flex justify-end">
                    <span className="inline-flex items-center rounded-full border border-[#30363D]/70 bg-[#21262D]/50 px-2.5 py-0.5 text-[10px] font-semibold text-[#6E7681]">
                      KOSONG
                    </span>
                  </div>
                </div>
              );
            }

            const badgeStyle =
              item.status === 'BENAR'
                ? 'border-[#3FB950]/55 bg-[#3FB950]/12 text-[#3FB950]'
                : item.status === 'SALAH'
                ? 'border-[#F85149]/55 bg-[#F85149]/12 text-[#F85149]'
                : 'border-[#8B949E]/50 bg-[#8B949E]/12 text-[#C9D1D9]';

            return (
              <div
                key={item.slotEndMs}
                className="grid grid-cols-[1.15fr_0.9fr_1.15fr] items-center px-3 py-2.5 transition-colors duration-200"
              >
                <div className="min-w-0">
                  <div className="font-mono-tabular text-sm font-bold text-[#C9D1D9]">
                    {formatSlotHHMM(item.slotEndMs)}
                  </div>
                  <div className="font-mono-tabular text-[10px] text-[#6E7681] truncate">
                    {formatUSD(item.closePrice)}
                  </div>
                </div>

                <div className="flex justify-center">
                  <DirectionIndicator direction={item.predictedDirection} />
                </div>

                <div className="flex justify-end">
                  <span
                    className={`inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wide whitespace-nowrap ${badgeStyle}`}
                  >
                    {item.status}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. ZONA 2 — SEDANG BERJALAN / CURRENT (1 BARIS TENGAH AKTIF) */}
      <div className="mt-3">
        <div className="flex items-center justify-between px-2.5 pb-1">
          <span className="text-[9.5px] font-semibold tracking-widest text-[#D29922] uppercase">
            SEDANG BERJALAN / CURRENT
          </span>
          <span className="font-mono-tabular text-[10px] font-semibold text-[#D29922]">
            Sisa {remainingMMSS}
          </span>
        </div>

        <div className="rounded-2xl border-[1.5px] border-[#D29922] bg-[#1F2630] px-3 py-3 shadow-[0_0_24px_rgba(210,153,34,0.16)] transition-all duration-200">
          <div className="grid grid-cols-[1.1fr_1.05fr_1.05fr] items-center gap-1">
            <div className="min-w-0">
              <div className="font-mono-tabular text-[15px] font-extrabold text-[#F0F6FC]">
                {currentTargetHHMM}
              </div>
              <div className="font-mono-tabular text-[10.5px] font-medium text-[#D29922]">
                (Berjalan • {currentRunningHHMM})
              </div>
              <div className="mt-0.5 font-mono-tabular text-[10px] text-[#8B949E] truncate">
                Open: {activeSlot ? formatUSD(activeSlot.openPrice) : '--'}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center">
              <div className="flex flex-col items-center gap-1">
                <DirectionIndicator
                  direction={activeSlot?.currentPrediction ?? null}
                />
                {activeSlot && (
                  <span className="inline-flex items-center rounded-md border border-[#30363D] bg-[#0D1117]/85 px-1.5 py-0.5 font-mono-tabular text-[9.5px] font-bold tracking-wide text-[#E6EDF3] whitespace-nowrap">
                    🔒 {activeSlot.currentPrediction} • Awal {initialProb}%
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#30363D] bg-[#0D1117]/90 px-2.5 py-1 text-[9.5px] font-bold tracking-wide text-[#E6EDF3] whitespace-nowrap">
                <span
                  className="h-2 w-2 rounded-full bg-[#3FB950] animate-live-dot shrink-0"
                  aria-hidden="true"
                />
                SEDANG BERJALAN
              </span>
            </div>
          </div>

          {/* Pil Filter Zona Hening (<58%) */}
          {isQuietZone && (
            <div className="mt-2 flex items-center justify-center">
              <span className="inline-flex items-center rounded-full border border-[#8B949E]/45 bg-[#0D1117]/80 px-3 py-0.5 text-[10px] font-bold tracking-wide text-[#C9D1D9]">
                ⏸️ ZONA HENING • Sinyal Tipis (&lt;58%)
              </span>
            </div>
          )}

          {/* Perbandingan Harga Live vs Open Slot */}
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#0D1117]/55 px-2.5 py-1.5 border border-[#30363D]/60">
            <span className="text-[10px] text-[#8B949E] whitespace-nowrap">
              Posisi Harga
            </span>
            <span
              className={`font-mono-tabular text-[10.5px] font-semibold text-right truncate ${deltaClass}`}
            >
              {deltaText}
            </span>
          </div>

          {/* Progress Bar Probabilitas Dua Warna */}
          {activeSlot && (
            <div className="mt-2.5 pt-1">
              <div className="flex items-center justify-between text-[10px] font-mono-tabular font-bold">
                <span className="text-[#3FB950]">
                  PELUANG BENAR: {winProb}%
                </span>
                <span className="text-[#F85149]">SALAH: {lossProb}%</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-[#0D1117] border border-[#30363D]/50">
                <div
                  className="bg-[#3FB950] transition-all duration-300"
                  style={{ width: `${winProb}%` }}
                />
                <div
                  className="bg-[#F85149] transition-all duration-300"
                  style={{ width: `${lossProb}%` }}
                />
              </div>
            </div>
          )}

          {/* Lencana Peringatan & Rezim Pasar Dinamis (Maks. 2 Prioritas Tertinggi) */}
          <div className="mt-2.5 flex flex-col gap-1.5">
            {visibleBadges.length > 0 ? (
              visibleBadges.map((badge) => (
                <div
                  key={badge.id}
                  className={`flex items-center justify-center rounded-xl border px-2.5 py-1.5 text-[10.5px] font-semibold transition-all duration-300 ${getBadgeToneClass(badge.tone)}`}
                >
                  {badge.label}
                </div>
              ))
            ) : (
              <div className="flex items-center justify-center rounded-xl border border-[#30363D]/60 bg-[#0D1117]/45 px-2.5 py-1.5 text-[10.5px] font-semibold text-[#8B949E] transition-all duration-300">
                ✅ Kondisi Pasar Normal
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. ZONA 3 — PREDIKSI BERIKUTNYA / FUTURE (2 BARIS TERBAWAH) */}
      <div className="mt-3">
        <div className="px-2.5 pb-1 text-[9.5px] font-semibold tracking-widest text-[#6E7681] uppercase">
          PREDIKSI BERIKUTNYA / FUTURE
        </div>
        <div className="divide-y divide-[#30363D]/50 rounded-2xl border border-[#30363D]/60 bg-[#0D1117]/40">
          <div className="grid grid-cols-[0.85fr_1.45fr_0.9fr] items-center px-3 py-2.5 gap-1">
            <div>
              <div className="font-mono-tabular text-sm font-bold text-[#C9D1D9]">
                {next5mTargetHHMM}
              </div>
              <div className="text-[10px] text-[#6E7681]">+5 menit</div>
            </div>
            <div className="flex items-center justify-center gap-1 whitespace-nowrap">
              <DirectionIndicator
                direction={activeSlot?.next5mPrediction ?? null}
                muted
                hideRightArrow
              />
              {activeSlot && (
                <span className="font-mono-tabular text-[10.5px] font-semibold text-[#C9D1D9]">
                  • Keyakinan {activeSlot.next5mConfidencePct ?? 50}%
                </span>
              )}
            </div>
            <div className="flex justify-end">
              <span className="inline-flex items-center rounded-full border border-[#30363D] bg-[#21262D]/70 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#8B949E]">
                PREDIKSI
              </span>
            </div>
          </div>

          <div className="grid grid-cols-[0.85fr_1.45fr_0.9fr] items-center px-3 py-2.5 gap-1">
            <div>
              <div className="font-mono-tabular text-sm font-bold text-[#C9D1D9]">
                {next10mTargetHHMM}
              </div>
              <div className="text-[10px] text-[#6E7681]">+10 menit</div>
            </div>
            <div className="flex items-center justify-center gap-1 whitespace-nowrap">
              <DirectionIndicator
                direction={activeSlot?.next10mPrediction ?? null}
                muted
                hideRightArrow
              />
              {activeSlot && (
                <span className="font-mono-tabular text-[10.5px] font-semibold text-[#C9D1D9]">
                  • Keyakinan {activeSlot.next10mConfidencePct ?? 50}%
                </span>
              )}
            </div>
            <div className="flex justify-end">
              <span className="inline-flex items-center rounded-full border border-[#30363D] bg-[#21262D]/70 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#8B949E]">
                PREDIKSI
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 6. FOOTER WIDGET */}
      <footer className="mt-4 flex items-center justify-between gap-2.5 border-t border-[#30363D]/80 pt-3.5">
        <button
          type="button"
          onClick={onOpenRecap}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#30363D] bg-[#21262D] px-3 py-2 text-[11px] font-bold tracking-wide text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#2B313A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58A6FF] whitespace-nowrap cursor-pointer"
        >
          RIWAYAT &amp; REKAPITULASI
        </button>

        <div className="text-right min-w-0">
          <div className="font-mono-tabular text-[12px] font-extrabold text-white whitespace-nowrap">
            AKURASI SINYAL (≥58%):{' '}
            {qualifiedDecided > 0 ? `${qualifiedAccuracyPct}%` : '--%'}
          </div>
          <div className="mt-0.5 inline-flex items-center gap-1 rounded-lg border border-[#30363D]/80 bg-[#0D1117]/70 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#C9D1D9] whitespace-nowrap">
            <span>Semua Slot: {overallAccuracyPct}%</span>
            <span className="text-[#484F58]">•</span>
            <span className="text-[#3FB950]">B: {benar}</span>
            <span className="text-[#484F58]">|</span>
            <span className="text-[#F85149]">S: {salah}</span>
            {seri > 0 && (
              <>
                <span className="text-[#484F58]">|</span>
                <span className="text-[#8B949E]">Seri: {seri}</span>
              </>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
};
