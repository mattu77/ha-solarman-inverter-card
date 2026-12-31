"""On-grid discharge limit."""
from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .entity import ControlEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([DischargeLimitNumber(entry.runtime_data, "discharge_limit")])


class DischargeLimitNumber(ControlEntity, NumberEntity):
    _attr_icon = "mdi:battery-arrow-down-outline"
    _attr_native_min_value = 5
    _attr_native_max_value = 100
    _attr_native_step = 1
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_mode = NumberMode.BOX

    @property
    def native_value(self) -> float:
        return self.ctl.limit

    async def async_set_native_value(self, value: float) -> None:
        await self.ctl.set_limit(value)
