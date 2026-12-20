"use client"

import { useCallback, useEffect, useState } from "react";
import { CHANGE_EVENT, INSTALLED_KEY } from "./early-script";

/**
 * Stan instalacji PWA na bieżącym urządzeniu.
 *
 * - `ios` — Safari na iPhonie/iPadzie (Udostępnij → Do ekranu początkowego); `legacySafari` — Safari starsze niż 26
 *   (przycisk Udostępnij na dolnym pasku zamiast w menu ••• obok paska adresu);
 * - `ios-other` — inna przeglądarka lub przeglądarka wbudowana w aplikację na iOS (Chrome, Firefox, Instagram…);
 * - `android` — przeglądarka na Androidzie (menu → Zainstaluj aplikację / Dodaj do ekranu głównego);
 * - `other` — komputer i pozostałe platformy: uniwersalny opis.
 *
 * Instalacja jednym przyciskiem działa tam, gdzie przeglądarka wysyła `beforeinstallprompt` (Chrome, Edge,
 * Samsung Internet na Androidzie i komputerze). Zdarzenie przychodzi zwykle zaraz po załadowaniu strony, więc
 * przechwytuje je skrypt PWA_EARLY_SCRIPT (early-script.ts) z layoutu i odkłada w `window.__wtsInstallPrompt`.
 *
 * „Zainstalowana” = strona działa w trybie aplikacji (display-mode: standalone) albo przeglądarka zgłosiła
 * `appinstalled` (znacznik w localStorage). Ponowne `beforeinstallprompt` oznacza, że aplikację odinstalowano —
 * znacznik jest wtedy usuwany. Na iOS przeglądarka nie zgłasza instalacji, więc tam „zainstalowana” znaczy tylko
 * „uruchomiona z ekranu początkowego”.
 */
export type PwaPlatform = "ios" | "ios-other" | "android" | "other";

export type PwaInstallState = {
  platform: PwaPlatform;
  /** Safari na iOS starsze niż 26 — inny układ przycisków (ma znaczenie tylko dla `ios`). */
  legacySafari: boolean;
  /** Strona uruchomiona jako zainstalowana aplikacja. */
  standalone: boolean;
  /** Aplikacja zainstalowana na tym urządzeniu (także gdy strona jest otwarta w przeglądarce). */
  installed: boolean;
  /** Przeglądarka pozwala zainstalować aplikację przyciskiem (`install`). */
  canInstall: boolean;
};

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PwaWindow = Window & {
  __wtsInstallPrompt?: BeforeInstallPromptEvent | null;
  __wtsPwaInstalled?: boolean;
};

function detectPlatform(): PwaPlatform {
  const ua = navigator.userAgent;
  // iPadOS udaje Maca — rozpoznawalny po ekranie dotykowym.
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (isIos) {
    const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\//.test(ua);
    return otherBrowser ? "ios-other" : "ios";
  }
  if (/Android/.test(ua)) return "android";
  return "other";
}

/**
 * Safari 26 (iOS 26) zamroziło wersję systemu w user agencie na 18.x, więc o nowym interfejsie decyduje wersja
 * przeglądarki (Version/26). Brak numeru = nowy interfejs.
 */
function isLegacySafari(): boolean {
  const match = navigator.userAgent.match(/Version\/(\d+)/);
  return !!match && Number(match[1]) < 26;
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function readInstalledFlag(w: PwaWindow): boolean {
  if (w.__wtsPwaInstalled !== undefined) return w.__wtsPwaInstalled;
  try {
    return localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

function readState(): PwaInstallState {
  const w = window as PwaWindow;
  const standalone = isStandalone();
  return {
    platform: detectPlatform(),
    legacySafari: isLegacySafari(),
    standalone,
    installed: standalone || readInstalledFlag(w),
    canInstall: !standalone && !!w.__wtsInstallPrompt,
  };
}

/** `null` przed pierwszym renderem po stronie klienta (stan zależy od przeglądarki). */
export function usePwaInstall(): PwaInstallState & { ready: boolean; install: () => Promise<boolean> } {
  const [state, setState] = useState<PwaInstallState | null>(null);

  useEffect(() => {
    const update = () => setState(readState());
    update();
    const media = window.matchMedia("(display-mode: standalone)");
    window.addEventListener(CHANGE_EVENT, update);
    media.addEventListener("change", update);
    return () => {
      window.removeEventListener(CHANGE_EVENT, update);
      media.removeEventListener("change", update);
    };
  }, []);

  const install = useCallback(async () => {
    const w = window as PwaWindow;
    const prompt = w.__wtsInstallPrompt;
    if (!prompt) return false;
    // Okno instalacji można pokazać tylko raz dla danego zdarzenia.
    w.__wtsInstallPrompt = null;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") {
      w.__wtsPwaInstalled = true;
      try {
        localStorage.setItem(INSTALLED_KEY, "1");
      } catch {}
    }
    setState(readState());
    return outcome === "accepted";
  }, []);

  return {
    platform: state?.platform ?? "other",
    legacySafari: state?.legacySafari ?? false,
    standalone: state?.standalone ?? false,
    installed: state?.installed ?? false,
    canInstall: state?.canInstall ?? false,
    ready: state !== null,
    install,
  };
}
