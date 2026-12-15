#!/usr/bin/env node
/**
 * Inverse Coverage Matrix Auditor (Section 4.2 & 7.2).
 * Checks all 21 core (slot x location x role x caregiver_presence) buckets >= 10 events.
 * Usage: node scripts/audit_coverage.mjs [path/to/events_qualitative.json]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDayBlueprint, createRng, drawCharacter } from "../src/engine/index.mjs";

const filePath = resolve(process.argv[2] ?? "data/raw/events_qualitative.json");
const data = JSON.parse(readFileSync(filePath, "utf8"));
const events = data.events ?? [];
const worldData = JSON.parse(readFileSync(resolve("data/merged/world_children_v2.0.json"), "utf8"));

const BUCKETS = [
  { id: 1, slot: "early_morning", loc: ["home"], role: ["wake_up"], cg: ["present", "any"], label: "home × wake_up × caregiver_here" },
  { id: 2, slot: "early_morning", loc: ["home"], role: ["wake_up"], cg: ["absent", "any"], label: "home × wake_up × caregiver_away" },
  { id: 3, slot: "early_morning", loc: ["home"], role: ["wake_up"], cg: ["present", "absent", "any"], infra: "no_water_or_elec", label: "home × wake_up × no_safe_water/no_elec" },
  { id: 4, slot: "early_morning", loc: ["center"], role: ["wake_up"], cg: ["present", "any"], label: "center × wake_up" },
  { id: 5, slot: "morning", loc: ["school"], role: ["morning_class"], cg: ["absent", "any"], label: "school × morning_class" },
  { id: 6, slot: "morning", loc: ["home"], role: ["morning_home_or_work"], cg: ["present", "absent", "any"], label: "home × morning_home_or_work" },
  { id: 7, slot: "morning", loc: ["workplace"], role: ["morning_home_or_work"], cg: ["present", "absent", "any"], label: "workplace × morning_home_or_work" },
  { id: 8, slot: "morning", loc: ["center"], role: ["morning_class"], cg: ["present", "any"], label: "center × morning_class" },
  { id: 9, slot: "noon", loc: ["school"], role: ["lunch"], cg: ["absent", "any"], label: "school × lunch" },
  { id: 10, slot: "noon", loc: ["home"], role: ["lunch"], cg: ["present", "absent", "any"], label: "home × lunch" },
  { id: 11, slot: "noon", loc: ["workplace"], role: ["lunch"], cg: ["present", "absent", "any"], label: "workplace × lunch" },
  { id: 12, slot: "noon", loc: ["center"], role: ["lunch"], cg: ["present", "any"], label: "center × lunch" },
  { id: 13, slot: "afternoon", loc: ["commute", "neighborhood"], role: ["after_school"], cg: ["absent", "any"], label: "commute/neighborhood × after_school" },
  { id: 14, slot: "afternoon", loc: ["school"], role: ["afternoon_class"], cg: ["absent", "any"], label: "school × afternoon_class" },
  { id: 15, slot: "afternoon", loc: ["home", "neighborhood"], role: ["afternoon_work_or_home"], cg: ["present", "absent", "any"], label: "home/neighborhood × afternoon_work_or_home" },
  { id: 16, slot: "afternoon", loc: ["workplace"], role: ["afternoon_work_or_home"], cg: ["present", "absent", "any"], label: "workplace × afternoon_work_or_home" },
  { id: 17, slot: "afternoon", loc: ["center"], role: ["afternoon_work_or_home"], cg: ["present", "any"], label: "center × afternoon_work_or_home" },
  { id: 18, slot: "evening", loc: ["home"], role: ["dinner"], cg: ["present", "any"], label: "home × dinner × caregiver_here" },
  { id: 19, slot: "evening", loc: ["home"], role: ["bedtime"], cg: ["present", "any"], label: "home × bedtime × caregiver_here" },
  { id: 20, slot: "evening", loc: ["home"], role: ["bedtime"], cg: ["absent", "any"], label: "home × bedtime × caregiver_away" },
  { id: 21, slot: "evening", loc: ["center"], role: ["bedtime"], cg: ["present", "any"], label: "center × bedtime" },
];

console.log("| # | Slot | Bucket | Count | Status |");
console.log("| :--- | :--- | :--- | ---: | :--- |");

let failed = 0;
for (const b of BUCKETS) {
  const count = events.filter((ev) => {
    if (ev.slot_id !== b.slot) return false;
    if (!b.loc.includes(ev.location)) return false;
    if (!b.role.includes(ev.slot_role)) return false;
    if (!b.cg.includes(ev.caregiver_presence)) return false;
    if (b.infra === "no_water_or_elec") {
      const req = ev.requires ?? {};
      if (req.has_safe_water !== false && req.has_electricity !== false) return false;
    }
    return true;
  }).length;

  const ok = count >= 10;
  if (!ok) failed++;
  console.log(`| ${b.id} | ${b.slot} | ${b.label} | ${count} | ${ok ? "PASS" : "LOW (<10)"} |`);
}

if (failed > 0) {
  console.error(`\naudit_coverage FAILED: ${failed}/21 buckets have < 10 events.`);
  process.exit(1);
}
console.log("\naudit_coverage Section 1 PASSED: all 21/21 buckets have >= 10 events.");

// Section 2: 6 worst-case real profiles across all 5 slots
function matchesProfileSlot(ev, slot, flags, params) {
  if (ev.slot_id !== (slot.event_slot_id ?? slot.slot_id)) return false;
  if (!slot.allowed_locations.includes(ev.location)) return false;
  if (!slot.allowed_roles.includes(ev.slot_role)) return false;
  if (ev.caregiver_presence !== "any" && ev.caregiver_presence !== slot.caregiver_presence) return false;
  const req = ev.requires ?? {};
  const checkArr = (v, a) => v === undefined || v === "any" || (Array.isArray(v) && v.includes(a));
  const checkBool = (v, a) => v === undefined || v === "any" || v === a;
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
  const forb = ev.forbids ?? {};
  if (Array.isArray(forb.weather_today) && forb.weather_today.includes(flags.weather_today)) return false;
  if (Array.isArray(forb.dwelling_types) && forb.dwelling_types.includes(flags.dwelling_type)) return false;
  if (Array.isArray(forb.day_schedules) && forb.day_schedules.includes(flags.day_schedule)) return false;
  if (Array.isArray(forb.caregiver_types) && forb.caregiver_types.includes(flags.caregiver_type)) return false;
  if (forb.is_orphan === true && flags.is_orphan) return false;
  const uses = ev.uses_params ?? [];
  if (!uses.every((p) => params[p] !== null && params[p] !== undefined && params[p] !== "")) return false;
  return true;
}

const worstProfiles = [
  {
    name: "IND tropical_dry mild_clear no_internet",
    char: (() => {
      const c = drawCharacter(worldData, { age: 8, includeCountries: ["IND"], seed: "wc-ind" });
      return {
        ...c,
        infrastructure: { ...c.infrastructure, internet: false },
        child_outcomes: { in_school: true, child_labor: false, heavy_chores: false },
      };
    })(),
    dayOpts: { dayWorldState: { weather_today: "mild_clear", day_schedule: "school_full_day", caregiver_evening_presence: "home_for_dinner" } },
  },
  {
    name: "CAN continental_cold snowy_cold has_internet",
    char: (() => {
      const c = drawCharacter(worldData, { age: 10, includeCountries: ["CAN"], seed: "wc-can" });
      return {
        ...c,
        infrastructure: { safe_water: true, electricity: true, internet: true },
        child_outcomes: { in_school: true, child_labor: false, heavy_chores: false },
      };
    })(),
    dayOpts: { dayWorldState: { weather_today: "snowy_cold", day_schedule: "school_full_day", caregiver_evening_presence: "home_for_dinner" } },
  },
  {
    name: "TCD arid hot_dry no_water no_elec not_in_school",
    char: (() => {
      const c = drawCharacter(worldData, { age: 10, includeCountries: ["TCD"], seed: "wc-tcd" });
      return {
        ...c,
        infrastructure: { safe_water: false, electricity: false, internet: false },
        child_outcomes: { in_school: false, child_labor: false, heavy_chores: true },
      };
    })(),
    dayOpts: { dayWorldState: { weather_today: "hot_dry", day_schedule: "work_or_chores_day", caregiver_evening_presence: "home_for_dinner" } },
  },
  {
    name: "JPN temperate rainy has_internet",
    char: (() => {
      const c = drawCharacter(worldData, { age: 11, includeCountries: ["JPN"], seed: "wc-jpn" });
      return {
        ...c,
        infrastructure: { safe_water: true, electricity: true, internet: true },
        child_outcomes: { in_school: true, child_labor: false, heavy_chores: false },
      };
    })(),
    dayOpts: { dayWorldState: { weather_today: "rainy", day_schedule: "school_full_day", caregiver_evening_presence: "home_for_dinner" } },
  },
  {
    name: "NGA tropical_wet mild_clear full_time_work",
    char: (() => {
      const c = drawCharacter(worldData, { age: 12, includeCountries: ["NGA"], seed: "wc-nga" });
      return {
        ...c,
        child_outcomes: { in_school: false, child_labor: true, heavy_chores: false },
      };
    })(),
    dayOpts: { dayWorldState: { weather_today: "mild_clear", day_schedule: "work_or_chores_day", caregiver_evening_presence: "home_for_dinner" } },
  },
  {
    name: "detention_center",
    char: drawCharacter(worldData, { age: 10, forceSpecial: "in_detention", seed: "wc-det" }),
    dayOpts: {},
  },
];

console.log("\n| Profile | early_morning | morning | noon | afternoon | evening | Status |");
console.log("| :--- | ---: | ---: | ---: | ---: | ---: | :--- |");
let wcFailed = 0;
for (const wp of worstProfiles) {
  const bp = createDayBlueprint(wp.char, createRng("wc"), wp.dayOpts);
  const counts = bp.slots.map((s) => events.filter((ev) => matchesProfileSlot(ev, s, bp.flags, bp.params)).length);
  const ok = counts.every((n) => n >= 10);
  if (!ok) wcFailed++;
  console.log(`| ${wp.name} | ${counts.join(" | ")} | ${ok ? "PASS" : "LOW (<10)"} |`);
}
if (wcFailed > 0) {
  console.error(`\naudit_coverage FAILED: ${wcFailed}/6 worst-case profiles have a slot < 10.`);
  process.exit(1);
}
console.log("\naudit_coverage Section 2 PASSED: all 6/6 worst-case profiles have >= 10 events in every slot.");
