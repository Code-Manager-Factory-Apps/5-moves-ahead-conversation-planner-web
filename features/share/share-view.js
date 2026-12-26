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
  let shareConsentChecked = true;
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
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}#share`;
  }

  function render() {
    const state = store.getState();
    const activePlan = store.getActivePlan();
    const status = p2p.getStatus ? p2p.getStatus() : {
      roomCode: '',
      role: '',
      transport: 'broadcast',
      webrtcConnected: false,
      paired: false,
      peerCount: 0,
      consentedPlanId: null,
      lastEvent: 'Ready to pair',
    };
    const pairedDevices = Array.isArray(state.pairedDevices) ? state.pairedDevices : [];
    const authorizedPeerIds = activePlan ? store.getAuthorizedPeersForPlan(activePlan.id) : [];
    const pairUrl = buildPairUrl(status.roomCode);

    rootEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:1.25rem;">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title" style="margin:0;">Serverless P2P Share &amp; Sync</h2>
              <p class="muted">No account or backend server required. Choose local room sync for tabs on this browser, direct WebRTC for live sync across two separate devices, or an invite token for a one-way snapshot transfer.</p>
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
                <p class="muted">Live plan sync &amp; joint rehearsal across tabs on this browser. For two separate devices, use Direct WebRTC below.</p>
              </div>
            </div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:0.9rem;">
              ${activePlan ? `
                <div class="consent-box">
                  <strong style="display:block; font-size:0.92rem;">Active Plan: ${escapeHtml(activePlan.setup?.title || 'Untitled Plan')}</strong>
                  <span class="muted" style="font-size:0.82rem; display:block; margin-top:0.2rem;">
                    ${activePlan.sharedFrom
                      ? `Shared copy from ${escapeHtml(activePlan.sharedFrom)} · `
                      : ''}${authorizedPeerIds.length > 0
                      ? `Shared with ${authorizedPeerIds.length} authorized peer${authorizedPeerIds.length === 1 ? '' : 's'}.`
                      : 'Private on this device until you explicitly authorize sharing.'}
                  </span>
                  <label class="consent-checkbox-label" style="margin-top:0.6rem;">
                    <input id="share-consent-checkbox" type="checkbox" ${shareConsentChecked ? 'checked' : ''}>
                    <span>Allow teammates who join this room to receive and sync <strong>${escapeHtml(activePlan.setup?.title || 'this plan')}</strong> (other plans stay private).</span>
                  </label>
                </div>
              ` : '<p class="muted">Create a plan in Setup first to share it.</p>'}

              ${status.roomCode && status.role === 'host' ? `
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:1rem;">
                  <div class="qr-box" aria-label="Room pairing QR code">
                    ${renderQrSvg(pairUrl, { size: 156 })}
                  </div>
                  <div style="display:flex; flex-direction:column; gap:0.55rem; flex:1; min-width:175px;">
                    <span class="field-label">Room Code (Same-Browser Tabs)</span>
                    <div class="room-code-display" id="active-room-code" data-room-code="${escapeHtml(status.roomCode)}">
                      <span>${escapeHtml(status.roomCode)}</span>
                    </div>
                    <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm" id="copy-room-code-btn">Copy Code</button>
                      <button type="button" class="btn btn-secondary btn-sm" id="copy-pair-link-btn">Copy Room Link</button>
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
                    Copy Snapshot Invite Token
                  </button>
                  ${status.roomCode || status.webrtcConnected ? `
                    <button type="button" class="btn btn-primary btn-sm" id="broadcast-plan-btn">
                      Share &amp; Send Active Plan
                    </button>
                  ` : ''}
                </div>
                ${inviteTokenDraft ? `
                  <div class="field">
                    <label class="field-label" for="invite-token-output">Cross-Device Snapshot Token (one-way plan transfer, not live rehearsal)</label>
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
                <h3 class="section-title" style="margin:0;">2. Join a Room or Import Snapshot</h3>
                <p class="muted">Enter a room code (same browser) or paste a 5MA1: snapshot invite token from another device. Local plans are never overwritten on ID collision.</p>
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
                    Connected via ${escapeHtml(status.transport)}. Authorized plans and live rehearsal steps sync automatically.
                  </p>
                </div>
              ` : ''}
            </div>
          </div>
        </div>

        <!-- Cross-Device Direct WebRTC Live Sync -->
        <details class="card" ${webrtcOfferDraft || webrtcAnswerDraft || status.webrtcConnected ? 'open' : ''}>
          <summary class="card-header" style="cursor:pointer;">
            <div>
              <h3 class="section-title" style="margin:0;">Cross-Device Live Sync &amp; Joint Rehearsal (Direct WebRTC)</h3>
              <p class="muted" style="margin:0.2rem 0 0;">Connect two independent devices/browsers directly with no server. Exchange the offer &amp; answer once to sync edits and rehearse live together.</p>
            </div>
            ${status.webrtcConnected ? '<span class="badge speaker-badge speaker-me">WebRTC Connected</span>' : ''}
          </summary>
          <div class="card-body two-col-grid">
            <div class="form-grid">
              <strong style="font-size:0.9rem;">Host Device: Create Offer &amp; Apply Answer</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="webrtc-create-offer-btn">Create WebRTC Offer</button>
              ${webrtcOfferDraft ? `
                <div class="field">
                  <label class="field-label" for="webrtc-offer-out">Offer (copy to partner device)</label>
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
              <strong style="font-size:0.9rem;">Guest Device: Accept Offer &amp; Return Answer</strong>
              <div class="field">
                <label class="field-label" for="webrtc-offer-in">Paste Host's Offer</label>
                <textarea id="webrtc-offer-in" class="textarea" rows="2" placeholder="Paste JSON offer...">${escapeHtml(webrtcRemoteOfferInput)}</textarea>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="webrtc-accept-offer-btn">Accept Offer &amp; Generate Answer</button>
              ${webrtcAnswerDraft ? `
                <div class="field">
                  <label class="field-label" for="webrtc-answer-out">Answer (copy back to host device)</label>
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
              <p class="muted">Control which paired devices can access the active plan, or unpair to stop syncing immediately.</p>
            </div>
          </div>
          <div class="card-body">
            ${pairedDevices.length === 0 ? `
              <p class="muted">No devices paired yet. Host/join a local room or complete a direct WebRTC pairing above.</p>
            ` : `
              <div class="paired-devices-list">
                ${pairedDevices.map((device) => {
                  const hasAccess = activePlan ? authorizedPeerIds.includes(device.peerId) : false;
                  return `
                    <div class="device-row" data-peer-row="${escapeHtml(device.peerId)}">
                      <div>
                        <strong style="display:block;">${escapeHtml(device.deviceName || 'Teammate Device')}</strong>
                        <span class="muted" style="font-size:0.8rem;">
                          Room: ${escapeHtml(device.roomCode || 'Direct')} · Transport: ${escapeHtml(device.transport || 'broadcast')}
                          ${activePlan ? ` · Active plan: ${hasAccess ? 'Authorized' : 'Private'}` : ''}
                        </span>
                      </div>
                      <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                        ${activePlan ? `
                          <button
                            type="button"
                            class="btn ${hasAccess ? 'btn-secondary' : 'btn-primary'} btn-sm"
                            data-toggle-plan-access="${escapeHtml(device.peerId)}"
                            data-has-access="${hasAccess ? 'true' : 'false'}"
                          >${hasAccess ? 'Revoke Plan' : 'Share Active Plan'}</button>
                        ` : ''}
                        <button
                          type="button"
                          class="btn btn-danger btn-sm"
                          data-unpair-peer="${escapeHtml(device.peerId)}"
                        >Unpair</button>
                      </div>
                    </div>
                  `;
                }).join('')}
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

    rootEl.querySelector('#share-consent-checkbox')?.addEventListener('change', (event) => {
      shareConsentChecked = Boolean(event.target.checked);
      const activePlan = store.getActivePlan();
      if (status.roomCode && status.role === 'host') {
        p2p.setConsentedPlanId?.(shareConsentChecked && activePlan ? activePlan.id : null);
      }
    });

    rootEl.querySelector('#host-room-btn')?.addEventListener('click', () => {
      try {
        const activePlan = store.getActivePlan();
        const sharedPlanId = shareConsentChecked && activePlan ? activePlan.id : null;
        const code = p2p.hostRoom({ sharedPlanId });
        onToast?.(
          sharedPlanId
            ? `Hosting room ${code} with consent to share “${activePlan.setup?.title || 'active plan'}”.`
            : `Hosting room ${code} (no plan auto-shared until you grant access).`,
          'success',
        );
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
      onToast?.(ok ? 'Copied room link.' : 'Could not copy link.', ok ? 'success' : 'error');
    });

    rootEl.querySelector('#copy-invite-token-btn')?.addEventListener('click', async () => {
      try {
        const plan = store.getActivePlan();
        inviteTokenDraft = p2p.encodeInviteToken(plan);
        const ok = await copyText(inviteTokenDraft);
        onToast?.(ok ? 'Snapshot invite token copied.' : 'Snapshot invite token generated below.', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not generate invite token.', 'error');
      }
    });

    rootEl.querySelector('#broadcast-plan-btn')?.addEventListener('click', () => {
      const plan = store.getActivePlan();
      if (!plan) return;
      const connected = p2p.getConnectedPeers ? p2p.getConnectedPeers() : [];
      for (const peer of connected) {
        store.authorizePeerForPlan(plan.id, peer.peerId);
      }
      if (status.roomCode && status.role === 'host') {
        p2p.setConsentedPlanId?.(plan.id);
      }
      const sent = p2p.broadcastPlanUpdate(plan);
      onToast?.(
        sent ? `Shared “${plan.setup?.title || 'active plan'}” with connected peers.` : 'No connected peers yet — they will receive it once paired.',
        sent ? 'success' : 'info',
      );
      render();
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
        let parsedInput = raw;
        if (raw.includes('#pair=')) {
          parsedInput = normalizeRoomCode(raw.split('#pair=')[1]);
        } else if (/[?&]room=/.test(raw)) {
          const url = new URL(raw);
          parsedInput = normalizeRoomCode(url.searchParams.get('room'));
        }
        const result = p2p.joinRoom(parsedInput);
        if (result?.planReceived) {
          onToast?.(`Imported snapshot from room ${result.roomCode}.`, 'success');
          onNavigateTree?.();
        } else {
          onToast?.(`Joined room ${result.roomCode}. Waiting for host to share an authorized plan…`, 'info');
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
        const activePlan = store.getActivePlan();
        const sharedPlanId = shareConsentChecked && activePlan ? activePlan.id : null;
        webrtcOfferDraft = await p2p.createWebRtcOffer({ sharedPlanId });
        onToast?.('WebRTC offer created. Copy and send to your partner device.', 'success');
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
        onToast?.('WebRTC answer generated. Copy it back to the host device.', 'success');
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
        onToast?.('WebRTC answer applied. Waiting for direct channel to open…', 'success');
        render();
      } catch (err) {
        onToast?.(err?.message || 'Could not complete WebRTC connection.', 'error');
      }
    });

    rootEl.querySelectorAll('[data-toggle-plan-access]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const peerId = btn.dataset.togglePlanAccess;
        const hasAccess = btn.dataset.hasAccess === 'true';
        const plan = store.getActivePlan();
        if (!plan || !peerId) return;
        if (hasAccess) {
          store.revokePeerForPlan(plan.id, peerId);
          onToast?.('Revoked peer access to active plan.', 'info');
        } else {
          store.authorizePeerForPlan(plan.id, peerId);
          p2p.sendPlanToPeer(plan, peerId);
          onToast?.(`Shared “${plan.setup?.title || 'active plan'}” with peer.`, 'success');
        }
        render();
      });
    });

    rootEl.querySelectorAll('[data-unpair-peer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const peerId = btn.dataset.unpairPeer;
        p2p.unpairPeer(peerId);
        store.removePairedDevice(peerId);
        onToast?.('Device unpaired and plan permissions revoked.', 'info');
        render();
      });
    });
  }

  return { render };
}
