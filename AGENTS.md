## Never touch a production Convex deployment by accident

A shell can hold a production key for a different project. The Convex CLI pushes to whatever
it finds configured, and `CONVEX_DEPLOY_KEY` beats every other
setting, `CONVEX_AGENT_MODE=anonymous` included.

- Before any `convex` command, check that `CONVEX_DEPLOY_KEY` and `CONVEX_DEPLOYMENT` are
  unset in the shell and see what `.env.local` points at. Never print a key's value.
- Start the backend with `pnpm dev`, which refuses to run when either is set. Don't call
  `convex dev` directly.
- For a throwaway local backend, run
  `env -u CONVEX_DEPLOY_KEY -u CONVEX_DEPLOYMENT CONVEX_AGENT_MODE=anonymous pnpm dev`.
- Read the first lines of output. If they name a deployment you didn't expect, or say
  Production, stop and tell the user.
- Anything that writes to production (`deploy`, `run`, `import`, `env set`) needs the user's
  go-ahead for that deployment, by name, after a `--dry-run` where one exists.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
