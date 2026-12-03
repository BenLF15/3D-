/** All lengths are in meters. Plan coordinates: x → right, y → down (3D: x → x, y → z). */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Wall {
  id: string;
  a: Vec2;
  b: Vec2;
  thickness: number;
  height: number;
}

export type OpeningKind = 'door' | 'window';

export interface Opening {
  id: string;
  wallId: string;
  kind: OpeningKind;
  /** Distance of the opening's center from wall.a along the wall. */
  offset: number;
  width: number;
  height: number;
  /** Height of the lower edge above the floor (0 for doors). */
  sill: number;
  /** Door swing side / hinge. */
  flip: boolean;
}

export type FloorMaterial = 'oak' | 'walnut' | 'tiles' | 'concrete' | 'carpet';

export interface Room {
  id: string;
  name: string;
  points: Vec2[];
  color: string;
  floor: FloorMaterial;
}

export type FurnitureType =
  | 'sofa'
  | 'armchair'
  | 'bed'
  | 'bedSingle'
  | 'table'
  | 'chair'
  | 'desk'
  | 'wardrobe'
  | 'shelf'
  | 'tv'
  | 'kitchen'
  | 'fridge'
  | 'bathtub'
  | 'shower'
  | 'toilet'
  | 'sink'
  | 'plant'
  | 'lamp'
  | 'rug'
  | 'stairs'
  // living
  | 'cornerSofa'
  | 'coffeeTable'
  | 'sideTable'
  | 'sideboard'
  | 'bookcase'
  | 'pouf'
  | 'fireplace'
  | 'piano'
  // sleeping
  | 'nightstand'
  | 'dresser'
  | 'crib'
  | 'bunkBed'
  | 'vanity'
  // dining & work
  | 'roundTable'
  | 'bench'
  | 'barStool'
  | 'officeChair'
  | 'filingCabinet'
  // kitchen
  | 'kitchenIsland'
  | 'kitchenL'
  | 'tallCabinet'
  // bath & utility
  | 'doubleSink'
  | 'washer'
  | 'dryer'
  | 'towelRadiator'
  | 'bathCabinet'
  // decor & tech
  | 'radiator'
  | 'mirror'
  | 'wallArt'
  | 'pendant'
  | 'aquarium'
  | 'bicycle'
  // outdoor
  | 'tree'
  | 'bush'
  | 'hedge'
  | 'car'
  | 'lounger'
  | 'parasol'
  | 'bbq'
  | 'pool';

export interface Furniture {
  id: string;
  type: FurnitureType;
  name: string;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** Rotation in degrees, clockwise in plan view. */
  rotation: number;
  color: string;
}

export interface Underlay {
  src: string;
  x: number;
  y: number;
  /** Width of the image in meters. */
  width: number;
  opacity: number;
}

export interface Settings {
  wallHeight: number;
  wallThickness: number;
  grid: number;
  showDimensions: boolean;
  /** Free space around the building (meters): the plot you can move in. */
  plotMargin: number;
  /** Fence/hedge around the plot. */
  plotFence: boolean;
}

/** One storey. Stairs live on the lower floor and lead up to the next one. */
export interface Floor {
  id: string;
  name: string;
  /** Clear storey height (floor to ceiling). */
  height: number;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  furniture: Furniture[];
  underlay?: Underlay;
}

/** Where the building stands; used for the map ground, neighbours and the sun. */
export interface Site {
  lat: number;
  lon: number;
  label: string;
  /** Compass bearing (degrees, clockwise from north) of the plan's "up" direction. */
  north: number;
  /** 3d: streets, buildings, green areas and trees modelled from OpenStreetMap; none: plain ground. */
  ground: '3d' | 'none';
  neighbors: boolean;
  /** 2 = created with the 3D surroundings available (older sites are upgraded to them once). */
  v?: number;
  /** Flat in an existing building, house replacing a comparable one, or decide automatically. */
  kind?: 'auto' | 'flat' | 'house';
  /** Result of the last fitting into the surroundings. */
  mode?: 'flat' | 'house' | 'free';
  /** Flat: storey of the host building (0 = ground floor). */
  level?: number;
  hostLevels?: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: Settings;
  /** Bottom to top. Always at least one. */
  floors: Floor[];
  site?: Site;
}

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'furniture'; id: string }
  | null;
