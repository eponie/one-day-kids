import { bernoulli, weightedPickMap } from "./rng.mjs";

/**
 * Sample today's all-day weather strictly from climate_geo_tag.
 * @param {string} climate
 * @param {() => number} rng
 * @returns {import("./types.d.ts").WeatherToday}
 */
function sampleWeatherToday(climate, rng) {
  if (climate === "arid") return "hot_dry";
  if (climate === "continental_cold") {
    return weightedPickMap({ snowy_cold: 0.55, breezy_cool: 0.3, mild_clear: 0.15 }, rng);
  }
  if (climate === "tropical_wet") {
    return weightedPickMap({ rainy: 0.5, mild_clear: 0.5 }, rng);
  }
  if (climate === "tropical_dry") {
    return weightedPickMap({ hot_dry: 0.65, mild_clear: 0.35 }, rng);
  }
  if (climate === "highland") {
    return weightedPickMap({ breezy_cool: 0.55, mild_clear: 0.3, snowy_cold: 0.15 }, rng);
  }
  if (climate === "mediterranean") {
    return weightedPickMap({ mild_clear: 0.7, breezy_cool: 0.25, rainy: 0.05 }, rng);
  }
  // temperate / default
  return weightedPickMap({ mild_clear: 0.45, breezy_cool: 0.35, rainy: 0.2 }, rng);
}

/**
 * Create a single-source-of-truth DayWorldState locking today's immutable facts
 * (weather, schedule, caregiver evening presence, and time planner spec).
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {() => number} [rng=Math.random]
 * @returns {import("./types.d.ts").DayWorldState}
 */
export function createDayWorldState(character, rng = Math.random) {
  if (!character) {
    throw new TypeError("createDayWorldState requires a CharacterProfile");
  }

  const weatherToday = sampleWeatherToday(character.country?.climate_geo_tag ?? "temperate", rng);

  const inDetention = Boolean(character.special_circumstances?.in_detention);
  const inSchool = Boolean(character.child_outcomes?.in_school);
  const hasLabor = Boolean(character.child_outcomes?.child_labor);
  const hasChores = Boolean(character.child_outcomes?.heavy_chores);
  const isLowerTier = character.ppp_tier === "tier_1" || character.ppp_tier === "tier_2";

  /** @type {import("./types.d.ts").DaySchedule} */
  let daySchedule;
  if (inDetention) {
    daySchedule = "detention_center_day";
  } else if (!inSchool) {
    daySchedule = "work_or_chores_day";
  } else if (isLowerTier && bernoulli(0.22, rng)) {
    daySchedule = "shift_school_afternoon";
  } else if (hasLabor || hasChores || (isLowerTier && bernoulli(0.25, rng))) {
    daySchedule = "school_half_day";
  } else {
    daySchedule = "school_full_day";
  }

  const hh = character.household?.structure ?? "nuclear";
  const sector = character.parents_occupation?.sector ?? "services";

  /** @type {import("./types.d.ts").CaregiverEveningPresence} */
  let caregiverEveningPresence;
  if (hh === "orphan_or_institutional" || inDetention) {
    caregiverEveningPresence = "group_dining_hall";
  } else {
    let pLate = 0.15;
    if (hh === "grandparent_or_kinship" || sector === "agriculture") {
      pLate = 0.05;
    } else if (hh === "single_parent" && (sector === "industry" || sector === "services") && isLowerTier) {
      pLate = 0.55;
    } else if (sector === "industry") {
      pLate = isLowerTier ? 0.4 : 0.15;
    } else if (sector === "services") {
      pLate = isLowerTier ? 0.25 : 0.15;
    }
    caregiverEveningPresence = bernoulli(pLate, rng) ? "still_at_work_late" : "home_for_dinner";
  }

  const rawLocked = hasLabor && hasChores ? 2 : hasLabor || hasChores ? 1 : 0;

  /** @type {import("./types.d.ts").TimePlannerSpec} */
  let timePlannerSpec;
  if (daySchedule === "shift_school_afternoon") {
    timePlannerSpec = {
      enabled: true,
      slot: "morning",
      hours: 2,
      label_zh: "上午的 2 小時（去上下午班前）",
      window_zh: "09:00–11:00",
      mode: "morning_2h",
      total_hours: 2,
      locked_hours: Math.min(1, rawLocked),
      title_zh: "上午的 2 小時（去上下午班前）",
    };
  } else if (daySchedule === "school_full_day") {
    timePlannerSpec = {
      enabled: true,
      slot: "afternoon",
      hours: 2,
      label_zh: "傍晚晚餐前的 2 小時（16:00–18:00）",
      window_zh: "16:00–18:00",
      mode: "pre_dinner_2h",
      total_hours: 2,
      locked_hours: Math.min(1, rawLocked),
      title_zh: "傍晚晚餐前的 2 小時（16:00–18:00）",
    };
  } else if (daySchedule === "detention_center_day") {
    timePlannerSpec = {
      enabled: true,
      slot: "afternoon",
      hours: 2,
      label_zh: "中心下午的 2 堂活動",
      window_zh: "15:00–17:00",
      mode: "center_2h",
      total_hours: 2,
      locked_hours: 0,
      title_zh: "中心下午的 2 堂活動",
    };
  } else {
    timePlannerSpec = {
      enabled: true,
      slot: "afternoon",
      hours: 3,
      label_zh: "午後的 3 小時（13:00–16:00）",
      window_zh: "13:00–16:00",
      mode: "afternoon_3h",
      total_hours: 3,
      locked_hours: rawLocked,
      title_zh: "午後的 3 小時（13:00–16:00）",
    };
  }

  return {
    weather_today: weatherToday,
    day_schedule: daySchedule,
    caregiver_evening_presence: caregiverEveningPresence,
    time_planner_spec: timePlannerSpec,
  };
}
