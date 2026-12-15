#!/usr/bin/env python3
"""
Fetch and normalize child outcomes data (school attendance, child labor, heavy chores)
for all 237 countries in the Master Country Registry (demographics.json).

Sources:
  1. UNESCO UIS Public API (SDG 4.1.4 Out-of-school rates, 2018-2024):
     - Primary (maps to 8_to_11): ROFST.1.M.CP, ROFST.1.F.CP, ROFST.1.CP
     - Lower Secondary (maps to 12): ROFST.2.M.CP, ROFST.2.F.CP, ROFST.2.CP
     - school_attendance = clamp(1 - out_of_school_rate / 100, 0, 1)
     - Prefer 2023, else latest available year <= 2024.
  2. UNICEF SDMX REST API (PT dataflow, >= 2015):
     - PT_CHLD_5-17_LBR_ECON (economic child labor)
     - PT_CHLD_5-17_LBR_ECON-HC (economic + household chores combined; stored in raw_sources)
     - PT_ADLS_10-14_LBR_HC (adolescents 10-14 household chores)
     - Filtered to RESIDENCE == '_T', WEALTH_QUINTILE == '_T', SEX in {'M', 'F', '_T'}
     - Latest available year per country/sex; OBS_VALUE / 100 -> [0, 1].

Strict rule: Missing values remain null (never guessed as 0).
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
CACHE_DIR = ROOT_DIR / "cache"
RAW_DIR = ROOT_DIR / "raw"
DEMOGRAPHICS_PATH = RAW_DIR / "demographics.json"
OUTPUT_PATH = RAW_DIR / "child_outcomes.json"

UIS_BASE_URL = "https://api.uis.unesco.org/api/public/data/indicators"
UIS_INDICATORS = [
    "ROFST.1.M.CP",
    "ROFST.1.F.CP",
    "ROFST.1.CP",
    "ROFST.2.M.CP",
    "ROFST.2.F.CP",
    "ROFST.2.CP",
]

UNICEF_BASE_URL = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data/UNICEF,PT,1.0"
UNICEF_INDICATORS = [
    "PT_CHLD_5-17_LBR_ECON",
    "PT_CHLD_5-17_LBR_ECON-HC",
    "PT_ADLS_10-14_LBR_HC",
]

SPOT_CHECK_COUNTRIES = ["CHN", "IND", "USA", "TWN", "NGA", "BGD", "ETH", "BRA", "JPN"]


def clamp_prob(value: float) -> float:
    """Clamp a probability to [0.0, 1.0] and round to 6 decimal places."""
    return round(max(0.0, min(1.0, value)), 6)


def format_age_code(age_code: str) -> str:
    """Convert SDMX age code (e.g., 'Y5T17', 'Y10T14') to human-readable range ('5-17', '10-14')."""
    match = re.fullmatch(r"Y(\d+)T(\d+)", age_code.strip())
    if match:
        return f"{match.group(1)}-{match.group(2)}"
    return age_code


def download_file(url: str, dest: Path, refresh: bool = False) -> None:
    """Download URL to dest if missing or refresh=True."""
    if dest.exists() and not refresh:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "OneDayKids-DataPipeline/2.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        dest.write_bytes(resp.read())


def ensure_cache(refresh: bool = False) -> None:
    """Ensure all UIS JSON and UNICEF CSV cache files exist."""
    for ind in UIS_INDICATORS:
        url = f"{UIS_BASE_URL}?indicator={ind}&start=2018&end=2024"
        download_file(url, CACHE_DIR / f"child_uis_{ind}.json", refresh=refresh)
    for ind in UNICEF_INDICATORS:
        url = f"{UNICEF_BASE_URL}/.{ind}...?format=csv&startPeriod=2015"
        download_file(url, CACHE_DIR / f"child_unicef_{ind}.csv", refresh=refresh)


def load_master_countries() -> list[str]:
    """Load sorted list of 237 ISO3 country codes from demographics.json."""
    with DEMOGRAPHICS_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)
    return sorted(data["countries"].keys())


def parse_uis_indicator(ind: str, master_iso3: set[str]) -> dict[str, dict[str, Any]]:
    """
    Parse a cached UNESCO UIS indicator JSON.
    Returns {iso3: {"attendance": float, "year": int, "raw_out_of_school_pct": float, "indicator": str}}.
    Prefers 2023, else latest available year <= 2024.
    """
    path = CACHE_DIR / f"child_uis_{ind}.json"
    with path.open("r", encoding="utf-8") as f:
        payload = json.load(f)

    by_geo: dict[str, dict[int, float]] = defaultdict(dict)
    for rec in payload.get("records", []):
        geo = rec.get("geoUnit")
        year = rec.get("year")
        val = rec.get("value")
        if geo not in master_iso3 or year is None or val is None:
            continue
        if int(year) <= 2024:
            by_geo[geo][int(year)] = float(val)

    result: dict[str, dict[str, Any]] = {}
    for geo, year_map in by_geo.items():
        chosen_year = 2023 if 2023 in year_map else max(year_map.keys())
        raw_val = year_map[chosen_year]
        result[geo] = {
            "attendance": clamp_prob(1.0 - raw_val / 100.0),
            "year": chosen_year,
            "raw_out_of_school_pct": round(raw_val, 4),
            "indicator": ind,
        }
    return result


def parse_unicef_csv(ind: str, master_iso3: set[str]) -> dict[str, dict[str, dict[str, Any]]]:
    """
    Parse a cached UNICEF SDMX CSV.
    Filters RESIDENCE == '_T', WEALTH_QUINTILE == '_T', SEX in {'M', 'F', '_T'}.
    Returns {iso3: {sex: {"value": float, "year": int, "age_code": str, "age_label": str, "data_source": str}}}.
    Takes latest available year per country/sex.
    """
    path = CACHE_DIR / f"child_unicef_{ind}.csv"
    candidates: dict[str, dict[str, list[tuple[int, dict[str, Any]]]]] = defaultdict(
        lambda: defaultdict(list)
    )

    with path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            geo = row.get("REF_AREA", "").strip()
            if geo not in master_iso3:
                continue
            if row.get("RESIDENCE") != "_T" or row.get("WEALTH_QUINTILE") != "_T":
                continue
            sex = row.get("SEX", "").strip()
            if sex not in {"M", "F", "_T"}:
                continue
            obs_str = row.get("OBS_VALUE", "").strip()
            year_str = row.get("TIME_PERIOD", "").strip()
            if not obs_str or not year_str:
                continue
            try:
                obs_val = float(obs_str)
                year = int(year_str)
            except ValueError:
                continue

            age_code = row.get("AGE", "").strip()
            candidates[geo][sex].append(
                (
                    year,
                    {
                        "value": clamp_prob(obs_val / 100.0),
                        "raw_pct": round(obs_val, 4),
                        "year": year,
                        "age_code": age_code,
                        "age_label": format_age_code(age_code),
                        "data_source": row.get("DATA_SOURCE", "").strip(),
                    },
                )
            )

    result: dict[str, dict[str, dict[str, Any]]] = {}
    for geo, sex_map in candidates.items():
        result[geo] = {}
        for sex, items in sex_map.items():
            # Pick latest year; if tie, prefer canonical Y5T17 / Y10T14
            items.sort(key=lambda x: (x[0], x[1]["age_code"] in {"Y5T17", "Y10T14"}))
            result[geo][sex] = items[-1][1]
    return result


def pick_sex_record(
    sex_map: dict[str, dict[str, Any]] | None, sex: str
) -> tuple[dict[str, Any] | None, bool]:
    """Return (record, fallback_used) for 'M' or 'F', falling back to '_T' if absent."""
    if not sex_map:
        return None, False
    if sex in sex_map:
        return sex_map[sex], False
    if "_T" in sex_map:
        return sex_map["_T"], True
    return None, False


def build_child_outcomes(refresh: bool = False) -> dict[str, Any]:
    """Build the complete child_outcomes.json payload."""
    ensure_cache(refresh=refresh)
    master_list = load_master_countries()
    master_set = set(master_list)

    uis_data = {ind: parse_uis_indicator(ind, master_set) for ind in UIS_INDICATORS}
    unicef_econ = parse_unicef_csv("PT_CHLD_5-17_LBR_ECON", master_set)
    unicef_econ_hc = parse_unicef_csv("PT_CHLD_5-17_LBR_ECON-HC", master_set)
    unicef_hc = parse_unicef_csv("PT_ADLS_10-14_LBR_HC", master_set)

    countries_out: dict[str, Any] = {}
    coverage = {
        "primary_school_attendance": 0,
        "lower_secondary_school_attendance": 0,
        "child_labor": 0,
        "heavy_chores": 0,
        "child_labor_econ_and_hc": 0,
    }

    for iso3 in master_list:
        # 1. School attendance (Primary -> 8_to_11, Lower Secondary -> 12)
        p_m = uis_data["ROFST.1.M.CP"].get(iso3) or uis_data["ROFST.1.CP"].get(iso3)
        p_f = uis_data["ROFST.1.F.CP"].get(iso3) or uis_data["ROFST.1.CP"].get(iso3)
        p_t = uis_data["ROFST.1.CP"].get(iso3)

        ls_m = uis_data["ROFST.2.M.CP"].get(iso3) or uis_data["ROFST.2.CP"].get(iso3)
        ls_f = uis_data["ROFST.2.F.CP"].get(iso3) or uis_data["ROFST.2.CP"].get(iso3)
        ls_t = uis_data["ROFST.2.CP"].get(iso3)

        # 2. Economic child labor (5-17)
        cl_map = unicef_econ.get(iso3)
        cl_m, cl_m_fb = pick_sex_record(cl_map, "M")
        cl_f, cl_f_fb = pick_sex_record(cl_map, "F")
        cl_t = cl_map.get("_T") if cl_map else None

        # 3. Heavy household chores (10-14)
        hc_map = unicef_hc.get(iso3)
        hc_m, hc_m_fb = pick_sex_record(hc_map, "M")
        hc_f, hc_f_fb = pick_sex_record(hc_map, "F")
        hc_t = hc_map.get("_T") if hc_map else None

        # 4. Combined economic + household chores (stored in raw_sources for traceability)
        ehc_map = unicef_econ_hc.get(iso3)

        if p_m is not None or p_f is not None:
            coverage["primary_school_attendance"] += 1
        if ls_m is not None or ls_f is not None:
            coverage["lower_secondary_school_attendance"] += 1
        if cl_m is not None or cl_f is not None:
            coverage["child_labor"] += 1
        if hc_m is not None or hc_f is not None:
            coverage["heavy_chores"] += 1
        if ehc_map:
            coverage["child_labor_econ_and_hc"] += 1

        cl_age = (cl_m or cl_f or cl_t)["age_label"] if (cl_m or cl_f or cl_t) else None
        hc_age = (hc_m or hc_f or hc_t)["age_label"] if (hc_m or hc_f or hc_t) else None

        age_bracket_outcomes = {
            "8_to_11": {
                "male": {
                    "school_attendance": p_m["attendance"] if p_m else None,
                    "child_labor": cl_m["value"] if cl_m else None,
                    "heavy_chores": hc_m["value"] if hc_m else None,
                },
                "female": {
                    "school_attendance": p_f["attendance"] if p_f else None,
                    "child_labor": cl_f["value"] if cl_f else None,
                    "heavy_chores": hc_f["value"] if hc_f else None,
                },
            },
            "12": {
                "male": {
                    "school_attendance": ls_m["attendance"] if ls_m else None,
                    "child_labor": cl_m["value"] if cl_m else None,
                    "heavy_chores": hc_m["value"] if hc_m else None,
                },
                "female": {
                    "school_attendance": ls_f["attendance"] if ls_f else None,
                    "child_labor": cl_f["value"] if cl_f else None,
                    "heavy_chores": hc_f["value"] if hc_f else None,
                },
            },
        }

        source_years = {
            "primary_attendance_male": p_m["year"] if p_m else None,
            "primary_attendance_female": p_f["year"] if p_f else None,
            "lower_secondary_attendance_male": ls_m["year"] if ls_m else None,
            "lower_secondary_attendance_female": ls_f["year"] if ls_f else None,
            "child_labor_male": cl_m["year"] if cl_m else None,
            "child_labor_female": cl_f["year"] if cl_f else None,
            "heavy_chores_male": hc_m["year"] if hc_m else None,
            "heavy_chores_female": hc_f["year"] if hc_f else None,
        }

        age_definitions = {
            "8_to_11.school_attendance": "Primary" if (p_m or p_f) else None,
            "12.school_attendance": "Lower Secondary" if (ls_m or ls_f) else None,
            "child_labor": cl_age,
            "heavy_chores": hc_age,
        }

        raw_sources: dict[str, Any] = {
            "uis_primary": {
                "male_indicator": p_m["indicator"] if p_m else None,
                "female_indicator": p_f["indicator"] if p_f else None,
                "total_attendance": p_t["attendance"] if p_t else None,
                "total_year": p_t["year"] if p_t else None,
            },
            "uis_lower_secondary": {
                "male_indicator": ls_m["indicator"] if ls_m else None,
                "female_indicator": ls_f["indicator"] if ls_f else None,
                "total_attendance": ls_t["attendance"] if ls_t else None,
                "total_year": ls_t["year"] if ls_t else None,
            },
            "unicef_child_labor_econ": {
                "indicator": "PT_CHLD_5-17_LBR_ECON",
                "age_definition": cl_age,
                "sex_fallback_to_total": cl_m_fb or cl_f_fb,
                "total_value": cl_t["value"] if cl_t else None,
                "data_source": (cl_m or cl_f or cl_t)["data_source"] if (cl_m or cl_f or cl_t) else None,
            },
            "unicef_heavy_chores": {
                "indicator": "PT_ADLS_10-14_LBR_HC",
                "age_definition": hc_age,
                "sex_fallback_to_total": hc_m_fb or hc_f_fb,
                "total_value": hc_t["value"] if hc_t else None,
                "data_source": (hc_m or hc_f or hc_t)["data_source"] if (hc_m or hc_f or hc_t) else None,
            },
        }
        if ehc_map:
            ehc_ref = ehc_map.get("_T") or ehc_map.get("M") or ehc_map.get("F")
            raw_sources["unicef_econ_and_hc"] = {
                "indicator": "PT_CHLD_5-17_LBR_ECON-HC",
                "age_definition": ehc_ref["age_label"],
                "year": ehc_ref["year"],
                "male": ehc_map["M"]["value"] if "M" in ehc_map else None,
                "female": ehc_map["F"]["value"] if "F" in ehc_map else None,
                "total": ehc_map["_T"]["value"] if "_T" in ehc_map else None,
                "data_source": ehc_ref["data_source"],
            }

        countries_out[iso3] = {
            "iso3": iso3,
            "source_years": source_years,
            "age_definitions": age_definitions,
            "age_bracket_outcomes": age_bracket_outcomes,
            "raw_sources": raw_sources,
        }

    return {
        "provenance": {
            "domain": "child_outcomes",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "reference_year": 2023,
            "country_count": len(countries_out),
            "coverage": coverage,
            "sources": [
                {
                    "name": "UNESCO Institute for Statistics (UIS) Public API",
                    "url": UIS_BASE_URL,
                    "indicators": UIS_INDICATORS,
                    "notes": "SDG 4.1.4 out-of-school rates converted to attendance (1 - value/100); prefers 2023 else latest <= 2024; falls back to .CP (both sexes) only when sex-specific series is absent.",
                },
                {
                    "name": "UNICEF SDMX REST API (PT dataflow)",
                    "url": UNICEF_BASE_URL,
                    "indicators": UNICEF_INDICATORS,
                    "notes": "Filtered RESIDENCE=='_T', WEALTH_QUINTILE=='_T'; latest available year per country/sex; OBS_VALUE/100; falls back to _T only when sex-specific series is absent.",
                },
            ],
            "notes": (
                "Raw child outcomes keyed by 237 Master Country Registry ISO3 codes. "
                "Missing values are strictly preserved as null (never guessed as 0). "
                "Official age brackets (Primary, Lower Secondary, 5-17, 10-14, etc.) are recorded in age_definitions."
            ),
        },
        "countries": countries_out,
    }


def validate_and_report(payload: dict[str, Any]) -> None:
    """Validate all values are in [0, 1] and print coverage + spot-check summary."""
    master_list = load_master_countries()
    countries = payload["countries"]
    assert list(countries.keys()) == master_list, "Country keys do not match Master Country Registry!"

    for iso3, entry in countries.items():
        for bracket in ("8_to_11", "12"):
            for sex in ("male", "female"):
                metrics = entry["age_bracket_outcomes"][bracket][sex]
                for field, val in metrics.items():
                    if val is not None:
                        assert isinstance(val, (int, float)), f"{iso3} {bracket}.{sex}.{field} not numeric"
                        assert 0.0 <= val <= 1.0, f"{iso3} {bracket}.{sex}.{field}={val} out of [0, 1]"

    cov = payload["provenance"]["coverage"]
    print(f"Validated {len(countries)} countries. All non-null values in [0.0, 1.0].")
    print("Coverage counts (out of 237):")
    for k, v in cov.items():
        print(f"  {k}: {v}")

    print("\nSpot-check countries:")
    for iso3 in SPOT_CHECK_COUNTRIES:
        c = countries[iso3]
        b8 = c["age_bracket_outcomes"]["8_to_11"]
        b12 = c["age_bracket_outcomes"]["12"]
        print(
            f"  {iso3}: "
            f"8-11(M: att={b8['male']['school_attendance']}, cl={b8['male']['child_labor']}, hc={b8['male']['heavy_chores']} | "
            f"F: att={b8['female']['school_attendance']}, cl={b8['female']['child_labor']}, hc={b8['female']['heavy_chores']}) "
            f"12(M: att={b12['male']['school_attendance']} | F: att={b12['female']['school_attendance']})"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and process child outcomes data.")
    parser.add_argument("--refresh", action="store_true", help="Re-download API data into cache.")
    args = parser.parse_args()

    payload = build_child_outcomes(refresh=args.refresh)
    validate_and_report(payload)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"\nWrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
