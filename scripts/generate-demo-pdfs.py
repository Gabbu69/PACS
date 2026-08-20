"""Generate the twelve clearly marked synthetic PACS demo theses."""

from __future__ import annotations

from pathlib import Path
from textwrap import wrap

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas


OUTPUT_DIR = Path(__file__).resolve().parents[1] / "storage" / "demo-fixtures"
PAPER = HexColor("#F7F1E5")
INK = HexColor("#183742")
TEAL = HexColor("#176B68")
OCHRE = HexColor("#B97A31")
MUTED = HexColor("#6F716E")

THESES = [
    {
        "slug": "01-offline-crop-planning-desk",
        "title": "Offline Crop Planning Desk for Smallholder Farm Decisions",
        "year": 2022,
        "program": "BS Computer Science",
        "keywords": "offline systems; crop planning; decision records; smallholder farms",
        "abstract": "This synthetic study prototypes a local crop planning desk that records planting choices, expected costs, and observed harvest outcomes without an internet connection. It explores how structured decision records can make later recommendations traceable.",
        "problem": "Small farm plans are often remembered informally, which makes it difficult to compare expected and observed outcomes across planting cycles.",
        "objectives": "Design a low-resource local planning workflow; preserve the basis of each recommendation; and test whether prior decisions can be retrieved by crop and season.",
        "methodology": "A design-and-development approach used twelve fabricated farm scenarios. Functional checks covered saved plans, cost summaries, offline restart, and retrieval by crop and season.",
        "findings": "The prototype consistently preserved the fabricated decision history and displayed the assumptions used by each plan. No field effectiveness claim was made.",
        "limitations": "The scenarios were synthetic, prices were manually entered, and the prototype was not evaluated on an actual low-end farm laptop.",
        "recommendations": "Future permitted studies may validate the workflow with real farmers, record corrected selling outcomes, and measure memory use on entry-level hardware.",
    },
    {
        "slug": "02-barangay-flood-evacuation-records",
        "title": "Offline Barangay Flood Evacuation Records and Drill Review",
        "year": 2023,
        "program": "BS Computer Science",
        "keywords": "disaster readiness; evacuation drills; offline records; evidence trail",
        "abstract": "This synthetic project organizes evacuation zones, drill observations, and follow-up actions in a localhost application intended for intermittent-connectivity settings.",
        "problem": "Paper drill notes can become separated from maps and follow-up actions, limiting continuity between preparedness activities.",
        "objectives": "Preserve drill evidence; link observations to zones and actions; and provide a simple offline readiness summary without predicting hazards.",
        "methodology": "The team created fictional zones and drill logs, then used scenario-based testing for data entry, attachment retrieval, filtering, and backup restoration.",
        "findings": "Linked records made unresolved fictional actions visible across drill rounds. The system did not estimate flood probability or replace official emergency decisions.",
        "limitations": "All locations and residents were fictional, maps were simplified, and no live emergency deployment occurred.",
        "recommendations": "A future authorized evaluation could involve local responders, accessible map formats, and measured recovery time during supervised drills.",
    },
    {
        "slug": "03-library-discovery-kiosk",
        "title": "Local Library Discovery Kiosk with Explainable Search Ranking",
        "year": 2021,
        "program": "BS Computer Science",
        "keywords": "library search; BM25; explainability; offline kiosk",
        "abstract": "This synthetic study develops an offline catalog kiosk that ranks fabricated book records and shows which title, subject, or summary text produced each match.",
        "problem": "Basic catalog filters may return large lists without explaining why particular records appear first.",
        "objectives": "Implement local full-text retrieval; expose evidence snippets; and evaluate ranking against a small hand-labeled synthetic query set.",
        "methodology": "A fabricated collection of one hundred catalog records and ten relevance queries was used for deterministic retrieval and interface testing.",
        "findings": "Weighted title and subject terms improved the hand-checked ranking for the fabricated queries, while evidence snippets helped reviewers inspect matches.",
        "limitations": "The corpus and relevance labels were synthetic and too small for library-wide generalization.",
        "recommendations": "Future work may use a permitted catalog export, multiple relevance judges, and explicit accessibility testing at a physical kiosk.",
    },
    {
        "slug": "04-clinic-queue-flow-board",
        "title": "Privacy-Conscious Clinic Queue Flow Board for Local Use",
        "year": 2024,
        "program": "BS Computer Science",
        "keywords": "queue monitoring; privacy; local application; service flow",
        "abstract": "This synthetic prototype displays anonymous service tokens and aggregate waiting-time observations for a fictional campus clinic. It stores no diagnosis or clinical record.",
        "problem": "Visitors may not know the current service stage, while staff need a simple view that does not reveal sensitive medical information.",
        "objectives": "Model anonymous queue stages; limit displayed information; and measure interface response time using fabricated arrivals.",
        "methodology": "Scenario testing used generated tokens and service events. Privacy checks confirmed that names, diagnoses, and treatment notes were outside the schema.",
        "findings": "The fictional queue states were displayed consistently and expired tokens were removed from the active board. Clinical safety was not evaluated.",
        "limitations": "The work used no patients, clinicians, or real clinic workflow and must not be interpreted as a medical system validation.",
        "recommendations": "Any future deployment would require institutional privacy review, staff-led workflow validation, and a separate clinical safety assessment.",
    },
    {
        "slug": "05-oral-history-evidence-archive",
        "title": "Evidence-Linked Oral History Archive for a Fictional Heritage Collection",
        "year": 2020,
        "program": "BS Computer Science",
        "keywords": "digital heritage; provenance; transcript evidence; local archive",
        "abstract": "This synthetic archive links fictional transcript excerpts, descriptive tags, and source-time references while keeping original media outside the public interface.",
        "problem": "Derived summaries can lose their connection to the recording segment that supports them.",
        "objectives": "Represent excerpt provenance; separate curator notes from source words; and retrieve entries by theme with visible evidence references.",
        "methodology": "Researchers authored fictional interviews and annotations, then tested provenance rules, correction history, local search, and backup integrity.",
        "findings": "The prototype retained distinct source and curator layers and could return the supporting fictional segment for every approved theme.",
        "limitations": "No community interviews, cultural permissions, or real media were included in the synthetic evaluation.",
        "recommendations": "Future work must establish consent, cultural governance, access restrictions, and community review before using authentic oral histories.",
    },
    {
        "slug": "06-internship-evidence-matcher",
        "title": "Explainable Internship Evidence Matcher for Student Portfolios",
        "year": 2025,
        "program": "BS Computer Science",
        "keywords": "internship matching; skill evidence; cosine similarity; transparency",
        "abstract": "This synthetic study compares fictional internship descriptions with fabricated student portfolio evidence using weighted term vectors and shared-term explanations.",
        "problem": "Opaque matching scores may encourage students to trust a recommendation without seeing the evidence behind it.",
        "objectives": "Compute a bounded similarity score; display shared evidence terms; and preserve human control over application decisions.",
        "methodology": "Twenty fabricated portfolios and twelve fictional listings were normalized using a documented stop list, TF-IDF weighting, and cosine similarity.",
        "findings": "Shared-term explanations revealed why fictional pairs received similar scores and exposed weak matches caused by generic vocabulary.",
        "limitations": "Synthetic portfolios cannot establish employment fairness, success, or validity across disciplines.",
        "recommendations": "Future authorized research should assess bias, involve career advisers, and separate evidence retrieval from eligibility or hiring decisions.",
    },
    {
        "slug": "07-waste-route-review",
        "title": "Community Waste Collection Route Review with Offline Issue Logs",
        "year": 2023,
        "program": "BS Computer Science",
        "keywords": "waste collection; route review; issue logs; offline mapping",
        "abstract": "This synthetic application records fictional collection stops, missed-service reports, and route review notes for an offline municipal planning exercise.",
        "problem": "Route changes may be discussed without retaining the issue records and assumptions that motivated them.",
        "objectives": "Link route notes to reported issues; compare review periods; and keep proposed changes clearly separate from approved operations.",
        "methodology": "A fictional street network and generated service logs were used for route display, filtering, reconciliation, and offline restart tests.",
        "findings": "The system preserved the fictional evidence behind each proposal and distinguished pending suggestions from confirmed route records.",
        "limitations": "No real geography, collection vehicles, fuel data, or optimization trial was included.",
        "recommendations": "Future work may validate data quality with authorized operators and evaluate route proposals through supervised field measurements.",
    },
    {
        "slug": "08-campus-energy-audit-ledger",
        "title": "Campus Energy Audit Ledger with Reproducible Summaries",
        "year": 2022,
        "program": "BS Computer Science",
        "keywords": "energy audit; reproducibility; data lineage; descriptive trends",
        "abstract": "This synthetic ledger records fabricated meter observations, room categories, and calculation versions for reproducible energy summaries.",
        "problem": "A summary chart may be difficult to verify when source readings, correction history, and calculation rules are not retained.",
        "objectives": "Preserve observation lineage; version calculation rules; and present descriptive trends without making savings forecasts.",
        "methodology": "Generated readings for three fictional buildings were processed through repeatable import, validation, correction, and aggregation steps.",
        "findings": "Re-running the same fabricated snapshot produced matching totals, and corrections remained traceable to earlier values.",
        "limitations": "The readings were synthetic, represented only two periods, and did not support causal or financial conclusions.",
        "recommendations": "Future permitted work should use calibrated readings, longer observation periods, and facilities-led interpretation of anomalies.",
    },
    {
        "slug": "09-local-language-learning-cards",
        "title": "Offline Local-Language Learning Cards with Community Review States",
        "year": 2021,
        "program": "BS Computer Science",
        "keywords": "language learning; offline cards; community review; provenance",
        "abstract": "This synthetic prototype stores invented vocabulary cards with source notes and reviewer states to demonstrate that unreviewed language content should not be presented as authoritative.",
        "problem": "Learning materials can detach vocabulary from source and review context, especially when copied between devices.",
        "objectives": "Track content provenance; support review-state transitions; and make offline learning sets exportable with their evidence notes.",
        "methodology": "Only invented words and fictional reviewers were used to test card creation, correction history, approval filtering, and local backup.",
        "findings": "The application prevented unreviewed fictional cards from entering the approved learning set and retained prior review events.",
        "limitations": "No authentic language data or community validation was used, so linguistic accuracy was not assessed.",
        "recommendations": "Future work must be community-led, consent-based, and governed by rules for attribution, correction, and restricted knowledge.",
    },
    {
        "slug": "10-fisheries-catch-log",
        "title": "Offline Fisheries Catch Log with Descriptive Season Comparisons",
        "year": 2024,
        "program": "BS Computer Science",
        "keywords": "fisheries; catch log; seasonal comparison; offline records",
        "abstract": "This synthetic study prototypes a simple catch log for fabricated species, effort, and landing records, emphasizing descriptive summaries and missing-data disclosure.",
        "problem": "Handwritten catch observations may be hard to reconcile across trips and may omit the effort context needed for interpretation.",
        "objectives": "Record catch and effort together; flag incomplete entries; and generate transparent seasonal counts without stock predictions.",
        "methodology": "Generated trip records were entered through offline forms and checked for validation, missing values, aggregation, and backup recovery.",
        "findings": "The prototype reconciled the fabricated records and made incomplete effort fields visible before summary calculation.",
        "limitations": "Synthetic data cannot describe real fish populations, fisher behavior, or ecosystem conditions.",
        "recommendations": "Future authorized studies may involve fisheries experts, ethical data agreements, and calibrated field collection over multiple seasons.",
    },
    {
        "slug": "11-water-quality-observation-register",
        "title": "Community Water Observation Register with Measurement Provenance",
        "year": 2025,
        "program": "BS Computer Science",
        "keywords": "water observations; measurement provenance; quality checks; local data",
        "abstract": "This synthetic register demonstrates how fictional water measurements, device notes, and validation states can remain linked in an offline record system.",
        "problem": "Measurements may be summarized without device context, calibration notes, or an explicit distinction between observed and unavailable values.",
        "objectives": "Preserve measurement provenance; prevent unavailable values from being imputed; and reconcile accepted observations into descriptive summaries.",
        "methodology": "Fabricated sampling records and device logs were used to test validation rules, correction history, ETL reconciliation, and trend insufficiency states.",
        "findings": "The prototype excluded rejected fictional observations and disclosed when too few periods existed for a meaningful trend display.",
        "limitations": "No real samples, laboratory procedures, or public-health interpretations were included.",
        "recommendations": "Any authentic use would require qualified laboratory partners, approved sampling protocols, and careful communication of uncertainty.",
    },
    {
        "slug": "12-academic-continuity-search",
        "title": "Academic Continuity Search with Evidence-Linked Candidate Signals",
        "year": 2025,
        "program": "BS Computer Science",
        "keywords": "research continuity; full-text search; TF-IDF; evidence links; data mart",
        "abstract": "This synthetic capstone demonstrates an offline repository that preserves source documents, verifies structured research sections, ranks related studies, and surfaces recurring recommendation terms as candidate continuity evidence.",
        "problem": "Students may repeat repository searches manually because earlier limitations, methods, and recommendations are not consistently structured or linked to source pages.",
        "objectives": "Build evidence-linked ingestion and review; compare full-text and structured retrieval; create a versioned analytical snapshot; and interpret a bounded research query language safely.",
        "methodology": "Twelve synthetic mini-theses were imported into a localhost prototype. Deterministic fixtures tested FTS5 ranking, TF-IDF cosine similarity, ETL reconciliation, PQL semantics, and offline behavior.",
        "findings": "The demonstration linked every returned candidate signal to synthetic supporting pages and kept computed similarity separate from human-confirmed research relationships.",
        "limitations": "The synthetic corpus cannot establish institutional relevance, real-user usability, or performance on the stated 4 GB Pentium target.",
        "recommendations": "Future adviser-approved evaluation may use twenty to thirty permitted theses, a pre-registered relevance worksheet, and measured target-device benchmarks.",
    },
]


def draw_wrapped(c: canvas.Canvas, text: str, x: float, y: float, width: float, *, font: str = "Helvetica", size: float = 10.5, leading: float = 15) -> float:
    max_chars = max(28, int(width / (size * 0.52)))
    c.setFont(font, size)
    c.setFillColor(INK)
    for paragraph in text.split("\n"):
        lines = wrap(paragraph, max_chars, break_long_words=False, break_on_hyphens=False) or [""]
        for line in lines:
            c.drawString(x, y, line)
            y -= leading
        y -= 3
    return y


def footer(c: canvas.Canvas, page_number: int) -> None:
    width, _ = A4
    c.setStrokeColor(HexColor("#D8CDB9"))
    c.line(46, 42, width - 46, 42)
    c.setFont("Helvetica-Bold", 7.5)
    c.setFillColor(OCHRE)
    c.drawString(46, 27, "SYNTHETIC DEMO - NOT INSTITUTIONAL RESEARCH")
    label = f"PACS evaluation fixture | page {page_number}"
    c.setFont("Helvetica", 7.5)
    c.setFillColor(MUTED)
    c.drawString(width - 46 - stringWidth(label, "Helvetica", 7.5), 27, label)


def banner(c: canvas.Canvas, fixture_number: int) -> None:
    width, height = A4
    c.setFillColor(PAPER)
    c.rect(0, 0, width, height, fill=1, stroke=0)
    c.setFillColor(TEAL)
    c.rect(0, height - 18, width, 18, fill=1, stroke=0)
    c.setFont("Helvetica-Bold", 8)
    c.setFillColor(PAPER)
    c.drawString(46, height - 13, f"PACS SYNTHETIC CORPUS / FIXTURE {fixture_number:02d}")


def section(c: canvas.Canvas, title: str, body: str, y: float) -> float:
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(TEAL)
    c.drawString(46, y, title.upper())
    y -= 18
    return draw_wrapped(c, body, 46, y, A4[0] - 92)


def create_pdf(record: dict[str, object], fixture_number: int) -> None:
    path = OUTPUT_DIR / f"{record['slug']}.pdf"
    c = canvas.Canvas(str(path), pagesize=A4, pageCompression=1, invariant=1)
    c.setTitle(str(record["title"]))
    c.setAuthor("PACS Synthetic Fixture Generator")
    c.setSubject("Synthetic undergraduate thesis fixture - not institutional research")

    banner(c, fixture_number)
    width, height = A4
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(OCHRE)
    c.drawString(46, height - 60, "THREE-PAGE SYNTHETIC MINI-THESIS")
    y = height - 92
    c.setFont("Times-Bold", 22)
    c.setFillColor(INK)
    title_lines = wrap(str(record["title"]), 38, break_long_words=False)
    for line in title_lines:
        c.drawString(46, y, line)
        y -= 27
    y -= 10
    c.setFont("Helvetica", 10)
    c.setFillColor(MUTED)
    c.drawString(46, y, f"Demo Author {fixture_number:02d}  |  {record['program']}  |  {record['year']}")
    y -= 25
    c.setStrokeColor(HexColor("#D8CDB9"))
    c.line(46, y, width - 46, y)
    y -= 28
    y = section(c, "Abstract", str(record["abstract"]), y)
    y -= 8
    y = section(c, "Statement of the Problem", str(record["problem"]), y)
    y -= 8
    section(c, "Objectives", str(record["objectives"]), y)
    footer(c, 1)
    c.showPage()

    banner(c, fixture_number)
    y = height - 62
    c.setFont("Times-Bold", 18)
    c.setFillColor(INK)
    c.drawString(46, y, "Method and Observed Demonstration Results")
    y -= 36
    y = section(c, "Methodology", str(record["methodology"]), y)
    y -= 12
    y = section(c, "Findings", str(record["findings"]), y)
    y -= 18
    c.setFillColor(HexColor("#E9DFCB"))
    c.roundRect(46, y - 108, width - 92, 108, 7, fill=1, stroke=0)
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(OCHRE)
    c.drawString(62, y - 24, "EVIDENCE BOUNDARY")
    draw_wrapped(
        c,
        "Every person, place, measurement, observation, and outcome in this document is fabricated for software testing. The document is not an approved thesis and must be excluded from real-corpus evaluation.",
        62,
        y - 45,
        width - 124,
        size=9.5,
        leading=14,
    )
    footer(c, 2)
    c.showPage()

    banner(c, fixture_number)
    y = height - 62
    c.setFont("Times-Bold", 18)
    c.setFillColor(INK)
    c.drawString(46, y, "Limitations, Recommendations, and Keywords")
    y -= 36
    y = section(c, "Limitations", str(record["limitations"]), y)
    y -= 12
    y = section(c, "Recommendations", str(record["recommendations"]), y)
    y -= 12
    y = section(c, "Verified Demo Keywords", str(record["keywords"]), y)
    y -= 12
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(TEAL)
    c.drawString(46, y, "CORPUS NOTICE")
    draw_wrapped(
        c,
        "Corpus kind: synthetic demo. Candidate evidence shown by PACS is not a proven research gap. Use permitted real theses and adviser-approved evaluation procedures before making academic claims.",
        46,
        y - 20,
        width - 92,
        size=9.5,
        leading=14,
    )
    footer(c, 3)
    c.save()


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for index, record in enumerate(THESES, start=1):
        create_pdf(record, index)
    print(f"Created {len(THESES)} synthetic demo PDFs in {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
