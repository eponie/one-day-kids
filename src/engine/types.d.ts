export type Age = 8 | 9 | 10 | 11 | 12;
export type AgeBracket = "8_to_11" | "12";
export type Residence = "urban" | "rural";
export type PppTier = "tier_1" | "tier_2" | "tier_3" | "tier_4";
export type EmploymentSector = "agriculture" | "industry" | "services";
export type Sex = "male" | "female";
export type HouseholdStructure =
  | "nuclear"
  | "extended"
  | "single_parent"
  | "grandparent_or_kinship"
  | "orphan_or_institutional";
export type TimeSlotId = "early_morning" | "morning" | "noon" | "afternoon" | "evening";
export type OutcomeTag = "in_school" | "not_in_school" | "child_labor" | "heavy_chores";
export type InfraFlag = "no_safe_water" | "no_electricity" | "has_internet";
export type CulturalTag =
  | "halal_diet"
  | "vegetarian_diet"
  | "extended_family"
  | "festival_season"
  | "no_parents_home"
  | "institutional_care";

export type DisplacementCause = "cross_border_refugee" | "conflict_idp" | "disaster_idp";

export interface CountryData {
  iso3: string;
  name_en: string;
  name_zh: string;
  sub_region: string;
  climate_geo_tag: string;
  pop_8_to_12: number;
  global_weight: number;
  sex_ratio_male: number;
  tfr_2023: number;
  urban_rate: number;
  employment_sector: Record<EmploymentSector, number>;
  ppp_tier_by_urban: Record<Residence, Record<PppTier, number>>;
  infrastructure_by_tier: Record<PppTier, {
    safe_water: number;
    electricity: number;
    internet: number;
  }>;
  religions: Record<string, number>;
  household_structure: Record<"nuclear" | "extended" | "single_parent" | "other", number>;
  age_bracket_outcomes: Record<AgeBracket, Record<Sex, {
    school_attendance: number;
    child_labor: number;
    heavy_chores: number;
  }>>;
  special_circumstances?: {
    orphan_rate: number;
    residential_care_rate: number;
    child_marriage_female_u15: number;
    children_in_detention_rate: number;
    child_displaced_rate: number;
    children_in_detention_rate_male?: number;
    children_in_detention_rate_female?: number;
    displacement_causes?: Record<DisplacementCause, number>;
    primary_disaster_hazard?: "earthquake" | "drought" | "flood_storm";
  };
  data_quality?: {
    completeness: number;
    imputed_fields: string[];
  };
}

export interface WorldChildrenDataset {
  metadata: {
    schema_version: string;
    default_year: number;
    supported_years: number[];
    ppp_tiers_usd_per_day: Record<PppTier, string>;
    [key: string]: unknown;
  };
  datasets_by_year: Record<string, {
    global_children_8_to_12_total: number;
    countries: CountryData[];
  }>;
}

export interface CharacterProfile {
  year: string;
  age: Age;
  age_bracket: AgeBracket;
  country: {
    iso3: string;
    name_en: string;
    name_zh: string;
    sub_region: string;
    climate_geo_tag: string;
    global_weight: number;
    tfr_2023: number;
  };
  residence: Residence;
  ppp_tier: PppTier;
  ppp_usd_per_day: string;
  parents_occupation: {
    sector: EmploymentSector;
    role_zh: string;
  };
  infrastructure: {
    safe_water: boolean;
    electricity: boolean;
    internet: boolean;
  };
  infra_flags: InfraFlag[];
  sex: Sex;
  household: {
    structure: HouseholdStructure;
    lives_with_parents: boolean;
    caregiver_zh: string;
    siblings_count: number;
  };
  religion: string;
  cultural_tags: CulturalTag[];
  child_outcomes: {
    in_school: boolean;
    child_labor: boolean;
    heavy_chores: boolean;
  };
  outcomes: OutcomeTag[];
  special_circumstances: {
    is_orphan: boolean;
    in_residential_care: boolean;
    is_displaced: boolean;
    displacement_cause: DisplacementCause | null;
    displacement_hazard_zh: string | null;
    early_marriage_pressure: boolean;
    in_detention: boolean;
  };
}

export type ForceSpecialFlag =
  | "is_orphan"
  | "is_displaced"
  | "early_marriage_pressure"
  | "in_detention";

export type ForceOutcomeFlag = "not_in_school" | "child_labor" | "heavy_chores";

export interface DrawOptions {
  age?: Age;
  year?: string | number;
  seed?: number | string;
  includeCountries?: string[];
  excludeCountries?: string[];
  forceHouseholdType?: HouseholdStructure;
  forcePppTier?: PppTier;
  forceSpecial?: ForceSpecialFlag;
  forceOutcome?: ForceOutcomeFlag;
}

export interface EventChoice {
  id: string;
  label_zh: string;
  outcome_zh: string;
  state_effects: Record<string, number>;
}

export interface DailyEvent {
  id: string;
  time_slot: TimeSlotId;
  trigger_conditions: {
    age_bracket?: AgeBracket[];
    sex?: Sex[];
    ppp_tiers?: PppTier[];
    urban_rural?: Residence[];
    outcomes?: OutcomeTag[];
    infra_flags?: InfraFlag[];
    cultural_tags?: CulturalTag[];
    climate_geo_tags?: string[];
    special_flags?: ForceSpecialFlag[];
    has_siblings?: boolean;
    requires_weather?: WeatherToday[];
    forbids_weather?: WeatherToday[];
    household_structures?: HouseholdStructure[];
    forbid_orphan?: boolean;
    requires_day_schedule?: DaySchedule[];
    forbids_day_schedule?: DaySchedule[];
    requires_caregiver_evening_presence?: string[];
    forbids_caregiver_evening_presence?: string[];
  };
  is_dinner_event?: boolean;
  sets_day_flags?: string[];
  forbids_day_flags?: string[];
  requires_day_flags?: string[];
  weight: number;
  title_zh: string;
  narration_zh: string;
  choices: EventChoice[];
  glossary?: Array<{ term: string; explanation_zh: string }>;
  source_basis?: string;
}

export interface EventsDataset {
  provenance?: Record<string, unknown>;
  time_slots: Array<{
    id: TimeSlotId;
    name_zh: string;
    approx_hours: string;
    description_zh: string;
  }>;
  events: DailyEvent[];
}

export function createRng(seed?: number | string): () => number;
export function weightedPick<T>(items: readonly T[], weightFn: (item: T) => number, rng?: () => number): T;
export function weightedPickMap<K extends string>(probMap: Record<K, number>, rng?: () => number): K;
export function bernoulli(p: number, rng?: () => number): boolean;
export function poissonSample(lambda: number, max?: number, rng?: () => number): number;

export type WeatherToday = "snowy_cold" | "rainy" | "hot_dry" | "mild_clear" | "breezy_cool";
export type DaySchedule =
  | "detention_center_day"
  | "work_or_chores_day"
  | "school_half_day"
  | "school_full_day"
  | "shift_school_afternoon";
export type CaregiverEveningPresence =
  | "group_dining_hall"
  | "still_at_work_late"
  | "working_late"
  | "self_care_alone"
  | "home_for_dinner";

export interface TimePlannerSpec {
  enabled: boolean;
  slot: "morning" | "afternoon";
  hours: 2 | 3;
  label_zh: string;
  window_zh: string;
  mode: "pre_dinner_2h" | "afternoon_3h" | "center_2h" | "morning_2h";
  total_hours: 2 | 3;
  locked_hours: 0 | 1 | 2;
  title_zh: string;
}

export interface DayWorldState {
  weather_today: WeatherToday;
  day_schedule: DaySchedule;
  caregiver_evening_presence: CaregiverEveningPresence;
  time_planner_spec: TimePlannerSpec;
}

export interface MatchEventsOptions {
  seenEventIds?: Set<string> | string[];
  dayWorldState?: DayWorldState;
}

export interface LifeContext {
  has_own_room: boolean;
  room_desc_zh: string;
  needs_water_fetching: boolean;
  water_note_zh: string;
  has_electricity: boolean;
  evening_light_zh: string;
  has_internet: boolean;
  study_tool_zh: string;
  prayer_rhythm: {
    id: string;
    label_zh: string;
    morning_zh: string;
    meal_or_evening_zh: string;
  } | null;
  parent_work_rhythm: {
    label_zh: string;
    morning_note_zh: string;
    evening_note_zh: string;
  };
  companion: {
    has_siblings: boolean;
    count: number;
    label_zh: string;
    interaction_zh: string;
  };
  play_spot_zh: string;
  locked_afternoon_hours: 0 | 1 | 2;
  locked_activity_key: "chores" | "work" | null;
  locked_label_zh: string;
  locked_reason_zh: string;
}

export function drawCharacter(dataset: WorldChildrenDataset, options?: DrawOptions): CharacterProfile;
export function formatCharacterCardZh(character: CharacterProfile): string;
export function matchDailyEvents(
  character: CharacterProfile,
  eventsData: EventsDataset,
  rng?: () => number,
  options?: MatchEventsOptions
): DailyEvent[];
export function buildLifeContext(character: CharacterProfile): LifeContext;
export function resolveEventTemplate(event: DailyEvent, context: LifeContext, character?: CharacterProfile): DailyEvent;
export function createDayWorldState(character: CharacterProfile, rng?: () => number): DayWorldState;
