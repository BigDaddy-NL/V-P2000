"""Tests voor het samenvoegen bij koppelen met de app (zonder Home Assistant: HA-modules worden nagebootst)."""
import importlib.util
import pathlib
import sys
import types

# minimale stand-ins voor de HA-modules die sync.py importeert
for naam in ("aiohttp", "homeassistant", "homeassistant.core", "homeassistant.exceptions", "homeassistant.helpers",
             "homeassistant.helpers.aiohttp_client", "homeassistant.helpers.event", "homeassistant.helpers.storage"):
    sys.modules.setdefault(naam, types.ModuleType(naam))
sys.modules["homeassistant.core"].HomeAssistant = object
sys.modules["homeassistant.core"].callback = lambda f: f
sys.modules["homeassistant.exceptions"].HomeAssistantError = type("HomeAssistantError", (Exception,), {})
sys.modules["homeassistant.helpers.aiohttp_client"].async_get_clientsession = None
sys.modules["homeassistant.helpers.event"].async_track_time_interval = None
sys.modules["homeassistant.helpers.storage"].Store = object

pkg = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "v_p2000"
p = types.ModuleType("v_p2000")
p.__path__ = [str(pkg)]
sys.modules["v_p2000"] = p
for mod in ("const", "logic", "sync"):
    spec = importlib.util.spec_from_file_location(f"v_p2000.{mod}", pkg / f"{mod}.py")
    m = importlib.util.module_from_spec(spec)
    sys.modules[f"v_p2000.{mod}"] = m
    spec.loader.exec_module(m)
sync = sys.modules["v_p2000.sync"]

ID1 = "11111111-1111-4111-8111-111111111111"


def test_aan_uit_per_kant():
    server = [{"id": ID1, "naam": "Kazerne", "actief": False, "capcodes": ["1"], "disciplines": []},
              {"id": ID1.replace("1", "2"), "naam": "Nieuw", "actief": False, "capcodes": ["2"], "disciplines": []}]
    ha = [{"id": ID1, "naam": "Kazerne", "actief": True, "capcodes": ["1"], "acties": {"x": 1}}]
    uit = sync.samenvoegen(server, ha)
    assert uit[0]["actief"] is True and uit[0]["acties"] == {"x": 1}  # HA houdt zijn eigen "aan" en acties
    assert uit[1]["actief"] is True  # nieuw blok uit de app staat in HA aan
    assert "actief" not in sync.naar_server(uit[0])  # aan/uit gaat niet naar de app


def test_koppelen_samenvoegen():
    sb = [{"id": ID1, "naam": "Post", "capcodes": ["1"], "disciplines": []}]
    sn = [{"nummer": "20-7134", "naam": "TS"}]
    hb = [{"id": "x", "naam": "Post", "capcodes": ["1"], "acties": {"a": 1}}, {"naam": "Thuis", "capcodes": ["2"]}]
    hn = [{"nummer": "20-7134", "naam": "anders"}, {"nummer": "20-7131", "naam": "HV"}]
    blokken, namen = sync.samenvoegen_beide(sb, sn, hb, hn, "beide")
    assert [b["naam"] for b in blokken] == ["Post", "Thuis"]
    assert blokken[0]["id"] == ID1 and blokken[0]["acties"] == {"a": 1}
    assert namen == [{"nummer": "20-7134", "naam": "TS"}, {"nummer": "20-7131", "naam": "HV"}]
    # "die van de app": niets sturen, HA neemt over
    assert sync.samenvoegen_beide(sb, sn, hb, hn, "app")[0] is None
    # app heeft nog geen blokken: HA wordt nooit leeg, die van HA gaan naar de app
    blokken, _ = sync.samenvoegen_beide([], [], hb, [], "app")
    assert [b["naam"] for b in blokken] == ["Post", "Thuis"]
    # alles al gelijk: niets te sturen
    assert sync.samenvoegen_beide(sb, sn, hb[:1], sn, "beide")[0] is None


def test_inlog_url():
    """De browser mag nooit naar een intern adres (127.0.0.1) of een vreemde link gestuurd worden."""
    j = {"code": "ABCD-EFGH", "url": "https://p2000.v-service.nl/#ha=ABCD-EFGH"}
    assert sync.inlog_url(j, "http://127.0.0.1:8098") == "https://p2000.v-service.nl/#ha=ABCD-EFGH"
    # oude server zonder url: intern adres -> standaardadres, openbaar adres -> dat adres
    for intern in ("http://127.0.0.1:8098", "http://192.168.1.51:8098", "http://localhost:8098", "http://p2000.local", "http://[::1]:8098", ""):
        assert sync.inlog_url({"code": "ABCD-EFGH"}, intern) == "https://p2000.v-service.nl/#ha=ABCD-EFGH", intern
    assert sync.inlog_url({"code": "ABCD-EFGH"}, "https://p2000.eigen.nl") == "https://p2000.eigen.nl/#ha=ABCD-EFGH"
    # rare links van de server worden niet geopend
    for fout in ("javascript:alert(1)//#ha=ABCD-EFGH", "http://127.0.0.1:8098/#ha=ABCD-EFGH", "https://elders.nl/"):
        assert sync.inlog_url({"code": "ABCD-EFGH", "url": fout}, "http://127.0.0.1:8098") == "https://p2000.v-service.nl/#ha=ABCD-EFGH", fout


if __name__ == "__main__":
    test_aan_uit_per_kant()
    test_koppelen_samenvoegen()
    test_inlog_url()
    print("ok")
