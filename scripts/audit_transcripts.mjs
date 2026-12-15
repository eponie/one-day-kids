#!/usr/bin/env node
/**
 * audit_transcripts.mjs
 * Simulates the exact player-facing rendered text across N seeds (default 1000)
 * using DayBlueprint + matchDailyEvents + storyGenerator + lifeMoments + explorables.
 * Usage:
 *   node scripts/audit_transcripts.mjs
 *   node scripts/audit_transcripts.mjs --n=50 --dump=3
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  drawCharacter,
  matchDailyEvents,
  createDayBlueprint,
  buildLifeContext,
  createRng,
} from "../src/engine/index.mjs";
import { generateCharacterStory } from "../app/storyGenerator.mjs";
import { getExplorablesForSlot } from "../app/explorables.mjs";
import {
  getLifeBeatForSlot,
  buildAfternoonReflection,
  getDinnerCheckin,
} from "../app/lifeMoments.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const nArg = args.find((a) => a.startsWith("--n="));
const dumpArg = args.find((a) => a.startsWith("--dump="));
const MATRIX_MODE = args.includes("--matrix");
const TOTAL_RUNS = MATRIX_MODE ? 20 : nArg ? Math.max(1, Number(nArg.split("=")[1])) : 1000;
const DUMP_COUNT = MATRIX_MODE ? 20 : dumpArg ? Math.max(0, Number(dumpArg.split("=")[1])) : 0;

const MATRIX_CASES = [
  { label: "sched_full_day_TWN", opts: { includeCountries: ["TWN"], age: 10, seed: "mx-twn" } },
  { label: "sched_shift_morning_BRA", opts: { includeCountries: ["BRA"], age: 10, seed: "mx-bra" } },
  { label: "sched_shift_afternoon_IND", opts: { includeCountries: ["IND"], age: 10, seed: "mx-ind-sa" } },
  { label: "sched_school_plus_work", opts: { age: 11, forceOutcome: "child_labor", seed: "mx-spw" } },
  { label: "sched_not_in_school_home", opts: { age: 9, forceOutcome: "not_in_school", seed: "mx-nish" } },
  { label: "sched_full_time_work", opts: { age: 12, forceOutcome: "child_labor", seed: "mx-ftw" } },
  { label: "sched_detention_center", opts: { age: 11, forceSpecial: "in_detention", seed: "mx-det" } },
  { label: "hh_nuclear", opts: { age: 9, forceHouseholdType: "nuclear", seed: "mx-nuc" } },
  { label: "hh_extended", opts: { age: 10, forceHouseholdType: "extended", seed: "mx-ext" } },
  { label: "hh_single_parent", opts: { age: 10, forceHouseholdType: "single_parent", seed: "mx-sp" } },
  { label: "hh_grandparent_kinship", opts: { age: 9, forceHouseholdType: "grandparent_or_kinship", seed: "mx-gp" } },
  { label: "hh_orphan_institutional", opts: { age: 10, forceHouseholdType: "orphan_or_institutional", seed: "mx-inst" } },
  { label: "out_not_in_school", opts: { age: 12, forceOutcome: "not_in_school", seed: "mx-out-nis" } },
  { label: "out_heavy_chores", opts: { age: 11, forceOutcome: "heavy_chores", seed: "mx-out-hc" } },
  { label: "sp_is_orphan", opts: { age: 10, forceSpecial: "is_orphan", seed: "mx-sp-orp" } },
  { label: "sp_displaced_UKR", opts: { includeCountries: ["UKR"], age: 10, forceSpecial: "is_displaced", seed: "mx-ukr" } },
  { label: "sp_displaced_PHL", opts: { includeCountries: ["PHL"], age: 10, forceSpecial: "is_displaced", seed: "mx-phl" } },
  { label: "sp_early_marriage_12", opts: { age: 12, forceSpecial: "early_marriage_pressure", seed: "mx-mar" } },
  { label: "edge_CAN_snowy", opts: { includeCountries: ["CAN"], age: 9, seed: "mx-can" } },
  { label: "edge_TCD_arid", opts: { includeCountries: ["TCD"], age: 9, seed: "mx-tcd" } },
];

const worldData = JSON.parse(fs.readFileSync(path.join(ROOT, "data/merged/world_children_v2.0.json"), "utf8"));
const eventsData = JSON.parse(fs.readFileSync(path.join(ROOT, "data/raw/events_qualitative.json"), "utf8"));
const vdsData = JSON.parse(fs.readFileSync(path.join(ROOT, "data/raw/visual_dollar_street.json"), "utf8"));

const errors = [];

for (let i = 0; i < TOTAL_RUNS; i++) {
  const mx = MATRIX_MODE ? MATRIX_CASES[i] : null;
  const seed = mx ? mx.opts.seed : `audit-${i}`;
  const character = drawCharacter(worldData, mx ? mx.opts : { seed });
  const rng = createRng(`${seed}-day`);
  const lifeContext = buildLifeContext(character);
  const dayBlueprint = createDayBlueprint(character, rng);
  const story = generateCharacterStory(character, lifeContext, { rng, seenWishIds: [], dayBlueprint });
  const events = matchDailyEvents(character, eventsData, rng, { dayBlueprint, seenEventIds: [] });
  for (const ev of events) {
    for (const p of ev.uses_params ?? []) {
      const val = dayBlueprint.params?.[p];
      if (val === "" || val === null || val === undefined) {
        errors.push(`RUN ${i + 1}: event ${ev.id} uses_params "${p}" resolved to empty/null/undefined`);
      }
    }
  }

  const lines = [];
  lines.push(`=== RUN ${i + 1}${mx ? ` [${mx.label}]` : ""} (${character.country.iso3}, ${character.age}yo, ${dayBlueprint.flags.day_schedule}) ===`);
  for (const p of story.paragraphs) {
    lines.push(`[INTRO:${p.label_zh}] ${p.text_zh}`);
  }
  lines.push(`[WISH] ${story.wish.title_zh}`);

  let prevEndMin = -1;
  let dinnerCount = 0;

  for (let sIdx = 0; sIdx < dayBlueprint.slots.length; sIdx++) {
    const bpSlot = dayBlueprint.slots[sIdx];
    const ev = events[sIdx];
    const { start_min: startMin, end_min: endMin, label_zh: winLabel } = bpSlot.time_window;

    if (startMin < prevEndMin) {
      errors.push(`[${seed}] Non-monotonic slot ${bpSlot.slot_id}: ${startMin} < ${prevEndMin}`);
    }
    prevEndMin = endMin;

    const lifeBeat = getLifeBeatForSlot(character, bpSlot.slot_id, lifeContext, {
      dayWorldState: dayBlueprint.worldState,
      dayBlueprint,
      slotEvent: ev,
      blueprintSlot: bpSlot,
    });
    const explorables = getExplorablesForSlot(character, bpSlot.slot_id, vdsData, dayBlueprint.worldState);

    lines.push(`--- ${winLabel} (${bpSlot.location}) ---`);
    lines.push(`[BEAT] ${lifeBeat.title_zh}: ${lifeBeat.text_zh}`);
    lines.push(`[EXPLORABLES] ${explorables.map((e) => `${e.name_zh}`).join(" / ")}`);

    const planner = bpSlot.planner;
    if (planner && planner.order === "before_event") {
      const alloc = planner.mode === "center_2h" ? { read: 1, craft: 0, yard: 1 } : { help: planner.locked_hours, study: 1, play: Math.max(0, planner.hours - planner.locked_hours - 1) };
      const ref = buildAfternoonReflection(alloc, character, lifeContext, planner);
      lines.push(`[PLANNER ${planner.window_zh}] ${ref}`);
    }

    const isDinnerEvent = ev.slot_role === "dinner" || Boolean(ev.is_dinner_event);
    if (isDinnerEvent) dinnerCount += 1;
    if (bpSlot.slot_id === "evening" && bpSlot.dinner_checkin?.enabled && !isDinnerEvent) {
      dinnerCount += 1;
      const dinner = getDinnerCheckin(character, lifeContext, dayBlueprint.worldState);
      lines.push(`[DINNER 18:30] ${dinner.prompt_zh} -> ${dinner.choices[0].reply_zh}`);
    }

    const promptHeader = isDinnerEvent
      ? bpSlot.dinner_event_prompt_zh ?? "💬 傍晚晚餐時發生了什麼事？"
      : bpSlot.event_prompt_zh;
    lines.push(`${promptHeader} ${ev.title_zh} — ${ev.narration_zh}`);
    if (ev.choices?.[0]) {
      lines.push(`[CHOICE] ${ev.choices[0].label_zh} -> ${ev.choices[0].outcome_zh}`);
    }

    if (planner && planner.order === "after_event") {
      const alloc = { help: planner.locked_hours, study: 1, play: Math.max(0, planner.hours - planner.locked_hours - 1) };
      const ref = buildAfternoonReflection(alloc, character, lifeContext, planner);
      lines.push(`[PLANNER ${planner.window_zh}] ${ref}`);
    }

    // Invariant checks
    if (dayBlueprint.flags.day_schedule === "shift_school_afternoon") {
      if (bpSlot.slot_id === "morning" && ev.slot_role === "morning_class") {
        errors.push(`[${seed}] shift_school_afternoon got morning_class in morning: ${ev.id}`);
      }
      if (bpSlot.slot_id === "afternoon" && ev.slot_role === "after_school") {
        errors.push(`[${seed}] shift_school_afternoon got after_school in afternoon: ${ev.id}`);
      }
    }
    if (bpSlot.caregiver_presence === "absent" && /全家圍坐/.test(ev.narration_zh)) {
      errors.push(`[${seed}] caregiver absent but 全家圍坐 in ${ev.id}`);
    }
    if ((bpSlot.location === "school" || bpSlot.location === "workplace") && /家裡的兄弟姊妹|在家裡熱好|在家裡吃/.test(lifeBeat.text_zh)) {
      errors.push(`[${seed}] ${bpSlot.slot_id} (${bpSlot.location}) lifeBeat leaked home/siblings: ${lifeBeat.text_zh}`);
    }
    if (dayBlueprint.flags.day_schedule === "detention_center") {
      const slotBlob = lines.slice(-6).join(" ");
      if (/媽媽回來|放學/.test(slotBlob)) {
        errors.push(`[${seed}] detention_center leaked home/school in ${bpSlot.slot_id}`);
      }
    }
  }

  if (dinnerCount > 1) {
    errors.push(`[${seed}] Duplicate dinner in evening: dinnerCount=${dinnerCount}`);
  }

  const fullText = lines.join("\n");
  if (/\{[a-z_]+\}/.test(fullText)) {
    errors.push(`[${seed}] Unresolved placeholder in rendered text`);
  }
  if (/undefined|\[object Object\]|\{\s/.test(fullText)) {
    errors.push(`[${seed}] Rendered text contains undefined, [object Object], or raw object brace`);
  }

  if (i < DUMP_COUNT) {
    console.log(fullText);
    console.log("");
  }
}

if (errors.length > 0) {
  console.error(`audit_transcripts FAILED (${errors.length} errors across ${TOTAL_RUNS} runs):`);
  for (const e of errors.slice(0, 20)) console.error(" -", e);
  process.exit(1);
}

console.log(`audit_transcripts PASSED: ${TOTAL_RUNS} full-day runs, 0 errors!`);
