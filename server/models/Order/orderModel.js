const crypto = require('crypto');
const { sequelize } = require('../../db');
const { isParcelOrder } = require('../../config/orderTypes');

const TRACKING_CODE_DIGITS   = 8;
const TRACKING_CODE_ATTEMPTS = 5;

// Digits only, so it can be dictated over the phone.
function generateTrackingCode() {
    return String(crypto.randomInt(0, 10 ** TRACKING_CODE_DIGITS)).padStart(TRACKING_CODE_DIGITS, '0');
}

function isTrackingCodeCollision(e) {
    const pg = e.original ?? e.parent ?? e;
    return pg?.code === '23505' && String(pg?.constraint ?? pg?.detail ?? '').includes('tracking_code');
}

// ─── CREATE ──────────────────────────────────────────────────────────────────

// Order-type fields are optional — callers that only pass the original ride fields
// (admin operator flow, older clients) get a ride/city order exactly as before.
async function createOrder({
    userId, startAddress, endAddress, startLat, startLng, endLat, endLng,
    distanceKm, paymentType, basePrice, source, createdByAdminId,
    orderType, serviceScope, cityId, originCityId, destinationCityId, scheduledAt, seatsCount,
    receiverName, receiverPhone, parcelDescription, weightKg, volumeM3, vehicleCategory,
    taxiId,
}) {
    // taxiId: create the order already assigned ('accepted') — a driver confirming a
    // response to their intercity trip. Never pushed to other drivers, never 'created'.
    const query = `
        INSERT INTO app_data.taxi_orders
            (user_id, start_address, end_address, start_location, end_location, distance_km, payment_type, base_price, status, source, created_by_admin_id,
             order_type, service_scope, city_id, origin_city_id, destination_city_id, scheduled_at, seats_count,
             receiver_name, receiver_phone, parcel_description, weight_kg, volume_m3, vehicle_category, tracking_code,
             taxi_id)
        VALUES
            ($1, $2, $3,
             ST_SetSRID(ST_MakePoint($5, $4), 4326)::geography,
             CASE WHEN $6::float IS NOT NULL AND $7::float IS NOT NULL
                  THEN ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography
                  ELSE NULL END,
             $8, $9, $10, CASE WHEN $27::int IS NULL THEN 'created' ELSE 'accepted' END, $11, $12,
             $13, $14, $15, $16, $17, $18, $19,
             $20, $21, $22, $23, $24, $25, $26,
             $27)
        RETURNING *
    `;
    const type = orderType ?? 'ride';
    const values = [
        userId,
        startAddress,
        endAddress ?? null,
        startLat,
        startLng,
        endLat ?? null,
        endLng ?? null,
        distanceKm ?? 0,
        paymentType ?? 'cash',
        basePrice ?? 0,
        source ?? 'app',
        createdByAdminId ?? null,
        type,
        serviceScope ?? 'city',
        cityId ?? null,
        originCityId ?? null,
        destinationCityId ?? null,
        scheduledAt ?? null,
        seatsCount ?? null,
        receiverName ?? null,
        receiverPhone ?? null,
        parcelDescription ?? null,
        weightKg ?? null,
        volumeM3 ?? null,
        vehicleCategory ?? null,
        null, // $26 tracking_code, set below
        taxiId ?? null,
    ];

    // Insert + (when assigned) the 'accepted' log, as acceptOrder writes it.
    const insert = () => sequelize.transaction(async (t) => {
        const rows = await sequelize.query(query, { bind: values, type: sequelize.QueryTypes.SELECT, transaction: t });
        if (taxiId != null) {
            await sequelize.query(
                `INSERT INTO app_data.taxi_order_logs (order_id, status) VALUES ($1, 'accepted')`,
                { bind: [rows[0].id], transaction: t }
            );
        }
        return rows[0];
    });

    if (!isParcelOrder(type)) return insert();

    // Parcel orders get a random tracking code; retry on the (rare) unique collision.
    for (let attempt = 1; ; attempt++) {
        values[25] = generateTrackingCode();
        try {
            return await insert();
        } catch (e) {
            if (attempt >= TRACKING_CODE_ATTEMPTS || !isTrackingCodeCollision(e)) throw e;
        }
    }
}

// ─── READ ─────────────────────────────────────────────────────────────────────

async function getOrderById(orderId) {
    const query = `
        SELECT
            o.*,
            ST_Y(o.start_location::geometry)                              AS start_lat,
            ST_X(o.start_location::geometry)                              AS start_lng,
            CASE WHEN o.end_location IS NOT NULL THEN ST_Y(o.end_location::geometry) ELSE NULL END AS end_lat,
            CASE WHEN o.end_location IS NOT NULL THEN ST_X(o.end_location::geometry) ELSE NULL END AS end_lng
        FROM app_data.taxi_orders o
        WHERE o.id = $1
    `;
    const rows = await sequelize.query(query, { bind: [orderId], type: sequelize.QueryTypes.SELECT });
    return rows[0] ?? null;
}

// filters: { status, paymentType }
// pagination: { limit, offset }
async function getOrdersByUser(userId, { status, paymentType } = {}, { limit = 20, offset = 0 } = {}) {
    const conditions = ['o.user_id = $1'];
    const values = [userId];
    let idx = 2;

    if (status)      { conditions.push(`o.status = $${idx++}`);       values.push(status); }
    if (paymentType) { conditions.push(`o.payment_type = $${idx++}`); values.push(paymentType); }

    values.push(limit, offset);

    const query = `
        SELECT
            o.id, o.status, o.payment_type,
            o.base_price, o.waiting_price, o.total_price,
            o.start_address, o.end_address,
            o.distance_km, o.created_at,
            o.order_type, o.service_scope, o.tracking_code,
            o.origin_city_id, o.destination_city_id, o.scheduled_at, o.vehicle_category,
            ST_Y(o.start_location::geometry)                              AS start_lat,
            ST_X(o.start_location::geometry)                              AS start_lng,
            CASE WHEN o.end_location IS NOT NULL THEN ST_Y(o.end_location::geometry) ELSE NULL END AS end_lat,
            CASE WHEN o.end_location IS NOT NULL THEN ST_X(o.end_location::geometry) ELSE NULL END AS end_lng,
            COUNT(*) OVER() AS total_count
        FROM app_data.taxi_orders o
        WHERE ${conditions.join(' AND ')}
        ORDER BY o.created_at DESC
        LIMIT $${idx++} OFFSET $${idx}
    `;
    const rows = await sequelize.query(query, { bind: values, type: sequelize.QueryTypes.SELECT });
    return {
        data:  rows,
        total: rows[0] ? Number(rows[0].total_count) : 0,
        limit,
        offset,
    };
}

// filters: { status, paymentType }
// pagination: { limit, offset }
async function getOrdersByTaxi(taxiId, { status, paymentType } = {}, { limit = 20, offset = 0 } = {}) {
    const conditions = ['o.taxi_id = $1'];
    const values = [taxiId];
    let idx = 2;

    if (status)      { conditions.push(`o.status = $${idx++}`);       values.push(status); }
    if (paymentType) { conditions.push(`o.payment_type = $${idx++}`); values.push(paymentType); }

    values.push(limit, offset);

    const query = `
        SELECT
            o.id, o.status, o.payment_type,
            o.base_price, o.waiting_price, o.total_price,
            o.start_address, o.end_address,
            o.distance_km, o.created_at,
            o.order_type, o.service_scope, o.tracking_code,
            o.origin_city_id, o.destination_city_id, o.scheduled_at, o.vehicle_category,
            ST_Y(o.start_location::geometry)                              AS start_lat,
            ST_X(o.start_location::geometry)                              AS start_lng,
            CASE WHEN o.end_location IS NOT NULL THEN ST_Y(o.end_location::geometry) ELSE NULL END AS end_lat,
            CASE WHEN o.end_location IS NOT NULL THEN ST_X(o.end_location::geometry) ELSE NULL END AS end_lng,
            COUNT(*) OVER() AS total_count
        FROM app_data.taxi_orders o
        WHERE ${conditions.join(' AND ')}
        ORDER BY o.created_at DESC
        LIMIT $${idx++} OFFSET $${idx}
    `;
    const rows = await sequelize.query(query, { bind: values, type: sequelize.QueryTypes.SELECT });
    return {
        data:  rows,
        total: rows[0] ? Number(rows[0].total_count) : 0,
        limit,
        offset,
    };
}

// Açyk (active) sargytlar — sürüjä iberiler.
// Same filter as order:new (socket/dispatch.js): `orderKeys` is the list from
// orderKeysForDriver() — only orders of those type/scope/vehicle combinations.
// Scheduled intercity orders are left out (they are in GET /api/intercity/trips).
// City: the order's dispatch city; orders from before migration 017 have none, so
// the client's city is used for them, as before.
// pagination: { limit, offset }
async function getActiveOrdersInCity(cityId, orderKeys, { limit = 50, offset = 0 } = {}) {
    const query = `
        SELECT
            o.id, o.user_id, o.status, o.payment_type, o.base_price,
            o.start_address, o.end_address, o.distance_km, o.created_at,
            o.order_type, o.service_scope, o.city_id, o.origin_city_id, o.destination_city_id,
            o.seats_count, o.parcel_description, o.weight_kg, o.volume_m3, o.vehicle_category,
            ST_Y(o.start_location::geometry)                              AS start_lat,
            ST_X(o.start_location::geometry)                              AS start_lng,
            CASE WHEN o.end_location IS NOT NULL THEN ST_Y(o.end_location::geometry) ELSE NULL END AS end_lat,
            CASE WHEN o.end_location IS NOT NULL THEN ST_X(o.end_location::geometry) ELSE NULL END AS end_lng,
            COUNT(*) OVER() AS total_count
        FROM app_data.taxi_orders o
        JOIN app_data.users u ON u.id = o.user_id
        WHERE o.status = 'created'
          AND COALESCE(o.city_id, u.city_id) = $1
          AND NOT (o.service_scope = 'intercity' AND o.scheduled_at IS NOT NULL)
          AND (o.order_type || ':' || o.service_scope || ':' || COALESCE(o.vehicle_category, '')) = ANY($2::text[])
        ORDER BY o.created_at ASC
        LIMIT $3 OFFSET $4
    `;
    const rows = await sequelize.query(query, { bind: [cityId, orderKeys, limit, offset], type: sequelize.QueryTypes.SELECT });
    return {
        data:  rows,
        total: rows[0] ? Number(rows[0].total_count) : 0,
        limit,
        offset,
    };
}

// ─── STATUS UPDATE ────────────────────────────────────────────────────────────

async function updateOrderStatus(orderId, status, extra = {}) {
    return sequelize.transaction(async (t) => {
        const fields = ['status = $2', 'updated_at = NOW()'];
        const values = [orderId, status];
        let idx = 3;

        if (extra.taxiId !== undefined) { fields.push(`taxi_id = $${idx++}`);       values.push(extra.taxiId); }
        if (extra.waitingPrice !== undefined) { fields.push(`waiting_price = $${idx++}`); values.push(extra.waitingPrice); }
        if (extra.totalPrice !== undefined)   { fields.push(`total_price = $${idx++}`);   values.push(extra.totalPrice); }

        const updateQuery = `
            UPDATE app_data.taxi_orders
            SET ${fields.join(', ')}
            WHERE id = $1
            RETURNING *
        `;
        const rows = await sequelize.query(updateQuery, { bind: values, type: sequelize.QueryTypes.SELECT, transaction: t });

        await sequelize.query(
            `INSERT INTO app_data.taxi_order_logs (order_id, status) VALUES ($1, $2)`,
            { bind: [orderId, status], transaction: t }
        );

        if (status === 'completed' && rows[0]) {
            await sequelize.query(
                `INSERT INTO app_data.payments (order_id, user_id, taxi_id, amount, payment_type)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (order_id) DO NOTHING`,
                { bind: [orderId, rows[0].user_id, rows[0].taxi_id, rows[0].total_price, rows[0].payment_type], transaction: t }
            );
        }

        return rows[0] ?? null;
    });
}

// Driver takes an order. The UPDATE only matches while the order is still 'created',
// so when two drivers accept at once exactly one wins; the other gets null.
// Status log is written in the same transaction.
async function acceptOrder(orderId, taxiId) {
    return sequelize.transaction(async (t) => {
        const rows = await sequelize.query(
            `UPDATE app_data.taxi_orders
             SET status = 'accepted', taxi_id = $2, updated_at = NOW()
             WHERE id = $1 AND status = 'created'
             RETURNING *`,
            { bind: [orderId, taxiId], type: sequelize.QueryTypes.SELECT, transaction: t }
        );
        if (!rows[0]) return null;

        await sequelize.query(
            `INSERT INTO app_data.taxi_order_logs (order_id, status) VALUES ($1, 'accepted')`,
            { bind: [orderId], transaction: t }
        );
        return rows[0];
    });
}

// Statuses an order can be completed from (a driver is assigned and it isn't finished).
const COMPLETABLE_STATUSES = ['accepted', 'arrived', 'picked_up', 'on_way'];

// Finishes an order exactly once. The UPDATE only matches while the order is still
// in progress, so a double tap, a retry or the board racing the driver app gets null
// back instead of completing (and charging commission) twice.
// total_price = base + waiting unless `totalPrice` is given. `delivered` (courier/cargo)
// logs 'delivered' before 'completed'. Payment row in the same transaction.
async function completeOrder(orderId, { totalPrice = null, delivered = false } = {}) {
    return sequelize.transaction(async (t) => {
        const rows = await sequelize.query(
            `UPDATE app_data.taxi_orders
             SET status = 'completed',
                 total_price = COALESCE($2::numeric, ROUND(base_price + COALESCE(waiting_price, 0), 2)),
                 updated_at = NOW()
             WHERE id = $1 AND status = ANY($3::text[]) AND taxi_id IS NOT NULL
             RETURNING *`,
            { bind: [orderId, totalPrice, COMPLETABLE_STATUSES], type: sequelize.QueryTypes.SELECT, transaction: t }
        );
        const order = rows[0];
        if (!order) return null;

        // NOW() is fixed per transaction — 'completed' gets a strictly later timestamp.
        await sequelize.query(
            delivered
                ? `INSERT INTO app_data.taxi_order_logs (order_id, status, changed_at)
                   VALUES ($1, 'delivered', NOW()), ($1, 'completed', NOW() + interval '1 millisecond')`
                : `INSERT INTO app_data.taxi_order_logs (order_id, status) VALUES ($1, 'completed')`,
            { bind: [orderId], transaction: t }
        );

        await sequelize.query(
            `INSERT INTO app_data.payments (order_id, user_id, taxi_id, amount, payment_type)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (order_id) DO NOTHING`,
            { bind: [orderId, order.user_id, order.taxi_id, order.total_price, order.payment_type], transaction: t }
        );
        return order;
    });
}

// Statuses in which a driver's cancel hands the order back to the search queue
// (before the passenger boards / the parcel is picked up).
const RETURNABLE_STATUSES = ['accepted', 'arrived'];

// Driver cancelled before pickup: log 'cancelled_by_driver' for history, then put the
// order back to 'created' with no taxi and no waiting charge, so another driver can
// accept it (order:accept requires 'created'). One transaction; the UPDATE is guarded
// on the driver and status, so a concurrent change makes this return null.
async function returnOrderToSearch(orderId, taxiId) {
    return sequelize.transaction(async (t) => {
        const rows = await sequelize.query(
            `UPDATE app_data.taxi_orders
             SET status = 'created', taxi_id = NULL, waiting_price = 0, updated_at = NOW()
             WHERE id = $1 AND taxi_id = $2 AND status = ANY($3::text[])
             RETURNING *`,
            { bind: [orderId, taxiId, RETURNABLE_STATUSES], type: sequelize.QueryTypes.SELECT, transaction: t }
        );
        if (!rows[0]) return null;

        // NOW() is fixed for the whole transaction — give 'created' a strictly later
        // timestamp so history (ordered by changed_at) shows the two rows in order.
        await sequelize.query(
            `INSERT INTO app_data.taxi_order_logs (order_id, status, changed_at)
             VALUES ($1, 'cancelled_by_driver', NOW()),
                    ($1, 'created', NOW() + interval '1 millisecond')`,
            { bind: [orderId], transaction: t }
        );
        return rows[0];
    });
}

// ─── TRACKING ─────────────────────────────────────────────────────────────────

async function addTrackPoint(orderId, lat, lng) {
    const query = `
        INSERT INTO app_data.taxi_order_tracks (order_id, location)
        VALUES ($1, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography)
    `;
    await sequelize.query(query, { bind: [orderId, lat, lng] });
}

async function getTrackByOrder(orderId) {
    const query = `
        SELECT
            ST_Y(location::geometry) AS lat,
            ST_X(location::geometry) AS lng,
            recorded_at
        FROM app_data.taxi_order_tracks
        WHERE order_id = $1
        ORDER BY recorded_at ASC
    `;
    const rows = await sequelize.query(query, { bind: [orderId], type: sequelize.QueryTypes.SELECT });
    return rows;
}

// ─── LOGS ─────────────────────────────────────────────────────────────────────

async function getLogsByOrder(orderId) {
    const query = `
        SELECT status, changed_at
        FROM app_data.taxi_order_logs
        WHERE order_id = $1
        ORDER BY changed_at ASC
    `;
    const rows = await sequelize.query(query, { bind: [orderId], type: sequelize.QueryTypes.SELECT });
    return rows;
}

// Ожidaniye wagty: 'arrived' → endStatus aralygy sekuntda.
// Rides wait until 'on_way' (passenger boards); parcels until 'picked_up'.
// The socket handlers call this *before* writing the endStatus log (the waiting price
// goes into that same update), so when there is no endStatus log after the latest
// 'arrived' yet, the wait runs until NOW(). No 'arrived' log → 0.
async function getWaitingSeconds(orderId, endStatus = 'on_way') {
    const query = `
        WITH arrived AS (
            SELECT changed_at FROM app_data.taxi_order_logs
            WHERE order_id = $1 AND status = 'arrived'
            ORDER BY changed_at DESC LIMIT 1
        )
        SELECT GREATEST(0, EXTRACT(EPOCH FROM (
            COALESCE(
                (SELECT l.changed_at FROM app_data.taxi_order_logs l, arrived a
                 WHERE l.order_id = $1 AND l.status = $2 AND l.changed_at >= a.changed_at
                 ORDER BY l.changed_at ASC LIMIT 1),
                NOW()
            ) - a.changed_at
        )))::int AS waiting_seconds
        FROM arrived a
    `;
    const rows = await sequelize.query(query, { bind: [orderId, endStatus], type: sequelize.QueryTypes.SELECT });
    return rows[0]?.waiting_seconds ?? 0;
}

// ─── INTERCITY ────────────────────────────────────────────────────────────────

// Scheduled intercity orders still open for a driver to take.
// `date` is YYYY-MM-DD in Turkmenistan time (Asia/Ashgabat, UTC+5).
async function getIntercityTrips({ originCityId, destinationCityId, date, orderType }, { limit = 50, offset = 0 } = {}) {
    const conditions = [
        `o.service_scope = 'intercity'`,
        `o.status = 'created'`,
        `o.scheduled_at IS NOT NULL`,
        `o.scheduled_at >= NOW()`,
    ];
    const values = [];
    let idx = 1;

    if (originCityId)      { conditions.push(`o.origin_city_id = $${idx++}`);      values.push(originCityId); }
    if (destinationCityId) { conditions.push(`o.destination_city_id = $${idx++}`); values.push(destinationCityId); }
    if (orderType)         { conditions.push(`o.order_type = $${idx++}`);          values.push(orderType); }
    if (date) {
        conditions.push(`(o.scheduled_at AT TIME ZONE 'Asia/Ashgabat')::date = $${idx++}::date`);
        values.push(date);
    }

    values.push(limit, offset);

    // No sender/receiver personal data — this list is browsed by drivers before accepting.
    const query = `
        SELECT
            o.id, o.user_id, o.status, o.order_type, o.service_scope,
            o.origin_city_id, o.destination_city_id, o.scheduled_at, o.seats_count,
            o.parcel_description, o.weight_kg, o.volume_m3, o.vehicle_category,
            o.start_address, o.end_address, o.distance_km, o.payment_type, o.base_price, o.created_at,
            ST_Y(o.start_location::geometry)                              AS start_lat,
            ST_X(o.start_location::geometry)                              AS start_lng,
            CASE WHEN o.end_location IS NOT NULL THEN ST_Y(o.end_location::geometry) ELSE NULL END AS end_lat,
            CASE WHEN o.end_location IS NOT NULL THEN ST_X(o.end_location::geometry) ELSE NULL END AS end_lng,
            COUNT(*) OVER() AS total_count
        FROM app_data.taxi_orders o
        WHERE ${conditions.join(' AND ')}
        ORDER BY o.scheduled_at ASC
        LIMIT $${idx++} OFFSET $${idx}
    `;
    const rows = await sequelize.query(query, { bind: values, type: sequelize.QueryTypes.SELECT });
    return {
        data:  rows.map(({ total_count, ...r }) => r),
        total: rows[0] ? Number(rows[0].total_count) : 0,
        limit,
        offset,
    };
}

// ─── PARCEL TRACKING ──────────────────────────────────────────────────────────

// Public lookup by tracking code. Returns status only — no sender or receiver
// names, phones, addresses or coordinates.
async function getParcelByTrackingCode(trackingCode) {
    const query = `
        SELECT
            o.id, o.tracking_code, o.status, o.order_type, o.service_scope,
            o.created_at, o.updated_at, o.scheduled_at,
            oc.name_tm AS origin_city_name,
            dc.name_tm AS destination_city_name
        FROM app_data.taxi_orders o
        LEFT JOIN app_data.cities oc ON oc.id = COALESCE(o.origin_city_id, o.city_id)
        LEFT JOIN app_data.cities dc ON dc.id = COALESCE(o.destination_city_id, o.city_id)
        WHERE o.tracking_code = $1
    `;
    const rows = await sequelize.query(query, { bind: [trackingCode], type: sequelize.QueryTypes.SELECT });
    const order = rows[0];
    if (!order) return null;

    const history = await getLogsByOrder(order.id);
    return {
        trackingCode:        order.tracking_code,
        status:              order.status,
        orderType:           order.order_type,
        serviceScope:        order.service_scope,
        originCityName:      order.origin_city_name ?? null,
        destinationCityName: order.destination_city_name ?? null,
        scheduledAt:         order.scheduled_at,
        createdAt:           order.created_at,
        updatedAt:           order.updated_at,
        history,
    };
}

module.exports = {
    createOrder,
    getOrderById,
    getOrdersByUser,
    getOrdersByTaxi,
    getActiveOrdersInCity,
    updateOrderStatus,
    acceptOrder,
    completeOrder,
    COMPLETABLE_STATUSES,
    returnOrderToSearch,
    RETURNABLE_STATUSES,
    addTrackPoint,
    getTrackByOrder,
    getLogsByOrder,
    getWaitingSeconds,
    getIntercityTrips,
    getParcelByTrackingCode,
};
