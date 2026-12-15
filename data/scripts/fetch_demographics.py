#!/usr/bin/env python3
"""
Fetch and process UN World Population Prospects (WPP) 2024 data for 2023
to build the Master Country Registry (demographics.json) for One-Day-Kids.

Outputs:
  - data/raw/demographics.json
"""

from __future__ import annotations

import csv
import gzip
import json
import math
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
CACHE_DIR = BASE_DIR / "data" / "cache"
OUTPUT_PATH = BASE_DIR / "data" / "raw" / "demographics.json"

WPP_SINGLE_AGE_URL = (
    "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/"
    "CSV_FILES/WPP2024_Population1JanuaryBySingleAgeSex_Medium_1950-2023.csv.gz"
)
WPP_INDICATORS_URL = (
    "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/"
    "CSV_FILES/WPP2024_Demographic_Indicators_Medium.csv.gz"
)

WPP_SINGLE_AGE_FILE = CACHE_DIR / "WPP2024_Population1JanuaryBySingleAgeSex_Medium_1950-2023.csv.gz"
WPP_INDICATORS_FILE = CACHE_DIR / "WPP2024_Demographic_Indicators_Medium.csv.gz"

TARGET_YEAR = "2023"
TARGET_AGES = {"8", "9", "10", "11", "12"}

CLIMATE_GEO_ENUM = [
    "tropical_wet",
    "tropical_dry",
    "arid",
    "temperate",
    "mediterranean",
    "continental_cold",
    "highland",
]

# Traditional Chinese (zh-Hant) names for all 237 UN WPP 2024 countries/territories.
NAME_ZH_MAP: dict[str, str] = {
    "ABW": "阿魯巴",
    "AFG": "阿富汗",
    "AGO": "安哥拉",
    "AIA": "安圭拉",
    "ALB": "阿爾巴尼亞",
    "AND": "安道爾",
    "ARE": "阿拉伯聯合大公國",
    "ARG": "阿根廷",
    "ARM": "亞美尼亞",
    "ASM": "美屬薩摩亞",
    "ATG": "安地卡及巴布達",
    "AUS": "澳洲",
    "AUT": "奧地利",
    "AZE": "亞塞拜然",
    "BDI": "蒲隆地",
    "BEL": "比利時",
    "BEN": "貝南",
    "BES": "荷屬加勒比區",
    "BFA": "布吉納法索",
    "BGD": "孟加拉",
    "BGR": "保加利亞",
    "BHR": "巴林",
    "BHS": "巴哈馬",
    "BIH": "波士尼亞與赫塞哥維納",
    "BLM": "聖巴瑟米",
    "BLR": "白俄羅斯",
    "BLZ": "貝里斯",
    "BMU": "百慕達",
    "BOL": "玻利維亞",
    "BRA": "巴西",
    "BRB": "巴貝多",
    "BRN": "汶萊",
    "BTN": "不丹",
    "BWA": "波札那",
    "CAF": "中非共和國",
    "CAN": "加拿大",
    "CHE": "瑞士",
    "CHL": "智利",
    "CHN": "中國",
    "CIV": "象牙海岸",
    "CMR": "喀麥隆",
    "COD": "剛果民主共和國",
    "COG": "剛果共和國",
    "COK": "庫克群島",
    "COL": "哥倫比亞",
    "COM": "葛摩",
    "CPV": "維德角",
    "CRI": "哥斯大黎加",
    "CUB": "古巴",
    "CUW": "古拉索",
    "CYM": "開曼群島",
    "CYP": "賽普勒斯",
    "CZE": "捷克",
    "DEU": "德國",
    "DJI": "吉布地",
    "DMA": "多米尼克",
    "DNK": "丹麥",
    "DOM": "多明尼加",
    "DZA": "阿爾及利亞",
    "ECU": "厄瓜多",
    "EGY": "埃及",
    "ERI": "厄利垂亞",
    "ESH": "西撒哈拉",
    "ESP": "西班牙",
    "EST": "愛沙尼亞",
    "ETH": "衣索比亞",
    "FIN": "芬蘭",
    "FJI": "斐濟",
    "FLK": "福克蘭群島",
    "FRA": "法國",
    "FRO": "法羅群島",
    "FSM": "密克羅尼西亞聯邦",
    "GAB": "加彭",
    "GBR": "英國",
    "GEO": "喬治亞",
    "GGY": "根西",
    "GHA": "迦納",
    "GIB": "直布羅陀",
    "GIN": "幾內亞",
    "GLP": "瓜地洛普",
    "GMB": "甘比亞",
    "GNB": "幾內亞比索",
    "GNQ": "赤道幾內亞",
    "GRC": "希臘",
    "GRD": "格瑞那達",
    "GRL": "格陵蘭",
    "GTM": "瓜地馬拉",
    "GUF": "法屬圭亞那",
    "GUM": "關島",
    "GUY": "蓋亞那",
    "HKG": "香港",
    "HND": "宏都拉斯",
    "HRV": "克羅埃西亞",
    "HTI": "海地",
    "HUN": "匈牙利",
    "IDN": "印尼",
    "IMN": "曼島",
    "IND": "印度",
    "IRL": "愛爾蘭",
    "IRN": "伊朗",
    "IRQ": "伊拉克",
    "ISL": "冰島",
    "ISR": "以色列",
    "ITA": "義大利",
    "JAM": "牙買加",
    "JEY": "澤西",
    "JOR": "約旦",
    "JPN": "日本",
    "KAZ": "哈薩克",
    "KEN": "肯亞",
    "KGZ": "吉爾吉斯",
    "KHM": "柬埔寨",
    "KIR": "吉里巴斯",
    "KNA": "聖克里斯多福及尼維斯",
    "KOR": "南韓",
    "KWT": "科威特",
    "LAO": "寮國",
    "LBN": "黎巴嫩",
    "LBR": "賴比瑞亞",
    "LBY": "利比亞",
    "LCA": "聖露西亞",
    "LIE": "列支敦斯登",
    "LKA": "斯里蘭卡",
    "LSO": "賴索托",
    "LTU": "立陶宛",
    "LUX": "盧森堡",
    "LVA": "拉脫維亞",
    "MAC": "澳門",
    "MAF": "法屬聖馬丁",
    "MAR": "摩洛哥",
    "MCO": "摩納哥",
    "MDA": "摩爾多瓦",
    "MDG": "馬達加斯加",
    "MDV": "馬爾地夫",
    "MEX": "墨西哥",
    "MHL": "馬紹爾群島",
    "MKD": "北馬其頓",
    "MLI": "馬利",
    "MLT": "馬爾他",
    "MMR": "緬甸",
    "MNE": "蒙特內哥羅",
    "MNG": "蒙古",
    "MNP": "北馬利安納群島",
    "MOZ": "莫三比克",
    "MRT": "茅利塔尼亞",
    "MSR": "蒙哲臘",
    "MTQ": "馬丁尼克",
    "MUS": "模里西斯",
    "MWI": "馬拉威",
    "MYS": "馬來西亞",
    "MYT": "馬約特",
    "NAM": "納米比亞",
    "NCL": "新喀里多尼亞",
    "NER": "尼日",
    "NGA": "奈及利亞",
    "NIC": "尼加拉瓜",
    "NIU": "紐埃",
    "NLD": "荷蘭",
    "NOR": "挪威",
    "NPL": "尼泊爾",
    "NRU": "諾魯",
    "NZL": "紐西蘭",
    "OMN": "阿曼",
    "PAK": "巴基斯坦",
    "PAN": "巴拿馬",
    "PER": "秘魯",
    "PHL": "菲律賓",
    "PLW": "帛琉",
    "PNG": "巴布亞紐幾內亞",
    "POL": "波蘭",
    "PRI": "波多黎各",
    "PRK": "北韓",
    "PRT": "葡萄牙",
    "PRY": "巴拉圭",
    "PSE": "巴勒斯坦",
    "PYF": "法屬玻里尼西亞",
    "QAT": "卡達",
    "REU": "留尼旺",
    "ROU": "羅馬尼亞",
    "RUS": "俄羅斯",
    "RWA": "盧安達",
    "SAU": "沙烏地阿拉伯",
    "SDN": "蘇丹",
    "SEN": "塞內加爾",
    "SGP": "新加坡",
    "SHN": "聖赫勒拿",
    "SLB": "索羅門群島",
    "SLE": "獅子山",
    "SLV": "薩爾瓦多",
    "SMR": "聖馬利諾",
    "SOM": "索馬利亞",
    "SPM": "聖皮埃與密克隆群島",
    "SRB": "塞爾維亞",
    "SSD": "南蘇丹",
    "STP": "聖多美普林西比",
    "SUR": "蘇利南",
    "SVK": "斯洛伐克",
    "SVN": "斯洛維尼亞",
    "SWE": "瑞典",
    "SWZ": "史瓦帝尼",
    "SXM": "荷屬聖馬丁",
    "SYC": "塞席爾",
    "SYR": "敘利亞",
    "TCA": "土克斯及開科斯群島",
    "TCD": "查德",
    "TGO": "多哥",
    "THA": "泰國",
    "TJK": "塔吉克",
    "TKL": "托克勞",
    "TKM": "土庫曼",
    "TLS": "東帝汶",
    "TON": "東加",
    "TTO": "千里達及托巴哥",
    "TUN": "突尼西亞",
    "TUR": "土耳其",
    "TUV": "吐瓦魯",
    "TWN": "台灣",
    "TZA": "坦尚尼亞",
    "UGA": "烏干達",
    "UKR": "烏克蘭",
    "URY": "烏拉圭",
    "USA": "美國",
    "UZB": "烏茲別克",
    "VAT": "梵蒂岡",
    "VCT": "聖文森及格瑞那丁",
    "VEN": "委內瑞拉",
    "VGB": "英屬維京群島",
    "VIR": "美屬維京群島",
    "VNM": "越南",
    "VUT": "萬那杜",
    "WLF": "瓦利斯和富圖納",
    "WSM": "薩摩亞",
    "XKX": "科索沃",
    "YEM": "葉門",
    "ZAF": "南非",
    "ZMB": "尚比亞",
    "ZWE": "辛巴威",
}

# Primary populated-area Köppen-Geiger climate mapping (7-value enum).
CLIMATE_GEO_TAG_MAP: dict[str, str] = {
    "ABW": "arid",
    "AFG": "arid",
    "AGO": "tropical_dry",
    "AIA": "tropical_dry",
    "ALB": "mediterranean",
    "AND": "highland",
    "ARE": "arid",
    "ARG": "temperate",
    "ARM": "highland",
    "ASM": "tropical_wet",
    "ATG": "tropical_dry",
    "AUS": "temperate",
    "AUT": "continental_cold",
    "AZE": "arid",
    "BDI": "highland",
    "BEL": "temperate",
    "BEN": "tropical_dry",
    "BES": "arid",
    "BFA": "tropical_dry",
    "BGD": "tropical_wet",
    "BGR": "continental_cold",
    "BHR": "arid",
    "BHS": "tropical_dry",
    "BIH": "temperate",
    "BLM": "tropical_dry",
    "BLR": "continental_cold",
    "BLZ": "tropical_wet",
    "BMU": "temperate",
    "BOL": "highland",
    "BRA": "tropical_wet",
    "BRB": "tropical_dry",
    "BRN": "tropical_wet",
    "BTN": "highland",
    "BWA": "arid",
    "CAF": "tropical_dry",
    "CAN": "continental_cold",
    "CHE": "temperate",
    "CHL": "mediterranean",
    "CHN": "temperate",
    "CIV": "tropical_wet",
    "CMR": "tropical_wet",
    "COD": "tropical_wet",
    "COG": "tropical_wet",
    "COK": "tropical_wet",
    "COL": "tropical_wet",
    "COM": "tropical_wet",
    "CPV": "arid",
    "CRI": "tropical_wet",
    "CUB": "tropical_dry",
    "CUW": "arid",
    "CYM": "tropical_dry",
    "CYP": "mediterranean",
    "CZE": "continental_cold",
    "DEU": "temperate",
    "DJI": "arid",
    "DMA": "tropical_wet",
    "DNK": "temperate",
    "DOM": "tropical_dry",
    "DZA": "mediterranean",
    "ECU": "highland",
    "EGY": "arid",
    "ERI": "arid",
    "ESH": "arid",
    "ESP": "mediterranean",
    "EST": "continental_cold",
    "ETH": "highland",
    "FIN": "continental_cold",
    "FJI": "tropical_wet",
    "FLK": "temperate",
    "FRA": "temperate",
    "FRO": "temperate",
    "FSM": "tropical_wet",
    "GAB": "tropical_wet",
    "GBR": "temperate",
    "GEO": "temperate",
    "GGY": "temperate",
    "GHA": "tropical_dry",
    "GIB": "mediterranean",
    "GIN": "tropical_dry",
    "GLP": "tropical_wet",
    "GMB": "tropical_dry",
    "GNB": "tropical_dry",
    "GNQ": "tropical_wet",
    "GRC": "mediterranean",
    "GRD": "tropical_wet",
    "GRL": "continental_cold",
    "GTM": "highland",
    "GUF": "tropical_wet",
    "GUM": "tropical_wet",
    "GUY": "tropical_wet",
    "HKG": "temperate",
    "HND": "tropical_dry",
    "HRV": "mediterranean",
    "HTI": "tropical_dry",
    "HUN": "continental_cold",
    "IDN": "tropical_wet",
    "IMN": "temperate",
    "IND": "tropical_dry",
    "IRL": "temperate",
    "IRN": "arid",
    "IRQ": "arid",
    "ISL": "continental_cold",
    "ISR": "mediterranean",
    "ITA": "mediterranean",
    "JAM": "tropical_dry",
    "JEY": "temperate",
    "JOR": "arid",
    "JPN": "temperate",
    "KAZ": "continental_cold",
    "KEN": "highland",
    "KGZ": "highland",
    "KHM": "tropical_dry",
    "KIR": "tropical_wet",
    "KNA": "tropical_dry",
    "KOR": "temperate",
    "KWT": "arid",
    "LAO": "tropical_dry",
    "LBN": "mediterranean",
    "LBR": "tropical_wet",
    "LBY": "arid",
    "LCA": "tropical_wet",
    "LIE": "temperate",
    "LKA": "tropical_wet",
    "LSO": "highland",
    "LTU": "continental_cold",
    "LUX": "temperate",
    "LVA": "continental_cold",
    "MAC": "temperate",
    "MAF": "tropical_dry",
    "MAR": "mediterranean",
    "MCO": "mediterranean",
    "MDA": "continental_cold",
    "MDG": "tropical_dry",
    "MDV": "tropical_wet",
    "MEX": "highland",
    "MHL": "tropical_wet",
    "MKD": "temperate",
    "MLI": "arid",
    "MLT": "mediterranean",
    "MMR": "tropical_dry",
    "MNE": "mediterranean",
    "MNG": "continental_cold",
    "MNP": "tropical_wet",
    "MOZ": "tropical_dry",
    "MRT": "arid",
    "MSR": "tropical_dry",
    "MTQ": "tropical_wet",
    "MUS": "tropical_wet",
    "MWI": "tropical_dry",
    "MYS": "tropical_wet",
    "MYT": "tropical_dry",
    "NAM": "arid",
    "NCL": "tropical_dry",
    "NER": "arid",
    "NGA": "tropical_dry",
    "NIC": "tropical_dry",
    "NIU": "tropical_wet",
    "NLD": "temperate",
    "NOR": "continental_cold",
    "NPL": "highland",
    "NRU": "tropical_wet",
    "NZL": "temperate",
    "OMN": "arid",
    "PAK": "arid",
    "PAN": "tropical_wet",
    "PER": "arid",
    "PHL": "tropical_wet",
    "PLW": "tropical_wet",
    "PNG": "tropical_wet",
    "POL": "continental_cold",
    "PRI": "tropical_wet",
    "PRK": "continental_cold",
    "PRT": "mediterranean",
    "PRY": "temperate",
    "PSE": "mediterranean",
    "PYF": "tropical_wet",
    "QAT": "arid",
    "REU": "tropical_wet",
    "ROU": "continental_cold",
    "RUS": "continental_cold",
    "RWA": "highland",
    "SAU": "arid",
    "SDN": "arid",
    "SEN": "arid",
    "SGP": "tropical_wet",
    "SHN": "temperate",
    "SLB": "tropical_wet",
    "SLE": "tropical_wet",
    "SLV": "tropical_dry",
    "SMR": "mediterranean",
    "SOM": "arid",
    "SPM": "continental_cold",
    "SRB": "continental_cold",
    "SSD": "tropical_dry",
    "STP": "tropical_wet",
    "SUR": "tropical_wet",
    "SVK": "continental_cold",
    "SVN": "temperate",
    "SWE": "continental_cold",
    "SWZ": "temperate",
    "SXM": "tropical_dry",
    "SYC": "tropical_wet",
    "SYR": "arid",
    "TCA": "tropical_dry",
    "TCD": "arid",
    "TGO": "tropical_dry",
    "THA": "tropical_dry",
    "TJK": "highland",
    "TKL": "tropical_wet",
    "TKM": "arid",
    "TLS": "tropical_dry",
    "TON": "tropical_wet",
    "TTO": "tropical_wet",
    "TUN": "mediterranean",
    "TUR": "mediterranean",
    "TUV": "tropical_wet",
    "TWN": "temperate",
    "TZA": "tropical_dry",
    "UGA": "tropical_dry",
    "UKR": "continental_cold",
    "URY": "temperate",
    "USA": "temperate",
    "UZB": "arid",
    "VAT": "mediterranean",
    "VCT": "tropical_wet",
    "VEN": "tropical_dry",
    "VGB": "tropical_dry",
    "VIR": "tropical_dry",
    "VNM": "tropical_dry",
    "VUT": "tropical_wet",
    "WLF": "tropical_wet",
    "WSM": "tropical_wet",
    "XKX": "temperate",
    "YEM": "arid",
    "ZAF": "temperate",
    "ZMB": "tropical_dry",
    "ZWE": "tropical_dry",
}


def ensure_cached(url: str, dest: Path) -> None:
    """Download URL to dest if it does not already exist."""
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, dest)


def load_indicators() -> tuple[dict[str, dict], dict[str, str]]:
    """
    Parse WPP2024_Demographic_Indicators_Medium.csv.gz for 2023.
    Returns (country_indicators_by_iso3, subregion_name_by_loc_id).
    """
    loc_by_id: dict[str, str] = {}
    indicators: dict[str, dict] = {}

    with gzip.open(WPP_INDICATORS_FILE, "rt", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if row["Time"] != TARGET_YEAR or row["Variant"] != "Medium":
                continue
            loc_id = row["LocID"].strip()
            if row["LocTypeName"].strip() == "Subregion":
                loc_by_id[loc_id] = row["Location"].strip()

            iso3 = row["ISO3_code"].strip().upper()
            if not iso3:
                continue

            indicators[iso3] = {
                "name_en": row["Location"].strip(),
                "parent_id": row["ParentID"].strip(),
                "tfr_2023": float(row["TFR"]),
                "total_pop_2023": round(float(row["TPopulation1July"]) * 1000.0),
            }

    # WPP 2024 uses ParentID 918 for Northern America (UN M49 021), which has no Subregion row.
    loc_by_id.setdefault("918", "Northern America")
    return indicators, loc_by_id


def load_single_age_8_to_12() -> dict[str, dict[str, float]]:
    """
    Parse WPP2024_Population1JanuaryBySingleAgeSex_Medium_1950-2023.csv.gz
    for Time == 2023 and AgeGrp in {8, 9, 10, 11, 12}.
    """
    pop_by_iso3: dict[str, dict[str, float]] = defaultdict(lambda: {"male": 0.0, "female": 0.0, "rows": 0})

    with gzip.open(WPP_SINGLE_AGE_FILE, "rt", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if row["Time"] != TARGET_YEAR or row["Variant"] != "Medium":
                continue
            iso3 = row["ISO3_code"].strip().upper()
            if not iso3 or row["AgeGrp"] not in TARGET_AGES:
                continue

            pop_by_iso3[iso3]["male"] += float(row["PopMale"]) * 1000.0
            pop_by_iso3[iso3]["female"] += float(row["PopFemale"]) * 1000.0
            pop_by_iso3[iso3]["rows"] += 1

    return pop_by_iso3


def build_demographics() -> dict:
    """Assemble and validate the demographics dataset."""
    ensure_cached(WPP_SINGLE_AGE_URL, WPP_SINGLE_AGE_FILE)
    ensure_cached(WPP_INDICATORS_URL, WPP_INDICATORS_FILE)

    indicators, loc_by_id = load_indicators()
    single_age = load_single_age_8_to_12()

    if set(indicators.keys()) != set(single_age.keys()):
        missing_in_age = set(indicators.keys()) - set(single_age.keys())
        missing_in_ind = set(single_age.keys()) - set(indicators.keys())
        raise ValueError(f"ISO3 mismatch: missing_in_age={missing_in_age}, missing_in_ind={missing_in_ind}")

    countries: dict[str, dict] = {}
    global_children_total = 0

    for iso3 in sorted(indicators.keys()):
        ind = indicators[iso3]
        age_data = single_age[iso3]
        if age_data["rows"] != len(TARGET_AGES):
            raise ValueError(f"{iso3} has {age_data['rows']} age rows, expected {len(TARGET_AGES)}")

        if iso3 not in NAME_ZH_MAP:
            raise KeyError(f"Missing Traditional Chinese name for {iso3}")
        if iso3 not in CLIMATE_GEO_TAG_MAP:
            raise KeyError(f"Missing climate_geo_tag for {iso3}")
        climate_tag = CLIMATE_GEO_TAG_MAP[iso3]
        if climate_tag not in CLIMATE_GEO_ENUM:
            raise ValueError(f"Invalid climate_geo_tag {climate_tag} for {iso3}")

        sub_region = loc_by_id.get(ind["parent_id"])
        if not sub_region:
            raise ValueError(f"Unknown ParentID {ind['parent_id']} for {iso3}")

        pop_male = round(age_data["male"])
        pop_female = round(age_data["female"])
        pop_total = pop_male + pop_female
        global_children_total += pop_total

        countries[iso3] = {
            "iso3": iso3,
            "name_en": ind["name_en"],
            "name_zh": NAME_ZH_MAP[iso3],
            "sub_region": sub_region,
            "climate_geo_tag": climate_tag,
            "source_years": {
                "pop_8_to_12": 2023,
                "tfr_2023": 2023,
                "total_pop_2023": 2023,
            },
            "pop_8_to_12": pop_total,
            "pop_8_to_12_male": pop_male,
            "pop_8_to_12_female": pop_female,
            "global_weight": 0.0,  # populated below
            "sex_ratio_male": round(pop_male / pop_total, 6) if pop_total > 0 else 0.0,
            "tfr_2023": round(ind["tfr_2023"], 4),
            "total_pop_2023": ind["total_pop_2023"],
        }

    for entry in countries.values():
        entry["global_weight"] = round(entry["pop_8_to_12"] / global_children_total, 10)

    payload = {
        "provenance": {
            "domain": "demographics",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "reference_year": 2023,
            "country_count": len(countries),
            "global_children_8_to_12_total": global_children_total,
            "climate_geo_tag_enum": CLIMATE_GEO_ENUM,
            "sources": [
                {
                    "name": "UN World Population Prospects 2024 - Population on 1 January by single age and sex (Medium)",
                    "url": WPP_SINGLE_AGE_URL,
                    "notes": "Filtered Time == 2023, Variant == Medium, AgeGrp in {8, 9, 10, 11, 12}; values multiplied by 1000.",
                },
                {
                    "name": "UN World Population Prospects 2024 - Demographic Indicators (Medium)",
                    "url": WPP_INDICATORS_URL,
                    "notes": "Filtered Time == 2023, Variant == Medium; extracted TFR, TPopulation1July (* 1000), and UN M49 sub-region.",
                },
            ],
            "notes": (
                "Master Country Registry keyed by uppercase ISO-3166-1 alpha-3. "
                "Includes all 237 countries/territories with non-empty ISO3_code in UN WPP 2024; "
                "regional aggregates excluded."
            ),
        },
        "countries": countries,
    }
    return payload


def run_sanity_checks(payload: dict) -> None:
    """Validate country coverage, weight normalization, and numeric integrity."""
    countries = payload["countries"]
    count = len(countries)
    assert 180 <= count <= 237, f"Unexpected country count: {count}"

    required_iso3 = {"CHN", "IND", "USA", "TWN", "NGA", "BRA", "ETH", "JPN", "DEU"}
    missing = required_iso3 - set(countries.keys())
    assert not missing, f"Missing required countries: {missing}"

    weight_sum = sum(c["global_weight"] for c in countries.values())
    assert abs(weight_sum - 1.0) <= 0.0001, f"global_weight sum {weight_sum} out of tolerance"

    numeric_fields = [
        "pop_8_to_12",
        "pop_8_to_12_male",
        "pop_8_to_12_female",
        "global_weight",
        "sex_ratio_male",
        "tfr_2023",
        "total_pop_2023",
    ]
    for iso3, c in countries.items():
        assert c["name_en"] and c["name_zh"] and c["sub_region"], f"Empty metadata in {iso3}"
        assert c["climate_geo_tag"] in CLIMATE_GEO_ENUM, f"Bad climate tag in {iso3}"
        for field in numeric_fields:
            val = c[field]
            assert val is not None and not math.isnan(val) and val >= 0, f"Invalid {field}={val} in {iso3}"
        assert c["pop_8_to_12"] == c["pop_8_to_12_male"] + c["pop_8_to_12_female"], f"Pop sum mismatch in {iso3}"


def main() -> None:
    payload = build_demographics()
    run_sanity_checks(payload)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    countries = payload["countries"]
    prov = payload["provenance"]
    weight_sum = sum(c["global_weight"] for c in countries.values())
    print(f"Wrote {OUTPUT_PATH}")
    print(f"Country count: {prov['country_count']}")
    print(f"global_children_8_to_12_total: {prov['global_children_8_to_12_total']:,}")
    print(f"sum(global_weight): {weight_sum:.10f}")
    print("\nSpot checks:")
    for iso3 in ["CHN", "IND", "USA", "TWN", "NGA"]:
        c = countries[iso3]
        print(
            f"  {iso3} ({c['name_zh']} / {c['sub_region']} / {c['climate_geo_tag']}): "
            f"pop_8_to_12={c['pop_8_to_12']:,}, weight={c['global_weight']:.6f}, "
            f"sex_ratio_male={c['sex_ratio_male']:.4f}, tfr_2023={c['tfr_2023']:.3f}, "
            f"total_pop_2023={c['total_pop_2023']:,}"
        )


if __name__ == "__main__":
    main()
