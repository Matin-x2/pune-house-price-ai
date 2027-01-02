let shapChart = null;
let bhkChart = null;
let areaChart = null;
let metricsChart = null;
let allLocalities = [];
let lastValuation = null;
let currentDisplayedPrice = 0;
let currentMode = 'buyer';

const formState = { bhk: 3, bath: 3, balcony: 2 };

// --- Main Tabs ---
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove('hidden');
  });
});

// --- Deep-Dive Subtabs (SHAP / True Cost / Comparables) ---
document.querySelectorAll('.subtab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.subtab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(`subtab-${btn.dataset.subtab}`).classList.remove('hidden');
  });
});

// --- Buyer / Seller Mode ---
function setMode(mode) {
  currentMode = mode;
  document.getElementById('modeBuyer').classList.toggle('active', mode === 'buyer');
  document.getElementById('modeSeller').classList.toggle('active', mode === 'seller');
  document.getElementById('heroLabel').textContent =
    mode === 'buyer' ? 'Estimated Fair Market Value' : 'Suggested Listing Price';
  document.getElementById('askingFieldWrap').classList.toggle('hidden', mode === 'seller');
  document.getElementById('costSubtabBtn').classList.toggle('hidden', mode === 'seller');

  if (mode === 'seller') {
    document.getElementById('dealSpectrumWrap').classList.add('hidden');
    // Switch away from cost tab if active
    if (document.getElementById('costSubtabBtn').classList.contains('active')) {
      document.querySelector('[data-subtab="shap"]').click();
    }
  } else if (lastValuation && lastValuation.deal_advisor) {
    document.getElementById('dealSpectrumWrap').classList.remove('hidden');
  }
  updateSpecsSummary();
}

// --- Specs Popover ---
const specsPopover = document.getElementById('specsPopover');
document.getElementById('specsTrigger').addEventListener('click', e => {
  e.stopPropagation();
  specsPopover.classList.toggle('hidden');
});

function closeSpecsAndRun() {
  specsPopover.classList.add('hidden');
  updateSpecsSummary();
  runValuation();
}

function updateSpecsSummary() {
  const ask = document.getElementById('asking_price').value;
  const askText = currentMode === 'buyer' && ask ? ` · ₹${ask}L` : '';
  document.getElementById('specsSummary').textContent =
    `${formState.bhk} BHK · ${formState.bath} Bath${askText}`;
}

// --- Pills ---
function buildPills(containerId, values, stateKey) {
  const container = document.getElementById(containerId);
  container.innerHTML = values.map(v => `
    <button type="button" data-val="${v}"
      class="pill py-1.5 rounded-lg font-mono text-xs ${formState[stateKey] === v ? 'active' : ''}">
      ${v}
    </button>
  `).join('');

  container.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      formState[stateKey] = parseInt(btn.dataset.val, 10);
      container.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      updateSpecsSummary();
    });
  });
}

function syncPillsUI() {
  buildPills('bhkPills', [1, 2, 3, 4, 5], 'bhk');
  buildPills('bathPills', [1, 2, 3, 4], 'bath');
  buildPills('balconyPills', [0, 1, 2, 3], 'balcony');
  updateSpecsSummary();
}

// --- Area Input + Slider Sync ---
const sqftInput = document.getElementById('total_sqft');
const sqftSlider = document.getElementById('sqftSlider');

function updateAreaHints(val) {
  const sqft = parseFloat(val) || 0;
  document.getElementById('areaMiniHint').textContent = `${Math.round(sqft / 10.7639)} m²`;
  document.getElementById('carpetHint').textContent = `~${Math.round(sqft / 1.2).toLocaleString()} ft² carpet`;
}

sqftSlider.addEventListener('input', e => {
  sqftInput.value = e.target.value;
  updateAreaHints(e.target.value);
});

sqftInput.addEventListener('input', e => {
  const v = Math.min(Math.max(parseFloat(e.target.value) || 300, 300), 4500);
  sqftSlider.value = v;
  updateAreaHints(e.target.value);
});

document.getElementById('asking_price').addEventListener('input', updateSpecsSummary);

// --- Custom Searchable Locality Dropdown ---
const locInput = document.getElementById('site_location');
const locDropdown = document.getElementById('localityDropdown');

function renderLocalityDropdown(query = '') {
  const q = query.trim().toLowerCase();
  const matches = allLocalities
    .filter(l => l.site_location.toLowerCase().includes(q))
    .slice(0, 25);

  if (matches.length === 0) {
    locDropdown.innerHTML = `<div class="px-4 py-3 text-xs text-neutral-400">No matching locality found.</div>`;
    return;
  }

  locDropdown.innerHTML = matches.map(l => `
    <button type="button" data-loc="${l.site_location}"
      class="w-full text-left px-4 py-2.5 hover:bg-neutral-50 flex items-center justify-between gap-2 text-xs transition">
      <div>
        <span class="font-medium text-neutral-900">${l.site_location}</span>
        <span class="ml-2 text-[10px] text-neutral-400">${l.tier}</span>
      </div>
      <span class="font-mono text-[11px] text-neutral-500">₹${Math.round(l.median_pps).toLocaleString()}/ft²</span>
    </button>
  `).join('');

  locDropdown.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      locInput.value = btn.dataset.loc;
      locDropdown.classList.add('hidden');
    });
  });
}

locInput.addEventListener('focus', () => {
  renderLocalityDropdown(locInput.value);
  locDropdown.classList.remove('hidden');
});

locInput.addEventListener('input', e => {
  renderLocalityDropdown(e.target.value);
  locDropdown.classList.remove('hidden');
});

document.addEventListener('click', e => {
  if (!document.getElementById('localityWrapper').contains(e.target)) {
    locDropdown.classList.add('hidden');
  }
  if (!document.getElementById('specsWrapper').contains(e.target)) {
    specsPopover.classList.add('hidden');
  }
});

// --- Animated Price Roll-Up ---
function animateValue(el, start, end, duration, formatter) {
  const startTime = performance.now();
  function tick(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = formatter(start + (end - start) * eased);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// --- Init ---
async function initApp() {
  syncPillsUI();
  updateAreaHints(1250);

  const [metaRes, insightsRes, metricsRes] = await Promise.all([
    fetch('/api/metadata'),
    fetch('/api/insights'),
    fetch('/api/metrics')
  ]);

  const meta = await metaRes.json();
  const insights = await insightsRes.json();
  const metrics = await metricsRes.json();

  const areaSelect = document.getElementById('area_type');
  meta.area_types.forEach(at => {
    const opt = document.createElement('option');
    opt.value = at;
    opt.textContent = at;
    areaSelect.appendChild(opt);
  });

  allLocalities = insights.localities;
  renderLocalitiesTable('All');
  renderInsightsCharts(insights);
  renderMetricsLab(metrics);
  renderSavedValuations();

  applyPreset('family');
}

function applyPreset(type) {
  const presets = {
    starter: { loc: 'Wagholi', sqft: 920, bhk: 2, bath: 2, balcony: 1, ask: 55 },
    family: { loc: 'Baner', sqft: 1250, bhk: 3, bath: 3, balcony: 2, ask: 95 },
    luxury: { loc: 'Koregaon Park', sqft: 2400, bhk: 4, bath: 4, balcony: 3, ask: 260 }
  };
  const p = presets[type];
  locInput.value = p.loc;
  sqftInput.value = p.sqft;
  sqftSlider.value = p.sqft;
  updateAreaHints(p.sqft);
  formState.bhk = p.bhk;
  formState.bath = p.bath;
  formState.balcony = p.balcony;
  document.getElementById('asking_price').value = p.ask;
  syncPillsUI();
  runValuation();
}

document.getElementById('valuationForm').addEventListener('submit', e => {
  e.preventDefault();
  specsPopover.classList.add('hidden');
  runValuation();
});

['jurisdiction', 'parking', 'womanBuyer', 'underConstruction'].forEach(id => {
  document.getElementById(id).addEventListener('change', () => {
    if (lastValuation) renderAllInCost(lastValuation.predicted_price, lastValuation.total_sqft);
  });
});

async function runValuation() {
  const btn = document.getElementById('predictBtn');
  btn.textContent = 'Appraising...';
  btn.disabled = true;

  const askingRaw = document.getElementById('asking_price').value;
  const payload = {
    site_location: locInput.value.trim(),
    area_type: document.getElementById('area_type').value,
    total_sqft: parseFloat(sqftInput.value),
    bhk: formState.bhk,
    bath: formState.bath,
    balcony: formState.balcony,
    asking_price: currentMode === 'buyer' && askingRaw ? parseFloat(askingRaw) : null
  };

  try {
    const opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    };
    const [predRes, shapRes, compRes] = await Promise.all([
      fetch('/api/predict', opts),
      fetch('/api/explain', opts),
      fetch('/api/comparables', opts)
    ]);

    const pred = await predRes.json();
    const shap = await shapRes.json();
    const comp = await compRes.json();

    lastValuation = { ...payload, ...pred, timestamp: new Date().toLocaleString() };
    document.getElementById('saveBtn').disabled = false;

    renderPrediction(pred);
    renderShapChart(shap);
    renderAllInCost(pred.predicted_price, payload.total_sqft);
    renderComparables(comp.comparables);
  } catch (err) {
    alert('Could not reach FastAPI backend. Ensure uvicorn is running.');
  } finally {
    btn.textContent = 'Appraise';
    btn.disabled = false;
  }
}

function renderPrediction(pred) {
  const priceEl = document.getElementById('predPrice');
  animateValue(priceEl, currentDisplayedPrice, pred.predicted_price, 420, v => `₹${v.toFixed(2)} L`);
  currentDisplayedPrice = pred.predicted_price;

  document.getElementById('predPps').textContent = `₹${Math.round(pred.price_per_sqft).toLocaleString()} / sq.ft.`;
  document.getElementById('predRange').textContent =
    `Typical Range: ₹${pred.confidence_range.low.toFixed(1)} L – ₹${pred.confidence_range.high.toFixed(1)} L (±MAE ₹${pred.confidence_range.mae} L)`;

  const warnBox = document.getElementById('warningsBox');
  if (pred.warnings && pred.warnings.length > 0) {
    warnBox.innerHTML = '<strong>Input Guardrail:</strong> ' + pred.warnings.join(' ');
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }

  const wrap = document.getElementById('dealSpectrumWrap');
  if (currentMode === 'buyer' && pred.deal_advisor) {
    const d = pred.deal_advisor;
    const badge = document.getElementById('dealBadge');
    if (d.status === 'Undervalued Deal') {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
    } else if (d.status === 'Overpriced') {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200';
    } else {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-neutral-100 text-neutral-800 border border-neutral-200';
    }
    badge.textContent = d.status;
    document.getElementById('dealVerdict').textContent = d.verdict;
    document.getElementById('dealAskingLabel').textContent = `Asking: ₹${d.asking_price} L`;

    const clampedPct = Math.max(-25, Math.min(25, -d.difference_pct));
    document.getElementById('dealMarker').style.left = `${50 + (clampedPct / 25) * 44}%`;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

function renderShapChart(shap) {
  document.getElementById('shapBase').textContent = `Pune Base: ₹${shap.base_value.toFixed(1)} L`;
  const labels = shap.contributions.map(c => c.feature);
  const values = shap.contributions.map(c => c.impact_lakhs);
  const colors = values.map(v => v >= 0 ? '#059669' : '#E11D48');

  if (shapChart) shapChart.destroy();
  shapChart = new Chart(document.getElementById('shapChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: 'Impact (₹ Lakhs)', data: values, backgroundColor: colors, borderRadius: 4, barThickness: 20 }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#737373', font: { family: 'JetBrains Mono', size: 11 } }, grid: { color: '#F5F5F5' } },
        y: { ticks: { color: '#171717', font: { family: 'Inter', size: 12 } }, grid: { display: false } }
      }
    }
  });
}

function renderAllInCost(baseLakhs, sqft) {
  const baseStampPct = parseFloat(document.getElementById('jurisdiction').value);
  const womanBuyer = document.getElementById('womanBuyer').checked;
  const underConst = document.getElementById('underConstruction').checked;
  const parking = parseFloat(document.getElementById('parking').value);

  const stampPct = womanBuyer ? Math.max(baseStampPct - 1, 0) : baseStampPct;
  const stampDuty = baseLakhs * (stampPct / 100);
  const registration = Math.min(baseLakhs * 0.01, 0.30);
  const gst = underConst ? baseLakhs * 0.05 : 0;
  const totalAllIn = baseLakhs + stampDuty + registration + gst + parking;
  const allInPps = (totalAllIn * 100000) / sqft;

  document.getElementById('barBase').style.width = `${(baseLakhs / totalAllIn) * 100}%`;
  document.getElementById('barStamp').style.width = `${(stampDuty / totalAllIn) * 100}%`;
  document.getElementById('barReg').style.width = `${(registration / totalAllIn) * 100}%`;
  document.getElementById('barGst').style.width = `${(gst / totalAllIn) * 100}%`;
  document.getElementById('barPark').style.width = `${(parking / totalAllIn) * 100}%`;

  document.getElementById('costBreakdown').innerHTML = `
    <div class="flex justify-between"><span>Base Valuation</span><span class="font-mono font-medium text-neutral-950">₹${baseLakhs.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span>Stamp Duty (${stampPct}%${womanBuyer ? ' Woman' : ''})</span><span class="font-mono text-neutral-900">₹${stampDuty.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span>Registration (1%, max ₹30k)</span><span class="font-mono text-neutral-900">₹${registration.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span>GST (${underConst ? '5% Under-Const.' : '0% Ready'})</span><span class="font-mono text-neutral-900">₹${gst.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span>Parking Add-on</span><span class="font-mono text-neutral-900">₹${parking.toFixed(2)} L</span></div>
    <div class="flex justify-between pt-3 border-t border-neutral-200 text-sm font-semibold text-neutral-950">
      <span>Total All-In Cheque</span><span class="font-mono">₹${totalAllIn.toFixed(2)} L</span>
    </div>
    <div class="text-right font-mono text-[11px] text-neutral-400">All-In Rate: ₹${Math.round(allInPps).toLocaleString()} / sq.ft.</div>
  `;

  const loan = totalAllIn * 0.80 * 100000;
  const r = 8.5 / 12 / 100;
  const n = 240;
  const emi = (loan * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const minIncome = emi / 0.40;

  const emiBox = document.getElementById('emiBox');
  emiBox.innerHTML = `
    <div class="flex justify-between text-neutral-900">
      <span>Est. Monthly EMI <span class="text-neutral-400">(80% loan, 20y @ 8.5%)</span></span>
      <strong class="font-mono">₹${Math.round(emi).toLocaleString()}/mo</strong>
    </div>
    <div class="flex justify-between text-neutral-500 mt-1">
      <span>Recommended Monthly Income (40% rule)</span>
      <span class="font-mono">₹${Math.round(minIncome).toLocaleString()}/mo</span>
    </div>
  `;
  emiBox.classList.remove('hidden');
}

function renderComparables(comps) {
  document.getElementById('comparablesBody').innerHTML = comps.map(c => `
    <tr class="hover:bg-neutral-50">
      <td class="py-3 pr-4 font-medium text-neutral-950">${c.site_location}</td>
      <td class="py-3 pr-4 text-neutral-500">${c.bhk} BHK · ${c.bath} Bath</td>
      <td class="py-3 pr-4 font-mono">${Math.round(c.total_sqft)} ft²</td>
      <td class="py-3 pr-4 font-mono font-semibold text-neutral-950">₹${c.price.toFixed(1)} L</td>
      <td class="py-3 pr-4 font-mono text-neutral-500">₹${Math.round(c.price_per_sqft).toLocaleString()}</td>
      <td class="py-3 text-right"><span class="font-mono text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">${c.similarity_pct}%</span></td>
    </tr>
  `).join('');
}

// --- Market Insights ---
function filterTier(tier) {
  document.querySelectorAll('.tier-btn').forEach(b => {
    const active = b.textContent === tier;
    b.className = active
      ? 'tier-btn px-3 py-1.5 rounded-lg bg-neutral-950 text-white font-medium'
      : 'tier-btn px-3 py-1.5 rounded-lg bg-neutral-100 text-neutral-700';
  });
  renderLocalitiesTable(tier);
}

function renderLocalitiesTable(tier) {
  const filtered = tier === 'All' ? allLocalities : allLocalities.filter(l => l.tier === tier);
  document.getElementById('localitiesBody').innerHTML = filtered.map(l => `
    <tr class="hover:bg-neutral-50">
      <td class="py-2.5 pr-4 font-medium text-neutral-950">${l.site_location}</td>
      <td class="py-2.5 pr-4"><span class="px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 text-[11px]">${l.tier}</span></td>
      <td class="py-2.5 pr-4 font-mono text-neutral-500">${l.listings}</td>
      <td class="py-2.5 pr-4 font-mono">₹${l.median_price.toFixed(1)} L</td>
      <td class="py-2.5 text-right font-mono font-semibold text-neutral-950">₹${Math.round(l.median_pps).toLocaleString()}</td>
    </tr>
  `).join('');
}

function renderInsightsCharts(insights) {
  const bhkData = insights.bhk_distribution.filter(b => b.bhk <= 6);
  bhkChart = new Chart(document.getElementById('bhkChart'), {
    type: 'bar',
    data: {
      labels: bhkData.map(b => `${b.bhk} BHK`),
      datasets: [{ label: 'Avg Price (₹ Lakhs)', data: bhkData.map(b => Math.round(b.avg_price)), backgroundColor: '#171717', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });

  areaChart = new Chart(document.getElementById('areaChart'), {
    type: 'bar',
    data: {
      labels: insights.area_type_comparison.map(a => a.area_type),
      datasets: [{ label: 'Avg ₹ / sq.ft.', data: insights.area_type_comparison.map(a => Math.round(a.avg_pps)), backgroundColor: '#525252', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });
}

// --- Model Lab ---
function renderMetricsLab(metrics) {
  document.getElementById('metricsBody').innerHTML = metrics.models.map(m => `
    <tr class="${m.selected ? 'bg-neutral-50 font-medium' : ''}">
      <td class="py-3 pr-4 text-neutral-950">${m.model}</td>
      <td class="py-3 pr-4 font-mono text-emerald-700 font-semibold">${m.r2.toFixed(4)}</td>
      <td class="py-3 pr-4 font-mono">₹${m.mae.toFixed(2)} L</td>
      <td class="py-3 pr-4 font-mono">₹${m.rmse.toFixed(2)} L</td>
      <td class="py-3 text-right">${m.selected ? '<span class="px-2.5 py-0.5 rounded-full bg-neutral-950 text-white text-[11px]">Selected</span>' : '<span class="text-neutral-400">Baseline</span>'}</td>
    </tr>
  `).join('');

  metricsChart = new Chart(document.getElementById('metricsChart'), {
    type: 'bar',
    data: {
      labels: metrics.models.map(m => m.model),
      datasets: [{ label: 'Test R² Score', data: metrics.models.map(m => m.r2), backgroundColor: metrics.models.map(m => m.selected ? '#0A0A0A' : '#D4D4D4'), borderRadius: 4 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { min: 0.75, max: 0.90 } },
      plugins: { legend: { display: false } }
    }
  });
}

// --- Saved ---
function getSaved() { return JSON.parse(localStorage.getItem('nestworth_saved') || '[]'); }

function saveCurrentValuation() {
  if (!lastValuation) return;
  const list = getSaved();
  list.unshift(lastValuation);
  localStorage.setItem('nestworth_saved', JSON.stringify(list.slice(0, 12)));
  renderSavedValuations();
}

function clearSaved() {
  localStorage.removeItem('nestworth_saved');
  renderSavedValuations();
}

function renderSavedValuations() {
  const list = getSaved();
  document.getElementById('savedCount').textContent = list.length;
  const container = document.getElementById('savedList');
  if (list.length === 0) {
    container.innerHTML = '<p class="text-neutral-400 col-span-full">No saved appraisals yet. Click "+ Save" on any valuation.</p>';
    return;
  }
  container.innerHTML = list.map(item => `
    <div class="p-4 rounded-xl border border-neutral-200 bg-neutral-50/50 space-y-1.5">
      <div class="flex justify-between items-baseline">
        <strong class="text-sm text-neutral-950">${item.site_location}</strong>
        <span class="font-mono font-bold text-neutral-950">₹${item.predicted_price.toFixed(2)} L</span>
      </div>
      <p class="text-neutral-500">${item.bhk} BHK · ${item.bath} Bath · <span class="font-mono">${item.total_sqft} ft²</span></p>
      <p class="font-mono text-[10px] text-neutral-400">${item.timestamp}</p>
    </div>
  `).join('');
}

initApp();