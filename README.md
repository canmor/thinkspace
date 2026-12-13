# Thinkspace

**Think with AI. Beyond the conversation.**

An AI Thinking Workspace for complex problem solving: graph-based conversation, generative UI and composable context.

[Run the local product workspace](apps/workspace/README.md) · [Product review and screenshots](apps/workspace/evidence/product-workspace/README.md) · [Accepted ADR 0010](docs/architecture/adr/0010-product-workspace.md)

[Responsive workspace review and screenshot comparisons](apps/workspace/evidence/workspace-polish/README.md) · [Proposed ADR 0011](docs/architecture/adr/0011-workspace-presentation.md)

MVP 02 adds local, single-user model selection and account management to the [accepted MVP 01 workspace](apps/workspace/evidence/product-workspace/review/README.md). The next milestone is MVP 03, Personal Application Readiness. The original discovery handoff and milestone evidence follow.

[MVP 02 model access and account settings](apps/workspace/README.md#model-settings) · [SIWC gate and evidence](apps/workspace/evidence/providers/README.md) · [PR review checks](apps/workspace/evidence/providers/review/README.md) · [Accepted ADR 0012](docs/architecture/adr/0012-provider-accounts.md)

## Reading order
- [Product](docs/product/vision.md)
- [Architecture](docs/architecture/overview.md)
- [Conversation](docs/architecture/conversation.md), [Context](docs/architecture/context.md), [GenUI](docs/architecture/genui.md), [Artifacts](docs/architecture/artifacts.md)
- [Decision log](docs/architecture/decisions.md)
- [Spike specification](docs/spikes/genui-lab/specification.md), [Benchmark](docs/spikes/genui-lab/benchmark.md), [Evaluation](docs/spikes/genui-lab/evaluation.md)
- [Goal 1](docs/spikes/genui-lab/goal-01.md), [Goal 2](docs/spikes/genui-lab/goal-02.md)
- [References](docs/references/research.md), [UI concepts](docs/references/ui-concepts.md), [Open questions](docs/open-questions.md)
- [Agent instructions](AGENTS.md)

## Goal 1 evidence

[Run the local protocol lab](apps/genui-lab/README.md) and review the [proposed feasibility decision](docs/architecture/adr/0001-genui-protocol-feasibility.md).

## Goal 1.5 evidence

[Generated specification admission, trust boundaries and Goal 2 readiness](docs/architecture/adr/0002-generated-spec-admission.md).

## Goal 2A evidence

[Restricted generation results and architecture review](docs/architecture/adr/0003-restricted-generation.md) · [Run or replay the experiments](apps/genui-lab/generation/README.md).

[Goal 2B.1 findings and architecture review](docs/architecture/adr/0004-generation-reliability.md) · [Offline replay and evaluation](apps/genui-lab/generation/v2/README.md)

[Goal 2B.2 multi-turn and native presentation findings](apps/genui-lab/evidence/goal-2b2/findings.md) · [Standalone Rubric 2.1](apps/genui-lab/generation/v2/rubric-2.1.md)

[Goal 2B.3 representation and revision experiments (accepted local baseline, ADR 0005)](docs/architecture/adr/0005-representation-and-revision-efficiency.md) · [Replay instructions](apps/genui-lab/generation/efficiency/README.md)

## Integrated workspace

[Run the local Canvas-first workspace](apps/workspace/README.md) to edit Topics, attach Artifact captures and fork from an earlier answer. [Canvas-first decision](docs/architecture/adr/0007-canvas-topic-and-request-acceptance.md) · [Walking skeleton baseline](docs/architecture/adr/0006-integrated-walking-skeleton.md)

[Generation reliability pilot and recovery journey](apps/workspace/evidence/recovery/README.md) · [Proposed generation and recovery decision](docs/architecture/adr/0008-generation-recovery.md)

[Context and navigation review](apps/workspace/evidence/navigation/README.md) · [Proposed ADR 0009](docs/architecture/adr/0009-context-navigation.md)
