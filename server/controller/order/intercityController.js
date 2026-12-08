const OrderModel = require('../../models/Order/orderModel');
const { ORDER_TYPES } = require('../../config/orderTypes');

// GET /api/intercity/trips?originCityId=&destinationCityId=&date=YYYY-MM-DD&orderType=&limit=&page=
// Scheduled intercity orders still open (status 'created'). Drivers take one with
// the usual order:accept. `date` is a Turkmenistan (Asia/Ashgabat) calendar day.
async function getTrips(req, res) {
    try {
        const { originCityId, destinationCityId, date, orderType, limit, page } = req.query;

        const origin      = originCityId ? parseInt(originCityId, 10) : null;
        const destination = destinationCityId ? parseInt(destinationCityId, 10) : null;
        if (!origin || isNaN(origin)) {
            return res.status(400).json({ status: false, message: 'originCityId is required' });
        }
        if (destinationCityId && isNaN(destination)) {
            return res.status(400).json({ status: false, message: 'Invalid destinationCityId' });
        }
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return res.status(400).json({ status: false, message: 'date must be YYYY-MM-DD' });
        }
        if (orderType && !ORDER_TYPES.includes(orderType)) {
            return res.status(400).json({ status: false, message: `orderType must be one of: ${ORDER_TYPES.join(', ')}` });
        }

        const parsedLimit = Math.min(parseInt(limit, 10) || 50, 100);
        const offset = page ? (Math.max(parseInt(page, 10) || 1, 1) - 1) * parsedLimit : 0;

        const result = await OrderModel.getIntercityTrips(
            { originCityId: origin, destinationCityId: destination, date: date || null, orderType: orderType || null },
            { limit: parsedLimit, offset },
        );

        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getIntercityTrips:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

module.exports = { getTrips };
