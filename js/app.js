import { views, changeStatus, taskById, needsCarry } from './model.js';
import { key, legacyKey, initialize, readState, update, explain, reconcileDay } from './storage.js';
import { deviceZone, dayInZone, dateLabel, localTime, shiftDay, shiftMonth } from './timezone.js';
import { database, flushCleanup } from './media-storage.js';
import { $, el, button, icon, group, announce, run } from './ui.js';
import { editTask, taskMenu, copyDialog, editTemplate, manageTemplate, pickTemplate, templateChoice, useTemplate, statusNames } from './editors.js';
import { taskPictures } from './pictures.js';
import { selectZone, renderSettings, download, importControl } from './settings.js';
import { calendarData, renderDates, renderActivity } from './calendar.js';
import { createPhotoTimeline } from './photo-timeline.js';

let state, today, selected, month, zone, mediaAvailable = false, following = true;
let days;
let showPhotos = false;
const timeline = createPhotoTimeline($('#photo-timeline'), day => {
  showPhotos = false;
  selectDay(day);
  const heading = $('#list-title');
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
});
const firstOf = day => day.slice(0,7) + '-01';
function selectDay(day) {
  selected = day; month = firstOf(day); following = day === today;
  render();
}
function tick() {
  if (!state) return;
  const updatedZone = state.prefs.zone || deviceZone();
  const updatedDay = dayInZone(updatedZone);
  const changed = zone !== updatedZone || updatedDay !== today;
  zone = updatedZone; today = updatedDay;
  if (!selected || (changed && following)) { selected = today; month = firstOf(today); }
  $('#clock-city').textContent = zone.replaceAll('_',' ');
  $('#clock-time').textContent = localTime(zone);
  return changed;
}
function refresh() {
  state = readState();
  tick();
  if (state.tasks.some(t => needsCarry(t,today))) run(reconcileDay);
  days = calendarData(state.tasks,zone);
  render();
}
async function navigate(view) {
  if (view === 'Today') { following = true; selected = today; month = firstOf(today); }
  if (state.prefs.view === view) render();
  else await update(s => { s.prefs.view = view; });
}
function taskRow(t) {
  const done = t.status === 'completed';
  const card = el('article','task');
  card.dataset.status = t.status;
  const check = button('', 'check-button', async () => {
    const next = done ? 'todo' : 'completed';
    await update(s => changeStatus(taskById(s,t.id),next));
    document.getElementById('check-' + t.id)?.focus({ preventScroll:true });
    announce(done ? 'Task reopened.' : 'Task completed.');
  });
  check.id = 'check-' + t.id;
  check.setAttribute('role','checkbox'); check.setAttribute('aria-checked',done);
  check.setAttribute('aria-label',(done ? 'Reopen ' : 'Complete ') + t.title);
  check.append(el('span','',done ? '✓' : ''));
  const content = group('task-content');
  content.append(el('span','badge',t.status === 'started' ? 'In progress · ' + t.category : t.category),el('h3','',t.title));
  if (t.notes) content.append(el('p','',t.notes));
  const shortDay = day => dateLabel(day,{month:'short',day:'numeric',...(day.slice(0,4) === today.slice(0,4) ? {} : {year:'numeric'})});
  const meta = group('task-meta');
  if (t.originalDate || (t.carryForward && !done)) {
    const tag = el('span','carry-tag');
    tag.append(icon('carry'),t.originalDate ? 'Carried from ' + shortDay(t.originalDate) : 'Carries forward');
    meta.append(tag);
  }
  if (t.startedAt) {
    const start = el('time','', 'Started ' + shortDay(dayInZone(zone,t.startedAt)) + ' · ' + localTime(zone,t.startedAt));
    start.dateTime = t.startedAt;
    meta.append(start);
  }
  if (meta.childElementCount) content.append(meta);
  if (t.gif) {
    const img = el('img'); img.loading = 'lazy'; img.src = t.gif; img.alt = t.gifAlt || 'Board sticker';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const sticker = el('details'); sticker.append(el('summary','','View sticker'),img); content.append(sticker);
    } else content.append(img);
  }
  const camera = button('Pictures for ' + t.title + ' (' + t.attachmentIds.length + ')','icon-button',() => taskPictures(t.id,mediaAvailable),'photo');
  if (t.attachmentIds.length) camera.append(el('span','picture-count',t.attachmentIds.length));
  card.append(check,content,camera,button('Actions for ' + t.title,'icon-button',() => taskMenu(t.id,zone),'menu'));
  return card;
}
function renderDaily() {
  const monthly = state.prefs.view === 'Calendar';
  renderDates($('#date-panel'),{ selected, today, month, monthly, days, choose:selectDay, goToday:() => selectDay(today),
    move:count => monthly ? selectDay(shiftMonth(month,count)) : selectDay(shiftDay(selected,count*7)) });
  const tasks = state.tasks.filter(t => t.assignedDate === selected);
  const root = $('#tasks');
  $('#list-title').textContent = selected === today && !monthly ? 'Daily checklist' : dateLabel(selected,{month:'short',day:'numeric'}) + ' checklist';
  root.className = state.prefs.layout;
  root.replaceChildren(...tasks.map(taskRow));
  if (!tasks.length) {
    const note = el('span','empty-note'); note.append(icon('list'));
    root.append(group('empty',note,el('h3','','A fresh page'),el('p','','Add a task or use a template to plan this day.')));
  }
  $('#list-tools').replaceChildren();
  if (tasks.length) $('#list-tools').append(button('Copy checklist to another day','text-button',() => copyDialog(selected),'copy'));
  const done = tasks.filter(t => t.status === 'completed').length;
  const percent = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
  $('#percentage').textContent = percent + '%';
  $('#fraction').textContent = done + ' of ' + tasks.length + ' complete';
  $('#progress').value = percent;
  $('#status-counts').replaceChildren(...Object.entries(statusNames).map(([key,label]) => el('span','',tasks.filter(t => t.status === key).length + ' ' + label.toLowerCase())));
  const quick = $('#quick-templates');
  quick.replaceChildren(group('tile-head',el('h2','','Quick templates'),button('View all','text-button',() => navigate('Templates'),'right')));
  for (const t of state.templates.slice(0,2)) quick.append(templateChoice(t,state.applied.some(a => a.day === selected && a.id === t.id),() => useTemplate(t.id,selected)));
  if (!state.templates.length) quick.append(button('Create a template','text-button',() => editTemplate(),'plus'));
  renderActivity($('#activity'),monthly ? days.get(selected)?.events || [] : [], selected, zone);
}
function renderTemplates() {
  const grid = el('div','template-grid');
  for (const t of state.templates) {
    const tile = el('article','template-tile');
    const items = el('ul');
    for (const item of t.items) items.append(el('li','',item.title));
    const applied = state.applied.some(a => a.day === selected && a.id === t.id);
    const apply = button(applied ? 'Added to day ✓' : 'Apply to ' + dateLabel(selected,{month:'short',day:'numeric'}),'secondary',() => useTemplate(t.id,selected));
    apply.disabled = applied;
    tile.append(group('tile-head',el('h3','',t.name),button('Manage ' + t.name,'icon-button',() => manageTemplate(t.id),'menu')),items,apply);
    grid.append(tile);
  }
  const root = $('#templates-screen');
  root.replaceChildren(group('section-head',el('h2','','My templates'),button('Create template','primary',() => editTemplate(),'plus')),grid);
  if (!state.templates.length) grid.append(el('p','subtle','Create a template to reuse a checklist on any day.'));
}
function render() {
  const view = state.prefs.view;
  const photos = view === 'Calendar' && showPhotos;
  const daily = view === 'Today' || (view === 'Calendar' && !photos);
  for (const b of $('#navigation').children) {
    if (b.dataset.view === view) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  }
  $('#hero-date').textContent = dateLabel(daily ? selected : today);
  $('#hero-date').dateTime = daily ? selected : today;
  const title = photos ? ['My ','photos'] : view === 'Today' ? ['My daily ','planner'] : view === 'Calendar' ? ['My ','calendar'] : view === 'Templates' ? ['My ','templates'] : ['Planner ','settings'];
  $('#heading').replaceChildren(title[0],el('em','',title[1]),el('b','','.'));
  $('#hero-description').textContent = photos ? 'Your progress in pictures, one day at a time.' : {
    Today:selected === today ? 'A clear view of what matters today.' : 'Your tasks and routines for this day.',
    Calendar:'Revisit a day or make room for what’s next.',
    Templates:'Keep your favorite routines ready to use.',
    Settings:'Set up your planner and look after your data.'
  }[view];
  document.title = view + ' · DOMinate';
  $('#daily').hidden = !daily; $('#date-panel').hidden = !daily;
  $('#calendar-switch').hidden = view !== 'Calendar';
  $('#show-calendar').setAttribute('aria-pressed', !photos);
  $('#show-photos').setAttribute('aria-pressed', photos);
  $('#photo-timeline').hidden = !photos;
  if (photos) timeline.show(state.tasks, zone, mediaAvailable);
  else timeline.hide();
  $('#templates-screen').hidden = view !== 'Templates'; $('#settings-screen').hidden = view !== 'Settings';
  if (daily) renderDaily();
  if (view === 'Templates') renderTemplates();
  if (view === 'Settings') renderSettings($('#settings-screen'),state,selected,mediaAvailable);
}
for (const view of views) {
  const b = button(view,'',() => navigate(view),view.toLowerCase());
  b.dataset.view = view;
  $('#navigation').append(b);
}
$('.brand').addEventListener('click',e => {
  e.preventDefault();
  if (state) run(() => navigate('Today')); else location.reload();
});
$('#add-task').addEventListener('click',() => run(() => editTask(selected)));
$('#use-template').addEventListener('click',() => run(() => pickTemplate(selected)));
$('#zone-button').addEventListener('click',() => run(selectZone));
$('#show-photos').addEventListener('click',() => { showPhotos = true; render(); });
$('#show-calendar').addEventListener('click',() => { showPhotos = false; render(); });
function publicRefresh() {
  const focused = document.activeElement;
  const label = focused?.getAttribute('aria-label');
  refresh();
  if (label && !focused.isConnected) [...document.querySelectorAll('#main button')].find(b => b.getAttribute('aria-label') === label)?.focus({preventScroll:true});
}
async function start() {
  try {
    await initialize();
  } catch (error) {
    $('#navigation').hidden = true; $('#zone-button').hidden = true;
    $('main').replaceChildren(el('h1','','Planner recovery'),el('p','',explain(error)),
      group('row',button('Save original data','secondary',() => {
        const raw = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
        if (raw !== null) download(new Blob([raw]),'DOMinate-original.json');
      }),importControl()));
    window.addEventListener('plannerchange',() => location.reload(),{once:true});
    return;
  }
  refresh();
  window.addEventListener('plannerchange',publicRefresh);
  window.addEventListener('storage',e => { if (e.key === key || e.key === null) run(publicRefresh); });
  document.addEventListener('visibilitychange',() => { if (!document.hidden) run(publicRefresh); });
  window.addEventListener('pageshow',() => run(publicRefresh));
  const clock = () => {
    if (tick() || state.tasks.some(t => needsCarry(t,today))) run(publicRefresh);
    setTimeout(clock,60000 - (Date.now() % 60000) + 25);
  };
  clock();
  try {
    await database(); mediaAvailable = true;
    await flushCleanup();
  } catch (error) {
    announce(mediaAvailable ? 'Picture cleanup will retry next time you open the planner.' : 'Picture storage is unavailable. Your text checklist still works.');
  }
  render();
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js',import.meta.url)).catch(() => announce('Offline access could not be prepared. Reopen the planner while online.'));
