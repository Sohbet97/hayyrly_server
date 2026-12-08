const { CityPricing, City, PricingRate } = require('../../../db');
const ApiError = require('../../../exceptions/api-error');

class PricingService {
    static async list() {
        const rows = await City.findAll({
            include: [{ model: CityPricing, as: 'pricing', required: false }],
            order: [['name_tm', 'ASC']],
        });
        return rows.map((r) => r.get({ plain: true }));
    }

    static async getByCity(cityId) {
        const row = await CityPricing.findOne({ where: { city_id: cityId }, raw: true });
        return row ?? null;
    }

    static async upsert(cityId, data, adminId) {
        const [row, created] = await CityPricing.findOrCreate({
            where: { city_id: cityId },
            defaults: {
                city_id: cityId,
                base_price: data.base_price,
                price_per_km: data.price_per_km,
                free_wait_min: data.free_wait_min,
                wait_price_min: data.wait_price_min,
                commission_percent: data.commission_percent,
                updated_at: new Date(),
                updated_by: adminId,
            },
        });

        if (!created) {
            await row.update({
                base_price: data.base_price,
                price_per_km: data.price_per_km,
                free_wait_min: data.free_wait_min,
                wait_price_min: data.wait_price_min,
                commission_percent: data.commission_percent,
                updated_at: new Date(),
                updated_by: adminId,
            });
        }

        return row.get({ plain: true });
    }

    // ── Per-combination rates (migrations/017 pricing_rates) ──────────────────
    // Every orderType × serviceScope (× vehicleCategory for cargo) except ride/city,
    // which is the pricing_config row above. Intercity rates belong to the origin city.

    static async listRates({ cityId } = {}) {
        const where = cityId ? { city_id: cityId } : {};
        return PricingRate.findAll({
            where,
            order: [['city_id', 'ASC'], ['service_scope', 'ASC'], ['order_type', 'ASC'], ['vehicle_category', 'ASC']],
            raw: true,
        });
    }

    static async upsertRate(data, adminId) {
        const city = await City.findByPk(data.city_id, { raw: true });
        if (!city) throw ApiError.NotFound('City not found');

        const key = {
            city_id: data.city_id,
            order_type: data.order_type,
            service_scope: data.service_scope,
            vehicle_category: data.order_type === 'cargo' ? (data.vehicle_category ?? null) : null,
        };
        const values = {
            base_price: data.base_price ?? 0,
            price_per_km: data.price_per_km,
            updated_at: new Date(),
            updated_by: adminId,
        };

        const existing = await PricingRate.findOne({ where: key });
        if (existing) {
            await existing.update(values);
            return existing.get({ plain: true });
        }
        const created = await PricingRate.create({ ...key, ...values });
        return created.get({ plain: true });
    }

    static async deleteRate(id) {
        const row = await PricingRate.findByPk(id);
        if (!row) throw ApiError.NotFound('Rate not found');
        await row.destroy();
        return row.get({ plain: true });
    }
}

module.exports = PricingService;
