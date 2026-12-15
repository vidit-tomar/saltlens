"""Shard PMBI Jan Aushadhi Kendra directory CSV into 2-digit PIN prefix JSON files."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
from typing import Any, Mapping, Optional, Sequence

PIN_RE = re.compile(r"\b([1-9][0-9]{5})\b")
DEFAULT_PINCODES_CSV = Path("etl/raw/india_pincodes_latlng.csv")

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


PIN2_REGION_CENTROIDS: dict[str, tuple[float, float]] = {
    "11": (28.6139, 77.2090),  # Delhi
    "12": (28.4595, 77.0266),  # South Haryana / Gurugram
    "13": (29.6857, 76.9905),  # North Haryana / Karnal
    "14": (30.9010, 75.8573),  # Central Punjab / Ludhiana
    "15": (30.4021, 74.0277),  # West Punjab / Bathinda
    "16": (30.7333, 76.7794),  # Chandigarh
    "17": (31.1048, 77.1734),  # Himachal Pradesh
    "18": (32.7266, 74.8570),  # Jammu
    "19": (34.0837, 74.7973),  # Kashmir / Ladakh
    "20": (28.4744, 77.5040),  # Noida / Western UP
    "21": (25.4358, 81.8463),  # Prayagraj / UP
    "22": (26.8467, 80.9462),  # Lucknow / Central UP
    "23": (25.3176, 82.9739),  # Varanasi / UP
    "24": (29.3803, 79.4636),  # Bareilly / Uttarakhand
    "25": (28.9845, 77.7064),  # Meerut / UP
    "26": (29.2183, 79.5130),  # Kumaon / UP
    "27": (26.7606, 83.3732),  # Gorakhpur / East UP
    "28": (27.1767, 78.0081),  # Agra / UP
    "30": (26.9124, 75.7873),  # Jaipur / Rajasthan
    "31": (24.5854, 73.7125),  # Udaipur / Rajasthan
    "32": (25.2138, 75.8648),  # Kota / Rajasthan
    "33": (28.0229, 73.3119),  # Bikaner / Sikar
    "34": (26.2389, 73.0243),  # Jodhpur / Rajasthan
    "35": (23.0225, 72.5714),  # Gujarat
    "36": (22.3039, 70.8022),  # Rajkot / Saurashtra
    "37": (23.2420, 69.6669),  # Kutch / Gujarat
    "38": (23.0225, 72.5714),  # Ahmedabad / Gujarat
    "39": (21.1702, 72.8311),  # Surat / South Gujarat
    "40": (19.0760, 72.8777),  # Mumbai / Konkan / Goa
    "41": (18.5204, 73.8567),  # Pune / West Maharashtra
    "42": (19.9975, 73.7898),  # Nashik / North Maharashtra
    "43": (19.8762, 75.3433),  # Marathwada / Maharashtra
    "44": (21.1458, 79.0882),  # Nagpur / Vidarbha
    "45": (22.7196, 75.8577),  # Indore / MP
    "46": (23.2599, 77.4126),  # Bhopal / MP
    "47": (26.2183, 78.1828),  # Gwalior / MP
    "48": (23.1815, 79.9864),  # Jabalpur / MP
    "49": (21.2514, 81.6296),  # Raipur / Chhattisgarh
    "50": (17.3850, 78.4867),  # Hyderabad / Telangana
    "51": (14.6819, 77.6006),  # Rayalaseema / AP
    "52": (16.5062, 80.6480),  # Vijayawada / Guntur / AP
    "53": (17.6868, 83.2185),  # Visakhapatnam / AP
    "54": (15.3173, 75.7139),  # Karnataka
    "56": (12.9716, 77.5946),  # Bengaluru / Karnataka
    "57": (12.2958, 76.6394),  # Mysuru / Mangaluru
    "58": (15.3647, 75.1240),  # Hubballi / North Karnataka
    "59": (15.8497, 74.4977),  # Belagavi / Karnataka
    "60": (13.0827, 80.2707),  # Chennai / Puducherry
    "61": (10.7870, 79.1378),  # Thanjavur / Delta TN
    "62": (9.9252, 78.1198),   # Madurai / South TN
    "63": (11.6643, 78.1460),  # Salem / Vellore TN
    "64": (11.0168, 76.9558),  # Coimbatore / West TN
    "65": (11.1271, 78.6569),  # Tamil Nadu
    "67": (11.2588, 75.7804),  # Kozhikode / North Kerala
    "68": (9.9312, 76.2673),   # Kochi / Ernakulam
    "69": (8.5241, 76.9366),   # Thiruvananthapuram / Kerala
    "70": (22.5726, 88.3639),  # Kolkata / WB
    "71": (23.2324, 87.8615),  # Bardhaman / Howrah / WB
    "72": (22.4257, 87.3199),  # Medinipur / WB
    "73": (26.7271, 88.3953),  # North Bengal / Sikkim
    "74": (23.4041, 88.4926),  # Nadia / 24 Parganas / A&N
    "75": (20.2961, 85.8245),  # Bhubaneswar / Odisha
    "76": (19.3150, 84.7941),  # Berhampur / Odisha
    "77": (21.4669, 83.9812),  # Sambalpur / Odisha
    "78": (26.1445, 91.7362),  # Guwahati / Assam
    "79": (25.5788, 91.8933),  # Shillong / Northeast
    "80": (25.5941, 85.1376),  # Patna / Bihar
    "81": (25.2425, 86.9842),  # Bhagalpur / Bihar
    "82": (23.7957, 86.4304),  # Dhanbad / Jharkhand
    "83": (23.3441, 85.3096),  # Ranchi / Jharkhand
    "84": (26.1197, 85.3910),  # Muzaffarpur / Bihar
    "85": (25.7771, 87.4753),  # Purnia / Bihar
}

PIN1_REGION_CENTROIDS: dict[str, tuple[float, float]] = {
    "1": (28.6139, 77.2090),
    "2": (26.8467, 80.9462),
    "3": (24.5000, 73.5000),
    "4": (19.9000, 75.3000),
    "5": (15.8000, 78.0000),
    "6": (11.5000, 78.0000),
    "7": (22.6000, 88.3000),
    "8": (24.8000, 85.2000),
}


def kendra_micro_offset(kendra_code: str) -> tuple[float, float]:
    """Return a tiny deterministic offset (~0.0008 deg, ~80m) hashed from kendra_code."""
    digest = hashlib.sha256(kendra_code.encode("utf-8")).digest()
    angle = (int.from_bytes(digest[0:2], "big") / 65535.0) * (2.0 * math.pi)
    radius = (0.45 + 0.55 * (int.from_bytes(digest[2:4], "big") / 65535.0)) * 0.0008
    return round(radius * math.sin(angle), 6), round(radius * math.cos(angle), 6)


def approximate_pin_coords(pin: str, kendra_code: str = "") -> tuple[float, float]:
    """Derive deterministic approximate coordinates from regional centroid + store micro-offset."""
    base_lat, base_lng = PIN2_REGION_CENTROIDS.get(
        pin[:2], PIN1_REGION_CENTROIDS.get(pin[:1], (22.5, 78.9))
    )
    pin_digest = hashlib.sha256(pin.encode("utf-8")).digest()
    sub_lat = ((int.from_bytes(pin_digest[0:2], "big") / 65535.0) - 0.5) * 0.24
    sub_lng = ((int.from_bytes(pin_digest[2:4], "big") / 65535.0) - 0.5) * 0.24
    off_lat, off_lng = kendra_micro_offset(kendra_code or pin)
    return round(base_lat + sub_lat + off_lat, 6), round(base_lng + sub_lng + off_lng, 6)


def _is_valid_india_coord(lat: float, lng: float) -> bool:
    return 6.0 <= lat <= 38.0 and 67.0 <= lng <= 98.0


def load_pincode_coords(csv_path: Path) -> dict[str, tuple[float, float]]:
    """Load india_pincodes_latlng.csv and average valid lat/lng per 6-digit Pincode."""
    if not csv_path.exists():
        return {}

    grouped: dict[str, list[tuple[float, float]]] = defaultdict(list)
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            pin_match = PIN_RE.search(_pick_col(row, ("pincode", "pin", "pin_code")))
            if not pin_match:
                continue
            pin = pin_match.group(1)

            lat = _parse_coord(_pick_col(row, ("latitude", "lat")))
            lng = _parse_coord(_pick_col(row, ("longitude", "lng", "lon", "long")))
            if lat is None or lng is None or not math.isfinite(lat) or not math.isfinite(lng):
                continue

            # India's lat [6..38] and lng [67..98] bounds are disjoint, so swapped pairs are unambiguous.
            if _is_valid_india_coord(lng, lat):
                lat, lng = lng, lat
            if not _is_valid_india_coord(lat, lng):
                continue

            grouped[pin].append((lat, lng))

    averaged: dict[str, tuple[float, float]] = {}
    for pin, pts in grouped.items():
        if len(pts) >= 3:
            med_lat = statistics.median(p[0] for p in pts)
            med_lng = statistics.median(p[1] for p in pts)
            filtered = [p for p in pts if abs(p[0] - med_lat) <= 0.5 and abs(p[1] - med_lng) <= 0.5]
            if filtered:
                pts = filtered
        avg_lat = sum(p[0] for p in pts) / len(pts)
        avg_lng = sum(p[1] for p in pts) / len(pts)
        averaged[pin] = (round(avg_lat, 6), round(avg_lng, 6))
    return averaged


def _build_prefix_coord_index(
    pin_coords: Mapping[str, tuple[float, float]],
) -> dict[str, tuple[float, float]]:
    """Build fallback coordinate averages for 5-, 4-, and 3-digit PIN prefixes."""
    buckets: dict[str, list[tuple[float, float]]] = defaultdict(list)
    for pin, coords in pin_coords.items():
        if len(pin) == 6:
            buckets[pin[:5]].append(coords)
            buckets[pin[:4]].append(coords)
            buckets[pin[:3]].append(coords)
    return {
        prefix: (
            round(sum(c[0] for c in pts) / len(pts), 6),
            round(sum(c[1] for c in pts) / len(pts), 6),
        )
        for prefix, pts in buckets.items()
    }


def _extract_kendra_pin(pin_raw: str, address: str) -> Optional[str]:
    """Extract 6-digit Indian PIN from pincode column first, falling back to address."""
    pin_match = PIN_RE.search(pin_raw)
    if pin_match:
        return pin_match.group(1)
    addr_match = PIN_RE.search(address)
    if addr_match:
        return addr_match.group(1)
    return None


def _parse_coord(raw: str) -> Optional[float]:
    try:
        val = float(raw.strip())
        if not math.isfinite(val) or val == 0.0:
            return None
        return val
    except ValueError:
        return None


def shard_records(
    records: Sequence[Mapping[str, Any]],
    out_dir: Path,
    *,
    is_demo: bool = False,
    pin_coords: Optional[Mapping[str, tuple[float, float]]] = None,
) -> list[Path]:
    """Group Kendra records by 2-digit PIN prefix and write shards, centroids, PIN map, and manifest."""
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    seen_codes: set[str] = set()
    prefix_coords = _build_prefix_coord_index(pin_coords) if pin_coords else {}

    for rec in records:
        kendra_code = str(rec.get("kendra_code", "")).strip()
        name = str(rec.get("name", "")).strip()
        address = str(rec.get("address", "")).strip()
        state = str(rec.get("state", "")).strip()
        phone = _clean_phone(str(rec.get("phone", "")))
        if not kendra_code or not name:
            continue

        code_key = kendra_code.upper()
        if code_key in seen_codes:
            continue

        pin = _extract_kendra_pin(str(rec.get("pin", "")).strip(), address)
        if not pin:
            continue

        lat_raw = str(rec.get("lat", "")).strip()
        lng_raw = str(rec.get("lng", "")).strip()
        if lat_raw == "" and lng_raw == "":
            base_coords: Optional[tuple[float, float]] = None
            if pin_coords:
                base_coords = (
                    pin_coords.get(pin)
                    or prefix_coords.get(pin[:5])
                    or prefix_coords.get(pin[:4])
                    or prefix_coords.get(pin[:3])
                )
            if base_coords is not None:
                off_lat, off_lng = kendra_micro_offset(kendra_code)
                lat = round(base_coords[0] + off_lat, 6)
                lng = round(base_coords[1] + off_lng, 6)
            else:
                lat, lng = approximate_pin_coords(pin, kendra_code)
        else:
            lat = _parse_coord(lat_raw)
            lng = _parse_coord(lng_raw)
            if lat is None or lng is None:
                continue

        seen_codes.add(code_key)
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
    total_kendras = 0

    for pin2 in sorted(grouped.keys()):
        entries = sorted(grouped[pin2], key=lambda item: (item["pin"], item["kendra_code"]))
        shard_path = out_dir / f"{pin2}.json"
        shard_path.write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
        written.append(shard_path)

        avg_lat = sum(item["lat"] for item in entries) / len(entries)
        avg_lng = sum(item["lng"] for item in entries) / len(entries)
        state_counts = Counter(item["state"] for item in entries if item["state"])
        primary_state = state_counts.most_common(1)[0][0] if state_counts else ""
        total_kendras += len(entries)
        centroids[pin2] = {
            "lat": round(avg_lat, 6),
            "lng": round(avg_lng, 6),
            "count": len(entries),
            "state": primary_state,
            "isDemo": is_demo,
        }

    centroids_path = out_dir / "centroids.json"
    centroids_path.write_text(json.dumps(centroids, indent=2) + "\n", encoding="utf-8")
    written.append(centroids_path)

    if pin_coords:
        pins_dir = out_dir / "pins"
        pins_dir.mkdir(parents=True, exist_ok=True)
        pin_buckets: dict[str, dict[str, list[float]]] = defaultdict(dict)
        for pin in sorted(pin_coords.keys()):
            lat, lng = pin_coords[pin]
            pin_buckets[pin[:2]][pin] = [round(lat, 6), round(lng, 6)]
        for pin2, mapping in sorted(pin_buckets.items()):
            pin_shard_path = pins_dir / f"{pin2}.json"
            pin_shard_path.write_text(json.dumps(mapping, separators=(",", ":")) + "\n", encoding="utf-8")
            written.append(pin_shard_path)

    manifest_path = out_dir / "manifest.json"
    manifest_payload = {
        "isDemo": is_demo,
        "totalKendras": total_kendras,
        "shardCount": len(centroids),
        "prefixes": sorted(centroids.keys()),
    }
    manifest_path.write_text(json.dumps(manifest_payload, indent=2) + "\n", encoding="utf-8")
    written.append(manifest_path)

    return written


def load_kendras_csv(csv_path: Path) -> list[dict[str, Any]]:
    """Load PMBI Kendra records from a raw CSV directory export."""
    records: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            raw_addr = _pick_col(row, ("address", "store_address", "location"))
            district = _pick_col(row, ("district", "district_name"))
            full_address = (
                f"{raw_addr}, {district}"
                if raw_addr and district and district.lower() not in raw_addr.lower()
                else (raw_addr or district)
            )
            records.append(
                {
                    "kendra_code": _pick_col(row, ("kendra_code", "kendra code", "store_code", "code")),
                    "name": _pick_col(row, ("name", "kendra_name", "store_name"), "Jan Aushadhi Kendra"),
                    "address": full_address,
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
    parser.add_argument("--pincodes", type=Path, default=DEFAULT_PINCODES_CSV)
    parser.add_argument("--out-dir", type=Path, default=Path("public/data/kendras"))
    parser.add_argument("--sample", action="store_true", help="Emit sample demo shards instead of raw CSV")
    args = parser.parse_args(argv)

    if args.sample:
        written = shard_records(SAMPLE_KENDRAS, args.out_dir, is_demo=True)
    else:
        if not args.input.exists():
            raise FileNotFoundError(f"Kendra CSV not found: {args.input}")
        records = load_kendras_csv(args.input)
        pin_coords = load_pincode_coords(args.pincodes)
        written = shard_records(records, args.out_dir, is_demo=False, pin_coords=pin_coords)

    print(f"Wrote {len(written)} Kendra JSON file(s) to {args.out_dir}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
