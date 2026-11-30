// One-shot, loopback-only form for storing the Google UI's client credential
// without echoing it into logs or command arguments. Not part of the deployment.
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
const token = randomBytes(24).toString("hex"),
  origin = "http://127.0.0.1:8798";
const server = createServer(async (req, res) => {
  if (req.headers.host !== "127.0.0.1:8798") {
    res.writeHead(403);
    return res.end();
  }
  if (req.method === "GET" && req.url === "/" + token) {
    res.writeHead(200, {
      "Content-Type": "text/html",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    return res.end(
      '<!doctype html><title>Save CodeNest Google sign-in</title><h1>Store Google sign-in securely</h1><p>This one-time form saves only to this project’s ignored local secret files.</p><form method="post"><label>Google client configuration<textarea name="configuration" required></textarea></label><button>Save sign-in configuration</button></form>',
    );
  }
  if (req.method !== "POST" || req.url !== "/" + token || req.headers.origin !== origin) {
    res.writeHead(403);
    return res.end();
  }
  try {
    let data = "";
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 8192) throw Error("Too large");
    }
    const client = JSON.parse(new URLSearchParams(data).get("configuration"));
    if (
      !/^[\w-]+\.apps\.googleusercontent\.com$/.test(client.client_id) ||
      !/^GOCSPX-[\w-]+$/.test(client.client_secret)
    )
      throw Error("Invalid client");
    const values = { GOOGLE_CLIENT_ID: client.client_id, GOOGLE_CLIENT_SECRET: client.client_secret };
    const dev = await readFile(".dev.vars", "utf8");
    const clean = dev
      .split(/\r?\n/)
      .filter((line) => !/^GOOGLE_CLIENT_(ID|SECRET)=/.test(line))
      .join("\n")
      .trimEnd();
    // Optional: keep a local copy next to .dev.vars only if the maintainer already has this file.
    const production = await readFile(".production.secret.json", "utf8").then(JSON.parse, () => null);
    await writeFile(
      ".dev.vars",
      clean +
        "\n" +
        Object.entries(values)
          .map(([key, value]) => key + "=" + value)
          .join("\n") +
        "\n",
    );
    if (production)
      await writeFile(".production.secret.json", JSON.stringify({ ...production, ...values }, null, 2));
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
    res.end(
      "<!doctype html><title>Configuration saved</title><h1>Google sign-in configuration saved</h1><p>The local form is now closed. No credential was logged.</p>",
    );
    console.log("Google client saved to the ignored local secret file(s).");
    server.close();
  } catch {
    res.writeHead(400);
    res.end("Could not save the configuration.");
  }
});
server.listen(8798, "127.0.0.1", () => console.log(origin + "/" + token));
setTimeout(() => server.close(), 10 * 60 * 1000).unref();
