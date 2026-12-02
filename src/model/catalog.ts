import type { FurnitureType } from './types';

export interface CatalogItem {
  type: FurnitureType;
  name: string;
  category: 'Wohnen' | 'Schlafen' | 'Essen & Arbeiten' | 'Küche' | 'Bad & Technik' | 'Deko' | 'Außen' | 'Bauteile';
  /** Extra search words. */
  tags?: string;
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
  { type: 'bathtub', name: 'Badewanne', category: 'Bad & Technik', w: 1.7, d: 0.75, h: 0.58, color: '#f6f6f4' },
  { type: 'shower', name: 'Dusche', category: 'Bad & Technik', w: 0.9, d: 0.9, h: 2.0, color: '#f6f6f4' },
  { type: 'toilet', name: 'WC', category: 'Bad & Technik', w: 0.38, d: 0.62, h: 0.42, color: '#f8f8f6' },
  { type: 'sink', name: 'Waschtisch', category: 'Bad & Technik', w: 0.7, d: 0.48, h: 0.85, color: '#f8f8f6' },
  { type: 'plant', name: 'Pflanze', category: 'Deko', w: 0.5, d: 0.5, h: 1.1, color: '#6f8f5e' },
  { type: 'lamp', name: 'Stehlampe', category: 'Deko', w: 0.4, d: 0.4, h: 1.6, color: '#2f2b28' },
  { type: 'stairs', name: 'Treppe (gerade)', category: 'Bauteile', w: 1.0, d: 3.6, h: 2.8, color: '#c9a27a' },

  { type: 'cornerSofa', name: 'Ecksofa', category: 'Wohnen', w: 2.7, d: 2.0, h: 0.82, color: '#9aa3a6', tags: 'couch l-form wohnlandschaft' },
  { type: 'coffeeTable', name: 'Couchtisch', category: 'Wohnen', w: 1.1, d: 0.6, h: 0.42, color: '#a77c56', tags: 'wohnzimmertisch' },
  { type: 'sideTable', name: 'Beistelltisch', category: 'Wohnen', w: 0.45, d: 0.45, h: 0.55, color: '#3f3a36' },
  { type: 'sideboard', name: 'Sideboard', category: 'Wohnen', w: 1.8, d: 0.45, h: 0.8, color: '#7a5a40', tags: 'anrichte kommode' },
  { type: 'bookcase', name: 'Bücherregal hoch', category: 'Wohnen', w: 0.9, d: 0.32, h: 2.1, color: '#e9e2d6', tags: 'regal bücher' },
  { type: 'pouf', name: 'Pouf', category: 'Wohnen', w: 0.5, d: 0.5, h: 0.42, color: '#b5683b', tags: 'hocker sitzsack' },
  { type: 'fireplace', name: 'Kaminofen', category: 'Wohnen', w: 0.6, d: 0.5, h: 1.2, color: '#2b2826', tags: 'kamin ofen' },
  { type: 'piano', name: 'Klavier', category: 'Wohnen', w: 1.5, d: 0.6, h: 1.25, color: '#1c1b1a', tags: 'piano instrument' },

  { type: 'nightstand', name: 'Nachttisch', category: 'Schlafen', w: 0.45, d: 0.4, h: 0.5, color: '#d9c7a8', tags: 'nachtkonsole' },
  { type: 'dresser', name: 'Kommode', category: 'Schlafen', w: 1.2, d: 0.48, h: 0.85, color: '#efe9e1' },
  { type: 'crib', name: 'Babybett', category: 'Schlafen', w: 0.66, d: 1.26, h: 0.9, color: '#f3efe8', tags: 'kinderbett gitterbett' },
  { type: 'bunkBed', name: 'Etagenbett', category: 'Schlafen', w: 0.98, d: 2.08, h: 1.6, color: '#c9a27a', tags: 'hochbett stockbett' },
  { type: 'vanity', name: 'Schminktisch', category: 'Schlafen', w: 1.0, d: 0.45, h: 0.76, color: '#f3efe8', tags: 'frisiertisch spiegel' },

  { type: 'roundTable', name: 'Runder Tisch', category: 'Essen & Arbeiten', w: 1.1, d: 1.1, h: 0.75, color: '#b98c5e', tags: 'esstisch rund' },
  { type: 'bench', name: 'Sitzbank', category: 'Essen & Arbeiten', w: 1.4, d: 0.38, h: 0.46, color: '#8a6e55', tags: 'bank' },
  { type: 'barStool', name: 'Barhocker', category: 'Essen & Arbeiten', w: 0.4, d: 0.4, h: 0.78, color: '#3f3a36', tags: 'tresen theke' },
  { type: 'officeChair', name: 'Bürostuhl', category: 'Essen & Arbeiten', w: 0.62, d: 0.62, h: 1.1, color: '#2f2b28', tags: 'drehstuhl schreibtischstuhl' },
  { type: 'filingCabinet', name: 'Rollcontainer', category: 'Essen & Arbeiten', w: 0.42, d: 0.55, h: 0.62, color: '#d9dcdf', tags: 'büro schubladen' },

  { type: 'kitchenIsland', name: 'Kücheninsel', category: 'Küche', w: 1.8, d: 0.9, h: 0.92, color: '#f2efea', tags: 'theke kochinsel' },
  { type: 'kitchenL', name: 'Küche L-Form', category: 'Küche', w: 2.8, d: 2.0, h: 0.92, color: '#f2efea', tags: 'eckküche winkel' },
  { type: 'tallCabinet', name: 'Hochschrank mit Backofen', category: 'Küche', w: 0.6, d: 0.6, h: 2.1, color: '#f2efea', tags: 'backofen vorratsschrank' },

  { type: 'doubleSink', name: 'Doppelwaschtisch', category: 'Bad & Technik', w: 1.4, d: 0.5, h: 0.85, color: '#f8f8f6', tags: 'waschbecken' },
  { type: 'washer', name: 'Waschmaschine', category: 'Bad & Technik', w: 0.6, d: 0.6, h: 0.85, color: '#f4f5f6', tags: 'wäsche' },
  { type: 'dryer', name: 'Trockner', category: 'Bad & Technik', w: 0.6, d: 0.6, h: 0.85, color: '#f4f5f6', tags: 'wäschetrockner' },
  { type: 'towelRadiator', name: 'Handtuchheizkörper', category: 'Bad & Technik', w: 0.6, d: 0.08, h: 1.2, color: '#f3f3f1', tags: 'heizung' },
  { type: 'bathCabinet', name: 'Badschrank', category: 'Bad & Technik', w: 0.4, d: 0.32, h: 1.7, color: '#f3efe8', tags: 'hochschrank' },
  { type: 'radiator', name: 'Heizkörper', category: 'Bad & Technik', w: 1.0, d: 0.1, h: 0.6, color: '#f3f3f1', tags: 'heizung' },

  { type: 'mirror', name: 'Wandspiegel', category: 'Deko', w: 0.6, d: 0.03, h: 1.6, color: '#cfe0e8', tags: 'spiegel' },
  { type: 'wallArt', name: 'Wandbild', category: 'Deko', w: 0.9, d: 0.03, h: 0.6, color: '#b5683b', tags: 'bild kunst poster' },
  { type: 'pendant', name: 'Pendelleuchte', category: 'Deko', w: 0.45, d: 0.45, h: 2.6, color: '#2f2b28', tags: 'lampe deckenlampe licht' },
  { type: 'aquarium', name: 'Aquarium', category: 'Deko', w: 1.0, d: 0.4, h: 1.25, color: '#3f3a36', tags: 'fische' },
  { type: 'bicycle', name: 'Fahrrad', category: 'Deko', w: 0.6, d: 1.75, h: 1.05, color: '#2f6fd6', tags: 'rad' },

  { type: 'tree', name: 'Baum', category: 'Außen', w: 3.0, d: 3.0, h: 6.0, color: '#5f8a4e', tags: 'garten' },
  { type: 'bush', name: 'Strauch', category: 'Außen', w: 1.2, d: 1.2, h: 1.1, color: '#6f9a58', tags: 'busch garten' },
  { type: 'hedge', name: 'Hecke', category: 'Außen', w: 3.0, d: 0.6, h: 1.6, color: '#4f7a42', tags: 'zaun garten' },
  { type: 'car', name: 'Auto', category: 'Außen', w: 1.85, d: 4.5, h: 1.5, color: '#9aa3a6', tags: 'pkw stellplatz carport' },
  { type: 'lounger', name: 'Gartenliege', category: 'Außen', w: 0.7, d: 1.9, h: 0.4, color: '#e9e2d6', tags: 'liegestuhl terrasse' },
  { type: 'parasol', name: 'Sonnenschirm', category: 'Außen', w: 2.5, d: 2.5, h: 2.4, color: '#f3ead9', tags: 'schirm terrasse' },
  { type: 'bbq', name: 'Grill', category: 'Außen', w: 1.1, d: 0.6, h: 1.05, color: '#2b2826', tags: 'barbecue terrasse' },
  { type: 'pool', name: 'Pool', category: 'Außen', w: 3.5, d: 7.0, h: 0.15, color: '#8fc7dd', tags: 'schwimmbecken garten' },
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
