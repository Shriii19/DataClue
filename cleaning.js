(function () {
  "use strict";

  const fieldNames = {
    orderId: "Order ID",
    date: "Date",
    amount: "Sales amount",
    product: "Product",
    refund: "Refund amount",
  };
  const plainAmount = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
  const groupedDecimalAmount = /^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/;

  function canonicalDate(year, month, day) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null;
    return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  }

  function readDate(value, dateOrder) {
    const yearFirst = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(value);
    const invalid = { message: "Check the calendar date." };
    if (yearFirst) {
      const date = canonicalDate(Number(yearFirst[1]), Number(yearFirst[3]), Number(yearFirst[4]));
      return date ? { date } : invalid;
    }
    const yearLast = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    if (!yearLast) return { message: "Check the date format. Use a four-digit year and a numeric date." };

    const first = Number(yearLast[1]);
    const second = Number(yearLast[2]);
    const year = Number(yearLast[3]);
    const dayFirst = canonicalDate(year, second, first);
    const monthFirst = canonicalDate(year, first, second);
    if (dateOrder === "dmy") return dayFirst ? { date: dayFirst } : invalid;
    if (dateOrder === "mdy") return monthFirst ? { date: monthFirst } : invalid;
    if (dayFirst && monthFirst && dayFirst !== monthFirst) {
      return { message: "Choose day/month or month/day to interpret this date." };
    }
    const date = dayFirst || monthFirst;
    return date ? { date } : invalid;
  }

  function inspect(rows, mapping, options = {}) {
    const changes = [];
    const findings = [];
    const firstRow = new Map();
    const fields = Object.keys(fieldNames).filter(field => Number.isInteger(mapping[field]) && mapping[field] >= 0);
    for (const [row, values] of rows.entries()) {
      const key = JSON.stringify(values);
      if (firstRow.has(key)) {
        const relatedRow = firstRow.get(key);
        findings.push({ row, col: null, relatedRow, message: "Every cell matches row " + (relatedRow + 1) + ". Both rows are kept." });
      } else {
        firstRow.set(key, row);
      }
      for (const field of fields) {
        const col = mapping[field];
        const before = values[col];
        if (typeof before !== "string") continue;
        const trimmed = before.trim();
        let after = trimmed;
        let reason = "Trim surrounding whitespace";
        let message;
        if (!trimmed) {
          if (field !== "refund") message = fieldNames[field] + " is missing.";
        } else if (field === "date") {
          const result = readDate(trimmed, options.dateOrder);
          message = result.message;
          if (result.date && result.date !== trimmed) {
            after = result.date;
            reason = "Use YYYY-MM-DD";
          }
        } else if (field === "amount" || field === "refund") {
          if (groupedDecimalAmount.test(trimmed)) {
            after = trimmed.replaceAll(",", "");
            reason = "Remove thousands separators";
          } else if (!plainAmount.test(trimmed)) {
            message = "Review the currency or number format before using this amount in totals.";
          }
        }
        if (before !== after) changes.push({ row, col, before, after, reason });
        if (message) findings.push({ row, col, message });
      }
    }
    return { changes, findings };
  }

  function apply(rows, changes) {
    const result = rows.map(row => row.slice());
    for (const { row, col, before, after } of changes) {
      if (rows[row]?.[col] !== before) throw new Error("The source value changed. Review the cleaning suggestions again.");
      result[row][col] = after;
    }
    return result;
  }

  function validRule(role, reason) {
    if (!Object.hasOwn(fieldNames, role)) return false;
    return reason === "Trim surrounding whitespace" ||
      (role === "date" && reason === "Use YYYY-MM-DD") ||
      (["amount", "refund"].includes(role) && reason === "Remove thousands separators");
  }

  const api = { inspect, apply, readDate, validRule };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TallyCleaning = api;
})();
