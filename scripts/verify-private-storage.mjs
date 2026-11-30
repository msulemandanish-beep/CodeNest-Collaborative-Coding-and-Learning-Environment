import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { aesKey, decrypt } from "../shared/crypto.mjs";
const query = (sql) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--local", "--command", sql, "--json"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  )[0].results;
const accounts = JSON.parse(await readFile("test-results/private-fixtures.local.json", "utf8"));
const variables = Object.fromEntries(
  (await readFile(".dev.vars", "utf8"))
    .split(/\r?\n/)
    .filter((line) => line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);
const key = await aesKey(variables.DATA_ENCRYPTION_KEY),
  results = [];
for (const account of accounts) {
  const [stored] = query(`SELECT * FROM accounts WHERE id='${account.id}'`);
  assert.ok(stored);
  const serialized = JSON.stringify(stored);
  assert.ok(!serialized.includes(account.email));
  assert.ok(!serialized.includes(account.password));
  assert.ok(!serialized.includes(account.name));
  const profile = await decrypt(key, JSON.parse(stored.profile_cipher), "profile:" + account.id);
  assert.equal(profile.email, account.email);
  const verifier = await decrypt(key, JSON.parse(stored.password_cipher), "password:" + account.id);
  assert.equal(verifier.algorithm, "argon2id");
  assert.ok(verifier.salt && verifier.hash);
  assert.ok(!JSON.stringify(verifier).includes(account.password));
  results.push({
    syntheticAccount: account.index,
    personalFieldsEncrypted: true,
    passwordVerifierEncrypted: true,
    rawPasswordAbsent: true,
  });
}
const report = {
  at: new Date().toISOString(),
  scope: "Actual local D1 rows for synthetic test accounts; not a formal security audit",
  passed: true,
  results,
};
await writeFile("test-results/private-storage.json", JSON.stringify(report, null, 2));
console.log("Passed: encrypted personal fields and password verifiers in four local D1 account records.");
