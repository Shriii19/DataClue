(function () {
  "use strict";

  const delimiters = [",", "\t", ";"];
  const maxCells = 1_000_000;
  const sizeMessage = "The preview supports up to 1,000,000 cells. Choose a smaller export or check the delimiter.";

  function detectDelimiter(text) {
    // Count separators outside quotes across a small sample of logical records.
    const samples = [];
    const quoteBoundaries = new Set();
    let counts = [0, 0, 0];
    let quoted = false;
    let start = 0;

    for (let i = 0; i <= text.length && samples.length < 16; i++) {
      const char = text[i];
      if (i === text.length || (!quoted && (char === "\n" || char === "\r"))) {
        if (i > start) samples.push(counts);
        counts = [0, 0, 0];
        if (char === "\r" && text[i + 1] === "\n") i++;
        start = i + 1;
      } else if (char === '"') {
        if (quoted && text[i + 1] === '"') i++;
        else {
          const neighbor = text[i + (quoted ? 1 : -1)];
          if (delimiters.includes(neighbor)) quoteBoundaries.add(neighbor);
          quoted = !quoted;
        }
      } else if (!quoted) {
        const index = delimiters.indexOf(char);
        if (index >= 0) counts[index]++;
      }
    }

    if (!samples.length) return ",";
    const headerHasDelimiter = samples[0].some(count => count > 0);
    // The outer edge of a quoted field identifies the separator even when
    // names or descriptions contain another punctuation mark on every row.
    if (quoteBoundaries.size === 1) {
      const [delimiter] = quoteBoundaries;
      if (!headerHasDelimiter || samples[0][delimiters.indexOf(delimiter)] > 0) return delimiter;
    }
    let winner = 0;
    let bestMatches = -1;
    let bestWidth = 0;
    for (let index = 0; index < delimiters.length; index++) {
      // Prefer a consistent header width. A one-column header can still have
      // extra fields in the body, so consider them if the header has no clues.
      const width = headerHasDelimiter ? samples[0][index] : Math.max(...samples.map(row => row[index]));
      if (width === 0) continue;
      const matches = samples.filter(row => row[index] === width).length;
      if (matches > bestMatches || (matches === bestMatches && width > bestWidth)) {
        winner = index;
        bestMatches = matches;
        bestWidth = width;
      }
    }
    return delimiters[winner];
  }

  function readRecords(text, delimiter) {
    const records = [];
    let fields = [];
    let field = "";
    let quoted = false;
    let afterQuote = false;
    let started = false;
    let line = 1;
    let quoteLine = 1;
    let cells = 0;

    function finishField() {
      if (++cells > maxCells) throw new Error(sizeMessage);
      fields.push(field);
      field = "";
      afterQuote = false;
    }

    function finishRecord() {
      if (started) {
        finishField();
        records.push(fields);
        fields = [];
      }
      started = false;
    }

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === "\n" || char === "\r") {
        const crlf = char === "\r" && text[i + 1] === "\n";
        if (quoted) field += crlf ? "\r\n" : char;
        else finishRecord();
        if (crlf) i++;
        line++;
        continue;
      }

      started = true;
      if (quoted) {
        if (char !== '"') field += char;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else if (char === delimiter) {
        finishField();
      } else if (afterQuote) {
        throw new Error(`Unexpected text after a closing quote on line ${line}. Check the quotes and delimiter.`);
      } else if (char === '"') {
        if (field.length) throw new Error(`Unexpected quote inside an unquoted field on line ${line}.`);
        quoted = true;
        quoteLine = line;
      } else {
        field += char;
      }
    }
    if (quoted) throw new Error(`A quoted field starting on line ${quoteLine} is missing its closing quote.`);
    finishRecord();
    return records;
  }

  function parse(text, options = {}) {
    let delimiter = options.delimiter;
    const failure = message => ({ headers: [], rows: [], delimiter: delimiter || ",", issues: [{ severity: "error", message }] });
    if (typeof text !== "string") return failure("Choose a text CSV or paste a table.");
    text = text.replace(/^\uFEFF/, "");
    if (!delimiter || delimiter === "auto") delimiter = detectDelimiter(text);
    if (!delimiters.includes(delimiter)) return failure("Choose comma, semicolon, or tab as the delimiter.");
    if (!text.trim() && !text.includes(delimiter)) return failure("This file is empty. Add a header row and some data.");

    let records;
    try {
      records = readRecords(text, delimiter);
    } catch (error) {
      return failure(error.message);
    }

    const [header, ...rows] = records;
    const originalWidth = header.length;
    let width = originalWidth;
    let short = 0;
    let long = 0;
    for (const row of rows) {
      if (row.length < originalWidth) short++;
      if (row.length > originalWidth) long++;
      width = Math.max(width, row.length);
    }
    if (records.length * width > maxCells) return failure(sizeMessage);

    const issues = [];
    function warn(message) {
      issues.push({ severity: "warning", message });
    }
    const headers = header.map((name, index) => name.trim() ? name : `Column ${index + 1}`);
    if (header.some(name => !name.trim())) warn("Blank column headers have been given display names.");
    for (let i = originalWidth; i < width; i++) headers.push(`Extra column ${i - originalWidth + 1}`);
    if (new Set(headers).size < headers.length) warn("Some column headers repeat. All columns are shown in their original order.");
    if (!rows.length) warn("This file has headers but no data rows.");
    if (short) warn(`${short} ${short === 1 ? "row has" : "rows have"} fewer fields than the header. Missing cells are displayed as empty.`);
    if (long) warn(`${long} ${long === 1 ? "row has" : "rows have"} more fields than the header. Extra fields are included in the preview.`);
    for (const row of rows) {
      while (row.length < width) row.push("");
    }
    return { headers, rows, delimiter, issues };
  }

  const api = { parse };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TallyCSV = api;
})();
