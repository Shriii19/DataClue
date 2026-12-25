const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../csv.js");
const { build } = require("../tableau-export.js");

const unpack = require("./support/unpack-workbook.cjs");

test("Tableau archive embeds the filtered CSV with exact amounts, original row IDs and Unicode", () => {
  const files = unpack(build({
    filename: 'Export "A" & B.csv', groupLabel: "Type <of sale>", currency: "INR",
    rows: [
      { index: 8, date: "2026-08-08", group: 'Desk, "青"\nlinen', orderId: "0003", net: -1n },
      { index: 19, date: null, group: null, orderId: null, net: 112345678901234567890n },
      { index: 20, date: null, group: "(Blank)", orderId: "0", net: 0n },
    ],
  }));
  assert.deepEqual(Object.keys(files), ["Sales.twb", "Data/sales.csv"]);
  const csv = parse(files["Data/sales.csv"], { delimiter: "," });
  assert.deepEqual(csv.headers, ["SourceRow", "SaleDate", "SalesGroup", "OrderID", "NetSales"]);
  assert.deepEqual(csv.rows, [
    ["9", "2026-08-08", 'Desk, "青"\nlinen', "0003", "-0.01"],
    ["20", "", "", "", "1123456789012345678.90"],
    ["21", "", "(Blank)", "0", "0.00"],
  ]);
  const xml = files["Sales.twb"];
  assert.match(xml, /caption="Export &quot;A&quot; &amp; B\.csv"/);
  assert.match(xml, /caption="Group by Type &lt;of sale&gt;"/);
  assert.match(xml, /caption="Net sales \(INR\)"/);
  const [, directory, filename] = xml.match(/class="textscan" directory="([^"]+)" filename="([^"]+)"/);
  assert.ok(files[directory + "/" + filename]);
  for (const name of ["Sales by group", "Total net sales"]) {
    assert.ok(xml.includes('<worksheet name="' + name + '">'));
    assert.ok(xml.match(new RegExp('<zone [^>]*name="' + name + '"')));
  }
  assert.match(xml, /<dashboard name="Sales dashboard">/);
});

test("an empty Tableau export retains the sheet definitions and a header-only data source", () => {
  const files = unpack(build({ rows: [], filename: "\u0001Report", groupLabel: "A\uD800B" }));
  assert.equal(files["Data/sales.csv"], "SourceRow,SaleDate,SalesGroup,OrderID,NetSales\r\n");
  assert.ok(files["Sales.twb"].includes('caption="�Report"'));
  assert.ok(files["Sales.twb"].includes('caption="Group by A�B"'));
  assert.match(files["Sales.twb"], /<ManifestByVersion\/>/);
  assert.match(files["Sales.twb"], /type="table".*role="measure"/);
});

test("Tableau captions retain tabs and line breaks after XML attribute normalization", () => {
  const files = unpack(build({ rows: [], filename: "May\tSales.csv", groupLabel: "City\r\nRegion & Area" }));
  assert.ok(files["Sales.twb"].includes('caption="May&#9;Sales.csv"'));
  assert.ok(files["Sales.twb"].includes('caption="Group by City&#13;&#10;Region &amp; Area"'));
});
