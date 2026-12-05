const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../csv.js");
const { suggest } = require("../mapping.js");
const { inspect, apply } = require("../cleaning.js");

test("auto-import distinguishes name punctuation from a separator next to quoted fields", () => {
  for (const separator of [";", "\t"]) {
    const header = ["Customer (last, first)", "Sales (USD)"];
    const rows = [["Doe, Jane", "12.30"], ["Smith, Alex", "45.00"]];
    // Exercise both outer edges of a quoted field independently.
    for (const quotedColumn of [0, 1]) {
      const records = rows.map(row => row.map((cell, col) => col === quotedColumn ? '"' + cell + '"' : cell));
      const input = [header, ...records].map(fields => fields.join(separator)).join("\r\n");
      const result = parse(input);
      assert.deepEqual(result, { headers: header, rows, issues: [], delimiter: separator });
      assert.equal(suggest(result.headers).amount, 1);
    }
  }
});

test("a dirty semicolon export retains row identity and unapplied edits from import through cleaning", () => {
  const input = '\uFEFFItem name;Refund (USD);Invoice #;Sales (USD);Sale date;Notes\r\n' +
    '"  Mug; ""bleu""  "; -1,234.00 ; 0007 ; 3,456.78 ;03/04/2024;" keep\r\nthis "\r\n' +
    '茶;;0007;0;2024/2/29;\r\n' +
    'Tote;;0009;12,50;31/04/2024\r\n' +
    '茶;;0007;0;2024/2/29;\r\n';
  const original = [
    ['  Mug; "bleu"  ', " -1,234.00 ", " 0007 ", " 3,456.78 ", "03/04/2024", " keep\r\nthis "],
    ["茶", "", "0007", "0", "2024/2/29", ""],
    ["Tote", "", "0009", "12,50", "31/04/2024", ""],
    ["茶", "", "0007", "0", "2024/2/29", ""],
  ];
  const parsed = parse(input);
  assert.equal(parsed.delimiter, ";");
  assert.deepEqual(parsed.rows, original);
  assert.equal(parsed.issues.length, 1);
  assert.match(parsed.issues[0].message, /1 row has fewer fields/);
  const mapping = suggest(parsed.headers);
  assert.deepEqual(mapping, { orderId: 2, date: 4, amount: 3, product: 0, refund: 1 });

  const review = inspect(parsed.rows, mapping, { dateOrder: "dmy" });
  assert.deepEqual(review.findings.map(({ row, col, relatedRow }) => [row, col, relatedRow]), [
    [2, 4, undefined], [2, 3, undefined], [3, null, 1],
  ]);
  const approved = review.changes.filter(change => change.col === mapping.amount || change.col === mapping.date);
  const preview = apply(parsed.rows, approved);
  assert.deepEqual(preview, [
    ['  Mug; "bleu"  ', " -1,234.00 ", " 0007 ", "3456.78", "2024-04-03", " keep\r\nthis "],
    ["茶", "", "0007", "0", "2024-02-29", ""],
    ["Tote", "", "0009", "12,50", "31/04/2024", ""],
    ["茶", "", "0007", "0", "2024-02-29", ""],
  ]);
  assert.deepEqual(parsed.rows, original);
  assert.deepEqual(apply(parsed.rows, []), original);
});
