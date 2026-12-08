const yup = require('yup');
const { ORDER_TYPES, SERVICE_SCOPES, VEHICLE_CATEGORIES } = require('../../../config/orderTypes');

const pricingUpdateSchema = yup.object({
    base_price: yup.number().min(0).required(),
    price_per_km: yup.number().min(0).required(),
    free_wait_min: yup.number().min(0).required(),
    wait_price_min: yup.number().min(0).required(),
    commission_percent: yup.number().min(0).max(100).required(),
});

// PUT /api/admin/pricing/rates — upsert by (city_id, order_type, service_scope, vehicle_category).
const pricingRateSchema = yup.object({
    city_id: yup.number().integer().positive().required(),
    order_type: yup.string().oneOf(ORDER_TYPES).required(),
    service_scope: yup.string().oneOf(SERVICE_SCOPES).required()
        .test('not-ride-city', 'ride/city pricing is set in PUT /api/admin/pricing/:cityId',
            function (scope) { return !(scope === 'city' && this.parent.order_type === 'ride'); }),
    // Optional for cargo: a row without a category is the cargo fallback for that city/scope.
    vehicle_category: yup.string().oneOf(VEHICLE_CATEGORIES).nullable(),
    base_price: yup.number().min(0).default(0),
    price_per_km: yup.number().min(0).required(),
});

module.exports = { pricingUpdateSchema, pricingRateSchema };
