"""Solarman Inverter Card.

This integration serves a dashboard card and loads it in the frontend; the card
reads the entities created by the Solarman integration
(https://github.com/davidrapan/ha-solarman). Set up from the UI it also adds a
battery work mode control for Deye hybrid inverters (see control.py).

It can be added from the UI, or with a single line in configuration.yaml:

    solarman_inverter_card:
"""
from __future__ import annotations

from pathlib import Path

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .card_loader import async_register_card, async_remove_card
from .const import CARD_FILE, CARD_URL, DOMAIN
from .control import BatteryController

PLATFORMS = [Platform.SELECT, Platform.NUMBER, Platform.SWITCH]

CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)


async def _async_register_card(hass: HomeAssistant) -> None:
    """Serve the card and load it in the frontend (once)."""
    if hass.data.get(DOMAIN):
        return
    hass.data[DOMAIN] = True
    integration = await async_get_integration(hass, DOMAIN)
    await async_register_card(
        hass, DOMAIN, CARD_URL, Path(__file__).parent / "frontend" / CARD_FILE, str(integration.version)
    )


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up from configuration.yaml (the key alone is enough)."""
    if DOMAIN in config:
        await _async_register_card(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up from the UI: the card, plus the battery work mode control entities."""
    await _async_register_card(hass)
    ctl = BatteryController(hass, entry)
    await ctl.async_setup()
    entry.runtime_data = ctl
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    return True


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Stop the battery control; the card stays loaded until Home Assistant restarts."""
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        await entry.runtime_data.async_unload()
    return ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Drop the card's dashboard resource when the last entry is deleted."""
    others = [e for e in hass.config_entries.async_entries(DOMAIN) if e.entry_id != entry.entry_id]
    if not others:
        await async_remove_card(hass, CARD_URL)
