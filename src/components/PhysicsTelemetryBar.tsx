import React, { useState } from 'react';
import { ChevronDown, FastForward, RotateCcw, StepForward } from 'lucide-react';
import { formatWhaleLabel } from '../engine/rollerState';
import type {
  DataSourceType,
  MarketMicrostructure,
  UqcpePhysicsParams,
  WhaleTrapSignal,
} from '../types/roller';
import { PWAInstallButton } from './PWAInstallButton';

interface PhysicsTelemetryBarProps {
  physics: UqcpePhysicsParams | null;
  whaleTrapSignal: WhaleTrapSignal;
  microstructure: MarketMicrostructure | null;
  dataSource: DataSourceType;
  simOffsetMinutes: number;
  isSimulating: boolean;
  onSimulatePlus1m: () => void;
  onSimulateClose5m: () => void;
  onResetToLive: () => void;
}

const SOURCE_LABELS: Record<DataSourceType, string> = {
  'binance-vision': 'Binance Vision Live',
  'binance-api': 'Binance API Live',
  'offline-gbm': 'Mode Offline (GBM)',
  simulation: 'Mode Simulasi Uji',
};

export const PhysicsTelemetryBar: React.FC<PhysicsTelemetryBarProps> = ({
  physics,
  whaleTrapSignal,
  microstructure,
  dataSource,
  simOffsetMinutes,
  isSimulating,
  onSimulatePlus1m,
  onSimulateClose5m,
  onResetToLive,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const effectiveSource = simOffsetMinutes > 0 ? 'simulation' : dataSource;

  const depthConnected = Boolean(microstructure?.depthConnected);
  const futuresConnected = Boolean(microstructure?.futuresConnected);

  return (
    <aside
      aria-label="Detail Parameter dan Uji Cepat"
      className="mt-3 w-full max-w-[440px] rounded-2xl border border-[#30363D]/80 bg-[#161B22]/75 backdrop-blur-md"
    >
      {/* Header Lipat (Tertutup Secara Default) */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex min-h-[38px] flex-1 items-center justify-between gap-2 rounded-xl px-1.5 text-left text-xs font-semibold text-[#C9D1D9] transition-colors hover:text-white cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <span>⚙️ Detail Parameter &amp; Uji Cepat</span>
            {simOffsetMinutes > 0 && (
              <span className="rounded-md bg-[#D29922]/20 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#D29922]">
                +{simOffsetMinutes}m
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-[#8B949E] transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <PWAInstallButton />
      </div>

      {/* Konten Drawer Lipat */}
      {isOpen && (
        <div className="border-t border-[#30363D]/60 px-3.5 pb-3.5 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10.5px] text-[#8B949E]">
            <span>{formatWhaleLabel(whaleTrapSignal)}</span>
            <span className="font-medium">
              {SOURCE_LABELS[effectiveSource]}
              {simOffsetMinutes > 0 ? ` (+${simOffsetMinutes}m)` : ''}
            </span>
          </div>

          {/* Indikator Koneksi Mikrostruktur Order Book depth20 & Futures */}
          <div className="mb-2.5 grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-2.5 py-1.5 text-[10px]">
              <span className="flex items-center gap-1.5 text-[#C9D1D9] font-semibold">
                <span
                  className={`h-2 w-2 rounded-full ${
                    depthConnected ? 'bg-[#3FB950]' : 'bg-[#6E7681]'
                  }`}
                  aria-hidden="true"
                />
                Order Book depth20
              </span>
              <span
                className={`font-mono-tabular font-bold ${
                  depthConnected ? 'text-[#3FB950]' : 'text-[#8B949E]'
                }`}
              >
                {depthConnected && microstructure
                  ? `OBI ${microstructure.obi20 >= 0 ? '+' : ''}${microstructure.obi20.toFixed(2)}`
                  : 'Offline'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-2.5 py-1.5 text-[10px]">
              <span className="flex items-center gap-1.5 text-[#C9D1D9] font-semibold">
                <span
                  className={`h-2 w-2 rounded-full ${
                    futuresConnected ? 'bg-[#3FB950]' : 'bg-[#D29922]'
                  }`}
                  aria-hidden="true"
                />
                Futures Taker/OI
              </span>
              <span
                className={`font-mono-tabular font-bold ${
                  futuresConnected ? 'text-[#3FB950]' : 'text-[#8B949E]'
                }`}
              >
                {futuresConnected && microstructure
                  ? `${microstructure.takerBuySellRatio.toFixed(2)}x`
                  : 'Netral (0)'}
              </span>
            </div>
          </div>

          {/* 4 Parameter Fisika dengan Sub-label Bahasa Indonesia */}
          <div className="grid grid-cols-2 gap-2">
            <div
              title="Konstanta ketidakpastian / volatilitas gelombang pasar 5 menit"
              className="rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-3 py-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[#8B949E]">
                  hbar_5m
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#E6EDF3]">
                  {physics ? physics.hbar_5m.toFixed(4) : '--'}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#6E7681]">
                Volatilitas Gelombang
              </div>
            </div>

            <div
              title="Kecepatan drift kinetik dari aliran order, order book depth20, futures taker, dan anti-whale-trap"
              className="rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-3 py-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[#8B949E]">
                  v_drift
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#58A6FF]">
                  {physics
                    ? `${physics.v_drift >= 0 ? '+' : ''}${physics.v_drift.toFixed(4)}`
                    : '--'}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#6E7681]">
                Arah Dorongan
              </div>
            </div>

            <div
              title="Kemiringan potensial pemulih menuju rata-rata VWAP 30 menit"
              className="rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-3 py-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[#8B949E]">
                  tilt
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#D29922]">
                  {physics
                    ? `${physics.tilt >= 0 ? '+' : ''}${physics.tilt.toFixed(4)}`
                    : '--'}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#6E7681]">
                Tarik Rata-Rata VWAP
              </div>
            </div>

            <div
              title="Estimasi pergeseran ekspektasi harga pada sisa waktu slot (basis points)"
              className="rounded-xl border border-[#30363D]/50 bg-[#0D1117]/70 px-3 py-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[#8B949E]">
                  Exp Move
                </span>
                <span
                  className={`font-mono-tabular text-xs font-bold ${
                    physics && physics.expectedMoveBps >= 0
                      ? 'text-[#3FB950]'
                      : 'text-[#F85149]'
                  }`}
                >
                  {physics
                    ? `${physics.expectedMoveBps >= 0 ? '+' : ''}${physics.expectedMoveBps.toFixed(1)} bps`
                    : '--'}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#6E7681]">
                Estimasi Pergeseran
              </div>
            </div>
          </div>

          {/* Tombol Uji Cepat */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSimulating}
              onClick={onSimulatePlus1m}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#30363D] bg-[#21262D] px-3 py-1.5 text-xs font-semibold text-[#E6EDF3] transition-colors hover:border-[#58A6FF]/60 hover:bg-[#2B313A] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <StepForward
                className="h-3.5 w-3.5 text-[#58A6FF]"
                aria-hidden="true"
              />
              Simulasi +1m
            </button>

            <button
              type="button"
              disabled={isSimulating}
              onClick={onSimulateClose5m}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D29922]/50 bg-[#D29922]/12 px-3 py-1.5 text-xs font-semibold text-[#D29922] transition-colors hover:bg-[#D29922]/22 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
              Tutup Slot 5m
            </button>

            {simOffsetMinutes > 0 && (
              <button
                type="button"
                onClick={onResetToLive}
                title="Kembali ke waktu live"
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#30363D] bg-[#0D1117] px-2.5 py-1.5 text-xs font-medium text-[#8B949E] transition-colors hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Kembali ke Live
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
