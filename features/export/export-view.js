import { getTacticById } from '../../shared/tactics.js';
import {
  computeRehearsalStats,
  escapeHtml,
  getPrimaryPath,
  getTopObjectionBranches,
  LIKELIHOOD_LABELS,
  RISK_LABELS,
} from '../../shared/tree-utils.js';

export function initExportView({ rootEl, printRootEl, store, onToast }) {
  let includeRationale = true;

  function buildCheatSheetHtml(plan) {
    if (!plan) {
      return `
        <article class="cheat-sheet-page">
          <div class="cs-header">
            <h2 style="margin:0;">No Plan Selected</h2>
            <p class="muted">Create a plan in Setup to generate your one-page cheat sheet.</p>
          </div>
        </article>
      `;
    }

    const primaryPath = getPrimaryPath(plan);
    const topBranches = getTopObjectionBranches(plan, 4);
    const stats = computeRehearsalStats(plan);
    const usedTacticIds = new Set();
    for (const node of primaryPath) {
      if (node.speaker === 'me' && node.tacticId) usedTacticIds.add(node.tacticId);
    }
    for (const b of topBranches) {
      if (b.bestResponse?.tacticId) usedTacticIds.add(b.bestResponse.tacticId);
      if (b.closingMove?.tacticId) usedTacticIds.add(b.closingMove.tacticId);
    }
    const usedTactics = [...usedTacticIds].slice(0, 6).map((id) => getTacticById(id));
    const dateStr = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

    return `
      <article class="cheat-sheet-page" aria-label="One-page conversation cheat sheet">
        <header class="cs-header">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; flex-wrap:wrap;">
            <div>
              <div style="font-size:0.72rem; text-transform:uppercase; letter-spacing:0.08em; color:var(--primary); font-weight:700;">
                5 Moves Ahead · One-Page Cheat Sheet
              </div>
              <h2 style="margin:0.15rem 0 0.25rem; font-size:1.3rem;">${escapeHtml(plan.setup.title)}</h2>
            </div>
            <div style="text-align:right; font-size:0.78rem; color:var(--ink-secondary);">
              <div><strong>Readiness:</strong> ${stats.readinessScore}% (${stats.completedLeaves}/${stats.totalLeaves} paths)</div>
              <div>Prepared ${escapeHtml(dateStr)}</div>
            </div>
          </div>

          <div class="cs-meta-strip">
            <div><strong>Goal:</strong> ${escapeHtml(plan.setup.goal)}</div>
            <div>
              <strong>Counterpart:</strong> ${escapeHtml(plan.setup.counterpart)}
              &nbsp;·&nbsp; <strong>Tone:</strong> ${escapeHtml(plan.setup.tone)}
              &nbsp;·&nbsp; <strong>Stakes:</strong> ${escapeHtml(plan.setup.stakes)}
            </div>
          </div>
        </header>

        <div class="cs-grid">
          <section class="cs-section">
            <h3 class="cs-section-heading">Main 5-Move Path (Highest Likelihood)</h3>
            <ol class="cs-move-list">
              ${primaryPath.map((node) => {
                const isMe = node.speaker === 'me';
                const tactic = getTacticById(node.tacticId);
                return `
                  <li class="cs-move-item ${isMe ? 'is-me' : 'is-them'}">
                    <div class="cs-move-top">
                      <strong>Move ${node.depth} · ${isMe ? 'You' : escapeHtml(plan.setup.counterpart)}</strong>
                      ${isMe ? `<span class="badge tactic-tag">${escapeHtml(tactic.name)}</span>` : `
                        <span class="badge risk-${escapeHtml(node.risk)}">${escapeHtml(LIKELIHOOD_LABELS[node.likelihood])}</span>
                      `}
                    </div>
                    <p class="cs-line">${escapeHtml(node.line)}</p>
                    ${includeRationale && node.reason ? `<p class="cs-reason">${escapeHtml(node.reason)}</p>` : ''}
                  </li>
                `;
              }).join('')}
            </ol>
          </section>

          <section class="cs-section">
            <h3 class="cs-section-heading">Top Objection Branches &amp; Recovery Moves</h3>
            <div class="cs-branch-list">
              ${topBranches.map((branch, idx) => {
                const respTactic = branch.bestResponse ? getTacticById(branch.bestResponse.tacticId) : null;
                return `
                  <div class="cs-branch-card">
                    <div class="cs-move-top">
                      <strong>Objection #${idx + 1} (Move ${branch.objection.depth})</strong>
                      <span class="badge risk-${escapeHtml(branch.objection.risk)}">
                        ${escapeHtml(LIKELIHOOD_LABELS[branch.objection.likelihood])} · ${escapeHtml(RISK_LABELS[branch.objection.risk])}
                      </span>
                    </div>
                    <p class="cs-line" style="color:var(--them-ink);">${escapeHtml(branch.objection.line)}</p>
                    ${branch.bestResponse ? `
                      <div class="cs-counter">
                        <span class="cs-counter-label">Your Counter (${escapeHtml(respTactic?.name || 'Response')}):</span>
                        <span>${escapeHtml(branch.bestResponse.line)}</span>
                      </div>
                    ` : ''}
                    ${branch.closingMove && branch.closingMove.id !== branch.bestResponse?.id ? `
                      <div class="cs-counter">
                        <span class="cs-counter-label">Close (Move ${branch.closingMove.depth}):</span>
                        <span>${escapeHtml(branch.closingMove.line)}</span>
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>

            ${usedTactics.length ? `
              <div class="cs-tactics-box">
                <h4 style="margin:0 0 0.35rem; font-size:0.82rem; color:var(--primary); text-transform:uppercase; letter-spacing:0.04em;">
                  Key Tactics Quick Reference
                </h4>
                <ul class="cs-tactics-list">
                  ${usedTactics.map((t) => `
                    <li><strong>${escapeHtml(t.name)}:</strong> ${escapeHtml(t.summary)}</li>
                  `).join('')}
                </ul>
              </div>
            ` : ''}
          </section>
        </div>

        <footer class="cs-footer">
          Local &amp; grounded plan — generated from your inputs and built-in tactics library on this device.
        </footer>
      </article>
    `;
  }

  function buildPlainTextSummary(plan) {
    const primaryPath = getPrimaryPath(plan);
    const topBranches = getTopObjectionBranches(plan, 4);
    const lines = [
      `5 MOVES AHEAD — ONE-PAGE CHEAT SHEET`,
      `Plan: ${plan.setup.title}`,
      `Goal: ${plan.setup.goal}`,
      `Counterpart: ${plan.setup.counterpart} | Tone: ${plan.setup.tone} | Stakes: ${plan.setup.stakes}`,
      ``,
      `MAIN 5-MOVE PATH`,
      ...primaryPath.map((n) => {
        const who = n.speaker === 'me' ? 'YOU' : plan.setup.counterpart.toUpperCase();
        const tac = n.speaker === 'me' ? ` [${getTacticById(n.tacticId).name}]` : '';
        return `Move ${n.depth} (${who})${tac}: ${n.line}`;
      }),
      ``,
      `TOP OBJECTION BRANCHES`,
      ...topBranches.flatMap((b, i) => [
        `${i + 1}. Objection (M${b.objection.depth}, ${b.objection.likelihood}/${b.objection.risk}): ${b.objection.line}`,
        b.bestResponse ? `   Counter [${getTacticById(b.bestResponse.tacticId).name}]: ${b.bestResponse.line}` : '',
        b.closingMove && b.closingMove.id !== b.bestResponse?.id ? `   Close (M${b.closingMove.depth}): ${b.closingMove.line}` : '',
      ].filter(Boolean)),
    ];
    return lines.join('\n');
  }

  function syncPrintRoot() {
    const plan = store.getActivePlan();
    if (!printRootEl) return;
    printRootEl.innerHTML = buildCheatSheetHtml(plan);
    printRootEl.setAttribute('aria-hidden', 'false');
  }

  function downloadStandaloneHtml(plan) {
    const sheetHtml = buildCheatSheetHtml(plan);
    const doc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(plan.setup.title)} — 5 Moves Ahead Cheat Sheet</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #17212b; margin: 20px; line-height: 1.4; }
  .cheat-sheet-page { max-width: 820px; margin: 0 auto; }
  .cs-header { border-bottom: 2px solid #1e3a5f; padding-bottom: 10px; margin-bottom: 14px; }
  .cs-meta-strip { font-size: 0.88rem; margin-top: 6px; display: grid; gap: 4px; }
  .cs-grid { display: grid; grid-template-columns: 1.15fr 1fr; gap: 16px; }
  .cs-section-heading { font-size: 0.95rem; color: #1e3a5f; margin: 0 0 8px; border-bottom: 1px solid #dfd9ce; padding-bottom: 4px; }
  .cs-move-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
  .cs-move-item { border: 1px solid #dfd9ce; border-left: 3px solid #1e3a5f; border-radius: 6px; padding: 8px; }
  .cs-move-item.is-me { border-left-color: #15803d; background: #f5fbf7; }
  .cs-move-item.is-them { border-left-color: #b91c1c; background: #fff7f7; }
  .cs-move-top { display: flex; justify-content: space-between; gap: 6px; font-size: 0.78rem; margin-bottom: 4px; flex-wrap: wrap; }
  .cs-line { margin: 0; font-size: 0.86rem; font-weight: 600; }
  .cs-reason { margin: 3px 0 0; font-size: 0.76rem; color: #4a5568; }
  .cs-branch-list { display: grid; gap: 8px; }
  .cs-branch-card { border: 1px solid #dfd9ce; border-radius: 6px; padding: 8px; background: #faf9f6; }
  .cs-counter { font-size: 0.8rem; margin-top: 5px; }
  .cs-counter-label { font-weight: 700; color: #14532d; }
  .cs-tactics-box { margin-top: 10px; padding: 8px; border: 1px solid #ddd6fe; border-radius: 6px; background: #f5f3ff; }
  .cs-tactics-list { margin: 0; padding-left: 16px; font-size: 0.76rem; }
  .cs-footer { margin-top: 12px; padding-top: 6px; border-top: 1px solid #dfd9ce; font-size: 0.72rem; color: #6b7280; text-align: center; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 0.7rem; border: 1px solid #ccc; }
  @media print { @page { size: letter portrait; margin: 0.4in; } body { margin: 0; } }
</style>
</head>
<body>${sheetHtml}</body>
</html>`;

    const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = plan.setup.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cheat-sheet';
    a.href = url;
    a.download = `${slug}-cheat-sheet.html`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast?.('Downloaded standalone one-page HTML cheat sheet.', 'success');
  }

  function downloadPdf(plan) {
    const plain = buildPlainTextSummary(plan)
      .normalize('NFKD').replace(/[^\x20-\x7e\n]/g, '');
    const lines = plain.split('\n').slice(0, 48);
    const escapePdf = (value) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const commands = ['BT', '/F1 9 Tf', '42 754 Td', '12 TL'];
    lines.forEach((line, index) => {
      const wrapped = line.match(/.{1,105}/g) || [''];
      for (const part of wrapped) {
        if (index !== 0 || commands.length > 4) commands.push('T*');
        commands.push(`(${escapePdf(part)}) Tj`);
      }
    });
    commands.push('ET');
    const stream = commands.join('\n');
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      `<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}\nendstream`,
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(new TextEncoder().encode(pdf).length);
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xrefOffset = new TextEncoder().encode(pdf).length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach((offset) => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const a = document.createElement('a');
    const slug = plan.setup.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cheat-sheet';
    a.href = url;
    a.download = `${slug}-cheat-sheet.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast?.('Downloaded one-page PDF cheat sheet.', 'success');
  }

  window.addEventListener('beforeprint', syncPrintRoot);

  function render() {
    const plan = store.getActivePlan();
    const sheetHtml = buildCheatSheetHtml(plan);
    syncPrintRoot();

    rootEl.innerHTML = `
      <div class="export-toolbar">
        <div>
          <h2 class="section-title" style="margin:0;">One-Page Cheat Sheet</h2>
          <p class="muted">Print-ready summary of your main 5-move path, top objection counters, and key tactics.</p>
        </div>

        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem;">
          <label style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.82rem; cursor:pointer;">
            <input type="checkbox" id="export-include-rationale" ${includeRationale ? 'checked' : ''}>
            Include rationale
          </label>
          <button type="button" class="btn btn-primary btn-sm" id="export-print-btn" ${plan ? '' : 'disabled'}>
            Print / Save PDF
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="export-download-btn" ${plan ? '' : 'disabled'}>
            Download HTML
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="export-copy-btn" ${plan ? '' : 'disabled'}>
            Copy Text
          </button>
        </div>
      </div>

      ${sheetHtml}
    `;

    rootEl.querySelector('#export-include-rationale')?.addEventListener('change', (e) => {
      includeRationale = e.target.checked;
      render();
    });

    rootEl.querySelector('#export-print-btn')?.addEventListener('click', () => {
      if (plan) downloadPdf(plan);
    });

    rootEl.querySelector('#export-download-btn')?.addEventListener('click', () => {
      if (plan) downloadStandaloneHtml(plan);
    });

    rootEl.querySelector('#export-copy-btn')?.addEventListener('click', async () => {
      if (!plan) return;
      const text = buildPlainTextSummary(plan);
      try {
        await navigator.clipboard.writeText(text);
        onToast?.('Cheat sheet copied to clipboard.', 'success');
      } catch {
        onToast?.('Clipboard unavailable — use Download HTML or Print instead.', 'warn');
      }
    });
  }

  // Populate print root right away on init so printing works from any view
  syncPrintRoot();

  return { render, syncPrintRoot };
}
