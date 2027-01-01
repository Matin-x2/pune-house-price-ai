let shapChart = null;
let bhkChart = null;
let areaChart = null;
let metricsChart = null;
let allLocalities = [];
let lastValuation = null;
let currentDisplayedPrice = 0;

// Active segmented pill state
const formState = { bhk: 3, bath: 3, balcony: 2 };

// --- Tab Navigation ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove('hidden');
  });
});

// --- Segmented Pills Builder ---
function buildPills(containerId, values, stateKey) {
  const container = document.getElementById(containerId);
  container.innerHTML = values.map(v => `
    <button type="button" data-val="${v}"
      class="pill-btn py-1.5 rounded-lg font-mono text-xs ${formState[stateKey] === v ? 'active' : ''}">
      ${v}
    </button>
  `).join('');

  container.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      formState[stateKey] = parseInt(btn.dataset.val, 10);
      container.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
}

function syncPillsUI() {
  buildPills('bhkPills', [1, 2, 3, 4, 5], 'bhk');
  buildPills('bathPills', [1, 2, 3, 4], 'bath');
  buildPills('balconyPills', [0, 1, 2, 3], 'balcony');
}

// --- Area Slider & Live Conversion Readout ---
const sqftInput = document.getElementById('total_sqft');
const sqftSlider = document.getElementById('sqftSlider');

function updateAreaHelper(val) {
  const sqft = parseFloat(val) || 0;
  const sqm = (sqft / 10.7639).toFixed(1);
  const estCarpet = Math.round(sqft / 1.2);
  document.getElementById('areaHelper').innerHTML =
    `<span>≈ ${sqm} sq.m.</span><span>Est. Carpet: ~${estCarpet.toLocaleString()} sq.ft.</span>`;
}

sqftSlider.addEventListener('input', e => {
  sqftInput.value = e.target.value;
  updateAreaHelper(e.target.value);
});

sqftInput.addEventListener('input', e => {
  const v = Math.min(Math.max(parseFloat(e.target.value) || 300, 300), 4500);
  sqftSlider.value = v;
  updateAreaHelper(e.target.value);
});

// --- Custom Searchable Locality Dropdown ---
const locInput = document.getElementById('site_location');
const locDropdown = document.getElementById('localityDropdown');

function renderLocalityDropdown(query = '') {
  const q = query.trim().toLowerCase();
  const matches = allLocalities
    .filter(l => l.site_location.toLowerCase().includes(q))
    .slice(0, 25);

  if (matches.length === 0) {
    locDropdown.innerHTML = `<div class="px-3.5 py-2.5 text-xs text-muted">No matching Pune locality found.</div>`;
    return;
  }

  const tierStyle = t => t === 'Luxury'
    ? 'text-terracotta bg-terracotta/10'
    : t === 'Mid-Segment'
      ? 'text-ochre bg-amber-100/80'
      : 'text-forest bg-forest/10';

  locDropdown.innerHTML = matches.map(l => `
    <button type="button" data-loc="${l.site_location}"
      class="w-full text-left px-3.5 py-2 hover:bg-paper flex items-center justify-between gap-2 text-xs transition">
      <div>
        <span class="font-medium text-ink">${l.site_location}</span>
        <span class="ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-medium ${tierStyle(l.tier)}">${l.tier}</span>
      </div>
      <span class="font-mono text-[11px] text-muted">₹${Math.round(l.median_pps).toLocaleString()}/ft²</span>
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
});

// --- Animated Number Roll-Up ---
function animateValue(el, start, end, duration, formatter) {
  const startTime = performance.now();
  function tick(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
    const val = start + (end - start) * eased;
    el.textContent = formatter(val);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// --- Load Initial Data ---
async function initApp() {
  syncPillsUI();
  updateAreaHelper(1250);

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
  renderTicker(allLocalities.slice(0, 6));
  renderLocalitiesTable('All');
  renderInsightsCharts(insights);
  renderMetricsLab(metrics);
  renderSavedValuations();

  // Auto-load 3 BHK Baner preset
  applyPreset('family');
}

function renderTicker(topLocs) {
  const ticker = document.getElementById('rateTicker');
  ticker.innerHTML = `<span class="font-semibold uppercase tracking-wider text-[10px] text-forest">Top Pune Rates</span>` +
    topLocs.map(l => `<span><strong class="text-ink">${l.site_location}</strong> <span class="font-mono">₹${Math.round(l.median_pps).toLocaleString()}/ft²</span></span>`).join('');
}

// --- Demo Presets ---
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
  updateAreaHelper(p.sqft);
  formState.bhk = p.bhk;
  formState.bath = p.bath;
  formState.balcony = p.balcony;
  syncPillsUI();
  document.getElementById('asking_price').value = p.ask;
  runValuation();
}

// --- Run AI Valuation ---
document.getElementById('valuationForm').addEventListener('submit', e => {
  e.preventDefault();
  runValuation();
});

['jurisdiction', 'parking', 'womanBuyer', 'underConstruction'].forEach(id => {
  document.getElementById(id).addEventListener('change', () => {
    if (lastValuation) renderAllInCost(lastValuation.predicted_price, lastValuation.total_sqft);
  });
});

async function runValuation() {
  const btn = document.getElementById('predictBtn');
  btn.textContent = 'Calculating Appraisal...';
  btn.disabled = true;

  const askingRaw = document.getElementById('asking_price').value;
  const payload = {
    site_location: locInput.value.trim(),
    area_type: document.getElementById('area_type').value,
    total_sqft: parseFloat(sqftInput.value),
    bhk: formState.bhk,
    bath: formState.bath,
    balcony: formState.balcony,
    asking_price: askingRaw ? parseFloat(askingRaw) : null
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
    btn.textContent = 'Generate AI Appraisal';
    btn.disabled = false;
  }
}

function renderPrediction(pred) {
  const priceEl = document.getElementById('predPrice');
  animateValue(priceEl, currentDisplayedPrice, pred.predicted_price, 450, v => `₹${v.toFixed(2)} L`);
  currentDisplayedPrice = pred.predicted_price;

  document.getElementById('predPps').textContent = `₹${Math.round(pred.price_per_sqft).toLocaleString()} / sq.ft.`;
  document.getElementById('predRange').textContent =
    `Typical Range: ₹${pred.confidence_range.low.toFixed(1)} L – ₹${pred.confidence_range.high.toFixed(1)} L (±MAE ₹${pred.confidence_range.mae} L)`;

  // Guardrail Warnings
  const warnBox = document.getElementById('warningsBox');
  if (pred.warnings && pred.warnings.length > 0) {
    warnBox.innerHTML = '<strong>Input Guardrail:</strong> ' + pred.warnings.join(' ');
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }

  // Visual Deal Advisor Spectrum Bar
  const wrap = document.getElementById('dealSpectrumWrap');
  if (pred.deal_advisor) {
    const d = pred.deal_advisor;
    const badge = document.getElementById('dealBadge');
    if (d.status === 'Undervalued Deal') {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-forest text-white';
    } else if (d.status === 'Overpriced') {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-terracotta text-white';
    } else {
      badge.className = 'text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-ink text-white';
    }
    badge.textContent = d.status;
    document.getElementById('dealVerdict').textContent = d.verdict;
    document.getElementById('dealAskingLabel').textContent = `Asking: ₹${d.asking_price} L`;

    // Map difference_pct (-25% overpriced -> 95% right; +25% undervalued -> 5% left)
    const clampedPct = Math.max(-25, Math.min(25, -d.difference_pct));
    const markerLeft = 50 + (clampedPct / 25) * 44;
    document.getElementById('dealMarker').style.left = `${markerLeft}%`;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

function renderShapChart(shap) {
  document.getElementById('shapBase').textContent = `Base: ₹${shap.base_value.toFixed(1)} L`;
  const labels = shap.contributions.map(c => c.feature);
  const values = shap.contributions.map(c => c.impact_lakhs);
  const colors = values.map(v => v >= 0 ? '#1B5E4A' : '#C2593F');

  if (shapChart) shapChart.destroy();
  shapChart = new Chart(document.getElementById('shapChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: 'Impact (₹ Lakhs)', data: values, backgroundColor: colors, borderRadius: 3 }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#57534E', font: { family: 'JetBrains Mono', size: 10 } }, grid: { color: '#EFECE5' } },
        y: { ticks: { color: '#18181B', font: { family: 'Plus Jakarta Sans', size: 11 } }, grid: { display: false } }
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

  // Update Animated Stacked Cost Bar widths
  document.getElementById('barBase').style.width = `${(baseLakhs / totalAllIn) * 100}%`;
  document.getElementById('barStamp').style.width = `${(stampDuty / totalAllIn) * 100}%`;
  document.getElementById('barReg').style.width = `${(registration / totalAllIn) * 100}%`;
  document.getElementById('barGst').style.width = `${(gst / totalAllIn) * 100}%`;
  document.getElementById('barPark').style.width = `${(parking / totalAllIn) * 100}%`;

  document.getElementById('costBreakdown').innerHTML = `
    <div class="flex justify-between"><span><i class="inline-block w-2 h-2 rounded-full bg-forest mr-1.5"></i>Base Valuation</span><span class="font-mono font-medium text-ink">₹${baseLakhs.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span><i class="inline-block w-2 h-2 rounded-full bg-terracotta mr-1.5"></i>Stamp Duty (${stampPct}%${womanBuyer ? ' Woman' : ''})</span><span class="font-mono text-ink">₹${stampDuty.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span><i class="inline-block w-2 h-2 rounded-full bg-ochre mr-1.5"></i>Registration (1%, cap ₹30k)</span><span class="font-mono text-ink">₹${registration.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span><i class="inline-block w-2 h-2 rounded-full bg-stone-500 mr-1.5"></i>GST (${underConst ? '5% Under-Const.' : '0% Ready'})</span><span class="font-mono text-ink">₹${gst.toFixed(2)} L</span></div>
    <div class="flex justify-between"><span><i class="inline-block w-2 h-2 rounded-full bg-stone-300 mr-1.5"></i>Parking Add-on</span><span class="font-mono text-ink">₹${parking.toFixed(2)} L</span></div>
    <div class="flex justify-between pt-2.5 border-t border-hairline text-sm font-bold text-ink">
      <span class="font-serif">Total All-In Cheque</span><span class="font-mono text-forest">₹${totalAllIn.toFixed(2)} L</span>
    </div>
    <div class="text-right font-mono text-[11px] text-muted">All-In Rate: ₹${Math.round(allInPps).toLocaleString()} / sq.ft.</div>
  `;

  // Auto-linked EMI (80% Loan, 20 Yrs, 8.5% p.a.)
  const loan = totalAllIn * 0.80 * 100000;
  const r = 8.5 / 12 / 100;
  const n = 240;
  const emi = (loan * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const minIncome = emi / 0.40;

  const emiBox = document.getElementById('emiBox');
  emiBox.innerHTML = `
    <div class="flex justify-between text-ink">
      <span>Est. Monthly EMI <span class="text-muted">(80% loan, 20y @ 8.5%)</span></span>
      <strong class="font-mono">₹${Math.round(emi).toLocaleString()}/mo</strong>
    </div>
    <div class="flex justify-between text-muted mt-1">
      <span>Recommended Monthly Income (40% rule)</span>
      <span class="font-mono">₹${Math.round(minIncome).toLocaleString()}/mo</span>
    </div>
  `;
  emiBox.classList.remove('hidden');
}

function renderComparables(comps) {
  document.getElementById('comparablesBody').innerHTML = comps.map(c => `
    <tr class="hover:bg-paper/70 transition">
      <td class="py-2.5 pr-3 font-medium text-ink">${c.site_location}</td>
      <td class="py-2.5 pr-3 text-muted">${c.bhk} BHK · ${c.bath} Bath</td>
      <td class="py-2.5 pr-3 font-mono">${Math.round(c.total_sqft)} ft²</td>
      <td class="py-2.5 pr-3 font-mono font-semibold text-forest">₹${c.price.toFixed(1)} L</td>
      <td class="py-2.5 pr-3 font-mono text-muted">₹${Math.round(c.price_per_sqft).toLocaleString()}</td>
      <td class="py-2.5 text-right"><span class="font-mono text-[11px] px-2 py-0.5 rounded bg-forest/10 text-forest font-semibold">${c.similarity_pct}%</span></td>
    </tr>
  `).join('');
}

// --- Market Insights ---
function filterTier(tier) {
  document.querySelectorAll('.tier-btn').forEach(b => {
    const active = b.textContent === tier;
    b.className = active
      ? 'tier-btn px-3 py-1.5 rounded-lg bg-forest text-white font-semibold'
      : 'tier-btn px-3 py-1.5 rounded-lg bg-sand text-ink';
  });
  renderLocalitiesTable(tier);
}

function renderLocalitiesTable(tier) {
  const filtered = tier === 'All' ? allLocalities : allLocalities.filter(l => l.tier === tier);
  const badgeColor = t => t === 'Luxury'
    ? 'text-terracotta bg-terracotta/10'
    : t === 'Mid-Segment'
      ? 'text-ochre bg-amber-100/80'
      : 'text-forest bg-forest/10';

  document.getElementById('localitiesBody').innerHTML = filtered.map(l => `
    <tr class="hover:bg-paper/70">
      <td class="py-2.5 pr-3 font-medium text-ink">${l.site_location}</td>
      <td class="py-2.5 pr-3"><span class="px-2 py-0.5 rounded font-medium ${badgeColor(l.tier)}">${l.tier}</span></td>
      <td class="py-2.5 pr-3 font-mono text-muted">${l.listings}</td>
      <td class="py-2.5 pr-3 font-mono">₹${l.median_price.toFixed(1)} L</td>
      <td class="py-2.5 text-right font-mono font-semibold text-forest">₹${Math.round(l.median_pps).toLocaleString()}</td>
    </tr>
  `).join('');
}

function renderInsightsCharts(insights) {
  const bhkData = insights.bhk_distribution.filter(b => b.bhk <= 6);
  bhkChart = new Chart(document.getElementById('bhkChart'), {
    type: 'bar',
    data: {
      labels: bhkData.map(b => `${b.bhk} BHK`),
      datasets: [{ label: 'Avg Price (₹ Lakhs)', data: bhkData.map(b => Math.round(b.avg_price)), backgroundColor: '#1B5E4A', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });

  areaChart = new Chart(document.getElementById('areaChart'), {
    type: 'bar',
    data: {
      labels: insights.area_type_comparison.map(a => a.area_type),
      datasets: [{ label: 'Avg ₹ / sq.ft.', data: insights.area_type_comparison.map(a => Math.round(a.avg_pps)), backgroundColor: '#C2593F', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });
}

// --- AI Model Lab ---
function renderMetricsLab(metrics) {
  document.getElementById('metricsBody').innerHTML = metrics.models.map(m => `
    <tr class="${m.selected ? 'bg-forest/5' : ''}">
      <td class="py-3 pr-3 font-medium text-ink">${m.model}</td>
      <td class="py-3 pr-3 font-mono font-semibold text-forest">${m.r2.toFixed(4)}</td>
      <td class="py-3 pr-3 font-mono">₹${m.mae.toFixed(2)} L</td>
      <td class="py-3 pr-3 font-mono">₹${m.rmse.toFixed(2)} L</td>
      <td class="py-3 text-right">${m.selected ? '<span class="px-2.5 py-0.5 rounded bg-forest text-white font-semibold">Selected</span>' : '<span class="text-muted">Baseline</span>'}</td>
    </tr>
  `).join('');

  metricsChart = new Chart(document.getElementById('metricsChart'), {
    type: 'bar',
    data: {
      labels: metrics.models.map(m => m.model),
      datasets: [{ label: 'Test R² Score', data: metrics.models.map(m => m.r2), backgroundColor: metrics.models.map(m => m.selected ? '#1B5E4A' : '#D6D1C7'), borderRadius: 4 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { min: 0.75, max: 0.90 } },
      plugins: { legend: { display: false } }
    }
  });
}

// --- Saved Valuations ---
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
    container.innerHTML = '<p class="text-muted col-span-full">No bookmarked appraisals yet. Click "+ Bookmark Appraisal" in the Valuation Studio.</p>';
    return;
  }
  container.innerHTML = list.map(item => `
    <div class="p-4 rounded-xl bg-paper/70 border border-hairline space-y-1.5">
      <div class="flex justify-between items-baseline">
        <strong class="font-serif text-base text-ink">${item.site_location}</strong>
        <span class="font-mono font-bold text-forest">₹${item.predicted_price.toFixed(2)} L</span>
      </div>
      <p class="text-muted">${item.bhk} BHK · ${item.bath} Bath · <span class="font-mono">${item.total_sqft} ft²</span></p>
      <p class="font-mono text-[10px] text-muted">${item.timestamp}</p>
    </div>
  `).join('');
}

initApp();
