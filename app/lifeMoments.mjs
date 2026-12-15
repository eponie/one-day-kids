/**
 * lifeMoments.mjs
 * Generates slot-specific embedded "Life Beat" (生活實景片段) cards and
 * data-gated choice annotations from character + buildLifeContext(character).
 */

export function ensureLifeContext(character, ctx) {
  if (ctx && typeof ctx === "object" && "locked_afternoon_hours" in ctx) {
    return ctx;
  }

  const tier = character.ppp_tier;
  const sibCount = character.household?.siblings_count ?? 0;
  const hh = character.household?.structure ?? "nuclear";
  const inCare = Boolean(character.special_circumstances?.in_residential_care || hh === "orphan_or_institutional");
  const hasOwnRoom =
    tier === "tier_4" ||
    (tier === "tier_3" && sibCount <= 1 && hh !== "extended" && !inCare);

  const roomDescZh = hasOwnRoom
    ? "屬於自己的小房間與書桌"
    : inCare
      ? "和室友共用的家園寢室"
      : sibCount > 0
        ? "和兄弟姊妹共用的房間或通鋪"
        : "全家人共用的起居空間";

  const needsWaterFetching = !character.infrastructure?.safe_water;
  const waterNoteZh = needsWaterFetching
    ? "每天得提水桶去取水點裝水回家"
    : "打開家裡的水龍頭就有乾淨的水";

  const hasElec = Boolean(character.infrastructure?.electricity);
  const eveningLightZh = hasElec
    ? "明亮的電燈與書桌燈光"
    : "微弱的煤油燈或太陽能小燈";

  const hasInternet = Boolean(character.infrastructure?.internet);
  const studyToolZh = hasInternet
    ? "用手機或電腦上網查資料"
    : "翻閱紙本課本或請教大人與鄰居";

  const rel = character.religion;
  let prayerRhythm = null;
  if (rel === "muslim") {
    prayerRhythm = {
      id: "muslim",
      label_zh: "伊斯蘭教禮拜作息",
      morning_zh: "清晨聽見遠處傳來的喚拜聲，家人起身做晨禱",
      meal_or_evening_zh: "遵守清真飲食，傍晚日落時分家人一起做禮拜",
    };
  } else if (rel === "hindu") {
    prayerRhythm = {
      id: "hindu",
      label_zh: "印度教家庭祈禱",
      morning_zh: "清晨家裡的小神龕點起線香，祈求一天平安順利",
      meal_or_evening_zh: "飯前洗手感謝大地賜予的素食或清淨餐點",
    };
  } else if (rel === "christian") {
    prayerRhythm = {
      id: "christian",
      label_zh: "基督宗教謝飯習慣",
      morning_zh: "出門前家人彼此祝福今天平安順心",
      meal_or_evening_zh: "開動前大家低頭做個簡短的謝飯禱告",
    };
  } else if (rel === "buddhist" || rel === "other") {
    prayerRhythm = {
      id: "buddhist_other",
      label_zh: "傳統敬拜與祈福",
      morning_zh: "家裡早上點起清香祈求平安，出門經過街口小廟",
      meal_or_evening_zh: "晚餐時一家人感謝今天的收穫與平安",
    };
  }

  const livesWithParents = Boolean(character.household?.lives_with_parents);
  const isOrphan = Boolean(character.special_circumstances?.is_orphan);
  const caregiverZh =
    character.household?.caregiver_zh ||
    (hh === "orphan_or_institutional"
      ? "安置家園的照顧老師"
      : hh === "grandparent_or_kinship"
        ? "阿公和阿嬤"
        : hh === "single_parent"
          ? "媽媽"
          : isOrphan
            ? "阿公阿嬤和姑姑一家"
            : "爸爸媽媽");
  const roleZh = character.parents_occupation?.role_zh ?? "維持家計的工作";
  const parentWorkRhythm = inCare
    ? {
        label_zh: caregiverZh,
        morning_note_zh: `${caregiverZh}一早忙著幫大家準備早餐與提醒出門`,
        evening_note_zh: `${caregiverZh}晚上會檢查大家的聯絡簿並陪著聊天`,
      }
    : !livesWithParents || isOrphan || hh === "single_parent"
      ? {
          label_zh: caregiverZh,
          morning_note_zh: `${caregiverZh}清晨就忙著「${roleZh}」與張羅家裡`,
          evening_note_zh: `傍晚${caregiverZh}收工回來後，我們會一起整理明天要用的東西`,
        }
      : {
          label_zh: caregiverZh,
          morning_note_zh: `${caregiverZh}一早就出門從事「${roleZh}」的工作`,
          evening_note_zh: `晚上${caregiverZh}工作回來，雖然累卻還是關心我今天過得好不好`,
        };

  const companion = inCare
    ? {
        has_siblings: false,
        count: 0,
        label_zh: "同寢室的室友",
        interaction_zh: "和同住家園的室友一起吃午餐、交換今天的新鮮事",
      }
    : sibCount > 0
      ? {
          has_siblings: true,
          count: sibCount,
          label_zh: sibCount > 1 ? "兄弟姊妹們" : "弟弟或姊姊",
          interaction_zh: "和家裡的手足一起吃午餐、聊著今天遇見的小事",
        }
      : {
          has_siblings: false,
          count: 0,
          label_zh: "隔壁鄰居朋友",
          interaction_zh: "趁午間休息和鄰居朋友分享今天的小發現",
        };

  const climate = character.country?.climate_geo_tag ?? "temperate";
  const res = character.residence ?? "urban";
  let playSpotZh = "社區巷口或空地";
  if (res === "urban") {
    playSpotZh = tier === "tier_3" || tier === "tier_4" ? "社區公園籃球場或圖書館" : "巷口空地踢球跳繩";
  } else if (climate === "arid") {
    playSpotZh = "土牆樹蔭下玩石子棋";
  } else if (climate === "tropical_wet" || climate === "tropical_dry") {
    playSpotZh = "村口大樹下的空地";
  } else if (climate === "continental_cold") {
    playSpotZh = "屋旁空地或雪地小場";
  } else if (climate === "highland") {
    playSpotZh = "山坡上的開闊草地";
  } else {
    playSpotZh = "田邊小路旁的草地";
  }

  const labor = Boolean(character.child_outcomes?.child_labor);
  const chores = Boolean(character.child_outcomes?.heavy_chores);
  let lockedHours = 0;
  let lockedKey = "chores";
  let lockedLabelZh = "";
  let lockedReasonZh = "";

  if (labor && chores) {
    lockedHours = 2;
    lockedKey = "work";
    lockedLabelZh = "必須工作與分擔家務";
    lockedReasonZh = "因為白天需要幫忙賺取家計與分擔繁重家務，下午前 2 小時是固定責任時間。";
  } else if (labor) {
    lockedHours = 1;
    lockedKey = "work";
    lockedLabelZh = "必須幫忙工作";
    lockedReasonZh = "下午有 1 小時必須先跟著大人幫忙工作，完成後才能自由安排剩下的時間。";
  } else if (chores) {
    lockedHours = 1;
    lockedKey = "chores";
    lockedLabelZh = "必須幫家裡做家務";
    lockedReasonZh = "家裡需要人手分擔掃地、洗衣或照顧弟妹，下午第 1 小時先留給家務吧。";
  }

  return {
    has_own_room: hasOwnRoom,
    room_desc_zh: roomDescZh,
    needs_water_fetching: needsWaterFetching,
    water_note_zh: waterNoteZh,
    has_electricity: hasElec,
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

const WEATHER_NOTE_ZH = {
  snowy_cold: "窗外正飄著雪或結著厚霜，空氣冰冷。",
  rainy: "外面正下著雨，空氣濕潤微涼。",
  hot_dry: "外頭天氣乾爽炎熱，太陽很快就會升高。",
  breezy_cool: "清晨微風涼涼的，空氣非常清新。",
  mild_clear: "窗外天空晴朗溫和，晨光柔和地照進來。",
};

export function ensureDayWorldState(character, dayWorldState, ctx) {
  if (dayWorldState && dayWorldState.time_planner_spec) {
    return dayWorldState;
  }
  const c = ensureLifeContext(character, ctx);
  const inDetention = Boolean(character.special_circumstances?.in_detention);
  const inSchool = Boolean(character.child_outcomes?.in_school);
  const labor = Boolean(character.child_outcomes?.child_labor);
  const chores = Boolean(character.child_outcomes?.heavy_chores);
  const hh = character.household?.structure ?? "nuclear";

  let daySchedule = "school_full_day";
  if (inDetention) daySchedule = "detention_center_day";
  else if (!inSchool) daySchedule = "work_or_chores_day";
  else if (labor || chores) daySchedule = "school_half_day";

  const timePlannerSpec =
    daySchedule === "detention_center_day"
      ? { mode: "center_2h", total_hours: 2, locked_hours: 0, title_zh: "中心下午的 2 堂活動" }
      : daySchedule === "school_full_day"
        ? {
            mode: "pre_dinner_2h",
            total_hours: 2,
            locked_hours: Math.min(1, c.locked_afternoon_hours ?? 0),
            title_zh: "傍晚晚餐前的 2 小時（16:00–18:00）",
          }
        : {
            mode: "afternoon_3h",
            total_hours: 3,
            locked_hours: c.locked_afternoon_hours ?? 0,
            title_zh: "午後的 3 小時（13:00–16:00）",
          };

  const caregiverPresence =
    inDetention || hh === "orphan_or_institutional" ? "group_dining_hall" : "home_for_dinner";

  return {
    weather_today: "mild_clear",
    day_schedule: daySchedule,
    caregiver_evening_presence: caregiverPresence,
    time_planner_spec: timePlannerSpec,
  };
}

/**
 * Generate embedded "Life Beat" (生活實景片段) for a given time slot.
 * @param {object} character
 * @param {string} slot
 * @param {object} rawCtx
 * @param {{ noSchoolToday?: boolean, dayWorldState?: object, slotEvent?: object }} [opts]
 */
export function getLifeBeatForSlot(character, slot, rawCtx, opts = {}) {
  const ctx = ensureLifeContext(character, rawCtx);
  const dws = ensureDayWorldState(character, opts.dayWorldState, ctx);
  const schedule = opts.dayBlueprint?.flags?.day_schedule ?? dws.day_schedule;
  const workPlace = opts.dayBlueprint?.params?.work_place || "家裡的工作坊或農田";
  const slotEvent = opts.slotEvent;
  const eventNoSchool = Boolean(
    slotEvent?.sets_day_flags?.includes("no_school_today") ||
      /不用上學|放假|沒有課|留在家裡/.test(`${slotEvent?.title_zh ?? ""}${slotEvent?.narration_zh ?? ""}`)
  );
  const noSchoolToday = Boolean(opts.noSchoolToday || eventNoSchool);
  const inSchool = Boolean(character.child_outcomes?.in_school) && !noSchoolToday;
  const goingToSchool =
    opts.blueprintSlot?.location === "school" ||
    ((schedule === "school_full_day" ||
      schedule === "full_day_school" ||
      schedule === "school_half_day" ||
      schedule === "shift_school_morning" ||
      schedule === "school_plus_work") &&
      !noSchoolToday);
  const labor = Boolean(character.child_outcomes?.child_labor);
  const sc = character.special_circumstances ?? {};
  const weatherNote = WEATHER_NOTE_ZH[dws.weather_today] ?? "";

  // Dedicated youth detention/care center life beats (never says 回家 or 放學)
  if (sc.in_detention || schedule === "detention_center_day" || schedule === "detention_center") {
    if (slot === "early_morning") {
      return {
        icon: "🏛️",
        title_zh: "安置中心的清晨",
        text_zh: `早晨點名鐘聲響起，${weatherNote}你在共同寢室把床鋪摺整齊，跟著輔導員準備開始一天的課程。`,
      };
    }
    if (slot === "morning") {
      return {
        icon: "📖",
        title_zh: "安置中心的上午",
        text_zh: "上午在輔導室與教室裡跟著老師學習基礎知識和生活技能，和同伴一起練習。",
      };
    }
    if (slot === "noon") {
      return {
        icon: "🍽️",
        title_zh: "安置中心的午餐",
        text_zh: "中午大家排隊領取熱騰騰的午餐，坐在食堂長桌旁安靜吃飯、聊幾句日常小事。",
      };
    }
    if (slot === "afternoon_class") {
    return {
      icon: "🏫",
      title_zh: "下午的上課時光",
      text_zh: "吃完午飯稍作休息後，下午的課程開始了，陽光斜斜照進教室，你繼續跟著老師學習。",
    };
  }

  if (slot === "afternoon" || slot === "after_school") {
      return {
        icon: "⏳",
        title_zh: "安置中心的下午",
        text_zh: "下午結束輔導課程後，你可以自由選擇 2 堂中心活動，在閱讀室、手作教室或廣場透透氣。",
      };
    }
    return {
      icon: "🌙",
      title_zh: "安置中心的夜晚",
      text_zh: "晚上在明亮的教室裡寫信或整理日記，點完名後回到寢室安靜休息。",
    };
  }

  if (slot === "early_morning") {
    const wakePart = sc.is_displaced
      ? sc.displacement_cause === "disaster_idp"
        ? `天剛亮，你在臨時收容所裡聽見大家的動靜，想起${sc.displacement_hazard_zh || "天災"}後重新開始的日子。`
        : sc.displacement_cause === "cross_border_refugee"
          ? "天剛亮，你在難民安置社區的臨時住所裡聽見異國的清晨聲音，慢慢起身整理床鋪。"
          : "天剛亮，你在臨時安置區裡聽見清晨的聲音，慢慢起身整理床鋪。"
      : ctx.has_own_room
        ? "鬧鐘在你的小房間裡響起，你慢慢伸個懶腰起床。"
        : `天剛亮，你在${ctx.room_desc_zh}裡被家人的動靜輕輕喚醒。`;
    const prayerPart = ctx.prayer_rhythm ? `${ctx.prayer_rhythm.morning_zh}。` : "";
    const waterPart = sc.is_displaced
      ? "你到營區水站裝水洗臉，準備開始新的一天。"
      : ctx.needs_water_fetching
        ? "家裡沒有自來水龍頭，你用塑膠盆舀水洗把臉，門邊還放著待會要提去裝水的空水桶。"
        : "轉開水龍頭洗把臉，清涼的水讓人精神一振。";
    const specialTail = sc.is_orphan
      ? `出門前你摸了摸身上帶著的紀念小物，${ctx.parent_work_rhythm.morning_note_zh}。`
      : schedule === "full_time_work"
        ? `你整理好工具與水壺，準備出門去${workPlace}工作。`
        : `${ctx.parent_work_rhythm.morning_note_zh}。`;
    const choresMorning = character.child_outcomes?.heavy_chores
      ? "天剛亮不久，你還得先花近一小時幫忙準備早飯、整理家務或照顧家裡。"
      : "";
    return {
      icon: "🌅",
      title_zh: "清晨的生活實景",
      text_zh: `${wakePart}${weatherNote}${prayerPart}${waterPart}${choresMorning}${specialTail}`,
    };
  }

  if (slot === "morning") {
    if (schedule === "shift_school_afternoon") {
      return {
        icon: "🏡",
        title_zh: "上午的生活實景（下午班）",
        text_zh: `你讀的是下午班，早上還不用去學校！你在家裡先和${ctx.companion.label_zh}一起幫忙或練習，準備午後出門上課。`,
      };
    }

    const loc = opts.blueprintSlot?.location ?? "home";
    const displacedNote =
      sc.is_displaced && loc !== "center"
        ? sc.displacement_cause === "cross_border_refugee"
          ? "你在安置社區裡和同樣新來的夥伴一起出門，練習聽懂當地的路標與語言。"
          : "你在臨時安置區裡和鄰近的夥伴一起出門，慢慢記住每條巷子的路。"
        : "";
    const homeSiblingNote =
      loc === "home" && ctx.companion.has_siblings && !sc.is_displaced
        ? `今天你和${ctx.companion.label_zh}一起準備開始上午的活動。`
        : "";

    let mainActivity = "這段時間你留在家裡幫忙打理家事或自己看書練習。";
    switch (schedule) {
      case "shift_school_morning":
        mainActivity = "早上你背起書包出門去上上午班了，路上還能看見其他穿著整齊的同學。";
        break;
      case "full_day_school":
      case "school_full_day":
      case "school_half_day":
      case "school_plus_work":
        mainActivity = noSchoolToday
          ? "今天不用去學校，你留在家裡幫忙打理家事或自己看書練習。"
          : "早上你背起書包出門去上學了，路上還能看見其他穿著整齊的同學。";
        break;
      case "full_time_work":
        mainActivity = `早上你出門前往「${workPlace}」，開始今天的工作。`;
        break;
      case "detention_center":
      case "detention_center_day":
        mainActivity = "上午在輔導室與教室裡跟著老師學習基礎知識和生活技能，和同伴一起練習。";
        break;
      default:
        if (loc === "workplace" || labor) {
          mainActivity = `早上你出門前往「${workPlace}」，開始今天的工作。`;
        }
        break;
    }

    const marriageNote =
      sc.early_marriage_pressure && inSchool
        ? "聽著親戚最近提起的婚事話題，你更珍惜能專心學習的每一刻。"
        : "";

    return {
      icon: loc === "school" && !noSchoolToday ? "🎒" : "🛠️",
      title_zh: "上午的生活實景",
      text_zh: `${displacedNote}${homeSiblingNote}${mainActivity}${marriageNote}`,
    };
  }

  if (slot === "noon") {
    const NOON_PRAYER_MAP = {
      muslim: "遵守清真飲食享用午餐，",
      hindu: "飯前洗手感謝大地賜予的素食午餐，",
      christian: "開動前先做個簡短的謝飯禱告，",
      buddhist_other: "心懷感謝地享用今天的午餐，",
    };
    const noonPrayer = NOON_PRAYER_MAP[ctx.prayer_rhythm?.id] ?? "";

    switch (schedule) {
      case "shift_school_afternoon":
        return {
          icon: "🎒",
          title_zh: "中午的生活實景（準備上學）",
          text_zh: `中午在家吃飽午飯後，你會背起書包出門去上下午班。${noonPrayer}現在先檢查好書包與水壺。`,
        };
      case "shift_school_morning":
        return {
          icon: "🏡",
          title_zh: "中午的生活實景（上午班放學）",
          text_zh: `中午鐘聲響起，上午班放學了，你走回家準備吃午飯。${noonPrayer}一邊休息一邊補充體力。`,
        };
      case "school_plus_work":
        return {
          icon: "🏡",
          title_zh: "中午的生活實景（放學回家）",
          text_zh: `中午放學了，你先回到家準備吃午飯。${noonPrayer}${labor ? "吃完後下午還得去幫忙工作。" : "吃完後下午還得幫忙分擔家務。"}`,
        };
      default:
        break;
    }

    const loc = opts.blueprintSlot?.location ?? (inSchool ? "school" : "home");
    let lunchPeer = "";
    switch (loc) {
      case "school":
        lunchPeer = "你在學校和同學一起吃午餐、聊著上午課堂上的趣事。";
        break;
      case "workplace":
        lunchPeer = `你在「${workPlace}」旁趁午休短暫吃午飯、補充體力。`;
        break;
      case "center":
        lunchPeer = "你在中心食堂安靜地吃午餐、稍作休息。";
        break;
      default:
        lunchPeer = ctx.companion.has_siblings
          ? `你和${ctx.companion.label_zh}在家裡熱好簡單午飯，一邊休息一邊補充體力。`
          : "你在家裡熱好簡單午飯，一邊休息一邊補充體力。";
        break;
    }
    return {
      icon: "🍽️",
      title_zh: "中午的生活實景",
      text_zh: `到了午間吃飯時間，${noonPrayer}${lunchPeer}`,
    };
  }

  if (slot === "afternoon_class") {
    return {
      icon: "🏫",
      title_zh: "下午的上課時光",
      text_zh: "吃完午飯稍作休息後，下午的課程開始了，陽光斜斜照進教室，你繼續跟著老師學習。",
    };
  }

  if (slot === "afternoon" || slot === "after_school") {
    const spec = dws.time_planner_spec;
    const marriageNote = sc.early_marriage_pressure
      ? "你心裡默默希望，今天也能多留點時間給自己看書練習。"
      : "";

    switch (schedule) {
      case "shift_school_afternoon":
        return {
          icon: "🏫",
          title_zh: "下午班的上課時光",
          text_zh: "你來到教室，開始下午班的課程，專心聽講並和同學一起練習今天的新單元！",
        };
      case "school_plus_work":
        return labor
          ? {
              icon: "🛠️",
              title_zh: "下午的工作時間",
              text_zh: `吃完午飯後，你前往「${workPlace}」開始幫忙工作，接下來要安排午後的 3 個小時。`,
            }
          : {
              icon: "🧹",
              title_zh: "下午的家務時間",
              text_zh: "吃完午飯後，家裡還有不少日常家務等著你分擔，來安排午後的 3 個小時吧。",
            };
      case "full_time_work":
        return {
          icon: "🛠️",
          title_zh: "下午的工作時間",
          text_zh: `午休過後，你回到「${workPlace}」繼續下午的工作，接下來要安排午後的 3 個小時。`,
        };
      case "shift_school_morning":
        return {
          icon: "⏳",
          title_zh: "上午班放學後的下午",
          text_zh: `上午班放學後，你回到${ctx.room_desc_zh}附近，安排下午的時間學習或去「${ctx.play_spot_zh}」放鬆！${marriageNote}`,
        };
      case "detention_center":
      case "detention_center_day":
        return {
          icon: "⏳",
          title_zh: "安置中心的下午",
          text_zh: "下午結束輔導課程後，你可以自由選擇 2 堂中心活動，在閱讀室、手作教室或廣場透透氣。",
        };
      case "full_day_school":
      case "school_full_day": {
        const lockNote =
          spec.locked_hours > 0
            ? `下午鐘聲響起，你放學回家了。晚餐前共有 2 小時，其中第 1 小時需要先「${ctx.locked_label_zh}」，剩下的時間`
            : "下午鐘聲響起，你放學回家了。距離晚餐還有 2 小時自由時間，你可以決定";
        return {
          icon: "⏳",
          title_zh: "傍晚前的生活實景",
          text_zh: `${lockNote}要透過「${ctx.study_tool_zh}」來練習，還是在「${ctx.play_spot_zh}」度過放鬆時光！${marriageNote}`,
        };
      }
      case "not_in_school_home":
      default: {
        const lockNote =
          spec.locked_hours > 0
            ? `下午需要先留 ${spec.locked_hours} 小時「${ctx.locked_label_zh}」，剩下的時間`
            : "到了下午，你可以自由決定";
        return {
          icon: "⏳",
          title_zh: "下午的生活實景",
          text_zh: `${lockNote}要透過「${ctx.study_tool_zh}」來練習，還是在「${ctx.play_spot_zh}」度過放鬆時光！${marriageNote}`,
        };
      }
    }
  }

  // evening
  const isLowerTier = character.ppp_tier === "tier_1" || character.ppp_tier === "tier_2";
  const eveningLight = !ctx.has_electricity
    ? "微弱的煤油燈或太陽能小燈"
    : sc.is_displaced
      ? "營區裡的照明燈光"
      : isLowerTier
        ? "頭頂的省電燈泡"
        : "明亮的電燈與書桌檯燈";
  let eveningPrefix = "";
  switch (schedule) {
    case "shift_school_afternoon":
      eveningPrefix = "傍晚下午班放學了，你背著書包走回到家。";
      break;
    case "full_time_work":
      eveningPrefix = `傍晚結束一整天在「${workPlace}」的工作回到家後，天色已經暗下來了。`;
      break;
    case "school_plus_work":
      if (labor) {
        eveningPrefix = `傍晚結束在「${workPlace}」的幫忙回到家後，天色已經暗下來了。`;
      }
      break;
    default:
      break;
  }
  const lightPart = `${eveningPrefix}屋裡點起${eveningLight}。`;
  const prayerPart =
    ctx.prayer_rhythm?.id === "muslim" ? `${ctx.prayer_rhythm.meal_or_evening_zh}。` : "";
  const caregiverClean = character.household?.caregiver_zh || ctx.parent_work_rhythm.label_zh || "家人";
  let eveningNote = ctx.parent_work_rhythm.evening_note_zh;
  if (eveningNote.includes("才收攤回家")) {
    eveningNote = `在外頭擺攤工作的${caregiverClean}忙到天黑才收攤回家，一邊整理零錢一邊準備明天的材料`;
  }
  if (!inSchool) {
    eveningNote = eveningNote.replaceAll("功課", "閱讀與生活").replaceAll("聯絡簿", "生活點滴");
  }

  const sleepSpaceFacet = sc.is_displaced
    ? sc.displacement_cause === "disaster_idp"
      ? "夜裡大家在收容所裡互相打氣，期待家園慢慢重建起來。"
      : "夜裡大家在臨時住所裡聊著家鄉的記憶，彼此打氣。"
    : ctx.has_own_room
      ? "等會兒可以回到自己的小房間整理書桌準備睡覺。"
      : `睡前大家會一起整理${ctx.room_desc_zh}準備休息。`;

  const traits = [];
  if (character.child_outcomes?.heavy_chores) {
    traits.push("晚飯後還得幫忙洗碗、收衣服並整理空間，忙完才終於能休息。");
  }
  if (sc.early_marriage_pressure) {
    traits.push("睡前你在筆記本寫下想繼續讀書的夢想。");
  }
  if (sc.is_orphan) {
    traits.push(`在${caregiverClean}陪伴下道聲晚安，心裡感到一份安穩。`);
  }
  if (schedule === "full_time_work") {
    traits.push("工作了一整天回到家，雖然身體有點疲憊，但洗把臉後終於可以好好休息。");
  }

  return {
    icon: ctx.has_electricity ? "💡" : "🕯️",
    title_zh: "夜晚的生活實景",
    text_zh: `${lightPart}${prayerPart}${eveningNote}。${traits.join("")}${sleepSpaceFacet}`,
  };
}

/**
 * Optional data-gated choice annotation so the player sees why tools/infra matter.
 */
export function getDataGatedChoiceNote(choice, character, rawCtx) {
  const ctx = ensureLifeContext(character, rawCtx);
  const label = choice?.label_zh ?? "";
  if ((label.includes("查") || label.includes("作業") || label.includes("讀")) && !ctx.has_internet) {
    return `📖 提示：家裡沒有網路，需要「${ctx.study_tool_zh}」`;
  }
  if ((label.includes("燈") || label.includes("晚") || label.includes("讀")) && !ctx.has_electricity) {
    return `🕯️ 提示：家裡沒有電燈，靠「${ctx.evening_light_zh}」`;
  }
  if (label.includes("水") && ctx.needs_water_fetching) {
    return `🪣 提示：家裡無自來水，需走去取水點`;
  }
  return "";
}

/**
 * Generate exact, personalized Afternoon/Pre-Dinner reflection matching
 * totalHours (2 or 3), lockedHours, and mode (pre_dinner_2h / afternoon_3h / center_2h).
 */
export function buildAfternoonReflection(alloc, character, rawCtx, spec) {
  const ctx = ensureLifeContext(character, rawCtx);
  const mode = spec?.mode ?? (character.special_circumstances?.in_detention ? "center_2h" : "afternoon_3h");
  const totalHours = spec?.total_hours ?? spec?.hours ?? (mode === "afternoon_3h" ? 3 : 2);
  const locked = Math.min(totalHours, spec?.locked_hours ?? (mode === "center_2h" ? 0 : ctx.locked_afternoon_hours ?? 0));

  if (mode === "center_2h") {
    const readH = alloc?.read ?? 0;
    const craftH = alloc?.craft ?? 0;
    const yardH = alloc?.yard ?? 0;
    if (readH === 2) {
      return "你在安置中心的閱讀室安靜看書 2 小時，把喜歡的章節反覆讀了好幾遍，心裡平靜又充實。";
    }
    if (craftH === 2) {
      return "你在手作教室專心練習了 2 小時，雙手跟著老師的步驟完成作品，很有成就感！";
    }
    if (yardH === 2) {
      return "你在中心廣場透氣伸展了 2 小時，曬曬太陽、和同伴活動筋骨，精神變好了不少。";
    }
    if (readH === 1 && craftH === 1) {
      return "你先在閱讀室安靜看書 1 小時，再到手作教室練習 1 小時，把中心下午的 2 堂活動安排得很充實！";
    }
    if (readH === 1 && yardH === 1) {
      return "你先在閱讀室看書 1 小時，再到廣場透氣 1 小時，靜下來讀書也活動了身體！";
    }
    return "你在手作教室練習 1 小時，再到中心廣場透氣 1 小時，讓下午過得安穩又放鬆。";
  }

  const totalHelp = alloc?.help ?? 0;
  const freeHelp = Math.max(0, totalHelp - locked);
  const study = alloc?.study ?? 0;
  const play = alloc?.play ?? 0;

  const inSchool = Boolean(character.child_outcomes?.in_school);
  const playSpot = ctx.play_spot_zh;
  const companion = ctx.companion?.label_zh ?? "朋友";
  const studyPhrase = inSchool
    ? `${ctx.study_tool_zh}來寫作業與練習`
    : `${ctx.study_tool_zh}來自學與練習認字算數`;
  const cleanLockedLabel = (ctx.locked_label_zh || "幫家裡").replace(/^必須/, "");

  if (locked >= totalHours) {
    return `這 ${totalHours} 個小時全被工作與重度家務填滿了，幾乎沒有自由喘息的時間，你的體力消耗很大，卻也替家裡扛起不少重擔。`;
  }

  if (locked > 0) {
    if (freeHelp === 0 && study === 0 && play > 0) {
      return `你先認真完成了固定的 ${locked} 小時「${cleanLockedLabel}」，剩下的 ${play} 小時和${companion}在「${playSpot}」度過放鬆時光，補回了滿滿的好心情！`;
    }
    if (freeHelp === 0 && study > 0 && play === 0) {
      return `忙完固定的 ${locked} 小時「${cleanLockedLabel}」後，你把剩下的 ${study} 小時全拿來${studyPhrase}，雖然有點累，但心裡很踏實！`;
    }
    if (freeHelp === 0 && study > 0 && play > 0) {
      return `完成固定的 ${locked} 小時「${cleanLockedLabel}」後，你抽出 ${study} 小時${studyPhrase}，也留了 ${play} 小時在「${playSpot}」喘口氣，過得很充實！`;
    }
    if (freeHelp > 0 && study === 0 && play === 0) {
      return `除了固定的 ${locked} 小時「${cleanLockedLabel}」，你又多花了 ${freeHelp} 小時幫家裡把大小事都張羅好，家人看了好感動！`;
    }
    if (freeHelp > 0 && play > 0 && study === 0) {
      return `完成 ${locked} 小時「${cleanLockedLabel}」並多幫家裡 ${freeHelp} 小時後，你還留了 ${play} 小時在「${playSpot}」放鬆，辛苦後的小休息特別甜！`;
    }
    return `做完 ${locked} 小時「${cleanLockedLabel}」並多幫家裡 ${freeHelp} 小時後，你仍抽空 ${study} 小時${studyPhrase}，非常努力！`;
  }

  // locked === 0
  if (play === totalHours) {
    return `難得這 ${totalHours} 小時都留給自己！你和${companion}一起在「${playSpot}」度過愉快的放鬆時光，把白天的疲憊全都甩開了！`;
  }
  if (study === totalHours) {
    return `你把握完整的 ${totalHours} 小時${studyPhrase}，把想學的內容一口氣推進了好多進度，心裡覺得特別踏實！`;
  }
  if (freeHelp === totalHours) {
    return `這 ${totalHours} 小時你都在幫家裡忙裡忙外，把大小事都整理得井井有條，家人都誇你是最棒的小幫手！`;
  }
  if (freeHelp > 0 && study > 0 && play > 0) {
    return `你把 ${totalHours} 小時安排得剛剛好：幫家裡 ${freeHelp} 小時、${studyPhrase} ${study} 小時，最後再到「${playSpot}」和${companion}放鬆 ${play} 小時，真是平衡的安排！`;
  }
  if (freeHelp > 0 && play > 0 && study === 0) {
    return `你先花 ${freeHelp} 小時幫家裡搭把手，再留 ${play} 小時和${companion}在「${playSpot}」度過放鬆時光，充實又開心！`;
  }
  if (freeHelp > 0 && study > 0 && play === 0) {
    return `你先花 ${freeHelp} 小時幫家裡分擔，再留 ${study} 小時${studyPhrase}，同時照顧了家裡也照顧了學習！`;
  }
  return `你把這 ${totalHours} 小時分給了 ${study} 小時${studyPhrase}，以及 ${play} 小時在「${playSpot}」和${companion}度過放鬆時光，腦袋充了電、心情也變好了！`;
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Build the 18:30 Dinner / Caregiver Check-in card driven by DayWorldState.
 */
export function getDinnerCheckin(character, rawCtx, dayWorldState) {
  const ctx = ensureLifeContext(character, rawCtx);
  const dws = ensureDayWorldState(character, dayWorldState, ctx);
  const hh = character.household?.structure ?? "nuclear";
  const inDetention = Boolean(character.special_circumstances?.in_detention);
  const inCare = hh === "orphan_or_institutional" || Boolean(character.special_circumstances?.in_residential_care);
  const isOrphan = Boolean(character.special_circumstances?.is_orphan);

  const caregiver =
    character.household?.caregiver_zh ||
    (inCare
      ? "照顧老師"
      : hh === "grandparent_or_kinship"
        ? "阿公和阿嬤"
        : hh === "single_parent"
          ? "媽媽"
          : hh === "extended"
            ? isOrphan
              ? "阿公阿嬤和姑姑一家"
              : "爸爸媽媽和阿公阿嬤"
            : isOrphan
              ? "阿公和阿嬤"
              : "爸爸媽媽");
  const companion = ctx.companion?.label_zh ?? "夥伴";
  const hashSeed = simpleHash(
    `${character.country?.iso3 ?? ""}|${character.age}|${character.sex}|${character.ppp_tier}|${character.religion}`
  );

  if (inDetention || inCare || dws.caregiver_evening_presence === "group_dining_hall") {
    const staffLabel = inDetention ? "輔導員" : caregiver || "照顧老師";
    const hallPeer = inDetention ? "中心裡同組的夥伴" : inCare ? "院裡的夥伴" : companion;
    const hallTemplates = [
      {
        title_zh: "18:30 食堂晚餐時刻",
        prompt_zh: inDetention
          ? "晚餐時間到了，你和中心裡同組的夥伴在安置中心的食堂領取熱騰騰的晚餐，輔導員在旁關心大家今天的狀況。"
          : `晚餐時間到了，你和${hallPeer}在餐廳一起吃著熱騰騰的晚餐，${staffLabel}微笑著問大家今天過得如何。`,
        choices: [
          { id: "din_hall_share", label_zh: "分享一件今天學到的新鮮事", reply_zh: "大家聽完點點頭，還跟著分享了自己的小故事，餐桌氣氛變得溫暖又輕鬆。", effects: { mood: 1, learning: 1 } },
          { id: "din_hall_help", label_zh: "吃完主動幫忙收拾餐盤", reply_zh: `${staffLabel}誇你很有禮貌又貼心，你心裡覺得很踏實。`, effects: { family_help: 1, mood: 1 } },
        ],
      },
      {
        title_zh: "18:30 長桌上的熱湯",
        prompt_zh: `晚上六點半，食堂飄出熱湯的香氣。你和${hallPeer}並肩坐下，${staffLabel}提醒大家慢慢吃、別燙著。`,
        choices: [
          { id: "din_hall_chat", label_zh: "和旁邊的同伴聊聊今天的心得", reply_zh: "你們小聲聊著白天的趣事，覺得有人作伴真好。", effects: { mood: 1 } },
          { id: "din_hall_clean", label_zh: "飯後主動把桌面擦乾淨", reply_zh: `${staffLabel}看見整齊的桌面，對你露出讚許的微笑。`, effects: { family_help: 1 } },
        ],
      },
      {
        title_zh: "18:30 團體晚餐時光",
        prompt_zh: `大家輪流打好飯菜坐在食堂裡，${staffLabel}走過來看看每個人的份量夠不夠。`,
        choices: [
          { id: "din_hall_thank", label_zh: "大聲向準備晚餐的人說謝謝", reply_zh: "廚房阿姨和老師聽了都開心地笑了，大家吃得更香了。", effects: { mood: 1 } },
          { id: "din_hall_order", label_zh: "幫忙把湯匙和餐具收整齊", reply_zh: "你的細心讓收拾工作快了許多，大家都誇你是好幫手。", effects: { family_help: 1, mood: 1 } },
        ],
      },
      {
        title_zh: "18:30 食堂的笑聲",
        prompt_zh: `晚餐時間到了，${companion}講了一個小笑話，讓整張餐桌的氣氛一下子熱鬧起來。`,
        choices: [
          { id: "din_hall_laugh", label_zh: "跟著大家一起開懷大笑", reply_zh: "笑聲讓白天的疲憊散去不少，這頓晚餐吃得特別滿足。", effects: { mood: 1, energy: 1 } },
          { id: "din_hall_quiet", label_zh: "安靜細嚼慢嚥把飯吃完", reply_zh: "你專心把飯菜吃得乾乾淨淨，身體感覺充滿了能量。", effects: { energy: 1 } },
        ],
      },
    ];
    return { icon: "🍲", ...hallTemplates[hashSeed % hallTemplates.length] };
  }

  if (dws.caregiver_evening_presence === "still_at_work_late") {
    const lateTemplates = [
      {
        title_zh: "18:30 餐桌上的字條",
        prompt_zh: `${caregiver}今天還在工作／輪班還沒回來，桌上留著蓋好的溫熱飯菜和一張寫著「先吃飽別餓著」的字條。你正和${companion}一起吃晚飯。`,
        choices: [
          { id: "din_late_soup", label_zh: "幫忙多留一碗熱湯在鍋裡保溫", reply_zh: "你細心把湯蓋好保溫，希望等會兒回來的大人也能喝到一口熱呼呼的湯。", effects: { family_help: 1, mood: 1 } },
          { id: "din_late_note", label_zh: "在字條背面畫個笑臉寫「辛苦了」", reply_zh: "你在紙條背面畫了一個大笑臉，雖然今晚少了一起吃飯，但心裡依然覺得彼此連在一起。", effects: { mood: 1 } },
        ],
      },
      {
        title_zh: "18:30 自己熱好的晚餐",
        prompt_zh: `晚上六點半，${caregiver}還沒下班。你和${companion}把鍋裡留好的飯菜熱一熱，安靜地坐下來吃晚餐。`,
        choices: [
          { id: "din_late_save", label_zh: "把最大塊的菜留給晚歸的大人", reply_zh: "你夾出最香的一份蓋在盤子裡，心裡覺得自己越來越懂事了。", effects: { family_help: 1 } },
          { id: "din_late_wash", label_zh: "吃完主動把自己的碗盤洗乾淨", reply_zh: "水槽變得乾乾淨淨，這樣大人深夜回來就不用再忙著洗碗了。", effects: { family_help: 1, mood: 1 } },
        ],
      },
      {
        title_zh: "18:30 靜靜等待的餐桌",
        prompt_zh: `屋外天色已暗，${caregiver}還在外面加班忙碌。你先把桌上的飯菜吃飽，聽著門外偶爾傳來的腳步聲。`,
        choices: [
          { id: "din_late_tidy", label_zh: "順手把客廳桌面收拾整齊", reply_zh: "家裡看起來清爽又溫暖，等大人回來一定會感到很安慰。", effects: { family_help: 1 } },
          { id: "din_late_rest", label_zh: "吃飽後先喝杯溫水休息一下", reply_zh: "熱飯和溫水讓身體暖和起來，你恢復了不少元氣。", effects: { energy: 1 } },
        ],
      },
      {
        title_zh: "18:30 留一盞門燈",
        prompt_zh: `${caregiver}今晚要晚一點才回家，你和${companion}吃過晚飯後，想起大人還在趕路。`,
        choices: [
          { id: "din_late_light", label_zh: "替晚歸的大人把飯菜再蓋好保溫", reply_zh: "你仔細把菜蓋好，這份小小的貼心讓家裡充滿溫度。", effects: { family_help: 1, mood: 1 } },
          { id: "din_late_chat", label_zh: "和身邊的夥伴聊聊今天的事", reply_zh: "有人作伴說話，等待的夜晚就不覺得孤單了。", effects: { mood: 1 } },
        ],
      },
    ];
    return { icon: "📝", ...lateTemplates[hashSeed % lateTemplates.length] };
  }

  // home_for_dinner (6 varied templates)
  const homeTemplates = [
    {
      title_zh: "18:30 溫暖的晚餐問候",
      prompt_zh: `${caregiver}已經回到家把晚餐端上桌，一邊盛飯一邊笑著問你：「今天過得怎麼樣？有沒有什麼想分享的事？」`,
      choices: [
        { id: "din_home_chat", label_zh: "開心地說起今天遇見的趣事", reply_zh: `${caregiver}聽得津津有味，還拍拍你的肩膀誇你今天表現得很棒！`, effects: { mood: 1 } },
        { id: "din_home_help", label_zh: "趕緊幫忙擺碗筷、一起開動", reply_zh: "一家人圍在餐桌旁吃著熱飯，聊著明天的小計畫，覺得特別安心。", effects: { family_help: 1, energy: 1 } },
      ],
    },
    {
      title_zh: "18:30 廚房飄出的飯菜香",
      prompt_zh: `晚上六點半，屋裡飄滿了熱騰騰的飯菜香。${caregiver}正忙著把最後一道菜端上桌。`,
      choices: [
        { id: "din_home_carry", label_zh: "主動幫忙端湯和拿餐具", reply_zh: `${caregiver}笑著說謝謝你的幫忙，熱呼呼的湯喝起來特別香甜。`, effects: { family_help: 1, mood: 1 } },
        { id: "din_home_eat", label_zh: "大口吃飯補充今天的體力", reply_zh: "你把碗裡的飯菜吃得精光，感覺一天的疲勞都消散了。", effects: { energy: 1 } },
      ],
    },
    {
      title_zh: "18:30 餐桌旁的笑聲",
      prompt_zh: `大家圍在餐桌旁吃晚飯，${caregiver}說起今天在外面看見的一件好玩小事，逗得大家笑了起來。`,
      choices: [
        { id: "din_home_tell", label_zh: "也分享一件自己今天的小發現", reply_zh: "餐桌上充滿了此起彼落的笑聲，這是一天中最放鬆的時刻。", effects: { mood: 1, learning: 1 } },
        { id: "din_home_clear", label_zh: "吃飽後主動幫忙收碗盤", reply_zh: `${caregiver}誇你越來越能幹，家裡的事一下子就收拾好了。`, effects: { family_help: 1 } },
      ],
    },
    {
      title_zh: "18:30 安靜溫馨的晚飯",
      prompt_zh: `忙碌了一天，${caregiver}和${companion}都安靜地坐下來吃晚飯，屋裡只有湯匙碰觸碗盤的輕響。`,
      choices: [
        { id: "din_home_care", label_zh: "關心大人今天工作辛不辛苦", reply_zh: `${caregiver}聽了露出溫暖的笑容，說看到你這麼貼心就不累了。`, effects: { mood: 1, family_help: 1 } },
        { id: "din_home_rest", label_zh: "慢慢吃飽、好好喘口氣", reply_zh: "安靜地享用完晚餐後，你的身心都感到平靜又飽足。", effects: { energy: 1 } },
      ],
    },
    {
      title_zh: "18:30 聊聊明天的計畫",
      prompt_zh: `晚餐吃到一半，${caregiver}問起你明天有沒有什麼特別想做的事，或者需要準備什麼東西。`,
      choices: [
        { id: "din_home_plan", label_zh: "說出明天想完成的小目標", reply_zh: `${caregiver}點點頭支持你的想法，還提醒你早點休息養足精神。`, effects: { mood: 1, learning: 1 } },
        { id: "din_home_prep", label_zh: "決定等會兒先把明天要用的東西備好", reply_zh: "提前想好明天的安排，讓你覺得心裡特別踏實。", effects: { family_help: 1 } },
      ],
    },
    {
      title_zh: "18:30 熱呼呼的家常菜",
      prompt_zh: `晚上六點半，${caregiver}把剛煮好的家常菜端上桌，招呼大家趁熱快吃。`,
      choices: [
        { id: "din_home_praise", label_zh: "稱讚今天的晚餐特別好吃", reply_zh: `${caregiver}開心地笑著多夾了一塊菜給你，氣氛溫暖極了。`, effects: { mood: 1, energy: 1 } },
        { id: "din_home_wipe", label_zh: "飯後主動把餐桌擦乾淨", reply_zh: "你俐落地擦好桌子，家裡看起來整齊又舒服。", effects: { family_help: 1 } },
      ],
    },
  ];
  return { icon: "🏡", ...homeTemplates[hashSeed % homeTemplates.length] };
}
