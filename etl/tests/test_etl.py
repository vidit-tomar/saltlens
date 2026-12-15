"""Tests for D1 schema, seed_sample.sql, build_d1_sql.py, shard_kendras.py, and index query plans."""

from __future__ import annotations

import json
from pathlib import Path
import sqlite3

import pytest

from etl.build_d1_sql import MAX_STATEMENTS_PER_FILE, run_etl
from etl.normalizer import normalize_medicine
from etl.shard_kendras import (
    load_kendras_csv,
    load_pincode_coords,
    shard_records,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_SQL = REPO_ROOT / "db" / "schema.sql"
SEED_SQL = REPO_ROOT / "db" / "seed_sample.sql"
KENDRAS_DIR = REPO_ROOT / "public" / "data" / "kendras"


@pytest.fixture()
def seeded_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.executescript(SCHEMA_SQL.read_text(encoding="utf-8"))
    seed_text = SEED_SQL.read_text(encoding="utf-8")
    conn.executescript(seed_text)
    # Run seed twice to confirm idempotency.
    conn.executescript(seed_text)
    return conn


def test_seed_row_counts_and_required_medicines(seeded_db: sqlite3.Connection) -> None:
    branded_count = seeded_db.execute("SELECT COUNT(*) FROM branded_drugs").fetchone()[0]
    pmbi_count = seeded_db.execute("SELECT COUNT(*) FROM pmbi_generics").fetchone()[0]

    assert branded_count >= 100
    assert pmbi_count >= 40

    required_brands = [
        "Telma 40",
        "Telma 80",
        "Pantocid 40",
        "Glycomet 500",
        "Glycomet 500 SR",
        "Atorva 10",
        "Ecosprin 75",
        "Thyronorm 50mcg",
        "Dolo 650",
    ]
    for brand in required_brands:
        row = seeded_db.execute(
            "SELECT brand_name, exact_match_key, is_nti FROM branded_drugs WHERE brand_name = ?",
            (brand,),
        ).fetchone()
        assert row is not None, f"Missing required brand: {brand}"
        if brand == "Thyronorm 50mcg":
            assert row[2] == 1


def test_seed_exact_match_key_consistency(seeded_db: sqlite3.Connection) -> None:
    telma40_key = seeded_db.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Telma 40'"
    ).fetchone()[0]
    pmbi_300 = seeded_db.execute(
        "SELECT drug_code, generic_name FROM pmbi_generics WHERE exact_match_key = ?",
        (telma40_key,),
    ).fetchone()
    assert pmbi_300 is not None and pmbi_300[0] == "300"

    glycomet_ir = seeded_db.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Glycomet 500'"
    ).fetchone()[0]
    glycomet_sr = seeded_db.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Glycomet 500 SR'"
    ).fetchone()[0]
    assert glycomet_ir != glycomet_sr
    assert seeded_db.execute(
        "SELECT drug_code FROM pmbi_generics WHERE exact_match_key = ?", (glycomet_ir,)
    ).fetchone()[0] == "145"
    assert seeded_db.execute(
        "SELECT drug_code FROM pmbi_generics WHERE exact_match_key = ?", (glycomet_sr,)
    ).fetchone()[0] == "372"

    # Newer SGLT2 inhibitor has no Jan Aushadhi generic match, but cheaper branded alts exist.
    jardiance_key = seeded_db.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Jardiance 10'"
    ).fetchone()[0]
    assert (
        seeded_db.execute(
            "SELECT drug_code FROM pmbi_generics WHERE exact_match_key = ?", (jardiance_key,)
        ).fetchone()
        is None
    )
    cheaper_alts = seeded_db.execute(
        "SELECT brand_name FROM branded_drugs WHERE exact_match_key = ? ORDER BY unit_price_inr ASC",
        (jardiance_key,),
    ).fetchall()
    assert len(cheaper_alts) >= 3
    assert cheaper_alts[0][0] == "Empaglyn 10"


def test_explain_query_plan_uses_indexes_zero_scans(seeded_db: sqlite3.Connection) -> None:
    queries = [
        (
            "idx_brand_prefix",
            "SELECT id, brand_name, exact_match_key FROM branded_drugs "
            "WHERE brand_name_norm >= 'telm' AND brand_name_norm < 'teln' LIMIT 10",
        ),
        (
            "idx_pmbi_exact",
            "SELECT drug_code, generic_name, unit_price_inr FROM pmbi_generics "
            "WHERE exact_match_key = 'telmisartan:40mg|IR|tablet'",
        ),
        (
            "idx_brand_exact",
            "SELECT id, brand_name, unit_price_inr FROM branded_drugs "
            "WHERE exact_match_key = 'telmisartan:40mg|IR|tablet' ORDER BY unit_price_inr ASC LIMIT 5",
        ),
    ]

    for expected_index, sql in queries:
        plan_rows = seeded_db.execute(f"EXPLAIN QUERY PLAN {sql}").fetchall()
        details = " | ".join(str(row[3]) for row in plan_rows)
        assert "SCAN" not in details.upper(), f"Unexpected table scan for {expected_index}: {details}"
        assert expected_index in details, f"Expected index {expected_index} in plan: {details}"
        assert "USE TEMP B-TREE FOR ORDER BY" not in details.upper(), f"Temp sort in plan: {details}"


def test_build_d1_sql_ingests_csvs_and_chunks(tmp_path: Path) -> None:
    raw_dir = tmp_path / "raw"
    out_dir = tmp_path / "sql"
    raw_dir.mkdir()

    (raw_dir / "pmbi_products.csv").write_text(
        "drug_code,generic_name,pack_size,mrp_inr\n"
        "300,Telmisartan Tablets IP 40 mg,10's,12.38\n"
        "396,Levo-Thyroxine Tablets IP 50 mcg,100's,34.00\n"
        "BAD,,10,0\n",
        encoding="utf-8",
    )
    (raw_dir / "indian_medicine_data.csv").write_text(
        "name,manufacturer_name,type,short_composition1,short_composition2,pack_size_label,price(₹),Is_discontinued\n"
        "Telma 40 Tablet,Dr. Reddy's Lab,allopathy,Telmisartan (40mg),,strip of 10 tablets,124.00,FALSE\n"
        "Telma-AM Tablet,Glenmark,allopathy,Telmisartan (40mg),Amlodipine (5mg),strip of 15 tablets,245.00,FALSE\n"
        "Pantocid 40 DR Tablet,Sun Pharma,allopathy,Pantoprazole (40mg),,strip of 15 tablets,165.00,FALSE\n"
        "Old Discontinued Tablet,Old Lab,allopathy,Telmisartan (40mg),,strip of 10 tablets,99.00,TRUE\n",
        encoding="utf-8",
    )

    with pytest.raises(ValueError):
        run_etl(raw_dir, out_dir, chunk_size=MAX_STATEMENTS_PER_FILE + 1)

    files = run_etl(raw_dir, out_dir, chunk_size=2, updated_at="2026-12-13")
    # 2 PMBI + 3 active branded = 5 statements -> batch_01.sql (2), batch_02.sql (2), batch_03.sql (1)
    assert [f.name for f in files] == ["batch_01.sql", "batch_02.sql", "batch_03.sql"]
    for f in files:
        lines = [line for line in f.read_text(encoding="utf-8").splitlines() if line.strip()]
        assert len(lines) <= 2
        assert "BEGIN" not in lines[0]

    # Confirm PMBI generics precede branded inserts inside batch_01.sql
    batch1_lines = files[0].read_text(encoding="utf-8").splitlines()
    assert all("INTO pmbi_generics" in ln for ln in batch1_lines)

    conn = sqlite3.connect(":memory:")
    conn.executescript(SCHEMA_SQL.read_text(encoding="utf-8"))
    for sql_file in files:
        conn.executescript(sql_file.read_text(encoding="utf-8"))

    assert conn.execute("SELECT COUNT(*) FROM pmbi_generics").fetchone()[0] == 2
    assert conn.execute("SELECT COUNT(*) FROM branded_drugs").fetchone()[0] == 3
    telma_am_key = conn.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Telma-AM Tablet'"
    ).fetchone()[0]
    assert telma_am_key == normalize_medicine("Amlodipine 5mg + Telmisartan 40mg Tablet").exact_match_key
    pantocid_key = conn.execute(
        "SELECT exact_match_key FROM branded_drugs WHERE brand_name = 'Pantocid 40 DR Tablet'"
    ).fetchone()[0]
    assert pantocid_key == "pantoprazole:40mg|DR|tablet"


def test_shard_kendras_csv_and_sample_shards(tmp_path: Path) -> None:
    csv_path = tmp_path / "kendras.csv"
    csv_path.write_text(
        "kendra_code,name,address,pin,lat,lng,phone,state\n"
        "PMBJK00457,Kendra A,Connaught Place,110001,28.6256,77.2020,+91-9810000001,Delhi\n"
        "PMBJK00737,Kendra B,Sec 4-7 Chowk,122001,28.4694,77.0125,9810000002,Haryana\n"
        "BAD,Missing Geo,Invalid,110001,0,0,123,Delhi\n",
        encoding="utf-8",
    )
    records = load_kendras_csv(csv_path)
    out_dir = tmp_path / "shards"
    written = shard_records(records, out_dir)
    assert (out_dir / "11.json") in written
    assert (out_dir / "12.json") in written
    assert (out_dir / "centroids.json") in written

    shard_11 = json.loads((out_dir / "11.json").read_text(encoding="utf-8"))
    assert len(shard_11) == 1
    assert shard_11[0]["phone"] == "9810000001"

    # Verify committed sample shards in public/data/kendras/
    for pin2 in ("11", "12"):
        data = json.loads((KENDRAS_DIR / f"{pin2}.json").read_text(encoding="utf-8"))
        assert len(data) >= 3
        for item in data:
            assert set(item.keys()) == {
                "kendra_code",
                "name",
                "address",
                "pin",
                "lat",
                "lng",
                "phone",
                "state",
            }
            assert item["pin"].startswith(pin2)

    centroids = json.loads((KENDRAS_DIR / "centroids.json").read_text(encoding="utf-8"))
    assert set(centroids.keys()) >= {"11", "12"}
    assert centroids["11"]["count"] >= 3
    assert centroids["12"]["count"] >= 3


def test_shard_kendras_pin_extraction_dedup_and_pincode_coords(tmp_path: Path) -> None:
    pins_csv = tmp_path / "pincodes.csv"
    pins_csv.write_text(
        "Pincode,Latitude,Longitude\n"
        "122001,28.4600,77.0200\n"
        "122001,28.4700,77.0400\n"
        "122001,0,0\n"
        "122001,NA,NA\n"
        "122001,77.0300,28.4650\n",
        encoding="utf-8",
    )
    pin_coords = load_pincode_coords(pins_csv)
    assert "122001" in pin_coords
    avg_lat, avg_lng = pin_coords["122001"]
    assert avg_lat == pytest.approx(28.465, abs=0.001)
    assert avg_lng == pytest.approx(77.03, abs=0.001)

    kendras_csv = tmp_path / "raw_kendras.csv"
    kendras_csv.write_text(
        "kendra_code,name,pin_code,address,state_name\n"
        "PMBJK001,Store One,122001,Sector 14 Gurugram,Haryana\n"
        "PMBJK002,Store Two,122001,Sector 14 Gurugram,Haryana\n"
        "pmbjk001,Store One Duplicate,122001,Sector 14 Gurugram,Haryana\n"
        "PMBJK003,Store Address Fallback,null,\"Near Old Court, Gurugram 122001\",Haryana\n"
        "PMBJK004,Invalid Zero Leading,012345,No valid pin in text,Delhi\n",
        encoding="utf-8",
    )
    records = load_kendras_csv(kendras_csv)
    out_dir = tmp_path / "shards"
    shard_records(records, out_dir, is_demo=False, pin_coords=pin_coords)

    shard_12 = json.loads((out_dir / "12.json").read_text(encoding="utf-8"))
    # Strictly deduplicated by kendra_code (not by PIN or coordinates).
    assert [row["kendra_code"] for row in shard_12] == ["PMBJK001", "PMBJK002", "PMBJK003"]
    assert all(row["pin"] == "122001" for row in shard_12)

    coords_set = set()
    for row in shard_12:
        assert abs(row["lat"] - avg_lat) <= 0.00081
        assert abs(row["lng"] - avg_lng) <= 0.00081
        coords_set.add((row["lat"], row["lng"]))
    assert len(coords_set) == 3

    pin_shard_12 = json.loads((out_dir / "pins" / "12.json").read_text(encoding="utf-8"))
    assert pin_shard_12["122001"] == [avg_lat, avg_lng]
