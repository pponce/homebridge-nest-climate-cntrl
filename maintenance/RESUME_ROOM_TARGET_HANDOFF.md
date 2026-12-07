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
- Explicit saved-target reset and enable-from-disabled behavior are unchanged. No release or npm publication has been performed for this change.
- Changelog entry is under Unreleased.

## Validation

- 175 automation tests pass locally. New scenarios cover target retention, compensated Resume, subsequent interval enforcement, repeated Resume, pending restoration and compensation, missing sensor/connection, Eco/lock and scheduled group handoff.
- Updated previous expectations for Resume target retention and immediate execution; schedule-boundary fixture now explicitly pauses before resuming.
- Syntax and whitespace checks pass. Local ESLint is unavailable; GitHub runs complete lint, coverage and build validation.
- Initial CI identified four test-formatting warnings; corrected with brace-delimited conditionals.
- Final candidate Test run 47734137942 succeeded: all six compatibility combinations and the complete dashboard browser suite passed.

## Next steps

1. PR #50 contains the tested implementation and this checkpoint. No known implementation blockers remain. Version remains 0.6.19 until a new release is requested.
2. For a release, merge the tested change with updated version, release marker, changelog section and matching installer/publisher helpers; validate and verify GitHub tag/assets, then provide the maintainer the pinned npm publication block. Never publish npm automatically.

Preserve the existing untracked maintenance/mockups directory. No hardware validation was performed.
