"""Config flow: one click; the options hold the battery work mode settings."""
from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector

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
)


class InverterCardConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add the card provider."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(title="Solarman Inverter Card", data={})
        return self.async_show_form(step_id="user")

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return InverterCardOptionsFlow()


class InverterCardOptionsFlow(OptionsFlow):
    """Tariff sensor for winter mode and the cell guard for the BMS override."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        opts = self.config_entry.options

        def sugg(key: str, default: Any = None) -> dict[str, Any]:
            value = opts.get(key, default)
            return {"suggested_value": value} if value is not None else {}

        schema = vol.Schema({
            vol.Optional(CONF_TARIFF_ENTITY, description=sugg(CONF_TARIFF_ENTITY)): selector.EntitySelector(
                selector.EntitySelectorConfig(domain=["sensor", "binary_sensor", "input_select", "select"])),
            vol.Optional(CONF_OFFPEAK_STATE, default=opts.get(CONF_OFFPEAK_STATE, DEFAULT_OFFPEAK_STATE)): str,
            vol.Optional(CONF_CELL_ENTITY, description=sugg(CONF_CELL_ENTITY)): selector.EntitySelector(
                selector.EntitySelectorConfig(domain="sensor")),
            vol.Optional(CONF_CELL_LIMIT, default=opts.get(CONF_CELL_LIMIT, DEFAULT_CELL_LIMIT)): selector.NumberSelector(
                selector.NumberSelectorConfig(min=3.40, max=3.65, step=0.005, unit_of_measurement="V", mode=selector.NumberSelectorMode.BOX)),
            vol.Optional(CONF_LEAD_VOLTAGE, default=opts.get(CONF_LEAD_VOLTAGE, DEFAULT_LEAD_VOLTAGE)): selector.NumberSelector(
                selector.NumberSelectorConfig(min=40, max=900, step=0.1, unit_of_measurement="V", mode=selector.NumberSelectorMode.BOX)),
        })
        return self.async_show_form(step_id="init", data_schema=schema)
