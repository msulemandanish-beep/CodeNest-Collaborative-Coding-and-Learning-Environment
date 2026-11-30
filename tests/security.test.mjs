import test from "node:test";
import assert from "node:assert/strict";
import { aesKey, random, encrypt, decrypt, keyedIndex, validCipher } from "../shared/crypto.mjs";
test("ciphertexts hide personal fields, use fresh nonces, and reject tampering and context substitution", async () => {
  const key = await aesKey(random()),
    plain = { email: "learner@example.invalid", code: 'print("private code")' };
  const a = await encrypt(key, plain, "room:a:1:file:0"),
    b = await encrypt(key, plain, "room:a:1:file:0");
  assert.notEqual(a.iv, b.iv);
  assert.ok(!JSON.stringify(a).includes(plain.email));
  assert.deepEqual(await decrypt(key, a, "room:a:1:file:0"), plain);
  await assert.rejects(decrypt(key, a, "room:b:1:file:0"));
  await assert.rejects(decrypt(key, a, "room:a:2:file:0"));
  const corrupted = { ...a, data: (a.data[0] === "A" ? "B" : "A") + a.data.slice(1) };
  await assert.rejects(decrypt(key, corrupted, "room:a:1:file:0"));
  await assert.rejects(decrypt(await aesKey(random()), a, "room:a:1:file:0"));
  assert.equal(validCipher({ v: 1, iv: a.iv, data: "plaintext <script>" }), false);
});
test("email uniqueness indexes are keyed and domain-separated", async () => {
  const key = random(),
    email = "learner@example.invalid";
  const value = await keyedIndex(key, "email", email);
  assert.equal(value, await keyedIndex(key, "email", email));
  assert.notEqual(value, await keyedIndex(random(), "email", email));
  assert.notEqual(value, await keyedIndex(key, "google", email));
  assert.ok(!value.includes(email));
});
