# PQL version 1

PQL (PACS Query Language) is a small read-only domain-specific language for reproducible research filtering. It is an alternate interface to verified PACS records, not a replacement for graphical search and not a general-purpose programming language.

## Compilation pipeline

```text
source text
  -> lexer tokens with line/column/offset
  -> precedence parser
  -> typed AST
  -> semantic field/operator validation
  -> whitelisted parameterized plan
  -> prepared SQLite execution
  -> verified records from one selected corpus
```

PQL text is never evaluated as SQL, JavaScript, shell, or a filesystem expression. Identifiers map through code allowlists, literals become bound parameters, results are capped, and execution always adds lifecycle/review/corpus predicates.

`text MATCHES` also does not expose raw FTS5 grammar: PACS extracts at most 20 plain alphanumeric terms, quotes each term, and joins them with `AND` before binding the FTS parameter.

## Grammar

```ebnf
query       = "FIND" "RESEARCH",
              [ "WHERE", expression ],
              [ "SORT", "BY", identifier, [ "ASC" | "DESC" ] ],
              [ "LIMIT", number ], EOF ;

expression  = and_expr, { "OR", and_expr } ;
and_expr    = primary, { "AND", primary } ;
primary     = predicate | "(", expression, ")" ;
predicate   = identifier, operator, literal ;
operator    = "=" | "!=" | ">" | ">=" | "<" | "<=" | "CONTAINS" | "MATCHES" ;
literal     = quoted_string | number ;
```

Keywords are case-insensitive. `AND` binds more tightly than `OR`; parentheses override precedence. Strings use double quotes and support only `\"` and `\\` escapes. Numbers are unsigned integer/decimal tokens, although `LIMIT` must be a whole number.

Defaults: no `WHERE` means all eligible records in the selected corpus; no sort means title then stable ID; omitted sort direction is `ASC`; omitted `LIMIT` is 25. Limits must be 1–100.

## Fields and operators

| PQL field | Type | Source | Operators |
| --- | --- | --- | --- |
| `title` | text | current verified title | `=`, `!=`, `CONTAINS` |
| `year` | number | current verified year | `=`, `!=`, `>`, `>=`, `<`, `<=` |
| `program`, `academic_unit`, `author` | text | current verified metadata/ordered author labels | `=`, `!=`, `CONTAINS` |
| `topic`, `method`, `technology`, `keyword` | text | current verified structured labels | `=`, `!=`, `CONTAINS` |
| `abstract`, `problem`, `objective`/`objectives`, `methodology`, `finding`/`findings`, `limitation`/`limitations`, `recommendation`/`recommendations` | text | verified section rows only | `=`, `!=`, `CONTAINS` |
| `text` | text | verified PACS text; `MATCHES` queries the verified FTS5 index including approved pages | `=`, `!=`, `CONTAINS`, `MATCHES` |

`SORT BY` supports `title`, `year`, or `relevance`. PQL v1 relevance uses the local FTS5/BM25 score from a `text MATCHES` predicate; it is a retrieval score, not a scientific relevance judgment. `SORT BY relevance` therefore requires at least one `text MATCHES` predicate. `MATCHES` is not valid for individual fields.

Real and synthetic corpora are selected outside the query. A single execution cannot mix them. Every plan requires both thesis lifecycle and review state to be `verified`.

## Examples

Valid:

```text
FIND RESEARCH
WHERE year >= 2023
  AND text MATCHES "attendance"
  AND method CONTAINS "RFID"
SORT BY relevance DESC
LIMIT 10
```

```text
FIND RESEARCH
WHERE (limitations CONTAINS "small sample" OR recommendations CONTAINS "future evaluation")
  AND year >= 2022
SORT BY year DESC
LIMIT 25
```

```text
FIND RESEARCH SORT BY title ASC LIMIT 50
```

Invalid:

```text
FIND RESEARCH WHERE adviser = "Ada"
```

`adviser` is not a v1 field.

```text
FIND RESEARCH WHERE year CONTAINS 2025
```

`CONTAINS` is text-only.

```text
FIND RESEARCH SORT BY relevance
```

Relevance needs a `text MATCHES` predicate.

```text
FIND RESEARCH; DROP TABLE theses
```

Semicolons/SQL syntax are unsupported lexer characters; no SQL is executed.

## Diagnostics

Errors return a stable code, user-facing message, and source location (`offset`, `line`, `column`, and length when available). Important codes include:

| Layer | Codes |
| --- | --- |
| Lexer | `PQL_TOO_LARGE`, `PQL_NUMBER`, `PQL_ESCAPE`, `PQL_UNTERMINATED_STRING`, `PQL_CHARACTER` |
| Parser | `PQL_SYNTAX`, `PQL_OPERATOR`, `PQL_LITERAL`, `PQL_LIMIT` |
| Semantics | `PQL_FIELD`, `PQL_TYPE`, `PQL_OPERATOR_TYPE`, `PQL_MATCHES_FIELD`, `PQL_SORT_FIELD`, `PQL_RELEVANCE`, `PQL_LIMIT` |

Input is capped at 10,000 characters before tokenization, 256 tokens, 32 predicates, and 12 nested groups. Complexity violations return `PQL_COMPLEXITY`; invalid queries fail without partial execution. The PQL console may show the AST and a redacted plan shape for teaching/defense, but it must never expose or accept executable SQL.

The local Saved Query Library stores only a validated name and PQL source text. Loading a saved query always runs it through the complete compiler/interpreter pipeline again; no SQL plan is stored or trusted.

## Compiler/interpreter contribution

The lexer demonstrates lexical classes, normalization, escapes, and source spans. The parser constructs an AST using explicit precedence. Semantic analysis checks field types and legal operators. Planning translates the typed AST into a fixed SQLite shape with prepared values. The interpreter executes that plan against the verified evidence view and maps rows back into PACS domain records. Unit and integration tests cover each boundary independently.
