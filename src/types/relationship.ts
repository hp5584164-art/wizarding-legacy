import type { CharacterAppearance } from './character';
import type { NPCEmotionType, NPCGroup, NPCLoreOrigin } from './npc';

export const RELATIONSHIP_SCHEMA_VERSION = 1;

export type RelationshipEntityKind = 'player' | 'npc';

export type RelationshipType =
  | 'stranger'
  | 'acquaintance'
  | 'friend'
  | 'close_friend'
  | 'soulmate'
  | 'rival'
  | 'enemy'
  | 'patron'
  | 'mentor'
  | 'ally'
  | 'romantic_partner'
  | 'fiance'
  | 'family'
  | 'complicated';

export const RELATIONSHIP_TYPE_LABELS: Record<RelationshipType, string> = {
  stranger: 'Người xa lạ',
  acquaintance: 'Người quen',
  friend: 'Bạn bè',
  close_friend: 'Bạn thân',
  soulmate: 'Tri kỷ',
  rival: 'Đối thủ',
  enemy: 'Kẻ thù',
  patron: 'Người bảo trợ',
  mentor: 'Người hướng dẫn',
  ally: 'Đồng minh',
  romantic_partner: 'Người yêu',
  fiance: 'Hôn phu/hôn thê',
  family: 'Gia đình',
  complicated: 'Phức tạp / Chưa xác định',
};

export type RomanceStage =
  | 'none'
  | 'fondness'
  | 'caring'
  | 'close'
  | 'attracted'
  | 'confession_pending'
  | 'dating'
  | 'committed'
  | 'distant'
  | 'broken_up'
  | 'reconciled';

export const ROMANCE_STAGE_LABELS: Record<RomanceStage, string> = {
  none: 'Chưa có tình cảm lãng mạn',
  fondness: 'Có thiện cảm',
  caring: 'Bắt đầu quan tâm',
  close: 'Thân thiết',
  attracted: 'Có tình cảm',
  confession_pending: 'Thổ lộ',
  dating: 'Tìm hiểu / Hẹn hò',
  committed: 'Quan hệ ổn định',
  distant: 'Xa cách',
  broken_up: 'Chia tay',
  reconciled: 'Hòa giải',
};

export interface RelationshipMetrics {
  /** Thiện cảm / tình cảm ấm áp [-100..100] */
  affection: number;
  /** Tin cậy [-100..100] */
  trust: number;
  /** Tôn trọng [-100..100] */
  respect: number;
  /** Mức độ quen thuộc [0..100] */
  familiarity: number;
  /** Sự thân mật / gần gũi tâm hồn [0..100] */
  intimacy: number;
  /** Tinh thần cạnh tranh / đối thủ [0..100] */
  rivalry: number;
  /** Căng thẳng / khúc mắc [0..100] */
  tension: number;
  /** Ghen tuông / đố kỵ [0..100] */
  jealousy: number;
  /** E ngại / sợ hãi [0..100] */
  fear: number;
  /** Biết ơn [0..100] */
  gratitude: number;
}

export type RelationshipMemoryVerification = 'direct_witness' | 'told' | 'inferred';

export type RelationshipMemoryImportance =
  | 'minor'
  | 'normal'
  | 'important'
  | 'major'
  | 'permanent';

export interface RelationshipMemoryEntry {
  memoryId: string;
  eventType: string;
  summary: string;
  actorId: string;
  targetId: string;
  locationId: string;
  gameMinutes: number;
  createdAt: string;
  importance: RelationshipMemoryImportance;
  emotionAtTime: NPCEmotionType;
  metricImpacts: Partial<RelationshipMetrics>;
  verification: RelationshipMemoryVerification;
}

export type PromiseKind = 'help_npc' | 'keep_secret' | 'meet_again' | 'joint_quest';

export type PromiseStatus = 'pending' | 'completed' | 'failed' | 'broken' | 'expired';

export interface PromiseRecord {
  promiseId: string;
  promiserId: string;
  promiserName: string;
  promiseeId: string;
  promiseeName: string;
  kind: PromiseKind;
  description: string;
  secretId?: string;
  deadlineGameMinutes: number;
  status: PromiseStatus;
  createdAtGameMinutes: number;
  resolvedAtGameMinutes: number | null;
  consequenceNote: string;
}

export interface SharedSecretRecord {
  secretId: string;
  ownerId: string;
  ownerName: string;
  holderId: string;
  holderName: string;
  summary: string;
  status: 'entrusted' | 'kept' | 'betrayed_exposed';
  sharedAtGameMinutes: number;
  exposedToIds: string[];
}

export type RelationshipEventType =
  | 'first_meeting'
  | 'became_friends'
  | 'invitation'
  | 'helped'
  | 'conflict'
  | 'misunderstanding'
  | 'caught_lying'
  | 'secret_revealed'
  | 'reconciliation'
  | 'confession'
  | 'romance_rejected'
  | 'breakup'
  | 'rescued'
  | 'trust_lost'
  | 'trust_restored'
  | 'proactive_avoidance';

export interface RelationshipEventRecord {
  eventId: string;
  eventType: RelationshipEventType;
  eventKey: string;
  actorId: string;
  targetId: string;
  title: string;
  summary: string;
  locationId: string;
  gameMinutes: number;
  createdAt: string;
}

export interface RelationshipChangeLogEntry {
  logId: string;
  gameMinutes: number;
  timestamp: string;
  sourceAction: string;
  reason: string;
  deltas: Partial<RelationshipMetrics>;
}

export type RelationshipStatus =
  | 'active'
  | 'strained'
  | 'estranged'
  | 'ended'
  | 'archived_npc';

export interface DirectionalRelationshipRecord {
  relationshipId: string;
  sourceEntityId: string;
  targetEntityId: string;
  sourceKind: RelationshipEntityKind;
  targetKind: RelationshipEntityKind;
  primaryType: RelationshipType;
  secondaryTags: RelationshipType[];
  metrics: RelationshipMetrics;
  romanceStage: RomanceStage;
  romanticInterestLevel: number;
  status: RelationshipStatus;
  memories: RelationshipMemoryEntry[];
  changeLog: RelationshipChangeLogEntry[];
  interactionCount: number;
  lastInteractionGameMinutes: number;
  lastDecayEvaluatedGameMinutes: number;
  triggeredEventKeys: string[];
  rejectionCooldownUntilGameMinutes: number;
  pendingConfessionFromEntityId: string | null;
  proactiveOutreachNote: string | null;
  migratedFromPrompt06?: boolean;
  updatedAt: string;
}

export type SocialActionKind =
  | 'chat'
  | 'study_together'
  | 'practice_magic'
  | 'explore_together'
  | 'offer_help'
  | 'give_gift'
  | 'fair_challenge'
  | 'share_secret'
  | 'protect_from_danger'
  | 'tell_lie_caught'
  | 'public_humiliation'
  | 'apologize'
  | 'intrusive_pry'
  | 'confess_feelings'
  | 'accept_confession'
  | 'reject_feelings'
  | 'break_up';

export interface SocialRumorEntry {
  rumorId: string;
  aboutEntityId: string;
  aboutEntityName: string;
  observerNpcId: string;
  toldByEntityId: string;
  toldByName: string;
  summary: string;
  trustBias: number;
  affectionBias: number;
  locationId: string;
  gameMinutes: number;
  verified: boolean;
}

export interface CharacterRelationshipStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  relationshipsByKey: Record<string, DirectionalRelationshipRecord>;
  promises: PromiseRecord[];
  secrets: SharedSecretRecord[];
  events: RelationshipEventRecord[];
  rumorsHeardByNpc: Record<string, SocialRumorEntry[]>;
  updatedAt: string;
}

export interface NPCSocialGraphStore {
  schemaVersion: number;
  relationshipsByKey: Record<string, DirectionalRelationshipRecord>;
  seededInitialized: boolean;
  updatedAt: string;
}

export interface SocialGraphQuerySummary {
  centerEntityId: string;
  directEdges: Array<{
    peerId: string;
    peerName: string;
    forwardType: RelationshipType;
    reverseType: RelationshipType;
    forwardMetrics: RelationshipMetrics;
    reverseMetrics: RelationshipMetrics;
  }>;
  twoHopBridges: Array<{
    viaId: string;
    viaName: string;
    targetId: string;
    targetName: string;
    viaToTargetType: RelationshipType;
    indirectBias: number;
    explanation: string;
  }>;
  friendClusterIds: string[];
  rivalClusterIds: string[];
}

export interface RomanceEligibilityAssessment {
  eligible: boolean;
  fianceAllowed: boolean;
  reason: string;
}

export interface RelationshipDialogueContext {
  npcId: string;
  npcToPlayerType: RelationshipType;
  npcToPlayerSecondaryTags: RelationshipType[];
  metrics: RelationshipMetrics;
  romanceStage: RomanceStage;
  status: RelationshipStatus;
  recentMemories: string[];
  activePromises: string[];
  brokenPromises: string[];
  rumorImpression: string | null;
  proactiveNote: string | null;
}

export interface PublicRelationshipJournalEntry {
  npcId: string;
  fullName: string;
  nickname: string;
  age: number;
  gender: string;
  group: NPCGroup;
  loreOrigin: NPCLoreOrigin;
  houseOrAffiliation: string;
  roleTitle: string;
  appearance: CharacterAppearance;
  currentLocationId: string;
  currentLocationName: string;
  currentEmotion: NPCEmotionType;
  met: boolean;
  isNpcArchived: boolean;
  playerToNpc: DirectionalRelationshipRecord;
  /** Thái độ cảm nhận được của NPC (ẩn chỉ số nội tâm riêng tư & bí mật chưa mở) */
  perceivedNpcAttitudeLabel: string;
  perceivedNpcType: RelationshipType;
  perceivedNpcTags: RelationshipType[];
  perceivedRomanceStage: RomanceStage;
  perceivedStatus: RelationshipStatus;
  hasPendingNpcConfession: boolean;
  proactiveOutreachNote: string | null;
  romanceEligibility: RomanceEligibilityAssessment;
  sharedMemories: RelationshipMemoryEntry[];
  promisesWithNpc: PromiseRecord[];
  secretsWithNpc: SharedSecretRecord[];
  recentEvents: RelationshipEventRecord[];
  npcPeerLinks: Array<{
    peerId: string;
    peerName: string;
    relationType: RelationshipType;
  }>;
  rumorsKnownByNpcCount: number;
}
