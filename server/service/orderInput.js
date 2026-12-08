const {
    ORDER_TYPES, SERVICE_SCOPES, VEHICLE_CATEGORIES,
    DEFAULT_ORDER_TYPE, DEFAULT_SERVICE_SCOPE,
} = require('../config/orderTypes');

const SCHEDULE_SKEW_MS = 60_000; // tolerate a client clock a minute behind

function toNumber(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
}

function toInt(v) {
    const n = toNumber(v);
    if (n === null) return null;
    return Number.isInteger(n) ? n : NaN;
}

function str(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
}

// Validates and normalizes an order:create / POST /api/orders payload.
// Every new field is optional for the old ride/city flow: a payload without
// orderType/serviceScope is a city ride, exactly as before.
// Fields that don't apply to the order's type are dropped, not rejected.
//
// → { value } with camelCase fields ready for OrderModel.createOrder, or { error }.
// `requireCityId`: the socket flow needs a dispatch city; the REST flow never did.
function parseOrderInput(data = {}, { requireCityId = false } = {}) {
    const orderType    = data.orderType    ?? DEFAULT_ORDER_TYPE;
    const serviceScope = data.serviceScope ?? DEFAULT_SERVICE_SCOPE;

    if (!ORDER_TYPES.includes(orderType)) {
        return { error: `orderType must be one of: ${ORDER_TYPES.join(', ')}` };
    }
    if (!SERVICE_SCOPES.includes(serviceScope)) {
        return { error: `serviceScope must be one of: ${SERVICE_SCOPES.join(', ')}` };
    }

    const { userId, startAddress, startLat, startLng } = data;
    if (!userId || !startAddress || startLat == null || startLng == null) {
        return { error: 'userId, startAddress, startLat, startLng are required' };
    }

    const value = {
        userId,
        startAddress,
        endAddress:  data.endAddress ?? null,
        startLat,
        startLng,
        endLat:      data.endLat ?? null,
        endLng:      data.endLng ?? null,
        distanceKm:  data.distanceKm ?? 0,
        paymentType: data.paymentType ?? 'cash',
        basePrice:   data.basePrice ?? null, // null → server computes it
        orderType,
        serviceScope,
        cityId:            null,
        originCityId:      null,
        destinationCityId: null,
        scheduledAt:       null,
        seatsCount:        null,
        receiverName:      null,
        receiverPhone:     null,
        parcelDescription: null,
        weightKg:          null,
        volumeM3:          null,
        vehicleCategory:   null,
    };

    // ── scope ────────────────────────────────────────────────────────────────
    if (serviceScope === 'intercity') {
        const originCityId      = toInt(data.originCityId);
        const destinationCityId = toInt(data.destinationCityId);
        if (!originCityId || !destinationCityId) {
            return { error: 'originCityId and destinationCityId are required for intercity orders' };
        }
        if (originCityId === destinationCityId) {
            return { error: 'originCityId and destinationCityId must differ' };
        }
        value.originCityId      = originCityId;
        value.destinationCityId = destinationCityId;
        // Intercity orders are dispatched in the origin city.
        value.cityId = originCityId;

        if (data.scheduledAt != null && data.scheduledAt !== '') {
            const at = new Date(data.scheduledAt);
            if (Number.isNaN(at.getTime())) return { error: 'scheduledAt must be an ISO datetime' };
            if (at.getTime() < Date.now() - SCHEDULE_SKEW_MS) return { error: 'scheduledAt must be in the future' };
            value.scheduledAt = at.toISOString();
        }

        if (orderType === 'ride' && data.seatsCount != null && data.seatsCount !== '') {
            const seats = toInt(data.seatsCount);
            if (!(seats >= 1 && seats <= 50)) return { error: 'seatsCount must be an integer from 1 to 50' };
            value.seatsCount = seats;
        }
    } else {
        const cityId = toInt(data.cityId);
        if (Number.isNaN(cityId)) return { error: 'cityId must be an integer' };
        value.cityId = cityId;
    }

    if (requireCityId && !value.cityId) {
        return { error: 'userId, startAddress, startLat, startLng, cityId are required' };
    }

    // ── type ─────────────────────────────────────────────────────────────────
    if (orderType === 'courier' || orderType === 'cargo') {
        value.receiverName      = str(data.receiverName);
        value.receiverPhone     = str(data.receiverPhone);
        value.parcelDescription = str(data.parcelDescription);
    }
    if (orderType === 'courier' && !value.receiverPhone) {
        return { error: 'receiverPhone is required for courier orders' };
    }

    if (orderType === 'cargo') {
        const weightKg = toNumber(data.weightKg);
        if (!(weightKg > 0)) return { error: 'weightKg is required for cargo orders and must be > 0' };
        value.weightKg = weightKg;

        const volumeM3 = toNumber(data.volumeM3);
        if (volumeM3 !== null && !(volumeM3 > 0)) return { error: 'volumeM3 must be > 0' };
        value.volumeM3 = volumeM3;

        if (!VEHICLE_CATEGORIES.includes(data.vehicleCategory)) {
            return { error: `vehicleCategory is required for cargo orders: ${VEHICLE_CATEGORIES.join(', ')}` };
        }
        value.vehicleCategory = data.vehicleCategory;
    }

    return { value };
}

module.exports = { parseOrderInput };
