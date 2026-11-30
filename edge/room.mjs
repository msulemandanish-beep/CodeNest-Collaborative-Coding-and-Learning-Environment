import { DurableObject } from "cloudflare:workers";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, modifyAwarenessUpdate } from "y-protocols/awareness";
import { base64, unbase64, random, digest } from "../shared/crypto.mjs";
import { participantColor } from "../shared/presence.mjs";
import { json, fail, quota } from "./private-common.mjs";
const slots = ["main.py"];
const encoded = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= 200000 && /^[\w-]+$/.test(value);
const size = (value) => JSON.stringify(value).length;
const relativePosition = (value) => {
  if (!value || typeof value !== "object" || ![0, 1, -1].includes(value.assoc)) return null;
  const item = value.item;
  if (item == null) {
    if (value.type != null || value.tname !== "code") return null;
    return { type: null, tname: "code", item: null, assoc: value.assoc };
  }
  if (
    !Number.isInteger(item.client) ||
    item.client < 0 ||
    item.client > 0xffffffff ||
    !Number.isSafeInteger(item.clock) ||
    item.clock < 0
  )
    return null;
  return { type: null, tname: "code", item: { client: item.client, clock: item.clock }, assoc: value.assoc };
};
const awarenessState = (state, member, color) => {
  if (!state || typeof state !== "object") return null;
  const safe = { user: { id: member.id, name: member.name, color } };
  if (state.selection && typeof state.selection === "object") {
    const anchor = relativePosition(state.selection.anchor),
      head = relativePosition(state.selection.head);
    if (anchor && head) safe.selection = { anchor, head };
  } else safe.selection = null;
  if (state.plainCursor && typeof state.plainCursor === "object") {
    const { start, end, direction } = state.plainCursor;
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= 12000)
      safe.plainCursor = { start, end, direction: direction === "rtl" ? "rtl" : "ltr" };
  } else safe.plainCursor = null;
  return safe;
};
export class PrivateRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.queue = Promise.resolve();
    ctx.blockConcurrencyWhile(async () => {
      this.meta = await ctx.storage.get("private-meta");
      this.persisted = structuredClone(this.meta);
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  serial(work) {
    const run = this.queue.then(work);
    this.queue = run.catch(() => {});
    return run;
  }
  member(id) {
    return this.meta?.members.find((m) => m.id === id && !m.removed);
  }
  async save() {
    try {
      this.meta.revision = (this.meta.revision || 0) + 1;
      if (size(this.meta) > 1800000)
        fail("This room reached its storage limit. Export your files and create a new room.", 413);
      await this.ctx.storage.put("private-meta", this.meta);
      this.persisted = structuredClone(this.meta);
    } catch (error) {
      this.meta = structuredClone(this.persisted);
      throw error;
    }
  }
  send(ws, message) {
    try {
      const a = ws.deserializeAttachment();
      if (!this.member(a.id) || a.expires <= Date.now()) {
        ws.close(4001, "Access ended");
        return;
      }
      ws.send(JSON.stringify(message));
    } catch {}
  }
  broadcast(message, except) {
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) this.send(ws, message);
  }
  color(member) {
    return participantColor(this.meta.members.indexOf(member));
  }
  presence() {
    const online = new Set(
      this.ctx
        .getWebSockets()
        .map((w) => w.deserializeAttachment())
        .filter((a) => a?.expires > Date.now())
        .map((a) => a.id),
    );
    return (this.meta?.members || [])
      .filter((m) => !m.removed)
      .map((member) => ({
        id: member.id,
        role: member.role,
        name: member.name,
        color: this.color(member),
        online: online.has(member.id),
      }));
  }
  state() {
    return {
      roomId: this.meta.id,
      revision: this.meta.revision || 0,
      epoch: this.meta.epoch,
      title: this.meta.title,
      files: this.meta.files,
      members: this.presence(),
      task: this.meta.task,
      submission: this.meta.submission,
      report: this.meta.report,
    };
  }
  async purgeLegacy() {
    await this.ctx.storage.deleteAll();
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.close(4003, "Workspace data was reset");
      } catch {}
    this.meta = null;
    this.persisted = null;
  }
  async simplifyRoom() {
    if (this.meta?.format !== 2) return;
    this.meta = {
      ...this.meta,
      format: 3,
      files: [this.meta.files[0]],
      task: this.meta.task ? { ...this.meta.task } : null,
      submission: this.meta.submission
        ? { ...this.meta.submission, files: [this.meta.submission.files[0]] }
        : null,
    };
    delete this.meta.chat;
    await this.save();
  }
  async fetch(req) {
    return this.serial(async () => {
      try {
        const action = new URL(req.url).pathname.slice(1),
          id = req.headers.get("x-account-id");
        if (!id) fail("Unauthorized", 401);
        const data = req.method === "POST" ? await req.json() : {};
        if (action === "purge") {
          if (id !== "workspace-reset") fail("Unauthorized", 401);
          await this.purgeLegacy();
          return json({ ok: true });
        }
        if (this.meta?.format === 2) await this.simplifyRoom();
        if (this.meta && this.meta.format !== 3) {
          await this.purgeLegacy();
          if (action !== "init") fail("This old room was cleared. Create a new room.", 410);
        }
        if (action === "init") {
          if (this.meta) fail("Room already exists", 409);
          if (
            typeof data.roomId !== "string" ||
            !/^[a-f0-9-]{36}$/.test(data.roomId) ||
            typeof data.title !== "string" ||
            !data.title.trim() ||
            data.title.length > 50 ||
            typeof data.inviteHash !== "string"
          )
            fail("Invalid room details");
          if (!Array.isArray(data.files) || data.files.length !== 1 || data.files.some((f) => !encoded(f)))
            fail("Provide one Python file.");
          this.meta = {
            format: 3,
            id: data.roomId,
            epoch: 1,
            inviteHash: data.inviteHash,
            title: data.title.trim(),
            members: [{ id, name: String(data.name || "Learner").slice(0, 32), role: "owner" }],
            files: data.files.map((update, i) => ({ name: slots[i], update, revision: 0 })),
            task: null,
            submission: null,
            report: null,
          };
          await this.save();
          return json({ ok: true });
        }
        if (!this.meta) fail("Room not found", 404);
        if (action === "revoke") {
          for (const ws of this.ctx.getWebSockets()) {
            const a = ws.deserializeAttachment();
            if (a.id === id && (!data.sessionHash || a.sessionHash === data.sessionHash))
              ws.close(4001, "Session revoked");
          }
          this.broadcast({ type: "presence", members: this.presence() });
          return json({ ok: true });
        }
        if (action === "join") {
          const prior = this.meta.members.find((m) => m.id === id);
          if (prior?.removed) fail("You were removed from this room.", 403);
          if (!prior) {
            if (data.inviteHash !== this.meta.inviteHash) fail("A valid invitation is required.", 403);
            if (this.meta.members.filter((m) => !m.removed).length >= 3)
              fail("This room already has three learners.", 409);
            if (this.meta.members.length >= 12)
              fail("Room invitation history is full. Create a new room.", 409);
            this.meta.members.push({ id, name: String(data.name || "Learner").slice(0, 32), role: "member" });
            await this.save();
            this.broadcast({ type: "presence", members: this.presence() });
          }
          return json(this.state());
        }
        const member = this.member(id);
        if (!member) fail("Room membership required", 403);
        await this.freezeIfExpired();
        if (action === "state") return json(this.state());
        if (action === "invite") {
          if (member.role !== "owner") fail("Only the host can create invitations.", 403);
          const invite = random();
          this.meta.inviteHash = await digest(invite);
          await this.save();
          return json({ invite, epoch: this.meta.epoch });
        }
        if (action === "remove") {
          if (member.role !== "owner" || data.removeId === id)
            fail("Only the host can remove another learner.", 403);
          const removed = this.member(data.removeId);
          if (!removed) fail("Learner not found", 404);
          removed.removed = true;
          this.meta.inviteHash = await digest(random());
          await this.save();
          for (const ws of this.ctx.getWebSockets())
            if (ws.deserializeAttachment().id === data.removeId) ws.close(4003, "Membership removed");
          this.broadcast({ type: "presence", members: this.presence() });
          return json({ ok: true });
        }
        if (action === "task") {
          if (member.role !== "owner") fail("Only the host can manage the challenge.", 403);
          if (data.epoch !== this.meta.epoch) fail("Reload the room.", 409);
          if (data.action === "prepare") {
            if (this.meta.task?.status === "running") fail("Submit the active challenge first.", 409);
            if (
              !data.task ||
              typeof data.task !== "object" ||
              size(data.task) > 35000 ||
              !Number.isInteger(data.minutes) ||
              data.minutes < 5 ||
              data.minutes > 60 ||
              !encoded(data.update)
            )
              fail("Invalid challenge");
            this.meta.files[0].update = data.update;
            this.meta.files[0].revision++;
            this.meta.task = {
              ...data.task,
              id: crypto.randomUUID(),
              minutes: data.minutes,
              status: "draft",
            };
            this.meta.submission = null;
            this.meta.report = null;
          } else if (data.action === "start") {
            if (this.meta.task?.status !== "draft" || !this.revisionsMatch(data.revisions))
              fail("Wait for all code to save before starting.", 409);
            this.meta.task.status = "running";
            this.meta.task.deadline = Date.now() + this.meta.task.minutes * 60000;
          } else if (data.action === "submit") {
            if (this.meta.task?.status !== "running") fail("There is no running challenge.", 409);
            if (!this.revisionsMatch(data.revisions))
              fail("Wait for all code to save before submitting.", 409);
            this.freeze("host");
          } else if (data.action === "report") {
            if (
              !this.meta.submission ||
              data.submissionId !== this.meta.submission.id ||
              !data.report ||
              typeof data.report !== "object" ||
              size(data.report) > 50000
            )
              fail("A report must match the frozen submission.", 409);
            this.meta.report = data.report;
          } else if (data.action === "practice") {
            if (this.meta.task?.status === "running") fail("Submit the active challenge first.", 409);
            this.meta.task = null;
            this.meta.submission = null;
            this.meta.report = null;
          } else fail("Unknown challenge action");
          await this.save();
          await this.schedule();
          if (data.action === "prepare")
            this.broadcast({
              type: "update",
              file: 0,
              update: this.meta.files[0].update,
              revision: this.meta.files[0].revision,
            });
          this.broadcast({
            type: "task",
            task: this.meta.task,
            submission: this.meta.submission,
            report: this.meta.report,
          });
          return json({
            ok: true,
            revision: this.meta.files[0].revision,
            task: this.meta.task,
            submission: this.meta.submission,
            report: this.meta.report,
          });
        }
        if (action === "socket") {
          if (req.headers.get("Upgrade") !== "websocket") fail("WebSocket required", 426);
          const expires = Number(req.headers.get("x-session-expires"));
          if (expires <= Date.now()) fail("Session expired", 401);
          if (this.ctx.getWebSockets().filter((ws) => ws.deserializeAttachment().id === id).length >= 3)
            fail("Close another room tab before reconnecting.", 429);
          const [client, server] = Object.values(new WebSocketPair());
          this.ctx.acceptWebSocket(server);
          server.serializeAttachment({
            id,
            expires,
            sessionHash: req.headers.get("x-session-hash"),
            count: 0,
            window: Date.now(),
            lastAuth: Date.now(),
            awarenessClient: null,
          });
          await this.schedule();
          this.send(server, { type: "sync", state: this.state() });
          this.broadcast({ type: "presence", members: this.presence() });
          return new Response(null, { status: 101, webSocket: client });
        }
        fail("Not found", 404);
      } catch (e) {
        return json(
          { error: e.status ? e.message : "The room is temporarily unavailable." },
          e.status || 503,
        );
      }
    });
  }
  revisionsMatch(revisions) {
    return (
      Array.isArray(revisions) &&
      revisions.length === 1 &&
      this.meta.files.every((f, i) => revisions[i] === f.revision)
    );
  }
  freeze(reason) {
    this.meta.task.status = "submitted";
    this.meta.submission = {
      id: crypto.randomUUID(),
      taskId: this.meta.task.id,
      epoch: this.meta.epoch,
      files: structuredClone(this.meta.files),
      at: Date.now(),
      reason,
    };
  }
  async freezeIfExpired() {
    if (this.meta?.task?.status === "running" && this.meta.task.deadline <= Date.now()) {
      this.freeze("timeout");
      await this.save();
      this.broadcast({ type: "task", task: this.meta.task, submission: this.meta.submission, report: null });
    }
  }
  async schedule() {
    const times = this.ctx
      .getWebSockets()
      .map((ws) => ws.deserializeAttachment().expires)
      .filter((n) => n > Date.now());
    if (this.meta?.task?.status === "running") times.push(this.meta.task.deadline);
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times, Date.now() + 60000));
    else await this.ctx.storage.deleteAlarm();
  }
  async validSession(a) {
    return !!(await this.env.DB.prepare(
      "SELECT 1 AS ok FROM account_sessions s JOIN accounts a ON a.id=s.account_id AND a.auth_version=s.auth_version WHERE s.hash=? AND s.account_id=? AND s.expires_at>?",
    )
      .bind(a.sessionHash, a.id, Date.now())
      .first());
  }
  async alarm() {
    return this.serial(async () => {
      await this.freezeIfExpired();
      if (!this.meta) return;
      for (const ws of this.ctx.getWebSockets()) {
        const a = ws.deserializeAttachment();
        if (a.expires <= Date.now() || !(await this.validSession(a))) ws.close(4001, "Session expired");
      }
      this.broadcast({ type: "presence", members: this.presence() });
      await this.schedule();
    });
  }
  async webSocketMessage(ws, raw) {
    return this.serial(async () => {
      const a = ws.deserializeAttachment();
      if (!this.member(a.id) || a.expires <= Date.now()) {
        ws.close(4001, "Access ended");
        return;
      }
      if (typeof raw !== "string" || raw.length > 225000) {
        ws.close(1009, "Message too large");
        return;
      }
      if (Date.now() - a.window > 10000) {
        a.window = Date.now();
        a.count = 0;
      }
      if (++a.count > 80) {
        ws.close(4008, "Rate limit");
        return;
      }
      if (Date.now() - a.lastAuth > 30000) {
        if (!(await this.validSession(a))) {
          ws.close(4001, "Session revoked");
          return;
        }
        a.lastAuth = Date.now();
      }
      ws.serializeAttachment(a);
      try {
        await this.freezeIfExpired();
        const msg = JSON.parse(raw);
        if (msg.epoch !== this.meta.epoch) {
          this.send(ws, { type: "rotated", state: this.state() });
          return;
        }
        if (msg.type === "update") {
          if (
            msg.file !== 0 ||
            !Number.isSafeInteger(msg.sequence) ||
            msg.sequence < 0 ||
            !encoded(msg.update)
          )
            fail("Invalid file update");
          const file = this.meta.files[0];
          if (msg.base !== file.revision) {
            this.send(ws, { type: "conflict", file: 0, ...file });
            return;
          }
          await quota(this.env, "workspace-writes-day", 15000);
          file.update = msg.update;
          file.revision++;
          await this.save();
          this.send(ws, { type: "saved", file: 0, sequence: msg.sequence, revision: file.revision });
          this.broadcast(
            { type: "update", file: 0, update: file.update, revision: file.revision, by: a.id },
            ws,
          );
        } else if (msg.type === "awareness") {
          if (
            !Number.isInteger(msg.clientId) ||
            msg.clientId < 0 ||
            msg.clientId > 0xffffffff ||
            typeof msg.update !== "string" ||
            msg.update.length > 180000 ||
            !/^[\w-]+$/.test(msg.update)
          )
            fail("Invalid awareness update");
          const bytes = unbase64(msg.update);
          if (bytes.length < 2 || bytes.length > 140000) fail("Invalid awareness update");
          const checkDoc = new Y.Doc(),
            check = new Awareness(checkDoc);
          check.setLocalState(null);
          try {
            applyAwarenessUpdate(check, bytes, "server");
            const clients = [...check.getStates().keys()];
            if (clients.length !== 1 || clients[0] !== msg.clientId) fail("Invalid awareness identity");
          } finally {
            checkDoc.destroy();
          }
          if (a.awarenessClient != null && a.awarenessClient !== msg.clientId)
            fail("Awareness identity changed");
          const me = this.member(a.id),
            safe = modifyAwarenessUpdate(bytes, (state) => awarenessState(state, me, this.color(me)));
          a.awarenessClient = msg.clientId;
          ws.serializeAttachment(a);
          const delivered = { type: "awareness", clientId: msg.clientId, update: base64(safe) };
          this.send(ws, delivered);
          this.broadcast(delivered, ws);
        } else if (msg.type === "cursor") {
          if (msg.file !== 0 || !Number.isInteger(msg.line) || msg.line < 1 || msg.line > 30000)
            fail("Invalid cursor");
          this.broadcast({ type: "cursor", by: a.id, file: 0, line: msg.line }, ws);
        } else fail("Unsupported room action");
      } catch (e) {
        this.send(ws, {
          type: "error",
          error: e.status ? e.message : "Could not save. Your pending changes remain on this device.",
        });
      }
    });
  }
  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {}
    if (this.meta) {
      const clientId = ws.deserializeAttachment()?.awarenessClient;
      if (clientId != null) this.broadcast({ type: "awareness-leave", clientId });
      this.broadcast({ type: "presence", members: this.presence() });
    }
  }
  async webSocketError(ws) {
    try {
      ws.close(1011, "Connection error");
    } catch {}
    if (this.meta) {
      const clientId = ws.deserializeAttachment()?.awarenessClient;
      if (clientId != null) this.broadcast({ type: "awareness-leave", clientId });
    }
  }
}
