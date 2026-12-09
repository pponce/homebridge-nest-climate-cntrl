# Heating learning evidence and evaluation checkpoint

## Objective and authorization

Implement all six requested improvements: retained cycle history, independent detection of restrictive compensation limits, independent sensor evidence, Nest-step-aware recommendations, collection diagnostics, and before/after evaluation. The maintainer authorized a GitHub release with changelog and release notes and requested a matching npm publication script. Do not publish npm from the agent.

## Repository and branch

- Repository: pponce/homebridge-nest-climate-cntrl.
- Workspace: /workspace/scratch/3ab0ef70b540/homebridge-nest-climate-cntrl.
- Branch: feature/heating-learning-evidence. PR #51.
- Base main/v0.6.20: 72c075817ac20c35767fa846d3fc8857e1786d8e.
- Main release commit: 8f70eb9de4f7eb9927a8b6b1e2fd260a0e2acc8e. PR #51 merged.
- Local Git is a partial synthetic snapshot. Never push its ancestry; transfer only changed files via connector Git tree/commit/ref operations with the actual remote parent.

## Implementation

- src/heating-tuning.js shares the unchanged production target calculation plus step-aware advice and comparison calculations.
- src/heating-response.js stores version 2 history, retaining completed cycles across desired-target and time-zone changes. Cycles retain their own target. Compatible version 1 history is matched and migrated; unmatched setups explicitly restart observation.
- Separate sensor confidence: 30 usable minute buckets and 30 observed minutes in retained 48h samples, fresh data, median deviation <=0.5 C and >=75 percent consistent direction. Heating cycles are not required. Sensor advice preserves the current interval.
- Existing 6-cycle/3-day/48h thermal threshold remains for interval advice. Variable offsets preserve the saved adjustment while interval advice can still be shown.
- Recommendations account for actual Nest C/F steps and maintain the existing recommendation ceilings, explicitly indicating insufficient ceiling. Starting Fahrenheit advice permits real steps.
- UI displays restrictive/no-compensation warning, under-target inability to request heating, sustained observations, persistent cycle counts and exclusion/reset reasons.
- Applied recommendations save only the selected rule limits and create a before/after comparison. Baseline is the previous 24h retained controlled observations; after coverage matches baseline, minimum 60min. Tracks below/above target, mean absolute error, peak overshoot and limited time. Uses 0.25 C tolerance, excludes gaps, invalid reads, restarts, inactive control, target/limit transitions. A continuity segment prevents counting short invalid gaps. Another limits change stops evaluation. No causal claim or automatic application.
- API validates current effective Follow target and stale recommendation/config IDs. Apply never sends equipment commands. Storage errors remain visible.
- Version 0.6.21 prepared in package, lockfile, release marker, installers, publisher, changelog and public docs.
- Publisher SHA256: 2f214463ea3a9db7bcfd65e9c34da0b5ab2a8bbd7c827608b8668b9d87d81fba.

## Validation

- 200 local heating-response and automation tests pass, including the Fahrenheit 72 F/71 F/0.9 F trap, daily targets, migration, partial cycles, idle learning, caps, stale reads, comparison continuity and Apply authorization.
- Dashboard syntax and asset build, diff whitespace, bootstrap syntax pass.
- Publisher scenarios: 23 passed; installer scenarios: 14 passed.
- Browser scenario extended for independent sensor advice, restrictive warning, persistent progress, explicit Apply, unchanged interval and insufficient comparison baseline, with desktop/mobile screenshots.
- Initial candidate CI found five indentation warnings; corrected. The next check required a reviewed coverage floor for the new module. Measured coverage is 95% lines, 89.09% branches and 100% functions; floors are 95/88/100. Initial full browser suite passed. Final candidate checks passed: Test 48403230164 and Standalone climate dashboard 48403230539. Release workflow 48403781647 passed all six compatibility combinations, full browser suite, package validation and installer/publication helper checks. GitHub release v0.6.21 is published and is latest, with five uploaded assets. Its tag points to the exact validated main commit.
- Local ESLint and Chromium unavailable; use GitHub CI for complete lint/build/coverage/browser validation. No physical hardware validation.

## Published release and remaining work

- Release: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.21
- Tag/main release commit: 8f70eb9de4f7eb9927a8b6b1e2fd260a0e2acc8e.
- Package SHA256: 222e5994bab3ca2b1e675742846672816edc9b654671db8046d2274fc566cf6a.
- All five assets uploaded: package, installer, migration preflight, publisher and SHA256SUMS.
- npm has not been published by the agent. The maintainer can paste maintenance/publish-0.6.21.sh into Bash to publish the tested GitHub package as npm latest. It verifies checksums and prints an SSH-compatible authentication link if needed.
- After installation, observe sensor evidence and diagnostics. Sensor advice needs fresh consistent coverage; the thermal interval still needs qualifying complete cycles. Before/after evaluation begins only after an explicit recommendation application. Previously discarded data cannot be reconstructed.
- No unresolved automated check failures. Hardware behavior requires observation on an installed system.

Preserve maintenance/mockups. Reproducible temporary implementation scripts and logs were removed. This internal handoff is retained on the feature branch separately from the tested release commit.
