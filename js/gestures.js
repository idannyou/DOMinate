import { motionOK, haptic, settle } from './effects.js';
import { el, icon } from './ui.js';

const longPress = 420, slop = 9, actionWidth = 76;
const card = li => li.querySelector('.task-card');
const rows = list => [...list.children].filter(n => n.classList.contains('task-row') && !n.classList.contains('dragging'));
export function moveNode(parent, node, before) {
  if (parent.moveBefore && node.isConnected && parent.isConnected) {
    try { parent.moveBefore(node, before); return; } catch {}
  }
  parent.insertBefore(node, before);
}
export function flipFrom(before, duration = 260) {
  if (!motionOK()) return;
  for (const [node, r] of before) {
    if (!node.isConnected) continue;
    const now = node.getBoundingClientRect();
    const dx = r.left - now.left, dy = r.top - now.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) node.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration, easing: settle });
  }
}
export function measure(nodes) {
  const map = new Map();
  for (const node of nodes) {
    map.set(node, node.getBoundingClientRect());
    node.getAnimations?.().forEach(a => { if (a.effect?.getKeyframes?.()[0]?.transform?.startsWith('translate(')) a.cancel(); });
  }
  return map;
}

// Touch: swipe right completes, swipe left reveals actions, long-press drags.
// Mouse: press and move the card to drag. Every action is also available from buttons and the keyboard.
export function attachGestures(root, api) {
  let g = null, open = null, suppress = false, dropping = false;
  const busy = () => dropping || (!!g && g.mode !== 'pending');
  function suppressClick() {
    suppress = true;
    setTimeout(() => { suppress = false; }, 450);
  }
  function setX(li, x, animated) {
    const c = card(li);
    c.style.transition = animated && motionOK() ? 'transform .34s ' + settle : 'none';
    c.style.transform = x ? `translate3d(${x}px,0,0)` : '';
  }
  function layer(li) {
    let actions = li.querySelector('.swipe-actions');
    const done = card(li).dataset.status === 'completed';
    const title = li.querySelector('.title-text')?.textContent || 'task';
    if (!actions) {
      actions = el('div', 'swipe-actions');
      const side = el('div', 'swipe-done');
      side.setAttribute('aria-hidden', 'true');
      const move = el('button', 'swipe-move'), remove = el('button', 'swipe-delete');
      move.type = remove.type = 'button';
      move.append(icon('move'), el('span', '', 'Move'));
      remove.append(icon('trash'), el('span', '', 'Delete'));
      move.setAttribute('aria-label', 'Move ' + title + ' to another day');
      remove.setAttribute('aria-label', 'Delete ' + title);
      move.addEventListener('click', () => { close(li); api.onReschedule(li.dataset.id); });
      remove.addEventListener('click', () => { open = null; api.onDelete(li.dataset.id); });
      const buttons = el('div', 'swipe-buttons');
      buttons.append(move, remove);
      actions.append(side, buttons);
      li.prepend(actions);
    }
    actions.querySelector('.swipe-done').replaceChildren(icon(done ? 'undo' : 'check'), el('span', '', done ? 'Reopen' : 'Done'));
    return actions;
  }
  function close(li, animated = true) {
    if (!li) return;
    setX(li, 0, animated);
    if (open === li) open = null;
    li.classList.remove('swipe-open', 'swipe-left', 'swipe-right', 'swipe-armed');
    const tidy = () => {
      if (li.classList.contains('swiping') || li.classList.contains('swipe-open')) return;
      li.querySelector('.swipe-actions')?.remove();
      li.classList.remove('swipe-clip');
      card(li).style.transition = '';
      api.idle();
    };
    if (animated && motionOK()) setTimeout(tidy, 360); else tidy();
  }
  function reveal(li) {
    open = li;
    li.classList.add('swipe-open', 'swipe-left');
    setX(li, -actionWidth * 2, true);
  }
  function startSwipe(e) {
    clearTimeout(g.timer);
    g.mode = 'swipe';
    g.x = e.clientX;
    g.li.classList.add('swiping', 'swipe-clip');
    layer(g.li);
    try { card(g.li).setPointerCapture(g.id); } catch {}
  }
  function moveSwipe(e) {
    const width = g.li.offsetWidth, limit = actionWidth * 2;
    let x = g.base + e.clientX - g.x;
    if (x > 0) { const max = width * 0.55; if (x > max) x = max + (x - max) * 0.2; }
    else if (x < -limit) x = -limit + (x + limit) * 0.25;
    const dt = Math.max(1, e.timeStamp - g.lastT);
    g.vx = (e.clientX - g.lastX) / dt; g.lastX = e.clientX; g.lastT = e.timeStamp;
    g.offset = x;
    setX(g.li, x, false);
    g.li.classList.toggle('swipe-right', x > 0);
    g.li.classList.toggle('swipe-left', x < 0);
    const armed = x > Math.min(110, width * 0.3);
    if (armed !== !!g.armed) {
      g.armed = armed;
      g.li.classList.toggle('swipe-armed', armed);
      if (armed) haptic();
    }
  }
  function endSwipe() {
    const { li, offset: x = 0, vx = 0, armed } = g;
    li.classList.remove('swiping');
    suppressClick();
    if (x > 0) {
      close(li);
      if (armed || (vx > 0.6 && x > 48)) api.onComplete(li);
    } else if (vx < 0.45 && (x < -actionWidth || (vx < -0.45 && x < -24))) reveal(li);
    else close(li);
  }
  function siblingsOf(list) { return rows(list).filter(n => n !== g.li); }
  function startDrag(e) {
    clearTimeout(g.timer);
    const li = g.li, list = li.parentElement;
    if (!api.sortable(li)) { g = null; return; }
    g.mode = 'drag';
    haptic(12);
    const r = li.getBoundingClientRect();
    const nav = document.querySelector('nav');
    g.bottom = nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : innerHeight;
    g.rect = r; g.list = list;
    g.before = rows(list).map(n => n.dataset.id).join();
    g.px = e?.clientX ?? g.x; g.py = e?.clientY ?? g.y;
    g.board = root.classList.contains('board');
    const ph = el('li', 'drag-placeholder');
    ph.style.height = r.height + 'px';
    ph.setAttribute('aria-hidden', 'true');
    g.ph = ph;
    list.insertBefore(ph, li);
    Object.assign(li.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: 40, margin: 0 });
    li.classList.add('dragging');
    document.body.classList.add('is-dragging');
    try { li.setPointerCapture(g.id); } catch {}
    requestAnimationFrame(autoScroll);
  }
  function center(n, box) {
    return { x: box.left + n.offsetLeft + n.offsetWidth / 2, y: box.top + n.offsetTop + n.offsetHeight / 2,
      inside: (x, y) => x >= box.left + n.offsetLeft && x <= box.left + n.offsetLeft + n.offsetWidth && y >= box.top + n.offsetTop && y <= box.top + n.offsetTop + n.offsetHeight };
  }
  function reflow() {
    const dx = g.board ? g.px - g.x : 0, dy = g.py - g.y;
    g.li.style.transform = `translate3d(${dx}px,${dy}px,0)`;
    const box = g.list.getBoundingClientRect();
    const others = siblingsOf(g.list);
    const before = measure(others);
    let moved = false;
    if (g.board) {
      const target = others.find(n => center(n, box).inside(g.px, g.py));
      if (target && target !== g.last) {
        const after = g.ph.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING;
        g.list.insertBefore(g.ph, after ? target.nextSibling : target);
        moved = true;
      }
      g.last = target;
    } else {
      const mid = g.rect.top + dy + g.rect.height / 2;
      for (let guard = 0; guard < others.length; guard++) {
        const index = [...g.list.children].indexOf(g.ph);
        const next = others.find(n => [...g.list.children].indexOf(n) > index);
        const prev = others.findLast(n => [...g.list.children].indexOf(n) < index);
        if (next && mid > center(next, box).y) { g.list.insertBefore(g.ph, next.nextSibling); moved = true; }
        else if (prev && mid < center(prev, box).y) { g.list.insertBefore(g.ph, prev); moved = true; }
        else break;
      }
    }
    if (moved) { haptic(4); flipFrom(before, 200); }
  }
  function autoScroll() {
    if (!g || g.mode !== 'drag') return;
    const edge = 72;
    let v = 0;
    if (g.py < edge) v = -(edge - g.py) / edge * 16;
    else if (g.py > g.bottom - edge) v = (g.py - g.bottom + edge) / edge * 16;
    if (v) {
      const y = scrollY;
      scrollBy(0, v);
      if (scrollY !== y) reflow();
    }
    requestAnimationFrame(autoScroll);
  }
  function endDrag(cancelled) {
    const { li, ph, list, rect, before: order } = g;
    g = null;
    dropping = true;
    if (cancelled) {
      const before = measure(siblingsOf(list));
      list.insertBefore(ph, li);
      flipFrom(before, 200);
    }
    const target = ph.getBoundingClientRect();
    const finish = () => {
      for (const key of ['position', 'left', 'top', 'width', 'height', 'zIndex', 'margin', 'transform']) li.style[key] = '';
      li.classList.remove('dragging');
      moveNode(list, li, ph);
      ph.remove();
      document.body.classList.remove('is-dragging');
      dropping = false;
      const after = rows(list).map(n => n.dataset.id).join();
      if (!cancelled && after !== order) api.onDrop(list);
      api.idle();
    };
    const dropped = motionOK() && li.animate([{ transform: li.style.transform }, { transform: `translate3d(${target.left - rect.left}px,${target.top - rect.top}px,0)` }], { duration: 200, easing: settle });
    if (dropped) dropped.finished.then(finish, finish); else finish();
  }
  function cancelPending() {
    clearTimeout(g?.timer);
    g = null;
  }
  root.addEventListener('pointerdown', e => {
    if (g || dropping || !e.isPrimary || e.button !== 0) return;
    const li = e.target.closest('.task-row');
    if (!li || !root.contains(li) || li.classList.contains('editing') || e.target.closest('input,textarea,.swipe-actions')) return;
    if (open && open !== li) close(open);
    const touch = e.pointerType !== 'mouse';
    if (!touch && e.target.closest('.check-button,.photo-button,.menu-button')) return;
    g = { li, id: e.pointerId, x: e.clientX, y: e.clientY, touch, mode: 'pending', base: open === li ? -actionWidth * 2 : 0, lastX: e.clientX, lastT: e.timeStamp, vx: 0 };
    if (touch) g.timer = setTimeout(() => { if (g?.mode === 'pending' && open !== li) startDrag(); }, longPress);
  });
  root.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.mode === 'pending') {
      if (!g.touch) { if (Math.hypot(dx, dy) > 6) startDrag(e); return; }
      if (Math.abs(dx) > slop && Math.abs(dx) > Math.abs(dy) * 1.3 && api.swipeable(g.li)) startSwipe(e);
      else if (Math.hypot(dx, dy) > slop) cancelPending();
      return;
    }
    if (g.mode === 'swipe') moveSwipe(e);
    if (g.mode === 'drag') { g.px = e.clientX; g.py = e.clientY; reflow(); }
  });
  root.addEventListener('pointerup', e => {
    if (!g || e.pointerId !== g.id) return;
    clearTimeout(g.timer);
    if (g.mode === 'swipe') { endSwipe(); g = null; }
    else if (g.mode === 'drag') { suppressClick(); endDrag(false); }
    else {
      if (open === g.li) { close(g.li); suppressClick(); }
      g = null;
    }
  });
  root.addEventListener('pointercancel', e => {
    if (!g || e.pointerId !== g.id) return;
    clearTimeout(g.timer);
    if (g.mode === 'swipe') { g.li.classList.remove('swiping'); open === g.li ? reveal(g.li) : close(g.li); g = null; }
    else if (g.mode === 'drag') endDrag(true);
    else g = null;
  });
  root.addEventListener('touchmove', e => { if (busy()) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', e => { if (g || dropping) e.preventDefault(); });
  root.addEventListener('click', e => {
    if (!suppress || e.target.closest('.swipe-actions')) return;
    suppress = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener('pointerdown', e => { if (open && !open.contains(e.target)) close(open); }, true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (g?.mode === 'drag') endDrag(true);
    else if (open) close(open);
  });
  return { busy, closeAll: () => close(open, false) };
}
