#!/usr/bin/env python3
"""
Fetch and process Pew Research Center Religious Composition (via OWID Grapher CSV)
and UN DESA Database on Household Size and Composition 2022 (Excel) for One-Day-Kids.

Outputs:
  - data/raw/culture_household.json
"""

from __future__ import annotations

import csv
import datetime as dt
import gzip
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent.parent
CACHE_DIR = BASE_DIR / "data" / "cache"
DEMOGRAPHICS_PATH = BASE_DIR / "data" / "raw" / "demographics.json"
WPP_INDICATORS_FILE = CACHE_DIR / "WPP2024_Demographic_Indicators_Medium.csv.gz"
OUTPUT_PATH = BASE_DIR / "data" / "raw" / "culture_household.json"

PEW_OWID_URL = (
    "https://ourworldindata.org/grapher/"
    "share-of-population-by-religious-affiliation.csv"
    "?v=1&csvType=full&useColumnShortNames=true"
)
UNDESA_HH_URL = (
    "https://www.un.org/development/desa/pd/sites/"
    "www.un.org.development.desa.pd/files/undesa_pd_2022_hh-size-composition.xlsx"
)

PEW_CACHE_FILE = CACHE_DIR / "culture_pew_owid_religions.csv"
UNDESA_CACHE_FILE = CACHE_DIR / "culture_undesa_pd_2022_hh-size-composition.xlsx"

BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

RELIGION_COLUMN_MAP = {
    "christian": "share__religion_christians",
    "muslim": "share__religion_muslims",
    "hindu": "share__religion_hindus",
    "buddhist": "share__religion_buddhists",
    "jewish": "share__religion_jews",
    "unaffiliated": "share__religion_religiously_unaffiliated",
    "other": "share__religion_other_religions",
}

SOURCE_PRIORITY = {
    "IPUMS": 5,
    "DHS": 4,
    "MICS": 3,
    "DYB": 2,
    "LFS": 1,
}

SPOT_CHECK_ISO3 = ["CHN", "IND", "USA", "TWN", "NGA", "BRA", "ETH", "JPN", "DEU"]


def ensure_cached_file(url: str, dest: Path, user_agent: str | None = None) -> None:
    """Download file to cache if not already present."""
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": user_agent} if user_agent else {}
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp, dest.open("wb") as out:
        out.write(resp.read())


def normalize_distribution(raw_weights: dict[str, float], precision: int = 6) -> dict[str, float]:
    """Clamp negatives to 0 and normalize a non-empty distribution to sum to 1.0."""
    clamped = {k: max(0.0, float(v)) for k, v in raw_weights.items()}
    total = sum(clamped.values())
    if total <= 0.0:
        raise ValueError(f"Cannot normalize zero-sum distribution: {raw_weights}")
    normalized = {k: round(v / total, precision) for k, v in clamped.items()}
    # Adjust largest component for any rounding residual so sum == 1.0 exactly
    residual = round(1.0 - sum(normalized.values()), precision)
    if residual != 0.0:
        largest_key = max(normalized, key=lambda k: normalized[k])
        normalized[largest_key] = round(normalized[largest_key] + residual, precision)
    return normalized


def load_master_registry() -> dict[str, dict[str, Any]]:
    """Load the 237-country Master Country Registry from demographics.json."""
    with DEMOGRAPHICS_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)
    return data["countries"]


def load_m49_to_iso3(valid_iso3: set[str]) -> dict[str, str]:
    """Build UN M49 numeric code -> uppercase ISO3 mapping from WPP 2024 indicators."""
    mapping: dict[str, str] = {}
    if not WPP_INDICATORS_FILE.exists():
        return mapping
    with gzip.open(WPP_INDICATORS_FILE, "rt", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            iso3 = (row.get("ISO3_code") or "").strip().upper()
            locid = (row.get("LocID") or "").strip()
            if iso3 in valid_iso3 and locid:
                mapping[locid] = iso3
    return mapping


def parse_pew_religions(valid_iso3: set[str]) -> dict[str, dict[str, Any]]:
    """Parse Pew/OWID religion CSV, selecting the latest year (2020) per ISO3."""
    latest_by_iso3: dict[str, tuple[int, dict[str, str]]] = {}
    with PEW_CACHE_FILE.open("r", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            iso3 = (row.get("code") or "").strip().upper()
            if iso3 not in valid_iso3:
                continue
            try:
                year = int(row["year"])
            except (KeyError, ValueError):
                continue
            prev = latest_by_iso3.get(iso3)
            if prev is None or year > prev[0]:
                latest_by_iso3[iso3] = (year, row)

    results: dict[str, dict[str, Any]] = {}
    for iso3, (year, row) in latest_by_iso3.items():
        raw_shares: dict[str, float] = {}
        valid = True
        for target_key, csv_col in RELIGION_COLUMN_MAP.items():
            val_str = (row.get(csv_col) or "").strip()
            if val_str == "":
                valid = False
                break
            raw_shares[target_key] = float(val_str) / 100.0
        if not valid:
            continue
        results[iso3] = {
            "year": year,
            "religions": normalize_distribution(raw_shares),
        }
    return results


def _col_ref_to_idx(col_ref: str) -> int:
    m = re.match(r"([A-Z]+)", col_ref)
    if not m:
        return 0
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_xlsx_sheet_rows(xlsx_path: Path, sheet_name: str) -> list[list[str]]:
    """Read all rows from a named sheet in an .xlsx file using Python stdlib."""
    ns = {
        "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    }
    with zipfile.ZipFile(xlsx_path) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}

        target_path: str | None = None
        for sheet in wb.findall(".//main:sheet", ns):
            if sheet.attrib.get("name") == sheet_name:
                rid = sheet.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
                target_path = rel_map[rid]
                if not target_path.startswith("xl/"):
                    target_path = "xl/" + target_path
                break
        if target_path is None:
            raise ValueError(f"Sheet {sheet_name!r} not found in {xlsx_path}")

        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("main:si", ns):
                texts = [
                    t.text or ""
                    for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                ]
                shared_strings.append("".join(texts))

        s_root = ET.fromstring(z.read(target_path))
        rows: list[list[str]] = []
        for row in s_root.findall(".//main:sheetData/main:row", ns):
            vals: dict[int, str] = {}
            for c in row.findall("main:c", ns):
                ref = c.attrib.get("r", "")
                t = c.attrib.get("t", "")
                v_el = c.find("main:v", ns)
                is_el = c.find("main:is", ns)
                val: str | None = None
                if v_el is not None and v_el.text is not None:
                    val = shared_strings[int(v_el.text)] if t == "s" else v_el.text
                elif is_el is not None:
                    val = "".join(
                        x.text or ""
                        for x in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                    )
                if val is not None:
                    vals[_col_ref_to_idx(ref)] = val
            if vals:
                max_c = max(vals.keys())
                rows.append([vals.get(i, "") for i in range(max_c + 1)])
        return rows


def parse_excel_year(val: str) -> int | None:
    """Parse either an Excel serial date or dd/mm/yyyy string into an integer year."""
    s = val.strip()
    if re.fullmatch(r"\d+(\.\d+)?", s):
        date_val = dt.datetime(1899, 12, 30) + dt.timedelta(days=float(s))
        return date_val.year
    m = re.search(r"(\d{4})$", s)
    return int(m.group(1)) if m else None


def try_float(val: str | None) -> float | None:
    if val is None:
        return None
    s = val.strip()
    if s in ("", "..", "v"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_undesa_household(
    valid_iso3: set[str],
    m49_to_iso3: dict[str, str],
    registry: dict[str, dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """
    Parse UN DESA 2022 Household Size & Composition Excel sheet.

    Selects the latest valid survey/census year independently for:
      1. avg_household_size
      2. household_structure (nuclear, extended, single_parent, other)
    """
    rows = read_xlsx_sheet_rows(UNDESA_CACHE_FILE, "HH size and composition 2022")
    # Row index 3 (Excel row 5) holds column headers; data starts at index 4 (Excel row 6).
    headers = rows[3]
    col_idx = {h: i for i, h in enumerate(headers)}

    name_to_iso3 = {
        info["name_en"].strip().lower(): iso3 for iso3, info in registry.items()
    }

    def get_col(row: list[str], name: str) -> float | None:
        i = col_idx[name]
        return try_float(row[i]) if i < len(row) else None

    avg_best: dict[str, tuple[tuple[int, int], float, str]] = {}
    struct_best: dict[str, tuple[tuple[int, int, int], dict[str, float], str, str]] = {}

    for row in rows[4:]:
        if len(row) < 5:
            continue
        country_name = row[col_idx["Country or area"]].strip()
        m49_code = row[col_idx["ISO Code"]].strip()
        src_cat = row[col_idx["Data source category"]].strip()
        year = parse_excel_year(row[col_idx["Reference date (dd/mm/yyyy)"]])
        if year is None:
            continue

        iso3 = m49_to_iso3.get(m49_code) or name_to_iso3.get(country_name.lower())
        if not iso3 or iso3 not in valid_iso3:
            continue

        src_prio = SOURCE_PRIORITY.get(src_cat, 0)

        # 1. Average household size
        avg_size = get_col(row, "Average household size (number of members)")
        if avg_size is not None and avg_size > 0:
            score = (year, src_prio)
            if iso3 not in avg_best or score > avg_best[iso3][0]:
                avg_best[iso3] = (score, round(avg_size, 4), src_cat)

        # 2. Household structure (Basic household types)
        one_person = get_col(row, "One-person")
        couple_only = get_col(row, "Couple only")
        couple_children = get_col(row, "Couple with children")
        single_parent = get_col(row, "Single parent with children")
        extended = get_col(row, "Extended family")
        non_relatives = get_col(row, "Non-relatives")
        unknown = get_col(row, "Unknown")

        if (
            one_person is not None
            and couple_only is not None
            and couple_children is not None
            and single_parent is not None
        ):
            if extended is not None:
                other_val = (
                    one_person
                    + (non_relatives if non_relatives is not None else 0.0)
                    + (unknown if unknown is not None else 0.0)
                )
                raw_struct = {
                    "nuclear": couple_only + couple_children,
                    "extended": extended,
                    "single_parent": single_parent,
                    "other": other_val,
                }
                has_full = 1
                detail = "full_microdata"
            else:
                # Tabulations (DYB) or partial IPUMS (e.g., CHN 2000) omit Extended family;
                # remainder is absorbed into Unknown / unallocated -> other.
                if unknown is not None:
                    remainder = unknown
                else:
                    remainder = max(
                        0.0, 100.0 - (one_person + couple_only + couple_children + single_parent)
                    )
                raw_struct = {
                    "nuclear": couple_only + couple_children,
                    "extended": 0.0,
                    "single_parent": single_parent,
                    "other": one_person + remainder,
                }
                has_full = 0
                detail = "partial_no_extended_disaggregation"

            score_s = (year, has_full, src_prio)
            if iso3 not in struct_best or score_s > struct_best[iso3][0]:
                struct_best[iso3] = (
                    score_s,
                    normalize_distribution(raw_struct),
                    src_cat,
                    detail,
                )

    results: dict[str, dict[str, Any]] = {}
    for iso3 in valid_iso3:
        avg_entry = avg_best.get(iso3)
        struct_entry = struct_best.get(iso3)
        if avg_entry is None and struct_entry is None:
            continue
        results[iso3] = {
            "avg_household_size": avg_entry[1] if avg_entry else None,
            "avg_household_size_year": avg_entry[0][0] if avg_entry else None,
            "avg_household_size_source": avg_entry[2] if avg_entry else None,
            "household_structure": struct_entry[1] if struct_entry else None,
            "household_structure_year": struct_entry[0][0] if struct_entry else None,
            "household_structure_source": struct_entry[2] if struct_entry else None,
            "household_structure_detail": struct_entry[3] if struct_entry else None,
        }
    return results


def validate_output(output: dict[str, Any]) -> None:
    """Run strict QA sanity checks on generated culture_household.json."""
    countries = output["countries"]
    rel_cov = 0
    hh_size_cov = 0
    hh_struct_cov = 0
    hh_full_cov = 0

    for iso3, rec in countries.items():
        if rec["religions"] is not None:
            rel_cov += 1
            s = sum(rec["religions"].values())
            assert abs(s - 1.0) <= 0.001, f"{iso3} religions sum={s}"
            assert all(v >= 0.0 for v in rec["religions"].values()), f"{iso3} negative religion"

        if rec["avg_household_size"] is not None:
            hh_size_cov += 1
            assert rec["avg_household_size"] > 0.0, f"{iso3} non-positive avg_household_size"

        if rec["household_structure"] is not None:
            hh_struct_cov += 1
            if rec.get("household_structure_detail") == "full_microdata":
                hh_full_cov += 1
            s = sum(rec["household_structure"].values())
            assert abs(s - 1.0) <= 0.001, f"{iso3} household_structure sum={s}"
            assert all(v >= 0.0 for v in rec["household_structure"].values()), (
                f"{iso3} negative household_structure"
            )

    ind_rel = countries["IND"]["religions"]
    assert 0.75 <= ind_rel["hindu"] <= 0.85, f"Unexpected IND hindu share: {ind_rel['hindu']}"
    assert 0.12 <= ind_rel["muslim"] <= 0.18, f"Unexpected IND muslim share: {ind_rel['muslim']}"

    print(f"Total countries in registry: {len(countries)}")
    print(f"Religion coverage:            {rel_cov} / {len(countries)}")
    print(f"Avg household size coverage:  {hh_size_cov} / {len(countries)}")
    print(
        f"Household structure coverage: {hh_struct_cov} / {len(countries)} "
        f"(full_microdata: {hh_full_cov}, partial_no_extended: {hh_struct_cov - hh_full_cov})"
    )
    print("\nSpot checks:")
    for iso3 in SPOT_CHECK_ISO3:
        rec = countries[iso3]
        print(f"  {iso3}: avg_hh={rec['avg_household_size']} ({rec['source_years']['avg_household_size']}), "
              f"hh_struct={rec['household_structure']} ({rec['source_years']['household_structure']}, {rec['household_structure_detail']})")
        print(f"       religions={rec['religions']} ({rec['source_years']['religions']})")


def main() -> None:
    ensure_cached_file(PEW_OWID_URL, PEW_CACHE_FILE)
    ensure_cached_file(UNDESA_HH_URL, UNDESA_CACHE_FILE, user_agent=BROWSER_USER_AGENT)

    registry = load_master_registry()
    valid_iso3 = set(registry.keys())
    m49_to_iso3 = load_m49_to_iso3(valid_iso3)

    pew_data = parse_pew_religions(valid_iso3)
    hh_data = parse_undesa_household(valid_iso3, m49_to_iso3, registry)

    countries_out: dict[str, Any] = {}
    for iso3 in sorted(valid_iso3):
        rel = pew_data.get(iso3)
        hh = hh_data.get(iso3, {})
        countries_out[iso3] = {
            "source_years": {
                "religions": rel["year"] if rel else None,
                "avg_household_size": hh.get("avg_household_size_year"),
                "household_structure": hh.get("household_structure_year"),
            },
            "religions": rel["religions"] if rel else None,
            "avg_household_size": hh.get("avg_household_size"),
            "household_structure": hh.get("household_structure"),
            "household_structure_source": hh.get("household_structure_source"),
            "household_structure_detail": hh.get("household_structure_detail"),
        }

    output = {
        "provenance": {
            "domain": "culture_household",
            "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "country_count": len(countries_out),
            "sources": [
                {
                    "name": "Pew Research Center Religious Composition (via OWID Grapher CSV)",
                    "url": PEW_OWID_URL,
                    "column_mapping": RELIGION_COLUMN_MAP,
                    "notes": "Latest year (2020) per ISO3; percentages divided by 100 and normalized to 1.0.",
                },
                {
                    "name": "UN DESA Database on Household Size and Composition 2022",
                    "url": UNDESA_HH_URL,
                    "sheet": "HH size and composition 2022",
                    "column_mapping": {
                        "avg_household_size": "Average household size (number of members)",
                        "household_structure.nuclear": "Couple only + Couple with children",
                        "household_structure.extended": "Extended family (0.0 if unreported in DYB/partial tabulations)",
                        "household_structure.single_parent": "Single parent with children",
                        "household_structure.other": "One-person + Non-relatives + Unknown (or unallocated remainder in partial tabulations)",
                    },
                    "notes": (
                        "Matched via UN M49 numeric code (ISO Code) against WPP 2024 LocID. "
                        "Latest available survey/census year selected independently for avg_household_size and household_structure."
                    ),
                },
            ],
            "notes": "Raw extraction keyed by uppercase ISO3 from demographics.json; missing values retained as null without sub-region imputation.",
        },
        "countries": countries_out,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)
        f.write("\n")

    validate_output(output)


if __name__ == "__main__":
    main()
