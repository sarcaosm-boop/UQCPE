import React from 'react';
import type { Direction } from '../types/roller';

interface DirectionIndicatorProps {
  direction: Direction | null;
  muted?: boolean;
  hideRightArrow?: boolean;
}

export const DirectionIndicator: React.FC<DirectionIndicatorProps> = ({
  direction,
  muted = false,
  hideRightArrow = false,
}) => {
  if (!direction) {
    return (
      <span className="font-mono-tabular text-xs text-[#6E7681]">—</span>
    );
  }

  const isUp = direction === 'UP';

  return (
    <div
      className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
        muted ? 'opacity-80' : ''
      }`}
    >
      <span
        className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#58A6FF]/15 text-[#58A6FF]"
        aria-hidden="true"
      >
        {isUp ? (
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 13V3" />
            <path d="M3.5 7.5 8 3l4.5 4.5" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 3v10" />
            <path d="M3.5 8.5 8 13l4.5-4.5" />
          </svg>
        )}
      </span>
      <span className="font-mono-tabular text-xs font-bold tracking-wide text-[#E6EDF3]">
        {direction}
      </span>
      {!hideRightArrow && (
        <span className="text-xs font-medium text-[#8B949E]" aria-hidden="true">
          →
        </span>
      )}
    </div>
  );
};
