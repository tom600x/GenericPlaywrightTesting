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

## Run on Azure Playwright Workspaces

Add `--workspace` to `run` to execute the browsers on cloud-hosted [Playwright Workspaces](https://learn.microsoft.com/azure/app-testing/playwright-workspaces/quickstart-run-end-to-end-tests) browsers. The runner, workbook and reports stay local; only the browser is remote.

1. In the Azure portal, create a **Playwright Workspaces** resource (Owner/Contributor role required).
2. On the workspace **Get Started** page, copy the regional browser endpoint.
3. Sign in with Microsoft Entra ID (recommended) and set the endpoint for the current terminal:

   ```powershell
   az login            # use --tenant <TenantID> if you belong to several tenants
   $env:PLAYWRIGHT_SERVICE_URL = "<browser endpoint>"
   ```

4. Run any workbook:

   ```powershell
   npm start -- run examples\state-services.xlsx --env local --workspace
   ```

The runner executes `.json` and `.xlsx` workbooks directly, with no AI assistance. Everything below runs with the same commands (the sample's `Home` URL is public, so no local site is needed):

```powershell
az login
$env:PLAYWRIGHT_SERVICE_URL = "<browser endpoint>"
npm install
npm run build

# Validate first (no browser needed)
npm start -- validate examples\state-services.json --env local
npm start -- validate examples\state-services.xlsx --env local

# Run on the workspace from either format
npm start -- run examples\state-services.json --env local --workspace
npm start -- run examples\state-services.xlsx --env local --workspace

# Optional: single scenario, custom output folder
npm start -- run examples\state-services.json --env local --scenario StateServicesWorkflow --output results --workspace
```

The process exits nonzero if validation fails or any step fails. Results are written to a unique folder under `results\` (`index.html`, `results.json`, `results.xlsx`, `junit.xml`).

`--workspace` uses `src\playwright.service.config.ts`, which wraps the normal configuration with `@azure/playwright` and authenticates through `DefaultAzureCredential`. Notes:

- Remote browsers cannot reach your machine by default. The runner exposes `<loopback>` so `http://127.0.0.1` URLs, such as the .NET sample, work. Set `RUNNER_EXPOSE_NETWORK` (for example `*.staging.example.com,<loopback>`) to expose other private hosts. Public URLs need no extra setup.
- In CI, sign in with a service principal or workload identity that has access to the workspace and set `PLAYWRIGHT_SERVICE_URL` as a pipeline variable. Avoid access tokens where Entra ID is available.
- `--headed` does not show a local window with remote browsers. Run folders, screenshots and reports are still written locally; treat them as sensitive.
- Scenarios still run sequentially, so the workspace provides a remote browser rather than extra parallelism for a single workbook.

### Azure DevOps workspace pipeline

`azure-pipelines-workspace.yml` runs the CLI on a Microsoft-hosted Windows agent and uses browsers from Playwright Workspaces. It is separate from the local-browser self-hosted pipeline and requires no interactive sign-in.

1. Commit the pipeline and create an Azure DevOps pipeline using **Existing Azure Pipelines YAML file**, selecting `azure-pipelines-workspace.yml`.
2. Create and authorize an Azure Resource Manager service connection, preferably using workload identity federation. Give its identity the **Playwright Workspace Contributor** role on the workspace. The `AzureCLI@2` task signs in for the run, allowing `DefaultAzureCredential` to use the Azure CLI session.
3. Set the pipeline variable `PLAYWRIGHT_SERVICE_URL` to the browser endpoint from the workspace's **Get Started** page. Set it as a secret variable if required by your organization.
4. Queue the pipeline and select the service connection, source project, plan, suite, case IDs and test point IDs as described below. Select the workbook environment and optionally a scenario (`ALL` selects every enabled scenario).

The pipeline runs attached workbooks with `--workspace`, and publishes JUnit results and the `playwright-workspace-results` artifact, including reports. Restrict artifact access because reports can contain application data. The hosted agent must be able to download dependencies from the registries referenced by `package-lock.json`; the browser must be able to reach the application. No local browser installation is needed.

## Run on an Azure DevOps self-hosted agent

Runs the workbook headless with **local browsers on the agent** (no Playwright Workspaces). These steps assume the agent is already registered. To run unattended, the agent must run as a Windows **service** (not interactive mode and not `run.cmd` in a logged-on session); headless Chromium needs no desktop session. Do not pass `--headed`.

### One-time agent setup (elevated PowerShell on the agent machine)

1. Confirm the agent runs as a service and starts automatically:

   ```powershell
   Get-Service "vstsagent*" | Select-Object Name, Status, StartType, @{n='LogOn';e={(Get-CimInstance Win32_Service -Filter "Name='$($_.Name)'").StartName}}
   # If StartType is not Automatic:
   Set-Service -Name "<service name>" -StartupType Automatic
   ```

   If the agent was configured interactively, reconfigure it as a service: `.\config.cmd remove`, then `.\config.cmd --unattended --runAsService --windowsLogonAccount "<DOMAIN\account>" --windowsLogonPassword "<password>" ...` (use a dedicated service account; keep the password out of source control and shell history).

2. Install a supported Node.js version (22 or later) machine-wide, including npm, so the service account can see it. Restart the agent service to pick up the new `PATH`:

   ```powershell
   winget install OpenJS.NodeJS.LTS --scope machine
   node --version; npm --version
   Restart-Service "<service name>"
   ```

   Check these versions in a pipeline step as well: an administrator's shell can have a different `PATH` from the agent service. The self-hosted pipeline does not install Node.js; it needs Node and npm available before its first run.

3. Keep the Playwright browser cache on persistent local storage accessible to the agent service account. By default, Playwright uses the service account's browser cache. Alternatively, set `PLAYWRIGHT_BROWSERS_PATH` to an absolute, dedicated directory, grant the service account read/write access, and restart the agent service after changing the machine environment:

   ```powershell
   [Environment]::SetEnvironmentVariable("PLAYWRIGHT_BROWSERS_PATH", "C:\playwright-browsers", "Machine")
   Restart-Service "<service name>"
   ```

   The pipeline prepares the runner on first use and runs `npx playwright install chromium` from that installation on every run. Playwright downloads the browser revision required by the lockfile if missing; later runs reuse it if still present. A Playwright update may require a new browser download. Do not preinstall `playwright@latest`: its browser revision may not match the project's locked version. If prewarming manually, run `npm ci` followed by `npx playwright install chromium` from this repository using the same browser path and suitable account permissions.

4. Ensure the service account can write to the agent work folder, agent home installation cache, npm cache, and browser cache, and that the agent has outbound access to the registries in `package-lock.json`, the Playwright browser download host, Azure DevOps and the application under test. Git must be available on the agent.

### Make repeated runs faster

The self-hosted agent retains files between runs unless its machine, service profile or caches are cleaned. The pipeline checks for the required Chromium revision on every run and downloads it only when missing:

- **Node.js and npm:** install once on the agent as above and keep them patched. The pipeline does not automatically install or update them.
- **Runner installation:** the first run for a selected Git commit creates a fresh installation under `$(Agent.HomeDirectory)\playwright-runner-cache`, runs `npm ci --allow-remote=all` and builds it. Later runs on the same agent reuse that installation without reinstalling dependencies or rebuilding. The cache key includes the commit, lockfile hash, Node.js and npm versions, and platform/architecture; changing any of them creates a new installation automatically. There is no overwrite switch. The pipeline still checks out the selected commit and verifies it matches `Build.SourceVersion`; it builds from a Git archive of that commit, not uncommitted workspace files.
- **Installation safety and maintenance:** an installation is published only after a successful install and build; failed builds are not reused. Concurrent preparations use separate staging directories. Existing installations are not overwritten or automatically removed, so an administrator should monitor disk usage and remove individual obsolete cache entries when no job is using them. An incomplete or damaged entry fails with its path: remove that specific entry and rerun. The cache contains executable code and dependencies: restrict write access to the trusted agent service account and trusted pipeline administrators, and do not share it between untrusted jobs. Cache reuse does not detect tampering by someone with write access.
- **Chromium:** retain the Playwright browser cache and allow the service account to update it. The first run and runs after Playwright upgrades may take longer.
- **npm downloads:** retain the service account's npm cache to speed up preparation of new installations. `npm ci` recreates `node_modules` within a new installation but can reuse cached package downloads. To see the paths and versions actually used, temporarily add a diagnostic PowerShell step to the pipeline:

  ```yaml
  - powershell: |
      node --version
      npm.cmd --version
      npm.cmd config get cache
      Write-Host "PLAYWRIGHT_BROWSERS_PATH=$env:PLAYWRIGHT_BROWSERS_PATH"
    displayName: Check agent tools and cache
  ```

  An empty browser path means Playwright uses the service account's default cache. Cache reuse depends on the same agent, service account, permissions and retained files; it is not guaranteed when jobs move between agents.
- **.NET:** the generic runner and these pipelines are Node.js/TypeScript and do **not** require .NET. Install the .NET 10 SDK only if the agent separately builds or runs the MVC sample or TestPlanRunnerPlaywright; those are not started by these YAML pipelines.

The workspace pipeline uses a fresh Microsoft-hosted agent and remote browsers, so local browser preinstallation and persistent self-hosted installations do not apply. It selects Node 22 using `NodeTool@0` and runs `npm ci` and the build each time. Azure Pipelines cross-run caching is not configured.

### Pipeline

The repository includes `azure-pipelines.yml` (manual trigger only), configured for the `TestSelfHostedAgent` pool and Windows agent `DevOpsAgentWin11`. It uses Windows PowerShell, so PowerShell 7 (`pwsh`) is not required on the agent. Create the pipeline from it (**Pipelines > New pipeline > Existing Azure Pipelines YAML file**) and queue it once the agent is online. The pool parameter must match the fixed pool in the YAML; edit the YAML to change pools. Supply the test plan selection described below. It prepares or reuses the runner installation, runs attached workbooks headless, and publishes JUnit results and run reports.

For a manual run from a source checkout (rather than the pipeline's persistent installation):

```powershell
npm ci --allow-remote=all
npm run build
npm start -- validate examples\state-services.json --env local
npx playwright install chromium
npm start -- run examples\state-services.json --env local --output results
```

Notes:

- `npm start -- run` exits nonzero on any failed step, so the pipeline fails while the publish steps still run (`succeededOrFailed()`).
- Credentials: keep secrets as pipeline secret variables and reference them in the workbook as `${env:NAME}`; map them in the step's `env:` block. Do not store them in the workbook.
- Run reports and screenshots can contain application data; restrict artifact access accordingly.
- The workbook `Home` URL must be reachable from the agent machine.

### Test plan selection and results

Both pipelines require the Azure DevOps source project, plan ID, suite ID, and comma-separated test point IDs. Leave test case IDs at the default `ALL` to run every direct case in the suite, or enter comma-separated case IDs to select specific cases. Select exactly one point per case, including every case when using `ALL`; points are validated against the plan and suite before a run is created. You can list the available IDs and configurations using the [test points API](https://learn.microsoft.com/rest/api/azure/devops/test/points/list). Child suites are not included.

Attach `.xlsx` or `.json` files to each selected test case work item. For attachments with the same base filename, the pipeline uses `.xlsx` in preference to `.json`; other distinct workbooks are also run. Duplicate attachments with the same base name and extension, or a case with no workbook, block that case.

If Excel automatically converts a URL to a hyperlink, right-click the affected cell and select **Remove Hyperlink**, keeping the URL as plain text. Validate the corrected workbook before replacing the test case attachment. The pipeline log identifies each selected attachment by name.

The pipeline creates a **manual test run** and records one overall result per selected test point: all its workbooks must pass for the case to pass. Any nonzero runner exit, including an invalid workbook, failed test, or runner error, fails the case; a download or runner-launch error blocks it. Existing test case steps are not changed or individually marked. See the pipeline artifacts for the detailed Playwright reports. A failed or blocked case fails the pipeline. If setup fails before the run is created, no test plan result is recorded.

The pipeline maps `System.AccessToken` for Azure DevOps REST access. Grant the pipeline's build service identity permission to read work items and attachments and to create and update test runs in the source project and test plan. For a different source project, also authorize cross-project access under the organization's job authorization settings. Grant the workspace service connection separately for the cloud pipeline. Neither pipeline requires a personal access token.

### Queueing from TestPlanRunnerPlaywright

The companion MVC launcher passes `sourceProject`, `testPlanId`, `testSuiteId`,
explicit comma-separated `testCaseIds`, and one corresponding `testPointIds` entry
per case to either YAML pipeline. It leaves `environment`, `scenario`, `poolName`
and `serviceConnection` at their pipeline defaults; administrators must set the
workspace YAML's service connection default and pipeline `PLAYWRIGHT_SERVICE_URL`.
Both the source Test Plans and pipeline must be in the same Azure DevOps
organization, because this runner reads `System.CollectionUri`.

In the launcher's `AzureDevOps` settings, set `PipelineId` to the default
Playwright pipeline ID and `AllowedPipelineIds` to any additional approved pipeline
IDs in its configured pipeline project. Set `TestConfigurationName` to the desired
configuration name (default `Playwrite Auto Test`). Do not use the launcher's old
download-only sample pipeline as a target; it does not implement this five-parameter
contract.

Before queueing, the launcher checks for a nonblank Azure Test Case action step
and directly attached workbook metadata. It creates/assigns the configured test
configuration where needed, preserves existing configuration assignments, and
verifies one test point per ready case. It lists invalid cases and requires explicit
consent to exclude them; an all-invalid selection cannot queue. Only direct suite
members are included, including when using Select all. Queue-time revalidation
blocks newly invalid cases or changed points. The launcher checks metadata only;
the pipeline remains responsible for validating and executing workbook contents.
The launcher's signed-in identity needs Test Management read/write and permissions
to create test configurations and assign suite configurations. This is separate
from the pipeline's build-service identity and its permissions described above.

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

`package.json` overrides ExcelJS's transitive `glob`, `unzipper` and `uuid` dependencies to patched versions. These cross the versions requested by ExcelJS; keep the overrides when regenerating the lockfile, and recheck workbook import/export, reports and browser execution when changing them.

Version one supports Chromium, one page per scenario, optional single-level iframe scoping, and the listed actions. Nested frames, multiple tabs, file uploads/downloads, shared login flows, scheduling, and a graphical UI are not implemented. Tests run with ordinary browser web access: only execute trusted workbooks against approved targets. Excel is configuration, not a sandbox.

Azure DevOps integration is provided by the two manual YAML pipelines described above. The committed lockfile, headless default, nonzero failure exit codes and JUnit/HTML/Excel artifacts support those pipelines. Linux agents generally need `npx playwright install --with-deps chromium`.
