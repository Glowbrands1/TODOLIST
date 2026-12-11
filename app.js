(() => {
  'use strict';

  const KEY = 'trello-lite-v1';
  const LABEL_COLORS = ['#61bd4f', '#f2d600', '#ff9f1a', '#eb5a46', '#c377e0', '#0079bf'];
  // Cards in a list with one of these names are shown faded, as finished.
  const DONE_LIST = /^(done|complete|completed)$/i;
  const RED = 3; // index of red in LABEL_COLORS
  const isDoneList = list => DONE_LIST.test(list.title.trim());

  // Cards in a Done list carry only the red label. Their earlier labels are kept
  // and put back if the card leaves Done. Returns true if the card changed.
  function applyDoneRule(card, inDone) {
    if (inDone) {
      if (card.labels.length === 1 && card.labels[0] === RED) return false;
      if (!card.labelsBeforeDone) card.labelsBeforeDone = card.labels;
      card.labels = [RED];
      return true;
    }
    if (card.labelsBeforeDone) {
      card.labels = card.labelsBeforeDone;
      delete card.labelsBeforeDone;
      return true;
    }
    return false;
  }
  function applyDoneRuleAll(st) {
    let changed = false;
    for (const b of st.boards) for (const l of b.lists) {
      const inDone = isDoneList(l);
      for (const c of l.cards) if (applyDoneRule(c, inDone)) changed = true;
    }
    return changed;
  }
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // ---------- state ----------
  function seed() {
    const b = { id: uid(), name: 'My first board', lists: [
      { id: uid(), title: 'To do', cards: [
        { id: uid(), title: 'Click a card to edit it', desc: '', due: '', labels: [0], checklist: [] },
        { id: uid(), title: 'Drag cards between lists', desc: '', due: '', labels: [], checklist: [] },
      ]},
      { id: uid(), title: 'Doing', cards: [] },
      { id: uid(), title: 'Done', cards: [] },
    ]};
    return { boards: [b], current: b.id };
  }
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
  if (!state || !Array.isArray(state.boards) || !state.boards.length) state = seed();
  if (applyDoneRuleAll(state)) localStorage.setItem(KEY, JSON.stringify(state));

  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(state));
    if (typeof window.onBoardsSaved === 'function') window.onBoardsSaved(state);
  };
  const board = () => state.boards.find(b => b.id === state.current) || state.boards[0];
  const findCard = id => {
    for (const l of board().lists) { const c = l.cards.find(c => c.id === id); if (c) return { card: c, list: l }; }
    return null;
  };

  // ---------- helpers ----------
  const $ = s => document.querySelector(s);
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k);
    return n;
  }
  const dueState = d => {
    if (!d) return '';
    const days = (new Date(d + 'T23:59:59') - new Date()) / 864e5;
    return days < 0 ? 'late' : days < 2 ? 'soon' : '';
  };
  let drag = null; // { type:'card'|'list', id }
  let query = '';

  // ---------- render ----------
  function render() {
    // board picker
    const sel = $('#boardSelect');
    sel.replaceChildren(...state.boards.map(b => el('option', { value: b.id }, b.name)));
    sel.value = board().id;

    const root = $('#board');
    root.replaceChildren(...board().lists.map(renderList), addListButton());
  }

  function renderList(list) {
    const cardsBox = el('div', { class: 'cards' });
    const q = query.trim().toLowerCase();
    const isDone = isDoneList(list);
    list.cards.forEach(c => cardsBox.append(renderCard(c, q, isDone)));

    // card drop target
    cardsBox.addEventListener('dragover', e => {
      if (drag?.type !== 'card') return;
      e.preventDefault();
      cardsBox.classList.add('over');
    });
    cardsBox.addEventListener('dragleave', e => { if (!cardsBox.contains(e.relatedTarget)) cardsBox.classList.remove('over'); });
    cardsBox.addEventListener('drop', e => {
      if (drag?.type !== 'card') return;
      e.preventDefault(); e.stopPropagation();
      moveCard(drag.id, list.id, dropIndex(cardsBox, e.clientY));
    });

    const title = el('input', { class: 'list-title', value: list.title, 'aria-label': 'List title' });
    title.addEventListener('change', () => {
      list.title = title.value.trim() || list.title;
      list.cards.forEach(c => applyDoneRule(c, isDoneList(list)));
      save(); render();
    });
    title.addEventListener('keydown', e => { if (e.key === 'Enter') title.blur(); });
    title.addEventListener('mousedown', e => e.stopPropagation());

    const head = el('div', { class: 'list-head' }, title,
      el('span', { class: 'count' }, String(list.cards.length)),
      el('button', { class: 'icon-btn', title: 'Delete list', 'aria-label': 'Delete list', onclick: () => {
        if (!list.cards.length || confirm(`Delete "${list.title}" and its ${list.cards.length} card(s)?`)) {
          board().lists = board().lists.filter(l => l !== list); save(); render();
        }
      }}, '🗑'));

    const node = el('section', { class: 'list', draggable: 'true', 'data-id': list.id }, head, cardsBox, addCardControl(list));

    node.addEventListener('dragstart', e => {
      if (e.target !== node) return; // card drags handled separately
      drag = { type: 'list', id: list.id };
      node.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', list.id);
    });
    node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); });
    node.addEventListener('dragover', e => { if (drag?.type === 'list') e.preventDefault(); });
    node.addEventListener('drop', e => {
      if (drag?.type !== 'list' || drag.id === list.id) return;
      e.preventDefault();
      const lists = board().lists;
      const from = lists.findIndex(l => l.id === drag.id);
      const [moved] = lists.splice(from, 1);
      const to = lists.findIndex(l => l.id === list.id);
      const r = node.getBoundingClientRect();
      lists.splice(e.clientX > r.left + r.width / 2 ? to + 1 : to, 0, moved);
      save(); render();
    });
    return node;
  }

  function renderCard(card, q, isDone) {
    const kids = [];
    if (card.labels.length) kids.push(el('div', { class: 'card-labels' },
      card.labels.map(i => el('span', { class: 'chip', style: `background:${LABEL_COLORS[i]}` }))));
    kids.push(el('div', {}, card.title));

    const badges = [];
    if (card.due) badges.push(el('span', { class: 'badge due ' + dueState(card.due) }, '🕒 ' + card.due));
    if (card.desc) badges.push(el('span', { class: 'badge', title: 'Has description' }, '≡'));
    if (card.checklist.length) {
      const done = card.checklist.filter(i => i.done).length;
      badges.push(el('span', { class: 'badge' + (done === card.checklist.length ? ' done' : '') }, `☑ ${done}/${card.checklist.length}`));
    }
    if (badges.length) kids.push(el('div', { class: 'badges' }, badges));

    const match = !q || card.title.toLowerCase().includes(q) || card.desc.toLowerCase().includes(q);
    const node = el('div', { class: 'card' + (isDone ? ' done-card' : '') + (match ? '' : ' dim'), draggable: 'true', 'data-id': card.id, tabindex: '0' }, kids);
    node.addEventListener('click', () => openModal(card.id));
    node.addEventListener('keydown', e => { if (e.key === 'Enter') openModal(card.id); });
    node.addEventListener('dragstart', e => {
      e.stopPropagation();
      drag = { type: 'card', id: card.id };
      node.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.id);
    });
    node.addEventListener('dragend', () => { drag = null; render(); });
    return node;
  }

  function dropIndex(container, y) {
    const cards = [...container.querySelectorAll('.card:not(.dragging)')];
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return cards.length;
  }

  function moveCard(cardId, toListId, index) {
    const found = findCard(cardId); if (!found) return;
    const { card, list: from } = found;
    const to = board().lists.find(l => l.id === toListId);
    const oldIdx = from.cards.indexOf(card);
    from.cards.splice(oldIdx, 1);
    // index was computed with the dragged card excluded, so it is already correct
    to.cards.splice(Math.min(index, to.cards.length), 0, card);
    applyDoneRule(card, isDoneList(to));
    save(); render();
  }

  function addCardControl(list) {
    const wrap = el('div');
    const show = () => {
      const ta = el('textarea', { rows: '2', placeholder: 'Enter a title for this card…' });
      const submit = () => {
        const t = ta.value.trim();
        if (t) {
          const card = { id: uid(), title: t, desc: '', due: '', labels: [], checklist: [] };
          applyDoneRule(card, isDoneList(list));
          list.cards.push(card); save(); render();
          // keep the composer open for rapid entry
          document.querySelector(`[data-id="${list.id}"] .add-card`)?.click();
        } else hide();
      };
      const form = el('form', { class: 'inline-form', onsubmit: e => { e.preventDefault(); submit(); } },
        ta, el('button', { class: 'btn' }, 'Add'));
      ta.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
        if (e.key === 'Escape') hide();
      });
      wrap.replaceChildren(form);
      ta.focus();
    };
    const hide = () => wrap.replaceChildren(el('button', { class: 'add-card', onclick: show }, '+ Add a card'));
    hide();
    return wrap;
  }

  function addListButton() {
    const wrap = el('div', { class: 'add-list-wrap', style: 'flex:0 0 272px' });
    const btn = () => el('button', { class: 'add-list', onclick: open }, '+ Add another list');
    function open() {
      const input = el('input', { placeholder: 'Enter list title…' });
      const form = el('form', { class: 'inline-form', onsubmit: e => {
        e.preventDefault();
        const t = input.value.trim();
        if (t) { board().lists.push({ id: uid(), title: t, cards: [] }); save(); render(); }
      }}, input, el('button', { class: 'btn' }, 'Add'));
      input.addEventListener('keydown', e => { if (e.key === 'Escape') wrap.replaceChildren(btn()); });
      wrap.replaceChildren(form); input.focus();
    }
    wrap.append(btn());
    return wrap;
  }

  // ---------- card modal ----------
  let openId = null;
  function openModal(id) {
    const f = findCard(id); if (!f) return;
    openId = id;
    const { card, list } = f;
    $('#mTitle').value = card.title;
    $('#mList').textContent = 'in list ' + list.title;
    $('#mDesc').value = card.desc;
    $('#mDue').value = card.due;
    renderLabelPicker(card);
    renderChecklist(card);
    $('#modal').hidden = false;
  }
  function closeModal() { $('#modal').hidden = true; openId = null; render(); }

  function renderLabelPicker(card) {
    $('#mLabels').replaceChildren(...LABEL_COLORS.map((c, i) => {
      const b = el('button', { type: 'button', class: 'label-opt' + (card.labels.includes(i) ? ' on' : ''),
        style: `background:${c}`, 'aria-label': 'Toggle label ' + (i + 1),
        onclick: () => {
          card.labels = card.labels.includes(i) ? card.labels.filter(x => x !== i) : [...card.labels, i];
          save(); renderLabelPicker(card);
        }});
      return b;
    }));
  }

  function renderChecklist(card) {
    const done = card.checklist.filter(i => i.done).length;
    $('#mProgress').textContent = card.checklist.length ? `(${done}/${card.checklist.length})` : '';
    $('#mChecklist').replaceChildren(...card.checklist.map(item => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = item.done;
      cb.addEventListener('change', () => { item.done = cb.checked; save(); renderChecklist(card); });
      return el('label', { class: 'check-item' }, cb, el('span', {}, item.text),
        el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove item', onclick: e => {
          e.preventDefault(); card.checklist = card.checklist.filter(i => i !== item); save(); renderChecklist(card);
        }}, '×'));
    }));
  }

  $('#mTitle').addEventListener('change', e => { const f = findCard(openId); if (f && e.target.value.trim()) { f.card.title = e.target.value.trim(); save(); } });
  $('#mDesc').addEventListener('input', e => { const f = findCard(openId); if (f) { f.card.desc = e.target.value; save(); } });
  $('#mDue').addEventListener('change', e => { const f = findCard(openId); if (f) { f.card.due = e.target.value; save(); } });
  $('#mCheckForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = findCard(openId); const t = $('#mCheckInput').value.trim();
    if (f && t) { f.card.checklist.push({ id: uid(), text: t, done: false }); $('#mCheckInput').value = ''; save(); renderChecklist(f.card); }
  });
  $('#mDelete').addEventListener('click', () => {
    const f = findCard(openId);
    if (f && confirm('Delete this card?')) { f.list.cards = f.list.cards.filter(c => c !== f.card); save(); closeModal(); }
  });
  $('#mClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

  // ---------- top bar ----------
  $('#boardSelect').addEventListener('change', e => { state.current = e.target.value; save(); render(); });
  $('#newBoardBtn').addEventListener('click', () => {
    const name = prompt('Board name?'); if (!name?.trim()) return;
    const b = { id: uid(), name: name.trim(), lists: [
      { id: uid(), title: 'To do', cards: [] }, { id: uid(), title: 'Doing', cards: [] }, { id: uid(), title: 'Done', cards: [] }] };
    state.boards.push(b); state.current = b.id; save(); render();
  });
  $('#renameBoardBtn').addEventListener('click', () => {
    const name = prompt('Rename board', board().name); if (name?.trim()) { board().name = name.trim(); save(); render(); }
  });
  $('#deleteBoardBtn').addEventListener('click', () => {
    if (state.boards.length === 1) return alert('You need at least one board.');
    if (!confirm(`Delete board "${board().name}" and everything in it?`)) return;
    state.boards = state.boards.filter(b => b !== board()); state.current = state.boards[0].id; save(); render();
  });
  $('#search').addEventListener('input', e => { query = e.target.value; render(); });

  $('#exportBtn').addEventListener('click', () => {
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })), download: 'boards.json' });
    a.click(); URL.revokeObjectURL(a.href);
  });
  $('#importFile').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.boards) || !data.boards.length) throw new Error('no boards');
      if (!confirm('Replace all current boards with the imported file?')) return;
      state = data; if (!state.boards.some(b => b.id === state.current)) state.current = state.boards[0].id;
      applyDoneRuleAll(state);
      save(); render();
    } catch { alert('That file is not a valid boards export.'); }
    e.target.value = '';
  });

  // Hooks for cloud sync (cloud.js). Loading replaces local data without re-triggering a cloud save.
  window.boardApp = {
    getState: () => state,
    load(next) {
      if (!next || !Array.isArray(next.boards) || !next.boards.length) return false;
      state = next;
      applyDoneRuleAll(state);
      if (!state.boards.some(b => b.id === state.current)) state.current = state.boards[0].id;
      localStorage.setItem(KEY, JSON.stringify(state));
      if (!$('#modal').hidden) { $('#modal').hidden = true; openId = null; }
      render();
      return true;
    },
    reset() { this.load(seed()); },
  };

  render();
})();
