import { createStore } from './shared/store.js';
import { initTacticsModal } from './features/tactics/tactics-modal.js';
import { createP2PManager, normalizeRoomCode } from './features/share/p2p.js';
import { initSetupView } from './features/setup/setup-view.js';
import { initTreeView } from './features/tree/tree-view.js';
import { initRehearseView } from './features/rehearse/rehearse-view.js';
import { initExportView } from './features/export/export-view.js';
import { initShareView } from './features/share/share-view.js';

const VIEW_IDS = {
  setup: 'view-setup',
  tree: 'view-tree',
  rehearse: 'view-rehearse',
  export: 'view-export',
  share: 'view-share',
};

function parsePairPayloadFromHash(hash = window.location.hash) {
  const clean = String(hash || '').replace(/^#/, '');
  if (!clean.startsWith('pair=')) return null;
  const raw = decodeURIComponent(clean.slice('pair='.length)).trim();
  return raw || null;
}

function startApp() {
  const store = createStore();
  const navButtons = [...document.querySelectorAll('button[data-nav]')];
  const viewElements = Object.fromEntries(
    Object.entries(VIEW_IDS)
      .map(([name, id]) => [name, document.getElementById(id)])
      .filter(([, el]) => Boolean(el)),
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

  function renderVisible() {
    views[activeView]?.render?.();
    views.export?.syncPrintRoot?.();
  }

  function navigate(name, opts = {}) {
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
    if (!opts.preserveHash) {
      const query = window.location.search || '';
      window.history.replaceState(null, '', `${query}#${name}`);
    }
    renderVisible();
  }

  const tacticsModal = document.getElementById('tactics-modal')
    ? initTacticsModal({ modalEl: document.getElementById('tactics-modal') })
    : null;

  const p2p = createP2PManager({
    deviceId: store.getState().deviceId,
    deviceName: store.getState().deviceName,
    getActivePlan: () => store.getActivePlan(),
    onPlanReceived: (rawPlan, senderPeer) => {
      const saved = store.upsertSharedPlan(rawPlan, {
        ...(senderPeer || {}),
        setActive: true,
      });
      if (!saved) {
        showToast('Ignored invalid shared plan.', 'error');
        return;
      }
      showToast(`Received “${saved.setup?.title || 'Shared Plan'}”.`, 'success');
      if (activeView === 'share') {
        navigate('tree');
      } else {
        renderVisible();
      }
    },
    onPeerPaired: (peer) => {
      if (!peer) return;
      store.addPairedDevice(peer);
      showToast(`Paired with ${peer.deviceName || 'teammate'}.`, 'success');
    },
    onPeerUnpaired: (peerId, meta) => {
      if (peerId) store.removePairedDevice(peerId);
      showToast(`${meta?.deviceName || 'Partner device'} unpaired.`, 'info');
    },
    onRehearsalSync: (step) => {
      window.dispatchEvent(new CustomEvent('planner:remote-rehearsal', { detail: step }));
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
        if (plan?.id) store.setActivePlan(plan.id);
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
        if (activePlan && (store.getState().pairedDevices || []).length > 0) {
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
        if (step && (store.getState().pairedDevices || []).length > 0) {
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

  for (const button of navButtons) {
    button.addEventListener('click', () => navigate(button.dataset.nav));
  }

  document.getElementById('open-tactics-btn')?.addEventListener('click', () => {
    tacticsModal?.open();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      tacticsModal?.close();
    }
    if ((event.metaKey || event.ctrlKey)
      && event.key.toLowerCase() === 'z'
      && !event.shiftKey
      && !/input|textarea|select/i.test(event.target?.tagName || '')) {
      if (store.canUndo()) {
        event.preventDefault();
        store.undo();
        showToast('Last change undone.', 'info');
      }
    }
  });

  function tryAutoJoinPair(rawPair) {
    if (!rawPair) return false;
    navigate('share', { preserveHash: true });
    try {
      const target = rawPair.startsWith('5MA1:') ? rawPair : normalizeRoomCode(rawPair);
      const result = p2p.joinRoom(target);
      showToast(`Auto-joined room ${result.roomCode}.`, 'success');
      return true;
    } catch (err) {
      showToast(err?.message || 'Could not auto-join pairing link.', 'error');
      return false;
    }
  }

  window.addEventListener('hashchange', () => {
    const pairPayload = parsePairPayloadFromHash(window.location.hash);
    if (pairPayload) {
      tryAutoJoinPair(pairPayload);
      return;
    }
    const targetView = window.location.hash.replace(/^#/, '');
    if (viewElements[targetView] && targetView !== activeView) {
      navigate(targetView, { preserveHash: true });
    }
  });

  store.subscribe(() => renderVisible());

  const initialPair = parsePairPayloadFromHash(window.location.hash);
  const queryRoom = new URLSearchParams(window.location.search).get('room');
  if (initialPair) {
    tryAutoJoinPair(initialPair);
  } else if (queryRoom) {
    tryAutoJoinPair(queryRoom);
  } else {
    const hashView = window.location.hash.replace(/^#/, '');
    const startView = viewElements[hashView]
      ? hashView
      : (viewElements.setup ? 'setup' : Object.keys(viewElements)[0]);
    navigate(startView);
  }

  window.addEventListener('beforeunload', () => p2p.destroy(), { once: true });

  window.__FIVE_MOVES_APP__ = {
    store,
    p2p,
    tacticsModal,
    views,
    navigate,
    showToast,
    getActiveView: () => activeView,
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startApp, { once: true });
} else {
  startApp();
}
