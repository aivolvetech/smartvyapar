# Future cloud migration plan

Expose the purchase, order, posting and banking service operations through a versioned REST API. Keep the renderer contracts independent of persistence. Replace SQLite-specific repository queries and transaction wrappers with PostgreSQL implementations.

Plan tenant scoping for every document, ledger and sequence. Introduce identity-provider authentication, per-tenant role assignments, row-level ownership and audit identities. Use document versions, transactional stock reservations where needed, and unique request keys for network retries.

Move money to integer minor units consistently and preserve immutable posted snapshots. Test concurrent stock and payment allocations against PostgreSQL before rollout. Package the renderer as a React web application or PWA after deciding offline-sync behavior. Cloud operational work remains outside this demo.
