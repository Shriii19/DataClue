(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const pageSize = 6;
  const number = new Intl.NumberFormat();
  const quantity = (count, singular, plural) => number.format(count) + " " + (count === 1 ? singular : plural);

  function create({ updatePreview, showRow }) {
    let source;
    let mapper;
    let initialMapping;
    let review;
    let findingRows;
    let selected;
    let selectedCount = 0;
    let changesPage = 0;
    let findingsPage = 0;
    let applied = false;

    const intro = byId("import-view");
    const workspace = byId("preparation-view");
    const dateOrder = byId("date-order");
    const selectAll = byId("select-all");
    const apply = byId("apply-cleaning");
    const undo = byId("undo-cleaning");
    const examine = byId("review-cleaning");
    const results = byId("review-results");

    function announce(text) {
      byId("review-status").textContent = text;
    }

    function clearReview() {
      review = null;
      findingRows = null;
      selected = null;
      selectedCount = 0;
      changesPage = 0;
      findingsPage = 0;
      results.hidden = true;
      byId("change-list").replaceChildren();
      byId("finding-list").replaceChildren();
      undo.hidden = true;
      apply.disabled = true;
    }

    function settingsChanged() {
      if (review) announce("Settings changed. Review the cleaning suggestions again.");
      clearReview();
    }

    function mountMapper() {
      mapper = TallyMapping.mount(byId("mapping-fields"), source.headers, source.rows, settingsChanged, initialMapping);
    }

    function setSource(dataset, project) {
      source = dataset;
      mapper = null;
      initialMapping = project?.mapping;
      applied = false;
      examine.disabled = false;
      examine.hidden = false;
      byId("view-cleaned").hidden = true;
      dateOrder.disabled = false;
      dateOrder.value = project?.dateOrder || "auto";
      byId("mapping-fields").replaceChildren();
      byId("prep-source").textContent = dataset.name;
      clearReview();
      announce("");
      if (project?.changes.length) {
        mountMapper();
        const width = source.headers.length;
        const approved = new Set(project.changes.map(change => change.row * width + change.col));
        prepareReview();
        selected = Uint8Array.from(review.changes, change => approved.has(change.row * width + change.col));
        selectedCount = approved.size;
        applySelected();
        renderReview();
        announce("Restored the approved cleaning changes from your project.");
      } else if (!workspace.hidden) {
        mountMapper();
        announce("Source updated. Check the column mapping for " + dataset.name + ".");
      }
    }

    function open() {
      if (!mapper) mountMapper();
      intro.hidden = true;
      workspace.hidden = false;
      document.title = "DataClue · Map and clean";
      byId("preparation-title").focus();
    }

    function back(rowIndex, columnIndex) {
      workspace.hidden = true;
      intro.hidden = false;
      document.title = "DataClue · Data import";
      if (Number.isInteger(rowIndex)) showRow(rowIndex, columnIndex);
      else byId("open-preparation").focus();
    }

    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function syncApproval() {
      selectAll.checked = review.changes.length > 0 && selectedCount === review.changes.length;
      selectAll.indeterminate = selectedCount > 0 && selectedCount < review.changes.length;
      selectAll.disabled = applied || review.changes.length === 0;
      apply.disabled = applied || selectedCount === 0;
      apply.hidden = applied;
      undo.hidden = !applied;
      apply.textContent = selectedCount ? "Apply " + quantity(selectedCount, "change", "changes") : "Apply selected changes";
    }

    function renderPage(items, page, prefix, renderItem) {
      const start = page * pageSize;
      const end = Math.min(items.length, start + pageSize);
      const list = byId(prefix === "changes" ? "change-list" : "finding-list");
      const fragment = document.createDocumentFragment();
      for (let i = start; i < end; i++) fragment.append(renderItem(items[i], i));
      list.replaceChildren(fragment);
      byId(prefix + "-prev").disabled = page === 0;
      byId(prefix + "-next").disabled = end >= items.length;
      const multiplePages = items.length > pageSize;
      byId(prefix + "-prev").hidden = !multiplePages;
      byId(prefix + "-next").hidden = !multiplePages;
      const range = byId(prefix + "-range");
      range.textContent = multiplePages ? number.format(start + 1) + "–" + number.format(end) + " of " + number.format(items.length) : "";
    }

    function renderChanges() {
      renderPage(review.changes, changesPage, "changes", (change, index) => {
        const item = element("li");
        const label = element("label", "change-item");
        const checkbox = element("input");
        checkbox.type = "checkbox";
        checkbox.checked = selected[index] === 1;
        checkbox.disabled = applied;
        checkbox.addEventListener("change", () => {
          selected[index] = checkbox.checked ? 1 : 0;
          selectedCount += checkbox.checked ? 1 : -1;
          syncApproval();
        });
        const body = element("span", "change-content");
        const location = "Row " + number.format(change.row + 1) + " · " + source.headers[change.col] + " (column " + (change.col + 1) + ")";
        const values = element("span", "value-pair");
        const before = element("span", "before-value");
        const after = element("span", "after-value");
        before.append(element("span", "value-label", "Original"), element("code", "", JSON.stringify(change.before)));
        after.append(element("span", "value-label", "Proposed"), element("code", "", JSON.stringify(change.after)));
        values.append(before, after);
        body.append(element("strong", "change-location", location), element("span", "change-reason", change.reason), values);
        label.append(checkbox, body);
        item.append(label);
        return item;
      });
      syncApproval();
    }

    function rowButton(row, col) {
      const button = element("button", "btn btn-plain", "View row " + number.format(row + 1));
      button.type = "button";
      button.addEventListener("click", () => back(row, col));
      return button;
    }

    function renderFindings() {
      renderPage(review.findings, findingsPage, "findings", finding => {
        const item = element("li", "finding-item");
        const col = finding.col;
        const location = Number.isInteger(col) ? source.headers[col] + " (column " + (col + 1) + ")" : "Entire row";
        item.append(element("strong", "change-location", location), element("span", "change-reason", finding.message));
        if (Number.isInteger(col)) {
          item.append(element("code", "finding-value", JSON.stringify(findingRows[finding.row][col])));
        }
        const links = element("span", "finding-links");
        links.append(rowButton(finding.row, col));
        if (Number.isInteger(finding.relatedRow)) links.append(rowButton(finding.relatedRow, col));
        item.append(links);
        return item;
      });
    }

    function renderReview() {
      results.hidden = false;
      byId("change-count").textContent = quantity(review.changes.length, "suggested change", "suggested changes");
      byId("finding-count").textContent = quantity(review.findings.length, "item to check", "items to check");
      renderChanges();
      renderFindings();
    }

    function refreshFindings(rows) {
      findingRows = rows;
      review.findings = TallyCleaning.inspect(rows, mapper.read(), { dateOrder: dateOrder.value }).findings;
      findingsPage = 0;
      byId("finding-count").textContent = quantity(review.findings.length, "item to check", "items to check");
      renderFindings();
    }

    function setApplied(value) {
      applied = value;
      mapper.setLocked(value);
      dateOrder.disabled = value;
      examine.disabled = value;
      examine.hidden = value;
      byId("view-cleaned").hidden = !value;
    }

    function prepareReview() {
      const mapping = mapper.read();
      review = TallyCleaning.inspect(source.rows, mapping, { dateOrder: dateOrder.value });
      findingRows = source.rows;
      selected = new Uint8Array(review.changes.length);
      selectedCount = 0;
      changesPage = 0;
      findingsPage = 0;
    }

    examine.addEventListener("click", () => {
      prepareReview();
      renderReview();
      if (!source.rows.length) announce("Mapping reviewed. This source has a header and no data rows.");
      else if (!Object.values(mapper.read()).some(Number.isInteger)) announce("Checked for duplicate rows. Map a column to also check its values.");
      else if (!review.changes.length && !review.findings.length) announce("Review complete. The mapped values passed these cleaning checks.");
      else if (review.changes.length) announce("Review complete. Choose the changes to apply.");
      else announce("Review complete. Inspect the flagged rows below.");
      results.scrollIntoView({ block: "start" });
    });
    selectAll.addEventListener("change", () => {
      selected.fill(selectAll.checked ? 1 : 0);
      selectedCount = selectAll.checked ? review.changes.length : 0;
      renderChanges();
    });
    function applySelected() {
      const chosen = review.changes.filter((_, index) => selected[index]);
      const cleanedRows = TallyCleaning.apply(source.rows, chosen);
      updatePreview(cleanedRows, true);
      setApplied(true);
      refreshFindings(cleanedRows);
    }
    apply.addEventListener("click", () => {
      if (!selectedCount || applied) return;
      applySelected();
      renderChanges();
      announce("Applied " + quantity(selectedCount, "change", "changes") + " to the data preview. Undo to restore the original values or revise your selection.");
      byId("view-cleaned").focus();
    });
    undo.addEventListener("click", () => {
      updatePreview(source.rows, false);
      setApplied(false);
      refreshFindings(source.rows);
      renderChanges();
      announce("Changes undone. The data preview shows the original values.");
      apply.focus();
    });
    byId("open-preparation").addEventListener("click", open);
    byId("back-import").addEventListener("click", () => back());
    byId("view-cleaned").addEventListener("click", () => {
      back();
      byId("preview-title").tabIndex = -1;
      byId("preview-title").focus();
    });
    dateOrder.addEventListener("change", settingsChanged);
    byId("changes-prev").addEventListener("click", () => { changesPage--; renderChanges(); });
    byId("changes-next").addEventListener("click", () => { changesPage++; renderChanges(); });
    byId("findings-prev").addEventListener("click", () => { findingsPage--; renderFindings(); });
    byId("findings-next").addEventListener("click", () => { findingsPage++; renderFindings(); });
    function settings() {
      const mapping = mapper ? mapper.read() : initialMapping || TallyMapping.suggest(source.headers);
      return { mapping, dateOrder: dateOrder.value };
    }
    function appliedChanges() {
      return applied ? review.changes.filter((_, i) => selected[i]) : [];
    }
    return { setSource, open, settings, appliedChanges };
  }

  globalThis.TallyPreparation = { create };
})();
