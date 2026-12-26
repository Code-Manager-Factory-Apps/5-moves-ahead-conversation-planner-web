import { createStore } from './shared/store.js';
import { initTacticsModal } from './features/tactics/tactics-modal.js';
import { initTreeView } from './features/tree/tree-view.js';
import { initRehearseView } from './features/rehearse/rehearse-view.js';
import { initExportView } from './features/export/export-view.js';
import { initSetupView } from './features/setup/setup-view.js';
import { initShareView } from './features/share/share-view.js';
import { createP2PManager } from './features/share/p2p.js';

const VIEW_IDS = {
  setup: 'view-setup',
  tree: 'view-tree',
  rehearse: 'view-rehearse',
  export: 'view-export',
  share: 'view-share',
};

function startApp() {
  const store = createStore();
  const navButtons = [...document.querySelectorAll('button[data-nav]')];
  const viewElements = Object.fromEntries(
    Object.entries(VIEW_IDS)
      .map(([name, id]) => [name, document.getElementById(id)])
      .filter(([, element]) => element),
  );

  let activeView = 'setup';
  const toastContainer = document.getElementById('toast-container');

  function showToast(message, kind = 'info') {
    if (!message) return;
    const container = toastContainer || document.body;
    const toast = document.createElement('div');
    toast.className = `toast toast-${kind}`;
    toast.setAttribute('role', 'status');
    toast.textContent = String(message);
    container.append(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function navigate(name) {
    if (!viewElements[name]) return;
    activeView = name;
    for (const [viewName, element] of Object.entries(viewElements)) {
      const selected = viewName === name;
      element.hidden = !selected;
      element.classList.toggle('is-active', selected);
      element.setAttribute('aria-hidden', String(!selected));
    }
    for (const button of navButtons) {
      const selected = button.dataset.nav === name;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-current', selected ? 'page' : 'false');
    }
    const query = window.location.search || '';
    window.history.replaceState(null, '', `${query}#${name}`);
    renderVisible();
  }

  const tacticsModal = document.getElementById('tactics-modal')
    ? initTacticsModal({ modalEl: document.getElementById('tactics-modal') })
    : null;

  const p2p = createP2PManager({
    deviceId: store.getState().deviceId,
    deviceName: store.getState().deviceName,
    getDeviceName: () => store.getState().deviceName,
    getActivePlan: () => store.getActivePlan(),
    isPaired: (peerId) => store.isPairedDevice(peerId),
    getAuthorizedPeers: (planId) => store.getAuthorizedPeersForPlan(planId),
    onPlanReceived: (rawPlan, senderPeer) => {
      const result = store.upsertSharedPlan(rawPlan, senderPeer);
      if (!result.ok) {
        showToast(result.error || 'Rejected invalid incoming plan.', 'error');
        return;
      }
      store.setActivePlan(result.plan.id);
      const suffix = result.conflictRenamed ? ' (saved as separate shared copy)' : '';
      showToast(`“${result.plan.setup?.title || 'Shared plan'}” is ready on this device${suffix}.`, 'success');
      navigate('tree');
    },
    onPeerPaired: (peer, meta) => {
      if (!peer) return;
      const peerId = peer.peerId || peer.deviceId;
      store.addPairedDevice(peer);
      if (meta?.autoSharePlanId && peerId) {
        store.authorizePeerForPlan(meta.autoSharePlanId, peerId);
      }
      showToast(`${peer.deviceName || 'A device'} paired.`, 'success');
    },
    onPeerUnpaired: (peerId, meta) => {
      if (peerId) store.removePairedDevice(peerId);
      if (meta?.remoteInitiated) {
        showToast(`${meta.peerName || meta.deviceName || 'Partner device'} unpaired. Sync stopped.`, 'info');
      }
    },
    onRehearsalSync: (step, sender) => {
      window.dispatchEvent(new CustomEvent('planner:remote-rehearsal', {
        detail: { ...(step || {}), peerName: step?.peerName || sender?.deviceName || 'Teammate' },
      }));
    },
    onStatusChange: (status) => {
      window.dispatchEvent(new CustomEvent('planner:share-status', { detail: status }));
    },
  });

  const views = {
    setup: viewElements.setup && initSetupView({
      rootEl: viewElements.setup,
      store,
      onTreeGenerated: (plan) => {
        const planId = typeof plan === 'string' ? plan : plan?.id;
        if (planId) store.setActivePlan(planId);
        // Newly generated plans stay private on-device unless explicitly consented in Share P2P.
        navigate('tree');
      },
      onToast: showToast,
    }),
    tree: viewElements.tree && initTreeView({
      rootEl: viewElements.tree,
      store,
      tacticsModal,
      onPlanMutated: () => {
        const activePlan = store.getActivePlan();
        if (activePlan && store.getAuthorizedPeersForPlan(activePlan.id).length > 0) {
          p2p.broadcastPlanUpdate(activePlan);
        }
      },
      onToast: showToast,
    }),
    rehearse: viewElements.rehearse && initRehearseView({
      rootEl: viewElements.rehearse,
      store,
      onJumpToNode: (nodeId) => {
        navigate('tree');
        window.dispatchEvent(new CustomEvent('planner:focus-node', { detail: { nodeId } }));
      },
      onRehearsalStep: (step) => {
        if (step?.planId && store.getAuthorizedPeersForPlan(step.planId).length > 0) {
          p2p.broadcastRehearsalStep(step);
        }
      },
      onToast: showToast,
    }),
    export: viewElements.export && initExportView({
      rootEl: viewElements.export,
      printRootEl: document.getElementById('print-root') || document.body,
      store,
      onToast: showToast,
    }),
    share: viewElements.share && initShareView({
      rootEl: viewElements.share,
      store,
      p2p,
      onNavigateTree: () => navigate('tree'),
      onToast: showToast,
    }),
  };

  function renderVisible() {
    views[activeView]?.render();
    views.export?.syncPrintRoot?.();
  }

  for (const button of navButtons) {
    button.addEventListener('click', () => navigate(button.dataset.nav));
  }

  document.getElementById('open-tactics-btn')?.addEventListener('click', () => tacticsModal?.open());

  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-app-action]')?.dataset.appAction;
    if (!action) return;
    if (action === 'undo') {
      if (store.canUndo()) {
        store.undo();
        showToast('Last change undone.');
      } else {
        showToast('There is no change to undo.');
      }
    } else if (action === 'new-plan') {
      navigate('setup');
      viewElements.setup?.querySelector('input[name="title"], input[name="planTitle"]')?.focus();
    } else if (action === 'show-tree') {
      navigate('tree');
    } else if (action === 'show-rehearsal') {
      navigate('rehearse');
    } else if (action === 'show-share') {
      navigate('share');
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') tacticsModal?.close();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z'
      && !event.shiftKey && !/input|textarea|select/i.test(event.target.tagName)) {
      if (store.canUndo()) {
        event.preventDefault();
        store.undo();
        showToast('Last change undone.');
      }
    }
  });

  store.subscribe(() => renderVisible());

  const params = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.slice(1);
  const hashPair = hashRaw.startsWith('pair=') ? decodeURIComponent(hashRaw.slice(5)).trim() : '';
  const roomParam = params.get('room') || params.get('invite') || hashPair;
  const requestedView = roomParam ? 'share' : hashRaw;
  navigate(viewElements[requestedView] ? requestedView : (viewElements.setup ? 'setup' : Object.keys(viewElements)[0]));

  if (roomParam) {
    try {
      const result = p2p.joinRoom(roomParam);
      showToast(
        result?.planReceived
          ? `Imported shared plan from room ${result.roomCode}.`
          : `Joined room ${result.roomCode}.`,
        'success',
      );
      if (result?.planReceived) navigate('tree');
    } catch (err) {
      showToast(err?.message || 'Could not join room from link.', 'error');
    }
  }

  window.addEventListener('beforeunload', () => p2p.destroy(), { once: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startApp, { once: true });
} else {
  startApp();
}
