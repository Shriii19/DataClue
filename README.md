# DataClue

DataClue helps you explore a CSV in your browser. Group survey responses, total inventory by category, or compare measurements in a chart or table. For sales exports, you can also review suggested corrections, track net sales and orders, trace a total back to its source rows, and download an offline dashboard. Your data stays in your browser during analysis, and you don’t need an account or API key.

## Tech stack

DataClue uses **HTML, CSS, and plain JavaScript** for the interface, column summaries, data cleaning, and charts. **IndexedDB** stores sales projects you choose to save in your browser. The automated tests use the **Node.js** built-in test runner.

## Run locally

Download the repository as a ZIP and extract it, or clone it with Git. Open `index.html` from the project folder in your browser. The sample sales file is ready to explore. No installation or build step is required.

[![Sample dashboard showing ₹5,600 in Home sales across four orders. Open the screenshot walkthrough.](./docs/images/dashboard.jpg)](./img.md)

If you prefer a local web address, open a terminal in the project folder and run this command with Python 3 installed.

```sh
python -m http.server 8749 --bind 127.0.0.1
```

Open [DataClue on localhost](http://localhost:8749/). Use the same browser and address each time to access your browser save.

## Explore a dataset

Choose a file, or use **Paste data** and select **Preview rows**. Select **Explore data** and use **Group by** to pick the column you want to compare. Choose **All rows** for one result across the whole file.

- **Inventory.** Open the [inventory CSV](./examples/inventory.csv). Group by **Category**, set **Calculation** to **Sum**, and choose **Units on hand** as the **Value column**. You should see 42 units of Hardware, 12 of Office, and 36 of Safety.
- **Survey responses.** Open the [survey CSV](./examples/survey.csv). Group by **Experience** and use **Row count**. The seven responses split into four *Helpful*, two *Neutral*, and one *Needs work*. This also works with a file containing only text.

Use **Display** to switch between a bar chart and a table. Pie charts are also available for counts and sums. Select **Download summary CSV** to save the grouped results, or **Download HTML report** to open an interactive copy offline. The HTML contains the group labels and calculated results.

## Try the sample

The import screen opens with the sales sample. If another file is loaded, choose **Load sample sales** to follow this walkthrough.

1. Select **Map and clean**. Under **Date interpretation**, choose **Day first (DD/MM/YYYY)** so the sample date `06/08/2026` is read as 6 August.
2. Select **Review cleaning**, then **Select all changes** and **Apply 4 changes**. You can inspect the before-and-after values or use **Undo cleaning** to restore the imported values.
3. Select **Analyze sales** and set **Reporting period** to **Latest 7 days**. The cleaned sample shows **₹11,380.00** in net sales for 3–9 August 2026. The window ends on the latest usable date in the file.
4. Select **Build dashboard** and choose **Home** under **Category**. You should see **₹5,600.00** in net sales across **4 orders**, averaging **₹1,400.00** per order. Click the net sales total to see the four contributing rows. Select a row number to jump to it in the preview.

[![The four source rows behind the ₹5,600 total. Open this step in the walkthrough.](./docs/images/records.jpg)](./img.md#5-trace-a-total-back-to-the-orders)

## Use your own data

Choose a UTF-8 `.csv`, `.tsv`, or `.txt` file with a header row, or use **Paste data**. DataClue detects commas, tabs, and semicolons. If the preview splits a column incorrectly, choose the **Column separator** yourself. Each import supports up to 8 MiB and 1,000,000 cells, including the header.

For a sales export, use **Map and clean** and map a **sales amount** to calculate net sales. Add an **order ID** for distinct order counts and average order value, a **sale date** for trends, and a **product** or category column for a breakdown. Each included row contributes its line amount. Multiple lines with the same order ID count as one order, and exact duplicate rows are flagged for review.

If the file has a separate refund column, choose **Sales amount already net** when refunds are already reflected in the sales amount. Choose **Subtract separate refunds** to deduct the absolute value of each refund. **Inspect excluded rows** explains which records were left out of a calculation and why.

## Run the report with next week's file

1. Open your dashboard, or restore it from a browser save or project file. Expand **Run this report again** and select **Choose next sales file**.
2. Review the column matches. DataClue matches unique, unchanged headings and asks you to identify renamed columns. It flags overlapping date ranges. For a seven- or thirty-day report, choose whether to follow the latest dates or keep the current date filter.
3. Select the cleaning rules you want to apply to matching cells. If a previously approved rule has no matches this week, leave it checked to keep it for a later file. If your selected category is missing, you can cancel or explicitly switch to all categories.
4. Select **Replace data and run report**. Every total now uses the new export alone, including when it repeats orders from the earlier file. Save the refreshed project if you want to reopen it later.

To try this with the sample, follow [Try the sample](#try-the-sample) and choose [the next weekly export](./tests/sample-sales-next-week.csv). Match the old **Category** column to **Department**, keep the latest seven days, and apply the suggested amount cleanup. The files overlap on 9 August. The refreshed **Home** total is **₹5,000.00** across **2 orders**, averaging **₹2,500.00**. Open the net sales total to see the three lines. Two belong to order `00121`.

## Save and export

Open **Save and export** on the dashboard. Date and category filters apply across its charts, totals, and source records.

| Option | What you get |
| --- | --- |
| **Save in this browser** | Replaces the last dashboard saved at this address. Choose **Open browser save** on the import screen to resume. |
| **Download project** | A portable `.dataclue.json` file containing the original data, approved cleaning changes, mappings, filters, and chart settings. Restore it with **Open project file**. |
| **Full data CSV** | Every row and column in the current preview, including rows excluded from sales totals. Applied cleaning changes appear in the file. |
| **Filtered sales CSV** | Every row contributing to the filtered dashboard totals, with its source row number and calculated net sales. |
| **Download dashboard (.html)** | A single file you can open offline. It keeps the current filters and chart choices. Select a total or chart value to inspect the contributing rows and their mapped fields. |
| **Tableau workbook (.twbx)** | A packaged Tableau 2026.2 workbook with the filtered data and two worksheets, **Total net sales** and **Sales by group**. |

## Run the tests

With Node.js installed, run the built-in test runner from the project folder.

```sh
node --test
```

The [test suite](./tests/) covers parsing, mapping, cleaning, refund calculations, dashboard totals, project round-trips, repeat imports, and CSV, HTML and Tableau exports. Tableau tests check the workbook archive and its embedded data. Visual rendering in Tableau Desktop is a separate manual check.

To measure processing time on your computer, run the synthetic benchmark from the same folder.

```sh
node bench/bench-sales.cjs
```

It runs 1,400, 14,000 and 70,000 sales lines through import, mapping, cleaning, analysis and a filtered dashboard. It checks the resulting totals and reports the median of three runs. Browser rendering and time spent reviewing the data are outside this measurement.

## Pilot with shop owners

For each of three participating owners, use two consecutive sales exports on their own computer. Agree on how refunds count, then check one week's net sales, distinct order count and one category against their own records. Have the owner run the second export and reopen the downloaded HTML without assistance. Time the largest file they typically use, from choosing the file until the dashboard is ready. Record any mismatch and one business decision they could make from the report.

## Contribute

Start with a [good first issue](https://github.com/Shriii19/DataClue/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [try the sample walkthrough](./CONTRIBUTING.md). The [pull request guide](./CONTRIBUTING.md#submit-a-pull-request) covers setup and testing.

Use only fictional data in public reports and follow the [code of conduct](./CODE_OF_CONDUCT.md). [Report security issues privately](./SECURITY.md).

## License

DataClue is licensed under the [MIT License](./LICENSE).
