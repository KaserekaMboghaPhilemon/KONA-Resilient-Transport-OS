# Error Catalog

## Envelope

Normal application errors use:

```json
{"status":"error","code":"<CODE>","message":"<SAFE_MESSAGE>"}
```

Validation errors may include `details`.

## Confirmed codes

| HTTP | Code | Meaning |
|---|---:|---|
| 400 | `VALIDATION_ERROR` | DTO or enum/UUID/E.164 validation failure |
| 400 | `INVALID_JSON` | Malformed JSON body |
| 401 | `AUTHENTICATION_REQUIRED` | Missing bearer or route identity |
| 403 | `FORBIDDEN` / role response | Role or ownership prohibition |
| 404 | `NOT_FOUND` | Unknown route |
| 409 | `[AUDIT_DEPENDENCY]` area-specific code | State conflict/idempotency conflict |
| 413 | `PAYLOAD_TOO_LARGE` | Request exceeds 32kb/16kb limits |
| 500 | `INTERNAL_ERROR` | Unexpected server error; raw exception hidden |

## Authentication messages

The bearer middleware can return:

- `Invalid Authorization header.`
- `Access token has expired.`
- `Access token is invalid or revoked.`
- `Access token authentication failed.`

Role middleware returns `Authentication required.` or `Insufficient role.`.
