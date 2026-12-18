import type { CharacterAppearance, MagicLineageType } from './character';
import type { WorldSeason } from './worldMap';

export const NPC_SCHEMA_VERSION = 1;

export type NPCGroup =
  | 'student'
  | 'teacher'
  | 'academy_staff'
  | 'townsfolk'
  | 'merchant'
  | 'researcher'
  | 'independent_wizard'
  | 'organization_member';

export type NPCLoreOrigin = 'canon_hp' | 'original_wl' | 'generated_wl';

export type NPCActivityState =
  | 'idle'
  | 'walking'
  | 'studying'
  | 'teaching'
  | 'working'
  | 'eating'
  | 'talking'
  | 'exploring'
  | 'practicing'
  | 'resting'
  | 'sleeping'
  | 'unavailable';

export type NPCEmotionType =
  | 'Vui vẻ'
  | 'Buồn bã'
  | 'Lo lắng'
  | 'Tức giận'
  | 'Sợ hãi'
  | 'Ngạc nhiên'
  | 'Xấu hổ'
  | 'Hào hứng'
  | 'Mệt mỏi'
  | 'Bình tĩnh'
  | 'Thất vọng'
  | 'Tò mò';

export type NPCPerformanceTier = 'active' | 'nearby' | 'background' | 'dormant';

export type NPCVisibilityTier = 'public' | 'discovered' | 'private' | 'secret';

export type NPCMemoryKind = 'episodic' | 'semantic' | 'social';

export type NPCMemoryTier = 'minor' | 'normal' | 'important' | 'major' | 'permanent';

export interface NPCPersonalityNumeric {
  sociability: number;
  confidence: number;
  curiosity: number;
  empathy: number;
  ambition: number;
  patience: number;
  honesty: number;
  aggressiveness: number;
  cautiousness: number;
  loyalty: number;
}

export interface NPCPersonalityEvolutionEntry {
  timestamp: string;
  axis: keyof NPCPersonalityNumeric;
  delta: number;
  reason: string;
}

export interface NPCPersonalityProfile {
  scores: NPCPersonalityNumeric;
  dominantTraits: string[];
  speakingStyle: string;
  evolutionLog: NPCPersonalityEvolutionEntry[];
}

export interface NPCVisualAssets {
  portraitMode: 'procedural_svg' | 'custom_url';
  thumbnailRef: string;
  profileImageRef: string;
  fullBodyRef: string;
}

export interface NPCCapabilitiesSummary {
  overallLevel: number;
  specialty: string;
  signatureSpellOrSkill: string;
  staminaMax: number;
}

export interface NPCScheduleSlot {
  slotId: string;
  startHour: number;
  endHour: number;
  dayType: 'all' | 'weekday' | 'weekend';
  seasons?: WorldSeason[];
  activity: NPCActivityState;
  targetLocationId: string;
  description: string;
  priority: number;
  interruptible: boolean;
}

export interface NPCGoal {
  goalId: string;
  horizon: 'short_term' | 'long_term';
  title: string;
  description: string;
  targetLocationId?: string;
  targetTopic?: string;
  progress: number;
  status: 'active' | 'completed' | 'paused';
  completionCondition: string;
  priority: number;
}

export interface NPCStaticProfile {
  schemaVersion: number;
  npcId: string;
  fullName: string;
  nickname: string;
  gender: string;
  pronouns: string;
  age: number;
  birthDate: string;
  lineage: MagicLineageType;
  familyBackground: string;
  group: NPCGroup;
  loreOrigin: NPCLoreOrigin;
  houseOrAffiliation: string;
  roleTitle: string;
  homeLocationId: string;
  appearance: CharacterAppearance;
  visualAssets: NPCVisualAssets;
  capabilities: NPCCapabilitiesSummary;
  personality: NPCPersonalityProfile;
  likes: string[];
  dislikes: string[];
  fears: string[];
  weaknesses: string[];
  habits: string[];
  personalViews: string;
  publicBio: string;
  discoveredFacts: string[];
  privateNotes: string;
  secretText: string;
  secretImportanceHint: string;
  defaultSchedules: NPCScheduleSlot[];
  starterGoals: NPCGoal[];
  starterSemanticFacts: Array<{
    topic: string;
    fact: string;
    confidence: number;
    source: string;
  }>;
  createdAt: string;
  seedUsed: string | null;
}

export interface NPCMoodAndEmotion {
  currentEmotion: NPCEmotionType;
  emotionIntensity: number;
  emotionCause: string;
  emotionUpdatedAtGameMinutes: number;
  emotionDecayPerHour: number;
  moodLabel: string;
  moodValence: number;
}

export interface NPCTravelProgress {
  originId: string;
  destinationId: string;
  routeLocationIds: string[];
  startedAtGameMinutes: number;
  expectedArrivalGameMinutes: number;
  reason: string;
}

export interface NPCDynamicState {
  schemaVersion: number;
  npcId: string;
  currentLocationId: string;
  currentActivity: NPCActivityState;
  activityDetail: string;
  isInterruptible: boolean;
  energy: number;
  emotion: NPCMoodAndEmotion;
  activeTravel: NPCTravelProgress | null;
  goals: NPCGoal[];
  missedScheduleNotes: string[];
  performanceTier: NPCPerformanceTier;
  lastDecisionTrace: NPCDecisionTrace | null;
  lastSimulatedGameMinutes: number;
  updatedAt: string;
}

export interface NPCEpisodicMemory {
  memoryId: string;
  kind: 'episodic';
  tier: NPCMemoryTier;
  subjectIds: string[];
  locationId: string;
  summary: string;
  emotionAtTime: NPCEmotionType;
  emotionalImpact: number;
  gameMinutes: number;
  createdAt: string;
  recallCount: number;
  lastRecalledGameMinutes: number;
  summarizedFromIds?: string[];
}

export interface NPCSemanticMemory {
  memoryId: string;
  kind: 'semantic';
  topic: string;
  fact: string;
  confidence: number;
  source: string;
  learnedAtGameMinutes: number;
  isSecretOrSensitive?: boolean;
}

export interface NPCSocialMemory {
  entityId: string;
  displayName: string;
  entityKind: 'player' | 'npc';
  met: boolean;
  firstMetGameMinutes: number | null;
  lastSeenGameMinutes: number | null;
  lastLocationId: string | null;
  helpedCount: number;
  troubledCount: number;
  interactionCount: number;
  impressionLabel: string;
  trustEstimate: number;
  familiarityEstimate: number;
}

export interface NPCInteractionRecord {
  interactionId: string;
  actorAId: string;
  actorAName: string;
  actorBId: string;
  actorBName: string;
  locationId: string;
  kind: 'greet' | 'chat' | 'study_together' | 'help' | 'trade' | 'debate' | 'player_talk';
  summary: string;
  emotionDelta: string;
  gameMinutes: number;
  createdAt: string;
}

export interface NPCMemoryContainer {
  schemaVersion: number;
  npcId: string;
  episodic: NPCEpisodicMemory[];
  semantic: NPCSemanticMemory[];
  socialByEntityId: Record<string, NPCSocialMemory>;
  recentInteractions: NPCInteractionRecord[];
  archivedSummaryCount: number;
  updatedAt: string;
}

/**
 * Cấu trúc chuẩn bị sẵn cho Prompt 07 — Hệ thống Quan hệ, Tình bạn & Tình cảm.
 * Prompt 06 ghi nhận chỉ số làm quen/tin cậy ban đầu từ tương tác mà chưa bật gameplay hẹn hò.
 */
export interface RelationshipHookRecord {
  relationshipId: string;
  entityAId: string;
  entityBId: string;
  friendshipLevel: number;
  trust: number;
  familiarity: number;
  affection: number;
  rivalry: number;
  history: Array<{
    timestamp: string;
    gameMinutes: number;
    summary: string;
    trustDelta: number;
    familiarityDelta: number;
  }>;
}

/**
 * Cấu trúc chuẩn bị sẵn cho Prompt 08 (Sự kiện) & Prompt 09 (Mô phỏng dài hạn).
 */
export interface NPCEventHook {
  hookId: string;
  npcId: string;
  triggerType: 'location_encounter' | 'mood_shift' | 'goal_progress' | 'story_branch';
  summary: string;
  readyForStoryEngine: boolean;
  createdAtGameMinutes: number;
}

export interface NPCPlayerDiscoveryRecord {
  npcId: string;
  met: boolean;
  firstMetAt: string | null;
  lastInteractedAt: string | null;
  discoveredPersonalFacts: string[];
  discoveredLikes: boolean;
  discoveredPersonalityTraits: boolean;
  discoveredBackground: boolean;
  discoveredSecret: boolean;
  relationshipHook: RelationshipHookRecord;
}

export interface PlayerNPCDiscoveryStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  recordsByNpcId: Record<string, NPCPlayerDiscoveryRecord>;
  updatedAt: string;
}

export interface NPCUtilityCandidate {
  action: NPCActivityState;
  targetLocationId: string;
  reason: string;
  score: number;
  source: 'schedule' | 'energy' | 'emotion' | 'goal' | 'weather_adapt' | 'social';
}

export interface NPCDecisionTrace {
  decidedAtGameMinutes: number;
  chosenAction: NPCActivityState;
  chosenLocationId: string;
  reason: string;
  weatherObserved: string;
  topCandidates: NPCUtilityCandidate[];
}

export type PlayerDialogueAction = 'greet' | 'ask_lore' | 'offer_help' | 'casual_chat' | 'custom';

export interface NPCDialogueRequest {
  npcId: string;
  playerId: string;
  characterId: string;
  characterName: string;
  playerLocationId: string;
  action: PlayerDialogueAction;
  playerMessage: string;
  useAI: boolean;
}

export interface NPCDialogueResult {
  ok: boolean;
  npcId: string;
  replyText: string;
  usedAI: boolean;
  fallbackReason?: string;
  recalledMemories: string[];
  newlyDiscoveredFacts: string[];
  emotionAfter: NPCEmotionType;
  activityNote: string;
}

export interface PersistedNPCRosterStore {
  schemaVersion: number;
  npcs: NPCStaticProfile[];
  updatedAt: string;
}

export interface PersistedNPCStatesStore {
  schemaVersion: number;
  statesByNpcId: Record<string, NPCDynamicState>;
  lastWorldSimGameMinutes: number;
  eventHooks: NPCEventHook[];
  updatedAt: string;
}

export interface PublicNPCView {
  npcId: string;
  fullName: string;
  nickname: string;
  gender: string;
  age: number;
  group: NPCGroup;
  loreOrigin: NPCLoreOrigin;
  houseOrAffiliation: string;
  roleTitle: string;
  appearance: CharacterAppearance;
  visualAssets: NPCVisualAssets;
  publicBio: string;
  currentLocationId: string;
  currentLocationName: string;
  currentActivity: NPCActivityState;
  activityDetail: string;
  isInterruptible: boolean;
  currentEmotion: NPCEmotionType;
  moodLabel: string;
  performanceTier: NPCPerformanceTier;
  discovery: NPCPlayerDiscoveryRecord;
  visibleLikes: string[] | null;
  visibleTraits: string[] | null;
  visibleBackground: string | null;
  visibleSecret: string | null;
  scheduleSummary: Array<{
    timeRange: string;
    dayType: NPCScheduleSlot['dayType'];
    activity: NPCActivityState;
    locationName: string;
    description: string;
  }>;
  visibleGoals: Array<{
    title: string;
    horizon: NPCGoal['horizon'];
    status: NPCGoal['status'];
    progress: number;
  }>;
  recentPublicInteractions: NPCInteractionRecord[];
}
