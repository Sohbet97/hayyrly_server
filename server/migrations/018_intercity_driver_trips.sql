-- Intercity trips posted by drivers, and clients' responses to them (mobile team, 2026-12-08:
-- "drivers announce in advance, e.g. tomorrow Mary → Ashgabat; no seat counting, only
-- announcement and response").
--
--  * intercity_trips: a driver's announcement. trip_type passengers → confirmed responses
--    become intercity ride orders; parcels → intercity courier orders.
--  * intercity_trip_responses: a client's response. When the driver confirms it, the
--    server creates the order, already assigned to that driver (order_id).
--    No seat capacity: the driver decides how many responses to confirm.

CREATE TABLE IF NOT EXISTS app_data.intercity_trips (
    id                  serial PRIMARY KEY,
    taxi_id             integer NOT NULL REFERENCES app_data.taxies(id) ON DELETE CASCADE,
    trip_type           text NOT NULL DEFAULT 'passengers'
                            CHECK (trip_type IN ('passengers', 'parcels')),
    origin_city_id      integer NOT NULL REFERENCES app_data.cities(id),
    destination_city_id integer NOT NULL REFERENCES app_data.cities(id),
    departure_at        timestamptz NOT NULL,
    -- Per seat (passengers) or per parcel (parcels), set by the driver.
    price               numeric(10,2) NOT NULL CHECK (price >= 0),
    note                text,
    -- open: takes responses · closed: no new responses (confirmed orders go ahead)
    -- cancelled: called off by the driver (its confirmed orders are cancelled too)
    status              text NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'closed', 'cancelled')),
    created_at          timestamptz NOT NULL DEFAULT NOW(),
    updated_at          timestamptz NOT NULL DEFAULT NOW(),
    CHECK (origin_city_id <> destination_city_id)
);

CREATE INDEX IF NOT EXISTS intercity_trips_open_idx
    ON app_data.intercity_trips (origin_city_id, departure_at)
    WHERE status = 'open';
CREATE INDEX IF NOT EXISTS intercity_trips_taxi_idx
    ON app_data.intercity_trips (taxi_id, departure_at);

CREATE TABLE IF NOT EXISTS app_data.intercity_trip_responses (
    id                  serial PRIMARY KEY,
    trip_id             integer NOT NULL REFERENCES app_data.intercity_trips(id) ON DELETE CASCADE,
    user_id             integer NOT NULL REFERENCES app_data.users(id),
    seats_count         smallint NOT NULL DEFAULT 1 CHECK (seats_count BETWEEN 1 AND 50),
    pickup_address      text NOT NULL,
    pickup_lat          double precision NOT NULL,
    pickup_lng          double precision NOT NULL,
    dropoff_address     text,
    dropoff_lat         double precision,
    dropoff_lng         double precision,
    payment_type        text NOT NULL DEFAULT 'cash',
    note                text,
    -- parcels trips
    receiver_name       text,
    receiver_phone      text,
    parcel_description  text,
    -- pending → confirmed (order created) | declined (by driver) | withdrawn (by client)
    --         | cancelled (trip cancelled or closed while pending)
    status              text NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'confirmed', 'declined', 'withdrawn', 'cancelled')),
    order_id            integer REFERENCES app_data.taxi_orders(id) ON DELETE SET NULL,
    created_at          timestamptz NOT NULL DEFAULT NOW(),
    updated_at          timestamptz NOT NULL DEFAULT NOW()
);

-- One live response per client per trip.
CREATE UNIQUE INDEX IF NOT EXISTS intercity_trip_responses_live_uq
    ON app_data.intercity_trip_responses (trip_id, user_id)
    WHERE status IN ('pending', 'confirmed');
CREATE INDEX IF NOT EXISTS intercity_trip_responses_user_idx
    ON app_data.intercity_trip_responses (user_id, created_at DESC);
