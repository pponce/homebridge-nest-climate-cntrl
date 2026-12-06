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
- Local Chromium is unavailable. GitHub browser checks passed for embedded, standalone and reverse-proxy dashboards, responsive layouts and secure sessions.
- Hardware behavior has not been tested; these changes only affect display.
- Release metadata, changelog, installer and npm publisher are prepared for 0.6.16.
- Next: return the complete maintenance/publish-0.6.16.sh block for maintainer-run npm publication.
- No npm publication or live installation by the agent.
- Publisher SHA256: ae580e6a9f255538e3ef552e6e7e82302e38c7042bf40826a3dae46ca3b2d883.

## Published release

- GitHub stable latest release: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.16
- PR #46 merged after all checks passed. Release tag and target: 02f7d38f12b4a699b2be26779377f4e0ad2a0c4f; tree b854a57ae49f00d9c507f4ad0b51e612ffd6e923.
- Candidate Test run 47709697480 and dashboard run 47709697508 passed. All six Node/Homebridge combinations passed lint, coverage, build, migration and package checks.
- Release workflow 47709977680 passed its six runtime checks and browser gate and published all five release assets.
- Local publisher scenarios: 23 passed. Installer scenarios: 14 passed. Focused Node tests: 25 passed.
- Archive: homebridge-nest-climate-cntrl-0.6.16.tgz; GitHub SHA256 b782cac70bbcef527c9acff4d007b720efe14d420aca46dc6315b1b467c048ca.
- Published publisher digest matches the bootstrap pin: ae580e6a9f255538e3ef552e6e7e82302e38c7042bf40826a3dae46ca3b2d883.
- npm was not published by the agent. The script uses browser=false authentication, verifies the exact GitHub archive, updates the existing clean main checkout by fast-forward only, and prints a report-copy rsync command.
