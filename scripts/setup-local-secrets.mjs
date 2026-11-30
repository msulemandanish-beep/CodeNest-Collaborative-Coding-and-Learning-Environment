import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
let text = await readFile(".dev.vars", "utf8").catch(() => "");
for (const name of ["DATA_ENCRYPTION_KEY", "IDENTITY_INDEX_KEY"])
  if (!new RegExp("^" + name + "=", "m").test(text))
    text += "\n" + name + "=" + randomBytes(32).toString("base64url") + "\n";
await writeFile(".dev.vars", text, { mode: 0o600 });
console.log("Local encryption secrets prepared in ignored configuration. No secret values printed.");
