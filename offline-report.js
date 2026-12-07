(() => {
  "use strict";

  const commonJS = typeof module !== "undefined" && module.exports;
  const charts = commonJS ? require("./sales-charts.js") : globalThis.TallySalesCharts;

  // This function runs inside the downloaded document. It uses only its embedded
  // snapshot and the shared chart renderer, including when opened via file://.
  function openReport() {
    "use strict";
    const get = id => document.getElementById(id);
    const data = JSON.parse(get("report-data").textContent);
    const { dashboard, current } = data;
    const numbers = new Intl.NumberFormat();
    const digits = new Intl.NumberFormat("en-US");
    const metrics = { net: "Net sales", orders: "Orders", aov: "Average order value" };
    const pageSize = 10;
    let records = data.records;
    let page = 0;

    function create(tag, value) {
      const item = document.createElement(tag);
      if (value != null) item.textContent = value;
      return item;
    }

    function formatMoney(value) {
      if (value == null) return "—";
      const cents = BigInt(value);
      const absolute = cents < 0n ? -cents : cents;
      return (cents < 0n ? "-" : "") + digits.format(absolute / 100n) + "." + String(absolute % 100n).padStart(2, "0");
    }

    function money(value) {
      return value == null || !data.currency ? formatMoney(value) : data.currency + " " + formatMoney(value);
    }

    function count(value, singular, plural = singular + "s") {
      return numbers.format(value) + " " + (value === 1 ? singular : plural);
    }

    function renderPage() {
      const start = page * pageSize;
      const end = Math.min(start + pageSize, records.length);
      const body = get("records-body");
      body.replaceChildren();
      for (const record of records.slice(start, end)) {
        const tr = create("tr");
        const th = create("th", numbers.format(record.row));
        th.scope = "row";
        tr.append(th);
        for (const value of record.cells) tr.append(create("td", value));
        tr.append(create("td", money(record.net)));
        body.append(tr);
      }
      get("page-range").textContent = records.length
        ? "Rows " + numbers.format(start + 1) + "–" + numbers.format(end) + " of " + numbers.format(records.length)
        : "No included source rows match these filters.";
      get("previous").disabled = page === 0;
      get("next").disabled = end >= records.length;
    }

    function inspect(kind, key) {
      page = 0;
      const byChart = kind === "group" || kind === "date";
      records = byChart ? data.records.filter(row => row[kind] === key) : data.records;
      const included = count(records.length, "included row");
      let summary = "";
      if (byChart) {
        const series = kind === "date" ? data.timeline : data.groups;
        const item = series.find(entry => entry.key === key);
        summary = item.label + " · " + included + " totaling " + money(item.net) + ".";
      } else if (key === "orders") {
        summary = count(current.orders, "distinct order ID") + " across " + included + ".";
      } else if (key === "aov") {
        summary = money(current.net) + " ÷ " + count(current.orders, "distinct order") + " = " + money(current.aov) + " per order, rounded to two decimals.";
      } else if (key === "net") {
        summary = included + " totaling " + money(current.net) + ".";
      }
      get("records").hidden = false;
      get("records-title").textContent = kind === "metric" ? metrics[key] + " source rows" : "Source records";
      get("records-summary").textContent = summary;
      get("show-all").hidden = !kind;
      renderPage();
      get("records-title").focus();
    }

    document.title = data.name + " · DataClue";
    get("title").textContent = data.name;
    get("source").textContent = data.filename + (data.cleaned ? " · Cleaned preview" : " · Imported values");
    const filters = [];
    if (data.hasDate) {
      if (dashboard.start && dashboard.end) filters.push(dashboard.start + " through " + dashboard.end);
      else if (dashboard.start) filters.push("From " + dashboard.start);
      else if (dashboard.end) filters.push("Through " + dashboard.end);
      else filters.push(dashboard.requireDate ? "Dated rows only" : "All dates");
    }
    if (data.groupHeading !== null) {
      const category = dashboard.category === undefined ? "All values" : dashboard.category === null ? "Missing value" : "“" + dashboard.category + "”";
      filters.push(data.groupHeading + " · " + category);
    }
    filters.push(count(records.length, "included row"));
    if (data.excludedCount) filters.push(count(data.excludedCount, "matching row") + " excluded from calculations");
    if (data.hasDate && data.undatedCount) filters.push(count(data.undatedCount, "included row") + " without a usable date omitted from the trend");
    get("scope").textContent = filters.join("  |  ");

    const panels = dashboard.panels;
    for (const name of ["kpis", "trend", "breakdown", "records"]) get(name).hidden = !panels[name];
    get("empty-layout").hidden = Object.values(panels).some(Boolean);
    if (panels.kpis) {
      for (const [key, label] of Object.entries(metrics)) {
        const value = current[key];
        const button = create("button");
        button.type = "button";
        button.disabled = value == null;
        button.append(create("span", label), create("strong", key === "orders" && value != null ? numbers.format(value) : money(value)));
        button.addEventListener("click", () => inspect("metric", key));
        get("metrics").append(button);
      }
    }
    function showChart(kind, isMapped, series, label, field) {
      if (!panels[kind]) return;
      const plot = get(kind + "-plot");
      const select = get(kind + "-type");
      if (!isMapped) {
        get(kind + "-control").hidden = true;
        plot.textContent = kind === "trend" ? "No sale date was mapped." : "No breakdown column was selected.";
        return;
      }
      for (const item of series) item.net = BigInt(item.net);
      select.value = dashboard[kind + "Type"];
      function draw() {
        TallySalesCharts.draw(plot, series, {
          type: select.value, label,
          metricLabel: data.currency ? "Net sales (" + data.currency + ")" : "Net sales",
          formatMoney, onSelect: key => inspect(field, key),
        });
      }
      select.addEventListener("change", draw);
      draw();
    }
    showChart("trend", data.hasDate, data.timeline, "Sale date", "date");
    if (data.groupHeading !== null) get("breakdown-title").textContent = "Net sales by " + data.groupHeading;
    showChart("breakdown", data.groupHeading !== null, data.groups, data.groupHeading, "group");

    for (const heading of ["Row", ...data.columns, "Calculated net sales"]) {
      const th = create("th", heading);
      th.scope = "col";
      get("records-header").append(th);
    }
    get("previous").addEventListener("click", () => { page--; renderPage(); });
    get("next").addEventListener("click", () => { page++; renderPage(); });
    get("show-all").addEventListener("click", () => inspect(null, null));
    if (panels.records) renderPage();
  }

  function build({ name, context, dashboard, report }) {
    const { dataset, mapping, groupCol, refundMode } = context;
    const cols = [...new Set([mapping.orderId, mapping.date, groupCol, mapping.amount,
      refundMode === "subtract" ? mapping.refund : null].filter(Number.isInteger))];
    const payload = {
      name: name || dataset.name, filename: dataset.name, cleaned: Boolean(dataset.cleaned), currency: context.currency || "",
      hasDate: Number.isInteger(mapping.date),
      groupHeading: Number.isInteger(groupCol) ? dataset.headers[groupCol] || "Category" : null,
      dashboard, columns: cols.map(index => dataset.headers[index]),
      current: report.current, groups: report.groups, timeline: report.timeline,
      excludedCount: report.excludedCount, undatedCount: report.undatedCount,
      records: report.entries.map(entry => ({
        row: entry.index + 1, date: entry.date, group: entry.group, net: entry.net,
        cells: cols.map(index => dataset.rows[entry.index][index]),
      })),
    };
    // JSON is embedded as inert text, but an HTML parser still recognizes a
    // literal closing script tag inside it. Eliminate every literal less-than.
    const json = JSON.stringify(payload, (_, value) => typeof value === "bigint" ? String(value) : value).replace(/</g, "\\u003c");
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>DataClue sales report</title><style>${styles}</style></head>
<body><main><header><p class="brand">DataClue</p><h1 id="title">Sales dashboard</h1><p id="source"></p><p id="scope"></p></header>
<noscript>Enable JavaScript to view the charts and source records in this offline report.</noscript>
<p id="empty-layout" hidden>No dashboard panels were selected for this report.</p>
<section id="kpis" hidden><h2>Sales totals</h2><div id="metrics"></div></section>
<section id="trend" hidden><h2>Net sales over time</h2><label id="trend-control">Trend display <select id="trend-type"><option value="line">Line chart</option><option value="table">Table</option></select></label><div id="trend-plot"></div></section>
<section id="breakdown" hidden><h2 id="breakdown-title">Sales breakdown</h2><label id="breakdown-control">Breakdown display <select id="breakdown-type"><option value="bar">Bar chart</option><option value="pie">Pie chart</option><option value="table">Table</option></select></label><div id="breakdown-plot"></div></section>
<section id="records" hidden><h2 id="records-title" tabindex="-1">Source records</h2><p id="records-summary"></p><button type="button" id="show-all" hidden>Show all included rows</button>
<div class="scroll" role="region" aria-labelledby="records-title" tabindex="0"><table><caption class="visually-hidden">Contributing source records</caption><thead><tr id="records-header"></tr></thead><tbody id="records-body"></tbody></table></div>
<div class="pager"><span id="page-range" aria-live="polite"></span><button type="button" id="previous">Previous rows</button><button type="button" id="next">Next rows</button></div></section>
</main><script id="report-data" type="application/json">${json}</script>
<script>${charts.standaloneSource()}
(${openReport.toString()})();</script></body></html>`;
  }

  // Report typography and chart layout travel inside the single downloaded file.
  const styles = `
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0;background:#f5f7f4;color:#19362d;font:1rem/1.5 system-ui,sans-serif }
main { max-width:70rem;margin:auto;padding:clamp(1rem,4vw,3rem);overflow-wrap:anywhere }
header { border-bottom:2px solid #236d5b;padding-bottom:1rem }
h1,h2,p { margin:0 0 .7rem }
h1 { font-size:clamp(1.7rem,5vw,2.9rem);line-height:1.15 }
h2 { font-size:1.25rem }
.brand { color:#176758;font-weight:750 }
#scope,.sc-note,.sc-y-axis,.sc-x-axis,.sc-legend-value { color:#486057 }
section { background:white;border:1px solid #d4ded7;border-radius:.65rem;padding:clamp(1rem,3vw,1.6rem);margin-top:1.25rem }
button,select { font:inherit;border:1px solid #aabbb2;border-radius:.35rem;background:white;color:#185b4c;padding:.35rem .65rem }
button,select,summary { cursor:pointer }
button:disabled { opacity:.55;cursor:default }
:focus-visible { outline:3px solid #357eb0;outline-offset:2px }
label { display:inline-block;margin-bottom:.65rem }
#metrics { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:.6rem }
#metrics button { text-align:start;padding:.8rem;background:#f2f7f2 }
#metrics strong { display:block;font-size:1.45rem }
table { border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums }
th,td { text-align:start;border-bottom:1px solid #d9e1db;padding:.5rem;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere }
thead { color:#496058;background:#f7f9f6 }
.scroll { overflow-x:auto }
.pager,.sc-pager { display:flex;align-items:center;gap:.55rem;flex-wrap:wrap;margin-top:.8rem }
.pager span,.sc-pager span { margin-right:auto }
.sc-link { border:none;padding:0;text-decoration:underline;font-weight:600;max-width:100%;text-align:start;overflow-wrap:anywhere }
.sc-details { border-top:1px solid #d4ded7;margin-top:1rem }
.sc-details summary { color:#185b4c;padding:.55rem 0 }.sc-table table { table-layout:fixed }
.sc-table th:last-child,.sc-table td:last-child { text-align:end }
.visually-hidden { position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%) }
.sc-note { margin:.4rem 0 .75rem }
.sc-bar-row { margin:.65rem 0 }
.sc-bar-caption,.sc-x-axis { display:flex;justify-content:space-between;gap:.65rem;flex-wrap:wrap }
.sc-track { position:relative;height:.55rem;background:#edf3ee;overflow:hidden }
.sc-bar,.sc-baseline { position:absolute;inset-block:0 }.sc-bar { background:#278772 }.sc-negative { background:#b05b36 }.sc-baseline { width:2px;background:#576f66 }
.sc-line { display:grid;grid-template-columns:fit-content(28%) minmax(0,1fr);gap:.55rem;padding:1rem .6rem .4rem 0 }
.sc-y-axis,.sc-plot { position:relative;height:clamp(8rem,19vw,13rem) }
.sc-y-axis { display:grid;min-width:0 }.sc-y-axis span { position:relative;grid-area:1/1;align-self:start;transform:translateY(-50%);text-align:end;white-space:nowrap;overflow:hidden;text-overflow:ellipsis }
.sc-plot svg,.sc-grid { position:absolute;inset-inline:0;width:100% }.sc-plot svg { inset-block:0;height:100%;overflow:visible;pointer-events:none }
.sc-grid { border-top:1px dashed #d4ded7 }.sc-zero { border-top:1px solid #93aa9f }
.sc-point { position:absolute;transform:translate(-50%,-50%);width:18px;height:18px;border:none;border-radius:50%;background:transparent;padding:0 }
.sc-point::after { content:"";position:absolute;inset:4px;border-radius:50%;background:#176758;border:1px solid white }
.sc-x-axis { grid-column:2 }.sc-x-axis span:only-child { margin:auto }.sc-y-axis,.sc-x-axis { font-size:.85rem }
.sc-pie { display:flex;flex-wrap:wrap;align-items:center;gap:1rem }
.sc-disk { flex:0 1 10rem;aspect-ratio:1;border-radius:50% }
.sc-legend { flex:1 1 14rem;list-style:none;margin:0;padding:0 }.sc-legend li { display:grid;grid-template-columns:.8rem minmax(0,1fr);align-items:baseline;gap:0 .5rem;margin:.45rem 0 }
.sc-dot { width:.7rem;height:.7rem;border-radius:50% }.sc-legend-value { grid-column:2 }
`;

  const api = { build, styles };
  if (commonJS) module.exports = api;
  else globalThis.TallyOfflineReport = api;
})();
