# PACS Interface Direction

PACS uses a calm academic desk rather than a generic administration dashboard. Its top navigation, centered workspace, paper-white surfaces, ink text, mint evidence accents, and selected document-stack mark should remain recognizable across every route.

## Visual rules

- Use Source Sans 3 for product UI, Source Serif 4 for source excerpts, and JetBrains Mono for PQL, hashes, and traces.
- Use the semantic tokens in `src/client/styles.css`; do not introduce remote fonts, images, or runtime assets.
- Keep primary controls at least 44 px tall, supporting text at least 12 px, and focus states visible against light cards.
- Prefer thin borders, 16 px radii, one diffuse shadow, generous whitespace, and restrained mint or warm evidence accents.
- Do not repeat thick one-sided accent stripes across unrelated cards.
- Dark mode uses a midnight research-desk canvas, layered charcoal surfaces, mint-teal actions, and warm evidence accents; it is composed independently rather than mechanically inverted.

## Interaction rules

- Every action must expose loading, success, empty, and safe failure states.
- Tabs use arrow-key navigation, roving `tabIndex`, `aria-controls`, and associated tab panels.
- Long tables, hashes, and PQL traces scroll inside their own containers; pages must not overflow horizontally at 390 px.
- Verification keeps one PDF page next to the selected review record and provides approved extracted text when available.
- Analytics uses section navigation, bounded initial lists, and progressive disclosure rather than an unbounded evidence wall.
- Status language must preserve unknown states. Architecture labels such as “offline runtime” never substitute for a completed readiness check.
- Theme changes persist only in local browser storage, respect reduced-motion preferences, and never require a network request.
