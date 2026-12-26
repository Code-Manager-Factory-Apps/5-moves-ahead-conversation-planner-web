import { renderQrSvg } from './qr.js';
import { normalizeRoomCode } from './p2p.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function copyText(value) {
  if (!value) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  textarea.remove();
  return ok;
}

export function initShareView({ rootEl, store, p2p, onNavigateTree, onToast }) {
  if (!rootEl) throw new TypeError('initShareView requires rootEl');

  let joinInputDraft = '';
  let webrtcOfferDraft = '';
  let webrtcAnswerDraft = '';
  let webrtcRemoteOfferInput = '';
  let webrtcRemoteAnswerInput = '';
  let inviteTokenDraft = '';

  window.addEventListener('planner:share-status', () => {
    if (!rootEl.hidden) render();
  });

  function buildPairUrl(roomCode) {
    if (!roomCode) return '';
    return `${window.location.origin}${window.location.pathname}#pair=${encodeURIComponent(roomCode)}`;
  }

  function render() {
    const state = store.getState();
    const activePlan = store.getActivePlan();
    const status = p2p.getStatus ? p2p.getStatus() : {
      roomCode: '',
      role: '',
      transport: 'broadcast',
      paired: false,
      peerCount: 0,
      lastEvent: 'Ready to pair',
    };
    const pairedDevices = Array.isArray(state.pairedDevices) ? state.pairedDevices : [];
    const pairUrl = buildPairUrl(status.roomCode);

    rootEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:1.25rem;">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title" style="margin:0;">Serverless P2P Share &amp; Sync</h2>
              <p class="muted">Pair directly with a teammate using a QR code, room code, or invite token — no server or account required.</p>
            </div>
            <span class="badge">${escapeHtml(status.lastEvent || 'Ready')}</span>
          </div>
          <div class="card-body" style="display:flex; flex-wrap:wrap; align-items:flex-end; gap:0.75rem;">
            <div class="field" style="flex:1; min-width:200px;">
              <label class="field-label" for="share-device-name">This Device Name</label>
              <input
                id="share-device-name"
                type="text"
                class="input"
                maxlength="80"
                value="${escapeHtml(state.deviceName || 'This Device')}"
                placeholder="e.g., Alex's Phone"
              >
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="save-device-name-btn">Save Name</button>
          </div>
        </div>

        <div class="share-grid">
          <!-- Host Room Card -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="section-title" style="margin:0;">1. Host a Room</h3>
                <p class="muted">Share your active plan and rehearse together in real time.</p>
              </div>
            </div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.9rem;">
              ${activePlan ? `
                <div class="consent-box">
                  <strong style="display:block; font-size:0.92rem;">Active Plan: ${escapeHtml(activePlan.setup?.title || 'Untitled Plan')}</strong>
                  <span class="muted" style="font-size:0.82rem;">
                    ${activePlan.sharedFrom ? `Shared from ${escapeHtml(activePlan.sharedFrom)}` : 'Private on this device until you host or send.'}
                  </span>
                </div>
              ` : '<p class="muted">Create a plan in Setup first to share it.</p>'}

              ${status.roomCode && status.role === 'host' ? `
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:1rem;">
                  <div class="qr-box" aria-label="Room pairing QR code">
                    ${renderQrSvg(pairUrl, { size: 156 })}
                  </div>
                  <div style="display:flex; flex-direction:column; gap:0.55rem; flex:1; min-width:175px;">
                    <span class="field-label">Room Code</span>
                    <div class="room-code-display" id="active-room-code" data-room-code="${escapeHtml(status.roomCode)}">
                      <span>${escapeHtml(status.roomCode)}</span>
                    </div>
                    <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm" id="copy-room-code-btn">Copy Code</button>
                      <button type="button" class="btn btn-secondary btn-sm" id="copy-pair-link-btn">Copy Pair Link</button>
                      <button type="button" class="btn btn-ghost btn-sm" id="close-room-btn">Close Room</button>
                    </div>
                  </div>
                </div>
              ` : `
                <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-primary" id="host-room-btn">Host Room</button>
                </div>
              `}

              ${activePlan ? `
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap; border-top:1px solid var(--bg-subtle); padding-top:0.75rem;">
                  <button type="button" class="btn btn-secondary btn-sm" id="copy-invite-token-btn">
                    Generate &amp; Copy Invite Token
                  </button>
                  ${status.roomCode ? `
                    <button type="button" class="btn btn-primary btn-sm" id="broadcast-plan-btn">
                      Send Active Plan
                    </button>
                  ` : ''}
                </div>
                ${inviteTokenDraft ? `
                  <div class="field">
                    <label class="field-label" for="invite-token-output">Offline Invite Token (includes plan)</label>
                    <textarea id="invite-token-output" class="textarea" rows="2" readonly>${escapeHtml(inviteTokenDraft)}</textarea>
                  </div>
                ` : ''}
              ` : ''}
            </div>
          </div>

          <!-- Join Room Card -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="section-title" style="margin:0;">2. Join a Room</h3>
                <p class="muted">Enter a teammate's room code, #pair= link, or 5MA1: invite token.</p>
              </div>
            </div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.85rem;">
              <form id="join-room-form" class="form-grid" novalidate>
                <div class="field">
                  <label class="field-label" for="join-room-input">Room Code or Invite Token</label>
                  <input
                    id="join-room-input"
                    type="text"
                    class="input"
                    placeholder="e.g., AB12CD or 5MA1:..."
                    value="${escapeHtml(joinInputDraft)}"
                  >
                </div>
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                  <button type="submit" class="btn btn-primary" id="join-room-btn">Join Room</button>
                  ${activePlan ? `
                    <button type="button" class="btn btn-secondary" id="share-open-tree-btn">Open Active Tree</button>
                  ` : ''}
                </div>
              </form>

              ${status.roomCode && status.role === 'guest' ? `
                <div class="consent-box">
                  <strong>Joined room ${escapeHtml(status.roomCode)}</strong>
                  <p class="muted" style="margin:0.25rem 0 0; font-size:0.82rem;">
                    Connected via ${escapeHtml(status.transport)}. Waiting for host updates or syncing live.
                  </p>
                </div>
              ` : ''}
            </div>
          </div>
        </div>

        <!-- Optional WebRTC Manual Drawer -->
        <details class="card" ${webrtcOfferDraft || webrtcAnswerDraft ? 'open' : ''}>
          <summary class="card-header" style="cursor:pointer;">
            <div>
              <h3 class="section-title" style="margin:0;">Optional: Manual WebRTC Pairing (Cross-Device)</h3>
              <p class="muted" style="margin:0.2rem 0 0;">Exchange a copy-paste offer &amp; answer to connect two separate browsers/devices directly.</p>
            </div>
          </summary>
          <div class="card-body two-col-grid">
            <div class="form-grid">
              <strong style="font-size:0.9rem;">Host: Create Offer &amp; Apply Answer</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="webrtc-create-offer-btn">Create WebRTC Offer</button>
              ${webrtcOfferDraft ? `
                <div class="field">
                  <label class="field-label" for="webrtc-offer-out">Offer (copy to partner)</label>
                  <textarea id="webrtc-offer-out" class="textarea" rows="3" readonly>${escapeHtml(webrtcOfferDraft)}</textarea>
                  <button type="button" class="btn btn-ghost btn-sm" id="copy-webrtc-offer-btn">Copy Offer</button>
                </div>
              ` : ''}
              <div class="field">
                <label class="field-label" for="webrtc-answer-in">Paste Partner's Answer</label>
                <textarea id="webrtc-answer-in" class="textarea" rows="2" placeholder="Paste JSON answer...">${escapeHtml(webrtcRemoteAnswerInput)}</textarea>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="webrtc-complete-btn">Complete Connection</button>
            </div>

            <div class="form-grid">
              <strong style="font-size:0.9rem;">Guest: Accept Offer &amp; Send Answer</strong>
              <div class="field">
                <label class="field-label" for="webrtc-offer-in">Paste Host's Offer</label>
                <textarea id="webrtc-offer-in" class="textarea" rows="2" placeholder="Paste JSON offer...">${escapeHtml(webrtcRemoteOfferInput)}</textarea>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="webrtc-accept-offer-btn">Accept Offer &amp; Generate Answer</button>
              ${webrtcAnswerDraft ? `
                <div class="field">
                  <label class="field-label" for="webrtc-answer-out">Answer (copy back to host)</label>
                  <textarea id="webrtc-answer-out" class="textarea" rows="3" readonly>${escapeHtml(webrtcAnswerDraft)}</textarea>
                  <button type="button" class="btn btn-ghost btn-sm" id="copy-webrtc-answer-btn">Copy Answer</button>
                </div>
              ` : ''}
            </div>
          </div>
        </details>

        <!-- Paired Devices List -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="section-title" style="margin:0;">Paired Devices (${pairedDevices.length})</h3>
              <p class="muted">Devices currently paired with this planner. Unpair at any time to stop syncing.</p>
            </div>
          </div>
          <div class="card-body">
            ${pairedDevices.length === 0 ? `
              <p class="muted">No devices paired yet. Host or join a room above to pair.</p>
            ` : `
              <div class="paired-devices-list">
                ${pairedDevices.map((device) => `
                  <div class="device-row" data-peer-row="${escapeHtml(device.peerId)}">
                    <div>
                      <strong style="display:block;">${escapeHtml(device.deviceName || 'Teammate Device')}</strong>
                      <span class="muted" style="font-size:0.8rem;">
                        Room: ${escapeHtml(device.roomCode || '—')} · Transport: ${escapeHtml(device.transport || 'broadcast')}
                      </span>
                    </div>
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      data-unpair-peer="${escapeHtml(device.peerId)}"
                    >Unpair</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    bindEvents(status);
  }

  function bindEvents(status) {
    rootEl.querySelector('#save-device-name-btn')?.addEventListener('click', () => {
      const input = rootEl.querySelector('#share-device-name');
      const saved = store.setDeviceName(input?.value || 'This Device');
      onToast?.(`Device name set to “${saved}”.`, 'success');
      render();
    });

    rootEl.querySelector('#host-room-btn')?.addEventListener('click', () => {
      try {
        const code = p2p.hostRoom();
        onToast?.(`Hosting room ${code}.`, 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not host room.', 'error');
      }
    });

    rootEl.querySelector('#close-room-btn')?.addEventListener('click', () => {
      p2p.leaveRoom?.();
      onToast?.('Room closed.', 'info');
      render();
    });

    rootEl.querySelector('#copy-room-code-btn')?.addEventListener('click', async () => {
      const ok = await copyText(status.roomCode);
      onToast?.(ok ? `Copied room code ${status.roomCode}.` : 'Could not copy room code.', ok ? 'success' : 'error');
    });

    rootEl.querySelector('#copy-pair-link-btn')?.addEventListener('click', async () => {
      const url = buildPairUrl(status.roomCode);
      const ok = await copyText(url);
      onToast?.(ok ? 'Copied #pair= link.' : 'Could not copy link.', ok ? 'success' : 'error');
    });

    rootEl.querySelector('#copy-invite-token-btn')?.addEventListener('click', async () => {
      try {
        const plan = store.getActivePlan();
        inviteTokenDraft = p2p.encodeInviteToken(plan);
        const ok = await copyText(inviteTokenDraft);
        onToast?.(ok ? 'Invite token copied.' : 'Invite token generated below.', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not generate invite token.', 'error');
      }
    });

    rootEl.querySelector('#broadcast-plan-btn')?.addEventListener('click', () => {
      const plan = store.getActivePlan();
      if (!plan) return;
      const sent = p2p.broadcastPlanUpdate(plan);
      onToast?.(sent ? 'Active plan sent to room.' : 'No active room connection.', sent ? 'success' : 'info');
    });

    const joinInput = rootEl.querySelector('#join-room-input');
    joinInput?.addEventListener('input', () => {
      joinInputDraft = joinInput.value;
    });

    rootEl.querySelector('#join-room-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const raw = (rootEl.querySelector('#join-room-input')?.value || '').trim();
      joinInputDraft = raw;
      if (!raw) {
        onToast?.('Enter a room code or invite token.', 'error');
        return;
      }
      try {
        const parsedInput = raw.includes('#pair=')
          ? normalizeRoomCode(raw.split('#pair=')[1])
          : raw;
        const result = p2p.joinRoom(parsedInput);
        if (result?.planReceived) {
          onToast?.(`Joined room ${result.roomCode} and imported plan.`, 'success');
          onNavigateTree?.();
        } else {
          onToast?.(`Joined room ${result.roomCode}. Waiting for host plan…`, 'info');
          render();
        }
      } catch (err) {
        onToast?.(err?.message || 'Invalid room code or token.', 'error');
      }
    });

    rootEl.querySelector('#share-open-tree-btn')?.addEventListener('click', () => {
      onNavigateTree?.();
    });

    rootEl.querySelector('#webrtc-create-offer-btn')?.addEventListener('click', async () => {
      try {
        webrtcOfferDraft = await p2p.createWebRtcOffer();
        onToast?.('WebRTC offer created.', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'WebRTC offer failed.', 'error');
      }
    });

    rootEl.querySelector('#copy-webrtc-offer-btn')?.addEventListener('click', async () => {
      const ok = await copyText(webrtcOfferDraft);
      onToast?.(ok ? 'WebRTC offer copied.' : 'Copy failed.', ok ? 'success' : 'error');
    });

    rootEl.querySelector('#webrtc-offer-in')?.addEventListener('input', (e) => {
      webrtcRemoteOfferInput = e.target.value;
    });

    rootEl.querySelector('#webrtc-answer-in')?.addEventListener('input', (e) => {
      webrtcRemoteAnswerInput = e.target.value;
    });

    rootEl.querySelector('#webrtc-accept-offer-btn')?.addEventListener('click', async () => {
      try {
        const offer = rootEl.querySelector('#webrtc-offer-in')?.value?.trim() || webrtcRemoteOfferInput;
        webrtcRemoteOfferInput = offer;
        webrtcAnswerDraft = await p2p.acceptWebRtcOffer(offer);
        onToast?.('WebRTC answer generated. Copy it back to the host.', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not accept WebRTC offer.', 'error');
      }
    });

    rootEl.querySelector('#copy-webrtc-answer-btn')?.addEventListener('click', async () => {
      const ok = await copyText(webrtcAnswerDraft);
      onToast?.(ok ? 'WebRTC answer copied.' : 'Copy failed.', ok ? 'success' : 'error');
    });

    rootEl.querySelector('#webrtc-complete-btn')?.addEventListener('click', async () => {
      try {
        const answer = rootEl.querySelector('#webrtc-answer-in')?.value?.trim() || webrtcRemoteAnswerInput;
        webrtcRemoteAnswerInput = answer;
        await p2p.completeWebRtcAnswer(answer);
        onToast?.('WebRTC connection completed.', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not complete WebRTC connection.', 'error');
      }
    });

    rootEl.querySelectorAll('[data-unpair-peer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const peerId = btn.dataset.unpairPeer;
        p2p.unpairPeer(peerId);
        store.removePairedDevice(peerId);
        onToast?.('Device unpaired.', 'info');
        render();
      });
    });
  }

  return { render };
}
