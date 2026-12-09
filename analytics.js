(function () {
  "use strict";

  const currencies = new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") :
    ["INR", "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "CNY", "SGD", "AED"]);

  function headerCurrency(header = "") {
    // The mapping screen also accepts camel-case headings such as totalSalesUSD.
    const words = header.replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").split(/[^a-z]+/i).filter(Boolean);
    for (const word of [words.at(-1), words[0]]) {
      // In headings such as "All sales", the ordinary word is not a currency.
      if (!word || (words.length > 1 && /^(All|all)$/.test(word))) continue;
      const unit = word.toUpperCase();
      if (currencies.has(unit)) return unit;
    }
    // Exports can qualify a unit, for example "Revenue (USD) before fees".
    for (const match of header.matchAll(/\(\s*([a-z]{3})\s*\)|\[\s*([a-z]{3})\s*\]/gi)) {
      const unit = (match[1] || match[2]).toUpperCase();
      if (currencies.has(unit)) return unit;
    }
    return "";
  }

  function columnCurrency(dataset, column) {
    return headerCurrency(dataset.headers[column]) || dataset.currencyByColumn?.[column] || "";
  }

  function compareDates(left, right) {
    // Months and days have fixed widths. HTML date inputs allow a longer year.
    if (left.length !== right.length) {
      const width = Math.max(left.length, right.length);
      left = left.padStart(width, "0");
      right = right.padStart(width, "0");
    }
    return left === right ? 0 : left < right ? -1 : 1;
  }

  const commonJS = typeof module !== "undefined" && module.exports;
  const { readDate } = commonJS ? require("./cleaning.js") : globalThis.TallyCleaning;
  const digits = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const abs = value => value < 0n ? -value : value;

  function formatMoney(cents) {
    if (cents == null) return "—";
    const magnitude = abs(cents);
    const fraction = String(magnitude % 100n).padStart(2, "0");
    return (cents < 0n ? "-" : "") + digits.format(magnitude / 100n) + "." + fraction;
  }

  function money(value, label) {
    if (!value || !value.trim()) return { reason: label + " is missing." };
    if (value.length > 100) return { reason: label + " exceeds the 100-character calculation limit." };
    const parts = /^([+-]?)(\d*)(?:\.(\d+))?$/.exec(value);
    if (!parts || (!parts[2] && !parts[3])) return { reason: label + " must be a plain decimal amount." };
    const fraction = parts[3] || "";
    if (/[1-9]/.test(fraction.slice(2))) return { reason: label + " needs more than two decimal places." };
    const cents = BigInt((parts[2] || "0") + fraction.slice(0, 2).padEnd(2, "0"));
    return { cents: parts[1] === "-" ? -cents : cents };
  }

  function rowAmount(row, mapping, subtract) {
    if (!Number.isInteger(mapping.amount)) return { reason: "Map a sales amount column." };
    const sale = money(row[mapping.amount], "Sales amount");
    if (sale.reason || !subtract) return sale;
    if (!Number.isInteger(mapping.refund)) return { reason: "Map a refund column to subtract refunds." };
    const refundValue = row[mapping.refund] || "";
    if (!refundValue.trim()) return sale;
    const refund = money(refundValue, "Refund amount");
    if (refund.reason) return refund;
    return { cents: sale.cents - abs(refund.cents) };
  }

  function shiftDate(iso, days) {
    const date = new Date(iso + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function makeRange(first, last, days) {
    if (!last || !days) return { start: first, end: last, previousStart: null, previousEnd: null };
    return {
      start: shiftDate(last, 1 - days),
      end: last,
      previousStart: shiftDate(last, 1 - 2 * days),
      previousEnd: shiftDate(last, -days),
    };
  }

  function accumulator() {
    return { cents: 0n, ids: new Set(), rowCount: 0 };
  }

  function summarize({ cents, ids, rowCount }, hasOrderId) {
    const orders = hasOrderId && rowCount ? ids.size : null;
    let aov = null;
    if (orders) {
      const divisor = BigInt(orders);
      // Exact half-cent ties round away from zero, including negative returns.
      const rounded = (abs(cents) + divisor / 2n) / divisor;
      aov = cents < 0n ? -rounded : rounded;
    }
    return { net: rowCount ? cents : null, orders, aov, rowCount };
  }

  function build(rows, mapping, options = {}) {
    const days = options.period === "7" ? 7 : options.period === "30" ? 30 : 0;
    const hasDate = Number.isInteger(mapping.date);
    const hasOrderId = Number.isInteger(mapping.orderId);
    const hasGroup = Number.isInteger(options.groupCol);
    let first = null;
    let last = null;
    let undatedCount = 0;
    const entries = rows.map((row, index) => {
      const rawDate = hasDate ? row[mapping.date]?.trim() : "";
      const date = rawDate ? readDate(rawDate, options.dateOrder).date || null : null;
      if (date) {
        if (!first || date < first) first = date;
        if (!last || date > last) last = date;
      }
      const id = hasOrderId ? row[mapping.orderId] : null;
      const orderId = id?.trim() ? id : null;
      const value = hasGroup ? row[options.groupCol] : null;
      const group = value?.trim() ? value : null;
      const amount = rowAmount(row, mapping, options.refundMode === "subtract");
      let reason = amount.reason || "";
      if (!reason && hasOrderId && orderId === null) reason = "Order ID is missing.";
      if (!reason && !date) {
        undatedCount++;
        if (days) reason = hasDate ? "A valid, unambiguous date is required for this period." : "Map a sale date for period analysis.";
      }
      return { index, period: reason ? "excluded" : "current", date, orderId, group, net: reason ? null : amount.cents, reason };
    });

    const range = makeRange(first, last, days);
    let priorExcluded = 0;
    if (days) {
      for (const entry of entries) {
        if (entry.period === "excluded") {
          if (entry.date && entry.date >= range.previousStart && entry.date <= range.previousEnd) priorExcluded++;
        } else if (entry.date < range.start) {
          entry.period = entry.date >= range.previousStart ? "previous" : "outside";
        }
      }
    }
    let comparisonNote = "";
    if (!days) comparisonNote = "Choose a 7-day or 30-day period for a comparison.";
    else if (!last) comparisonNote = "The source has no usable sale dates for these periods.";
    else if (first > range.start) comparisonNote = "Available dates cover only part of the current period and none of the previous period.";
    else if (first > range.previousStart) comparisonNote = "The source does not extend to the start of the previous period.";
    const summary = summarizeEntries(entries, { hasOrderId, hasGroup, comparePrevious: !comparisonNote });
    if (!comparisonNote && !summary.previous) comparisonNote = "The previous period has no eligible rows.";
    if (summary.previous) {
      if (!summary.current.rowCount) comparisonNote = "The current period has no eligible rows.";
      if (priorExcluded) {
        const note = "The previous total omits " + priorExcluded + (priorExcluded === 1 ? " row" : " rows") + " with unusable values.";
        comparisonNote = [comparisonNote, note].filter(Boolean).join(" ");
      }
    }
    return { ...summary, range, comparisonNote, entries, undatedCount };
  }

  function summarizeEntries(entries, { hasOrderId, hasGroup, comparePrevious = false }) {
    const totals = { current: accumulator(), previous: accumulator() };
    const byGroup = new Map();
    const byDate = new Map();
    for (const entry of entries) {
      if (entry.period !== "current" && entry.period !== "previous") continue;
      const total = totals[entry.period];
      total.cents += entry.net;
      total.rowCount++;
      if (hasOrderId) total.ids.add(entry.orderId);
      if (entry.period === "current" && entry.date) {
        byDate.set(entry.date, (byDate.get(entry.date) || 0n) + entry.net);
      }
      if (hasGroup) {
        let item = byGroup.get(entry.group);
        if (!item) {
          item = { key: entry.group, label: entry.group ?? "(Blank)", net: 0n, previousNet: 0n, count: 0 };
          byGroup.set(entry.group, item);
        }
        if (entry.period === "current") {
          item.net += entry.net;
          item.count++;
        } else {
          item.previousNet += entry.net;
        }
      }
    }

    const current = summarize(totals.current, hasOrderId);
    const previous = comparePrevious && totals.previous.rowCount ? summarize(totals.previous, hasOrderId) : null;
    const groups = Array.from(byGroup.values()).filter(group => current.rowCount && (previous || group.count));
    if (!previous) for (const group of groups) group.previousNet = null;
    groups.sort((a, b) => a.net === b.net ? a.label.localeCompare(b.label) : a.net > b.net ? -1 : 1);
    const timeline = Array.from(byDate, ([date, net]) => ({ date, net }));
    timeline.sort((a, b) => a.date.localeCompare(b.date));
    return { current, previous, groups, timeline };
  }

  const api = { build, formatMoney, summarizeEntries, headerCurrency, columnCurrency, compareDates };
  if (commonJS) module.exports = api;
  else globalThis.TallyAnalytics = api;
})();
