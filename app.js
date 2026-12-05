(function () {
  const D = window.DATA;
  const { TRIP, CITIES, DAYS, POIS } = D;

  // ---------- State ----------
  const state = {
    view: 'itinerario', // itinerario | mappa | locali | info | budget
    city: null, // kyoto | osaka | tokyo
    day: null, // int
    type: null, // type
    search: '',
    theme: 'dark',
    expanded: {}, // day -> bool
    budget: {} // poiId -> bool
  };

  // file://: lo stato vive in memoria per la sessione.
  // (budget aggiorna live; niente persistenza cross-reload).
  function loadLS() {
    return;
  }
  function saveLS() {
    // no-op: nessuno storage persistente su file://
  }

  // ---------- Formattazione ----------
  function roundVal(v) {
    if (v >= 100) return Math.round(v);
    if (v >= 10) return Math.round(v * 10) / 10;
    return Math.round(v * 100) / 100;
  }
  function fmtEur(yen) {
    const eur = yen / TRIP.rate;
    return '~' + roundVal(eur) + ' EUR';
  }
  function fmtPrice(poi) {
    if (!poi.price) return 'nessuna info (verifica in loco)';
    return poi.price.yen + '¥  ' + fmtEur(poi.price.yen);
  }
  function localISO(d) {
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function fmtDateIt(iso, long) {
    const parts = String(iso).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString('it-IT', long
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { weekday: 'short', day: 'numeric', month: 'long' });
  }
  function fmtDayMonth(iso) {
    const parts = String(iso).split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2])
      .toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  }

  // ---------- Helpers ----------
  function poiById(id) { return POIS.find(p => p.id === id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function typeLabel(t) {
    const m = { hotel: 'Hotel', shrine: 'Santuario', food: 'Ristorante', sweet: 'Dolci', manga: 'Spot manga', gadget: 'Gadget', wagyu: 'Wagyu', gym: 'Palestra', activity: 'Attività', transport: 'Trasporto' };
    return m[t] || t;
  }
  function resLabel(r) {
    if (r === 'no') return 'No prenotazione';
    if (r === 'si') return 'SI prenotazione';
    if (r === 'online') return 'Prenotazione online';
    return '—';
  }
  function anyFilter() {
    return state.city !== null || state.day !== null || state.type !== null || state.search.trim() !== '';
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function mapQuery(p) {
    // per i POI con coordinate segnaposto meglio una ricerca per nome
    return [p.name, p.area, CITIES[p.city].label, 'Japan']
      .filter(s => s && !/online|giappone/i.test(s)).join(' ');
  }
  function mapLinkable(p) {
    if (p.coords && !p.approx) return true;
    return !!(p.area && !/^online$|^giappone$/i.test(p.area));
  }
  function mapsUrl(p) {
    const precise = p.coords && !p.approx;
    if (isIOS()) {
      return precise
        ? 'https://maps.apple.com/?ll=' + p.coords[0] + ',' + p.coords[1] + '&q=' + encodeURIComponent(p.name)
        : 'https://maps.apple.com/?q=' + encodeURIComponent(mapQuery(p));
    }
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(
      precise ? p.coords[0] + ',' + p.coords[1] : mapQuery(p)
    );
  }
  function mapsLabel() {
    return isIOS() ? 'Apri in Mappe' : 'Apri in Google Maps';
  }
  function mapAnchor(p, cls) {
    const a = document.createElement('a');
    a.className = cls || 'map-link';
    a.href = mapsUrl(p);
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = mapsLabel();
    return a;
  }
  function clearFilters() {
    state.city = null;
    state.day = null;
    state.type = null;
    state.search = '';
    render();
  }

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ---------- Riconoscimento data ----------
  function todayInfo() {
    const now = new Date();
    const t = localISO(now);
    const inTrip = t >= TRIP.start && t <= TRIP.end;
    const days = DAYS.filter(d => d.date === t);
    const wd = now.toLocaleDateString('it-IT', { weekday: 'long' });
    return { today: t, inTrip, days, weekday: wd };
  }
  function renderTodayBanner() {
    const info = todayInfo();
    const el = document.getElementById('today-banner');
    el.innerHTML = '';
    const dot = document.createElement('span'); dot.className = 'dot';
    el.appendChild(dot);
    const strong = document.createElement('strong');
    if (info.inTrip) {
      const d = info.days[0];
      strong.textContent = 'Oggi è ' + info.weekday + ' ' + fmtDayMonth(d.date) + ' — Day ' + d.d + ': ' + d.title;
    } else {
      strong.textContent = 'Oggi, ' + fmtDateIt(info.today, true) + ', sei fuori periodo (viaggio ' + fmtDateIt(TRIP.start) + ' → ' + fmtDateIt(TRIP.end) + ').';
    }
    el.appendChild(strong);
  }
  function autoSelectDay() {
    const info = todayInfo();
    if (info.inTrip && info.days.length) state.day = info.days[0].d;
  }

  // ---------- Filtri ----------
  function poiMatches(poi) {
    if (state.city && poi.city !== state.city) return false;
    if (state.day != null && poi.day !== state.day) return false;
    if (state.type && poi.type !== state.type) return false;
    const q = state.search.trim().toLowerCase();
    if (q) {
      const hay = [
        poi.name, poi.area || '', poi.details || '', poi.distance || '',
        typeLabel(poi.type), CITIES[poi.city].label, resLabel(poi.reservation)
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  let searchTimer;
  function renderFilters() {
    const el = document.getElementById('filters');
    el.innerHTML = '';

    // search
    const s = document.createElement('input');
    s.type = 'search';
    s.className = 'search';
    s.placeholder = 'Cerca (nome, zona, tipo, città)...';
    s.value = state.search;
    s.setAttribute('aria-label', 'Cerca eventi');
    s.oninput = () => {
      state.search = s.value;
      saveLS();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshContent, 160);
    };
    el.appendChild(s);

    const bar = document.createElement('div');
    bar.className = 'filter-bar';

    const dayOptions = DAYS.map(d => ({
      value: String(d.d),
      label: 'Day ' + d.d + ' · ' + fmtDayMonth(d.date)
    }));
    const types = [...new Set(POIS.map(p => p.type))]
      .map(t => ({ value: t, label: typeLabel(t) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'it'));

    bar.appendChild(filterSelect('f-city', 'Città', [
      { value: '', label: 'Tutte le città' },
      ...Object.keys(CITIES).map(k => ({ value: k, label: CITIES[k].label }))
    ], state.city || '', v => {
      state.city = v || null;
      applyFilters();
    }));

    bar.appendChild(filterSelect('f-day', 'Giorno', [
      { value: '', label: 'Tutti i giorni' },
      ...dayOptions
    ], state.day == null ? '' : String(state.day), v => {
      state.day = v === '' ? null : Number(v);
      applyFilters();
    }));

    bar.appendChild(filterSelect('f-type', 'Categoria', [
      { value: '', label: 'Tutte le categorie' },
      ...types
    ], state.type || '', v => {
      state.type = v || null;
      applyFilters();
    }, 'wide'));

    el.appendChild(bar);
  }
  function applyFilters() {
    // aggiorna solo lo stato visivo dei select e il contenuto:
    // niente re-render dei filtri, così il focus da tastiera resta
    [['f-city', state.city], ['f-day', state.day], ['f-type', state.type]]
      .forEach(([id, val]) => {
        const sel = document.getElementById(id);
        if (sel) sel.classList.toggle('has-value', val != null && val !== '' && val !== false);
      });
    refreshContent();
  }
  function filterSelect(id, label, options, value, onChange, extraClass) {
    const wrap = document.createElement('div');
    wrap.className = 'field' + (extraClass ? ' ' + extraClass : '');
    const lab = document.createElement('label');
    lab.className = 'filter-label';
    lab.htmlFor = id;
    lab.textContent = label;
    const sel = document.createElement('select');
    sel.id = id;
    sel.className = 'select' + (value ? ' has-value' : '');
    options.forEach(o => {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = o.label;
      sel.appendChild(op);
    });
    sel.value = value;
    sel.onchange = () => onChange(sel.value);
    wrap.appendChild(lab);
    wrap.appendChild(sel);
    return wrap;
  }

  // ---------- Render principale ----------
  function renderView() {
    if (state.view !== 'mappa') destroyMap();
    const v = document.getElementById('view');
    v.innerHTML = '';
    if (state.view === 'itinerario') renderItinerario(v);
    else if (state.view === 'mappa') renderMappa(v);
    else if (state.view === 'locali') renderLocali(v);
    else if (state.view === 'info') renderInfo(v);
    else if (state.view === 'budget') renderBudget(v);
    updateCount();
    updateBottomNav();
  }
  function render() {
    const isInfo = state.view === 'info';
    document.getElementById('filters').hidden = isInfo;
    document.getElementById('count').hidden = isInfo;
    if (!isInfo) renderFilters();
    renderTodayBanner();
    refreshContent();
  }
  function refreshContent() {
    // Se la mappa è già montata aggiorno solo i marker: niente flicker
    // e la posizione/zoom corrente viene mantenuta.
    if (state.view === 'mappa' && map) {
      const key = (state.city || '-') + '|' + (state.day == null ? '-' : state.day);
      const fit = key !== mapFitKey;
      mapFitKey = key;
      applyMapMarkers(fit);
      requestAnimationFrame(sizeMap); // i filtri possono cambiare l'altezza disponibile
      updateCount();
      updateBottomNav();
      return;
    }
    renderView();
  }
  function updateCount() {
    const el = document.getElementById('count');
    const txt = el.querySelector('.count-text');
    const reset = document.getElementById('reset-filters');
    const f = [];
    if (state.city) f.push(CITIES[state.city].label);
    if (state.day != null) f.push('Day ' + state.day);
    if (state.type) f.push(typeLabel(state.type));
    if (state.search.trim()) f.push('“' + state.search.trim() + '”');
    const suffix = f.length ? ' · ' + f.join(' · ') : '';

    if (state.view === 'info') {
      txt.textContent = 'Info pratiche per il viaggio';
    } else if (state.view === 'budget') {
      const n = POIS.filter(p => p.price && p.price.yen && poiMatches(p)).length;
      txt.textContent = n + (n === 1 ? ' voce di prezzo' : ' voci di prezzo') + suffix;
    } else {
      const n = POIS.filter(poiMatches).length;
      txt.textContent = n + (n === 1 ? ' risultato' : ' risultati') + suffix;
    }
    // sulla mappa il reset è già presente nell'overlay
    if (reset) reset.hidden = !anyFilter() || state.view === 'mappa';
  }
  function updateBottomNav() {
    document.querySelectorAll('.bottomnav button').forEach(b => {
      const on = b.dataset.view === state.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
  }

  // ---------- Itinerario (timeline giorni) ----------
  function renderItinerario(v) {
    const filtering = anyFilter();
    let showDays = DAYS.filter(d =>
      (state.day === null || d.d === state.day) &&
      (state.city === null || d.city === state.city)
    );
    // con un filtro attivo nasconde i giorni che non hanno tappe congrue
    if (filtering) {
      showDays = showDays.filter(d =>
        state.day === d.d || POIS.some(p => p.day === d.d && poiMatches(p))
      );
    }
    if (!showDays.length) {
      v.innerHTML = '<div class="empty">Nessun risultato. Prova a cambiare filtri o azzera la ricerca.</div>';
      return;
    }

    const todayDays = todayInfo().days.map(x => x.d);

    showDays.forEach(d => {
      // con un giorno selezionato il giorno è sempre aperto
      const open = state.day != null ? true
        : (state.expanded[d.d] !== undefined ? state.expanded[d.d] : filtering);
      const card = document.createElement('div');
      card.className = 'daycard' + (open ? ' open' : '') + (todayDays.includes(d.d) ? ' today' : '');
      card.dataset.day = d.d;

      const head = document.createElement('div');
      head.className = 'dayhead';
      head.setAttribute('role', 'button');
      head.setAttribute('tabindex', '0');
      head.setAttribute('aria-expanded', open ? 'true' : 'false');

      const num = document.createElement('span'); num.className = 'num'; num.textContent = d.d;
      const title = document.createElement('span'); title.className = 'title'; title.textContent = d.title;
      const date = document.createElement('span'); date.className = 'date'; date.textContent = fmtDateIt(d.date) + ' · ' + CITIES[d.city].label;
      const caret = document.createElement('span'); caret.className = 'caret'; caret.textContent = '▶';
      caret.setAttribute('aria-hidden', 'true');
      head.appendChild(num); head.appendChild(title); head.appendChild(date); head.appendChild(caret);

      head.onclick = () => { state.expanded[d.d] = !open; renderView(); };
      head.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); head.click(); }
      };

      const body = document.createElement('div'); body.className = 'daybody';
      if (open) {
        body.style.display = 'block';
        const pois = POIS.filter(p => p.day === d.d && poiMatches(p));
        if (!pois.length) {
          body.innerHTML = '<div class="empty">Nessuna tappa per questo giorno.</div>';
        } else {
          const ul = document.createElement('ul');
          pois.forEach(p => {
            const li = document.createElement('li');
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'linklike';
            go.textContent = typeLabel(p.type) + ': ' + p.name + (p.area ? ' · ' + p.area : '');
            go.onclick = () => gotoPoi(p.id);
            li.appendChild(go);
            ul.appendChild(li);
          });
          body.appendChild(ul);
        }
      } else {
        body.style.display = 'none';
      }

      card.appendChild(head);
      if (d.note) {
        const note = document.createElement('div');
        note.className = 'daynote';
        note.textContent = d.note;
        card.appendChild(note);
      }
      card.appendChild(body);
      v.appendChild(card);
    });
  }

  // ---------- Locali (griglia POI) ----------
  function renderLocali(v) {
    v.innerHTML = '';
    const list = POIS.filter(poiMatches);
    if (!list.length) { v.innerHTML = '<div class="empty">Nessun risultato. Prova a cambiare filtri o cerca.</div>'; return; }
    list.forEach(p => v.appendChild(poiCard(p)));
  }
  function poiCard(p) {
    const el = document.createElement('div'); el.className = 'poi'; el.id = 'poi-' + p.id;

    const head = document.createElement('div'); head.className = 'head';
    const info = document.createElement('div'); info.className = 'info';
    const name = document.createElement('div'); name.className = 'name'; name.textContent = p.name;
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = (p.area || '') + ' · ' + CITIES[p.city].label + ' · Day ' + p.day;
    info.appendChild(name); info.appendChild(meta);
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'jump';
    jump.textContent = 'Itinerario';
    jump.title = 'Apri questo evento nel giorno dell\'itinerario';
    jump.onclick = () => gotoDay(p.id);
    head.appendChild(info); head.appendChild(jump);
    el.appendChild(head);

    const badges = document.createElement('div'); badges.className = 'badges';
    badges.appendChild(badge(typeLabel(p.type), 'type'));
    badges.appendChild(badge(resLabel(p.reservation), 'res'));
    badges.appendChild(badge(p.city.toUpperCase(), 'city'));
    badges.appendChild(badge('Day ' + p.day, 'day'));
    el.appendChild(badges);

    const price = document.createElement('div'); price.className = 'price';
    price.innerHTML = '<span class="yen">' + esc(fmtPrice(p)) + '</span>';
    el.appendChild(price);

    const detail = document.createElement('div'); detail.className = 'detail';
    detail.innerHTML = '<span class="k">Dettagli:</span> ' + esc(p.details || '—')
      + (p.hours ? '<br><span class="k">Orari:</span> ' + esc(p.hours) : '')
      + (p.distance ? '<br><span class="k">Distanza:</span> ' + esc(p.distance) : '');
    el.appendChild(detail);

    if (p.approx) {
      const ap = document.createElement('div'); ap.className = 'approx-note';
      ap.textContent = 'Posizione sulla mappa approssimativa: apri in Mappe per quella esatta.';
      el.appendChild(ap);
    }
    if (mapLinkable(p)) {
      const acts = document.createElement('div'); acts.className = 'poi-actions';
      acts.appendChild(mapAnchor(p));
      el.appendChild(acts);
    }
    return el;
  }
  function badge(text, cls) {
    const b = document.createElement('span'); b.className = 'badge ' + (cls || ''); b.textContent = text; return b;
  }

  // ---------- Vai a POI / giorno (da mappa, timeline, card) ----------
  let highlightTimer;
  function flash(el, cls) {
    if (!el) return;
    clearTimeout(highlightTimer);
    el.classList.remove(cls);
    void el.offsetWidth; // riavvia l'animazione
    el.classList.add(cls);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    highlightTimer = setTimeout(() => el.classList.remove(cls), 2800);
  }

  function gotoPoi(id) {
    const p = poiById(id);
    if (!p) return;
    // se i filtri attuali nasconderebbero il POI, li azzero
    if (!poiMatches(p)) {
      state.city = null;
      state.day = null;
      state.type = null;
      state.search = '';
    }
    state.view = 'locali';
    render();
    requestAnimationFrame(() => {
      const el = document.getElementById('poi-' + id);
      if (!el) return;
      flash(el, 'highlight');
      toast('Aperto: ' + p.name);
    });
  }

  function gotoDay(id) {
    const p = poiById(id);
    if (!p) return;
    state.city = null;
    state.day = null;
    state.type = null;
    state.search = '';
    state.expanded[p.day] = true;
    state.view = 'itinerario';
    render();
    requestAnimationFrame(() => {
      const card = document.querySelector('.daycard[data-day="' + p.day + '"]');
      if (!card) return;
      flash(card, 'highlight');
      toast('Day ' + p.day + ' · ' + p.name);
    });
  }

  // ---------- Mappa (Leaflet) ----------
  let map = null;
  let markerLayer = null;
  let mapFitKey = null;
  let tileLayers = [];
  let tileErrors = 0;
  let tileProvider = 0; // indice del provider in uso (sessione)

  // Provider con fallback: OSM da file:// può rispondere 403 (tile usage
  // policy). Esri Dark Gray si adatta al tema; Street Map resta di riserva.
  const TILE_PROVIDERS = [
    {
      maxZoom: 16,
      layers: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          options: { maxZoom: 16, attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>' }
        },
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          options: { maxZoom: 16 }
        }
      ]
    },
    {
      maxZoom: 19,
      layers: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
          options: { maxZoom: 19, attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>' }
        }
      ]
    },
    {
      maxZoom: 19,
      layers: [
        {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }
        }
      ]
    }
  ];

  function removeTiles() {
    if (map) {
      tileLayers.forEach(l => { try { map.removeLayer(l); } catch (e) { /* noop */ } });
    }
    tileLayers = [];
  }

  function addTiles() {
    if (!map) return;
    removeTiles();
    const provider = TILE_PROVIDERS[tileProvider];
    const myProvider = tileProvider;
    tileErrors = 0;
    if (provider.maxZoom) map.setMaxZoom(provider.maxZoom);
    provider.layers.forEach((layerDef, idx) => {
      const layer = L.tileLayer(layerDef.url, layerDef.options);
      layer.on('tileerror', () => {
        if (idx !== 0 || tileProvider !== myProvider) return;
        tileErrors++;
        if (tileErrors >= 4 && tileProvider < TILE_PROVIDERS.length - 1) {
          tileProvider++;
          addTiles();
        }
      });
      layer.addTo(map);
      tileLayers.push(layer);
    });
  }

  function destroyMap() {
    if (map) {
      try { map.remove(); } catch (e) { /* già rimosso */ }
    }
    map = null;
    markerLayer = null;
    mapFitKey = null;
    tileLayers = [];
    tileErrors = 0;
  }

  function pinIcon(p) {
    return L.divIcon({
      className: 'pin-wrap' + (p.approx ? ' pin-wrap-approx' : ''),
      html: '<span class="pin pin-' + esc(p.city) + '"></span>',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      popupAnchor: [0, -14]
    });
  }

  function mapVisible() {
    return POIS.filter(p => p.coords && poiMatches(p));
  }

  function popupHtml(p) {
    return '<div class="popup-card">'
      + '<div class="t">' + esc(p.name) + '</div>'
      + '<div class="s">' + esc(typeLabel(p.type)) + ' · ' + esc(CITIES[p.city].label) + ' · Day ' + p.day + '</div>'
      + (p.details ? '<div class="s">' + esc(p.details) + '</div>' : '')
      + '<div class="s price-line">' + esc(fmtPrice(p)) + '</div>'
      + (p.approx ? '<div class="s approx-note">Posizione approssimativa.</div>' : '')
      + '<div class="popup-actions">'
      + '<button type="button" data-act="detail">Dettagli</button>'
      + '<button type="button" class="ghost" data-act="day">Itinerario</button>'
      + (mapLinkable(p)
        ? '<a class="ghost" href="' + esc(mapsUrl(p)) + '" target="_blank" rel="noopener">Mappe</a>'
        : '')
      + '</div></div>';
  }

  function renderMappa(v) {
    if (!window.L) {
      v.innerHTML = '<div class="empty">Mappa non disponibile: Leaflet non caricato.</div>';
      return;
    }
    destroyMap();

    const wrap = document.createElement('div'); wrap.className = 'map-wrap';
    const mapEl = document.createElement('div'); mapEl.id = 'map';
    const overlay = document.createElement('div'); overlay.className = 'map-overlay';
    wrap.appendChild(mapEl); wrap.appendChild(overlay);
    v.appendChild(wrap);

    map = L.map(mapEl, { zoomControl: true, attributionControl: true });
    map.setView([36.2, 138.0], 5);
    addTiles();
    markerLayer = L.layerGroup().addTo(map);

    mapFitKey = (state.city || '-') + '|' + (state.day == null ? '-' : state.day);
    applyMapMarkers(true);
    // adatta l'altezza allo spazio reale sopra la navbar e ricalcola il canvas
    requestAnimationFrame(sizeMap);
    setTimeout(sizeMap, 80);
  }

  function sizeMap() {
    const wrap = document.querySelector('.map-wrap');
    const nav = document.querySelector('.bottomnav');
    if (!wrap || !nav) return;
    const top = wrap.getBoundingClientRect().top;
    const avail = nav.getBoundingClientRect().top - top - 12;
    const h = Math.max(260, Math.min(avail, Math.round(window.innerHeight * 0.72)));
    wrap.style.height = h + 'px';
    if (map) map.invalidateSize();
  }

  function applyMapMarkers(fit) {
    const overlay = document.querySelector('.map-overlay');
    if (!map || !markerLayer || !overlay) return;
    markerLayer.clearLayers();

    const visible = mapVisible();

    // marker con coordinate identiche: li distribuiamo su un cerchio piccolo
    // per renderli tutti cliccabili (le coordinate sono approssimative).
    const groups = {};
    visible.forEach(p => {
      const k = p.coords[0].toFixed(4) + ',' + p.coords[1].toFixed(4);
      groups[k] = (groups[k] || 0) + 1;
    });
    const seen = {};

    visible.forEach(p => {
      const k = p.coords[0].toFixed(4) + ',' + p.coords[1].toFixed(4);
      const total = groups[k];
      let pos = p.coords;
      if (total > 1) {
        const i = (seen[k] == null) ? 0 : seen[k] + 1;
        seen[k] = i;
        // gruppi numerosi = coordinate segnaposto (es. 8 ristoranti allo
        // stesso punto): raggio ampio. Pochi duplicati = stesso luogo reale.
        const angle = (2 * Math.PI * i) / total - Math.PI / 2;
        const r = total >= 5 ? 0.007 : 0.0009;
        pos = [p.coords[0] + Math.sin(angle) * r, p.coords[1] + Math.cos(angle) * r];
      }

      const marker = L.marker(pos, { icon: pinIcon(p), title: p.name, alt: p.name });
      marker.bindPopup(popupHtml(p), { maxWidth: 280, closeButton: true, autoPan: true });
      marker.on('popupopen', e => {
        if (marker.getElement()) marker.getElement().classList.add('marker-active');
        const root = e.popup.getElement();
        if (!root) return;
        const detailBtn = root.querySelector('[data-act="detail"]');
        const dayBtn = root.querySelector('[data-act="day"]');
        if (detailBtn) detailBtn.onclick = () => { map.closePopup(); gotoPoi(p.id); };
        if (dayBtn) dayBtn.onclick = () => { map.closePopup(); gotoDay(p.id); };
      });
      marker.on('popupclose', () => {
        if (marker.getElement()) marker.getElement().classList.remove('marker-active');
      });
      marker.addTo(markerLayer);
    });

    renderMapOverlay(overlay, visible);
    if (fit) fitMap(visible);
  }

  function fitMap(list) {
    if (!map) return;
    if (!list.length) { map.setView([36.2, 138.0], 5); return; }
    if (list.length === 1) { map.setView(list[0].coords, 12); return; }
    const bounds = L.latLngBounds(list.map(p => p.coords));
    map.fitBounds(bounds, { padding: [34, 34], maxZoom: 12 });
  }

  function renderMapOverlay(ov, visible) {
    ov.innerHTML = '';

    const legend = document.createElement('div'); legend.className = 'map-pill legend';
    ['kyoto', 'osaka', 'tokyo'].forEach(c => {
      const item = document.createElement('span'); item.className = 'legend-item';
      const dot = document.createElement('span'); dot.className = 'legend-dot pin-' + c;
      const lab = document.createElement('span'); lab.textContent = CITIES[c].label;
      item.appendChild(dot); item.appendChild(lab);
      legend.appendChild(item);
    });
    ov.appendChild(legend);

    const bar = document.createElement('div'); bar.className = 'map-pill';
    const count = document.createElement('span');
    count.style.fontWeight = '700';
    count.textContent = visible.length + (visible.length === 1 ? ' evento' : ' eventi');
    const missing = POIS.filter(poiMatches).length - visible.length;
    if (missing > 0) {
      const note = document.createElement('span');
      note.className = 'map-note';
      note.textContent = '+' + missing + ' senza coordinate';
      bar.appendChild(count); bar.appendChild(note);
    } else {
      bar.appendChild(count);
    }
    const fitBtn = document.createElement('button');
    fitBtn.type = 'button';
    fitBtn.textContent = 'Adatta';
    fitBtn.title = 'Inquadra tutti gli eventi visibili';
    fitBtn.onclick = () => fitMap(mapVisible());
    bar.appendChild(fitBtn);
    ov.appendChild(bar);

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'map-pill map-empty';
      empty.textContent = 'Nessun evento con questi filtri';
      ov.appendChild(empty);
    }

    if (anyFilter()) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'map-pill map-reset';
      reset.textContent = '✕ Azzera filtri';
      reset.onclick = clearFilters;
      ov.appendChild(reset);
    }
  }

  // ---------- Info pratiche ----------
  const INFO_SECTIONS = [
    {
      title: 'Trasporti',
      items: [
        'Carta IC (Suica/PASMO/ICOCA) per metro, treni e bus: si ricarica alle macchinette e si passa al tornello.',
        'Su iPhone puoi aggiungere Suica a Wallet: verifica che la carta usata per la ricarica sia accettata.',
        'JR Pass 7 giorni: copre il tratto Kyoto→Osaka→Tokyo. Prenota i posti Shinkansen alle macchinette o allo sportello.',
        'Evita metro e treni tra le 8-9 e le 17-19: è l\'ora di punta.'
      ]
    },
    {
      title: 'Soldi e pagamenti',
      items: [
        'Tieni contanti per i locali piccoli; preleva ai 7-Eleven o agli ATM Japan Post.',
        'VISA/AMEX e contactless funzionano nei grandi esercizi; alcuni ristoranti accettano solo contanti.',
        'Tax-free su acquisti oltre 5.000¥: mostra il passaporto alla cassa.',
        'La mancia non si usa: lasciarla può creare imbarazzo.'
      ]
    },
    {
      title: 'Connettività',
      items: [
        'eSIM dati o pocket Wi-Fi prima di partire: il Wi-Fi pubblico è diffuso ma non sempre affidabile.',
        'Questa guida resta consultabile offline una volta installata dalla Home; la mappa richiede connessione.',
        'Scarica le mappe offline di Kyoto, Osaka e Tokyo nell\'app Mappe prima di uscire.'
      ]
    },
    {
      title: 'Dicembre: meteo e orari',
      items: [
        'Temperature 0-10°C: strati, giacca calda e scarpe comode. Kyoto è più fredda di Tokyo.',
        'Tramonta verso le 16:30: metti templi, parchi e foto con la luce al mattino.',
        'Gli orari invernali possono essere più corti: controlla l\'ultimo ingresso dei templi.',
        'Porta un ombrello pieghevole: piove poco, ma può capitare.'
      ]
    },
    {
      title: 'Emergenze',
      items: [
        'Polizia 110 · Ambulanza e pompieri 119.',
        'Assicurazione di viaggio: tieni numero e polizza sul telefono.',
        'Farmacie: cerca il carattere 薬; per medicine comuni chiedi al personale.',
        'Ambasciata d\'Italia a Tokyo: numeri e orari aggiornati su esteri.it.'
      ]
    },
    {
      title: 'Etichetta e pratica',
      items: [
        'Voce bassa sui treni e niente telefonate; non si mangia camminando.',
        'Pochi cestini: porta con te i rifiuti e separali.',
        'In templi e case tradizionali ci si toglie le scarpe: calzini puliti.',
        'Bagagli: locker nelle stazioni; spedizione hotel→hotel (takkyubin) da ~2.000¥ per valigia.'
      ]
    },
    {
      title: 'Frasi utili',
      items: [
        'Sumimasen — scusi / permesso',
        'Arigatō gozaimasu — grazie',
        'Ikura desu ka? — quanto costa?',
        'Eigo no menyū wa arimasu ka? — c\'è un menu in inglese?',
        'Toire wa doko desu ka? — dov\'è il bagno?'
      ]
    }
  ];

  function renderInfo(v) {
    v.innerHTML = '';

    const intro = document.createElement('p');
    intro.className = 'info-intro';
    intro.textContent = 'Quello che serve sapere oltre all\'itinerario. Regole, orari e prezzi possono cambiare: verifica sempre sul posto.';
    v.appendChild(intro);

    INFO_SECTIONS.forEach(sec => {
      const card = document.createElement('section');
      card.className = 'info-card';
      const h = document.createElement('h3');
      h.textContent = sec.title;
      card.appendChild(h);
      const ul = document.createElement('ul');
      sec.items.forEach(text => {
        const li = document.createElement('li');
        li.textContent = text;
        ul.appendChild(li);
      });
      card.appendChild(ul);
      v.appendChild(card);
    });

    const toBook = POIS
      .filter(p => p.reservation === 'si' || p.reservation === 'online')
      .sort((a, b) => a.day - b.day);
    if (toBook.length) {
      const card = document.createElement('section');
      card.className = 'info-card';
      const h = document.createElement('h3');
      h.textContent = 'Prenotazioni da fare';
      card.appendChild(h);
      const sub = document.createElement('p');
      sub.className = 'info-sub';
      sub.textContent = 'Locali e biglietti segnati come “prenotazione sì/online”. Prenota con qualche settimana di anticipo.';
      card.appendChild(sub);

      const list = document.createElement('ul');
      list.className = 'info-bookings';
      toBook.forEach(p => {
        const li = document.createElement('li');
        const wrap = document.createElement('div');
        wrap.className = 'booking-text';
        const name = document.createElement('strong');
        name.textContent = p.name;
        const meta = document.createElement('span');
        meta.className = 'booking-meta';
        meta.textContent = 'Day ' + p.day + ' · ' + CITIES[p.city].label + ' · ' + resLabel(p.reservation);
        wrap.appendChild(name);
        wrap.appendChild(meta);
        li.appendChild(wrap);
        if (mapLinkable(p)) {
          const a = mapAnchor(p, 'booking-map');
          a.textContent = 'Mappa';
          li.appendChild(a);
        }
        list.appendChild(li);
      });
      card.appendChild(list);
      v.appendChild(card);
    }

    const note = document.createElement('p');
    note.className = 'info-note';
    note.textContent = 'Le coordinate di alcune schede locali sono approssimative: nella card usa “Apri in Mappe” per la posizione esatta.';
    v.appendChild(note);
  }

  // ---------- Budget ----------
  function renderBudget(v) {
    v.innerHTML = '';
    const items = POIS.filter(p => p.price && p.price.yen && poiMatches(p))
      .sort((a, b) => b.price.yen - a.price.yen);
    if (!items.length) {
      v.innerHTML = '<div class="empty">Nessun locale con prezzo per i filtri attuali.</div>';
      return;
    }

    const totalEl = document.createElement('div'); totalEl.className = 'total';
    function refreshTotal() {
      // il totale considera tutte le voci selezionate, anche se i filtri
      // ne nascondono alcune nella lista
      const sel = POIS.filter(p => p.price && p.price.yen && state.budget[p.id]);
      const per = sel.reduce((s, p) => s + p.price.yen, 0);
      const all = per * TRIP.people;
      totalEl.innerHTML = '<span class="big">' + per + '¥</span>'
        + ' <span class="eur">' + fmtEur(per) + ' a persona</span>'
        + (TRIP.people > 1 ? '<span class="eur"> · ' + all + '¥ (' + fmtEur(all) + ') per ' + TRIP.people + ' persone</span>' : '')
        + '<span class="eur"> · ' + sel.length + ' selezionati</span>';
    }

    items.forEach(p => {
      const row = document.createElement('div'); row.className = 'budget-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!state.budget[p.id];
      cb.setAttribute('aria-label', 'Includi nel budget: ' + p.name);
      cb.onchange = () => {
        state.budget[p.id] = cb.checked;
        saveLS();
        refreshTotal();
        toast((cb.checked ? 'Aggiunto al budget: ' : 'Rimosso dal budget: ') + p.name);
      };
      const name = document.createElement('span'); name.className = 'name';
      name.innerHTML = esc(p.name) + ' <small>· ' + esc(CITIES[p.city].label) + '</small>';
      const yen = document.createElement('span'); yen.className = 'yen';
      yen.textContent = p.price.yen + '¥ (' + fmtEur(p.price.yen) + ')';
      row.appendChild(cb); row.appendChild(name); row.appendChild(yen);
      v.appendChild(row);
    });

    v.appendChild(totalEl);
    refreshTotal();
  }

  // ---------- Init ----------
  function init() {
    loadLS();
    document.documentElement.setAttribute('data-theme', state.theme);

    document.querySelectorAll('.bottomnav button').forEach(b => {
      b.onclick = () => {
        if (state.view === b.dataset.view) return;
        state.view = b.dataset.view;
        render();
      };
    });

    const resetBtn = document.getElementById('reset-filters');
    if (resetBtn) resetBtn.onclick = clearFilters;

    // offline/PWA: attivo solo quando la guida è servita via http(s).
    // Da file:// il service worker non è disponibile e l'app funziona come prima.
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    window.addEventListener('resize', () => { if (map) sizeMap(); });

    autoSelectDay();
    render();
  }
  document.addEventListener('DOMContentLoaded', init);
})();
