import React from 'react';

export function NexusLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2 select-none">
      <div className="w-6 h-6 rounded bg-indigo-600 flex items-center justify-center shadow-sm shadow-indigo-500/30 border border-indigo-400/30">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.4">
          <path d="M5 19V5l14 14V5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {!compact && (
        <span className="font-semibold tracking-[0.14em] text-sm text-nx-text">
          NEXUS
        </span>
      )}
    </div>
  );
}
