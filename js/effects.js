const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const motionOK = () => !reduced.matches;
export const spring = 'cubic-bezier(.2,.9,.25,1.15)';
export const settle = 'cubic-bezier(.22,1,.36,1)';

export function animate(node, keyframes, options) {
  if (!motionOK() || !node.animate) return null;
  return node.animate(keyframes, options);
}
export function haptic(ms = 8) {
  try { navigator.vibrate?.(ms); } catch {}
}

const colors = ['#285b49', '#efc377', '#994324', '#91ad93', '#f2d69f', '#5f8a6b', '#d9a35b'];
let canvas, context, frame, last, particles = [];
function layer() {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'confetti';
    canvas.setAttribute('aria-hidden', 'true');
    context = canvas.getContext('2d');
  }
  if (!canvas.isConnected) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    document.body.append(canvas);
  }
}
function step(time) {
  const dt = Math.min(34, time - (last ?? time));
  last = time;
  const k = canvas.width / innerWidth;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  particles = particles.filter(p => (p.age += dt) < p.life && p.y < innerHeight + 20);
  for (const p of particles) {
    p.vy += 0.0011 * dt;
    p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.spin += p.turn * dt;
    const cos = Math.cos(p.spin), sin = Math.sin(p.spin), flutter = Math.cos(p.age / 90);
    context.globalAlpha = Math.min(1, (p.life - p.age) / 300);
    context.fillStyle = p.color;
    context.setTransform(cos * k, sin * k, -sin * flutter * k, cos * flutter * k, p.x * k, p.y * k);
    context.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
  }
  context.globalAlpha = 1;
  if (particles.length) frame = requestAnimationFrame(step);
  else { canvas.remove(); frame = null; last = null; }
}
function launch(x, y, count, speed, spread, angle, life) {
  if (!motionOK()) return;
  layer();
  for (let i = 0; i < count; i++) {
    const a = angle + (Math.random() - 0.5) * spread;
    const v = speed * (0.45 + Math.random() * 0.75);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 5 + Math.random() * 5,
      color: colors[i % colors.length], spin: Math.random() * 6, turn: (Math.random() - 0.5) * 0.02, age: 0, life: life * (0.7 + Math.random() * 0.5) });
  }
  if (!frame) frame = requestAnimationFrame(step);
}
export function burst(node) {
  const r = node.getBoundingClientRect();
  launch(r.left + r.width / 2, r.top + r.height / 2, 14, 0.42, Math.PI * 2, 0, 700);
}
export function confetti() {
  const count = innerWidth < 500 ? 60 : 110;
  launch(0, innerHeight * 0.7, count / 2, 1.25, 0.9, -Math.PI / 3, 2200);
  launch(innerWidth, innerHeight * 0.7, count / 2, 1.25, 0.9, -Math.PI * 2 / 3, 2200);
}
export function stamp(text, detail) {
  document.querySelector('.stamp-layer')?.remove();
  const holder = document.createElement('div');
  holder.className = 'stamp-layer';
  holder.setAttribute('aria-hidden', 'true');
  const mark = document.createElement('div');
  mark.className = 'stamp';
  mark.textContent = text;
  if (detail) {
    const line = document.createElement('small');
    line.textContent = detail;
    mark.append(line);
  }
  holder.append(mark);
  document.body.append(holder);
  const finish = () => holder.remove();
  if (!motionOK() || !mark.animate) { setTimeout(finish, 1600); return; }
  mark.animate([
    { transform: 'rotate(-16deg) scale(2.4)', opacity: 0 },
    { transform: 'rotate(-11deg) scale(.94)', opacity: 1, offset: .5 },
    { transform: 'rotate(-12deg) scale(1.03)', offset: .72 },
    { transform: 'rotate(-12deg) scale(1)', opacity: 1 }
  ], { duration: 560, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
  holder.animate([{ backgroundColor: '#fffbef00' }, { backgroundColor: '#fffbef55', offset: .35 }, { backgroundColor: '#fffbef00' }], { duration: 700, delay: 260 });
  mark.animate([{ opacity: 1 }, { opacity: 0, transform: 'rotate(-12deg) scale(1.06)' }], { duration: 420, delay: 1700, fill: 'forwards' }).finished.then(finish, finish);
}
const counters = new WeakMap();
export function countTo(node, value, suffix = '', instant = false) {
  const from = parseFloat(node.textContent);
  cancelAnimationFrame(counters.get(node)?.frame);
  if (instant || !motionOK() || !Number.isFinite(from) || from === value) {
    counters.set(node, { value });
    node.textContent = value + suffix;
    return;
  }
  const start = performance.now(), duration = 520;
  const state = { value };
  counters.set(node, state);
  const tick = now => {
    const t = Math.min(1, (now - start) / duration);
    node.textContent = Math.round(from + (value - from) * (1 - Math.pow(1 - t, 3))) + suffix;
    if (t < 1) state.frame = requestAnimationFrame(tick);
  };
  state.frame = requestAnimationFrame(tick);
}
