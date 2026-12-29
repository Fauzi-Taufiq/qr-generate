/**
 * SimpleQR — Generator QR Code ISO/IEC 18004 murni JavaScript (tanpa dependensi).
 * Mendukung mode Byte (UTF-8), Versi 1–40, dan tingkat koreksi error L/M/Q/H.
 */
(function (global) {
  "use strict";

  const ECC_LEVELS = {
    L: { index: 0, formatBits: 1 }, // 01 (~7%)
    M: { index: 1, formatBits: 0 }, // 00 (~15%)
    Q: { index: 2, formatBits: 3 }, // 11 (~25%)
    H: { index: 3, formatBits: 2 }  // 10 (~30%)
  };

  // Tabel ISO/IEC 18004: jumlah codeword EC per blok (indeks versi 1..40).
  const EC_PER_BLOCK = [
    // L
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    // M
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    // Q
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    // H
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  ];

  // Tabel ISO/IEC 18004: total jumlah blok koreksi error (indeks versi 1..40).
  const NUM_BLOCKS = [
    // L
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    // M
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    // Q
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    // H
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
  ];

  // Tabel GF(256) dengan polinomial primitif 0x11D (285).
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGaloisField() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_EXP[i + 255] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEcc(data, eccLen) {
    const gen = rsGeneratorPoly(eccLen);
    const rem = new Uint8Array(eccLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[eccLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < eccLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function getAlignmentCoords(version) {
    if (version === 1) return [];
    const numAlign = Math.floor(version / 7) + 2;
    const size = version * 4 + 17;
    const step = version === 32
      ? 26
      : Math.ceil((size - 13) / (2 * numAlign - 2)) * 2;
    const coords = [6];
    for (let pos = size - 7; coords.length < numAlign; pos -= step) {
      coords.splice(1, 0, pos);
    }
    return coords;
  }

  function getTotalRawModules(version) {
    let result = (16 * version + 128) * version + 64;
    if (version >= 2) {
      const numAlign = Math.floor(version / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (version >= 7) {
        result -= 36;
      }
    }
    return result;
  }

  function getDataCodewords(version, eccIndex) {
    const totalCodewords = Math.floor(getTotalRawModules(version) / 8);
    return totalCodewords - EC_PER_BLOCK[eccIndex][version] * NUM_BLOCKS[eccIndex][version];
  }

  function getByteCharCountBits(version) {
    return version <= 9 ? 8 : 16;
  }

  function utf8Encode(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
        const next = str.charCodeAt(++i);
        code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  }

  function appendBits(bits, val, len) {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  }

  function pickVersion(byteLen, eccIndex) {
    for (let v = 1; v <= 40; v++) {
      const capacityBits = getDataCodewords(v, eccIndex) * 8;
      const neededBits = 4 + getByteCharCountBits(v) + byteLen * 8;
      if (neededBits <= capacityBits) {
        return v;
      }
    }
    throw new Error("Teks terlalu panjang untuk dikodekan ke QR Code pada tingkat koreksi error ini.");
  }

  function buildDataCodewords(bytes, version, eccIndex) {
    const dataCapacity = getDataCodewords(version, eccIndex);
    const dataCapacityBits = dataCapacity * 8;
    const bits = [];

    // Mode indicator: Byte (0100)
    appendBits(bits, 0b0100, 4);
    // Character count indicator
    appendBits(bits, bytes.length, getByteCharCountBits(version));
    // Data bytes
    for (let i = 0; i < bytes.length; i++) {
      appendBits(bits, bytes[i], 8);
    }
    // Terminator (maksimal 4 bit 0)
    appendBits(bits, 0, Math.min(4, dataCapacityBits - bits.length));
    // Pad ke kelipatan 8 bit
    while (bits.length % 8 !== 0) {
      bits.push(0);
    }
    // Pad byte bergantian 0xEC dan 0x11
    for (let padByte = 0xec; bits.length < dataCapacityBits; padByte ^= 0xec ^ 0x11) {
      appendBits(bits, padByte, 8);
    }

    const codewords = new Uint8Array(dataCapacity);
    for (let i = 0; i < dataCapacity; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) {
        b = (b << 1) | bits[i * 8 + j];
      }
      codewords[i] = b;
    }
    return codewords;
  }

  function addEccAndInterleave(data, version, eccIndex) {
    const numBlocks = NUM_BLOCKS[eccIndex][version];
    const blockEccLen = EC_PER_BLOCK[eccIndex][version];
    const rawCodewords = Math.floor(getTotalRawModules(version) / 8);
    const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
    const shortBlockLen = Math.floor(rawCodewords / numBlocks);

    const dataBlocks = [];
    const eccBlocks = [];
    let offset = 0;
    for (let i = 0; i < numBlocks; i++) {
      const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
      const block = data.subarray(offset, offset + datLen);
      offset += datLen;
      dataBlocks.push(block);
      eccBlocks.push(rsComputeEcc(block, blockEccLen));
    }

    const result = new Uint8Array(rawCodewords);
    let idx = 0;
    const maxDataLen = shortBlockLen - blockEccLen + 1;
    for (let i = 0; i < maxDataLen; i++) {
      for (let j = 0; j < numBlocks; j++) {
        if (i < dataBlocks[j].length) {
          result[idx++] = dataBlocks[j][i];
        }
      }
    }
    for (let i = 0; i < blockEccLen; i++) {
      for (let j = 0; j < numBlocks; j++) {
        result[idx++] = eccBlocks[j][i];
      }
    }
    return result;
  }

  function createEmptyGrid(size) {
    const grid = new Array(size);
    for (let y = 0; y < size; y++) {
      grid[y] = new Uint8Array(size);
    }
    return grid;
  }

  function setFunctionModule(modules, isFunction, x, y, isDark) {
    modules[y][x] = isDark ? 1 : 0;
    isFunction[y][x] = 1;
  }

  function drawFinderPattern(modules, isFunction, size, cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = cx + dx;
        const yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
          setFunctionModule(modules, isFunction, xx, yy, dist !== 2 && dist !== 4);
        }
      }
    }
  }

  function drawAlignmentPattern(modules, isFunction, cx, cy) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        setFunctionModule(modules, isFunction, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  function drawFormatBits(modules, isFunction, size, eccFormatBits, mask) {
    const data = (eccFormatBits << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    const bits = ((data << 10) | rem) ^ 0x5412;

    const getBit = (i) => ((bits >>> i) & 1) !== 0;

    // Salinan pertama (kiri-atas)
    for (let i = 0; i <= 5; i++) setFunctionModule(modules, isFunction, 8, i, getBit(i));
    setFunctionModule(modules, isFunction, 8, 7, getBit(6));
    setFunctionModule(modules, isFunction, 8, 8, getBit(7));
    setFunctionModule(modules, isFunction, 7, 8, getBit(8));
    for (let i = 9; i < 15; i++) setFunctionModule(modules, isFunction, 14 - i, 8, getBit(i));

    // Salinan kedua (kanan-atas dan kiri-bawah)
    for (let i = 0; i < 8; i++) setFunctionModule(modules, isFunction, size - 1 - i, 8, getBit(i));
    for (let i = 8; i < 15; i++) setFunctionModule(modules, isFunction, 8, size - 15 + i, getBit(i));

    // Dark module tetap
    setFunctionModule(modules, isFunction, 8, size - 8, true);
  }

  function drawVersionBits(modules, isFunction, size, version) {
    if (version < 7) return;
    let rem = version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunctionModule(modules, isFunction, a, b, dark);
      setFunctionModule(modules, isFunction, b, a, dark);
    }
  }

  function drawFunctionPatterns(modules, isFunction, version, eccFormatBits) {
    const size = version * 4 + 17;

    // Timing patterns
    for (let i = 0; i < size; i++) {
      setFunctionModule(modules, isFunction, 6, i, i % 2 === 0);
      setFunctionModule(modules, isFunction, i, 6, i % 2 === 0);
    }

    // Finder patterns + separator
    drawFinderPattern(modules, isFunction, size, 3, 3);
    drawFinderPattern(modules, isFunction, size, size - 4, 3);
    drawFinderPattern(modules, isFunction, size, 3, size - 4);

    // Alignment patterns
    const coords = getAlignmentCoords(version);
    const n = coords.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) {
          continue;
        }
        drawAlignmentPattern(modules, isFunction, coords[i], coords[j]);
      }
    }

    // Format & version info (sementara mask 0, akan ditimpa setelah pemilihan mask terbaik)
    drawFormatBits(modules, isFunction, size, eccFormatBits, 0);
    drawVersionBits(modules, isFunction, size, version);
  }

  function drawCodewords(modules, isFunction, size, codewords) {
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x] && bitIdx < totalBits) {
            modules[y][x] = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
        }
      }
    }
  }

  function shouldInvertMask(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMask(modules, isFunction, size, mask) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!isFunction[y][x] && shouldInvertMask(mask, x, y)) {
          modules[y][x] ^= 1;
        }
      }
    }
  }

  function finderPenaltyCountPatterns(runHistory, size) {
    const n = runHistory[1];
    const core = n > 0 && runHistory[2] === n && runHistory[3] === n * 3 && runHistory[4] === n && runHistory[5] === n;
    return (core && runHistory[0] >= n * 4 && runHistory[6] >= n ? 1 : 0) +
           (core && runHistory[6] >= n * 4 && runHistory[0] >= n ? 1 : 0);
  }

  function finderPenaltyTerminateAndCount(currentRunColor, currentRunLength, runHistory, size) {
    if (currentRunColor) {
      finderPenaltyAddHistory(currentRunLength, runHistory, size);
      currentRunLength = 0;
    }
    currentRunLength += size;
    finderPenaltyAddHistory(currentRunLength, runHistory, size);
    return finderPenaltyCountPatterns(runHistory, size);
  }

  function finderPenaltyAddHistory(currentRunLength, runHistory, size) {
    if (runHistory[0] === 0) currentRunLength += size;
    runHistory.pop();
    runHistory.unshift(currentRunLength);
  }

  function getPenaltyScore(modules, size) {
    let result = 0;

    // Rule 1 & Rule 3 (baris)
    for (let y = 0; y < size; y++) {
      let runColor = 0;
      let runX = 0;
      const runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (let x = 0; x < size; x++) {
        if (modules[y][x] === runColor) {
          runX++;
          if (runX === 5) result += 3;
          else if (runX > 5) result++;
        } else {
          finderPenaltyAddHistory(runX, runHistory, size);
          if (!runColor) result += finderPenaltyCountPatterns(runHistory, size) * 40;
          runColor = modules[y][x];
          runX = 1;
        }
      }
      result += finderPenaltyTerminateAndCount(runColor, runX, runHistory, size) * 40;
    }

    // Rule 1 & Rule 3 (kolom)
    for (let x = 0; x < size; x++) {
      let runColor = 0;
      let runY = 0;
      const runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (let y = 0; y < size; y++) {
        if (modules[y][x] === runColor) {
          runY++;
          if (runY === 5) result += 3;
          else if (runY > 5) result++;
        } else {
          finderPenaltyAddHistory(runY, runHistory, size);
          if (!runColor) result += finderPenaltyCountPatterns(runHistory, size) * 40;
          runColor = modules[y][x];
          runY = 1;
        }
      }
      result += finderPenaltyTerminateAndCount(runColor, runY, runHistory, size) * 40;
    }

    // Rule 2: blok 2×2 berwarna sama
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const c = modules[y][x];
        if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
          result += 3;
        }
      }
    }

    // Rule 4: keseimbangan modul gelap & terang
    let dark = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        dark += modules[y][x];
      }
    }
    const total = size * size;
    const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    result += Math.max(0, k) * 10;

    return result;
  }

  function encodeText(text, eccLevel) {
    const eccKey = (eccLevel || "M").toUpperCase();
    const ecc = ECC_LEVELS[eccKey] || ECC_LEVELS.M;
    const bytes = utf8Encode(String(text));
    const version = pickVersion(bytes.length, ecc.index);
    const size = version * 4 + 17;

    const dataCodewords = buildDataCodewords(bytes, version, ecc.index);
    const allCodewords = addEccAndInterleave(dataCodewords, version, ecc.index);

    const modules = createEmptyGrid(size);
    const isFunction = createEmptyGrid(size);
    drawFunctionPatterns(modules, isFunction, version, ecc.formatBits);
    drawCodewords(modules, isFunction, size, allCodewords);

    let bestMask = 0;
    let minPenalty = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      applyMask(modules, isFunction, size, mask);
      drawFormatBits(modules, isFunction, size, ecc.formatBits, mask);
      const penalty = getPenaltyScore(modules, size);
      if (penalty < minPenalty) {
        minPenalty = penalty;
        bestMask = mask;
      }
      applyMask(modules, isFunction, size, mask);
    }

    applyMask(modules, isFunction, size, bestMask);
    drawFormatBits(modules, isFunction, size, ecc.formatBits, bestMask);

    return {
      version,
      size,
      ecc: eccKey,
      mask: bestMask,
      modules
    };
  }

  function drawCanvas(qr, canvas, options) {
    const opts = options || {};
    const targetSize = opts.size || 512;
    const margin = opts.margin !== undefined ? opts.margin : 4;
    const fg = opts.fg || "#111827";
    const bg = opts.bg || "#ffffff";

    const totalModules = qr.size + margin * 2;
    const scale = Math.max(1, Math.floor(targetSize / totalModules));
    const actualSize = totalModules * scale;

    canvas.width = actualSize;
    canvas.height = actualSize;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, actualSize, actualSize);

    ctx.fillStyle = fg;
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          ctx.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
        }
      }
    }
  }

  function toSvg(qr, options) {
    const opts = options || {};
    const size = opts.size || 512;
    const margin = opts.margin !== undefined ? opts.margin : 4;
    const fg = opts.fg || "#111827";
    const bg = opts.bg || "#ffffff";
    const total = qr.size + margin * 2;

    const parts = [];
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          parts.push(`M${x + margin},${y + margin}h1v1h-1z`);
        }
      }
    }

    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges">`,
      `  <rect width="100%" height="100%" fill="${bg}"/>`,
      `  <path d="${parts.join("")}" fill="${fg}"/>`,
      `</svg>`
    ].join("\n");
  }

  global.SimpleQR = {
    encodeText,
    drawCanvas,
    toSvg,
    _internal: {
      EC_PER_BLOCK,
      NUM_BLOCKS,
      getTotalRawModules,
      getDataCodewords,
      getAlignmentCoords,
      rsComputeEcc,
      utf8Encode
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
