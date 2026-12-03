import { taskById, changeStatus, dayComplete, rescheduleTask, reorderDay, shiftTask, requireValue, makeTask, instruction } from './model.js';
import { update, readState } from './storage.js';
import { finishCleanup } from './media-storage.js';
import { dateLabel } from './timezone.js';
import { announce, say } from './ui.js';
import { burst, confetti, stamp, haptic } from './effects.js';

const celebratedKey = 'dominate.celebrated.v1';
const celebrated = () => {
  try { return new Set(JSON.parse(localStorage.getItem(celebratedKey)) || []); } catch { return new Set(); }
};
export let lastCompletion = 0;
export const celebrationsOn = () => readState().prefs.celebrations !== false;
function celebrateDay(day) {
  const seen = celebrated();
  if (seen.has(day)) return;
  seen.add(day);
  try { localStorage.setItem(celebratedKey, JSON.stringify([...seen].sort().slice(-120))); } catch {}
  if (!celebrationsOn()) return;
  confetti();
  stamp('DOMINATED');
  haptic([12, 40, 18]);
}

export async function setDone(id, done, origin) {
  let snapshot, before, after, day, title;
  await update(s => {
    const t = taskById(s, id);
    day = t.assignedDate; title = t.title;
    before = dayComplete(s, day);
    snapshot = { status: t.status, startedAt: t.startedAt, completedAt: t.completedAt, history: t.history.length };
    changeStatus(t, done ? 'completed' : 'todo');
    after = dayComplete(s, day);
  });
  if (done) {
    lastCompletion = Date.now();
    if (origin?.isConnected && celebrationsOn()) burst(origin);
    haptic();
  }
  const finished = done && !before && after;
  announce(finished ? 'Every task done. Day dominated.' : done ? 'Task completed.' : 'Task reopened.', { label: 'Undo', run: () => update(s => {
    const t = s.tasks.find(x => x.id === id);
    if (!t || t.history.length !== snapshot.history + 1) return;
    t.status = snapshot.status; t.startedAt = snapshot.startedAt; t.completedAt = snapshot.completedAt;
    t.history.length = snapshot.history;
  }).then(() => announce((done ? 'Completion undone: ' : 'Reopen undone: ') + title + '.')) });
  if (finished) celebrateDay(day);
}

// Picture files are only erased once the undo window has passed.
const pending = new Map();
async function commit(taskId) {
  const entry = pending.get(taskId);
  if (!entry) return;
  pending.delete(taskId);
  clearTimeout(entry.timer);
  await update(s => {
    const live = new Set(s.tasks.flatMap(t => t.attachmentIds));
    for (const id of entry.ids) if (!live.has(id) && !s.cleanup.includes(id)) s.cleanup.push(id);
  });
  await finishCleanup();
}
addEventListener('pagehide', () => { for (const id of [...pending.keys()]) commit(id).catch(() => {}); });

export async function deleteTask(id) {
  let snapshot, index;
  await update(s => {
    index = s.tasks.findIndex(t => t.id === id);
    requireValue(index >= 0, 'This task was removed. Choose another task.');
    [snapshot] = s.tasks.splice(index, 1);
  });
  if (snapshot.attachmentIds.length) {
    pending.set(id, { ids: snapshot.attachmentIds, timer: setTimeout(() => commit(id).catch(() => {}), 12000) });
  }
  announce('Task deleted.', { label: 'Undo', run: async () => {
    const entry = pending.get(id);
    if (entry) { clearTimeout(entry.timer); pending.delete(id); }
    await update(s => {
      if (s.tasks.some(t => t.id === id)) return;
      const t = structuredClone(snapshot);
      t.attachmentIds = entry ? t.attachmentIds.filter(a => !s.cleanup.includes(a)) : [];
      s.tasks.splice(Math.min(index, s.tasks.length), 0, t);
      const day = t.originalDate ?? t.assignedDate;
      if (t.templateId && !s.applied.some(a => a.day === day && a.id === t.templateId)) s.applied.push({ day, id: t.templateId });
    });
    announce('Task restored.');
  } });
}

export async function moveTask(id, day) {
  let before;
  await update(s => {
    const t = taskById(s, id);
    before = { assignedDate: t.assignedDate, originalDate: t.originalDate };
    rescheduleTask(t, day);
  });
  announce('Moved to ' + dateLabel(day, { weekday: 'short', month: 'short', day: 'numeric' }) + '.', { label: 'Undo', run: async () => {
    await update(s => {
      const t = s.tasks.find(x => x.id === id);
      if (!t || t.assignedDate !== day) return;
      t.assignedDate = before.assignedDate;
      if (before.originalDate === undefined) delete t.originalDate; else t.originalDate = before.originalDate;
    });
    announce('Move undone.');
  } });
}

export async function addTask(day, title) {
  await update(s => { s.tasks.push(makeTask(instruction(title), day)); });
  say('Added ' + title + '.');
}
export async function renameTask(id, title) {
  await update(s => { taskById(s, id).title = title; });
  say('Renamed to ' + title + '.');
}
export async function saveOrder(day, ids) {
  await update(s => reorderDay(s, day, ids));
  say('Order saved.');
}
export async function nudgeTask(id, delta) {
  const moved = await update(s => shiftTask(s, id, delta));
  say(moved ? 'Moved to position ' + moved.position + ' of ' + moved.count + '.' : delta < 0 ? 'Already first.' : 'Already last.');
  return moved;
}
