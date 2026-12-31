"""Work mode: summer, winter, force charge."""
from __future__ import annotations

from typing import Any

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import MODES
from .entity import ControlEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([WorkModeSelect(entry.runtime_data, "work_mode")])


class WorkModeSelect(ControlEntity, SelectEntity):
    _attr_options = MODES
    _attr_icon = "mdi:weather-sunny"

    @property
    def current_option(self) -> str:
        return self.ctl.mode

    @property
    def icon(self) -> str:
        return {"summer": "mdi:weather-sunny", "winter": "mdi:snowflake", "force_charge": "mdi:battery-charging-high"}[self.ctl.mode]

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return self.ctl.attributes()

    async def async_select_option(self, option: str) -> None:
        await self.ctl.set_mode(option)
