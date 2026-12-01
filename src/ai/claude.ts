import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { CATALOG } from '../model/catalog';
import { pointInPolygon, polygonArea, wallDir, wallLength } from '../model/geometry';
import type { Floor, FurnitureType, Room } from '../model/types';

import { getApiKey } from './key';

export const MODEL = 'claude-opus-5-5';
function client() {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('Kein Anthropic-API-Schlüssel hinterlegt (Einstellungen).');
  // The app is a static site without a backend, so the user's own key is used directly from the browser.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

/** Turns SDK errors into short German messages for the UI. */
export function describeError(e: unknown): string {
  if (e instanceof Anthropic.APIUserAbortError) return 'Abgebrochen.';
  if (e instanceof Anthropic.AuthenticationError) return 'Der API-Schlüssel wurde abgelehnt. Bitte in den Einstellungen prüfen.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Der API-Schlüssel hat keinen Zugriff auf dieses Modell.';
  if (e instanceof Anthropic.RateLimitError) return 'Zu viele Anfragen – bitte kurz warten und erneut versuchen.';
  if (e instanceof Anthropic.BadRequestError) return `Anfrage abgelehnt: ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError) return 'Keine Verbindung zur Anthropic-API.';
  if (e instanceof Anthropic.APIError) return `API-Fehler ${e.status ?? ''}: ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------- floor plan recognition

const Point = z.object({ x: z.number(), y: z.number() });

const PlanSchema = z.object({
  scale_reasoning: z.string().describe('How the scale in meters was determined (dimension labels, door widths, given hints).'),
  rooms: z.array(
    z.object({
      name: z.string().describe('German room name, e.g. Wohnzimmer, Küche, Bad, Flur, Schlafzimmer.'),
      points: z.array(Point).describe('Outline of the room along the wall centre lines, in meters, clockwise.'),
    }),
  ),
  doors: z.array(z.object({ x: z.number(), y: z.number(), width: z.number() })).describe('Door centres on walls, in meters.'),
  windows: z.array(z.object({ x: z.number(), y: z.number(), width: z.number() })).describe('Window centres on walls, in meters.'),
  notes: z.string().describe('Short German note for the user about uncertainties.'),
});

export type RecognizedPlan = z.infer<typeof PlanSchema>;

export interface PlanHints {
  /** Total living area in m², if known. */
  area?: number;
  /** Free-text description or extra hints from the user. */
  text?: string;
}

const PLAN_SYSTEM = `You convert floor plans into precise geometry for a home-planning app.

Coordinate system: meters, origin at the top-left corner of the plan, x to the right, y downwards. Room outlines follow the centre lines of the walls, so two neighbouring rooms share exactly the same edge coordinates. Use straight, axis-aligned edges wherever the plan shows them and keep rooms closed (do not repeat the first point).

Determine the scale from printed dimensions first; otherwise from typical sizes (interior doors are 0.8–1.0 m wide, a bathtub 1.7 m long) and from any total area the user gives. Report doors and windows as the centre point of the opening lying on the wall line, with the clear width in meters.

Include every room, including hallways, bathrooms and storage rooms. Balconies only if they are drawn. If the input is only a text description, design a plausible, buildable layout that matches it.`;

export async function recognizePlan(
  image: { data: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' } | null,
  hints: PlanHints,
  signal?: AbortSignal,
): Promise<RecognizedPlan> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } });
  const parts = [image ? 'Convert this floor plan into the geometry format.' : 'Create a floor plan from this description.'];
  if (hints.area) parts.push(`The total living area is about ${hints.area} m².`);
  if (hints.text?.trim()) parts.push(`Notes from the user: ${hints.text.trim()}`);
  content.push({ type: 'text', text: parts.join('\n') });

  const stream = client().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: betaZodOutputFormat(PlanSchema) },
      system: PLAN_SYSTEM,
      messages: [{ role: 'user', content }],
    },
    { signal },
  );
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Die KI hat diese Anfrage abgelehnt.');
  if (msg.stop_reason === 'max_tokens') throw new Error('Die Antwort war zu lang. Bitte einen einfacheren Ausschnitt verwenden.');
  if (!msg.parsed_output) throw new Error('Die Antwort konnte nicht gelesen werden.');
  return msg.parsed_output;
}

// ---------------------------------------------------------------- room furnishing

const FURNISHABLE = CATALOG.filter((c) => c.type !== 'stairs');
const FurnitureEnum = z.enum(FURNISHABLE.map((c) => c.type) as [FurnitureType, ...FurnitureType[]]);

const FurnishSchema = z.object({
  items: z.array(
    z.object({
      type: FurnitureEnum,
      x: z.number().describe('Centre x in meters (plan coordinates).'),
      y: z.number().describe('Centre y in meters (plan coordinates).'),
      rotation: z.number().describe('Degrees clockwise; 0 = front faces +y (down in the plan).'),
      width: z.number().describe('Width in meters (along the piece’s own x axis).'),
      depth: z.number().describe('Depth in meters (along the piece’s own y axis).'),
    }),
  ),
  notes: z.string().describe('One or two German sentences explaining the arrangement.'),
});

export type FurnishResult = z.infer<typeof FurnishSchema>;

const FURNISH_SYSTEM = `You are an interior designer placing furniture in one room of a floor plan.

Coordinates are in meters: x to the right, y downwards. Each piece is a rectangle given by its centre (x, y), its width (own x axis), its depth (own y axis) and a rotation in degrees clockwise. At rotation 0 the back of the piece points to −y (up) and its front, where you sit or open it, faces +y (down). So a piece standing against the top wall uses rotation 0, against the right wall 90, against the bottom wall 180 and against the left wall 270.

Rules: every piece lies completely inside the room, at least 2 cm from the wall line plus half the wall thickness. Pieces never overlap (rugs may lie under tables and sofas). Keep door swing areas (a quarter circle with the door width as radius on the side the door opens into) and a 0.8 m path from each door free. Do not block windows with tall pieces. Use typical dimensions from the catalogue unless the room needs smaller ones.`;

export async function furnishRoom(floor: Floor, room: Room, style: string, keepExisting: boolean, signal?: AbortSignal): Promise<FurnishResult> {
  const fmt = (n: number) => Math.round(n * 100) / 100;
  const openings = floor.openings
    .map((o) => {
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) return null;
      const d = wallDir(w);
      const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
      const near = room.points.some((p, i) => {
        const q = room.points[(i + 1) % room.points.length];
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        if (len < 1e-6) return false;
        const t = ((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / (len * len);
        const px = p.x + (q.x - p.x) * t;
        const py = p.y + (q.y - p.y) * t;
        return t >= 0 && t <= 1 && Math.hypot(px - c.x, py - c.y) < 0.2;
      });
      if (!near) return null;
      return `${o.kind === 'door' ? 'Door' : `Window (sill ${fmt(o.sill)} m)`} centred at (${fmt(c.x)}, ${fmt(c.y)}), ${fmt(o.width)} m wide, on a wall of thickness ${fmt(w.thickness)} m from (${fmt(w.a.x)}, ${fmt(w.a.y)}) to (${fmt(w.b.x)}, ${fmt(w.b.y)}), length ${fmt(wallLength(w))} m`;
    })
    .filter(Boolean);
  const existing = keepExisting
    ? floor.furniture.filter((f) => f.type !== 'stairs' && pointInPolygon({ x: f.x, y: f.y }, room.points))
        .map((f) => `${f.type} at (${fmt(f.x)}, ${fmt(f.y)}), ${fmt(f.w)}×${fmt(f.d)} m, rotation ${f.rotation}°`)
    : [];

  const text = [
    `Room "${room.name}", area ${fmt(polygonArea(room.points))} m².`,
    `Outline (wall centre lines): ${room.points.map((p) => `(${fmt(p.x)}, ${fmt(p.y)})`).join(' → ')}.`,
    openings.length ? `Openings:\n- ${openings.join('\n- ')}` : 'No doors or windows were found on this room.',
    existing.length ? `Keep these existing pieces and do not overlap them:\n- ${existing.join('\n- ')}` : 'The room is empty.',
    `Catalogue (type: name, typical width × depth):\n${FURNISHABLE.map((c) => `- ${c.type}: ${c.name}, ${c.w} × ${c.d} m`).join('\n')}`,
    style.trim() ? `Wishes of the user: ${style.trim()}` : 'Furnish it in a way that suits the room name and size.',
    'Return only the new pieces.',
  ].join('\n\n');

  const stream = client().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(FurnishSchema) },
      system: FURNISH_SYSTEM,
      messages: [{ role: 'user', content: text }],
    },
    { signal },
  );
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Die KI hat diese Anfrage abgelehnt.');
  if (!msg.parsed_output) throw new Error('Die Antwort konnte nicht gelesen werden.');
  return msg.parsed_output;
}

// ---------------------------------------------------------------- image helper

/** Reads an image file and scales it down so the long edge is at most 1568 px (JPEG). */
export async function prepareImage(file: File): Promise<{ data: string; mediaType: 'image/jpeg' }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
      i.src = url;
    });
    const scale = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.9).split(',')[1], mediaType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
