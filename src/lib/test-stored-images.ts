// Run: bun run src/lib/test-stored-images.ts
import assert from "node:assert/strict";
import { storagePath } from "./stored-images";

assert.equal(
  storagePath("https://klgffwzvnketxopqufbx.supabase.co/storage/v1/object/sign/designs/uploads/1784922395132-4evh0e.png?token=abc"),
  "uploads/1784922395132-4evh0e.png",
);
assert.equal(storagePath("uploads/1.png"), "uploads/1.png");
assert.equal(
  storagePath("0b7c3f8e-1d2a-4c5b-9e8f-112233445566/17651-ab12cd.png"),
  "0b7c3f8e-1d2a-4c5b-9e8f-112233445566/17651-ab12cd.png",
);
assert.equal(storagePath("data:image/png;base64,AAAA"), null);
assert.equal(storagePath("blob:https://x/1"), null);
assert.equal(storagePath("https://example.com/a.png"), null);
assert.equal(storagePath(null), null);
console.log("stored-images: all checks passed");
