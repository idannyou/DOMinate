import { challengeProgress, challengeDay, missingItems, templateStatus, weekday } from './model.js';
import { dateLabel, shiftDay, daysBetween, weekStart } from './timezone.js';
import { getPicture } from './media-storage.js';
import { el, button, group, icon, run, closeModal } from './ui.js';
import { addBack, startOver } from './task-actions.js';
import { showPicture } from './pictures.js';

const short = day => dateLabel(day, { weekday: 'short', month: 'short', day: 'numeric' });
const initial = day => dateLabel(day, { weekday: 'narrow' });
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const stateNames = { done: 'done', missed: 'missed', today: 'today, not finished yet', ahead: 'ahead' };
const mondayFirst = [1, 2, 3, 4, 5, 6, 0];
const visibleFor = 7;

function bestRun(marks) {
  let best = 0, current = 0;
  for (const m of marks) { current = m.done ? current + 1 : 0; best = Math.max(best, current); }
  return best;
}
// Picks a layout that stays readable from a week to several years.
function overview(r, marks) {
  if (r.days.length < 7) {
    const order = mondayFirst.filter(d => r.days.includes(d));
    const base = weekStart(r.start), rows = [];
    for (const m of marks) {
      const w = Math.floor(daysBetween(base, m.day) / 7);
      rows[w] ??= { label: 'W' + (w + 1), cells: Array(order.length).fill(null) };
      rows[w].cells[order.indexOf(weekday(m.day))] = m;
    }
    return { kind: 'grid', columns: order.length, header: order.map(d => 'SMTWTFS'[d]), rows: rows.filter(Boolean) };
  }
  if (marks.length <= 42) {
    const rows = [], byDay = new Map(marks.map(m => [m.day, m]));
    for (let start = weekStart(r.start), w = 0; start <= r.end; start = shiftDay(start, 7), w++) {
      rows.push({ label: 'W' + (w + 1), cells: Array.from({ length: 7 }, (_, i) => byDay.get(shiftDay(start, i)) || null) });
    }
    return { kind: 'grid', columns: 7, header: [...'MTWTFSS'], rows };
  }
  if (marks.length <= 200) {
    const rows = [];
    for (let i = 0; i < marks.length; i += 10) rows.push({ label: String(i + 1), cells: marks.slice(i, i + 10) });
    return { kind: 'grid', columns: 10, rows };
  }
  const months = new Map();
  for (const m of marks) {
    const key = m.day.slice(0, 7);
    if (!months.has(key)) months.set(key, { label: dateLabel(key + '-01', { month: 'short', year: '2-digit' }), marks: [] });
    months.get(key).marks.push(m);
  }
  return { kind: 'months', rows: [...months.values()] };
}

export function createChallenges(root, { openDay }) {
  const cards = new Map(), expanded = new Set(), thumbs = new Map();
  let showAll = false;
  const more = button('', 'text-button challenge-more', () => { showAll = !showAll; root.dispatchEvent(new Event('challenge-toggle')); });

  function makeCard(id) {
    const c = { id, node: el('article', 'challenge-card') };
    c.node.dataset.id = id;
    c.name = el('h3', 'challenge-name');
    c.big = el('p', 'challenge-day');
    c.left = el('p', 'challenge-left');
    c.bar = el('div', 'meter challenge-meter');
    c.bar.setAttribute('role', 'progressbar');
    c.bar.setAttribute('aria-valuemin', '0');
    c.bar.append(el('span'));
    c.count = el('span'); c.percent = el('span');
    c.notices = el('div', 'challenge-notices');
    c.strip = el('ol', 'challenge-strip');
    c.toggle = button('', 'challenge-toggle', () => {
      if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
      root.dispatchEvent(new Event('challenge-toggle'));
    });
    c.toggleText = el('span');
    c.toggle.append(c.toggleText, icon('chevron'));
    c.detail = el('div', 'challenge-detail');
    c.detail.id = 'challenge-detail-' + id.replace(/[^\w-]/g, '');
    c.toggle.setAttribute('aria-controls', c.detail.id);
    const title = el('div');
    title.append(c.name, c.big);
    c.node.append(group('challenge-head', title, c.left), c.bar, group('challenge-barline', c.count, c.percent), c.notices, c.strip, c.toggle, c.detail);
    return c;
  }
  // Keeps keyboard focus on the same control when a region is rebuilt.
  function rebuild(c, region, signature, build) {
    if (region.dataset.signature === signature) return;
    region.dataset.signature = signature;
    const key = region.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    build();
    if (key) region.querySelector('[data-key="' + key + '"]')?.focus({ preventScroll: true });
  }
  function dot(m, ctx, unit) {
    const b = button('', 'strip-day ' + m.state + (m.day === ctx.selected ? ' selected' : ''), () => openDay(m.day));
    b.dataset.key = m.day;
    b.setAttribute('aria-label', unit + ' ' + m.n + ', ' + short(m.day) + ', ' + stateNames[m.state] + '. Open day.');
    const mark = el('span', 'strip-dot');
    if (m.done) mark.append(icon('check'));
    b.append(mark, el('span', 'strip-label', m.day === ctx.today ? 'Today' : initial(m.day)));
    if (m.day === ctx.selected) b.setAttribute('aria-current', 'date');
    return b;
  }
  function notices(c, t, p, ctx, phase, session) {
    const r = t.repeat, items = [], unit = p.unit;
    if (phase === 'active' && session && ctx.selected <= ctx.today) {
      const missing = missingItems(ctx.state, t, ctx.selected).length;
      if (missing) {
        const empty = !templateStatus(ctx.state, t, ctx.selected).applied;
        items.push(['missing', empty ? 'No ' + t.name + ' tasks on this day.' : plural(missing, 'task') + ' missing from this day.',
          [button(empty ? 'Add tasks' : 'Add back', 'secondary', () => addBack(t.id, ctx.selected), 'plus')]]);
      }
    }
    if (r.restart && phase === 'active' && ctx.selected === ctx.today) {
      const previous = p.marks.filter(m => m.day < ctx.today).at(-1);
      if (previous?.state === 'missed') items.push(['missed', unit + ' ' + previous.n + ' was missed.', [
        button('Start over', 'primary', () => startOver(t.id, ctx.today), 'undo'),
        button('Open ' + unit.toLowerCase() + ' ' + previous.n, 'secondary', () => openDay(previous.day))]]);
    }
    rebuild(c, c.notices, JSON.stringify(items.map(([kind, text]) => [kind, text])) + ctx.selected, () => {
      c.notices.replaceChildren(...items.map(([kind, text, actions]) => {
        actions.forEach((a, i) => { a.dataset.key = kind + i; });
        const note = group('challenge-note ' + kind, el('p', '', text), group('row', ...actions));
        note.setAttribute('role', 'status');
        return note;
      }));
    });
  }
  function detail(c, t, p, ctx) {
    const open = expanded.has(c.id);
    c.toggle.setAttribute('aria-expanded', open);
    c.toggleText.textContent = open ? 'Hide overview' : 'Show all ' + plural(p.total, p.unit.toLowerCase());
    c.detail.hidden = !open;
    if (!open) return;
    const pictures = ctx.mediaAvailable ? [p.pictures[0], p.pictures.at(-1)].filter((x, i, all) => x && all.findIndex(y => y?.id === x.id) === i) : [];
    rebuild(c, c.detail, JSON.stringify([p.marks.map(m => m.state[0]), ctx.selected, pictures.map(x => x.id)]), () => {
      const layout = overview(t.repeat, p.marks);
      const summary = p.done + ' of ' + plural(p.total, p.unit.toLowerCase()) + ' done, ' + p.missed + ' missed.';
      const parts = [];
      if (layout.kind === 'grid') {
        const grid = el('div', 'challenge-grid');
        grid.style.setProperty('--columns', layout.columns);
        grid.setAttribute('role', 'img');
        grid.setAttribute('aria-label', summary);
        if (layout.header) grid.append(el('span'), ...layout.header.map(h => el('span', 'grid-head', h)));
        for (const row of layout.rows) {
          grid.append(el('span', 'grid-label', row.label));
          for (const m of row.cells) {
            const cell = el('span', m ? 'cell ' + m.state + (m.day === ctx.selected ? ' selected' : '') : 'cell outside');
            if (m) cell.title = p.unit + ' ' + m.n + ' · ' + short(m.day);
            grid.append(cell);
          }
        }
        parts.push(grid);
      } else {
        const list = el('ul', 'challenge-months');
        list.setAttribute('aria-label', summary);
        for (const month of layout.rows) {
          const done = month.marks.filter(m => m.done).length;
          const meter = el('span', 'meter instant');
          meter.append(el('span'));
          meter.style.setProperty('--progress', done / month.marks.length);
          const row = el('li');
          row.append(el('span', 'grid-label', month.label), meter, el('span', '', done + '/' + month.marks.length));
          list.append(row);
        }
        parts.push(list);
      }
      const legend = el('ul', 'challenge-legend');
      legend.setAttribute('aria-hidden', 'true');
      for (const [state, label] of [['done', 'Done'], ['missed', 'Missed'], ['today', 'Today'], ['ahead', 'Ahead']]) {
        if (!p.marks.some(m => m.state === state)) continue;
        const item = el('li');
        item.append(el('span', 'cell ' + state), label);
        legend.append(item);
      }
      const stats = el('dl', 'challenge-stats');
      for (const [label, value] of [['Current run', p.run], ['Best run', bestRun(p.marks)], ['Missed', p.missed]]) {
        const s = el('div');
        s.append(el('dt', '', label), el('dd', '', String(value)));
        stats.append(s);
      }
      parts.push(legend, stats);
      if (pictures.length) {
        const strip = el('div', 'challenge-photos');
        for (const pic of pictures) {
          const n = p.marks.find(m => m.day === pic.day)?.n;
          const b = button('', 'challenge-photo', () => showPicture(pic.taskId, pic.id, closeModal));
          b.dataset.key = 'photo-' + pic.id;
          const img = el('img');
          img.alt = '';
          b.setAttribute('aria-label', 'Open picture from ' + (n ? p.unit.toLowerCase() + ' ' + n + ', ' : '') + short(pic.day));
          b.append(img, el('span', '', (n ? p.unit + ' ' + n + ' · ' : '') + dateLabel(pic.day, { month: 'short', day: 'numeric' })));
          strip.append(b);
          run(async () => {
            if (!thumbs.has(pic.id)) {
              const record = await getPicture(pic.id).catch(() => null);
              if (!record) return;
              thumbs.set(pic.id, URL.createObjectURL(record.thumbnail || record.blob));
            }
            img.src = thumbs.get(pic.id);
          });
        }
        parts.push(strip);
      }
      c.detail.replaceChildren(...parts);
    });
  }
  function update(c, t, ctx) {
    const r = t.repeat;
    const p = challengeProgress(ctx.state, t, ctx.today);
    const unit = p.unit, word = unit.toLowerCase();
    const phase = ctx.selected < r.start ? 'upcoming' : ctx.selected > r.end ? 'finished' : 'active';
    const session = challengeDay(t, ctx.selected);
    c.name.textContent = t.name;
    const later = p.marks.filter(m => m.day > ctx.selected).length;
    if (phase === 'upcoming') {
      c.big.replaceChildren('Starts ' + dateLabel(r.start, { weekday: 'short', month: 'short', day: 'numeric' }));
      c.left.replaceChildren(plural(p.total, word));
    } else if (phase === 'finished') {
      c.big.replaceChildren(p.done === p.total ? 'Dominated' : 'Finished');
      c.left.replaceChildren('Ended ' + dateLabel(r.end, { month: 'short', day: 'numeric' }));
    } else {
      const next = p.marks.find(m => m.day > ctx.selected);
      if (session) c.big.replaceChildren(unit + ' ' + session.day + ' ', el('span', '', 'of ' + session.length));
      else c.big.replaceChildren('Rest day');
      c.left.replaceChildren(later ? plural(later, word) + ' left' : 'Last ' + word, el('br'),
        session || !next ? 'Ends ' + dateLabel(r.end, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Next ' + short(next.day));
    }
    c.node.classList.toggle('is-finished', phase === 'finished');
    c.node.classList.toggle('is-perfect', phase === 'finished' && p.done === p.total);
    const ratio = p.total ? p.done / p.total : 0;
    const instant = c.bar.dataset.day !== ctx.selected;
    c.bar.dataset.day = ctx.selected;
    c.bar.classList.toggle('instant', instant);
    c.bar.style.setProperty('--progress', ratio);
    c.bar.setAttribute('aria-valuemax', p.total);
    c.bar.setAttribute('aria-valuenow', p.done);
    c.bar.setAttribute('aria-valuetext', p.done + ' of ' + plural(p.total, word) + ' done');
    c.bar.setAttribute('aria-label', t.name + ' progress');
    c.count.textContent = p.done + ' of ' + plural(p.total, word) + ' done';
    c.percent.textContent = Math.round(ratio * 100) + '%';
    notices(c, t, p, ctx, phase, session);
    const until = p.marks.findLastIndex(m => m.day <= ctx.selected);
    const last = Math.min(p.total - 1, Math.max(until, 6));
    const window = p.marks.slice(Math.max(0, last - 6), last + 1);
    rebuild(c, c.strip, JSON.stringify([window.map(m => m.day + m.state), ctx.selected, ctx.today]), () => {
      c.strip.setAttribute('aria-label', p.total > 7 ? 'Recent ' + word + 's' : 'All ' + word + 's');
      c.strip.replaceChildren(...window.map(m => { const li = el('li'); li.append(dot(m, ctx, unit)); return li; }));
    });
    c.toggle.hidden = p.total <= 7;
    if (p.total > 7) detail(c, t, p, ctx); else c.detail.hidden = true;
  }
  function render(ctx) {
    const active = ctx.state.templates.filter(t => t.repeat?.challenge && ctx.selected >= shiftDay(t.repeat.start, -visibleFor) && ctx.selected <= shiftDay(t.repeat.end, visibleFor));
    for (const [id, c] of cards) if (!active.some(t => t.id === id)) { c.node.remove(); cards.delete(id); }
    const shown = showAll ? active : active.slice(0, 2);
    const nodes = shown.map(t => {
      if (!cards.has(t.id)) cards.set(t.id, makeCard(t.id));
      const c = cards.get(t.id);
      update(c, t, ctx);
      return c.node;
    });
    more.hidden = active.length <= 2;
    if (!more.hidden) more.replaceChildren(showAll ? 'Show fewer challenges' : 'Show ' + plural(active.length - 2, 'more challenge'));
    const wanted = [...nodes, more];
    if (wanted.some((n, i) => root.children[i] !== n) || root.children.length !== wanted.length) root.replaceChildren(...wanted);
    root.hidden = !active.length;
    const live = new Set(active.flatMap(t => challengeProgress(ctx.state, t, ctx.today).pictures.map(p => p.id)));
    for (const [id, url] of thumbs) if (!live.has(id)) { URL.revokeObjectURL(url); thumbs.delete(id); }
  }
  return { render };
}
