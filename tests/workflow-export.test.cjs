const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const projects = require("../projects.js");
const { parse } = require("../csv.js");
const { suggest } = require("../mapping.js");
const cleaning = require("../cleaning.js");
const dashboard = require("../dashboard-data.js");
const downloads = require("../downloads.js");
const tableau = require("../tableau-export.js");
const unpack = require("./support/unpack-workbook.cjs");

const source = {
  name: "March & returns.csv",
  delimiter: ";",
  text: [
    "Order ID;Date;Net sales (EUR);Refund (EUR);Product;Notes",
    '0007;02/03/2026;9,007,199,254,740,993.20;-.01; Maison ;"café; bleu"',
    "0007;2026-03-03;-1.21;;Maison;return",
    "0008;2026-03-03;unknown;;Maison;amount missing",
    "0009;2026-03-04;3.50;3.50;;fully refunded",
    "0010;;1.00;;Maison;no date",
    "0011;2026-03-02;1;;(Blank);literal category name",
  ].join("\r\n"),
};

function roundTrip(t, filters) {
  const parsed = parse(source.text, { delimiter: source.delimiter });
  const mapping = suggest(parsed.headers);
  const settings = {
    name: "March sales", source, mapping, dateOrder: "dmy", refundMode: "subtract",
    groupCol: mapping.product, period: "7",
    dashboard: {
      start: "2026-03-02", end: "2026-03-04", requireDate: false, ...filters,
      panels: { kpis: true, trend: false, breakdown: true, records: true },
      trendType: "table", breakdownType: "pie",
    },
  };
  // Approve the amount and category edits, leaving the imported date spelling intact.
  settings.changes = cleaning.inspect(parsed.rows, mapping, settings).changes.filter(change => change.col !== mapping.date);
  assert.equal(settings.changes.length, 2);
  const dir = mkdtempSync(join(tmpdir(), "dataclue-project-"));
  const file = join(dir, "March.dataclue.json");
  t.after(() => {
    rmSync(file, { force: true });
    rmdirSync(dir);
  });
  writeFileSync(file, projects.encode(settings));

  const restored = projects.decode(readFileSync(file, "utf8"));
  assert.deepEqual(restored.dashboard, settings.dashboard);
  const dataset = parse(restored.source.text, { delimiter: restored.source.delimiter });
  dataset.rows = cleaning.apply(dataset.rows, restored.changes);
  const report = dashboard.create(dataset.rows, restored.mapping, restored).filter(restored.dashboard);
  const csv = parse(downloads.filteredCSV(dataset, report.entries, "EUR"), { delimiter: "," });
  const files = unpack(tableau.build({
    filename: restored.source.name, rows: report.entries, currency: "EUR", groupLabel: dataset.headers[restored.groupCol],
  }));
  const packed = parse(files["Data/sales.csv"], { delimiter: "," });
  return { dataset, report, csv, packed };
}

test("a reopened project reconciles approved edits, refunds and exact large amounts in both exports", t => {
  const { dataset, report, csv, packed } = roundTrip(t, { category: "Maison" });
  assert.deepEqual(report.current, { net: 900719925474099198n, orders: 1, aov: 900719925474099198n, rowCount: 2 });
  assert.equal(report.excludedCount, 1);
  assert.deepEqual(csv.rows.map(row => [row[0], row[1], row[2], row.at(-1)]), [
    ["1", "0007", "02/03/2026", "9007199254740993.19"],
    ["2", "0007", "2026-03-03", "-1.21"],
  ]);
  assert.deepEqual(packed.rows, [
    ["1", "2026-03-02", "Maison", "0007", "9007199254740993.19"],
    ["2", "2026-03-03", "Maison", "0007", "-1.21"],
  ]);
  const full = parse(downloads.csv(dataset.headers, dataset.rows), { delimiter: "," });
  assert.equal(full.rows.length, 6);
  assert.equal(full.rows[0][2], "9007199254740993.20");
  assert.equal(full.rows[0][5], "café; bleu");
  assert.equal(full.rows[2][2], "unknown");
});

test("saved filters distinguish a zero-net sale in a blank group from a query with no matches", t => {
  const zero = roundTrip(t, { category: null });
  assert.deepEqual(zero.report.current, { net: 0n, orders: 1, aov: 0n, rowCount: 1 });
  assert.equal(zero.csv.rows.length, 1);
  assert.deepEqual([zero.csv.rows[0][0], zero.csv.rows[0].at(-1)], ["4", "0.00"]);
  assert.deepEqual(zero.packed.rows, [["4", "2026-03-04", "", "0009", "0.00"]]);

  const empty = roundTrip(t, { category: null, start: "2026-04-01", end: "2026-04-02" });
  assert.deepEqual(empty.report.current, { net: null, orders: null, aov: null, rowCount: 0 });
  assert.deepEqual(empty.csv.rows, []);
  assert.deepEqual(empty.packed.rows, []);
  assert.deepEqual(empty.csv.headers, zero.csv.headers);
  assert.deepEqual(empty.packed.headers, zero.packed.headers);
});

test("saving a range ending in an extended year retains in-range sales and rejects reversed dates", t => {
  const saved = roundTrip(t, { category: "Maison", start: "2026-03-03", end: "10000-01-01" });
  assert.equal(saved.report.current.net, -121n);
  assert.deepEqual(saved.packed.rows, [["2", "2026-03-03", "Maison", "0007", "-1.21"]]);
  assert.throws(() => roundTrip(t, { start: "10000-01-01", end: "9999-12-31" }), /end date/);
});
