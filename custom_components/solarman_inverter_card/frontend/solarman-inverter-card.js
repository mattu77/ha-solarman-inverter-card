/*
 * Solarman inverter card for Home Assistant.
 * Animated energy-flow diagram (solar top, grid left, home right, battery bottom) with details below.
 * Reads the entities created by the Solarman integration (davidrapan/ha-solarman).
 *
 *   type: custom:solarman-inverter-card
 *   title: Inverter          # optional
 *   prefix: inverter_deye    # optional, only needed with more than one inverter
 *   scale: 1.1               # optional size factor (default 1.1)
 *   details: true            # optional, false hides the detail tiles
 *   language: pl             # optional: en or pl (default: Home Assistant's language)
 *   entities:                # optional overrides, key: entity_id
 *     pv_power: sensor.my_pv_power
 *
 * Part of ha-solarman-inverter-card, GPL-3.0.
 */
const COLORS = {
  pv: "var(--warning-color, #ffa600)",
  grid: "var(--info-color, #039be5)",
  battery: "var(--success-color, #43a047)",
  home: "var(--primary-color, #03a9f4)",
  bad: "var(--error-color, #db4437)",
  ok: "var(--success-color, #43a047)",
};
const IDLE_W = 20; // below this a flow is drawn as idle
const MIX_SLOTS = 12; // dots in the repeating colour pattern of a mixed flow (divides by 2, 3, 4 and 6)
const SOURCE_COLORS = { Solar: COLORS.pv, Grid: COLORS.grid, Battery: COLORS.battery };
// Battery icon by state of charge, in five levels of 20 %.
const batteryIcon = (soc) =>
  soc === null ? "mdi:battery-unknown"
  : soc <= 20 ? "mdi:battery-20" : soc <= 40 ? "mdi:battery-40" : soc <= 60 ? "mdi:battery-60" : soc <= 80 ? "mdi:battery-80" : "mdi:battery";
const BAD_STATES = new Set(["unavailable", "unknown", "none", ""]);

// Polish texts, keyed by the English text used in the code. The card follows Home Assistant's
// language (or `language:` in the card). Values that come from the Solarman integration itself
// (states such as "Normal" or "Zero Export To CT") are shown as that integration provides them.
const TEXTS = {
  pl: {
    Inverter: "Falownik", Solar: "Fotowoltaika", Grid: "Sieć", Home: "Dom", Battery: "Magazyn", "Time of use": "Harmonogram",
    Today: "Dziś", Total: "Łącznie", Frequency: "Częstotliwość", "Imported today": "Pobrano dziś", "Exported today": "Oddano dziś",
    "Backup output": "Wyjście awaryjne", Sources: "Źródła", "Used today": "Zużyto dziś", "SOC · health": "SOC · kondycja", Pack: "Pakiet",
    Temperature: "Temperatura", "Charge limit": "Limit ładowania", "Discharge limit": "Limit rozładowania",
    "Charged today": "Naładowano dziś", "Discharged today": "Rozładowano dziś", State: "Stan", Losses: "Straty", Mode: "Tryb",
    "Energy pattern": "Priorytet", Schedule: "Dni", blocked: "zablokowane", Idle: "Bezczynność", Importing: "Pobór",
    Exporting: "Oddawanie", Charging: "Ładowanie", Discharging: "Rozładowanie", "No alarms": "Brak alarmów",
    "Battery alarm": "Alarm magazynu", "Battery fault": "Usterka magazynu",
    "No Solarman inverter entities found. Install the Solarman integration, or set <code>prefix</code> or <code>entities</code> in the card.":
      "Nie znaleziono encji falownika z integracji Solarman. Zainstaluj integrację Solarman albo ustaw <code>prefix</code> lub <code>entities</code> w karcie.",
  },
};

const esc = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fix = (v, d) => Number(v).toFixed(d);
const power = (w) => (w === null ? "–" : Math.abs(w) >= 1000 ? `${fix(w / 1000, 2)} kW` : `${fix(w, 0)} W`);

// Each key is the end of a Solarman entity id; [domain, suffix].
const KEYS = {
  pv_power: "sensor", pv1_power: "sensor", pv2_power: "sensor", pv3_power: "sensor", pv4_power: "sensor",
  pv1_voltage: "sensor", pv2_voltage: "sensor", pv3_voltage: "sensor", pv4_voltage: "sensor",
  pv1_current: "sensor", pv2_current: "sensor", pv3_current: "sensor", pv4_current: "sensor",
  grid_power: "sensor", grid_frequency: "sensor",
  grid_l1_voltage: "sensor", grid_l2_voltage: "sensor", grid_l3_voltage: "sensor",
  grid_l1_power: "sensor", grid_l2_power: "sensor", grid_l3_power: "sensor",
  load_power: "sensor", load_l1_power: "sensor", load_l2_power: "sensor", load_l3_power: "sensor", load_ups_power: "sensor",
  battery_power: "sensor", battery: "sensor", battery_state: "sensor", battery_voltage: "sensor",
  battery_current: "sensor", battery_temperature: "sensor", battery_soh: "sensor",
  battery_bms_charging_current_limit: "sensor", battery_bms_discharging_current_limit: "sensor",
  device_state: "sensor", device_alarm: "sensor", device_fault: "sensor", device_relay: "sensor",
  temperature: "sensor", dc_temperature: "sensor", power_losses: "sensor",
  today_production: "sensor", total_production: "sensor", today_energy_import: "sensor", today_energy_export: "sensor",
  today_load_consumption: "sensor", today_battery_charge: "sensor", today_battery_discharge: "sensor",
  work_mode: "select", energy_pattern: "select", time_of_use: "select",
  battery_alarm: "binary_sensor", battery_fault: "binary_sensor",
};
for (let n = 1; n <= 6; n++) {
  KEYS[`program_${n}_time`] = "time";
  KEYS[`program_${n}_soc`] = "number";
  KEYS[`program_${n}_charging`] = "select";
}

const STYLE = `
  :host { display: block; }
  ha-card { font-size: calc(100% * var(--k)); padding: calc(16px * var(--k)); }
  /* optional minimum width: below it the card scrolls sideways instead of squeezing its contents */
  :host([data-minw]) ha-card { overflow-x: auto; }
  /* optional maximum width: the card stops growing there and is centred in the space it was given */
  :host([data-maxw]) ha-card { box-sizing: border-box; max-width: var(--maxw); margin-left: auto; margin-right: auto; }
  .inner { min-width: var(--minw, 0); }
  .head { display: flex; align-items: center; gap: calc(8px * var(--k)); flex-wrap: wrap; margin-bottom: calc(8px * var(--k)); }
  .title { font-size: 1.25em; font-weight: 500; flex: 1 1 auto; min-width: 0; }
  .chip { display: inline-flex; align-items: center; gap: calc(4px * var(--k)); padding: 2px calc(10px * var(--k));
          border-radius: 999px; font-size: 0.85em; line-height: 1.8; white-space: nowrap;
          background: var(--secondary-background-color); color: var(--primary-text-color); }
  .chip ha-icon { --mdc-icon-size: calc(16px * var(--k)); }
  .chip.alarm { color: #fff; font-weight: 500; background: ${COLORS.bad}; }
  .chip[hidden] { display: none; }

  .flow { position: relative; height: calc(400px * var(--k)); max-width: calc(560px * var(--k));
          margin: 0 auto calc(24px * var(--k)); }
  .flow svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .line { fill: none; stroke-width: calc(4px * var(--k)); stroke-linecap: round; vector-effect: non-scaling-stroke;
          stroke-dasharray: 0.1 calc(13px * var(--k)); opacity: 0.95; }
  .line.idle { stroke: var(--divider-color) !important; stroke-dasharray: none; stroke-width: 2px; opacity: 1; }
  .line.fwd { animation: flow-fwd var(--dur, 2s) linear infinite; }
  .line.rev { animation: flow-rev var(--dur, 2s) linear infinite; }
  @keyframes flow-fwd { from { stroke-dashoffset: calc(13.1px * var(--k)); } to { stroke-dashoffset: 0; } }
  @keyframes flow-rev { from { stroke-dashoffset: 0; } to { stroke-dashoffset: calc(13.1px * var(--k)); } }
  /* mixed flows (to home, into the battery, out to the grid): one path per source, each drawing
     only its own dots of a shared repeating pattern */
  .line.off { display: none; }
  .line.mix { stroke-dashoffset: var(--shift, 0px); }
  .line.mix.fwd { animation: flow-mix-fwd var(--dur, 12s) linear infinite; }
  .line.mix.rev { animation: flow-mix-rev var(--dur, 12s) linear infinite; }
  @keyframes flow-mix-fwd { from { stroke-dashoffset: calc(var(--period) + var(--shift)); } to { stroke-dashoffset: var(--shift); } }
  @keyframes flow-mix-rev { from { stroke-dashoffset: var(--shift); } to { stroke-dashoffset: calc(var(--period) + var(--shift)); } }
  @media (prefers-reduced-motion: reduce) { .line.fwd, .line.rev, .line.mix.fwd, .line.mix.rev { animation: none; } }
  .node { position: absolute; transform: translate(-50%, -50%); width: calc(92px * var(--k)); height: calc(92px * var(--k));
          box-sizing: border-box; border: calc(3px * var(--k)) solid var(--c); border-radius: 50%;
          background: var(--card-background-color, var(--ha-card-background, #fff));
          display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
          line-height: 1.2; }
  .node ha-icon { --mdc-icon-size: calc(22px * var(--k)); color: var(--c); }
  .node .v { font-size: 1.05em; font-weight: 600; white-space: nowrap; }
  .node .s { font-size: 0.72em; color: var(--secondary-text-color); white-space: nowrap; max-width: 92%;
             overflow: hidden; text-overflow: ellipsis; }
  .node.inv { border-radius: calc(18px * var(--k)); --c: var(--primary-text-color);
              width: calc(85px * var(--k)); height: calc(101px * var(--k)); }
  /* home: the ring is split by where the power comes from (solar / grid / battery) */
  .node.home { border-width: calc(5px * var(--k)); border-color: transparent;
               background: linear-gradient(var(--card-background-color, var(--ha-card-background, #fff)), var(--card-background-color, var(--ha-card-background, #fff))) padding-box,
                           var(--ring, linear-gradient(var(--divider-color), var(--divider-color))) border-box; }
  .node.off { opacity: 0.55; }
  .cap { position: absolute; transform: translate(-50%, 0); margin-top: calc(50px * var(--k)); font-size: 0.8em;
         color: var(--secondary-text-color); white-space: nowrap; }

  .tiles { margin-top: calc(14px * var(--k)); display: grid; gap: calc(8px * var(--k));
           grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
  .tile { border: 1px solid var(--divider-color); border-left: calc(4px * var(--k)) solid var(--c); border-radius: calc(8px * var(--k));
          padding: calc(8px * var(--k)) calc(10px * var(--k)); }
  /* Home tile: the left edge is split by source share (top to bottom: solar, grid, battery) */
  .tile.split { position: relative; border-left-color: transparent; }
  .tile.split::before { content: ""; position: absolute; left: calc(-4px * var(--k)); top: -1px; bottom: -1px;
                        width: calc(4px * var(--k)); background: var(--edge);
                        border-radius: calc(8px * var(--k)) 0 0 calc(8px * var(--k)); }
  .tile h4 { margin: 0 0 calc(4px * var(--k)); font-size: 1em; font-weight: 600; display: flex; align-items: center; gap: calc(6px * var(--k)); }
  .tile h4 ha-icon { --mdc-icon-size: calc(18px * var(--k)); color: var(--c); }
  .row { display: flex; justify-content: space-between; gap: calc(10px * var(--k)); font-size: 0.88em; padding: 1px 0; }
  .row[hidden] { display: none; }
  .row .k { color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .row .val { font-weight: 500; text-align: right; white-space: nowrap; flex: none; }
  .row.now .k, .row.now .val { color: var(--primary-color); font-weight: 600; }
  .row .bad { color: ${COLORS.bad}; }
  .row[data-entity] { cursor: pointer; border-radius: 3px; }
  .row[data-entity]:hover { background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
  .row[data-entity]:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
  .flow [data-entity] { cursor: pointer; }
  .flow [data-entity]:hover { filter: brightness(1.15); }
  .flow [data-entity]:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
  .missing { padding: calc(8px * var(--k)); color: var(--secondary-text-color); }
`;

// Detail tiles. A row is [label, fn(card) -> text | {text, bad} | null, (program number,) history keys];
// null hides the row. Clicking a row opens the more-info dialog (history) of the first of its keys
// that has an entity.
const join = (parts) => {
  const p = parts.filter((x) => x !== null && x !== undefined);
  return p.length ? p.join(" · ") : null;
};
const TILES = [
  {
    title: "Solar", icon: "mdi:solar-power-variant", color: COLORS.pv,
    rows: [
      ...[1, 2, 3, 4].map((n) => [`PV${n}`, (c) => join([c.fmt(`pv${n}_power`, "W"), c.fmt(`pv${n}_voltage`, 0, " V"), c.fmt(`pv${n}_current`, 1, " A")]), [`pv${n}_power`, `pv${n}_voltage`, `pv${n}_current`]]),
      ["Today", (c) => c.fmt("today_production", 1, " kWh"), ["today_production"]],
      ["Total", (c) => c.fmt("total_production", 0, " kWh"), ["total_production"]],
    ],
  },
  {
    title: "Grid", icon: "mdi:transmission-tower", color: COLORS.grid,
    rows: [
      ...[1, 2, 3].map((n) => [`L${n}`, (c) => join([c.fmt(`grid_l${n}_voltage`, 0, " V"), c.fmt(`grid_l${n}_power`, "W")]), [`grid_l${n}_power`, `grid_l${n}_voltage`]]),
      ["Frequency", (c) => c.fmt("grid_frequency", 2, " Hz"), ["grid_frequency"]],
      ["Imported today", (c) => c.fmt("today_energy_import", 1, " kWh"), ["today_energy_import"]],
      ["Exported today", (c) => c.fmt("today_energy_export", 1, " kWh"), ["today_energy_export"]],
    ],
  },
  {
    title: "Home", icon: "mdi:home-lightning-bolt", color: COLORS.home,
    rows: [
      ...[1, 2, 3].map((n) => [`L${n}`, (c) => c.fmt(`load_l${n}_power`, "W"), [`load_l${n}_power`]]),
      ["Backup output", (c) => c.fmt("load_ups_power", "W"), ["load_ups_power"]],
      ["Sources", (c) => c.sourcesRow(), ["load_power"]],
      ["Used today", (c) => c.fmt("today_load_consumption", 1, " kWh"), ["today_load_consumption"]],
    ],
  },
  {
    title: "Battery", icon: "mdi:battery-high", color: COLORS.battery,
    rows: [
      ["SOC · health", (c) => join([c.fmt("battery", 0, " %"), c.fmt("battery_soh", 0, " %")]), ["battery", "battery_soh"]],
      ["Pack", (c) => join([c.fmt("battery_voltage", 1, " V"), c.fmt("battery_current", 1, " A")]), ["battery_voltage", "battery_current"]],
      ["Temperature", (c) => c.fmt("battery_temperature", 1, " °C"), ["battery_temperature"]],
      ["Charge limit", (c) => c.limit("charging"), ["battery_bms_charging_current_limit"]],
      ["Discharge limit", (c) => c.limit("discharging"), ["battery_bms_discharging_current_limit"]],
      ["Charged today", (c) => c.fmt("today_battery_charge", 1, " kWh"), ["today_battery_charge"]],
      ["Discharged today", (c) => c.fmt("today_battery_discharge", 1, " kWh"), ["today_battery_discharge"]],
    ],
  },
  {
    title: "Inverter", icon: "mdi:sine-wave", color: "var(--primary-text-color)",
    rows: [
      ["State", (c) => join([c.text("device_state"), c.text("device_relay")]), ["device_state", "device_relay"]],
      ["Temp. AC / DC", (c) => join([c.fmt("temperature", 1), c.fmt("dc_temperature", 1, " °C")]), ["temperature", "dc_temperature"]],
      ["Losses", (c) => c.fmt("power_losses", "W"), ["power_losses"]],
      ["Mode", (c) => c.text("work_mode"), ["work_mode"]],
      ["Energy pattern", (c) => c.text("energy_pattern"), ["energy_pattern"]],
    ],
  },
  {
    title: "Time of use", icon: "mdi:clock-outline", color: "var(--secondary-text-color)", programs: true,
    rows: [
      ["Schedule", (c) => c.text("time_of_use"), ["time_of_use"]],
      ...[1, 2, 3, 4, 5, 6].map((n) => [(c) => c.programLabel(n), (c) => c.program(n), n, [`program_${n}_soc`, `program_${n}_charging`, `program_${n}_time`]]),
    ],
  },
];


// Diagram items that open the history of an entity when clicked: [element, history keys].
const GRAPH = [
  [(el) => el.node.pv, ["pv_power"]],
  [(el) => el.node.grid, ["grid_power"]], [(el) => el.f["grid.cap"], ["grid_power"]],
  [(el) => el.node.battery, ["battery_power", "battery"]], [(el) => el.f["battery.cap"], ["battery_power", "battery"]],
  [(el) => el.node.home, ["load_power"]],
  [(el) => el.node.inv, ["device_state", "temperature"]],
];

// `min_width` / `max_width` card options: a number of pixels or any CSS length (e.g. "60%").
function applyWidths(card, min, max) {
  const css = (value) => (value === undefined || value === null || value === "" ? "" : /^[0-9.]+$/.test(String(value)) ? `${value}px` : String(value));
  for (const [name, attr, value] of [["--minw", "data-minw", css(min)], ["--maxw", "data-maxw", css(max)]]) {
    if (value) {
      card.style.setProperty(name, value);
      card.setAttribute(attr, "");
    } else {
      card.style.removeProperty(name);
      card.removeAttribute(attr);
    }
  }
}

class SolarmanInverterCard extends HTMLElement {
  static getStubConfig() {
    return {};
  }

  setConfig(config) {
    this._config = config || {};
    this._ids = null;
    this._built = false;
    if (this._hass) this._update();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._ids || this._stateCount !== Object.keys(hass.states).length) this._resolve();
    // Re-render only when one of the entities this card uses has changed.
    let changed = first || !this._built;
    for (const id of this._used) {
      if (this._seen.get(id) !== hass.states[id]) {
        this._seen.set(id, hass.states[id]);
        changed = true;
      }
    }
    if (changed) this._update();
  }

  getCardSize() {
    return this._config && this._config.details === false ? 7 : 12;
  }

  // ---- entity lookup ----------------------------------------------------
  _resolve() {
    const hass = this._hass;
    const cfg = this._config || {};
    this._stateCount = Object.keys(hass.states).length;
    const reg = hass.entities || {};
    let pool = Object.keys(hass.states).filter((id) => reg[id] && reg[id].platform === "solarman");
    if (cfg.prefix) pool = pool.filter((id) => id.split(".")[1].includes(cfg.prefix));
    // With several inverters and no prefix, use the device that owns the first PV power sensor.
    const anchor = pool.find((id) => id.startsWith("sensor.") && id.endsWith("_pv_power"));
    if (!cfg.prefix && anchor && reg[anchor].device_id) pool = pool.filter((id) => reg[id].device_id === reg[anchor].device_id);
    const ids = {};
    for (const [key, domain] of Object.entries(KEYS)) {
      const hits = pool.filter((id) => id.startsWith(domain + ".") && id.endsWith("_" + key));
      hits.sort((a, b) => a.length - b.length);
      if (hits.length) ids[key] = hits[0];
    }
    Object.assign(ids, cfg.entities || {});
    this._ids = ids;
    this._used = new Set(Object.values(ids));
    this._seen = new Map();
  }

  // translate a text of this card; unknown texts and other languages fall back to English
  tr(text) {
    const table = TEXTS[this._lang];
    return (table && table[text]) || text;
  }

  _state(key) {
    const id = this._ids[key];
    return id ? this._hass.states[id] : undefined;
  }

  num(key) {
    const st = this._state(key);
    if (!st || BAD_STATES.has(String(st.state).toLowerCase())) return null;
    const v = Number(st.state);
    return Number.isFinite(v) ? v : null;
  }

  text(key) {
    const st = this._state(key);
    return !st || BAD_STATES.has(String(st.state).toLowerCase()) ? null : String(st.state);
  }

  fmt(key, digits, unit = "") {
    const v = this.num(key);
    if (v === null) return null;
    return digits === "W" ? power(v) : `${fix(v, digits)}${unit}`;
  }

  // BMS current limits: own sensors if the definition file has them, else attributes of the Battery sensor.
  limit(kind) {
    let v = this.num(`battery_bms_${kind}_current_limit`);
    if (v === null) {
      const st = this._state("battery");
      const raw = st && st.attributes[kind === "charging" ? "BMS Charging Current" : "BMS Discharging Current"];
      v = raw === undefined || raw === null || !Number.isFinite(Number(raw)) ? null : Number(raw);
    }
    if (v === null) return null;
    return v <= 0 ? { text: `0 A · ${this.tr("blocked")}`, bad: true } : `${fix(v, 0)} A`;
  }

  // Shares of the given sources in what is flowing right now. A source counts only while it
  // delivers power: solar production, grid import, battery discharge.
  _mix(names) {
    const watts = {
      Solar: Math.max(0, this.num("pv_power") || 0),
      Grid: Math.max(0, this.num("grid_power") || 0),
      Battery: Math.max(0, this.num("battery_power") || 0),
    };
    const parts = names.map((n) => [n, watts[n]]).filter((p) => p[1] >= IDLE_W);
    const total = parts.reduce((a, p) => a + p[1], 0);
    return total > 0 ? parts.map(([name, w]) => ({ name, color: SOURCE_COLORS[name], share: w / total })) : [];
  }

  // Where the power in the house comes from.
  sources() {
    return this._mix(["Solar", "Grid", "Battery"]);
  }

  sourcesText() {
    const src = this.sources();
    return src.length ? src.map((p) => `${this.tr(p.name).toLowerCase()} ${fix(p.share * 100, 0)} %`).join(" · ") : null;
  }

  // Compact, colour-coded shares for the Home tile (the full text is the tooltip).
  sourcesRow() {
    const src = this.sources();
    if (!src.length) return null;
    return {
      html: src.map((p) => `<span style="color:${p.color}">${fix(p.share * 100, 0)} %</span>`).join(" · "),
      title: this.sourcesText(),
    };
  }

  _programMinutes(n) {
    const t = this.text(`program_${n}_time`);
    const m = t && /^(\d{1,2}):(\d{2})/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  programLabel(n) {
    const t = this.text(`program_${n}_time`);
    return t ? t.slice(0, 5) : null;
  }

  program(n) {
    if (this._programMinutes(n) === null) return null;
    return join([this.fmt(`program_${n}_soc`, 0, " %"), this.text(`program_${n}_charging`)]);
  }

  _activeProgram() {
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    let best = null;
    let last = null;
    for (let n = 1; n <= 6; n++) {
      const m = this._programMinutes(n);
      if (m === null) continue;
      if (last === null || m >= last.m) last = { n, m };
      if (m <= cur && (best === null || m >= best.m)) best = { n, m };
    }
    return best ? best.n : last ? last.n : null; // before the first slot the last one is still running
  }

  // ---- rendering --------------------------------------------------------
  _build() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.addEventListener("click", (ev) => this._openHistory(ev));
      this.shadowRoot.addEventListener("keydown", (ev) => this._openHistory(ev));
    }
    const cfg = this._config || {};
    const node = (cls, x, y, icon, color) =>
      `<div class="node ${cls}" data-node="${cls}" style="left:${x}%;top:${y}%;--c:${color}">
         <ha-icon icon="${icon}"></ha-icon><div class="v" data-f="${cls}.v"></div><div class="s" data-f="${cls}.s"></div></div>`;
    const mixPaths = (line, d) =>
      Object.entries(SOURCE_COLORS)
        .map(([name, color]) => `<path class="line mix off" data-mix="${line}:${name}" d="${d}" stroke="${color}"></path>`)
        .join("");
    const tiles = cfg.details === false ? "" : `<div class="tiles">${TILES.map(
      (t, ti) => `<div class="tile" data-tile="${t.title}" style="--c:${t.color}"><h4><ha-icon icon="${t.icon}" data-tileicon="${t.title}"></ha-icon>${esc(this.tr(t.title))}</h4>${t.rows
        .map((r, ri) => `<div class="row" data-row="${ti}.${ri}"><span class="k">${typeof r[0] === "string" ? esc(this.tr(r[0])) : ""}</span><span class="val"></span></div>`)
        .join("")}</div>`
    ).join("")}</div>`;
    this.shadowRoot.innerHTML = `<style>${STYLE}</style>
      <ha-card><div class="inner">
        <div class="head">
          <div class="title">${esc(cfg.title || this.tr("Inverter"))}</div>
          <span class="chip" data-chip="state"><ha-icon icon="mdi:sine-wave"></ha-icon><span></span></span>
          <span class="chip" data-chip="mode"><ha-icon icon="mdi:cog-outline"></ha-icon><span></span></span>
          <span class="chip" data-chip="alarm"><ha-icon icon="mdi:check-circle"></ha-icon><span></span></span>
        </div>
        <div class="flow">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path class="line idle" data-line="pv" d="M50 13 L50 50" stroke="${COLORS.pv}"></path>
            <path class="line idle" data-line="grid" d="M14 50 L50 50" stroke="${COLORS.grid}"></path>
            <path class="line idle" data-line="battery" d="M50 87 L50 50" stroke="${COLORS.battery}"></path>
            <path class="line idle" data-line="home" d="M50 50 L86 50" stroke="var(--primary-text-color)"></path>
            ${mixPaths("grid", "M14 50 L50 50")}
            ${mixPaths("battery", "M50 87 L50 50")}
            ${mixPaths("home", "M50 50 L86 50")}
          </svg>
          ${node("pv", 50, 13, "mdi:solar-power-variant", COLORS.pv)}
          ${node("grid", 14, 50, "mdi:transmission-tower", COLORS.grid)}
          ${node("battery", 50, 87, "mdi:battery-high", COLORS.battery)}
          ${node("home", 86, 50, "mdi:home-lightning-bolt", COLORS.home)}
          ${node("inv", 50, 50, "mdi:sine-wave", "var(--primary-text-color)")}
          <div class="cap" data-f="grid.cap" style="left:14%;top:50%"></div>
          <div class="cap" data-f="battery.cap" style="left:50%;top:87%"></div>
        </div>
        ${tiles}
        <div class="missing" data-missing hidden></div>
      </div></ha-card>`;
    const root = this.shadowRoot;
    this._el = {
      f: Object.fromEntries([...root.querySelectorAll("[data-f]")].map((e) => [e.dataset.f, e])),
      line: Object.fromEntries([...root.querySelectorAll("[data-line]")].map((e) => [e.dataset.line, e])),
      node: Object.fromEntries([...root.querySelectorAll("[data-node]")].map((e) => [e.dataset.node, e])),
      chip: Object.fromEntries([...root.querySelectorAll("[data-chip]")].map((e) => [e.dataset.chip, e])),
      row: Object.fromEntries([...root.querySelectorAll("[data-row]")].map((e) => [e.dataset.row, e])),
      missing: root.querySelector("[data-missing]"),
      mix: {},
      flow: root.querySelector(".flow"),
      homeTile: root.querySelector('[data-tile="Home"]'),
      batteryIcons: [root.querySelector('[data-node="battery"] ha-icon'), root.querySelector('[data-tileicon="Battery"]')].filter(Boolean),
    };
    for (const e of root.querySelectorAll("[data-mix]")) {
      const [line, name] = e.dataset.mix.split(":");
      (this._el.mix[line] = this._el.mix[line] || {})[name] = e;
    }
    this._mixSig = {};
    this._built = true;
  }

  _set(el, text) {
    const t = text === null || text === undefined ? "" : String(text);
    if (el.textContent !== t) el.textContent = t;
  }

  // seconds a dot needs to advance one step; faster for more power: 50 W -> 3.5 s, 5 kW -> 1.3 s
  _stepSeconds(watts) {
    return Number(clamp(3.5 - 1.1 * Math.log10(Math.max(Math.abs(watts), 50) / 50), 0.6, 3.5).toFixed(1));
  }

  // dir: +1 animates along the drawn path, -1 against it, 0 idle
  _line(name, watts, dir) {
    const el = this._el.line[name];
    const active = watts !== null && Math.abs(watts) >= IDLE_W && dir !== 0;
    const cls = !active ? "line idle" : dir > 0 ? "line fwd" : "line rev";
    if (el.getAttribute("class") !== cls) el.setAttribute("class", cls);
    if (active) {
      const dur = this._stepSeconds(watts) + "s";
      if (el.style.getPropertyValue("--dur") !== dur) el.style.setProperty("--dur", dur);
    }
  }

  // Dots of a mixed flow coloured by source. A repeating pattern of MIX_SLOTS dots is shared out
  // between the sources in proportion to their share and interleaved (1/3 each -> every third
  // dot has the same colour). dir: +1 along the drawn path, -1 against it.
  // Returns false when the flow is not shown this way (idle, or no source).
  _mixDots(line, watts, src, dir) {
    const paths = this._el.mix[line];
    if (watts === null || Math.abs(watts) < IDLE_W || !src.length || !dir) {
      if (this._mixSig[line]) {
        Object.values(paths).forEach((p) => p.setAttribute("class", "line mix off"));
        this._mixSig[line] = "";
      }
      return false;
    }
    const P = MIX_SLOTS;
    const step = 13 * this._k; // px between dots, same as the plain lines
    // dots per source: largest-remainder rounding of share * P
    const exact = src.map((p) => p.share * P);
    const counts = exact.map(Math.floor);
    let left = P - counts.reduce((a, b) => a + b, 0);
    exact.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { counts[i]++; left--; } });
    // spread each source's dots evenly over the pattern
    const given = src.map(() => 0);
    const order = [];
    for (let i = 0; i < P; i++) {
      let best = -1;
      let need = -Infinity;
      src.forEach((_, j) => {
        const n = (counts[j] * (i + 1)) / P - given[j];
        if (given[j] < counts[j] && n > need) { need = n; best = j; }
      });
      order.push(best);
      given[best]++;
    }
    const seconds = this._stepSeconds(watts);
    const sig = order.map((j) => src[j].name[0]).join("") + "|" + seconds + "|" + step + "|" + dir;
    if (sig === this._mixSig[line]) return true;
    this._mixSig[line] = sig;
    Object.values(paths).forEach((p) => p.setAttribute("class", "line mix off"));
    const used = [];
    src.forEach((source, j) => {
      const slots = order.map((o, i) => (o === j ? i : -1)).filter((i) => i >= 0);
      if (!slots.length) return;
      const path = paths[source.name];
      const dash = [];
      slots.forEach((slot, n) => {
        const gap = (slots[(n + 1) % slots.length] - slot + P) % P || P;
        dash.push("0.1", (gap * step - 0.1).toFixed(2));
      });
      path.style.strokeDasharray = dash.join(" ");
      path.style.setProperty("--period", `${P * step}px`);
      path.style.setProperty("--shift", `${-slots[0] * step}px`);
      path.style.setProperty("--dur", `${(seconds * P).toFixed(1)}s`);
      used.push(path);
    });
    void this._el.flow.offsetWidth; // restart the animations together so the colours stay in step
    used.forEach((p) => p.setAttribute("class", dir > 0 ? "line mix fwd" : "line mix rev"));
    return true;
  }

  // A flow that is either plain (one colour) or, when `src` is given, coloured by source.
  _flow(line, watts, dir, src) {
    if (this._mixDots(line, watts, src || [], dir)) {
      const base = this._el.line[line];
      if (base.getAttribute("class") !== "line off") base.setAttribute("class", "line off");
    } else {
      this._line(line, watts, dir);
    }
  }

  // make a detail row or diagram item open the history of its entity (the first key with an entity that has a state)
  _link(row, keys) {
    const id = (keys || []).map((k) => this._ids[k]).find((e) => typeof e === "string" && this._hass.states[e]) || "";
    if ((row.dataset.entity || "") === id) return;
    if (id) {
      row.dataset.entity = id;
      row.tabIndex = 0;
      row.setAttribute("role", "button");
    } else {
      delete row.dataset.entity;
      row.removeAttribute("tabindex");
      row.removeAttribute("role");
    }
  }

  _openHistory(ev) {
    const row = ev.target.closest && ev.target.closest("[data-entity]");
    if (!row || (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: row.dataset.entity }, bubbles: true, composed: true }));
  }

  _update() {
    if (!this._hass || !this._config) return;
    const cfg = this._config;
    const lang = String(cfg.language || (this._hass.locale && this._hass.locale.language) || this._hass.language || "en").slice(0, 2);
    if (lang !== this._lang) {
      this._lang = lang; // labels are part of the skeleton: rebuild when the language changes
      this._built = false;
    }
    if (!this._built) this._build();
    this._k = clamp(Number(cfg.scale || 1.1) || 1.1, 0.5, 3);
    this.style.setProperty("--k", String(this._k));
    applyWidths(this, cfg.min_width, cfg.max_width);
    const el = this._el;

    if (!Object.keys(this._ids).length) {
      el.missing.hidden = false;
      el.missing.innerHTML = this.tr("No Solarman inverter entities found. Install the Solarman integration, or set <code>prefix</code> or <code>entities</code> in the card.");
    } else {
      el.missing.hidden = true;
    }

    const pv = this.num("pv_power");
    const grid = this.num("grid_power"); // + import, - export
    const batt = this.num("battery_power"); // + discharge, - charge
    const load = this.num("load_power");
    const soc = this.num("battery");

    // nodes
    for (const [pick, keys] of GRAPH) this._link(pick(el), keys);
    this._set(el.f["pv.v"], power(pv));
    this._set(el.f["pv.s"], this.tr("Solar"));
    this._set(el.f["grid.v"], grid === null ? "–" : power(Math.abs(grid)));
    this._set(el.f["grid.s"], this.tr("Grid"));
    this._set(el.f["grid.cap"], grid === null ? "" : this.tr(Math.abs(grid) < IDLE_W ? "Idle" : grid > 0 ? "Importing" : "Exporting"));
    this._set(el.f["battery.v"], batt === null ? "–" : power(Math.abs(batt)));
    this._set(el.f["battery.s"], soc === null ? this.tr("Battery") : `${fix(soc, 0)} %`);
    const bicon = batteryIcon(soc);
    for (const i of el.batteryIcons) if (i.getAttribute("icon") !== bicon) i.setAttribute("icon", bicon);
    this._set(el.f["battery.cap"], batt === null ? "" : this.tr(Math.abs(batt) < IDLE_W ? "Idle" : batt > 0 ? "Discharging" : "Charging"));
    this._set(el.f["home.v"], power(load));
    this._set(el.f["home.s"], this.tr("Home"));
    this._set(el.f["inv.v"], this.text("device_state") || this.tr("Inverter"));
    this._set(el.f["inv.s"], this.fmt("temperature", 0, " °C") || "");
    // home ring, clockwise from the top: solar, grid, battery
    let at = 0;
    const stops = this.sources().map((p) => {
      const from = at;
      at += p.share * 100;
      return `${p.color} ${from.toFixed(1)}% ${at.toFixed(1)}%`;
    });
    const ring = stops.length ? `conic-gradient(${stops.join(", ")})` : "";
    if (el.node.home.style.getPropertyValue("--ring") !== ring) {
      if (ring) el.node.home.style.setProperty("--ring", ring);
      else el.node.home.style.removeProperty("--ring");
    }
    el.node.home.title = this.sourcesText() || "";
    // the home icon takes the colour of the source with the largest share
    const top = this.sources().reduce((m, p) => (m === null || p.share > m.share ? p : m), null);
    const homeColor = top ? top.color : "var(--secondary-text-color)";
    for (const target of [el.node.home, el.homeTile]) {
      // the Home detail tile's icon follows the same colour
      if (target && target.style.getPropertyValue("--c") !== homeColor) target.style.setProperty("--c", homeColor);
    }
    if (el.homeTile) {
      // ...and its left edge is split like the ring, top to bottom
      const edge = stops.length ? `linear-gradient(to bottom, ${stops.join(", ")})` : "";
      if (el.homeTile.style.getPropertyValue("--edge") !== edge) {
        if (edge) el.homeTile.style.setProperty("--edge", edge);
        else el.homeTile.style.removeProperty("--edge");
        el.homeTile.classList.toggle("split", !!edge);
      }
    }
    el.node.pv.classList.toggle("off", pv === null || pv < IDLE_W);
    el.node.grid.classList.toggle("off", grid === null);
    el.node.battery.classList.toggle("off", batt === null);

    // flows (paths are drawn: pv->inv, grid->inv, battery->inv, inv->home)
    this._line("pv", pv, pv !== null && pv > 0 ? 1 : 0);
    // grid: plain blue while importing; exported power is coloured by solar / battery share
    this._flow("grid", grid, grid === null ? 0 : grid > 0 ? 1 : -1, grid !== null && grid < 0 ? this._mix(["Solar", "Battery"]) : null);
    // battery: plain green while discharging; charging power is coloured by solar / grid share
    this._flow("battery", batt, batt === null ? 0 : batt > 0 ? 1 : -1, batt !== null && batt < 0 ? this._mix(["Solar", "Grid"]) : null);
    // home: always coloured by solar / grid / battery share
    this._flow("home", load, load !== null && load > 0 ? 1 : 0, this.sources());

    // chips
    const state = this.text("device_state");
    el.chip.state.hidden = !state;
    this._set(el.chip.state.lastElementChild, state);
    const mode = this.text("work_mode");
    el.chip.mode.hidden = !mode;
    this._set(el.chip.mode.lastElementChild, mode);
    const problems = [];
    for (const key of ["device_alarm", "device_fault"]) {
      const t = this.text(key);
      if (t && t.toUpperCase() !== "OK") problems.push(t);
    }
    for (const [key, label] of [["battery_alarm", "Battery alarm"], ["battery_fault", "Battery fault"]]) {
      if (this.text(key) === "on") problems.push(this.tr(label));
    }
    el.chip.alarm.classList.toggle("alarm", problems.length > 0);
    const icon = el.chip.alarm.firstElementChild;
    const wanted = problems.length ? "mdi:alert" : "mdi:check-circle";
    if (icon.getAttribute("icon") !== wanted) icon.setAttribute("icon", wanted);
    icon.style.color = problems.length ? "" : COLORS.ok;
    this._set(el.chip.alarm.lastElementChild, problems.length ? problems.join(", ") : this.tr("No alarms"));

    // detail tiles
    if (cfg.details !== false) {
      const active = this._activeProgram();
      TILES.forEach((t, ti) =>
        t.rows.forEach((r, ri) => {
          const row = el.row[`${ti}.${ri}`];
          const res = r[1](this);
          const hide = res === null || res === undefined;
          if (row.hidden !== hide) row.hidden = hide;
          if (hide) return;
          if (typeof r[0] === "function") this._set(row.firstElementChild, r[0](this));
          this._link(row, r.find(Array.isArray));
          const val = row.lastElementChild;
          const bad = typeof res === "object" && !!res.bad;
          if (typeof res === "object" && res.html !== undefined) {
            if (val.innerHTML !== res.html) val.innerHTML = res.html; // built here from numbers and fixed colours only
            row.title = res.title || "";
          } else {
            this._set(val, typeof res === "object" ? res.text : res);
          }
          val.classList.toggle("bad", bad);
          if (t.programs) row.classList.toggle("now", r[2] !== undefined && r[2] === active);
        })
      );
    }
  }
}

// Light version: the flow diagram only, without the detail tiles.
class SolarmanInverterCardLight extends SolarmanInverterCard {
  setConfig(config) {
    super.setConfig({ ...(config || {}), details: false });
  }
}

if (!customElements.get("solarman-inverter-card")) {
  customElements.define("solarman-inverter-card", SolarmanInverterCard);
  customElements.define("solarman-inverter-card-light", SolarmanInverterCardLight);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "solarman-inverter-card",
    name: "Solarman inverter",
    description: "Animated energy flow between solar, grid, battery and home, with inverter details.",
    preview: true,
  });
  window.customCards.push({
    type: "solarman-inverter-card-light",
    name: "Solarman inverter (light)",
    description: "Energy-flow diagram only, without the detail tiles.",
    preview: false,
  });
}
