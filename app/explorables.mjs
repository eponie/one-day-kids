/**
 * explorables.mjs
 * Generates 2–3 dynamic, context-sensitive explorable items per time slot
 * grounded in visual_dollar_street.json, sub_region, religion, climate_geo_tag,
 * urban_rural, ppp_tier, outcomes, and infrastructure.
 */

const WEATHER_PRESETS = {
  tropical_wet: {
    early_morning: { icon: "🌧️", name_zh: "晨間熱帶微雨", sensory_zh: "屋簷滴著細細雨珠，空氣濕潤又帶著青草與泥土的清香。", enc_zh: "熱帶濕潤地區清晨常有陣雨，雨後空氣涼爽，大家會趁太陽還沒曬熱前趕快出門。" },
    morning: { icon: "🌴", name_zh: "濕潤陽光與棕櫚風", sensory_zh: "雲層散開後陽光灑在濕漉漉的路面，棕櫚葉被風吹得沙沙響。", enc_zh: "雨停後的熱帶上午陽光充足，水氣蒸發很快，街邊與田埂很快就熱鬧起來。" },
    noon: { icon: "☀️", name_zh: "正午悶熱樹蔭", sensory_zh: "太陽高掛在頭頂，大樹與屋簷下的陰涼處成了大家最愛躲的地方。", enc_zh: "熱帶正午氣溫較高，學校和市場常會放慢腳步，等午後稍微涼爽再繼續活動。" },
    afternoon: { icon: "🌦️", name_zh: "午後對流陣雨", sensory_zh: "天空忽然飄來厚厚烏雲，嘩啦啦的午後雷陣雨替大地降溫。", enc_zh: "熱帶午後常出現短暫又痛快的雷陣雨，孩子們喜歡聽雨聲打在鐵皮或樹葉上的節奏。" },
    evening: { icon: "🌙", name_zh: "暖夜蟲鳴微風", sensory_zh: "太陽下山後暑氣漸消，草叢裡傳來此起彼落的蛙鳴與蟲叫聲。", enc_zh: "熱帶夜晚依然溫暖，許多家庭會在門廊或院子乘涼聊天，享受一天最輕鬆的時刻。" },
  },
  tropical_dry: {
    early_morning: { icon: "🌅", name_zh: "金色晨光微風", sensory_zh: "清晨微風帶著一點乾爽沙塵，太陽剛從平坦的地平線升起。", enc_zh: "熱帶乾濕季的清晨是一天最涼爽的時段，大家常趁此時取水、打掃或趕路。" },
    morning: { icon: "🌤️", name_zh: "明亮乾爽的上午", sensory_zh: "天空藍得沒有一絲雜質，金合歡樹下灑落著斑駁的樹影。", enc_zh: "乾季陽光強烈但空氣乾燥，走在路上只要戴頂帽子或走在樹蔭下就不會太悶熱。" },
    noon: { icon: "🌞", name_zh: "乾燥炙熱的正午", sensory_zh: "正午空氣熱騰騰的，遠處地面像在閃閃發光，大家都躲進屋簷陰影。", enc_zh: "在乾燥氣候裡，中午補充水分非常重要，許多人會喝一口涼水休息一會兒。" },
    afternoon: { icon: "🌬️", name_zh: "揚起塵土的午後風", sensory_zh: "下午吹起暖暖的陣風，路邊乾草跟著搖晃，太陽慢慢往西邊傾斜。", enc_zh: "午後的微風提醒大家一天快過一半了，牧童與學生也準備各自回家。" },
    evening: { icon: "✨", name_zh: "滿天星斗的乾燥夜", sensory_zh: "乾燥的空氣讓夜空特別清澈，抬頭就能看見滿滿閃亮的星星。", enc_zh: "沒有雲層遮擋的乾燥夜晚，氣溫降得很快，星空常成為大家睡前最美的風景。" },
  },
  arid: {
    early_morning: { icon: "🏜️", name_zh: "沙漠清晨涼意", sensory_zh: "天剛亮時沙漠空氣還帶著涼意，淺沙色牆面染上溫柔的粉橘色。", enc_zh: "沙漠地區日夜溫差很大，清晨涼爽宜人，是一天中最適合戶外活動的時候。" },
    morning: { icon: "☀️", name_zh: "清亮刺眼的日光", sensory_zh: "陽光筆直照進窄巷，白色與沙色房屋把刺眼的光線反射得亮晶晶。", enc_zh: "乾旱地區的房屋常設計成厚牆小窗，能把酷熱的陽光擋在外面，讓屋裡保持涼快。" },
    noon: { icon: "⛱️", name_zh: "陰涼拱門下的午休", sensory_zh: "正午太陽火辣辣的，大家躲在厚牆陰影或棗椰樹下喝水乘涼。", enc_zh: "沙漠正午幾乎沒有人在烈日下奔跑，許多商店和學校會配合高溫安排午間休息。" },
    afternoon: { icon: "💨", name_zh: "午後沙風與長影", sensory_zh: "下午的風吹過沙地發出沙沙聲，建築物的影子慢慢拉長了。", enc_zh: "太陽西斜後熱氣漸退，巷弄與市場又重新湧現交談聲與腳步聲。" },
    evening: { icon: "🌌", name_zh: "清冷寂靜的沙漠夜", sensory_zh: "太陽一落山，風就變得涼颼颼的，家裡開始準備熱騰騰的晚餐。", enc_zh: "沙漠夜晚溫度下降很快，大家會披上薄毯或聚在屋裡喝熱茶暖身。" },
  },
  temperate: {
    early_morning: { icon: "🌫️", name_zh: "溫帶清晨薄霧", sensory_zh: "清晨空氣清涼帶著薄霧，呼吸時感覺得到草木與露水的味道。", enc_zh: "溫帶地區早晨常常帶著微涼霧氣，出門時多加一件薄外套會舒服許多。" },
    morning: { icon: "⛅", name_zh: "和煦的上午陽光", sensory_zh: "陽光穿過淡淡白雲灑在人行道與田野上，氣溫不冷不熱剛剛好。", enc_zh: "溫和舒適的上午天氣，讓孩子們無論在操場跑步或教室上課都很有精神。" },
    noon: { icon: "🌤️", name_zh: "微風輕拂的正午", sensory_zh: "樹葉在微風裡輕輕沙沙響，操場與庭院裡充滿明亮的午間陽光。", enc_zh: "溫帶的中午四季變化明顯，春秋季特別舒爽，是大家最喜歡在戶外吃飯的時段。" },
    afternoon: { icon: "🍂", name_zh: "斜陽與微涼下午風", sensory_zh: "下午的陽光變得金黃溫柔，風吹在臉上感覺涼涼的非常舒服。", enc_zh: "放學後的溫帶下午光影拉長，街道與公園裡常能看見孩子騎車或玩耍。" },
    evening: { icon: "🌆", name_zh: "暖黃路燈下的傍晚", sensory_zh: "天色漸漸轉成深藍色，街燈與家家戶戶的窗戶一盞盞亮起暖光。", enc_zh: "溫帶傍晚屋裡和屋外溫差變大，回到溫暖的家吃頓熱飯是一天最安心的事。" },
  },
  mediterranean: {
    early_morning: { icon: "🌊", name_zh: "清爽海風晨光", sensory_zh: "清晨帶著淡淡海鹽味與橄欖葉香氣，陽光把白牆照得閃閃發亮。", enc_zh: "地中海氣候清晨乾爽明亮，幾乎天天都能看見藍天，讓人一早心情就很好。" },
    morning: { icon: "☀️", name_zh: "地中海晴朗上午", sensory_zh: "湛藍天空下沒有半點烏雲，紅瓦屋頂與石板路看起來格外鮮明。", enc_zh: "這裡夏季乾燥少雨、陽光充沛，很適合種植橄欖、葡萄與柑橘類水果。" },
    noon: { icon: "👒", name_zh: "陽光燦爛的午間", sensory_zh: "正午太陽相當熱情，百葉窗半掩著，屋裡保留著石牆帶來的涼意。", enc_zh: "許多地中海地區在炎熱的夏天有午休習慣，等太陽沒那麼曬再出門活動。" },
    afternoon: { icon: "🌬️", name_zh: "海風吹拂的午後", sensory_zh: "午後海風吹散了中午的熱氣，樹蔭下的長椅坐起來格外涼爽。", enc_zh: "傍晚前的陽光變成溫暖的蜜糖色，廣場和巷弄裡開始有人出來散步。" },
    evening: { icon: "🌇", name_zh: "橘紅晚霞的夜晚", sensory_zh: "海面與山坡染上橘紅色晚霞，微風吹來鄰居廚房飄出的烤餅香。", enc_zh: "地中海地區的晚餐時間通常比較晚，家人喜歡在涼爽的夜晚慢慢聊天吃飯。" },
  },
  continental_cold: {
    early_morning: { icon: "❄️", name_zh: "冷冽清新的早晨", sensory_zh: "推開門就吸進一口冰涼空氣，哈氣在空中變成一團小小的白霧。", enc_zh: "大陸寒冷氣候的清晨氣溫低，孩子們出門前一定要戴上毛帽、圍巾和厚外套。" },
    morning: { icon: "🌨️", name_zh: "清冷微亮的上午", sensory_zh: "太陽雖然升起來了，但光線斜斜地照在屋頂與樹枝上，依舊冷颼颼。", enc_zh: "在寒冷地區，學校與住家都有厚實的牆壁和暖氣或火爐，讓室內保持溫暖。" },
    noon: { icon: "☀️", name_zh: "正午短暫的暖陽", sensory_zh: "正午是一天裡最暖和的時候，陽光把屋簷下的冰柱或霜雪照得發亮。", enc_zh: "高緯度或寒冷地區冬天白天特別短，大家會把握正午時段多在戶外活動一下。" },
    afternoon: { icon: "🌬️", name_zh: "寒風漸起的下午", sensory_zh: "下午三四點太陽就開始往下沉，冷風吹過樹梢發出呼呼的聲音。", enc_zh: "天黑得早讓放學回家的路顯得特別急促，大家都想快點回到暖呼呼的家裡。" },
    evening: { icon: "🕯️", name_zh: "屋內暖爐的夜晚", sensory_zh: "屋外一片冰冷寂靜，屋裡的火光或暖氣讓整個房間都變得溫暖起來。", enc_zh: "寒冷的夜晚最適合喝碗熱湯、蓋上厚棉被，在暖和的燈光下聽故事或寫作業。" },
  },
  highland: {
    early_morning: { icon: "🏔️", name_zh: "高山雲霧清晨", sensory_zh: "山谷裡飄著乳白色的晨霧，風吹過來冷冷的，遠處山峰若隱若現。", enc_zh: "高地氣候早晚溫差很大，清晨常有濃霧，牧民與學生都會披上厚實的毛織披肩。" },
    morning: { icon: "🌤️", name_zh: "清澈的高原陽光", sensory_zh: "雲霧散開後，高原的陽光格外清澈耀眼，梯田在山坡上閃著綠光。", enc_zh: "海拔高的地方空氣稀薄乾淨，太陽光雖然暖洋洋的，但風吹過來還是會覺得涼。" },
    noon: { icon: "⛅", name_zh: "山風吹拂的正午", sensory_zh: "白雲像棉花一樣幾乎伸手可及，山風帶來青草與松樹的清新味道。", enc_zh: "在高原地區生活需要好體力，許多孩子每天走山路上下學，練就了一雙健壯的腿。" },
    afternoon: { icon: "🌦️", name_zh: "山區午後變天", sensory_zh: "山頭很快聚集起灰白雲朵，氣溫一下子降下來，隨時可能飄起細雨。", enc_zh: "山區下午天氣變化很快，出門時隨身帶著防水披風或外套是最聰明的做法。" },
    evening: { icon: "🌌", name_zh: "寂靜清冷的山夜", sensory_zh: "夜幕降臨後山風變得刺骨，屋裡飄出熱湯與柴火的味道，天空星光閃爍。", enc_zh: "高地夜晚安靜又寒冷，家人聚在爐灶旁取暖吃晚餐，是一天最溫馨的時刻。" },
  },
};

function getMealForCharacter(character, slot) {
  const { country, religion, ppp_tier: tier } = character;
  const sub = country.sub_region;
  const iso = country.iso3;
  const isMuslim = religion === "muslim" || character.cultural_tags.includes("halal_diet");
  const isHinduVeg = religion === "hindu" || character.cultural_tags.includes("vegetarian_diet");

  const tierScaleDesc = {
    tier_1: "份量簡單樸實，全家常共吃同一鍋熱食，珍惜每一口糧食。",
    tier_2: "家常手藝實在，雖然菜色不多，但有熱騰騰的主食能吃飽。",
    tier_3: "餐桌上擺著主食、配菜與湯品，營養均衡又充滿家鄉味。",
    tier_4: "除了豐富主食外，還有新鮮水果、牛奶或點心可以自由挑選。",
  }[tier];

  // Specific iconic country/region/religion meals
  if (iso === "TWN") {
    if (slot === "early_morning") {
      return {
        id: "meal_twn_breakfast",
        icon: "🥞",
        name_zh: tier === "tier_1" || tier === "tier_2" ? "熱豆漿與饅頭" : "現煎蛋餅配溫豆漿",
        sensory_zh: "煎得金黃微酥的蛋餅淋上一點醬油膏，配著溫熱微甜的豆漿超暖胃。",
        encyclopedia_zh: `台灣早晨街角到處都有早餐店。${tierScaleDesc}`,
      };
    }
    return {
      id: "meal_twn_main",
      icon: "🍚",
      name_zh: "熱白飯配家常三菜一湯",
      sensory_zh: "熱騰騰的白米飯淋上肉燥或配著炒青菜與豆腐湯，香氣一下子飄滿餐桌。",
      encyclopedia_zh: `台灣家庭重視熱食與湯品，無論便當或晚餐都少不了米飯和青菜。${tierScaleDesc}`,
    };
  }

  if (iso === "JPN") {
    return {
      id: "meal_jpn_meal",
      icon: "🍙",
      name_zh: slot === "early_morning" ? "烤海苔飯糰與味噌湯" : "米飯、烤魚與蔬菜味噌湯",
      sensory_zh: "海苔包著熱米飯發出喀滋脆響，再喝一口飄著豆腐與蔥花的暖暖味噌湯。",
      encyclopedia_zh: `日本家庭注重一湯一菜的平衡，連學校營養午餐也常由學生一起分菜。${tierScaleDesc}`,
    };
  }

  if (iso === "ETH" || sub === "Eastern Africa") {
    return {
      id: "meal_east_africa_injera",
      icon: "🫓",
      name_zh: isMuslim ? "清真英杰拉酸餅與扁豆燉菜" : "英杰拉酸餅配鷹嘴豆泥",
      sensory_zh: "鬆軟帶點微酸的苔麩餅鋪在大圓盤上，用手撕一塊沾著香濃的紅扁豆醬吃。",
      encyclopedia_zh: `衣索比亞與東非許多家庭習慣用英杰拉或玉米糊，全家人圍著大盤子用手抓著分享。${tierScaleDesc}`,
    };
  }

  if (isHinduVeg && sub === "Southern Asia") {
    return {
      id: "meal_india_veg_dal",
      icon: "🍛",
      name_zh: "素食扁豆咖哩與烤餅（Dal & Roti）",
      sensory_zh: "金黃濃郁的扁豆湯散發孜然與薑黃香氣，拿著現烤麥餅沾著吃好滿足。",
      encyclopedia_zh: `南亞許多家庭奉行素食，不鏽鋼圓盤裡的扁豆與烤餅提供滿滿植物蛋白。${tierScaleDesc}`,
    };
  }

  if (isMuslim && sub === "South-Eastern Asia") {
    return {
      id: "meal_sea_halal_nasi",
      icon: "🍛",
      name_zh: "清真椰漿香料飯（Nasi Uduk）",
      sensory_zh: "帶著椰奶與香蘭葉清香的米飯，搭配小魚乾、煎蛋或炸豆腐一起入口。",
      encyclopedia_zh: `印尼與馬來西亞遵守清真飲食，餐桌不見豬肉，多以雞肉、魚類與香料調味。${tierScaleDesc}`,
    };
  }

  if (isMuslim) {
    return {
      id: "meal_halal_pilaf",
      icon: "🫓",
      name_zh: "清真香料飯與烤餅",
      sensory_zh: "熱呼呼的窯烤薄餅撕開時冒出蒸氣，配著鷹嘴豆泥或清真燉肉飯好香甜。",
      encyclopedia_zh: `全球穆斯林家庭遵守清真飲食規範，款待客人時常準備香料飯、烤餅與椰棗。${tierScaleDesc}`,
    };
  }

  if (sub === "Western Africa" || sub === "Middle Africa" || sub === "Southern Africa") {
    return {
      id: "meal_west_africa_fufu",
      icon: "🍲",
      name_zh: "木薯泥福福與番茄燉菜（Fufu / Jollof）",
      sensory_zh: "Ｑ彈溫熱的木薯泥或番茄香料飯配著濃郁燉湯，吃下去全身立刻充滿力氣。",
      encyclopedia_zh: `西非與中非各地常以木薯、山藥或大米為主食，搭配番茄、秋葵熬成的熱湯。${tierScaleDesc}`,
    };
  }

  if (sub === "Central America" || sub === "South America" || sub === "Caribbean") {
    return {
      id: "meal_latam_arepa",
      icon: "🌮",
      name_zh: "手拍玉米餅配黑豆飯（Arepa / Tortilla）",
      sensory_zh: "剛在鐵板上煎得微焦的玉米餅散發穀物甜香，夾進熱呼呼的燉黑豆與起司。",
      encyclopedia_zh: `拉丁美洲是玉米的故鄉，從墨西哥薄餅到南美厚玉米餅，都是家家戶戶的日常主食。${tierScaleDesc}`,
    };
  }

  if (
    sub === "Northern Europe" ||
    sub === "Western Europe" ||
    sub === "Southern Europe" ||
    sub === "Eastern Europe" ||
    sub === "Northern America" ||
    sub === "Australia/New Zealand"
  ) {
    return {
      id: "meal_euro_bread",
      icon: "🥖",
      name_zh: slot === "early_morning" ? "全麥麵包配起司與牛奶" : "烤麵包、馬鈴薯與燉菜",
      sensory_zh: "外皮微酥的麵包夾著奶香起司或塗上果醬，咬起來紮實又有麥香味。",
      encyclopedia_zh: `歐美與大洋洲家庭常以麵包、馬鈴薯與乳製品為主食，早餐也常見麥片與水果。${tierScaleDesc}`,
    };
  }

  if (sub === "Eastern Asia" || sub === "South-Eastern Asia") {
    return {
      id: "meal_asia_rice",
      icon: "🍚",
      name_zh: slot === "early_morning" ? "熱粥配小菜或蒸包子" : "白米飯配熱炒青菜與湯",
      sensory_zh: "碗裡冒著白色熱氣的米飯或熱粥，配上一點清脆蔬菜，簡單卻讓人安心。",
      encyclopedia_zh: `東亞與東南亞大多以稻米為主食，用筷子或湯匙把熱食一口口送進嘴裡。${tierScaleDesc}`,
    };
  }

  // Fallback (Southern Asia non-Hindu/non-Muslim, Oceania, etc.)
  return {
    id: "meal_global_staple",
    icon: "🍲",
    name_zh: "家常穀物燉菜與薄餅",
    sensory_zh: "鍋裡熬煮著軟爛的豆類與根莖蔬菜，配著烤餅吃起來溫暖又飽足。",
    encyclopedia_zh: `世界各地的家庭都會善用當地最容易種植的穀物與豆類，做出營養的一餐。${tierScaleDesc}`,
  };
}

function getBagOrGear(character, vdsData) {
  if (character.special_circumstances?.in_detention) {
    return {
      id: "gear_detention_notebook",
      icon: "📓",
      name_zh: "中心學習筆記本與文具",
      sensory_zh: "整齊的筆記本和原子筆放在課桌上，寫滿了輔導課程學到的重點與生活紀錄。",
      encyclopedia_zh: "在兒少安置中心裡，孩子們使用中心統一準備的筆記本與文具參加課程與寫信。",
    };
  }

  const tier = character.ppp_tier;
  const inSchool = character.child_outcomes.in_school;
  const childLabor = character.child_outcomes.child_labor;
  const sector = character.parents_occupation?.sector ?? "services";

  if (!inSchool && childLabor) {
    const toolBySector = {
      agriculture: {
        icon: "🧺",
        name_zh: "編織工作籃與水壺",
        sensory_zh: "粗糙的竹編籃子背起來有些磨肩膀，裡面放著擦汗布與一把小鐮刀。",
        encyclopedia_zh: "沒有去上學的農村孩子，清晨會帶著竹籃與工作用具幫忙採收或放牧。",
      },
      industry: {
        icon: "🧰",
        name_zh: "耐用帆布工作袋",
        sensory_zh: "厚實的帆布袋邊角沾著一點灰塵，裡面裝著手套、擦布與簡單的點心。",
        encyclopedia_zh: "在作坊或工地幫忙的孩子會準備結實的布袋，裝著保護雙手的工作用品。",
      },
      services: {
        icon: "🛍️",
        name_zh: "隨身工作零錢袋與記帳本",
        sensory_zh: "斜背在胸前的小布袋鼓鼓的，裡面放著找零用的銅板和寫滿數字的小紙片。",
        encyclopedia_zh: "在市場或街邊幫忙叫賣的孩子，習慣把小本子與零錢帶在身上方便算帳。",
      },
    }[sector] ?? {
      icon: "🧺",
      name_zh: "工作布袋與水壺",
      sensory_zh: "結實的布袋裡放著今天工作要用的工具與一壺水，背起來有些沉甸甸。",
      encyclopedia_zh: "全球仍有部分兒童因家計需提早工作，他們隨身攜帶的是工具而非課本。",
    };
    return { id: `gear_labor_${sector}`, ...toolBySector };
  }

  if (!inSchool) {
    return {
      id: "gear_chores_basket",
      icon: "🪣",
      name_zh: "家務提籃與小布袋",
      sensory_zh: "輕巧的提籃邊掛著一條擦手巾，隨時準備幫忙買菜、提水或照顧弟妹。",
      encyclopedia_zh: "部分孩子因為家中需要人手或交通不便，白天留在家裡分擔繁重的家務。",
    };
  }

  const vdsGear = vdsData?.layer_2_tier_rooms_and_objects?.[tier]?.objects?.school_or_work_gear;
  const bagByTier = {
    tier_1: {
      icon: "🛍️",
      name_zh: "重複使用的塑膠袋／布包書袋",
      sensory_zh: "手裡提著洗乾淨重複使用的提袋，裡面有一本捲邊的練習本和短短的鉛筆。",
      encyclopedia_zh: vdsGear?.encyclopedia_zh ?? "在極端貧困家庭，孩子常把乾淨塑膠袋或碎布縫成書袋，依然珍惜每一本筆記本。",
    },
    tier_2: {
      icon: "🎒",
      name_zh: "洗得發白的帆布書包",
      sensory_zh: "帆布書包背帶補過一針，打開拉鍊能看見包著書皮的課本與鐵鉛筆盒。",
      encyclopedia_zh: vdsGear?.encyclopedia_zh ?? "低收入家庭的書包常從哥哥姊姊手中傳承下來，洗得乾乾淨淨繼續陪著上學。",
    },
    tier_3: {
      icon: "🎒",
      name_zh: "雙肩拉鍊書包與彩色筆",
      sensory_zh: "拉鍊順暢的藍色書包有兩個夾層，裡頭整齊放著課本、水壺和一盒彩色筆。",
      encyclopedia_zh: vdsGear?.encyclopedia_zh ?? "中等收入家庭的孩子通常擁有自己的雙肩書包與完整文具，有時還有課外讀物。",
    },
    tier_4: {
      icon: "💻",
      name_zh: "護脊書包與學習平板",
      sensory_zh: "厚實透氣的護脊書包裡，除了課本與不鏽鋼水壺，還有學校用的平板電腦。",
      encyclopedia_zh: vdsGear?.encyclopedia_zh ?? "高收入家庭的孩子常使用護脊書包，除了紙本課本也常搭配數位裝置學習。",
    },
  }[tier];

  return { id: `bag_${tier}`, ...bagByTier };
}

function getDollarStreetObject(character, category, vdsData) {
  const tier = character.ppp_tier;
  const obj = vdsData?.layer_2_tier_rooms_and_objects?.[tier]?.objects?.[category];
  if (!obj) return null;

  const iconMap = {
    bed: "🛏️",
    wash_area: "🪥",
    water_source: "🚰",
    lighting: character.infrastructure.electricity ? "💡" : "🕯️",
    stove_table: "🍳",
    toys: "⚽",
  };

  let nameZh = obj.name_zh;
  let encZh = obj.encyclopedia_zh;
  let sensoryZh = `在家的角落看見${obj.name_zh}，這是我們每天生活裡最熟悉的好幫手。`;

  const isDisplaced = Boolean(character.special_circumstances?.is_displaced);

  if (isDisplaced && category === "bed") {
    nameZh = "臨時折疊床或睡墊";
    sensoryZh = "在臨時住所的角落鋪著折疊床與睡墊，雖然簡單卻能好好休息。";
    encZh = "在安置營或臨時住所裡，家庭通常使用輕便的折疊床或睡墊休息。";
  } else if (isDisplaced && category === "stove_table") {
    nameZh = "營區共用爐灶或簡易爐具";
    sensoryZh = "大家輪流在營區共用的簡易爐灶旁熱飯煮湯，空氣飄著飯菜香。";
    encZh = "在臨時安置社區裡，居民多使用共用爐灶或簡易瓦斯爐準備三餐。";
  } else if (isDisplaced && category === "lighting") {
    nameZh = "營區照明燈或手電筒";
    sensoryZh = "天黑後營區的照明燈亮起，手邊也備著小手電筒方便晚上使用。";
    encZh = "在臨時住所裡，夜晚主要依靠營區照明燈、手電筒或太陽能小燈照明。";
  } else if (category === "bed" && typeof nameZh === "string" && nameZh.includes("獨立")) {
    const sibCount = character.household?.siblings_count ?? 0;
    const hh = character.household?.structure ?? "nuclear";
    const inCare = Boolean(character.special_circumstances?.in_residential_care || hh === "orphan_or_institutional");
    const hasOwnRoom =
      tier === "tier_4" ||
      (tier === "tier_3" && sibCount <= 1 && hh !== "extended" && !inCare);
    if (!hasOwnRoom) {
      nameZh = "共用睡墊與折疊被褥";
      sensoryZh = "大家把睡墊和棉被整齊收在角落，白天騰出空間一起活動。";
      encZh = "在空間有限的家庭裡，兄弟姊妹常共用睡墊或通鋪，晚上鋪開、早上再一起收好。";
    }
  }

  if (category === "lighting" && !character.child_outcomes?.in_school && typeof encZh === "string") {
    encZh = encZh.replaceAll("寫功課", "整理東西或翻看圖畫");
  }

  if (category === "lighting" && !character.infrastructure.electricity) {
    nameZh = "太陽能小燈／煤油燈";
    sensoryZh = "沒有電燈開關，天黑後需要點起微弱的暖黃燈光，湊近一點才看得清楚字。";
  } else if (category === "lighting" && (tier === "tier_1" || tier === "tier_2")) {
    nameZh = "頭頂的省電燈泡";
    sensoryZh = "屋頂垂下一顆省電燈泡，晚上點亮後就能看清楚桌上的東西。";
  } else if (category === "lighting") {
    nameZh = "明亮的電燈與書桌檯燈";
    sensoryZh = "打開電燈與檯燈，整個房間都亮堂堂的。";
  } else if (character.special_circumstances?.is_displaced && (category === "water_source" || category === "wash_area")) {
    nameZh = "營區共用水站與儲水桶";
    sensoryZh = "大家排隊在營區的共用水站裝水洗臉，珍惜每一桶乾淨的水。";
    encZh = "在臨時安置營區裡，居民通常使用共用水站與儲水桶取水，沒有獨立的室內過濾水龍頭。";
  } else if (category === "water_source" && !character.infrastructure.safe_water) {
    nameZh = "儲水塑膠桶與取水罐";
    sensoryZh = "門邊排著兩個大塑膠水桶，裡面的水是大家一早走遠路提回來的珍貴水源。";
  }

  return {
    id: `${obj.id}_${tier}`,
    icon: iconMap[category] ?? "🏡",
    name_zh: nameZh,
    sensory_zh: sensoryZh,
    encyclopedia_zh: encZh,
  };
}

const WEATHER_BY_TODAY = {
  snowy_cold: {
    early_morning: { icon: "❄️", name_zh: "飄雪清晨寒意", sensory_zh: "推開門就看見屋簷下結著霜雪，冷空氣讓呼吸變成小小一團白霧。", enc_zh: "下雪的寒冷地區清晨氣溫低，出門前一定要戴上毛帽、圍巾和厚外套。" },
    morning: { icon: "🌨️", name_zh: "銀白雪地上午", sensory_zh: "路邊積著厚厚的白雪，踩上去發出咯吱咯吱的清脆聲響。", enc_zh: "寒冷地區冬天積雪深厚，學校與住家都會保持室內暖氣或火爐溫暖。" },
    noon: { icon: "☀️", name_zh: "雪地正午微陽", sensory_zh: "正午的陽光把雪地照得閃閃發亮，雖然還是冷，但比清晨暖和許多。", enc_zh: "寒冷地區冬天白天較短，大家會把握正午時段多在戶外活動一下。" },
    afternoon: { icon: "🌬️", name_zh: "冷冽雪風午後", sensory_zh: "下午寒風吹過雪地，樹枝上的積雪偶爾簌簌落下。", enc_zh: "天黑得早讓午後顯得特別安靜，大家都想快點回到暖呼呼的室內。" },
    evening: { icon: "🕯️", name_zh: "窗外飄雪的暖夜", sensory_zh: "屋外一片雪白寂靜，屋裡的火光或暖氣讓整個房間都變得溫暖起來。", enc_zh: "下雪的夜晚最適合喝碗熱湯、蓋上厚棉被，在暖和燈光下休息。" },
  },
  rainy: {
    early_morning: { icon: "🌧️", name_zh: "清晨細雨微涼", sensory_zh: "屋簷滴著細細雨珠，空氣濕潤又帶著泥土與青草的清香。", enc_zh: "下雨的清晨路面濕滑，出門時帶上雨傘或雨衣就能安心前進。" },
    morning: { icon: "☔", name_zh: "陣雨淅瀝的上午", sensory_zh: "雨點敲打在屋頂與樹葉上發出沙沙聲，水窪倒映著灰白天空。", enc_zh: "多雨季節裡，孩子們常穿著雨鞋或捲起褲管踩過水花去上學或幫忙。" },
    noon: { icon: "🌦️", name_zh: "雨勢轉緩的正午", sensory_zh: "中午雨勢稍微變小，屋簷下依然滴滴答答，空氣涼爽不悶熱。", enc_zh: "雨天的正午適合待在室內吃熱食，聽著雨聲休息一會兒。" },
    afternoon: { icon: "🌧️", name_zh: "午後陣雨再起", sensory_zh: "天空飄來厚厚烏雲，嘩啦啦的午後雨替大地洗得乾乾淨淨。", enc_zh: "午後陣雨常讓人放慢腳步，在屋簷下等雨停也是日常風景。" },
    evening: { icon: "🌙", name_zh: "雨夜清涼微風", sensory_zh: "夜晚雨聲漸漸停歇，微風帶著濕潤水氣，草叢傳來清脆蛙鳴。", enc_zh: "雨後的夜晚特別涼爽好睡，大家在屋裡享受安穩的晚餐時光。" },
  },
  hot_dry: {
    early_morning: { icon: "🌅", name_zh: "乾爽微涼的清晨", sensory_zh: "太陽剛從地平線升起，乾燥空氣還留著一點夜間的涼意。", enc_zh: "炎熱乾燥地區清晨最涼爽，許多家事與出門行程都會趁這時完成。" },
    morning: { icon: "☀️", name_zh: "炙熱晴朗的上午", sensory_zh: "陽光筆直照在乾燥地面上，大家都會沿著牆邊或樹蔭慢慢走。", enc_zh: "在乾燥炎熱的地方，出門戴帽與隨身帶水壺是非常重要的習慣。" },
    noon: { icon: "⛱️", name_zh: "烈日下的午間陰涼", sensory_zh: "正午太陽火辣辣的，大家躲在屋簷或厚牆陰影裡喝水乘涼。", enc_zh: "炎熱地區的正午幾乎沒有人在烈日下奔跑，大家會先午休避暑。" },
    afternoon: { icon: "💨", name_zh: "午後暖風與長影", sensory_zh: "下午吹起帶著沙塵的暖風，建築物的影子慢慢拉長了。", enc_zh: "太陽西斜後熱氣漸退，巷弄與空地又重新湧現交談與腳步聲。" },
    evening: { icon: "✨", name_zh: "星空燦爛的乾燥夜", sensory_zh: "乾燥清澈的夜空掛滿星星，太陽下山後風變得涼爽許多。", enc_zh: "乾燥地區日夜溫差大，夜晚披上薄毯在院子或屋裡休息最舒服。" },
  },
  breezy_cool: {
    early_morning: { icon: "🌫️", name_zh: "微涼清新的早晨", sensory_zh: "清晨空氣帶著淡淡涼意與薄霧，深吸一口氣覺得神清氣爽。", enc_zh: "涼爽地區早晨溫差明顯，出門時多加一件薄外套會舒服許多。" },
    morning: { icon: "⛅", name_zh: "微風拂面的上午", sensory_zh: "風輕輕吹過樹梢，陽光穿過雲層灑下來，不冷不熱剛剛好。", enc_zh: "涼爽舒適的上午天氣，無論走路或學習都讓人覺得很有精神。" },
    noon: { icon: "🌤️", name_zh: "舒爽宜人的正午", sensory_zh: "正午陽光暖暖的但風很涼，樹葉在風裡沙沙作響。", enc_zh: "這樣的涼爽正午最適合在戶外透透氣或和朋友聊聊天。" },
    afternoon: { icon: "🍂", name_zh: "斜陽與微涼午後風", sensory_zh: "午後陽光變得金黃溫柔，微風吹在臉上感覺非常舒服。", enc_zh: "微涼的午後光影拉長，街道與空地上充滿孩子們的活動聲。" },
    evening: { icon: "🌆", name_zh: "微涼入夜的燈火", sensory_zh: "入夜後氣溫降得很快，屋裡的燈光與熱食讓人覺得特別溫暖。", enc_zh: "涼爽的夜晚回到室內喝碗熱湯，是一天最安心的時刻。" },
  },
  mild_clear: {
    early_morning: { icon: "🌅", name_zh: "晴朗柔和的清晨", sensory_zh: "清晨天空透亮乾淨，柔和的晨光把屋頂與樹葉照得亮晶晶。", enc_zh: "晴朗溫和的早晨讓人一醒來就充滿好心情，空氣清新又舒服。" },
    morning: { icon: "☀️", name_zh: "陽光和煦的上午", sensory_zh: "湛藍天空飄著幾朵白雲，溫暖的陽光灑在路上。", enc_zh: "溫和晴朗的上午天氣，讓大家出門活動或學習都格外順利。" },
    noon: { icon: "🌤️", name_zh: "明亮暖和的正午", sensory_zh: "正午陽光燦爛，大樹下灑落著舒服的陰涼樹影。", enc_zh: "晴朗的正午適合好好吃頓午餐，休息一下準備下午的事。" },
    afternoon: { icon: "🌤️", name_zh: "金黃溫柔的午後", sensory_zh: "午後陽光變成溫暖的蜜糖色，微風輕輕吹過非常愜意。", enc_zh: "晴朗的午後讓人心情開朗，無論讀書或到戶外走走都很適合。" },
    evening: { icon: "🌇", name_zh: "橘紅晚霞的夜晚", sensory_zh: "太陽西沉把天空染成橘紅色，家家戶戶陸續飄出晚餐香氣。", enc_zh: "晴朗夜晚能看見溫柔的晚霞與月光，是一天最溫馨的收尾。" },
  },
};

/**
 * Generate 2–3 dynamic explorable items for a given character & time_slot.
 * @param {import("../src/engine/types.d.ts").CharacterProfile} character
 * @param {"early_morning"|"morning"|"noon"|"afternoon"|"evening"} slot
 * @param {object} vdsData - parsed visual_dollar_street.json
 * @param {object} [dayWorldState] - optional DayWorldState from dayDirector.mjs
 */
export function getExplorablesForSlot(character, rawSlot, vdsData, dayWorldState) {
  const slot = rawSlot === "afternoon_class" || rawSlot === "after_school" ? "afternoon" : rawSlot;
  const climate = character.country.climate_geo_tag ?? "temperate";
  const weatherToday = dayWorldState?.weather_today;
  const weather =
    (weatherToday && WEATHER_BY_TODAY[weatherToday]?.[slot]) ??
    WEATHER_PRESETS[climate]?.[slot] ??
    WEATHER_PRESETS.temperate[slot];

  const weatherItem = {
    id: `weather_${climate}_${slot}`,
    category: "天氣與環境",
    icon: weather.icon,
    name_zh: weather.name_zh,
    sensory_zh: weather.sensory_zh,
    encyclopedia_zh: weather.enc_zh,
  };

  if (slot === "early_morning") {
    const meal = getMealForCharacter(character, "early_morning");
    const bedOrWash = getDollarStreetObject(character, "bed", vdsData);
    return [
      weatherItem,
      { ...meal, category: "今日早餐" },
      ...(bedOrWash ? [{ ...bedOrWash, category: "生活物件" }] : []),
    ];
  }

  if (slot === "morning") {
    const bag = getBagOrGear(character, vdsData);
    const bagCat = character.special_circumstances?.in_detention
      ? "中心學習用品"
      : character.child_outcomes.in_school
        ? "我的書包"
        : "工作裝備";
    const waterOrWash = getDollarStreetObject(
      character,
      character.infrastructure.safe_water ? "wash_area" : "water_source",
      vdsData
    );
    return [
      weatherItem,
      { ...bag, category: bagCat },
      ...(waterOrWash ? [{ ...waterOrWash, category: "生活物件" }] : []),
    ];
  }

  if (slot === "noon") {
    const meal = getMealForCharacter(character, "noon");
    const stove = getDollarStreetObject(character, "stove_table", vdsData);
    return [
      weatherItem,
      { ...meal, category: "今日午餐" },
      ...(stove ? [{ ...stove, category: "廚房餐桌" }] : []),
    ];
  }

  if (rawSlot === "afternoon_class") {
    const bag = getBagOrGear(character, vdsData);
    return [
      weatherItem,
      { ...bag, category: "我的書包" },
    ];
  }

  if (slot === "afternoon") {
    const toy = getDollarStreetObject(character, "toys", vdsData);
    const water = getDollarStreetObject(character, "water_source", vdsData);
    return [
      weatherItem,
      ...(toy ? [{ ...toy, category: "玩樂時光" }] : []),
      ...(water ? [{ ...water, category: "飲水來源" }] : []),
    ];
  }

  // evening
  const dinner = getMealForCharacter(character, "evening");
  const lighting = getDollarStreetObject(character, "lighting", vdsData);
  return [
    weatherItem,
    { ...dinner, category: "今日晚餐" },
    ...(lighting ? [{ ...lighting, category: "夜晚照明" }] : []),
  ];
}
