import { taskById, templateById, makeTask, applyTemplate, changeStatus, copyTasks, instruction, uid, requireValue, challengeDay, challengeEnd, scheduledOn, sessions, templateStatus, taskDay } from './model.js';
import { readState, update } from './storage.js';
import { dateLabel, dayInZone, deviceZone, localTime, shiftDay, validDay, daysBetween } from './timezone.js';
import { el, group, button, icon, modal, field, form, announce, complete, confirmAction, closeModal, run } from './ui.js';
import { deleteTask, moveTask, nudgeTask } from './task-actions.js';

const trim = input => {
  const text = input.value.trim();
  requireValue(text, 'Enter a name before saving.');
  return text;
};
export function editTask(day, id, draft = {}) {
  const state = readState();
  const original = id && taskById(state, id);
  const body = modal(id ? 'Edit task' : 'Add a task');
  const title = field('Task name', original?.title ?? draft.title, 'text', true);
  const notes = field('Notes (optional)', original?.notes, 'textarea');
  const category = field('Category', original?.category || 'Personal');
  const carry = el('input');
  carry.type = 'checkbox';
  carry.checked = original?.carryForward === true;
  const option = el('label','carry-option');
  const optionText = el('span');
  const label = el('strong','','Carry forward');
  const past = day < dayInZone(state.prefs.zone || deviceZone());
  const hint = el('small','',past && original?.status !== 'completed'
    ? 'Move to today, then carry forward until complete.'
    : 'Move this task to the next day until it’s complete.');
  label.id = 'carry-label'; hint.id = 'carry-hint';
  carry.setAttribute('aria-labelledby',label.id);
  carry.setAttribute('aria-describedby',hint.id);
  optionText.append(label,hint);
  option.append(optionText,carry);
  const editor = form(id ? 'Save changes' : 'Add task', async () => {
    const item = instruction(trim(title.input), notes.input.value.trim(), category.input.value.trim() || 'Personal');
    await update(s => {
      if (id) {
        const t = taskById(s, id);
        requireValue(['title','notes','category','carryForward'].every(key => original[key] === t[key]), 'This task changed in another tab. Reopen it to edit the latest version.');
        Object.assign(t, item, { carryForward:carry.checked });
      } else s.tasks.push({ ...makeTask(item, day), carryForward:carry.checked });
    });
    draft.onSaved?.();
    complete(past && carry.checked && original?.status !== 'completed' ? 'Task carried forward to today.' : id ? 'Task updated.' : 'Task added.');
  });
  const more = el('details');
  more.append(el('summary','','Category'), category.wrap);
  editor.node.append(el('p','subtle',dateLabel(day)), title.wrap, notes.wrap, more, option, editor.actions);
  body.append(editor.node);
  title.input.focus();
}
export function copyDialog(day, id) {
  const body = modal(id ? 'Copy task' : 'Copy checklist');
  const date = field('Copy to',shiftDay(day, 1),'date',true);
  const editor = form('Copy to day',async () => {
    await update(s => copyTasks(s, day, date.input.value, id));
    complete('Copied to ' + dateLabel(date.input.value) + '.');
  });
  editor.node.append(el('p','subtle','Copies start as to do, with their notes and a fresh picture collection.'), date.wrap, editor.actions);
  body.append(editor.node);
}
export const statusNames = { todo:'To do', started:'In progress', completed:'Completed' };
export function taskMenu(id, zone) {
  const s = readState();
  const t = taskById(s, id);
  const body = modal('Task details');
  body.append(el('h3','',t.title), el('p','subtle',statusNames[t.status] + ' · Assigned ' + t.assignedDate));
  const source = t.templateId && s.templates.find(x => x.id === t.templateId);
  if (source) {
    const progress = challengeDay(source, taskDay(t));
    body.append(el('p','subtle part-of','Part of ' + source.name + (progress ? ' · ' + progress.unit + ' ' + progress.day + ' of ' + progress.length : '') + '.'));
  }
  if (t.originalDate) body.append(el('p','subtle','Originally planned for ' + dateLabel(t.originalDate,{month:'long',day:'numeric',year:'numeric'}) + '.'));
  const menu = group('row', button('Edit task','secondary',() => editTask(t.assignedDate,id),'edit'),
    button('Move to another day','secondary',() => rescheduleDialog(id),'move'),
    button('Copy to day','secondary',() => copyDialog(t.assignedDate,id),'copy'));
  const nudge = delta => async () => {
    const moved = await nudgeTask(id, delta);
    announce(moved ? 'Now position ' + moved.position + ' of ' + moved.count + '.' : delta < 0 ? 'Already first.' : 'Already last.');
  };
  const order = group('row reorder', el('span','subtle','Order'), button('Move up','icon-button',nudge(-1),'up'), button('Move down','icon-button',nudge(1),'down'));
  if (t.status === 'todo') menu.prepend(button('Start task','primary',async () => {
    await update(s => {
      const current = taskById(s, id);
      requireValue(current.status === 'todo', 'The task status has changed. Open it again.');
      changeStatus(current,'started');
    });
    complete('Task started.');
  },'start'));
  body.append(menu,order,el('h3','history-heading','History'));
  const list = el('ul','activity-list');
  function event(label, at) {
    list.append(el('li','',label + ' · ' + (at ? dayInZone(zone, at) + ' at ' + localTime(zone,at) : 'Time unknown')));
  }
  event('Created',t.createdAt);
  if (!t.createdAt && t.status === 'completed' && !t.history.length) event('Completed',null);
  for (const e of t.history) event({ started:'Started',completed:'Completed',reopened:'Reopened' }[e.type], e.at);
  body.append(list, button('Delete task','text-button danger',() => {
    if (t.attachmentIds.length) return confirmDelete(id, () => taskMenu(id,zone));
    closeModal();
    return deleteTask(id);
  }, 'trash'));
}
export function confirmDelete(id, back = closeModal) {
  const t = taskById(readState(), id);
  const n = t.attachmentIds.length;
  confirmAction('Delete task?', '“' + t.title + '” and its ' + (n === 1 ? 'picture' : n + ' pictures') + ' will be removed from this device. You can undo for a few seconds.', 'Delete task', async () => {
    closeModal();
    await deleteTask(id);
  }, back);
}
const shortLabel = day => dateLabel(day,{weekday:'short',month:'short',day:'numeric'});
export function rescheduleDialog(id) {
  const s = readState();
  const t = taskById(s, id);
  const today = dayInZone(s.prefs.zone || deviceZone());
  const body = modal('Move task');
  const move = day => {
    requireValue(validDay(day), 'Choose a valid date.');
    if (day === t.assignedDate) { complete('Already planned for that day.'); return; }
    closeModal();
    return moveTask(id, day);
  };
  body.append(el('p','subtle','“' + t.title + '” is planned for ' + shortLabel(t.assignedDate) + '.'));
  const choices = [['Today',today],['Tomorrow',shiftDay(today,1)],['Next week',shiftDay(t.assignedDate,7)]];
  for (const [name, day] of choices) {
    if (day === t.assignedDate) continue;
    const choice = button('','choice',() => move(day));
    const text = el('span','',name);
    text.append(el('small','',shortLabel(day)));
    choice.append(text, icon('right'));
    body.append(choice);
  }
  const date = field('Or pick a date', shiftDay(t.assignedDate,1), 'date', true);
  const editor = form('Move', () => move(date.input.value));
  editor.node.append(date.wrap, editor.actions);
  body.append(editor.node);
}
const weekdays = [['Mon',1],['Tue',2],['Wed',3],['Thu',4],['Fri',5],['Sat',6],['Sun',0]];
export function challengeName(r) {
  const span = daysBetween(r.start, r.end) + 1;
  if (r.days.length === 7) return span + '-day challenge';
  return (span % 7 ? span + '-day' : span / 7 + '-week') + ' challenge · ' + weekdays.filter(([, d]) => r.days.includes(d)).map(([n]) => n).join(', ');
}
export function repeatSummary(template, day) {
  const r = template.repeat;
  if (!r) return '';
  if (r.challenge) {
    const progress = challengeDay(template, day);
    if (progress) return challengeName(r) + ' · ' + progress.unit + ' ' + progress.day + ' of ' + progress.length;
    if (day < r.start) return challengeName(r) + ' · starts ' + shortLabel(r.start);
    if (day > r.end) return challengeName(r) + ' · finished ' + shortLabel(r.end);
    return challengeName(r) + ' · ' + sessions(r).length + ' sessions';
  }
  const which = r.days.length === 7 ? 'every day' : weekdays.filter(([, d]) => r.days.includes(d)).map(([n]) => n).join(', ');
  if (r.end && day > r.end) return 'Repeated ' + which + ' until ' + shortLabel(r.end);
  return 'Repeats ' + which + (day < r.start ? ' from ' + shortLabel(r.start) : '') + (r.end ? ' until ' + shortLabel(r.end) : '');
}
function repeatEditor(original, nameInput) {
  const state = readState();
  const today = dayInZone(state.prefs.zone || deviceZone());
  const appliedToday = !!original && state.applied.some(a => a.id === original.id && a.day === today);
  const r = original?.repeat;
  const box = el('fieldset','repeat-editor');
  const legend = el('legend');
  legend.append(icon('repeat'),'Repeat automatically');
  const modeField = el('label','field','Schedule');
  const mode = el('select');
  for (const [value, text] of [['off','Don’t repeat'],['daily','Every day'],['weekdays','On selected days'],['challenge','Fixed-length challenge']]) {
    const option = el('option','',text); option.value = value; mode.append(option);
  }
  mode.value = r ? (r.challenge ? 'challenge' : r.days.length === 7 ? 'daily' : 'weekdays') : 'off';
  modeField.append(mode);
  const select = (label, options, value) => {
    const wrap = el('label','field',label);
    const input = el('select');
    for (const [key, text] of options) { const option = el('option','',text); option.value = key; input.append(option); }
    input.value = value;
    wrap.append(input);
    return { wrap, input };
  };
  const runs = select('Runs', [['every','Every day'],['selected','On selected days']], r?.challenge && r.days.length < 7 ? 'selected' : 'every');
  const picker = el('div','weekday-picker');
  picker.setAttribute('role','group');
  picker.setAttribute('aria-label','Repeat on');
  const boxes = weekdays.map(([name, d]) => {
    const chip = el('label','chip');
    const check = el('input');
    check.type = 'checkbox'; check.value = d;
    check.checked = r && r.days.length < 7 ? r.days.includes(d) : d >= 1 && d <= 5;
    chip.append(check, el('span','',name));
    picker.append(chip);
    return check;
  });
  const start = field('Starts', r?.start || today, 'date', true);
  const end = field('Ends (optional)', r && !r.challenge ? r.end || '' : '', 'date');
  const named = nameInput.value.match(/\b(\d{1,3})\s*(weeks?|wks?)?\b/i);
  const span = r?.challenge ? daysBetween(r.start, r.end) + 1 : 0;
  const inWeeks = r?.challenge ? r.days.length < 7 && span % 7 === 0 : !!named?.[2];
  const length = field('Length', r?.challenge ? (inWeeks ? span / 7 : span) : Number(named?.[1]) || 30, 'number', true);
  length.input.min = 1; length.input.max = 1000; length.input.inputMode = 'numeric';
  const unit = el('select');
  unit.setAttribute('aria-label','Length unit');
  for (const [key, text] of [['days','days'],['weeks','weeks']]) { const option = el('option','',text); option.value = key; unit.append(option); }
  unit.value = inWeeks ? 'weeks' : 'days';
  length.wrap.append(group('row length-row', length.input, unit));
  const restart = select('If a day is missed', [['keep','Keep going'],['restart','Offer to start over']], r?.restart ? 'restart' : 'keep');
  const dates = group('repeat-dates', start.wrap, end.wrap, length.wrap);
  const summary = el('p','subtle repeat-summary');
  summary.setAttribute('aria-live','polite');
  function read() {
    const kind = mode.value;
    if (kind === 'off') return undefined;
    requireValue(validDay(start.input.value), 'Choose a start date for the schedule.');
    const chosen = kind === 'weekdays' || (kind === 'challenge' && runs.input.value === 'selected');
    const days = chosen ? boxes.filter(b => b.checked).map(b => Number(b.value)) : [0,1,2,3,4,5,6];
    requireValue(days.length, 'Choose at least one day to repeat on.');
    if (kind === 'challenge') {
      const n = Number(length.input.value);
      const total = n * (unit.value === 'weeks' ? 7 : 1);
      requireValue(Number.isInteger(n) && n >= 1 && total <= 1000, 'Enter a challenge length up to 1000 days.');
      return { start:start.input.value, end:challengeEnd(start.input.value, total), days, challenge:true, ...(restart.input.value === 'restart' ? { restart:true } : {}) };
    }
    const until = end.input.value || null;
    requireValue(!until || (validDay(until) && until >= start.input.value), 'The end date must be on or after the start date.');
    return { start:start.input.value, end:until, days };
  }
  function sync() {
    const kind = mode.value;
    runs.wrap.hidden = restart.wrap.hidden = kind !== 'challenge';
    picker.hidden = !(kind === 'weekdays' || (kind === 'challenge' && runs.input.value === 'selected'));
    dates.hidden = kind === 'off';
    end.wrap.hidden = kind === 'challenge';
    length.wrap.hidden = kind !== 'challenge';
    try {
      const next = read();
      if (!next) { summary.textContent = 'Apply this template yourself whenever you need it.'; return; }
      const preview = { repeat:next };
      const first = next.start > today ? next.start : today;
      const now = scheduledOn(next, today) && !appliedToday;
      summary.textContent = repeatSummary(preview, first) + '. ' + (now ? 'Today’s tasks are added when you save.' : 'Tasks are added automatically on scheduled days.') + ' Past days aren’t filled in, and deleted tasks only return if you add them back.';
    } catch (error) { summary.textContent = error.message; }
  }
  for (const control of [mode, runs.input, unit, restart.input, start.input, end.input, length.input, ...boxes]) {
    control.addEventListener('input', sync);
    control.addEventListener('change', sync);
  }
  box.append(legend, modeField, runs.wrap, picker, dates, restart.wrap, summary);
  sync();
  return { node:box, read };
}
export const missingLabel = n => n === 1 ? '1 missing task' : n + ' missing tasks';
export async function useTemplate(id, day, inDialog = false) {
  let restored, total;
  await update(s => {
    const status = templateStatus(s, templateById(s,id), day);
    restored = status.applied; total = applyTemplate(s,id,day);
  });
  const message = restored ? 'Added back ' + missingLabel(total) + '.' : 'Template added to ' + dateLabel(day) + '.';
  if (inDialog) complete(message); else announce(message);
}
// status: { applied, missing } from templateStatus. A partly deleted template offers only its missing tasks.
export function templateChoice(template, status, action) {
  const b = button('','choice',action);
  const mark = el('span','paper-mark');
  mark.append(icon('list'));
  const name = el('span','',template.name);
  name.append(el('small','',template.items.length + (template.items.length === 1 ? ' task' : ' tasks') + (template.repeat ? ' · repeats' : '')));
  const full = status.applied && !status.missing;
  b.append(group('row',mark,name), full ? el('span','subtle','Added ✓') : status.applied ? el('span','add-missing','Add ' + status.missing) : icon('plus'));
  b.disabled = full;
  b.setAttribute('aria-label', full ? 'Already added ' + template.name : status.applied ? 'Add ' + missingLabel(status.missing) + ' from ' + template.name : 'Apply ' + template.name);
  return b;
}
export function pickTemplate(day) {
  const s = readState();
  const body = modal('Use a template');
  body.append(el('p','subtle','Add a checklist to ' + dateLabel(day) + '. Templates already on this day only add their missing tasks.'));
  for (const t of s.templates) body.append(templateChoice(t,templateStatus(s,t,day),() => useTemplate(t.id,day,true)));
  if (!s.templates.length) body.append(button('Create template','primary',() => editTemplate()));
}
export function editTemplate(id, { focusSchedule = false } = {}) {
  const original = id && templateById(readState(),id);
  const body = modal(id ? 'Edit template' : 'Create template');
  const name = field('Template name',original?.name,'text',true);
  const rows = el('div');
  function addRow(item = instruction('')) {
    const block = el('section','template-item');
    const title = field('Task name',item.title,'text',true);
    const notes = field('Instructional notes (optional)',item.notes,'textarea');
    block.dataset.category = item.category;
    block.dataset.item = item.id || uid();
    const up = button('Move task up','icon-button',() => {
      if (block.previousElementSibling) rows.insertBefore(block,block.previousElementSibling);
      sync(); title.input.focus();
    },'up');
    const down = button('Move task down','icon-button',() => {
      if (block.nextElementSibling) rows.insertBefore(block.nextElementSibling,block);
      sync(); title.input.focus();
    },'down');
    const del = button('Remove task','text-button danger',() => { block.remove(); sync(); },'trash');
    block.append(title.wrap,notes.wrap,group('row',up,down,del));
    rows.append(block); sync();
    return title.input;
  }
  function sync() {
    [...rows.children].forEach((r,i) => {
      const [up,down,del] = r.querySelectorAll('button');
      up.disabled = !i; down.disabled = i === rows.children.length - 1; del.disabled = rows.children.length === 1;
    });
  }
  (original?.items || [instruction('')]).forEach(addRow);
  const schedule = repeatEditor(original, name.input);
  const comparable = t => JSON.stringify({ ...t, repeat: t.repeat && { ...t.repeat, last: undefined } });
  const sameSchedule = (a, b) => !!a && !!b && ['start','end','challenge'].every(k => (a[k] ?? null) === (b[k] ?? null)) && a.days.join() === b.days.join();
  const editor = form('Save template',async () => {
    const data = { name:trim(name.input), items:[...rows.children].map(r => ({ ...instruction(trim(r.querySelector('input')),r.querySelector('textarea').value.trim(),r.dataset.category), id:r.dataset.item })) };
    const repeat = schedule.read();
    const templateId = id || uid();
    const ranToday = s => s.applied.some(a => a.id === templateId && a.day === dayInZone(s.prefs.zone || deviceZone()));
    const before = ranToday(readState());
    await update(s => {
      if (!id) s.templates.push({ id:templateId, ...data, ...(repeat ? { repeat } : {}) });
      else {
        const t = templateById(s,id);
        requireValue(comparable(t) === comparable(original),'This template changed in another tab. Reopen it before editing.');
        Object.assign(t,data);
        if (repeat) t.repeat = sameSchedule(t.repeat, repeat) ? { ...repeat, last:t.repeat.last } : repeat;
        else delete t.repeat;
      }
    });
    complete(!before && ranToday(readState()) ? 'Template saved. Today’s tasks were added.' : 'Template saved.');
  });
  editor.node.append(name.wrap,rows,button('Add another task','secondary',() => addRow().focus(),'plus'),schedule.node,editor.actions);
  body.append(editor.node);
  if (focusSchedule) {
    const select = schedule.node.querySelector('select');
    select.focus();
    schedule.node.scrollIntoView({ block:'center' });
  } else name.input.focus();
}
export function manageTemplate(id) {
  const template = templateById(readState(),id);
  const body = modal(template.name);
  body.append(group('row',
    button('Edit template','primary',() => editTemplate(id),'edit'),
    button('Duplicate','secondary',async () => {
      await update(s => {
        const copy = structuredClone(templateById(s,id));
        copy.id = uid(); copy.name += ' (copy)'; delete copy.repeat; s.templates.push(copy);
      });
      complete('Template duplicated.');
    },'copy'),button('Delete template','text-button danger',() => confirmAction('Delete template?', 'Remove “' + template.name + '” from your templates? Existing daily tasks will stay in your planner.', 'Delete template', async () => {
      await update(s => { s.templates = s.templates.filter(t => t.id !== id); });
      complete('Template deleted.');
    },closeModal),'trash')));
}
