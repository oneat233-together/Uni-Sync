# UniSync API Contract

**Base URL:** `http://localhost:4000` (dev) | `https://api.unisync.app` (prod)  
**Auth:** Bearer JWT in `Authorization` header for all protected endpoints.

---

## Health

### `GET /health`
Returns `{ status: "ok", service: "unisync-api" }`.

---

## Auth

### `POST /auth/register`
Register a new student account and trigger an OTP to their phone.

**Body:**
```json
{
  "studentId": "ATU/CS/2024/001",
  "phone": "+233244000000",
  "name": "Ama Kyei",
  "role": "student"
}
```

**Response 201:**
```json
{
  "userId": "uuid",
  "otpSent": true,
  "developmentOtp": "123456"
}
```

**Errors:** `409` Student ID already registered.

---

### `POST /auth/verify`
Verify phone OTP and receive a JWT.

**Body:**
```json
{ "phone": "+233244000000", "code": "123456" }
```

**Response 200:**
```json
{
  "token": "eyJ...",
  "user": { "id": "uuid", "name": "Ama Kyei", "role": "student", ... }
}
```

**Errors:** `401` Invalid or expired OTP.

---

## Registry

### `GET /registry`
Returns the full software registry (Tier 0 universal + Tier 1 by faculty).  
No auth required.

**Response 200:**
```json
{
  "universal": ["Microsoft Word", "Google Docs", ...],
  "faculties": {
    "Engineering": ["AutoCAD", "MATLAB", ...],
    "Built Environment": ["Revit", ...],
    ...
  }
}
```

---

## Groups

### `POST /groups` 🔒
Create a new project workspace group.

**Body:**
```json
{
  "ownerId": "uuid",
  "name": "CPS Final Year Group",
  "institution": "Accra Technical University",
  "faculty": "Engineering",
  "department": "Computer Engineering",
  "program": "HND Computer Science",
  "topic": "AI-Based Attendance System",
  "softwareIds": ["Microsoft Word", "VS Code", "Draw.io"]
}
```

**Response 201:** Returns full `Group` object including generated `code` (e.g. `ATU-COM-A1B2C3`).

---

### `POST /groups/:code/join` 🔒
Join an existing group by its human-readable code.

**Body:** `{ "userId": "uuid" }`  
**Response 200:** Returns updated `Group` object.  
**Errors:** `404` Group not found.

---

### `GET /groups/:id` 🔒
Fetch a group by its UUID.

### `GET /groups/code/:code`
Fetch a group by its human-readable code.

---

### `POST /groups/:id/host-transfer` 🔒
Initiate a negotiated host transfer request.

**Body:**
```json
{
  "requestedBy": "uuid",
  "targetHostId": "uuid",
  "sizeBytes": 5368709120
}
```

**Response 200:** `{ "status": "awaiting_acceptance", "targetHostId": "uuid" }`

---

### `POST /groups/:id/host-transfer/accept` 🔒
Accept the transfer and update the active host pointer after SHA-256 verification.

**Body:** `{ "targetHostId": "uuid", "checksum": "sha256hex" }`  
**Response 200:** `{ "status": "completed", "activeHostId": "uuid" }`

---

## Treasury

### `POST /treasury/contributions` 🔒
Create a contribution goal for a group.

**Body:**
```json
{
  "groupId": "uuid",
  "title": "Binding & Materials",
  "targetAmount": 400,
  "perMemberAmount": 50
}
```

---

### `POST /treasury/payments` 🔒
Initiate a MoMo payment. Idempotent via `idempotencyKey`.

**Body:**
```json
{
  "groupId": "uuid",
  "contributionId": "uuid",
  "userId": "uuid",
  "amount": 51,
  "idempotencyKey": "pay-userId-timestamp"
}
```

**Response 201:** Returns `Payment` with `reference: "UNI-{timestamp}"` and `status: "initiated"`.

---

### `POST /treasury/webhooks/paystack`
Paystack webhook receiver. Verifies and transitions payment status.

**Body:** `{ "reference": "UNI-...", "status": "success" }`

---

### `POST /treasury/payout-requests` 🔒
Request a disbursement (requires co-signer).

**Body:** `{ "groupId": "uuid", "requesterId": "uuid", "amount": 350, "reason": "string" }`

---

### `POST /treasury/payout-requests/:id/cosign` 🔒
Co-sign an existing payout request.

**Body:** `{ "coSignerId": "uuid" }`

---

## Radar

### `POST /radar/alerts` 🔒
Create and queue a cleaned SMS alert. Role: `course_rep` or `lecturer`.

**Body:**
```json
{
  "program": "HND Computer Science",
  "level": "3",
  "course": "CPS 301",
  "eventType": "Quiz",
  "dateTime": "Monday 14th July at 2pm",
  "venue": "Lab A",
  "action": "Bring matric card"
}
```

---

## Commute

### `GET /commute/rides`
List all open rides.

### `POST /commute/rides` 🔒
Post a new ride.

**Body:**
```json
{
  "ownerId": "uuid",
  "corridor": "Circle",
  "destination": "Kwame Nkrumah Circle",
  "departureAt": "2025-07-14T18:30:00.000Z",
  "seats": 2
}
```

---

## Audit

### `GET /audit/:groupId` 🔒
Return SHA-256 hash-chained activity log for a group, oldest first.

---

## WebSocket

### `GET /ws`
Upgrade to WebSocket. Receives JSON frames:

```json
{ "type": "toast", "message": "Kwame joined the workspace" }
{ "type": "cursor_lock", "groupId": "uuid", "holderId": "uuid" }
{ "type": "host_transfer", "groupId": "uuid", "status": "awaiting_acceptance" }
{ "type": "payment_verified", "reference": "UNI-..." }
```

Client sends:
```json
{ "type": "join_group", "groupId": "uuid", "userId": "uuid" }
{ "type": "ping" }
```
