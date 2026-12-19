# V-P2000

Snelle P2000-alarmering in Home Assistant, **visueel in te stellen**: licht aan, omroep op je speakers, een melding op je telefoon of een lichtkrant, zodra jouw capcodes of jouw buurt worden opgeroepen.

> **Let op:** V-P2000 is een extraatje naast je pieper, geen vervanging. Vertrouw voor je alarmering altijd op je pieper.

De meldingen komen live van de V-P2000-dienst (https://p2000.v-service.nl), met [AlarmeringDroid](https://beta.alarmeringdroid.nl) als automatische terugval. Op https://p2000.v-service.nl vind je ook de webapp en de Android-app.

## Home Assistant-integratie

Na installeren staat er een paneel **P2000** in de zijbalk, met dezelfde look als de app:
- **Live** en **Kaart** (met helikopters), te filteren per dienst of op je eigen blokken.
- **Blokken**: capcodes (uit de lijst of zelf ingevuld) en/of een gebied (cirkel of rechthoek). Per blok kies je **wat er moet gebeuren**,
  elk onderdeel apart aan of uit, met een ⓘ voor uitleg:
  - 💡 lampen aan (kleur, helderheid, knipperen), automatisch weer uit na een tijd, of juist niet, en eventueel alleen als het donker is
  - 🔊 omroep op je speakers (stem, volume, leesbare of ruwe tekst, herhalen)
  - 📱 melding op je telefoon via de HA-app (ook door "stil" heen)
  - ▶ een script of scène starten
  - 🏠 alleen als er iemand thuis is
  - een **testknop** die het meteen laat zien
- **Dashboardkaarten**: *V-P2000 – P2000 meldingen* en *V-P2000 – P2000 kaart*. Toevoegen via **Kaart toevoegen** en instellen met vinkjes.

Daarnaast:
- De meldingen komen **live** van de V-P2000-server. Valt die langer dan 20 seconden weg, dan neemt [AlarmeringDroid](https://beta.alarmeringdroid.nl) het over. Een melding gaat nooit dubbel af.
- Voor eigen automations gaat bij elke nieuwe oproep in een blok het event `v_p2000_alarm` af. Na een herstart worden alleen meldingen omgeroepen die hooguit 5 minuten oud zijn.
- Dienst **V-P2000: Licht aan laten** zet het automatisch uitdoen van de lampen stop (bijvoorbeeld als je thuis bent).

## Installeren

**Via HACS (aanbevolen):** open HACS, zoek op **V-P2000** en installeer.

**Vind je hem niet in HACS?** HACS → ⋮ → *Aangepaste repositories* → voeg `https://github.com/BigDaddy-NL/V-P2000` toe als type *Integratie*. Zoek daarna op **V-P2000** en installeer.

**Handmatig:** kopieer de map `custom_components/v_p2000` naar `config/custom_components/` van je Home Assistant.

Herstart daarna Home Assistant.

## Instellen

*Instellingen → Apparaten & diensten → Integratie toevoegen → V-P2000*

Je vult alleen de bron in (de V-P2000-server staat al ingevuld). Daarna open je het paneel **P2000** in de zijbalk en kies je **＋ Blok toevoegen**.
Had je al groepen van een eerdere versie? Die worden vanzelf blokken (zonder acties); je bestaande automations blijven werken.

## Entiteiten

| Entiteit | Wat |
|---|---|
| `sensor.v_p2000_<blok>` | Tijdstip van het laatste alarm van dat blok. De details staan in de attributen. |
| `binary_sensor.v_p2000_verbinding` | Gaat **uit** als de server én AlarmeringDroid een minuut niet bereikbaar zijn; dan komen er geen alarmen door. Het attribuut `bron` laat zien welke bron nu werkt. |

## Event `v_p2000_alarm`

| Veld | Voorbeeld |
|---|---|
| `groep` / `groep_naam` | `kazerne_dorp` / `Kazerne Dorp` |
| `groepen` | alle groepen die in deze oproep zitten |
| `melding` | `P 1 BZB-01 BR woning Dorpsstraat Dorp 201234` |
| `tekstmelding` | leesbare tekst van AlarmeringDroid, als die er is |
| `capcodes` | jouw capcodes in deze oproep |
| `plaats`, `straat`, `dienst`, `regio`, `datum`, `tijd`, `prio1` | |
| `latitude`, `longitude` | |
| `id`, `groep_id` | id van de oproep en van de melding waar hij bij hoort |
| `bron` | `server`, `alarmeringdroid` of `test` |

**Testen:** *Ontwikkelaarshulpmiddelen → Acties → V-P2000: Testalarm* vuurt een test-event af, met `bron: test`.

## Voorbeeld-automation

Licht aan, omroep op Sonos-speakers, en na 2 uur licht weer uit:

```yaml
# configuration.yaml
timer:
  p2000_licht_uit:
    duration: "02:00:00"
    restore: true
```

```yaml
- alias: P2000 omroep
  triggers:
    - trigger: event
      event_type: v_p2000_alarm
  actions:
    - parallel:
        - action: light.turn_on
          target: { area_id: woonkamer }
          continue_on_error: true
        - action: timer.start
          target: { entity_id: timer.p2000_licht_uit }
        - action: media_player.play_media
          continue_on_error: true
          target:
            entity_id: [media_player.woonkamer, media_player.slaapkamer]
          data:
            media_content_id: >-
              media-source://tts/tts.google_translate_nl_com?message={{ trigger.event.data.melding | urlencode }}&language=nl
            media_content_type: music
            announce: true
            extra:
              volume: 50   # Sonos: 0-100, NIET 0.5
    - delay: { seconds: 20 }   # ruimte voor een tweede oproep vlak erna
  mode: queued

- alias: P2000 licht uit na 2 uur
  triggers:
    - trigger: event
      event_type: timer.finished
      event_data: { entity_id: timer.p2000_licht_uit }
  actions:
    - action: light.turn_off
      target: { area_id: woonkamer }
```

Tips:
- Met `announce: true` kun je pauzeren en het volume terugzetten weglaten: een Sonos zet de muziek na de omroep zelf weer voort.
- Gebruik je eigen TTS-entiteit. Je vindt hem onder *Ontwikkelaarshulpmiddelen → Statussen*, filter op `tts.`.
- `mode: queued` zorgt dat een tweede oproep, bijvoorbeeld een bijalarmering, niet verloren gaat.

## Bijdragen en credits

- Meldingen: de V-P2000-dienst en [AlarmeringDroid](https://beta.alarmeringdroid.nl).
- Capcodelijst: [p2000.bommel.net](https://p2000.bommel.net) (vrij te gebruiken).
- Geïnspireerd op [ha_p2000](https://github.com/dutch-erik/ha_p2000).
- Testen: `python3 tests/test_logic.py`.

Licentie: MIT, zie [LICENSE](LICENSE).
