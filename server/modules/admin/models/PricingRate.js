// app_data.pricing_rates (migrations/017) — per-km rates for every order-type
// combination except ride/city, which stays in pricing_config (CityPricing).
module.exports = (sequelize, DataTypes) => {
    const PricingRate = sequelize.define('pricing_rates', {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        city_id: { type: DataTypes.INTEGER, allowNull: false },
        order_type: { type: DataTypes.TEXT, allowNull: false },
        service_scope: { type: DataTypes.TEXT, allowNull: false },
        vehicle_category: { type: DataTypes.TEXT, allowNull: true },
        base_price: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
        price_per_km: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
        updated_at: { type: DataTypes.DATE },
        updated_by: { type: DataTypes.INTEGER },
    }, {
        timestamps: false,
        tableName: 'pricing_rates',
    });

    PricingRate.associate = (db) => {
        PricingRate.belongsTo(db.City, { foreignKey: 'city_id', as: 'city' });
    };

    return PricingRate;
};
