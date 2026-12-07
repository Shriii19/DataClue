const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../csv.js");
const { csv } = require("../downloads.js");
const { profile, summarize } = require("../dataset-analysis.js");

function displayed(report) {
  return report.series.map(({ label, net, count }) => [label, report.format(net), count]);
}

test("survey response counts include duplicate, missing and literal blank answers", () => {
  const data = parse("Participant,Answer\n001,Yes\n002,Yes\n002,Yes\n003,\n004,(Blank)\n005,No\n006,   ");
  const info = profile(data);
  assert.equal(info.rowCount, 7);
  assert.deepEqual(info.columns[0], { index: 0, label: "Participant", numericCount: 7, missingCount: 0, invalidCount: 0, identifierLike: true });
  assert.equal(info.columns[1].missingCount, 2);
  const report = summarize(data, { groupCol: 1 });
  assert.deepEqual(displayed(report), [["Yes", "3", 3], ["(Blank) (missing)", "2", 2], ["(Blank)", "1", 1], ["No", "1", 1]]);
  assert.deepEqual([report.includedCount, report.missingCount, report.invalidCount], [7, 0, 0]);
  assert.equal(report.series[1].key, null);
});

test("inventory totals preserve exact decimal quantities, large integers and row eligibility", () => {
  const data = parse("Warehouse;SKU;Quantity\nNorth;01;9007199254740993.125\nSouth;22; -2.4E-3 \nNorth;33;+.875\nSouth;44;-5.\nEmpty;55;\nInvalid;66;12 units");
  const before = JSON.stringify(data);
  const { columns } = profile(data);
  assert.equal(columns[1].identifierLike, true);
  assert.deepEqual([columns[2].numericCount, columns[2].missingCount, columns[2].invalidCount], [4, 1, 1]);
  const report = summarize(data, { groupCol: 0, valueCol: 2, operation: "sum" });
  assert.deepEqual(displayed(report), [
    ["North", "9007199254740994", 2], ["South", "-5.0024", 2], ["Empty", "", 0], ["Invalid", "", 0],
  ]);
  assert.equal(report.series[2].net, null);
  assert.deepEqual([report.includedCount, report.missingCount, report.invalidCount], [4, 1, 1]);
  assert.equal(JSON.stringify(data), before);
});

test("student groups compare scores on the same scale, with zero distinct from no measurement", () => {
  const data = parse("Class,Score\nMath,1\nMath,0\nMath,0\nArt,-4.5\nArt,2.5\nPE,0\nMusic,absent");
  const result = operation => summarize(data, { groupCol: 0, valueCol: 1, operation });
  assert.deepEqual(displayed(result("min")), [["Math", "0", 3], ["Art", "-4.5", 2], ["PE", "0", 1], ["Music", "", 0]]);
  assert.deepEqual(displayed(result("max")), [["Math", "1", 3], ["Art", "2.5", 2], ["PE", "0", 1], ["Music", "", 0]]);
  assert.deepEqual(displayed(result("mean")), [["Math", "0.333333", 3], ["Art", "-1", 2], ["PE", "0", 1], ["Music", "", 0]]);
  const combined = summarize(data, { valueCol: 1, operation: "sum" });
  assert.deepEqual(displayed(combined), [["All rows", "-1", 6]]);
});

test("scientific data retains tiny measurements, handles exponent bounds and rejects ambiguous units", () => {
  const data = parse("Reading\n1e-8\n0\n1e999999999\nNaN\nInfinity\n3km\n0x10");
  const report = summarize(data, { valueCol: 0, operation: "mean" });
  assert.deepEqual(displayed(report), [["All rows", "0.000000005", 2]]);
  assert.equal(report.invalidCount, 5);
  assert.equal(report.missingCount, 0);
});

test("summary CSV re-imports ordinary numbers and scientific boundary values exactly", () => {
  const examples = [
    ["+.25", "0.25"], ["-3.", "-3"], ["001.2300", "1.23"], ["+5E+2", "500"],
    ["-0.00", "0"], ["9007199254740993", "9007199254740993"],
  ];
  for (const exponent of [128, 308]) {
    for (const sign of ["", "-"]) {
      examples.push([sign + "1e" + exponent, sign + "1" + "0".repeat(exponent)]);
      examples.push([sign + "1e-" + exponent, sign + "0." + "0".repeat(exponent - 1) + "1"]);
    }
  }
  const headers = ["Input", "Value"];
  const options = { groupCol: 0, valueCol: 1, operation: "sum" };
  const initial = summarize(parse(csv(headers, examples.map(([input]) => [input, input]))), options);
  const exported = initial.series.map(({ label, net }) => [label, initial.format(net)]);
  assert.deepEqual(exported, examples);
  const reloaded = parse(csv(headers, exported));
  assert.equal(profile(reloaded).columns[1].numericCount, examples.length);
  assert.deepEqual(displayed(summarize(reloaded, options)), displayed(initial));
});

test("wide mixed-scale sums and tiny means retain their exported digits on re-import", () => {
  const largeDigits = "9".repeat(124);
  const tinyDigits = "9".repeat(122);
  const examples = [
    { operation: "sum", values: [largeDigits + "e308", "." + tinyDigits + "e-308"],
      expected: largeDigits + "0".repeat(308) + "." + "0".repeat(308) + tinyDigits },
    { operation: "mean", values: ["-1e-308", "0"], expected: "-0." + "0".repeat(308) + "5" },
  ];
  for (const { operation, values, expected } of examples) {
    const result = summarize(parse(csv(["Reading"], values.map(value => [value]))), { valueCol: 0, operation });
    assert.equal(result.includedCount, values.length);
    const exported = result.format(result.series[0].net);
    assert.equal(exported, expected);
    const restored = summarize(parse(csv(["Reading"], [[exported]])), { valueCol: 0, operation: "sum" });
    assert.deepEqual(displayed(restored), [["All rows", expected, 1]]);
  }
});

test("numeric parsing bounds plain tokens and scientific expansion", () => {
  const data = parse(csv(["Reading"], [["3".repeat(1025)], ["1e309"], ["1e-309"], ["7".repeat(128) + "e2"]]));
  const result = summarize(data, { valueCol: 0, operation: "sum" });
  assert.equal(profile(data).columns[0].invalidCount, 4);
  assert.deepEqual([result.includedCount, result.invalidCount], [0, 4]);
});

test("empty and header-only datasets have explicit count and numeric results", () => {
  const data = { headers: ["Score"], rows: [] };
  assert.deepEqual(displayed(summarize(data)), [["All rows", "0", 0]]);
  assert.deepEqual(displayed(summarize(data, { valueCol: 0, operation: "max" })), [["All rows", "", 0]]);
  assert.deepEqual(summarize(data, { groupCol: 0 }).series, []);
  assert.throws(() => summarize(data, { operation: "mean", valueCol: 1 }), RangeError);
  assert.throws(() => summarize(data, { groupCol: -1 }), RangeError);
  assert.throws(() => summarize(data, { operation: "unknown" }), RangeError);
});
