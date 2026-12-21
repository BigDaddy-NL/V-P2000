// V-P2000 dashboardkaarten: "P2000 meldingen" (lijst) en "P2000 kaart". Toe te voegen via Kaart toevoegen,
// in te stellen met vinkjes (visuele editor). Gegevens komen via Home Assistant van de V-P2000-server.
const BASIS = new URL('.', import.meta.url).href;
const SOORTEN = ['Brandweer', 'Ambulance', 'Politie', 'Lifeliner', 'KNRM', 'Overig'];
const ICOON = { Brandweer: '🚒', Ambulance: '🚑', Politie: '🚓', Lifeliner: '🚁', KNRM: '⚓', Overig: '📟' };
const NAAM = {
  nl: { Brandweer: 'Brandweer', Ambulance: 'Ambulance', Politie: 'Politie', Lifeliner: 'Lifeliner', KNRM: 'KNRM', Overig: 'Overig', lijst: 'P2000 meldingen', kaart: 'P2000 kaart',
    titel: 'Titel', aantal: 'Aantal meldingen', mijn: 'Alleen mijn blokken', soorten: 'Diensten', hoogte: 'Hoogte (px)', venster: 'Terugkijken (uren)', helis: 'Helikopters tonen', leeg: 'Geen meldingen', ruw: 'Ruwe tekst tonen',
    lijstBesch: 'Live lijst met P2000-meldingen, te filteren op dienst of je eigen blokken.', kaartBesch: 'Kaart met meldingen (kleur naar ouderdom) en live helikopters.' },
  en: { Brandweer: 'Fire', Ambulance: 'Ambulance', Politie: 'Police', Lifeliner: 'Lifeliner', KNRM: 'Lifeboat', Overig: 'Other', lijst: 'P2000 alerts', kaart: 'P2000 map',
    titel: 'Title', aantal: 'Number of alerts', mijn: 'Only my blocks', soorten: 'Services', hoogte: 'Height (px)', venster: 'Look back (hours)', helis: 'Show helicopters', leeg: 'No alerts', ruw: 'Show raw text',
    lijstBesch: 'Live list of P2000 alerts, filtered by service or your own blocks.', kaartBesch: 'Map with alerts (colour by age) and live helicopters.' },
  de: { Brandweer: 'Feuerwehr', Ambulance: 'Rettungsdienst', Politie: 'Polizei', Lifeliner: 'Lifeliner', KNRM: 'Seenotrettung', Overig: 'Sonstige', lijst: 'P2000-Meldungen', kaart: 'P2000-Karte',
    titel: 'Titel', aantal: 'Anzahl Meldungen', mijn: 'Nur meine Blöcke', soorten: 'Dienste', hoogte: 'Höhe (px)', venster: 'Zurückblicken (Stunden)', helis: 'Hubschrauber anzeigen', leeg: 'Keine Meldungen', ruw: 'Rohtext anzeigen',
    lijstBesch: 'Live-Liste der P2000-Meldungen, filterbar nach Dienst oder eigenen Blöcken.', kaartBesch: 'Karte mit Meldungen (Farbe nach Alter) und Live-Hubschraubern.' },
};
const taal = h => NAAM[(h?.language || 'nl').slice(0, 2)] || NAAM.nl;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soortVan = m => (SOORTEN.includes(m.soort) ? m.soort : 'Overig');
const R = 6371000, RAD = Math.PI / 180;
function afstand(a1, o1, a2, o2) { const a = Math.sin((a2 - a1) * RAD / 2) ** 2 + Math.cos(a1 * RAD) * Math.cos(a2 * RAD) * Math.sin((o2 - o1) * RAD / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); }
function inBlok(m, blokken) {
  const p1 = /^(A0|A1|P1)$/.test(m.prio);
  return blokken.some(b => b.actief && !(b.alleen_prio1 && !p1) && ((b.capcodes?.length && m.capcodes.some(c => b.capcodes.includes(c.code))) ||
    (b.lat != null && m.lat != null && (!b.disciplines?.length || b.disciplines.includes(soortVan(m))) &&
      (!b.gebied_precies || m.geo !== 'plaats') &&
      (b.vorm === 'veelhoek' ? inVeelhoek(b.punten, m.lon, m.lat) : b.vorm === 'rechthoek' ? afstand(b.lat, b.lon, m.lat, b.lon) <= b.hoogte_m / 2 && afstand(m.lat, b.lon, m.lat, m.lon) <= b.breedte_m / 2 : afstand(b.lat, b.lon, m.lat, m.lon) <= b.straal_m))));
}
function inVeelhoek(pts, x, y) {
  if (!Array.isArray(pts) || pts.length < 3) return false;
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
const CSS = `:host{display:block}ha-card{overflow:hidden}.kop{display:flex;align-items:center;gap:8px;padding:12px 16px 4px;font-size:16px;font-weight:500}
.kop img{width:22px;height:22px;border-radius:5px}.l{padding:4px 12px 12px;display:flex;flex-direction:column;gap:6px}
.m{border-left:4px solid var(--divider-color,#2a3848);padding:6px 8px;border-radius:8px;background:var(--secondary-background-color,#1f2b39)}
.m.d-brandweer{border-left:6px solid #e5484d}.m.d-ambulance{border-left:6px solid #f2c200}.m.d-politie{border-left:6px solid #3b82f6}.m.d-lifeliner{border-left:6px solid #a855f7}.m.d-knrm{border-left:6px solid #ff8a1f}.m.d-overig{border-left:6px solid #8a8a8a}
.m .pr{border:2px solid transparent;border-radius:5px;padding:0 5px;opacity:.75}.m.p1 .pr{background:var(--primary-text-color,#fff);color:var(--card-background-color,#111);opacity:1}.m.p2 .pr{border-color:var(--primary-text-color,#fff);opacity:1}
.r{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}.pr{font-weight:700;font-size:12px;padding:0 5px;border-radius:4px;background:var(--divider-color,#2a3848)}
.p1 .pr{background:#e5484d;color:#fff}.p2 .pr{background:#f0883e;color:#111}.pl{font-weight:600}.t{margin-left:auto;color:var(--secondary-text-color);font-size:12px}
.tx{margin:2px 0 0;overflow-wrap:anywhere}.rw{margin:1px 0 0;color:var(--secondary-text-color);font-size:12px;overflow-wrap:anywhere}.leeg{color:var(--secondary-text-color);padding:8px 4px}
#k{width:100%}`;

function tijd(iso, h) { const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return '<1 min'; if (s < 3600) return Math.floor(s / 60) + ' min'; return new Date(iso).toLocaleTimeString(h?.language || 'nl', { hour: '2-digit', minute: '2-digit' }); }

class Basis extends HTMLElement {
  setConfig(c) { this.config = { aantal: 8, soorten: [...SOORTEN], alleen_mijn: false, hoogte: 400, venster: 3, helis: true, ruw: true, ...c }; this.teken?.(); }
  set hass(h) { const eerst = !this._hass; this._hass = h; if (eerst) this.start(); }
  getCardSize() { return 4; }
  async start() {
    this.attachShadow({ mode: 'open' });
    this.meldingen = new Map();
    try { this.blokken = (await this._hass.callWS({ type: 'v_p2000/config' })).blokken; } catch { this.blokken = []; }
    try { (await this._hass.callWS({ type: 'v_p2000/meldingen', uren: this.config.venster || 6, limit: 1000, metcoord: this.isKaart || false })).meldingen.forEach(m => this.meldingen.set(m.id, m)); } catch { /* later */ }
    this._hass.connection.subscribeMessage(m => { this.meldingen.set(m.id, m); this.teken(); }, { type: 'v_p2000/abonneer' }).then(u => { this.stop = u; });
    this.opbouw(); this.teken();
    this.klok = setInterval(() => this.teken(), 30000);
  }
  disconnectedCallback() { this.stop?.(); clearInterval(this.klok); clearTimeout(this.ht); }
  past(m) { return this.config.soorten.includes(soortVan(m)) && (!this.config.alleen_mijn || inBlok(m, this.blokken)); }
}

class Lijst extends Basis {
  static getConfigElement() { return document.createElement('v-p2000-kaart-editor'); }
  static getStubConfig() { return { aantal: 8, soorten: [...SOORTEN], alleen_mijn: false, ruw: true }; }
  opbouw() { this.shadowRoot.innerHTML = `<style>${CSS}</style><ha-card><div class="kop"><img src="${BASIS}icon.png" alt=""><span id="kt"></span></div><div class="l" id="l"></div></ha-card>`; }
  teken() {
    if (!this.shadowRoot?.getElementById('l')) return;
    const n = taal(this._hass);
    this.shadowRoot.getElementById('kt').textContent = this.config.titel || n.lijst;
    const l = [...this.meldingen.values()].sort((a, b) => b.id - a.id).filter(m => this.past(m)).slice(0, this.config.aantal);
    this.shadowRoot.getElementById('l').innerHTML = l.length ? l.map(m => {
      const p = /^(A0|A1|P1)$/.test(m.prio) ? 'p1' : /^(A2|P2)$/.test(m.prio) ? 'p2' : m.prio ? 'p3' : '';
      const titel = m.titel || m.leesbaar || m.tekst;
      return `<div class="m ${p} d-${soortVan(m).toLowerCase()}"><div class="r"><span>${ICOON[soortVan(m)]}</span>${m.prio ? `<span class="pr">${esc(m.prio)}</span>` : ''}<span class="pl">${esc(m.plaats || '')}</span><span class="t">${esc(tijd(m.ontvangen, this._hass))}</span></div>
        <p class="tx">${esc(titel)}</p>${this.config.ruw && titel !== m.tekst ? `<p class="rw">${esc(m.tekst)}</p>` : ''}</div>`;
    }).join('') : `<div class="leeg">${esc(n.leeg)}</div>`;
  }
}

function laadMaplibre() {
  return window.maplibregl ? Promise.resolve() : (window._vp2kMl ??= new Promise((ok, fout) => { const s = document.createElement('script'); s.src = BASIS + 'maplibre-gl.js'; s.onload = ok; s.onerror = fout; document.head.append(s); }));
}
class Kaart extends Basis {
  constructor() { super(); this.isKaart = true; }
  static getConfigElement() { const e = document.createElement('v-p2000-kaart-editor'); e.isKaart = true; return e; }
  static getStubConfig() { return { venster: 3, hoogte: 400, soorten: [...SOORTEN], alleen_mijn: false, helis: true }; }
  getCardSize() { return Math.ceil((this.config?.hoogte || 400) / 50); }
  async opbouw() {
    const n = taal(this._hass);
    this.shadowRoot.innerHTML = `<style>${CSS}</style><link rel="stylesheet" href="${BASIS}maplibre-gl.css"><ha-card><div class="kop"><img src="${BASIS}icon.png" alt=""><span>${esc(this.config.titel || n.kaart)}</span></div><div id="k" style="height:${+this.config.hoogte || 400}px"></div></ha-card>`;
    await laadMaplibre();
    this.k = new maplibregl.Map({ container: this.shadowRoot.getElementById('k'), style: 'https://tiles.openfreemap.org/styles/dark', center: [5.3, 52.1], zoom: 6.3, fadeDuration: 0, attributionControl: { compact: true } });
    this.k.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.k.on('load', () => {
      const pijl = kl => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.translate(24, 24); g.fillStyle = kl; g.strokeStyle = '#0f1720'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -18); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.stroke(); g.fill(); return g.getImageData(0, 0, 48, 48); };
      for (const [s, kl] of Object.entries({ Lifeliner: '#ffd60a', Politie: '#4c9aff', Defensie: '#7bd389', Helikopter: '#e6edf3' })) this.k.addImage('heli-' + s, pijl(kl));
      this.k.addSource('m', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      this.k.addLayer({ id: 'm', type: 'circle', source: 'm', paint: { 'circle-color': ['match', ['get', 'd'], 'Brandweer', '#e5484d', 'Ambulance', '#f2c200', 'Politie', '#3b82f6', 'Lifeliner', '#a855f7', 'KNRM', '#ff8a1f', '#8a8a8a'], 'circle-opacity': ['interpolate', ['linear'], ['get', 'l'], 0, 0.95, 1, 0.35], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 13, 10], 'circle-stroke-color': '#0f1720', 'circle-stroke-width': 1 } });
      this.k.addSource('h', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      this.k.addLayer({ id: 'h', type: 'symbol', source: 'h', layout: { 'icon-image': ['get', 'i'], 'icon-size': 0.5, 'icon-rotate': ['get', 'k'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'text-field': ['get', 't'], 'text-size': 10, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#e6edf3', 'text-halo-color': '#0f1720', 'text-halo-width': 1.5 } });
      this.k.on('click', 'm', e => { const m = this.meldingen.get(e.features[0].properties.id); if (m) new maplibregl.Popup({ maxWidth: '260px' }).setLngLat([m.lon, m.lat]).setHTML(`<b>${ICOON[soortVan(m)]} ${esc(m.prio)} ${esc(m.plaats)}</b><br>${esc(m.titel || m.tekst)}`).addTo(this.k); });
      this.teken(true); this.helis();
    });
  }
  teken(passend) {
    if (!this.k?.getSource('m')) return;
    const nu = Date.now(), v = (this.config.venster || 3) * 3600e3, f = [];
    for (const m of this.meldingen.values()) {
      const t = Date.parse(m.ontvangen);
      if (m.lat == null || nu - t > v || !this.past(m)) continue;
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [m.lon, m.lat] }, properties: { id: m.id, l: Math.min(1, (nu - t) / v), d: soortVan(m) } });
    }
    f.sort((a, b) => b.properties.l - a.properties.l);
    this.k.getSource('m').setData({ type: 'FeatureCollection', features: f });
    if (passend && this.config.alleen_mijn && f.length) {
      const b = f.reduce((a, x) => { const [lo, la] = x.geometry.coordinates; return [Math.min(a[0], lo), Math.min(a[1], la), Math.max(a[2], lo), Math.max(a[3], la)]; }, [180, 90, -180, -90]);
      this.k.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, maxZoom: 12, duration: 0 });
    }
  }
  async helis() {
    clearTimeout(this.ht);
    if (!this.config.helis || !this.k?.getSource('h')) return;
    try {
      const d = await this._hass.callWS({ type: 'v_p2000/helis' });
      this.k.getSource('h').setData({ type: 'FeatureCollection', features: d.helis.map(h => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [h.lon, h.lat] }, properties: { i: 'heli-' + h.soort, t: h.roepnaam || h.registratie, k: h.koers || 0 } })) });
    } catch { /* later */ }
    this.ht = setTimeout(() => this.helis(), 15000);
  }
}

// visuele editor (zelfde voor beide kaarten)
class Editor extends HTMLElement {
  setConfig(c) { this.config = { soorten: [...SOORTEN], ...c }; this.teken(); }
  set hass(h) { this._hass = h; this.teken(); }
  teken() {
    if (!this.config || !this._hass) return;
    const n = taal(this._hass), c = this.config;
    this.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;padding:4px 0">
      <label>${esc(n.titel)}<br><input data-k="titel" value="${esc(c.titel || '')}" style="width:100%"></label>
      ${this.isKaart ? `<label>${esc(n.venster)}<br><input data-k="venster" type="number" min="0.25" max="168" step="0.25" value="${c.venster ?? 3}"></label>
        <label>${esc(n.hoogte)}<br><input data-k="hoogte" type="number" min="150" max="1200" step="10" value="${c.hoogte ?? 400}"></label>
        <label><input data-k="helis" type="checkbox" ${c.helis !== false ? 'checked' : ''}> ${esc(n.helis)}</label>`
        : `<label>${esc(n.aantal)}<br><input data-k="aantal" type="number" min="1" max="50" value="${c.aantal ?? 8}"></label>
        <label><input data-k="ruw" type="checkbox" ${c.ruw !== false ? 'checked' : ''}> ${esc(n.ruw)}</label>`}
      <label><input data-k="alleen_mijn" type="checkbox" ${c.alleen_mijn ? 'checked' : ''}> ${esc(n.mijn)}</label>
      <div>${esc(n.soorten)}:<br>${SOORTEN.map(s => `<label style="margin-right:10px;white-space:nowrap"><input data-s="${s}" type="checkbox" ${c.soorten.includes(s) ? 'checked' : ''}> ${ICOON[s]} ${esc(n[s])}</label>`).join('')}</div></div>`;
    this.onchange = e => {
      const el = e.target, nieuw = { ...this.config };
      if (el.dataset.s) nieuw.soorten = SOORTEN.filter(s => this.querySelector(`[data-s="${s}"]`).checked);
      else if (el.dataset.k) nieuw[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
      this.config = nieuw;
      this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: nieuw }, bubbles: true, composed: true }));
    };
  }
}


// TV-kaart: wordt via Cast op de TV getoond (dashboard "v-p2000-tv"). Groot en leesbaar van de bank af.
class TvKaart extends HTMLElement {
  setConfig(c) { this.config = c || {}; }
  set hass(h) { const eerst = !this._hass; this._hass = h; if (eerst) this.start(); }
  getCardSize() { return 12; }
  async start() {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;height:100vh}.tv{display:grid;grid-template-columns:38% 62%;height:100vh;background:#0f1720;color:#e6edf3;font-family:system-ui,sans-serif}
      .links{padding:4vh 3vw;display:flex;flex-direction:column;gap:2vh;overflow:hidden}.kop{display:flex;gap:1.2vw;align-items:center}
      .prio{font-size:5vh;font-weight:800;padding:.4vh 1.2vw;border-radius:1vh;background:#2a3848}.prio.p1{background:#e5484d}.prio.p2{background:#f0883e;color:#111}
      .ic{font-size:6vh}.plaats{font-size:5vh;font-weight:700}.titel{font-size:4.2vh;line-height:1.25;overflow-wrap:anywhere}
      .ruw{font-size:2.4vh;color:#93a4b5;overflow-wrap:anywhere}.route{font-size:3.4vh;font-weight:600;color:#ffd60a}
      .voet{margin-top:auto;font-size:2.4vh;color:#93a4b5}.aftel{font-size:3vh;color:#e6edf3}#k{width:100%;height:100vh}
      .rust{display:flex;align-items:center;justify-content:center;height:100vh;font-size:4vh;color:#93a4b5;background:#0f1720}</style>
      <link rel="stylesheet" href="${BASIS}maplibre-gl.css"><div id="vak"></div>`;
    await this.laad();
    this._hass.connection.subscribeMessage(() => this.laad(), { type: 'v_p2000/tv_abonneer' }).then(u => { this.stop = u; });
    this.klok = setInterval(() => this.aftellen(), 1000);
  }
  disconnectedCallback() { this.stop?.(); clearInterval(this.klok); }
  aftellen() {
    const el = this.shadowRoot.getElementById('aftel'); if (!el || !this.data) return;
    if (!this.data.tot) { el.textContent = 'Blijft staan'; return; }
    const s = Math.max(0, Math.round(this.data.tot - Date.now() / 1000));
    el.textContent = `Verdwijnt over ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  async laad() {
    let d; try { d = await this._hass.callWS({ type: 'v_p2000/tv' }); } catch { d = { actief: false }; }
    this.data = d;
    const vak = this.shadowRoot.getElementById('vak');
    if (!d.actief) { vak.innerHTML = `<div class="rust">🚨 V-P2000 · geen actieve melding</div>`; return; }
    const m = d.melding, prio = String(m.melding || '').match(/^\s*(A0|A1|A2|B1|B2|P\s?[1-3])\b/)?.[1]?.replace(/\s/, '') || '';
    const p = /^(A0|A1|P1)$/.test(prio) ? 'p1' : /^(A2|P2)$/.test(prio) ? 'p2' : '';
    const titel = m.titel || m.tekstmelding || m.melding;
    vak.innerHTML = `<div class="tv"><div class="links">
      <div class="kop"><span class="ic">${ICOON[soortVan(m)] || '🚨'}</span>${prio ? `<span class="prio ${p}">${esc(prio)}</span>` : ''}<span class="plaats">${esc(m.plaats || '')}</span></div>
      <div class="titel">${esc(titel)}</div>${titel !== m.melding ? `<div class="ruw">${esc(m.melding)}</div>` : ''}
      ${d.route ? `<div class="route">🚗 ${esc(d.route.afstand_km)} km · ${esc(d.route.minuten)} min rijden</div>` : ''}
      <div class="voet"><div class="aftel" id="aftel"></div>Druk op <b>Terug</b> op de afstandsbediening om verder te kijken.</div>
    </div><div id="k"></div></div>`;
    this.aftellen();
    if (!d.naar) return;
    await laadMaplibre();
    const k = new maplibregl.Map({ container: this.shadowRoot.getElementById('k'), style: 'https://tiles.openfreemap.org/styles/dark', center: [d.naar.lon, d.naar.lat], zoom: 12, interactive: false, attributionControl: false, fadeDuration: 0 });
    k.on('load', () => {
      const lijn = d.route?.lijn;
      if (lijn) {
        k.addSource('r', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: lijn } } });
        k.addLayer({ id: 'r2', type: 'line', source: 'r', paint: { 'line-color': '#0f1720', 'line-width': 10 } });
        k.addLayer({ id: 'r', type: 'line', source: 'r', paint: { 'line-color': '#ffd60a', 'line-width': 6 } });
      }
      new maplibregl.Marker({ color: '#e5484d', scale: 1.6 }).setLngLat([d.naar.lon, d.naar.lat]).addTo(k);
      new maplibregl.Marker({ color: '#4c9aff', scale: 1.2 }).setLngLat([d.thuis.lon, d.thuis.lat]).addTo(k);
      const pts = (lijn || []).concat([[d.naar.lon, d.naar.lat], [d.thuis.lon, d.thuis.lat]]);
      const b = pts.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [180, 90, -180, -90]);
      k.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 15, duration: 0 });
    });
  }
}

// ook geladen als dashboard-resource (voor Cast): dan niet dubbel registreren
for (const [n, k] of [['v-p2000-lijst-card', Lijst], ['v-p2000-kaart-card', Kaart], ['v-p2000-kaart-editor', Editor], ['v-p2000-tv-card', TvKaart]])
  if (!customElements.get(n)) customElements.define(n, k);
window.customCards = window.customCards || [];
if (!window.customCards.some(c => c.type === 'v-p2000-lijst-card')) {
const n0 = taal({ language: navigator.language });
window.customCards.push(
  { type: 'v-p2000-lijst-card', name: 'V-P2000 – ' + n0.lijst, description: n0.lijstBesch, preview: true },
  { type: 'v-p2000-kaart-card', name: 'V-P2000 – ' + n0.kaart, description: n0.kaartBesch, preview: true });
}
