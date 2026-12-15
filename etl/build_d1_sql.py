"""Offline ETL pipeline converting raw public medicine CSVs into chunked D1 SQL files."""

from __future__ import annotations

from collections import defaultdict
import argparse
import csv
from datetime import date
import json
from pathlib import Path
import re
from typing import Iterable, Mapping, Optional, Sequence

from etl.normalizer import (
    NormalizedMedicine,
    normalize_dosage_form,
    normalize_medicine,
    normalize_release_type,
)
from etl.shard_kendras import load_kendras_csv, shard_records

MAX_STATEMENTS_PER_FILE = 20000
PACK_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)")
NON_DOSAGE_TYPE_VALUES = {"allopathy", "ayurveda", "homeopathy", "unani", "siddha", ""}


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


def _lower_row(row: Mapping[str, str]) -> dict[str, str]:
    return {k.strip().lower(): (v or "").strip() for k, v in row.items() if k is not None}


def _pick_lowered(lowered: Mapping[str, str], candidates: Sequence[str], default: str = "") -> str:
    for key in candidates:
        val = lowered.get(key, "")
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
        return [_lower_row(r) for r in csv.DictReader(handle)]


def _prioritize_branded_rows(rows: Sequence[dict[str, str]]) -> list[dict[str, str]]:
    """
    Interleave active branded rows round-robin across starting letters A-Z so batch_01.sql
    captures top prescribed Indian brands across the whole alphabet instead of only 'A' brands.
    """
    buckets: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in rows:
        if _pick_lowered(row, ("is_discontinued",)).lower() in ("true", "1", "yes"):
            continue
        name = _pick_lowered(row, ("brand_name", "brand name", "name"))
        if not name:
            continue
        first_char = name[:1].upper()
        key = first_char if "A" <= first_char <= "Z" else "#"
        buckets[key].append(row)

    ordered: list[dict[str, str]] = []
    letter_keys = sorted(buckets.keys())
    max_len = max((len(buckets[k]) for k in letter_keys), default=0)
    for idx in range(max_len):
        for key in letter_keys:
            bucket = buckets[key]
            if idx < len(bucket):
                ordered.append(bucket[idx])
    return ordered


def build_pmbi_statements(csv_path: Path, updated_at: str) -> list[str]:
    """Generate INSERT OR REPLACE statements for pmbi_generics from PMBI CSV."""
    statements: list[str] = []
    for row in _read_csv_rows(csv_path):
        drug_code = _pick_lowered(row, ("drug_code", "drug code", "code"))
        generic_name = _pick_lowered(row, ("generic_name", "generic name", "drug_name", "name"))
        mrp = _parse_positive_float(_pick_lowered(row, ("mrp_inr", "mrp (in rs.)", "mrp", "price")))
        if not drug_code or not generic_name or mrp <= 0:
            continue

        raw_pack = _pick_lowered(row, ("pack_size", "unit_size", "unit size", "pack"), "10")
        pack_size, parsed_unit = _parse_pack_info(raw_pack, default_unit="tablets")
        pack_unit = _pick_lowered(row, ("pack_unit", "unit"), parsed_unit)

        explicit_release = _pick_lowered(row, ("release_type",)) or None
        explicit_form = _pick_lowered(row, ("dosage_form",)) or None
        norm = normalize_medicine(
            _pick_lowered(row, ("composition", "salts"), generic_name),
            release_type=explicit_release,
            dosage_form=explicit_form,
        )
        if not norm.salts:
            continue

        unit_price = round(mrp / pack_size, 4)
        row_updated = _pick_lowered(row, ("updated_at",), updated_at)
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
    """Generate prioritized INSERT statements for active rows in indian_medicine_data CSV."""
    statements: list[str] = []
    for row in _prioritize_branded_rows(_read_csv_rows(csv_path)):
        brand_name = _pick_lowered(row, ("brand_name", "brand name", "name"))
        mrp = _parse_positive_float(_pick_lowered(row, ("mrp_inr", "mrp", "price(₹)", "price")))
        if not brand_name or mrp <= 0:
            continue

        comp1 = _pick_lowered(row, ("composition", "salts", "short_composition1"))
        comp2 = _pick_lowered(row, ("short_composition2",))
        raw_salts = f"{comp1} + {comp2}" if (comp1 and comp2) else comp1
        if not raw_salts:
            continue

        pack_raw = _pick_lowered(row, ("pack_size", "pack_size_label", "pack"), "10")
        pack_size, _ = _parse_pack_info(pack_raw, default_unit="tablets")

        raw_type = _pick_lowered(row, ("type",))
        explicit_form = _pick_lowered(row, ("dosage_form",)) or (
            raw_type if raw_type.lower() not in NON_DOSAGE_TYPE_VALUES else ""
        )
        explicit_release = _pick_lowered(row, ("release_type",))

        hint_text = f"{brand_name} {pack_raw}"
        resolved_release = explicit_release or normalize_release_type(brand_name)
        if resolved_release == "IR":
            resolved_release = None
        resolved_form = explicit_form or normalize_dosage_form(hint_text) or "other"

        norm = normalize_medicine(
            raw_salts,
            release_type=resolved_release,
            dosage_form=resolved_form,
        )
        if not norm.salts:
            continue

        manufacturer = _pick_lowered(row, ("manufacturer", "manufacturer_name"), "Unknown")
        source_dataset = _pick_lowered(row, ("source_dataset", "source"), "indian_medicine_data")
        row_updated = _pick_lowered(row, ("updated_at",), updated_at)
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


def write_sql_chunks(
    statements: Iterable[str],
    out_dir: Path,
    prefix: str = "batch",
    chunk_size: int = MAX_STATEMENTS_PER_FILE,
    start_index: int = 1,
) -> list[Path]:
    """Write SQL statements into batch_01.sql, batch_02.sql, etc. capped at <= 20,000 statements."""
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
        target = out_dir / f"{prefix}_{chunk_idx:02d}.sql"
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
    """
    Ingest pmbi_products.csv and indian_medicine_data.csv from raw_dir into batch_01.sql, batch_02.sql, ...

    Places all PMBI generics first so batch_01.sql contains 100% of Jan Aushadhi generics plus
    the first ~17,500 active private brands, spilling remaining brands into batch_02.sql+.
    """
    if not raw_dir.exists():
        raise FileNotFoundError(f"Raw CSV directory does not exist: {raw_dir}")

    stamp = updated_at or date.today().isoformat()
    combined_statements: list[str] = []

    pmbi_csv = raw_dir / "pmbi_products.csv"
    if pmbi_csv.exists():
        combined_statements.extend(build_pmbi_statements(pmbi_csv, stamp))

    branded_csv = raw_dir / "indian_medicine_data.csv"
    if not branded_csv.exists():
        branded_csv = raw_dir / "branded_medicines.csv"
    if branded_csv.exists():
        combined_statements.extend(build_branded_statements(branded_csv, stamp))

    return write_sql_chunks(
        combined_statements,
        out_dir=out_dir,
        prefix="batch",
        chunk_size=chunk_size,
        start_index=1,
    )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build batch_01.sql..batch_NN.sql from pmbi_products, indian_medicine_data, and optional pmbi_kendras CSVs."
    )
    parser.add_argument("--raw-dir", type=Path, default=Path("etl/raw"))
    parser.add_argument("--out-dir", type=Path, default=Path("etl/out"))
    parser.add_argument("--kendras-out-dir", type=Path, default=None)
    parser.add_argument("--chunk-size", type=int, default=MAX_STATEMENTS_PER_FILE)
    parser.add_argument("--updated-at", type=str, default="2026-12-13")
    args = parser.parse_args(argv)

    written = run_etl(
        args.raw_dir,
        args.out_dir,
        chunk_size=args.chunk_size,
        updated_at=args.updated_at,
    )
    print(f"Generated {len(written)} SQL batch file(s) in {args.out_dir}.")

    kendras_csv = args.raw_dir / "pmbi_kendras.csv"
    if args.kendras_out_dir is not None and kendras_csv.exists():
        kendra_files = shard_records(load_kendras_csv(kendras_csv), args.kendras_out_dir)
        print(f"Wrote {len(kendra_files)} Kendra shard file(s) to {args.kendras_out_dir}.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
