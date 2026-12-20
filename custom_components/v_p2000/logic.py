"""Pure helpers for V-P2000 (no Home Assistant imports, testable standalone)."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Iterator
from datetime import datetime, timedelta
from typing import Any

_TIME_RE = re.compile(r"(\d{1,2}):(\d{2})")
_DATE_RE = re.compile(r"(\d{1,2})-(\d{1,2})")
_LINE_RE = re.compile(r"^(?P<naam>[^:=]+?)\s*[:=]\s*(?P<codes>.*)$")
_CAPCODE_RE = re.compile(r"\d{6,9}")


class GroepenError(ValueError):
    """Invalid group definition; key is a translation key, detail the offending text."""

    def __init__(self, key: str, detail: str = "") -> None:
        super().__init__(f"{key}: {detail}")
        self.key = key
        self.detail = detail


def slugify(text: str) -> str:
    """'t Zand Noord -> t_zand_noord (same result as HA's slugify for plain names)."""
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")


def norm_capcode(code: Any) -> str:
    """Capcode for comparison: digits without leading zeros (001234567 == 1234567)."""
    s = str(code).strip().lstrip("0")
    return s or "0"


def api_capcode(code: Any) -> str:
    """Capcode for the API query (the API itself ignores leading zeros)."""
    s = str(code).strip()
    if len(s) == 9 and s.startswith("00"):
        s = s[2:]
    return s


def parse_groepen(text: str) -> list[dict[str, Any]]:
    """Parse one group per line: 'naam: capcode, capcode'. Lines starting with # are ignored."""
    groepen: list[dict[str, Any]] = []
    slugs: set[str] = set()
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = _LINE_RE.match(line)
        if not m or not m["naam"].strip():
            raise GroepenError("ongeldige_regel", line)
        naam = m["naam"].strip()
        codes = [c for c in re.split(r"[\s,;]+", m["codes"]) if c]
        if not codes:
            raise GroepenError("geen_capcodes", naam)
        bad = [c for c in codes if not _CAPCODE_RE.fullmatch(c)]
        if bad:
            raise GroepenError("ongeldige_capcode", ", ".join(bad))
        slug = slugify(naam)
        if not slug:
            raise GroepenError("ongeldige_regel", line)
        if slug in slugs:
            raise GroepenError("dubbele_naam", naam)
        slugs.add(slug)
        uniek = list(dict.fromkeys(api_capcode(c) for c in codes))
        groepen.append({"naam": naam, "slug": slug, "capcodes": uniek})
    if not groepen:
        raise GroepenError("geen_groepen")
    return groepen


def norm_tekst(text: Any) -> str:
    """Compare text from different sources: lower case, single spaces (same as the server's key)."""
    return " ".join(unicodedata.normalize("NFKC", str(text or "")).lower().split())


def server_item(m: dict, tz: Any = None) -> dict:
    """Melding from the V-P2000 server -> item in the AlarmeringDroid shape used by find_matches."""
    t = None
    try:
        t = datetime.fromisoformat(str(m.get("ontvangen", "")).replace("Z", "+00:00"))
        if tz is not None:
            t = t.astimezone(tz)
    except ValueError:
        pass
    return {
        "id": f"s{m.get('id')}",
        "melding": m.get("tekst") or "",
        "tekstmelding": m.get("leesbaar") or "",
        "titel": m.get("titel") or "",
        "spraak": m.get("spraak") or "",
        "verminkt": bool(m.get("verminkt")),
        "dienst": m.get("dienst"),
        "regio": m.get("regio"),
        "plaats": m.get("plaats"),
        "straat": m.get("straat"),
        "lat": m.get("lat"),
        "lon": m.get("lon"),
        "geo": m.get("geo") or "",
        "prio1": "1" if m.get("prio") in ("A0", "A1", "P1") else "0",
        "soort": m.get("soort") or "",
        "datum": t.strftime("%d-%m") if t else "",
        "tijd": t.strftime("%H:%M") if t else "",
        "capcodes": [{"capcode": c.get("code"), "omschrijving": c.get("omschrijving") or ""} for c in m.get("capcodes") or [] if isinstance(c, dict)],
        "subitems": [],
    }


def groepen_to_text(groepen: Iterable[dict[str, Any]]) -> str:
    return "\n".join(f"{g['naam']}: {', '.join(g['capcodes'])}" for g in groepen)


def iter_items(meldingen: Iterable[Any]) -> Iterator[tuple[dict, dict]]:
    """Yield (item, group) for every main melding and each of its subitems."""
    for m in meldingen or []:
        if not isinstance(m, dict):
            continue
        yield m, m
        for sub in m.get("subitems") or []:
            if isinstance(sub, dict):
                yield sub, m


def item_capcodes(item: dict) -> set[str]:
    out: set[str] = set()
    for c in item.get("capcodes") or []:
        if isinstance(c, dict) and c.get("capcode"):
            out.add(norm_capcode(c["capcode"]))
        elif isinstance(c, (str, int)):
            out.add(norm_capcode(c))
    return out


def item_time(item: dict, now: datetime) -> datetime | None:
    """Latest HH:MM in item['tijd'] on item['datum'] (dd-mm), in now's timezone."""
    times = _TIME_RE.findall(str(item.get("tijd") or ""))
    dm = _DATE_RE.match(str(item.get("datum") or ""))
    if not times or not dm:
        return None
    day, month = int(dm.group(1)), int(dm.group(2))
    hh, mm = (int(x) for x in times[-1])
    try:
        t = now.replace(month=month, day=day, hour=hh, minute=mm, second=0, microsecond=0)
    except ValueError:
        return None
    if t - now > timedelta(days=1):  # e.g. "31-12" seen on 1 January
        try:
            t = t.replace(year=t.year - 1)
        except ValueError:
            return None
    return t


def find_matches(meldingen: Iterable[Any], groepen: list[dict[str, Any]]) -> list[dict]:
    """One event dict per (sub)item that contains a capcode of a configured group.

    Groups are reported in config order; the result is sorted oldest id first.
    """
    sets = [(g, {norm_capcode(c) for c in g["capcodes"]}) for g in groepen]
    done: set[str] = set()
    out: list[dict] = []
    for item, group in iter_items(meldingen):
        iid = str(item.get("id") or "")
        if not iid or iid in done:
            continue
        caps = item_capcodes(item)
        hit = [(g, caps & codes) for g, codes in sets if caps & codes]
        if not hit:
            continue
        done.add(iid)

        def pick(key: str) -> Any:
            val = item.get(key)
            return val if val not in (None, "") else group.get(key)

        out.append(
            {
                "groep": hit[0][0]["slug"],
                "groep_naam": hit[0][0]["naam"],
                "groepen": [g["slug"] for g, _ in hit],
                "capcodes": sorted({c for _, cs in hit for c in cs}),
                "id": iid,
                "groep_id": str(group.get("id") or ""),
                "melding": pick("melding") or "",
                "tekstmelding": pick("tekstmelding") or "",
                "dienst": pick("dienst"),
                "regio": pick("regio"),
                "plaats": pick("plaats"),
                "straat": pick("straat"),
                "datum": pick("datum"),
                "tijd": pick("tijd"),
                "prio1": pick("prio1"),
                "latitude": pick("lat"),
                "longitude": pick("lon"),
                "bron": "alarmeringdroid",
            }
        )
    out.sort(key=lambda e: int(e["id"]) if e["id"].isdigit() else 0)
    return out


# ---------------------------------------------------------------------------
# Blokken (2.1+): zelfde idee als in de app. Een blok past als een van zijn capcodes in de melding zit,
# of als de melding in zijn gebied ligt (cirkel, rechthoek of zelf getekend), met optioneel een filter op dienst en spoed.

import math

SOORTEN = ("Brandweer", "Ambulance", "Politie", "Lifeliner", "KNRM", "Overig")
_LIFELINER = re.compile(r"lifeliner|traumaheli|\bmmt\b", re.I)


def soort_van(item: dict) -> str:
    """Soort melding voor de dienstfilter (server geeft 'soort' al mee; AlarmeringDroid alleen 'dienst')."""
    if item.get("soort") in SOORTEN:
        return item["soort"]
    tekst = str(item.get("melding") or "")
    oms = " ".join(str(c.get("omschrijving") or "") for c in item.get("capcodes") or [] if isinstance(c, dict))
    if _LIFELINER.search(tekst) or _LIFELINER.search(oms):
        return "Lifeliner"
    d = str(item.get("dienst") or "").lower()
    for sleutel, soort in (("brandweer", "Brandweer"), ("ambulance", "Ambulance"), ("politie", "Politie"), ("knrm", "KNRM")):
        if sleutel in d:
            return soort
    if re.match(r"^P\s?[1-3]\s+\d{4,7}\b", tekst, re.I):
        return "Politie"  # "P 1 562230 Letsel …" = politie; brandweer heeft een regiocode ("P 1 BZB-01 …")
    if re.match(r"^(P|PRIO)\s?[1-3]\b", tekst, re.I):
        return "Brandweer"
    if re.match(r"^(A0|A1|A2|B1|B2)\b", tekst):
        return "Ambulance"
    return "Overig"


def is_prio1(item: dict) -> bool:
    tekst = str(item.get("melding") or "").strip().upper()
    return str(item.get("prio1")) == "1" or bool(re.match(r"^(A0|A1|P\s?1|PRIO\s?1)\b", tekst))


def afstand_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _getal(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f else None


def in_veelhoek(punten: Any, lon: float, lat: float) -> bool:
    """Ligt (lon, lat) in de veelhoek [[lon, lat], …]? (even-oneven-regel)"""
    if not isinstance(punten, list) or len(punten) < 3:
        return False
    binnen = False
    j = len(punten) - 1
    for i in range(len(punten)):
        xi, yi = float(punten[i][0]), float(punten[i][1])
        xj, yj = float(punten[j][0]), float(punten[j][1])
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            binnen = not binnen
        j = i
    return binnen


def in_gebied(blok: dict, lat: float, lon: float) -> bool:
    if blok.get("vorm") == "veelhoek":
        return in_veelhoek(blok.get("punten"), lon, lat)
    if blok.get("lat") is None or blok.get("lon") is None:
        return False
    if blok.get("vorm") == "rechthoek":
        ns = afstand_m(blok["lat"], blok["lon"], lat, blok["lon"])
        ow = afstand_m(lat, blok["lon"], lat, lon)
        return ns <= (blok.get("hoogte_m") or 0) / 2 and ow <= (blok.get("breedte_m") or 0) / 2
    return afstand_m(blok["lat"], blok["lon"], lat, lon) <= (blok.get("straal_m") or 0)


def blok_past(blok: dict, item: dict) -> bool:
    if not blok.get("actief", True):
        return False
    if blok.get("alleen_prio1") and not is_prio1(item):
        return False
    codes = {norm_capcode(c) for c in blok.get("capcodes") or []}
    if codes and item_capcodes(item) & codes:
        return True
    lat, lon = _getal(item.get("lat")), _getal(item.get("lon"))
    if lat is None or lon is None:
        return False
    diensten = blok.get("disciplines") or []
    if diensten and soort_van(item) not in diensten:
        return False
    # "alleen met een precies adres": niet op alleen het midden van de plaats (geo = 'plaats'); straat of adres wel
    if blok.get("gebied_precies") and item.get("geo") == "plaats":
        return False
    return in_gebied(blok, lat, lon)


def blokken_als_groepen(blokken: list[dict]) -> list[dict]:
    """Voor de AlarmeringDroid-vraag en de sensoren: elk blok als 'groep' (naam, slug, capcodes)."""
    return [{"naam": b["naam"], "slug": b["slug"], "capcodes": [api_capcode(c) for c in b.get("capcodes") or []]} for b in blokken]


def find_blok_matches(meldingen: Iterable[Any], blokken: list[dict]) -> list[dict]:
    """Zoals find_matches, maar met blokken (capcodes en/of gebied). Volgorde van de blokken telt."""
    done: set[str] = set()
    out: list[dict] = []
    for item, group in iter_items(meldingen):
        iid = str(item.get("id") or "")
        if not iid or iid in done:
            continue
        # gebied/dienst kijken naar de hoofdmelding als het subitem zelf geen locatie heeft
        kijk = {**group, **{k: v for k, v in item.items() if v not in (None, "")}}
        hit = [b for b in blokken if blok_past(b, kijk)]
        if not hit:
            continue
        done.add(iid)
        codes = item_capcodes(item)
        out.append({
            "groep": hit[0]["slug"], "groep_naam": hit[0]["naam"], "groepen": [b["slug"] for b in hit],
            "capcodes": sorted(codes & {norm_capcode(c) for b in hit for c in b.get("capcodes") or []}),
            "id": iid, "groep_id": str(group.get("id") or ""),
            "melding": kijk.get("melding") or "", "tekstmelding": kijk.get("tekstmelding") or "", "titel": kijk.get("titel") or "", "spraak": kijk.get("spraak") or "",
            "dienst": kijk.get("dienst"), "soort": soort_van(kijk), "regio": kijk.get("regio"), "plaats": kijk.get("plaats"),
            "straat": kijk.get("straat"), "datum": kijk.get("datum"), "tijd": kijk.get("tijd"),
            "prio1": "1" if is_prio1(kijk) else "0", "latitude": kijk.get("lat"), "longitude": kijk.get("lon"),
            "bron": "alarmeringdroid",
        })
    out.sort(key=lambda e: int(e["id"]) if e["id"].isdigit() else 0)
    return out


def groep_naar_blok(g: dict) -> dict:
    """Oude instelling (groep met capcodes) omzetten naar een blok zonder acties."""
    return {"id": g["slug"], "slug": g["slug"], "naam": g["naam"], "actief": True, "capcodes": list(g["capcodes"]),
            "lat": None, "lon": None, "vorm": "cirkel", "straal_m": 2000, "breedte_m": None, "hoogte_m": None,
            "adres": "", "disciplines": [], "alleen_prio1": False, "acties": {}}
