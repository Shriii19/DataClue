# Try DataClue and contribute

Can you trace a weekly sales total back to the orders that made it up? Try the built-in sample and tell us where you get stuck. To start, open `index.html` from your local copy. [Local setup](./README.md#run-locally)

## 1. Preview the sample

The import screen starts with 19 sales rows. Look at order `00103` in the preview. Its sales amount is written as `1,450.00`.

![Sample CSV preview showing order 00103 and its sales amount](./docs/images/import.jpg)

## 2. Review the corrections

Choose **Map and clean**, set **Date interpretation** to **Day first (DD/MM/YYYY)**, and select **Review cleaning**. Check that `06/08/2026` becomes `2026-08-06`. Choose **Select all changes**, then **Apply 4 changes**.

![The four suggested changes with original and proposed values](./docs/images/cleaning.jpg)

## 3. Check the weekly sales

Choose **Analyze sales** and set **Reporting period** to **Latest 7 days**. For 3–9 August 2026, the sample should show **₹11,380.00** across **12 orders**.

![Weekly sales analysis showing INR 11,380.00 and 12 orders](./docs/images/analysis.jpg)

## 4. Filter the dashboard

Select **Build dashboard** and choose **Home** under **Category**. Net sales should change to **₹5,600.00** across **4 orders**.

![Home dashboard showing four orders, the sales trend and the category bar chart](./docs/images/dashboard.jpg)

## 5. Check the orders behind the total

Click **Net sales**. The four lines should add up to ₹5,600. Click a row number to check it against the data preview.

![The four Home sales lines worth INR 1,450, 750, 500 and 2,900](./docs/images/records.jpg)

## 6. Try the offline report

From the dashboard, open **Save and export** and choose **Download dashboard (.html)**. Open the downloaded file and click the net sales total again. You should find the same four rows.

![Export options showing the Download dashboard (.html) button](./docs/images/export.jpg)

## Share feedback or a change

If a figure differs or a step is confusing, tell us which step, what you expected and what you saw. For a feature idea, describe the question you wanted the dashboard to answer. The built-in sample makes a bug easy for others to reproduce. [Open a GitHub issue](https://github.com/Shriii19/DataClue/issues)

Code, tests and documentation improvements are welcome. For a code change, run `node --test` from the project folder and describe how you checked the result in your pull request.
