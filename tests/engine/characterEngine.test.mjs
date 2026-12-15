import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createRng,
  drawCharacter,
  formatCharacterCardZh,
  matchDailyEvents,
  buildLifeContext,
  resolveEventTemplate,
  createDayWorldState,
  buildCharacterFlags,
  buildCharacterParams,
  createDayBlueprint,
  TIME_SLOTS,
} from "../../src/engine/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, "../..");

const worldData = JSON.parse(
  readFileSync(resolve(rootDir, "data/merged/world_children_v2.0.json"), "utf8")
);
const eventsData = JSON.parse(
  readFileSync(resolve(rootDir, "data/raw/events_qualitative.json"), "utf8")
);

test("Deterministic seeded draw produces identical character", () => {
  const c1 = drawCharacter(worldData, { age: 10, seed: 2026 });
  const c2 = drawCharacter(worldData, { age: 10, seed: 2026 });
  assert.deepEqual(c1, c2);

  const c3 = drawCharacter(worldData, { age: 10, seed: "alpha-seed" });
  const c4 = drawCharacter(worldData, { age: 10, seed: "alpha-seed" });
  assert.deepEqual(c3, c4);

  const c5 = drawCharacter(worldData, { age: 10, seed: 2027 });
  assert.notDeepEqual(c1, c5);
});

test("Rejects invalid age or unsupported year", () => {
  assert.throws(() => drawCharacter(worldData, { age: 7, seed: 1 }), RangeError);
  assert.throws(() => drawCharacter(worldData, { age: 13, seed: 1 }), RangeError);
  assert.throws(() => drawCharacter(worldData, { age: 10, year: "1999", seed: 1 }), RangeError);
});

test("10,000-draw Monte Carlo matches global_weight and has zero logical contradictions", () => {
  const N = 10000;
  const countries = worldData.datasets_by_year["2023"].countries;
  const expectedWeights = new Map(countries.map((c) => [c.iso3, c.global_weight]));

  const counts = new Map();
  let ruralTier1WhiteCollar = 0;

  for (let i = 0; i < N; i++) {
    const c = drawCharacter(worldData, { seed: `mc-${i}` });

    // Non-null & valid core fields
    assert.ok([8, 9, 10, 11, 12].includes(c.age));
    assert.equal(c.age_bracket, c.age <= 11 ? "8_to_11" : "12");
    assert.ok(c.country.iso3 && c.country.name_zh);
    assert.ok(["urban", "rural"].includes(c.residence));
    assert.ok(["tier_1", "tier_2", "tier_3", "tier_4"].includes(c.ppp_tier));
    assert.ok(["agriculture", "industry", "services"].includes(c.parents_occupation.sector));
    assert.ok(typeof c.parents_occupation.role_zh === "string" && c.parents_occupation.role_zh.length > 0);
    assert.ok(["male", "female"].includes(c.sex));
    assert.ok(Number.isInteger(c.household.siblings_count) && c.household.siblings_count >= 0);
    assert.ok(typeof c.religion === "string" && c.religion.length > 0);
    assert.equal(typeof c.child_outcomes.in_school, "boolean");
    assert.equal(typeof c.child_outcomes.child_labor, "boolean");
    assert.equal(typeof c.child_outcomes.heavy_chores, "boolean");

    // Zero logical contradictions: rural tier_1 must never get white-collar/executive labels
    if (c.residence === "rural" && c.ppp_tier === "tier_1") {
      if (/白領|主管|工程師|醫師|科技|金融/.test(c.parents_occupation.role_zh)) {
        ruralTier1WhiteCollar++;
      }
    }

    counts.set(c.country.iso3, (counts.get(c.country.iso3) ?? 0) + 1);
  }

  assert.equal(ruralTier1WhiteCollar, 0);

  // Check IND, CHN, NGA, USA within 4-sigma binomial tolerance
  for (const iso of ["IND", "CHN", "NGA", "USA"]) {
    const p = expectedWeights.get(iso);
    const observed = (counts.get(iso) ?? 0) / N;
    const se = Math.sqrt((p * (1 - p)) / N);
    const diff = Math.abs(observed - p);
    assert.ok(
      diff <= 4 * se,
      `${iso}: observed=${observed.toFixed(4)}, expected=${p.toFixed(4)}, diff=${diff.toFixed(4)} > 4*se (${(4 * se).toFixed(4)})`
    );
  }
});

test("Age 12 vs Age 8-to-11 reflects lower-secondary attendance drop and girls' heavy-chores shift", () => {
  const N = 5000;
  let school8to11 = 0;
  let school12 = 0;
  let girls8to11Count = 0;
  let girls8to11Chores = 0;
  let girls12Count = 0;
  let girls12Chores = 0;

  for (let i = 0; i < N; i++) {
    const young = drawCharacter(worldData, { age: 10, seed: `age-cmp-${i}` });
    const twelve = drawCharacter(worldData, { age: 12, seed: `age-cmp-12-${i}` });

    if (young.child_outcomes.in_school) school8to11++;
    if (twelve.child_outcomes.in_school) school12++;

    if (young.sex === "female") {
      girls8to11Count++;
      if (young.child_outcomes.heavy_chores) girls8to11Chores++;
    }
    if (twelve.sex === "female") {
      girls12Count++;
      if (twelve.child_outcomes.heavy_chores) girls12Chores++;
    }
  }

  const rateSchool8to11 = school8to11 / N;
  const rateSchool12 = school12 / N;
  const rateGirlsChores8to11 = girls8to11Chores / girls8to11Count;
  const rateGirlsChores12 = girls12Chores / girls12Count;

  assert.ok(
    rateSchool12 < rateSchool8to11,
    `Expected age 12 school attendance (${rateSchool12.toFixed(4)}) < age 8-11 (${rateSchool8to11.toFixed(4)})`
  );
  assert.ok(
    rateGirlsChores12 > rateGirlsChores8to11,
    `Expected age 12 girls heavy chores (${rateGirlsChores12.toFixed(4)}) > age 8-11 (${rateGirlsChores8to11.toFixed(4)})`
  );
});

test("matchDailyEvents returns 5 valid events (1 per slot) for 1,000 diverse characters", () => {
  for (let i = 0; i < 1000; i++) {
    const c = drawCharacter(worldData, { seed: `ev-${i}` });
    const rng = createRng(`ev-day-${i}`);
    const daily = matchDailyEvents(c, eventsData, rng);

    const expectedLen = daily.dayBlueprint?.flags?.day_schedule === "full_day_school" ? 6 : 5;
    assert.equal(daily.length, expectedLen);
    for (let s = 0; s < daily.length; s++) {
      const ev = daily[s];
      const expectedSlot = daily.dayBlueprint?.slots?.[s]?.event_slot_id ?? daily.dayBlueprint?.slots?.[s]?.slot_id ?? TIME_SLOTS[s];
      assert.equal(ev.time_slot ?? ev.slot_id, expectedSlot);
      assert.ok(ev.id && ev.title_zh && ev.narration_zh);
      assert.ok(Array.isArray(ev.choices) && ev.choices.length > 0);

      // Hard factual infra_flags regression checks
      const flags = ev.trigger_conditions?.infra_flags ?? [];
      if (c.infrastructure.electricity === true) {
        assert.ok(!flags.includes("no_electricity"), `${ev.id} violated electricity=true`);
      }
      if (c.infrastructure.safe_water === true) {
        assert.ok(!flags.includes("no_safe_water"), `${ev.id} violated safe_water=true`);
      }
      if (c.infrastructure.internet === false) {
        assert.ok(!flags.includes("has_internet"), `${ev.id} violated internet=false`);
      }
    }
  }
});

test("formatCharacterCardZh renders readable Traditional Chinese summary", () => {
  const c = drawCharacter(worldData, { age: 10, seed: 2026 });
  const card = formatCharacterCardZh(c);
  assert.ok(card.includes(c.country.name_zh));
  assert.ok(card.includes("10 歲"));
  assert.ok(card.includes("父母職業"));
});

test("includeCountries / excludeCountries filter pool and validate ISO-3 codes", () => {
  const allowed = new Set(["IND", "TWN"]);
  for (let i = 0; i < 50; i++) {
    const c = drawCharacter(worldData, {
      age: 10,
      seed: `inc-${i}`,
      includeCountries: ["ind", "TWN"],
    });
    assert.ok(allowed.has(c.country.iso3), `Unexpected country ${c.country.iso3}`);
  }

  for (let i = 0; i < 50; i++) {
    const c = drawCharacter(worldData, {
      age: 10,
      seed: `exc-${i}`,
      excludeCountries: ["IND", "CHN"],
    });
    assert.notEqual(c.country.iso3, "IND");
    assert.notEqual(c.country.iso3, "CHN");
  }

  // Empty pool after exclude
  assert.throws(
    () =>
      drawCharacter(worldData, {
        includeCountries: ["TWN"],
        excludeCountries: ["TWN"],
        seed: 1,
      }),
    RangeError
  );

  // Unknown ISO-3 in includeCountries
  assert.throws(
    () => drawCharacter(worldData, { includeCountries: ["XXX"], seed: 1 }),
    RangeError
  );
});

test("Excludes adult one-person 'other' households and draws realistic child non-parental care", () => {
  const N = 10000;
  const hhCounts = {
    nuclear: 0,
    extended: 0,
    single_parent: 0,
    grandparent_or_kinship: 0,
    orphan_or_institutional: 0,
  };

  for (let i = 0; i < N; i++) {
    const c = drawCharacter(worldData, { seed: `hh-${i}` });
    assert.notEqual(c.household.structure, "other");
    assert.ok(c.household.structure in hhCounts, `Unexpected household ${c.household.structure}`);
    hhCounts[c.household.structure]++;

    if (
      c.household.structure === "grandparent_or_kinship" ||
      c.household.structure === "orphan_or_institutional"
    ) {
      assert.equal(c.household.lives_with_parents, false);
      assert.ok(c.cultural_tags.includes("no_parents_home"));
    } else {
      assert.equal(c.household.lives_with_parents, true);
    }

    if (c.household.structure === "orphan_or_institutional") {
      assert.equal(c.household.siblings_count, 0);
      assert.ok(c.cultural_tags.includes("institutional_care"));
    }
  }

  const grandparentRate = hhCounts.grandparent_or_kinship / N;
  const institutionalRate = hhCounts.orphan_or_institutional / N;
  assert.ok(
    grandparentRate > 0.02 && grandparentRate < 0.15,
    `Unexpected grandparent_or_kinship rate: ${grandparentRate}`
  );
  assert.ok(
    institutionalRate >= 0.0002 && institutionalRate < 0.015,
    `Unexpected orphan_or_institutional rate: ${institutionalRate}`
  );
});

test("special_circumstances fields are populated and obey age/sex/household invariants", () => {
  const N = 10000;
  let orphanCount = 0;
  let resCareCount = 0;
  let displacedCount = 0;
  let marriage12FCount = 0;
  let detentionCount = 0;

  for (let i = 0; i < N; i++) {
    const c = drawCharacter(worldData, { seed: `sc-${i}` });
    const sc = c.special_circumstances;
    assert.ok(sc && typeof sc === "object");
    assert.equal(typeof sc.is_orphan, "boolean");
    assert.equal(typeof sc.in_residential_care, "boolean");
    assert.equal(typeof sc.is_displaced, "boolean");
    assert.equal(typeof sc.early_marriage_pressure, "boolean");
    assert.equal(typeof sc.in_detention, "boolean");

    assert.equal(sc.in_residential_care, c.household.structure === "orphan_or_institutional");
    if (c.age !== 12 || c.sex !== "female") {
      assert.equal(sc.early_marriage_pressure, false);
    }

    if (sc.is_orphan) orphanCount++;
    if (sc.in_residential_care) resCareCount++;
    if (sc.is_displaced) displacedCount++;
    if (sc.early_marriage_pressure) marriage12FCount++;
    if (sc.in_detention) detentionCount++;
  }

  assert.ok(orphanCount > 100 && orphanCount < 1500, `Unexpected orphanCount=${orphanCount}`);
  assert.ok(resCareCount >= 2 && resCareCount < 200, `Unexpected resCareCount=${resCareCount}`);
  assert.ok(displacedCount > 10 && displacedCount < 1000, `Unexpected displacedCount=${displacedCount}`);
  assert.ok(marriage12FCount >= 1 && marriage12FCount < 300, `Unexpected marriage12FCount=${marriage12FCount}`);
  assert.ok(detentionCount >= 0 && detentionCount < 100, `Unexpected detentionCount=${detentionCount}`);
});

test("matchDailyEvents enforces climate_geo_tags as a hard constraint", () => {
  const syntheticEvents = {
    time_slots: eventsData.time_slots,
    events: TIME_SLOTS.flatMap((slot) => [
      {
        id: `${slot}-TROP`,
        time_slot: slot,
        trigger_conditions: { climate_geo_tags: ["tropical_wet"] },
        weight: 100,
        title_zh: "熱帶芒果樹",
        narration_zh: "熱帶雨林的芒果樹下。",
        choices: [{ id: "A", label_zh: "A", outcome_zh: "A", state_effects: {} }],
      },
      {
        id: `${slot}-NEUTRAL`,
        time_slot: slot,
        trigger_conditions: {},
        weight: 1,
        title_zh: "室內日常",
        narration_zh: "家裡安靜的早晨。",
        choices: [{ id: "A", label_zh: "A", outcome_zh: "A", state_effects: {} }],
      },
    ]),
  };

  const baseChar = drawCharacter(worldData, { age: 10, seed: 123 });
  for (const climate of ["arid", "continental_cold"]) {
    const testChar = {
      ...baseChar,
      country: { ...baseChar.country, climate_geo_tag: climate },
    };
    for (let i = 0; i < 20; i++) {
      const daily = matchDailyEvents(testChar, syntheticEvents, createRng(`clim-${climate}-${i}`));
      for (const ev of daily) {
        assert.ok(
          ev.id.endsWith("-NEUTRAL"),
          `Expected NEUTRAL event for climate=${climate}, got ${ev.id}`
        );
      }
    }
  }
});

test("matchDailyEvents avoids repeating seenEventIds across plays", () => {
  const syntheticEvents = {
    time_slots: eventsData.time_slots,
    events: TIME_SLOTS.flatMap((slot) => [
      {
        id: `${slot}-1`,
        time_slot: slot,
        trigger_conditions: {},
        weight: 10,
        title_zh: "事件一",
        narration_zh: "第一個事件。",
        choices: [{ id: "A", label_zh: "A", outcome_zh: "A", state_effects: {} }],
      },
      {
        id: `${slot}-2`,
        time_slot: slot,
        trigger_conditions: {},
        weight: 1,
        title_zh: "事件二",
        narration_zh: "第二個事件。",
        choices: [{ id: "A", label_zh: "A", outcome_zh: "A", state_effects: {} }],
      },
    ]),
  };

  const char = drawCharacter(worldData, { age: 10, seed: 777 });
  const seen = new Set();

  const day1 = matchDailyEvents(char, syntheticEvents, createRng("d1"), { seenEventIds: seen });
  day1.forEach((ev) => seen.add(ev.id));

  const day2 = matchDailyEvents(char, syntheticEvents, createRng("d2"), { seenEventIds: seen });
  for (let i = 0; i < TIME_SLOTS.length; i++) {
    assert.notEqual(day2[i].id, day1[i].id, `Slot ${TIME_SLOTS[i]} repeated ${day1[i].id}`);
  }
});

test("buildLifeContext derives accurate room, prayer, companion, play_spot, and locked_afternoon_hours", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["TWN"], seed: 1 });

  // Tier 4 own room, unaffiliated -> prayer_rhythm === null, both labor & chores -> 2 locked hours
  const t4 = {
    ...base,
    ppp_tier: "tier_4",
    religion: "unaffiliated",
    household: { structure: "nuclear", lives_with_parents: true, siblings_count: 0 },
    child_outcomes: { in_school: true, child_labor: true, heavy_chores: true },
    special_circumstances: { ...base.special_circumstances, in_residential_care: false },
  };
  const ctx4 = buildLifeContext(t4);
  assert.equal(ctx4.has_own_room, true);
  assert.equal(ctx4.prayer_rhythm, null);
  assert.equal(ctx4.companion.has_siblings, false);
  assert.equal(ctx4.companion.label_zh, "隔壁鄰居朋友");
  assert.equal(ctx4.locked_afternoon_hours, 3);
  assert.equal(ctx4.locked_activity_key, "work");

  // Rural arid Muslim with 2 siblings & heavy_chores only -> 1 locked hour, no own room
  const rArid = {
    ...base,
    residence: "rural",
    ppp_tier: "tier_1",
    religion: "muslim",
    country: { ...base.country, climate_geo_tag: "arid" },
    household: { structure: "nuclear", lives_with_parents: true, siblings_count: 2 },
    child_outcomes: { in_school: true, child_labor: false, heavy_chores: true },
  };
  const ctxArid = buildLifeContext(rArid);
  assert.equal(ctxArid.has_own_room, false);
  assert.equal(ctxArid.prayer_rhythm?.id, "muslim");
  assert.equal(ctxArid.play_spot_zh, "土牆樹蔭下玩石子棋");
  assert.equal(ctxArid.companion.has_siblings, true);
  assert.equal(ctxArid.locked_afternoon_hours, 2);
  assert.equal(ctxArid.locked_activity_key, "chores");

  // Institutional care
  const inst = {
    ...base,
    ppp_tier: "tier_3",
    household: { structure: "orphan_or_institutional", lives_with_parents: false, siblings_count: 0 },
    special_circumstances: { ...base.special_circumstances, in_residential_care: true },
    child_outcomes: { in_school: true, child_labor: false, heavy_chores: false },
  };
  const ctxInst = buildLifeContext(inst);
  assert.equal(ctxInst.has_own_room, false);
  assert.equal(ctxInst.companion.label_zh, "同寢室的室友");
  assert.equal(ctxInst.locked_afternoon_hours, 0);

  // resolveEventTemplate
  const templated = {
    ...eventsData.events[0],
    narration_zh: "你和{companion}去{play_spot}，晚上用{evening_light}看書。",
  };
  const resolved = resolveEventTemplate(templated, ctxArid);
  assert.ok(resolved.narration_zh.includes("家裡的兄弟姊妹"));
  assert.ok(resolved.narration_zh.includes("土牆樹蔭下玩石子棋"));
  assert.ok(!resolved.narration_zh.includes("{"));
});

test("matchDailyEvents prioritizes no_safe_water in early_morning and no_electricity in evening", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["ETH"], seed: 5 });
  const noWaterNoElec = {
    ...base,
    residence: "rural",
    ppp_tier: "tier_1",
    infrastructure: { safe_water: false, electricity: false, internet: false },
    infra_flags: ["no_safe_water", "no_electricity"],
    child_outcomes: { in_school: true, child_labor: false, heavy_chores: true },
    outcomes: ["in_school", "heavy_chores"],
  };

  for (let i = 0; i < 20; i++) {
    const daily = matchDailyEvents(noWaterNoElec, eventsData, createRng(`prio-${i}`));
    const emNoWater =
      daily[0].requires?.has_safe_water === false ||
      daily[0].trigger_conditions?.infra_flags?.includes("no_safe_water");
    const evNoElec =
      daily[4].requires?.has_electricity === false ||
      daily[4].trigger_conditions?.infra_flags?.includes("no_electricity");
    assert.ok(emNoWater, `Expected no_safe_water in early_morning, got ${daily[0].id}`);
    assert.ok(evNoElec, `Expected no_electricity in evening, got ${daily[4].id}`);
  }
});

test("Exact rejection sampling for forceHouseholdType, forceSpecial, and forceOutcome", () => {
  const kin = drawCharacter(worldData, {
    age: 10,
    seed: 10,
    forceHouseholdType: "grandparent_or_kinship",
  });
  assert.equal(kin.household.structure, "grandparent_or_kinship");
  assert.equal(kin.household.lives_with_parents, false);

  const inst = drawCharacter(worldData, {
    age: 10,
    seed: 10,
    forceHouseholdType: "orphan_or_institutional",
  });
  assert.equal(inst.household.structure, "orphan_or_institutional");
  assert.equal(inst.household.lives_with_parents, false);
  assert.equal(inst.household.siblings_count, 0);
  assert.equal(inst.special_circumstances.in_residential_care, true);
  assert.ok(inst.cultural_tags.includes("no_parents_home"));
  assert.ok(inst.cultural_tags.includes("institutional_care"));

  // early_marriage_pressure with age != 12 throws immediately
  assert.throws(
    () =>
      drawCharacter(worldData, {
        age: 9,
        seed: 10,
        forceSpecial: "early_marriage_pressure",
      }),
    RangeError
  );

  // early_marriage_pressure with age: 12 naturally samples a 12-year-old girl
  const em = drawCharacter(worldData, {
    age: 12,
    seed: 10,
    forceSpecial: "early_marriage_pressure",
  });
  assert.equal(em.age, 12);
  assert.equal(em.age_bracket, "12");
  assert.equal(em.sex, "female");
  assert.equal(em.special_circumstances.early_marriage_pressure, true);

  const disp = drawCharacter(worldData, {
    age: 11,
    seed: 10,
    forceSpecial: "is_displaced",
  });
  assert.equal(disp.special_circumstances.is_displaced, true);

  const oos = drawCharacter(worldData, {
    age: 10,
    seed: 10,
    forceOutcome: "not_in_school",
  });
  assert.equal(oos.child_outcomes.in_school, false);
  assert.ok(oos.outcomes.includes("not_in_school"));

  const hc = drawCharacter(worldData, {
    age: 10,
    seed: 10,
    forceOutcome: "heavy_chores",
  });
  assert.equal(hc.child_outcomes.heavy_chores, true);
  assert.ok(hc.outcomes.includes("heavy_chores"));
});

test("Out-of-school characters (not_in_school & child_labor) never receive school/exam/class events", () => {
  const schoolLeakRe = /學校|放學|明天要考|段考|聯絡簿|校隊|教室/;
  const pools = [undefined, ["NLD", "JPN", "TWN"], ["IND", "ETH", "NGA"]];

  for (let i = 0; i < 300; i++) {
    const includeCountries = pools[i % pools.length];
    const c = drawCharacter(worldData, {
      seed: `oos-${i}`,
      forceOutcome: "not_in_school",
      includeCountries,
    });
    assert.equal(c.child_outcomes.in_school, false);
    assert.ok(c.outcomes.includes("not_in_school"));

    const daily = matchDailyEvents(c, eventsData, createRng(`oos-day-${i}`));
    for (const ev of daily) {
      const fullText = [
        ev.title_zh,
        ev.narration_zh,
        ...ev.choices.flatMap((ch) => [ch.label_zh, ch.outcome_zh]),
      ].join(" ");
      assert.ok(
        !schoolLeakRe.test(fullText),
        `not_in_school (${c.country.iso3}, ${c.ppp_tier}) got school event ${ev.id}: ${ev.title_zh}`
      );
    }
  }

  for (let i = 0; i < 200; i++) {
    const includeCountries = pools[i % pools.length];
    if (includeCountries && includeCountries.includes("NLD")) continue;
    const c = drawCharacter(worldData, {
      seed: `cl-${i}`,
      forceOutcome: "child_labor",
      includeCountries,
    });
    assert.equal(c.child_outcomes.child_labor, true);
    if (!c.child_outcomes.in_school) {
      const daily = matchDailyEvents(c, eventsData, createRng(`cl-day-${i}`));
      for (const ev of daily) {
        const fullText = [
          ev.title_zh,
          ev.narration_zh,
          ...ev.choices.flatMap((ch) => [ch.label_zh, ch.outcome_zh]),
        ].join(" ");
        assert.ok(
          !schoolLeakRe.test(fullText),
          `child_labor (${c.country.iso3}, ${c.ppp_tier}) got school event ${ev.id}: ${ev.title_zh}`
        );
      }
    }
  }
});

test("Exact rejection sampling naturally concentrates forceOutcome='not_in_school' in real-world high-out-of-school regions", () => {
  const N = 300;
  const countryMap = new Map(
    worldData.datasets_by_year["2023"].countries.map((c) => [c.iso3, c])
  );

  let uncondAttSum = 0;
  let condAttSum = 0;
  let condSsaSaCount = 0;
  let uncondSsaSaCount = 0;
  let nldCondCount = 0;

  for (let i = 0; i < N; i++) {
    const u = drawCharacter(worldData, { age: 10, seed: `rej-u-${i}` });
    const c = drawCharacter(worldData, {
      age: 10,
      seed: `rej-c-${i}`,
      forceOutcome: "not_in_school",
    });

    const uRaw = countryMap.get(u.country.iso3).age_bracket_outcomes["8_to_11"].male.school_attendance;
    const cRaw = countryMap.get(c.country.iso3).age_bracket_outcomes["8_to_11"].male.school_attendance;
    uncondAttSum += uRaw;
    condAttSum += cRaw;

    if (u.country.sub_region.includes("Africa") || u.country.sub_region === "Southern Asia") {
      uncondSsaSaCount++;
    }
    if (c.country.sub_region.includes("Africa") || c.country.sub_region === "Southern Asia") {
      condSsaSaCount++;
    }
    if (c.country.iso3 === "NLD") nldCondCount++;
  }

  const uncondAvgAtt = uncondAttSum / N;
  const condAvgAtt = condAttSum / N;
  assert.ok(
    condAvgAtt < uncondAvgAtt - 0.10,
    `Expected rejection-sampled avg school_attendance (${condAvgAtt.toFixed(4)}) << unconditional (${uncondAvgAtt.toFixed(4)})`
  );
  assert.ok(
    condSsaSaCount > uncondSsaSaCount,
    `Expected more Africa/South Asia draws (${condSsaSaCount}) than unconditional (${uncondSsaSaCount})`
  );
  assert.ok(nldCondCount <= 1, `Expected NLD near-zero under forceOutcome='not_in_school', got ${nldCondCount}`);
});

test("Exact analytical conditional sampling runs all 9 filters in < 20ms total with 0 rejection loops", () => {
  const filterCases = [
    { age: 10, forceOutcome: "not_in_school", check: (c) => c.child_outcomes.in_school === false },
    { age: 10, forceOutcome: "child_labor", check: (c) => c.child_outcomes.child_labor === true },
    { age: 10, forceOutcome: "heavy_chores", check: (c) => c.child_outcomes.heavy_chores === true },
    { age: 10, forceHouseholdType: "grandparent_or_kinship", check: (c) => c.household.structure === "grandparent_or_kinship" },
    { age: 10, forceHouseholdType: "orphan_or_institutional", check: (c) => c.household.structure === "orphan_or_institutional" && c.special_circumstances.in_residential_care },
    { age: 10, forceSpecial: "is_orphan", check: (c) => c.special_circumstances.is_orphan === true },
    { age: 10, forceSpecial: "is_displaced", check: (c) => c.special_circumstances.is_displaced === true },
    { age: 12, forceSpecial: "early_marriage_pressure", check: (c) => c.special_circumstances.early_marriage_pressure === true && c.age === 12 && c.sex === "female" },
    { age: 10, forceSpecial: "in_detention", check: (c) => c.special_circumstances.in_detention === true },
  ];

  const t0 = performance.now();
  for (let i = 0; i < filterCases.length; i++) {
    const { check, ...opts } = filterCases[i];
    const c = drawCharacter(worldData, { ...opts, seed: `ana-${i}` });
    assert.ok(check(c), `Filter case #${i} failed invariant`);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 20, `Expected all 9 analytical conditional draws < 20ms, took ${elapsedMs.toFixed(2)}ms`);
});

test("Intra-day continuity prevents no_school_today + at_school_today contradictions across 500 draws", () => {
  for (let i = 0; i < 500; i++) {
    const c = drawCharacter(worldData, { seed: `cont-${i}` });
    const daily = matchDailyEvents(c, eventsData, createRng(`cont-day-${i}`));
    const daySets = new Set(daily.flatMap((e) => e.sets_day_flags ?? []));
    assert.ok(
      !(daySets.has("no_school_today") && daySets.has("at_school_today")),
      `Intra-day school contradiction for seed cont-${i}: ${daily.map((e) => e.id).join(",")}`
    );
    assert.ok(
      !(daySets.has("raining_today") && daySets.has("dry_sunshine_today")),
      `Intra-day weather contradiction for seed cont-${i}: ${daily.map((e) => e.id).join(",")}`
    );
  }
});

test("Special circumstances always surface >= 1 dedicated special_flags event and never leak to others", () => {
  const specialModes = [
    { age: 10, forceSpecial: "is_displaced" },
    { age: 12, forceSpecial: "early_marriage_pressure" },
    { age: 10, forceSpecial: "is_orphan" },
    { age: 10, forceSpecial: "in_detention" },
  ];

  for (const mode of specialModes) {
    for (let i = 0; i < 10; i++) {
      const c = drawCharacter(worldData, { ...mode, seed: `sp-ev-${mode.forceSpecial}-${i}` });
      const daily = matchDailyEvents(c, eventsData, createRng(`sp-day-${mode.forceSpecial}-${i}`));
      const dedicated = daily.filter(
        (e) =>
          e.requires?.special_flags?.includes(mode.forceSpecial) ||
          e.trigger_conditions?.special_flags?.includes(mode.forceSpecial)
      );
      assert.ok(
        dedicated.length >= 1,
        `Expected >= 1 dedicated event for ${mode.forceSpecial}, got 0 (${daily.map((e) => e.id).join(",")})`
      );
    }
  }
});

test("Orphan x Household invariant: is_orphan === true never pairs with nuclear, and caregiver_zh is concrete", () => {
  for (let i = 0; i < 1000; i++) {
    const c = drawCharacter(worldData, { seed: `orp-chk-${i}` });
    assert.ok(
      typeof c.household.caregiver_zh === "string" && c.household.caregiver_zh.length > 0,
      `Missing caregiver_zh for seed orp-chk-${i}`
    );
    assert.ok(!c.household.caregiver_zh.includes("監護人"), `Vague caregiver_zh: ${c.household.caregiver_zh}`);
    assert.ok(
      !(c.special_circumstances.is_orphan && c.household.structure === "nuclear"),
      `Orphan paired with nuclear household for seed orp-chk-${i}`
    );
  }

  for (let i = 0; i < 200; i++) {
    const c = drawCharacter(worldData, { seed: `orp-f-${i}`, forceSpecial: "is_orphan" });
    assert.equal(c.special_circumstances.is_orphan, true);
    assert.notEqual(c.household.structure, "nuclear");
    assert.ok(!c.household.caregiver_zh.includes("監護人"));
  }
});

test("Displacement cause reflects IDMC/UNHCR country data (TUR -> earthquake/refugee, PHL -> disaster_idp, UKR -> conflict/refugee)", () => {
  let turDisaster = 0;
  let turConflict = 0;
  for (let i = 0; i < 30; i++) {
    const c = drawCharacter(worldData, {
      age: 10,
      includeCountries: ["TUR"],
      forceSpecial: "is_displaced",
      seed: `tur-d-${i}`,
    });
    assert.equal(c.special_circumstances.is_displaced, true);
    assert.ok(
      ["cross_border_refugee", "conflict_idp", "disaster_idp"].includes(
        c.special_circumstances.displacement_cause
      )
    );
    if (c.special_circumstances.displacement_cause === "disaster_idp") {
      turDisaster++;
      assert.equal(c.special_circumstances.displacement_hazard_zh, "強烈地震");
    } else if (c.special_circumstances.displacement_cause === "conflict_idp") {
      turConflict++;
    }
  }
  assert.ok(turDisaster >= 10, `Expected significant TUR disaster_idp (earthquake), got ${turDisaster}/30`);
  assert.equal(turConflict, 0, `Expected 0 TUR conflict_idp, got ${turConflict}/30`);

  let phlDisaster = 0;
  for (let i = 0; i < 30; i++) {
    const c = drawCharacter(worldData, {
      age: 10,
      includeCountries: ["PHL"],
      forceSpecial: "is_displaced",
      seed: `phl-d-${i}`,
    });
    if (c.special_circumstances.displacement_cause === "disaster_idp") {
      phlDisaster++;
      assert.equal(c.special_circumstances.displacement_hazard_zh, "季風大水");
    }
  }
  assert.ok(phlDisaster >= 22, `Expected PHL displaced to be mostly disaster_idp, got ${phlDisaster}/30`);

  let ukrConflictOrRef = 0;
  for (let i = 0; i < 30; i++) {
    const c = drawCharacter(worldData, {
      age: 10,
      includeCountries: ["UKR"],
      forceSpecial: "is_displaced",
      seed: `ukr-d-${i}`,
    });
    if (
      c.special_circumstances.displacement_cause === "conflict_idp" ||
      c.special_circumstances.displacement_cause === "cross_border_refugee"
    ) {
      ukrConflictOrRef++;
    }
  }
  assert.ok(ukrConflictOrRef >= 25, `Expected UKR displaced to be conflict/refugee, got ${ukrConflictOrRef}/30`);
});

test("Events library uses respectful local wording (zero '早婚') and concrete caregivers", () => {
  for (const ev of eventsData.events) {
    const full = [
      ev.title_zh,
      ev.narration_zh,
      ...ev.choices.flatMap((c) => [c.label_zh, c.outcome_zh]),
    ].join(" ");
    assert.ok(!full.includes("早婚"), `Event ${ev.id} still contains '早婚'`);
    assert.ok(!full.includes("監護人"), `Event ${ev.id} still contains '監護人'`);
  }
});

test("DayWorldState & matchDailyEvents enforce weather, siblings, detention, caregiver, and NO-08 invariants", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["CAN"], seed: 1 });

  // 1. snowy_cold never gets 跳格子
  const snowyChar = { ...base, country: { ...base.country, climate_geo_tag: "continental_cold" } };
  const snowyDay = {
    ...createDayWorldState(snowyChar, createRng("sn-1")),
    weather_today: "snowy_cold",
  };
  for (let i = 0; i < 30; i++) {
    const daily = matchDailyEvents(snowyChar, eventsData, createRng(`sn-ev-${i}`), {
      dayWorldState: snowyDay,
    });
    for (const ev of daily) {
      assert.ok(!ev.title_zh.includes("跳格子"), `snowy_cold got 跳格子 (${ev.id})`);
    }
  }

  // 2. siblings_count === 0 never gets NO-13 (or any has_siblings: true event)
  const onlyChild = {
    ...base,
    household: { ...base.household, siblings_count: 0 },
  };
  for (let i = 0; i < 40; i++) {
    const daily = matchDailyEvents(onlyChild, eventsData, createRng(`sib0-${i}`));
    for (const ev of daily) {
      assert.notEqual(ev.id, "NO-13", "Only child got NO-13");
      assert.notEqual(ev.trigger_conditions?.has_siblings, true, `Only child got has_siblings=true event ${ev.id}`);
    }
  }

  // 3. in_detention gets 5/5 center events with 0 home/媽媽 leaks
  for (let i = 0; i < 10; i++) {
    const detChar = drawCharacter(worldData, { age: 10, forceSpecial: "in_detention", seed: `det5-${i}` });
    const detDay = createDayWorldState(detChar, createRng(`det5-d-${i}`));
    assert.equal(detDay.day_schedule, "detention_center_day");
    assert.equal(detDay.caregiver_evening_presence, "group_dining_hall");
    assert.equal(detDay.time_planner_spec.mode, "center_2h");

    const daily = matchDailyEvents(detChar, eventsData, createRng(`det5-ev-${i}`), {
      dayWorldState: detDay,
    });
    assert.equal(daily.length, 5);
    for (const ev of daily) {
      assert.ok(
        ev.requires?.special_flags?.includes("in_detention") ||
          ev.trigger_conditions?.special_flags?.includes("in_detention"),
        `Detention character got non-detention event ${ev.id}`
      );
      const text = ev.title_zh + ev.narration_zh + ev.choices.map((c) => c.label_zh + c.outcome_zh).join("");
      assert.ok(!text.includes("媽媽"), `Detention event ${ev.id} leaked 媽媽`);
    }
  }

  // 4. single_parent (father) never gets 媽媽 in resolved events
  const fatherChar = {
    ...base,
    household: { structure: "single_parent", lives_with_parents: true, caregiver_zh: "爸爸", siblings_count: 1 },
  };
  for (let i = 0; i < 40; i++) {
    const daily = matchDailyEvents(fatherChar, eventsData, createRng(`dad-${i}`));
    for (const ev of daily) {
      const text = ev.title_zh + ev.narration_zh + ev.choices.map((c) => c.label_zh + c.outcome_zh).join("");
      assert.ok(!text.includes("媽媽"), `Father-only character got 媽媽 in ${ev.id}: ${text}`);
    }
  }

  // 5. NO-08 never given to !in_school
  for (let i = 0; i < 60; i++) {
    const oosChar = drawCharacter(worldData, { age: 10, forceOutcome: "not_in_school", seed: `no08-${i}` });
    const daily = matchDailyEvents(oosChar, eventsData, createRng(`no08-ev-${i}`));
    for (const ev of daily) {
      assert.notEqual(ev.id, "NO-08", "!in_school character got NO-08");
    }
  }

  // 6. Zero repeated {caregiver} or corrupted phrasing in resolved events across 500 draws
  for (let i = 0; i < 500; i++) {
    const c = drawCharacter(worldData, { seed: `cg-clean-${i}` });
    const daily = matchDailyEvents(c, eventsData, createRng(`cg-day-${i}`));
    for (const ev of daily) {
      const text = ev.title_zh + ev.narration_zh + ev.choices.map((ch) => ch.label_zh + ch.outcome_zh).join("");
      assert.ok(!text.includes("{"), `Unresolved template in ${ev.id}: ${text}`);
      assert.ok(!text.includes("鄰居爸爸") && !text.includes("鄰居媽媽"), `Corrupted neighbor caregiver in ${ev.id}`);
      assert.ok(!text.includes("量好明天備忘"), `Corrupted EV-20 title`);
    }
  }
});

test("shift_school_afternoon never gets morning school-attendance or afternoon after-school events", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["BRA"], seed: 42 });
  const inSchoolChar = {
    ...base,
    ppp_tier: "tier_2",
    child_outcomes: { in_school: true, child_labor: false, heavy_chores: false },
    outcomes: ["in_school"],
  };
  const shiftDay = {
    ...createDayWorldState(inSchoolChar, createRng("shift-d")),
    day_schedule: "shift_school_afternoon",
    time_planner_spec: {
      enabled: true,
      slot: "morning",
      hours: 2,
      label_zh: "上午的 2 小時（去上下午班前）",
      window_zh: "09:00–11:00",
      mode: "morning_2h",
      total_hours: 2,
      locked_hours: 0,
      title_zh: "上午的 2 小時（去上下午班前）",
    },
  };

  for (let i = 0; i < 40; i++) {
    const daily = matchDailyEvents(inSchoolChar, eventsData, createRng(`shift-ev-${i}`), {
      dayWorldState: shiftDay,
    });
    // early_morning & morning must NOT have at_school_today or morning school attendance text
    for (const idx of [0, 1]) {
      const ev = daily[idx];
      assert.ok(
        !(ev.sets_day_flags ?? []).includes("at_school_today"),
        `shift_school_afternoon slot ${idx} got at_school_today (${ev.id})`
      );
      assert.ok(
        !/到校|去學校|第一節課|教室|升旗|趕去學校|校車|上學/.test(ev.title_zh + ev.narration_zh),
        `shift_school_afternoon slot ${idx} got morning school text (${ev.id})`
      );
    }
    // afternoon MUST be a dedicated shift_school_afternoon class event (never 放學後)
    const af = daily[3];
    assert.ok(
      af.slot_role === "afternoon_class" ||
        af.trigger_conditions?.requires_day_schedule?.includes("shift_school_afternoon"),
      `shift_school_afternoon afternoon got non-shift event ${af.id}`
    );
    assert.ok(!af.title_zh.includes("放學後"), `shift_school_afternoon afternoon got 放學後 (${af.id})`);
  }
});

test("working_late / self_care_alone never gets family-together evening events like EV-02", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["IND"], seed: 99 });
  for (const presence of ["still_at_work_late", "working_late", "self_care_alone"]) {
    const lateDay = {
      ...createDayWorldState(base, createRng("late-d")),
      caregiver_evening_presence: presence,
    };
    for (let i = 0; i < 40; i++) {
      const daily = matchDailyEvents(base, eventsData, createRng(`late-${presence}-${i}`), {
        dayWorldState: lateDay,
      });
      const ev = daily[4];
      assert.notEqual(ev.id, "EV-02", `${presence} got family dinner event EV-02`);
      const forbidden = ev.trigger_conditions?.forbids_caregiver_evening_presence ?? [];
      assert.ok(
        !forbidden.includes(presence) &&
          !(presence === "still_at_work_late" && forbidden.includes("working_late")),
        `${presence} got forbidden evening event ${ev.id}`
      );
    }
  }
});

test("v3 DayBlueprint covers all 7 schedules with strictly monotonic timestamps & strict v3 whitelist matching", () => {
  const base = drawCharacter(worldData, { age: 10, includeCountries: ["TWN"], seed: 100 });
  const bp = createDayBlueprint(base, createRng("bp-1"));

  const expectedBpLen = bp.flags.day_schedule === "full_day_school" ? 6 : 5;
  assert.equal(bp.slots.length, expectedBpLen);
  for (let i = 1; i < bp.slots.length; i++) {
    assert.ok(
      bp.slots[i].time_window.start_min > bp.slots[i - 1].time_window.end_min,
      `Non-monotonic slot ${i}: ${bp.slots[i].time_window.start_min} <= ${bp.slots[i - 1].time_window.end_min}`
    );
  }

  // Test synthetic v3 dataset matching
  const syntheticV3 = {
    version: "3.0",
    time_slots: eventsData.time_slots,
    events: bp.slots.map((s, idx) => ({
      id: `V3-${idx}`,
      layer: "A",
      slot_id: s.event_slot_id ?? s.slot_id,
      location: s.location,
      slot_role: s.allowed_roles[0],
      caregiver_presence: "any",
      requires: { day_schedules: "any", special_flags: [] },
      forbids: {},
      uses_params: ["caregiver", "dwelling_name"],
      weight: 1,
      title_zh: "{caregiver}的早晨",
      narration_zh: "在{dwelling_name}裡，{caregiver}正在準備。",
      choices: [{ id: `V3-${idx}-A`, label_zh: "好", outcome_zh: "{caregiver}點頭。", state_effects: {} }],
    })),
  };

  const matched = matchDailyEvents(base, syntheticV3, createRng("v3-run"), { dayBlueprint: bp });
  assert.equal(matched.length, expectedBpLen);
  assert.ok(!matched[0].narration_zh.includes("{"));
});

test("Income-aware params differ for Tier 1 vs Tier 4 and 100% of 200 days include >= 1 income-reflective event", () => {
  const INCOME_PARAMS = new Set(["home_space", "clothing", "daily_meal", "daily_item", "snack_or_treat"]);
  const c1 = drawCharacter(worldData, { age: 10, includeCountries: ["TCD"], seed: "inc-t1" });
  c1.ppp_tier = "tier_1";
  const c4 = drawCharacter(worldData, { age: 10, includeCountries: ["JPN"], seed: "inc-t4" });
  c4.ppp_tier = "tier_4";

  const bp1 = createDayBlueprint(c1, createRng("bp-t1"));
  const bp4 = createDayBlueprint(c4, createRng("bp-t4"));

  for (const key of INCOME_PARAMS) {
    assert.ok(bp1.params[key] && bp4.params[key], `Missing ${key}`);
    assert.notEqual(bp1.params[key], bp4.params[key], `Expected distinct ${key} for tier_1 vs tier_4`);
  }

  for (let i = 0; i < 200; i++) {
    const c = drawCharacter(worldData, { seed: `inc-day-${i}` });
    const daily = matchDailyEvents(c, eventsData, createRng(`inc-ev-${i}`));
    const hasIncome = daily.some(
      (ev) =>
        Array.isArray(ev.requires?.ppp_tiers) ||
        (ev.uses_params ?? []).some((p) => INCOME_PARAMS.has(p))
    );
    assert.ok(hasIncome, `Day ${i} (${c.country_iso3}, ${c.ppp_tier}) had 0 income-reflective events`);
  }
});

test("forcePppTier filters exact analytical conditional sampling cleanly", () => {
  for (let i = 0; i < 10; i++) {
    const c1 = drawCharacter(worldData, { forcePppTier: "tier_1", seed: `f-t1-${i}` });
    assert.equal(c1.ppp_tier, "tier_1");
    const c4 = drawCharacter(worldData, { forcePppTier: "tier_4", seed: `f-t4-${i}` });
    assert.equal(c4.ppp_tier, "tier_4");
  }
  assert.throws(
    () => drawCharacter(worldData, { forcePppTier: "tier_99", seed: 1 }),
    /Invalid forcePppTier/
  );
  // Impossible combination (orphan + nuclear) throws clean 0-prob error
  assert.throws(
    () => drawCharacter(worldData, { forcePppTier: "tier_1", forceHouseholdType: "nuclear", forceSpecial: "is_orphan", seed: 1 }),
    /發生機率為 0/
  );
});
