"""Shard PMBI Jan Aushadhi Kendra directory CSV into 2-digit PIN prefix JSON files."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re
from typing import Any, Mapping, Optional, Sequence

PIN_RE = re.compile(r"\b(\d{6})\b")

SAMPLE_KENDRAS: list[dict[str, Any]] = [
    # Delhi (PIN prefix 11)
    {
        "kendra_code": "PMBJK00457",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (RML Hospital)",
        "address": "Shop No-1, Subway Near Gate No-4 of RML Hospital, Baba Kharak Singh Marg, New Delhi",
        "pin": "110001",
        "lat": 28.6256,
        "lng": 77.2020,
        "phone": "18001808080",
        "state": "Delhi",
    },
    {
        "kendra_code": "PMBJK05537",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (LHMC)",
        "address": "Lady Hardinge Medical College & Dr. S.K. Hospital, Connaught Place, New Delhi",
        "pin": "110001",
        "lat": 28.6345,
        "lng": 77.2116,
        "phone": "18001808080",
        "state": "Delhi",
    },
    {
        "kendra_code": "PMBJK17436",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (LHMC Patient Area)",
        "address": "Opposite Patient Waiting Area, Near Water ATM, Lady Hardinge Medical College, New Delhi",
        "pin": "110001",
        "lat": 28.6339,
        "lng": 77.2108,
        "phone": "18001808080",
        "state": "Delhi",
    },
    {
        "kendra_code": "PMBJK00455",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (Shastri Bhawan)",
        "address": "Garage No. 29, Shastri Bhawan, Dr. Rajendra Prasad Road, New Delhi",
        "pin": "110001",
        "lat": 28.6167,
        "lng": 77.2156,
        "phone": "18001808080",
        "state": "Delhi",
    },
    # Gurugram (PIN prefix 12)
    {
        "kendra_code": "PMBJK00737",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (Sec 4-7 Chowk)",
        "address": "Sector 4-7 Chowk, Gurugram, Haryana",
        "pin": "122001",
        "lat": 28.4694,
        "lng": 77.0125,
        "phone": "18001808080",
        "state": "Haryana",
    },
    {
        "kendra_code": "PMBJK09702",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (Vishvakarma Colony)",
        "address": "Shop No. 2, Plot No. 147, Near Govt College, Vishvakarma Colony, Gurugram, Haryana",
        "pin": "122001",
        "lat": 28.4631,
        "lng": 77.0247,
        "phone": "18001808080",
        "state": "Haryana",
    },
    {
        "kendra_code": "PMBJK09917",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (HUDA Market Sec-5)",
        "address": "Booth No. 6, HUDA Market, Urban Estate, Sector-5, Gurugram, Haryana",
        "pin": "122001",
        "lat": 28.4774,
        "lng": 77.0189,
        "phone": "18001808080",
        "state": "Haryana",
    },
    {
        "kendra_code": "PMBJK10298",
        "name": "Pradhan Mantri Bhartiya Jan Aushadhi Kendra (Laxman Vihar)",
        "address": "Shop No. 1659/31, Near Phool Vatika, Laxman Vihar Phase-II, Gurugram, Haryana",
        "pin": "122001",
        "lat": 28.4796,
        "lng": 77.0012,
        "phone": "18001808080",
        "state": "Haryana",
    },
]


def _pick_col(row: Mapping[str, str], candidates: Sequence[str], default: str = "") -> str:
    lowered = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k is not None}
    for key in candidates:
        val = lowered.get(key.lower(), "")
        if val:
            return val
    return default


def _clean_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def _parse_coord(raw: str) -> Optional[float]:
    try:
        val = float(raw.strip())
        return val if val != 0.0 else None
    except ValueError:
        return None


def shard_records(records: Sequence[Mapping[str, Any]], out_dir: Path) -> list[Path]:
    """Group Kendra records by 2-digit PIN prefix and write shards + centroids.json."""
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for rec in records:
        pin_match = PIN_RE.search(str(rec.get("pin", "")))
        if not pin_match:
            continue
        pin = pin_match.group(1)
        lat = _parse_coord(str(rec.get("lat", "")))
        lng = _parse_coord(str(rec.get("lng", "")))
        if lat is None or lng is None:
            continue

        kendra_code = str(rec.get("kendra_code", "")).strip()
        name = str(rec.get("name", "")).strip()
        address = str(rec.get("address", "")).strip()
        state = str(rec.get("state", "")).strip()
        phone = _clean_phone(str(rec.get("phone", "")))
        if not kendra_code or not name:
            continue

        grouped[pin[:2]].append(
            {
                "kendra_code": kendra_code,
                "name": name,
                "address": address,
                "pin": pin,
                "lat": round(lat, 6),
                "lng": round(lng, 6),
                "phone": phone,
                "state": state,
            }
        )

    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    centroids: dict[str, dict[str, Any]] = {}

    for pin2 in sorted(grouped.keys()):
        entries = sorted(grouped[pin2], key=lambda item: (item["pin"], item["kendra_code"]))
        shard_path = out_dir / f"{pin2}.json"
        shard_path.write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
        written.append(shard_path)

        avg_lat = sum(item["lat"] for item in entries) / len(entries)
        avg_lng = sum(item["lng"] for item in entries) / len(entries)
        state_counts = Counter(item["state"] for item in entries if item["state"])
        primary_state = state_counts.most_common(1)[0][0] if state_counts else ""
        centroids[pin2] = {
            "lat": round(avg_lat, 6),
            "lng": round(avg_lng, 6),
            "count": len(entries),
            "state": primary_state,
        }

    centroids_path = out_dir / "centroids.json"
    centroids_path.write_text(json.dumps(centroids, indent=2) + "\n", encoding="utf-8")
    written.append(centroids_path)
    return written


def load_kendras_csv(csv_path: Path) -> list[dict[str, Any]]:
    """Load PMBI Kendra records from a raw CSV directory export."""
    records: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            records.append(
                {
                    "kendra_code": _pick_col(row, ("kendra_code", "kendra code", "store_code", "code")),
                    "name": _pick_col(row, ("name", "kendra_name", "store_name"), "Jan Aushadhi Kendra"),
                    "address": _pick_col(row, ("address", "store_address", "location")),
                    "pin": _pick_col(row, ("pin", "pincode", "pin_code", "pin code")),
                    "lat": _pick_col(row, ("lat", "latitude")),
                    "lng": _pick_col(row, ("lng", "lon", "long", "longitude")),
                    "phone": _pick_col(row, ("phone", "mobile", "contact", "contact_no")),
                    "state": _pick_col(row, ("state", "state_name")),
                }
            )
    return records


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Shard PMBI Kendras into PIN2 JSON shards.")
    parser.add_argument("--input", type=Path, default=Path("etl/raw/pmbi_kendras.csv"))
    parser.add_argument("--out-dir", type=Path, default=Path("public/data/kendras"))
    parser.add_argument("--sample", action="store_true", help="Emit sample Delhi (11) & Gurugram (12) shards")
    args = parser.parse_args(argv)

    if args.sample:
        written = shard_records(SAMPLE_KENDRAS, args.out_dir)
    else:
        if not args.input.exists():
            raise FileNotFoundError(f"Kendra CSV not found: {args.input}")
        records = load_kendras_csv(args.input)
        written = shard_records(records, args.out_dir)

    print(f"Wrote {len(written)} Kendra JSON file(s) to {args.out_dir}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
