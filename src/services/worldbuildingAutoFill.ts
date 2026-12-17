import type {
  WorldbuildingEnvironment,
  WorldbuildingFaction,
  WorldbuildingMapRegion,
  WorldbuildingMapRegionKind,
  WorldbuildingState,
} from '../types';
import {
  createDefaultWorldbuildingState,
  createWorldbuildingEnvironment,
  createWorldbuildingFaction,
  createWorldbuildingGlossaryEntry,
  createWorldbuildingRegion,
  WORLD_ENVIRONMENT_CONTAINER_OPTIONS,
  WORLD_REGION_KIND_OPTIONS,
} from '../data/worldbuildingTypes.ts';
import { STYLE_PRESET_CATALOG } from '../data/stylePresetCatalog.ts';

export type WorldbuildingAiDraft = Partial<Omit<WorldbuildingState, 'mapRegions' | 'factions' | 'environments' | 'glossary'>> & {
  mapRegions?: Array<Partial<Omit<WorldbuildingMapRegion, 'factionIds'>> & { factionNames?: string[] }>;
  factions?: Array<Partial<Omit<WorldbuildingFaction, 'baseRegionId'>> & { baseRegion?: string }>;
  environments?: Array<Partial<Omit<WorldbuildingEnvironment, 'linkedRegionId'>> & { region?: string }>;
  glossary?: Array<{ term?: string; meaning?: string }>;
};

export const WORLDBUILDING_STYLE_CHOICES = STYLE_PRESET_CATALOG.map((style) => ({ id: style.id, label: style.label }));

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value.trim() : fallback;
const list = <T,>(value: unknown): T[] => Array.isArray(value) ? value : [];
const clamp = (value: unknown, fallback: number) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(4, Math.min(96, Math.round(numeric))) : fallback;
};
const normalized = (value: unknown) => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const validColor = (value: unknown, fallback: string) => /^#[0-9a-f]{6}$/i.test(text(value)) ? text(value) : fallback;
const regionKinds = new Set(WORLD_REGION_KIND_OPTIONS.map((option) => option.value));
const containerTypes = new Set(WORLD_ENVIRONMENT_CONTAINER_OPTIONS.map((option) => option.value));
const colors = ['#7c8cff', '#57b894', '#d8b46a', '#dd7c7c', '#6ec6c1', '#c9a7ff', '#5aa9e6', '#c08457'];

export const normalizeWorldbuildingDraft = (draft: WorldbuildingAiDraft): WorldbuildingState => {
  const world = createDefaultWorldbuildingState();
  const scalarKeys: Array<keyof Omit<WorldbuildingState, 'mapRegions' | 'factions' | 'environments' | 'glossary' | 'lookStyleIds' | 'templateId'>> = [
    'universeName', 'genre', 'tone', 'era', 'coreConflict', 'magicSystem', 'technologyLevel',
    'rules', 'history', 'mapLegend', 'factionsSummary', 'lookNotes',
  ];
  scalarKeys.forEach((key) => {
    const value = text(draft[key]);
    if (value) world[key] = value;
  });
  if (!world.universeName) world.universeName = 'Untitled World';

  const regionInputs = list<NonNullable<WorldbuildingAiDraft['mapRegions']>[number]>(draft.mapRegions).slice(0, 8);
  const regions = regionInputs.map((input, index) => {
    const region = createWorldbuildingRegion();
    const kind = text(input.kind) as WorldbuildingMapRegionKind;
    return {
      ...region,
      name: text(input.name, `Region ${index + 1}`),
      kind: regionKinds.has(kind) ? kind : 'landmark',
      summary: text(input.summary),
      climate: text(input.climate),
      terrain: text(input.terrain),
      x: clamp(input.x, 18 + (index % 3) * 31),
      y: clamp(input.y, 26 + Math.floor(index / 3) * 34),
      color: validColor(input.color, colors[index % colors.length]),
      notes: text(input.notes),
      factionIds: [],
    };
  });
  world.mapRegions = regions;

  const regionId = (name: unknown) => {
    const needle = normalized(name);
    if (!needle) return '';
    return regions.find((region) => normalized(region.name) === needle)?.id
      || regions.find((region) => normalized(region.name).includes(needle) || needle.includes(normalized(region.name)))?.id
      || '';
  };

  const factionInputs = list<NonNullable<WorldbuildingAiDraft['factions']>[number]>(draft.factions).slice(0, 6);
  const factions = factionInputs.map((input, index) => {
    const faction = createWorldbuildingFaction();
    return {
      ...faction,
      name: text(input.name, `Faction ${index + 1}`),
      archetype: text(input.archetype),
      influence: text(input.influence),
      leader: text(input.leader),
      baseRegionId: regionId(input.baseRegion),
      color: validColor(input.color, colors[(index + 2) % colors.length]),
      agenda: text(input.agenda),
      beliefs: text(input.beliefs),
      allies: text(input.allies),
      rivals: text(input.rivals),
      notes: text(input.notes),
    };
  });
  world.factions = factions;

  world.mapRegions = regions.map((region, index) => {
    const input = regionInputs[index];
    const requested = new Set(list<string>(input.factionNames).map(normalized).filter(Boolean));
    const controlling = factions.filter((faction) => requested.has(normalized(faction.name)) || faction.baseRegionId === region.id);
    return { ...region, factionIds: controlling.map((faction) => faction.id) };
  });

  world.environments = list<NonNullable<WorldbuildingAiDraft['environments']>[number]>(draft.environments).slice(0, 10).map((input, index) => {
    const environment = createWorldbuildingEnvironment();
    const containerType = text(input.containerType) as WorldbuildingEnvironment['containerType'];
    return {
      ...environment,
      name: text(input.name, `Place ${index + 1}`),
      containerType: containerTypes.has(containerType) ? containerType : 'region',
      linkedRegionId: regionId(input.region),
      biome: text(input.biome),
      mood: text(input.mood),
      purpose: text(input.purpose),
      description: text(input.description),
      hazards: text(input.hazards),
      resources: text(input.resources),
      notes: text(input.notes),
    };
  });

  const seenTerms = new Set<string>();
  world.glossary = list<{ term?: string; meaning?: string }>(draft.glossary).slice(0, 16).flatMap((input) => {
    const term = text(input.term);
    const key = normalized(term);
    if (!term || !key || seenTerms.has(key)) return [];
    seenTerms.add(key);
    return [{ ...createWorldbuildingGlossaryEntry(), term, meaning: text(input.meaning) }];
  });

  const styleById = new Map<string, string>(STYLE_PRESET_CATALOG.map((style) => [style.id, style.id]));
  const styleByLabel = new Map<string, string>(STYLE_PRESET_CATALOG.map((style) => [normalized(style.label), style.id]));
  world.lookStyleIds = Array.from(new Set(list<string>(draft.lookStyleIds).flatMap((value) => {
    const direct = styleById.get(text(value));
    if (direct) return [direct];
    const byLabel = styleByLabel.get(normalized(value));
    return byLabel ? [byLabel] : [];
  }))).slice(0, 4);

  return world;
};
