const CHANNEL_NAME = '5moves-p2p-v1';
const RELAY_STORAGE_KEY = '5moves:p2p-relay:v1';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(input) {
  return String(input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

/**
 * Server-free Peer-to-Peer pairing, plan transfer, rehearsal sync, and reciprocal unpair manager.
 * Uses BroadcastChannel + localStorage event relay fallback, with explicit authorization checks.
 */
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
}) {
  let activeRoomCode = null;
  let roomRole = null; // 'host' | 'guest' | null
  let autoSharePlanIdOnPair = null;
  let lastEvent = 'Offline — not connected to any room.';
  const seenMessageIds = new Set();

  let bc = null;
  if (typeof window.BroadcastChannel === 'function') {
    try {
      bc = new window.BroadcastChannel(CHANNEL_NAME);
    } catch {
      bc = null;
    }
  }

  function currentName() {
    return (typeof getDeviceName === 'function' ? getDeviceName() : null) || deviceName || 'Planner Device';
  }

  function emitStatus(message) {
    if (message) lastEvent = message;
    onStatusChange?.(getStatus());
  }

  function getStatus() {
    return {
      roomCode: activeRoomCode,
      role: roomRole,
      autoSharePlanId: autoSharePlanIdOnPair,
      lastEvent,
      transport: bc ? 'BroadcastChannel + Local Relay' : 'Local Relay',
    };
  }

  function postEnvelope(envelope) {
    const msg = {
      protocol: CHANNEL_NAME,
      msgId: `${deviceId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      senderId: deviceId,
      senderName: currentName(),
      ...envelope,
    };
    seenMessageIds.add(msg.msgId);
    if (seenMessageIds.size > 300) {
      const first = seenMessageIds.values().next().value;
      seenMessageIds.delete(first);
    }

    if (bc) {
      try {
        bc.postMessage(msg);
      } catch {
        // ignore
      }
    }
    try {
      window.localStorage.setItem(RELAY_STORAGE_KEY, JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  function handleIncoming(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.protocol !== CHANNEL_NAME) return;
    if (!msg.msgId || seenMessageIds.has(msg.msgId)) return;
    seenMessageIds.add(msg.msgId);
    if (msg.senderId === deviceId) return;
    if (msg.targetPeerId && msg.targetPeerId !== deviceId) return;

    const senderPeer = {
      deviceId: msg.senderId,
      deviceName: msg.senderName || 'Partner Device',
      roomCode: msg.roomCode || activeRoomCode || '',
      pairedAt: new Date().toISOString(),
    };

    switch (msg.type) {
      case 'pair-request': {
        if (roomRole !== 'host' || !activeRoomCode || msg.roomCode !== activeRoomCode) return;
        onPeerPaired?.(senderPeer, { autoSharePlanId: autoSharePlanIdOnPair });
        postEnvelope({
          type: 'pair-accept',
          roomCode: activeRoomCode,
          targetPeerId: msg.senderId,
        });
        emitStatus(`Paired with ${senderPeer.deviceName} in room ${activeRoomCode}.`);

        // If host explicitly consented to share the active plan for this room, send it now!
        if (autoSharePlanIdOnPair) {
          const plan = getActivePlan?.();
          if (plan && plan.id === autoSharePlanIdOnPair) {
            const authorized = typeof getAuthorizedPeers === 'function'
              ? getAuthorizedPeers(plan.id)
              : [];
            if (authorized.includes(msg.senderId)) {
              window.setTimeout(() => {
                postEnvelope({
                  type: 'plan-transfer',
                  roomCode: activeRoomCode,
                  targetPeerId: msg.senderId,
                  payload: { plan },
                });
                emitStatus(`Sent “${plan.setup?.title || 'Plan'}” to ${senderPeer.deviceName}.`);
              }, 60);
            }
          }
        }
        break;
      }

      case 'pair-accept': {
        if (roomRole !== 'guest' || !activeRoomCode || msg.roomCode !== activeRoomCode) return;
        onPeerPaired?.(senderPeer, { autoSharePlanId: null });
        emitStatus(`Connected to ${senderPeer.deviceName} in room ${activeRoomCode}.`);
        break;
      }

      case 'plan-transfer': {
        const authorized = typeof isPaired === 'function' ? isPaired(msg.senderId) : false;
        if (!authorized) {
          emitStatus(`Rejected unauthorized plan transfer from ${senderPeer.deviceName}.`);
          return;
        }
        if (msg.payload && msg.payload.plan) {
          onPlanReceived?.(msg.payload.plan, senderPeer);
          emitStatus(`Received plan from ${senderPeer.deviceName}.`);
        }
        break;
      }

      case 'rehearsal-step': {
        const authorized = typeof isPaired === 'function' ? isPaired(msg.senderId) : false;
        if (!authorized) return;
        if (msg.payload && msg.payload.step) {
          onRehearsalSync?.({
            ...msg.payload.step,
            senderId: msg.senderId,
            senderName: senderPeer.deviceName,
          });
        }
        break;
      }

      case 'peer-unpair': {
        if (typeof isPaired === 'function' && isPaired(msg.senderId)) {
          onPeerUnpaired?.(msg.senderId, { remoteInitiated: true, peerName: senderPeer.deviceName });
          emitStatus(`${senderPeer.deviceName} unpaired from this device.`);
        }
        break;
      }

      default:
        break;
    }
  }

  const onBcMessage = (event) => handleIncoming(event.data);
  const onStorageEvent = (event) => {
    if (event.key !== RELAY_STORAGE_KEY || !event.newValue) return;
    try {
      handleIncoming(JSON.parse(event.newValue));
    } catch {
      // ignore malformed relay entries
    }
  };

  if (bc) bc.addEventListener('message', onBcMessage);
  window.addEventListener('storage', onStorageEvent);

  function createRoom({ sharePlanId = null } = {}) {
    activeRoomCode = generateRoomCode();
    roomRole = 'host';
    autoSharePlanIdOnPair = sharePlanId || null;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${activeRoomCode}#share`;
    emitStatus(`Room ${activeRoomCode} is open and waiting for a partner.`);
    return { roomCode: activeRoomCode, shareUrl };
  }

  function joinRoom(rawCode) {
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      return { ok: false, error: 'Enter a valid room code (at least 4 characters).' };
    }
    activeRoomCode = code;
    roomRole = 'guest';
    autoSharePlanIdOnPair = null;
    postEnvelope({
      type: 'pair-request',
      roomCode: code,
    });
    emitStatus(`Pairing request sent to room ${code}…`);
    return { ok: true, roomCode: code };
  }

  function leaveRoom() {
    activeRoomCode = null;
    roomRole = null;
    autoSharePlanIdOnPair = null;
    emitStatus('Closed active pairing room.');
  }

  function sendPlanToPeer(plan, peerId) {
    if (!plan || !peerId) return false;
    if (typeof isPaired === 'function' && !isPaired(peerId)) return false;
    const authorized = typeof getAuthorizedPeers === 'function'
      ? getAuthorizedPeers(plan.id)
      : [];
    if (!authorized.includes(peerId)) return false;

    postEnvelope({
      type: 'plan-transfer',
      roomCode: activeRoomCode || '',
      targetPeerId: peerId,
      payload: { plan },
    });
    emitStatus(`Sent “${plan.setup?.title || 'Plan'}” to paired device.`);
    return true;
  }

  function broadcastPlanUpdate(plan) {
    if (!plan || !plan.id) return 0;
    const authorized = typeof getAuthorizedPeers === 'function'
      ? getAuthorizedPeers(plan.id)
      : [];
    if (!authorized.length) return 0;
    let sent = 0;
    for (const peerId of authorized) {
      if (sendPlanToPeer(plan, peerId)) sent += 1;
    }
    return sent;
  }

  function broadcastRehearsalStep(step) {
    if (!step || !step.planId) return 0;
    const authorized = typeof getAuthorizedPeers === 'function'
      ? getAuthorizedPeers(step.planId)
      : [];
    if (!authorized.length) return 0;
    let sent = 0;
    for (const peerId of authorized) {
      if (typeof isPaired === 'function' && !isPaired(peerId)) continue;
      postEnvelope({
        type: 'rehearsal-step',
        roomCode: activeRoomCode || '',
        targetPeerId: peerId,
        payload: { step },
      });
      sent += 1;
    }
    return sent;
  }

  function unpairPeer(peerId) {
    if (!peerId) return false;
    postEnvelope({
      type: 'peer-unpair',
      roomCode: activeRoomCode || '',
      targetPeerId: peerId,
    });
    onPeerUnpaired?.(peerId, { remoteInitiated: false });
    emitStatus('Unpaired device and revoked plan sync access.');
    return true;
  }

  function destroy() {
    if (bc) {
      bc.removeEventListener('message', onBcMessage);
      bc.close();
    }
    window.removeEventListener('storage', onStorageEvent);
  }

  return {
    createRoom,
    joinRoom,
    leaveRoom,
    sendPlanToPeer,
    broadcastPlanUpdate,
    broadcastRehearsalStep,
    unpairPeer,
    getStatus,
    destroy,
  };
}
