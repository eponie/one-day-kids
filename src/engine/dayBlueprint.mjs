import { createDayWorldState } from "./dayDirector.mjs";
import { buildCharacterFlags, buildCharacterParams } from "./flagsParams.mjs";

/**
 * Create a single-source-of-truth DayBlueprint (Section 3) for all 7 day_schedules.
 * Guarantees strictly monotonic timestamps across all 5 slots.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {() => number} [rng=Math.random]
 * @returns {import("./types.d.ts").DayBlueprint}
 */
export function createDayBlueprint(character, rng = Math.random, options = {}) {
  const baseWorldState = createDayWorldState(character, rng);
  const worldState = options?.dayWorldState
    ? { ...baseWorldState, ...options.dayWorldState }
    : baseWorldState;
  const flags = buildCharacterFlags(character, worldState, rng);
  if (options?.dayWorldState?.day_schedule) {
    const ds = options.dayWorldState.day_schedule;
    if (ds === "school_full_day") flags.day_schedule = "full_day_school";
    else if (ds === "school_half_day") flags.day_schedule = "shift_school_morning";
    else if (ds === "work_or_chores_day") flags.day_schedule = flags.has_child_labor ? "full_time_work" : "not_in_school_home";
    else if (ds === "detention_center_day") flags.day_schedule = "detention_center";
    else flags.day_schedule = ds;
  }
  if (options?.dayWorldState?.weather_today) {
    flags.weather_today = options.dayWorldState.weather_today;
  }
  const params = buildCharacterParams(character, flags);

  const schedule = flags.day_schedule;
  const caregiverPresenceEvening =
    worldState.caregiver_evening_presence === "still_at_work_late" ||
    worldState.caregiver_evening_presence === "working_late" ||
    worldState.caregiver_evening_presence === "self_care_alone"
      ? "absent"
      : "present";

  const rawLocked =
    flags.has_child_labor && flags.has_heavy_chores
      ? 3
      : flags.has_child_labor || flags.has_heavy_chores
        ? 2
        : 0;
  const rawLocked2h =
    flags.has_child_labor && flags.has_heavy_chores
      ? 2
      : flags.has_child_labor || flags.has_heavy_chores
        ? 1
        : 0;

  /** @type {import("./types.d.ts").BlueprintSlot[]} */
  let slots;

  if (schedule === "full_day_school") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:30", end: "07:30", start_min: 390, end_min: 450, label_zh: "清晨 06:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here", ...(flags.has_siblings ? ["siblings_here"] : [])],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:30", end: "11:30", start_min: 510, end_min: 690, label_zh: "上午 08:30" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["teacher", "classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["morning_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午在學校發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午吃飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon_class",
        event_slot_id: "afternoon",
        time_window: { start: "13:30", end: "15:30", start_min: 810, end_min: 930, label_zh: "下午 13:30" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["teacher", "classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["afternoon_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 下午上課時發生了什麼事？",
      },
      {
        slot_id: "after_school",
        event_slot_id: "afternoon",
        time_window: { start: "15:45", end: "18:00", start_min: 945, end_min: 1080, label_zh: "放學後 15:45" },
        location: "neighborhood",
        allowed_locations: ["commute", "neighborhood"],
        present_people: ["peers"],
        caregiver_presence: "absent",
        allowed_roles: ["after_school"],
        planner: {
          mode: "pre_dinner_2h",
          hours: 2,
          locked_hours: rawLocked2h,
          window_zh: "16:00–18:00",
          start_min: 960,
          end_min: 1080,
          label_zh: "安排放學後的 2 小時 16:00",
          order: "after_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 放學時發生了什麼事？",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else if (schedule === "shift_school_morning") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:30", end: "07:30", start_min: 390, end_min: 450, label_zh: "清晨 06:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:00", end: "11:30", start_min: 480, end_min: 690, label_zh: "上午 08:00" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["teacher", "classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["morning_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午班上課時發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 放學回家吃午飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "13:30", end: "17:30", start_min: 810, end_min: 1050, label_zh: "下午 13:30" },
        location: "neighborhood",
        allowed_locations: ["home", "neighborhood"],
        present_people: ["peers"],
        caregiver_presence: "absent",
        allowed_roles: ["after_school"],
        planner: {
          mode: "afternoon_3h",
          hours: 3,
          locked_hours: rawLocked,
          window_zh: "13:30–16:30",
          start_min: 810,
          end_min: 990,
          label_zh: "安排午後的 3 小時 13:30",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 傍晚時分發生了什麼事？（約 17:00）",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else if (schedule === "shift_school_afternoon") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:30", end: "07:30", start_min: 390, end_min: 450, label_zh: "清晨 06:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "09:00", end: "11:45", start_min: 540, end_min: 705, label_zh: "上午 09:00" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["morning_home_or_work"],
        planner: {
          mode: "morning_2h",
          hours: 2,
          locked_hours: rawLocked2h,
          window_zh: "09:00–11:00",
          start_min: 540,
          end_min: 660,
          label_zh: "安排上午的 2 小時（09:00–11:00，去上下午班前）",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 上午在家裡發生了什麼事？（約 11:15）",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "home",
        allowed_locations: ["home", "commute"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午在家吃午飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "13:30", end: "17:30", start_min: 810, end_min: 1050, label_zh: "下午 13:30" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["teacher", "classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["afternoon_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 下午班上課時發生了什麼事？",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else if (schedule === "school_plus_work") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:00", end: "07:00", start_min: 360, end_min: 420, label_zh: "清晨 06:00" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:00", end: "11:30", start_min: 480, end_min: 690, label_zh: "上午 08:00" },
        location: "school",
        allowed_locations: ["school"],
        present_people: ["teacher", "classmates"],
        caregiver_presence: "absent",
        allowed_roles: ["morning_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午在學校發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午吃飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "14:00", end: "17:45", start_min: 840, end_min: 1065, label_zh: "下午 14:00" },
        location: flags.has_child_labor ? "workplace" : "home",
        allowed_locations: flags.has_child_labor ? ["workplace"] : ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["afternoon_work_or_home"],
        planner: {
          mode: "afternoon_3h",
          hours: 3,
          locked_hours: rawLocked,
          window_zh: "14:00–17:00",
          start_min: 840,
          end_min: 1020,
          label_zh: "安排午後的 3 小時 14:00",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 傍晚時分發生了什麼事？（約 17:15）",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else if (schedule === "not_in_school_home") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:30", end: "07:30", start_min: 390, end_min: 450, label_zh: "清晨 06:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:30", end: "11:30", start_min: 510, end_min: 690, label_zh: "上午 08:30" },
        location: "home",
        allowed_locations: ["home", "neighborhood"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["morning_home_or_work"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午在家裡發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午吃飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "13:30", end: "17:30", start_min: 810, end_min: 1050, label_zh: "下午 13:30" },
        location: "home",
        allowed_locations: ["home", "neighborhood"],
        present_people: ["peers"],
        caregiver_presence: "absent",
        allowed_roles: ["afternoon_work_or_home"],
        planner: {
          mode: "afternoon_3h",
          hours: 3,
          locked_hours: rawLocked,
          window_zh: "13:30–16:30",
          start_min: 810,
          end_min: 990,
          label_zh: "安排午後的 3 小時 13:30",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 傍晚時分發生了什麼事？（約 17:00）",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else if (schedule === "full_time_work") {
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "05:45", end: "07:00", start_min: 345, end_min: 420, label_zh: "清晨 05:45" },
        location: "home",
        allowed_locations: ["home"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:00", end: "11:30", start_min: 480, end_min: 690, label_zh: "上午 08:00" },
        location: "workplace",
        allowed_locations: ["workplace"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["morning_home_or_work"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午工作時發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "workplace",
        allowed_locations: ["workplace"],
        present_people: ["peers"],
        caregiver_presence: "absent",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午休息吃飯時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "14:00", end: "17:45", start_min: 840, end_min: 1065, label_zh: "下午 14:00" },
        location: "workplace",
        allowed_locations: ["workplace", "commute"],
        present_people: ["caregiver_here"],
        caregiver_presence: "present",
        allowed_roles: ["afternoon_work_or_home"],
        planner: {
          mode: "afternoon_3h",
          hours: 3,
          locked_hours: Math.max(1, rawLocked),
          window_zh: "14:00–17:00",
          start_min: 840,
          end_min: 1020,
          label_zh: "安排午後的 3 小時 14:00",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 傍晚收工時發生了什麼事？（約 17:15）",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:30", end: "21:00", start_min: 1110, end_min: 1260, label_zh: "夜晚 18:30" },
        location: "home",
        allowed_locations: ["home"],
        present_people: [caregiverPresenceEvening === "present" ? "caregiver_here" : "caregiver_away"],
        caregiver_presence: caregiverPresenceEvening,
        allowed_roles: ["dinner", "bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:30", start_min: 1110 },
        event_prompt_zh: "💬 晚間睡前發生了什麼事？",
      },
    ];
  } else {
    // detention_center
    slots = [
      {
        slot_id: "early_morning",
        time_window: { start: "06:30", end: "07:30", start_min: 390, end_min: 450, label_zh: "清晨 06:30" },
        location: "center",
        allowed_locations: ["center"],
        present_people: ["center_staff", "peers"],
        caregiver_presence: "present",
        allowed_roles: ["wake_up"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 清晨在中心醒來時發生了什麼事？",
      },
      {
        slot_id: "morning",
        time_window: { start: "08:30", end: "11:30", start_min: 510, end_min: 690, label_zh: "上午 08:30" },
        location: "center",
        allowed_locations: ["center"],
        present_people: ["center_staff", "peers"],
        caregiver_presence: "present",
        allowed_roles: ["morning_class"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 上午在中心課程時發生了什麼事？",
      },
      {
        slot_id: "noon",
        time_window: { start: "12:00", end: "13:00", start_min: 720, end_min: 780, label_zh: "中午 12:00" },
        location: "center",
        allowed_locations: ["center"],
        present_people: ["center_staff", "peers"],
        caregiver_presence: "present",
        allowed_roles: ["lunch"],
        planner: null,
        dinner_checkin: null,
        event_prompt_zh: "💬 中午在中心餐廳時發生了什麼事？",
      },
      {
        slot_id: "afternoon",
        time_window: { start: "14:00", end: "17:00", start_min: 840, end_min: 1020, label_zh: "下午 14:00" },
        location: "center",
        allowed_locations: ["center"],
        present_people: ["center_staff", "peers"],
        caregiver_presence: "present",
        allowed_roles: ["afternoon_work_or_home"],
        planner: {
          mode: "center_2h",
          hours: 2,
          locked_hours: 0,
          window_zh: "14:00–16:00",
          start_min: 840,
          end_min: 960,
          label_zh: "安排中心下午的 2 堂活動 14:00",
          order: "before_event",
        },
        dinner_checkin: null,
        event_prompt_zh: "💬 中心下午活動時發生了什麼事？（約 16:30）",
      },
      {
        slot_id: "evening",
        time_window: { start: "18:00", end: "21:00", start_min: 1080, end_min: 1260, label_zh: "夜晚 18:00" },
        location: "center",
        allowed_locations: ["center"],
        present_people: ["center_staff", "peers"],
        caregiver_presence: "present",
        allowed_roles: ["bedtime"],
        planner: null,
        dinner_checkin: { enabled: true, time_zh: "18:00", start_min: 1080 },
        event_prompt_zh: "💬 晚間熄燈前發生了什麼事？",
      },
    ];
  }

  return {
    day_schedule: schedule,
    weather_today: flags.weather_today,
    caregiver_evening_presence:
      worldState.caregiver_evening_presence === "group_dining_hall"
        ? "group_dining"
        : worldState.caregiver_evening_presence === "still_at_work_late"
          ? "caregiver_away"
          : "caregiver_here",
    flags,
    params,
    slots,
  };
}
