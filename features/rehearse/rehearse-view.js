import { getTacticById } from '../../shared/tactics.js';
import { escapeHtml, LIKELIHOOD_LABELS, RISK_LABELS, scoreNodePriority, scoreObjectionRisk } from '../../shared/tree-utils.js';

const childrenOf = (plan, node) => (node?.childIds || node?.children || []).map((id) => plan.nodes?.[id]).filter(Boolean);
const riskOf = (node) => node?.riskLevel || node?.risk || 'medium';

export function initRehearseView({ rootEl, store, onJumpToNode, onRehearsalStep, onToast }) {
  let planId = null;
  let pathIds = [];
  let autoCounterpart = true;
  let showHints = true;
  let complete = false;

  function getStats(plan) {
    const nodes = Object.values(plan?.nodes || {});
    const visited = new Set(nodes.filter((n) => (n.rehearsedCount || 0) > 0).map((n) => n.id));
    const objections = nodes.filter((n) => n.speaker === 'them');
    const unanswered = objections.filter((n) => !childrenOf(plan, n).some((c) => visited.has(c.id)))
      .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a));
    const leaves = nodes.filter((n) => !childrenOf(plan, n).length);
    const completeLeaves = leaves.filter((n) => (n.rehearsedCount || 0) > 0).length;
    const visitedNodes = visited.size;
    const coverage = nodes.length ? Math.round(visitedNodes / nodes.length * 100) : 0;
    return { totalNodes: nodes.length, visitedNodes, totalObjections: objections.length,
      practicedObjections: objections.length - unanswered.length, objectionCoveragePct: objections.length ? Math.round((objections.length - unanswered.length) / objections.length * 100) : 0,
      totalLeaves: leaves.length, completedLeaves: completeLeaves, readinessScore: coverage,
      riskiestUnanswered: unanswered[0] || null, highestRiskOverall: objections.sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a))[0] || null };
  }
  function pickCounterpart(plan, parent, preferFresh = true) {
    const stats = getStats(plan);
    const unrehearsed = Object.values(plan.nodes || {}).filter((n) => (n.rehearsedCount || 0) === 0 && n.id !== plan.rootId)
      .sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a)).slice(0, 4);
    return childrenOf(plan, parent).sort((a, b) => {
      const fresh = preferFresh ? Number((b.rehearsedCount || 0) === 0) - Number((a.rehearsedCount || 0) === 0) : 0;
      return fresh || scoreObjectionRisk(b) - scoreObjectionRisk(a);
    })[0] || null;
  }
  function visit(ids) { ids.forEach((id) => store.recordRehearsalVisit(id)); }
  function begin(targetId = null) {
    const plan = store.getActivePlan();
    if (!plan) return;
    planId = plan.id;
    complete = false;
    if (targetId && plan.nodes[targetId]) {
      const chain = [];
      let n = plan.nodes[targetId];
      while (n) { chain.unshift(n); n = n.parentId ? plan.nodes[n.parentId] : null; }
      pathIds = chain.map((x) => x.id);
      const last = chain.at(-1);
      if (autoCounterpart && last?.speaker === 'me') {
        const reply = pickCounterpart(plan, last);
        if (reply) pathIds.push(reply.id);
      }
    } else {
      pathIds = [plan.rootId];
      const reply = autoCounterpart ? pickCounterpart(plan, plan.nodes[plan.rootId]) : null;
      if (reply) pathIds.push(reply.id);
    }
    visit(pathIds);
  }
  function currentPlan() { return store.getActivePlan(); }
  function ensure(plan) {
    if (!plan) return;
    if (planId !== plan.id || !pathIds.length || pathIds.some((id) => !plan.nodes[id])) begin();
  }
  function choose(nodeId) {
    const plan = currentPlan();
    const chosen = plan?.nodes?.[nodeId];
    if (!chosen) return;
    pathIds.push(chosen.id);
    const children = childrenOf(plan, chosen);
    if (!children.length) complete = true;
    else if (autoCounterpart && chosen.speaker === 'me') {
      const reply = pickCounterpart(plan, chosen);
      if (reply) { pathIds.push(reply.id); if (!childrenOf(plan, reply).length) complete = true; }
    }
    visit(pathIds.slice(- (chosen.speaker === 'me' && autoCounterpart ? 2 : 1)));
    const tail = pathIds.at(-1);
    onRehearsalStep?.({ planId: plan.id, nodeId: tail, pathIds: [...pathIds], completed: complete, updatedAt: new Date().toISOString() });
    render();
    if (complete) onToast?.('Rehearsal complete. Readiness summary updated.', 'success');
  }
  function render() {
    const plan = currentPlan();
    if (!plan) {
      rootEl.innerHTML = '<div class="card"><div class="card-body"><h2 class="section-title">No plan to rehearse</h2><p class="muted">Create a plan in Setup to begin practicing.</p></div></div>';
      return;
    }
    ensure(plan);
    const stats = getStats(plan);
    const transcript = pathIds.map((id) => plan.nodes[id]).filter(Boolean);
    const current = transcript.at(-1);
    const choices = !complete && current ? childrenOf(plan, current).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a)) : [];
    const alternates = !complete && current?.speaker === 'them' && current.parentId
      ? childrenOf(plan, plan.nodes[current.parentId]).filter((n) => n.id !== current.id) : [];
    const unanswered = stats.riskiestUnanswered || stats.highestRiskOverall || null;
    rootEl.innerHTML = `
      <div class="rehearse-stage">
        <div class="stat-grid" aria-label="Readiness statistics">
          <div class="stat-card"><div class="stat-value">${stats.readinessScore ?? stats.readinessPct ?? 0}%</div><div class="stat-label">Readiness</div></div>
          <div class="stat-card"><div class="stat-value">${stats.visitedNodes || 0} / ${stats.totalNodes || 0}</div><div class="stat-label">Moves rehearsed</div></div>
          <div class="stat-card"><div class="stat-value">${stats.practicedObjections || 0} / ${stats.totalObjections || 0}</div><div class="stat-label">Objections answered</div></div>
        </div>
        ${complete ? `<section class="card" aria-label="Readiness Summary"><div class="card-body"><h2 class="section-title">Readiness Summary</h2><p>${stats.readinessScore ?? stats.readinessPct ?? 0}% move coverage · ${stats.objectionCoveragePct ?? 0}% objection coverage · ${stats.completedLeaves || 0}/${stats.totalLeaves || 0} end branches completed.</p><p><strong>Unrehearsed shortcuts:</strong> ${stats.totalNodes - (stats.visitedNodes || 0)} moves remain. ${stats.riskiestUnanswered ? `Riskiest unanswered objection: ${escapeHtml(stats.riskiestUnanswered.line)} (${escapeHtml(RISK_LABELS[riskOf(stats.riskiestUnanswered)] || riskOf(stats.riskiestUnanswered))}).` : 'No unanswered objections remain.'}</p>${unrehearsed.length ? `<div class="rehearse-choices" aria-label="Unrehearsed branch shortcuts">${unrehearsed.map((n) => `<button class="btn btn-ghost btn-sm" type="button" data-practice-node="${escapeHtml(n.id)}">Move ${n.depth}: ${escapeHtml(n.label || n.line.slice(0, 48))}</button>`).join('')}</div>` : ''}<div class="rehearse-choices"><button class="btn btn-primary" id="practice-risk" type="button" ${unanswered ? '' : 'disabled'}>Practice riskiest objection</button><button class="btn btn-secondary" id="restart-run" type="button">Practice another path</button></div></div></section>` : ''}
        <section class="card"><div class="card-header"><div><h2 class="section-title" style="margin:0">Live Rehearsal · ${escapeHtml(plan.setup?.title || 'Conversation')}</h2><p class="muted">Move ${current?.depth ?? 0} of 5 · ${escapeHtml(plan.setup?.goal || '')}</p></div><div class="rehearse-controls"><label><input id="auto-counterpart" type="checkbox" ${autoCounterpart ? 'checked' : ''}> Auto-play counterpart</label><label><input id="show-hints" type="checkbox" ${showHints ? 'checked' : ''}> Show hints</label><button class="btn btn-secondary btn-sm" id="restart-run" type="button">Restart</button><button class="btn btn-ghost btn-sm" id="reset-visits" type="button">Reset stats</button></div></div>
          <div class="card-body"><div class="rehearse-dialogue" aria-label="Conversation so far">${transcript.map((n) => { const me = n.speaker === 'me'; const tactic = getTacticById(n.tacticId); return `<article class="dialogue-bubble ${me ? 'bubble-me' : 'bubble-them'}"><div class="tree-node-meta"><span class="badge">Move ${n.depth}</span><span class="badge">${me ? 'You' : escapeHtml(plan.setup?.counterpart || 'Counterpart')}</span>${me ? `<span class="badge tactic-tag">${escapeHtml(tactic.name)}</span>` : ''}</div><p><strong>${escapeHtml(n.line)}</strong></p>${showHints && n.reason ? `<p class="muted">${escapeHtml(n.reason)}</p>` : ''}</article>`; }).join('')}</div>
            ${alternates.length ? `<div class="rehearse-choices"><strong>Try another counterpart response:</strong>${alternates.map((n) => `<button class="choice-card" type="button" data-alternate="${escapeHtml(n.id)}">${escapeHtml(n.line)}</button>`).join('')}</div>` : ''}
            ${choices.length ? `<h3>${choices[0].speaker === 'me' ? 'Choose your next move' : 'Choose the counterpart response'}</h3><div class="rehearse-choices">${choices.map((n) => { const tactic = getTacticById(n.tacticId); const practiced = (n.rehearsedCount || 0) > 0; return `<button type="button" class="choice-card" data-choice="${escapeHtml(n.id)}"><div class="tree-node-meta"><span class="badge">Move ${n.depth}</span><span class="badge">${n.speaker === 'me' ? escapeHtml(tactic.name) : escapeHtml(RISK_LABELS[riskOf(n)] || riskOf(n))}</span><span class="badge">${practiced ? 'Practiced' : 'New branch'}</span></div><p><strong>${escapeHtml(n.line)}</strong></p>${showHints ? `<p class="muted">${escapeHtml(n.reason || '')}</p>` : ''}</button>`; }).join('')}</div>` : complete ? '<p class="rehearse-complete-box" role="status">This practice path is complete. Use the summary to choose another branch.</p>' : '<p class="muted">This branch has no further moves. Restart to explore another path.</p>'}
          </div></section>
      </div>`;
    rootEl.querySelectorAll('[data-choice]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.choice)));
    rootEl.querySelectorAll('[data-alternate]').forEach((b) => b.addEventListener('click', () => { const ix = pathIds.lastIndexOf(current.id); if (ix >= 0) pathIds = [...pathIds.slice(0, ix), b.dataset.alternate]; complete = false; visit([b.dataset.alternate]); render(); }));
    rootEl.querySelectorAll('#restart-run').forEach((b) => b.addEventListener('click', () => { begin(); render(); }));
    rootEl.querySelector('#practice-risk')?.addEventListener('click', () => { if (unanswered) { begin(unanswered.id); render(); } });
    rootEl.querySelectorAll('[data-practice-node]').forEach((b) => b.addEventListener('click', () => { begin(b.dataset.practiceNode); render(); }));
    rootEl.querySelector('#auto-counterpart')?.addEventListener('change', (e) => { autoCounterpart = e.target.checked; begin(); render(); });
    rootEl.querySelector('#show-hints')?.addEventListener('change', (e) => { showHints = e.target.checked; render(); });
    rootEl.querySelector('#reset-visits')?.addEventListener('click', () => { store.resetRehearsalCounts?.(); begin(); render(); onToast?.('Rehearsal history cleared.', 'info'); });
  }
  return { render };
}
