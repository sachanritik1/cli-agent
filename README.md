# CLI Agent

## How This System Uses Existing User Subscriptions

### Overview

This system does not replace user identity or billing ownership. It delegates subscription and entitlement checks to the provider that already owns account lifecycle, plan state, and access policy.

Keeping a single subscription authority avoids drift between systems. If plan limits or account status change at the provider, this system enforces the new state on the next verification cycle instead of depending on replicated records.

Delegation also reduces security scope. The orchestrator handles request routing and policy enforcement, while authentication truth comes from signed tokens and provider-side entitlement checks. That separation helps keep authorization logic auditable and limits where sensitive data can be exposed.

The implementation pattern is:

1. Accept a user request with bearer auth context.
2. Validate token structure and freshness server-side.
3. Forward auth context to execution path (Codex or Claude integration).
4. Resolve entitlements from the existing subscription authority.
5. Allow, deny, or degrade behavior based on explicit policy.

### Subscription Delegation via Codex

For Codex-backed execution, the orchestrator starts and communicates with a dedicated app server process:

```ts
spawn("codex", ["app-server"])
```

The process is an execution component, not an identity provider. It should consume delegated auth context and return entitlement-aware outcomes rather than making independent account assumptions.

#### Auth handoff

- The user-facing layer passes a bearer token to the orchestrator.
- The orchestrator forwards token context with each protected request to the Codex path.
- The Codex path verifies entitlement through the existing subscription authority or a trusted entitlement API.

#### Trust boundary

The trust boundary is between this system and the external subscription authority.

- Client claims are untrusted until validated.
- Codex execution output is untrusted for auth decisions unless tied to provider-verified entitlement data.
- Final authorization decisions are made by server-side policy code using verified data.

#### Entitlement checks

A protected operation should perform these checks in order:

1. Validate token signature, issuer, audience, and expiry.
2. Resolve principal identity from verified claims.
3. Query entitlement for the required capability.
4. Enforce allow/deny before expensive generation or write operations.
5. Return stable denial reasons without leaking internal policy details.

### Direct Claude SDK Integration

Direct Claude SDK flows should use the same delegation model. Auth context is included intentionally and validated server-side.

Use request construction that preserves auth context, for example:

```ts
query: { include_auth: true }
```

#### Bearer token forwarding

- Forward the user-scoped bearer token for user-scoped authorization decisions.
- Do not substitute broad service credentials for checks that require user plan context.
- If token exchange is required, use short-lived, audience-restricted exchanged tokens.

#### Server-side verification

Verification must happen on trusted backend code, not in browser/client logic.

- Verify token cryptography and trust metadata.
- Recompute or fetch entitlement from subscription authority.
- Apply capability-level policy before invoking protected model actions.
- Record redacted audit events for deny decisions and auth failures.

### Health Checks and Reliability

Delegated auth paths should be treated as first-class dependencies and included in startup and runtime health checks.

#### Startup checks

At startup, verify:

1. Codex app-server process can start and respond to health probes.
2. Claude integration config is present and connectivity checks pass.
3. Subscription authority endpoint is reachable.
4. Signing key/JWKS retrieval succeeds and cache is warm.

If required dependencies fail, readiness should fail for protected endpoints.

#### Token freshness validation

On each protected request:

- Reject expired tokens immediately.
- Use minimal clock-skew tolerance.
- Revalidate near-expiry tokens for long-running jobs.
- Keep entitlement cache TTL shorter than token lifetime and policy refresh interval.

#### Fallback behavior

When entitlement verification is unavailable:

- Use deny-by-default for protected capabilities.
- Optionally allow only explicitly safe operations.
- Return deterministic error codes so clients can retry or prompt re-auth.
- Emit structured telemetry for outage diagnosis.

### Security Model

#### Least privilege

- Use user-scoped tokens for user-scoped checks.
- Restrict service identities to only required verification APIs.
- Separate permissions for read-only entitlement checks vs. administrative operations.

#### No raw credential persistence

- Do not log raw bearer tokens.
- Do not persist tokens in long-lived storage unless explicitly required by secure session design.
- Redact token-like values in traces, error paths, and debug logs.

#### Token scope and lifetime

- Require minimum scopes needed for entitlement validation.
- Prefer short-lived access tokens over long-lived credentials.
- Enforce audience constraints to prevent replay across services.
- Rotate trust metadata and signing keys according to provider policy.

### Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant O as CLI Orchestrator
    participant X as Codex/Claude Path
    participant S as Subscription Provider

    U->>O: Request with bearer token
    O->>O: Validate token shape and expiry
    O->>X: Forward request + auth context
    X->>S: Verify token and fetch entitlements
    S-->>X: Entitlement result
    X-->>O: Allow/Deny decision context

    alt Entitled
        O-->>U: Execute protected action
    else Not entitled or verification unavailable
        O-->>U: Deny or safe fallback response
    end
```

### Implementation Checklist

- [ ] Define entitlement requirements per command or capability.
- [ ] Supervise Codex app-server lifecycle and health checks.
- [ ] Implement auth handoff contract for Codex request metadata.
- [ ] Include auth context in direct Claude request path (`include_auth`).
- [ ] Validate token signature, issuer, audience, expiry, and scope server-side.
- [ ] Integrate subscription authority entitlement lookup with strict timeouts.
- [ ] Enforce deny-by-default when verification is unavailable for protected actions.
- [ ] Add startup readiness checks for execution and auth dependencies.
- [ ] Add token redaction in logs and traces.
- [ ] Add integration tests for allow, deny, expired token, and provider outage.

### References

- TODO: Internal auth architecture specification
- TODO: Subscription entitlement API contract
- TODO: Token validation and key rotation runbook
- TODO: Codex app-server operational contract
- TODO: Claude integration request/response contract
