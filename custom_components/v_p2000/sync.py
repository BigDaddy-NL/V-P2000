"""Synchroniseren met de V-P2000-app (beide kanten op).

Home Assistant wordt een extra "apparaat" in hetzelfde profiel als de app (koppelen met de koppelcode uit de app).
Koppelen kan met de koppelcode uit de app, of door "in te loggen" via p2000.v-service.nl (koppelverzoek: HA vraagt een
code aan, de gebruiker bevestigt die op de site, ook met Google).
Gedeeld: de blokken (naam, capcodes, gebied, diensten, alleen prio 1) en de eigen voertuignamen.
Per kant: aan/uit per blok. Alleen in HA: de acties per blok (lampen, omroep, TV, ...). Alleen in de app: de meldinginstellingen.
De sleutel van het HA-apparaat staat in een eigen opslag (niet in de opties, dan herlaadt de integratie niet):
"sleutel" = gekoppeld, "los" = apparaat bestaat op de server maar is (nog) niet gekoppeld (ook eigenaar van een eigen SDR).
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import timedelta
from urllib.parse import urlsplit
from typing import Any

import aiohttp

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import CONF_BLOKKEN, CONF_SYNC_VERSIE, CONF_VOERTUIGNAMEN, DEFAULT_SERVER, DOMAIN, USER_AGENT
from .logic import SOORTEN

_LOGGER = logging.getLogger(__name__)
GEDEELD = ("naam", "capcodes", "lat", "lon", "vorm", "straal_m", "breedte_m", "hoogte_m", "punten", "gebied_precies", "adres", "disciplines", "alleen_prio1")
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
        nieuw["actief"] = hb.get("actief", True)  # aan/uit heeft elke kant zelf; een nieuw blok uit de app staat in HA aan
        nieuw["disciplines"] = [d for d in (sb.get("disciplines") or []) if d in SOORTEN]
        nieuw.setdefault("acties", {})
        uit.append({k: v for k, v in nieuw.items() if v is not None or k in ("lat", "lon")})
    return uit


def samenvoegen_beide(sb: list[dict], sn: list[dict], hb: list[dict], hn: list[dict], houden: str) -> tuple[list[dict] | None, list[dict]]:
    """Bij het koppelen: "app" = die van de app (maar nooit leeg als de app er nog geen heeft), "beide" = die van de app
    plus de blokken en voertuignamen uit HA die de app nog niet heeft (op naam / nummer). None = niets naar de app te sturen."""
    if houden == "app" and sb:
        return None, sn
    al = {b.get("naam") for b in sb}
    blokken = samenvoegen(sb, hb) + [{k: v for k, v in b.items() if k != "id"} for b in hb if b.get("naam") not in al]
    nummers = {v.get("nummer") for v in sn}
    namen = list(sn) + [v for v in hn if v.get("nummer") not in nummers]
    if len(blokken) == len(sb) and len(namen) == len(sn):
        return None, sn
    return blokken, namen


def inlog_url(j: dict, server: str) -> str:
    """Adres voor de browser. HA kan via een intern adres (127.0.0.1, 192.168.x) met de server praten; de browser van
    de gebruiker moet naar het openbare adres. Dat geeft de server mee; oudere servers niet: dan het standaardadres."""
    code = str(j.get("code", ""))
    url = j.get("url")
    if isinstance(url, str) and urlsplit(url).scheme == "https" and url.endswith("/#ha=" + code):
        return url  # alleen een gewone https-link openen, nooit iets anders
    host = urlsplit(server).hostname or ""
    intern = not host or host == "localhost" or host.endswith(".local") or host.replace(".", "").isdigit() or ":" in host
    return f"{DEFAULT_SERVER if intern else server}/#ha={code}"


class Sync:
    def __init__(self, hass: HomeAssistant, entry, server: str) -> None:
        self.hass, self.entry, self.server = hass, entry, server.rstrip("/")
        self.store = Store(hass, 1, f"{DOMAIN}.koppeling")
        self.sleutel: str | None = None  # alleen gezet als HA echt gekoppeld is
        self.los: str | None = None  # bestaand HA-apparaat op de server, niet gekoppeld
        self.laatst: str | None = None  # tijd van de laatste geslaagde synchronisatie
        self.fout: str | None = None
        self.wacht: dict | None = None  # lopend koppelverzoek (inloggen via de site)
        self._wacht_taak: asyncio.Task | None = None
        self._stop = None

    @property
    def gekoppeld(self) -> bool:
        return bool(self.sleutel)

    async def start(self) -> None:
        data = (await self.store.async_load()) or {}
        self.sleutel, self.los = data.get("sleutel"), data.get("los")
        if self.sleutel and self.server:
            self._stop = async_track_time_interval(self.hass, self._tik, INTERVAL)
            self.hass.async_create_task(self.haal())

    @callback
    def stop(self) -> None:
        if self._stop:
            self._stop()
            self._stop = None
        self.annuleer()

    async def _tik(self, _now: Any) -> None:
        await self.haal()

    async def _vraag(self, methode: str, pad: str, body: dict | None = None, sleutel: str | None = None) -> Any:
        kop = {"User-Agent": USER_AGENT}
        if sleutel or self.sleutel:
            kop["Authorization"] = f"Apparaat {sleutel or self.sleutel}"
        try:
            if body is None and methode in ("POST", "PUT"):
                body = {}  # zonder body stuurt aiohttp "octet-stream" en weigert de server het verzoek (415)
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
            if "geen_toegang" in str(err):  # apparaat op de server verwijderd
                _LOGGER.warning("V-P2000: koppeling met de app bestaat niet meer")
                await self._vergeet(houden=False)
            return
        if not j.get("gekoppeld"):  # in de app ontkoppeld: HA gaat zelfstandig verder, blokken blijven staan
            _LOGGER.warning("V-P2000: niet meer gekoppeld met de app; de blokken in HA blijven staan")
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

    async def _apparaat(self) -> str:
        """Sleutel van het HA-apparaat op de server (maakt er een aan als die er nog niet is)."""
        if self.sleutel or self.los:
            return self.sleutel or self.los
        j = await self._vraag("POST", "/api/apparaten", {"platform": "ha"}, sleutel=None)
        self.los = j["sleutel"]
        await self.store.async_save({"los": self.los})
        return self.los

    async def _gekoppeld(self, sleutel: str, houden: str) -> None:
        # pas nu "gekoppeld": bij een verkeerde code mag HA nooit lege blokken van de server overnemen
        self.sleutel, self.los, self.wacht = sleutel, None, None
        await self.store.async_save({"sleutel": sleutel})
        o = self.entry.options
        blokken, namen = o.get(CONF_BLOKKEN, []), o.get(CONF_VOERTUIGNAMEN, [])
        if houden != "ha":
            j = await self._vraag("GET", "/api/apparaten/ik/blokken")
            blokken, namen = samenvoegen_beide(j.get("blokken") or [], j.get("voertuignamen") or [], blokken, namen, houden)
        if blokken is None:  # niets toe te voegen: HA neemt die van de app over (met de eigen acties bij hetzelfde blok)
            await self.haal(altijd=True)
        else:
            nieuw, versie = await self.stuur(blokken[:20], namen[:100])
            self._opslaan(nieuw, namen[:100], versie)
        if not self._stop:
            self._stop = async_track_time_interval(self.hass, self._tik, INTERVAL)

    async def koppel(self, code: str, houden: str) -> None:
        """Koppelen met de koppelcode uit de app."""
        if self.gekoppeld:
            raise HomeAssistantError("al_gekoppeld")
        self.annuleer()
        sleutel = await self._apparaat()
        await self._vraag("POST", "/api/apparaten/ik/koppel", {"code": code}, sleutel=sleutel)
        await self._gekoppeld(sleutel, houden)

    async def verzoek(self, houden: str) -> dict:
        """Inloggen via de site: code aanvragen; de gebruiker bevestigt die op p2000.v-service.nl (ook met Google)."""
        if self.gekoppeld:
            raise HomeAssistantError("al_gekoppeld")
        self.annuleer()
        sleutel = await self._apparaat()
        j = await self._vraag("POST", "/api/apparaten/ik/koppelverzoek", sleutel=sleutel)
        minuten = int(j.get("minuten") or 10)
        self.wacht = {"code": j["code"], "houden": houden, "tot": time.monotonic() + 60 * minuten, "url": inlog_url(j, self.server)}
        self._wacht_taak = self.hass.async_create_background_task(self._wacht_op_bevestiging(sleutel), "v_p2000_koppelverzoek")
        return {"code": j["code"], "url": self.wacht["url"], "minuten": minuten}

    async def _wacht_op_bevestiging(self, sleutel: str) -> None:
        while self.wacht and time.monotonic() < self.wacht["tot"]:
            await asyncio.sleep(3)
            try:
                j = await self._vraag("GET", "/api/apparaten/ik/blokken", sleutel=sleutel)
            except HomeAssistantError:
                continue
            if j.get("gekoppeld") and self.wacht:
                try:
                    await self._gekoppeld(sleutel, self.wacht["houden"])
                except HomeAssistantError as err:
                    self.fout = str(err)
                return
        self.wacht = None

    @callback
    def annuleer(self) -> None:
        self.wacht = None
        if self._wacht_taak and not self._wacht_taak.done():
            self._wacht_taak.cancel()
        self._wacht_taak = None

    async def ontkoppel(self) -> None:
        """Niet meer gelijk houden. Het HA-apparaat blijft op de server bestaan (eigen SDR blijft van HA);
        de blokken blijven in HA en in de app staan."""
        if self.sleutel:
            try:
                await self._vraag("DELETE", "/api/apparaten/ik/koppeling")
            except HomeAssistantError as err:
                _LOGGER.warning("V-P2000: ontkoppelen op de server mislukt: %s", err)
        await self._vergeet()

    async def _vergeet(self, houden: bool = True) -> None:
        if self._stop:
            self._stop()
            self._stop = None
        self.los = self.sleutel if houden else None
        self.sleutel = None
        await self.store.async_save({"los": self.los} if self.los else {})

    # ---- eigen SDR-ontvanger aanmelden vanuit HA (het HA-apparaat is de eigenaar) ----
    async def sdr_lijst(self) -> list[dict]:
        if not (self.sleutel or self.los):
            return []
        return (await self._vraag("GET", "/api/apparaten/ik/ontvangers", sleutel=self.sleutel or self.los)).get("ontvangers") or []

    async def sdr_aanmelden(self, naam: str, plaats: str) -> dict:
        sleutel = await self._apparaat()
        return await self._vraag("POST", "/api/apparaten/ik/ontvangers", {"naam": naam, "plaats": plaats}, sleutel=sleutel)

    async def sdr_weg(self, sdr_id: str) -> None:
        if self.sleutel or self.los:
            await self._vraag("DELETE", f"/api/apparaten/ik/ontvangers/{sdr_id}", sleutel=self.sleutel or self.los)

    def status(self, admin: bool = True) -> dict:
        """De wachtcode alleen voor beheerders: anders kan een andere HA-gebruiker hem eerder bevestigen met een eigen account."""
        w = self.wacht if admin else None
        return {"gekoppeld": self.gekoppeld, "laatst": self.laatst, "fout": self.fout,
                "wacht": {"code": w["code"], "url": w["url"], "seconden": max(0, int(w["tot"] - time.monotonic()))} if w else None}


def _nu() -> str:
    from homeassistant.util import dt as dt_util
    return dt_util.now().isoformat(timespec="seconds")
