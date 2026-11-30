"""Solarman Inverter Card.

This integration has no entities of its own. It only serves a dashboard card
and loads it in the frontend; the card reads the entities created by the
Solarman integration (https://github.com/davidrapan/ha-solarman).

It can be added from the UI, or with a single line in configuration.yaml:

    solarman_inverter_card:
"""
from __future__ import annotations

from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import CARD_FILE, CARD_URL, DOMAIN

CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)


async def _async_register_card(hass: HomeAssistant) -> None:
    """Serve the card and load it in the frontend (once)."""
    if hass.data.get(DOMAIN):
        return
    hass.data[DOMAIN] = True
    integration = await async_get_integration(hass, DOMAIN)
    await hass.http.async_register_static_paths(
        [StaticPathConfig(CARD_URL, str(Path(__file__).parent / "frontend" / CARD_FILE), False)]
    )
    # the version query makes browsers fetch the new file after an update
    add_extra_js_url(hass, f"{CARD_URL}?v={integration.version}")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up from configuration.yaml (the key alone is enough)."""
    if DOMAIN in config:
        await _async_register_card(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up from the UI."""
    await _async_register_card(hass)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Nothing to tear down; the card stays loaded until Home Assistant restarts."""
    return True
