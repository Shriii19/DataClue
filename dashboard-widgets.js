(() => {
  "use strict";

  const get = name => document.getElementById("dashboard-" + name);
  const numbers = new Intl.NumberFormat();
  const widgets = ["kpis", "trend", "breakdown", "records"];
  const metricNames = { net: "Net sales", orders: "Orders", aov: "Average order value" };
  const pageSize = 10;
  const optionLimit = 250;

  function count(value, singular, plural = singular + "s") {
    return numbers.format(value) + " " + (value === 1 ? singular : plural);
  }

  function create({ onBack, showRow, onSave }) {
    const view = get("view");
    const start = get("date-from");
    const end = get("date-to");
    const category = get("category");
    const search = get("category-search");
    const projectName = get("project-name");
    const saveStatus = get("save-status");
    let context = null;
    let sourceRows = null;
    let model = null;
    let report = null;
    let config = "";
    let categoryIndex = "";
    let requireDate = false;
    let selection = null;
    let records = [];
    let page = 0;
    let pendingSave = null;

    function dashboardSettings() {
      const panels = Object.fromEntries(widgets.map(name => [name, get("toggle-" + name).checked]));
      const settings = {
        start: start.value, end: end.value, requireDate, panels,
        trendType: get("trend-type").value, breakdownType: get("breakdown-type").value,
      };
      if (categoryIndex !== "") settings.category = model.categories[Number(categoryIndex)].key;
      return settings;
    }

    function money(value) {
      if (value == null) return "—";
      return (context.currency ? context.currency + " " : "") + TallyAnalytics.formatMoney(value);
    }

    function snapshot() {
      if (!context || view.hidden) return null;
      return { name: projectName.value.trim() || defaultName(context), context, dashboard: dashboardSettings() };
    }

    function defaultName(next) {
      return next.projectName || next.dataset.name.replace(/\.(csv|tsv|txt)$/i, "").trim().slice(0, 255) || "Sales dashboard";
    }

    function groupHeading() {
      return context.dataset.headers[context.groupCol] || "Category";
    }

    function updateCategoryOptions() {
      const listed = document.createDocumentFragment();
      listed.append(new Option("All values", ""));
      const query = search.value.trim().toLocaleLowerCase();
      let matches = 0;
      let selectedListed = false;
      for (const [index, item] of model.categories.entries()) {
        if (query && !item.label.toLocaleLowerCase().includes(query)) continue;
        if (++matches > optionLimit) continue;
        const value = String(index);
        listed.append(new Option(item.label, value));
        if (value === categoryIndex) selectedListed = true;
      }
      if (categoryIndex !== "" && !selectedListed) {
        listed.append(new Option(model.categories[Number(categoryIndex)].label, categoryIndex));
      }
      if (matches > optionLimit || (query && !matches)) {
        const more = new Option(matches ? "Search to narrow " + count(matches, "match", "matches") : "No matching values", "-1");
        more.disabled = true;
        listed.append(more);
      }
      category.replaceChildren(listed);
      category.value = categoryIndex;
    }

    function configureFilters() {
      const hasDate = Number.isInteger(context.mapping.date);
      start.disabled = end.disabled = !hasDate;
      const initialRange = hasDate && context.period !== "all";
      start.value = initialRange ? context.range?.start || "" : "";
      end.value = initialRange ? context.range?.end || "" : "";
      requireDate = Boolean(initialRange && !start.value && !end.value);
      categoryIndex = "";
      search.value = "";
      search.hidden = model.categories.length <= optionLimit;
      search.placeholder = "Search " + count(model.categories.length, "value");
      category.disabled = !Number.isInteger(context.groupCol);
      get("category-label").textContent = groupHeading();
      updateCategoryOptions();
    }

    function open(next, savedDashboard) {
      const nextConfig = JSON.stringify([next.mapping, next.groupCol, next.refundMode, next.dateOrder, next.period, next.currency]);
      const newSource = !context || context.dataset !== next.dataset;
      const changed = newSource || sourceRows !== next.dataset.rows || config !== nextConfig;
      context = next;
      if (newSource || savedDashboard) {
        projectName.value = defaultName(next);
        for (const name of widgets) get("toggle-" + name).checked = savedDashboard?.panels[name] ?? true;
        get("trend-type").value = savedDashboard?.trendType || "line";
        get("breakdown-type").value = savedDashboard?.breakdownType || "bar";
      }
      if (changed) {
        config = nextConfig;
        sourceRows = next.dataset.rows;
        model = TallyDashboardData.create(sourceRows, next.mapping, {
          groupCol: next.groupCol, refundMode: next.refundMode, dateOrder: next.dateOrder,
        });
        configureFilters();
      }
      if (savedDashboard) {
        start.value = savedDashboard.start;
        end.value = savedDashboard.end;
        requireDate = savedDashboard.requireDate;
        const chosen = model.categories.findIndex(item => item.key === savedDashboard.category);
        categoryIndex = chosen === -1 ? "" : String(chosen);
        search.value = "";
        updateCategoryOptions();
      }
      if (changed || savedDashboard) calculate();
      get("source").textContent = next.dataset.name + (next.dataset.cleaned ? " · Cleaned preview" : " · Imported values");
      view.hidden = false;
      document.title = "DataClue · Sales dashboard";
      get("title").focus();
    }

    function close() {
      view.hidden = true;
    }

    function resetFilters() {
      start.value = end.value = "";
      requireDate = false;
      search.value = categoryIndex = "";
      updateCategoryOptions();
      calculate();
    }

    function datesReversed() {
      return Boolean(start.value && end.value && TallyAnalytics.compareDates(start.value, end.value) > 0);
    }

    function calculate() {
      const reversed = datesReversed();
      const invalidDates = reversed || start.validity.badInput || end.validity.badInput;
      syncActions(invalidDates);
      start.setAttribute("aria-invalid", String(reversed || start.validity.badInput));
      end.setAttribute("aria-invalid", String(reversed || end.validity.badInput));
      const error = get("date-error");
      error.textContent = reversed ? "Choose an end date on or after the start date." : invalidDates ? "Enter a complete date." : "";
      error.hidden = !invalidDates;
      report = model.filter({
        start: start.value, end: end.value, requireDate,
        category: categoryIndex === "" ? undefined : model.categories[Number(categoryIndex)].key,
      });
      const status = [count(report.current.rowCount, "included row") + "."];
      if (report.excludedCount) status.push(count(report.excludedCount, "matching row was", "matching rows were") + " excluded from calculations.");
      if (requireDate) status.push("This period has no usable sale dates. Clear filters to include undated rows.");
      if (Number.isInteger(context.mapping.date) && report.undatedCount) {
        status.push("The trend omits " + count(report.undatedCount, "included row") + " without a usable date.");
      }
      if (!Number.isInteger(context.mapping.orderId)) status.push("Map an order ID to calculate orders and average order value.");
      get("filter-status").textContent = status.join(" ");
      get("clear").disabled = !start.value && !end.value && categoryIndex === "" && !search.value && !requireDate;
      for (const key of Object.keys(metricNames)) {
        const value = report.current[key];
        get(key + "-value").textContent = key === "orders" && value !== null ? numbers.format(value) : money(value);
        get(key).disabled = value === null;
      }
      get("breakdown-title").textContent = Number.isInteger(context.groupCol) ? "Net sales by " + groupHeading() : "Sales breakdown";
      selection = null;
      page = 0;
      records = report.entries;
      renderWidgets();
    }

    function syncActions(invalidDates = start.validity.badInput || end.validity.badInput || datesReversed()) {
      for (const mode of ["local", "file"]) get("save-" + mode).disabled = invalidDates || Boolean(pendingSave);
      for (const kind of ["filtered", "tableau", "html"]) get("export-" + kind).disabled = invalidDates;
      document.getElementById("choose-refresh").disabled = invalidDates;
    }

    function announce(message, error = false) {
      saveStatus.textContent = message;
      saveStatus.classList.toggle("error", error);
    }

    async function saveProject(mode) {
      const name = projectName.value.trim();
      if (!name) {
        announce("Enter a name for this project.", true);
        projectName.focus();
        return;
      }
      const operation = {};
      pendingSave = operation;
      syncActions();
      announce("");
      try {
        await onSave(snapshot(), mode);
        if (pendingSave === operation) {
          announce(mode === "local" ? "Saved “" + name + "” in this browser." : "Started downloading the project file for “" + name + "”.");
        }
      } catch (error) {
        if (pendingSave === operation) announce(error.message || "The project could not be saved.", true);
      } finally {
        if (pendingSave === operation) {
          pendingSave = null;
          syncActions();
        }
      }
    }

    function exportData(kind) {
      const { dataset, currency } = context;
      const stem = TallyDownloads.fileStem(projectName.value.trim() || dataset.name);
      try {
        let filename, content, mime;
        if (kind === "html") {
          filename = stem + ".html";
          mime = "text/html;charset=utf-8";
          content = TallyOfflineReport.build({ ...snapshot(), report });
        } else if (kind === "tableau") {
          filename = stem + ".twbx";
          mime = "application/octet-stream";
          content = TallyTableau.build({ filename: dataset.name, rows: report.entries, currency, groupLabel: groupHeading() });
        } else {
          const preview = kind === "preview";
          filename = stem + (preview ? (dataset.cleaned ? "-cleaned.csv" : "-preview.csv") : "-filtered.csv");
          mime = "text/csv;charset=utf-8";
          content = preview ? TallyDownloads.csv(dataset.headers, dataset.rows) : TallyDownloads.filteredCSV(dataset, report.entries, currency);
        }
        TallyDownloads.download(filename, content, mime);
        announce("Started downloading " + filename + " with " + count(kind === "preview" ? dataset.rows.length : report.entries.length, "row") + ".");
      } catch (error) {
        announce(error.message || "The file could not be exported.", true);
      }
    }

    function renderChart(kind) {
      const trend = kind === "trend";
      const container = get(kind);
      if (trend && !Number.isInteger(context.mapping.date)) {
        container.textContent = "Map a sale date to see the sales trend.";
        return;
      }
      if (!trend && !Number.isInteger(context.groupCol)) {
        container.textContent = "Choose a breakdown column in Sales analysis.";
        return;
      }
      TallySalesCharts.draw(container, trend ? report.timeline : report.groups, {
        type: get(kind + "-type").value, label: trend ? "Sale date" : groupHeading(),
        metricLabel: context.currency ? "Net sales (" + context.currency + ")" : "Net sales",
        formatMoney: TallyAnalytics.formatMoney,
        onSelect: key => inspect(trend ? "date" : "group", key),
      });
    }

    function renderWidgets(names = widgets) {
      for (const name of names) {
        const enabled = get("toggle-" + name).checked;
        get("panel-" + name).hidden = !enabled;
        if (!enabled) continue;
        if (name === "trend" || name === "breakdown") renderChart(name);
        if (name === "records") renderPage();
      }
      get("empty-layout").hidden = widgets.some(name => get("toggle-" + name).checked);
    }

    function inspect(kind, key) {
      selection = { kind, key };
      page = 0;
      records = report.drill(kind === "metric" ? "all" : kind, key);
      get("toggle-records").checked = true;
      get("panel-records").hidden = false;
      renderPage();
      get("records-title").focus();
    }

    function recordSummary() {
      if (!selection) return records.length ? count(records.length, "included row") + ". Select a row number to open it in the preview." : "No included source rows match these filters.";
      const { kind, key } = selection;
      if (kind === "metric") {
        const totals = report.current;
        if (key === "orders") return count(totals.orders, "distinct order ID") + " across " + count(records.length, "included row") + ".";
        if (key === "aov") return money(totals.net) + " ÷ " + count(totals.orders, "distinct order") + " = " + money(totals.aov) + " per order, rounded to two decimals.";
        return count(records.length, "included row") + " totaling " + money(totals.net) + ".";
      }
      const aggregate = (kind === "date" ? report.timeline : report.groups).find(item => item.key === key);
      return aggregate.label + " · " + count(records.length, "included row") + " totaling " + money(aggregate.net) + ".";
    }

    function renderPage() {
      const title = get("records-title");
      title.textContent = selection?.kind === "metric" ? metricNames[selection.key] + " source rows" : "Source records";
      get("records-summary").textContent = recordSummary();
      get("records-reset").hidden = !selection;
      const { mapping, dataset, groupCol, refundMode } = context;
      const cols = [...new Set([mapping.orderId, mapping.date, groupCol, mapping.amount, refundMode === "subtract" ? mapping.refund : null].filter(Number.isInteger))];
      const header = document.createElement("tr");
      for (const heading of ["Row", ...cols.map(index => dataset.headers[index]), "Calculated net sales"]) {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = heading;
        header.append(th);
      }
      get("records-head").replaceChildren(header);
      const offset = page * pageSize;
      const endIndex = Math.min(offset + pageSize, records.length);
      const body = document.createDocumentFragment();
      for (const entry of records.slice(offset, endIndex)) {
        const row = document.createElement("tr");
        const key = document.createElement("th");
        key.scope = "row";
        const jump = document.createElement("button");
        jump.type = "button";
        jump.className = "btn btn-plain";
        jump.textContent = numbers.format(entry.index + 1);
        jump.setAttribute("aria-label", "View source row " + (entry.index + 1));
        jump.addEventListener("click", () => { close(); showRow(entry.index); });
        key.append(jump);
        row.append(key);
        for (const rawValue of [...cols.map(index => dataset.rows[entry.index][index]), money(entry.net)]) {
          const cell = document.createElement("td");
          cell.textContent = rawValue;
          row.append(cell);
        }
        body.append(row);
      }
      get("records-body").replaceChildren(body);
      get("records-page").textContent = records.length ? "Rows " + numbers.format(offset + 1) + "–" + numbers.format(endIndex) + " of " + numbers.format(records.length) : "No matching rows.";
      get("records-prev").disabled = page === 0;
      get("records-next").disabled = endIndex >= records.length;
    }

    get("back").addEventListener("click", () => { close(); onBack(); });
    for (const mode of ["local", "file"]) get("save-" + mode).addEventListener("click", () => saveProject(mode));
    for (const kind of ["preview", "filtered", "tableau", "html"]) get("export-" + kind).addEventListener("click", () => exportData(kind));
    get("clear").addEventListener("click", resetFilters);
    for (const date of [start, end]) date.addEventListener("change", () => { requireDate = false; calculate(); });
    category.addEventListener("change", () => { categoryIndex = category.value; calculate(); });
    search.addEventListener("input", () => {
      updateCategoryOptions();
      get("clear").disabled = !search.value && !start.value && !end.value && categoryIndex === "" && !requireDate;
    });
    for (const name of widgets) get("toggle-" + name).addEventListener("change", () => renderWidgets([name]));
    for (const kind of ["trend", "breakdown"]) get(kind + "-type").addEventListener("change", () => renderChart(kind));
    for (const key of Object.keys(metricNames)) get(key).addEventListener("click", () => inspect("metric", key));
    get("records-reset").addEventListener("click", () => {
      selection = null; records = report.entries; page = 0; renderPage(); get("records-title").focus();
    });
    get("records-prev").addEventListener("click", () => { page--; renderPage(); });
    get("records-next").addEventListener("click", () => { page++; renderPage(); });

    function sourceChanged() {
      close();
      pendingSave = null;
      announce("");
      context = sourceRows = model = report = selection = null;
      records = [];
      for (const name of ["trend", "breakdown", "records-head", "records-body", "category"]) get(name).replaceChildren();
    }

    return { open, close, sourceChanged, snapshot };
  }

  globalThis.TallyDashboard = { create };
})();
