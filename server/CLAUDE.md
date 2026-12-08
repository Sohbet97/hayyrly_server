# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Start the server
node server.js

# No build step — plain CommonJS, no transpilation required
# No test runner configured
```

Required environment variables (`.env`):
```
DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
OTP_SECRET          # used to derive AES-256-GCM key for OTP encryption
PORT                # defaults to 3000
```

Firebase credentials must be present in `firebase/service_acount.json`.

## Architecture

This is a Node.js/Express real-time taxi dispatch backend for Turkmenistan (Hayyrly Taxi). Three external services power it:

- **PostgreSQL + PostGIS** — persistent storage, all tables live in the `app_data` schema (search_path is set at connection level). Location columns are `geography` type; queries always use `ST_MakePoint(lng, lat)` (longitude first).
- **Redis** — live taxi state only. Hash `taxi:{id}:meta` holds `{cityId, status, lat, lng, updatedAt}`; set `taxis:city:{cityId}` tracks which taxis are online per city.
- **Socket.IO** — all real-time communication (taxi location, order flow, OTP delivery, SMS gateway).

### Layer structure

| Directory | Role |
|-----------|------|
| `config/` | DB pool (`db.js`), Firebase Admin init (`firebase.js`), map DB (`mapDb.js`) |
| `routes/` | Express routers — thin, just mount controllers |
| `controller/` | HTTP request handlers |
| `models/` | Raw SQL query functions (no ORM) |
| `socket/` | Socket.IO event handlers (`taxiSocket`, `orderSocket`, `smsSocket`) |
| `service/` | `redisClient.js`, `smsService.js`, `push.service.js` |
| `middleware/` | Firebase token verification (`firebaseAuth.js`), file upload (`uploadFactory.js`) |

### Real-time flows

**Taxi location** (`socket/taxiSocket.js`): location updates are written to Redis immediately and broadcast to watchers. A 10-second debounce timer (`locationDebounce` Map) batches writes to PostgreSQL (`taxies_locations` table). On disconnect, the debounce is flushed synchronously.

**Order lifecycle** (`socket/orderSocket.js`): order status transitions are persisted in `taxi_orders` and logged to `taxi_order_logs` inside a transaction. Waiting price is calculated from the `arrived→on_way` log timestamp gap (3 free minutes, then 0.5 TMT/min). See `files/socket_schema.md` for the full event reference.

**OTP delivery** (`server.js` + `service/push.service.js`): PostgreSQL `LISTEN otp_channel` triggers on new OTP rows. `onlinePhones` / `device_tokens` track a pool of dedicated SMS-relay devices (each registered under its own SIM number via the `register` socket event), not end-user sessions. A random connected relay is picked and sent the encrypted OTP plus the real recipient's number via socket, so the relay can forward it as an actual SMS; if no relay is connected, FCM push is used to wake one up instead. OTP payload is AES-256-GCM encrypted using `OTP_SECRET`.

**SMS gateway** (`service/smsService.js`): SMS messages are not sent via an HTTP API — they are forwarded as `sms:send` socket events to a connected gateway device in the `sms:gateway` room.

### Auth

Mobile REST endpoints and socket events require the JWT that `POST /api/users/verifyOtp` returns (`{ id, phone }`, 30 days). The REST side uses `middleware/userAuth.js`: `userAuth` sets `req.user`, and helpers (`selfParam`, `ownTaxiParam`, `asSelf`, `orderAccess`) keep each user to their own data. On the socket, the token goes in `io(url, { auth: { token } })` and becomes `socket.data.user` (`socket/auth.js`). The connection itself is never refused, because SMS relays, the SMS gateway and the admin panel share the socket; each mobile event calls `requireUser`. Public exceptions: OTP send/verify, reference GETs (cities, cars, services), price, parcel tracking, map/route, `/api/otp/device`. SOS works with or without a token.

The admin panel uses `middleware/adminAuth.js`: a JWT with `typ: 'admin'` from `/api/admin/auth/login`. A mobile token never passes admin auth, and an admin token never passes user auth. `middleware/firebaseAuth.js` is legacy and unused.

### Routing overview (base `/api`)

| Prefix | Resource |
|--------|----------|
| `/users` | Auth, user profile |
| `/balance` | Add/remove balance |
| `/cities`, `/cars`, `/services` | Reference data |
| `/addresses` | Address lookup |
| `/taksi` | Taxi registration & management |
| `/orders` | Order history queries |
| `/map` | Map/place search |
| `/otp/device` | Register FCM token for OTP |
| `/route` | OSRM routing proxy |
