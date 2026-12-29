(function () {
  "use strict";

  const HISTORY_KEY = "qr_generator_history_v1";
  const MAX_HISTORY = 5;

  const linkInput = document.getElementById("linkInput");
  const pasteBtn = document.getElementById("pasteBtn");
  const clearBtn = document.getElementById("clearBtn");
  const generateBtn = document.getElementById("generateBtn");
  const sizeSelect = document.getElementById("sizeSelect");
  const eccSelect = document.getElementById("eccSelect");
  const marginInput = document.getElementById("marginInput");
  const fgColor = document.getElementById("fgColor");
  const bgColor = document.getElementById("bgColor");
  const statusMsg = document.getElementById("statusMsg");
  const previewBox = document.getElementById("previewBox");
  const qrCanvas = document.getElementById("qrCanvas");
  const qrMeta = document.getElementById("qrMeta");
  const downloadPngBtn = document.getElementById("downloadPngBtn");
  const downloadSvgBtn = document.getElementById("downloadSvgBtn");
  const copyBtn = document.getElementById("copyBtn");
  const historySection = document.getElementById("historySection");
  const historyList = document.getElementById("historyList");
  const clearHistoryBtn = document.getElementById("clearHistoryBtn");

  let currentQr = null;
  let currentValue = "";
  let debounceTimer = null;

  function setStatus(text, type) {
    statusMsg.textContent = text;
    statusMsg.className = "hint" + (type ? " " + type : "");
  }

  function getOptions() {
    const size = Number.parseInt(sizeSelect.value, 10) || 512;
    const ecc = eccSelect.value || "M";
    const parsedMargin = Number.parseInt(marginInput.value, 10);
    const margin = Number.isNaN(parsedMargin) ? 4 : Math.max(0, Math.min(10, parsedMargin));
    return {
      size,
      ecc,
      margin,
      fg: fgColor.value || "#111827",
      bg: bgColor.value || "#ffffff"
    };
  }

  function setActionButtonsEnabled(enabled) {
    downloadPngBtn.disabled = !enabled;
    downloadSvgBtn.disabled = !enabled;
    copyBtn.disabled = !enabled;
  }

  function isLikelyUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }

  function renderQr(rawInput, addToHistory) {
    const text = rawInput.trim();
    if (!text) {
      currentQr = null;
      currentValue = "";
      previewBox.classList.add("empty");
      qrMeta.textContent = "";
      setActionButtonsEnabled(false);
      setStatus("Masukkan link untuk membuat QR Code.");
      return;
    }

    const opts = getOptions();
    try {
      const qr = window.SimpleQR.encodeText(text, opts.ecc);
      window.SimpleQR.drawCanvas(qr, qrCanvas, opts);

      currentQr = qr;
      currentValue = text;
      previewBox.classList.remove("empty");
      qrMeta.textContent = `Versi ${qr.version} · ${qr.size}×${qr.size} modul · ECC ${qr.ecc}`;
      setActionButtonsEnabled(true);

      if (isLikelyUrl(text)) {
        setStatus("QR Code siap digunakan.", "success");
      } else {
        setStatus("QR Code dibuat (bukan format URL http/https, tetap dapat dipindai sebagai teks).", "");
      }

      if (addToHistory) {
        saveHistory(text);
      }
    } catch (err) {
      currentQr = null;
      currentValue = "";
      previewBox.classList.add("empty");
      qrMeta.textContent = "";
      setActionButtonsEnabled(false);
      setStatus(err && err.message ? err.message : "Gagal membuat QR Code.", "error");
    }
  }

  function makeFilename(ext) {
    let label = "qrcode";
    try {
      const u = new URL(currentValue);
      label = "qr-" + u.hostname.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-|-$/g, "");
    } catch {
      const slug = currentValue
        .slice(0, 24)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      if (slug) label = "qr-" + slug;
    }
    return `${label}.${ext}`;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
    } catch {
      return [];
    }
  }

  function saveHistory(value) {
    const list = loadHistory().filter((item) => item !== value);
    list.unshift(value);
    const trimmed = list.slice(0, MAX_HISTORY);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    } catch {
      // Abaikan jika penyimpanan browser tidak tersedia.
    }
    renderHistory(trimmed);
  }

  function renderHistory(items) {
    const list = items || loadHistory();
    historyList.textContent = "";
    if (list.length === 0) {
      historySection.hidden = true;
      return;
    }
    historySection.hidden = false;

    for (const item of list) {
      const li = document.createElement("li");
      li.className = "history-item";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-link";
      btn.textContent = item;
      btn.title = item;
      btn.addEventListener("click", () => {
        linkInput.value = item;
        renderQr(item, false);
        linkInput.focus();
      });

      li.appendChild(btn);
      historyList.appendChild(li);
    }
  }

  linkInput.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => renderQr(linkInput.value, false), 150);
  });

  linkInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      clearTimeout(debounceTimer);
      renderQr(linkInput.value, true);
    }
  });

  generateBtn.addEventListener("click", () => {
    clearTimeout(debounceTimer);
    renderQr(linkInput.value, true);
  });

  pasteBtn.addEventListener("click", async () => {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      setStatus("Clipboard tidak didukung di browser ini. Tempel manual dengan Ctrl+V.", "error");
      linkInput.focus();
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        linkInput.value = text.trim();
        renderQr(linkInput.value, true);
      } else {
        setStatus("Clipboard kosong.", "");
      }
    } catch {
      setStatus("Izin membaca clipboard ditolak. Tempel manual dengan Ctrl+V.", "error");
    }
  });

  clearBtn.addEventListener("click", () => {
    linkInput.value = "";
    renderQr("", false);
    linkInput.focus();
  });

  for (const el of [sizeSelect, eccSelect, marginInput, fgColor, bgColor]) {
    el.addEventListener("input", () => {
      if (linkInput.value.trim()) {
        renderQr(linkInput.value, false);
      }
    });
    el.addEventListener("change", () => {
      if (linkInput.value.trim()) {
        renderQr(linkInput.value, false);
      }
    });
  }

  downloadPngBtn.addEventListener("click", () => {
    if (!currentQr) return;
    qrCanvas.toBlob((blob) => {
      if (!blob) {
        setStatus("Gagal mengekspor gambar PNG.", "error");
        return;
      }
      downloadBlob(blob, makeFilename("png"));
      saveHistory(currentValue);
      setStatus("File PNG berhasil diunduh.", "success");
    }, "image/png");
  });

  downloadSvgBtn.addEventListener("click", () => {
    if (!currentQr) return;
    const svg = window.SimpleQR.toSvg(currentQr, getOptions());
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    downloadBlob(blob, makeFilename("svg"));
    saveHistory(currentValue);
    setStatus("File SVG berhasil diunduh.", "success");
  });

  copyBtn.addEventListener("click", async () => {
    if (!currentQr) return;
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      setStatus("Salin gambar tidak didukung di browser ini. Gunakan Unduh PNG.", "error");
      return;
    }
    try {
      const blob = await new Promise((resolve, reject) => {
        qrCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Gagal membuat gambar"))), "image/png");
      });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      saveHistory(currentValue);
      setStatus("Gambar QR Code disalin ke clipboard.", "success");
    } catch {
      setStatus("Gagal menyalin gambar ke clipboard. Gunakan Unduh PNG.", "error");
    }
  });

  clearHistoryBtn.addEventListener("click", () => {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // Abaikan error storage.
    }
    renderHistory([]);
  });

  renderHistory();
})();
