import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#F7931A]/40 bg-[#F7931A]/15 px-3 py-1.5 text-xs font-semibold text-[#F7931A] transition-colors hover:bg-[#F7931A]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7931A] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        Install PWA
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#30363D] bg-[#21262D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58A6FF] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#F7931A]" aria-hidden="true" />
          Install di iOS
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-3xl border border-[#30363D] bg-[#161B22] p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 id="ios-install-title" className="text-base font-bold text-white">
                  Instal BTC 5m Roller
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan instalasi"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[#8B949E] hover:bg-[#21262D] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-[#C9D1D9] list-decimal list-inside">
                <li>
                  Ketuk tombol <strong className="text-white">Share</strong> di bilah bawah Safari.
                </li>
                <li>
                  Gulir ke bawah dan pilih{' '}
                  <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  Ketuk <strong className="text-white">Add</strong> untuk memasang widget PWA.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl border border-[#30363D] bg-[#21262D] py-2 text-sm font-semibold text-white hover:bg-[#30363D] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
