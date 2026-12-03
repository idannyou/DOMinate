import { now, uid, taskById, makeTask, instruction } from './model.js';
import { locked, readState, saveState, update } from './storage.js';
import { processImage } from './image-processing.js';

let connection;
export function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const req = indexedDB.open('dominate-media', 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('attachments', { keyPath: 'id' });
        store.createIndex('taskId', 'taskId');
      };
      req.onerror = () => reject(req.error);
      let blocked = false;
      req.onblocked = () => {
        blocked = true;
        reject(new Error('Close other planner tabs and try pictures again.'));
      };
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
  }
  return connection;
}
async function transaction(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('attachments', mode);
    let result;
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = () => reject(tx.error || new Error('Picture storage is unavailable.'));
    result = work(tx.objectStore('attachments'));
  });
}
export const getPicture = id => transaction('readonly', store => store.get(id));
export const insertPicture = record => transaction('readwrite', store => store.add(record));
export const erasePicture = id => transaction('readwrite', store => store.delete(id));
export const pictureKeys = () => transaction('readonly', store => store.getAllKeys());
function eachPicture(visit) {
  return transaction('readonly', store => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      visit(entry.value);
      entry.continue();
    };
  });
}
export async function pictureSummary() {
  let count = 0, bytes = 0;
  const owners = new Map();
  await eachPicture(p => {
    count++;
    bytes += p.blob.size + (p.thumbnail?.size || 0);
    owners.set(p.id, p.taskId);
  });
  return { count, bytes, owners };
}
export async function timelinePhotos(tasks) {
  const linked = new Map();
  for (const task of tasks) {
    for (const id of task.attachmentIds) linked.set(id, task);
  }
  const photos = [];
  if (!linked.size) return photos;
  // Keep only display metadata. Full-size images are opened individually.
  await eachPicture(record => {
    const task = linked.get(record.id);
    if (task && task.id === record.taskId) photos.push({
      id: record.id, title: task.title, day: task.assignedDate, added: record.createdAt
    });
  });
  return photos.sort((a, b) => b.day.localeCompare(a.day) || Date.parse(b.added) - Date.parse(a.added));
}
export async function addPicture(taskId, file) {
  const image = await processImage(file);
  return locked(async () => {
    taskById(readState(), taskId);
    const record = { ...image, taskId, id: uid(), createdAt: now() };
    await insertPicture(record);
    try {
      const state = readState();
      taskById(state, taskId).attachmentIds.push(record.id);
      saveState(state);
    } catch (error) {
      // If rollback also fails, Settings offers recovery of the unlinked picture.
      await erasePicture(record.id).catch(() => {});
      throw error;
    }
  });
}
// Only IDs explicitly retired by a committed user operation can be swept.
export async function flushCleanup() {
  await locked(async () => {
    const ids = readState().cleanup;
    if (!ids.length) return;
    for (const id of ids) await erasePicture(id);
    const state = readState();
    state.cleanup = state.cleanup.filter(id => !ids.includes(id));
    saveState(state);
  });
}
// Text has already committed. Report any deferred disk cleanup separately.
export async function finishCleanup() {
  try { await flushCleanup(); return true; }
  catch { return false; }
}
export async function removePicture(taskId, id) {
  await update(s => {
    const t = taskById(s, taskId);
    if (!t.attachmentIds.includes(id)) return;
    t.attachmentIds = t.attachmentIds.filter(ref => ref !== id);
    s.cleanup.push(id);
  });
  return finishCleanup();
}
export async function removeTask(id) {
  await update(s => {
    const task = taskById(s, id);
    s.cleanup.push(...task.attachmentIds);
    s.tasks = s.tasks.filter(t => t.id !== id);
  });
  return finishCleanup();
}
export function recoverPicture(id, day) {
  return locked(async () => {
    const p = await getPicture(id);
    const s = readState();
    if (!p || s.cleanup.includes(id) || s.tasks.some(t => t.attachmentIds.includes(id))) {
      throw new Error('This picture has already been handled. Refresh the picture list.');
    }
    let task = s.tasks.find(t => t.id === p.taskId);
    if (!task) {
      task = makeTask(instruction('Recovered pictures'), day);
      task.id = p.taskId;
      s.tasks.push(task);
    }
    task.attachmentIds.push(id);
    saveState(s);
  });
}
