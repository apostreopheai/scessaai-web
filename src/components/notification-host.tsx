
"use client";

import { useEffect, useState } from "react";
import {
  AppNotification,
  dismissNotification,
  getNotifications,
  subscribeToNotifications,
} from "@/components/notification-system";

function NotificationIcon({ type }: { type: AppNotification["type"] }) {
  if (type === "success") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="m5 12.5 4.5 4.5L19 7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (type === "error") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 8v5m0 3h.01M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3l-7.5-13.1a2 2 0 0 0-3.4 0Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (type === "warning") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 9v4m0 4h.01M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3l-7.5-13.1a2 2 0 0 0-3.4 0Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M12 11v5m0-8h.01"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

const notificationStyles: Record<
  AppNotification["type"],
  { icon: string; accent: string }
> = {
  success: {
    icon: "text-emerald-600 dark:text-emerald-400",
    accent: "border-l-emerald-500",
  },
  error: {
    icon: "text-red-600 dark:text-red-400",
    accent: "border-l-red-500",
  },
  warning: {
    icon: "text-amber-600 dark:text-amber-400",
    accent: "border-l-amber-500",
  },
  info: {
    icon: "text-blue-600 dark:text-blue-400",
    accent: "border-l-blue-500",
  },
};

export default function NotificationHost() {
  const [items, setItems] = useState<AppNotification[]>([]);

  useEffect(() => {
    return subscribeToNotifications(setItems);
  }, []);

  useEffect(() => {
    const timers = items.map((item) => {
      const duration = item.duration ?? 4000;

      if (duration <= 0) {
        return null;
      }

      return window.setTimeout(() => {
        dismissNotification(item.id);
      }, duration);
    });

    return () => {
      timers.forEach((timer) => {
        if (timer !== null) {
          window.clearTimeout(timer);
        }
      });
    };
  }, [items]);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[99999] flex flex-col items-center gap-2 px-4 pt-4 sm:pt-5"
      aria-live="polite"
      aria-relevant="additions removals"
    >
      {items.map((item) => {
        const styles = notificationStyles[item.type];

        return (
          <div
            key={item.id}
            role={item.type === "error" ? "alert" : "status"}
            className={`pointer-events-auto relative flex w-full max-w-[420px] items-start gap-3 overflow-hidden rounded-2xl border border-black/[0.08] border-l-[3px] ${styles.accent} bg-white/95 px-4 py-3.5 text-gray-900 shadow-[0_8px_35px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#202020]/95 dark:text-white animate-[notification-enter_280ms_cubic-bezier(0.2,0.8,0.2,1)]`}
          >
            <span className={`mt-0.5 h-5 w-5 shrink-0 ${styles.icon}`}>
              <NotificationIcon type={item.type} />
            </span>

            <div className="min-w-0 flex-1">
              {item.title && (
                <p className="text-[13px] font-semibold leading-5">
                  {item.title}
                </p>
              )}

              <p className="text-[13px] leading-5 text-gray-600 dark:text-gray-300">
                {item.message}
              </p>
            </div>

            <button
              type="button"
              onClick={() => dismissNotification(item.id)}
              aria-label="Dismiss notification"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-black/[0.06] hover:text-gray-700 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="m6 6 12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        );
      })}

      <style jsx global>{`
        @keyframes notification-enter {
          from {
            opacity: 0;
            transform: translateY(-18px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
      `}</style>
    </div>
  );
}
