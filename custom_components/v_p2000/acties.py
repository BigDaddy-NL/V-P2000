"""Wat er per blok gebeurt bij een alarm. Alles is optioneel en per onderdeel aan/uit te zetten in het paneel.

acties = {
  "lampen":   {"aan", "entities", "per": {entity: {"kleur", "helderheid", "knipperen"}}, "knipper_sec", "na_knipperen": aan|uit,
               "uit_na_min": 0=niet, "alleen_donker"}   (per lamp: signalering = knipperen in een kleur, werklicht = gewoon aan)
  "lichtkrant": {"aan", "soort": notify|tekst|mqtt, "doel", "topic", "payload" (met {tekst}), "tekst": titel|ruw},
  "tv":       {"aan", "schermen": [media_player (Cast)], "stroom": media_player (TV aan/uit, optioneel), "minuten": 30, "na": stop|uit}
  "omroep":   {"aan", "speakers", "tts", "volume": 0-100 of None, "tekst": leesbaar|ruw, "herhalen": 1-3},
  "telefoon": {"aan", "diensten": ["notify.mobile_app_..."], "kritiek"},
  "script":   {"aan", "entities": ["script.x", "scene.y"]},
  "voorwaarde": {"alleen_thuis", "personen": ["person.x"]},
}
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any
from urllib.parse import quote

import aiohttp

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.template import Template

from .const import DEFAULT_SERVER, SIGNAL_TV, TV_DASHBOARD, USER_AGENT

_LOGGER = logging.getLogger(__name__)
time_now = time.time

KLEUREN = {"rood": {"rgb_color": [255, 0, 0]}, "wit": {"color_temp_kelvin": 4000}, "oranje": {"rgb_color": [255, 120, 0]}, "blauw": {"rgb_color": [0, 80, 255]}}


class Acties:
    """Voert de acties uit en houdt per blok de 'licht uit'-timer bij."""

    def __init__(self, hass: HomeAssistant, blokken: list[dict] | None = None, server: str | None = None, namen: list[dict] | None = None) -> None:
        self.hass = hass
        self.server = (server if server is not None else DEFAULT_SERVER).rstrip("/")
        self.namen = namen or []  # eigen voertuignamen (gedeeld met de app)
        self.blokken = blokken or []
        self.timers: dict[str, Any] = {}  # blok-slug -> cancel
        self.omroep_slot = asyncio.Lock()  # omroepen na elkaar, met pauze (zoals een automation in mode: queued)
        # timer-helpers: als zo'n timer afloopt, de uit-acties van de blokken die hem gebruiken uitvoeren
        self._unsub_timer = hass.bus.async_listen("timer.finished", self._timer_klaar)
        self.tv: dict | None = None  # wat er nu op de TV staat (melding, tot wanneer, welke schermen)
        self._tv_einde = None

    @callback
    def stop(self) -> None:
        for cancel in self.timers.values():
            cancel()
        self.timers.clear()
        self._unsub_timer()
        if self._tv_einde:
            self._tv_einde()

    async def _timer_klaar(self, event: Event) -> None:
        timer = event.data.get("entity_id")
        for b in self.blokken:
            lamp = (b.get("acties") or {}).get("lampen") or {}
            if lamp.get("aan") and lamp.get("timer") == timer:
                await self._uit(lamp)

    async def _voer(self, ident: str, log: list[str], data: dict | None = None) -> None:
        """Een rest_command, script, scène, automation of knop uitvoeren aan de hand van de naam."""
        domein, _, naam = ident.partition(".")
        if domein == "script":
            await self._call("script", "turn_on", {"entity_id": ident, "variables": data or {}}, log, ident)
        elif domein == "scene":
            await self._call("scene", "turn_on", {"entity_id": ident}, log, ident)
        elif domein == "automation":
            await self._call("automation", "trigger", {"entity_id": ident}, log, ident)
        elif domein in ("button", "input_button"):
            await self._call(domein, "press", {"entity_id": ident}, log, ident)
        elif domein in ("rest_command", "shell_command"):
            await self._call(domein, naam, {}, log, ident)

    async def _uit(self, lamp: dict) -> None:
        for e in lamp.get("entities") or []:
            await self._call(e.split(".")[0], "turn_off", {"entity_id": e}, [], f"{e} uit")
        for a in lamp.get("uit_acties") or []:
            await self._voer(a, [])

    @callback
    def licht_aan_laten(self, slug: str | None = None) -> int:
        """Automatisch uitzetten annuleren (bijv. omdat je thuis bent)."""
        n = 0
        for s in [slug] if slug else list(self.timers):
            if (cancel := self.timers.pop(s, None)) is not None:
                cancel()
                n += 1
        return n

    async def voer_uit(self, blok: dict, ev: dict, test: bool = False) -> list[str]:
        """Geeft een lijst met korte meldingen terug (voor de testknop in het paneel)."""
        a = blok.get("acties") or {}
        log: list[str] = []
        v = a.get("voorwaarde") or {}
        if v.get("alleen_thuis") and not test:
            personen = v.get("personen") or []
            thuis = any((st := self.hass.states.get(p)) is not None and st.state == "home" for p in personen)
            if not thuis:
                return ["niemand thuis: acties overgeslagen"]
        taken = []
        if (lamp := a.get("lampen") or {}).get("aan") and (lamp.get("entities") or lamp.get("aan_acties") or lamp.get("timer")):
            taken.append(self._lampen(blok, lamp, log, test))
        if (om := a.get("omroep") or {}).get("aan") and om.get("speakers") and om.get("tts"):
            taken.append(self._omroep(om, ev, log))
        if (tel := a.get("telefoon") or {}).get("aan") and tel.get("diensten"):
            taken.append(self._telefoon(blok, tel, ev, log))
        if (lk := a.get("lichtkrant") or {}).get("aan"):
            taken.append(self._lichtkrant(lk, ev, log))
        if (tv := a.get("tv") or {}).get("aan") and tv.get("schermen"):
            taken.append(self._tv(tv, ev, log))
        if (sc := a.get("script") or {}).get("aan") and sc.get("entities"):
            taken.append(self._script(sc, ev, log))
        await asyncio.gather(*taken)
        return log or ["geen acties ingesteld"]

    async def _call(self, domain: str, service: str, data: dict, log: list[str], wat: str) -> None:
        try:
            await self.hass.services.async_call(domain, service, data, blocking=False)
            log.append(f"{wat}: ok")
        except Exception as err:  # één mislukte actie mag de rest niet tegenhouden
            _LOGGER.warning("V-P2000: %s mislukt: %s", wat, err)
            log.append(f"{wat}: mislukt ({err})")

    async def _lampen(self, blok: dict, lamp: dict, log: list[str], test: bool) -> None:
        if lamp.get("alleen_donker") and not test:
            zon = self.hass.states.get("sun.sun")
            if zon is not None and zon.state == "above_horizon":
                log.append("lampen: het is licht, overgeslagen")
                return
        per = lamp.get("per") or {}
        # standaard (oude instelling of lamp zonder eigen instelling)
        std = {"kleur": lamp.get("kleur", "geen"), "helderheid": lamp.get("helderheid"), "knipperen": lamp.get("knipperen", False)}
        knipper, vast = [], []
        for ac in lamp.get("aan_acties") or []:  # bv. een Loxone-puls
            await self._voer(ac, log)
        for e in lamp.get("entities") or []:
            inst = {**std, **(per.get(e) or {})}
            (knipper if inst.get("knipperen") else vast).append((e, inst))

        def aan_data(e: str, inst: dict) -> tuple[str, dict]:
            domein = e.split(".")[0]
            if domein != "light":
                return domein, {"entity_id": e}
            d: dict[str, Any] = {"entity_id": e}
            if inst.get("helderheid") is not None:
                d["brightness_pct"] = max(1, min(100, int(inst["helderheid"])))
            d.update(KLEUREN.get(inst.get("kleur") or "geen", {}))
            return domein, d

        for e, inst in vast:  # werklicht: gewoon aan
            domein, d = aan_data(e, inst)
            await self._call(domein, "turn_on", d, log, f"{e} aan")
        if knipper:  # signalering: zelf laten knipperen, werkt met elke lamp
            sec = max(5, min(600, int(lamp.get("knipper_sec") or 30)))
            na = lamp.get("na_knipperen") or "aan"
            log.append(f"{len(knipper)} lamp(en) knipperen {sec} s, daarna {na}")
            self.hass.async_create_background_task(self._knipper(knipper, sec, na, aan_data), "v_p2000 knipperen")
        minuten = int(lamp.get("uit_na_min") or 0)
        if minuten > 0 and lamp.get("timer"):
            # eigen timer-helper: de afloop handelt _timer_klaar af (timer.cancel = licht aan laten)
            u, m = divmod(minuten, 60)
            # eerst stoppen: timer.start op een lopende timer telt de tijd erbij op i.p.v. opnieuw te beginnen
            await self.hass.services.async_call("timer", "cancel", {"entity_id": lamp["timer"]}, blocking=True)
            await self._call("timer", "start", {"entity_id": lamp["timer"], "duration": f"{u:02d}:{m:02d}:00"}, log, f"{lamp['timer']} ({minuten} min)")
        elif minuten > 0:
            slug = blok["slug"]
            if (oud := self.timers.pop(slug, None)) is not None:
                oud()  # nieuwe melding: timer opnieuw beginnen

            async def _klaar(_now: Any, lamp: dict = lamp) -> None:
                self.timers.pop(slug, None)
                await self._uit(lamp)

            self.timers[slug] = async_call_later(self.hass, minuten * 60, _klaar)
            log.append(f"lampen gaan over {minuten} min weer uit")

    async def _knipper(self, lampen: list, sec: int, na: str, aan_data) -> None:
        eind = asyncio.get_running_loop().time() + sec
        while asyncio.get_running_loop().time() < eind:
            for e, inst in lampen:
                domein, d = aan_data(e, inst)
                await self._call(domein, "turn_on", {**d, **({"transition": 0} if domein == "light" else {})}, [], e)
            await asyncio.sleep(0.8)
            for e, _inst in lampen:
                domein = e.split(".")[0]
                await self._call(domein, "turn_off", {"entity_id": e, **({"transition": 0} if domein == "light" else {})}, [], e)
            await asyncio.sleep(0.6)
        for e, inst in lampen:
            if na == "aan":
                domein, d = aan_data(e, inst)
                await self._call(domein, "turn_on", d, [], e)

    async def _lichtkrant(self, lk: dict, ev: dict, log: list[str]) -> None:
        tekst = (ev.get("titel") or ev.get("tekstmelding") or ev.get("melding") or "") if lk.get("tekst", "titel") == "titel" else (ev.get("melding") or "")
        prio = str(ev.get("melding") or "").split(" ")[0]
        if prio[:1] in ("A", "P") and len(prio) <= 3 and not tekst.startswith(prio):
            tekst = f"{prio} {tekst}"
        soort = lk.get("soort") or "notify"
        if soort == "notify" and lk.get("doel"):
            await self._call("notify", lk["doel"].split(".", 1)[-1], {"message": tekst, "title": "P2000"}, log, "lichtkrant")
        elif soort == "tekst" and lk.get("doel"):
            await self._call(lk["doel"].split(".")[0], "set_value", {"entity_id": lk["doel"], "value": tekst[:255]}, log, "lichtkrant")
        elif soort == "mqtt" and lk.get("topic"):
            sjabloon = lk.get("payload") or "{tekst}"
            veilig = tekst.replace("\\", "\\\\").replace('"', '\\"')  # voor JSON-sjablonen
            await self._call("mqtt", "publish", {"topic": lk["topic"], "payload": sjabloon.replace("{tekst}", veilig)}, log, "lichtkrant (MQTT)")

    async def _spraak(self, om: dict, ev: dict) -> str | None:
        """Voorleestekst van de V-P2000-dienst; met eigen voertuignamen of als de melding er nog geen heeft (test)."""
        namen = self.namen or om.get("voertuignamen") or []
        if ev.get("spraak") and not namen:
            return ev["spraak"]
        if self.server and ev.get("melding"):
            try:
                async with async_get_clientsession(self.hass).post(
                    f"{self.server}/api/spraak", json={"tekst": str(ev["melding"])[:1000], "namen": namen[:100]},
                    timeout=aiohttp.ClientTimeout(total=5), headers={"User-Agent": USER_AGENT}, allow_redirects=False,
                ) as resp:
                    if resp.status == 200:
                        return str((await resp.json(content_type=None)).get("spraak") or "") or ev.get("spraak")
                    _LOGGER.warning("V-P2000: voorleestekst ophalen: HTTP %s", resp.status)
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
                _LOGGER.warning("V-P2000: voorleestekst ophalen mislukt: %s", err)
        return ev.get("spraak")

    async def _omroeptekst(self, om: dict, ev: dict) -> str:
        if om.get("tekst") == "sjabloon" and om.get("sjabloon"):
            try:
                return str(Template(om["sjabloon"], self.hass).async_render(
                    {"melding_origineel": ev.get("melding") or "", "melding": ev, "titel": ev.get("titel") or ""}, parse_result=False)).strip()
            except Exception as err:  # fout in het sjabloon: dan de leesbare titel
                _LOGGER.warning("V-P2000: omroep-sjabloon fout: %s", err)
        if om.get("tekst") == "ruw":
            return ev.get("melding") or ""
        if om.get("tekst", "spraak") == "spraak" and (spraak := await self._spraak(om, ev)):
            return spraak  # voorleestekst van de V-P2000-dienst
        tekst = ev.get("titel") or ev.get("tekstmelding") or ev.get("melding") or ""
        return " ".join(w for w in str(tekst).split() if not (w.isdigit() and len(w) >= 6))  # ritnummers niet voorlezen

    async def _omroep(self, om: dict, ev: dict, log: list[str]) -> None:
        tekst = await self._omroeptekst(om, ev)
        url = f"media-source://tts/{om['tts']}?message={quote(tekst)}&language=nl"
        # speakers die "aankondigen" kennen (Sonos, Google, ...) krijgen een aankondiging (muziek gaat daarna verder);
        # andere (bv. sommige Denon-versterkers) gewoon afspelen
        aankondig, gewoon = [], []
        for sp in om["speakers"]:
            st = self.hass.states.get(sp)
            (aankondig if st is not None and int(st.attributes.get("supported_features", 0)) & 1048576 else gewoon).append(sp)
        opdrachten = []
        for groep, ann in ((aankondig, True), (gewoon, False)):
            if not groep:
                continue
            d: dict[str, Any] = {"entity_id": groep, "media_content_id": url, "media_content_type": "music"}
            if ann:
                d["announce"] = True
                if om.get("volume") is not None:
                    d["extra"] = {"volume": int(om["volume"])}  # Sonos e.d.: 0-100
            elif om.get("volume") is not None:
                await self._call("media_player", "volume_set", {"entity_id": groep, "volume_level": int(om["volume"]) / 100}, log, "volume")
            opdrachten.append(d)
        pauze = 0 if ev.get("bron") == "test" else max(0, min(120, int(om.get("pauze_sec", 20))))
        async with self.omroep_slot:  # meerdere meldingen kort na elkaar: netjes na elkaar omroepen
            for i in range(max(1, min(3, int(om.get("herhalen") or 1)))):
                if i:
                    await asyncio.sleep(12)
                for d in opdrachten:
                    await self._call("media_player", "play_media", d, log, "omroep" + (f" ({i + 1}x)" if i else ""))
            if pauze:
                await asyncio.sleep(pauze)

    async def _telefoon(self, blok: dict, tel: dict, ev: dict, log: list[str]) -> None:
        prio = str(ev.get("melding") or "").split(" ")[0] if ev.get("prio1") == "1" else ""
        titel = " ".join(x for x in (prio, ev.get("plaats") or blok["naam"]) if x)
        bericht = ev.get("titel") or ev.get("tekstmelding") or ev.get("melding") or ""
        data: dict[str, Any] = {"title": f"🚨 {titel or 'P2000'}", "message": bericht}
        if tel.get("kritiek"):
            # iPhone: kritieke melding (door stil heen); Android: alarmkanaal en hoge prioriteit
            data["data"] = {"ttl": 0, "priority": "high", "channel": "alarm_stream",
                            "push": {"sound": {"name": "default", "critical": 1, "volume": 1.0}}, "tag": f"p2000-{ev.get('id')}"}
        for dienst in tel["diensten"]:
            naam = dienst.split(".", 1)[-1]
            await self._call("notify", naam, data, log, f"melding naar {naam}")

    # ---- TV: melding met kaart en route via Cast op de TV, na X minuten weer weg ----
    async def _tv(self, tv: dict, ev: dict, log: list[str]) -> None:
        minuten = max(0, min(240, int(tv.get("minuten") or 30)))
        if ev.get("bron") == "test" and ev.get("latitude") is None:
            ev = {**ev, "latitude": self.hass.config.latitude + 0.01, "longitude": self.hass.config.longitude + 0.015}
        self.tv = {"melding": ev, "schermen": tv["schermen"], "stroom": tv.get("stroom") or "", "na": tv.get("na") or "stop",
                   "tot": (time_now() + minuten * 60) if minuten else None, "vorige": {}}
        if tv.get("stroom"):
            st = self.hass.states.get(tv["stroom"])
            if st is not None:
                self.tv["vorige"] = {"aan": st.state not in ("off", "standby", "unavailable"), "bron": st.attributes.get("source")}
            if st is not None and int(st.attributes.get("supported_features", 0)) & 128:  # kan aanzetten
                await self._call("media_player", "turn_on", {"entity_id": tv["stroom"]}, log, "TV aan")
        for scherm in tv["schermen"]:
            await self._call("cast", "show_lovelace_view", {"entity_id": scherm, "dashboard_path": TV_DASHBOARD, "view_path": "tv"}, log, f"TV-scherm {scherm}")
        async_dispatcher_send(self.hass, SIGNAL_TV)
        if self._tv_einde:
            self._tv_einde()
            self._tv_einde = None
        if minuten:
            self._tv_einde = async_call_later(self.hass, minuten * 60, self._tv_klaar)
            log.append(f"TV-melding verdwijnt over {minuten} min")

    async def _tv_klaar(self, _now: Any = None) -> None:
        """Einde: Cast stoppen (TV gaat terug naar waar hij was), of de TV uit als hij uit stond / zo ingesteld."""
        self._tv_einde = None
        tv, self.tv = self.tv, None
        async_dispatcher_send(self.hass, SIGNAL_TV)
        if not tv:
            return
        for scherm in tv["schermen"]:
            await self._call("media_player", "turn_off", {"entity_id": scherm}, [], f"{scherm} stoppen")
        if tv["stroom"]:
            if tv["na"] == "uit" or not tv["vorige"].get("aan", True):
                await self._call("media_player", "turn_off", {"entity_id": tv["stroom"]}, [], "TV uit")
            elif tv["vorige"].get("bron"):
                await self._call("media_player", "select_source", {"entity_id": tv["stroom"], "source": tv["vorige"]["bron"]}, [], "vorige bron")

    @callback
    def tv_aan_laten(self) -> bool:
        """'Blijven tonen': de timer stoppen, de melding blijft op de TV staan."""
        if self._tv_einde:
            self._tv_einde()
            self._tv_einde = None
            if self.tv:
                self.tv["tot"] = None
            async_dispatcher_send(self.hass, SIGNAL_TV)
            return True
        return False

    async def tv_stoppen(self) -> None:
        if self._tv_einde:
            self._tv_einde()
        await self._tv_klaar()

    async def _script(self, sc: dict, ev: dict, log: list[str]) -> None:
        for e in sc["entities"]:
            await self._voer(e, log, {"melding": ev})
