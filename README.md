<!-- Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE. -->
<p align="center"><img src="homebridge-ui/public/nest-climate-cntrl-icon-512.png" alt="Nest Climate Cntrl" width="160" height="160"></p>

# Nest Climate Cntrl

[![Homebridge certification status](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-nest-climate-cntrl.json&style=flat&logo=homebridge&logoColor=white&label=)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge)

**Nest Climate Cntrl is climate automation plugin for Homebridge.** Use Nest thermostats with temperature sensors (can be nest or any homebridge exposed temp sensor), room fans and presence sensors exposed by other Homebridge plugins. Manage your climate rules through a Homebridge configuration interface or a standalone web dashboard.

**Stable release:** install `homebridge-nest-climate-cntrl` from npm. Climate rules are optional and disabled until you enable and save them.

Temperature groups and fan rules can run all day or be set to run at certain times of the day, including overnight. For example, use only bedroom sensors from 10 PM to 6 AM and a larger room average during the day. Drag rules into priority order; the dashboard shows which rule is active, scheduled, or waiting. [Set up time windows](WEB_DASHBOARD.md#time-windows-and-priority).

## What makes this plugin different

The focus is **temperature, heating, room airflow and occupancy-based climate automation**. Camera, doorbell and floodlight-camera accessories, video streaming and HomeKit Secure Video are outside this plugin's supported scope. Nest × Yale lock and weather accessories are also excluded.

The climate features extend the underlying Nest integration to coordinate devices across Homebridge plugins:
While it might be possible to create complicated automations with other temp sensors in homekit to change the nest temp this plugin makes it much easier to create climate rules to control the target temp based on multiple sensors, expose a home accupancy sensor based on states of other occupancy sensors in your home and also motion based on cameras etc and also create fan controls based on temp.  These rules can also vary by time of day.

| Feature | What you can do |
| --- | --- |
| **Redesigned Homebridge configuration UI and standalone web dashboard** | Use the shared visual application to find sensors and fans, create and edit rules, inspect execution status, pause/resume control and manage settings. The standalone dashboard adds direct temperature editing on thermostat cards. |
| **Climate temperature rules with Nest and non-Nest sensors** | Choose one temperature sensor or take an equal average of selected Nest and other Homebridge temp sensors. The rule makes bounded Nest target adjustments to follow your desired room temperature in **Heat mode**. Non-Nest readings participate in control through the plugin's rule engine. |
| **Homebridge ceiling and room fan rules** | Run fans above a room-temperature threshold or during Nest heating/cooling activity. Choose the last speed, a fixed speed or temperature-based speed with a cap. Order overlapping rules by priority; manual changes suspend automation for that fan. |
| **Heating response & tuning** | Choose the heating type, observe local heating cycles, and review evidence and confidence for each rule’s interval and adjustment recommendations. Apply each suggestion explicitly in Settings. |
| **Home/Away from Nest and non-Nest signals** | Combine Nest Home/Away with motion and occupancy sensors exposed by other Homebridge plugins. Use any/all logic, motion holds and an Away delay to publish a separate Apple Home occupancy sensor, with timed dashboard overrides. Google's native Home/Away and Eco states remain separate. |
| **Desired room temperature and manual-change policies** | Keep a sensor group active when someone changes Nest's target, or opt to pause after a manual change. Optionally show the group's measured and desired temperatures in Apple Home, separately for each thermostat. |
| **Live Nest controls** | Edit the desired room or Nest target directly on a web thermostat card, use Eco controls, inspect the native temperature source, and run the HVAC blower with timed actions. |
| **Dashboard schedules and runtime views** | Inspect reported weekly setpoints, the next planned change and observed heating/cooling totals with a weekly chart. |

**Execution is opt-in for each rule.** Review the inputs, select **Enable automatic execution**, and **Save changes**. Disabled rules remain drafts. The dashboard shows execution status, reasons for waiting or pausing, and immediate pause/resume controls. Previously active temperature and fan rules continue after restart once current readings and equipment checks pass. Deliberately paused rules stay paused. Enable **Pause after bridge restart** in Settings to require Resume instead. See the [first-rule walkthroughs](WEB_DASHBOARD.md#try-your-first-rules).

### Temperature groups: choose the rooms that matter

A temperature group represents the rooms whose readings you want to consider together. For example, give a group the name **Downstairs comfort**, choose the Nest thermostat serving that area, and enter a desired temperature of **21 °C**.

| Example | Sources to select | Group reading |
| --- | --- | --- |
| Nest sensors only | Living-room Nest sensor at 20 °C and dining-room Nest sensor at 22 °C | Equal average: 21 °C |
| Other Homebridge sensors only | Office sensor at 19 °C and study sensor at 21 °C | Equal average: 20 °C |
| Nest and other sensors together | Living-room Nest sensor at 20 °C and a Homebridge-exposed desk sensor at 22 °C | Equal average: 21 °C |

Choose **One selected sensor** to focus on a single room, or **Equal average of selected sensors** for a group. An enabled group adjusts Nest's heating target using the difference between the built-in thermostat temperature and the group's reading. The default adjustment limit is **±1.5 °C** around the desired room target, with at least **5 minutes** between adjustments.

Heating control requires **Heat mode**, **Eco off**, and the **built-in Nest sensor** as the actual control source. In **Follow thermostat and schedule** mode, the recommended default is **Set the desired room temperature**. A confirmed manual choice of **72 °F** sets the room target to **72 °F**. Nest’s actual target can differ as the rule compensates for the selected sensors. You can instead apply the change by the same number of degrees or pause automatic control. Explicit choices are preserved. The next confirmed Nest schedule target becomes the desired room temperature.

When the origin of a Nest change is unclear, the rule holds automatic adjustments while it checks. If the change remains unexplained after one minute, control pauses. In either automatic Follow mode, control can resume when Google confirms the previous Nest heating target and the rule has current readings. Open **Temperature change history** to review the source and confirmation details. Choose **Keep paused until I resume** to keep control with Nest. You can set the room target directly in the dashboard or enable **Show climate rule temperature in Apple Home** per thermostat. By default, Apple Home shows Nest’s own reading and adjusted target. See [room targets, manual changes and schedules](WEB_DASHBOARD.md#room-target-modes-manual-changes-and-nest-schedules). Temperature rules do not support cooling/range compensation, weighted averages or sensor-group schedules.

The controlled thermostat and the selected temperature sources have separate roles: only selected sources contribute to the room average. Include the controlled Nest as a source only when you want its reading counted.

For system-specific starting guidance and local observations, see [Heating response & tuning](WEB_DASHBOARD.md#heating-response--tuning). Collection leaves rule settings unchanged until you apply a recommendation.

A group does not create a separate physical heating/cooling zone or turn third-party sensors into native Nest sensors. **Temperature controlled by** shows Nest's reported sensor selection and the thermostat's climate rules, including which rule is actively controlling it. This panel is informational; manage native sensor selection in the Nest app and climate rules under **Climate rules**. [Create your first temperature group](WEB_DASHBOARD.md#temperature-group-example).

### Room fans: coordinate comfort with temperature or HVAC activity

For a ceiling fan exposed by another Homebridge plugin, create a rule to run when the selected rooms average above **24 °C**, with a **1 °C turn-off gap**. A fan started by this rule returns to its previous state when the average reaches **23 °C** or below. Alternatively, select **Thermostat is heating** or **Thermostat is cooling** as the run condition.

Every run condition offers three **Fan speed** choices: **Use last setting (on/off only)**, **Fixed speed**, or **Temperature-based speed**. A speed curve can use a 72 °F comfort target, increasing from 25% near 74 °F to 50% at 76 °F and a 75% cap at 78 °F. The run condition decides when the fan starts and stops; the speed choice determines airflow while it runs. [Configure a speed curve](WEB_DASHBOARD.md#temperature-based-fan-speed).

Several rules can share a fan. Drag rules into priority order, or use **Move up** and **Move down**; the top matching enabled rule controls each fan. For example, place a warm-room speed curve above fixed-speed circulation during cooling, followed by quiet circulation during heating. Save the order to apply it. The dashboard identifies the controlling rule for each fan. [Combine fan rules](WEB_DASHBOARD.md#multiple-rules-for-one-fan).

Normal speed changes are separated by at least a minute across rules. Manual changes suspend all automation for the affected fan until Resume. When no rule calls for it, a fan started by automation turns off; a previously running fan returns to its original speed within the final controlling cap. These room fans are separate from the **Nest HVAC blower**, which has its own timer controls. [Create and test an on/off fan rule](WEB_DASHBOARD.md#room-fan-example).

### Home/Away: bring several presence signals together

Create a **Home presence** rule using Nest Home/Away, a hallway motion sensor and an office occupancy sensor. Choose **Any selected source is positive** so any one of those signals can establish Home, or choose **All selected sources are positive** for a stricter condition.

For example, keep a motion detection positive for **10 minutes**, then require **20 minutes** without a matching Home condition before reporting Away. Continuously occupied sensors keep reporting Home; missing inputs cannot establish Away. Each enabled presence rule exposes a separate **Climate occupancy sensor** in Apple Home. Use **Force Home · 1 hour**, **Force Away · 1 hour**, or **Resume automatic presence** in the dashboard.

The combined sensor does not change Google's Home/Away or Eco settings. You can use its occupancy state in your own Apple Home automations. Existing native Nest Home/Away remains available separately. [Create and test a presence rule](WEB_DASHBOARD.md#homeaway-example).

### Adjust temperatures from the web dashboard

Click the target temperature on a thermostat card to open its inline editor. Use **− / +**, or enter a temperature, then choose **Apply**. **Cancel** closes an unsent edit.

An active climate rule edits **Desired room temperature** and retains its selected sensors. The smaller **Nest target** shows the compensated setting sent to the thermostat. Native control and paused rules edit Nest directly; a paused rule stays paused. Heat • Cool mode offers separate heating and cooling targets. Temperature action editing is available only in the standalone dashboard. [Temperature controls](WEB_DASHBOARD.md#change-temperature-from-a-thermostat-card).

### Admin interface and visual configuration

Choose **Celsius or Fahrenheit** under **Settings → Your dashboard → Temperature units** in the standalone dashboard, or **Settings → Temperature units** in the Homebridge plugin UI. Readings, targets and rule limits use your choice; existing rules retain their temperatures. See [temperature units](WEB_DASHBOARD.md#choose-temperature-units).

Open **Homebridge → Plugins → Nest Climate Cntrl → Settings** for the shared climate application. The Homebridge interface and optional standalone dashboard both have four areas:

- **Overview:** thermostat cards, supported live controls, schedules and runtime.
- **Sensors & fans:** searchable temperature, motion, occupancy and fan sources, with bridge availability.
- **Climate rules:** guided editors, previews, execution status, enable switches, pause/resume controls and presence overrides.
- **Settings:** dashboard and supported accessory options, saved with a clear indication when a bridge restart is needed.

Rule editors, field help, fan priority ordering, heating recommendations and execution status are available in both interfaces. Direct temperature editing on thermostat cards is available in the standalone dashboard. Open **Menu → Accounts & web access** inside Homebridge for account credentials and web access settings.

The layout adapts to desktop and phone screens. Web access has its own sign-in and supports direct HTTP, direct HTTPS with certificates in the plugin, or HTTPS through a local reverse proxy such as Nginx. [Set up the web dashboard](WEB_DASHBOARD.md).

### More Nest options

- **Legacy Google authentication:** keeps support for compatible existing refresh tokens. If you already have a working legacy token, you can continue using it; this plugin cannot issue a new one.
- **Eco switches:** optional Apple Home switches to enter and leave Eco mode.
- **HVAC fan timers:** configurable default duration and optional 15-, 30- and 60-minute action switches. These operate the blower connected to Nest.

Eco and fan-preset switches are off by default. Separate humidity sensors and Eve history are also configurable.

## Supported devices

Nest thermostats, associated Nest Temperature Sensors and Nest Heat Links supported by the Nest/Google connection. Heat Links connect compatible thermostats to heating equipment; available hot-water controls depend on the model and installation. Nest Protect and Nest Home/Away accessories remain available.

**Camera, doorbell, floodlight-camera, Nest × Yale lock and weather accessories are not supported.** Video streaming and HomeKit Secure Video are not provided.

Need those capabilities? Use [upstream Nest Accfactory](https://github.com/n0rt0nthec4t/homebridge-nest-accfactory). Nest Accfactory can run alongside this plugin with separate device ownership; see [coexistence guidance](MIGRATION.md#running-alongside-upstream).

### Thermostat commands in Apple Home

When you change a Nest thermostat’s mode, temperature, fan, child lock, display units or humidity settings, the plugin waits for Nest to accept the command before publishing the change to HomeKit. A failed request returns an error to the controller that made it. Other controllers and automations keep the last reported state until a command succeeds or Nest reports a change.

### No Response after a restart

When Homebridge starts, Apple Home may show **No Response** for a Nest thermostat, Heat Link, temperature sensor or Nest Home/Away sensor. Each accessory waits for its own data from Nest. If Google rejects sign-in, check the Homebridge log for the affected account and select **Reconnect** in the account warning. If needed, update the credentials under **Menu → Accounts & web access**.

Apple Home commands sent while an accessory is waiting for data are rejected. They will not run later. Once the accessory responds, check its current state and make the change again if needed.

### Nest Protect connection status

If the plugin loses authorization, it marks the affected smoke and carbon monoxide sensors as inactive with a fault in HomeKit. Treat the last reported alarm values as historical until the plugin receives current smoke, carbon monoxide and connectivity readings from that Protect.

If a temporary network failure interrupts account renewal, the existing connection may still receive updates. Each Protect gets five minutes to report smoke, carbon monoxide or connectivity data. While renewal is failing, each such report restarts the five-minute window for that device. A silent Protect shows a fault on both sensors and keeps its last alarm values. Signing back in alone does not clear the fault.

At startup, Homebridge restores cached accessories with their existing HomeKit service layout. While waiting for current readings, sensors without a fault indicator report a communication error.

Check the Homebridge log for the affected account and error code. Select **Reconnect** in the account warning to try the saved credentials again. If sign-in is rejected, review the account under **Menu → Accounts & web access** in Homebridge. Once readings resume, an offline device, a passed replacement date or a failed self-test can still cause a fault.

## Get started

**Previously used Nest Accfactory Plus?** Users of the earlier `homebridge-nest-accfactory-plus` plugin that was maintained here for legacy Google authentication should consult the [setup and pairing guide](https://github.com/pponce/homebridge-nest-climate-cntrl/blob/main/MIGRATION.md) before installing Nest Climate Cntrl. Moving between these packages requires fresh setup and Apple Home pairing. Existing Nest Climate Cntrl installations can update normally.

1. Use Homebridge **1.11.4+ or 2.4.0+** with Node **22 or 24**. Node **26** requires Homebridge **2.4.0+**.
2. Install **`homebridge-nest-climate-cntrl`** through Homebridge's plugin installer. A child bridge is recommended for a new installation.
3. Open **Plugins → Nest Climate Cntrl → Settings**. With no usable account configured, **Accounts & web access** opens automatically. Add your account and select **Save changes**. Future visits open **Overview** once credentials are saved.
4. Restart the plugin's bridge, then select the optional Apple Home features you want.

Google issue-token/cookie credentials and compatible existing legacy refresh tokens are supported. Legacy Nest access tokens are available for supported accounts. **No SDM project is required.** See [account setup](AUTHENTICATION.md).

The plugin stays inactive until a usable, non-excluded Nest or Google account is configured. It starts no dashboard listeners or climate automation in that state. Homebridge Settings remains available for account setup. Standalone web access is **off by default** and requires explicitly enabling **Menu → Accounts & web access → Enable standalone web dashboard**.

Live action buttons send commands immediately. Climate configuration uses **Save changes** in the shared interface. Accounts and network settings are under **Menu → Accounts & web access** and use **Save changes** on that page. Accessory and connection changes may require a bridge restart.

External discovery requires readable Homebridge accessories and the bridge's accessory-control configuration. Sensors or fans visible only in Apple Home are not accessible. Bridge PINs stay on the server.

Schedule entries show planned changes, not guaranteed hold-expiry times. Runtime is recorded while the plugin observes valid equipment state; it does not recover Nest history or estimate energy use.

## Web dashboard

Open **Plugins → Nest Climate Cntrl → Settings → Menu → Accounts & web access**, enable the optional standalone dashboard, create its web username/password and select **Save changes**. Restart the Nest child bridge, then visit its address, usually `https://<homebridge-host>:9444`.

The phone-friendly interface shows thermostat status, native controls, sensors, schedules and runtime. It also lets you save supported settings and enable temperature, occupancy and room-fan rules. The engine runs in the Nest bridge independently of an open browser.

If a selected temperature sensor is unavailable, the rule holds the Nest setting for the configured recovery time (five minutes by default). On pause, disable or sustained loss of usable inputs, the engine returns settings it still owns to their previous values when the equipment is reachable. It does not overwrite a newer manual change. **If the Homebridge host stops or its connection fails, Nest or a room fan may retain the last commanded state.** Keep the adjustment limit appropriate for your home and review execution status during initial testing.

On iPhone, open the address in Safari and choose **Share → Add to Home Screen** for the plum app icon. Choose direct **HTTP** for simple local access (passwords and dashboard data travel unencrypted), direct **HTTPS** with certificate settings in the plugin, or **HTTPS through reverse proxy** so Nginx handles certificates and redirects. Proxy mode uses HTTP on `127.0.0.1:9444`, requires your public HTTPS origin, and generates links without the internal port. Direct HTTPS is the default; its generated local certificate needs browser trust unless you supply a trusted certificate. Web access is off by default. See [complete setup and network options](WEB_DASHBOARD.md).

## Support this project

Support [pponce](https://github.com/pponce)'s development and maintenance of **Nest Climate Cntrl**:

- [GitHub Sponsors](https://github.com/sponsors/pponce)
- [PayPal](https://paypal.me/pponcedeleon)

These links fund this independently maintained project. Credits for the upstream code are listed below.

## Help

[Report an issue](https://github.com/pponce/homebridge-nest-climate-cntrl/issues) · [Release notes](https://github.com/pponce/homebridge-nest-climate-cntrl/releases) · [Migration](MIGRATION.md)

Maintained and supported by [pponce](https://github.com/pponce). Please report issues with Nest Climate Cntrl in this repository.

## Credits and licenses

Nest Climate Cntrl is a fork of **[Nest Accfactory](https://github.com/n0rt0nthec4t/homebridge-nest-accfactory)** by **[Mark Hulskamp / n0rt0nthec4t](https://github.com/n0rt0nthec4t)** and its contributors. Its Nest/Google authentication and API integration, device discovery and management, HomeKit accessory foundation, and supported Nest device implementations derive substantially from that project. We thank the upstream author and contributors for that foundation and their ongoing open-source work.

The climate rule engine, cross-plugin sensor and fan coordination, combined presence rules, heating-response tools, and climate dashboard are additions maintained in this fork. Maintenance and support for Nest Climate Cntrl are provided here.

Support links below use funding options published by the projects or their maintainers.

| Project | Contribution used here | License | Support |
| --- | --- | --- | --- |
| [Nest Accfactory](https://github.com/n0rt0nthec4t/homebridge-nest-accfactory) | Underlying Nest/Google integration and HomeKit device implementations | Apache-2.0 | [Sponsor Mark](https://github.com/sponsors/n0rt0nthec4t) · [Buy Me a Coffee](https://www.buymeacoffee.com/n0rt0nthec4t) |
| [HomeKitDevice](https://github.com/n0rt0nthec4t/HomeKitDevice) by n0rt0nthec4t | Shared accessory lifecycle, identity, services and messaging | Apache-2.0 | [Sponsor Mark](https://github.com/sponsors/n0rt0nthec4t) · [Buy Me a Coffee](https://www.buymeacoffee.com/n0rt0nthec4t) |
| [HomeKitHistory](https://github.com/n0rt0nthec4t/HomeKitHistory) by n0rt0nthec4t | Accessory history and Eve-compatible features | Apache-2.0 | [Sponsor Mark](https://github.com/sponsors/n0rt0nthec4t) · [Buy Me a Coffee](https://www.buymeacoffee.com/n0rt0nthec4t) |
| [fetchWrapper](https://github.com/n0rt0nthec4t/fetchWrapper) by n0rt0nthec4t | HTTP request handling, timeouts and retries | Apache-2.0 | [Sponsor Mark](https://github.com/sponsors/n0rt0nthec4t) · [Buy Me a Coffee](https://www.buymeacoffee.com/n0rt0nthec4t) |
| [fakegato-history](https://github.com/simont77/fakegato-history) | Eve protocol research acknowledged by HomeKitHistory | MIT | — |
| [homebridge-lib](https://github.com/ebaauw/homebridge-lib) | Eve type references acknowledged by HomeKitHistory | Apache-2.0 | [GitHub Sponsors](https://github.com/sponsors/ebaauw) · [PayPal](https://www.paypal.me/ebaauw/EUR) |
| [Google APIs](https://github.com/googleapis/googleapis/tree/master/google/rpc) | Included Google RPC protocol definitions | Apache-2.0 | — |

The shared libraries are included at pinned source revisions. Their author credits and license texts are preserved in the distributed plugin. The runtime and installed dependencies below retain their own licenses and notices.

| Project | Contribution used here | Support |
| --- | --- | --- |
| [Homebridge](https://github.com/homebridge/homebridge) | Plugin runtime and accessory APIs | [GitHub Sponsors](https://github.com/sponsors/Supereg) |
| [HAP-NodeJS](https://github.com/homebridge/HAP-NodeJS) | HomeKit protocol and accessory APIs used through Homebridge and HomeKitDevice | [GitHub Sponsors](https://github.com/sponsors/Supereg) · [PayPal](https://paypal.me/Supereg) |
| [Node.js](https://github.com/nodejs/node) | JavaScript runtime and standard library | [Contributor sponsorship links](https://github.com/nodejs/node#collaborators) |
| [plugin-ui-utils](https://github.com/homebridge/plugin-ui-utils) | Homebridge configuration interface integration | — |
| [protobuf.js](https://github.com/protobufjs/protobuf.js) | Protocol Buffers encoding and decoding | [GitHub Sponsors](https://github.com/sponsors/dcodeIO) |
| [Chalk](https://github.com/chalk/chalk) | Terminal log formatting | [Sponsor](https://github.com/chalk/chalk?sponsor=1) |
| [bonjour-service](https://github.com/onlxltd/bonjour-service) | Local service discovery | — |

See [LICENSE](LICENSE), [NOTICE](NOTICE), and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution and license details. Not affiliated with Google or Apple.

