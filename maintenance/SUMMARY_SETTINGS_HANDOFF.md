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
- Local Chromium is unavailable. Open a draft PR and run the full existing browser and Node/Homebridge compatibility workflows. Resolve failures before reporting readiness.
- PR #48: https://github.com/pponce/homebridge-nest-climate-cntrl/pull/48. Initial compatibility matrix and server/package checks passed. Full browser validation is running.
- Validate the final v0.6.18 candidate, advance main only when green, then verify the GitHub release tag, notes and all assets. Return maintenance/publish-0.6.18.sh in a complete brace block.
- Publisher SHA256: 8a906335b2e3c618194bc3607236dfbcc704f0c6d498acf6fc158050b3c17d05.
