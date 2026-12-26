# V-P2000 voor Home Assistant

**Word je post of je buurt opgeroepen? Dan gaat thuis het licht aan, hoor je de melding op je speakers en zie je hem op je telefoon of tv.**
Gratis, en alles stel je in met vinkjes. Je hoeft niets te programmeren.

<p>
<img src="https://raw.githubusercontent.com/BigDaddy-NL/V-P2000/main/docs/meldingen.png" width="270" alt="Lijst met live meldingen">
<img src="https://raw.githubusercontent.com/BigDaddy-NL/V-P2000/main/docs/acties.png" width="270" alt="Aanvinken wat er moet gebeuren">
</p>

## In 3 stappen aan de slag

1. **Installeren** – Open in Home Assistant de **Marketplace** (heette eerder HACS), zoek **V-P2000** en installeer. Herstart daarna Home Assistant.
2. **Toevoegen** – *Instellingen → Apparaten & diensten → Integratie toevoegen → V-P2000*. Alles staat al goed ingevuld.
3. **Kiezen** – Klik links in het menu op **P2000**, dan op **Blokken → Blok toevoegen**. Kies je post of je buurt en vink aan wat er moet gebeuren. Met **Test dit blok** zie je meteen of het werkt.

> **Let op:** V-P2000 is een extraatje naast je pieper, geen vervanging.

## Wat kan het?

**Kiezen waarvoor je gewaarschuwd wordt**
- 📟 Je eigen post: kies hem uit de lijst, of vul zelf capcodes in
- 📍 Een gebied op de kaart: cirkel, rechthoek of zelf getekend
- 🚒 Alleen bepaalde diensten, of alleen spoed

**Wat er dan gebeurt**
- 💡 Lampen aan of laten knipperen, en vanzelf weer uit. Als je wilt alleen in het donker
- 🔊 Melding voorgelezen op je speakers
- 📱 Bericht op je telefoon, ook als die op stil staat
- 📺 Melding met kaart en rijroute op je tv
- 🔤 Tekst op een lichtkrant
- ▶️ Een eigen script of scène starten
- 🏠 Als je wilt alleen wanneer er iemand thuis is

**Meekijken**
- Live lijst en kaart met alle meldingen van Nederland, ook met helikopters
- Kaarten voor je eigen dashboard

**Ook handig**
- Er is een [gratis app en website](https://p2000.v-service.nl). Koppel je die, dan staan je blokken op beide plekken gelijk
- Je kunt voertuignummers een eigen naam geven
- Valt onze server weg, dan neemt een andere bron het vanzelf over

## Vragen?

<details><summary>Ik zie geen Marketplace</summary>

Dan heb je een oudere Home Assistant (van vóór november 2026). Werk die bij, of gebruik [HACS](https://hacs.xyz) en zoek daar op **V-P2000**.
Staat hij er niet tussen? Kies in HACS ⋮ → *Aangepaste repositories*, plak `https://github.com/BigDaddy-NL/V-P2000` en kies type *Integratie*.
</details>

<details><summary>Het licht gaat uit terwijl ik thuis ben</summary>

Zet in je blok bij de lampen "Automatisch weer uit" op 0, of gebruik de actie **V-P2000: Licht aan laten** op een knop.
</details>

<details><summary>De tv laat niets zien</summary>

Dit werkt met tv's en sticks met Cast (Chromecast, Google TV en veel andere merken). Klik in je blok bij *Melding op de TV* één keer op **TV-scherm klaarzetten in HA**.
</details>

<details><summary>Ik heb een eigen P2000-ontvanger (SDR-stick)</summary>

Leuk! Meld hem aan onder **Blokken → Eigen SDR-ontvanger**. Zie de [handleiding](https://p2000.v-service.nl/sdr).
</details>

Kom je er niet uit, of mist er iets? [Stel je vraag hier](https://github.com/BigDaddy-NL/V-P2000/issues).

**Blij met V-P2000?** Geef rechtsboven een ⭐ of vertel het een collega. Zo vinden anderen het ook.

---

<details><summary><b>Voor gevorderden:</b> entiteiten, eigen automations en handmatig installeren</summary>

### Entiteiten

| Entiteit | Wat |
|---|---|
| `sensor.v_p2000_<blok>` | Tijdstip van het laatste alarm van dat blok; details staan in de attributen |
| `binary_sensor.v_p2000_verbinding` | Gaat **uit** als er een minuut geen enkele bron bereikbaar is. Het attribuut `bron` toont welke bron nu werkt |

### Acties

| Actie | Wat |
|---|---|
| V-P2000: Testalarm | Test-event met `bron: test` |
| V-P2000: Licht aan laten | Lampen gaan niet vanzelf uit |
| V-P2000: TV blijven tonen / TV-melding stoppen | Melding op de tv laten staan of weghalen |

### Event `v_p2000_alarm`

Gaat bij elke oproep in een blok af, ook zonder aangevinkte acties. Na een herstart alleen voor meldingen van hooguit 5 minuten oud.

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

### Voorbeeld-automation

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

### Handmatig installeren

Kopieer de map `custom_components/v_p2000` naar `config/custom_components/` en herstart Home Assistant.

</details>

<sub>Meldingen: eigen ontvanger van V-P2000 en [AlarmeringDroid](https://beta.alarmeringdroid.nl) · Capcodelijst: [p2000.bommel.net](https://p2000.bommel.net) · Geïnspireerd op [ha_p2000](https://github.com/dutch-erik/ha_p2000) · Licentie: [MIT](LICENSE)</sub>
