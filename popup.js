const $ = (id) => document.getElementById(id);
const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
const pctText = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
const DEFAULTS = {
  rangePct: 15, manualRealized: null, notifyOnExit: true, notifyWma: true,
  minerEfficiency: 20, minerKwh: 0.045, notifyMiners: false
};

const GAUGE_MIN = -50, GAUGE_MAX = 100;
const toPos = (pct) => Math.min(100, Math.max(0, ((pct - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN)) * 100));

const MINER_STATUS = { comfortable: 'Holgados', tight: 'Ajustados', stress: 'En estrés' };
const RIBBONS_TEXT = { Down: 'Hashrate cayendo', Up: 'Hashrate subiendo' };
const has = (n) => Number.isFinite(n);
const signedPct = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
const shortDate = (ms) => new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

function renderMiners(state, settings) {
  const m = state?.miners || {};
  const known = m.status in MINER_STATUS;
  $('minerStatus').textContent = known ? MINER_STATUS[m.status] : 'Sin datos';
  $('minerStatus').className = 'tag ' + (known ? m.status : '');
  $('minerCost').textContent = has(m.cost) ? usd(m.cost) : '–';
  $('minerRatio').textContent = has(m.ratio) ? `${m.ratio.toFixed(2)}×` : '–';
  $('minerBreakeven').textContent = has(m.breakeven) ? `$${m.breakeven.toFixed(3)}/kWh` : '–';
  $('minerRibbons').textContent = RIBBONS_TEXT[m.ribbons] || m.ribbons || '–';
  $('minerPuell').textContent = has(m.puell) ? m.puell.toFixed(2) : '–';
  $('minerAdj').textContent = has(m.nextAdj)
    ? signedPct(m.nextAdj) + (has(m.nextAdjDate) ? ` (${shortDate(m.nextAdjDate)})` : '')
    : '–';
  $('minerNote').textContent = `Solo electricidad: estimación con ${m.efficiency ?? settings.minerEfficiency} J/TH y ` +
    `$${m.kwh ?? settings.minerKwh}/kWh. Puell con ~7 días de retraso.`;
}

function render(state, settings) {
  renderMiners(state, settings); // antes del return temprano: no depende del precio realizado
  $('pct').textContent = settings.rangePct;
  $('foot').textContent = '';
  if (!state || state.status === 'unknown' || !state.price || !state.realized) {
    $('head').className = '';
    $('title').textContent = 'Sin datos todavía';
    $('subtitle').textContent = '';
    $('err').textContent = state?.error || '';
    return;
  }
  const inRange = state.status === 'in';
  const belowWma = !inRange && state.wmaStatus === 'below';
  $('head').className = inRange ? 'in' : belowWma ? 'wma' : '';
  if (inRange) {
    $('title').textContent = '🟢 Bitcoin está EN la zona del precio realizado';
    $('subtitle').textContent = `Por debajo de precio realizado +${settings.rangePct}%`;
  } else if (belowWma) {
    $('title').textContent = '🟡 Bitcoin por debajo de la media de 200 semanas';
    $('subtitle').textContent = `Aún por encima de la zona (precio realizado +${settings.rangePct}%)`;
  } else {
    $('title').textContent = 'Bitcoin por encima de la zona';
    $('subtitle').textContent = `Más de +${settings.rangePct}% sobre el precio realizado`;
  }

  $('price').textContent = usd(state.price);
  $('realized').textContent = usd(state.realized);
  $('diff').textContent = pctText(state.diffPct);
  if (state.wma200 > 0) {
    $('wma').textContent = usd(state.wma200);
    $('wmaDiff').textContent = pctText((state.price / state.wma200 - 1) * 100);
  } else {
    $('wma').textContent = $('wmaDiff').textContent = '–';
  }
  $('band').textContent = `$0 – ${usd(state.upper)}`;

  const zl = 0, zr = toPos(settings.rangePct);
  $('zone').style.left = zl + '%';
  $('zone').style.width = (zr - zl) + '%';
  $('realMark').style.left = toPos(0) + '%';
  $('dot').style.left = toPos(state.diffPct) + '%';
  $('dot').className = 'dot' + (inRange ? ' in' : '');

  $('err').textContent = state.error || '';
  const src = state.realizedSource === 'manual'
    ? 'Precio realizado: valor manual.'
    : `Precio realizado de bitcoin-data.com (dato del ${state.realizedDate}; la API gratuita lo entrega con ~7 días de retraso).`;
  $('foot').textContent = `${src} Actualizado ${new Date(state.updatedAt).toLocaleTimeString()}.`;
}

async function load() {
  const { state, settings } = await chrome.storage.local.get(['state', 'settings']);
  const s = { ...DEFAULTS, ...(settings || {}) };
  $('range').value = s.rangePct;
  $('manual').value = s.manualRealized || '';
  $('exit').checked = s.notifyOnExit;
  $('wmaAlert').checked = s.notifyWma;
  $('efficiency').value = s.minerEfficiency;
  $('kwh').value = s.minerKwh;
  $('minerAlert').checked = s.notifyMiners;
  render(state, s);
}

// Vacío o no numérico = valor por defecto; el resto se limita al rango
function readNumber(id, min, max, fallback) {
  const n = parseFloat($(id).value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

$('save').addEventListener('click', async () => {
  const rangePct = Math.min(100, Math.max(1, parseFloat($('range').value) || DEFAULTS.rangePct));
  const manual = parseFloat($('manual').value);
  const settings = {
    rangePct, manualRealized: manual > 0 ? manual : null, notifyOnExit: $('exit').checked, notifyWma: $('wmaAlert').checked,
    minerEfficiency: readNumber('efficiency', 5, 100, DEFAULTS.minerEfficiency),
    minerKwh: readNumber('kwh', 0.005, 0.5, DEFAULTS.minerKwh),
    notifyMiners: $('minerAlert').checked
  };
  await chrome.storage.local.set({ settings });
  $('save').textContent = 'Guardando…';
  await chrome.runtime.sendMessage({ type: 'refresh' });
  $('save').textContent = 'Guardado ✓';
  setTimeout(() => ($('save').textContent = 'Guardar'), 1200);
});

$('refresh').addEventListener('click', async () => {
  $('refresh').textContent = 'Actualizando…';
  await chrome.runtime.sendMessage({ type: 'refresh', forceRealized: true });
  $('refresh').textContent = 'Actualizar ahora';
});

chrome.storage.onChanged.addListener(load);
load();
