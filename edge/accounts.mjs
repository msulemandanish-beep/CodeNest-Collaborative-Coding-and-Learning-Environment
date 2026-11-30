import { DurableObject } from "cloudflare:workers";
import { argon2id } from "@noble/hashes/argon2.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { base64, unbase64, utf8, random, digest, same } from "../shared/crypto.mjs";
import {
  json,
  redirect,
  fail,
  body,
  pack,
  unpack,
  index,
  quota,
  DAY,
  normalEmail,
  cookie,
  cookieValue,
} from "./private-common.mjs";
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const PASSWORD_MESSAGE = `Use a password between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters.`;
const validPassword = (value) =>
  typeof value === "string" && value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX;
const PASSWORD_OPTIONS = { t: 2, m: 19456, p: 1, dkLen: 32, maxmem: 32 * 1024 * 1024 };
export class PasswordBox extends DurableObject {
  async fetch(req) {
    const { password, salt } = await req.json();
    if (typeof password !== "string" || password.length > 128 || typeof salt !== "string")
      return json({ error: "Invalid credential" }, 400);
    // Synchronous memory-hard work serializes within each object. No password is persisted.
    const result = argon2id(utf8(password), unbase64(salt), PASSWORD_OPTIONS);
    return json({ hash: base64(result) });
  }
}
async function passwordHash(env, accountId, password, salt) {
  const result = await env.PASSWORDS.getByName(accountId).fetch("https://password/hash", {
    method: "POST",
    body: JSON.stringify({ password, salt }),
  });
  if (!result.ok) fail("Password verification is temporarily unavailable.", 503);
  return (await result.json()).hash;
}
export async function session(req, env) {
  const raw = cookieValue(req, "cn_account");
  if (!raw || !/^[\w-]{43}$/.test(raw)) fail("Sign in to continue.", 401);
  const sessionHash = await digest(raw);
  const account = await env.DB.prepare(
    "SELECT a.*,s.hash AS session_hash,s.expires_at,s.authenticated_at FROM account_sessions s JOIN accounts a ON a.id=s.account_id AND a.auth_version=s.auth_version WHERE s.hash=? AND s.expires_at>?",
  )
    .bind(sessionHash, Date.now())
    .first();
  if (!account) fail("Your session expired. Please sign in again.", 401);
  return account;
}
export async function issueSession(req, env, account, authenticatedAt = Date.now()) {
  const raw = random(),
    hash = await digest(raw),
    expires = Date.now() + 7 * DAY;
  await env.DB.prepare("DELETE FROM account_sessions WHERE expires_at<=?").bind(Date.now()).run();
  await env.DB.prepare("INSERT INTO account_sessions VALUES(?,?,?,?,?)")
    .bind(hash, account.id, account.auth_version, expires, authenticatedAt)
    .run();
  return cookie(req, "cn_account", raw, 7 * 86400);
}
export async function publicAccount(env, account) {
  const profile = await unpack(env, account.profile_cipher, "profile:" + account.id);
  return { id: account.id, ...profile, hasPassword: !!account.password_cipher, hasMfa: !!account.mfa_cipher };
}
export async function upsertGoogle(env, claims) {
  if (claims.email_verified !== true || !claims.sub) fail("A verified Google account is required.", 403);
  // Google is authoritative for Gmail and Google Workspace addresses. Do not
  // treat historical third-party email verification as current ownership.
  const email = normalEmail(claims.email);
  if (!email.endsWith("@gmail.com") && !claims.hd)
    fail("Use a Gmail or Google Workspace account for the free pilot.", 403);
  const emailIndex = await index(env, "email", email),
    googleIndex = await index(env, "google", claims.sub);
  let account = await env.DB.prepare("SELECT * FROM accounts WHERE google_index=?").bind(googleIndex).first();
  const collision = await env.DB.prepare("SELECT id FROM accounts WHERE email_index=?")
    .bind(emailIndex)
    .first();
  if (collision && collision.id !== account?.id)
    fail("This email is already linked to another account. Automatic linking is disabled.", 409);
  const id = account?.id || crypto.randomUUID();
  const existing = account ? await unpack(env, account.profile_cipher, "profile:" + id) : null;
  const profile = {
    email,
    name:
      existing?.name ||
      String(claims.name || email.split("@")[0])
        .trim()
        .slice(0, 32),
  };
  if (account) {
    await env.DB.prepare("UPDATE accounts SET email_index=?,profile_cipher=? WHERE id=?")
      .bind(emailIndex, await pack(env, profile, "profile:" + id), id)
      .run();
  } else {
    await quota(env, "accounts-total", 1000, 10 * 365 * DAY);
    await quota(env, "accounts-day", 100);
    try {
      await env.DB.prepare(
        "INSERT INTO accounts(id,email_index,google_index,profile_cipher,created_at) VALUES(?,?,?,?,?)",
      )
        .bind(id, emailIndex, googleIndex, await pack(env, profile, "profile:" + id), Date.now())
        .run();
    } catch {
      fail("This account already exists. Please sign in again.", 409);
    }
  }
  account = await env.DB.prepare("SELECT * FROM accounts WHERE id=?").bind(id).first();
  return account;
}
async function authenticationQuota(req, env, email = "") {
  const ip = await index(env, "ip", req.headers.get("CF-Connecting-IP") || "local");
  await quota(env, "auth-ip:" + ip, 30, 3600000);
  await quota(env, "auth-day", 1000);
  if (email) await quota(env, "auth-email:" + (await index(env, "email", email)), 10, 15 * 60000);
}
async function totpValid(secret, code, lastStep = -1) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const key = await crypto.subtle.importKey("raw", unbase64(secret), { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const now = Math.floor(Date.now() / 30000);
  for (const step of [now, now - 1, now + 1]) {
    if (step <= lastStep) continue;
    const counter = new Uint8Array(8);
    new DataView(counter.buffer).setBigUint64(0, BigInt(step));
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter)),
      o = mac[19] & 15;
    const expected = String(
      (((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3]) % 1000000,
    ).padStart(6, "0");
    if (same(expected, code)) return step;
  }
  return null;
}
async function verifyMfa(env, account, code) {
  if (!account.mfa_cipher) return;
  const data = await unpack(env, account.mfa_cipher, "mfa:" + account.id);
  if (typeof code === "string" && /^[\w-]{16}$/.test(code.trim())) {
    const hash = await digest(code.trim());
    if (!data.recovery?.includes(hash)) fail("That recovery code is invalid or has already been used.", 401);
    data.recovery = data.recovery.filter((value) => value !== hash);
    const result = await env.DB.prepare("UPDATE accounts SET mfa_cipher=? WHERE id=? AND mfa_cipher=?")
      .bind(await pack(env, data, "mfa:" + account.id), account.id, account.mfa_cipher)
      .run();
    if (result.meta.changes !== 1) fail("Recovery settings changed. Sign in again.", 401);
    return;
  }
  const step = await totpValid(data.secret, code, account.mfa_last_step);
  if (step === null) fail("A valid authenticator code is required.", 401);
  const res = await env.DB.prepare("UPDATE accounts SET mfa_last_step=? WHERE id=? AND mfa_last_step<?")
    .bind(step, account.id, step)
    .run();
  if (res.meta.changes !== 1) fail("That code was already used. Wait for the next code.", 401);
}
export async function authRoute(req, env, path) {
  const url = new URL(req.url);
  if (path === "/auth/config" && req.method === "GET")
    return json({
      googleConfigured: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      signup: "email-password-or-google",
      release: env.RELEASE,
    });
  if (path === "/auth/password/register" && req.method === "POST") {
    const data = await body(req, 4000),
      email = normalEmail(data.email),
      name = String(data.name || "").trim(),
      password = data.password;
    await authenticationQuota(req, env, email);
    if (!name || name.length > 32) fail("Use a name between 1 and 32 characters.");
    if (!validPassword(password)) fail(PASSWORD_MESSAGE);
    await quota(env, "accounts-total", 1000, 10 * 365 * DAY);
    await quota(env, "accounts-day", 100);
    const id = crypto.randomUUID(),
      salt = random(16),
      hash = await passwordHash(env, id, password, salt),
      profile = await pack(env, { email, name }, "profile:" + id),
      passwordCipher = await pack(
        env,
        { algorithm: "argon2id", salt, hash, ...PASSWORD_OPTIONS },
        "password:" + id,
      );
    try {
      await env.DB.prepare(
        "INSERT INTO accounts(id,email_index,profile_cipher,password_cipher,created_at) VALUES(?,?,?,?,?)",
      )
        .bind(id, await index(env, "email", email), profile, passwordCipher, Date.now())
        .run();
    } catch {
      fail("An account with this email may already exist. Sign in instead or use Google.", 409);
    }
    const account = await env.DB.prepare("SELECT * FROM accounts WHERE id=?").bind(id).first();
    return json({ ok: true }, 201, { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/auth/google/start" && req.method === "GET") {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
      fail("Google sign-in is being configured. Please try again later.", 503);
    await authenticationQuota(req, env);
    const state = random(),
      nonce = random(),
      verifier = random(),
      expires = Date.now() + 10 * 60000;
    await env.DB.prepare("DELETE FROM oauth_requests WHERE expires_at<=?").bind(Date.now()).run();
    await env.DB.prepare("INSERT INTO oauth_requests VALUES(?,?,?)")
      .bind(await digest(state), await pack(env, { nonce, verifier }, "oauth"), expires)
      .run();
    const target = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    target.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: url.origin + "/api/v2/auth/google/callback",
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: await digest(verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return redirect(target.href, { "Set-Cookie": cookie(req, "cn_oauth", state, 600) });
  }
  if (path === "/auth/google/callback" && req.method === "GET") {
    const state = url.searchParams.get("state");
    if (!state || !same(state, cookieValue(req, "cn_oauth")))
      fail("The sign-in request expired. Start again.", 401);
    const row = await env.DB.prepare(
      "DELETE FROM oauth_requests WHERE hash=? AND expires_at>? RETURNING cipher",
    )
      .bind(await digest(state), Date.now())
      .first();
    if (!row || !url.searchParams.get("code")) fail("Google sign-in was cancelled or expired.", 401);
    const attempt = await unpack(env, row.cipher, "oauth");
    const result = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: url.searchParams.get("code"),
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: url.origin + "/api/v2/auth/google/callback",
        grant_type: "authorization_code",
        code_verifier: attempt.verifier,
      }),
    });
    if (!result.ok) fail("Google sign-in could not be completed. Start again.", 401);
    const tokens = await result.json();
    const { payload } = await jwtVerify(tokens.id_token, googleKeys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.GOOGLE_CLIENT_ID,
      algorithms: ["RS256"],
    });
    if (payload.nonce !== attempt.nonce) fail("Invalid sign-in response.", 401);
    const account = await upsertGoogle(env, payload);
    if (account.mfa_cipher) {
      const challenge = random();
      await env.DB.prepare("INSERT INTO oauth_requests VALUES(?,?,?)")
        .bind(
          await digest(challenge),
          await pack(env, { accountId: account.id }, "mfa-login"),
          Date.now() + 5 * 60000,
        )
        .run();
      return redirect("/login?mfa=1", { "Set-Cookie": cookie(req, "cn_mfa", challenge, 300) });
    }
    return redirect("/rooms", { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/auth/mfa/login" && req.method === "POST") {
    await authenticationQuota(req, env);
    const data = await body(req, 2000),
      challenge = cookieValue(req, "cn_mfa");
    if (!challenge) fail("Restart Google sign-in.", 401);
    const row = await env.DB.prepare("SELECT cipher FROM oauth_requests WHERE hash=? AND expires_at>?")
      .bind(await digest(challenge), Date.now())
      .first();
    if (!row) fail("Restart Google sign-in.", 401);
    const pending = await unpack(env, row.cipher, "mfa-login"),
      account = await env.DB.prepare("SELECT * FROM accounts WHERE id=?").bind(pending.accountId).first();
    await verifyMfa(env, account, data.code);
    await env.DB.prepare("DELETE FROM oauth_requests WHERE hash=?")
      .bind(await digest(challenge))
      .run();
    return json({ ok: true }, 200, { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/auth/password/login" && req.method === "POST") {
    const data = await body(req, 3000),
      email = normalEmail(data.email);
    await authenticationQuota(req, env, email);
    if (typeof data.password !== "string" || data.password.length > 128)
      fail("Email or password is incorrect.", 401);
    const account = await env.DB.prepare("SELECT * FROM accounts WHERE email_index=?")
      .bind(await index(env, "email", email))
      .first();
    const verifier = account?.password_cipher
      ? await unpack(env, account.password_cipher, "password:" + account.id)
      : { salt: random(16), hash: random() };
    const actual = await passwordHash(env, account?.id || "unknown", data.password, verifier.salt);
    if (!account?.password_cipher || !same(actual, verifier.hash))
      fail("Email or password is incorrect.", 401);
    await verifyMfa(env, account, data.code);
    return json({ ok: true }, 200, { "Set-Cookie": await issueSession(req, env, account) });
  }
  return null;
}
export async function accountRoute(req, env, path, account) {
  if (path === "/me" && req.method === "GET") {
    const [rooms, progress] = await env.DB.batch([
      env.DB.prepare(
        "SELECT room_id,created_at FROM private_memberships WHERE account_id=? ORDER BY created_at DESC LIMIT 50",
      ).bind(account.id),
      env.DB.prepare(
        "SELECT item_id,data_json,version,updated_at FROM private_progress WHERE account_id=?",
      ).bind(account.id),
    ]);
    return json({
      user: await publicAccount(env, account),
      rooms: rooms.results,
      progress: progress.results.map(({ data_json, ...p }) => ({ ...p, data: JSON.parse(data_json) })),
    });
  }
  if (path === "/auth/logout" && req.method === "POST") {
    await env.DB.prepare("DELETE FROM account_sessions WHERE hash=?").bind(account.session_hash).run();
    await revokeRooms(env, account.id, account.session_hash);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "cn_account", "") });
  }
  if (path === "/auth/logout-all" && req.method === "POST") {
    await env.DB.batch([
      env.DB.prepare("UPDATE accounts SET auth_version=auth_version+1 WHERE id=?").bind(account.id),
      env.DB.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(account.id),
    ]);
    await revokeRooms(env, account.id);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "cn_account", "") });
  }
  if (path === "/account/profile" && req.method === "POST") {
    const data = await body(req, 3000),
      name = String(data.name || "").trim();
    if (!name || name.length > 32) fail("Use a name between 1 and 32 characters.");
    const profile = await unpack(env, account.profile_cipher, "profile:" + account.id);
    profile.name = name;
    await env.DB.prepare("UPDATE accounts SET profile_cipher=? WHERE id=?")
      .bind(await pack(env, profile, "profile:" + account.id), account.id)
      .run();
    return json({ ok: true });
  }
  if (path === "/account/password" && req.method === "POST") {
    const data = await body(req, 3000);
    await authenticationQuota(req, env);
    if (Date.now() - account.authenticated_at > 10 * 60000)
      fail("Sign in again before changing your password.", 403);
    if (!validPassword(data.password)) fail(PASSWORD_MESSAGE);
    const salt = random(16),
      hash = await passwordHash(env, account.id, data.password, salt);
    await env.DB.batch([
      env.DB.prepare("UPDATE accounts SET password_cipher=?,auth_version=auth_version+1 WHERE id=?").bind(
        await pack(env, { algorithm: "argon2id", salt, hash, ...PASSWORD_OPTIONS }, "password:" + account.id),
        account.id,
      ),
      env.DB.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(account.id),
    ]);
    await revokeRooms(env, account.id);
    account.auth_version++;
    return json({ ok: true }, 200, { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/account/mfa" && req.method === "POST") {
    if (Date.now() - account.authenticated_at > 10 * 60000)
      fail("Sign in again before changing two-step verification.", 403);
    const data = await body(req, 3000);
    await authenticationQuota(req, env);
    if (account.mfa_cipher)
      fail("Two-step verification is already enabled. Keep your authenticator backup safe.", 409);
    if (typeof data.secret !== "string" || unbase64(data.secret).length !== 20)
      fail("Invalid authenticator secret");
    const step = await totpValid(data.secret, data.code);
    if (step === null) fail("That authenticator code is incorrect.");
    const recoveryCodes = Array.from({ length: 8 }, () => random(12)),
      recovery = await Promise.all(recoveryCodes.map(digest));
    const update = await env.DB.prepare(
      "UPDATE accounts SET mfa_cipher=?,mfa_last_step=?,auth_version=auth_version+1 WHERE id=? AND mfa_cipher IS NULL",
    )
      .bind(await pack(env, { secret: data.secret, recovery }, "mfa:" + account.id), step, account.id)
      .run();
    if (update.meta.changes !== 1) fail("Two-step settings changed. Sign in again.", 409);
    await env.DB.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(account.id).run();
    await revokeRooms(env, account.id);
    account.auth_version++;
    return json({ ok: true, recoveryCodes }, 200, { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/account/mfa/disable" && req.method === "POST") {
    if (Date.now() - account.authenticated_at > 10 * 60000)
      fail("Sign in again before changing two-step verification.", 403);
    const data = await body(req, 2000);
    await authenticationQuota(req, env);
    if (!account.mfa_cipher) fail("Two-step verification is not enabled.", 409);
    await verifyMfa(env, account, data.code);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE accounts SET mfa_cipher=NULL,mfa_last_step=-1,auth_version=auth_version+1 WHERE id=?",
      ).bind(account.id),
      env.DB.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(account.id),
    ]);
    await revokeRooms(env, account.id);
    account.auth_version++;
    return json({ ok: true }, 200, { "Set-Cookie": await issueSession(req, env, account) });
  }
  if (path === "/progress" && req.method === "POST") {
    const data = await body(req, 70000);
    await quota(env, "progress:" + account.id, 300, 3600000);
    await quota(env, "progress-day", 5000);
    if (
      typeof data.itemId !== "string" ||
      !/^mission-(10|[1-9])$/.test(data.itemId) ||
      !data.data ||
      typeof data.data !== "object" ||
      Array.isArray(data.data) ||
      JSON.stringify(data.data).length > 65000 ||
      !Number.isSafeInteger(data.version)
    )
      fail("Invalid progress");
    const serialized = JSON.stringify(data.data);
    const result = await env.DB.prepare(
      "INSERT INTO private_progress(account_id,item_id,data_json,version,updated_at) SELECT ?,?,?,1,? WHERE ?=0 ON CONFLICT(account_id,item_id) DO NOTHING",
    )
      .bind(account.id, data.itemId, serialized, Date.now(), data.version)
      .run();
    if (result.meta.changes === 1) return json({ version: 1 });
    const update = await env.DB.prepare(
      "UPDATE private_progress SET data_json=?,version=version+1,updated_at=? WHERE account_id=? AND item_id=? AND version=?",
    )
      .bind(serialized, Date.now(), account.id, data.itemId, data.version)
      .run();
    if (update.meta.changes !== 1)
      fail("Progress changed on another device. Refresh to merge your work.", 409);
    return json({ version: data.version + 1 });
  }
  return null;
}
async function revokeRooms(env, id, sessionHash) {
  const rows = await env.DB.prepare("SELECT room_id FROM private_memberships WHERE account_id=? LIMIT 50")
    .bind(id)
    .all();
  await Promise.all(
    rows.results.map((row) =>
      env.PRIVATE_ROOMS.getByName(row.room_id).fetch("https://room/revoke", {
        method: "POST",
        headers: { "x-account-id": id },
        body: JSON.stringify({ sessionHash }),
      }),
    ),
  );
}
