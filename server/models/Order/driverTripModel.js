// Intercity trips posted by drivers and clients' responses to them
// (migrations/018_intercity_driver_trips.sql). Raw SQL, like the rest of models/.

const { sequelize } = require('../../db');

const SELECT = sequelize.QueryTypes.SELECT;

// Trip columns shown to anyone: the trip, both city names and public driver/car details.
// No driver phone: contact happens once the driver confirms (the order carries it).
const TRIP_PUBLIC_COLUMNS = `
    tr.id, tr.taxi_id, tr.trip_type, tr.origin_city_id, tr.destination_city_id,
    tr.departure_at, tr.price, tr.note, tr.status, tr.created_at, tr.updated_at,
    oc.name_tm AS origin_city_name, oc.name_ru AS origin_city_name_ru,
    dc.name_tm AS destination_city_name, dc.name_ru AS destination_city_name_ru,
    t.first_name AS driver_first_name, t.avatar AS driver_avatar,
    t.auto_number, t.auto_year, t.auto_image, t.marka_id, t.model_id, t.vehicle_category,
    (SELECT ROUND(AVG(r.rating)::numeric, 2) FROM app_data.order_reviews r WHERE r.taxi_id = tr.taxi_id) AS driver_rating
`;
const TRIP_JOINS = `
    JOIN app_data.taxies t  ON t.id  = tr.taxi_id
    LEFT JOIN app_data.cities oc ON oc.id = tr.origin_city_id
    LEFT JOIN app_data.cities dc ON dc.id = tr.destination_city_id
`;

// ─── Trips ────────────────────────────────────────────────────────────────────

async function createTrip({ taxiId, tripType, originCityId, destinationCityId, departureAt, price, note }) {
    const rows = await sequelize.query(
        `INSERT INTO app_data.intercity_trips
             (taxi_id, trip_type, origin_city_id, destination_city_id, departure_at, price, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        { bind: [taxiId, tripType, originCityId, destinationCityId, departureAt, price, note ?? null], type: SELECT }
    );
    return getTrip(rows[0].id);
}

async function getTrip(tripId) {
    const rows = await sequelize.query(
        `SELECT ${TRIP_PUBLIC_COLUMNS} FROM app_data.intercity_trips tr ${TRIP_JOINS} WHERE tr.id = $1`,
        { bind: [tripId], type: SELECT }
    );
    return rows[0] ?? null;
}

// Open trips that haven't left yet, earliest first. `date` = Asia/Ashgabat calendar day.
async function listOpenTrips({ originCityId, destinationCityId, date, tripType }, { limit = 50, offset = 0 } = {}) {
    const where = [
        `tr.status = 'open'`,
        `tr.departure_at > NOW()`,
        `tr.origin_city_id = $1`,
        `($2::int IS NULL OR tr.destination_city_id = $2)`,
        `($3::date IS NULL OR (tr.departure_at AT TIME ZONE 'Asia/Ashgabat')::date = $3::date)`,
        `($4::text IS NULL OR tr.trip_type = $4)`,
    ].join(' AND ');
    const bind = [originCityId, destinationCityId ?? null, date ?? null, tripType ?? null];

    const [data, count] = await Promise.all([
        sequelize.query(
            `SELECT ${TRIP_PUBLIC_COLUMNS} FROM app_data.intercity_trips tr ${TRIP_JOINS}
             WHERE ${where}
             ORDER BY tr.departure_at ASC
             LIMIT $5 OFFSET $6`,
            { bind: [...bind, limit, offset], type: SELECT }
        ),
        sequelize.query(
            `SELECT COUNT(*)::int AS total FROM app_data.intercity_trips tr WHERE ${where}`,
            { bind, type: SELECT }
        ),
    ]);
    return { data, total: count[0].total };
}

// A driver's own trips (newest departure first) with every response, including the
// client's name and phone so the driver can call before confirming.
async function listTripsByTaxi(taxiId, { includePast = false } = {}, { limit = 50, offset = 0 } = {}) {
    return sequelize.query(
        `SELECT ${TRIP_PUBLIC_COLUMNS},
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'id', rp.id, 'user_id', rp.user_id, 'status', rp.status, 'order_id', rp.order_id,
                        'seats_count', rp.seats_count, 'note', rp.note, 'payment_type', rp.payment_type,
                        'pickup_address', rp.pickup_address, 'pickup_lat', rp.pickup_lat, 'pickup_lng', rp.pickup_lng,
                        'dropoff_address', rp.dropoff_address, 'dropoff_lat', rp.dropoff_lat, 'dropoff_lng', rp.dropoff_lng,
                        'receiver_name', rp.receiver_name, 'receiver_phone', rp.receiver_phone,
                        'parcel_description', rp.parcel_description,
                        'client_name', u.full_name, 'client_phone', u.phone,
                        'created_at', rp.created_at
                    ) ORDER BY rp.created_at)
                    FROM app_data.intercity_trip_responses rp
                    JOIN app_data.users u ON u.id = rp.user_id
                    WHERE rp.trip_id = tr.id
                ), '[]'::json) AS responses
         FROM app_data.intercity_trips tr ${TRIP_JOINS}
         WHERE tr.taxi_id = $1
           AND ($2::boolean OR tr.departure_at > NOW() - INTERVAL '1 day')
         ORDER BY tr.departure_at DESC
         LIMIT $3 OFFSET $4`,
        { bind: [taxiId, includePast, limit, offset], type: SELECT }
    );
}

// Guarded status change: only from one of `fromStatuses`. → updated trip id row, or null.
async function setTripStatus(tripId, status, fromStatuses) {
    const rows = await sequelize.query(
        `UPDATE app_data.intercity_trips
         SET status = $2, updated_at = NOW()
         WHERE id = $1 AND status = ANY($3::text[])
         RETURNING id`,
        { bind: [tripId, status, fromStatuses], type: SELECT }
    );
    return rows[0] ?? null;
}

// ─── Responses ────────────────────────────────────────────────────────────────

const RESPONSE_COLUMNS = `
    rp.id, rp.trip_id, rp.user_id, rp.seats_count, rp.pickup_address, rp.pickup_lat, rp.pickup_lng,
    rp.dropoff_address, rp.dropoff_lat, rp.dropoff_lng, rp.payment_type, rp.note,
    rp.receiver_name, rp.receiver_phone, rp.parcel_description,
    rp.status, rp.order_id, rp.created_at, rp.updated_at
`;

async function createResponse(r) {
    const rows = await sequelize.query(
        `INSERT INTO app_data.intercity_trip_responses
             (trip_id, user_id, seats_count, pickup_address, pickup_lat, pickup_lng,
              dropoff_address, dropoff_lat, dropoff_lng, payment_type, note,
              receiver_name, receiver_phone, parcel_description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING *`,
        {
            bind: [
                r.tripId, r.userId, r.seatsCount, r.pickupAddress, r.pickupLat, r.pickupLng,
                r.dropoffAddress ?? null, r.dropoffLat ?? null, r.dropoffLng ?? null,
                r.paymentType ?? 'cash', r.note ?? null,
                r.receiverName ?? null, r.receiverPhone ?? null, r.parcelDescription ?? null,
            ],
            type: SELECT,
        }
    );
    return rows[0];
}

// Response + the trip it answers (trip_* columns).
async function getResponse(responseId) {
    const rows = await sequelize.query(
        `SELECT ${RESPONSE_COLUMNS},
                tr.taxi_id AS trip_taxi_id, tr.trip_type, tr.origin_city_id, tr.destination_city_id,
                tr.departure_at, tr.price AS trip_price, tr.status AS trip_status
         FROM app_data.intercity_trip_responses rp
         JOIN app_data.intercity_trips tr ON tr.id = rp.trip_id
         WHERE rp.id = $1`,
        { bind: [responseId], type: SELECT }
    );
    return rows[0] ?? null;
}

// A client's responses, newest first, each with the trip's public details.
async function listResponsesByUser(userId, { limit = 50, offset = 0 } = {}) {
    return sequelize.query(
        `SELECT ${RESPONSE_COLUMNS},
                row_to_json(trip) AS trip
         FROM app_data.intercity_trip_responses rp
         JOIN LATERAL (
             SELECT ${TRIP_PUBLIC_COLUMNS} FROM app_data.intercity_trips tr ${TRIP_JOINS} WHERE tr.id = rp.trip_id
         ) trip ON TRUE
         WHERE rp.user_id = $1
         ORDER BY rp.created_at DESC
         LIMIT $2 OFFSET $3`,
        { bind: [userId, limit, offset], type: SELECT }
    );
}

// Guarded status change: only from `fromStatus`. → updated response, or null.
async function setResponseStatus(responseId, status, fromStatus, { orderId } = {}) {
    const rows = await sequelize.query(
        `UPDATE app_data.intercity_trip_responses
         SET status = $2, updated_at = NOW(), order_id = COALESCE($4, order_id)
         WHERE id = $1 AND status = $3
         RETURNING *`,
        { bind: [responseId, status, fromStatus, orderId ?? null], type: SELECT }
    );
    return rows[0] ?? null;
}

// Every pending response of a trip → `status` (trip closed or cancelled). → the changed rows.
async function closePendingResponses(tripId, status) {
    return sequelize.query(
        `UPDATE app_data.intercity_trip_responses
         SET status = $2, updated_at = NOW()
         WHERE trip_id = $1 AND status = 'pending'
         RETURNING *`,
        { bind: [tripId, status], type: SELECT }
    );
}

async function confirmedResponses(tripId) {
    return sequelize.query(
        `SELECT ${RESPONSE_COLUMNS} FROM app_data.intercity_trip_responses rp
         WHERE rp.trip_id = $1 AND rp.status = 'confirmed'`,
        { bind: [tripId], type: SELECT }
    );
}

module.exports = {
    createTrip, getTrip, listOpenTrips, listTripsByTaxi, setTripStatus,
    createResponse, getResponse, listResponsesByUser, setResponseStatus,
    closePendingResponses, confirmedResponses,
};
