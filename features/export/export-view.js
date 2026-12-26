import { getTacticById } from '../../shared/tactics.js';
import { escapeHtml, scoreNodePriority, scoreObjectionRisk } from '../../shared/tree-utils.js';

const childrenOf = (plan, node) => (node?.childIds || node?.children || []).map((id) => plan.nodes?.[id]).filter(Boolean);
const riskOf = (node) => node?.riskLevel || node?.risk || 'medium';
const tacticName = (node) => node?.tacticName || getTacticById(node?.tacticId).name;

export function buildCheatSheetModel(plan) {
  if (!plan) return null;
  const primaryPath = [];
  const seen = new Set();
  let node = plan.nodes?.[plan.rootId];
  while (node && !seen.has(node.id) && primaryPath.length < 6) {
    primaryPath.push(node);
    seen.add(node.id);
    node = childrenOf(plan, node).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a))[0];
  }
  const objections = Object.values(plan.nodes || {}).filter((n) => n.speaker === 'them')
    .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a)).slice(0, 3);
  const topObjections = objections.map((objection) => {
    const responses = childrenOf(plan, objection).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a));
    const primary = responses[0];
    const fallback = responses[1];
    return { objection: objection.line, primaryLine: primary?.line || '', primaryTactic: primary ? tacticName(primary) : '', fallbackLine: fallback?.line || '', fallbackTactic: fallback ? tacticName(fallback) : '' };
  });
  const tacticsUsed = [...new Set(primaryPath.filter((n) => n.speaker === 'me').map((n) => n.tacticId).filter(Boolean))]
    .slice(0, 5).map((id) => { const t = getTacticById(id); return { name: t.name, shortDesc: t.shortDesc || t.summary || '' }; });
  const walkAway = Object.values(plan.nodes || {}).find((n) => n.tacticId === 'walk_away');
  return {
    title: plan.setup?.title || 'Conversation Plan', goal: plan.setup?.goal || '', counterpart: plan.setup?.counterpart || 'Counterpart',
    tone: plan.setup?.tone || 'friendly', stakes: plan.setup?.stakes || 'medium', stakesNote: plan.setup?.stakesNote || '',
    generatedDate: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    disclaimer: 'Prepared from your own inputs and the built-in tactics library. This is a practice aid, not a prediction of human behavior.',
    mainPath: primaryPath.map((n) => ({ level: n.depth + 1, speaker: n.speaker, label: n.label || '', line: n.line || '', reason: n.reason || '', tacticName: n.speaker === 'me' ? tacticName(n) : '' })),
    topObjections, walkAwayLine: walkAway?.line || '', tacticsUsed,
  };
}

function htmlForModel(model, includeRationale = true) {
  if (!model) return '<article class="cheat-sheet-page"><h2>No plan selected</h2><p>Create a plan in Setup to preview a cheat sheet.</p></article>';
  return `<article class="cheat-sheet-page" aria-label="One-page conversation cheat sheet">
    <header class="cs-header"><div class="cs-kicker">5 MOVES AHEAD · CONVERSATION CHEAT SHEET</div><h2>${escapeHtml(model.title)}</h2><p><strong>Goal:</strong> ${escapeHtml(model.goal)}</p><p><strong>With:</strong> ${escapeHtml(model.counterpart)} · <strong>Tone:</strong> ${escapeHtml(model.tone)} · <strong>Stakes:</strong> ${escapeHtml(model.stakes)}${model.stakesNote ? ` — ${escapeHtml(model.stakesNote)}` : ''}</p><small>Prepared ${escapeHtml(model.generatedDate)}</small></header>
    <div class="cs-grid"><section class="cs-section"><h3>Main path</h3><ol class="cs-move-list">${model.mainPath.map((m) => `<li class="cs-move-item ${m.speaker === 'me' ? 'is-me' : 'is-them'}"><div class="cs-move-top"><strong>Move ${m.level} · ${m.speaker === 'me' ? 'You' : escapeHtml(model.counterpart)}</strong>${m.tacticName ? `<span class="badge">${escapeHtml(m.tacticName)}</span>` : ''}</div><p class="cs-line">${escapeHtml(m.line)}</p>${includeRationale && m.reason ? `<p class="cs-reason">${escapeHtml(m.reason)}</p>` : ''}</li>`).join('')}</ol></section>
    <section class="cs-section"><h3>Likely objections &amp; counters</h3><div class="cs-branch-list">${model.topObjections.map((o, i) => `<article class="cs-branch-card"><strong>${i + 1}. ${escapeHtml(o.objection)}</strong>${o.primaryLine ? `<p><b>${escapeHtml(o.primaryTactic)}:</b> ${escapeHtml(o.primaryLine)}</p>` : ''}${o.fallbackLine ? `<p><b>Fallback · ${escapeHtml(o.fallbackTactic)}:</b> ${escapeHtml(o.fallbackLine)}</p>` : ''}</article>`).join('')}</div>${model.walkAwayLine ? `<p class="cs-boundary"><strong>If the fit is wrong:</strong> ${escapeHtml(model.walkAwayLine)}</p>` : ''}${model.tacticsUsed.length ? `<div class="cs-tactics-box"><h3>Key tactics</h3><ul>${model.tacticsUsed.map((t) => `<li><strong>${escapeHtml(t.name)}:</strong> ${escapeHtml(t.shortDesc)}</li>`).join('')}</ul></div>` : ''}</section></div>
    <footer class="cs-footer">${escapeHtml(model.disclaimer)}</footer></article>`;
}

function pdfEscape(value) { return String(value).normalize('NFKD').replace(/[^\x20-\x7e]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
function makePdf(model) {
  const lines = [`5 MOVES AHEAD | CONVERSATION CHEAT SHEET`, model.title, `Goal: ${model.goal}`, `With: ${model.counterpart} | Tone: ${model.tone} | Stakes: ${model.stakes}`, '', 'MAIN PATH'];
  model.mainPath.forEach((m) => { lines.push(`Move ${m.level} (${m.speaker === 'me' ? 'You' : model.counterpart})${m.tacticName ? ` [${m.tacticName}]` : ''}: ${m.line}`); if (m.reason) lines.push(`  Why: ${m.reason}`); });
  lines.push('', 'LIKELY OBJECTIONS & COUNTERS');
  model.topObjections.forEach((o, i) => { lines.push(`${i + 1}. ${o.objection}`); if (o.primaryLine) lines.push(`  ${o.primaryTactic}: ${o.primaryLine}`); if (o.fallbackLine) lines.push(`  Fallback (${o.fallbackTactic}): ${o.fallbackLine}`); });
  if (model.walkAwayLine) lines.push('', `BOUNDARY: ${model.walkAwayLine}`);
  lines.push('', model.disclaimer);
  const wrapped = lines.flatMap((line) => { const words = line.split(/\s+/); const out = []; let row = ''; for (const word of words) { if ((row + ' ' + word).trim().length > 92) { out.push(row); row = word; } else row = (row ? `${row} ` : '') + word; } out.push(row); return out; }).slice(0, 64);
  const ops = ['BT', '/F1 8 Tf', '42 754 Td', '10 TL'];
  wrapped.forEach((line, i) => { if (i) ops.push('T*'); ops.push(`(${pdfEscape(line)}) Tj`); });
  ops.push('ET');
  const stream = ops.join('\n');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}\nendstream`];
  let body = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(new TextEncoder().encode(body).length); body += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = new TextEncoder().encode(body).length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([body], { type: 'application/pdf' });
}

export function initExportView({ rootEl, printRootEl, store, onToast }) {
  let includeRationale = true;
  const syncPrintRoot = () => { if (printRootEl) { printRootEl.innerHTML = htmlForModel(buildCheatSheetModel(store.getActivePlan()), includeRationale); printRootEl.setAttribute('aria-hidden', 'false'); } };
  function render() {
    const plan = store.getActivePlan();
    const model = buildCheatSheetModel(plan);
    rootEl.innerHTML = `<div class="export-toolbar"><div><h2 class="section-title" style="margin:0">One-Page Cheat Sheet</h2><p class="muted">A live, print-ready summary of your main path and likely objections.</p></div><div class="export-actions"><label><input id="export-rationale" type="checkbox" ${includeRationale ? 'checked' : ''}> Include rationale</label><button class="btn btn-primary" id="export-print" type="button" ${plan ? '' : 'disabled'}>Print / Save PDF</button><button class="btn btn-secondary" id="export-pdf" type="button" ${plan ? '' : 'disabled'}>Download PDF</button></div></div><div class="export-preview">${htmlForModel(model, includeRationale)}</div>`;
    syncPrintRoot();
    rootEl.querySelector('#export-rationale')?.addEventListener('change', (e) => { includeRationale = e.target.checked; render(); });
    rootEl.querySelector('#export-print')?.addEventListener('click', () => { syncPrintRoot(); window.print(); });
    rootEl.querySelector('#export-pdf')?.addEventListener('click', () => {
      if (!model) return;
      const url = URL.createObjectURL(makePdf(model)); const a = document.createElement('a');
      const slug = model.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'conversation-cheat-sheet';
      a.href = url; a.download = `${slug}-cheat-sheet.pdf`; document.body.append(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500); onToast?.('Downloaded one-page PDF cheat sheet.', 'success');
    });
  }
  window.addEventListener('beforeprint', syncPrintRoot);
  syncPrintRoot();
  return { render, syncPrintRoot };
}
