# Temperature control handoff for v0.6.22

## Objective and scope

Keep a user’s desired room temperature independent of automatic Nest compensation and temporary feedback. Work is in `pponce/homebridge-nest-climate-cntrl` on `main`, with release tag `v0.6.22`. GitHub and npm publication are separate steps.

## Implementation and decisions

- The default for Follow rules with no saved preference is `manualTargetBehavior: "exact"`. Explicit `"follow"` selects relative changes. Explicit `"pause"` yields control to Nest. A saved relative selection and an automatically saved relative default have identical data, so preserve both.
- `src/temperature-intent.js` handles precise Google readings, action evidence, command echoes, target history and prolonged heating. `src/climate-automation.js` reconciles these with rule ownership, schedules and recovery.
- Unverified changes hold writes. Request feedback after 30 seconds and pause after 60 seconds if the conflict remains. Keep all selected sensors in the calculation. Missing sensor recovery defaults to five minutes, with a refresh at two minutes and conditional restoration.
- Dashboard and Homebridge settings expose manual choices, recovery time, recent events and a warning after four continuous hours of heating below target.

## Validation and remaining checks

287 local tests passed across climate automation, temperature intent, Google feedback, climate dashboard, heating response, thermostat sensor feedback, sensor setup and web dashboard. Tests cover a 77 °F to 72 °F manual change with a 73.4 °F group average, both directions of a recovery jump, replayed actions, restart, Eco and reconnect. These are simulated checks. Real devices can differ in the action evidence they supply.

## Next steps

1. Verify the Release Climate Cntrl workflow for the release commit, including the six Node and Homebridge combinations, browser checks, packaging and publication helpers. Check the published GitHub release and its checksums.
2. For authorized npm publication, use the tagged `maintenance/publish-0.6.22.sh` from a clean checkout of main. Verify the package integrity and the latest tag in the publisher result.
3. After installation, check each desired rule’s manual choice. On a supported thermostat, select a known target and check Temperature change history for its source and the room target. If Nest cannot confirm the source, review the target and use Resume or set the desired room temperature directly in the dashboard.
