(function () {
  "use strict";
  const commonJS = typeof module !== "undefined" && module.exports;
  const csv = commonJS ? require("./csv.js") : globalThis.TallyCSV;
  const cleaning = commonJS ? require("./cleaning.js") : globalThis.TallyCleaning;
  const analytics = commonJS ? require("./analytics.js") : globalThis.TallyAnalytics;
  const labels = { amount: "Sales amount", date: "Sale date", orderId: "Order ID", product: "Product", refund: "Refund", groupCol: "Breakdown" };

  function columnMatches(context, headers) {
    const oldHeaders = context.dataset.headers;
    const columns = new Map();
    for (const [role, index] of Object.entries({ ...context.mapping, groupCol: context.groupCol })) {
      if (!Number.isInteger(index)) continue;
      if (columns.has(index)) { columns.get(index).roles.push(role); continue; }
      const name = oldHeaders[index];
      const first = headers.indexOf(name);
      // The parser generates positional names for blank headers and extra cells.
      let notice = "";
      if (first < 0) notice = "Original header is missing or renamed. Choose its replacement.";
      else if (first !== headers.lastIndexOf(name) || oldHeaders.indexOf(name) !== oldHeaders.lastIndexOf(name)) {
        notice = "This header repeats. Choose the correct column by number.";
      } else if (/^(?:Column|Extra column) \d+$/.test(name)) notice = "Check this positional header and choose its replacement.";
      columns.set(index, { index, name, roles: [role], next: notice ? null : first, notice });
    }
    return Array.from(columns.values());
  }

  function settings(context, columns, headers) {
    const mapping = { ...context.mapping };
    let groupCol = context.groupCol;
    const used = new Set();
    for (const { name, roles, next } of columns) {
      if (!Number.isInteger(next) || next < 0 || next >= headers.length) throw new Error("Choose a replacement for " + name + ".");
      if (roles.some(role => role !== "groupCol")) {
        if (used.has(next)) throw new Error("Choose a different new column for each mapped sales field.");
        used.add(next);
      }
      for (const role of roles) {
        if (role === "groupCol") groupCol = next;
        else mapping[role] = next;
      }
    }
    const units = {};
    const currencyByColumn = {};
    for (const role of context.refundMode === "subtract" ? ["amount", "refund"] : ["amount"]) {
      const oldUnit = analytics.columnCurrency(context.dataset, context.mapping[role]);
      const unit = analytics.headerCurrency(headers[mapping[role]]);
      if (oldUnit && unit && oldUnit !== unit) throw new Error(labels[role] + " was in " + oldUnit + ". Choose a column in the same currency.");
      if (oldUnit && !unit) currencyByColumn[mapping[role]] = oldUnit;
      units[role] = unit || oldUnit;
    }
    if (units.amount && units.refund && units.amount !== units.refund) throw new Error("The sales and refund columns use different currencies.");
    const result = { mapping, groupCol, refundMode: context.refundMode, dateOrder: context.dateOrder, period: context.period };
    if (Object.keys(currencyByColumn).length) result.currencyByColumn = currencyByColumn;
    return result;
  }

  function rememberedRules(snapshot) {
    const { dataset, mapping } = snapshot.context;
    const rules = new Map();
    // A manual remap on the active file breaks the association with the stored source column.
    for (const rule of dataset.cleaningRules || []) {
      if (dataset.ruleMapping?.[rule.role] === mapping[rule.role]) rules.set(rule.role + "/" + rule.reason, rule);
    }
    const roles = new Map(Object.entries(mapping).map(([role, index]) => [index, role]));
    for (const old of snapshot.changes) {
      const role = roles.get(old.col);
      if (cleaning.validRule(role, old.reason)) rules.set(role + "/" + old.reason, { role, reason: old.reason });
    }
    return Array.from(rules.values());
  }

  function cleaningRules(snapshot, parsed, config) {
    const groups = new Map();
    for (const rule of rememberedRules(snapshot)) {
      const col = config.mapping[rule.role];
      groups.set(col + "/" + rule.reason, { rule, col, edits: [] });
    }
    if (groups.size) {
      const suggestions = cleaning.inspect(parsed.rows, config.mapping, config).changes;
      for (const edit of suggestions) groups.get(edit.col + "/" + edit.reason)?.edits.push(edit);
    }
    return Array.from(groups.values());
  }

  function coverage(rows, col, order) {
    let first = null;
    let last = null;
    if (Number.isInteger(col)) for (const row of rows) {
      const day = cleaning.readDate(row[col].trim(), order).date;
      if (day && (!first || day < first)) first = day;
      if (day && (!last || day > last)) last = day;
    }
    return { first, last };
  }

  function followsPeriod(snapshot) {
    const { context, dashboard } = snapshot;
    return context.period !== "all" && Boolean(dashboard.requireDate ||
      (dashboard.start && dashboard.start === context.range?.start && dashboard.end === context.range?.end));
  }

  function review(snapshot, parsed, source, config, changes, priorDates, useLatest = followsPeriod(snapshot)) {
    const { context } = snapshot;
    const rows = changes.length ? cleaning.apply(parsed.rows, changes) : parsed.rows;
    const dates = coverage(rows, config.mapping.date, config.dateOrder);
    const dashboard = { ...snapshot.dashboard };
    const notes = [];
    if (priorDates.first && dates.first && priorDates.first <= dates.last && dates.first <= priorDates.last) {
      const start = dates.first > priorDates.first ? dates.first : priorDates.first;
      const end = dates.last < priorDates.last ? dates.last : priorDates.last;
      notes.push("The files’ date ranges overlap from " + start + " through " + end + ". Only the new file will contribute to totals.");
    }
    if (useLatest) {
      const range = analytics.build(rows, config.mapping, config).range;
      dashboard.start = range.start || "";
      dashboard.end = range.end || "";
      dashboard.requireDate = !dashboard.start && !dashboard.end;
      notes.push(dashboard.requireDate ? "The new file has no usable dates for this period." :
        "Latest " + config.period + " days will cover " + dashboard.start + " through " + dashboard.end + ".");
    } else if (dashboard.start || dashboard.end) {
      notes.push("Your date filter stays " + (dashboard.start || "open start") + " through " + (dashboard.end || "open end") + ".");
    }
    const missingCategory = dashboard.category !== undefined && !rows.some(row => {
      const value = row[config.groupCol];
      return (value?.trim() ? value : null) === dashboard.category;
    });
    if (missingCategory) delete dashboard.category;
    for (const role of config.refundMode === "subtract" ? ["amount", "refund"] : ["amount"]) {
      const original = analytics.columnCurrency(context.dataset, context.mapping[role]);
      const current = analytics.headerCurrency(parsed.headers[config.mapping[role]]);
      if (original && !current) notes.push("The new " + labels[role].toLowerCase() + " header does not specify a currency. Confirm the values are in " + original + " before updating.");
    }
    return { missingCategory, notes, project: { name: snapshot.name, source: { ...source, delimiter: parsed.delimiter }, ...config, changes, dashboard } };
  }

  function create({ snapshot, readFile, apply }) {
    const el = name => document.getElementById(name);
    const input = el("refresh-file"), choose = el("choose-refresh"), panel = el("refresh-review");
    const status = el("refresh-message"), mappingArea = el("refresh-mapping"), cleaningArea = el("refresh-cleaning");
    const confirm = el("confirm-refresh");
    let sequence = 0;
    let pending, origin;
    function reset() {
      sequence++;
      pending = origin = null;
      panel.hidden = true;
      status.textContent = "";
      confirm.disabled = true;
      mappingArea.replaceChildren();
      cleaningArea.replaceChildren();
    }
    function cancelChanged() {
      if (!origin) return;
      reset();
      status.textContent = "Dashboard settings changed. Choose the file again to review it with your current settings.";
    }
    function isCurrent() {
      const current = snapshot();
      return !choose.disabled && current && origin && current.context === origin.context && current.name === origin.name &&
        JSON.stringify(current.dashboard) === JSON.stringify(origin.dashboard);
    }
    function element(tag, text) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function updateApproval() {
      const p = pending;
      const changes = p.ruleChoices.filter(item => item.box.checked).flatMap(item => item.edits)
        .sort((a, b) => a.row - b.row || a.col - b.col);
      const result = review(p.snapshot, p.parsed, p.source, p.config, changes, p.priorDates, p.useLatest);
      result.project.cleaningRules = p.ruleChoices.filter(item => item.box.checked).map(item => item.rule);
      p.result = result;
      p.notes.replaceChildren(...result.notes.map(note => element("p", note)));
      p.scopeLabel.hidden = !result.missingCategory;
      if (!result.missingCategory) p.scopeBox.checked = false;
      confirm.disabled = result.missingCategory && !p.scopeBox.checked;
    }
    function updateMapping() {
      const p = pending;
      p.result = null;
      confirm.disabled = true;
      cleaningArea.replaceChildren();
      try {
        p.config = settings(p.snapshot.context, p.columns, p.parsed.headers);
      } catch (error) { cleaningArea.textContent = error.message; return; }
      if (p.config.period !== "all") {
        const dateLabel = element("label", "Dashboard date filter ");
        const mode = element("select");
        mode.add(new Option("Latest " + p.config.period + " days in the new file", "latest"));
        mode.add(new Option("Keep current date filter", "keep"));
        mode.value = p.useLatest ? "latest" : "keep";
        mode.addEventListener("change", () => { p.useLatest = mode.value === "latest"; updateApproval(); });
        dateLabel.append(mode);
        cleaningArea.append(dateLabel);
      }
      p.ruleChoices = [];
      const groups = cleaningRules(p.snapshot, p.parsed, p.config);
      if (groups.length) cleaningArea.append(element("p", "Select the cleaning rules to keep. Selected rules apply to matching cells in this file."));
      for (const { rule, col, edits } of groups) {
        const label = element("label"), box = element("input");
        box.type = "checkbox";
        box.checked = edits.length === 0;
        const count = edits.length ? edits.length + (edits.length === 1 ? " matching cell" : " matching cells") : "No matching cells. Keep for the next file";
        label.append(box, " " + rule.reason + " · " + p.parsed.headers[col] + " · " + count);
        cleaningArea.append(label);
        if (edits.length) {
          const first = edits[0];
          cleaningArea.append(element("p", "Row " + (first.row + 1) + " example: " + JSON.stringify(first.before.slice(0, 120)) + " → " + JSON.stringify(first.after.slice(0, 120))));
        }
        p.ruleChoices.push({ box, rule, edits });
        box.addEventListener("change", updateApproval);
      }
      p.notes = element("div");
      p.scopeLabel = element("label");
      p.scopeBox = element("input");
      p.scopeBox.type = "checkbox";
      const category = p.snapshot.dashboard.category;
      p.scopeLabel.append(p.scopeBox, " The selected category “" + (category ?? "(Blank)") + "” is absent. Show all categories in the refreshed dashboard.");
      p.scopeBox.addEventListener("change", () => { confirm.disabled = !p.scopeBox.checked; });
      cleaningArea.append(p.notes, p.scopeLabel);
      updateApproval();
    }
    function showMapping() {
      const { parsed, columns } = pending;
      for (const col of columns) {
        const label = element("label", col.roles.map(role => labels[role]).join(" / ") + " · " + col.name + " (old column " + (col.index + 1) + ") ");
        let field;
        if (parsed.headers.length <= 250) {
          field = element("select");
          field.add(new Option("Choose a matching column", ""));
          parsed.headers.forEach((header, i) => field.add(new Option((i + 1) + " · " + header.slice(0, 100), String(i + 1))));
        } else {
          field = element("input");
          field.type = "number"; field.min = "1"; field.max = String(parsed.headers.length);
          field.placeholder = "New column number";
        }
        field.value = col.next === null ? "" : String(col.next + 1);
        const matched = element("span", col.next === null ? " " + col.notice : " " + parsed.headers[col.next]);
        field.addEventListener("change", () => {
          col.next = field.value === "" ? null : Number(field.value) - 1;
          matched.textContent = " " + (parsed.headers[col.next] || "Choose a valid column.");
          updateMapping();
        });
        label.append(field, matched);
        mappingArea.append(label);
      }
      updateMapping();
    }
    const dashboardView = el("dashboard-view");
    for (const event of ["input", "change"]) dashboardView.addEventListener(event, e => {
      if (!el("refresh-tools").contains(e.target)) cancelChanged();
    });
    dashboardView.addEventListener("click", e => {
      if (dashboardView.hidden || e.target.closest("#dashboard-clear")) cancelChanged();
    });
    choose.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      reset();
      const token = sequence;
      const saved = snapshot();
      if (!saved) return;
      origin = saved;
      status.textContent = "Reading " + file.name + "…";
      try {
        const source = await readFile(file);
        if (token !== sequence) return;
        if (!isCurrent()) { cancelChanged(); return; }
        const parsed = csv.parse(source.text);
        const issue = parsed.issues.find(item => item.severity === "error");
        if (issue) throw new Error(issue.message);
        if (!parsed.rows.length) throw new Error("Choose a file with at least one data row.");
        const context = saved.context;
        pending = { snapshot: saved, source, parsed, useLatest: followsPeriod(saved), columns: columnMatches(context, parsed.headers),
          priorDates: coverage(context.dataset.rows, context.mapping.date, context.dateOrder) };
        status.textContent = "Replace " + context.dataset.name + " (" + context.dataset.rows.length + " rows) with " + source.name +
          " (" + parsed.rows.length + " rows). " + parsed.issues.map(item => item.message).join(" ");
        showMapping();
        panel.hidden = false;
        mappingArea.querySelector("select, input")?.focus();
      } catch (error) {
        if (token !== sequence) return;
        reset();
        status.textContent = error.message + " Your current dashboard is still open.";
      }
    });
    confirm.addEventListener("click", () => {
      if (confirm.disabled || !pending?.result) return;
      if (!isCurrent()) { cancelChanged(); return; }
      const project = pending.result.project;
      try { apply(project, pending.parsed); }
      catch (error) {
        status.textContent = "Could not update the dashboard. " + error.message;
        return;
      }
      reset();
      status.textContent = "Dashboard updated using " + project.source.name + ".";
      choose.focus();
    });
    el("cancel-refresh").addEventListener("click", () => { reset(); choose.focus(); });
    return { reset };
  }

  const api = { create, columnMatches, settings, rememberedRules, cleaningRules, coverage, review };
  if (commonJS) module.exports = api;
  else globalThis.TallyRefresh = api;
})();
