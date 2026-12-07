(function () {
  "use strict";

  const operations = new Set(["count", "sum", "mean", "min", "max"]);
  const identifierWords = new Set(["id", "ids", "identifier", "code", "sku", "zip", "postcode", "postal", "phone", "barcode", "serial"]);
  const numberPattern = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i;
  const maxScientificLength = 128;
  const maxExponent = 308;
  // Export writes plain decimals. Summing the largest and smallest scientific
  // inputs can need over 800 characters, including both sides of the point.
  const maxPlainLength = 1024;

  // Parse decimal text without passing its significant digits through a Number.
  // Bounded exponents also keep a short input like 1e999999 from ballooning.
  function decimalParts(text) {
    if (text.length > maxPlainLength) return null;
    const parts = numberPattern.exec(text);
    if (!parts || (!parts[2] && !parts[3])) return null;
    if (parts[4] !== undefined && text.length > maxScientificLength) return null;
    const exponent = Number(parts[4] || 0);
    if (Math.abs(exponent) > maxExponent) return null;
    return { digits: parts[1] + parts[2] + (parts[3] || ""), scale: (parts[3] || "").length - exponent };
  }

  function identifierHeading(header) {
    const words = header.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
      .toLowerCase().split(/[^a-z0-9]+/);
    return words.some(word => identifierWords.has(word));
  }

  function profile({ headers, rows }) {
    const columns = headers.map((label, index) => ({
      index, label, numericCount: 0, missingCount: 0, invalidCount: 0, identifierLike: identifierHeading(label),
    }));
    for (const row of rows) {
      for (const column of columns) {
        const text = (row[column.index] || "").trim();
        if (!text) column.missingCount++;
        else if (decimalParts(text)) {
          column.numericCount++;
          if (/^[+-]?0\d+$/.test(text)) column.identifierLike = true;
        } else column.invalidCount++;
      }
    }
    return { rowCount: rows.length, columns };
  }

  function rescale(integer, places) {
    return places === 0 ? integer : integer * 10n ** BigInt(places);
  }

  function formatDecimal(value, scale) {
    if (value === null) return "";
    if (!scale) return value.toString();
    const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, "0");
    const fraction = digits.slice(-scale).replace(/0+$/, "");
    return (value < 0n ? "-" : "") + digits.slice(0, -scale) + (fraction ? "." + fraction : "");
  }

  function roundedMean(total, count) {
    const divisor = BigInt(count);
    const magnitude = total < 0n ? -total : total;
    const rounded = (magnitude + divisor / 2n) / divisor;
    return total < 0n ? -rounded : rounded;
  }

  function summarize({ headers, rows }, { groupCol = null, valueCol = null, operation = "count" } = {}) {
    if (!operations.has(operation)) throw new RangeError("Choose a supported summary calculation.");
    const validColumn = index => Number.isInteger(index) && index >= 0 && index < headers.length;
    if (groupCol !== null && !validColumn(groupCol)) throw new RangeError("Choose a group column from this dataset.");
    if (operation !== "count" && !validColumn(valueCol)) throw new RangeError("Choose a value column from this dataset.");

    const groups = new Map();
    if (groupCol === null) groups.set(null, { net: null, count: 0, scale: 0 });
    let missingCount = 0;
    let invalidCount = 0;
    let scale = 0;
    for (const row of rows) {
      const rawKey = groupCol === null ? null : row[groupCol];
      const key = rawKey?.trim() ? rawKey : null;
      let group = groups.get(key);
      if (!group) {
        group = { net: null, count: 0, scale: 0 };
        groups.set(key, group);
      }
      if (operation === "count") {
        group.count++;
        continue;
      }
      const text = (row[valueCol] || "").trim();
      if (!text) { missingCount++; continue; }
      const number = decimalParts(text);
      if (!number) { invalidCount++; continue; }
      // Each group keeps its own precision while scanning. Align groups once
      // at the end so chart values can share a single formatter and axis.
      if (number.scale > group.scale) {
        if (group.net !== null) group.net = rescale(group.net, number.scale - group.scale);
        group.scale = number.scale;
        scale = Math.max(scale, group.scale);
      }
      const value = rescale(BigInt(number.digits), group.scale - number.scale);
      if (group.net === null) group.net = value;
      else if (operation === "min") group.net = value < group.net ? value : group.net;
      else if (operation === "max") group.net = value > group.net ? value : group.net;
      else group.net += value;
      group.count++;
    }

    const meanPlaces = operation === "mean" ? 6 : 0;
    let blank = "(Blank)";
    while (groups.has(blank)) blank += " (missing)";
    const series = Array.from(groups, ([key, group]) => {
      let net = group.net;
      if (operation === "count") net = BigInt(group.count);
      else if (net !== null) {
        // Round each mean at its own precision, so an unrelated group's
        // extra decimal places cannot change the displayed value.
        if (operation === "mean") net = roundedMean(rescale(net, meanPlaces), group.count);
        net = rescale(net, scale - group.scale);
      }
      return { key, label: groupCol === null ? "All rows" : key ?? blank, net, count: group.count };
    });
    return { series, format: value => formatDecimal(value, scale + meanPlaces),
      includedCount: rows.length - missingCount - invalidCount, missingCount, invalidCount };
  }

  const api = { profile, summarize };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TallyDatasetAnalysis = api;
})();
