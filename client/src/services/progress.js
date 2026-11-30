import { api } from "./api.js";
import { localGet, localPut } from "./storage.js";
const queues = new Map();
function mergeProgress(a = {}, b = {}) {
  const [older, newer] = (a.updatedAt || 0) > (b.updatedAt || 0) ? [b, a] : [a, b];
  return {
    ...older,
    ...newer,
    teamPassed: !!(a.teamPassed || b.teamPassed),
    checkPassed: !!(a.checkPassed || b.checkPassed),
    attempts: Math.max(a.attempts || 0, b.attempts || 0),
  };
}
export async function readProgress(user, records) {
  const result = {};
  for (let i = 1; i <= 10; i++) {
    const itemId = "mission-" + i,
      server = records.find((r) => r.item_id === itemId),
      cached = await localGet("progress:" + user.id + ":" + itemId);
    const local = cached && !cached.v ? cached : {};
    result[String(i)] = { ...mergeProgress(server?.data || {}, local), version: server?.version || 0 };
  }
  return result;
}
export function saveProgress(user, missionId, value) {
  const itemId = "mission-" + missionId,
    key = "progress:" + user.id + ":" + itemId,
    requested = { ...value, updatedAt: Date.now() };
  delete requested.version;
  const work = (queues.get(key) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      let next = mergeProgress((await localGet(key)) || {}, requested);
      await localPut(key, next);
      for (let attempt = 0; attempt < 4; attempt++) {
        const account = await api("/me"),
          record = account.progress.find((r) => r.item_id === itemId);
        next = mergeProgress(record?.data || {}, next);
        delete next.version;
        await localPut(key, next);
        try {
          const response = await api("/progress", { itemId, data: next, version: record?.version || 0 });
          return { ...next, version: response.version };
        } catch (e) {
          if (e.status !== 409 || attempt === 3) throw e;
        }
      }
    });
  queues.set(key, work);
  work
    .finally(() => {
      if (queues.get(key) === work) queues.delete(key);
    })
    .catch(() => {});
  return work;
}
