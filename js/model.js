import { validDay, validZone } from './timezone.js';

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const views = ['Today', 'Calendar', 'Templates', 'Settings'];
export const stickers = ['./images/fluent-emoji/coffee.gif', './images/fluent-emoji/confetti.gif', './images/fluent-emoji/rocket.gif', './images/stationery.gif'];
export function requireValue(condition, message = 'This planner contains unreadable data. The original is still saved.') {
  if (!condition) throw new Error(message);
}
export const instruction = (title, notes = '', category = 'Personal') => ({ title, notes, category });
const starterTemplates = [
  { id: '75-hard', name: '75 Hard', items: [
    instruction('Complete two 45-minute workouts', 'Do at least one workout outdoors.'),
    instruction('Follow your diet', 'No cheat meals or alcohol.'),
    instruction('Drink one gallon of water'), instruction('Read 10 pages of nonfiction'), instruction('Take a progress picture')
  ] },
  { id: 'morning', name: 'Morning reset', items: [
    instruction('Drink a glass of water'), instruction('Stretch for five minutes'), instruction('Choose today’s priority')
  ] }
];
export function emptyState() {
  return {
    version: 2, tasks: [], templates: structuredClone(starterTemplates), applied: [], cleanup: [],
    prefs: { view: 'Today', zone: null, layout: 'list' }, migrationDate: null
  };
}
export function makeTask(item, day, templateId = null) {
  requireValue(validDay(day), 'Choose a valid day.');
  return {
    ...instruction(item.title.trim(), item.notes || '', item.category || 'Personal'), id: uid(),
    assignedDate: day, status: 'todo', templateId, createdAt: now(), startedAt: null, completedAt: null,
    carryForward: false, history: [], attachmentIds: []
  };
}
export const needsCarry = (task, today) =>
  task.carryForward === true && task.status !== 'completed' && task.assignedDate < today;
export function carryTasksForward(state, today) {
  let changed = false;
  for (const task of state.tasks) {
    if (!needsCarry(task, today)) continue;
    task.originalDate ??= task.assignedDate;
    task.assignedDate = today;
    changed = true;
  }
  return changed;
}
export function taskById(state, id) {
  const task = state.tasks.find(t => t.id === id);
  requireValue(task, 'This task was removed. Choose another task.');
  return task;
}
export function templateById(state, id) {
  const template = state.templates.find(t => t.id === id);
  requireValue(template, 'This template was removed.');
  return template;
}
export function applyTemplate(state, id, day) {
  const template = templateById(state, id);
  requireValue(!state.applied.some(a => a.day === day && a.id === id), 'This template has already been used on that day.');
  state.tasks.push(...template.items.map(item => makeTask(item, day, id)));
  state.applied.push({ day, id });
}
export function copyTasks(state, source, destination, id) {
  requireValue(source !== destination && validDay(destination), 'Choose a different day.');
  const originals = id ? [taskById(state, id)] : state.tasks.filter(t => t.assignedDate === source);
  requireValue(originals.length, 'There are no tasks to copy.');
  state.tasks.push(...originals.map(t => makeTask(t, destination, t.templateId)));
}
export function changeStatus(task, status) {
  if (task.status === status) return;
  const at = now();
  if (status === 'started') task.startedAt = at;
  if (status === 'completed') task.completedAt = at;
  if (status === 'todo') {
    task.startedAt = null;
    task.completedAt = null;
  }
  task.status = status;
  task.history.push({ type: status === 'todo' ? 'reopened' : status, at });
}
const str = s => typeof s === 'string';
const nonempty = s => str(s) && !!s.trim();
const unique = list => new Set(list).size === list.length;
const timestamp = s => str(s) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s) && Number.isFinite(Date.parse(s));
const nullableTime = s => s === null || timestamp(s);
const only = (object, keys) => object && typeof object === 'object' && Object.keys(object).every(key => keys.includes(key));
const itemKeys = ['title','notes','category'];
const taskKeys = [...itemKeys,'id','assignedDate','carryForward','originalDate','status','templateId','createdAt','startedAt','completedAt','attachmentIds','history','gif','gifAlt'];
const fields = i => i && nonempty(i.title) && str(i.notes) && str(i.category);
const ids = list => Array.isArray(list) && list.every(nonempty) && unique(list);
export function validate(s) {
  requireValue(only(s,['version','tasks','templates','applied','cleanup','prefs','migrationDate']) && s.version === 2 && Array.isArray(s.tasks) && Array.isArray(s.templates) && Array.isArray(s.applied));
  requireValue(only(s.prefs,['zone','view','layout']) && views.includes(s.prefs?.view) && ['list', 'board'].includes(s.prefs.layout) && (s.prefs.zone === null || validZone(s.prefs.zone)));
  requireValue(s.migrationDate === null || validDay(s.migrationDate));
  requireValue(s.tasks.every(t => only(t,taskKeys) && fields(t) && nonempty(t.id) && validDay(t.assignedDate) && ['todo', 'started', 'completed'].includes(t.status)
    && (t.carryForward === undefined || typeof t.carryForward === 'boolean')
    && (t.originalDate === undefined || (validDay(t.originalDate) && t.originalDate < t.assignedDate))
    && (t.status !== 'todo' || (t.startedAt === null && t.completedAt === null))
    && (t.status !== 'started' || (timestamp(t.startedAt) && t.completedAt === null))
    && (t.status !== 'completed' || t.createdAt === null || timestamp(t.completedAt))
    && (t.templateId === null || nonempty(t.templateId)) && [t.createdAt, t.startedAt, t.completedAt].every(nullableTime)
    && (t.gifAlt === undefined || str(t.gifAlt)) && (t.gif === undefined || stickers.includes(t.gif)) && ids(t.attachmentIds) && Array.isArray(t.history)
    && t.history.every(e => only(e,['type','at']) && ['started', 'completed', 'reopened'].includes(e?.type) && timestamp(e.at))));
  requireValue(s.templates.every(t => only(t,['id','name','items']) && nonempty(t.id) && nonempty(t.name) && Array.isArray(t.items) && t.items.length && t.items.every(i => only(i,itemKeys) && fields(i))));
  requireValue(unique(s.tasks.map(t => t.id)) && unique(s.templates.map(t => t.id)));
  const refs = s.tasks.flatMap(t => t.attachmentIds);
  requireValue(ids(s.cleanup) && unique([...refs, ...s.cleanup]));
  requireValue(s.applied.every(a => only(a,['day','id']) && nonempty(a.id) && validDay(a.day)) && unique(s.applied.map(a => a.day + '/' + a.id)));
  return s;
}
export function migrate(legacy, day) {
  requireValue(Array.isArray(legacy?.tasks), 'Your previous board could not be read. Its saved copy is untouched.');
  const state = emptyState();
  state.migrationDate = day;
  state.prefs.layout = legacy.layout === 'list' ? 'list' : 'board';
  const used = new Set();
  for (const old of legacy.tasks) {
    requireValue(nonempty(old?.title));
    const task = makeTask(instruction(old.title, old.notes, old.category), validDay(old.assignedDate) ? old.assignedDate : day);
    if (nonempty(old.id) && !used.has(old.id)) task.id = old.id;
    used.add(task.id);
    task.status = old.done ? 'completed' : 'todo';
    task.createdAt = null;
    if (stickers.includes(old.gif)) {
      task.gif = old.gif;
      task.gifAlt = str(old.gifAlt) ? old.gifAlt : 'Board sticker';
    }
    state.tasks.push(task);
  }
  return validate(state);
}
