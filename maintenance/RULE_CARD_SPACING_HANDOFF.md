# Rule-card spacing release checkpoint

## Objective

Inset the selected rule title highlight from the outer card outline, and publish v0.6.19 on GitHub with release notes, changelog and a matching maintainer-run npm publication script.

## Repository and branch

- Repository: pponce/homebridge-nest-climate-cntrl.
- Branch: fix/rule-card-highlight-spacing; PR #49.
- Base v0.6.18: 4ddd837f21b49e53096bd5929877cb7c569a13d9.
- Validated release candidate / main: 3afefa681215eb25bd5360e3d287b03271ff1743.
- Local repository is a partial synthetic snapshot. Do not push local ancestry; use GitHub tree/commit/ref operations with the remote parent.

## Completed changes and decisions

- Add 6px padding inside temperature, fan and occupancy rule cards. Keep outer selection outlines and unclipped drag/drop indicators.
- Outer purple outline indicates selection for the detail pane; Active badge independently indicates execution state.
- Update package, lockfile, release marker, installer and publisher to 0.6.19.
- Add changelog-derived release notes and maintenance/publish-0.6.19.sh.
- Publisher SHA256: 6142eaee653c1d0b44399f65aef3bffeab605e13b784f97f8b40d947f7561273.
- No device-control or configuration behavior changes. No agent-run npm publication.

## Validation

- Dashboard asset build, diff whitespace and bootstrap shell syntax checks passed locally.
- All 23 publisher scenarios and 14 installer scenarios passed locally.
- Candidate Test 47730569213 and Standalone climate dashboard 47730569219 succeeded, including all six Node/Homebridge combinations and the full browser suite.
- Local Chromium unavailable; browser validation used GitHub CI.

## Release result and next step

- Release workflow 47730859206 succeeded, including compatibility, browser, package, publisher and installer checks.
- Published latest stable: https://github.com/pponce/homebridge-nest-climate-cntrl/releases/tag/v0.6.19
- Tag points to 3afefa681215eb25bd5360e3d287b03271ff1743; all five assets uploaded.
- Package SHA256: 036415b247673f6c61966a80c8799a5ed7d40c4914b72c70cd76b67168f1aaa2.
- PR #49 merged. No implementation blockers remain.
- Next action: maintainer runs maintenance/publish-0.6.19.sh to publish the tested archive to npm latest and verify registry integrity. The agent did not publish npm or modify a live Homebridge installation.
- Checkpoint documentation is retained on the feature branch; main and the release tag remain on the tested release commit.

The untracked maintenance/mockups directory is the earlier approved UI prototype and must be preserved.
