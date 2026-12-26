import { STAKES_OPTIONS, TONE_OPTIONS, WORKED_PRESETS } from '../../shared/generator.js';
import { computeRehearsalStats, escapeHtml, getAllNodes } from '../../shared/tree-utils.js';

export function initSetupView({ rootEl, store, onTreeGenerated, onToast }) {
  const draft = {
    title: '',
    goal: '',
    counterpart: '',
    tone: 'Collaborative',
    stakes: 'High',
    objections: ['', ''],
  };

  function syncDraftFromDom() {
    const titleEl = rootEl.querySelector('#setup-title');
    const goalEl = rootEl.querySelector('#setup-goal');
    const counterpartEl = rootEl.querySelector('#setup-counterpart');
    if (titleEl) draft.title = titleEl.value;
    if (goalEl) draft.goal = goalEl.value;
    if (counterpartEl) draft.counterpart = counterpartEl.value;
    const objInputs = [...rootEl.querySelectorAll('[data-objection-index]')];
    if (objInputs.length) {
      draft.objections = objInputs.map((el) => el.value);
    }
  }

  function loadPresetIntoDraft(preset) {
    draft.title = preset.title;
    draft.goal = preset.goal;
    draft.counterpart = preset.counterpart;
    draft.tone = preset.tone;
    draft.stakes = preset.stakes;
    draft.objections = [...preset.objections];
  }

  function render() {
    const state = store.getState();
    const plans = store.getPlans();
    const activePlan = store.getActivePlan();

    rootEl.innerHTML = `
      <div class="two-col-grid">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="section-title">Build Your 5-Move Conversation Plan</h2>
              <p class="muted">Enter your goal and expected pushback to map 5 alternating levels (31 moves) locally on your device.</p>
            </div>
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
                  placeholder="e.g., Q4 Salary & Promotion Conversation"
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
                  placeholder="What concrete outcome do you want? e.g., Agree on a 10% raise or a written 60-day promotion plan"
                >${escapeHtml(draft.goal)}</textarea>
                <span class="field-hint">Specific, measurable goals produce sharper opening and closing moves.</span>
              </div>

              <div class="field">
                <label class="field-label" for="setup-counterpart">Counterpart / Audience</label>
                <input
                  id="setup-counterpart"
                  name="counterpart"
                  class="input"
                  type="text"
                  maxlength="120"
                  placeholder="e.g., Engineering Manager, VP of Sales, Landlord, Client"
                  value="${escapeHtml(draft.counterpart)}"
                >
              </div>

              <div class="field">
                <span class="field-label" id="setup-tone-label">Conversation Tone</span>
                <div class="pill-group" role="group" aria-labelledby="setup-tone-label">
                  ${TONE_OPTIONS.map((tone) => `
                    <button
                      type="button"
                      class="pill-option ${draft.tone === tone ? 'is-selected' : ''}"
                      data-tone-option="${escapeHtml(tone)}"
                      aria-pressed="${draft.tone === tone ? 'true' : 'false'}"
                    >${escapeHtml(tone)}</button>
                  `).join('')}
                </div>
              </div>

              <div class="field">
                <span class="field-label" id="setup-stakes-label">Stakes Level</span>
                <div class="pill-group" role="group" aria-labelledby="setup-stakes-label">
                  ${STAKES_OPTIONS.map((stakes) => `
                    <button
                      type="button"
                      class="pill-option ${draft.stakes === stakes ? 'is-selected' : ''}"
                      data-stakes-option="${escapeHtml(stakes)}"
                      aria-pressed="${draft.stakes === stakes ? 'true' : 'false'}"
                    >${escapeHtml(stakes)} Stakes</button>
                  `).join('')}
                </div>
              </div>

              <div class="field">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
                  <label class="field-label" for="setup-obj-0">Expected Objections</label>
                  ${draft.objections.length < 5 ? `
                    <button type="button" class="btn btn-ghost btn-sm" id="add-objection-btn">+ Add Objection</button>
                  ` : ''}
                </div>
                <span class="field-hint">List the toughest pushbacks you expect. Each shapes a full branch of counter-moves.</span>
                <div class="objection-list">
                  ${draft.objections.map((obj, idx) => `
                    <div class="objection-row">
                      <input
                        id="setup-obj-${idx}"
                        name="objection-${idx}"
                        class="input"
                        type="text"
                        maxlength="220"
                        data-objection-index="${idx}"
                        aria-label="Expected Objection ${idx + 1}"
                        placeholder="${idx === 0 ? 'e.g., Budget is frozen until next quarter' : 'e.g., We need more proof before changing scope'}"
                        value="${escapeHtml(obj)}"
                      >
                      ${draft.objections.length > 1 ? `
                        <button type="button" class="icon-btn" data-remove-objection="${idx}" aria-label="Remove objection ${idx + 1}">✕</button>
                      ` : ''}
                    </div>
                  `).join('')}
                </div>
              </div>

              <div style="display:flex; flex-wrap:wrap; gap:0.65rem; padding-top:0.25rem;">
                <button type="submit" class="btn btn-primary" id="generate-tree-btn">
                  Generate 5-Move Tree
                </button>
                <button type="button" class="btn btn-secondary" id="reset-setup-btn">
                  Clear Form
                </button>
              </div>
            </form>
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:1.25rem;">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title">Worked Sample Scenarios</h2>
                <p class="muted">Explore a realistic 5-level plan immediately or customize a template.</p>
              </div>
            </div>
            <div class="card-body">
              <div class="preset-list">
                ${WORKED_PRESETS.map((preset) => `
                  <div class="preset-card">
                    <div class="tree-node-meta">
                      <span class="badge">${escapeHtml(preset.tone)}</span>
                      <span class="badge ${preset.stakes === 'High' ? 'risk-high' : 'risk-medium'}">${escapeHtml(preset.stakes)} Stakes</span>
                    </div>
                    <strong style="font-size:0.92rem;">${escapeHtml(preset.title)}</strong>
                    <p class="muted" style="font-size:0.8rem;">${escapeHtml(preset.goal)}</p>
                    <div style="display:flex; gap:0.45rem; flex-wrap:wrap; margin-top:0.25rem;">
                      <button type="button" class="btn btn-primary btn-sm" data-run-preset="${escapeHtml(preset.id)}">Use &amp; Generate</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-fill-preset="${escapeHtml(preset.id)}">Load into Form</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="section-title">Saved Plans (${plans.length})</h2>
                <p class="muted">Stored offline on ${escapeHtml(state.deviceName)}.</p>
              </div>
            </div>
            <div class="card-body">
              <div class="preset-list">
                ${plans.map((plan) => {
                  const stats = computeRehearsalStats(plan);
                  const nodeCount = getAllNodes(plan).length;
                  const isActive = activePlan && activePlan.id === plan.id;
                  const isShared = plan.ownership?.source === 'shared';
                  return `
                    <div class="preset-card ${isActive ? 'is-active-plan' : ''}">
                      <div class="tree-node-meta">
                        ${isActive ? '<span class="badge speaker-badge speaker-me">Active</span>' : ''}
                        <span class="badge">${nodeCount} moves</span>
                        <span class="badge">${stats.readinessScore}% ready</span>
                        <span class="badge ${isShared ? 'tactic-tag' : ''}">
                          ${isShared ? `Shared from ${escapeHtml(plan.ownership?.receivedFromDeviceName || 'Peer')}` : 'Local'}
                        </span>
                      </div>
                      <strong style="font-size:0.9rem;">${escapeHtml(plan.setup.title)}</strong>
                      <p class="muted" style="font-size:0.78rem;">With ${escapeHtml(plan.setup.counterpart)} · ${escapeHtml(plan.setup.tone)}</p>
                      <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-top:0.25rem;">
                        <button type="button" class="btn btn-secondary btn-sm" data-open-plan="${escapeHtml(plan.id)}">Open Tree</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-dup-plan="${escapeHtml(plan.id)}">Duplicate</button>
                        ${plans.length > 1 ? `
                          <button type="button" class="btn btn-danger btn-sm" data-del-plan="${escapeHtml(plan.id)}">Delete</button>
                        ` : ''}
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

    bindEvents();
  }

  function bindEvents() {
    const form = rootEl.querySelector('#setup-form');
    form?.addEventListener('input', syncDraftFromDom);

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      syncDraftFromDom();
      const goal = draft.goal.trim();
      if (!goal) {
        onToast?.('Please enter your conversation goal before generating a tree.', 'warn');
        rootEl.querySelector('#setup-goal')?.focus();
        return;
      }
      const plan = store.createAndActivatePlan({
        title: draft.title.trim(),
        goal,
        counterpart: draft.counterpart.trim() || 'Counterpart',
        tone: draft.tone,
        stakes: draft.stakes,
        objections: draft.objections.map((o) => o.trim()).filter(Boolean),
      });
      onToast?.(`Generated 5-level tree for “${plan.setup.title}”.`, 'success');
      onTreeGenerated?.(plan);
    });

    rootEl.querySelector('#reset-setup-btn')?.addEventListener('click', () => {
      draft.title = '';
      draft.goal = '';
      draft.counterpart = '';
      draft.tone = 'Collaborative';
      draft.stakes = 'Medium';
      draft.objections = ['', ''];
      render();
      rootEl.querySelector('#setup-goal')?.focus();
    });

    rootEl.querySelector('#add-objection-btn')?.addEventListener('click', () => {
      syncDraftFromDom();
      if (draft.objections.length < 5) {
        draft.objections.push('');
        render();
        rootEl.querySelector(`#setup-obj-${draft.objections.length - 1}`)?.focus();
      }
    });

    rootEl.querySelectorAll('[data-remove-objection]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        const idx = Number(btn.dataset.removeObjection);
        if (draft.objections.length > 1) {
          draft.objections.splice(idx, 1);
          render();
        }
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

    rootEl.querySelectorAll('[data-fill-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = WORKED_PRESETS.find((p) => p.id === btn.dataset.fillPreset);
        if (!preset) return;
        loadPresetIntoDraft(preset);
        render();
        onToast?.(`Loaded “${preset.title}” into Setup. Edit or click Generate.`, 'info');
      });
    });

    rootEl.querySelectorAll('[data-run-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = WORKED_PRESETS.find((p) => p.id === btn.dataset.runPreset);
        if (!preset) return;
        loadPresetIntoDraft(preset);
        const plan = store.createAndActivatePlan(preset);
        onToast?.(`Generated worked sample “${plan.setup.title}”.`, 'success');
        onTreeGenerated?.(plan);
      });
    });

    rootEl.querySelectorAll('[data-open-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const planId = btn.dataset.openPlan;
        store.setActivePlan(planId);
        onTreeGenerated?.(planId);
      });
    });

    rootEl.querySelectorAll('[data-dup-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const copy = store.duplicatePlan(btn.dataset.dupPlan);
        if (copy) onToast?.(`Created local copy “${copy.setup.title}”.`, 'success');
      });
    });

    rootEl.querySelectorAll('[data-del-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ok = store.deletePlan(btn.dataset.delPlan);
        if (ok) onToast?.('Plan deleted. Press Undo to restore.', 'info');
      });
    });
  }

  return { render };
}
