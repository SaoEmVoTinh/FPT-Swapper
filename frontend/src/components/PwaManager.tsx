"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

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

function isActiveStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean(
    (window.navigator as { standalone?: boolean }).standalone,
  );
  return standaloneMedia || iosStandalone;
}

function PwaPullToRefresh() {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    if (!isActiveStandaloneMode() || !detectIos()) return;

    const THRESHOLD = 64;
    const MAX_PULL = 96;
    const RESISTANCE = 0.45;

    let startY = 0;
    let startX = 0;
    let tracking = false;

    const hasScrolledAncestor = (node: EventTarget | null): boolean => {
      let el = node instanceof HTMLElement ? node : null;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollTop > 0) return true;
        el = el.parentElement;
      }
      return false;
    };

    const isEditableTarget = (node: EventTarget | null): boolean => {
      if (!(node instanceof HTMLElement)) return false;
      return Boolean(node.closest("input, textarea, select, [contenteditable='true']"));
    };

    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (window.scrollY > 0 || isEditableTarget(e.target) || hasScrolledAncestor(e.target)) {
        tracking = false;
        return;
      }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      tracking = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || refreshingRef.current || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);

      if (dy <= 0 || window.scrollY > 0 || (pullRef.current === 0 && dx > dy)) {
        if (pullRef.current !== 0) {
          pullRef.current = 0;
          setPullDistance(0);
        }
        tracking = false;
        return;
      }

      const dist = Math.min(dy * RESISTANCE, MAX_PULL);
      pullRef.current = dist;
      setPullDistance(dist);
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      tracking = false;

      if (pullRef.current >= THRESHOLD) {
        refreshingRef.current = true;
        pullRef.current = THRESHOLD;
        setRefreshing(true);
        setPullDistance(THRESHOLD);
        window.location.reload();
      } else if (pullRef.current !== 0) {
        pullRef.current = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, []);

  if (pullDistance <= 6 && !refreshing) return null;

  const progress = Math.min(pullDistance / 64, 1);
  const ready = progress >= 1;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-1/2 z-[100] -translate-x-1/2 transition-opacity duration-150"
      style={{
        top: "calc(env(safe-area-inset-top, 0px) + 12px)",
        opacity: refreshing ? 1 : Math.min(progress * 1.25, 1),
        transform: `translate(-50%, ${Math.round(pullDistance * 0.35)}px)`,
      }}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white/95 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <RefreshCw
          className={`h-4 w-4 transition-colors ${
            refreshing
              ? "animate-spin text-orange-500"
              : ready
                ? "text-orange-500"
                : "text-slate-500 dark:text-slate-300"
          }`}
          style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
        />
      </div>
    </div>
  );
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Ignore SW registration failure in unsupported environments
    });
  }, []);

  return <PwaPullToRefresh />;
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
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && window.navigator.maxTouchPoints > 1);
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
