import * as tacticsModule from '../../shared/tactics.js';
import { escapeHtml } from '../../shared/tree-utils.js';

const allTactics = tacticsModule.TACTICS || [];
const categories = tacticsModule.TACTIC_CATEGORIES || tacticsModule.getTacticCategories?.() || [];
const esc = (value) => escapeHtml(String(value ?? ''));

function tacticText(tactic) {
  return {
    name: tactic.name || tactic.id,
    category: tactic.category || 'General',
    description: tactic.shortDesc || tactic.summary || '',
    when: tactic.whenToUse || '',
    caution: tactic.caution || tactic.watchOutFor || '',
    example: tactic.exampleStem || tactic.exampleLine || '',
  };
}

export function initTacticsModal({ modalEl }) {
  if (!modalEl) throw new TypeError('initTacticsModal requires modalEl');
  const bodyEl = modalEl.querySelector('#tactics-modal-body');
  const closeBtn = modalEl.querySelector('[data-close-modal]');
  let selectedCategory = 'All';
  let searchQuery = '';
  let highlightedId = null;
  let pickMode = false;
  let onPick = null;
  let previousFocus = null;

  function renderBody() {
    if (!bodyEl) return;
    const filters = ['All', ...categories];
    const query = searchQuery.trim().toLocaleLowerCase();
    const filtered = allTactics.filter((tactic) => {
      const item = tacticText(tactic);
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      return !query || [item.name, item.category, item.description, item.when, item.caution, item.example]
        .join(' ').toLocaleLowerCase().includes(query);
    });

    bodyEl.innerHTML = `
      <div class="tactics-controls">
        <div class="field" style="flex:1; min-width:200px;">
          <label class="field-label" for="tactics-search">Search tactics</label>
          <input id="tactics-search" class="input" type="search" placeholder="Filter by tactic, situation, or phrasing…" value="${esc(searchQuery)}">
        </div>
        <div class="pill-group" role="group" aria-label="Filter tactics by category">
          ${filters.map((category) => `<button type="button" class="pill-option ${selectedCategory === category ? 'is-selected' : ''}" data-tactic-cat="${esc(category)}" aria-pressed="${selectedCategory === category}">${esc(category)}</button>`).join('')}
        </div>
      </div>
      ${filtered.length ? `<div class="tactics-grid" style="margin-top:1rem;">${filtered.map((tactic) => {
        const item = tacticText(tactic);
        return `<article class="tactic-card ${highlightedId === tactic.id ? 'is-highlighted' : ''}" data-tactic-card="${esc(tactic.id)}">
          <div class="tree-node-meta"><span class="badge tactic-tag">${esc(item.category)}</span></div>
          <h3 style="margin:0; font-size:0.98rem;">${esc(item.name)}</h3>
          ${item.description ? `<p style="margin:0; font-size:0.85rem; color:var(--ink);">${esc(item.description)}</p>` : ''}
          ${item.when ? `<p style="margin:0; font-size:0.8rem; color:var(--ink-secondary);"><strong>When to use:</strong> ${esc(item.when)}</p>` : ''}
          ${item.caution ? `<p style="margin:0; font-size:0.8rem; color:var(--warn-ink);"><strong>Watch out:</strong> ${esc(item.caution)}</p>` : ''}
          ${item.example ? `<p style="margin:0.15rem 0 0; font-size:0.8rem; color:var(--primary); font-style:italic;">“${esc(item.example)}”</p>` : ''}
          ${pickMode ? `<button type="button" class="btn btn-primary btn-sm" data-pick-tactic="${esc(tactic.id)}" aria-label="Choose ${esc(item.name)}">Choose tactic</button>` : ''}
        </article>`;
      }).join('')}</div>` : `<p class="muted" style="margin-top:1rem;">No tactics match “${esc(searchQuery)}”. Clear the filter to see all ${allTactics.length} tactics.</p>`}`;

    const input = bodyEl.querySelector('#tactics-search');
    input?.addEventListener('input', (event) => {
      const pos = event.target.selectionStart;
      searchQuery = event.target.value;
      renderBody();
      const next = bodyEl.querySelector('#tactics-search');
      next?.focus();
      if (typeof pos === 'number') next?.setSelectionRange(pos, pos);
    });
    bodyEl.querySelectorAll('[data-tactic-cat]').forEach((button) => button.addEventListener('click', () => {
      selectedCategory = button.dataset.tacticCat;
      renderBody();
    }));
    bodyEl.querySelectorAll('[data-pick-tactic]').forEach((button) => button.addEventListener('click', () => {
      const tactic = allTactics.find((item) => item.id === button.dataset.pickTactic);
      if (tactic) onPick?.(tactic);
      close();
    }));
    if (highlightedId) {
      const card = [...bodyEl.querySelectorAll('[data-tactic-card]')].find((item) => item.dataset.tacticCard === highlightedId);
      card?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function open(options = {}) {
    if (typeof options === 'string') options = { highlightId: options };
    highlightedId = options.highlightId || null;
    pickMode = Boolean(options.pickMode);
    onPick = typeof options.onPick === 'function' ? options.onPick : null;
    selectedCategory = 'All';
    searchQuery = '';
    previousFocus = modalEl.ownerDocument.activeElement;
    renderBody();
    modalEl.hidden = false;
    modalEl.setAttribute('aria-hidden', 'false');
    closeBtn?.focus();
  }

  function close() {
    if (modalEl.hidden) return;
    modalEl.hidden = true;
    modalEl.setAttribute('aria-hidden', 'true');
    onPick = null;
    previousFocus?.focus?.();
  }

  closeBtn?.addEventListener('click', close);
  modalEl.addEventListener('click', (event) => { if (event.target === modalEl) close(); });
  modalEl.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  renderBody();
  return { open, close };
}
