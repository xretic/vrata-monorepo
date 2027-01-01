# Documentation index

| Section | Start with |
|---|---|
| Architecture | [architecture/overview.md](architecture/overview.md) → [services](architecture/services.md), [routing and origins](architecture/routing-and-origins.md), [data model](architecture/data-model.md), [flows](architecture/flows.md), [federation](architecture/federation.md), [MFA](architecture/mfa.md), [deployment](architecture/deployment.md), [enterprise readiness](architecture/enterprise-readiness.md), [UI design](architecture/ui-design.md) |
| Security | [threat model](security/threat-model.md), [requirements (hard rules)](security/requirements.md), [cryptography](security/cryptography.md), [secrets](security/secrets.md), runbooks: [stolen signing key](security/signing-key-compromise.md), [change the KEK](security/kek-rotation.md), [supply chain](security/supply-chain.md) |
| Plans | [roadmap](plan/roadmap.md), [execution guide](plan/execution.md), [backend](plan/backend.md), [frontend](plan/frontend.md), [workflow and zones](plan/team-workflow.md) |
| Integration | [connect an app](../apps/demo-rp/README.md): with the pages of Vrata, or with your own forms and backend |
| Decisions | [ADR index](adr/README.md) |
| Licensing | [licensing policy](legal/licensing.md) (open core: Apache-2.0 + `ee/`), [trademarks](../TRADEMARKS.md) |
| Stack | [stack.md](stack.md) |
| Contributing | [dev setup](contributing/dev-setup.md), [AI workflow](contributing/ai-workflow.md), [conventions](contributing/conventions.md), [testing](contributing/testing.md) |

Documentation rules: docs live next to the code they describe and change in the same PR.
A PR that changes behaviour described here and does not update the doc is incomplete.
