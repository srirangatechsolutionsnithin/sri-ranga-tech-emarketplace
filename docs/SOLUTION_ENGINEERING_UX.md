# Solution engineering: classification fixes and review UX (December 2026)

**Accept after Change class (`nothing_to_accept`)**: when the engine proposed no class and a reviewer had changed it, Accept failed because it only looked at the machine proposal. Accept now confirms the class the reviewer already chose (status `accepted`, same class and secondary classes). It still refuses, with a clearer message, when there is neither a proposal nor a chosen class. The button reads "Accept proposal" when the engine proposed a class, "Confirm <code>" when only the reviewer's class exists, and is hidden when there is nothing to accept.

**More flexible classifier** (`src/solution/engine.js`, still deterministic and explainable, no learning):
- Exact phrase matches score exactly as before.
- New, weaker and labelled matches: *close wording* (all words of a keyword within a few words of each other, any order: "internet is very slow" matches "internet slow"), *similar word* (plural, -ing/-ed forms, and plain-language variants such as sluggish, laggy, buffering, hacked, disconnects), *shared word* (last resort, needs two distinctive words, always low confidence).
- Fuzzy matches score lower than exact ones (`near_factor` 0.75), duplicates are counted once, and generic words (network, office, problem...) never count as evidence.
- Statements with no match stay unclassified but list the closest classes as starting points; nothing is chosen automatically.
- Framework parameters may add `classification.synonyms` ({canonical: [variants]}), `near_factor` and `weak_max_classes`; the framework data itself was not changed.

**Review screen**: progress bar of decided items; each item is a card with the customer's words, machine proposal beside the human decision, an expandable "Why this proposal" with evidence labelled by match type, and one-click "Use" on alternative classes. Change class now opens a picker of the framework's classes (code, name, layer) plus optional secondary classes, instead of asking for a typed code. `GET /admin/solution/requirements/:id` returns `classes` (code, name, layer only, staff only).

**Spacing**: new rhythm rules in the shared APP layer (`design/ui-app.css`, synced to all three consoles) keep a group of buttons or fields from touching the paragraph, table or form above it, in panels, dialogs and callouts, and give bare labels inside dialogs a consistent label-to-field gap.

Tests: `test/solution-engine.test.js` (flexible wording, no false positives), `test/solution-api.test.js` (the exact screenshot scenario), UI guards unchanged and passing.
