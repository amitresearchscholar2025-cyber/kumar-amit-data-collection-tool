import type { LivestockCategoryDef } from '../types';

export const DEFAULT_LIVESTOCK_CATEGORIES: Omit<LivestockCategoryDef, 'createdAt'>[] = [
  {
    id: 'lcat_cow',
    projectId: null,
    code: 'cow',
    name: 'Cow',
    nameHi: 'गाय',
    supportsDairy: true,
    supportsBreedSplit: true,
    defaultBreeds: ['Sahiwal', 'Gir', 'Tharparkar', 'Hariana', 'Red Sindhi', 'Holstein Friesian (HF)', 'Jersey', 'Desi / Local'],
    purposeOptions: ['Dairy / Milk', 'Breeding', 'Sale / Income', 'Domestic Consumption', 'Mixed'],
    customFields: [],
    order: 0,
  },
  {
    id: 'lcat_buffalo',
    projectId: null,
    code: 'buffalo',
    name: 'Buffalo',
    nameHi: 'भैंस',
    supportsDairy: true,
    supportsBreedSplit: true,
    defaultBreeds: ['Murrah', 'Mehsana', 'Jaffarabadi', 'Surti', 'Bhadawari', 'Nili-Ravi', 'Local / Desi'],
    purposeOptions: ['Dairy / Milk', 'Breeding', 'Sale / Income', 'Domestic Consumption', 'Mixed'],
    customFields: [],
    order: 1,
  },
  {
    id: 'lcat_ox_bull',
    projectId: null,
    code: 'ox_bull',
    name: 'Ox / Bull',
    nameHi: 'बैल / सांड',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Hariana', 'Sahiwal', 'Kankrej', 'Nagori', 'Desi / Local'],
    purposeOptions: ['Agricultural Draft', 'Cart Transport', 'Breeding', 'Sale / Income', 'Mixed'],
    customFields: [],
    order: 2,
  },
  {
    id: 'lcat_calf',
    projectId: null,
    code: 'calf',
    name: 'Calf',
    nameHi: 'बछड़ा / पाड़ा (Calf)',
    isYoungStock: true,
    parentCategoryCode: 'cow',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Desi Cow Calf', 'Crossbred Cow Calf', 'Buffalo Calf (Murrah)', 'Local Calf'],
    purposeOptions: ['Future Dairy', 'Future Draft', 'Breeding', 'Sale / Income'],
    customFields: [],
    order: 3,
  },
  {
    id: 'lcat_heifer',
    projectId: null,
    code: 'heifer',
    name: 'Heifer',
    nameHi: 'बछिया / पड़िया (Heifer)',
    isYoungStock: true,
    parentCategoryCode: 'cow',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Desi Heifer', 'Crossbred Heifer', 'Murrah Heifer', 'Local Heifer'],
    purposeOptions: ['Future Dairy', 'Breeding', 'Sale / Income'],
    customFields: [],
    order: 4,
  },
  {
    id: 'lcat_goat',
    projectId: null,
    code: 'goat',
    name: 'Goat',
    nameHi: 'बकरी',
    supportsDairy: true,
    supportsBreedSplit: true,
    defaultBreeds: ['Barbari', 'Jamunapari', 'Beetal', 'Black Bengal', 'Sirohi', 'Local / Desi'],
    purposeOptions: ['Meat', 'Dairy / Milk', 'Sale / Income', 'Breeding', 'Mixed'],
    customFields: [],
    order: 5,
  },
  {
    id: 'lcat_sheep',
    projectId: null,
    code: 'sheep',
    name: 'Sheep',
    nameHi: 'भेड़',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Marwari', 'Chokla', 'Nali', 'Muzaffarnagari', 'Local / Desi'],
    purposeOptions: ['Wool', 'Meat', 'Sale / Income', 'Breeding', 'Mixed'],
    customFields: [],
    order: 6,
  },
  {
    id: 'lcat_pig',
    projectId: null,
    code: 'pig',
    name: 'Pig',
    nameHi: 'सुअर',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Ghungroo', 'Large White Yorkshire', 'Landrace', 'Local / Desi'],
    purposeOptions: ['Meat', 'Sale / Income', 'Breeding', 'Mixed'],
    customFields: [],
    order: 7,
  },
  {
    id: 'lcat_poultry',
    projectId: null,
    code: 'poultry',
    name: 'Poultry',
    nameHi: 'मुर्गी पालन',
    supportsDairy: false,
    supportsBreedSplit: true,
    defaultBreeds: ['Desi / Backyard', 'Kadaknath', 'Broiler', 'Layer', 'Vanaraja'],
    purposeOptions: ['Eggs', 'Meat', 'Sale / Income', 'Domestic Consumption', 'Mixed'],
    customFields: [],
    order: 8,
  },
  {
    id: 'lcat_other',
    projectId: null,
    code: 'other',
    name: 'Other',
    nameHi: 'अन्य (घोड़ा/खच्चर/ऊँट आदि)',
    supportsDairy: false,
    supportsBreedSplit: false,
    defaultBreeds: ['Horse / Mare', 'Mule', 'Donkey', 'Camel', 'Duck', 'Other'],
    purposeOptions: ['Transport', 'Agricultural Work', 'Income', 'Domestic', 'Mixed'],
    customFields: [],
    order: 9,
  },
];

export function getDefaultLivestockCategoryObjects(): LivestockCategoryDef[] {
  const now = new Date().toISOString();
  return DEFAULT_LIVESTOCK_CATEGORIES.map((c) => ({ ...c, createdAt: now }));
}

export function normalizeLivestockCode(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (s.includes('cow')) return 'cow';
  if (s.includes('buffalo')) return 'buffalo';
  if (s.includes('ox') || s.includes('bull')) return 'ox_bull';
  if (s.includes('heifer')) return 'heifer';
  if (s.includes('calf') || s.includes('calves')) return 'calf';
  if (s.includes('goat')) return 'goat';
  if (s.includes('sheep')) return 'sheep';
  if (s.includes('pig')) return 'pig';
  if (s.includes('poultry') || s.includes('chicken') || s.includes('hen')) return 'poultry';
  return s.replace(/[^a-z0-9]+/g, '_') || 'other';
}
