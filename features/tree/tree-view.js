import {
  LIKELIHOODS,
  RISK_LEVELS,
  computeTreeStats,
  countDescendants,
  getMainPath,
  getPathToNode,
} from '../../shared/schema.js';
import * as tacticsMod from '../../shared/tactics.js';
import { generateSuggestedChildNode } from '../generator/tree-generator.js';
import { renderTreeMap } from './tree-map.js';

const LIKELIHOOD_LABELS = {
  likely: 'Likely',
  neutral: 'Neutral',
  unlikely: 'Unlikely',
};

const RISK_LABELS = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
};

const NEXT_LIKELIHOOD = {
  likely: 'neutral',
  neutral: 'unlikely',
  unlikely: 'likely',
};

function getTacticsList() {
  return tacticsMod.TACTICS || [];
}

function getTacticSafe(tacticId) {
  const list = getTacticsList();
  return (
    tacticsMod.getTactic?.(tacticId) ||
    tacticsMod.getTacticById?.(tacticId) ||
    list.find((t) => t.id === tacticId) ||
    list[0] ||
    { id: tacticId || 'reframe', name: tacticId || 'Tactic', shortDesc: '' }
  );
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderBranchHierarchy(plan, nodeId, mainPathIds) {
  const node = plan.nodes[nodeId];
  if (!node) return '';
  const isMe = node.speaker === 'me';
  const tactic = getTacticSafe(node.tacticId);
  const children = (node.childIds || []).map((id) => plan.nodes[id]).filter(Boolean);
  return `
    <div class="tree-branch-group">
      <article class="tree-node-card ${isMe ? 'is-me' : 'is-them'} ${mainPathIds.has(node.id) ? 'is-main-path' : ''}" data-child-card="${escapeHtml(node.id)}">
        <div class="tree-node-meta">
          <span class="badge">Move ${node.depth} of 5</span>
          <span class="badge">${isMe ? 'You' : escapeHtml(plan.setup?.counterpart || 'Counterpart')}</span>
          <span class="badge tactic-tag">${escapeHtml(tactic.name)}</span>
          <span class="badge risk-${escapeHtml(node.riskLevel)}">${escapeHtml(RISK_LABELS[node.riskLevel] || node.riskLevel)}</span>
        </div>
        <h4 class="focus-child-title">${escapeHtml(node.label)}</h4>
        <p class="tree-node-line">${escapeHtml(node.line)}</p>
        ${node.reason ? `<p class="tree-node-reason">${escapeHtml(node.reason)}</p>` : ''}
      </article>
      ${children.length ? `<div class="tree-children">${children.map((child) => renderBranchHierarchy(plan, child.id, mainPathIds)).join('')}</div>` : ''}
    </div>
  `;
}

function ensureTreeViewStyles(doc) {
  if (!doc || doc.getElementById('tree-view-styles')) return;
  const style = doc.createElement('style');
  style.id = 'tree-view-styles';
  style.textContent = `
    .tree-header-bar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.85rem;
    }
    .tree-plan-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      color: var(--ink);
    }
    .tree-plan-meta {
      margin: 0.2rem 0 0;
      font-size: 0.82rem;
      color: var(--ink-secondary);
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      align-items: center;
    }
    .tree-mode-group {
      display: inline-flex;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 0.2rem;
      gap: 0.2rem;
    }
    .tree-mode-btn {
      border: none;
      background: transparent;
      color: var(--ink-secondary);
      font-size: 0.82rem;
      font-weight: 600;
      padding: 0.38rem 0.75rem;
      border-radius: var(--radius-sm);
      cursor: pointer;
    }
    .tree-mode-btn.is-active {
      background: var(--surface);
      color: var(--primary);
      box-shadow: var(--shadow-sm);
    }
    .tree-toolbar-left,
    .tree-toolbar-right {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .focus-path-panel {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      min-width: 0;
    }
    .focus-breadcrumbs {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.25rem;
      padding: 0.55rem 0.75rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      font-size: 0.78rem;
    }
    .focus-crumb-sep {
      color: var(--ink-muted);
      user-select: none;
    }
    .focus-crumb-current {
      font-weight: 700;
      color: var(--ink);
      padding: 0.1rem 0.25rem;
    }
    .focus-active-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 5px solid var(--primary);
      border-radius: var(--radius-lg);
      padding: 1rem;
      box-shadow: var(--shadow-sm);
    }
    .focus-active-card.is-me {
      border-left-color: var(--success);
    }
    .focus-active-card.is-them {
      border-left-color: var(--danger);
    }
    .focus-active-label {
      margin: 0.4rem 0 0.35rem;
      font-size: 1rem;
      font-weight: 700;
      color: var(--ink);
    }
    .focus-active-line {
      margin: 0 0 0.45rem;
      font-size: 0.96rem;
      line-height: 1.5;
      color: var(--ink);
    }
    .focus-active-reason {
      margin: 0;
      padding: 0.5rem 0.65rem;
      background: var(--surface-muted);
      border-radius: var(--radius-sm);
      font-size: 0.82rem;
      color: var(--ink-secondary);
    }
    .focus-card-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
      margin-top: 0.85rem;
      padding-top: 0.75rem;
      border-top: 1px solid var(--border);
    }
    .focus-children-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .focus-children-title {
      margin: 0;
      font-size: 0.9rem;
      font-weight: 700;
      color: var(--ink-secondary);
    }
    .focus-children-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.7rem;
    }
    .focus-child-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 4px solid var(--primary);
      border-radius: var(--radius-md);
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      cursor: pointer;
      transition: box-shadow 0.15s ease, border-color 0.15s ease;
    }
    .focus-child-card.is-me {
      border-left-color: var(--success);
    }
    .focus-child-card.is-them {
      border-left-color: var(--danger);
    }
    .focus-child-card.is-selected {
      box-shadow: 0 0 0 2px var(--accent);
      background: var(--primary-soft);
    }
    .focus-child-card.is-main-path {
      border-color: var(--primary);
    }
    .focus-child-title {
      margin: 0;
      font-size: 0.9rem;
      font-weight: 700;
      color: var(--ink);
    }
    .focus-child-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.45rem;
      flex-wrap: wrap;
      margin-top: 0.25rem;
    }
    .likelihood-toggle-btn {
      border: 1px solid var(--border);
      background: var(--surface-muted);
      border-radius: 999px;
      padding: 0.14rem 0.5rem;
      font-size: 0.72rem;
      font-weight: 600;
      cursor: pointer;
    }
    .likelihood-toggle-btn.is-likely {
      background: var(--success-soft);
      border-color: var(--me-border);
      color: var(--me-ink);
    }
    .likelihood-toggle-btn.is-unlikely {
      background: var(--warn-bg);
      border-color: var(--warn-border);
      color: var(--warn-ink);
    }
    .editor-form {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .editor-row-between {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .editor-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      padding-top: 0.5rem;
      border-top: 1px solid var(--border);
    }
    .pill-group-compact {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    .pill-btn-sm {
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--ink-secondary);
      border-radius: 999px;
      padding: 0.24rem 0.6rem;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
    }
    .pill-btn-sm.is-selected {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    .btn-danger-outline {
      border: 1px solid var(--them-border);
      background: var(--danger-soft);
      color: var(--danger);
    }
    .btn-danger-outline:hover {
      background: #fee2e2;
    }
    @media (max-width: 640px) {
      .tree-toolbar {
        padding: 0.65rem 0.75rem;
      }
      .focus-active-card {
        padding: 0.85rem;
      }
      .node-inspector {
        position: static;
      }
    }
  `;
  doc.head.appendChild(style);
}

export function initTreeView({ rootEl, store, tacticsModal, onPlanMutated, onToast }) {
  if (!rootEl) throw new TypeError('initTreeView requires rootEl');
  ensureTreeViewStyles(rootEl.ownerDocument);

  let viewMode = 'focus'; // 'focus' | 'map'
  let likelihoodFilter = 'all'; // 'all' | 'likely' | 'neutral' | 'unlikely'
  let focusNodeId = null;
  let selectedNodeId = null;
  let mapZoom = 0.9;
  let lastPlanId = null;

  function notifyMutation(plan, message) {
    if (message) onToast?.(message);
    onPlanMutated?.(plan);
  }

  function resolveValidIds(plan) {
    if (!plan || !plan.nodes || !plan.rootId) {
      focusNodeId = null;
      selectedNodeId = null;
      return;
    }
    if (plan.id !== lastPlanId) {
      lastPlanId = plan.id;
      focusNodeId = plan.rootId;
      selectedNodeId = plan.rootId;
      return;
    }
    if (!focusNodeId || !plan.nodes[focusNodeId]) {
      focusNodeId = plan.rootId;
    }
    if (!selectedNodeId || !plan.nodes[selectedNodeId]) {
      selectedNodeId = focusNodeId || plan.rootId;
    }
  }

  function ensureAncestorsExpanded(plan, nodeId) {
    const path = getPathToNode(plan, nodeId);
    for (const ancestor of path) {
      if (ancestor.id !== nodeId && ancestor.collapsed) {
        store.toggleCollapse(ancestor.id);
      }
    }
  }

  function focusNode(nodeId, opts = {}) {
    const plan = store.getActivePlan();
    if (!plan || !nodeId || !plan.nodes[nodeId]) return;
    ensureAncestorsExpanded(plan, nodeId);
    focusNodeId = nodeId;
    selectedNodeId = nodeId;
    if (opts.mode === 'focus' || opts.mode === 'map') {
      viewMode = opts.mode;
    }
    render();
  }

  function setMode(mode) {
    if (mode !== 'focus' && mode !== 'map') return;
    viewMode = mode;
    render();
  }

  function handleWindowFocusNode(event) {
    const nodeId = event.detail?.nodeId;
    if (nodeId) focusNode(nodeId);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('planner:focus-node', handleWindowFocusNode);
  }

  const unsubscribe = store.subscribe(() => {
    render();
  });

  function renderPlanHeader(plan, stats) {
    const state = store.getState();
    const plans = Object.values(state.plans || {});
    const counterpart = plan.setup?.counterpart || 'Counterpart';

    return `
      <div class="tree-header-bar">
        <div>
          <h2 class="tree-plan-title">${escapeHtml(plan.setup?.title || 'Untitled Conversation Plan')}</h2>
          <p class="tree-plan-meta">
            <span>With <strong>${escapeHtml(counterpart)}</strong></span>
            <span>•</span>
            <span>${stats.totalNodes} moves across ${stats.maxLevel} levels</span>
            <span>•</span>
            <span>${stats.readinessPct}% rehearsed</span>
          </p>
        </div>
        ${plans.length > 1 ? `
          <div class="field" style="min-width:200px;">
            <label class="field-label" for="tree-plan-select" style="font-size:0.74rem;">Active plan</label>
            <select id="tree-plan-select" class="input" style="padding:0.35rem 0.6rem; font-size:0.84rem;">
              ${plans.map((p) => `
                <option value="${escapeHtml(p.id)}" ${p.id === plan.id ? 'selected' : ''}>
                  ${escapeHtml(p.setup?.title || p.id)}
                </option>
              `).join('')}
            </select>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderToolbar() {
    const canUndo = store.canUndo();
    const filterOptions = [
      { id: 'all', label: 'All' },
      { id: 'likely', label: 'Likely' },
      { id: 'neutral', label: 'Neutral' },
      { id: 'unlikely', label: 'Unlikely' },
    ];

    return `
      <div class="tree-toolbar">
        <div class="tree-toolbar-left">
          <div class="tree-mode-group" role="tablist" aria-label="Tree explorer mode">
            <button
              type="button"
              role="tab"
              class="tree-mode-btn ${viewMode === 'focus' ? 'is-active' : ''}"
              data-tree-mode="focus"
              aria-selected="${viewMode === 'focus' ? 'true' : 'false'}"
            >Focus Path</button>
            <button
              type="button"
              role="tab"
              class="tree-mode-btn ${viewMode === 'map' ? 'is-active' : ''}"
              data-tree-mode="map"
              aria-selected="${viewMode === 'map' ? 'true' : 'false'}"
            >Tree Map</button>
          </div>

          <div class="pill-group-compact" role="group" aria-label="Filter branches by likelihood">
            ${filterOptions.map((opt) => `
              <button
                type="button"
                class="pill-btn-sm ${likelihoodFilter === opt.id ? 'is-selected' : ''}"
                data-likelihood-filter="${opt.id}"
                aria-pressed="${likelihoodFilter === opt.id ? 'true' : 'false'}"
              >${opt.label}</button>
            `).join('')}
          </div>
        </div>

        <div class="tree-toolbar-right">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-tree-undo
            ${canUndo ? '' : 'disabled'}
          >↶ Undo</button>
        </div>
      </div>
    `;
  }

  function renderFocusPath(plan, mainPathIds) {
    const activeNode = plan.nodes[focusNodeId] || plan.nodes[plan.rootId];
    if (!activeNode) return '';

    const path = getPathToNode(plan, activeNode.id);
    const tactic = getTacticSafe(activeNode.tacticId);
    const isMe = activeNode.speaker === 'me';
    const counterpart = plan.setup?.counterpart || 'Counterpart';
    const allChildren = (activeNode.childIds || []).map((id) => plan.nodes[id]).filter(Boolean);
    const visibleChildren = likelihoodFilter === 'all'
      ? allChildren
      : allChildren.filter((c) => c.likelihood === likelihoodFilter);
    const hiddenByFilterCount = allChildren.length - visibleChildren.length;
    const collapsedDescendants = activeNode.collapsed ? countDescendants(plan, activeNode.id) : 0;

    return `
      <div class="focus-path-panel">
        <nav class="focus-breadcrumbs" aria-label="Move path breadcrumbs">
          ${path.map((crumb, idx) => {
            const isLast = idx === path.length - 1;
            const label = `M${crumb.depth}: ${crumb.label}`;
            if (isLast) {
              return `<span class="focus-crumb-current">${escapeHtml(label)}</span>`;
            }
            return `
              <button type="button" class="breadcrumb-btn" data-focus-node="${escapeHtml(crumb.id)}">
                ${escapeHtml(label)}
              </button>
              <span class="focus-crumb-sep" aria-hidden="true">›</span>
            `;
          }).join('')}
        </nav>

        <article
          class="focus-active-card ${isMe ? 'is-me' : 'is-them'} ${activeNode.id === selectedNodeId ? 'is-selected' : ''}"
          data-active-card="${escapeHtml(activeNode.id)}"
        >
          <div class="tree-node-meta">
            <span class="badge">Move ${activeNode.depth} of 5</span>
            <span class="badge speaker-badge ${isMe ? 'speaker-me' : 'speaker-them'}">
              ${isMe ? 'You' : escapeHtml(counterpart)}
            </span>
            <button
              type="button"
              class="badge tactic-tag tactic-link-btn"
              data-open-tactic="${escapeHtml(tactic.id)}"
              title="View tactic definition"
            >${escapeHtml(tactic.name)}</button>
            <button
              type="button"
              class="likelihood-toggle-btn is-${escapeHtml(activeNode.likelihood)}"
              data-cycle-likelihood="${escapeHtml(activeNode.id)}"
              title="Click to cycle likelihood"
            >${escapeHtml(LIKELIHOOD_LABELS[activeNode.likelihood] || activeNode.likelihood)}</button>
            <span class="badge risk-${escapeHtml(activeNode.riskLevel)}">
              ${escapeHtml(RISK_LABELS[activeNode.riskLevel] || activeNode.riskLevel)}
            </span>
            ${activeNode.rehearsedCount > 0 ? `
              <span class="badge">Rehearsed ×${activeNode.rehearsedCount}</span>
            ` : ''}
          </div>

          <h3 class="focus-active-label">${escapeHtml(activeNode.label)}</h3>
          <p class="focus-active-line tree-node-line">${escapeHtml(activeNode.line)}</p>
          ${activeNode.reason ? `<p class="focus-active-reason tree-node-reason"><strong>Why it works:</strong> ${escapeHtml(activeNode.reason)}</p>` : ''}

          <div class="focus-card-actions">
            ${activeNode.parentId && plan.nodes[activeNode.parentId] ? `
              <button type="button" class="btn btn-secondary btn-sm" data-focus-node="${escapeHtml(activeNode.parentId)}">
                ← Back to Move ${plan.nodes[activeNode.parentId].depth}
              </button>
            ` : ''}
            <button type="button" class="btn btn-secondary btn-sm" data-edit-node="${escapeHtml(activeNode.id)}">
              Edit Move
            </button>
            ${activeNode.depth < 5 ? `
              <button type="button" class="btn btn-primary btn-sm" data-add-child="${escapeHtml(activeNode.id)}">
                + Add Branch
              </button>
            ` : ''}
            ${allChildren.length > 0 ? `
              <button type="button" class="btn btn-ghost btn-sm" data-toggle-collapse="${escapeHtml(activeNode.id)}">
                ${activeNode.collapsed ? `Expand (${collapsedDescendants})` : `Collapse (${allChildren.length})`}
              </button>
            ` : ''}
          </div>
        </article>

        <div class="focus-children-header">
          <h4 class="focus-children-title">
            ${activeNode.depth >= 5
              ? 'End of 5-Move Path'
              : `Next Moves (${allChildren.length})`}
          </h4>
          ${hiddenByFilterCount > 0 ? `
            <button type="button" class="btn btn-ghost btn-sm" data-likelihood-filter="all">
              Show ${hiddenByFilterCount} filtered branch${hiddenByFilterCount === 1 ? '' : 'es'}
            </button>
          ` : ''}
        </div>

        ${activeNode.collapsed && allChildren.length > 0 ? `
          <div class="card">
            <div class="card-body" style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
              <p class="muted" style="margin:0;">
                This branch is collapsed (${collapsedDescendants} hidden move${collapsedDescendants === 1 ? '' : 's'}).
              </p>
              <button type="button" class="btn btn-primary btn-sm" data-toggle-collapse="${escapeHtml(activeNode.id)}">
                Expand branches
              </button>
            </div>
          </div>
        ` : visibleChildren.length > 0 ? `
          <div class="focus-children-grid">
            ${visibleChildren.map((child) => {
              const childIsMe = child.speaker === 'me';
              const childTactic = getTacticSafe(child.tacticId);
              const isSelected = child.id === selectedNodeId;
              const isMain = mainPathIds.has(child.id);
              const grandChildrenCount = (child.childIds || []).filter((id) => Boolean(plan.nodes[id])).length;

              return `
                <article
                  class="focus-child-card ${childIsMe ? 'is-me' : 'is-them'} ${isSelected ? 'is-selected' : ''} ${isMain ? 'is-main-path' : ''}"
                  data-child-card="${escapeHtml(child.id)}"
                >
                  <div class="tree-node-meta">
                    <span class="badge">Move ${child.depth}</span>
                    <span class="badge speaker-badge ${childIsMe ? 'speaker-me' : 'speaker-them'}">
                      ${childIsMe ? 'You' : escapeHtml(counterpart)}
                    </span>
                    ${isMain ? '<span class="badge" style="background:var(--primary); color:#fff;">Main path</span>' : ''}
                    <button
                      type="button"
                      class="badge tactic-tag tactic-link-btn"
                      data-open-tactic="${escapeHtml(childTactic.id)}"
                    >${escapeHtml(childTactic.name)}</button>
                    <button
                      type="button"
                      class="likelihood-toggle-btn is-${escapeHtml(child.likelihood)}"
                      data-cycle-likelihood="${escapeHtml(child.id)}"
                      title="Click to cycle likelihood"
                    >${escapeHtml(LIKELIHOOD_LABELS[child.likelihood] || child.likelihood)}</button>
                    ${child.collapsed ? `<span class="badge">Collapsed (+${countDescendants(plan, child.id)})</span>` : ''}
                  </div>

                  <h5 class="focus-child-title">${escapeHtml(child.label)}</h5>
                  <p class="tree-node-line" style="font-weight:500;">${escapeHtml(child.line)}</p>
                  ${child.reason ? `<p class="tree-node-reason">${escapeHtml(child.reason)}</p>` : ''}

                  <div class="focus-child-foot">
                    <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-primary btn-sm" data-focus-node="${escapeHtml(child.id)}">
                        Step in${grandChildrenCount > 0 ? ` (${grandChildrenCount})` : ''} →
                      </button>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-node="${escapeHtml(child.id)}">
                        Edit
                      </button>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm btn-danger-outline"
                      data-prune-node="${escapeHtml(child.id)}"
                    >Prune</button>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="card">
            <div class="card-body">
              <p class="muted" style="margin:0 0 0.6rem;">
                ${activeNode.depth >= 5
                  ? 'You have reached Move 5 — the end of this conversation branch.'
                  : allChildren.length === 0
                    ? 'No next-move branches here yet.'
                    : 'No branches match the selected likelihood filter.'}
              </p>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                ${activeNode.depth < 5 ? `
                  <button type="button" class="btn btn-primary btn-sm" data-add-child="${escapeHtml(activeNode.id)}">
                    + Add branch
                  </button>
                ` : ''}
                ${activeNode.parentId ? `
                  <button type="button" class="btn btn-secondary btn-sm" data-focus-node="${escapeHtml(activeNode.parentId)}">
                    ← Step back
                  </button>
                ` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-focus-node="${escapeHtml(plan.rootId)}">
                  Jump to Move 0
                </button>
              </div>
            </div>
          </div>
        `}
      </div>
    `;
  }

  function renderInspector(plan) {
    const node = plan.nodes[selectedNodeId] || plan.nodes[focusNodeId] || plan.nodes[plan.rootId];
    if (!node) return '';

    const tactics = getTacticsList();
    const tactic = getTacticSafe(node.tacticId);
    const isRoot = node.id === plan.rootId;
    const childCount = (node.childIds || []).filter((id) => Boolean(plan.nodes[id])).length;
    const descCount = countDescendants(plan, node.id);

    return `
      <aside class="node-inspector" id="branch-editor-panel" aria-label="Branch editor">
        <div class="editor-row-between" style="margin-bottom:0.65rem;">
          <div>
            <span class="badge">Move ${node.depth}</span>
            <strong style="margin-left:0.35rem; font-size:0.95rem;">Branch Editor</strong>
          </div>
          ${viewMode === 'map' ? `
            <button type="button" class="btn btn-ghost btn-sm" data-jump-focus="${escapeHtml(node.id)}">
              Open in Focus Path
            </button>
          ` : ''}
        </div>

        <form class="editor-form" id="branch-editor-form" data-editor-node="${escapeHtml(node.id)}">
          <div class="field">
            <label class="field-label" for="editor-label">Branch name</label>
            <input id="editor-label" name="label" class="input" type="text" maxlength="120" value="${escapeHtml(node.label)}" required>
          </div>

          <div class="field">
            <label class="field-label" for="editor-line">Suggested line</label>
            <textarea id="editor-line" name="line" class="input" rows="3" maxlength="800" required>${escapeHtml(node.line)}</textarea>
          </div>

          <div class="field">
            <label class="field-label" for="editor-reason">Why it works</label>
            <textarea id="editor-reason" name="reason" class="input" rows="2" maxlength="400">${escapeHtml(node.reason || '')}</textarea>
          </div>

          <div class="field">
            <div class="editor-row-between">
              <label class="field-label" for="editor-tactic">Tactic</label>
              <button type="button" class="btn btn-ghost btn-sm" data-pick-tactic-modal="${escapeHtml(node.id)}" style="padding:0.1rem 0.45rem; font-size:0.75rem;">
                Browse library
              </button>
            </div>
            <select id="editor-tactic" name="tacticId" class="input">
              ${tactics.map((t) => `
                <option value="${escapeHtml(t.id)}" ${t.id === tactic.id ? 'selected' : ''}>
                  ${escapeHtml(t.name)} (${escapeHtml(t.category)})
                </option>
              `).join('')}
            </select>
          </div>

          <div class="field">
            <span class="field-label">Likelihood</span>
            <div class="pill-group-compact" role="group" aria-label="Branch likelihood">
              ${LIKELIHOODS.map((val) => `
                <button
                  type="button"
                  class="pill-btn-sm ${node.likelihood === val ? 'is-selected' : ''}"
                  data-set-likelihood="${val}"
                  data-node-id="${escapeHtml(node.id)}"
                >${escapeHtml(LIKELIHOOD_LABELS[val] || val)}</button>
              `).join('')}
            </div>
          </div>

          <div class="field">
            <span class="field-label">Risk level</span>
            <div class="pill-group-compact" role="group" aria-label="Branch risk level">
              ${RISK_LEVELS.map((val) => `
                <button
                  type="button"
                  class="pill-btn-sm ${node.riskLevel === val ? 'is-selected' : ''}"
                  data-set-risk="${val}"
                  data-node-id="${escapeHtml(node.id)}"
                >${escapeHtml(RISK_LABELS[val] || val)}</button>
              `).join('')}
            </div>
          </div>

          <div class="editor-actions">
            <button type="submit" class="btn btn-primary btn-sm">Save changes</button>
            ${node.depth < 5 ? `
              <button type="button" class="btn btn-secondary btn-sm" data-add-child="${escapeHtml(node.id)}">
                + Add child
              </button>
            ` : ''}
            ${childCount > 0 ? `
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-collapse="${escapeHtml(node.id)}">
                ${node.collapsed ? `Expand (${descCount})` : 'Collapse'}
              </button>
            ` : ''}
            ${!isRoot ? `
              <button type="button" class="btn btn-sm btn-danger-outline" data-prune-node="${escapeHtml(node.id)}">
                Prune${descCount > 0 ? ` (+${descCount})` : ''}
              </button>
            ` : ''}
          </div>
        </form>
      </aside>
    `;
  }

  function handleAddChild(parentId) {
    const plan = store.getActivePlan();
    const parent = plan?.nodes?.[parentId];
    if (!plan || !parent || parent.depth >= 5) return;

    const suggested = generateSuggestedChildNode(plan, parent, parent.tacticId);
    const created = store.addChildBranch(parentId, suggested);
    if (created) {
      selectedNodeId = created.id;
      notifyMutation(store.getActivePlan(), `Added "${created.label}"`);
    }
  }

  function handlePrune(nodeId) {
    const plan = store.getActivePlan();
    const node = plan?.nodes?.[nodeId];
    if (!plan || !node || nodeId === plan.rootId) return;

    const fallbackId = node.parentId && plan.nodes[node.parentId] ? node.parentId : plan.rootId;
    const removed = store.deleteBranch(nodeId);
    if (removed) {
      if (focusNodeId === nodeId || !store.getActivePlan()?.nodes?.[focusNodeId]) {
        focusNodeId = fallbackId;
      }
      if (selectedNodeId === nodeId || !store.getActivePlan()?.nodes?.[selectedNodeId]) {
        selectedNodeId = fallbackId;
      }
      notifyMutation(store.getActivePlan(), 'Branch pruned (Undo available)');
    }
  }

  function bindEvents(plan, mainPathIds) {
    rootEl.querySelector('#tree-plan-select')?.addEventListener('change', (event) => {
      store.setActivePlan(event.target.value);
    });

    rootEl.querySelectorAll('[data-tree-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setMode(btn.dataset.treeMode);
      });
    });

    rootEl.querySelectorAll('[data-likelihood-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        likelihoodFilter = btn.dataset.likelihoodFilter || 'all';
        render();
      });
    });

    rootEl.querySelector('[data-tree-undo]')?.addEventListener('click', () => {
      if (store.undo()) {
        notifyMutation(store.getActivePlan(), 'Undid last change');
      }
    });

    rootEl.querySelectorAll('[data-focus-node]').forEach((btn) => {
      btn.addEventListener('click', () => {
        focusNode(btn.dataset.focusNode);
      });
    });

    rootEl.querySelectorAll('[data-jump-focus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        focusNode(btn.dataset.jumpFocus, { mode: 'focus' });
      });
    });

    rootEl.querySelectorAll('[data-edit-node]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        selectedNodeId = btn.dataset.editNode;
        render();
        rootEl.querySelector('#editor-label')?.focus();
      });
    });

    rootEl.querySelectorAll('[data-active-card]').forEach((card) => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('button, a, input, select, textarea')) return;
        const nodeId = card.dataset.activeCard;
        if (nodeId && nodeId !== selectedNodeId) {
          selectedNodeId = nodeId;
          render();
        }
      });
    });

    rootEl.querySelectorAll('[data-child-card]').forEach((card) => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('button, a, input, select, textarea')) return;
        const nodeId = card.dataset.childCard;
        if (nodeId) {
          selectedNodeId = nodeId;
          render();
        }
      });
    });

    rootEl.querySelectorAll('[data-open-tactic]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        tacticsModal?.open?.({ highlightId: btn.dataset.openTactic });
      });
    });

    rootEl.querySelectorAll('[data-pick-tactic-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nodeId = btn.dataset.pickTacticModal;
        const active = store.getActivePlan();
        const node = active?.nodes?.[nodeId];
        tacticsModal?.open?.({
          highlightId: node?.tacticId,
          pickMode: true,
          onPick: (tactic) => {
            if (tactic?.id) {
              store.updateNode(nodeId, { tacticId: tactic.id });
              notifyMutation(store.getActivePlan(), `Tactic set to ${tactic.name}`);
            }
          },
        });
      });
    });

    rootEl.querySelectorAll('[data-toggle-collapse]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nodeId = btn.dataset.toggleCollapse;
        const collapsed = store.toggleCollapse(nodeId);
        notifyMutation(store.getActivePlan(), collapsed ? 'Branch collapsed' : 'Branch expanded');
      });
    });

    rootEl.querySelectorAll('[data-cycle-likelihood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nodeId = btn.dataset.cycleLikelihood;
        const current = plan.nodes[nodeId]?.likelihood || 'neutral';
        const next = NEXT_LIKELIHOOD[current] || 'likely';
        store.setLikelihood(nodeId, next);
        notifyMutation(store.getActivePlan(), `Marked ${LIKELIHOOD_LABELS[next]}`);
      });
    });

    rootEl.querySelectorAll('[data-set-likelihood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setLikelihood(btn.dataset.nodeId, btn.dataset.setLikelihood);
        notifyMutation(store.getActivePlan());
      });
    });

    rootEl.querySelectorAll('[data-set-risk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updateNode(btn.dataset.nodeId, { riskLevel: btn.dataset.setRisk });
        notifyMutation(store.getActivePlan());
      });
    });

    rootEl.querySelectorAll('[data-add-child]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleAddChild(btn.dataset.addChild);
      });
    });

    rootEl.querySelectorAll('[data-prune-node]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handlePrune(btn.dataset.pruneNode);
      });
    });

    const form = rootEl.querySelector('#branch-editor-form');
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const nodeId = form.dataset.editorNode;
      const fd = new FormData(form);
      store.updateNode(nodeId, {
        label: String(fd.get('label') || ''),
        line: String(fd.get('line') || ''),
        reason: String(fd.get('reason') || ''),
        tacticId: String(fd.get('tacticId') || ''),
      });
      notifyMutation(store.getActivePlan(), 'Move updated');
    });

    if (viewMode === 'map') {
      const mapContainer = rootEl.querySelector('#tree-map-container');
      renderTreeMap(
        mapContainer,
        plan,
        {
          selectedNodeId,
          focusNodeId,
          likelihoodFilter,
          zoom: mapZoom,
          mainPathIds,
        },
        {
          onSelectNode: (nodeId) => {
            selectedNodeId = nodeId;
            focusNodeId = nodeId;
            render();
          },
          onToggleCollapse: (nodeId) => {
            const collapsed = store.toggleCollapse(nodeId);
            notifyMutation(store.getActivePlan(), collapsed ? 'Branch collapsed' : 'Branch expanded');
          },
          onZoomChange: (nextZoom) => {
            mapZoom = nextZoom;
            render();
          },
          onOpenTactic: (tacticId) => {
            tacticsModal?.open?.({ highlightId: tacticId });
          },
        }
      );
    }
  }

  function render() {
    const plan = store.getActivePlan();
    if (!plan || !plan.rootId || !plan.nodes?.[plan.rootId]) {
      rootEl.innerHTML = `
        <div class="card">
          <div class="card-body">
            <h2 class="section-title">Move Tree</h2>
            <p class="muted">No active conversation plan found. Create one in Setup to build your 5-level tree.</p>
          </div>
        </div>
      `;
      return;
    }

    resolveValidIds(plan);
    const stats = computeTreeStats(plan);
    const mainPathIds = new Set(getMainPath(plan).map((n) => n.id));

    rootEl.innerHTML = `
      ${renderPlanHeader(plan, stats)}
      ${renderToolbar()}
      <section class="tree-canvas" aria-label="Complete branching conversation plan">
        <h2 class="section-title">Complete Branching Plan</h2>
        <p class="muted">All five move levels and response branches.</p>
        ${renderBranchHierarchy(plan, plan.rootId, mainPathIds)}
      </section>
      <div class="tree-layout">
        <div style="min-width:0;">
          ${viewMode === 'focus'
            ? renderFocusPath(plan, mainPathIds)
            : '<div id="tree-map-container"></div>'}
        </div>
        ${renderInspector(plan)}
      </div>
    `;

    bindEvents(plan, mainPathIds);
  }

  function destroy() {
    unsubscribe?.();
    if (typeof window !== 'undefined') {
      window.removeEventListener('planner:focus-node', handleWindowFocusNode);
    }
  }

  render();

  return {
    render,
    focusNode,
    setMode,
    destroy,
  };
}
