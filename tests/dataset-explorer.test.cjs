const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const analysis = require("../dataset-analysis.js");
const downloads = require("../downloads.js");

const markup = fs.readFileSync(require.resolve("../index.html"), "utf8");
const controller = fs.readFileSync(require.resolve("../dataset-explorer.js"), "utf8");

// Exercise the controller against the IDs and calculation choices in the page.
// Capture data at the chart and download boundaries, both tested independently.
function app(source) {
  const nodes = new Map();
  const records = {};
  const doc = {
    getElementById: id => nodes.get(id),
    createElement: tag => ({
      tag, children: [], events: {},
      set id(id) { nodes.set(id, this); },
      setAttribute() {},
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      get options() { return this.children; },
      querySelector(selector) { return this.options.find(option => selector.includes('"' + option.value + '"')); },
      addEventListener(event, fn) { this.events[event] = fn; },
      focus() { doc.focused = this; },
    }),
  };
  for (const match of markup.matchAll(/<(\w+)\b([^>]*?\sid="([^"]+)"[^>]*)>/g)) {
    const el = doc.createElement(match[1]);
    el.id = match[3];
    el.hidden = /\shidden\b/.test(match[2]);
    if (el.tag === "select") {
      const choices = markup.slice(match.index + match[0].length).split("</select>")[0];
      for (const option of choices.matchAll(/<option value="([^"]*)">/g)) el.append({ value: option[1] });
    }
  }
  const context = {
    document: doc, TallyDatasetAnalysis: analysis,
    TallyDownloads: { ...downloads, download(name, content) { records.download = { name, content }; } },
    TallyDatasetHTML: { build(args) { records.report = args; return "report"; } },
    TallySalesCharts: { draw(_, series, settings) { records.chart = { series, settings }; } },
  };
  vm.runInNewContext(controller, context);
  const explorer = context.TallyDatasetExplorer.create({ getDataset: () => source });
  const node = id => nodes.get("dataset-" + id);
  function change(id, value) { const el = node(id); el.value = value; el.events.change(); }
  return { explorer, records, node, change, replace(next) { explorer.sourceChanged(); source = next; } };
}

test("the explorer uses the selected duplicate column, exports groups without numbers and resets replaced rows", () => {
  const source = { name: "grades.csv", headers: ["Class", "Score", "Score"], rows: [
    ["A", "0", "2"], ["A", "0", "8"], ["B", "1", "missing"], ["B", "9", ""],
  ] };
  const { explorer, records, node, change, replace } = app(source);
  explorer.open();
  change("group", "0");
  change("operation", "sum");
  change("value", "2");
  assert.equal(node("summary-title").textContent, "Sum of 3 · Score by Class");
  assert.match(node("status").textContent, /2 rows included.*1 blank value and 1 nonnumeric value.*1 group/);
  assert.deepEqual(records.chart.series.map(item => item.label), ["A"]);
  change("display", "table");
  assert.deepEqual(records.chart.series.map(item => records.chart.settings.formatMoney(item.net)), ["10", "No numeric values"]);
  node("export").events.click();
  assert.equal(records.download.name, "grades-summary.csv");
  assert.match(records.download.content, /A,10,2\r\nB,"",0\r\n$/);
  change("operation", "mean");
  node("html").events.click();
  assert.equal(records.report.pieAllowed, false);
  assert.equal(records.report.groupLabel, "Class");
  assert.equal(records.report.summary.series.length, 2);
  node("back").events.click();
  explorer.open();
  assert.equal(node("value").value, "2");
  source.rows = [["A", "2", "5"]];
  node("back").events.click();
  explorer.open();
  assert.equal(node("operation").value, "count");
  assert.equal(records.chart.series[0].net, 1n);
  replace({ name: "responses.tsv", headers: ["Feedback"], rows: [["Fine"], ["Fine"]] });
  assert.equal(node("view").hidden, true);
  explorer.open();
  assert.equal(node("operation").options.find(item => item.value === "sum").disabled, true);
  assert.equal(records.chart.series[0].net, 2n);
});

test("wide datasets can group a late duplicate header and identifier-only measures require explicit selection", () => {
  const source = {
    name: "codes.csv", headers: [...Array(120).fill("Category"), "User ID"],
    rows: [[...Array(120).fill("Blue"), "001"], [...Array(119).fill("Blue"), "Green", "002"]],
  };
  const { explorer, records, node, change } = app(source);
  explorer.open();
  assert.ok(node("group").options.length <= 102);
  const search = node("group-field").children.find(el => el.type === "search");
  search.value = "120";
  search.events.input();
  assert.equal(node("group").options[1].textContent, "120 · Category");
  change("group", "119");
  assert.deepEqual(records.chart.series.map(item => item.label), ["Blue", "Green"]);
  change("operation", "sum");
  assert.equal(node("export").disabled, true);
  assert.equal(node("html").disabled, true);
  change("value", "120");
  assert.equal(node("export").disabled, false);
  assert.deepEqual(records.chart.series.map(item => item.net), [1n, 2n]);
});
