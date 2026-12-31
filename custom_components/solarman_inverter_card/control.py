"""Battery work mode control for Deye hybrid inverters (Solarman profiles deye_p3 / deye_hybrid).

The controller owns three settings, shown as entities and in the card:

* work mode   - summer: the battery charges from PV; the grid only keeps it at the discharge limit.
                winter: as summer, but during the off-peak tariff the battery charges from the grid to 100 %.
                force_charge: charge from the grid to 100 % until another mode is chosen.
* discharge limit - the state of charge the battery is not discharged below while on grid.
* override BMS limits - switches the inverter to its Lead-battery mode, in which it ignores the
                current limits sent by the BMS. Before that the voltages that are dangerous for
                LiFePO4 in Lead mode are made safe, and the switch turns itself off when the highest
                cell reaches the configured voltage (or the cell sensor goes silent).

All changes are written through the Solarman integration's own register services, so there is only
one Modbus client talking to the logger. Only registers whose value differs are written, and every
write is read back.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from typing import Any, Callable

from homeassistant.components.persistent_notification import async_create as notify
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (
    CONF_CELL_ENTITY,
    CONF_CELL_LIMIT,
    CONF_LEAD_VOLTAGE,
    CONF_OFFPEAK_STATE,
    CONF_TARIFF_ENTITY,
    DEFAULT_CELL_LIMIT,
    DEFAULT_LEAD_VOLTAGE,
    DEFAULT_OFFPEAK_STATE,
    DOMAIN,
    MODES,
)

_LOGGER = logging.getLogger(__name__)

SOLARMAN = "solarman"
# Holding registers (Deye hybrid map)
R_CONTROL = 98  # battery control mode: 0 Lead, 1 Lithium (99 equalization, 100 absorption, 101 float, x0.1 V)
R_EQ_CYCLE = 105  # equalization cycle, days (0 = off)
R_OPERATION = 111  # battery operation mode: 0 Voltage, 1 Capacity
R_SHUTDOWN = 118  # shutdown, restart, low battery voltage (x0.1 V)
R_GRID_CHARGE = 130  # grid charging enabled
R_TOU_VOLT = 160  # 6 x time-of-use voltage target (x0.1 V)
R_TOU_SOC = 166  # 6 x time-of-use SOC target, then 172-177: 6 x charge source flags (1 = grid)
READS = [(98, 23), (128, 3), (160, 18)]
# Registers a Lead-mode override changes and puts back afterwards.
SNAPSHOT = [(99, 3), (105, 1), (111, 1), (118, 3), (160, 6)]

# LiFePO4 open-circuit volts per cell by state of charge, used to turn the discharge limit into a
# voltage target while the inverter works by voltage (Lead mode). The curve is flat: approximate.
LFP_CURVE = [(0, 3.00), (10, 3.20), (20, 3.24), (30, 3.26), (40, 3.28), (50, 3.29), (60, 3.30),
             (70, 3.31), (80, 3.32), (90, 3.34), (100, 3.45)]

WRITE_TRIES = 4
DEBOUNCE_S = 3
RETRY_S = 300
CELL_SILENT_S = 600


def _interp(soc: float) -> float:
    soc = max(0.0, min(100.0, soc))
    for (s0, v0), (s1, v1) in zip(LFP_CURVE, LFP_CURVE[1:]):
        if soc <= s1:
            return v0 + (v1 - v0) * (soc - s0) / (s1 - s0)
    return LFP_CURVE[-1][1]


class ControlError(Exception):
    """A register could not be read or written."""


class BatteryController:
    """Keeps the inverter's battery settings in line with the chosen mode."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        opts = {**entry.data, **entry.options}
        self.tariff_entity: str | None = opts.get(CONF_TARIFF_ENTITY) or None
        self.offpeak_states = {s.strip().lower() for s in str(opts.get(CONF_OFFPEAK_STATE, DEFAULT_OFFPEAK_STATE)).split(",") if s.strip()}
        self.cell_entity: str | None = opts.get(CONF_CELL_ENTITY) or None
        self.cell_limit = float(opts.get(CONF_CELL_LIMIT, DEFAULT_CELL_LIMIT))
        self.lead_voltage = float(opts.get(CONF_LEAD_VOLTAGE, DEFAULT_LEAD_VOLTAGE))
        self.cells = max(1, round(self.lead_voltage / 3.45))
        self._store: Store = Store(hass, 1, f"{DOMAIN}.control")
        self.mode = "summer"
        self.limit = 20
        self.override = False
        self.snapshot: dict[str, int] | None = None
        self.device_id: str | None = None
        self.last_applied: datetime | None = None
        self.last_error: str | None = None
        self.last_reason: str | None = None
        self._lock = asyncio.Lock()
        self._listeners: list[Callable[[], None]] = []
        self._unsubs: list[CALLBACK_TYPE] = []
        self._pending: CALLBACK_TYPE | None = None
        self._silent: CALLBACK_TYPE | None = None

    # ---- setup -----------------------------------------------------------
    async def async_setup(self) -> None:
        data = await self._store.async_load() or {}
        self.mode = data.get("mode", "summer") if data.get("mode") in MODES else "summer"
        self.limit = int(data.get("limit", 20))
        self.override = bool(data.get("override", False))
        self.snapshot = data.get("snapshot")
        self.device_id = self._find_inverter()
        if self.cell_entity is None:
            self.cell_entity = self._find_cell_sensor()
        if self.tariff_entity:
            self._unsubs.append(async_track_state_change_event(self.hass, [self.tariff_entity], self._tariff_changed))
        if self.cell_entity:
            self._unsubs.append(async_track_state_change_event(self.hass, [self.cell_entity], self._cell_changed))
        if not data:
            # first start: adopt the inverter's current discharge limit instead of imposing one
            self.hass.async_create_task(self._adopt_limit())
        elif self.override and not self.cell_entity:
            self.override = False  # never keep Lead mode on without the cell watchdog
            self._schedule("no cell sensor", 0)
        else:
            self._schedule("start", 10)
        if self.override:
            self._check_cell(self.hass.states.get(self.cell_entity) if self.cell_entity else None)

    async def async_unload(self) -> None:
        for unsub in self._unsubs:
            unsub()
        for timer in (self._pending, self._silent):
            if timer:
                timer()
        self._unsubs.clear()

    def _find_inverter(self) -> str | None:
        reg = er.async_get(self.hass)
        for ent in reg.entities.values():
            if ent.platform == SOLARMAN and ent.entity_id.startswith("select.") and ent.entity_id.endswith("_battery_control_mode") and ent.device_id:
                return ent.device_id
        return None

    def _find_cell_sensor(self) -> str | None:
        reg = er.async_get(self.hass)
        hits = sorted(e.entity_id for e in reg.entities.values()
                      if e.entity_id.startswith("sensor.") and e.entity_id.endswith("_highest_cell_voltage") and not e.disabled_by)
        return hits[0] if hits else None

    async def _adopt_limit(self) -> None:
        try:
            regs = await self._read(R_TOU_SOC, 1)
            soc = regs.get(R_TOU_SOC)
            if soc is not None and 5 <= soc <= 100:
                self.limit = soc
        except ControlError as err:
            _LOGGER.debug("Could not read the current discharge limit: %s", err)
        await self._save()
        self._notify()

    # ---- state for entities ----------------------------------------------
    @property
    def available(self) -> bool:
        return self.device_id is not None

    @property
    def override_available(self) -> bool:
        return self.available and self.cell_entity is not None

    def offpeak(self) -> bool | None:
        if not self.tariff_entity:
            return None
        st = self.hass.states.get(self.tariff_entity)
        if st is None or st.state in ("unknown", "unavailable"):
            return None
        return st.state.lower() in self.offpeak_states

    def target_soc(self) -> int:
        if self.mode == "force_charge" or (self.mode == "winter" and self.offpeak()):
            return 100
        return self.limit

    def attributes(self) -> dict[str, Any]:
        return {
            "target_soc": self.target_soc(),
            "offpeak": self.offpeak(),
            "tariff_entity": self.tariff_entity,
            "cell_entity": self.cell_entity,
            "cell_limit": self.cell_limit,
            "lead_voltage": self.lead_voltage,
            "override_target_voltage": self._volts(self.target_soc()) / 10 if self.override else None,
            "last_applied": self.last_applied.isoformat() if self.last_applied else None,
            "last_reason": self.last_reason,
            "last_error": self.last_error,
        }

    def add_listener(self, fn: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(fn)
        return lambda: self._listeners.remove(fn)

    def _notify(self) -> None:
        for fn in list(self._listeners):
            fn()

    async def _save(self) -> None:
        await self._store.async_save({"mode": self.mode, "limit": self.limit, "override": self.override, "snapshot": self.snapshot})

    # ---- user actions ----------------------------------------------------
    async def set_mode(self, mode: str) -> None:
        if mode not in MODES:
            raise ValueError(mode)
        self.mode = mode
        await self._changed(f"mode {mode}")

    async def set_limit(self, limit: float) -> None:
        self.limit = int(round(limit))
        await self._changed(f"discharge limit {self.limit} %")

    async def set_override(self, on: bool) -> None:
        if on and not self.override_available:
            raise ControlError("Override needs a highest-cell-voltage sensor (integration options)")
        if on:
            st = self.hass.states.get(self.cell_entity)
            v = self._cell_value(st)
            if v is not None and v >= self.cell_limit:
                raise ControlError(f"Highest cell is already at {v:.3f} V (limit {self.cell_limit:.2f} V)")
        self.override = on
        await self._changed("override on" if on else "override off", delay=0)
        if on:
            self._check_cell(self.hass.states.get(self.cell_entity))

    async def _changed(self, reason: str, delay: float = DEBOUNCE_S) -> None:
        await self._save()
        self._notify()
        self._schedule(reason, delay)

    # ---- triggers --------------------------------------------------------
    @callback
    def _tariff_changed(self, event: Event) -> None:
        if self.mode == "winter":
            self._schedule("tariff " + str(getattr(event.data.get("new_state"), "state", "?")), DEBOUNCE_S)
        self._notify()

    @staticmethod
    def _cell_value(st) -> float | None:
        if st is None or st.state in ("unknown", "unavailable", ""):
            return None
        try:
            v = float(st.state)
        except ValueError:
            return None
        return v / 1000 if v > 100 else v  # accept mV too

    @callback
    def _cell_changed(self, event: Event) -> None:
        self._check_cell(event.data.get("new_state"))

    @callback
    def _check_cell(self, st) -> None:
        if not self.override:
            return
        v = self._cell_value(st)
        if v is None:
            if self._silent is None:
                self._silent = async_call_later(self.hass, CELL_SILENT_S, self._cell_silent)
            return
        if self._silent:
            self._silent()
            self._silent = None
        if v >= self.cell_limit:
            self.hass.async_create_task(self._safety_off(f"highest cell reached {v:.3f} V (limit {self.cell_limit:.2f} V)"))

    @callback
    def _cell_silent(self, _now) -> None:
        self._silent = None
        if self.override:
            self.hass.async_create_task(self._safety_off(f"no cell voltage from {self.cell_entity} for {CELL_SILENT_S // 60} min"))

    async def _safety_off(self, why: str) -> None:
        if not self.override:
            return
        _LOGGER.warning("Override BMS limits switched off: %s", why)
        notify(self.hass, f"Override BMS limits was switched off: {why}. The inverter is back in Lithium mode.",
               title="Inverter battery", notification_id=f"{DOMAIN}_safety")
        self.override = False
        await self._changed("safety: " + why, delay=0)

    @callback
    def _schedule(self, reason: str, delay: float) -> None:
        if self._pending:
            self._pending()
        self.last_reason = reason

        @callback
        def _run(_now) -> None:
            self._pending = None
            self.hass.async_create_task(self.async_apply(reason))

        self._pending = async_call_later(self.hass, delay, _run)

    # ---- register access ------------------------------------------------
    async def _read(self, address: int, count: int) -> dict[int, int]:
        if not self.device_id:
            raise ControlError("No Solarman inverter with a battery control mode found")
        try:
            resp = await self.hass.services.async_call(
                SOLARMAN, "read_holding_registers", {"device": self.device_id, "address": address, "count": count},
                blocking=True, return_response=True)
        except Exception as err:  # noqa: BLE001 - the service wraps any transport error
            raise ControlError(f"read {address}+{count}: {err}") from err
        out = {int(k): int(v) for k, v in (resp or {}).items()}
        if any(address + i not in out for i in range(count)):
            raise ControlError(f"read {address}+{count}: incomplete answer")
        return out

    async def _write(self, address: int, values: list[int]) -> None:
        last = None
        for attempt in range(WRITE_TRIES):
            try:
                await self.hass.services.async_call(
                    SOLARMAN, "write_multiple_registers", {"device": self.device_id, "address": address, "values": values},
                    blocking=True)
            except Exception as err:  # noqa: BLE001
                last = f"write {address}: {err}"
            await asyncio.sleep(2)
            try:
                back = await self._read(address, len(values))
                if [back[address + i] for i in range(len(values))] == values:
                    _LOGGER.debug("wrote %s = %s", address, values)
                    return
                last = f"write {address}: read back {[back[address + i] for i in range(len(values))]}, wanted {values}"
            except ControlError as err:
                last = str(err)
            await asyncio.sleep(2 + 2 * attempt)
        raise ControlError(last or f"write {address} failed")

    def _volts(self, soc: int) -> int:
        """Target in 0.1 V for a state of charge while the inverter works by voltage."""
        if soc >= 100:
            return int(round(self.lead_voltage * 10))
        return int(round(_interp(soc) * self.cells * 10))

    def _plan(self, cur: dict[int, int]) -> list[tuple[int, list[int]]]:
        target = self.target_soc()
        plan: list[tuple[int, list[int]]] = []
        if self.override:
            cap = int(round(self.lead_voltage * 10))
            c = self.cells
            # made safe first, Lead mode last
            plan += [
                (99, [cap, cap, cap - 80]),  # equalization, absorption, float
                (R_EQ_CYCLE, [0]),
                (R_SHUTDOWN, [round(c * 31.0), round(c * 32.5), round(c * 31.5)]),
                (R_TOU_VOLT, [self._volts(target)] * 6),
                (R_OPERATION, [0]),
                (R_CONTROL, [0]),
            ]
        elif self.snapshot is not None:
            # the override was on: back to Lithium first, then put back what it changed
            plan += [(R_CONTROL, [1]), (R_OPERATION, [1])]
            for addr, count in SNAPSHOT:
                if addr == R_OPERATION:
                    continue
                vals = [self.snapshot.get(str(addr + i)) for i in range(count)]
                if all(v is not None for v in vals):
                    plan.append((addr, vals))
        plan += [(R_TOU_SOC, [target] * 6 + [1] * 6), (R_GRID_CHARGE, [1])]
        return plan

    async def async_apply(self, reason: str = "") -> None:
        if not self.available:
            self.last_error = "No Solarman inverter with a battery control mode found"
            self._notify()
            return
        async with self._lock:
            try:
                cur: dict[int, int] = {}
                for addr, count in READS:
                    cur.update(await self._read(addr, count))
                if self.override and self.snapshot is None:
                    # remember what the override is about to change (nothing to put back if the
                    # inverter was already in Lead mode, only the switch back to Lithium)
                    self.snapshot = (
                        {str(addr + i): cur[addr + i] for addr, count in SNAPSHOT for i in range(count)}
                        if cur.get(R_CONTROL) == 1 else {}
                    )
                    await self._save()
                written = []
                for addr, vals in self._plan(cur):
                    if [cur.get(addr + i) for i in range(len(vals))] != vals:
                        await self._write(addr, vals)
                        written.append(addr)
                        for i, v in enumerate(vals):
                            cur[addr + i] = v
                if not self.override and self.snapshot is not None:
                    self.snapshot = None
                    await self._save()
                self.last_applied = dt_util.utcnow()
                self.last_error = None
                _LOGGER.info("Applied %s (%s): wrote %s", self.mode, reason, written or "nothing")
            except ControlError as err:
                self.last_error = str(err)
                _LOGGER.warning("Could not apply %s (%s): %s; retrying in %s s", self.mode, reason, err, RETRY_S)
                self._schedule(reason, RETRY_S)
        self._notify()
