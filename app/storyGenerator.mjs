/**
 * storyGenerator.mjs
 * Generates a warm, 4-paragraph first-person storybook introduction (40–60 chars/paragraph),
 * a tailored "Today's Little Wish" (今天的小願望), and 3 real-world comparison cards
 * computed directly from world_children_v2.0.json.
 */

import { ensureLifeContext } from "./lifeMoments.mjs";

const CLIMATE_SCENERY_ZH = {
  tropical_wet: {
    urban: "窗外常有陣陣暖雨，街角棕櫚樹葉被洗得發亮",
    rural: "屋旁香蕉葉與椰子樹影搖曳，空氣帶著潮濕泥土香",
  },
  tropical_dry: {
    urban: "陽光灑在暖色牆面與攤販布棚，風裡帶著淡淡塵土",
    rural: "金黃草原與金合歡樹在遠方展開，天空總是又高又藍",
  },
  arid: {
    urban: "陽光把淺沙色牆面照得明亮，巷弄裡有棗椰樹的陰涼",
    rural: "一望無際的沙地與低矮土屋相伴，早晚的風特別涼爽",
  },
  temperate: {
    urban: "人行道旁的樹葉隨季節變色，街區裡車聲與笑聲交織",
    rural: "綠油油的田野圍繞著紅瓦屋頂，清晨總飄著薄薄霧氣",
  },
  mediterranean: {
    urban: "白色陽台與紅瓦屋頂迎著海風，陽光暖烘烘地照在街上",
    rural: "山坡上的橄欖樹閃著銀綠光芒，微風吹來乾爽的草香",
  },
  continental_cold: {
    urban: "厚實的磚牆擋住屋外寒氣，街道樹枝上掛著清冷空氣",
    rural: "原野與松林靜靜延伸到天邊，屋裡總要生起溫暖火光",
  },
  highland: {
    urban: "山城街道起起伏伏，抬頭就能看見雲霧繞著遠方山峰",
    rural: "梯田順著山坡一層層鋪開，高原上的風總是清涼乾淨",
  },
};

const TIER_HOME_ZH = {
  tier_1: "家裡是一間簡單整齊的小屋，晚上大家鋪開草蓆一起睡",
  tier_2: "家裡房間雖然不大，但爸媽把桌椅和睡墊收拾得乾乾淨淨",
  tier_3: "家裡有舒適的客廳和書桌，牆上還貼著家人喜歡的小海報",
  tier_4: "我有自己安靜的房間與書桌，窗邊放著喜歡的書本和玩具",
};

const WISH_TEMPLATES = [
  // --- In-School (9 wishes; strictly in_school && !in_detention) ---
  {
    id: "wish_school_raise_hand",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "今天認真吸收新知識、勇敢表達",
    story_zh: "今天我的小願望，是在上課時專心聽講、認真吸收新知識，有機會也勇敢表達自己的想法。",
    target_hint_zh: "透過整天的選擇讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "一整天下來你學到了好多新知識，心裡覺得自己又成長了一點！",
    partial_zh: "今天雖然還有一些地方沒完全聽懂，但你已經踏出了認真學習的一步！",
  },
  {
    id: "wish_school_borrow_book",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "借一本喜歡的故事書慢慢讀",
    story_zh: "今天我的小願望，是挑一本插圖豐富的故事書，趁空檔翻完好幾個精彩的章節。",
    target_hint_zh: "試著讓「學習」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.learning >= 3 && stats.mood >= 3,
    success_zh: "你順利讀完了最喜歡的幾個章節，腦海裡滿滿都是故事裡的冒險畫面！",
    partial_zh: "今天時間有點趕，故事書才剛開頭，不過明天又能繼續往下探索了。",
  },
  {
    id: "wish_school_recess_game",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "今天開開心心地度過一整天",
    story_zh: "今天我的小願望，是保持愉快的心情，和身邊的人好好相處，開開心心地度過這一天。",
    target_hint_zh: "透過整天的選擇讓「心情」達到 4 以上！",
    evaluate: (stats) => stats.mood >= 4,
    success_zh: "一整天下來你都保持著好心情，笑聲讓這一天變得特別閃亮！",
    partial_zh: "今天雖然有些小忙碌，但明天一定會有更多開心的時刻。",
  },
  {
    id: "wish_school_dusk_read",
    condition: (c) => c.child_outcomes.in_school && !c.infrastructure.electricity && !c.special_circumstances?.in_detention,
    title_zh: "在太陽下山前讀完故事書",
    story_zh: "今天我的小願望，是趁天還沒黑透之前，把借來的故事書最後一章讀完，明天能和同學討論。",
    target_hint_zh: "試著讓「學習」達到 4 以上，並留時間閱讀！",
    evaluate: (stats, alloc) => stats.learning >= 4 || (stats.learning >= 3 && (alloc?.study ?? 0) >= 1),
    success_zh: "太陽還沒完全落下，你終於讀完了最後一頁！心裡裝滿了冒險的畫面，真期待明天分享。",
    partial_zh: "天色暗得比想像快，你還差幾頁就讀完了。不過今天學到的新字，已經讓你離結局更近一步。",
  },
  {
    id: "wish_school_internet_science",
    condition: (c) => c.child_outcomes.in_school && c.infrastructure.internet && !c.special_circumstances?.in_detention,
    title_zh: "上網查清楚一個自然課的疑問",
    story_zh: "今天我的小願望，是用家裡的網路查清楚昨天自然課沒聽懂的動物知識，明天就能跟同學分享。",
    target_hint_zh: "試著讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "你上網找到了好多生動的照片與解答，原來那個自然現象這麼有趣！",
    partial_zh: "今天網路時間有限，只查到一半的資料，明天再繼續把這個謎題解開吧。",
  },
  {
    id: "wish_school_draw_card",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "畫一張小卡片送給照顧我的人",
    story_zh: "今天我的小願望，是趁空檔畫一張色彩繽紛的小卡片，晚上送給每天辛苦照顧我的人。",
    target_hint_zh: "試著讓「幫家裡」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.family_help >= 3 && stats.mood >= 3,
    success_zh: "收到卡片時對方的眼睛亮了起來，還把卡片貼在顯眼的牆上，讓你心裡暖呼呼的。",
    partial_zh: "卡片還差一點上色沒完成，不過這份心意已經讓人感受到滿滿的溫暖。",
  },
  {
    id: "wish_school_math_practice",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "把今天學會的算術題練習熟",
    story_zh: "今天我的小願望，是把課堂上剛教的算術題目再算過一遍，讓自己寫起來越來越順手。",
    target_hint_zh: "試著讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "一題接著一題順利算出來了！你發現原來只要多練習幾次，難題也能變簡單。",
    partial_zh: "雖然還有幾題卡住，但你已經弄懂最關鍵的步驟，明天再問問老師就沒問題了。",
  },
  {
    id: "wish_school_save_pencil",
    condition: (c) => c.child_outcomes.in_school && (c.ppp_tier === "tier_1" || c.ppp_tier === "tier_2") && !c.special_circumstances?.in_detention,
    title_zh: "準備好明天要用的新鉛筆",
    story_zh: "我的短鉛筆快寫不動了。今天我想好好表現、幫家裡分擔，希望很快能換到一支好寫的新鉛筆！",
    target_hint_zh: "試著讓「幫家裡」與「學習」都達到 3 以上！",
    evaluate: (stats) => stats.family_help >= 3 && stats.learning >= 3,
    success_zh: "睡前你收到一支削得尖尖的新鉛筆，木頭香氣讓人好開心，明天寫字一定會特別工整！",
    partial_zh: "雖然今天還沒換到新鉛筆，但你把舊鉛筆用小紙捲加長，依然認真寫完了今天的每一筆。",
  },
  {
    id: "wish_school_balanced",
    condition: (c) => c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "完成練習並和家人聊聊天",
    story_zh: "今天我的小願望很簡單：把課業和家裡的事都穩穩做好，晚上能開開心心地和家人分享趣事。",
    target_hint_zh: "試著讓「體力、學習、心情、幫家裡」都維持在 3 以上！",
    evaluate: (stats) => stats.energy >= 3 && stats.learning >= 3 && stats.mood >= 3 && stats.family_help >= 3,
    success_zh: "睡前大家聚在一起聊天，你說起今天的有趣發現，聽著家人的笑聲，覺得今天真是充實又幸福！",
    partial_zh: "今天雖然有一點小忙碌，沒能聊太久，但家人睡前拍拍你的肩膀，明天又是充滿希望的一天。",
  },

  // --- Out-of-School / Chores / Child Labor (7 wishes; ZERO school/homework words!) ---
  {
    id: "wish_labor_finish_early",
    condition: (c) => c.child_outcomes.child_labor && !c.special_circumstances?.in_detention,
    title_zh: "早點忙完手邊的工作，留時間喘口氣",
    story_zh: "今天我的小願望，是有效率地把工作做完，傍晚能留一點時間讓自己好好喘口氣、休息一下。",
    target_hint_zh: "試著兼顧「幫家裡」達到 4 以上，也保留「心情」或「休息玩耍」時間！",
    evaluate: (stats, alloc) => stats.family_help >= 4 && (stats.mood >= 3 || (alloc?.play ?? 0) >= 1),
    success_zh: "你手腳俐落地完成工作，還留了一點時間讓自己好好喘口氣！看著夕陽休息的感覺真好。",
    partial_zh: "今天的工作特別多，雖然沒能休息太久，但家人看你這麼努力，晚上特地給了你一個溫暖的擁抱。",
  },
  {
    id: "wish_labor_safe_energy",
    condition: (c) => c.child_outcomes.child_labor && !c.special_circumstances?.in_detention,
    title_zh: "平安順利完成工作，晚上還有精神聊天",
    story_zh: "今天我的小願望，是小心安全地完成所有工作任務，晚上收工後還有力氣和家人說說話。",
    target_hint_zh: "試著讓「體力」維持 3 以上，且「幫家裡」達到 3 以上！",
    evaluate: (stats) => stats.energy >= 3 && stats.family_help >= 3,
    success_zh: "一整天下來你平平安安完成任務，晚上還能精神不錯地和家人一起吃飯聊天！",
    partial_zh: "今天工作消耗了不少體力，晚上早點躺下休息，讓雙手和肩膀好好恢復元氣吧。",
  },
  {
    id: "wish_chores_play_spot",
    condition: (c) => c.child_outcomes.heavy_chores && !c.special_circumstances?.in_detention,
    title_zh: "把家裡的事打理完，去{play_spot}放鬆一下",
    story_zh: "今天我的小願望，是早點把家裡的事打理完，趁天黑前到{play_spot}和朋友放鬆一下！",
    target_hint_zh: "試著讓「幫家裡」達到 4 以上，並留時間放鬆！",
    evaluate: (stats, alloc) => stats.family_help >= 4 && (stats.mood >= 3 || (alloc?.play ?? 0) >= 1),
    success_zh: "你把家事都整理得井井有條，還趕上天黑前在{play_spot}放鬆了一會兒，真是開心的收穫！",
    partial_zh: "今天家裡的事比想像中多，沒能出門太久，但家人很感謝你這麼可靠地幫忙。",
  },
  {
    id: "wish_chores_helpful_hand",
    condition: (c) => c.child_outcomes.heavy_chores && !c.special_circumstances?.in_detention,
    title_zh: "俐落幫家裡分擔，讓照顧我的人少累一點",
    story_zh: "今天我的小願望，是主動把幾件辛苦的家事接過來做，讓每天忙碌的大人可以早點坐下來休息。",
    target_hint_zh: "試著讓「幫家裡」達到 4 以上！",
    evaluate: (stats) => stats.family_help >= 4,
    success_zh: "看到大人難得露出輕鬆的笑容、誇你貼心能幹，你覺得今天的努力全都值得了！",
    partial_zh: "雖然有些家事還需要大人一起完成，但你的主動分擔已經讓家裡輕鬆了許多。",
  },
  {
    id: "wish_noschool_self_read",
    condition: (c) => !c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "在家安靜讀完一本有趣的故事書",
    story_zh: "今天我的小願望，是在家安靜讀完一本有趣的故事書，晚上吃飯時跟家人分享裡面的情節。",
    target_hint_zh: "試著讓「學習」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.learning >= 3 && stats.mood >= 3,
    success_zh: "你安靜地讀完了整本故事書，晚餐時興高采烈地講給家人聽，大家聽得津津有味！",
    partial_zh: "今天故事書還有幾頁沒看完，但你已經記住好多有趣的情節，明天繼續把結局讀完吧！",
  },
  {
    id: "wish_noschool_new_words",
    condition: (c) => !c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "趁空檔多認識幾個實用的新字詞",
    story_zh: "今天我的小願望，是利用白天的空檔翻翻舊書或招牌，多學會五個實用的新字詞與計算方法。",
    target_hint_zh: "試著讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "你把新學會的字詞一筆一畫寫在紙上，每多認得一個字，就覺得世界又大了一點！",
    partial_zh: "今天只來得及記住兩三個新字，但每天累積一點點，很快就能讀懂更多東西了。",
  },
  {
    id: "wish_noschool_tidy_day",
    condition: (c) => !c.child_outcomes.in_school && !c.special_circumstances?.in_detention,
    title_zh: "把今天要做的事穩穩做好、好好休息",
    story_zh: "今天我的小願望很簡單：把家裡的事穩穩做好，晚上和家人輕鬆聊天，養足精神迎接明天。",
    target_hint_zh: "試著讓「體力、心情、幫家裡」都維持在 3 以上！",
    evaluate: (stats) => stats.energy >= 3 && stats.mood >= 3 && stats.family_help >= 3,
    success_zh: "今天一切都順順利利，晚上和家人說笑聊天後，你安心地準備進入夢鄉。",
    partial_zh: "今天雖然有一點小忙碌，但家人睡前拍拍你的肩膀，明天又是充滿希望的一天。",
  },

  // --- Special Circumstances (10 wishes; strictly gated & prioritized when active!) ---
  {
    id: "wish_displaced_greeting",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.is_displaced) && !c.special_circumstances?.in_detention,
    title_zh: "學會一句新社區的親切問候語",
    story_zh: "剛搬到新環境不久，今天我的小願望，是學會當地的一句親切問候語，勇敢對鄰居微笑打招呼。",
    target_hint_zh: "試著讓「學習」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.learning >= 3 && stats.mood >= 3,
    success_zh: "你鼓起勇氣用新學會的問候語打招呼，對方立刻回以一個大大的微笑，讓你覺得不再那麼陌生！",
    partial_zh: "今天還在心裡反覆練習發音，明天一定能更有自信地開口打招呼！",
  },
  {
    id: "wish_displaced_friend",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.is_displaced) && !c.special_circumstances?.in_detention,
    title_zh: "在新的地方交到一位同齡朋友",
    story_zh: "雖然離開了原本熟悉的社區，今天我的小願望，是在這裡交到一位可以一起說話、分享的夥伴。",
    target_hint_zh: "試著讓「心情」達到 4 以上！",
    evaluate: (stats) => stats.mood >= 4,
    success_zh: "今天你和一位同齡孩子分享了彼此的故事，還約好明天要再一起聊天，心裡暖暖的！",
    partial_zh: "今天你們只微笑點了點頭，不過這已經是新友誼很棒的起點了。",
  },
  {
    id: "wish_displaced_hometown_sketch",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.is_displaced) && !c.special_circumstances?.in_detention,
    title_zh: "畫下記憶裡家鄉最溫暖的風景",
    story_zh: "今天我的小願望，是在紙上畫下記憶裡家鄉的屋頂與大樹，把這份珍貴的回憶好好保存起來。",
    target_hint_zh: "試著讓「心情」達到 3 以上！",
    evaluate: (stats) => stats.mood >= 3,
    success_zh: "看著畫紙上熟悉的家鄉風景，你和家人一起說起以前快樂的小事，心裡充滿了力量。",
    partial_zh: "圖畫還沒全部畫完，但那些溫暖的顏色已經在心裡亮起來了。",
  },
  {
    id: "wish_marriage_share_dream",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.early_marriage_pressure) && !c.special_circumstances?.in_detention,
    title_zh: "跟信任的大人說出想繼續讀書的心願",
    story_zh: "最近親戚常提起結婚的事，但我今天的小願望，是鼓起勇氣向信任的老師表達我想繼續學習的心願。",
    target_hint_zh: "試著讓「學習」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.learning >= 3 && stats.mood >= 3,
    success_zh: "信任的老師認真聽完你的想法，還鼓勵你不要放棄學習，讓你覺得自己並不孤單！",
    partial_zh: "今天還沒找到合適的時機開口，但你在心裡更加確定自己想繼續學習的目標。",
  },
  {
    id: "wish_marriage_keep_learning",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.early_marriage_pressure) && !c.special_circumstances?.in_detention,
    title_zh: "今天也要多學一點新知識保護夢想",
    story_zh: "面對家裡對未來的不同期待，今天我的小願望，是把握時間多看書學習，為自己累積更多選擇。",
    target_hint_zh: "試著讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "你專心把今天的知識與練習都記進腦海裡，每多學一分，就離自己的夢想更近一步！",
    partial_zh: "雖然今天事情很多，但你還是抽出空檔翻了幾頁書，沒有停下學習的腳步。",
  },
  {
    id: "wish_orphan_help_guardian",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.is_orphan) && !c.special_circumstances?.in_detention,
    title_zh: "貼心幫家裡的大人分擔一件小事",
    story_zh: "今天我的小願望，是默默幫一直照顧我的家人分擔一件辛苦的小事，讓對方知道我很感謝他。",
    target_hint_zh: "試著讓「幫家裡」達到 4 以上！",
    evaluate: (stats) => stats.family_help >= 4,
    success_zh: "家人發現你主動把事情都做好了，溫柔地摸摸你的頭，那一刻你覺得被深深愛著。",
    partial_zh: "雖然只幫上了一點小忙，但家人看見你的體貼，眼裡滿是欣慰。",
  },
  {
    id: "wish_orphan_warm_memory",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.is_orphan) && !c.special_circumstances?.in_detention,
    title_zh: "把心裡最溫暖的回憶好好收進筆記裡",
    story_zh: "今天我的小願望，是把曾經聽過的一句鼓勵與溫暖回憶寫下來，提醒自己每天都要勇敢往前走。",
    target_hint_zh: "試著讓「心情」達到 3 以上！",
    evaluate: (stats) => stats.mood >= 3,
    success_zh: "寫完筆記後你覺得心裡特別安穩，帶著這份溫暖的力量，今天過得非常踏實。",
    partial_zh: "雖然今天沒來得及動筆，但那份溫暖一直好好收在心裡。",
  },
  {
    id: "wish_detention_craft",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.in_detention),
    title_zh: "認真完成安置中心的手作與練習筆記",
    story_zh: "今天我的小願望，是在安置中心的課程裡專心完成手作與練習筆記，讓自己多學會一項新本領。",
    target_hint_zh: "試著讓「學習」達到 4 以上！",
    evaluate: (stats) => stats.learning >= 4,
    success_zh: "輔導老師看著你整齊完成的筆記與作品點頭稱讚，讓你對自己多了一份信心！",
    partial_zh: "今天的練習還有幾個步驟沒做完，明天繼續一步步把它完成吧。",
  },
  {
    id: "wish_detention_letter",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.in_detention),
    title_zh: "寫一封誠實又溫暖的信給遠方的家人",
    story_zh: "今天我的小願望，是在晚間自習時寫一封信給遠方的家人，告訴他們我在中心裡努力適應的近況。",
    target_hint_zh: "試著讓「心情」與「學習」都達到 3 以上！",
    evaluate: (stats) => stats.mood >= 3 && stats.learning >= 3,
    success_zh: "你一字一句寫滿了對家人的思念與改變的決心，折好信紙時心裡感覺輕鬆了許多。",
    partial_zh: "信紙才寫了幾行就到熄燈時間了，明天再把想說的話好好寫完。",
  },
  {
    id: "wish_detention_counselor",
    special: true,
    condition: (c) => Boolean(c.special_circumstances?.in_detention),
    title_zh: "和輔導老師好好聊一次心裡的想法",
    story_zh: "今天我的小願望，是鼓起勇氣和安置中心的輔導老師說出心裡的擔憂，聽聽老師的建議。",
    target_hint_zh: "試著讓「心情」達到 4 以上！",
    evaluate: (stats) => stats.mood >= 4,
    success_zh: "輔導老師耐心地聽你說完所有話，還一起討論了未來的計畫，讓你覺得心裡亮了一盞燈。",
    partial_zh: "今天只跟老師簡單打了招呼，希望明天能有更長的談話時間。",
  },

  // --- Institutional / Sibling / Water (4 wishes) ---
  {
    id: "wish_care_teamup",
    condition: (c) => c.household.structure === "orphan_or_institutional" && !c.special_circumstances?.in_detention,
    title_zh: "和同寢室的夥伴一起完成今天的任務",
    story_zh: "今天我的小願望，是和同寢室的夥伴分工合作，把大家的房間與責任都打理得整整齊齊。",
    target_hint_zh: "試著讓「幫家裡」與「心情」都達到 3 以上！",
    evaluate: (stats) => stats.family_help >= 3 && stats.mood >= 3,
    success_zh: "大家一起分工合作很快就做完了，老師誇獎你們寢室最有團隊精神！",
    partial_zh: "雖然中間有點小拌嘴，但最後大家還是一起把事情完成了。",
  },
  {
    id: "wish_care_smile",
    condition: (c) => c.household.structure === "orphan_or_institutional" && !c.special_circumstances?.in_detention,
    title_zh: "讓家園裡的一位夥伴今天露出笑容",
    story_zh: "今天我的小願望，是分享一個好笑的故事或幫忙同住的夥伴，讓對方今天笑得很開心。",
    target_hint_zh: "試著讓「心情」達到 4 以上！",
    evaluate: (stats) => stats.mood >= 4,
    success_zh: "你分享的小趣事逗得夥伴哈哈大笑，整個家園的氣氛都變得更加溫暖了！",
    partial_zh: "今天有點害羞，但你還是對夥伴點頭微笑，傳遞了一點小小的善意。",
  },
  {
    id: "wish_sibling_teach",
    condition: (c) => (c.household.siblings_count ?? 0) >= 1 && !c.special_circumstances?.in_detention,
    title_zh: "陪家裡的手足一起玩或教他一個小知識",
    story_zh: "今天我的小願望，是抽空陪家裡的兄弟姊妹玩一會兒，或是教他一個我新學會的有趣知識。",
    target_hint_zh: "試著讓「心情」與「幫家裡」都達到 3 以上！",
    evaluate: (stats) => stats.mood >= 3 && stats.family_help >= 3,
    success_zh: "家裡的手足聽得目不轉睛，還拉著你的手說下次還要一起玩，真是溫馨的時刻！",
    partial_zh: "今天彼此都忙著各自的事，睡前只來得及聊兩句，明天再好好相處吧。",
  },
  {
    id: "wish_water_safe_carry",
    condition: (c) => !c.infrastructure.safe_water && !c.special_circumstances?.in_detention,
    title_zh: "穩穩把乾淨的水提回家不灑出來",
    story_zh: "今天我的小願望，是去取水時走穩每一步，把滿滿一桶乾淨的水安全提回家，一滴都不浪費。",
    target_hint_zh: "試著讓「體力」維持 3 以上且「幫家裡」達到 3 以上！",
    evaluate: (stats) => stats.energy >= 3 && stats.family_help >= 3,
    success_zh: "雖然水桶沉甸甸的，但你一步一步走得很穩，家人看到滿滿的水桶都露出了笑容！",
    partial_zh: "路上不小心晃出了一點水花，不過你還是順利把水提了回來。",
  },
];

function trimToStoryRange(text) {
  return text.replace(/\s+/g, "").trim();
}

export function getConcreteCaregiver(c) {
  if (c.household?.caregiver_zh) return c.household.caregiver_zh;
  const isOrphan = Boolean(c.special_circumstances?.is_orphan);
  switch (c.household?.structure) {
    case "nuclear":
      return isOrphan ? "阿公和阿嬤" : "爸爸媽媽";
    case "single_parent":
      return "媽媽";
    case "grandparent_or_kinship":
      return "阿公和阿嬤";
    case "orphan_or_institutional":
      return "安置家園的照顧老師";
    case "extended":
      return isOrphan ? "阿公阿嬤和姑姑一家" : "爸爸媽媽和阿公阿嬤";
    default:
      return isOrphan ? "阿公和阿嬤" : "爸爸媽媽";
  }
}

/**
 * Build a gentle, age-appropriate household sentence (40–60 chars).
 */
function buildHomeAndFamilyParagraph(c, ctx) {
  const caregiver = getConcreteCaregiver(c);
  const isOrphan = Boolean(c.special_circumstances?.is_orphan);
  const livesWithParents = Boolean(c.household?.lives_with_parents);
  const isDisplaced = Boolean(c.special_circumstances?.is_displaced);
  const roomPart = isDisplaced
    ? "目前暫時住在安置營或臨時住所的床位"
    : ctx.has_own_room
      ? `我擁有${ctx.room_desc_zh}`
      : `晚上大家住在${ctx.room_desc_zh}`;
  const companionPart = ctx.companion?.has_siblings
    ? `，每天都有${ctx.companion.label_zh}作伴`
    : `，平時常找${ctx.companion?.label_zh ?? "鄰居朋友"}作伴`;

  let familyPart = "";
  if (c.household?.structure === "orphan_or_institutional") {
    familyPart = `我住在溫暖的家園裡，和${ctx.companion?.label_zh ?? "室友"}與${caregiver}一起生活。`;
  } else if (c.household?.structure === "single_parent" && isOrphan) {
    familyPart = `自從另一位親人離開後，現在我和${caregiver}相依為命${companionPart}。`;
  } else if (!livesWithParents && isOrphan) {
    familyPart = `雖然爸爸媽媽已經不在身邊，現在由${caregiver}細心照顧我長大${companionPart}。`;
  } else if (isOrphan) {
    familyPart = `雖然父母已經不在身邊，目前我和${caregiver}住在一起${companionPart}，彼此互相照顧。`;
  } else if (c.household?.structure === "single_parent") {
    familyPart = `我和${caregiver}一起生活${companionPart}，彼此互相照顧。`;
  } else if (c.household?.structure === "grandparent_or_kinship") {
    familyPart = `目前我和${caregiver}住在一起${companionPart}，大家很照顧我。`;
  } else if (c.household?.structure === "extended") {
    const smoothCaregiver = caregiver.replace("爸爸媽媽和", "爸媽、").replace("爸媽和", "爸媽、");
    familyPart = `我和${smoothCaregiver}三代同堂住在一起${companionPart}。`;
  } else {
    familyPart = `我和${caregiver}住在一起${companionPart}。`;
  }

  // Gentle, non-traumatic handling of optional special_circumstances + prayer rhythm
  const sc = c.special_circumstances;
  let specialNote = "";
  if (sc?.in_detention) {
    familyPart = "我目前住在兒少輔導與司法安置中心裡，每天由輔導員陪伴我們學習與生活。";
    specialNote = "中心裡有固定的作息時間，大家一起學習照顧自己與思考未來。";
  } else if (sc?.early_marriage_pressure) {
    specialNote = "親戚最近常提起結婚的事，但我心裡更希望能繼續上學讀書、決定自己的未來。";
  } else if (sc?.is_orphan && livesWithParents) {
    specialNote = "我常把父母曾經說過的鼓勵放在心裡，和家人一起努力過好每一天。";
  } else if (ctx.prayer_rhythm) {
    specialNote = `家裡保持著${ctx.prayer_rhythm.label_zh}，讓每天作息很有節奏。`;
  } else if (!c.infrastructure.electricity) {
    specialNote = "屋裡沒有電燈，天黑後我們會點起小燈或早點休息。";
  } else if (!c.infrastructure.safe_water) {
    specialNote = "每天得先從村口取水回家，大家都很珍惜每一滴水。";
  }

  return trimToStoryRange(`${familyPart}${sc?.in_detention ? "" : roomPart + "。"}${specialNote}`);
}

/**
 * Build parents' work & daily routine paragraph (40–60 chars).
 */
function buildWorkAndRoutineParagraph(c, dayBlueprint) {
  if (c.special_circumstances?.in_detention) {
    return trimToStoryRange("安置中心裡的老師每天安排課程、閱讀與生活技能練習，陪我們把每天過得穩穩當當。");
  }
  const caregiver = getConcreteCaregiver(c);
  const role = c.parents_occupation?.role_zh || "辛苦工作";
  let caregiverPart = "";
  if (c.household.structure === "orphan_or_institutional") {
    caregiverPart = `${caregiver}每天安排三餐與作息，教我們照顧自己。`;
  } else {
    caregiverPart = `${caregiver}平時從事「${role}」的工作，每天早出晚歸很辛苦。`;
  }

  const schedule = dayBlueprint?.flags?.day_schedule;
  const workPlace = dayBlueprint?.params?.work_place || "家裡的工作坊或農田";
  let routinePart = "";
  const isHigherTier = c.ppp_tier === "tier_3" || c.ppp_tier === "tier_4";
  if (schedule === "full_time_work" || (!c.child_outcomes.in_school && c.child_outcomes.child_labor)) {
    routinePart = `我目前沒有去上學，每天都在${workPlace}幫忙工作分擔家計。`;
  } else if (c.child_outcomes.in_school && c.child_outcomes.child_labor) {
    routinePart = `我早上會去學校上課，放學後還會去${workPlace}幫忙。`;
  } else if (c.child_outcomes.in_school && c.child_outcomes.heavy_chores) {
    routinePart = "我每天去學校讀書，放學後還得幫忙分擔家裡繁重的家務。";
  } else if (c.child_outcomes.in_school) {
    routinePart = "我每天背著書包去上學，放學後也會幫忙做點小家事。";
  } else if (!c.child_outcomes.heavy_chores && isHigherTier) {
    routinePart = "最近因為剛搬家等轉學手續，或身體休養中，我暫時留在家裡自學與休息。";
  } else {
    routinePart = "最近我先留在家裡幫忙打理家務，等家裡忙完再找機會學習。";
  }

  return trimToStoryRange(`${caregiverPart}${routinePart}`);
}

function inferWishTracking(wishId) {
  const plannerStudy = new Set([
    "wish_school_borrow_book",
    "wish_school_dusk_read",
    "wish_school_internet_science",
    "wish_school_math_practice",
    "wish_noschool_self_read",
    "wish_noschool_new_words",
    "wish_marriage_keep_learning",
    "wish_detention_craft",
  ]);
  const plannerPlay = new Set(["wish_chores_play_spot", "wish_labor_finish_early"]);
  const plannerRest = new Set(["wish_labor_safe_energy", "wish_noschool_tidy_day"]);
  const plannerChores = new Set([
    "wish_school_save_pencil",
    "wish_chores_helpful_hand",
    "wish_orphan_help_guardian",
    "wish_care_teamup",
    "wish_water_safe_carry",
  ]);

  if (plannerStudy.has(wishId)) {
    return {
      fulfill_mode: "planner",
      required_activity: "study",
      action_hint_zh: "🎯 怎麼達成：在時間安排中保留「學習」時間",
    };
  }
  if (plannerPlay.has(wishId)) {
    return {
      fulfill_mode: "planner",
      required_activity: "play",
      action_hint_zh: "🎯 怎麼達成：在時間安排中保留「休息・玩耍」時間",
    };
  }
  if (plannerRest.has(wishId)) {
    return {
      fulfill_mode: "planner",
      required_activity: "rest",
      action_hint_zh: "🎯 怎麼達成：在時間安排中保留「休息・玩耍」時間",
    };
  }
  if (plannerChores.has(wishId)) {
    return {
      fulfill_mode: "planner",
      required_activity: "chores",
      action_hint_zh: "🎯 怎麼達成：在時間安排中保留「幫家裡」時間",
    };
  }

  const learningStatIds = new Set(["wish_school_raise_hand", "wish_marriage_share_dream"]);
  if (learningStatIds.has(wishId)) {
    return {
      fulfill_mode: "daily_stat",
      target_stat: "learning",
      threshold: 4,
      action_hint_zh: "🎯 怎麼達成：透過整天的選擇讓「學習」達到 4 以上",
    };
  }

  return {
    fulfill_mode: "daily_stat",
    target_stat: "mood",
    threshold: 4,
    action_hint_zh: "🎯 怎麼達成：透過整天的選擇讓「心情」達到 4 以上",
  };
}

function pickWish(character, ctx, options = {}) {
  const rng = typeof options.rng === "function" ? options.rng : Math.random;
  const seenSet = new Set(options.seenWishIds ?? []);
  const allLocked = Boolean(character.child_outcomes?.child_labor && character.child_outcomes?.heavy_chores);
  const eligible = WISH_TEMPLATES.filter((w) => {
    if (!w.condition(character, ctx)) return false;
    if (allLocked) {
      const t = inferWishTracking(w.id);
      if (t.fulfill_mode === "planner" && (t.required_activity === "play" || t.required_activity === "rest" || t.required_activity === "study")) {
        return false;
      }
    }
    return true;
  });

  const sc = character.special_circumstances ?? {};
  const hasSpecial = Boolean(sc.in_detention || sc.is_displaced || sc.early_marriage_pressure || sc.is_orphan);

  let pool = eligible;
  if (hasSpecial) {
    const specialUnseen = eligible.filter((w) => w.special && !seenSet.has(w.id));
    if (specialUnseen.length > 0) {
      pool = specialUnseen;
    } else {
      const unseen = eligible.filter((w) => !seenSet.has(w.id));
      if (unseen.length > 0) pool = unseen;
    }
  } else {
    const unseen = eligible.filter((w) => !seenSet.has(w.id));
    if (unseen.length > 0) pool = unseen;
  }

  const chosen = pool[Math.floor(rng() * pool.length)] ?? WISH_TEMPLATES[WISH_TEMPLATES.length - 1];
  const fill = (s) => String(s).replaceAll("{play_spot}", ctx.play_spot_zh || "空地");
  const tracking = inferWishTracking(chosen.id);
  return {
    id: chosen.id,
    ...tracking,
    title_zh: fill(chosen.title_zh),
    story_zh: fill(chosen.story_zh),
    target_hint_zh: fill(chosen.target_hint_zh),
    evaluate: chosen.evaluate,
    success_zh: fill(chosen.success_zh),
    partial_zh: fill(chosen.partial_zh),
  };
}

/**
 * Generate the 4-paragraph first-person story and tailored wish.
 * @param {import("../src/engine/types.d.ts").CharacterProfile} character
 * @param {object} [rawLifeContext]
 * @param {{ rng?: () => number, seenWishIds?: string[] | Set<string> }} [options]
 */
export function generateCharacterStory(character, rawLifeContext, options = {}) {
  const ctx = ensureLifeContext(character, rawLifeContext);
  const resZh = character.residence === "urban" ? "熱鬧的城市" : "寧靜的鄉村";
  const climateObj = CLIMATE_SCENERY_ZH[character.country.climate_geo_tag] ?? CLIMATE_SCENERY_ZH.temperate;
  const scenery = climateObj[character.residence] ?? climateObj.urban;

  const sc = character.special_circumstances ?? {};
  let placeLabel = "我的家鄉";
  let p1Text = "";
  if (sc.is_displaced) {
    const cause = sc.displacement_cause;
    if (cause === "cross_border_refugee") {
      placeLabel = "我現在住的地方";
      p1Text = `你好！我今年${character.age}歲。我的家鄉原本在鄰國，因為家鄉發生戰亂不再安全，我們全家跨越邊境來到${character.country.name_zh}的難民安置社區生活。${scenery}。`;
    } else if (cause === "conflict_idp") {
      placeLabel = "我現在住的地方";
      p1Text = `你好！我今年${character.age}歲。我原本的家鄉在${character.country.name_zh}，但附近發生武裝衝突不再安全，我們被迫搬到國內較安全的臨時安置區。${scenery}。`;
    } else if (cause === "disaster_idp") {
      const hazard = sc.displacement_hazard_zh || "天災";
      placeLabel = "我現在住的地方";
      p1Text = `你好！我今年${character.age}歲。因為一場${hazard}毀了原本的房子，我們暫時住在${character.country.name_zh}的臨時收容所，等待家園慢慢重建。${scenery}。`;
    } else {
      placeLabel = "我現在住的地方";
      p1Text = `你好！我今年${character.age}歲，目前暫時住在${character.country.name_zh}的安置社區。${scenery}，我們正在慢慢適應新生活。`;
    }
  } else {
    p1Text = `你好！我今年${character.age}歲，住在${character.country.name_zh}的一處${resZh}。${scenery}，這就是我每天醒來看見的風景。`;
  }

  const p1 = trimToStoryRange(p1Text);
  const p2 = buildHomeAndFamilyParagraph(character, ctx);
  const p3 = buildWorkAndRoutineParagraph(character, options.dayBlueprint);

  const wish = pickWish(character, ctx, options);
  const p4 = trimToStoryRange(wish.story_zh);

  return {
    paragraphs: [
      { id: "intro_place", label_zh: placeLabel, text_zh: p1 },
      { id: "intro_home", label_zh: "家與同住的人", text_zh: p2 },
      { id: "intro_day", label_zh: "忙碌的日常", text_zh: p3 },
      { id: "intro_wish", label_zh: "今天的小願望", text_zh: p4 },
    ],
    wish,
  };
}

/**
 * Compute 3 real-world comparison cards directly from world_children_v2.0.json.
 * Compares global population-weighted averages vs this character's country.
 */
export function computeRealWorldComparisons(character, dataset) {
  const year = String(character.year ?? dataset?.metadata?.default_year ?? "2023");
  const countries = dataset?.datasets_by_year?.[year]?.countries ?? [];
  const thisCountry = countries.find((c) => c.iso3 === character.country.iso3);

  let totalWeight = 0;
  let globalElecSum = 0;
  let globalWaterSum = 0;
  let globalSchoolSum = 0;

  for (const c of countries) {
    const w = Number.isFinite(c.global_weight) && c.global_weight > 0 ? c.global_weight : 0;
    if (w <= 0) continue;
    totalWeight += w;

    // Weighted average across urban/rural & tiers for this country
    const uRate = c.urban_rate ?? 0.5;
    let cElec = 0;
    let cWater = 0;
    for (const res of ["urban", "rural"]) {
      const resW = res === "urban" ? uRate : 1 - uRate;
      const tiers = c.ppp_tier_by_urban?.[res] ?? {};
      for (const [tier, prob] of Object.entries(tiers)) {
        const infra = c.infrastructure_by_tier?.[tier];
        if (infra) {
          cElec += resW * prob * (infra.electricity ?? 0);
          cWater += resW * prob * (infra.safe_water ?? 0);
        }
      }
    }
    const bracket = character.age_bracket ?? "8_to_11";
    const sex = character.sex ?? "male";
    const cSchool = c.age_bracket_outcomes?.[bracket]?.[sex]?.school_attendance ?? 0.9;

    globalElecSum += w * cElec;
    globalWaterSum += w * cWater;
    globalSchoolSum += w * cSchool;
  }

  const gElec = totalWeight > 0 ? Math.round((globalElecSum / totalWeight) * 100) : 89;
  const gWater = totalWeight > 0 ? Math.round((globalWaterSum / totalWeight) * 100) : 74;
  const gSchool = totalWeight > 0 ? Math.round((globalSchoolSum / totalWeight) * 100) : 90;

  // Country-specific values at character's residence/tier or country average
  const tierInfra = thisCountry?.infrastructure_by_tier?.[character.ppp_tier];
  const countryElec = tierInfra ? Math.round((tierInfra.electricity ?? 0) * 100) : gElec;
  const countryWater = tierInfra ? Math.round((tierInfra.safe_water ?? 0) * 100) : gWater;

  const bracket = character.age_bracket ?? "8_to_11";
  const sex = character.sex ?? "male";
  const countrySchool = thisCountry?.age_bracket_outcomes?.[bracket]?.[sex]?.school_attendance;
  const cSchoolPct = Number.isFinite(countrySchool) ? Math.round(countrySchool * 100) : gSchool;

  const tierLabel = {
    tier_1: "極端貧困 (< $2.15/日)",
    tier_2: "低收入 ($2.15–6.85/日)",
    tier_3: "中等收入 ($6.85–32/日)",
    tier_4: "高收入 (> $32/日)",
  }[character.ppp_tier] ?? character.ppp_tier;

  return [
    {
      id: "cmp_school",
      icon: "🎒",
      title_zh: `${character.age <= 11 ? "8–11 歲" : "12 歲"}上學比例`,
      country_label_zh: `${character.country.name_zh}`,
      country_value: `${cSchoolPct}%`,
      global_value: `${gSchool}%`,
      note_zh: `全球約有 ${gSchool}% 的同齡孩子能穩定上學；在${character.country.name_zh}，同性別與年齡區間的上學率為 ${cSchoolPct}%。`,
    },
    {
      id: "cmp_electricity",
      icon: "💡",
      title_zh: "家中穩定供電率",
      country_label_zh: `${character.country.name_zh}（同收入級距）`,
      country_value: `${countryElec}%`,
      global_value: `${gElec}%`,
      note_zh: `在 ${tierLabel} 家庭中，${character.country.name_zh}約有 ${countryElec}% 家庭有穩定電力（全球兒童加權平均 ${gElec}%）。`,
    },
    {
      id: "cmp_water",
      icon: "💧",
      title_zh: "安全飲用水普及率",
      country_label_zh: `${character.country.name_zh}（同收入級距）`,
      country_value: `${countryWater}%`,
      global_value: `${gWater}%`,
      note_zh: `在${character.country.name_zh}同級距家庭中，約 ${countryWater}% 能取得安全飲用水（全球兒童加權平均 ${gWater}%）。`,
    },
  ];
}
