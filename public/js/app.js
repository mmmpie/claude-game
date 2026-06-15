import {
  fetchResourceLocations,
  fetchMaps,
  buildParks,
  fetchAvailability,
  countAvailable,
  bookingUrl,
} from '/js/api.js';

// ---- DOM references ----
const form          = document.getElementById('search-form');
const arrivalInput  = document.getElementById('arrival');
const departureInput = document.getElementById('departure');
const partySizeSelect = document.getElementById('party-size');
const searchBtn     = document.getElementById('search-btn');

const progressSection = document.getElementById('progress-section');
const progressBar     = document.getElementById('progress-bar');
const progressText    = document.getElementById('progress-text');

const errorSection  = document.getElementById('error-section');
const errorMessage  = document.getElementById('error-message');
const corsInfo      = document.getElementById('cors-info');

const resultsSection = document.getElementById('results-section');
const resultsTitle   = document.getElementById('results-title');
const resultsMeta    = document.getElementById('results-meta');
const resultsGrid    = document.getElementById('results-grid');

// ---- Helpers ----

/** Format a Date as YYYY-MM-DD (local time) */
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Format an ISO date string (YYYY-MM-DD) as "Mon D, YYYY" */
function fmtDate(s) {
  // Parse as local date to avoid timezone shifts
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Number of nights between two YYYY-MM-DD strings */
function nightsBetween(start, end) {
  const s = new Date(start);
  const e = new Date(end);
  return Math.round((e - s) / (1000 * 60 * 60 * 24));
}

/** Escape HTML special chars */
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- Default dates (next Friday → Sunday) ----
function setDefaultDates() {
  const today = new Date();
  const todayStr = toDateStr(today);

  // Find next Friday (day 5)
  const dayOfWeek = today.getDay(); // 0=Sun, 5=Fri
  const daysUntilFriday = (5 - dayOfWeek + 7) % 7 || 7;
  const friday = new Date(today);
  friday.setDate(today.getDate() + daysUntilFriday);

  const sunday = new Date(friday);
  sunday.setDate(friday.getDate() + 2);

  arrivalInput.value   = toDateStr(friday);
  departureInput.value = toDateStr(sunday);
  arrivalInput.min     = todayStr;
  departureInput.min   = todayStr;
}

// ---- UI helpers ----
function showSection(el) { el.classList.remove('hidden'); }
function hideSection(el) { el.classList.add('hidden'); }

function setProgress(pct, text) {
  progressBar.style.width = `${Math.min(100, Math.round(pct))}%`;
  progressText.textContent = text;
}

function showError(msg, isCors = false) {
  hideSection(progressSection);
  errorMessage.textContent = msg;
  if (isCors) {
    showSection(corsInfo);
  } else {
    hideSection(corsInfo);
  }
  showSection(errorSection);
}

// ---- Card rendering ----

/**
 * Create and append a park card to the results grid.
 */
function appendCard(park, count, startDate, endDate, partySize) {
  const url = bookingUrl(park.mapId, startDate, endDate, partySize);
  const hasAvail = count > 0;

  const card = document.createElement('div');
  card.className = 'park-card';
  card.dataset.count = count;

  card.innerHTML = `
    <div class="park-card-header">
      <div class="park-name">${esc(park.name)}</div>
    </div>
    <div class="park-card-body">
      <div class="available-count">
        <span class="count-number${hasAvail ? '' : ' zero'}">${count}</span>
        <span class="count-label">site${count === 1 ? '' : 's'} available</span>
      </div>
      <a
        href="${esc(url)}"
        target="_blank"
        rel="noopener noreferrer"
        class="book-link${hasAvail ? '' : ' no-availability'}"
      >Book on GoingToCamp &rarr;</a>
    </div>
  `;

  resultsGrid.appendChild(card);
}

/**
 * Re-sort the results grid by data-count descending.
 */
function sortCards() {
  const cards = Array.from(resultsGrid.children);
  cards.sort((a, b) => Number(b.dataset.count) - Number(a.dataset.count));
  cards.forEach(c => resultsGrid.appendChild(c));
}

// ---- Batch helper ----
async function runInBatches(items, batchSize, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.allSettled(batch.map(fn));
    results.push(...batchResults);
  }
  return results;
}

// ---- Main search flow ----
async function runSearch(startDate, endDate, partySize) {
  // Reset UI
  hideSection(errorSection);
  hideSection(resultsSection);
  resultsGrid.innerHTML = '';
  showSection(progressSection);
  setProgress(0, 'Loading parks…');
  searchBtn.disabled = true;

  try {
    // Step 1: fetch locations + maps in parallel
    setProgress(5, 'Fetching park list…');
    const [locations, maps] = await Promise.all([
      fetchResourceLocations(),
      fetchMaps(),
    ]);

    const parks = buildParks(locations, maps);
    if (parks.length === 0) {
      showError('No campground parks found. The API may have changed.');
      return;
    }

    setProgress(10, `Found ${parks.length} parks. Checking availability…`);
    showSection(resultsSection);
    resultsTitle.textContent = 'Searching…';
    resultsMeta.textContent = '';

    // Step 2: check availability in batches of 8
    const BATCH_SIZE = 8;
    let completed = 0;
    let totalAvailable = 0;

    await runInBatches(parks, BATCH_SIZE, async (park) => {
      let count = 0;
      try {
        const data = await fetchAvailability(park, startDate, endDate, partySize);
        count = countAvailable(data);
      } catch {
        // If a single park fails, just show 0
        count = 0;
      }

      if (count > 0) {
        appendCard(park, count, startDate, endDate, partySize);
        totalAvailable += count;
      }
      completed++;

      const pct = 10 + (completed / parks.length) * 88;
      setProgress(pct, `Checked ${completed} of ${parks.length} parks…`);
    });

    // Step 3: sort and finalize
    sortCards();
    setProgress(100, 'Done!');
    hideSection(progressSection);

    const nights = nightsBetween(startDate, endDate);
    const nightLabel = nights === 1 ? '1 night' : `${nights} nights`;
    const availCount = resultsGrid.children.length;
    resultsTitle.textContent = availCount > 0
      ? `${availCount} Park${availCount === 1 ? '' : 's'} with Availability`
      : 'No availability found';
    resultsMeta.textContent =
      `${fmtDate(startDate)} – ${fmtDate(endDate)} · ${nightLabel} · Party of ${partySize} · ${parks.length} parks checked`;

  } catch (err) {
    const isCors =
      err instanceof TypeError ||
      (err.message && err.message.toLowerCase().includes('failed to fetch'));
    showError(err.message || String(err), isCors);
  } finally {
    searchBtn.disabled = false;
  }
}

// ---- Form submission ----
form.addEventListener('submit', (e) => {
  e.preventDefault();

  const startDate = arrivalInput.value;
  const endDate   = departureInput.value;
  const partySize = Number(partySizeSelect.value);

  if (!startDate || !endDate) {
    showError('Please select both an arrival and departure date.');
    return;
  }
  if (endDate <= startDate) {
    showError('Departure date must be after arrival date.');
    return;
  }

  runSearch(startDate, endDate, partySize);
});

// ---- Init ----
document.addEventListener('DOMContentLoaded', () => {
  setDefaultDates();
});

// Run immediately if DOM already loaded (module scripts defer by default)
if (document.readyState !== 'loading') {
  setDefaultDates();
}
