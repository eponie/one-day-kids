#!/usr/bin/env python3
"""
Fetch and normalize special & vulnerable childhood circumstances data
for all 237 countries in the Master Country Registry (demographics.json).

Sources (all live official APIs, cached under data/cache/special_*):
  1. UNICEF SDMX REST API (PT, PT_CM, HIV_AIDS, MG, DM):
     - PT_CHLD_RES-CARE: Rate of children in residential care (per 100,000)
     - HVA_PED_LOST / DM_POP_U18: Children 0-17 who lost one or both parents (all causes)
     - HVA_PED_LOST_AIDS / DM_POP_U18: Children 0-17 who lost one or both parents (AIDS)
     - PT_F_20-24_MRD_U15: Women 20-24 married/in union before age 15 (%)
     - PT_F_20-24_MRD_U18: Women 20-24 married/in union before age 18 (%)
     - PT_M_20-24_MRD_U18: Men 20-24 married/in union before age 18 (%)
     - PT_CHLD_DN: Rate of children in detention (per 100,000, total/male/female)
     - MG_RFGS_CNTRY_ASYLM (Y0T17) / DM_POP_U18: Child refugees by country of asylum
     - MG_RFGS_CNTRY_ORIGIN (Y0T17) / DM_POP_U18: Child refugees by country of origin
     - MG_INTERNAL_DISP_PERS (Y0T17, PS, STAT_POP=_T) / DM_POP_U18: Internally displaced children
  2. UNHCR Population API v1 (year=2023, coa_all=true & coo_all=true):
     - Displaced (refugees + asylum_seekers + oip) asylum & origin shares of total_pop_2023
     - IDPs share of total_pop_2023

Strict rule: Missing values remain null (never guessed). All rates normalized to [0.0, 1.0].
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
CACHE_DIR = ROOT_DIR / "cache"
RAW_DIR = ROOT_DIR / "raw"
DEMOGRAPHICS_PATH = RAW_DIR / "demographics.json"
OUTPUT_PATH = RAW_DIR / "special_circumstances.json"

UNICEF_BASE = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data"
UNHCR_COA_URL = "https://api.unhcr.org/population/v1/population/?limit=1000&year=2023&coa_all=true"
UNHCR_COO_URL = "https://api.unhcr.org/population/v1/population/?limit=1000&year=2023&coo_all=true"

CACHE_SPECS = [
    (
        "special_unicef_pt_care_det.csv",
        f"{UNICEF_BASE}/UNICEF,PT,1.0/.PT_CHLD_DN+PT_CHLD_RES-CARE...?format=csv&startPeriod=2015",
    ),
    (
        "special_unicef_pt_cm.csv",
        f"{UNICEF_BASE}/UNICEF,PT_CM,1.0/.PT_F_20-24_MRD_U15+PT_F_20-24_MRD_U18+PT_M_20-24_MRD_U18...?format=csv&startPeriod=2015",
    ),
    (
        "special_unicef_hiv_orphans.csv",
        f"{UNICEF_BASE}/UNICEF,HIV_AIDS,1.0/.HVA_PED_LOST+HVA_PED_LOST_AIDS...?format=csv&startPeriod=2015",
    ),
    (
        "special_unicef_dm_pop_u18.csv",
        f"{UNICEF_BASE}/UNICEF,DM,1.0/.DM_POP_U18...?format=csv&startPeriod=2020",
    ),
    (
        "special_unicef_mg.csv",
        f"{UNICEF_BASE}/UNICEF,MG,1.0/.MG_RFGS_CNTRY_ASYLM+MG_RFGS_CNTRY_ORIGIN+MG_INTERNAL_DISP_PERS...?format=csv&startPeriod=2015",
    ),
    ("special_unhcr_coa_2023.json", UNHCR_COA_URL),
    ("special_unhcr_coo_2023.json", UNHCR_COO_URL),
]

SPOT_CHECK_COUNTRIES = ["IND", "NGA", "ETH", "BGD", "ZAF", "CHN", "USA", "TWN", "UKR", "SYR"]

INDICATOR_FIELDS = [
    "orphan_rate_all_causes",
    "orphan_rate_aids",
    "residential_care_rate",
    "child_marriage_female_u15",
    "child_marriage_female_u18",
    "child_marriage_male_u18",
    "children_in_detention_rate",
    "children_in_detention_rate_male",
    "children_in_detention_rate_female",
    "child_refugees_asylum_rate",
    "child_refugees_origin_rate",
    "child_idp_rate",
    "unhcr_displaced_asylum_share_2023",
    "unhcr_displaced_origin_share_2023",
    "unhcr_idp_share_2023",
    "idmc_conflict_share_2023",
    "idmc_disaster_share_2023",
]


def clamp_rate(value: float) -> float:
    """Clamp a rate to [0.0, 1.0] and round to 8 decimal places."""
    if math.isnan(value) or math.isinf(value):
        raise ValueError(f"Invalid numeric value: {value}")
    return round(max(0.0, min(1.0, value)), 8)


def download_file(url: str, dest: Path, refresh: bool = False) -> None:
    """Download URL to dest if missing or refresh=True."""
    if dest.exists() and not refresh:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "OneDayKids-DataPipeline/2.0"})
    with urllib.request.urlopen(req, timeout=90) as resp:
        dest.write_bytes(resp.read())


def ensure_cache(refresh: bool = False) -> None:
    """Ensure all required UNICEF CSV and UNHCR JSON cache files exist."""
    for filename, url in CACHE_SPECS:
        download_file(url, CACHE_DIR / filename, refresh=refresh)


def load_demographics() -> tuple[list[str], dict[str, float]]:
    """Load sorted 237 ISO3 codes and total_pop_2023 from demographics.json."""
    with DEMOGRAPHICS_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)
    countries = data["countries"]
    iso3_list = sorted(countries.keys())
    total_pop = {
        iso3: float(info["total_pop_2023"])
        for iso3, info in countries.items()
        if info.get("total_pop_2023") is not None
    }
    return iso3_list, total_pop


def pick_year_value(by_year: dict[int, float], max_year: int = 2024) -> tuple[int, float] | None:
    """Prefer 2023, else latest available year <= max_year."""
    valid = {y: v for y, v in by_year.items() if y <= max_year}
    if not valid:
        return None
    if 2023 in valid:
        return 2023, valid[2023]
    best_year = max(valid.keys())
    return best_year, valid[best_year]


def safe_float(val: Any) -> float | None:
    """Parse float from string/number, returning None for empty, '-', or censored strings (e.g. '<500')."""
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    if s in ("", "-", "NA", "null", "None"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def safe_int_zero(val: Any) -> int:
    """Parse UNHCR count field where '-' or None means 0."""
    parsed = safe_float(val)
    return int(parsed) if parsed is not None else 0


def parse_dm_pop_u18(master_iso3: set[str]) -> dict[str, dict[int, float]]:
    """Parse UNICEF DM_POP_U18 (population under 18 in persons) by country and year."""
    path = CACHE_DIR / "special_unicef_dm_pop_u18.csv"
    pop_by_geo: dict[str, dict[int, float]] = defaultdict(dict)
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if row.get("INDICATOR") != "DM_POP_U18":
                continue
            if row.get("SEX") != "_T" or row.get("RESIDENCE") != "_T" or row.get("AGE") != "_T":
                continue
            geo = row.get("REF_AREA", "")
            if geo not in master_iso3:
                continue
            val = safe_float(row.get("OBS_VALUE"))
            yr = safe_float(row.get("TIME_PERIOD"))
            if val is None or yr is None:
                continue
            mult = int(safe_float(row.get("UNIT_MULTIPLIER")) or 0)
            pop_by_geo[geo][int(yr)] = val * (10 ** mult)
    return pop_by_geo


def parse_pt_care_and_detention(
    master_iso3: set[str],
) -> dict[str, dict[str, tuple[int, float]]]:
    """
    Parse PT_CHLD_RES-CARE and PT_CHLD_DN (per 100,000 -> [0, 1]).
    Returns {field_name: {iso3: (year, rate)}}.
    """
    path = CACHE_DIR / "special_unicef_pt_care_det.csv"
    res_age_priority = ["Y0T17", "Y0T18", "Y0T16", "Y6T18", "Y7T17"]
    det_age_priority = ["Y5T17", "JUVENILE_ADOLESCENT"]

    # Collect by (indicator, sex, age, geo, year)
    raw: dict[tuple[str, str], dict[str, dict[str, dict[int, float]]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(dict))
    )
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            ind = row.get("INDICATOR", "")
            if ind not in ("PT_CHLD_RES-CARE", "PT_CHLD_DN"):
                continue
            if row.get("RESIDENCE") != "_T" or row.get("WEALTH_QUINTILE") != "_T":
                continue
            geo = row.get("REF_AREA", "")
            if geo not in master_iso3:
                continue
            val = safe_float(row.get("OBS_VALUE"))
            yr = safe_float(row.get("TIME_PERIOD"))
            if val is None or yr is None or int(yr) > 2024:
                continue
            sex = row.get("SEX", "")
            age = row.get("AGE", "")
            raw[(ind, sex)][geo][age][int(yr)] = val / 100000.0

    out: dict[str, dict[str, tuple[int, float]]] = {
        "residential_care_rate": {},
        "children_in_detention_rate": {},
        "children_in_detention_rate_male": {},
        "children_in_detention_rate_female": {},
    }

    def select_best(
        geo_ages: dict[str, dict[int, float]], priority: list[str]
    ) -> tuple[int, float] | None:
        for age in priority:
            if age in geo_ages:
                picked = pick_year_value(geo_ages[age])
                if picked is not None:
                    return picked[0], clamp_rate(picked[1])
        return None

    for geo, ages in raw[("PT_CHLD_RES-CARE", "_T")].items():
        picked = select_best(ages, res_age_priority)
        if picked:
            out["residential_care_rate"][geo] = picked

    for sex, field in [
        ("_T", "children_in_detention_rate"),
        ("M", "children_in_detention_rate_male"),
        ("F", "children_in_detention_rate_female"),
    ]:
        for geo, ages in raw[("PT_CHLD_DN", sex)].items():
            picked = select_best(ages, det_age_priority)
            if picked:
                out[field][geo] = picked

    return out


def parse_child_marriage(master_iso3: set[str]) -> dict[str, dict[str, tuple[int, float]]]:
    """Parse PT_F_20-24_MRD_U15, PT_F_20-24_MRD_U18, PT_M_20-24_MRD_U18 (% -> [0, 1])."""
    path = CACHE_DIR / "special_unicef_pt_cm.csv"
    ind_to_field = {
        "PT_F_20-24_MRD_U15": "child_marriage_female_u15",
        "PT_F_20-24_MRD_U18": "child_marriage_female_u18",
        "PT_M_20-24_MRD_U18": "child_marriage_male_u18",
    }
    total_dims = (
        "SEX",
        "RESIDENCE",
        "WEALTH_QUINTILE",
        "EDUCATION_LEVEL",
        "SCHOOL_ED_LEVEL",
        "RELIGIOUS_GROUP",
        "ETHNIC_GROUP",
        "PROJ_SCENARIO",
        "CH_MARRIAGE_STATUS",
    )
    by_field_geo: dict[str, dict[str, dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            ind = row.get("INDICATOR", "")
            if ind not in ind_to_field:
                continue
            if any(row.get(dim) != "_T" for dim in total_dims):
                continue
            if row.get("AREA_TYPE") not in ("COUNTRY", "_T", ""):
                continue
            geo = row.get("REF_AREA", "")
            if geo not in master_iso3:
                continue
            val = safe_float(row.get("OBS_VALUE"))
            yr = safe_float(row.get("TIME_PERIOD"))
            if val is None or yr is None:
                continue
            by_field_geo[ind_to_field[ind]][geo][int(yr)] = val / 100.0

    out: dict[str, dict[str, tuple[int, float]]] = {f: {} for f in ind_to_field.values()}
    for field, geos in by_field_geo.items():
        for geo, yrs in geos.items():
            picked = pick_year_value(yrs)
            if picked:
                out[field][geo] = (picked[0], clamp_rate(picked[1]))
    return out


def parse_orphans(
    master_iso3: set[str], pop_u18: dict[str, dict[int, float]]
) -> dict[str, dict[str, tuple[int, float]]]:
    """Parse HVA_PED_LOST and HVA_PED_LOST_AIDS normalized by DM_POP_U18."""
    path = CACHE_DIR / "special_unicef_hiv_orphans.csv"
    ind_to_field = {
        "HVA_PED_LOST": "orphan_rate_all_causes",
        "HVA_PED_LOST_AIDS": "orphan_rate_aids",
    }
    by_field_geo: dict[str, dict[str, dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            ind = row.get("INDICATOR", "")
            if ind not in ind_to_field:
                continue
            if (
                row.get("SEX") != "_T"
                or row.get("AGE") != "_T"
                or row.get("RESIDENCE") != "_T"
                or row.get("WEALTH_QUINTILE") != "_T"
            ):
                continue
            geo = row.get("REF_AREA", "")
            if geo not in master_iso3:
                continue
            val = safe_float(row.get("OBS_VALUE"))
            yr = safe_float(row.get("TIME_PERIOD"))
            if val is None or yr is None:
                continue
            mult = int(safe_float(row.get("UNIT_MULTIPLIER")) or 0)
            by_field_geo[ind_to_field[ind]][geo][int(yr)] = val * (10 ** mult)

    out: dict[str, dict[str, tuple[int, float]]] = {f: {} for f in ind_to_field.values()}
    for field, geos in by_field_geo.items():
        for geo, yrs in geos.items():
            picked = pick_year_value(yrs)
            if not picked:
                continue
            yr, count = picked
            denom_yrs = pop_u18.get(geo, {})
            denom = denom_yrs.get(yr) or denom_yrs.get(2023)
            if not denom or denom <= 0:
                continue
            out[field][geo] = (yr, clamp_rate(count / denom))
    return out


def parse_unicef_mg(
    master_iso3: set[str], pop_u18: dict[str, dict[int, float]]
) -> dict[str, dict[str, tuple[int, float]]]:
    """Parse UNICEF MG (AGE=Y0T17, UNIT_MEASURE=PS, STAT_POP=_T) normalized by DM_POP_U18."""
    path = CACHE_DIR / "special_unicef_mg.csv"
    ind_to_field = {
        "MG_RFGS_CNTRY_ASYLM": "child_refugees_asylum_rate",
        "MG_RFGS_CNTRY_ORIGIN": "child_refugees_origin_rate",
        "MG_INTERNAL_DISP_PERS": "child_idp_rate",
    }
    by_field_geo: dict[str, dict[str, dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            ind = row.get("INDICATOR", "")
            if ind not in ind_to_field:
                continue
            if (
                row.get("AGE") != "Y0T17"
                or row.get("UNIT_MEASURE") != "PS"
                or row.get("STAT_POP") != "_T"
            ):
                continue
            geo = row.get("REF_AREA", "")
            if geo not in master_iso3:
                continue
            val = safe_float(row.get("OBS_VALUE"))
            yr = safe_float(row.get("TIME_PERIOD"))
            if val is None or yr is None:
                continue
            mult = int(safe_float(row.get("UNIT_MULTIPLIER")) or 0)
            by_field_geo[ind_to_field[ind]][geo][int(yr)] = val * (10 ** mult)

    out: dict[str, dict[str, tuple[int, float]]] = {f: {} for f in ind_to_field.values()}
    for field, geos in by_field_geo.items():
        for geo, yrs in geos.items():
            picked = pick_year_value(yrs)
            if not picked:
                continue
            yr, count = picked
            denom_yrs = pop_u18.get(geo, {})
            denom = denom_yrs.get(yr) or denom_yrs.get(2023)
            if not denom or denom <= 0:
                continue
            out[field][geo] = (yr, clamp_rate(count / denom))
    return out


def parse_unhcr_2023(
    master_iso3: set[str], total_pop_2023: dict[str, float]
) -> dict[str, dict[str, tuple[int, float]]]:
    """Parse UNHCR 2023 COA & COO JSONs normalized by total_pop_2023."""
    out: dict[str, dict[str, tuple[int, float]]] = {
        "unhcr_displaced_asylum_share_2023": {},
        "unhcr_displaced_origin_share_2023": {},
        "unhcr_idp_share_2023": {},
    }

    with (CACHE_DIR / "special_unhcr_coa_2023.json").open("r", encoding="utf-8") as f:
        coa_items = json.load(f).get("items", [])
    for item in coa_items:
        geo = item.get("coa_iso")
        if geo not in master_iso3 or geo not in total_pop_2023 or total_pop_2023[geo] <= 0:
            continue
        pop = total_pop_2023[geo]
        displaced = (
            safe_int_zero(item.get("refugees"))
            + safe_int_zero(item.get("asylum_seekers"))
            + safe_int_zero(item.get("oip"))
        )
        out["unhcr_displaced_asylum_share_2023"][geo] = (2023, clamp_rate(displaced / pop))
        idps = safe_int_zero(item.get("idps"))
        out["unhcr_idp_share_2023"][geo] = (2023, clamp_rate(idps / pop))

    with (CACHE_DIR / "special_unhcr_coo_2023.json").open("r", encoding="utf-8") as f:
        coo_items = json.load(f).get("items", [])
    for item in coo_items:
        geo = item.get("coo_iso")
        if geo not in master_iso3 or geo not in total_pop_2023 or total_pop_2023[geo] <= 0:
            continue
        pop = total_pop_2023[geo]
        displaced = (
            safe_int_zero(item.get("refugees"))
            + safe_int_zero(item.get("asylum_seekers"))
            + safe_int_zero(item.get("oip"))
        )
        out["unhcr_displaced_origin_share_2023"][geo] = (2023, clamp_rate(displaced / pop))

    return out


def parse_idmc_2023(
    master_iso3: set[str], total_pop_2023: dict[str, float]
) -> dict[str, dict[str, tuple[int, float]]]:
    """Parse IDMC (via OWID) conflict & disaster internal displacement CSVs (prefer 2023, else latest <= 2023)."""
    out: dict[str, dict[str, tuple[int, float]]] = {
        "idmc_conflict_share_2023": {},
        "idmc_disaster_share_2023": {},
    }
    specs = [
        ("special_idmc_conflict.csv", "conflict_new_displacement_rounded", "idmc_conflict_share_2023"),
        ("special_idmc_disaster.csv", "disaster_new_displacement_rounded", "idmc_disaster_share_2023"),
    ]
    for filename, col, field in specs:
        csv_path = CACHE_DIR / filename
        if not csv_path.exists():
            continue
        best: dict[str, tuple[int, float]] = {}
        with csv_path.open("r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                geo = (r.get("code") or "").strip().upper()
                if geo not in master_iso3 or geo not in total_pop_2023 or total_pop_2023[geo] <= 0:
                    continue
                try:
                    yr = int(r["year"])
                    val = float(r[col]) if r.get(col) else 0.0
                except (ValueError, TypeError):
                    continue
                if yr > 2023:
                    continue
                if geo not in best or yr > best[geo][0]:
                    best[geo] = (yr, clamp_rate(val / total_pop_2023[geo]))
        out[field] = best
    return out


def build_dataset() -> dict[str, Any]:
    """Build the full special_circumstances dataset for all 237 countries."""
    iso3_list, total_pop_2023 = load_demographics()
    master_iso3 = set(iso3_list)

    pop_u18 = parse_dm_pop_u18(master_iso3)
    merged_fields: dict[str, dict[str, tuple[int, float]]] = {}
    merged_fields.update(parse_pt_care_and_detention(master_iso3))
    merged_fields.update(parse_child_marriage(master_iso3))
    merged_fields.update(parse_orphans(master_iso3, pop_u18))
    merged_fields.update(parse_unicef_mg(master_iso3, pop_u18))
    merged_fields.update(parse_unhcr_2023(master_iso3, total_pop_2023))
    merged_fields.update(parse_idmc_2023(master_iso3, total_pop_2023))

    countries: dict[str, Any] = {}
    for iso3 in iso3_list:
        entry: dict[str, Any] = {"source_years": {}}
        for field in INDICATOR_FIELDS:
            rec = merged_fields.get(field, {}).get(iso3)
            if rec is None:
                entry["source_years"][field] = None
                entry[field] = None
            else:
                entry["source_years"][field] = rec[0]
                entry[field] = rec[1]
        countries[iso3] = entry

    provenance = {
        "domain": "special_circumstances",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": [
            {
                "name": "UNICEF SDMX REST API (PT - Child Protection)",
                "url": f"{UNICEF_BASE}/UNICEF,PT,1.0/.PT_CHLD_DN+PT_CHLD_RES-CARE...",
                "indicators": ["PT_CHLD_RES-CARE", "PT_CHLD_DN"],
            },
            {
                "name": "UNICEF SDMX REST API (PT_CM - Child Marriage)",
                "url": f"{UNICEF_BASE}/UNICEF,PT_CM,1.0/.PT_F_20-24_MRD_U15+PT_F_20-24_MRD_U18+PT_M_20-24_MRD_U18...",
                "indicators": ["PT_F_20-24_MRD_U15", "PT_F_20-24_MRD_U18", "PT_M_20-24_MRD_U18"],
            },
            {
                "name": "UNICEF SDMX REST API (HIV_AIDS & DM - Orphans & U18 Pop)",
                "url": f"{UNICEF_BASE}/UNICEF,HIV_AIDS,1.0/.HVA_PED_LOST+HVA_PED_LOST_AIDS...",
                "indicators": ["HVA_PED_LOST", "HVA_PED_LOST_AIDS", "DM_POP_U18"],
            },
            {
                "name": "UNICEF SDMX REST API (MG - Migration & Displacement)",
                "url": f"{UNICEF_BASE}/UNICEF,MG,1.0/.MG_RFGS_CNTRY_ASYLM+MG_RFGS_CNTRY_ORIGIN+MG_INTERNAL_DISP_PERS...",
                "indicators": ["MG_RFGS_CNTRY_ASYLM", "MG_RFGS_CNTRY_ORIGIN", "MG_INTERNAL_DISP_PERS"],
            },
            {
                "name": "UNHCR Population API v1",
                "url": "https://api.unhcr.org/population/v1/population/",
                "params": {"year": 2023, "coa_all": True, "coo_all": True},
            },
        ],
        "indicators": {
            "orphan_rate_all_causes": "UNICEF HIV_AIDS HVA_PED_LOST (children 0-17 who lost one or both parents due to all causes) / DM_POP_U18",
            "orphan_rate_aids": "UNICEF HIV_AIDS HVA_PED_LOST_AIDS (children 0-17 who lost one or both parents due to AIDS) / DM_POP_U18",
            "residential_care_rate": "UNICEF PT PT_CHLD_RES-CARE (rate of children in residential care per 100,000, divided by 100,000)",
            "child_marriage_female_u15": "UNICEF PT_CM PT_F_20-24_MRD_U15 (women aged 20-24 married or in union before age 15, divided by 100)",
            "child_marriage_female_u18": "UNICEF PT_CM PT_F_20-24_MRD_U18 (women aged 20-24 married or in union before age 18, divided by 100)",
            "child_marriage_male_u18": "UNICEF PT_CM PT_M_20-24_MRD_U18 (men aged 20-24 married or in union before age 18, divided by 100)",
            "children_in_detention_rate": "UNICEF PT PT_CHLD_DN (rate of children in detention per 100,000, total, divided by 100,000)",
            "children_in_detention_rate_male": "UNICEF PT PT_CHLD_DN (rate of boys in detention per 100,000, SEX=M, divided by 100,000)",
            "children_in_detention_rate_female": "UNICEF PT PT_CHLD_DN (rate of girls in detention per 100,000, SEX=F, divided by 100,000)",
            "child_refugees_asylum_rate": "UNICEF MG MG_RFGS_CNTRY_ASYLM (AGE=Y0T17, child refugees hosted in country) / DM_POP_U18",
            "child_refugees_origin_rate": "UNICEF MG MG_RFGS_CNTRY_ORIGIN (AGE=Y0T17, child refugees originating from country) / DM_POP_U18",
            "child_idp_rate": "UNICEF MG MG_INTERNAL_DISP_PERS (AGE=Y0T17, UNIT_MEASURE=PS, STAT_POP=_T, internally displaced children) / DM_POP_U18",
            "unhcr_displaced_asylum_share_2023": "UNHCR 2023 COA (refugees + asylum_seekers + oip) / total_pop_2023",
            "unhcr_displaced_origin_share_2023": "UNHCR 2023 COO (refugees + asylum_seekers + oip) / total_pop_2023",
            "unhcr_idp_share_2023": "UNHCR 2023 COA idps / total_pop_2023",
            "idmc_conflict_share_2023": "IDMC (via OWID) conflict new displacements (2023 or latest <= 2023) / total_pop_2023",
            "idmc_disaster_share_2023": "IDMC (via OWID) disaster new displacements (2023 or latest <= 2023) / total_pop_2023",
        },
        "unavailable_indicators": [
            {
                "indicator": "children_living_with_parents_in_prison",
                "reason": "No global country-level official dataset exists via public API. UNODC UN-CTS prison statistics explicitly exclude accompanying children from prisoner counts; data is fragmented across national correctional/child-welfare agencies and NGO estimates.",
            },
            {
                "indicator": "children_not_living_with_biological_parents_survey",
                "reason": "No harmonized global country-level series in UNICEF SDMX API, World Bank WDI, or UN DESA Household Size & Composition (available only in scattered DHS/MICS country reports). Closest official global proxies included: residential_care_rate (PT_CHLD_RES-CARE) and orphan_rate_all_causes (HVA_PED_LOST / DM_POP_U18).",
            },
            {
                "indicator": "child_marriage_male_before_15",
                "reason": "Not published in the UNICEF PT_CM SDMX codelist (only PT_M_20-24_MRD_U18 is published for males).",
            },
        ],
        "notes": "Raw extraction with missing values preserved as null. Prefer 2023, else latest available year <= 2024. All rates normalized to [0.0, 1.0].",
    }

    return {"provenance": provenance, "countries": countries}


def verify_and_report(dataset: dict[str, Any]) -> None:
    """Validate [0, 1] bounds, zero NaNs/negatives, print coverage and spot-checks."""
    countries = dataset["countries"]
    assert len(countries) == 237, f"Expected 237 countries, got {len(countries)}"

    coverage: dict[str, int] = {f: 0 for f in INDICATOR_FIELDS}
    for iso3, row in countries.items():
        for f in INDICATOR_FIELDS:
            val = row[f]
            if val is not None:
                assert isinstance(val, (int, float)) and not math.isnan(val), f"NaN in {iso3}.{f}"
                assert 0.0 <= val <= 1.0, f"Out of [0,1] in {iso3}.{f}: {val}"
                coverage[f] += 1

    print("=== Country Coverage (out of 237) ===")
    for f in INDICATOR_FIELDS:
        print(f"  {f:38s}: {coverage[f]:3d} / 237")

    print("\n=== Spot-Check Summary ===")
    key_fields = [
        "orphan_rate_all_causes",
        "residential_care_rate",
        "child_marriage_female_u15",
        "child_marriage_female_u18",
        "children_in_detention_rate",
        "child_refugees_asylum_rate",
        "child_refugees_origin_rate",
        "child_idp_rate",
        "unhcr_displaced_asylum_share_2023",
        "unhcr_displaced_origin_share_2023",
    ]
    for iso3 in SPOT_CHECK_COUNTRIES:
        row = countries[iso3]
        vals = {f: row[f] for f in key_fields if row[f] is not None}
        print(f"  {iso3}: {vals}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch special & vulnerable childhood circumstances.")
    parser.add_argument("--refresh", action="store_true", help="Re-download all cached API files.")
    args = parser.parse_args()

    ensure_cache(refresh=args.refresh)
    dataset = build_dataset()
    verify_and_report(dataset)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(dataset, f, ensure_ascii=False, indent=2)
    print(f"\nWrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
