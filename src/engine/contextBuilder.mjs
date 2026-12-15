/**
 * Data-driven narrative context builder (Layer 1 & 2).
 * Derives deterministic Traditional Chinese + boolean life context
 * strictly from a drawn CharacterProfile's real statistics.
 */

const PRAYER_RHYTHMS = {
  muslim: {
    id: "muslim",
    label_zh: "伊斯蘭每日禮拜",
    morning_zh: "清晨聽見喚拜聲後，和家人一起安靜完成晨禱",
    meal_or_evening_zh: "日落時分洗淨雙手完成禮拜，晚餐遵守清真飲食",
  },
  hindu: {
    id: "hindu",
    label_zh: "印度教晨間祈福",
    morning_zh: "清晨在屋內小神龕前點香祈福，開啟清淨的一天",
    meal_or_evening_zh: "餐前向神明獻上感謝，家人多以蔬食和豆類為主",
  },
  christian: {
    id: "christian",
    label_zh: "基督宗教謝飯禱告",
    morning_zh: "出門前心裡默念簡短的平安禱告",
    meal_or_evening_zh: "吃飯前全家人一起低頭做簡短的謝飯禱告",
  },
  buddhist: {
    id: "buddhist",
    label_zh: "佛教敬香祝福",
    morning_zh: "早起時家人點上一炷清香，祈求今天平平安安",
    meal_or_evening_zh: "傍晚經過街口寺廟或家裡神明桌前，合十說聲謝謝",
  },
  other: {
    id: "other",
    label_zh: "傳統敬拜祈福",
    morning_zh: "早起時家人點上一炷清香，祈求今天平平安安",
    meal_or_evening_zh: "傍晚經過街口廟宇或家裡神明桌前，合十說聲謝謝",
  },
};

/**
 * Derive parent/caregiver work rhythm from occupation sector, PPP tier, and household structure.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @returns {{ label_zh: string, morning_note_zh: string, evening_note_zh: string }}
 */
function buildParentWorkRhythm(character) {
  const hh = character.household.structure;
  const caregiver = character.household.caregiver_zh || "家人";
  if (hh === "orphan_or_institutional") {
    return {
      label_zh: caregiver,
      morning_note_zh: `${caregiver}一早清點人數、準備早餐並提醒大家帶齊物品`,
      evening_note_zh: `晚上${caregiver}陪著孩子們整理書包，輪流分擔寢室清潔`,
    };
  }
  if (hh === "grandparent_or_kinship") {
    return {
      label_zh: caregiver,
      morning_note_zh: `${caregiver}一早就忙著打理家裡與生計，叮嚀你注意安全`,
      evening_note_zh: `${caregiver}忙完白天的事回來，坐在燈下關心你今天過得怎麼樣`,
    };
  }

  const sector = character.parents_occupation.sector;
  const isHigherTier = character.ppp_tier === "tier_3" || character.ppp_tier === "tier_4";
  const label = caregiver;

  if (sector === "agriculture") {
    return isHigherTier
      ? {
          label_zh: label,
          morning_note_zh: `${caregiver}清晨巡視農園與作物排程，忙著連繫收成或合作社`,
          evening_note_zh: `傍晚${caregiver}結束農務管理回到家，大家聊著今天的收成與生活`,
        }
      : {
          label_zh: label,
          morning_note_zh: `天剛亮${caregiver}就扛起農具下田或照顧牲畜，趁涼爽時多做一些`,
          evening_note_zh: `天黑${caregiver}收工回家時帶著一身泥土，簡單洗把臉準備吃晚飯`,
        };
  }

  if (sector === "industry") {
    return isHigherTier
      ? {
          label_zh: label,
          morning_note_zh: `${caregiver}早上穿好工作服準時出門去廠區或辦公室上班`,
          evening_note_zh: `傍晚${caregiver}下班回到家，換上輕鬆衣服陪你吃飯與聊天`,
        }
      : {
          label_zh: label,
          morning_note_zh: `${caregiver}天還沒亮就趕去工地或工廠上早班，常得在太陽下站一整天`,
          evening_note_zh: `晚上${caregiver}拖著疲憊的身體回到家，手腳還留著工作後的灰塵`,
        };
  }

  // services
  return isHigherTier
    ? {
        label_zh: label,
        morning_note_zh: `${caregiver}早上整理好公事包或制服，出門去公司、學校或醫院上班`,
        evening_note_zh: `晚上${caregiver}準時回到家，問問你今天過得如何、發生了什麼趣事`,
      }
    : {
        label_zh: label,
        morning_note_zh: `${caregiver}一早推著小車或騎車去擺攤、送貨，趕著早晨的人潮做生意`,
        evening_note_zh: `忙到天色暗了${caregiver}才收攤回家，數著今天的零錢並準備明天材料`,
      };
}

/**
 * Derive play spot description from climate, residence, and PPP tier.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @returns {string}
 */
function buildPlaySpot(character) {
  const isUrban = character.residence === "urban";
  const isHigherTier = character.ppp_tier === "tier_3" || character.ppp_tier === "tier_4";
  if (isUrban) {
    return isHigherTier ? "社區公園籃球場或圖書館" : "巷口空地踢球";
  }

  const climate = character.country.climate_geo_tag;
  if (climate === "arid") return "土牆樹蔭下玩石子棋";
  if (climate === "continental_cold") return "雪地空場";
  if (climate === "highland") return "山坡草地";
  if (climate === "tropical_wet" || climate === "tropical_dry") return "村口大樹下";
  return "村子旁的草地空場";
}

/**
 * Build a deterministic Traditional Chinese + boolean LifeContext from a CharacterProfile.
 * @param {import("./types.d.ts").CharacterProfile} character
 * @returns {import("./types.d.ts").LifeContext}
 */
export function buildLifeContext(character) {
  if (!character) {
    throw new TypeError("buildLifeContext requires a CharacterProfile");
  }

  const inResCare = Boolean(character.special_circumstances?.in_residential_care);
  const siblingsCount = character.household?.siblings_count ?? 0;
  const hhType = character.household?.structure ?? "nuclear";

  const hasOwnRoom =
    character.ppp_tier === "tier_4" ||
    (character.ppp_tier === "tier_3" &&
      siblingsCount <= 1 &&
      hhType !== "extended" &&
      !inResCare);

  const roomDescZh = inResCare
    ? "與同齡夥伴共用的安置家園寢室"
    : hasOwnRoom
      ? "屬於自己的小房間與書桌"
      : "和家人共用的起居睡臥空間";

  const needsWaterFetching = !character.infrastructure.safe_water;
  const waterNoteZh = needsWaterFetching
    ? "家裡沒有自來水，清晨或傍晚需要提水桶去取水點裝水"
    : "家裡打開水龍頭就有乾淨的飲用水";

  const hasElectricity = Boolean(character.infrastructure.electricity);
  const eveningLightZh = hasElectricity
    ? "明亮的電燈與書桌檯燈"
    : "微弱的煤油燈或太陽能小燈";

  const hasInternet = Boolean(character.infrastructure.internet);
  const studyToolZh = hasInternet
    ? "用手機或電腦上網查資料"
    : character.child_outcomes?.in_school
      ? "翻閱紙本課本或請教大人與鄰居"
      : "翻閱故事書或請教大人與鄰居";

  const prayerRhythm = PRAYER_RHYTHMS[character.religion] ?? null;
  const parentWorkRhythm = buildParentWorkRhythm(character);

  const companion = inResCare
    ? {
        has_siblings: false,
        count: 0,
        label_zh: "同寢室的室友",
        interaction_zh: "和同寢室的室友一起排隊刷牙、輪流整理床鋪",
      }
    : siblingsCount > 0
      ? {
          has_siblings: true,
          count: siblingsCount,
          label_zh: siblingsCount === 1 ? "弟弟或妹妹" : "家裡的兄弟姊妹",
          interaction_zh: "和兄弟姊妹一起分食早餐、鬥嘴或互相幫忙",
        }
      : {
          has_siblings: false,
          count: 0,
          label_zh: "隔壁鄰居朋友",
          interaction_zh: "出門時常在巷口遇見隔壁鄰居朋友，結伴一起走",
        };

  const playSpotZh = buildPlaySpot(character);

  const hasLabor = Boolean(character.child_outcomes?.child_labor);
  const hasChores = Boolean(character.child_outcomes?.heavy_chores);
  let lockedHours = 0;
  let lockedKey = null;
  let lockedLabelZh = "";
  let lockedReasonZh = "";

  if (hasLabor && hasChores) {
    lockedHours = 3;
    lockedKey = "work";
    lockedLabelZh = "幫忙工作與家務";
    lockedReasonZh = "今天同時有工作與重度家務，午後的 3 個小時全被排滿了。";
  } else if (hasLabor) {
    lockedHours = 2;
    lockedKey = "work";
    lockedLabelZh = "幫忙工作";
    lockedReasonZh = "今天必須先空出 2 小時幫忙分擔工作與家計。";
  } else if (hasChores) {
    lockedHours = 2;
    lockedKey = "chores";
    lockedLabelZh = "繁重家務";
    lockedReasonZh = "加上清晨與晚間的家務，今天總計要分擔超過 3 小時，午後必須先空出 2 小時幫忙。";
  }

  return {
    has_own_room: hasOwnRoom,
    room_desc_zh: roomDescZh,
    needs_water_fetching: needsWaterFetching,
    water_note_zh: waterNoteZh,
    has_electricity: hasElectricity,
    evening_light_zh: eveningLightZh,
    has_internet: hasInternet,
    study_tool_zh: studyToolZh,
    prayer_rhythm: prayerRhythm,
    parent_work_rhythm: parentWorkRhythm,
    companion,
    play_spot_zh: playSpotZh,
    locked_afternoon_hours: lockedHours,
    locked_activity_key: lockedKey,
    locked_label_zh: lockedLabelZh,
    locked_reason_zh: lockedReasonZh,
  };
}

/**
 * Replace template placeholders (`{caregiver}`, `{companion}`, `{play_spot}`, `{parent_work}`,
 * `{evening_light}`, `{study_tool}`, `{room_desc}`) in an event's text fields
 * without mutating the original event object.
 * @param {import("./types.d.ts").DailyEvent} event
 * @param {import("./types.d.ts").LifeContext} context
 * @param {import("./types.d.ts").CharacterProfile} [character]
 * @returns {import("./types.d.ts").DailyEvent}
 */
export function resolveEventTemplate(event, context, character) {
  if (!event || !context) return event;

  const caregiverZh =
    character?.household?.caregiver_zh ?? context.parent_work_rhythm?.label_zh ?? "家人";

  const replacements = {
    "{caregiver}": caregiverZh,
    "{companion}": context.companion?.label_zh ?? "朋友",
    "{play_spot}": context.play_spot_zh ?? "空地",
    "{parent_work}": context.parent_work_rhythm?.label_zh ?? caregiverZh,
    "{evening_light}": context.evening_light_zh ?? "燈光",
    "{study_tool}": context.study_tool_zh ?? "課本",
    "{room_desc}": context.room_desc_zh ?? "房間",
  };

  const apply = (str) => {
    if (typeof str !== "string") return str;
    let out = str;
    for (const [token, val] of Object.entries(replacements)) {
      if (out.includes(token)) {
        out = out.split(token).join(val);
      }
    }
    return out;
  };

  return {
    ...event,
    title_zh: apply(event.title_zh),
    narration_zh: apply(event.narration_zh),
    choices: Array.isArray(event.choices)
      ? event.choices.map((ch) => ({
          ...ch,
          label_zh: apply(ch.label_zh),
          outcome_zh: apply(ch.outcome_zh),
        }))
      : event.choices,
  };
}
