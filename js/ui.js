import { explain } from './storage.js';
export const $ = selector => document.querySelector(selector);
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const symbols = { today:'f14a', calendar:'f073', templates:'f0c5', settings:'f1de', left:'f104', right:'f105', plus:'f067',
  task:'f00c', photo:'f030', photos:'f03e', menu:'f141', edit:'f040', book:'f02d', list:'f03a', copy:'f0c5',
  up:'f062', down:'f063', close:'f00d', globe:'f0ac', folder:'f115', trash:'f014', start:'f04b', carry:'f064',
  undo:'f0e2', repeat:'f01e', move:'f274', more:'f1de', chevron:'f078', check:'f00c' };
export function icon(name) {
  const node = el('span', 'icon', String.fromCodePoint(parseInt(symbols[name], 16)));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
export function group(className, ...children) {
  const node = el('div', className);
  node.append(...children);
  return node;
}
let timer, offer = null, paused = false;
const toast = $('#toast'), toastAction = $('#toast-action');
function hideToast() {
  clearTimeout(timer);
  toast.classList.remove('visible');
  $('#message').textContent = '';
  toastAction.hidden = true;
  offer = null;
}
function schedule(ms) {
  clearTimeout(timer);
  if (!paused) timer = setTimeout(hideToast, ms);
}
// action: { label, run } shows a button such as Undo next to the message.
export function announce(message, action) {
  const target = $('#dialog').hasAttribute('open') ? $('#dialog-message') : $('#message');
  target.textContent = message;
  if (target.id !== 'message') return;
  offer = action || null;
  toastAction.hidden = !action;
  if (action) toastAction.replaceChildren(icon('undo'), action.label);
  toast.classList.remove('visible');
  void toast.offsetWidth;
  toast.classList.add('visible');
  schedule(action ? 7000 : 5500);
}
let quiet;
// Screen-reader only, for frequent actions whose result is already visible.
export function say(message) {
  const region = $('#sr-status');
  region.textContent = '';
  clearTimeout(quiet);
  quiet = setTimeout(() => { region.textContent = message; }, 60);
}
export function undoLatest() {
  if (!offer) return false;
  const { run: action } = offer;
  hideToast();
  run(action);
  return true;
}
toastAction.addEventListener('click', undoLatest);
toast.addEventListener('pointerenter', () => { paused = true; clearTimeout(timer); });
toast.addEventListener('pointerleave', () => { paused = false; schedule(3000); });
toast.addEventListener('focusin', () => { paused = true; clearTimeout(timer); });
toast.addEventListener('focusout', () => { paused = false; schedule(3000); });
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
  if (e.target.closest?.('input,textarea,select,[contenteditable]') || $('#dialog').hasAttribute('open')) return;
  if (undoLatest()) e.preventDefault();
});
let running = 0;
export async function run(action) {
  running++;
  try { await action(); } catch (error) { announce(explain(error)); }
  finally { running--; }
}
// Nothing would be lost by reloading: no save, upload, open dialog, unsent text, or pending Undo.
export function idle() {
  const focused = document.activeElement;
  const typing = focused?.matches('input:not([type=checkbox]):not([type=file]),textarea') && focused.value;
  return !running && !offer && !typing && !$('#dialog').hasAttribute('open');
}
export function button(label, className, action, glyph) {
  const b = el('button', className);
  b.type = 'button';
  if (glyph) b.append(icon(glyph));
  if (className === 'icon-button') { b.title = label; b.setAttribute('aria-label', label); }
  else b.append(label);
  b.addEventListener('click', () => run(() => action(b)));
  return b;
}
export function field(label, value = '', type = 'text', required = false) {
  const wrap = el('label', 'field', label);
  const input = el(type === 'textarea' ? 'textarea' : 'input');
  if (input.tagName === 'INPUT') input.type = type;
  else input.rows = 2;
  input.required = required;
  input.value = value;
  wrap.append(input);
  return { wrap, input };
}
export function form(label, submit) {
  const node = el('form');
  const save = el('button', 'primary', label);
  save.type = 'submit';
  const actions = group('form-actions', save);
  node.addEventListener('submit', event => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    run(() => submit()).finally(() => { save.disabled = false; });
  });
  return { node, actions, save };
}
let teardown = () => {};
let opener;
export function modal(title, onDispose = () => {}) {
  const dialog = $('#dialog');
  if (!dialog.hasAttribute('open')) opener = document.activeElement;
  teardown();
  teardown = onDispose;
  $('#dialog-title').textContent = title;
  $('#dialog-message').textContent = '';
  const body = $('#dialog-body');
  body.replaceChildren();
  if (!dialog.hasAttribute('open')) {
    if (dialog.showModal) dialog.showModal();
    else {
      dialog.setAttribute('open','');
      dialog.classList.add('fallback');
      dialog.setAttribute('role','dialog');
      dialog.setAttribute('aria-modal','true');
      $('main').inert = true;
      $('header').inert = true;
    }
  }
  dialog.scrollTop = 0;
  $('#close').focus();
  return body;
}
export function closeModal() {
  const dialog = $('#dialog');
  if (dialog.close) dialog.close();
  else {
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
  }
}
$('#close').addEventListener('click', closeModal);
$('#dialog').addEventListener('close', () => {
  if ($('#dialog').hasAttribute('open')) return;
  teardown();
  teardown = () => {};
  $('#dialog-body').replaceChildren();
  $('main').inert = false;
  $('header').inert = false;
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  else document.querySelector('nav [aria-current=page]')?.focus({ preventScroll: true });
});
$('#dialog').addEventListener('keydown', e => {
  if (!$('#dialog').classList.contains('fallback')) return;
  if (e.key === 'Escape') closeModal();
  if (e.key !== 'Tab') return;
  const nodes = [...$('#dialog').querySelectorAll('button:not(:disabled),input:not([hidden]),textarea,select,summary')];
  if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1).focus(); }
  if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0].focus(); }
});
export function confirmAction(title, detail, label, action, cancel = closeModal) {
  const body = modal(title);
  const ok = button(label, 'primary', async b => {
    const dialog = $('#dialog');
    const preventExit = event => event.preventDefault();
    dialog.addEventListener('cancel',preventExit);
    const controls = [...dialog.querySelectorAll('button')];
    controls.forEach(control => { control.disabled = true; });
    try { await action(); } finally {
      controls.forEach(control => { control.disabled = false; });
      dialog.removeEventListener('cancel',preventExit);
    }
  });
  body.append(el('p', 'note-text', detail), group('form-actions', button('Cancel','secondary',cancel), ok));
}
export function complete(message) { closeModal(); announce(message); }
