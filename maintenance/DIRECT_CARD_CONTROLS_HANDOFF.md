# Direct card controls and manual takeover

## Objective and state

Make fan Resume available on Overview cards, allow direct thermostat target changes, bypass automatic intervals for intentional temperature changes, and make explicit fan Resume immediately apply Off or the currently eligible speed. Publish stable v0.6.14 on GitHub with release notes and provide the maintainer-run npm publisher. npm publication is not authorized for execution by the agent.

- Repository: https://github.com/pponce/homebridge-nest-climate-cntrl
- Branch: feature/direct-card-controls, merged through PR #44 into main.
- Remote base: c58254b75696746057e382866d6e4578fedccd1b (main, version 0.6.13).
- Local checkout: /workspace/scratch/6fd4a79c3567/homebridge-nest-climate-cntrl. All work stays here. Local Git history is a synthetic source snapshot; publish changed files onto the actual remote tree and never push the local ancestry or replace submodule gitlinks.

## Completed implementation

- One-time, target-epoch-scoped interval bypass for explicit dashboard/Apple Home room changes and confirmed native manual changes. Sensor bounds, command feedback, controller identity, pauses and subsequent automatic intervals remain enforced.
- Standalone target fields are always visible. Plus/minus sends immediately; typed values use Enter or Set temperature. Drafts survive polling; stale drafts require Cancel; pending requests prevent duplicate sends. Embedded configuration retains its informational thermostat overview.
- Both hosts show Resume on fan Overview cards for explicit pauses and manual overrides. Buttons identify the rule and multi-fan scope, disable during pending requests/offline/unsaved edits, and refresh card state after success or failure.
- Explicit fan Resume owns the off decision and discards the old manual baseline for that resumed run. It immediately chooses current mapped speed or Off and preserves competing-rule priority, fresh inputs, windows and occupancy. Further manual changes cancel takeover and establish a hold. Automatic timed hold expiry retains its existing semantics.
- Version 0.6.14, release marker, public changelog, dashboard documentation, installer and publisher prepared. Publisher bootstrap is maintenance/publish-0.6.14.sh, with helper SHA256 b031e6cd7eab06976c737d13689dbee7a5edfb9fc3199ce3000670ce0ecb47ea.

## Validation

- 188 focused automation/dashboard tests and 49 fan/UI/web integration tests pass locally.
- Source build, required-file verification and syntax/whitespace checks pass.
- Browser fixtures cover immediate steps, typed submission, draft polling, stale controllers, mode/unit constraints, confirmation/errors/timeouts, and card Resume in standalone and embedded hosts.
- Local Chromium wrapper has no browser binary. Full browser execution and supported runtime/package/coverage checks must pass in GitHub CI before release.
- Hardware behavior is not verified. No live Homebridge or npm changes have been made.

## Exact next steps

1. Return the verified GitHub release URL and complete maintenance/publish-0.6.14.sh Bash block. That script publishes npm latest but does not install or restart Homebridge.
2. Investigate the separate live report of an accepted target that remains unapplied. Determine whether a direct Nest/Google Home app target change succeeds before identifying a cloud-write or observation fault. Do not describe v0.6.14 as fixing that unconfirmed-write issue.

## Validated integration checkpoint

- PR: https://github.com/pponce/homebridge-nest-climate-cntrl/pull/44 (merged).
- Tested implementation and main release commit: c7069048c8887189ec0ca40a2ea4f123f126a432.
- Full Test workflow: https://github.com/pponce/homebridge-nest-climate-cntrl/actions/runs/47585271521 (success).
- Standalone server/browser workflow: https://github.com/pponce/homebridge-nest-climate-cntrl/actions/runs/47585271567 (success; optional visual-publication job intentionally skipped).
- All six runtime combinations passed lint, coverage, build, migration and production-package checks. Both browser jobs passed the complete embedded, standalone and reverse-proxy suites.
- Publisher scenarios: 23 passed; installer scenarios: 14 passed.
- Existing main advanced by fast-forward after fresh branch and CI checks. Main test workflow 47585556362 and release workflow 47585556279 completed successfully on the exact tested commit. No npm publication or live device change was performed.

## Published release and remaining live diagnostic

- Published stable latest release: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.14. Draft=false, prerelease=false. Tag and release target both point to c7069048c8887189ec0ca40a2ea4f123f126a432.
- All five assets uploaded. Package SHA256: 8efd139de8cc6d6b5e31ad927a425366d42394a1378e0eab138d6b51b6b29e5e. The publisher asset digest matches the pinned bootstrap.
- Subsequent live report: after a 30-minute automatic interval expired, the plugin requested 72°F and entered feedback recovery. The reported and actual thermostat target remained about 67°F; the dashboard's thermostat update timestamp predated the command. Fresh rule evaluation timestamps can reflect cached Nest readings.
- Code review confirms that recovery refreshes Observe feedback with backoff and does not resend accepted targets. Successful command-path return is separate from thermostat confirmation. The available report does not establish whether the underlying failure is cloud delivery, an unapplied update, or unavailable device observation.
- Asked whether setting 72°F directly in the Nest/Google Home app reaches the physical thermostat. That answer is pending. No new runtime changes were made for this separate report, and release assets remain immutable.
