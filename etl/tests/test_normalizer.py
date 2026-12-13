"""Unit tests for the deterministic 5-tuple Python salt normalizer (130+ cases)."""

import pytest

from etl.normalizer import (
    DOSAGE_FORMS,
    NTI_DRUGS,
    RELEASE_TYPES,
    normalize_medicine,
    normalize_strength,
)


SINGLE_SALT_CASES = [
    ("Telmisartan 40 mg Tablet", "telmisartan:40mg|IR|tablet"),
    ("Telmisartan 80 mg Tablets", "telmisartan:80mg|IR|tablet"),
    ("Atorvastatin 10 mg Tablet", "atorvastatin:10mg|IR|tablet"),
    ("Atorvastatin 20 mg Tab", "atorvastatin:20mg|IR|tablet"),
    ("Atorvastatin 40 mg Tablet", "atorvastatin:40mg|IR|tablet"),
    ("Metformin Hydrochloride 500 mg Tablet", "metformin hydrochloride:500mg|IR|tablet"),
    ("Metformin 850 mg Tablet", "metformin:850mg|IR|tablet"),
    ("Metformin 1000 mg Tablet", "metformin:1000mg|IR|tablet"),
    ("Glimepiride 1 mg Tablet", "glimepiride:1mg|IR|tablet"),
    ("Glimepiride 2 mg Tablet", "glimepiride:2mg|IR|tablet"),
    ("Rosuvastatin 10 mg Tablet", "rosuvastatin:10mg|IR|tablet"),
    ("Amlodipine 5 mg Tablet", "amlodipine:5mg|IR|tablet"),
    ("Clopidogrel 75 mg Tablet", "clopidogrel:75mg|IR|tablet"),
    ("Montelukast 10 mg Tablet", "montelukast:10mg|IR|tablet"),
    ("Azithromycin 500 mg Tablet", "azithromycin:500mg|IR|tablet"),
]


@pytest.mark.parametrize("raw,expected", SINGLE_SALT_CASES)
def test_single_salt_normalization(raw: str, expected: str) -> None:
    assert normalize_medicine(raw).exact_match_key == expected


PHARMACOPOEIA_CASES = [
    ("Paracetamol Tablets IP 650 mg", "paracetamol:650mg|IR|tablet"),
    ("Paracetamol I.P. 650 mg Tablet", "paracetamol:650mg|IR|tablet"),
    ("Amoxicillin Capsules BP 500 mg", "amoxicillin:500mg|IR|capsule"),
    ("Amoxicillin B.P. 500 mg Capsule", "amoxicillin:500mg|IR|capsule"),
    ("Atorvastatin Tablets USP 10 mg", "atorvastatin:10mg|IR|tablet"),
    ("Atorvastatin U.S.P. 10 mg Tablet", "atorvastatin:10mg|IR|tablet"),
    ("Omeprazole Ph.Eur 20 mg Capsule", "omeprazole:20mg|IR|capsule"),
    ("Omeprazole Ph. Eur. 20 mg Capsule", "omeprazole:20mg|IR|capsule"),
    ("Telmisartan 40 mg (IP) Tablet", "telmisartan:40mg|IR|tablet"),
    ("Ipratropium 20 mcg Inhaler", "ipratropium:20mcg|IR|inhaler"),
]


@pytest.mark.parametrize("raw,expected", PHARMACOPOEIA_CASES)
def test_pharmacopoeia_suffix_stripping(raw: str, expected: str) -> None:
    assert normalize_medicine(raw).exact_match_key == expected


SYNONYM_CASES = [
    ("Acetaminophen 650 mg Tablet", "paracetamol:650mg|IR|tablet"),
    ("L-Thyroxine 50 mcg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("L Thyroxine 50 mcg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Levo-Thyroxine Tablets IP 50 mcg", "levothyroxine:50mcg|IR|tablet"),
    ("Thyroxine Sodium 50 mcg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Levothyroxine Sodium 50 mcg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Amoxycillin 500 mg Capsule", "amoxicillin:500mg|IR|capsule"),
    ("Amoxycillin Trihydrate 500 mg Capsule", "amoxicillin trihydrate:500mg|IR|capsule"),
    ("Cholecalciferol 60000 IU Sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Colecalciferol 60000 IU Sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Cholecalciferol (Vitamin D3) 60000 IU Sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Vitamin D3 (Cholecalciferol) 60000 IU Sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Mecobalamin 1500 mcg Tablet", "methylcobalamin:1500mcg|IR|tablet"),
    ("Frusemide 40 mg Tablet", "furosemide:40mg|IR|tablet"),
    ("Lignocaine Hydrochloride 2% w/v Injection", "lidocaine hydrochloride:2%w/v|IR|injection"),
    ("Albuterol 2 mg Tablet", "salbutamol:2mg|IR|tablet"),
    ("Glyburide 5 mg Tablet", "glibenclamide:5mg|IR|tablet"),
    ("Ciclosporin 50 mg Capsule", "cyclosporine:50mg|IR|capsule"),
    ("Metformin HCl 500 mg Tablet", "metformin hydrochloride:500mg|IR|tablet"),
]


@pytest.mark.parametrize("raw,expected", SYNONYM_CASES)
def test_who_inn_synonym_mapping(raw: str, expected: str) -> None:
    assert normalize_medicine(raw).exact_match_key == expected


SALT_FORM_RETENTION_PAIRS = [
    ("Metoprolol Succinate 50 mg ER Tablet", "Metoprolol Tartrate 50 mg ER Tablet"),
    ("Diclofenac Sodium 50 mg Tablet", "Diclofenac Potassium 50 mg Tablet"),
    ("Perindopril Erbumine 4 mg Tablet", "Perindopril Arginine 4 mg Tablet"),
    ("Fluticasone Propionate 50 mcg Inhaler", "Fluticasone Furoate 50 mcg Inhaler"),
    ("Amlodipine 5 mg Tablet", "S-Amlodipine 5 mg Tablet"),
    ("Hydroxyzine Hydrochloride 25 mg Tablet", "Hydroxyzine Pamoate 25 mg Tablet"),
    ("Sodium Valproate 500 mg CR Tablet", "Divalproex Sodium 500 mg CR Tablet"),
    ("Sodium Valproate 500 mg Capsule", "Valproic Acid 500 mg Capsule"),
    ("Clopidogrel 75 mg Tablet", "Clopidogrel Bisulfate 75 mg Tablet"),
    ("Losartan 50 mg Tablet", "Losartan Potassium 50 mg Tablet"),
]


@pytest.mark.parametrize("form_a,form_b", SALT_FORM_RETENTION_PAIRS)
def test_salt_form_and_ester_isolation(form_a: str, form_b: str) -> None:
    assert normalize_medicine(form_a).exact_match_key != normalize_medicine(form_b).exact_match_key


def test_salt_form_canonical_equivalences() -> None:
    assert (
        normalize_medicine("Sodium Valproate 500 mg CR Tablet").exact_match_key
        == normalize_medicine("Valproate Sodium 500 mg CR Tablet").exact_match_key
    )
    assert (
        normalize_medicine("Amoxicillin 500 mg + Potassium Clavulanate 125 mg Tablet").exact_match_key
        == normalize_medicine("Amoxycillin 500 mg + Clavulanate Potassium 125 mg Tablet").exact_match_key
    )
    assert (
        normalize_medicine("Clopidogrel Bisulphate 75 mg Tablet").exact_match_key
        == normalize_medicine("Clopidogrel Bisulfate 75 mg Tablet").exact_match_key
    )


ORDER_INVARIANCE_PAIRS = [
    (
        "Telmisartan 40 mg + Amlodipine 5 mg Tablet",
        "Amlodipine 5 mg + Telmisartan 40 mg Tablet",
        "amlodipine:5mg+telmisartan:40mg|IR|tablet",
    ),
    (
        "Telmisartan 40mg / Amlodipine 5mg Tablet",
        "Amlodipine 5mg & Telmisartan 40mg Tablets IP",
        "amlodipine:5mg+telmisartan:40mg|IR|tablet",
    ),
    (
        "Telmisartan 40mg with Amlodipine 5mg Tablet",
        "Amlodipine 5mg and Telmisartan 40mg Tablet",
        "amlodipine:5mg+telmisartan:40mg|IR|tablet",
    ),
    (
        "Telmisartan + Amlodipine 40mg/5mg Tablet",
        "Amlodipine + Telmisartan (5mg + 40mg) Tablet",
        "amlodipine:5mg+telmisartan:40mg|IR|tablet",
    ),
    (
        "Amoxycillin 500 mg + Clavulanic Acid 125 mg Tablet",
        "Clavulanic Acid 125 mg / Amoxicillin 500 mg Tablets IP",
        "amoxicillin:500mg+clavulanic acid:125mg|IR|tablet",
    ),
    (
        "Glimepiride 2 mg + Metformin Hydrochloride 500 mg SR Tablet",
        "Metformin HCl 500 mg + Glimepiride 2 mg Sustained Release Tablet",
        "glimepiride:2mg+metformin hydrochloride:500mg|SR|tablet",
    ),
    (
        "Telmisartan 40 mg + Amlodipine 5 mg + Hydrochlorothiazide 12.5 mg Tablet",
        "Hydrochlorothiazide 12.5 mg + Telmisartan 40 mg + Amlodipine 5 mg Tablet",
        "amlodipine:5mg+hydrochlorothiazide:12.5mg+telmisartan:40mg|IR|tablet",
    ),
    (
        "Glimepiride 2 mg + Metformin 500 mg + Voglibose 0.2 mg Tablet",
        "Voglibose 0.2 mg + Metformin 500 mg + Glimepiride 2 mg Tablet",
        "glimepiride:2mg+metformin:500mg+voglibose:0.2mg|IR|tablet",
    ),
    (
        "Aceclofenac 100 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg Tablet",
        "Serratiopeptidase 15 mg + Acetaminophen 325 mg + Aceclofenac 100 mg Tablet",
        "aceclofenac:100mg+paracetamol:325mg+serratiopeptidase:15mg|IR|tablet",
    ),
    (
        "Budesonide 200 mcg + Formoterol 6 mcg Inhaler",
        "Formoterol 6 mcg + Budesonide 200 mcg Inhaler",
        "budesonide:200mcg+formoterol:6mcg|IR|inhaler",
    ),
    (
        "Ampicillin 1 g / Sulbactam 0.5 g Injection",
        "Sulbactam 500 mg + Ampicillin 1000 mg Injection",
        "ampicillin:1000mg+sulbactam:500mg|IR|injection",
    ),
]


@pytest.mark.parametrize("left,right,expected", ORDER_INVARIANCE_PAIRS)
def test_fdc_order_invariance_and_delimiters(left: str, right: str, expected: str) -> None:
    res_left = normalize_medicine(left)
    res_right = normalize_medicine(right)
    assert res_left.exact_match_key == expected
    assert res_right.exact_match_key == expected
    assert res_left.salt_signature == res_right.salt_signature


STRENGTH_NORMALIZATION_CASES = [
    ("Levothyroxine 50 µg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Levothyroxine 50 μg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Levothyroxine 50 ug Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Levothyroxine 50.00 mcg Tablet", "levothyroxine:50mcg|IR|tablet"),
    ("Paracetamol 0.5 g Tablet", "paracetamol:500mg|IR|tablet"),
    ("Paracetamol .5 gm Tablet", "paracetamol:500mg|IR|tablet"),
    ("Amoxicillin 1 gm Tablet", "amoxicillin:1000mg|IR|tablet"),
    ("Ceftriaxone 1.0 g Injection", "ceftriaxone:1000mg|IR|injection"),
    ("Cefuroxime 0.29 g Tablet", "cefuroxime:290mg|IR|tablet"),
    ("Cholecalciferol 60,000 I.U. Sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Cholecalciferol 1,00,000 IU Injection", "vitamin d3:100000iu|IR|injection"),
    ("Paracetamol 250 mg / 5 ml Syrup", "paracetamol:250mg/5ml|IR|syrup"),
    ("Paracetamol 250 mg per 5 ml Syrup", "paracetamol:250mg/5ml|IR|syrup"),
    ("Amoxicillin 200mg/5ml + Clavulanic Acid 28.5mg/5ml Suspension", "amoxicillin:200mg/5ml+clavulanic acid:28.5mg/5ml|IR|suspension"),
    ("Ondansetron 2 mg / 1 ml Injection", "ondansetron:2mg/ml|IR|injection"),
    ("Ciprofloxacin 0.3 % w/v Eye Drops", "ciprofloxacin:0.3%w/v|IR|eye_drop"),
    ("Hydrocortisone 1 % w / w Cream", "hydrocortisone:1%w/w|IR|cream"),
    ("Mometasone 1 mg/g Cream", "mometasone:1mg/g|IR|cream"),
    ("Lactulose 10 g/15ml Syrup", "lactulose:10g/15ml|IR|syrup"),
]


@pytest.mark.parametrize("raw,expected", STRENGTH_NORMALIZATION_CASES)
def test_strength_normalization(raw: str, expected: str) -> None:
    assert normalize_medicine(raw).exact_match_key == expected


STRENGTH_ISOLATION_PAIRS = [
    ("Telmisartan 40 mg Tablet", "Telmisartan 80 mg Tablet"),
    ("Levothyroxine 500 mcg Tablet", "Levothyroxine 500 mg Tablet"),
    ("Levothyroxine 50 mcg Tablet", "Levothyroxine 75 mcg Tablet"),
    ("Atorvastatin 10 mg Tablet", "Atorvastatin 20 mg Tablet"),
    ("Paracetamol 125 mg/5ml Syrup", "Paracetamol 250 mg/5ml Syrup"),
    ("Ciprofloxacin 0.3% w/v Eye Drops", "Ciprofloxacin 0.5% w/v Eye Drops"),
]


@pytest.mark.parametrize("a,b", STRENGTH_ISOLATION_PAIRS)
def test_strength_isolation(a: str, b: str) -> None:
    assert normalize_medicine(a).exact_match_key != normalize_medicine(b).exact_match_key


def test_standalone_strength_helper() -> None:
    assert normalize_strength("50 µg") == "50mcg"
    assert normalize_strength("0.5 gm", "tablet") == "500mg"
    assert normalize_strength("250 mg / 5 ml", "syrup") == "250mg/5ml"
    assert normalize_strength("1 % w/v", "eye_drop") == "1%w/v"


RELEASE_CASES = [
    ("Metformin 500 mg Tablet", "IR", "metformin:500mg|IR|tablet"),
    ("Metformin 500 mg SR Tablet", "SR", "metformin:500mg|SR|tablet"),
    ("Metformin 500 mg Sustained Release Tablet", "SR", "metformin:500mg|SR|tablet"),
    ("Metformin 500 mg Prolonged-Release Tablet", "SR", "metformin:500mg|SR|tablet"),
    ("Diclofenac 100 mg PR Tablet", "SR", "diclofenac:100mg|SR|tablet"),
    ("Metformin-SR 500 mg Tablet", "SR", "metformin:500mg|SR|tablet"),
    ("Metoprolol Succinate 50 mg ER Tablet", "ER", "metoprolol succinate:50mg|ER|tablet"),
    ("Metoprolol Succinate 50 mg XR Tablet", "ER", "metoprolol succinate:50mg|ER|tablet"),
    ("Metoprolol Succinate 50 mg XL Tablet", "ER", "metoprolol succinate:50mg|ER|tablet"),
    ("Metoprolol Succinate 50 mg Extended-Release Tablet", "ER", "metoprolol succinate:50mg|ER|tablet"),
    ("Carbamazepine 200 mg CR Tablet", "CR", "carbamazepine:200mg|CR|tablet"),
    ("Carbamazepine 200 mg Controlled Release Tablet", "CR", "carbamazepine:200mg|CR|tablet"),
    ("Pantoprazole 40 mg DR Tablet", "DR", "pantoprazole:40mg|DR|tablet"),
    ("Pantoprazole 40 mg EC Tablet", "DR", "pantoprazole:40mg|DR|tablet"),
    ("Pantoprazole 40 mg Gastro-resistant Tablets IP", "DR", "pantoprazole:40mg|DR|tablet"),
    ("Aspirin 75 mg Enteric-Coated Tablet", "DR", "aspirin:75mg|DR|tablet"),
    ("Pantoprazole 40 mg Delayed-Release Capsule", "DR", "pantoprazole:40mg|DR|capsule"),
    ("Cefixime 200 mg DT", "DT", "cefixime:200mg|DT|tablet"),
    ("Cefixime 200 mg Dispersible Tablet", "DT", "cefixime:200mg|DT|tablet"),
    ("Ondansetron 4 mg MD", "DT", "ondansetron:4mg|DT|tablet"),
    ("Ondansetron 4 mg ODT", "DT", "ondansetron:4mg|DT|tablet"),
    ("Ondansetron 4 mg Orally Disintegrating Tablet", "DT", "ondansetron:4mg|DT|tablet"),
]


@pytest.mark.parametrize("raw,rel,expected_key", RELEASE_CASES)
def test_release_type_normalization(raw: str, rel: str, expected_key: str) -> None:
    res = normalize_medicine(raw)
    assert res.release_type == rel
    assert res.exact_match_key == expected_key


def test_all_release_types_strictly_isolated() -> None:
    variants = [
        normalize_medicine("Metformin 500 mg Tablet").exact_match_key,
        normalize_medicine("Metformin 500 mg SR Tablet").exact_match_key,
        normalize_medicine("Metformin 500 mg ER Tablet").exact_match_key,
        normalize_medicine("Metformin 500 mg CR Tablet").exact_match_key,
        normalize_medicine("Metformin 500 mg DR Tablet").exact_match_key,
        normalize_medicine("Metformin 500 mg DT Tablet").exact_match_key,
    ]
    assert len(set(variants)) == len(RELEASE_TYPES)


DOSAGE_FORM_CASES = [
    ("Tab.Paracetamol 650 mg", "tablet", "paracetamol:650mg|IR|tablet"),
    ("Cap.Amoxicillin 500 mg", "capsule", "amoxicillin:500mg|IR|capsule"),
    ("Syp.Paracetamol 250 mg/5ml", "syrup", "paracetamol:250mg/5ml|IR|syrup"),
    ("Amoxicillin 125 mg/5ml Dry Syrup", "suspension", "amoxicillin:125mg/5ml|IR|suspension"),
    ("Cefixime 100 mg/5ml Oral Suspension", "suspension", "cefixime:100mg/5ml|IR|suspension"),
    ("Inj.Ceftriaxone 1 g", "injection", "ceftriaxone:1000mg|IR|injection"),
    ("Ceftriaxone 1 g Powder for Injection", "injection", "ceftriaxone:1000mg|IR|injection"),
    ("Ciprofloxacin 0.3% w/v Eye Drops", "eye_drop", "ciprofloxacin:0.3%w/v|IR|eye_drop"),
    ("Ofloxacin 0.3% w/v Ear Drops", "ear_drop", "ofloxacin:0.3%w/v|IR|ear_drop"),
    ("Clotrimazole 1% w/w Cream", "cream", "clotrimazole:1%w/w|IR|cream"),
    ("Mupirocin 2% w/w Ointment", "ointment", "mupirocin:2%w/w|IR|ointment"),
    ("Diclofenac 1% w/w Gel", "gel", "diclofenac:1%w/w|IR|gel"),
    ("Salbutamol 100 mcg/puff Inhaler", "inhaler", "salbutamol:100mcg/puff|IR|inhaler"),
    ("Cholecalciferol 60000 IU Granules", "powder", "vitamin d3:60000iu|IR|powder"),
    ("Cholecalciferol 60000 IU Sachet", "sachet", "vitamin d3:60000iu|IR|sachet"),
    ("Paracetamol 500 mg", "other", "paracetamol:500mg|IR|other"),
    ("Calamine 8% Lotion", "other", "calamine:8%|IR|other"),
]


@pytest.mark.parametrize("raw,form,expected_key", DOSAGE_FORM_CASES)
def test_dosage_form_normalization(raw: str, form: str, expected_key: str) -> None:
    res = normalize_medicine(raw)
    assert res.dosage_form == form
    assert res.exact_match_key == expected_key


def test_all_dosage_forms_covered_and_isolated() -> None:
    observed_forms = {normalize_medicine(raw).dosage_form for raw, _, _ in DOSAGE_FORM_CASES}
    assert observed_forms == set(DOSAGE_FORMS)
    assert normalize_medicine("Amoxicillin 500 mg Tablet").exact_match_key != normalize_medicine("Amoxicillin 500 mg Capsule").exact_match_key
    assert normalize_medicine("Ciprofloxacin 0.3% Eye Drops").exact_match_key != normalize_medicine("Ciprofloxacin 0.3% Ear Drops").exact_match_key
    assert normalize_medicine("Clotrimazole 1% Cream").exact_match_key != normalize_medicine("Clotrimazole 1% Ointment").exact_match_key
    assert normalize_medicine("Diclofenac 1% Gel").exact_match_key != normalize_medicine("Diclofenac 1% Cream").exact_match_key


def test_explicit_option_overrides() -> None:
    res = normalize_medicine("Telmisartan 40 mg", release_type="ER", dosage_form="tablet")
    assert res.exact_match_key == "telmisartan:40mg|ER|tablet"


NTI_POSITIVE_CASES = [
    ("Levothyroxine 50 mcg Tablet", "levothyroxine"),
    ("Thyroxine Sodium 50 mcg Tablet", "levothyroxine"),
    ("Warfarin Sodium 5 mg Tablet", "warfarin"),
    ("Phenytoin Sodium 100 mg Tablet", "phenytoin"),
    ("Carbamazepine 200 mg Tablet", "carbamazepine"),
    ("Lithium Carbonate 300 mg Tablet", "lithium"),
    ("Digoxin 0.25 mg Tablet", "digoxin"),
    ("Etophylline 77 mg + Theophylline 23 mg Tablet", "theophylline"),
    ("Tacrolimus 1 mg Capsule", "tacrolimus"),
    ("Cyclosporine 50 mg Capsule", "cyclosporine"),
    ("Ciclosporin 50 mg Capsule", "cyclosporine"),
    ("Sodium Valproate 500 mg CR Tablet", "valproate"),
    ("Divalproex Sodium 500 mg ER Tablet", "valproate"),
    ("Valproic Acid 250 mg Capsule", "valproate"),
    ("Amiodarone Hydrochloride 200 mg Tablet", "amiodarone"),
]


@pytest.mark.parametrize("raw,expected_nti", NTI_POSITIVE_CASES)
def test_nti_detection_positive(raw: str, expected_nti: str) -> None:
    res = normalize_medicine(raw)
    assert res.is_nti is True
    assert expected_nti in res.nti_drugs


NTI_NEGATIVE_CASES = [
    "Telmisartan 40 mg Tablet",
    "Oxcarbazepine 300 mg Tablet",
    "Metformin 500 mg SR Tablet",
    "Atorvastatin 10 mg Tablet",
]


@pytest.mark.parametrize("raw", NTI_NEGATIVE_CASES)
def test_nti_detection_negative(raw: str) -> None:
    res = normalize_medicine(raw)
    assert res.is_nti is False
    assert res.nti_drugs == ()


def test_all_eleven_nti_drugs_covered() -> None:
    covered = {nti for _, nti in NTI_POSITIVE_CASES}
    assert covered == set(NTI_DRUGS)
