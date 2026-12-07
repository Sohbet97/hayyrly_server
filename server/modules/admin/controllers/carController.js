const CarService = require('../services/carService');
const Validator = require('../../../utils/validator');
const { markaCreateSchema, markaUpdateSchema, carModelCreateSchema, carModelUpdateSchema } = require('../validators/car.schema');
const ApiError = require('../../../exceptions/api-error');

class CarController {
    static async listMarkas(req, res, next) {
        try {
            const data = await CarService.listMarkas();
            return res.status(200).json({ status: true, data });
        } catch (e) { next(e); }
    }

    static async createMarka(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(markaCreateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const image_url = req.files?.[0]?.savedPath ?? null;
            const result = await CarService.createMarka({ name: req.body.name, image_url });
            return res.status(201).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async updateMarka(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(markaUpdateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const image_url = req.files?.[0]?.savedPath;
            const result = await CarService.updateMarka(req.params.id, { name: req.body.name, image_url });
            return res.status(200).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async deleteMarka(req, res, next) {
        try {
            await CarService.deleteMarka(req.params.id);
            return res.status(200).json({ status: true });
        } catch (e) {
            if (e.name === 'SequelizeForeignKeyConstraintError') {
                return next(ApiError.Conflict('Marka is still in use and cannot be deleted'));
            }
            next(e);
        }
    }

    static async createCarModel(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(carModelCreateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const result = await CarService.createCarModel(req.body);
            return res.status(201).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async updateCarModel(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(carModelUpdateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const result = await CarService.updateCarModel(req.params.id, req.body);
            return res.status(200).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async deleteCarModel(req, res, next) {
        try {
            await CarService.deleteCarModel(req.params.id);
            return res.status(200).json({ status: true });
        } catch (e) {
            if (e.name === 'SequelizeForeignKeyConstraintError') {
                return next(ApiError.Conflict('Car model is still in use and cannot be deleted'));
            }
            next(e);
        }
    }
}

module.exports = CarController;
