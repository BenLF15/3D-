/** A floor plan in meters (origin top-left, y down), as produced by recognition or generation. */
export interface RecognizedPlan {
  rooms: { name: string; points: { x: number; y: number }[] }[];
  doors: { x: number; y: number; width: number }[];
  windows: { x: number; y: number; width: number }[];
  notes: string;
}

export type RoomKind = 'wohnen' | 'schlafen' | 'kind' | 'arbeiten' | 'kueche' | 'essen' | 'bad' | 'wc' | 'flur' | 'abstell' | 'hwr' | 'sonstig';

export const ROOM_KINDS: RoomKind[] = ['wohnen', 'schlafen', 'kind', 'arbeiten', 'kueche', 'essen', 'bad', 'wc', 'flur', 'abstell', 'hwr', 'sonstig'];

/** What a dwelling should contain; turned into geometry by the layout generator. */
export interface RoomProgram {
  totalArea?: number;
  openKitchen: boolean;
  rooms: { kind: RoomKind; name: string; area?: number }[];
}

export const KIND_NAMES: Record<RoomKind, string> = {
  wohnen: 'Wohnzimmer',
  schlafen: 'Schlafzimmer',
  kind: 'Kinderzimmer',
  arbeiten: 'Arbeitszimmer',
  kueche: 'Küche',
  essen: 'Esszimmer',
  bad: 'Badezimmer',
  wc: 'Gäste-WC',
  flur: 'Flur',
  abstell: 'Abstellraum',
  hwr: 'Hauswirtschaft',
  sonstig: 'Zimmer',
};

/** Guesses the kind of a room from its (German) name. */
export function kindFromName(name: string): RoomKind {
  const n = name.toLowerCase();
  if (/wohn/.test(n)) return 'wohnen';
  if (/schlaf|eltern/.test(n)) return 'schlafen';
  if (/kind/.test(n)) return 'kind';
  if (/arbeit|büro|buero|office|gäste(?!-?wc)/.test(n)) return 'arbeiten';
  if (/küche|kueche|kochen/.test(n)) return 'kueche';
  if (/ess/.test(n)) return 'essen';
  if (/\bwc\b|gäste-?wc|toilette/.test(n)) return 'wc';
  if (/bad|dusch/.test(n)) return 'bad';
  if (/flur|diele|gang|eingang/.test(n)) return 'flur';
  if (/abstell|lager|ankleide/.test(n)) return 'abstell';
  if (/hauswirt|hwr|wasch|technik/.test(n)) return 'hwr';
  return 'sonstig';
}
