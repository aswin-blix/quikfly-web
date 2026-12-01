# Architecture

![QuikFly system architecture](diagrams/quikfly-architecture.svg)

One page on how QuikFly fits together: who uses which client, what each client calls, where data is kept and which outside services are involved. Every box in the source file ([diagrams/quikfly-architecture.json](diagrams/quikfly-architecture.json)) cites the files and line ranges it is drawn from, pinned to one commit (`meta.repository.revision`). The interactive version (built locally, see below) shows those citations, a short explanation per box and four cards: the core idea, the main journey, who may write what, and what is deliberately left out.

## In short

- **One API owns all state and sets every price.** The website, the admin panel and the three Flutter apps (QuikFly, QuikFly Partner, QuikFly Captain) call the same REST API (`/v1`) on one Cloudflare Worker. A booking carries a `quoteId` or `rideId` the API made, never an amount (AGENTS.md rule 5).
- **Storage has no public address.** D1 (`quikfly-db`) and R2 (`quikfly-docs`, partner and rental photos) are Worker bindings; only the API Worker reads or writes them.
- **The minute cron** is the same Worker's `scheduled()` handler: reminders, expiries, the privacy sweep, the simulated parcel carrier, the captain backstop, then push through Firebase (phones) or Web Push (browsers), each only when its keys are set.
- **Google Maps** is called only from `services/google-maps.ts`, and only when `featureGoogleMaps` is on and the server key is set (docs/maps-plan.md).
- **@quikfly/shared** is compiled into the API, website and admin (types, rules, pricing); the apps keep a Dart copy in `apps/mobile/lib/api/models.dart`.

Not drawn on purpose: the website's mock API (offline demo), test scripts and e2e, the old `*.workers.dev` addresses (301 redirects for the website and admin; released apps still call the API's), `workers/api-forwarder.mjs` (for the planned Cloudflare move, not deployed), iPhone test builds.

## Keeping it true

Any change to a service, store, boundary or call path updates the diagram in the same commit (AGENTS.md rule 12): edit `diagrams/quikfly-architecture.json`, set `meta.repository.revision` to a commit that contains every cited line (usually the parent of your commit, or `HEAD` after committing the code first), fix any line ranges that moved, then rebuild.

## Rebuilding

The diagram is built with [Archify](https://github.com/tt-a1i/archify), installed here as a Claude Code skill. It needs Node and Google Chrome. From the repo root:

```bash
ARCHIFY=~/.claude/skills/archify   # wherever Archify is installed

# Validate, check every cited source range against the pinned commit, render the interactive HTML
node $ARCHIFY/bin/archify.mjs finalize architecture docs/diagrams/quikfly-architecture.json \
  docs/diagrams/quikfly-architecture.html --repo-root . --quality showcase --json

# Export the SVG shown above (follows the reader's light/dark theme)
node $ARCHIFY/bin/export-svg.mjs docs/diagrams/quikfly-architecture.html docs/diagrams/quikfly-architecture.svg auto
```

`finalize` must report `"status":"pass"` and `repositoryReferences.status: "verified"`. Commit the JSON and the SVG only; the HTML and the build receipts (`*.finalize*.json`, `*.browser-check.json`, `*.delivery.json`) stay out of git (`.gitignore`). Open the HTML to explore the diagram; its **Code Analysis** button (or `node $ARCHIFY/bin/archify.mjs start . --ir docs/diagrams/quikfly-architecture.json --language ts`) runs Archify's local dependency analysis, which reads the TypeScript/JavaScript code only (not Dart, SQL, Swift or Kotlin).
