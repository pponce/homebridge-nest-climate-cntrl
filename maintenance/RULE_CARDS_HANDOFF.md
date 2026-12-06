# Collapsible climate rule cards

## Objective and authorization

Show temperature, room-fan and occupancy rules as collapsible cards with useful summaries and immediate Pause/Resume actions. Use actual rule names instead of generic editor headings. The maintainer explicitly requested a separate GitHub release with changelog and release notes, then a matching npm publication script. Do not publish npm from this environment.

## Repository and state

- Repository: pponce/homebridge-nest-climate-cntrl.
- Published base: v0.6.16 at 02f7d38f12b4a699b2be26779377f4e0ad2a0c4f.
- Work branch: feature/collapsible-rule-cards. It includes the v0.6.16 checkpoint documentation commit c9f58edaafa63dc0adc1856af9da78d4f316a3be; main remained on the release commit.
- Workspace: /workspace/scratch/3ab0ef70b540/homebridge-nest-climate-cntrl. Local Git is a partial synthetic snapshot. Publish explicit changed paths through connector trees/commits preserving actual remote ancestry; never push local ancestry.
- PR #47 merged to main at 49c2c33fc6fa10f2d3e38d04f51e79bc4ae2fb17. v0.6.17 metadata, changelog, installer and npm publisher are included.

## Implementation decisions

- Saved rules start collapsed. One editor opens in place; new rules open automatically. Rule names are the card and editor headings.
- Summaries identify equipment, sensor count, target/trigger/speed mode, schedule and measured values. Occupancy cards show logic and hold/delay settings.
- Enable/Disable stages configuration through the existing Save workflow. Pause/Resume and occupancy Home/Away overrides use existing immediate endpoints with availability, busy and unsaved-edit guards.
- Runtime polling updates summary nodes without rebuilding the editor. Invalid editor input must be corrected or discarded before closing or changing rule category.
- Priority drag temporarily collapses the editor for predictable drop geometry and restores it afterward. Keyboard/move controls and saved priority semantics are preserved.
- No execution-engine or device-command logic changes.

## Validation and next steps

- Dashboard syntax, embedded asset build and 25 existing focused fan/controller tests pass locally.
- New shared browser scenarios cover collapsed defaults, per-kind summaries, quick actions, staged enablement, edit retention, unknown engine state and mobile overflow. Existing editor scenarios explicitly open their selected rule.
- Local Chromium is unavailable; browser validation ran through GitHub CI. Release workflow 47713126367 passed all six compatibility jobs and the full browser suite; the release job and complete workflow succeeded.
- Publisher scenarios: 23 passed. Installer scenarios: 14 passed. PR Test run 47712834200 and Standalone climate dashboard run 47712834220 both succeeded. All six compatibility combinations and the complete embedded/standalone/proxy browser suite passed. Browser scenarios explicitly expand cards after configuration loading, select the correct category and scroll drag handles into view.
- GitHub v0.6.17 is published as the latest stable release, with release notes and all five assets uploaded. Tag target matches 49c2c33fc6fa10f2d3e38d04f51e79bc4ae2fb17. Release: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.17
- Package SHA256: 5542618e251a23cee60aad9f1c58ce27d9a13c9897ed80be3062718e465d5190. Publisher SHA256: e9d6358fddb41b28e04859d24e45758454929749551dac83a9687c609e87b72a; matches the bootstrap pin.
- Remaining action: the maintainer runs maintenance/publish-0.6.17.sh to publish the tested package to npm latest, following any sign-in link printed by npm. It verifies registry integrity and prints a report transfer command. No agent-run npm publication or live Homebridge changes.
- Final checkpoint notes are preserved on feature/collapsible-rule-cards. Main and release tag remain on the validated release commit. No known implementation blockers remain; physical device behavior was not changed in this release.
