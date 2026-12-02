"""Instellen van V-P2000: alleen de bron. Blokken en acties stel je daarna visueel in via het paneel "P2000"."""

from __future__ import annotations

import asyncio
from typing import Any

import aiohttp
import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .const import (
    CONF_BLOKKEN,
    CONF_GROEPEN_TEKST,
    CONF_SCAN_INTERVAL,
    CONF_SERVER,
    DEFAULT_SCAN_INTERVAL,
    DEFAULT_SERVER,
    DOMAIN,
    MAX_SCAN_INTERVAL,
    MIN_SCAN_INTERVAL,
    NAME,
    USER_AGENT,
)
from .logic import GroepenError, groep_naar_blok, parse_groepen


def _schema() -> vol.Schema:
    return vol.Schema(
        {
            vol.Optional(CONF_SERVER, default=DEFAULT_SERVER): TextSelector(TextSelectorConfig(type=TextSelectorType.URL)),
            vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): NumberSelector(
                NumberSelectorConfig(min=MIN_SCAN_INTERVAL, max=MAX_SCAN_INTERVAL, step=1, unit_of_measurement="s", mode=NumberSelectorMode.BOX)
            ),
        }
    )


async def _server_ok(hass: HomeAssistant, server: str) -> bool:
    try:
        async with async_get_clientsession(hass).get(
            server.rstrip("/") + "/api/status", timeout=aiohttp.ClientTimeout(total=10), headers={"User-Agent": USER_AGENT}, allow_redirects=False
        ) as resp:
            data = await resp.json(content_type=None)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
        return False
    return isinstance(data, dict) and data.get("ok") is True


async def _valideer(hass: HomeAssistant, user_input: dict[str, Any], errors: dict[str, str]) -> dict[str, Any] | None:
    server = str(user_input.get(CONF_SERVER) or "").strip().rstrip("/")
    if server and not server.startswith(("https://", "http://")):
        errors[CONF_SERVER] = "server_ongeldig"
        return None
    if server and not await _server_ok(hass, server):
        errors[CONF_SERVER] = "server_onbereikbaar"
        return None
    return {CONF_SERVER: server, CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL])}


class V2000ConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None and (opties := await _valideer(self.hass, user_input, errors)) is not None:
            return self.async_create_entry(title=NAME, data={}, options={**opties, CONF_BLOKKEN: []})
        return self.async_show_form(step_id="user", data_schema=self.add_suggested_values_to_schema(_schema(), user_input or {}), errors=errors)

    async def async_step_import(self, import_data: dict[str, Any]) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="already_configured")
        try:
            groepen = parse_groepen(import_data[CONF_GROEPEN_TEKST])
        except GroepenError:
            return self.async_abort(reason="ongeldige_yaml")
        return self.async_create_entry(title=NAME, data={}, options={
            CONF_SERVER: DEFAULT_SERVER, CONF_SCAN_INTERVAL: int(import_data[CONF_SCAN_INTERVAL]), CONF_BLOKKEN: [groep_naar_blok(g) for g in groepen]})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry) -> OptionsFlow:
        return V2000OptionsFlow()


class V2000OptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None and (opties := await _valideer(self.hass, user_input, errors)) is not None:
            return self.async_create_entry(data={**self.config_entry.options, **opties})
        huidig = {CONF_SERVER: self.config_entry.options.get(CONF_SERVER, DEFAULT_SERVER),
                  CONF_SCAN_INTERVAL: self.config_entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)}
        return self.async_show_form(step_id="init", data_schema=self.add_suggested_values_to_schema(_schema(), user_input or huidig), errors=errors)
