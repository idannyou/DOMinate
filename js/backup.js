import { validate, uid, requireValue } from './model.js';
import { parse, locked, readState, saveState } from './storage.js';
import { pictureKeys, getPicture, insertPicture, erasePicture, finishCleanup } from './media-storage.js';

export const maxBackup = 64 * 1024 * 1024;
const tooLarge = 'This backup exceeds the 64 MB limit. Save individual pictures before reducing your collection.';
const check = ok => requireValue(ok, 'This backup is incomplete or damaged. Your planner is untouched.');
const encode = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
function refs(state) {
  return new Map(state.tasks.flatMap(t => t.attachmentIds.map(id => [id, t.id])));
}
export function exportBackup(onProgress = () => {}) {
  return locked(async () => {
    const state = readState();
    const expected = refs(state);
    const retired = new Set(state.cleanup);
    // Include recoverable, unlinked pictures as well as visible task attachments.
    const keys = (await pictureKeys()).filter(id => !retired.has(id));
    state.cleanup = [];
    const header = JSON.stringify({ format: 'DOMinate', version: 1, state }).slice(0, -1) + ',"pictures":[';
    const chunks = [header];
    let length = new Blob(chunks).size + 2;
    for (const [index, id] of keys.entries()) {
      const p = await getPicture(id);
      check(p && (!expected.has(id) || expected.get(id) === p.taskId));
      expected.delete(id);
      if (length + (p.blob.size + (p.thumbnail?.size || 0)) * 4 / 3 > maxBackup) throw new Error(tooLarge);
      const record = {
        id, taskId: p.taskId, createdAt: p.createdAt, mimeType: p.mimeType, width: p.width, height: p.height,
        data: await encode(p.blob), thumb: p.thumbnail ? await encode(p.thumbnail) : null
      };
      const chunk = new Blob([(index ? ',' : '') + JSON.stringify(record)]);
      chunks.push(chunk);
      length += chunk.size;
      onProgress(index + 1, keys.length);
    }
    requireValue(!expected.size, 'A linked picture is missing. Review pictures in Settings before exporting.');
    if (length > maxBackup) throw new Error(tooLarge);
    return new Blob([...chunks, ']}'], { type: 'application/json' });
  });
}
function decode(data, mime) {
  check(typeof data === 'string' && data.length > 0);
  const binary = atob(data);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const signature = (offset, text) => [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));
  check(mime === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : signature(0,'RIFF') && signature(8,'WEBP'));
  return new Blob([bytes], { type: mime });
}
async function checkImage(blob, width, height) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    check(img.naturalWidth === width && img.naturalHeight === height || width === undefined && img.naturalWidth <= 240 && img.naturalHeight <= 240);
  } finally { URL.revokeObjectURL(url); }
}
export async function inspectBackup(file) {
  if (file.size > maxBackup) throw new Error(tooLarge);
  const b = parse(await file.text());
  check(b?.format === 'DOMinate' && b.version === 1 && Array.isArray(b.pictures));
  validate(b.state);
  check(!b.state.cleanup.length);
  const expected = refs(b.state);
  const seen = new Set();
  for (const p of b.pictures) {
    check(p && typeof p.id === 'string' && p.id && !seen.has(p.id) && typeof p.taskId === 'string' && p.taskId.trim()
      && ['image/webp', 'image/jpeg'].includes(p.mimeType) && [p.width, p.height].every(n => Number.isInteger(n) && n > 0 && n <= 1600)
      && typeof p.createdAt === 'string' && Number.isFinite(Date.parse(p.createdAt)) && (!expected.has(p.id) || expected.get(p.id) === p.taskId));
    try {
      await checkImage(decode(p.data, p.mimeType), p.width, p.height);
      if (p.thumb !== null) await checkImage(decode(p.thumb, p.mimeType));
    } catch { check(false); }
    seen.add(p.id);
    expected.delete(p.id);
  }
  check(!expected.size);
  return b;
}
// Stage under fresh IDs. A crash before the text commit leaves the old planner live.
export async function restoreBackup(backup, onProgress = () => {}) {
  await locked(async () => {
    const state = structuredClone(backup.state);
    const oldKeys = await pictureKeys();
    const remap = new Map();
    try {
      for (const [index, p] of backup.pictures.entries()) {
        const id = uid();
        const blob = decode(p.data, p.mimeType);
        await insertPicture({ id, taskId: p.taskId, createdAt: p.createdAt, width: p.width, height: p.height,
          blob, size: blob.size, mimeType: p.mimeType, thumbnail: p.thumb ? decode(p.thumb, p.mimeType) : null });
        remap.set(p.id, id);
        onProgress(index + 1, backup.pictures.length);
      }
      state.tasks.forEach(t => { t.attachmentIds = t.attachmentIds.map(id => remap.get(id)); });
      // Replacing unlinked records requires coordination with other tabs, too.
      state.cleanup = oldKeys;
      saveState(state);
    } catch (error) {
      for (const id of remap.values()) await erasePicture(id).catch(() => {});
      throw error;
    }
  });
  return finishCleanup();
}
