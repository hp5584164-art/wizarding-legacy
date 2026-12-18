import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { StorageOperationResult } from '../types/worldEngine';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { WizardCharacter } from '../types/character';
import type {
  NPCActivityState,
  NPCDialogueRequest,
  NPCDialogueResult,
  NPCDynamicState,
  NPCEmotionType,
  NPCEventHook,
  NPCMemoryContainer,
  NPCPerformanceTier,
  NPCPlayerDiscoveryRecord,
  NPCStaticProfile,
  PersistedNPCRosterStore,
  PersistedNPCStatesStore,
  PlayerNPCDiscoveryStore,
  PublicNPCView,
} from '../types/npc';
import {
  NPC_SCHEMA_VERSION,
} from '../types/npc';
import { getConnectionsForLocation, getLocationById } from '../world/worldCatalog';
import type { WorldManager } from '../world/worldManager';
import { computeWorldTimeAt } from '../world/worldTimeWeather';
import { INITIAL_CURATED_NPCS } from './npcCatalog';
import {
  createInitialDynamicState,
  runNpcToNpcInteraction,
  stepNpcDecisionAndMovement,
} from './npcDecisionEngine';
import type { NPCDialogueEngine } from './npcDialogue';
import {
  generateSeededNPC,
  type NPCGenerationOptions,
  validateNPCProfileConsistency,
} from './npcGenerator';
import {
  addEpisodicMemory,
  appendInteractionHistory,
  applyEmotionStimulus,
  createInitialMemoryContainer,
  evolvePersonalitySlowly,
  updateSocialMemoryOnInteraction,
} from './npcMemory';

const NPC_ROSTER_KEY = 'wizarding_legacy_npc_roster_v1';
const NPC_STATES_KEY = 'wizarding_legacy_npc_states_v1';
const MAX_STORED_NPCS_SOFT_CAP = 32;
const MAX_OFFLINE_SIM_MILESTONES = 6;

function getNpcMemoryStorageKey(npcId: string): string {
  return `wizarding_legacy_npc_memory_v1:${npcId}`;
}

function getDiscoveryDomainKey(characterId: string): string {
  return `player_npc_discovery_v1:${characterId}`;
}

function defaultDiscoveryRecord(
  npcId: string,
  characterId: string
): NPCPlayerDiscoveryRecord {
  return {
    npcId,
    met: false,
    firstMetAt: null,
    lastInteractedAt: null,
    discoveredPersonalFacts: [],
    discoveredLikes: false,
    discoveredPersonalityTraits: false,
    discoveredBackground: false,
    discoveredSecret: false,
    relationshipHook: {
      relationshipId: `rel_${characterId}_${npcId}`,
      entityAId: characterId,
      entityBId: npcId,
      friendshipLevel: 0,
      trust: 0,
      familiarity: 0,
      affection: 0,
      rivalry: 0,
      history: [],
    },
  };
}

export class NPCManager {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly worldManager: WorldManager;
  private readonly dialogueEngine: NPCDialogueEngine;
  private readonly relationshipManager: RelationshipManager | null;

  private rosterCache: PersistedNPCRosterStore | null = null;
  private statesCache: PersistedNPCStatesStore | null = null;
  private readonly memoryCache = new Map<string, NPCMemoryContainer>();
  private recoveryNotice: string | null = null;

  constructor(
    dataManager: DataManager,
    storageAdapter: StorageAdapter,
    worldManager: WorldManager,
    dialogueEngine: NPCDialogueEngine,
    relationshipManager?: RelationshipManager
  ) {
    this.dataManager = dataManager;
    this.storageAdapter = storageAdapter;
    this.worldManager = worldManager;
    this.dialogueEngine = dialogueEngine;
    this.relationshipManager = relationshipManager ?? null;
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  private async ensureRosterLoaded(): Promise<PersistedNPCRosterStore> {
    if (this.rosterCache) {
      return this.rosterCache;
    }

    const res = await this.storageAdapter.getItem(NPC_ROSTER_KEY);
    let parsedStore: PersistedNPCRosterStore | null = null;

    if (res.ok && res.data) {
      try {
        const raw = JSON.parse(res.data) as Partial<PersistedNPCRosterStore>;
        if (raw && Array.isArray(raw.npcs)) {
          const validNpcs: NPCStaticProfile[] = [];
          const seenIds = new Set<string>();
          for (const item of raw.npcs) {
            if (item && item.npcId && !seenIds.has(item.npcId)) {
              seenIds.add(item.npcId);
              validNpcs.push(item);
            }
          }
          parsedStore = {
            schemaVersion: raw.schemaVersion ?? NPC_SCHEMA_VERSION,
            npcs: validNpcs,
            updatedAt: raw.updatedAt ?? new Date().toISOString(),
          };
        } else {
          this.recoveryNotice = 'Dữ liệu danh sách NPC cũ bị lỗi cấu trúc; đã khôi phục lại an toàn.';
        }
      } catch {
        this.recoveryNotice = 'Không đọc được tệp danh sách NPC cũ; đã tự động khôi phục dữ liệu gốc.';
      }
    }

    if (!parsedStore) {
      parsedStore = {
        schemaVersion: NPC_SCHEMA_VERSION,
        npcs: INITIAL_CURATED_NPCS.map((n) => JSON.parse(JSON.stringify(n)) as NPCStaticProfile),
        updatedAt: new Date().toISOString(),
      };
    } else {
      // Bảo đảm luôn bổ sung các NPC chủ chốt nếu thiếu sau nâng cấp schema (không ghi đè NPC đã tồn tại)
      const existingIds = new Set(parsedStore.npcs.map((n) => n.npcId));
      let addedMissing = false;
      for (const starter of INITIAL_CURATED_NPCS) {
        if (!existingIds.has(starter.npcId)) {
          parsedStore.npcs.push(JSON.parse(JSON.stringify(starter)) as NPCStaticProfile);
          addedMissing = true;
        }
      }
      if (addedMissing) {
        parsedStore.updatedAt = new Date().toISOString();
      }
    }

    this.rosterCache = parsedStore;
    await this.saveRoster();
    return parsedStore;
  }

  private async saveRoster(): Promise<void> {
    if (!this.rosterCache) return;
    this.rosterCache.updatedAt = new Date().toISOString();
    await this.storageAdapter.setItem(NPC_ROSTER_KEY, JSON.stringify(this.rosterCache));
  }

  private async ensureStatesLoaded(nowMs: number = Date.now()): Promise<PersistedNPCStatesStore> {
    const roster = await this.ensureRosterLoaded();
    const worldTime = await this.worldManager.getWorldTime(nowMs);

    if (this.statesCache) {
      let dirty = false;
      for (const npc of roster.npcs) {
        if (!this.statesCache.statesByNpcId[npc.npcId]) {
          this.statesCache.statesByNpcId[npc.npcId] = createInitialDynamicState(npc, worldTime);
          dirty = true;
        }
      }
      if (dirty) await this.saveStates();
      return this.statesCache;
    }

    const res = await this.storageAdapter.getItem(NPC_STATES_KEY);
    let loaded: PersistedNPCStatesStore | null = null;
    if (res.ok && res.data) {
      try {
        const raw = JSON.parse(res.data) as Partial<PersistedNPCStatesStore>;
        if (raw && raw.statesByNpcId && typeof raw.statesByNpcId === 'object') {
          loaded = {
            schemaVersion: raw.schemaVersion ?? NPC_SCHEMA_VERSION,
            statesByNpcId: raw.statesByNpcId,
            lastWorldSimGameMinutes:
              typeof raw.lastWorldSimGameMinutes === 'number'
                ? raw.lastWorldSimGameMinutes
                : worldTime.totalGameMinutes,
            eventHooks: Array.isArray(raw.eventHooks) ? raw.eventHooks : [],
            updatedAt: raw.updatedAt ?? new Date().toISOString(),
          };
        } else {
          this.recoveryNotice = 'Dữ liệu trạng thái NPC bị sai định dạng; đã khôi phục đồng bộ theo đồng hồ thế giới.';
        }
      } catch {
        this.recoveryNotice = 'Không đọc được trạng thái NPC cũ; hệ thống đã khôi phục trạng thái an toàn.';
      }
    }

    if (!loaded) {
      loaded = {
        schemaVersion: NPC_SCHEMA_VERSION,
        statesByNpcId: {},
        lastWorldSimGameMinutes: worldTime.totalGameMinutes,
        eventHooks: [],
        updatedAt: new Date().toISOString(),
      };
    }

    let needsSave = false;
    for (const npc of roster.npcs) {
      const existingState = loaded.statesByNpcId[npc.npcId];
      if (!existingState || !getLocationById(existingState.currentLocationId)) {
        loaded.statesByNpcId[npc.npcId] = createInitialDynamicState(npc, worldTime);
        needsSave = true;
      }
    }

    this.statesCache = loaded;
    if (needsSave) {
      await this.saveStates();
    }
    return loaded;
  }

  private async saveStates(): Promise<void> {
    if (!this.statesCache) return;
    this.statesCache.updatedAt = new Date().toISOString();
    await this.storageAdapter.setItem(NPC_STATES_KEY, JSON.stringify(this.statesCache));
  }

  /**
   * Lazy-load trí nhớ của từng NPC riêng biệt (tối ưu RAM 2GB).
   */
  async loadNpcMemory(npcId: string, nowMs: number = Date.now()): Promise<NPCMemoryContainer> {
    const cached = this.memoryCache.get(npcId);
    if (cached) {
      return cached;
    }

    const roster = await this.ensureRosterLoaded();
    const profile = roster.npcs.find((n) => n.npcId === npcId);
    const worldTime = await this.worldManager.getWorldTime(nowMs);

    const res = await this.storageAdapter.getItem(getNpcMemoryStorageKey(npcId));
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<NPCMemoryContainer>;
        if (parsed && Array.isArray(parsed.episodic) && Array.isArray(parsed.semantic)) {
          const container: NPCMemoryContainer = {
            schemaVersion: parsed.schemaVersion ?? NPC_SCHEMA_VERSION,
            npcId,
            episodic: parsed.episodic,
            semantic: parsed.semantic,
            socialByEntityId: parsed.socialByEntityId ?? {},
            recentInteractions: Array.isArray(parsed.recentInteractions)
              ? parsed.recentInteractions
              : [],
            archivedSummaryCount: parsed.archivedSummaryCount ?? 0,
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          this.memoryCache.set(npcId, container);
          return container;
        }
      } catch {
        this.recoveryNotice = `Trí nhớ của NPC ${profile?.fullName || npcId} bị hỏng định dạng và đã được khôi phục an toàn.`;
      }
    }

    const fallbackProfile = profile ?? roster.npcs[0];
    const fresh = createInitialMemoryContainer(fallbackProfile, worldTime.totalGameMinutes);
    this.memoryCache.set(npcId, fresh);
    await this.saveNpcMemory(fresh);
    return fresh;
  }

  async saveNpcMemory(container: NPCMemoryContainer): Promise<void> {
    container.updatedAt = new Date().toISOString();
    this.memoryCache.set(container.npcId, container);
    // Giới hạn cache RAM tối đa 16 bộ nhớ NPC cùng lúc cho thiết bị yếu
    if (this.memoryCache.size > 16) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey && oldestKey !== container.npcId) {
        this.memoryCache.delete(oldestKey);
      }
    }
    await this.storageAdapter.setItem(
      getNpcMemoryStorageKey(container.npcId),
      JSON.stringify(container)
    );
  }

  async loadPlayerDiscoveryStore(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string
  ): Promise<StorageOperationResult<PlayerNPCDiscoveryStore>> {
    if (actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập dữ liệu khám phá NPC của người chơi khác.',
      };
    }

    const res = await this.dataManager.loadScopedData<PlayerNPCDiscoveryStore>(
      actorPlayerId,
      targetOwnerId,
      getDiscoveryDomainKey(characterId)
    );

    if (res.ok && res.data && res.data.recordsByNpcId) {
      return { ok: true, data: res.data };
    }

    const fresh: PlayerNPCDiscoveryStore = {
      schemaVersion: NPC_SCHEMA_VERSION,
      characterId,
      ownerPlayerId: targetOwnerId,
      recordsByNpcId: {},
      updatedAt: new Date().toISOString(),
    };
    await this.dataManager.saveScopedData(
      actorPlayerId,
      targetOwnerId,
      getDiscoveryDomainKey(characterId),
      fresh
    );
    return { ok: true, data: fresh };
  }

  private async savePlayerDiscoveryStore(store: PlayerNPCDiscoveryStore): Promise<void> {
    store.updatedAt = new Date().toISOString();
    await this.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      getDiscoveryDomainKey(store.characterId),
      store
    );
  }

  /**
   * Phân cấp hiệu năng NPC theo khoảng cách với vị trí hiện tại của người chơi.
   */
  private computePerformanceTiers(
    roster: NPCStaticProfile[],
    states: PersistedNPCStatesStore,
    playerLocationId: string | null
  ): void {
    const neighborIds = new Set<string>();
    if (playerLocationId) {
      for (const edge of getConnectionsForLocation(playerLocationId)) {
        neighborIds.add(edge.fromId === playerLocationId ? edge.toId : edge.fromId);
      }
    }

    for (const npc of roster) {
      const st = states.statesByNpcId[npc.npcId];
      if (!st) continue;
      if (playerLocationId && st.currentLocationId === playerLocationId) {
        st.performanceTier = 'active';
      } else if (playerLocationId && neighborIds.has(st.currentLocationId)) {
        st.performanceTier = 'nearby';
      } else if (npc.loreOrigin !== 'generated_wl') {
        st.performanceTier = 'background';
      } else {
        st.performanceTier = 'dormant';
      }
    }
  }

  /**
   * Mô phỏng theo mốc thời gian khi người chơi quay lại sau khoảng thời gian dài (Offline Simulation)
   * hoặc đồng bộ thế giới NPC theo đồng hồ thống nhất Prompt 05 (0 lượt gọi AI).
   */
  async simulateWorldTick(options?: {
    playerLocationId?: string | null;
    nowMs?: number;
    maxBatchSize?: number;
  }): Promise<{
    simulatedNpcs: number;
    elapsedGameMinutes: number;
    npcInteractionsTriggered: number;
  }> {
    const nowMs = options?.nowMs ?? Date.now();
    const roster = await this.ensureRosterLoaded();
    const states = await this.ensureStatesLoaded(nowMs);
    const runtime = await this.worldManager.ensureRuntimeLoaded(nowMs);
    const currentWorldTime = await this.worldManager.getWorldTime(nowMs);

    const elapsedGameMinutes = Math.max(
      0,
      currentWorldTime.totalGameMinutes - states.lastWorldSimGameMinutes
    );

    this.computePerformanceTiers(roster.npcs, states, options?.playerLocationId ?? null);

    // Xác định số mốc mô phỏng khi trôi qua nhiều giờ (tránh vòng lặp nặng trên Android 2GB)
    const milestones: number[] = [];
    if (elapsedGameMinutes <= 30) {
      milestones.push(currentWorldTime.totalGameMinutes);
    } else {
      const stepCount = Math.min(
        MAX_OFFLINE_SIM_MILESTONES,
        Math.max(2, Math.ceil(elapsedGameMinutes / 120))
      );
      const stepSize = elapsedGameMinutes / stepCount;
      for (let i = 1; i <= stepCount; i++) {
        milestones.push(
          Math.round(states.lastWorldSimGameMinutes + stepSize * i)
        );
      }
    }

    const batchLimit = options?.maxBatchSize ?? roster.npcs.length;
    // Ưu tiên active -> nearby -> background -> dormant
    const tierOrder: Record<NPCPerformanceTier, number> = {
      active: 0,
      nearby: 1,
      background: 2,
      dormant: 3,
    };
    const orderedNpcs = roster.npcs
      .slice()
      .sort(
        (a, b) =>
          tierOrder[states.statesByNpcId[a.npcId]?.performanceTier ?? 'background'] -
          tierOrder[states.statesByNpcId[b.npcId]?.performanceTier ?? 'background']
      )
      .slice(0, batchLimit);

    let simulatedNpcs = 0;
    for (const targetMinutes of milestones) {
      const syntheticClock = {
        ...runtime.clock,
        anchorGameMinutes: targetMinutes,
        anchorRealMs: nowMs,
        paused: true,
      };
      const stepTime = computeWorldTimeAt(syntheticClock, nowMs);

      for (const npc of orderedNpcs) {
        const curState = states.statesByNpcId[npc.npcId];
        if (!curState) continue;
        const { nextState, eventHook } = stepNpcDecisionAndMovement(
          npc,
          curState,
          stepTime,
          runtime.weatherOverridesByRegion
        );
        states.statesByNpcId[npc.npcId] = nextState;
        if (eventHook) {
          states.eventHooks.push(eventHook);
          if (states.eventHooks.length > 24) {
            states.eventHooks = states.eventHooks.slice(-24);
          }
        }
        simulatedNpcs += 1;
      }
    }

    // Mô phỏng tối đa 2 cặp tương tác NPC-với-NPC cho các NPC đang cùng chỗ & rảnh (tránh tốn CPU)
    let npcInteractionsTriggered = 0;
    const byLocation = new Map<string, NPCStaticProfile[]>();
    for (const npc of orderedNpcs) {
      const st = states.statesByNpcId[npc.npcId];
      if (!st || !st.isInterruptible || st.currentActivity === 'walking') continue;
      const list = byLocation.get(st.currentLocationId) ?? [];
      list.push(npc);
      byLocation.set(st.currentLocationId, list);
    }

    for (const [, group] of byLocation.entries()) {
      if (npcInteractionsTriggered >= 2) break;
      if (group.length < 2) continue;
      const npcA = group[0];
      const npcB = group[1];
      const stA = states.statesByNpcId[npcA.npcId];
      const stB = states.statesByNpcId[npcB.npcId];
      const lastA = stA.lastDecisionTrace?.decidedAtGameMinutes ?? 0;
      void lastA;
      const memA = await this.loadNpcMemory(npcA.npcId, nowMs);
      const memB = await this.loadNpcMemory(npcB.npcId, nowMs);

      const recentPair = memA.recentInteractions.find(
        (i) =>
          ((i.actorAId === npcA.npcId && i.actorBId === npcB.npcId) ||
            (i.actorAId === npcB.npcId && i.actorBId === npcA.npcId)) &&
          currentWorldTime.totalGameMinutes - i.gameMinutes < 180
      );
      if (recentPair) continue;

      const created = runNpcToNpcInteraction(npcA, stA, memA, npcB, stB, memB, currentWorldTime);
      if (created) {
        await this.saveNpcMemory(memA);
        await this.saveNpcMemory(memB);
        if (this.relationshipManager) {
          await this.relationshipManager.recordNpcToNpcInteraction({
            npcA,
            npcB,
            kind: created.kind,
            summary: created.summary,
            locationId: created.locationId,
            gameMinutes: created.gameMinutes,
            highConflict: created.kind === 'debate',
          });
        }
        npcInteractionsTriggered += 1;
      }
    }

    states.lastWorldSimGameMinutes = currentWorldTime.totalGameMinutes;
    await this.saveStates();

    // Đồng bộ sự hiện diện NPC vào WorldManager adapter (giữ nguyên NPCAnchorSlot để không vỡ Prompt 05)
    for (const npc of orderedNpcs) {
      const st = states.statesByNpcId[npc.npcId];
      const loc = st ? getLocationById(st.currentLocationId) : null;
      if (st && loc) {
        await this.worldManager.multiplayerAdapter.broadcastPlayerMove({
          entityId: npc.npcId,
          kind: 'npc',
          displayName: npc.fullName,
          locationId: loc.locationId,
          regionId: loc.regionId,
          activityNote: `${st.activityDetail} (${st.emotion.currentEmotion})`,
          updatedAt: new Date(nowMs).toISOString(),
        });
      }
    }

    return {
      simulatedNpcs,
      elapsedGameMinutes,
      npcInteractionsTriggered,
    };
  }

  /**
   * Tạo thêm NPC mới từ Seed và lưu bền vững (tôn trọng trần bộ nhớ cho Android 2GB).
   */
  async createSeededNPC(
    options: NPCGenerationOptions = {}
  ): Promise<StorageOperationResult<NPCStaticProfile>> {
    const roster = await this.ensureRosterLoaded();
    if (roster.npcs.length >= MAX_STORED_NPCS_SOFT_CAP) {
      return {
        ok: false,
        error: `Đã đạt giới hạn tối đa ${MAX_STORED_NPCS_SOFT_CAP} NPC đang hoạt động để bảo vệ RAM 2GB trên thiết bị di động.`,
      };
    }

    const existingIds = new Set(roster.npcs.map((n) => n.npcId));
    const created = generateSeededNPC({ ...options, existingIds });
    const check = validateNPCProfileConsistency(created);
    if (!check.valid) {
      return { ok: false, error: check.errors.join(' ') };
    }

    roster.npcs.push(created);
    await this.saveRoster();

    const states = await this.ensureStatesLoaded();
    const worldTime = await this.worldManager.getWorldTime();
    states.statesByNpcId[created.npcId] = createInitialDynamicState(created, worldTime);
    await this.saveStates();

    const mem = createInitialMemoryContainer(created, worldTime.totalGameMinutes);
    await this.saveNpcMemory(mem);

    return { ok: true, data: created };
  }

  async listStaticProfiles(): Promise<NPCStaticProfile[]> {
    const roster = await this.ensureRosterLoaded();
    return roster.npcs;
  }

  async getDynamicState(npcId: string): Promise<NPCDynamicState | null> {
    const states = await this.ensureStatesLoaded();
    return states.statesByNpcId[npcId] ?? null;
  }

  async getPublicNPCViewsForCharacter(
    actorPlayerId: string,
    ownerPlayerId: string,
    characterId: string,
    playerLocationId: string | null = null
  ): Promise<StorageOperationResult<PublicNPCView[]>> {
    const discRes = await this.loadPlayerDiscoveryStore(actorPlayerId, ownerPlayerId, characterId);
    if (!discRes.ok || !discRes.data) {
      return { ok: false, error: discRes.error };
    }

    const roster = await this.ensureRosterLoaded();
    const states = await this.ensureStatesLoaded();
    this.computePerformanceTiers(roster.npcs, states, playerLocationId);

    const views: PublicNPCView[] = [];
    for (const npc of roster.npcs) {
      const st = states.statesByNpcId[npc.npcId];
      if (!st) continue;
      const loc = getLocationById(st.currentLocationId);
      const discovery =
        discRes.data.recordsByNpcId[npc.npcId] ?? defaultDiscoveryRecord(npc.npcId, characterId);

      // Chỉ đọc recentInteractions từ memory nếu đã cached để đảm bảo hiệu năng
      const cachedMem = this.memoryCache.get(npc.npcId);

      views.push({
        npcId: npc.npcId,
        fullName: npc.fullName,
        nickname: npc.nickname,
        gender: npc.gender,
        age: npc.age,
        group: npc.group,
        loreOrigin: npc.loreOrigin,
        houseOrAffiliation: npc.houseOrAffiliation,
        roleTitle: npc.roleTitle,
        appearance: npc.appearance,
        visualAssets: npc.visualAssets,
        publicBio: npc.publicBio,
        currentLocationId: st.currentLocationId,
        currentLocationName: loc?.name || st.currentLocationId,
        currentActivity: st.currentActivity,
        activityDetail: st.activityDetail,
        isInterruptible: st.isInterruptible,
        currentEmotion: st.emotion.currentEmotion,
        moodLabel: st.emotion.moodLabel,
        performanceTier: st.performanceTier,
        discovery,
        // Kiểm soát phân tầng quyền riêng tư: CHỈ hiển thị thông tin đã khám phá!
        visibleLikes: discovery.discoveredLikes ? npc.likes : null,
        visibleTraits: discovery.discoveredPersonalityTraits
          ? npc.personality.dominantTraits
          : null,
        visibleBackground: discovery.discoveredBackground ? npc.familyBackground : null,
        visibleSecret: discovery.discoveredSecret ? npc.secretText : null,
        scheduleSummary: npc.defaultSchedules.map((s) => ({
          timeRange: `${String(s.startHour).padStart(2, '0')}:00–${String(s.endHour).padStart(2, '0')}:00`,
          dayType: s.dayType,
          activity: s.activity,
          locationName: getLocationById(s.targetLocationId)?.name || s.targetLocationId,
          description: s.description,
        })),
        visibleGoals: st.goals.map((g) => ({
          title: g.title,
          horizon: g.horizon,
          status: g.status,
          progress: g.progress,
        })),
        recentPublicInteractions: cachedMem ? cachedMem.recentInteractions.slice(-5) : [],
      });
    }

    return { ok: true, data: views };
  }

  /**
   * Hội thoại & tương tác giữa Nhân vật Người chơi và NPC.
   * Ghi nhận ký ức Episodic, Social, cập nhật cảm xúc, khám phá dần tính cách & Hook Prompt 07.
   */
  async interactWithNPC(request: NPCDialogueRequest): Promise<NPCDialogueResult> {
    const roster = await this.ensureRosterLoaded();
    const profile = roster.npcs.find((n) => n.npcId === request.npcId);
    const states = await this.ensureStatesLoaded();
    const state = states.statesByNpcId[request.npcId];

    if (!profile || !state) {
      return {
        ok: false,
        npcId: request.npcId,
        replyText: 'Không tìm thấy nhân vật NPC này trong thế giới.',
        usedAI: false,
        recalledMemories: [],
        newlyDiscoveredFacts: [],
        emotionAfter: 'Bình tĩnh',
        activityNote: '',
      };
    }

    const discRes = await this.loadPlayerDiscoveryStore(
      request.playerId,
      request.playerId,
      request.characterId
    );
    const discStore = discRes.data!;
    const discovery =
      discStore.recordsByNpcId[profile.npcId] ??
      defaultDiscoveryRecord(profile.npcId, request.characterId);

    const memory = await this.loadNpcMemory(profile.npcId);
    const worldTime = await this.worldManager.getWorldTime();
    const env = await this.worldManager.getLocationEnvironment(state.currentLocationId);
    const locName = getLocationById(state.currentLocationId)?.name || state.currentLocationId;
    const relationshipContext = this.relationshipManager
      ? await this.relationshipManager.buildDialogueContext({
          actorPlayerId: request.playerId,
          ownerPlayerId: request.playerId,
          characterId: request.characterId,
          npcId: profile.npcId,
          currentGameMinutes: worldTime.totalGameMinutes,
        })
      : null;

    const draft = await this.dialogueEngine.generateReply({
      profile,
      state,
      memory,
      discovery,
      request,
      locationName: locName,
      worldTime,
      env,
      relationshipContext,
    });

    const newlyDiscoveredFacts: string[] = [];
    const nowIso = new Date().toISOString();

    if (state.isInterruptible) {
      // Cập nhật khám phá của người chơi đối với NPC (mở dần theo số lần trò chuyện & thiện cảm)
      if (!discovery.met) {
        discovery.met = true;
        discovery.firstMetAt = nowIso;
      }
      discovery.lastInteractedAt = nowIso;

      const isHelp = request.action === 'offer_help';
      const trustDelta = isHelp ? 8 : 3;
      const famDelta = isHelp ? 10 : 6;

      discovery.relationshipHook.familiarity = Math.min(
        100,
        discovery.relationshipHook.familiarity + famDelta
      );
      discovery.relationshipHook.trust = Math.min(
        100,
        discovery.relationshipHook.trust + trustDelta
      );
      discovery.relationshipHook.friendshipLevel = Math.min(
        100,
        Math.floor(
          (discovery.relationshipHook.familiarity + discovery.relationshipHook.trust) / 2
        )
      );
      discovery.relationshipHook.history.push({
        timestamp: nowIso,
        gameMinutes: worldTime.totalGameMinutes,
        summary: `${request.characterName} trò chuyện (${request.action}) tại ${locName}`,
        trustDelta,
        familiarityDelta: famDelta,
      });
      if (discovery.relationshipHook.history.length > 20) {
        discovery.relationshipHook.history = discovery.relationshipHook.history.slice(-20);
      }

      if (
        discovery.relationshipHook.familiarity >= 6 &&
        !discovery.discoveredPersonalityTraits
      ) {
        discovery.discoveredPersonalityTraits = true;
        newlyDiscoveredFacts.push(
          `Nhận ra nét tính cách nổi bật: ${profile.personality.dominantTraits.join(', ')}.`
        );
      }

      if (discovery.relationshipHook.familiarity >= 12 && !discovery.discoveredLikes) {
        discovery.discoveredLikes = true;
        newlyDiscoveredFacts.push(`Biết sở thích của ${profile.nickname}: ${profile.likes[0]}.`);
      }

      if (discovery.relationshipHook.trust >= 16 && !discovery.discoveredBackground) {
        discovery.discoveredBackground = true;
        newlyDiscoveredFacts.push(`Hiểu thêm về gia cảnh của ${profile.nickname}.`);
      }

      for (const fact of profile.discoveredFacts) {
        if (!discovery.discoveredPersonalFacts.includes(fact)) {
          discovery.discoveredPersonalFacts.push(fact);
          newlyDiscoveredFacts.push(fact);
          break;
        }
      }

      // Chỉ mở bí mật khi mức tin cậy rất cao (>= 45)
      if (discovery.relationshipHook.trust >= 45 && !discovery.discoveredSecret) {
        discovery.discoveredSecret = true;
        newlyDiscoveredFacts.push(`Bí mật hé lộ: ${profile.secretText}`);
      }

      discStore.recordsByNpcId[profile.npcId] = discovery;
      await this.savePlayerDiscoveryStore(discStore);

      // Cập nhật cảm xúc & trí nhớ cho NPC
      const nextEmotion = isHelp
        ? 'Hào hứng'
        : request.action === 'ask_lore'
          ? 'Tò mò'
          : 'Vui vẻ';
      state.emotion = applyEmotionStimulus(
        state.emotion,
        profile,
        nextEmotion,
        isHelp ? 65 : 48,
        isHelp ? 16 : 8,
        `Trò chuyện với ${request.characterName} tại ${locName}`,
        worldTime.totalGameMinutes
      );

      addEpisodicMemory(memory, {
        tier: isHelp ? 'important' : 'normal',
        subjectIds: [request.characterId],
        locationId: state.currentLocationId,
        summary: `${request.characterName} đã ${isHelp ? 'ngỏ ý giúp đỡ' : 'trò chuyện'} với ${profile.nickname} tại ${locName}${request.playerMessage ? `: "${request.playerMessage.slice(0, 60)}"` : ''}.`,
        emotionAtTime: state.emotion.currentEmotion,
        emotionalImpact: isHelp ? 18 : 8,
        gameMinutes: worldTime.totalGameMinutes,
      });

      updateSocialMemoryOnInteraction(memory, {
        entityId: request.characterId,
        displayName: request.characterName,
        entityKind: 'player',
        locationId: state.currentLocationId,
        gameMinutes: worldTime.totalGameMinutes,
        helpedDelta: isHelp ? 1 : 0,
        trustDelta,
        familiarityDelta: famDelta,
      });

      appendInteractionHistory(memory, {
        actorAId: request.characterId,
        actorAName: request.characterName,
        actorBId: profile.npcId,
        actorBName: profile.fullName,
        locationId: state.currentLocationId,
        kind: 'player_talk',
        summary: `${request.characterName} trò chuyện cùng ${profile.nickname} tại ${locName}.`,
        emotionDelta: state.emotion.currentEmotion,
        gameMinutes: worldTime.totalGameMinutes,
      });

      // Nếu được giúp đỡ nhiều lần -> tiến hóa nhẹ chỉ số empathy/sociability
      if (isHelp) {
        const social = memory.socialByEntityId[request.characterId];
        if (social && social.helpedCount > 0 && social.helpedCount % 3 === 0) {
          evolvePersonalitySlowly(
            profile,
            'sociability',
            1,
            `Cởi mở hơn sau nhiều lần được ${request.characterName} hỗ trợ`
          );
          await this.saveRoster();
        }
      }

      await this.saveNpcMemory(memory);
      await this.saveStates();

      if (this.relationshipManager) {
        const proxyChar: WizardCharacter = {
          identity: {
            characterId: request.characterId,
            ownerPlayerId: request.playerId,
            fullName: request.characterName,
            nickname: request.characterName,
            birthDate: '2010-01-01',
            startingAge: 14,
            gender: 'Chưa rõ',
            pronouns: 'Bạn',
            originRegion: 'loc_acad_courtyard',
            createdAt: nowIso,
            updatedAt: nowIso,
            status: 'active',
          },
          appearance: profile.appearance,
          background: {
            magicLineage: 'mixed_heritage',
            socialStanding: 'ordinary',
            familyNote: '',
            homelandDetail: '',
          },
          past: {
            upbringingPlace: '',
            memorableMemory: '',
            importantRelative: '',
            influentialPerson: '',
            pastAchievement: '',
            turningEvent: '',
            pride: '',
            regret: '',
            compiledBiography: '',
          },
          personality: {
            strengths: '',
            weaknesses: '',
            prominentTraits: '',
            likes: '',
            dislikes: '',
            fears: '',
            ambitions: '',
            personalValues: '',
            stressResponse: '',
            naturalDescription: '',
          },
          secrets: {
            personalSecret: { text: '', privacyLevel: 'owner_only' },
            familySecret: { text: '', privacyLevel: 'owner_only' },
            hiddenFromOthers: { text: '', privacyLevel: 'owner_only' },
            undiscoveredTruth: { text: '', privacyLevel: 'owner_only' },
            secretGoal: { text: '', privacyLevel: 'owner_only' },
          },
          seedUsed: null,
          history: [],
        };
        const mappedAction =
          request.action === 'offer_help'
            ? 'offer_help'
            : request.playerMessage.toLowerCase().includes('bí mật') &&
                discovery.relationshipHook.trust < 30
              ? 'intrusive_pry'
              : 'chat';

        await this.relationshipManager.performSocialAction({
          actorPlayerId: request.playerId,
          ownerPlayerId: request.playerId,
          character: proxyChar,
          npc: profile,
          action: mappedAction,
          locationId: state.currentLocationId,
          gameMinutes: worldTime.totalGameMinutes,
          npcMemory: memory,
          customNote: request.playerMessage || request.action,
        });
      }
    }

    return {
      ok: true,
      npcId: profile.npcId,
      replyText: draft.replyText,
      usedAI: draft.usedAI,
      fallbackReason: draft.fallbackReason,
      recalledMemories: draft.recalledMemories,
      newlyDiscoveredFacts,
      emotionAfter: state.emotion.currentEmotion,
      activityNote: state.activityDetail,
    };
  }

  /**
   * Đồng bộ ngược hệ quả từ Sổ Tay Quan Hệ sang cảm xúc, trí nhớ và mức khám phá của NPC (0 lượt gọi AI).
   */
  async syncSocialActionToNpcState(input: {
    npcId: string;
    playerId: string;
    characterId: string;
    characterName: string;
    emotionAfter: NPCEmotionType;
    emotionIntensity: number;
    valenceDelta: number;
    summary: string;
    locationId: string;
    gameMinutes: number;
    npcToPlayerTrust: number;
    npcToPlayerFamiliarity: number;
    npcToPlayerAffection: number;
    npcToPlayerRivalry: number;
    importantMemory?: boolean;
  }): Promise<void> {
    const roster = await this.ensureRosterLoaded();
    const profile = roster.npcs.find((n) => n.npcId === input.npcId);
    const states = await this.ensureStatesLoaded();
    const state = states.statesByNpcId[input.npcId];
    if (!profile || !state) return;

    state.emotion = applyEmotionStimulus(
      state.emotion,
      profile,
      input.emotionAfter,
      input.emotionIntensity,
      input.valenceDelta,
      input.summary,
      input.gameMinutes
    );

    const memory = await this.loadNpcMemory(profile.npcId);
    addEpisodicMemory(memory, {
      tier: input.importantMemory ? 'important' : 'normal',
      subjectIds: [input.characterId],
      locationId: input.locationId,
      summary: input.summary,
      emotionAtTime: state.emotion.currentEmotion,
      emotionalImpact: input.valenceDelta,
      gameMinutes: input.gameMinutes,
    });

    updateSocialMemoryOnInteraction(memory, {
      entityId: input.characterId,
      displayName: input.characterName,
      entityKind: 'player',
      locationId: input.locationId,
      gameMinutes: input.gameMinutes,
      helpedDelta: input.valenceDelta >= 14 ? 1 : 0,
      troubledDelta: input.valenceDelta <= -16 ? 1 : 0,
      trustDelta: Math.round(input.valenceDelta * 0.25),
      familiarityDelta: 4,
    });

    const discRes = await this.loadPlayerDiscoveryStore(
      input.playerId,
      input.playerId,
      input.characterId
    );
    if (discRes.ok && discRes.data) {
      const store = discRes.data;
      const disc =
        store.recordsByNpcId[profile.npcId] ??
        defaultDiscoveryRecord(profile.npcId, input.characterId);
      const nowIso = new Date().toISOString();
      if (!disc.met) {
        disc.met = true;
        disc.firstMetAt = nowIso;
      }
      disc.lastInteractedAt = nowIso;
      disc.relationshipHook.trust = Math.max(-100, Math.min(100, input.npcToPlayerTrust));
      disc.relationshipHook.familiarity = Math.max(0, Math.min(100, input.npcToPlayerFamiliarity));
      disc.relationshipHook.affection = Math.max(-100, Math.min(100, input.npcToPlayerAffection));
      disc.relationshipHook.rivalry = Math.max(0, Math.min(100, input.npcToPlayerRivalry));
      disc.relationshipHook.friendshipLevel = Math.max(
        0,
        Math.min(100, Math.round((disc.relationshipHook.trust + disc.relationshipHook.familiarity) / 2))
      );
      if (disc.relationshipHook.familiarity >= 6) disc.discoveredPersonalityTraits = true;
      if (disc.relationshipHook.familiarity >= 12) disc.discoveredLikes = true;
      if (disc.relationshipHook.trust >= 16) disc.discoveredBackground = true;
      if (disc.relationshipHook.trust >= 45) disc.discoveredSecret = true;
      store.recordsByNpcId[profile.npcId] = disc;
      await this.savePlayerDiscoveryStore(store);
    }

    await this.saveNpcMemory(memory);
    await this.saveStates();
  }

  /**
   * Trợ giúp Debug / Kiểm tra nội bộ tách biệt hoàn toàn khỏi giao diện công khai.
   */
  async getDebugInspectorSnapshot(npcId: string): Promise<{
    profile: NPCStaticProfile | null;
    state: NPCDynamicState | null;
    memory: NPCMemoryContainer | null;
    eventHooks: NPCEventHook[];
  }> {
    const roster = await this.ensureRosterLoaded();
    const states = await this.ensureStatesLoaded();
    const profile = roster.npcs.find((n) => n.npcId === npcId) ?? null;
    const state = states.statesByNpcId[npcId] ?? null;
    const memory = profile ? await this.loadNpcMemory(npcId) : null;
    return {
      profile,
      state,
      memory,
      eventHooks: states.eventHooks.filter((h) => h.npcId === npcId),
    };
  }

  async setNpcActivityOverrideForTest(
    npcId: string,
    activity: NPCActivityState,
    locationId: string
  ): Promise<void> {
    const states = await this.ensureStatesLoaded();
    const st = states.statesByNpcId[npcId];
    if (!st) return;
    st.currentActivity = activity;
    st.currentLocationId = locationId;
    st.isInterruptible = activity !== 'sleeping' && activity !== 'teaching' && activity !== 'unavailable';
    await this.saveStates();
  }

  /**
   * Ghi nhận ký ức & cảm xúc khi NPC tham gia hoặc tự xử lý một sự kiện cốt truyện (0 lượt gọi AI).
   */
  async recordStoryEventOutcomeForNpc(input: {
    npcId: string;
    characterId: string;
    characterName: string;
    locationId: string;
    summary: string;
    emotionAfter: NPCEmotionType;
    valenceDelta: number;
    gameMinutes: number;
  }): Promise<void> {
    const roster = await this.ensureRosterLoaded();
    const profile = roster.npcs.find((n) => n.npcId === input.npcId);
    const states = await this.ensureStatesLoaded(Date.now());
    const state = states.statesByNpcId[input.npcId];
    if (!profile || !state) return;

    state.emotion = applyEmotionStimulus(
      state.emotion,
      profile,
      input.emotionAfter,
      Math.min(85, Math.max(35, 50 + Math.abs(input.valenceDelta))),
      input.valenceDelta,
      input.summary,
      input.gameMinutes
    );

    const memory = await this.loadNpcMemory(profile.npcId);
    addEpisodicMemory(memory, {
      tier: 'important',
      subjectIds: [input.characterId],
      locationId: input.locationId,
      summary: input.summary,
      emotionAtTime: state.emotion.currentEmotion,
      emotionalImpact: input.valenceDelta,
      gameMinutes: input.gameMinutes,
    });

    updateSocialMemoryOnInteraction(memory, {
      entityId: input.characterId,
      displayName: input.characterName,
      entityKind: 'player',
      locationId: input.locationId,
      gameMinutes: input.gameMinutes,
      helpedDelta: input.valenceDelta >= 8 ? 1 : 0,
      troubledDelta: input.valenceDelta <= -8 ? 1 : 0,
      trustDelta: Math.round(input.valenceDelta * 0.4),
      familiarityDelta: 4,
    });

    await this.saveNpcMemory(memory);
    await this.saveStates();
  }

  /**
   * Trả bản sao trạng thái động của toàn bộ NPC phục vụ mô phỏng Thế Giới Sống (0 lượt gọi AI).
   */
  async getAllDynamicStatesSnapshot(
    nowMs: number = Date.now()
  ): Promise<Record<string, NPCDynamicState>> {
    const states = await this.ensureStatesLoaded(nowMs);
    return { ...states.statesByNpcId };
  }

  /**
   * Tiến hóa mục tiêu / năng lực / quan điểm NPC có nguyên nhân xác thực (không thay đổi tính cách lõi một cách ngẫu nhiên).
   */
  async applyLivingWorldEvolutionToNpc(input: {
    npcId: string;
    kind: 'goal_shift' | 'skill_growth' | 'habit_shift' | 'perspective_shift';
    cause: string;
    goalTitle?: string;
    goalProgressDelta?: number;
    levelBoost?: number;
    habitNote?: string;
    gameMinutes: number;
  }): Promise<{
    ok: boolean;
    npcName?: string;
    previousState?: string;
    newState?: string;
  }> {
    const roster = await this.ensureRosterLoaded();
    const profile = roster.npcs.find((n) => n.npcId === input.npcId);
    const states = await this.ensureStatesLoaded();
    const state = states.statesByNpcId[input.npcId];
    if (!profile || !state) {
      return { ok: false };
    }

    let previousState = '';
    let newState = '';
    let rosterDirty = false;
    let statesDirty = false;

    if (input.kind === 'goal_shift') {
      const primaryGoal = state.goals[0];
      previousState = primaryGoal
        ? `${primaryGoal.title} (${primaryGoal.progress}%)`
        : 'Chưa có mục tiêu ưu tiên';
      if (input.goalTitle && !state.goals.some((g) => g.title === input.goalTitle)) {
        state.goals.unshift({
          goalId: `goal_lw_${input.gameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
          horizon: 'short_term',
          title: input.goalTitle,
          description: input.cause,
          progress: Math.max(10, input.goalProgressDelta ?? 20),
          status: 'active',
          completionCondition: 'Hoàn tất theo diễn biến thế giới',
          priority: 95,
        });
        state.goals = state.goals.slice(0, 5);
        newState = `${input.goalTitle} (${state.goals[0].progress}%)`;
      } else if (primaryGoal) {
        primaryGoal.progress = Math.max(
          0,
          Math.min(100, primaryGoal.progress + (input.goalProgressDelta ?? 15))
        );
        if (primaryGoal.progress >= 100) {
          primaryGoal.status = 'completed';
        }
        newState = `${primaryGoal.title} (${primaryGoal.progress}%)`;
      }
      statesDirty = true;
    } else if (input.kind === 'skill_growth') {
      previousState = `Cấp năng lực ${profile.capabilities.overallLevel}`;
      const boost = Math.max(1, Math.min(2, input.levelBoost ?? 1));
      profile.capabilities.overallLevel = Math.min(20, profile.capabilities.overallLevel + boost);
      newState = `Cấp năng lực ${profile.capabilities.overallLevel}`;
      rosterDirty = true;
    } else if (input.kind === 'habit_shift' && input.habitNote) {
      previousState = profile.habits[0] ?? 'Thói quen thường nhật';
      if (!profile.habits.includes(input.habitNote)) {
        profile.habits = [input.habitNote, ...profile.habits].slice(0, 6);
      }
      newState = input.habitNote;
      rosterDirty = true;
    } else {
      previousState = profile.personalViews;
      newState = `${profile.personalViews} [Cập nhật: ${input.cause}]`;
      evolvePersonalitySlowly(profile, 'cautiousness', 1, input.cause);
      rosterDirty = true;
    }

    if (rosterDirty) {
      await this.saveRoster();
    }
    if (statesDirty) {
      await this.saveStates();
    }

    return {
      ok: true,
      npcName: profile.fullName,
      previousState,
      newState,
    };
  }
}
