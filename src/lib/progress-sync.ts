// Stitch progress that survives two devices, a lost signal and a closed tab.
//
// Before this, each page wrote its whole progress grid 1.5 s after a change
// and ignored failures. Two problems followed:
//   - A phone and a tablet open on the same design: each saved its own grid,
//     so whichever saved last wiped the other's marks.
//   - No signal, or the tab closed within the 1.5 s: the marks were lost.
//
// Now each device remembers the grid as last synced (the "base"). Its own
// changes are the cells that differ from the base; when it saves, it first
// reads the server's grid and applies only its own changes on top, so marks
// made elsewhere are kept (including un-marks). Changes not yet on the server
// are also kept in this browser's storage and sent when the connection
// returns or the design is next opened.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ProgressGrid } from "./progress-tracking";
import { makeProgressGrid } from "./progress-tracking";
import { deserializeProgress, serializeProgress } from "./progress-persistence";
import { gridToSnapshot, snapshotToGrid } from "./progress-bridge";

export type SyncState = "saved" | "saving" | "pending" | "offline";

const sameSize = (a: ProgressGrid, b: ProgressGrid) =>
  a.length === b.length && (a[0]?.length ?? 0) === (b[0]?.length ?? 0);

/**
 * Three-way merge: cells this device changed since `base` keep its value;
 * every other cell takes `remote`. A grid of a different size than `local`
 * (the chart was resized) cannot be merged, so `local` wins outright.
 */
export function mergeProgress(
  base: ProgressGrid,
  local: ProgressGrid,
  remote: ProgressGrid | null,
): ProgressGrid {
  if (!remote || !sameSize(local, remote)) return local;
  if (!sameSize(base, local)) return local;
  let changed = false;
  const out = local.map((row, y) =>
    row.map((v, x) => {
      const keep = v !== base[y][x] ? v : remote[y][x];
      if (keep !== v) changed = true;
      return keep;
    }),
  );
  return changed ? out : local;
}

export function gridsEqual(a: ProgressGrid | null, b: ProgressGrid | null): boolean {
  if (a === b) return true;
  if (!a || !b || !sameSize(a, b)) return false;
  for (let y = 0; y < a.length; y++)
    for (let x = 0; x < a[y].length; x++) if (a[y][x] !== b[y][x]) return false;
  return true;
}

export const encodeGrid = (g: ProgressGrid) => serializeProgress(gridToSnapshot(g));
export function decodeGrid(s: string | null | undefined): ProgressGrid | null {
  if (!s) return null;
  try {
    return snapshotToGrid(deserializeProgress(s));
  } catch {
    return null;
  }
}

const pendingKey = (designId: string) => `lanaria.progressPending.${designId}`;
interface Pending {
  base: string;
  local: string;
}
function readPending(designId: string): Pending | null {
  try {
    const raw = localStorage.getItem(pendingKey(designId));
    return raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    return null;
  }
}
function writePending(designId: string, p: Pending | null) {
  try {
    if (p) localStorage.setItem(pendingKey(designId), JSON.stringify(p));
    else localStorage.removeItem(pendingKey(designId));
  } catch {
    /* storage full or blocked: the server save still runs */
  }
}

export interface ProgressRemote {
  read: (designId: string) => Promise<string | null>;
  write: (designId: string, serialized: string) => Promise<void>;
}

/**
 * Keeps `progress` for `designId` in step with the server. Call
 * `adopt(id, grid)` with the grid just loaded from the server (it folds in
 * any changes this browser still had waiting) and `markSaved` after the whole
 * design is saved; otherwise just update progress as usual and the hook
 * saves it.
 */
export function useProgressSync(opts: {
  designId: string | null;
  progress: ProgressGrid | null;
  setProgress: (update: (cur: ProgressGrid | null) => ProgressGrid | null) => void;
  remote: ProgressRemote;
}) {
  const { designId, progress, setProgress, remote } = opts;
  const baseRef = useRef<{ id: string; grid: ProgressGrid } | null>(null);
  const latest = useRef<ProgressGrid | null>(progress);
  latest.current = progress;
  const busy = useRef(false);
  const again = useRef(false);
  const [state, setState] = useState<SyncState>("saved");
  const remoteRef = useRef(remote);
  remoteRef.current = remote;

  const sync = useCallback(async () => {
    const base = baseRef.current;
    if (!designId || !base || base.id !== designId) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    const startLocal = latest.current;
    try {
      if (!startLocal) return;
      setState("saving");
      const remoteGrid = decodeGrid(await remoteRef.current.read(designId));
      const merged = mergeProgress(base.grid, startLocal, remoteGrid);
      if (!gridsEqual(merged, remoteGrid))
        await remoteRef.current.write(designId, encodeGrid(merged));
      baseRef.current = { id: designId, grid: merged };
      // Marks made elsewhere appear here; marks made here during the save
      // are kept on top.
      if (merged !== startLocal)
        setProgress((cur) => (cur ? mergeProgress(startLocal, cur, merged) : cur));
      if (gridsEqual(latest.current, merged) || latest.current === startLocal)
        writePending(designId, null);
      setState("saved");
    } catch {
      setState(
        typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "pending",
      );
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void sync();
      }
    }
  }, [designId, setProgress]);

  /**
   * The grid just loaded from the server for design `id`. Returns the grid to
   * show: the loaded one with any changes this browser still had waiting.
   */
  const adopt = useCallback((id: string, loaded: ProgressGrid): ProgressGrid => {
    baseRef.current = { id, grid: loaded };
    const p = readPending(id);
    if (!p) return loaded;
    const pBase = decodeGrid(p.base),
      pLocal = decodeGrid(p.local);
    if (!pBase || !pLocal || !sameSize(pLocal, loaded)) {
      writePending(id, null);
      return loaded;
    }
    // Changes made here while offline, on top of whatever the server has now.
    // The change below differs from the base, so it is saved shortly.
    setState("pending");
    return mergeProgress(pBase, pLocal, loaded);
  }, []);

  /** The whole design (progress included) was just saved as `grid`. */
  const markSaved = useCallback((id: string, grid: ProgressGrid | null) => {
    writePending(id, null);
    baseRef.current = grid ? { id, grid } : null;
    setState("saved");
  }, []);

  // Local change: remember it in this browser at once, save to the server
  // after a short pause.
  useEffect(() => {
    const base = baseRef.current;
    if (!designId || !progress || !base || base.id !== designId) return;
    if (gridsEqual(progress, base.grid)) return;
    writePending(designId, { base: encodeGrid(base.grid), local: encodeGrid(progress) });
    setState((s) => (s === "offline" ? s : "pending"));
    const t = setTimeout(() => void sync(), 1500);
    return () => clearTimeout(t);
  }, [progress, designId, sync]);

  // Back online, back to the tab, or leaving it: catch up.
  useEffect(() => {
    if (!designId) return;
    const kick = () => void sync();
    const onVisibility = () => void sync();
    window.addEventListener("online", kick);
    window.addEventListener("focus", kick);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", kick);
      window.removeEventListener("focus", kick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [designId, sync]);

  return { state, adopt, markSaved };
}

/** A fresh grid sized to the chart, or the saved one when it still fits. */
export function loadedGrid(
  serialized: string | null | undefined,
  width: number,
  height: number,
): { grid: ProgressGrid; mismatch: boolean } {
  const g = decodeGrid(serialized);
  if (g && g.length === height && (g[0]?.length ?? 0) === width)
    return { grid: g, mismatch: false };
  return { grid: makeProgressGrid(width, height), mismatch: !!serialized };
}
