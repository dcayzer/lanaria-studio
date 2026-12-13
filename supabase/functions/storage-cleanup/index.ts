// Removes pictures that no saved design, motif or order uses, once they are
// 14 days old (see unused_design_images). Called every two days by the
// keep-supabase-awake workflow. Safe to call at any time: it can only remove
// what the schedule would remove anyway.

const DAYS = 14;
const PER_RUN = 500;
const BATCH = 100;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Use POST", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return Response.json({ error: "not configured" }, { status: 500 });
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

  const list = await fetch(`${url}/rest/v1/rpc/unused_design_images`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_days: DAYS, p_limit: PER_RUN }),
  });
  if (!list.ok) {
    console.error("could not list unused pictures", list.status, (await list.text()).slice(0, 300));
    return Response.json({ error: "list failed" }, { status: 502 });
  }
  const names = ((await list.json()) as { name: string }[]).map((r) => r.name);

  let removed = 0;
  for (let i = 0; i < names.length; i += BATCH) {
    const res = await fetch(`${url}/storage/v1/object/designs`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ prefixes: names.slice(i, i + BATCH) }),
    });
    if (!res.ok) {
      console.error("could not remove pictures", res.status, (await res.text()).slice(0, 300));
      break;
    }
    removed += ((await res.json()) as unknown[]).length;
  }
  console.log(`storage cleanup: ${removed} of ${names.length} unused pictures removed`);
  return Response.json({ removed, found: names.length, more: names.length === PER_RUN });
});
