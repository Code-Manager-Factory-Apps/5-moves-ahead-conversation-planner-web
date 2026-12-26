import { TACTICS, getTacticCategories } from '../../shared/tactics.js';
import { escapeHtml } from '../../shared/tree-utils.js';

export function initTacticsModal({ modalEl }) {
  const bodyEl = modalEl.querySelector('#tactics-modal-body');
  const closeBtn = modalEl.querySelector('[data-close-modal]');
  let selectedCategory = 'All';
  let searchQuery = '';
  let highlightedId = null;

  function renderBody() {
    if (!bodyEl) return;
    const categories = ['All', ...getTacticCategories()];
    const q = searchQuery.trim().toLowerCase();
    const filtered = TACTICS.filter((t) => {
      if (selectedCategory !== 'All' && t.category !== selectedCategory) return false;
      if (!q) return true;
      return `${t.name} ${t.category} ${t.summary} ${t.whenToUse} ${t.watchOutFor} ${t.exampleLine}`
        .toLowerCase()
        .includes(q);
    });

    bodyEl.innerHTML = `
      <div class="tactics-controls">
        <div class="field" style="flex:1; min-width:200px;">
          <label class="field-label" for="tactics-search">Search tactics</label>
          <input id="tactics-search" class="input" type="search" placeholder="Filter by tactic, situation, or phrasing…" value="${escapeHtml(searchQuery)}">
        </div>
        <div class="pill-group" role="group" aria-label="Filter tactics by category">
          ${categories.map((cat) => `
            <button type="button" class="pill-option ${selectedCategory === cat ? 'is-selected' : ''}" data-tactic-cat="${escapeHtml(cat)}">
              ${escapeHtml(cat)}
            </button>
          `).join('')}
        </div>
      </div>

      ${filtered.length === 0 ? `
        <p class="muted" style="margin-top:1rem;">No tactics match “${escapeHtml(searchQuery)}”. Clear the filter to see all ${TACTICS.length} tactics.</p>
      ` : `
        <div class="tactics-grid" style="margin-top:1rem;">
          ${filtered.map((t) => `
            <article class="tactic-card ${highlightedId === t.id ? 'is-highlighted' : ''}" data-tactic-card="${escapeHtml(t.id)}">
              <div class="tree-node-meta">
                <span class="badge tactic-tag">${escapeHtml(t.category)}</span>
              </div>
              <h3 style="margin:0; font-size:0.98rem;">${escapeHtml(t.name)}</h3>
              <p style="margin:0; font-size:0.85rem; color:var(--ink);">${escapeHtml(t.summary)}</p>
              <p style="margin:0; font-size:0.8rem; color:var(--ink-secondary);"><strong>When to use:</strong> ${escapeHtml(t.whenToUse)}</p>
              <p style="margin:0; font-size:0.8rem; color:var(--warn-ink);"><strong>Watch out:</strong> ${escapeHtml(t.watchOutFor)}</p>
              <p style="margin:0.15rem 0 0; font-size:0.8rem; color:var(--primary); font-style:italic;">“${escapeHtml(t.exampleLine)}”</p>
            </article>
          `).join('')}
        </div>
      `}
    `;

    const searchInput = bodyEl.querySelector('#tactics-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderBody();
        const nextInput = bodyEl.querySelector('#tactics-search');
        if (nextInput) {
          nextInput.focus();
          if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    bodyEl.querySelectorAll('[data-tactic-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCategory = btn.dataset.tacticCat;
        renderBody();
      });
    });

    if (highlightedId) {
      const card = bodyEl.querySelector(`[data-tactic-card="${CSS.escape(highlightedId)}"]`);
      card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function open(tacticId = null) {
    highlightedId = tacticId || null;
    if (tacticId) {
      selectedCategory = 'All';
      searchQuery = '';
    }
    renderBody();
    modalEl.hidden = false;
    modalEl.setAttribute('aria-hidden', 'false');
    closeBtn?.focus();
  }

  function close() {
    if (modalEl.hidden) return;
    modalEl.hidden = true;
    modalEl.setAttribute('aria-hidden', 'true');
  }

  closeBtn?.addEventListener('click', close);
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) close();
  });

  // Render immediately so the modal body is populated even before first click
  renderBody();

  return { open, close };
}
