# DataClue

DataClue turns a sales spreadsheet into a dashboard you can check against the original rows. Import a CSV, review suggested corrections, and explore net sales, order counts, and average order value by date or category. The app processes your data in your browser and works offline without an account or API key.

## Run locally

Open [index.html](./index.html) in a modern browser. The sample sales file is already loaded. The app uses plain HTML, CSS, and JavaScript, so you can run it directly without installing dependencies.

If you prefer a local web address, open a terminal in the project folder and run this command with Python 3 installed.

```sh
python -m http.server 8749 --bind 127.0.0.1
```

Open [DataClue on localhost](http://localhost:8749/). Use the same browser and address each time to access your browser save.

## Try the sample

1. Select **Map and clean**. Under **Date interpretation**, choose **Day first (DD/MM/YYYY)** so the sample date `06/08/2026` is read as 6 August.
2. Select **Review cleaning**, then **Select all changes** and **Apply 4 changes**. You can inspect the before-and-after values or use **Undo cleaning** to restore the imported values.
3. Select **Analyze sales** and set **Reporting period** to **Latest 7 days**. The cleaned sample shows **₹11,380.00** in net sales for 3–9 August 2026. The window ends on the latest usable date in the file.
4. Select **Build dashboard** and choose **Home** under **Category**. You should see **₹5,600.00** in net sales across **4 orders**, averaging **₹1,400.00** per order. Click the net sales total to see the four contributing rows. Select a row number to jump to it in the preview.

## Use your own data

Choose a UTF-8 `.csv`, `.tsv`, or `.txt` file with a header row, or use **Paste data**. DataClue detects commas, tabs, and semicolons. If the preview splits a column incorrectly, choose the **Column separator** yourself. Each import supports up to 8 MiB and 1,000,000 cells, including the header.

Map a **sales amount** to calculate net sales. Add an **order ID** for distinct order counts and average order value, a **sale date** for trends, and a **product** or category column for a breakdown. Each included row contributes its line amount. Multiple lines with the same order ID count as one order, and exact duplicate rows are flagged for review.

If the file has a separate refund column, choose **Sales amount already net** when refunds are already reflected in the sales amount. Choose **Subtract separate refunds** to deduct the absolute value of each refund. **Inspect excluded rows** explains which records were left out of a calculation and why.

## Save and export

Open **Save and export** on the dashboard. Date and category filters apply across its charts, totals, and source records.

| Option | What you get |
| --- | --- |
| **Save in this browser** | Replaces the last dashboard saved at this address. Choose **Open browser save** on the import screen to resume. |
| **Download project** | A portable `.dataclue.json` file containing the original data, approved cleaning changes, mappings, filters, and chart settings. Restore it with **Open project file**. |
| **Full data CSV** | Every row and column in the current preview, including rows excluded from sales totals. Applied cleaning changes appear in the file. |
| **Filtered sales CSV** | Every row contributing to the filtered dashboard totals, with its source row number and calculated net sales. |
| **Tableau workbook (.twbx)** | A packaged Tableau 2026.2 workbook with the filtered data and two worksheets, **Total net sales** and **Sales by group**. |

## Run the tests

With Node.js installed, run the built-in test runner from the project folder.

```sh
node --test
```

The [test suite](./tests/) covers parsing, mapping, cleaning, refund calculations, chart and dashboard totals, project round-trips, and CSV and Tableau exports. Tableau tests check the workbook archive and its embedded data. Visual rendering in Tableau Desktop is a separate manual check.
