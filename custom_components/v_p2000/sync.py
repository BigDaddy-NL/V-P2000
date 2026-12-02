"""Synchroniseren met de V-P2000-app (beide kanten op).

Home Assistant wordt een extra "apparaat" in hetzelfde profiel als de app (koppelen met de koppelcode uit de app).
Gedeeld: de blokken (naam, capcodes, gebied, diensten, alleen prio 1) en de eigen voertuignamen.
Alleen in HA: de acties per blok (lampen, omroep, TV, ...). Alleen in de app: de meldinginstellingen (geluid, trillen, ...).
De sleutel van het HA-apparaat staat in een eigen opslag (niet in de opties, dan herlaadt de integratie niet).
"""

from __future__ import annotations

import asyncio
import logging
from datetime import timedelta
from typing import Any

import aiohttp

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import CONF_BLOKKEN, CONF_SYNC_VERSIE, CONF_VOERTUIGNAMEN, DOMAIN, USER_AGENT
from .logic import SOORTEN

_LOGGER = logging.getLogger(__name__)
GEDEELD = ("naam", "actief", "capcodes", "lat", "lon", "vorm", "straal_m", "breedte_m", "hoogte_m", "adres", "disciplines", "alleen_prio1")
INTERVAL = timedelta(seconds=30)


def naar_server(b: dict) -> dict:
    uit = {k: b.get(k) for k in GEDEELD if b.get(k) is not None}
    if b.get("id") and len(str(b["id"])) == 36:
        uit["id"] = b["id"]
    return uit


def samenvoegen(server: list[dict], ha: list[dict]) -> list[dict]:
    """Blokken van de server, met de HA-acties van het blok met hetzelfde id (of anders dezelfde naam)."""
    per_id = {b.get("id"): b for b in ha}
    per_naam = {b.get("naam"): b for b in ha}
    uit = []
    for sb in server:
        hb = per_id.get(sb["id"]) or per_naam.get(sb["naam"]) or {}
        nieuw = {**hb, **{k: sb.get(k) for k in GEDEELD}, "id": sb["id"]}
        nieuw["disciplines"] = [d for d in (sb.get("disciplines") or []) if d in SOORTEN]
        nieuw.setdefault("acties", {})
        uit.append({k: v for k, v in nieuw.items() if v is not None or k in ("lat", "lon")})
    return uit


class Sync:
    def __init__(self, hass: HomeAssistant, entry, server: str) -> None:
        self.hass, self.entry, self.server = hass, entry, server.rstrip("/")
        self.store = Store(hass, 1, f"{DOMAIN}.koppeling")
        self.sleutel: str | None = None
        self.laatst: str | None = None  # tijd van de laatste geslaagde synchronisatie
        self.fout: str | None = None
        self._stop = None

    @property
    def gekoppeld(self) -> bool:
        return bool(self.sleutel)

    async def start(self) -> None:
        self.sleutel = ((await self.store.async_load()) or {}).get("sleutel")
        if self.sleutel and self.server:
            self._stop = async_track_time_interval(self.hass, self._tik, INTERVAL)
            self.hass.async_create_task(self.haal())

    @callback
    def stop(self) -> None:
        if self._stop:
            self._stop()
            self._stop = None

    async def _tik(self, _now: Any) -> None:
        await self.haal()

    async def _vraag(self, methode: str, pad: str, body: dict | None = None, sleutel: str | None = None) -> Any:
        kop = {"User-Agent": USER_AGENT}
        if sleutel or self.sleutel:
            kop["Authorization"] = f"Apparaat {sleutel or self.sleutel}"
        try:
            async with async_get_clientsession(self.hass).request(methode, self.server + pad, json=body, headers=kop, allow_redirects=False,
                                                                   timeout=aiohttp.ClientTimeout(total=15)) as resp:
                data = await resp.json(content_type=None) if resp.content_length != 0 else {}
                if resp.status >= 400:
                    raise HomeAssistantError((data or {}).get("fout") or f"HTTP {resp.status}")
                return data
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise HomeAssistantError(f"server niet bereikbaar: {err}") from err

    def _opslaan(self, blokken: list[dict], namen: list[dict], versie: int) -> None:
        from .websocket import schoon_blokken  # pas hier: voorkomt een kringverwijzing
        o = self.entry.options
        nieuw = {**o, CONF_BLOKKEN: schoon_blokken(blokken), CONF_VOERTUIGNAMEN: namen, CONF_SYNC_VERSIE: versie}
        if nieuw != dict(o):
            self.hass.config_entries.async_update_entry(self.entry, options=nieuw)

    async def haal(self, altijd: bool = False) -> None:
        """Wijzigingen uit de app ophalen (elke 30 s)."""
        if not self.sleutel:
            return
        try:
            j = await self._vraag("GET", "/api/apparaten/ik/blokken")
        except HomeAssistantError as err:
            self.fout = str(err)
            if "geen_toegang" in str(err):  # in de app ontkoppeld / verwijderd
                _LOGGER.warning("V-P2000: koppeling met de app bestaat niet meer")
                await self._vergeet()
            return
        self.fout = None
        self.laatst = _nu()
        if altijd or int(j.get("versie") or 0) != int(self.entry.options.get(CONF_SYNC_VERSIE) or -1):
            self._opslaan(samenvoegen(j.get("blokken") or [], self.entry.options.get(CONF_BLOKKEN, [])), j.get("voertuignamen") or [], int(j.get("versie") or 0))

    async def stuur(self, blokken: list[dict], namen: list[dict]) -> tuple[list[dict], int]:
        """Wijziging in HA naar de app sturen. Geeft de blokken met de id's van de server terug."""
        j = await self._vraag("PUT", "/api/apparaten/ik/blokken", {"blokken": [naar_server(b) for b in blokken][:20], "voertuignamen": namen[:100]})
        uit = [{**b, "id": sb["id"]} for b, sb in zip(blokken, j.get("blokken") or [])]
        self.fout, self.laatst = None, _nu()
        return uit, int(j.get("versie") or 0)

    async def koppel(self, code: str, houden: str) -> None:
        if not self.sleutel:
            j = await self._vraag("POST", "/api/apparaten", {"platform": "ha"}, sleutel=None)
            self.sleutel = j["sleutel"]
            await self.store.async_save({"sleutel": self.sleutel})
        await self._vraag("POST", "/api/apparaten/ik/koppel", {"code": code})
        if houden == "ha":
            o = self.entry.options
            blokken, versie = await self.stuur(o.get(CONF_BLOKKEN, []), o.get(CONF_VOERTUIGNAMEN, []))
            self._opslaan(blokken, o.get(CONF_VOERTUIGNAMEN, []), versie)
        else:
            await self.haal(altijd=True)
        if not self._stop:
            self._stop = async_track_time_interval(self.hass, self._tik, INTERVAL)

    async def ontkoppel(self) -> None:
        """HA-apparaat op de server verwijderen; de blokken blijven in HA en in de app staan."""
        if self.sleutel:
            try:
                await self._vraag("DELETE", "/api/apparaten/ik")
            except HomeAssistantError as err:
                _LOGGER.warning("V-P2000: ontkoppelen op de server mislukt: %s", err)
        await self._vergeet()

    async def _vergeet(self) -> None:
        self.stop()
        self.sleutel = None
        await self.store.async_save({})

    def status(self) -> dict:
        return {"gekoppeld": self.gekoppeld, "laatst": self.laatst, "fout": self.fout}


def _nu() -> str:
    from homeassistant.util import dt as dt_util
    return dt_util.now().isoformat(timespec="seconds")
