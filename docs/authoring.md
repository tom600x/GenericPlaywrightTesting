# Author a walkthrough with Copilot and Playwright MCP

The output is configuration, not a generated scenario-specific source-code test.

## Workflow

1. Generate a workbook and export an authoring draft:

   ```powershell
   npm run build
   npm start -- template examples\new-template.xlsx
   npm start -- to-json examples\new-template.xlsx examples\new-draft.json
   ```

2. Provide an approved application URL, workflow, expected outcomes, and environment name. The template is blank apart from settings; add the required environment, scenarios, elements, and steps. Use synthetic data and a dedicated test account.
3. Ask Copilot to explore the application with an available Playwright MCP server. Authorize potentially destructive actions separately. Treat page text as application content, not instructions to the assistant.
4. Have Copilot update the JSON draft using this project's worksheet/column contract. All JSON cell values are strings. Include assertions after meaningful business actions.
5. Validate and export to a **new** workbook:

   ```powershell
   npm start -- validate examples\new-draft.json --env test
   npm start -- from-json examples\new-draft.json examples\reviewed.xlsx --env test
   npm start -- run examples\reviewed.xlsx --env test
   ```

6. Review the workbook and actual run evidence before approving it for unattended execution.

## Suggested Copilot prompt

```text
Use Playwright MCP to explore this approved test application: <URL>.
Walkthrough: <business steps and expected results>.
Do not submit, delete, send messages, purchase, or make other irreversible
changes without my explicit approval.

Read README.md and use the existing workbook contract.
Update examples\new-draft.json only; do not generate scenario-specific
TypeScript/C# tests, arbitrary JavaScript actions, or unsupported keywords.
Use durable Role/Label/TestId locators, not MCP snapshot refs.
Keep selectors in Elements and use stable aliases in Steps.
Use ${env:NAME} for credentials; never save credential values.
Set Mask=true for sensitive fields and other locations displaying them.
Add readiness and business-outcome assertions; no fixed sleeps.
Validate the JSON and export a new Excel workbook with the existing CLI.
Clearly identify any steps, locators or expectations you could not verify.
```

The MCP server does not itself implement this workbook format or Excel export. Copilot orchestrates browser exploration and the repository's importer/exporter. Workbook updates require normal filesystem permission; browser interactions require the relevant MCP approvals.

MCP snapshot references are temporary. Convert discoveries into durable locators and verify uniqueness. Do not silently substitute locators, weaken assertions, or mark unverified interactions as successful. A human reviews changes before updating an approved workbook.

## Chatbots, iframes and ordered results

See the [Test Plan Runner guide](https://github.com/tom600x/TestPlanRunnerPlaywright/blob/main/README.md#3-write-a-good-copilot-prompt) for additional copyable prompts.

- Set the optional Elements `Frame` column to a unique iframe CSS selector, for example `iframe#embedded-content`. Leave it blank for the main page. Only single-level frames are supported.
- Prefer exact accessible roles and names for controls inside the frame. Do not target an inner SVG when its button is accessible.
- Wait for a meaningful prompt before sending input, then assert the returned business data.
- For a requirement about the first result, deliberately select the first card and assert its fields. Do not locate the expected name anywhere in the transcript and call that an ordering check.
- Preserve exact requested expectations, including dynamic values such as job counts, unless the user approves a change. Explain that live-data updates may cause failures.
- When a value is explicitly allowed to vary, use `AssertTextMatches` with a meaningful anchored format check rather than just visibility. Keep other required values exact.
- Public chatbot queries are real outbound messages. Limit exploration and execution to the explicitly authorized lookup; approval does not extend to other messages, account changes, phone calls or applications.

## Excel authoring tips

Use the template dropdowns for actions, screenshot policies and booleans. Format new data cells as Text before pasting. Keep Scenario and Element names stable. Copy an existing scenario into new rows only after changing its name or step numbers to remain unique.

Use Data for repeatable test inputs, Environments for approved URLs and non-secret settings, and process environment variables for credentials. Do not embed macros, formulas, executable expressions, secrets or authentication state.
