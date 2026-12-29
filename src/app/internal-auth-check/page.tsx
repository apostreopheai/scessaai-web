"use client";

import { useEffect, useState } from "react";
import { getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  type Auth,
  type User,
} from "firebase/auth";

import { auth } from "@/lib/firebase";
import { getSupabaseClient } from "@/lib/supabase";

type TestResults = {
  firebaseSession: string;
  tokenRole: string;
  identityRead: string;
  identityIsolation: string;
  centralUserRead: string;
  centralUserIsolation: string;
};

function getActiveAuthInstance(): Auth {
  const appName =
    localStorage.getItem("scessa-active-auth-app") || "[DEFAULT]";

  if (appName === "[DEFAULT]") return auth;

  const app =
    getApps().find((item) => item.name === appName) ??
    initializeApp(auth.app.options, appName);

  return getAuth(app);
}

function waitForUser(instance: Auth): Promise<User | null> {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};

    unsubscribe = onAuthStateChanged(
      instance,
      (user) => {
        unsubscribe();
        resolve(user);
      },
      (error) => {
        unsubscribe();
        reject(error);
      },
    );
  });
}

export default function InternalAuthCheckPage() {
  const [results, setResults] = useState<TestResults>({
    firebaseSession: "Pending",
    tokenRole: "Pending",
    identityRead: "Pending",
    identityIsolation: "Pending",
    centralUserRead: "Pending",
    centralUserIsolation: "Pending",
  });

  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    const update = (values: Partial<TestResults>) => {
      if (!cancelled) {
        setResults((current) => ({ ...current, ...values }));
      }
    };

    async function runTests() {
      try {
        const activeAuth = getActiveAuthInstance();
        const user = await waitForUser(activeAuth);

        if (!user) {
          update({
            firebaseSession: "FAILED — No active session",
          });
          return;
        }

        update({ firebaseSession: "PASS" });

        await user.getIdToken(true);
        const tokenResult = await user.getIdTokenResult();

        if (tokenResult.claims.role !== "authenticated") {
          update({ tokenRole: "FAILED" });
          return;
        }

        update({ tokenRole: "PASS" });

        const supabase = getSupabaseClient(user);

        // Read all Firebase identity rows visible under RLS.
        const { data: identities, error: identityError } =
          await supabase
            .from("ecosystem_identities")
            .select("user_id, provider_subject")
            .eq("provider", "firebase");

        if (identityError) throw identityError;

        const visibleIdentities = identities ?? [];

        const ownIdentity = visibleIdentities.find(
          (item) => item.provider_subject === user.uid,
        );

        update({
          identityRead: ownIdentity
            ? "PASS"
            : "FAILED — Own identity missing",

          identityIsolation:
            visibleIdentities.length === 1 && ownIdentity
              ? "PASS — 1 own identity; 0 others visible"
              : `FAILED — ${visibleIdentities.length} identities visible`,
        });

        if (!ownIdentity) return;

        // Read all central users visible under RLS.
        const { data: users, error: usersError } = await supabase
          .from("ecosystem_users")
          .select("id, status");

        if (usersError) throw usersError;

        const visibleUsers = users ?? [];

        const ownCentralUser = visibleUsers.find(
          (item) => item.id === ownIdentity.user_id,
        );

        update({
          centralUserRead: ownCentralUser
            ? "PASS"
            : "FAILED — Own central user missing",

          centralUserIsolation:
            visibleUsers.length === 1 && ownCentralUser
              ? "PASS — 1 own user; 0 others visible"
              : `FAILED — ${visibleUsers.length} users visible`,
        });
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unexpected verification error.",
          );
        }
      }
    }

    void runTests();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main
      style={{
        maxWidth: 650,
        margin: "50px auto",
        padding: 24,
        fontFamily: "Arial, sans-serif",
      }}
    >
      <h1>ApostreopheAI — Cross-Account RLS Check</h1>

      <p>
        Read-only ownership and cross-account isolation verification.
      </p>

      {Object.entries(results).map(([name, status]) => (
        <div
          key={name}
          style={{
            padding: 12,
            marginTop: 10,
            border: "1px solid #88888855",
            borderRadius: 10,
          }}
        >
          <strong>{name}</strong>
          <div>{status}</div>
        </div>
      ))}

      {errorMessage && (
        <p role="alert" style={{ color: "crimson", marginTop: 20 }}>
          Verification error: {errorMessage}
        </p>
      )}

      <p style={{ marginTop: 24, opacity: 0.7 }}>
        No tokens or user identifiers are displayed. No database
        records are modified.
      </p>
    </main>
  );
}
