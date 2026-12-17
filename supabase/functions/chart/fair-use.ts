// Fair-use safeguard: each account may make up to 200 charts a day. The count
// is kept by the reserve_chart database function, using the caller's own
// sign-in, so no private key is needed. If the check cannot be reached the
// chart goes ahead: this guards against scripted misuse, not cost.

export const FAIR_USE_MESSAGE =
  "You've reached today's charting limit. It resets at midnight. If you need more, please contact us.";

/** Returns false only when a signed-in account is over today's limit. */
export async function withinFairUse(req: Request): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  // No sign-in, or the app's public key in place of one: nothing to count.
  if (!url || !key || !token || token === key) return true;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/reserve_chart`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!res.ok) return true;
    const out = await res.json();
    return out?.ok !== false;
  } catch {
    return true;
  }
}
