import { createDefaultSamplePlan, generateConversationPlan, STAKES_OPTIONS, TONE_OPTIONS } from './generator.js';
import { TACTICS } from './tactics.js';

const ACTIVE_SLOTS_KEY = '5moves:activeSlots:v1';
const TAB_SLOT_SESSION_KEY = '5moves:tabSlot:v1';
const STATE_PREFIX = '5moves:state:v1:';
const HEARTBEAT_TTL_MS = 6000;
const MAX_UNDO = 25;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_TACTIC_IDS = new Set(TACTICS.map((t) => t.id));
const VALID_LIKELIHOOD = new Set(['likely', 'possible', 'unlikely']);
const VALID_RISK = new Set(['low', 'medium', 'high']);

function safeClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeShortId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function readJsonStorage(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonStorage(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/storage errors in restricted modes
  }
}

function resolveTabSlot() {
  try {
    const existing = window.sessionStorage.getItem(TAB_SLOT_SESSION_KEY);
    if (existing) return existing;
    const now = Date.now();
    const active = readJsonStorage(window.localStorage, ACTIVE_SLOTS_KEY, {});
    const primarySeen = Number(active.primary || 0);
    const slot = primarySeen && now - primarySeen < HEARTBEAT_TTL_MS
      ? makeShortId('peer')
      : 'primary';
    window.sessionStorage.setItem(TAB_SLOT_SESSION_KEY, slot);
    return slot;
  } catch {
    return 'primary';
  }
}

function touchSlotHeartbeat(slot) {
  try {
    const now = Date.now();
    const active = readJsonStorage(window.localStorage, ACTIVE_SLOTS_KEY, {});
    for (const [k, ts] of Object.entries(active)) {
      if (now - Number(ts) > HEARTBEAT_TTL_MS * 2) delete active[k];
    }
    active[slot] = now;
    writeJsonStorage(window.localStorage, ACTIVE_SLOTS_KEY, active);
  } catch {
    // ignore
  }
}

function clearSlotHeartbeat(slot) {
  try {
    const active = readJsonStorage(window.localStorage, ACTIVE_SLOTS_KEY, {});
    delete active[slot];
    writeJsonStorage(window.localStorage, ACTIVE_SLOTS_KEY, active);
  } catch {
    // ignore
  }
}

function boundString(val, maxLen, fallback = '') {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

/**
 * Strictly validates and sanitizes an incoming shared plan payload.
 * Rejects malformed trees, cyclic graphs, oversized inputs, or prototype pollution keys.
 */
export function validateIncomingPlan(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Incoming plan payload is not a valid object.' };
  }

  const planId = boundString(raw.id, 80);
  if (!planId || FORBIDDEN_KEYS.has(planId) || !/^[a-zA-Z0-9._-]+$/.test(planId)) {
    return { ok: false, error: 'Incoming plan has an invalid ID.' };
  }

  if (!raw.setup || typeof raw.setup !== 'object' || Array.isArray(raw.setup)) {
    return { ok: false, error: 'Incoming plan is missing setup metadata.' };
  }

  const title = boundString(raw.setup.title, 140);
  const goal = boundString(raw.setup.goal, 600);
  const counterpart = boundString(raw.setup.counterpart, 140, 'Counterpart');
  const tone = TONE_OPTIONS.includes(raw.setup.tone) ? raw.setup.tone : 'Collaborative';
  const stakes = STAKES_OPTIONS.includes(raw.setup.stakes) ? raw.setup.stakes : 'Medium';
  if (!title || !goal) {
    return { ok: false, error: 'Incoming plan must include a valid title and goal.' };
  }

  const objections = Array.isArray(raw.setup.objections)
    ? raw.setup.objections.slice(0, 8).map((o) => boundString(o, 240)).filter(Boolean)
    : [];

  const rootId = boundString(raw.rootId, 64);
  if (!rootId || FORBIDDEN_KEYS.has(rootId)) {
    return { ok: false, error: 'Incoming plan is missing a valid root node ID.' };
  }

  if (!raw.nodes || typeof raw.nodes !== 'object' || Array.isArray(raw.nodes)) {
    return { ok: false, error: 'Incoming plan is missing tree nodes.' };
  }

  const entries = Object.entries(raw.nodes);
  if (entries.length < 1 || entries.length > 150) {
    return { ok: false, error: 'Incoming plan node count is out of allowed bounds (1–150).' };
  }

  const cleanNodes = Object.create(null);
  for (const [key, node] of entries) {
    if (FORBIDDEN_KEYS.has(key) || !/^[a-zA-Z0-9._-]+$/.test(key)) {
      return { ok: false, error: 'Incoming plan contains an invalid node key.' };
    }
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      return { ok: false, error: `Node ${key} is invalid.` };
    }
    const id = boundString(node.id, 64);
    if (id !== key) {
      return { ok: false, error: `Node key mismatch for ${key}.` };
    }
    const depth = Number(node.depth);
    if (!Number.isInteger(depth) || depth < 1 || depth > 5) {
      return { ok: false, error: `Node ${key} has an invalid depth (${node.depth}).` };
    }
    const speaker = node.speaker === 'me' || node.speaker === 'them' ? node.speaker : null;
    if (!speaker) {
      return { ok: false, error: `Node ${key} has an invalid speaker.` };
    }
    const line = boundString(node.line, 800);
    if (!line) {
      return { ok: false, error: `Node ${key} is missing a spoken line.` };
    }
    const reason = boundString(node.reason, 500, '');
    const tacticId = VALID_TACTIC_IDS.has(node.tacticId) ? node.tacticId : 'tactical-empathy';
    const likelihood = VALID_LIKELIHOOD.has(node.likelihood) ? node.likelihood : 'possible';
    const risk = VALID_RISK.has(node.risk) ? node.risk : 'medium';
    const parentId = node.parentId === null ? null : boundString(node.parentId, 64, null);
    const children = Array.isArray(node.children)
      ? node.children.slice(0, 12).map((c) => boundString(c, 64)).filter((c) => c && !FORBIDDEN_KEYS.has(c))
      : [];

    cleanNodes[id] = {
      id,
      parentId,
      depth,
      speaker,
      line,
      reason,
      tacticId,
      likelihood,
      risk,
      children,
    };
  }

  if (!cleanNodes[rootId]) {
    return { ok: false, error: 'Incoming plan root node does not exist.' };
  }

  // Verify graph is acyclic and all child references exist
  const visiting = new Set();
  const visited = new Set();
  function checkCycle(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    const node = cleanNodes[id];
    if (!node) return false;
    visiting.add(id);
    for (const cid of node.children) {
      if (!cleanNodes[cid] || !checkCycle(cid)) return false;
    }
    visiting.delete(id);
    visited.add(id);
    return true;
  }

  if (!checkCycle(rootId)) {
    return { ok: false, error: 'Incoming plan contains broken links or a cycle.' };
  }

  const now = new Date().toISOString();
  const ownerDeviceId = boundString(raw.ownership?.ownerDeviceId, 80, 'remote-peer');
  const ownerDeviceName = boundString(raw.ownership?.ownerDeviceName, 80, 'Remote Partner');

  const sanitizedPlan = {
    id: planId,
    createdAt: boundString(raw.createdAt, 40, now),
    updatedAt: boundString(raw.updatedAt, 40, now),
    setup: {
      title,
      goal,
      counterpart,
      tone,
      stakes,
      objections,
    },
    rootId,
    nodes: { ...cleanNodes },
    collapsedNodeIds: [],
    rehearsal: {
      visitedNodeIds: [],
      completedLeafIds: [],
      sessions: 0,
      lastRunAt: null,
    },
    ownership: {
      ownerDeviceId,
      ownerDeviceName,
      source: 'shared',
      receivedFromDeviceId: null,
      receivedFromDeviceName: null,
    },
    sharing: {
      enabled: false,
      allowedPeerIds: [],
    },
  };

  return { ok: true, plan: sanitizedPlan };
}

export function createStore() {
  const tabSlot = resolveTabSlot();
  const storageKey = `${STATE_PREFIX}${tabSlot}`;
  touchSlotHeartbeat(tabSlot);
  const heartbeatTimer = window.setInterval(() => touchSlotHeartbeat(tabSlot), 2000);
  const releaseSlot = () => {
    window.clearInterval(heartbeatTimer);
    clearSlotHeartbeat(tabSlot);
  };
  window.addEventListener('pagehide', releaseSlot, { once: true });
  window.addEventListener('beforeunload', releaseSlot, { once: true });

  const listeners = new Set();
  const undoStack = [];

  function createInitialState() {
    const isPrimary = tabSlot === 'primary';
    const deviceId = isPrimary ? makeShortId('dev-host') : makeShortId('dev-peer');
    const deviceName = isPrimary ? 'Primary Device' : 'Partner Device';
    const sample = createDefaultSamplePlan({ deviceId, deviceName });
    return {
      deviceId,
      deviceName,
      plans: [sample],
      activePlanId: sample.id,
      selectedNodeByPlan: { [sample.id]: sample.rootId },
      pairedDevices: [],
    };
  }

  function loadState() {
    const saved = readJsonStorage(window.localStorage, storageKey, null);
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.plans)) {
      return createInitialState();
    }
    const base = createInitialState();
    const plans = saved.plans.length ? saved.plans : base.plans;
    // Normalize ownership & sharing fields on loaded plans
    for (const p of plans) {
      if (!p.ownership) {
        p.ownership = {
          ownerDeviceId: saved.deviceId || base.deviceId,
          ownerDeviceName: saved.deviceName || base.deviceName,
          source: 'local',
          receivedFromDeviceId: null,
          receivedFromDeviceName: null,
        };
      }
      if (!p.sharing) {
        p.sharing = { enabled: false, allowedPeerIds: [] };
      }
      if (!p.rehearsal) {
        p.rehearsal = { visitedNodeIds: [], completedLeafIds: [], sessions: 0, lastRunAt: null };
      }
      if (!Array.isArray(p.collapsedNodeIds)) {
        p.collapsedNodeIds = [];
      }
    }
    const activePlanId = plans.some((p) => p.id === saved.activePlanId)
      ? saved.activePlanId
      : plans[0].id;
    return {
      deviceId: typeof saved.deviceId === 'string' && saved.deviceId ? saved.deviceId : base.deviceId,
      deviceName: typeof saved.deviceName === 'string' && saved.deviceName ? saved.deviceName : base.deviceName,
      plans,
      activePlanId,
      selectedNodeByPlan: saved.selectedNodeByPlan && typeof saved.selectedNodeByPlan === 'object'
        ? saved.selectedNodeByPlan
        : { [activePlanId]: plans[0].rootId },
      pairedDevices: Array.isArray(saved.pairedDevices) ? saved.pairedDevices : [],
    };
  }

  let state = loadState();
  writeJsonStorage(window.localStorage, storageKey, state);

  function persistAndNotify() {
    writeJsonStorage(window.localStorage, storageKey, state);
    for (const fn of listeners) {
      try {
        fn(state);
      } catch (err) {
        console.error('Store subscriber error:', err);
      }
    }
  }

  function pushUndoSnapshot() {
    undoStack.push(safeClone({
      plans: state.plans,
      activePlanId: state.activePlanId,
      selectedNodeByPlan: state.selectedNodeByPlan,
    }));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
  }

  function findPlan(planId) {
    return state.plans.find((p) => p.id === planId) || null;
  }

  function getActivePlan() {
    return findPlan(state.activePlanId) || state.plans[0] || null;
  }

  function getSelectedNodeId(planId = state.activePlanId) {
    const plan = findPlan(planId);
    if (!plan) return null;
    const candidate = state.selectedNodeByPlan[plan.id];
    if (candidate && plan.nodes[candidate]) return candidate;
    return plan.rootId;
  }

  return {
    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getPlans() {
      return state.plans;
    },

    getPlanById(planId) {
      return findPlan(planId);
    },

    getActivePlan,

    setActivePlan(planId) {
      const plan = findPlan(planId);
      if (!plan) return false;
      state.activePlanId = plan.id;
      if (!state.selectedNodeByPlan[plan.id] || !plan.nodes[state.selectedNodeByPlan[plan.id]]) {
        state.selectedNodeByPlan[plan.id] = plan.rootId;
      }
      persistAndNotify();
      return true;
    },

    setDeviceName(name) {
      const cleaned = boundString(name, 60);
      if (!cleaned) return;
      state.deviceName = cleaned;
      persistAndNotify();
    },

    createAndActivatePlan(setupInput) {
      pushUndoSnapshot();
      const plan = generateConversationPlan(setupInput, {
        deviceId: state.deviceId,
        deviceName: state.deviceName,
      });
      state.plans.unshift(plan);
      state.activePlanId = plan.id;
      state.selectedNodeByPlan[plan.id] = plan.rootId;
      persistAndNotify();
      return plan;
    },

    duplicatePlan(planId) {
      const source = findPlan(planId);
      if (!source) return null;
      pushUndoSnapshot();
      const copy = safeClone(source);
      const now = new Date().toISOString();
      copy.id = makeShortId('plan');
      copy.createdAt = now;
      copy.updatedAt = now;
      copy.setup.title = `${source.setup.title} (Copy)`;
      copy.ownership = {
        ownerDeviceId: state.deviceId,
        ownerDeviceName: state.deviceName,
        source: 'local',
        receivedFromDeviceId: null,
        receivedFromDeviceName: null,
      };
      // Copies start private by default
      copy.sharing = { enabled: false, allowedPeerIds: [] };
      state.plans.unshift(copy);
      state.activePlanId = copy.id;
      state.selectedNodeByPlan[copy.id] = copy.rootId;
      persistAndNotify();
      return copy;
    },

    deletePlan(planId) {
      if (state.plans.length <= 1) return false;
      const idx = state.plans.findIndex((p) => p.id === planId);
      if (idx === -1) return false;
      pushUndoSnapshot();
      state.plans.splice(idx, 1);
      delete state.selectedNodeByPlan[planId];
      if (state.activePlanId === planId) {
        state.activePlanId = state.plans[0].id;
      }
      persistAndNotify();
      return true;
    },

    getSelectedNodeId,

    setSelectedNode(nodeId) {
      const plan = getActivePlan();
      if (!plan || !plan.nodes[nodeId]) return;
      state.selectedNodeByPlan[plan.id] = nodeId;
      persistAndNotify();
    },

    toggleCollapse(nodeId) {
      const plan = getActivePlan();
      if (!plan || !plan.nodes[nodeId]) return;
      const set = new Set(plan.collapsedNodeIds || []);
      if (set.has(nodeId)) set.delete(nodeId);
      else set.add(nodeId);
      plan.collapsedNodeIds = [...set];
      persistAndNotify();
    },

    setAllCollapsed(collapsed, minDepth = 1) {
      const plan = getActivePlan();
      if (!plan) return;
      if (!collapsed) {
        plan.collapsedNodeIds = [];
      } else {
        plan.collapsedNodeIds = Object.values(plan.nodes)
          .filter((n) => n.depth >= minDepth && (n.children || []).length > 0)
          .map((n) => n.id);
      }
      persistAndNotify();
    },

    updateNode(nodeId, patch, { recordUndo = true, silent = false } = {}) {
      const plan = getActivePlan();
      if (!plan || !plan.nodes[nodeId]) return null;
      if (recordUndo) pushUndoSnapshot();
      const node = plan.nodes[nodeId];
      if (typeof patch.line === 'string') {
        node.line = patch.line.slice(0, 800);
      }
      if (typeof patch.reason === 'string') {
        node.reason = patch.reason.slice(0, 500);
      }
      if (patch.tacticId && VALID_TACTIC_IDS.has(patch.tacticId)) {
        node.tacticId = patch.tacticId;
      }
      if (patch.likelihood && VALID_LIKELIHOOD.has(patch.likelihood)) {
        node.likelihood = patch.likelihood;
      }
      if (patch.risk && VALID_RISK.has(patch.risk)) {
        node.risk = patch.risk;
      }
      plan.updatedAt = new Date().toISOString();
      if (silent) {
        writeJsonStorage(window.localStorage, storageKey, state);
      } else {
        persistAndNotify();
      }
      return node;
    },

    addChildNode(parentId, input = {}) {
      const plan = getActivePlan();
      const parent = plan?.nodes[parentId];
      if (!plan || !parent || parent.depth >= 5) return null;
      pushUndoSnapshot();
      const depth = parent.depth + 1;
      const speaker = depth % 2 === 1 ? 'me' : 'them';
      const id = makeShortId(`n${depth}`);
      const newNode = {
        id,
        parentId: parent.id,
        depth,
        speaker,
        line: boundString(
          input.line,
          800,
          speaker === 'me'
            ? 'Here is an alternative framing that addresses your concern directly.'
            : '“What if we still have reservations about how this plays out?”',
        ),
        reason: boundString(
          input.reason,
          500,
          speaker === 'me'
            ? 'Custom tactical response added to strengthen this branch.'
            : 'Custom counterpart objection added for extra preparation.',
        ),
        tacticId: VALID_TACTIC_IDS.has(input.tacticId) ? input.tacticId : 'calibrated-question',
        likelihood: VALID_LIKELIHOOD.has(input.likelihood) ? input.likelihood : 'possible',
        risk: VALID_RISK.has(input.risk) ? input.risk : 'medium',
        children: [],
      };
      plan.nodes[id] = newNode;
      parent.children.push(id);
      // Ensure parent is expanded so the new child is visible
      plan.collapsedNodeIds = (plan.collapsedNodeIds || []).filter((cid) => cid !== parent.id);
      plan.updatedAt = new Date().toISOString();
      state.selectedNodeByPlan[plan.id] = id;
      persistAndNotify();
      return newNode;
    },

    pruneNode(nodeId) {
      const plan = getActivePlan();
      const target = plan?.nodes[nodeId];
      if (!plan || !target || nodeId === plan.rootId) return false;
      pushUndoSnapshot();

      const toDelete = new Set();
      function collect(id) {
        if (toDelete.has(id) || !plan.nodes[id]) return;
        toDelete.add(id);
        for (const cid of plan.nodes[id].children || []) collect(cid);
      }
      collect(nodeId);

      const parent = target.parentId ? plan.nodes[target.parentId] : null;
      if (parent) {
        parent.children = parent.children.filter((cid) => cid !== nodeId);
      }
      for (const id of toDelete) {
        delete plan.nodes[id];
      }
      plan.collapsedNodeIds = (plan.collapsedNodeIds || []).filter((id) => !toDelete.has(id));
      if (plan.rehearsal) {
        plan.rehearsal.visitedNodeIds = (plan.rehearsal.visitedNodeIds || []).filter((id) => !toDelete.has(id));
        plan.rehearsal.completedLeafIds = (plan.rehearsal.completedLeafIds || []).filter((id) => !toDelete.has(id));
      }
      state.selectedNodeByPlan[plan.id] = parent ? parent.id : plan.rootId;
      plan.updatedAt = new Date().toISOString();
      persistAndNotify();
      return true;
    },

    recordRehearsalVisit(nodeIds = [], completedLeafId = null) {
      const plan = getActivePlan();
      if (!plan) return;
      if (!plan.rehearsal) {
        plan.rehearsal = { visitedNodeIds: [], completedLeafIds: [], sessions: 0, lastRunAt: null };
      }
      const visited = new Set(plan.rehearsal.visitedNodeIds || []);
      for (const id of nodeIds) {
        if (plan.nodes[id]) visited.add(id);
      }
      plan.rehearsal.visitedNodeIds = [...visited];
      if (completedLeafId && plan.nodes[completedLeafId]) {
        const leaves = new Set(plan.rehearsal.completedLeafIds || []);
        leaves.add(completedLeafId);
        plan.rehearsal.completedLeafIds = [...leaves];
        plan.rehearsal.sessions = (plan.rehearsal.sessions || 0) + 1;
        plan.rehearsal.lastRunAt = new Date().toISOString();
      }
      persistAndNotify();
    },

    resetRehearsalHistory() {
      const plan = getActivePlan();
      if (!plan) return;
      plan.rehearsal = {
        visitedNodeIds: [],
        completedLeafIds: [],
        sessions: 0,
        lastRunAt: null,
      };
      persistAndNotify();
    },

    // --- Sharing Consent & Paired Devices ---

    isPairedDevice(peerId) {
      return state.pairedDevices.some((d) => d.deviceId === peerId);
    },

    addPairedDevice(peer) {
      if (!peer || !peer.deviceId || peer.deviceId === state.deviceId) return null;
      const cleaned = {
        deviceId: boundString(peer.deviceId, 80),
        deviceName: boundString(peer.deviceName, 60, 'Partner Device'),
        pairedAt: peer.pairedAt || new Date().toISOString(),
        roomCode: boundString(peer.roomCode || '', 20, ''),
      };
      const idx = state.pairedDevices.findIndex((d) => d.deviceId === cleaned.deviceId);
      if (idx >= 0) {
        state.pairedDevices[idx] = { ...state.pairedDevices[idx], ...cleaned };
      } else {
        state.pairedDevices.push(cleaned);
      }
      persistAndNotify();
      return cleaned;
    },

    removePairedDevice(peerId) {
      if (!peerId) return false;
      const before = state.pairedDevices.length;
      state.pairedDevices = state.pairedDevices.filter((d) => d.deviceId !== peerId);
      // Revoke peer from all plan sharing lists
      for (const plan of state.plans) {
        if (plan.sharing && Array.isArray(plan.sharing.allowedPeerIds)) {
          plan.sharing.allowedPeerIds = plan.sharing.allowedPeerIds.filter((id) => id !== peerId);
        }
      }
      if (state.pairedDevices.length !== before) {
        persistAndNotify();
        return true;
      }
      return false;
    },

    setPlanSharingConsent(planId, enabled, allowedPeerIds = null) {
      const plan = findPlan(planId);
      if (!plan) return false;
      const pairedIds = new Set(state.pairedDevices.map((d) => d.deviceId));
      const nextAllowed = Array.isArray(allowedPeerIds)
        ? allowedPeerIds.filter((id) => pairedIds.has(id))
        : (enabled ? [...pairedIds] : []);
      plan.sharing = {
        enabled: Boolean(enabled),
        allowedPeerIds: nextAllowed,
      };
      persistAndNotify();
      return true;
    },

    authorizePeerForPlan(planId, peerId) {
      const plan = findPlan(planId);
      if (!plan || !peerId) return false;
      if (!plan.sharing) plan.sharing = { enabled: false, allowedPeerIds: [] };
      plan.sharing.enabled = true;
      const set = new Set(plan.sharing.allowedPeerIds || []);
      set.add(peerId);
      plan.sharing.allowedPeerIds = [...set];
      persistAndNotify();
      return true;
    },

    getAuthorizedPeersForPlan(planId) {
      const plan = findPlan(planId);
      if (!plan || !plan.sharing?.enabled) return [];
      const pairedIds = new Set(state.pairedDevices.map((d) => d.deviceId));
      return (plan.sharing.allowedPeerIds || []).filter((id) => pairedIds.has(id));
    },

    isPlanSharedWithPeer(planId, peerId) {
      return this.getAuthorizedPeersForPlan(planId).includes(peerId);
    },

    /**
     * Validates an incoming shared plan, verifies sender authorization,
     * resolves local ID conflicts without overwriting locally owned plans,
     * and upserts it into the store.
     */
    upsertSharedPlan(rawPlan, senderInfo = null) {
      // Authorization check unless explicitly marked manual import
      if (senderInfo && !senderInfo.manualImport) {
        if (!senderInfo.deviceId || !this.isPairedDevice(senderInfo.deviceId)) {
          return { ok: false, error: 'Blocked plan from an unpaired device.' };
        }
      }

      const validation = validateIncomingPlan(rawPlan);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      const incoming = validation.plan;
      const senderId = senderInfo?.deviceId || incoming.ownership.ownerDeviceId;
      const senderName = senderInfo?.deviceName || incoming.ownership.ownerDeviceName;
      incoming.ownership.receivedFromDeviceId = senderId;
      incoming.ownership.receivedFromDeviceName = senderName;
      if (senderId && this.isPairedDevice(senderId)) {
        // Allow two-way rehearsal/plan sync only with the authorized paired sender who shared it
        incoming.sharing = {
          enabled: true,
          allowedPeerIds: [senderId],
        };
      }

      let conflictRenamed = false;
      const existing = findPlan(incoming.id);

      if (existing) {
        const isOwnedLocally = existing.ownership?.ownerDeviceId === state.deviceId
          && existing.ownership?.source === 'local';
        const isSameSharedOrigin = existing.ownership?.source === 'shared'
          && existing.ownership?.ownerDeviceId === incoming.ownership.ownerDeviceId;

        if (isOwnedLocally) {
          // Never overwrite a locally owned plan on ID collision!
          const suffix = String(senderId || 'peer').replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'peer';
          incoming.id = `${incoming.id}--shared-${suffix}`;
          incoming.setup.title = `${incoming.setup.title} (Shared)`;
          conflictRenamed = true;
        } else if (isSameSharedOrigin) {
          // Safe in-place update preserving local rehearsal progress and collapsed nodes
          const idx = state.plans.findIndex((p) => p.id === existing.id);
          incoming.rehearsal = existing.rehearsal || incoming.rehearsal;
          incoming.collapsedNodeIds = existing.collapsedNodeIds || [];
          state.plans[idx] = incoming;
          if (!state.selectedNodeByPlan[incoming.id] || !incoming.nodes[state.selectedNodeByPlan[incoming.id]]) {
            state.selectedNodeByPlan[incoming.id] = incoming.rootId;
          }
          persistAndNotify();
          return { ok: true, plan: incoming, conflictRenamed: false, updated: true };
        } else {
          // Collision with another peer's plan ID
          const suffix = makeShortId('copy').slice(-6);
          incoming.id = `${incoming.id}--${suffix}`;
          conflictRenamed = true;
        }
      }

      // Check if conflict-renamed copy already exists from same sender
      const existingRenamedIdx = state.plans.findIndex(
        (p) => p.id === incoming.id && p.ownership?.source === 'shared',
      );
      if (existingRenamedIdx >= 0) {
        const prev = state.plans[existingRenamedIdx];
        incoming.rehearsal = prev.rehearsal || incoming.rehearsal;
        state.plans[existingRenamedIdx] = incoming;
      } else {
        state.plans.unshift(incoming);
      }
      state.selectedNodeByPlan[incoming.id] = incoming.rootId;
      persistAndNotify();
      return { ok: true, plan: incoming, conflictRenamed, updated: false };
    },

    canUndo() {
      return undoStack.length > 0;
    },

    undo() {
      if (!undoStack.length) return false;
      const snap = undoStack.pop();
      state.plans = snap.plans;
      state.activePlanId = snap.activePlanId;
      state.selectedNodeByPlan = snap.selectedNodeByPlan;
      persistAndNotify();
      return true;
    },
  };
}
