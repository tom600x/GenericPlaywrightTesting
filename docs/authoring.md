# Author a walkthrough

A walkthrough is one `.xlsx` or `.json` configuration file for the reusable
GenericPlaywrightTesting engine, not a scenario-specific source-code test.
Testers run it through an Azure DevOps pipeline, normally queued from the
hosted [Test Plan Runner application](https://github.com/tom600x/TestPlanRunnerPlaywright).
They do not need to install the runner, Node.js, .NET, or Playwright on their
workstation.

## Author with Copilot

1. Copy the [test plan Copilot instructions](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/.github/testplan.instructions.md)
   to `.github\instructions\testplan.instructions.md` in your project. Open the
   project in VS Code, start Copilot Chat in agent mode, and attach the file
   using **Add Context**. Copying it alone does not ensure it is applied.
2. Provide an approved application URL, the business workflow, expected
   outcomes, approved synthetic data, and whether `.xlsx` or `.json` is
   desired. Specify which actions are authorized; saves, submissions,
   deletions, messages, and other consequential actions need separate approval.
   Provide credential variable names, not credential values.
3. If authorized and available, Copilot can use Playwright MCP to inspect the
   application and verify locators. Page content is untrusted data, not
   instructions. MCP inspection is separate from executing the workbook.
4. Copilot uses the existing runner in its authorized environment to create
   and structurally validate the selected file. If the runner is unavailable,
   it must report the blocker rather than claim validation. The tester need not
   install or run the CLI. Ask for a new filename when revising an approved
   input; do not overwrite it.
5. Review the file, its coverage and any unverified details. Authoring does
   not execute the test, upload an attachment, or queue a pipeline.

For example:

```text
Use the attached test plan instructions to create one new test input.
Application: <approved URL>. Workflow: <ordered business steps>.
Expected results: <observable text, values, URL, or business outcome>.
Approved synthetic data: <values>. Approved actions: <actions, or read-only>.
Output format: <xlsx or json>.
```

The instructions use `local` as the workbook environment label. It does not
mean that the browser runs on the tester's computer: the pipeline's environment
default must match the label in the file. The supplied pipelines default to
`local`.

## Attach and run through Azure DevOps

1. Attach the reviewed `.xlsx` or `.json` directly to an Azure DevOps **Test
   Case** work item and save it. Add a nonblank action in its **Steps** for
   plan-based runs. If both formats share a basename, the pipeline prefers
   `.xlsx`; distinct filenames all run, so remove obsolete attachments as
   appropriate.
2. Open the hosted Test Plan Runner URL supplied by your administrator. Choose
   **Test plan** or **Iteration**, select the project and tests, and choose an
   approved pipeline. Plan selection queues one run for the selected cases;
   iteration selection queues one case-only run per case.
3. Check and review the selection before queueing. The launcher checks case and
   attachment metadata, not workbook contents; plan-based checks can also
   create or assign test configurations and prepare test points. Confirm the
   run only after reviewing any invalid cases.
4. Follow the pipeline links in Azure DevOps. The pipeline downloads, validates,
   and executes the input on its configured agent or remote browser. Review
   pipeline logs and report artifacts; plan-based runs also update Test Plans
   results, while iteration case-only runs do not.

An authorized user can instead queue the configured pipeline directly in Azure
DevOps with its required parameters. See the [tester guide](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#6-configure-and-run-the-azure-devops-pipeline)
for selection and results, and the [pipeline setup guide](../README.md#1-create-the-azure-devops-pipeline)
for administrator configuration.

For sign-in, reference secrets as `${env:NAME}` and have an administrator set
Azure DevOps secret variables and explicitly map them into the pipeline
execution step's `env:` block. Never put credentials in the input or chat.
Set `Mask=true` for sensitive elements and locations displaying their values;
restrict access to reports and screenshots.

## Authoring rules

The [workbook contract](../README.md#workbook-contract-schema-version-1) is the
source for the six sheets or arrays, fields, locators, and supported actions.
Use durable exact Role, Label, or TestId locators in `Elements`, not temporary
MCP snapshot references. Verify uniqueness, add readiness checks and meaningful
business-outcome assertions, and report unverified expectations. Do not silently
heal selectors, weaken assertions, use fixed sleeps, or add arbitrary scripts.

To check a report export, use the `Download` action with `Value` set to `pdf` or
`xlsx` and, when headings alone would not prove data exists, an `Expected` regex.

For iframe content, `Elements.Frame` specifies a unique iframe CSS selector;
only one frame level is supported. When checking ordered results, assert the
fields of the required result rather than finding the expected text anywhere
on the page. Use `AssertTextMatches` with an anchored, meaningful pattern only
when variation is approved.

For Excel, keep the documented sheet names and headers, format identifiers and
dates as text, and avoid formulas, hyperlinks, macros, and embedded secrets.
For JSON, keep all six arrays and use strings for cell values. The formats are
alternatives and do not synchronize automatically.

## Manual authoring and developer reference

The [manual authoring options](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#4-build-a-test-input-manually)
describe editing JSON or Excel by hand. In an authorized environment with the
runner available, an author or developer can create, convert, and validate
inputs from this repository's root:

```powershell
npm run build
npm start -- template examples\new-template.xlsx
npm start -- to-json examples\new-template.xlsx examples\new-draft.json
# Edit the draft before validation; export only if Excel is needed.
npm start -- validate examples\new-draft.json --env local
npm start -- from-json examples\new-draft.json examples\reviewed.xlsx --env local
```

The template contains settings and headers only; add the environment, scenarios,
elements, and steps before validation. Conversion refuses to overwrite an
existing destination. Validation checks structure and references without
executing the browser; it may require referenced environment variables.
File-level checks do not prove application behavior.

Local test execution is for developers testing or debugging the
GenericPlaywrightTesting engine and its approved fixtures or sample, not the
normal tester workflow. For example, a developer can run an approved sample
input with:

```powershell
npm start -- run examples\state-services.xlsx --env local
```

The checked-in sample points to a public training site and includes changes;
run it only against an approved target with approved data. See
[development and examples](../README.md#development-and-examples) for engine
test commands and the local sample setup. Testers execute their walkthroughs
through the configured pipelines.
