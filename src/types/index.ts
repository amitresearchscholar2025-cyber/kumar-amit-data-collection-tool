// Core domain types for KumarAmit Data Collection Tool

export type AppMode = 'single' | 'multi';
export type LanguageMode = 'en' | 'hi' | 'both';
export type ThemeMode = 'light' | 'dark';
export type DateFormat = 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY';
export type SurveyLayout = 'section' | 'single';

export type NavSection =
  | 'dashboard'
  | 'projects'
  | 'forms'
  | 'collect'
  | 'geo'
  | 'respondents'
  | 'sampling'
  | 'data'
  | 'quality'
  | 'stats'
  | 'gis'
  | 'export'
  | 'team'
  | 'trash'
  | 'account'
  | 'backup'
  | 'settings';

export type UserRole = 'owner' | 'assistant' | 'investigator' | 'reviewer';

export interface PermissionSet {
  manageProjects: boolean;
  manageTeam: boolean;
  editForms: boolean;
  manageGeo: boolean;
  collectData: boolean;
  editOwnRecords: boolean;
  editAllRecords: boolean;
  deleteRecords: boolean;
  reviewRecords: boolean;
  approveRecords: boolean;
  viewAllData: boolean;
  runStats: boolean;
  exportData: boolean;
  exportRawIdentifiers: boolean;
  manageBackups: boolean;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  phone?: string;
  institution?: string;
  role: UserRole;
  permissions: PermissionSet;
  passwordHash?: string;
  passwordSalt?: string;
  recoveryCodeHash?: string;
  recoveryCodeSalt?: string;
  emailVerified?: boolean;
  authProvider?: 'local' | 'firebase' | 'supabase' | 'google';
  cloudUserId?: string;
  assignedProjectIds: string[];
  assignedGeoUnitIds: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GeoLevelDef {
  id: string;
  name: string;
  nameHi?: string;
  order: number;
  codePrefix: string;
  isPrimaryUnit?: boolean; // e.g., Village or Household
}

export type ProjectStatus = 'active' | 'paused' | 'completed' | 'archived';
export type DataNature = 'primary' | 'secondary' | 'both';

export type SamplingTechnique =
  | 'simple_random'
  | 'systematic'
  | 'stratified'
  | 'cluster'
  | 'multistage'
  | 'purposive'
  | 'convenience'
  | 'custom';

export interface ResearchProject {
  id: string;
  code: string;
  title: string;
  topic: string;
  objectives: string;
  researchQuestions: string;
  studyArea: string;
  methodology: string;
  researchPeriod: string;
  dataCollectionPeriod: string;
  dataType: DataNature;
  samplingTechnique: SamplingTechnique;
  targetSampleSize: number;
  description: string;
  status: ProjectStatus;
  gpsEnabled: boolean;
  anonymizeByDefault: boolean;
  defaultLanguage: LanguageMode;
  hierarchyLevels: GeoLevelDef[];
  activeQuestionnaireId?: string;
  ownerUserId?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface GeoUnit {
  id: string;
  projectId: string;
  levelId: string;
  levelOrder: number;
  parentId: string | null;
  code: string;
  name: string;
  nameHi?: string;
  lat?: number;
  lng?: number;
  population?: number;
  householdsCount?: number;
  assignedInvestigatorIds: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type QuestionType =
  | 'short_text'
  | 'long_text'
  | 'integer'
  | 'decimal'
  | 'date'
  | 'time'
  | 'datetime'
  | 'percentage'
  | 'currency'
  | 'single_choice'
  | 'multiple_choice'
  | 'dropdown'
  | 'yes_no'
  | 'rating_scale'
  | 'linear_scale'
  | 'gps'
  | 'image'
  | 'document'
  | 'signature'
  | 'calculated'
  | 'section_heading'
  | 'info_text'
  | 'matrix'
  | 'ranking'
  | 'repeating_group'
  | 'household_members'
  | 'livestock_records'
  | 'agricultural_records'
  | 'multiple_observations';

export interface QuestionOption {
  code: string;
  label: string;
  labelHi?: string;
  parentCode?: string; // For dependent dropdowns
}

export type ConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'greater_than'
  | 'greater_or_equal'
  | 'less_than'
  | 'less_or_equal'
  | 'is_empty'
  | 'is_not_empty'
  | 'in';

export interface ConditionRule {
  sourceVariable: string;
  operator: ConditionOperator;
  value: string | number | boolean | string[];
}

export interface ConditionGroup {
  logic: 'AND' | 'OR';
  rules: ConditionRule[];
}

export interface RepeatSubField {
  id: string;
  variableName: string;
  label: string;
  labelHi?: string;
  type: 'short_text' | 'integer' | 'decimal' | 'dropdown' | 'yes_no' | 'single_choice' | 'date';
  required?: boolean;
  options?: QuestionOption[];
  unit?: string;
  min?: number;
  max?: number;
}

export interface QuestionDef {
  id: string;
  sectionId: string;
  order: number;
  type: QuestionType;
  variableName: string;
  label: string;
  labelHi?: string;
  description?: string;
  descriptionHi?: string;
  required: boolean;
  options?: QuestionOption[];
  allowOtherSpecify?: boolean;
  otherOptionLabel?: string;
  allowMultiple?: boolean;
  allowDeselect?: boolean;
  parentDropdownVariable?: string; // For dependent dropdowns
  placeholder?: string;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  step?: number;
  decimalPrecision?: number;
  defaultValue?: string | number | boolean;
  unit?: string;
  exportColumnName?: string;
  formula?: string; // For calculated fields, e.g. "{total_land_irrigated} + {total_land_rainfed}"
  validationPattern?: string;
  validationMessage?: string;
  condition?: ConditionGroup;
  skipToSectionId?: string;
  skipToQuestionId?: string;
  skipWhenValue?: string;
  matrixRows?: QuestionOption[];
  matrixCols?: QuestionOption[];
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  repeatGroupKey?: string; // Linked dataset sheet name, e.g. Household_Members
  repeatFields?: RepeatSubField[];
  isPersonalIdentifier?: boolean; // Masked during anonymized exports
  isCoreGeoVar?: boolean;
  crossCheckWarning?: string;
  // Document conversion provenance metadata
  originalText?: string;
  sourcePage?: number;
  reviewRequired?: boolean;
  uncertainReason?: string;
}

export interface FormSection {
  id: string;
  parentSectionId?: string; // Supports sub-sections
  title: string;
  titleHi?: string;
  description?: string;
  order: number;
  condition?: ConditionGroup;
}

export interface CustomValidationRule {
  id: string;
  name: string;
  expression: string; // e.g., "owns_livestock == 'No' && total_livestock > 0"
  message: string;
  severity: 'error' | 'warning';
  field?: string;
}

export interface Questionnaire {
  id: string;
  projectId: string | null; // null for global templates
  ownerUserId?: string;
  title: string;
  titleHi?: string;
  description: string;
  category: string;
  isTemplate: boolean;
  creationMethod?: 'blank' | 'prompt' | 'upload' | 'template';
  sourceDocumentId?: string;
  sourceFileName?: string;
  currentVersion: number;
  currentVersionId: string;
  status: 'draft' | 'published' | 'archived';
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedSourceDocument {
  id: string;
  projectId: string;
  questionnaireId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileType: 'pdf' | 'docx' | 'doc' | 'xlsx' | 'xls' | 'csv' | 'txt' | 'paste';
  pageCount?: number;
  ocrUsed?: boolean;
  extractedText: string;
  dataUrl?: string; // Original binary saved safely in IndexedDB (up to 10 MB)
  uploadedBy: string;
  uploadedAt: string;
}

export interface UserSession {
  id: string;
  userId: string;
  email: string;
  provider: 'local' | 'firebase' | 'supabase' | 'google';
  deviceLabel: string;
  active: boolean;
  createdAt: string;
  lastSeenAt: string;
}

export interface QuestionnaireVersion {
  id: string;
  questionnaireId: string;
  projectId: string | null;
  versionNumber: number;
  versionLabel: string;
  changeSummary: string;
  sections: FormSection[];
  questions: QuestionDef[];
  validationRules: CustomValidationRule[];
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
}

export type RecordStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'returned';

export type SyncStatus = 'local' | 'pending' | 'synced' | 'conflict' | 'failed';

export interface GeoPathEntry {
  levelId: string;
  levelName: string;
  unitId: string;
  code: string;
  name: string;
}

export interface AttachmentMeta {
  id: string;
  questionId: string;
  variableName: string;
  fileName: string;
  mimeType: string;
  size: number;
  isSignature?: boolean;
}

export interface SurveyResponse {
  id: string;
  projectId: string;
  surveyId: string;
  respondentId: string;
  householdId?: string;
  questionnaireId: string;
  questionnaireVersionId: string;
  versionNumber: number;
  geoPath: Record<string, GeoPathEntry>; // keyed by levelId
  primaryGeoUnitId?: string;
  surveyDate: string;
  surveyTime: string;
  startedAt: string;
  submittedAt?: string;
  durationSeconds?: number;
  investigatorId: string;
  investigatorName: string;
  createdBy: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  locationSource?: 'gps' | 'manual' | 'unit_default';
  answers: Record<string, unknown>;
  cleanedOverrides?: Record<string, unknown>; // Accepted quality corrections WITHOUT altering original `answers`
  repeatingData: Record<string, Array<Record<string, unknown>>>;
  attachments: AttachmentMeta[];
  status: RecordStatus;
  syncStatus: SyncStatus;
  syncError?: string;
  syncVersion: number;
  conflictPayload?: Partial<SurveyResponse>;
  reviewerId?: string;
  reviewerNote?: string;
  reviewedAt?: string;
  isSyntheticTest?: boolean;
  updatedAt: string;
}

export interface StoredAttachment {
  id: string;
  responseId: string;
  projectId: string;
  questionId: string;
  fileName: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  createdAt: string;
}

export interface SampleAllocation {
  geoUnitId: string;
  geoUnitCode: string;
  geoUnitName: string;
  levelName: string;
  population?: number;
  plannedSample: number;
}

export interface SamplingPlan {
  id: string;
  projectId: string;
  totalPopulation: number;
  targetSampleSize: number;
  technique: SamplingTechnique;
  plannedBlocks: number;
  plannedVillages: number;
  plannedHouseholds: number;
  plannedRespondents: number;
  allocations: SampleAllocation[];
  confidenceNote: string;
  notes: string;
  updatedAt: string;
}

export type IssueSeverity = 'error' | 'warning' | 'info';
export type IssueStatus = 'open' | 'accepted' | 'rejected' | 'resolved';

export interface DataQualityIssue {
  id: string;
  projectId: string;
  responseId: string;
  surveyId: string;
  ruleType:
    | 'missing_required'
    | 'invalid_number'
    | 'out_of_range'
    | 'duplicate_respondent'
    | 'duplicate_household'
    | 'inconsistent_answer'
    | 'suspicious_repeat'
    | 'geo_mismatch'
    | 'fast_submission'
    | 'custom_rule';
  severity: IssueSeverity;
  field?: string;
  message: string;
  currentValue?: unknown;
  suggestedValue?: unknown;
  status: IssueStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  note?: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  projectId: string;
  responseId?: string;
  userId: string;
  userName: string;
  action: string;
  field?: string;
  previousValue?: string;
  newValue?: string;
  timestamp: string;
  note?: string;
}

export interface SyncQueueItem {
  id: string;
  projectId: string;
  entityType: 'response' | 'geo_unit' | 'project' | 'questionnaire' | 'livestock';
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: unknown;
  attempts: number;
  lastError?: string;
  status: 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
  createdAt: string;
  updatedAt: string;
}

export interface SyncConfig {
  id: 'default';
  enabled: boolean;
  provider: 'none' | 'supabase' | 'custom_rest';
  endpointUrl: string;
  apiKey: string; // Stored only locally on user device; never hardcoded
  autoSyncOnOnline: boolean;
  conflictStrategy: 'manual' | 'server_wins' | 'local_wins';
  lastSyncAt?: string;
}

export interface GeoBoundaryLayer {
  id: string;
  projectId: string;
  name: string;
  featureCount: number;
  geojson: unknown; // RFC 7946 FeatureCollection
  color: string;
  visible: boolean;
  importedAt: string;
}

export interface BackupSnapshot {
  id: string;
  name: string;
  type: 'manual' | 'auto' | 'project';
  projectId?: string;
  checksum: string;
  sizeBytes: number;
  recordCount: number;
  projectCount: number;
  payloadJson: string;
  createdAt: string;
}

export interface AppSettings {
  id: 'app';
  appMode: AppMode;
  language: LanguageMode;
  theme: ThemeMode;
  dateFormat: DateFormat;
  numberFormat: 'en-IN' | 'en-US';
  unitSystem: 'metric' | 'imperial';
  surveyLayout: SurveyLayout;
  activeProjectId: string | null;
  currentUserId: string;
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: number;
  exportAnonymizeDefault: boolean;
  showHindiLabels: boolean;
  lastBackupAt?: string;
  pinLockEnabled?: boolean;
  pinLockHash?: string;
  pinLockSalt?: string;
}

// =========================================================================
// RELATIONAL MULTI-CATEGORY LIVESTOCK SYSTEM (Dexie v2 Migration)
// =========================================================================

export type LivestockEntryMode = 'aggregate' | 'individual';
export type LivestockCountingMethod =
  | 'separate_categories'   // Calf & Heifer are counted as independent categories; sum ALL selected
  | 'young_inside_parent';  // Calf & Heifer are subsets already included inside Cow/Buffalo totals (prevents double-counting)

export interface LivestockCustomFieldDef {
  id: string;
  key: string;
  label: string;
  labelHi?: string;
  type: 'text' | 'integer' | 'decimal' | 'dropdown';
  unit?: string;
  options?: string[];
}

export interface LivestockCategoryDef {
  id: string;
  projectId: string | null; // null = global default template
  code: string; // e.g., 'cow', 'buffalo', 'ox_bull', 'calf', 'heifer', 'goat', 'sheep', 'pig', 'poultry', 'other'
  name: string;
  nameHi?: string;
  isYoungStock?: boolean; // true for Calf & Heifer so double-counting guard works accurately
  parentCategoryCode?: string; // e.g., 'cow' / 'buffalo'
  supportsDairy?: boolean;
  supportsBreedSplit?: boolean;
  defaultBreeds?: string[];
  purposeOptions: string[];
  customFields: LivestockCustomFieldDef[];
  order: number;
  isCustom?: boolean;
  createdAt: string;
}

export interface LivestockRecord {
  id: string;
  projectId: string;
  responseId: string;
  surveyId: string;
  householdId: string;
  respondentId: string;
  blockId?: string;
  blockCode?: string;
  blockName?: string;
  villageId?: string;
  villageCode?: string;
  villageName?: string;
  categoryId: string;
  categoryCode: string; // 'cow' | 'buffalo' | 'ox_bull' | 'calf' | 'heifer' | 'goat' | 'sheep' | 'pig' | 'poultry' | 'other' | custom
  categoryName: string;
  entryMode: LivestockEntryMode;
  totalCount: number;
  maleCount?: number;
  femaleCount?: number;
  indigenousCount?: number;
  indigenousBreed?: string;
  crossbredCount?: number;
  crossbredBreed?: string;
  ageYoungCount?: number;
  ageAdultCount?: number;
  ageOldCount?: number;
  dailyMilkLiters?: number;
  purpose?: string[];
  purposeText?: string;
  includedInParentTotal?: boolean; // When true, excluded from grand Total Livestock sum to prevent double-counting
  customValues?: Record<string, string | number>;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IndividualAnimalRecord {
  id: string;
  projectId: string;
  responseId: string;
  livestockRecordId: string;
  surveyId: string;
  householdId: string;
  respondentId: string;
  blockId?: string;
  blockName?: string;
  villageId?: string;
  villageName?: string;
  categoryCode: string;
  categoryName: string;
  animalTag?: string;
  sex: 'male' | 'female' | 'unknown';
  breedType: 'indigenous' | 'crossbred' | 'exotic' | 'unknown';
  breedName?: string;
  ageMonths?: number;
  ageGroup?: 'young' | 'adult' | 'old';
  lactationStatus?: 'lactating' | 'dry' | 'pregnant' | 'na';
  dailyMilkLiters?: number;
  purpose?: string;
  healthStatus?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LivestockHouseholdState {
  ownsLivestock: 'Yes' | 'No' | '';
  countingMethod: LivestockCountingMethod;
  entryMode: LivestockEntryMode;
  selectedCategoryCodes: string[];
  records: LivestockRecord[];
  individualAnimals: IndividualAnimalRecord[];
}

export interface PersistenceHealth {
  indexedDbAvailable: boolean;
  storagePersisted: boolean;
  localMirrorActive: boolean;
  lastError: string | null;
  lastAutoBackupAt: string | null;
  projectCount: number;
  responseCount: number;
  livestockRecordCount: number;
}

