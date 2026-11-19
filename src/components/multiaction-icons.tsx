"use client";

import React from "react";

/* ============================================================
   MULTIACTION ICONS
   ============================================================ */

/* ============================================================
   WAVEFORM

   Exact reference structure:
   5 rounded vertical bars

   Short → Medium → Tallest → Tall → Short
   ============================================================ */

export function MultiactionWaveform() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-[22px] w-[22px] shrink-0"
    >
      {/* Left short */}
      <rect
        x="2.4"
        y="9.25"
        width="2.7"
        height="5.5"
        rx="1.35"
      />

      {/* Left medium */}
      <rect
        x="6.6"
        y="6"
        width="2.7"
        height="12"
        rx="1.35"
      />

      {/* Center tallest */}
      <rect
        x="10.7"
        y="1.5"
        width="2.7"
        height="21"
        rx="1.35"
      />

      {/* Right tall */}
      <rect
        x="14.8"
        y="4"
        width="2.7"
        height="16"
        rx="1.35"
      />

      {/* Right short */}
      <rect
        x="18.9"
        y="7.5"
        width="2.7"
        height="9"
        rx="1.35"
      />
    </svg>
  );
}

/* ============================================================
   SEND

   DON'T CHANGE THIS ICON
   ============================================================ */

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

/* ============================================================
   PAUSE

   DON'T CHANGE THIS ICON
   ============================================================ */

export function MultiactionPause() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-[22px] w-[22px] fill-current"
    >
      <rect
        x="5.5"
        y="5.5"
        width="13"
        height="13"
        rx="3"
      />
    </svg>
  );
}

/* ============================================================
   MULTIACTION BUTTON
   ============================================================ */

type MultiactionState =
  | "waveform"
  | "send"
  | "pause";

interface MultiactionButtonProps {
  state: MultiactionState;
  onClick?: () => void;
  label?: string;

  /*
   * Optional Tailwind background class.
   *
   * Example:
   * "bg-black"
   * "bg-blue-600"
   * "bg-emerald-500"
   */
  accentClass?: string;

  /*
   * Dynamic accent color.
   *
   * Example:
   * "#000000"
   * "#2563eb"
   * "#7c3aed"
   *
   * This is useful later when Settings lets the user
   * choose any accent color.
   */
  accentColor?: string;
}

/* ============================================================
   MULTIACTION BUTTON COMPONENT
   ============================================================ */

export function MultiactionButton({
  state,
  onClick,
  label,
  accentClass,
  accentColor = "#000000",
}: MultiactionButtonProps) {
  /*
   * Tailwind controls the background through the CSS variable:
   *
   * bg-[var(--accent-color)]
   *
   * Settings can later change --accent-color dynamically.
   */
  const accentStyle =
    {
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
      onClick={onClick}
      style={accentStyle}
      className={[
        "group",
        "flex",
        "h-9",
        "w-9",
        "shrink-0",
        "items-center",
        "justify-center",
        "rounded-full",
        "text-white",
        "transition-colors",
        "duration-200",
        "active:scale-95",
        accentClass ?? "bg-[var(--accent-color)]",
        "hover:brightness-90",
      ].join(" ")}
    >
      {/* =====================================================
          ICON
          22px — same size in all three states
          ===================================================== */}

      <span
        className="
          flex
          h-[22px]
          w-[22px]
          items-center
          justify-center
          transition-transform
          duration-200
          ease-out
          group-hover:scale-90
        "
      >
        {/* Waveform */}
        {state === "waveform" && (
          <MultiactionWaveform />
        )}

        {/* Send */}
        {state === "send" && (
          <MultiactionSend />
        )}

        {/* Pause */}
        {state === "pause" && (
          <MultiactionPause />
        )}
      </span>
    </button>
  );
}