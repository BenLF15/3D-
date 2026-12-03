/**
 * Optional language model that runs entirely in the browser (WebGPU, via WebLLM).
 * It is free, needs no key and sends nothing to a server; the weights (~1 GB) are
 * downloaded once from Hugging Face and cached by the browser.
 *
 * It is only used to *understand text* (room programmes, furnishing wishes); the
 * geometry itself always comes from the local algorithms.
 */
import type { MLCEngine } from '@mlc-ai/web-llm';
import type { FurnitureType } from '../model/types';
import type { FurnishOptions, Want } from './furnish';
import { KIND_NAMES, ROOM_KINDS, type RoomKind, type RoomProgram } from './types';

const MODEL_F16 = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
const MODEL_F32 = 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC';
export const MODEL_LABEL = 'Qwen 2.5 mit 1,5 Mrd. Parametern';
export const MODEL_SIZE = 'ca. 1 GB';

const ENABLE_KEY = 'hs3d.localModel';

/** Whether the user switched the in-browser model on. */
export function modelEnabled() {
  try {
    return localStorage.getItem(ENABLE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setModelEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(ENABLE_KEY, '1');
    else localStorage.removeItem(ENABLE_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event('hs3d-settings'));
}

let modelId: string | null = null;
async function pickModel(): Promise<string> {
  if (modelId) return modelId;
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) throw new Error('Dieser Browser unterstützt kein WebGPU. Auf dem iPad ab iPadOS 26 in Safari, sonst in Chrome oder Edge.');
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('Keine passende Grafikeinheit gefunden (WebGPU).');
  modelId = adapter.features.has('shader-f16') ? MODEL_F16 : MODEL_F32;
  return modelId;
}

export function webgpuSupported() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

let engine: Promise<MLCEngine> | null = null;
export type Progress = (p: { progress: number; text: string }) => void;

/** Loads (and on first use downloads) the model. */
export function loadModel(onProgress?: Progress): Promise<MLCEngine> {
  if (!engine) {
    engine = (async () => {
      const id = await pickModel();
      const webllm = await import('@mlc-ai/web-llm');
      return webllm.CreateMLCEngine(id, { initProgressCallback: (r) => onProgress?.({ progress: r.progress, text: r.text }) });
    })();
    engine.catch(() => (engine = null));
  }
  return engine;
}

export async function isModelDownloaded(): Promise<boolean> {
  try {
    const id = await pickModel();
    const webllm = await import('@mlc-ai/web-llm');
    return await webllm.hasModelInCache(id);
  } catch {
    return false;
  }
}

export async function deleteModel() {
  const id = await pickModel();
  const webllm = await import('@mlc-ai/web-llm');
  if (engine) {
    (await engine).unload().catch(() => {});
    engine = null;
  }
  await webllm.deleteModelAllInfoInCache(id);
}

async function askJson<T>(system: string, user: string, schema: object, onProgress?: Progress): Promise<T> {
  const e = await loadModel(onProgress);
  const res = await e.chat.completions.create({
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: 0,
    max_tokens: 700,
    response_format: { type: 'json_object', schema: JSON.stringify(schema) },
  });
  const text = res.choices[0]?.message?.content ?? '';
  return JSON.parse(text) as T;
}

/** Turns a free-text description into a room programme. */
export async function understandDescription(text: string, onProgress?: Progress): Promise<RoomProgram> {
  const schema = {
    type: 'object',
    properties: {
      total_area: { type: 'number' },
      open_kitchen: { type: 'boolean' },
      rooms: {
        type: 'array',
        items: {
          type: 'object',
          properties: { type: { type: 'string', enum: ROOM_KINDS }, name: { type: 'string' }, area: { type: 'number' } },
          required: ['type', 'name', 'area'],
        },
      },
    },
    required: ['total_area', 'open_kitchen', 'rooms'],
  };
  const system = `Du planst Wohnungsgrundrisse. Lies die Beschreibung und liste alle Räume auf, die die Wohnung braucht (ohne Flur).
Typen: wohnen, schlafen, kind, arbeiten, kueche, essen, bad, wc, abstell, hwr, sonstig.
„3-Zimmer-Wohnung“ heißt: Wohnzimmer + 2 weitere Zimmer, dazu immer Küche (außer bei offener Küche) und Bad.
area ist die gewünschte Fläche in m² oder 0, wenn unbekannt. total_area ist die Gesamtfläche oder 0.
Antworte nur mit JSON.`;
  const r = await askJson<{ total_area: number; open_kitchen: boolean; rooms: { type: string; name: string; area: number }[] }>(system, text, schema, onProgress);
  const rooms = (r.rooms ?? [])
    .filter((x) => ROOM_KINDS.includes(x.type as RoomKind) && x.type !== 'flur')
    .slice(0, 14)
    .map((x) => ({ kind: x.type as RoomKind, name: x.name?.trim() || KIND_NAMES[x.type as RoomKind], area: x.area > 1 && x.area < 120 ? x.area : undefined }));
  if (!rooms.length) throw new Error('Das Modell hat keine Räume erkannt.');
  if (!rooms.some((x) => x.kind === 'bad')) rooms.push({ kind: 'bad', name: KIND_NAMES.bad, area: undefined });
  return { totalArea: r.total_area > 10 && r.total_area < 1000 ? r.total_area : undefined, openKitchen: !!r.open_kitchen, rooms };
}

const TYPES: FurnitureType[] = ['sofa', 'cornerSofa', 'armchair', 'coffeeTable', 'sideTable', 'sideboard', 'bookcase', 'piano', 'fireplace', 'bed', 'bedSingle', 'nightstand', 'dresser', 'crib', 'bunkBed', 'table', 'roundTable', 'chair', 'desk', 'officeChair', 'wardrobe', 'shelf', 'tv', 'kitchen', 'fridge', 'bathtub', 'shower', 'toilet', 'sink', 'washer', 'dryer', 'plant', 'lamp', 'rug', 'mirror', 'wallArt', 'aquarium'];

/** Turns furnishing wishes into pieces to add or leave out. */
export async function understandWishes(text: string, roomName: string, onProgress?: Progress): Promise<FurnishOptions> {
  const schema = {
    type: 'object',
    properties: {
      add: { type: 'array', items: { type: 'string', enum: TYPES } },
      remove: { type: 'array', items: { type: 'string', enum: TYPES } },
      seats: { type: 'integer' },
    },
    required: ['add', 'remove', 'seats'],
  };
  const system = `Du hilfst beim Einrichten des Raums „${roomName}“. Übersetze die Wünsche in Möbeltypen.
Typen: sofa, cornerSofa (Ecksofa), armchair (Sessel), coffeeTable (Couchtisch), sideTable, sideboard, bookcase (Bücherregal), piano, fireplace (Kamin), bed (Doppelbett), bedSingle, nightstand, dresser (Kommode), crib (Babybett), bunkBed, table (Esstisch), roundTable, chair, desk (Schreibtisch), officeChair, wardrobe (Kleiderschrank), shelf (Regal), tv, kitchen, fridge, bathtub, shower, toilet, sink, washer, dryer, plant, lamp, rug (Teppich), mirror, wallArt (Bild), aquarium.
add = gewünschte Möbel, remove = ausdrücklich unerwünschte Möbel, seats = Sitzplätze am Esstisch oder 0.
Antworte nur mit JSON.`;
  const r = await askJson<{ add: string[]; remove: string[]; seats: number }>(system, text, schema, onProgress);
  const spot = (t: FurnitureType): Want['spot'] =>
    t === 'table' || t === 'rug' ? 'center' : t === 'desk' ? 'wall-window' : t === 'plant' || t === 'lamp' || t === 'armchair' || t === 'bathtub' || t === 'shower' || t === 'bedSingle' ? 'wall-corner' : t === 'sofa' || t === 'bed' ? 'wall-center' : 'wall-free';
  const valid = (t: string): t is FurnitureType => TYPES.includes(t as FurnitureType);
  return {
    extra: (r.add ?? []).filter(valid).map((t) => ({ type: t, spot: spot(t) })),
    remove: (r.remove ?? []).filter(valid),
    seats: r.seats > 0 && r.seats <= 10 ? r.seats : undefined,
  };
}
