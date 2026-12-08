// Lets the Supabase (Deno) chart engine run unchanged as a Cloudflare Worker:
// Deno.env reads the Worker's settings, Deno.serve hands over the handler.
export let handler: ((req: Request) => Promise<Response>) | null = null;
export const env: Record<string, string> = {};
(globalThis as any).Deno = {
  env: { get: (k: string) => env[k] },
  serve: (h: (req: Request) => Promise<Response>) => { handler = h; },
};
