# Play2Prove AI development rules

- Preserve existing code, data, features and integrations. Prefer additive, isolated changes; never delete or replace existing functionality without explicit owner approval.
- Do not touch Restaurant SaaS or its database. Verify project identity before every external action.
- For Tournament Details requests, scope changes to that page; preserve listing cards, dimensions, timers and shared services unless explicitly authorized.
- Work on feature branches; inspect dependencies and existing behavior before edits. Use preview deployments and report tests, failures and changed files. Do not merge or deploy to production without owner approval.
- Never commit credentials or expose privileged database keys. Use least privilege, staging environments, RLS and server-side authorization. Do not run destructive migrations. Verify backups and recovery before production database changes.
- Test concurrent registrations, duplicate prevention, permissions, mobile usability and failure recovery as relevant. Never claim tests passed without evidence.
- Payment activation requires legal and provider approval; verify webhooks, idempotency and reconciliation. Do not enable real money flows without explicit authorization.
- Owner provides requirements in plain language; avoid requiring manual code copying. Report blockers and account authorization steps clearly.
