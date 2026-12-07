# Immediate temperature Resume checkpoint

## Objective

Resume paused temperature control at the retained desired room temperature, allowing one immediate bounded Nest adjustment from current selected-sensor readings.

## Repository and branch

- Repository: pponce/homebridge-nest-climate-cntrl.
- Branch: fix/resume-room-target.
- PR: https://github.com/pponce/homebridge-nest-climate-cntrl/pull/50
- Base main / published v0.6.19: 3afefa681215eb25bd5360e3d287b03271ff1743.
- Implementation candidate: 83f77e414b4d94930b374e9eb7809f68bcb88567.
- Local repository is a partial synthetic snapshot. Never push its ancestry; publish only explicit changed files through GitHub tree/commit/ref operations using the remote parent.
- Local files restored from the base commit solely to run automation tests: climate-access, bridge-discovery, climate-dashboard, fan-manual-hold, fan-speed-control, nest-schedules, schedule-learning, temperature-sensor-setup and the automation test suite. These are not new remote dependencies or production changes.

## Changes and decisions

- Resume retains a Follow rule's current roomTarget instead of clearing it. Fixed rules continue using their saved target.
- A genuine paused-to-running transition grants one manual adjustment allowance to the currently eligible winner for that thermostat. Existing calculation and maximum-offset bounds apply.
- Other groups retain their targets without a future interval bypass. Scheduled windows, occupancy and priorities still select the controlling rule.
- Repeated Resume requests for an already-running temperature rule neither reset target tracking nor grant another allowance.
- Subsequent sensor-driven adjustments honor the normal interval. Missing inputs, disconnected Nest, Eco, temperature locks and pending restoration/compensation still prevent unsafe or duplicate writes.
- Explicit saved-target reset and enable-from-disabled behavior are unchanged. The maintainer requested a GitHub release and a matching npm publication script; no agent-run npm publication.
- Changelog entry and matching package, lockfile, release marker, installer and publisher are prepared for v0.6.20.

## Validation

- 175 automation tests pass locally. New scenarios cover target retention, compensated Resume, subsequent interval enforcement, repeated Resume, pending restoration and compensation, missing sensor/connection, Eco/lock and scheduled group handoff.
- Updated previous expectations for Resume target retention and immediate execution; schedule-boundary fixture now explicitly pauses before resuming.
- Syntax and whitespace checks pass. Local ESLint is unavailable; GitHub runs complete lint, coverage and build validation.
- Initial CI identified four test-formatting warnings; corrected with brace-delimited conditionals.
- Final candidate Test run 47734137942 succeeded: all six compatibility combinations and the complete dashboard browser suite passed.

## v0.6.20 release checkpoint

- Release commit / main: 72c075817ac20c35767fa846d3fc8857e1786d8e.
- Candidate Test run 47735661721 passed all six compatibility combinations and the full browser suite.
- Versioned publisher scenarios: 23 passed. Installer scenarios: 14 passed. Bootstrap syntax and diff whitespace checks passed.
- Publisher SHA256: e5a8c552598418c33b0b459db4ef025dfffeffac51b3945daffbbe8a6a4c20c2.
- GitHub release workflow 47735956656 succeeded, including compatibility, browser, package and helper checks.
- Published latest stable: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.20
- Tag points to 72c075817ac20c35767fa846d3fc8857e1786d8e; all five release assets uploaded. Publisher asset digest matches the pinned bootstrap.
- Package SHA256: 967793f41f9510d3b951a74aad8af8452bf9289fc02b036d1927d88da20b2a52.
- PR #50 merged. No implementation or release blockers remain.

## Next steps

1. Maintainer runs maintenance/publish-0.6.20.sh to publish the tested archive to npm latest and verify registry integrity. The full pinned script is provided in the release response.
2. No agent-run npm publication or live Homebridge changes. This final checkpoint remains on the feature branch; main and the release tag remain on the tested release commit.

Preserve the existing untracked maintenance/mockups directory. No hardware validation was performed.
