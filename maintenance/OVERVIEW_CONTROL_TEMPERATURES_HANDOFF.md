# Overview control temperatures and fan off curve

## Objective

Show Nest temperature and the selected control-sensor average distinctly in Overview, including the collapsed climate-rule summary. Plot a fan rule at zero when its run condition is off, with actual feedback shown independently.

## Repository and branch

- Repository: pponce/homebridge-nest-climate-cntrl
- Base: main at a416c8b766e3a870314324e2c4fc363949fb4ce4 (package 0.6.15)
- Work branch: feature/overview-control-temperatures; PR #46
- Local workspace is a partial synthetic Git snapshot. Preserve real remote ancestry through connector tree/commit/ref operations; never push local ancestry.

## Completed implementation

- Thermostat cards label the Nest reading and show a separate control-sensor average, sensor count and rule name. A single input is labeled as a sensor temperature.
- Collapsed controller summaries include the same reading and desired room target.
- Readings come from current engine evidence, not unsaved drafts. Missing/stale selected inputs show Unavailable; paused, restoring or ambiguous controllers do not claim to drive a sensor average.
- Fan curves include a dashed zero-speed segment using the engine's run demand, start threshold and turn-off gap. The dot and feedback ring coincide at zero when both indicate Off.
- HVAC-gated curves also show zero while the HVAC condition is false. Reported power is independent of rule demand, preserving manual holds, restored settings and feedback delays.
- Shared UI changes apply to standalone and embedded Homebridge dashboards. No execution-engine or configuration changes. GitHub v0.6.16 is requested; npm publication is performed by the maintainer using the provided script.

## Validation and next steps

- Passed 25 focused Node tests: fan-curve-view, fan-speed and temperature-controller-view.
- Dashboard module syntax and shared embedded-asset build passed.
- Browser regression checks cover collapsed summaries, both temperature units, mobile layout, zero-marker alignment and both hysteresis states.
- Local browser execution is blocked: Chromium executable is absent and browser downloads are denied by network policy. Run the existing GitHub dashboard browser workflow and review its results before merging.
- Hardware behavior has not been tested; these changes only affect display.
- Release metadata, changelog, installer and npm publisher are prepared for 0.6.16.
- Next: finish GitHub checks, advance main with an expected-head lease, wait for the release workflow, verify the v0.6.16 release assets and checksums, then return the complete maintenance/publish-0.6.16.sh block.
- No npm publication or live installation by the agent.
- Publisher SHA256: ae580e6a9f255538e3ef552e6e7e82302e38c7042bf40826a3dae46ca3b2d883.
