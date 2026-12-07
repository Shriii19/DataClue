(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const pageSize = 7;
  const columnsPerPage = 15;
  const maxBytes = 8 * 1024 * 1024;
  const format = new Intl.NumberFormat();
  const sample = [
    "Order ID,Date,Product,Units,Net sales (INR),Category",
    "00101,2026-08-03,Canvas tote,2,980,Accessories",
    "00102,2026/08/03,Ceramic mug,1,320,Kitchen",
    '00103,2026-08-04,Cotton throw,1,"1,450.00",Home',
    "00104,2026-08-04,Desk planter ,3,750,Home",
    "00105,2026-08-05,Linen apron,1,890,Kitchen",
    "00106,06/08/2026,Canvas tote,1,490,Accessories",
    "00107,2026-08-06,Tea towel set,2,760,Kitchen",
    "00108,2026-08-07,Serving bowl,1,680,Kitchen",
    "00109,2026-08-08,Desk planter,2,500,Home",
    "00110,2026-08-08,Ceramic mug,4,1280,Kitchen",
    "00111,2026-08-09,Cotton throw,2,2900,Home",
    "00112,2026-08-09,Tea towel set,1,380,Kitchen",
    "00091,2026-07-27,Canvas tote,2,980,Accessories",
    "00092,2026-07-28,Ceramic mug,2,640,Kitchen",
    "00092,2026-07-28,Desk planter,1,250,Home",
    "00093,2026-07-30,Cotton throw,2,2900,Home",
    "00094,2026-07-31,Linen apron,1,890,Kitchen",
    "00095,2026-08-01,Tea towel set,2,760,Kitchen",
    "00096,2026-08-02,Serving bowl,1,680,Kitchen",
  ].join("\n");

  const tabs = [byId("tab-file"), byId("tab-paste")];
  const preview = document.querySelector(".preview-panel");
  const dropzone = byId("dropzone");
  const fileInput = byId("file-input");
  const separator = byId("delimiter");
  let candidate;
  let active;
  let page = 0;
  let columnPage = 0;
  let readSequence = 0;
  let inspectedRow = null;

  function message(value, error = false) {
    const status = byId("status");
    status.textContent = value;
    status.hidden = !value;
    status.classList.toggle("error", error);
  }

  function failed(reason) {
    message(active ? reason + " Preview still shows " + active.name + "." : reason, true);
  }

  function cell(tag, value, scope) {
    const element = document.createElement(tag);
    if (scope) element.scope = scope;
    element.textContent = value;
    return element;
  }

  function renderTable() {
    const { headers, rows, name } = active;
    const start = page * pageSize;
    const end = Math.min(start + pageSize, rows.length);
    const firstColumn = columnPage * columnsPerPage;
    const lastColumn = Math.min(firstColumn + columnsPerPage, headers.length);
    const heading = document.createElement("tr");
    heading.append(cell("th", "#", "col"));
    for (let i = firstColumn; i < lastColumn; i++) heading.append(cell("th", headers[i], "col"));
    byId("preview-head").replaceChildren(heading);
    const body = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const row = document.createElement("tr");
      row.append(cell("th", format.format(i + 1), "row"));
      if (i === inspectedRow) row.classList.add("inspected-row");
      for (let col = firstColumn; col < lastColumn; col++) row.append(cell("td", rows[i][col]));
      body.append(row);
    }
    byId("preview-body").replaceChildren(body);
    byId("caption").textContent = name + (active.cleaned ? " cleaned data preview" : " data preview");
    byId("range").textContent = rows.length
      ? "Rows " + format.format(start + 1) + "–" + format.format(end) + " of " + format.format(rows.length)
      : "0 data rows";
    byId("previous").disabled = page === 0;
    byId("next").disabled = end >= rows.length;
    byId("column-nav").hidden = headers.length <= columnsPerPage;
    byId("column-range").textContent = "Columns " + (firstColumn + 1) + "–" + lastColumn + " of " + headers.length;
    byId("previous-cols").disabled = columnPage === 0;
    byId("next-cols").disabled = lastColumn === headers.length;
    document.querySelector(".table-wrap").scrollLeft = 0;
  }

  function updatePreview(rows, cleaned) {
    active.rows = rows;
    active.cleaned = cleaned;
    inspectedRow = null;
    let emptyCells = 0;
    for (const row of rows) {
      for (const value of row) if (value === "") emptyCells++;
    }
    byId("preview-title").textContent = cleaned ? "Cleaned data preview" : "Data preview";
    byId("empty-count").textContent = format.format(emptyCells);
    renderTable();
  }

  function showRow(rowIndex, columnIndex) {
    page = Math.floor(rowIndex / pageSize);
    columnPage = Number.isInteger(columnIndex) ? Math.floor(columnIndex / columnsPerPage) : 0;
    inspectedRow = rowIndex;
    renderTable();
    const tableRow = byId("preview-body").rows[rowIndex % pageSize];
    const target = tableRow.cells[Number.isInteger(columnIndex) ? columnIndex % columnsPerPage + 1 : 0];
    target.tabIndex = -1;
    target.focus();
  }

  function accept(source, announce = true, project = null, reviewed = null) {
    candidate = source;
    const delimiter = project ? project.source.delimiter : separator.value === "tab" ? "\t" : separator.value;
    const result = reviewed || TallyCSV.parse(source.text, { delimiter });
    const error = result.issues.find(issue => issue.severity === "error");
    if (error) {
      failed(error.message);
      return;
    }
    if (!reviewed) refresh.reset();
    explorer.sourceChanged();
    active = { ...result, name: source.name, source: { name: source.name, text: source.text, delimiter: result.delimiter },
      projectName: project?.name, cleaningRules: project?.cleaningRules, ruleMapping: project?.mapping,
      currencyByColumn: project?.currencyByColumn };
    if (project) separator.value = result.delimiter === "\t" ? "tab" : result.delimiter;
    byId("project-open-status").textContent = "";
    page = 0;
    columnPage = 0;
    byId("source-name").textContent = source.name;
    byId("row-count").textContent = format.format(result.rows.length);
    byId("column-count").textContent = format.format(result.headers.length);
    const notes = byId("issues");
    notes.replaceChildren(...result.issues.map(issue => cell("li", issue.message)));
    notes.hidden = result.issues.length === 0;
    updatePreview(result.rows, false);
    preparation.setSource({ headers: result.headers, rows: result.rows, name: source.name }, project);
    sales.sourceChanged();
    if (project) sales.restore(project);
    const separatorNames = { ",": "comma", ";": "semicolon", "\t": "tab" };
    message(announce ? "Preview updated. Column separator: " + separatorNames[result.delimiter] + "." : "");
  }

  function cancelRead() {
    readSequence++;
    preview.setAttribute("aria-busy", "false");
    byId("project-open-status").textContent = "";
  }

  async function reopenProject(file) {
    cancelRead();
    const sequence = readSequence;
    const status = byId("project-open-status");
    status.textContent = "Opening dashboard…";
    preview.setAttribute("aria-busy", "true");
    try {
      if (file && file.size > TallyProjects.maxFileBytes) throw new Error("This project exceeds the supported file size.");
      const project = file ? TallyProjects.decode(await file.text()) : await TallyProjects.loadLocal();
      if (sequence !== readSequence) return;
      if (project) accept(project.source, false, project);
      else status.textContent = "No dashboard has been saved in this browser yet. Open a project file or build a dashboard to get started.";
    } catch (error) {
      if (sequence === readSequence) status.textContent = "Could not open the dashboard. " + error.message;
    } finally {
      if (sequence === readSequence) preview.setAttribute("aria-busy", "false");
    }
  }

  function projectDefinition({ name, context, dashboard }) {
    const changes = preparation.appliedChanges();
    return {
      name, source: context.dataset.source, changes, cleaningRules: TallyRefresh.rememberedRules({ context, changes }),
      ...(context.dataset.currencyByColumn && { currencyByColumn: context.dataset.currencyByColumn }),
      mapping: context.mapping, dateOrder: context.dateOrder, refundMode: context.refundMode,
      groupCol: context.groupCol, period: context.period, dashboard,
    };
  }

  async function saveProject(snapshot, mode) {
    const { name, context } = snapshot;
    const project = projectDefinition(snapshot);
    if (mode === "local") await TallyProjects.saveLocal(project);
    else TallyDownloads.download(TallyDownloads.fileStem(name) + ".dataclue.json", TallyProjects.encode(project), "application/json");
    context.dataset.projectName = name;
  }

  async function readFile(file) {
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error("Choose a CSV, TSV, or TXT file.");
    if (file.size > maxBytes) throw new Error("Choose a file smaller than or equal to 8 MiB.");
    let bytes;
    try { bytes = await file.arrayBuffer(); }
    catch { throw new Error("The file could not be read. Choose it again."); }
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new Error("Export the file as UTF-8 CSV and try again."); }
    if (text.includes("\0")) throw new Error("Export the file as UTF-8 CSV and try again.");
    return { text, name: file.name };
  }

  async function importFile(file) {
    cancelRead();
    if (!file) return;
    const sequence = readSequence;
    preview.setAttribute("aria-busy", "true");
    message("Reading " + file.name + "…");
    try {
      const source = await readFile(file);
      if (sequence === readSequence) accept(source);
    } catch (error) {
      if (sequence === readSequence) failed(error.message);
    } finally {
      if (sequence === readSequence) preview.setAttribute("aria-busy", "false");
    }
  }

  function selectTab(selected) {
    for (const tab of tabs) {
      const current = tab === selected;
      tab.setAttribute("aria-selected", String(current));
      tab.tabIndex = current ? 0 : -1;
      byId(tab.getAttribute("aria-controls")).hidden = !current;
    }
  }
  for (const tab of tabs) {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", event => {
      let target;
      if (event.key === "Home") target = tabs[0];
      else if (event.key === "End") target = tabs[1];
      else if (["ArrowLeft", "ArrowRight"].includes(event.key)) target = tabs[1 - tabs.indexOf(tab)];
      else return;
      event.preventDefault();
      selectTab(target);
      target.focus();
    });
  }

  byId("choose-file").addEventListener("click", () => fileInput.click());
  const projectInput = byId("project-file");
  byId("resume-project").addEventListener("click", () => reopenProject());
  byId("choose-project").addEventListener("click", () => projectInput.click());
  projectInput.addEventListener("change", () => {
    const file = projectInput.files[0];
    projectInput.value = "";
    if (file) reopenProject(file);
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (file) importFile(file);
  });
  dropzone.addEventListener("dragover", event => {
    event.preventDefault();
    dropzone.classList.add("is-over");
  });
  dropzone.addEventListener("dragleave", event => {
    if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove("is-over");
  });
  dropzone.addEventListener("drop", event => {
    event.preventDefault();
    dropzone.classList.remove("is-over");
    if (event.dataTransfer.files.length !== 1) {
      cancelRead();
      return failed("Drop one data file at a time.");
    }
    importFile(event.dataTransfer.files[0]);
  });
  byId("preview-paste").addEventListener("click", () => {
    cancelRead();
    const text = byId("paste-text").value;
    if (text.length > maxBytes || new Blob([text]).size > maxBytes) return failed("Paste up to 8 MiB at a time.");
    accept({ text, name: "Pasted data" });
  });
  byId("sample").addEventListener("click", () => {
    cancelRead();
    separator.value = "auto";
    accept({ text: sample, name: "sample-sales.csv" });
  });
  separator.addEventListener("change", () => {
    if (candidate && preview.getAttribute("aria-busy") !== "true") accept(candidate);
  });
  byId("previous").addEventListener("click", () => { page--; renderTable(); });
  byId("next").addEventListener("click", () => { page++; renderTable(); });
  byId("previous-cols").addEventListener("click", () => { columnPage--; renderTable(); });
  byId("next-cols").addEventListener("click", () => { columnPage++; renderTable(); });
  const preparation = TallyPreparation.create({ updatePreview, showRow });
  const explorer = TallyDatasetExplorer.create({ getDataset: () => active });
  const sales = TallySalesReport.create({
    getContext: () => ({ dataset: active, ...preparation.settings() }),
    openMapping: preparation.open,
    onExploreData: explorer.open,
    onSave: saveProject,
    showRow,
  });
  const refresh = TallyRefresh.create({
    snapshot: () => {
      const current = sales.currentProject();
      return current && { ...current, changes: preparation.appliedChanges() };
    },
    readFile,
    apply: (project, reviewed) => {
      const previous = projectDefinition(sales.currentProject());
      cancelRead();
      try { accept(project.source, false, project, reviewed); }
      catch (error) {
        const source = previous.source;
        accept(source, false, previous, TallyCSV.parse(source.text, { delimiter: source.delimiter }));
        throw error;
      }
    },
  });
  accept({ text: sample, name: "sample-sales.csv" }, false);
})();
