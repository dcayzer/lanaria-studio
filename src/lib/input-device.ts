// Whether the person is using a mouse or trackpad (a desktop or laptop) or a
// touch screen, so instructions say "click" or "tap" and describe the
// gestures they can actually use (Delaney, 27 Dec 2026: the chart guide
// spoke of fingers on her laptop).

import { useEffect, useState } from "react";

const QUERY = "(hover: hover) and (pointer: fine)";

export interface PointerKind {
  /** A mouse or trackpad is the main pointer. */
  mouse: boolean;
  /** A Mac, so the keys are ⌘ and Option rather than Ctrl and Alt. */
  mac: boolean;
}

export function usePointerKind(): PointerKind {
  const read = (): PointerKind => {
    if (typeof window === "undefined" || !window.matchMedia) return { mouse: false, mac: false };
    const ua = navigator.userAgent || "";
    return { mouse: window.matchMedia(QUERY).matches, mac: /Mac/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua) };
  };
  const [kind, setKind] = useState<PointerKind>(read);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(QUERY);
    const update = () => setKind(read());
    update();
    mq.addEventListener?.("change", update);
    // The pointer actually used settles it (a touch-screen laptop, a tablet
    // with a trackpad): the guess above is only a starting point.
    const used = (e: PointerEvent) => {
      if (e.pointerType === "mouse") setKind((k) => (k.mouse ? k : { ...k, mouse: true }));
      else if (e.pointerType === "touch") setKind((k) => (k.mouse ? { ...k, mouse: false } : k));
    };
    window.addEventListener("pointerdown", used, { passive: true });
    return () => {
      mq.removeEventListener?.("change", update);
      window.removeEventListener("pointerdown", used);
    };
  }, []);
  return kind;
}
