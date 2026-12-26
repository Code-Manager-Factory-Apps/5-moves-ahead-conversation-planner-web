const TOKEN_PREFIX = '5MA1:';
const STORAGE_SIGNAL_KEY = 'five_moves_ahead_p2p_signal_v1';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeRoomCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function randomRoomCode() {
  const bytes = new Uint8Array(6);
  if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((byte) => ROOM_CHARS[byte % ROOM_CHARS.length]).join('');
}

function encodeBase64Url(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function waitForIceGathering(pc, timeoutMs = 1500) {
  return new Promise((resolve) => {
    if (!pc || pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(resolve, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export function createP2PManager({
  deviceId,
  deviceName,
  getDeviceName,
  getActivePlan,
  isPaired,
  getAuthorizedPeers,
  onPlanReceived,
  onPeerPaired,
  onPeerUnpaired,
  onRehearsalSync,
  onStatusChange,
} = {}) {
  const ownId = String(deviceId || `device-${Math.random().toString(36).slice(2, 10)}`);
  const fallbackName = String(deviceName || 'Teammate');
  let roomCode = '';
  let role = '';
  let transport = 'broadcast';
  let consentedPlanId = null;
  let channel = null;
  let connection = null;
  let dataChannel = null;
  let lastEvent = 'Ready to pair';
  let destroyed = false;
  const peers = new Map();
  const blockedPeers = new Set();
  const listeners = new Set();

  function ownName() {
    const dynamic = typeof getDeviceName === 'function' ? getDeviceName() : null;
    return String(dynamic || fallbackName || 'Teammate');
  }

  function status() {
    const webrtcOpen = dataChannel?.readyState === 'open';
    return {
      roomCode,
      role,
      transport: webrtcOpen ? 'webrtc' : transport,
      webrtcConnected: webrtcOpen,
      paired: peers.size > 0,
      peerCount: peers.size,
      consentedPlanId,
      lastEvent,
    };
  }

  function setStatus(message) {
    lastEvent = message;
    const current = status();
    onStatusChange?.(current);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('planner:share-status', { detail: current }));
    }
  }

  function getAuthorizedForPlan(planId) {
    if (!planId) return [];
    if (typeof getAuthorizedPeers === 'function') {
      const list = getAuthorizedPeers(planId);
      return Array.isArray(list) ? list : [];
    }
    return [];
  }

  function isPeerAuthorizedForPlan(planId, peerId) {
    if (!planId || !peerId) return false;
    return getAuthorizedForPlan(planId).includes(peerId);
  }

  function sendRaw(message, preferredTransport = null) {
    const packet = {
      ...message,
      roomCode: message.roomCode ?? roomCode,
      from: ownId,
      fromName: ownName(),
      sentAt: Date.now(),
    };

    if (preferredTransport !== 'broadcast' && dataChannel?.readyState === 'open') {
      try {
        dataChannel.send(JSON.stringify(packet));
        return true;
      } catch {
        // Fall through to local room transport if available
      }
    }

    if (!roomCode) return false;
    let delivered = false;
    try {
      if (channel) {
        channel.postMessage(packet);
        delivered = true;
      }
    } catch {
      // BroadcastChannel unavailable
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          STORAGE_SIGNAL_KEY,
          JSON.stringify({ ...packet, nonce: `${Date.now()}-${Math.random()}` }),
        );
        delivered = true;
      }
    } catch {
      // Storage disabled
    }
    return delivered;
  }

  function markPaired(remote, via = transport, meta = {}) {
    const peerId = remote?.peerId || remote?.deviceId;
    if (!peerId || peerId === ownId) return null;
    const existing = peers.get(peerId);
    const now = new Date().toISOString();
    const record = {
      peerId,
      deviceId: peerId,
      deviceName: remote.deviceName || existing?.deviceName || 'Teammate',
      roomCode: remote.roomCode || roomCode || existing?.roomCode || '',
      transport: via || existing?.transport || transport,
      pairedAt: existing?.pairedAt || now,
      lastSyncedAt: now,
    };
    peers.set(peerId, record);
    if (!existing) {
      onPeerPaired?.(record, meta);
      setStatus(`Paired with ${record.deviceName} (${record.transport})`);
    } else if (meta?.autoSharePlanId) {
      onPeerPaired?.(record, meta);
    }
    return record;
  }

  function onMessage(message, via = 'broadcast') {
    if (!message || message.from === ownId || blockedPeers.has(message.from)) return;
    if (via === 'broadcast' && message.roomCode && roomCode && message.roomCode !== roomCode) return;

    if (message.type === 'hello') {
      const autoSharePlanId = role === 'host' && consentedPlanId ? consentedPlanId : null;
      markPaired(
        { peerId: message.from, deviceName: message.fromName, roomCode: message.roomCode || roomCode },
        via,
        { autoSharePlanId },
      );
      sendRaw({ type: 'hello-ack', target: message.from }, via);

      // Only send a plan if the user explicitly consented / authorized THIS peer for THIS plan.
      const plan = getActivePlan?.();
      if (plan && isPeerAuthorizedForPlan(plan.id, message.from)) {
        sendRaw({ type: 'plan', target: message.from, plan }, via);
      }
    } else if (message.type === 'hello-ack') {
      if (!message.target || message.target === ownId) {
        const autoSharePlanId = role === 'host' && consentedPlanId ? consentedPlanId : null;
        markPaired(
          { peerId: message.from, deviceName: message.fromName, roomCode: message.roomCode || roomCode },
          via,
          { autoSharePlanId },
        );
        const plan = getActivePlan?.();
        if (plan && isPeerAuthorizedForPlan(plan.id, message.from)) {
          sendRaw({ type: 'plan', target: message.from, plan }, via);
        }
      }
    } else if (message.type === 'plan' && (!message.target || message.target === ownId) && message.plan) {
      markPaired({ peerId: message.from, deviceName: message.fromName, roomCode: message.roomCode || roomCode }, via);
      onPlanReceived?.(message.plan, {
        peerId: message.from,
        deviceId: message.from,
        deviceName: message.fromName,
        transport: via,
      });
      setStatus(`Plan received from ${message.fromName || 'teammate'}`);
    } else if (message.type === 'rehearsal' && (!message.target || message.target === ownId)) {
      const known = peers.has(message.from) || isPaired?.(message.from);
      if (!known) return;
      onRehearsalSync?.(
        { ...(message.step || {}), peerId: message.from, peerName: message.fromName || 'Teammate' },
        { peerId: message.from, deviceName: message.fromName, transport: via },
      );
    } else if (message.type === 'unpair' && (!message.target || message.target === ownId)) {
      const removed = peers.get(message.from);
      blockedPeers.add(message.from);
      if (removed) {
        peers.delete(message.from);
        onPeerUnpaired?.(removed.peerId, {
          ...removed,
          remoteInitiated: true,
          peerName: message.fromName || removed.deviceName,
        });
      }
      setStatus(`${message.fromName || 'Teammate'} disconnected`);
    }
  }

  function wireDataChannel(dc, nextRole) {
    dataChannel = dc;
    role = nextRole || role || 'host';
    dc.onopen = () => {
      transport = 'webrtc';
      setStatus('Direct WebRTC connection open');
      sendRaw({ type: 'hello' }, 'webrtc');
    };
    dc.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data), 'webrtc');
      } catch {
        // Ignore malformed packets
      }
    };
    dc.onclose = () => {
      if (dataChannel === dc) dataChannel = null;
      if (!roomCode) transport = 'broadcast';
      setStatus('Direct WebRTC connection closed');
    };
  }

  function attachRoom(code, nextRole, opts = {}) {
    const normalized = normalizeRoomCode(code);
    if (!normalized || normalized.length < 6) {
      throw new Error('Room codes must contain at least 6 letters or numbers.');
    }
    closeRoom();
    roomCode = normalized;
    role = nextRole;
    consentedPlanId = nextRole === 'host' ? (opts.sharedPlanId || null) : null;
    blockedPeers.clear();
    if (dataChannel?.readyState !== 'open') {
      transport = 'broadcast';
    }
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`5ma-room-${roomCode}`);
      channel.onmessage = (event) => onMessage(event.data, 'broadcast');
    }
    if (typeof window !== 'undefined') {
      const handler = (event) => {
        if (event.key !== STORAGE_SIGNAL_KEY || !event.newValue) return;
        try {
          onMessage(JSON.parse(event.newValue), 'broadcast');
        } catch {
          // Ignore invalid signal
        }
      };
      window.addEventListener('storage', handler);
      listeners.add(() => window.removeEventListener('storage', handler));
    }
    setStatus(nextRole === 'host' ? `Local room ${roomCode} is ready` : `Joining room ${roomCode}`);
    if (nextRole === 'joiner' || nextRole === 'guest') {
      sendRaw({ type: 'hello' }, 'broadcast');
    }
    return roomCode;
  }

  function closeRoom() {
    channel?.close();
    channel = null;
    listeners.forEach((remove) => remove());
    listeners.clear();
  }

  function generateRoomCode() {
    return randomRoomCode();
  }

  function hostRoom(codeOrOpts = undefined, maybeOpts = {}) {
    let code;
    let opts = maybeOpts;
    if (codeOrOpts && typeof codeOrOpts === 'object') {
      opts = codeOrOpts;
      code = opts.roomCode || generateRoomCode();
    } else {
      code = codeOrOpts || generateRoomCode();
    }
    return attachRoom(code, 'host', opts);
  }

  function setConsentedPlanId(planId) {
    consentedPlanId = planId || null;
    setStatus(consentedPlanId ? 'Active plan consent updated for room' : 'Auto-share disabled for new peers');
  }

  function joinRoom(input) {
    const invite = decodeInviteToken(input);
    const code = invite?.roomCode || normalizeRoomCode(input);
    attachRoom(code, 'guest');
    if (invite?.plan) {
      onPlanReceived?.(invite.plan, {
        peerId: invite.deviceId || `invite-${code}`,
        deviceId: invite.deviceId || `invite-${code}`,
        deviceName: invite.deviceName || 'Invite sender',
        transport: 'invite',
      });
    }
    return { roomCode: code, invite: Boolean(invite), planReceived: Boolean(invite?.plan) };
  }

  function encodeInviteToken(plan = getActivePlan?.()) {
    if (!plan) throw new Error('An active plan is required to create an invite token.');
    return `${TOKEN_PREFIX}${encodeBase64Url({
      v: 1,
      roomCode: roomCode || generateRoomCode(),
      deviceId: ownId,
      deviceName: ownName(),
      plan,
    })}`;
  }

  function decodeInviteToken(input) {
    let value = String(input || '').trim();
    try {
      if (/^https?:/i.test(value)) {
        const url = new URL(value);
        value = url.searchParams.get('invite')
          || url.hash.replace(/^#(pair=)?/, '')
          || url.searchParams.get('room')
          || '';
      }
    } catch {
      // Not a URL
    }
    if (!value.startsWith(TOKEN_PREFIX)) return null;
    try {
      const payload = decodeBase64Url(value.slice(TOKEN_PREFIX.length));
      if (payload?.v !== 1 || !payload.plan) return null;
      return { ...payload, roomCode: normalizeRoomCode(payload.roomCode) };
    } catch {
      return null;
    }
  }

  function broadcastPlanUpdate(plan = getActivePlan?.()) {
    if (!plan) return false;
    const authorized = getAuthorizedForPlan(plan.id);
    if (authorized.length === 0) return false;
    let sentAny = false;
    for (const peerId of authorized) {
      if (sendRaw({ type: 'plan', target: peerId, plan })) {
        sentAny = true;
      }
    }
    return sentAny;
  }

  function broadcastRehearsalStep(step) {
    if (!step?.planId) return false;
    const authorized = getAuthorizedForPlan(step.planId);
    if (authorized.length === 0) return false;
    let sentAny = false;
    for (const peerId of authorized) {
      if (sendRaw({ type: 'rehearsal', target: peerId, step })) {
        sentAny = true;
      }
    }
    return sentAny;
  }

  async function createWebRtcOffer(opts = {}) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not available in this browser.');
    }
    connection?.close();
    connection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    if (opts.sharedPlanId !== undefined) {
      consentedPlanId = opts.sharedPlanId || null;
    }
    role = 'host';
    const dc = connection.createDataChannel('5ma-sync');
    wireDataChannel(dc, 'host');

    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    await waitForIceGathering(connection);
    transport = 'webrtc';
    setStatus('WebRTC offer ready — send to partner device');
    return JSON.stringify({
      v: 1,
      deviceId: ownId,
      deviceName: ownName(),
      roomCode: roomCode || generateRoomCode(),
      sdp: connection.localDescription,
    });
  }

  async function acceptWebRtcOffer(rawOffer) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not available in this browser.');
    }
    const parsed = typeof rawOffer === 'string' ? JSON.parse(rawOffer) : rawOffer;
    const description = parsed?.sdp && parsed.sdp.type ? parsed.sdp : parsed;
    if (!description?.type || !description?.sdp) {
      throw new Error('Invalid WebRTC offer format.');
    }

    connection?.close();
    connection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    role = 'guest';
    connection.ondatachannel = (event) => {
      wireDataChannel(event.channel, 'guest');
    };

    await connection.setRemoteDescription(description);
    const answer = await connection.createAnswer();
    await connection.setLocalDescription(answer);
    await waitForIceGathering(connection);
    transport = 'webrtc';
    setStatus('WebRTC answer ready — send back to host');
    return JSON.stringify({
      v: 1,
      deviceId: ownId,
      deviceName: ownName(),
      roomCode: parsed?.roomCode || roomCode || '',
      sdp: connection.localDescription,
    });
  }

  async function completeWebRtcAnswer(rawAnswer) {
    if (!connection) {
      throw new Error('Create a WebRTC offer before applying an answer.');
    }
    const parsed = typeof rawAnswer === 'string' ? JSON.parse(rawAnswer) : rawAnswer;
    const description = parsed?.sdp && parsed.sdp.type ? parsed.sdp : parsed;
    if (!description?.type || !description?.sdp) {
      throw new Error('Invalid WebRTC answer format.');
    }
    await connection.setRemoteDescription(description);
    transport = 'webrtc';
    setStatus('Connecting direct WebRTC channel…');
    return true;
  }

  function unpairPeer(peerId) {
    const record = peers.get(peerId);
    blockedPeers.add(peerId);
    sendRaw({ type: 'unpair', target: peerId });
    if (record) {
      peers.delete(peerId);
      onPeerUnpaired?.(peerId, { ...record, remoteInitiated: false });
      setStatus(`Unpaired ${record.deviceName}`);
      return true;
    }
    return false;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const id of [...peers.keys()]) unpairPeer(id);
    closeRoom();
    dataChannel?.close();
    connection?.close();
    dataChannel = null;
    connection = null;
  }

  function createRoom(opts = {}) {
    const code = hostRoom(opts);
    return { roomCode: code };
  }

  function leaveRoom() {
    closeRoom();
    roomCode = '';
    role = '';
    consentedPlanId = null;
    setStatus('Disconnected');
  }

  function getStatus() {
    return status();
  }

  function getConnectedPeers() {
    return [...peers.values()];
  }

  function sendPlanToPeer(plan, peerId) {
    if (!plan || !peerId) return false;
    if (!isPeerAuthorizedForPlan(plan.id, peerId)) return false;
    return sendRaw({ type: 'plan', plan, target: peerId });
  }

  return {
    generateRoomCode,
    encodeInviteToken,
    decodeInviteToken,
    hostRoom,
    joinRoom,
    setConsentedPlanId,
    broadcastPlanUpdate,
    broadcastRehearsalStep,
    createWebRtcOffer,
    acceptWebRtcOffer,
    completeWebRtcAnswer,
    unpairPeer,
    destroy,
    createRoom,
    leaveRoom,
    getStatus,
    getConnectedPeers,
    sendPlanToPeer,
  };
}
