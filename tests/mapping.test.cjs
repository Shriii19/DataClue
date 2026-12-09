const test = require("node:test");
const assert = require("node:assert/strict");
const { suggest } = require("../mapping.js");

test("maps the sample's order, date, product and sales headers by column position", () => {
  assert.deepEqual(suggest(["Order ID", "Date", "Product", "Units", "Net sales (INR)"]), {
    orderId: 0, date: 1, amount: 4, product: 2, refund: null,
  });
});

test("normalizes header spelling, whitespace, and explicit currency labels", () => {
  assert.deepEqual(suggest(["  order_id  ", "saleDate", "item-name", "sales_amount", "Refund Amount (GBP)"]), {
    orderId: 0, date: 1, amount: 3, product: 2, refund: 4,
  });
  assert.equal(suggest(["Order #"]).orderId, 0);
});

test("recognizes the same monetary currency labels as sales analysis while preserving ambiguous choices", () => {
  for (const header of ["USD Sales", "INR Net Sales", "Sales (CHF)", "salesAmountAED", "Net [USD] sales"]) {
    assert.equal(suggest([header]).amount, 0, header);
  }
  assert.equal(suggest(["USDRefundAmount"]).refund, 0);
  assert.equal(suggest(["USD Sales", "Sales EUR"]).amount, null);
  assert.equal(suggest(["Date (EUR)"]).date, null);
  assert.equal(suggest(["Revenue XYZ"]).amount, null);
  assert.equal(suggest(["Sales in units (CHF)"]).amount, null);
});

test("leaves duplicated or competing matches for the user to choose", () => {
  assert.deepEqual(suggest(["Order ID", "Order ID", "order-id", "Revenue", "Net sales", "Order date", "Product"]), {
    orderId: null, date: 5, amount: null, product: 6, refund: null,
  });
});

test("skips unrelated fields and ambiguous currency-free identifiers", () => {
  assert.deepEqual(suggest(["Customer ID", "ID", "Payment status", "Unit price", "Refund date", "Product code", "Date INR", "007"]), {
    orderId: null, date: null, amount: null, product: null, refund: null,
  });
});

test("suggests matching columns at the end of wide tables", () => {
  const headers = Array.from({length: 300}, (_, i) => "Extra " + i);
  headers[299] = "Invoice number";
  assert.equal(suggest(headers).orderId, 299);
});
