# Solarman Inverter Card for Home Assistant

A dashboard card that shows a hybrid inverter's energy flow between solar,
grid, battery and home, with the details below.

![Inverter card](docs/card.png)

The card has no data source of its own. It displays the entities created by
the **Solarman** integration
([davidrapan/ha-solarman](https://github.com/davidrapan/ha-solarman)), so that
integration must be installed and working first. It was built and tested with
a Deye three-phase hybrid (the `deye_p3` profile); other profiles work as far
as they use the same entity names, and rows without data are simply hidden.

This repository is a small Home Assistant integration whose only job is to
serve the card and register it as a dashboard resource itself, so nothing has
to be added by hand.

## Install

1. Copy `custom_components/solarman_inverter_card` into your Home Assistant
   `config/custom_components/` folder (or add this repository to HACS as a
   custom repository) and restart Home Assistant.
2. *Settings → Devices & services → Add integration → Solarman Inverter Card*.
   There is nothing to configure. Alternatively add this line to
   `configuration.yaml` and restart:

   ```yaml
   solarman_inverter_card:
   ```

3. Add the card to a dashboard from the card picker (**Solarman inverter**)
   or in YAML:

   ```yaml
   type: custom:solarman-inverter-card
   ```

## Card options

All optional.

| Option | Default | Meaning |
|---|---|---|
| `title` | `Inverter` | Card title |
| `scale` | `1.1` | Size of text and graphics |
| `details` | `true` | `false` shows only the flow diagram |
| `controls` | `true` | `false` hides the battery work mode controls (full version only) |
| `min_width` | – | Minimum width in pixels (or a CSS length). When the card is narrower it scrolls sideways instead of squeezing the diagram |
| `max_width` | – | Maximum width in pixels (or a CSS length such as `60%`). The card stops growing there and is centred in its space |
| `language` | Home Assistant's | `en` or `pl`. Texts coming from the Solarman integration itself (states such as "Normal") are shown as it provides them |
| `prefix` | – | Part of the entity ids of the inverter to show, e.g. `inverter_deye`; only needed with more than one Solarman inverter |
| `entities` | – | Override single entities, e.g. `pv_power: sensor.my_pv_power` |

**Light version:** `type: custom:solarman-inverter-card-light` shows only the
flow diagram, without the detail tiles. It takes the same options;
`details: false` on the normal card does the same.

## What it shows

* **Flow diagram** – solar (top), grid (left), home (right) and battery
  (bottom) around the inverter. Moving
  dots show the direction of each flow and move faster with more power; a flow
  under 20 W is drawn as a thin idle line. Grid shows importing / exporting,
  the battery its state of charge and charging / discharging. The battery icon
  changes with the state of charge in five levels of 20 %. The ring around
  home is coloured by where the power comes from at that moment: solar
  (yellow), grid (blue) and battery (green), each in proportion to its share. The
  home icon takes the colour of the largest source. The Home detail tile
  matches: its icon has the dominant colour and its left edge is split by
  share. The
  dots flowing to home are coloured the same way: with three equal sources
  every third dot has the same colour. The same rule applies to the battery
  while it charges (yellow and blue for solar and grid; plain green while
  discharging) and to the grid while exporting (yellow and green for solar
  and battery; plain blue while importing).
* **Header** – inverter state, work mode and an alarm badge that turns red
  with the alarm or fault text (inverter alarm, inverter fault, battery alarm,
  battery fault).
* **Detail tiles** – solar strings, grid and home per phase, battery
  (including the charge and discharge current limits the BMS gives the
  inverter, shown in red as "blocked" at 0 A), inverter temperatures and
  losses, and the time-of-use programs with the active one highlighted.
* **Battery work mode** (full version, when the integration was added from the
  UI and a Deye hybrid inverter is found) – Summer / Winter / Force charge,
  the on-grid discharge limit and the Override BMS limits checkbox. See below.
* **History** – clicking a node of the diagram or a detail row opens the
  more-info dialog of its entity, with its history (a row with several values
  opens the first one: power for the PV strings and phases, SOC for the
  battery).

![Wide layout, dark theme, with an alarm](docs/card-wide-dark.png)

The screenshots are rendered from made-up demo values; the alarm is simulated.

## How entities are found

The card looks at the entities of the Solarman integration and matches them by
the end of their entity id (for example `…_pv_power`, `…_grid_power`,
`…_battery`). Renamed devices therefore keep working. If an entity has been
renamed by hand, point the card at it with `entities:`. The keys are listed at
the top of
[`solarman-inverter-card.js`](custom_components/solarman_inverter_card/frontend/solarman-inverter-card.js).

Sign conventions follow the Solarman Deye profiles: grid power is positive
when importing, battery power is positive when discharging.

The BMS current limits are taken from the sensors
`…_battery_bms_charging_current_limit` and
`…_battery_bms_discharging_current_limit` if the inverter definition has them,
and otherwise from the `BMS Charging Current` / `BMS Discharging Current`
attributes of the `Battery` sensor.

## Battery work mode (Deye hybrid inverters)

Added from the UI, the integration also creates three entities on an
"Inverter control" device, and the full card shows them under the diagram:

| Entity | Meaning |
|---|---|
| Work mode (`select`) | **Summer** – the battery charges from PV; the grid only keeps it at the discharge limit (export happens when the battery is full, as set by the inverter's own energy pattern). **Winter** – as Summer, but while the tariff sensor is off-peak the battery charges from the grid to 100 %. **Force charge** – charge from the grid to 100 % until another mode is chosen. |
| On-grid discharge limit (`number`) | State of charge the battery is not discharged below while the grid is there (time-of-use SOC of all six programs). |
| Override BMS limits (`switch`) | Puts the inverter in Lead-battery mode, in which it ignores the current limits sent by the BMS (useful when a BMS blocks charging or discharging after a restart). |

The integration writes the inverter's holding registers through the Solarman
integration's `read_holding_registers` / `write_multiple_registers` services
(the Deye hybrid register map), so the logger only ever talks to one client.
Only registers whose value differs are written, every write is read back and
retried, and a failed change is retried every 5 minutes; the reason is shown
in the card. All six time-of-use programs get the same target and grid
charging enabled; the program times and the energy pattern are left alone.
Changes happen only when you change a setting, when the tariff changes in
Winter mode, and at Home Assistant start.

**Override BMS limits** is guarded, because in Lead mode the inverter no
longer tapers the charge when the BMS asks for it:

* it needs a highest-cell-voltage sensor (found automatically when an entity
  ends in `_highest_cell_voltage`, or set in the options);
* before Lead mode is switched on the charge voltages are capped (absorption
  and equalization at the configured voltage, default 276 V, float 8 V
  lower), equalization is switched off, and the shutdown / restart / low
  voltages are set to 3.10 / 3.25 / 3.15 V per cell; while overriding, the
  discharge limit becomes a voltage target from an approximate LiFePO4 curve;
* it switches itself off – back to Lithium mode, with every changed register
  put back as it was – when the highest cell reaches the limit (default
  3.55 V) or the cell sensor gives no value for 10 minutes, and leaves a
  notification.

Settings (**Settings → Devices & services → Solarman Inverter Card →
Configure**): tariff sensor and its off-peak state(s) (comma separated; for
example `offpeak`), highest cell voltage sensor, the cell voltage that ends
the override, and the charge voltage while overriding.

## License

Copyright (C) 2026 Mateusz Ryczko

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License version 3 as published by the Free
Software Foundation. It is distributed without any warranty; see
[LICENSE](LICENSE).

Not affiliated with Solarman, Deye or the ha-solarman project.
