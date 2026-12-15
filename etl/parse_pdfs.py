"""Extract official PMBI product list and Kendra directory files into clean UTF-8 CSVs."""

from __future__ import annotations

import argparse
import csv
from pathlib import Path
import re
from typing import Any, Optional, Sequence

import pdfplumber

PAGE_NUMBER_RE = re.compile(r"^(?:page\s*)?\d+(?:\s*(?:of|/)\s*\d+)?$", re.IGNORECASE)
WHITESPACE_RE = re.compile(r"\s+")

PRODUCTS_COLUMNS = ["sr_no", "drug_code", "generic_name", "unit_size", "mrp_inr"]
KENDRAS_COLUMNS = [
    "sr_no",
    "kendra_code",
    "name",
    "state_name",
    "district_name",
    "pin_code",
    "address",
]


def clean_cell_text(value: Any) -> str:
    """Join wrapped multi-line cell text cleanly and collapse redundant spaces."""
    if value is None:
        return ""
    return WHITESPACE_RE.sub(" ", str(value).replace("\r", "\n")).strip()


def _is_products_header_line(line_words: Sequence[dict[str, Any]]) -> bool:
    joined = " ".join(w["text"].lower() for w in line_words)
    return "drug code" in joined and "generic name" in joined and "mrp" in joined


def _is_products_footer_line(line_words: Sequence[dict[str, Any]]) -> bool:
    joined = " ".join(w["text"].lower() for w in line_words)
    if "*conditions apply" in joined:
        return True
    return len(line_words) <= 3 and bool(PAGE_NUMBER_RE.fullmatch(joined))


def extract_pmbi_products_pdf(pdf_path: Path) -> list[dict[str, str]]:
    """
    Parse the unbordered vertically-centered PMBI product catalog PDF using word coordinates.

    Wrapped lines within a medicine row share a ~18pt vertical line spacing, whereas
    consecutive records are separated by ~24.5pt vertical gaps. Grouping lines by
    gap > 20.5pt keeps 2-line and 3-line wrapped Generic Name / Unit Size cells intact.
    """
    rows: list[dict[str, str]] = []

    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            words = page.extract_words(keep_blank_chars=False)
            if not words:
                continue

            # Group all words by visual baseline to strip header/footer lines safely.
            sorted_words = sorted(words, key=lambda w: (w["top"], w["x0"]))
            visual_lines: list[list[dict[str, Any]]] = []
            for word in sorted_words:
                if visual_lines and abs(word["top"] - visual_lines[-1][0]["top"]) <= 3.0:
                    visual_lines[-1].append(word)
                else:
                    visual_lines.append([word])

            filtered_words: list[dict[str, Any]] = []
            for line_words in visual_lines:
                line_words_sorted = sorted(line_words, key=lambda w: w["x0"])
                if _is_products_header_line(line_words_sorted) or _is_products_footer_line(line_words_sorted):
                    continue
                filtered_words.extend(line_words_sorted)

            anchors = sorted(
                [w for w in filtered_words if w["x0"] < 120 and w["text"].isdigit()],
                key=lambda w: w["top"],
            )
            if not anchors:
                continue

            # Group Generic Name (x0 in [235, 355)) and Unit Size (x0 in [355, 485)) into visual lines.
            content_words = sorted(
                [w for w in filtered_words if 235 <= w["x0"] < 485],
                key=lambda w: (w["top"], w["x0"]),
            )
            content_lines: list[dict[str, Any]] = []
            for word in content_words:
                if content_lines and abs(word["top"] - content_lines[-1]["top"]) <= 3.0:
                    content_lines[-1]["words"].append(word)
                else:
                    content_lines.append({"top": word["top"], "words": [word]})

            if not content_lines:
                continue

            blocks: list[list[dict[str, Any]]] = [[content_lines[0]]]
            for ln in content_lines[1:]:
                if ln["top"] - blocks[-1][-1]["top"] > 20.5:
                    blocks.append([ln])
                else:
                    blocks[-1].append(ln)

            if len(blocks) != len(anchors):
                raise ValueError(
                    f"Row/anchor alignment mismatch on page {page.page_number}: "
                    f"blocks={len(blocks)}, anchors={len(anchors)}"
                )

            anchor_meta: list[dict[str, Any]] = []
            for anchor in anchors:
                cy = anchor["top"]
                code_words = sorted(
                    [w for w in filtered_words if 120 <= w["x0"] < 235 and abs(w["top"] - cy) <= 5.0],
                    key=lambda w: w["x0"],
                )
                mrp_words = sorted(
                    [w for w in filtered_words if w["x0"] >= 485 and abs(w["top"] - cy) <= 5.0],
                    key=lambda w: w["x0"],
                )
                anchor_meta.append(
                    {
                        "sr_no": clean_cell_text(anchor["text"]),
                        "drug_code": clean_cell_text(" ".join(w["text"] for w in code_words)),
                        "mrp_inr": clean_cell_text(" ".join(w["text"] for w in mrp_words)),
                    }
                )

            for meta, block in zip(anchor_meta, blocks):
                generic_parts: list[str] = []
                unit_parts: list[str] = []
                for ln in block:
                    ordered = sorted(ln["words"], key=lambda w: w["x0"])
                    g_line = " ".join(w["text"] for w in ordered if w["x0"] < 355)
                    u_line = " ".join(w["text"] for w in ordered if w["x0"] >= 355)
                    if g_line:
                        generic_parts.append(g_line)
                    if u_line:
                        unit_parts.append(u_line)

                rows.append(
                    {
                        "sr_no": meta["sr_no"],
                        "drug_code": meta["drug_code"],
                        "generic_name": clean_cell_text(" ".join(generic_parts)),
                        "unit_size": clean_cell_text(" ".join(unit_parts)),
                        "mrp_inr": meta["mrp_inr"],
                    }
                )

    return rows


def _is_kendras_header_row(cleaned_cells: Sequence[str]) -> bool:
    if len(cleaned_cells) < 2:
        return True
    first = cleaned_cells[0].lower().replace(".", "").strip()
    second = cleaned_cells[1].lower()
    if first in ("srno", "sr no", "s no", "sl no") or "kendra" in second:
        return True
    return False


def _is_page_number_row(cleaned_cells: Sequence[str]) -> bool:
    non_empty = [c for c in cleaned_cells if c]
    if not non_empty:
        return True
    if len(non_empty) == 1:
        val = non_empty[0]
        if val.lower().startswith("page") and PAGE_NUMBER_RE.fullmatch(val):
            return True
        if cleaned_cells[0] == val and PAGE_NUMBER_RE.fullmatch(val):
            return True
    return False


def extract_pmbi_kendras_file(source_path: Path) -> list[dict[str, str]]:
    """
    Extract PMBI Jan Aushadhi Kendras from PDF (or XLSX/HTML fallback if provided).

    Handles repeated multi-page table headers, wrapped multi-line cells, and
    rows split across page boundaries where continuation lines omit Sr.No / Kendra Code.
    """
    suffix = source_path.suffix.lower()
    if suffix == ".pdf":
        return _extract_pmbi_kendras_pdf(source_path)
    if suffix in (".xlsx", ".xlsm"):
        return _extract_pmbi_kendras_xlsx(source_path)
    if suffix in (".html", ".htm"):
        return _extract_pmbi_kendras_html(source_path)
    raise ValueError(f"Unsupported PMBI Kendras format: {source_path}")


def _extract_pmbi_kendras_pdf(pdf_path: Path) -> list[dict[str, str]]:
    records: list[dict[str, str]] = []

    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            tables = page.extract_tables() or []
            for table in tables:
                for raw_row in table:
                    cells = [clean_cell_text(c) for c in raw_row]
                    if len(cells) < 7:
                        cells.extend([""] * (7 - len(cells)))
                    cells = cells[:7]

                    if _is_kendras_header_row(cells) or _is_page_number_row(cells):
                        continue

                    sr_no, kendra_code = cells[0], cells[1]
                    if not sr_no and not kendra_code:
                        # Page-break continuation of the previous Kendra row.
                        if records:
                            prev = records[-1]
                            for key, val in zip(KENDRAS_COLUMNS, cells):
                                if val:
                                    prev[key] = clean_cell_text(f"{prev[key]} {val}")
                        continue

                    records.append(dict(zip(KENDRAS_COLUMNS, cells)))

    return records


def _extract_pmbi_kendras_xlsx(xlsx_path: Path) -> list[dict[str, str]]:
    import openpyxl  # type: ignore[import-not-found]

    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    try:
        ws = wb.active
        records: list[dict[str, str]] = []
        for raw_row in ws.iter_rows(values_only=True):
            cells = [clean_cell_text(c) for c in raw_row[:7]]
            if len(cells) < 7:
                cells.extend([""] * (7 - len(cells)))
            if _is_kendras_header_row(cells) or _is_page_number_row(cells):
                continue
            if not cells[0] and not cells[1]:
                continue
            records.append(dict(zip(KENDRAS_COLUMNS, cells)))
        return records
    finally:
        wb.close()


def _extract_pmbi_kendras_html(html_path: Path) -> list[dict[str, str]]:
    from bs4 import BeautifulSoup  # type: ignore[import-not-found]

    soup = BeautifulSoup(html_path.read_text(encoding="utf-8", errors="ignore"), "html.parser")
    records: list[dict[str, str]] = []
    for tr in soup.find_all("tr"):
        tds = tr.find_all(["td", "th"])
        if len(tds) < 6:
            continue
        cells = [clean_cell_text(td.get_text(" ", strip=True)) for td in tds[:7]]
        if len(cells) < 7:
            cells.extend([""] * (7 - len(cells)))
        if _is_kendras_header_row(cells) or _is_page_number_row(cells):
            continue
        if not cells[0] and not cells[1]:
            continue
        records.append(dict(zip(KENDRAS_COLUMNS, cells)))
    return records


def write_utf8_csv(
    rows: Sequence[dict[str, str]],
    columns: Sequence[str],
    out_path: Path,
) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(columns))
        writer.writeheader()
        writer.writerows(rows)
    return out_path


def find_kendras_source(raw_dir: Path) -> Path:
    for ext in (".pdf", ".xlsx", ".xlsm", ".html", ".htm"):
        candidate = raw_dir / f"pmbi_kendras{ext}"
        if candidate.exists():
            return candidate
    raise FileNotFoundError(f"No pmbi_kendras.* file found in {raw_dir}")


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Parse pmbi_products.pdf and pmbi_kendras.* into clean UTF-8 CSV files."
    )
    parser.add_argument("--raw-dir", type=Path, default=Path("etl/raw"))
    parser.add_argument("--products-out", type=Path, default=None)
    parser.add_argument("--kendras-out", type=Path, default=None)
    args = parser.parse_args(argv)

    products_pdf = args.raw_dir / "pmbi_products.pdf"
    if not products_pdf.exists():
        raise FileNotFoundError(f"PMBI products PDF not found: {products_pdf}")
    kendras_src = find_kendras_source(args.raw_dir)

    products_out = args.products_out or (args.raw_dir / "pmbi_products.csv")
    kendras_out = args.kendras_out or (args.raw_dir / "pmbi_kendras.csv")

    product_rows = extract_pmbi_products_pdf(products_pdf)
    write_utf8_csv(product_rows, PRODUCTS_COLUMNS, products_out)

    kendra_rows = extract_pmbi_kendras_file(kendras_src)
    write_utf8_csv(kendra_rows, KENDRAS_COLUMNS, kendras_out)

    print(f"pmbi_products.csv: {len(product_rows)} rows written to {products_out}")
    for row in product_rows[:3]:
        print("  ", row)

    print(f"pmbi_kendras.csv: {len(kendra_rows)} rows written to {kendras_out}")
    for row in kendra_rows[:3]:
        print("  ", row)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
