import * as Y from "yjs";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import { base64, unbase64, random } from "../../../shared/crypto.mjs";
import { participantColor, validParticipantColor } from "../../../shared/presence.mjs";
import { api } from "./api.js";
import { localGet, localPut } from "./storage.js";
export const FILES = ["main.py"];
export const STARTERS = [
  '# A warm welcome for your team\n\ndef greet(name):\n    return f"Hello, {name}! Welcome to CodeNest."\n\nteam = ["Waqar", "Suleman", "Usman"]\n\nfor name in team:\n    print(greet(name))\n',
];
const encodeDoc = (doc) => base64(Y.encodeStateAsUpdate(doc));
const newDoc = (code = "") => {
  const doc = new Y.Doc();
  if (code) doc.getText("code").insert(0, code);
  return doc;
};
export async function createRoom(user, title, starters = STARTERS) {
  const roomId = crypto.randomUUID(),
    invite = random(),
    docs = starters.map(newDoc),
    files = docs.map(encodeDoc);
  docs.forEach((doc) => doc.destroy());
  await api("/rooms", { roomId, invite, title: title.trim().slice(0, 50) || "Python playground", files });
  return { roomId, fragment: new URLSearchParams({ invite }).toString() };
}
export async function joinRoom(roomId, _user, fragment) {
  const invite = new URLSearchParams(fragment).get("invite");
  return api(`/rooms/${roomId}/join`, invite ? { invite } : {});
}
export function connectPrivateRoom(roomId, user, onEvent, initialState) {
  const docs = [newDoc()],
    awareness = new Awareness(docs[0]);
  let epoch = 1,
    ws,
    connected = false,
    closed = false,
    retry,
    ping,
    backoff = 500,
    chain = Promise.resolve(),
    generation = 0,
    awarenessTimer;
  const revisions = [0],
    sequences = [0],
    dirty = [false],
    inflight = [false],
    timers = [],
    persistChains = [Promise.resolve()];
  const send = (msg) => {
    if (connected && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ ...msg, epoch }));
      return true;
    }
    return false;
  };
  const cacheKey = "draft:" + user.id + ":" + roomId + ":0";
  function persist() {
    const value = encodeDoc(docs[0]);
    persistChains[0] = persistChains[0]
      .then(() => localPut(cacheKey, value))
      .catch(() =>
        onEvent({
          type: "error",
          error: "This browser could not save an offline copy. Export important work.",
        }),
      );
  }
  function flushAwareness() {
    clearTimeout(awarenessTimer);
    awarenessTimer = null;
    if (!connected || closed || !awareness.getLocalState()) return;
    send({
      type: "awareness",
      clientId: awareness.clientID,
      update: base64(encodeAwarenessUpdate(awareness, [awareness.clientID])),
    });
  }
  function queueAwareness(immediate = false) {
    if (immediate) {
      flushAwareness();
      return;
    }
    if (!awarenessTimer) awarenessTimer = setTimeout(flushAwareness, 140);
  }
  const awarenessUpdate = (event, origin) => {
    if ((Array.isArray(event) ? event[1] : origin) === "local" && !closed) queueAwareness();
  };
  awareness.on("update", awarenessUpdate);
  function flush() {
    clearTimeout(timers[0]);
    if (!connected || !dirty[0] || inflight[0] || closed) return;
    inflight[0] = true;
    const sequence = sequences[0],
      base = revisions[0],
      run = generation;
    try {
      if (docs[0].getText("code").length > 12000)
        throw Error("Your file is limited to 12,000 characters. Export and shorten it.");
      const update = encodeDoc(docs[0]);
      if (run !== generation || closed) {
        inflight[0] = false;
        return;
      }
      if (!send({ type: "update", file: 0, base, sequence, update })) inflight[0] = false;
    } catch (e) {
      inflight[0] = false;
      onEvent({ type: "error", error: e.message });
    }
  }
  docs[0].on("update", (_update, origin) => {
    persist();
    if (origin === "remote") return;
    if (origin === "restore" && connected) {
      sequences[0]++;
      dirty[0] = true;
      onEvent({ type: "save-state", state: "Saving…" });
      clearTimeout(timers[0]);
      timers[0] = setTimeout(flush, 160);
      return;
    }
    if (origin === "restore") return;
    sequences[0]++;
    dirty[0] = true;
    onEvent({ type: "save-state", state: "Saving…" });
    clearTimeout(timers[0]);
    timers[0] = setTimeout(flush, 160);
  });
  function state(next) {
    if (!next.files?.[0]) throw Error("This room needs to be reopened.");
    generation++;
    connected = false;
    epoch = next.epoch || 1;
    const update = next.files[0].update;
    Y.applyUpdate(docs[0], unbase64(update), "remote");
    revisions[0] = next.files[0].revision;
    inflight[0] = false;
    dirty[0] = encodeDoc(docs[0]) !== update;
    if (dirty[0]) sequences[0]++;
    connected = true;
    backoff = 500;
    const index = Math.max(
        0,
        next.members.findIndex((member) => member.id === user.id),
      ),
      me = next.members[index];
    if (me)
      awareness.setLocalStateField("user", {
        id: me.id,
        name: me.name,
        color: validParticipantColor(me.color) ? me.color : participantColor(index),
      });
    onEvent({ type: "sync", state: { ...next, docs: undefined, members: next.members }, docs });
    onEvent({ type: "connection", state: "Connected" });
    onEvent({ type: "save-state", state: dirty[0] ? "Saving…" : "Saved" });
    flush();
    queueAwareness(true);
    onEvent({ type: "task", task: next.task, submission: next.submission, report: next.report });
  }
  function message(msg) {
    if (closed) return;
    if (msg.type === "sync" || msg.type === "rotated") {
      state(msg.state);
      return;
    }
    if (msg.type === "update" || msg.type === "conflict") {
      if (msg.file !== 0 || msg.revision < revisions[0]) return;
      Y.applyUpdate(docs[0], unbase64(msg.update), "remote");
      revisions[0] = msg.revision;
      if (msg.type === "conflict") {
        inflight[0] = false;
        dirty[0] = true;
        flush();
      }
      return;
    }
    if (msg.type === "saved") {
      revisions[0] = Math.max(revisions[0], msg.revision);
      inflight[0] = false;
      if (msg.sequence === sequences[0]) dirty[0] = false;
      else flush();
      if (!dirty[0]) onEvent({ type: "save-state", state: "Saved" });
      return;
    }
    if (msg.type === "awareness") {
      const update = unbase64(msg.update);
      applyAwarenessUpdate(awareness, update, "remote");
      return;
    }
    if (msg.type === "awareness-leave") {
      if (Number.isInteger(msg.clientId)) removeAwarenessStates(awareness, [msg.clientId], "server");
      return;
    }
    if (msg.type === "presence") onEvent({ type: "presence", members: msg.members });
    else if (msg.type === "task")
      onEvent({ type: "task", task: msg.task, submission: msg.submission, report: msg.report });
    else if (msg.type === "cursor") onEvent(msg);
    else if (msg.type === "error") {
      inflight[0] = false;
      onEvent(msg);
    }
  }
  function open() {
    if (closed) return;
    onEvent({ type: "connection", state: "Connecting…" });
    ws = new WebSocket(
      `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/v2/rooms/${roomId}/socket`,
    );
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      chain = chain
        .then(() => message(JSON.parse(e.data)))
        .catch(() =>
          onEvent({ type: "error", error: "A room update could not be read. Reload the room and retry." }),
        );
    };
    ws.onclose = (e) => {
      connected = false;
      inflight[0] = false;
      clearInterval(ping);
      if (closed) return;
      if ([4001, 4003].includes(e.code)) {
        onEvent({ type: "connection", state: "Access ended" });
        onEvent({
          type: "error",
          error: "Your session or room access ended. Sign in again or export your device copy.",
        });
        return;
      }
      onEvent({ type: "connection", state: "Offline · edits saved on this device" });
      retry = setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 10000);
    };
    ws.onopen = () => {
      clearInterval(ping);
      ping = setInterval(() => {
        if (ws?.readyState === 1) ws.send("ping");
      }, 25000);
    };
    ws.onerror = () => onEvent({ type: "connection", state: "Connection interrupted · retrying" });
  }
  if (initialState) state(initialState);
  const ready = Promise.resolve().then(open);
  localGet(cacheKey)
    .then((cached) => {
      if (cached && !closed) Y.applyUpdate(docs[0], unbase64(cached), "restore");
    })
    .catch(() =>
      onEvent({
        type: "error",
        error: "An offline draft could not be opened. The saved room copy will be loaded.",
      }),
    );
  return {
    docs,
    awareness,
    ready,
    getFiles: () => ({ [FILES[0]]: docs[0].getText("code").toString() }),
    snapshot: () => encodeDoc(docs[0]),
    saved: () => !dirty[0] && !inflight[0],
    cursor(line) {
      if (connected) send({ type: "cursor", file: 0, line });
    },
    async invitation() {
      const res = await api(`/rooms/${roomId}/invite`, {});
      return `${location.origin}/room/${roomId}#${new URLSearchParams({ invite: res.invite }).toString()}`;
    },
    async remove(id) {
      if (!connected) throw Error("Reconnect before removing a member.");
      if (dirty[0] || inflight[0]) throw Error("Wait for changes to save before removing a member.");
      await api(`/rooms/${roomId}/remove`, { removeId: id });
    },
    async task(action, values = {}) {
      const res = await api(`/rooms/${roomId}/task`, { action, epoch, revisions: [...revisions], ...values });
      if (action === "prepare" && typeof res?.revision === "number") {
        clearTimeout(timers[0]);
        revisions[0] = Math.max(revisions[0], res.revision);
        dirty[0] = false;
        inflight[0] = false;
        onEvent({ type: "save-state", state: "Saved" });
      }
      return res;
    },
    async frozenFiles(submission) {
      const doc = newDoc();
      Y.applyUpdate(doc, unbase64(submission.files[0].update));
      const result = { [FILES[0]]: doc.getText("code").toString() };
      doc.destroy();
      return result;
    },
    close() {
      closed = true;
      generation++;
      connected = false;
      clearTimeout(retry);
      clearInterval(ping);
      clearTimeout(timers[0]);
      clearTimeout(awarenessTimer);
      awareness.off("update", awarenessUpdate);
      ws?.close();
      persistChains[0].finally(() => docs[0].destroy());
    },
  };
}
