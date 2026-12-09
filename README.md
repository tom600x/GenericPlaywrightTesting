# Excel Playwright Runner

Maintain browser walkthroughs in Excel, not in scenario-specific test code. One TypeScript engine validates and executes every workbook using Playwright Test.

## Get started

Requires Node.js 22+ and npm. Commands below work in PowerShell.

```powershell
npm ci
npx playwright install chromium
npm run build
npm start -- validate examples\state-services.xlsx --env local
```

Create a blank editable template with `npm start -- template examples\my-walkthrough.xlsx`. Add an environment, scenarios, elements, and steps before validating or running it.

## Multi-page MVC training website

The [ASP.NET Core MVC sample](samples/StateServices/README.md) provides a fictional state-services application with applicant forms, validation, a household grid with **add/edit/delete**, filtering/sorting/pagination, Next/Back navigation, review, certification and confirmation.

Requires the **.NET 10 SDK** in addition to the Node setup above. In a separate PowerShell terminal:

```powershell
dotnet run --project samples\StateServices\StateServices.csproj --urls http://127.0.0.1:5187
```

Open `http://127.0.0.1:5187` to use it manually. While the sample is running, execute the supplied 83-step workbook:

```powershell
npm start -- validate examples\state-services.xlsx
npm start -- run examples\state-services.xlsx
```

The matching authoring JSON is `examples\state-services.json`. It uses the same generic runner and action catalog; no MVC-specific test source code is required. Each browser context receives independent session data. The walkthrough is authorized to add, edit, delete and submit **synthetic records on this local sample only**. It sends no external messages and makes no real application.

Run an edited workbook:

```powershell
npm start -- run examples\my-walkthrough.xlsx --env local
npm start -- run examples\my-walkthrough.xlsx --env test --scenario MyScenario --headed
```

`--output <directory>` selects the parent of a unique run folder (default `results`). Existing authoring files are never intentionally overwritten. Close Excel before importing/exporting a file it has open.

## Workbook contract (schema version 1)

### JSON versus Excel: which file do I edit?

The runner accepts **`.json` or `.xlsx` directly**. They are two representations of the same configuration, not two files required for each run. Legacy **`.xls` is not supported**; use Excel's **Save As > Excel Workbook (.xlsx)**, not just a filename extension change.

| Format | Recommended use |
|---|---|
| `.xlsx` | Business users editing worksheet rows in Excel |
| `.json` | Copilot-assisted authoring, text editing, and readable source-control diffs |

**Files do not synchronize automatically.** Running JSON uses only that JSON; running Excel uses only that workbook. Choose one as your maintained source. After editing it, explicitly export a new copy of the other format if needed. The supplied `examples\state-services.json` was used to generate `examples\state-services.xlsx`.

Both use the same six sections. Each top-level JSON array becomes a worksheet; each object becomes a row; each property name becomes a column header:

| JSON array / Excel sheet | What to configure |
|---|---|
| Settings | SchemaVersion = 1 and optional DefaultTimeoutMs |
| Environments | Named environments and URL/settings keys; selected with `--env` |
| Data | Named datasets containing reusable input values |
| Scenarios | Walkthrough names, enabled flags, tags and dataset selections |
| Elements | Stable aliases mapped to browser locators and screenshot masking |
| Steps | Ordered actions and assertions referencing those aliases and data |

For example, in `state-services.json`, the scenario selects the `synthetic` dataset. A step with `Value: "${data:FirstName}"` reads that dataset's FirstName value. A step targeting `FirstName` resolves the Elements entry with that Name to the exact label `First name`. The opening Navigate step targets `Home`, which resolves to the selected environment's Home URL instead of an element.

**JSON setup**

Start from `examples\state-services.json` for the MVC workflow, or export an existing workbook to a new draft:

```powershell
npm start -- to-json examples\state-services.xlsx examples\state-services-draft.json
# Edit the draft: all cell values must be strings, including "1" and "true".
npm start -- validate examples\state-services-draft.json --env local
# Run JSON directly; the MVC site must already be running.
npm start -- run examples\state-services-draft.json --env local --headed
# Optionally create Excel for business review.
npm start -- from-json examples\state-services-draft.json examples\state-services-reviewed.xlsx --env local
```

Keep all six arrays, even when Data is empty. Optional blank fields may be omitted from JSON rows. Use `"Enabled": "false"` to disable a scenario or step, not the JSON boolean `false`. Use `"Step": "1"`, not the number `1`.

**Excel setup**

Copy `examples\state-services.xlsx` to a new filename to retain the MVC walkthrough, or generate a blank starter with `npm start -- template examples\my-walkthrough.xlsx`. The blank starter requires configuration before validation.

Edit the six sheets in Excel. Keep their names and headers unchanged. Set the Environments URL, define Elements, add Data, select datasets in Scenarios, and arrange actions in Steps. Use Text formatting for input values, especially dates and identifiers.

```powershell
# After saving and closing your edited copy in Excel:
npm start -- validate examples\my-state-services.xlsx --env local
npm start -- run examples\my-state-services.xlsx --env local --headed
# Optionally export the edited workbook for Copilot or source control.
npm start -- to-json examples\my-state-services.xlsx examples\my-state-services.json
```

Conversion commands refuse existing destination files; choose a new output name. `validate` checks configuration and references without opening a browser; only `run` verifies application behavior and locators. Neither command starts the MVC website. A rebuild is needed after TypeScript changes, not after JSON/Excel-only edits. Microsoft Excel is not required on the machine executing the runner.

All six worksheets and their column headers are required in `.xlsx` files, except the optional Elements `Frame` column. Older workbooks without Frame remain supported. Headers and action names are case-sensitive. Entirely blank rows are ignored, and physical Excel row numbers are preserved in results. Rows run in numeric Step order. Columns can be reordered.

Use **Text** cell formatting for dates, telephone numbers, identifiers and leading zeros. Excel dates, formulas, rich text and hyperlinks are rejected rather than guessed. Ordinary numeric/boolean cells are converted to strings on import, but formatting cannot recover zeros Excel has already discarded.

| Worksheet | Columns |
|---|---|
| Steps | Scenario, Step, Description, Action, Target, Value, Expected, Screenshot, Enabled, TimeoutMs |
| Scenarios | Scenario, Description, Enabled, Tags, Datasets |
| Elements | Name, LocatorType, Locator, Role, Mask, Frame (optional) |
| Data | Dataset, Key, Value |
| Environments | Environment, Key, Value |
| Settings | Key, Value |

### Steps

- **Scenario** matches a Scenarios entry; **Step** is a unique positive integer within that scenario.
- **Description** is the business-readable instruction.
- **Action** is one of the supported operations below.
- **Target** names an Elements entry, except Navigate names an Environments key. AssertUrl and Screenshot do not need a Target.
- **Value** supplies an action input; **Expected** supplies an assertion value. Empty Fill and AssertValue/AssertText values are supported.
- **Screenshot** is `After` (default), `Failure`, or `None`. Screenshot actions always capture. Failed steps always attempt capture, even with None. Screenshots are taken after actions, not before.
- **Enabled** is `true` (default) or `false`. Disabled rows appear as Skipped.
- **TimeoutMs** is a positive integer overriding the default action/assertion timeout.

| Action | Input / behavior |
|---|---|
| Navigate | Target = environment URL key; requires absolute HTTP(S), without embedded credentials; HTTP 4xx/5xx fail |
| Click | Click target |
| Fill | Value = text; replaces current contents |
| SelectOption | Value = exact option label in a native HTML select |
| Check / Uncheck | Set checkbox/radio state as supported by Playwright |
| PressKey | Value = Playwright key expression, e.g. `Enter` or `Control+A` |
| Hover / Focus / ScrollIntoView | Explicit interaction, rather than ambiguous "Move" |
| AssertVisible | Wait until target is visible |
| AssertText | Expected = text; Playwright exact text matching with whitespace normalization |
| AssertTextMatches | Expected = JavaScript regular-expression source (no `/.../` delimiters or flags); matches rendered text with retrying assertions |
| AssertValue | Expected = exact input value |
| AssertUrl | Expected = exact full URL string (not a regex or glob) |
| Screenshot | Capture page and attach evidence |

Actions use Playwright auto-waiting; assertions retry until their timeout. There is no fixed sleep action, arbitrary JavaScript, or silent locator healing. A click passing only means the interaction succeeded: add an assertion to verify the business outcome.

Use `AssertText` for fixed text and `AssertTextMatches` for deliberately variable values. Patterns search within the text by default; anchor with `^` and `$` to check the entire field. In JSON, escape backslashes (for example `"^Count: \\d+$"`); in an Excel Expected cell, enter `^Count: \d+$` directly. Invalid patterns are rejected during validation after data/variable substitution; patterns containing process-secret references are compiled at execution after secret resolution. Text patterns do not change the exact-match behavior of existing AssertText steps.

### Scenarios and data

Scenario names are unique. Enabled defaults to true. Tags are comma-separated descriptive labels. Datasets is an optional comma-separated list of dataset names from Data. Each dataset runs the **whole scenario** in its own browser context. Without Datasets the scenario runs once with no dataset.

Data uses one row per Dataset/Key pair; Environments uses one row per Environment/Key pair. Duplicate keys are errors. Select the environment using `--env` (default `local`).

Use symbolic references in Value, Expected, and environment values:

```text
${data:Question}       Value from the current dataset
${var:BaseUrl}         Value from the selected environment
${env:TEST_PASSWORD}   Process environment variable (never resolved into input snapshots)
```

References may nest through data/environment entries. Unknown references, missing process variables and cycles are validation errors. Locator definitions are static and do not interpolate variables. Use environment variables for secrets; do not put secrets in Excel or authoring JSON.

Settings requires `SchemaVersion = 1`; `DefaultTimeoutMs` defaults to `10000`. Unknown settings are rejected.

### Elements

Use stable element names such as `QuestionField`. LocatorType supports:

| Type | Locator contents | Role column |
|---|---|---|
| Role | Exact accessible name, e.g. Submit | ARIA role, e.g. button |
| Label | Exact associated label | Empty |
| TestId | `data-testid` value | Empty |
| Placeholder | Exact placeholder text | Empty |
| Text | Exact rendered text | Empty |
| Id | Literal DOM id (not a CSS expression) | Empty |
| Css | CSS selector | Empty |

Prefer Role, Label and TestId. Locators must uniquely identify the intended element; ambiguous interactions fail instead of selecting the first match.

For an element inside an iframe, set **Frame** to a unique CSS selector for that iframe, such as `iframe#embedded-content`. The element's Role/Label/TestId/CSS locator is then evaluated inside that frame. Blank or omitted Frame means the main page. The same scope is used for screenshot masks. Single-level iframes, including cross-origin frames, are supported; nested iframe chains are not. Ambiguous or missing frames fail instead of searching other frames.

Mask = true masks that element in runner screenshots. Elements whose step Value/Expected references an environment secret are also masked automatically. Masking an input does **not** mask copies of its value elsewhere on the page; explicitly identify and mask those too.

## Results and execution behavior

### Where reports are saved

When commands are run from this project's root, reports are saved automatically to **`GenericPlaywrightTesting\results\run-<timestamp>-<unique-id>`**, whether the test passes or fails. You do not need to export them separately. The terminal prints the full `Run output` folder at startup and the `Step report` filename when reports finish.

```powershell
# Explicitly save under the main project's results folder:
npm start -- run examples\state-services.xlsx --env local --headed --output .\results
```

Open that run folder's **`index.html`** for the step-by-step report, or **`results.xlsx`** for the Excel results. Screenshots are in `evidence` and linked from the reports. Each run gets a new folder; previous reports are retained.

`--output` is relative to the working directory unless an absolute path is supplied. Configuration validation/export commands do not execute tests and therefore do not create execution reports. A process killed before reporting finishes may leave partial output; the runner treats missing report files as an error.

Each run gets its own directory containing:

| File/folder | Purpose |
|---|---|
| `index.html` | Business-friendly step report with screenshot thumbnails |
| `results.xlsx` | Summary, scenario results and step results with screenshot links |
| `results.json` | Structured run, scenario and step outcomes |
| `junit.xml` | Standard scenario-level JUnit results for a future CI pipeline |
| `playwright-report` | Detailed Playwright HTML report with nested steps and attachments |
| `evidence` | Per-scenario screenshots; optional failure traces |
| `input.snapshot.json` | Normalized selected execution input, retaining symbolic secret references |

Keep the **entire folder** together for relative screenshot links. Open `index.html` locally, or serve/publish the folder on a trusted host. For Playwright's interactive report use `npx playwright show-report "<run-folder>\playwright-report"`.

Steps execute sequentially; scenarios use isolated contexts and execute sequentially. There are no automatic retries (avoids repeated submissions). After a failed step, remaining enabled steps are Blocked; disabled steps are Skipped. Other scenarios continue. A screenshot failure is a step failure, not silently discarded.

If browser setup fails before a step can run, the scenario is Failed and its enabled steps are Blocked. Interrupted/not-started scenarios are Blocked. A fully disabled selection is rejected before launch. The CLI returns nonzero for invalid input, execution failures, interruption, or report failure; successful execution returns zero. JUnit represents scenarios, while the custom outputs retain every workbook row.

The normalized snapshot is the imported configuration, not an exact binary copy of the workbook. Inputs are never modified by execution.

### Troubleshooting navigation connection errors

`page.goto: net::ERR_SOCKET_NOT_CONNECTED`, `ERR_CONNECTION_CLOSED`, and TLS/SSL handshake failures occur while connecting to the website, before normal page readiness checks. They do **not** mean subsequent clicks happened too quickly. A longer DOM wait, fixed sleep, or changed selector cannot repair a closed network connection.

1. Try the exact URL in your normal browser on the same machine and network.
2. Check site availability and your required VPN/proxy/firewall access with your network administrator. A browser using an existing session may behave differently from a fresh automated browser.
3. If both ordinary HTTPS tools and browsers fail for this site while other sites work, investigate the site's TLS/network path before changing the workbook. These symptoms alone do not identify which server or network component closed the connection.
4. Once connectivity is restored, rerun the same workbook. No automatic replay is performed because a later workflow may contain consequential actions.

Do not ignore certificate errors, suppress navigation failures, or mark blocked steps as passed to work around connection problems.

An ordinary navigation failure still produces the run report and attempts a screenshot. Step 1 is Failed and the later enabled steps are Blocked; the browser may display an error page rather than application content.

### Evidence privacy

Treat **all run folders as sensitive**, including workbook input snapshots and HTML/Excel reports. Use dedicated non-production accounts and synthetic data.

The runner redacts referenced process-secret values from its captured error strings and masks configured screenshot elements. This is not a comprehensive data-loss prevention boundary: Playwright's own detailed call logs/reporting may include action inputs, application text may repeat personal data, and raw browser errors can contain other page content. Do not publish reports publicly.

Tracing is **off by default**. Enable with `--trace` to retain traces on failure; traces can contain unmasked credentials, DOM snapshots and network data. Restrict access and set retention in your eventual pipeline. Authentication state, if added later, must be treated as a secret as well.

## Copilot-assisted authoring

See [the authoring guide](docs/authoring.md) and repository [Copilot instructions](.github/copilot-instructions.md).

Copilot can explore an approved application with Playwright MCP, draft this workbook's JSON representation, and use the exporter to create Excel. MCP is an authoring tool only; execution does not require AI or MCP.

```powershell
npm start -- to-json examples\state-services.xlsx examples\walkthrough-draft.json
# Edit JSON manually or with Copilot; all cell values in JSON are strings.
npm start -- validate examples\walkthrough-draft.json --env local
npm start -- from-json examples\walkthrough-draft.json examples\walkthrough-reviewed.xlsx --env local
```

JSON has six top-level arrays named exactly as the worksheets, with objects keyed by column names. Optional blank columns may be omitted in JSON. Unknown fields and non-string values are rejected. `to-json` exports the literal workbook for editing; `validate`/`from-json` also perform semantic validation. No workbook macros are executed.

### Sample Copilot prompts

**Create a new walkthrough from business instructions**

```text
Read README.md and docs\authoring.md. Use Playwright MCP to inspect <approved URL>.
The approved workflow is: <steps>, with these expected outcomes: <assertions>.
Create examples\my-workflow.json and export a NEW examples\my-workflow.xlsx.
Use our existing generic actions, durable locators and named datasets.
Do not generate scenario-specific TypeScript or C# tests, scripts, or fixed sleeps.
Use Elements.Frame when controls are inside an iframe.
Keep secrets in ${env:NAME}, mask sensitive fields, and capture screenshots.
Ask before destructive or otherwise consequential actions not already approved.
Validate with the CLI, run only the approved workflow, and report unverified items.
Do not overwrite an existing approved workbook.
```

**Revise an existing workbook**

```text
Export <existing workbook.xlsx> to a NEW JSON draft with the existing CLI.
Make only this change: <requested data, locator, action or expected outcome>.
Verify changed locators with authorized Playwright MCP access.
Keep meaningful assertions; do not heal selectors or weaken checks silently.
Validate the draft and export a NEW workbook filename for review.
Do not overwrite the original or generate test source code.
```

## Development and scope

```powershell
npm test
npm run test:browser
```

Source is in `src`: workbook validation/import/export, generic action executor, CLI and reporters. `npm test` covers the workbook contract and report generation without a browser. `npm run test:browser` checks all supported actions and failure/blocked/skipped behavior against a temporary local test fixture; install Chromium first. A reusable Playwright spec creates one test per scenario/dataset, not generated test files per walkthrough.

Version one supports Chromium, one page per scenario, optional single-level iframe scoping, and the listed actions. Nested frames, multiple tabs, file uploads/downloads, shared login flows, scheduling, and a graphical UI are not implemented. Tests run with ordinary browser web access: only execute trusted workbooks against approved targets. Excel is configuration, not a sandbox.

Azure DevOps pipeline configuration is intentionally deferred. The committed lockfile, headless default, nonzero failure exit codes and JUnit/HTML/Excel artifacts provide the integration points. Linux agents generally need `npx playwright install --with-deps chromium`; pipeline details will be added when requirements are supplied.
