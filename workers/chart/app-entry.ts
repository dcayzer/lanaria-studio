// The chart engine as a function the app's own Worker calls (src/server.ts).
import * as shim from "./shim.ts";
import "../../supabase/functions/chart/index.ts";

export async function runChart(req: Request, vars: Record<string, string | undefined>): Promise<Response> {
  for (const [k, v] of Object.entries(vars)) if (typeof v === "string") shim.env[k] = v;
  if (!shim.handler) return new Response(JSON.stringify({ error: "Chart engine not loaded" }), { status: 500 });
  return shim.handler(req);
}
