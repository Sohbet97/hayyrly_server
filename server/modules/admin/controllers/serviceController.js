const ServiceService = require('../services/serviceService');
const Validator = require('../../../utils/validator');
const { serviceCreateSchema, serviceUpdateSchema } = require('../validators/service.schema');
const ApiError = require('../../../exceptions/api-error');

class ServiceController {
    static async list(req, res, next) {
        try {
            const data = await ServiceService.list();
            return res.status(200).json({ status: true, data });
        } catch (e) { next(e); }
    }

    static async create(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(serviceCreateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const result = await ServiceService.create(req.body);
            return res.status(201).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async update(req, res, next) {
        try {
            const { isError, errors } = await Validator.validate(serviceUpdateSchema, req.body);
            if (isError) throw ApiError.BadRequest(null, errors);

            const result = await ServiceService.update(req.params.id, req.body);
            return res.status(200).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async remove(req, res, next) {
        try {
            await ServiceService.remove(req.params.id);
            return res.status(200).json({ status: true });
        } catch (e) { next(e); }
    }
}

module.exports = ServiceController;
