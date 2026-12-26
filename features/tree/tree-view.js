import { getTacticById, TACTICS } from '../../shared/tactics.js';
import {
  countDescendants,
  escapeHtml,
  getAllNodes,
  getChildren,
  getMaxDepth,
  getNode,
  getNodePath,
  LIKELIHOOD_LABELS,
  RISK_LABELS,
} from '../../shared/tree-utils.js';

export function initTreeView({ rootEl, store, tacticsModal, onPlanMutated, onToast }) {
  let likelihoodFilter = 'all';

  window.addEventListener('planner:focus-node', (event) => {
    const nodeId = event.detail?.nodeId;
    const plan = store.getActivePlan();
    if (!plan || !nodeId || !plan.nodes[nodeId]) return;
    // Expand all ancestors so the target node is visible
    const path = getNodePath(plan, nodeId);
    const collapsed = new Set(plan.collapsedNodeIds || []);
    let changed = false;
    for (const ancestor of path) {
      if (collapsed.delete(ancestor.id)) changed = true;
    }
    if (changed) {
      plan.collapsedNodeIds = [...collapsed];
    }
    store.setSelectedNode(nodeId);
    window.requestAnimationFrame(() => {
      const card = rootEl.querySelector(`.tree-node-card[data-node-id="${CSS.escape(nodeId)}"]`);
      card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  });

  function nodeMatchesFilter(node) {
    if (likelihoodFilter === 'all') return true;
    if (likelihoodFilter === 'likely') return node.likelihood === 'likely';
    if (likelihoodFilter === 'possible') return node.likelihood === 'likely' || node.likelihood === 'possible';
    return true;
  }

  function subtreeMatchesFilter(plan, nodeId) {
    const node = getNode(plan, nodeId);
    if (!node) return false;
    if (node.depth === 1 || nodeMatchesFilter(node)) return true;
    return (node.children || []).some((cid) => subtreeMatchesFilter(plan, cid));
  }

  function renderNodeBranch(plan, nodeId, selectedId, collapsedSet) {
    const node = getNode(plan, nodeId);
    if (!node) return '';
    if (!subtreeMatchesFilter(plan, nodeId)) return '';

    const tactic = getTacticById(node.tacticId);
    const children = getChildren(plan, nodeId);
    const isCollapsed = collapsedSet.has(node.id);
    const isSelected = node.id === selectedId;
    const isMe = node.speaker === 'me';
    const descCount = isCollapsed ? countDescendants(plan, node.id) : 0;
    const dimmed = !nodeMatchesFilter(node) && node.depth > 1;

    return `
      <div class="tree-branch-group" data-branch-id="${escapeHtml(node.id)}">
        <div
          class="tree-node-card ${isMe ? 'is-me' : 'is-them'} ${isSelected ? 'is-selected' : ''} ${dimmed ? 'is-dimmed' : ''}"
          data-node-id="${escapeHtml(node.id)}"
          role="button"
          tabindex="0"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <div class="tree-node-meta">
            <span class="badge">Move ${node.depth}</span>
            <span class="badge speaker-badge ${isMe ? 'speaker-me' : 'speaker-them'}">
              ${isMe ? 'You' : escapeHtml(plan.setup.counterpart || 'Counterpart')}
            </span>
            <button
              type="button"
              class="badge tactic-tag tactic-link-btn"
              data-open-tactic="${escapeHtml(tactic.id)}"
              title="Open plain-language definition for ${escapeHtml(tactic.name)}"
            >
              ${escapeHtml(tactic.name)}
            </button>
            <span class="badge likelihood-${escapeHtml(node.likelihood)}">
              ${escapeHtml(LIKELIHOOD_LABELS[node.likelihood] || node.likelihood)}
            </span>
            ${!isMe ? `
              <span class="badge risk-${escapeHtml(node.risk)}">
                ${escapeHtml(RISK_LABELS[node.risk] || node.risk)}
              </span>
            ` : ''}
            ${children.length > 0 ? `
              <button
                type="button"
                class="btn btn-ghost btn-sm collapse-toggle-btn"
                data-toggle-collapse="${escapeHtml(node.id)}"
                aria-expanded="${isCollapsed ? 'false' : 'true'}"
                style="margin-left:auto; padding:0.15rem 0.45rem; font-size:0.74rem;"
              >
                ${isCollapsed ? `▸ Show ${descCount} hidden` : `▾ Collapse (${children.length})`}
              </button>
            ` : ''}
          </div>
          <p class="tree-node-line">${escapeHtml(node.line)}</p>
          ${node.reason ? `<p class="tree-node-reason">${escapeHtml(node.reason)}</p>` : ''}
        </div>

        ${children.length > 0 && !isCollapsed ? `
          <div class="tree-children">
            ${children.map((child) => renderNodeBranch(plan, child.id, selectedId, collapsedSet)).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderInspector(plan, selectedId) {
    const node = getNode(plan, selectedId) || getNode(plan, plan.rootId);
    if (!node) return '<p class="muted">Select a move to inspect or edit.</p>';
    const path = getNodePath(plan, node.id);
    const tactic = getTacticById(node.tacticId);
    const isMe = node.speaker === 'me';
    const isRoot = node.id === plan.rootId;

    return `
      <div class="node-breadcrumb" aria-label="Move path">
        ${path.map((step, i) => `
          <button type="button" class="breadcrumb-btn" data-select-node="${escapeHtml(step.id)}">
            M${step.depth} (${step.speaker === 'me' ? 'You' : 'Them'})
          </button>
          ${i < path.length - 1 ? '<span aria-hidden="true">›</span>' : ''}
        `).join('')}
      </div>

      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem;">
        <h3 style="margin:0; font-size:1.02rem;">
          Edit Move ${node.depth} · ${isMe ? 'Your Turn' : 'Counterpart Turn'}
        </h3>
        <span class="badge speaker-badge ${isMe ? 'speaker-me' : 'speaker-them'}">
          Level ${node.depth} of 5
        </span>
      </div>

      <form id="node-inspector-form" class="form-grid" data-editing-node="${escapeHtml(node.id)}">
        <div class="field">
          <label class="field-label" for="inspector-line">Spoken Line</label>
          <textarea id="inspector-line" name="line" class="textarea" rows="3" maxlength="800">${escapeHtml(node.line)}</textarea>
        </div>

        <div class="field">
          <label class="field-label" for="inspector-reason">Strategic Reason</label>
          <textarea id="inspector-reason" name="reason" class="textarea" rows="2" maxlength="500">${escapeHtml(node.reason)}</textarea>
        </div>

        <div class="field">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
            <label class="field-label" for="inspector-tactic">Tactic Tag</label>
            <button type="button" class="btn btn-ghost btn-sm" data-open-tactic="${escapeHtml(tactic.id)}">
              View Tactic Guide
            </button>
          </div>
          <select id="inspector-tactic" name="tacticId" class="select">
            ${TACTICS.map((t) => `
              <option value="${escapeHtml(t.id)}" ${t.id === node.tacticId ? 'selected' : ''}>
                ${escapeHtml(t.name)} (${escapeHtml(t.category)})
              </option>
            `).join('')}
          </select>
          <div class="tactic-inline-tip">
            <strong>${escapeHtml(tactic.name)}:</strong> ${escapeHtml(tactic.summary)}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
          <div class="field">
            <label class="field-label" for="inspector-likelihood">Likelihood</label>
            <select id="inspector-likelihood" name="likelihood" class="select">
              <option value="likely" ${node.likelihood === 'likely' ? 'selected' : ''}>Likely</option>
              <option value="possible" ${node.likelihood === 'possible' ? 'selected' : ''}>Possible</option>
              <option value="unlikely" ${node.likelihood === 'unlikely' ? 'selected' : ''}>Unlikely</option>
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="inspector-risk">Objection Risk</label>
            <select id="inspector-risk" name="risk" class="select">
              <option value="high" ${node.risk === 'high' ? 'selected' : ''}>High Risk</option>
              <option value="medium" ${node.risk === 'medium' ? 'selected' : ''}>Medium Risk</option>
              <option value="low" ${node.risk === 'low' ? 'selected' : ''}>Low Risk</option>
            </select>
          </div>
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:0.5rem; padding-top:0.25rem;">
          <button type="submit" class="btn btn-primary btn-sm" id="save-node-btn">Save Branch</button>
          ${node.depth < 5 ? `
            <button type="button" class="btn btn-secondary btn-sm" id="add-child-branch-btn">+ Add Child Move</button>
          ` : ''}
          ${!isRoot ? `
            <button type="button" class="btn btn-danger btn-sm" id="prune-branch-btn">Prune Branch</button>
          ` : ''}
        </div>
      </form>
    `;
  }

  function render() {
    const plan = store.getActivePlan();
    if (!plan) {
      rootEl.innerHTML = `
        <div class="card">
          <div class="card-body">
            <h2 class="section-title">No Active Plan</h2>
            <p class="muted">Create a conversation plan in Setup first to inspect your 5-level move tree.</p>
            <button type="button" class="btn btn-primary" data-app-action="new-plan" style="margin-top:0.75rem;">Go to Setup</button>
          </div>
        </div>
      `;
      return;
    }

    const selectedId = store.getSelectedNodeId(plan.id);
    const collapsedSet = new Set(plan.collapsedNodeIds || []);
    const allNodes = getAllNodes(plan);
    const maxDepth = getMaxDepth(plan);
    const isShared = plan.ownership?.source === 'shared';

    rootEl.innerHTML = `
      <div class="tree-toolbar">
        <div>
          <div class="tree-node-meta" style="margin-bottom:0.2rem;">
            <span class="badge">${maxDepth} levels</span>
            <span class="badge">${allNodes.length} moves</span>
            <span class="badge">${escapeHtml(plan.setup.tone)}</span>
            <span class="badge ${isShared ? 'tactic-tag' : ''}">
              ${isShared ? `Shared by ${escapeHtml(plan.ownership?.receivedFromDeviceName || 'Partner')}` : 'Owned on this device'}
            </span>
          </div>
          <h2 class="section-title" style="margin:0;">${escapeHtml(plan.setup.title)}</h2>
          <p class="muted" style="font-size:0.82rem;">Goal: ${escapeHtml(plan.setup.goal)}</p>
        </div>

        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.45rem;">
          <label class="field-label" for="tree-likelihood-filter" style="font-size:0.78rem;">Filter:</label>
          <select id="tree-likelihood-filter" class="select" style="width:auto; padding:0.35rem 0.6rem; font-size:0.8rem;">
            <option value="all" ${likelihoodFilter === 'all' ? 'selected' : ''}>All likelihoods</option>
            <option value="possible" ${likelihoodFilter === 'possible' ? 'selected' : ''}>Possible &amp; Likely</option>
            <option value="likely" ${likelihoodFilter === 'likely' ? 'selected' : ''}>Likely only</option>
          </select>
          <button type="button" class="btn btn-secondary btn-sm" id="tree-expand-all">Expand All</button>
          <button type="button" class="btn btn-secondary btn-sm" id="tree-collapse-deep">Collapse L4–5</button>
          <button type="button" class="btn btn-secondary btn-sm" data-app-action="undo" ${store.canUndo() ? '' : 'disabled'}>Undo</button>
          <button type="button" class="btn btn-primary btn-sm" data-app-action="show-rehearsal">Rehearse →</button>
        </div>
      </div>

      <div class="tree-layout">
        <div class="tree-canvas" aria-label="Branching conversation move tree">
          ${renderNodeBranch(plan, plan.rootId, selectedId, collapsedSet)}
        </div>

        <aside class="node-inspector" aria-label="Branch Editor">
          ${renderInspector(plan, selectedId)}
        </aside>
      </div>
    `;

    bindEvents(plan, selectedId);
  }

  function bindEvents(plan, selectedId) {
    rootEl.querySelector('#tree-likelihood-filter')?.addEventListener('change', (e) => {
      likelihoodFilter = e.target.value;
      render();
    });

    rootEl.querySelector('#tree-expand-all')?.addEventListener('click', () => {
      store.setAllCollapsed(false);
    });

    rootEl.querySelector('#tree-collapse-deep')?.addEventListener('click', () => {
      store.setAllCollapsed(true, 3);
    });

    rootEl.querySelectorAll('.tree-node-card[data-node-id]').forEach((card) => {
      const selectCard = () => {
        const id = card.dataset.nodeId;
        if (id && id !== store.getSelectedNodeId(plan.id)) {
          store.setSelectedNode(id);
        }
      };
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-tactic], [data-toggle-collapse]')) return;
        selectCard();
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectCard();
        }
      });
    });

    rootEl.querySelectorAll('[data-select-node]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setSelectedNode(btn.dataset.selectNode);
      });
    });

    rootEl.querySelectorAll('[data-toggle-collapse]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        store.toggleCollapse(btn.dataset.toggleCollapse);
      });
    });

    rootEl.querySelectorAll('[data-open-tactic]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        tacticsModal?.open(btn.dataset.openTactic);
      });
    });

    const form = rootEl.querySelector('#node-inspector-form');
    if (form) {
      const nodeId = form.dataset.editingNode || selectedId;
      const lineInput = form.querySelector('#inspector-line');
      const reasonInput = form.querySelector('#inspector-reason');
      const tacticSelect = form.querySelector('#inspector-tactic');
      const likelihoodSelect = form.querySelector('#inspector-likelihood');
      const riskSelect = form.querySelector('#inspector-risk');

      let undoCapturedForEdit = false;

      function applyLiveCardPreview() {
        const card = rootEl.querySelector(`.tree-node-card[data-node-id="${CSS.escape(nodeId)}"]`);
        if (!card) return;
        const lineEl = card.querySelector('.tree-node-line');
        const reasonEl = card.querySelector('.tree-node-reason');
        if (lineEl && lineInput) lineEl.textContent = lineInput.value;
        if (reasonEl && reasonInput) reasonEl.textContent = reasonInput.value;
      }

      const handleTyping = () => {
        store.updateNode(
          nodeId,
          {
            line: lineInput?.value ?? '',
            reason: reasonInput?.value ?? '',
          },
          { recordUndo: !undoCapturedForEdit, silent: true },
        );
        undoCapturedForEdit = true;
        applyLiveCardPreview();
      };

      lineInput?.addEventListener('input', handleTyping);
      reasonInput?.addEventListener('input', handleTyping);

      const commitSelectChange = () => {
        store.updateNode(
          nodeId,
          {
            line: lineInput?.value ?? '',
            reason: reasonInput?.value ?? '',
            tacticId: tacticSelect?.value,
            likelihood: likelihoodSelect?.value,
            risk: riskSelect?.value,
          },
          { recordUndo: !undoCapturedForEdit, silent: false },
        );
        undoCapturedForEdit = false;
        onPlanMutated?.();
      };

      tacticSelect?.addEventListener('change', commitSelectChange);
      likelihoodSelect?.addEventListener('change', commitSelectChange);
      riskSelect?.addEventListener('change', commitSelectChange);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const trimmedLine = (lineInput?.value || '').trim();
        if (!trimmedLine) {
          onToast?.('Spoken line cannot be empty.', 'warn');
          lineInput?.focus();
          return;
        }
        store.updateNode(
          nodeId,
          {
            line: trimmedLine,
            reason: (reasonInput?.value || '').trim(),
            tacticId: tacticSelect?.value,
            likelihood: likelihoodSelect?.value,
            risk: riskSelect?.value,
          },
          { recordUndo: !undoCapturedForEdit, silent: false },
        );
        undoCapturedForEdit = false;
        onPlanMutated?.();
        onToast?.('Branch changes saved.', 'success');
      });

      form.querySelector('#add-child-branch-btn')?.addEventListener('click', () => {
        const added = store.addChildNode(nodeId);
        if (added) {
          onPlanMutated?.();
          onToast?.(`Added new Move ${added.depth} branch.`, 'success');
        }
      });

      form.querySelector('#prune-branch-btn')?.addEventListener('click', () => {
        const ok = store.pruneNode(nodeId);
        if (ok) {
          onPlanMutated?.();
          onToast?.('Branch pruned. Click Undo to restore.', 'info');
        }
      });
    }
  }

  return { render };
}
