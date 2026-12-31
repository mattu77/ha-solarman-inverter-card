"""Override BMS limits (inverter in Lead-battery mode, guarded by the highest cell voltage)."""
from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .control import ControlError
from .entity import ControlEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([OverrideSwitch(entry.runtime_data, "override_bms_limits")])


class OverrideSwitch(ControlEntity, SwitchEntity):
    _attr_icon = "mdi:shield-off-outline"

    @property
    def available(self) -> bool:
        return self.ctl.override_available

    @property
    def is_on(self) -> bool:
        return self.ctl.override

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"cell_entity": self.ctl.cell_entity, "cell_limit": self.ctl.cell_limit, "lead_voltage": self.ctl.lead_voltage}

    async def async_turn_on(self, **kwargs: Any) -> None:
        try:
            await self.ctl.set_override(True)
        except ControlError as err:
            raise ServiceValidationError(str(err)) from err

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.ctl.set_override(False)
