"""Constants for the Solarman Inverter Card integration."""

DOMAIN = "solarman_inverter_card"
CARD_FILE = "solarman-inverter-card.js"
CARD_URL = f"/{DOMAIN}/{CARD_FILE}"

# Battery work mode control
MODES = ["summer", "winter", "force_charge"]
CONF_TARIFF_ENTITY = "tariff_entity"
CONF_OFFPEAK_STATE = "offpeak_state"
CONF_CELL_ENTITY = "cell_entity"
CONF_CELL_LIMIT = "cell_limit"
CONF_LEAD_VOLTAGE = "lead_voltage"
DEFAULT_OFFPEAK_STATE = "offpeak"
DEFAULT_CELL_LIMIT = 3.55
DEFAULT_LEAD_VOLTAGE = 276.0
