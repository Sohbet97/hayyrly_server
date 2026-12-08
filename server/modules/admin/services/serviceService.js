const { Service } = require('../../../db');
const ApiError = require('../../../exceptions/api-error');

class ServiceService {
    static async list() {
        return Service.findAll({ order: [['id', 'ASC']], raw: true });
    }

    static async create({ name_tm, name_ru, name_en, emoji }) {
        const row = await Service.create({ name_tm, name_ru, name_en, emoji: emoji ?? null });
        return row.get({ plain: true });
    }

    static async update(id, data) {
        const updates = {};
        if (data.name_tm !== undefined) updates.name_tm = data.name_tm;
        if (data.name_ru !== undefined) updates.name_ru = data.name_ru;
        if (data.name_en !== undefined) updates.name_en = data.name_en;
        if (data.emoji !== undefined) updates.emoji = data.emoji;

        const [affected, rows] = await Service.update(updates, { where: { id }, returning: true });
        if (affected === 0) throw ApiError.NotFound('Service not found');
        return rows[0].get({ plain: true });
    }

    static async remove(id) {
        const destroyed = await Service.destroy({ where: { id } });
        if (destroyed === 0) throw ApiError.NotFound('Service not found');
    }
}

module.exports = ServiceService;
