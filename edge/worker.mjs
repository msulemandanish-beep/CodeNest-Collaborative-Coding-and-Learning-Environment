// Worker entry point.
//
// Active routes:
//   /api/health   liveness probe
//   /api/v2/*     the application API (see private-api.mjs)
// Any other /api/* path belonged to the retired guest pilot and answers 410.
// Everything outside /api/ is served from the static-assets binding (the built SPA).
import { DurableObject } from "cloudflare:workers";
import { privateApi } from "./private-api.mjs";
import { transportHeaders } from "./private-common.mjs";

export { PasswordBox } from "./accounts.mjs";
export { PrivateRoom } from "./room.mjs";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...transportHeaders },
  });

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (pathname.startsWith("/api/v2/")) return privateApi(req, env);
    if (req.method === "GET" && pathname === "/api/health")
      return json({ ok: true, service: "codenest", release: env.RELEASE, ai: "local-only" });
    return json({ error: "This guest endpoint has retired. Sign in to the private workspace." }, 410);
  },
};

// Rate-limit and quota counters. Each counter is a row in the object's SQLite storage and
// expires with its window, so no background timer is needed. Used through `quota()` in
// private-common.mjs.
export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS counters(key TEXT PRIMARY KEY, count INTEGER, expires INTEGER)",
    );
    this.sql.exec("CREATE INDEX IF NOT EXISTS counters_expiry ON counters(expires)");
  }
  async fetch(req) {
    const { key, limit, windowMs } = await req.json(),
      now = Date.now();
    this.sql.exec("DELETE FROM counters WHERE expires<=?", now);
    const row = this.sql.exec("SELECT count FROM counters WHERE key=?", key).toArray()[0];
    if ((row?.count || 0) >= limit) return json({ error: "quota" }, 429);
    this.sql.exec(
      "INSERT INTO counters VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",
      key,
      now + windowMs,
    );
    return json({ ok: true });
  }
}

// Retired guest-pilot room. It serves no traffic, but the class must stay exported and bound
// (ROOMS): wrangler.jsonc migration "v1" created it, and removing a Durable Object class
// requires a `deleted_classes` migration that destroys its stored data. Delete it
// deliberately in a separate release, not as part of a cleanup.
export class Room extends DurableObject {
  async fetch() {
    return json({ error: "This guest room has retired." }, 410);
  }
}
