# Generic Playwright Testing: pipeline hosting and setup

This repository contains the reusable Playwright runner and Azure DevOps
pipelines that execute browser workbooks attached to Azure DevOps Test Cases.
It is the **administrator/developer guide** for setting up where tests run.
The companion [TestPlanRunnerPlaywright README](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md)
is the **tester guide**: authoring prompts, attaching files, and running cases
from the hosted launcher. Testers do not need to clone either repository or
install Node.js, .NET, or Playwright.

## High-level workflow

```mermaid
flowchart TD
    A["Test author's project or folder<br/>Create a JSON or Excel workbook<br/>Validate with the GenericPlaywrightTesting CLI"]
    B["Azure DevOps Test Case<br/>Attach the workbook"]
    C["TestPlanRunnerPlaywright<br/>Hosted launcher: select cases and an approved pipeline"]
    A --> B --> C

    subgraph GPT["GenericPlaywrightTesting: Azure DevOps pipelines"]
        direction TB
        P["Test plan selection<br/>Project, plan, suite, case and test point IDs"]
        I["Iteration selection<br/>Project and one test case ID per run"]
        P --> P1["Test plan: self-hosted agent"]
        P --> P2["Test plan: Microsoft-hosted agent"]
        P --> P3["Test plan: Playwright Workspaces"]
        I --> I1["Iteration: self-hosted agent"]
        I --> I2["Iteration: Microsoft-hosted agent"]
        I --> I3["Iteration: Playwright Workspaces"]
        P1 --> R["Reusable Playwright runner<br/>Download, validate and execute workbooks"]
        P2 --> R
        P3 --> R
        I1 --> R
        I2 --> R
        I3 --> R
    end
    C -->|"Queue one of three plan pipelines"| P
    C -->|"Queue one of three iteration pipelines"| I
    R --> O["Pipeline test results and run-report artifact"]
```

Test-plan pipelines also record a result for each selected test point;
iteration pipelines do not update Test Plans results. The launcher passes IDs
to the pipeline; the pipeline downloads the workbook from the Test Case.

## What is hosted where?

| Component | Where it lives | Who sets it up |
| --- | --- | --- |
| Workbook (`.json` or `.xlsx`) | Attached directly to an Azure DevOps **Test Case** work item | Tester or test author |
| [Test Plan Runner web app](https://github.com/tom600x/TestPlanRunnerPlaywright) | Your hosted HTTPS URL (for example, Azure App Service); separate from this repository | Administrator; see the [launcher hosting guide](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#1-open-or-host-the-test-plan-runner) |
| Playwright runner and Azure DevOps pipelines | This repository; runs as a pipeline job | Administrator configures the pipeline and its agent/browser access |
| Browser | Local Chromium on a self-hosted or Microsoft-hosted Windows agent, **or** remote Chromium in Azure Playwright Workspaces | Administrator selects the appropriate pipeline below |

The launcher queues a build pipeline; it does not host the browser or execute
the workbook itself. The pipeline downloads attachments, validates and runs
them, and the plan-based pipelines write a Test Plans result. The case-only
pipelines do not create or update Test Plans results. Each pipeline uses its own `System.AccessToken`, not
the launcher's PAT or Entra token. The supplied pipelines are manual (`trigger:
none`, `pr: none`); no schedule or automatic PR trigger is configured.

## 1. Create the Azure DevOps pipeline

1. In Azure DevOps, open **Pipelines > New pipeline > Existing Azure Pipelines
   YAML file** and select this repository.
2. Choose the plan-based and/or case-only YAML files below for your approved
   execution hosts. Register each desired file as a separate pipeline.
3. Review/edit the YAML defaults for your organization, project, environment and
   infrastructure. Commit the changes to the branch Azure DevOps will use.
4. Configure the agent or workspace as described below, grant pipeline
   permissions, and authorize the service connection if using Workspaces.
5. Configure the hosted launcher's pipeline ID and allowlist, or use the
   pipeline's manual **Run pipeline** form for an administrator smoke check.

| YAML | Execution host | Setup |
| --- | --- | --- |
| [`azure-pipelines-test-plan-self-hosted.yml`](azure-pipelines-test-plan-self-hosted.yml) | Test-plan selection, self-hosted Windows agent, local headless Chromium | Agent must run as a service and have Node.js 22+, npm and Git. YAML currently targets pool `TestSelfHostedAgent` and agent `DevOpsAgentWin11`; edit to match your environment. |
| [`azure-pipelines-test-plan-hosted-agent.yml`](azure-pipelines-test-plan-hosted-agent.yml) | Test-plan selection, Microsoft-hosted Windows agent, local headless Chromium | Installs Node.js 22, dependencies and Chromium for each run; no Playwright Workspace service connection is required. |
| [`azure-pipelines-test-plan-workspace.yml`](azure-pipelines-test-plan-workspace.yml) | Test-plan selection, Microsoft-hosted Windows agent, remote browsers in Azure Playwright Workspaces | Configure an Azure Resource Manager service connection and verify/edit the workspace URL in YAML. No local browser install is needed. |
| [`azure-pipelines-iteration-self-hosted.yml`](azure-pipelines-iteration-self-hosted.yml) | Iteration selection, self-hosted Windows agent, one Test Case ID per run with local headless Chromium | Configure the agent pool and demand as for the test-plan self-hosted pipeline. |
| [`azure-pipelines-iteration-hosted-agent.yml`](azure-pipelines-iteration-hosted-agent.yml) | Iteration selection, Microsoft-hosted Windows agent, one Test Case ID per run with local headless Chromium | Installs Node.js 22, dependencies and Chromium for each run; no Playwright Workspace service connection is required. |
| [`azure-pipelines-iteration-workspace.yml`](azure-pipelines-iteration-workspace.yml) | Iteration selection, Microsoft-hosted Windows agent with remote Playwright Workspaces browsers, one Test Case ID per run | Configure its service connection and the `PLAYWRIGHT_SERVICE_URL` pipeline variable. |

All YAML files use **Windows** and publish JUnit and a run-report artifact
even if a test fails (`succeededOrFailed()`). They do not start the
Test Plan Runner web app or the sample MVC site.

### Pipeline parameters and defaults

The three **iteration/case-only** YAML files accept `testCaseId` (a single positive work
item ID) and `sourceProject`, plus the same `environment` and `scenario`
defaults described below. They do not accept a plan, suite, or test point and
never create or update a Test Plans run. The configured source project defaults
are used for manual runs; the launcher passes its selected project. The
two Workspaces variants also accept `serviceConnection`. All require
`System.AccessToken` access to read the Test Case and its attachments. They
execute each selected attachment using the same XLSX-over-JSON basename
preference as the plan pipelines, fail if the case or workbook is invalid, and
publish pipeline results and artifacts. All six pipelines map
`GREENPORT_USERNAME` and `GREENPORT_PASSWORD` into the execution step. Map any
additional workbook secrets required by `${env:NAME}` in each pipeline's
execution step.

The following parameters apply to the three **plan-based** pipelines:

| Parameter | Required / default | What to set |
| --- | --- | --- |
| `sourceProject` | Self-hosted YAMLs: `DHS-QA`; Microsoft-hosted YAMLs: `DHHS-Testing` | Set to the Azure DevOps project containing the selected cases; the launcher overrides it with the selected project. |
| `testPlanId` | Required; no default | Azure Test Plans plan ID. |
| `testSuiteId` | Required; no default | Suite ID; only direct case members are considered. |
| `testCaseIds` | Default `ALL` | Comma-separated IDs or `ALL` for direct suite members. The launcher passes explicit IDs. |
| `testPointIds` | Required; no default | One point per selected case, comma-separated. Provide points for all cases when using `ALL`. |
| `environment` | Default `local` | Workbook environment name; set to `test` or another name if that is what your workbooks define. `local` is a label, not a requirement to run on a tester's machine. |
| `scenario` | Default `ALL` | `ALL` runs every enabled scenario in each workbook; a name filters to that scenario. |
| `poolName` | Self-hosted YAML only; default `TestSelfHostedAgent` | Must match the fixed pool in the YAML; changing only this parameter does not move the job. |
| `serviceConnection` | Workspaces YAMLs only; default `Tom-MS AppTesting-RG` | Set to an authorized Azure Resource Manager service connection. |

For plan selection, the launcher sends `sourceProject`, `testPlanId`,
`testSuiteId`, `testCaseIds` and `testPointIds`. For iteration selection, it
queues one case-only run per selected case and sends `sourceProject` and
`testCaseId`. Both flows leave `environment` and `scenario` at pipeline
defaults; `poolName` applies only to the self-hosted test-plan pipeline, and
`serviceConnection` applies only to Workspaces pipelines. Configure these
values before sharing the launcher with testers. The Azure DevOps organization
for the pipeline and Test Plans must match: the runner uses `System.CollectionUri`.
The projects may differ if cross-project access is authorized.

## 2. Host browsers on a self-hosted Windows agent

Use this option when browsers should run inside your network on an agent you
manage. The agent must be registered in Azure DevOps and online. The supplied
YAML runs Chromium **headless**; there is no interactive desktop requirement.

### One-time agent setup

1. Run the Azure DevOps agent as a Windows **service** with automatic startup,
   not interactively through `run.cmd`. Check it from elevated PowerShell:

   ```powershell
   Get-Service "vstsagent*" | Select-Object Name, Status, StartType
   # If needed, replace <service name> with the service name reported above:
   Set-Service -Name "<service name>" -StartupType Automatic
   ```

   If it was installed interactively, reconfigure it using your Azure DevOps
   agent's setup process as a service under a dedicated account. Keep any
   service-account credential out of source control and shell history.

2. Install Node.js **22 or later** and npm machine-wide, so the service account
   can see them; restart the agent service to pick up `PATH`. For example:

   ```powershell
   winget install OpenJS.NodeJS.LTS --scope machine
   node --version
   npm --version
   Restart-Service "<service name>"
   ```

   The pipeline does not install Node.js on a self-hosted agent. Check versions
   in a pipeline task as well: your administrator shell may see a different
   `PATH` than the service.

3. Ensure Git is installed and the service account can write to the agent work
   folder, agent home installation cache, npm cache and Playwright browser cache.
   Allow outbound access to Azure DevOps, the application's URL, npm registries
   used by `package-lock.json`, and the Playwright browser download host.

4. If needed, choose a persistent browser cache accessible to the agent service
   account; otherwise Playwright uses that account's default cache:

   ```powershell
   [Environment]::SetEnvironmentVariable("PLAYWRIGHT_BROWSERS_PATH", "C:\playwright-browsers", "Machine")
   Restart-Service "<service name>"
   ```

5. Edit the pool name, `poolName` default/validation and agent demand in
   [`azure-pipelines-test-plan-self-hosted.yml`](azure-pipelines-test-plan-self-hosted.yml) to match your pool and agent.
   The checked-in pool is `TestSelfHostedAgent` and agent is `DevOpsAgentWin11`.
   The YAML uses Windows PowerShell; PowerShell 7 (`pwsh`) is not required.

### Caches and maintenance

- The first run for a selected commit builds an installation under
  `$(Agent.HomeDirectory)\playwright-runner-cache`. Subsequent runs reuse it
  if the commit, lockfile hash, Node/npm versions and platform/architecture
  match. The cache is prepared from a Git archive of the selected commit; the
  checkout must match `Build.SourceVersion`. Incomplete or failed installations
  are not reused. See [`scripts/prepare-agent-install.ps1`](scripts/prepare-agent-install.ps1).
- The pipeline checks Chromium on every run and downloads the revision required
  by the lockfile if missing. Do not install `playwright@latest` to prewarm it;
  that revision may differ. If prewarming manually, run `npm ci` and
  `npx playwright install chromium` from this repository with the service
  account's browser cache and suitable permissions.
- Existing installations are not automatically removed or overwritten. Monitor
  disk usage and remove only obsolete entries when no job uses them. If an
  installation is reported incomplete/damaged, remove that specific entry and
  rerun. Restrict cache write access to the trusted agent account and
  administrators; cache reuse does not detect tampering. Do not share it
  between untrusted jobs.
- The generic runner and pipelines do **not** need .NET. .NET 10 is needed only
  if you separately develop/host the MVC sample or the launcher web app.

## 3. Host browsers in Azure Playwright Workspaces

Use this option for cloud-hosted browsers without maintaining a self-hosted
agent or browser cache. The pipeline still runs the runner and publishes reports
on a Microsoft-hosted Windows agent; only the browser is remote.

1. In the Azure portal, create a [Playwright Workspaces](https://learn.microsoft.com/azure/app-testing/playwright-workspaces/quickstart-run-end-to-end-tests)
   resource (Owner/Contributor role required). Copy its regional browser
   endpoint from **Get Started**.
2. Create an Azure Resource Manager **service connection** in Azure DevOps,
   preferably using workload identity federation. Authorize it for the pipeline
   and grant its identity **Playwright Workspace Contributor** on the workspace.
3. Set the `serviceConnection` parameter default in both
   [`azure-pipelines-test-plan-workspace.yml`](azure-pipelines-test-plan-workspace.yml) and
   [`azure-pipelines-iteration-workspace.yml`](azure-pipelines-iteration-workspace.yml) to that
   service connection name. The test-plan YAML sets `PLAYWRIGHT_SERVICE_URL` directly; edit it
   for a different workspace. The iteration YAML reads `PLAYWRIGHT_SERVICE_URL` from a pipeline
   variable, so define that variable for its pipeline.
4. Ensure the hosted agent can download dependencies from the registries in
   `package-lock.json` and the remote browser can reach the application. The
   pipeline selects Node 22, installs dependencies and builds on each run; no
   browser cache or local browser installation is needed.

The `AzureCLI@2` task signs in to Azure for the pipeline so
`DefaultAzureCredential` can authenticate to Playwright Workspaces. The
workspace service connection is separate from the Azure DevOps build-service
identity used to read Test Cases and write results. Remote browsers cannot
reach arbitrary private hosts by default. The runner exposes `<loopback>` by
default for loopback targets; `RUNNER_EXPOSE_NETWORK` can expose approved
private hosts (for example `*.staging.example.com,<loopback>`). Public URLs
need no extra setup. Browser execution remains sequential; `--headed` does not
show a local window when browsers are remote.

## 4. Configure Azure DevOps access and secrets

The supplied pipelines map `System.AccessToken` for Azure DevOps REST access:

- Grant the pipeline's **build-service identity** permission to read work items
  and attachments and to create/update test runs in the source Test Plans
  project. If the pipeline and Test Plans projects differ, authorize
  cross-project access under the organization's job authorization settings.
- The identity used by the **launcher** is separate: it needs access to both
  projects, **Queue builds**, and Test Management permissions to create/assign
  configurations and points. See the [launcher setup and permissions](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#sign-in-and-check-permissions).
- None of the pipelines needs a personal PAT. The YAML's Azure DevOps REST calls
  use `System.AccessToken`; the workspace service connection is only for Azure
  browser authentication.
- Keep application secrets as **Azure DevOps secret variables** and map them
  into the step's `env:` block under the names referenced by `${env:NAME}` in
  the workbook. They are not automatically copied into the execution step.
  Never put credentials in `.json`, `.xlsx`, source control or pipeline
  parameters. The child runner removes `SYSTEM_ACCESSTOKEN` from its own
  environment.

### Connect the hosted launcher

In the launcher's settings, set `AzureDevOps:PipelineId` to the real Playwright
pipeline ID and `AzureDevOps:AllowedPipelineIds` to any additional approved IDs
in the same pipeline organization/project. Configure `PipelineOrganization`,
`PipeLineProjectName` and `TestConfigurationName` as appropriate. The
[launcher configuration guide](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#configure-your-organization-and-pipeline)
has the exact keys and hosting instructions.

## 5. Understand the `.json` and `.xlsx` inputs

The runner accepts either format directly: they are **alternative
representations of the same workbook**, not two files required per test.
Choose a maintained source and explicitly export the other format when needed;
they do not synchronize automatically. Legacy `.xls` is unsupported.

| Format | Best use |
| --- | --- |
| [`.json` example](examples/state-services.json) | Copilot-assisted authoring, text editing and source-control diffs. Every cell value must be a string, including `"1"` and `"true"`; keep all six top-level arrays, even when empty. |
| [`.xlsx` example](examples/state-services.xlsx) | Editing worksheet rows in Excel. Keep sheet names and headers; use Text formatting for dates, identifiers and leading zeros. Excel dates, formulas, rich text and hyperlinks are rejected. If Excel converts a URL to a hyperlink, remove the hyperlink and keep the URL as plain text. |

Both formats use the same [schema](#workbook-contract-schema-version-1) below.
For step-by-step authoring and a copyable prompt with direct GitHub file URLs,
see the [tester guide](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#3-write-a-good-copilot-prompt)
and [authoring guide](docs/authoring.md).

Attachments belong directly to each **Test Case** work item, not to a plan,
suite or linked work item. If `my-test.xlsx` and `my-test.json` are both
attached, the pipeline prefers `.xlsx`; distinct workbook names all run.
Duplicate filenames in the same format (case-insensitive) or no workbook blocks
the case. The launcher checks attachment metadata; the pipeline validates the
downloaded contents. The launcher also requires a nonblank Test Case action
step; see the [tester attachment instructions](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#5-add-the-test-files-to-azure-devops).

### Optional CLI reference for authors and maintainers

These commands are not required for testers using the hosted launcher and
Azure DevOps. In an authorized environment with Node.js 22+ and npm, run from
this repository root (PowerShell):

```powershell
npm ci
npm run build
npx playwright install chromium
npm start -- template examples\my-walkthrough.xlsx
npm start -- to-json examples\my-walkthrough.xlsx examples\my-walkthrough.json
# Edit the JSON before validating and exporting a new Excel file.
npm start -- validate examples\my-walkthrough.json --env local
npm start -- from-json examples\my-walkthrough.json examples\my-walkthrough-reviewed.xlsx --env local
```

Use `--env test` if that is the workbook's environment name. `validate` checks
configuration and references without opening a browser; only `run` checks
application behavior and locators. Conversion commands refuse to overwrite an
existing destination. The template contains settings/headers only; add an
environment, scenario, elements and steps before validating. Close Excel before
importing/exporting a file it has open. The execution agent does not need
Microsoft Excel installed.

## Workbook contract (schema version 1)

Each top-level JSON array becomes an Excel worksheet, each object becomes a
row, and property names become case-sensitive column headers. The six sheet
names and their headers must remain as below; columns may be reordered.
Entirely blank rows are ignored; physical Excel row numbers are preserved in
reports. The Elements `Frame` header is optional for older workbooks.

| JSON array / Excel sheet | Columns | Purpose |
| --- | --- | --- |
| Settings | `Key`, `Value` | `SchemaVersion = 1`; optional `DefaultTimeoutMs` (default `10000`) |
| Environments | `Environment`, `Key`, `Value` | Named environments and URL/settings keys |
| Data | `Dataset`, `Key`, `Value` | Reusable synthetic inputs |
| Scenarios | `Scenario`, `Description`, `Enabled`, `Tags`, `Datasets` | Scenario names, enabled flags, tags and dataset selection |
| Elements | `Name`, `LocatorType`, `Locator`, `Role`, `Mask`, `Frame` (optional) | Stable aliases, locators and screenshot masking |
| Steps | `Scenario`, `Step`, `Description`, `Action`, `Target`, `Value`, `Expected`, `Screenshot`, `Enabled`, `TimeoutMs` | Ordered actions and assertions |

In [the example](examples/state-services.json), `StateServicesWorkflow` selects
the `synthetic` dataset. The step with `Value = "${data:FirstName}"` uses that
dataset's `FirstName`. The `FirstName` element resolves to the exact label
`First name`. The first `Navigate` step targets `Home`, an environment key
rather than an element.

### Steps and actions

- `Scenario` matches an entry in Scenarios; `Step` is a unique positive integer
  within it. Steps execute in numeric order. `Enabled` defaults to `true`;
  disabled steps are Skipped.
- `Target` names an Elements entry, except `Navigate` names an environment key.
  `AssertUrl` and `Screenshot` do not need a target. `Value` supplies action
  input; `Expected` supplies assertion text/value. Empty `Fill`, `AssertText`
  and `AssertValue` values are supported.
- `Screenshot` is `After` (default), `Failure` or `None`. Screenshot actions
  always capture; failed steps attempt capture even with `None`. Screenshots
  are taken after actions. `TimeoutMs` overrides the default action/assertion
  timeout for one step.

| Action | Input / behavior |
| --- | --- |
| `Navigate` | Target = environment URL key; requires absolute HTTP(S), without embedded credentials; HTTP 4xx/5xx fail |
| `Click` | Click the target |
| `ClickAndAcceptConfirm` | Click the target and accept only a JavaScript confirm dialog whose message exactly matches `Expected`; unexpected dialogs are dismissed and fail the step |
| `Fill` | Value = text; replaces current contents |
| `SelectOption` | Value = exact option label in a native HTML select |
| `Check` / `Uncheck` | Set checkbox/radio state as supported by Playwright |
| `PressKey` | Value = Playwright key expression, e.g. `Enter` or `Control+A` |
| `Hover` / `Focus` / `ScrollIntoView` | Explicit interactions |
| `AssertVisible` | Wait until the target is visible |
| `AssertText` | Expected = exact text with whitespace normalization |
| `AssertTextMatches` | Expected = JavaScript regex source, no `/.../` delimiters or flags; searches by default, so use `^`/`$` for an entire field |
| `AssertValue` | Expected = exact input value |
| `AssertUrl` | Expected = exact full URL (not a regex/glob) |
| `CaptureText` | Value = capture name; Expected = JavaScript regex with exactly one nonempty capture group; waits for matching rendered text and saves the group for later steps in this scenario/dataset run |
| `Screenshot` | Capture page evidence |
| `Download` | Click the target, wait for a file and check its content; Value = `pdf` or `xlsx`; Expected = optional JavaScript regex the file text must match |

`Download` accepts files started from the current page or a new tab, and uses
`TimeoutMs` as the wait for the download to start. A PDF must contain readable
text; an XLSX must contain at least two non-empty rows (a header and data).
Legacy `.xls` is not supported. These checks cannot tell report headings from
report records, so set `Expected` to a value that only real data would contain
when that matters. Text is whitespace-normalized before matching. The report
records the file size and page or row count. The downloaded file is deleted
after the check, because exports can contain personal data.

Playwright auto-waits; assertions retry to their timeout. There is no fixed
sleep, arbitrary JavaScript or silent selector healing. A click passing does not
prove the business outcome; add an assertion. JSON regex escapes must be
escaped (for example `"^Count: \\d+$"`); in Excel enter `^Count: \d+$`.

### Data, environments and locators

- Scenario names are unique. `Datasets` is an optional comma-separated list; each
  dataset runs the whole scenario in an isolated browser context. Without it,
  the scenario runs once. `Tags` is a comma-separated descriptive list.
- Data uses one row per Dataset/Key pair; Environments uses one row per
  Environment/Key pair. Duplicate keys are errors. Select an environment with
  `--env` (default `local`).
- In `Value`, `Expected` and environment values, `${data:Question}` references
  data, `${var:BaseUrl}` references the selected environment and
  `${env:TEST_PASSWORD}` references a process environment variable. Nested
  references are supported; unknown references, missing process variables and
  cycles fail validation. Locators are static and do not interpolate variables.
- After an enabled `CaptureText` step, `${capture:Name}` can be used in a later
  step's `Value` or `Expected`. Each name must be unique within the scenario;
  captured values are isolated to the current scenario/dataset run and are not
  interpreted as further references. The pattern should be anchored when
  matching a whole field. A nonmatch, missing group, multiple groups, or empty
  captured value fails the step and blocks subsequent steps. Captured values
  are not automatically treated as secrets; mask sensitive page elements.
- Locator types: `Role` (exact accessible name; set `Role` to e.g. `button`),
  `Label` (exact label), `TestId` (`data-testid`), `Placeholder` (exact
  placeholder), `Text` (exact rendered text), `Id` (literal DOM ID, not CSS)
  and `Css` (CSS selector). Prefer Role, Label and TestId; locators must
  uniquely identify the intended element.
- For single-level iframe content, set `Frame` to a unique iframe CSS selector
  (for example `iframe#embedded-content`). Blank means the main page. Nested
  iframe chains are unsupported; missing/ambiguous frames fail.
- `Mask = true` masks an element in runner screenshots. Secret references in
  step Value/Expected are also masked automatically; explicitly mask copies
  elsewhere on the page. This is not a complete data-loss prevention boundary.

## 6. Pipeline results and troubleshooting

Both pipelines create a **manual Azure DevOps test run** and record one overall
result per selected test point; existing Test Case steps are not individually
marked. All workbooks for a case must pass for that case to pass. Invalid
workbooks, failed tests or runner errors fail the case; download/runner-launch
errors block it. Failed/blocked cases fail the pipeline. If setup fails before
the test run is created, no Test Plans result is recorded.

| Pipeline | Artifact | Contents |
| --- | --- | --- |
| Self-hosted | `playwright-results` | Per-case folders with `index.html`, `results.xlsx`, `results.json`, `junit.xml`, `playwright-report`, `evidence` and `input.snapshot.json` |
| Workspace | `playwright-workspace-results` | Same report layout; JUnit is also published to the Azure DevOps pipeline **Tests** tab |

Keep the whole report folder together for screenshot links. Run reports can
contain application data; restrict artifact access and retention. Tracing is
off by default; `--trace` can retain unmasked credentials, DOM snapshots and
network data and should not be enabled for unattended runs without review.
Use synthetic data and dedicated non-production accounts.

Common setup failures:

| Symptom | Administrator checks |
| --- | --- |
| No point/result is recorded | Verify the plan, suite, explicit case IDs and one point for every case; inspect pipeline logs for setup errors. The [test points API](https://learn.microsoft.com/rest/api/azure/devops/test/points/list) can list IDs/configurations. |
| Attachment download or result update fails | Check build-service permissions, cross-project authorization and attachment IDs. Do not forward a tester PAT to the pipeline. |
| Browser navigation fails | Verify the application's URL is reachable from the agent or workspace, along with VPN/firewall/TLS access. Do not ignore certificate errors or add fixed sleeps. |
| Workspace authentication fails | Check service-connection authorization, workspace role and `PLAYWRIGHT_SERVICE_URL`. |
| Self-hosted agent cannot run | Check the service, Node/npm `PATH`, Git, package/browser downloads, cache permissions and agent/pool names. |

For tester-facing selection, readiness checks, queueing and results, use the
[launcher README](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#run-from-the-test-plan-runner).

## Development and examples

The generic engine is in [`src`](src); it does not generate per-scenario
TypeScript tests. The [sample MVC application](samples/StateServices/README.md)
is optional and local-only; its complete workbook demonstrates a fictional
workflow with synthetic data. The checked-in workbook's Home URL points at a
public training site; for the local sample, edit a new workbook copy to use
`http://127.0.0.1:5187`. Sample actions are not approval to modify other sites.

```powershell
npm test
npm run test:browser
```

`npm test` covers workbook and report behavior without a browser;
`npm run test:browser` exercises supported actions and status handling with
a temporary fixture (install Chromium first). Version one supports Chromium,
one page per scenario and single-level iframe scoping; nested frames, driving
multiple tabs, file uploads, shared login flows and scheduling are not
implemented. Only execute trusted workbooks against approved targets.
`package.json` overrides ExcelJS's transitive `glob`, `unzipper` and `uuid`
dependencies; retain the overrides when regenerating the lockfile and recheck
workbook import/export, reports and browser execution after dependency changes.
