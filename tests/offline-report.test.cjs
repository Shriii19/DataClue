const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { build } = require("../offline-report.js");
const { create } = require("../dashboard-data.js");

const mapping = { orderId: 0, date: 1, amount: 3, refund: 4 };
const allPanels = { kpis: true, trend: true, breakdown: true, records: true };

function exportRows(rows, settings = {}, changes = {}) {
  const dashboard = { panels: allPanels, start: "", end: "", requireDate: false, trendType: "line", breakdownType: "bar", ...settings };
  const context = {
    dataset: { name: "monthly.csv", headers: ["Order", "When", "Category", "Sales", "Refund", "Unused"], rows },
    groupCol: 2, mapping, refundMode: "subtract", currency: "USD", ...changes,
  };
  const report = create(rows, context.mapping, context).filter(dashboard);
  return build({ name: "Monthly sales", dashboard, context, report });
}

// Execute the two script blocks recovered from the downloaded file, with no
// application scripts or network available. Discover IDs from the exported markup.
function open(html) {
  const nodes = new Map();
  const doc = {
    createElement(tag) {
      return {
        tag, ownerDocument: doc, children: [], events: {}, attributes: {}, style: {},
        append(...children) { this.children.push(...children); },
        replaceChildren(...children) { this.children = children; },
        setAttribute(key, value) { this.attributes[key] = value; },
        addEventListener(key, handler) { this.events[key] = handler; },
        focus() { doc.focused = this; },
      };
    },
    createElementNS(namespace, tag) { return this.createElement(tag); },
    getElementById(id) { return nodes.get(id); },
  };
  const [json, script] = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi), match => match[1]);
  for (const match of html.matchAll(/<(\w+)([^>]*?\sid="([^"]+)"[^>]*?)>/g)) {
    const el = doc.createElement(match[1]);
    el.hidden = /\shidden\b/.test(match[2]);
    nodes.set(match[3], el);
  }
  nodes.get("report-data").textContent = json;
  vm.runInNewContext(script, { document: doc });
  return { get: id => nodes.get(id), data: JSON.parse(json), doc };
}

function findClass(root, name) {
  return [...(root.className === name ? [root] : []), ...root.children.flatMap(el => findClass(el, name))];
}

test("a generic offline report retains exact values, missing groups and only the requested columns", () => {
  const { parse } = require("../csv.js");
  const { summarize } = require("../dataset-analysis.js");
  const { build } = require("../dataset-html.js");
  const dataset = parse("Site,Depth,Notes\nR&D <East>,9007199254740993.125,private memo\nWest,,private memo\nNorth,0,ok\nNorth,unknown,ok");
  const summary = summarize(dataset, { groupCol: 0, valueCol: 1, operation: "mean" });
  const html = build({ name: "Depth study", groupLabel: "Site", metricLabel: "Average of Depth", type: "bar", summary, pieAllowed: false });
  assert.doesNotMatch(html, /private memo|R&D <East>|<script[^>]+src=|<link\b/i);
  const { get, data } = open(html);
  assert.equal(get("source").textContent, "Depth study");
  assert.equal(get("pie-choice").disabled, true);
  assert.match(get("coverage").textContent, /2 included rows.*1 missing value.*1 nonnumeric value/);
  assert.equal(get("omitted").hidden, false);
  assert.deepEqual(Object.fromEntries(data.rows.map(([group, , formatted]) => [group, formatted])), {
    "R&D <East>": "9007199254740993.125", North: "0", West: summary.format(null),
  });
  get("display").value = "table";
  get("display").events.change();
  assert.equal(get("omitted").hidden, true);
  assert.equal(findClass(get("chart"), "sc-table").length, 1);
  const table = findClass(get("chart"), "sc-table")[0];
  const tableCells = node => [node.textContent, ...node.children.flatMap(tableCells)];
  assert.ok(tableCells(table).includes("9007199254740993.125"));
  assert.ok(tableCells(table).includes("—"));
});

test("the portable report stores only contributing records and mapped fields, and preserves hostile text safely", () => {
  const value = '</ScRiPt><img src=x onerror="throw 1"><script>alert(1)</script>';
  const rows = [
    ["private-order", "2026-01-01", "Shop", "30", "", "private memo"],
    [value, "2026-01-02", "Shop", "-9007199254740993.01", "0.02", "private memo"],
    ["excluded-order", "2026-01-02", "Shop", "invalid", "", "private memo"],
    ["other-category", "2026-01-02", "Trade", "35", "", "private memo"],
  ];
  const html = exportRows(rows, { start: "2026-01-02", end: "2026-01-02", category: "Shop" });
  assert.doesNotMatch(html, /private-order|private memo|excluded-order|other-category|<img\b|<script[^>]+src=|<link\b/i);
  assert.equal((html.match(/<script\b/gi) || []).length, 2);
  assert.equal((html.match(/<\/script>/gi) || []).length, 2);
  const { data, get } = open(html);
  assert.deepEqual(data.columns, ["Order", "When", "Category", "Sales", "Refund"]);
  assert.deepEqual(data.records.map(record => record.row), [2]);
  assert.equal(data.records[0].cells[0], value);
  assert.equal(get("metrics").children[0].children[1].textContent, "USD -9,007,199,254,740,993.03");
  assert.equal(get("records-body").children[0].children[1].textContent, value);
  assert.equal(get("records-body").children[0].children.at(-1).textContent, "USD -9,007,199,254,740,993.03");
  assert.match(get("scope").textContent, /2026-01-02 through 2026-01-02.*Category · “Shop”.*1 included row.*1 matching row excluded/);
});

test("charts open the matching records offline and restore saved chart types and panel visibility", () => {
  const rows = [
    ["A", "2026-01-01", "", "10", ""],
    ["A", "2026-01-02", "(Blank)", "5", "1"],
    ["B", "2026-01-02", "", "2", ""],
  ];
  const { get, doc } = open(exportRows(rows, {
    panels: { ...allPanels, records: false }, trendType: "table", breakdownType: "pie",
  }));
  assert.equal(get("records").hidden, true);
  assert.equal(findClass(get("breakdown-plot"), "sc-disk").length, 1);
  assert.equal(findClass(get("trend-plot"), "sc-table").length, 1);
  findClass(get("breakdown-plot"), "sc-link").find(el => el.textContent === "(Blank) (missing)").events.click();
  assert.equal(get("records").hidden, false);
  assert.equal(doc.focused, get("records-title"));
  const rowNumbers = () => get("records-body").children.map(row => row.children[0].textContent);
  assert.deepEqual(rowNumbers(), ["1", "3"]);
  assert.match(get("records-summary").textContent, /2 included rows totaling USD 12.00/);
  findClass(get("trend-plot"), "sc-link").find(el => el.textContent === "2026-01-02").events.click();
  assert.deepEqual(rowNumbers(), ["2", "3"]);
  get("show-all").events.click();
  assert.deepEqual(rowNumbers(), ["1", "2", "3"]);
  get("metrics").children[2].events.click();
  assert.match(get("records-summary").textContent, /USD 16.00 ÷ 2 distinct orders = USD 8.00/);
  get("breakdown-type").value = "bar";
  get("breakdown-type").events.change();
  assert.equal(findClass(get("breakdown-plot"), "sc-bar").length, 2);
});

test("all eligible rows remain accessible through pagination and undated rows remain outside the trend", () => {
  const rows = Array.from({ length: 24 }, (_, i) => [String(i), i === 0 ? "" : "2026-03-01", "Test", "1.01", ""]);
  const { get } = open(exportRows(rows));
  assert.equal(get("records-body").children.length, 10);
  get("next").events.click();
  assert.equal(get("records-body").children[0].children[0].textContent, "11");
  get("next").events.click();
  assert.equal(get("records-body").children.length, 4);
  assert.equal(get("next").disabled, true);
  assert.equal(get("page-range").textContent, "Rows 21–24 of 24");
  get("previous").events.click();
  assert.equal(get("page-range").textContent, "Rows 11–20 of 24");
  findClass(get("trend-plot"), "sc-point")[0].events.click();
  assert.equal(get("records-body").children[0].children[0].textContent, "2");
  assert.equal(get("page-range").textContent, "Rows 1–10 of 23");
  assert.match(get("scope").textContent, /1 included row without a usable date omitted from the trend/);
});

test("empty filtered sets, blank category filters, unmapped dimensions and hidden panels stay readable", () => {
  const empty = open(exportRows([], { category: null, requireDate: true }));
  assert.match(empty.get("scope").textContent, /Dated rows only.*Missing value.*0 included rows/);
  assert.equal(empty.get("metrics").children[0].disabled, true);
  assert.equal(empty.get("next").disabled, true);
  const sparse = open(exportRows([["3"]], {}, { mapping: { amount: 0 }, groupCol: null }));
  assert.equal(sparse.get("metrics").children[1].disabled, true);
  assert.equal(sparse.get("trend-control").hidden, true);
  assert.equal(sparse.get("breakdown-control").hidden, true);
  const panels = { kpis: false, trend: false, records: false, breakdown: false };
  const hidden = open(exportRows([], { panels }));
  for (const name of Object.keys(panels)) assert.equal(hidden.get(name).hidden, true);
  assert.equal(hidden.get("empty-layout").hidden, false);
});
