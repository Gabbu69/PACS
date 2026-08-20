"""Render PACS synthetic PDFs and create review contact sheets."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
PDF_DIR = ROOT / "storage" / "demo-fixtures"
RENDER_DIR = ROOT / "tests" / "fixtures" / "rendered"


def resolve_pdftoppm() -> Path:
    configured = os.environ.get("PACS_PDFTOPPM")
    if configured:
        candidate = Path(configured).expanduser().resolve()
        if candidate.is_file():
            return candidate
        raise SystemExit(f"PACS_PDFTOPPM does not point to a file: {candidate}")

    discovered = shutil.which("pdftoppm")
    if discovered:
        return Path(discovered).resolve()

    raise SystemExit(
        "pdftoppm was not found on PATH. Install Poppler or set PACS_PDFTOPPM "
        "to the pdftoppm executable before running this optional visual-review helper."
    )


def main() -> None:
    pdftoppm = resolve_pdftoppm()
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    pdfs = sorted(PDF_DIR.glob("*.pdf"))
    if len(pdfs) != 12:
        raise SystemExit(f"Expected 12 demo PDFs, found {len(pdfs)}")

    rendered: list[Path] = []
    for pdf in pdfs:
        prefix = RENDER_DIR / pdf.stem
        subprocess.run(
            [str(pdftoppm), "-png", "-r", "80", str(pdf), str(prefix)],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        pages = sorted(RENDER_DIR.glob(f"{pdf.stem}-*.png"))
        if len(pages) != 3:
            raise SystemExit(f"Expected 3 pages in {pdf.name}, found {len(pages)}")
        rendered.extend(pages)

    for sheet_index, offset in enumerate(range(0, len(rendered), 9), start=1):
        batch = rendered[offset : offset + 9]
        sheet = Image.new("RGB", (1240, 1590), "#d8cdb9")
        draw = ImageDraw.Draw(sheet)
        for index, path in enumerate(batch):
            image = Image.open(path).convert("RGB")
            image.thumbnail((380, 490))
            x = 20 + (index % 3) * 405
            y = 40 + (index // 3) * 520
            sheet.paste(image, (x, y))
            draw.text((x, y - 20), path.stem, fill="#183742")
        sheet.save(RENDER_DIR / f"contact-sheet-{sheet_index}.png")

    print(f"Rendered {len(rendered)} pages and created 4 contact sheets in {RENDER_DIR}")


if __name__ == "__main__":
    main()
