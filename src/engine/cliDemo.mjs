#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createRng,
  drawCharacter,
  formatCharacterCardZh,
  matchDailyEvents,
  SLOT_LABELS_ZH,
} from "./index.mjs";

function parseArgs(argv) {
  const args = {
    age: undefined,
    count: 3,
    seed: undefined,
    withDay: false,
    year: "2023",
    includeCountries: undefined,
    excludeCountries: undefined,
    forceHouseholdType: undefined,
    forceSpecial: undefined,
    forceOutcome: undefined,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--age" && i + 1 < argv.length) {
      args.age = Number(argv[++i]);
    } else if (token === "--count" && i + 1 < argv.length) {
      args.count = Number(argv[++i]);
    } else if (token === "--seed" && i + 1 < argv.length) {
      const raw = argv[++i];
      args.seed = /^-?\d+$/.test(raw) ? Number(raw) : raw;
    } else if (token === "--year" && i + 1 < argv.length) {
      args.year = argv[++i];
    } else if (token === "--include" && i + 1 < argv.length) {
      args.includeCountries = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (token === "--exclude" && i + 1 < argv.length) {
      args.excludeCountries = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (token === "--household" && i + 1 < argv.length) {
      args.forceHouseholdType = argv[++i];
    } else if (token === "--special" && i + 1 < argv.length) {
      args.forceSpecial = argv[++i];
    } else if (token === "--outcome" && i + 1 < argv.length) {
      args.forceOutcome = argv[++i];
    } else if (token === "--with-day") {
      args.withDay = true;
    } else if (token === "--help" || token === "-h") {
      console.log(
        "Usage: node src/engine/cliDemo.mjs [--age 8..12] [--count N] [--seed S] [--year 2023] [--include ISO3,...] [--exclude ISO3,...] [--household TYPE] [--special FLAG] [--with-day]"
      );
      process.exit(0);
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const here = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(here, "../..");

  const worldData = JSON.parse(
    readFileSync(resolve(rootDir, "data/merged/world_children_v2.0.json"), "utf8")
  );
  const eventsData = args.withDay
    ? JSON.parse(readFileSync(resolve(rootDir, "data/raw/events_qualitative.json"), "utf8"))
    : null;

  const baseSeed = args.seed !== undefined ? args.seed : Math.floor(Math.random() * 1e9);

  for (let i = 0; i < args.count; i++) {
    const drawSeed = typeof baseSeed === "number" ? baseSeed + i : `${baseSeed}:${i}`;
    const character = drawCharacter(worldData, {
      age: args.age,
      year: args.year,
      seed: drawSeed,
      includeCountries: args.includeCountries,
      excludeCountries: args.excludeCountries,
      forceHouseholdType: args.forceHouseholdType,
      forceSpecial: args.forceSpecial,
      forceOutcome: args.forceOutcome,
    });

    console.log(`\n=== 角色 #${i + 1} (seed=${drawSeed}) ===`);
    console.log(formatCharacterCardZh(character));

    if (eventsData) {
      const dayRng = createRng(`day:${drawSeed}`);
      const dailyEvents = matchDailyEvents(character, eventsData, dayRng);
      console.log("  [今日五時段事件預覽]");
      for (const ev of dailyEvents) {
        const slotZh = SLOT_LABELS_ZH[ev.time_slot] ?? ev.time_slot;
        console.log(`  - ${slotZh} (${ev.id}): ${ev.title_zh}`);
        console.log(`    ${ev.narration_zh}`);
      }
    }
  }
}

main();
