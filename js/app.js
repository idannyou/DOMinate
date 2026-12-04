import { views, needsCarry, needsRecurring, streaks, challengeDay, templateStatus, challengeProgress } from './model.js';
import { key, legacyKey, initialize, readState, update, explain, reconcileDay } from './storage.js';
import { deviceZone, dayInZone, dateLabel, localTime, shiftDay, shiftMonth, weekStart } from './timezone.js';
import { database, flushCleanup } from './media-storage.js';
import { $, el, button, icon, group, announce, run, idle } from './ui.js';
import { copyDialog, editTemplate, manageTemplate, pickTemplate, templateChoice, useTemplate, statusNames, repeatSummary, missingLabel } from './editors.js';
import { selectZone, renderSettings, download, importControl } from './settings.js';
import { calendarData, renderDates, renderActivity } from './calendar.js';
import { createPhotoTimeline } from './photo-timeline.js';
import { createChecklist } from './checklist.js';
import { createChallenges } from './challenges.js';
import { countTo, animate, spring } from './effects.js';
import { lastCompletion } from './task-actions.js';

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
const unsettled = () => state.tasks.some(t => needsCarry(t,today)) || needsRecurring(state,today);
function refresh() {
  state = readState();
  tick();
  if (unsettled()) run(reconcileDay);
  days = calendarData(state.tasks,zone);
  render();
}
const checklist = createChecklist($('#tasks'), { refresh });
const challenges = createChallenges($('#challenges'), { openDay: day => selectDay(day) });
const renderChallenges = () => challenges.render({ state, selected, today, mediaAvailable });
$('#challenges').addEventListener('challenge-toggle', renderChallenges);
const signatures = new WeakMap();
// Rebuilds a region only when the data it shows has changed.
function patch(root, signature, build) {
  if (signatures.get(root) === signature) return;
  signatures.set(root, signature);
  build();
}
async function navigate(view) {
  if (view === 'Today') { following = true; selected = today; month = firstOf(today); }
  if (state.prefs.view === view) render();
  else await update(s => { s.prefs.view = view; });
}
let shownStreak = null, progressDay;
function renderProgress(tasks) {
  const done = tasks.filter(t => t.status === 'completed').length;
  const percent = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
  const sameDay = progressDay === selected;
  progressDay = selected;
  countTo($('#percentage'), percent, '%', !sameDay);
  $('#fraction').textContent = done + ' of ' + tasks.length + ' complete';
  const bar = $('#progress');
  bar.setAttribute('aria-valuenow', percent);
  bar.setAttribute('aria-valuetext', percent + '%, ' + done + ' of ' + tasks.length + ' complete');
  bar.classList.toggle('instant', !sameDay);
  bar.style.setProperty('--progress', percent / 100);
  const complete = tasks.length > 0 && done === tasks.length;
  $('.progress-card').classList.toggle('is-complete', complete);
  $('#day-stamp').hidden = !complete;
  patch($('#status-counts'), tasks.map(t => t.status).join(), () => $('#status-counts').replaceChildren(...Object.entries(statusNames).map(([key,label]) => el('span','',tasks.filter(t => t.status === key).length + ' ' + label.toLowerCase()))));
  const { current, longest } = streaks(state.tasks, today);
  const streak = $('#streak');
  streak.classList.toggle('active', current > 0);
  $('#streak-count').textContent = current;
  $('#streak-best').textContent = longest ? '· best ' + longest : '· finish a day to start';
  if (shownStreak !== null && current > shownStreak && Date.now() - lastCompletion < 3000 && state.prefs.celebrations !== false) {
    animate($('#streak .flame'), [{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(1.45) rotate(-8deg)', offset: .35 }, { transform: 'scale(.92) rotate(4deg)', offset: .65 }, { transform: 'scale(1) rotate(0)' }], { duration: 760, easing: spring });
    animate($('#streak-count'), [{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: spring });
  }
  shownStreak = current;
}
function renderDaily() {
  const monthly = state.prefs.view === 'Calendar';
  const start = weekStart(monthly ? month : selected);
  const visible = Array.from({ length: monthly ? 42 : 7 }, (_, i) => days.get(shiftDay(start, i)));
  patch($('#date-panel'), JSON.stringify([selected, today, month, monthly, visible.map(d => d && [d.total, d.done, d.started, d.events.map(e => e.type).join()])]), () =>
    renderDates($('#date-panel'),{ selected, today, month, monthly, days, choose:selectDay, goToday:() => selectDay(today),
      move:count => monthly ? selectDay(shiftMonth(month,count)) : selectDay(shiftDay(selected,count*7)) }));
  const tasks = state.tasks.filter(t => t.assignedDate === selected);
  const title = selected === today && !monthly ? 'Daily checklist' : dateLabel(selected,{month:'short',day:'numeric'}) + ' checklist';
  if ($('#list-title').textContent !== title) $('#list-title').textContent = title;
  checklist.render({ day:selected, today, zone, tasks, layout:state.prefs.layout, hideCompleted:state.prefs.hideCompleted === true,
    templates:new Map(state.templates.map(t => [t.id, t])), mediaAvailable });
  patch($('#list-tools'), selected + tasks.length, () => {
    $('#list-tools').replaceChildren();
    if (tasks.length) $('#list-tools').append(button('Copy checklist to another day','text-button',() => copyDialog(selected),'copy'));
  });
  renderProgress(tasks);
  renderChallenges();
  const quick = $('#quick-templates');
  const quickStatus = state.templates.slice(0,2).map(t => templateStatus(state,t,selected));
  patch(quick, JSON.stringify([selected, state.templates.slice(0,2), state.templates.length, quickStatus]), () => {
    quick.replaceChildren(group('tile-head',el('h2','','Quick templates'),button('View all','text-button',() => navigate('Templates'),'right')));
    state.templates.slice(0,2).forEach((t, i) => quick.append(templateChoice(t,quickStatus[i],() => useTemplate(t.id,selected))));
    if (!state.templates.length) quick.append(button('Create a template','text-button',() => editTemplate(),'plus'));
  });
  renderActivity($('#activity'),monthly ? days.get(selected)?.events || [] : [], selected, zone);
}
function challengeLine() {
  for (const t of state.templates) {
    const progress = challengeDay(t, selected);
    if (progress) return progress.unit + ' ' + progress.day + ' of ' + progress.length + ' · ' + t.name + '.';
  }
  return null;
}
function renderTemplates() {
  const grid = el('div','template-grid');
  for (const t of state.templates) {
    const tile = el('article','template-tile');
    const items = el('ul');
    for (const item of t.items) items.append(el('li','',item.title));
    const { applied, missing } = templateStatus(state, t, selected);
    const when = dateLabel(selected,{month:'short',day:'numeric'});
    const apply = button(!applied ? 'Apply to ' + when : missing ? 'Add ' + missingLabel(missing) : 'Added to day ✓','secondary',() => useTemplate(t.id,selected));
    apply.disabled = applied && !missing;
    let summary = t.repeat ? repeatSummary(t, today) : '';
    if (t.repeat?.challenge && today > t.repeat.end) {
      const result = challengeProgress(state, t, today);
      summary += ' · ' + result.done + ' of ' + result.total + ' done';
    }
    const schedule = button(t.repeat ? summary : 'Repeat automatically','text-button repeat-link',() => editTemplate(t.id,{ focusSchedule:true }),'repeat');
    if (t.repeat) schedule.classList.add('is-on');
    schedule.setAttribute('aria-label', (t.repeat ? summary + '. Change schedule for ' : 'Repeat ') + t.name);
    tile.append(group('tile-head',el('h3','',t.name),button('Manage ' + t.name,'icon-button',() => manageTemplate(t.id),'menu')),items,schedule,apply);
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
    Today:challengeLine() || (selected === today ? 'A clear view of what matters today.' : 'Your tasks and routines for this day.'),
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
$('#add-task').addEventListener('click',() => checklist.focusComposer());
$('#use-template').addEventListener('click',() => run(() => pickTemplate(selected)));
$('#zone-button').addEventListener('click',() => run(selectZone));
document.addEventListener('touchstart',() => {},{ passive:true });
$('#show-photos').addEventListener('click',() => { showPhotos = true; render(); });
$('#show-calendar').addEventListener('click',() => { showPhotos = false; render(); });
const updatedKey = 'dominate.updated';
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
  try {
    if (sessionStorage.getItem(updatedKey)) { sessionStorage.removeItem(updatedKey); announce('Updated to the latest version.'); }
  } catch {}
  window.addEventListener('plannerchange',publicRefresh);
  window.addEventListener('storage',e => { if (e.key === key || e.key === null) run(publicRefresh); });
  document.addEventListener('visibilitychange',() => { if (!document.hidden) run(publicRefresh); });
  window.addEventListener('pageshow',() => run(publicRefresh));
  const clock = () => {
    if (tick() || unsettled()) run(publicRefresh);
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
let reloading = false;
// A new version only replaces the cached app files. Wait until reloading cannot interrupt anything.
function reloadWhenIdle() {
  if (reloading) return;
  reloading = true;
  const attempt = () => {
    if (!document.hidden && !idle()) { setTimeout(attempt,1500); return; }
    try { sessionStorage.setItem(updatedKey,'1'); } catch {}
    location.reload();
  };
  attempt();
}
async function prepareOffline() {
  const failed = () => announce('Offline access could not be prepared. Reopen the planner while online.');
  let registration;
  try {
    registration = await navigator.serviceWorker.register(new URL('../sw.js',import.meta.url));
    const worker = registration.active ? null : registration.installing || registration.waiting;
    worker?.addEventListener('statechange',() => {
      if (worker.state === 'activated') announce('Ready to use offline.');
      else if (worker.state === 'redundant') failed();
    });
  } catch { failed(); return; }
  let controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange',() => {
    if (controlled) reloadWhenIdle();
    controlled = true;
  });
  // Installed apps resume without navigating, so check whenever the planner returns or reconnects.
  const check = () => { if (navigator.onLine) registration.update().catch(() => {}); };
  document.addEventListener('visibilitychange',() => { if (!document.hidden) check(); });
  window.addEventListener('online',check);
  setInterval(check,30 * 60000);
}
if ('serviceWorker' in navigator) prepareOffline();
if (navigator.storage?.persist) navigator.storage.persisted().then(on => on || navigator.storage.persist()).catch(() => {});
