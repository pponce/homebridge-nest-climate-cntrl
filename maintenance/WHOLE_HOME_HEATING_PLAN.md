# Whole-home heating optimization

**Proposed feature for future consideration.** The controls below describe a design to build and test. The worked examples use illustrative readings.

**Goal — Help each zone reach its own desired room temperature on time, accounting for heat already in the building and the influence of other zones.** A home can have a native Nest downstairs at 70°F and a four-sensor rule upstairs at 72°F. No downstairs rule, common target, outdoor sensor or weather subscription is required.

The first useful deliverable is an answer to a practical question. *If the downstairs thermostat is already calling for heat, how warm will the upstairs bedrooms be in an hour?* Show the prediction, how well similar predictions have held up and what would happen under ordinary control. Give the optimizer permission to change targets only after it can justify a particular adjustment.

| Read this section | Decision it covers |
| --- | --- |
| [Operating agreement](#operating-agreement) | Who controls each thermostat and which settings are optional |
| [Two radiant zones](#example-a--two-radiant-zones) | Concrete, suspended tubing, a shared boiler and changing sensor groups |
| [Three forced-air zones](#example-b--three-forced-air-zones) | Three floors and three thermostats with no outdoor sensor or weather feed |
| [Heating systems](#heating-systems) | Reusable profiles, equipment limits and mixed homes |
| [Targets and rule changes](#targets-and-rule-changes) | Native operation, manual changes, priority, schedules and handoff |
| [Learning](#learning) | Observations, forecasts, missing data and evidence |
| [Choosing an adjustment](#choosing-an-adjustment) | How to compare actions and enforce limits |
| [Reliability and recovery](#reliability-and-recovery) | Ownership, interrupted commands, pause and rollback |
| [Product experience](#product-experience) | Settings, explanations and measurements |
| [Implementation map](#implementation-map) | Existing code, proposed modules, interfaces and storage |
| [Delivery sequence](#delivery-sequence) | Build order and release gates |
| [Acceptance tests](#acceptance-tests) | Reproducible fixtures and expected behavior |
| [Implementation handoff](#implementation-handoff) | Starting point, open decisions and references |

## Operating agreement

A **zone** is the area served by one independently addressable thermostat. A **rule** selects a room measurement and a target policy at a given time. A **heat source** is the equipment that can serve one or several zones. A bedroom sensor can influence a zone target, but adding a sensor cannot create independent heating for that bedroom.

Resolve three questions each time the controller evaluates the home.

1. **What should each zone feel like?** Use the existing temperature rule winner, or the intended native heating target when the zone has no rule.
2. **What will the rooms do?** Predict each participating sensor using measured trends, previous heat calls, delayed heat release and supported interactions with other zones.
3. **What may change?** Compare feasible thermostat settings with ordinary operation. The existing automation engine owns all equipment commands. The optimizer can return “leave unchanged.”

```mermaid
flowchart TD
    A["Rules, schedules and manual changes"] --> B["Resolve each zone's desired temperature"]
    C["Room readings and heat calls"] --> D["Forecast individual rooms"]
    E["Outdoor data when available"] --> D
    B --> F["Compare allowed settings with ordinary control"]
    D --> F
    F --> G{"Validated improvement and permission?"}
    G -->|No| H["Keep independent control"]
    G -->|Yes| I["Recheck target, limits and ownership"]
    I --> J{"Still eligible?"}
    J -->|Yes| K["Send through existing command path"]
    J -->|No| L["Discard proposal and reassess"]
    K --> M["Confirm Nest feedback"]
    M --> C
```

No house-wide average can cancel a cold bedroom against a warm living room. Never deliberately overheat one zone to warm another. Use any explicitly configured comfort bands as constraints, with zero extra allowance for transferring heat by default. Report a conflict when heating alone cannot satisfy every room.

### Two independent controls

**Home mode** limits the feature across a home. Existing schedules, fan automation and independent temperature rules keep their own permissions. The table covers new adjustments. Leaving Automatic may finish a guarded restoration of a target the plugin still owns.

| Mode | New behavior | Optimizer writes |
| --- | --- | --- |
| Off, default | No background collection or planning for this feature | None |
| Learn only, initial selection when enabled | Collect local observations, forecast and score predictions against actuals | None |
| Recommend | Show proposed actions, alternatives, evidence and reasons to wait | None |
| Automatic, explicit opt-in | Recheck eligibility, validation and permissions on every decision | Only eligible coordinated zones |

**Zone participation** sets the maximum authority over each thermostat. The most restrictive applicable setting wins.

| Participation | Learn from this zone | Use it to predict other zones | Adjust this thermostat |
| --- | --- | --- | --- |
| Excluded | No | No | No |
| Observe only | Yes | Yes, where validated | No |
| Coordinated control | Yes | Yes, where validated | Only in Automatic |

A zone also has a **When no temperature rule is active** choice. Default to **Observe only**. Offer **Optimize native Nest target** and **Exclude during gaps**. Native adjustments require explicit limits and a confirmed, supported native control sensor. A house with zero temperature rules can participate. A home with just one participating zone can learn local response without claiming inter-zone benefits. A room sensor managed by another Homebridge plugin supplies observations only. This design writes only to supported Nest thermostats.

Observation never creates a hidden rule, enables a disabled rule, switches a Nest sensor, changes a schedule or grants write access. Disabling optimization returns control through the guarded release process below.

## Example A — Two radiant zones

Consider a two-story home with one boiler, two mixing valves and two independent circulating pumps controlled by a Taco zone controller. Each thermostat can call for its own pump. Both thermostats have True Radiant enabled. A heat call is the thermostat's reported request for heating. The boiler and pumps may need their own telemetry to verify actual operation. The mixing valve settings are estimates for this example. Measure actual supply temperatures separately if needed.

| Detail | Downstairs | Upstairs |
| --- | --- | --- |
| Heat delivery | Tubing embedded in a concrete slab | PEX suspended in clips below a wood floor, without plates or continuous contact |
| Additional context | Substantial stored heat is plausible | Insulation believed to be below the tubing, extent unknown |
| Approximate mixed supply | 100°F | 120°F |
| Current reference | Native Nest thermostat, no plugin temperature rule | Equal average of living-room fan sensor, Nest and two bedroom fan sensors |
| Desired temperature in this example | 70°F | 72°F |
| Initial role | Observe only | Observe while the existing rule continues |
| First supervised trial | Leave Nest entirely in charge | Permit a validated, bounded correction to the active rule |
| Later trial | Opt into coordinated native targets without creating a rule | Continue using the active rule |

An open stair connects a downstairs TV area to one corner of the upstairs living room. The upstairs Nest is across that room, with a hallway leading to two bedrooms. A bathroom is farther away. Both floors have bathroom sensors near showers. Exclude both from control and from training by default. An optional additional sensor near the downstairs TV area could help distinguish the stairwell from the rest of that floor. It is not required.

An outdoor keypad near the garage can be selected if Homebridge exposes a reliable temperature reading. Keep that sensor out of every indoor average. Check for sun, garage heat, missing updates and abrupt jumps. Compare an indoor-only forecast alongside the weather-aware one.

### What the model should discover

- Test whether a downstairs call predicts warming near the stairwell sooner than in the bedrooms. Test the reverse direction independently. Heat from the upstairs assembly might affect the downstairs ceiling. Either effect may be too small to use.
- Estimate the delay to measurable warming, warming rate, post-call rise, time to peak and cooling rate for each room. Learn both floors. Suspended tubing alone does not establish a faster response.
- Distinguish residual heat from a previous call, simultaneous calls on a shared source and ordinary time-of-day effects. Leave True Radiant enabled. Measure the additional value of coordination with Nest's own timing already in operation.

### Four-sensor average versus overnight comfort

These are **synthetic test readings**. At 10 PM the active rule switches from four sensors to the two bedrooms. The predicted column illustrates the next 90 minutes if the lower zone continues to contribute heat and the upper zone makes no additional call.

| Sensor | At 10 PM | Predicted at 11:30 PM |
| --- | ---: | ---: |
| Living room | 74.0°F | 75.0°F |
| Upstairs Nest | 73.0°F | 73.6°F |
| Bedroom 1 | 70.0°F | 70.3°F |
| Bedroom 2 | 69.0°F | 69.1°F |
| Four-sensor mean | **71.5°F** | **72.0°F** |
| Bedroom mean | **69.5°F** | **69.7°F** |

The new reference is 2°F cooler at the same instant. Nobody just lost 2°F of room heat. Preserve each sensor's history and the estimate of stored slab heat. Reset the aggregate error and recompute the prediction for the incoming rule. For a 70°F bedroom target, the apparent 72°F whole-floor forecast is insufficient reason to hold back bedroom heat. A protected bedroom below its minimum can veto that suggestion.

### Comparing actions during slab warm-up

For a separate morning scenario, set both targets to 72°F. Downstairs measures 70.5°F after a 75-minute call. Upstairs is idle at 71.5°F. The entries are simulated outcomes two hours ahead. Each branch depends on how Nest responds to an allowed target, so none guarantees a start or stop.

| Forecast scenario | Downstairs | Upstairs | Interpretation |
| --- | ---: | ---: | --- |
| Both zones call for more heat | 73.1°F | 73.4°F | Risk of overshoot on both floors |
| Lower zone continues and upper waits | 72.8°F | 72.2°F | Check the slab's delayed rise |
| Lower zone finishes soon and upper waits | 72.1°F | 71.9°F | Closest to both targets if all room protections pass |
| Lower zone finishes soon and upper starts | 72.2°F | 72.8°F | Risk of overshoot upstairs |

If ordinary True Radiant behavior is already likely to produce the third outcome, leave both targets alone. During the first trial, downstairs remains read-only. Only compare upstairs actions against the range of plausible downstairs outcomes. A scenario requiring unavailable authority cannot be recommended as an executable action.

### A day with several temperature rules

This optional schedule illustrates one configuration. The daytime reference case also works with a single all-day rule. Use fixed targets for the example rows or follow confirmed Nest schedule entries that supply those same targets.

| Local time | Downstairs native target | Winning upstairs rule | Sensors | Upstairs target |
| --- | ---: | --- | --- | ---: |
| 6 AM to 9 AM | 70°F | Morning | All four | 72°F |
| 9 AM to 5 PM | 70°F | Day | Living room and Nest | 71°F |
| 5 PM to 10 PM | 71°F | Evening | All four | 72°F |
| 10 PM to 6 AM | 68°F | Night | Both bedrooms | 70°F |

At 8:30 PM the dashboard may already show the predicted bedroom temperature at 10 PM. By default, the future rule cannot trigger an early adjustment. The optional anticipation feature is described under [Targets and rule changes](#targets-and-rule-changes).

### Direct downstairs changes

Start each case at 70°F downstairs and 72°F upstairs. Confirm the change through normal device feedback before adapting the target.

| Event | Downstairs decision | Upstairs decision |
| --- | --- | --- |
| Someone sets 73°F | Accept 73°F exactly. Clear the prior correction and reconsider any queued action. | Keep 72°F. Reforecast each sensor. A smaller correction may suffice if the bedrooms will also warm. |
| Someone sets 66°F | Accept 66°F exactly. Respect the setback. Track residual slab heat as it declines. | Keep 72°F. Later, less heat may arrive from downstairs. Allow the upstairs zone to meet its own demand. |
| Next native schedule entry is confirmed | Follow the newly confirmed native target. | Reforecast without changing the upstairs preference. |
| Both rooms are near their targets and temperatures are still rising | Compare normal Nest behavior with the smallest permitted correction. | Hold if the predicted benefit is uncertain or Nest is already compensating. |

In Observe only, these events change the forecast and never cause a downstairs write. In coordinated native control, a manual change takes precedence over automation. A protected hold after a manual change prevents an immediate counter-adjustment.

## Example B — Three forced-air zones

Consider three occupied floors, each with its own Nest and **no outdoor sensor, location lookup or online forecast**. A compatible zone panel manages one forced-air furnace, blower and dampers. The plugin can observe thermostat calls and request supported heating setpoints. It cannot infer actual damper position, airflow, furnace stage or burner time from those calls. The zone panel retains control of air distribution.

Start with three native thermostats and zero plugin temperature rules. Later, add the optional bedroom rule below to demonstrate that only one floor needs a rule. All values here are hypothetical.

| Zone | Temperature source | Morning target | Overnight target | Initial trial |
| --- | --- | ---: | ---: | --- |
| Floor 1, office | Native Nest | 69°F | 65°F | Observe only |
| Floor 2, living space | Native Nest | 71°F | 67°F | First candidate for opt-in native coordination |
| Floor 3, bedrooms | Native Nest, optionally two bedroom sensors overnight | 70°F | 68°F | Protect sleeping rooms and evaluate separately |

### Learn from ordinary operation

1. Record each floor's temperature trend, recent call duration, time since its last call, peer temperature differences and time of day. Use intervals without calls to estimate the recent rate of cooling. Exclude the immediate warm-air tail when estimating passive loss.
2. Compare similar intervals when only one floor calls, two call together, all three call and all are idle. Three zones give eight possible binary call combinations. Learn six possible directed cross-zone effects independently. Require evidence only for effects a proposed decision uses.
3. Track shared-source overlap separately. Floor 2 might warm more slowly while Floor 1 also calls. Floor 3 might warm during a Floor 2 call even with its own call off. Without equipment telemetry, label both as observed associations. Avoid assigning a cause such as a leaking damper.
4. Validate short forecasts first. Use rolling indoor trends to adapt to changing heat loss. If recent errors increase, widen the forecast range, shorten the usable horizon and return to independent control as necessary. Do not invent an outdoor temperature.

### Morning recovery without weather

At 6:30 AM, Floor 1 measures 67.8°F and is calling toward 69°F. Floor 2 measures 70.3°F and is calling toward 71°F. Floor 3 measures 69.7°F and is idle with a target of 70°F.

| Possible decision for Floor 3 | Illustrative 30-minute forecast | Action |
| --- | --- | --- |
| Keep native operation | 70.1°F, expected range 69.7 to 70.5°F | Leave it alone. No evidence that changing the target helps. |
| Encourage an earlier call | 70.7°F, expected range 70.2 to 71.2°F | Reject if this increases overshoot or risks a bedroom ceiling. |
| Reduce the target by one available step | 69.8°F, expected range 69.2 to 70.4°F | Reject if the lower end breaches the approved comfort range. |

The early and reduced calls above are simulation branches. Floor 3 remains read-only during this first trial.

At 7 AM someone raises Floor 1 to 72°F. Keep the other two targets at 71°F and 70°F. Recompute overlap and room forecasts. When the evidence supports it, the planner can decline an extra upward correction on Floor 2 because earlier calls are already bringing the living space to target. It cannot cancel Floor 1's request simply to reduce simultaneous demand.

At night, when the bedroom rule takes over, look at the bedrooms individually. A warm stair landing is weak evidence that a closed bedroom will reach its target. If an unusually cold night makes all three floors cool more rapidly than the model expects, show “Rooms are cooling faster than predicted. Each thermostat is following its usual settings.”

**Variant with three independent furnaces.** Change the heat-source assignments to three separate sources, invalidate the old shared-source terms and relearn affected relationships. Continue to test physical heat transfer. Remove any assumption of competition for the same blower. No floor numbers, weather requirement or fixed two-zone pairing belongs in the engine.

## Heating systems

Represent **how heat reaches a room**, **which equipment is shared** and **which thermostat operations are supported** separately. A heat pump can supply ducts or a hydronic loop. Two zones served by one boiler can have quite different response times. Allow several sources and profiles within one home.

Keep the existing `forcedAir`, `radiators`, `radiantFloor` and `unknown` configuration values compatible. Add optional details without changing saved rule limits. Profile choices initialize model structure and conservative observation windows. Measured performance determines which forecasts can influence a target.

| Distribution or source | First observations to model | Conditions for considering control |
| --- | --- | --- |
| Embedded concrete radiant | Long charging delay, heat release after shutoff, multihour peak | Validate delayed peaks and setbacks, with the existing native timing feature operating. |
| Thin concrete or gypsum overpour | Intermediate storage, time to peak | Learn its own delay. Do not reuse a slab coefficient. |
| Wood floor with transfer plates | Conduction to the floor and residual rise | Separate the effects of the emitter and the shared water source. |
| Suspended tubing below wood | Delayed response, possible influence below the floor | Keep insulation and supply estimates optional. Infer transfer in both directions. |
| Other hydronic or electric radiant | Short and long response components | Require compatible Nest control. Preserve all independent floor and equipment protections. |
| Hot-water radiators and hydronic baseboards | Emitter cooldown, water-loop carryover and call overlap | Distinguish low-mass convectors from heavy emitters if evidence allows. |
| Steam radiators | Distribution delay, long residual release and recovery | Observe first. Permit coordination only for independently addressable, validated zones. |
| Forced-air furnace or air handler | Rapid rise, blower tail, mixing and simultaneous demand | Validate separate equipment and shared dampers independently. Leave Early-On and the zone panel in charge. |
| Heat pump, including multi-stage, auxiliary or dual-fuel | Slow recovery, weather sensitivity and possible changes of stage | Begin with observation and recommendations. Keep automatic changes disabled for unverified staging or backup-heat behavior. Never request auxiliary heat, change lockouts or alter Heat Pump Balance. |
| Electric baseboard or resistance | Local response and possible electric demand | Only use a supported thermostat interface. Never drive a line-voltage load or relay directly. |
| Mixed, unknown or unverified equipment | Independent indoor baseline with wide uncertainty | Allow learning. Require validated capabilities and an approved profile before writing. |

For heat sources record a local identifier, type, grouping and distribution control such as separate circulators, zone valves, dampers, independent systems or unknown. Record floor level and adjacency as optional hints. Also allow side-by-side zones on the same floor. Do not assume that heat moves only upward or that two thermostats imply two independent actuators. Shared, dependent or mutually exclusive calls must be represented before the planner simulates simultaneous actions.

Nest remains responsible for hysteresis, equipment cycling, staging and native preheating. Preserve True Radiant, Early-On and Heat Pump Balance where available. If a setting cannot be read, label it unknown or user-declared. Keep cooling, Heat/Cool range control, fan-speed actuation, boiler firing, water temperature changes and damper commands outside this feature.

## Targets and rule changes

### Keep intent separate from commands

For each thermostat retain the effective desired temperature, its origin and change time, active rule and selected sources, ordinary independent target, proposed adjustment, last requested target, confirmed Nest target and current reference temperature. Maintain a revision counter for changes to user intent. The native desired value must survive a temporary optimizer write and a restart.

| State | Source of desired temperature | Allowed behavior |
| --- | --- | --- |
| No rule configured | Confirmed native target before any adjustment, then confirmed user or schedule changes | Observe by default. Explicit native coordination may use this target. |
| Follow thermostat and schedule | Existing resolved room intent, including its temporary manual setting | Preserve the rule's exact, relative or pause policy. Exact is the existing default. |
| Maintain fixed room temperature | Saved fixed target | Schedule changes do not replace it. A direct manual Nest change pauses automation under the existing policy. |
| Normal gap between eligible rules | Native intent after a clean transfer or guarded restoration | Apply the chosen gap policy only after ownership is resolved. |
| Waiting, paused, disabled by the user during control, stale, invalid or recovering | Retain the last verified intent and reason | Never bypass the condition by claiming the thermostat as a rule-free zone. |

When a previously unmanaged thermostat enrolls, establish a clean native baseline with fresh feedback. If an earlier plugin command may still be active, reconcile ownership first. An unexplained target is never a reliable preference. A device that cannot provide sufficient evidence for safe native adjustments may still contribute observations.

**Manual adjustment example.** Suppose intended native comfort is 70°F and Nest shows a confirmed temporary 69°F command. The person selects 73°F. With exact handling the new preference is 73°F. Adding the four displayed degrees to 70°F would incorrectly yield 74°F. Cancel old proposals, retire stale restoration authority, record the new baseline and suppress optimizer corrections for at least one configured adjustment interval after confirmation. Support an explicit hold until the next confirmed schedule change or reset. Existing manual control remains available during the hold.

Use the same attribution path for physical controls, supported apps, dashboard and Apple Home. Separate a user request from confirmation. Reject late or echoed commands, rounded feedback, old observation generations, reconnect snapshots, Eco entry and recovery as evidence of manual intent. Preserve the existing verification path for an ambiguous change, including fresh feedback after 30 seconds and a pause for review after one minute of unresolved conflict. Do not silently infer an exact change from the displayed delta.

### Resolve current and upcoming rules

1. Resolve occupancy, presence overrides and windows in the configured automation time zone. Resolve native schedules in the thermostat's schedule time zone. Reuse existing helpers for overnight windows, weekdays, skipped times and repeated hours.
2. Select the highest-priority eligible temperature rule per thermostat. An eligible winner waiting on a required reading keeps its place. Never substitute a lower-priority group, a smaller average or a native write to get around the wait.
3. Process outgoing feedback, manual actions and confirmed schedule changes before handoff. Transfer command ownership, restoration baseline and the remaining write interval. Follow-to-Follow preserves valid temporary intent until reset or the next confirmed schedule change. An incoming fixed rule uses its saved target. Hold unresolved boundary conflicts for review.
4. Rebuild the selected measurement, comfort constraints and forecast for the incoming rule. Retain continuous sensor history, thermal state and valid relationships. Invalidate any proposal issued for the old rule. Never compute a physical cooling rate across a change of sensor group.
5. If there is no winner, distinguish a scheduled gap from an explicit pause, an invalid configuration and uncertain occupancy. Release a prior command at most once. Recheck the no-rule preference before granting any new authority.

**Anticipate upcoming temperature rules** is an optional later capability, off by default. Simulate known future windows and schedule targets without adopting them early as user intent. Evaluate morning warm-up and evening residual heat. Permit early action only within the active rule's comfort limits, with validated lead-time forecasts and clear ownership of preheating. Suppress extra anticipation when Nest is already managing that transition or its behavior is uncertain. Show conditional forecasts for uncertain occupancy without acting on guessed arrivals. Never rewrite weekly schedules, Auto-Schedule or the plugin's separate schedule-learning preferences.

## Learning

### Observe the home independently of the active rule

Track individual sensors, each physical zone, directed effects between zones and the performance of each rule separately. Keep the existing rule-specific heating-response estimates and their manual Apply workflow. The new model answers a different question about future room temperatures. A thermostat can supply observations with no saved rule and no open browser.

For an enrolled zone, observe the union of approved sensors across participating time windows plus any explicitly selected observation-only sources. Keep permission to observe separate from membership in a control average. Deduplicate by stable device and source identity. Never enroll unrelated Homebridge sensors, include the outdoor reading in a room average or count a Nest twice because it appears through two data sources.

| Data | Collection and use |
| --- | --- |
| Time and provenance | UTC timestamp, elapsed time, source observation and receipt times, freshness, availability, observation generation and data quality. Use local time only for calendar features and display. |
| Sensor | Stable local ID, temperature in °C, zone assignment, control or observation role, optional room and occupied status. Record reported precision and changes of source. |
| Thermostat | Built-in and active native readings when available, active sensor status, setpoint, mode, heat call, Eco, lock, connectivity, scale and target evidence. Unknown demand is distinct from off. |
| Rules and control | Winner, sensor set, aggregation, desired temperature and origin, schedule position, limits, decision reason, baseline, proposed, requested and confirmed targets. |
| Context | Heat-source group, simultaneous calls, time since start and stop, recent trends, optional outdoor and forecast values with issue times, optional occupancy and available fan state. |

Start with approximately one sample per minute plus timestamped edges for calls, target or rule changes, interruptions and acknowledgments. Reuse the automation tick and existing source acquisition. A polling tick is not a new sensor observation. Preserve short calls as events, record coverage and avoid counting repeated values as independent evidence. Calculate time-weighted effects using actual elapsed durations.

Treat unavailable sources, impossible readings, stale values, long gaps, clock jumps and reconnects as boundaries. Keep an explicit reason for each exclusion. Do not fill an outage with constant temperature or assume the furnace was idle. Separate passive learning from control eligibility. A usable bedroom trace can remain informative while a different control sensor is unavailable. Mark windows affected by showers, sunlight, fireplaces, open windows, unexpected occupancy or other unexplained disturbances as uncertain when detected. Never claim to know the cause from temperature alone.

### Optional outdoor inputs

Always train and score an indoor-only baseline. Optional choices are no source, a selected Homebridge outdoor sensor, or a separately enabled weather provider. Forecast access must be opt-in. Without a source, issue no location or weather requests and display **Indoor trends only** as a normal operating state.

With a sensor, relate indoor-to-outdoor temperature difference to measured cooling over comparable periods. Reject stale or implausible readings, inspect persistent solar spikes and avoid treating a local garage reading as representative without validation. With forecasts, store only what was available at decision time for historical evaluation. If a source disappears, switch to a separately validated indoor model or withhold the affected correction. Never substitute zero, a stale forecast or an inferred outdoor temperature.

### Fit and compare three forecasts

Use a small, interpretable model that can run locally on a Homebridge host. Begin with regularized regression on temperature changes and lagged inputs. Add more complexity only where held-out performance warrants it.

1. **Persistence and trend.** Predict no change and a conservative extrapolation of recent indoor trends. These are inexpensive checks against needless complexity.
2. **Independent zone.** Add the zone's own recent heat calls, estimated heat remaining after shutoff, passive loss, time of day and optional weather. Learn the normal response with native timing enabled.
3. **Coordinated zones.** Add lagged calls from other zones, temperature differences and shared-source overlap. Keep a separate effect for each source zone, receiving room and forecast horizon. Shrink unsupported effects toward zero and retain uncertainty.

A practical first model keeps fast and slow decaying summaries of **past** heat requests. For a decay time `tau`, time step `dt` and measured fraction of that step calling for heat `u`, update each summary with `next = exp(-dt/tau) * previous + (1 - exp(-dt/tau)) * u`. Fit delays and decay times by profile and historical validation. These dimensionless summaries estimate lingering influence. Direct measurements would be needed to report actual slab temperature.

Predict each sensor's change from its own trend and losses, its zone's heat history, other validated contributions and observed overlap. Aggregate the predicted readings under the relevant rule at each horizon. Retain correlated uncertainty by measuring errors for the aggregate as well as individual rooms. Report onset delay, temperature gain during comparable calls, continued warming and time to peak after shutoff, idle loss, uncertainty and number of independent examples. A contribution estimate should include its time interval and operating context.

For the two-zone case, compare neither calling, downstairs only, upstairs only and both calling. For larger homes, fit sparse pairwise effects plus supported shared-source interactions. Avoid requiring every possible combination. Compare periods matched on starting temperatures, pre-existing heat, recent loss, occupancy and available weather. Do not create diagnostic heating cycles. When two zones always run together, report **Unable to separate these zones yet** and suppress adjustments that require that distinction.

### Forecast horizons and validation

Evaluate 15, 30, 60, 120 and 240 minutes where relevant. A long slab response may justify extending the window. A forced-air model might earn useful confidence at 15 and 30 minutes only. Refresh forecasts every few minutes and on material events. Respect the independent minimum interval for actual target changes.

- Save the issue-time inputs, model version, predictions, uncertainty and baseline before future readings exist. Score against fresh later temperatures at comparable times. Use rolling chronological training and test blocks with a gap for overlapping forecast horizons.
- Compare on the same rooms and timestamps. Track mean absolute error, signed bias, large misses, interval coverage, performance near turning points and target arrival time. Break results down by direction of influence, horizon, room, rule and operating condition. Report sample counts and excluded intervals.
- Preserve errors in the record when forecasts fail. Mark later interventions, rule switches or unanticipated target changes separately so a different action is not scored as the original policy. Use a fixed sensor definition for sensor forecasts and the actual rule sequence for comfort evaluation.
- Compare independent and coordinated models on future data. Good prediction under usual operation does not establish the benefit of an untried setpoint. Require observed support for the candidate response, conservative bounds and a supervised trial before expanding authority.
- Track deterioration after seasonal change, equipment replacement, moving a sensor or changing a native timing setting. Lower confidence promptly. Relearn only affected terms and retain unrelated evidence.

### Starting evidence criteria for a pilot

These are **proposed engineering thresholds for evaluation**. Tune them against replay and field data before allowing automatic use. Do not substitute the existing per-rule tuning cycle count for this evaluation.

| Check | Initial proposal | If insufficient |
| --- | --- | --- |
| Coverage | At least 7 distinct usable days and 20 non-overlapping scored periods at the horizon used, spanning multiple call cycles | Keep forecasting and report missing evidence. |
| Directional effect | At least 6 informative, distinct calls of the influencing zone and matched comparison periods across 3 or more days, with enough independent variation | Suppress that direction. Other validated zones may proceed independently. |
| Predictive benefit | On held-out days improve mean absolute error over the independent model by both 10% and 0.1°F at the decision horizon. Check resolution, uncertainty, bias and large misses. | Prefer the independent baseline if the difference is small or unstable. |
| Action support | Similar prior target changes under comparable conditions, calibrated uncertainty, no protected-room regression and benefit exceeding model error and device rounding | Recommend observation only for unsupported actions. |
| Continued eligibility | Recheck fresh evidence and rolling error before every action. Require sustained recovery after repeated misses. | Withdraw the affected correction and show the reason. |

Treat these as necessary checks for a trial, never automatic permission. Sparse, noisy or highly correlated data may need weeks, or may never identify a particular effect. Quantify uncertainty across independent days or cycles instead of thousands of overlapping one-minute points.

## Choosing an adjustment

Use model predictive control in a limited form. Forecast several feasible setpoint choices, compare the outcomes, apply at most the first eligible move and recompute after feedback. The optimizer recommends **targets**. Nest and the heating equipment determine actual call timing.

### One calculation per thermostat

1. Resolve desired room temperature `D` and current room measurement `R`. For an active compensation rule, let `P` be the confirmed built-in Nest temperature. The existing unrounded baseline is `D + P - R`. For an eligible native thermostat the baseline is `D`.
2. Compute the existing independent, bounded and rounded baseline unchanged. Always include normal independent operation and holding the current confirmed setting among the alternatives where permitted.
3. Generate a small set of legal device steps around that baseline. Use one total adjustment allowance about `D`. The sensor correction and optimizer share it. Intersect applicable limits with the existing 9°C through 32°C range and device capabilities. Round **inside** the allowed interval using Nest's scale.
4. Predict possible heat calls under each target using a separately validated response model of the thermostat, recent state and observed similar changes. Simulate plausible early and late responses, residual heat and shared demand. Reject candidates that depend on commanding a pump directly, knowing a hidden Nest algorithm or predicting unobserved actions with false precision.
5. Discard candidates outside authority, violating comfort protections, waiting on feedback, inside a write interval or relying on unvalidated contributions. Compare the remaining outcomes to both baseline and hold. If two choices are effectively equal, prefer fewer changes.
6. Pass the proposal, evidence and expiry to the existing command path. Recheck policy and observed conditions immediately before sending. Invalidate dependent decisions when an input or control revision changes.

**Grid example.** At a whole-degree 70°F preference, a ±0.9°F limit permits only 70°F on a whole-degree Fahrenheit grid. Show why no neighboring step fits. Never silently widen a saved limit. With a ±1°F allowance, 71°F may already consume the full positive allowance for sensor compensation. Another +1°F optimizer request cannot produce 72°F.

### Decide what counts as better

Default to **Balanced comfort**. First protect each zone's target and individual room constraints. Then reduce time away from the target, overshoot, missed schedule deadlines, repeated changes and reversals. Weight by elapsed time and normalize by zone so the zone with more sensors does not get more votes. Penalize uncertainty. Require a meaningful margin beyond forecast error. Avoid increasing one zone's discomfort to improve an overall average.

For two zones, compare ordinary operation, a change on either zone alone and limited paired choices. For three or more, start with individual moves and the most promising validated pairs. Limit evaluations and execution time. Prefer small reversible moves. Never issue a group of commands whose safety depends on every thermostat accepting its part.

Optional priorities may emphasize occupied rooms, stability or reducing avoidable demand within comfort constraints. Record separate per-zone call minutes, source-group minutes with any call, overlap and transitions. A shared boiler or furnace may serve multiple requests at once. These totals cannot establish burner starts, energy use, costs or savings. Reserve demand alignment and energy objectives for later evaluation with suitable telemetry.

### Room strategies

Retain single sensor and equal average as the compatible starting choices. Develop weighted averages, occupancy weighting, coldest-room protection and balanced comfort as separate opt-ins. Normalize nonnegative weights, validate a nonzero sum and define behavior for stale occupancy. Never silently change the selected set or infer that an unavailable room is comfortable.

For example, a 72°F mean might include a 70°F bedroom and a warm hallway. A user could specify a 71.5°F bedroom minimum and 74°F maximum for the living room. Evaluate both constraints across the forecast range. If no safe move can satisfy them, show which rooms conflict, keep independent control and explain the physical limitation. Heating alone cannot cool an overheated room.

## Reliability and recovery

### One writer per thermostat

Use one serialized command path and one ownership record per physical thermostat, whether its target comes from a rule or native intent. The record, called a lease in the current code, identifies which setting the plugin can still safely restore. Never run an independent optimizer loop that writes directly to Nest.

1. Capture a coherent snapshot, including home, winner, occupancy, device generation, expected target, schedule position, target revision, last accepted write and model version. Resolve feedback and pending manual events before planning.
2. Prepare a proposal with a short expiry and dependencies. Include reasons for a no-op. Recompute on a changed winner, target, observation generation, schedule, permission, forecast validity or peer state.
3. Persist the owner, underlying baseline, previous and expected target and pending status before a write. Abort on persistence failure. Recheck connectivity, authorization, observation, native sensor eligibility, Heat mode, temperature lock, Eco, latest target, permissions and interval at dispatch.
4. Confirm fresh feedback before treating the request as effective. Serialize across overlapping actions. Do not issue another correction while awaiting confirmation. Recheck peer proposals after each write. If one command fails, discard dependent moves and replan from the actual state.
5. On withdrawal, an active rule resumes its ordinary calculation within existing limits. For native control, restore the latest valid underlying intent only while the plugin demonstrably owns the current target and no later manual or schedule event supersedes it. Never undo another actor's change. Show pending restoration until resolved.

| Condition | Required response |
| --- | --- |
| Low confidence, changed operating conditions or planning timeout | Drop the affected optimizer contribution. Continue valid independent rules or return to native control through the guarded path. |
| Missing required room reading | Respect configured sensor recovery, including refresh and restoration rules. Do not change the denominator or take over as native. |
| Missing peer or outdoor reading | Use only a validated reduced-input model. Continue unaffected zones when their evidence is independent. |
| Eco or Away | Respect native Eco and existing occupancy policies. Suspend affected writes. Reconcile intent after fresh Heat feedback and respect any required manual Resume. |
| Off, cooling, range, lock, unsupported sensor selection or safety override | Stop issuing heating corrections. Do not force a mode change, bypass a lock or change native sensor selection. |
| Target changed externally, ownership ambiguous or feedback lost | Hold automatic commands. Use normal refresh, conflict and pause behavior. Never retry against an unverified baseline. |
| Reconnect, restart or corrupt state | Discard stale proposals. Require fresh feedback, reconcile pending leases, honor pause-on-restart and rebuild only trustworthy state. An unreadable model can be discarded independently of user intent. |
| User disables the feature, removes a thermostat or deletes a rule | Stop new proposals immediately. Cancel queued work, resolve any owned command once, then apply the user's choice. Rule deletion must not silently authorize native adjustments. |
| Storage error or overloaded host | Keep the existing controller responsive. Disable new optimizer writes, report degraded operation and retain recoverable ownership details. |

If Homebridge is unavailable, a thermostat may retain its last accepted setting. The plugin cannot guarantee a timed rollback while offline. Bound every change accordingly. Surface unresolved ownership on reconnect. A shutdown, downgrade or uninstall checklist should include disabling coordination and verifying each thermostat's reported target before removing the controller.

## Product experience

### Settings and onboarding

Add **Settings → Whole Home Heating Optimization** in Homebridge Settings and the standalone dashboard. Keep setup usable when no temperature rules exist.

1. Choose the home, enroll participating thermostats and assign heat sources. Suggest known heating types. Let users mark equipment details unknown. Never merge homes based on thermostat names or account membership alone.
2. For each zone show current control, native sensor, active rule or scheduled gap, thermostat role, heating profile, native fallback policy, maximum adjustment and minimum interval. List other scheduled rules without duplicating them. Keep supply temperature estimates, floor level, insulation and adjacency optional.
3. Review approved learning inputs, excluded sensors, room protections, occupancy preferences and optional outdoor source. Keep existing rule sensor choices unchanged. Show which data stays local and provide deletion controls.
4. Start in Learn only. Show baseline forecasts, observed outcomes, coverage, remaining evidence and the earliest useful horizon. Offer Recommend without equipment authority. Require an explicit change to Automatic and confirm which zones can be adjusted, including no-rule behavior.
5. Provide **Pause coordination**, **Resume**, **Return to independent control**, targeted learning reset and full history removal. Distinguish pausing the optimizer from pausing all thermostat automation. An optimizer Resume cannot clear a thermostat's manual pause.

### Overview and explanations

Show a compact whole-home summary with one row per participating zone. Expand to see the active rule, selected sensor values, target origin, device reading, ordinary compensation, optimizer contribution, final allowed target, last request and confirmation. Show the next eligible update, observation time, relevant forecast horizon and uncertainty.

| Example field | Example display |
| --- | --- |
| Zone status | Upstairs · Evening rule · Learning |
| Comfort | 71.6°F current · 72°F desired · 72.0°F predicted in 60 min |
| Forecast context | 71.5 to 72.5°F expected · 18 comparable periods · indoor trends only |
| Why wait? | “Downstairs has been heating for 82 minutes. The bedrooms are still below their minimum, so the upstairs rule will keep its usual setting.” |
| Why no adjustment? | “Both zones usually heat together. We need more separate heating periods to estimate their individual effects.” |
| Why pause? | “Nest reported a different target. Waiting for confirmation before changing it again.” |

Plot observed temperature, desired target, past issue-time predictions, future range and shaded heat-call intervals. Mark sensor-group changes, manual actions, schedule boundaries and Eco. Offer room-level traces and a direction-by-direction table of estimated contributions with sample counts and uncertainty. Label modeled heat release as an estimate. Do not imply that a prediction is a confirmed device state.

Preserve current Apple Home behavior, including opt-in Follow-mode room temperature display, fixed and paused behavior and native thermostat control. Keep a native-only thermostat's actual Nest values visible by default. Explain any difference between its desired and commanded temperature in the dashboard. Do not create new accessories, replace identities or repurpose unrelated switches. Use the existing temperature units, tooltips, inline confirmations, keyboard navigation and readable status text in both interfaces.

### What success looks like

Compare matched periods of independent and coordinated use per zone and per rule. Report time within the selected comfort band, degree-minutes above and below target, peak overshoot, protected-room violations, missed target times, correction count, reversals, call durations and forecast error by horizon. Give the coldest room and worst-served zone their own results. Show observed minutes and excluded data. Match for target, time, occupancy and available weather. Where weather is absent, match recent loss trends and state that external conditions remain uncertain.

Predictions made in Learn only can be scored against subsequent observations. A proposed alternative that was never applied remains a simulation. Compare real comfort outcomes in supervised on/off periods long enough for thermal carryover to subside, especially for slabs. Separate warm-up intervals and avoid claiming causation or savings from unequal periods.

## Implementation map

Repository baseline reviewed on 2026-12-22 — [main at d280b13](https://github.com/pponce/homebridge-nest-climate-cntrl/tree/d280b133771c79853b6e1cb82938867960977738), package 0.6.23. Recheck these integration points against the chosen implementation branch before coding.

### Existing code and required changes

| Area | Implementation work |
| --- | --- |
| [Automation](../src/climate-automation.js) | `evaluate()` currently processes rules and their leases. Extend external-source polling to cover enrolled sensors and outdoor sources even when there are zero enabled rules. Resolve presence and `prepareWindows()` once. Separate per-zone preparation from final dispatch so all zones share one pre-command snapshot. |
| [Rule windows](../homebridge-ui/public/rule-window.js), [occupancy](../homebridge-ui/public/occupancy-condition.js) and [schedule time](../src/schedule-time-zone.js) | Reuse eligibility and calendar semantics. Build a pure future-window projection that never mutates live winners, pauses or leases. |
| [Intent](../src/temperature-intent.js), [feedback](../src/google-feedback.js) and [system](../src/system.js) | Reuse precise evidence, command echo suppression, manual request/result handling and serialized device writes. Preserve Google and Nest fallback behavior. Extend per-device manual handling to enrolled thermostats without a rule. |
| [Heating response](../src/heating-response.js) and [tuning](../src/heating-tuning.js) | Current observations are keyed by rule. Keep that history and its recommendations separate. Share rounding and bounds helpers. Verify zero optimizer influence yields the existing `heatingTarget()` result exactly. |
| [Dashboard device state](../src/climate-dashboard.js) and [sensor setup](../src/temperature-sensor-setup.js) | Reuse snapshots and guarded `setAutomationTarget()`. The present write guard requires the built-in sensor. Native remote-sensor selection can inform observation when reliable, but remains ineligible for optimizer writes under this guard. |
| [Configuration](../src/web-dashboard-config.js) and [schema](../config.schema.json) | Extend validated reads, allowed keys, revision checks, staging, save, runtime signature and migration tests. Preserve credentials, unrelated settings, identity and existing defaults. Handle optimizer-only changes through normal live re-evaluation. |
| [Web API](../src/web-dashboard.js), [embedded proxy](../homebridge-ui/server.js) and [dashboard](../homebridge-ui/dashboard/app.js) | Route authenticated status, history and actions through the same backend. Maintain proxy allowlists, request validation, safe user-facing errors and parity. Extend [explanations](../src/climate-explanations.js) with the actual final decision. |
| [Support dumps](../src/supportdump.js) and [dashboard guide](../WEB_DASHBOARD.md) | Add bounded, redacted evidence counts and reasons. Document operator choices only when implemented. Keep this proposal out of release instructions. |

**Important persistence dependency.** Current automation restore validates that every lease owner exists in the rule-state map. Current evaluation also releases a lease when its rule loses eligibility. A native participant has no rule ID. Introduce a versioned owner type for rule and native ownership, migrate old owners as rules and update validation, assignment, release, shutdown, manual handling and restart together. Do not manufacture an invisible temperature rule. Test upgrade, rollback and corrupt state before any native write is enabled.

### Proposed boundaries

Keep the first version local and deterministic. The following modules are proposed additions under `src/`.

| Proposed component | Input and result |
| --- | --- |
| `whole-home/config.js` | Validate a home, unique zones, group references, permissions, policies and bounded limits. Resolve capabilities separately from user preferences. |
| `whole-home/observations.js` | Convert a timestamped snapshot into deduplicated sensor samples, heat-call edges, quality flags and exclusion reasons. No command interface. |
| `whole-home/model.js` | Fit independent and coordinated forecasts, evaluate delayed heat and overlap, expose uncertainty and evidence by sensor, direction and horizon. |
| `whole-home/validation.js` | Persist issue-time forecasts, score later observations, detect drift and return a decision-specific eligibility result. |
| `whole-home/planner.js` | Pure function over zone intent, constraints and predictions. Return ordinary targets, proposed targets, alternatives, expiry, evidence and reasons. No disk, network or device access. |
| `whole-home/store.js` | Validate and version bounded observation history, models and scores. Never use learned state as the source of target ownership. |
| Existing `ClimateAutomation` | Resolve authoritative rule and native intent, acquire or transfer leases, apply final limits, persist, send, reconcile, restore and publish status. |

### Configuration and data contracts

These are implementation contracts for a future schema. Use versioned data and validate it at every input boundary.

- **Home settings** — schema version, explicit home ID, mode, objective, selected weather source or none, source groups, zone list, room protection settings and optional anticipation. Mode defaults to off when absent. Explicitly validate any transition to write access.
- **Zone settings** — stable thermostat ID, source group, role, no-rule choice, distribution profile and optional details, approved learning sources, native limits and manual hold policy. Existing rules continue to own selection, priority, windows and target mode.
- **Zone snapshot** — revision, observed time, home and device identity, readiness, intent, baseline, actual target, last write, call state, sensor readings, allowed steps, pending work, dependencies and reason for any block.
- **Forecast** — issue time, horizon, observed input version, policy assumptions, model version, predicted values and ranges, evidence count, quality flags and baseline prediction.
- **Decision** — snapshot revision, expiry, proposed step or hold, constraint checks, alternatives, supporting effects, score difference, eligibility and explanation. A decision is never a durable command to replay after restart.

Reject duplicate membership, foreign-home devices, invalid weights, unsupported settings, invalid bounds, inconsistent permissions and unknown owner types. Preserve valid independent automation if an isolated optimizer configuration fails validation. Uncertain ownership blocks writes for the affected thermostat.

### Local storage and runtime budget

Keep learning data in a separate, versioned store under the existing per-bridge climate storage directory. Use restricted files, serialized atomic replacement, schema checks, bounded allocation and explicit pruning. Keep critical command state in the existing durable automation transaction. A model reset must never erase a pending restoration.

Start with a 48-hour minute-resolution ring plus timestamped call events, up to 30 days of five-minute summaries, bounded forecasts and daily metrics. Retain enough information to evaluate the longest horizon and independent validation periods. Set explicit byte, sensor, zone and event caps after benchmarks. Show collection scope and retention. Pause stops decisions. Off stops new collection and allows bounded expiry. Provide immediate deletion of learning history, including affected derived relationships, while preserving unresolved control records.

Use internal Celsius values and durations in elapsed time. Convert temperature differences without a 32-degree offset. Keep display scale separate from the thermostat's command scale. Store only local identifiers required for matching. Never log credentials, raw account payloads or detailed occupancy timelines. No cloud training or automatic location lookup. Redact names, serials and room traces in routine diagnostics.

Reuse normal polling and batch writes. Fit models outside the time-critical control path. Bound work by recent history and supported relationships, reject stale asynchronous results and provide a timeout fallback to the ordinary calculation. Benchmark memory, event-loop delay, disk writes and decision time with 2, 3 and 8 zones, including missing sources and a slow bridge. No extra polling, training or history writes when disabled.

## Delivery sequence

Treat each milestone as a separately reviewable change. Keep the feature off by default. Completion of a milestone never turns on writes for an existing installation.

| Milestone | Build | Exit criteria |
| --- | --- | --- |
| 0. Lock down existing behavior | Record deterministic fixtures for existing rules, sensor groups, target attribution, time windows, restoration and native operation. Add the two example homes. | With the feature absent or off, the same inputs produce the same targets, timing, command sequence and HomeKit state. |
| 1. Read-only enrollment | Settings, home and zone membership, safe external-source acquisition, local observation store, data quality and a simple status view. | Obtain traces with no rules and with mixed active rules. No extra Nest writes, sensor setup changes or weather calls. |
| 2. Independent predictions | Trend and per-zone models, profile hints, residual heat, opt-in weather and indoor-only validation. | Replay both example homes. Forecasts are timestamped, scored and comparable without future data. |
| 3. Cross-zone estimates | Directional effects, source overlap, sensor-level forecasts, confidence, exclusions, uncertainty and drift. | Detect a known delayed effect in synthetic data. Withhold attribution for correlated or absent effects. |
| 4. Recommendations | Simulate feasible target steps, comfort constraints, explanatory dashboard and comparison metrics. | Review every action and rejection in replay. Recommendations remain read-only. |
| 5. Supervised rule control | Split preparation from dispatch, integrate one bounded proposal into the existing rule path and add immediate rollback controls. | Trial a single eligible rule while peers remain observation-only. Demonstrate benefit against ordinary control without degrading protected rooms or bypassing safeguards. |
| 6. Native and multi-zone control | Versioned ownership migration, native intent, no-rule adjustments, handoff, partial command failure and explicit enrollment of several writable zones. | Pass restart, downgrade, manual, race and restoration fixtures. Demonstrate each supported profile on representative equipment before enabling its write path. |
| 7. Optional refinements | Weighted and occupied-room strategies, comfort limits, scheduled anticipation, profile-specific extensions and optional equipment telemetry. | Validate each addition separately. Keep unsupported combinations in observation or recommendation mode. |

## Acceptance tests

Use a simulated clock, deterministic synthetic temperature histories and a fake dashboard that records every attempted command. Test both forecast accuracy and actual dispatch behavior. Give the simulator an independent model with noise, quantization, delay and missed updates. Avoid evaluating the predictor solely against copies of its own equations.

| ID | Fixture | Required outcome |
| --- | --- | --- |
| A1 | Radiant, downstairs native, upstairs averaging four sensors, 70°F and 72°F | Two separate targets. No downstairs rule is created. Observe-only downstairs receives zero optimizer commands. |
| A2 | Long downstairs call, then both calls off | Residual slab influence persists and decays. The model does not attribute all subsequent warming to upstairs. |
| A3 | Stairwell warms, bedrooms lag, 10 PM switch from 71.5°F to 69.5°F | No false cooling event. The incoming rule uses the bedroom forecast and preserves the write interval. |
| A4 | Manual 73°F and 66°F cases, including a prior temporary 69°F | Exact intent, no compounded offset, no immediate counter-command, upstairs stays at 72°F. Superseded restoration never runs. |
| A5 | Downstairs-only, upstairs-only, both and neither, followed by perfectly correlated calls | Separate directional evidence where possible. Unsupported effects lose authority when evidence expires. |
| A6 | Bathroom spike, warm outdoor keypad, stale weather feed | Excluded sensors have no influence. Use a validated indoor fallback or withhold the weather-dependent correction. |
| B1 | Three native thermostats, one furnace, no outdoor source or rules | Observe all three zones. No rule creation, provider calls, fabricated outdoor values or missing-weather error. |
| B2 | Three floors, all eight call patterns, one unsupported direction | Score each supported direction independently. Shared call time is counted once for the group. No damper, stage or fuel claims. |
| B3 | Add the overnight bedroom rule, then return to native | Transfer authority once. No duplicate adjustment or stale aggregate error. Other floors retain their targets. |
| B4 | Change the hardware grouping to three furnaces, then introduce rapid cooling | Invalidate old overlap estimates. Detect rising error, withdraw affected coordination and keep normal temperature control. |
| C1 | Overlapping rules, missing winning sensor, occupancy change, overnight window, daylight-saving transitions | Existing priority and availability behavior wins. No lower-priority substitution or accidental native takeover. |
| C2 | Follow-to-Follow, Follow-to-Fixed, Fixed-to-Follow, manual action at the boundary | Preserve the correct target source and fixed semantics. Resolve pending actions once. Reject a stale proposal. |
| C3 | Eco, Away, lock, mode change, native sensor change, restart pause, unsupported account evidence | No unsafe writes. Recover only when eligible and respect any explicit Resume requirement. |
| C4 | Echoed command, delayed acknowledgment, schedule recovery, device rounding, out-of-order Google or Nest updates | False manual adjustments never alter intent. Unresolved conflicts hold and then pause. |
| C5 | Whole-degree Fahrenheit and half-degree Celsius grids, narrow limits and large compensation | The total bound and minimum interval hold. No widening or extra write when no useful step fits. |
| C6 | Disconnect between two writes, process restart after persistence, failed restoration and corrupt model | No blind retry or replay. Reconcile ownership, replan peers and preserve newer user choices. |
| C7 | Native True Radiant, Early-On, unsupported auxiliary stages or unknown controller | Preserve native settings. Avoid double preheating. Unsupported actions remain blocked. |
| C8 | Multiple homes, duplicate sources, moved sensors, deleted zone, new configuration revision | No cross-home influence, duplicate sensor weight or stale authority. Relearn only what changed. |
| C9 | Off, Learn only, Recommend, Automatic with one restricted peer, then disable | No optimizer writes in read-only modes. One guarded release on withdrawal. Independent rules keep working. |
| C10 | Slow bridge, bad storage, missing models, 8 zones, browser closed | Existing fan, occupancy and thermostat control remain responsive. Decisions time out safely. Storage stays bounded. |

### Verification before enabling a profile

- Add unit tests for intent, filters, model, validation, score, quantization and ownership. Extend [automation](../test/climate-automation.test.js), [temperature intent](../test/temperature-intent.test.js), [rule windows](../test/rule-window.test.js), [heating response](../test/heating-response.test.js), [sensor setup](../test/temperature-sensor-setup.test.js) and [web dashboard](../test/web-dashboard.test.js) coverage.
- Run the repository's `npm run check` and packaging checks on supported Node and Homebridge versions. Confirm the distribution retains licenses, excludes unrelated media code and contains only required runtime assets. Verify no accessory identity changes and no regressions to schedules, presence, rule sorting or fan controls.
- Exercise embedded and standalone edit, save, cancellation, history, reset, permission, error and recovery flows. Test narrow displays and both units. Inspect logs and exports for private data.
- Validate on hardware separately. Record thermostat type, native timing, observed capabilities, source grouping, trial duration and unverified paths. Start with read-only traces. Allow a supervised, reversible trial only after review. Stop on unexpected intent changes, worsening comfort, repeated conflicting commands or missing feedback. Reconcile targets before ending the trial.

## Implementation handoff

**First change to build.** Re-read [AGENTS.md](../AGENTS.md), the [dashboard guide](../WEB_DASHBOARD.md) and the [automation code](../src/climate-automation.js) on the current branch. Start with A1, A3, B1 and C9. Capture the independent command sequence as a regression fixture. Implement enrollment and a read-only observer for an explicitly selected thermostat with no rule. Prove the same output with zero, one and multiple active temperature rules before adding predictions.

**Decisions to preserve.** Independent per-zone comfort, optional native participation, no required downstairs rule, indoor-only operation, directed learning, active rule priority, manual authority, native equipment protections, one writer, one combined limit, explanations and reversible opt-in control.

**Decisions still open.** Calibrate thresholds, response windows, hold duration, hard resource caps and profile-specific eligibility with representative traces. Decide whether a weather provider or direct equipment telemetry justifies a separate integration. Keep automated schedule anticipation and new sensor aggregation strategies optional. Demonstrate actual improvements before expanding defaults.

**Scope of this document.** Planning only. No feature implementation, test results, performance claims, hardware validation, package change or release is implied.

### Technical references

- Google Nest Help — [Zoned systems](https://support.google.com/googlehome/answer/9250906?hl=en), [True Radiant](https://support.google.com/googlehome/answer/9250165?hl=en), [Early-On](https://support.google.com/googlehome/answer/9246532?hl=en) and [Heat Pump Balance](https://support.google.com/googlehome/answer/9248719?hl=en). Confirm regional, equipment and thermostat compatibility at implementation time.
- U.S. Department of Energy — [Home heating systems and distribution](https://www.energy.gov/sites/default/files/2014/01/f6/homeHeating.pdf) and [radiant slab response and thermal mass](https://www.energy.gov/sites/prod/files/2013/11/f5/nationalbestpracticesmanual31545.pdf#page=266).
- Zurn — [Radiant Heating Design and Application Guide, chapter 3, suspended radiant floors](https://fergusonprod.a.bigcontent.io/v1/static/2003490_861585_installation#page=31). Background on hanging tube assemblies and insulation.
- ASHRAE Handbook — [Supervisory Control Strategies and Optimization, section 3.9](https://handbook.ashrae.org/Handbooks/A23/SI/a23_ch43/a23_ch43_si.aspx). Background on predictive control. All proposed plugin thresholds, scenarios and acceptance criteria in this plan require their own validation.
