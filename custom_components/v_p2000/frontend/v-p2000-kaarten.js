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
      (b.vorm === 'rechthoek' ? afstand(b.lat, b.lon, m.lat, b.lon) <= b.hoogte_m / 2 && afstand(m.lat, b.lon, m.lat, m.lon) <= b.breedte_m / 2 : afstand(b.lat, b.lon, m.lat, m.lon) <= b.straal_m))));
}
const CSS = `:host{display:block}ha-card{overflow:hidden}.kop{display:flex;align-items:center;gap:8px;padding:12px 16px 4px;font-size:16px;font-weight:500}
.kop img{width:22px;height:22px;border-radius:5px}.l{padding:4px 12px 12px;display:flex;flex-direction:column;gap:6px}
.m{border-left:4px solid var(--divider-color,#2a3848);padding:6px 8px;border-radius:8px;background:var(--secondary-background-color,#1f2b39)}
.m.p1{border-left-color:#e5484d}.m.p2{border-left-color:#f0883e}.m.p3{border-left-color:#4c9aff}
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
      return `<div class="m ${p}"><div class="r"><span>${ICOON[soortVan(m)]}</span>${m.prio ? `<span class="pr">${esc(m.prio)}</span>` : ''}<span class="pl">${esc(m.plaats || '')}</span><span class="t">${esc(tijd(m.ontvangen, this._hass))}</span></div>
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
      this.k.addLayer({ id: 'm', type: 'circle', source: 'm', paint: { 'circle-color': ['interpolate', ['linear'], ['get', 'l'], 0, '#ff3b3b', 0.15, '#ff9a3b', 0.45, '#e8d44d', 1, '#8a97a6'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 13, 10], 'circle-stroke-color': '#0f1720', 'circle-stroke-width': 1 } });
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
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [m.lon, m.lat] }, properties: { id: m.id, l: Math.min(1, (nu - t) / v) } });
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

customElements.define('v-p2000-lijst-card', Lijst);
customElements.define('v-p2000-kaart-card', Kaart);
customElements.define('v-p2000-kaart-editor', Editor);
window.customCards = window.customCards || [];
const n0 = taal({ language: navigator.language });
window.customCards.push(
  { type: 'v-p2000-lijst-card', name: 'V-P2000 – ' + n0.lijst, description: n0.lijstBesch, preview: true },
  { type: 'v-p2000-kaart-card', name: 'V-P2000 – ' + n0.kaart, description: n0.kaartBesch, preview: true });
