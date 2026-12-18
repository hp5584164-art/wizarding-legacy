import type { MagicLineageType, WizardCharacter } from './character';
import type { DivergenceSeverityLevel } from './destinyTimeline';

export type DivergenceLevel = DivergenceSeverityLevel;

export const CHRONICLES_1991_SCHEMA_VERSION = 1;

export type HistoricalStateLayer = 'ORIGINAL_CANON' | 'CURRENT_WORLD_STATE' | 'ALTERNATE_HISTORY';

export type HogwartsHouseId = 'gryffindor' | 'slytherin' | 'ravenclaw' | 'hufflepuff';

export type BloodStatusType = 'pure_blood' | 'half_blood' | 'muggle_born';

export type ChroniclesGamePhase =
  | 'MAIN_MENU'
  | 'CHARACTER_CREATION'
  | 'HOGWARTS_LETTER'
  | 'DIAGON_ALLEY'
  | 'KINGS_CROSS'
  | 'HOGWARTS_EXPRESS'
  | 'SORTING_CEREMONY'
  | 'FIRST_YEAR_GAMEPLAY';

export type CanonEventCategory =
  | 'MAJOR_CANON_EVENT'
  | 'MINOR_CANON_EVENT'
  | 'CHARACTER_EVENT'
  | 'WORLD_EVENT'
  | 'SECRET_EVENT'
  | 'CONDITIONAL_EVENT';

export type CanonEventRuntimeStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'MODIFIED'
  | 'PREVENTED'
  | 'REPLACED'
  | 'FAILED'
  | 'UNKNOWN';

export type ConsequenceTimingKind =
  | 'IMMEDIATE'
  | 'DELAYED'
  | 'INDIRECT'
  | 'CONDITIONAL'
  | 'ACCUMULATIVE'
  | 'CONVERGENT';

export type ChroniclesSeason = 'Thu' | 'Đông' | 'Xuân' | 'Hè';
export type ChroniclesWeather =
  | 'Nắng Thu Dịu'
  | 'Sương Mù Hồ Đen'
  | 'Mưa Phùn Cổ Trấn'
  | 'Tuyết Đầu Mùa'
  | 'Đêm Sao Quang';

export type PortraitExpression =
  | 'Neutral'
  | 'Happy'
  | 'Sad'
  | 'Angry'
  | 'Surprised'
  | 'Embarrassed'
  | 'Worried'
  | 'Suspicious'
  | 'Confident';

export type AssetCategory =
  | 'Background'
  | 'CharacterPortrait'
  | 'CharacterExpression'
  | 'LocationIllustration'
  | 'ItemIllustration'
  | 'SpellEffect'
  | 'UIAsset'
  | 'MapAsset';

export interface AssetRecord {
  assetId: string;
  name: string;
  category: AssetCategory;
  entityOrLocationId: string;
  expression?: PortraitExpression;
  timeContext: string;
  source: string;
  license: string;
  loadStatus: 'ready' | 'fallback' | 'error';
  dimensions: { width: number; height: number; format: string };
  url: string | null;
  fallbackGradient: string;
  fallbackTitle: string;
}

export interface ChroniclesWorldClock {
  year: number; // 1991 -> 1992
  month: number; // 1..12
  day: number; // 1..31
  weekday: string; // Thứ Hai .. Chủ Nhật
  hour: number; // 0..23
  minute: number; // 0..59
  season: ChroniclesSeason;
  weather: ChroniclesWeather;
  academicTerm: string;
  holidayOrBreakLabel: string | null;
  totalMinutesFromStart: number;
}

export interface PersonalityAxes {
  courage: number; // 0..100
  ambition: number;
  curiosity: number;
  loyalty: number;
  empathy: number;
  caution: number;
  confidence: number;
  patience: number;
  selfishness: number;
  emotionalControl: number;
}

export interface StudentOriginDetails {
  bloodStatus: BloodStatusType;
  magicLineage: MagicLineageType;
  wizardingTraditionNote: string;
  familySecret: string;
  economicBackground: 'wealthy' | 'comfortable' | 'modest' | 'struggling';
  familyRelationsNote: string;
  guardianName: string;
  pastBackground: string;
  personalSecret: string;
}

export interface ChroniclesStudentProfile {
  characterId: string;
  ownerPlayerId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  gender: string;
  pronouns: string;
  birthDate: string;
  skinTone: string;
  hairColor: string;
  hairStyle: string;
  eyeColor: string;
  heightCategory: string;
  distinguishingMark: string;
  outfitStyle: string;
  hobbies: string;
  strengths: string;
  weaknesses: string;
  origin: StudentOriginDetails;
  personalityAxes: PersonalityAxes;
  playerCanActAgainstTraits: true; // Bất biến: không ép hành động theo trục tính cách
  lockedByPlayer: boolean;
  houseId: HogwartsHouseId | null;
  houseConfirmedBySorting: boolean;
  wandSummary: string | null;
}

export interface SortingQuestionOption {
  optionId: string;
  label: string;
  weights: Record<HogwartsHouseId, number>;
  traitNote: string;
  psychologicalAxis?: string;
}

export interface SortingQuestion {
  questionId: string;
  dimension:
    | 'Động cơ'
    | 'Giá trị'
    | 'Giải quyết xung đột'
    | 'Phản ứng trước nguy hiểm'
    | 'Quan điểm quyền lực'
    | 'Quan điểm tình bạn'
    | 'Xử lý bí mật'
    | 'Cách ra quyết định';
  prompt: string;
  weightMultiplier?: number;
  isPivotal?: boolean;
  options: SortingQuestionOption[];
}

export interface SortingMonologueBeats {
  beat1Listen: string;
  beat2Conflict: string;
  beat3Verdict: string;
  polishedByAI: boolean;
}

export interface SortingCeremonyResult {
  completedAt: string;
  mode: 'standard_sorting' | 'tie_breaker_sorting' | 'hatstall_choice';
  scores: Record<HogwartsHouseId, number>;
  houseScores: Record<HogwartsHouseId, number>;
  housePercentages: Record<HogwartsHouseId, number>;
  hesitationHouses: HogwartsHouseId[];
  secondaryHouse: HogwartsHouseId | null;
  hesitationFlag: boolean;
  consistencyScore: number;
  dominantTraits: string[];
  reasoningSummary: string;
  tieBreakerNote: string | null;
  pastLivesEcho: string | null;
  monologueBeats: SortingMonologueBeats;
  hatMonologue: string;
  assignedHouse: HogwartsHouseId;
  confirmedImmutable: boolean;
  locked: boolean;
}

export interface InteractableObjectDef {
  objectId: string;
  name: string;
  description: string;
  requiredPhase?: ChroniclesGamePhase;
  requiredFlags?: string[];
  grantsItemId?: string;
  grantsFlag?: string;
  unlocksLocationId?: string;
  studyXpReward?: number;
}

export interface Canon1991Location {
  locationId: string;
  name: string;
  zoneGroup: 'EXTERNAL' | 'HOGWARTS_GROUND' | 'HOGWARTS_HOUSE' | 'HOGWARTS_ACADEMIC' | 'HOGWARTS_SECRET';
  description: string;
  coordinates: { x: number; y: number };
  operatingHours: { openHour: number; closeHour: number };
  unlockedByDefault: boolean;
  requiredHouseId?: HogwartsHouseId;
  requiredFlag?: string;
  requiredPhaseMinOrder?: number;
  travelMinutesFromAcademy: number;
  interactables: InteractableObjectDef[];
  possibleEventIds: string[];
  canHostNpcIds: string[];
}

export interface MultiAxisRelationship {
  npcId: string;
  friendship: number; // -100..100
  trust: number; // 0..100
  affection: number; // -100..100
  respect: number; // 0..100
  rivalry: number; // 0..100
  hostility: number; // 0..100
  admiration: number; // 0..100
  romanticInterest: number; // 0..100 (chỉ tự nhiên, đồng thuận, phù hợp độ tuổi 11+ không tình dục)
  romanceConsented: boolean;
  historyReasons: string[];
}

export interface Canon1991NpcBlueprint {
  npcId: string;
  fullName: string;
  nickname: string;
  roleTitle: string;
  ageInSept1991: number;
  houseOrAffiliation: string;
  gender: string;
  loreOrigin: 'canon_hp';
  personalitySummary: string;
  background: string;
  goals: string[];
  motivations: string[];
  beliefs: string[];
  fears: string[];
  secrets: string[];
  initialKnowledgeTopics: string[];
  forbiddenPrivateKnowledge: string[]; // Không biết bí mật người chơi nếu chưa được kể/chứng kiến
  scheduleByHour: Array<{
    startHour: number;
    endHour: number;
    locationId: string;
    activity: string;
  }>;
  appearanceTags: {
    hairColor: string;
    hairStyle: string;
    eyeColor: string;
    skinTone: string;
    outfitColor: string;
    accentColor: string;
    glasses?: boolean;
  };
}

export interface Canon1991NpcRuntimeState {
  npcId: string;
  currentLocationId: string;
  currentActivity: string;
  emotionalState: PortraitExpression;
  memoryLog: Array<{
    timestamp: string;
    summary: string;
    witnessedDirectly: boolean;
  }>;
  knownFactsAboutPlayer: string[];
  willInteractWithPlayer: boolean;
  refusalReason: string | null;
}

export interface Canon1991EventCondition {
  minDayNumber?: number;
  requiredLocationIds?: string[];
  requiredAliveNpcIds?: string[];
  requiredExistingItems?: string[];
  requiredSecretUndiscovered?: string[];
  requiredMinNpcTrust?: Array<{ npcId: string; minTrust: number }>;
  requiredPrereqEventIds?: string[];
  preventIfFlags?: string[];
  modifyIfFlags?: string[];
}

export interface Canon1991Event {
  canonEventId: string;
  title: string;
  description: string;
  category: CanonEventCategory;
  expectedDateLabel: string;
  locationId: string;
  involvedNpcIds: string[];
  importance: 1 | 2 | 3 | 4 | 5;
  loreSource: string;
  conditions: Canon1991EventCondition;
  originalOutcome: string;
  defaultConsequences: {
    grantFlags?: string[];
    unlockLocations?: string[];
    housePointChanges?: Array<{ houseId: HogwartsHouseId; delta: number; reason: string; awardedBy: string }>;
  };
}

export interface CanonEventRuntimeRecord {
  canonEventId: string;
  status: CanonEventRuntimeStatus;
  modifiedSummary: string | null;
  lastEvaluatedAt: string;
  causedByActionId: string | null;
  timelineId: string;
}

export interface HistoricalChangeAudit {
  auditId: string;
  eventId: string;
  trigger: string;
  actor: string;
  timestamp: string;
  previousState: string;
  newState: string;
  cause: string;
  consequence: string;
  divergenceLevel: DivergenceLevel;
  timingKind: ConsequenceTimingKind;
  timelineId: string;
  source: 'PLAYER_ACTION' | 'NPC_AUTONOMY' | 'CANON_EVALUATOR' | 'MULTIPLAYER_SYNC';
}

export type HogwartsSubjectId =
  | 'charms'
  | 'transfiguration'
  | 'potions'
  | 'herbology'
  | 'dada'
  | 'history_of_magic'
  | 'astronomy'
  | 'flying';

export type HogwartsGrade = 'O' | 'E' | 'A' | 'P' | 'D' | 'T';

export interface HogwartsSubjectState {
  subjectId: HogwartsSubjectId;
  nameVi: string;
  nameEn: string;
  professorNpcId: string;
  professorName: string;
  scheduleLabel: string;
  locationId: string;
  lessonsCompleted: number;
  homeworkSubmitted: number;
  practiceCount: number;
  examTaken: boolean;
  latestGrade: HogwartsGrade | null;
  masteryScore: number; // 0..100
}

export interface ChroniclesSpellDef {
  spellId: string;
  name: string;
  category: 'Bùa chú' | 'Biến hình' | 'Phòng ngự' | 'Ánh sáng & Khám phá';
  difficulty: 1 | 2 | 3 | 4;
  minYear: number;
  minMasteryRequired: number;
  description: string;
  unlockRequirementLabel: string;
  consequenceNote: string;
}

export interface ChroniclesSpellProgress {
  spellId: string;
  unlocked: boolean;
  accuracy: number; // 0..100
  castsAttempted: number;
  castsSucceeded: number;
  failureCount: number;
}

export interface HousePointLedgerEntry {
  entryId: string;
  houseId: HogwartsHouseId;
  delta: number;
  reason: string;
  awardedBy: string;
  worldTimestamp: string;
  validEventId: string;
}

export interface ChroniclesQuestStep {
  stepId: string;
  label: string;
  completed: boolean;
}

export interface ChroniclesQuest {
  questId: string;
  title: string;
  description: string;
  startCondition: string;
  involvedNpcIds: string[];
  rewardSummary: string;
  consequenceSummary: string;
  completionCondition: string;
  status: 'LOCKED' | 'ACTIVE' | 'COMPLETED' | 'ALTERNATIVE_COMPLETED';
  steps: ChroniclesQuestStep[];
  resolutionPath: string | null;
}

export interface ChroniclesDialogueTurn {
  turnId: string;
  speakerKind: 'NARRATOR' | 'NPC' | 'PLAYER' | 'SYSTEM';
  speakerName: string;
  npcId?: string;
  expression?: PortraitExpression;
  text: string;
  worldTimeLabel: string;
  locationId: string;
  usedAI: boolean;
}

export interface ChroniclesChoiceOption {
  choiceId: string;
  label: string;
  hint: string;
  actionKind:
    | 'ADVANCE_PHASE'
    | 'TALK_NPC'
    | 'OBSERVE'
    | 'REFUSE_OR_SILENCE'
    | 'EXPLORE_OBJECT'
    | 'STUDY_OR_CAST'
    | 'CANON_INTERVENE';
  targetNpcId?: string;
  targetObjectId?: string;
  targetCanonEventId?: string;
  divergenceImpact?: DivergenceLevel;
}

export interface ActionValidationResult {
  valid: boolean;
  reason: string;
  blockedBy?: 'LOCATION' | 'TIME' | 'ACCESS' | 'ABILITY' | 'ITEM' | 'AGENCY_VIOLATION';
  normalizedIntent: string;
}

export interface ChroniclesSaveState {
  schemaVersion: number;
  saveId: string;
  slotName: string;
  ownerPlayerId: string;
  updatedAt: string;
  isAutoSave: boolean;
  phase: ChroniclesGamePhase;
  activeTimelineId: string;
  highestDivergenceLevel: DivergenceLevel;
  student: ChroniclesStudentProfile;
  sortingResult: SortingCeremonyResult | null;
  worldClock: ChroniclesWorldClock;
  currentLocationId: string;
  unlockedLocationIds: string[];
  activeNpcId: string | null;
  npcStates: Record<string, Canon1991NpcRuntimeState>;
  relationships: Record<string, MultiAxisRelationship>;
  inventoryItemIds: string[];
  discoveredSecrets: string[];
  flags: Record<string, boolean | string | number>;
  canonEvents: Record<string, CanonEventRuntimeRecord>;
  historicalAuditLog: HistoricalChangeAudit[];
  personalChronicle: string[];
  worldChronicle: string[];
  subjects: Record<HogwartsSubjectId, HogwartsSubjectState>;
  spells: Record<string, ChroniclesSpellProgress>;
  housePointsTotal: Record<HogwartsHouseId, number>;
  housePointLedger: HousePointLedgerEntry[];
  quests: Record<string, ChroniclesQuest>;
  dialogueLog: ChroniclesDialogueTurn[];
  hp?: number;
  maxHp?: number;
  lifeStatus?: 'ALIVE' | 'ENDED_DEATH' | 'ENDED_COMPLETED';
  lifeEndReason?: string | null;
  recordedInHallId?: string | null;
  checksum: string;
}

export interface ChroniclesSaveSlotSummary {
  saveId: string;
  slotName: string;
  characterName: string;
  houseId: HogwartsHouseId | null;
  phase: ChroniclesGamePhase;
  worldDateLabel: string;
  divergenceLevel: DivergenceLevel;
  updatedAt: string;
  isAutoSave: boolean;
  checksumValid: boolean;
}

export const HOUSE_LABELS_VI: Record<HogwartsHouseId, { name: string; motto: string; color: string }> = {
  gryffindor: { name: 'Gryffindor', motto: 'Dũng cảm, nghĩa hiệp & quả cảm', color: '#c84b31' },
  slytherin: { name: 'Slytherin', motto: 'Tham vọng, mưu lược & kiên định', color: '#2d8a5b' },
  ravenclaw: { name: 'Ravenclaw', motto: 'Trí tuệ, ham học & sáng tạo', color: '#3b78b8' },
  hufflepuff: { name: 'Hufflepuff', motto: 'Trung thành, kiên nhẫn & công bằng', color: '#d4a338' },
};

export const PHASE_LABELS_VI: Record<ChroniclesGamePhase, string> = {
  MAIN_MENU: 'Màn Hình Khởi Đầu',
  CHARACTER_CREATION: 'Tạo Học Sinh Năm Nhất (1991)',
  HOGWARTS_LETTER: 'Nhận Thư Nhập Học Hogwarts',
  DIAGON_ALLEY: 'Chuẩn Bị Tại Hẻm Xéo',
  KINGS_CROSS: 'Sân Ga 9¾ King’s Cross',
  HOGWARTS_EXPRESS: 'Chuyến Tàu Tốc Hành Hogwarts',
  SORTING_CEREMONY: 'Lễ Phân Loại Tại Đại Sảnh',
  FIRST_YEAR_GAMEPLAY: 'Năm Học Thứ Nhất 1991–1992',
};

export const DIVERGENCE_LABELS_VI: Record<DivergenceLevel, string> = {
  0: 'LEVEL 0 · Nguyên tác chưa biến đổi',
  1: 'LEVEL 1 · Thay đổi cá nhân',
  2: 'LEVEL 2 · Thay đổi quan hệ / sự kiện nhỏ',
  3: 'LEVEL 3 · Thay đổi sự kiện quan trọng',
  4: 'LEVEL 4 · Thay đổi cốt truyện lớn',
  5: 'LEVEL 5 · Lịch sử thay thế sâu rộng',
};
