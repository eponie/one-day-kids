#!/usr/bin/env python3
"""Fetch and process World Bank WDI infrastructure indicators for One-Day-Kids.

Reads Master Country Registry (237 ISO3 codes) from data/raw/demographics.json,
loads cached World Bank WDI API v2 JSON files from data/cache/infra_<CODE>.json
(or downloads them if --refresh is passed), extracts 2023 (or latest <= 2024)
values, derives tier_1..tier_4 infrastructure estimates, runs sanity checks,
and writes data/raw/infrastructure.json.
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parents[1]
DEMOGRAPHICS_PATH = BASE_DIR / "raw" / "demographics.json"
CACHE_DIR = BASE_DIR / "cache"
OUTPUT_PATH = BASE_DIR / "raw" / "infrastructure.json"

WDI_URL_TEMPLATE = (
    "https://api.worldbank.org/v2/country/all/indicator/{code}"
    "?format=json&per_page=20000&date=2018:2024"
)

INDICATORS: dict[str, str] = {
    "electricity_national": "EG.ELC.ACCS.ZS",
    "electricity_urban": "EG.ELC.ACCS.UR.ZS",
    "electricity_rural": "EG.ELC.ACCS.RU.ZS",
    "basic_water_national": "SH.H2O.BASW.ZS",
    "basic_water_urban": "SH.H2O.BASW.UR.ZS",
    "basic_water_rural": "SH.H2O.BASW.RU.ZS",
    "safely_managed_water_national": "SH.H2O.SMDW.ZS",
    "internet_national": "IT.NET.USER.ZS",
}

INTERNET_LOGIT_DELTAS: dict[str, float] = {
    "tier_1": -1.5,
    "tier_2": -0.5,
    "tier_3": 0.5,
    "tier_4": 1.5,
}

SPOT_CHECK_ISOS = ["CHN", "IND", "USA", "TWN", "NGA", "ETH", "JPN", "DEU"]

TIER_MODEL_NOTES = (
    "For electricity and basic drinking water (safe_water): let p_nat, p_urb, p_rur "
    "be the official national, urban, and rural rates in [0, 1]. Base rate p_base = "
    "p_nat if available else p_urb (if all three are null, all tiers are null). "
    "If both p_urb and p_rur are available, lo = min(p_rur, p_urb) and hi = max(p_rur, p_urb); "
    "otherwise lo = max(0, p_base - 0.25 * p_base * (1 - p_base)) and "
    "hi = min(1, p_base + 0.25 * p_base * (1 - p_base)). "
    "Then tier_1 = lo * (0.70 + 0.30 * lo), tier_2 = lo, "
    "tier_3 = max(lo, min(hi, 0.40 * p_base + 0.60 * hi)), and "
    "tier_4 = hi + 0.50 * hi * (1.0 - hi). "
    "For internet: given national rate p_net in [0, 1] (null if missing), if p_net in {0, 1} "
    "all tiers equal p_net; otherwise tier_k = sigmoid(ln(p_net / (1 - p_net)) + delta_k) "
    "with delta = {-1.5, -0.5, +0.5, +1.5} for tier_1..tier_4. "
    "Both formulas guarantee [0, 1] bounds and tier_1 <= tier_2 <= tier_3 <= tier_4."
)


def clamp01(val: float) -> float:
    return max(0.0, min(1.0, val))


def round6(val: float | None) -> float | None:
    return None if val is None else round(val, 6)


def load_indicator(code: str, iso_set: set[str], refresh: bool) -> dict[str, tuple[float, int]]:
    """Load indicator values for Master Country Registry ISO3 codes."""
    cache_path = CACHE_DIR / f"infra_{code}.json"
    if refresh or not cache_path.exists():
        url = WDI_URL_TEMPLATE.format(code=code)
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=30) as resp:
            raw_bytes = resp.read()
        cache_path.write_bytes(raw_bytes)

    payload = json.loads(cache_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise ValueError(f"Unexpected WDI JSON structure in {cache_path}")

    by_iso_year: dict[str, dict[int, float]] = {}
    for row in payload[1]:
        iso = (row.get("countryiso3code") or "").upper()
        val = row.get("value")
        date_str = row.get("date")
        if iso not in iso_set or val is None or not date_str:
            continue
        year = int(date_str)
        if year <= 2024:
            by_iso_year.setdefault(iso, {})[year] = clamp01(float(val) / 100.0)

    selected: dict[str, tuple[float, int]] = {}
    for iso, yrs in by_iso_year.items():
        pick_year = 2023 if 2023 in yrs else max(yrs.keys())
        selected[iso] = (yrs[pick_year], pick_year)
    return selected


def compute_ur_ru_tiers(
    p_nat: float | None, p_urb: float | None, p_rur: float | None
) -> dict[str, float] | None:
    """Compute monotonic tier_1..tier_4 estimates from national/urban/rural rates."""
    p_base = p_nat if p_nat is not None else p_urb
    if p_base is None:
        return None

    if p_urb is not None and p_rur is not None:
        lo = min(p_rur, p_urb)
        hi = max(p_rur, p_urb)
    else:
        spread = 0.25 * p_base * (1.0 - p_base)
        lo = max(0.0, p_base - spread)
        hi = min(1.0, p_base + spread)

    t1 = clamp01(lo * (0.70 + 0.30 * lo))
    t2 = clamp01(lo)
    t3 = clamp01(max(lo, min(hi, 0.40 * p_base + 0.60 * hi)))
    t4 = clamp01(hi + 0.50 * hi * (1.0 - hi))
    return {"tier_1": t1, "tier_2": t2, "tier_3": t3, "tier_4": t4}


def compute_internet_tiers(p_net: float | None) -> dict[str, float] | None:
    """Compute monotonic tier_1..tier_4 estimates from national internet rate."""
    if p_net is None:
        return None
    if p_net <= 0.0:
        return {t: 0.0 for t in INTERNET_LOGIT_DELTAS}
    if p_net >= 1.0:
        return {t: 1.0 for t in INTERNET_LOGIT_DELTAS}

    logit = math.log(p_net / (1.0 - p_net))
    return {
        tier: clamp01(1.0 / (1.0 + math.exp(-(logit + delta))))
        for tier, delta in INTERNET_LOGIT_DELTAS.items()
    }


def run_sanity_checks(countries: dict[str, dict[str, Any]]) -> dict[str, int]:
    """Validate bounds, monotonicity, and compute coverage counts."""
    coverage: dict[str, int] = {field: 0 for field in INDICATORS}
    for iso, entry in countries.items():
        raw = entry["raw_indicators"]
        for field, val in raw.items():
            if val is not None:
                coverage[field] += 1
                if not (0.0 <= val <= 1.0):
                    raise ValueError(f"Out of bounds raw value {iso}.{field}={val}")

        tiers = entry["infrastructure_by_tier"]
        for dim in ("safe_water", "electricity", "internet"):
            vals = [tiers[t][dim] for t in ("tier_1", "tier_2", "tier_3", "tier_4")]
            if all(v is None for v in vals):
                continue
            if any(v is None for v in vals):
                raise ValueError(f"Partial null tiers for {iso}.{dim}: {vals}")
            for v in vals:
                if not (0.0 <= v <= 1.0):
                    raise ValueError(f"Out of bounds tier value {iso}.{dim}={v}")
            if not (vals[0] <= vals[1] <= vals[2] <= vals[3]):
                raise ValueError(f"Non-monotonic tiers for {iso}.{dim}: {vals}")
    return coverage


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch/process WDI infrastructure data.")
    parser.add_argument("--refresh", action="store_true", help="Re-download WDI JSON caches.")
    args = parser.parse_args()

    demographics = json.loads(DEMOGRAPHICS_PATH.read_text(encoding="utf-8"))
    master_isos = sorted(demographics["countries"].keys())
    iso_set = set(master_isos)

    loaded: dict[str, dict[str, tuple[float, int]]] = {
        field: load_indicator(code, iso_set, refresh=args.refresh)
        for field, code in INDICATORS.items()
    }

    countries: dict[str, dict[str, Any]] = {}
    for iso in master_isos:
        raw_indicators: dict[str, float | None] = {}
        source_years: dict[str, int | None] = {}
        for field in INDICATORS:
            item = loaded[field].get(iso)
            if item is None:
                raw_indicators[field] = None
                source_years[field] = None
            else:
                raw_indicators[field] = round6(item[0])
                source_years[field] = item[1]

        elec_tiers = compute_ur_ru_tiers(
            raw_indicators["electricity_national"],
            raw_indicators["electricity_urban"],
            raw_indicators["electricity_rural"],
        )
        water_tiers = compute_ur_ru_tiers(
            raw_indicators["basic_water_national"],
            raw_indicators["basic_water_urban"],
            raw_indicators["basic_water_rural"],
        )
        net_tiers = compute_internet_tiers(raw_indicators["internet_national"])

        infrastructure_by_tier = {
            tier: {
                "safe_water": round6(water_tiers[tier]) if water_tiers else None,
                "electricity": round6(elec_tiers[tier]) if elec_tiers else None,
                "internet": round6(net_tiers[tier]) if net_tiers else None,
            }
            for tier in ("tier_1", "tier_2", "tier_3", "tier_4")
        }

        countries[iso] = {
            "iso3": iso,
            "source_years": source_years,
            "raw_indicators": raw_indicators,
            "infrastructure_by_tier": infrastructure_by_tier,
        }

    coverage = run_sanity_checks(countries)

    output = {
        "provenance": {
            "domain": "infrastructure",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "country_count": len(countries),
            "preferred_year": 2023,
            "max_year": 2024,
            "sources": [
                {
                    "name": "World Bank WDI API v2 (ESMAP/WB, WHO/UNICEF JMP, ITU)",
                    "url": "https://api.worldbank.org/v2/country/all/indicator/<CODE>?format=json&per_page=20000&date=2018:2024",
                    "indicators": INDICATORS,
                }
            ],
            "coverage_counts": coverage,
            "tier_model_notes": TIER_MODEL_NOTES,
            "notes": (
                "Filtered to 237 ISO3 countries from demographics.json. "
                "Missing official values remain null; no cross-country imputation applied."
            ),
        },
        "countries": countries,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Wrote {OUTPUT_PATH} ({len(countries)} countries)")
    print("Coverage counts (out of 237):")
    for field, count in coverage.items():
        print(f"  {field}: {count}")
    print("\nSpot checks:")
    for iso in SPOT_CHECK_ISOS:
        c = countries[iso]
        print(f"  {iso}: raw={c['raw_indicators']}")
        print(f"       tiers={c['infrastructure_by_tier']}")


if __name__ == "__main__":
    main()
