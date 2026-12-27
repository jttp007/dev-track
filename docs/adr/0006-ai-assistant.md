# ADR 0006: The AI assistant lives in the application and never calculates

- Status: accepted, 2026-12-27; confirmed and made precise at the start of M6
- Decision owner: project owner
- Revisit: when a trained embedding model, local language models or heavy document processing are wanted

## Context and problem

The assistant answers questions about project activity, writes summaries and explains deployment trends. It must refer to real records, admit missing information, never invent metrics, and never cross a workspace boundary. There is no account with a provider yet, and everything must still work and be testable.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Placement | Module `assistant` in the TypeScript application | Python service: authorization and metric queries would exist twice, or need an internal API. M5 already covers Python |
| Vector search | pgvector in the main database | Separate vector database: one more system to keep synchronized and isolated by workspace |
| Metrics | The model calls fixed, tested metric queries | Model-written SQL: hard to restrict to one workspace, and wrong answers look right. Letting the model add up retrieved text: unreliable |
| Framework | Own small interface | An AI framework: hides the retrieval steps that this milestone should teach |
| Without a provider | Fixed rules that answer common questions, called "Built-in rules" in the interface | Canned demonstration answers: they would pretend. No answer at all: nothing to use or test |
| Language model | Claude (`claude-opus-5-6`) through the official SDK, off by default | Choosing for the owner: it costs money and sends project text to another company |
| Embeddings | Calculated locally from words and groups of three letters | A paid model: one more account. A model file of several hundred megabytes: too heavy for the measured gain so far |
| Form of an answer | Lines that begin with `FACT`, `SUGGESTION` or `MISSING` | JSON output: a line can be checked and shown while the rest is still being written |

## Decision

- **Tools.** The model reads records only through eight read-only tools. They call the same services as the pages, with the person's own workspace. Their input is validated like the input of a stranger.
- **Statements are checked one by one, before anybody sees them.** A fact needs a source that was read for this answer. A number must be a value of a cited source. Text in quotation marks must be in the source word for word. A number in a comment is somebody's claim, so it is only allowed as a quotation. A statement that fails is removed and counted.
- **Facts and suggestions are different things** in the contract, in storage and on the page. Without a surviving fact there are no suggestions.
- **Retrieval.** One SQL query takes the 50 nearest entries by vector and the 50 best by full text and joins the two rankings. The workspace is part of both. The result is joined with the living records, so deleted text is gone at once.
- **Indexing.** Events lead to BullMQ jobs that read the record as it is now. A content hash avoids unnecessary work. `npm run ops -- reindex` repairs everything.
- **Two consents.** The operator configures the outside provider, and the owner of each workspace allows it. The decision is recorded in the activity.
- **Limits.** Tokens of an outside provider are counted per workspace and UTC day, including those of failed answers.

Differences from the plan of M0: sources are stored inside the answer instead of in a table `ai_citations`, because they are a picture of what was read at that moment and are only ever shown with it. The mock provider became the built-in rules.

## Consequences

- **Good:** one permission check for pages and assistant. Answers can be verified by opening their sources. It works without an account, cost or network.
- **Bad:** the built-in rules understand common questions only, and the local embeddings compare letters, not meaning. Changing the embedding model means indexing everything again.
- **Security:** with the outside provider, project text leaves the installation. Settings says what is sent before an owner agrees.
- **Remaining risk:** the check proves that a source was read and contains the numbers and quotations, not that the sentence describes it correctly.
- **Not measured:** the quality of answers from a real model has not been measured, because none has been called.
- **Verification:** `assistant.test.ts`, `anthropic.test.ts`, and the journeys in `e2e`.
