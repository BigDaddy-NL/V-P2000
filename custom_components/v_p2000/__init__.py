"""V-P2000: snelle P2000-alarmering in Home Assistant, visueel in te stellen.

Bronnen: de eigen V-P2000-server (live) met AlarmeringDroid als terugval. Instellen gaat in het paneel "P2000"
in de zijbalk: blokken (capcodes en/of gebied) met per blok wat er moet gebeuren (lampen, omroep, telefoon,
script). Voor elke nieuwe oproep in een blok gaat ook het event `v_p2000_alarm` af (voor eigen automations).
Dashboardkaarten: `custom:v-p2000-lijst-card` en `custom:v-p2000-kaart-card`.
"""

from __future__ import annotations

import pathlib
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType

from . import websocket
from .acties import Acties
from .const import (
    CONF_BLOKKEN,
    CONF_GROEPEN,
    CONF_GROEPEN_TEKST,
    CONF_SCAN_INTERVAL,
    CONF_SERVER,
    CONF_VOERTUIGNAMEN,
    DEFAULT_SCAN_INTERVAL,
    DEFAULT_SERVER,
    DOMAIN,
    EVENT_ALARM,
    MAX_SCAN_INTERVAL,
    MIN_SCAN_INTERVAL,
    PANEEL_URL,
    STATIC_URL,
    VERSION,
)
from .logic import groep_naar_blok
from .poller import V2000Poller
from .stream import V2000Stream
from .sync import Sync

PLATFORMS = [Platform.SENSOR, Platform.BINARY_SENSOR]

type V2000ConfigEntry = ConfigEntry[V2000Poller]

# Optionele YAML (oude manier), wordt één keer omgezet naar een config entry. Het paneel is de aanbevolen manier.
CONFIG_SCHEMA = vol.Schema(
    {
        DOMAIN: vol.Schema(
            {
                vol.Optional(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                    vol.Coerce(int), vol.Range(min=MIN_SCAN_INTERVAL, max=MAX_SCAN_INTERVAL)
                ),
                vol.Required(CONF_GROEPEN): vol.Schema({cv.string: vol.All(cv.ensure_list, [cv.string])}),
            }
        )
    },
    extra=vol.ALLOW_EXTRA,
)

TEST_SCHEMA = vol.Schema({vol.Required("melding"): cv.string, vol.Optional("groep"): cv.string})


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    # paneel-bestanden en dashboardkaarten (één keer per start van HA)
    map_ = pathlib.Path(__file__).parent / "frontend"
    await hass.http.async_register_static_paths([StaticPathConfig(STATIC_URL, str(map_), cache_headers=False)])
    frontend.add_extra_js_url(hass, f"{STATIC_URL}/v-p2000-kaarten.js?v={VERSION}")
    websocket.registreer(hass)

    async def _test_alarm(call: ServiceCall) -> None:
        entries = hass.config_entries.async_loaded_entries(DOMAIN)
        if not entries:
            raise ServiceValidationError("V-P2000 is niet ingesteld")
        blokken: list[dict[str, Any]] = entries[0].runtime_data.blokken
        wanted = call.data.get("groep")
        blok = next((b for b in blokken if wanted in (None, b["slug"], b["naam"])), None)
        if blok is None:
            raise ServiceValidationError(f"Onbekend blok '{wanted}'. Kies uit: {', '.join(b['slug'] for b in blokken)}")
        melding = call.data["melding"]
        ev = {"groep": blok["slug"], "groep_naam": blok["naam"], "groepen": [blok["slug"]], "capcodes": list(blok.get("capcodes") or []),
              "id": f"test-{int(time.time())}", "groep_id": "", "melding": melding, "tekstmelding": melding, "bron": "test"}
        hass.bus.async_fire(EVENT_ALARM, ev, context=call.context)
        # de acties van het blok (lampen, omroep, ...) ook uitvoeren, zoals bij een echte melding
        await entries[0].runtime_data.acties.voer_uit(blok, ev)

    async def _licht_aan_laten(call: ServiceCall) -> None:
        for e in hass.config_entries.async_loaded_entries(DOMAIN):
            e.runtime_data.acties.licht_aan_laten(call.data.get("groep"))

    hass.services.async_register(DOMAIN, "test_alarm", _test_alarm, schema=TEST_SCHEMA)
    hass.services.async_register(DOMAIN, "licht_aan_laten", _licht_aan_laten, schema=vol.Schema({vol.Optional("groep"): cv.string}))

    async def _tv_aan_laten(call: ServiceCall) -> None:
        for e in hass.config_entries.async_loaded_entries(DOMAIN):
            e.runtime_data.acties.tv_aan_laten()

    async def _tv_stoppen(call: ServiceCall) -> None:
        for e in hass.config_entries.async_loaded_entries(DOMAIN):
            await e.runtime_data.acties.tv_stoppen()

    hass.services.async_register(DOMAIN, "tv_aan_laten", _tv_aan_laten)
    hass.services.async_register(DOMAIN, "tv_stoppen", _tv_stoppen)

    if DOMAIN in config:
        conf = config[DOMAIN]
        tekst = "\n".join(f"{naam}: {', '.join(str(c) for c in codes)}" for naam, codes in conf[CONF_GROEPEN].items())
        hass.async_create_task(
            hass.config_entries.flow.async_init(
                DOMAIN, context={"source": SOURCE_IMPORT}, data={CONF_GROEPEN_TEKST: tekst, CONF_SCAN_INTERVAL: conf[CONF_SCAN_INTERVAL]}
            )
        )
    return True


def _blokken(entry: ConfigEntry) -> list[dict[str, Any]]:
    """Blokken uit de instellingen; oude 'groepen' (versie 1.x/2.0) worden blokken zonder acties."""
    if CONF_BLOKKEN in entry.options:
        return list(entry.options[CONF_BLOKKEN])
    return [groep_naar_blok(g) for g in entry.options.get(CONF_GROEPEN, [])]


async def async_setup_entry(hass: HomeAssistant, entry: V2000ConfigEntry) -> bool:
    if CONF_BLOKKEN not in entry.options:
        hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_BLOKKEN: _blokken(entry)})
    blokken = _blokken(entry)
    poller = V2000Poller(hass, entry.entry_id, blokken, int(entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)))
    server = entry.options.get(CONF_SERVER, DEFAULT_SERVER) or ""
    poller.acties = Acties(hass, blokken, server, entry.options.get(CONF_VOERTUIGNAMEN, []))
    # koppeling met de app (blokken en voertuignamen beide kanten op)
    poller.sync = Sync(hass, entry, server)
    await poller.sync.start()
    entry.async_on_unload(poller.sync.stop)
    poller.op_alarm = lambda blok, ev: hass.async_create_task(poller.acties.voer_uit(blok, ev), f"{DOMAIN} acties")
    entry.runtime_data = poller
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await poller.async_start()
    entry.async_on_unload(poller.async_stop)
    entry.async_on_unload(poller.acties.stop)
    if server:
        stream = V2000Stream(hass, poller, server)
        stream.start()
        entry.async_on_unload(stream.stop)

    # testveld(en) op het dashboard: input_text.p2000_test… → testalarm met de acties van het eerste blok
    testvelden = [e for e in hass.states.async_entity_ids("input_text") if e.startswith("input_text.p2000_test")]
    if testvelden and blokken:
        async def _testveld(event) -> None:
            nieuw = event.data.get("new_state")
            if nieuw is None or nieuw.state in ("", "unknown", "unavailable") or (event.data.get("old_state") is None):
                return
            blok = blokken[0]
            ev = {"groep": blok["slug"], "groep_naam": blok["naam"], "groepen": [blok["slug"]], "capcodes": list(blok.get("capcodes") or []),
                  "id": f"test-{int(time.time())}", "groep_id": "", "melding": nieuw.state, "tekstmelding": nieuw.state, "bron": "test"}
            hass.bus.async_fire(EVENT_ALARM, ev)
            await poller.acties.voer_uit(blok, ev)
        entry.async_on_unload(async_track_state_change_event(hass, testvelden, _testveld))

    # paneel in de zijbalk (iedereen mag kijken; opslaan alleen voor beheerders)
    if PANEEL_URL not in hass.data.get(frontend.DATA_PANELS, {}):
        await panel_custom.async_register_panel(
            hass, webcomponent_name="v-p2000-panel", frontend_url_path=PANEEL_URL, sidebar_title="P2000", sidebar_icon="mdi:alarm-light",
            module_url=f"{STATIC_URL}/v-p2000-panel.js?v={VERSION}", embed_iframe=True, require_admin=False, config={"versie": VERSION},
        )
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: V2000ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok and not [e for e in hass.config_entries.async_loaded_entries(DOMAIN) if e.entry_id != entry.entry_id]:
        frontend.async_remove_panel(hass, PANEEL_URL)
    return ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Bij verwijderen ook de bewaarde 'al gezien'-lijst vergeten."""
    await Store(hass, 1, f"{DOMAIN}.seen").async_remove()


async def _async_reload(hass: HomeAssistant, entry: V2000ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)
