import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type {
  NPCMemoryContainer,
  NPCPlayerDiscoveryRecord,
  NPCStaticProfile,
  PlayerNPCDiscoveryStore,
} from '../types/npc';
import type { StorageOperationResult } from '../types/worldEngine';
import {
  RELATIONSHIP_SCHEMA_VERSION,
  RELATIONSHIP_TYPE_LABELS,
  type CharacterRelationshipStore,
  type DirectionalRelationshipRecord,
  type NPCSocialGraphStore,
  type PromiseKind,
  type PromiseRecord,
  type PublicRelationshipJournalEntry,
  type RelationshipDialogueContext,
  type RelationshipEventRecord,
  type RelationshipMetrics,
  type RelationshipType,
  type SharedSecretRecord,
  type SocialActionKind,
  type SocialGraphQuerySummary,
  type SocialRumorEntry,
} from '../types/relationship';
import { getLocationById } from '../world/worldCatalog';
import {
  appendRelationshipMemory,
  applyDeltasToRecord,
  applyRelationshipTimeDecay,
  buildConditionalRelationshipEvent,
  buildPerceivedAttitudeLabel,
  clampAllMetrics,
  computeRelationshipClassification,
  createInitialDirectionalRelationship,
  evaluateRomanceEligibility,
  evaluateSocialActionImpact,
  makeDirectionalKey,
} from './relationshipRules';

const NPC_SOCIAL_GRAPH_KEY = 'wizarding_legacy_npc_social_graph_v1';

function getCharRelationshipDomainKey(characterId: string): string {
  return `char_relationships_v1:${characterId}`;
}

function getDiscoveryDomainKey(characterId: string): string {
  return `player_npc_discovery_v1:${characterId}`;
}

interface SeededNpcEdgeDef {
  a: string;
  b: string;
  aToBMetrics: Partial<RelationshipMetrics>;
  bToAMetrics: Partial<RelationshipMetrics>;
  aToBType: RelationshipType;
  bToAType: RelationshipType;
  aToBTags?: RelationshipType[];
  bToATags?: RelationshipType[];
  note: string;
}

const SEEDED_NPC_BONDS: SeededNpcEdgeDef[] = [
  {
    a: 'npc_hp_harry',
    b: 'npc_hp_hermione',
    aToBMetrics: { affection: 74, trust: 82, respect: 80, familiarity: 84, intimacy: 62, loyalty: 0 } as Partial<RelationshipMetrics>,
    bToAMetrics: { affection: 76, trust: 80, respect: 76, familiarity: 84, intimacy: 64 },
    aToBType: 'close_friend',
    bToAType: 'close_friend',
    note: 'Đồng hành cùng nhau qua nhiều biến cố tại học viện.',
  },
  {
    a: 'npc_hp_harry',
    b: 'npc_hp_ron',
    aToBMetrics: { affection: 78, trust: 78, respect: 68, familiarity: 88, intimacy: 65 },
    bToAMetrics: { affection: 74, trust: 76, respect: 70, familiarity: 88, intimacy: 60, jealousy: 12 },
    aToBType: 'close_friend',
    bToAType: 'close_friend',
    note: 'Đôi bạn thân gắn bó từ chuyến tàu đầu tiên.',
  },
  {
    a: 'npc_hp_hermione',
    b: 'npc_hp_ron',
    aToBMetrics: { affection: 58, trust: 66, respect: 54, familiarity: 82, intimacy: 46, tension: 14 },
    bToAMetrics: { affection: 60, trust: 64, respect: 68, familiarity: 82, intimacy: 44, tension: 14 },
    aToBType: 'close_friend',
    bToAType: 'close_friend',
    note: 'Hay tranh luận nhỏ nhưng luôn quan tâm bảo vệ nhau.',
  },
  {
    a: 'npc_hp_harry',
    b: 'npc_hp_draco',
    aToBMetrics: { affection: -38, trust: -45, respect: 12, familiarity: 55, rivalry: 78, tension: 65 },
    bToAMetrics: { affection: -42, trust: -40, respect: 18, familiarity: 55, rivalry: 84, jealousy: 48, tension: 70 },
    aToBType: 'rival',
    bToAType: 'rival',
    note: 'Đối đầu lâu năm giữa hai nhà Gryffindor và Slytherin.',
  },
  {
    a: 'npc_hp_harry',
    b: 'npc_hp_cedric',
    aToBMetrics: { affection: 36, trust: 42, respect: 62, familiarity: 42, rivalry: 48 },
    bToAMetrics: { affection: 38, trust: 44, respect: 58, familiarity: 42, rivalry: 46 },
    aToBType: 'rival',
    bToAType: 'rival',
    aToBTags: ['friend', 'ally'],
    bToATags: ['friend', 'ally'],
    note: 'Đối thủ thi đấu sòng phẳng và luôn tôn trọng lẫn nhau.',
  },
  {
    a: 'npc_hp_harry',
    b: 'npc_hp_hagrid',
    aToBMetrics: { affection: 76, trust: 84, respect: 72, familiarity: 78, gratitude: 75 },
    bToAMetrics: { affection: 82, trust: 85, respect: 65, familiarity: 78 },
    aToBType: 'friend',
    bToAType: 'patron',
    aToBTags: ['close_friend'],
    bToATags: ['friend'],
    note: 'Bác Hagrid là người đưa Harry bước chân vào thế giới phép thuật.',
  },
  {
    a: 'npc_hp_dumbledore',
    b: 'npc_hp_mcgonagall',
    aToBMetrics: { affection: 62, trust: 88, respect: 90, familiarity: 90, intimacy: 55 },
    bToAMetrics: { affection: 60, trust: 86, respect: 94, familiarity: 90, intimacy: 52 },
    aToBType: 'close_friend',
    bToAType: 'ally',
    aToBTags: ['ally'],
    bToATags: ['close_friend'],
    note: 'Nhiều thập kỷ sát cánh điều hành và bảo vệ học viện.',
  },
  {
    a: 'npc_hp_dumbledore',
    b: 'npc_hp_snape',
    aToBMetrics: { affection: 28, trust: 78, respect: 72, familiarity: 76 },
    bToAMetrics: { affection: 18, trust: 74, respect: 80, familiarity: 76, tension: 18 },
    aToBType: 'ally',
    bToAType: 'ally',
    aToBTags: ['mentor'],
    bToATags: ['patron'],
    note: 'Giao ước bí mật và sự tin cậy sâu kín ít ai biết.',
  },
  {
    a: 'npc_hp_hermione',
    b: 'npc_orig_minh_nhat',
    aToBMetrics: { affection: 48, trust: 58, respect: 66, familiarity: 56, intimacy: 30 },
    bToAMetrics: { affection: 50, trust: 60, respect: 72, familiarity: 56, intimacy: 32 },
    aToBType: 'friend',
    bToAType: 'friend',
    aToBTags: ['ally'],
    bToATags: ['ally'],
    note: 'Thường xuyên trao đổi tài liệu cổ ngữ tại Thư Viện Tầng Khắc Chữ.',
  },
  {
    a: 'npc_orig_minh_nhat',
    b: 'npc_orig_ba_lan',
    aToBMetrics: { affection: 64, trust: 72, respect: 82, familiarity: 68, gratitude: 64 },
    bToAMetrics: { affection: 68, trust: 70, respect: 60, familiarity: 68 },
    aToBType: 'mentor',
    bToAType: 'patron',
    aToBTags: ['family'],
    bToATags: ['mentor'],
    note: 'Bà Lan chăm lo cho Minh Nhật như người thân nơi đất khách.',
  },
  {
    a: 'npc_orig_huyen_trang',
    b: 'npc_orig_elara_voss',
    aToBMetrics: { affection: 44, trust: 56, respect: 64, familiarity: 52 },
    bToAMetrics: { affection: 46, trust: 54, respect: 62, familiarity: 52 },
    aToBType: 'ally',
    bToAType: 'friend',
    aToBTags: ['friend'],
    bToATags: ['ally'],
    note: 'Chia sẻ bản đồ dòng chảy ma lực và kinh nghiệm vùng hoang dã.',
  },
  {
    a: 'npc_orig_kael_thorne',
    b: 'npc_hp_rosmerta',
    aToBMetrics: { affection: 32, trust: 58, respect: 54, familiarity: 60 },
    bToAMetrics: { affection: 40, trust: 55, respect: 56, familiarity: 60 },
    aToBType: 'ally',
    bToAType: 'ally',
    note: 'Trao đổi tin tức an ninh quanh thị trấn Phố Đèn Hổ Phách.',
  },
  {
    a: 'npc_hp_luna',
    b: 'npc_hp_hagrid',
    aToBMetrics: { affection: 56, trust: 62, respect: 68, familiarity: 50 },
    bToAMetrics: { affection: 60, trust: 60, respect: 54, familiarity: 50 },
    aToBType: 'friend',
    bToAType: 'friend',
    note: 'Cùng yêu quý các sinh vật huyền bí quanh bìa rừng.',
  },
];

export interface SocialActionExecutionInput {
  actorPlayerId: string;
  ownerPlayerId: string;
  character: WizardCharacter;
  npc: NPCStaticProfile;
  action: SocialActionKind;
  locationId: string;
  gameMinutes: number;
  npcMemory?: NPCMemoryContainer;
  giftLabel?: string;
  giftMatchesLike?: boolean;
  customNote?: string;
  witnessNpcIds?: string[];
  allNpcProfiles?: NPCStaticProfile[];
}

export interface SocialActionExecutionResult {
  ok: boolean;
  error?: string;
  playerToNpc: DirectionalRelationshipRecord;
  npcToPlayer: DirectionalRelationshipRecord;
  npcRejectedRomance: boolean;
  npcEmotionAfter: NPCStaticProfile['personality']['evolutionLog'] extends never
    ? never
    : import('../types/npc').NPCEmotionType;
  emotionIntensity: number;
  valenceDelta: number;
  playerFacingNote: string;
  triggeredEvents: RelationshipEventRecord[];
}

/**
 * RelationshipManager — Hệ thống quản lý Quan hệ Xã hội, Tình bạn, Đối thủ, Tình cảm,
 * Lời hứa, Bí mật, Tin đồn (không toàn tri) & Social Graph cho WIZARDING LEGACY.
 */
export class RelationshipManager {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly locks = new Map<string, Promise<unknown>>();
  private npcGraphCache: NPCSocialGraphStore | null = null;
  private recoveryNotice: string | null = null;

  constructor(dataManager: DataManager, storageAdapter: StorageAdapter) {
    this.dataManager = dataManager;
    this.storageAdapter = storageAdapter;
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  /**
   * Hàng đợi mutex theo khóa để chống xung đột ghi đồng thời khi nhiều sự kiện/người chơi tương tác cùng NPC (§17).
   */
  async runWithRelationshipLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(lockKey) ?? Promise.resolve();
    const runPromise = previous.then(
      () => task(),
      () => task()
    );
    this.locks.set(lockKey, runPromise);
    try {
      return await runPromise;
    } finally {
      if (this.locks.get(lockKey) === runPromise) {
        this.locks.delete(lockKey);
      }
    }
  }

  private createEmptyCharStore(characterId: string, ownerPlayerId: string): CharacterRelationshipStore {
    return {
      schemaVersion: RELATIONSHIP_SCHEMA_VERSION,
      characterId,
      ownerPlayerId,
      relationshipsByKey: {},
      promises: [],
      secrets: [],
      events: [],
      rumorsHeardByNpc: {},
      updatedAt: new Date().toISOString(),
    };
  }

  private sanitizeCharStore(
    raw: Partial<CharacterRelationshipStore>,
    characterId: string,
    ownerPlayerId: string
  ): CharacterRelationshipStore {
    const store = this.createEmptyCharStore(characterId, ownerPlayerId);
    if (raw.relationshipsByKey && typeof raw.relationshipsByKey === 'object') {
      const seenRelIds = new Set<string>();
      for (const [key, rec] of Object.entries(raw.relationshipsByKey)) {
        if (!rec || !rec.sourceEntityId || !rec.targetEntityId || !rec.metrics) continue;
        if (seenRelIds.has(rec.relationshipId)) continue;
        seenRelIds.add(rec.relationshipId);
        store.relationshipsByKey[key] = {
          ...rec,
          metrics: clampAllMetrics(rec.metrics),
          secondaryTags: Array.isArray(rec.secondaryTags) ? rec.secondaryTags : [],
          memories: Array.isArray(rec.memories) ? rec.memories.slice(-36) : [],
          changeLog: Array.isArray(rec.changeLog) ? rec.changeLog.slice(-40) : [],
          triggeredEventKeys: Array.isArray(rec.triggeredEventKeys) ? rec.triggeredEventKeys : [],
        };
      }
    }
    if (Array.isArray(raw.promises)) {
      const seenP = new Set<string>();
      for (const p of raw.promises) {
        if (p && p.promiseId && !seenP.has(p.promiseId)) {
          seenP.add(p.promiseId);
          store.promises.push(p);
        }
      }
    }
    if (Array.isArray(raw.secrets)) {
      const seenS = new Set<string>();
      for (const s of raw.secrets) {
        if (s && s.secretId && !seenS.has(s.secretId)) {
          seenS.add(s.secretId);
          store.secrets.push(s);
        }
      }
    }
    if (Array.isArray(raw.events)) {
      store.events = raw.events.slice(-60);
    }
    if (raw.rumorsHeardByNpc && typeof raw.rumorsHeardByNpc === 'object') {
      store.rumorsHeardByNpc = raw.rumorsHeardByNpc;
    }
    store.updatedAt = raw.updatedAt ?? new Date().toISOString();
    return store;
  }

  /**
   * Di trú dữ liệu quan hệ nền tảng từ Prompt 06 (RelationshipHookRecord) sang hệ thống hai chiều đầy đủ.
   */
  private migrateFromPrompt06Records(
    store: CharacterRelationshipStore,
    discoveryRecords: Record<string, NPCPlayerDiscoveryRecord>,
    currentGameMinutes: number
  ): boolean {
    let migrated = false;
    for (const disc of Object.values(discoveryRecords)) {
      if (!disc || !disc.npcId || !disc.relationshipHook) continue;
      const hook = disc.relationshipHook;
      const keyP2N = makeDirectionalKey(store.characterId, disc.npcId);
      const keyN2P = makeDirectionalKey(disc.npcId, store.characterId);

      if (!store.relationshipsByKey[keyP2N] && (disc.met || hook.familiarity > 0 || hook.trust !== 0)) {
        const baseMetrics = clampAllMetrics({
          affection: hook.affection || Math.round(hook.friendshipLevel * 0.65),
          trust: hook.trust,
          respect: Math.round(hook.trust * 0.5),
          familiarity: hook.familiarity,
          intimacy: Math.round(hook.friendshipLevel * 0.35),
          rivalry: hook.rivalry,
          tension: 0,
          jealousy: 0,
          fear: 0,
          gratitude: 0,
        });
        const p2n = createInitialDirectionalRelationship({
          sourceEntityId: store.characterId,
          targetEntityId: disc.npcId,
          sourceKind: 'player',
          targetKind: 'npc',
          gameMinutes: currentGameMinutes,
          initialMetrics: baseMetrics,
        });
        p2n.interactionCount = Math.max(1, hook.history?.length ?? 1);
        p2n.migratedFromPrompt06 = true;
        const clsP2N = computeRelationshipClassification({
          metrics: p2n.metrics,
          romanceStage: 'none',
          interactionCount: p2n.interactionCount,
          existingTags: [],
        });
        p2n.primaryType = clsP2N.primaryType;
        p2n.secondaryTags = clsP2N.secondaryTags;
        for (const h of (hook.history ?? []).slice(-8)) {
          p2n.memories.push({
            memoryId: `rmig_${h.gameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
            eventType: 'migrated_prompt06',
            summary: h.summary,
            actorId: store.characterId,
            targetId: disc.npcId,
            locationId: 'loc_acad_courtyard',
            gameMinutes: h.gameMinutes,
            createdAt: h.timestamp,
            importance: 'normal',
            emotionAtTime: 'Bình tĩnh',
            metricImpacts: { trust: h.trustDelta, familiarity: h.familiarityDelta },
            verification: 'direct_witness',
          });
        }

        const n2p = createInitialDirectionalRelationship({
          sourceEntityId: disc.npcId,
          targetEntityId: store.characterId,
          sourceKind: 'npc',
          targetKind: 'player',
          gameMinutes: currentGameMinutes,
          initialMetrics: baseMetrics,
        });
        n2p.interactionCount = p2n.interactionCount;
        n2p.migratedFromPrompt06 = true;
        n2p.primaryType = clsP2N.primaryType;
        n2p.secondaryTags = [...clsP2N.secondaryTags];
        n2p.memories = p2n.memories.map((m) => ({ ...m }));

        store.relationshipsByKey[keyP2N] = p2n;
        store.relationshipsByKey[keyN2P] = n2p;
        migrated = true;
      }
    }
    return migrated;
  }

  async loadCharacterRelationshipStore(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    currentGameMinutes: number = 0
  ): Promise<StorageOperationResult<CharacterRelationshipStore>> {
    if (!actorPlayerId || actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập dữ liệu quan hệ xã hội của người chơi khác.',
      };
    }

    const res = await this.dataManager.loadScopedData<CharacterRelationshipStore>(
      actorPlayerId,
      targetOwnerId,
      getCharRelationshipDomainKey(characterId)
    );

    let store: CharacterRelationshipStore;
    let dirty = false;

    if (res.ok && res.data && typeof res.data === 'object') {
      store = this.sanitizeCharStore(res.data, characterId, targetOwnerId);
    } else {
      if (!res.ok && res.error) {
        this.recoveryNotice = `Dữ liệu quan hệ của nhân vật gặp lỗi định dạng và đã được khôi phục an toàn (${res.error}).`;
      }
      store = this.createEmptyCharStore(characterId, targetOwnerId);
      dirty = true;
    }

    // Tự động di trú dữ liệu quan hệ từ Prompt 06 nếu có (0 mất dữ liệu)
    const legacyRes = await this.dataManager.loadScopedData<PlayerNPCDiscoveryStore>(
      actorPlayerId,
      targetOwnerId,
      getDiscoveryDomainKey(characterId)
    );
    if (legacyRes.ok && legacyRes.data && legacyRes.data.recordsByNpcId) {
      if (this.migrateFromPrompt06Records(store, legacyRes.data.recordsByNpcId, currentGameMinutes)) {
        dirty = true;
      }
    }

    if (dirty) {
      await this.saveCharacterRelationshipStore(store);
    }

    return { ok: true, data: store };
  }

  private async saveCharacterRelationshipStore(store: CharacterRelationshipStore): Promise<void> {
    store.updatedAt = new Date().toISOString();
    await this.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      getCharRelationshipDomainKey(store.characterId),
      store
    );
  }

  /**
   * Đảm bảo cặp quan hệ hai chiều (A -> B và B -> A) tồn tại độc lập trong kho nhân vật.
   */
  private getOrCreatePair(
    store: CharacterRelationshipStore,
    characterId: string,
    npcId: string,
    gameMinutes: number
  ): {
    playerToNpc: DirectionalRelationshipRecord;
    npcToPlayer: DirectionalRelationshipRecord;
    keyP2N: string;
    keyN2P: string;
  } {
    const keyP2N = makeDirectionalKey(characterId, npcId);
    const keyN2P = makeDirectionalKey(npcId, characterId);

    const playerToNpc =
      store.relationshipsByKey[keyP2N] ??
      createInitialDirectionalRelationship({
        sourceEntityId: characterId,
        targetEntityId: npcId,
        sourceKind: 'player',
        targetKind: 'npc',
        gameMinutes,
      });

    const npcToPlayer =
      store.relationshipsByKey[keyN2P] ??
      createInitialDirectionalRelationship({
        sourceEntityId: npcId,
        targetEntityId: characterId,
        sourceKind: 'npc',
        targetKind: 'player',
        gameMinutes,
      });

    store.relationshipsByKey[keyP2N] = playerToNpc;
    store.relationshipsByKey[keyN2P] = npcToPlayer;

    return { playerToNpc, npcToPlayer, keyP2N, keyN2P };
  }

  /**
   * Mạng lưới quan hệ NPC-với-NPC (Canon HP + Original WL), khởi tạo có chọn lọc và bền vững.
   */
  async ensureNpcSocialGraphLoaded(gameMinutes: number = 0): Promise<NPCSocialGraphStore> {
    if (this.npcGraphCache && this.npcGraphCache.seededInitialized) {
      return this.npcGraphCache;
    }

    const res = await this.storageAdapter.getItem(NPC_SOCIAL_GRAPH_KEY);
    let store: NPCSocialGraphStore | null = null;

    if (res.ok && res.data) {
      try {
        const raw = JSON.parse(res.data) as Partial<NPCSocialGraphStore>;
        if (raw && raw.relationshipsByKey && typeof raw.relationshipsByKey === 'object') {
          store = {
            schemaVersion: raw.schemaVersion ?? RELATIONSHIP_SCHEMA_VERSION,
            relationshipsByKey: raw.relationshipsByKey,
            seededInitialized: Boolean(raw.seededInitialized),
            updatedAt: raw.updatedAt ?? new Date().toISOString(),
          };
        }
      } catch {
        this.recoveryNotice = 'Dữ liệu mạng lưới NPC-NPC bị lỗi định dạng và đã được khôi phục an toàn.';
      }
    }

    if (!store) {
      store = {
        schemaVersion: RELATIONSHIP_SCHEMA_VERSION,
        relationshipsByKey: {},
        seededInitialized: false,
        updatedAt: new Date().toISOString(),
      };
    }

    if (!store.seededInitialized) {
      for (const edge of SEEDED_NPC_BONDS) {
        const keyAB = makeDirectionalKey(edge.a, edge.b);
        const keyBA = makeDirectionalKey(edge.b, edge.a);
        if (!store.relationshipsByKey[keyAB]) {
          const recAB = createInitialDirectionalRelationship({
            sourceEntityId: edge.a,
            targetEntityId: edge.b,
            sourceKind: 'npc',
            targetKind: 'npc',
            gameMinutes,
            initialMetrics: edge.aToBMetrics,
            initialPrimaryType: edge.aToBType,
            initialSecondaryTags: edge.aToBTags,
          });
          recAB.interactionCount = 6;
          recAB.memories.push({
            memoryId: `rseed_${edge.a}_${edge.b}`,
            eventType: 'canon_seed_bond',
            summary: edge.note,
            actorId: edge.a,
            targetId: edge.b,
            locationId: 'loc_acad_great_hall',
            gameMinutes,
            createdAt: new Date().toISOString(),
            importance: 'permanent',
            emotionAtTime: 'Bình tĩnh',
            metricImpacts: edge.aToBMetrics,
            verification: 'direct_witness',
          });
          store.relationshipsByKey[keyAB] = recAB;
        }
        if (!store.relationshipsByKey[keyBA]) {
          const recBA = createInitialDirectionalRelationship({
            sourceEntityId: edge.b,
            targetEntityId: edge.a,
            sourceKind: 'npc',
            targetKind: 'npc',
            gameMinutes,
            initialMetrics: edge.bToAMetrics,
            initialPrimaryType: edge.bToAType,
            initialSecondaryTags: edge.bToATags,
          });
          recBA.interactionCount = 6;
          recBA.memories.push({
            memoryId: `rseed_${edge.b}_${edge.a}`,
            eventType: 'canon_seed_bond',
            summary: edge.note,
            actorId: edge.b,
            targetId: edge.a,
            locationId: 'loc_acad_great_hall',
            gameMinutes,
            createdAt: new Date().toISOString(),
            importance: 'permanent',
            emotionAtTime: 'Bình tĩnh',
            metricImpacts: edge.bToAMetrics,
            verification: 'direct_witness',
          });
          store.relationshipsByKey[keyBA] = recBA;
        }
      }
      store.seededInitialized = true;
      await this.saveNpcSocialGraph(store);
    }

    this.npcGraphCache = store;
    return store;
  }

  private async saveNpcSocialGraph(store: NPCSocialGraphStore): Promise<void> {
    store.updatedAt = new Date().toISOString();
    this.npcGraphCache = store;
    await this.storageAdapter.setItem(NPC_SOCIAL_GRAPH_KEY, JSON.stringify(store));
  }

  /**
   * Ghi nhận tương tác NPC-với-NPC thật sự vào mạng lưới Social Graph (0 lượt gọi AI).
   */
  async recordNpcToNpcInteraction(input: {
    npcA: NPCStaticProfile;
    npcB: NPCStaticProfile;
    kind: string;
    summary: string;
    locationId: string;
    gameMinutes: number;
    highConflict: boolean;
  }): Promise<void> {
    await this.runWithRelationshipLock('npc_graph', async () => {
      const graph = await this.ensureNpcSocialGraphLoaded(input.gameMinutes);
      const keyAB = makeDirectionalKey(input.npcA.npcId, input.npcB.npcId);
      const keyBA = makeDirectionalKey(input.npcB.npcId, input.npcA.npcId);

      let recAB =
        graph.relationshipsByKey[keyAB] ??
        createInitialDirectionalRelationship({
          sourceEntityId: input.npcA.npcId,
          targetEntityId: input.npcB.npcId,
          sourceKind: 'npc',
          targetKind: 'npc',
          gameMinutes: input.gameMinutes,
        });
      let recBA =
        graph.relationshipsByKey[keyBA] ??
        createInitialDirectionalRelationship({
          sourceEntityId: input.npcB.npcId,
          targetEntityId: input.npcA.npcId,
          sourceKind: 'npc',
          targetKind: 'npc',
          gameMinutes: input.gameMinutes,
        });

      const deltas: Partial<RelationshipMetrics> = input.highConflict
        ? { familiarity: 3, tension: 8, rivalry: 5, affection: -3, trust: -2 }
        : { familiarity: 4, affection: 3, trust: 2, respect: 2 };

      recAB = applyDeltasToRecord(recAB, deltas, {
        sourceAction: input.kind,
        reason: input.summary,
        gameMinutes: input.gameMinutes,
        targetGroup: input.npcB.group,
      });
      recBA = applyDeltasToRecord(recBA, deltas, {
        sourceAction: input.kind,
        reason: input.summary,
        gameMinutes: input.gameMinutes,
        targetGroup: input.npcA.group,
      });

      recAB = appendRelationshipMemory(recAB, {
        eventType: input.kind,
        summary: input.summary,
        actorId: input.npcA.npcId,
        targetId: input.npcB.npcId,
        locationId: input.locationId,
        gameMinutes: input.gameMinutes,
        importance: input.highConflict ? 'important' : 'minor',
        emotionAtTime: input.highConflict ? 'Tức giận' : 'Vui vẻ',
        metricImpacts: deltas,
        verification: 'direct_witness',
      });
      recBA = appendRelationshipMemory(recBA, {
        eventType: input.kind,
        summary: input.summary,
        actorId: input.npcB.npcId,
        targetId: input.npcA.npcId,
        locationId: input.locationId,
        gameMinutes: input.gameMinutes,
        importance: input.highConflict ? 'important' : 'minor',
        emotionAtTime: input.highConflict ? 'Thất vọng' : 'Vui vẻ',
        metricImpacts: deltas,
        verification: 'direct_witness',
      });

      graph.relationshipsByKey[keyAB] = recAB;
      graph.relationshipsByKey[keyBA] = recBA;
      await this.saveNpcSocialGraph(graph);
    });
  }

  /**
   * Cập nhật quan hệ một phía (Player -> NPC) do người chơi tự đánh giá (bất đối xứng!).
   * Không tự ý ép NPC phải có cảm xúc giống hệt người chơi.
   */
  async setPlayerPerceptionOverride(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    characterId: string;
    npcId: string;
    playerPrimaryType: RelationshipType;
    gameMinutes: number;
  }): Promise<StorageOperationResult<DirectionalRelationshipRecord>> {
    return this.runWithRelationshipLock(`char:${input.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.characterId,
        input.gameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }
      const store = storeRes.data;
      const { playerToNpc, keyP2N } = this.getOrCreatePair(
        store,
        input.characterId,
        input.npcId,
        input.gameMinutes
      );
      const updated: DirectionalRelationshipRecord = {
        ...playerToNpc,
        primaryType: input.playerPrimaryType,
        changeLog: [
          ...playerToNpc.changeLog,
          {
            logId: `rlog_perc_${input.gameMinutes}`,
            gameMinutes: input.gameMinutes,
            timestamp: new Date().toISOString(),
            sourceAction: 'player_subjective_view',
            reason: `Người chơi tự nhìn nhận đối phương là ${RELATIONSHIP_TYPE_LABELS[input.playerPrimaryType]}`,
            deltas: {},
          },
        ].slice(-40),
        updatedAt: new Date().toISOString(),
      };
      store.relationshipsByKey[keyP2N] = updated;
      await this.saveCharacterRelationshipStore(store);
      return { ok: true, data: updated };
    });
  }

  /**
   * Thực thi hành động xã hội giữa Nhân vật Người chơi và NPC (hỗ trợ khóa đồng thời an toàn).
   */
  async performSocialAction(input: SocialActionExecutionInput): Promise<SocialActionExecutionResult> {
    const charLock = `char:${input.character.identity.characterId}`;
    const npcLock = `npc_rel:${input.npc.npcId}:${input.character.identity.characterId}`;

    return this.runWithRelationshipLock(charLock, () =>
      this.runWithRelationshipLock(npcLock, async () => {
        const storeRes = await this.loadCharacterRelationshipStore(
          input.actorPlayerId,
          input.ownerPlayerId,
          input.character.identity.characterId,
          input.gameMinutes
        );

        if (!storeRes.ok || !storeRes.data) {
          return {
            ok: false,
            error: storeRes.error,
            playerToNpc: createInitialDirectionalRelationship({
              sourceEntityId: input.character.identity.characterId,
              targetEntityId: input.npc.npcId,
              sourceKind: 'player',
              targetKind: 'npc',
              gameMinutes: input.gameMinutes,
            }),
            npcToPlayer: createInitialDirectionalRelationship({
              sourceEntityId: input.npc.npcId,
              targetEntityId: input.character.identity.characterId,
              sourceKind: 'npc',
              targetKind: 'player',
              gameMinutes: input.gameMinutes,
            }),
            npcRejectedRomance: false,
            npcEmotionAfter: 'Bình tĩnh',
            emotionIntensity: 35,
            valenceDelta: 0,
            playerFacingNote: storeRes.error || 'Không truy cập được dữ liệu quan hệ.',
            triggeredEvents: [],
          };
        }

        const store = storeRes.data;
        const { playerToNpc, npcToPlayer, keyP2N, keyN2P } = this.getOrCreatePair(
          store,
          input.character.identity.characterId,
          input.npc.npcId,
          input.gameMinutes
        );

        const isFirstMeeting = npcToPlayer.interactionCount === 0;
        const prevNpcType = npcToPlayer.primaryType;
        const eligibility = evaluateRomanceEligibility(
          input.character.identity.startingAge,
          input.npc
        );

        const evaluated = evaluateSocialActionImpact({
          action: input.action,
          npc: input.npc,
          npcToPlayer,
          playerToNpc,
          playerAge: input.character.identity.startingAge,
          currentGameMinutes: input.gameMinutes,
          giftMatchesLike: input.giftMatchesLike,
        });

        let nextP2N = applyDeltasToRecord(playerToNpc, evaluated.deltasToNpc, {
          sourceAction: input.action,
          reason: evaluated.reasonForPlayer,
          gameMinutes: input.gameMinutes,
          targetGroup: input.npc.group,
          fianceAllowed: eligibility.fianceAllowed,
          nextRomanceStage: evaluated.nextRomanceStageForNpc,
          romanticInterestDelta: evaluated.romanticInterestDelta,
        });

        let nextN2P = applyDeltasToRecord(npcToPlayer, evaluated.deltasFromNpc, {
          sourceAction: input.action,
          reason: evaluated.reasonForNpc,
          gameMinutes: input.gameMinutes,
          targetGroup: input.npc.group,
          fianceAllowed: eligibility.fianceAllowed,
          nextRomanceStage: evaluated.nextRomanceStageForNpc,
          romanticInterestDelta: evaluated.romanticInterestDelta,
        });

        if (evaluated.npcRejectedConfession) {
          nextN2P.rejectionCooldownUntilGameMinutes = input.gameMinutes + 4320; // 3 ngày game
          nextN2P.pendingConfessionFromEntityId = null;
          nextP2N.pendingConfessionFromEntityId = null;
        }
        if (input.action === 'accept_confession' || input.action === 'reject_feelings') {
          nextN2P.pendingConfessionFromEntityId = null;
          nextP2N.pendingConfessionFromEntityId = null;
          if (input.action === 'reject_feelings') {
            nextN2P.rejectionCooldownUntilGameMinutes = input.gameMinutes + 7200; // 5 ngày game
          }
        }

        const locName = getLocationById(input.locationId)?.name || input.locationId;
        const actionSummary = input.customNote
          ? `${evaluated.reasonForPlayer} (${input.customNote}) tại ${locName}`
          : `${evaluated.reasonForPlayer} tại ${locName}`;

        nextP2N = appendRelationshipMemory(nextP2N, {
          eventType: input.action,
          summary: actionSummary,
          actorId: input.character.identity.characterId,
          targetId: input.npc.npcId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          importance: evaluated.memoryImportance,
          emotionAtTime: evaluated.npcEmotionAfter,
          metricImpacts: evaluated.deltasToNpc,
          verification: 'direct_witness',
        });

        nextN2P = appendRelationshipMemory(nextN2P, {
          eventType: input.action,
          summary: `${input.character.identity.fullName}: ${evaluated.reasonForNpc} (${locName})`,
          actorId: input.character.identity.characterId,
          targetId: input.npc.npcId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          importance: evaluated.memoryImportance,
          emotionAtTime: evaluated.npcEmotionAfter,
          metricImpacts: evaluated.deltasFromNpc,
          verification: 'direct_witness',
        });

        // Kiểm tra & ghi nhận các sự kiện quan hệ có điều kiện (không spam)
        const triggeredEvents: RelationshipEventRecord[] = [];
        const existingEventKeys = [...nextN2P.triggeredEventKeys];

        const maybePushEvent = (
          type: import('../types/relationship').RelationshipEventType,
          detail?: string
        ) => {
          const built = buildConditionalRelationshipEvent({
            eventType: type,
            actorId: input.character.identity.characterId,
            actorName: input.character.identity.fullName,
            targetId: input.npc.npcId,
            targetName: input.npc.fullName,
            locationId: input.locationId,
            gameMinutes: input.gameMinutes,
            existingKeys: existingEventKeys,
            detail,
          });
          if (built) {
            existingEventKeys.push(built.eventKey);
            store.events.push(built.event);
            triggeredEvents.push(built.event);
          }
        };

        if (isFirstMeeting) {
          maybePushEvent(
            'first_meeting',
            `${input.character.identity.fullName} và ${input.npc.fullName} lần đầu tiếp xúc tại ${locName}.`
          );
        }
        if (
          prevNpcType !== 'friend' &&
          prevNpcType !== 'close_friend' &&
          (nextN2P.primaryType === 'friend' || nextN2P.primaryType === 'close_friend')
        ) {
          maybePushEvent(
            'became_friends',
            `${input.npc.fullName} chính thức xem ${input.character.identity.fullName} là bạn.`
          );
        }
        if (evaluated.triggeredEventType) {
          maybePushEvent(evaluated.triggeredEventType, evaluated.playerFacingNote);
        }
        if (
          npcToPlayer.metrics.trust >= 15 &&
          nextN2P.metrics.trust <= -15
        ) {
          maybePushEvent(
            'trust_lost',
            `Niềm tin của ${input.npc.fullName} với ${input.character.identity.fullName} bị rạn nứt nghiêm trọng.`
          );
        } else if (
          npcToPlayer.metrics.trust <= -10 &&
          nextN2P.metrics.trust >= 15
        ) {
          maybePushEvent(
            'trust_restored',
            `${input.npc.fullName} đã dần khôi phục lại niềm tin với ${input.character.identity.fullName}.`
          );
        }

        nextN2P.triggeredEventKeys = existingEventKeys.slice(-40);
        store.events = store.events.slice(-60);
        store.relationshipsByKey[keyP2N] = nextP2N;
        store.relationshipsByKey[keyN2P] = nextN2P;

        // Lan truyền tin đồn KHÔNG TOÀN TRI: chỉ những nhân chứng có mặt thực sự ở cùng địa điểm mới biết!
        if (
          (input.action === 'public_humiliation' ||
            input.action === 'protect_from_danger' ||
            input.action === 'fair_challenge') &&
          input.witnessNpcIds &&
          input.witnessNpcIds.length > 0
        ) {
          const isPositive = input.action !== 'public_humiliation';
          const rumorSummary = isPositive
            ? `Chứng kiến ${input.character.identity.fullName} hành xử đáng nể với ${input.npc.fullName} tại ${locName}.`
            : `Chứng kiến xung đột công khai giữa ${input.character.identity.fullName} và ${input.npc.fullName} tại ${locName}.`;

          for (const witId of input.witnessNpcIds) {
            if (witId === input.npc.npcId) continue;
            const list = store.rumorsHeardByNpc[witId] ?? [];
            list.push({
              rumorId: `rum_${input.gameMinutes}_${witId}_${Math.random().toString(36).slice(2, 5)}`,
              aboutEntityId: input.character.identity.characterId,
              aboutEntityName: input.character.identity.fullName,
              observerNpcId: witId,
              toldByEntityId: witId,
              toldByName: 'Chứng kiến trực tiếp',
              summary: rumorSummary,
              trustBias: isPositive ? 4 : -6,
              affectionBias: isPositive ? 3 : -5,
              locationId: input.locationId,
              gameMinutes: input.gameMinutes,
              verified: true,
            });
            store.rumorsHeardByNpc[witId] = list.slice(-12);
          }
        }

        await this.saveCharacterRelationshipStore(store);

        return {
          ok: true,
          playerToNpc: nextP2N,
          npcToPlayer: nextN2P,
          npcRejectedRomance: evaluated.npcRejectedConfession,
          npcEmotionAfter: evaluated.npcEmotionAfter,
          emotionIntensity: evaluated.emotionIntensity,
          valenceDelta: evaluated.valenceDelta,
          playerFacingNote: evaluated.playerFacingNote,
          triggeredEvents,
        };
      })
    );
  }

  /**
   * Tạo lời hứa mới giữa người chơi và NPC (§12).
   */
  async createPromise(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    character: WizardCharacter;
    npc: NPCStaticProfile;
    kind: PromiseKind;
    description: string;
    deadlineGameMinutes: number;
    currentGameMinutes: number;
    secretSummary?: string;
  }): Promise<StorageOperationResult<PromiseRecord>> {
    return this.runWithRelationshipLock(`char:${input.character.identity.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.character.identity.characterId,
        input.currentGameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }
      const store = storeRes.data;
      const { keyP2N, keyN2P, playerToNpc, npcToPlayer } = this.getOrCreatePair(
        store,
        input.character.identity.characterId,
        input.npc.npcId,
        input.currentGameMinutes
      );

      let secretId: string | undefined;
      if (input.kind === 'keep_secret') {
        const sec: SharedSecretRecord = {
          secretId: `sec_${input.currentGameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
          ownerId: input.npc.npcId,
          ownerName: input.npc.fullName,
          holderId: input.character.identity.characterId,
          holderName: input.character.identity.fullName,
          summary: input.secretSummary || input.description,
          status: 'entrusted',
          sharedAtGameMinutes: input.currentGameMinutes,
          exposedToIds: [],
        };
        store.secrets.push(sec);
        secretId = sec.secretId;
      }

      const promise: PromiseRecord = {
        promiseId: `prom_${input.currentGameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        promiserId: input.character.identity.characterId,
        promiserName: input.character.identity.fullName,
        promiseeId: input.npc.npcId,
        promiseeName: input.npc.fullName,
        kind: input.kind,
        description: input.description.trim(),
        secretId,
        deadlineGameMinutes: input.deadlineGameMinutes,
        status: 'pending',
        createdAtGameMinutes: input.currentGameMinutes,
        resolvedAtGameMinutes: null,
        consequenceNote: 'Đang chờ thực hiện đúng cam kết.',
      };

      store.promises.push(promise);
      store.relationshipsByKey[keyP2N] = appendRelationshipMemory(playerToNpc, {
        eventType: 'promise_made',
        summary: `Đã hứa với ${input.npc.nickname}: "${promise.description}"`,
        actorId: input.character.identity.characterId,
        targetId: input.npc.npcId,
        locationId: input.npc.homeLocationId,
        gameMinutes: input.currentGameMinutes,
        importance: 'important',
        emotionAtTime: 'Bình tĩnh',
        metricImpacts: { trust: 2 },
        verification: 'direct_witness',
      });
      store.relationshipsByKey[keyN2P] = appendRelationshipMemory(npcToPlayer, {
        eventType: 'promise_made',
        summary: `${input.character.identity.fullName} đã hứa: "${promise.description}"`,
        actorId: input.character.identity.characterId,
        targetId: input.npc.npcId,
        locationId: input.npc.homeLocationId,
        gameMinutes: input.currentGameMinutes,
        importance: 'important',
        emotionAtTime: 'Bình tĩnh',
        metricImpacts: { trust: 2 },
        verification: 'direct_witness',
      });

      await this.saveCharacterRelationshipStore(store);
      return { ok: true, data: promise };
    });
  }

  /**
   * Hoàn thành hoặc thất hứa / phản bội lời hứa — hệ quả lưu vĩnh viễn, KHÔNG tự xóa lịch sử (§12).
   */
  async resolvePromise(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    characterId: string;
    promiseId: string;
    outcome: 'completed' | 'broken' | 'failed';
    npc: NPCStaticProfile;
    currentGameMinutes: number;
    playerAge: number;
    exposeSecretToNpcId?: string;
    exposeSecretToNpcName?: string;
  }): Promise<StorageOperationResult<{ promise: PromiseRecord; npcToPlayer: DirectionalRelationshipRecord }>> {
    return this.runWithRelationshipLock(`char:${input.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.characterId,
        input.currentGameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }

      const store = storeRes.data;
      const promise = store.promises.find((p) => p.promiseId === input.promiseId);
      if (!promise) {
        return { ok: false, error: 'Không tìm thấy lời hứa này.' };
      }
      if (promise.status !== 'pending') {
        return { ok: false, error: 'Lời hứa này đã được ghi nhận kết quả trước đó.' };
      }

      const { playerToNpc, npcToPlayer, keyP2N, keyN2P } = this.getOrCreatePair(
        store,
        input.characterId,
        input.npc.npcId,
        input.currentGameMinutes
      );
      const eligibility = evaluateRomanceEligibility(input.playerAge, input.npc);

      promise.status = input.outcome;
      promise.resolvedAtGameMinutes = input.currentGameMinutes;

      let deltasN2P: Partial<RelationshipMetrics>;
      let deltasP2N: Partial<RelationshipMetrics>;
      let importance: 'important' | 'permanent' = 'important';

      if (input.outcome === 'completed') {
        promise.consequenceNote = `Đã giữ trọn lời hứa — ${input.npc.nickname} tin cậy sâu sắc hơn.`;
        deltasN2P = { trust: 14, respect: 10, affection: 8, gratitude: 12, tension: -6 };
        deltasP2N = { trust: 8, affection: 6, respect: 6 };
        if (promise.secretId) {
          const sec = store.secrets.find((s) => s.secretId === promise.secretId);
          if (sec) sec.status = 'kept';
        }
      } else {
        // Thất hứa hoặc làm lộ bí mật -> hậu quả nặng nề & vĩnh viễn!
        const honestyPenalty = input.npc.personality.scores.honesty >= 75 ? -10 : 0;
        const isSecretBetrayal = Boolean(promise.secretId);
        promise.consequenceNote = isSecretBetrayal
          ? `Đã làm lộ bí mật được giao phó — vết rạn nứt niềm tin lâu dài với ${input.npc.nickname}.`
          : `Đã thất hứa (${promise.description}) — niềm tin bị tổn hại sâu sắc.`;
        deltasN2P = {
          trust: (isSecretBetrayal ? -38 : -26) + honestyPenalty,
          affection: isSecretBetrayal ? -24 : -16,
          respect: -18,
          tension: isSecretBetrayal ? 35 : 24,
          gratitude: -12,
        };
        deltasP2N = { tension: 18 };
        importance = 'permanent';

        if (promise.secretId) {
          const sec = store.secrets.find((s) => s.secretId === promise.secretId);
          if (sec) {
            sec.status = 'betrayed_exposed';
            if (input.exposeSecretToNpcId) {
              sec.exposedToIds.push(input.exposeSecretToNpcId);
              const targetList = store.rumorsHeardByNpc[input.exposeSecretToNpcId] ?? [];
              targetList.push({
                rumorId: `rum_sec_${input.currentGameMinutes}`,
                aboutEntityId: input.npc.npcId,
                aboutEntityName: input.npc.fullName,
                observerNpcId: input.exposeSecretToNpcId,
                toldByEntityId: input.characterId,
                toldByName: promise.promiserName,
                summary: `Tiết lộ bí mật riêng của ${input.npc.fullName}: ${sec.summary}`,
                trustBias: -14,
                affectionBias: -8,
                locationId: input.npc.homeLocationId,
                gameMinutes: input.currentGameMinutes,
                verified: true,
              });
              store.rumorsHeardByNpc[input.exposeSecretToNpcId] = targetList.slice(-12);
            }
          }
        }
      }

      let nextN2P = applyDeltasToRecord(npcToPlayer, deltasN2P, {
        sourceAction: `promise_${input.outcome}`,
        reason: promise.consequenceNote,
        gameMinutes: input.currentGameMinutes,
        targetGroup: input.npc.group,
        fianceAllowed: eligibility.fianceAllowed,
      });

      let nextP2N = applyDeltasToRecord(playerToNpc, deltasP2N, {
        sourceAction: `promise_${input.outcome}`,
        reason: promise.consequenceNote,
        gameMinutes: input.currentGameMinutes,
        targetGroup: input.npc.group,
        fianceAllowed: eligibility.fianceAllowed,
      });

      nextN2P = appendRelationshipMemory(nextN2P, {
        eventType: `promise_${input.outcome}`,
        summary: promise.consequenceNote,
        actorId: input.characterId,
        targetId: input.npc.npcId,
        locationId: input.npc.homeLocationId,
        gameMinutes: input.currentGameMinutes,
        importance,
        emotionAtTime: input.outcome === 'completed' ? 'Vui vẻ' : 'Thất vọng',
        metricImpacts: deltasN2P,
        verification: 'direct_witness',
      });

      nextP2N = appendRelationshipMemory(nextP2N, {
        eventType: `promise_${input.outcome}`,
        summary: promise.consequenceNote,
        actorId: input.characterId,
        targetId: input.npc.npcId,
        locationId: input.npc.homeLocationId,
        gameMinutes: input.currentGameMinutes,
        importance,
        emotionAtTime: input.outcome === 'completed' ? 'Vui vẻ' : 'Lo lắng',
        metricImpacts: deltasP2N,
        verification: 'direct_witness',
      });

      const evt = buildConditionalRelationshipEvent({
        eventType: input.outcome === 'completed' ? 'trust_restored' : 'trust_lost',
        actorId: input.characterId,
        actorName: promise.promiserName,
        targetId: input.npc.npcId,
        targetName: input.npc.fullName,
        locationId: input.npc.homeLocationId,
        gameMinutes: input.currentGameMinutes,
        existingKeys: nextN2P.triggeredEventKeys,
        detail: promise.consequenceNote,
      });
      if (evt) {
        nextN2P.triggeredEventKeys.push(evt.eventKey);
        store.events.push(evt.event);
      }

      store.relationshipsByKey[keyN2P] = nextN2P;
      store.relationshipsByKey[keyP2N] = nextP2N;
      await this.saveCharacterRelationshipStore(store);

      return { ok: true, data: { promise, npcToPlayer: nextN2P } };
    });
  }

  /**
   * Lan truyền tin đồn có kiểm chứng nguồn tin tới một NPC cụ thể (CHỐNG toàn tri §13).
   */
  async spreadRumorToSpecificNpc(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    characterId: string;
    tellerId: string;
    tellerName: string;
    recipientNpc: NPCStaticProfile;
    aboutEntityId: string;
    aboutEntityName: string;
    summary: string;
    trustBias: number;
    affectionBias: number;
    locationId: string;
    gameMinutes: number;
  }): Promise<StorageOperationResult<SocialRumorEntry>> {
    return this.runWithRelationshipLock(`char:${input.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.characterId,
        input.gameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }

      const store = storeRes.data;
      const entry: SocialRumorEntry = {
        rumorId: `rum_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        aboutEntityId: input.aboutEntityId,
        aboutEntityName: input.aboutEntityName,
        observerNpcId: input.recipientNpc.npcId,
        toldByEntityId: input.tellerId,
        toldByName: input.tellerName,
        summary: input.summary,
        trustBias: input.trustBias,
        affectionBias: input.affectionBias,
        locationId: input.locationId,
        gameMinutes: input.gameMinutes,
        verified: false,
      };

      const existing = store.rumorsHeardByNpc[input.recipientNpc.npcId] ?? [];
      existing.push(entry);
      store.rumorsHeardByNpc[input.recipientNpc.npcId] = existing.slice(-12);

      // Tác động gián tiếp lên ấn tượng ban đầu của NPC nhận tin (nhẹ hơn trải nghiệm trực tiếp)
      if (input.aboutEntityId === input.characterId) {
        const { keyN2P, npcToPlayer } = this.getOrCreatePair(
          store,
          input.characterId,
          input.recipientNpc.npcId,
          input.gameMinutes
        );
        const scaledTrust = Math.round(input.trustBias * 0.6);
        const scaledAff = Math.round(input.affectionBias * 0.6);
        let updated = applyDeltasToRecord(
          npcToPlayer,
          { trust: scaledTrust, affection: scaledAff },
          {
            sourceAction: 'heard_rumor',
            reason: `Nghe ${input.tellerName} kể: ${input.summary}`,
            gameMinutes: input.gameMinutes,
            targetGroup: input.recipientNpc.group,
          }
        );
        updated = appendRelationshipMemory(updated, {
          eventType: 'rumor_heard',
          summary: `Nghe ${input.tellerName} kể: ${input.summary}`,
          actorId: input.tellerId,
          targetId: input.aboutEntityId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          importance: 'normal',
          emotionAtTime: scaledTrust < 0 ? 'Lo lắng' : 'Tò mò',
          metricImpacts: { trust: scaledTrust, affection: scaledAff },
          verification: 'told',
        });
        store.relationshipsByKey[keyN2P] = updated;
      }

      await this.saveCharacterRelationshipStore(store);
      return { ok: true, data: entry };
    });
  }

  /**
   * Mô phỏng tiến trình quan hệ theo thời gian trôi qua (§15):
   * - Kiểm tra lời hứa quá hạn -> thất hứa tự động.
   * - Suy giảm nhẹ khi xa cách lâu ngày.
   * - Kích hoạt hành vi chủ động của NPC: mời gặp, bày tỏ tình cảm nếu đủ chín muồi, hoặc né tránh nếu rạn nứt.
   */
  async stepRelationshipWorldTick(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    character: WizardCharacter;
    npcs: NPCStaticProfile[];
    currentGameMinutes: number;
  }): Promise<{
    decayedCount: number;
    expiredPromisesCount: number;
    proactiveEvents: RelationshipEventRecord[];
  }> {
    return this.runWithRelationshipLock(`char:${input.character.identity.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.character.identity.characterId,
        input.currentGameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { decayedCount: 0, expiredPromisesCount: 0, proactiveEvents: [] };
      }

      const store = storeRes.data;
      const npcById = new Map(input.npcs.map((n) => [n.npcId, n]));
      let dirty = false;
      let decayedCount = 0;
      let expiredPromisesCount = 0;
      const proactiveEvents: RelationshipEventRecord[] = [];

      // 1. Kiểm tra lời hứa quá hạn
      for (const promise of store.promises) {
        if (promise.status === 'pending' && input.currentGameMinutes > promise.deadlineGameMinutes) {
          promise.status = 'expired';
          promise.resolvedAtGameMinutes = input.currentGameMinutes;
          promise.consequenceNote = `Quá hạn lời hứa "${promise.description}" mà chưa thực hiện.`;
          expiredPromisesCount += 1;
          dirty = true;

          const npc = npcById.get(promise.promiseeId);
          const keyN2P = makeDirectionalKey(promise.promiseeId, input.character.identity.characterId);
          const recN2P = store.relationshipsByKey[keyN2P];
          if (recN2P && npc) {
            const elig = evaluateRomanceEligibility(input.character.identity.startingAge, npc);
            let nextN2P = applyDeltasToRecord(
              recN2P,
              { trust: -20, affection: -12, respect: -10, tension: 18 },
              {
                sourceAction: 'promise_expired',
                reason: promise.consequenceNote,
                gameMinutes: input.currentGameMinutes,
                targetGroup: npc.group,
                fianceAllowed: elig.fianceAllowed,
              }
            );
            nextN2P = appendRelationshipMemory(nextN2P, {
              eventType: 'promise_expired',
              summary: promise.consequenceNote,
              actorId: input.character.identity.characterId,
              targetId: npc.npcId,
              locationId: npc.homeLocationId,
              gameMinutes: input.currentGameMinutes,
              importance: 'permanent',
              emotionAtTime: 'Thất vọng',
              metricImpacts: { trust: -20, affection: -12, tension: 18 },
              verification: 'direct_witness',
            });
            store.relationshipsByKey[keyN2P] = nextN2P;
          }
        }
      }

      // 2. Suy giảm nhẹ theo thời gian & Hành vi chủ động của NPC
      for (const [key, rec] of Object.entries(store.relationshipsByKey)) {
        const npcId = rec.sourceKind === 'npc' ? rec.sourceEntityId : rec.targetEntityId;
        const npc = npcById.get(npcId);
        if (!npc) {
          if (rec.status !== 'archived_npc') {
            store.relationshipsByKey[key] = { ...rec, status: 'archived_npc' };
            dirty = true;
          }
          continue;
        }

        const elig = evaluateRomanceEligibility(input.character.identity.startingAge, npc);
        const decayRes = applyRelationshipTimeDecay(
          rec,
          input.currentGameMinutes,
          npc.group,
          elig.fianceAllowed
        );
        let currentRec = decayRes.updated;
        if (decayRes.decayed) {
          decayedCount += 1;
          dirty = true;
        }

        if (currentRec.sourceKind === 'npc' && currentRec.interactionCount > 0) {
          const inactiveMinutes = input.currentGameMinutes - currentRec.lastInteractionGameMinutes;

          // Chủ động né tránh nếu niềm tin quá thấp / căng thẳng cao
          if (currentRec.metrics.trust <= -35 || currentRec.metrics.tension >= 70) {
            const note = `${npc.nickname} đang giữ khoảng cách và chủ động tránh chạm mặt.`;
            if (currentRec.proactiveOutreachNote !== note) {
              currentRec.proactiveOutreachNote = note;
              const evt = buildConditionalRelationshipEvent({
                eventType: 'proactive_avoidance',
                actorId: npc.npcId,
                actorName: npc.fullName,
                targetId: input.character.identity.characterId,
                targetName: input.character.identity.fullName,
                locationId: npc.homeLocationId,
                gameMinutes: input.currentGameMinutes,
                existingKeys: currentRec.triggeredEventKeys,
                detail: note,
              });
              if (evt) {
                currentRec.triggeredEventKeys.push(evt.eventKey);
                store.events.push(evt.event);
                proactiveEvents.push(evt.event);
              }
              dirty = true;
            }
          } else if (
            elig.eligible &&
            currentRec.romanceStage === 'attracted' &&
            currentRec.metrics.affection >= 70 &&
            currentRec.metrics.trust >= 62 &&
            currentRec.interactionCount >= 6 &&
            input.currentGameMinutes >= currentRec.rejectionCooldownUntilGameMinutes &&
            !currentRec.pendingConfessionFromEntityId
          ) {
            // NPC chủ động ngỏ lời bày tỏ (người chơi có quyền đồng ý hoặc từ chối!)
            currentRec.pendingConfessionFromEntityId = npc.npcId;
            currentRec.proactiveOutreachNote = `${npc.nickname} muốn nói với bạn một chuyện chân thành về tình cảm...`;
            const keyP2N = makeDirectionalKey(input.character.identity.characterId, npc.npcId);
            if (store.relationshipsByKey[keyP2N]) {
              store.relationshipsByKey[keyP2N].pendingConfessionFromEntityId = npc.npcId;
            }
            const evt = buildConditionalRelationshipEvent({
              eventType: 'confession',
              actorId: npc.npcId,
              actorName: npc.fullName,
              targetId: input.character.identity.characterId,
              targetName: input.character.identity.fullName,
              locationId: npc.homeLocationId,
              gameMinutes: input.currentGameMinutes,
              existingKeys: currentRec.triggeredEventKeys,
              detail: `${npc.fullName} lấy hết can đảm bày tỏ tình cảm với ${input.character.identity.fullName}.`,
            });
            if (evt) {
              currentRec.triggeredEventKeys.push(evt.eventKey);
              store.events.push(evt.event);
              proactiveEvents.push(evt.event);
            }
            dirty = true;
          } else if (
            currentRec.metrics.affection >= 46 &&
            currentRec.metrics.trust >= 40 &&
            inactiveMinutes >= 1440 &&
            currentRec.metrics.tension < 30
          ) {
            // Bạn thân chủ động gửi lời mời gặp gỡ
            const locName = getLocationById(npc.homeLocationId)?.name || 'Học viện';
            const note = `${npc.nickname} gửi lời nhắn hỏi thăm và mời bạn ghé ${locName} trò chuyện.`;
            if (currentRec.proactiveOutreachNote !== note) {
              currentRec.proactiveOutreachNote = note;
              const evt = buildConditionalRelationshipEvent({
                eventType: 'invitation',
                actorId: npc.npcId,
                actorName: npc.fullName,
                targetId: input.character.identity.characterId,
                targetName: input.character.identity.fullName,
                locationId: npc.homeLocationId,
                gameMinutes: input.currentGameMinutes,
                existingKeys: currentRec.triggeredEventKeys,
                detail: note,
              });
              if (evt) {
                currentRec.triggeredEventKeys.push(evt.eventKey);
                store.events.push(evt.event);
                proactiveEvents.push(evt.event);
              }
              dirty = true;
            }
          }
        }

        store.relationshipsByKey[key] = currentRec;
      }

      if (dirty) {
        store.events = store.events.slice(-60);
        await this.saveCharacterRelationshipStore(store);
      }

      return { decayedCount, expiredPromisesCount, proactiveEvents };
    });
  }

  /**
   * Tạo ngữ cảnh quan hệ gọn nhẹ tiêm vào NPCDialogueEngine (0 lượt gọi AI cho việc tính toán).
   */
  async buildDialogueContext(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    characterId: string;
    npcId: string;
    currentGameMinutes: number;
  }): Promise<RelationshipDialogueContext | null> {
    const storeRes = await this.loadCharacterRelationshipStore(
      input.actorPlayerId,
      input.ownerPlayerId,
      input.characterId,
      input.currentGameMinutes
    );
    if (!storeRes.ok || !storeRes.data) return null;
    const store = storeRes.data;
    const keyN2P = makeDirectionalKey(input.npcId, input.characterId);
    const n2p =
      store.relationshipsByKey[keyN2P] ??
      createInitialDirectionalRelationship({
        sourceEntityId: input.npcId,
        targetEntityId: input.characterId,
        sourceKind: 'npc',
        targetKind: 'player',
        gameMinutes: input.currentGameMinutes,
      });

    const activePromises = store.promises
      .filter((p) => p.promiseeId === input.npcId && p.status === 'pending')
      .map((p) => p.description);
    const brokenPromises = store.promises
      .filter(
        (p) =>
          p.promiseeId === input.npcId && (p.status === 'broken' || p.status === 'expired' || p.status === 'failed')
      )
      .map((p) => p.description);

    const rumors = (store.rumorsHeardByNpc[input.npcId] ?? []).filter(
      (r) => r.aboutEntityId === input.characterId
    );
    const rumorImpression =
      rumors.length > 0
        ? `Từng nghe ${rumors[rumors.length - 1].toldByName} kể: "${rumors[rumors.length - 1].summary}"`
        : null;

    return {
      npcId: input.npcId,
      npcToPlayerType: n2p.primaryType,
      npcToPlayerSecondaryTags: n2p.secondaryTags,
      metrics: n2p.metrics,
      romanceStage: n2p.romanceStage,
      status: n2p.status,
      recentMemories: n2p.memories.slice(-3).map((m) => m.summary),
      activePromises,
      brokenPromises,
      rumorImpression,
      proactiveNote: n2p.proactiveOutreachNote,
    };
  }

  /**
   * Truy vấn mạng lưới quan hệ 1-hop & 2-hop nhẹ (tránh quét toàn đồ thị nặng máy).
   */
  async querySocialGraph(
    actorPlayerId: string,
    ownerPlayerId: string,
    characterId: string,
    npcProfiles: NPCStaticProfile[],
    centerNpcId?: string,
    currentGameMinutes: number = 0
  ): Promise<SocialGraphQuerySummary> {
    const npcGraph = await this.ensureNpcSocialGraphLoaded(currentGameMinutes);
    const charRes = await this.loadCharacterRelationshipStore(
      actorPlayerId,
      ownerPlayerId,
      characterId,
      currentGameMinutes
    );
    const charStore = charRes.data;
    const npcNameMap = new Map(npcProfiles.map((n) => [n.npcId, n.fullName]));

    const centerId = centerNpcId || characterId;
    const directEdges: SocialGraphQuerySummary['directEdges'] = [];
    const friendClusterIds: string[] = [];
    const rivalClusterIds: string[] = [];

    if (centerId === characterId && charStore) {
      for (const npc of npcProfiles) {
        const keyF = makeDirectionalKey(characterId, npc.npcId);
        const keyR = makeDirectionalKey(npc.npcId, characterId);
        const fwd = charStore.relationshipsByKey[keyF];
        const rev = charStore.relationshipsByKey[keyR];
        if (!fwd && !rev) continue;
        if ((fwd?.interactionCount ?? 0) === 0 && (rev?.interactionCount ?? 0) === 0) continue;

        const fwdType = fwd?.primaryType ?? 'acquaintance';
        const revType = rev?.primaryType ?? 'acquaintance';
        directEdges.push({
          peerId: npc.npcId,
          peerName: npc.fullName,
          forwardType: fwdType,
          reverseType: revType,
          forwardMetrics: fwd?.metrics ?? createInitialDirectionalRelationship({
            sourceEntityId: characterId,
            targetEntityId: npc.npcId,
            sourceKind: 'player',
            targetKind: 'npc',
            gameMinutes: currentGameMinutes,
          }).metrics,
          reverseMetrics: rev?.metrics ?? createInitialDirectionalRelationship({
            sourceEntityId: npc.npcId,
            targetEntityId: characterId,
            sourceKind: 'npc',
            targetKind: 'player',
            gameMinutes: currentGameMinutes,
          }).metrics,
        });

        if (revType === 'friend' || revType === 'close_friend' || revType === 'soulmate' || revType === 'romantic_partner') {
          friendClusterIds.push(npc.npcId);
        }
        if (revType === 'rival' || revType === 'enemy') {
          rivalClusterIds.push(npc.npcId);
        }
      }
    } else {
      for (const npc of npcProfiles) {
        if (npc.npcId === centerId) continue;
        const fwd = npcGraph.relationshipsByKey[makeDirectionalKey(centerId, npc.npcId)];
        const rev = npcGraph.relationshipsByKey[makeDirectionalKey(npc.npcId, centerId)];
        if (!fwd && !rev) continue;
        const fwdType = fwd?.primaryType ?? 'acquaintance';
        const revType = rev?.primaryType ?? 'acquaintance';
        directEdges.push({
          peerId: npc.npcId,
          peerName: npc.fullName,
          forwardType: fwdType,
          reverseType: revType,
          forwardMetrics: fwd?.metrics ?? createInitialDirectionalRelationship({
            sourceEntityId: centerId,
            targetEntityId: npc.npcId,
            sourceKind: 'npc',
            targetKind: 'npc',
            gameMinutes: currentGameMinutes,
          }).metrics,
          reverseMetrics: rev?.metrics ?? createInitialDirectionalRelationship({
            sourceEntityId: npc.npcId,
            targetEntityId: centerId,
            sourceKind: 'npc',
            targetKind: 'npc',
            gameMinutes: currentGameMinutes,
          }).metrics,
        });
        if (fwdType === 'friend' || fwdType === 'close_friend' || fwdType === 'ally') {
          friendClusterIds.push(npc.npcId);
        }
        if (fwdType === 'rival' || fwdType === 'enemy') {
          rivalClusterIds.push(npc.npcId);
        }
      }
    }

    // Cầu nối 2 bước (2-hop): A -> B -> C (ví dụ thân với Harry nên tạo thiện cảm gián tiếp với Hermione/Ron, hoặc va chạm nhẹ với Draco)
    const twoHopBridges: SocialGraphQuerySummary['twoHopBridges'] = [];
    const directPeerIds = new Set(directEdges.map((e) => e.peerId));

    for (const edge of directEdges.slice(0, 6)) {
      for (const npc of npcProfiles) {
        if (npc.npcId === centerId || npc.npcId === edge.peerId) continue;
        const viaRec = npcGraph.relationshipsByKey[makeDirectionalKey(edge.peerId, npc.npcId)];
        if (!viaRec) continue;

        const isPositiveViaPeer =
          edge.reverseMetrics.affection >= 30 &&
          (viaRec.primaryType === 'friend' ||
            viaRec.primaryType === 'close_friend' ||
            viaRec.primaryType === 'ally');
        const isRivalViaPeer =
          edge.reverseMetrics.affection >= 35 &&
          (viaRec.primaryType === 'rival' || viaRec.primaryType === 'enemy');

        if (!isPositiveViaPeer && !isRivalViaPeer) continue;

        const bias = isPositiveViaPeer ? 6 : -5;
        const viaName = edge.peerName;
        const targetName = npcNameMap.get(npc.npcId) || npc.fullName;
        twoHopBridges.push({
          viaId: edge.peerId,
          viaName,
          targetId: npc.npcId,
          targetName,
          viaToTargetType: viaRec.primaryType,
          indirectBias: bias,
          explanation: isPositiveViaPeer
            ? `Vì thân thiết với ${viaName}, bạn dễ tạo thiện cảm ban đầu với ${targetName}${directPeerIds.has(npc.npcId) ? ' (đã quen)' : ''}.`
            : `Vì gắn bó với ${viaName}, ${targetName} có thể dè chừng bạn lúc đầu.`,
        });
      }
    }

    return {
      centerEntityId: centerId,
      directEdges,
      twoHopBridges: twoHopBridges.slice(0, 8),
      friendClusterIds,
      rivalClusterIds,
    };
  }

  /**
   * Trả dữ liệu an toàn cho UI Nhật ký Quan hệ — KHÔNG rò rỉ chỉ số nội tâm riêng tư hoặc bí mật chưa mở (§14).
   */
  async getPublicRelationshipJournal(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    character: WizardCharacter;
    npcProfiles: NPCStaticProfile[];
    npcLocationResolver: (npcId: string) => {
      locationId: string;
      locationName: string;
      emotion: import('../types/npc').NPCEmotionType;
    };
    currentGameMinutes: number;
  }): Promise<StorageOperationResult<PublicRelationshipJournalEntry[]>> {
    const storeRes = await this.loadCharacterRelationshipStore(
      input.actorPlayerId,
      input.ownerPlayerId,
      input.character.identity.characterId,
      input.currentGameMinutes
    );
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }

    const store = storeRes.data;
    const npcGraph = await this.ensureNpcSocialGraphLoaded(input.currentGameMinutes);
    const npcMap = new Map(input.npcProfiles.map((n) => [n.npcId, n]));
    const entries: PublicRelationshipJournalEntry[] = [];

    // Bao gồm tất cả NPC hiện có + NPC đã từng có quan hệ nhưng bị gỡ khỏi roster (hiển thị an toàn là archived_npc!)
    const allNpcIds = new Set<string>(input.npcProfiles.map((n) => n.npcId));
    for (const rec of Object.values(store.relationshipsByKey)) {
      const otherId =
        rec.sourceEntityId === input.character.identity.characterId
          ? rec.targetEntityId
          : rec.sourceEntityId;
      allNpcIds.add(otherId);
    }

    for (const npcId of allNpcIds) {
      const profile = npcMap.get(npcId);
      const keyP2N = makeDirectionalKey(input.character.identity.characterId, npcId);
      const keyN2P = makeDirectionalKey(npcId, input.character.identity.characterId);

      const p2n =
        store.relationshipsByKey[keyP2N] ??
        createInitialDirectionalRelationship({
          sourceEntityId: input.character.identity.characterId,
          targetEntityId: npcId,
          sourceKind: 'player',
          targetKind: 'npc',
          gameMinutes: input.currentGameMinutes,
        });
      const n2p =
        store.relationshipsByKey[keyN2P] ??
        createInitialDirectionalRelationship({
          sourceEntityId: npcId,
          targetEntityId: input.character.identity.characterId,
          sourceKind: 'npc',
          targetKind: 'player',
          gameMinutes: input.currentGameMinutes,
        });

      const isNpcArchived = !profile;
      const locInfo = input.npcLocationResolver(npcId);
      const met = p2n.interactionCount > 0 || n2p.interactionCount > 0;

      const npcPeerLinks: PublicRelationshipJournalEntry['npcPeerLinks'] = [];
      for (const peer of input.npcProfiles) {
        if (peer.npcId === npcId) continue;
        const edge = npcGraph.relationshipsByKey[makeDirectionalKey(npcId, peer.npcId)];
        if (edge) {
          npcPeerLinks.push({
            peerId: peer.npcId,
            peerName: peer.fullName,
            relationType: edge.primaryType,
          });
        }
      }

      const promisesWithNpc = store.promises.filter((p) => p.promiseeId === npcId);
      const secretsWithNpc = store.secrets.filter((s) => s.ownerId === npcId);
      const recentEvents = store.events
        .filter((e) => e.actorId === npcId || e.targetId === npcId)
        .slice(-8)
        .reverse();

      entries.push({
        npcId,
        fullName: profile?.fullName || `Nhân vật không còn hoạt động (${npcId})`,
        nickname: profile?.nickname || npcId,
        age: profile?.age ?? 18,
        gender: profile?.gender ?? 'Chưa rõ',
        group: profile?.group ?? 'townsfolk',
        loreOrigin: profile?.loreOrigin ?? 'original_wl',
        houseOrAffiliation: profile?.houseOrAffiliation ?? 'Không rõ',
        roleTitle: profile?.roleTitle ?? 'Cư dân lưu trữ',
        appearance: profile?.appearance ?? {
          hairStyle: 'short_layered',
          hairColor: 'obsidian',
          eyeColor: 'deep_espresso',
          skinTone: 'warm_ivory',
          faceShape: 'oval',
          heightCategory: 'average',
          bodyBuild: 'balanced',
          distinguishingMark: 'none',
          outfitStyle: 'wanderer_cloak',
          overallVibe: 'scholar_mystic',
          customDescription: '',
          portraitConfig: { mode: 'procedural_svg', customPortraitUrl: null },
        },
        currentLocationId: locInfo.locationId,
        currentLocationName: locInfo.locationName,
        currentEmotion: locInfo.emotion,
        met,
        isNpcArchived,
        playerToNpc: p2n,
        // Chỉ trả thái độ cảm nhận được, KHÔNG trả raw n2p.metrics hay bí mật ẩn
        perceivedNpcAttitudeLabel: buildPerceivedAttitudeLabel(n2p),
        perceivedNpcType: n2p.primaryType,
        perceivedNpcTags: n2p.secondaryTags,
        perceivedRomanceStage: n2p.romanceStage,
        perceivedStatus: isNpcArchived ? 'archived_npc' : n2p.status,
        hasPendingNpcConfession: Boolean(n2p.pendingConfessionFromEntityId === npcId),
        proactiveOutreachNote: n2p.proactiveOutreachNote,
        romanceEligibility: profile
          ? evaluateRomanceEligibility(input.character.identity.startingAge, profile)
          : { eligible: false, fianceAllowed: false, reason: 'Nhân vật không còn hoạt động.' },
        sharedMemories: p2n.memories.slice(-10).reverse(),
        promisesWithNpc,
        secretsWithNpc,
        recentEvents,
        npcPeerLinks: npcPeerLinks.slice(0, 6),
        rumorsKnownByNpcCount: (store.rumorsHeardByNpc[npcId] ?? []).length,
      });
    }

    // Ưu tiên NPC đã gặp lên đầu
    entries.sort((a, b) => {
      if (a.met !== b.met) return a.met ? -1 : 1;
      return b.playerToNpc.lastInteractionGameMinutes - a.playerToNpc.lastInteractionGameMinutes;
    });

    return { ok: true, data: entries };
  }

  /**
   * Áp dụng tác động trực tiếp từ Sự kiện/Nhiệm vụ cốt truyện lên quan hệ NPC <-> Người chơi (có khóa đồng thời).
   */
  async applyStoryConsequenceToPair(input: {
    actorPlayerId: string;
    ownerPlayerId: string;
    character: WizardCharacter;
    npc: NPCStaticProfile;
    deltas: Partial<RelationshipMetrics>;
    memorySummary: string;
    eventId: string;
    locationId: string;
    gameMinutes: number;
    verification: 'direct_witness' | 'told' | 'inferred';
    emotionAtTime?: import('../types/npc').NPCEmotionType;
  }): Promise<StorageOperationResult<{ npcToPlayer: DirectionalRelationshipRecord }>> {
    return this.runWithRelationshipLock(`char:${input.character.identity.characterId}`, async () => {
      const storeRes = await this.loadCharacterRelationshipStore(
        input.actorPlayerId,
        input.ownerPlayerId,
        input.character.identity.characterId,
        input.gameMinutes
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }

      const store = storeRes.data;
      const { playerToNpc, npcToPlayer, keyP2N, keyN2P } = this.getOrCreatePair(
        store,
        input.character.identity.characterId,
        input.npc.npcId,
        input.gameMinutes
      );

      const eligibility = evaluateRomanceEligibility(input.character.identity.startingAge, input.npc);
      const nextN2P = appendRelationshipMemory(
        applyDeltasToRecord(npcToPlayer, input.deltas, {
          sourceAction: `story_${input.eventId}`,
          reason: input.memorySummary,
          gameMinutes: input.gameMinutes,
          targetGroup: input.npc.group,
          fianceAllowed: eligibility.fianceAllowed,
        }),
        {
          eventType: `story_${input.eventId}`,
          summary: input.memorySummary,
          actorId: input.character.identity.characterId,
          targetId: input.npc.npcId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          importance: 'important',
          emotionAtTime: input.emotionAtTime ?? 'Bình tĩnh',
          metricImpacts: input.deltas,
          verification: input.verification,
        }
      );

      // Chỉ cập nhật mức độ quen thuộc phía người chơi nếu tiếp xúc trực tiếp
      const p2nDeltas: Partial<RelationshipMetrics> =
        input.verification === 'direct_witness'
          ? {
              familiarity: Math.max(2, Math.abs(input.deltas.familiarity ?? 4)),
              affection: Math.round((input.deltas.affection ?? 0) * 0.35),
              trust: Math.round((input.deltas.trust ?? 0) * 0.35),
            }
          : {};
      const nextP2N = appendRelationshipMemory(
        applyDeltasToRecord(playerToNpc, p2nDeltas, {
          sourceAction: `story_${input.eventId}`,
          reason: input.memorySummary,
          gameMinutes: input.gameMinutes,
          targetGroup: input.npc.group,
          fianceAllowed: eligibility.fianceAllowed,
        }),
        {
          eventType: `story_${input.eventId}`,
          summary: input.memorySummary,
          actorId: input.character.identity.characterId,
          targetId: input.npc.npcId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          importance: 'important',
          emotionAtTime: input.emotionAtTime ?? 'Bình tĩnh',
          metricImpacts: p2nDeltas,
          verification: input.verification,
        }
      );

      store.relationshipsByKey[keyN2P] = nextN2P;
      store.relationshipsByKey[keyP2N] = nextP2N;
      await this.saveCharacterRelationshipStore(store);

      return { ok: true, data: { npcToPlayer: nextN2P } };
    });
  }
}
