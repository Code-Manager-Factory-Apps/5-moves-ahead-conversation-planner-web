import {
  LIKELIHOODS,
  RISK_LEVELS,
  SCHEMA_VERSION,
  createId,
  migratePlan,
  migrateStore,
} from './schema.js';
import { createSamplePlan } from './seed.js';
import { getTactic } from './tactics.js';

export const STORAGE_KEY = 'five_moves_ahead_v1';

const MAX_UNDO_PER_PLAN = 30;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cloneValue(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

function sanitizeText(value, maxLen = 500, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function createInitialState() {
  const deviceId = createId('dev');
  const deviceName = 'This Device';
  const sample = createSamplePlan();
  sample.ownership = {
    ownerDeviceId: deviceId,
    ownerDeviceName: deviceName,
    source: 'local',
    sourcePlanId: sample.id,
    receivedFromPeerId: '',
  };
  return migrateStore({
    schemaVersion: SCHEMA_VERSION,
    deviceId,
    deviceName,
    activePlanId: sample.id,
    plans: {
      [sample.id]: sample,
    },
    pairedDevices: [],
    planPermissions: {},
  });
}

function loadPersistedState() {
  const storage = getStorage();
  if (!storage) return createInitialState();

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const migrated = migrateStore(parsed);
    if (!migrated.plans || Object.keys(migrated.plans).length === 0) {
      const sample = createSamplePlan();
      migrated.plans = { [sample.id]: sample };
      migrated.activePlanId = sample.id;
    } else if (!migrated.activePlanId || !migrated.plans[migrated.activePlanId]) {
      migrated.activePlanId = Object.keys(migrated.plans)[0];
    }
    return migrated;
  } catch {
    return createInitialState();
  }
}

export function createStore() {
  let state = loadPersistedState();
  const listeners = new Set();
  const undoStacks = new Map();

  function persist() {
    const storage = getStorage();
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  function notify(meta = {}) {
    const snapshot = state;
    for (const listener of listeners) {
      try {
        listener(snapshot, meta);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  function commit(meta = {}) {
    persist();
    notify(meta);
  }

  function ensureValidActivePlanId() {
    const planIds = Object.keys(state.plans);
    if (planIds.length === 0) {
      const sample = createSamplePlan();
      state.plans[sample.id] = sample;
      state.activePlanId = sample.id;
      return;
    }
    if (!state.activePlanId || !state.plans[state.activePlanId]) {
      state.activePlanId = planIds[0];
    }
  }

  function pushUndo(plan) {
    if (!plan || !plan.id) return;
    const stack = undoStacks.get(plan.id) || [];
    stack.push(cloneValue(plan));
    if (stack.length > MAX_UNDO_PER_PLAN) {
      stack.shift();
    }
    undoStacks.set(plan.id, stack);
  }

  // Persist initial seeded/migrated state if storage was empty
  persist();

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        const next = migrateStore(JSON.parse(event.newValue));
        if (next && next.plans && Object.keys(next.plans).length > 0) {
          state = next;
          ensureValidActivePlanId();
          notify({ type: 'external_storage_sync' });
        }
      } catch {
        // Ignore malformed external updates
      }
    });
  }

  function getState() {
    return state;
  }

  function getActivePlan() {
    ensureValidActivePlanId();
    return state.plans[state.activePlanId] || null;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') {
      return () => {};
    }
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function setActivePlan(planId) {
    if (!planId || FORBIDDEN_KEYS.has(planId) || !state.plans[planId]) {
      return null;
    }
    state.activePlanId = planId;
    commit({ type: 'setActivePlan', planId });
    return state.plans[planId];
  }

  function createPlan(planInput) {
    const migrated = migratePlan(planInput || {});
    if (!migrated.id || FORBIDDEN_KEYS.has(migrated.id) || state.plans[migrated.id]) {
      migrated.id = createId('plan');
    }
    const now = new Date().toISOString();
    migrated.createdAt = migrated.createdAt || now;
    migrated.updatedAt = now;
    migrated.sharedFrom = null;
    migrated.ownership = {
      ownerDeviceId: state.deviceId,
      ownerDeviceName: state.deviceName,
      source: 'local',
      sourcePlanId: migrated.id,
      receivedFromPeerId: '',
    };

    state.plans[migrated.id] = migrated;
    state.activePlanId = migrated.id;
    undoStacks.delete(migrated.id);
    commit({ type: 'createPlan', planId: migrated.id });
    return migrated;
  }

  function duplicatePlan(planId = state.activePlanId) {
    const source = state.plans[planId];
    if (!source) return null;

    const copy = cloneValue(source);
    const now = new Date().toISOString();
    copy.id = createId('plan');
    copy.createdAt = now;
    copy.updatedAt = now;
    copy.sharedFrom = null;
    copy.ownership = {
      ownerDeviceId: state.deviceId,
      ownerDeviceName: state.deviceName,
      source: 'local',
      sourcePlanId: copy.id,
      receivedFromPeerId: '',
    };
    if (copy.setup) {
      const baseTitle = sanitizeText(copy.setup.title, 120, 'Untitled Plan');
      copy.setup.title = `${baseTitle} (Copy)`;
    }

    const migrated = migratePlan(copy);
    state.plans[migrated.id] = migrated;
    state.activePlanId = migrated.id;
    commit({ type: 'duplicatePlan', planId: migrated.id });
    return migrated;
  }

  function deletePlan(planId) {
    if (!planId || !state.plans[planId]) return false;
    delete state.plans[planId];
    if (state.planPermissions && state.planPermissions[planId]) {
      delete state.planPermissions[planId];
    }
    undoStacks.delete(planId);
    ensureValidActivePlanId();
    commit({ type: 'deletePlan', planId });
    return true;
  }

  function resetToSample() {
    const sample = createSamplePlan();
    sample.ownership = {
      ownerDeviceId: state.deviceId,
      ownerDeviceName: state.deviceName,
      source: 'local',
      sourcePlanId: sample.id,
      receivedFromPeerId: '',
    };
    state.plans[sample.id] = sample;
    state.activePlanId = sample.id;
    undoStacks.delete(sample.id);
    commit({ type: 'resetToSample', planId: sample.id });
    return sample;
  }

  function updateNode(nodeId, patch) {
    const plan = getActivePlan();
    if (!plan || !nodeId || !plan.nodes[nodeId] || !patch || typeof patch !== 'object') {
      return null;
    }

    pushUndo(plan);
    const node = plan.nodes[nodeId];

    if (patch.label !== undefined) {
      node.label = sanitizeText(patch.label, 120, node.label);
    }
    if (patch.line !== undefined) {
      node.line = sanitizeText(patch.line, 800, node.line);
    }
    if (patch.reason !== undefined) {
      node.reason = sanitizeText(patch.reason, 400, node.reason);
    }
    if (patch.tacticId !== undefined) {
      const tactic = getTactic(patch.tacticId);
      if (tactic) {
        node.tacticId = tactic.id;
      }
    }
    if (patch.likelihood !== undefined && LIKELIHOODS.includes(patch.likelihood)) {
      node.likelihood = patch.likelihood;
    }
    if (patch.riskLevel !== undefined && RISK_LEVELS.includes(patch.riskLevel)) {
      node.riskLevel = patch.riskLevel;
    }
    if (patch.collapsed !== undefined) {
      node.collapsed = Boolean(patch.collapsed);
    }
    if (patch.speaker === 'me' || patch.speaker === 'them') {
      node.speaker = patch.speaker;
    }

    plan.updatedAt = new Date().toISOString();
    commit({ type: 'updateNode', planId: plan.id, nodeId });
    return node;
  }

  function addChildBranch(parentId, nodeData = {}) {
    const plan = getActivePlan();
    if (!plan || !parentId || !plan.nodes[parentId]) return null;

    const parent = plan.nodes[parentId];
    if (parent.depth >= 5) return null;

    pushUndo(plan);

    let childId = typeof nodeData.id === 'string' && !FORBIDDEN_KEYS.has(nodeData.id)
      ? nodeData.id
      : createId('node');
    if (plan.nodes[childId]) {
      childId = createId('node');
    }

    const tactic = getTactic(nodeData.tacticId);
    const speaker = (nodeData.speaker === 'me' || nodeData.speaker === 'them')
      ? nodeData.speaker
      : (parent.speaker === 'me' ? 'them' : 'me');

    const newNode = {
      id: childId,
      parentId: parent.id,
      depth: parent.depth + 1,
      speaker,
      label: sanitizeText(nodeData.label, 120, 'New Branch'),
      line: sanitizeText(nodeData.line, 800, 'State your next move clearly.'),
      reason: sanitizeText(nodeData.reason, 400, 'Keeps the conversation moving forward.'),
      tacticId: tactic ? tactic.id : (getTactic('reframe')?.id || 'value-framing'),
      likelihood: LIKELIHOODS.includes(nodeData.likelihood) ? nodeData.likelihood : 'neutral',
      riskLevel: RISK_LEVELS.includes(nodeData.riskLevel) ? nodeData.riskLevel : 'medium',
      collapsed: false,
      rehearsedCount: 0,
      childIds: [],
    };

    plan.nodes[childId] = newNode;
    parent.childIds = Array.isArray(parent.childIds) ? [...parent.childIds, childId] : [childId];
    parent.collapsed = false;
    plan.updatedAt = new Date().toISOString();

    commit({ type: 'addChildBranch', planId: plan.id, parentId, nodeId: childId });
    return newNode;
  }

  function deleteBranch(nodeId) {
    const plan = getActivePlan();
    if (!plan || !nodeId || nodeId === plan.rootId || !plan.nodes[nodeId]) {
      return false;
    }

    pushUndo(plan);

    const toDelete = new Set();
    const queue = [nodeId];
    while (queue.length > 0) {
      const currentId = queue.shift();
      if (toDelete.has(currentId)) continue;
      toDelete.add(currentId);
      const current = plan.nodes[currentId];
      if (current && Array.isArray(current.childIds)) {
        for (const cid of current.childIds) {
          if (plan.nodes[cid]) queue.push(cid);
        }
      }
    }

    const targetNode = plan.nodes[nodeId];
    const parent = targetNode.parentId ? plan.nodes[targetNode.parentId] : null;
    if (parent && Array.isArray(parent.childIds)) {
      parent.childIds = parent.childIds.filter((id) => !toDelete.has(id));
    }

    for (const id of toDelete) {
      delete plan.nodes[id];
    }

    plan.updatedAt = new Date().toISOString();
    commit({ type: 'deleteBranch', planId: plan.id, nodeId });
    return true;
  }

  function toggleCollapse(nodeId) {
    const plan = getActivePlan();
    if (!plan || !nodeId || !plan.nodes[nodeId]) return false;

    const node = plan.nodes[nodeId];
    node.collapsed = !node.collapsed;
    commit({ type: 'toggleCollapse', planId: plan.id, nodeId, collapsed: node.collapsed });
    return node.collapsed;
  }

  function setLikelihood(nodeId, likelihood) {
    if (!LIKELIHOODS.includes(likelihood)) return null;
    return updateNode(nodeId, { likelihood });
  }

  function recordRehearsalVisit(nodeId) {
    const plan = getActivePlan();
    if (!plan || !nodeId || !plan.nodes[nodeId]) return 0;

    const node = plan.nodes[nodeId];
    node.rehearsedCount = (Number(node.rehearsedCount) || 0) + 1;
    plan.updatedAt = new Date().toISOString();
    commit({ type: 'recordRehearsalVisit', planId: plan.id, nodeId });
    return node.rehearsedCount;
  }

  function resetRehearsalCounts(planId = state.activePlanId) {
    const plan = state.plans[planId];
    if (!plan || !plan.nodes) return false;

    for (const node of Object.values(plan.nodes)) {
      node.rehearsedCount = 0;
    }
    plan.updatedAt = new Date().toISOString();
    commit({ type: 'resetRehearsalCounts', planId: plan.id });
    return true;
  }

  function canUndo() {
    const plan = getActivePlan();
    if (!plan) return false;
    const stack = undoStacks.get(plan.id);
    return Array.isArray(stack) && stack.length > 0;
  }

  function undo() {
    const plan = getActivePlan();
    if (!plan) return false;
    const stack = undoStacks.get(plan.id);
    if (!stack || stack.length === 0) return false;

    const previous = stack.pop();
    state.plans[plan.id] = migratePlan(previous);
    commit({ type: 'undo', planId: plan.id });
    return true;
  }

  function isPairedDevice(peerId) {
    if (!peerId || typeof peerId !== 'string') return false;
    return state.pairedDevices.some((d) => d.peerId === peerId || d.deviceId === peerId);
  }

  function getAuthorizedPeersForPlan(planId) {
    if (!planId || FORBIDDEN_KEYS.has(planId) || !state.plans[planId]) return [];
    const list = state.planPermissions?.[planId];
    if (!Array.isArray(list)) return [];
    return list.filter((pid) => isPairedDevice(pid));
  }

  function authorizePeerForPlan(planId, peerId) {
    if (!planId || FORBIDDEN_KEYS.has(planId) || !state.plans[planId]) return false;
    const cleanPeerId = sanitizeText(peerId, 80);
    if (!cleanPeerId || FORBIDDEN_KEYS.has(cleanPeerId) || !isPairedDevice(cleanPeerId)) return false;

    if (!state.planPermissions || typeof state.planPermissions !== 'object') {
      state.planPermissions = {};
    }
    const existing = Array.isArray(state.planPermissions[planId]) ? state.planPermissions[planId] : [];
    if (!existing.includes(cleanPeerId)) {
      state.planPermissions[planId] = [...existing, cleanPeerId];
      commit({ type: 'authorizePeerForPlan', planId, peerId: cleanPeerId });
    }
    return true;
  }

  function revokePeerForPlan(planId, peerId) {
    if (!planId || !state.planPermissions?.[planId]) return false;
    const before = state.planPermissions[planId].length;
    state.planPermissions[planId] = state.planPermissions[planId].filter((pid) => pid !== peerId);
    if (state.planPermissions[planId].length === 0) {
      delete state.planPermissions[planId];
    }
    if ((state.planPermissions[planId]?.length || 0) === before) return false;
    commit({ type: 'revokePeerForPlan', planId, peerId });
    return true;
  }

  function upsertSharedPlan(planInput, peerMeta = null) {
    if (!planInput || typeof planInput !== 'object') {
      return { ok: false, error: 'Incoming plan payload is empty or malformed.' };
    }
    if (!planInput.nodes || typeof planInput.nodes !== 'object' || Object.keys(planInput.nodes).length === 0) {
      return { ok: false, error: 'Incoming plan does not contain any conversation moves.' };
    }
    if (!planInput.rootId || !planInput.nodes[planInput.rootId]) {
      return { ok: false, error: 'Incoming plan is missing its opening move.' };
    }

    const normalized = migratePlan(planInput);
    if (!normalized.id || FORBIDDEN_KEYS.has(normalized.id)) {
      normalized.id = createId('plan');
    }

    const senderPeerId = sanitizeText(peerMeta?.peerId || peerMeta?.deviceId || '', 80, '');
    const senderName = sanitizeText(
      peerMeta?.deviceName || peerMeta?.peerId || peerMeta?.deviceId || '',
      120,
      normalized.sharedFrom || 'Teammate',
    );
    const incomingId = normalized.id;
    const now = new Date().toISOString();
    let conflictRenamed = false;

    const existing = state.plans[incomingId];
    if (existing) {
      const existingIsOwnedLocally = existing.ownership?.source !== 'shared'
        && (!existing.ownership?.ownerDeviceId || existing.ownership.ownerDeviceId === state.deviceId);
      const senderAuthorizedForExisting = senderPeerId
        ? getAuthorizedPeersForPlan(incomingId).includes(senderPeerId)
        : false;
      const existingFromSamePeer = existing.ownership?.source === 'shared'
        && senderPeerId
        && existing.ownership?.receivedFromPeerId === senderPeerId;

      if (existingIsOwnedLocally && !senderAuthorizedForExisting) {
        // Protect locally owned plan from overwrite: reuse existing shared copy from same peer or fork a new copy
        const priorSharedCopy = senderPeerId
          ? Object.values(state.plans).find((p) => (
            p.ownership?.source === 'shared'
            && p.ownership?.receivedFromPeerId === senderPeerId
            && p.ownership?.sourcePlanId === incomingId
          ))
          : null;

        if (priorSharedCopy) {
          normalized.id = priorSharedCopy.id;
        } else {
          normalized.id = createId('plan');
          conflictRenamed = true;
          const baseTitle = sanitizeText(normalized.setup?.title, 100, 'Shared Plan');
          if (!/\(Shared\)$/i.test(baseTitle)) {
            normalized.setup.title = `${baseTitle} (Shared)`;
          }
        }
        normalized.sharedFrom = senderName;
        normalized.ownership = {
          ownerDeviceId: normalized.ownership?.ownerDeviceId || senderPeerId || 'peer',
          ownerDeviceName: normalized.ownership?.ownerDeviceName || senderName,
          source: 'shared',
          sourcePlanId: incomingId,
          receivedFromPeerId: senderPeerId || 'peer',
        };
      } else if (existingFromSamePeer || !existingIsOwnedLocally) {
        normalized.sharedFrom = senderName;
        normalized.ownership = {
          ownerDeviceId: existing.ownership?.ownerDeviceId || senderPeerId || 'peer',
          ownerDeviceName: existing.ownership?.ownerDeviceName || senderName,
          source: 'shared',
          sourcePlanId: existing.ownership?.sourcePlanId || incomingId,
          receivedFromPeerId: senderPeerId || existing.ownership?.receivedFromPeerId || 'peer',
        };
      } else {
        // Authorized peer syncing an update to a collaboratively shared local plan
        normalized.sharedFrom = existing.sharedFrom || null;
        normalized.ownership = { ...existing.ownership };
      }
    } else {
      normalized.sharedFrom = senderName;
      normalized.ownership = {
        ownerDeviceId: normalized.ownership?.ownerDeviceId || senderPeerId || 'peer',
        ownerDeviceName: normalized.ownership?.ownerDeviceName || senderName,
        source: 'shared',
        sourcePlanId: incomingId,
        receivedFromPeerId: senderPeerId || 'peer',
      };
    }

    normalized.updatedAt = now;
    state.plans[normalized.id] = normalized;

    if (senderPeerId && isPairedDevice(senderPeerId)) {
      if (!state.planPermissions || typeof state.planPermissions !== 'object') {
        state.planPermissions = {};
      }
      const allowed = Array.isArray(state.planPermissions[normalized.id])
        ? state.planPermissions[normalized.id]
        : [];
      if (!allowed.includes(senderPeerId)) {
        state.planPermissions[normalized.id] = [...allowed, senderPeerId];
      }
    }

    if (peerMeta && peerMeta.setActive) {
      state.activePlanId = normalized.id;
    } else {
      ensureValidActivePlanId();
    }

    if (senderPeerId) {
      const device = state.pairedDevices.find((d) => d.peerId === senderPeerId || d.deviceId === senderPeerId);
      if (device) {
        device.lastSyncedAt = normalized.updatedAt;
      }
    }

    commit({ type: 'upsertSharedPlan', planId: normalized.id, conflictRenamed });
    return { ok: true, plan: normalized, conflictRenamed };
  }

  function addPairedDevice(deviceInput) {
    if (!deviceInput || typeof deviceInput !== 'object') return null;
    const peerId = sanitizeText(deviceInput.peerId || deviceInput.deviceId, 80);
    if (!peerId || FORBIDDEN_KEYS.has(peerId)) return null;

    const now = new Date().toISOString();
    const transport = ['broadcast', 'webrtc', 'invite'].includes(deviceInput.transport)
      ? deviceInput.transport
      : 'broadcast';

    const record = {
      peerId,
      deviceId: peerId,
      deviceName: sanitizeText(deviceInput.deviceName, 80, 'Teammate Device'),
      roomCode: sanitizeText(deviceInput.roomCode, 24, ''),
      transport,
      pairedAt: deviceInput.pairedAt || now,
      lastSyncedAt: deviceInput.lastSyncedAt || now,
    };

    const existingIdx = state.pairedDevices.findIndex((d) => d.peerId === peerId || d.deviceId === peerId);
    if (existingIdx >= 0) {
      state.pairedDevices[existingIdx] = {
        ...state.pairedDevices[existingIdx],
        ...record,
      };
    } else {
      state.pairedDevices.push(record);
    }

    commit({ type: 'addPairedDevice', peerId });
    return record;
  }

  function removePairedDevice(peerId) {
    const before = state.pairedDevices.length;
    state.pairedDevices = state.pairedDevices.filter((d) => d.peerId !== peerId && d.deviceId !== peerId);
    if (state.planPermissions && typeof state.planPermissions === 'object') {
      for (const planId of Object.keys(state.planPermissions)) {
        state.planPermissions[planId] = state.planPermissions[planId].filter((pid) => pid !== peerId);
        if (state.planPermissions[planId].length === 0) {
          delete state.planPermissions[planId];
        }
      }
    }
    if (state.pairedDevices.length === before) return false;
    commit({ type: 'removePairedDevice', peerId });
    return true;
  }

  function setDeviceName(name) {
    const cleaned = sanitizeText(name, 80, 'This Device');
    state.deviceName = cleaned;
    commit({ type: 'setDeviceName', deviceName: cleaned });
    return cleaned;
  }

  return {
    getState,
    getActivePlan,
    subscribe,
    setActivePlan,
    createPlan,
    duplicatePlan,
    deletePlan,
    resetToSample,
    updateNode,
    addChildBranch,
    deleteBranch,
    toggleCollapse,
    setLikelihood,
    recordRehearsalVisit,
    resetRehearsalCounts,
    canUndo,
    undo,
    isPairedDevice,
    getAuthorizedPeersForPlan,
    authorizePeerForPlan,
    revokePeerForPlan,
    upsertSharedPlan,
    addPairedDevice,
    removePairedDevice,
    setDeviceName,
  };
}
