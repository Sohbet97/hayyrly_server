# Socket.IO Schema — Hayyrly Taxi

**URL:** `ws://localhost:3000`  
**Namespace:** `/` (default)

---

## Baglanyşyk (Connection)

### Token (hökmany — mobil programmalar)

Mobil programma `POST /api/users/verifyOtp`-den alan tokeni bilen baglanýar:

```js
const socket = io(URL, { auth: { token: "<verifyOtp token>" } })
// ýa-da header: Authorization: Bearer <token>, ýa-da ?token=<token>
```

- Baglanyşyk hiç haçan ret edilmeýär (SMS relay, SMS gateway we admin panel tokensiz birikýär),
  emma **her mobil event** login talap edýär. Tokensiz: `order:error` / `taxi:error` /
  `support:error` → `"Login required: connect with auth: { token }"`.
- Token iberilip, ýöne nädogry ýa-da möhleti geçen bolsa — birikenden soň:
  `on("auth:error", { "message": "Invalid or expired token — log in again" })`.
  Täzeden login edip, täze token bilen gaýtadan birikmeli.
- Ulanyjy diňe öz maglumatlary bilen işläp bilýär: `userId` serwer tarapyndan tokenden alynýar
  (payload-da başga `userId` iberilse — ýalňyşlyk), `taxi:register` diňe öz taksiňiz bilen,
  `order:watch` / `chat:send` / `order:cancel` diňe öz sargydyňyz üçin.
- `sos:trigger` tokensiz hem kabul edilýär (gyssagly ýagdaý), `userId` diňe tokenden.
- Birikende ulanyjy `user:{id}` otagyna goşulýar (sürüji syýahatlary boýunça habarlar — 12-nji bölüm).

### register (SMS relay enjamlary)

SMS relay enjamy baglanandan soň `register` ibermeli (mobil programmalar üçin däl):

```json
emit("register", {
  "phone": "+99361000000",
  "token": "FCM_TOKEN_HERE"
})
```

Taksi sürüjisi goşmaça `taxi:register` ibermeli:

```json
emit("taxi:register", {
  "taxiId": 1,
  "cityId": 1,
  "workDirections":  ["city_rides", "city_courier"],   // optional
  "vehicleCategory": "van"                             // optional
})
// workDirections: "city_rides" | "city_courier" | "intercity_passengers" | "intercity_parcels"
// vehicleCategory: "van" | "small_truck" | "large_truck" | null — ýük (cargo) sargytlary üçin
// Iberilmese — sürüjiniň profilinden alynýar (PUT /api/taksi/:id); profilde-de ýok bolsa ["city_rides"].
```

```json
on("taxi:registered", {
  "taxiId": 1,
  "cityId": 1,
  "workDirections":  ["city_rides", "city_courier"],
  "vehicleCategory": "van"
})
```

---

## Taksi — Lokasion we Status

### Lokasion ibermek
```json
emit("taxi:location", { "lat": 37.9601, "lng": 58.3794 })
```
```json
on("taxi:location:update", { "taxiId": 1, "lat": 37.9601, "lng": 58.3794, "status": "free" })
```

### Status üýtgetmek
```json
emit("taxi:status", { "status": "free" })
// status: "free" | "busy"
```
```json
on("taxi:status:updated", { "taxiId": 1, "status": "free" })
on("taxi:status:update",  { "taxiId": 1, "status": "free" })
```

---

## Taksi — Synlamak (Watch)

### Bir taksi synlamak
```json
emit("client:watch",   { "taxiId": 1 })
emit("client:unwatch", { "taxiId": 1 })
```

### Şäher boýunça ähli taksileri synlamak
```json
emit("client:watch:city",   { "cityId": 1 })
emit("client:unwatch:city", { "cityId": 1 })
```

### Şäherdäki ähli taksileri almak (bir gezek)
```json
emit("client:get:taxis", { "cityId": 1 })
```
```json
on("city:taxis", {
  "cityId": 1,
  "taxis": [
    { "taxiId": "1", "lat": 37.96, "lng": 58.37, "status": "free" }
  ]
})
```

---

## Sargyt Akymы (Order Flow)

```
PASSENGER                        SERVER                         DRIVER
─────────────────────────────────────────────────────────────────────
order:create ──────────────────► DB row döredilýär
              ◄────────────────── order:created (passenger-a)
                                  order:new ────────────────────────► (şu görnüşe hyzmat edýän taksiler)

              ◄──────────────────────────────── order:accept
order:accepted ◄─────────────── status=accepted, taxi=busy

              ◄──────────────────────────────── order:arrived
order:arrived ◄──────────────── status=arrived

              ◄──────────────────────────────── order:on_way
order:on_way  ◄──────────────── waiting price hasaplanýar

              ◄──────────────────────────────── order:track (her 10s)
order:track ◄────────────────── GPS nokady ýazylýar

              ◄──────────────────────────────── order:complete
order:completed ◄────────────── total = base + waiting
```

---

### 1. Sargyt döretmek (Passenger → Server)

```json
emit("order:create", {
  "userId":       1,
  "cityId":       1,
  "startAddress": "Bitarap Turkmenistan 123",
  "endAddress":   "Garaşsyzlyk 45",
  "startLat":     37.9601,
  "startLng":     58.3794,
  "endLat":       37.9750,
  "endLng":       58.4100,
  "distanceKm":   3.2,
  "paymentType":  "cash",
  "basePrice":    12.0
})
// endAddress, endLat, endLng — optional (null bolup biler)
// paymentType: "cash" | "balance" | "card"
// basePrice — optional: iberilmese server hasaplaýar (GET /api/orders/price bilen deň)
```

**Kurýer / ýük / şäherara meýdanlary** (hemmesi optional — iberilmese şäher içi taksi sargydy):

| Meýdan | Görnüş | Haçan |
|---|---|---|
| `orderType` | `"ride"` \| `"courier"` \| `"cargo"` | default `"ride"` |
| `serviceScope` | `"city"` \| `"intercity"` | default `"city"` |
| `originCityId`, `destinationCityId` | int | intercity üçin hökmany; `cityId` = `originCityId` |
| `scheduledAt` | ISO datetime | intercity, optional — bar bolsa `order:new` iberilmeýär, sargyt `GET /api/intercity/trips`-da görünýär |
| `seatsCount` | int 1–50 | intercity ride, optional |
| `receiverName` | string | courier/cargo, optional |
| `receiverPhone` | string | courier üçin hökmany |
| `parcelDescription` | string | courier/cargo, optional |
| `weightKg` | number > 0 | cargo üçin hökmany |
| `volumeM3` | number > 0 | cargo, optional |
| `vehicleCategory` | `"van"` \| `"small_truck"` \| `"large_truck"` | cargo üçin hökmany |

Courier we cargo sargytlaryna 8 sanly yzarlaýyş kody berilýär (`order:created` → `trackingCode`).
Ony `GET /api/parcels/:trackingCode` bilen auth-syz barlap bolýar.
`receiverPhone` bar bolsa, alyja SMS iberilýär: sargyt döredilende (kod bilen), `picked_up` we `delivered` wagtynda.

**`order:new` kime gidýär:**

| orderType / serviceScope | Sürüji |
|---|---|
| ride / city | `city_rides`, şol şäher |
| courier / city | `city_courier`, şol şäher |
| cargo / city | `vehicleCategory` gabat gelýän, şol şäher |
| ride / intercity | `intercity_passengers`, `originCityId` şäheri |
| courier / intercity | `intercity_parcels`, `originCityId` şäheri |
| cargo / intercity | `intercity_parcels` + `vehicleCategory` gabat gelýän, `originCityId` şäheri |

`scheduledAt` bar bolan intercity sargytlar iberilmeýär.

**Passenger-a jogap:**
```json
on("order:created", {
  "orderId":      42,
  "trackingCode": "40517283",   // courier/cargo; ride üçin null
  "order":        { ...order object... }
})
```

**Şu sargyda hyzmat edýän taksilere:**
```json
on("order:new", {
  "orderId":      42,
  "userId":       1,
  "startAddress": "Bitarap Turkmenistan 123",
  "endAddress":   "Garaşsyzlyk 45",
  "startLat":     37.9601,
  "startLng":     58.3794,
  "endLat":       37.9750,
  "endLng":       58.4100,
  "distanceKm":   3.2,
  "paymentType":  "cash",
  "basePrice":    12.0,
  "orderType":         "ride",
  "serviceScope":      "city",
  "cityId":            1,
  "originCityId":      null,
  "destinationCityId": null,
  "scheduledAt":       null,
  "seatsCount":        null,
  "parcelDescription": null,
  "weightKg":          null,
  "volumeM3":          null,
  "vehicleCategory":   null
})
// receiverName / receiverPhone bu ýerde ýok — diňe order:accepted-daky "order"-da.
```

---

### 2. Sargydy kabul etmek (Driver → Server)

```json
emit("order:accept", { "orderId": 42 })
// Diňe taxi:register edilen soket ibermeli
```

**Ikisine-de (passenger + driver):**
```json
on("order:accepted", {
  "orderId": 42,
  "taxiId":  1,
  "order":   { ...order object... }
})
```

---

### 3. Sürüji geldi (Driver → Server)

```json
emit("order:arrived", { "orderId": 42 })
```

```json
on("order:arrived", {
  "orderId": 42,
  "order":   { ...order object... }
})
```

---

### 4. Ýola düşdük (Driver → Server)

```json
emit("order:on_way", { "orderId": 42 })
```

```json
on("order:on_way", {
  "orderId":        42,
  "waitingSeconds": 245,
  "waitingPrice":   1.0,
  "order":          { ...order object... }
})
// Ilkinji 3 minut mugt, soňra 0.5 TMT/min hasaplanýar
```

---

### 4a. Kurýer / ýük: ýük alyndy (Driver → Server)

Diňe `courier` we `cargo` üçin. Tertip: `order:arrived` → **`order:picked_up`** → `order:on_way` → **`order:delivered`**.
Bu sargytlarda `order:on_way` diňe `picked_up`-dan soň kabul edilýär; garaşma bahasy `arrived → picked_up` boýunça hasaplanýar.

```json
emit("order:picked_up", { "orderId": 42 })
```

**Ikisine-de:**
```json
on("order:picked_up", {
  "orderId":        42,
  "waitingSeconds": 240,
  "waitingPrice":   0.5,
  "order":          { ...order object... }
})
```

---

### 5. GPS treki ibermek (Driver → Server) — ýolda wagty

```json
emit("order:track", {
  "orderId": 42,
  "lat":     37.9650,
  "lng":     58.3850
})
```

**Passenger-a:**
```json
on("order:track", {
  "orderId": 42,
  "lat":     37.9650,
  "lng":     58.3850,
  "taxiId":  1
})
```

---

### 6. Sargyt tamamlandy (Driver → Server)

```json
emit("order:complete", { "orderId": 42 })
```

```json
on("order:completed", {
  "orderId":    42,
  "totalPrice": 13.0,
  "order":      { ...order object... }
})
// totalPrice = basePrice + waitingPrice
```

> Sargyt diňe bir gezek tamamlanýar: diňe bellenen sürüji, diňe `accepted` / `arrived` / `picked_up` / `on_way` ýagdaýynda.
> Gaýtadan iberilse (iki gezek basylsa) `order:error` gelýär, komissiýa ikinji gezek alynmaýar.
> Admin paneli (`PATCH /api/orders/:id/status` → `completed`) hem edil şu ädimleri ýerine ýetirýär.

---

### 6a. Kurýer / ýük: gowşuryldy (Driver → Server)

`courier` we `cargo` sargytlary `order:complete` däl-de, şu bilen tamamlanýar (`order:complete` ret edilýär).
Status `on_way` bolmaly. Server `delivered` ýazýar, soň sargydy `completed` edýär (töleg, komissiýa, baha bermek adaty ýaly).

```json
emit("order:delivered", { "orderId": 42 })
```

**Ikisine-de** (yzly-yzyna):
```json
on("order:delivered", { "orderId": 42, "totalPrice": 26.5, "order": { ...order object... } })
on("order:completed", { "orderId": 42, "totalPrice": 26.5, "order": { ...order object... } })
```

---

### 7. Ýatyrmak (Passenger ýa Driver → Server)

```json
emit("order:cancel", {
  "orderId": 42,
  "cityId":  1
})
// cityId — optional: diňe migration 017-den öňki köne sargytlar üçin gerek
// (täze sargytlarda şäher sargydyň özünde saklanýar)
```

```json
on("order:cancelled", {
  "orderId":      42,
  "cancelledBy":  "driver",
  "redispatched": true,
  "order":        { ...order object... }
})
// cancelledBy: "user" | "driver"
// redispatched: true — sargyt ýatyrylmady, täze sürüji gözlenýär (order.status = "created").
//               Müşderi programmasy sargyt ekranyny ýapmaly däl, täzeden order:accepted garaşmaly.
```

> **Sürüji ýatyrsa:**
> - `accepted` ýa `arrived` ýagdaýynda — sargyt `created`-e gaýdýar (taxi_id = null, garaşma bahasy 0),
>   şu görnüşe hyzmat edýän beýleki sürüjilere täzeden `order:new` iberilýär (ýatyran sürüjä däl).
>   Meýilleşdirilen intercity sargyt `GET /api/intercity/trips`-a gaýdýar. Taryhda `cancelled_by_driver` → `created` ýazylýar.
> - `picked_up` ýa `on_way` ýagdaýynda — sargyt `cancelled_by_driver` bilen gutarýar, täzeden iberilmeýär.
> - Diňe sargyda bellenen sürüji ýatyryp bilýär. Gutaran sargydy (`completed`, `cancelled_*`, `rejected`) ýatyryp bolmaýar.

---

### 8. Sargydy synlamak (Passenger, geç baglananda)

```json
emit("order:watch", { "orderId": 42 })
// Diňe sargydyň müşderisi we oňa bellenen sürüji. Başgalaryna: order:error "Not your order"
```

---

### 9. Söhbetdeşlik — sargyt çaty (Passenger ↔ Driver → Server)

> Sargyt çaty diňe **client ↔ driver** üçin. Admin bu çata ýazyp bilmeýär — diňe `GET /api/admin/orders/:id/messages` arkaly gözegçilik üçin okaýar. Admin ulanyjy bilen gürleşmek üçin aşakdaky **10-njy bölümdäki** goldaw çatyny ulanýar.

```json
emit("chat:send", {
  "orderId": 42,
  "body":    "Salam, men gapyň öňünde"
})
// Iberiji tokenden kesgitlenýär (senderType/senderId iberilse — hasaba alynmaýar):
//   sargydyň müşderisi → sender_type "client", sender_id = users.id
//   bellenen sürüji    → sender_type "driver", sender_id = taxies.id
// Başgalar: order:error "Not your order"
```

Sargyt otagyndaky ähliler alýar:
```json
on("chat:message", {
  "id":          15,
  "order_id":    42,
  "sender_type": "client",
  "sender_id":   7,
  "body":        "Salam, men gapyň öňünde",
  "created_at":  "2026-07-16T10:15:00.000Z"
})
```

---

### 10. Goldaw çaty — user ↔ admin (Söhbetdeşlik order-a bagly däl)

> Ulanyjynyň admin bilen ýeke-täk, üznüksiz gürrüňdeşlik dessesi (thread). Sargyda bagly däl — balans, şikaýat we ş.m. üçin.

```json
emit("support:watch", { "userId": 7 })
// Ulanyjy öz thread otagyna birikýär, admin jogaplaryny göni alar ýaly
```

```json
emit("support:send", {
  "message":  "Salam, kömek gerek",
  "photoUrl": null
})
// message ýa-da photoUrl-yň biri hökmany; userId tokenden (iberilse — öz id-ňiz bolmaly)
```

Ulanyja we `admin:support` otagyndaky adminlere ýaýradylýar:
```json
on("support:message", {
  "id":          3,
  "user_id":     7,
  "sender_type": "user",
  "sender_id":   7,
  "message":     "Salam, kömek gerek",
  "photo_url":   null,
  "is_read":     false,
  "created_at":  "2026-07-23T10:15:00.000Z"
})
```

> Admin jogaby REST arkaly (`POST /api/admin/support/:userId/messages`) ýazylýar we şol bir `support:user:${userId}` + `admin:support` otaglaryna ýaýradylýar. Taryhy almak: `GET /api/support/user/:userId/messages` (ulanyjy) / `GET /api/admin/support/:userId/messages` (admin, tredler sanawy: `GET /api/admin/support`).

---

### 11. SOS signaly (Passenger/Driver → Server)

```json
emit("sos:trigger", {
  "orderId": 42,
  "taxiId":  1,
  "phone":   "+99361000000",
  "note":    "emergency",
  "lat":     37.9601,
  "lng":     58.3794
})
// orderId, taxiId — optional (aktiw sargyt bolmasa hem iberilip bilner)
// userId — tokenden (tokensiz hem kabul edilýär, onda null)
// note — erkin tekst, mysal üçin: emergency, fire, police...
```

Iberen kliente jogap:
```json
on("sos:triggered", {
  "id": 3, "order_id": 42, "user_id": 7, "taxi_id": 1,
  "phone": "+99361000000", "note": "emergency", "status": "open",
  "lat": 37.9601, "lng": 58.3794, "created_at": "2026-07-23T10:15:00.000Z"
})
```

`admin:sos` otagyna birikdirilen admin panel sokletlerine ýaýradylýar:
```json
on("sos:alert", { ...ýokardaky SOS obýekti... })
```

REST arkaly hem iberip bolýar (soket ýok bolsa): `POST /api/sos` (şol bir body).

**Admin panel — SOS we goldaw çaty otaglaryna goşulmak (bir gezek, birikende):**
```json
emit("admin:register", { "token": "ADMIN_JWT_HERE" })
```
```json
on("admin:registered", { "adminId": 1 })
// Awtomatik "admin:sos" we "admin:support" otaglaryna goşulýar
```
> Admin panelinden SOS sanawyny görmek/ýapmak REST arkaly: `GET /api/admin/sos`, `PUT /api/admin/sos/:id/status`.

---

### 12. Sürüjileriň şäherara syýahatlary (driver-posted trips)

Sürüji syýahat yglan edýär (meselem: ertir Mary → Aşgabat), müşderiler ýüzlenýär, sürüji
tassyklaýar ýa-da ret edýär. Orun sany hasaplanmaýar. Hemme hereket REST arkaly
(`/api/intercity/driver-trips…`, Swagger: tag *Intercity trips*); socket diňe habar berýär.

Sürüji (taksi otagy `taxi:{taxiId}`, `taxi:register`-den soň):
```json
on("trip:response:new",       { "tripId": 5, "response": { "id": 7, "user_id": 3, "seats_count": 2, "pickup_address": "…", "status": "pending", … } })
on("trip:response:withdrawn", { "tripId": 5, "responseId": 7 })
```

Müşderi (`user:{id}` otagy, tokenli birikende awtomatik):
```json
on("trip:response:confirmed", { "responseId": 7, "tripId": 5, "orderId": 500, "order": { …sargyt… } })
on("trip:response:declined",  { "responseId": 7, "tripId": 5 })
on("trip:response:cancelled", { "responseId": 7, "tripId": 5, "reason": "closed" | "trip_cancelled" })
```

Tassyklanan ýüzlenme adaty şäherara sargydyna öwrülýär — eýýäm şol sürüjä bellenen
(`status: "accepted"`, `scheduled_at` = ugramak wagty). Mundan soň adaty akym:
iki tarap hem `order:watch` bilen otaga goşulýar; sürüji `order:arrived` → `order:on_way` →
`order:complete` (gatnawçy) ýa-da `order:picked_up` → `order:on_way` → `order:delivered` (posylka).
Müşderi ýatyrsa — adaty `order:cancel`.

---

## Ýalňyşlyk (Error)

Islendik ýalňyşlykda:
```json
on("order:error", {
  "message": "orderId is required"
})

on("taxi:error", {
  "message": "Not registered. Send taxi:register first"
})

on("sos:error", {
  "message": "phone, lat, lng are required"
})

on("support:error", {
  "message": "message or photoUrl is required"
})

on("auth:error", {
  "message": "Invalid or expired token — log in again"
})
```

---

## Status ENUMlary

| Status               | Düşündiriş                        |
|----------------------|-----------------------------------|
| `created`            | Döredildi, taksi gözlenýär        |
| `accepted`           | Taksi kabul etdi, ýolda           |
| `arrived`            | Taksi geldi, garaşýar             |
| `picked_up`          | Ýük alyndy (courier/cargo)        |
| `on_way`             | Passenger mindi / ýük ýolda       |
| `delivered`          | Ýük gowşuryldy (courier/cargo; derrew `completed` bolýar) |
| `completed`          | Tamamlandy                        |
| `cancelled_by_user`  | Ulanyjy ýatyrdy                   |
| `cancelled_by_driver`| Sürüji ýatyrdy                    |
| `rejected`           | Admin ret etdi (taksi gözlenmezden öň) |

## Töleg usullary

| paymentType | Düşündiriş        |
|-------------|-------------------|
| `cash`      | Nagt              |
| `balance`   | Balans (köşelok)  |
| `card`      | Kart              |
