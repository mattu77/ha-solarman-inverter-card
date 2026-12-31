"""Base for the battery control entities."""
from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity import Entity

from .const import DOMAIN
from .control import BatteryController


class ControlEntity(Entity):
    """An entity that shows one setting of the battery controller."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, ctl: BatteryController, key: str) -> None:
        self.ctl = ctl
        self._attr_translation_key = key
        self._attr_unique_id = f"{ctl.entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, ctl.entry.entry_id)},
            name="Inverter control",
            manufacturer="ha-solarman-inverter-card",
            model="Battery work mode",
        )

    @property
    def available(self) -> bool:
        return self.ctl.available

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self.ctl.add_listener(self.async_write_ha_state))
