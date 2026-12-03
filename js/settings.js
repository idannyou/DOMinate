import { zones, validZone, deviceZone, dayInZone } from './timezone.js';
import { streaks } from './model.js';
import { update, readState } from './storage.js';
import { pictureSummary } from './media-storage.js';
import { inspectBackup, restoreBackup, exportBackup, maxBackup } from './backup.js';
import { reviewPictures } from './pictures.js';
import { el, button, field, group, modal, confirmAction, announce, complete, run } from './ui.js';

export function selectZone() {
  const { zone } = readState().prefs;
  const body = modal('Time zone');
  const search = field('Search by city or time zone','','search');
  search.input.placeholder = 'City, e.g. Dubai';
  const results = el('div','zone-results');
  const all = zones();
  const set = async value => {
    await update(s => { s.prefs.zone = value; });
    complete(value ? 'Using ' + value.replaceAll('_',' ') + '.' : 'Using your device time zone.');
  };
  function refresh() {
    const q = search.input.value.trim();
    const normalize = value => value.toLowerCase().replaceAll('_',' ');
    const matches = all.filter(z => normalize(z).includes(normalize(q)));
    if (q && validZone(q) && !matches.includes(q)) matches.unshift(q);
    results.replaceChildren(...matches.map(z => button(z.replaceAll('_',' ') + (z === zone ? ' ✓' : ''),'choice',() => set(z))));
    if (!matches.length) results.append(el('p','subtle','No matching time zones.'));
  }
  search.input.addEventListener('input',refresh);
  body.append(button('Use device time · ' + deviceZone().replaceAll('_',' '),'secondary',() => set(null),'globe'),search.wrap,results);
  refresh(); search.input.focus();
}
const size = bytes => bytes < 1048576 ? Math.round(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
function box(title, ...nodes) {
  const section = el('section','box');
  section.append(el('h2','',title),...nodes.filter(Boolean)); return section;
}
export function download(blob, filename) {
  const a = el('a');
  const url = URL.createObjectURL(blob);
  a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
async function exportFile(day, control) {
  control.disabled = true;
  try {
    const blob = await exportBackup((i,n) => announce('Preparing picture ' + i + ' of ' + n + '…'));
    download(blob,'DOMinate-' + day + '.json');
    announce('Backup ready to save.');
  } finally { control.disabled = false; }
}
export async function importFile(file) {
  if (!file) return;
  announce('Checking backup…');
  const backup = await inspectBackup(file);
  confirmAction('Replace this planner?', 'Restore ' + backup.state.tasks.length + ' tasks, ' + backup.state.templates.length + ' templates and ' + backup.pictures.length + ' pictures from this backup? This replaces the planner on this device.', 'Replace and restore',async () => {
    const cleaned = await restoreBackup(backup,(i,n) => announce('Restoring picture ' + i + ' of ' + n + '…'));
    complete(cleaned ? 'Backup restored.' : 'Backup restored. Old picture files will be cleaned up next time.');
  });
}
export function importControl() {
  const input = el('input');
  input.type = 'file'; input.accept = '.json,application/json'; input.hidden = true;
  input.addEventListener('change',() => {
    const file = input.files[0]; input.value = '';
    run(() => importFile(file));
  });
  return group('row',button('Restore backup','secondary',() => input.click()),input);
}
export function renderSettings(root, s, day, available) {
  const grid = el('div','settings-grid');
  const zone = s.prefs.zone || deviceZone();
  const storage = el('p','','Checking picture storage…');
  const estimate = el('p','','');
  const persistent = el('p','','');
  const protect = button('Request storage protection','secondary',async () => {
    const granted = await navigator.storage.persist();
    persistent.textContent = granted ? 'Storage protection is on.' : 'Your browser did not grant protection. Save a backup regularly.';
    protect.hidden = granted;
  });
  const controls = group('row',button('Review pictures','secondary',() => reviewPictures(day),'photos'));
  controls.querySelector('button').disabled = !available;
  if (navigator.storage?.persist) controls.append(protect);
  const layout = s.prefs.layout;
  const layoutButtons = ['list','board'].map(value => {
    const b = button(value === 'list' ? 'List' : 'Board','secondary',() => update(state => { state.prefs.layout = value; }));
    b.setAttribute('aria-pressed',layout === value); return b;
  });
  const backupControls = available ? group('row',button('Export backup','primary',b => exportFile(day,b)),importControl()) :
    group('row',button('Save text-only backup','secondary',() => {
      const text = readState();
      text.cleanup = [];
      for (const task of text.tasks) task.attachmentIds = [];
      const blob = new Blob([JSON.stringify({ format:'DOMinate', version:1, state:text, pictures:[] })], { type:'application/json' });
      if (blob.size > maxBackup) throw new Error('This text backup exceeds the 64 MB limit.');
      download(blob,'DOMinate-text-only-' + day + '.json');
      announce('Text-only backup ready. Your saved pictures are untouched.');
    }));
  const celebrating = s.prefs.celebrations !== false;
  const celebrationButtons = [['On',true],['Off',false]].map(([text, value]) => {
    const b = button(text,'secondary',() => update(state => { state.prefs.celebrations = value; }));
    b.setAttribute('aria-pressed',celebrating === value); return b;
  });
  const { current, longest } = streaks(s.tasks, dayInZone(zone));
  grid.append(box('Time zone',el('p','',(s.prefs.zone ? 'Selected time zone · ' : 'Device time zone · ') + zone.replaceAll('_',' ')),button('Change time zone','secondary',selectZone,'globe')),
    box('Daily checklist layout',group('row',...layoutButtons)),
    box('Streaks and celebrations',el('p','','Current streak ' + current + (current === 1 ? ' day' : ' days') + ' · Longest ' + longest + (longest === 1 ? ' day' : ' days') + '. Days without tasks don’t break a streak.'),
      el('p','','Confetti and a DOMINATED stamp when you finish every task for a day. Each day celebrates once.'),
      group('row',el('span','subtle','Celebrations'),...celebrationButtons)),
    box('Pictures and storage',storage,estimate,persistent,el('p','','Your browser or operating system can clear local data. Keep a backup of pictures you want to keep.'),controls),
    box('Backup and restore',el('p','','Save your planner and pictures to a file to move them between devices. Backups may contain private personal information.'),
      el('p','','Maximum backup file size is ' + (maxBackup / 1048576) + ' MB. Restoring needs extra space for a second copy of your pictures.'),
      available ? null : el('p','','Picture storage is unavailable. You can save tasks and templates now. Reopen with picture storage available for a full backup or restore.'),
      backupControls));
  if (s.migrationDate) grid.append(box('Previous task board',el('p','','Undated tasks were assigned to ' + s.migrationDate + ' when your board was imported. Their original creation and completion times are unknown.')));
  root.replaceChildren(grid);
  run(async () => {
    if (navigator.storage?.estimate) {
      try {
        const { usage, quota } = await navigator.storage.estimate();
        if (Number.isFinite(quota) && Number.isFinite(usage)) estimate.textContent = size(usage) + ' used by this site · about ' + size(Math.max(0,quota-usage)) + ' available.';
      } catch { estimate.textContent = 'Your browser could not estimate available space.'; }
    }
    if (navigator.storage?.persisted) {
      const on = await navigator.storage.persisted().catch(() => false);
      persistent.textContent = on ? 'Storage protection is on.' : 'The planner asks your browser to protect its data automatically. Your browser hasn’t allowed it yet, so save a backup regularly.';
      protect.hidden = on;
    }
    if (!available) { storage.textContent = 'Picture storage is unavailable. Your text checklist still works.'; return; }
    try {
      const { count, bytes, owners } = await pictureSummary();
      const active = s.tasks.flatMap(t => t.attachmentIds);
      const orphanCount = owners.size - active.filter(id => owners.has(id)).length - s.cleanup.filter(id => owners.has(id)).length;
      const missing = active.filter(id => !owners.has(id)).length;
      storage.textContent = count + (count === 1 ? ' picture · ' : ' pictures · ') + size(bytes) + ' including previews.' +
        (orphanCount > 0 ? ' Review ' + orphanCount + ' unlinked picture(s) for recovery.' : '') +
        (missing ? ' Review ' + missing + ' missing picture link(s).' : '');
    } catch { storage.textContent = 'Picture storage could not be opened. Your checklist still works.'; }
  });
}
