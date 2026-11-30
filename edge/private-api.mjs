import { authRoute, accountRoute, session, publicAccount } from "./accounts.mjs";
import { json, redirect, fail, body, origin, quota, DAY } from "./private-common.mjs";
import { digest } from "../shared/crypto.mjs";
async function forward(req, env, roomId, user, action, data) {
  const headers = {
    "x-account-id": user.id,
    "x-session-hash": user.session_hash,
    "x-session-expires": String(user.expires_at),
  };
  if (action === "socket") headers.Upgrade = "websocket";
  return env.PRIVATE_ROOMS.getByName(roomId).fetch("https://room/" + action, {
    method: action === "socket" ? "GET" : "POST",
    headers,
    body: action === "socket" ? undefined : JSON.stringify(data || {}),
  });
}
async function roomCapacity(env, id) {
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM private_memberships WHERE account_id=?")
    .bind(id)
    .first();
  if (count.total >= 40) fail("This pilot supports 40 saved rooms per account.", 409);
}
async function purgeRetiredRooms(env) {
  let rows;
  try {
    rows = await env.DB.prepare("SELECT room_id FROM retired_room_ids LIMIT 25").all();
  } catch {
    return;
  }
  for (const row of rows.results) {
    const response = await env.PRIVATE_ROOMS.getByName(row.room_id).fetch("https://room/purge", {
      method: "POST",
      headers: { "x-account-id": "workspace-reset" },
      body: "{}",
    });
    if (response.status < 500)
      await env.DB.prepare("DELETE FROM retired_room_ids WHERE room_id=?").bind(row.room_id).run();
  }
}
export async function privateApi(req, env) {
  const path = new URL(req.url).pathname.slice("/api/v2".length);
  try {
    if (req.method !== "GET" || req.headers.get("Upgrade") === "websocket") origin(req);
    const auth = await authRoute(req, env, path);
    if (auth) return auth;
    const user = await session(req, env);
    if (path === "/me") await purgeRetiredRooms(env);
    const account = await accountRoute(req, env, path, user);
    if (account) return account;
    if (path === "/rooms" && req.method === "POST") {
      await roomCapacity(env, user.id);
      await quota(env, "rooms:" + user.id, 50);
      await quota(env, "private-rooms-day", 200);
      await quota(env, "private-rooms-total", 5000, 10 * 365 * DAY);
      const data = await body(req, 650000),
        roomId = data.roomId;
      if (typeof roomId !== "string" || !/^[a-f0-9-]{36}$/.test(roomId)) fail("Invalid room identifier");
      if (typeof data.invite !== "string" || !/^[\w-]{43}$/.test(data.invite)) fail("Invalid invitation");
      data.inviteHash = await digest(data.invite);
      delete data.invite;
      data.name = (await publicAccount(env, user)).name;
      const res = await forward(req, env, roomId, user, "init", data);
      if (!res.ok) return res;
      await env.DB.prepare("INSERT INTO private_memberships VALUES(?,?,?)")
        .bind(user.id, roomId, Date.now())
        .run();
      return json({ roomId }, 201);
    }
    const match = path.match(/^\/rooms\/([a-f0-9-]{36})\/(join|state|socket|invite|remove|task)$/);
    if (match) {
      const [, roomId, action] = match;
      if (req.method !== (["socket", "state"].includes(action) ? "GET" : "POST"))
        fail("Method not allowed", 405);
      const data = req.method === "POST" ? await body(req, 650000) : {};
      if (action === "join") {
        const existing = await env.DB.prepare(
          "SELECT 1 AS ok FROM private_memberships WHERE account_id=? AND room_id=?",
        )
          .bind(user.id, roomId)
          .first();
        if (!existing) await roomCapacity(env, user.id);
        if (typeof data.invite === "string" && /^[\w-]{43}$/.test(data.invite))
          data.inviteHash = await digest(data.invite);
        delete data.invite;
        data.name = (await publicAccount(env, user)).name;
      }
      const result = await forward(req, env, roomId, user, action, data);
      if (action === "join" && result.ok)
        await env.DB.prepare("INSERT OR IGNORE INTO private_memberships VALUES(?,?,?)")
          .bind(user.id, roomId, Date.now())
          .run();
      return result;
    }
    fail("Not found", 404);
  } catch (error) {
    if (path === "/auth/google/callback") return redirect("/login?signin=failed");
    // Never log request paths/query strings, profiles, credentials or workspace content.
    return json(
      { error: error.status ? error.message : "CodeNest is temporarily unavailable. Please retry." },
      error.status || 503,
    );
  }
}
