# Shared campus NAT rate policy

9 December 2026. Server configuration only. No screen changes or hosted configuration applied.

Authenticated traffic is limited by the server-derived account ID, not a campus IP:600 reads/user/minute;120 mutations/user/minute;5 uploads/user/minute. Posting actions createDraft/ask/reply/postUpdate/report also share20/user/minute. Existing operation-specific hourly posting/upload checks remain. Limits consume attempts, including validation/permission failures. Fixed windows can admit a double-window boundary burst; they are not exact sliding-window quotas.

Unauthenticated API traffic with a trusted edge IP has a separate generous default ceiling of6,000/IP/minute. It still receives401 unless properly authenticated; raising this ceiling grants no identity or permission. Without a trusted IP the app cannot enforce an IP quota and still rejects absent authentication. The deployment edge must rate-limit missing/invalid identity/IP traffic and strip client-supplied trusted headers; production Node identity/IP integration remains BLOCKED.

An operator can set `CAMPUS_RATE_UNAUTH_IP_LIMIT` (1–60,000) and `CAMPUS_RATE_CAMPUS_IP_LIMITS`, a JSON object of up to100 exact trusted IPv4/IPv6 header values to ceilings. Example synthetic configuration: `{"198.19.90.1":20000}`. Record approved campus egress IPs, monitor429s and raise the limit in protected server configuration; never derive overrides from collegeId/query/body headers controlled by the client. No CIDR matching or browser configuration is supported. Invalid configuration fails503. Existing hashed rate keys avoid storing raw account IDs/IPs. Old IP mutation buckets are retained as history and are no longer consumed by authenticated operations.

This removes NAT coupling from authenticated use; it does not remove user, content, size, permission or upload ownership checks. Local HTTP evidence compares50 and5,000 legitimate users behind one server-assigned synthetic IP before/after. Rate-limit rejections and database/pool failures are reported separately.


M4 additions: volunteer create/edit use the existing 20-per-user/minute posting bucket as well as the authenticated mutation quota. Volunteering writes also have a separate process/adapter admission cap32, with typed503 UNAVAILABLE and Retry-After1 before writes; this controls overload and does not replace authentication/abuse quotas. No sign-in ceiling was raised: the synthetic 5,000-user handoff case passed the existing policy, while invalid assertions still triggered the 6,000/minute IP ceiling. Actual provider credential processing is unverified.
