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

## License

Copyright (C) 2026 Mateusz Ryczko

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License version 3 as published by the Free
Software Foundation. It is distributed without any warranty; see
[LICENSE](LICENSE).

Not affiliated with Solarman, Deye or the ha-solarman project.
