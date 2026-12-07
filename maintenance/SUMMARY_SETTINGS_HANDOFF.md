# Rule Summary / Settings layout

## Objective

Implement the selected Summary / Settings mockup: compact selectable rules with quick actions on the left, and the selected rule's summary or complete settings in a separate right pane. Supports temperature, room-fan and occupancy categories.

## Repository and work branch

- Repository: pponce/homebridge-nest-climate-cntrl.
- Base main / v0.6.17: 49c2c33fc6fa10f2d3e38d04f51e79bc4ae2fb17.
- Branch: feature/rule-summary-settings.
- Workspace: /workspace/scratch/3ab0ef70b540/homebridge-nest-climate-cntrl.
- Local Git is a partial synthetic snapshot, not remote ancestry. Publish explicit changed paths using connector Git tree/commit/ref operations. Never push local ancestry.
- This task implements the selected design. The maintainer subsequently requested a GitHub release with release notes/changelog and an npm publication script. Version 0.6.18 and the release marker are prepared. Never publish npm from the agent.

## Decisions

- First rule starts selected in Summary. Selecting another card shows its Summary. Selecting the same card preserves the current view. New rules open in Settings.
- Summary and Settings stay in the right pane. The editor stays mounted when switching those views, preserving fields and input searches. Polling updates status and summaries without rebuilding the editor.
- Left cards separate saved Enabled/Disabled state from Active/Waiting/Paused execution status. Pending enablement or other edits are labeled explicitly.
- Enable/Disable stages settings for Save. Pause/Resume acts on the named saved rule without changing selection. Busy, disconnected or unsaved states block immediate actions. Occupancy overrides remain in Summary and in full Settings.
- Drag, keyboard and move-button priority controls remain on temperature and fan cards. They no longer collapse an editor during dragging. Occupancy has no execution priority ordering.
- Invalid visible numeric fields must be corrected or discarded before changing rules, views or priorities.
- Mobile places the detail pane below the compact list. Device commands, rule evaluation and saved configuration formats are unchanged.

## Validation and next steps

- Dashboard syntax, asset build and 25 focused fan/controller tests pass locally.
- Shared browser scenarios cover both application hosts, desktop pane placement, compact card contents, named quick actions, pending enablement, selection, Summary/Settings keyboard navigation, polling and edit retention, invalid input guards, occupancy overrides, mobile layout and new-rule setup.
- Existing editor checks use a shared helper to select a rule and open Settings. Existing priority scenarios still exercise mouse, touch and keyboard ordering.
- Local Chromium is unavailable. Browser validation ran through GitHub CI.
- PR #48: https://github.com/pponce/homebridge-nest-climate-cntrl/pull/48. Merged to main at 4ddd837f21b49e53096bd5929877cb7c569a13d9 after complete validation.
- Final candidate Test run 47728218809 and Standalone climate dashboard run 47728218742 succeeded: all six Node/Homebridge combinations, server/package validation, and the full browser suite. Local publisher scenarios: 23 passed; installer scenarios: 14 passed.
- GitHub release workflow 47728538401 succeeded on 4ddd837f21b49e53096bd5929877cb7c569a13d9. Version v0.6.18 is published as latest stable with release notes and all five assets uploaded. Tag target matches the tested commit.
- Release: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.18
- Package SHA256: d59f622ec20373c42e3dc0a6f9b183c7888517fbc491a37562ebeaaaf8800676. Publisher asset digest matches the pinned bootstrap hash below.
- Next action: maintainer runs maintenance/publish-0.6.18.sh to publish the tested archive to npm latest and verify registry integrity. It prints any login URL and a report transfer command. No agent-run npm publication or live Homebridge changes.
- Final checkpoint documentation is retained on feature/rule-summary-settings. Main and the release tag remain on the validated release commit. No known implementation blockers remain.
- Publisher SHA256: 8a906335b2e3c618194bc3607236dfbcc704f0c6d498acf6fc158050b3c17d05.
