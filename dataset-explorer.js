(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const operations = { count: "Row count", sum: "Sum", mean: "Average", min: "Minimum", max: "Maximum" };
  const optionLimit = 100;
  const number = new Intl.NumberFormat();
  const quantity = (n, noun) => number.format(n) + " " + noun + (n === 1 ? "" : "s");
  const columnLabel = column => (column.index + 1) + " · " + column.label;

  function option(value, text) {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = text;
    return item;
  }

  // Numbered choices disambiguate repeated headers. Search keeps even very
  // wide files usable without mounting an option for every column at once.
  function columnPicker(id, labelText, columns, initial, emptyText, onChange) {
    const field = byId(id + "-field");
    const label = document.createElement("label");
    label.htmlFor = id;
    label.className = "input-label";
    label.textContent = labelText;
    const select = document.createElement("select");
    select.id = id;
    select.className = "select";
    let selected = initial;
    let filter = "";
    const searchable = columns.length > optionLimit;
    const hint = document.createElement("span");

    function showOptions() {
      const children = [option("", emptyText)];
      let shown = 0;
      let extra = false;
      const byNumber = /^\d+$/.test(filter);
      for (const column of columns) {
        if (filter && (byNumber ? String(column.index + 1) !== filter : !column.label.toLowerCase().includes(filter))) continue;
        if (shown === optionLimit) { extra = true; break; }
        children.push(option(String(column.index), columnLabel(column)));
        shown++;
      }
      if (selected !== null && !children.some(item => item.value === String(selected))) {
        const current = columns.find(column => column.index === selected);
        children.push(option(String(current.index), columnLabel(current)));
      }
      select.replaceChildren(...children);
      select.value = selected === null ? "" : String(selected);
      hint.textContent = extra ? "Showing the first " + optionLimit + " matches. Use a more specific search." :
        shown === 0 ? "No matching columns." : quantity(shown, "matching column") + ".";
    }
    field.replaceChildren(label);
    if (searchable) {
      const search = document.createElement("input");
      search.type = "search";
      search.className = "select";
      search.placeholder = "Find by name or column number";
      search.setAttribute("aria-label", "Find columns for " + labelText);
      search.addEventListener("input", () => {
        filter = search.value.trim().toLowerCase();
        showOptions();
      });
      field.append(search);
      hint.id = id + "-matches";
      hint.className = "hint";
      hint.setAttribute("role", "status");
      select.setAttribute("aria-describedby", hint.id);
    }
    showOptions();
    select.addEventListener("change", () => {
      selected = select.value === "" ? null : Number(select.value);
      onChange(selected);
    });
    field.append(select);
    if (searchable) field.append(hint);
  }

  function create({ getDataset }) {
    const entry = byId("explore-data");
    const view = byId("dataset-view");
    const operation = byId("dataset-operation");
    const display = byId("dataset-display");
    const status = byId("dataset-status");
    const chart = byId("dataset-chart");
    const csvButton = byId("dataset-export");
    const htmlButton = byId("dataset-html");
    let dataset, rows, profile, summary;
    let groupCol = null;
    let valueCol = null;
    let duplicateLabels = new Set();

    function header(index) {
      const column = profile.columns[index];
      return duplicateLabels.has(column.label) ? columnLabel(column) : column.label;
    }
    const groupLabel = () => groupCol === null ? "Group" : header(groupCol);
    const metricLabel = () => operation.value === "count" ? operations.count : operations[operation.value] + " of " + header(valueCol);

    function draw() {
      csvButton.disabled = htmlButton.disabled = !summary;
      const title = byId("dataset-summary-title");
      if (!summary) {
        title.textContent = "Summary";
        status.textContent = "Choose a value column for this calculation.";
        chart.replaceChildren();
        return;
      }
      title.textContent = metricLabel() + (groupCol === null ? "" : " by " + groupLabel());
      const { series, includedCount, missingCount, invalidCount } = summary;
      const counted = operation.value === "count";
      let message = quantity(includedCount, "row") + (counted ? " counted." : " included.");
      if (!counted) message += " Omitted " + quantity(missingCount, "blank value") + " and " + quantity(invalidCount, "nonnumeric value") + ".";
      const shown = display.value === "table" ? series : series.filter(item => item.net !== null);
      const missingGroups = series.length - shown.length;
      if (missingGroups) {
        message += " " + quantity(missingGroups, "group") + " with no numeric values. Choose Table to see every group.";
      }
      status.textContent = message;
      TallySalesCharts.draw(chart, shown, {
        type: display.value, label: groupLabel(), metricLabel: metricLabel(),
        formatMoney: value => value === null ? "No numeric values" : summary.format(value),
      });
    }

    function calculate() {
      const counted = operation.value === "count";
      byId("dataset-value-field").hidden = counted;
      const pie = display.querySelector('option[value="pie"]');
      pie.disabled = !counted && operation.value !== "sum";
      if (pie.disabled && display.value === "pie") display.value = "bar";
      summary = counted || valueCol !== null ? TallyDatasetAnalysis.summarize(dataset, {
        operation: operation.value, groupCol, valueCol,
      }) : null;
      draw();
    }

    function configure(source) {
      dataset = source;
      rows = source.rows;
      profile = TallyDatasetAnalysis.profile(source);
      duplicateLabels = new Set();
      const seen = new Set();
      for (const { label } of profile.columns) {
        if (seen.has(label)) duplicateLabels.add(label);
        seen.add(label);
      }
      const numeric = profile.columns.filter(column => column.numericCount > 0);
      groupCol = null;
      const measure = numeric.find(column => !column.identifierLike && column.invalidCount === 0)
        ?? numeric.find(column => !column.identifierLike);
      valueCol = measure?.index ?? null;
      operation.value = "count";
      display.value = "bar";
      for (const item of operation.options) item.disabled = item.value !== "count" && !numeric.length;
      const hint = byId("dataset-operation-hint");
      hint.hidden = numeric.length !== 0;
      hint.textContent = hint.hidden ? "" : "This dataset has no numeric values. Group a column to count its rows.";
      columnPicker("dataset-group", "Group by", profile.columns, groupCol, "All rows", index => {
        groupCol = index;
        calculate();
      });
      columnPicker("dataset-value", "Value column", numeric, valueCol, "Choose a column", index => {
        valueCol = index;
        calculate();
      });
      byId("dataset-source").textContent = source.name;
      byId("dataset-size").textContent = quantity(profile.rowCount, "row") + " · " + quantity(profile.columns.length, "column");
      calculate();
    }

    function open() {
      const source = getDataset();
      if (!source) return;
      if (dataset !== source || rows !== source.rows) configure(source);
      byId("import-view").hidden = true;
      view.hidden = false;
      document.title = "DataClue · Dataset explorer";
      byId("dataset-title").focus();
    }
    function back() {
      view.hidden = true;
      byId("import-view").hidden = false;
      document.title = "DataClue · Data import";
      entry.focus();
    }
    function sourceChanged() {
      if (!view.hidden) back();
      dataset = rows = profile = summary = null;
      duplicateLabels.clear();
      chart.replaceChildren();
      byId("dataset-group-field").replaceChildren();
      byId("dataset-value-field").replaceChildren();
    }

    function download(asHTML) {
      if (!summary) return;
      const stem = TallyDownloads.fileStem(dataset.name.replace(/\.(?:csv|tsv|txt)$/i, "")) + "-summary";
      try {
        if (asHTML) {
          const html = TallyDatasetHTML.build({
            name: dataset.name, groupLabel: groupLabel(), metricLabel: metricLabel(), type: display.value,
            title: byId("dataset-summary-title").textContent,
            pieAllowed: operation.value === "count" || operation.value === "sum", summary,
          });
          TallyDownloads.download(stem + ".html", html, "text/html;charset=utf-8");
        } else {
          const counted = operation.value === "count";
          const headers = [groupLabel(), metricLabel()];
          if (!counted) headers.push("Contributing rows");
          if (headers.slice(1).some(label => label.toLowerCase() === headers[0].toLowerCase())) {
            headers[0] = "Group (" + headers[0] + ")";
          }
          function* values() {
            for (const item of summary.series) {
              const row = [item.label, summary.format(item.net)];
              if (!counted) row.push(item.count);
              yield row;
            }
          }
          TallyDownloads.download(stem + ".csv", TallyDownloads.csv(headers, values()), "text/csv;charset=utf-8");
        }
      } catch {
        status.textContent = "The download could not be created. Try downloading the summary again.";
      }
    }

    entry.addEventListener("click", open);
    byId("dataset-back").addEventListener("click", back);
    operation.addEventListener("change", calculate);
    display.addEventListener("change", draw);
    csvButton.addEventListener("click", () => download(false));
    htmlButton.addEventListener("click", () => download(true));
    return { open, sourceChanged };
  }

  globalThis.TallyDatasetExplorer = { create };
})();
