const OrderModel = require('../../models/Order/orderModel');

// GET /api/parcels/:trackingCode — public, no auth. Status only: never sender or
// receiver names, phones, addresses or coordinates (see OrderModel.getParcelByTrackingCode).
async function getParcelByTrackingCode(req, res) {
    try {
        const { trackingCode } = req.params;
        if (!/^[0-9]{8}$/.test(trackingCode ?? '')) {
            return res.status(400).json({ status: false, message: 'trackingCode must be 8 digits' });
        }

        const result = await OrderModel.getParcelByTrackingCode(trackingCode);
        if (!result) return res.status(404).json({ status: false, message: 'Parcel not found' });

        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error getParcelByTrackingCode:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

module.exports = { getParcelByTrackingCode };
