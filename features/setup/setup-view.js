import {
  STAKES_LEVELS,
  TONES,
  computeTreeStats,
} from '../../shared/schema.js';
import { SAMPLE_PRESETS } from '../../shared/seed.js';
import { generateTreeFromSetup } from '../generator/tree-generator.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatLabel(value) {
  const str = String(value || '');
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

function extractSetupFields(source = {}) {
  const setup = source.setup && typeof source.setup === 'object' ? source.setup : source;
  const rawObjections = Array.isArray(setup.objections)
    ? setup.objections.map((item) => String(item ?? ''))
    : [];
  const objections = rawObjections.length >= 2
    ? rawObjections
    : [...rawObjections, ...Array(Math.max(0, 3 - rawObjections.length)).fill('')];

  return {
    title: String(setup.title ?? ''),
    goal: String(setup.goal ?? ''),
    counterpart: String(setup.counterpart ?? ''),
    context: String(setup.context ?? ''),
    tone: TONES.includes(setup.tone) ? setup.tone : TONES[0],
    stakes: STAKES_LEVELS.includes(setup.stakes) ? setup.stakes : STAKES_LEVELS[1],
    stakesNote: String(setup.stakesNote ?? ''),
    objections,
  };
}

export function initSetupView({ rootEl, store, onTreeGenerated, onToast }) {
  if (!rootEl) throw new TypeError('initSetupView requires rootEl');

  const initialPlan = store.getActivePlan();
  let loadedPlanId = initialPlan?.id || null;
  let draft = initialPlan
    ? extractSetupFields(initialPlan)
    : {
        title: '',
        goal: '',
        counterpart: '',
        context: '',
        tone: TONES[0],
        stakes: STAKES_LEVELS[1],
        stakesNote: '',
        objections: ['', '', ''],
      };

  function syncDraftFromDom() {
    const titleEl = rootEl.querySelector('#setup-title');
    const goalEl = rootEl.querySelector('#setup-goal');
    const counterpartEl = rootEl.querySelector('#setup-counterpart');
    const contextEl = rootEl.querySelector('#setup-context');
    const stakesNoteEl = rootEl.querySelector('#setup-stakes-note');

    if (titleEl) draft.title = titleEl.value;
    if (goalEl) draft.goal = goalEl.value;
    if (counterpartEl) draft.counterpart = counterpartEl.value;
    if (contextEl) draft.context = contextEl.value;
    if (stakesNoteEl) draft.stakesNote = stakesNoteEl.value;

    const objectionInputs = [...rootEl.querySelectorAll('[data-objection-index]')];
    if (objectionInputs.length > 0) {
      draft.objections = objectionInputs.map((input) => input.value);
    }
  }

  function loadPlanIntoDraft(plan) {
    if (!plan) return;
    loadedPlanId = plan.id;
    draft = extractSetupFields(plan);
  }

  function clearDraftForNewPlan() {
    loadedPlanId = null;
    draft = {
      title: '',
      goal: '',
      counterpart: '',
      context: '',
      tone: TONES[0],
      stakes: STAKES_LEVELS[1],
      stakesNote: '',
      objections: ['', '', ''],
    };
  }

  function handleBuildTree() {
    syncDraftFromDom();
    const goal = draft.goal.trim();
    if (!goal) {
      onToast?.('Please enter your conversation goal before building the tree.', 'error');
      rootEl.querySelector('#setup-goal')?.focus();
      return;
    }

    const cleanedObjections = draft.objections.map((item) => item.trim()).filter(Boolean);
    const setupInput = {
      title: draft.title.trim() || `${goal.slice(0, 48)}${goal.length > 48 ? '…' : ''}`,
      goal,
      counterpart: draft.counterpart.trim() || 'Counterpart',
      context: draft.context.trim(),
      tone: draft.tone,
      stakes: draft.stakes,
      stakesNote: draft.stakesNote.trim(),
      objections: cleanedObjections,
    };

    const generatedPlan = generateTreeFromSetup(setupInput);
    const savedPlan = store.createPlan(generatedPlan);
    loadPlanIntoDraft(savedPlan);
    onToast?.(`Built 5-level move tree for “${savedPlan.setup.title}”.`, 'success');
    onTreeGenerated?.(savedPlan);
  }

  function render() {
    const state = store.getState();
    const plans = Object.values(state.plans || {});
    const activePlan = store.getActivePlan();
    const presets = Array.isArray(SAMPLE_PRESETS) ? SAMPLE_PRESETS : [];

    if (activePlan && loadedPlanId !== activePlan.id && !rootEl.querySelector('#setup-form')) {
      loadPlanIntoDraft(activePlan);
    }

    rootEl.innerHTML = `
      <div class="two-col-grid">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title">Conversation Setup</h2>
              <p class="muted">Define your goal, counterpart, tone, stakes, and expected objections to build a 5-level branching move tree.</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="setup-new-draft-btn">New Blank Form</button>
          </div>
          <div class="card-body">
            <form id="setup-form" class="form-grid" novalidate>
              <div class="field">
                <label class="field-label" for="setup-title">Plan Title</label>
                <input
                  id="setup-title"
                  name="title"
                  class="input"
                  type="text"
                  maxlength="120"
                  placeholder="e.g., Annual Retainer Renewal"
                  value="${escapeHtml(draft.title)}"
                >
              </div>

              <div class="field">
                <label class="field-label" for="setup-goal">Conversation Goal</label>
                <textarea
                  id="setup-goal"
                  name="goal"
                  class="textarea"
                  rows="3"
                  required
                  placeholder="What concrete outcome do you want? e.g., Renew the annual agreement at a 12% higher rate with quarterly check-ins"
                >${escapeHtml(draft.goal)}</textarea>
                <span class="field-hint">Specific outcomes produce sharper opening anchors and closing moves.</span>
              </div>

              <div class="field">
                <label class="field-label" for="setup-counterpart">Counterpart (Role &amp; Relationship)</label>
                <input
                  id="setup-counterpart"
                  name="counterpart"
                  class="input"
                  type="text"
                  maxlength="120"
                  placeholder="e.g., Operations Director (2-year client), Hiring Manager, Landlord"
                  value="${escapeHtml(draft.counterpart)}"
                >
              </div>

              <div class="field">
                <label class="field-label" for="setup-context">Context</label>
                <textarea
                  id="setup-context"
                  name="context"
                  class="textarea"
                  rows="2"
                  placeholder="A few lines of background: prior commitments, constraints, or leverage."
                >${escapeHtml(draft.context)}</textarea>
              </div>

              <div class="field">
                <span class="field-label" id="setup-tone-label">Tone</span>
                <div class="pill-group" role="group" aria-labelledby="setup-tone-label">
                  ${TONES.map((tone) => `
                    <button
                      type="button"
                      class="pill-option ${draft.tone === tone ? 'is-selected' : ''}"
                      data-tone-option="${escapeHtml(tone)}"
                      aria-pressed="${draft.tone === tone ? 'true' : 'false'}"
                    >${escapeHtml(formatLabel(tone))}</button>
                  `).join('')}
                </div>
              </div>

              <div class="field">
                <span class="field-label" id="setup-stakes-label">Stakes</span>
                <div class="pill-group" role="group" aria-labelledby="setup-stakes-label">
                  ${STAKES_LEVELS.map((stakes) => `
                    <button
                      type="button"
                      class="pill-option ${draft.stakes === stakes ? 'is-selected' : ''}"
                      data-stakes-option="${escapeHtml(stakes)}"
                      aria-pressed="${draft.stakes === stakes ? 'true' : 'false'}"
                    >${escapeHtml(formatLabel(stakes))}</button>
                  `).join('')}
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="setup-stakes-note">Stakes Note / Walk-Away Line (Optional)</label>
                <input
                  id="setup-stakes-note"
                  name="stakesNote"
                  class="input"
                  type="text"
                  maxlength="200"
                  placeholder="e.g., Walk away below $4,500/mo or without a 60-day review"
                  value="${escapeHtml(draft.stakesNote)}"
                >
              </div>

              <div class="field">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                  <label class="field-label" style="margin:0;">Expected Objections &amp; Counterarguments</label>
                  <button type="button" class="btn btn-secondary btn-sm" id="add-objection-btn">+ Add Objection</button>
                </div>
                <div class="objection-list" id="setup-objections-list">
                  ${draft.objections.map((objection, index) => `
                    <div class="objection-row">
                      <input
                        type="text"
                        class="input"
                        data-objection-index="${index}"
                        aria-label="Objection ${index + 1}"
                        placeholder="Objection ${index + 1} (e.g., Budget is frozen this quarter)"
                        value="${escapeHtml(objection)}"
                      >
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        data-remove-objection="${index}"
                        aria-label="Remove objection ${index + 1}"
                        ${draft.objections.length <= 1 ? 'disabled' : ''}
                      >Remove</button>
                    </div>
                  `).join('')}
                </div>
                <span class="field-hint">Each objection becomes a full branch 5 moves deep with at least two counter-paths.</span>
              </div>

              <div class="consent-box" role="note" aria-label="Honesty and privacy notice">
                <strong>Grounded &amp; private:</strong> Suggested moves are built locally from your inputs and the built-in tactics library — this tool does not claim to predict real human behavior. Plans stay on your device unless you share them.
              </div>

              <div style="display:flex; gap:0.65rem; flex-wrap:wrap; align-items:center;">
                <button type="submit" class="btn btn-primary" id="build-tree-btn">
                  Build 5-Move Tree
                </button>
                ${activePlan ? `
                  <button type="button" class="btn btn-secondary" id="open-active-tree-btn">
                    Open Current Tree
                  </button>
                ` : ''}
              </div>
            </form>
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:1.25rem;">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title">Saved Plans (${plans.length})</h2>
                <p class="muted">Switch between named plans, duplicate, or reset the sample scenario.</p>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" id="reset-sample-btn">Reset Sample</button>
            </div>
            <div class="card-body">
              <div class="preset-list">
                ${plans.map((plan) => {
                  const isActive = activePlan?.id === plan.id;
                  const stats = computeTreeStats(plan);
                  return `
                    <div class="preset-card ${isActive ? 'is-active' : ''}" data-plan-card="${escapeHtml(plan.id)}">
                      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
                        <div>
                          <strong style="display:block; font-size:0.95rem;">${escapeHtml(plan.setup?.title || 'Untitled Plan')}</strong>
                          <span class="muted" style="font-size:0.82rem;">
                            ${stats.totalNodes} moves · ${stats.maxLevel} levels · ${stats.readinessPct}% rehearsed
                          </span>
                        </div>
                        <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                          ${isActive ? '<span class="badge speaker-badge speaker-me">Active</span>' : ''}
                          ${plan.sharedFrom ? `<span class="badge tactic-tag">From ${escapeHtml(plan.sharedFrom)}</span>` : ''}
                        </div>
                      </div>
                      <div style="display:flex; gap:0.45rem; flex-wrap:wrap; margin-top:0.65rem;">
                        <button type="button" class="btn btn-secondary btn-sm" data-switch-plan="${escapeHtml(plan.id)}">
                          ${isActive ? 'Load into Form' : 'Switch & Load'}
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" data-duplicate-plan="${escapeHtml(plan.id)}">
                          Duplicate
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" data-delete-plan="${escapeHtml(plan.id)}">
                          Delete
                        </button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title">Starter Presets</h2>
                <p class="muted">Load a worked scenario into the form to customize or build right away.</p>
              </div>
            </div>
            <div class="card-body">
              <div class="preset-list">
                ${presets.map((preset, index) => {
                  const s = extractSetupFields(preset);
                  return `
                    <div class="preset-card">
                      <strong style="display:block; font-size:0.95rem;">${escapeHtml(s.title || `Preset ${index + 1}`)}</strong>
                      <p class="muted" style="font-size:0.82rem; margin:0.25rem 0 0.6rem;">${escapeHtml(s.goal)}</p>
                      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                        <span class="badge">${escapeHtml(formatLabel(s.tone))} · ${escapeHtml(formatLabel(s.stakes))}</span>
                        <button type="button" class="btn btn-secondary btn-sm" data-load-preset="${index}">
                          Use Preset
                        </button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents(presets);
  }

  function bindEvents(presets) {
    const form = rootEl.querySelector('#setup-form');
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      handleBuildTree();
    });

    rootEl.querySelector('#setup-new-draft-btn')?.addEventListener('click', () => {
      clearDraftForNewPlan();
      render();
      rootEl.querySelector('#setup-title')?.focus();
    });

    rootEl.querySelector('#open-active-tree-btn')?.addEventListener('click', () => {
      const activePlan = store.getActivePlan();
      if (activePlan) onTreeGenerated?.(activePlan);
    });

    rootEl.querySelector('#add-objection-btn')?.addEventListener('click', () => {
      syncDraftFromDom();
      draft.objections.push('');
      render();
      const inputs = rootEl.querySelectorAll('[data-objection-index]');
      inputs[inputs.length - 1]?.focus();
    });

    rootEl.querySelectorAll('[data-remove-objection]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        const index = Number(btn.dataset.removeObjection);
        if (draft.objections.length <= 1) return;
        draft.objections.splice(index, 1);
        render();
      });
    });

    rootEl.querySelectorAll('[data-tone-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        draft.tone = btn.dataset.toneOption;
        render();
      });
    });

    rootEl.querySelectorAll('[data-stakes-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        draft.stakes = btn.dataset.stakesOption;
        render();
      });
    });

    rootEl.querySelectorAll('[data-switch-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const planId = btn.dataset.switchPlan;
        const plan = store.setActivePlan(planId);
        if (plan) {
          loadPlanIntoDraft(plan);
          render();
          onToast?.(`Loaded “${plan.setup?.title || 'Untitled Plan'}”.`, 'info');
        }
      });
    });

    rootEl.querySelectorAll('[data-duplicate-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const copy = store.duplicatePlan(btn.dataset.duplicatePlan);
        if (copy) {
          loadPlanIntoDraft(copy);
          render();
          onToast?.(`Duplicated as “${copy.setup?.title || 'Plan Copy'}”.`, 'success');
        }
      });
    });

    rootEl.querySelectorAll('[data-delete-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const planId = btn.dataset.deletePlan;
        if (store.deletePlan(planId)) {
          const nextActive = store.getActivePlan();
          if (nextActive) loadPlanIntoDraft(nextActive);
          render();
          onToast?.('Plan deleted.', 'info');
        }
      });
    });

    rootEl.querySelector('#reset-sample-btn')?.addEventListener('click', () => {
      const sample = store.resetToSample();
      loadPlanIntoDraft(sample);
      render();
      onToast?.('Sample plan restored.', 'info');
    });

    rootEl.querySelectorAll('[data-load-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = presets[Number(btn.dataset.loadPreset)];
        if (!preset) return;
        loadedPlanId = null;
        draft = extractSetupFields(preset);
        render();
        onToast?.(`Loaded preset “${draft.title}” into form.`, 'info');
      });
    });
  }

  return { render };
}
