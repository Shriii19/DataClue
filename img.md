[README](./README.md) · **Images**

# From sales CSV to dashboard

How much did the **Home** category sell in the latest week, and which orders made up that total? Follow the built-in sample from import to an offline report.

## 1. Preview the sales file

DataClue opens with `sample-sales.csv` loaded. Check the first few rows. The sample has 19 sales lines and six columns, including **Order ID**, **Date**, **Net sales (INR)**, and **Category**. To try your own data later, use **Choose file** or **Paste data**.

![Import screen showing the sample sales file and its first rows](./docs/images/import.jpg)

## 2. Review the cleaning suggestions

Select **Map and clean**. Set **Date interpretation** to **Day first (DD/MM/YYYY)** so `06/08/2026` means 6 August. Select **Review cleaning** to compare the original and proposed values. For this sample, choose **Select all changes**, then **Apply 4 changes**.

![Cleaning review showing proposed changes to the sample dates, sales amount, and product name](./docs/images/cleaning.jpg)

## 3. Check the weekly total

Select **Analyze sales** and set **Reporting period** to **Latest 7 days**. The latest sale in the sample is on 9 August 2026, so this view covers **3–9 August**. Net sales across all categories are **₹11,380.00**.

![Sales analysis for the latest seven days showing net sales of INR 11,380.00](./docs/images/analysis.jpg)

## 4. Filter the dashboard to Home

Select **Build dashboard**, then choose **Home** under **Category**. Net sales are **₹5,600.00** across **4 orders**, averaging **₹1,400.00** per order. The line chart shows when those sales occurred, and the category bar shows their total.

![Home dashboard showing the weekly sales metrics and charts](./docs/images/dashboard.jpg)

## 5. Trace a total back to the orders

Select the **Net sales** total. The four source rows show **₹1,450**, **₹750**, **₹500**, and **₹2,900**. Together they account for the full ₹5,600. Select a row number to see that line in the data preview.

![Source records behind the Home total, with one order per row](./docs/images/records.jpg)

## 6. Download the report

On the dashboard, expand **Save and export** and select **Download dashboard (.html)**. Open the downloaded file in your browser to explore the same filtered charts and source rows offline.

![Save and export panel with the option to download the dashboard as an HTML file](./docs/images/export.jpg)

**Try the next week.** Use **Run this report again** with the [next sample CSV](./tests/sample-sales-next-week.csv). The new file calls its category column **Department**. After matching that column and applying the suggested sales amount cleanup, the refreshed Home total is **₹5,000.00** across **2 orders**. [Follow the refresh steps in the README](./README.md#run-the-report-with-next-weeks-file)
