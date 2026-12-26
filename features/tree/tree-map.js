import {
  countDescendants,
  getMainPath,
} from '../../shared/schema.js';
import * as tacticsMod from '../../shared/tactics.js';

const NODE_WIDTH = 224;
const NODE_HEIGHT = 122;
const COL_GAP = 56;
const ROW_GAP = 18;
const PAD_X = 24;
const PAD_Y = 24;

const LIKELIHOOD_LABELS = {
  likely: 'Likely',
  neutral: 'Neutral',
  unlikely: 'Unlikely',
};

const RISK_LABELS = {
  low: 'Low risk',
  medium: 'Med risk',
  high: 'High risk',
};

function getTacticSafe(tacticId) {
  const list = tacticsMod.TACTICS || [];
  return (
    tacticsMod.getTactic?.(tacticId) ||
    tacticsMod.getTacticById?.(tacticId) ||
    list.find((t) => t.id === tacticId) ||
    list[0] ||
    { id: tacticId || 'reframe', name: tacticId || 'Tactic' }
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

function ensureMapStyles(doc) {
  if (!doc || doc.getElementById('tree-map-styles')) return;
  const style = doc.createElement('style');
  style.id = 'tree-map-styles';
  style.textContent = `
    .tree-map-shell {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .tree-map-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding: 0.55rem 0.75rem;
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }
    .tree-map-legend {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      flex-wrap: wrap;
      font-size: 0.76rem;
      color: var(--ink-secondary);
    }
    .tree-map-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .tree-map-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      display: inline-block;
    }
    .tree-map-zoom {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .tree-map-zoom-label {
      min-width: 3.1rem;
      text-align: center;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--ink-secondary);
    }
    .tree-map-viewport {
      position: relative;
      width: 100%;
      max-height: 68vh;
      min-height: 360px;
      overflow: auto;
      background:
        radial-gradient(circle at 1px 1px, var(--border) 1px, transparent 0);
      background-size: 20px 20px;
      background-color: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      -webkit-overflow-scrolling: touch;
    }
    .tree-map-stage-wrap {
      position: relative;
    }
    .tree-map-stage {
      position: relative;
      transform-origin: 0 0;
    }
    .tree-map-svg {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }
    .tree-map-edge {
      fill: none;
      stroke: var(--border-strong);
      stroke-width: 2;
      transition: stroke 0.15s ease, opacity 0.15s ease;
    }
    .tree-map-edge.is-main-path {
      stroke: var(--primary);
      stroke-width: 3.2;
    }
    .tree-map-edge.is-dimmed {
      opacity: 0.28;
    }
    .tree-map-nodes {
      position: relative;
    }
    .tree-map-node {
      position: absolute;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 0.55rem 0.65rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 4px solid var(--primary);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-sm);
      cursor: pointer;
      transition: box-shadow 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
      overflow: hidden;
    }
    .tree-map-node:hover {
      box-shadow: var(--shadow-md);
      border-color: var(--border-strong);
    }
    .tree-map-node.is-me {
      border-left-color: var(--success);
    }
    .tree-map-node.is-them {
      border-left-color: var(--danger);
    }
    .tree-map-node.is-main-path {
      box-shadow: 0 0 0 1px var(--primary), var(--shadow-sm);
    }
    .tree-map-node.is-selected {
      box-shadow: 0 0 0 2.5px var(--accent), var(--shadow-md);
      background: var(--primary-soft);
    }
    .tree-map-node.is-dimmed {
      opacity: 0.38;
    }
    .tree-map-node-top {
      display: flex;
      align-items: center;
      gap: 0.28rem;
      flex-wrap: nowrap;
      overflow: hidden;
    }
    .tree-map-badge {
      font-size: 0.66rem;
      font-weight: 600;
      padding: 0.08rem 0.35rem;
      border-radius: 999px;
      background: var(--bg-subtle);
      color: var(--ink-secondary);
      white-space: nowrap;
    }
    .tree-map-badge.is-me {
      background: var(--me-bg);
      color: var(--me-ink);
    }
    .tree-map-badge.is-them {
      background: var(--them-bg);
      color: var(--them-ink);
    }
    .tree-map-badge.is-main {
      background: var(--primary);
      color: #ffffff;
    }
    .tree-map-node-label {
      margin: 0.25rem 0 0.15rem;
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tree-map-node-line {
      margin: 0;
      font-size: 0.72rem;
      line-height: 1.3;
      color: var(--ink-secondary);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .tree-map-node-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.3rem;
      margin-top: 0.3rem;
    }
    .tree-map-tactic-btn {
      border: 1px solid var(--tactic-border);
      background: var(--tactic-bg);
      color: var(--tactic-ink);
      border-radius: 999px;
      font-size: 0.65rem;
      font-weight: 600;
      padding: 0.08rem 0.4rem;
      max-width: 118px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    .tree-map-collapse-btn {
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--ink-secondary);
      border-radius: 999px;
      font-size: 0.65rem;
      font-weight: 600;
      padding: 0.08rem 0.42rem;
      cursor: pointer;
      white-space: nowrap;
    }
    .tree-map-collapse-btn:hover {
      border-color: var(--primary);
      color: var(--primary);
    }
  `;
  doc.head.appendChild(style);
}

function getVisibleChildren(plan, node) {
  if (!node || node.collapsed || !Array.isArray(node.childIds)) return [];
  return node.childIds
    .map((id) => plan.nodes[id])
    .filter(Boolean);
}

function computeTreeLayout(plan) {
  const root = plan?.nodes?.[plan.rootId];
  if (!root) {
    return { positions: new Map(), edges: [], width: 480, height: 320, maxDepth: 0 };
  }

  const positions = new Map();
  const edges = [];
  let nextLeafRow = 0;
  let maxDepth = 0;

  function placeNode(node, visited = new Set()) {
    if (!node || visited.has(node.id)) return 0;
    visited.add(node.id);

    const depth = Number(node.depth) || 0;
    if (depth > maxDepth) maxDepth = depth;

    const children = getVisibleChildren(plan, node);
    let y;

    if (children.length === 0) {
      y = PAD_Y + nextLeafRow * (NODE_HEIGHT + ROW_GAP);
      nextLeafRow += 1;
    } else {
      const childYs = children.map((child) => {
        const cy = placeNode(child, visited);
        edges.push({ fromId: node.id, toId: child.id });
        return cy;
      });
      y = (childYs[0] + childYs[childYs.length - 1]) / 2;
    }

    const x = PAD_X + depth * (NODE_WIDTH + COL_GAP);
    positions.set(node.id, { node, x, y, depth });
    return y;
  }

  placeNode(root);

  const width = Math.max(520, PAD_X * 2 + (maxDepth + 1) * NODE_WIDTH + maxDepth * COL_GAP);
  const height = Math.max(320, PAD_Y * 2 + Math.max(1, nextLeafRow) * (NODE_HEIGHT + ROW_GAP) - ROW_GAP);

  return { positions, edges, width, height, maxDepth };
}

function matchesFilter(node, likelihoodFilter) {
  if (!likelihoodFilter || likelihoodFilter === 'all') return true;
  return node.likelihood === likelihoodFilter;
}

export function renderTreeMap(container, plan, state = {}, callbacks = {}) {
  if (!container) return null;
  ensureMapStyles(container.ownerDocument);

  if (!plan || !plan.rootId || !plan.nodes?.[plan.rootId]) {
    container.innerHTML = `<div class="card"><div class="card-body"><p class="muted">No conversation tree to display yet.</p></div></div>`;
    return null;
  }

  const zoom = Math.min(1.4, Math.max(0.55, Number(state.zoom) || 0.9));
  const selectedNodeId = state.selectedNodeId || plan.rootId;
  const likelihoodFilter = state.likelihoodFilter || 'all';
  const mainPathIds = state.mainPathIds instanceof Set
    ? state.mainPathIds
    : new Set(getMainPath(plan).map((n) => n.id));

  const layout = computeTreeLayout(plan);
  const scaledW = Math.round(layout.width * zoom);
  const scaledH = Math.round(layout.height * zoom);

  const svgPaths = layout.edges.map(({ fromId, toId }) => {
    const fromPos = layout.positions.get(fromId);
    const toPos = layout.positions.get(toId);
    if (!fromPos || !toPos) return '';

    const x1 = fromPos.x + NODE_WIDTH;
    const y1 = fromPos.y + NODE_HEIGHT / 2;
    const x2 = toPos.x;
    const y2 = toPos.y + NODE_HEIGHT / 2;
    const cx = Math.round((x1 + x2) / 2);

    const isMain = mainPathIds.has(fromId) && mainPathIds.has(toId);
    const isDimmed = !matchesFilter(toPos.node, likelihoodFilter);
    const classes = [
      'tree-map-edge',
      isMain ? 'is-main-path' : '',
      isDimmed ? 'is-dimmed' : '',
    ].filter(Boolean).join(' ');

    return `<path class="${classes}" d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" />`;
  }).join('');

  const nodeCards = [...layout.positions.values()].map(({ node, x, y }) => {
    const isMe = node.speaker === 'me';
    const isSelected = node.id === selectedNodeId;
    const isMain = mainPathIds.has(node.id);
    const isDimmed = node.depth > 0 && !matchesFilter(node, likelihoodFilter);
    const tactic = getTacticSafe(node.tacticId);
    const childCount = Array.isArray(node.childIds)
      ? node.childIds.filter((cid) => Boolean(plan.nodes[cid])).length
      : 0;
    const hiddenCount = node.collapsed ? countDescendants(plan, node.id) : 0;

    const classes = [
      'tree-map-node',
      'tree-node-card',
      isMe ? 'is-me' : 'is-them',
      isMain ? 'is-main-path' : '',
      isSelected ? 'is-selected' : '',
      isDimmed ? 'is-dimmed' : '',
    ].filter(Boolean).join(' ');

    return `
      <div
        class="${classes}"
        style="left:${x}px; top:${y}px; width:${NODE_WIDTH}px; height:${NODE_HEIGHT}px;"
        data-map-node="${escapeHtml(node.id)}"
        role="button"
        tabindex="0"
        aria-pressed="${isSelected ? 'true' : 'false'}"
        aria-label="Move ${node.depth}: ${escapeHtml(node.label)}"
      >
        <div>
          <div class="tree-map-node-top">
            <span class="tree-map-badge">M${node.depth}</span>
            <span class="tree-map-badge ${isMe ? 'is-me' : 'is-them'}">
              ${isMe ? 'You' : escapeHtml(plan.setup?.counterpart || 'Them')}
            </span>
            ${isMain ? '<span class="tree-map-badge is-main">Main</span>' : ''}
            <span class="tree-map-badge" title="${escapeHtml(RISK_LABELS[node.riskLevel] || '')}">
              ${escapeHtml(LIKELIHOOD_LABELS[node.likelihood] || node.likelihood)}
            </span>
          </div>
          <div class="tree-map-node-label" title="${escapeHtml(node.label)}">${escapeHtml(node.label)}</div>
          <p class="tree-map-node-line" title="${escapeHtml(node.line)}">${escapeHtml(node.line)}</p>
        </div>
        <div class="tree-map-node-foot">
          <button
            type="button"
            class="tree-map-tactic-btn"
            data-map-tactic="${escapeHtml(tactic.id)}"
            title="View tactic: ${escapeHtml(tactic.name)}"
          >${escapeHtml(tactic.name)}</button>
          ${childCount > 0 ? `
            <button
              type="button"
              class="tree-map-collapse-btn"
              data-map-collapse="${escapeHtml(node.id)}"
              aria-expanded="${node.collapsed ? 'false' : 'true'}"
              title="${node.collapsed ? `Expand ${hiddenCount} hidden moves` : 'Collapse branch'}"
            >${node.collapsed ? `+${hiddenCount} hidden` : `▾ ${childCount}`}</button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="tree-map-shell">
      <div class="tree-map-controls">
        <div class="tree-map-legend" aria-label="Map legend">
          <span class="tree-map-legend-item">
            <span class="tree-map-dot" style="background:var(--primary);"></span>Main path
          </span>
          <span class="tree-map-legend-item">
            <span class="tree-map-dot" style="background:var(--success);"></span>You
          </span>
          <span class="tree-map-legend-item">
            <span class="tree-map-dot" style="background:var(--danger);"></span>Counterpart
          </span>
        </div>
        <div class="tree-map-zoom" role="group" aria-label="Tree map zoom controls">
          <button type="button" class="btn btn-secondary btn-sm" data-zoom-action="out" aria-label="Zoom out">−</button>
          <span class="tree-map-zoom-label">${Math.round(zoom * 100)}%</span>
          <button type="button" class="btn btn-secondary btn-sm" data-zoom-action="in" aria-label="Zoom in">+</button>
          <button type="button" class="btn btn-ghost btn-sm" data-zoom-action="reset">Reset</button>
        </div>
      </div>

      <div class="tree-map-viewport" tabindex="0" aria-label="Scrollable 5-level conversation tree map">
        <div class="tree-map-stage-wrap" style="width:${scaledW}px; height:${scaledH}px;">
          <div class="tree-map-stage" style="width:${layout.width}px; height:${layout.height}px; transform:scale(${zoom});">
            <svg class="tree-map-svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" aria-hidden="true">
              ${svgPaths}
            </svg>
            <div class="tree-map-nodes" style="width:${layout.width}px; height:${layout.height}px;">
              ${nodeCards}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-map-node]').forEach((el) => {
    el.addEventListener('click', (event) => {
      if (event.target.closest('[data-map-tactic], [data-map-collapse]')) return;
      callbacks.onSelectNode?.(el.dataset.mapNode);
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        callbacks.onSelectNode?.(el.dataset.mapNode);
      }
    });
  });

  container.querySelectorAll('[data-map-tactic]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      callbacks.onOpenTactic?.(btn.dataset.mapTactic);
    });
  });

  container.querySelectorAll('[data-map-collapse]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      callbacks.onToggleCollapse?.(btn.dataset.mapCollapse);
    });
  });

  container.querySelectorAll('[data-zoom-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.zoomAction;
      if (action === 'in') {
        callbacks.onZoomChange?.(Math.min(1.4, Number((zoom + 0.15).toFixed(2))));
      } else if (action === 'out') {
        callbacks.onZoomChange?.(Math.max(0.55, Number((zoom - 0.15).toFixed(2))));
      } else {
        callbacks.onZoomChange?.(0.9);
      }
    });
  });

  return {
    zoom,
    nodeCount: layout.positions.size,
  };
}
