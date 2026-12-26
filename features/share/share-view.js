import { renderQrSvg } from '../../shared/qr.js';
import { escapeHtml } from '../../shared/tree-utils.js';
import { normalizeRoomCode } from './p2p.js';

export function initShareView({ rootEl, store, p2p, onNavigateTree, onToast }) {
  let joinCodeDraft = '';
  let shareConsentChecked = true; // explicit room consent checkbox visible to user before clicking Create Room
  let latestStatus = p2p.getStatus();

  // Support QR / deep-link ?room=CODE
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = normalizeRoomCode(params.get('room'));
    if (urlRoom) joinCodeDraft = urlRoom;
  } catch {
    // ignore
  }

  window.addEventListener('planner:share-status', (event) => {
    latestStatus = event.detail || p2p.getStatus();
    render();
  });

  function render() {
    const state = store.getState();
    const activePlan = store.getActivePlan();
    const status = p2p.getStatus();
    latestStatus = status;

    const pairedDevices = state.pairedDevices || [];
    const authorizedPeers = activePlan ? store.getAuthorizedPeersForPlan(activePlan.id) : [];
    const isPlanShared = Boolean(activePlan?.sharing?.enabled && authorizedPeers.length > 0);
    const isOwner = activePlan?.ownership?.ownerDeviceId === state.deviceId;
    const shareUrl = status.roomCode
      ? `${window.location.origin}${window.location.pathname}?room=${status.roomCode}#share`
      : '';

    rootEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:1.25rem;">
        <div class="share-grid">
          <!-- Host / Share Plan Card -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title" style="margin:0;">1. Host a Room &amp; Share Plan</h2>
                <p class="muted">Generate a short room code and QR code to pair directly without a server.</p>
              </div>
            </div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.9rem;">
              ${activePlan ? `
                <div class="consent-box">
                  <div class="tree-node-meta" style="margin-bottom:0.35rem;">
                    <span class="badge ${isOwner ? 'speaker-badge speaker-me' : 'tactic-tag'}">
                      ${isOwner ? 'Owned by this device' : `Shared by ${escapeHtml(activePlan.ownership?.receivedFromDeviceName || 'Partner')}`}
                    </span>
                    <span class="badge ${isPlanShared ? 'likelihood-likely' : ''}">
                      ${isPlanShared ? `Synced with ${authorizedPeers.length} peer${authorizedPeers.length === 1 ? '' : 's'}` : 'Private (Not syncing)'}
                    </span>
                  </div>
                  <strong style="font-size:0.92rem; display:block; margin-bottom:0.4rem;">
                    Active Plan: ${escapeHtml(activePlan.setup.title)}
                  </strong>
                  <label class="consent-checkbox-label" for="share-consent-toggle">
                    <input
                      type="checkbox"
                      id="share-consent-toggle"
                      ${shareConsentChecked ? 'checked' : ''}
                    >
                    <span>
                      <strong>Per-plan sharing consent:</strong> Allow sharing “${escapeHtml(activePlan.setup.title)}” and its live rehearsal progress with peers who join this room.
                    </span>
                  </label>
                </div>
              ` : `
                <p class="muted">Create a plan in Setup first to share it.</p>
              `}

              ${status.roomCode && status.role === 'host' ? `
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:1rem;">
                  <div class="qr-box" aria-label="Room pairing QR code">
                    ${renderQrSvg(shareUrl, 148)}
                  </div>
                  <div style="display:flex; flex-direction:column; gap:0.55rem; flex:1; min-width:170px;">
                    <span class="field-label">Room Code</span>
                    <div class="room-code-display" id="active-room-code" data-room-code="${escapeHtml(status.roomCode)}">
                      <span>${escapeHtml(status.roomCode)}</span>
                    </div>
                    <p class="muted" style="font-size:0.8rem;">
                      Share this code with your partner so they can join from their Share P2P tab.
                    </p>
                    <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm" id="copy-room-code-btn">Copy Code</button>
                      <button type="button" class="btn btn-ghost btn-sm" id="close-room-btn">Close Room</button>
                    </div>
                  </div>
                </div>
              ` : `
                <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-primary" id="create-room-btn">
                    Create Room Code
                  </button>
                </div>
              `}

              ${activePlan && pairedDevices.length > 0 ? `
                <div style="border-top:1px solid var(--bg-subtle); padding-top:0.75rem; display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                  <span style="font-size:0.82rem; color:var(--ink-secondary);">
                    Ready to send to ${pairedDevices.length} paired device${pairedDevices.length === 1 ? '' : 's'}.
                  </span>
                  <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-sm" id="send-active-plan-btn">
                      Send Active Plan Now
                    </button>
                    ${isPlanShared ? `
                      <button type="button" class="btn btn-secondary btn-sm" id="revoke-plan-sync-btn">
                        Stop Syncing This Plan
                      </button>
                    ` : ''}
                  </div>
                </div>
              ` : ''}
            </div>
          </div>

          <!-- Join Room Card -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title" style="margin:0;">2. Join a Room</h2>
                <p class="muted">Enter a teammate’s room code to pair and receive their shared conversation plan.</p>
              </div>
            </div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.9rem;">
              <form id="join-room-form" class="form-grid">
                <div class="field">
                  <label class="field-label" for="join-room-code">Room Code</label>
                  <input
                    id="join-room-code"
                    name="roomCode"
                    class="input"
                    type="text"
                    maxlength="10"
                    autocomplete="off"
                    placeholder="e.g., K7M9P2"
                    style="font-family:var(--font-mono); font-size:1.05rem; letter-spacing:0.12em; text-transform:uppercase;"
                    value="${escapeHtml(joinCodeDraft)}"
                  >
                  <span class="field-hint">Incoming plans are validated for structure and never overwrite your locally owned plans.</span>
                </div>
                <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
                  <button type="submit" class="btn btn-primary" id="join-room-btn">
                    Join Room
                  </button>
                  ${status.roomCode && status.role === 'guest' ? `
                    <button type="button" class="btn btn-ghost btn-sm" id="leave-guest-room-btn">Disconnect Room</button>
                  ` : ''}
                </div>
              </form>

              <div class="status-banner" role="status" aria-live="polite">
                <strong>Connection Status:</strong> ${escapeHtml(latestStatus.lastEvent || 'Ready to pair')}
              </div>
            </div>
          </div>
        </div>

        <!-- Paired Devices & Ownership Controls -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title" style="margin:0;">Paired Devices &amp; Privacy Controls</h2>
              <p class="muted">Unpairing removes the connection on both devices and immediately stops plan &amp; rehearsal sync.</p>
            </div>
            <form id="device-name-form" style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
              <label class="field-label" for="device-name-input" style="font-size:0.8rem;">This device:</label>
              <input
                id="device-name-input"
                class="input"
                type="text"
                maxlength="50"
                style="width:170px; padding:0.35rem 0.55rem; font-size:0.82rem;"
                value="${escapeHtml(state.deviceName)}"
              >
              <button type="submit" class="btn btn-secondary btn-sm">Rename</button>
            </form>
          </div>
          <div class="card-body">
            ${pairedDevices.length === 0 ? `
              <p class="muted">No devices paired yet. Create a room code or join a partner’s room above.</p>
            ` : `
              <div class="paired-devices-list">
                ${pairedDevices.map((peer) => {
                  const synced = activePlan ? store.isPlanSharedWithPeer(activePlan.id, peer.deviceId) : false;
                  return `
                    <div class="device-row" data-peer-id="${escapeHtml(peer.deviceId)}">
                      <div>
                        <div class="tree-node-meta" style="margin-bottom:0.2rem;">
                          <span class="badge speaker-badge speaker-me">Paired</span>
                          ${peer.roomCode ? `<span class="badge">Room ${escapeHtml(peer.roomCode)}</span>` : ''}
                          ${synced ? '<span class="badge tactic-tag">Active plan synced</span>' : ''}
                        </div>
                        <strong style="font-size:0.92rem;">${escapeHtml(peer.deviceName)}</strong>
                        <div class="muted" style="font-size:0.76rem;">ID: ${escapeHtml(peer.deviceId)}</div>
                      </div>
                      <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                        ${activePlan ? `
                          <button type="button" class="btn btn-secondary btn-sm" data-send-to-peer="${escapeHtml(peer.deviceId)}">
                            Send Active Plan
                          </button>
                        ` : ''}
                        <button type="button" class="btn btn-danger btn-sm" data-unpair-peer="${escapeHtml(peer.deviceId)}">
                          Unpair
                        </button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}

            <details style="margin-top:1.1rem; border-top:1px solid var(--bg-subtle); padding-top:0.85rem;">
              <summary style="cursor:pointer; font-size:0.85rem; font-weight:600; color:var(--primary);">
                Manual Offline Transfer (for separate devices without a shared browser session)
              </summary>
              <div style="margin-top:0.75rem; display:grid; gap:0.75rem;">
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" id="copy-offline-packet-btn" ${activePlan ? '' : 'disabled'}>
                    Copy Active Plan JSON Packet
                  </button>
                </div>
                <form id="import-offline-form" class="form-grid">
                  <div class="field">
                    <label class="field-label" for="offline-packet-input">Import Validated Plan JSON</label>
                    <textarea id="offline-packet-input" class="textarea" rows="3" placeholder="Paste a copied plan JSON packet here…"></textarea>
                  </div>
                  <div>
                    <button type="submit" class="btn btn-secondary btn-sm">Validate &amp; Import Plan</button>
                  </div>
                </form>
              </div>
            </details>
          </div>
        </div>
      </div>
    `;

    bindEvents(activePlan, status);
  }

  function bindEvents(activePlan, status) {
    rootEl.querySelector('#share-consent-toggle')?.addEventListener('change', (e) => {
      shareConsentChecked = e.target.checked;
      if (activePlan && !shareConsentChecked) {
        store.setPlanSharingConsent(activePlan.id, false, []);
      }
    });

    rootEl.querySelector('#create-room-btn')?.addEventListener('click', () => {
      const sharePlanId = (activePlan && shareConsentChecked) ? activePlan.id : null;
      const room = p2p.createRoom({ sharePlanId });
      onToast?.(`Room ${room.roomCode} created. Share the code with your partner.`, 'success');
      render();
    });

    rootEl.querySelector('#copy-room-code-btn')?.addEventListener('click', async () => {
      if (!status.roomCode) return;
      try {
        await navigator.clipboard.writeText(status.roomCode);
        onToast?.(`Copied room code ${status.roomCode}.`, 'success');
      } catch {
        onToast?.(`Room code is ${status.roomCode}.`, 'info');
      }
    });

    rootEl.querySelector('#close-room-btn')?.addEventListener('click', () => {
      p2p.leaveRoom();
      render();
    });

    rootEl.querySelector('#leave-guest-room-btn')?.addEventListener('click', () => {
      p2p.leaveRoom();
      render();
    });

    const joinInput = rootEl.querySelector('#join-room-code');
    joinInput?.addEventListener('input', (e) => {
      joinCodeDraft = normalizeRoomCode(e.target.value);
    });

    rootEl.querySelector('#join-room-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = normalizeRoomCode(joinInput?.value || joinCodeDraft);
      joinCodeDraft = code;
      const res = p2p.joinRoom(code);
      if (!res.ok) {
        onToast?.(res.error, 'warn');
        joinInput?.focus();
      } else {
        onToast?.(`Joining room ${res.roomCode}…`, 'info');
        render();
      }
    });

    rootEl.querySelector('#send-active-plan-btn')?.addEventListener('click', () => {
      if (!activePlan) return;
      const pairedIds = store.getState().pairedDevices.map((d) => d.deviceId);
      if (!pairedIds.length) {
        onToast?.('Pair a device first before sending a plan.', 'warn');
        return;
      }
      store.setPlanSharingConsent(activePlan.id, true, pairedIds);
      const sent = p2p.broadcastPlanUpdate(store.getPlanById(activePlan.id));
      onToast?.(`Sent “${activePlan.setup.title}” to ${sent} paired device${sent === 1 ? '' : 's'}.`, 'success');
    });

    rootEl.querySelector('#revoke-plan-sync-btn')?.addEventListener('click', () => {
      if (!activePlan) return;
      store.setPlanSharingConsent(activePlan.id, false, []);
      shareConsentChecked = false;
      onToast?.(`Stopped syncing “${activePlan.setup.title}”. It is private again.`, 'info');
    });

    rootEl.querySelectorAll('[data-send-to-peer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activePlan) return;
        const peerId = btn.dataset.sendToPeer;
        store.authorizePeerForPlan(activePlan.id, peerId);
        const ok = p2p.sendPlanToPeer(store.getPlanById(activePlan.id), peerId);
        if (ok) {
          onToast?.(`Sent “${activePlan.setup.title}” to paired device.`, 'success');
        }
      });
    });

    rootEl.querySelectorAll('[data-unpair-peer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const peerId = btn.dataset.unpairPeer;
        p2p.unpairPeer(peerId);
        onToast?.('Unpaired device on both sides.', 'info');
      });
    });

    rootEl.querySelector('#device-name-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = rootEl.querySelector('#device-name-input');
      const nextName = input?.value?.trim();
      if (nextName) {
        store.setDeviceName(nextName);
        onToast?.(`Device renamed to “${nextName}”.`, 'success');
      }
    });

    rootEl.querySelector('#copy-offline-packet-btn')?.addEventListener('click', async () => {
      if (!activePlan) return;
      const packet = JSON.stringify({
        protocol: '5moves-offline-packet-v1',
        plan: activePlan,
      });
      try {
        await navigator.clipboard.writeText(packet);
        onToast?.('Copied plan JSON packet to clipboard.', 'success');
      } catch {
        onToast?.('Clipboard unavailable in this browser context.', 'warn');
      }
    });

    rootEl.querySelector('#import-offline-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = rootEl.querySelector('#offline-packet-input')?.value?.trim();
      if (!raw) {
        onToast?.('Paste a plan JSON packet first.', 'warn');
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        const planCandidate = parsed.plan || parsed;
        const result = store.upsertSharedPlan(planCandidate, {
          manualImport: true,
          deviceId: planCandidate?.ownership?.ownerDeviceId || 'offline-import',
          deviceName: planCandidate?.ownership?.ownerDeviceName || 'Imported Packet',
        });
        if (!result.ok) {
          onToast?.(`Import rejected: ${result.error}`, 'error');
          return;
        }
        store.setActivePlan(result.plan.id);
        onToast?.(
          result.conflictRenamed
            ? `Imported “${result.plan.setup.title}” as a separate shared copy to protect your local plan.`
            : `Imported “${result.plan.setup.title}”.`,
          'success',
        );
        onNavigateTree?.();
      } catch {
        onToast?.('Invalid JSON format. Could not import plan.', 'error');
      }
    });
  }

  return { render };
}
