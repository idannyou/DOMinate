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
  up:'f062', down:'f063', close:'f00d', globe:'f0ac', folder:'f115', trash:'f014', start:'f04b', carry:'f064' };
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
let timer;
export function announce(message) {
  const target = $('#dialog').hasAttribute('open') ? $('#dialog-message') : $('#message');
  target.textContent = message;
  clearTimeout(timer);
  if (target.id === 'message') timer = setTimeout(() => { target.textContent = ''; }, 5500);
}
export async function run(action) {
  try { await action(); } catch (error) { announce(explain(error)); }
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
