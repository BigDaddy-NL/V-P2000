"""Constants for V-P2000."""

import json
import pathlib

DOMAIN = "v_p2000"
NAME = "V-P2000"
# from manifest.json: also used to refresh the panel and cards in the browser after an update
VERSION = json.loads(pathlib.Path(__file__).with_name("manifest.json").read_text(encoding="utf-8"))["version"]

EVENT_ALARM = f"{DOMAIN}_alarm"

API_URL = "https://beta.alarmeringdroid.nl/api2/find/"
USER_AGENT = f"{NAME}/{VERSION} (Home Assistant integration)"

CONF_GROEPEN = "groepen"
CONF_GROEPEN_TEKST = "groepen_tekst"
CONF_SCAN_INTERVAL = "scan_interval"
CONF_SERVER = "server_url"
CONF_BLOKKEN = "blokken"
SIGNAL_MELDING = f"{DOMAIN}_melding"  # elke servermelding, voor het paneel en de kaarten
PANEEL_URL = "v-p2000"
TV_DASHBOARD = "v-p2000-tv"  # dashboard dat via Cast op de TV wordt getoond
SIGNAL_TV = f"{DOMAIN}_tv"
STATIC_URL = "/v_p2000_static"

# Eigen V-P2000-server (live verbinding). Leeg = alleen AlarmeringDroid.
DEFAULT_SERVER = "https://p2000.v-service.nl"
STREAM_PATH = "/api/meldingen/stroom"
# Zo lang mag de server wegvallen voordat AlarmeringDroid het overneemt.
STREAM_FALLBACK = 20
STREAM_READ_TIMEOUT = 60  # de server stuurt elke 25 s een ping

DEFAULT_SCAN_INTERVAL = 10
MIN_SCAN_INTERVAL = 5
MAX_SCAN_INTERVAL = 300

# Query time depends on the capcodes (0.3 s for some, ~17 s for busy monitor codes), so allow slow
# answers; the next poll then waits at least SLOW_FACTOR x the last request time.
REQUEST_TIMEOUT = 20
SLOW_FACTOR = 2
MAX_BACKOFF = 15  # seconds between attempts while AlarmeringDroid is failing
MAX_RETRY_AFTER = 120  # cap for a Retry-After header on 429/503
OFFLINE_AFTER = 60  # seconds without a successful poll -> connection sensor off

# After a (re)start: only alarm for unseen meldingen at most this many minutes old.
RECENT_MINUTES = 5
MAX_SEEN = 500


def signal_alarm(entry_id: str) -> str:
    return f"{DOMAIN}_{entry_id}_alarm"


def signal_status(entry_id: str) -> str:
    return f"{DOMAIN}_{entry_id}_status"

# synchroniseren met de app
CONF_VOERTUIGNAMEN = "voertuignamen"
CONF_SYNC_VERSIE = "sync_versie"
