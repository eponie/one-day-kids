#!/usr/bin/env node
/**
 * Static Schema & Content Semantic Auditor for v3 events_qualitative.json (Section 7.1).
 * Usage: node scripts/audit_events.mjs [path/to/events_qualitative.json]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const VALID_LAYERS = new Set(["A", "B", "C"]);
const VALID_SLOTS = new Set(["early_morning", "morning", "noon", "afternoon", "evening"]);
const VALID_LOCATIONS = new Set(["home", "school", "commute", "workplace", "neighborhood", "center"]);
const VALID_ROLES = new Set([
  "wake_up",
  "morning_class",
  "morning_home_or_work",
  "lunch",
  "afternoon_class",
  "after_school",
  "afternoon_work_or_home",
  "dinner",
  "bedtime",
]);
const VALID_CAREGIVER_PRESENCE = new Set(["present", "absent", "any"]);
const VALID_PARAMS = new Set([
  "caregiver",
  "caregiver_pronoun",
  "away_parents",
  "sibling",
  "peer",
  "dwelling_name",
  "home_space",
  "clothing",
  "daily_meal",
  "daily_item",
  "snack_or_treat",
  "play_spot",
  "study_tool",
  "work_place",
  "disaster_hazard",
]);

const filePath = resolve(process.argv[2] ?? "data/raw/events_qualitative.json");
const data = JSON.parse(readFileSync(filePath, "utf8"));
const events = data.events ?? [];

const errors = [];
const seenIds = new Set();

for (const ev of events) {
  const id = ev.id ?? "<missing-id>";
  if (seenIds.has(id)) errors.push(`${id}: duplicate event id`);
  seenIds.add(id);

  if (!VALID_LAYERS.has(ev.layer)) errors.push(`${id}: invalid layer "${ev.layer}"`);
  if (!VALID_SLOTS.has(ev.slot_id)) errors.push(`${id}: invalid slot_id "${ev.slot_id}"`);
  if (!VALID_LOCATIONS.has(ev.location)) errors.push(`${id}: invalid location "${ev.location}"`);
  if (!VALID_ROLES.has(ev.slot_role)) errors.push(`${id}: invalid slot_role "${ev.slot_role}"`);
  if (!VALID_CAREGIVER_PRESENCE.has(ev.caregiver_presence)) {
    errors.push(`${id}: invalid caregiver_presence "${ev.caregiver_presence}"`);
  }
  if (!ev.requires || typeof ev.requires !== "object") errors.push(`${id}: missing requires object`);
  if (!ev.forbids || typeof ev.forbids !== "object") errors.push(`${id}: missing forbids object`);
  if (!Array.isArray(ev.uses_params)) errors.push(`${id}: missing uses_params array`);

  if (typeof ev.title_zh !== "string" || !ev.title_zh.trim() || /undefined|null/.test(ev.title_zh)) {
    errors.push(`${id}: invalid or missing title_zh`);
  }
  if (typeof ev.narration_zh !== "string" || !ev.narration_zh.trim() || /undefined|null/.test(ev.narration_zh)) {
    errors.push(`${id}: invalid or missing narration_zh`);
  }
  if (!Array.isArray(ev.choices) || ev.choices.length < 2) {
    errors.push(`${id}: choices must be an array with >= 2 items`);
  } else {
    ev.choices.forEach((c, idx) => {
      if (typeof c.id !== "string" || !c.id.trim()) errors.push(`${id} choice[${idx}]: missing id`);
      if (typeof c.label_zh !== "string" || !c.label_zh.trim() || /undefined/.test(c.label_zh)) {
        errors.push(`${id} choice[${idx}]: invalid or missing label_zh`);
      }
      if (typeof c.outcome_zh !== "string" || !c.outcome_zh.trim() || /undefined/.test(c.outcome_zh)) {
        errors.push(`${id} choice[${idx}]: invalid or missing outcome_zh`);
      }
      if (!c.state_effects || typeof c.state_effects !== "object") {
        errors.push(`${id} choice[${idx}]: missing state_effects object`);
      }
    });
  }

  const allText = [
    ev.title_zh ?? "",
    ev.narration_zh ?? "",
    ...(ev.choices ?? []).flatMap((c) => [c.label_zh ?? "", c.outcome_zh ?? ""]),
  ].join(" ");

  const foundParams = new Set();
  for (const m of allText.matchAll(/\{([a-z0-9_]+)\}/g)) {
    const key = m[1];
    if (!VALID_PARAMS.has(key)) errors.push(`${id}: unknown placeholder {${key}}`);
    foundParams.add(key);
  }
  const declared = new Set(ev.uses_params ?? []);
  for (const p of foundParams) {
    if (!declared.has(p)) errors.push(`${id}: placeholder {${p}} used in text but missing from uses_params`);
  }
  for (const p of declared) {
    if (!foundParams.has(p)) errors.push(`${id}: uses_params declares "${p}" but not used in text`);
  }

  if (allText.includes("早婚")) errors.push(`${id}: forbidden word "早婚"`);
  if (allText.includes("{caregiver}{caregiver}")) errors.push(`${id}: double "{caregiver}{caregiver}"`);
  if (ev.location !== "school" && ev.location !== "center" && /黑板|教室|下課鐘|老師點名/.test(allText)) {
    if (ev.location !== "commute" && ev.slot_role !== "after_school") {
      errors.push(`${id}: school term in non-school location (${ev.location})`);
    }
  }
  if (ev.caregiver_presence === "absent" && allText.includes("全家圍坐")) {
    errors.push(`${id}: "全家圍坐" when caregiver_presence === "absent"`);
  }
  if (ev.requires?.has_electricity === false && /電燈|電視|冰箱/.test(allText)) {
    errors.push(`${id}: electricity appliance in has_electricity=false event`);
  }

  const req = ev.requires ?? {};
  if (/雪|暖氣|寒風|積雪|冰雪|冬衣|結冰/.test(allText)) {
    const hasSnowWeather = Array.isArray(req.weather_today) && req.weather_today.includes("snowy_cold");
    const hasColdClimate =
      Array.isArray(req.climate_zones) &&
      req.climate_zones.some((c) => c === "continental_cold" || c === "highland" || c === "temperate");
    if (!hasSnowWeather && !hasColdClimate) {
      errors.push(`${id}: snow/cold/heater text requires weather_today=["snowy_cold"] or cold climate_zones`);
    }
  }
  if (/海風|海浪|橄欖樹|地中海/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || req.climate_zones.length === 0) {
      errors.push(`${id}: Mediterranean/coastal text requires specific climate_zones (not "any")`);
    }
  }
  if (/線上|網路|上網|Wi-Fi|教學影片|手機螢幕|平板/.test(allText)) {
    if (req.has_internet !== true) errors.push(`${id}: internet/tablet/online text requires has_internet: true`);
  }
  if (/電燈|電視|冰箱|電腦|冷氣|電風扇/.test(allText)) {
    if (req.has_electricity !== true) errors.push(`${id}: electricity appliance text requires has_electricity: true`);
  }
  if (/下午學校沒有課|半天課/.test(allText)) {
    if (!Array.isArray(req.day_schedules) || !req.day_schedules.includes("shift_school_morning")) {
      errors.push(`${id}: half-day/no-afternoon-class text requires day_schedules: ["shift_school_morning"]`);
    }
  }
  if (/下起大雨|撐傘|雨滴|淋濕|雨衣|暴雨|雷雨/.test(allText)) {
    if (!Array.isArray(req.weather_today) || !req.weather_today.includes("rainy")) {
      errors.push(`${id}: rain text requires weather_today containing "rainy"`);
    }
  }
  if (/烈日|酷熱|沙塵|乾旱|炙熱/.test(allText)) {
    const hasHotDry = Array.isArray(req.weather_today) && req.weather_today.includes("hot_dry");
    const hasDryClimate =
      Array.isArray(req.climate_zones) && req.climate_zones.some((c) => c === "arid" || c === "tropical_dry");
    if (!hasHotDry && !hasDryClimate) {
      errors.push(`${id}: hot/dry/dust text requires weather_today=["hot_dry"] or arid/tropical_dry climate_zones`);
    }
  }
  if (/芒果樹|椰子樹|香蕉葉|熱帶/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || !req.climate_zones.some((c) => c.startsWith("tropical"))) {
      errors.push(`${id}: tropical plant text requires tropical climate_zones`);
    }
  }
  if (/十二歲|初中一年級/.test(allText)) {
    if (!Array.isArray(req.age_brackets) || req.age_brackets.length !== 1 || req.age_brackets[0] !== "12") {
      errors.push(`${id}: age-12/middle-school text requires age_brackets: ["12"]`);
    }
  }
  if (/沙漠|風沙/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || req.climate_zones.length !== 1 || req.climate_zones[0] !== "arid") {
      errors.push(`${id}: desert/sandstorm (沙漠|風沙) text requires climate_zones strictly ["arid"]`);
    }
  }
  if (/高山|高原|駱馬|牧笛/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || req.climate_zones.length !== 1 || req.climate_zones[0] !== "highland") {
      errors.push(`${id}: highland (高山|高原|駱馬|牧笛) text requires climate_zones strictly ["highland"]`);
    }
  }
  if (/海風|海浪|橄欖樹/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || req.climate_zones.length !== 1 || req.climate_zones[0] !== "mediterranean") {
      errors.push(`${id}: mediterranean (海風|海浪|橄欖樹) text requires climate_zones strictly ["mediterranean"]`);
    }
  }
  if (/芒果樹|椰子樹|香蕉葉|熱帶/.test(allText)) {
    const cz = req.climate_zones;
    if (!Array.isArray(cz) || cz.length === 0 || !cz.every((c) => c === "tropical_wet" || c === "tropical_dry")) {
      errors.push(`${id}: tropical (芒果樹|椰子樹|香蕉葉|熱帶) text requires climate_zones subset of ["tropical_wet", "tropical_dry"]`);
    }
  }
  if (ev.location === "school" && /維修攤|街邊小攤|擺攤|賣菜|招攬客人|收錢|送貨|打工|做工|作坊|老闆|田裡|除草|收割|採收|補胎|攤位/.test(allText)) {
    errors.push(`${id}: location "school" cannot contain workplace/errand text`);
  }
  if (ev.slot_role === "morning_class" && ev.location !== "school" && ev.location !== "center" && ev.location !== "commute") {
    errors.push(`${id}: slot_role "${ev.slot_role}" must have location "school", "center", or "commute" (got "${ev.location}")`);
  }
  if (ev.slot_role === "afternoon_class" && ev.location !== "school" && ev.location !== "center") {
    errors.push(`${id}: slot_role "${ev.slot_role}" must have location "school" or "center" (got "${ev.location}")`);
  }
  if (/陣雨|雨點/.test(allText)) {
    const wt = req.weather_today;
    if (!Array.isArray(wt) || wt.length !== 1 || wt[0] !== "rainy") {
      errors.push(`${id}: rain shower (陣雨|雨點) text requires weather_today: ["rainy"]`);
    }
  }
  if (/筷子|碗筷/.test(allText)) {
    errors.push(`${id}: East-Asian utensil (筷子|碗筷) should be replaced with 碗盤/餐具`);
  }
  if (/晨禱/.test(allText)) {
    const rel = req.religions;
    if (!Array.isArray(rel) || rel.length === 0 || !rel.every((r) => r === "muslim" || r === "christian")) {
      errors.push(`${id}: morning prayer (晨禱) text requires religions subset of ["muslim", "christian"]`);
    }
  }
  if (/販賣機|社區練習室|麵包坊/.test(allText)) {
    if (!Array.isArray(req.urban_rural) || req.urban_rural.length !== 1 || req.urban_rural[0] !== "urban") {
      errors.push(`${id}: urban venue (販賣機|社區練習室|麵包坊) text requires urban_rural: ["urban"]`);
    }
  }
  if (/販賣機|社區練習室/.test(allText)) {
    const pt = req.ppp_tiers;
    if (!Array.isArray(pt) || pt.length === 0 || !pt.every((t) => t === "tier_3" || t === "tier_4")) {
      errors.push(`${id}: tier_3/4 venue (販賣機|社區練習室) text requires ppp_tiers subset of ["tier_3", "tier_4"]`);
    }
  }
  if (/客廳的電燈/.test(allText)) {
    const fdt = ev.forbids?.dwelling_types ?? [];
    if (!fdt.includes("refugee_camp") || !fdt.includes("idp_shelter")) {
      errors.push(`${id}: 客廳的電燈 text must forbid dwelling_types ["refugee_camp", "idp_shelter"]`);
    }
  }
  if (/夜間識字|白天工作結束後|夜間補習/.test(allText)) {
    const ds = req.day_schedules;
    const pt = req.ppp_tiers;
    if (!Array.isArray(ds) || ds.length !== 1 || ds[0] !== "full_time_work") {
      errors.push(`${id}: evening literacy/work-end text requires day_schedules: ["full_time_work"]`);
    }
    if (!Array.isArray(pt) || pt.length === 0 || !pt.every((t) => t === "tier_1" || t === "tier_2")) {
      errors.push(`${id}: evening literacy/work-end text requires ppp_tiers subset of ["tier_1", "tier_2"]`);
    }
  }
  if (/濕熱/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || req.climate_zones.length !== 1 || req.climate_zones[0] !== "tropical_wet") {
      errors.push(`${id}: humid-tropical (濕熱) text requires climate_zones strictly ["tropical_wet"]`);
    }
  }
  if (/電梯|地鐵|捷運|超市|科學館|百貨|紅綠燈/.test(allText)) {
    if (!Array.isArray(req.urban_rural) || req.urban_rural.length !== 1 || req.urban_rural[0] !== "urban") {
      errors.push(`${id}: urban-only text requires urban_rural: ["urban"]`);
    }
  }
  if (/農田|稻田|水井|村口|羊群|柴火|山路|梯田|牧場/.test(allText)) {
    if (!Array.isArray(req.urban_rural) || req.urban_rural.length !== 1 || req.urban_rural[0] !== "rural") {
      errors.push(`${id}: rural-only text requires urban_rural: ["rural"]`);
    }
  }
  if (/安置營|臨時帳篷|營區水站/.test(allText)) {
    if (!Array.isArray(req.special_flags) || !req.special_flags.includes("is_displaced")) {
      errors.push(`${id}: displaced-shelter text requires special_flags containing "is_displaced"`);
    }
  }
  if (/家園的照護老師|保育員|育幼院/.test(allText)) {
    const ct = req.caregiver_types;
    if (!Array.isArray(ct) || !ct.every((c) => c === "institutional_staff")) {
      errors.push(`${id}: institutional staff text requires caregiver_types: ["institutional_staff"]`);
    }
  }
  if (/大雨/.test(allText)) {
    if (!Array.isArray(req.weather_today) || !req.weather_today.includes("rainy")) {
      errors.push(`${id}: heavy rain text requires weather_today: ["rainy"]`);
    }
  }
  if (/熱帶的夜晚/.test(allText)) {
    if (!Array.isArray(req.climate_zones) || !req.climate_zones.includes("tropical_wet")) {
      errors.push(`${id}: tropical night text requires climate_zones: ["tropical_wet"]`);
    }
  }
  if (/白天工作|白天也要工作/.test(allText)) {
    const ds = req.day_schedules;
    if (!Array.isArray(ds) || !ds.every((d) => d === "full_time_work" || d === "school_plus_work")) {
      errors.push(`${id}: daytime-work text requires day_schedules subset of ["full_time_work", "school_plus_work"]`);
    }
  }
  if (/學校餐廳|校園裡|學校提供|學校下午安排校外教學/.test(allText)) {
    if (ev.location !== "school") {
      errors.push(`${id}: school-campus text requires location: "school" (got "${ev.location}")`);
    }
  }
  if (/下午上課/.test(allText)) {
    const ds = req.day_schedules;
    if (!Array.isArray(ds) || !ds.every((d) => d === "full_day_school" || d === "shift_school_afternoon")) {
      errors.push(`${id}: afternoon-class text requires day_schedules subset of ["full_day_school", "shift_school_afternoon"]`);
    }
  }
  if (/老\{caregiver\}|小\{caregiver\}/.test(allText)) {
    errors.push(`${id}: awkward 老{caregiver}/小{caregiver} phrasing`);
  }
  if (/\{dwelling_name\}裡/.test(allText)) {
    errors.push(`${id}: {dwelling_name}裡 causes double 裡 (家裡裡)`);
  }
  if (/晚上九點半/.test(allText)) {
    errors.push(`${id}: 晚上九點半 exceeds evening window (18:30-21:00)`);
  }
  if (/明天還有課|明天要上課/.test(allText)) {
    const ds = req.day_schedules;
    const schoolSet = new Set(["full_day_school", "shift_school_morning", "shift_school_afternoon", "school_plus_work"]);
    if (!Array.isArray(ds) || !ds.every((d) => schoolSet.has(d))) {
      errors.push(`${id}: 明天還有課/要上課 requires school day_schedules`);
    }
  }
  if (/弟弟|妹妹|弟妹|姊姊/.test(allText) || (/哥哥/.test(allText) && !allText.includes("志工哥哥"))) {
    if (req.has_siblings !== true) {
      errors.push(`${id}: sibling term requires has_siblings: true`);
    }
  }
  if (/生字|寫生字|功課|寫作業|聯絡簿|考卷|考試|背單字|學校|上課|課堂|老師|書包|放學|同學|黑板|教室|下課鐘|課文|課本|複習/.test(allText)) {
    const ds = req.day_schedules;
    const allowedSchoolOrCenter = new Set([
      "full_day_school",
      "shift_school_morning",
      "shift_school_afternoon",
      "school_plus_work",
      "detention_center",
    ]);
    if (ev.location === "school" && !/夜間識字|夜間補習|不用去學校|沒去學校|不能去學校|沒能去學校/.test(allText) && (!Array.isArray(ds) || ds.length === 0 || !ds.every((d) => allowedSchoolOrCenter.has(d)))) {
      errors.push(`${id}: school/homework/課文 term requires day_schedules restricted to school/center schedules`);
    }
  }
  if (/沒接通電|沒有接通電/.test(allText)) {
    const ur = req.urban_rural;
    if (req.has_electricity !== false || !Array.isArray(ur) || ur.length !== 1 || ur[0] !== "rural") {
      errors.push(`${id}: no-grid-electricity text requires has_electricity: false and urban_rural: ["rural"]`);
    }
  }
  if (/高原|牧笛|羊群/.test(allText)) {
    const cz = req.climate_zones;
    const ur = req.urban_rural;
    if (!Array.isArray(cz) || !cz.includes("highland") || !Array.isArray(ur) || ur[0] !== "rural") {
      errors.push(`${id}: highland/pastoral text requires climate_zones: ["highland"] and urban_rural: ["rural"]`);
    }
  }
  if (/旱季/.test(allText)) {
    const cz = req.climate_zones;
    if (!Array.isArray(cz) || !cz.every((c) => c === "tropical_dry" || c === "arid")) {
      errors.push(`${id}: dry-season (旱季) text requires climate_zones subset of ["tropical_dry", "arid"]`);
    }
  }
  if (/濕熱的中午/.test(allText)) {
    const cz = req.climate_zones;
    if (!Array.isArray(cz) || !cz.every((c) => c === "tropical_wet")) {
      errors.push(`${id}: humid tropical noon text requires climate_zones: ["tropical_wet"]`);
    }
  }
  if (/家園的照護老師/.test(allText)) {
    const ct = req.caregiver_types;
    if (!Array.isArray(ct) || !ct.every((c) => c === "institutional_staff")) {
      errors.push(`${id}: institutional staff (家園的照護老師) text requires caregiver_types: ["institutional_staff"]`);
    }
  }
}

if (errors.length > 0) {
  console.error(`audit_events FAILED (${errors.length} errors):`);
  for (const err of errors.slice(0, 50)) console.error("  -", err);
  process.exit(1);
}

console.log(`audit_events PASSED: ${events.length} v3 events validated with 0 errors.`);
