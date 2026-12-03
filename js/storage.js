import { emptyState, migrate, validate } from './model.js';
import { dayInZone, deviceZone } from './timezone.js';

export const key = 'dominate.planner.v2';
export const legacyKey = 'dominate.task-board.v1';
const lockName = 'dominate-planner-write';
// The scoped service worker serializes saves for engines without Web Locks.
// Its message event stays alive until the tab finishes or the client disappears.
async function workerLock(work) {
  if (!navigator.serviceWorker) throw new Error('This browser cannot safely coordinate saves. Open the planner over HTTPS in a current browser.');
  const registration = await navigator.serviceWorker.register(new URL('../sw.js',import.meta.url));
  let timer;
  const channel = new MessageChannel();
  const timeout = new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error('Another save may be in progress. Close other planner tabs and try again.')),20000);
  });
  try {
    const ready = registration.active ? registration : await Promise.race([navigator.serviceWorker.ready,timeout]);
    const granted = new Promise(resolve => { channel.port1.onmessage = resolve; });
    ready.active.postMessage('planner-write',[channel.port2]);
    await Promise.race([granted,timeout]);
    clearTimeout(timer);
    return await work();
  } finally {
    clearTimeout(timer);
    channel.port1.postMessage('finished');
    channel.port1.close();
  }
}
export function locked(work) {
  return navigator.locks ? navigator.locks.request(lockName,work) : workerLock(work);
}
export function parse(raw) {
  try { return JSON.parse(raw); }
  catch { throw new Error('This file or saved planner could not be read. Your existing data is untouched.'); }
}
export function readState() {
  const raw = localStorage.getItem(key);
  if (raw !== null) return validate(parse(raw));
  const legacy = localStorage.getItem(legacyKey);
  return legacy === null ? emptyState() : migrate(parse(legacy), dayInZone(deviceZone()));
}
// Call while holding the planner lock. A single setItem is the text commit point.
export function saveState(state) {
  validate(state);
  localStorage.setItem(key, JSON.stringify(state));
  window.dispatchEvent(new Event('plannerchange'));
}
export function initialize() {
  if (localStorage.getItem(key) !== null) return readState();
  return locked(() => {
    const state = readState();
    if (localStorage.getItem(key) === null) saveState(state);
    return state;
  });
}
export function update(change) {
  return locked(() => {
    const state = readState();
    const result = change(state);
    saveState(state);
    return result;
  });
}
export function explain(error) {
  if (error?.name === 'QuotaExceededError') return 'There isn’t enough browser storage. Export a backup or free up space and try again.';
  if (error?.name === 'SecurityError') return 'Your browser is blocking local storage. Allow site storage to save your planner.';
  return error?.message || 'The change could not be saved. Please try again.';
}
