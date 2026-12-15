import {
  drawCharacter,
  matchDailyEvents,
  formatCharacterCardZh,
  TIME_SLOTS,
  SLOT_LABELS_ZH,
  buildLifeContext,
  resolveEventTemplate,
  createDayBlueprint,
  createRng,
} from "../src/engine/index.mjs";
import { generateCharacterStory, computeRealWorldComparisons } from "./storyGenerator.mjs";
import { getExplorablesForSlot } from "./explorables.mjs";
import {
  getLifeBeatForSlot,
  getDataGatedChoiceNote,
  buildAfternoonReflection,
  getDinnerCheckin,
} from "./lifeMoments.mjs";

const STORAGE_KEY = "one_day_kids_encyclopedia_v1";
const SEEN_EVENTS_KEY = "one_day_kids_seen_events_v1";
const SEEN_WISHES_KEY = "one_day_kids_seen_wishes_v1";
const MAX_SEEN_EVENTS = 40;
const MAX_SEEN_WISHES = 15;

const HOUR_ACTIVITY_META = {
  help: { label_zh: "🧹 幫家裡", cls: "filled-help" },
  study: { label_zh: "📖 學習・練習", cls: "filled-study" },
  play: { label_zh: "⚽ 休息・玩耍", cls: "filled-play" },
  read: { label_zh: "📖 閱讀室", cls: "filled-study" },
  craft: { label_zh: "🎨 手作學習", cls: "filled-help" },
  yard: { label_zh: "☀️ 廣場放風", cls: "filled-play" },
};

const SCHEDULE_LABELS_ZH = {
  full_day_school: "全日班上學",
  shift_school_morning: "上午班上學",
  shift_school_afternoon: "下午班上學",
  school_plus_work: "半工半讀",
  not_in_school_home: "未就學在家",
  full_time_work: "全職工作",
  detention_center: "安置中心作息",
};

const WEATHER_LABELS_ZH = {
  snowy_cold: "下雪寒冷",
  rainy: "有雨微涼",
  hot_dry: "炎熱乾燥",
  breezy_cool: "涼爽有風",
  mild_clear: "晴朗溫和",
};

const BLESSING_CARDS = [
  { id: "bless_book", icon: "📚", label_zh: "送你一本喜歡的故事書，祝你每天都有新發現！" },
  { id: "bless_ball", icon: "⚽", label_zh: "送你一顆耐踢的足球，祝你下課後玩得超開心！" },
  { id: "bless_sun", icon: "🌻", label_zh: "送你一朵向日葵，祝你和家人每天都平安健康！" },
  { id: "bless_pencil", icon: "✏️", label_zh: "送你一盒彩色鉛筆，祝你畫出夢想中的世界！" },
];

const STAT_LABELS = {
  energy: "⚡ 體力",
  learning: "📚 學習",
  mood: "💛 心情",
  family_help: "🏡 幫家裡",
};

const state = {
  worldData: null,
  eventsData: null,
  vdsData: null,
  selectedAge: 10,
  speechEnabled: false,
  character: null,
  lifeContext: null,
  dayBlueprint: null,
  dayWorldState: null,
  story: null,
  dailyEvents: [],
  currentSlotIdx: 0,
  stats: { energy: 3, learning: 3, mood: 3, family_help: 3 },
  allocation: { help: 0, study: 0, play: 0 },
  wishProgress: { fulfilled: false, fulfilledSlotLabel: null, fulfilledHowZh: null },
  todayUnlocked: [],
  encyclopedia: loadEncyclopedia(),
  seenEventIds: loadSeenEventIds(),
  seenWishIds: loadSeenWishIds(),
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function loadEncyclopedia() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveEncyclopedia() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.encyclopedia));
  } catch {
    // Ignore storage quota errors
  }
  updateCollectionCount();
}

function updateCollectionCount() {
  const el = $("collection-count");
  if (el) el.textContent = String(Object.keys(state.encyclopedia).length);
}

function loadSeenEventIds() {
  try {
    const raw = localStorage.getItem(SEEN_EVENTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function recordSeenEventIds(newIds) {
  const merged = [...state.seenEventIds];
  for (const id of newIds) {
    const idx = merged.indexOf(id);
    if (idx !== -1) merged.splice(idx, 1);
    merged.push(id);
  }
  state.seenEventIds = merged.slice(-MAX_SEEN_EVENTS);
  try {
    localStorage.setItem(SEEN_EVENTS_KEY, JSON.stringify(state.seenEventIds));
  } catch {
    // Ignore storage quota errors
  }
  updateSeenEventsCount();
}

function updateSeenEventsCount() {
  const el = $("seen-events-count");
  if (el) el.textContent = String(state.seenEventIds.length);
}

function loadSeenWishIds() {
  try {
    const raw = localStorage.getItem(SEEN_WISHES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function recordSeenWishId(wishId) {
  if (!wishId) return;
  const merged = state.seenWishIds.filter((id) => id !== wishId);
  merged.push(wishId);
  state.seenWishIds = merged.slice(-MAX_SEEN_WISHES);
  try {
    localStorage.setItem(SEEN_WISHES_KEY, JSON.stringify(state.seenWishIds));
  } catch {
    // Ignore storage quota errors
  }
}

function speakZh(text) {
  if (!state.speechEnabled || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "zh-TW";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
  }
}

function showScreen(screenId) {
  for (const id of ["screen-start", "screen-story"]) {
    $(id).classList.toggle("hidden", id !== screenId);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function parseIsoList(val) {
  return val
    .split(/[,，\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function clampStat(v) {
  return Math.max(0, Math.min(6, v));
}

function renderStatsHud() {
  for (const key of ["energy", "learning", "mood", "family_help"]) {
    const val = state.stats[key];
    $(`stat-val-${key}`).textContent = String(val);
    const filled = Math.min(5, Math.max(0, Math.round((val / 6) * 5)));
    $(`stat-bar-${key}`).innerHTML = Array.from({ length: 5 }, (_, i) => {
      const cls = i < filled ? `stat-seg filled-${key}` : "stat-seg";
      return `<span class="${cls}"></span>`;
    }).join("");
  }
}

const STEP_LABELS_ZH = {
  early_morning: "清晨",
  morning: "上午",
  noon: "中午",
  afternoon: "下午",
  afternoon_class: "下午上課",
  after_school: "放學後",
  evening: "夜晚",
};

function renderSlotStepper() {
  const slots = state.dayBlueprint?.slots ?? TIME_SLOTS.map((id) => ({ slot_id: id }));
  $("slot-stepper").innerHTML = slots
    .map((bpSlot, idx) => {
      const cls =
        idx < state.currentSlotIdx ? "slot-step done" : idx === state.currentSlotIdx ? "slot-step active" : "slot-step";
      const label = STEP_LABELS_ZH[bpSlot.slot_id] ?? SLOT_LABELS_ZH[bpSlot.slot_id] ?? bpSlot.slot_id;
      return `<button type="button" class="${cls}" data-step-idx="${idx}">${label}</button>`;
    })
    .join("");
  $("slot-stepper").querySelectorAll(".slot-step.done").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = $(`slot-card-${btn.dataset.stepIdx}`);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function buildHeaderTagsHtml(c) {
  const sexZh = c.sex === "male" ? "男孩" : "女孩";
  const resZh = c.residence === "urban" ? "都市" : "鄉村";
  const sc = c.special_circumstances ?? {};
  const hh = c.household?.structure;

  const tags = [
    `<span class="info-tag">🌍 ${c.country.name_zh}（${c.country.iso3}）</span>`,
    `<span class="info-tag">🧒 ${c.age} 歲${sexZh}</span>`,
    `<span class="info-tag">🏡 ${resZh}</span>`,
    `<span class="info-tag">${c.child_outcomes.in_school ? "🎒 有上學" : "🛠️ 未上學"}</span>`,
  ];
  if (hh === "grandparent_or_kinship") tags.push(`<span class="info-tag tag-hh-kinship">👴 隔代／親屬同住</span>`);
  if (hh === "orphan_or_institutional") tags.push(`<span class="info-tag tag-hh-care">🏠 安置家園</span>`);
  if (sc.is_displaced) {
    if (sc.displacement_cause === "cross_border_refugee") {
      tags.push(`<span class="info-tag tag-special-displaced">⛺ 跨國難民</span>`);
    } else if (sc.displacement_cause === "conflict_idp") {
      tags.push(`<span class="info-tag tag-special-displaced">⛺ 戰亂流離</span>`);
    } else if (sc.displacement_cause === "disaster_idp") {
      const hazard = sc.displacement_hazard_zh || "天災";
      tags.push(`<span class="info-tag tag-special-displaced">🌊 天災流離（${escapeHtml(hazard)}）</span>`);
    } else {
      tags.push(`<span class="info-tag tag-special-displaced">⛺ 難民／流離失所</span>`);
    }
  }
  if (sc.early_marriage_pressure) tags.push(`<span class="info-tag tag-special-marriage">💍 面臨早婚壓力</span>`);
  if (sc.is_orphan) tags.push(`<span class="info-tag tag-special-orphan">🕊️ 失親／孤兒</span>`);
  if (sc.in_detention) tags.push(`<span class="info-tag tag-special-detention">🏛️ 兒少司法安置</span>`);
  return tags.join("");
}

function buildFlagsSummaryPills(bp) {
  const f = bp.flags;
  const p = bp.params;
  const pills = [
    `作息：${SCHEDULE_LABELS_ZH[f.day_schedule] ?? f.day_schedule}`,
    `天氣：${WEATHER_LABELS_ZH[f.weather_today] ?? f.weather_today}`,
    `照顧者：${p.caregiver}`,
    `非同住父母：${f.away_parents_status === "none" ? "無" : f.away_parents_status}`,
    `手足：${f.has_siblings ? `有（${p.sibling}）` : "無"}`,
    `飲水：${f.has_safe_water ? "有" : "無"}`,
    `電力：${f.has_electricity ? "有" : "無"}`,
    `網路：${f.has_internet ? "有" : "無"}`,
  ];
  return pills.map((text) => `<span class="flag-pill">${escapeHtml(text)}</span>`).join("");
}

function startNewCharacter() {
  const includeCountries = parseIsoList($("input-include-countries").value);
  const excludeCountries = parseIsoList($("input-exclude-countries").value);
  const seedVal = $("input-seed").value.trim();
  const forceHouseholdType = $("select-force-household")?.value || "";
  const forceSpecial = $("select-force-special")?.value || "";
  const forceOutcome = $("select-force-outcome")?.value || "";
  const forcePppTier = $("opt-ppp-tier")?.value || "";

  const options = {
    age: state.selectedAge,
    ...(includeCountries.length ? { includeCountries } : {}),
    ...(excludeCountries.length ? { excludeCountries } : {}),
    ...(seedVal ? { seed: seedVal } : {}),
    ...(forceHouseholdType ? { forceHouseholdType } : {}),
    ...(forceSpecial ? { forceSpecial } : {}),
    ...(forceOutcome ? { forceOutcome } : {}),
    ...(forcePppTier ? { forcePppTier } : {}),
  };

  const errorBanner = $("draw-error-banner");
  if (errorBanner) {
    errorBanner.classList.add("hidden");
    errorBanner.textContent = "";
  }

  let character;
  try {
    character = drawCharacter(state.worldData, options);
  } catch (err) {
    showScreen("screen-start");
    if (errorBanner) {
      errorBanner.textContent = `⚠️ ${err?.message || "無法抽出符合條件的角色，請調整測試調校選項後再試一次。"}`;
      errorBanner.classList.remove("hidden");
    }
    return;
  }

  const rng = createRng(seedVal ? `${seedVal}-events` : undefined);
  const useSeedDeterminism = Boolean(seedVal);
  state.character = character;
  state.lifeContext = buildLifeContext(character);
  if (!character.child_outcomes?.in_school && state.lifeContext?.study_tool_zh) {
    state.lifeContext.study_tool_zh = state.lifeContext.study_tool_zh.replaceAll("紙本課本", "故事書或練習本");
  }
  state.dayBlueprint = createDayBlueprint(character, rng);
  state.dayWorldState = state.dayBlueprint.worldState;
  state.story = generateCharacterStory(character, state.lifeContext, {
    rng,
    seenWishIds: useSeedDeterminism ? [] : state.seenWishIds,
    dayBlueprint: state.dayBlueprint,
  });
  state.dailyEvents = matchDailyEvents(character, state.eventsData, rng, {
    seenEventIds: useSeedDeterminism ? [] : state.seenEventIds,
    dayBlueprint: state.dayBlueprint,
  });
  if (!useSeedDeterminism) {
    recordSeenWishId(state.story.wish.id);
    recordSeenEventIds(state.dailyEvents.map((e) => e.id));
  }

  state.currentSlotIdx = 0;
  state.stats = { energy: 3, learning: 3, mood: 3, family_help: 3 };
  state.allocation = { help: 0, study: 0, play: 0 };
  state.wishProgress = { fulfilled: false, fulfilledSlotLabel: null, fulfilledHowZh: null };
  state.todayUnlocked = [];

  $("hud-char-badges").innerHTML = buildHeaderTagsHtml(character);
  $("story-feed").innerHTML = "";
  renderStatsHud();
  renderSlotStepper();

  appendIntroCard();
  showScreen("screen-story");
}

function setActiveFeedCard(activeCard) {
  document.querySelectorAll("#story-feed > .card").forEach((c) => {
    const badge = c.querySelector(".card-status-badge");
    if (c === activeCard) {
      c.classList.add("card-active");
      c.classList.remove("card-completed");
      if (badge) {
        badge.className = "now-badge card-status-badge";
        badge.textContent = "▶ 現在這裡";
      }
    } else {
      c.classList.remove("card-active");
      c.classList.add("card-completed");
      if (badge) {
        badge.className = "done-badge card-status-badge";
        badge.textContent = "✓ 已完成";
      }
    }
  });
}

function appendIntroCard() {
  const c = state.character;
  const sexZh = c.sex === "male" ? "男孩" : "女孩";
  const card = document.createElement("section");
  card.className = "card story-intro-card card-active";
  card.innerHTML = `
    <div class="now-badge card-status-badge">▶ 現在這裡</div>
    <h2 class="section-title">你好！我是來自${escapeHtml(c.country.name_zh)}的 ${c.age} 歲${sexZh}</h2>
    <div class="story-paragraphs">
      ${state.story.paragraphs
        .map(
          (p) => `
        <div class="story-para">
          <div class="story-para-label">${escapeHtml(p.label_zh)}</div>
          <p>${escapeHtml(p.text_zh)}</p>
        </div>`
        )
        .join("")}
    </div>
    <div id="intro-wish-box" class="wish-box">
      <div class="wish-badge">🌟 今天的小願望</div>
      <h3 class="wish-title">${escapeHtml(state.story.wish.title_zh)}</h3>
      <p class="wish-hint">${escapeHtml(state.story.wish.action_hint_zh || `💡 提示：${state.story.wish.target_hint_zh}`)}</p>
    </div>
    <div class="flags-summary-pills">${buildFlagsSummaryPills(state.dayBlueprint)}</div>
    <details class="stats-accordion">
      <summary>📊 查看真實統計資料卡（測試者／家長與教師參考）</summary>
      <pre class="raw-card-pre">${escapeHtml(formatCharacterCardZh(c))}</pre>
    </details>
    <div class="cta-row intro-cta">
      <button type="button" class="primary-btn btn-start-day">☀️ 開始今天的一天</button>
      <button type="button" class="secondary-btn btn-redraw">🔄 換一位同齡朋友</button>
    </div>
  `;

  card.querySelector(".btn-start-day").addEventListener("click", () => {
    card.querySelector(".intro-cta").innerHTML = `<span class="delta-pill">✓ 已開始今天的故事</span>`;
    appendSlotCard(0);
  });
  card.querySelector(".btn-redraw").addEventListener("click", startNewCharacter);

  $("story-feed").appendChild(card);
  speakZh(state.story.paragraphs.map((p) => p.text_zh).join(" "));
}

function renderNarrationWithGlossary(narration, glossary = []) {
  let html = escapeHtml(narration);
  for (let i = 0; i < glossary.length; i++) {
    const term = escapeHtml(glossary[i].term);
    if (term && html.includes(term)) {
      html = html.replace(
        term,
        `<button type="button" class="glossary-term" data-gidx="${i}">${term}</button>`
      );
    }
  }
  return html;
}

function appendSlotCard(slotIdx) {
  state.currentSlotIdx = slotIdx;
  renderSlotStepper();

  const bpSlot = state.dayBlueprint.slots[slotIdx];
  const slot = bpSlot.slot_id;
  const rawEvent = state.dailyEvents[slotIdx];
  const event = resolveEventTemplate(rawEvent, state.lifeContext);

  const earlierEvents = state.dailyEvents.slice(0, slotIdx);
  const noSchoolToday = earlierEvents.some(
    (e) =>
      e.sets_day_flags?.includes("no_school_today") ||
      /不用上學|放假|沒有課/.test(`${e.title_zh ?? ""}${e.narration_zh ?? ""}`)
  );
  const lifeBeat = getLifeBeatForSlot(state.character, slot, state.lifeContext, {
    noSchoolToday,
    dayWorldState: state.dayWorldState,
    dayBlueprint: state.dayBlueprint,
    slotEvent: rawEvent,
    blueprintSlot: bpSlot,
  });
  const items = getExplorablesForSlot(state.character, slot, state.vdsData, state.dayWorldState);

  const card = document.createElement("section");
  card.id = `slot-card-${slotIdx}`;
  card.className = "card slot-card card-active";

  // 1. Banner + Life Beat + Explorables
  card.innerHTML = `
    <div class="now-badge card-status-badge">▶ 現在這裡</div>
    <div class="scene-banner scene-${slot}">
      <span>${escapeHtml(bpSlot.time_window.label_zh)}</span>
      <span>📍 ${escapeHtml(state.character.country.name_zh)} · ${state.character.residence === "urban" ? "都市" : "鄉村"}</span>
    </div>
    <div class="life-beat-card" style="border-radius:14px;margin-bottom:14px;">
      <div class="beat-label">${lifeBeat.icon} ${escapeHtml(lifeBeat.title_zh)}</div>
      <p class="life-beat-text">${escapeHtml(lifeBeat.text_zh)}</p>
    </div>
    <div class="beat-label">👀 看看周圍（點擊閃亮圖卡收集進圖鑑）</div>
    <div class="explorables-grid">
      ${items
        .map((item, idx) => {
          const isCollected = Boolean(state.encyclopedia[item.id]);
          return `
            <button type="button" class="explorable-btn ${isCollected ? "collected" : "uncollected"}" data-idx="${idx}">
              <span class="explorable-icon" aria-hidden="true">${item.icon}</span>
              <div>
                <div class="explorable-cat">${escapeHtml(item.category)} ${isCollected ? "✓ 已收集" : "✨ 點擊探索"}</div>
                <div class="explorable-name">${escapeHtml(item.name_zh)}</div>
              </div>
            </button>
          `;
        })
        .join("")}
    </div>
    <div class="explorable-detail hidden"></div>
    <div class="slot-dynamic-body"></div>
  `;

  const detailBox = card.querySelector(".explorable-detail");
  card.querySelectorAll(".explorable-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = items[Number(btn.dataset.idx)];
      btn.classList.remove("uncollected");
      btn.classList.add("collected");
      btn.querySelector(".explorable-cat").textContent = `${item.category} ✓ 已收集`;
      if (!state.encyclopedia[item.id]) {
        state.encyclopedia[item.id] = {
          id: item.id,
          icon: item.icon,
          category: item.category,
          name_zh: item.name_zh,
          encyclopedia_zh: item.encyclopedia_zh,
          country_zh: state.character.country.name_zh,
        };
        saveEncyclopedia();
      }
      if (!state.todayUnlocked.some((u) => u.id === item.id)) {
        state.todayUnlocked.push(item);
      }
      detailBox.innerHTML = `
        <p><strong>${item.icon} ${escapeHtml(item.name_zh)}</strong></p>
        <p>${escapeHtml(item.sensory_zh)}</p>
        <p class="cmp-note">📖 小百科：${escapeHtml(item.encyclopedia_zh)}</p>
      `;
      detailBox.classList.remove("hidden");
      speakZh(`${item.name_zh}。${item.sensory_zh}`);
    });
  });

  const bodyEl = card.querySelector(".slot-dynamic-body");
  const planner = bpSlot.planner;
  const isDinnerEvent = rawEvent?.slot_role === "dinner" || Boolean(rawEvent?.is_dinner_event);
  const hasDinnerCheckin = Boolean(bpSlot.dinner_checkin?.enabled) && !isDinnerEvent;

  const tryFulfillPlannerWish = (containerEl, slotLabel, howZh) => {
    if (state.wishProgress.fulfilled) return;
    state.wishProgress = {
      fulfilled: true,
      fulfilledSlotLabel: slotLabel,
      fulfilledHowZh: howZh,
    };
    const topWish = $("intro-wish-box");
    if (topWish) {
      topWish.classList.add("wish-fulfilled");
      const badge = topWish.querySelector(".wish-badge");
      if (badge) badge.textContent = "✅ 願望已實現！";
    }
    const callout = document.createElement("div");
    callout.className = "wish-box wish-fulfilled";
    callout.style.marginTop = "12px";
    callout.innerHTML = `<div class="wish-badge">✅ 願望已實現！</div><p style="margin:4px 0 0;">你在「${escapeHtml(slotLabel)}」${escapeHtml(howZh)}，實現了今天的願望！</p>`;
    containerEl.appendChild(callout);
  };

  const advanceToNextSlot = () => {
    if (slotIdx < state.dayBlueprint.slots.length - 1) {
      appendSlotCard(slotIdx + 1);
    } else {
      state.currentSlotIdx = state.dayBlueprint.slots.length;
      renderSlotStepper();
      appendSummaryCard();
    }
  };

  const renderEventBlock = (promptHeader, onEventDone) => {
    const evDiv = document.createElement("div");
    evDiv.className = "feed-subblock interactive-spotlight";
    const glossary = event.glossary ?? [];
    evDiv.innerHTML = `
      <div class="guide-label">👇 請做出選擇</div>
      <div class="beat-label">${escapeHtml(promptHeader)}</div>
      <h3 class="event-title">${escapeHtml(event.title_zh)}</h3>
      <p class="event-narration">${renderNarrationWithGlossary(event.narration_zh, glossary)}</p>
      <div class="glossary-box hidden"></div>
      <div class="choices-wrap">
        <div class="choices-list">
          ${event.choices
            .map((ch, idx) => {
              const note = getDataGatedChoiceNote(ch, state.character, state.lifeContext);
              return `
                <button type="button" class="choice-btn" data-cidx="${idx}">
                  <div>👉 ${escapeHtml(ch.label_zh)}</div>
                  ${note ? `<small class="choice-note">${escapeHtml(note)}</small>` : ""}
                </button>
              `;
            })
            .join("")}
        </div>
        <div class="outcome-panel hidden">
          <p class="outcome-text"></p>
          <div class="delta-row"></div>
          <div class="cta-row">
            <button type="button" class="primary-btn btn-slot-continue"></button>
          </div>
        </div>
      </div>
    `;

    const gBox = evDiv.querySelector(".glossary-box");
    evDiv.querySelectorAll(".glossary-term").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = glossary[Number(btn.dataset.gidx)];
        if (!g) return;
        gBox.innerHTML = `<strong>💡 ${escapeHtml(g.term)}：</strong>${escapeHtml(g.explanation_zh)}`;
        gBox.classList.remove("hidden");
      });
    });

    const choicesList = evDiv.querySelector(".choices-list");
    const outcomePanel = evDiv.querySelector(".outcome-panel");
    const contBtn = evDiv.querySelector(".btn-slot-continue");

    choicesList.querySelectorAll(".choice-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = event.choices[Number(btn.dataset.cidx)];
        const deltaBadges = [];
        for (const [k, delta] of Object.entries(ch.state_effects ?? {})) {
          if (k in state.stats && delta !== 0) {
            const oldVal = state.stats[k];
            const newVal = clampStat(oldVal + delta);
            state.stats[k] = newVal;
            const actual = newVal - oldVal;
            if (actual !== 0) {
              deltaBadges.push(`<span class="delta-pill">${STAT_LABELS[k] ?? k} ${actual > 0 ? `+${actual}` : actual}</span>`);
            }
          }
        }
        renderStatsHud();
        choicesList.querySelectorAll(".choice-btn").forEach((b) => {
          b.disabled = true;
        });
        btn.classList.add("choice-picked");
        btn.insertAdjacentHTML("beforeend", ` <span class="delta-pill" style="margin-left:6px;">✓ 你的選擇</span>`);
        evDiv.classList.add("answered");
        const guide = evDiv.querySelector(".guide-label");
        if (guide) guide.textContent = "✓ 已選擇";
        outcomePanel.querySelector(".outcome-text").textContent = ch.outcome_zh;
        outcomePanel.querySelector(".delta-row").innerHTML = deltaBadges.join("");
        onEventDone(contBtn, outcomePanel);
        outcomePanel.classList.remove("hidden");
        speakZh(ch.outcome_zh);
      });
    });

    bodyEl.appendChild(evDiv);
    evDiv.scrollIntoView({ behavior: "smooth", block: "nearest" });
    speakZh(`${event.title_zh}。${event.narration_zh}`);
  };

  const renderPlannerBlock = (onPlannerDone) => {
    const pDiv = document.createElement("div");
    pDiv.className = "feed-subblock interactive-spotlight";
    const totalH = planner.hours ?? planner.total_hours ?? 2;
    const locked = Math.min(totalH, planner.locked_hours ?? 0);
    const isCenter = planner.mode === "center_2h";
    const hourSlots = Array.from({ length: totalH }, (_, idx) => (idx < locked ? "locked" : null));

    pDiv.innerHTML = `
      <div class="guide-label">👇 點選活動填滿時間</div>
      <div class="beat-label">⏳ ${escapeHtml(planner.label_zh ?? planner.title_zh)}</div>
      <p class="alloc-desc">${
        isCenter
          ? "點選下方中心活動按鈕，安排這 <strong>2 堂活動</strong>（點擊格子可取消）："
          : `點選下方活動按鈕，把這 <strong>${totalH} 個小時</strong>填滿（也可以點擊自由時段取消）：`
      }</p>
      ${
        !isCenter && locked > 0 && state.lifeContext.locked_reason_zh
          ? `<p class="alloc-lock-reason">🔒 ${escapeHtml(state.lifeContext.locked_reason_zh)}</p>`
          : ""
      }
      <div class="hour-blocks">
        ${hourSlots
          .map(
            (_, idx) => `
          <button type="button" class="hour-slot empty" data-hidx="${idx}">
            <span class="hour-num">${isCenter ? `第 ${idx + 1} 堂` : `第 ${idx + 1} 小時`}</span>
            <span class="hour-val">點擊下方活動</span>
          </button>
        `
          )
          .join("")}
      </div>
      <div class="alloc-activity-btns">
        ${
          isCenter
            ? `
          <button type="button" class="act-pill act-study" data-act="read"><div>📖 閱讀室</div><small class="act-sub">安靜看書與筆記</small></button>
          <button type="button" class="act-pill act-help" data-act="craft"><div>🎨 手作學習</div><small class="act-sub">實作技能練習</small></button>
          <button type="button" class="act-pill act-play" data-act="yard"><div>☀️ 廣場放風</div><small class="act-sub">伸展透氣休息</small></button>
        `
            : `
          <button type="button" class="act-pill act-help" data-act="help"><div>🧹 幫家裡</div><small class="act-sub">分擔家務或工作</small></button>
          <button type="button" class="act-pill act-study" data-act="study"><div>📖 學習・練習</div><small class="act-sub">${escapeHtml(state.lifeContext.study_tool_zh)}</small></button>
          <button type="button" class="act-pill act-play" data-act="play"><div>⚽ 休息・玩耍</div><small class="act-sub">${escapeHtml(state.lifeContext.play_spot_zh)}</small></button>
        `
        }
      </div>
      <div class="cta-row">
        <button type="button" class="primary-btn btn-confirm-alloc" disabled>✅ 確認這段時間的安排</button>
        <button type="button" class="secondary-btn btn-reset-alloc">🔄 重選</button>
      </div>
      <div class="outcome-panel hidden planner-feedback" style="margin-top:12px;">
        <p class="outcome-text"></p>
        <div class="delta-row"></div>
        <p class="wish-progress-hint"></p>
        <div class="cta-row">
          <button type="button" class="primary-btn btn-planner-continue"></button>
        </div>
      </div>
    `;

    const confirmBtn = pDiv.querySelector(".btn-confirm-alloc");
    const lockedLabel = state.lifeContext?.locked_label_zh || "必須幫家裡";
    let counts = { help: 0, study: 0, play: 0, read: 0, craft: 0, yard: 0 };

    const syncBlocks = () => {
      counts = { help: 0, study: 0, play: 0, read: 0, craft: 0, yard: 0 };
      pDiv.querySelectorAll(".hour-slot").forEach((el, idx) => {
        const act = hourSlots[idx];
        el.className = "hour-slot";
        const valSpan = el.querySelector(".hour-val");
        if (idx < locked || act === "locked") {
          counts.help += 1;
          el.classList.add("locked");
          el.disabled = true;
          valSpan.textContent = `🔒 ${lockedLabel}`;
        } else {
          el.disabled = false;
          if (act && HOUR_ACTIVITY_META[act]) {
            counts[act] += 1;
            el.classList.add(HOUR_ACTIVITY_META[act].cls);
            valSpan.textContent = `${HOUR_ACTIVITY_META[act].label_zh} ✕`;
          } else {
            el.classList.add("empty");
            valSpan.textContent = "點擊下方活動";
          }
        }
      });
      confirmBtn.disabled = hourSlots.filter(Boolean).length !== totalH;
    };
    syncBlocks();

    pDiv.querySelectorAll(".act-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const emptyIdx = hourSlots.indexOf(null);
        if (emptyIdx === -1) return;
        hourSlots[emptyIdx] = btn.dataset.act;
        syncBlocks();
      });
    });

    pDiv.querySelectorAll(".hour-slot").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.hidx);
        if (idx < locked) return;
        if (hourSlots[idx] !== null) {
          hourSlots[idx] = null;
          syncBlocks();
        }
      });
    });

    pDiv.querySelector(".btn-reset-alloc").addEventListener("click", () => {
      for (let i = locked; i < totalH; i++) hourSlots[i] = null;
      syncBlocks();
    });

    confirmBtn.addEventListener("click", () => {
      state.allocation = { ...counts };
      const deltas = isCenter
        ? {
            learning: counts.read >= 1 ? 1 : 0,
            family_help: counts.craft >= 1 ? 1 : 0,
            mood: counts.yard >= 1 ? 1 : 0,
          }
        : {
            energy: counts.play >= 2 ? 1 : counts.help >= 2 ? -1 : 0,
            learning: counts.study >= 2 ? 2 : counts.study === 1 ? 1 : 0,
            family_help: counts.help >= 2 ? 2 : counts.help === 1 ? 1 : 0,
            mood: counts.play >= 1 ? 1 : counts.help >= 3 ? -1 : 0,
          };
      const deltaBadges = [];
      for (const [k, delta] of Object.entries(deltas)) {
        if (delta !== 0) {
          const oldVal = state.stats[k];
          const newVal = clampStat(oldVal + delta);
          state.stats[k] = newVal;
          const actual = newVal - oldVal;
          if (actual !== 0) {
            deltaBadges.push(`<span class="delta-pill">${STAT_LABELS[k] ?? k} ${actual > 0 ? `+${actual}` : actual}</span>`);
          }
        }
      }
      if (deltaBadges.length === 0) deltaBadges.push(`<span class="delta-pill">✨ 狀態維持穩定</span>`);
      renderStatsHud();

      const reflection = buildAfternoonReflection(counts, state.character, state.lifeContext, planner);
      const fb = pDiv.querySelector(".planner-feedback");
      fb.querySelector(".outcome-text").textContent = reflection;
      fb.querySelector(".delta-row").innerHTML = deltaBadges.join("");
      const wish = state.story.wish;
      fb.querySelector(".wish-progress-hint").textContent = wish.evaluate(state.stats, counts)
        ? `🌟 太棒了！這樣的安排已經讓「${wish.title_zh}」很有希望實現囉！`
        : `🌟 小願望進度提示（${wish.title_zh}）：${wish.target_hint_zh}`;

      pDiv.querySelector(".alloc-activity-btns").classList.add("hidden");
      confirmBtn.parentElement.classList.add("hidden");
      if (wish.fulfill_mode === "planner") {
        const req = wish.required_activity;
        const plannerMatched =
          (req === "study" && ((counts.study ?? 0) >= 1 || (counts.read ?? 0) >= 1)) ||
          (req === "play" && ((counts.play ?? 0) >= 1 || (counts.yard ?? 0) >= 1)) ||
          (req === "rest" && ((counts.play ?? 0) >= 1 || (counts.yard ?? 0) >= 1)) ||
          (req === "chores" && ((counts.help ?? 0) >= 1 || (counts.craft ?? 0) >= 1));
        if (plannerMatched) {
          const pickedLabel =
            req === "study" ? "學習" : req === "play" || req === "rest" ? "休息・玩耍" : "幫家裡";
          tryFulfillPlannerWish(fb, bpSlot.time_window.label_zh, `在時間安排中保留了「${pickedLabel}」時間`);
        }
      }
      const nextBtn = fb.querySelector(".btn-planner-continue");
      onPlannerDone(nextBtn, fb);
      pDiv.classList.add("answered");
      const pGuide = pDiv.querySelector(".guide-label");
      if (pGuide) pGuide.textContent = "✓ 已完成時間安排";
      fb.classList.remove("hidden");
      speakZh(reflection);
    });

    bodyEl.appendChild(pDiv);
    pDiv.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const renderDinnerBlock = (onDinnerDone) => {
    const dinner = getDinnerCheckin(state.character, state.lifeContext, state.dayWorldState);
    const dDiv = document.createElement("div");
    dDiv.className = "feed-subblock";
    dDiv.innerHTML = `
      <div class="beat-label">${dinner.icon} ${escapeHtml(dinner.title_zh)}</div>
      <p class="outcome-text">${escapeHtml(dinner.prompt_zh)}</p>
      <div class="choices-list" style="margin-top:10px;">
        ${dinner.choices.map((ch, idx) => `<button type="button" class="choice-btn" data-didx="${idx}">👉 ${escapeHtml(ch.label_zh)}</button>`).join("")}
      </div>
      <div class="outcome-panel hidden" style="margin-top:10px;">
        <p class="outcome-text"></p>
        <div class="delta-row"></div>
        <div class="cta-row"><button type="button" class="primary-btn btn-dinner-continue">💬 看看睡前發生了什麼事 →</button></div>
      </div>
    `;
    const cList = dDiv.querySelector(".choices-list");
    const rBox = dDiv.querySelector(".outcome-panel");
    cList.querySelectorAll(".choice-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = dinner.choices[Number(btn.dataset.didx)];
        const deltaBadges = [];
        for (const [k, delta] of Object.entries(ch.effects ?? {})) {
          if (k in state.stats && delta !== 0) {
            const oldVal = state.stats[k];
            const newVal = clampStat(oldVal + delta);
            state.stats[k] = newVal;
            const actual = newVal - oldVal;
            if (actual !== 0) deltaBadges.push(`<span class="delta-pill">${STAT_LABELS[k] ?? k} ${actual > 0 ? `+${actual}` : actual}</span>`);
          }
        }
        if (deltaBadges.length === 0) deltaBadges.push(`<span class="delta-pill">✨ 狀態維持穩定</span>`);
        renderStatsHud();
        cList.classList.add("hidden");
        rBox.querySelector(".outcome-text").textContent = ch.reply_zh;
        rBox.querySelector(".delta-row").innerHTML = deltaBadges.join("");
        onDinnerDone(rBox.querySelector(".btn-dinner-continue"));
        rBox.classList.remove("hidden");
        speakZh(ch.reply_zh);
      });
    });
    bodyEl.appendChild(dDiv);
  };

  const totalSlots = state.dayBlueprint.slots.length;
  // Orchestrate Blueprint order inside this slot card
  if (planner && planner.order === "before_event") {
    renderPlannerBlock((nextBtn) => {
      nextBtn.textContent = "💬 看看接下來發生了什麼事 →";
      nextBtn.addEventListener("click", () => {
        nextBtn.classList.add("hidden");
        renderEventBlock(bpSlot.event_prompt_zh, (contBtn) => {
          contBtn.textContent = slotIdx < totalSlots - 1 ? "前往下一個時段 →" : "🌙 看看今天的結局";
          contBtn.addEventListener("click", () => {
            contBtn.classList.add("hidden");
            advanceToNextSlot();
          });
        });
      });
    });
  } else if (planner && planner.order === "after_event") {
    renderEventBlock(bpSlot.event_prompt_zh, (contBtn) => {
      contBtn.textContent = `⏳ ${planner.label_zh ?? planner.title_zh} →`;
      contBtn.addEventListener("click", () => {
        contBtn.classList.add("hidden");
        renderPlannerBlock((nextBtn) => {
          nextBtn.textContent = "🌙 進入夜晚 →";
          nextBtn.addEventListener("click", () => {
            nextBtn.classList.add("hidden");
            advanceToNextSlot();
          });
        });
      });
    });
  } else if (slot === "evening" && hasDinnerCheckin) {
    renderDinnerBlock((dinBtn) => {
      dinBtn.addEventListener("click", () => {
        dinBtn.classList.add("hidden");
        renderEventBlock(bpSlot.event_prompt_zh, (contBtn) => {
          contBtn.textContent = "🌙 看看今天的結局";
          contBtn.addEventListener("click", () => {
            contBtn.classList.add("hidden");
            advanceToNextSlot();
          });
        });
      });
    });
  } else {
    const header = isDinnerEvent
      ? bpSlot.dinner_event_prompt_zh ?? "💬 傍晚晚餐時發生了什麼事？"
      : bpSlot.event_prompt_zh;
    renderEventBlock(header, (contBtn) => {
      contBtn.textContent = slotIdx < totalSlots - 1 ? "前往下一個時段 →" : "🌙 看看今天的結局";
      contBtn.addEventListener("click", () => {
        contBtn.classList.add("hidden");
        advanceToNextSlot();
      });
    });
  }

  $("story-feed").appendChild(card);
  setActiveFeedCard(card);
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function appendSummaryCard() {
  const wish = state.story.wish;
  let achieved = false;
  let howNote = "";
  if (wish.fulfill_mode === "planner") {
    achieved = Boolean(state.wishProgress?.fulfilled);
    if (achieved && state.wishProgress.fulfilledSlotLabel) {
      howNote = `達成經過：你在「${state.wishProgress.fulfilledSlotLabel}」${state.wishProgress.fulfilledHowZh}，順利達成了這個小願望！`;
    }
  } else {
    const statKey = wish.target_stat ?? "mood";
    const threshold = wish.threshold ?? 4;
    const val = state.stats[statKey] ?? 0;
    achieved = val >= threshold;
    if (achieved) {
      howNote = `達成經過：今天一整天的選擇讓你的「${STAT_LABELS[statKey] ?? statKey}」達到 ${val}/6，順利達成了這個小願望！`;
    }
  }
  const comparisons = computeRealWorldComparisons(state.character, state.worldData);

  const card = document.createElement("section");
  card.className = "card summary-card card-active";
  card.innerHTML = `
    <div class="now-badge card-status-badge">▶ 今日回顧</div>
    <h2 class="section-title">${
      achieved ? `🎉 今天的小願望實現了：「${escapeHtml(wish.title_zh)}」` : `🌙 充實的一天結束了：「${escapeHtml(wish.title_zh)}」`
    }</h2>
    <div class="wish-box">
      <div class="wish-badge">${achieved ? "✨ 願望達成" : "🌱 持續累積的種子"}</div>
      <p style="margin:6px 0 0;">${escapeHtml(achieved ? wish.success_zh : wish.partial_zh)}</p>
      ${howNote ? `<p class="wish-hint" style="margin-top:8px;"><strong>${escapeHtml(howNote)}</strong></p>` : ""}
    </div>
    <h3 class="sub-heading">🌍 真實世界數據對照卡（來自 World Children v2.0）</h3>
    <div class="comparison-grid">
      ${comparisons
        .map(
          (cmp) => `
        <div class="cmp-card">
          <div><strong>${cmp.icon} ${escapeHtml(cmp.title_zh)}</strong></div>
          <div class="cmp-nums">
            <span>${escapeHtml(cmp.country_label_zh)}：<strong>${escapeHtml(cmp.country_value)}</strong></span>
            <span>全球平均：<strong>${escapeHtml(cmp.global_value)}</strong></span>
          </div>
          <p class="cmp-note">${escapeHtml(cmp.note_zh)}</p>
        </div>`
        )
        .join("")}
    </div>
    <h3 class="sub-heading">📖 今天新收集到的「世界生活圖鑑」物件</h3>
    <div class="unlocked-chips">
      ${
        state.todayUnlocked.length > 0
          ? state.todayUnlocked.map((u) => `<span class="unlocked-chip">${u.icon} ${escapeHtml(u.name_zh)}</span>`).join("")
          : `<span class="cmp-note">今天沒有點擊探索物件，下次可以點點看閃亮的圖卡喔！</span>`
      }
    </div>
    <h3 class="sub-heading">💌 送給這位同齡朋友一張祝福卡</h3>
    <p class="blessing-note">（安全隱私設計：不需輸入任何個人資料，點選一張祝福圖卡送給他／她吧！）</p>
    <div class="blessing-grid">
      ${BLESSING_CARDS.map(
        (b) => `
        <button type="button" class="blessing-btn" data-bid="${b.id}">
          <div style="font-size:1.5rem;">${b.icon}</div>
          <div>${escapeHtml(b.label_zh)}</div>
        </button>`
      ).join("")}
    </div>
    <div class="blessing-sent hidden"></div>
    <div class="cta-row">
      <button type="button" class="primary-btn btn-play-again">✨ 再遇見下一位孩子</button>
    </div>
  `;

  const sentMsg = card.querySelector(".blessing-sent");
  card.querySelectorAll(".blessing-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      card.querySelectorAll(".blessing-btn").forEach((x) => x.classList.remove("selected"));
      btn.classList.add("selected");
      const bCard = BLESSING_CARDS.find((b) => b.id === btn.dataset.bid);
      sentMsg.textContent = `💌 已送出祝福給${state.character.country.name_zh}的 ${state.character.age} 歲朋友：「${bCard.label_zh}」`;
      sentMsg.classList.remove("hidden");
    });
  });

  card.querySelector(".btn-play-again").addEventListener("click", () => {
    $("story-feed").innerHTML = "";
    showScreen("screen-start");
  });

  $("story-feed").appendChild(card);
  setActiveFeedCard(card);
  card.scrollIntoView({ behavior: "smooth", block: "start" });
  speakZh(achieved ? wish.success_zh : wish.partial_zh);
}

function renderEncyclopediaModal() {
  const items = Object.values(state.encyclopedia);
  const listEl = $("encyclopedia-list");
  if (items.length === 0) {
    listEl.innerHTML = `<p class="cmp-note">目前還沒收集到任何物件，開始遊戲後點擊閃亮圖卡就能收集囉！</p>`;
    return;
  }
  listEl.innerHTML = items
    .map(
      (item) => `
      <div class="enc-item">
        <div><strong>${item.icon} ${escapeHtml(item.name_zh)}</strong> · <small>${escapeHtml(item.category)}（遇見於 ${escapeHtml(item.country_zh)}）</small></div>
        <div class="cmp-note" style="margin-top:4px;">${escapeHtml(item.encyclopedia_zh)}</div>
      </div>`
    )
    .join("");
}

function wireEvents() {
  $("age-selector").querySelectorAll(".age-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("age-selector").querySelectorAll(".age-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.selectedAge = Number(btn.dataset.age);
    });
  });

  document.querySelectorAll(".chip-btn[data-iso]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("input-include-countries").value = btn.dataset.iso;
    });
  });

  $("btn-speech-toggle").addEventListener("click", () => {
    state.speechEnabled = !state.speechEnabled;
    const btn = $("btn-speech-toggle");
    btn.setAttribute("aria-pressed", String(state.speechEnabled));
    btn.innerHTML = state.speechEnabled
      ? `<span aria-hidden="true">🔊</span> 語音朗讀：開`
      : `<span aria-hidden="true">🔇</span> 語音朗讀：關`;
    if (!state.speechEnabled && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  });

  $("btn-draw-character").addEventListener("click", startNewCharacter);
  $("btn-hud-redraw")?.addEventListener("click", startNewCharacter);

  $("btn-reset-seen-events").addEventListener("click", () => {
    state.seenEventIds = [];
    state.seenWishIds = [];
    try {
      localStorage.removeItem(SEEN_EVENTS_KEY);
      localStorage.removeItem(SEEN_WISHES_KEY);
    } catch {
      // Ignore storage errors
    }
    updateSeenEventsCount();
  });

  $("select-force-special")?.addEventListener("change", (e) => {
    if (e.target.value === "early_marriage_pressure") {
      state.selectedAge = 12;
      $("age-selector").querySelectorAll(".age-pill").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.age) === 12);
      });
    }
  });

  const dialog = $("modal-encyclopedia");
  $("btn-encyclopedia").addEventListener("click", () => {
    renderEncyclopediaModal();
    dialog.showModal();
  });
  $("btn-close-encyclopedia").addEventListener("click", () => dialog.close());
  $("btn-clear-encyclopedia").addEventListener("click", () => {
    state.encyclopedia = {};
    saveEncyclopedia();
    renderEncyclopediaModal();
  });
}

async function init() {
  updateCollectionCount();
  updateSeenEventsCount();
  wireEvents();
  try {
    const [worldRes, eventsRes, vdsRes] = await Promise.all([
      fetch(new URL("../data/merged/world_children_v2.0.json", import.meta.url)),
      fetch(new URL("../data/raw/events_qualitative.json", import.meta.url)),
      fetch(new URL("../data/raw/visual_dollar_street.json", import.meta.url)),
    ]);
    if (!worldRes.ok || !eventsRes.ok || !vdsRes.ok) {
      throw new Error("資料檔案載入失敗，請確認使用 node prototype/serve.mjs 啟動伺服器。");
    }
    state.worldData = await worldRes.json();
    state.eventsData = await eventsRes.json();
    state.vdsData = await vdsRes.json();

    $("loading-banner").classList.add("hidden");
    showScreen("screen-start");
  } catch (err) {
    $("loading-banner").innerHTML = `<p style="color:#a9553b;font-weight:700;">載入錯誤：${err.message}</p>`;
  }
}

init();
