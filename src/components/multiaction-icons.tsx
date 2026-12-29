"use client";

import React from "react";

export function MultiactionWaveform() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-[22px] w-[22px] shrink-0"
    >
      <rect className="scessa-waveform-bar scessa-waveform-bar-1" x="2.4" y="9.25" width="2.7" height="5.5" rx="1.35" />
      <rect className="scessa-waveform-bar scessa-waveform-bar-2" x="6.6" y="6" width="2.7" height="12" rx="1.35" />
      <rect className="scessa-waveform-bar scessa-waveform-bar-3" x="10.7" y="1.5" width="2.7" height="21" rx="1.35" />
      <rect className="scessa-waveform-bar scessa-waveform-bar-4" x="14.8" y="4" width="2.7" height="16" rx="1.35" />
      <rect className="scessa-waveform-bar scessa-waveform-bar-5" x="18.9" y="7.5" width="2.7" height="9" rx="1.35" />
    </svg>
  );
}

export function MultiactionSend() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[22px] w-[22px]"
    >
      <line x1="12" y1="20" x2="12" y2="4" />
      <polyline points="5,11 12,4 19,11" />
    </svg>
  );
}

export function MultiactionPause() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-[22px] w-[22px] fill-current"
    >
      <rect x="5.5" y="5.5" width="13" height="13" rx="3" />
    </svg>
  );
}

type MultiactionState = "waveform" | "send" | "pause";

interface MultiactionButtonProps {
  state: MultiactionState;
  onClick?: () => void;
  label?: string;
  accentClass?: string;
  accentColor?: string;
}

export function MultiactionButton({
  state,
  onClick,
  label,
  accentClass,
  accentColor = "var(--scessaai-accent, #2563eb)",
}: MultiactionButtonProps) {
  const isWaveform = state === "waveform";
  // Pause stays filled with the current app accent while generation is active.
  // Do not let a caller's hover-only accentClass make the pause control transparent.
  const useDynamicAccent = isWaveform || state === "pause" || !accentClass;

  const accentStyle = {
    "--accent-color": accentColor,
  } as React.CSSProperties;

  return (
    <button
      type="button"
      aria-label={
        label ??
        (state === "waveform"
          ? "Live voice"
          : state === "send"
            ? "Send message"
            : "Pause generation")
      }
      data-scessaai-no-tooltip
      data-multiaction-state={state}
      data-accent-mode={useDynamicAccent ? "dynamic" : "class"}
      onClick={onClick}
      style={accentStyle}
      className={[
        "scessa-multiaction-button group flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition-colors duration-200",
        useDynamicAccent
          ? "bg-[var(--accent-color)]"
          : accentClass,
      ].join(" ")}
    >
      <span className="flex h-[22px] w-[22px] items-center justify-center">
        {state === "waveform" && <MultiactionWaveform />}
        {state === "send" && <MultiactionSend />}
        {state === "pause" && <MultiactionPause />}
      </span>
    </button>
  );
}

export default MultiactionButton;