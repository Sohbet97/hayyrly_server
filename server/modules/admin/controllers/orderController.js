const OrderService = require('../services/orderService');
const { dispatchOrder } = require('../../../socket/dispatch');

class OrderController {
    static async getById(req, res, next) {
        try {
            const { id } = req.params;
            const order = await OrderService.getById(id);
            if (!order) return res.status(404).json({ status: false, message: 'Order not found' });
            return res.status(200).json({ status: true, order });
        } catch (e) { next(e); }
    }

    static async create(req, res, next) {
        try {
            const { order, assigned, cityId } = await OrderService.create(req.body, req.admin.id);

            const io = req.app.get('io');
            if (io) {
                // Not yet assigned — dispatch to the city's ride drivers, same as the
                // app-created order flow (socket/orderSocket.js#handleOrderCreate).
                // start/end location columns on `order` are PostGIS geography (not plain
                // lat/lng) — broadcast the original request coordinates instead.
                if (!assigned) {
                    dispatchOrder(io, { ...order, city_id: order.city_id ?? cityId }, req.body);
                }
                io.to('admin:orders').emit('order:new', order);
            }

            return res.status(201).json({ status: true, order });
        } catch (e) { next(e); }
    }

    static async list(req, res, next) {
        try {
            const { status, cityId, limit, page } = req.query;
            const result = await OrderService.list({
                status,
                cityId: cityId ? parseInt(cityId, 10) : undefined,
                limit, page,
            });
            return res.status(200).json({ status: true, ...result });
        } catch (e) { next(e); }
    }

    static async dailyReport(req, res, next) {
        try {
            const { days, from, to, cityId } = req.query;
            const data = await OrderService.dailyReport({ days, from, to, cityId: cityId ? parseInt(cityId, 10) : undefined });
            return res.status(200).json({ status: true, data });
        } catch (e) { next(e); }
    }

    static async summary(req, res, next) {
        try {
            const { from, to, cityId } = req.query;
            const result = await OrderService.summary({ from, to, cityId: cityId ? parseInt(cityId, 10) : undefined });
            return res.status(200).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async ordersByCity(req, res, next) {
        try {
            const { days, from, to } = req.query;
            const data = await OrderService.ordersByCity({ days, from, to });
            return res.status(200).json({ status: true, data });
        } catch (e) { next(e); }
    }

    static async cancellationSplit(req, res, next) {
        try {
            const { days, from, to, cityId } = req.query;
            const result = await OrderService.cancellationSplit({ days, from, to, cityId: cityId ? parseInt(cityId, 10) : undefined });
            return res.status(200).json({ status: true, result });
        } catch (e) { next(e); }
    }

    static async peakHours(req, res, next) {
        try {
            const { days, from, to, cityId } = req.query;
            const data = await OrderService.peakHours({ days, from, to, cityId: cityId ? parseInt(cityId, 10) : undefined });
            return res.status(200).json({ status: true, data });
        } catch (e) { next(e); }
    }
}

module.exports = OrderController;
