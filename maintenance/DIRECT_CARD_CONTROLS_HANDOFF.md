# Direct card controls and manual takeover

## Objective and state

Make fan Resume available on Overview cards, allow direct thermostat target changes, bypass automatic intervals for intentional temperature changes, and make explicit fan Resume immediately apply Off or the currently eligible speed. Publish stable v0.6.14 on GitHub with release notes and provide the maintainer-run npm publisher. npm publication is not authorized for execution by the agent.

- Repository: https://github.com/pponce/homebridge-nest-climate-cntrl
- Branch: feature/direct-card-controls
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

1. Finish helper checks and review the patch, then publish the feature branch and open a PR to run the existing full CI gates.
2. Fix any CI failures without weakening checks. Record final run URLs and results here.
3. Once all gates pass, fast-forward main to the tested feature commit using an expected-SHA update. The changed release marker triggers the existing gated GitHub release workflow.
4. Verify v0.6.14 is published with the correct tag/commit, changelog-derived notes, package and four helper/checksum assets. Verify helper digest against the pinned bootstrap.
5. Return the GitHub release URL and the complete maintenance/publish-0.6.14.sh Bash block. That script publishes npm latest but does not install or restart Homebridge.
