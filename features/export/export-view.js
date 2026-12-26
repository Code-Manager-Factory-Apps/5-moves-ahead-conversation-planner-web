import { getTacticById } from '../../shared/tactics.js';
import { escapeHtml, scoreNodePriority, scoreObjectionRisk } from '../../shared/tree-utils.js';

const childrenOf = (plan, node) => (node?.childIds || node?.children || []).map((id) => plan.nodes?.[id]).filter(Boolean);
const tacticName = (node) => node?.tacticName || getTacticById(node?.tacticId).name;

const WIN_ANSI_EXTRAS = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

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
  const objections = Object.values(plan.nodes || {})
    .filter((n) => n.speaker === 'them' && childrenOf(plan, n).length > 0)
    .sort((a, b) => scoreObjectionRisk(b) - scoreObjectionRisk(a))
    .slice(0, 4);
  const topObjections = objections.map((objection) => {
    const responses = childrenOf(plan, objection).sort((a, b) => scoreNodePriority(b) - scoreNodePriority(a));
    const primary = responses[0];
    const fallback = responses[1];
    return {
      objection: objection.line,
      primaryLine: primary?.line || '',
      primaryTactic: primary ? tacticName(primary) : '',
      fallbackLine: fallback?.line || '',
      fallbackTactic: fallback ? tacticName(fallback) : '',
    };
  });
  const tacticsUsed = [...new Set(primaryPath.filter((n) => n.speaker === 'me').map((n) => n.tacticId).filter(Boolean))]
    .slice(0, 6)
    .map((id) => {
      const t = getTacticById(id);
      return { name: t.name, shortDesc: t.shortDesc || t.summary || '' };
    });
  const walkAway = Object.values(plan.nodes || {}).find(
    (n) => n.tacticId === 'graceful-boundary' || n.tacticId === 'walk_away',
  );
  return {
    title: plan.setup?.title || 'Conversation Plan',
    goal: plan.setup?.goal || '',
    counterpart: plan.setup?.counterpart || 'Counterpart',
    tone: plan.setup?.tone || 'friendly',
    stakes: plan.setup?.stakes || 'medium',
    stakesNote: plan.setup?.stakesNote || '',
    generatedDate: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    disclaimer: 'Prepared from your own inputs and the built-in tactics library. This is a practice aid, not a prediction of human behavior.',
    mainPath: primaryPath.map((n) => ({
      level: n.depth + 1,
      speaker: n.speaker,
      label: n.label || '',
      line: n.line || '',
      reason: n.reason || '',
      tacticName: n.speaker === 'me' ? tacticName(n) : '',
    })),
    topObjections,
    walkAwayLine: walkAway?.line || plan.setup?.stakesNote || '',
    tacticsUsed,
  };
}

function htmlForModel(model, includeRationale = true) {
  if (!model) {
    return '<article class="cheat-sheet-page"><h2>No plan selected</h2><p>Create a plan in Setup to preview a cheat sheet.</p></article>';
  }
  return `<article class="cheat-sheet-page" aria-label="One-page conversation cheat sheet">
    <header class="cs-header">
      <div class="cs-kicker">5 MOVES AHEAD · CONVERSATION CHEAT SHEET</div>
      <h2>${escapeHtml(model.title)}</h2>
      <p><strong>Goal:</strong> ${escapeHtml(model.goal)}</p>
      <p><strong>With:</strong> ${escapeHtml(model.counterpart)} · <strong>Tone:</strong> ${escapeHtml(model.tone)} · <strong>Stakes:</strong> ${escapeHtml(model.stakes)}${model.stakesNote ? ` — ${escapeHtml(model.stakesNote)}` : ''}</p>
      <small>Prepared ${escapeHtml(model.generatedDate)}</small>
    </header>
    <div class="cs-grid">
      <section class="cs-section">
        <h3>Main path</h3>
        <ol class="cs-move-list">
          ${model.mainPath.map((m) => `
            <li class="cs-move-item ${m.speaker === 'me' ? 'is-me' : 'is-them'}">
              <div class="cs-move-top">
                <strong>Move ${m.level} · ${m.speaker === 'me' ? 'You' : escapeHtml(model.counterpart)}</strong>
                ${m.tacticName ? `<span class="badge">${escapeHtml(m.tacticName)}</span>` : ''}
              </div>
              <p class="cs-line">${escapeHtml(m.line)}</p>
              ${includeRationale && m.reason ? `<p class="cs-reason">${escapeHtml(m.reason)}</p>` : ''}
            </li>
          `).join('')}
        </ol>
      </section>
      <section class="cs-section">
        <h3>Likely objections &amp; counters</h3>
        <div class="cs-branch-list">
          ${model.topObjections.map((o, i) => `
            <article class="cs-branch-card">
              <strong>${i + 1}. ${escapeHtml(o.objection)}</strong>
              ${o.primaryLine ? `<p><b>${escapeHtml(o.primaryTactic)}:</b> ${escapeHtml(o.primaryLine)}</p>` : ''}
              ${o.fallbackLine ? `<p><b>Fallback · ${escapeHtml(o.fallbackTactic)}:</b> ${escapeHtml(o.fallbackLine)}</p>` : ''}
            </article>
          `).join('')}
        </div>
        ${model.walkAwayLine ? `<p class="cs-boundary"><strong>If the fit is wrong:</strong> ${escapeHtml(model.walkAwayLine)}</p>` : ''}
        ${model.tacticsUsed.length ? `
          <div class="cs-tactics-box">
            <h3>Key tactics</h3>
            <ul>
              ${model.tacticsUsed.map((t) => `<li><strong>${escapeHtml(t.name)}:</strong> ${escapeHtml(t.shortDesc)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
      </section>
    </div>
    <footer class="cs-footer">${escapeHtml(model.disclaimer)}</footer>
  </article>`;
}

function buildPdfLines(model, includeRationale) {
  const lines = [
    { text: '5 MOVES AHEAD · CONVERSATION CHEAT SHEET', bold: true, size: 10 },
    { text: model.title, bold: true, size: 14 },
    { text: `Goal: ${model.goal}`, size: 9.5 },
    {
      text: `With: ${model.counterpart} · Tone: ${model.tone} · Stakes: ${model.stakes}${model.stakesNote ? ` — ${model.stakesNote}` : ''}`,
      size: 9,
    },
    { text: `Prepared: ${model.generatedDate}`, size: 8.5 },
    { text: '', size: 8 },
    { text: 'MAIN PATH', bold: true, size: 10.5 },
  ];

  model.mainPath.forEach((m) => {
    const who = m.speaker === 'me' ? 'You' : model.counterpart;
    lines.push({
      text: `Move ${m.level} (${who})${m.tacticName ? ` [${m.tacticName}]` : ''}: ${m.line}`,
      size: 9,
    });
    if (includeRationale && m.reason) {
      lines.push({ text: `  Why: ${m.reason}`, size: 8.5, indent: true });
    }
  });

  if (model.topObjections.length > 0) {
    lines.push({ text: '', size: 8 });
    lines.push({ text: 'LIKELY OBJECTIONS & COUNTERS', bold: true, size: 10.5 });
    model.topObjections.forEach((o, i) => {
      lines.push({ text: `${i + 1}. ${o.objection}`, bold: true, size: 9 });
      if (o.primaryLine) lines.push({ text: `  ${o.primaryTactic}: ${o.primaryLine}`, size: 8.8, indent: true });
      if (o.fallbackLine) lines.push({ text: `  Fallback (${o.fallbackTactic}): ${o.fallbackLine}`, size: 8.8, indent: true });
    });
  }

  if (model.walkAwayLine) {
    lines.push({ text: '', size: 8 });
    lines.push({ text: `WALK-AWAY / BOUNDARY: ${model.walkAwayLine}`, bold: true, size: 9 });
  }

  if (model.tacticsUsed.length > 0) {
    lines.push({ text: '', size: 8 });
    lines.push({ text: 'KEY TACTICS', bold: true, size: 10.5 });
    model.tacticsUsed.forEach((t) => {
      lines.push({ text: `• ${t.name}: ${t.shortDesc}`, size: 8.8 });
    });
  }

  lines.push({ text: '', size: 8 });
  lines.push({ text: model.disclaimer, size: 8 });
  return lines;
}

function isWinAnsiEncodable(text) {
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) continue;
    if (cp >= 0x20 && cp <= 0x7e) continue;
    if (cp >= 0xa0 && cp <= 0xff) continue;
    if (WIN_ANSI_EXTRAS.has(cp)) continue;
    return false;
  }
  return true;
}

function encodeWinAnsiPdfLiteral(text) {
  const out = [0x28]; // '('
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    let byte = 0x20;
    if (cp >= 0x20 && cp <= 0x7e) byte = cp;
    else if (cp >= 0xa0 && cp <= 0xff) byte = cp;
    else if (WIN_ANSI_EXTRAS.has(cp)) byte = WIN_ANSI_EXTRAS.get(cp);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out.push(0x5c, byte);
    } else {
      out.push(byte);
    }
  }
  out.push(0x29); // ')'
  return new Uint8Array(out);
}

function wrapTextChars(text, maxChars = 90) {
  const raw = String(text || '');
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const rows = [];
  let current = '';

  const pushLongToken = (token) => {
    const chars = [...token];
    for (let i = 0; i < chars.length; i += maxChars) {
      rows.push(chars.slice(i, i + maxChars).join(''));
    }
  };

  for (const word of words) {
    if (!word) continue;
    if ([...word].length > maxChars) {
      if (current) {
        rows.push(current);
        current = '';
      }
      pushLongToken(word);
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if ([...candidate].length > maxChars) {
      if (current) rows.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) rows.push(current);
  return rows.length ? rows : [''];
}

function concatBytes(parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    merged.set(part, pos);
    pos += part.length;
  }
  return merged;
}

function assemblePdf(objectBytesList) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushBytes = (bytes) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushText = (str) => pushBytes(enc.encode(str));

  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets = [0];
  objectBytesList.forEach((objBytes, idx) => {
    offsets.push(offset);
    pushText(`${idx + 1} 0 obj\n`);
    pushBytes(objBytes);
    pushText('\nendobj\n');
  });
  const xrefOffset = offset;
  pushText(`xref\n0 ${objectBytesList.length + 1}\n`);
  pushText('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${objectBytesList.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

function buildWinAnsiMultiPagePdf(entries) {
  const enc = new TextEncoder();
  const wrappedEntries = [];
  for (const entry of entries) {
    const maxChars = entry.size >= 12 ? 96 : 132;
    const rows = wrapTextChars(entry.text, maxChars);
    rows.forEach((row) => {
      wrappedEntries.push({ text: row, bold: Boolean(entry.bold), size: Math.max(5.5, (entry.size || 9) * 0.68) });
    });
  }

  // Paginate across as many Letter pages as needed (no content dropped!)
  const pageTopY = 770;
  const pageBottomY = 24;
  const pages = [];
  let currentPage = [];
  let cursorY = pageTopY;

  for (const row of wrappedEntries) {
    const leading = row.text === '' ? 7 : Math.round((row.size || 9) * 1.32);
    if (cursorY - leading < pageBottomY && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      cursorY = pageTopY;
    }
    currentPage.push({ ...row, y: cursorY });
    cursorY -= leading;
  }
  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }

  // Object layout:
  // 1: Catalog, 2: Pages, 3: Helvetica (regular), 4: Helvetica-Bold
  // For each page i: pageObj = 5 + i*2, contentObj = 6 + i*2
  const pageObjNums = pages.map((_, i) => 5 + i * 2);
  const objects = [
    enc.encode('<< /Type /Catalog /Pages 2 0 R >>'),
    enc.encode(`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`),
    enc.encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    enc.encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
  ];

  pages.forEach((pageRows, pageIndex) => {
    const contentObjNum = 6 + pageIndex * 2;
    const streamParts = [];
    for (const row of pageRows) {
      if (!row.text) continue;
      const fontKey = row.bold ? '/F2' : '/F1';
      streamParts.push(enc.encode(`BT ${fontKey} ${row.size} Tf 42 ${row.y} Td `));
      streamParts.push(encodeWinAnsiPdfLiteral(row.text));
      streamParts.push(enc.encode(' Tj ET\n'));
    }
    if (pages.length > 1) {
      streamParts.push(enc.encode(`BT /F1 8 Tf 510 24 Td (Page ${pageIndex + 1} of ${pages.length}) Tj ET\n`));
    }
    const streamBytes = concatBytes(streamParts);
    objects.push(enc.encode(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    ));
    objects.push(concatBytes([
      enc.encode(`<< /Length ${streamBytes.length} >>\nstream\n`),
      streamBytes,
      enc.encode('\nendstream'),
    ]));
  });

  return assemblePdf(objects);
}

function wrapCanvasText(ctx, text, maxWidth) {
  const raw = String(text || '');
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const rows = [];
  let line = '';

  const splitByChars = (token) => {
    let chunk = '';
    for (const ch of [...token]) {
      const test = chunk + ch;
      if (ctx.measureText(test).width > maxWidth && chunk) {
        rows.push(chunk);
        chunk = ch;
      } else {
        chunk = test;
      }
    }
    return chunk;
  };

  for (const word of words) {
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else if (ctx.measureText(word).width > maxWidth) {
      if (line) {
        rows.push(line);
        line = '';
      }
      line = splitByChars(word);
    } else {
      if (line) rows.push(line);
      line = word;
    }
  }
  if (line) rows.push(line);
  return rows.length ? rows : [''];
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildUnicodeCanvasPdf(entries) {
  if (typeof document === 'undefined') {
    return buildWinAnsiMultiPagePdf(entries);
  }
  const scale = 2;
  const pageW = 612 * scale;
  const pageH = 792 * scale;
  const marginX = 42 * scale;
  const topY = 48 * scale;
  const bottomY = pageH - 48 * scale;
  const contentW = pageW - marginX * 2;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return buildWinAnsiMultiPagePdf(entries);

  const layoutRows = [];
  for (const entry of entries) {
    const fontPx = Math.round((entry.size || 9.5) * scale);
    const font = `${entry.bold ? '700 ' : '400 '}${fontPx}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    mctx.font = font;
    const indentPx = entry.indent ? 12 * scale : 0;
    const rows = wrapCanvasText(mctx, entry.text, contentW - indentPx);
    rows.forEach((row) => {
      layoutRows.push({
        text: row,
        font,
        lineHeight: row === '' ? Math.round(7 * scale) : Math.round(fontPx * 1.42),
        x: marginX + indentPx,
        bold: Boolean(entry.bold),
      });
    });
  }

  const pages = [];
  let pageRows = [];
  let y = topY;
  for (const row of layoutRows) {
    if (y + row.lineHeight > bottomY && pageRows.length > 0) {
      pages.push(pageRows);
      pageRows = [];
      y = topY;
    }
    pageRows.push({ ...row, y });
    y += row.lineHeight;
  }
  if (pageRows.length > 0 || pages.length === 0) {
    pages.push(pageRows);
  }

  const pageImages = pages.map((rows, idx) => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageW, pageH);
    ctx.textBaseline = 'top';
    for (const row of rows) {
      if (!row.text) continue;
      ctx.font = row.font;
      ctx.fillStyle = row.bold ? '#17212b' : '#2c3640';
      ctx.fillText(row.text, row.x, row.y);
    }
    if (pages.length > 1) {
      ctx.font = `400 ${8.5 * scale}px system-ui, sans-serif`;
      ctx.fillStyle = '#6b7280';
      ctx.fillText(`Page ${idx + 1} of ${pages.length}`, pageW - marginX - 95 * scale, pageH - 28 * scale);
    }
    return dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92));
  });

  const enc = new TextEncoder();
  // 1: Catalog, 2: Pages
  // Each page i uses 3 objects: pageObj = 3 + i*3, imgObj = 4 + i*3, contentObj = 5 + i*3
  const pageObjNums = pageImages.map((_, i) => 3 + i * 3);
  const objects = [
    enc.encode('<< /Type /Catalog /Pages 2 0 R >>'),
    enc.encode(`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageImages.length} >>`),
  ];

  pageImages.forEach((jpegBytes, i) => {
    const imgObjNum = 4 + i * 3;
    const contentObjNum = 5 + i * 3;
    const drawStream = enc.encode('q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n');
    objects.push(enc.encode(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 ${imgObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    ));
    objects.push(concatBytes([
      enc.encode(`<< /Type /XObject /Subtype /Image /Width ${pageW} /Height ${pageH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
      jpegBytes,
      enc.encode('\nendstream'),
    ]));
    objects.push(concatBytes([
      enc.encode(`<< /Length ${drawStream.length} >>\nstream\n`),
      drawStream,
      enc.encode('\nendstream'),
    ]));
  });

  return assemblePdf(objects);
}

export function makePdf(model, { includeRationale = true } = {}) {
  const entries = buildPdfLines(model, includeRationale);
  const allText = entries.map((e) => e.text).join('\n');
  if (isWinAnsiEncodable(allText)) {
    return buildWinAnsiMultiPagePdf(entries);
  }
  return buildUnicodeCanvasPdf(entries);
}

export function initExportView({ rootEl, printRootEl, store, onToast }) {
  let includeRationale = true;
  const syncPrintRoot = () => {
    if (printRootEl) {
      printRootEl.innerHTML = htmlForModel(buildCheatSheetModel(store.getActivePlan()), includeRationale);
      printRootEl.setAttribute('aria-hidden', 'false');
    }
  };
  function render() {
    const plan = store.getActivePlan();
    const model = buildCheatSheetModel(plan);
    rootEl.innerHTML = `
      <div class="export-toolbar">
        <div>
          <h2 class="section-title" style="margin:0">One-Page Cheat Sheet</h2>
          <p class="muted">A live, print-ready summary of your main path and likely objections.</p>
        </div>
        <div class="export-actions" style="display:flex; flex-wrap:wrap; align-items:center; gap:0.65rem;">
          <label style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.86rem;"><input id="export-rationale" type="checkbox" ${includeRationale ? 'checked' : ''}> Include rationale</label>
          <button class="btn btn-primary" id="export-print" type="button" ${plan ? '' : 'disabled'}>Print Cheat Sheet</button>
          <button class="btn btn-secondary" id="export-pdf" type="button" ${plan ? '' : 'disabled'}>Download PDF</button>
        </div>
      </div>
      <div class="export-preview">${htmlForModel(model, includeRationale)}</div>
    `;
    syncPrintRoot();
    rootEl.querySelector('#export-rationale')?.addEventListener('change', (e) => {
      includeRationale = e.target.checked;
      render();
    });
    rootEl.querySelector('#export-print')?.addEventListener('click', () => {
      syncPrintRoot();
      window.print();
    });
    rootEl.querySelector('#export-pdf')?.addEventListener('click', () => {
      if (!model) return;
      const url = URL.createObjectURL(makePdf(model, { includeRationale }));
      const a = document.createElement('a');
      const slug = model.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'conversation-cheat-sheet';
      a.href = url;
      a.download = `${slug}-cheat-sheet.pdf`;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onToast?.('Downloaded PDF cheat sheet.', 'success');
    });
  }
  window.addEventListener('beforeprint', syncPrintRoot);
  syncPrintRoot();
  return { render, syncPrintRoot };
}
