"""Standalone tests for custom_components/v_p2000/logic.py (no Home Assistant needed).

Run: python3 tests/test_logic.py
"""

import importlib.util
import pathlib
from datetime import datetime
from zoneinfo import ZoneInfo

_path = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "v_p2000" / "logic.py"
_spec = importlib.util.spec_from_file_location("v_p2000_logic", _path)
logic = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(logic)

TZ = ZoneInfo("Europe/Amsterdam")

# Trimmed real AlarmeringDroid response (8 Nov 2026): 't Dorp was paged in a subitem
# of a group that started for Testerveen one minute earlier.
SAMPLE = [
    {
        "id": "26318858", "datum": "08-11", "tijd": "00:44 - 00:45", "dienst": "Brandweer",
        "melding": "P 1 BZB-01 BR container Fabriek Industrieweg Proefstad 207134",
        "tekstmelding": "Brandweer met spoed naar Fabriek Industrieweg, Proefstad",
        "lat": "51.68", "lon": "4.91",
        "capcodes": [{"capcode": "1234570"}, {"capcode": "1234571"}, {"capcode": "1234579"}],
        "subitems": [
            {"id": "26318863", "datum": "08-11", "tijd": "00:45", "dienst": "Brandweer",
             "melding": "P 1 BZB-01 BR container Fabriek Industrieweg Proefstad 207332",
             "capcodes": [{"capcode": "1234560"}, {"capcode": "1234561"}, {"capcode": "1234579"}]},
        ],
    },
    {"id": "26251947", "datum": "25-10", "tijd": "08:41", "melding": "P 2 Stormschade Oefenburg",
     "capcodes": [{"capcode": "1234560"}, {"capcode": "1234563"}], "subitems": []},
]


def test_parse_groepen():
    g = logic.parse_groepen("'t Dorp: 1234560, 1234561 1234562\n# opmerking\n\nTDV = 001234563;1234564\n")
    assert [x["slug"] for x in g] == ["t_dorp", "tdv"]
    assert g[0]["naam"] == "'t Dorp"
    assert g[1]["capcodes"] == ["1234563", "1234564"]
    assert logic.groepen_to_text(g).splitlines()[0] == "'t Dorp: 1234560, 1234561, 1234562"
    for text, key in [("", "geen_groepen"), ("zonder dubbele punt", "ongeldige_regel"),
                      ("A: 12ab34", "ongeldige_capcode"), ("A:", "geen_capcodes"),
                      ("A: 1234560\na: 1234561", "dubbele_naam"), (": 1234560", "ongeldige_regel")]:
        try:
            logic.parse_groepen(text)
        except logic.GroepenError as err:
            assert err.key == key, (text, err.key)
        else:
            raise AssertionError(f"no error for {text!r}")


def test_find_matches_subitem_and_order():
    groepen = logic.parse_groepen("'t Dorp: 1234560, 1234561\nTDV: 1234563")
    ms = logic.find_matches(SAMPLE, groepen)
    assert [m["id"] for m in ms] == ["26251947", "26318863"]  # oldest first
    sub = ms[1]
    assert sub["groep"] == "t_dorp" and sub["groep_naam"] == "'t Dorp"
    assert sub["groep_id"] == "26318858"
    assert sub["melding"].endswith("207332")  # the page with our own vehicle, not Testerveen's
    assert sub["latitude"] == "51.68"  # falls back to the main melding
    assert ms[0]["groepen"] == ["t_dorp", "tdv"]  # one event for an item hitting two groups


def test_item_time():
    now = datetime(2026, 11, 8, 0, 46, 10, tzinfo=TZ)
    assert logic.item_time({"datum": "08-11", "tijd": "00:44 - 00:45"}, now) == datetime(2026, 11, 8, 0, 45, tzinfo=TZ)
    assert logic.item_time({"datum": "31-12", "tijd": "23:59"}, datetime(2027, 1, 1, 0, 1, tzinfo=TZ)).year == 2026
    assert logic.item_time({"datum": "", "tijd": "x"}, now) is None
    assert logic.item_time({"datum": "31-02", "tijd": "10:00"}, now) is None


def test_capcodes():
    assert logic.api_capcode("001234560") == "1234560"
    assert logic.api_capcode("0101001") == "0101001"
    assert logic.norm_capcode("0101001") == logic.norm_capcode("101001")


def test_server_item_and_dedupe_key():
    m = {"id": 42, "ontvangen": "2026-12-01T09:05:00.000Z", "tekst": "P 1 BDH-01 Testmelding  Dorpsstraat Proefstad",
         "leesbaar": "Brandweer naar Dorpsstraat", "prio": "P1", "dienst": "Brandweer", "plaats": "Proefstad",
         "lat": 51.6, "lon": 4.9, "capcodes": [{"code": "1234560", "omschrijving": "x"}, {"code": "0999999"}]}
    it = logic.server_item(m, TZ)
    assert it["id"] == "s42" and it["tijd"] == "10:05" and it["datum"] == "01-12" and it["prio1"] == "1"
    g = logic.parse_groepen("Dorp: 1234560")
    ev = logic.find_matches([it], g)
    assert len(ev) == 1 and ev[0]["groep"] == "dorp" and ev[0]["latitude"] == 51.6
    # zelfde tekst via AlarmeringDroid (andere spaties/hoofdletters) geeft dezelfde sleutel
    assert logic.norm_tekst(it["melding"]) == logic.norm_tekst("p 1 BDH-01 testmelding dorpsstraat proefstad")


def test_blokken_capcode_gebied_dienst():
    b = [{"slug": "post", "naam": "Post", "capcodes": ["1234560"], "actief": True},
         {"slug": "strook", "naam": "Strook", "capcodes": [], "lat": 52.0, "lon": 5.0, "vorm": "rechthoek", "breedte_m": 20000, "hoogte_m": 2000,
          "disciplines": ["Brandweer"], "actief": True},
         {"slug": "spoed", "naam": "Spoed", "capcodes": [], "lat": 52.0, "lon": 5.0, "straal_m": 50000, "alleen_prio1": True, "actief": True}]
    items = [{"id": "1", "melding": "P 2 x", "capcodes": [{"capcode": "001234560"}]},
             {"id": "2", "melding": "P 2 binnen strook", "lat": "52.005", "lon": "5.12", "dienst": "Brandweer", "capcodes": []},
             {"id": "3", "melding": "A2 ambulance in strook", "lat": "52.005", "lon": "5.12", "dienst": "Ambulance", "capcodes": []},
             {"id": "4", "melding": "A1 spoed", "lat": "52.2", "lon": "5.2", "capcodes": []}]
    ev = {e["id"]: e for e in logic.find_blok_matches(items, b)}
    assert ev["1"]["groep"] == "post"
    assert ev["2"]["groepen"] == ["strook"]
    assert "3" not in ev  # ambulance valt buiten de dienstfilter, en is geen spoed
    assert ev["4"]["groep"] == "spoed" and ev["4"]["prio1"] == "1"
    assert logic.soort_van({"melding": "A1 x", "capcodes": [{"omschrijving": "Traumaheli LifeLiner 2"}]}) == "Lifeliner"
    oud = logic.groep_naar_blok({"naam": "Kazerne", "slug": "kazerne", "capcodes": ["1234567"]})
    assert oud["slug"] == "kazerne" and oud["acties"] == {}


def test_blokken_veelhoek_en_precies():
    driehoek = [[4.92, 51.64], [4.97, 51.64], [4.945, 51.68]]
    b = [{"slug": "vlak", "naam": "Vlak", "capcodes": [], "vorm": "veelhoek", "punten": driehoek, "lat": 51.653, "lon": 4.945, "actief": True},
         {"slug": "precies", "naam": "Precies", "capcodes": [], "lat": 51.684, "lon": 4.944, "straal_m": 3000, "gebied_precies": True, "actief": True}]
    items = [{"id": "1", "melding": "P 1 binnen vlak", "lat": "51.65", "lon": "4.945", "capcodes": []},
             {"id": "2", "melding": "P 1 buiten vlak", "lat": "51.67", "lon": "4.93", "capcodes": []},
             {"id": "3", "melding": "P 2 Waspik", "lat": "51.684", "lon": "4.944", "geo": "plaats", "capcodes": []},
             {"id": "4", "melding": "P 2 Waspik adres", "lat": "51.685", "lon": "4.95", "geo": "adres", "capcodes": []}]
    ev = {e["id"]: e for e in logic.find_blok_matches(items, b)}
    assert ev["1"]["groep"] == "vlak"
    assert ev["2"]["groepen"] == ["precies"]  # buiten het vlak (wel in de cirkel; zonder geo = adres van AlarmeringDroid)
    assert "3" not in ev  # alleen het midden van de plaats bekend: nog niet
    assert ev["4"]["groep"] == "precies"
    assert logic.server_item({"id": 5, "tekst": "x", "geo": "plaats", "lat": 51.6, "lon": 4.9})["geo"] == "plaats"
    assert logic.soort_van({"melding": "P 1 562230 Letsel A59 Li - Maasroute Raamsdonk"}) == "Politie"
    assert logic.soort_van({"melding": "P 1 BZB-01 Ongeval wegvervoer A59"}) == "Brandweer"


def test_versie_uit_manifest():
    map_ = _path.parent
    spec = importlib.util.spec_from_file_location("v_p2000_const", map_ / "const.py")
    const = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(const)
    assert f'"version": "{const.VERSION}"' in (map_ / "manifest.json").read_text(encoding="utf-8")
    assert const.VERSION in const.USER_AGENT


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
