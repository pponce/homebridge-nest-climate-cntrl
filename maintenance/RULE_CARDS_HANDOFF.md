# Collapsible climate rule cards

## Objective and authorization

Show temperature, room-fan and occupancy rules as collapsible cards with useful summaries and immediate Pause/Resume actions. Use actual rule names instead of generic editor headings. The maintainer explicitly requested a separate GitHub release with changelog and release notes, then a matching npm publication script. Do not publish npm from this environment.

## Repository and state

- Repository: pponce/homebridge-nest-climate-cntrl.
- Published base: v0.6.16 at 02f7d38f12b4a699b2be26779377f4e0ad2a0c4f.
- Work branch: feature/collapsible-rule-cards. It includes the v0.6.16 checkpoint documentation commit c9f58edaafa63dc0adc1856af9da78d4f316a3be; main remained on the release commit.
- Workspace: /workspace/scratch/3ab0ef70b540/homebridge-nest-climate-cntrl. Local Git is a partial synthetic snapshot. Publish explicit changed paths through connector trees/commits preserving actual remote ancestry; never push local ancestry.
- v0.6.17 metadata, changelog, installer and npm publisher are prepared.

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
- Local Chromium is unavailable; validate through the existing GitHub browser workflow and full compatibility matrix.
- Finish publisher/installer scenario tests, open a review PR, fix any failures, then advance main only after successful validation and publish GitHub v0.6.17.
- Verify release/tag target, notes and all five assets; return the full maintenance/publish-0.6.17.sh brace block. No agent-run npm publication or live Homebridge changes.
