// V-P2000 paneel voor Home Assistant: zelfde look als de app (Live, Kaart, Blokken) plus per blok
// "Wat moet er gebeuren" (lampen, omroep, telefoon, script). Draait in een iframe; HA geeft `hass` door.
// Alle gegevens lopen via Home Assistant (websocket), de browser praat niet zelf met de server.
const BASIS = new URL('.', import.meta.url).href;

const SOORTEN = ['Brandweer', 'Ambulance', 'Politie', 'Lifeliner', 'KNRM', 'Overig'];
const ICOON = { Brandweer: '🚒', Ambulance: '🚑', Politie: '🚓', Lifeliner: '🚁', KNRM: '⚓', Overig: '📟' };
const KAARTSTIJL = 'https://tiles.openfreemap.org/styles/dark';
// tekst naar het klembord (in de HA-app werkt navigator.clipboard niet altijd: dan via een tijdelijk tekstveld)
async function kopieer(tekst) {
  try { await navigator.clipboard.writeText(tekst); return true; } catch { /* terugval */ }
  const t = Object.assign(document.createElement('textarea'), { value: tekst });
  t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* niet gelukt */ }
  t.remove(); return ok;
}

const T = {
  nl: {
    live: 'Live', kaart: 'Kaart', blokken: 'Blokken', alleenMijn: 'Alleen mijn blokken', zoek: 'Zoek plaats of tekst', leeg: 'Geen meldingen.',
    Brandweer: 'Brandweer', Ambulance: 'Ambulance', Politie: 'Politie', Lifeliner: 'Lifeliner', KNRM: 'KNRM', Overig: 'Overig',
    tip: 'Je gebruikt V-P2000 nu een tijdje. Wat vind je ervan? Een ster op GitHub helpt anderen om het te vinden.', tipSter: '⭐ Ster geven', tipMist: '💬 Er mist iets', terug: 'Terugkijken', helis: 'Helikopters', nu: 'nu', min: 'min', eenheden: 'eenheden',
    bron_server: 'Live via de V-P2000-server', bron_ad: 'Via AlarmeringDroid (terugval)', bron_geen: 'Geen verbinding',
    blokkenUitleg: 'Een blok is één bron die je wilt volgen: capcodes van je post, een gebied rond een adres, of allebei. Per blok kies je wat er in huis moet gebeuren. Het bovenste blok gaat voor als een melding in meerdere blokken past.',
    geenBlokken: 'Nog geen blokken. Voeg er een toe.', nieuw: '＋ Blok toevoegen', alleenLezen: 'Alleen een beheerder kan blokken wijzigen.',
    naam: 'Naam', naamPh: 'bv. Eigen post', actief: 'Actief', caps: 'Capcodes', capsUitleg: 'Kies je regio, dienst en post: je ziet alle codes met omschrijving. Of zoek, of vul een code zelf in.',
    geenCaps: 'Nog geen capcodes gekozen.', regio: 'Regio…', dienst: 'Dienst…', post: 'Post / plaats…', capzoek: '…of zoek (plaats, omschrijving, nummer)', alles: 'Alles van deze post',
    hand: 'Capcode zelf invullen', toevoegen: 'Toevoegen', niets: 'Niets gevonden.',
    gebied: 'Gebied', gebiedUitleg: 'Alle meldingen in het gebied. Vul eerst een adres in, kies dan cirkel of rechthoek en de grootte. Met de pijltjes schuif je het midden.',
    gebiedAan: 'Gebied gebruiken', adres: 'Adres of plaats', cirkel: 'Cirkel', rechthoek: 'Rechthoek', veelhoek: 'Zelf getekend', veelhoekHA: 'De punten van dit gebied pas je aan in de V-P2000-app of op p2000.v-service.nl (sleep de punten op de kaart).', precies: 'Alleen met een precies adres (niet al op het midden van de plaats)', straal: 'Straal', breedte: 'Breedte (west-oost)', hoogte: 'Hoogte (noord-zuid)',
    diensten: 'Alleen deze diensten (niets = alle):', prio1: 'Alleen spoed (prio 1 / A1)',
    doen: 'Wat moet er gebeuren?', doenUitleg: 'Zet aan wat je wilt. Alles wat uit staat, wordt overgeslagen. Voor eigen automations gaat ook altijd het event v_p2000_alarm af.',
    lampen: '💡 Lampen aan', lampenUitleg: 'Deze lampen of schakelaars gaan aan bij een alarm. Kleur en helderheid werken alleen bij lampen die dat kunnen.',
    kleur: 'Kleur', geen: 'Niet aanpassen', rood: 'Rood', wit: 'Wit', oranje: 'Oranje', blauw: 'Blauw', helderheid: 'Helderheid', knipperen: 'Laten knipperen (als de lamp dat kan)',
    uitNa: 'Automatisch weer uit', uitNaUitleg: '0 = niet automatisch uit. De timer begint opnieuw bij een volgende melding. Thuis? Met de dienst V-P2000: Licht aan laten zet hem stop.',
    nietUit: 'niet automatisch uit', minuten: 'minuten', donker: 'Alleen als het donker is',
    omroep: '🔊 Omroep op speakers', omroepUitleg: 'De melding wordt voorgelezen op de gekozen speakers (bij Sonos e.d. als aankondiging: de muziek gaat daarna gewoon verder).',
    speakers: 'Speakers', stem: 'Stem (TTS)', volume: 'Volume', volumeLaten: 'volume niet aanpassen', tekst: 'Wat voorlezen', leesbaar: 'Leesbare tekst', ruw: 'Ruwe P2000-tekst', herhalen: 'Herhalen',
    telefoon: '📱 Melding op telefoon', telefoonUitleg: 'Via de Home Assistant-app op je telefoon. "Door stil heen": op iPhone een kritieke melding, op Android het alarmkanaal.',
    toestellen: 'Telefoons', kritiek: 'Door stil heen',
    script: '▶ Script of scène starten', scriptUitleg: 'Voor alles wat je zelf wilt: een script krijgt de melding mee als variabele "melding".',
    voorwaarde: '🏠 Alleen als er iemand thuis is', voorwaardeUitleg: 'De acties hierboven gebeuren alleen als een van deze personen thuis is. Het event gaat altijd af.',
    personen: 'Personen', zoekEnt: 'Zoeken…', gekozen: 'gekozen',
    test: '▶ Test dit blok', testUitleg: 'Voert de acties hierboven nu één keer uit met een testmelding (ook als het licht is of niemand thuis is).',
    weg: 'Verwijderen', annuleren: 'Annuleren', opslaan: 'Opslaan', opgeslagen: 'Opgeslagen', mislukt: 'Mislukt', wegVraag: 'Blok verwijderen?',
    perLamp: 'Per lamp: knipperen (signalering) of gewoon aan (werklicht), met eigen kleur en helderheid.', knipper: 'Knipperen', vastAan: 'Aan', knipperSec: 'Knipperen gedurende', naKnipperen: 'Na het knipperen', blijftAan: 'blijft aan', gaatUit: 'gaat uit', seconden: 'seconden', lichtkrant: '🔤 Lichtkrant', lichtkrantUitleg: 'Toont de titel van de melding op een lichtkrant of display. Kies hoe je lichtkrant in Home Assistant staat: als melddienst (bv. Awtrix, notify.xxx), als tekst-entiteit (text./input_text.) of via MQTT. Bij MQTT zet je {tekst} in het bericht waar de tekst moet komen.', lkSoort: 'Soort', lkNotify: 'Melddienst (notify)', lkTekst: 'Tekst-entiteit', lkMqtt: 'MQTT', lkDoel: 'Lichtkrant', lkTopic: 'MQTT-topic', lkPayload: 'Bericht (leeg = alleen de tekst)', lkWat: 'Wat tonen', titel: 'Titel (leesbaar)',
    aanActies: 'Bij alarm ook uitvoeren (bv. Loxone, script)', uitActies: 'Bij uitgaan uitvoeren', timerHelper: 'Timer-helper (optioneel)', timerUitleg: 'Kies je eigen timer (bv. timer.p2000_licht_uit) als je die op je dashboard gebruikt of met een script annuleert. Leeg = V-P2000 houdt de tijd zelf bij.', geenTimer: 'geen (V-P2000 zelf)', sjabloon: 'Eigen sjabloon', sjabloonUitleg: 'Jinja-sjabloon zoals in een automation. Beschikbaar: melding_origineel (ruwe tekst), titel, melding (alle gegevens).', pauze: 'Pauze tussen omroepen', 
    spraakTekst: 'Zoals een meldkamer (V-P2000)', vnamen: 'Eigen voertuignamen', vnamenOpslaan: 'Opslaan', vnamenOk: 'Voertuignamen opgeslagen', koppel: '🔗 Koppelen met de V-P2000-app', koppelUitleg: 'Blokken en voertuignamen staan dan in de app én in HA, en een wijziging aan de ene kant komt vanzelf aan de andere kant (binnen een halve minuut). De acties (lampen, omroep, TV …) blijven alleen in HA; geluid en trillen alleen in de app. Code maken: app of p2000.v-service.nl → Instellingen → Andere apparaten en Home Assistant → Code maken.', koppelCode: 'Koppelcode uit de app', koppelHouden: 'Welke blokken houden?', koppelApp: 'die van de app', koppelHa: 'die van Home Assistant', koppelKnop: 'Koppelen', koppelAan: 'Gekoppeld met de app', koppelLaatst: 'laatst bijgewerkt', ontkoppel: 'Ontkoppelen', ontkoppelVraag: 'Ontkoppelen? De blokken blijven in HA en in de app staan, maar worden niet meer gelijk gehouden.', koppelOk: 'Gekoppeld ✓', vnamenUitleg: 'Eén per regel: nummer = naam, bv. 20-7134 = Tankautospuit Dongen. Het nummer altijd als xx-xxxx; in de melding wordt het ook zonder streepje herkend. De naam wordt voorgelezen op de plek van het nummer; gedeeld met de app.', vnamenFout: 'Deze regels kloppen niet (gebruik xx-xxxx = naam): ', ookSchakelaars: 'ook schakelaars en hulpentiteiten tonen', 
    tv: '📺 Melding op de TV', tvUitleg: 'Toont de melding, een kaart en de rijroute vanaf je huis op de TV (via Cast: Chromecast, Google TV, veel LG/Sony-tv\'s, Fire TV met Cast). Met Terug op de afstandsbediening kijk je verder. Optioneel zet V-P2000 de TV aan en na afloop weer terug of uit.', tvSchermen: 'Cast-apparaten', tvStroom: 'TV aan/uit via (optioneel)', geenStroom: 'niet aan/uit zetten', tvMinuten: 'Weghalen na', tvNa: 'Daarna', tvNaStop: 'terug naar wat hij deed', tvNaUit: 'TV uit', tvKlaar: 'TV-scherm klaarzetten in HA', tvKlaarUitleg: 'Eenmalig: maakt een verborgen dashboard aan dat V-P2000 op de TV toont.', tvKlaarOk: 'TV-scherm staat klaar', minNooit: 'nooit (blijft staan)', 
    kiesGebied: 'Vul een adres in of tik op de kaart', leegFout: 'Kies capcodes of een gebied (of allebei)', punt: 'gekozen punt', rond: 'rond',
    kopieer: '📋 Kopiëren', gekopieerd: 'Gekopieerd ✓', koppelBeide: 'allebei (samenvoegen)', inlogKnop: '🔑 Inloggen met je V-P2000-account', inlogUitleg: 'Opent p2000.v-service.nl. Log daar in met hetzelfde account als in de app (ook met Google) en bevestig de code. HA koppelt daarna vanzelf.', ofCode: 'Of met een koppelcode uit de app:', wacht: 'Wacht op bevestiging op p2000.v-service.nl', wachtCode: 'Controleer daar of je deze code ziet:', openPagina: 'Pagina openen', verlopen: 'Niet op tijd bevestigd. Probeer het opnieuw.', perKant: 'Aan/uit per blok stel je in HA zelf in (los van de app): zo kan HA bij alles afgaan en je telefoon alleen bij de kazerne.',
    sdr: '📡 Eigen SDR-ontvanger', sdrUitleg: 'Heb je een SDR-stick met antenne? Dan ontvang je P2000 zelf en help je het netwerk: meldingen komen sneller binnen. Na aanmelden krijg je een sleutel voor de ontvanger-software (Docker of Raspberry Pi, zie de handleiding). Je ontvanger draait eerst proef; de beheerder zet hem daarna aan.', sdrNaam: 'Naam (bv. Zolder)', sdrPlaats: 'Plaats', sdrAanmelden: 'Aanmelden', sdrSleutel: 'Sleutel voor je ontvanger (wordt maar één keer getoond, bewaar hem goed):', sdr_aangevraagd: 'proef, wacht op goedkeuring', sdr_actief: 'actief ✓', sdr_geweigerd: 'niet goedgekeurd', sdrProef: 'proefmeldingen', sdrBevestigd: 'bevestigd', sdrWeg: 'Verwijderen', sdrHandleiding: 'Handleiding ontvanger', sdrWegVraag: 'Deze ontvanger verwijderen? De sleutel werkt daarna niet meer.',
  },
  en: {
    live: 'Live', kaart: 'Map', blokken: 'Blocks', alleenMijn: 'Only my blocks', zoek: 'Search place or text', leeg: 'No alerts.',
    Brandweer: 'Fire', Ambulance: 'Ambulance', Politie: 'Police', Lifeliner: 'Lifeliner', KNRM: 'Lifeboat', Overig: 'Other',
    tip: 'You have been using V-P2000 for a while. What do you think? A star on GitHub helps others find it.', tipSter: '⭐ Give a star', tipMist: '💬 Something is missing', terug: 'Look back', helis: 'Helicopters', nu: 'now', min: 'min', eenheden: 'units',
    bron_server: 'Live via the V-P2000 server', bron_ad: 'Via AlarmeringDroid (fallback)', bron_geen: 'No connection',
    blokkenUitleg: 'A block is one source you want to follow: your station\'s pager codes, an area around an address, or both. Per block you choose what should happen at home. The top block wins when an alert matches several.',
    geenBlokken: 'No blocks yet. Add one.', nieuw: '＋ Add block', alleenLezen: 'Only an administrator can change blocks.',
    naam: 'Name', naamPh: 'e.g. My station', actief: 'Active', caps: 'Pager codes', capsUitleg: 'Choose region, service and station to see all codes with descriptions. Or search, or enter a code yourself.',
    geenCaps: 'No codes chosen yet.', regio: 'Region…', dienst: 'Service…', post: 'Station / place…', capzoek: '…or search (place, description, number)', alles: 'Everything of this station',
    hand: 'Enter a pager code', toevoegen: 'Add', niets: 'Nothing found.',
    gebied: 'Area', gebiedUitleg: 'All alerts in the area. Enter an address first, then choose circle or rectangle and its size. Use the arrows to move the centre.',
    gebiedAan: 'Use area', adres: 'Address or place', cirkel: 'Circle', rechthoek: 'Rectangle', veelhoek: 'Drawn', veelhoekHA: 'Change the points of this area in the V-P2000 app or on p2000.v-service.nl (drag the points on the map).', precies: 'Only with an exact address (not yet on the centre of the place)', straal: 'Radius', breedte: 'Width (west-east)', hoogte: 'Height (north-south)',
    diensten: 'Only these services (none = all):', prio1: 'Urgent only (prio 1 / A1)',
    doen: 'What should happen?', doenUitleg: 'Turn on what you want. Everything that is off is skipped. The event v_p2000_alarm always fires for your own automations.',
    lampen: '💡 Lights on', lampenUitleg: 'These lights or switches turn on at an alarm. Colour and brightness only work on lights that support it.',
    kleur: 'Colour', geen: 'Do not change', rood: 'Red', wit: 'White', oranje: 'Orange', blauw: 'Blue', helderheid: 'Brightness', knipperen: 'Flash (if the light supports it)',
    uitNa: 'Turn off automatically', uitNaUitleg: '0 = do not turn off. The timer restarts with a new alert. Home? The service V-P2000: Keep lights on stops it.',
    nietUit: 'do not turn off', minuten: 'minutes', donker: 'Only when it is dark',
    omroep: '🔊 Announce on speakers', omroepUitleg: 'The alert is read aloud on the chosen speakers (on Sonos etc. as an announcement: music continues afterwards).',
    speakers: 'Speakers', stem: 'Voice (TTS)', volume: 'Volume', volumeLaten: 'do not change volume', tekst: 'What to read', leesbaar: 'Readable text', ruw: 'Raw P2000 text', herhalen: 'Repeat',
    telefoon: '📱 Phone notification', telefoonUitleg: 'Via the Home Assistant app on your phone. "Break through silent": critical alert on iPhone, alarm channel on Android.',
    toestellen: 'Phones', kritiek: 'Break through silent',
    script: '▶ Run script or scene', scriptUitleg: 'For anything else: a script receives the alert as variable "melding".',
    voorwaarde: '🏠 Only when someone is home', voorwaardeUitleg: 'The actions above only run when one of these persons is home. The event always fires.',
    personen: 'Persons', zoekEnt: 'Search…', gekozen: 'selected',
    test: '▶ Test this block', testUitleg: 'Runs the actions above once now with a test alert (even when it is light or nobody is home).',
    weg: 'Delete', annuleren: 'Cancel', opslaan: 'Save', opgeslagen: 'Saved', mislukt: 'Failed', wegVraag: 'Delete block?',
    perLamp: 'Per light: flash (signalling) or simply on (work light), each with its own colour and brightness.', knipper: 'Flash', vastAan: 'On', knipperSec: 'Flash for', naKnipperen: 'After flashing', blijftAan: 'stays on', gaatUit: 'turns off', seconden: 'seconds', lichtkrant: '🔤 Message board', lichtkrantUitleg: 'Shows the alert title on an LED message board or display. Choose how it exists in Home Assistant: as a notify service (e.g. Awtrix, notify.xxx), as a text entity (text./input_text.) or via MQTT. For MQTT put {tekst} in the message where the text should go.', lkSoort: 'Type', lkNotify: 'Notify service', lkTekst: 'Text entity', lkMqtt: 'MQTT', lkDoel: 'Message board', lkTopic: 'MQTT topic', lkPayload: 'Message (empty = text only)', lkWat: 'What to show', titel: 'Title (readable)',
    aanActies: 'Also run on alarm (e.g. Loxone, script)', uitActies: 'Run when switching off', timerHelper: 'Timer helper (optional)', timerUitleg: 'Choose your own timer (e.g. timer.p2000_licht_uit) if you show it on a dashboard or cancel it with a script. Empty = V-P2000 keeps time itself.', geenTimer: 'none (V-P2000 itself)', sjabloon: 'Own template', sjabloonUitleg: 'Jinja template as in an automation. Available: melding_origineel (raw text), titel, melding (all data).', pauze: 'Pause between announcements', 
    spraakTekst: 'Like a dispatch centre (V-P2000)', vnamen: 'Own vehicle names', vnamenOpslaan: 'Save', vnamenOk: 'Vehicle names saved', koppel: '🔗 Link with the V-P2000 app', koppelUitleg: 'Blocks and vehicle names are then in the app and in HA, and a change on one side arrives on the other automatically (within half a minute). Actions (lights, announcements, TV …) stay in HA only; sound and vibration in the app only. Create a code: app or p2000.v-service.nl → Settings → Other devices and Home Assistant → Create code.', koppelCode: 'Link code from the app', koppelHouden: 'Which blocks to keep?', koppelApp: 'the app\'s', koppelHa: 'Home Assistant\'s', koppelKnop: 'Link', koppelAan: 'Linked with the app', koppelLaatst: 'last updated', ontkoppel: 'Unlink', ontkoppelVraag: 'Unlink? Blocks stay in HA and in the app, but are no longer kept in sync.', koppelOk: 'Linked ✓', vnamenUitleg: 'One per line: number = name, e.g. 20-7134 = Fire engine Dongen. Always write the number as xx-xxxx; in the alert it is also recognised without the dash. The name is read where the number is; shared with the app.', vnamenFout: 'These lines are not valid (use xx-xxxx = name): ', ookSchakelaars: 'also show switches and helpers', 
    tv: '📺 Alert on the TV', tvUitleg: 'Shows the alert, a map and the driving route from your home on the TV (via Cast: Chromecast, Google TV, many LG/Sony TVs, Fire TV with Cast). Press Back on the remote to continue watching. Optionally V-P2000 turns the TV on and back or off afterwards.', tvSchermen: 'Cast devices', tvStroom: 'TV on/off via (optional)', geenStroom: 'do not switch on/off', tvMinuten: 'Remove after', tvNa: 'Then', tvNaStop: 'back to what it was doing', tvNaUit: 'TV off', tvKlaar: 'Set up TV screen in HA', tvKlaarUitleg: 'One-off: creates a hidden dashboard that V-P2000 shows on the TV.', tvKlaarOk: 'TV screen is ready', minNooit: 'never (stays)', 
    kiesGebied: 'Enter an address or tap the map', leegFout: 'Choose codes or an area (or both)', punt: 'chosen point', rond: 'around',
    kopieer: '📋 Copy', gekopieerd: 'Copied ✓', koppelBeide: 'both (merge)', inlogKnop: '🔑 Sign in with your V-P2000 account', inlogUitleg: 'Opens p2000.v-service.nl. Sign in there with the same account as in the app (Google works too) and confirm the code. HA then links by itself.', ofCode: 'Or with a link code from the app:', wacht: 'Waiting for confirmation on p2000.v-service.nl', wachtCode: 'Check that you see this code there:', openPagina: 'Open page', verlopen: 'Not confirmed in time. Please try again.', perKant: 'On/off per block is set in HA itself (separate from the app): HA can go off for everything and your phone only for your station.',
    sdr: '📡 Own SDR receiver', sdrUitleg: 'Have an SDR stick with an antenna? Then you receive P2000 yourself and help the network: alerts arrive faster. After signing up you get a key for the receiver software (Docker or Raspberry Pi, see the guide). Your receiver starts on trial; the admin switches it on afterwards.', sdrNaam: 'Name (e.g. Attic)', sdrPlaats: 'Place', sdrAanmelden: 'Sign up', sdrSleutel: 'Key for your receiver (shown only once, keep it safe):', sdr_aangevraagd: 'trial, awaiting approval', sdr_actief: 'active ✓', sdr_geweigerd: 'not approved', sdrProef: 'trial alerts', sdrBevestigd: 'confirmed', sdrWeg: 'Remove', sdrHandleiding: 'Receiver guide', sdrWegVraag: 'Remove this receiver? Its key will stop working.',
  },
  de: {
    live: 'Live', tip: 'Du nutzt V-P2000 nun eine Weile. Wie findest du es? Ein Stern auf GitHub hilft anderen, es zu finden.', tipSter: '⭐ Stern geben', tipMist: '💬 Etwas fehlt', kaart: 'Karte', blokken: 'Blöcke', alleenMijn: 'Nur meine Blöcke', zoek: 'Ort oder Text suchen', leeg: 'Keine Meldungen.',
    Brandweer: 'Feuerwehr', Ambulance: 'Rettungsdienst', Politie: 'Polizei', Lifeliner: 'Lifeliner', KNRM: 'Seenotrettung', Overig: 'Sonstige',
    terug: 'Zurückblicken', helis: 'Hubschrauber', nu: 'jetzt', min: 'Min.', eenheden: 'Einheiten',
    bron_server: 'Live über den V-P2000-Server', bron_ad: 'Über AlarmeringDroid (Rückfall)', bron_geen: 'Keine Verbindung',
    blokkenUitleg: 'Ein Block ist eine Quelle, der du folgen willst: Pager-Codes deiner Wache, ein Gebiet um eine Adresse, oder beides. Pro Block wählst du, was zu Hause passieren soll. Der oberste Block hat Vorrang.',
    geenBlokken: 'Noch keine Blöcke. Füge einen hinzu.', nieuw: '＋ Block hinzufügen', alleenLezen: 'Nur ein Administrator kann Blöcke ändern.',
    naam: 'Name', naamPh: 'z. B. Meine Wache', actief: 'Aktiv', caps: 'Pager-Codes', capsUitleg: 'Region, Dienst und Wache wählen, um alle Codes mit Beschreibung zu sehen. Oder suchen, oder einen Code selbst eingeben.',
    geenCaps: 'Noch keine Codes gewählt.', regio: 'Region…', dienst: 'Dienst…', post: 'Wache / Ort…', capzoek: '…oder suchen (Ort, Beschreibung, Nummer)', alles: 'Alles dieser Wache',
    hand: 'Pager-Code eingeben', toevoegen: 'Hinzufügen', niets: 'Nichts gefunden.',
    gebied: 'Gebiet', gebiedUitleg: 'Alle Meldungen im Gebiet. Zuerst eine Adresse eingeben, dann Kreis oder Rechteck und Größe wählen. Mit den Pfeilen verschiebst du die Mitte.',
    gebiedAan: 'Gebiet verwenden', adres: 'Adresse oder Ort', cirkel: 'Kreis', rechthoek: 'Rechteck', veelhoek: 'Gezeichnet', veelhoekHA: 'Die Punkte dieses Gebiets änderst du in der V-P2000-App oder auf p2000.v-service.nl (Punkte auf der Karte ziehen).', precies: 'Nur mit genauer Adresse (nicht schon auf der Ortsmitte)', straal: 'Radius', breedte: 'Breite (West-Ost)', hoogte: 'Höhe (Nord-Süd)',
    diensten: 'Nur diese Dienste (keiner = alle):', prio1: 'Nur Eilmeldungen (Prio 1 / A1)',
    doen: 'Was soll passieren?', doenUitleg: 'Schalte ein, was du willst. Alles Ausgeschaltete wird übersprungen. Für eigene Automationen wird immer das Event v_p2000_alarm ausgelöst.',
    lampen: '💡 Licht an', lampenUitleg: 'Diese Lampen oder Schalter gehen bei einem Alarm an. Farbe und Helligkeit nur bei Lampen, die das können.',
    kleur: 'Farbe', geen: 'Nicht ändern', rood: 'Rot', wit: 'Weiß', oranje: 'Orange', blauw: 'Blau', helderheid: 'Helligkeit', knipperen: 'Blinken (falls möglich)',
    uitNa: 'Automatisch wieder aus', uitNaUitleg: '0 = nicht automatisch aus. Der Timer startet bei einer neuen Meldung neu. Zu Hause? Der Dienst V-P2000: Licht anlassen stoppt ihn.',
    nietUit: 'nicht automatisch aus', minuten: 'Minuten', donker: 'Nur wenn es dunkel ist',
    omroep: '🔊 Durchsage auf Lautsprechern', omroepUitleg: 'Die Meldung wird auf den gewählten Lautsprechern vorgelesen (bei Sonos u. a. als Ansage: die Musik läuft danach weiter).',
    speakers: 'Lautsprecher', stem: 'Stimme (TTS)', volume: 'Lautstärke', volumeLaten: 'Lautstärke nicht ändern', tekst: 'Was vorlesen', leesbaar: 'Lesbarer Text', ruw: 'Roher P2000-Text', herhalen: 'Wiederholen',
    telefoon: '📱 Benachrichtigung aufs Handy', telefoonUitleg: 'Über die Home-Assistant-App. „Lautlos durchbrechen“: kritische Mitteilung auf dem iPhone, Alarmkanal auf Android.',
    toestellen: 'Handys', kritiek: 'Lautlos durchbrechen',
    script: '▶ Skript oder Szene starten', scriptUitleg: 'Für alles Weitere: ein Skript bekommt die Meldung als Variable „melding“.',
    voorwaarde: '🏠 Nur wenn jemand zu Hause ist', voorwaardeUitleg: 'Die Aktionen oben laufen nur, wenn eine dieser Personen zu Hause ist. Das Event wird immer ausgelöst.',
    personen: 'Personen', zoekEnt: 'Suchen…', gekozen: 'gewählt',
    test: '▶ Diesen Block testen', testUitleg: 'Führt die Aktionen oben jetzt einmal mit einer Testmeldung aus (auch wenn es hell ist oder niemand zu Hause ist).',
    weg: 'Löschen', annuleren: 'Abbrechen', opslaan: 'Speichern', opgeslagen: 'Gespeichert', mislukt: 'Fehlgeschlagen', wegVraag: 'Block löschen?',
    perLamp: 'Pro Lampe: blinken (Signalisierung) oder einfach an (Arbeitslicht), jeweils mit eigener Farbe und Helligkeit.', knipper: 'Blinken', vastAan: 'An', knipperSec: 'Blinken für', naKnipperen: 'Nach dem Blinken', blijftAan: 'bleibt an', gaatUit: 'geht aus', seconden: 'Sekunden', lichtkrant: '🔤 Laufschrift', lichtkrantUitleg: 'Zeigt den Titel der Meldung auf einer Laufschrift oder einem Display. Wähle, wie sie in Home Assistant eingebunden ist: als Benachrichtigungsdienst (z. B. Awtrix, notify.xxx), als Text-Entität (text./input_text.) oder per MQTT. Bei MQTT setzt du {tekst} in die Nachricht, wo der Text stehen soll.', lkSoort: 'Art', lkNotify: 'Benachrichtigungsdienst', lkTekst: 'Text-Entität', lkMqtt: 'MQTT', lkDoel: 'Laufschrift', lkTopic: 'MQTT-Topic', lkPayload: 'Nachricht (leer = nur Text)', lkWat: 'Was anzeigen', titel: 'Titel (lesbar)',
    aanActies: 'Bei Alarm auch ausführen (z. B. Loxone, Skript)', uitActies: 'Beim Ausschalten ausführen', timerHelper: 'Timer-Helfer (optional)', timerUitleg: 'Wähle deinen eigenen Timer (z. B. timer.p2000_licht_uit), wenn du ihn im Dashboard zeigst oder per Skript abbrichst. Leer = V-P2000 zählt selbst.', geenTimer: 'keiner (V-P2000 selbst)', sjabloon: 'Eigene Vorlage', sjabloonUitleg: 'Jinja-Vorlage wie in einer Automation. Verfügbar: melding_origineel (Rohtext), titel, melding (alle Daten).', pauze: 'Pause zwischen Durchsagen', 
    spraakTekst: 'Wie eine Leitstelle (V-P2000)', vnamen: 'Eigene Fahrzeugnamen', vnamenOpslaan: 'Speichern', vnamenOk: 'Fahrzeugnamen gespeichert', koppel: '🔗 Mit der V-P2000-App verbinden', koppelUitleg: 'Blöcke und Fahrzeugnamen sind dann in der App und in HA, und eine Änderung auf einer Seite kommt automatisch auf der anderen an (innerhalb einer halben Minute). Aktionen (Lampen, Durchsage, TV …) bleiben nur in HA; Ton und Vibration nur in der App. Code erstellen: App oder p2000.v-service.nl → Einstellungen → Andere Geräte und Home Assistant → Code erstellen.', koppelCode: 'Kopplungscode aus der App', koppelHouden: 'Welche Blöcke behalten?', koppelApp: 'die der App', koppelHa: 'die von Home Assistant', koppelKnop: 'Verbinden', koppelAan: 'Mit der App verbunden', koppelLaatst: 'zuletzt aktualisiert', ontkoppel: 'Trennen', ontkoppelVraag: 'Trennen? Die Blöcke bleiben in HA und in der App, werden aber nicht mehr abgeglichen.', koppelOk: 'Verbunden ✓', vnamenUitleg: 'Eine pro Zeile: Nummer = Name, z. B. 20-7134 = Löschfahrzeug Dongen. Nummer immer als xx-xxxx; in der Meldung wird sie auch ohne Bindestrich erkannt. Der Name wird an der Stelle der Nummer vorgelesen; mit der App geteilt.', vnamenFout: 'Diese Zeilen stimmen nicht (xx-xxxx = Name verwenden): ', ookSchakelaars: 'auch Schalter und Helfer anzeigen', 
    tv: '📺 Meldung auf dem TV', tvUitleg: 'Zeigt die Meldung, eine Karte und die Route von zu Hause auf dem TV (per Cast: Chromecast, Google TV, viele LG/Sony-TVs, Fire TV mit Cast). Mit Zurück auf der Fernbedienung schaust du weiter. Optional schaltet V-P2000 den TV ein und danach zurück oder aus.', tvSchermen: 'Cast-Geräte', tvStroom: 'TV an/aus über (optional)', geenStroom: 'nicht ein-/ausschalten', tvMinuten: 'Entfernen nach', tvNa: 'Danach', tvNaStop: 'zurück zum vorherigen', tvNaUit: 'TV aus', tvKlaar: 'TV-Bildschirm in HA einrichten', tvKlaarUitleg: 'Einmalig: legt ein verstecktes Dashboard an, das V-P2000 auf dem TV zeigt.', tvKlaarOk: 'TV-Bildschirm ist bereit', minNooit: 'nie (bleibt)', 
    kiesGebied: 'Adresse eingeben oder auf die Karte tippen', leegFout: 'Codes oder ein Gebiet wählen (oder beides)', punt: 'gewählter Punkt', rond: 'um',
    kopieer: '📋 Kopieren', gekopieerd: 'Kopiert ✓', koppelBeide: 'beide (zusammenführen)', inlogKnop: '🔑 Mit deinem V-P2000-Konto anmelden', inlogUitleg: 'Öffnet p2000.v-service.nl. Melde dich dort mit demselben Konto wie in der App an (auch mit Google) und bestätige den Code. HA koppelt danach von selbst.', ofCode: 'Oder mit einem Kopplungscode aus der App:', wacht: 'Warte auf Bestätigung auf p2000.v-service.nl', wachtCode: 'Prüfe, ob du dort diesen Code siehst:', openPagina: 'Seite öffnen', verlopen: 'Nicht rechtzeitig bestätigt. Bitte erneut versuchen.', perKant: 'Ein/aus pro Block stellst du in HA selbst ein (getrennt von der App): So kann HA bei allem auslösen und dein Handy nur bei deiner Wache.',
    sdr: '📡 Eigener SDR-Empfänger', sdrUitleg: 'Hast du einen SDR-Stick mit Antenne? Dann empfängst du P2000 selbst und hilfst dem Netzwerk: Meldungen kommen schneller an. Nach der Anmeldung bekommst du einen Schlüssel für die Empfänger-Software (Docker oder Raspberry Pi, siehe Anleitung). Dein Empfänger läuft zuerst zur Probe; der Admin schaltet ihn danach frei.', sdrNaam: 'Name (z. B. Dachboden)', sdrPlaats: 'Ort', sdrAanmelden: 'Anmelden', sdrSleutel: 'Schlüssel für deinen Empfänger (wird nur einmal angezeigt, gut aufbewahren):', sdr_aangevraagd: 'Probe, wartet auf Freigabe', sdr_actief: 'aktiv ✓', sdr_geweigerd: 'nicht freigegeben', sdrProef: 'Probemeldungen', sdrBevestigd: 'bestätigt', sdrWeg: 'Entfernen', sdrHandleiding: 'Anleitung Empfänger', sdrWegVraag: 'Diesen Empfänger entfernen? Der Schlüssel funktioniert danach nicht mehr.',
  }
};

// "20-7134 = Naam" per regel → [{nummer, naam}]; foute regels komen in leesNamen.fout
const leesNamen = tekst => {
  const uit = [], fout = [];
  for (const r of String(tekst || '').split('\n').map(x => x.trim()).filter(Boolean)) {
    const m = r.match(/^(\d{2})-?(\d{4})\s*[=:]\s*(.{1,60})$/);
    if (m) uit.push({ nummer: `${m[1]}-${m[2]}`, naam: m[3].trim() }); else fout.push(r);
  }
  leesNamen.fout = fout;
  return uit.slice(0, 100);
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const R = 6371000, RAD = Math.PI / 180;
const dLat = m => (m / R) / RAD, dLon = (m, lat) => (m / R) / RAD / Math.cos(lat * RAD);
function afstand(lat1, lon1, lat2, lon2) {
  const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function inVeelhoek(pts, x, y) {
  if (!Array.isArray(pts) || pts.length < 3) return false;
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
function gebiedVorm(b) {
  if (b.vorm === 'veelhoek' && Array.isArray(b.punten) && b.punten.length >= 3) return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...b.punten, b.punten[0]]] } };
  if (b.vorm === 'rechthoek') {
    const h = dLat(b.hoogte_m / 2), w = dLon(b.breedte_m / 2, b.lat);
    return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[b.lon - w, b.lat - h], [b.lon + w, b.lat - h], [b.lon + w, b.lat + h], [b.lon - w, b.lat + h], [b.lon - w, b.lat - h]]] } };
  }
  const pts = [];
  for (let i = 0; i <= 64; i++) { const a = (i / 64) * 2 * Math.PI; pts.push([b.lon + dLon(b.straal_m, b.lat) * Math.sin(a), b.lat + dLat(b.straal_m) * Math.cos(a)]); }
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } };
}
const soortVan = m => (SOORTEN.includes(m.soort) ? m.soort : 'Overig');
function pastInBlokken(m, blokken) {
  const p1 = /^(A0|A1|P1)$/.test(m.prio);
  for (const b of blokken) {
    if (!b.actief || (b.alleen_prio1 && !p1)) continue;
    if (b.capcodes?.length && m.capcodes.some(c => b.capcodes.includes(c.code))) return b;
    if (b.lat != null && m.lat != null && (!b.disciplines?.length || b.disciplines.includes(soortVan(m))) && (!b.gebied_precies || m.geo !== 'plaats')) {
      const ok = b.vorm === 'veelhoek' ? inVeelhoek(b.punten, m.lon, m.lat) : b.vorm === 'rechthoek'
        ? afstand(b.lat, b.lon, m.lat, b.lon) <= b.hoogte_m / 2 && afstand(m.lat, b.lon, m.lat, m.lon) <= b.breedte_m / 2
        : afstand(b.lat, b.lon, m.lat, m.lon) <= b.straal_m;
      if (ok) return b;
    }
  }
  return null;
}
function laadScript(src) {
  return new Promise((ok, fout) => {
    if (window.maplibregl) return ok();
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fout; document.head.append(s);
  });
}
function laadCss(href) {
  if ([...document.styleSheets].some(s => s.href === href)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l);
}

class VP2000Panel extends HTMLElement {
  constructor() {
    super();
    this.tab = 'live'; this.meldingen = new Map(); this.blokken = []; this.cfg = null;
    this.filter = { soorten: new Set(SOORTEN), alleenMijn: false, zoek: '' };
    try { const f = JSON.parse(localStorage.getItem('vp2k.ha.filter')); if (f) Object.assign(this.filter, { soorten: new Set(f.soorten), alleenMijn: !!f.alleenMijn, zoek: f.zoek || '' }); } catch { /* standaard */ }
    this.venster = +(localStorage.getItem('vp2k.ha.venster') || 1);
  }
  set hass(h) {
    const eerst = !this._hass;
    this._hass = h;
    if (eerst) this.start();
  }
  get hass() { return this._hass; }
  set narrow(_) { /* niet nodig */ }
  set panel(_) { /* niet nodig */ }
  t(k) { const taal = (this._hass?.language || 'nl').slice(0, 2); return (T[taal] || T.nl)[k] ?? T.nl[k] ?? k; }
  ws(type, extra = {}) { return this._hass.callWS({ type, ...extra }); }

  async start() {
    laadCss(BASIS + 'maplibre-gl.css'); laadCss(BASIS + 'v-p2000.css');
    document.body.style.margin = '0';
    this.innerHTML = `
      <header class="kop">
        <button class="kopknop" id="btnMenu" title="Menu" aria-label="Menu">☰</button>
        <button class="kopknop" id="btnHome" title="Home" aria-label="Home">🏠</button>
        <img class="logo" src="${BASIS}icon.png" alt="" width="28" height="28"><div class="merk">V-P2000</div>
        <nav class="tabs">${['live', 'kaart', 'blokken'].map(x => `<a href="#" data-tab="${x}">${esc(this.t(x))}</a>`).join('')}</nav>
        <span class="stip" id="stip"></span>
      </header>
      <div class="balk filterbalk" id="filterbalk">
        <div class="rij wrap"><label class="schakel"><input type="checkbox" id="alleenMijn"> ${esc(this.t('alleenMijn'))}</label>
          <input type="search" id="zoek" placeholder="${esc(this.t('zoek'))}"></div>
        <div class="vinklijst" id="soorten"></div>
      </div>
      <main>
        <section class="tab" id="tab-live"><div class="kaartje" id="tip" hidden style="margin:10px 12px"><p style="margin:0 0 8px">${esc(this.t('tip'))}</p><div class="rij wrap"><a class="knop hoofd" data-tip href="https://github.com/BigDaddy-NL/V-P2000" target="_blank" rel="noopener">${esc(this.t('tipSter'))}</a><a class="knop" data-tip href="https://github.com/BigDaddy-NL/V-P2000/issues/new" target="_blank" rel="noopener">${esc(this.t('tipMist'))}</a><button data-tip aria-label="✕">✕</button></div></div><div class="lijst" id="lijst"></div><p class="leeg" id="lijstLeeg" hidden>${esc(this.t('leeg'))}</p></section>
        <section class="tab" id="tab-kaart" hidden>
          <div class="balk"><label>${esc(this.t('terug'))} <select id="venster">${[[0.25, '15 min'], [1, '1 h'], [3, '3 h'], [12, '12 h'], [24, '24 h'], [72, '3 d'], [168, '7 d']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
            <label class="schakel"><input type="checkbox" id="helis" checked> 🚁 ${esc(this.t('helis'))}</label></div>
          <div class="kaart" id="kaart"></div>
        </section>
        <section class="tab" id="tab-blokken" hidden style="padding:12px;max-width:820px;margin:0 auto;width:100%;overflow-y:auto">
          <div class="kaartje"><h3>${esc(this.t('blokken'))} <button class="i" data-i="u-blok">i</button></h3>
            <p class="uitleg" id="u-blok">${esc(this.t('blokkenUitleg'))}</p>
            <div class="blokken" id="blokken"></div>
            <button class="hoofd groot" id="btnNieuw">${esc(this.t('nieuw'))}</button>
            <p class="zacht klein" id="alleenLezen" hidden>${esc(this.t('alleenLezen'))}</p>
          </div>
          <div class="kaartje" id="namenKaart"><h3>🗣️ ${esc(this.t('vnamen'))} <button class="i" data-i="u-vn">i</button></h3>
            <p class="uitleg" id="u-vn">${esc(this.t('vnamenUitleg'))}</p>
            <textarea id="vNamen" rows="3" spellcheck="false" placeholder="20-7134 = Tankautospuit" style="width:100%;box-sizing:border-box;font:13px/1.4 monospace;background:#0b1118;color:#e6edf3;border:1px solid #2a3848;border-radius:8px;padding:6px"></textarea>
            <button id="btnNamen">${esc(this.t('vnamenOpslaan'))}</button>
          </div>
          <div class="kaartje" id="koppelKaart"><h3>${esc(this.t('koppel'))} <button class="i" data-i="u-kp">i</button></h3>
            <p class="uitleg" id="u-kp">${esc(this.t('koppelUitleg'))} ${esc(this.t('perKant'))}</p>
            <div id="koppelInhoud"></div>
          </div>
          <div class="kaartje" id="sdrKaart" hidden><h3>${esc(this.t('sdr'))} <button class="i" data-i="u-sdr">i</button></h3>
            <p class="uitleg" id="u-sdr">${esc(this.t('sdrUitleg'))}</p>
            <div id="sdrLijst"></div>
            <div class="rij wrap"><input id="sdrNaam" maxlength="60" placeholder="${esc(this.t('sdrNaam'))}"><input id="sdrPlaats" maxlength="80" placeholder="${esc(this.t('sdrPlaats'))}"><button id="btnSdr">${esc(this.t('sdrAanmelden'))}</button></div>
            <div id="sdrSleutel" hidden><p class="zacht">${esc(this.t('sdrSleutel'))}</p><div class="sleutel" id="sdrSleutelTekst"></div><button data-kopieer="#sdrSleutelTekst">${esc(this.t('kopieer'))}</button></div>
            <p class="klein"><a href="https://p2000.v-service.nl/sdr" rel="noopener" target="_blank">${esc(this.t('sdrHandleiding'))}</a></p>
          </div>
          <p class="zacht klein" id="bronTekst"></p>
        </section>
      </main>
      <dialog class="dialoog" id="dlg"></dialog>
      <div class="toast" id="toast" hidden></div>`;
    this.style.cssText = 'display:flex;flex-direction:column;height:100vh;background:#0f1720;color:#e6edf3';
    // het paneel draait in een iframe: menu en navigatie via Home Assistant zelf
    this.querySelector('#btnMenu').onclick = () => {
      const el = window.frameElement || this;
      const E = window.frameElement ? window.parent.Event : Event; // event uit het venster van HA zelf
      el.dispatchEvent(new E('hass-toggle-menu', { bubbles: true, composed: true }));
    };
    this.querySelector('#btnHome').onclick = () => {
      try { window.parent.history.pushState(null, '', '/'); window.parent.dispatchEvent(new CustomEvent('location-changed')); }
      catch { window.top.location.href = '/'; }
    };
    this.addEventListener('click', e => {
      const i = e.target.closest('.i'); if (i) { e.preventDefault(); this.querySelector('#' + i.dataset.i)?.classList.toggle('open'); }
      const tb = e.target.closest('[data-tab]'); if (tb) { e.preventDefault(); this.zetTab(tb.dataset.tab); }
      const kp = e.target.closest('[data-kopieer]');
      if (kp) { e.preventDefault(); kopieer(this.querySelector(kp.dataset.kopieer)?.textContent.trim() || '').then(ok => this.toast(ok ? this.t('gekopieerd') : this.t('mislukt'))); }
    });
    this.tekenFilter();
    await this.laadConfig();
    try { (await this.ws('v_p2000/meldingen', { uren: 6, limit: 500 })).meldingen.forEach(m => this.meldingen.set(m.id, m)); } catch { /* volgt via stroom */ }
    this.tekenLijst();
    this._hass.connection.subscribeMessage(m => this.nieuw(m), { type: 'v_p2000/abonneer' }).then(u => { this.stopStroom = u; });
    setInterval(() => this.tekenLijst(), 60000);
    this.zetTab(location.hash.slice(1) || 'live');
  }
  disconnectedCallback() { this.stopStroom?.(); }

  // één keer, na twee weken gebruik (met een blok): vragen wat iemand ervan vindt. Elke knop, ook het kruisje, haalt hem voorgoed weg.
  toonTip() {
    try {
      const nu = Date.now(), sinds = +(localStorage.getItem('vp2k.sinds') || 0), el = this.querySelector('#tip');
      if (!sinds) localStorage.setItem('vp2k.sinds', nu);
      el.hidden = !sinds || nu - sinds < 14 * 864e5 || !this.blokken.length || !!localStorage.getItem('vp2k.tipKlaar');
      el.querySelectorAll('[data-tip]').forEach(b => { b.onclick = () => { localStorage.setItem('vp2k.tipKlaar', '1'); el.hidden = true; }; });
    } catch { /* geen opslag: dan niet vragen */ }
  }

  async laadConfig() {
    this.cfg = await this.ws('v_p2000/config');
    this.blokken = this.cfg.blokken;
    this.toonTip();
    const stip = this.querySelector('#stip');
    stip.className = 'stip ' + (this.cfg.bron ? 'ok' : 'fout');
    stip.title = this.t(this.cfg.bron === 'server' ? 'bron_server' : this.cfg.bron ? 'bron_ad' : 'bron_geen');
    this.querySelector('#bronTekst').textContent = stip.title + ' · ' + this.cfg.server;
    this.tekenBlokken(); this.tekenSync(); this.tekenSdr();
  }

  // eigen SDR-ontvanger: aanmelden en status (het HA-apparaat op de server is de eigenaar)
  async tekenSdr() {
    const $ = s => this.querySelector(s);
    $('#sdrKaart').hidden = !this.cfg?.admin;
    if (!this.cfg?.admin) return;
    const l = (await this.ws('v_p2000/sdr').catch(() => ({ ontvangers: [] }))).ontvangers;
    $('#sdrLijst').innerHTML = l.map(o => `<div class="blok"><div class="bmid"><div class="bnaam">${esc(o.naam)}${o.plaats ? ' · ' + esc(o.plaats) : ''}</div>
      <div class="binfo">${esc(this.t('sdr_' + o.status))}${o.status === 'aangevraagd' ? ` · ${o.proef} ${esc(this.t('sdrProef'))}, ${o.bevestigd} ${esc(this.t('sdrBevestigd'))}` : ''}</div></div>
      <button data-sdrweg="${esc(o.id)}">${esc(this.t('sdrWeg'))}</button></div>`).join('');
    $('#sdrLijst').onclick = async e => {
      const id = e.target.dataset.sdrweg;
      if (id && confirm(this.t('sdrWegVraag'))) { await this.ws('v_p2000/sdr_weg', { sdr: id }).catch(() => {}); this.tekenSdr(); }
    };
    $('#btnSdr').onclick = async () => {
      const naam = $('#sdrNaam').value.trim();
      if (naam.length < 2) return $('#sdrNaam').focus();
      try {
        const j = await this.ws('v_p2000/sdr_aanmelden', { naam, plaats: $('#sdrPlaats').value.trim() });
        $('#sdrSleutel').hidden = false; $('#sdrSleutelTekst').textContent = j.sleutel;
        $('#sdrNaam').value = ''; $('#sdrPlaats').value = '';
        this.tekenSdr();
      } catch (e) { this.toast(this.t('mislukt') + ': ' + (e.message || '')); }
    };
  }

  // na koppelen herlaadt de integratie: config een paar keer opnieuw proberen
  async herlaad(poging = 0) {
    await new Promise(k => setTimeout(k, 1500));
    try { await this.laadConfig(); } catch { if (poging < 6) this.herlaad(poging + 1); }
  }

  tekenSync() {
    const $ = s => this.querySelector(s), admin = this.cfg?.admin, k = this.cfg?.koppeling || {};
    const vn = $('#vNamen');
    if (document.activeElement !== vn) vn.value = (this.cfg.voertuignamen || []).map(v => `${v.nummer} = ${v.naam}`).join('\n');
    vn.disabled = $('#btnNamen').hidden = !admin;
    $('#btnNamen').onclick = async () => {
      const namen = leesNamen(vn.value);
      if (leesNamen.fout.length) return this.toast(this.t('vnamenFout') + leesNamen.fout.join(', '));
      try {
        const r = await this.ws('v_p2000/blokken_opslaan', { blokken: this.blokken, voertuignamen: namen });
        this.blokken = r.blokken; this.cfg.voertuignamen = r.voertuignamen;
        this.toast(r.waarschuwing || this.t('vnamenOk'));
      } catch (e) { this.toast(this.t('mislukt') + ': ' + (e.message || '')); }
      this.tekenSync();
    };
    const el = $('#koppelInhoud');
    if (k.gekoppeld) {
      el.innerHTML = `<p>✅ ${esc(this.t('koppelAan'))}${k.laatst ? ` · <span class="zacht">${esc(this.t('koppelLaatst'))} ${esc(new Date(k.laatst).toLocaleTimeString())}</span>` : ''}</p>
        ${k.fout ? `<p class="zacht">⚠️ ${esc(k.fout)}</p>` : ''}${admin ? `<button id="btnOntkoppel">${esc(this.t('ontkoppel'))}</button>` : ''}`;
      if (admin) el.querySelector('#btnOntkoppel').onclick = async () => {
        if (!confirm(this.t('ontkoppelVraag'))) return;
        this.cfg.koppeling = await this.ws('v_p2000/ontkoppel'); this.tekenSync();
      };
    } else if (admin && k.wacht) {
      // inloggen via de site: wachten tot de gebruiker daar bevestigt (HA kijkt zelf elke 3 s)
      const mm = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      el.innerHTML = `<p>⏳ ${esc(this.t('wacht'))} <span class="zacht">(${mm(k.wacht.seconden)})</span></p>
        <p class="zacht">${esc(this.t('wachtCode'))} <b class="code" id="wachtCode">${esc(k.wacht.code)}</b> <button data-kopieer="#wachtCode">${esc(this.t('kopieer'))}</button></p>
        <div class="rij wrap"><a class="knop hoofd" href="${esc(k.wacht.url)}" target="_blank" rel="noopener">${esc(this.t('openPagina'))} ↗</a>
        <button id="btnAnnuleer">${esc(this.t('annuleren'))}</button></div>`;
      el.querySelector('#btnAnnuleer').onclick = async () => { this.cfg.koppeling = await this.ws('v_p2000/koppel_annuleer'); this.tekenSync(); };
      clearTimeout(this._wachtTimer);
      this._wachtTimer = setTimeout(async () => {
        const st = await this.ws('v_p2000/koppel_status').catch(() => null);
        if (!st) return this.tekenSync(); // HA herlaadt de integratie even: straks opnieuw kijken
        this.cfg.koppeling = st;
        if (st.gekoppeld) { this.toast(this.t('koppelOk')); this.herlaad(); }
        else if (!st.wacht) this.toast(this.t('verlopen'));
        this.tekenSync();
      }, 3000);
    } else if (admin) {
      el.innerHTML = `<label>${esc(this.t('koppelHouden'))} <select id="kHouden"><option value="beide">${esc(this.t('koppelBeide'))}</option><option value="app">${esc(this.t('koppelApp'))}</option><option value="ha">${esc(this.t('koppelHa'))}</option></select></label>
        <div class="rij wrap" style="margin-top:8px"><button class="hoofd" id="btnInlog">${esc(this.t('inlogKnop'))}</button></div>
        <p class="zacht klein">${esc(this.t('inlogUitleg'))}</p>
        <p class="zacht klein" style="margin-top:10px">${esc(this.t('ofCode'))}</p>
        <div class="rij wrap"><input id="kCode" maxlength="20" placeholder="ABCD-EFGH" autocomplete="off" style="text-transform:uppercase;width:9em" aria-label="${esc(this.t('koppelCode'))}">
        <button id="btnKoppel">${esc(this.t('koppelKnop'))}</button></div>`;
      const houden = () => el.querySelector('#kHouden').value;
      el.querySelector('#btnInlog').onclick = async () => {
        try {
          const j = await this.ws('v_p2000/koppel_verzoek', { houden: houden() });
          window.open(j.url, '_blank', 'noopener'); // kan geblokkeerd worden: de knop "Pagina openen" blijft staan
          this.cfg.koppeling = await this.ws('v_p2000/koppel_status');
          this.tekenSync();
        } catch (e) { this.toast(this.t('mislukt') + ': ' + (e.message || '')); }
      };
      el.querySelector('#btnKoppel').onclick = async () => {
        const code = el.querySelector('#kCode').value.trim();
        if (!code) return;
        try {
          this.cfg.koppeling = await this.ws('v_p2000/koppel', { code, houden: houden() });
          this.toast(this.t('koppelOk'));
          this.tekenSync();
          this.herlaad(); // integratie herlaadt met de nieuwe blokken
        } catch (e) { this.toast(this.t('mislukt') + ': ' + (e.message || '')); }
      };
    } else el.innerHTML = '';
  }

  zetTab(tab) {
    this.tab = tab;
    if (tab === 'blokken' && this.cfg && !this.querySelector('#dlg').open) this.laadConfig().catch(() => {}); // wijzigingen uit de app tonen
    for (const x of ['live', 'kaart', 'blokken']) {
      this.querySelector('#tab-' + x).hidden = x !== tab;
      this.querySelector(`[data-tab="${x}"]`).classList.toggle('actief', x === tab);
    }
    this.querySelector('#filterbalk').hidden = tab === 'blokken';
    history.replaceState(null, '', '#' + tab);
    if (tab === 'kaart') this.initKaart();
  }

  // ---------- filter + lijst ----------
  tekenFilter() {
    const f = this.filter;
    this.querySelector('#alleenMijn').checked = f.alleenMijn;
    this.querySelector('#zoek').value = f.zoek;
    const el = this.querySelector('#soorten');
    el.innerHTML = SOORTEN.map(s => `<label class="vink${f.soorten.has(s) ? ' aan' : ''}"><input type="checkbox" value="${s}" ${f.soorten.has(s) ? 'checked' : ''}> ${ICOON[s]} ${esc(this.t(s))}</label>`).join('');
    const bewaar = () => { localStorage.setItem('vp2k.ha.filter', JSON.stringify({ soorten: [...f.soorten], alleenMijn: f.alleenMijn, zoek: f.zoek })); this.tekenLijst(); this.tekenKaart(true); };
    el.onchange = e => { if (e.target.checked) f.soorten.add(e.target.value); else f.soorten.delete(e.target.value); e.target.closest('.vink').classList.toggle('aan', e.target.checked); bewaar(); };
    this.querySelector('#alleenMijn').onchange = e => { f.alleenMijn = e.target.checked; bewaar(); };
    let tm; this.querySelector('#zoek').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { f.zoek = e.target.value; bewaar(); }, 200); };
  }
  past(m) {
    const f = this.filter;
    if (!f.soorten.has(soortVan(m))) return false;
    if (f.alleenMijn && !pastInBlokken(m, this.blokken)) return false;
    const q = f.zoek.trim().toLowerCase();
    return !q || `${m.tekst} ${m.leesbaar} ${m.plaats}`.toLowerCase().includes(q);
  }
  tijd(iso) {
    const s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return this.t('nu');
    if (s < 3600) return Math.floor(s / 60) + ' ' + this.t('min');
    return new Date(iso).toLocaleTimeString(this._hass.language || 'nl', { hour: '2-digit', minute: '2-digit' });
  }
  kaartje(m) {
    const mijn = this.blokken.length ? pastInBlokken(m, this.blokken) : null;
    const prio = /^(A0|A1|P1)$/.test(m.prio) ? 'p1' : /^(A2|P2)$/.test(m.prio) ? 'p2' : m.prio ? 'p3' : '';
    const titel = m.titel || m.leesbaar || m.tekst, n = m.capcodes.length;
    return `<article class="melding ${prio} d-${soortVan(m).toLowerCase()}${mijn ? ' mijn' : ''}"><div class="mkop"><span class="dicoon">${ICOON[soortVan(m)]}</span>${m.prio ? `<span class="prio">${esc(m.prio)}</span>` : ''}
      <span class="plaats">${esc(m.plaats || m.regio || '')}</span>${mijn ? `<span class="mijnlabel">● ${esc(mijn.naam)}</span>` : ''}<span class="tijd">${esc(this.tijd(m.ontvangen))}</span></div>
      <p class="mtekst">${esc(titel)}</p>${titel !== m.tekst ? `<p class="mruw">${esc(m.tekst)}</p>` : ''}
      ${n ? `<details class="mcaps"><summary>${m.voertuigen?.length ? `🚒 ${m.voertuigen.length} · ` : ''}${n} capcode${n === 1 ? '' : 's'}</summary>
        ${m.voertuigen?.length ? `<div class="voertuigen">${m.voertuigen.map(v => `<span class="chip">${esc(v)}</span>`).join('')}</div>` : ''}
        <ul>${m.capcodes.map(c => `<li><span class="cnr">${esc(c.code)}</span> ${c.omschrijving && c.omschrijving !== '???' ? esc(c.omschrijving) : '—'}${c.plaats ? ` <span class="zacht">· ${esc(c.plaats)}</span>` : ''}</li>`).join('')}</ul></details>` : ''}</article>`;
  }
  tekenLijst() {
    const l = [...this.meldingen.values()].sort((a, b) => b.id - a.id).filter(m => this.past(m)).slice(0, 300);
    this.querySelector('#lijst').innerHTML = l.map(m => this.kaartje(m)).join('');
    this.querySelector('#lijstLeeg').hidden = l.length > 0;
  }
  nieuw(m) {
    this.meldingen.set(m.id, m);
    this.tekenLijst();
    if (this.kaart && m.lat != null) this.tekenKaart();
  }

  // ---------- kaart ----------
  async initKaart() {
    if (this.kaart) { this.kaart.resize(); this.laadHelis(); return; }
    await laadScript(BASIS + 'maplibre-gl.js');
    this.querySelector('#venster').value = String(this.venster);
    this.kaart = new maplibregl.Map({ container: this.querySelector('#kaart'), style: KAARTSTIJL, center: [5.3, 52.1], zoom: 6.6, fadeDuration: 0, attributionControl: { compact: true } });
    this.kaart.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    if (window.isSecureContext) this.kaart.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'top-right');
    this.kaart.on('load', () => {
      const k = this.kaart;
      const pijl = kleur => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.translate(24, 24); g.fillStyle = kleur; g.strokeStyle = '#0f1720'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -18); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.stroke(); g.fill(); return g.getImageData(0, 0, 48, 48); };
      for (const [s, kl] of Object.entries({ Lifeliner: '#ffd60a', Politie: '#4c9aff', Defensie: '#7bd389', Helikopter: '#e6edf3' })) k.addImage('heli-' + s, pijl(kl));
      k.addSource('gebieden', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      k.addLayer({ id: 'gebieden', type: 'line', source: 'gebieden', paint: { 'line-color': '#e5484d', 'line-width': 1.5, 'line-dasharray': [2, 2] } });
      k.addSource('m', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      k.addLayer({ id: 'm', type: 'circle', source: 'm', paint: {
        'circle-color': ['match', ['get', 'd'], 'Brandweer', '#e5484d', 'Ambulance', '#f2c200', 'Politie', '#3b82f6', 'Lifeliner', '#a855f7', 'KNRM', '#ff8a1f', '#8a8a8a'],
        'circle-opacity': ['interpolate', ['linear'], ['get', 'l'], 0, 0.95, 1, 0.45],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 13, 10], 'circle-stroke-color': '#0f1720', 'circle-stroke-width': 1 } });
      k.addSource('h', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      k.addLayer({ id: 'h', type: 'symbol', source: 'h', layout: { 'icon-image': ['get', 'icoon'], 'icon-size': 0.55, 'icon-rotate': ['get', 'koers'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true,
        'text-field': ['get', 'label'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#e6edf3', 'text-halo-color': '#0f1720', 'text-halo-width': 1.5 } });
      k.on('click', 'm', e => {
        const m = this.meldingen.get(e.features[0].properties.id) || this.kaartMeldingen?.get(e.features[0].properties.id);
        if (m) new maplibregl.Popup({ maxWidth: '280px' }).setLngLat([m.lon, m.lat]).setHTML(`<b>${ICOON[soortVan(m)]} ${esc(m.prio)} ${esc(m.plaats)}</b><br>${esc(m.titel || m.leesbaar || m.tekst)}<br><span class="zacht">${esc(this.tijd(m.ontvangen))}</span>`).addTo(k);
      });
      this.laadKaart(true); this.laadHelis();
    });
    this.querySelector('#venster').onchange = e => { this.venster = +e.target.value; localStorage.setItem('vp2k.ha.venster', this.venster); this.laadKaart(true); };
    this.querySelector('#helis').onchange = () => this.laadHelis();
    setInterval(() => this.tekenKaart(), 30000);
  }
  async laadKaart(passend) {
    try { this.kaartMeldingen = new Map((await this.ws('v_p2000/meldingen', { uren: this.venster, limit: this.venster > 12 ? 5000 : 2000, metcoord: true })).meldingen.map(m => [m.id, m])); } catch { this.kaartMeldingen ??= new Map(); }
    this.tekenKaart(passend);
  }
  tekenKaart(passend = false) {
    const k = this.kaart; if (!k?.getSource('m')) return;
    for (const m of this.meldingen.values()) if (m.lat != null) this.kaartMeldingen?.set(m.id, m);
    const nu = Date.now(), venster = this.venster * 3600e3, f = [];
    for (const m of this.kaartMeldingen?.values() || []) {
      const tm = Date.parse(m.ontvangen);
      if (m.lat == null || nu - tm > venster || !this.past(m)) continue;
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [m.lon, m.lat] }, properties: { id: m.id, l: Math.min(1, (nu - tm) / venster), d: soortVan(m) } });
    }
    f.sort((a, b) => b.properties.l - a.properties.l);
    k.getSource('m').setData({ type: 'FeatureCollection', features: f });
    const geb = this.filter.alleenMijn ? this.blokken.filter(b => b.actief && b.lat != null).map(gebiedVorm) : [];
    k.getSource('gebieden').setData({ type: 'FeatureCollection', features: geb });
    if (passend) {
      const pts = f.map(x => x.geometry.coordinates).concat(geb.flatMap(g => g.geometry.coordinates[0]));
      const gefilterd = this.filter.alleenMijn || this.filter.zoek || this.filter.soorten.size < SOORTEN.length;
      if (!gefilterd || !pts.length) k.easeTo({ center: [5.3, 52.1], zoom: 6.6, duration: 400 });
      else { const b = pts.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [180, 90, -180, -90]); k.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 50, maxZoom: 13, duration: 400 }); }
    }
  }
  async laadHelis() {
    clearTimeout(this.heliTimer);
    const k = this.kaart; if (!k?.getSource('h')) return;
    if (!this.querySelector('#helis').checked || this.tab !== 'kaart') { k.getSource('h').setData({ type: 'FeatureCollection', features: [] }); return; }
    try {
      const d = await this.ws('v_p2000/helis');
      k.getSource('h').setData({ type: 'FeatureCollection', features: d.helis.map(h => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [h.lon, h.lat] }, properties: { icoon: 'heli-' + h.soort, label: h.roepnaam || h.registratie, koers: h.koers || 0 } })) });
    } catch { /* volgende keer */ }
    this.heliTimer = setTimeout(() => this.laadHelis(), 10000);
  }

  // ---------- blokken ----------
  tekenBlokken() {
    const admin = this.cfg?.admin;
    this.querySelector('#btnNieuw').hidden = !admin;
    this.querySelector('#alleenLezen').hidden = !!admin;
    this.querySelector('#btnNieuw').onclick = () => this.openBlok(-1);
    const el = this.querySelector('#blokken');
    if (!this.blokken.length) { el.innerHTML = `<p class="zacht">${esc(this.t('geenBlokken'))}</p>`; return; }
    el.innerHTML = this.blokken.map((b, i) => {
      const a = b.acties || {}, delen = [];
      if (b.capcodes?.length) delen.push(`${b.capcodes.length} capcode${b.capcodes.length > 1 ? 's' : ''}`);
      if (b.lat != null) delen.push(b.vorm === 'veelhoek' ? `⬠ ${this.t('veelhoek')} · ${b.adres || this.t('punt')}` : `${b.vorm === 'rechthoek' ? `${b.breedte_m / 1000} × ${b.hoogte_m / 1000} km` : `${b.straal_m / 1000} km`} ${this.t('rond')} ${b.adres || this.t('punt')}`);
      const ic = [a.lampen?.aan ? (Object.values(a.lampen.per || {}).some(p => p.knipperen) ? '🚨' : '💡') : '', a.lichtkrant?.aan ? '🔤' : '', a.tv?.aan ? '📺' : '', a.omroep?.aan ? '🔊' : '', a.telefoon?.aan ? '📱' : '', a.script?.aan ? '▶' : '', a.voorwaarde?.alleen_thuis ? '🏠' : ''].join(' ');
      return `<div class="blok${b.actief ? '' : ' uit'}" data-i="${i}">${admin ? `<div class="pijl"><button data-op="${i}" ${i ? '' : 'disabled'}>▲</button><button data-neer="${i}" ${i < this.blokken.length - 1 ? '' : 'disabled'}>▼</button></div>` : ''}
        <div class="bmid"><div class="bnaam">${esc(b.naam)}</div><div class="binfo">${esc(delen.join(' · '))}</div></div><div>${ic}</div></div>`;
    }).join('');
    el.onclick = async e => {
      const op = e.target.dataset.op, neer = e.target.dataset.neer;
      if (op !== undefined || neer !== undefined) {
        const i = +(op ?? neer), j = op !== undefined ? i - 1 : i + 1;
        [this.blokken[i], this.blokken[j]] = [this.blokken[j], this.blokken[i]];
        return this.bewaar();
      }
      const b = e.target.closest('.blok'); if (b && admin) this.openBlok(+b.dataset.i);
    };
  }
  async bewaar() {
    try { const r = await this.ws('v_p2000/blokken_opslaan', { blokken: this.blokken }); this.blokken = r.blokken; this.toast(r.waarschuwing || this.t('opgeslagen')); }
    catch (e) { this.toast(this.t('mislukt') + ': ' + (e.message || '')); await this.laadConfig(); }
    this.tekenBlokken(); this.tekenLijst();
  }
  toast(s) { const t = this.querySelector('#toast'); t.textContent = s; t.hidden = false; clearTimeout(this._tt); this._tt = setTimeout(() => { t.hidden = true; }, 3500); }

  // entiteitenkiezer: zoekveld + vinklijst van entiteiten uit de gekozen domeinen
  kiezer(id, domeinen, gekozen, extra = []) {
    const st = this._hass.states, reg = this._hass.entities || {}, ruimtes = this._hass.areas || {}, toestellen = this._hass.devices || {};
    const bruikbaar = e => {
      const r = reg[e];
      if (gekozen.includes(e)) return true; // wat al gekozen is altijd tonen
      if (r && (r.hidden || r.entity_category)) return false; // verborgen, instellingen of diagnose
      if (e.startsWith('media_player.') && !(Number(st[e].attributes.supported_features) & 512)) return false; // kan niets afspelen
      return true;
    };
    const ruimte = e => { const r = reg[e]; const a = r?.area_id || toestellen[r?.device_id]?.area_id; return a ? ruimtes[a]?.name || '' : ''; };
    const lijst = Object.keys(st).filter(e => domeinen.includes(e.split('.')[0]) && bruikbaar(e)).map(e => ({ id: e, naam: st[e].attributes.friendly_name || e, ruimte: ruimte(e) }))
      .concat(extra.map(e => ({ id: e, naam: e }))).sort((a, b) => a.naam.localeCompare(b.naam));
    return `<div class="kiezer" id="${id}"><input type="search" placeholder="${esc(this.t('zoekEnt'))}"><span class="zacht klein teller"></span>
      <div class="caplijst">${lijst.map(e => `<label data-z="${esc((e.naam + ' ' + e.id).toLowerCase())}"><input type="checkbox" value="${esc(e.id)}" ${gekozen.includes(e.id) ? 'checked' : ''}><span>${esc(e.naam)}<br><span class="zacht klein">${esc([e.ruimte, e.id].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div></div>`;
  }
  kiezerWaarde(id) { return [...this.querySelectorAll(`#${id} input[type=checkbox]:checked`)].map(x => x.value); }

  openBlok(i) {
    const t = k => esc(this.t(k));
    const b = structuredClone(i >= 0 ? this.blokken[i] : { naam: '', actief: true, capcodes: [], lat: null, lon: null, vorm: 'cirkel', straal_m: 2000, breedte_m: 4000, hoogte_m: 4000, adres: '', disciplines: [], alleen_prio1: false, acties: {} });
    b.straal_m ??= 2000; b.breedte_m ??= 4000; b.hoogte_m ??= 4000; b.vorm ||= 'cirkel';
    const a = b.acties = b.acties || {};
    const L = a.lampen ||= { aan: false, entities: [], kleur: 'geen', helderheid: 100, knipperen: false, uit_na_min: 120, alleen_donker: false };
    L.per ||= {}; L.knipper_sec ??= 30; L.na_knipperen ||= 'aan'; L.aan_acties ||= []; L.uit_acties ||= []; L.timer ||= '';
    // oude instelling (één kleur voor alle lampen) omzetten naar per lamp
    for (const e of L.entities) L.per[e] ||= { kleur: L.kleur || 'geen', helderheid: L.helderheid ?? 100, knipperen: !!L.knipperen };
    const LK = a.lichtkrant ||= { aan: false, soort: 'notify', doel: '', topic: '', payload: '', tekst: 'titel' };
    const O = a.omroep ||= { aan: false, speakers: [], tts: '', volume: 50, tekst: 'spraak', herhalen: 1 };
    O.sjabloon ||= ''; O.pauze_sec ??= 20; O.voertuignamen ||= [];
    const P = a.telefoon ||= { aan: false, diensten: [], kritiek: true };
    const S = a.script ||= { aan: false, entities: [] };
    const TV = a.tv ||= { aan: false, schermen: [], stroom: '', minuten: 30, na: 'stop' };
    const V = a.voorwaarde ||= { alleen_thuis: false, personen: [] };
    const tts = Object.keys(this._hass.states).filter(e => e.startsWith('tts.'));
    const maat = (id, label, mn, mx) => `<div class="maatveld"><span>${t(label)}</span>
      <div class="maatrij"><button type="button" data-stap="${id}" data-d="-1">−</button><input type="text" id="${id}Km" inputmode="decimal" autocomplete="off" maxlength="6"><span class="zacht">km</span><button type="button" data-stap="${id}" data-d="1">+</button></div>
      <input type="range" id="${id}" min="${mn}" max="${mx}" step="100"></div>`;
    const sectie = (key, aan, titel, uitleg, inhoud) => `<fieldset class="actie"><legend><label class="schakel"><input type="checkbox" data-aan="${key}" ${aan ? 'checked' : ''}> ${t(titel)}</label><button type="button" class="i" data-i="u-${key}">i</button></legend>
      <p class="uitleg" id="u-${key}">${t(uitleg)}</p><div class="actie-inhoud" data-voor="${key}" ${aan ? '' : 'hidden'}>${inhoud}</div></fieldset>`;
    const dlg = this.querySelector('#dlg');
    dlg.innerHTML = `<form method="dialog" id="bf">
      <header class="dkop"><h2>${esc(b.naam || this.t('nieuw').replace('＋ ', ''))}</h2><button type="button" class="sluit" data-sluit>✕</button></header>
      <label class="veld">${t('naam')}<input name="naam" maxlength="60" required placeholder="${t('naamPh')}" value="${esc(b.naam)}"></label>
      <label class="schakel"><input type="checkbox" name="actief" ${b.actief ? 'checked' : ''}> ${t('actief')}</label>
      <fieldset><legend>${t('caps')} <button type="button" class="i" data-i="u-cap">i</button></legend><p class="uitleg" id="u-cap">${t('capsUitleg')}</p>
        <div class="chips" id="chips"></div>
        <div class="rij wrap"><select id="cRegio"><option value="">${t('regio')}</option></select><select id="cDienst" disabled><option value="">${t('dienst')}</option></select><select id="cPlaats" disabled><option value="">${t('post')}</option></select></div>
        <input type="search" id="cZoek" placeholder="${t('capzoek')}"><div class="caplijst" id="cLijst"></div>
        <div class="rij"><input id="cHand" inputmode="numeric" placeholder="${t('hand')}"><button type="button" id="cHandKnop">${t('toevoegen')}</button></div></fieldset>
      <fieldset><legend>${t('gebied')} <button type="button" class="i" data-i="u-geb">i</button></legend><p class="uitleg" id="u-geb">${t('gebiedUitleg')}</p>
        <label class="schakel"><input type="checkbox" id="gAan" ${b.lat != null ? 'checked' : ''}> ${t('gebiedAan')}</label>
        <div id="gVelden" ${b.lat != null ? '' : 'hidden'}>
          <div class="zoekadres"><input type="search" id="gAdres" placeholder="${t('adres')}" value="${esc(b.adres)}"><div class="adresres" id="gRes"></div></div>
          <div class="rij wrap"><label class="schakel"><input type="radio" name="vorm" value="cirkel" ${b.vorm !== 'rechthoek' ? 'checked' : ''}> ◯ ${t('cirkel')}</label>
            <label class="schakel"><input type="radio" name="vorm" value="rechthoek" ${b.vorm === 'rechthoek' ? 'checked' : ''}> ▭ ${t('rechthoek')}</label>
            ${b.vorm === 'veelhoek' ? `<label class="schakel"><input type="radio" name="vorm" value="veelhoek" checked> ⬠ ${t('veelhoek')}</label>` : ''}</div>
          ${b.vorm === 'veelhoek' ? `<p class="zacht klein" id="veelUitleg">${t('veelhoekHA')}</p>` : ''}
          <label class="schakel"><input type="checkbox" name="gebied_precies" ${b.gebied_precies ? 'checked' : ''}> ${t('precies')}</label>
          <div class="kaartmetpijl"><div class="minikaart" id="mini"></div><div class="schuif" id="schuif"><button type="button" data-r="n">▲</button><div><button type="button" data-r="w">◀</button><button type="button" data-r="o">▶</button></div><button type="button" data-r="z">▼</button></div></div>
          <div id="mC">${maat('rS', 'straal', 100, 50000)}</div>
          <div id="mR">${maat('rB', 'breedte', 200, 100000)}${maat('rH', 'hoogte', 200, 100000)}</div>
          <div class="rij wrap" id="gDiensten"><span class="zacht">${t('diensten')}</span>${SOORTEN.filter(s => s !== 'Overig').map(s => `<label><input type="checkbox" value="${s}" ${b.disciplines.includes(s) ? 'checked' : ''}> ${ICOON[s]} ${t(s)}</label>`).join('')}</div>
        </div></fieldset>
      <label class="schakel"><input type="checkbox" name="prio1" ${b.alleen_prio1 ? 'checked' : ''}> ${t('prio1')}</label>
      <h3 style="margin:10px 0 0">${t('doen')} <button type="button" class="i" data-i="u-doen">i</button></h3><p class="uitleg" id="u-doen">${t('doenUitleg')}</p>
      ${sectie('lampen', L.aan, 'lampen', 'lampenUitleg', `<label class="schakel klein"><input type="checkbox" id="lAlles" ${L.entities.some(e => !e.startsWith('light.')) ? 'checked' : ''}> ${t('ookSchakelaars')}</label>
        <div id="kLvak">${this.kiezer('kL', L.entities.some(e => !e.startsWith('light.')) ? ['light', 'switch', 'input_boolean'] : ['light'], L.entities)}</div>
        <p class="zacht klein">${t('perLamp')}</p><div id="lPer" class="perlamp"></div>
        <div class="rij wrap" id="lKnipRij"><label class="veld" style="flex:1"><span>${t('knipperSec')}: <b id="tKs"></b></span><input type="range" id="lKs" min="5" max="300" step="5" value="${L.knipper_sec}"></label>
          <label>${t('naKnipperen')} <select id="lNa"><option value="aan" ${L.na_knipperen !== 'uit' ? 'selected' : ''}>${t('blijftAan')}</option><option value="uit" ${L.na_knipperen === 'uit' ? 'selected' : ''}>${t('gaatUit')}</option></select></label></div>
        <p class="zacht klein" style="margin-top:8px">${t('aanActies')}</p>${this.kiezer('kLa', ['script', 'scene'], L.aan_acties, this.cfg.rest_commands || [])}
        <div class="veld"><span>${t('uitNa')}: <b id="tLu"></b> <button type="button" class="i" data-i="u-uit">i</button></span><input type="range" id="lUit" min="0" max="480" step="5" value="${L.uit_na_min ?? 0}"></div>
        <p class="uitleg" id="u-uit">${t('uitNaUitleg')}</p>
        <label class="veld"><span>${t('timerHelper')} <button type="button" class="i" data-i="u-timer">i</button></span><select id="lTimer"><option value="">${t('geenTimer')}</option>${Object.keys(this._hass.states).filter(e => e.startsWith('timer.')).map(e => `<option value="${esc(e)}" ${L.timer === e ? 'selected' : ''}>${esc(this._hass.states[e].attributes.friendly_name || e)}</option>`).join('')}</select></label>
        <p class="uitleg" id="u-timer">${t('timerUitleg')}</p>
        <p class="zacht klein">${t('uitActies')}</p>${this.kiezer('kLu', ['script', 'scene'], L.uit_acties, this.cfg.rest_commands || [])}
        <label class="schakel"><input type="checkbox" id="lDonker" ${L.alleen_donker ? 'checked' : ''}> ${t('donker')}</label>`)}
      ${sectie('omroep', O.aan, 'omroep', 'omroepUitleg', `${this.kiezer('kO', ['media_player'], O.speakers)}
        <div class="rij wrap"><label>${t('stem')} <select id="oTts">${tts.map(e => `<option value="${esc(e)}" ${O.tts === e ? 'selected' : ''}>${esc(this._hass.states[e].attributes.friendly_name || e)}</option>`).join('')}</select></label>
          <label>${t('tekst')} <select id="oTekst"><option value="spraak" ${O.tekst === 'spraak' ? 'selected' : ''}>${t('spraakTekst')}</option><option value="leesbaar" ${O.tekst === 'leesbaar' ? 'selected' : ''}>${t('leesbaar')}</option><option value="ruw" ${O.tekst === 'ruw' ? 'selected' : ''}>${t('ruw')}</option><option value="sjabloon" ${O.tekst === 'sjabloon' ? 'selected' : ''}>${t('sjabloon')}</option></select></label>
          <label>${t('herhalen')} <select id="oHer">${[1, 2, 3].map(n => `<option ${O.herhalen === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <label class="veld"><span>${t('volume')}: <b id="tOv"></b></span><input type="range" id="oVol" min="0" max="100" value="${O.volume ?? 50}" ${O.volume == null ? 'disabled' : ''}></label>
        <label class="schakel"><input type="checkbox" id="oVolLaten" ${O.volume == null ? 'checked' : ''}> ${t('volumeLaten')}</label>
        <div id="oSjabloonR" ${O.tekst === 'sjabloon' ? '' : 'hidden'}><label class="veld"><span>${t('sjabloon')} <button type="button" class="i" data-i="u-sj">i</button></span><textarea id="oSjabloon" rows="6" spellcheck="false" style="font-family:monospace;font-size:12px;background:#0b1118;color:#e6edf3;border:1px solid #2a3848;border-radius:8px;padding:6px">${esc(O.sjabloon)}</textarea></label>
          <p class="uitleg" id="u-sj">${t('sjabloonUitleg')}</p></div>
        <label class="veld"><span>${t('pauze')}: <b id="tOp"></b></span><input type="range" id="oPauze" min="0" max="60" step="5" value="${O.pauze_sec}"></label>`)}
      ${sectie('telefoon', P.aan, 'telefoon', 'telefoonUitleg', `${this.kiezer('kP', [], P.diensten, this.cfg.notify || [])}
        <label class="schakel"><input type="checkbox" id="pKrit" ${P.kritiek ? 'checked' : ''}> ${t('kritiek')}</label>`)}
      ${sectie('lichtkrant', LK.aan, 'lichtkrant', 'lichtkrantUitleg', `<div class="rij wrap">
          <label>${t('lkSoort')} <select id="lkSoort"><option value="notify" ${LK.soort === 'notify' ? 'selected' : ''}>${t('lkNotify')}</option><option value="tekst" ${LK.soort === 'tekst' ? 'selected' : ''}>${t('lkTekst')}</option><option value="mqtt" ${LK.soort === 'mqtt' ? 'selected' : ''}>${t('lkMqtt')}</option></select></label>
          <label>${t('lkWat')} <select id="lkWat"><option value="titel" ${LK.tekst !== 'ruw' ? 'selected' : ''}>${t('titel')}</option><option value="ruw" ${LK.tekst === 'ruw' ? 'selected' : ''}>${t('ruw')}</option></select></label></div>
        <label class="veld" id="lkDoelR"><span>${t('lkDoel')}</span><select id="lkDoel"></select></label>
        <div id="lkMqttR"><label class="veld"><span>${t('lkTopic')}</span><input id="lkTopic" maxlength="200" value="${esc(LK.topic)}" placeholder="awtrix/custom/p2000"></label>
          <label class="veld"><span>${t('lkPayload')}</span><input id="lkPayload" maxlength="500" value="${esc(LK.payload)}" placeholder='{"text":"{tekst}","duration":60,"color":"#FF0000"}'></label></div>`)}
      ${sectie('tv', TV.aan, 'tv', 'tvUitleg', `${this.kiezer('kTv', ['media_player'], TV.schermen).replace('<div class="caplijst">', '<div class="caplijst" data-cast>')}
        <label class="veld"><span>${t('tvStroom')}</span><select id="tvStroom"><option value="">${t('geenStroom')}</option>${Object.keys(this._hass.states).filter(e => e.startsWith('media_player.')).map(e => `<option value="${esc(e)}" ${TV.stroom === e ? 'selected' : ''}>${esc(this._hass.states[e].attributes.friendly_name || e)}</option>`).join('')}</select></label>
        <div class="rij wrap"><label class="veld" style="flex:1"><span>${t('tvMinuten')}: <b id="tTv"></b></span><input type="range" id="tvMin" min="0" max="120" step="5" value="${TV.minuten}"></label>
          <label>${t('tvNa')} <select id="tvNa"><option value="stop" ${TV.na !== 'uit' ? 'selected' : ''}>${t('tvNaStop')}</option><option value="uit" ${TV.na === 'uit' ? 'selected' : ''}>${t('tvNaUit')}</option></select></label></div>
        <div class="rij"><button type="button" id="btnTvKlaar">${t('tvKlaar')}</button><span class="zacht klein" id="tvKlaarSt">${t('tvKlaarUitleg')}</span></div>`)}
      ${sectie('script', S.aan, 'script', 'scriptUitleg', this.kiezer('kS', ['script', 'scene'], S.entities, this.cfg.rest_commands || []))}
      ${sectie('voorwaarde', V.alleen_thuis, 'voorwaarde', 'voorwaardeUitleg', this.kiezer('kV', ['person'], V.personen))}
      <div class="rij"><button type="button" id="btnTest">${t('test')}</button><button type="button" class="i" data-i="u-test">i</button></div>
      <p class="uitleg" id="u-test">${t('testUitleg')}</p><pre class="zacht klein" id="testLog" hidden></pre>
      <footer class="dvoet">${i >= 0 ? `<button type="button" class="gevaar" id="btnWeg">${t('weg')}</button>` : ''}<span class="vul"></span>
        <button type="button" data-sluit>${t('annuleren')}</button><button type="submit" class="hoofd">${t('opslaan')}</button></footer></form>`;
    const $ = s => dlg.querySelector(s);
    const km = m => (m >= 1000 ? (m / 1000).toLocaleString(this._hass.language || 'nl', { maximumFractionDigits: 1 }) + ' km' : m + ' m');
    // aan/uit per onderdeel
    dlg.querySelectorAll('[data-aan]').forEach(c => { c.onchange = () => { $(`[data-voor="${c.dataset.aan}"]`).hidden = !c.checked; }; });
    // kiezers: zoeken en teller
    dlg.querySelectorAll('.kiezer').forEach(k => {
      const tel = () => { k.querySelector('.teller').textContent = `${k.querySelectorAll('input[type=checkbox]:checked').length} ${this.t('gekozen')}`; };
      k.querySelector('input[type=search]').oninput = e => { const q = e.target.value.toLowerCase(); k.querySelectorAll('label[data-z]').forEach(l => { l.hidden = q && !l.dataset.z.includes(q); }); };
      k.onchange = tel; tel();
    });
    // capcodes
    const chips = () => { $('#chips').innerHTML = b.capcodes.length ? b.capcodes.map(c => `<span class="chip">${esc(c)}<button type="button" data-weg="${esc(c)}">✕</button></span>`).join('') : `<span class="zacht klein">${t('geenCaps')}</span>`; };
    chips();
    $('#chips').onclick = e => { const c = e.target.dataset.weg; if (c) { b.capcodes = b.capcodes.filter(x => x !== c); chips(); } };
    const lijst = (codes, alles) => {
      $('#cLijst').innerHTML = !codes.length ? `<p class="zacht klein">${t('niets')}</p>` : (alles ? `<label class="alles"><input type="checkbox" data-alles ${codes.every(c => b.capcodes.includes(c.code)) ? 'checked' : ''}> ${t('alles')}</label>` : '') +
        codes.map(c => `<label><input type="checkbox" value="${esc(c.code)}" ${b.capcodes.includes(c.code) ? 'checked' : ''}><span><span class="cnr">${esc(c.code)}</span> ${esc(c.omschrijving || '')}<br><span class="zacht klein">${esc([c.plaats, c.discipline, c.regio].filter(Boolean).join(' · '))}</span></span></label>`).join('');
    };
    $('#cLijst').onchange = e => {
      const tg = e.target, codes = tg.dataset.alles !== undefined ? [...$('#cLijst').querySelectorAll('input[value]')].map(x => x.value) : [tg.value];
      for (const c of codes) { const j = b.capcodes.indexOf(c); if (tg.checked && j < 0) b.capcodes.push(c); if (!tg.checked && j >= 0) b.capcodes.splice(j, 1); }
      if (tg.dataset.alles !== undefined) $('#cLijst').querySelectorAll('input[value]').forEach(x => { x.checked = tg.checked; });
      chips();
    };
    let boom = [];
    this.ws('v_p2000/capcodes_boom').then(r => { boom = r.regios; $('#cRegio').innerHTML = `<option value="">${t('regio')}</option>` + boom.map(x => `<option>${esc(x.regio)}</option>`).join(''); }).catch(() => {});
    $('#cRegio').onchange = () => { const r = boom.find(x => x.regio === $('#cRegio').value); $('#cDienst').innerHTML = `<option value="">${t('dienst')}</option>` + (r?.disciplines || []).map(d => `<option>${esc(d.discipline)}</option>`).join(''); $('#cDienst').disabled = !r; $('#cPlaats').disabled = true; };
    $('#cDienst').onchange = () => {
      const d = boom.find(x => x.regio === $('#cRegio').value)?.disciplines.find(x => x.discipline === $('#cDienst').value);
      const g = new Map(); for (const p of d?.plaatsen || []) { const k = p.gemeente || '…'; if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
      $('#cPlaats').innerHTML = `<option value="">${t('post')}</option>` + [...g.keys()].sort().map(k => `<optgroup label="${esc(k)}">${g.get(k).map(p => `<option value="${esc(p.plaats)}">${esc(p.plaats || '—')} (${p.n})</option>`).join('')}</optgroup>`).join('');
      $('#cPlaats').disabled = !d;
    };
    $('#cPlaats').onchange = async () => lijst((await this.ws('v_p2000/capcodes', { regio: $('#cRegio').value, discipline: $('#cDienst').value, plaats: $('#cPlaats').value })).capcodes, true);
    let zt; $('#cZoek').oninput = e => { clearTimeout(zt); const q = e.target.value.trim(); if (q.length < 2) { $('#cLijst').innerHTML = ''; return; } zt = setTimeout(async () => lijst((await this.ws('v_p2000/capcodes', { q })).capcodes, false), 250); };
    const hand = () => { for (const c of $('#cHand').value.split(/[\s,;]+/).map(x => x.replace(/\D/g, '').replace(/^0+/, '')).filter(x => x.length >= 3 && x.length <= 7)) { const p = c.padStart(7, '0'); if (!b.capcodes.includes(p)) b.capcodes.push(p); } $('#cHand').value = ''; chips(); };
    $('#cHandKnop').onclick = hand;
    // gebied
    const VELD = { rS: 'straal_m', rB: 'breedte_m', rH: 'hoogte_m' };
    const maten = () => {
      for (const [id, k] of Object.entries(VELD)) { $('#' + id).value = b[k]; $('#' + id + 'Km').value = (b[k] / 1000).toFixed(1); }
      $('#mC').hidden = b.vorm !== 'cirkel'; $('#mR').hidden = b.vorm !== 'rechthoek';
    };
    let ct;
    // maat wijzigen: altijd rond het middelpunt; kaart blijft gecentreerd en zoomt mee
    const zetMaat = (id, m) => {
      const el = $('#' + id); b[VELD[id]] = Math.round(Math.max(+el.min, Math.min(+el.max, m)) / 100) * 100;
      maten(); tekenG();
      clearTimeout(ct); ct = setTimeout(() => { if (mini && b.lat != null) mini.easeTo({ center: [b.lon, b.lat], zoom: zoom(), duration: 250 }); }, 200);
    };
    const groot = () => (b.vorm === 'veelhoek' && b.punten ? Math.max(500, ...b.punten.map(([lo, la]) => afstand(b.lat, b.lon, la, lo))) : b.vorm === 'rechthoek' ? Math.max(b.breedte_m, b.hoogte_m) / 2 : b.straal_m);
    const zoom = () => Math.max(6, Math.min(15, 13.2 - Math.log2(groot() / 500)));
    let mini = null;
    const tekenG = () => mini?.getSource('g')?.setData({ type: 'FeatureCollection', features: b.lat != null ? [gebiedVorm(b)] : [] });
    const initMini = async () => {
      await laadScript(BASIS + 'maplibre-gl.js');
      if (mini) { mini.resize(); return; }
      mini = new maplibregl.Map({ container: $('#mini'), style: KAARTSTIJL, center: b.lat != null ? [b.lon, b.lat] : [5.3, 52.1], zoom: b.lat != null ? zoom() : 6.3, attributionControl: false, fadeDuration: 0 });
      mini.on('load', () => { mini.addSource('g', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }); mini.addLayer({ id: 'gv', type: 'fill', source: 'g', paint: { 'fill-color': '#e5484d', 'fill-opacity': 0.18 } }); mini.addLayer({ id: 'gr', type: 'line', source: 'g', paint: { 'line-color': '#e5484d', 'line-width': 2 } }); tekenG(); });
      mini.on('click', e => { b.lat = +e.lngLat.lat.toFixed(5); b.lon = +e.lngLat.lng.toFixed(5); b.adres ||= this.t('punt'); tekenG(); });
    };
    maten();
    if (b.lat != null) setTimeout(initMini, 50);
    $('#gAan').onchange = e => { $('#gVelden').hidden = !e.target.checked; if (e.target.checked) setTimeout(initMini, 30); };
    dlg.addEventListener('change', e => { if (e.target.name === 'vorm') { b.vorm = e.target.value; maten(); tekenG(); } if (e.target.name === 'gebied_precies') b.gebied_precies = e.target.checked; });
    for (const id of Object.keys(VELD)) {
      $('#' + id).oninput = e => zetMaat(id, +e.target.value);
      $('#' + id + 'Km').onchange = e => zetMaat(id, parseFloat(String(e.target.value).replace(',', '.')) * 1000 || b[VELD[id]]);
    }
    $('#gVelden').addEventListener('click', e => { const k = e.target.closest('[data-stap]'); if (k) zetMaat(k.dataset.stap, b[VELD[k.dataset.stap]] + 100 * +k.dataset.d); });
    $('#schuif').onclick = e => {
      const r = e.target.dataset.r; if (!r || b.lat == null) return;
      const stap = Math.max(50, groot() / 10), [dy, dx] = { n: [1, 0], z: [-1, 0], o: [0, 1], w: [0, -1] }[r];
      b.lat = +(b.lat + dy * dLat(stap)).toFixed(5); b.lon = +(b.lon + dx * dLon(stap, b.lat)).toFixed(5);
      mini?.easeTo({ center: [b.lon, b.lat], duration: 200 }); tekenG();
    };
    let at; $('#gAdres').oninput = e => {
      clearTimeout(at); const q = e.target.value.trim(); if (q.length < 3) { $('#gRes').classList.remove('open'); return; }
      at = setTimeout(async () => {
        const r = (await this.ws('v_p2000/zoek', { q }).catch(() => ({ resultaten: [] }))).resultaten;
        $('#gRes').innerHTML = r.map((x, j) => `<button type="button" data-a="${j}">${esc(x.naam)}${x.plaats && x.plaats !== x.naam ? ', ' + esc(x.plaats) : ''}</button>`).join('') || `<button type="button" disabled>${t('niets')}</button>`;
        $('#gRes').classList.add('open');
        $('#gRes').onclick = ev => { const x = r[ev.target.dataset.a]; if (!x) return; b.lat = +x.lat.toFixed(5); b.lon = +x.lon.toFixed(5); b.adres = [x.naam, x.plaats].filter((v, k, a2) => v && a2.indexOf(v) === k).join(', '); $('#gAdres').value = b.adres; $('#gRes').classList.remove('open'); mini?.flyTo({ center: [b.lon, b.lat], zoom: zoom() }); tekenG(); };
      }, 300);
    };
    // per lamp: knipperen of aan, kleur, helderheid (alleen bij echte lampen)
    const kleurOpties = k => ['geen', 'rood', 'wit', 'oranje', 'blauw'].map(x => `<option value="${x}" ${k === x ? 'selected' : ''}>${t(x)}</option>`).join('');
    const tekenPer = () => {
      const gekozen = this.kiezerWaarde('kL');
      for (const e of gekozen) L.per[e] ||= { kleur: 'geen', helderheid: 100, knipperen: false };
      $('#lPer').innerHTML = gekozen.map(e => {
        const p = L.per[e], licht = e.startsWith('light.'), naam = this._hass.states[e]?.attributes.friendly_name || e;
        return `<div class="lamprij" data-e="${esc(e)}"><b>${esc(naam)}</b>
          <select data-v="knipperen"><option value="0" ${!p.knipperen ? 'selected' : ''}>💡 ${t('vastAan')}</option><option value="1" ${p.knipperen ? 'selected' : ''}>🚨 ${t('knipper')}</option></select>
          ${licht ? `<select data-v="kleur">${kleurOpties(p.kleur)}</select><input data-v="helderheid" type="range" min="1" max="100" value="${p.helderheid ?? 100}" title="${t('helderheid')}">` : ''}</div>`;
      }).join('');
      $('#lKnipRij').hidden = !gekozen.some(e => L.per[e]?.knipperen);
    };
    $('#lPer').onchange = $('#lPer').oninput = e => {
      const rij = e.target.closest('[data-e]'), v = e.target.dataset.v; if (!rij || !v) return;
      const p = L.per[rij.dataset.e];
      p[v] = v === 'knipperen' ? e.target.value === '1' : v === 'helderheid' ? +e.target.value : e.target.value;
      if (v === 'knipperen') $('#lKnipRij').hidden = !this.kiezerWaarde('kL').some(x => L.per[x]?.knipperen);
    };
    const kLaan = () => $('#kL').addEventListener('change', tekenPer);
    kLaan();
    $('#lAlles').onchange = e => {
      const nu = this.kiezerWaarde('kL');
      $('#kLvak').innerHTML = this.kiezer('kL', e.target.checked ? ['light', 'switch', 'input_boolean'] : ['light'], nu);
      const k = $('#kL'); const tel = () => { k.querySelector('.teller').textContent = `${k.querySelectorAll('input[type=checkbox]:checked').length} ${this.t('gekozen')}`; };
      k.querySelector('input[type=search]').oninput = ev => { const q = ev.target.value.toLowerCase(); k.querySelectorAll('label[data-z]').forEach(l => { l.hidden = q && !l.dataset.z.includes(q); }); };
      k.onchange = tel; tel(); kLaan(); tekenPer();
    };
    tekenPer();
    // lichtkrant: doel-lijst hangt af van de soort
    const lkTeken = () => {
      const soort = $('#lkSoort').value, st = this._hass.states;
      $('#lkDoelR').hidden = soort === 'mqtt'; $('#lkMqttR').hidden = soort !== 'mqtt';
      const opties = soort === 'notify' ? (this.cfg.notify || []) : Object.keys(st).filter(e => /^(text|input_text)\./.test(e));
      $('#lkDoel').innerHTML = `<option value="">—</option>` + opties.map(e => `<option value="${esc(e)}" ${LK.doel === e ? 'selected' : ''}>${esc(st[e]?.attributes.friendly_name || e)}</option>`).join('');
    };
    $('#lkSoort').onchange = lkTeken; lkTeken();
    // acties: live labels
    const lab = () => { $('#tKs').textContent = $('#lKs').value + ' ' + this.t('seconden'); $('#tOp').textContent = $('#oPauze').value + ' s'; const u = +$('#lUit').value; $('#tLu').textContent = u ? `${u} ${this.t('minuten')}` : this.t('nietUit'); $('#tOv').textContent = $('#oVolLaten').checked ? '—' : $('#oVol').value + '%'; };
    // TV: alleen Cast-apparaten in de lijst (andere kunnen geen dashboard tonen)
    const reg = this._hass.entities || {};
    dlg.querySelectorAll('#kTv label[data-z]').forEach(l => { const e = l.querySelector('input').value; if (reg[e] && reg[e].platform !== 'cast' && !TV.schermen.includes(e)) l.remove(); });
    const tvLab = () => { const v = +$('#tvMin').value; $('#tTv').textContent = v ? `${v} ${this.t('minuten')}` : this.t('minNooit'); };
    $('#tvMin').oninput = tvLab; tvLab();
    $('#btnTvKlaar').onclick = async () => {
      const st = $('#tvKlaarSt'); st.textContent = '…';
      try {
        const pad = this.cfg.tv_dashboard || 'v-p2000-tv';
        const lijst = await this._hass.callWS({ type: 'lovelace/dashboards/list' });
        if (!lijst.some(d => d.url_path === pad)) await this._hass.callWS({ type: 'lovelace/dashboards/create', url_path: pad, title: 'P2000 TV', icon: 'mdi:television', show_in_sidebar: false, require_admin: false, mode: 'storage' });
        await this._hass.callWS({ type: 'lovelace/config/save', url_path: pad, config: { views: [{ title: 'TV', path: 'tv', panel: true, cards: [{ type: 'custom:v-p2000-tv-card' }] }] } });
        // de kaarten ook als dashboard-bron, zodat het Cast-scherm ze laadt
        const bronnen = await this._hass.callWS({ type: 'lovelace/resources' }).catch(() => []);
        const url = BASIS + 'v-p2000-kaarten.js';
        const pad2 = new URL(url).pathname;
        if (!bronnen.some(r => r.url.split('?')[0] === pad2)) await this._hass.callWS({ type: 'lovelace/resources/create', res_type: 'module', url: pad2 });
        st.textContent = '✓ ' + this.t('tvKlaarOk');
      } catch (e) { st.textContent = this.t('mislukt') + ': ' + (e.message || ''); }
    };
    $('#lKs').oninput = lab; $('#lUit').oninput = lab; $('#oVol').oninput = lab; $('#oPauze').oninput = lab;
    $('#oTekst').onchange = e => { $('#oSjabloonR').hidden = e.target.value !== 'sjabloon'; };
    $('#oVolLaten').onchange = e => { $('#oVol').disabled = e.target.checked; lab(); };
    lab();
    // formulier -> blok
    const lees = () => {
      const f = $('#bf');
      b.naam = f.naam.value.trim() || 'Blok'; b.actief = f.actief.checked; b.alleen_prio1 = f.prio1.checked;
      if ($('#cHand').value.trim()) hand();
      if (!$('#gAan').checked) { b.lat = b.lon = null; }
      b.disciplines = [...$('#gDiensten').querySelectorAll('input:checked')].map(x => x.value);
      const aan = k => dlg.querySelector(`[data-aan="${k}"]`).checked;
      b.acties = {
        lampen: (() => { const ents = this.kiezerWaarde('kL'); return { aan: aan('lampen'), entities: ents, per: Object.fromEntries(ents.map(e => [e, L.per[e]])),
          knipper_sec: +$('#lKs').value, na_knipperen: $('#lNa').value, uit_na_min: +$('#lUit').value, alleen_donker: $('#lDonker').checked,
          aan_acties: this.kiezerWaarde('kLa'), uit_acties: this.kiezerWaarde('kLu'), timer: $('#lTimer').value }; })(),
        lichtkrant: { aan: aan('lichtkrant'), soort: $('#lkSoort').value, doel: $('#lkSoort').value === 'mqtt' ? '' : $('#lkDoel').value, topic: $('#lkTopic').value.trim(), payload: $('#lkPayload').value.trim(), tekst: $('#lkWat').value },
        omroep: { aan: aan('omroep'), speakers: this.kiezerWaarde('kO'), tts: $('#oTts').value || '', volume: $('#oVolLaten').checked ? null : +$('#oVol').value, tekst: $('#oTekst').value, sjabloon: $('#oSjabloon').value, pauze_sec: +$('#oPauze').value, herhalen: +$('#oHer').value },
        telefoon: { aan: aan('telefoon'), diensten: this.kiezerWaarde('kP'), kritiek: $('#pKrit').checked },
        script: { aan: aan('script'), entities: this.kiezerWaarde('kS') },
        tv: { aan: aan('tv'), schermen: this.kiezerWaarde('kTv'), stroom: $('#tvStroom').value, minuten: +$('#tvMin').value, na: $('#tvNa').value },
        voorwaarde: { alleen_thuis: aan('voorwaarde'), personen: this.kiezerWaarde('kV') },
      };
      return b;
    };
    $('#btnTest').onclick = async () => {
      const log = $('#testLog'); log.hidden = false; log.textContent = '…';
      try { log.textContent = (await this.ws('v_p2000/test', { blok: lees() })).log.join('\n'); } catch (e) { log.textContent = this.t('mislukt') + ': ' + (e.message || ''); }
    };
    dlg.querySelectorAll('[data-sluit]').forEach(x => { x.onclick = () => dlg.close(); });
    if ($('#btnWeg')) $('#btnWeg').onclick = async () => { if (!confirm(this.t('wegVraag'))) return; this.blokken.splice(i, 1); dlg.close(); await this.bewaar(); };
    $('#bf').onsubmit = async e => {
      e.preventDefault();
      lees();
      if ($('#gAan').checked && b.lat == null) return this.toast(this.t('kiesGebied'));
      if (!b.capcodes.length && b.lat == null) return this.toast(this.t('leegFout'));
      const oud = structuredClone(this.blokken);
      if (i >= 0) this.blokken[i] = b; else this.blokken.push(b);
      dlg.close();
      await this.bewaar();
      if (!this.blokken.length && oud.length) this.blokken = oud;
    };
    dlg.showModal();
  }
}
customElements.define('v-p2000-panel', VP2000Panel);
