"""Offline ETL pipeline converting raw public medicine CSVs into chunked D1 SQL files."""

from __future__ import annotations

import argparse
import csv
from datetime import date
import json
from pathlib import Path
import re
from typing import Iterable, Mapping, Optional, Sequence

from etl.normalizer import NormalizedMedicine, normalize_medicine

MAX_STATEMENTS_PER_FILE = 5000
PACK_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)")


def sql_quote(value: str) -> str:
    """Escape a string literal safely for SQLite INSERT statements."""
    return "'" + value.replace("'", "''") + "'"


def normalize_brand_name(name: str) -> str:
    """Normalize brand name for deterministic prefix index lookups."""
    return re.sub(r"\s+", " ", name.strip().lower())


def salts_to_json(norm: NormalizedMedicine) -> str:
    """Serialize normalized salts as camelCase JSON matching shared/types.ts."""
    payload = [{"canonicalSalt": s.canonical_salt, "strength": s.strength} for s in norm.salts]
    return json.dumps(payload, separators=(",", ":"))


def _pick_col(row: Mapping[str, str], candidates: Sequence[str], default: str = "") -> str:
    lowered = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k is not None}
    for key in candidates:
        val = lowered.get(key.lower(), "")
        if val:
            return val
    return default


def _parse_positive_float(raw: str, default: float = 0.0) -> float:
    cleaned = raw.replace(",", "").replace("₹", "").strip()
    match = PACK_NUMBER_RE.search(cleaned)
    if not match:
        return default
    val = float(match.group(1))
    return val if val > 0 else default


def _parse_pack_info(raw_pack: str, default_unit: str = "unit") -> tuple[float, str]:
    size = _parse_positive_float(raw_pack, default=1.0)
    unit_text = re.sub(r"\d+(?:\.\d+)?", "", raw_pack).replace("'s", "").strip().lower()
    if not unit_text:
        return size, default_unit
    return size, unit_text


def _read_csv_rows(csv_path: Path) -> list[dict[str, str]]:
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def build_pmbi_statements(csv_path: Path, updated_at: str) -> list[str]:
    """Generate INSERT OR REPLACE statements for pmbi_generics from PMBI CSV."""
    statements: list[str] = []
    for row in _read_csv_rows(csv_path):
        drug_code = _pick_col(row, ("drug_code", "drug code", "code"))
        generic_name = _pick_col(row, ("generic_name", "generic name", "drug_name", "name"))
        mrp = _parse_positive_float(_pick_col(row, ("mrp_inr", "mrp", "price")))
        if not drug_code or not generic_name or mrp <= 0:
            continue

        raw_pack = _pick_col(row, ("pack_size", "unit_size", "unit size", "pack"), "10")
        pack_size, parsed_unit = _parse_pack_info(raw_pack, default_unit="tablets")
        pack_unit = _pick_col(row, ("pack_unit", "unit"), parsed_unit)

        norm = normalize_medicine(
            _pick_col(row, ("composition", "salts"), generic_name),
            release_type=_pick_col(row, ("release_type",)) or None,
            dosage_form=_pick_col(row, ("dosage_form",)) or None,
        )
        if not norm.salts:
            continue

        unit_price = round(mrp / pack_size, 4)
        row_updated = _pick_col(row, ("updated_at",), updated_at)
        statements.append(
            "INSERT OR REPLACE INTO pmbi_generics "
            "(drug_code, generic_name, exact_match_key, salts_json, release_type, dosage_form, "
            "pack_size, pack_unit, mrp_inr, unit_price_inr, is_nti, updated_at) VALUES ("
            f"{sql_quote(drug_code)}, {sql_quote(generic_name)}, {sql_quote(norm.exact_match_key)}, "
            f"{sql_quote(salts_to_json(norm))}, {sql_quote(norm.release_type)}, {sql_quote(norm.dosage_form)}, "
            f"{pack_size:g}, {sql_quote(pack_unit)}, {mrp:.2f}, {unit_price:.4f}, "
            f"{1 if norm.is_nti else 0}, {sql_quote(row_updated)});"
        )
    return statements


def build_branded_statements(csv_path: Path, updated_at: str) -> list[str]:
    """Generate INSERT statements for branded_drugs from an open branded CSV."""
    statements: list[str] = []
    for row in _read_csv_rows(csv_path):
        brand_name = _pick_col(row, ("brand_name", "brand name", "name"))
        mrp = _parse_positive_float(_pick_col(row, ("mrp_inr", "mrp", "price(₹)", "price")))
        if not brand_name or mrp <= 0:
            continue

        comp1 = _pick_col(row, ("composition", "salts", "short_composition1"))
        comp2 = _pick_col(row, ("short_composition2",))
        raw_salts = f"{comp1} + {comp2}" if (comp1 and comp2) else comp1
        if not raw_salts:
            continue

        pack_raw = _pick_col(row, ("pack_size", "pack_size_label", "pack"), "10")
        pack_size, _ = _parse_pack_info(pack_raw, default_unit="tablets")
        dosage_hint = _pick_col(row, ("dosage_form", "type")) or pack_raw
        norm = normalize_medicine(
            raw_salts,
            release_type=_pick_col(row, ("release_type",)) or None,
            dosage_form=dosage_hint or None,
        )
        if not norm.salts:
            continue

        manufacturer = _pick_col(row, ("manufacturer", "manufacturer_name"), "Unknown")
        source_dataset = _pick_col(row, ("source_dataset", "source"), "open_indian_medicines")
        row_updated = _pick_col(row, ("updated_at",), updated_at)
        unit_price = round(mrp / pack_size, 4)

        statements.append(
            "INSERT INTO branded_drugs "
            "(brand_name, brand_name_norm, manufacturer, exact_match_key, salts_json, release_type, "
            "dosage_form, pack_size, mrp_inr, unit_price_inr, is_nti, source_dataset, updated_at) VALUES ("
            f"{sql_quote(brand_name)}, {sql_quote(normalize_brand_name(brand_name))}, {sql_quote(manufacturer)}, "
            f"{sql_quote(norm.exact_match_key)}, {sql_quote(salts_to_json(norm))}, {sql_quote(norm.release_type)}, "
            f"{sql_quote(norm.dosage_form)}, {pack_size:g}, {mrp:.2f}, {unit_price:.4f}, "
            f"{1 if norm.is_nti else 0}, {sql_quote(source_dataset)}, {sql_quote(row_updated)});"
        )
    return statements


def build_nppa_statements(csv_path: Path, default_date: str) -> list[str]:
    """Generate INSERT statements for nppa_ceilings from DPCO ceiling CSV."""
    statements: list[str] = []
    for row in _read_csv_rows(csv_path):
        desc = _pick_col(row, ("formulation_desc", "formulation", "generic_name", "medicine"))
        ceiling = _parse_positive_float(_pick_col(row, ("ceiling_price_per_unit", "ceiling_price", "ceiling")))
        if not desc or ceiling <= 0:
            continue

        norm = normalize_medicine(
            desc,
            release_type=_pick_col(row, ("release_type",)) or None,
            dosage_form=_pick_col(row, ("dosage_form",)) or None,
        )
        if not norm.salts:
            continue

        unit_desc = _pick_col(row, ("unit_desc", "unit"), f"per {norm.dosage_form}")
        ref = _pick_col(row, ("notification_ref", "so_number", "notification"), "NPPA DPCO 2013")
        eff_date = _pick_col(row, ("effective_date", "date"), default_date)

        statements.append(
            "INSERT INTO nppa_ceilings "
            "(exact_match_key, formulation_desc, ceiling_price_per_unit, unit_desc, notification_ref, effective_date) VALUES ("
            f"{sql_quote(norm.exact_match_key)}, {sql_quote(desc)}, {ceiling:.4f}, "
            f"{sql_quote(unit_desc)}, {sql_quote(ref)}, {sql_quote(eff_date)});"
        )
    return statements


def build_cdsco_statements(csv_path: Path, default_date: str) -> list[str]:
    """Generate INSERT statements for cdsco_banned_fdcs from Section 26A CSV."""
    statements: list[str] = []
    for row in _read_csv_rows(csv_path):
        desc = _pick_col(row, ("official_description", "salt_description", "composition", "description"))
        if not desc:
            continue

        norm = normalize_medicine(desc)
        if not norm.salt_signature:
            continue

        gazette_ref = _pick_col(row, ("gazette_ref", "so_number", "notification"), "CDSCO Section 26A")
        ban_date = _pick_col(row, ("ban_date", "date"), default_date)

        statements.append(
            "INSERT INTO cdsco_banned_fdcs "
            "(salt_signature, gazette_ref, ban_date, official_description) VALUES ("
            f"{sql_quote(norm.salt_signature)}, {sql_quote(gazette_ref)}, {sql_quote(ban_date)}, {sql_quote(desc)});"
        )
    return statements


def write_sql_chunks(
    statements: Iterable[str],
    out_dir: Path,
    prefix: str,
    chunk_size: int = MAX_STATEMENTS_PER_FILE,
    start_index: int = 1,
) -> list[Path]:
    """Write SQL statements into numbered chunk files capped at <= 5,000 statements per file."""
    if chunk_size < 1 or chunk_size > MAX_STATEMENTS_PER_FILE:
        raise ValueError(f"chunk_size must be between 1 and {MAX_STATEMENTS_PER_FILE}")

    stmt_list = list(statements)
    if not stmt_list:
        return []

    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    chunk_idx = start_index
    for offset in range(0, len(stmt_list), chunk_size):
        batch = stmt_list[offset : offset + chunk_size]
        target = out_dir / f"{chunk_idx:03d}_{prefix}.sql"
        target.write_text("\n".join(batch) + "\n", encoding="utf-8")
        written.append(target)
        chunk_idx += 1
    return written


def run_etl(
    raw_dir: Path,
    out_dir: Path,
    *,
    chunk_size: int = MAX_STATEMENTS_PER_FILE,
    updated_at: Optional[str] = None,
) -> list[Path]:
    """Ingest available public CSV files in raw_dir and emit chunked D1 SQL files."""
    if not raw_dir.exists():
        raise FileNotFoundError(f"Raw CSV directory does not exist: {raw_dir}")

    stamp = updated_at or date.today().isoformat()
    all_files: list[Path] = []
    next_idx = 1

    pipelines = (
        ("pmbi_products.csv", "pmbi_generics", build_pmbi_statements),
        ("branded_medicines.csv", "branded_drugs", build_branded_statements),
        ("nppa_ceilings.csv", "nppa_ceilings", build_nppa_statements),
        ("cdsco_banned_fdcs.csv", "cdsco_banned_fdcs", build_cdsco_statements),
    )

    for filename, table_prefix, builder in pipelines:
        csv_path = raw_dir / filename
        if not csv_path.exists():
            continue
        stmts = builder(csv_path, stamp)
        written = write_sql_chunks(
            stmts,
            out_dir=out_dir,
            prefix=table_prefix,
            chunk_size=chunk_size,
            start_index=next_idx,
        )
        all_files.extend(written)
        next_idx += len(written)

    return all_files


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Build chunked Cloudflare D1 SQL files from public CSVs.")
    parser.add_argument("--raw-dir", type=Path, default=Path("etl/raw"))
    parser.add_argument("--out-dir", type=Path, default=Path("etl/out/sql"))
    parser.add_argument("--chunk-size", type=int, default=MAX_STATEMENTS_PER_FILE)
    parser.add_argument("--updated-at", type=str, default="2026-12-13")
    args = parser.parse_args(argv)

    written = run_etl(
        args.raw_dir,
        args.out_dir,
        chunk_size=args.chunk_size,
        updated_at=args.updated_at,
    )
    print(f"Generated {len(written)} SQL chunk file(s) in {args.out_dir}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
