const OrderModel = require('../../models/Order/orderModel');
const ReviewModel = require('../../models/Review/reviewModel');
const MessageModel = require('../../models/Message/messageModel');
const { User, Taxi } = require('../../db');
const { orderKeysForDriver } = require('../../socket/dispatch');
const { computePrice } = require('../../service/pricingService');
const { parseOrderInput } = require('../../service/orderInput');
const { completeOrder } = require('../../service/orderCompletion');
const { ORDER_TYPES, SERVICE_SCOPES, VEHICLE_CATEGORIES } = require('../../config/orderTypes');

// GET /api/orders/price?distanceKm=&cityId=
//   &orderType=&serviceScope=&vehicleCategory=&originCityId=&destinationCityId=
// Without the new params: city ride price, as before.
async function getOrderPrice(req, res) {
    try {
        const distanceKm = parseFloat(req.query.distanceKm);
        if (isNaN(distanceKm) || distanceKm < 0) {
            return res.status(400).json({ status: false, message: 'distanceKm required' });
        }

        const orderType       = req.query.orderType    || 'ride';
        const serviceScope    = req.query.serviceScope || 'city';
        const vehicleCategory = req.query.vehicleCategory || null;

        if (!ORDER_TYPES.includes(orderType)) {
            return res.status(400).json({ status: false, message: `orderType must be one of: ${ORDER_TYPES.join(', ')}` });
        }
        if (!SERVICE_SCOPES.includes(serviceScope)) {
            return res.status(400).json({ status: false, message: `serviceScope must be one of: ${SERVICE_SCOPES.join(', ')}` });
        }
        if (vehicleCategory && !VEHICLE_CATEGORIES.includes(vehicleCategory)) {
            return res.status(400).json({ status: false, message: `vehicleCategory must be one of: ${VEHICLE_CATEGORIES.join(', ')}` });
        }

        // Intercity is priced by the origin city's rates.
        const rawCity = serviceScope === 'intercity' ? req.query.originCityId : req.query.cityId;
        const cityId  = parseInt(rawCity, 10);
        if (serviceScope === 'intercity' && isNaN(cityId)) {
            return res.status(400).json({ status: false, message: 'originCityId required for intercity' });
        }

        const price = await computePrice({
            distanceKm,
            cityId: isNaN(cityId) ? null : cityId,
            orderType,
            serviceScope,
            vehicleCategory: orderType === 'cargo' ? vehicleCategory : null,
        });
        return res.json({ status: true, price });
    } catch (error) {
        console.error('Error getOrderPrice:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function createOrder(req, res) {
    try {
        const { value: input, error } = parseOrderInput(req.body);
        if (error) return res.status(400).json({ status: false, message: error });

        const user = await User.findByPk(input.userId, { raw: true });
        if (user?.is_blocked) {
            return res.status(403).json({ status: false, message: 'Your account has been blocked from placing orders' });
        }

        if (input.basePrice == null) {
            input.basePrice = await computePrice({
                distanceKm:      input.distanceKm,
                cityId:          input.cityId,
                orderType:       input.orderType,
                serviceScope:    input.serviceScope,
                vehicleCategory: input.vehicleCategory,
            });
        }

        const result = await OrderModel.createOrder(input);

        return res.status(201).json({ status: true, result });
    } catch (error) {
        console.error('Error createOrder:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrderById(req, res) {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const result = req.order ?? await OrderModel.getOrderById(id);
        if (!result) return res.status(404).json({ status: false, message: 'Order not found' });

        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error getOrderById:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrdersByUser(req, res) {
    try {
        const userId = parseInt(req.params.userId, 10);
        if (isNaN(userId)) return res.status(400).json({ status: false, message: 'Invalid userId' });

        const { status, paymentType, limit, page } = req.query;

        const pagination = {
            limit:  limit ? parseInt(limit, 10)  : 20,
            offset: page  ? (parseInt(page, 10) - 1) * (parseInt(limit, 10) || 20) : 0,
        };

        const result = await OrderModel.getOrdersByUser(
            userId,
            { status: status ?? null, paymentType: paymentType ?? null },
            pagination,
        );

        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getOrdersByUser:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrdersByTaxi(req, res) {
    try {
        const taxiId = parseInt(req.params.taxiId, 10);
        if (isNaN(taxiId)) return res.status(400).json({ status: false, message: 'Invalid taxiId' });

        const { status, paymentType, limit, page } = req.query;

        const pagination = {
            limit:  limit ? parseInt(limit, 10)  : 20,
            offset: page  ? (parseInt(page, 10) - 1) * (parseInt(limit, 10) || 20) : 0,
        };

        const result = await OrderModel.getOrdersByTaxi(
            taxiId,
            { status: status ?? null, paymentType: paymentType ?? null },
            pagination,
        );

        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getOrdersByTaxi:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getActiveOrdersInCity(req, res) {
    try {
        const cityId = parseInt(req.params.cityId, 10);
        if (isNaN(cityId)) return res.status(400).json({ status: false, message: 'Invalid cityId' });

        const { limit, page, taxiId } = req.query;

        const pagination = {
            limit:  limit ? parseInt(limit, 10)  : 50,
            offset: page  ? (parseInt(page, 10) - 1) * (parseInt(limit, 10) || 50) : 0,
        };

        // ?taxiId= → only the orders this driver would get as order:new (their work
        // directions and vehicle). Without it: city rides only — what this list showed
        // before courier/cargo/intercity existed.
        let profile = { workDirections: null, vehicleCategory: null };
        if (taxiId !== undefined) {
            const id = parseInt(taxiId, 10);
            if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid taxiId' });
            const taxi = await Taxi.findByPk(id, { attributes: ['work_directions', 'vehicle_category'], raw: true });
            if (!taxi) return res.status(404).json({ status: false, message: 'Taksi not found' });
            profile = { workDirections: taxi.work_directions, vehicleCategory: taxi.vehicle_category };
        }

        const result = await OrderModel.getActiveOrdersInCity(cityId, orderKeysForDriver(profile), pagination);

        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getActiveOrdersInCity:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function updateOrderStatus(req, res) {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const { status, taxiId, waitingPrice, totalPrice } = req.body;

        const allowed = ['accepted', 'arrived', 'picked_up', 'on_way', 'delivered', 'completed', 'cancelled_by_user', 'cancelled_by_driver', 'rejected'];
        if (!status || !allowed.includes(status)) {
            return res.status(400).json({ status: false, message: `status must be one of: ${allowed.join(', ')}` });
        }

        // Accepting goes through the same guarded update as socket order:accept, so a
        // REST accept can't take an order a driver already has.
        if (status === 'accepted') {
            if (!taxiId) return res.status(400).json({ status: false, message: 'taxiId is required to accept' });
            const accepted = await OrderModel.acceptOrder(id, taxiId);
            if (accepted) return res.status(200).json({ status: true, result: accepted });
            const existing = await OrderModel.getOrderById(id);
            if (!existing) return res.status(404).json({ status: false, message: 'Order not found' });
            return res.status(409).json({ status: false, message: `Order already ${existing.status}` });
        }

        // Completing (admin board, or an app via REST) runs the same steps as the
        // driver app's order:complete / order:delivered: total = base + waiting,
        // payment row, commission, driver freed, socket events, SMS. Once only —
        // an order that isn't in progress any more gets 409 and nothing is charged.
        // 'delivered' is accepted as an alias; courier/cargo log it automatically.
        if (status === 'completed' || status === 'delivered') {
            const total = totalPrice == null || totalPrice === '' ? null : Number(totalPrice);
            if (total !== null && !(total >= 0)) {
                return res.status(400).json({ status: false, message: 'totalPrice must be a number >= 0' });
            }
            const done = await completeOrder(req.app.get('io'), id, {
                totalPrice: total,
                source: `admin ${req.admin?.id ?? '?'}`,
            });
            if (done) return res.status(200).json({ status: true, result: done.order });
            const existing = await OrderModel.getOrderById(id);
            if (!existing) return res.status(404).json({ status: false, message: 'Order not found' });
            if (!existing.taxi_id) return res.status(409).json({ status: false, message: 'Order has no driver assigned' });
            return res.status(409).json({ status: false, message: `Order already ${existing.status}` });
        }

        const result = await OrderModel.updateOrderStatus(id, status, {
            taxiId:       taxiId       ?? undefined,
            waitingPrice: waitingPrice ?? undefined,
            totalPrice:   totalPrice   ?? undefined,
        });

        if (!result) return res.status(404).json({ status: false, message: 'Order not found' });

        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error updateOrderStatus:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrderLogs(req, res) {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const result = await OrderModel.getLogsByOrder(id);
        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error getOrderLogs:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrderTrack(req, res) {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const result = await OrderModel.getTrackByOrder(id);
        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error getOrderTrack:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function createReview(req, res) {
    try {
        const orderId = parseInt(req.params.id, 10);
        if (isNaN(orderId)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const { rating, comment } = req.body;
        const parsedRating = parseInt(rating, 10);
        if (isNaN(parsedRating) || parsedRating < 1 || parsedRating > 5) {
            return res.status(400).json({ status: false, message: 'rating must be an integer between 1 and 5' });
        }

        const order = req.order;
        if (req.orderRole !== 'client') {
            return res.status(403).json({ status: false, message: 'Only the client can review an order' });
        }
        if (order.status !== 'completed' || !order.taxi_id) {
            return res.status(409).json({ status: false, message: 'Only completed orders with an assigned taxi can be reviewed' });
        }

        const result = await ReviewModel.createReview({
            orderId,
            userId: order.user_id,
            taxiId: order.taxi_id,
            rating: parsedRating,
            comment: comment ?? null,
        });

        return res.status(201).json({ status: true, result });
    } catch (error) {
        if (error.original?.code === '23505' || error.code === '23505') {
            return res.status(409).json({ status: false, message: 'Order already reviewed' });
        }
        console.error('Error createReview:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getReviewsByTaxi(req, res) {
    try {
        const taxiId = parseInt(req.params.taxiId, 10);
        if (isNaN(taxiId)) return res.status(400).json({ status: false, message: 'Invalid taxiId' });

        const { limit, page } = req.query;
        const pagination = {
            limit:  limit ? parseInt(limit, 10)  : 20,
            offset: page  ? (parseInt(page, 10) - 1) * (parseInt(limit, 10) || 20) : 0,
        };

        const result = await ReviewModel.getReviewsByTaxi(taxiId, pagination);
        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getReviewsByTaxi:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getReviewsByUser(req, res) {
    try {
        const userId = parseInt(req.params.userId, 10);
        if (isNaN(userId)) return res.status(400).json({ status: false, message: 'Invalid userId' });

        const { limit, page } = req.query;
        const pagination = {
            limit:  limit ? parseInt(limit, 10)  : 20,
            offset: page  ? (parseInt(page, 10) - 1) * (parseInt(limit, 10) || 20) : 0,
        };

        const result = await ReviewModel.getReviewsByUser(userId, pagination);
        return res.status(200).json({ status: true, ...result });
    } catch (error) {
        console.error('Error getReviewsByUser:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function getOrderMessages(req, res) {
    try {
        const orderId = parseInt(req.params.id, 10);
        if (isNaN(orderId)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const { limit, page } = req.query;
        const parsedLimit = limit ? parseInt(limit, 10) : 50;
        const offset = page ? (parseInt(page, 10) - 1) * parsedLimit : 0;

        const result = await MessageModel.getMessagesByOrder(orderId, { limit: parsedLimit, offset });
        return res.status(200).json({ status: true, result });
    } catch (error) {
        console.error('Error getOrderMessages:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

async function postOrderMessage(req, res) {
    try {
        const orderId = parseInt(req.params.id, 10);
        if (isNaN(orderId)) return res.status(400).json({ status: false, message: 'Invalid order id' });

        const { body } = req.body;
        if (!body) {
            return res.status(400).json({ status: false, message: 'body is required' });
        }

        // Sender comes from the token, not the body (senderType/senderId sent by older
        // apps are ignored): the client → their user id, the driver → their taxi id.
        const senderType = req.orderRole;
        const senderId = senderType === 'client' ? req.user.id : req.order.taxi_id;

        const message = await MessageModel.addMessage({ orderId, senderType, senderId, body });

        const io = req.app.get('io');
        if (io) io.to(`order:${orderId}`).emit('chat:message', message);

        return res.status(201).json({ status: true, result: message });
    } catch (error) {
        console.error('Error postOrderMessage:', error);
        return res.status(500).json({ status: false, message: 'Internal Server Error' });
    }
}

module.exports = {
    getOrderPrice,
    createOrder,
    getOrderById,
    getOrdersByUser,
    getOrdersByTaxi,
    getActiveOrdersInCity,
    updateOrderStatus,
    getOrderLogs,
    getOrderTrack,
    createReview,
    getReviewsByTaxi,
    getReviewsByUser,
    getOrderMessages,
    postOrderMessage,
};
