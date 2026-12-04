import { taskById, changeStatus, dayComplete, rescheduleTask, reorderDay, shiftTask, requireValue, makeTask, instruction, taskDay, sessions, challengeProgress,
  applyTemplate, restartChallenge, templateById } from './model.js';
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
// Days are stored as dates and finished challenges as "challenge:<template>:<start>".
function firstTime(key) {
  const seen = celebrated();
  if (seen.has(key)) return false;
  seen.add(key);
  const days = [...seen].filter(k => !k.startsWith('challenge:')).sort().slice(-120);
  try { localStorage.setItem(celebratedKey, JSON.stringify([...days, ...[...seen].filter(k => k.startsWith('challenge:')).slice(-50)])); } catch {}
  return true;
}
function celebrateDay(day) {
  if (!firstTime(day) || !celebrationsOn()) return;
  confetti();
  stamp('DOMINATED');
  haptic([12, 40, 18]);
}
// Set when this completion finishes the last session of a challenge.
function challengeFinale(s, t, wasDone) {
  const template = t.templateId && s.templates.find(x => x.id === t.templateId);
  const r = template?.repeat;
  const day = taskDay(t);
  if (!r?.challenge || wasDone || sessions(r).at(-1) !== day) return null;
  const progress = challengeProgress(s, template, day);
  if (!progress.marks.at(-1).done) return null;
  return { key: 'challenge:' + template.id + ':' + r.start, name: template.name, done: progress.done, total: progress.total, unit: progress.unit };
}
const sessionDone = (s, t) => !!t.templateId && s.tasks.filter(x => x.templateId === t.templateId && taskDay(x) === taskDay(t)).every(x => x.status === 'completed');

export async function setDone(id, done, origin) {
  let snapshot, before, after, day, title, finale;
  await update(s => {
    const t = taskById(s, id);
    day = t.assignedDate; title = t.title;
    before = dayComplete(s, day);
    const wasDone = sessionDone(s, t);
    snapshot = { status: t.status, startedAt: t.startedAt, completedAt: t.completedAt, history: t.history.length };
    changeStatus(t, done ? 'completed' : 'todo');
    after = dayComplete(s, day);
    finale = done ? challengeFinale(s, t, wasDone) : null;
  });
  if (done) {
    lastCompletion = Date.now();
    if (origin?.isConnected && celebrationsOn()) burst(origin);
    haptic();
  }
  const finished = done && !before && after;
  const perfect = finale && finale.done === finale.total;
  const message = finale ? finale.name + (perfect ? ' dominated: ' : ' finished: ') + finale.done + ' of ' + finale.total + (finale.unit === 'Day' ? ' days.' : ' sessions.')
    : finished ? 'Every task done. Day dominated.' : done ? 'Task completed.' : 'Task reopened.';
  announce(message, { label: 'Undo', run: () => update(s => {
    const t = s.tasks.find(x => x.id === id);
    if (!t || t.history.length !== snapshot.history + 1) return;
    t.status = snapshot.status; t.startedAt = snapshot.startedAt; t.completedAt = snapshot.completedAt;
    t.history.length = snapshot.history;
  }).then(() => announce((done ? 'Completion undone: ' : 'Reopen undone: ') + title + '.')) });
  if (perfect && firstTime(finale.key)) {
    firstTime(day);
    if (celebrationsOn()) { confetti(); stamp('DOMINATED', finale.name + ' · ' + finale.total + ' of ' + finale.total); haptic([12, 40, 18, 40, 24]); }
  } else if (finished) celebrateDay(day);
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

export async function addBack(templateId, day) {
  const added = await update(s => applyTemplate(s, templateId, day));
  announce('Added back ' + (added === 1 ? '1 task' : added + ' tasks') + '.');
}
export async function startOver(templateId, today) {
  let before, start, unit;
  await update(s => {
    const r = templateById(s, templateId).repeat;
    before = { start: r.start, end: r.end };
    unit = r.days.length === 7 ? 'day' : 'session';
    start = restartChallenge(s, templateId, today);
  });
  announce(start === today ? 'Started over. Today is ' + unit + ' 1.' : 'Started over. ' + (unit === 'day' ? 'Day' : 'Session') + ' 1 is ' + dateLabel(start, { weekday: 'long', month: 'short', day: 'numeric' }) + '.', { label: 'Undo', run: async () => {
    await update(s => {
      const r = s.templates.find(t => t.id === templateId)?.repeat;
      if (r?.start === start) Object.assign(r, before);
    });
    announce('Start over undone.');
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
