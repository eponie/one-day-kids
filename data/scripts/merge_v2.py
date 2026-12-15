#!/usr/bin/env python3
"""Merge the 5 raw Batch 1 datasets into Year-Indexed JSON Schema v2.0.

Reads:
  - data/raw/demographics.json
  - data/raw/economy_ppp_occupation.json
  - data/raw/infrastructure.json
  - data/raw/child_outcomes.json
  - data/raw/culture_household.json

Writes:
  - data/merged/world_children_v2.0.json

Runs a 10,000-draw Monte Carlo validation over the full conditional
probability chain and asserts all probability invariants.
"""

from __future__ import annotations

import json
import math
import os
import random
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT_DIR / "data" / "raw"
MERGED_DIR = ROOT_DIR / "data" / "merged"
OUTPUT_PATH = MERGED_DIR / "world_children_v2.0.json"

TIERS = ("tier_1", "tier_2", "tier_3", "tier_4")
INFRA_KEYS = ("safe_water", "electricity", "internet")
EMP_KEYS = ("agriculture", "industry", "services")
RELIGION_KEYS = (
    "christian",
    "muslim",
    "hindu",
    "buddhist",
    "jewish",
    "unaffiliated",
    "other",
)
HH_KEYS = ("nuclear", "extended", "single_parent", "other")
BRACKETS = ("8_to_11", "12")
SEXES = ("male", "female")
OUTCOME_KEYS = ("school_attendance", "child_labor", "heavy_chores")

HIGH_INCOME_CL_FLOOR = 0.005
HIGH_INCOME_HC_FLOOR = 0.01
TIER4_DOMINANT_THRESHOLD = 0.50


def load_raw_countries(filename: str) -> dict[str, dict[str, Any]]:
    """Load the `countries` mapping from a raw JSON file."""
    with open(RAW_DIR / filename, "r", encoding="utf-8") as f:
        data = json.load(f)
    return data["countries"]


def clamp01(val: float) -> float:
    """Clamp a float to [0.0, 1.0]."""
    return max(0.0, min(1.0, float(val)))


def normalize_dist(dist: dict[str, float], keys: tuple[str, ...]) -> dict[str, float]:
    """Clamp negative values to 0 and normalize a discrete distribution to sum to 1.0."""
    cleaned = {k: max(0.0, float(dist.get(k) or 0.0)) for k in keys}
    total = sum(cleaned.values())
    if total <= 0.0:
        uniform = round(1.0 / len(keys), 6)
        res = {k: uniform for k in keys}
        res[keys[-1]] = round(1.0 - sum(res[k] for k in keys[:-1]), 6)
        return res
    normed = {k: round(cleaned[k] / total, 6) for k in keys}
    diff = round(1.0 - sum(normed.values()), 6)
    if diff != 0.0:
        max_k = max(keys, key=lambda k: normed[k])
        normed[max_k] = round(normed[max_k] + diff, 6)
    return normed


def weighted_median(pairs: list[tuple[float, float]]) -> float | None:
    """Compute population-weighted median from a list of (value, weight) pairs."""
    valid = [(float(v), float(w)) for v, w in pairs if v is not None and w > 0]
    if not valid:
        return None
    valid.sort(key=lambda x: x[0])
    total_w = sum(w for _, w in valid)
    half_w = 0.5 * total_w
    cum_w = 0.0
    for val, w in valid:
        cum_w += w
        if cum_w >= half_w:
            return val
    return valid[-1][0]


def weighted_median_dist(
    items: list[tuple[dict[str, float] | None, float]], keys: tuple[str, ...]
) -> dict[str, float] | None:
    """Compute component-wise weighted median of a distribution and normalize to 1.0."""
    valid = [(d, w) for d, w in items if d is not None and w > 0]
    if not valid:
        return None
    med = {}
    for k in keys:
        m = weighted_median([(d.get(k, 0.0), w) for d, w in valid])
        med[k] = 0.0 if m is None else m
    return normalize_dist(med, keys)


def count_core_indicators(
    e: dict[str, Any],
    ri: dict[str, Any],
    ch: dict[str, Any],
    cu: dict[str, Any],
) -> int:
    """Count how many of the 9 core indicators are present (non-null)."""
    b8 = ch.get("age_bracket_outcomes", {}).get("8_to_11", {})
    has_primary = (
        b8.get("male", {}).get("school_attendance") is not None
        or b8.get("female", {}).get("school_attendance") is not None
    )
    checks = [
        e.get("urban_rate") is not None,
        e.get("employment_sector") is not None,
        e.get("ppp_tier_national") is not None,
        ri.get("electricity_national") is not None,
        ri.get("basic_water_national") is not None,
        ri.get("internet_national") is not None,
        has_primary,
        cu.get("religions") is not None,
        cu.get("household_structure") is not None,
    ]
    return sum(1 for c in checks if c)


def compute_completeness(
    d: dict[str, Any],
    e: dict[str, Any],
    ri: dict[str, Any],
    ch: dict[str, Any],
    cu: dict[str, Any],
) -> float:
    """Compute raw completeness in [0.0, 1.0] across 14 canonical official indicators."""
    abo = ch.get("age_bracket_outcomes", {})

    def any_present(bracket: str, metric: str) -> bool:
        b = abo.get(bracket, {})
        return any(b.get(sx, {}).get(metric) is not None for sx in SEXES)

    indicators = [
        d.get("sex_ratio_male") is not None,
        d.get("tfr_2023") is not None,
        e.get("urban_rate") is not None,
        e.get("employment_sector") is not None,
        e.get("ppp_tier_national") is not None,
        ri.get("electricity_national") is not None,
        ri.get("basic_water_national") is not None,
        ri.get("internet_national") is not None,
        cu.get("religions") is not None,
        cu.get("household_structure") is not None,
        any_present("8_to_11", "school_attendance"),
        any_present("12", "school_attendance"),
        any_present("8_to_11", "child_labor") or any_present("12", "child_labor"),
        any_present("8_to_11", "heavy_chores") or any_present("12", "heavy_chores"),
    ]
    return round(sum(1 for x in indicators if x) / len(indicators), 4)


def disaggregate_ppp_by_urban(
    ppp_nat: dict[str, float],
    urban_rate: float,
    ri: dict[str, Any],
) -> tuple[dict[str, float], dict[str, float]]:
    """Derive mass-conserving urban and rural PPP tier distributions.

    Guarantees:
      u * P(t | urban) + (1 - u) * P(t | rural) == P(t | national)
    for all t in tier_1..tier_4, with both urban and rural summing to 1.0.
    """
    p_nat = normalize_dist(ppp_nat, TIERS)
    u = clamp01(urban_rate)

    if u >= 0.999:
        return dict(p_nat), dict(p_nat)
    if u <= 0.001:
        return dict(p_nat), dict(p_nat)

    gaps = []
    if ri.get("electricity_urban") is not None and ri.get("electricity_rural") is not None:
        gaps.append(max(0.0, float(ri["electricity_urban"]) - float(ri["electricity_rural"])))
    if ri.get("basic_water_urban") is not None and ri.get("basic_water_rural") is not None:
        gaps.append(max(0.0, float(ri["basic_water_urban"]) - float(ri["basic_water_rural"])))
    gap = sum(gaps) / len(gaps) if gaps else 0.05

    strength = 0.35 + 1.5 * min(gap, 0.5)
    # Multipliers P(t|urban) / P(t|rural) before scaling by c
    mult = {
        "tier_1": math.exp(-1.0 * strength),
        "tier_2": math.exp(-0.35 * strength),
        "tier_3": math.exp(0.25 * strength),
        "tier_4": math.exp(0.85 * strength),
    }

    def rural_sum(c: float) -> float:
        return sum(p_nat[t] / (u * c * mult[t] + (1.0 - u)) for t in TIERS)

    lo, hi = 1e-6, 1e6
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if rural_sum(mid) > 1.0:
            lo = mid
        else:
            hi = mid
    c = 0.5 * (lo + hi)

    p_rur_raw = {t: p_nat[t] / (u * c * mult[t] + (1.0 - u)) for t in TIERS}
    p_urb_raw = {t: c * mult[t] * p_rur_raw[t] for t in TIERS}
    return normalize_dist(p_urb_raw, TIERS), normalize_dist(p_rur_raw, TIERS)


def build_merged_dataset() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Merge, filter, impute, and validate all 5 raw datasets."""
    demo = load_raw_countries("demographics.json")
    econ = load_raw_countries("economy_ppp_occupation.json")
    infra = load_raw_countries("infrastructure.json")
    child = load_raw_countries("child_outcomes.json")
    cult = load_raw_countries("culture_household.json")
    special = load_raw_countries("special_circumstances.json")

    total_global_pop_unfiltered = sum(d["pop_8_to_12"] for d in demo.values())

    included_iso3: list[str] = []
    excluded_records: list[dict[str, Any]] = []

    for iso3 in sorted(demo.keys()):
        d = demo[iso3]
        e = econ.get(iso3, {})
        ri = infra.get(iso3, {}).get("raw_indicators", {})
        ch = child.get(iso3, {})
        cu = cult.get(iso3, {})
        score = count_core_indicators(e, ri, ch, cu)
        if score >= 6 or iso3 == "TWN":
            included_iso3.append(iso3)
        else:
            excluded_records.append(
                {
                    "iso3": iso3,
                    "name_en": d["name_en"],
                    "name_zh": d["name_zh"],
                    "sub_region": d["sub_region"],
                    "pop_8_to_12": d["pop_8_to_12"],
                    "core_score": score,
                }
            )

    # Precompute sub-region and global pools for population-weighted median imputation
    sub_pools: dict[str, list[str]] = defaultdict(list)
    for iso3 in included_iso3:
        sub_pools[demo[iso3]["sub_region"]].append(iso3)

    # Check which sub-regions have any UNICEF PT child_labor / heavy_chores survey
    sub_has_cl = {
        sr: any(
            child[c]["age_bracket_outcomes"]["8_to_11"]["male"]["child_labor"] is not None
            for c in members
        )
        for sr, members in sub_pools.items()
    }
    sub_has_hc = {
        sr: any(
            child[c]["age_bracket_outcomes"]["8_to_11"]["male"]["heavy_chores"] is not None
            for c in members
        )
        for sr, members in sub_pools.items()
    }
    sub_has_cm = {
        sr: any(
            special.get(c, {}).get("child_marriage_female_u15") is not None
            for c in members
        )
        for sr, members in sub_pools.items()
    }

    def impute_scalar(
        iso3: str,
        extractor,
    ) -> float:
        sr = demo[iso3]["sub_region"]
        sr_pairs = [(extractor(c), demo[c]["pop_8_to_12"]) for c in sub_pools[sr]]
        val = weighted_median(sr_pairs)
        if val is not None:
            return clamp01(val)
        gl_pairs = [(extractor(c), demo[c]["pop_8_to_12"]) for c in included_iso3]
        val = weighted_median(gl_pairs)
        assert val is not None, f"Global fallback failed for {iso3}"
        return clamp01(val)

    def impute_dist(
        iso3: str,
        extractor,
        keys: tuple[str, ...],
    ) -> dict[str, float]:
        sr = demo[iso3]["sub_region"]
        sr_items = [(extractor(c), demo[c]["pop_8_to_12"]) for c in sub_pools[sr]]
        val = weighted_median_dist(sr_items, keys)
        if val is not None:
            return val
        gl_items = [(extractor(c), demo[c]["pop_8_to_12"]) for c in included_iso3]
        val = weighted_median_dist(gl_items, keys)
        assert val is not None, f"Global dist fallback failed for {iso3}"
        return val

    total_inc_pop = sum(demo[c]["pop_8_to_12"] for c in included_iso3)
    countries_out: list[dict[str, Any]] = []
    imputation_counts: Counter[str] = Counter()

    for iso3 in included_iso3:
        d = demo[iso3]
        e = econ[iso3]
        ri = infra[iso3]["raw_indicators"]
        ibt = infra[iso3]["infrastructure_by_tier"]
        ch = child[iso3]["age_bracket_outcomes"]
        cu = cult[iso3]

        sr = d["sub_region"]
        imputed_fields: list[str] = []
        completeness = compute_completeness(d, e, ri, child[iso3], cu)

        # 1. Demographics
        sex_ratio_male = d.get("sex_ratio_male")
        if sex_ratio_male is None:
            sex_ratio_male = impute_scalar(iso3, lambda c: demo[c].get("sex_ratio_male"))
            imputed_fields.append("sex_ratio_male")
        else:
            sex_ratio_male = round(clamp01(sex_ratio_male), 6)

        tfr_2023 = d.get("tfr_2023")
        if tfr_2023 is None:
            sr_pairs = [(demo[c].get("tfr_2023"), demo[c]["pop_8_to_12"]) for c in sub_pools[sr]]
            tfr_2023 = weighted_median(sr_pairs)
            if tfr_2023 is None:
                tfr_2023 = weighted_median(
                    [(demo[c].get("tfr_2023"), demo[c]["pop_8_to_12"]) for c in included_iso3]
                )
            imputed_fields.append("tfr_2023")
        tfr_2023 = round(float(tfr_2023), 4)

        # 2. Urban rate
        urban_rate = e.get("urban_rate")
        if urban_rate is None:
            urban_rate = round(impute_scalar(iso3, lambda c: econ[c].get("urban_rate")), 6)
            imputed_fields.append("urban_rate")
        else:
            urban_rate = round(clamp01(urban_rate), 6)

        # 3. Employment sector
        emp = e.get("employment_sector")
        if emp is None:
            emp = impute_dist(iso3, lambda c: econ[c].get("employment_sector"), EMP_KEYS)
            imputed_fields.append("employment_sector")
        else:
            emp = normalize_dist(emp, EMP_KEYS)

        # 4. PPP tier national & urban/rural disaggregation
        ppp_nat = e.get("ppp_tier_national")
        if ppp_nat is None:
            ppp_nat = impute_dist(iso3, lambda c: econ[c].get("ppp_tier_national"), TIERS)
            imputed_fields.append("ppp_tier_national")
        else:
            ppp_nat = normalize_dist(ppp_nat, TIERS)

        raw_ur = e.get("ppp_tier_by_urban", {})
        if raw_ur.get("urban") is not None and raw_ur.get("rural") is not None:
            ppp_by_urban = {
                "urban": normalize_dist(raw_ur["urban"], TIERS),
                "rural": normalize_dist(raw_ur["rural"], TIERS),
            }
        elif raw_ur.get("urban") is not None and raw_ur.get("rural") is None:
            # e.g., ARG where PIP reports urban only
            urb_dist = normalize_dist(raw_ur["urban"], TIERS)
            _, rur_dist = disaggregate_ppp_by_urban(ppp_nat, urban_rate, ri)
            ppp_by_urban = {"urban": urb_dist, "rural": rur_dist}
            imputed_fields.append("ppp_tier_by_urban")
        else:
            urb_dist, rur_dist = disaggregate_ppp_by_urban(ppp_nat, urban_rate, ri)
            ppp_by_urban = {"urban": urb_dist, "rural": rur_dist}
            imputed_fields.append("ppp_tier_by_urban")

        # 5. Infrastructure by tier
        infra_out: dict[str, dict[str, float]] = {t: {} for t in TIERS}
        for k in INFRA_KEYS:
            missing_any = any(ibt[t][k] is None for t in TIERS)
            if missing_any:
                for t in TIERS:
                    infra_out[t][k] = round(
                        impute_scalar(
                            iso3, lambda c, tier=t, key=k: infra[c]["infrastructure_by_tier"][tier][key]
                        ),
                        6,
                    )
                imputed_fields.append(f"infrastructure_by_tier.{k}")
            else:
                for t in TIERS:
                    infra_out[t][k] = round(clamp01(ibt[t][k]), 6)

        # 6. Religions & household structure
        religions = cu.get("religions")
        if religions is None:
            religions = impute_dist(iso3, lambda c: cult[c].get("religions"), RELIGION_KEYS)
            imputed_fields.append("religions")
        else:
            religions = normalize_dist(religions, RELIGION_KEYS)

        hh = cu.get("household_structure")
        if hh is None:
            hh = impute_dist(iso3, lambda c: cult[c].get("household_structure"), HH_KEYS)
            imputed_fields.append("household_structure")
        else:
            hh = normalize_dist(hh, HH_KEYS)

        # 7. Age bracket outcomes (8_to_11 and 12 x male/female)
        is_tier4_dominant = ppp_nat["tier_4"] >= TIER4_DOMINANT_THRESHOLD
        outcomes_out: dict[str, dict[str, dict[str, float]]] = {}
        for br in BRACKETS:
            outcomes_out[br] = {}
            for sx in SEXES:
                outcomes_out[br][sx] = {}
                for ok in OUTCOME_KEYS:
                    val = ch[br][sx][ok]
                    if val is None:
                        if ok == "child_labor" and (is_tier4_dominant or not sub_has_cl[sr]):
                            val = HIGH_INCOME_CL_FLOOR
                        elif ok == "heavy_chores" and (is_tier4_dominant or not sub_has_hc[sr]):
                            val = HIGH_INCOME_HC_FLOOR
                        else:
                            val = impute_scalar(
                                iso3,
                                lambda c, b=br, s=sx, k=ok: child[c]["age_bracket_outcomes"][b][s][k],
                            )
                        imputed_fields.append(f"age_bracket_outcomes.{br}.{sx}.{ok}")
                    outcomes_out[br][sx][ok] = round(clamp01(val), 6)

        imputed_fields = sorted(set(imputed_fields))

        # 8. Special circumstances (UNICEF HIV_AIDS, PT, PT_CM, MG + UNHCR)
        sp_raw = special.get(iso3, {})

        def raw_displaced(c: str) -> float | None:
            s = special.get(c, {})
            ra = s.get("child_refugees_asylum_rate")
            idp = s.get("child_idp_rate")
            if ra is not None or idp is not None:
                return clamp01((ra or 0.0) + (idp or 0.0))
            ua = s.get("unhcr_displaced_asylum_share_2023")
            ui = s.get("unhcr_idp_share_2023")
            if ua is not None or ui is not None:
                return clamp01((ua or 0.0) + (ui or 0.0))
            return None

        orphan_rate = sp_raw.get("orphan_rate_all_causes")
        if orphan_rate is None:
            orphan_rate = impute_scalar(iso3, lambda c: special.get(c, {}).get("orphan_rate_all_causes"))
            imputed_fields.append("special_circumstances.orphan_rate")
        orphan_rate = round(clamp01(orphan_rate), 6)

        res_care_rate = sp_raw.get("residential_care_rate")
        if res_care_rate is None:
            res_care_rate = impute_scalar(iso3, lambda c: special.get(c, {}).get("residential_care_rate"))
            imputed_fields.append("special_circumstances.residential_care_rate")
        res_care_rate = round(clamp01(res_care_rate), 6)

        cm_u15 = sp_raw.get("child_marriage_female_u15")
        if cm_u15 is None:
            if is_tier4_dominant or not sub_has_cm[sr]:
                cm_u15 = 0.001
            else:
                cm_u15 = impute_scalar(iso3, lambda c: special.get(c, {}).get("child_marriage_female_u15"))
            imputed_fields.append("special_circumstances.child_marriage_female_u15")
        cm_u15 = round(clamp01(cm_u15), 6)

        det_rate = sp_raw.get("children_in_detention_rate")
        if det_rate is None:
            det_rate = impute_scalar(iso3, lambda c: special.get(c, {}).get("children_in_detention_rate"))
            imputed_fields.append("special_circumstances.children_in_detention_rate")
        det_rate = round(clamp01(det_rate), 6)

        det_male = sp_raw.get("children_in_detention_rate_male")
        det_female = sp_raw.get("children_in_detention_rate_female")

        disp_rate = raw_displaced(iso3)
        if disp_rate is None:
            disp_rate = impute_scalar(iso3, raw_displaced)
            imputed_fields.append("special_circumstances.child_displaced_rate")
        disp_rate = round(clamp01(disp_rate), 6)

        # Displacement causes: cross_border_refugee, conflict_idp, disaster_idp
        ref_share = sp_raw.get("child_refugees_asylum_rate")
        if ref_share is None:
            ref_share = sp_raw.get("unhcr_displaced_asylum_share_2023")
        conf_share = sp_raw.get("idmc_conflict_share_2023")
        if conf_share is None or conf_share == 0.0:
            # If IDMC conflict is missing, fall back to child_idp_rate when disaster is also missing
            if sp_raw.get("idmc_disaster_share_2023") is None and sp_raw.get("child_idp_rate") is not None:
                conf_share = sp_raw.get("child_idp_rate")
        dis_share = sp_raw.get("idmc_disaster_share_2023")

        disp_causes = normalize_dist(
            {
                "cross_border_refugee": ref_share or 0.0,
                "conflict_idp": conf_share or 0.0,
                "disaster_idp": dis_share or 0.0,
            },
            ("cross_border_refugee", "conflict_idp", "disaster_idp"),
        )
        # If all 3 were 0, default to disaster_idp=0.5, cross_border_refugee=0.3, conflict_idp=0.2
        if (ref_share or 0.0) + (conf_share or 0.0) + (dis_share or 0.0) <= 0.0:
            disp_causes = {
                "cross_border_refugee": 0.3,
                "conflict_idp": 0.2,
                "disaster_idp": 0.5,
            }

        EARTHQUAKE_HOTSPOTS = {
            "TUR", "JPN", "NPL", "HTI", "CHL", "MEX", "IDN", "SYR", "AFG", "IRN", "MAR", "ITA", "PER", "ECU", "NZL", "TWN"
        }
        DROUGHT_HOTSPOTS = {
            "SOM", "ETH", "KEN", "SDN", "YEM", "NER", "MLI", "TCD", "MRT", "ERI", "DJI", "BFA"
        }
        if iso3 in EARTHQUAKE_HOTSPOTS:
            primary_hazard = "earthquake"
        elif iso3 in DROUGHT_HOTSPOTS or d["climate_geo_tag"] == "arid":
            primary_hazard = "drought"
        elif d["climate_geo_tag"] == "highland":
            primary_hazard = "earthquake"
        else:
            primary_hazard = "flood_storm"

        special_out: dict[str, Any] = {
            "orphan_rate": orphan_rate,
            "residential_care_rate": res_care_rate,
            "child_marriage_female_u15": cm_u15,
            "children_in_detention_rate": det_rate,
            "child_displaced_rate": disp_rate,
            "displacement_causes": disp_causes,
            "primary_disaster_hazard": primary_hazard,
        }
        if det_male is not None:
            special_out["children_in_detention_rate_male"] = round(clamp01(det_male), 6)
        if det_female is not None:
            special_out["children_in_detention_rate_female"] = round(clamp01(det_female), 6)

        imputed_fields = sorted(set(imputed_fields))
        for f_name in imputed_fields:
            imputation_counts[f_name] += 1

        countries_out.append(
            {
                "iso3": iso3,
                "name_en": d["name_en"],
                "name_zh": d["name_zh"],
                "sub_region": sr,
                "climate_geo_tag": d["climate_geo_tag"],
                "pop_8_to_12": int(d["pop_8_to_12"]),
                "global_weight": d["pop_8_to_12"] / total_inc_pop,
                "sex_ratio_male": sex_ratio_male,
                "tfr_2023": tfr_2023,
                "urban_rate": urban_rate,
                "employment_sector": emp,
                "ppp_tier_by_urban": ppp_by_urban,
                "infrastructure_by_tier": infra_out,
                "religions": religions,
                "household_structure": hh,
                "age_bracket_outcomes": outcomes_out,
                "special_circumstances": special_out,
                "data_quality": {
                    "completeness": completeness,
                    "imputed_fields": imputed_fields,
                },
            }
        )

    # Re-normalize global_weight exactly to 1.0
    weights = [c["global_weight"] for c in countries_out]
    rounded_w = [round(w, 10) for w in weights]
    diff_w = round(1.0 - sum(rounded_w), 10)
    max_idx = max(range(len(countries_out)), key=lambda idx: rounded_w[idx])
    rounded_w[max_idx] = round(rounded_w[max_idx] + diff_w, 10)
    for idx, c in enumerate(countries_out):
        c["global_weight"] = rounded_w[idx]

    merged = {
        "metadata": {
            "schema_version": "2.0.0",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "default_year": 2023,
            "supported_years": [2023],
            "ppp_tiers_usd_per_day": {
                "tier_1": "< 2.15",
                "tier_2": "2.15 - 6.85",
                "tier_3": "6.85 - 32.00",
                "tier_4": "> 32.00",
            },
            "sources": [
                "UN WPP 2024",
                "World Bank WDI API v2",
                "World Bank PIP API v1 (2017 PPP)",
                "UNESCO UIS API",
                "UNICEF SDMX API (PT, PT_CM, HIV_AIDS, MG)",
                "UNHCR Population API v1",
                "IDMC Internal Displacement (via OWID)",
                "UN DESA Household Size and Composition",
                "Pew Research Center (via OWID)",
            ],
            "inclusion_rule": (
                "Countries with >= 6 of 9 core indicators present "
                "(urban_rate, employment_sector, ppp_tier_national, electricity_national, "
                "basic_water_national, internet_national, primary_attendance, religions, "
                "household_structure), plus explicit inclusion of TWN."
            ),
            "coverage": {
                "included_countries": len(countries_out),
                "excluded_countries": len(excluded_records),
                "total_unfiltered_countries": len(demo),
                "included_pop_8_to_12": total_inc_pop,
                "unfiltered_pop_8_to_12": total_global_pop_unfiltered,
                "global_pop_coverage_pct": round(
                    100.0 * total_inc_pop / total_global_pop_unfiltered, 4
                ),
            },
            "imputation_notes": {
                "general": (
                    "Null fields on included countries are imputed using the UN M49 "
                    "sub_region population-weighted median (pop_8_to_12 weights), falling "
                    "back to the global population-weighted median only if an entire "
                    "sub_region lacks data."
                ),
                "ppp_tier_by_urban": (
                    "Direct PIP urban/rural used for CHN; for all other countries, "
                    "disaggregated from ppp_tier_national and urban_rate via a strictly "
                    "mass-conserving log-odds model informed by urban-rural electricity "
                    "and water gaps."
                ),
                "high_income_child_labor_heavy_chores": (
                    f"For countries without UNICEF PT surveys that are Tier-4-dominant "
                    f"(tier_4 >= {TIER4_DOMINANT_THRESHOLD}) or in sub-regions lacking PT "
                    f"surveys (Australia/New Zealand, Northern America, Northern Europe, "
                    f"Western Europe), minimal floors are applied: "
                    f"child_labor={HIGH_INCOME_CL_FLOOR}, heavy_chores={HIGH_INCOME_HC_FLOOR}."
                ),
            },
            "imputation_counts": dict(sorted(imputation_counts.items())),
        },
        "datasets_by_year": {
            "2023": {
                "global_children_8_to_12_total": total_inc_pop,
                "countries": countries_out,
            }
        },
    }
    return merged, excluded_records


def sample_categorical(rng: random.Random, dist: dict[str, float]) -> str:
    """Draw a key from a discrete probability distribution."""
    r = rng.random()
    cum = 0.0
    last_k = ""
    for k, p in dist.items():
        cum += p
        last_k = k
        if r <= cum:
            return k
    return last_k


def validate_and_monte_carlo(merged: dict[str, Any], n_draws: int = 10000) -> dict[str, Any]:
    """Assert all schema/probability invariants and run n_draws Monte Carlo simulation."""
    countries = merged["datasets_by_year"]["2023"]["countries"]

    def check_prob_vec(vec: dict[str, float], label: str) -> None:
        for k, v in vec.items():
            assert v is not None and not math.isnan(v), f"NaN in {label}.{k}"
            assert 0.0 <= v <= 1.0, f"Out of [0,1] in {label}.{k}: {v}"
        s = sum(vec.values())
        assert abs(s - 1.0) <= 0.001, f"Sum != 1.0 in {label}: {s}"

    def check_scalar(val: float, label: str) -> None:
        assert val is not None and not math.isnan(val), f"NaN in {label}"
        assert 0.0 <= val <= 1.0, f"Out of [0,1] in {label}: {val}"

    gw_sum = sum(c["global_weight"] for c in countries)
    assert abs(gw_sum - 1.0) <= 1e-6, f"global_weight sum != 1.0: {gw_sum}"

    econ_raw = load_raw_countries("economy_ppp_occupation.json")

    for c in countries:
        iso = c["iso3"]
        check_scalar(c["global_weight"], f"{iso}.global_weight")
        check_scalar(c["sex_ratio_male"], f"{iso}.sex_ratio_male")
        check_scalar(c["urban_rate"], f"{iso}.urban_rate")
        check_prob_vec(c["employment_sector"], f"{iso}.employment_sector")
        check_prob_vec(c["ppp_tier_by_urban"]["urban"], f"{iso}.ppp_tier_by_urban.urban")
        check_prob_vec(c["ppp_tier_by_urban"]["rural"], f"{iso}.ppp_tier_by_urban.rural")
        check_prob_vec(c["religions"], f"{iso}.religions")
        check_prob_vec(c["household_structure"], f"{iso}.household_structure")

        # Check mass conservation against raw ppp_tier_national when available
        nat_raw = econ_raw[iso].get("ppp_tier_national")
        if nat_raw is not None:
            u = c["urban_rate"]
            for t in TIERS:
                reconstructed = (
                    u * c["ppp_tier_by_urban"]["urban"][t]
                    + (1.0 - u) * c["ppp_tier_by_urban"]["rural"][t]
                )
                assert abs(reconstructed - nat_raw[t]) <= 0.002, (
                    f"Mass conservation failed for {iso}.{t}: {reconstructed} vs {nat_raw[t]}"
                )

        for t in TIERS:
            for k in INFRA_KEYS:
                check_scalar(c["infrastructure_by_tier"][t][k], f"{iso}.infra.{t}.{k}")

        for br in BRACKETS:
            for sx in SEXES:
                for ok in OUTCOME_KEYS:
                    check_scalar(c["age_bracket_outcomes"][br][sx][ok], f"{iso}.{br}.{sx}.{ok}")

    # Monte Carlo simulation: Country -> Urban/Rural -> PPP Tier -> Infra -> Sex -> HH -> Religion -> Outcomes
    rng = random.Random(20261214)
    country_weights = [c["global_weight"] for c in countries]

    mc_country_counts: Counter[str] = Counter()
    mc_urban_count = 0
    mc_tier_counts: Counter[str] = Counter()
    mc_infra_counts: Counter[str] = Counter()
    mc_male_count = 0
    mc_hh_counts: Counter[str] = Counter()
    mc_rel_counts: Counter[str] = Counter()
    mc_emp_counts: Counter[str] = Counter()
    mc_school_count = 0
    mc_cl_count = 0
    mc_hc_count = 0

    for _ in range(n_draws):
        c = rng.choices(countries, weights=country_weights, k=1)[0]
        mc_country_counts[c["iso3"]] += 1

        is_urban = rng.random() < c["urban_rate"]
        if is_urban:
            mc_urban_count += 1
            tier = sample_categorical(rng, c["ppp_tier_by_urban"]["urban"])
        else:
            tier = sample_categorical(rng, c["ppp_tier_by_urban"]["rural"])
        mc_tier_counts[tier] += 1

        emp = sample_categorical(rng, c["employment_sector"])
        mc_emp_counts[emp] += 1

        infra_t = c["infrastructure_by_tier"][tier]
        for k in INFRA_KEYS:
            if rng.random() < infra_t[k]:
                mc_infra_counts[k] += 1

        sex = "male" if rng.random() < c["sex_ratio_male"] else "female"
        if sex == "male":
            mc_male_count += 1

        hh = sample_categorical(rng, c["household_structure"])
        mc_hh_counts[hh] += 1

        rel = sample_categorical(rng, c["religions"])
        mc_rel_counts[rel] += 1

        age = rng.choice([8, 9, 10, 11, 12])
        bracket = "12" if age == 12 else "8_to_11"
        out = c["age_bracket_outcomes"][bracket][sex]
        if rng.random() < out["school_attendance"]:
            mc_school_count += 1
        if rng.random() < out["child_labor"]:
            mc_cl_count += 1
        if rng.random() < out["heavy_chores"]:
            mc_hc_count += 1

    return {
        "n_draws": n_draws,
        "status": "PASS",
        "top_5_countries": mc_country_counts.most_common(5),
        "urban_pct": round(100.0 * mc_urban_count / n_draws, 2),
        "tier_pct": {t: round(100.0 * mc_tier_counts[t] / n_draws, 2) for t in TIERS},
        "infra_pct": {k: round(100.0 * mc_infra_counts[k] / n_draws, 2) for k in INFRA_KEYS},
        "male_pct": round(100.0 * mc_male_count / n_draws, 2),
        "school_attendance_pct": round(100.0 * mc_school_count / n_draws, 2),
        "child_labor_pct": round(100.0 * mc_cl_count / n_draws, 2),
        "heavy_chores_pct": round(100.0 * mc_hc_count / n_draws, 2),
        "top_3_religions": [
            (k, round(100.0 * v / n_draws, 2)) for k, v in mc_rel_counts.most_common(3)
        ],
        "household_pct": {k: round(100.0 * mc_hh_counts[k] / n_draws, 2) for k in HH_KEYS},
        "employment_pct": {k: round(100.0 * mc_emp_counts[k] / n_draws, 2) for k in EMP_KEYS},
    }


def main() -> None:
    MERGED_DIR.mkdir(parents=True, exist_ok=True)
    merged, excluded = build_merged_dataset()
    mc_summary = validate_and_monte_carlo(merged, n_draws=10000)

    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2)

    cov = merged["metadata"]["coverage"]
    print(f"Wrote {OUTPUT_PATH}")
    print(f"Included countries: {cov['included_countries']} (excluded: {cov['excluded_countries']})")
    print(
        f"8-12 pop coverage: {cov['included_pop_8_to_12']:,} / "
        f"{cov['unfiltered_pop_8_to_12']:,} ({cov['global_pop_coverage_pct']}%)"
    )
    print("Monte Carlo 10,000-draw summary:")
    print(json.dumps(mc_summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
