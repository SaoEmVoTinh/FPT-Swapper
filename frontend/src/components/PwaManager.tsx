"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const PWA_INSTALLED_KEY = "fswapper_pwa_installed_v1";

export type PwaInstallResult =
  | "accepted"
  | "dismissed"
  | "already_installed"
  | "ios_manual"
  | "unsupported";

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Ignore SW registration failure in unsupported environments
    });
  }, []);

  return null;
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean(
    (window.navigator as { standalone?: boolean }).standalone,
  );
  let stored = false;
  try {
    stored = window.localStorage.getItem(PWA_INSTALLED_KEY) === "1";
  } catch {
    // ignore storage error
  }
  return standaloneMedia || iosStandalone || stored;
}

function detectIos(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua);
}

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    setIsInstalled(detectStandalone());

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
      // Browser fired install prompt → app is not currently installed
      setIsInstalled(false);
      try {
        window.localStorage.removeItem(PWA_INSTALLED_KEY);
      } catch {
        // ignore storage error
      }
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setPromptEvent(null);
      try {
        window.localStorage.setItem(PWA_INSTALLED_KEY, "1");
      } catch {
        // ignore storage error
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const triggerInstall = async (): Promise<PwaInstallResult> => {
    if (isInstalled || detectStandalone()) {
      setIsInstalled(true);
      return "already_installed";
    }
    if (promptEvent) {
      await promptEvent.prompt();
      try {
        const choice = await promptEvent.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
          try {
            window.localStorage.setItem(PWA_INSTALLED_KEY, "1");
          } catch {
            // ignore storage error
          }
          return "accepted";
        }
        return "dismissed";
      } finally {
        setPromptEvent(null);
      }
    }
    if (detectIos()) {
      return "ios_manual";
    }
    return "unsupported";
  };

  return { canInstall: Boolean(promptEvent), isInstalled, triggerInstall };
}
