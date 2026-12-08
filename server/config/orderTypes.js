// Order-type matrix for rides / courier / cargo, city / intercity.
// Mobile contract: "Kurye we Ýük — backend üçin kontrakt teklibi" (2026-12-07).

const ORDER_TYPES       = ['ride', 'courier', 'cargo'];
const SERVICE_SCOPES    = ['city', 'intercity'];
const VEHICLE_CATEGORIES = ['van', 'small_truck', 'large_truck'];
const WORK_DIRECTIONS   = ['city_rides', 'city_courier', 'intercity_passengers', 'intercity_parcels'];

const DEFAULT_ORDER_TYPE     = 'ride';
const DEFAULT_SERVICE_SCOPE  = 'city';
const DEFAULT_WORK_DIRECTIONS = ['city_rides'];

// Courier and cargo orders carry a parcel: they get a tracking code and the
// picked_up → delivered lifecycle instead of on_way → completed directly.
function isParcelOrder(orderType) {
    return orderType === 'courier' || orderType === 'cargo';
}

// Which driver work direction an order is dispatched to. Cargo has no direction of
// its own in the city — it is matched on vehicleCategory alone; intercity cargo needs
// both `intercity_parcels` and a matching vehicle.
function directionFor(orderType, serviceScope) {
    if (serviceScope === 'intercity') {
        return orderType === 'ride' ? 'intercity_passengers' : 'intercity_parcels';
    }
    if (orderType === 'ride')    return 'city_rides';
    if (orderType === 'courier') return 'city_courier';
    return null; // city cargo
}

// Accepts every shape a multipart/JSON client might send:
// ['a','b'] | 'a' | 'a,b' | '["a","b"]'. Returns undefined when absent,
// so callers can tell "not sent" from "sent empty".
function parseList(value) {
    if (value === undefined || value === null) return undefined;
    if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean);
    const str = String(value).trim();
    if (str === '') return [];
    if (str.startsWith('[')) {
        try {
            const parsed = JSON.parse(str);
            if (Array.isArray(parsed)) return parsed.map(String).map((s) => s.trim()).filter(Boolean);
        } catch { /* fall through to comma split */ }
    }
    return str.split(',').map((s) => s.trim()).filter(Boolean);
}

// → { value } on success, { error } on invalid input, {} when not sent.
function parseWorkDirections(raw) {
    const list = parseList(raw);
    if (list === undefined) return {};
    const unique = [...new Set(list)];
    const bad = unique.filter((d) => !WORK_DIRECTIONS.includes(d));
    if (bad.length) return { error: `Unknown workDirections: ${bad.join(', ')}. Allowed: ${WORK_DIRECTIONS.join(', ')}` };
    if (!unique.length) return { error: 'workDirections must contain at least one direction' };
    return { value: unique };
}

// → { value } (null clears it), { error }, or {} when not sent.
function parseVehicleCategory(raw) {
    if (raw === undefined) return {};
    if (raw === null || raw === '' || raw === 'null') return { value: null };
    if (!VEHICLE_CATEGORIES.includes(raw)) {
        return { error: `vehicleCategory must be one of: ${VEHICLE_CATEGORIES.join(', ')}` };
    }
    return { value: raw };
}

module.exports = {
    ORDER_TYPES,
    SERVICE_SCOPES,
    VEHICLE_CATEGORIES,
    WORK_DIRECTIONS,
    DEFAULT_ORDER_TYPE,
    DEFAULT_SERVICE_SCOPE,
    DEFAULT_WORK_DIRECTIONS,
    isParcelOrder,
    directionFor,
    parseWorkDirections,
    parseVehicleCategory,
};
