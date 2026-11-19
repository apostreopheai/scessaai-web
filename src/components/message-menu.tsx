"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type MessageMenuAction =
  | "share"
  | "search"
  | "pin"
  | "archive"
  | "home"
  | "delete";

interface MessageMenuProps {
  onAction?: (action: MessageMenuAction) => void;
}

const menuItems: {
  action: MessageMenuAction;
  label: string;
  icon: string;
}[] = [
  {
    action: "share",
    label: "Share",
    icon: "/icons/share.svg",
  },
  {
    action: "search",
    label: "Search in chat",
    icon: "/icons/chat-search.svg",
  },
  {
    action: "pin",
    label: "Pin",
    icon: "/icons/pin.svg",
  },
  {
    action: "archive",
    label: "Archive",
    icon: "/icons/archive.svg",
  },
  {
    action: "home",
    label: "Add to home screen",
    icon: "/icons/add-to-home-screen.svg",
  },
  {
    action: "delete",
    label: "Delete",
    icon: "/icons/delete.svg",
  },
];

export default function MessageMenu({
  onAction,
}: MessageMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!wrapperRef.current) {
        return;
      }

      if (
        !wrapperRef.current.contains(
          event.target as Node
        )
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener(
        "mousedown",
        handleOutsideClick
      );
    }

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );
    };
  }, [isOpen]);

  const handleAction = (
    action: MessageMenuAction
  ) => {
    setIsOpen(false);
    onAction?.(action);
  };

  return (
    <div
      ref={wrapperRef}
      className="relative"
    >
      {/* Message Button */}
      <button
        type="button"
        aria-label="Message menu"
        aria-expanded={isOpen}
        onClick={() =>
          setIsOpen((current) => !current)
        }
        className="group flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_4px_14px_rgba(0,0,0,0.08)] transition hover:shadow-[0_6px_18px_rgba(0,0,0,0.11)] active:scale-95"
      >
        <span className="flex h-[22px] w-[22px] items-center justify-center transition-transform duration-150 ease-out group-hover:scale-90">
          <Image
            src="/icons/message.svg"
            alt=""
            width={22}
            height={22}
            className="h-[22px] w-[22px]"
          />
        </span>
      </button>

      {/* Floating Menu */}
      {isOpen && (
        <div
          className="
            absolute
            right-0
            top-[calc(100%+10px)]
            z-50
            w-[250px]
            overflow-hidden
            rounded-[18px]
            border
            border-neutral-200
            bg-white
            p-2
            shadow-[0_14px_40px_rgba(0,0,0,0.12)]
          "
        >
          {menuItems.map((item, index) => (
            <div key={item.action}>
              <button
                type="button"
                onClick={() =>
                  handleAction(item.action)
                }
                className="
                  group
                  flex
                  w-full
                  items-center
                  gap-3
                  rounded-[12px]
                  px-3
                  py-2.5
                  text-left
                  font-serif
                  text-[14px]
                  font-normal
                  text-black
                  transition
                  hover:bg-neutral-100
                  active:scale-[0.98]
                "
              >
                <span
                  className="
                    flex
                    h-[22px]
                    w-[22px]
                    shrink-0
                    items-center
                    justify-center
                    transition-transform
                    duration-150
                    ease-out
                    group-hover:scale-90
                  "
                >
                  <Image
                    src={item.icon}
                    alt=""
                    width={22}
                    height={22}
                    className="h-[22px] w-[22px]"
                  />
                </span>

                <span className="font-normal">
                  {item.label}
                </span>
              </button>

              {index === 4 && (
                <div className="my-1 h-px bg-neutral-100" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}