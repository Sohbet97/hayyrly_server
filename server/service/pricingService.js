const { CityPricing, PricingRate } = require('../db');

// Fallback when a city has no pricing_config row (was env-only before migration 001).
const BASE_PRICE   = parseFloat(process.env.ORDER_BASE_PRICE)   || 10;
const PRICE_PER_KM = parseFloat(process.env.ORDER_PRICE_PER_KM) || 2.5;

// Single source of the order price formula: price = base + distanceKm × perKm.
// Used by GET /api/orders/price, socket order:create, REST POST /api/orders and the
// admin (operator) order flow, so a preview always matches what gets charged.
//
// Rate lookup:
//   ride / city        → pricing_config for the city (unchanged behaviour)
//   everything else    → pricing_rates for (city, orderType, serviceScope, vehicleCategory),
//                        then the same row without a vehicle category,
//                        then pricing_config as a last resort (logged — an admin should add a rate).
// `cityId` is the dispatch city: the city itself, or the origin city for intercity.
async function getRate({ cityId, orderType = 'ride', serviceScope = 'city', vehicleCategory = null }) {
    if (cityId && !(orderType === 'ride' && serviceScope === 'city')) {
        const candidates = vehicleCategory ? [vehicleCategory, null] : [null];
        for (const category of candidates) {
            const rate = await PricingRate.findOne({
                where: { city_id: cityId, order_type: orderType, service_scope: serviceScope, vehicle_category: category },
                raw: true,
            });
            if (rate) {
                return { basePrice: parseFloat(rate.base_price), pricePerKm: parseFloat(rate.price_per_km), source: 'pricing_rates' };
            }
        }
        console.warn(`pricing: no pricing_rates row for city ${cityId} ${orderType}/${serviceScope}/${vehicleCategory ?? '-'} — using city ride pricing`);
    }

    if (cityId) {
        const pricing = await CityPricing.findOne({ where: { city_id: cityId }, raw: true });
        if (pricing) {
            return { basePrice: parseFloat(pricing.base_price), pricePerKm: parseFloat(pricing.price_per_km), source: 'pricing_config' };
        }
    }

    return { basePrice: BASE_PRICE, pricePerKm: PRICE_PER_KM, source: 'default' };
}

async function computePrice({ distanceKm, ...combo }) {
    const { basePrice, pricePerKm } = await getRate(combo);
    return Math.round((basePrice + (Number(distanceKm) || 0) * pricePerKm) * 100) / 100;
}

module.exports = { getRate, computePrice };
