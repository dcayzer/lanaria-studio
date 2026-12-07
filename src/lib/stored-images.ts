// Pictures kept with saved designs.
//
// Saved rows store the picture's place in storage (a path such as
// "<user id>/1765100000000-ab12cd.png"), never a signed link: signed links
// expire, so a fresh one is made each time the design is shown or opened.
// Older rows hold full signed links, some from the project's previous
// address; storagePath() reads the path out of those too, so they keep
// working without being rewritten.
//
// Working pictures (uploads, tuning, the picture sent to the chart engine)
// stay in the browser as data URLs and are stored only when a design is
// saved. Anything in storage that no saved design, motif or order uses is
// removed after 14 days by the storage-cleanup function.

import { supabase } from "@/integrations/supabase/client";

const BUCKET = "designs";
const LINK_SECONDS = 60 * 60 * 24; // a day: long enough for a session, never stored

const PATH_RE = /^(?:uploads|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[^?#\s]+$/i;
const URL_RE = /\/storage\/v1\/object\/(?:sign|public|authenticated)\/designs\/([^?#]+)/;

/** The storage path behind a saved reference, or null if it is not one of ours. */
export function storagePath(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (PATH_RE.test(ref)) return ref;
  const m = ref.match(URL_RE);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Fresh links for many saved references at once; unknown references map to themselves. */
export async function freshLinks(refs: (string | null | undefined)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const paths = new Map<string, string>(); // path -> ref
  for (const ref of refs) {
    if (!ref) continue;
    const path = storagePath(ref);
    if (path) paths.set(path, ref);
    else out.set(ref, ref);
  }
  if (paths.size === 0) return out;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls([...paths.keys()], LINK_SECONDS);
  if (error) console.warn("Could not refresh picture links", error);
  for (const item of data ?? []) {
    const ref = item.path ? paths.get(item.path) : undefined;
    if (ref && item.signedUrl) out.set(ref, item.signedUrl);
  }
  return out;
}

export async function freshLink(ref: string | null | undefined): Promise<string | null> {
  if (!ref) return null;
  return (await freshLinks([ref])).get(ref) ?? null;
}

/** Replace each row's stored thumbnail reference with a working link. */
export async function withFreshThumbnails<T extends { thumbnail_url: string | null }>(rows: T[]): Promise<T[]> {
  const links = await freshLinks(rows.map((r) => r.thumbnail_url));
  return rows.map((r) => (r.thumbnail_url ? { ...r, thumbnail_url: links.get(r.thumbnail_url) ?? null } : r));
}

async function toBlob(source: HTMLCanvasElement | string): Promise<Blob> {
  if (typeof source !== "string") {
    return new Promise((resolve, reject) =>
      source.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), "image/png"),
    );
  }
  const res = await fetch(source); // data: and blob: URLs
  if (!res.ok) throw new Error("Could not read image");
  return res.blob();
}

/** Store a picture under the signed-in person's folder; returns its path. */
export async function storeImage(source: HTMLCanvasElement | string, userId: string): Promise<string> {
  const blob = await toBlob(source);
  const type = blob.type && blob.type.startsWith("image/") ? blob.type : "image/png";
  const ext = type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png";
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw error;
  return path;
}

/**
 * The reference to save for a picture in use: an existing storage picture
 * keeps its path; a picture only held in the browser is stored now. Each
 * distinct picture is stored once per page visit, however often it is saved.
 */
export async function referenceForSave(
  url: string | null | undefined,
  userId: string,
  stored: Map<string, string>,
): Promise<string | null> {
  if (!url) return null;
  const path = storagePath(url);
  if (path) return path;
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    const known = stored.get(url);
    if (known) return known;
    const saved = await storeImage(url, userId);
    stored.set(url, saved);
    return saved;
  }
  return url;
}
