// Synthetic accounts for an isolated local test database. No test login endpoint
// or production authentication bypass is added to the application.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { argon2id } from "@noble/hashes/argon2.js";
import { random, base64, unbase64, utf8, keyedIndex, aesKey, encrypt } from "../shared/crypto.mjs";
if (process.argv.includes("--remote")) throw Error("This seed script is local-only.");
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
  accounts = [];
const sql = [];
const q = (value) => "'" + String(value).replace(/'/g, "''") + "'";
for (const [i, name] of ["Ada Test", "Lin Test", "Sam Test", "Jo Test"].entries()) {
  const id = crypto.randomUUID(),
    email = `learner-${id}@example.invalid`,
    password = "Practice-" + random(18),
    salt = random(16);
  const hash = base64(
    argon2id(utf8(password), unbase64(salt), { t: 2, m: 19456, p: 1, dkLen: 32, maxmem: 32 * 1024 * 1024 }),
  );
  const profile = JSON.stringify(await encrypt(key, { name, email }, "profile:" + id)),
    verifier = JSON.stringify(await encrypt(key, { algorithm: "argon2id", salt, hash }, "password:" + id));
  const emailIndex = await keyedIndex(variables.IDENTITY_INDEX_KEY, "email", email),
    googleIndex = await keyedIndex(variables.IDENTITY_INDEX_KEY, "google", "synthetic-" + id);
  sql.push(
    `INSERT INTO accounts(id,email_index,google_index,profile_cipher,password_cipher,created_at) VALUES(${[id, emailIndex, googleIndex, profile, verifier, Date.now()].map(q).join(",")});`,
  );
  accounts.push({ id, email, name, password, index: i });
}
await mkdir("test-results", { recursive: true });
await writeFile("test-results/private-seed.local.sql", sql.join("\n"), { mode: 0o600 });
execFileSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "d1",
    "execute",
    "DB",
    "--local",
    "--file",
    "test-results/private-seed.local.sql",
  ],
  { stdio: "pipe" },
);
await writeFile("test-results/private-fixtures.local.json", JSON.stringify(accounts, null, 2), {
  mode: 0o600,
});
console.log("Prepared four synthetic accounts in local D1. Credentials are in ignored test fixtures.");
