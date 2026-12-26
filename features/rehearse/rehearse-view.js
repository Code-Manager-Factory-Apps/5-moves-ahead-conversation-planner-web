import { getTacticById } from '../../shared/tactics.js';
import { escapeHtml, RISK_LABELS, scoreNodePriority, scoreObjectionRisk } from '../../shared/tree-utils.js';

const childrenOf = (plan, node) => (node?.childIds || node?.children || []).map((id) => plan.nodes?.[id]).filter(Boolean);
const riskOf = (node) => node?.riskLevel || node?.risk || 'medium';

export function initRehearseView({ rootEl, store, onJumpToNode, onRehearsalStep, onToast }) {
  let planId = null;
  let pathIds = [];
  let autoCounterpart = true;
  let showHints = true;
  let complete = false;
  let remoteSyncStatus = '';

  function getStats(plan) {
    const nodes = Object.values(plan?.nodes || {});
    const visited = new Set(nodes.filter((n) => (n.rehearsedCount || 0) > 0).map((n) => n.id));
    // Only counterpart nodes that have response children are answerable objections;
    // terminal counterpart outcomes (leaves) are tracked under leaves / completedLeaves.
    const objections = nodes.filter((n) => n.speaker === 'them' && childrenOf(plan, n).length > 0);
    const unanswered = objections
      .filter((n) => !childrenOf(plan, n).some((c) => visited.has(c.id)))
      .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a));
    const leaves = nodes.filter((n) => !childrenOf(plan, n).length);
    const completeLeaves = leaves.filter((n) => (n.rehearsedCount || 0) > 0).length;
    const visitedNodes = visited.size;
    const coverage = nodes.length ? Math.round((visitedNodes / nodes.length) * 100) : 0;
    const sortedObjections = [...objections].sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a));
    return {
      totalNodes: nodes.length,
      visitedNodes,
      totalObjections: objections.length,
      practicedObjections: objections.length - unanswered.length,
      objectionCoveragePct: objections.length
        ? Math.round(((objections.length - unanswered.length) / objections.length) * 100)
        : 100,
      totalLeaves: leaves.length,
      completedLeaves: completeLeaves,
      readinessScore: coverage,
      riskiestUnanswered: unanswered[0] || null,
      highestRiskOverall: sortedObjections[0] || null,
    };
  }

  function pickCounterpart(plan, parent, preferFresh = true) {
    return childrenOf(plan, parent).sort((a, b) => {
      const fresh = preferFresh
        ? Number((b.rehearsedCount || 0) === 0) - Number((a.rehearsedCount || 0) === 0)
        : 0;
      return fresh || scoreObjectionRisk(b) - scoreObjectionRisk(a);
    })[0] || null;
  }

  function visit(ids) {
    ids.forEach((id) => store.recordRehearsalVisit(id));
  }

  function begin(targetId = null) {
    const plan = store.getActivePlan();
    if (!plan) return;
    planId = plan.id;
    complete = false;
    remoteSyncStatus = '';
    if (targetId && plan.nodes[targetId]) {
      const chain = [];
      let n = plan.nodes[targetId];
      const seen = new Set();
      while (n && !seen.has(n.id)) {
        seen.add(n.id);
        chain.unshift(n);
        n = n.parentId ? plan.nodes[n.parentId] : null;
      }
      pathIds = chain.map((x) => x.id);
      const last = chain.at(-1);
      if (last && !childrenOf(plan, last).length) {
        complete = true;
      } else if (autoCounterpart && last?.speaker === 'me') {
        const reply = pickCounterpart(plan, last);
        if (reply) {
          pathIds.push(reply.id);
          if (!childrenOf(plan, reply).length) complete = true;
        }
      }
    } else {
      pathIds = [plan.rootId];
      const root = plan.nodes[plan.rootId];
      if (root && !childrenOf(plan, root).length) {
        complete = true;
      } else if (autoCounterpart && root) {
        const reply = pickCounterpart(plan, root);
        if (reply) {
          pathIds.push(reply.id);
          if (!childrenOf(plan, reply).length) complete = true;
        }
      }
    }
    visit(pathIds);
  }

  function currentPlan() {
    return store.getActivePlan();
  }

  function ensure(plan) {
    if (!plan) return;
    if (planId !== plan.id || !pathIds.length || pathIds.some((id) => !plan.nodes[id])) {
      begin();
    }
  }

  function choose(nodeId) {
    const plan = currentPlan();
    const chosen = plan?.nodes?.[nodeId];
    if (!chosen) return;
    remoteSyncStatus = '';
    pathIds.push(chosen.id);
    const newlyVisited = [chosen.id];
    const children = childrenOf(plan, chosen);
    if (!children.length) {
      complete = true;
    } else if (autoCounterpart && chosen.speaker === 'me') {
      const reply = pickCounterpart(plan, chosen);
      if (reply) {
        pathIds.push(reply.id);
        newlyVisited.push(reply.id);
        if (!childrenOf(plan, reply).length) complete = true;
      }
    }
    visit(newlyVisited);
    const tail = pathIds.at(-1);
    onRehearsalStep?.({
      planId: plan.id,
      sourcePlanId: plan.ownership?.sourcePlanId || plan.id,
      nodeId: tail,
      pathIds: [...pathIds],
      completed: complete,
      updatedAt: new Date().toISOString(),
    });
    render();
    if (complete) onToast?.('Rehearsal complete. Readiness summary updated.', 'success');
  }

  function handleRemoteRehearsal(event) {
    const step = event?.detail;
    if (!step || !Array.isArray(step.pathIds) || step.pathIds.length === 0) return;

    const plan = currentPlan();
    if (!plan) return;

    const matchesActive = step.planId === plan.id
      || (step.sourcePlanId && (step.sourcePlanId === plan.id || step.sourcePlanId === plan.ownership?.sourcePlanId))
      || (plan.ownership?.sourcePlanId && step.planId === plan.ownership.sourcePlanId);

    if (!matchesActive) return;

    const validPath = step.pathIds.filter((id) => Boolean(plan.nodes?.[id]));
    if (validPath.length === 0) return;

    const prevSet = new Set(pathIds);
    planId = plan.id;
    pathIds = validPath;
    const tail = plan.nodes[validPath.at(-1)];
    complete = Boolean(step.completed) || (tail ? childrenOf(plan, tail).length === 0 : false);
    remoteSyncStatus = `Live sync from ${step.peerName || 'teammate'}`;

    const unseen = validPath.filter((id) => !prevSet.has(id));
    if (unseen.length > 0) {
      visit(unseen);
    }
    render();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('planner:remote-rehearsal', handleRemoteRehearsal);
  }

  function render() {
    const plan = currentPlan();
    if (!plan) {
      rootEl.innerHTML = '<div class="card"><div class="card-body"><h2 class="section-title">No plan to rehearse</h2><p class="muted">Create a plan in Setup to begin practicing.</p></div></div>';
      return;
    }
    ensure(plan);
    const stats = getStats(plan);
    const unrehearsed = Object.values(plan.nodes || {})
      .filter((n) => (n.rehearsedCount || 0) === 0 && n.id !== plan.rootId)
      .sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a))
      .slice(0, 4);
    const transcript = pathIds.map((id) => plan.nodes[id]).filter(Boolean);
    const current = transcript.at(-1);
    const choices = !complete && current
      ? childrenOf(plan, current).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a))
      : [];
    const alternates = !complete && current?.speaker === 'them' && current.parentId
      ? childrenOf(plan, plan.nodes[current.parentId]).filter((n) => n.id !== current.id)
      : [];
    const unanswered = stats.riskiestUnanswered || stats.highestRiskOverall || null;

    rootEl.innerHTML = `
      <div class="rehearse-stage">
        <div class="stat-grid" aria-label="Readiness statistics">
          <div class="stat-card"><div class="stat-value">${stats.readinessScore}%</div><div class="stat-label">Readiness</div></div>
          <div class="stat-card"><div class="stat-value">${stats.visitedNodes} / ${stats.totalNodes}</div><div class="stat-label">Moves rehearsed</div></div>
          <div class="stat-card"><div class="stat-value">${stats.practicedObjections} / ${stats.totalObjections}</div><div class="stat-label">Objections answered</div></div>
        </div>
        ${remoteSyncStatus ? `<div class="status-banner" role="status">${escapeHtml(remoteSyncStatus)}</div>` : ''}
        ${complete ? `
          <section class="card" aria-label="Readiness Summary">
            <div class="card-body">
              <h2 class="section-title">Readiness Summary</h2>
              <p>${stats.readinessScore}% move coverage · ${stats.objectionCoveragePct}% objection coverage · ${stats.completedLeaves}/${stats.totalLeaves} end branches completed.</p>
              <p>Practice path reached Move ${current?.depth || 0} with ${pathIds.length} moves rehearsed.</p>
              <p><strong>Unrehearsed shortcuts:</strong> ${stats.totalNodes - stats.visitedNodes} moves remain. ${stats.riskiestUnanswered ? `Riskiest unanswered objection: ${escapeHtml(stats.riskiestUnanswered.line)} (${escapeHtml(RISK_LABELS[riskOf(stats.riskiestUnanswered)] || riskOf(stats.riskiestUnanswered))}).` : 'All answerable objections have been practiced.'}</p>
              ${unrehearsed.length ? `
                <div class="rehearse-choices" aria-label="Unrehearsed branch shortcuts" style="margin-bottom:0.75rem;">
                  ${unrehearsed.map((n) => `<button class="btn btn-ghost btn-sm" type="button" data-practice-node="${escapeHtml(n.id)}">Move ${n.depth}: ${escapeHtml(n.label || n.line.slice(0, 48))}</button>`).join('')}
                </div>
              ` : ''}
              <div class="rehearse-choices" style="display:flex; flex-wrap:wrap; gap:0.5rem;">
                <button class="btn btn-primary" id="practice-risk" type="button" ${unanswered ? '' : 'disabled'}>Practice riskiest objection</button>
                <button class="btn btn-secondary" data-restart-run type="button">Practice another path</button>
                ${stats.riskiestUnanswered ? `<button class="btn btn-ghost" data-jump-tree="${escapeHtml(stats.riskiestUnanswered.id)}" type="button">Edit in Move Tree</button>` : ''}
              </div>
            </div>
          </section>
        ` : ''}
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title" style="margin:0">Live Rehearsal · ${escapeHtml(plan.setup?.title || 'Conversation')}</h2>
              <p class="muted">Move ${current?.depth ?? 0} of 5 · ${escapeHtml(plan.setup?.goal || '')}</p>
            </div>
            <div class="rehearse-controls" style="display:flex; flex-wrap:wrap; align-items:center; gap:0.65rem;">
              <label style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.84rem;"><input id="auto-counterpart" type="checkbox" ${autoCounterpart ? 'checked' : ''}> Auto-play counterpart</label>
              <label style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.84rem;"><input id="show-hints" type="checkbox" ${showHints ? 'checked' : ''}> Show hints</label>
              <button class="btn btn-secondary btn-sm" id="restart-run" data-restart-run type="button">Restart</button>
              <button class="btn btn-ghost btn-sm" id="reset-visits" type="button">Reset stats</button>
            </div>
          </div>
          <div class="card-body">
            <div class="rehearse-dialogue" aria-label="Conversation so far">
              ${transcript.map((n) => {
                const me = n.speaker === 'me';
                const tactic = getTacticById(n.tacticId);
                return `
                  <article class="dialogue-bubble ${me ? 'bubble-me' : 'bubble-them'}">
                    <div class="tree-node-meta">
                      <span class="badge">Move ${n.depth}</span>
                      <span class="badge">${me ? 'You' : escapeHtml(plan.setup?.counterpart || 'Counterpart')}</span>
                      ${me ? `<span class="badge tactic-tag">${escapeHtml(tactic.name)}</span>` : ''}
                    </div>
                    <p><strong>${escapeHtml(n.line)}</strong></p>
                    ${showHints && n.reason ? `<p class="muted">${escapeHtml(n.reason)}</p>` : ''}
                  </article>
                `;
              }).join('')}
            </div>
            ${choices.length ? `
              <h3 style="margin-top:1rem;">${choices[0].speaker === 'me' ? 'Choose your next move' : 'Choose the counterpart response'}</h3>
              <div class="rehearse-choices">
                ${choices.map((n) => {
                  const tactic = getTacticById(n.tacticId);
                  const practiced = (n.rehearsedCount || 0) > 0;
                  return `
                    <button type="button" class="choice-card" data-choice="${escapeHtml(n.id)}">
                      <div class="tree-node-meta">
                        <span class="badge">Move ${n.depth}</span>
                        <span class="badge">${n.speaker === 'me' ? escapeHtml(tactic.name) : escapeHtml(RISK_LABELS[riskOf(n)] || riskOf(n))}</span>
                        <span class="badge">${practiced ? 'Practiced' : 'New branch'}</span>
                      </div>
                      <p><strong>${escapeHtml(n.line)}</strong></p>
                      ${showHints ? `<p class="muted">${escapeHtml(n.reason || '')}</p>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            ` : complete
              ? '<p class="rehearse-complete-box" role="status" style="margin-top:1rem;">This practice path is complete. Use the Readiness Summary above to practice another branch.</p>'
              : '<p class="muted" style="margin-top:1rem;">This branch has no further moves. Restart to explore another path.</p>'}
            ${alternates.length ? `
              <div class="rehearse-choices" style="margin-top:0.85rem;">
                <strong>Try another counterpart response:</strong>
                ${alternates.map((n) => `<button class="choice-card" type="button" data-alternate="${escapeHtml(n.id)}">${escapeHtml(n.line)}</button>`).join('')}
              </div>
            ` : ''}
          </div>
        </section>
      </div>
    `;

    rootEl.querySelectorAll('[data-choice]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.choice)));
    rootEl.querySelectorAll('[data-alternate]').forEach((b) => b.addEventListener('click', () => {
      const ix = pathIds.lastIndexOf(current.id);
      if (ix >= 0) pathIds = [...pathIds.slice(0, ix), b.dataset.alternate];
      complete = !childrenOf(plan, plan.nodes[b.dataset.alternate]).length;
      visit([b.dataset.alternate]);
      onRehearsalStep?.({
        planId: plan.id,
        sourcePlanId: plan.ownership?.sourcePlanId || plan.id,
        nodeId: b.dataset.alternate,
        pathIds: [...pathIds],
        completed: complete,
        updatedAt: new Date().toISOString(),
      });
      render();
    }));
    rootEl.querySelectorAll('[data-restart-run]').forEach((b) => b.addEventListener('click', () => { begin(); render(); }));
    rootEl.querySelector('#practice-risk')?.addEventListener('click', () => { if (unanswered) { begin(unanswered.id); render(); } });
    rootEl.querySelectorAll('[data-practice-node]').forEach((b) => b.addEventListener('click', () => { begin(b.dataset.practiceNode); render(); }));
    rootEl.querySelectorAll('[data-jump-tree]').forEach((b) => b.addEventListener('click', () => { onJumpToNode?.(b.dataset.jumpTree); }));
    rootEl.querySelector('#auto-counterpart')?.addEventListener('change', (e) => { autoCounterpart = e.target.checked; begin(); render(); });
    rootEl.querySelector('#show-hints')?.addEventListener('change', (e) => { showHints = e.target.checked; render(); });
    rootEl.querySelector('#reset-visits')?.addEventListener('click', () => {
      store.resetRehearsalCounts?.();
      begin();
      render();
      onToast?.('Rehearsal history cleared.', 'info');
    });
  }

  return { render };
}
