(() => {
  "use strict";

  const el = id => document.getElementById(id);
  const integer = new Intl.NumberFormat();
  const money = TallyAnalytics.formatMoney;
  const pageSize = 10;
  const scopeNames = { current: "Current", previous: "Previous", outside: "Outside periods", excluded: "Excluded" };
  const groupLabel = key => key === null ? "(Blank)" : key === "(Blank)" ? '"(Blank)"' : key;

  function node(tag, text, className) {
    const child = document.createElement(tag);
    if (text !== undefined) child.textContent = text;
    if (className) child.className = className;
    return child;
  }

  function action(label, run) {
    const button = node("button", label, "btn btn-plain");
    button.type = "button";
    button.addEventListener("click", run);
    return button;
  }

  function signed(value, format) {
    return (value > 0 ? "+" : "") + format(value);
  }

  function create({ getContext, openMapping, showRow, onSave, onExploreData }) {
    const view = el("analysis-view");
    const period = el("sales-period");
    const refundMode = el("refund-mode");
    const groupSelect = el("group-column");
    const groupNumber = el("group-number");
    const question = el("question-view");
    const chart = el("chart-type");
    const scope = el("row-scope");
    refundMode.prepend(new Option("Choose refund treatment", ""));
    let dataset;
    let mapping;
    let dateOrder;
    let groupCol = null;
    let report;
    let currency;
    let traceFilter = null;
    let traceRows = [];
    let tracePage = 0;
    let previousMapping = "";
    const dashboard = TallyDashboard.create({
      onBack() {
        view.hidden = false;
        document.title = "DataClue · Sales analysis";
        el("open-dashboard").focus();
      },
      showRow: goToPreview,
      onSave,
    });

    function open(project) {
      const context = getContext();
      const changedFile = dataset !== context.dataset;
      const changedMapping = JSON.stringify(context.mapping) !== previousMapping;
      dataset = context.dataset;
      const oldRefund = mapping?.refund;
      const oldAmount = mapping?.amount;
      mapping = context.mapping;
      dateOrder = context.dateOrder;
      previousMapping = JSON.stringify(mapping);
      if (changedFile || changedMapping || project) {
        configureGrouping(project?.groupCol);
        if (changedFile || oldRefund !== mapping.refund || oldAmount !== mapping.amount) {
          refundMode.value = Number.isInteger(mapping.refund) ? "" : "net";
        }
        if (changedFile) period.value = "all";
        question.value = Number.isInteger(mapping.date) ? "trend" : groupCol !== null ? "groups" : "rows";
        chart.value = question.value === "trend" ? "line" : "bar";
        scope.value = "current";
        traceFilter = null;
      }
      if (project) {
        refundMode.value = project.refundMode;
        period.value = project.period;
      }
      const hasDates = Number.isInteger(mapping.date);
      if (!hasDates) period.value = "all";
      for (const option of period.options) option.disabled = option.value !== "all" && !hasDates;
      el("refund-field").hidden = !Number.isInteger(mapping.refund);
      el("analysis-source").textContent = dataset.name + (dataset.cleaned ? " · Cleaned preview" : " · Imported values");
      el("import-view").hidden = true;
      el("preparation-view").hidden = true;
      view.hidden = false;
      document.title = "DataClue · Sales analysis";
      recalculate();
      el("analysis-title").focus();
    }

    function configureGrouping(savedColumn) {
      const { headers } = dataset;
      const categoryColumns = [];
      headers.forEach((heading, i) => {
        if (/^(product[ _-]+)?category$/i.test(heading.trim())) categoryColumns.push(i);
      });
      groupCol = savedColumn !== undefined ? savedColumn : categoryColumns.length === 1 ? categoryColumns[0] : mapping.product;
      const wide = headers.length > 250;
      groupSelect.hidden = wide;
      groupNumber.hidden = !wide;
      el("group-label").htmlFor = wide ? "group-number" : "group-column";
      groupSelect.replaceChildren(new Option("No grouping", ""));
      if (wide) {
        groupNumber.max = String(headers.length);
        groupNumber.value = groupCol === null ? "" : String(groupCol + 1);
      } else {
        headers.forEach((header, i) => groupSelect.add(new Option((i + 1) + " · " + header.slice(0, 100), String(i))));
        groupSelect.value = groupCol === null ? "" : String(groupCol);
      }
    }

    function goToPreview(rowIndex = null) {
      view.hidden = true;
      el("import-view").hidden = false;
      document.title = "DataClue · Data import";
      if (Number.isInteger(rowIndex)) showRow(rowIndex, mapping.amount);
      else el("analyze-import").focus();
    }

    function recalculate() {
      currency = TallyAnalytics.columnCurrency(dataset, mapping.amount);
      const refundCurrency = TallyAnalytics.columnCurrency(dataset, mapping.refund);
      const mismatch = refundMode.value === "subtract" && currency && refundCurrency && currency !== refundCurrency;
      const ready = !mismatch && Number.isInteger(mapping.amount) && (!Number.isInteger(mapping.refund) || refundMode.value !== "");
      el("analysis-body").hidden = !ready;
      el("open-dashboard").disabled = !ready;
      const message = el("report-message");
      if (!ready) {
        report = null;
        if (mismatch) message.textContent = "Sales use " + currency + " and refunds use " + refundCurrency +
          ". To subtract refunds, map a refund column in " + currency + ".";
        else if (Number.isInteger(mapping.amount)) {
          message.textContent = "Choose how your sales amounts account for refunds to calculate this report.";
        } else {
          message.textContent = "Use Back to mapping to choose a sales amount, or explore this dataset by its own columns. ";
          message.append(action("Explore data", () => { goToPreview(); onExploreData(); }));
        }
        return;
      }
      report = TallyAnalytics.build(dataset.rows, mapping, {
        period: period.value, refundMode: refundMode.value, groupCol, dateOrder,
      });
      const excluded = report.entries.reduce((n, entry) => n + (entry.period === "excluded" ? 1 : 0), 0);
      message.replaceChildren();
      if (excluded) {
        message.append(integer.format(excluded) + (excluded === 1 ? " row was" : " rows were") +
          " excluded from calculations in this file. ", action("Inspect excluded rows", () => inspectRows("excluded")));
      } else if (!report.current.rowCount) {
        message.textContent = "No eligible rows in the selected period.";
      }
      renderMetrics();
      renderDefinitions();
      tracePage = 0;
      traceFilter = null;
      if (period.value === "all" && ["previous", "outside"].includes(scope.value)) scope.value = "current";
      for (const option of scope.options) {
        option.disabled = period.value === "all" && ["previous", "outside"].includes(option.value);
      }
      renderQuestion();
    }

    function showMoney(cents) {
      return cents === null ? "—" : (currency ? currency + " " : "") + money(cents);
    }

    function renderMetrics() {
      const { current, previous, range } = report;
      const dated = period.value !== "all" && range.start && range.end;
      el("period-description").textContent = (dated ? range.start + " to " + range.end : period.value === "all" ? "All rows" : "No usable dates") +
        " · " + integer.format(current.rowCount) + (current.rowCount === 1 ? " included row" : " included rows");
      for (const key of ["net", "orders", "aov"]) {
        const format = key === "orders" ? value => integer.format(value) : showMoney;
        el("kpi-" + key).textContent = current[key] === null ? "—" : format(current[key]);
        const diff = el("diff-" + key);
        if (previous && previous[key] !== null && current[key] !== null) {
          const delta = current[key] - previous[key];
          diff.textContent = "Previous " + format(previous[key]) + " · " + signed(delta, key === "orders" ? format : money);
        } else {
          diff.textContent = key !== "net" && !Number.isInteger(mapping.orderId) ? "Map an order ID to calculate" : "";
        }
      }
      const coverage = [];
      if (dated) coverage.push("Comparison window " + range.previousStart + " to " + range.previousEnd + ".");
      if (!Number.isInteger(mapping.date)) coverage.push("Map a sale date to compare periods.");
      else if (report.comparisonNote) coverage.push(report.comparisonNote);
      if (report.undatedCount && Number.isInteger(mapping.date)) {
        coverage.push(integer.format(report.undatedCount) + " otherwise eligible " +
          (report.undatedCount === 1 ? "row has" : "rows have") + " no usable date. " +
          (period.value === "all" ? "Included in all-row totals and omitted from the trend." : "Omitted from dated periods."));
      }
      el("coverage-note").textContent = coverage.join(" ");
    }

    function renderDefinitions() {
      const notes = [
        "Each included row contributes its line amount from “" + dataset.headers[mapping.amount] + "”. " +
          (refundMode.value === "subtract" ? "Each separate refund is deducted by its absolute amount. An empty refund is zero." :
            "The amount is used as supplied, including any refunds already reflected in it."),
        "Orders counts distinct mapped IDs among included rows. Average order value equals net sales divided by that count, rounded to two decimal places.",
        "Totals use the current preview. Amounts must be plain decimals representable in hundredths. A missing mapped order ID or an unusable amount excludes the row. Exact duplicate rows count separately.",
      ];
      if (period.value !== "all") notes.push("The window ends on the latest usable date in the file. Only recorded transactions contribute. Dates alone cannot establish that an export is complete.");
      const list = node("ul");
      for (const text of notes) list.append(node("li", text));
      el("report-method").replaceChildren(list);
    }

    function renderQuestion() {
      const mode = question.value;
      const isRows = mode === "rows";
      el("rows-panel").hidden = !isRows;
      el("chart-field").hidden = isRows;
      const content = el("chart-content");
      content.replaceChildren();
      content.hidden = isRows;
      const comparison = el("group-comparison");
      comparison.replaceChildren();
      comparison.hidden = true;
      if (isRows) { filterRows(); return; }
      const trend = mode === "trend";
      const allowed = trend ? ["line", "table"] : ["bar", "pie", "table"];
      if (!allowed.includes(chart.value)) chart.value = allowed[0];
      for (const option of chart.options) option.hidden = option.disabled = !allowed.includes(option.value);
      if (trend && !Number.isInteger(mapping.date)) { content.textContent = "Map a sale date to see the sales trend."; return; }
      if (!trend && groupCol === null) { content.textContent = "Choose a column under Break down by."; return; }
      const series = trend
        ? report.timeline.map(item => ({ label: item.date, net: item.net, key: item.date }))
        : report.groups.filter(item => item.count > 0).map(item => ({ ...item, label: groupLabel(item.key) }));
      if (!series.length) { content.textContent = "No eligible values for this view."; return; }
      TallySalesCharts.draw(content, series, {
        type: chart.value, label: trend ? "Sale date" : dataset.headers[groupCol],
        metricLabel: currency ? "Net sales (" + currency + ")" : "Net sales",
        formatMoney: money,
        onSelect: key => inspectRows("current", { kind: trend ? "date" : "group", key }),
      });
      if (!trend && report.previous && report.current.net !== null) {
        renderContributions(comparison);
        comparison.hidden = false;
      }
    }

    function renderContributions(container) {
      let gain = null, loss = null;
      for (const group of report.groups) {
        if (group.previousNet === null) continue;
        const delta = group.net - group.previousNet;
        if (delta > 0n && (!gain || delta > gain.delta)) gain = { group, delta };
        if (delta < 0n && (!loss || delta < loss.delta)) loss = { group, delta };
      }
      container.append(node("h3", "Changes from the previous period"));
      if (!gain && !loss) container.append(node("p", "Net sales stayed the same in every group."));
      for (const item of [gain, loss]) {
        if (!item) continue;
        const { group, delta } = item;
        const text = node("p");
        text.append((delta > 0n ? "Largest increase · " : "Largest decrease · ") + groupLabel(group.key) +
          " went from " + showMoney(group.previousNet) + " to " + showMoney(group.net) + " (" + signed(delta, money) + "). ",
          action("Inspect group", () => inspectRows("all", { kind: "comparison", key: group.key })));
        container.append(text);
      }
      const details = node("details", undefined, "sc-details");
      details.append(node("summary", "Compare all " + integer.format(report.groups.length) + " groups"));
      const table = node("table", undefined, "data-table");
      const header = node("tr");
      for (const title of [dataset.headers[groupCol], "Previous", "Current", "Change"]) {
        const th = node("th", title); th.scope = "col"; header.append(th);
      }
      const head = node("thead"); head.append(header);
      const body = node("tbody");
      table.append(head, body);
      const navigation = node("div", undefined, "preview-footer");
      const range = node("span", "", "hint");
      let page = 0;
      const prev = action("Previous groups", () => { page--; render(); });
      const next = action("Next groups", () => { page++; render(); });
      navigation.append(range, prev, next);
      function render() {
        const start = page * pageSize;
        const end = Math.min(start + pageSize, report.groups.length);
        body.replaceChildren();
        for (const group of report.groups.slice(start, end)) {
          const row = node("tr");
          const category = node("th"); category.scope = "row";
          category.append(action(groupLabel(group.key), () => inspectRows("all", { kind: "comparison", key: group.key })));
          row.append(category, node("td", money(group.previousNet)), node("td", money(group.net)),
            node("td", signed(group.net - group.previousNet, money)));
          body.append(row);
        }
        range.textContent = (start + 1) + "–" + end + " of " + integer.format(report.groups.length);
        prev.disabled = page === 0;
        next.disabled = end === report.groups.length;
      }
      render();
      details.append(table);
      if (report.groups.length > pageSize) details.append(navigation);
      container.append(details);
    }

    function inspectRows(status, filter = null) {
      traceFilter = filter;
      scope.value = status;
      question.value = "rows";
      tracePage = 0;
      renderQuestion();
      scope.focus();
    }

    function filterRows() {
      traceRows = report.entries.filter(entry => {
        if (scope.value !== "all" && scope.value !== entry.period) return false;
        if (!traceFilter) return true;
        if (traceFilter.kind === "date") return entry.date === traceFilter.key;
        if (traceFilter.kind === "comparison" && !["previous", "current"].includes(entry.period)) return false;
        return entry.group === traceFilter.key;
      });
      const context = el("trace-context");
      context.replaceChildren();
      if (traceFilter) context.append((traceFilter.kind === "date" ? "Date" : dataset.headers[groupCol]) + " · " +
        groupLabel(traceFilter.key) + (traceFilter.kind === "comparison" ? " · Current and previous periods" : "") + " ",
        action("Clear filter", () => { traceFilter = null; tracePage = 0; filterRows(); }));
      renderRows();
    }

    function renderRows() {
      const cols = [
        ["Order ID", mapping.orderId], ["Sale date", mapping.date], ["Group", groupCol], ["Sales amount", mapping.amount],
      ].filter(([, index]) => Number.isInteger(index));
      if (refundMode.value === "subtract") cols.push(["Refund", mapping.refund]);
      const headings = node("tr");
      for (const label of ["Row", ...cols.map(([label]) => label), "Net sales", "Status"]) {
        const heading = node("th", label); heading.scope = "col"; headings.append(heading);
      }
      el("trace-head").replaceChildren(headings);
      const start = tracePage * pageSize;
      const end = Math.min(start + pageSize, traceRows.length);
      const body = document.createDocumentFragment();
      for (const entry of traceRows.slice(start, end)) {
        const row = node("tr");
        const rowId = node("th"); rowId.scope = "row";
        const jump = action(integer.format(entry.index + 1), () => goToPreview(entry.index));
        jump.setAttribute("aria-label", "View source row " + (entry.index + 1));
        rowId.append(jump); row.append(rowId);
        for (const [, index] of cols) row.append(node("td", dataset.rows[entry.index][index]));
        row.append(node("td", showMoney(entry.net)), node("td", entry.reason || scopeNames[entry.period]));
        body.append(row);
      }
      el("trace-body").replaceChildren(body);
      el("trace-range").textContent = traceRows.length ? "Rows " + integer.format(start + 1) + "–" + integer.format(end) +
        " of " + integer.format(traceRows.length) : "No matching rows.";
      el("trace-prev").disabled = tracePage === 0;
      el("trace-next").disabled = end >= traceRows.length;
    }

    for (const id of ["analyze-import", "analyze-prep"]) el(id).addEventListener("click", () => open());
    function openDashboard(project) {
      if (!report) return;
      dashboard.open({
        dataset, mapping, dateOrder, groupCol, currency,
        refundMode: refundMode.value, period: period.value, range: report.range, projectName: dataset.projectName,
      }, project?.dashboard);
      view.hidden = true;
    }
    el("open-dashboard").addEventListener("click", () => openDashboard());
    el("analysis-import").addEventListener("click", () => goToPreview());
    el("analysis-back").addEventListener("click", () => { view.hidden = true; openMapping(); });
    for (const select of [period, refundMode]) select.addEventListener("change", recalculate);
    groupSelect.addEventListener("change", () => {
      groupCol = groupSelect.value === "" ? null : Number(groupSelect.value);
      if (groupCol !== null) question.value = "groups";
      recalculate();
    });
    groupNumber.addEventListener("change", () => {
      if (!groupNumber.reportValidity()) { groupNumber.value = groupCol === null ? "" : String(groupCol + 1); return; }
      groupCol = groupNumber.value === "" ? null : Number(groupNumber.value) - 1;
      if (groupCol !== null) question.value = "groups";
      recalculate();
    });
    question.addEventListener("change", () => { traceFilter = null; tracePage = 0; renderQuestion(); });
    chart.addEventListener("change", renderQuestion);
    scope.addEventListener("change", () => {
      if (traceFilter?.kind === "comparison" && scope.value !== "all") traceFilter.kind = "group";
      tracePage = 0;
      filterRows();
    });
    el("trace-prev").addEventListener("click", () => { tracePage--; renderRows(); });
    el("trace-next").addEventListener("click", () => { tracePage++; renderRows(); });
    function sourceChanged() {
      const dashboardWasOpen = !el("dashboard-view").hidden;
      dashboard.sourceChanged();
      if (dashboardWasOpen) goToPreview();
      if (!view.hidden) { open(); return; }
      dataset = null;
      report = null;
      traceRows = [];
      for (const id of ["chart-content", "group-comparison", "trace-context", "trace-body"]) el(id).replaceChildren();
    }
    function restore(project) {
      open(project);
      openDashboard(project);
    }
    return { sourceChanged, restore, currentProject: dashboard.snapshot };
  }

  globalThis.TallySalesReport = { create };
})();
