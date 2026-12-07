-- Distinguishes orders created by the mobile app (client-initiated) from
-- orders created by an operator/admin on the client's behalf (call-center flow),
-- and records which admin created the latter for audit/reporting.

ALTER TABLE app_data.taxi_orders
    ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app'
        CHECK (source IN ('app', 'operator')),
    ADD COLUMN IF NOT EXISTS created_by_admin_id integer
        REFERENCES app_data.admin_users(id);
