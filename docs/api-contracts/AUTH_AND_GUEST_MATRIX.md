# Authentication and Guest Matrix

## Session classes

| Class | Identification | Backend behavior |
|---|---|---|
| Anonymous | No bearer header | Public routes and `/guest-sessions` creation may work. Protected routes return `401`. |
| Passenger-only guest | Issued guest bearer token; role `guest`; 24-hour guest/access TTL | Guest session and guest-allowed endpoints; owner-scoped guest session reads. |
| Authenticated | Bearer access token with role `client`, `driver`, `admin`, or `operator` | Role middleware applies route-specific authorization. |

## Guest session creation

`POST /api/v1/accounts/guest-sessions` accepts `device_id`, optional E.164 phone, and preferred locale. It creates a guest session and access token.

`[AUDIT_DEPENDENCY]`: No HTTP route for refresh token rotation or session-family revoke was found, although `AuthSessionService.rotateRefreshToken()` and `revokeFamily()` exist.

`[AUDIT_DEPENDENCY]`: Guest creation currently returns `access_token` but the route contract did not confirm exposure of `refresh_token`.

## Secure token storage

- Mobile: `expo-secure-store` is the required storage adapter. Access and refresh secrets must not enter SQLite queue payloads or logs.
- Web: `[AUDIT_DEPENDENCY]` storage adapter is not implemented; choose a browser-safe, short-lived-session mechanism without exposing refresh credentials to application logs.
- Server: refresh tokens are stored only as SHA-256 hashes; families support reuse detection and revocation.

## 401 handling

On `401`:

1. Detect expired or invalid/revoked access token.
2. Attempt refresh only if a confirmed refresh/re-auth route exists.
3. If refresh is unavailable or fails, preserve the guest/authenticated identity transition state and queued mutations.
4. Send the user to login/guest recovery.
5. Never discard the offline queue on authentication failure.

`[AUDIT_DEPENDENCY]`: public refresh HTTP endpoint and exact 401 refresh DTO.

## Guest-to-client conversion

Guest conversion requires `client` role and matching `client_id`. Queue migration across identity conversion must preserve original mutation idempotency keys and add no duplicate mutations.
