"use client";

import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";

type LoaderTheme = "Dark" | "Light" | "dark" | "light" | boolean;

interface ScessaLogoLoaderProps {
  theme?: LoaderTheme;
  label?: string;
  size?: number;
  className?: string;
  spinOnHover?: boolean;
}

const OUTER_BADGE_PATH = 'M1051.1 803.3 L1067.9 795.3 L1083.9 785.7 L1098.8 774.6 L1112.6 762.1 L1125.0 748.3 L1136.1 733.3 L1145.7 717.4 L1153.6 700.5 L1159.9 683.0 L1164.4 665.0 L1167.1 646.6 L1168.0 628.0 L1167.1 609.4 L1164.4 591.0 L1159.9 573.0 L1153.6 555.5 L1145.7 538.6 L1136.1 522.7 L1125.0 507.7 L1112.6 493.9 L1098.8 481.4 L1083.9 470.3 L1067.9 460.7 L1051.1 452.7 L1051.1 452.7 L1057.4 435.2 L1061.9 417.2 L1064.6 398.7 L1065.4 380.2 L1064.5 361.6 L1061.8 343.2 L1057.2 325.2 L1050.9 307.6 L1043.0 290.8 L1033.4 274.9 L1022.3 259.9 L1009.8 246.2 L996.1 233.7 L981.1 222.6 L965.2 213.0 L948.4 205.1 L930.8 198.8 L912.8 194.2 L894.4 191.5 L875.8 190.6 L857.3 191.4 L838.8 194.1 L820.8 198.6 L803.3 204.9 L803.3 204.9 L795.3 188.1 L785.7 172.1 L774.6 157.2 L762.1 143.4 L748.3 131.0 L733.3 119.9 L717.4 110.3 L700.5 102.4 L683.0 96.1 L665.0 91.6 L646.6 88.9 L628.0 88.0 L609.4 88.9 L591.0 91.6 L573.0 96.1 L555.5 102.4 L538.6 110.3 L522.7 119.9 L507.7 131.0 L493.9 143.4 L481.4 157.2 L470.3 172.1 L460.7 188.1 L452.7 204.9 L452.7 204.9 L435.2 198.6 L417.2 194.1 L398.7 191.4 L380.2 190.6 L361.6 191.5 L343.2 194.2 L325.2 198.8 L307.6 205.1 L290.8 213.0 L274.9 222.6 L259.9 233.7 L246.2 246.2 L233.7 259.9 L222.6 274.9 L213.0 290.8 L205.1 307.6 L198.8 325.2 L194.2 343.2 L191.5 361.6 L190.6 380.2 L191.4 398.7 L194.1 417.2 L198.6 435.2 L204.9 452.7 L204.9 452.7 L188.1 460.7 L172.1 470.3 L157.2 481.4 L143.4 493.9 L131.0 507.7 L119.9 522.7 L110.3 538.6 L102.4 555.5 L96.1 573.0 L91.6 591.0 L88.9 609.4 L88.0 628.0 L88.9 646.6 L91.6 665.0 L96.1 683.0 L102.4 700.5 L110.3 717.4 L119.9 733.3 L131.0 748.3 L143.4 762.1 L157.2 774.6 L172.1 785.7 L188.1 795.3 L204.9 803.3 L204.9 803.3 L198.6 820.8 L194.1 838.8 L191.4 857.3 L190.6 875.8 L191.5 894.4 L194.2 912.8 L198.8 930.8 L205.1 948.4 L213.0 965.2 L222.6 981.1 L233.7 996.1 L246.2 1009.8 L259.9 1022.3 L274.9 1033.4 L290.8 1043.0 L307.6 1050.9 L325.2 1057.2 L343.2 1061.8 L361.6 1064.5 L380.2 1065.4 L398.7 1064.6 L417.2 1061.9 L435.2 1057.4 L452.7 1051.1 L452.7 1051.1 L460.7 1067.9 L470.3 1083.9 L481.4 1098.8 L493.9 1112.6 L507.7 1125.0 L522.7 1136.1 L538.6 1145.7 L555.5 1153.6 L573.0 1159.9 L591.0 1164.4 L609.4 1167.1 L628.0 1168.0 L646.6 1167.1 L665.0 1164.4 L683.0 1159.9 L700.5 1153.6 L717.4 1145.7 L733.3 1136.1 L748.3 1125.0 L762.1 1112.6 L774.6 1098.8 L785.7 1083.9 L795.3 1067.9 L803.3 1051.1 L803.3 1051.1 L820.8 1057.4 L838.8 1061.9 L857.3 1064.6 L875.8 1065.4 L894.4 1064.5 L912.8 1061.8 L930.8 1057.2 L948.4 1050.9 L965.2 1043.0 L981.1 1033.4 L996.1 1022.3 L1009.8 1009.8 L1022.3 996.1 L1033.4 981.1 L1043.0 965.2 L1050.9 948.4 L1057.2 930.8 L1061.8 912.8 L1064.5 894.4 L1065.4 875.8 L1064.6 857.3 L1061.9 838.8 L1057.4 820.8 L1051.1 803.3 Z';
const POINTER_PATH = 'M398 378 L912 565 L730 618 Q675 638 645 690 L560 870 Z';

function readDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  const rootTheme = document.documentElement.getAttribute("data-scessaai-app-theme");
  if (rootTheme === "Dark") return true;
  if (rootTheme === "Light") return false;
  const appAppearance = document.querySelector<HTMLElement>(".scessaai-app-root")?.getAttribute("data-scessaai-appearance");
  if (appAppearance === "dark") return true;
  if (appAppearance === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

function resolveDarkTheme(theme: LoaderTheme | undefined, detectedDark: boolean): boolean {
  if (typeof theme === "boolean") return theme;
  if (theme === "Dark" || theme === "dark") return true;
  if (theme === "Light" || theme === "light") return false;
  return detectedDark;
}

export default function ScessaLogoLoader({
  theme,
  label = "Loading Scessa",
  size = 76,
  className = "",
  spinOnHover = false,
}: ScessaLogoLoaderProps) {
  const [detectedDark, setDetectedDark] = useState(false);
  const loaderInstanceId = useId().replace(/:/g, "");
  const pointerClipId = `scessa-loader-pointer-${loaderInstanceId}`;
  const metalGradientId = `scessaai-loader-metal-${loaderInstanceId}`;
  const dark = resolveDarkTheme(theme, detectedDark);
  const ringRef = useRef<SVGGElement | null>(null);
  const hoverSpinRef = useRef({ angle: 0, velocity: 0, hovering: false, lastTime: 0 });
  const animationFrameRef = useRef<number | null>(null);
  const animateSpinRef = useRef<((time: number) => void) | null>(null);

  useEffect(() => {
    if (!spinOnHover) return;

    const animate = (time: number) => {
      const state = hoverSpinRef.current;
      if (state.lastTime === 0) state.lastTime = time;
      const delta = Math.min(40, Math.max(0, time - state.lastTime));
      state.lastTime = time;

      const targetVelocity = 360 / 3200;
      if (state.hovering) {
        const blend = 1 - Math.exp(-delta / 100);
        state.velocity += (targetVelocity - state.velocity) * blend;
      } else {
        // Ease the ring down over roughly 1–2 seconds instead of snapping to 0°.
        state.velocity *= Math.exp(-delta / 620);
      }

      state.angle += state.velocity * delta;
      ringRef.current?.setAttribute("transform", `rotate(${state.angle} 628 628)`);

      if (state.hovering || state.velocity > 0.004) {
        animationFrameRef.current = window.requestAnimationFrame(animate);
      } else {
        state.velocity = 0;
        state.lastTime = 0;
        animationFrameRef.current = null;
      }
    };

    animateSpinRef.current = animate;
    return () => {
      if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
      animateSpinRef.current = null;
    };
  }, [spinOnHover]);

  const startHoverSpin = () => {
    if (!spinOnHover || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    hoverSpinRef.current.hovering = true;
    if (animationFrameRef.current === null && animateSpinRef.current) {
      hoverSpinRef.current.lastTime = 0;
      animationFrameRef.current = window.requestAnimationFrame(animateSpinRef.current);
    }
  };

  const stopHoverSpin = () => {
    if (spinOnHover) hoverSpinRef.current.hovering = false;
  };

  useLayoutEffect(() => {
    const syncTheme = () => setDetectedDark(readDarkTheme());
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-scessaai-app-theme", "class", "style"],
    });
    const appRoot = document.querySelector<HTMLElement>(".scessaai-app-root");
    if (appRoot) observer.observe(appRoot, { attributes: true, attributeFilter: ["data-scessaai-appearance"] });
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener?.("change", syncTheme);
    return () => {
      observer.disconnect();
      media?.removeEventListener?.("change", syncTheme);
    };
  }, []);

  return (
    <div
      className={`inline-flex items-center justify-center ${spinOnHover ? "scessa-logo-loader-hover-spin" : ""} ${className}`.trim()}
      onPointerEnter={startHoverSpin}
      onPointerLeave={stopHoverSpin}
      onPointerDown={startHoverSpin}
      onPointerUp={stopHoverSpin}
      onPointerCancel={stopHoverSpin}
      onFocus={startHoverSpin}
      onBlur={stopHoverSpin}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <svg
        viewBox="0 0 1256 1256"
        width={size}
        height={size}
        aria-hidden="true"
        focusable="false"
        className="scessa-logo-loader-mark block shrink-0 select-none"
        style={{ width: size, height: size }}
      >
        <defs>
          <linearGradient id={metalGradientId} gradientUnits="userSpaceOnUse" x1="200" y1="200" x2="1056" y2="1056">
            <stop offset="0" stopColor={dark ? "#FFFFFF" : "#2B2F36"} />
            <stop offset="0.28" stopColor={dark ? "#AEB7C4" : "#6E747F"} />
            <stop offset="0.5" stopColor={dark ? "#F7F9FC" : "#2E323A"} />
            <stop offset="0.74" stopColor={dark ? "#9CA6B5" : "#666C77"} />
            <stop offset="1" stopColor={dark ? "#FFFFFF" : "#2B2F36"} />
          </linearGradient>
          <clipPath id={pointerClipId}>
            <path d={POINTER_PATH} />
          </clipPath>
        </defs>
        <g ref={ringRef} className="scessa-logo-loader-ring">
          <path
            d={OUTER_BADGE_PATH}
            fill="none"
            stroke={`url(#${metalGradientId})`}
            strokeWidth="76"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </g>
        <path
          d={POINTER_PATH}
          fill={dark ? "#ffffff" : "#000000"}
          stroke={`url(#${metalGradientId})`}
          strokeWidth="76"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <image
          href={dark ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"}
          x="0"
          y="0"
          width="1256"
          height="1256"
          preserveAspectRatio="xMidYMid meet"
          clipPath={`url(#${pointerClipId})`}
        />
      </svg>
      <style jsx>{`
        .scessa-logo-loader-ring {
          transform-origin: 50% 50%;
          transform-box: view-box;
          animation: ${spinOnHover ? "none" : "scessaLogoLoaderRingSpin 3200ms linear infinite"};
          will-change: ${spinOnHover ? "transform" : "auto"};
        }
        @keyframes scessaLogoLoaderRingSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .scessa-logo-loader-ring { animation: none; }
        }
      `}</style>
    </div>
  );
}