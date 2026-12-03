import fallbackZones from './zone-list.js';

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const formats = new Map();
function formatter(zone, options) {
  const key = zone + JSON.stringify(options);
  if (!formats.has(key)) {
    if (formats.size > 40) formats.clear();
    formats.set(key, new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }));
  }
  return formats.get(key);
}
export function validZone(zone) {
  try {
    return typeof zone === 'string' && /^[A-Za-z][A-Za-z0-9_+./-]*$/.test(zone) && !!formatter(zone, {}).resolvedOptions().timeZone;
  } catch { return false; }
}
export function zones() {
  const available = Intl.supportedValuesOf?.('timeZone') || fallbackZones.filter(validZone);
  return [...new Set(['UTC', deviceZone(), ...available])].sort();
}
export function dayInZone(zone, instant = new Date()) {
  const parts = formatter(zone, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant));
  const part = type => parts.find(p => p.type === type).value;
  return [part('year').padStart(4, '0'), part('month'), part('day')].join('-');
}
export const localTime = (zone, instant = new Date()) => formatter(zone, { hour: 'numeric', minute: '2-digit' }).format(new Date(instant));
export const dateObject = day => new Date(day + 'T12:00:00Z');
export const dateLabel = (day, options = { weekday: 'long', month: 'long', day: 'numeric' }) => formatter('UTC', options).format(dateObject(day));
export const validDay = day => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(+dateObject(day)) && dateObject(day).toISOString().startsWith(day);
export function shiftDay(day, count) {
  const d = dateObject(day);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (from, to) => Math.round((dateObject(to) - dateObject(from)) / 86400000);
export const weekStart = day => shiftDay(day, -((dateObject(day).getUTCDay() + 6) % 7));
export function shiftMonth(day, count) {
  const d = dateObject(day.slice(0, 7) + '-01');
  d.setUTCMonth(d.getUTCMonth() + count);
  return d.toISOString().slice(0, 10);
}
