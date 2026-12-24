# 0009. Self-modification is code-level only

- Status: accepted
- Date: 2026-06-22

## Context

Natural-language self-modification of a running service is powerful but dangerous if it can alter persistent data structures.

## Decision

Natural-language changes are allowed at the **code level only**. **DB schema changes and migrations are forbidden** via the self-modify path (data corruption / irreversibility risk). Requests that require a schema change are routed to the developer path.

## Alternatives considered

- **Allow agent-driven migrations:** maximal autonomy, but an agent-generated bad migration can irreversibly damage real data; unacceptable risk for non-developer-initiated changes.
- **Forbid self-modification entirely:** throws away a core value prop; the code-only boundary keeps the benefit while removing the worst hazard.

## Consequences

- Gain: the irreversible-data-damage class of failure is structurally excluded from the self-modify loop.
- Give up: schema-affecting changes can't be done in natural language — they need a developer.
- Watch out: every self-modify build must auto-create a rollback point and re-run existing tests; enforce the schema-change block where the change is applied.

## Amendment 2026-10-05 — where the block is enforced, and why it refuses rather than drops

§Consequences says to "enforce the schema-change block where the change is applied". Until this amendment nothing enforced it. The prompt asked the agent not to touch schema on a modify build, and the build-sandbox design promised the change would be "dropped at harvest and reported as drift". Until publishing was wired up, nothing the agent wrote was ever published at all.

**Decision: on a modify-type build, any change to a schema path refuses the build.** A change means a file added, edited or deleted, compared with the build's own input tree (the confirmed ref it was staged from). The build fails with `AGENT_ERROR` and a platform-template detail saying a schema change was attempted on a self-modify build and must take the developer path. Nothing is published.

- **Why refuse, not drop and continue.** A schema change is rarely alone. An agent that adds a column also writes the code that reads it. Dropping the migration while publishing that code deploys a service that fails at runtime against a schema it assumed. That is the "irreversible damage" class this ADR exists to exclude, reached by the back door, and worse than the change it removed. Refusing is the only outcome that never publishes an inconsistent tree.
- **Template-owned manifests are different.** These are the Dockerfile, compose and instrumentation bootstrap. They keep the restore-and-report-drift behaviour, because image assembly always uses the pinned copies and no generated code depends on the agent's edits to them.
- **Schema paths are declared by the platform, as prefixes,** for the one template shape: its Alembic directory and config. Create-type builds are unaffected and may add forward-only migrations (ADR 0023, policy check #6).

## Amendment 2026-12-24 — a change made from an outdated version is refused at confirm

A modify build starts from the project's `confirmed_ref`, and the worker is serial. Two change requests sent close together therefore start from the same ref: the deployment that would move it cannot run while the second one builds. Confirming both was accepted. The second image did not contain the first change, so the first change disappeared from the live service, while git merged both into a tree that nobody had built, checked or approved.

**Decision: a confirm is refused when another change was confirmed after the build started.** The refusal is a 409 with the code `BASE_OUTDATED`, and the page tells the requester to send the change request again, which builds it on the current version.

- **What is recorded.** `Build.base_ref` is the ref the workspace was staged from, and `Build.merged_ref` is the ref its own confirm produced. A build is outdated when the project's `confirmed_ref` is neither of the two. The second one keeps a repeated confirm of the same build possible, including after a merge whose activation failed. The worker asks the same question again before it starts a container, for a confirm that was accepted just as another change was being merged (`MERGE_FAILED`).
- **Why refuse, not rebuild automatically.** A rebuild is a new agent run: it costs money, it can produce something different, and it needs its own policy gate and approval. The person who asked for the change decides whether it still applies to the version that is now live.
- **What is not refused.** A build whose predecessor was never confirmed (it still starts from the live version), a build that was only queued when the first one was confirmed (staging reads the ref when the build starts), and a build made before the columns existed (`base_ref` is NULL, so there is nothing to compare).
- **What this does not cover.** A commit that someone pushes to the project repository's `main` from outside the platform does not move `confirmed_ref`, so the next confirmed change still replaces it. Protect that branch.

## Amendment 2026-12-25 — only the project's owner or an admin may send a change request

Until this amendment every signed-in user could send a change request to every project. Nothing goes live without the owner's confirm, so nobody could change someone else's service this way. The request alone still acted on that project. A build that succeeds makes the one before it undeployable (`NOT_LATEST_SUCCESSFUL`), so the owner lost the change they were about to confirm. Its cost counts in that project's month, and it holds the one worker while it runs.

**Decision: sending a change request needs the project's owner or an `admin`.** This is the rule deploy, rollback, stop and un-archive already follow, asked through the same predicate. Anyone else gets a 403, and nothing is created.

- **`approver` is not enough.** Ownership is an axis of its own beside the role ladder, and only `admin` overrides it. Approving judges a build; asking for one is operating the service.
- **The 403 comes before the project's state.** The owner of a project with no confirmed deployment is told to confirm one first (`NO_CONFIRMED_REF`), which is no advice for someone who may not confirm one. The page asks in the same order, and disables the form with the reason.
- **Reading is unchanged.** Every signed-in user still reads a project, its timeline and its change requests.
- **What it costs.** A colleague who uses a service and wants it changed asks its owner, outside the platform. Ownership cannot be handed over, so once an owner's account is deactivated, only an admin can ask for changes to that project, as only an admin can deploy them.
- **Not taken: anyone may send, and the owner accepts before it builds.** It serves both sides, but needs a new state and a screen for it. It can be added if asking the owner turns out to be the obstacle.
