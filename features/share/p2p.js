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
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function createP2PManager({
  deviceId, deviceName, getActivePlan, onPlanReceived, onPeerPaired,
  onPeerUnpaired, onRehearsalSync, onStatusChange,
} = {}) {
  const ownId = String(deviceId || `device-${Math.random().toString(36).slice(2, 10)}`);
  let ownName = String(deviceName || 'Teammate');
  let roomCode = '';
  let role = '';
  let transport = 'broadcast';
  let channel = null;
  let peer = null;
  let connection = null;
  let dataChannel = null;
  let lastEvent = 'Ready to pair';
  let destroyed = false;
  const peers = new Map();
  const blockedPeers = new Set();
  const listeners = new Set();

  function status() { return { roomCode, role, transport, paired: peers.size > 0, peerCount: peers.size, lastEvent }; }
  function setStatus(message) {
    lastEvent = message;
    onStatusChange?.(status());
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('planner:share-status', { detail: status() }));
  }
  function sendRaw(message) {
    if (dataChannel?.readyState === 'open') {
      try { dataChannel.send(JSON.stringify(message)); return true; } catch { /* use room transport */ }
    }
    if (!roomCode) return false;
    const packet = { ...message, roomCode, from: ownId, fromName: ownName, sentAt: Date.now() };
    try { channel?.postMessage(packet); } catch { /* BroadcastChannel unavailable */ }
    try { localStorage.setItem(STORAGE_SIGNAL_KEY, JSON.stringify({ ...packet, nonce: `${Date.now()}-${Math.random()}` })); } catch { /* storage disabled */ }
    return Boolean(channel || typeof localStorage !== 'undefined');
  }
  function markPaired(remote, via = transport) {
    if (!remote?.peerId || remote.peerId === ownId || peers.has(remote.peerId)) return;
    const record = { peerId: remote.peerId, deviceName: remote.deviceName || 'Teammate', roomCode, transport: via, pairedAt: new Date().toISOString(), lastSyncedAt: new Date().toISOString() };
    peers.set(record.peerId, record);
    onPeerPaired?.(record);
    setStatus(`Paired with ${record.deviceName}`);
  }
  function onMessage(message) {
    if (!message || message.from === ownId || blockedPeers.has(message.from) || (message.roomCode && roomCode && message.roomCode !== roomCode)) return;
    if (message.type === 'hello') {
      markPaired({ peerId: message.from, deviceName: message.fromName });
      sendRaw({ type: 'hello-ack', target: message.from });
      const plan = getActivePlan?.();
      if (plan) sendRaw({ type: 'plan', target: message.from, plan });
    } else if (message.type === 'hello-ack') {
      if (!message.target || message.target === ownId) markPaired({ peerId: message.from, deviceName: message.fromName });
    } else if (message.type === 'plan' && (!message.target || message.target === ownId) && message.plan) {
      markPaired({ peerId: message.from, deviceName: message.fromName });
      onPlanReceived?.(message.plan, { peerId: message.from, deviceName: message.fromName, transport });
      setStatus(`Plan received from ${message.fromName || 'teammate'}`);
    } else if (message.type === 'rehearsal' && (!message.target || message.target === ownId)) {
      onRehearsalSync?.(message.step, { peerId: message.from, deviceName: message.fromName });
    } else if (message.type === 'unpair' && (!message.target || message.target === ownId)) {
      const removed = peers.get(message.from);
      blockedPeers.add(message.from);
      if (removed) { peers.delete(message.from); onPeerUnpaired?.(removed.peerId, removed); }
      setStatus(`${message.fromName || 'Teammate'} disconnected`);
    }
  }
  function attachRoom(code, nextRole) {
    const normalized = normalizeRoomCode(code);
    if (!normalized || normalized.length < 6) throw new Error('Room codes must contain at least 6 letters or numbers.');
    closeRoom();
    roomCode = normalized;
    role = nextRole;
    blockedPeers.clear();
    transport = 'broadcast';
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`5ma-room-${roomCode}`);
      channel.onmessage = (event) => onMessage(event.data);
    }
    if (typeof window !== 'undefined') {
      const handler = (event) => {
        if (event.key !== STORAGE_SIGNAL_KEY || !event.newValue) return;
        try { onMessage(JSON.parse(event.newValue)); } catch { /* ignore invalid signal */ }
      };
      window.addEventListener('storage', handler);
      listeners.add(() => window.removeEventListener('storage', handler));
    }
    setStatus(nextRole === 'host' ? `Room ${roomCode} is ready` : `Joining room ${roomCode}`);
    if (nextRole === 'joiner' || nextRole === 'guest') sendRaw({ type: 'hello' });
    return roomCode;
  }
  function closeRoom() {
    channel?.close(); channel = null;
    listeners.forEach((remove) => remove()); listeners.clear();
  }
  function generateRoomCode() { return randomRoomCode(); }
  function hostRoom(code = generateRoomCode()) { return attachRoom(code, 'host'); }
  function joinRoom(input) {
    const invite = decodeInviteToken(input);
    const code = invite?.roomCode || normalizeRoomCode(input);
    attachRoom(code, 'guest');
    if (invite?.plan) onPlanReceived?.(invite.plan, { peerId: invite.deviceId || `invite-${code}`, deviceName: invite.deviceName || 'Invite sender', transport: 'invite' });
    return { roomCode: code, invite: Boolean(invite), planReceived: Boolean(invite?.plan) };
  }
  function encodeInviteToken(plan = getActivePlan?.()) {
    if (!plan) throw new Error('An active plan is required to create an invite token.');
    return `${TOKEN_PREFIX}${encodeBase64Url({ v: 1, roomCode: roomCode || generateRoomCode(), deviceId: ownId, deviceName: ownName, plan })}`;
  }
  function decodeInviteToken(input) {
    let value = String(input || '').trim();
    try {
      if (/^https?:/i.test(value)) {
        const url = new URL(value);
        value = url.searchParams.get('invite') || url.hash.replace(/^#/, '') || url.searchParams.get('room') || '';
      }
    } catch { /* not a URL */ }
    if (!value.startsWith(TOKEN_PREFIX)) return null;
    try {
      const payload = decodeBase64Url(value.slice(TOKEN_PREFIX.length));
      if (payload?.v !== 1 || !payload.plan) return null;
      return { ...payload, roomCode: normalizeRoomCode(payload.roomCode) };
    } catch { return null; }
  }
  function broadcastPlanUpdate(plan = getActivePlan?.()) {
    return plan ? sendRaw({ type: 'plan', plan }) : false;
  }
  function broadcastRehearsalStep(step) { return sendRaw({ type: 'rehearsal', step }); }
  async function createWebRtcOffer() {
    if (typeof RTCPeerConnection === 'undefined') throw new Error('WebRTC is not available in this browser.');
    connection?.close();
    connection = new RTCPeerConnection();
    dataChannel = connection.createDataChannel('5ma-sync');
    dataChannel.onmessage = (event) => { try { onMessage(JSON.parse(event.data)); } catch { /* ignore invalid packets */ } };
    await connection.setLocalDescription(await connection.createOffer());
    await new Promise((resolve) => {
      if (connection.iceGatheringState === 'complete') return resolve();
      const timer = setTimeout(resolve, 1200);
      connection.addEventListener('icegatheringstatechange', () => { if (connection.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
    });
    transport = 'webrtc';
    return JSON.stringify(connection.localDescription);
  }
  async function acceptWebRtcOffer(offer) {
    if (typeof RTCPeerConnection === 'undefined') throw new Error('WebRTC is not available in this browser.');
    connection?.close();
    connection = new RTCPeerConnection();
    connection.ondatachannel = (event) => {
      dataChannel = event.channel;
      dataChannel.onmessage = (message) => { try { onMessage(JSON.parse(message.data)); } catch { /* ignore invalid packets */ } };
      markPaired(peer || { peerId: 'manual-webrtc-peer', deviceName: 'Teammate' }, 'webrtc');
    };
    const description = typeof offer === 'string' ? JSON.parse(offer) : offer;
    await connection.setRemoteDescription(description);
    await connection.setLocalDescription(await connection.createAnswer());
    await new Promise((resolve) => {
      if (connection.iceGatheringState === 'complete') return resolve();
      const timer = setTimeout(resolve, 1200);
      connection.addEventListener('icegatheringstatechange', () => { if (connection.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
    });
    transport = 'webrtc';
    return JSON.stringify(connection.localDescription);
  }
  async function completeWebRtcAnswer(answer) {
    if (!connection) throw new Error('Create a WebRTC offer before applying an answer.');
    await connection.setRemoteDescription(typeof answer === 'string' ? JSON.parse(answer) : answer);
    transport = 'webrtc';
    peer = { peerId: 'manual-webrtc-peer', deviceName: 'Teammate' };
    return true;
  }
  function unpairPeer(peerId) {
    const record = peers.get(peerId);
    if (!record) return false;
    blockedPeers.add(peerId);
    sendRaw({ type: 'unpair', target: peerId });
    peers.delete(peerId);
    onPeerUnpaired?.(peerId, record);
    setStatus(`Unpaired ${record.deviceName}`);
    return true;
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const id of [...peers.keys()]) unpairPeer(id);
    closeRoom();
    dataChannel?.close(); connection?.close();
    dataChannel = null; connection = null;
  }

  // Compatibility surface for the current Share view.
  function createRoom() { const code = hostRoom(); return { roomCode: code }; }
  function leaveRoom() { closeRoom(); roomCode = ''; role = ''; setStatus('Disconnected'); }
  function getStatus() { return status(); }
  function sendPlanToPeer(plan, peerId) { return sendRaw({ type: 'plan', plan, target: peerId }); }

  return {
    generateRoomCode, encodeInviteToken, decodeInviteToken, hostRoom, joinRoom,
    broadcastPlanUpdate, broadcastRehearsalStep, createWebRtcOffer,
    acceptWebRtcOffer, completeWebRtcAnswer, unpairPeer, destroy,
    createRoom, leaveRoom, getStatus, sendPlanToPeer,
  };
}
