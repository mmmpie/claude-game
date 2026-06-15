// GoingToCamp API client — all requests go through the Rails proxy at /api/*
const API_BASE = '/api';

// Category IDs for campsite types (from GoingToCamp/camply)
const CAMP_CATEGORY_IDS = new Set([
  -2147483648, // CAMP_SITE
  -2147483643, // GROUP_SITE
  -2147483647, // OVERFLOW_SITE
]);

/**
 * Fetch all resource locations (parks) from GoingToCamp.
 * @returns {Promise<Array>}
 */
export async function fetchResourceLocations() {
  const res = await fetch(`${API_BASE}/resourceLocation`);
  if (!res.ok) throw new Error(`resourceLocation request failed: ${res.status}`);
  return res.json();
}

/**
 * Fetch the maps index, which maps resourceLocationId -> mapId.
 * @returns {Promise<Array>}
 */
export async function fetchMaps() {
  const res = await fetch(`${API_BASE}/maps`);
  if (!res.ok) throw new Error(`maps request failed: ${res.status}`);
  return res.json();
}

/**
 * Join resource locations and maps into a filtered list of parks.
 * Only includes parks that have at least one campsite category.
 *
 * @param {Array} locations - from fetchResourceLocations()
 * @param {Array} maps      - from fetchMaps()
 * @returns {Array<{resourceLocationId: number, mapId: number, name: string}>}
 */
export function buildParks(locations, maps) {
  // Build a lookup from resourceLocationId -> mapId
  const mapById = new Map();
  for (const m of maps) {
    if (m.resourceLocationId != null && m.mapId != null) {
      mapById.set(m.resourceLocationId, m.mapId);
    }
  }

  const parks = [];
  for (const loc of locations) {
    // Filter: must have at least one campsite category
    const cats = loc.resourceCategoryIds || [];
    const hasCampCategory = cats.some(id => CAMP_CATEGORY_IDS.has(id));
    if (!hasCampCategory) continue;

    const mapId = mapById.get(loc.resourceLocationId);
    if (mapId == null) continue; // no map entry, skip

    const name =
      (loc.localizedValues && loc.localizedValues[0] && loc.localizedValues[0].fullName) ||
      `Park ${loc.resourceLocationId}`;

    parks.push({
      resourceLocationId: loc.resourceLocationId,
      mapId,
      name,
    });
  }

  return parks;
}

/**
 * Fetch availability for a single park.
 *
 * @param {{resourceLocationId: number, mapId: number}} park
 * @param {string} startDate - ISO date string, e.g. "2024-06-01"
 * @param {string} endDate   - ISO date string, e.g. "2024-06-03"
 * @param {number} partySize
 * @returns {Promise<Object>} - raw API response
 */
export async function fetchAvailability(park, startDate, endDate, partySize) {
  // GoingToCamp expects UTC noon-ish timestamps (T07:00:00.000Z format)
  const start = `${startDate}T07:00:00.000Z`;
  const end = `${endDate}T07:00:00.000Z`;

  const params = new URLSearchParams({
    mapId: park.mapId,
    resourceLocationId: park.resourceLocationId,
    bookingCategoryId: 0,
    startDate: start,
    endDate: end,
    isReserving: true,
    getDailyAvailability: false,
    partySize,
    numEquipment: 1,
    equipmentCategoryId: -32768,
  });

  const res = await fetch(`${API_BASE}/availability/map?${params}`);
  if (!res.ok) throw new Error(`availability request failed for park ${park.resourceLocationId}: ${res.status}`);
  return res.json();
}

/**
 * Count available sites in an availability response.
 * availability === 0 means the site is available.
 *
 * @param {Object} data - response from fetchAvailability()
 * @returns {number}
 */
export function countAvailable(data) {
  const avail = data && data.resourceAvailabilities;
  if (!avail) return 0;
  return Object.values(avail).filter(arr => arr[0]?.availability === 0).length;
}

/**
 * Build the direct booking URL on GoingToCamp.
 *
 * @param {number} mapId
 * @param {string} startDate - ISO date string
 * @param {string} endDate   - ISO date string
 * @param {number} partySize
 * @returns {string}
 */
export function bookingUrl(mapId, startDate, endDate, partySize) {
  const BOOKING_BASE = 'https://washington.goingtocamp.com';
  const start = `${startDate}T07:00:00.000Z`;
  const end = `${endDate}T07:00:00.000Z`;

  const params = new URLSearchParams({
    mapId,
    searchTabGroupId: 0,
    bookingCategoryId: 0,
    startDate: start,
    endDate: end,
    isReservationLocked: false,
    getDailyAvailability: false,
    partySize,
    numEquipment: 1,
    equipmentCategoryId: -32768,
    subEquipmentCategoryId: -32768,
  });

  return `${BOOKING_BASE}/create-booking/results?${params}`;
}
