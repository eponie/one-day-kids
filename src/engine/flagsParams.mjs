import { bernoulli } from "./rng.mjs";

const PLURAL_CAREGIVERS = new Set([
  "爸爸媽媽",
  "阿公和阿嬤",
  "阿姨一家",
  "叔叔一家",
  "寄養家庭的阿姨和叔叔",
  "爸爸媽媽和阿公阿嬤",
  "阿公阿嬤和姑姑一家",
  "媽媽和阿公阿嬤",
  "中心的輔導老師",
  "爸媽和長輩",
]);

/**
 * Derive structured CharacterFlags (Section 2.1) from a CharacterProfile and DayWorldState.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {{ weather_today?: import("./types.d.ts").WeatherToday, day_schedule?: string }} [dayWorldState]
 * @param {() => number} [rng=Math.random]
 * @returns {import("./types.d.ts").CharacterFlags}
 */
export function buildCharacterFlags(character, dayWorldState = {}, rng = Math.random) {
  const sc = character.special_circumstances ?? {};
  const hh = character.household ?? {};
  const co = character.child_outcomes ?? {};
  const infra = character.infrastructure ?? {};

  const inDetention = Boolean(sc.in_detention);
  const inSchool = Boolean(co.in_school);
  const hasLabor = Boolean(co.child_labor);
  const hasChores = Boolean(co.heavy_chores);
  const isOrphan = Boolean(sc.is_orphan);
  const isLowerTier = character.ppp_tier === "tier_1" || character.ppp_tier === "tier_2";

  // Map to the 7 v3 day_schedules
  /** @type {import("./types.d.ts").V3DaySchedule} */
  let daySchedule;
  if (inDetention) {
    daySchedule = "detention_center";
  } else if (!inSchool) {
    daySchedule = hasLabor ? "full_time_work" : "not_in_school_home";
  } else if (hasLabor || hasChores) {
    daySchedule = "school_plus_work";
  } else if (dayWorldState?.day_schedule === "shift_school_afternoon") {
    daySchedule = "shift_school_afternoon";
  } else if (dayWorldState?.day_schedule === "school_half_day") {
    daySchedule = "shift_school_morning";
  } else if (isLowerTier && bernoulli(0.2, rng)) {
    daySchedule = "shift_school_afternoon";
  } else if (isLowerTier && bernoulli(0.2, rng)) {
    daySchedule = "shift_school_morning";
  } else {
    daySchedule = "full_day_school";
  }

  const caregiverZh = hh.caregiver_zh ?? "爸爸媽媽";
  /** @type {import("./types.d.ts").CaregiverType} */
  let caregiverType;
  if (inDetention) {
    caregiverType = "center_staff";
  } else if (hh.structure === "orphan_or_institutional") {
    caregiverType = caregiverZh.includes("寄養") ? "foster_family" : "institutional_staff";
  } else if (hh.structure === "grandparent_or_kinship") {
    caregiverType =
      caregiverZh.includes("阿公") || caregiverZh.includes("阿嬤") ? "grandparents" : "kinship";
  } else if (hh.structure === "single_parent") {
    caregiverType = "single_parent";
  } else if (hh.structure === "extended" && isOrphan) {
    caregiverType = caregiverZh.includes("媽媽") ? "single_parent" : "grandparents";
  } else {
    caregiverType = "both_parents";
  }

  /** @type {import("./types.d.ts").AwayParentsStatus} */
  let awayParentsStatus = "none";
  if (isOrphan) {
    awayParentsStatus = "deceased_orphan";
  } else if (sc.is_displaced && !hh.lives_with_parents) {
    awayParentsStatus = "displaced_separated";
  } else if (hh.structure === "grandparent_or_kinship") {
    awayParentsStatus = "migrant_workers";
  } else if (hh.structure === "single_parent") {
    awayParentsStatus = "separated_parent";
  }

  const siblingsCount = hh.siblings_count ?? 0;
  const hasSiblings = siblingsCount > 0 && !inDetention;
  /** @type {"none" | "older" | "younger" | "both"} */
  let siblingRole = "none";
  if (hasSiblings) {
    if (siblingsCount >= 3) siblingRole = "both";
    else siblingRole = character.age >= 11 ? "older" : "younger";
  }

  const isFosterOrInst = hh.structure === "orphan_or_institutional";
  /** @type {import("./types.d.ts").DisplacementType} */
  let displacementType = "none";
  if (sc.is_displaced) {
    displacementType =
      sc.displacement_cause === "cross_border_refugee"
        ? "conflict_refugee"
        : sc.displacement_cause === "disaster_idp"
          ? "disaster_idp"
          : "conflict_idp";
  }

  /** @type {import("./types.d.ts").DwellingType} */
  let dwellingType;
  if (inDetention) {
    dwellingType = "detention_center";
  } else if (displacementType === "conflict_refugee") {
    dwellingType = "refugee_camp";
  } else if (displacementType !== "none") {
    dwellingType = "idp_shelter";
  } else if (caregiverType === "institutional_staff") {
    dwellingType = "orphanage";
  } else if (caregiverType === "foster_family") {
    dwellingType = "foster_home";
  } else if (character.ppp_tier === "tier_1") {
    dwellingType = "informal_settlement";
  } else if (
    character.residence === "urban" &&
    (character.ppp_tier === "tier_3" || character.ppp_tier === "tier_4")
  ) {
    dwellingType = "home_apartment";
  } else {
    dwellingType = "home_house";
  }

  const rawReligion = character.religion ?? "unaffiliated";
  const religion = rawReligion === "other" ? "folk_or_traditional" : rawReligion;

  return {
    age_bracket: character.age_bracket,
    sex: character.sex,
    day_schedule: daySchedule,
    caregiver_type: caregiverType,
    away_parents_status: awayParentsStatus,
    has_siblings: hasSiblings,
    sibling_role: siblingRole,
    climate_zone: character.country?.climate_geo_tag ?? "temperate",
    weather_today: dayWorldState?.weather_today ?? "mild_clear",
    urban_rural: character.residence,
    dwelling_type: dwellingType,
    ppp_tier: character.ppp_tier,
    has_safe_water: Boolean(infra.safe_water),
    has_electricity: Boolean(infra.electricity),
    has_internet: Boolean(infra.internet),
    religion,
    is_orphan: isOrphan,
    is_foster_or_inst: isFosterOrInst,
    displacement_type: displacementType,
    early_marriage_pressure: Boolean(sc.early_marriage_pressure),
    in_detention: inDetention,
    has_child_labor: hasLabor,
    has_heavy_chores: hasChores,
  };
}

/**
 * Derive safe interpolation CharacterParams (Section 2.2) strictly from CharacterProfile and CharacterFlags.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {import("./types.d.ts").CharacterFlags} flags
 * @returns {import("./types.d.ts").CharacterParams}
 */
export function buildCharacterParams(character, flags) {
  const caregiver = flags.in_detention
    ? "中心的輔導老師"
    : character.household?.caregiver_zh || "媽媽";

  const caregiverPronoun = PLURAL_CAREGIVERS.has(caregiver)
    ? "他們"
    : caregiver === "爸爸"
      ? "他"
      : "她";

  let awayParents = null;
  if (flags.away_parents_status === "migrant_workers") {
    awayParents = "在外地工作的爸爸媽媽";
  } else if (flags.away_parents_status === "separated_parent") {
    awayParents = caregiver === "爸爸" ? "住在另一個城市的媽媽" : "住在另一個城市的爸爸";
  }

  const sibling = flags.has_siblings
    ? flags.sibling_role === "older"
      ? "妹妹"
      : "弟弟"
    : null;

  let peer;
  if (flags.in_detention) {
    peer = "中心裡同組的夥伴";
  } else if (flags.is_foster_or_inst) {
    peer = "院裡同齡的夥伴";
  } else if (flags.day_schedule !== "not_in_school_home" && flags.day_schedule !== "full_time_work") {
    peer = "同班同學";
  } else {
    peer = "隔壁鄰居朋友";
  }

  let dwellingName = "家裡";
  if (flags.dwelling_type === "detention_center") dwellingName = "中心交誼廳";
  else if (flags.dwelling_type === "refugee_camp" || flags.dwelling_type === "idp_shelter") {
    dwellingName = "安置營的帳篷";
  } else if (flags.dwelling_type === "orphanage") dwellingName = "育幼院宿舍";
  else if (flags.dwelling_type === "foster_home") dwellingName = "寄養家庭的客廳";
  else if (flags.dwelling_type === "home_apartment") dwellingName = "小公寓";

  let playSpot;
  if (flags.in_detention) {
    playSpot = "中心庭院";
  } else if (flags.dwelling_type === "refugee_camp" || flags.dwelling_type === "idp_shelter") {
    playSpot = "安置營的空地";
  } else if (flags.urban_rural === "urban") {
    playSpot = flags.ppp_tier === "tier_3" || flags.ppp_tier === "tier_4" ? "社區公園" : "巷口空地";
  } else if (flags.climate_zone === "arid") {
    playSpot = "土牆樹蔭下";
  } else if (flags.climate_zone === "continental_cold") {
    playSpot = "雪地空場";
  } else {
    playSpot = "村子旁的草地空場";
  }

  const studyTool = flags.has_internet
    ? flags.ppp_tier === "tier_4"
      ? "平板電腦"
      : "手機或電腦"
    : character.child_outcomes?.in_school
      ? "紙本課本與鉛筆"
      : "筆記本與鉛筆";

  let workPlace = null;
  if (
    flags.has_child_labor ||
    flags.day_schedule === "full_time_work" ||
    flags.day_schedule === "school_plus_work"
  ) {
    const sector = character.parents_occupation?.sector ?? "agriculture";
    workPlace =
      sector === "agriculture" ? "家裡的農田" : sector === "industry" ? "巷口小作坊" : "市場攤位";
  }

  const disasterHazard =
    flags.displacement_type === "disaster_idp"
      ? character.special_circumstances?.displacement_hazard_zh ?? "颱風與水災"
      : null;

  const tier = flags.ppp_tier ?? "tier_2";
  const inSchool = Boolean(character.child_outcomes?.in_school);
  const religion = flags.religion ?? "";

  let homeSpace;
  if (flags.in_detention) {
    homeSpace = "中心宿舍空間";
  } else if (flags.dwelling_type === "refugee_camp") {
    homeSpace = "臨時帳篷裡";
  } else if (flags.dwelling_type === "idp_shelter") {
    homeSpace = "安置中心空間";
  } else if (tier === "tier_1") {
    homeSpace = flags.urban_rural === "rural" ? "樸素的土磚小屋" : "簡陋的共用小間";
  } else if (tier === "tier_2") {
    homeSpace = "簡樸的磚房客廳";
  } else if (tier === "tier_3") {
    homeSpace = flags.urban_rural === "urban" ? "明亮的公寓客廳" : "整齊的家中客廳";
  } else {
    homeSpace = "寬敞舒適的現代客廳";
  }

  let clothing;
  if (flags.weather_today === "snowy_cold") {
    clothing =
      tier === "tier_1"
        ? "洗得發白的舊厚衣"
        : tier === "tier_2"
          ? "穿了好幾季的保暖棉衣"
          : tier === "tier_3"
            ? "整齊暖和的厚外套與長褲"
            : "質感輕暖的羽絨外套與雪靴";
  } else {
    clothing =
      tier === "tier_1"
        ? "洗得發白但乾淨的舊衣服"
        : tier === "tier_2"
          ? "穿了好幾季的日常棉衣"
          : tier === "tier_3"
            ? "整齊乾淨的上衣與運動鞋"
            : "質感舒適的新外套與機能鞋";
  }

  let dailyMeal;
  if (tier === "tier_1") {
    dailyMeal = "簡單卻填飽肚子的主食與燉豆";
  } else if (tier === "tier_2") {
    dailyMeal = religion === "Hinduism" ? "熱騰騰的家常素飯配兩樣小菜" : "熱騰騰的家常飯菜配兩樣小菜";
  } else if (tier === "tier_3") {
    dailyMeal = religion === "Hinduism" ? "三菜一湯的豐盛家常素菜" : "三菜一湯的豐盛家常菜";
  } else {
    dailyMeal = religion === "Hinduism" ? "營養均衡的素食主菜、熱湯與新鮮水果" : "營養均衡的主菜、熱湯與新鮮水果";
  }

  let dailyItem;
  if (inSchool) {
    dailyItem =
      tier === "tier_1"
        ? "用舊布縫補好的提袋與短鉛筆"
        : tier === "tier_2"
          ? "實用的塑膠水壺與簡單文具"
          : tier === "tier_3"
            ? "輕便背包與整齊的文具盒"
            : "嶄新的多隔層背包與精緻文具組";
  } else {
    dailyItem =
      tier === "tier_1"
        ? "修補好的舊布袋與水壺"
        : tier === "tier_2"
          ? "實用的塑膠水壺與隨身布袋"
          : tier === "tier_3"
            ? "輕便背包與實用水壺"
            : "輕巧實用的水壺與隨身小包";
  }

  const snackOrTreat =
    tier === "tier_1"
      ? "一小塊烤餅與涼開水"
      : tier === "tier_2"
        ? "一份簡單的街邊點心與熱茶"
        : tier === "tier_3"
          ? "餅乾、麵包與牛奶"
          : "新鮮切好的水果盒與優格飲品";

  return {
    caregiver,
    caregiver_pronoun: caregiverPronoun,
    away_parents: awayParents,
    sibling,
    peer,
    dwelling_name: dwellingName,
    play_spot: playSpot,
    study_tool: studyTool,
    work_place: workPlace,
    home_space: homeSpace,
    clothing,
    daily_meal: dailyMeal,
    daily_item: dailyItem,
    snack_or_treat: snackOrTreat,
    disaster_hazard: disasterHazard,
  };
}
