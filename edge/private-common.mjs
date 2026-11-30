import { aesKey, encrypt, decrypt, keyedIndex } from "../shared/crypto.mjs";
export const DAY = 86400000;
export const transportHeaders = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...transportHeaders,
      ...headers,
    },
  });
export const redirect = (location, headers = {}) =>
  new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store", ...transportHeaders, ...headers },
  });
export function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}
export function origin(req) {
  if (req.headers.get("Origin") !== new URL(req.url).origin)
    fail("This request did not come from CodeNest.", 403);
}
export async function body(req, max = 250000) {
  if (!req.headers.get("Content-Type")?.startsWith("application/json")) fail("JSON required", 415);
  if (Number(req.headers.get("Content-Length") || 0) > max) fail("Request too large", 413);
  const reader = req.body?.getReader();
  if (!reader) fail("Missing request body");
  let size = 0,
    chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      fail("Request too large", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail("Invalid JSON");
  }
}
export async function pack(env, value, context) {
  return JSON.stringify(await encrypt(await aesKey(env.DATA_ENCRYPTION_KEY), value, context));
}
export async function unpack(env, value, context) {
  return decrypt(await aesKey(env.DATA_ENCRYPTION_KEY), JSON.parse(value), context);
}
export async function index(env, kind, value) {
  if (!env.IDENTITY_INDEX_KEY) fail("Account setup is incomplete.", 503);
  return keyedIndex(env.IDENTITY_INDEX_KEY, kind, value);
}
export async function quota(env, key, limit, windowMs = DAY) {
  try {
    const res = await env.GATE.getByName("private-pilot").fetch("https://gate/consume", {
      method: "POST",
      body: JSON.stringify({ key, limit, windowMs }),
    });
    if (res.status === 429)
      fail("Too many requests in a short time. Please wait a little, then try again.", 429);
    if (!res.ok) console.error("quota service unavailable", res.status);
  } catch (error) {
    if (error.status === 429) throw error;
    console.error("quota service unavailable", String(error?.message || error));
  }
}
export function normalEmail(email) {
  const value = String(email || "")
    .trim()
    .toLowerCase();
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail("Enter a valid email address.");
  return value;
}
export function cookie(req, name, value, maxAge = 0) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;
}
export const cookieValue = (req, name) =>
  (req.headers.get("Cookie") || "")
    .split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + "="))
    ?.slice(name.length + 1);
