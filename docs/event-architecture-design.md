# 事件系統重設計規格書：狀態骨架 × 反方向覆蓋矩陣（Event Architecture v3 Design Doc）

> **目標**：徹底消除「角色背景、時間軸、地點、在場人物、事件內文」之間的矛盾，從**補丁式黑名單過濾**轉為**單一時間軸骨架（Day Blueprint）＋ 白名單結構匹配 ＋ 反方向覆蓋矩陣（每組合 ≥ 10 則可選事件）**。

---

## 1. 核心設計原則

1. **資料與文本解耦（Flags & Params First）**：先將角色拆解成嚴格結構化的 `flags`（布林／枚舉過濾鍵）與 `params`（安全插值名詞與代稱），任何文本不得自行猜測背景。
2. **單一時間軸骨架（Single Source of Truth Timeline）**：每一天先依生活型態生成一份 **Day Blueprint**，明確鎖定每一個時段的 `time_window`（精確起訖時間）、`location`（此刻人在哪）、`present_people`（此刻誰在場）與 `slot_role`（本段劇本定位）。前端純粹照 Blueprint 渲染，不再硬寫時間標題。
3. **白名單嚴格匹配（Strict Whitelist Filtering）**：事件必須顯式宣告自己的前提條件（`location`、`caregiver_presence`、`uses_params` 等），**全面廢除會造成穿幫的跨條件強制放寬（舊版 Level 5 Fallback）**。
4. **反方向編劇（Coverage-First Inverse Design）**：先定義所有合法的「狀態組合格子」，用 **3 層事件池疊加**確保每個合法組合在每個時段都至少有 **≥ 10 則**合法可選事件，並由自動化程式驗證覆蓋率與文本一致性，再依缺口清單撰寫事件。

---

## 2. 角色背景拆解：`Flags` 與 `Params`

### 2.1 `CharacterFlags`（用於事件過濾的離散鍵）

| 類別 | 欄位名稱 | 可能值 / 型別 | 說明 |
| :--- | :--- | :--- | :--- |
| **年齡與性別** | `age_bracket` | `"8_to_11" \| "12"` | 12 歲進入國中階段與早婚／重家務高風險區間 |
| | `sex` | `"male" \| "female"` | 影響性別統計事件與部分文化情境 |
| **生活作息型態** | `day_schedule` | `"full_day_school"`（全日班）<br>`"shift_school_morning"`（上午班）<br>`"shift_school_afternoon"`（下午班）<br>`"school_plus_work"`（上學＋幫忙／半工）<br>`"not_in_school_home"`（未就學／在家幫家務）<br>`"full_time_work"`（未就學／全日童工）<br>`"detention_center"`（兒少安置／收容中心） | 決定整天 Blueprint 的唯一主鍵 |
| **同住照顧者** | `caregiver_type` | `"both_parents" \| "single_parent" \| "grandparents" \| "kinship" \| "foster_family" \| "institutional_staff" \| "center_staff"` | 決定稱呼、家庭互動與可選事件 |
| **非同住父母** | `away_parents_status` | `"none"`（無，與父母同住或無此設定）<br>`"migrant_workers"`（外地打工，如留守兒童）<br>`"separated_parent"`（離異／分居另一方）<br>`"displaced_separated"`（因戰亂／災害暫時失散）<br>`"deceased_orphan"`（失親／已故） | **與 `caregiver` 徹底分離**，防止「{caregiver} 叫你寫信給 {caregiver}」 |
| **手足** | `has_siblings` | `boolean` | 有無同住手足 |
| | `sibling_role` | `"none" \| "older" \| "younger" \| "both"` | 方便區分「照顧弟妹」或「跟著兄姊」 |
| **氣候與當日天氣** | `climate_zone` | `"tropical_wet" \| "tropical_dry" \| "arid" \| "temperate" \| "mediterranean" \| "continental_cold" \| "highland"` | 決定地理景觀（禁止沙漠出現芒果樹、雪地出現跳格子） |
| | `weather_today` | `"mild_clear" \| "breezy_cool" \| "rainy" \| "hot_dry" \| "snowy_cold"` | 由 `climate_zone` 單日鎖定，全天一致 |
| **環境與居所** | `urban_rural` | `"urban" \| "rural"` | 都市／鄉村 |
| | `dwelling_type` | `"home_apartment" \| "home_house" \| "informal_settlement" \| "foster_home" \| "orphanage" \| "idp_shelter" \| "refugee_camp" \| "detention_center"` | 精準對應室內空間與可探索物品 |
| **經濟與基建** | `ppp_tier` | `"tier_1" \| "tier_2" \| "tier_3" \| "tier_4"` | 世界銀行 2017 PPP 四分層（`$$`） |
| | `has_safe_water` | `boolean` | `false` 時早晨／傍晚觸發取水相關情境 |
| | `has_electricity` | `boolean` | `false` 時傍晚／夜晚禁用電燈、電視、冰箱等字眼 |
| | `has_internet` | `boolean` | 決定寫作業／娛樂工具（上網查詢 vs 紙本／圖書館） |
| **文化與宗教** | `religion` | `"christian" \| "muslim" \| "hindu" \| "buddhist" \| "folk_or_traditional" \| "unaffiliated" \| "other"` | 決定禱告作息、節慶與飲食禁忌（如清真不含豬肉） |
| **特殊處境** | `is_orphan` | `boolean` | 失親（必不與 `both_parents` 共存） |
| | `is_foster_or_inst` | `boolean` | 寄養家庭或育幼院 |
| | `displacement_type` | `"none" \| "conflict_refugee" \| "disaster_idp" \| "conflict_idp"` | 跨國難民（非家鄉）vs 國內災民／衝突流離失所 |
| | `early_marriage_pressure` | `boolean` | 僅限 12 歲高盛行國，統一用尊重當地語境的「結婚的事」 |
| | `in_detention` | `boolean` | 強制鎖定 `day_schedule = "detention_center"` |
| | `has_child_labor` | `boolean` | 是否參與勞動 |
| | `has_heavy_chores` | `boolean` | 是否承擔重度家務 |

### 2.2 `CharacterParams`（安全文本插值字典）

所有事件內文只能使用以下白名單佔位符，並由靜態檢查器驗證「有用到某個佔位符，就必須對應宣告該 flag」：

| 佔位符 | 範例值 | 自動隱含前置條件 |
| :--- | :--- | :--- |
| `{caregiver}` | `爸爸媽媽`、`媽媽`、`阿公和阿嬤`、`寄養家庭的阿姨和叔叔`、`育幼院的保育員阿姨`、`中心的輔導老師` | 永遠存在 |
| `{caregiver_pronoun}` | `他`、`她`、`他們` | 與 `{caregiver}` 嚴格配對（不再出現「阿公和阿嬤…她…」） |
| `{away_parents}` | `在外地工作的爸爸媽媽`、`住在另一個城市的爸爸` | **自動強制 `away_parents_status` ∈ `["migrant_workers", "separated_parent"]`** |
| `{sibling}` | `弟弟`、`妹妹`、`哥哥`、`姊姊` | **自動強制 `has_siblings === true`** |
| `{peer}` | `隔壁鄰居朋友`、`同班同學`、`院裡同齡的夥伴`、`中心裡同組的夥伴` | 依 `dwelling_type` 與 `in_school` 生成 |
| `{dwelling_name}` | `家裡`、`小公寓`、`安置營的帳篷`、`寄養家庭的客廳`、`育幼院宿舍`、`中心交誼廳` | 永遠存在 |
| `{play_spot}` | `社區公園`、`村子旁的草地空場`、`安置營的空地`、`院子` | 依 `urban_rural` × `climate_zone` × `dwelling_type` 生成 |
| `{study_tool}` | `平板電腦`、`舊筆電`、`紙本課本與鉛筆` | 依 `has_internet` × `ppp_tier` 生成 |
| `{work_place}` | `家裡的農田`、`市場攤位`、`巷口小作坊` | **自動強制 `has_child_labor === true`** |
| `{disaster_hazard}` | `颱風與水災`、`強震`、`乾旱` | **自動強制 `displacement_type === "disaster_idp"`** |

---

## 3. 單日時間軸骨架（Day Blueprint）

每一天不再由前端拼湊，而是由引擎直接產出一份 `DayBlueprint` 陣列。每個時段（Slot）固定攜帶：
- `slot_id`: `"early_morning" | "morning" | "noon" | "afternoon" | "evening"`
- `time_window`: `{ start: "06:30", end: "07:30", label_zh: "清晨（06:30–07:30）" }`（**嚴格遞增，禁止倒流**）
- `location`: `"home" | "school" | "commute" | "workplace" | "neighborhood" | "center"`
- `present_people`: 該時段在場對象集合（如 `["caregiver_here", "siblings_here"]` 或 `["caregiver_away", "alone"]` 或 `["teacher", "classmates"]`）
- `slot_role`: `"wake_up" | "morning_class" | "morning_home_or_work" | "lunch" | "afternoon_class" | "after_school" | "afternoon_work_or_home" | "dinner" | "bedtime"`
- `planner`: `null` 或 `{ hours: 2 | 3, locked_hours: number, window_zh: string, order: "before_event" | "after_event" }`
- `event_prompt_zh`: 由 Blueprint 直接產出的正確標題（例如 `💬 放學路上發生了什麼事？（約 15:45）`、`💬 下午班上課時發生了什麼事？`）

### 7 種 `day_schedule` 的標準骨架對照表

| `day_schedule` | `early_morning`<br>(06:30–07:30) | `morning`<br>(08:30–11:30) | `noon`<br>(12:00–13:00) | `afternoon`<br>(13:30–18:00) | `evening`<br>(18:30–21:00) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`full_day_school`**<br>全日班 | `home`<br>`wake_up` | `school`<br>`morning_class` | `school`<br>`lunch` | **先事件** `15:45` (`commute`/`neighborhood`, `after_school`)<br>**後排程** `16:00–18:00` (2h) | `18:30` 晚餐卡（或晚餐事件二選一）<br>→ `20:30` `home` (`bedtime`) |
| **`shift_school_morning`**<br>上午班 | `home`<br>`wake_up` | `school`<br>`morning_class` | `home`<br>`lunch`（放學回家吃） | **先排程** `13:30–16:30` (3h)<br>**後事件** `17:00` (`home`/`neighborhood`, `after_school`) | `18:30` 晚餐 → `20:30` `home` (`bedtime`) |
| **`shift_school_afternoon`**<br>下午班 | `home`<br>`wake_up` | **先排程** `09:00–11:00` (2h)<br>**後事件** `11:15` (`home`, `morning_home_or_work`) | `home` → `commute`<br>`lunch`（吃完出發上課） | `school`<br>`afternoon_class`（**純下午班上課事件，無自由排程**） | `18:30` 晚餐 → `20:30` `home` (`bedtime`) |
| **`school_plus_work`**<br>上學＋幫忙 | `home`<br>`wake_up` | `school`<br>`morning_class` | `school`/`home`<br>`lunch` | **先排程** `14:00–17:00` (3h，含鎖定勞動/家務時數)<br>**後事件** `17:15` (`workplace`/`home`, `afternoon_work_or_home`) | `18:30` 晚餐 → `20:30` `home` (`bedtime`) |
| **`not_in_school_home`**<br>未就學在家 | `home`<br>`wake_up` | `home`/`neighborhood`<br>`morning_home_or_work` | `home`<br>`lunch` | **先排程** `13:30–16:30` (3h，含鎖定家務)<br>**後事件** `17:00` (`home`/`neighborhood`, `afternoon_work_or_home`) | `18:30` 晚餐 → `20:30` `home` (`bedtime`) |
| **`full_time_work`**<br>未就學全日工作 | `home`<br>`wake_up` | `workplace`<br>`morning_home_or_work` | `workplace`<br>`lunch` | **先排程** `14:00–17:00` (3h，鎖定 2h 工作)<br>**後事件** `17:15` (`workplace`/`commute`, `afternoon_work_or_home`) | `18:30` 晚餐 → `20:30` `home` (`bedtime`) |
| **`detention_center`**<br>兒少中心 | `center`<br>`wake_up` | `center`<br>`morning_class`（中心課程） | `center`<br>`lunch`（團體餐廳） | **先排程** `14:00–16:00` (中心 2 堂活動)<br>**後事件** `16:30` (`center`, `afternoon_work_or_home`) | `18:00` 團體晚餐 → `20:30` `center` (`bedtime`) |

> **晚間雙重防呆規則（Evening Invariants）**：
> 1. `caregiver_evening_presence` 在 Blueprint 生成時即鎖定為 `"caregiver_here" | "caregiver_away" | "group_dining"`。
> 2. 若 `evening` 抽中的事件是 `slot_role: "dinner"`，則**跳過**獨立的 `18:30` 晚餐狀態卡；若抽中的是 `slot_role: "bedtime"`，才先顯示 `18:30` 晚餐狀態卡再進入 `20:30` 睡前事件。**保證每晚只吃一次晚餐。**
> 3. 當 `caregiver_evening_presence === "caregiver_away"` 時，事件過濾器只允許 `caregiver_presence: "absent" | "any"`，絕不可能出現全家圍坐吃晚餐。

---

## 4. 反方向事件設計與「每組合 ≥ 10 則」覆蓋矩陣

### 4.1 為什麼不會組合爆炸？——「3 層疊加覆蓋模型」

把 20 個 flag 乘起來會有數萬種組合，但實際上**大部分事件不需要綁死所有 flag**。我們將事件池分成 3 層，每一格的候選數 = `Layer A + Layer B + Layer C ≥ 10`：

1. **Layer A：骨架底盤池（Core Backbone Pool，目標每格 6–8 則）**
   - **只鎖定** `slot_id` + `location` + `slot_role` + `caregiver_presence`（對 `ppp_tier`、`climate_zone`、`weather_today`、`religion`、`sex`、`age_bracket`、`has_siblings` 皆設為 `any`）。
   - 透過安全參數 `{caregiver}`、`{dwelling_name}`、`{peer}`、`{play_spot}` 自然貼合任何國家與家庭。
   - 功用：**保證最極端冷門的角色組合，在每一個時段都至少有 6–8 則 100% 合理、零矛盾的可選事件**。
2. **Layer B：背景數據特化池（Trait-Driven Pool，目標為各背景特徵額外提供 4–8 則）**
   - 針對單一或雙重背景 flag 撰寫，讓統計數據真正浮現在故事中：
     - `has_safe_water === false`（取水、儲水）
     - `has_electricity === false`（煤油燈、太陽能燈、趁天亮做事）
     - `has_internet === true` vs `false`（查資料、線上互動 vs 借書、實體遊戲）
     - `weather_today`（雨天、雪天、乾熱、晴朗）
     - `has_siblings === true`（照顧弟妹、跟兄姊搶東西或合作）
     - `away_parents_status === "migrant_workers"`（寫信、視訊、思念外地爸媽）
     - `religion`（晨禱、謝飯、清真飲食、寺廟鐘聲）
     - `ppp_tier`（Tier 1–2 物資珍惜 vs Tier 3–4 都市現代日常）
3. **Layer C：特殊處境專屬池（Special-Circumstance Pool，每種特殊處境跨時段共 8–12 則）**
   - 鎖定 `displacement_type`（難民營／災民安置）、`early_marriage_pressure`、`is_foster_or_inst`（寄養／育幼院）、`is_orphan`、`in_detention`（中心每時段獨立達 10 則或依中心專屬池補足）。
   - 抽事件時若角色帶有特殊處境，Layer C 給予顯著權重加成，確保一天內必出現 1–2 則核心敘事。

### 4.2 必須滿足 `≥ 10` 的核心狀態組合格子（Coverage Matrix）

在寫事件之前，我們先定義好所有「骨架格子（Bucket）」清單，**每一格都必須達到 ≥ 10 則合法可選事件**（由自動化覆蓋檢查腳本把關）：

| 時段 | 必須達標（≥ 10 則）的核心組合格子 (`location × slot_role × caregiver_presence`) |
| :--- | :--- |
| **`early_morning`** | 1. `home × wake_up × caregiver_here`<br>2. `home × wake_up × caregiver_away`（爸媽已早出門）<br>3. `home × wake_up × no_safe_water / no_electricity`（高基建缺口覆蓋）<br>4. `center × wake_up`（兒少中心） |
| **`morning`** | 5. `school × morning_class`（全日班／上午班／上學+幫忙）<br>6. `home × morning_home_or_work`（下午班上午在家／未就學在家）<br>7. `workplace × morning_home_or_work`（全日工作）<br>8. `center × morning_class`（兒少中心） |
| **`noon`** | 9. `school × lunch`（在校午餐）<br>10. `home × lunch`（上午班回家吃／下午班出門前吃／未就學在家吃）<br>11. `workplace × lunch`（工作場所午休）<br>12. `center × lunch`（中心團體餐廳） |
| **`afternoon`** | 13. `commute/neighborhood × after_school`（全日班 15:45 放學插曲／上午班 17:00）<br>14. `school × afternoon_class`（**下午班在校上課，獨立 ≥ 10 則**）<br>15. `home/neighborhood × afternoon_work_or_home`（未就學在家午後）<br>16. `workplace × afternoon_work_or_home`（上學+幫忙／全日工作午後）<br>17. `center × afternoon_work_or_home`（兒少中心下午） |
| **`evening`** | 18. `home × dinner × caregiver_here`（在家一起吃晚餐）<br>19. `home × bedtime × caregiver_here`（照顧者在家的睡前）<br>20. `home × bedtime × caregiver_away`（**照顧者加班晚歸，獨立 ≥ 10 則**）<br>21. `center × bedtime`（兒少中心晚間） |

> **規模估算**：
> - 現有事件庫已有 **130 則**事件，重新盤點與標準化標記後，約可保留並升級 110–120 則。
> - 補足上述 21 個核心格子的缺口（特別是 `afternoon_class`、`home × morning_home_or_work`、`home × bedtime × caregiver_away`、`workplace`、`center`），總事件庫約落在 **220–260 則**，即可達成「全時段 × 全主要組合 ≥ 10 則可選」的目標。

---

## 5. 新版事件 Schema（嚴格白名單格式）

```json
{
  "id": "AF-CLASS-01",
  "layer": "A",
  "slot_id": "afternoon",
  "location": "school",
  "slot_role": "afternoon_class",
  "caregiver_presence": "any",
  "requires": {
    "day_schedules": ["shift_school_afternoon"],
    "urban_rural": "any",
    "ppp_tiers": "any",
    "climate_zones": "any",
    "weather_today": "any",
    "caregiver_types": "any",
    "away_parents_status": "any",
    "has_siblings": "any",
    "has_safe_water": "any",
    "has_electricity": "any",
    "has_internet": "any",
    "religions": "any",
    "special_flags": []
  },
  "forbids": {
    "weather_today": ["snowy_cold"],
    "dwelling_types": ["detention_center"]
  },
  "uses_params": ["peer"],
  "weight": 1.0,
  "title_zh": "午後教室裡的斜陽與分組題",
  "narration_zh": "下午兩點半，陽光斜斜照進教室窗戶，老師請你和{peer}一起上台解黑板上的應用題。",
  "choices": [
    {
      "id": "AF-CLASS-01-A",
      "label_zh": "先在草稿紙上討論步驟再上台",
      "outcome_zh": "你們把步驟寫得整整齊齊，台下同學聽完都點頭，老師還稱讚你們合作很有默契。",
      "state_effects": { "energy": -1, "learning": 2, "mood": 2, "family_help": 0 }
    }
  ]
}
```

---

## 6. 過濾與選擇演算法（無補丁、無黑箱）

1. **硬過濾（Strict Filter，零放寬）**：
   對 Blueprint 當前時段 `slot` 與角色 `flags`，事件必須**全部滿足**：
   - `event.slot_id === slot.slot_id`
   - `event.location === slot.location`
   - `event.slot_role ∈ slot.allowed_roles`
   - `event.caregiver_presence === "any" || event.caregiver_presence === slot.caregiver_presence`
   - `event.requires` 中所有非 `"any"` 的欄位完全吻合 `character.flags`
   - `event.forbids` 中所有條件皆未命中 `character.flags`
   - `event.uses_params` 所需的所有參數在 `character.params` 皆有合法非空值
   - **若候選數為 0：直接拋出測試錯誤（Fail-Fast），絕不靜默放寬塞入矛盾事件。**
2. **加權選擇（Weighted Sampling）**：
   - 基礎權重 = `event.weight`
   - **特化加權**：Layer C（特殊處境）× 3.0（若今日尚未觸發特殊處境事件）；Layer B（背景特化，如沒水/沒電/外地父母/特定天氣）× 1.8；Layer A × 1.0。
   - **跨局防重複**：若 `event.id ∈ seenEventIds`，權重 × 0.15（只有在所有未看過事件都用完時才重複）。

---

## 7. 自動化防呆與驗證關卡（取代人工盲測）

在寫完事件與引擎後，必須通過 **3 道自動化 CI 驗證**才算完成：

1. **靜態 Schema & 內文語意檢查器（`audit_events.mjs`）**：
   - 驗證每則事件的 `uses_params` 與內文 `{...}` 佔位符 100% 一致。
   - 驗證禁詞規則：例如 `location !== "school"` 不可出現「黑板／教室／下課鐘」；`caregiver_presence === "absent"` 不可出現「全家圍坐」；`has_electricity === false` 不可出現「電燈／電視／冰箱」；`early_marriage` 不可出現「早婚」。
2. **反方向覆蓋矩陣驗證器（`audit_coverage.mjs`）**：
   - 枚舉所有合法的 `(day_schedule × slot × location × caregiver_presence × 代表性角色組合)`，直接計算每一格的合法事件數量。
   - **紅線標準**：任一核心格子 `< 10` 則即回報缺口清單並判 FAIL。
3. **1,000 局整日逐字稿檢查器（`audit_transcripts.mjs`）**：
   - 模擬前端完整渲染出 1,000 局玩家實際會看到的整天文字（含標題、生活實景、時間分配、晚餐卡、5 個事件），自動檢查：
     - 所有時間戳嚴格遞增；
     - 同一晚最多只有 1 次晚餐；
     - 無任何未替換的 `{...}` 或重複稱呼（如 `阿公和阿嬤...阿公和阿嬤`）；
     - 100% 通過率才允許上線。

---

## 8. 建議實作順序

1. **Step 1**：確認本設計書（你確認格子、flag 清單與時間軸骨架是否還有遺漏）。
2. **Step 2**：實作 `CharacterFlags` / `CharacterParams`、`DayBlueprint` 與嚴格白名單引擎，並先寫好 `audit_events.mjs` + `audit_coverage.mjs`。
3. **Step 3**：將現有 130 則事件遷移成新 Schema，跑一次 `audit_coverage.mjs` 印出「哪幾格還差幾則到 10 則」。
4. **Step 4**：依缺口報表反方向補齊事件（目標全核心格子 ≥ 10 則）。
5. **Step 5**：更新前端 `prototype/app.mjs` 改為純 Blueprint 渲染器，跑 1,000 局 `audit_transcripts.mjs` 驗證 0 錯誤。
