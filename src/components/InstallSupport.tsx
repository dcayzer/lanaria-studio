// Home-screen install and offline support.
//
// - Registers the service worker (public/sw.js) in the live app, so the app
//   and designs already opened on this device still open without signal.
// - Clears the device's saved copies of your data when you sign out.
// - On a phone that hasn't installed the app, offers it once in a slim bar:
//   a real Install button where the browser supports one (Android, desktop
//   Chrome and Edge), or the two taps needed on an iPhone or iPad. Closing the
//   bar hides it for good on this device.

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const DISMISSED = "lanaria.installHintDismissed";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function InstallSupport() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* offline support is a bonus; the app works without it */
    });
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT")
        navigator.serviceWorker.ready.then((r) => r.active?.postMessage("clear-data"));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISSED) === "1";
    } catch {
      /* private mode */
    }
    if (dismissed || isStandalone()) return;
    const phone = window.matchMedia?.("(pointer: coarse)").matches;
    const apple =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (apple && phone) {
      setIos(true);
      setShow(true);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
      if (phone) setShow(true);
    };
    const onInstalled = () => setShow(false);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      /* private mode */
    }
  };

  if (!show) return null;
  return (
    <div
      role="region"
      aria-label="Install the app"
      className="flex items-center gap-2 border-b border-border bg-card px-3 py-2 text-xs"
      style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
    >
      <img src="/icon-192.png" alt="" className="h-7 w-7 rounded" />
      <span className="flex-1">
        {ios ? (
          <>
            Add Lanaria to your Home Screen: tap <strong>Share</strong>, then{" "}
            <strong>Add to Home Screen</strong>. It opens full screen and works without signal.
          </>
        ) : (
          <>Install Lanaria on this device. It opens full screen and works without signal.</>
        )}
      </span>
      {prompt && !ios && (
        <button
          type="button"
          onClick={async () => {
            await prompt.prompt();
            const choice = await prompt.userChoice.catch(() => null);
            if (choice?.outcome === "accepted") dismiss();
            setPrompt(null);
          }}
          className="rounded bg-primary px-3 py-1.5 text-primary-foreground"
        >
          Install
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="Close" className="rounded p-1">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
