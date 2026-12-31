// ============================================================
// UNITED BATTLE v3.8 — ZERO-DEPENDENCY ISO/IEC 18004 QR ENCODER
// Byte Mode • Error Correction Level M • Versions 1–10 (up to 213 UTF-8 bytes)
// ============================================================

const VER_M = {
  1:  [26,  10, 1, 16, 0, 0],
  2:  [44,  16, 1, 28, 0, 0],
  3:  [70,  26, 1, 44, 0, 0],
  4:  [100, 18, 2, 32, 0, 0],
  5:  [134, 24, 2, 43, 0, 0],
  6:  [172, 16, 4, 27, 0, 0],
  7:  [196, 18, 4, 31, 0, 0],
  8:  [242, 22, 2, 38, 2, 39],
  9:  [292, 22, 3, 36, 2, 37],
  10: [346, 26, 4, 43, 1, 44]
};

const ALIGN_POS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50]
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const a = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], a);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const rem = data.concat(new Array(ecLen).fill(0));
  for (let i = 0; i < data.length; i++) {
    const c = rem[i];
    if (c !== 0) {
      for (let j = 1; j < gen.length; j++) {
        rem[i + j] ^= gfMul(gen[j], c);
      }
    }
  }
  return rem.slice(data.length);
}

function getFormatBits(mask) {
  // ECC level M = 00
  const data = mask & 7;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= (0x537 << (i - 10));
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function getVersionBits(ver) {
  let rem = ver << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= (0x1f25 << (i - 12));
  }
  return (ver << 12) | rem;
}

function chooseVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = VER_M[v];
    const dataCap = b1 * d1 + b2 * d2;
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const totalBits = headerBits + byteLen * 8;
    if (Math.ceil(totalBits / 8) <= dataCap) return v;
  }
  return 10;
}

function encodeCodewords(bytes, ver) {
  const [, ecLen, b1, d1, b2, d2] = VER_M[ver];
  const dataCap = b1 * d1 + b2 * d2;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, ver <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  // Terminator up to 4 zero bits
  const maxBits = dataCap * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data.push(b);
  }
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (data.length < dataCap) {
    data.push(padBytes[pi % 2]);
    pi++;
  }

  // Split into RS blocks & interleave
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const slice = data.slice(offset, offset + d1);
    offset += d1;
    blocks.push({ data: slice, ec: rsRemainder(slice, ecLen) });
  }
  for (let i = 0; i < b2; i++) {
    const slice = data.slice(offset, offset + d2);
    offset += d2;
    blocks.push({ data: slice, ec: rsRemainder(slice, ecLen) });
  }

  const maxData = Math.max(d1, d2);
  const out = [];
  for (let i = 0; i < maxData; i++) {
    for (const blk of blocks) {
      if (i < blk.data.length) out.push(blk.data[i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const blk of blocks) out.push(blk.ec[i]);
  }
  return out;
}

function buildMatrix(codewords, ver) {
  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    mod[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGN_POS[ver] || [];
  for (const r0 of centers) {
    for (const c0 of centers) {
      if (isFunc[r0][c0]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const d = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r0 + dr, c0 + dc, d === 0 || d === 2);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, false);
  for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, false);
  setFunc(size - 8, 8, true);

  // Version info (ver >= 7)
  if (ver >= 7) {
    const vBits = getVersionBits(ver);
    for (let i = 0; i < 18; i++) {
      const dark = Boolean((vBits >> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place data bits in upward/downward zigzag
  const bitStream = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) bitStream.push((cw >> i) & 1);
  }
  let bi = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? (size - 1 - step) : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!isFunc[row][c]) {
          mod[row][c] = bi < bitStream.length ? bitStream[bi++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate 8 masks and choose lowest penalty
  const maskFn = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ];

  const applyFormat = (grid, mask) => {
    const f = getFormatBits(mask);
    const bit = (i) => (f >> i) & 1;
    // Around top-left
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
      const [r, c] = coords1[i];
      grid[r][c] = bit(14 - i);
    }
    // Split bottom-left & top-right
    for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = bit(14 - i);
    for (let i = 0; i < 8; i++) grid[8][size - 8 + i] = bit(7 - i);
  };

  let bestGrid = null;
  let bestScore = Infinity;

  for (let m = 0; m < 8; m++) {
    const g = mod.map(row => new Uint8Array(row));
    const fn = maskFn[m];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && fn(r, c)) g[r][c] ^= 1;
      }
    }
    applyFormat(g, m);

    // Penalty scoring (runs + 2x2 blocks + balance)
    let score = 0;
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      let runR = 1, runC = 1;
      for (let c = 0; c < size; c++) {
        darkCount += g[r][c];
        if (c > 0) {
          if (g[r][c] === g[r][c - 1]) {
            runR++;
            if (runR === 5) score += 3;
            else if (runR > 5) score += 1;
          } else runR = 1;

          if (g[c][r] === g[c - 1][r]) {
            runC++;
            if (runC === 5) score += 3;
            else if (runC > 5) score += 1;
          } else runC = 1;
        }
        if (r < size - 1 && c < size - 1) {
          const s = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1];
          if (s === 0 || s === 4) score += 3;
        }
      }
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    if (score < bestScore) {
      bestScore = score;
      bestGrid = g;
    }
  }
  return bestGrid;
}

export function generateQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text || "")));
  const ver = chooseVersion(bytes.length);
  const codewords = encodeCodewords(bytes, ver);
  return buildMatrix(codewords, ver);
}

/**
 * Renders a high-contrast monochrome QR card onto a <canvas> element.
 */
export function renderQrToCanvas(canvas, text, {
  size = 260,
  quiet = 4,
  fg = "#090a0d",
  bg = "#ffffff"
} = {}) {
  if (!canvas) return;
  const grid = generateQrMatrix(text);
  const n = grid.length;
  const totalMods = n + quiet * 2;
  const scale = Math.max(2, Math.floor(size / totalMods));
  const px = totalMods * scale;
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = fg;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c]) {
        ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
  }
}

/**
 * Generates a downloadable Monochrome Telegram-ready PNG poster with QR + Prize Info.
 */
export function renderShareableQrCardDataUrl(url, { title = "THE UNITED BATTLE", prizeLabel = "", metaLine = "", code = "" } = {}) {
  const W = 720;
  const H = 900;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Monochrome editorial background
  ctx.fillStyle = "#08080a";
  ctx.fillRect(0, 0, W, H);

  // Subtle dot grid
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  for (let y = 24; y < H; y += 26) {
    for (let x = 24; x < W; x += 26) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Outer card frame
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Top badge
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(W / 2 - 120, 68, 240, 34);
  ctx.fillStyle = "#08080a";
  ctx.font = "800 15px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("THE UNITED BATTLE • GIFT", W / 2, 90);

  // Prize title
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 32px system-ui, sans-serif";
  ctx.fillText(prizeLabel.slice(0, 34), W / 2, 152);

  // Meta line
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "600 18px system-ui, sans-serif";
  ctx.fillText(metaLine.slice(0, 56), W / 2, 188);

  // White QR container
  const qrCanvas = document.createElement("canvas");
  renderQrToCanvas(qrCanvas, url, { size: 460, quiet: 4, fg: "#08080a", bg: "#ffffff" });
  const qrSize = 460;
  const qx = Math.round((W - qrSize) / 2);
  const qy = 228;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qx - 16, qy - 16, qrSize + 32, qrSize + 32);
  ctx.drawImage(qrCanvas, qx, qy, qrSize, qrSize);

  // Code pill & instructions
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(code || "", W / 2, 756);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "600 17px system-ui, sans-serif";
  ctx.fillText("Отсканируй QR-код или перейди по ссылке для активации приза", W / 2, 804);

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(title, W / 2, 842);

  return c.toDataURL("image/png");
}
