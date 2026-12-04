import { challengeDay } from './model.js';
import { update } from './storage.js';
import { dayInZone, dateLabel, localTime } from './timezone.js';
import { el, icon, group, run } from './ui.js';
import { motionOK, animate, settle } from './effects.js';
import { attachGestures, moveNode, flipFrom, measure } from './gestures.js';
import { setDone, deleteTask, renameTask, saveOrder, nudgeTask, addTask } from './task-actions.js';
import { editTask, taskMenu, rescheduleDialog, confirmDelete } from './editors.js';
import { taskPictures } from './pictures.js';

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
function iconButton(label, className, glyph) {
  const b = el('button', 'icon-button ' + className);
  b.type = 'button';
  b.append(icon(glyph));
  return b;
}
function label(node, text) {
  if (node.getAttribute('aria-label') === text) return;
  node.setAttribute('aria-label', text);
  node.title = text;
}

export function createChecklist(root, { refresh }) {
  const rows = new Map(), held = new Map();
  let ctx = null, renderedDay, collapsed = null, deferred = false;
  const activeList = el('ul', 'task-list');
  const empty = group('empty');
  const note = el('span', 'empty-note');
  note.append(icon('list'));
  empty.append(note, el('h3', '', 'A fresh page'), el('p', '', 'Add a task below or use a template to plan this day.'));
  const allDone = el('p', 'all-done', 'Everything’s done. Enjoy the rest of your day.');

  const composer = el('form', 'composer');
  composer.noValidate = true;
  const plus = el('span', 'composer-plus');
  plus.append(icon('plus'));
  plus.setAttribute('aria-hidden', 'true');
  const input = el('input');
  Object.assign(input, { id: 'new-task', type: 'text', placeholder: 'Add a task', autocomplete: 'off', enterKeyHint: 'enter' });
  input.setAttribute('aria-label', 'New task');
  const add = el('button', 'composer-add', 'Add');
  add.type = 'submit';
  const more = iconButton('', 'composer-more', 'more');
  label(more, 'More options for a new task');
  composer.append(plus, input, add, more);

  const doneGroup = el('section', 'done-group');
  const doneToggle = el('button', 'done-toggle');
  doneToggle.type = 'button';
  doneToggle.setAttribute('aria-controls', 'done-list');
  const doneCount = el('span', 'done-count');
  const chevron = icon('chevron');
  chevron.classList.add('chevron');
  doneToggle.append(chevron, 'Completed', doneCount);
  const doneWrap = el('div', 'done-wrap');
  const doneList = el('ul', 'task-list done-list');
  doneList.id = 'done-list';
  doneWrap.append(doneList);
  doneGroup.append(doneToggle, doneWrap);
  root.replaceChildren(activeList, empty, allDone, composer, doneGroup);

  function createRow(id) {
    const li = el('li', 'task-row');
    li.dataset.id = id;
    const article = el('article', 'task task-card');
    const check = el('button', 'check-button');
    check.type = 'button';
    check.id = 'check-' + id;
    check.setAttribute('role', 'checkbox');
    const box = el('span', 'check-box');
    box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.5 12.5l4.2 4.2 8.8-9.4"/></svg>';
    check.append(box);
    const content = el('div', 'task-content');
    const badge = el('span', 'badge');
    const heading = el('h3');
    const titleButton = el('button', 'task-title');
    titleButton.type = 'button';
    titleButton.setAttribute('aria-describedby', 'rename-hint');
    const titleText = el('span', 'title-text');
    titleButton.append(titleText);
    heading.append(titleButton);
    content.append(badge, heading);
    const camera = iconButton('', 'photo-button', 'photo');
    const menu = iconButton('', 'menu-button', 'menu');
    article.append(check, content, camera, menu);
    li.append(article);
    li.parts = { article, check, badge, heading, titleButton, titleText, content, camera, menu };
    return li;
  }
  function paint(li, t) {
    const p = li.parts, done = t.status === 'completed';
    if (p.article.dataset.status !== t.status) p.article.dataset.status = t.status;
    p.check.setAttribute('aria-checked', done);
    label(p.check, (done ? 'Reopen ' : 'Complete ') + t.title);
    p.check.removeAttribute('title');
    const template = ctx.templates.get(t.templateId);
    const challenge = challengeDay(template, t.originalDate ?? t.assignedDate);
    setText(p.badge, (t.status === 'started' ? 'In progress · ' : '') + (challenge ? template.name + ' · ' + challenge.unit + ' ' + challenge.day + ' of ' + challenge.length : t.category));
    if (!li.classList.contains('editing')) setText(p.titleText, t.title);
    if (t.notes) {
      if (!p.notes) { p.notes = el('p', 'task-notes'); p.heading.after(p.notes); }
      setText(p.notes, t.notes);
    } else if (p.notes) { p.notes.remove(); p.notes = null; }
    const metaKey = JSON.stringify([t.originalDate, t.carryForward && !done, t.startedAt, ctx.zone, ctx.today.slice(0, 4)]);
    if (p.metaKey !== metaKey) {
      p.metaKey = metaKey;
      p.meta?.remove(); p.meta = null;
      const shortDay = day => dateLabel(day, { month: 'short', day: 'numeric', ...(day.slice(0, 4) === ctx.today.slice(0, 4) ? {} : { year: 'numeric' }) });
      const meta = group('task-meta');
      if (t.originalDate || (t.carryForward && !done)) {
        const tag = el('span', 'carry-tag');
        tag.append(icon('carry'), t.originalDate ? 'Carried from ' + shortDay(t.originalDate) : 'Carries forward');
        meta.append(tag);
      }
      if (t.startedAt) {
        const start = el('time', '', 'Started ' + shortDay(dayInZone(ctx.zone, t.startedAt)) + ' · ' + localTime(ctx.zone, t.startedAt));
        start.dateTime = t.startedAt;
        meta.append(start);
      }
      if (meta.childElementCount) { p.meta = meta; (p.notes || p.heading).after(meta); }
    }
    const gifKey = t.gif ? t.gif + '|' + matchMedia('(prefers-reduced-motion: reduce)').matches : '';
    if (p.gifKey !== gifKey) {
      p.gifKey = gifKey;
      p.gif?.remove(); p.gif = null;
      if (t.gif) {
        const img = el('img');
        img.loading = 'lazy'; img.src = t.gif; img.alt = t.gifAlt || 'Board sticker';
        if (!motionOK()) { p.gif = el('details'); p.gif.append(el('summary', '', 'View sticker'), img); } else p.gif = img;
        p.content.append(p.gif);
      }
    }
    const count = t.attachmentIds.length;
    label(p.camera, 'Pictures for ' + t.title + ' (' + count + ')');
    const badgeCount = p.camera.querySelector('.picture-count');
    if (count && !badgeCount) p.camera.append(el('span', 'picture-count', count));
    else if (count) setText(badgeCount, String(count));
    else badgeCount?.remove();
    label(p.menu, 'Actions for ' + t.title);
  }
  function ghost(node, rect, keyframes, duration) {
    const box = root.getBoundingClientRect();
    node.classList.remove('task-row');
    node.classList.add('task-ghost');
    node.querySelectorAll('.task').forEach(n => n.classList.remove('task'));
    node.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, { position: 'absolute', left: rect.left - box.left + 'px', top: rect.top - box.top + 'px', width: rect.width + 'px', height: rect.height + 'px', margin: 0 });
    root.append(node);
    const gone = () => node.remove();
    node.animate(keyframes, { duration, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.then(gone, gone);
  }
  function setCollapsed(value, animated) {
    if (collapsed === value) return;
    collapsed = value;
    doneToggle.setAttribute('aria-expanded', !value);
    doneGroup.classList.toggle('collapsed', value);
    doneWrap.getAnimations().forEach(a => a.cancel());
    doneWrap.style.overflow = '';
    if (!animated || !motionOK()) { doneWrap.hidden = value; return; }
    doneWrap.hidden = false;
    const height = doneWrap.offsetHeight;
    doneWrap.style.overflow = 'hidden';
    const frames = [{ height: '0px', opacity: 0 }, { height: height + 'px', opacity: 1 }];
    const motion = doneWrap.animate(value ? frames.reverse() : frames, { duration: value ? 200 : 260, easing: settle });
    motion.finished.then(() => { doneWrap.style.overflow = ''; doneWrap.hidden = collapsed; }, () => {});
  }
  function render(next) {
    ctx = next;
    if (gestures.busy()) { deferred = true; return; }
    deferred = false;
    const dayChanged = ctx.day !== renderedDay;
    root.classList.toggle('board', ctx.layout === 'board');
    root.classList.toggle('list', ctx.layout !== 'board');
    const animated = !dayChanged && motionOK() && !document.hidden && ctx.tasks.length < 80 && root.offsetParent !== null;
    const focused = document.activeElement;
    const focusRow = root.contains(focused) ? focused.closest('.task-row') : null;
    const focusIndex = focusRow ? [...activeList.children].indexOf(focusRow) : -1;
    const before = animated ? measure([...rows.values(), empty, allDone, composer, doneToggle].filter(n => n.isConnected && n.offsetParent)) : null;
    if (dayChanged) {
      gestures.closeAll();
      for (const li of rows.values()) li.remove();
      rows.clear();
      for (const timer of held.values()) clearTimeout(timer);
      held.clear();
    }
    const ids = new Set(ctx.tasks.map(t => t.id));
    for (const [id, li] of rows) {
      if (ids.has(id)) continue;
      rows.delete(id);
      const rect = before?.get(li);
      if (rect) ghost(li, rect, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(-28px) scale(.97)' }], 240);
      else li.remove();
    }
    const active = [], done = [];
    for (const t of ctx.tasks) (t.status === 'completed' && !held.has(t.id) ? done : active).push(t);
    const entering = [];
    const place = (list, tasks) => tasks.forEach((t, i) => {
      let li = rows.get(t.id);
      if (!li) { li = createRow(t.id); rows.set(t.id, li); entering.push(li); }
      paint(li, t);
      if (list.children[i] !== li) moveNode(list, li, list.children[i] || null);
    });
    place(activeList, active);
    place(doneList, done);
    for (const list of [activeList, doneList]) {
      for (const child of [...list.children]) if (!rows.has(child.dataset.id) || rows.get(child.dataset.id) !== child) child.remove();
    }
    empty.hidden = ctx.tasks.length > 0;
    allDone.hidden = active.length > 0 || !done.length;
    doneGroup.hidden = !done.length;
    if (doneCount.textContent !== String(done.length)) {
      const grew = Number(doneCount.textContent) < done.length;
      doneCount.textContent = done.length;
      if (grew && animated) animate(doneCount, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 360, easing: settle });
    }
    setCollapsed(ctx.hideCompleted, animated);
    if (before) {
      for (const [node, rect] of before) {
        if (node.isConnected && !node.offsetParent && rows.get(node.dataset?.id) === node) {
          ghost(node.cloneNode(true), rect, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(14px) scale(.96)' }], 260);
        }
      }
      flipFrom(new Map([...before].filter(([node]) => node.isConnected && node.offsetParent)), 300);
      entering.forEach((li, i) => li.animate([{ opacity: 0, transform: 'translateY(-8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: Math.min(i, 6) * 30, easing: settle, fill: 'backwards' }));
    } else if (dayChanged && renderedDay !== undefined) {
      animate(root, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: settle });
    }
    renderedDay = ctx.day;
    if (focusRow && root.contains(focusRow)) {
      const moved = focusRow.parentElement !== activeList && focusIndex >= 0;
      const lost = document.activeElement !== focused;
      if (moved && (focused.matches(':focus-visible') || !focusRow.offsetParent || lost)) {
        const next = activeList.children[focusIndex] || activeList.children[focusIndex - 1];
        (next?.querySelector('.check-button') || doneToggle).focus({ preventScroll: true });
      } else if (lost && focused.isConnected && focusRow.offsetParent) focused.focus({ preventScroll: true });
    }
  }
  const rerender = () => { if (ctx) render(ctx); };
  function hold(id) {
    clearTimeout(held.get(id));
    held.set(id, setTimeout(() => { held.delete(id); rerender(); }, 650));
  }
  async function toggle(li, origin) {
    const id = li.dataset.id;
    const t = ctx.tasks.find(x => x.id === id);
    if (!t) return;
    const done = t.status !== 'completed';
    const { article, check } = li.parts;
    article.dataset.status = done ? 'completed' : 'todo';
    check.setAttribute('aria-checked', done);
    if (done) {
      hold(id);
      check.classList.remove('pop');
      void check.offsetWidth;
      check.classList.add('pop');
    }
    try { await setDone(id, done, origin || check); }
    catch (error) { held.delete(id); refresh(); throw error; }
  }
  function beginEdit(li) {
    if (li.classList.contains('editing')) return;
    const { titleButton, titleText } = li.parts;
    const id = li.dataset.id, original = titleText.textContent;
    const field = el('input', 'title-input');
    Object.assign(field, { type: 'text', value: original, autocomplete: 'off', enterKeyHint: 'done' });
    field.setAttribute('aria-label', 'Rename task');
    li.classList.add('editing');
    titleButton.hidden = true;
    titleButton.after(field);
    field.focus({ preventScroll: true });
    field.setSelectionRange(original.length, original.length);
    let finished = false;
    const finish = (save, refocus) => {
      if (finished) return;
      finished = true;
      const text = field.value.trim();
      field.remove();
      titleButton.hidden = false;
      li.classList.remove('editing');
      if (refocus) titleButton.focus({ preventScroll: true });
      if (!save || !text || text === original) return;
      setText(titleText, text);
      run(async () => {
        try { await renameTask(id, text); } catch (error) { setText(titleText, original); throw error; }
      });
    };
    field.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true, true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false, true); }
    });
    field.addEventListener('blur', () => finish(true, false));
  }
  const removeTask = id => {
    const t = ctx.tasks.find(x => x.id === id);
    if (t?.attachmentIds.length) confirmDelete(id);
    else run(() => deleteTask(id));
  };
  const gestures = attachGestures(root, {
    swipeable: li => !li.classList.contains('editing'),
    sortable: li => rows.get(li.dataset.id) === li,
    onComplete: li => run(() => toggle(li)),
    onReschedule: id => rescheduleDialog(id),
    onDelete: removeTask,
    onDrop: list => run(() => saveOrder(ctx.day, [...list.children].map(li => li.dataset.id).filter(Boolean))),
    idle: () => { if (deferred) rerender(); }
  });
  root.addEventListener('click', e => {
    const li = e.target.closest('.task-row');
    if (!li || rows.get(li.dataset.id) !== li) return;
    const id = li.dataset.id;
    if (e.target.closest('.check-button')) run(() => toggle(li));
    else if (e.target.closest('.task-title')) beginEdit(li);
    else if (e.target.closest('.photo-button')) taskPictures(id, ctx.mediaAvailable);
    else if (e.target.closest('.menu-button')) taskMenu(id, ctx.zone);
  });
  root.addEventListener('keydown', e => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target.matches('input')) return;
    const li = e.target.closest('.task-row');
    if (!li) return;
    e.preventDefault();
    run(() => nudgeTask(li.dataset.id, e.key === 'ArrowUp' ? -1 : 1));
  });
  doneToggle.addEventListener('click', () => {
    const value = !collapsed;
    setCollapsed(value, true);
    run(() => update(state => { state.prefs.hideCompleted = value; }));
  });
  input.addEventListener('input', () => composer.classList.toggle('has-text', !!input.value.trim()));
  input.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !input.value) return;
    e.preventDefault();
    input.value = '';
    composer.classList.remove('has-text');
  });
  composer.addEventListener('submit', e => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    input.value = '';
    composer.classList.remove('has-text');
    input.focus({ preventScroll: true });
    run(async () => {
      try { await addTask(ctx.day, title); }
      catch (error) { if (!input.value) { input.value = title; composer.classList.add('has-text'); } throw error; }
    });
  });
  more.addEventListener('click', () => editTask(ctx.day, undefined, { title: input.value.trim(), onSaved: () => {
    input.value = '';
    composer.classList.remove('has-text');
  } }));
  return {
    render,
    focusComposer() {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center', behavior: motionOK() ? 'smooth' : 'auto' });
    }
  };
}
