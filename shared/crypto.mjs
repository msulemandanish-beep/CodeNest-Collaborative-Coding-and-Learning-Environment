const encode = new TextEncoder();
const decode = new TextDecoder();
export const utf8 = (value) => encode.encode(value);
export function base64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unbase64(value) {
  if (typeof value !== "string" || !/^[\w-]+$/.test(value)) throw Error("Invalid encoded data");
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
export const random = (size = 32) => base64(crypto.getRandomValues(new Uint8Array(size)));
export const digest = async (value) =>
  base64(
    new Uint8Array(await crypto.subtle.digest("SHA-256", typeof value === "string" ? utf8(value) : value)),
  );
export async function aesKey(raw, extractable = false) {
  const bytes = typeof raw === "string" ? unbase64(raw) : raw;
  if (bytes.length !== 32) throw Error("A 256-bit key is required");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", extractable, ["encrypt", "decrypt"]);
}
export async function encrypt(key, value, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(context), tagLength: 128 },
    key,
    utf8(JSON.stringify(value)),
  );
  return { v: 1, iv: base64(iv), data: base64(new Uint8Array(ciphertext)) };
}
export function validCipher(value, max = 250000) {
  return (
    value?.v === 1 &&
    typeof value.iv === "string" &&
    /^[\w-]{16}$/.test(value.iv) &&
    typeof value.data === "string" &&
    value.data.length >= 22 &&
    value.data.length <= max &&
    /^[\w-]+$/.test(value.data)
  );
}
export async function decrypt(key, value, context) {
  if (!validCipher(value, 1000000)) throw Error("Invalid encrypted data");
  return JSON.parse(
    decode.decode(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unbase64(value.iv), additionalData: utf8(context), tagLength: 128 },
        key,
        unbase64(value.data),
      ),
    ),
  );
}
export async function keyedIndex(secret, context, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    unbase64(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(context + "\0" + value))));
}
export function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
