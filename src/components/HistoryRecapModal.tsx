import React, { useMemo, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  computeAccuracyStats,
  formatIndonesianDateUpper,
  formatSlotHHMM,
  formatUSD,
  formatWhaleLabel,
} from '../engine/rollerState';
import type { HistorySlotEntry } from '../types/roller';
import { DirectionIndicator } from './DirectionIndicator';

type TimeFilter = 'today' | '7d' | 'all';

interface HistoryRecapModalProps {
  isOpen: boolean;
  onClose: () => void;
  history: HistorySlotEntry[];
  nowMs: number;
  onResetHistory: () => void;
}

export const HistoryRecapModal: React.FC<HistoryRecapModalProps> = ({
  isOpen,
  onClose,
  history,
  nowMs,
  onResetHistory,
}) => {
  const [filter, setFilter] = useState<TimeFilter>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  const filteredHistory = useMemo(() => {
    const startOfToday = new Date(nowMs);
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

    return history
      .filter((entry) => {
        if (filter === 'today') return entry.slotEndMs >= todayMs;
        if (filter === '7d') return entry.slotEndMs >= sevenDaysAgoMs;
        return true;
      })
      .slice()
      .sort((a, b) => b.slotEndMs - a.slotEndMs);
  }, [history, filter, nowMs]);

  if (!isOpen) return null;

  const { total, benar, salah, seri, accuracyFormatted } =
    computeAccuracyStats(filteredHistory);

  const handleConfirmReset = () => {
    onResetHistory();
    setConfirmReset(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recap-modal-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-[24px] border border-[#30363D] bg-[#161B22] shadow-2xl">
        {/* Header Modal */}
        <div className="flex items-center justify-between gap-3 border-b border-[#30363D] px-5 py-4">
          <div>
            <h2
              id="recap-modal-title"
              className="text-base font-extrabold tracking-wide text-[#F0F6FC] uppercase"
            >
              RIWAYAT &amp; REKAPITULASI
            </h2>
            <p className="mt-0.5 text-xs text-[#8B949E]">
              Log evaluasi prediksi kelipatan 5 menit UQCPE-5m (Non-Repainting)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal riwayat"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#30363D] bg-[#21262D] text-[#C9D1D9] transition-colors hover:bg-[#2B313A] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Konten Scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Kartu Statistik */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl border border-[#30363D] bg-[#0D1117]/70 p-3">
              <div className="text-[11px] font-medium text-[#8B949E]">
                Total Evaluasi
              </div>
              <div className="mt-1 font-mono-tabular text-xl font-extrabold text-white">
                {total}
              </div>
              {seri > 0 && (
                <div className="mt-0.5 font-mono-tabular text-[10px] text-[#8B949E]">
                  Seri (Doji): {seri}
                </div>
              )}
            </div>
            <div className="rounded-2xl border border-[#3FB950]/40 bg-[#3FB950]/10 p-3">
              <div className="text-[11px] font-medium text-[#3FB950]">
                BENAR
              </div>
              <div className="mt-1 font-mono-tabular text-xl font-extrabold text-[#3FB950]">
                {benar}
              </div>
            </div>
            <div className="rounded-2xl border border-[#F85149]/40 bg-[#F85149]/10 p-3">
              <div className="text-[11px] font-medium text-[#F85149]">
                SALAH
              </div>
              <div className="mt-1 font-mono-tabular text-xl font-extrabold text-[#F85149]">
                {salah}
              </div>
            </div>
            <div className="rounded-2xl border border-[#D29922]/40 bg-[#D29922]/10 p-3">
              <div className="text-[11px] font-medium text-[#D29922]">
                Akurasi
              </div>
              <div className="mt-1 font-mono-tabular text-xl font-extrabold text-white">
                {accuracyFormatted}%
              </div>
            </div>
          </div>

          {/* Filter Waktu */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex rounded-xl border border-[#30363D] bg-[#0D1117] p-1"
              role="tablist"
              aria-label="Filter rentang waktu riwayat"
            >
              {(
                [
                  { id: 'today', label: 'Hari Ini' },
                  { id: '7d', label: '7 Hari Terakhir' },
                  { id: 'all', label: 'Semua Waktu (All-Time)' },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#21262D] text-white border border-[#30363D]'
                        : 'text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tabel Log Riwayat Lengkap */}
          <div className="overflow-x-auto rounded-2xl border border-[#30363D] bg-[#0D1117]/60">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#30363D] bg-[#161B22]/90 text-[10.5px] font-bold tracking-wider text-[#8B949E] uppercase">
                  <th className="px-3.5 py-2.5">Slot Jam</th>
                  <th className="px-3.5 py-2.5 text-right">Harga Open</th>
                  <th className="px-3.5 py-2.5 text-right">Harga Close</th>
                  <th className="px-3.5 py-2.5 text-center">Prediksi &amp; Pola Whale</th>
                  <th className="px-3.5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#30363D]/60">
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-xs text-[#8B949E]"
                    >
                      Belum ada riwayat evaluasi untuk rentang waktu ini.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((item) => {
                    const badgeStyle =
                      item.status === 'BENAR'
                        ? 'border-[#3FB950]/55 bg-[#3FB950]/12 text-[#3FB950]'
                        : item.status === 'SALAH'
                        ? 'border-[#F85149]/55 bg-[#F85149]/12 text-[#F85149]'
                        : 'border-[#8B949E]/50 bg-[#8B949E]/12 text-[#C9D1D9]';

                    const hasWhaleAnomaly =
                      item.whaleTrapSignal && item.whaleTrapSignal !== 'NONE';

                    return (
                      <tr
                        key={item.slotEndMs}
                        className="hover:bg-[#1F2630]/60 transition-colors"
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono-tabular font-bold text-[#E6EDF3]">
                            {formatSlotHHMM(item.slotEndMs)}
                          </div>
                          <div className="text-[10px] text-[#6E7681]">
                            {formatIndonesianDateUpper(item.slotEndMs)}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-tabular text-[#C9D1D9] whitespace-nowrap">
                          {formatUSD(item.openPrice)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-tabular text-[#C9D1D9] whitespace-nowrap">
                          {formatUSD(item.closePrice)}
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <div className="inline-flex flex-col items-center gap-1">
                            <DirectionIndicator
                              direction={item.predictedDirection}
                            />
                            {hasWhaleAnomaly && (
                              <span className="text-[10px] font-medium text-[#F7931A] whitespace-nowrap">
                                {formatWhaleLabel(item.whaleTrapSignal)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                          >
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer Modal & Kontrol Reset */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#30363D] px-5 py-3.5">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={history.length === 0}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#F85149]/40 bg-[#F85149]/10 px-3.5 py-2 text-xs font-semibold text-[#F85149] transition-colors hover:bg-[#F85149]/20 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Data Riwayat
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#F85149]">
                Hapus semua skor &amp; riwayat?
              </span>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="min-h-[36px] rounded-xl bg-[#F85149] px-3 py-1 text-xs font-bold text-white hover:bg-[#da3633] cursor-pointer"
              >
                Ya, Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[36px] rounded-xl border border-[#30363D] bg-[#21262D] px-3 py-1 text-xs font-semibold text-[#E6EDF3] hover:bg-[#2B313A] cursor-pointer"
              >
                Batal
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-[#30363D] bg-[#21262D] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#2B313A] cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
