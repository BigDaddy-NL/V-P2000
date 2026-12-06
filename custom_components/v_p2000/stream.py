"""Live verbinding met de eigen V-P2000-server (Server-Sent Events).

Elke nieuwe of aangevulde melding gaat direct naar de poller, die bepaalt of een groep moet afgaan.
Is de verbinding STREAM_FALLBACK seconden weg, dan gaat het pollen bij AlarmeringDroid weer aan.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import aiohttp

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_MELDING, STREAM_FALLBACK, STREAM_PATH, STREAM_READ_TIMEOUT, USER_AGENT
from .logic import server_item
from .poller import V2000Poller

_LOGGER = logging.getLogger(__name__)
MAX_EVENT_BYTES = 256 * 1024


class V2000Stream:
    def __init__(self, hass: HomeAssistant, poller: V2000Poller, server: str) -> None:
        self.hass = hass
        self.poller = poller
        self.url = server.rstrip("/") + STREAM_PATH
        self.session = async_get_clientsession(hass)
        self._task: asyncio.Task | None = None
        self._fallback_unsub = None
        self._stopped = False
        self.fouten = 0

    def start(self) -> None:
        # tot de server antwoordt pauzeert het pollen niet; lukt verbinden niet, dan blijft AlarmeringDroid gewoon werken
        self._task = self.hass.async_create_background_task(self._run(), f"{DOMAIN} server stream")

    @callback
    def stop(self) -> None:
        self._stopped = True
        if self._task:
            self._task.cancel()
        if self._fallback_unsub:
            self._fallback_unsub()

    @callback
    def _verbroken(self) -> None:
        self.poller.set_stream(False)
        if self._fallback_unsub is None and self.poller.paused:
            self._fallback_unsub = async_call_later(self.hass, STREAM_FALLBACK, self._fallback)

    @callback
    def _fallback(self, _now: Any) -> None:
        self._fallback_unsub = None
        if not self.poller.stream_connected:
            _LOGGER.warning("V-P2000: eigen server al %ss niet bereikbaar, AlarmeringDroid neemt het over", STREAM_FALLBACK)
            self.poller.set_paused(False)

    async def _run(self) -> None:
        wacht = 2.0
        while not self._stopped:
            try:
                async with self.session.get(
                    self.url,
                    timeout=aiohttp.ClientTimeout(total=None, connect=15, sock_read=STREAM_READ_TIMEOUT),
                    headers={"User-Agent": USER_AGENT, "Accept": "text/event-stream"},
                    allow_redirects=False,
                ) as resp:
                    if resp.status != 200 or not resp.headers.get("content-type", "").startswith("text/event-stream"):
                        raise aiohttp.ClientError(f"HTTP {resp.status}")
                    if self.fouten:
                        _LOGGER.warning("V-P2000: eigen server weer verbonden")
                    self.fouten = 0
                    wacht = 2.0
                    if self._fallback_unsub:
                        self._fallback_unsub()
                        self._fallback_unsub = None
                    self.poller.set_stream(True)
                    self.poller.set_paused(True)
                    await self._lees(resp)
                raise aiohttp.ClientError("verbinding gesloten")
            except asyncio.CancelledError:
                raise
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
                self.fouten += 1
                (_LOGGER.warning if self.fouten == 1 else _LOGGER.debug)("V-P2000: eigen server: %s", err or type(err).__name__)
            except Exception:  # de lus mag nooit stoppen
                self.fouten += 1
                _LOGGER.exception("V-P2000: onverwachte fout in de serververbinding")
            self._verbroken()
            await asyncio.sleep(wacht)
            wacht = min(wacht * 2, 60)

    async def _lees(self, resp: aiohttp.ClientResponse) -> None:
        event, data = "message", []
        size = 0
        async for raw in resp.content:
            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            if not line:
                if data and event in ("melding", "melding_oud"):
                    self._melding("".join(data), oud=event == "melding_oud")
                event, data, size = "message", [], 0
                continue
            if line.startswith(":"):
                continue  # ping
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                size += len(line)
                if size > MAX_EVENT_BYTES:
                    raise ValueError("bericht te groot")
                data.append(line[5:].strip())

    @callback
    def _melding(self, tekst: str, oud: bool = False) -> None:
        try:
            m = json.loads(tekst)
        except ValueError:
            return
        if not isinstance(m, dict):
            return
        async_dispatcher_send(self.hass, SIGNAL_MELDING, m)  # paneel en dashboardkaarten
        try:
            self.poller.process_server(server_item(m, dt_util.get_default_time_zone()), oud=oud)
        except Exception:
            _LOGGER.exception("V-P2000: fout bij verwerken van servermelding")
