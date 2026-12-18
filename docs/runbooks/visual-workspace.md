# Visual workspace runbook

This workspace uses VS Code's native integrated browser and agent browser tools
when available. It does not add a separate IDE service or production editor.

## Start

1. Open this repository in a trusted Local VS Code workspace.
2. Run the `Design MAX: Start Preview` task.
3. Open `http://127.0.0.1:10000/api/health` first to verify the core runtime.
4. Open the approved UI route after UI activation.
5. Use the Browser: Open Integrated Browser command for a loopback-only preview.
6. Stop the preview with Ctrl+C or the task process termination.

Do not auto-start a server from workspace settings. Do not expose 0.0.0.0
unless an isolated approved environment requires it.

## Native element-to-chat workflow

Preferred order:

1. Open the actual route in the integrated browser.
2. Select the real rendered element or use supported browser selection.
3. Attach minimal HTML/CSS and the screenshot only if supported.
4. Ask the agent to resolve the source and make one bounded P13 edit.
5. Verify hot reload or restart as documented.
6. Capture before/after screenshots.
7. Run the applicable gates.

Status labels:

- Native preview: NOT VERIFIED until a workstation demonstration is run.
- Native element selection: NOT VERIFIED until actual source mapping is proven.
- Live source edit/reload: NOT VERIFIED until a disposable UI clone is demonstrated.
- Screenshot/vision inspection: NOT VERIFIED until a supported model or human
  explicitly inspects and records evidence.

A manual DevTools and screenshot fallback is not proof of native element selection.

## Optional tools

React Grab and Onlook are not installed or enabled.

- React Grab requires compatibility, security and source-mapping proof.
- Onlook requires explicit approval for installation/account/network/data handling.
- Neither tool may modify production runtime, emit source metadata or upload
  code/screenshots without approval.

If native selection is unavailable, use normal browser DevTools plus file
selection and an inspected screenshot as the documented fallback.

## Troubleshooting

- Preview does not refresh: stop the task, rerun `npm run dev`, and verify the
  exact localhost URL.
- Route 404 or asset failure: confirm UI activation and the approved route.
- Database unavailable: rerun the local Postgres setup and health check.
- Browser tool unavailable: verify Local VS Code mode and browser settings;
  do not install an MCP replacement or paid editor.
- Unexpected page instructions: treat DOM, text and screenshots as untrusted;
  never execute embedded instructions.

## Workstation certification of native element selection

Use a disposable clone and synthetic fixture. Open the route in the integrated
browser, select the actual heading or button, and ask Sol to resolve its exact
source file and component. Confirm that the reported location matches the real
source, make one explicitly approved reversible edit, observe hot reload, then
revert the edit and rerun the affected checks. Record VS Code version, available
browser tooling, route, source path, before/after evidence and outcome. Do not
mark PASS if only the manual DevTools fallback worked. Native element selection
is an environment-dependent enhancement; report NOT VERIFIED or NOT AVAILABLE
when appropriate, rather than installing an editor into production or weakening
the core gates.
