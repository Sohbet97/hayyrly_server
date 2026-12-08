const DriverTrips = require('../../service/driverTripService');
const ApiError = require('../../exceptions/api-error');

// Intercity trips posted by drivers, and clients' responses. Errors are ApiErrors,
// rendered by the router's errorMiddleware.

function pagination(query, max = 100) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), max);
    const page  = Math.max(parseInt(query.page, 10) || 1, 1);
    return { limit, offset: (page - 1) * limit };
}

function id(value, name) {
    const n = parseInt(value, 10);
    if (isNaN(n) || n <= 0) throw ApiError.BadRequest(`Invalid ${name}`);
    return n;
}

const wrap = (fn) => async (req, res, next) => {
    try { await fn(req, res); } catch (e) { next(e); }
};

// GET /api/intercity/driver-trips?originCityId=&destinationCityId=&date=&tripType=&limit=&page=
const list = wrap(async (req, res) => {
    const { originCityId, destinationCityId, date, tripType } = req.query;
    const origin = id(originCityId, 'originCityId');
    const destination = destinationCityId ? id(destinationCityId, 'destinationCityId') : null;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw ApiError.BadRequest('date must be YYYY-MM-DD');
    if (tripType && !DriverTrips.TRIP_TYPES.includes(tripType)) {
        throw ApiError.BadRequest(`tripType must be one of: ${DriverTrips.TRIP_TYPES.join(', ')}`);
    }
    const result = await DriverTrips.listOpenTrips(
        { originCityId: origin, destinationCityId: destination, date: date || null, tripType: tripType || null },
        pagination(req.query),
    );
    res.status(200).json({ status: true, ...result });
});

// POST /api/intercity/driver-trips
const create = wrap(async (req, res) => {
    const result = await DriverTrips.postTrip(req.user, req.body);
    res.status(201).json({ status: true, result });
});

// GET /api/intercity/driver-trips/mine?includePast=true
const mine = wrap(async (req, res) => {
    const data = await DriverTrips.myTrips(req.user, {
        includePast: req.query.includePast === 'true', ...pagination(req.query),
    });
    res.status(200).json({ status: true, data });
});

// POST /api/intercity/driver-trips/:id/close
const close = wrap(async (req, res) => {
    const result = await DriverTrips.closeTrip(req.app.get('io'), req.user, id(req.params.id, 'trip id'));
    res.status(200).json({ status: true, result });
});

// POST /api/intercity/driver-trips/:id/cancel
const cancel = wrap(async (req, res) => {
    const result = await DriverTrips.cancelTrip(req.app.get('io'), req.user, id(req.params.id, 'trip id'));
    res.status(200).json({ status: true, result });
});

// POST /api/intercity/driver-trips/:id/responses
const respond = wrap(async (req, res) => {
    const result = await DriverTrips.respond(req.app.get('io'), req.user, id(req.params.id, 'trip id'), req.body);
    res.status(201).json({ status: true, result });
});

// GET /api/intercity/driver-trips/responses/mine
const myResponses = wrap(async (req, res) => {
    const data = await DriverTrips.myResponses(req.user, pagination(req.query));
    res.status(200).json({ status: true, data });
});

// DELETE /api/intercity/driver-trips/responses/:responseId
const withdraw = wrap(async (req, res) => {
    const result = await DriverTrips.withdraw(req.app.get('io'), req.user, id(req.params.responseId, 'response id'));
    res.status(200).json({ status: true, result });
});

// POST /api/intercity/driver-trips/responses/:responseId/confirm
const confirm = wrap(async (req, res) => {
    const result = await DriverTrips.confirm(req.app.get('io'), req.user, id(req.params.responseId, 'response id'));
    res.status(200).json({ status: true, result });
});

// POST /api/intercity/driver-trips/responses/:responseId/decline
const decline = wrap(async (req, res) => {
    const result = await DriverTrips.decline(req.app.get('io'), req.user, id(req.params.responseId, 'response id'));
    res.status(200).json({ status: true, result });
});

module.exports = { list, create, mine, close, cancel, respond, myResponses, withdraw, confirm, decline };
