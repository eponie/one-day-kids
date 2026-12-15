#!/usr/bin/env python3
"""
Fetch and process World Bank WDI & PIP data for One-Day-Kids (Agent 2: Economy, PPP & Occupation).

Reads Master Country Registry (237 ISO3 keys) from data/raw/demographics.json.
Caches raw API responses under data/cache/economy_*.json.
Outputs data/raw/economy_ppp_occupation.json.
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent.parent
CACHE_DIR = BASE_DIR / "data" / "cache"
DEMOGRAPHICS_PATH = BASE_DIR / "data" / "raw" / "demographics.json"
OUTPUT_PATH = BASE_DIR / "data" / "raw" / "economy_ppp_occupation.json"

PREFERRED_YEAR = 2023
MAX_YEAR = 2024

WDI_INDICATORS = {
    "urban": "SP.URB.TOTL.IN.ZS",
    "agriculture": "SL.AGR.EMPL.ZS",
    "industry": "SL.IND.EMPL.ZS",
    "services": "SL.SRV.EMPL.ZS",
}

PIP_POVLINES = ["2.15", "6.85", "32"]
REPORTING_LEVELS = ("national", "urban", "rural")
SPOT_CHECK_COUNTRIES = ("CHN", "IND", "USA", "TWN", "NGA", "BRA", "ETH", "JPN", "DEU")


def wdi_url(code: str) -> str:
    return (
        f"https://api.worldbank.org/v2/country/all/indicator/{code}"
        "?format=json&per_page=20000&date=2018:2024"
    )


def pip_url(povline: str) -> str:
    return (
        f"https://api.worldbank.org/pip/v1/pip?country=all&year=all"
        f"&povline={povline}&reporting_level=all&ppp_version=2017"
        "&fill_gaps=true&format=json"
    )


def ensure_cached(url: str, path: Path, refresh: bool = False) -> Any:
    if refresh or not path.exists() or path.stat().st_size == 0:
        path.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "OneDayKids-DataPipeline/2.0"})
        with urllib.request.urlopen(req, timeout=180) as resp:
            data = resp.read()
        path.write_bytes(data)
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def load_master_registry() -> list[str]:
    with DEMOGRAPHICS_PATH.open("r", encoding="utf-8") as f:
        demo = json.load(f)
    return sorted(demo["countries"].keys())


def parse_wdi_indicator(raw: Any, valid_iso3: set[str]) -> dict[str, dict[int, float]]:
    """Return {iso3: {year: value}} for valid ISO3 countries."""
    rows = raw[1] if isinstance(raw, list) and len(raw) > 1 and isinstance(raw[1], list) else []
    by_country: dict[str, dict[int, float]] = {}
    for row in rows:
        iso3 = (row.get("countryiso3code") or "").strip().upper()
        if iso3 not in valid_iso3:
            continue
        val = row.get("value")
        date_str = row.get("date")
        if val is None or not date_str:
            continue
        try:
            year = int(date_str)
            fval = float(val)
        except (TypeError, ValueError):
            continue
        if year <= MAX_YEAR:
            by_country.setdefault(iso3, {})[year] = fval
    return by_country


def select_year(available_years: set[int]) -> int | None:
    eligible = [y for y in available_years if y <= MAX_YEAR]
    if not eligible:
        return None
    if PREFERRED_YEAR in eligible:
        return PREFERRED_YEAR
    return max(eligible)


def normalize_distribution(raw_weights: dict[str, float]) -> dict[str, float] | None:
    clipped = {k: max(0.0, float(v)) for k, v in raw_weights.items()}
    total = sum(clipped.values())
    if total <= 0.0:
        return None
    norm = {k: round(v / total, 6) for k, v in clipped.items()}
    # Adjust largest component for tiny rounding residual so sum == 1.0 exactly
    residual = round(1.0 - sum(norm.values()), 6)
    if residual != 0.0:
        max_key = max(norm, key=lambda k: norm[k])
        norm[max_key] = round(norm[max_key] + residual, 6)
    return norm


def parse_pip_file(raw: Any, valid_iso3: set[str]) -> dict[tuple[str, str, int], dict[str, float | None]]:
    """Return {(iso3, reporting_level, year): {'headcount': float, 'gini': float|None}}."""
    index: dict[tuple[str, str, int], dict[str, float | None]] = {}
    if not isinstance(raw, list):
        return index
    for row in raw:
        iso3 = (row.get("country_code") or "").strip().upper()
        if iso3 not in valid_iso3:
            continue
        level = (row.get("reporting_level") or "").strip().lower()
        if level not in REPORTING_LEVELS:
            continue
        yr = row.get("reporting_year")
        hc = row.get("headcount")
        if yr is None or hc is None:
            continue
        try:
            year = int(yr)
            headcount = float(hc)
        except (TypeError, ValueError):
            continue
        if year > MAX_YEAR:
            continue
        gini_raw = row.get("gini")
        gini_val: float | None = None
        if gini_raw is not None:
            try:
                gini_val = float(gini_raw)
            except (TypeError, ValueError):
                gini_val = None
        index[(iso3, level, year)] = {"headcount": headcount, "gini": gini_val}
    return index


def compute_ppp_tiers(h215: float, h685: float, h32: float) -> dict[str, float] | None:
    raw = {
        "tier_1": max(0.0, h215),
        "tier_2": max(0.0, h685 - h215),
        "tier_3": max(0.0, h32 - h685),
        "tier_4": max(0.0, 1.0 - h32),
    }
    return normalize_distribution(raw)


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and process WDI & PIP economy data.")
    parser.add_argument("--refresh", action="store_true", help="Re-download API caches.")
    args = parser.parse_args()

    iso3_list = load_master_registry()
    valid_iso3 = set(iso3_list)

    # Load WDI caches
    wdi_data: dict[str, dict[str, dict[int, float]]] = {}
    for key, code in WDI_INDICATORS.items():
        cache_path = CACHE_DIR / f"economy_wdi_{code}.json"
        raw = ensure_cached(wdi_url(code), cache_path, refresh=args.refresh)
        wdi_data[key] = parse_wdi_indicator(raw, valid_iso3)

    # Load PIP caches
    pip_data: dict[str, dict[tuple[str, str, int], dict[str, float | None]]] = {}
    for line in PIP_POVLINES:
        cache_path = CACHE_DIR / f"economy_pip_{line}.json"
        raw = ensure_cached(pip_url(line), cache_path, refresh=args.refresh)
        pip_data[line] = parse_pip_file(raw, valid_iso3)

    # Pre-index available years per (iso3, level) across all 3 poverty lines
    pip_years_by_key: dict[tuple[str, str], set[int]] = {}
    keys_215 = set(pip_data["2.15"].keys())
    keys_685 = set(pip_data["6.85"].keys())
    keys_32 = set(pip_data["32"].keys())
    common_keys = keys_215 & keys_685 & keys_32
    for iso3, level, year in common_keys:
        pip_years_by_key.setdefault((iso3, level), set()).add(year)

    countries_out: dict[str, Any] = {}
    for iso3 in iso3_list:
        source_years: dict[str, int | None] = {
            "urban_rate": None,
            "employment_sector": None,
            "ppp_tier_national": None,
            "ppp_tier_urban": None,
            "ppp_tier_rural": None,
            "gini": None,
        }

        # 1. Urban rate
        urb_years = wdi_data["urban"].get(iso3, {})
        urb_yr = select_year(set(urb_years.keys()))
        urban_rate: float | None = None
        if urb_yr is not None:
            urban_rate = round(max(0.0, min(1.0, urb_years[urb_yr] / 100.0)), 6)
            source_years["urban_rate"] = urb_yr

        # 2. Employment sector
        agr_y = wdi_data["agriculture"].get(iso3, {})
        ind_y = wdi_data["industry"].get(iso3, {})
        srv_y = wdi_data["services"].get(iso3, {})
        common_emp_years = set(agr_y.keys()) & set(ind_y.keys()) & set(srv_y.keys())
        emp_yr = select_year(common_emp_years)
        employment_sector: dict[str, float] | None = None
        if emp_yr is not None:
            employment_sector = normalize_distribution(
                {
                    "agriculture": agr_y[emp_yr],
                    "industry": ind_y[emp_yr],
                    "services": srv_y[emp_yr],
                }
            )
            if employment_sector is not None:
                source_years["employment_sector"] = emp_yr

        # 3. PIP PPP tiers (national, urban, rural) + gini
        ppp_tier_national: dict[str, float] | None = None
        ppp_tier_by_urban: dict[str, dict[str, float] | None] = {
            "urban": None,
            "rural": None,
        }
        gini: float | None = None

        for level in REPORTING_LEVELS:
            yr = select_year(pip_years_by_key.get((iso3, level), set()))
            if yr is None:
                continue
            h215 = pip_data["2.15"][(iso3, level, yr)]["headcount"]
            h685 = pip_data["6.85"][(iso3, level, yr)]["headcount"]
            h32 = pip_data["32"][(iso3, level, yr)]["headcount"]
            assert h215 is not None and h685 is not None and h32 is not None
            tiers = compute_ppp_tiers(h215, h685, h32)
            if tiers is None:
                continue
            if level == "national":
                ppp_tier_national = tiers
                source_years["ppp_tier_national"] = yr
                g_val = pip_data["2.15"][(iso3, level, yr)]["gini"]
                if g_val is not None:
                    gini = round(g_val, 6)
                    source_years["gini"] = yr
            elif level == "urban":
                ppp_tier_by_urban["urban"] = tiers
                source_years["ppp_tier_urban"] = yr
            elif level == "rural":
                ppp_tier_by_urban["rural"] = tiers
                source_years["ppp_tier_rural"] = yr

        countries_out[iso3] = {
            "source_years": source_years,
            "urban_rate": urban_rate,
            "employment_sector": employment_sector,
            "ppp_tier_national": ppp_tier_national,
            "ppp_tier_by_urban": ppp_tier_by_urban,
            "gini": gini,
        }

    output = {
        "provenance": {
            "domain": "economy_ppp_occupation",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "reference_year": PREFERRED_YEAR,
            "country_count": len(countries_out),
            "ppp_version": 2017,
            "ppp_tiers_usd_per_day": {
                "tier_1": "< 2.15",
                "tier_2": "2.15 - 6.85",
                "tier_3": "6.85 - 32.00",
                "tier_4": "> 32.00",
            },
            "sources": [
                {
                    "name": "World Bank WDI API v2",
                    "url": "https://api.worldbank.org/v2/country/all/indicator/<CODE>?format=json&per_page=20000&date=2018:2024",
                    "indicators": list(WDI_INDICATORS.values()),
                    "notes": "Preferred 2023 else latest <= 2024; percentages divided by 100 and employment sectors normalized to 1.0.",
                },
                {
                    "name": "World Bank PIP API v1",
                    "url": "https://api.worldbank.org/pip/v1/pip",
                    "params": {
                        "country": "all",
                        "year": "all",
                        "povline": [2.15, 6.85, 32],
                        "reporting_level": "all",
                        "ppp_version": 2017,
                        "fill_gaps": True,
                    },
                    "notes": "Preferred reporting_year 2023 else latest <= 2024 per reporting_level (national, urban, rural); missing urban/rural kept null.",
                },
            ],
            "notes": "Raw official data filtered to 237 Master Country Registry ISO3 keys; missing values preserved as null (no sub-region imputation).",
        },
        "countries": countries_out,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    validate_and_report(countries_out)


def validate_and_report(countries: dict[str, Any]) -> None:
    total = len(countries)
    cnt_urban = sum(1 for c in countries.values() if c["urban_rate"] is not None)
    cnt_emp = sum(1 for c in countries.values() if c["employment_sector"] is not None)
    cnt_nat_ppp = sum(1 for c in countries.values() if c["ppp_tier_national"] is not None)
    cnt_urb_ppp = sum(1 for c in countries.values() if c["ppp_tier_by_urban"]["urban"] is not None)
    cnt_rur_ppp = sum(1 for c in countries.values() if c["ppp_tier_by_urban"]["rural"] is not None)
    cnt_both_ur_ppp = sum(
        1
        for c in countries.values()
        if c["ppp_tier_by_urban"]["urban"] is not None
        and c["ppp_tier_by_urban"]["rural"] is not None
    )
    cnt_gini = sum(1 for c in countries.values() if c["gini"] is not None)

    errors: list[str] = []
    for iso3, c in countries.items():
        if c["urban_rate"] is not None and not (0.0 <= c["urban_rate"] <= 1.0):
            errors.append(f"{iso3} urban_rate out of [0,1]: {c['urban_rate']}")
        if c["employment_sector"] is not None:
            s = sum(c["employment_sector"].values())
            if abs(s - 1.0) > 0.001 or any(v < 0 for v in c["employment_sector"].values()):
                errors.append(f"{iso3} employment_sector invalid: {c['employment_sector']} (sum={s})")
        for label, dist in (
            ("ppp_tier_national", c["ppp_tier_national"]),
            ("ppp_tier_urban", c["ppp_tier_by_urban"]["urban"]),
            ("ppp_tier_rural", c["ppp_tier_by_urban"]["rural"]),
        ):
            if dist is not None:
                s = sum(dist.values())
                if abs(s - 1.0) > 0.001 or any(v < 0 for v in dist.values()):
                    errors.append(f"{iso3} {label} invalid: {dist} (sum={s})")

    print(f"Total countries: {total}")
    print(f"Coverage: urban_rate={cnt_urban}, employment_sector={cnt_emp}, ppp_tier_national={cnt_nat_ppp}, "
          f"ppp_urban={cnt_urb_ppp}, ppp_rural={cnt_rur_ppp}, ppp_both_urban_rural={cnt_both_ur_ppp}, gini={cnt_gini}")
    print(f"Validation errors: {len(errors)}")
    for e in errors[:10]:
        print("  ERROR:", e)

    print("\nSpot checks:")
    for iso3 in SPOT_CHECK_COUNTRIES:
        c = countries.get(iso3)
        print(f"  {iso3}: {json.dumps(c, ensure_ascii=False)}")


if __name__ == "__main__":
    main()
