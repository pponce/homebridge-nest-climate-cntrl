<!-- Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE. -->
## v0.6.29

**Thermostat command confirmation and Nest Protect connection monitoring**

- HomeKit waits for Nest to accept mode, temperature and fan changes. If a command fails, the plugin sends no temporary change to other controllers or automations. This also covers heating and cooling thresholds, display units and humidity controls.
- In Auto mode, adjust the heating and cooling thresholds separately. HomeKit rejects a temperature field that the current mode cannot apply.
- Child lock reports a failed command to Apple Home. Homebridge logs success only after Nest accepts the change.
- If account renewal fails while the current session remains open, each Nest Protect has five minutes to report smoke, carbon monoxide or connectivity data. A silent Protect reports a fault on both sensors and retains its last alarm values. Login retries and updates from other devices do not extend its deadline.

No configuration changes are required. See [thermostat commands](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.29/README.md#thermostat-commands-in-apple-home) and [Nest Protect connection status](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.29/README.md#nest-protect-connection-status).

## v0.6.28

**Nest accessories wait for live data after a restart**

- After Homebridge restarts, cached thermostats, Heat Links and Nest Home/Away sensors report a communication error to Apple Home until their own data arrives. This also applies to temperature and humidity sensors, fans, humidity controls and optional thermostat switches.
- If Google refuses sign-in, unavailable controls reject changes. The plugin does not queue or replay those commands on reconnect.
- Each accessory resumes independently, even when its first readings match the saved values. Existing HomeKit accessory and service identifiers are preserved.

No configuration changes are required. See [No Response after a restart](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.28/README.md#no-response-after-a-restart).

## v0.6.27

**Nest Protect connection status and Heat Link hot water controls**

- When Google rejects a sign-in, Homebridge logs an error with the account name and recovery steps. HomeKit marks the affected Nest Protect smoke and carbon monoxide sensors as inactive with a fault. The plugin keeps the last alarm values until new readings arrive.
- Homebridge preserves the existing HomeKit service layout when it restores cached Protect accessories. Sensors without a fault indicator report a communication error. The connection warning clears only after the plugin receives current smoke, carbon monoxide and connectivity readings from that Protect.
- Heat Link waits for the thermostat to accept hot water boost, temperature and display unit changes. If a command fails, Homebridge logs the error and HomeKit keeps the previous value.

Existing installations need no configuration changes. See [Nest Protect connection status](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.27/README.md#nest-protect-connection-status).

## v0.6.26

**Nest Protect connection faults and Heat Link command errors**

- When an account loses authorization, the plugin marks its Nest Protect smoke and carbon monoxide sensors as inactive with a fault in HomeKit. It preserves the last reported alarm values. Cached Protect accessories also start in this state until fresh readings arrive.
- Homebridge logs rejected sign-ins at error level with the account name, error code and recovery steps. A successful sign-in alone cannot clear the connection fault. The plugin waits for fresh smoke, carbon monoxide and connectivity data from each Protect.
- Heat Link waits for the thermostat to accept hot water boost, temperature and display unit changes. If a command fails, HomeKit receives a communication error and keeps the previous value. Homebridge logs the failed operation.

Existing installations need no configuration changes. See [Nest Protect connection status](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.26/README.md#nest-protect-connection-status).

## v0.6.25

**Automatic recovery after a temporary Nest heating target change**

- In **Follow thermostat and schedule** mode, the rule keeps your room target while it checks an unexplained Nest change. After one minute it pauses adjustments. Control can resume automatically when Google confirms the previous Nest heating target and the active rule has current readings.
- A connection refresh can finish checking a pending manual adjustment. Google’s acceptance and confirmation are combined only when they describe the same action.
- **Temperature change history** distinguishes the Nest heating target from the room target. Verification events show the reported source, action time when available, confirmation status and the reason a change could not be verified.
- Select **Keep paused until I resume** to take manual control during recovery. User pauses, fixed-target overrides, failed commands and the **Pause after bridge restart** setting still require **Resume**.

Existing installations need no configuration changes. Saved pauses can recover when the rule history identifies an unverified change and Google confirms the previous heating target. See [room targets and recovery](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.25/WEB_DASHBOARD.md#room-target-modes-manual-changes-and-nest-schedules).

## v0.6.24

**Automatic Nest temperature refresh and clearer thermostat cards**

- After 15 minutes without a temperature report, the bridge requests fresh data even when the dashboard is closed. Devices sharing a Google account share a refresh. Unconfirmed requests retry after 1, 2, 4 and then 5 minutes until a report arrives.
- Choose **Refresh now** on a waiting thermostat card to check again between automatic retries. A new report clears the warning even when the temperature stays the same.
- Temperature rules hold the current Nest target when the thermostat’s own reading or a selected Nest reading reaches 15 minutes old. Automatic adjustments resume with fresh readings when the rule is eligible. Heating-response learning excludes stale readings.
- Thermostat cards show temperature report age separately from device activity. The status message has a dedicated row so the temperature caption, humidity and timestamps stay readable on phones and desktops.

Existing installations update without configuration changes. See [temperature updates and recovery](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.24/WEB_DASHBOARD.md#temperature-updates-and-recovery).

## v0.6.23

**Recover Nest account connections and see when readings were last confirmed.**

- Google sign-in retries temporary failures, including HTTP 400, 401 and 403 responses without an explicit credential rejection. Repeated client errors gradually slow to one attempt every 15 minutes. An explicit rejection such as `invalid_grant` stops automatic retries.
- Select **Reconnect** in the account warning or under **Settings → Account connections** to sign in again with the saved credentials for one account. This works in Homebridge and the standalone dashboard without restarting the bridge.
- Account warnings show the failed step, a safe error code and the next retry time or the action needed. The Homebridge log records the failure and recovery without including provider response bodies or credentials.
- Losing authorization clears the live connection indicator. Temperature rules wait for fresh device data and distinguish account issues from a thermostat waiting for feedback or reporting offline.
- Thermostat cards identify last known readings during disconnection and flag temperature readings at least 15 minutes old. Rule details include the date and time of the last device update.

## v0.6.22

**Choose how a manual Nest change affects the desired room temperature.**

- **Set the desired room temperature** is the recommended default in Follow mode. A confirmed manual selection of 72 °F sets a 72 °F room target. Nest can still show a different target while compensating for the selected sensors.
- Choose a relative adjustment or pause automatic control under **Climate rules → Temperature → Limit thermostat adjustments**. Explicit manual preferences are preserved.
- Temperature rules use precise Google readings and check the source and time of a change. They retain the room target through temporary feedback changes, command echoes and recovery. An unexplained change holds automatic writes and pauses control for review if it persists for one minute.
- **Sensor recovery time** allows 2–30 minutes for missing readings to return. The default is five minutes. Restoration requires a reachable thermostat and a confirmed setting still owned by the rule.
- Review the last 32 target and recovery events per rule in the dashboard. A warning identifies four uninterrupted hours of heating below the desired room temperature.

## v0.6.21

**Heating learning with retained history, independent sensor evidence and visible results.**

- Completed heating cycles retain their own desired room target and survive normal target and time-zone changes. Compatible saved history is migrated; interrupted cycles and setup resets have persistent explanations.
- Sensor-difference learning can recommend compensation after 30 minutes of usable observations without waiting for heating cycles. It keeps the existing update interval and requires explicit Apply.
- Compensation warnings identify restrictive limits and temperature-step rounding, including cases where rooms are below target but the allowed Nest target cannot request heat. Recommendations use Nest’s actual C/F steps and identify adjustment ceilings.
- Heating-response evidence separately recommends update intervals from complete cycles. Variable sensor differences preserve the existing adjustment limit while allowing an interval suggestion.
- Observation progress shows cycle counts, current phase, reset reasons, exclusion counts and timestamps.
- Applied recommendations start a persisted before/after comparison of room error, below-target time, overshoot and adjustment-limited time. Gaps and inactive control do not count; insufficient evidence and confounding conditions are explained.

## v0.6.20

**Resume temperature control at the last desired room temperature.**

- Resume retains a Follow rule’s last desired room temperature and permits one immediate sensor-based Nest target adjustment within the configured adjustment limit. Fixed rules use their saved room target.
- Further automatic adjustments follow the normal minimum update interval. Repeated Resume requests on a running rule do not bypass that interval, and other scheduled groups receive no deferred bypass.
- Current sensor readings, Nest connectivity, target confirmation, Eco, temperature locks, rule windows, occupancy conditions and priority still determine whether control can run. Pending restoration and compensation commands are not repeated.

## v0.6.19

**Clear separation between rule selection and card content.**

- Temperature, room-fan and occupancy cards keep their tinted title area inset from the outer selection outline in both dashboard hosts, on desktop and mobile.
- The purple outline identifies the rule selected for the Summary / Settings pane. The separate **Active** badge identifies a rule currently in effect.

## v0.6.18

**Compact rule selection with a dedicated Summary / Settings pane.**

- Select temperature, room-fan and occupancy rules from compact cards beside a dedicated detail pane. Cards show saved enablement, execution status, pending changes and quick Enable/Disable and Pause/Resume actions.
- Use **Summary** for the selected rule’s target, readings, conditions and execution reason, or **Settings** for its complete configuration. Switching views preserves edits; new rules open in Settings. On phones, the detail pane follows the rule list.
- Temperature and fan priority ordering supports drag handles, keyboard shortcuts and move buttons while keeping the selected rule’s settings in the detail pane. Enable/Disable and ordering changes apply through Save; immediate controls require saved settings and available automation.

## v0.6.17

**Manage climate rules from compact, expandable cards.**

- Temperature, room-fan and occupancy rules appear as separate cards, collapsed by default. Each card shows its saved rule name, execution status and useful configuration and live-reading summaries.
- Expand a card to edit its settings in place. The editor heading uses the rule name. New rules open for setup, and polling preserves open settings and edits.
- Temperature summaries identify the thermostat, selected sensors, target mode, measured room temperature and current room target. Fan summaries show selected fans, run thresholds or HVAC conditions, speed mode, sensor average and run window. Occupancy summaries show input logic, motion hold, Away delay and combined presence.
- Enable or disable a rule from its collapsed card, then use **Save changes** to apply it. **Pause** and **Resume** act immediately on saved, available rules. Occupancy cards also offer one-hour Home/Away overrides.
- Unsaved changes and unavailable automation disable immediate controls. Cards clearly identify changes awaiting Save and show the current execution reason.
- Temperature and fan rules retain drag, keyboard and move-button priority ordering. The same card layout works in the standalone dashboard and Homebridge settings.

## v0.6.16

**See the temperatures driving room control and the fan rule’s off range at a glance.**

- Overview thermostat cards label **Nest temperature** separately from **Control sensor average**, with the selected sensor count and active rule name. Single-sensor rules show **Control sensor temperature**.
- Collapsed climate-rule summaries show the measured control temperature and **Desired room target**. The physical Nest target remains separately identified.
- Temperature-based fan graphs include a dashed **Off · 0%** segment where the run condition is off. The rule dot and reported-state ring align at zero when the fan also reports Off.
- Fan graphs honor the start threshold and turn-off gap. Within that gap, the curve follows the rule’s retained run state. Heating/cooling-triggered rules show zero while their HVAC condition is clear.
- Actual fan feedback remains separate from rule demand so manual holds, other rules, restored settings and pending commands stay visible. Missing or stale selected sensor readings are shown as unavailable.
- The same displays are available in the standalone dashboard and Homebridge settings. These changes do not alter temperature-control calculations or fan commands.

## v0.6.15

**Keep Nest status connected through account credential refreshes.**

- Start a fresh Google status stream whenever account authentication replaces its connection. Thermostat readings, reported targets and heating state continue updating in the dashboard and Apple Home after routine token renewal.
- Cancel a pending reconnect from the retired stream and retain the existing Nest REST subscription. Late responses or completion from a retired Google stream cannot overwrite the replacement's state.
- Temperature rules can receive target confirmation and finish feedback recovery through the replacement stream. Accepted temperature commands are not resent as part of recovery.
- Regression coverage exercises account renewal with both an active stream and a stream awaiting reconnect, fresh target delivery, stale callback rejection, and duplicate-subscription prevention. Physical-device validation remains separate from automated tests.

## v0.6.14

**Direct thermostat controls and immediate return to fan automation.**

- Change the target directly on a standalone thermostat card. The − / + buttons apply a 1°F or 0.5°C change; type an exact temperature and press Enter or **Set temperature**. Pending requests, unsent values, Celsius/Fahrenheit units and Heat • Cool limits remain visible and validated.
- Apply intentional room-target changes immediately from the dashboard and optional Apple Home room display. Confirmed manual changes from Nest or native Apple Home control can also reconcile the sensor adjustment immediately. The minimum interval governs subsequent automatic adjustments. Adjustment limits, pending device confirmation, Eco, locks, paused rules and controller checks still apply.
- Resume a paused fan rule directly from its Overview card, including manual fan holds. The button names the rule and identifies when it affects multiple fans. Failed requests remain actionable; offline or unsaved configuration disables immediate controls.
- On explicit **Resume**, re-evaluate the current run condition and take over the fan: switch it Off when no eligible rule requests it, or apply the current configured speed when the condition is met. The prior manual speed is not restored when that resumed run ends. Resume bypasses the automatic fan interval once; later manual changes still suspend automation. Competing rules, occupancy, time windows and device confirmation remain respected.
- Reload the dashboard after installing. Existing settings and accessory pairing are retained. Validation covers the supported Node/Homebridge matrix, coverage, package installation, dashboard hosts, mobile layouts and publication helpers. Physical devices have not been hardware-verified.

## v0.6.13

**More adaptable schedule learning and clearer thermostat settings.**

### Schedule learning
- Learn heating preferences from intentional temperature choices on separate local dates, grouping nearby times and giving more influence to recent choices. Use weighted agreement to handle conflicting preferences and propose a temperature that was actually selected.
- Adjust the learning rules under **Settings → Thermostat settings → your thermostat → Schedule learning · advanced settings**. Choose separate weekdays, weekday/weekend groups or one daily routine, and tune the observed-day minimum, history window, recency weighting, time similarity, time rounding, temperature similarity and required agreement. Field help explains each setting; temperature differences follow your Celsius/Fahrenheit preference. Changes apply without restarting.
- Count repeated edits on the same date once for each time group. Retain up to 90 days and 500 observations, with a default evidence window of 42 days. Scheduled changes, plugin compensation and Eco events do not train the preference learner; leaving a temperature unchanged does not count as approval.
- Protect user-created schedule entries during automatic application. Automatically update only nearby entries previously saved and confirmed as plugin-learned; conflicting user entries require approval. Show supporting observation counts, weighted agreement and review requirements with each suggestion.

### Thermostat settings and navigation
- Group each thermostat's settings in its own bordered card, collapsed by default. The summary shows heating type, temperature-rule count, response observation, Apple Home temperature-display preference and optional Apple Home features. Draft changes update the summary and show an unsaved indicator.
- Keep heating guidance, advanced schedule learning and Apple Home controls visibly contained within their thermostat. Give Apple Home controls their own bordered section. Cards expand independently and remain open through edits and saves. Invalid fields reopen their containing sections for correction.
- Explain what heating-response observation measures and how its recommendations interact with Nest True Radiant, Early-On and Heat Pump Balance. Observation remains advisory and changes rule tuning only through **Apply to this rule**. Nest retains equipment timing; the plugin's interval and adjustment limit bound changes to Nest's target.
- Place **Climate rules** above **Sensors & fans** in desktop navigation and the compact menu.

### Updating and validation
- Reload the dashboard after installation. Existing configuration and accessory pairing are retained. Learning settings do not enable automatic application; automatic application remains opt-in. User schedule entries are preserved unless replacement is explicitly approved.
- Release validation covers lint, test coverage, six supported Node/Homebridge combinations, package installation, embedded/standalone/reverse-proxy dashboards, mobile layout, and installer/publisher success and failure paths. Physical thermostat behavior and True Radiant coordination have not been hardware-verified.
- The GitHub release includes the tested package, installer, npm publisher and checksums. The maintainer-run npm publisher verifies the package before publishing to **latest** and does not install it or restart Homebridge.

## v0.6.12

**Room-temperature target modes, editable Nest schedules and optional preference learning.**

### Temperature rules
- Choose **Follow thermostat and schedule** or **Maintain fixed room temperature** under **Climate rules → Temperature → your rule → Room target mode**. Follow mode starts from confirmed thermostat intent and adopts confirmed scheduled targets. Fixed mode maintains the value entered in **Fixed room temperature**.
- Both modes use the selected sensors and averaging, adjustment limit, minimum update interval, rule priority, occupancy conditions and time windows. Existing rules retain their configuration compatibility and current room target across restart and eligible rule changes.
- While a fixed rule is selected, pause plugin learning and automatic application without erasing their saved preferences. On supported thermostats, request Nest Auto-Schedule off and wait for confirmation. Existing weekly entries remain; fixed rules retain their own room target when those entries run. Direct Nest or Apple Home target changes pause fixed control; **Resume** restores the fixed target. Edit fixed temperatures in Climate rules.
- Temporarily suspend temperature control during Eco and recover automatically when Eco ends and current feedback permits. **Require Resume after Eco** provides an optional manual recovery policy. Explicit pauses and conflicting changes to mode, lock or active sensor still require review.

### Schedules and learning
- View Nest Auto-Schedule, edit weekly Heat/Cool/range entries in Fahrenheit or Celsius, and request clearing of editable temperature schedules from each Overview thermostat tile. Turning Auto-Schedule off stops Nest learning and preserves existing weekly entries.
- Temperature rules request Nest Auto-Schedule off by default on supported thermostats. Enabling it displays a warning about room-average compensation influencing Nest learning. Fixed rules and plugin automatic application require Nest Auto-Schedule off.
- **Plugin learning** suggests heating entries after similar intentional room-target choices on three separate dates for the same weekday and half-hour. It uses supported dashboard and Apple Home changes; scheduled changes, Nest Auto-Schedule edits, compensation and Eco events do not train it.
- Approve suggestions individually, or opt into **Plugin auto-apply**. Automatic application defaults off, explains that it turns Nest Auto-Schedule off, and waits for confirmed Off before saving qualifying entries. It runs with the dashboard closed, preserves unrelated schedule entries and pauses while a fixed rule is selected. Learned entries are saved into Nest's heating schedule; Nest executes them.
- Confirm writes only after fresh matching Nest feedback. Preserve drafts across refreshes and unrelated schedule changes, reject conflicting edits before saving, and retain failed or uncertain requests for review without automatic replay. Provide redacted write-response diagnostics and faster dashboard confirmation polling.

### Overview and feedback
- Show **Loading dashboard…** while checking the saved web session. Open the dashboard for an authenticated session, show sign-in only when required, and offer **Try again** if the session check cannot reach the dashboard.
- Keep thermostat tiles in a stable alphabetical order and refresh live status when returning from Climate rules.
- Show **Temperature schedule** as a bordered, collapsible section below **Temperature controlled by**. Keep separate **Nest Auto-Schedule**, **Plugin learning**, and **Plugin auto-apply** badges visible when collapsed: green for On, muted red for Off, amber for Paused, Waiting or Needs attention.
- Show **Plugin Temp Rule** in green during active control and amber between updates, with an explanation of the minimum update interval. Controller details and Coming up identify the selected target mode.
- Add a separate **Off · 0%** row to fan graphs. The reported-state marker shows Off even when a fan retains its previous speed. The running-speed curve remains separate from the condition that turns the fan on or off; unknown feedback does not imply Off.
- Require current-session Google feedback after reconnects, clear explicitly invalid readings, preserve omitted fields in partial updates and ignore retired Observe callbacks. Sensor and Home/Away status use current-session feedback.

### Updating and validation
- Reload the dashboard after installation. Existing accessory pairing is retained. Plugin automatic application remains opt-in. An already-paused temperature rule requires **Resume** once; future Eco periods use its selected recovery policy. Nest Auto-Schedule is not automatically reenabled when a fixed rule ends.
- Release checks cover lint, automated regression tests, coverage, builds, six supported Node/Homebridge combinations, both dashboard hosts, package installation and installer/publisher failure paths. Automated tests do not establish physical thermostat behavior; device-specific schedule clearing and the complete automatic-application flow still need live validation.
- The GitHub release includes a checksummed package, installer and npm publisher for the **latest** channel. See the [dashboard guide](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.6.12/WEB_DASHBOARD.md) for setup and usage.

## v0.6.11

- Clarify the temperature-based fan speed fields and help: the calculated percentage rises between the configured temperatures, while mapped fans change physical speed at their mapped boundaries.
- Show the percentage curve's start and maximum temperatures beside each fan's first mapped speed-change temperature. Update these explanations with draft settings and selected units, and identify ranges that allow only one physical setting.
- Label mapped table output as Command sent to fan and explain the stable percentage used within each setting. Fan control calculations and saved rule settings retain their behavior.

## v0.6.10

- Add a temperature-based speed graph directly to Overview fan cards, with a current room-average guide, calculated curve point and separate reported-setting marker.
- Draw reachable mapped settings as steps within the rule's minimum and maximum. Show the percentage curve and supported setting when a complete mapping is unavailable. Follow the selected Fahrenheit/Celsius units and resize the graph for compact cards.
- Label pending feedback, update intervals and paused/inactive previews. Hide position markers when current room readings are unavailable, and keep off or out-of-range feedback explicit. Viewing the graph sends no device commands.

## v0.6.9

- Extend manual fan-hold shortcuts to every whole hour from 1 through 8 hours under When to run. Selecting a shortcut fills the duration in minutes; Save changes applies it.
- Indent duration, shortcuts, daily time and related help beneath After a manual fan change, with a subtle vertical guide. Wrap shortcuts across rows on narrow screens.
- Add one Time zone setting beside Temperature units, defaulting to the Homebridge host’s system zone. Scheduled rule windows and daily fan resume times use it; per-rule time-zone selectors are removed. Changes apply without a restart.
- Show up to 10 speed-curve rows per fan. When the selected range is fully mapped and has at most 10 reachable settings, show each physical setting with its temperature interval and requested percentage. Omit speeds outside the rule’s minimum and maximum. Larger sets and unmapped curves use evenly spaced samples.

- Add an optional read-only Big Ass Fans layout audit in the repository maintenance tools. It separates configured bridge caches from backups, identifies duplicated or orphaned light services, and can inspect the live local bridge without changing accessories or access settings.

**Updating:** Existing rule clock times use Settings → Time zone. Check the displayed system zone or select the zone in which those times should apply. Imported Nest schedules retain their thermostat/home time-zone interpretation.

## v0.6.8

- Add optional manual fan hold policies under When to run: Resume only, a duration from 1 minute to 7 days with 1/2/3-hour shortcuts, or the next daily time in a named time zone. All-day rules can respect an evening scene until a chosen morning time.
- Apply a manual hold to every rule sharing that fan. Use the controlling rule’s policy, or the highest eligible rule when no rule controls it. Further detected manual changes restart the hold; feedback within the same mapped physical speed does not.
- Preserve hold deadlines across restarts and recheck fan availability, temperature, occupancy, time windows and priorities before automatic control resumes. Expiry does not force the fan on.
- Show the hold deadline and originating rule in Overview and rule execution details. Changing a saved hold policy starts a new hold for fans already held by that rule; Resume can end it early.
- Keep explicit user pauses, restart-pause preferences, failed commands and conflicting pending feedback separate from timed manual holds. Existing rules default to Resume only.

**Updating:** Choose an automatic-resume policy separately for each fan rule. Recognized saved manual changes without a detection timestamp start their hold when the setting is applied. Ambiguous saved feedback errors require review and Resume. Daily times follow the selected zone: skipped clock times wait for their next occurrence; repeated times use the next occurrence.

## v0.6.7

- Add optional Occupied/Home or Unoccupied/Away requirements to temperature and fan rules under When to run. Select an individual occupancy sensor or a combined presence rule; combined outputs include motion holds, Away delays and manual presence overrides.
- Evaluate presence before dependent rules, require both the time window and occupancy condition, and preserve rule priorities. Unknown or unavailable occupancy cannot establish Home or Away. Release owned settings when the condition clears and resume when it matches again.
- Recover delayed fan speed and power feedback automatically without repeating accepted commands. Tolerate separate power and speed reports, retain pending ownership across restarts, and compare settled speeds using saved fan mappings for both speed and power-only rules.
- Distinguish fan feedback recovery from conflicting settings. Update accepted commands when confirmed, keep conflicting device changes suspended for review, and show fan execution details without unrelated Nest room-target text.
- Give rule setup sections larger, stronger headings. Align thermostat readings, humidity rows and controls across adjacent Overview cards, including cards with a desired room target and an additional reported Nest target.

- Make the runtime graph expand with the neighboring schedule card, keep its legend and coverage details at the bottom, and resize chart geometry without stretching labels. Show an explicit message when observed days contain no heating or cooling.

**Updating:** Existing rules keep their behavior until an occupancy requirement is selected. A fan already suspended by an earlier release still needs one explicit Resume after its reported power and speed have been reviewed; old suspended state does not contain enough command evidence to distinguish a timeout from an intentional change. Subsequent pending feedback can recover automatically. Existing user pauses remain in effect.

## v0.6.6

- Recover automatically from delayed automatic heating-command and Nest schedule feedback. Refresh observation after 30 seconds, back off further refreshes to a maximum five-minute interval, and show Recovering feedback after two minutes while awaiting confirmation. Never resend an accepted heating command as part of recovery.
- Retain pending heating feedback across bridge restarts. Recover saved schedule-confirmation waits when current equipment and schedule checks permit; preserve user pauses, restart-pause preferences, failed commands and conflicting Nest settings.
- Follow the current schedule event when another event becomes due during recovery. Ignore late confirmation of a superseded schedule target and retain the normal adjustment interval after confirmation.
- Coordinate refreshes for thermostats sharing an account and allow staggered room-sensor readings to return before restoring targets.
- Show the pending Nest target, confirmation-wait start, automatic-recovery status and next feedback refresh in thermostat details and rule execution status. Identify retained schedule targets while paused or waiting, and label heating requests superseded by a schedule change.

## v0.6.5

- Show compact fan and presence cards with matching icons and the same desktop card width as thermostats. Cards use a single column on narrow phone screens, and expanded details do not stretch adjacent cards.
- Include discovered Homebridge room fans on Overview even when Off or without a climate rule. Show current power, speed and saved mapped setting independently of rule activity; identify unavailable readings and retain known fans when a bridge drops out during the dashboard session.
- Refresh fan cards as source discovery completes. Keep live fan status separate from the saved rule explanation and retain expanded details across refreshes.
- Show Home & away only when a presence rule is saved. Keep disabled rules and rules awaiting engine feedback visible; raw presence sensors alone do not show this section.

## v0.6.4

- Show each rule-assigned room fan on Overview with reported power and speed, the selected rule, individual temperature inputs, their average, run thresholds, speed calculations and pending feedback.
- Explain combined presence with each source’s current contribution, last observed activity, motion holds, Away delay and manual overrides. Identify unavailable inputs and retain the distinction between current and last-known status.
- Expand thermostat rule details with sensor readings, the room average, temperature compensation and adjustment limits, target origin and update timing.


- Add optional manual speed-range mappings to individual fans in Sensors & fans. Add or remove labeled inclusive ranges, validate overlaps and bounds, and save without restarting the child bridge.
- Use configured mappings in fixed-speed and temperature-based rules, speed previews, feedback confirmation, manual-change detection and restoration. Avoid redundant commands within a physical setting; preserve native fan capabilities and rule command limits. Fans and percentages without mappings retain their normal behavior.
- Make the selected thermostat and mode prominent in Coming up. Show only relevant heating/cooling schedule targets in chronological order, explain the active climate rule’s effect, and provide accessible schedule help.
- Move Nest sensor-selection diagnostics to Settings → Diagnostics & troubleshooting.

This release also includes the v0.6.3 Nest feedback recovery and requested-versus-reported target diagnostics below. Existing accounts, rules and accessory identities are preserved. Fan mappings are optional and empty by default.

## v0.6.3

- Refresh Nest observation once when an accepted automatic heating target remains unconfirmed for 30 seconds. Keep the original temperature command and update interval; do not resend the command.
- Continue temperature-group control when matching Nest feedback returns. Wait for room sensors during recovery, preserve manual target changes, and pause if confirmation remains unavailable after two minutes.
- Distinguish a feedback timeout from a conflicting Nest target. Show the requested target, latest reported target and last device-update time, including while a group is paused.
- Report heating commands as awaiting confirmation, confirmed or unconfirmed so the execution status reflects the command outcome.

## v0.6.2

- Remove unsupported camera, doorbell and floodlight implementations, video assets, camera-only protocol definitions and streaming dependencies from the source and published package.
- Preserve the Nest climate integration and pinned HomeKitDevice, HomeKitHistory and fetchWrapper libraries.
- Include upstream acknowledgments at the end of the README, third-party notices and bundled-library license texts in the distribution.
- Verify production-package installation, required notices and the absence of camera/media code in the compatibility checks.

Existing Nest Climate Cntrl installations retain their settings and accessory identities.

## v0.6.1

- Enable Homebridge’s native Save button for restart-required configuration edits, including accessory and connection settings. Keep those edits staged until Homebridge saves them and offers its bridge restart prompt.
- Apply live climate settings with the interface’s Save changes button. Preserve the standalone dashboard’s Save and Restart child bridge flow.
- Validate staged settings, preserve credentials and bridge identities, and clear drafts on discard. Save the optional web login separately from connection configuration.

## v0.6.0

- Schedule temperature groups and fan rules using start days, start/end times, and a named time zone. Overnight windows are supported. Always is the default for all-day operation, including existing rules.
- Reorder temperature groups by dragging or using keyboard controls. The highest eligible group controls each thermostat; handoffs preserve the original target, minimum update interval, and temporary desired room temperature.
- Pause temperature automation across all groups for a thermostat, including the optional pause after manual target changes. Restart recovery selects the currently eligible window after equipment checks.
- Show Scheduled, Standby, Waiting, and active control states in both the Homebridge configuration interface and standalone dashboard. Fan windows preserve priority, manual overrides, and bounded restoration behavior.


## v0.5.4

**Account setup within the climate interface.**

- Manage Nest/Google credentials and optional web access from **Menu → Accounts & web access**, directly below Settings, using the shared responsive layout.
- Open account setup on first install when no usable account is saved. Open Overview on later visits, including when the bridge is temporarily unavailable.
- Configure the first web login before starting the bridge. Web access remains off by default, and the Homebridge interface works independently.
- Save account settings with **Save changes**, preserving climate rules, device settings and bridge identity. Keep edits visible when saving fails or configuration changes elsewhere.

## v0.5.3

**Compact navigation for Homebridge and mobile.**

- Use a collapsed Menu button in Homebridge Settings and on narrow standalone web screens. Navigation opens over the page, highlights the current page and closes after selection, outside interaction or Escape.
- Give climate settings and rule editors the full available width. Preserve the desktop dashboard sidebar and retain unsaved edits when switching between wide and narrow layouts.
- Keep navigation colors readable with Homebridge themes and in light or dark mode, with keyboard navigation and touch-friendly controls. The standalone mobile menu includes Sign out.

Saved accounts, climate rules, web access settings and accessory identities are preserved.

## v0.5.2

**Homebridge climate configuration interface.**

- Load the shared climate interface using JavaScript assets supported by Homebridge Config UI X. Settings, climate rules and sensor discovery work within Homebridge without enabling standalone web access.
- Keep connection setup accessible if climate interface assets cannot load, with guidance to reopen Settings or refresh Homebridge.
- Validate the installed package's shared interface and exercise embedded settings with Homebridge's restriction on additional HTML documents.

Saved accounts, climate rules, web access settings and accessory identities are preserved.

## v0.5.1

**Configured startup and resilient climate services.**

- Keep the plugin inactive until a usable, non-excluded Nest or Google account is configured. No dashboard listeners, automation timers or discovery start without an account, even when standalone web access is requested.
- Keep standalone web access off by default. Homebridge Settings remains available for account setup and opens the connection form when the climate runtime is unavailable. Configure an account, save and restart the bridge before setting up optional web access.
- Handle missing or malformed platform configuration with a logged message instead of an uncaught exception. Catch startup failures, clean up partially started services and retain native thermostat integration when optional climate services cannot start.
- Complete remaining shutdown steps if a component fails, and prevent services from starting after shutdown is requested. Log unexpected configuration-request, cached-accessory and Apple Home status-update failures without exposing their error contents.
- Clarify the climate feature set, independent project maintenance and supported device scope in the README. Project funding links point to pponce's GitHub Sponsors and PayPal.

Existing configured installations retain their saved web access setting, climate rules and accessory identities. This release does not enable standalone web access automatically.

## v0.5.0

**Nest Climate Cntrl: room temperature groups, fan automation and a live climate dashboard.**

- Adjust temperature directly on a standalone dashboard thermostat card using an inline editor with plus/minus controls, a numeric field, Apply and Cancel. Active climate rules edit the desired room temperature and show the adjusted Nest target separately. Native control and paused rules edit Nest heating/cooling targets, including both limits in Heat • Cool mode. Celsius and Fahrenheit are supported.
- Temperature commands show the requested target while checking feedback for up to 30 seconds. Failed or unconfirmed commands show the last reported setting. Stop waiting dismisses the check without reversing a command already sent. Stale edits, unsupported modes, Eco, lock, offline devices and invalid target ranges are checked before dispatch.
- Combine selected Nest and Homebridge temperature sensors using an equal average. Heating rules apply bounded target adjustments while retaining Nest's built-in control sensor. Confirmed built-in selection works when optional room-sensor scheduling metadata is absent. Missing or conflicting active-sensor feedback prevents compensation.
- Manual Nest target changes move the group's desired temperature by the same increase or decrease by default. Each rule can instead pause after a manual change. The optional per-thermostat Apple Home room-temperature display shows the group reading and desired target; it defaults off. Direct room-target edits retain the group and its adjustment interval.
- Previously active temperature and fan rules recover after a bridge restart once current readings and equipment checks pass. Explicit pauses remain paused. Pause after bridge restart is optional and defaults off. The overview distinguishes native control, active rules, waiting conditions and paused rules.
- Run Homebridge room fans by temperature or Nest heating/cooling activity. Choose the last setting, a fixed speed or a bounded temperature-based speed curve. Order competing rules by dragging them, with keyboard controls also available. Manual fan overrides suspend automatic control until Resume.
- Combine Nest Home/Away, motion and occupancy into a separate Climate presence accessory using any/all logic, motion holds and an Away delay. Timed Home/Away overrides are available; combined presence does not change Google's Home/Away or Eco state.
- Review heating response and tuning recommendations for the selected heating type, with local observations, confidence and explicit Apply controls.
- Homebridge Settings and the standalone dashboard share climate settings, source discovery, rule editors, help, previews and execution status. Temperature action editing appears only in the standalone dashboard. Eco commands use optimistic feedback with a bounded confirmation wait.
- The optional dashboard supports direct HTTPS, direct HTTP or HTTPS through a local reverse proxy, with separate sign-in, authenticated commands, CSRF protection, responsive layouts and light/dark themes. Weekly schedules and observed runtime remain available.
- Retain supported Nest thermostats, associated room sensors, Heat Links, Protect and native Home/Away, plus compatible legacy Google refresh-token authentication. Optional Apple Home Eco and HVAC fan timer switches default off.

Existing Nest Climate Cntrl installations update normally. Moving from Nest Accfactory or Plus requires a fresh Climate child bridge and Apple Home pairing; follow [Migration](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.5.0/MIGRATION.md). This climate edition does not expose cameras, doorbells, floodlights, Yale locks or weather. See the [dashboard guide](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/v0.5.0/WEB_DASHBOARD.md) for setup, controls and rule behavior.

[Support development](https://github.com/sponsors/pponce) · [Report an issue](https://github.com/pponce/homebridge-nest-climate-cntrl/issues)

# Nest Accfactory Plus changelog

## v0.4.4

### Nest Accfactory Plus

- Incorporates upstream Nest Accfactory 0.4.4.
- Retains legacy Google OAuth refresh-token authentication for compatible existing credentials. New legacy credentials cannot be generated.
- Preserves the NestAccfactory platform name, original accessory UUID namespace and existing camera identities.
- Packages nested camera modules and updated shared dependencies.

### ⚠️ Compatibility Changes

- Cameras and doorbells now require **FFmpeg 7.1 or newer**, including the video and audio codecs required by the plugin
- Homebridge 2 users must update to **Homebridge 2.4.0 or newer**; Homebridge 1.x remains supported on Node.js 22 and 24
- Added Node.js 26 beta support when using Homebridge 2.4.0 or newer
- Home/Away, Weather, Thermostats, Temperature Sensors and Heat Links now require the Google API to be enabled; Nest REST-only accounts no longer provide these accessories. Weather forecasts continue to use Nest REST polling
- Removed the HomeKit chime switch and the `chimeSwitch` option; configure the indoor chime and Quiet Time in Nest/Google Home instead

### 📹 Cameras and Doorbells

- Fixed a regression caused by a protobuf library update that reconnected NexusTalk cameras when two-way talk ended
- Fixed live view closing when the HomeKit microphone was idle, improving two-way audio availability before and between conversations
- Improved live-view startup time for cameras connected through Google Home and recovery after damaged or incomplete video packets
- Improved cleanup after failed or interrupted streams and recordings, preventing delayed callbacks from stopping replacement sessions or reopening streams after they were closed
- Improved HomeKit Secure Video recording startup and compatibility across software and hardware encoders
- Fixed Raspberry Pi hardware encoder detection and selection, including systems where the encoder is not `/dev/video0`; unavailable or unusable hardware encoders fall back to software encoding [@pace8](https://github.com/pace8)
- Fixed Raspberry Pi streaming failures with some video settings, recordings that would not appear or play in the Home app, and intermittent Raspberry Pi 4 HKSV timeouts [@pace8](https://github.com/pace8)
- Restored camera off/on control through the Home app recording settings after a camera was switched off in the Nest app [#345](https://github.com/n0rt0nthec4t/homebridge-nest-accfactory/issues/345) [@go-faustino](https://github.com/go-faustino)
- Fixed standalone Nest Cam battery devices being identified as wired floodlight cameras
- Restored camera activity polling and corrected Google camera event handling, including vehicle and package events
- Default to two simultaneous live viewers per camera; `maxStreams` supports one to four viewers independently of HKSV recording
- Added `ignoreIndoorChime` to allow HomeKit doorbell alerts while the indoor chime is disabled. It defaults to `false`; Quiet Time continues to silence HomeKit doorbell alerts

### 🏠 Accessories and Controls

- Fixed Home/Away status failing to update in the Home app or incorrectly showing Away during startup
- Fixed weather accessories sometimes failing to appear during startup and restored regular weather updates
- Improved accessory discovery when device details arrive across separate updates, including thermostats, Heat Links, Protects, locks and cameras
- Fixed thermostat Off changes made in the Nest app not appearing correctly in HomeKit
- Fixed thermostat humidity controls and readings when heating/cooling was off or humidifier and dehumidifier capabilities changed
- Fixed temperature sensor active status not updating when the thermostat selected a different sensor
- Corrected fan and hot-water timer deadlines and initial thermostat and Heat Link values
- Improved external Daikin thermostat controls, including switching fan or dehumidifier operation off and keeping controls independent across multiple thermostats
- Failed device commands now report errors instead of updating the plugin's saved state as though the change succeeded

### 🔐 Reliability and Privacy

- Improved account reauthorisation, reconnect handling and shutdown so retired connections cannot restart background work or overwrite current device state
- Improved handling of Nest and Google updates so incomplete or rejected Nest data does not overwrite the preferred Google device state
- Improved support-dump redaction for credentials and personal details, and limited diagnostic collection and output
- Preserved configuration file permissions during legacy migration and restricted access to backups containing credentials

### 🔁 Maintenance

- Updated HomeKit support and dependencies while retaining existing accessory identities and Eve history compatibility
- Improved stream failure diagnostics and expanded automated regression coverage

### Known Issues

- Some newer Nest/Google cameras may use different video sizes or aspect ratios, causing the video to appear slightly cropped or not fill the screen correctly
- Enabling HomeKit Secure Video (HKSV) on battery-powered cameras will significantly reduce battery life
- Motion sensing on wired Nest Protect devices may report incorrect states due to recent firmware changes
- Video from Google Home-hosted streams may be slow to start up


## Upstream release history

# Change Log

All notable changes to `homebridge-nest-accfactory` are documented in this file.  
Pre-release notes for alpha and beta versions are maintained separately in `PRERELEASE_NOTES.md`.  
This project adheres to [Semantic Versioning](http://semver.org/).

### Known Issues

- Some newer Nest/Google cameras may use different video sizes or aspect ratios, causing the video to appear slightly cropped or not fill the screen correctly
- Enabling HomeKit Secure Video (HKSV) on battery-powered cameras will significantly reduce battery life
- Motion sensing on wired Nest Protect devices may report incorrect states due to recent firmware changes
- Video from Google Home-hosted streams may be slow to start up

## v0.4.4 (2026/10/20)

### ⚠️ Compatibility Changes

- Cameras and doorbells now require **FFmpeg 7.1 or newer**, including the video and audio codecs required by the plugin
- Homebridge 2 users must update to **Homebridge 2.4.0 or newer**; Homebridge 1.x remains supported on Node.js 22 and 24
- Added Node.js 26 beta support when using Homebridge 2.4.0 or newer
- Home/Away, Weather, Thermostats, Temperature Sensors and Heat Links now require the Google API to be enabled; Nest REST-only accounts no longer provide these accessories. Weather forecasts continue to use Nest REST polling
- Removed the HomeKit chime switch and the `chimeSwitch` option; configure the indoor chime and Quiet Time in Nest/Google Home instead

### 📹 Cameras and Doorbells

- Fixed a regression caused by a protobuf library update that reconnected NexusTalk cameras when two-way talk ended
- Fixed live view closing when the HomeKit microphone was idle, improving two-way audio availability before and between conversations
- Improved live-view startup time for cameras connected through Google Home and recovery after damaged or incomplete video packets
- Improved cleanup after failed or interrupted streams and recordings, preventing delayed callbacks from stopping replacement sessions or reopening streams after they were closed
- Improved HomeKit Secure Video recording startup and compatibility across software and hardware encoders
- Fixed Raspberry Pi hardware encoder detection and selection, including systems where the encoder is not `/dev/video0`; unavailable or unusable hardware encoders fall back to software encoding [@pace8](https://github.com/pace8)
- Fixed Raspberry Pi streaming failures with some video settings, recordings that would not appear or play in the Home app, and intermittent Raspberry Pi 4 HKSV timeouts [@pace8](https://github.com/pace8)
- Restored camera off/on control through the Home app recording settings after a camera was switched off in the Nest app [#345](https://github.com/n0rt0nthec4t/homebridge-nest-accfactory/issues/345) [@go-faustino](https://github.com/go-faustino)
- Fixed standalone Nest Cam battery devices being identified as wired floodlight cameras
- Restored camera activity polling and corrected Google camera event handling, including vehicle and package events
- Default to two simultaneous live viewers per camera; `maxStreams` supports one to four viewers independently of HKSV recording
- Added `ignoreIndoorChime` to allow HomeKit doorbell alerts while the indoor chime is disabled. It defaults to `false`; Quiet Time continues to silence HomeKit doorbell alerts

### 🏠 Accessories and Controls

- Fixed Home/Away status failing to update in the Home app or incorrectly showing Away during startup
- Fixed weather accessories sometimes failing to appear during startup and restored regular weather updates
- Improved accessory discovery when device details arrive across separate updates, including thermostats, Heat Links, Protects, locks and cameras
- Fixed thermostat Off changes made in the Nest app not appearing correctly in HomeKit
- Fixed thermostat humidity controls and readings when heating/cooling was off or humidifier and dehumidifier capabilities changed
- Fixed temperature sensor active status not updating when the thermostat selected a different sensor
- Corrected fan and hot-water timer deadlines and initial thermostat and Heat Link values
- Improved external Daikin thermostat controls, including switching fan or dehumidifier operation off and keeping controls independent across multiple thermostats
- Failed device commands now report errors instead of updating the plugin's saved state as though the change succeeded

### 🔐 Reliability and Privacy

- Improved account reauthorisation, reconnect handling and shutdown so retired connections cannot restart background work or overwrite current device state
- Improved handling of Nest and Google updates so incomplete or rejected Nest data does not overwrite the preferred Google device state
- Improved support-dump redaction for credentials and personal details, and limited diagnostic collection and output
- Preserved configuration file permissions during legacy migration and restricted access to backups containing credentials

### 🔁 Maintenance

- Updated HomeKit support and dependencies while retaining existing accessory identities and Eve history compatibility
- Improved stream failure diagnostics and expanded automated regression coverage

## v0.4.3 (2026/08/11)

### ⚠️ Compatibility Changes

- Homebridge 2 users must update to **Homebridge 2.3.1 or newer** before installing this release
- Updated Eve history support for Homebridge's new storage system
  - Existing Eve history data remains compatible and is not migrated, rewritten, or lost

### 🛠️ Fixes

- Fixed a Nest × Yale lock startup regression affecting some accessories [@alexis-andino](https://github.com/alexis-andino) / [@DigitalFokus](https://github.com/DigitalFokus)
- Fixed thermostat setpoint changes from HomeKit so heat and cool targets update the correct Nest setpoints
- Fixed Homebridge UI-X validation warnings from optional blank Home/Device placeholder rows [@starlessblack](https://github.com/starlessblack)
- Fixed Heat Link Eve Home history and status handling

### 📹 Camera Streaming Improvements

- Major internal rewrite of camera and doorbell streaming to improve reliability across live view and HomeKit Secure Video
- Improved WebRTC streaming for Google Home-hosted cameras, with smoother live playback and fewer short audio interruptions
- Improved audio/video synchronisation during live camera playback
- Improved handling of brief network jitter, packet reordering, and stream timing drift
- Improved handling of large, high-resolution WebRTC keyframes using bounded limits that adapt to the source resolution and bitrate
- Improved WebRTC video jitter-buffer performance by reducing repeated packet scans, sorting, and queue rebuilding
- Reduced repeated H264 frame scanning and unnecessary keyframe copying when preparing video output
- Added WebRTC connection and media statistics to support dumps, including ICE/DTLS state, candidate details, round-trip time, packet loss, jitter, NACKs, and PLIs
- Improved HomeKit Secure Video (HKSV) startup and decoder compatibility
- Improved stream recovery and reconnect handling for Nest and Google Home camera sessions
- Improved camera handling after Nest/Google credential refreshes, backend redirects, and device migration events
- Reduced ffmpeg timestamp warnings during live streaming and recording

### 🔁 Behaviour Changes / Improvements

- Improved thermostat and Heat Link service updates when optional fan, humidifier, dehumidifier, hot water temperature, or hot water boost features appear or change
- Improved Nest/Google account connection, retry, token refresh, and shutdown handling
- Improved Nest Protect smoke, carbon monoxide, wired/battery, and heat/temperature status handling
- Aligned device naming across plugins for more consistent HomeKit accessory names

### 📦 Dependency Updates

- Updated `chalk` from `5.6.2` to `6.0.0`
- Updated `protobufjs` from `8.0.3` to `8.7.2`
- Updated `werift` from `0.23.0` to `0.24.4`, removing the transitive `werift-ice` and `ip` dependency chain
  
## v0.4.1 (2026/05/07)

### ⚠️ Compatibility Changes

- Minimum supported Homebridge 2.x version is now **2.0.2**
  - Includes Homebridge-side fixes required for reliable HomeKit Secure Video behaviour
  - Earlier Homebridge 2.x releases are no longer officially supported

- Minimum supported FFmpeg version is now **6.1**
  - Older FFmpeg 6.0 builds are no longer officially supported

### ✅ Homebridge 2.x

- Removed the beta tag from Homebridge 2.x support
- Homebridge 2.x is now considered stable and fully supported when running **Homebridge 2.0.2 or newer**

### 🛠️ Fixes

- Fixed handling of Nest Heat Link hot water temperature data [@dhemesbrahma-commits](https://github.com/dhemesbrahma-commits)
  - Prevents HomeKit warnings when hot water temperature is unavailable
  - Hot water temperature controls are now hidden when unsupported by the connected system

- Improved FFmpeg detection and compatibility
  - Better support for macOS Homebrew installations, including Apple Silicon systems
  - Improved automatic FFmpeg discovery across supported platforms
  - Improved handling of custom FFmpeg paths and startup failures

- Improved camera streaming stability and cleanup
  - Fixed ffmpeg process exit handling for live streams, recordings, and two-way audio
  - Helps prevent stale HomeKit camera sessions after unexpected ffmpeg exits
  - Improved cleanup of reconnect, observe, and streaming timers during shutdown and reconnect cycles

- Improved protobuf and gRPC handling
  - Added shared protobuf schema caching to reduce repeated protobuf loading across camera and transport modules
  - Improved stability of long-running Google observe and streaming connections

- Improved HTTP retry handling
  - Retry logic now avoids retrying authentication and client-side failures such as `401`, `403`, and `404`
  - Reduces unnecessary API requests and improves overall reliability

- Improved internal logging and diagnostics
  - Improved handling of failed background API and gRPC requests to avoid unexpected plugin instability

### 📦 Dependency Updates

- Updated `protobufjs` from `8.0.1` to `8.0.3`
- Updated `werift` from `0.22.9` to `0.23.0`

## v0.4.0 (2026/04/30)

### ⚠️ Breaking Changes

- Dropped support for Node.js 20
  - Minimum supported Node.js version is now **22**
  - Node.js 20 is approaching end-of-life and is no longer actively tested
  - This plugin is now tested against Node.js **22 and 24**, aligning with newer Homebridge environments

- **HomeKit Secure Video (HKSV) is now mandatory for all cameras**
  - The `hksv` configuration option has been removed
  - All cameras now expose HKSV capability by default
  - Recording behaviour is controlled via HomeKit settings in the Apple Home app

- Plugin debug logging is now **independent of Homebridge debug mode**
  - Running Homebridge with `-D` will no longer enable debug output for this plugin
  - Debug output is now controlled by the `debug` configuration option (Verbose Logging)

- Weather station configuration is now **per-home**
  - Global `weather` and `elevation` options have been removed
  - Weather settings must now be configured using the `"homes"` array
  - Existing configurations may need to be updated to re-enable weather stations

### ✨ New Features

- Added support for a new `"accounts"` section in `config.json` to enable multiple Nest and Google accounts  
- Added plugin-level **verbose logging** option  
  - Enables debug output without requiring Homebridge debug mode  
  - Verbose log messages are displayed in gray to mirror Homebridge debug mode for easier identification  
- Added `logMotionEvents` option (global and per-device, enabled by default)  
  - Controls logging of motion events for cameras, doorbells, and Nest Protect devices  
- Added support for Nest Hub Max (1st gen, wired)  
- Added new **Home/Away accessory** per structure  
  - Exposes Nest home/away state as a HomeKit **OccupancySensor**  
  - Replaces occupancy reporting previously exposed on thermostat devices  

### ⚙️ Configuration & GUI

- Updated Nest/Google account configuration in the GUI to a combined **Accounts** section  
- Added **Home Settings** section to the GUI configuration  
  - Configure settings for individual Nest or Google homes  
- Added **Device Settings** section to the GUI configuration  
  - Configure global device-level options  
  - Supports per-device overrides  
  - Not all configuration options are exposed in the GUI and may require manual configuration  

### 🎥 Camera & Motion

- Updated camera motion handling — only a single motion sensor is now exposed per camera  
- Improved reliability of camera and doorbell snapshot images  
- Improved camera streaming stability and performance 

### 🔁 Behaviour Changes / Improvements

- Prefer Google API data when a device is available from both Google and Nest APIs
- Disabled weather stations are no longer reported as "excluded" in logs  

### 🛠️ Fixes

- Fixed an issue affecting live view and HKSV recording on migrated Nest/Google cameras  
- Fixed an issue affecting audio talkback on some older migrated Nest/Google cameras  
- Fixed an issue where the Google API observe connection could terminate on slow networks, causing the plugin to stop  
- Fixed an issue where Nest Protect settings would not update when Eve history integration was enabled

### 🧹 Internal Changes

- Refactored core modules to align with the updated base class  
- General code cleanup and stability improvements  

### 📚 Documentation

- Updated `README.md` with documentation for:  
  - `"accounts"` configuration section (`./README.md#Account Configuration`)  
  - Updated `"devices"` configuration section (`./README.md#devices`)  
  - Updated `"homes"` configuration section (`./README.md#homes`)  
  - Verbose logging and Support Dump options  
  - HKSV behaviour (recording is triggered by general motion events and does not support individual recording filters)   

### 📦 Dependency Updates

- Removed `undici` dependancy 
- Updated `protobufjs` from `8.0.0` to `8.0.1`

## v0.3.9 (2026/02/18)

- General code cleanup and stability improvements
- Fixed remaining issues with snapshot handling on some Nest/Google cameras
- Added strict checks to ensure the ffmpeg binary includes all required libraries for streaming from Nest/Google cameras, as per `README.md`
- Added battery level reporting for Nest/Google battery powered cameras (experimental)
- Updated `README.md` with a recommendation for a pre-built ffmpeg binary option
- Refined thermostat mode and temperature adjustments from the Home app

## v0.3.8 (2026/02/06)

- General code cleanup and stability improvements
- Fixed WebRTC streaming issues when a home does not contain any devices [@benbean303](https://github.com/benbean303)
- Fixed an issue where snapshots could appear empty on some Nest/Google cameras
- Added support for Nest Cam Outdoor (2nd gen, wired)
- Added support for Nest Doorbell (3rd gen, wired)

## v0.3.7 (2025/12/17)

This marks the final release of 2025. A huge thank you to everyone who’s used the plugin, reported issues, tested changes, and contributed feedback throughout the year. Your support genuinely helps shape the project.

- Fixed parsing of time values in the configuration file [@currybeast](https://github.com/currybeast)
- Added support for **Nest Cam Indoor (3rd gen, wired)**
- Added support for **Nest Doorbell (2nd gen, wired)**
- Added support for **Nest Thermostat (3rd gen v2)**
- Updated `README.md` with instructions to obtain Google issueToken and cookie using Safari (the only supported method)
- Refined repetitive connection status logging to only appear in debug mode [@MorelloCherry](https://github.com/MorelloCherry)

## v0.3.6 (2025/12/01)

- General code cleanup and stability improvements for Homebridge 2.0 compatibility
- Fixed an issue where hot water temperature control was not exposed for certain Nest Heat Link configurations [@josdegroot] (https://github.com/josdegroot)
- Added support for a new `"homes"` section in `config.json` to enable per-home configuration options
- Updated `README.md` with documentation for the new `"homes"` configuration section (`./README.md#homes`)
- Updated `README.md` to clarify Google authentication requirements, including that the required cookie **should start with `SIDCC=`**
- Removed the deprecated `"elevation"` device-specific configuration option

## v0.3.5 (2025/11/21)

- General code cleanup and stability improvements
- Fixed battery level reporting for Nest Thermostat (2020) 
- Updated instructions for obtaining access token for Nest accounts
- Updated instructions for obtaining issue token and cookie for Google accounts  
- Updated disclaimer in `README.md` to clarify support for official Homebridge installations only
- Added debug logging for thermostat mode and temperature changes received from outside of HomeKit [@MorelloCherry](https://github.com/MorelloCherry)

## v0.3.4 (2025/10/17)

- General code cleanup and stability improvements  
- General typo and grammar corrections  
- Fixed handling of the per-device `"hksv"` setting  
- Fixed thermostat cooling stage 3 checking  
- Fixed thermostat fan state checking
- Fixed periodic camera snapshots when camera is turned off
- Updated camera resource assets

## v0.3.3 (2025/08/23)

- Refined timeout warnings for camera and doorbell snapshot capture  
- Fixed video feed on/off control for HKSV-enabled cameras  
- Fixed battery percentage and transition state reporting for Nest × Yale Locks  
- Fixed handling of the global `"exclude"` device setting  
- Fixed support for `~` (home directory) in the `"ffmpegPath"` option  
- Fixed fan-related errors for Nest Thermostats  
- Improved authorisation handling: Nest/Google login will no longer retry repeatedly on `Unauthorized` or `Forbidden` responses  
- Fans that support only a single speed will now expose **only On/Off**, without the `RotationSpeed` control

### Thanks
Special thanks to [@Edwin](https://github.com/DigitalFokus) for testing and feedback on refinements to Nest X Yale support!

## v0.3.2 (2025/08/09)

- Now Homebridge Verified
- Refactored core to use the updated base class
- Refactored plugins for better codebase separation
- General code cleanup and improved stability
- Improved camera streaming and HKSV recording
- Initial support for video hardware acceleration during recording
- Initial support for Nest x Yale locks (more testing needed)
- Fixed missing audio on newer Nest/Google cameras
- Fixed missing Nest/Google cameras after Google Home migration
- Fixed startup errors caused by invalid thermostat temperature settings
- Fixed doorbell notifications
- Fixed EveHome integration (history recording)
- Fixed interference from other `undici`/`fetch` instances in Homebridge
- Fixed issue when setting device properties via Nest API
- Added support for hot water temperature control on compatible EU/UK thermostats — [see README](./README.md#devices)
- Removed support for using Nest Heat Link devices as room temperature sensors
- Removed standalone Docker version

### Thanks
Special thanks to [@Daniel](https://github.com/no1knows), [@Matthew](https://github.com/mphyde), [@Erik](https://github.com/esille), [@Neil](https://github.com/BertrumUK) and [@Guy](https://github.com/grhall) for testing and feedback on this release!
 
## v0.3.1 (2025/06/16)

- Minor stability improvements affecting standalone docker version

## v0.3.0 (2025/06/14)

- General code cleanup and stability improvements
- Introduced plugin-style architecture for Nest/Google devices
- Updated `README.md` to reflect changes to the `"devices"` section in configuration
- Prevent excluded devices from being restored from Homebridge cache
- Added internal support for selecting active temperature sensor (not yet exposed to HomeKit)
- Fixed loss of custom devices section when using the plugin config UI
- Fixed motion services being recreated when restored from Homebridge cache
- Fixed missing devices for Nest FieldTest accounts
- Added hot water heating boost (on/off) support for compatible EU/UK Thermostats
- Added support for Nest Heat Link devices as room temperature sensors

### Deprecation Notice
- Support for the standalone Docker version of this plugin is planned to be deprecated in an upcoming release. While it currently remains functional, future updates may no longer include Docker-specific build support. Users are encouraged to transition to standard Homebridge installations where possible.

### Known Issues

- Audio from newer Nest/Google cameras and doorbells is currently silent (blank audio output)
- The ip npm package has a known security advisory [GHSA-2p57-rm9w-gvfp](https://github.com/advisories/GHSA-2p57-rm9w-gvfp); this is used indirectly via the werift library

### Thanks
Special thanks to [@Daniel](https://github.com/no1knows) and [@Brad](https://github.com/bcullman) for testing and feedback on this release!

## v0.2.11 (2025/04/17)

- General code cleanup and bug fixes

## v0.2.9 (2025/03/23)

- General code cleanup and bug fixes
- Support for Nest Protect(s) in Google Home app
- Default location to check for ffmpeg binary is now `/usr/local/bin`
- Logs Nest Protect(s) self testing status

## v0.2.5 (2024/12/10)

- Fix for dropped sub modules.. Do not know why!

## v0.2.4 (2024/12/10)

- Fix for camera video stream when audio disabled

## v0.2.3 (2024/12/06)

- General code cleanup and bug fixes
- Fix for HomeKit Secure Video recording for migrated camera/doorbell to Google Home

## v0.2.2 (2024/10/05)

- Improved handling of configuration file with docker/standalone version
- Warning about the use of legacy configuration options with docker/standalone version

## Known Issues

- Audio from newer Nest/Google camera/doorbell devices is still blank
- npm package [ip](https://github.com/advisories/GHSA-2p57-rm9w-gvfp) has severity issue. This is being used in external library (werift)

## v0.2.1 (2024/10/05)

- HomeKit support for multiple speeds on thermostat(s)
- Audio library in docker release went walkabout. Added back in

## Known Issues

- Audio from newer Nest/Google camera/doorbell devices is still blank
- npm package [ip](https://github.com/advisories/GHSA-2p57-rm9w-gvfp) has severity issue. This is being used in external library (werift)

## v0.2.0 (2024/10/04)

## Breaking Change

Unfortunately, from version **0.2.0**, I've made some breaking changes in the code to help move forward with the project. 
So, what does this mean for you, the end user.
1) You'll need to remove all previously discovered devices from HomeKit before adding them back in after upgrading to this version
2) If using Homebridge version, remove any cached acccesory data associated with this plug-in
3) If using docker/standalone version, remove the 'persist' folder
4) Re-add devices to HomeKit once version upgraded
5) Any HomeKit Secure Video recordings will be lost
6) Will need to re-configure camera streaming and notification options
6) Any automations will need to be re-created in HomeKit
7) History in EveHome app will be lost

Apologies for this change, as I can understand what an inconvience and frustration it will be :-(

## Changes

- General code cleanup and bug fixes
- Common configuration between Homebridge plug-in and docker/standalone versions
- Seemlessly allow Nest/Google devices to be migrated between Nest <-> Google Home apps

## Known Issues

- Audio from newer Nest/Google camera/doorbell devices is still blank
- npm package [ip](https://github.com/advisories/GHSA-2p57-rm9w-gvfp) has severity issue. This is being used in external library (werift)


## v0.1.9 (alpha)

- General code cleanup and bug fixes
- Aligned version numbering to old Nest_accfactory repo
- Audio talkback support for newer Nest/Google camera/doorbell devices

## v0.0.7 (alpha)

- General code cleanup and bug fixes
- Updated streaming/recording support for newer Nest/Google camera/doorbell devices
    - No incoming audio, just video stream

## v0.0.6 (2024-09-14)

- Fix for two/way audio starting on non-enabled HKSV camera/doorbells

## v0.0.5 (2024-09-13)

- General code cleanup and bug fixes
- External dependancy reductions, dropped pbf and axios libraries
- Nest Cam with Floodlight support with light on/off and brightness control
- Fixed issued with setting range temperatures on Nest Thermostat(s)

## v0.0.4 (2024-09-07)

- Camera/Doorbell support for snapshots and live video re-introduced
- HomeKit Secure Video recording support re-introduced
- Should support Nest Thermostat 4th Gen (untested)
- *might* have finally resolved audio sync issues with live video and recording
- Depending on the libraries present in ffmpeg binary, we limit functionality for camera/doorbells
    - missing libspeex = no two-way audio
    - missing libfdk_aac = no audio
    - missing libx264 = no streaming/recording
- Cleanup fix for when removing a camera/doorbell from Nest/Google
- Fix for virtual weather device when missing configured city and/or state details
- Fix for retrieving data from Nest systems when using both a Nest and Google accounts
- Initial support for newer Nest/Google camera/doorbell devices (streaming/recording - coming)

## v0.0.1 (2024-08-27)

- Inital re-coding from Nest_accfactory code base. These projects will now share a common code base
- Camera/Doorbell support currently removed will re-worked






