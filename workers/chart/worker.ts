// Cloudflare Worker that runs the chart engine (supabase/functions/chart)
// unchanged. Cloudflare allows far more processing per chart than Supabase's
// 2 seconds.
import * as shim from "./shim.ts";
import "../../supabase/functions/chart/index.ts";

export default {
  async fetch(req: Request, workerEnv: Record<string, unknown>): Promise<Response> {
    for (const [k, v] of Object.entries(workerEnv)) if (typeof v === "string") shim.env[k] = v;
    if (!shim.handler) return new Response("engine not loaded", { status: 500 });
    return shim.handler(req);
  },
};
