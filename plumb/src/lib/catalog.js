// Sample catalog used when String runs in demo mode.
// Store names are real retailers String can search; the listings below are illustrative sample data,
// not live products or live prices. In live mode, String returns real listings instead.

export const STORES = [
  { id: 'ikea', name: 'IKEA', domain: 'ikea.com', band: '$', lead: 5, shipping: 49 },
  { id: 'nathan', name:'Nathan James', domain:'nathanjames.com', band:'$$', lead:7, shipping:0 },
  { id: 'article', name: 'Article', domain: 'article.com', band: '$$', lead: 7, shipping: 49 },
  { id: 'wayfair', name:'Wayfair', domain:'wayfair.com', band:'$$', lead:7, shipping:0 },
  { id: 'target', name: 'Target', domain: 'target.com', band: '$–$$', lead: 7, shipping: 0 },
  { id: 'burrow', name: 'Burrow', domain: 'burrow.com', band: '$$', lead: 6, shipping: 0 },
  { id: 'westelm', name: 'West Elm', domain: 'westelm.com', band: '$$$', lead: 10, shipping: 79 },
  { id: 'cb2', name: 'CB2', domain: 'cb2.com', band: '$$$', lead: 12, shipping: 99 },
  { id: 'rnb', name: 'Room & Board', domain: 'roomandboard.com', band: '$$$$', lead: 14, shipping: 129 },
]
export const CART_STORES = ['ikea', 'nathan', 'article', 'wayfair']
export const SHOPPING_STORES = [...CART_STORES, 'target']
export const storeById = Object.fromEntries(STORES.map((s) => [s.id, s]))

export const STYLES = [
  { id: 'minimal', name: 'Warm minimal' },
  { id: 'midcentury', name: 'Mid-century' },
  { id: 'japandi', name: 'Japandi' },
  { id: 'industrial', name: 'Industrial' },
  { id: 'coastal', name: 'Coastal' },
  { id: 'classic', name: 'Classic' },
]
export const styleName = Object.fromEntries(STYLES.map((s) => [s.id, s.name]))

// kind -> label, schedule tag prefix
export const KINDS = {
  sofa: { label: 'Sofa', plural: 'Sofas', tag: 'SO' },
  armchair: { label: 'Lounge chair', plural: 'Lounge chairs', tag: 'AC' },
  coffee: { label: 'Coffee table', plural: 'Coffee tables', tag: 'CT' },
  side: { label: 'Side table', plural: 'Side tables', tag: 'ST' },
  rug: { label: 'Rug', plural: 'Rugs', tag: 'RG' },
  floorlamp: { label: 'Floor lamp', plural: 'Floor lamps', tag: 'LT' },
  shelf: { label: 'Bookcase', plural: 'Bookcases', tag: 'SH' },
  plant: { label: 'Planter', plural: 'Planters', tag: 'PL' },
  media: { label: 'Media console', plural: 'Media consoles', tag: 'MC' },
  bed: { label: 'Bed', plural: 'Beds', tag: 'BD' },
  nightstand: { label: 'Nightstand', plural: 'Nightstands', tag: 'NS' },
  dresser: { label: 'Dresser', plural: 'Dressers', tag: 'DR' },
  mirror: { label: 'Floor mirror', plural: 'Floor mirrors', tag: 'MR' },
  desk: { label: 'Desk', plural: 'Desks', tag: 'DK' },
  chair: { label: 'Chair', plural: 'Chairs', tag: 'CH' },
  dtable: { label: 'Dining table', plural: 'Dining tables', tag: 'DT' },
  pouf: { label: 'Pouf', plural: 'Poufs', tag: 'PF' },
  wardrobe: { label: 'Wardrobe', plural: 'Wardrobes', tag: 'WR' },
  rack: { label: 'Clothes rack', plural: 'Clothes racks', tag: 'CR' },
  vanity: { label: 'Vanity', plural: 'Vanities', tag: 'VN' },
  bench: { label: 'Bench', plural: 'Benches', tag: 'BE' },
  hamper: { label: 'Laundry hamper', plural: 'Laundry hampers', tag: 'LH' },
  shoe: { label: 'Shoe cabinet', plural: 'Shoe cabinets', tag: 'SC' },
  shoerack: { label: 'Shoe rack', plural: 'Shoe racks', tag: 'SR' },
  cabinet: { label: 'Storage cabinet', plural: 'Storage cabinets', tag: 'CA' },
  island: { label: 'Kitchen island', plural: 'Kitchen islands', tag: 'KI' },
  cart: { label: 'Rolling cart', plural: 'Rolling carts', tag: 'RC' },
  barstool: { label: 'Bar stool', plural: 'Bar stools', tag: 'BS' },
  drawers: { label: 'Drawer unit', plural: 'Drawer units', tag: 'DU' },
  sleeper: { label: 'Sleeper sofa', plural: 'Sleeper sofas', tag: 'SS' },
  daybed: { label: 'Daybed', plural: 'Daybeds', tag: 'DY' },
  recliner: { label: 'Recliner', plural: 'Recliners', tag: 'RE' },
  buffet: { label: 'Sideboard', plural: 'Sideboards', tag: 'SB' },
  bartable: { label: 'Bar table', plural: 'Bar tables', tag: 'BT' },
  stool: { label: 'Stool', plural: 'Stools', tag: 'SL' },
  standing: { label: 'Standing desk', plural: 'Standing desks', tag: 'SD' },
  divider: { label: 'Room divider', plural: 'Room dividers', tag: 'RD' },
  display: { label: 'Display cabinet', plural: 'Display cabinets', tag: 'DC' },
  chaise: { label: 'Chaise lounge', plural: 'Chaise lounges', tag: 'CL' },
  officechair: { label: 'Office chair', plural: 'Office chairs', tag: 'OC' },
  loveseat: { label: 'Loveseat', plural: 'Loveseats', tag: 'LS' },
  gaming: { label: 'Gaming desk', plural: 'Gaming desks', tag: 'GD' },
  folding: { label: 'Folding chair', plural: 'Folding chairs', tag: 'FC' },
  coat: { label: 'Coat stand', plural: 'Coat stands', tag: 'CS' },
}

export const ROOMS = [
  { id: 'living', name: 'Living room', kinds: ['sofa', 'coffee', 'rug', 'armchair', 'floorlamp', 'side', 'media', 'shelf', 'plant', 'pouf'] },
  { id: 'bedroom', name: 'Bedroom', kinds: ['bed', 'nightstand', 'rug', 'dresser', 'floorlamp', 'mirror', 'armchair', 'plant'] },
  { id: 'kitchen', name:'Kitchen', kinds:['dtable','chair','rug','plant','shelf','side'] },
  { id: 'office', name: 'Home office', kinds: ['desk', 'chair', 'shelf', 'floorlamp', 'rug', 'armchair', 'plant'] },
  { id: 'dining', name: 'Dining room', kinds: ['dtable', 'chair', 'rug', 'media', 'floorlamp', 'mirror', 'plant'] },
]
export const roomById = Object.fromEntries(ROOMS.map((r) => [r.id, r]))

// Share of the total budget a designer would typically allot per piece, by room.
export const SHARES = {
  living: { sofa: 0.36, armchair: 0.14, coffee: 0.09, rug: 0.1, floorlamp: 0.05, side: 0.04, media: 0.1, shelf: 0.08, plant: 0.02, pouf: 0.03 },
  bedroom: { bed: 0.4, nightstand: 0.08, rug: 0.1, dresser: 0.2, floorlamp: 0.05, mirror: 0.07, armchair: 0.12, plant: 0.02 },
  office: { desk: 0.3, chair: 0.18, shelf: 0.16, floorlamp: 0.07, rug: 0.12, armchair: 0.17, plant: 0.03 },
  kitchen: { dtable:.4, chair:.13, rug:.1, plant:.04, shelf:.12, side:.08 },
  dining: { dtable: 0.38, chair: 0.09, rug: 0.12, media: 0.18, floorlamp: 0.06, mirror: 0.08, plant: 0.03 },
}
// How many of each piece a room usually wants in the suggested set.
export const SET_QTY = { kitchen:{chair:2}, dining: { chair: 4 }, office: { chair: 1 }, bedroom: { nightstand: 2 } }

const W = { oak: '#C8A97E', lightoak: '#D9BF94', walnut: '#6B4A33', black: '#262626', teak: '#9A6B43', white: '#EDEBE6', ash: '#DCC7A3', brass: '#B08D57', steel: '#8E9193' }

// [store, name, kind, variant, styles, colorName, color, wood, price, [w,d,h] cm]
const RAW = [
  // Sofas
  ['ikea', 'Vallby 3-seat sofa', 'sofa', 'track', ['minimal', 'japandi'], 'Oat', '#D9CDB8', W.lightoak, 599, [214, 88, 78]],
  ['ikea', 'Havsö sofa', 'sofa', 'roll', ['classic', 'coastal'], 'Slate blue', '#5C7389', W.black, 749, [204, 93, 84]],
  ['article', 'Torvi sofa', 'sofa', 'track', ['midcentury'], 'Rust', '#A4532F', W.walnut, 1399, [212, 90, 80]],
  ['article', 'Lune boucle sofa', 'sofa', 'roll', ['minimal', 'japandi'], 'Ivory', '#ECE7DC', W.oak, 1649, [218, 95, 74]],
  ['burrow', 'Field modular sofa', 'sofa', 'track', ['minimal', 'coastal'], 'Sage', '#9AA88E', W.oak, 1595, [221, 94, 81]],
  ['burrow', 'Union 3-seat', 'sofa', 'track', ['midcentury', 'industrial'], 'Charcoal', '#3E4042', W.black, 1395, [206, 90, 79]],
  ['westelm', 'Harlow sofa', 'sofa', 'roll', ['classic', 'midcentury'], 'Forest', '#2F4A3A', W.walnut, 2199, [216, 96, 82]],
  ['westelm', 'Marin deep sofa', 'sofa', 'roll', ['coastal', 'minimal'], 'Sand', '#CDB998', W.oak, 2399, [228, 104, 76]],
  ['cb2', 'Strand leather sofa', 'sofa', 'track', ['industrial', 'midcentury'], 'Cognac', '#8B4F2B', W.black, 3299, [220, 92, 76]],
  ['rnb', 'Avery sofa', 'sofa', 'track', ['minimal', 'classic'], 'Oat', '#CFC2AB', W.walnut, 2899, [218, 94, 80]],
  ['rnb', 'Kade sofa', 'sofa', 'roll', ['japandi', 'minimal'], 'Charcoal', '#4A4B4C', W.oak, 3149, [224, 97, 74]],

  // Lounge chairs
  ['ikea', 'Sälta lounge chair', 'armchair', 'track', ['japandi', 'minimal'], 'Oat', '#D9CDB8', W.ash, 249, [72, 80, 76]],
  ['ikea', 'Ronne armchair', 'armchair', 'roll', ['classic', 'coastal'], 'Navy', '#2D3A55', W.black, 329, [80, 82, 82]],
  ['article', 'Kent lounge chair', 'armchair', 'track', ['midcentury', 'industrial'], 'Cognac', '#8B4F2B', W.walnut, 899, [76, 84, 78]],
  ['burrow', 'Field armchair', 'armchair', 'track', ['minimal', 'coastal'], 'Sage', '#9AA88E', W.oak, 795, [86, 94, 81]],
  ['westelm', 'Lyle swivel chair', 'armchair', 'roll', ['minimal', 'japandi'], 'Ivory', '#ECE7DC', W.oak, 999, [80, 80, 74]],
  ['cb2', 'Bowie chair', 'armchair', 'roll', ['midcentury'], 'Mustard', '#C9A043', W.walnut, 1199, [82, 84, 76]],
  ['rnb', 'Linn chair', 'armchair', 'track', ['classic', 'minimal'], 'Rust', '#A4532F', W.walnut, 1399, [79, 86, 80]],

  // Coffee tables
  ['ikea', 'Lindvik coffee table', 'coffee', 'rect', ['minimal', 'japandi'], 'Light oak', W.lightoak, W.lightoak, 129, [110, 60, 42]],
  ['ikea', 'Borga round table', 'coffee', 'round', ['industrial'], 'Black', '#262626', W.black, 99, [80, 80, 45]],
  ['article', 'Seno coffee table', 'coffee', 'rect', ['midcentury'], 'Walnut', W.walnut, W.walnut, 449, [120, 60, 40]],
  ['burrow', 'Serif coffee table', 'coffee', 'round', ['minimal', 'midcentury'], 'Oak', W.oak, W.oak, 395, [90, 90, 41]],
  ['westelm', 'Mill drum table', 'coffee', 'drum', ['minimal', 'coastal'], 'White oak', W.ash, W.ash, 699, [91, 91, 38]],
  ['cb2', 'Plinth travertine table', 'coffee', 'drum', ['minimal', 'japandi', 'classic'], 'Travertine', '#D8CDBB', '#D8CDBB', 1199, [100, 100, 33]],
  ['rnb', 'Parsons coffee table', 'coffee', 'rect', ['classic', 'minimal'], 'Walnut', W.walnut, W.walnut, 899, [122, 61, 41]],
  ['cb2', 'Gauge steel table', 'coffee', 'rect', ['industrial'], 'Steel', '#55585A', W.steel, 649, [116, 58, 38]],

  // Side tables
  ['ikea', 'Tolva side table', 'side', 'round', ['minimal', 'japandi'], 'Light oak', W.lightoak, W.lightoak, 49, [45, 45, 52]],
  ['article', 'Pon side table', 'side', 'round', ['midcentury'], 'Walnut', W.walnut, W.walnut, 199, [46, 46, 56]],
  ['westelm', 'Ceramic drum side table', 'side', 'drum', ['coastal', 'minimal'], 'Sage', '#9AA88E', '#9AA88E', 249, [40, 40, 50]],
  ['cb2', 'Rail side table', 'side', 'round', ['industrial'], 'Black', '#262626', W.black, 229, [42, 42, 55]],
  ['rnb', 'Tulsa side table', 'side', 'round', ['classic', 'minimal'], 'Oak', W.oak, W.oak, 349, [48, 48, 56]],

  // Rugs
  ['ikea', 'Kolby flatweave rug', 'rug', 'stripe', ['coastal', 'minimal'], 'Sand', '#CDB998', W.oak, 149, [240, 170, 1]],
  ['ikea', 'Sorte low-pile rug', 'rug', 'solid', ['industrial', 'minimal'], 'Charcoal', '#4A4B4C', W.oak, 119, [230, 160, 1]],
  ['article', 'Alto wool rug', 'rug', 'border', ['midcentury', 'classic'], 'Rust', '#A4532F', W.oak, 599, [244, 305, 1]],
  ['westelm', 'Grid wool rug', 'rug', 'grid', ['minimal', 'japandi'], 'Ivory', '#E6E0D3', W.oak, 799, [244, 305, 1]],
  ['westelm', 'Coast jute rug', 'rug', 'solid', ['coastal', 'japandi'], 'Jute', '#BFA57C', W.oak, 449, [244, 305, 1]],
  ['cb2', 'Field hand-knotted rug', 'rug', 'border', ['classic'], 'Navy', '#2D3A55', W.oak, 1499, [244, 305, 1]],
  ['rnb', 'Hollis wool rug', 'rug', 'grid', ['minimal', 'classic'], 'Sage', '#9AA88E', W.oak, 1199, [244, 305, 1]],

  // Floor lamps
  ['ikea', 'Ljus floor lamp', 'floorlamp', 'drum', ['minimal', 'japandi'], 'Linen', '#E8E1D2', W.lightoak, 59, [36, 36, 154]],
  ['article', 'Tole floor lamp', 'floorlamp', 'cone', ['midcentury'], 'Brass', '#E8E1D2', W.brass, 299, [38, 38, 160]],
  ['westelm', 'Arc globe lamp', 'floorlamp', 'globe', ['midcentury', 'classic'], 'Opal', '#F2EFE8', W.brass, 449, [40, 40, 168]],
  ['cb2', 'Rod task lamp', 'floorlamp', 'cone', ['industrial'], 'Black', '#2A2A2A', W.black, 279, [32, 32, 150]],
  ['rnb', 'Paper lantern lamp', 'floorlamp', 'globe', ['japandi', 'minimal'], 'Rice paper', '#F2EEE4', W.oak, 399, [44, 44, 162]],

  // Bookcases
  ['ikea', 'Hylla bookcase', 'shelf', 'open', ['minimal', 'industrial'], 'White', W.white, W.white, 89, [80, 30, 202]],
  ['article', 'Kona bookcase', 'shelf', 'open', ['midcentury'], 'Walnut', W.walnut, W.walnut, 699, [86, 36, 180]],
  ['westelm', 'Mid-century bookshelf', 'shelf', 'open', ['midcentury', 'classic'], 'Oak', W.oak, W.oak, 899, [92, 38, 178]],
  ['cb2', 'Frame steel shelf', 'shelf', 'frame', ['industrial'], 'Black', '#262626', W.black, 599, [90, 35, 190]],
  ['rnb', 'Linear bookcase', 'shelf', 'open', ['minimal', 'japandi'], 'Light oak', W.lightoak, W.lightoak, 1249, [91, 36, 183]],

  // Planters
  ['ikea', 'Grönt olive tree', 'plant', 'olive', ['minimal', 'coastal', 'classic'], 'White pot', W.white, W.white, 39, [40, 40, 120]],
  ['westelm', 'Fiddle leaf in clay pot', 'plant', 'fiddle', ['japandi', 'minimal', 'midcentury'], 'Terracotta pot', '#B5643F', '#B5643F', 129, [45, 45, 140]],
  ['cb2', 'Bird of paradise, black pot', 'plant', 'fiddle', ['industrial', 'midcentury'], 'Black pot', '#262626', '#262626', 179, [50, 50, 150]],
  ['burrow', 'Snake plant, stone pot', 'plant', 'snake', ['japandi', 'industrial', 'minimal'], 'Stone pot', '#A9A59C', '#A9A59C', 79, [30, 30, 80]],

  // Media consoles / sideboards
  ['ikea', 'Låda low console', 'media', 'doors', ['minimal'], 'White', W.white, W.lightoak, 179, [160, 40, 48]],
  ['article', 'Seno media unit', 'media', 'slats', ['midcentury'], 'Walnut', W.walnut, W.walnut, 899, [180, 42, 56]],
  ['burrow', 'Range sideboard', 'media', 'doors', ['minimal', 'japandi'], 'Oak', W.oak, W.oak, 1095, [160, 42, 66]],
  ['westelm', 'Fluted console', 'media', 'slats', ['classic', 'coastal'], 'White oak', W.ash, W.ash, 1299, [182, 45, 66]],
  ['cb2', 'Volume steel console', 'media', 'doors', ['industrial'], 'Black', '#262626', W.black, 1149, [170, 43, 52]],
  ['rnb', 'Calder media cabinet', 'media', 'doors', ['classic', 'minimal'], 'Walnut', W.walnut, W.walnut, 1899, [190, 46, 60]],

  // Poufs
  ['ikea', 'Knopp pouf', 'pouf', 'round', ['coastal', 'minimal'], 'Sand', '#CDB998', W.oak, 49, [50, 50, 40]],
  ['westelm', 'Leather pouf', 'pouf', 'round', ['midcentury', 'industrial'], 'Cognac', '#8B4F2B', W.oak, 299, [55, 55, 38]],
  ['article', 'Boucle ottoman', 'pouf', 'round', ['minimal', 'japandi'], 'Ivory', '#ECE7DC', W.oak, 249, [60, 60, 40]],

  // Beds
  ['ikea', 'Ränna low bed', 'bed', 'platform', ['minimal', 'japandi'], 'Light oak', W.lightoak, W.lightoak, 299, [166, 212, 92]],
  ['article', 'Seno queen bed', 'bed', 'platform', ['midcentury'], 'Walnut', W.walnut, W.walnut, 1099, [168, 216, 96]],
  ['burrow', 'Upholstered queen bed', 'bed', 'upholstered', ['minimal', 'coastal'], 'Oat', '#D9CDB8', W.oak, 1295, [170, 220, 110]],
  ['westelm', 'Channel-tufted bed', 'bed', 'upholstered', ['classic', 'midcentury'], 'Forest', '#2F4A3A', W.walnut, 1899, [172, 222, 120]],
  ['rnb', 'Hudson platform bed', 'bed', 'platform', ['minimal', 'japandi', 'classic'], 'Oak', W.oak, W.oak, 2299, [170, 218, 98]],
  ['cb2', 'Steel frame bed', 'bed', 'platform', ['industrial'], 'Black', '#262626', W.black, 1399, [168, 214, 100]],

  // Nightstands
  ['ikea', 'Knut nightstand', 'nightstand', 'drawer', ['minimal'], 'White', W.white, W.lightoak, 69, [45, 38, 52]],
  ['article', 'Seno nightstand', 'nightstand', 'drawer', ['midcentury'], 'Walnut', W.walnut, W.walnut, 349, [50, 40, 56]],
  ['westelm', 'Oak nightstand', 'nightstand', 'drawer', ['japandi', 'coastal'], 'White oak', W.ash, W.ash, 449, [48, 40, 58]],
  ['rnb', 'Grove nightstand', 'nightstand', 'drawer', ['classic', 'minimal'], 'Walnut', W.walnut, W.walnut, 649, [52, 41, 60]],

  // Dressers
  ['ikea', 'Bölja 6-drawer dresser', 'dresser', 'six', ['minimal'], 'White', W.white, W.lightoak, 229, [120, 47, 78]],
  ['article', 'Seno 6-drawer dresser', 'dresser', 'six', ['midcentury'], 'Walnut', W.walnut, W.walnut, 1199, [140, 46, 80]],
  ['westelm', 'Oak 6-drawer dresser', 'dresser', 'six', ['japandi', 'coastal', 'minimal'], 'White oak', W.ash, W.ash, 1499, [142, 48, 82]],
  ['cb2', 'Black lacquer dresser', 'dresser', 'six', ['industrial', 'classic'], 'Black', '#262626', W.black, 1699, [136, 48, 80]],

  // Mirrors
  ['ikea', 'Speglo floor mirror', 'mirror', 'rect', ['minimal', 'industrial'], 'Black frame', '#262626', W.black, 79, [65, 4, 160]],
  ['westelm', 'Arched floor mirror', 'mirror', 'arch', ['classic', 'coastal', 'minimal'], 'Brass frame', W.brass, W.brass, 499, [76, 4, 183]],
  ['cb2', 'Oak floor mirror', 'mirror', 'rect', ['japandi', 'midcentury'], 'Oak frame', W.oak, W.oak, 399, [70, 4, 180]],

  // Desks
  ['ikea', 'Skrivbo desk', 'desk', 'legs', ['minimal', 'industrial'], 'White', W.white, W.lightoak, 99, [120, 60, 74]],
  ['article', 'Seno desk', 'desk', 'drawer', ['midcentury'], 'Walnut', W.walnut, W.walnut, 649, [130, 60, 76]],
  ['burrow', 'Index desk', 'desk', 'legs', ['minimal', 'japandi'], 'Oak', W.oak, W.oak, 795, [140, 66, 75]],
  ['cb2', 'Steel trestle desk', 'desk', 'legs', ['industrial'], 'Black', '#262626', W.black, 899, [150, 70, 76]],
  ['rnb', 'Linear desk', 'desk', 'drawer', ['classic', 'minimal'], 'Light oak', W.lightoak, W.lightoak, 1399, [152, 66, 76]],

  // Chairs (dining / desk)
  ['ikea', 'Rundel chair', 'chair', 'wood', ['classic', 'coastal'], 'White', W.white, W.white, 79, [43, 52, 91]],
  ['ikea', 'Tvär chair', 'chair', 'wood', ['minimal', 'japandi'], 'Light oak', W.lightoak, W.lightoak, 99, [45, 51, 81]],
  ['article', 'Kalla dining chair', 'chair', 'upholstered', ['midcentury'], 'Cognac', '#8B4F2B', W.walnut, 249, [48, 54, 80]],
  ['westelm', 'Mid-century side chair', 'chair', 'upholstered', ['midcentury', 'classic'], 'Slate blue', '#5C7389', W.walnut, 299, [48, 55, 82]],
  ['cb2', 'Rail steel chair', 'chair', 'wood', ['industrial'], 'Black', '#262626', W.black, 199, [44, 50, 80]],
  ['rnb', 'Ashby chair', 'chair', 'wood', ['japandi', 'minimal'], 'Oak', W.oak, W.oak, 399, [47, 52, 79]],

  // Dining tables
  ['ikea', 'Lövö dining table', 'dtable', 'legs', ['minimal', 'japandi'], 'Oak', W.oak, W.oak, 449, [180, 90, 74]],
  ['article', 'Seno dining table', 'dtable', 'legs', ['midcentury'], 'Walnut', W.walnut, W.walnut, 1099, [190, 92, 76]],
  ['westelm', 'Round pedestal table', 'dtable', 'pedestal', ['classic', 'coastal', 'japandi'], 'White oak', W.ash, W.ash, 1199, [120, 120, 76]],
  ['cb2', 'Steel trestle table', 'dtable', 'legs', ['industrial'], 'Black', '#262626', W.black, 1499, [200, 95, 76]],
  ['rnb', 'Linear dining table', 'dtable', 'legs', ['classic', 'minimal'], 'Walnut', W.walnut, W.walnut, 2399, [214, 97, 76]],
]

export const CATALOG = RAW.map(([store, name, kind, variant, styles, colorName, color, wood, price, dims], i) => ({
  id: `${store}-${kind}-${i}`,
  store,
  name,
  kind,
  variant,
  styles,
  colorName,
  color,
  wood,
  price,
  dims: { w: dims[0], d: dims[1], h: dims[2] },
  url: `https://www.${storeById[store].domain}/`,
  sample: true,
}))

export const productById = Object.fromEntries(CATALOG.map((p) => [p.id, p]))

export function money(n, cents = false) {
  return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })
}

export function dimsText(d) {
  return d.h <= 2 ? `${d.w} × ${d.d} cm` : `${d.w} × ${d.d} × ${d.h} cm`
}
