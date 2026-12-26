export const LIKELIHOOD_WEIGHT = {
  likely: 3,
  neutral: 2,
  possible: 2,
  unlikely: 1,
};

export const RISK_WEIGHT = {
  high: 3,
  medium: 2,
  low: 1,
};

export const LIKELIHOOD_LABELS = {
  likely: 'Likely',
  neutral: 'Neutral',
  possible: 'Possible',
  unlikely: 'Unlikely',
};

export const RISK_LABELS = {
  high: 'High Risk',
  medium: 'Medium Risk',
  low: 'Low Risk',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getNode(plan, nodeId) {
  if (!plan || !plan.nodes || !nodeId) return null;
  return plan.nodes[nodeId] || null;
}

function getChildIds(node) {
  if (!node) return [];
  if (Array.isArray(node.childIds)) return node.childIds;
  if (Array.isArray(node.children)) return node.children;
  return [];
}

function getRiskLevel(node) {
  return node?.riskLevel || node?.risk || 'medium';
}

export function getChildren(plan, nodeId) {
  const node = getNode(plan, nodeId);
  return getChildIds(node).map((id) => plan.nodes[id]).filter(Boolean);
}

export function getNodePath(plan, nodeId) {
  const path = [];
  const seen = new Set();
  let cur = getNode(plan, nodeId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = cur.parentId ? getNode(plan, cur.parentId) : null;
  }
  return path;
}

export function getAllNodes(plan) {
  if (!plan || !plan.nodes) return [];
  const result = [];
  const visited = new Set();
  function walk(id) {
    if (!id || visited.has(id)) return;
    const node = plan.nodes[id];
    if (!node) return;
    visited.add(id);
    result.push(node);
    for (const childId of getChildIds(node)) {
      walk(childId);
    }
  }
  walk(plan.rootId);
  return result;
}

export function getLeafIds(plan) {
  return getAllNodes(plan)
    .filter((n) => getChildIds(n).filter((cid) => Boolean(plan.nodes[cid])).length === 0)
    .map((n) => n.id);
}

export function getObjectionNodes(plan) {
  return getAllNodes(plan).filter(
    (n) => n.speaker === 'them' && getChildIds(n).some((cid) => Boolean(plan.nodes[cid])),
  );
}

export function countDescendants(plan, nodeId) {
  const node = getNode(plan, nodeId);
  if (!node) return 0;
  let count = 0;
  const seen = new Set([nodeId]);
  function walk(cur) {
    for (const childId of getChildIds(cur)) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      const child = plan.nodes[childId];
      if (!child) continue;
      count += 1;
      walk(child);
    }
  }
  walk(node);
  return count;
}

export function getMaxDepth(plan) {
  let max = 0;
  for (const node of getAllNodes(plan)) {
    if (node.depth > max) max = node.depth;
  }
  return max;
}

export function scoreNodePriority(node) {
  const lw = LIKELIHOOD_WEIGHT[node?.likelihood] || 2;
  const rw = RISK_WEIGHT[getRiskLevel(node)] || 2;
  return lw * 3 + rw * 2;
}

export function scoreObjectionRisk(node) {
  const lw = LIKELIHOOD_WEIGHT[node?.likelihood] || 2;
  const rw = RISK_WEIGHT[getRiskLevel(node)] || 2;
  const depthBonus = node?.depth === 1 || node?.depth === 2 ? 1.15 : 1;
  return Math.round(lw * rw * 10 * depthBonus);
}

export function getPrimaryPath(plan) {
  const path = [];
  if (!plan || !plan.rootId) return path;
  let current = getNode(plan, plan.rootId);
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current);
    const children = getChildren(plan, current.id);
    if (!children.length) break;
    children.sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a));
    current = children[0];
  }
  return path;
}

export function getTopObjectionBranches(plan, limit = 4) {
  const objections = getObjectionNodes(plan)
    .slice()
    .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a));

  const branches = [];
  for (const obj of objections.slice(0, limit)) {
    const responses = getChildren(plan, obj.id).sort(
      (a, b) => scoreNodePriority(b) - scoreNodePriority(a),
    );
    const bestResponse = responses[0] || null;
    let closingMove = null;
    if (bestResponse) {
      if (bestResponse.depth >= 5 || !getChildIds(bestResponse).length) {
        closingMove = bestResponse;
      } else {
        const followUps = getChildren(plan, bestResponse.id).sort(
          (a, b) => scoreNodePriority(b) - scoreNodePriority(a),
        );
        const topFollowUp = followUps[0];
        if (topFollowUp) {
          const closers = getChildren(plan, topFollowUp.id).sort(
            (a, b) => scoreNodePriority(b) - scoreNodePriority(a),
          );
          closingMove = closers[0] || null;
        }
      }
    }
    branches.push({
      objection: obj,
      bestResponse,
      altResponse: responses[1] || null,
      closingMove,
      riskScore: scoreObjectionRisk(obj),
    });
  }
  return branches;
}

export function computeRehearsalStats(plan) {
  const allNodes = getAllNodes(plan);
  const leafIds = getLeafIds(plan);
  const objections = getObjectionNodes(plan);
  const rehearsal = plan?.rehearsal || { visitedNodeIds: [], completedLeafIds: [], sessions: 0 };

  const visitedSet = new Set(rehearsal.visitedNodeIds || []);
  for (const node of allNodes) {
    if ((Number(node.rehearsedCount) || 0) > 0) visitedSet.add(node.id);
  }
  const completedLeafSet = new Set(
    (rehearsal.completedLeafIds || []).filter((id) => leafIds.includes(id)),
  );
  for (const id of leafIds) {
    if (visitedSet.has(id)) completedLeafSet.add(id);
  }

  // An objection is considered "answered" if the user reached at least one of its 'me' child responses
  const answeredObjectionIds = new Set();
  for (const obj of objections) {
    const childIds = getChildIds(obj);
    const answered = childIds.some((cid) => visitedSet.has(cid));
    if (answered) answeredObjectionIds.add(obj.id);
  }

  // Weighted readiness based on likelihood of leaves & objections covered
  let totalWeight = 0;
  let coveredWeight = 0;
  for (const node of allNodes) {
    const w = LIKELIHOOD_WEIGHT[node.likelihood] || 2;
    totalWeight += w;
    if (visitedSet.has(node.id)) coveredWeight += w;
  }

  const unansweredObjections = objections
    .filter((o) => !answeredObjectionIds.has(o.id))
    .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a));

  const riskiestUnanswered = unansweredObjections[0] || null;
  const highestRiskOverall = objections
    .slice()
    .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a))[0] || null;

  const leafCoveragePct = leafIds.length
    ? Math.round((completedLeafSet.size / leafIds.length) * 100)
    : 0;
  const objectionCoveragePct = objections.length
    ? Math.round((answeredObjectionIds.size / objections.length) * 100)
    : 0;
  const readinessScore = totalWeight
    ? Math.round((coveredWeight / totalWeight) * 100)
    : 0;

  return {
    totalNodes: allNodes.length,
    visitedNodes: allNodes.filter((n) => visitedSet.has(n.id)).length,
    totalLeaves: leafIds.length,
    completedLeaves: completedLeafSet.size,
    leafCoveragePct,
    totalObjections: objections.length,
    practicedObjections: answeredObjectionIds.size,
    objectionCoveragePct,
    readinessScore,
    sessions: rehearsal.sessions || 0,
    riskiestUnanswered,
    highestRiskOverall,
    answeredObjectionIds,
    visitedSet,
    completedLeafSet,
  };
}
