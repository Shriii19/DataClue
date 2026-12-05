const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../csv.js");

test("distinguishes empty TSV cells from a file containing only blank lines", () => {
  for (const delimiter of ["auto", "\t"]) {
    const result = parse("\t\r\n\t\r\n \t ", { delimiter });
    assert.equal(result.delimiter, "\t");
    assert.deepEqual(result.headers, ["Column 1", "Column 2"]);
    assert.deepEqual(result.rows, [["", ""], [" ", " "]]);
    assert.equal(result.issues.some(issue => issue.severity === "error"), false);
    assert.equal(parse("\r\n \r\n", { delimiter }).issues[0].severity, "error");
  }
});

test("reads the retail export used for file-picker verification", () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const result = parse(readFileSync(join(__dirname, "retail-export.csv"), "utf8"));
  assert.deepEqual(result.rows, [["007", "Linen apron", "55,25"], ["008", "Mug; blue", "39,50"]]);
  assert.deepEqual(result.issues, []);
});

test("imports BOM, CRLF, embedded commas, escaped quotes and exact text", () => {
  const result = parse('\uFEFFOrder ID,Comment,Amount\r\n00032,"He said ""yes"", today",001.70\r\n00033, ,0\r\n');
  assert.deepEqual(result, {
    headers: ["Order ID", "Comment", "Amount"],
    rows: [["00032", 'He said "yes", today', "001.70"], ["00033", " ", "0"]],
    issues: [],
    delimiter: ","
  });
});

test("retains multiline cells, trailing empty cells, quoted empty records, and meaningful spaces", () => {
  const result = parse('A,B\n\n"first\r\n\r\nsecond",\r\n,,\r\n"",\r\n , \r\n');
  assert.deepEqual(result.rows, [["first\r\n\r\nsecond", "", ""], ["", "", ""], ["", "", ""], [" ", " ", ""]]);
  assert.deepEqual(parse('A\n\n""\n\n').rows, [[""]]);
});

test("auto-detects tabs and semicolons, including European decimal commas", () => {
  assert.equal(parse('Name\tNotes\nA\t"1,2;3"').delimiter, "\t");
  const result = parse("Product;Net sales\rBag;12,40\rShoe;122,90");
  assert.equal(result.delimiter, ";");
  assert.deepEqual(result.rows, [["Bag", "12,40"], ["Shoe", "122,90"]]);
  assert.equal(parse('Name;Details\n"A, B";"x\ny"').delimiter, ";");
  assert.equal(parse("Last name, first name;Sales\nAlex;3\nSam;4").delimiter, ";");
});

test("honors a chosen delimiter and supports a one-column file", () => {
  assert.deepEqual(parse("First, middle;Last\nA, B;C", { delimiter: ";" }).headers, ["First, middle", "Last"]);
  assert.deepEqual(parse("Name\nJo\nSam", { delimiter: "auto" }).rows, [["Jo"], ["Sam"]]);
  assert.deepEqual(parse("Header\nvalue;extra").headers, ["Header", "Extra column 1"]);
  assert.equal(parse("one|two", { delimiter: "|" }).issues[0].severity, "error");
});

test("reports missing and extra fields separately without losing any value", () => {
  const result = parse("X,Y\n1\n2,3,4,5\n6,7");
  assert.deepEqual(result.headers, ["X", "Y", "Extra column 1", "Extra column 2"]);
  assert.deepEqual(result.rows, [["1", "", "", ""], ["2", "3", "4", "5"], ["6", "7", "", ""]]);
  assert.deepEqual(result.issues.map(issue => issue.severity), ["warning", "warning"]);
  assert.match(result.issues[0].message, /1 row has fewer/);
  assert.match(result.issues[1].message, /1 row has more/);
});

test("warns about blanks, repeated headers and header-only imports", () => {
  const result = parse("Order ID,,Order ID\n");
  assert.deepEqual(result.headers, ["Order ID", "Column 2", "Order ID"]);
  assert.deepEqual(result.rows, []);
  assert.equal(result.issues.length, 3);
  assert.ok(result.issues.every(issue => issue.severity === "warning"));
});

test("rejects empty input and malformed quotes without partial results", () => {
  for (const text of ["", "\uFEFF\r\n", null, 'a,b\n1,"unfinished', 'a,b\r\n1,a"b', 'a,b\n1,"ab"c']) {
    const result = parse(text);
    assert.equal(result.issues[0].severity, "error");
    assert.deepEqual(result.headers, []);
    assert.deepEqual(result.rows, []);
  }
  assert.match(parse('a,b\r\n1,"two\nlines"oops').issues[0].message, /line 3/);
});

test("bounds rectangular padding for an excessively wide irregular file", () => {
  const result = parse("Name,Value\n" + "x\n".repeat(1_000) + ",".repeat(1_000));
  assert.equal(result.issues[0].severity, "error");
  assert.deepEqual(result.rows, []);
});
