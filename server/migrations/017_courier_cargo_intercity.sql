-- Courier, cargo and intercity orders (mobile contract "Kurye we Ýük", 2026-12-07).
--
--  * taxi_orders: order type / scope discriminators + per-type fields + tracking code.
--    Existing rows become ride/city, so the current flow is unchanged.
--  * taxies: driver work directions + vehicle category. Existing drivers → {city_rides}.
--  * pricing_rates: admin-set per-km rates per (city, orderType, serviceScope, vehicleCategory).
--    ride/city keeps using pricing_config.
--  * New statuses picked_up / delivered for courier and cargo orders.

ALTER TABLE app_data.taxi_orders
    ADD COLUMN IF NOT EXISTS order_type text NOT NULL DEFAULT 'ride'
        CHECK (order_type IN ('ride', 'courier', 'cargo')),
    ADD COLUMN IF NOT EXISTS service_scope text NOT NULL DEFAULT 'city'
        CHECK (service_scope IN ('city', 'intercity')),
    -- City the order is dispatched in (origin city for intercity). Lets the server
    -- re-dispatch an order without the client resending cityId.
    ADD COLUMN IF NOT EXISTS city_id integer REFERENCES app_data.cities(id),
    ADD COLUMN IF NOT EXISTS origin_city_id integer REFERENCES app_data.cities(id),
    ADD COLUMN IF NOT EXISTS destination_city_id integer REFERENCES app_data.cities(id),
    ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
    ADD COLUMN IF NOT EXISTS seats_count smallint CHECK (seats_count IS NULL OR seats_count > 0),
    ADD COLUMN IF NOT EXISTS receiver_name text,
    ADD COLUMN IF NOT EXISTS receiver_phone text,
    ADD COLUMN IF NOT EXISTS parcel_description text,
    ADD COLUMN IF NOT EXISTS weight_kg numeric(10,2) CHECK (weight_kg IS NULL OR weight_kg > 0),
    ADD COLUMN IF NOT EXISTS volume_m3 numeric(10,2) CHECK (volume_m3 IS NULL OR volume_m3 > 0),
    ADD COLUMN IF NOT EXISTS vehicle_category text
        CHECK (vehicle_category IS NULL OR vehicle_category IN ('van', 'small_truck', 'large_truck')),
    -- Digits only, short enough to dictate by phone. Set for courier/cargo orders only.
    ADD COLUMN IF NOT EXISTS tracking_code text UNIQUE
        CHECK (tracking_code IS NULL OR tracking_code ~ '^[0-9]{8}$');

-- Scheduled intercity trips lookup: GET /api/intercity/trips
CREATE INDEX IF NOT EXISTS taxi_orders_intercity_trips_idx
    ON app_data.taxi_orders (origin_city_id, destination_city_id, scheduled_at)
    WHERE service_scope = 'intercity' AND status = 'created';

ALTER TABLE app_data.taxies
    ADD COLUMN IF NOT EXISTS work_directions text[] NOT NULL DEFAULT ARRAY['city_rides']::text[],
    ADD COLUMN IF NOT EXISTS vehicle_category text
        CHECK (vehicle_category IS NULL OR vehicle_category IN ('van', 'small_truck', 'large_truck'));

CREATE TABLE IF NOT EXISTS app_data.pricing_rates (
    id                SERIAL PRIMARY KEY,
    city_id           integer NOT NULL REFERENCES app_data.cities(id) ON DELETE CASCADE,
    order_type        text NOT NULL CHECK (order_type IN ('ride', 'courier', 'cargo')),
    service_scope     text NOT NULL CHECK (service_scope IN ('city', 'intercity')),
    vehicle_category  text CHECK (vehicle_category IS NULL OR vehicle_category IN ('van', 'small_truck', 'large_truck')),
    base_price        numeric(10,2) NOT NULL DEFAULT 0 CHECK (base_price >= 0),
    price_per_km      numeric(10,2) NOT NULL CHECK (price_per_km >= 0),
    updated_at        timestamptz NOT NULL DEFAULT NOW(),
    updated_by        integer REFERENCES app_data.admin_users(id),
    CHECK (NOT (order_type = 'ride' AND service_scope = 'city'))  -- that one lives in pricing_config
);

CREATE UNIQUE INDEX IF NOT EXISTS pricing_rates_combo_uidx
    ON app_data.pricing_rates (city_id, order_type, service_scope, COALESCE(vehicle_category, ''));

-- If order status is a Postgres enum (schema is managed outside this repo), add the
-- two new values. A plain text column needs nothing. Requires PostgreSQL 12+.
DO $$
DECLARE
    status_type text;
BEGIN
    SELECT t.typname INTO status_type
    FROM pg_attribute a
    JOIN pg_class c     ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type t      ON t.oid = a.atttypid
    WHERE n.nspname = 'app_data' AND c.relname = 'taxi_orders' AND a.attname = 'status'
      AND t.typtype = 'e';

    IF status_type IS NOT NULL THEN
        EXECUTE format('ALTER TYPE app_data.%I ADD VALUE IF NOT EXISTS %L', status_type, 'picked_up');
        EXECUTE format('ALTER TYPE app_data.%I ADD VALUE IF NOT EXISTS %L', status_type, 'delivered');
    END IF;

    SELECT t.typname INTO status_type
    FROM pg_attribute a
    JOIN pg_class c     ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type t      ON t.oid = a.atttypid
    WHERE n.nspname = 'app_data' AND c.relname = 'taxi_order_logs' AND a.attname = 'status'
      AND t.typtype = 'e';

    IF status_type IS NOT NULL THEN
        EXECUTE format('ALTER TYPE app_data.%I ADD VALUE IF NOT EXISTS %L', status_type, 'picked_up');
        EXECUTE format('ALTER TYPE app_data.%I ADD VALUE IF NOT EXISTS %L', status_type, 'delivered');
    END IF;
END $$;
