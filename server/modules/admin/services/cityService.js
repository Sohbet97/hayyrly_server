const { City } = require('../../../db');
const ApiError = require('../../../exceptions/api-error');

class CityService {
    static async list() {
        return City.findAll({
            attributes: ['id', 'name_tm', 'name_ru', 'name_en', 'parent_id'],
            order: [['name_tm', 'ASC']],
            raw: true,
        });
    }

    static async create({ name_tm, name_ru, name_en, parent_id }) {
        const row = await City.create({ name_tm, name_ru, name_en, parent_id: parent_id ?? null });
        return row.get({ plain: true });
    }

    static async update(id, data) {
        const updates = {};
        if (data.name_tm !== undefined) updates.name_tm = data.name_tm;
        if (data.name_ru !== undefined) updates.name_ru = data.name_ru;
        if (data.name_en !== undefined) updates.name_en = data.name_en;
        if (data.parent_id !== undefined) updates.parent_id = data.parent_id;

        const [affected, rows] = await City.update(updates, { where: { id }, returning: true });
        if (affected === 0) throw ApiError.NotFound('City not found');
        return rows[0].get({ plain: true });
    }

    static async remove(id) {
        const deleted = await City.destroy({ where: { id } });
        return deleted > 0;
    }
}

module.exports = CityService;
