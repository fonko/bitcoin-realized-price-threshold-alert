// Alerta Precio Realizado Bitcoin — service worker (MV3)

const DEFAULTS = {
  rangePct: 15, manualRealized: null, notifyOnExit: true, notifyWma: true,
  minerEfficiency: 20, minerKwh: 0.045, notifyMiners: false
};
const PRICE_ALARM = 'btc-price-check';
const REALIZED_TTL_MS = 6 * 60 * 60 * 1000; // el precio realizado cambia lento; la API gratuita tiene límite de peticiones
const RETRY_MS = 30 * 60 * 1000; // espera tras un fallo antes de volver a pedir la misma fuente

const COLORS = {
  in: '#16a34a',      // dentro del rango: verde
  above: '#6b7280',   // por encima del rango: gris
  below: '#6b7280',   // por debajo del rango: gris
  unknown: '#374151',
  wma: '#eab308'      // por debajo de la media de 200 semanas (y fuera de la zona): amarillo
};

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...(settings || {}) };
}

async function fetchJson(url, options) {
  const res = await fetch(url, { cache: 'no-store', ...options });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

async function fetchPrice() {
  try {
    const j = await fetchJson('https://api.coinbase.com/v2/prices/BTC-USD/spot');
    const p = parseFloat(j.data.amount);
    if (p > 0) return p;
  } catch (_) { /* fallback */ }
  const j = await fetchJson('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT');
  const p = parseFloat(j.price);
  if (!(p > 0)) throw new Error('Precio inválido');
  return p;
}

// Devuelve { value, date, fetchedAt }. Usa caché y, si la API falla, el último valor conocido.
// Tras un fallo no la vuelve a pedir hasta pasado RETRY_MS, salvo en el refresco manual (force).
async function getRealizedPrice(force = false) {
  const { realized, realizedFailure } = await chrome.storage.local.get(['realized', 'realizedFailure']);
  if (!force && realizedFailure && Date.now() - realizedFailure.at < RETRY_MS) {
    if (realized) return { ...realized, stale: true, error: realizedFailure.message };
    throw new Error(realizedFailure.message);
  }
  if (!force && realized && Date.now() - realized.fetchedAt < REALIZED_TTL_MS) return realized;
  try {
    const j = await fetchJson('https://bitcoin-data.com/v1/realized-price/last');
    const value = parseFloat(j.realizedPrice);
    if (!(value > 0)) throw new Error(j.message || 'Respuesta sin realizedPrice');
    const fresh = { value, date: j.d, fetchedAt: Date.now() };
    await chrome.storage.local.set({ realized: fresh });
    await chrome.storage.local.remove('realizedFailure');
    return fresh;
  } catch (err) {
    const message = String(err.message || err);
    await chrome.storage.local.set({ realizedFailure: { at: Date.now(), message } });
    if (realized) return { ...realized, stale: true, error: message };
    throw err;
  }
}

// Media móvil de 200 semanas: promedio de los últimos 200 cierres semanales (velas 1w de Binance).
async function getWma200(force = false) {
  const { wma200 } = await chrome.storage.local.get('wma200');
  if (!force && wma200 && Date.now() - wma200.fetchedAt < REALIZED_TTL_MS) return wma200;
  const path = '/api/v3/klines?symbol=BTCUSDT&interval=1w&limit=200';
  try {
    let klines;
    try { klines = await fetchJson('https://api.binance.com' + path); }
    catch (_) { klines = await fetchJson('https://data-api.binance.vision' + path); }
    if (!Array.isArray(klines) || klines.length < 200) throw new Error('Datos semanales insuficientes');
    const value = klines.reduce((s, k) => s + parseFloat(k[4]), 0) / klines.length;
    if (!(value > 0)) throw new Error('Media de 200 semanas inválida');
    const fresh = { value, fetchedAt: Date.now() };
    await chrome.storage.local.set({ wma200: fresh });
    return fresh;
  } catch (err) {
    if (wma200) return { ...wma200, stale: true };
    throw err;
  }
}

function computeStatus(price, realized, rangePct) {
  // La zona va desde 0 hasta precio realizado + X%: cualquier precio por debajo del límite superior cuenta.
  const lower = 0;
  const upper = realized * (1 + rangePct / 100);
  const diffPct = (price / realized - 1) * 100;
  const status = price <= upper ? 'in' : 'above';
  return { lower, upper, diffPct, status };
}

function drawIcon(size, color, glyph) {
  const c = new OffscreenCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(size * 0.68)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, size / 2, size / 2 + size * 0.04);
  return ctx.getImageData(0, 0, size, size);
}

async function applyActionUi(status, diffPct, wmaStatus) {
  // Prioridad: zona del precio realizado (verde) > por debajo de la media de 200 semanas (amarillo) > resto.
  const belowWma = status !== 'in' && wmaStatus === 'below';
  const color = belowWma ? COLORS.wma : (COLORS[status] || COLORS.unknown);
  const glyph = status === 'in' || belowWma ? '✓' : status === 'unknown' ? '?' : 'B';
  await chrome.action.setIcon({ imageData: { 16: drawIcon(16, color, glyph), 32: drawIcon(32, color, glyph) } });

  let text = '';
  if (status === 'in') text = 'ZONA';
  else if (belowWma) text = '200S';
  else if (status !== 'unknown' && Number.isFinite(diffPct)) text = `${diffPct > 0 ? '+' : ''}${Math.round(diffPct)}%`;
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  try { await chrome.action.setBadgeTextColor({ color: belowWma ? '#111111' : '#ffffff' }); } catch (_) {}
}

const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');

async function notify(id, title, message, sticky) {
  chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icons/icon-green128.png',
    title,
    message,
    priority: 2,
    requireInteraction: sticky
  });
}

// ---------- Mineros: coste eléctrico estimado por BTC, Hash Ribbons, Puell y ajuste de dificultad ----------

const MEMPOOL_TTL_MS = 60 * 60 * 1000;
const MINER_TIMEOUT_MS = 10 * 1000;
const HYSTERESIS = 0.02;                  // margen relativo para abandonar el estado anterior
const MINERS_URL = 'https://mempool.space/graphs/mining/hashrate-difficulty';

// Number() convierte null y '' en 0: aquí cuentan como dato ausente.
const toNum = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const positive = (v) => {
  const n = toNum(v);
  if (!(n > 0 && Number.isFinite(n))) throw new Error('Valor inválido');
  return n;
};

// ttl: validez de la caché; forceTtl: validez al pulsar «Actualizar ahora» (bitcoin-data: 10 peticiones/hora en total).
const MINER_SOURCES = {
  difficulty: {
    url: 'https://mempool.space/api/v1/mining/hashrate/3d',
    ttl: MEMPOOL_TTL_MS, forceTtl: 0,
    parse: (j) => ({ difficulty: positive(j.currentDifficulty) })
  },
  reward: {
    url: 'https://mempool.space/api/v1/mining/reward-stats/144',
    ttl: MEMPOOL_TTL_MS, forceTtl: 0,
    parse: (j) => {
      const blocks = toNum(j.endBlock) - toNum(j.startBlock) + 1;
      // totalReward viene en satoshis y ya incluye las comisiones
      return { btcPerBlock: positive(j.totalReward) / 1e8 / positive(blocks) };
    }
  },
  adjustment: {
    url: 'https://mempool.space/api/v1/difficulty-adjustment',
    ttl: MEMPOOL_TTL_MS, forceTtl: 0,
    parse: (j) => {
      const next = toNum(j.difficultyChange);
      const prevAdj = toNum(j.previousRetarget);
      if (!Number.isFinite(next)) throw new Error('Ajuste inválido');
      return { next, date: positive(j.estimatedRetargetDate), prev: Number.isFinite(prevAdj) ? prevAdj : null };
    }
  },
  ribbons: {
    url: 'https://bitcoin-data.com/v1/hashribbons/last',
    ttl: REALIZED_TTL_MS, forceTtl: MEMPOOL_TTL_MS,
    parse: (j) => {
      if (typeof j.hashribbons !== 'string' || !j.hashribbons) throw new Error('Respuesta sin hashribbons');
      return { value: j.hashribbons, date: j.d ?? null };
    }
  },
  puell: {
    url: 'https://bitcoin-data.com/v1/puell-multiple/last',
    ttl: REALIZED_TTL_MS, forceTtl: MEMPOOL_TTL_MS,
    parse: (j) => ({ value: positive(j.puellMultiple), date: j.d ?? null })
  }
};

const minerInFlight = {}; // evita pedir dos veces la misma fuente si coinciden dos comprobaciones

// Devuelve los datos de una fuente (frescos o en caché) o null. Guarda también el momento del fallo.
function getMinerSource(name, force) {
  if (minerInFlight[name]) return minerInFlight[name];
  const { url, ttl, forceTtl, parse } = MINER_SOURCES[name];
  const key = 'miner_' + name;
  const run = async () => {
    const cached = (await chrome.storage.local.get(key))[key] || {};
    const now = Date.now();
    if (cached.failedAt && now - cached.failedAt < RETRY_MS) return cached.data ?? null;
    if (cached.data && now - cached.fetchedAt < (force ? forceTtl : ttl)) return cached.data;
    try {
      const data = parse(await fetchJson(url, { signal: AbortSignal.timeout(MINER_TIMEOUT_MS) }));
      await chrome.storage.local.set({ [key]: { data, fetchedAt: Date.now() } });
      return data;
    } catch (_) {
      await chrome.storage.local.set({ [key]: { ...cached, failedAt: Date.now() } });
      return cached.data ?? null;
    }
  };
  minerInFlight[name] = run().catch(() => null).finally(() => { delete minerInFlight[name]; });
  return minerInFlight[name];
}

// Pide todas las fuentes en paralelo; nunca rechaza.
async function fetchMinerData(force) {
  const names = Object.keys(MINER_SOURCES);
  const values = await Promise.all(names.map((n) => getMinerSource(n, force)));
  return Object.fromEntries(names.map((n, i) => [n, values[i]]));
}

const MINER_RANK = { stress: 0, tight: 1, comfortable: 2 };

function minerZone(ratio, down) {
  if (ratio < 1.0 || (down && ratio < 1.25)) return 'stress';
  if (ratio >= 1.5 && !down) return 'comfortable';
  return 'tight';
}

// Estado de los mineros con histéresis. Un cambio debido a Hash Ribbons se aplica sin margen.
function computeMinerStatus(ratio, ribbons, prevStatus, prevRibbons) {
  if (!Number.isFinite(ratio)) return 'unknown';
  const down = ribbons === 'Down';
  const raw = minerZone(ratio, down);
  if (!(prevStatus in MINER_RANK) || raw === prevStatus) return raw;
  const prevDown = prevRibbons === 'Down';
  if (down !== prevDown && minerZone(ratio, prevDown) !== raw) return raw;
  // Para salir del estado anterior, el ratio debe rebasar el umbral en un 2%
  const up = MINER_RANK[raw] > MINER_RANK[prevStatus];
  const shifted = minerZone(ratio / (up ? 1 + HYSTERESIS : 1 - HYSTERESIS), down);
  const beyond = up ? MINER_RANK[shifted] > MINER_RANK[prevStatus] : MINER_RANK[shifted] < MINER_RANK[prevStatus];
  return beyond ? shifted : prevStatus;
}

function computeMiners(data, price, settings) {
  const efficiency = settings.minerEfficiency;
  const kwh = settings.minerKwh;
  const btc = data.reward?.btcPerBlock;
  // kWh necesarios para minar un bloque
  const kwhBlock = data.difficulty ? data.difficulty.difficulty * 2 ** 32 / 1e12 * efficiency / 3.6e6 : null;
  const cost = kwhBlock && btc ? kwhBlock * kwh / btc : null;
  return {
    efficiency,
    kwh,
    cost,
    ratio: cost && price ? price / cost : null,
    breakeven: kwhBlock && btc && price ? price * btc / kwhBlock : null,
    ribbons: data.ribbons?.value ?? null,
    ribbonsDate: data.ribbons?.date ?? null,
    puell: data.puell?.value ?? null,
    puellDate: data.puell?.date ?? null,
    nextAdj: data.adjustment?.next ?? null,
    nextAdjDate: data.adjustment?.date ?? null,
    prevAdj: data.adjustment?.prev ?? null
  };
}

const MINER_LABELS = { comfortable: 'holgados', tight: 'ajustados', stress: 'en estrés' };

// Las escrituras de «state» van en serie para que una comprobación no pise a otra.
let stateQueue = Promise.resolve();
function withStateLock(fn) {
  const result = stateQueue.then(fn);
  stateQueue = result.catch(() => {});
  return result;
}

// Calcula los mineros sobre el estado y los ajustes más recientes, guarda y avisa si cambia el estado.
async function applyMiners(data) {
  const { state } = await chrome.storage.local.get('state');
  if (!state) return;
  const settings = await getSettings();
  const { minerStatus: last } = await chrome.storage.local.get('minerStatus');
  const miners = computeMiners(data, state.price, settings);

  // Si cambiaron la eficiencia o la tarifa, se parte de cero: sin histéresis y sin aviso
  const sameParams = !!last && last.efficiency === miners.efficiency && last.kwh === miners.kwh;
  miners.status = computeMinerStatus(miners.ratio, miners.ribbons,
    sameParams ? last.status : undefined, sameParams ? last.ribbons : undefined);

  await chrome.storage.local.set({ state: { ...state, miners } });
  // Sin ratio no se toca el último estado conocido
  if (miners.status === 'unknown') return;
  await chrome.storage.local.set({
    minerStatus: { status: miners.status, ribbons: miners.ribbons, efficiency: miners.efficiency, kwh: miners.kwh }
  });

  if (settings.notifyMiners && sameParams && last.status !== miners.status) {
    const trend = miners.ribbons === 'Down' ? ' Hash Ribbons: hashrate cayendo.'
      : miners.ribbons === 'Up' ? ' Hash Ribbons: hashrate subiendo.' : '';
    notify('btc-miners',
      `Mineros de Bitcoin: ${MINER_LABELS[miners.status]} (antes ${MINER_LABELS[last.status]})`,
      `Precio / coste eléctrico estimado: ${miners.ratio.toFixed(2)}× (coste ${usd(miners.cost)} por BTC, precio ${usd(state.price)}).${trend}`,
      false);
  }
}

async function update({ forceRealized = false } = {}) {
  // Las fuentes mineras se piden en paralelo; el precio no espera por ellas
  const minerData = fetchMinerData(forceRealized).catch(() => null);
  const settings = await getSettings();
  const { state: prev } = await chrome.storage.local.get('state');
  const state = { updatedAt: Date.now(), rangePct: settings.rangePct };

  try {
    state.price = await fetchPrice();
  } catch (err) {
    state.error = 'No se pudo obtener el precio actual: ' + (err.message || err);
  }

  try {
    if (settings.manualRealized > 0) {
      state.realized = settings.manualRealized;
      state.realizedSource = 'manual';
    } else {
      const r = await getRealizedPrice(forceRealized);
      state.realized = r.value;
      state.realizedDate = r.date;
      state.realizedSource = 'bitcoin-data.com';
      if (r.stale) state.error = 'Precio realizado en caché (la API falló): ' + r.error;
    }
  } catch (err) {
    state.error = (state.error ? state.error + ' | ' : '') + 'No se pudo obtener el precio realizado: ' + (err.message || err);
  }

  try {
    state.wma200 = (await getWma200(forceRealized)).value;
  } catch (err) {
    state.wma200 = prev?.wma200;
  }
  if (state.price && state.wma200 > 0) {
    state.wmaStatus = state.price < state.wma200 ? 'below' : 'above';
    const wd = (state.price / state.wma200 - 1) * 100;
    const wdText = `${wd >= 0 ? '+' : ''}${wd.toFixed(1)}%`;
    if (settings.notifyWma && prev?.wmaStatus && prev.wmaStatus !== state.wmaStatus) {
      if (state.wmaStatus === 'below') {
        notify('btc-below-wma',
          '🟢 Bitcoin bajó de la media de 200 semanas',
          `BTC ${usd(state.price)} está a ${wdText} de la media de 200 semanas (${usd(state.wma200)}).`,
          true);
      } else if (settings.notifyOnExit) {
        notify('btc-above-wma',
          'Bitcoin volvió por encima de la media de 200 semanas',
          `BTC ${usd(state.price)} (${wdText} vs. media 200 semanas ${usd(state.wma200)}).`,
          false);
      }
    }
  } else {
    state.wmaStatus = prev?.wmaStatus;
  }

  if (state.price && state.realized) {
    Object.assign(state, computeStatus(state.price, state.realized, settings.rangePct));
  } else {
    // sin datos nuevos: conserva lo último conocido
    state.price = state.price ?? prev?.price;
    state.realized = state.realized ?? prev?.realized;
    if (state.price && state.realized) Object.assign(state, computeStatus(state.price, state.realized, settings.rangePct));
    else state.status = 'unknown';
  }

  await withStateLock(async () => {
    const { state: current } = await chrome.storage.local.get('state');
    state.miners = current?.miners; // se conserva hasta recalcularlos más abajo
    await chrome.storage.local.set({ state });
  });
  await applyActionUi(state.status, state.diffPct, state.wmaStatus);
  await chrome.action.setTitle({
    title: state.status === 'unknown'
      ? 'Precio realizado BTC: sin datos'
      : `BTC ${usd(state.price)} | Realizado ${usd(state.realized)} (${state.diffPct >= 0 ? '+' : ''}${state.diffPct.toFixed(1)}%)`
  });

  // Alertas solo cuando cambia el estado
  if (state.status !== 'unknown' && prev?.status !== state.status) {
    if (state.status === 'in') {
      notify('btc-in-range',
        '🟢 Bitcoin está en la zona del precio realizado',
        `BTC ${usd(state.price)} está a ${state.diffPct >= 0 ? '+' : ''}${state.diffPct.toFixed(1)}% del precio realizado (${usd(state.realized)}). Zona: por debajo de ${usd(state.upper)} (precio realizado +${settings.rangePct}%).`,
        true);
    } else if (prev?.status === 'in' && settings.notifyOnExit) {
      notify('btc-out-range',
        'Bitcoin salió de la zona del precio realizado',
        `BTC ${usd(state.price)} (${state.diffPct >= 0 ? '+' : ''}${state.diffPct.toFixed(1)}% vs. realizado ${usd(state.realized)}).`,
        false);
    }
  }

  // Al final: un fallo o una demora de las fuentes mineras no afecta a lo anterior
  try {
    const data = await minerData;
    if (data) await withStateLock(() => applyMiners(data));
  } catch (err) {
    console.warn('Mineros:', err);
  }
}

function ensureAlarm() {
  chrome.alarms.create(PRICE_ALARM, { periodInMinutes: 1 });
}

chrome.runtime.onInstalled.addListener(() => { ensureAlarm(); update({ forceRealized: true }); });
chrome.runtime.onStartup.addListener(() => { ensureAlarm(); update(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === PRICE_ALARM) update(); });
chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: id === 'btc-miners' ? MINERS_URL : 'https://charts.bitbo.io/realized-price/' });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'refresh') {
    update({ forceRealized: !!msg.forceRealized }).then(() => sendResponse({ ok: true }));
    return true; // respuesta asíncrona
  }
});
