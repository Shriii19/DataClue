(function () {
  "use strict";

  const commonJS = typeof module !== "undefined" && module.exports;
  const csv = commonJS ? require("./csv.js") : globalThis.TallyCSV;
  const cleaning = commonJS ? require("./cleaning.js") : globalThis.TallyCleaning;
  const analytics = commonJS ? require("./analytics.js") : globalThis.TallyAnalytics;
  const maxSourceBytes = 8 * 1024 * 1024;
  // CSV text and approved values can both expand when JSON escapes control characters.
  const maxFileBytes = 128 * 1024 * 1024;
  const fieldNames = ["orderId", "date", "amount", "product", "refund"];
  const panelNames = ["kpis", "trend", "breakdown", "records"];
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const indexIn = (value, length) => Number.isInteger(value) && value >= 0 && value < length;
  const named = (value, limit) => typeof value === "string" && value.length <= limit && value.trim().length > 0;
  const fits = (text, limit) => text.length <= limit && new Blob([text]).size <= limit;

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  function readSource(source) {
    check(object(source) && named(source.name, 1024) && typeof source.text === "string", "The project is missing its original data.");
    check(fits(source.text, maxSourceBytes), "The original data exceeds the 8 MiB import limit.");
    check([",", ";", "\t"].includes(source.delimiter), "The saved column separator is invalid.");
    const parsed = csv.parse(source.text, { delimiter: source.delimiter });
    const error = parsed.issues.find(issue => issue.severity === "error");
    if (error) throw new Error("The saved data could not be read. " + error.message);
    return parsed;
  }

  function readMapping(value, width) {
    check(object(value), "The project is missing its column mapping.");
    const mapping = {};
    const used = new Set();
    for (const key of fieldNames) {
      const col = value[key];
      check(col === null || (indexIn(col, width) && !used.has(col)), "The saved column mapping is invalid.");
      if (col !== null) used.add(col);
      mapping[key] = col;
    }
    check(mapping.amount !== null, "The project needs a sales amount column.");
    return mapping;
  }

  function readChanges(list, { rows, headers }, mapping, dateOrder, packed) {
    const width = headers.length;
    check(Array.isArray(list) && list.length <= rows.length * width, "The project's cleaning history is invalid.");
    const changes = [];
    const seen = new Set();
    let checkedRow = -1;
    let suggestions;
    for (const item of list) {
      if (packed) check(Array.isArray(item) && item.length === 2 && indexIn(item[0], rows.length * width), "A saved cleaning change has an invalid address.");
      else check(object(item) && indexIn(item.row, rows.length) && indexIn(item.col, width), "A saved cleaning change has an invalid address.");
      const offset = packed ? item[0] : item.row * width + item.col;
      const row = Math.floor(offset / width);
      const col = offset % width;
      check(!seen.has(offset), "The project contains a duplicate cleaning change.");
      seen.add(offset);
      if (checkedRow !== row) {
        // Only inspect rows with saved edits. Each address must match a real suggestion.
        suggestions = cleaning.inspect([rows[row]], mapping, { dateOrder }).changes;
        checkedRow = row;
      }
      const match = suggestions.find(change => change.col === col);
      check(match && match.after === (packed ? item[1] : item.after) && (packed || match.before === item.before),
        "A saved cleaning change does not match the original data and mapping.");
      changes.push({ row, col, before: match.before, after: match.after });
    }
    for (const { row, col, after } of changes) rows[row][col] = after;
    return changes;
  }

  function validBound(value) {
    if (value === "") return true;
    const date = typeof value === "string" && /^(\d{4,6})(-\d{2}-\d{2})$/.exec(value);
    if (!date || Number(date[1]) === 0) return false;
    // HTML date controls accept years beyond 9999. Gregorian leap years repeat every 400 years.
    return Boolean(cleaning.readDate((2000 + Number(date[1]) % 400) + date[2]).date);
  }

  function convert(project, packed) {
    check(object(project) && named(project.name, 255), "Give the project a name of up to 255 characters.");
    const { source, dateOrder, refundMode, groupCol, period, dashboard } = project;
    const parsed = readSource(source);
    const mapping = readMapping(project.mapping, parsed.headers.length);
    if (Object.hasOwn(project, "currencyByColumn")) {
      const units = project.currencyByColumn;
      check(object(units) && Object.keys(units).length <= 2, "The project's confirmed currencies are invalid.");
      parsed.currencyByColumn = {};
      for (const [key, unit] of Object.entries(units)) {
        const index = Number(key);
        const headerUnit = analytics.headerCurrency(parsed.headers[index]);
        check(String(index) === key && indexIn(index, parsed.headers.length) && typeof unit === "string" &&
          unit.length === 3 && analytics.headerCurrency(unit) === unit && (!headerUnit || headerUnit === unit),
          "A confirmed currency requires a valid currency code consistent with the source column.");
        parsed.currencyByColumn[index] = unit;
      }
    }
    check(["auto", "dmy", "mdy"].includes(dateOrder), "The project's date interpretation is invalid.");
    check(["net", "subtract"].includes(refundMode), "The project's refund treatment is invalid.");
    if (refundMode === "subtract") {
      check(mapping.refund !== null, "Subtracting refunds requires a refund column.");
      const salesCurrency = analytics.columnCurrency(parsed, mapping.amount);
      const refundCurrency = analytics.columnCurrency(parsed, mapping.refund);
      check(!salesCurrency || !refundCurrency || salesCurrency === refundCurrency, "The sales and refund columns use different currencies.");
    }
    check(["all", "7", "30"].includes(period) && (period === "all" || mapping.date !== null), "The project's reporting period is invalid.");
    check(groupCol === null || indexIn(groupCol, parsed.headers.length), "The project's breakdown column is invalid.");
    const changes = readChanges(project.changes, parsed, mapping, dateOrder, packed);

    check(object(dashboard) && validBound(dashboard.start) && validBound(dashboard.end) && typeof dashboard.requireDate === "boolean",
      "The dashboard's date filters are invalid.");
    const { start, end, requireDate, trendType, breakdownType } = dashboard;
    check(!start || !end || analytics.compareDates(start, end) <= 0, "The dashboard's end date must be on or after its start date.");
    check(mapping.date !== null || (!start && !end && !requireDate), "The saved date filters require a sale date column.");
    check(["line", "table"].includes(trendType) && ["bar", "pie", "table"].includes(breakdownType), "The dashboard's chart types are invalid.");
    check(object(dashboard.panels), "The dashboard is missing its panel choices.");
    const panels = {};
    for (const key of panelNames) {
      check(typeof dashboard.panels[key] === "boolean", "The dashboard's panel choices are invalid.");
      panels[key] = dashboard.panels[key];
    }
    const view = { start, end, requireDate, panels, trendType, breakdownType };
    // Store the category as a source-row reference, including blank categories.
    // This avoids duplicating a potentially large text cell in the portable file.
    const categoryFor = row => row[groupCol].trim() ? row[groupCol] : null;
    check(!packed || !Object.hasOwn(dashboard, "category"), "The saved category is invalid.");
    if (packed && Object.hasOwn(dashboard, "categoryRow")) {
      check(groupCol !== null && indexIn(dashboard.categoryRow, parsed.rows.length), "The saved category is invalid.");
      view.category = categoryFor(parsed.rows[dashboard.categoryRow]);
    } else if (!packed && dashboard.category !== undefined) {
      check(groupCol !== null && (typeof dashboard.category === "string" || dashboard.category === null), "The saved category is invalid.");
      const row = parsed.rows.findIndex(values => categoryFor(values) === dashboard.category);
      check(row !== -1, "The saved category is absent from the data.");
      view.categoryRow = row;
    }
    const result = {
      name: project.name, source: { name: source.name, text: source.text, delimiter: source.delimiter },
      mapping, changes: packed ? changes : changes.map(change => [change.row * parsed.headers.length + change.col, change.after]),
      dateOrder, refundMode, groupCol, period, dashboard: view,
    };
    if (parsed.currencyByColumn) result.currencyByColumn = parsed.currencyByColumn;
    if (Object.hasOwn(project, "cleaningRules")) {
      const rules = project.cleaningRules;
      check(Array.isArray(rules) && rules.length <= fieldNames.length * 3, "The project's cleaning rules are invalid.");
      const seen = new Set();
      result.cleaningRules = rules.map(rule => {
        check(object(rule) && fieldNames.includes(rule.role) && mapping[rule.role] !== null && cleaning.validRule(rule.role, rule.reason),
          "A saved cleaning rule does not match its mapped field.");
        const key = rule.role + "/" + rule.reason;
        check(!seen.has(key), "The project contains a duplicate cleaning rule.");
        seen.add(key);
        return { role: rule.role, reason: rule.reason };
      });
    }
    return result;
  }

  function encode(project) {
    return JSON.stringify({ format: "DataClue", version: 1, project: convert(project, false) });
  }

  function decode(text) {
    check(typeof text === "string" && fits(text, maxFileBytes), "Choose a DataClue project file of up to 128 MiB.");
    let file;
    try { file = JSON.parse(text); }
    catch { throw new Error("This file is not valid project JSON."); }
    check(object(file) && file.format === "DataClue", "Choose a DataClue project file.");
    check(file.version === 1, "This version of DataClue cannot open that project version.");
    return convert(file.project, true);
  }

  async function localTransaction(mode, operation) {
    check(globalThis.indexedDB, "Browser storage is unavailable. Use a downloaded project file.");
    const database = await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open("DataClue.projects", 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore("projects");
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Close other DataClue tabs to access your local save."));
      };
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction("projects", mode);
        const request = operation(transaction.objectStore("projects"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error || new Error("Browser storage could not complete the request."));
      });
    } finally {
      database.close();
    }
  }

  async function saveLocal(project) {
    const text = encode(project);
    await localTransaction("readwrite", store => store.put(text, "latest"));
  }

  async function loadLocal() {
    const text = await localTransaction("readonly", store => store.get("latest"));
    return text === undefined ? null : decode(text);
  }

  const api = { encode, decode, saveLocal, loadLocal, maxFileBytes };
  if (commonJS) module.exports = api;
  else globalThis.TallyProjects = api;
})();
