import fs from "node:fs";
import path from "node:path";

const INPUT_PATH = "/Users/enid/Documents/vibe/one-day-kids/data/raw/events_qualitative.json";
const OUTPUT_PATH = INPUT_PATH;

const WHITELIST_PARAMS = new Set([
  "caregiver",
  "caregiver_pronoun",
  "away_parents",
  "sibling",
  "peer",
  "dwelling_name",
  "play_spot",
  "study_tool",
  "work_place",
  "disaster_hazard",
]);

const raw = JSON.parse(fs.readFileSync(INPUT_PATH, "utf8"));

function allText(ev) {
  return [
    ev.title_zh || "",
    ev.narration_zh || "",
    ...(ev.choices || []).flatMap((c) => [c.label_zh || "", c.outcome_zh || ""]),
  ].join("\n");
}

function extractParams(ev) {
  const text = allText(ev);
  const found = new Set();
  for (const m of text.matchAll(/\{([^}]+)\}/g)) {
    if (!WHITELIST_PARAMS.has(m[1])) {
      throw new Error(`Unknown placeholder {${m[1]}} in event ${ev.id}`);
    }
    found.add(m[1]);
  }
  return [...found];
}

function normalizeArrayOrAny(val, allValues) {
  if (!val || val === "any") return "any";
  if (Array.isArray(val)) {
    if (val.length === 0) return "any";
    if (allValues && allValues.every((v) => val.includes(v))) return "any";
    return val;
  }
  return val;
}

function inferLocationAndRole(ev, tc) {
  const slot = ev.time_slot;
  const text = allText(ev);
  const reqSched = tc.requires_day_schedule || [];
  const forbidSched = tc.forbids_day_schedule || [];

  if (reqSched.length === 1 && reqSched[0] === "detention_center") {
    const roleMap = {
      early_morning: "wake_up",
      morning: "morning_class",
      noon: "lunch",
      afternoon: "afternoon_work_or_home",
      evening: ev.is_dinner_event ? "dinner" : "bedtime",
    };
    return { location: "center", slot_role: roleMap[slot] };
  }

  if (slot === "early_morning") {
    return { location: "home", slot_role: "wake_up" };
  }

  if (slot === "morning") {
    const isSchool =
      forbidSched.includes("not_in_school_home") &&
      forbidSched.includes("full_time_work") &&
      !reqSched.includes("not_in_school_home") &&
      !reqSched.includes("full_time_work");
    const isWork =
      reqSched.includes("full_time_work") ||
      /工作|作坊|攤位|農田|搬貨|打工/.test(text);
    const isHome =
      reqSched.includes("not_in_school_home") ||
      reqSched.includes("shift_school_afternoon") ||
      /在家|家務|掃地|洗碗|照顧/.test(text);

    if (isSchool || /教室|老師|上課|黑板|同學|學校|課本/.test(text)) {
      return { location: "school", slot_role: "morning_class" };
    }
    if (isWork) {
      return { location: "workplace", slot_role: "morning_home_or_work" };
    }
    if (isHome) {
      return { location: "home", slot_role: "morning_home_or_work" };
    }
    return { location: "school", slot_role: "morning_class" };
  }

  if (slot === "noon") {
    if (/餐廳|食堂|營養午餐|學校|同學|教室/.test(text) && !forbidSched.includes("full_day_school")) {
      return { location: "school", slot_role: "lunch" };
    }
    if (reqSched.includes("full_time_work") || /工地|作坊|攤位|老闆/.test(text)) {
      return { location: "workplace", slot_role: "lunch" };
    }
    return { location: "home", slot_role: "lunch" };
  }

  if (slot === "afternoon") {
    if (reqSched.includes("shift_school_afternoon") || (/教室|老師|黑板|下午班/.test(text) && !/放學/.test(text))) {
      return { location: "school", slot_role: "afternoon_class" };
    }
    if (/放學路上|回家路上|公車|走路回家|校門口/.test(text)) {
      return { location: "commute", slot_role: "after_school" };
    }
    if (/公園|空地|操場|巷口|鄰居|踢球|跳繩|玩/.test(text) && !reqSched.includes("full_time_work")) {
      return { location: "neighborhood", slot_role: "after_school" };
    }
    if (reqSched.includes("full_time_work") || reqSched.includes("school_plus_work") || /打工|攤位|作坊|農田|幫忙做工/.test(text)) {
      return { location: "workplace", slot_role: "afternoon_work_or_home" };
    }
    if (reqSched.includes("not_in_school_home")) {
      return { location: "home", slot_role: "afternoon_work_or_home" };
    }
    return { location: "neighborhood", slot_role: "after_school" };
  }

  if (slot === "evening") {
    const isDinner = Boolean(ev.is_dinner_event) || /晚餐|晚飯|吃飯|餐桌|盛飯/.test(ev.title_zh + ev.narration_zh);
    return {
      location: "home",
      slot_role: isDinner ? "dinner" : "bedtime",
    };
  }

  return { location: "home", slot_role: "wake_up" };
}

function inferCaregiverPresence(ev, tc, location) {
  const text = allText(ev);
  const forbidEvening = tc.forbids_caregiver_evening_presence || [];
  if (forbidEvening.includes("caregiver_away")) return "present";
  if (/還沒回來|還沒回家|加班|不在家|獨自|一個人吃/.test(text)) return "absent";
  if (location === "school" || location === "commute" || location === "workplace") {
    if (!text.includes("{caregiver}")) return "any";
  }
  if (text.includes("{caregiver}") && (location === "home" || ev.time_slot === "early_morning" || ev.time_slot === "evening")) {
    return "present";
  }
  return "any";
}

function fixTextMismatches(ev) {
  const fixStr = (s) => {
    if (!s) return s;
    let out = s;
    // If {caregiver} appears in the event, replace standalone 她/他 referring to caregiver with {caregiver_pronoun}
    if (out.includes("{caregiver}")) {
      out = out.replace(/\{caregiver\}([^。！？]*?)([她他])/g, "{caregiver}$1{caregiver_pronoun}");
    }
    // Replace 爸爸媽媽 when it means away migrant parents
    if (/外地|打工|寄錢|想念爸爸媽媽|寫信給爸爸媽媽|電話.*爸爸媽媽/.test(out)) {
      out = out.replace(/爸爸媽媽/g, "{away_parents}");
    }
    return out;
  };

  ev.title_zh = fixStr(ev.title_zh);
  ev.narration_zh = fixStr(ev.narration_zh);
  if (Array.isArray(ev.choices)) {
    for (const c of ev.choices) {
      c.label_zh = fixStr(c.label_zh);
      c.outcome_zh = fixStr(c.outcome_zh);
    }
  }
  return ev;
}

const migratedEvents = raw.events.map((orig) => {
  const ev = structuredClone(orig);
  fixTextMismatches(ev);

  const tc = ev.trigger_conditions || {};
  const { location, slot_role } = inferLocationAndRole(ev, tc);
  const caregiver_presence = inferCaregiverPresence(ev, tc, location);
  const uses_params = extractParams(ev);

  const infra = tc.infra_flags || [];
  const has_safe_water = infra.includes("no_safe_water") ? false : infra.includes("has_safe_water") ? true : "any";
  const has_electricity = infra.includes("no_electricity") ? false : infra.includes("has_electricity") ? true : "any";
  const has_internet = infra.includes("has_internet") ? true : infra.includes("no_internet") ? false : "any";

  const special_flags = Array.isArray(tc.special_flags) ? tc.special_flags : [];
  const away_parents_status = uses_params.includes("away_parents") ? ["migrant_workers"] : "any";

  const requires = {
    day_schedules: normalizeArrayOrAny(tc.requires_day_schedule),
    urban_rural: normalizeArrayOrAny(tc.urban_rural, ["urban", "rural"]),
    ppp_tiers: normalizeArrayOrAny(tc.ppp_tiers, ["tier_1", "tier_2", "tier_3", "tier_4"]),
    climate_zones: normalizeArrayOrAny(tc.climate_geo_tags),
    weather_today: normalizeArrayOrAny(tc.requires_weather),
    caregiver_types: "any",
    away_parents_status,
    has_siblings: typeof tc.has_siblings === "boolean" ? tc.has_siblings : "any",
    has_safe_water,
    has_electricity,
    has_internet,
    religions: normalizeArrayOrAny(tc.cultural_tags),
    age_brackets: normalizeArrayOrAny(tc.age_bracket, ["8_to_11", "12"]),
    sexes: normalizeArrayOrAny(tc.sex, ["male", "female"]),
    special_flags,
  };

  const forbids = {};
  const fw = ev.forbids_weather || tc.forbids_weather;
  if (Array.isArray(fw) && fw.length > 0) forbids.weather_today = fw;
  if (Array.isArray(tc.forbids_day_schedule) && tc.forbids_day_schedule.length > 0) {
    forbids.day_schedules = tc.forbids_day_schedule;
  }
  if (tc.forbid_orphan) forbids.is_orphan = true;

  const isLayerC = special_flags.length > 0;
  const isLayerB =
    !isLayerC &&
    (has_safe_water !== "any" ||
      has_electricity !== "any" ||
      has_internet !== "any" ||
      requires.weather_today !== "any" ||
      requires.climate_zones !== "any" ||
      requires.religions !== "any" ||
      requires.has_siblings !== "any" ||
      requires.away_parents_status !== "any" ||
      requires.ppp_tiers !== "any");

  const layer = isLayerC ? "C" : isLayerB ? "B" : "A";

  const out = {
    id: ev.id,
    layer,
    slot_id: ev.time_slot,
    location,
    slot_role,
    caregiver_presence,
    requires,
    forbids,
    uses_params,
    weight: ev.weight ?? 1.0,
    title_zh: ev.title_zh,
    narration_zh: ev.narration_zh,
    choices: ev.choices,
  };
  if (ev.glossary) out.glossary = ev.glossary;
  if (ev.source_basis) out.source_basis = ev.source_basis;
  return out;
});

const output = {
  version: "3.0",
  provenance: {
    ...raw.provenance,
    schema_version: "3.0.0",
  },
  time_slots: raw.time_slots,
  events: migratedEvents,
};

fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + "\n", "utf8");
console.log(`Migrated ${migratedEvents.length} events to v3.0.`);
