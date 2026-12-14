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
    # Noida / UP (PIN prefix 20)
    {
        "kendra_code": "PMBJK20101",
        "name": "Jan Aushadhi Kendra (District Hospital Sector 30, Noida)",
        "address": "District Combined Hospital Campus, Sector 30, Noida, Uttar Pradesh",
        "pin": "201301",
        "lat": 28.5736,
        "lng": 77.3396,
        "phone": "18001808080",
        "state": "Uttar Pradesh",
    },
    {
        "kendra_code": "PMBJK20102",
        "name": "Jan Aushadhi Kendra (Sector 18 Market, Noida)",
        "address": "Shop G-14, Pocket J, Sector 18, Noida, Uttar Pradesh",
        "pin": "201301",
        "lat": 28.5708,
        "lng": 77.3261,
        "phone": "18001808080",
        "state": "Uttar Pradesh",
    },
    {
        "kendra_code": "PMBJK20103",
        "name": "Jan Aushadhi Kendra (Sector 62, Noida)",
        "address": "C-12 Institutional Area, Sector 62, Noida, Uttar Pradesh",
        "pin": "201309",
        "lat": 28.6279,
        "lng": 77.3649,
        "phone": "18001808080",
        "state": "Uttar Pradesh",
    },
    # Jaipur / Rajasthan (PIN prefix 30)
    {
        "kendra_code": "PMBJK30101",
        "name": "Jan Aushadhi Kendra (SMS Hospital Campus, Jaipur)",
        "address": "Sawai Man Singh Hospital Complex, JLN Marg, Jaipur, Rajasthan",
        "pin": "302004",
        "lat": 26.9061,
        "lng": 75.8152,
        "phone": "18001808080",
        "state": "Rajasthan",
    },
    {
        "kendra_code": "PMBJK30102",
        "name": "Jan Aushadhi Kendra (MI Road, Jaipur)",
        "address": "Near Panch Batti, Mirza Ismail Road, Jaipur, Rajasthan",
        "pin": "302001",
        "lat": 26.9154,
        "lng": 75.8056,
        "phone": "18001808080",
        "state": "Rajasthan",
    },
    {
        "kendra_code": "PMBJK30103",
        "name": "Jan Aushadhi Kendra (Malviya Nagar, Jaipur)",
        "address": "Sector 4 Market, Malviya Nagar, Jaipur, Rajasthan",
        "pin": "302017",
        "lat": 26.8549,
        "lng": 75.8243,
        "phone": "18001808080",
        "state": "Rajasthan",
    },
    # Mumbai / Maharashtra (PIN prefix 40)
    {
        "kendra_code": "PMBJK40101",
        "name": "Jan Aushadhi Kendra (JJ Hospital Campus, Mumbai)",
        "address": "Sir J.J. Group of Hospitals, Byculla, Mumbai, Maharashtra",
        "pin": "400008",
        "lat": 18.9633,
        "lng": 72.8339,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    {
        "kendra_code": "PMBJK40102",
        "name": "Jan Aushadhi Kendra (Fort / CSMT Area, Mumbai)",
        "address": "Near St. George Hospital, Fort, Mumbai, Maharashtra",
        "pin": "400001",
        "lat": 18.9388,
        "lng": 72.8371,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    {
        "kendra_code": "PMBJK40103",
        "name": "Jan Aushadhi Kendra (KEM Hospital, Parel, Mumbai)",
        "address": "Acharya Donde Marg, Parel, Mumbai, Maharashtra",
        "pin": "400012",
        "lat": 19.0024,
        "lng": 72.8419,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    # Pune / Maharashtra (PIN prefix 41)
    {
        "kendra_code": "PMBJK41101",
        "name": "Jan Aushadhi Kendra (Sassoon General Hospital, Pune)",
        "address": "Station Road, Near Pune Railway Station, Pune, Maharashtra",
        "pin": "411001",
        "lat": 18.5246,
        "lng": 73.8726,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    {
        "kendra_code": "PMBJK41102",
        "name": "Jan Aushadhi Kendra (Shivajinagar, Pune)",
        "address": "JM Road, Near Sancheti Hospital, Shivajinagar, Pune, Maharashtra",
        "pin": "411005",
        "lat": 18.5292,
        "lng": 73.8529,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    {
        "kendra_code": "PMBJK41103",
        "name": "Jan Aushadhi Kendra (Kothrud, Pune)",
        "address": "Paud Road, Near Karve Statue, Kothrud, Pune, Maharashtra",
        "pin": "411038",
        "lat": 18.5074,
        "lng": 73.8077,
        "phone": "18001808080",
        "state": "Maharashtra",
    },
    # Hyderabad / Telangana (PIN prefix 50)
    {
        "kendra_code": "PMBJK50101",
        "name": "Jan Aushadhi Kendra (Osmania General Hospital, Hyderabad)",
        "address": "Afzalgunj, Hyderabad, Telangana",
        "pin": "500012",
        "lat": 17.3752,
        "lng": 78.4743,
        "phone": "18001808080",
        "state": "Telangana",
    },
    {
        "kendra_code": "PMBJK50102",
        "name": "Jan Aushadhi Kendra (Nampally / Abids, Hyderabad)",
        "address": "Station Road, Nampally, Hyderabad, Telangana",
        "pin": "500001",
        "lat": 17.3908,
        "lng": 78.4691,
        "phone": "18001808080",
        "state": "Telangana",
    },
    {
        "kendra_code": "PMBJK50103",
        "name": "Jan Aushadhi Kendra (NIMS Panjagutta, Hyderabad)",
        "address": "Panjagutta Main Road, Hyderabad, Telangana",
        "pin": "500082",
        "lat": 17.4239,
        "lng": 78.4519,
        "phone": "18001808080",
        "state": "Telangana",
    },
    # Bengaluru / Karnataka (PIN prefix 56)
    {
        "kendra_code": "PMBJK56101",
        "name": "Jan Aushadhi Kendra (Victoria Hospital, Bengaluru)",
        "address": "Fort Road, KR Market, Bengaluru, Karnataka",
        "pin": "560002",
        "lat": 12.9636,
        "lng": 77.5739,
        "phone": "18001808080",
        "state": "Karnataka",
    },
    {
        "kendra_code": "PMBJK56102",
        "name": "Jan Aushadhi Kendra (MG Road / Shivajinagar, Bengaluru)",
        "address": "Bowring & Lady Curzon Hospital Road, Shivajinagar, Bengaluru, Karnataka",
        "pin": "560001",
        "lat": 12.9822,
        "lng": 77.6033,
        "phone": "18001808080",
        "state": "Karnataka",
    },
    {
        "kendra_code": "PMBJK56103",
        "name": "Jan Aushadhi Kendra (Jayanagar General Hospital, Bengaluru)",
        "address": "4th T Block, Jayanagar, Bengaluru, Karnataka",
        "pin": "560041",
        "lat": 12.9279,
        "lng": 77.5931,
        "phone": "18001808080",
        "state": "Karnataka",
    },
    # Chennai / Tamil Nadu (PIN prefix 60)
    {
        "kendra_code": "PMBJK60101",
        "name": "Jan Aushadhi Kendra (Rajiv Gandhi Govt Hospital, Chennai)",
        "address": "Park Town, Near Chennai Central, Chennai, Tamil Nadu",
        "pin": "600003",
        "lat": 13.0815,
        "lng": 80.2764,
        "phone": "18001808080",
        "state": "Tamil Nadu",
    },
    {
        "kendra_code": "PMBJK60102",
        "name": "Jan Aushadhi Kendra (Parrys Corner, Chennai)",
        "address": "NSC Bose Road, George Town, Chennai, Tamil Nadu",
        "pin": "600001",
        "lat": 13.0897,
        "lng": 80.2879,
        "phone": "18001808080",
        "state": "Tamil Nadu",
    },
    {
        "kendra_code": "PMBJK60103",
        "name": "Jan Aushadhi Kendra (Kilpauk Medical College, Chennai)",
        "address": "Poonamallee High Road, Kilpauk, Chennai, Tamil Nadu",
        "pin": "600010",
        "lat": 13.0785,
        "lng": 80.2442,
        "phone": "18001808080",
        "state": "Tamil Nadu",
    },
    # Kolkata / West Bengal (PIN prefix 70)
    {
        "kendra_code": "PMBJK70101",
        "name": "Jan Aushadhi Kendra (Medical College Kolkata)",
        "address": "88 College Street, Bowbazar, Kolkata, West Bengal",
        "pin": "700073",
        "lat": 22.5746,
        "lng": 88.3627,
        "phone": "18001808080",
        "state": "West Bengal",
    },
    {
        "kendra_code": "PMBJK70102",
        "name": "Jan Aushadhi Kendra (BBD Bagh / Esplanade, Kolkata)",
        "address": "RN Mukherjee Road, BBD Bagh, Kolkata, West Bengal",
        "pin": "700001",
        "lat": 22.5707,
        "lng": 88.3489,
        "phone": "18001808080",
        "state": "West Bengal",
    },
    {
        "kendra_code": "PMBJK70103",
        "name": "Jan Aushadhi Kendra (SSKM Hospital, Kolkata)",
        "address": "244 AJC Bose Road, Bhowanipore, Kolkata, West Bengal",
        "pin": "700020",
        "lat": 22.5393,
        "lng": 88.3436,
        "phone": "18001808080",
        "state": "West Bengal",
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
