import { weekStart, shiftDay, dateLabel, dayInZone, localTime, validDay } from './timezone.js';
import { el, group, button, field, modal, form, closeModal } from './ui.js';

export function calendarData(tasks, zone) {
  const days = new Map();
  function get(day) {
    if (!days.has(day)) days.set(day,{ total:0, done:0, started:0, events:[] });
    return days.get(day);
  }
  for (const t of tasks) {
    const d = get(t.assignedDate); d.total++;
    if (t.status === 'completed') d.done++;
    if (t.status === 'started') d.started++;
    for (const event of t.history) {
      if (event.type === 'reopened') continue;
      get(dayInZone(zone,event.at)).events.push({ ...event, title:t.title, assigned:t.assignedDate });
    }
  }
  return days;
}
const markers = { pending:'Tasks pending',partial:'Partly done or in progress',done:'All complete','started-event':'Started here','finished-event':'Completed here' };
export function renderDates(root, { selected, today, month, monthly, days, choose, move, goToday }) {
  const start = weekStart(monthly ? month : selected);
  const title = monthly ? dateLabel(month,{month:'long',year:'numeric'}) : dateLabel(start,{month:'short',day:'numeric'}) + ' – ' + dateLabel(shiftDay(start,6),{month:'short',day:'numeric'});
  const unit = monthly ? 'month' : 'week';
  const heading = el('h2');
  if (monthly) heading.append(button(title,'date-jump',() => {
    const body = modal('Go to date');
    const day = field('Choose a date',selected,'date',true);
    day.input.min = '0001-01-01'; day.input.max = '9999-12-31';
    const editor = form('Open checklist',() => {
      if (!validDay(day.input.value)) throw new Error('Choose a valid calendar date.');
      choose(day.input.value); closeModal();
    });
    editor.node.append(day.wrap,editor.actions); body.append(editor.node); day.input.focus();
  },'calendar'));
  else heading.textContent = title;
  const head = group('date-strip-head',heading,group('week-controls',button('Previous ' + unit,'icon-button',() => move(-1),'left'),
    button('Today','text-button',goToday),button('Next ' + unit,'icon-button',() => move(1),'right')));
  const grid = el('div',monthly ? 'month-grid' : 'week-grid');
  if (monthly) for (const d of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']) grid.append(el('span','month-label',d));
  for (let i = 0; i < (monthly ? 42 : 7); i++) {
    const day = shiftDay(start,i);
    if (monthly && day.slice(0,7) !== month.slice(0,7)) {
      if (i > 6) break;
      grid.append(el('span')); continue;
    }
    const cell = button('',monthly ? 'month-day' : 'week-day',() => choose(day));
    if (day === today) cell.classList.add('is-today');
    cell.setAttribute('aria-pressed',day === selected);
    if (!monthly) cell.append(el('small','',dateLabel(day,{weekday:'short'})));
    cell.append(el('strong','',String(Number(day.slice(-2)))));
    const dots = el('span','dots');
    const d = days.get(day);
    const types = [];
    if (d?.total) types.push(d.done === d.total ? 'done' : d.done || d.started ? 'partial' : 'pending');
    if (monthly && d?.events.some(e => e.type === 'started')) types.push('started-event');
    if (monthly && d?.events.some(e => e.type === 'completed')) types.push('finished-event');
    for (const type of types) dots.append(el('span','dot ' + type));
    cell.setAttribute('aria-label',[dateLabel(day),day === today ? 'Today' : '',...types.map(type => markers[type])].filter(Boolean).join(', '));
    cell.append(dots); grid.append(cell);
  }
  root.replaceChildren(head,grid);
  if (monthly) {
    const legend = el('p','legend');
    legend.append(el('span','','Blank · No tasks'));
    for (const [type,label] of Object.entries(markers)) { const key = el('span'); key.append(el('i','dot '+type),label); legend.append(key); }
    root.append(legend);
  }
}
export function renderActivity(root, events, selected, zone) {
  root.hidden = !events.length;
  if (!events.length) return;
  const list = el('ul','activity-list');
  for (const e of [...events].sort((a,b) => a.at.localeCompare(b.at))) list.append(el('li','',localTime(zone,e.at) + ' · ' + e.title + ' ' + e.type + (e.assigned !== selected ? ' (assigned '+ e.assigned + ')' : '')));
  root.replaceChildren(el('h2','','Activity on ' + dateLabel(selected,{month:'short',day:'numeric'})),list);
}
