"use client";

import { getApps, initializeApp } from "firebase/app";
import { getAuth, signOut } from "firebase/auth";
import type { Auth } from "firebase/auth";

import SettingsInterface from "@/components/settings-interface";
import { auth } from "@/lib/firebase";

function getActiveAuthInstance(): Auth {
  if (typeof window === "undefined") return auth;

  const appName = window.localStorage.getItem("scessa-active-auth-app") || "[DEFAULT]";
  if (!appName || appName === "[DEFAULT]") return auth;

  const existingApp = getApps().find((app) => app.name === appName);
  const accountApp = existingApp ?? initializeApp(auth.app.options, appName);
  return getAuth(accountApp);
}

export default function SettingsRoutePage() {
  const handleLogout = async () => {
    try {
      await signOut(getActiveAuthInstance());
    } finally {
      window.location.assign("/chat");
    }
  };

  return (
    <div className="min-h-dvh w-full">
      <SettingsInterface onLogout={handleLogout} />
    </div>
  );
}