"""Deterministic 5-tuple salt normalizer for SaltLens (Python ETL mirror)."""

from __future__ import annotations

from dataclasses import dataclass, asdict
from functools import lru_cache
import json
import re
import sys
from typing import Literal, Optional, Sequence

ReleaseType = Literal["IR", "SR", "ER", "CR", "DR", "DT"]
DosageForm = Literal[
    "tablet",
    "capsule",
    "syrup",
    "suspension",
    "injection",
    "eye_drop",
    "ear_drop",
    "cream",
    "ointment",
    "gel",
    "inhaler",
    "powder",
    "sachet",
    "other",
]

RELEASE_TYPES: tuple[ReleaseType, ...] = ("IR", "SR", "ER", "CR", "DR", "DT")
DOSAGE_FORMS: tuple[DosageForm, ...] = (
    "tablet",
    "capsule",
    "syrup",
    "suspension",
    "injection",
    "eye_drop",
    "ear_drop",
    "cream",
    "ointment",
    "gel",
    "inhaler",
    "powder",
    "sachet",
    "other",
)
SOLID_DOSAGE_FORMS: frozenset[DosageForm] = frozenset(
    {"tablet", "capsule", "powder", "sachet", "injection", "other"}
)

NTI_DRUGS: tuple[str, ...] = (
    "levothyroxine",
    "warfarin",
    "phenytoin",
    "carbamazepine",
    "lithium",
    "digoxin",
    "theophylline",
    "tacrolimus",
    "cyclosporine",
    "valproate",
    "amiodarone",
)

# Phrases ordered longest/most-specific first for deterministic form extraction.
DOSAGE_FORM_RULES: tuple[tuple[DosageForm, tuple[str, ...]], ...] = (
    ("eye_drop", (r"eye\s*drops?", r"eyedrops?", r"ophthalmic\s+drops?", r"ophthalmic\s+solutions?", r"e/d")),
    ("ear_drop", (r"ear\s*drops?", r"eardrops?", r"otic\s+drops?", r"otic\s+solutions?")),
    ("inhaler", (r"nasal\s+sprays?", r"inhalers?", r"rotahaler", r"respules?", r"nebulis?ers?", r"mdi", r"dpi")),
    ("suspension", (r"(?:powder\s+for\s+)?oral\s+suspensions?", r"dry\s+syrups?", r"suspensions?", r"susp\.", r"susp")),
    ("syrup", (r"syrups?", r"syps?\.", r"syps?", r"elixirs?", r"linctus")),
    (
        "tablet",
        (
            r"(?:film[- ]coated|sugar[- ]coated|uncoated|chewable|oral)\s+tablets?",
            r"tablets?",
            r"tabs?\.",
            r"tabs?",
            r"caplets?",
            r"lozenges?",
        ),
    ),
    ("capsule", (r"softgel\s+capsules?", r"softgels?", r"rotacaps?", r"capsules?", r"caps?\.", r"caps?")),
    (
        "injection",
        (
            r"(?:powder\s+for\s+)?injections?",
            r"prefilled\s+syringes?",
            r"iv\s+fluids?",
            r"injectables?",
            r"inj\.",
            r"inj",
            r"ampoules?",
            r"vials?",
            r"infusions?",
            r"pfs",
        ),
    ),
    ("cream", (r"creams?", r"crm")),
    ("ointment", (r"ointments?", r"oint\.", r"oint")),
    ("gel", (r"gels?",)),
    ("powder", (r"powders?", r"granules?", r"pwd")),
    ("sachet", (r"sachets?",)),
    ("other", (r"drops?", r"lotions?", r"solutions?", r"sprays?", r"suppositor(?:y|ies)", r"patch(?:es)?", r"shampoos?")),
)

RELEASE_TYPE_RULES: tuple[tuple[ReleaseType, tuple[str, ...]], ...] = (
    ("DT", (r"orally[- ]disintegrating", r"orodispersible", r"mouth[- ]dissolving", r"dispersible", r"odt", r"dt", r"md")),
    ("DR", (r"gastro[- ]resistant", r"gastroresistant", r"enteric[- ]coated", r"delayed[- ]release", r"dr", r"ec")),
    ("CR", (r"controlled[- ]release", r"cr")),
    ("ER", (r"extended[- ]release", r"er", r"xr", r"xl")),
    ("SR", (r"sustained[- ]release", r"prolonged[- ]release", r"sustained", r"prolonged", r"sr", r"pr")),
)

EXACT_SALT_SYNONYMS: dict[str, str] = {
    "acetaminophen": "paracetamol",
    "l-thyroxine": "levothyroxine",
    "l thyroxine": "levothyroxine",
    "levo-thyroxine": "levothyroxine",
    "levo thyroxine": "levothyroxine",
    "thyroxine": "levothyroxine",
    "thyroxine sodium": "levothyroxine",
    "levothyroxine sodium": "levothyroxine",
    "l-thyroxine sodium": "levothyroxine",
    "levo-thyroxine sodium": "levothyroxine",
    "amoxycillin": "amoxicillin",
    "cholecalciferol": "vitamin d3",
    "colecalciferol": "vitamin d3",
    "mecobalamin": "methylcobalamin",
    "frusemide": "furosemide",
    "lignocaine": "lidocaine",
    "lignocaine hydrochloride": "lidocaine hydrochloride",
    "adrenaline": "epinephrine",
    "noradrenaline": "norepinephrine",
    "albuterol": "salbutamol",
    "albuterol sulfate": "salbutamol sulfate",
    "glyburide": "glibenclamide",
    "ciclosporin": "cyclosporine",
    "cyclosporin": "cyclosporine",
    "valproate sodium": "sodium valproate",
    "clavulanate potassium": "potassium clavulanate",
}

TOKEN_SYNONYMS: dict[str, str] = {
    "hcl": "hydrochloride",
    "vit": "vitamin",
    "sulphate": "sulfate",
    "bisulphate": "bisulfate",
    "amoxycillin": "amoxicillin",
    "lignocaine": "lidocaine",
    "albuterol": "salbutamol",
    "ciclosporin": "cyclosporine",
    "cyclosporin": "cyclosporine",
}

PHARMACOPOEIA_RE = re.compile(
    r"(?:^|(?<=[\s(\[-]))(?:ph\.?\s*eur\.?|i\.p\.|b\.p\.|u\.s\.p\.|ip|bp|usp)(?=$|[\s)\],;:/-])"
)
COMMA_NUMBER_RE = re.compile(r"(\d),(\d)")
PER_UNIT_RE = re.compile(r"\bper\s+(\d+(?:\.\d+)?\s*)?(ml|l|g|gm|puff|actuation|dose|drop)\b")
PERCENT_RATIO_RE = re.compile(r"(\d+(?:\.\d+)?|\.\d+)\s*%\s*(w\s*/\s*v|w\s*/\s*w|v\s*/\s*v)")
CONC_SLASH_RE = re.compile(
    r"(\d+(?:\.\d+)?|\.\d+)\s*(mg|mcg|ug|g|gm|iu|i\.u\.|meq|mmol)\s*/\s*(\d+(?:\.\d+)?\s*)?"
    r"(ml|l|puff|actuation|dose|drop|vial|ampoule|hr|h)\b"
)
TOPICAL_G_SLASH_RE = re.compile(
    r"(\d+(?:\.\d+)?|\.\d+)\s*(mg|mcg|ug|iu|i\.u\.)\s*/\s*(?:1\s*)?(g|gm)\b"
)
FDC_SPLIT_RE = re.compile(r"\s*(?:\+|&|/|\bwith\b|\band\b)\s*")
STRENGTH_EXTRACT_RE = re.compile(
    r"(?:^|(?<=[\s(\[,+-]))"
    r"(\d+(?:\.\d+)?|\.\d+)\s*"
    r"(?:(__PCT_WV__|__PCT_WW__|__PCT_VV__|%)|"
    r"(?:(mg|mcg|ug|micrograms?|gms?|grams?|g|iu|i\.u\.|international\s+units?|meq|mmol)"
    r"(?:__SLASH__(\d+(?:\.\d+)?)?(ml|l|g|gm|puff|actuation|dose|drop|vial|ampoule|hr|h))?))"
    r"(?=$|[\s)\],;:/+-])"
)
PAREN_GROUP_RE = re.compile(r"^(.+?)\(([^()]+)\)(.*)$")


@dataclass(frozen=True)
class NormalizedSalt:
    canonical_salt: str
    strength: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


@dataclass(frozen=True)
class NormalizedMedicine:
    salts: tuple[NormalizedSalt, ...]
    release_type: ReleaseType
    dosage_form: DosageForm
    exact_match_key: str
    salt_signature: str
    is_nti: bool
    nti_drugs: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "salts": [s.to_dict() for s in self.salts],
            "release_type": self.release_type,
            "dosage_form": self.dosage_form,
            "exact_match_key": self.exact_match_key,
            "salt_signature": self.salt_signature,
            "is_nti": self.is_nti,
            "nti_drugs": list(self.nti_drugs),
        }


def _collapse_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _format_decimal_str(raw_num: str) -> str:
    """Normalize decimal number string without scientific notation or trailing zeroes."""
    cleaned = raw_num.strip()
    if "." in cleaned:
        int_part, frac_part = cleaned.split(".", 1)
        int_part = int_part.lstrip("0") or "0"
        frac_part = frac_part.rstrip("0")
        return f"{int_part}.{frac_part}" if frac_part else int_part
    return cleaned.lstrip("0") or "0"


def _scale_by_1000(raw_num: str) -> str:
    """Multiply decimal string by 1000 without IEEE-754 floating-point drift."""
    cleaned = _format_decimal_str(raw_num)
    if "." in cleaned:
        int_part, frac_part = cleaned.split(".", 1)
    else:
        int_part, frac_part = cleaned, ""
    padded = frac_part.ljust(3, "0")
    new_int = (int_part + padded[:3]).lstrip("0") or "0"
    new_frac = padded[3:].rstrip("0")
    return f"{new_int}.{new_frac}" if new_frac else new_int


def preclean_text(raw: str) -> str:
    """Lowercase, normalize unicode micro/dash symbols, strip commas and pharmacopoeia suffixes."""
    text = raw.strip().lower()
    text = text.replace("\u00b5", "u").replace("\u03bc", "u")
    text = text.replace("\u2013", "-").replace("\u2014", "-").replace("\u00d7", "x")
    text = _collapse_ws(text)
    while COMMA_NUMBER_RE.search(text):
        text = COMMA_NUMBER_RE.sub(r"\1\2", text)
    # Run twice so adjacent suffixes like "tablets ip bp" strip completely.
    for _ in range(2):
        text = PHARMACOPOEIA_RE.sub(" ", text)
        text = _collapse_ws(text)
    text = re.sub(r"\(\s*\)", " ", text)
    return _collapse_ws(text)


@lru_cache(maxsize=256)
def _compiled_token_regex(pattern: str) -> re.Pattern[str]:
    # Patterns ending with an escaped period (e.g. "tab\.") can abut the drug name ("tab.paracetamol").
    right_boundary = r"" if pattern.endswith(r"\.") else r"(?=$|[\s)\],;:/-])"
    return re.compile(rf"(?:^|(?<=[\s(\[/-]))(?:{pattern}){right_boundary}")


def _strip_token_pattern(text: str, pattern: str) -> tuple[str, bool]:
    new_text, count = _compiled_token_regex(pattern).subn(" ", text)
    return _collapse_ws(new_text), count > 0


def normalize_dosage_form(raw: Optional[str]) -> Optional[DosageForm]:
    """Map an explicit dosage form label to the canonical DosageForm enum."""
    if not raw or not raw.strip():
        return None
    cleaned = preclean_text(raw)
    if cleaned in DOSAGE_FORMS:
        return cleaned  # type: ignore[return-value]
    for form, patterns in DOSAGE_FORM_RULES:
        for pat in patterns:
            _, matched = _strip_token_pattern(cleaned, pat)
            if matched:
                return form
    return "other"


def _extract_dosage_form(text: str, explicit_form: Optional[str]) -> tuple[str, Optional[DosageForm]]:
    detected: Optional[DosageForm] = None
    working = text
    for form, patterns in DOSAGE_FORM_RULES:
        for pat in patterns:
            working, matched = _strip_token_pattern(working, pat)
            if matched and detected is None:
                detected = form
    override = normalize_dosage_form(explicit_form)
    return working, (override if override is not None else detected)


def normalize_release_type(raw: Optional[str]) -> Optional[ReleaseType]:
    """Map an explicit release label to the canonical ReleaseType enum."""
    if not raw or not raw.strip():
        return None
    cleaned = preclean_text(raw)
    upper = cleaned.upper()
    if upper in RELEASE_TYPES:
        return upper  # type: ignore[return-value]
    for rel, patterns in RELEASE_TYPE_RULES:
        for pat in patterns:
            _, matched = _strip_token_pattern(cleaned, pat)
            if matched:
                return rel
    return "IR"


def _extract_release_type(text: str, explicit_release: Optional[str]) -> tuple[str, ReleaseType, bool]:
    detected: Optional[ReleaseType] = None
    saw_dt_tablet_modifier = False
    working = text
    for rel, patterns in RELEASE_TYPE_RULES:
        for pat in patterns:
            working, matched = _strip_token_pattern(working, pat)
            if matched:
                if detected is None:
                    detected = rel
                if rel == "DT":
                    saw_dt_tablet_modifier = True
    override = normalize_release_type(explicit_release)
    return working, (override if override is not None else (detected or "IR")), saw_dt_tablet_modifier


def _protect_compound_units(text: str) -> str:
    working = PER_UNIT_RE.sub(
        lambda m: f"/{(m.group(1) or '').replace(' ', '')}{m.group(2)}",
        text,
    )

    def _pct_repl(match: re.Match[str]) -> str:
        ratio = re.sub(r"\s+", "", match.group(2))
        token = {"w/v": "__PCT_WV__", "w/w": "__PCT_WW__", "v/v": "__PCT_VV__"}[ratio]
        return f"{match.group(1)}{token}"

    working = PERCENT_RATIO_RE.sub(_pct_repl, working)
    working = CONC_SLASH_RE.sub(
        lambda m: f"{m.group(1)}{m.group(2)}__SLASH__{(m.group(3) or '').strip()}{m.group(4)}",
        working,
    )
    working = TOPICAL_G_SLASH_RE.sub(
        lambda m: f"{m.group(1)}{m.group(2)}__SLASH__{m.group(3)}",
        working,
    )
    return working


def _format_strength_match(match: re.Match[str], dosage_form: DosageForm) -> str:
    num_raw = match.group(1)
    pct_tok = match.group(2)
    unit_raw = match.group(3)
    denom_num_raw = match.group(4)
    denom_unit_raw = match.group(5)

    if pct_tok:
        pct_map = {"__PCT_WV__": "%w/v", "__PCT_WW__": "%w/w", "__PCT_VV__": "%v/v", "%": "%"}
        return f"{_format_decimal_str(num_raw)}{pct_map[pct_tok]}"

    unit = unit_raw.lower()
    if unit in ("ug", "microgram", "micrograms"):
        unit = "mcg"
    elif unit in ("i.u.", "international unit", "international units") or unit.startswith("international"):
        unit = "iu"
    elif unit in ("gm", "gms", "gram", "grams"):
        unit = "g"

    if denom_unit_raw:
        denom_unit = "g" if denom_unit_raw in ("g", "gm") else denom_unit_raw
        denom_num = _format_decimal_str(denom_num_raw) if denom_num_raw else ""
        if denom_num == "1":
            denom_num = ""
        return f"{_format_decimal_str(num_raw)}{unit}/{denom_num}{denom_unit}"

    if unit == "g" and dosage_form in SOLID_DOSAGE_FORMS:
        return f"{_scale_by_1000(num_raw)}mg"

    return f"{_format_decimal_str(num_raw)}{unit}"


def normalize_strength(raw: str, dosage_form: DosageForm = "tablet") -> str:
    """Normalize a standalone strength expression such as '50 mcg' or '0.5 g'."""
    if not raw or not raw.strip():
        return ""
    cleaned = _protect_compound_units(preclean_text(raw))
    match = STRENGTH_EXTRACT_RE.search(cleaned)
    if not match:
        return ""
    return _format_strength_match(match, dosage_form)


def _normalize_single_salt_text(raw_salt: str) -> str:
    text = preclean_text(raw_salt)
    text = re.sub(r"[\[\],;:]+", " ", text)
    text = re.sub(r"[()]+", " ", text)
    text = re.sub(r"\s*-\s*", "-", text)
    # Strip trailing/leading stray hyphens left after form/release stripping.
    text = re.sub(r"(?:^|\s)-+|-+(?=\s|$)", " ", text)
    text = _collapse_ws(text)
    if not text:
        return ""

    if text in EXACT_SALT_SYNONYMS:
        return EXACT_SALT_SYNONYMS[text]

    tokens = [TOKEN_SYNONYMS.get(tok, tok) for tok in text.split(" ") if tok]
    joined = " ".join(tokens)
    return EXACT_SALT_SYNONYMS.get(joined, joined)


def normalize_salt_name(raw_salt: str) -> str:
    """Normalize a salt name to canonical WHO INN while retaining distinct salt forms/esters."""
    working = raw_salt.strip()
    paren_match = PAREN_GROUP_RE.match(working)
    if paren_match:
        outer = _normalize_single_salt_text(f"{paren_match.group(1)} {paren_match.group(3)}")
        inner = _normalize_single_salt_text(paren_match.group(2))
        if outer and inner and outer == inner:
            return outer
    return _normalize_single_salt_text(working)


def check_nti(canonical_salts: Sequence[str]) -> tuple[bool, tuple[str, ...]]:
    """Return (is_nti, sorted_matched_nti_drugs) for a list of canonical salt names."""
    matched: set[str] = set()
    for salt in canonical_salts:
        lower = salt.lower()
        for nti in NTI_DRUGS:
            if re.search(rf"\b{re.escape(nti)}\b", lower):
                matched.add(nti)
        if re.search(r"\b(?:valproic|divalproex)\b", lower):
            matched.add("valproate")
        if re.search(r"\b(?:cyclosporin|ciclosporin)\b", lower):
            matched.add("cyclosporine")
    sorted_matches = tuple(sorted(matched))
    return (len(sorted_matches) > 0, sorted_matches)


def get_salt_signature(salts: Sequence[NormalizedSalt]) -> str:
    """Return '+'-joined sorted unique canonical salt names in deterministic order."""
    names = sorted({s.canonical_salt for s in salts if s.canonical_salt})
    return "+".join(names)


def build_exact_match_key(
    salts: Sequence[NormalizedSalt],
    release_type: ReleaseType,
    dosage_form: DosageForm,
) -> str:
    """Build composite 5-tuple exact match key."""
    sorted_salts = sorted(salts, key=lambda s: (s.canonical_salt, s.strength))
    salt_tokens = [f"{s.canonical_salt}:{s.strength}" if s.strength else s.canonical_salt for s in sorted_salts]
    return f"{'+'.join(salt_tokens)}|{release_type}|{dosage_form}"


def normalize_medicine(
    raw: str,
    *,
    release_type: Optional[str] = None,
    dosage_form: Optional[str] = None,
) -> NormalizedMedicine:
    """Normalize a raw medicine description into the deterministic 5-tuple representation."""
    working = preclean_text(raw)
    working, parsed_form = _extract_dosage_form(working, dosage_form)
    working, final_release, saw_dt = _extract_release_type(working, release_type)

    if parsed_form is not None:
        final_form: DosageForm = parsed_form
    elif saw_dt or final_release == "DT":
        final_form = "tablet"
    else:
        final_form = "other"

    protected = _protect_compound_units(working)
    segments = [seg.strip() for seg in FDC_SPLIT_RE.split(protected) if seg.strip()]

    parsed_segments: list[tuple[str, list[str]]] = []
    for seg in segments:
        matches = list(STRENGTH_EXTRACT_RE.finditer(seg))
        strengths = [_format_strength_match(m, final_form) for m in matches]
        salt_text = STRENGTH_EXTRACT_RE.sub(" ", seg)
        salt_name = normalize_salt_name(salt_text)
        parsed_segments.append((salt_name, strengths))

    # Support both inline ('SaltA 40mg + SaltB 5mg') and grouped ('SaltA + SaltB 40mg/5mg').
    paired: list[NormalizedSalt] = []
    if parsed_segments and all(salt and len(strs) <= 1 for salt, strs in parsed_segments):
        for salt, strs in parsed_segments:
            paired.append(NormalizedSalt(canonical_salt=salt, strength=strs[0] if strs else ""))
    else:
        all_salts = [salt for salt, _ in parsed_segments if salt]
        all_strengths = [st for _, strs in parsed_segments for st in strs]
        if all_salts and len(all_salts) == len(all_strengths):
            paired = [
                NormalizedSalt(canonical_salt=salt, strength=st)
                for salt, st in zip(all_salts, all_strengths)
            ]
        else:
            for salt, strs in parsed_segments:
                if salt:
                    paired.append(NormalizedSalt(canonical_salt=salt, strength=strs[0] if strs else ""))

    sorted_salts = tuple(sorted(paired, key=lambda s: (s.canonical_salt, s.strength)))
    exact_key = build_exact_match_key(sorted_salts, final_release, final_form)
    salt_sig = get_salt_signature(sorted_salts)
    is_nti, nti_drugs = check_nti([s.canonical_salt for s in sorted_salts])

    return NormalizedMedicine(
        salts=sorted_salts,
        release_type=final_release,
        dosage_form=final_form,
        exact_match_key=exact_key,
        salt_signature=salt_sig,
        is_nti=is_nti,
        nti_drugs=nti_drugs,
    )


def _run_batch_cli() -> None:
    payload = json.load(sys.stdin)
    results = []
    for item in payload:
        if isinstance(item, str):
            res = normalize_medicine(item)
        else:
            res = normalize_medicine(
                item["raw"],
                release_type=item.get("releaseType"),
                dosage_form=item.get("dosageForm"),
            )
        results.append(res.to_dict())
    json.dump(results, sys.stdout)


if __name__ == "__main__":
    if "--batch" in sys.argv:
        _run_batch_cli()
