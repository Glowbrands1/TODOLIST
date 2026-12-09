'use strict';

/* =========================================================================
   Taskboard — a Trello-style kanban board.
   Plain JavaScript, no dependencies. Data is saved to localStorage.
   ========================================================================= */

const STORAGE_KEY = 'taskboard:v1';
const BOARD_COLORS = ['#0c66e4', '#1f845a', '#c9372c', '#e56910', '#6e5dc6', '#ae4787', '#227d9b', '#626f86'];
const LABEL_COLORS = ['#4bce97', '#f5cd47', '#fea362', '#f87168', '#9f8fef', '#579dff', '#6cc3e0', '#94c748'];

/* ---------- Small helpers ---------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Create a DOM element. Children are appended as text nodes unless they are Nodes (no innerHTML → no XSS). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val == null || val === false) continue;
    if (key === 'class') el.className = val;
    else if (key === 'dataset') Object.assign(el.dataset, val);
    else if (key === 'style' && typeof val === 'object') Object.assign(el.style, val);
    else if (key === 'value') el.value = val;
    else if (key === 'checked') el.checked = !!val;
    else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2), val);
    else if (val === true) el.setAttribute(key, '');
    else el.setAttribute(key, val);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

function toISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toISODate(d);
}
function formatDue(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const opts = { month: 'short', day: 'numeric' };
  if (y !== new Date().getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString(undefined, opts);
}
/** 'done' | 'overdue' | 'soon' | 'upcoming' | null */
function dueStatus(card) {
  if (!card.due) return null;
  if (card.dueDone) return 'done';
  if (card.due < todayISO()) return 'overdue';
  if (card.due <= todayISO(1)) return 'soon';
  return 'upcoming';
}
const DUE_TEXT = { done: 'Complete', overdue: 'Overdue', soon: 'Due soon', upcoming: '' };

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

/* ---------- Data model ---------- */

function defaultLabels() {
  return [
    { id: uid(), color: LABEL_COLORS[0], name: 'Low priority' },
    { id: uid(), color: LABEL_COLORS[1], name: 'Medium priority' },
    { id: uid(), color: LABEL_COLORS[3], name: 'High priority' },
    { id: uid(), color: LABEL_COLORS[4], name: 'Design' },
    { id: uid(), color: LABEL_COLORS[5], name: 'Development' },
    { id: uid(), color: LABEL_COLORS[2], name: '' },
  ];
}

function makeCard(title, extra = {}) {
  return {
    id: uid(), title, description: '', labels: [], due: null, dueDone: false,
    checklist: [], createdAt: Date.now(), ...extra,
  };
}
const makeList = (title, cards = []) => ({ id: uid(), title, cards });
const makeChecklist = (items) => items.map(([text, done]) => ({ id: uid(), text, done }));

function makeBoard(title, color = BOARD_COLORS[0], lists) {
  return {
    id: uid(), title, color, labels: defaultLabels(),
    lists: lists || [makeList('To Do'), makeList('Doing'), makeList('Done')],
  };
}

function sampleBoard() {
  const board = makeBoard('My first board', BOARD_COLORS[0], []);
  const [low, med, high, design, dev] = board.labels;
  board.lists = [
    makeList('To Do', [
      makeCard('👋 Welcome! Click a card to open it', {
        labels: [low.id],
        description: 'Cards can have a description, labels, a due date and a checklist.\n\nEverything is saved automatically in your browser.',
      }),
      makeCard('Drag cards between lists', {
        labels: [med.id],
        description: 'Grab a card and drop it on another list.\nOn a phone or tablet, press and hold a card first.',
      }),
      makeCard('Reorder lists by dragging their header'),
      makeCard('Plan the week', {
        labels: [high.id], due: todayISO(3),
        checklist: makeChecklist([['Review goals', true], ['Block focus time', false], ['Book meetings', false]]),
      }),
    ]),
    makeList('Doing', [
      makeCard('Design the landing page', { labels: [design.id, high.id], due: todayISO(0) }),
      makeCard('Set up the project repo', {
        labels: [dev.id],
        checklist: makeChecklist([['Create repository', true], ['Add README', true]]),
      }),
    ]),
    makeList('Done', [
      makeCard('Create a board', { labels: [low.id], due: todayISO(-1), dueDone: true }),
    ]),
  ];
  return board;
}

/** Validate/repair a board object (used for stored data and imports). */
function normalizeBoard(b) {
  if (!b || typeof b !== 'object') throw new Error('Not a board');
  const str = (v, fallback = '') => (v == null ? fallback : String(v));
  const labels = Array.isArray(b.labels) && b.labels.length
    ? b.labels.map((l) => ({ id: str(l && l.id, uid()), color: str(l && l.color, LABEL_COLORS[0]), name: str(l && l.name) }))
    : defaultLabels();
  return {
    id: str(b.id, uid()),
    title: str(b.title, 'Untitled board') || 'Untitled board',
    color: str(b.color, BOARD_COLORS[0]),
    labels,
    lists: (Array.isArray(b.lists) ? b.lists : []).map((l) => ({
      id: str(l && l.id, uid()),
      title: str(l && l.title, 'Untitled list') || 'Untitled list',
      cards: (Array.isArray(l && l.cards) ? l.cards : []).map((c) => ({
        id: str(c && c.id, uid()),
        title: str(c && c.title, 'Untitled card') || 'Untitled card',
        description: str(c && c.description),
        labels: Array.isArray(c && c.labels) ? c.labels.map(String) : [],
        due: c && typeof c.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.due) ? c.due : null,
        dueDone: !!(c && c.dueDone),
        checklist: (Array.isArray(c && c.checklist) ? c.checklist : []).map((i) => ({
          id: str(i && i.id, uid()), text: str(i && i.text), done: !!(i && i.done),
        })),
        createdAt: Number(c && c.createdAt) || Date.now(),
      })),
    })),
  };
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (raw && Array.isArray(raw.boards) && raw.boards.length) {
      const boards = raw.boards.map(normalizeBoard);
      const active = boards.some((b) => b.id === raw.activeBoardId) ? raw.activeBoardId : boards[0].id;
      return { boards, activeBoardId: active };
    }
  } catch (err) {
    console.warn('Could not load saved boards, starting fresh.', err);
  }
  const board = sampleBoard();
  return { boards: [board], activeBoardId: board.id };
}

let storageWarned = false;
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    if (!storageWarned) console.warn('Saving is unavailable in this browser context.', err);
    storageWarned = true;
  }
}

let state = load();

/** UI-only state (not persisted). */
const ui = {
  filter: '',
  addingCardListId: null,
  addingList: false,
  openCardId: null,
  sidebarOpen: false,
  popover: null, // { el, anchor }
  lastDragEnd: -Infinity,
};

const board = () => state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0];
const findList = (listId) => board().lists.find((l) => l.id === listId);
function findCard(cardId) {
  for (const list of board().lists) {
    const card = list.cards.find((c) => c.id === cardId);
    if (card) return { list, card };
  }
  return null;
}

/** Persist and redraw the board (not the open modal). */
function commit() {
  save();
  renderLists();
}

/* ---------- Rendering ---------- */

function render() {
  const b = board();
  document.body.style.setProperty('--board-bg', b.color);
  document.title = `${b.title} · Taskboard`;
  renderSidebar();
  renderBoardHeader();
  renderLists();
  renderModal();
}

function renderSidebar() {
  $('#board-list').replaceChildren(
    ...state.boards.map((b) =>
      h('button', {
        class: 'board-link' + (b.id === state.activeBoardId ? ' active' : ''),
        onclick: () => switchBoard(b.id),
      },
        h('span', { class: 'swatch', style: { background: b.color } }),
        h('span', { class: 'board-link-title' }, b.title),
      ),
    ),
  );
  $('#sidebar').classList.toggle('open', ui.sidebarOpen);
  $('#sidebar-overlay').hidden = !ui.sidebarOpen;
  $('#boards-toggle').setAttribute('aria-expanded', String(ui.sidebarOpen));
}

function renderBoardHeader() {
  const title = h('h2', {
    class: 'board-title', tabindex: 0, title: 'Click to rename',
    onclick: (e) => startInlineEdit(e.currentTarget, {
      value: board().title,
      className: 'board-title-input',
      onCommit: (v) => { board().title = v; save(); render(); },
    }),
    onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); },
  }, board().title);
  $('#board-title-wrap').replaceChildren(title);
  $('#filter-hint').hidden = !ui.filter;
}

function cardMatches(card, q) {
  if (!q) return true;
  const labelNames = card.labels.map((id) => board().labels.find((l) => l.id === id)?.name || '').join(' ');
  return [card.title, card.description, labelNames, ...card.checklist.map((i) => i.text)]
    .join(' ').toLowerCase().includes(q);
}

function renderLists() {
  const wrap = $('#lists');
  // Remember per-list scroll positions so re-rendering doesn't jump.
  const scrolls = {};
  $$('.list', wrap).forEach((el) => { scrolls[el.dataset.listId] = $('.cards', el).scrollTop; });

  wrap.replaceChildren(...board().lists.map(renderList), renderAddList());

  $$('.list', wrap).forEach((el) => {
    const s = scrolls[el.dataset.listId];
    if (s) $('.cards', el).scrollTop = s;
  });
  document.body.classList.toggle('filtering', !!ui.filter);

  const composer = $('.composer textarea, .composer input', wrap);
  if (composer) composer.focus({ preventScroll: true });
}

function renderList(list) {
  const q = ui.filter.trim().toLowerCase();
  const cards = list.cards.filter((c) => cardMatches(c, q));

  const titleEl = h('h2', {
    class: 'list-title', tabindex: 0, title: 'Click to rename, drag to move',
    onclick: (e) => {
      if (performance.now() - ui.lastDragEnd < 120) return;
      // A capture-phase handler may have re-rendered the lists; edit the live element.
      const el = e.currentTarget.isConnected ? e.currentTarget : $(`.list[data-list-id="${CSS.escape(list.id)}"] .list-title`);
      if (!el) return;
      startInlineEdit(el, {
        value: list.title,
        className: 'list-title-input',
        onCommit: (v) => { list.title = v; commit(); },
      });
    },
    onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); },
  }, list.title);

  return h('section', { class: 'list', dataset: { listId: list.id }, 'aria-label': list.title },
    h('div', { class: 'list-header' },
      titleEl,
      h('span', { class: 'list-count', title: 'Cards in this list' }, q ? `${cards.length}/${list.cards.length}` : list.cards.length),
      h('button', {
        class: 'icon-btn', title: 'List actions', 'aria-label': 'List actions',
        onclick: (e) => openListMenu(list, e.currentTarget),
      }, '⋯'),
    ),
    h('div', { class: 'cards', dataset: { listId: list.id } }, cards.map(renderCard)),
    q && list.cards.length && !cards.length ? h('div', { class: 'empty-filter' }, 'No matching cards') : null,
    ui.addingCardListId === list.id
      ? renderCardComposer(list)
      : h('button', { class: 'add-card-btn', onclick: () => openCardComposer(list.id) }, '+ Add a card'),
  );
}

function renderCard(card) {
  const b = board();
  const labels = card.labels.map((id) => b.labels.find((l) => l.id === id)).filter(Boolean);
  const total = card.checklist.length;
  const done = card.checklist.filter((i) => i.done).length;
  const status = dueStatus(card);

  return h('article', {
    class: 'card' + (status === 'done' ? ' is-done' : ''),
    tabindex: 0,
    dataset: { cardId: card.id },
    'aria-label': card.title,
    onclick: () => {
      if (performance.now() - ui.lastDragEnd < 120) return; // ignore the click that ends a drag
      openCard(card.id);
    },
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(card.id); } },
  },
    labels.length ? h('div', { class: 'card-labels' },
      labels.map((l) => h('span', { class: 'label-pill', style: { background: l.color }, title: l.name || 'Label' }, l.name)),
    ) : null,
    h('div', { class: 'card-title' }, card.title),
    h('div', { class: 'badges' },
      status ? h('span', { class: `badge due ${status}`, title: DUE_TEXT[status] || 'Due date' }, '🕒 ', formatDue(card.due)) : null,
      card.description.trim() ? h('span', { class: 'badge', title: 'This card has a description' }, '≡') : null,
      total ? h('span', { class: 'badge checklist' + (done === total ? ' complete' : ''), title: 'Checklist items' }, `☑ ${done}/${total}`) : null,
    ),
  );
}

function renderCardComposer(list) {
  const ta = h('textarea', {
    rows: 2, placeholder: 'Enter a title for this card…', 'aria-label': 'New card title',
    oninput: (e) => autoGrow(e.target),
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addCardFromComposer(list.id, ta); }
    },
  });
  return h('div', { class: 'composer' },
    ta,
    h('div', { class: 'composer-actions' },
      h('button', { class: 'btn primary', onclick: () => addCardFromComposer(list.id, ta) }, 'Add card'),
      h('button', { class: 'icon-btn', title: 'Cancel', 'aria-label': 'Cancel', onclick: closeComposers }, '✕'),
    ),
  );
}

function renderAddList() {
  if (!ui.addingList) {
    return h('div', { class: 'add-list' },
      h('button', { class: 'add-list-btn', onclick: () => { closeComposers(); ui.addingList = true; renderLists(); } },
        board().lists.length ? '+ Add another list' : '+ Add a list'),
    );
  }
  const input = h('input', {
    type: 'text', placeholder: 'Enter list title…', 'aria-label': 'New list title',
    onkeydown: (e) => { if (e.key === 'Enter') addListFromComposer(input); },
  });
  return h('div', { class: 'add-list' },
    h('div', { class: 'composer' },
      input,
      h('div', { class: 'composer-actions' },
        h('button', { class: 'btn primary', onclick: () => addListFromComposer(input) }, 'Add list'),
        h('button', { class: 'icon-btn', title: 'Cancel', 'aria-label': 'Cancel', onclick: closeComposers }, '✕'),
      ),
    ),
  );
}

/* ---------- Inline editing ---------- */

function startInlineEdit(displayEl, { value, className, onCommit }) {
  const input = h('input', { type: 'text', class: className, value, 'aria-label': 'Edit title' });
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const v = input.value.trim();
    if (save && v && v !== value) onCommit(v);
    else render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('pointerdown', (e) => e.stopPropagation()); // don't start a drag
  displayEl.replaceWith(input);
  input.focus();
  input.select();
}

/* ---------- Actions ---------- */

function switchBoard(id) {
  state.activeBoardId = id;
  ui.sidebarOpen = false;
  ui.openCardId = null;
  closeComposers(false);
  closePopover();
  save();
  render();
  $('#canvas').scrollLeft = 0;
}

function openCardComposer(listId) {
  ui.addingCardListId = listId;
  ui.addingList = false;
  renderLists();
  const listEl = $(`.list[data-list-id="${listId}"] .cards`);
  if (listEl) listEl.scrollTop = listEl.scrollHeight;
}

function addCardFromComposer(listId, ta) {
  const title = ta.value.trim();
  if (!title) { ta.focus(); return; }
  findList(listId).cards.push(makeCard(title));
  commit();
  const listEl = $(`.list[data-list-id="${listId}"] .cards`);
  if (listEl) listEl.scrollTop = listEl.scrollHeight;
}

function addListFromComposer(input) {
  const title = input.value.trim();
  if (!title) { input.focus(); return; }
  board().lists.push(makeList(title));
  commit(); // composer stays open for the next list
  const canvas = $('#canvas');
  canvas.scrollLeft = canvas.scrollWidth;
}

/** Close open composers; any text typed into them is kept as a new card/list. */
function closeComposers(keepDrafts = true) {
  if (keepDrafts) {
    const cardDraft = $('.list .composer textarea');
    if (cardDraft && cardDraft.value.trim() && ui.addingCardListId) {
      findList(ui.addingCardListId)?.cards.push(makeCard(cardDraft.value.trim()));
    }
    const listDraft = $('.add-list .composer input');
    if (listDraft && listDraft.value.trim()) board().lists.push(makeList(listDraft.value.trim()));
  }
  const wasOpen = ui.addingCardListId || ui.addingList;
  ui.addingCardListId = null;
  ui.addingList = false;
  if (wasOpen) commit();
}

/* ---------- Popovers ---------- */

function openPopover(anchor, title, content) {
  closePopover();
  const el = h('div', { class: 'popover', role: 'dialog', 'aria-label': title },
    h('div', { class: 'popover-head' }, title,
      h('button', { class: 'icon-btn', title: 'Close', 'aria-label': 'Close', onclick: closePopover }, '✕')),
    content,
  );
  document.body.append(el);
  ui.popover = { el, anchor };
  positionPopover(el, anchor);
  const first = $('input[type="text"], input:not([type]), button.popover-item', el);
  if (first) first.focus({ preventScroll: true });
  return el;
}

function positionPopover(el, anchor) {
  const r = anchor.getBoundingClientRect();
  const pw = el.offsetWidth;
  const ph = el.offsetHeight;
  let left = Math.min(r.left, window.innerWidth - pw - 8);
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  el.style.left = Math.max(8, left) + 'px';
  el.style.top = top + 'px';
}

/** Swap the popover's body (e.g. menu → confirm) while keeping its position. */
function replacePopover(title, content) {
  if (!ui.popover) return;
  const { anchor } = ui.popover;
  openPopover(anchor, title, content);
}

function closePopover() {
  if (!ui.popover) return;
  ui.popover.el.remove();
  ui.popover = null;
}

function menuItem(label, onclick, danger = false) {
  return h('button', { class: 'popover-item' + (danger ? ' danger' : ''), onclick }, label);
}

function confirmView(message, confirmLabel, onConfirm) {
  return h('div', {},
    h('p', {}, message),
    h('button', { class: 'btn danger full', onclick: () => { closePopover(); onConfirm(); } }, confirmLabel),
  );
}

function openListMenu(list, anchor) {
  const sortBy = (fn) => () => { list.cards.sort(fn); closePopover(); commit(); };
  openPopover(anchor, 'List actions', h('div', { class: 'popover-items' },
    menuItem('Add card…', () => { closePopover(); openCardComposer(list.id); }),
    h('hr'),
    menuItem('Sort by due date', sortBy((a, b) => (a.due || '9999') .localeCompare(b.due || '9999'))),
    menuItem('Sort by title (A–Z)', sortBy((a, b) => a.title.localeCompare(b.title))),
    menuItem('Sort by newest first', sortBy((a, b) => b.createdAt - a.createdAt)),
    h('hr'),
    menuItem('Delete list…', () => replacePopover('Delete list?',
      confirmView(
        list.cards.length
          ? `“${list.title}” and its ${list.cards.length} card${list.cards.length === 1 ? '' : 's'} will be deleted. This can't be undone.`
          : `“${list.title}” will be deleted.`,
        'Delete list',
        () => { board().lists = board().lists.filter((l) => l.id !== list.id); commit(); },
      )), true),
  ));
}

function colorGrid(colors, selected, onPick) {
  return h('div', { class: 'color-grid' },
    colors.map((c) => h('button', {
      class: 'color-swatch' + (c === selected ? ' selected' : ''),
      style: { background: c }, title: c, 'aria-label': `Color ${c}`,
      onclick: () => onPick(c),
    })),
  );
}

function openBoardMenu(anchor) {
  const b = board();
  openPopover(anchor, 'Board menu', h('div', {},
    h('div', { class: 'section-label' }, 'Background'),
    colorGrid(BOARD_COLORS, b.color, (c) => { b.color = c; save(); render(); openBoardMenu(anchor); }),
    h('div', { class: 'popover-items' },
      menuItem('Edit labels…', () => openLabelEditor(anchor)),
      menuItem('Export board (JSON)', () => { exportBoard(); closePopover(); }),
      menuItem('Import board (JSON)…', () => { importBoard(); closePopover(); }),
      h('hr'),
      menuItem('Delete board…', () => replacePopover('Delete board?',
        confirmView(`“${b.title}” and everything on it will be deleted. This can't be undone.`, 'Delete board', deleteBoard)), true),
    ),
  ));
}

function openNewBoardPopover(anchor) {
  let color = BOARD_COLORS[0];
  const input = h('input', { type: 'text', placeholder: 'e.g. Product launch', id: 'new-board-title' });
  const create = () => {
    const title = input.value.trim();
    if (!title) { input.focus(); return; }
    const b = makeBoard(title, color);
    state.boards.push(b);
    closePopover();
    switchBoard(b.id);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
  const grid = () => colorGrid(BOARD_COLORS, color, (c) => { color = c; gridWrap.replaceChildren(grid()); });
  const gridWrap = h('div', {}, grid());
  openPopover(anchor, 'Create board', h('div', {},
    h('label', { class: 'field', for: 'new-board-title' }, 'Board title'),
    input,
    h('div', { class: 'section-label' }, 'Background'),
    gridWrap,
    h('button', { class: 'btn primary full', onclick: create }, 'Create'),
  ));
}

function openLabelEditor(anchor) {
  const b = board();
  const rows = b.labels.map((label) => h('div', { class: 'label-edit-row' },
    h('span', { class: 'swatch', style: { background: label.color } }),
    h('input', {
      type: 'text', value: label.name, placeholder: '(no name)', 'aria-label': 'Label name',
      oninput: (e) => {
        label.name = e.target.value;
        save();
        renderLists();
        if (ui.openCardId) renderModalLabels();
      },
    }),
  ));
  openPopover(anchor, 'Edit labels', h('div', {}, rows));
}

function deleteBoard() {
  state.boards = state.boards.filter((b) => b.id !== state.activeBoardId);
  if (!state.boards.length) state.boards.push(makeBoard('My board'));
  switchBoard(state.boards[0].id);
}

function exportBoard() {
  const b = board();
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const slug = b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
  const a = h('a', { href: url, download: `${slug}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importBoard() {
  const input = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const incoming = (Array.isArray(data.boards) ? data.boards : [data]).map(normalizeBoard);
      for (const b of incoming) {
        if (state.boards.some((x) => x.id === b.id)) b.id = uid();
        state.boards.push(b);
      }
      switchBoard(incoming[0].id);
    } catch (err) {
      alert('That file could not be imported: ' + err.message);
    }
  });
  document.body.append(input);
  input.click();
}

/* ---------- Card modal ---------- */

function openCard(cardId) {
  closeComposers();
  closePopover();
  ui.openCardId = cardId;
  renderModal();
}

function closeModal() {
  ui.openCardId = null;
  closePopover();
  renderModal();
  renderLists();
  const el = $(`.card[data-card-id="${CSS.escape(ui.lastOpenedCardId || '')}"]`);
  if (el) el.focus({ preventScroll: true });
}

function renderModal() {
  const root = $('#modal-root');
  const found = ui.openCardId && findCard(ui.openCardId);
  if (!found) {
    ui.openCardId = null;
    root.replaceChildren();
    document.body.classList.remove('modal-open');
    return;
  }
  ui.lastOpenedCardId = ui.openCardId;
  const { card, list } = found;
  document.body.classList.add('modal-open');

  const titleEl = h('textarea', {
    class: 'modal-title', rows: 1, 'aria-label': 'Card title', value: card.title,
    oninput: (e) => autoGrow(e.target),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    onchange: (e) => {
      const v = e.target.value.replace(/\s+/g, ' ').trim();
      if (v) { card.title = v; commit(); } else e.target.value = card.title;
    },
  });

  const descEl = h('textarea', {
    class: 'description', placeholder: 'Add a more detailed description…', 'aria-label': 'Description',
    value: card.description,
    oninput: (e) => { card.description = e.target.value; save(); },
    onchange: () => commit(),
  });

  const moveSelect = h('select', {
    'aria-label': 'Move to list',
    onchange: (e) => {
      const target = findList(e.target.value);
      if (!target || target === list) return;
      list.cards = list.cards.filter((c) => c !== card);
      target.cards.push(card);
      commit();
      renderModal();
    },
  }, board().lists.map((l) => h('option', { value: l.id, selected: l.id === list.id }, l.title)));

  const deleteBtn = h('button', {
    class: 'btn', onclick: (e) => openPopover(e.currentTarget, 'Delete card?',
      confirmView('The card will be permanently deleted.', 'Delete card', () => {
        list.cards = list.cards.filter((c) => c.id !== card.id);
        ui.openCardId = null;
        commit();
        renderModal();
      })),
  }, '🗑 Delete');

  const backdrop = h('div', {
    class: 'modal-backdrop',
    onclick: (e) => { if (e.target === backdrop) closeModal(); },
  },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': card.title, tabindex: -1 },
      h('button', { class: 'icon-btn modal-close', title: 'Close', 'aria-label': 'Close', onclick: closeModal }, '✕'),
      titleEl,
      h('div', { class: 'modal-subtitle' }, 'in list ', h('strong', {}, list.title)),
      h('div', { class: 'modal-grid' },
        h('div', { class: 'modal-main' },
          h('div', { class: 'meta-row' },
            h('div', {},
              h('div', { class: 'section-label' }, 'Labels ',
                h('button', { class: 'btn subtle', style: { padding: '0 4px', fontSize: '12px' }, onclick: (e) => openLabelEditor(e.currentTarget) }, '✎ edit')),
              h('div', { id: 'modal-labels', class: 'label-chips' }),
            ),
            h('div', {},
              h('div', { class: 'section-label' }, 'Due date'),
              h('div', { id: 'modal-due', class: 'due-controls' }),
            ),
          ),
          h('section', { class: 'modal-section' },
            h('h3', {}, '≡ Description'),
            descEl,
          ),
          h('section', { class: 'modal-section' },
            h('h3', {}, '☑ Checklist'),
            h('div', { id: 'modal-checklist' }),
          ),
        ),
        h('aside', { class: 'modal-side' },
          h('div', { class: 'section-label' }, 'Move to list'),
          moveSelect,
          h('div', { class: 'gap' }),
          h('div', { class: 'section-label' }, 'Actions'),
          h('button', { class: 'btn', onclick: () => duplicateCard(card, list) }, '⧉ Duplicate'),
          deleteBtn,
          h('div', { class: 'created' }, 'Created ' + new Date(card.createdAt).toLocaleDateString()),
        ),
      ),
    ),
  );

  root.replaceChildren(backdrop);
  renderModalLabels();
  renderModalDue();
  renderModalChecklist();
  autoGrow(titleEl);
  // Focus the dialog itself (not a text field, so phones don't pop up the keyboard).
  $('.modal', root).focus({ preventScroll: true });
}

function renderModalLabels() {
  const found = findCard(ui.openCardId);
  const wrap = $('#modal-labels');
  if (!found || !wrap) return;
  const { card } = found;
  wrap.replaceChildren(...board().labels.map((label) => {
    const on = card.labels.includes(label.id);
    return h('button', {
      class: 'label-chip', style: { background: label.color }, 'aria-pressed': String(on),
      title: (on ? 'Remove label ' : 'Add label ') + (label.name || ''),
      onclick: () => {
        card.labels = on ? card.labels.filter((id) => id !== label.id) : [...card.labels, label.id];
        commit();
        renderModalLabels();
      },
    }, label.name);
  }));
}

function renderModalDue() {
  const found = findCard(ui.openCardId);
  const wrap = $('#modal-due');
  if (!found || !wrap) return;
  const { card } = found;
  const status = dueStatus(card);
  const update = () => { commit(); renderModalDue(); };
  wrap.replaceChildren(...[
    h('input', {
      type: 'date', value: card.due || '', 'aria-label': 'Due date',
      onchange: (e) => { card.due = e.target.value || null; if (!card.due) card.dueDone = false; update(); },
    }),
    card.due ? h('label', {},
      h('input', { type: 'checkbox', checked: card.dueDone, onchange: (e) => { card.dueDone = e.target.checked; update(); } }),
      'Done') : null,
    status && DUE_TEXT[status] ? h('span', { class: `due-status ${status}` }, DUE_TEXT[status]) : null,
    card.due ? h('button', { class: 'icon-btn', title: 'Remove due date', 'aria-label': 'Remove due date',
      onclick: () => { card.due = null; card.dueDone = false; update(); } }, '✕') : null,
  ].filter(Boolean));
}

function renderModalChecklist(focusAdd = false) {
  const found = findCard(ui.openCardId);
  const wrap = $('#modal-checklist');
  if (!found || !wrap) return;
  const { card } = found;
  const total = card.checklist.length;
  const done = card.checklist.filter((i) => i.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const update = (refocus) => { commit(); renderModalChecklist(refocus); };

  const addInput = h('input', {
    type: 'text', class: 'check-add', placeholder: 'Add an item and press Enter', 'aria-label': 'Add checklist item',
    onkeydown: (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const text = e.target.value.trim();
      if (!text) return;
      card.checklist.push({ id: uid(), text, done: false });
      update(true);
    },
  });

  wrap.replaceChildren(...[
    total ? h('div', { class: 'progress' },
      h('span', {}, `${pct}%`),
      h('div', { class: 'progress-bar' },
        h('div', { class: 'progress-fill' + (pct === 100 ? ' complete' : ''), style: { width: pct + '%' } })),
    ) : null,
    ...card.checklist.map((item) => h('div', { class: 'check-item' + (item.done ? ' done' : '') },
      h('input', {
        type: 'checkbox', checked: item.done, 'aria-label': 'Mark item done',
        onchange: (e) => { item.done = e.target.checked; update(); },
      }),
      h('input', {
        type: 'text', value: item.text, 'aria-label': 'Checklist item',
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        onchange: (e) => {
          const text = e.target.value.trim();
          if (text) item.text = text;
          else card.checklist = card.checklist.filter((i) => i !== item);
          update();
        },
      }),
      h('button', {
        class: 'icon-btn', title: 'Delete item', 'aria-label': 'Delete item',
        onclick: () => { card.checklist = card.checklist.filter((i) => i !== item); update(); },
      }, '✕'),
    )),
    addInput,
  ].filter(Boolean));
  if (focusAdd) addInput.focus();
}

function duplicateCard(card, list) {
  const copy = {
    ...JSON.parse(JSON.stringify(card)),
    id: uid(), title: card.title + ' (copy)', createdAt: Date.now(),
  };
  copy.checklist = copy.checklist.map((i) => ({ ...i, id: uid() }));
  list.cards.splice(list.cards.indexOf(card) + 1, 0, copy);
  commit();
  openCard(copy.id);
}

/* ---------- Drag & drop (pointer events: mouse, pen and touch) ---------- */

let drag = null;
const DRAG_THRESHOLD = 5; // px of movement before a mouse drag starts
const TOUCH_HOLD_MS = 250; // press-and-hold before a touch drag starts

function onPointerDown(e) {
  if (e.button !== 0 || ui.filter || ui.openCardId) return;
  if (e.target.closest('input, textarea, select, button, a, .composer')) return;
  const cardEl = e.target.closest('#lists .card');
  const headerEl = e.target.closest('#lists .list-header');
  let type;
  let el;
  if (cardEl) { type = 'card'; el = cardEl; } else if (headerEl) { type = 'list'; el = headerEl.closest('.list'); } else return;

  drag = {
    type, el, pointerId: e.pointerId, touch: e.pointerType === 'touch',
    startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, started: false,
  };
  if (drag.touch) {
    drag.timer = setTimeout(() => {
      if (drag && !drag.started) { startDrag(); if (navigator.vibrate) navigator.vibrate(15); }
    }, TOUCH_HOLD_MS);
  }
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.started) {
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (drag.touch) {
      if (dist > 10) cancelDrag(); // the user is scrolling, not dragging
      return;
    }
    if (dist < DRAG_THRESHOLD) return;
    startDrag();
  }
  e.preventDefault();
  updateDrag();
}

function startDrag() {
  clearTimeout(drag.timer);
  drag.started = true;
  closePopover();
  closeComposers();
  // closeComposers may have re-rendered: re-find the dragged element by id.
  if (!drag.el.isConnected) {
    drag.el = drag.type === 'card'
      ? $(`#lists .card[data-card-id="${CSS.escape(drag.el.dataset.cardId)}"]`)
      : $(`#lists .list[data-list-id="${CSS.escape(drag.el.dataset.listId)}"]`);
    if (!drag.el) { drag = null; return; }
  }
  const r = drag.el.getBoundingClientRect();
  drag.offsetX = drag.startX - r.left;
  drag.offsetY = drag.startY - r.top;
  const ghost = drag.el.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.removeAttribute('tabindex');
  ghost.style.width = r.width + 'px';
  ghost.style.height = r.height + 'px';
  document.body.append(ghost);
  drag.ghost = ghost;
  drag.el.classList.add('drag-placeholder');
  document.body.classList.add('dragging');
  updateDrag();
  drag.raf = requestAnimationFrame(autoScroll);
}

function updateDrag() {
  if (!drag || !drag.started) return;
  const tilt = drag.type === 'card' ? 4 : 2;
  drag.ghost.style.transform = `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px) rotate(${tilt}deg)`;
  if (drag.type === 'card') placeCard();
  else placeList();
}

/** The list column under the pointer's x position (works even over gaps or below short lists). */
function listUnderPointer(x) {
  const lists = $$('#lists > .list');
  let best = null;
  let bestDist = Infinity;
  for (const el of lists) {
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right) return el;
    const d = Math.min(Math.abs(x - r.left), Math.abs(x - r.right));
    if (d < bestDist) { bestDist = d; best = el; }
  }
  return bestDist < 40 ? best : null;
}

function placeCard() {
  const listEl = listUnderPointer(drag.x);
  if (!listEl) return;
  const container = $('.cards', listEl);
  const siblings = $$('.card', container).filter((c) => c !== drag.el);
  const before = siblings.find((c) => {
    const r = c.getBoundingClientRect();
    return drag.y < r.top + r.height / 2;
  });
  if (before) {
    if (drag.el.nextElementSibling !== before) container.insertBefore(drag.el, before);
  } else if (container.lastElementChild !== drag.el) {
    container.append(drag.el);
  }
}

function placeList() {
  const wrap = $('#lists');
  const lists = $$('#lists > .list').filter((l) => l !== drag.el);
  const before = lists.find((l) => {
    const r = l.getBoundingClientRect();
    return drag.x < r.left + r.width / 2;
  }) || $('.add-list', wrap);
  if (drag.el.nextElementSibling !== before) wrap.insertBefore(drag.el, before);
}

function autoScroll() {
  if (!drag || !drag.started) return;
  const EDGE = 60;
  const speed = (dist) => Math.ceil(((EDGE - dist) / EDGE) * 18);
  let moved = false;

  const canvas = $('#canvas');
  const cr = canvas.getBoundingClientRect();
  if (drag.x < cr.left + EDGE) { canvas.scrollLeft -= speed(drag.x - cr.left); moved = true; }
  else if (drag.x > cr.right - EDGE) { canvas.scrollLeft += speed(cr.right - drag.x); moved = true; }

  if (drag.type === 'card') {
    const listEl = listUnderPointer(drag.x);
    const cards = listEl && $('.cards', listEl);
    if (cards) {
      const r = cards.getBoundingClientRect();
      if (drag.y < r.top + 30 && drag.y > r.top - 40) { cards.scrollTop -= 10; moved = true; }
      else if (drag.y > r.bottom - 30 && drag.y < r.bottom + 60) { cards.scrollTop += 10; moved = true; }
    }
  }
  if (moved) updateDrag();
  drag.raf = requestAnimationFrame(autoScroll);
}

function endDrag(commitMove) {
  if (!drag) return;
  clearTimeout(drag.timer);
  const { started, type } = drag;
  if (started) {
    cancelAnimationFrame(drag.raf);
    drag.ghost.remove();
    drag.el.classList.remove('drag-placeholder');
    document.body.classList.remove('dragging');
    ui.lastDragEnd = performance.now();
  }
  drag = null;
  if (!started) return;
  if (commitMove) applyDomOrder(type);
  commit();
}

function cancelDrag() {
  if (!drag) return;
  clearTimeout(drag.timer);
  drag = null;
}

/** After a drop, read the new order straight from the DOM. */
function applyDomOrder(type) {
  const b = board();
  if (type === 'list') {
    const byId = new Map(b.lists.map((l) => [l.id, l]));
    const ordered = $$('#lists > .list').map((el) => byId.get(el.dataset.listId)).filter(Boolean);
    if (ordered.length === b.lists.length) b.lists = ordered;
    return;
  }
  const cardsById = new Map();
  b.lists.forEach((l) => l.cards.forEach((c) => cardsById.set(c.id, c)));
  const next = new Map();
  $$('#lists > .list').forEach((listEl) => {
    next.set(listEl.dataset.listId, $$('.cards > .card', listEl).map((el) => cardsById.get(el.dataset.cardId)).filter(Boolean));
  });
  const placed = [...next.values()].reduce((n, arr) => n + arr.length, 0);
  if (placed !== cardsById.size) return; // safety: never lose cards
  b.lists.forEach((l) => { if (next.has(l.id)) l.cards = next.get(l.id); });
}

document.addEventListener('pointerdown', onPointerDown);
document.addEventListener('pointermove', onPointerMove, { passive: false });
document.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(true); });
document.addEventListener('pointercancel', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (drag.started) endDrag(true); else cancelDrag();
});
// While a touch drag is active, stop the page from scrolling instead.
document.addEventListener('touchmove', (e) => { if (drag && drag.started) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });

/* ---------- Global events ---------- */

// Capture phase: close popovers / composers when clicking elsewhere.
document.addEventListener('click', (e) => {
  if (ui.popover && !ui.popover.el.contains(e.target)) {
    closePopover();
    e.stopPropagation(); // a click outside a popover only closes it
    e.preventDefault();
    return;
  }
  if ((ui.addingCardListId || ui.addingList) && !e.target.closest('.composer')) {
    closeComposers();
  }
}, true);

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (ui.popover) { closePopover(); return; }
  if (ui.openCardId) { closeModal(); return; }
  if (ui.addingCardListId || ui.addingList) { closeComposers(false); return; }
  if (ui.sidebarOpen) { ui.sidebarOpen = false; renderSidebar(); }
});

$('#boards-toggle').addEventListener('click', () => { ui.sidebarOpen = !ui.sidebarOpen; renderSidebar(); });
$('#sidebar-close').addEventListener('click', () => { ui.sidebarOpen = false; renderSidebar(); });
$('#sidebar-overlay').addEventListener('click', () => { ui.sidebarOpen = false; renderSidebar(); });
$('#new-board-btn').addEventListener('click', (e) => openNewBoardPopover(e.currentTarget));
$('#board-menu-btn').addEventListener('click', (e) => openBoardMenu(e.currentTarget));
$('#search').addEventListener('input', (e) => {
  ui.filter = e.target.value;
  renderBoardHeader();
  renderLists();
});

// Keep multiple tabs in sync.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY || drag) return;
  state = load();
  render();
});

render();
save();
