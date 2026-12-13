# AstraOS Marketplace integration
The hosted Textbook Marketplace uses AstraOS's reusable marketplace module under a workspace. Its URL, pages, account, and UI are its own. The frontend maps generic listing details to book ISBN, author, and course; another market can use entirely different detail fields. Textbook Marketplace uses the same Astra auth identities, but shop/invitation memberships remain separate.

## Module ownership and provisioning
Canonical migrations 001, 002, 004, 005 and the edge function belong with AstraOS; 003 is a one-time, non-destructive Textbook-specific importer. 004 assumes the initial Textbook role name was registered at the time of import; future roles are registered by an Astra database operator, not in function source. Run migrations only after existing Astra Core and invitation routines. For another marketplace provision:
1. Reuse a workspace or create one in astra_core.workspaces; create a market.
2. Create a narrow NOLOGIN role named astra_market_* with no superuser, role/schema creation, RLS bypass, replication, or direct login. Grant the astra_market_runtime role to it with INHERIT TRUE, SET FALSE. Add that new role + market ID to astra_marketplace.market_roles. Grant the warehouse role to Postgres only with INHERIT FALSE, SET TRUE.
3. Insert the owning production Vercel project ID and exact name and mapped role in astra_marketplace.deployment_registry. A project not registered and enabled cannot use any operation, even with a valid team token. Disabling the registry row revokes access. No custom Vercel secret is required. The function validates the signed Vercel issuer/audience/owner/project/environment tuple, resolves the database-registered role, validates the request's user JWT with Supabase Auth, and executes a fixed parameterized statement under SET LOCAL ROLE and row policies. No raw SQL or caller-supplied user ID is accepted.
4. Extend catalog presentation in that frontend via the generic listing details, locations and messages; bind the storefront's private Storage proxy and visible sign-in URLs to the site's actual market and domain.
5. The starter supports the first-party Astra Software Vercel team. Team-level cross-owner registration and varying signup models would require explicit design rather than changing the team check.

## Verify
With the historical fixture and PGlite installed, run:
```sh
PGLITE_MODULE=/path/to/pglite/dist/index.js node tests/shared-marketplace.mjs
PGLITE_MODULE=/path/to/pglite/dist/index.js node tests/oidc-gateway.mjs
npm run build
```
Tests exercise both existing managed-shop signup clauses, one-use/expired/forged enrollments, media upload leases, two independently bound project markets, disabled/wrong project IDs, owner-only mutation, anonymous cover visibility, and participant-only messages. The app never publishes without the same no-secret OIDC checks. Use three synthetic fixture identities for live acceptance. Separately verify first-time email signup and reset callback delivery in an approved inbox; SQL fixtures intentionally do not send mail.

## Rollback
The previous Vercel production deployment is available during rollout. Do not drop, rename, or overwrite legacy data until live checkout-independent flows pass and a restorable export exists. If switching back after real activity in the shared module, preserve all shared rows and reconcile any new writes before serving old data; never delete the new workspace data to roll back the frontend.
