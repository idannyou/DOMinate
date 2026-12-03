import { readState } from './storage.js';
import { taskById } from './model.js';
import { addPicture, getPicture, removePicture, pictureSummary, recoverPicture } from './media-storage.js';
import { $, el, button, group, modal, announce, complete, confirmAction, run } from './ui.js';

export function openPicturePreview(id, title, alt, { onReady, onDispose } = {}) {
  let url;
  const body = modal(title, () => {
    if (url) URL.revokeObjectURL(url);
    onDispose?.();
  });
  const photo = el('img', 'full-photo');
  photo.alt = alt;
  photo.hidden = true;
  const message = el('p','subtle','Opening picture…');
  body.append(message, photo);
  run(async () => {
    let record;
    try { record = await getPicture(id); }
    catch { if (message.isConnected) message.textContent = 'This photo could not be opened.'; return; }
    if (!photo.isConnected) return;
    if (!record) { message.textContent = 'This photo is no longer available.'; return; }
    url = URL.createObjectURL(record.blob);
    photo.src = url;
    photo.hidden = false;
    message.remove();
    onReady?.(record, url);
  });
  return body;
}
export function showPicture(taskId, id, back) {
  const save = el('a','secondary save-picture','Save picture');
  save.hidden = true;
  const body = openPicturePreview(id, 'Progress picture', 'Progress picture', { onReady(record, url) {
    save.href = url;
    save.download = 'DOMinate-' + id + (record.mimeType === 'image/jpeg' ? '.jpg' : '.webp');
    save.hidden = false;
  } });
  body.append(group('form-actions', button('Remove picture', 'text-button danger', () => {
    confirmAction('Remove this picture?', 'This will remove the saved picture from this device.', 'Remove picture', async () => {
      const cleaned = await removePicture(taskId, id);
      back(); announce(cleaned ? 'Picture removed.' : 'Picture removed from task. File cleanup will retry next time.');
    }, back);
  }), save, button('Back to pictures','secondary',back)));
}
export function thumbnailGrid(entries, open, viewport = $('#dialog')) {
  const grid = el('div','gallery');
  const urls = [];
  let active = true;
  async function load(b) {
    const p = await getPicture(b.dataset.id);
    if (!active) return;
    if (!p) { b.textContent = 'Missing'; return; }
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = URL.createObjectURL(p.thumbnail || p.blob);
    urls.push(img.src);
    b.replaceChildren(img);
  }
  const observer = window.IntersectionObserver && new IntersectionObserver(items => {
    for (const item of items) if (item.isIntersecting) {
      observer.unobserve(item.target);
      run(() => load(item.target));
    }
  }, { root: viewport, rootMargin: '80px' });
  for (const entry of entries) {
    const b = button('', 'thumb', () => open(entry));
    b.dataset.id = entry.id;
    b.setAttribute('aria-label', entry.label);
    grid.append(b);
    if (observer) observer.observe(b);
    else run(() => load(b));
  }
  return { grid, dispose() { active = false; observer?.disconnect(); urls.forEach(url => URL.revokeObjectURL(url)); } };
}
function picker(taskId, camera, reopen) {
  const input = el('input');
  input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
  if (camera) input.setAttribute('capture','environment');
  else input.multiple = true;
  input.addEventListener('change', () => run(async () => {
    const files = [...input.files];
    if (!files.length) return;
    let saved = 0;
    try {
      for (const file of files) {
        announce('Saving picture ' + (saved + 1) + ' of ' + files.length + '…');
        await addPicture(taskId, file);
        saved++;
      }
    } catch (error) {
      if (input.isConnected) reopen();
      throw new Error((saved ? saved + ' saved. ' : '') + (error.name === 'QuotaExceededError' ? 'There isn’t enough space for this picture.' : error.message));
    }
    if (input.isConnected) reopen();
    announce(saved === 1 ? 'Picture saved.' : saved + ' pictures saved.');
  }));
  return [button(camera ? 'Take photo' : 'Choose pictures','photo-action',() => input.click(),camera ? 'photo' : 'photos'),input];
}
export function taskPictures(id, available, page = 0) {
  const task = taskById(readState(), id);
  const current = Math.min(page,Math.max(0,Math.ceil(task.attachmentIds.length / 24) - 1));
  const back = () => taskPictures(id, available, current);
  const slice = task.attachmentIds.slice(current * 24,current * 24 + 24);
  const gallery = thumbnailGrid(slice.map((key,i) => ({ id:key, label:'View picture ' + (current * 24 + i + 1) })), entry => showPicture(id, entry.id, back));
  const body = modal('Task pictures', gallery.dispose);
  body.append(el('h3','',task.title));
  if (!available) { body.append(el('p','note-text','Picture storage is unavailable in this browser. You can still use your checklist.')); return; }
  body.append(group('actions', ...picker(id, false, back), ...picker(id, true, back)), gallery.grid);
  paginate(body,task.attachmentIds.length,current,p => taskPictures(id,available,p));
  if (!task.attachmentIds.length) body.append(el('p','subtle','No pictures attached yet.'));
}
export async function reviewPictures(day, page = 0) {
  const body = modal('Saved pictures');
  const loading = el('p','subtle','Opening pictures…');
  body.append(loading);
  const { owners } = await pictureSummary();
  if (!loading.isConnected) return;
  const state = readState();
  const retired = new Set(state.cleanup);
  const entries = state.tasks.flatMap(t => t.attachmentIds.map(id => ({ id, taskId:t.id, label:t.title + ' · ' + t.assignedDate })));
  const linked = new Set(entries.map(e => e.id));
  for (const [id, taskId] of owners) if (!linked.has(id) && !retired.has(id)) entries.push({ id, taskId, label:'Recover unlinked picture', orphan:true });
  const n = Math.min(page, Math.max(0, Math.ceil(entries.length / 24) - 1));
  const back = () => run(() => reviewPictures(day, n));
  const gallery = thumbnailGrid(entries.slice(n*24, n*24+24), e => {
    if (!e.orphan) return showPicture(e.taskId, e.id, back);
    confirmAction('Recover this picture?', 'Attach it to its original task, or create a recovered task on the selected day.', 'Recover picture', async () => {
      await recoverPicture(e.id, day); complete('Picture recovered.');
    }, back);
  });
  modal('Saved pictures', gallery.dispose).append(el('p','subtle',entries.length ? 'Select a picture to view or remove it. Missing links and unlinked pictures can also be reviewed here.' : 'No pictures saved yet.'),gallery.grid);
  paginate(body,entries.length,n,p => reviewPictures(day,p));
}
function paginate(body, count, page, select) {
  if (count <= 24) return;
  const prev = button('Previous','secondary',() => select(page-1));
  const next = button('Next','secondary',() => select(page+1));
  prev.disabled = !page;
  next.disabled = (page+1)*24 >= count;
  body.append(group('tool-row',prev,el('span','subtle','Page ' + (page+1)),next));
}
