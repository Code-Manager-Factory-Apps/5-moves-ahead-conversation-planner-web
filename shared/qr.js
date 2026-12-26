/**
 * Self-contained pure-JS QR Code SVG generator (Byte mode, EC Level L, Versions 1–4).
 * Zero external network calls or dependencies.
 */

const VERSION_SPECS = [
  null,
  { version: 1, size: 21, totalCodewords: 26, ecCodewords: 7, dataCodewords: 19, align: [] },
  { version: 2, size: 25, totalCodewords: 44, ecCodewords: 10, dataCodewords: 34, align: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, ecCodewords: 15, dataCodewords: 55, align: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, ecCodewords: 20, dataCodewords: 80, align: [6, 26] },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return Array.from(res.slice(data.length));
}

function chooseSpec(byteLen) {
  for (let v = 1; v <= 4; v += 1) {
    // 4-bit mode + 8-bit length = 12 bits + 8*byteLen + up to 4 terminator bits
    if (byteLen + 2 <= VERSION_SPECS[v].dataCodewords) {
      return VERSION_SPECS[v];
    }
  }
  return VERSION_SPECS[4];
}

function encodeDataCodewords(text, spec) {
  const bytes = Array.from(new TextEncoder().encode(text)).slice(0, spec.dataCodewords - 2);
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };
  // Mode 0100 (Byte)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.dataCodewords * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bits[i + b];
    codewords.push(byte);
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(pads[p % 2]);
    p += 1;
  }
  return codewords;
}

function computeFormatBits(ecLevelBits, maskPattern) {
  const data = (ecLevelBits << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function buildQrMatrix(text) {
  const spec = chooseSpec(new TextEncoder().encode(text).length);
  const n = spec.size;
  const matrix = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const isFunc = Array.from({ length: n }, () => new Uint8Array(n));

  function setFunc(r, c, val) {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    matrix[r][c] = val ? 1 : 0;
    isFunc[r][c] = 1;
  }

  function placeFinder(top, left) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFunc(rr, cc, inOuter && (onBorder || inCenter) ? 1 : 0);
      }
    }
  }

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0 ? 1 : 0);
    setFunc(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // Alignment pattern (Versions 2-4 have one center at [last, last])
  if (spec.align.length >= 2) {
    const center = spec.align[spec.align.length - 1];
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) {
        const onEdge = Math.abs(r) === 2 || Math.abs(c) === 2;
        const atMid = r === 0 && c === 0;
        setFunc(center + r, center + c, onEdge || atMid ? 1 : 0);
      }
    }
  }

  // Reserve format info cells & dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, n - 1 - i, 0);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(n - 1 - i, 8, 0);
  }
  setFunc(n - 8, 8, 1); // Dark module

  // Encode data + RS EC codewords
  const dataCW = encodeDataCodewords(text, spec);
  const ecCW = rsEncode(dataCW, spec.ecCodewords);
  const allCW = [...dataCW, ...ecCW];
  const bitStream = [];
  for (const cw of allCW) {
    for (let b = 7; b >= 0; b -= 1) bitStream.push((cw >> b) & 1);
  }

  // Place data bits in upward/downward 2-column zigzag with mask 0 ((r + c) % 2 === 0)
  const maskPattern = 0;
  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step += 1) {
      const row = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (!isFunc[row][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
          bitIdx += 1;
          const masked = (row + c) % 2 === 0 ? bit ^ 1 : bit;
          matrix[row][c] = masked;
        }
      }
    }
    upward = !upward;
  }

  // Write format info (EC Level L = 0b01, Mask = 0)
  const fmt = computeFormatBits(0b01, maskPattern);
  const fmtBits = [];
  for (let i = 14; i >= 0; i -= 1) fmtBits.push((fmt >> i) & 1);

  const coordsA = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coordsB = [
    [n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8],
    [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1],
  ];
  for (let i = 0; i < 15; i += 1) {
    const [r1, c1] = coordsA[i];
    const [r2, c2] = coordsB[i];
    matrix[r1][c1] = fmtBits[i];
    matrix[r2][c2] = fmtBits[i];
  }

  return matrix;
}

export function renderQrSvg(text, sizeOrOpts = 156) {
  const sizePx = typeof sizeOrOpts === 'object' && sizeOrOpts !== null
    ? (Number(sizeOrOpts.size) || 156)
    : (Number(sizeOrOpts) || 156);
  const safeText = String(text || '5MOVES');
  const matrix = buildQrMatrix(safeText);
  const quiet = 3;
  const dim = matrix.length + quiet * 2;
  const rects = [];
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix.length; c += 1) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" />`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${sizePx}" height="${sizePx}" role="img" aria-label="QR code for room pairing" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><g fill="#17212b">${rects.join('')}</g></svg>`;
}
