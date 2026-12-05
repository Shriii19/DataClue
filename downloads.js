(() => {
  "use strict";

  function fileStem(name) {
    const cleaned = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
      .slice(0, 120).replace(/[ .]+$/, "") || "dashboard";
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? "_" + cleaned : cleaned;
  }

  function field(value) {
    let text = String(value ?? "");
    // Excel and other spreadsheet readers may evaluate a quoted CSV cell.
    const start = text.trimStart();
    if (/^[=+\-@＝＋－＠]/.test(start) && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(start.trimEnd())) {
      text = "'" + text;
    }
    return !text || /[",;\t\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function csv(headers, rows) {
    const lines = [headers.map(field).join(",")];
    for (const row of rows) lines.push(row.map(field).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function decimal(cents) {
    const magnitude = cents < 0n ? -cents : cents;
    return (cents < 0n ? "-" : "") + magnitude / 100n + "." + String(magnitude % 100n).padStart(2, "0");
  }

  function extraHeading(headers, label) {
    let candidate = label;
    let suffix = 2;
    while (headers.has(candidate.toLowerCase())) candidate = label + " (" + suffix++ + ")";
    return candidate;
  }

  function filteredCSV(dataset, entries, currency) {
    const existing = new Set(dataset.headers.map(header => header.trim().toLowerCase()));
    const sourceRow = extraHeading(existing, "Source row");
    const net = extraHeading(existing, "Calculated net sales" + (currency ? " (" + currency + ")" : ""));
    function* includedRows() {
      for (const entry of entries) yield [entry.index + 1, ...dataset.rows[entry.index], decimal(entry.net)];
    }
    return csv([sourceRow, ...dataset.headers, net], includedRows());
  }

  function download(filename, content, mimeType) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    try {
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      // Keep the URL alive while the browser starts reading the download.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }

  const api = { csv, filteredCSV, decimal, fileStem, download };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TallyDownloads = api;
})();
