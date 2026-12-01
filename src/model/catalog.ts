import type { FurnitureType } from './types';

export interface CatalogItem {
  type: FurnitureType;
  name: string;
  category: 'Wohnen' | 'Schlafen' | 'Essen & Arbeiten' | 'Küche' | 'Bad' | 'Deko' | 'Bauteile';
  w: number;
  d: number;
  h: number;
  color: string;
}

export const CATALOG: CatalogItem[] = [
  { type: 'sofa', name: 'Sofa 3-Sitzer', category: 'Wohnen', w: 2.2, d: 0.92, h: 0.82, color: '#c9bba6' },
  { type: 'armchair', name: 'Sessel', category: 'Wohnen', w: 0.85, d: 0.85, h: 0.8, color: '#a77c56' },
  { type: 'tv', name: 'TV-Board', category: 'Wohnen', w: 1.8, d: 0.42, h: 0.5, color: '#5b4a3c' },
  { type: 'shelf', name: 'Regal', category: 'Wohnen', w: 1.0, d: 0.38, h: 1.9, color: '#d9c7a8' },
  { type: 'rug', name: 'Teppich', category: 'Wohnen', w: 2.0, d: 1.4, h: 0.01, color: '#d8cfc2' },
  { type: 'bed', name: 'Doppelbett', category: 'Schlafen', w: 1.8, d: 2.1, h: 0.5, color: '#e6ddd0' },
  { type: 'bedSingle', name: 'Einzelbett', category: 'Schlafen', w: 0.95, d: 2.05, h: 0.5, color: '#dfe5ea' },
  { type: 'wardrobe', name: 'Kleiderschrank', category: 'Schlafen', w: 2.0, d: 0.62, h: 2.2, color: '#efe9e1' },
  { type: 'table', name: 'Esstisch', category: 'Essen & Arbeiten', w: 1.6, d: 0.9, h: 0.75, color: '#b98c5e' },
  { type: 'chair', name: 'Stuhl', category: 'Essen & Arbeiten', w: 0.46, d: 0.5, h: 0.85, color: '#3f3a36' },
  { type: 'desk', name: 'Schreibtisch', category: 'Essen & Arbeiten', w: 1.4, d: 0.7, h: 0.75, color: '#e9e2d6' },
  { type: 'kitchen', name: 'Küchenzeile', category: 'Küche', w: 2.8, d: 0.62, h: 0.92, color: '#f2efea' },
  { type: 'fridge', name: 'Kühlschrank', category: 'Küche', w: 0.6, d: 0.65, h: 1.85, color: '#d9dcdf' },
  { type: 'bathtub', name: 'Badewanne', category: 'Bad', w: 1.7, d: 0.75, h: 0.58, color: '#f6f6f4' },
  { type: 'shower', name: 'Dusche', category: 'Bad', w: 0.9, d: 0.9, h: 2.0, color: '#f6f6f4' },
  { type: 'toilet', name: 'WC', category: 'Bad', w: 0.38, d: 0.62, h: 0.42, color: '#f8f8f6' },
  { type: 'sink', name: 'Waschtisch', category: 'Bad', w: 0.7, d: 0.48, h: 0.85, color: '#f8f8f6' },
  { type: 'plant', name: 'Pflanze', category: 'Deko', w: 0.5, d: 0.5, h: 1.1, color: '#6f8f5e' },
  { type: 'lamp', name: 'Stehlampe', category: 'Deko', w: 0.4, d: 0.4, h: 1.6, color: '#2f2b28' },
  { type: 'stairs', name: 'Treppe (gerade)', category: 'Bauteile', w: 1.0, d: 3.6, h: 2.8, color: '#c9a27a' },
];

export const catalogItem = (t: FurnitureType) => CATALOG.find((c) => c.type === t)!;

export const ROOM_COLORS = ['#efe4d2', '#dde6ea', '#e6e0ec', '#e4ebdc', '#f1ddd6', '#e8e4dc', '#f3ecd6'];

export const FLOOR_LABELS: Record<string, string> = {
  oak: 'Eiche',
  walnut: 'Nussbaum',
  tiles: 'Fliesen',
  concrete: 'Beton',
  carpet: 'Teppich',
};

export const ROOM_PRESETS = ['Wohnzimmer', 'Schlafzimmer', 'Küche', 'Badezimmer', 'Flur', 'Kinderzimmer', 'Arbeitszimmer', 'WC', 'Abstellraum', 'Balkon'];
