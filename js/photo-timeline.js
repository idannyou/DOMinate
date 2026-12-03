import { timelinePhotos } from './media-storage.js';
import { openPicturePreview, thumbnailGrid } from './pictures.js';
import { dateLabel, dayInZone, localTime } from './timezone.js';
import { $, el, button, icon, group, closeModal } from './ui.js';

const pageSize = 24;
const fullDay = day => dateLabel(day, { weekday:'short', month:'long', day:'numeric', year:'numeric' });

function viewPhoto(photos, index, zone, openDay, focusDirection) {
  const entry = photos[index];
  const dialog = $('#dialog');
  function move(direction) {
    const next = index + direction;
    if (next >= 0 && next < photos.length) viewPhoto(photos, next, zone, openDay, direction);
  }
  function onKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }
  const body = openPicturePreview(entry.id, entry.title, 'Photo for ' + entry.title, {
    onDispose() {
      dialog.classList.remove('timeline-viewer');
      delete dialog.dataset.photoId;
      dialog.removeEventListener('keydown', onKey);
    }
  });
  dialog.classList.add('timeline-viewer');
  dialog.dataset.photoId = entry.id;
  dialog.addEventListener('keydown', onKey);
  const added = el('time', 'photo-added', 'Added ' + fullDay(dayInZone(zone,entry.added)) + ' at ' + localTime(zone,entry.added) + ' · ' + zone.replaceAll('_',' '));
  added.dateTime = entry.added;
  const checklist = button('View checklist for ' + dateLabel(entry.day,{month:'short',day:'numeric',year:'numeric'}), 'secondary', () => {
    dialog.addEventListener('close', () => openDay(entry.day), { once:true });
    closeModal();
  }, 'calendar');
  const footer = group('photo-caption', added, checklist);
  body.append(footer);
  if (photos.length > 1) {
    const image = body.querySelector('.full-photo');
    let start;
    image.addEventListener('touchstart', event => {
      start = event.touches.length === 1 ? event.touches[0] : null;
    }, {passive:true});
    image.addEventListener('touchcancel', () => { start = null; });
    image.addEventListener('touchend', event => {
      if (!start || event.touches.length || window.visualViewport?.scale > 1) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - start.clientX;
      const dy = end.clientY - start.clientY;
      start = null;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
    }, {passive:true});
    const previous = button('Previous photo','icon-button',() => move(-1),'left');
    const next = button('Next photo','icon-button',() => move(1),'right');
    previous.disabled = index === 0;
    next.disabled = index === photos.length - 1;
    footer.prepend(group('photo-stepper',previous,el('span','', (index + 1) + ' of ' + photos.length),next));
    if (focusDirection) {
      const control = focusDirection < 0 ? previous : next;
      (control.disabled ? (focusDirection < 0 ? next : previous) : control).focus();
    }
  }
}

export function createPhotoTimeline(root, openDay) {
  let signature, generation = 0, page = 0;
  let galleries = [];
  function clearPage() {
    for (const gallery of galleries) gallery.dispose();
    galleries = [];
    root.replaceChildren();
  }
  function empty(title, detail, action) {
    const mark = el('span','empty-note');
    mark.append(icon('photos'));
    root.replaceChildren(group('empty',mark,el('h2','',title),el('p','',detail),action));
  }
  function draw(photos, zone, focusFirst = false) {
    clearPage();
    if (!photos.length) {
      empty('No photos yet', 'Add a photo using the camera button on a task.',
        button('Open today’s checklist','secondary',() => openDay(dayInZone(zone)), 'calendar'));
      return;
    }
    page = Math.min(page, Math.ceil(photos.length / pageSize) - 1);
    const byDay = new Map();
    const offset = page * pageSize;
    photos.slice(offset, offset + pageSize).forEach((photo, i) => {
      if (!byDay.has(photo.day)) byDay.set(photo.day, []);
      byDay.get(photo.day).push({id:photo.id, index:offset + i, label:'Open photo ' + (offset + i + 1) + ' for ' + photo.title + ', ' + fullDay(photo.day)});
    });
    for (const [day, entries] of byDay) {
      const section = el('section','photo-day');
      const heading = el('h2');
      const time = el('time','',fullDay(day));
      time.dateTime = day;
      heading.append(time);
      const gallery = thumbnailGrid(entries, entry => viewPhoto(photos,entry.index,zone,openDay), null);
      galleries.push(gallery);
      section.append(heading,gallery.grid);
      root.append(section);
    }
    if (photos.length > pageSize) {
      function turn(direction) { page += direction; draw(photos,zone,true); }
      const newer = button('Newer photos','secondary',() => turn(-1),'left');
      const older = button('Older photos','secondary',() => turn(1),'right');
      newer.disabled = page === 0;
      older.disabled = offset + pageSize >= photos.length;
      root.append(group('tool-row',newer,older));
    }
    if (focusFirst) root.querySelector('.thumb')?.focus();
  }
  async function show(tasks, zone, available) {
    const linked = tasks.filter(task => task.attachmentIds.length);
    const next = JSON.stringify([available, zone, linked.map(t => [t.id,t.assignedDate,t.title,t.attachmentIds])]);
    if (signature === next) return;
    signature = next;
    const current = ++generation;
    if (!available) {
      clearPage();
      empty('Photos unavailable', 'This browser can’t open your saved photos right now.',
        button('Open today’s checklist','secondary',() => openDay(dayInZone(zone))));
      return;
    }
    if (!root.childElementCount) root.append(el('p','subtle','Opening photos…'));
    try {
      const photos = await timelinePhotos(linked);
      if (generation !== current) return;
      draw(photos, zone);
      const openId = $('#dialog').dataset.photoId;
      if (openId) {
        const index = photos.findIndex(p => p.id === openId);
        if (index < 0) closeModal();
        else viewPhoto(photos,index,zone,openDay);
      }
    } catch {
      if (generation !== current) return;
      clearPage();
      signature = undefined;
      empty('Photos unavailable', 'Your photos could not be loaded.', button('Try again','secondary',() => show(tasks,zone,available)));
    }
  }
  function hide() {
    if (signature === undefined && !root.childElementCount) return;
    ++generation;
    signature = undefined;
    page = 0;
    if ($('#dialog').classList.contains('timeline-viewer')) closeModal();
    clearPage();
  }
  return {show, hide};
}
