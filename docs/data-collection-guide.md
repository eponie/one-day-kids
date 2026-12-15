# 多 Agent 官方資料蒐集指南（Data Collection Guide v1.0）

> **適用專案**：世界上的某個 $X$ 歲小孩的一天（依據 [plan-20261214-02.md](file:///Users/enid/Documents/vibe/one-day-kids/plan-20261214-02.md)）  
> **文件目的**：作為管理者分派多個資料蒐集 Agent 的標準作業規範（SOP），確保所有數據皆來自具公信力的國際官方機構、可程式化重現、可稽核，且嚴禁 AI 憑空推估。

---

## 一、 參考標竿分析（`1in8b.life/en/c/` 與 `/en/about/` 實測拆解）

經實際檢視 **[1 in 8 Billion 國家總覽頁（1in8b.life/en/c/）](https://1in8b.life/en/c/)** 與個別國家頁（如 [`/en/c/ind`](https://1in8b.life/en/c/ind)）及 [`/en/about/`](https://1in8b.life/en/about/)，其涵蓋 **177 個國家／地區**（依 World Bank 7 大區域分類，完整收錄 `twn`、`hkg`、`mac`、`xkx`、`chn`、`ind`），且每一頁皆明確列出指標與對應官方出處：

* **國家頁實際收錄與出處**：
  * **人口、年出生數、預期壽命、總生育率（兄弟姊妹數推估基礎）**：UN World Population Prospects 2024
  * **5 歲以下死亡率**：UN IGME
  * **預期受教育年數**：UNDP Human Development Report（`https://hdr.undp.org/data-center/specific-country-data#/countries/<ISO3>`）
  * **城鄉人口比**：World Bank（`https://data.worldbank.org/country/<ISO2>`）
  * **農業就業比例**：ILO
  * **宗教組成百分比**：Pew Research Center（各國頁皆列出主要宗教比例，可作為本專案交叉驗證基準）
  * **人均 GDP（2017 PPP 美元）**：Penn World Table 10.0（亦採用 2017 PPP 基準）
  * **主要大城市清單（`Big cities`）**：供都市出生角色對應真實城市名稱（本專案可由 UN WUP / GeoNames 建立對應欄位）

| 維度 | `1in8b.life/en/c/` 做法 | 本專案（v2.0）對齊與強化 |
| :--- | :--- | :--- |
| **國家清單與抽國權重** | 177 國／地區，依 UN WPP 2024 出生數加權 | 以 `1in8b.life/en/c/` 的 177 國為最低覆蓋基準（目標 180–210 國），使用 **UN WPP 2024 單歲×性別 CSV** 精準加總 **8–12 歲**兒童人口與兒童期性別比 |
| **城鄉與經濟階層** | World Bank 城鄉比 ＋ ILO 農業比例 ＋ Gini 收入分布 | 除 WDI 城鄉與產業比例外，改採 **World Bank PIP API** 取得**全球絕對 PPP 級距（Tier 1–4，2017 PPP）且區分城鄉**，避免跨國生活水準錯位 |
| **教育與兒童狀態** | UNDP HDR 預期受教育年數 ＋ UNICEF 童婚率 | 透過 **UNICEF SDMX API** 與 **UNESCO UIS API** 區分 **8–11 歲（小學）** 與 **12 歲（初中過渡期）** 的就學、童工與重度家務性別差異 |
| **宗教與家庭規模** | Pew Research Center 宗教比例 ＋ UN WPP 總生育率 | 沿用 **Pew / OWID** 宗教分布（並可用 `/en/c/<iso3>` 交叉驗算），另加入 **UN DESA Living Arrangements** 取得核心／大家庭／單親結構，並保留總生育率輔助估算兄弟姊妹數 |
| **缺漏值補齊** | 區域平均值與目標估算模型 | 同 **UN M49 次區域（Sub-region）人口加權中位數**補齊，並強制於 `data_quality.imputed_fields` 標註 |

> **使用原則**：`1in8b.life/en/c/` 僅作為**國家清單覆蓋檢查、欄位設計靈感與交叉驗證（sanity check）參考**；本專案所有正式數值仍須透過腳本直接向 UN、World Bank、UNICEF、UNESCO、ILO、Pew 等一級官方機構取得，確保授權合規與數據可重現。

---

## 二、 資料公信力分級與嚴禁鐵律

### 允許使用的來源分級
* **Tier A（主要官方來源，優先使用）**：
  1. **UN DESA Population Division**：World Population Prospects (WPP 2024)、World Urbanization Prospects、Database on Household Size and Composition
  2. **World Bank**：World Development Indicators (WDI API v2)、Poverty and Inequality Platform (PIP API v1)
  3. **UNICEF**：UNICEF Data Warehouse (SDMX API)、MICS / DHS 彙整資料
  4. **UNESCO Institute for Statistics (UIS)**：SDG 4 教育統計 API / Bulk Data
  5. **ILOSTAT**：就業產業別、職業別與童工統計（Bulk CSV / SDMX）
  6. **WHO / UNICEF JMP**：飲用水與衛生設施（WASH）
  7. **Pew Research Center**：Global Religious Landscape（各國宗教組成）
  8. **定性與視覺考據（僅用於批次 2 & 3）**：Oxford *Young Lives* 縱貫研究報告、Gapminder *Dollar Street* 影像與數據庫
* **Tier B（合法乾淨鏡像，需保留原始機構出處）**：
  * **Our World in Data (OWID)** Grapher CSV API（`https://ourworldindata.org/grapher/<slug>.csv?v=1&csvType=full&useColumnShortNames=true`）與 `.metadata.json`（當 Pew 等網站需登入或格式為 SPSS 時，優先透過 OWID 鏡像取得完整 ISO-3 CSV）。

### 嚴禁事項（Zero Hallucination Rules）
1. **嚴禁憑印象或語言模型內建知識填寫任何國家數值**。所有數值必須由腳本抓取官方 API / CSV / Excel 後產出。
2. **嚴禁未標註的缺漏填補**：若官方資料缺漏，**原始資料階段請保留 `null`**，統一於最後合併階段以「同次區域加權中位數」補齊並寫入 `imputed_fields`。
3. **嚴禁混用 PPP 基準年**：本專案預設對齊 `plan-20261214-02.md` 的 **2017 PPP** 級距（`<2.15`, `2.15–6.85`, `6.85–32.00`, `>32.00` USD/day）。若使用 PIP API，必須明確傳入 `ppp_version=2017`。
4. **基準年原則**：優先取 **2023 年**；若某指標最新完整年份非 2023（例如調查類指標常見為 2019–2022），取**不晚於 2024 年之最新可用年**（Most Recent Value, MRV），並於該國該欄位的 metadata 記錄 `source_year`。

---

## 三、 實測驗證通過的高槓桿官方 API 與欄位對照總表（Master Matrix）

> **全部端點皆已於 2026-12-15 實測回傳 HTTP 200**。各 Agent 直接照以下 URL、參數與欄位名稱撰寫腳本即可，避免踩到 403、空陣列或錯碼陷阱。

| 目標欄位（Schema v2.0） | 實測驗證通過的 URL（HTTP 200） | 具體參數 / 指標代碼 / 欄位 | 實測必避開的坑（Gotchas） |
| :--- | :--- | :--- | :--- |
| `iso3`, `pop_8_to_12`, `global_weight`, `sex_ratio_male`, `tfr` | **UN WPP 2024 直連 Bulk CSV (Azure)**<br>1. 單歲×性別（62 MB）：<br>`https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/CSV_FILES/WPP2024_Population1JanuaryBySingleAgeSex_Medium_1950-2023.csv.gz`<br>2. 人口指標含 TFR（16.5 MB）：<br>`https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/CSV_FILES/WPP2024_Demographic_Indicators_Medium.csv.gz` | 篩選 `Time == 2023`、`AgeGrp` ∈ `{8, 9, 10, 11, 12}`，加總 `PopMale` 與 `PopFemale`；只保留有 `ISO3_code` 的列 | • 免驗證直接下載，比 UN Data Portal API 穩定且快百倍<br>• 涵蓋 237 國／地區（**含台灣 `TWN`**）<br>• WPP 人口單位為**千人**，須乘以 `1000` |
| `urban_rate`, `parents_occupation`, `infrastructure`（全國／城鄉） | **World Bank WDI API v2**<br>`https://api.worldbank.org/v2/country/all/indicator/<CODE>?format=json&per_page=20000&date=2018:2024` | • 城鄉：`SP.URB.TOTL.IN.ZS`<br>• 就業（ILO 建模）：`SL.AGR.EMPL.ZS`, `SL.IND.EMPL.ZS`, `SL.SRV.EMPL.ZS`<br>• 電：`EG.ELC.ACCS.ZS`, `EG.ELC.ACCS.UR.ZS`, `EG.ELC.ACCS.RU.ZS`<br>• 水：`SH.H2O.BASW.ZS`, `SH.H2O.BASW.UR.ZS`, `SH.H2O.BASW.RU.ZS`<br>• 網：`IT.NET.USER.ZS` | • 回傳 JSON 為 `[meta, rows]`，欄位為 `countryiso3code`, `date`, `value`<br>• 除以 100 轉 `[0, 1]`；須用 Agent 1 的 `iso3` 主表過濾掉區域彙總列 |
| `ppp_tier_by_urban` (`tier_1`–`tier_4`) | **World Bank PIP API v1**<br>`https://api.worldbank.org/pip/v1/pip?country=all&year=all&povline=<LINE>&reporting_level=all&ppp_version=2017&fill_gaps=true&format=json` | 分別查 3 條線：`povline=2.15`, `6.85`, `32`；讀取 `country_code`, `reporting_year`, `reporting_level` (`national`/`urban`/`rural`), `headcount`, `gini`, `decile1..10` | • **必加 `fill_gaps=true`！** 未加此參數時，非調查年份（如 IND 2021）會回傳空陣列 `[]`<br>• 區間算法：`tier_1 = H(2.15)`、`tier_2 = H(6.85)-H(2.15)`、`tier_3 = H(32)-H(6.85)`、`tier_4 = 1-H(32)`（負數截 0 並正規化） |
| `age_bracket_outcomes` — **就學率** (`school_attendance`) | **UNESCO UIS Public API**<br>`https://api.uis.unesco.org/api/public/data/indicators?indicator=<CODE>&start=2018&end=2024` | 實測驗證指標碼（2026 年 11 月更新）：<br>• 小學（對映 `8_to_11`）：`ROFST.1.M.CP` (男), `ROFST.1.F.CP` (女), `ROFST.1.CP` (全)<br>• 初中（對映 `12`）：`ROFST.2.M.CP` (男), `ROFST.2.F.CP` (女), `ROFST.2.CP` (全) | • 回傳 JSON `{"records": [{"indicatorId", "geoUnit", "year", "value"}]}`<br>• `school_attendance = 1 - (value / 100)`<br>• 不帶 `geoUnit` 參數即可一次抓全球所有國家 |
| `age_bracket_outcomes` — **童工與重度家務** (`child_labor`, `heavy_chores`) | **UNICEF SDMX REST API（直接回傳 CSV）**<br>`https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data/UNICEF,PT,1.0/.<IND>...?format=csv&startPeriod=2015` | 實測驗證 `PT` 指標碼：<br>• `PT_CHLD_5-17_LBR_ECON`（經濟童工，`AGE=Y5T17`）<br>• `PT_CHLD_5-17_LBR_ECON-HC`（經濟＋家務）<br>• `PT_ADLS_10-14_LBR_HC`（10–14 歲家務，`AGE=Y10T14`）<br>CSV 欄位：`REF_AREA`, `INDICATOR`, `SEX` (`M`/`F`/`_T`), `AGE`, `WEALTH_QUINTILE`, `RESIDENCE` (`U`/`R`/`_T`), `TIME_PERIOD`, `OBS_VALUE`, `DATA_SOURCE` | • 指標碼須精準匹配，否則回傳 SDMX Error 100<br>• 同時支援依 `RESIDENCE` 與 `WEALTH_QUINTILE` 細分（MICS/DHS 國家）<br>• 高收入國家常無調查值，原始檔須留 `null` 不可硬填 0 |
| `household_structure` (`nuclear`, `extended`, `single_parent`, `other`) | **UN DESA Living Arrangements Excel（342 KB）**<br>`https://www.un.org/development/desa/pd/sites/www.un.org.development.desa.pd/files/undesa_pd_2022_hh-size-composition.xlsx` | 使用 `openpyxl` / `pandas.read_excel` 解析核定工作表，擷取 Nuclear、Extended、Single-parent 比例並正規化至 1.0 | • **必帶標準瀏覽器 `User-Agent` Header**（如 `Mozilla/5.0 ... Chrome/120.0.0.0`），否則 CloudFront 會回傳 **HTTP 403**！ |
| `religions` (`christian`, `muslim`, `hindu`, `buddhist`, `unaffiliated`, `other`) | **Pew Research Center 數據（經 OWID Grapher CSV 鏡像）**<br>`https://ourworldindata.org/grapher/share-of-population-by-religious-affiliation.csv?v=1&csvType=full&useColumnShortNames=true` | 實測 CSV 欄位：<br>`entity, code, year, share__religion_christians, share__religion_jews, share__religion_muslims, share__religion_hindus, share__religion_buddhists, share__religion_other_religions, share__religion_religiously_unaffiliated` | • 免登入直接下載完整 ISO-3 表格（含 2010 與 2020 兩年份）<br>• 除以 100 轉 `[0, 1]` 並與 `1in8b.life/en/c/<iso3>` 抽樣交叉驗算 |
| `climate_geo_tag`（6–8 種地理氣候區） | **Köppen-Geiger 氣候分類** ＋ **UN M49 Sub-region** | 依各國主要人口聚居區氣候帶對應至 6–8 類固定 Enum 標籤（如 `tropical_wet`, `tropical_dry`, `arid`, `temperate`, `mediterranean`, `continental_cold`, `highland`） | • 須建立明確的 Enum 對照表，避免自由命名 |

---

## 四、 多 Agent 分工與產出目錄規範

所有 Agent 的腳本與產出統一存放於專案目錄 `/Users/enid/Documents/vibe/one-day-kids/data/` 下：

```text
one-day-kids/
├── data/
│   ├── scripts/                 # 各 Agent 撰寫的可重現 Python 資料抓取腳本
│   ├── raw/                     # 各 Agent 產出的原始/清洗後單一領域 JSON（未補值，缺漏留 null）
│   │   ├── demographics.json            # Agent 1
│   │   ├── economy_ppp_occupation.json  # Agent 2
│   │   ├── infrastructure.json          # Agent 3
│   │   ├── child_outcomes.json          # Agent 4
│   │   ├── culture_household.json       # Agent 5
│   │   ├── events_qualitative.json      # Agent 6 (Batch 2)
│   │   └── visual_dollar_street.json    # Agent 6 (Batch 3)
│   ├── merged/                  # 管理者合併、補值與驗證後的最終產物
│   │   ├── world_children_v2.0.json
│   │   └── data_completeness_report.md
│   └── cache/                   # 下載的原始 CSV / XLSX / API 回應快取（避免重複打 API）
```

### 六位 Agent 任務卡片（可直接作為分派 Prompt 基礎）

#### Agent 1：人口、國家主表與地理氣候（Demographics & Geo）
* **職責**：建立全專案唯一的國家主清單（Master Country Registry，以 ISO-3166-1 alpha-3 為鍵值），下載 UN WPP 2024 Single Age × Sex CSV，計算 2023 年各國 8–12 歲人口（`pop_8_to_12`）、佔全球權重（`global_weight`）與兒童性別比（`sex_ratio_male`），並標註 `name_zh`、`sub_region`（UN M49）與 `climate_geo_tag`。
* **特別檢查**：確認中國（`CHN`）、印度（`IND`）、台灣（`TWN`）、美國（`USA`）、奈及利亞（`NGA`）等人口大國與關鍵經濟體皆正確納入，且 `sum(global_weight) == 1.0`。
* **產出**：`data/scripts/fetch_demographics.py`、`data/raw/demographics.json`。

#### Agent 2：經濟 PPP 級距、城鄉與父母職業（Economy, PPP & Occupation）
* **職責**：呼叫 World Bank PIP API（`povline=2.15, 6.85, 32`, `ppp_version=2017`, `reporting_level=all`）與 WDI API（`SP.URB.TOTL.IN.ZS`, `SL.AGR.EMPL.ZS`, `SL.IND.EMPL.ZS`, `SL.SRV.EMPL.ZS`），產出各國 `urban_rate`、`ppp_tier_by_urban`（urban/rural 各自的 `tier_1`–`tier_4` 分布）與父母職業產業分布。
* **特別檢查**：確保每個國家的 `tier_1 + tier_2 + tier_3 + tier_4 == 1.0`，且不可出現負數（若因精度產生微小負數須截斷為 0 並重新正規化）。
* **產出**：`data/scripts/fetch_economy.py`、`data/raw/economy_ppp_occupation.json`。

#### Agent 3：基礎設施（水、電、網路）（Infrastructure）
* **職責**：呼叫 World Bank WDI API 取得各國電力（全國／城市／鄉村）、基本安全飲用水（全國／城市／鄉村）與網路普及率，並查核 WHO/UNICEF JMP 是否有財富分位數資料，產出各國原始城鄉基建數據與 `infrastructure_by_tier`（Tier 1–4 單調遞增的條件機率映射，附帶數學推導說明）。
* **產出**：`data/scripts/fetch_infrastructure.py`、`data/raw/infrastructure.json`。

#### Agent 4：兒童日常狀態（就學、童工、重度家務）（Child Outcomes）
* **職責**：串接 UNICEF SDMX API（`PT`、`EDUCATION` dataflow）與 UNESCO UIS API（SDG 4.1.4 Primary & Lower Secondary Out-of-School Rate），抓取各國依年齡區間（`8_to_11` vs `12`）與性別（`male` vs `female`）細分的 `school_attendance`、`child_labor`、`heavy_chores`。
* **特別檢查**：明確記錄每筆數據的原始年齡口徑（如 `5-11`、`12-14`、`Primary`、`Lower Secondary`）與 `source_year`，嚴禁將高收入國家的缺漏童工數據直接猜成 0（須留 `null` 或明確標註官方定義之低盛行率補值規則）。
* **產出**：`data/scripts/fetch_child_outcomes.py`、`data/raw/child_outcomes.json`。

#### Agent 5：宗教文化與家庭組成（Culture & Household）
* **職責**：從 UN DESA *Database on Household Size and Composition*（官方 Excel）擷取各國 `household_structure`（`nuclear`, `extended`, `single_parent`, `other`），並從 Pew Research Center / OWID Grapher CSV 擷取各國 `religions` 分布。
* **產出**：`data/scripts/fetch_culture_household.py`、`data/raw/culture_household.json`。

#### Agent 6：兒童日常定性事件與 Dollar Street 視覺考據（Batch 2 & Batch 3）
* **職責**：
  1. **事件庫（Batch 2）**：整理牛津 *Young Lives* 與 UNICEF 官方報告中，關於 8–11 歲與 12 歲男童／女童在「清晨、上午、中午、下午、夜晚」5 個時段的真實生活抉擇與時間分配（如上學通勤、放學家務、季節性農忙、12 歲女童家務負擔轉折），產出結構化條件觸發事件規則庫。
  2. **視覺考據（Batch 3）**：依據 Gapminder *Dollar Street* 分級（對應 Tier 1–4 收入）與主要宗教文化禁忌（清真、印度教素食等），產出 4 層模組化場景的物件清單、Hotspot 兒童向百科短文（每則 40–60 字）與美術提示詞規格。
* **產出**：`data/raw/events_qualitative.json`、`data/raw/visual_dollar_street.json`。

---

## 五、 統一輸出格式與品管驗收標準（QA Checklist）

### 1. 各 Agent 原始 JSON 必備封裝格式
每個 `data/raw/*.json` 必須包含 `provenance` 稽核區塊與以 `iso3` 為鍵值的 `countries` 物件：

```json
{
  "provenance": {
    "domain": "economy_ppp_occupation",
    "generated_at": "2026-12-15T00:00:00Z",
    "sources": [
      {
        "name": "World Bank PIP API v1",
        "url": "https://api.worldbank.org/pip/v1/pip",
        "params": { "ppp_version": 2017, "povline": [2.15, 6.85, 32] }
      }
    ],
    "notes": "原始抓取結果，缺漏欄位保留 null，尚未進行次區域補值。"
  },
  "countries": {
    "IND": {
      "source_years": { "urban_rate": 2023, "ppp_tier": 2021 },
      "urban_rate": 0.3636,
      "ppp_tier_by_urban": { "...": "..." }
    }
  }
}
```

### 2. 管理者驗收檢查表（Merge 前必須全數通過）
* [ ] **來源可追溯**：每份產出皆附可執行的抓取腳本（`data/scripts/`）與官方 URL，無人工硬編碼假數據。
* [ ] **代碼統一**：所有國家代碼均為標準 3 碼大寫 **ISO-3166-1 alpha-3**（並已剔除 `WLD`, `EAS`, `SSF` 等區域彙總列）。
* [ ] **機率合法性**：所有比例皆正規化為 `0.0` 到 `1.0` 之間；互斥分布（如 `tier_1..4`、`religions`、`household_structure`）總和皆為 `1.0 ± 0.001`。
* [ ] **缺漏透明化**：完整度門檻與次區域補值邏輯由合併腳本統一執行，並產出 `data/merged/data_completeness_report.md` 列出每個國家的完整度百分比與補值欄位清單。
* [ ] **關鍵經濟體檢核**：抽查 `CHN`, `IND`, `USA`, `TWN`, `NGA`, `BRA`, `ETH`, `JPN`, `DEU` 等 9 個代表性國家，確認所有數值符合常識與官方統計口徑。
