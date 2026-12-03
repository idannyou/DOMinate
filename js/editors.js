import { taskById, templateById, makeTask, applyTemplate, changeStatus, copyTasks, instruction, uid, requireValue } from './model.js';
import { readState, update } from './storage.js';
import { dateLabel, dayInZone, deviceZone, localTime, shiftDay } from './timezone.js';
import { removeTask } from './media-storage.js';
import { el, group, button, icon, modal, field, form, announce, complete, confirmAction, closeModal } from './ui.js';

const trim = input => {
  const text = input.value.trim();
  requireValue(text, 'Enter a name before saving.');
  return text;
};
export function editTask(day, id) {
  const state = readState();
  const original = id && taskById(state, id);
  const body = modal(id ? 'Edit task' : 'Add a task');
  const title = field('Task name', original?.title, 'text', true);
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
  const t = taskById(readState(), id);
  const body = modal('Task details');
  body.append(el('h3','',t.title), el('p','subtle',statusNames[t.status] + ' · Assigned ' + t.assignedDate));
  if (t.originalDate) body.append(el('p','subtle','Originally planned for ' + dateLabel(t.originalDate,{month:'long',day:'numeric',year:'numeric'}) + '.'));
  const menu = group('row', button('Edit task','secondary',() => editTask(t.assignedDate,id),'edit'),
    button('Copy to day','secondary',() => copyDialog(t.assignedDate,id),'copy'));
  if (t.status === 'todo') menu.prepend(button('Start task','primary',async () => {
    await update(s => {
      const current = taskById(s, id);
      requireValue(current.status === 'todo', 'The task status has changed. Open it again.');
      changeStatus(current,'started');
    });
    complete('Task started.');
  },'start'));
  body.append(menu,el('h3','history-heading','History'));
  const list = el('ul','activity-list');
  function event(label, at) {
    list.append(el('li','',label + ' · ' + (at ? dayInZone(zone, at) + ' at ' + localTime(zone,at) : 'Time unknown')));
  }
  event('Created',t.createdAt);
  if (!t.createdAt && t.status === 'completed' && !t.history.length) event('Completed',null);
  for (const e of t.history) event({ started:'Started',completed:'Completed',reopened:'Reopened' }[e.type], e.at);
  body.append(list, button('Delete task','text-button danger',() => confirmAction('Delete task?', '“' + t.title + '” and its saved pictures will be removed from this device.', 'Delete task',async () => {
    const cleaned = await removeTask(id);
    complete(cleaned ? 'Task deleted.' : 'Task deleted. Picture cleanup will retry next time.');
  },() => taskMenu(id,zone)), 'trash'));
}
export async function useTemplate(id, day, inDialog = false) {
  await update(s => applyTemplate(s,id,day));
  const message = 'Template added to ' + dateLabel(day) + '.';
  if (inDialog) complete(message); else announce(message);
}
export function templateChoice(template, applied, action) {
  const b = button('','choice',action);
  const mark = el('span','paper-mark');
  mark.append(icon('list'));
  const name = el('span','',template.name);
  name.append(el('small','',template.items.length + (template.items.length === 1 ? ' task' : ' tasks')));
  b.append(group('row',mark,name), applied ? el('span','subtle','Added ✓') : icon('plus'));
  b.disabled = applied;
  b.setAttribute('aria-label', (applied ? 'Already added ' : 'Apply ') + template.name);
  return b;
}
export function pickTemplate(day) {
  const s = readState();
  const body = modal('Use a template');
  body.append(el('p','subtle','Add a checklist to ' + dateLabel(day) + '.'));
  for (const t of s.templates) body.append(templateChoice(t,s.applied.some(a => a.day === day && a.id === t.id),() => useTemplate(t.id,day,true)));
  if (!s.templates.length) body.append(button('Create template','primary',() => editTemplate()));
}
export function editTemplate(id) {
  const original = id && templateById(readState(),id);
  const body = modal(id ? 'Edit template' : 'Create template');
  const name = field('Template name',original?.name,'text',true);
  const rows = el('div');
  function addRow(item = instruction('')) {
    const block = el('section','template-item');
    const title = field('Task name',item.title,'text',true);
    const notes = field('Instructional notes (optional)',item.notes,'textarea');
    block.dataset.category = item.category;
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
  const editor = form('Save template',async () => {
    const data = { name:trim(name.input), items:[...rows.children].map(r => instruction(trim(r.querySelector('input')),r.querySelector('textarea').value.trim(),r.dataset.category)) };
    await update(s => {
      if (!id) s.templates.push({ id:uid(), ...data });
      else {
        const t = templateById(s,id);
        requireValue(JSON.stringify(t) === JSON.stringify(original),'This template changed in another tab. Reopen it before editing.');
        Object.assign(t,data);
      }
    });
    complete('Template saved.');
  });
  editor.node.append(name.wrap,rows,button('Add another task','secondary',() => addRow().focus(),'plus'),editor.actions);
  body.append(editor.node); name.input.focus();
}
export function manageTemplate(id) {
  const template = templateById(readState(),id);
  const body = modal(template.name);
  body.append(group('row',
    button('Edit template','primary',() => editTemplate(id),'edit'),
    button('Duplicate','secondary',async () => {
      await update(s => {
        const copy = structuredClone(templateById(s,id));
        copy.id = uid(); copy.name += ' (copy)'; s.templates.push(copy);
      });
      complete('Template duplicated.');
    },'copy'),button('Delete template','text-button danger',() => confirmAction('Delete template?', 'Remove “' + template.name + '” from your templates? Existing daily tasks will stay in your planner.', 'Delete template', async () => {
      await update(s => { s.templates = s.templates.filter(t => t.id !== id); });
      complete('Template deleted.');
    },closeModal),'trash')));
}
