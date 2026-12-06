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
    budget: {}, // poiId -> bool
    pos: null, // [lat, lng] dell'utente, solo in memoria
    posAcc: 0 // precisione stimata in metri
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
    const m = {
      hotel: 'Hotel', shrine: 'Santuario', food: 'Ristorante', sweet: 'Dolci',
      manga: 'Spot manga', gadget: 'Gadget', wagyu: 'Wagyu', gym: 'Palestra',
      activity: 'Attività', transport: 'Trasporto', shopping: 'Shopping', bar: 'Bar'
    };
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
          const addList = (items, optionalList) => {
            if (!items.length) return;
            const ul = document.createElement('ul');
            if (optionalList) ul.className = 'optional-list';
            items.forEach(p => {
              const li = document.createElement('li');
              const go = document.createElement('button');
              go.type = 'button';
              go.className = 'linklike';
              go.setAttribute('aria-label', 'Apri la scheda di ' + p.name + ' (' + typeLabel(p.type) + ')');

              const text = document.createElement('span'); text.className = 'll-text';
              const type = document.createElement('span'); type.className = 'll-type'; type.textContent = typeLabel(p.type);
              const name = document.createElement('span'); name.className = 'll-name'; name.textContent = p.name;
              text.appendChild(type); text.appendChild(name);
              if (p.area) {
                const area = document.createElement('span'); area.className = 'll-area'; area.textContent = ' · ' + p.area;
                text.appendChild(area);
              }

              const chev = document.createElement('span');
              chev.className = 'll-chev';
              chev.setAttribute('aria-hidden', 'true');
              chev.textContent = '›';

              go.appendChild(text);
              go.appendChild(chev);
              go.onclick = () => gotoPoi(p.id);
              li.appendChild(go);
              ul.appendChild(li);
            });
            body.appendChild(ul);
          };
          // Le tappe del piano vengono prima; i suggerimenti/opzionali in fondo.
          addList(pois.filter(p => !p.optional), false);
          const extras = pois.filter(p => p.optional);
          if (extras.length) {
            const lab = document.createElement('div');
            lab.className = 'day-extra-label';
            lab.textContent = 'Suggerimenti / opzionali';
            body.appendChild(lab);
            addList(extras, true);
          }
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
    refreshDistances();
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
    badges.appendChild(badge(p.booked ? 'Prenotato' : resLabel(p.reservation), 'res'));
    if (p.optional) badges.appendChild(badge('Opzionale', 'opt'));
    badges.appendChild(badge(p.city.toUpperCase(), 'city'));
    badges.appendChild(badge('Day ' + p.day, 'day'));
    el.appendChild(badges);

    // Riempito solo quando la posizione è nota (vedi refreshDistances).
    const dist = document.createElement('div');
    dist.className = 'dist';
    dist.setAttribute('data-dist-for', p.id);
    el.appendChild(dist);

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
  let mapRenderer = null;
  let markerLayer = null;
  let userLayer = null; // posizione utente: separato, non viene svuotato dai filtri
  let mapFitKey = null;
  let tileLayers = [];
  let tileErrors = 0;
  let tileProvider = 0; // indice del provider in uso (sessione)
  let watchId = null; // watchPosition attivo
  let mapStatusTimer = null;

  // Provider con fallback, un solo layer per provider: meno richieste e meno
  // lavoro sul telefono rispetto a base + etichette sovrapposte.
  // Esri Dark Gray è senza etichette ma leggero e affidabile; Street/OSM sono
  // di riserva. (CARTO ora richiede API key: senza, mostra un watermark.)
  const TILE_PROVIDERS = [
    {
      maxZoom: 16,
      layers: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 16,
            updateWhenIdle: true,
            keepBuffer: 1,
            attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>'
          }
        }
      ]
    },
    {
      maxZoom: 19,
      layers: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 1,
            attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>'
          }
        }
      ]
    },
    {
      maxZoom: 19,
      layers: [
        {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: {
            maxZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 1,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          }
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
    let providerLoaded = 0;
    if (provider.maxZoom) map.setMaxZoom(provider.maxZoom);
    provider.layers.forEach((layerDef, idx) => {
      const layer = L.tileLayer(layerDef.url, layerDef.options);
      layer.on('tileload', () => {
        if (tileProvider !== myProvider) return;
        providerLoaded++;
        tileErrors = 0; // il provider risponde: gli errori erano sporadici
      });
      layer.on('tileerror', () => {
        // Non cambiare provider per pochi errori transitori: fallback solo
        // se il provider non ha caricato nemmeno un tile.
        if (idx !== 0 || tileProvider !== myProvider || providerLoaded > 0) return;
        tileErrors++;
        if (tileErrors >= 6 && tileProvider < TILE_PROVIDERS.length - 1) {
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
    mapRenderer = null;
    markerLayer = null;
    userLayer = null;
    mapFitKey = null;
    tileLayers = [];
    tileErrors = 0;
  }

  function mapVisible() {
    return POIS.filter(p => p.coords && poiMatches(p));
  }

  function popupHtml(p) {
    return '<div class="popup-card">'
      + '<div class="t">' + esc(p.name) + '</div>'
      + '<div class="s">' + esc(typeLabel(p.type)) + ' · ' + esc(CITIES[p.city].label) + ' · Day ' + p.day
      + (p.booked ? ' · <strong>prenotato</strong>' : '')
      + (p.optional ? ' · opzionale' : '') + '</div>'
      + (p.details ? '<div class="s">' + esc(p.details) + '</div>' : '')
      + '<div class="s price-line">' + esc(fmtPrice(p)) + '</div>'
      + '<div class="s dist-line" data-dist-for="' + esc(p.id) + '"></div>'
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

    map = L.map(mapEl, {
      zoomControl: true,
      attributionControl: true,
      preferCanvas: true,
      // Lo zoom resta animato (più naturale) e il pinch segue le dita:
      // niente "scatti" a step al rilascio.
      zoomAnimation: true,
      // zoomSnap 0 = alla fine del pinch si resta esattamente al livello
      // raggiunto con le dita, senza saltare al livello intero successivo
      // (era questo salto a sembrare "sfasato" rispetto al gesto).
      zoomSnap: 0,
      // il fade dei tile aggiunge lavoro inutile su mobile
      fadeAnimation: false,
      markerZoomAnimation: false,
      // ai limiti di zoom non "rimbalza", così il gesto resta allineato
      bounceAtZoomLimits: false
    });
    mapRenderer = L.canvas({ padding: 0.35 });
    map.setView([36.2, 138.0], 5);
    addTiles();
    markerLayer = L.layerGroup().addTo(map);
    userLayer = L.layerGroup().addTo(map);
    if (state.pos) drawUserLocation(false);

    // Se un ridimensionamento arriva durante il pinch, lo rimandiamo a gesto
    // finito: cambiare altezza/centro sotto le dita sembra uno sfasamento.
    map.on('zoomend moveend', () => { if (sizeMapPending) sizeMap(); });

    mapFitKey = (state.city || '-') + '|' + (state.day == null ? '-' : state.day);
    applyMapMarkers(true);
    // adatta l'altezza allo spazio reale sopra la navbar e ricalcola il canvas
    requestAnimationFrame(sizeMap);
    setTimeout(sizeMap, 80);
  }

  let sizeMapPending = false;

  function sizeMap() {
    const wrap = document.querySelector('.map-wrap');
    const nav = document.querySelector('.bottomnav');
    if (!wrap || !nav) return;
    if (map && map._touchZoom && map._touchZoom._zooming) {
      sizeMapPending = true;
      return;
    }
    const top = wrap.getBoundingClientRect().top;
    const avail = nav.getBoundingClientRect().top - top - 12;
    const h = Math.max(260, Math.min(avail, Math.round(window.innerHeight * 0.72)));
    if (Math.abs(wrap.offsetHeight - h) > 1) wrap.style.height = h + 'px';
    if (map) map.invalidateSize();
    sizeMapPending = false;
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

      // CircleMarker su canvas: molti meno nodi DOM rispetto ai pin HTML,
      // quindi pan/zoom più fluidi anche con tutti i POI visibili.
      const marker = L.circleMarker(pos, {
        renderer: mapRenderer,
        radius: 8,
        color: '#ffffff',
        weight: 2,
        opacity: 0.95,
        fillColor: CITIES[p.city].color,
        fillOpacity: p.optional ? 0.72 : 1
      });
      marker.bindPopup(popupHtml(p), { maxWidth: 280, closeButton: true, autoPan: true });
      marker.on('popupopen', e => {
        marker.setStyle({ radius: 11, weight: 3 });
        if (marker.bringToFront) marker.bringToFront();
        const root = e.popup.getElement();
        if (!root) return;
        const detailBtn = root.querySelector('[data-act="detail"]');
        const dayBtn = root.querySelector('[data-act="day"]');
        if (detailBtn) detailBtn.onclick = () => { map.closePopup(); gotoPoi(p.id); };
        if (dayBtn) dayBtn.onclick = () => { map.closePopup(); gotoDay(p.id); };
        refreshDistances();
      });
      marker.on('popupclose', () => {
        marker.setStyle({ radius: 8, weight: 2 });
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

  // ---------- Posizione utente e distanze ----------
  function fmtDist(m) {
    if (!isFinite(m)) return '';
    if (m < 1000) return Math.max(10, Math.round(m / 10) * 10) + ' m';
    const km = m / 1000;
    return (km < 10 ? km.toFixed(1) : String(Math.round(km))).replace('.', ',') + ' km';
  }

  function refreshDistances() {
    if (!window.L) return;
    const nodes = document.querySelectorAll('[data-dist-for]');
    if (!nodes.length) return;
    const here = state.pos ? L.latLng(state.pos[0], state.pos[1]) : null;
    nodes.forEach(el => {
      const p = poiById(el.getAttribute('data-dist-for'));
      if (!here || !p || !p.coords) { el.textContent = ''; return; }
      const m = here.distanceTo(L.latLng(p.coords[0], p.coords[1]));
      el.textContent = '≈ ' + fmtDist(m) + ' da te';
    });
  }

  function drawUserLocation(center) {
    if (!map || !state.pos) return;
    if (!userLayer) userLayer = L.layerGroup().addTo(map);
    userLayer.clearLayers();
    const here = L.latLng(state.pos[0], state.pos[1]);
    const acc = Math.max(15, Math.round(state.posAcc || 0));
    L.circle(here, {
      renderer: mapRenderer,
      radius: acc,
      color: '#2f7cf6', weight: 1, opacity: .55,
      fillColor: '#2f7cf6', fillOpacity: .12,
      interactive: false
    }).addTo(userLayer);
    L.circleMarker(here, {
      renderer: mapRenderer,
      radius: 7, color: '#ffffff', weight: 3, opacity: 1,
      fillColor: '#2f7cf6', fillOpacity: 1,
      interactive: false
    }).addTo(userLayer);
    if (center) map.setView(here, Math.max(map.getZoom(), 15), { animate: true });
  }

  function updateLocatePill() {
    const btn = document.querySelector('.map-locate');
    if (!btn) return;
    btn.classList.toggle('on', !!state.pos);
    btn.textContent = state.pos ? '◎ Tu' : '◎ Posizione';
    btn.title = state.pos
      ? 'Centra la mappa sulla tua posizione'
      : 'Mostra la tua posizione e le distanze dalle tappe';
  }

  function centerOnUser() {
    if (!map || !state.pos) return;
    map.setView(state.pos, Math.max(map.getZoom(), 15), { animate: true });
  }

  function mapStatus(msg) {
    const ov = document.querySelector('.map-overlay');
    if (!ov) return;
    let el = ov.querySelector('.map-status');
    if (!el) {
      el = document.createElement('div');
      el.className = 'map-pill map-status';
      ov.appendChild(el);
    }
    el.textContent = msg;
    clearTimeout(mapStatusTimer);
    mapStatusTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 5000);
  }

  function onPosition(pos) {
    const first = !state.pos;
    state.pos = [pos.coords.latitude, pos.coords.longitude];
    state.posAcc = pos.coords.accuracy || 0;
    refreshDistances();
    updateLocatePill();
    if (!map) return;
    drawUserLocation(first);
    if (first) mapStatus('Posizione trovata · precisione ±' + Math.round(state.posAcc) + ' m');
  }

  function onPositionError(err) {
    const code = err && err.code;
    if (code === 1) {
      mapStatus('Permesso posizione negato.');
      if (watchId != null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    } else if (code === 3) {
      mapStatus('GPS: tempo scaduto, riprovo…');
    } else {
      mapStatus('Posizione non disponibile.');
    }
  }

  function startLocate() {
    if (!('geolocation' in navigator)) {
      mapStatus('Questo browser non supporta la posizione.');
      return;
    }
    if (!window.isSecureContext) {
      mapStatus('La posizione funziona solo su HTTPS (o localhost).');
      return;
    }
    if (watchId != null) {
      mapStatus('Sto cercando il segnale GPS…');
      return;
    }
    mapStatus('Sto cercando la posizione…');
    watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 20000
    });
  }

  function renderMapOverlay(ov, visible) {
    ov.innerHTML = '';

    // Riga in alto: "Adatta" subito a sinistra della legenda delle città.
    const topRow = document.createElement('div'); topRow.className = 'map-toprow';
    const fitBtn = document.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'map-pill map-fit';
    fitBtn.textContent = '⤢ Adatta';
    fitBtn.title = 'Inquadra tutti gli eventi visibili';
    fitBtn.setAttribute('aria-label', fitBtn.title);
    fitBtn.onclick = () => fitMap(mapVisible());
    topRow.appendChild(fitBtn);

    const legend = document.createElement('div'); legend.className = 'map-pill legend';
    ['kyoto', 'osaka', 'tokyo'].forEach(c => {
      const item = document.createElement('span'); item.className = 'legend-item';
      const dot = document.createElement('span'); dot.className = 'legend-dot pin-' + c;
      const lab = document.createElement('span'); lab.textContent = CITIES[c].label;
      item.appendChild(dot); item.appendChild(lab);
      legend.appendChild(item);
    });
    topRow.appendChild(legend);
    ov.appendChild(topRow);

    // Posizione utente: parte solo su tocco, mai in automatico all'apertura.
    const locBtn = document.createElement('button');
    locBtn.type = 'button';
    locBtn.className = 'map-pill map-locate' + (state.pos ? ' on' : '');
    locBtn.textContent = state.pos ? '◎ Tu' : '◎ Posizione';
    locBtn.title = state.pos
      ? 'Centra la mappa sulla tua posizione'
      : 'Mostra la tua posizione e le distanze dalle tappe';
    locBtn.setAttribute('aria-label', locBtn.title);
    locBtn.onclick = () => { if (state.pos) centerOnUser(); else startLocate(); };
    ov.appendChild(locBtn);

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
      title: "Trasporti",
      items: [
        "KIX → Kyoto (8/12): JR Haruka Express diretto ~75 min, 2.700¥ tariffa visitatori con passaporto (altrimenti ~3.000¥). Ultimo Haruka 22:16.",
        "Kyoto → Osaka (12/12): JR Special Rapid ~30 min (~800¥) oppure Kintetsu Kawaramachi → Namba ~50 min (~410¥).",
        "Osaka → Tokyo (14/12): Nozomi 14:30 Shin-Osaka → Tokyo, ~14.520¥ a persona, Fuji sulla sinistra. Comprare in anticipo.",
        "Shinjuku → Haneda (19/12): Keikyu 45 min, 600¥. Shinjuku → Narita: Oedo Line + Skyliner 50 min, 2.570¥.",
        "IC card (Suica/PASMO/ICOCA): 500¥ di deposito, si compra a KIX o Kyoto Station; funziona su metro e JR locali. Il Nozomi NON è coperto dall'IC card: biglietto separato.",
        "Evita metro e treni tra le 8-9 e le 17-19: è l'ora di punta."
      ]
    },
    {
      title: "Santuari e templi",
      items: [
        "Fushimi Inari (Kyoto): santuario shintoista Inari; omaggio con moneta, viale dei torii. Ingresso gratis; offerte 5-10¥. Non toccare statue/fuochi, niente cibo, foto vietate in alcuni padiglioni.",
        "Yasaka (Gion): santuario shintoista; lanterne serali. Ingresso gratis.",
        "Meiji Jingu (Tokyo): santuario shintoista (jingu); omikuji, silenzio. Ingresso gratis.",
        "Sensō-ji (Asakusa): tempio buddhista; incenso, offerte, ema. Ingresso gratis; ema ~500¥.",
        "Kinkaku-ji (Kyoto): tempio buddhista zen; padiglione dorato + giardino. Ingresso 500¥.",
        "Todai-ji (Nara): tempio buddhista; Grande Buddha. Ingresso gratis (secondo il PDF).",
        "Kasuga Taisha (Nara): santuario shintoista; viale delle lanterne. Ingresso gratis.",
        "Kiyomizu-dera (Kyoto): tempio buddhista; vista sulla città. Ingresso 500¥.",
        "Regola generale: cappello via, scarpe via nei padiglioni, moneta = offerta non mancia, silenzio, niente cibo/bevande, niente foto invadenti."
      ]
    },
    {
      title: "Come comportarsi in Giappone",
      items: [
        "Saluti: inchino o 'condo' (mani unite); non toccare persone estranee.",
        "Scarpe: toglierle in case, templi e loft; ciabatte nei bagni pubblici.",
        "Rifiuti: pochi cestini; portarli con sé e separare il riciclo.",
        "Treni: silenzio, niente telefonate, fare spazio e rispettare le file.",
        "Mance: non previste; moneta nei templi = offerta.",
        "Foto di persone: chiedere permesso; evitare foto di minori.",
        "Tabacco: vietato in molti locali; fumare solo in aree designate. Mangiare camminando è scortese.",
        "Tatami: scarpe via; salire solo se invitati. Geisha/maiko: chiedere permesso prima di fotografare.",
        "Contanti: ancora comuni in piccoli negozi, templi e bar Golden Gai; carte nei grandi store. Alcol sui treni: non consumare."
      ]
    },
    {
      title: "Bagaglio: cosa portare",
      items: [
        "Adattatore Type A (presa giapponese 100V) + power bank ≤100 Wh a mano.",
        "eSIM (attiva all'atterraggio) + IC card (Suica/ICOCA, 500¥ di deposito).",
        "Contanti 10.000-20.000¥ per i bar Golden Gai (contanti only).",
        "Passaporto (necessario per tax-free e IC card).",
        "Maglie termiche, calze, guanti, sciarpa (Kyoto 2-8°C, Tokyo 5-12°C).",
        "Scarpe impermeabili comode; cosmetici/skincare.",
        "Coltelli in stiva (≤6 cm; quelli di Tower Knives da portare a casa).",
        "Liquidi ≤100 ml a mano; batterie ≤100 Wh a mano."
      ]
    },
    {
      title: "Bagaglio: cosa NON portare",
      items: [
        "Pirotecnici; accendini >1; liquidi >100 ml a mano.",
        "Batterie >100 Wh a mano; lame >6 cm a mano.",
        "Sigarette elettroniche in stiva (vietate)."
      ]
    },
    {
      title: "Gadget nerd e Silent Hill",
      items: [
        "Nendoroid Hinako (SH2) 6.900¥; Bubble Head Nurse ~5.700¥; Fox Mask SH f 7.200¥ (preorder marzo 2027). AmiAmi, Radio Kaikan, Mandarake.",
        "Gecco 1/6: Hinako 69.800¥, Sakura Head 54.780¥, Kashimashi 49.800¥ (online JP).",
        "Fangamer Japan in GiGO (Shibuya, 29-4 Udagawa-cho, Zen Mall 1F, 10:00-23:30): T-shirt 4.500¥, hoodie 7.100¥, peluche 4.700¥, pin 1.600¥, keychain 2.000¥. Undertale, OMORI, Yume Nikki.",
        "Super Potato (Akihabara): giochi usati/nuovi SH, console. Mandarake (Akihabara + Nakano): figure/manga/anime SH.",
        "Radio Kaikan (Akihabara): Astop 2F, Kaiyodo 5F, Volks 8F. AmiAmi: Radio Kaikan 4F + Nakano. Nakano Broadway: anime/manga usato.",
        "KotoBukiya / BEEP / GameStation (Akihabara/Nakano): partner Fangamer; nessuna info prezzi."
      ]
    },
    {
      title: "Wagyu e Kobe: alternative",
      items: [
        "ARAGAWA (Tokyo, Shimbashi): dinner 60.000-80.000¥ +12%; prenotazione online fino a 3 mesi prima.",
        "Ginza Hirayama (Tokyo): lunch 54.450¥; dinner 80.000-100.000¥; tel 03-6264-0688.",
        "Teppanyaki Niyama (Kyoto): dinner 8.000-10.000¥; byFood/autoreserve o tel 075-744-0911.",
        "Mouriya Gion (Kyoto): lunch sirloin Kobe 21.000¥; dinner 24.500-30.000¥; TableCheck/tel.",
        "Matsumiya (Osaka): omakase kaiseki, solo prenotazione tel +81 6-6624-9910; prezzo non pubblicato.",
        "Yoroniku (Tokyo): corsi 13.300-21.500¥; byFood/autoreserve.",
        "Kobe Steak Ishida Ginza (Tokyo): 13.000-25.000¥; tel 03-6228-5829.",
        "Wagyu Tokku (Kabukicho): cena 10.000-15.000¥; pranzo 4.000-5.000¥; online 24h tel 050-5600-3768.",
        "Nota: i Boss non erano soddisfatti di Chikarayama, Kobe Gyu Pontocho Noichi, Jumbo Shirokane e Shinjuku Ryuen. Le alternative sopra sono più premium."
      ]
    },
    {
      title: "Spot manga + luogo reale",
      items: [
        "Demon Slayer: Kaminarimon + Nakamise + Sensō-ji (Asakusa), 18/12. Foto al portone con manga, in mattinata.",
        "Jujutsu Kaisen: Shibuya Scramble Crossing / 109, 16/12. Foto al crossing con 109 sullo sfondo.",
        "Death Note: Shibuya Crossing + Hachiko Square + 109, 16/12.",
        "Your Name: scalinata di Suga Shrine (Shinjuku), 15/12 o 18/12.",
        "Naruto: bosco di bambù di Arashiyama (opzionale, non in programma).",
        "One Piece: Fuji TV HQ + waterfront di Odaiba (opzionale; il Baratie è chiuso).",
        "Attack on Titan: nessun luogo reale permanente a Shinjuku (solo banner LED temporaneo nel 2021).",
        "Fullmetal Alchemist: mondo fittizio; Studio Bones (Suginami) non è una scena visitabile.",
        "Evangelion: Hakone-Yumoto / Lake Ashi (opzionale, gita di 1 giorno)."
      ]
    },
    {
      title: "Hajime no Ippo: JB Sports Boxing Gym",
      items: [
        "Umejima 3-11-19, Adachi-ku, Tokyo 121-0816. Tel 03-3849-2211.",
        "Palestra reale di Hajime no Ippo, gestita da Joji Morikawa; statua di Takamura sul tetto, original art e firma.",
        "Visita gratuita (sightseeing), lun-sab 13:00-19:00; chiuso dom/holiday/giorni di gara.",
        "Allenamento visitatori opzionale: 4.800¥ + affitti 100¥/pezzo; selfie ammessi; sparring vietato; visita max ~1h.",
        "Merch alla reception 3.000-8.000¥. Da Shinjuku ~45 min, 1 cambio."
      ]
    },
    {
      title: "Soldi e pagamenti",
      items: [
        "Tieni contanti per i locali piccoli; preleva ai 7-Eleven o agli ATM Japan Post.",
        "VISA/AMEX e contactless funzionano nei grandi esercizi; alcuni ristoranti accettano solo contanti.",
        "Tax-free su acquisti oltre 5.000¥: mostra il passaporto alla cassa.",
        "La mancia non si usa: lasciarla può creare imbarazzo."
      ]
    },
    {
      title: "Connettività",
      items: [
        "eSIM dati o pocket Wi-Fi prima di partire: il Wi-Fi pubblico è diffuso ma non sempre affidabile.",
        "Questa guida resta consultabile offline una volta installata dalla Home; la mappa richiede connessione.",
        "Scarica le mappe offline di Kyoto, Osaka e Tokyo nell'app Mappe prima di uscire."
      ]
    },
    {
      title: "Dicembre: meteo e orari",
      items: [
        "Temperature 0-10°C: strati, giacca calda e scarpe comode. Kyoto è più fredda di Tokyo.",
        "Tramonta verso le 16:30: metti templi, parchi e foto con la luce al mattino.",
        "Gli orari invernali possono essere più corti: controlla l'ultimo ingresso dei templi.",
        "Porta un ombrello pieghevole: piove poco, ma può capitare."
      ]
    },
    {
      title: "Emergenze",
      items: [
        "Polizia 110 · Ambulanza e pompieri 119.",
        "Assicurazione di viaggio: tieni numero e polizza sul telefono.",
        "Farmacie: cerca il carattere 薬; per medicine comuni chiedi al personale.",
        "Ambasciata d'Italia a Tokyo: numeri e orari aggiornati su esteri.it."
      ]
    },
    {
      title: "Frasi utili",
      items: [
        "Sumimasen — scusi / permesso",
        "Arigatō gozaimasu — grazie",
        "Ikura desu ka? — quanto costa?",
        "Eigo no menyū wa arimasu ka? — c'è un menu in inglese?",
        "Toire wa doko desu ka? — dov'è il bagno?"
      ]
    },
    {
      title: "Checklist pre-partenza",
      items: [
        "✓ Hotel Kyoto (MYSTAYS Shijo, 8-12/12) confermato.",
        "✓ Hotel Osaka (Citadines Namba, 12-14/12, 2 notti) - verificare la seconda notte 13-14/12 su Booking.",
        "✓ Hotel Tokyo (AMANEK Shinjuku, 14-19/12) confermato.",
        "✓ USJ 13/12 (GlobalTix, 2 adulti).",
        "✓ Asakusa Sumo Club 16/12 20:30.",
        "✓ teamLab Planets 17/12 16:30.",
        "✓ Gonpachi 17/12 20:30.",
        "✓ Skytree 18/12.",
        "✓ Tokyo Disneyland rimosso dal piano.",
        "○ Sumo Ryogoku Kokugikan 18/12 13:00 - prenotare subito.",
        "○ Cena wagyu Chikarayama Kyoto 10/12 19:30 - prenotare online.",
        "○ Cena yakiniku Shinjuku Ryuen 15/12 - prenotare online.",
        "○ Genpin (fugu, Osaka) - prenotare online 24h (3-7 gg prima).",
        "○ YEBISU BAR The Grill (Osaka) - prenotare al telefono 050-1807-8885.",
        "○ Wagyu Tokku (Kabukicho) - prenotare online 24h (tel 050-5600-3768).",
        "○ Sushi Zanmai (Shibuya) - prenotare (solo feriali, tel 050-5593-9064).",
        "○ Matoi Ginza - prenotare TableCheck (tel 03-6263-8686).",
        "○ Kagetsudo (Shibuya) - prenotare (tel 03-6815-5757).",
        "○ Kichikichi (Kyoto) - prenotare solo stesso giorno via sito.",
        "○ Bar da prenotare: Torinokoku (Kyoto), Hideout KICK (Kyoto), BAR SIMON (Osaka), Kizuna (Osaka), Shuten-Doji (Tokyo 14-15/12).",
        "○ Nozomi 14/12 14:30 - biglietto in anticipo.",
        "○ Volo rientro 19/12: decidere Haneda o Narita.",
        "○ Spina/adattatore Type A + power bank; eSIM + IC card all'arrivo; contanti 10.000-20.000¥; manga iconico (1 volume, 800-1.200¥); verificare fonte 'Ejimen Ippo'."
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

    function bookingCard(title, sub, items, booked) {
      if (!items.length) return;
      const card = document.createElement('section');
      card.className = 'info-card';
      const h = document.createElement('h3');
      h.textContent = title;
      card.appendChild(h);
      const subEl = document.createElement('p');
      subEl.className = 'info-sub';
      subEl.textContent = sub;
      card.appendChild(subEl);

      const list = document.createElement('ul');
      list.className = 'info-bookings';
      items.forEach(p => {
        const li = document.createElement('li');
        const wrap = document.createElement('div');
        wrap.className = 'booking-text';
        const name = document.createElement('strong');
        name.textContent = p.name;
        const meta = document.createElement('span');
        meta.className = 'booking-meta';
        meta.textContent = 'Day ' + p.day + ' · ' + CITIES[p.city].label + ' · '
          + (booked ? 'Prenotato' : resLabel(p.reservation))
          + (p.optional ? ' · opzionale' : '');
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

    const confirmed = POIS
      .filter(p => p.booked)
      .sort((a, b) => a.day - b.day);
    const toBook = POIS
      .filter(p => !p.booked && !p.optional && p.type !== 'hotel'
        && (p.reservation === 'si' || p.reservation === 'online'))
      .sort((a, b) => a.day - b.day);

    bookingCard(
      'Prenotazioni confermate',
      'Hotel, voli, biglietti e ristoranti già prenotati/confermati.',
      confirmed,
      true
    );
    bookingCard(
      'Prenotazioni da fare',
      'Tappe del piano ancora da prenotare. Le alternative e i suggerimenti sono nella checklist qui sopra.',
      toBook,
      false
    );

    const note = document.createElement('p');
    note.className = 'info-note';
    note.textContent = 'Le coordinate di alcune schede locali sono approssimative: nella card usa “Apri in Mappe” per la posizione esatta.';
    v.appendChild(note);
  }

  // ---------- Budget ----------
  // Direzione e testo del convertitore: vive in memoria, così non si azzera
  // cambiando filtri o passando da una tab all'altra.
  const conv = { dir: 'y2e', raw: '' };

  function parseYen(raw) {
    const digits = String(raw).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : NaN;
  }

  function parseEuro(raw) {
    let s = String(raw).replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma >= 0 && lastDot >= 0) {
      // l'ultimo separatore è quello decimale, l'altro è delle migliaia
      if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (lastComma >= 0) {
      s = s.replace(',', '.');
    } else if (lastDot >= 0 && /\.\d{3}$/.test(s)) {
      s = s.replace(/\./g, ''); // "1.500" = 1500
    }
    const v = parseFloat(s);
    return isFinite(v) ? v : NaN;
  }

  function fmtConvEur(v) {
    return new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + ' €';
  }
  function fmtConvYen(v) {
    return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }).format(Math.round(v)) + ' ¥';
  }

  function buildConverter() {
    const sec = document.createElement('section');
    sec.className = 'converter';

    const head = document.createElement('div'); head.className = 'conv-head';
    const title = document.createElement('span'); title.className = 'conv-title';
    title.textContent = 'Convertitore veloce';
    const dirWrap = document.createElement('div'); dirWrap.className = 'conv-dir';
    const btnY = document.createElement('button'); btnY.type = 'button'; btnY.textContent = '¥ → €';
    const btnE = document.createElement('button'); btnE.type = 'button'; btnE.textContent = '€ → ¥';
    dirWrap.appendChild(btnY); dirWrap.appendChild(btnE);
    head.appendChild(title); head.appendChild(dirWrap);
    sec.appendChild(head);

    const row = document.createElement('div'); row.className = 'conv-row';
    const field = document.createElement('div'); field.className = 'conv-field';
    const input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Importo da convertire');
    const unit = document.createElement('span'); unit.className = 'conv-unit';
    field.appendChild(input); field.appendChild(unit);
    const eq = document.createElement('span'); eq.className = 'conv-eq'; eq.textContent = '≈';
    const out = document.createElement('output'); out.className = 'conv-out';
    out.setAttribute('aria-live', 'polite');
    row.appendChild(field); row.appendChild(eq); row.appendChild(out);
    sec.appendChild(row);

    const chips = document.createElement('div'); chips.className = 'conv-chips';
    sec.appendChild(chips);

    const hint = document.createElement('div'); hint.className = 'conv-hint';
    hint.textContent = 'Cambio del viaggio: ' + TRIP.rate + ' ¥ = 1 €';
    sec.appendChild(hint);

    function update() {
      const val = conv.dir === 'y2e' ? parseYen(conv.raw) : parseEuro(conv.raw);
      if (!isFinite(val) || val <= 0) {
        out.textContent = conv.dir === 'y2e' ? '— €' : '— ¥';
        return;
      }
      out.textContent = conv.dir === 'y2e'
        ? '≈ ' + fmtConvEur(val / TRIP.rate)
        : '≈ ' + fmtConvYen(val * TRIP.rate);
    }

    function paintDir() {
      btnY.classList.toggle('active', conv.dir === 'y2e');
      btnE.classList.toggle('active', conv.dir === 'e2y');
      unit.textContent = conv.dir === 'y2e' ? '¥' : '€';
      input.placeholder = conv.dir === 'y2e' ? 'Importo in yen' : 'Importo in euro';
      input.inputMode = conv.dir === 'y2e' ? 'numeric' : 'decimal';
      input.value = conv.raw;
      chips.innerHTML = '';
      const amounts = conv.dir === 'y2e' ? [100, 300, 500, 1000, 3000, 5000] : [1, 5, 10, 20, 50];
      amounts.forEach(amt => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = amt + (conv.dir === 'y2e' ? '¥' : '€');
        b.onclick = () => {
          conv.raw = String(amt);
          input.value = conv.raw;
          update();
        };
        chips.appendChild(b);
      });
      update();
    }

    function setDir(dir) {
      if (conv.dir === dir) return;
      // Mantiene lo stesso valore reale: 1.750¥ → 10€ → ≈1.750¥
      const val = conv.dir === 'y2e' ? parseYen(conv.raw) : parseEuro(conv.raw);
      conv.dir = dir;
      if (isFinite(val) && val > 0) {
        conv.raw = dir === 'y2e'
          ? String(Math.round(val * TRIP.rate))
          : String(Math.round((val / TRIP.rate) * 100) / 100).replace('.', ',');
      } else {
        conv.raw = '';
      }
      paintDir();
    }

    btnY.onclick = () => setDir('y2e');
    btnE.onclick = () => setDir('e2y');
    input.addEventListener('input', () => {
      conv.raw = input.value;
      update();
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') e.preventDefault();
    });

    paintDir();
    return sec;
  }

  function renderBudget(v) {
    v.innerHTML = '';
    // Il convertitore resta disponibile anche se i filtri non mostrano prezzi.
    v.appendChild(buildConverter());

    const items = POIS.filter(p => p.price && p.price.yen && poiMatches(p))
      .sort((a, b) => b.price.yen - a.price.yen);
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nessun locale con prezzo per i filtri attuali.';
      v.appendChild(empty);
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
