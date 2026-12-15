import {
  createRng,
  weightedPick,
  weightedPickMap,
  bernoulli,
  poissonSample,
} from "./rng.mjs";
import { buildLifeContext, resolveEventTemplate } from "./contextBuilder.mjs";
import { createDayWorldState } from "./dayDirector.mjs";
import { createDayBlueprint } from "./dayBlueprint.mjs";

const VALID_AGES = new Set([8, 9, 10, 11, 12]);
const VALID_HOUSEHOLD_TYPES = new Set([
  "nuclear",
  "extended",
  "single_parent",
  "grandparent_or_kinship",
  "orphan_or_institutional",
]);
const VALID_FORCE_SPECIAL = new Set([
  "is_orphan",
  "is_displaced",
  "early_marriage_pressure",
  "in_detention",
]);
const VALID_FORCE_OUTCOME = new Set(["not_in_school", "child_labor", "heavy_chores"]);

const PPP_TIER_LABELS_ZH = {
  tier_1: "極端貧困 (< $2.15/日 PPP)",
  tier_2: "低收入 ($2.15–$6.85/日 PPP)",
  tier_3: "中等收入 ($6.85–$32.00/日 PPP)",
  tier_4: "高收入 (> $32.00/日 PPP)",
};

const PPP_TIER_USD_DEFAULT = {
  tier_1: "< 2.15",
  tier_2: "2.15 - 6.85",
  tier_3: "6.85 - 32.00",
  tier_4: "> 32.00",
};

const OCCUPATION_ROLES = {
  agriculture: {
    rural: {
      tier_1: "自給小農／季節性農工",
      tier_2: "家庭農戶／小型畜牧",
      tier_3: "商業農戶／合作社農民",
      tier_4: "現代化農場經營者",
    },
    urban: {
      tier_1: "城市邊緣農工／菜市場幫工",
      tier_2: "近郊菜農／園藝工人",
      tier_3: "都市園藝／農產運銷從業人員",
      tier_4: "農業科技／農產企業管理",
    },
  },
  industry: {
    rural: {
      tier_1: "鄉村磚窯／採石或手工零工",
      tier_2: "鄉鎮加工廠／建築工人",
      tier_3: "工業區技術工人／水電師傅",
      tier_4: "精密製造工程師／廠區主管",
    },
    urban: {
      tier_1: "城市建築散工／資源回收",
      tier_2: "成衣或製造業工廠作業員",
      tier_3: "工廠技師／品管或物流人員",
      tier_4: "工程師／製造業研發主管",
    },
  },
  services: {
    rural: {
      tier_1: "村落雜貨幫工／街邊小販",
      tier_2: "鄉村小店鋪／載客或貨運司機",
      tier_3: "鄉鎮教師／診所護理或公務員",
      tier_4: "遠距專業人士／區域機構主管",
    },
    urban: {
      tier_1: "街頭攤販／清潔或搬運零工",
      tier_2: "餐飲店員／外送或計程車司機",
      tier_3: "辦公室職員／護理師／中小學教師",
      tier_4: "專業白領／醫師／科技或金融從業人員",
    },
  },
};

const SECTOR_LABELS_ZH = {
  agriculture: "農業",
  industry: "工業",
  services: "服務業",
};

const HOUSEHOLD_LABELS_ZH = {
  nuclear: "核心家庭（與父母同住）",
  extended: "三代同堂／大家庭",
  single_parent: "單親家庭",
  grandparent_or_kinship: "隔代教養／親屬同住（不與父母同住）",
  orphan_or_institutional: "安置家園／寄養家庭（不與父母同住）",
};

const RELIGION_LABELS_ZH = {
  christian: "基督宗教",
  muslim: "伊斯蘭教",
  hindu: "印度教",
  buddhist: "佛教",
  jewish: "猶太教",
  unaffiliated: "無宗教信仰",
  other: "其他信仰",
};

const CULTURAL_TAG_LABELS_ZH = {
  halal_diet: "清真飲食",
  vegetarian_diet: "素食文化",
  extended_family: "大家庭同住",
  festival_season: "節慶期間",
  no_parents_home: "不與父母同住",
  institutional_care: "安置照護",
};

const TIME_SLOTS = ["early_morning", "morning", "noon", "afternoon", "evening"];

const SLOT_LABELS_ZH = {
  early_morning: "清晨",
  morning: "上午",
  noon: "中午",
  afternoon: "下午",
  evening: "夜晚",
};

const SCHOOL_TIER_DELTA = {
  tier_1: -0.05,
  tier_2: -0.015,
  tier_3: 0.02,
  tier_4: 0.04,
};

const BURDEN_TIER_SCALE = {
  tier_1: 1.4,
  tier_2: 1.15,
  tier_3: 0.7,
  tier_4: 0.25,
};

const RESIDENCES = ["urban", "rural"];
const PPP_TIERS = ["tier_1", "tier_2", "tier_3", "tier_4"];
const SEXES = ["male", "female"];

/**
 * Compute exact outcome probabilities for (country, ageBracket, pppTier, sex).
 * @param {import("./types.d.ts").CountryData} country
 * @param {import("./types.d.ts").AgeBracket} ageBracket
 * @param {import("./types.d.ts").PppTier} pppTier
 * @param {import("./types.d.ts").Sex} sex
 * @returns {{ pSchool: number, pLabor: number, pChores: number }}
 */
function computeOutcomeProbs(country, ageBracket, pppTier, sex) {
  const baseOutcomes = country.age_bracket_outcomes?.[ageBracket]?.[sex] ?? {
    school_attendance: 0.9,
    child_labor: 0.05,
    heavy_chores: 0.05,
  };
  const pSchool = clamp01(baseOutcomes.school_attendance + (SCHOOL_TIER_DELTA[pppTier] ?? 0));
  const burdenScale = BURDEN_TIER_SCALE[pppTier] ?? 1;
  const age12LaborScale = ageBracket === "12" ? 1.2 : 1.0;
  const age12ChoresScale = ageBracket === "12" ? (sex === "female" ? 1.35 : 1.1) : 1.0;
  const pLabor = clamp01(baseOutcomes.child_labor * burdenScale * age12LaborScale);
  const pChores = clamp01(baseOutcomes.heavy_chores * burdenScale * age12ChoresScale);
  return { pSchool, pLabor, pChores };
}

/**
 * Compute exact special circumstance probabilities for (country, ageBracket, sex).
 * @param {import("./types.d.ts").CountryData} country
 * @param {import("./types.d.ts").AgeBracket} ageBracket
 * @param {import("./types.d.ts").Sex} sex
 * @returns {{ pOrphan: number, pDisplaced: number, pEarlyMarriage: number, pDetention: number }}
 */
function computeSpecialProbs(country, ageBracket, sex, householdStructure, hhDist) {
  const spData = country.special_circumstances ?? {};
  const baseOrphan = clamp01(spData.orphan_rate ?? 0.03);
  let pOrphan = 0;
  if (householdStructure !== "nuclear") {
    const nonNuclearShare = Math.max(0.05, 1 - (hhDist?.nuclear ?? 0.5));
    pOrphan = clamp01(baseOrphan / nonNuclearShare);
  }
  const pDisplaced = clamp01(spData.child_displaced_rate ?? 0.002);
  const pEarlyMarriage =
    ageBracket === "12" && sex === "female"
      ? clamp01(spData.child_marriage_female_u15 ?? 0.001)
      : 0;
  const rawDet =
    sex === "male" && Number.isFinite(spData.children_in_detention_rate_male)
      ? spData.children_in_detention_rate_male
      : sex === "female" && Number.isFinite(spData.children_in_detention_rate_female)
        ? spData.children_in_detention_rate_female
        : (spData.children_in_detention_rate ?? 0.0001);
  const pDetention = clamp01(rawDet);
  return { pOrphan, pDisplaced, pEarlyMarriage, pDetention };
}

/**
 * Sample a concrete, natural Traditional Chinese caregiver label.
 * @param {import("./types.d.ts").HouseholdStructure} householdStructure
 * @param {boolean} isOrphan
 * @param {() => number} rng
 * @returns {string}
 */
function sampleCaregiverZh(householdStructure, isOrphan, rng) {
  if (householdStructure === "nuclear") return "爸爸媽媽";
  if (householdStructure === "single_parent") {
    return weightedPickMap({ "媽媽": 0.75, "爸爸": 0.25 }, rng);
  }
  if (householdStructure === "grandparent_or_kinship") {
    return weightedPickMap(
      { "阿公和阿嬤": 0.5, "阿嬤": 0.25, "阿姨一家": 0.15, "叔叔一家": 0.1 },
      rng
    );
  }
  if (householdStructure === "orphan_or_institutional") {
    return weightedPickMap(
      { "安置家園的照顧老師": 0.65, "寄養家庭的阿姨和叔叔": 0.35 },
      rng
    );
  }
  if (isOrphan) {
    return weightedPickMap({ "阿公阿嬤和姑姑一家": 0.55, "媽媽和阿公阿嬤": 0.45 }, rng);
  }
  return "爸媽和長輩";
}

/**
 * Sample displacement cause & disaster hazard when isDisplaced === true.
 * @param {import("./types.d.ts").CountryData} country
 * @param {boolean} isDisplaced
 * @param {() => number} rng
 * @returns {{ displacement_cause: import("./types.d.ts").DisplacementCause | null, displacement_hazard_zh: string | null }}
 */
function sampleDisplacementDetails(country, isDisplaced, rng) {
  if (!isDisplaced) {
    return { displacement_cause: null, displacement_hazard_zh: null };
  }
  const causes = country.special_circumstances?.displacement_causes ?? {
    cross_border_refugee: 0.3,
    conflict_idp: 0.2,
    disaster_idp: 0.5,
  };
  const cause = weightedPickMap(causes, rng);
  if (cause !== "disaster_idp") {
    return { displacement_cause: cause, displacement_hazard_zh: null };
  }
  const hazard = country.special_circumstances?.primary_disaster_hazard ?? "flood_storm";
  let hazardZh = "颱風與洪水";
  if (hazard === "earthquake") {
    hazardZh = "強烈地震";
  } else if (hazard === "drought") {
    hazardZh = "嚴重乾旱";
  } else if (
    country.climate_geo_tag === "tropical_wet" ||
    country.climate_geo_tag === "tropical_dry"
  ) {
    hazardZh = "季風大水";
  }
  return { displacement_cause: cause, displacement_hazard_zh: hazardZh };
}

/**
 * Sample remaining downstream attributes (occupation, infrastructure, siblings, religion, cultural_tags)
 * and assemble the final CharacterProfile.
 * @param {import("./types.d.ts").WorldChildrenDataset} dataset
 * @param {{
 *   year: string,
 *   age: number,
 *   ageBracket: import("./types.d.ts").AgeBracket,
 *   country: import("./types.d.ts").CountryData,
 *   residence: import("./types.d.ts").Residence,
 *   pppTier: import("./types.d.ts").PppTier,
 *   sex: import("./types.d.ts").Sex,
 *   householdStructure: import("./types.d.ts").HouseholdStructure,
 *   inSchool: boolean,
 *   childLabor: boolean,
 *   heavyChores: boolean,
 *   isOrphan: boolean,
 *   isDisplaced: boolean,
 *   earlyMarriagePressure: boolean,
 *   inDetention: boolean,
 *   rng: () => number
 * }} state
 * @returns {import("./types.d.ts").CharacterProfile}
 */
function finalizeCharacterFromState(dataset, state) {
  const {
    year,
    age,
    ageBracket,
    country,
    residence,
    pppTier,
    sex,
    householdStructure,
    inSchool,
    childLabor,
    heavyChores,
    isOrphan,
    isDisplaced,
    earlyMarriagePressure,
    inDetention,
    rng,
  } = state;

  const pppUsdPerDay =
    dataset.metadata?.ppp_tiers_usd_per_day?.[pppTier] ?? PPP_TIER_USD_DEFAULT[pppTier];

  // Parents' Occupation conditioned on employment_sector x residence x ppp_tier
  const rawSector = country.employment_sector ?? { agriculture: 0.33, industry: 0.25, services: 0.42 };
  const sectorWeights =
    residence === "rural"
      ? {
          agriculture: (rawSector.agriculture ?? 0) * 1.6,
          industry: (rawSector.industry ?? 0) * 0.8,
          services: (rawSector.services ?? 0) * 0.7,
        }
      : {
          agriculture: (rawSector.agriculture ?? 0) * 0.25,
          industry: (rawSector.industry ?? 0) * 1.15,
          services: (rawSector.services ?? 0) * 1.25,
        };
  const sector = weightedPickMap(sectorWeights, rng);
  const roleZh =
    OCCUPATION_ROLES[sector]?.[residence]?.[pppTier] ??
    `${SECTOR_LABELS_ZH[sector] ?? sector}從業人員`;

  // Infrastructure from infrastructure_by_tier[ppp_tier]
  const infraProbs = country.infrastructure_by_tier?.[pppTier] ?? {
    safe_water: 0.8,
    electricity: 0.8,
    internet: 0.5,
  };
  const safeWater = bernoulli(infraProbs.safe_water, rng);
  const electricity = bernoulli(infraProbs.electricity, rng);
  const internet = electricity ? bernoulli(infraProbs.internet, rng) : false;

  /** @type {import("./types.d.ts").InfraFlag[]} */
  const infraFlags = [];
  if (!safeWater) infraFlags.push("no_safe_water");
  if (!electricity) infraFlags.push("no_electricity");
  if (internet) infraFlags.push("has_internet");

  // Household details & siblings
  const livesWithParents =
    householdStructure === "nuclear" ||
    householdStructure === "extended" ||
    householdStructure === "single_parent";

  const tfr = Number.isFinite(country.tfr_2023) ? country.tfr_2023 : 2.1;
  const siblingLambda = Math.max(0.2, tfr - 0.85);
  const siblingsCount =
    householdStructure === "orphan_or_institutional"
      ? 0
      : poissonSample(siblingLambda, 8, rng);

  // Religion + derived cultural/dietary tags
  const religion = weightedPickMap(country.religions ?? { unaffiliated: 1 }, rng);
  /** @type {import("./types.d.ts").CulturalTag[]} */
  const culturalTags = [];
  if (religion === "muslim") {
    culturalTags.push("halal_diet");
  }
  if (religion === "hindu" || (religion === "buddhist" && bernoulli(0.35, rng))) {
    culturalTags.push("vegetarian_diet");
  }
  if (householdStructure === "extended") {
    culturalTags.push("extended_family");
  }
  if (!livesWithParents) {
    culturalTags.push("no_parents_home");
  }
  if (householdStructure === "orphan_or_institutional") {
    culturalTags.push("institutional_care");
  }
  if (bernoulli(0.12, rng)) {
    culturalTags.push("festival_season");
  }

  /** @type {import("./types.d.ts").OutcomeTag[]} */
  const outcomes = [];
  if (inSchool) {
    outcomes.push("in_school");
  } else {
    outcomes.push("not_in_school");
  }
  if (childLabor) outcomes.push("child_labor");
  if (heavyChores) outcomes.push("heavy_chores");

  const caregiverZh = sampleCaregiverZh(householdStructure, isOrphan, rng);
  const { displacement_cause, displacement_hazard_zh } = sampleDisplacementDetails(
    country,
    isDisplaced,
    rng
  );

  return {
    year,
    age: /** @type {import("./types.d.ts").Age} */ (age),
    age_bracket: ageBracket,
    country: {
      iso3: country.iso3,
      name_en: country.name_en,
      name_zh: country.name_zh,
      sub_region: country.sub_region,
      climate_geo_tag: country.climate_geo_tag,
      global_weight: country.global_weight,
      tfr_2023: tfr,
    },
    residence,
    ppp_tier: pppTier,
    ppp_usd_per_day: pppUsdPerDay,
    parents_occupation: {
      sector,
      role_zh: roleZh,
    },
    infrastructure: {
      safe_water: safeWater,
      electricity,
      internet,
    },
    infra_flags: infraFlags,
    sex,
    household: {
      structure: householdStructure,
      lives_with_parents: livesWithParents,
      caregiver_zh: caregiverZh,
      siblings_count: siblingsCount,
    },
    religion,
    cultural_tags: culturalTags,
    child_outcomes: {
      in_school: inSchool,
      child_labor: childLabor,
      heavy_chores: heavyChores,
    },
    outcomes,
    special_circumstances: {
      is_orphan: isOrphan,
      in_residential_care: householdStructure === "orphan_or_institutional",
      is_displaced: isDisplaced,
      displacement_cause,
      displacement_hazard_zh,
      early_marriage_pressure: earlyMarriagePressure,
      in_detention: inDetention,
    },
  };
}

/**
 * Run a single 100% unmodified 10-step Directed Conditional Probability Chain draw.
 * @param {import("./types.d.ts").WorldChildrenDataset} dataset
 * @param {{
 *   year: string,
 *   fixedAge: number | undefined,
 *   pool: Array<{ country: import("./types.d.ts").CountryData, weight: number }>,
 *   rng: () => number
 * }} params
 * @returns {import("./types.d.ts").CharacterProfile}
 */
function drawSingleCharacterUnconditional(dataset, { year, fixedAge, pool, rng }) {
  const age = fixedAge !== undefined ? fixedAge : 8 + Math.min(4, Math.floor(rng() * 5));
  const ageBracket = age <= 11 ? "8_to_11" : "12";
  const { country } = weightedPick(pool, (entry) => entry.weight, rng);
  const residence = bernoulli(country.urban_rate, rng) ? "urban" : "rural";
  const tierDist = country.ppp_tier_by_urban?.[residence];
  if (!tierDist) {
    throw new Error(`Missing ppp_tier_by_urban.${residence} for ${country.iso3}`);
  }
  const pppTier = weightedPickMap(tierDist, rng);
  const sex = bernoulli(country.sex_ratio_male, rng) ? "male" : "female";
  const householdDist = getChildHouseholdDistribution(country, residence);
  const householdStructure = weightedPickMap(householdDist, rng);

  const { pSchool, pLabor, pChores } = computeOutcomeProbs(country, ageBracket, pppTier, sex);
  const inSchool = bernoulli(pSchool, rng);
  const childLabor = bernoulli(pLabor, rng);
  const heavyChores = bernoulli(pChores, rng);

  const { pOrphan, pDisplaced, pEarlyMarriage, pDetention } = computeSpecialProbs(
    country,
    ageBracket,
    sex,
    householdStructure,
    householdDist
  );
  const isOrphan = bernoulli(pOrphan, rng);
  const isDisplaced = bernoulli(pDisplaced, rng);
  const earlyMarriagePressure = bernoulli(pEarlyMarriage, rng);
  const inDetention = bernoulli(pDetention, rng);

  return finalizeCharacterFromState(dataset, {
    year,
    age,
    ageBracket,
    country,
    residence,
    pppTier,
    sex,
    householdStructure,
    inSchool,
    childLabor,
    heavyChores,
    isOrphan,
    isDisplaced,
    earlyMarriagePressure,
    inDetention,
    rng,
  });
}

/**
 * Exact Analytical Conditional Sampling (Finite-DAG Exact Bayes) in O(1) draw with zero rejection loops.
 * Enumerates (ageBracket, country, residence, pppTier, sex) with exact closed-form joint probability.
 * @param {import("./types.d.ts").WorldChildrenDataset} dataset
 * @param {{
 *   year: string,
 *   fixedAge: number | undefined,
 *   pool: Array<{ country: import("./types.d.ts").CountryData, weight: number }>,
 *   options: import("./types.d.ts").DrawOptions,
 *   rng: () => number
 * }} params
 * @returns {import("./types.d.ts").CharacterProfile}
 */
function drawCharacterAnalyticalConditional(dataset, { year, fixedAge, pool, options, rng }) {
  /** @type {Array<{ bracket: import("./types.d.ts").AgeBracket, prob: number }>} */
  const bracketChoices =
    fixedAge !== undefined
      ? [{ bracket: fixedAge <= 11 ? "8_to_11" : "12", prob: 1 }]
      : [
          { bracket: "8_to_11", prob: 0.8 },
          { bracket: "12", prob: 0.2 },
        ];

  const states = [];
  let totalJointProb = 0;

  for (const { bracket, prob: pAge } of bracketChoices) {
    for (const { country, weight: pCountry } of pool) {
      if (pCountry <= 0) continue;
      const urbanP = clamp01(country.urban_rate);
      const maleP = clamp01(country.sex_ratio_male);

      for (const residence of RESIDENCES) {
        const pRes = residence === "urban" ? urbanP : 1 - urbanP;
        if (pRes <= 0) continue;

        const tierDist = country.ppp_tier_by_urban?.[residence];
        if (!tierDist) continue;

        const hhDist =
          options.forceHouseholdType || options.forceSpecial === "is_orphan"
            ? getChildHouseholdDistribution(country, residence)
            : null;
        let pHh = 1;
        if (options.forceHouseholdType) {
          pHh = Math.max(0, hhDist[options.forceHouseholdType] ?? 0);
          if (options.forceSpecial === "is_orphan" && options.forceHouseholdType === "nuclear") {
            pHh = 0;
          }
        } else if (options.forceSpecial === "is_orphan") {
          pHh = Math.max(0, 1 - (hhDist.nuclear ?? 0));
        }
        if (pHh <= 0) continue;

        for (const pppTier of PPP_TIERS) {
          if (options.forcePppTier && pppTier !== options.forcePppTier) continue;
          const pTier = Math.max(0, tierDist[pppTier] ?? 0);
          if (pTier <= 0) continue;

          for (const sex of SEXES) {
            const pSex = sex === "male" ? maleP : 1 - maleP;
            if (pSex <= 0) continue;

            let pFilter = pHh;

            if (options.forceOutcome) {
              const { pSchool, pLabor, pChores } = computeOutcomeProbs(
                country,
                bracket,
                pppTier,
                sex
              );
              if (options.forceOutcome === "not_in_school") pFilter *= 1 - pSchool;
              else if (options.forceOutcome === "child_labor") pFilter *= pLabor;
              else if (options.forceOutcome === "heavy_chores") pFilter *= pChores;
            }

            if (options.forceSpecial) {
              const spProbs = computeSpecialProbs(
                country,
                bracket,
                sex,
                options.forceHouseholdType ?? "extended",
                hhDist
              );
              if (options.forceSpecial === "is_orphan") pFilter *= spProbs.pOrphan;
              else if (options.forceSpecial === "is_displaced") pFilter *= spProbs.pDisplaced;
              else if (options.forceSpecial === "early_marriage_pressure") pFilter *= spProbs.pEarlyMarriage;
              else if (options.forceSpecial === "in_detention") pFilter *= spProbs.pDetention;
            }

            if (pFilter <= 0) continue;

            const jointProb = pCountry * pAge * pRes * pTier * pSex * pFilter;
            if (jointProb > 0) {
              states.push({ country, ageBracket: bracket, residence, pppTier, sex, jointProb });
              totalJointProb += jointProb;
            }
          }
        }
      }
    }
  }

  if (totalJointProb <= 0 || states.length === 0) {
    throw new Error(
      "此篩選條件組合在真實世界統計分布下的發生機率為 0，請調整或放寬篩選條件後再試一次。"
    );
  }

  const chosen = weightedPick(states, (s) => s.jointProb, rng);
  const { country, ageBracket, residence, pppTier, sex } = chosen;
  const age =
    fixedAge !== undefined
      ? fixedAge
      : ageBracket === "12"
        ? 12
        : 8 + Math.min(3, Math.floor(rng() * 4));

  const hhDistChosen = getChildHouseholdDistribution(country, residence);
  let householdStructure;
  if (options.forceHouseholdType) {
    householdStructure = options.forceHouseholdType;
  } else if (options.forceSpecial === "is_orphan") {
    const nonNuclearDist = {
      extended: hhDistChosen.extended,
      single_parent: hhDistChosen.single_parent,
      grandparent_or_kinship: hhDistChosen.grandparent_or_kinship,
      orphan_or_institutional: hhDistChosen.orphan_or_institutional,
    };
    householdStructure = weightedPickMap(nonNuclearDist, rng);
  } else {
    householdStructure = weightedPickMap(hhDistChosen, rng);
  }

  const { pSchool, pLabor, pChores } = computeOutcomeProbs(country, ageBracket, pppTier, sex);
  const inSchool =
    options.forceOutcome === "not_in_school" ? false : bernoulli(pSchool, rng);
  const childLabor =
    options.forceOutcome === "child_labor" ? true : bernoulli(pLabor, rng);
  const heavyChores =
    options.forceOutcome === "heavy_chores" ? true : bernoulli(pChores, rng);

  const { pOrphan, pDisplaced, pEarlyMarriage, pDetention } = computeSpecialProbs(
    country,
    ageBracket,
    sex,
    householdStructure,
    hhDistChosen
  );
  const isOrphan =
    options.forceSpecial === "is_orphan" ? true : bernoulli(pOrphan, rng);
  const isDisplaced =
    options.forceSpecial === "is_displaced" ? true : bernoulli(pDisplaced, rng);
  const earlyMarriagePressure =
    options.forceSpecial === "early_marriage_pressure" ? true : bernoulli(pEarlyMarriage, rng);
  const inDetention =
    options.forceSpecial === "in_detention" ? true : bernoulli(pDetention, rng);

  return finalizeCharacterFromState(dataset, {
    year,
    age,
    ageBracket,
    country,
    residence,
    pppTier,
    sex,
    householdStructure,
    inSchool,
    childLabor,
    heavyChores,
    isOrphan,
    isDisplaced,
    earlyMarriagePressure,
    inDetention,
    rng,
  });
}

/**
 * Draw a child character profile using the 10-step Directed Conditional Probability Chain.
 * When `forceOutcome`, `forceHouseholdType`, or `forceSpecial` are provided, performs
 * exact analytical conditional sampling (Finite-DAG Exact Bayes) in O(1) with zero rejection loops.
 * @param {import("./types.d.ts").WorldChildrenDataset} dataset
 * @param {import("./types.d.ts").DrawOptions} [options]
 * @returns {import("./types.d.ts").CharacterProfile}
 */
export function drawCharacter(dataset, options = {}) {
  if (!dataset || !dataset.datasets_by_year) {
    throw new TypeError("drawCharacter requires a valid WorldChildrenDataset");
  }

  const rng = createRng(options.seed);

  // Step 1: Year, Age & Filter validation
  const year = String(options.year ?? dataset.metadata?.default_year ?? "2023");
  const yearData = dataset.datasets_by_year[year];
  if (!yearData || !Array.isArray(yearData.countries) || yearData.countries.length === 0) {
    throw new RangeError(`Dataset does not contain countries for year "${year}"`);
  }

  let fixedAge;
  if (options.age !== undefined && options.age !== null) {
    if (!Number.isInteger(options.age) || !VALID_AGES.has(options.age)) {
      throw new RangeError(`Invalid age "${options.age}". Expected integer in {8, 9, 10, 11, 12}.`);
    }
    fixedAge = options.age;
  }

  if (
    options.forceHouseholdType !== undefined &&
    options.forceHouseholdType !== null &&
    options.forceHouseholdType !== ""
  ) {
    if (!VALID_HOUSEHOLD_TYPES.has(options.forceHouseholdType)) {
      throw new RangeError(`Invalid forceHouseholdType "${options.forceHouseholdType}"`);
    }
  }
  if (
    options.forcePppTier !== undefined &&
    options.forcePppTier !== null &&
    options.forcePppTier !== ""
  ) {
    if (!PPP_TIERS.includes(options.forcePppTier)) {
      throw new RangeError(`Invalid forcePppTier "${options.forcePppTier}"`);
    }
  }
  if (
    options.forceSpecial !== undefined &&
    options.forceSpecial !== null &&
    options.forceSpecial !== ""
  ) {
    if (!VALID_FORCE_SPECIAL.has(options.forceSpecial)) {
      throw new RangeError(`Invalid forceSpecial "${options.forceSpecial}"`);
    }
    if (
      options.forceSpecial === "early_marriage_pressure" &&
      fixedAge !== undefined &&
      fixedAge !== 12
    ) {
      throw new RangeError("12 歲女童早婚壓力僅適用於 12 歲角色，請先將年齡切換為 12 歲");
    }
  }
  if (
    options.forceOutcome !== undefined &&
    options.forceOutcome !== null &&
    options.forceOutcome !== ""
  ) {
    if (!VALID_FORCE_OUTCOME.has(options.forceOutcome)) {
      throw new RangeError(`Invalid forceOutcome "${options.forceOutcome}"`);
    }
  }

  const pool = filterAndNormalizeCountries(
    yearData.countries,
    options.includeCountries,
    options.excludeCountries
  );

  const hasFilter = Boolean(
    options.forceOutcome || options.forceHouseholdType || options.forceSpecial || options.forcePppTier
  );

  if (!hasFilter) {
    return drawSingleCharacterUnconditional(dataset, { year, fixedAge, pool, rng });
  }

  return drawCharacterAnalyticalConditional(dataset, { year, fixedAge, pool, options, rng });
}

/**
 * Filter countries by optional includeCountries / excludeCountries ISO-3 lists
 * and return normalized weights.
 * @param {import("./types.d.ts").CountryData[]} countries
 * @param {string[] | undefined} includeCountries
 * @param {string[] | undefined} excludeCountries
 * @returns {Array<{ country: import("./types.d.ts").CountryData, weight: number }>}
 */
function filterAndNormalizeCountries(countries, includeCountries, excludeCountries) {
  const validIsoSet = new Set(countries.map((c) => c.iso3.toUpperCase()));

  let includeSet = null;
  if (Array.isArray(includeCountries) && includeCountries.length > 0) {
    const normalized = includeCountries.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
    const unknown = normalized.filter((code) => !validIsoSet.has(code));
    if (unknown.length > 0) {
      throw new RangeError(`Unknown ISO-3 country code(s) in includeCountries: ${unknown.join(", ")}`);
    }
    includeSet = new Set(normalized);
  }

  const excludeSet =
    Array.isArray(excludeCountries) && excludeCountries.length > 0
      ? new Set(excludeCountries.map((s) => String(s).trim().toUpperCase()).filter(Boolean))
      : null;

  const filtered = countries.filter((c) => {
    const code = c.iso3.toUpperCase();
    if (includeSet && !includeSet.has(code)) return false;
    if (excludeSet && excludeSet.has(code)) return false;
    return true;
  });

  if (filtered.length === 0) {
    throw new RangeError("No countries remain after applying includeCountries/excludeCountries filters.");
  }

  const totalWeight = filtered.reduce(
    (sum, c) => sum + (Number.isFinite(c.global_weight) && c.global_weight > 0 ? c.global_weight : 0),
    0
  );

  return filtered.map((country) => ({
    country,
    weight: totalWeight > 0 ? country.global_weight / totalWeight : 1 / filtered.length,
  }));
}

/**
 * Build child-specific household living arrangement distribution:
 * - Excludes UN DESA "other" (which includes adult one-person households).
 * - Re-normalizes parental structures (nuclear, extended, single_parent).
 * - Carves out UNICEF/MICS-grounded non-parental living arrangements
 *   (grandparent_or_kinship, orphan_or_institutional) by sub_region x residence.
 * @param {import("./types.d.ts").CountryData} country
 * @param {import("./types.d.ts").Residence} residence
 * @returns {Record<import("./types.d.ts").HouseholdStructure, number>}
 */
function getChildHouseholdDistribution(country, residence) {
  const sub = country.sub_region;
  const isRural = residence === "rural";

  let grandparentShare;
  let institutionalShare;

  if (
    sub === "Eastern Africa" ||
    sub === "Middle Africa" ||
    sub === "Southern Africa" ||
    sub === "Western Africa"
  ) {
    grandparentShare = isRural ? 0.16 : 0.12;
    institutionalShare = 0.005;
  } else if (
    sub === "Eastern Asia" ||
    sub === "South-Eastern Asia" ||
    sub === "Caribbean" ||
    sub === "Central America" ||
    sub === "South America" ||
    sub === "Melanesia" ||
    sub === "Micronesia" ||
    sub === "Polynesia"
  ) {
    grandparentShare = isRural ? 0.08 : 0.03;
    institutionalShare = 0.003;
  } else if (sub === "Eastern Europe" || sub === "Central Asia") {
    grandparentShare = isRural ? 0.04 : 0.025;
    institutionalShare = 0.008;
  } else if (
    sub === "Northern Europe" ||
    sub === "Western Europe" ||
    sub === "Southern Europe" ||
    sub === "Northern America" ||
    sub === "Australia/New Zealand"
  ) {
    grandparentShare = isRural ? 0.025 : 0.015;
    institutionalShare = 0.0025;
  } else {
    // Southern Asia, Western Asia, Northern Africa
    grandparentShare = isRural ? 0.045 : 0.025;
    institutionalShare = 0.0035;
  }

  // Use official UNICEF/UNHCR special_circumstances when present, falling back to regional priors
  const spData = country.special_circumstances;
  if (spData && Number.isFinite(spData.residential_care_rate)) {
    institutionalShare = Math.max(0.0005, Math.min(0.05, spData.residential_care_rate));
  }
  if (spData && Number.isFinite(spData.orphan_rate)) {
    grandparentShare = Math.max(grandparentShare, Math.min(0.25, spData.orphan_rate * 0.75));
  }

  const raw = country.household_structure ?? {};
  const nuc = Math.max(0, Number.isFinite(raw.nuclear) ? raw.nuclear : 0.6);
  const ext = Math.max(0, Number.isFinite(raw.extended) ? raw.extended : 0.25);
  const sp = Math.max(0, Number.isFinite(raw.single_parent) ? raw.single_parent : 0.1);
  const baseSum = nuc + ext + sp;

  const parentalShare = 1 - grandparentShare - institutionalShare;
  const scale = baseSum > 0 ? parentalShare / baseSum : 0;

  return {
    nuclear: baseSum > 0 ? nuc * scale : parentalShare * 0.7,
    extended: baseSum > 0 ? ext * scale : parentalShare * 0.2,
    single_parent: baseSum > 0 ? sp * scale : parentalShare * 0.1,
    grandparent_or_kinship: grandparentShare,
    orphan_or_institutional: institutionalShare,
  };
}

/**
 * Clamp a number to [0, 1].
 * @param {number} x
 * @returns {number}
 */
function clamp01(x) {
  return Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
}

/**
 * Check if a candidate event matches a character under a given relaxation level.
 * Hard factual constraints (`infra_flags`, `outcomes`) are NEVER relaxed for normal levels:
 *   level 0: strict match on all non-empty trigger_conditions
 *   level 1: relax `ppp_tiers`
 *   level 2: also relax `age_bracket` and `sex`
 *   level 3: also relax `urban_rural`
 *   level 4: also relax `cultural_tags`
 *   level 5: last-resort fallback relaxing `outcomes` (still enforces `infra_flags`)
 * @param {import("./types.d.ts").DailyEvent} event
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {number} level
 * @returns {boolean}
 */
const SHIFT_MORNING_SCHOOL_RE = /到校|去學校|第一節課|教室|升旗|趕去學校|校車|上學/;

function presenceMatchesList(presence, list) {
  if (!Array.isArray(list) || list.length === 0) return false;
  if (list.includes(presence)) return true;
  if (presence === "still_at_work_late" && list.includes("working_late")) return true;
  if (presence === "working_late" && list.includes("still_at_work_late")) return true;
  return false;
}

function matchesEventAtLevel(event, character, level, dayFlags = null, dayWorldState = null) {
  const tc = event.trigger_conditions ?? {};

  // Hard factual constraint: detention_center_day only serves in_detention events
  if (dayWorldState?.day_schedule === "detention_center_day") {
    const sf = tc.special_flags ?? [];
    if (!sf.includes("in_detention")) return false;
  }

  // Hard factual constraint: day_schedule (requires_day_schedule / forbids_day_schedule / shift_school_afternoon)
  if (dayWorldState?.day_schedule) {
    if (Array.isArray(tc.requires_day_schedule) && tc.requires_day_schedule.length > 0) {
      if (!tc.requires_day_schedule.includes(dayWorldState.day_schedule)) return false;
    }
    if (Array.isArray(tc.forbids_day_schedule) && tc.forbids_day_schedule.length > 0) {
      if (tc.forbids_day_schedule.includes(dayWorldState.day_schedule)) return false;
    }
    if (
      dayWorldState.day_schedule === "shift_school_afternoon" &&
      (event.time_slot === "early_morning" || event.time_slot === "morning")
    ) {
      if (Array.isArray(event.sets_day_flags) && event.sets_day_flags.includes("at_school_today")) {
        return false;
      }
      const txt = `${event.title_zh ?? ""} ${event.narration_zh ?? ""}`;
      if (SHIFT_MORNING_SCHOOL_RE.test(txt)) return false;
    }
  }

  // Hard factual constraint: caregiver_evening_presence
  if (dayWorldState?.caregiver_evening_presence) {
    if (
      Array.isArray(tc.requires_caregiver_evening_presence) &&
      tc.requires_caregiver_evening_presence.length > 0 &&
      !presenceMatchesList(dayWorldState.caregiver_evening_presence, tc.requires_caregiver_evening_presence)
    ) {
      return false;
    }
    if (presenceMatchesList(dayWorldState.caregiver_evening_presence, tc.forbids_caregiver_evening_presence)) {
      return false;
    }
  }

  // Hard factual constraint: special_flags must NEVER be served to characters lacking that flag
  if (Array.isArray(tc.special_flags) && tc.special_flags.length > 0) {
    const sc = character.special_circumstances ?? {};
    const hasSpecial = tc.special_flags.some((f) => sc[f] === true);
    if (!hasSpecial) return false;
  }

  // Hard factual constraint: has_siblings, household_structures, forbid_orphan
  if (tc.has_siblings === true && (character.household?.siblings_count ?? 0) <= 0) {
    return false;
  }
  if (Array.isArray(tc.household_structures) && tc.household_structures.length > 0) {
    if (!tc.household_structures.includes(character.household?.structure)) return false;
  }
  if (tc.forbid_orphan === true && character.special_circumstances?.is_orphan === true) {
    return false;
  }

  // Hard factual constraint: weather_today
  if (dayWorldState?.weather_today) {
    if (Array.isArray(tc.requires_weather) && tc.requires_weather.length > 0) {
      if (!tc.requires_weather.includes(dayWorldState.weather_today)) return false;
    }
    if (Array.isArray(tc.forbids_weather) && tc.forbids_weather.length > 0) {
      if (tc.forbids_weather.includes(dayWorldState.weather_today)) return false;
    }
  }

  // Hard intra-day continuity constraint: forbids_day_flags & requires_day_flags
  if (dayFlags && dayFlags.size > 0) {
    if (Array.isArray(event.forbids_day_flags) && event.forbids_day_flags.some((f) => dayFlags.has(f))) {
      return false;
    }
    if (Array.isArray(event.requires_day_flags) && !event.requires_day_flags.every((f) => dayFlags.has(f))) {
      return false;
    }
  }

  // Hard factual constraint: infra_flags must ALWAYS be satisfied
  if (Array.isArray(tc.infra_flags) && tc.infra_flags.length > 0) {
    const hasInfra = tc.infra_flags.every((f) => character.infra_flags.includes(f));
    if (!hasInfra) return false;
  }

  // Hard factual constraint: climate_geo_tags must ALWAYS be satisfied when specified
  if (Array.isArray(tc.climate_geo_tags) && tc.climate_geo_tags.length > 0) {
    if (!tc.climate_geo_tags.includes(character.country?.climate_geo_tag)) return false;
  }

  // Hard factual constraint: an out-of-school child NEVER receives an in_school-only event at any level
  if (Array.isArray(tc.outcomes) && tc.outcomes.length > 0) {
    if (!character.child_outcomes.in_school && tc.outcomes.every((o) => o === "in_school")) {
      return false;
    }
    if (level < 5) {
      const hasOutcomeOverlap = tc.outcomes.some((o) => character.outcomes.includes(o));
      if (!hasOutcomeOverlap) return false;
    }
  }

  if (level < 4 && Array.isArray(tc.cultural_tags) && tc.cultural_tags.length > 0) {
    const hasCulture = tc.cultural_tags.some((t) => character.cultural_tags.includes(t));
    if (!hasCulture) return false;
  }

  if (level < 3 && Array.isArray(tc.urban_rural) && tc.urban_rural.length > 0) {
    if (!tc.urban_rural.includes(character.residence)) return false;
  }

  if (level < 2) {
    if (Array.isArray(tc.age_bracket) && tc.age_bracket.length > 0) {
      if (!tc.age_bracket.includes(character.age_bracket)) return false;
    }
    if (Array.isArray(tc.sex) && tc.sex.length > 0) {
      if (!tc.sex.includes(character.sex)) return false;
    }
  }

  if (level < 1 && Array.isArray(tc.ppp_tiers) && tc.ppp_tiers.length > 0) {
    if (!tc.ppp_tiers.includes(character.ppp_tier)) return false;
  }

  return true;
}

/**
 * Pick 1 matching event per time slot (early_morning, morning, noon, afternoon, evening)
 * using trigger_conditions + weight with graceful fallback so every character gets 5 valid events.
 * Supports `options.seenEventIds` for cross-play anti-repetition.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @param {import("./types.d.ts").EventsDataset} eventsData
 * @param {() => number} [rng=Math.random]
 * @param {import("./types.d.ts").MatchEventsOptions} [options={}]
 * @returns {import("./types.d.ts").DailyEvent[]}
 */
function matchesV3Requires(req, flags) {
  if (!req) return true;
  const checkArr = (val, actual) => val === undefined || val === "any" || (Array.isArray(val) && val.includes(actual));
  const checkBool = (val, actual) => val === undefined || val === "any" || val === actual;

  if (!checkArr(req.day_schedules, flags.day_schedule)) return false;
  if (!checkArr(req.urban_rural, flags.urban_rural)) return false;
  if (!checkArr(req.ppp_tiers, flags.ppp_tier)) return false;
  if (!checkArr(req.climate_zones, flags.climate_zone)) return false;
  if (!checkArr(req.weather_today, flags.weather_today)) return false;
  if (!checkArr(req.caregiver_types, flags.caregiver_type)) return false;
  if (!checkArr(req.away_parents_status, flags.away_parents_status)) return false;
  if (!checkBool(req.has_siblings, flags.has_siblings)) return false;
  if (!checkBool(req.has_safe_water, flags.has_safe_water)) return false;
  if (!checkBool(req.has_electricity, flags.has_electricity)) return false;
  if (!checkBool(req.has_internet, flags.has_internet)) return false;
  if (!checkArr(req.religions, flags.religion)) return false;
  if (!checkArr(req.age_brackets, flags.age_bracket)) return false;
  if (!checkArr(req.sexes, flags.sex)) return false;

  if (Array.isArray(req.special_flags) && req.special_flags.length > 0) {
    const hasOne = req.special_flags.some((sf) => {
      if (sf === "is_orphan") return flags.is_orphan;
      if (sf === "is_displaced") return flags.displacement_type !== "none";
      if (sf === "early_marriage_pressure") return flags.early_marriage_pressure;
      if (sf === "in_detention") return flags.in_detention;
      if (sf === "is_foster_or_inst") return flags.is_foster_or_inst;
      return false;
    });
    if (!hasOne) return false;
  }
  return true;
}

function matchesV3Forbids(forbids, flags) {
  if (!forbids) return false;
  if (Array.isArray(forbids.weather_today) && forbids.weather_today.includes(flags.weather_today)) return true;
  if (Array.isArray(forbids.dwelling_types) && forbids.dwelling_types.includes(flags.dwelling_type)) return true;
  if (Array.isArray(forbids.day_schedules) && forbids.day_schedules.includes(flags.day_schedule)) return true;
  if (Array.isArray(forbids.caregiver_types) && forbids.caregiver_types.includes(flags.caregiver_type)) return true;
  if (forbids.is_orphan === true && flags.is_orphan) return true;
  return false;
}

function interpolateV3Event(ev, params) {
  const apply = (str) => {
    if (typeof str !== "string") return str;
    return str.replace(/\{([a-z0-9_]+)\}/g, (m, key) =>
      params[key] !== null && params[key] !== undefined ? String(params[key]) : m
    );
  };
  return {
    ...ev,
    time_slot: ev.slot_id,
    title_zh: apply(ev.title_zh),
    narration_zh: apply(ev.narration_zh),
    choices: Array.isArray(ev.choices)
      ? ev.choices.map((ch) => ({
          ...ch,
          label_zh: apply(ch.label_zh),
          outcome_zh: apply(ch.outcome_zh),
        }))
      : ev.choices,
  };
}

function matchDailyEventsV3(character, eventsData, rng, options) {
  const blueprint =
    options?.dayBlueprint ??
    createDayBlueprint(character, rng, { dayWorldState: options?.dayWorldState });
  const { flags, params } = blueprint;
  const seenSet =
    options?.seenEventIds instanceof Set
      ? options.seenEventIds
      : Array.isArray(options?.seenEventIds)
        ? new Set(options.seenEventIds)
        : null;

  const activeSpecialFlags = [];
  if (flags.is_orphan) activeSpecialFlags.push("is_orphan");
  if (flags.is_foster_or_inst) activeSpecialFlags.push("is_foster_or_inst");
  if (flags.displacement_type !== "none") activeSpecialFlags.push("is_displaced");
  if (flags.early_marriage_pressure) activeSpecialFlags.push("early_marriage_pressure");
  if (flags.in_detention) activeSpecialFlags.push("in_detention");
  const surfacedSpecialFlags = new Set();
  const pickedIds = new Set();
  const INCOME_PARAMS = new Set(["home_space", "clothing", "daily_meal", "daily_item", "snack_or_treat"]);
  const isIncomeEvent = (ev) =>
    Array.isArray(ev.requires?.ppp_tiers) ||
    (ev.uses_params ?? []).some((p) => INCOME_PARAMS.has(p));
  let surfacedIncome = false;

  const result = blueprint.slots.map((slot, slotIdx) => {
    const eventSlotId = slot.event_slot_id ?? slot.slot_id;
    const candidates = eventsData.events.filter((ev) => {
      if (pickedIds.has(ev.id)) return false;
      if (ev.slot_id !== eventSlotId) return false;
      if (!slot.allowed_locations.includes(ev.location)) return false;
      if (!slot.allowed_roles.includes(ev.slot_role)) return false;
      if (ev.caregiver_presence !== "any" && ev.caregiver_presence !== slot.caregiver_presence) {
        return false;
      }
      if (!matchesV3Requires(ev.requires, flags)) return false;
      if (matchesV3Forbids(ev.forbids, flags)) return false;
      const uses = ev.uses_params ?? [];
      if (!uses.every((p) => params[p] !== null && params[p] !== undefined && params[p] !== "")) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) {
      throw new Error(
        `No v3 events matched for slot=${slot.slot_id}, schedule=${flags.day_schedule}, location=${slot.location}, roles=${slot.allowed_roles.join(",")}`
      );
    }

    const unsurfacedSpecials = activeSpecialFlags.filter((sf) => !surfacedSpecialFlags.has(sf));
    const hasSpecialInSlot =
      unsurfacedSpecials.length > 0 &&
      candidates.some((ev) =>
        (ev.requires?.special_flags ?? []).some((sf) => unsurfacedSpecials.includes(sf))
      );
    const hasWaterInSlot =
      slot.slot_id === "early_morning" &&
      !flags.has_safe_water &&
      candidates.some((ev) => ev.requires?.has_safe_water === false);
    const hasElecInSlot =
      slot.slot_id === "evening" &&
      !flags.has_electricity &&
      candidates.some((ev) => ev.requires?.has_electricity === false);

    const isLastSlot = slotIdx === blueprint.slots.length - 1;
    const pool =
      isLastSlot && !surfacedIncome && candidates.some(isIncomeEvent)
        ? candidates.filter(isIncomeEvent)
        : candidates;

    const chosen = weightedPick(
      pool,
      (ev) => {
        let w = ev.weight ?? 1;
        if (hasSpecialInSlot) {
          const matchesUnsurfaced = (ev.requires?.special_flags ?? []).some((sf) =>
            unsurfacedSpecials.includes(sf)
          );
          w *= matchesUnsurfaced ? 50.0 : 0.05;
        } else if (hasWaterInSlot) {
          w *= ev.requires?.has_safe_water === false ? 50.0 : 0.05;
        } else if (hasElecInSlot) {
          w *= ev.requires?.has_electricity === false ? 50.0 : 0.05;
        } else {
          if (ev.layer === "B") w *= 1.8;
          if (!surfacedIncome && isIncomeEvent(ev)) w *= 15.0;
        }
        if (seenSet && seenSet.has(ev.id)) w *= 0.15;
        return w;
      },
      rng
    );

    pickedIds.add(chosen.id);
    if (isIncomeEvent(chosen)) surfacedIncome = true;
    for (const sf of chosen.requires?.special_flags ?? []) {
      surfacedSpecialFlags.add(sf);
    }
    return interpolateV3Event(chosen, params);
  });

  // @ts-ignore attach dayBlueprint for prototype/tests
  result.dayBlueprint = blueprint;
  return result;
}

export function matchDailyEvents(character, eventsData, rng = Math.random, options = {}) {
  if (!character) {
    throw new TypeError("matchDailyEvents requires a character profile");
  }
  if (!eventsData || !Array.isArray(eventsData.events) || eventsData.events.length === 0) {
    throw new TypeError("matchDailyEvents requires a valid EventsDataset");
  }

  if (eventsData.events[0]?.slot_id !== undefined) {
    return matchDailyEventsV3(character, eventsData, rng, options);
  }

  const seenSet =
    options?.seenEventIds instanceof Set
      ? options.seenEventIds
      : Array.isArray(options?.seenEventIds)
        ? new Set(options.seenEventIds)
        : null;

  const dayWorldState = options?.dayWorldState ?? createDayWorldState(character, rng);
  const lifeContext = buildLifeContext(character);

  const slots =
    Array.isArray(eventsData.time_slots) && eventsData.time_slots.length > 0
      ? eventsData.time_slots.map((s) => s.id)
      : TIME_SLOTS;

  const activeSpecials = Object.entries(character.special_circumstances ?? {})
    .filter(([k, v]) => k !== "in_residential_care" && v === true)
    .map(([k]) => k);

  /** @type {Set<string>} */
  const dayFlags = new Set();
  if (dayWorldState.day_schedule === "work_or_chores_day" || dayWorldState.day_schedule === "detention_center_day") {
    dayFlags.add("no_school_today");
  }

  return slots.map((slot) => {
    const slotEvents = eventsData.events.filter((e) => e.time_slot === slot);
    if (slotEvents.length === 0) {
      throw new Error(`No events found for time_slot "${slot}"`);
    }

    let candidates = [];
    for (let level = 0; level <= 5; level++) {
      candidates = slotEvents.filter((e) =>
        matchesEventAtLevel(e, character, level, dayFlags, dayWorldState)
      );
      if (candidates.length > 0) break;
    }
    if (candidates.length === 0) {
      // Safety net still enforces detention, special_flags, has_siblings, weather, forbids_day_flags, and out-of-school
      candidates = slotEvents.filter((e) => {
        const tc = e.trigger_conditions ?? {};
        if (dayWorldState.day_schedule === "detention_center_day") {
          return (tc.special_flags ?? []).includes("in_detention");
        }
        if (
          Array.isArray(tc.requires_day_schedule) &&
          tc.requires_day_schedule.length > 0 &&
          !tc.requires_day_schedule.includes(dayWorldState.day_schedule)
        ) {
          return false;
        }
        if (
          Array.isArray(tc.forbids_day_schedule) &&
          tc.forbids_day_schedule.includes(dayWorldState.day_schedule)
        ) {
          return false;
        }
        if (
          dayWorldState.day_schedule === "shift_school_afternoon" &&
          (e.time_slot === "early_morning" || e.time_slot === "morning")
        ) {
          if (Array.isArray(e.sets_day_flags) && e.sets_day_flags.includes("at_school_today")) {
            return false;
          }
          if (SHIFT_MORNING_SCHOOL_RE.test(`${e.title_zh ?? ""} ${e.narration_zh ?? ""}`)) {
            return false;
          }
        }
        if (
          presenceMatchesList(
            dayWorldState.caregiver_evening_presence,
            tc.forbids_caregiver_evening_presence
          )
        ) {
          return false;
        }
        const sf = tc.special_flags ?? [];
        if (sf.length > 0 && !sf.some((f) => character.special_circumstances?.[f] === true)) {
          return false;
        }
        if (tc.has_siblings === true && (character.household?.siblings_count ?? 0) <= 0) {
          return false;
        }
        if (Array.isArray(tc.forbids_weather) && tc.forbids_weather.includes(dayWorldState.weather_today)) {
          return false;
        }
        if (Array.isArray(e.forbids_day_flags) && e.forbids_day_flags.some((f) => dayFlags.has(f))) {
          return false;
        }
        if (!character.child_outcomes.in_school) {
          const outs = tc.outcomes ?? [];
          if (outs.length > 0 && outs.every((o) => o === "in_school")) return false;
        }
        return true;
      });
      if (candidates.length === 0) candidates = slotEvents;
    }

    // Priority 1: Dedicated special_circumstances events when character has active special flags
    let prioritized = candidates;
    let hasSpecialPriority = false;
    if (activeSpecials.length > 0) {
      const specialMatches = candidates.filter((e) => {
        const sf = e.trigger_conditions?.special_flags ?? [];
        return sf.length > 0 && sf.some((f) => activeSpecials.includes(f));
      });
      if (specialMatches.length > 0) {
        prioritized = specialMatches;
        hasSpecialPriority = true;
      }
    }

    // Priority 2: shift_school_afternoon dedicated afternoon-class / morning-prep events, or Guaranteed Life-Rhythm priority
    if (!hasSpecialPriority) {
      if (
        dayWorldState.day_schedule === "shift_school_afternoon" &&
        (slot === "morning" || slot === "afternoon")
      ) {
        const shiftEvents = candidates.filter((e) =>
          e.trigger_conditions?.requires_day_schedule?.includes("shift_school_afternoon")
        );
        if (shiftEvents.length > 0) prioritized = shiftEvents;
      } else if (slot === "early_morning" && !character.infrastructure.safe_water) {
        const waterEvents = candidates.filter((e) =>
          e.trigger_conditions?.infra_flags?.includes("no_safe_water")
        );
        if (waterEvents.length > 0) prioritized = waterEvents;
      } else if (slot === "evening" && !character.infrastructure.electricity) {
        const noElecEvents = candidates.filter((e) =>
          e.trigger_conditions?.infra_flags?.includes("no_electricity")
        );
        if (noElecEvents.length > 0) prioritized = noElecEvents;
      } else if (
        (slot === "morning" || slot === "afternoon") &&
        (character.child_outcomes.child_labor || character.child_outcomes.heavy_chores)
      ) {
        const burdenEvents = candidates.filter((e) => {
          const outs = e.trigger_conditions?.outcomes ?? [];
          if (character.child_outcomes.child_labor && outs.includes("child_labor")) return true;
          if (character.child_outcomes.heavy_chores && outs.includes("heavy_chores")) return true;
          return false;
        });
        if (burdenEvents.length > 0) prioritized = burdenEvents;
      }
    }

    if (seenSet && seenSet.size > 0) {
      const unseen = prioritized.filter((e) => !seenSet.has(e.id));
      if (unseen.length > 0) {
        prioritized = unseen;
      } else {
        const anyUnseen = candidates.filter((e) => !seenSet.has(e.id));
        if (anyUnseen.length > 0) prioritized = anyUnseen;
      }
    }

    const chosen = weightedPick(prioritized, (e) => e.weight ?? 1, rng);
    if (Array.isArray(chosen.sets_day_flags)) {
      for (const f of chosen.sets_day_flags) {
        dayFlags.add(f);
      }
    }
    return resolveEventTemplate(chosen, lifeContext, character);
  });
}

/**
 * Render a readable Traditional Chinese character summary card.
 * @param {import("./types.d.ts").CharacterProfile} c
 * @returns {string}
 */
export function formatCharacterCardZh(c) {
  const sexZh = c.sex === "male" ? "男孩" : "女孩";
  const residenceZh = c.residence === "urban" ? "都市" : "鄉村";
  const tierZh = PPP_TIER_LABELS_ZH[c.ppp_tier] ?? c.ppp_tier;
  const sectorZh = SECTOR_LABELS_ZH[c.parents_occupation.sector] ?? c.parents_occupation.sector;
  const hhZh = HOUSEHOLD_LABELS_ZH[c.household.structure] ?? c.household.structure;
  const relZh = RELIGION_LABELS_ZH[c.religion] ?? c.religion;
  const cultZh =
    c.cultural_tags.length > 0
      ? c.cultural_tags.map((t) => CULTURAL_TAG_LABELS_ZH[t] ?? t).join("、")
      : "無特殊標籤";

  const infraParts = [
    `乾淨飲水：${c.infrastructure.safe_water ? "有" : "無"}`,
    `電力：${c.infrastructure.electricity ? "有" : "無"}`,
    `網路：${c.infrastructure.internet ? "有" : "無"}`,
  ];

  const outcomeParts = [
    `就學：${c.child_outcomes.in_school ? "是" : "否"}`,
    `經濟童工：${c.child_outcomes.child_labor ? "是" : "否"}`,
    `重度家務：${c.child_outcomes.heavy_chores ? "是" : "否"}`,
  ];

  const bracketZh = c.age_bracket === "8_to_11" ? "8–11 歲（小學階段）" : "12 歲（初中過渡期）";

  const siblingNote =
    c.household.structure === "orphan_or_institutional"
      ? "機構同住夥伴，無同住手足"
      : `兄弟姊妹 ${c.household.siblings_count} 人`;

  const sc = c.special_circumstances;
  const scLabels = [];
  if (sc?.is_orphan) scLabels.push("曾失去單親或雙親");
  if (sc?.in_residential_care) scLabels.push("居住於兒少安置家園／寄養照顧");
  if (sc?.is_displaced) scLabels.push("因戰亂或災變而流離失所");
  if (sc?.early_marriage_pressure) scLabels.push("面臨早婚壓力");
  if (sc?.in_detention) scLabels.push("處於少年司法收容／安置中");
  const scLine =
    scLabels.length > 0 ? [`│ 特殊處境：${scLabels.join("、")}`] : [];

  return [
    `┌──────────────────────────────────────────────────`,
    `│ 【${c.country.name_zh}（${c.country.iso3}）】${c.age} 歲${sexZh} · ${residenceZh}`,
    `├──────────────────────────────────────────────────`,
    `│ 基準年份：${c.year} ｜ 年齡區間：${bracketZh}`,
    `│ 地理氣候：${c.country.sub_region} / ${c.country.climate_geo_tag}`,
    `│ 財富級距：${tierZh}`,
    `│ 父母職業：${sectorZh} — ${c.parents_occupation.role_zh}`,
    `│ 基礎設施：${infraParts.join(" ｜ ")}`,
    `│ 家庭組成：${hhZh}（${siblingNote}）`,
    `│ 宗教文化：${relZh}（${cultZh}）`,
    `│ 日常狀態：${outcomeParts.join(" ｜ ")}`,
    ...scLine,
    `└──────────────────────────────────────────────────`,
  ].join("\n");
}

export { TIME_SLOTS, SLOT_LABELS_ZH };
