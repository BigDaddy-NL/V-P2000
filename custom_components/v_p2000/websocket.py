"""Websocket-commando's voor het P2000-paneel en de dashboardkaarten.

Gegevens (meldingen, capcodes, adressen, helikopters) komen van de V-P2000-server; Home Assistant haalt ze op
(de browser hoeft de server niet zelf te kunnen bereiken). Blokken opslaan en testen mag alleen een beheerder.
"""

from __future__ import annotations

import asyncio
import re
import uuid
from typing import Any
from urllib.parse import urlencode

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import CONF_BLOKKEN, CONF_SERVER, CONF_SYNC_VERSIE, CONF_VOERTUIGNAMEN, DEFAULT_SERVER, DOMAIN, SIGNAL_MELDING, SIGNAL_TV, TV_DASHBOARD, USER_AGENT
from .logic import slugify, SOORTEN

_CAPCODE = vol.All(vol.Coerce(str), vol.Match(r"^\d{3,9}$"))
_ENTITEITEN = vol.All(vol.Coerce(list), [vol.Match(r"^[a-z_]+\.[a-z0-9_]+$")], vol.Length(max=50))
_ACTIES = vol.All(vol.Coerce(list), [vol.Match(r"^(rest_command|script|scene|automation|shell_command|button|input_button)\.[a-z0-9_]+$")], vol.Length(max=20))
_PCT = vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0, max=100)))

BLOK_SCHEMA = vol.Schema({
    vol.Optional("id"): vol.All(str, vol.Length(max=60)),
    vol.Required("naam"): vol.All(str, vol.Length(min=1, max=60)),
    vol.Optional("actief", default=True): bool,
    vol.Optional("capcodes", default=[]): vol.All([_CAPCODE], vol.Length(max=200)),
    vol.Optional("lat"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=50.5, max=53.8))),
    vol.Optional("lon"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=3.2, max=7.3))),
    vol.Optional("vorm", default="cirkel"): vol.In(["cirkel", "rechthoek", "veelhoek"]),
    # zelf getekend gebied (punten [lon, lat]) en "alleen met een precies adres" (ronde 18; tekenen gebeurt in de app)
    vol.Optional("punten"): vol.Any(None, vol.All([vol.All([vol.Coerce(float)], vol.Length(min=2, max=2))], vol.Length(min=3, max=40))),
    vol.Optional("gebied_precies", default=False): bool,
    vol.Optional("straal_m"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=100, max=100000))),
    vol.Optional("breedte_m"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=100, max=200000))),
    vol.Optional("hoogte_m"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=100, max=200000))),
    vol.Optional("adres", default=""): vol.All(str, vol.Length(max=200)),
    vol.Optional("disciplines", default=[]): [vol.In(SOORTEN)],
    vol.Optional("alleen_prio1", default=False): bool,
    vol.Optional("acties", default={}): vol.Schema({
        vol.Optional("lampen"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("entities", default=[]): _ENTITEITEN,
            vol.Optional("kleur", default="geen"): vol.In(["geen", "rood", "wit", "oranje", "blauw"]), vol.Optional("helderheid"): _PCT,
            vol.Optional("knipperen", default=False): bool, vol.Optional("uit_na_min", default=0): vol.All(vol.Coerce(int), vol.Range(min=0, max=1440)),
            vol.Optional("alleen_donker", default=False): bool,
            vol.Optional("per", default={}): vol.Schema({vol.Match(r"^[a-z_]+\.[a-z0-9_]+$"): vol.Schema({
                vol.Optional("kleur", default="geen"): vol.In(["geen", "rood", "wit", "oranje", "blauw"]), vol.Optional("helderheid"): _PCT,
                vol.Optional("knipperen", default=False): bool})}),
            vol.Optional("knipper_sec", default=30): vol.All(vol.Coerce(int), vol.Range(min=5, max=600)),
            vol.Optional("na_knipperen", default="aan"): vol.In(["aan", "uit"]),
            vol.Optional("aan_acties", default=[]): _ACTIES, vol.Optional("uit_acties", default=[]): _ACTIES,
            vol.Optional("timer", default=""): vol.Any("", vol.Match(r"^timer\.[a-z0-9_]+$"))}),
        vol.Optional("lichtkrant"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("soort", default="notify"): vol.In(["notify", "tekst", "mqtt"]),
            vol.Optional("doel", default=""): vol.Any("", vol.Match(r"^[a-z_]+\.[a-z0-9_]+$")), vol.Optional("topic", default=""): vol.All(str, vol.Length(max=200), vol.Match(r"^[^#+]*$")),
            vol.Optional("payload", default=""): vol.All(str, vol.Length(max=500)), vol.Optional("tekst", default="titel"): vol.In(["titel", "ruw"])}),
        vol.Optional("omroep"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("speakers", default=[]): _ENTITEITEN,
            vol.Optional("tts", default=""): vol.Any("", vol.Match(r"^tts\.[a-z0-9_]+$")), vol.Optional("volume"): _PCT,
            vol.Optional("tekst", default="spraak"): vol.In(["spraak", "leesbaar", "ruw", "sjabloon"]), vol.Optional("sjabloon", default=""): vol.All(str, vol.Length(max=20000)),
            vol.Optional("pauze_sec", default=20): vol.All(vol.Coerce(int), vol.Range(min=0, max=120)),
            vol.Optional("herhalen", default=1): vol.All(vol.Coerce(int), vol.Range(min=1, max=3)),
            vol.Optional("voertuignamen", default=[]): vol.All([vol.Schema({vol.Required("nummer"): vol.Match(r"^\d{2}-\d{4}$"),
                vol.Required("naam"): vol.All(str, vol.Length(min=1, max=60))})], vol.Length(max=100))}),
        vol.Optional("telefoon"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("diensten", default=[]): _ENTITEITEN,
            vol.Optional("kritiek", default=False): bool}),
        vol.Optional("script"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("entities", default=[]): _ACTIES}),
        vol.Optional("tv"): vol.Schema({vol.Optional("aan", default=False): bool, vol.Optional("schermen", default=[]): _ENTITEITEN,
            vol.Optional("stroom", default=""): vol.Any("", vol.Match(r"^media_player\.[a-z0-9_]+$")),
            vol.Optional("minuten", default=30): vol.All(vol.Coerce(int), vol.Range(min=0, max=240)), vol.Optional("na", default="stop"): vol.In(["stop", "uit"])}),
        vol.Optional("voorwaarde"): vol.Schema({vol.Optional("alleen_thuis", default=False): bool, vol.Optional("personen", default=[]): _ENTITEITEN}),
    }, extra=vol.REMOVE_EXTRA),
}, extra=vol.REMOVE_EXTRA)


def _entry(hass: HomeAssistant):
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return entries[0] if entries else None


def _sync(hass: HomeAssistant, conn, msg):
    """De Sync van de geladen integratie. Na een koppeling herlaadt de integratie even: dan None (paneel probeert opnieuw)."""
    e = _entry(hass)
    if e is None or not hasattr(e, "runtime_data"):
        conn.send_error(msg["id"], "niet_geladen", "V-P2000 wordt opnieuw geladen, probeer het zo nog eens")
        return None
    return e.runtime_data.sync


def _server(hass: HomeAssistant) -> str:
    e = _entry(hass)
    return ((e.options.get(CONF_SERVER) if e else None) or DEFAULT_SERVER).rstrip("/")


async def _haal(hass: HomeAssistant, pad: str, params: dict[str, Any] | None = None) -> Any:
    url = _server(hass) + pad + ("?" + urlencode({k: v for k, v in (params or {}).items() if v not in (None, "")}) if params else "")
    try:
        async with async_get_clientsession(hass).get(url, timeout=aiohttp.ClientTimeout(total=20), headers={"User-Agent": USER_AGENT},
                                                     allow_redirects=False) as resp:
            if resp.status != 200:
                raise HomeAssistantError(f"server: HTTP {resp.status}")
            return await resp.json(content_type=None)
    except (aiohttp.ClientError, asyncio.TimeoutError) as err:
        raise HomeAssistantError(f"server niet bereikbaar: {err}") from err


def schoon_blokken(ruw: list[dict]) -> list[dict]:
    """Valideren, slugs (uniek, voor sensor-namen) en id's toekennen."""
    uit, slugs = [], set()
    for b in ruw[:30]:
        b = BLOK_SCHEMA(b)
        slug = slugify(b["naam"]) or "blok"
        basis, n = slug, 2
        while slug in slugs:
            slug, n = f"{basis}_{n}", n + 1
        slugs.add(slug)
        b["slug"] = slug
        b["id"] = b.get("id") or uuid.uuid4().hex[:12]
        b["capcodes"] = list(dict.fromkeys(c.lstrip("0").rjust(7, "0") for c in b["capcodes"]))
        gebied = b.get("lat") is not None and b.get("lon") is not None
        if not gebied:
            b["lat"] = b["lon"] = None
        if not b["capcodes"] and not gebied:
            raise vol.Invalid(f"blok '{b['naam']}': kies capcodes of een gebied")
        uit.append(b)
    return uit


@callback
def registreer(hass: HomeAssistant) -> None:
    for cmd in (ws_config, ws_opslaan, ws_koppel, ws_koppel_verzoek, ws_koppel_status, ws_koppel_annuleer, ws_sdr, ws_sdr_aanmelden, ws_sdr_weg, ws_ontkoppel, ws_meldingen, ws_helis, ws_boom, ws_capcodes, ws_zoek, ws_abonneer, ws_test, ws_licht_aan_laten,
                ws_tv, ws_tv_abonneer, ws_tv_aan_laten, ws_tv_stoppen):
        websocket_api.async_register_command(hass, cmd)


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/config"})
@websocket_api.async_response
async def ws_config(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
    e = _entry(hass)
    if e is None:
        conn.send_error(msg["id"], "niet_ingesteld", "V-P2000 is niet ingesteld")
        return
    p = e.runtime_data
    conn.send_result(msg["id"], {
        "blokken": e.options.get(CONF_BLOKKEN, []), "server": e.options.get(CONF_SERVER, DEFAULT_SERVER),
        "admin": conn.user.is_admin, "bron": "server" if p.stream_connected else ("alarmeringdroid" if p.connected else None),
        "notify": sorted(f"notify.{n}" for n in hass.services.async_services().get("notify", {}) if n not in ("notify", "send_message", "persistent_notification")),
        "mqtt": "mqtt" in hass.config.components,
        "tv_dashboard": TV_DASHBOARD,
        "voertuignamen": e.options.get(CONF_VOERTUIGNAMEN, []), "koppeling": p.sync.status(conn.user.is_admin),
        "rest_commands": sorted(f"rest_command.{n}" for n in hass.services.async_services().get("rest_command", {}) if n != "reload"),
    })


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/blokken_opslaan", vol.Required("blokken"): list,
                                  vol.Optional("voertuignamen"): vol.All([vol.Schema({vol.Required("nummer"): vol.Match(r"^\d{2}-\d{4}$"),
                                      vol.Required("naam"): vol.All(str, vol.Strip, vol.Length(min=1, max=60))})], vol.Length(max=100))})
@websocket_api.async_response
async def ws_opslaan(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
    e = _entry(hass)
    try:
        blokken = schoon_blokken(msg["blokken"])
    except vol.Invalid as err:
        conn.send_error(msg["id"], "ongeldig", str(err))
        return
    namen = e.options.get(CONF_VOERTUIGNAMEN, [])
    if "voertuignamen" in msg:
        namen = msg["voertuignamen"]
    extra, waarschuwing = {}, None
    sync = e.runtime_data.sync
    if sync.gekoppeld:
        try:  # eerst naar de app, dan krijgen nieuwe blokken meteen hun vaste id
            blokken, extra[CONF_SYNC_VERSIE] = await sync.stuur(blokken, namen)
            blokken = schoon_blokken(blokken)
        except HomeAssistantError as err:
            waarschuwing = f"opgeslagen in HA, maar niet naar de app gestuurd: {err}"
    hass.config_entries.async_update_entry(e, options={**e.options, CONF_BLOKKEN: blokken, CONF_VOERTUIGNAMEN: namen, **extra})
    conn.send_result(msg["id"], {"blokken": blokken, "voertuignamen": namen, "waarschuwing": waarschuwing})


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/meldingen", vol.Optional("uren", default=2): vol.All(vol.Coerce(float), vol.Range(min=0.1, max=168)),
                                  vol.Optional("limit", default=300): vol.All(vol.Coerce(int), vol.Range(min=1, max=5000)), vol.Optional("metcoord", default=False): bool})
@websocket_api.async_response
async def ws_meldingen(hass, conn, msg) -> None:
    conn.send_result(msg["id"], await _haal(hass, "/api/meldingen", {"uren": msg["uren"], "limit": msg["limit"], "metcoord": "true" if msg["metcoord"] else None}))


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/helis"})
@websocket_api.async_response
async def ws_helis(hass, conn, msg) -> None:
    conn.send_result(msg["id"], await _haal(hass, "/api/helis"))


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/capcodes_boom"})
@websocket_api.async_response
async def ws_boom(hass, conn, msg) -> None:
    conn.send_result(msg["id"], await _haal(hass, "/api/capcodes/boom"))


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/capcodes", vol.Optional("regio"): vol.All(str, vol.Length(max=80)),
                                  vol.Optional("discipline"): vol.All(str, vol.Length(max=60)), vol.Optional("plaats"): vol.All(str, vol.Length(max=80)),
                                  vol.Optional("q"): vol.All(str, vol.Length(min=2, max=60))})
@websocket_api.async_response
async def ws_capcodes(hass, conn, msg) -> None:
    conn.send_result(msg["id"], await _haal(hass, "/api/capcodes", {k: msg.get(k) for k in ("regio", "discipline", "plaats", "q")} | ({"limit": 100} if msg.get("q") else {})))


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/zoek", vol.Required("q"): vol.All(str, vol.Length(min=2, max=120))})
@websocket_api.async_response
async def ws_zoek(hass, conn, msg) -> None:
    conn.send_result(msg["id"], await _haal(hass, "/api/zoek", {"q": msg["q"]}))


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/abonneer"})
@callback
def ws_abonneer(hass, conn, msg) -> None:
    """Live meldingen (zoals de server ze stuurt) naar het paneel/de kaarten."""
    @callback
    def stuur(m: dict) -> None:
        conn.send_message(websocket_api.event_message(msg["id"], m))
    conn.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_MELDING, stuur)
    conn.send_result(msg["id"])


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/test", vol.Required("blok"): dict})
@websocket_api.async_response
async def ws_test(hass, conn, msg) -> None:
    """Testknop: de acties van een (nog niet opgeslagen) blok uitvoeren met een testmelding."""
    try:
        blok = schoon_blokken([msg["blok"] | ({"capcodes": ["1234567"]} if not msg["blok"].get("capcodes") and msg["blok"].get("lat") is None else {})])[0]
    except vol.Invalid as err:
        conn.send_error(msg["id"], "ongeldig", str(err))
        return
    ev = {"id": "test", "groep": blok["slug"], "groep_naam": blok["naam"], "groepen": [blok["slug"]], "melding": "P 2 TEST V-P2000 testmelding",
          "tekstmelding": "Dit is een testmelding van V-P2000", "plaats": "Testdorp", "prio1": "0", "bron": "test"}
    conn.send_result(msg["id"], {"log": await _entry(hass).runtime_data.acties.voer_uit(blok, ev, test=True)})


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/licht_aan_laten", vol.Optional("blok"): str})
@websocket_api.async_response
async def ws_licht_aan_laten(hass, conn, msg) -> None:
    conn.send_result(msg["id"], {"geannuleerd": _entry(hass).runtime_data.acties.licht_aan_laten(msg.get("blok"))})


# ---- TV-scherm (de kaart op het TV-dashboard vraagt hier wat er getoond moet worden) ----
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/tv"})
@websocket_api.async_response
async def ws_tv(hass, conn, msg) -> None:
    e = _entry(hass)
    tv = e.runtime_data.acties.tv if e else None
    if not tv:
        conn.send_result(msg["id"], {"actief": False})
        return
    m = tv["melding"]
    thuis = {"lat": hass.config.latitude, "lon": hass.config.longitude}
    uit = {"actief": True, "melding": m, "tot": tv["tot"], "thuis": thuis, "route": None}
    try:
        lat, lon = float(m.get("latitude")), float(m.get("longitude"))
        uit["naar"] = {"lat": lat, "lon": lon}
        uit["route"] = await _haal(hass, "/api/route", {"van": f"{thuis['lat']:.6f},{thuis['lon']:.6f}", "naar": f"{lat:.6f},{lon:.6f}"})
    except (TypeError, ValueError, HomeAssistantError):
        pass
    conn.send_result(msg["id"], uit)


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/tv_abonneer"})
@callback
def ws_tv_abonneer(hass, conn, msg) -> None:
    @callback
    def stuur() -> None:
        conn.send_message(websocket_api.event_message(msg["id"], {"wijziging": True}))
    conn.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_TV, stuur)
    conn.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/tv_aan_laten"})
@websocket_api.async_response
async def ws_tv_aan_laten(hass, conn, msg) -> None:
    conn.send_result(msg["id"], {"ok": _entry(hass).runtime_data.acties.tv_aan_laten()})


@websocket_api.websocket_command({vol.Required("type"): "v_p2000/tv_stoppen"})
@websocket_api.async_response
async def ws_tv_stoppen(hass, conn, msg) -> None:
    await _entry(hass).runtime_data.acties.tv_stoppen()
    conn.send_result(msg["id"], {"ok": True})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/koppel", vol.Required("code"): vol.All(str, vol.Length(min=4, max=20)),
                                  vol.Required("houden"): vol.In(["app", "ha", "beide"])})
@websocket_api.async_response
async def ws_koppel(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    try:
        await sync.koppel(msg["code"], msg["houden"])
    except HomeAssistantError as err:
        conn.send_error(msg["id"], "koppelen_mislukt", str(err))
        return
    conn.send_result(msg["id"], sync.status())  # niet via de entry: die herlaadt nu met de nieuwe blokken


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/koppel_verzoek", vol.Required("houden"): vol.In(["app", "ha", "beide"])})
@websocket_api.async_response
async def ws_koppel_verzoek(hass, conn, msg) -> None:
    """Inloggen via p2000.v-service.nl: geeft een code + link; HA wacht zelf op de bevestiging."""
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    try:
        j = await sync.verzoek(msg["houden"])
    except HomeAssistantError as err:
        conn.send_error(msg["id"], "koppelen_mislukt", str(err))
        return
    conn.send_result(msg["id"], j)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/koppel_status"})
@websocket_api.async_response
async def ws_koppel_status(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is not None:
        conn.send_result(msg["id"], sync.status())


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/koppel_annuleer"})
@websocket_api.async_response
async def ws_koppel_annuleer(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    sync.annuleer()
    conn.send_result(msg["id"], sync.status())


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/sdr"})
@websocket_api.async_response
async def ws_sdr(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    try:
        conn.send_result(msg["id"], {"ontvangers": await sync.sdr_lijst()})
    except HomeAssistantError as err:
        conn.send_error(msg["id"], "sdr_mislukt", str(err))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/sdr_aanmelden", vol.Required("naam"): vol.All(str, vol.Strip, vol.Length(min=2, max=60)),
                                  vol.Optional("plaats", default=""): vol.All(str, vol.Strip, vol.Length(max=80))})
@websocket_api.async_response
async def ws_sdr_aanmelden(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    try:
        conn.send_result(msg["id"], await sync.sdr_aanmelden(msg["naam"], msg["plaats"]))
    except HomeAssistantError as err:
        conn.send_error(msg["id"], "sdr_mislukt", str(err))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/sdr_weg", vol.Required("sdr"): vol.Match(r"^c-[0-9a-f]{8}$")})
@websocket_api.async_response
async def ws_sdr_weg(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    try:
        await sync.sdr_weg(msg["sdr"])
    except HomeAssistantError as err:
        conn.send_error(msg["id"], "sdr_mislukt", str(err))
        return
    conn.send_result(msg["id"], {"ok": True})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "v_p2000/ontkoppel"})
@websocket_api.async_response
async def ws_ontkoppel(hass, conn, msg) -> None:
    sync = _sync(hass, conn, msg)
    if sync is None:
        return
    await sync.ontkoppel()
    conn.send_result(msg["id"], sync.status())
