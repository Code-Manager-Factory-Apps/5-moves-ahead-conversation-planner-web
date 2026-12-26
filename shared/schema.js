export const SCHEMA_VERSION = 1;

export const TONES = ['friendly', 'formal', 'informal', 'firm'];
export const STAKES_LEVELS = ['low', 'medium', 'high', 'critical'];
export const LIKELIHOODS = ['likely', 'neutral', 'unlikely'];
export const RISK_LEVELS = ['low', 'medium', 'high'];

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const LIKELIHOOD_SCORE = {
  likely: 3,
  neutral: 2,
  possible: 2,
  unlikely: 1,
};

const RISK_SCORE = {
  high: 3,
  medium: 2,
  low: 1,
};

export function createId(prefix = 'id') {
  const safePrefix = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
  let rand = '';
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    rand = [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 6);
  } else {
    rand = Math.random().toString(36).slice(2, 8);
  }
  return `${safePrefix}_${Date.now().toString(36)}_${rand}`;
}

function cleanString(value, maxLen = 500, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function normalizeLikelihood(value) {
  if (value === 'possible') return 'neutral';
  return LIKELIHOODS.includes(value) ? value : 'neutral';
}

function normalizeRisk(node) {
  const raw = node?.riskLevel ?? node?.risk;
  return RISK_LEVELS.includes(raw) ? raw : 'medium';
}

function normalizeNode(rawNode, fallbackId) {
  if (!rawNode || typeof rawNode !== 'object') return null;
  const id = typeof rawNode.id === 'string' && rawNode.id && !FORBIDDEN_KEYS.has(rawNode.id)
    ? rawNode.id
    : fallbackId;
  if (!id || FORBIDDEN_KEYS.has(id)) return null;

  const rawChildIds = Array.isArray(rawNode.childIds)
    ? rawNode.childIds
    : (Array.isArray(rawNode.children) ? rawNode.children : []);

  const childIds = [...new Set(
    rawChildIds.filter((cid) => typeof cid === 'string' && cid && cid !== id && !FORBIDDEN_KEYS.has(cid)),
  )];

  const depthNum = Number(rawNode.depth);
  const depth = Number.isFinite(depthNum) ? Math.min(5, Math.max(0, Math.round(depthNum))) : 0;
  const speaker = rawNode.speaker === 'them' ? 'them' : 'me';
  const rehearsedNum = Number(rawNode.rehearsedCount);

  return {
    id,
    parentId: typeof rawNode.parentId === 'string' && rawNode.parentId && !FORBIDDEN_KEYS.has(rawNode.parentId)
      ? rawNode.parentId
      : null,
    depth,
    speaker,
    label: cleanString(rawNode.label, 120, `Move ${depth}`),
    line: cleanString(rawNode.line, 800, 'State your next move clearly.'),
    reason: cleanString(rawNode.reason, 400, ''),
    tacticId: cleanString(rawNode.tacticId, 80, 'value-framing'),
    likelihood: normalizeLikelihood(rawNode.likelihood),
    riskLevel: normalizeRisk(rawNode),
    collapsed: Boolean(rawNode.collapsed),
    rehearsedCount: Number.isFinite(rehearsedNum) && rehearsedNum > 0 ? Math.floor(rehearsedNum) : 0,
    childIds,
  };
}

export function migratePlan(rawPlan = {}) {
  const input = rawPlan && typeof rawPlan === 'object' ? rawPlan : {};
  const now = new Date().toISOString();

  const rawSetup = input.setup && typeof input.setup === 'object' ? input.setup : {};
  const objections = Array.isArray(rawSetup.objections)
    ? rawSetup.objections.map((o) => cleanString(String(o ?? ''), 240)).filter(Boolean)
    : [];

  const setup = {
    title: cleanString(rawSetup.title, 120, 'Untitled Conversation Plan'),
    goal: cleanString(rawSetup.goal, 400, 'Reach a clear, mutually workable agreement'),
    counterpart: cleanString(rawSetup.counterpart, 120, 'Counterpart'),
    context: cleanString(rawSetup.context, 600, ''),
    tone: TONES.includes(rawSetup.tone) ? rawSetup.tone : 'friendly',
    stakes: STAKES_LEVELS.includes(rawSetup.stakes) ? rawSetup.stakes : 'medium',
    stakesNote: cleanString(rawSetup.stakesNote, 240, ''),
    objections,
  };

  const nodes = Object.create(null);
  const rawNodes = input.nodes && typeof input.nodes === 'object' ? input.nodes : {};
  for (const [key, value] of Object.entries(rawNodes)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const normalized = normalizeNode(value, key);
    if (normalized) {
      nodes[normalized.id] = normalized;
    }
  }

  let rootId = typeof input.rootId === 'string' && !FORBIDDEN_KEYS.has(input.rootId) && nodes[input.rootId]
    ? input.rootId
    : null;

  if (!rootId) {
    const candidate = Object.values(nodes).find((n) => !n.parentId) || Object.values(nodes)[0];
    rootId = candidate ? candidate.id : null;
  }

  if (!rootId) {
    rootId = createId('node');
    nodes[rootId] = {
      id: rootId,
      parentId: null,
      depth: 0,
      speaker: 'me',
      label: 'Opening: Frame the Goal',
      line: setup.goal,
      reason: 'Opens the conversation clearly around your goal.',
      tacticId: 'value-framing',
      likelihood: 'likely',
      riskLevel: 'low',
      collapsed: false,
      rehearsedCount: 0,
      childIds: [],
    };
  }

  // Prune dangling childIds and ensure parent links match
  for (const node of Object.values(nodes)) {
    node.childIds = node.childIds.filter((cid) => Boolean(nodes[cid]) && cid !== node.id);
    if (node.parentId && !nodes[node.parentId]) {
      node.parentId = null;
    }
  }
  if (nodes[rootId]) {
    nodes[rootId].parentId = null;
  }

  const rawOwnership = input.ownership && typeof input.ownership === 'object' ? input.ownership : {};
  const ownership = {
    ownerDeviceId: cleanString(rawOwnership.ownerDeviceId, 80, ''),
    ownerDeviceName: cleanString(rawOwnership.ownerDeviceName, 80, ''),
    source: rawOwnership.source === 'shared' ? 'shared' : 'local',
    sourcePlanId: cleanString(rawOwnership.sourcePlanId, 80, ''),
    receivedFromPeerId: cleanString(rawOwnership.receivedFromPeerId, 80, ''),
  };

  const planId = typeof input.id === 'string' && input.id && !FORBIDDEN_KEYS.has(input.id)
    ? input.id
    : createId('plan');

  return {
    id: planId,
    schemaVersion: SCHEMA_VERSION,
    createdAt: typeof input.createdAt === 'string' && input.createdAt ? input.createdAt : now,
    updatedAt: typeof input.updatedAt === 'string' && input.updatedAt ? input.updatedAt : now,
    sharedFrom: typeof input.sharedFrom === 'string' && input.sharedFrom.trim()
      ? cleanString(input.sharedFrom, 120, null)
      : null,
    ownership,
    setup,
    rootId,
    nodes: { ...nodes },
  };
}

export function migrateStore(rawState = {}) {
  const input = rawState && typeof rawState === 'object' ? rawState : {};
  const deviceId = typeof input.deviceId === 'string' && input.deviceId && !FORBIDDEN_KEYS.has(input.deviceId)
    ? input.deviceId
    : createId('dev');
  const deviceName = cleanString(input.deviceName, 80, 'This Device');

  const plans = {};
  const rawPlans = input.plans && typeof input.plans === 'object' ? input.plans : {};
  for (const [key, rawPlan] of Object.entries(rawPlans)) {
    if (FORBIDDEN_KEYS.has(key) || !rawPlan || typeof rawPlan !== 'object') continue;
    const migrated = migratePlan({ ...rawPlan, id: rawPlan.id || key });
    if (!migrated.ownership.ownerDeviceId && migrated.ownership.source === 'local') {
      migrated.ownership.ownerDeviceId = deviceId;
      migrated.ownership.ownerDeviceName = deviceName;
      migrated.ownership.sourcePlanId = migrated.ownership.sourcePlanId || migrated.id;
    }
    plans[migrated.id] = migrated;
  }

  const rawDevices = Array.isArray(input.pairedDevices) ? input.pairedDevices : [];
  const seenPeers = new Set();
  const pairedDevices = [];
  for (const item of rawDevices) {
    if (!item || typeof item !== 'object') continue;
    const peerId = cleanString(item.peerId || item.deviceId, 80, '');
    if (!peerId || FORBIDDEN_KEYS.has(peerId) || seenPeers.has(peerId)) continue;
    seenPeers.add(peerId);
    pairedDevices.push({
      peerId,
      deviceId: peerId,
      deviceName: cleanString(item.deviceName, 80, 'Teammate Device'),
      roomCode: cleanString(item.roomCode, 24, ''),
      transport: ['broadcast', 'webrtc', 'invite'].includes(item.transport) ? item.transport : 'broadcast',
      pairedAt: typeof item.pairedAt === 'string' ? item.pairedAt : new Date().toISOString(),
      lastSyncedAt: typeof item.lastSyncedAt === 'string' ? item.lastSyncedAt : new Date().toISOString(),
    });
  }

  const planPermissions = {};
  const rawPerms = input.planPermissions && typeof input.planPermissions === 'object'
    ? input.planPermissions
    : {};
  for (const [planId, peerIds] of Object.entries(rawPerms)) {
    if (FORBIDDEN_KEYS.has(planId) || !plans[planId] || !Array.isArray(peerIds)) continue;
    const cleanPeers = [...new Set(
      peerIds.filter((pid) => typeof pid === 'string' && pid && !FORBIDDEN_KEYS.has(pid) && seenPeers.has(pid)),
    )];
    if (cleanPeers.length > 0) {
      planPermissions[planId] = cleanPeers;
    }
  }

  const planIds = Object.keys(plans);
  const activePlanId = typeof input.activePlanId === 'string' && plans[input.activePlanId]
    ? input.activePlanId
    : (planIds[0] || null);

  return {
    schemaVersion: SCHEMA_VERSION,
    deviceId,
    deviceName,
    activePlanId,
    plans,
    pairedDevices,
    planPermissions,
  };
}

export function getPathToNode(plan, nodeId) {
  if (!plan?.nodes || !nodeId || !plan.nodes[nodeId]) return [];
  const path = [];
  const seen = new Set();
  let current = plan.nodes[nodeId];
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? plan.nodes[current.parentId] : null;
  }
  return path;
}

export function countDescendants(plan, nodeId) {
  if (!plan?.nodes || !nodeId || !plan.nodes[nodeId]) return 0;
  let count = 0;
  const seen = new Set([nodeId]);
  const queue = [plan.nodes[nodeId]];
  while (queue.length > 0) {
    const node = queue.shift();
    const children = Array.isArray(node.childIds) ? node.childIds : [];
    for (const cid of children) {
      if (seen.has(cid) || !plan.nodes[cid]) continue;
      seen.add(cid);
      count += 1;
      queue.push(plan.nodes[cid]);
    }
  }
  return count;
}

export function getMainPath(plan) {
  if (!plan?.nodes || !plan.rootId || !plan.nodes[plan.rootId]) return [];
  const path = [];
  const seen = new Set();
  let current = plan.nodes[plan.rootId];
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current);
    const children = (Array.isArray(current.childIds) ? current.childIds : [])
      .map((id) => plan.nodes[id])
      .filter((n) => n && !seen.has(n.id));
    if (children.length === 0) break;
    children.sort((a, b) => {
      const scoreA = (LIKELIHOOD_SCORE[a.likelihood] || 2) * 3 + (RISK_SCORE[a.riskLevel] || 2) * 2;
      const scoreB = (LIKELIHOOD_SCORE[b.likelihood] || 2) * 3 + (RISK_SCORE[b.riskLevel] || 2) * 2;
      return scoreB - scoreA;
    });
    current = children[0];
  }
  return path;
}

export function computeTreeStats(plan) {
  if (!plan?.nodes || !plan.rootId || !plan.nodes[plan.rootId]) {
    return {
      totalNodes: 0,
      maxDepth: 0,
      maxLevel: 0,
      rehearsedNodes: 0,
      readinessPct: 0,
      leafCount: 0,
      completedLeaves: 0,
    };
  }

  const reachable = [];
  const seen = new Set();
  const stack = [plan.rootId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id) || !plan.nodes[id]) continue;
    seen.add(id);
    const node = plan.nodes[id];
    reachable.push(node);
    const children = Array.isArray(node.childIds) ? node.childIds : [];
    for (const cid of children) {
      if (!seen.has(cid) && plan.nodes[cid]) stack.push(cid);
    }
  }

  let maxDepth = 0;
  let rehearsedNodes = 0;
  let leafCount = 0;
  let completedLeaves = 0;

  for (const node of reachable) {
    if (node.depth > maxDepth) maxDepth = node.depth;
    const practiced = (Number(node.rehearsedCount) || 0) > 0;
    if (practiced) rehearsedNodes += 1;
    const validChildren = (Array.isArray(node.childIds) ? node.childIds : []).filter((cid) => Boolean(plan.nodes[cid]));
    if (validChildren.length === 0) {
      leafCount += 1;
      if (practiced) completedLeaves += 1;
    }
  }

  const totalNodes = reachable.length;
  const readinessPct = totalNodes > 0 ? Math.round((rehearsedNodes / totalNodes) * 100) : 0;

  return {
    totalNodes,
    maxDepth,
    maxLevel: Math.max(1, maxDepth),
    rehearsedNodes,
    readinessPct,
    leafCount,
    completedLeaves,
  };
}
