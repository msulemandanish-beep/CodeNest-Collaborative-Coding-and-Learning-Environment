// API and WebSocket smoke test for the CodeNest Worker. No browser is required.
//
// Run against a local Worker (`npm start` or `npm run dev`, then in another terminal):
//   npm run test:api
// Set CODENEST_TEST_URL to target a different origin. The test registers synthetic
// accounts (example.invalid addresses) and rooms; use it against a local database only.
import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import { base64, unbase64, random } from "../shared/crypto.mjs";

const BASE = process.env.CODENEST_TEST_URL || "http://localhost:8787";
const PASSWORD = "Smoke-" + random(12);

class Client {
  constructor(label) {
    this.label = label;
    this.email = `smoke-${random(8)}@example.invalid`.toLowerCase();
    this.name = label;
    this.cookie = "";
  }
  async call(method, path, data, { origin = BASE, contentType = "application/json" } = {}) {
    const headers = { Origin: origin };
    if (this.cookie) headers.Cookie = this.cookie;
    if (data !== undefined) headers["Content-Type"] = contentType;
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      if (pair.startsWith("cn_account=")) this.cookie = pair.length > "cn_account=".length ? pair : "";
    }
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: res.status, headers: res.headers, body };
  }
  get = (path) => this.call("GET", "/api/v2" + path);
  post = (path, data) => this.call("POST", "/api/v2" + path, data ?? {});
  register = (password = PASSWORD) =>
    this.post("/auth/password/register", { email: this.email, name: this.name, password });
  login = (password = PASSWORD) => this.post("/auth/password/login", { email: this.email, password });
}

// A WebSocket that records every JSON message so tests can await specific ones.
class Socket {
  constructor(roomId, client) {
    this.messages = [];
    this.closed = null;
    this.waiters = [];
    this.ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/api/v2/rooms/${roomId}/socket`, {
      headers: { Origin: BASE, Cookie: client.cookie },
    });
    this.ws.onmessage = (event) => {
      if (event.data === "pong") return;
      this.messages.push(JSON.parse(event.data));
      this.flush();
    };
    this.ws.onclose = (event) => {
      this.closed = { code: event.code, reason: event.reason };
      this.flush();
    };
  }
  flush() {
    for (const waiter of [...this.waiters]) waiter();
  }
  // Resolves with (and consumes) the first recorded message matching `match`.
  waitFor(match, label = "message", timeout = 8000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== check);
        reject(
          new Error(
            `Timed out waiting for ${label}; saw ${JSON.stringify(this.messages.map((m) => m.type))}`,
          ),
        );
      }, timeout);
      const check = () => {
        const index = this.messages.findIndex(match);
        if (index === -1) return;
        clearTimeout(timer);
        this.waiters = this.waiters.filter((w) => w !== check);
        resolve(this.messages.splice(index, 1)[0]);
      };
      this.waiters.push(check);
      check();
    });
  }
  type = (type, timeout) => this.waitFor((m) => m.type === type, type, timeout);
  waitClosed(timeout = 8000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Socket was not closed")), timeout);
      const check = () => {
        if (!this.closed) return;
        clearTimeout(timer);
        this.waiters = this.waiters.filter((w) => w !== check);
        resolve(this.closed);
      };
      this.waiters.push(check);
      check();
    });
  }
  // True once the server has started closing the connection (CLOSING or CLOSED).
  get closing() {
    return this.ws.readyState >= WebSocket.CLOSING;
  }
  send = (message) => this.ws.send(JSON.stringify(message));
  close = () => this.ws.close();
}

const docWith = (code) => {
  const doc = new Y.Doc();
  doc.getText("code").insert(0, code);
  return doc;
};
const encodeDoc = (doc) => base64(Y.encodeStateAsUpdate(doc));
const editedUpdate = (currentUpdate, insertion) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, unbase64(currentUpdate));
  doc.getText("code").insert(0, insertion);
  return encodeDoc(doc);
};
const newRoom = (title) => ({
  roomId: crypto.randomUUID(),
  invite: random(),
  title,
  files: [encodeDoc(docWith("print('hello')\n"))],
});

test("public surface, retired endpoints and request validation", async () => {
  const anon = new Client("anon");

  const health = await anon.call("GET", "/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(
    { ok: health.body.ok, service: health.body.service, ai: health.body.ai },
    { ok: true, service: "codenest", ai: "local-only" },
  );
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.match(health.headers.get("strict-transport-security"), /max-age=31536000/);

  for (const [method, path] of [
    ["GET", "/api/session"],
    ["POST", "/api/session"],
    ["GET", "/api/me"],
    ["POST", "/api/rooms"],
  ]) {
    assert.equal(
      (await anon.call(method, path, method === "POST" ? {} : undefined)).status,
      410,
      `${method} ${path}`,
    );
  }

  const config = await anon.get("/auth/config");
  assert.equal(config.status, 200);
  assert.equal(typeof config.body.googleConfigured, "boolean");

  assert.equal((await anon.get("/me")).status, 401);
  assert.equal((await anon.post("/progress", {})).status, 401);

  const crossOrigin = await anon.call(
    "POST",
    "/api/v2/auth/password/login",
    { email: "a@example.invalid", password: "x" },
    { origin: "https://attacker.invalid" },
  );
  assert.equal(crossOrigin.status, 403);
  const notJson = await anon.call(
    "POST",
    "/api/v2/auth/password/login",
    { a: 1 },
    { contentType: "text/plain" },
  );
  assert.equal(notJson.status, 415);
});

test("password policy rejects trivially short passwords", async () => {
  const weak = new Client("weak");
  const result = await weak.register("short");
  assert.equal(result.status, 400, "a 5-character password must be rejected at registration");
  assert.match(result.body.error, /password/i);
});

test("accounts, sessions and progress", async (t) => {
  const user = new Client("Progress User");

  await t.test("register, duplicate email and login", async () => {
    const created = await user.register();
    assert.equal(created.status, 201);
    assert.ok(user.cookie.startsWith("cn_account="), "session cookie issued");
    const setCookie = created.headers.getSetCookie().find((c) => c.startsWith("cn_account="));
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);

    const duplicate = await new Client("dup");
    duplicate.email = user.email;
    assert.equal((await duplicate.register()).status, 409);

    const other = new Client("other");
    other.email = user.email;
    assert.equal((await other.login("wrong-password-123")).status, 401);
    assert.equal((await other.login()).status, 200);
    assert.equal((await other.post("/auth/logout")).status, 200);
    assert.equal((await other.get("/me")).status, 401);
  });

  await t.test("/me and profile update", async () => {
    const me = await user.get("/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, user.email);
    assert.equal(me.body.user.hasPassword, true);
    assert.equal(me.body.user.hasMfa, false);
    assert.deepEqual(me.body.rooms, []);
    assert.deepEqual(me.body.progress, []);
    assert.equal((await user.post("/account/profile", { name: "Renamed" })).status, 200);
    assert.equal((await user.get("/me")).body.user.name, "Renamed");
    assert.equal((await user.post("/account/profile", { name: "" })).status, 400);
  });

  await t.test("progress uses optimistic versions and validates item ids", async () => {
    const data = { teamPassed: true, attempts: 1 };
    assert.deepEqual((await user.post("/progress", { itemId: "mission-1", data, version: 0 })).body, {
      version: 1,
    });
    const stale = await user.post("/progress", { itemId: "mission-1", data, version: 0 });
    assert.equal(stale.status, 409);
    assert.deepEqual(
      (await user.post("/progress", { itemId: "mission-1", data: { ...data, attempts: 2 }, version: 1 }))
        .body,
      { version: 2 },
    );
    assert.equal((await user.post("/progress", { itemId: "mission-11", data, version: 0 })).status, 400);
    assert.equal((await user.post("/progress", { itemId: "mission-2", data: [1], version: 0 })).status, 400);
    const stored = (await user.get("/me")).body.progress;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].item_id, "mission-1");
    assert.equal(stored[0].version, 2);
    assert.equal(stored[0].data.attempts, 2);
  });

  await t.test("changing the password signs out other sessions", async () => {
    const second = new Client("second");
    second.email = user.email;
    assert.equal((await second.login()).status, 200);
    const next = PASSWORD + "-changed";
    assert.equal((await user.post("/account/password", { password: "short" })).status, 400);
    assert.equal((await user.post("/account/password", { password: next })).status, 200);
    assert.equal((await second.get("/me")).status, 401, "other sessions are revoked");
    assert.equal((await user.get("/me")).status, 200, "current session is re-issued");
    assert.equal((await second.login(PASSWORD)).status, 401, "old password no longer works");
    assert.equal((await second.login(next)).status, 200);
  });
});

test("rooms, roles, real-time sync and the challenge lifecycle", async (t) => {
  const [host, member, third, fourth, outsider] = ["Host", "Member", "Third", "Fourth", "Outsider"].map(
    (label) => new Client(label),
  );
  for (const client of [host, member, third, fourth, outsider]) {
    assert.equal((await client.register()).status, 201, `register ${client.label}`);
  }
  const room = newRoom("API smoke room");
  const sockets = [];
  t.after(() => sockets.forEach((s) => s.close()));
  let invite = room.invite;

  await t.test("host creates a room and sees it listed", async () => {
    assert.equal(
      (await host.post("/rooms", { ...room, files: [] })).status,
      400,
      "exactly one file is required",
    );
    assert.equal((await host.post("/rooms", { ...room, invite: "short" })).status, 400);
    assert.equal((await host.post("/rooms", room)).status, 201);
    assert.equal((await host.post("/rooms", room)).status, 409, "room ids cannot be reused");
    const me = await host.get("/me");
    assert.deepEqual(
      me.body.rooms.map((r) => r.room_id),
      [room.roomId],
    );
    const state = await host.get(`/rooms/${room.roomId}/state`);
    assert.equal(state.status, 200);
    assert.equal(state.body.title, "API smoke room");
    assert.equal(state.body.files.length, 1);
    assert.equal(state.body.members.length, 1);
    assert.equal(state.body.members[0].role, "owner");
    assert.equal(state.body.task, null);
    assert.equal(state.body.chat, undefined, "team chat no longer exists");
  });

  await t.test("joining needs a valid invitation and respects the three-member limit", async () => {
    const path = `/rooms/${room.roomId}`;
    assert.equal((await outsider.get(`${path}/state`)).status, 403, "non-members cannot read state");
    assert.equal((await member.post(`${path}/join`, {})).status, 403, "no invitation");
    assert.equal((await member.post(`${path}/join`, { invite: random() })).status, 403, "wrong invitation");
    const joined = await member.post(`${path}/join`, { invite });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.members.length, 2);
    assert.equal(
      (await member.post(`${path}/join`, {})).status,
      200,
      "existing members may rejoin without it",
    );
    assert.equal((await third.post(`${path}/join`, { invite })).status, 200);
    const full = await fourth.post(`${path}/join`, { invite });
    assert.equal(full.status, 409);
    assert.match(full.body.error, /three learners/);
    assert.equal((await member.get("/me")).body.rooms.length, 1);
  });

  await t.test("only the host can manage invitations, members and challenges", async () => {
    const path = `/rooms/${room.roomId}`;
    assert.equal((await member.post(`${path}/invite`)).status, 403);
    assert.equal((await member.post(`${path}/remove`, { removeId: "anyone" })).status, 403);
    assert.equal(
      (await member.post(`${path}/task`, { action: "practice", epoch: 1 })).status,
      403,
      "challenge actions are host-only",
    );
    assert.equal((await member.post(`${path}/state`, {})).status, 405, "wrong method");
  });

  let hostSocket, memberSocket, thirdSocket;
  await t.test("members receive a sync message and live updates", async () => {
    hostSocket = new Socket(room.roomId, host);
    memberSocket = new Socket(room.roomId, member);
    thirdSocket = new Socket(room.roomId, third);
    sockets.push(hostSocket, memberSocket, thirdSocket);
    const [syncHost, syncMember] = await Promise.all([hostSocket.type("sync"), memberSocket.type("sync")]);
    assert.equal(syncHost.state.epoch, 1);
    assert.equal(syncHost.state.files[0].revision, 0);
    assert.equal(syncMember.state.members.length, 3);
    await thirdSocket.type("sync");

    const update = editedUpdate(syncHost.state.files[0].update, "# edited by host\n");
    hostSocket.send({ type: "update", epoch: 1, file: 0, base: 0, sequence: 1, update });
    const saved = await hostSocket.type("saved");
    assert.equal(saved.revision, 1);
    assert.equal(saved.sequence, 1);
    const relayed = await memberSocket.type("update");
    assert.equal(relayed.revision, 1);
    assert.equal(relayed.update, update);

    // A write based on an outdated revision is refused with the current file, not applied.
    memberSocket.send({
      type: "update",
      epoch: 1,
      file: 0,
      base: 0,
      sequence: 1,
      update: editedUpdate(syncMember.state.files[0].update, "# stale\n"),
    });
    const conflict = await memberSocket.type("conflict");
    assert.equal(conflict.revision, 1);
    assert.equal(conflict.update, update);

    // Malformed input is rejected and leaves the room usable.
    hostSocket.send({ type: "update", epoch: 1, file: 0, base: 1, sequence: 2, update: "not valid!" });
    assert.match((await hostSocket.type("error")).error, /Invalid file update/);
    hostSocket.send({ type: "update", epoch: 1, file: 1, base: 1, sequence: 2, update });
    assert.match((await hostSocket.type("error")).error, /Invalid file update/);
    hostSocket.send({ type: "unknown", epoch: 1 });
    assert.match((await hostSocket.type("error")).error, /Unsupported/);

    // A stale epoch gets a fresh state instead of an error.
    hostSocket.send({ type: "cursor", epoch: 99, file: 0, line: 1 });
    assert.equal((await hostSocket.type("rotated")).state.epoch, 1);

    hostSocket.send({ type: "cursor", epoch: 1, file: 0, line: 3 });
    const cursor = await memberSocket.type("cursor");
    assert.equal(cursor.line, 3);
    hostSocket.send({ type: "cursor", epoch: 1, file: 0, line: 0 });
    assert.match((await hostSocket.type("error")).error, /Invalid cursor/);
  });

  await t.test("awareness updates are relayed with the server-verified identity", async () => {
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    awareness.setLocalState({
      user: { id: "spoofed-id", name: "Spoofed Name", color: "#000000" },
      selection: null,
      injected: "<script>",
    });
    hostSocket.send({
      type: "awareness",
      epoch: 1,
      clientId: awareness.clientID,
      update: base64(encodeAwarenessUpdate(awareness, [awareness.clientID])),
    });
    const relayed = await memberSocket.type("awareness");
    const receiver = new Awareness(new Y.Doc());
    applyAwarenessUpdate(receiver, unbase64(relayed.update), "remote");
    const state = receiver.getStates().get(awareness.clientID);
    assert.equal(state.user.name, "Host", "name comes from the account, not the client");
    assert.notEqual(state.user.id, "spoofed-id");
    assert.match(state.user.color, /^#[0-9A-F]{6}$/i);
    assert.equal(state.injected, undefined, "unknown fields are dropped");
    // Awareness starts a timer; destroy both instances so the test process can exit.
    awareness.destroy();
    receiver.destroy();
  });

  await t.test("host runs a challenge: prepare, start, submit, report, practice", async () => {
    const path = `/rooms/${room.roomId}/task`;
    const current = (await host.get(`/rooms/${room.roomId}/state`)).body;
    const revision = current.files[0].revision;
    const task = {
      title: "Double a number",
      brief: "Return twice the integer supplied to solve().",
      starter: "def solve(n):\n    pass\n",
      reference: "def solve(n):\n    return n * 2\n",
      tests: [{ args: [1], expected: 2 }],
    };
    const update = editedUpdate(current.files[0].update, "");

    assert.equal(
      (await host.post(path, { action: "prepare", epoch: 2, task, minutes: 5, update })).status,
      409,
    );
    assert.equal(
      (await host.post(path, { action: "prepare", epoch: 1, task, minutes: 2, update })).status,
      400,
    );
    const prepared = await host.post(path, { action: "prepare", epoch: 1, task, minutes: 5, update });
    assert.equal(prepared.status, 200);
    assert.equal(prepared.body.task.status, "draft");
    assert.equal(prepared.body.revision, revision + 1);
    const broadcast = await memberSocket.type("task");
    assert.equal(broadcast.task.title, "Double a number");

    const revisions = [prepared.body.revision];
    const early = await host.post(path, { action: "start", epoch: 1, revisions: [revision] });
    assert.equal(early.status, 409, "start needs every file saved");
    const started = await host.post(path, { action: "start", epoch: 1, revisions });
    assert.equal(started.status, 200);
    assert.equal(started.body.task.status, "running");
    assert.ok(started.body.task.deadline > Date.now() + 4 * 60000);
    assert.equal(
      (await host.post(path, { action: "prepare", epoch: 1, task, minutes: 5, update })).status,
      409,
    );

    const submitted = await host.post(path, { action: "submit", epoch: 1, revisions });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.task.status, "submitted");
    assert.equal(submitted.body.submission.reason, "host");
    assert.equal(submitted.body.submission.files.length, 1);

    const report = { score: 8, correctness: 6, readability: 1, robustness: 1, passed: 1, total: 1 };
    assert.equal(
      (await host.post(path, { action: "report", epoch: 1, report, submissionId: "wrong" })).status,
      409,
    );
    const reported = await host.post(path, {
      action: "report",
      epoch: 1,
      report,
      submissionId: submitted.body.submission.id,
    });
    assert.equal(reported.status, 200);
    assert.equal(reported.body.report.score, 8);
    assert.equal(
      (await member.get(`/rooms/${room.roomId}/state`)).body.report.score,
      8,
      "members see the report",
    );

    // Editing continues after submission; the frozen snapshot does not change.
    const beforeEdit = (await host.get(`/rooms/${room.roomId}/state`)).body.files[0];
    hostSocket.send({
      type: "update",
      epoch: 1,
      file: 0,
      base: beforeEdit.revision,
      sequence: 3,
      update: editedUpdate(beforeEdit.update, "# after submission\n"),
    });
    assert.equal((await hostSocket.type("saved")).revision, beforeEdit.revision + 1);
    const after = (await host.get(`/rooms/${room.roomId}/state`)).body;
    assert.deepEqual(after.submission.files, submitted.body.submission.files, "frozen snapshot is unchanged");

    const practice = await host.post(path, { action: "practice", epoch: 1 });
    assert.equal(practice.status, 200);
    assert.equal(practice.body.task, null);
    assert.equal(practice.body.submission, null);
  });

  await t.test("removing a member closes their socket and locks them out", async () => {
    const path = `/rooms/${room.roomId}`;
    const memberList = (await host.get(`${path}/state`)).body.members;
    const thirdId = memberList.find((m) => m.name === "Third").id;
    assert.equal((await host.post(`${path}/remove`, { removeId: thirdId })).status, 200);
    // The server starts closing the removed member's socket (code 4003). The final close
    // handshake can lag in the local runtime, so assert the close began and, if it
    // completed, that it carried the "membership removed" code.
    for (let i = 0; i < 50 && !thirdSocket.closing; i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(thirdSocket.closing, "removed member's socket is being closed");
    if (thirdSocket.closed) assert.equal(thirdSocket.closed.code, 4003);
    thirdSocket.send({ type: "cursor", epoch: 1, file: 0, line: 1 });
    assert.equal((await third.get(`${path}/state`)).status, 403);
    const rejoin = await third.post(`${path}/join`, { invite });
    assert.equal(rejoin.status, 403);
    assert.match(rejoin.body.error, /removed/i);
    assert.equal((await host.post(`${path}/remove`, { removeId: "nobody" })).status, 404);
  });

  await t.test("removal rotates the invitation; a new one admits the next learner", async () => {
    const path = `/rooms/${room.roomId}`;
    assert.equal((await fourth.post(`${path}/join`, { invite })).status, 403, "old invitation was revoked");
    const fresh = await host.post(`${path}/invite`);
    assert.equal(fresh.status, 200);
    invite = fresh.body.invite;
    assert.equal((await fourth.post(`${path}/join`, { invite })).status, 200);
    const replaced = await host.post(`${path}/invite`);
    assert.equal(replaced.status, 200);
    assert.equal(
      (await outsider.post(`${path}/join`, { invite })).status,
      403,
      "a newer invitation replaces the last",
    );
  });

  await t.test("signing out everywhere closes live sockets and revokes cookies", async () => {
    assert.equal((await host.post("/auth/logout-all")).status, 200);
    assert.equal((await hostSocket.waitClosed()).code, 4001);
    assert.equal((await host.get("/me")).status, 401);
    assert.equal((await member.post("/auth/logout")).status, 200);
    assert.equal((await member.get("/me")).status, 401);
    assert.equal((await memberSocket.waitClosed()).code, 4001);
  });
});
