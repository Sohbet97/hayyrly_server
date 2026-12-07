const { Marka, CarModel } = require('../../../db');
const ApiError = require('../../../exceptions/api-error');

class CarService {
    static async listMarkas() {
        const markas = await Marka.findAll({
            attributes: ['id', 'name', 'image_url'],
            include: [{ model: CarModel, as: 'models', attributes: ['id', 'name'] }],
            order: [['name', 'ASC']],
        });
        return markas.map((m) => m.get({ plain: true }));
    }

    static async createMarka({ name, image_url }) {
        const row = await Marka.create({ name, image_url: image_url ?? null });
        return row.get({ plain: true });
    }

    static async updateMarka(id, { name, image_url }) {
        const updates = {};
        if (name !== undefined) updates.name = name;
        if (image_url !== undefined) updates.image_url = image_url;

        const [affected, rows] = await Marka.update(updates, { where: { id }, returning: true });
        if (affected === 0) throw ApiError.NotFound('Marka not found');
        return rows[0].get({ plain: true });
    }

    static async deleteMarka(id) {
        const destroyed = await Marka.destroy({ where: { id } });
        if (destroyed === 0) throw ApiError.NotFound('Marka not found');
    }

    static async createCarModel({ marka_id, name }) {
        const row = await CarModel.create({ marka_id, name });
        return row.get({ plain: true });
    }

    static async updateCarModel(id, { marka_id, name }) {
        const updates = {};
        if (marka_id !== undefined) updates.marka_id = marka_id;
        if (name !== undefined) updates.name = name;

        const [affected, rows] = await CarModel.update(updates, { where: { id }, returning: true });
        if (affected === 0) throw ApiError.NotFound('Car model not found');
        return rows[0].get({ plain: true });
    }

    static async deleteCarModel(id) {
        const destroyed = await CarModel.destroy({ where: { id } });
        if (destroyed === 0) throw ApiError.NotFound('Car model not found');
    }
}

module.exports = CarService;
