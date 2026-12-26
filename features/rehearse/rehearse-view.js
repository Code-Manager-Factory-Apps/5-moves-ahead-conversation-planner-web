import { getTacticById } from '../../shared/tactics.js';
import {
  computeRehearsalStats,
  escapeHtml,
  getChildren,
  getNode,
  getNodePath,
  LIKELIHOOD_LABELS,
  RISK_LABELS,
  scoreNodePriority,
  scoreObjectionRisk,
} from '../../shared/tree-utils.js';

export function initRehearseView({ rootEl, store, onJumpToNode, onRehearsalStep, onToast }) {
  let sessionPlanId = null;
  let historyIds = [];
  let autoCounterpart = true;
  let completed = false;
  let remoteBanner = null;

  window.addEventListener('planner:remote-rehearsal', (event) => {
    const step = event.detail;
    const plan = store.getActivePlan();
    if (!step || !plan || step.planId !== plan.id) return;
    const node = getNode(plan, step.nodeId);
    if (!node) return;
    remoteBanner = {
      senderName: step.senderName || 'Partner',
      moveDepth: node.depth,
      line: node.line,
      completed: Boolean(step.completed),
      at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    render();
  });

  function pickNextCounterpartNode(plan, parentId, preferUnvisited = true) {
    const children = getChildren(plan, parentId);
    if (!children.length) return null;
    const stats = computeRehearsalStats(plan);
    const ranked = children.slice().sort((a, b) => {
      if (preferUnvisited) {
        const aUnanswered = stats.answeredObjectionIds.has(a.id) ? 0 : 1;
        const bUnanswered = stats.answeredObjectionIds.has(b.id) ? 0 : 1;
        if (aUnanswered !== bUnanswered) return bUnanswered - aUnanswered;
      }
      return scoreObjectionRisk(b) - scoreObjectionRisk(a);
    });
    return ranked[0];
  }

  function startSession(plan, { targetNodeId = null, preferUnvisited = true } = {}) {
    if (!plan) return;
    sessionPlanId = plan.id;
    completed = false;

    if (targetNodeId && plan.nodes[targetNodeId]) {
      const path = getNodePath(plan, targetNodeId);
      historyIds = path.map((n) => n.id);
      const last = path[path.length - 1];
      if (last && last.speaker === 'me' && last.children?.length && autoCounterpart) {
        const nextThem = pickNextCounterpartNode(plan, last.id, preferUnvisited);
        if (nextThem) historyIds.push(nextThem.id);
      }
      store.recordRehearsalVisit(historyIds, null);
      return;
    }

    historyIds = [plan.rootId];
    if (autoCounterpart) {
      const firstObj = pickNextCounterpartNode(plan, plan.rootId, preferUnvisited);
      if (firstObj) historyIds.push(firstObj.id);
    }
    store.recordRehearsalVisit(historyIds, null);
  }

  function ensureSession(plan) {
    if (!plan) return;
    const valid = sessionPlanId === plan.id
      && historyIds.length > 0
      && historyIds.every((id) => Boolean(plan.nodes[id]));
    if (!valid) {
      startSession(plan, { preferUnvisited: true });
    }
  }

  function advanceWithChoice(plan, choiceId) {
    const chosen = getNode(plan, choiceId);
    if (!chosen) return;

    historyIds.push(chosen.id);

    let finishedLeafId = null;
    const nextChildren = getChildren(plan, chosen.id);

    if (chosen.speaker === 'me') {
      if (nextChildren.length === 0) {
        completed = true;
        finishedLeafId = chosen.id;
      } else if (autoCounterpart) {
        const counterpartReply = pickNextCounterpartNode(plan, chosen.id, true);
        if (counterpartReply) {
          historyIds.push(counterpartReply.id);
          if (!counterpartReply.children?.length) {
            completed = true;
            finishedLeafId = counterpartReply.id;
          }
        }
      }
    } else if (nextChildren.length === 0) {
      completed = true;
      finishedLeafId = chosen.id;
    }

    store.recordRehearsalVisit(historyIds, finishedLeafId);

    onRehearsalStep?.({
      planId: plan.id,
      nodeId: historyIds[historyIds.length - 1],
      pathIds: [...historyIds],
      completed,
      updatedAt: new Date().toISOString(),
    });

    if (completed) {
      onToast?.('Rehearsal complete! Readiness stats updated.', 'success');
    }
  }

  function switchLastCounterpartBranch(plan, altNodeId) {
    if (historyIds.length < 2) return;
    const lastNode = getNode(plan, historyIds[historyIds.length - 1]);
    if (!lastNode || lastNode.speaker !== 'them') return;
    if (!plan.nodes[altNodeId]) return;
    historyIds[historyIds.length - 1] = altNodeId;
    completed = false;
    store.recordRehearsalVisit(historyIds, null);
  }

  function render() {
    const plan = store.getActivePlan();
    if (!plan) {
      rootEl.innerHTML = `
        <div class="card">
          <div class="card-body">
            <h2 class="section-title">No Active Plan to Rehearse</h2>
            <p class="muted">Create a plan in Setup first to practice your moves and track readiness.</p>
            <button type="button" class="btn btn-primary" data-app-action="new-plan" style="margin-top:0.75rem;">Go to Setup</button>
          </div>
        </div>
      `;
      return;
    }

    ensureSession(plan);
    const stats = computeRehearsalStats(plan);
    const transcript = historyIds.map((id) => getNode(plan, id)).filter(Boolean);
    const lastNode = transcript[transcript.length - 1];
    const nextChoices = (!completed && lastNode)
      ? getChildren(plan, lastNode.id).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a))
      : [];

    // Sibling objections if last node is 'them' so user can pivot counterpart branch
    let altCounterpartOptions = [];
    if (!completed && lastNode && lastNode.speaker === 'them' && lastNode.parentId) {
      altCounterpartOptions = getChildren(plan, lastNode.parentId).filter((n) => n.id !== lastNode.id);
    }

    const usedTactics = [...new Set(
      transcript.filter((n) => n.speaker === 'me').map((n) => getTacticById(n.tacticId).name),
    )];

    rootEl.innerHTML = `
      <div class="rehearse-stage">
        <div class="stat-grid" aria-label="Rehearsal readiness statistics">
          <div class="stat-card">
            <div class="stat-value">${stats.readinessScore}%</div>
            <div class="stat-label">Readiness Score (likelihood-weighted)</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${stats.completedLeaves} / ${stats.totalLeaves}</div>
            <div class="stat-label">Paths Completed (${stats.leafCoveragePct}% coverage)</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${stats.practicedObjections} / ${stats.totalObjections}</div>
            <div class="stat-label">Objections Practiced (${stats.objectionCoveragePct}%)</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${stats.sessions}</div>
            <div class="stat-label">Completed Runs</div>
          </div>
        </div>

        ${completed ? `<section class="card" aria-label="Readiness Summary">
          <div class="card-body">
            <h2 class="section-title" style="margin:0 0 0.35rem;">Readiness Summary</h2>
            <p style="margin:0;">${stats.completedLeaves} of ${stats.totalLeaves} paths completed (${stats.leafCoveragePct}% coverage); ${stats.practicedObjections} of ${stats.totalObjections} objections practiced (${stats.objectionCoveragePct}% objection coverage).</p>
            <p style="margin:0.3rem 0 0;">Risk review: ${stats.riskiestUnanswered
              ? `unrehearsed high-priority objection — ${escapeHtml(stats.riskiestUnanswered.line)} (${escapeHtml(RISK_LABELS[stats.riskiestUnanswered.risk])} risk)`
              : 'all objections rehearsed; review the highest-risk objection below.'}</p>
          </div>
        </section>` : ''}

        ${stats.riskiestUnanswered ? `
          <div class="card risk-callout-card" aria-label="Riskiest unanswered objection">
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.55rem;">
              <div class="tree-node-meta">
                <span class="badge risk-high">Riskiest Unanswered Objection</span>
                <span class="badge">Move ${stats.riskiestUnanswered.depth}</span>
                <span class="badge likelihood-${escapeHtml(stats.riskiestUnanswered.likelihood)}">
                  ${escapeHtml(LIKELIHOOD_LABELS[stats.riskiestUnanswered.likelihood])}
                </span>
                <span class="badge risk-${escapeHtml(stats.riskiestUnanswered.risk)}">
                  ${escapeHtml(RISK_LABELS[stats.riskiestUnanswered.risk])}
                </span>
              </div>
              <p style="margin:0; font-weight:600; font-size:0.95rem;">${escapeHtml(stats.riskiestUnanswered.line)}</p>
              <p class="muted" style="font-size:0.82rem;">${escapeHtml(stats.riskiestUnanswered.reason)}</p>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" id="practice-riskiest-btn" data-target-node="${escapeHtml(stats.riskiestUnanswered.id)}">
                  Practice This Objection
                </button>
                <button type="button" class="btn btn-secondary btn-sm" id="inspect-riskiest-btn" data-jump-node="${escapeHtml(stats.riskiestUnanswered.id)}">
                  Edit in Tree
                </button>
              </div>
            </div>
          </div>
        ` : `
          <div class="card" style="border-color:var(--me-border); background:var(--me-bg);">
            <div class="card-body">
              <strong style="color:var(--me-ink);">All ${stats.totalObjections} counterpart objections have been practiced!</strong>
              ${stats.highestRiskOverall ? `
                <p class="muted" style="margin-top:0.25rem; color:var(--me-ink);">
                  Highest-risk objection to keep sharp: ${escapeHtml(stats.highestRiskOverall.line)}
                </p>
              ` : ''}
            </div>
          </div>
        `}

        ${remoteBanner ? `
          <div class="card" style="border-color:var(--tactic-border); background:var(--tactic-bg);">
            <div class="card-body" style="padding:0.75rem 1rem; display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
              <span style="font-size:0.85rem; color:var(--tactic-ink);">
                <strong>Live Partner Sync (${escapeHtml(remoteBanner.at)}):</strong>
                ${escapeHtml(remoteBanner.senderName)} rehearsed Move ${remoteBanner.moveDepth}${remoteBanner.completed ? ' and completed a run!' : '.'}
              </span>
              <button type="button" class="btn btn-ghost btn-sm" id="dismiss-remote-banner">Dismiss</button>
            </div>
          </div>
        ` : ''}

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title" style="margin:0;">Live Rehearsal — ${escapeHtml(plan.setup.title)}</h2>
              <p class="muted" style="font-size:0.82rem;">Goal: ${escapeHtml(plan.setup.goal)}</p>
            </div>
            <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
              <label style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.8rem; cursor:pointer;">
                <input type="checkbox" id="toggle-auto-counterpart" ${autoCounterpart ? 'checked' : ''}>
                Auto-play counterpart
              </label>
              <button type="button" class="btn btn-secondary btn-sm" id="rehearse-restart-btn">Restart Run</button>
              <button type="button" class="btn btn-ghost btn-sm" id="rehearse-reset-stats-btn">Reset Stats</button>
            </div>
          </div>

          <div class="card-body" style="display:flex; flex-direction:column; gap:1rem;">
            <div class="rehearse-dialogue" aria-label="Rehearsal dialogue transcript">
              ${transcript.map((node) => {
                const isMe = node.speaker === 'me';
                const tactic = getTacticById(node.tacticId);
                return `
                  <div class="dialogue-bubble ${isMe ? 'bubble-me' : 'bubble-them'}">
                    <div class="tree-node-meta" style="margin-bottom:0.3rem;">
                      <span class="badge">Move ${node.depth}</span>
                      <span class="badge speaker-badge ${isMe ? 'speaker-me' : 'speaker-them'}">
                        ${isMe ? 'You' : escapeHtml(plan.setup.counterpart || 'Counterpart')}
                      </span>
                      ${isMe ? `<span class="badge tactic-tag">${escapeHtml(tactic.name)}</span>` : `
                        <span class="badge likelihood-${escapeHtml(node.likelihood)}">${escapeHtml(LIKELIHOOD_LABELS[node.likelihood])}</span>
                      `}
                    </div>
                    <p style="margin:0 0 0.25rem; font-weight:600; font-size:0.93rem;">${escapeHtml(node.line)}</p>
                    ${node.reason ? `<p class="muted" style="font-size:0.8rem;">${escapeHtml(node.reason)}</p>` : ''}
                  </div>
                `;
              }).join('')}
            </div>

            ${altCounterpartOptions.length > 0 ? `
              <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-size:0.8rem; color:var(--ink-secondary);">
                <span>Try alternate counterpart pushback:</span>
                ${altCounterpartOptions.map((alt) => `
                  <button type="button" class="btn btn-ghost btn-sm" data-switch-counterpart="${escapeHtml(alt.id)}">
                    Switch to “${escapeHtml(alt.line.slice(0, 44))}…”
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${completed ? `
              <div class="rehearse-complete-box" role="status">
                <div class="tree-node-meta" style="margin-bottom:0.4rem;">
                  <span class="badge speaker-badge speaker-me">Rehearsal Complete</span>
                  <span class="badge">Readiness: ${stats.readinessScore}%</span>
                  <span class="badge">Coverage: ${stats.leafCoveragePct}%</span>
                </div>
                <h3 style="margin:0 0 0.35rem; font-size:1.05rem;">5-Move Path Completed</h3>
                <p class="muted" style="margin-bottom:0.65rem;">
                  Tactics practiced in this run: <strong>${escapeHtml(usedTactics.join(', ') || 'Core alignment')}</strong>.
                </p>
                <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-primary" id="rehearse-next-unvisited-btn">
                    Practice Next Unvisited Branch
                  </button>
                  <button type="button" class="btn btn-secondary" data-app-action="show-tree">
                    Inspect Move Tree
                  </button>
                </div>
              </div>
            ` : nextChoices.length > 0 ? `
              <div>
                <h3 style="margin:0 0 0.6rem; font-size:0.95rem;">
                  ${nextChoices[0].speaker === 'me'
                    ? `Choose Your Move ${nextChoices[0].depth} Response:`
                    : `Select Counterpart’s Move ${nextChoices[0].depth} Reaction:`}
                </h3>
                <div class="rehearse-choices">
                  ${nextChoices.map((choice) => {
                    const isMe = choice.speaker === 'me';
                    const tactic = getTacticById(choice.tacticId);
                    const visited = stats.visitedSet.has(choice.id);
                    return `
                      <button type="button" class="choice-card" data-rehearse-choice="${escapeHtml(choice.id)}">
                        <div class="tree-node-meta">
                          <span class="badge">Move ${choice.depth}</span>
                          <span class="badge ${isMe ? 'tactic-tag' : `risk-${escapeHtml(choice.risk)}`}">
                            ${isMe ? escapeHtml(tactic.name) : escapeHtml(RISK_LABELS[choice.risk])}
                          </span>
                          <span class="badge likelihood-${escapeHtml(choice.likelihood)}">
                            ${escapeHtml(LIKELIHOOD_LABELS[choice.likelihood])}
                          </span>
                          ${visited ? '<span class="badge">Practiced</span>' : '<span class="badge speaker-badge speaker-me">New Path</span>'}
                        </div>
                        <p style="margin:0.25rem 0 0.2rem; font-weight:600; font-size:0.92rem;">${escapeHtml(choice.line)}</p>
                        <p class="muted" style="font-size:0.8rem;">${escapeHtml(choice.reason)}</p>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : `
              <div class="rehearse-complete-box">
                <p class="muted">This branch has no further moves. Restart to explore another path.</p>
                <button type="button" class="btn btn-primary btn-sm" id="rehearse-restart-inline">Restart Run</button>
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    bindEvents(plan);
  }

  function bindEvents(plan) {
    rootEl.querySelectorAll('[data-rehearse-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        advanceWithChoice(plan, btn.dataset.rehearseChoice);
      });
    });

    rootEl.querySelectorAll('[data-switch-counterpart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchLastCounterpartBranch(plan, btn.dataset.switchCounterpart);
      });
    });

    rootEl.querySelector('#toggle-auto-counterpart')?.addEventListener('change', (e) => {
      autoCounterpart = e.target.checked;
      startSession(plan, { preferUnvisited: true });
    });

    const restartHandler = () => {
      startSession(plan, { preferUnvisited: true });
    };
    rootEl.querySelector('#rehearse-restart-btn')?.addEventListener('click', restartHandler);
    rootEl.querySelector('#rehearse-next-unvisited-btn')?.addEventListener('click', restartHandler);
    rootEl.querySelector('#rehearse-restart-inline')?.addEventListener('click', restartHandler);

    rootEl.querySelector('#rehearse-reset-stats-btn')?.addEventListener('click', () => {
      store.resetRehearsalHistory();
      startSession(plan, { preferUnvisited: true });
      onToast?.('Rehearsal history cleared for this plan.', 'info');
    });

    rootEl.querySelector('#practice-riskiest-btn')?.addEventListener('click', (e) => {
      const targetId = e.currentTarget.dataset.targetNode;
      startSession(plan, { targetNodeId: targetId, preferUnvisited: true });
    });

    rootEl.querySelector('#inspect-riskiest-btn')?.addEventListener('click', (e) => {
      const targetId = e.currentTarget.dataset.jumpNode;
      if (targetId) onJumpToNode?.(targetId);
    });

    rootEl.querySelector('#dismiss-remote-banner')?.addEventListener('click', () => {
      remoteBanner = null;
      render();
    });
  }

  return { render };
}
