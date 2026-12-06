// Who may generate, and how many images. Limits can be changed without a code
// change through the FREE_IMAGES and DAILY_IMAGE_CAP function secrets.

export const MESSAGES = {
  signin: "Please sign in to generate images. You can upload your own picture without signing in.",
  allowance: "You have used your free images. You can still upload your own picture.",
  daily: "Image generation has reached today's limit. Please try again tomorrow, or upload your own picture.",
  unavailable: "Image generation is temporarily unavailable. Please try again shortly.",
};

export type Code = keyof typeof MESSAGES;
export type Reservation =
  | { ok: true; id: number; remaining: number | null }
  | { ok: false; code: Code; status: number };

const refuse = (code: Code, status: number): Reservation => ({ ok: false, code, status });

function setting(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  const v = Number(raw);
  return raw && Number.isInteger(v) && v >= 0 ? v : fallback;
}

function service() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase service settings are missing");
  return { url, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" } };
}

/** Anything that cannot be checked is refused, so a fault never costs money. */
export async function reserve(req: Request): Promise<Reservation> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return refuse("signin", 401);
  try {
    const { url, headers } = service();
    const who = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: headers.apikey, Authorization: authorization },
    });
    // No session, an expired one, or the app's public key in place of a
    // session: all mean the person needs to sign in.
    if (who.status >= 400 && who.status < 500) return refuse("signin", 401);
    if (!who.ok) throw new Error(`user check ${who.status}`);
    const user = await who.json();
    if (!user?.id || user.is_anonymous || !user.email_confirmed_at) return refuse("signin", 401);

    const res = await fetch(`${url}/rest/v1/rpc/reserve_generation`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_user: user.id,
        p_free: setting("FREE_IMAGES", 5),
        p_daily: setting("DAILY_IMAGE_CAP", 50),
      }),
    });
    if (!res.ok) throw new Error(`limit check ${res.status}`);
    const out = await res.json();
    if (out.ok === true) return { ok: true, id: out.id, remaining: out.remaining };
    return refuse(out.reason === "allowance" ? "allowance" : "daily", 429);
  } catch (err) {
    console.error("image limit check failed", String(err).slice(0, 300));
    return refuse("unavailable", 503);
  }
}

export async function release(id: number): Promise<void> {
  try {
    const { url, headers } = service();
    await fetch(`${url}/rest/v1/rpc/release_generation`, {
      method: "POST",
      headers,
      body: JSON.stringify({ p_id: id }),
    });
  } catch (err) {
    console.error("could not return unused image", String(err).slice(0, 300));
  }
}
