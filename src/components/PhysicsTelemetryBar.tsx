import React from 'react';
import { FastForward, RotateCcw, StepForward } from 'lucide-react';
import type { DataSourceType, UqcpePhysicsParams } from '../types/roller';
import { PWAInstallButton } from './PWAInstallButton';

interface PhysicsTelemetryBarProps {
  physics: UqcpePhysicsParams | null;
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
  dataSource,
  simOffsetMinutes,
  isSimulating,
  onSimulatePlus1m,
  onSimulateClose5m,
  onResetToLive,
}) => {
  const effectiveSource = simOffsetMinutes > 0 ? 'simulation' : dataSource;

  return (
    <aside
      aria-label="Telemetri Fisika UQCPE-5m dan Kontrol Uji Cepat"
      className="mt-3 w-full max-w-[440px] rounded-2xl border border-[#30363D]/80 bg-[#161B22]/75 p-3.5 backdrop-blur-md"
    >
      {/* Baris Parameter Fisika UQCPE-5m */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#30363D]/60">
        <span className="text-[10.5px] font-bold tracking-wider text-[#8B949E] uppercase">
          Parameter UQCPE-5m
        </span>
        <span className="text-[10.5px] font-medium text-[#8B949E]">
          {SOURCE_LABELS[effectiveSource]}
          {simOffsetMinutes > 0 ? ` (+${simOffsetMinutes}m)` : ''}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-xl bg-[#0D1117]/70 px-2 py-1.5 border border-[#30363D]/50">
          <div className="text-[9.5px] text-[#8B949E]">hbar_5m</div>
          <div className="font-mono-tabular text-[11px] font-semibold text-[#E6EDF3]">
            {physics ? physics.hbar_5m.toFixed(4) : '--'}
          </div>
        </div>
        <div className="rounded-xl bg-[#0D1117]/70 px-2 py-1.5 border border-[#30363D]/50">
          <div className="text-[9.5px] text-[#8B949E]">v_drift</div>
          <div className="font-mono-tabular text-[11px] font-semibold text-[#58A6FF]">
            {physics
              ? `${physics.v_drift >= 0 ? '+' : ''}${physics.v_drift.toFixed(4)}`
              : '--'}
          </div>
        </div>
        <div className="rounded-xl bg-[#0D1117]/70 px-2 py-1.5 border border-[#30363D]/50">
          <div className="text-[9.5px] text-[#8B949E]">tilt</div>
          <div className="font-mono-tabular text-[11px] font-semibold text-[#D29922]">
            {physics
              ? `${physics.tilt_total >= 0 ? '+' : ''}${physics.tilt_total.toFixed(4)}`
              : '--'}
          </div>
        </div>
        <div className="rounded-xl bg-[#0D1117]/70 px-2 py-1.5 border border-[#30363D]/50">
          <div className="text-[9.5px] text-[#8B949E]">Exp Move</div>
          <div
            className={`font-mono-tabular text-[11px] font-semibold ${
              physics && physics.expectedMoveBps >= 0
                ? 'text-[#3FB950]'
                : 'text-[#F85149]'
            }`}
          >
            {physics
              ? `${physics.expectedMoveBps >= 0 ? '+' : ''}${physics.expectedMoveBps.toFixed(1)} bps`
              : '--'}
          </div>
        </div>
      </div>

      {/* Tombol Kontrol Uji Cepat & Install PWA */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSimulating}
            onClick={onSimulatePlus1m}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#30363D] bg-[#21262D] px-3 py-1.5 text-xs font-semibold text-[#E6EDF3] transition-colors hover:border-[#58A6FF]/60 hover:bg-[#2B313A] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <StepForward className="h-3.5 w-3.5 text-[#58A6FF]" aria-hidden="true" />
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
              Live
            </button>
          )}
        </div>

        <PWAInstallButton />
      </div>
    </aside>
  );
};
