// Prevent an accidental release with the placeholder database or unverified tests.
// The deployment task records evidence after checking the actual Cloudflare plan.
import { readFile } from "node:fs/promises";
import { sourceFingerprint } from "./source-fingerprint.mjs";
const config = JSON.parse(await readFile("wrangler.jsonc", "utf8"));
if (config.d1_databases.some((db) => db.database_id === "00000000-0000-0000-0000-000000000000"))
  throw Error("Create the Free D1 database and record its ID before deployment.");
const evidence = JSON.parse(
  await readFile("deployment-evidence.local.json", "utf8").catch(() => {
    throw Error(
      "Deployment evidence is missing. Run the build, browser, collaboration and isolation tests and verify the account Free plan.",
    );
  }),
);
if (evidence.sourceHash !== (await sourceFingerprint()))
  throw Error("Source changed after testing. Refresh the affected test evidence.");
if (evidence.cloudflarePlan !== "Free" || !evidence.accountId || evidence.additionalServiceSpending !== 0)
  throw Error("The verified account must use the Free plan with $0 additional service spending.");
if (config.account_id !== evidence.accountId)
  throw Error("Set account_id to the account verified in the deployment evidence.");
for (const check of [
  "productionBuild",
  "threeLearners",
  "concurrentEdits",
  "offlineReconnect",
  "permissions",
  "pythonIsolation",
  "curriculum",
  "unsupportedAI",
  "browserCompatibility",
  "googleOnboarding",
  "passwordSignup",
  "workspaceReset",
  "privateProgress",
  "mfaRecovery",
  "sessionRevocation",
  "localAI",
  "generatedTasks",
  "frozenEvaluation",
])
  if (evidence.tests?.[check] !== "passed") throw Error(`Required verification is incomplete: ${check}`);
console.log("Recorded release checks passed. Deploying only to the verified Free account.");
