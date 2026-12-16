# State Services MVC training website

A fictional, local-only training application for the Excel Playwright runner. Built with ASP.NET Core MVC targeting .NET 10. No database, external scripts, email delivery, real state agency affiliation, accounts or external services.

## Start

From the repository root, with the .NET 10 SDK installed:

```powershell
dotnet run --project samples\StateServices\StateServices.csproj --urls http://127.0.0.1:5187
```

Open `http://127.0.0.1:5187`. Stop with Ctrl+C. If that port is in use, pick another and update `Environments > local > Home` in a new copy of the workbook.

Do not expose this sample publicly: it deliberately has no authentication. Bind only to loopback. Enter synthetic data only. Session data is held in memory, isolated by browser session cookie, and expires after 30 minutes idle or a server restart. Starting a new application clears only that browser session's draft.

## Workflow and components

| Page | Components and behavior |
|---|---|
| Welcome | Training warning, instructions, start/reset application |
| Applicant | Labeled text/email fields, county dropdown, contact radio buttons, update checkbox, multiline notes, server-side required/email validation |
| Household | Semantic table, stable row test IDs, add new row, edit/delete actions, search filter, sort dropdown, two-row pagination, empty-state message |
| Add/Edit member | Text, dropdown, numeric age/income, required/range validation, Save and Cancel |
| Delete member | Explicit confirmation page naming the record, Confirm delete and Cancel |
| Review | Applicant summary, household table, calculated income total, Back/Edit links, required certification |
| Confirmation | Unique demonstration confirmation ID, submitted member count, return to welcome |

Next/Back links preserve saved data. Household requires at least one member. Submitted applications cannot be edited; start a new one instead. Form actions use antiforgery validation and Post/Redirect/Get. The review submission uses the server-side session draft, not client-posted summary data. Cancel discards unsaved edits; sort/filter state is reset after mutations.

All pages use semantic controls, visible keyboard focus, a skip link, responsive layouts, and stable labels/test IDs. This is representative training UI, not a claim of formal accessibility certification or a production benefits system.

## Run the workbook

Keep the server running, then in another terminal at the repository root:

```powershell
npm ci
npx playwright install chromium
npm run build
npm start -- validate examples\state-services.xlsx
npm start -- run examples\state-services.xlsx
```

Add `--headed` to watch the browser. Reports appear under a unique `results\run-*` folder; open its `index.html` for the step report and screenshots. Keep the entire folder together.

The **83-step** workflow validates required fields, creates three rows, moves between grid pages, edits income, filters a row, cancels and confirms deletion, checks descending row order, revisits applicant information, reviews totals, tests certification validation, and submits the local synthetic application. Every executed step captures a screenshot by default. Applicant fields and the review summary are masked.

`examples\state-services.json` is the editable configuration source for the supplied Excel workbook. To change it without overwriting the existing workbook:

```powershell
npm start -- validate examples\state-services.json
npm start -- from-json examples\state-services.json examples\state-services-revised.xlsx
npm start -- run examples\state-services-revised.xlsx
```

Real targets require separate authorization, verified locators and appropriate secrets/data handling. Approval to mutate this local sample does not authorize similar actions on another site. The Azure DevOps pipelines do not start this sample; use an approved application reachable from the pipeline agent or workspace.
