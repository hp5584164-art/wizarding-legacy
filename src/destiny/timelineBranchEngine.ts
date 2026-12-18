import { GAME_CONFIG } from '../config/systemConfig';
import type { AIManager } from '../ai/aiManager';
import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { LoreEngine } from '../lore/loreEngine';
import type { NPCManager } from '../npc/npcManager';
import type { ProgressionManager } from '../progression/progressionManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import { IntegrityTransactionGuard } from '../story/integrityTransactionGuard';
import type { WizardCharacter } from '../types/character';
import {
  DESTINY_TIMELINE_SCHEMA_VERSION,
  type CanonCompatibilityMode,
  type DecisionTier,
  type DestinyCategory,
  type DestinyTimelineDashboardSnapshot,
  type DestinyTimelineStore,
  type DivergenceCategory,
  type DivergenceSeverityLevel,
  type HistoricalDivergence,
  type MajorDecisionRecord,
  type Prompt14PastLivesSeed,
  type StoryChoiceHookPayload,
  type TimelineBranch,
  type TimelineComparisonResult,
  type TimelineConsistencyIssue,
  type TimelineMergeConflict,
  type TimelineOwnershipScope,
  type TimelineSnapshot,
  type TimelineStateDelta,
} from '../types/destinyTimeline';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import {
  CONSEQUENCE_CHAIN_BLUEPRINTS,
  HISTORICAL_DEPENDENCY_GRAPH,
  createRootCanonTimelineTemplate,
} from './destinyCatalog';
import { DestinyEngine } from './destinyEngine';

const MAX_DEFAULT_BRANCHES_PER_CHAR = 12;
const LOCKED_STRICT_CANON_EVENTS = new Set([
  'hevt_founders_charter',
  'hevt_statute_of_secrecy',
  'hevt_dumbledore_1945_duel',
  'hevt_godrics_hollow_night',
]);

function getDestinyDomainKey(characterId: string): string {
  return `char_destiny_timeline_v1:${characterId}`;
}

function getScopedStorageKey(playerId: string, characterId: string): string {
  return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${getDestinyDomainKey(characterId)}`;
}

function computeSimpleChecksum(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `chk_${(hash >>> 0).toString(16)}`;
}

export interface TimelineBranchEngineOptions {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  progressionManager: ProgressionManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  livingWorldEngine?: LivingWorldEngine;
  loreEngine?: LoreEngine;
}

/**
 * TimelineBranchEngine — Trung tâm điều phối Prompt 13 (Destiny & Multiverse Timeline Engine).
 * Kết hợp DestinyEngine, Divergence Detection, Alternate Timelines (State Delta + Inheritance),
 * Incremental World History Recalculation, Timeline Isolation, Archive/Merge/Recovery và Prompt 14 Seed.
 */
export class TimelineBranchEngine {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly aiManager: AIManager;
  private readonly worldManager: WorldManager;
  private readonly npcManager: NPCManager;
  private readonly loreEngine?: LoreEngine;
  private readonly txGuard: IntegrityTransactionGuard;
  readonly destinyEngine: DestinyEngine;

  private readonly locks = new Map<string, Promise<unknown>>();
  private recoveryNotice: string | null = null;
  private readonly aiReflectionCache = new Map<string, { text: string; usedAI: boolean }>();

  constructor(options: TimelineBranchEngineOptions) {
    this.dataManager = options.dataManager;
    this.storageAdapter = options.storageAdapter;
    this.aiManager = options.aiManager;
    this.worldManager = options.worldManager;
    this.npcManager = options.npcManager;
    this.loreEngine = options.loreEngine;
    this.txGuard = new IntegrityTransactionGuard(options.storageAdapter);
    this.destinyEngine = new DestinyEngine({
      npcManager: options.npcManager,
      relationshipManager: options.relationshipManager,
    });
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  private async runWithLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(lockKey) ?? Promise.resolve();
    const run = prev.then(
      () => task(),
      () => task()
    );
    this.locks.set(lockKey, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(lockKey) === run) {
        this.locks.delete(lockKey);
      }
    }
  }

  private createFreshStore(character: WizardCharacter, nowIso: string): DestinyTimelineStore {
    const rootTimeline = createRootCanonTimelineTemplate(character.identity.ownerPlayerId, nowIso);
    const rootDestiny = this.destinyEngine.buildInitialDestinyProfile(
      character,
      rootTimeline.timelineId,
      nowIso
    );
    const rootPossibilities = this.destinyEngine.buildInitialFatePossibilities(
      rootTimeline.timelineId,
      nowIso
    );

    const rootSnapshot: TimelineSnapshot = {
      snapshotId: `snap_root_${Date.now().toString(36)}`,
      timelineId: rootTimeline.timelineId,
      checksum: computeSimpleChecksum(JSON.stringify(rootTimeline)),
      label: 'Ảnh chụp khởi nguyên (Root Canon)',
      gameMinutes: 0,
      deltaCount: 0,
      branchCopy: structuredClone(rootTimeline),
      createdAt: nowIso,
    };

    return {
      schemaVersion: DESTINY_TIMELINE_SCHEMA_VERSION,
      characterId: character.identity.characterId,
      ownerPlayerId: character.identity.ownerPlayerId,
      activeTimelineId: rootTimeline.timelineId,
      maxAllowedBranchesPerCharacter: MAX_DEFAULT_BRANCHES_PER_CHAR,
      destinyByTimelineId: { [rootTimeline.timelineId]: rootDestiny },
      possibilitiesByTimelineId: { [rootTimeline.timelineId]: rootPossibilities },
      consequenceChainsById: {},
      habitsByKey: {},
      majorDecisions: [],
      divergences: [],
      timelinesById: { [rootTimeline.timelineId]: rootTimeline },
      snapshots: [rootSnapshot],
      processedIdempotencyKeys: [],
      auditLog: [],
      version: 1,
      updatedAt: nowIso,
    };
  }

  async loadStore(
    actorPlayerId: string,
    character: WizardCharacter,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<DestinyTimelineStore>> {
    if (!actorPlayerId || actorPlayerId !== character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập Vận Mệnh & Dòng Thời Gian: không đúng chủ sở hữu nhân vật.',
      };
    }

    const res = await this.dataManager.loadScopedData<DestinyTimelineStore>(
      actorPlayerId,
      character.identity.ownerPlayerId,
      getDestinyDomainKey(character.identity.characterId)
    );
    const nowIso = new Date(nowMs).toISOString();

    if (res.ok && res.data && typeof res.data === 'object' && res.data.timelinesById) {
      const store = res.data;
      // Đảm bảo root timeline và active timeline luôn tồn tại hợp lệ
      if (!store.timelinesById['tl_root_canon_1991']) {
        store.timelinesById['tl_root_canon_1991'] = createRootCanonTimelineTemplate(
          character.identity.ownerPlayerId,
          nowIso
        );
      }
      if (!store.timelinesById[store.activeTimelineId]) {
        store.activeTimelineId = 'tl_root_canon_1991';
      }
      if (!store.destinyByTimelineId[store.activeTimelineId]) {
        store.destinyByTimelineId[store.activeTimelineId] =
          this.destinyEngine.buildInitialDestinyProfile(character, store.activeTimelineId, nowIso);
      }
      if (!store.possibilitiesByTimelineId[store.activeTimelineId]) {
        store.possibilitiesByTimelineId[store.activeTimelineId] =
          this.destinyEngine.buildInitialFatePossibilities(store.activeTimelineId, nowIso);
      }
      return { ok: true, data: store };
    }

    if (!res.ok) {
      this.recoveryNotice =
        'Phát hiện dữ liệu Vận Mệnh/Timeline bị hỏng; hệ thống đã khôi phục hồ sơ an toàn mặc định mà không xóa dữ liệu cốt truyện.';
    }

    const fresh = this.createFreshStore(character, nowIso);
    const saveRes = await this.persistStoreAtomically(fresh);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: fresh };
  }

  private async persistStoreAtomically(
    store: DestinyTimelineStore
  ): Promise<StorageOperationResult<void>> {
    const key = getScopedStorageKey(store.ownerPlayerId, store.characterId);
    return this.txGuard.executeAtomicWrites([{ key, value: JSON.stringify(store) }]);
  }

  private appendAudit(
    store: DestinyTimelineStore,
    input: {
      actorId: string;
      timelineId: string;
      sourceDecisionId: string | null;
      sourceEventId: string | null;
      action: string;
      reason: string;
      nowIso: string;
    }
  ): void {
    store.auditLog = [
      ...store.auditLog,
      {
        auditId: `dtaud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        actorId: input.actorId,
        timelineId: input.timelineId,
        sourceDecisionId: input.sourceDecisionId,
        sourceEventId: input.sourceEventId,
        action: input.action,
        reason: input.reason,
        timestampIso: input.nowIso,
      },
    ].slice(-80);
  }

  // ==========================================================================
  // PLAYER AGENCY ON DESTINY & FATE (§3 & §4)
  // ==========================================================================

  async updatePlayerDestinyChoice(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    action: 'select_primary' | 'abandon' | 'redefine';
    pathId?: string;
    customTitle?: string;
    customCategory?: DestinyCategory;
    reason: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<DestinyTimelineDashboardSnapshot>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error };
      }
      const store = loaded.data;
      const profile = store.destinyByTimelineId[store.activeTimelineId];

      if (input.action === 'select_primary') {
        const res = this.destinyEngine.selectOrSwitchPrimaryDirection({
          profile,
          pathId: input.pathId || '',
          reason: input.reason || 'Người chơi lựa chọn hướng phát triển mới',
          gameMinutes: worldTime.totalGameMinutes,
          nowIso,
        });
        if (!res.ok) return { ok: false, error: res.error };
      } else if (input.action === 'abandon') {
        const res = this.destinyEngine.abandonDestinyPath({
          profile,
          pathId: input.pathId || '',
          reason: input.reason || 'Chủ động khép lại hướng đi này',
          gameMinutes: worldTime.totalGameMinutes,
          nowIso,
        });
        if (!res.ok) return { ok: false, error: res.error };
      } else if (input.action === 'redefine') {
        const res = this.destinyEngine.redefineCustomDestiny({
          profile,
          title: input.customTitle || '',
          category: input.customCategory || 'PERSONAL_DESTINY',
          motivation: input.reason || '',
          gameMinutes: worldTime.totalGameMinutes,
          nowIso,
        });
        if (!res.ok) return { ok: false, error: res.error };
      }

      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: store.activeTimelineId,
        sourceDecisionId: null,
        sourceEventId: null,
        action: `destiny_${input.action}`,
        reason: input.reason,
        nowIso,
      });

      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return this.buildDashboardSnapshot(input.character, store);
    });
  }

  async interveneFatePossibility(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    possibilityId: string;
    action: 'AVERT' | 'CONFIRM_MANIFEST';
    note: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<DestinyTimelineDashboardSnapshot>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error };
      }
      const store = loaded.data;
      const list = store.possibilitiesByTimelineId[store.activeTimelineId] ?? [];
      const res = this.destinyEngine.interveneInFatePossibility({
        possibilities: list,
        possibilityId: input.possibilityId,
        action: input.action,
        note: input.note,
        nowIso,
      });
      if (!res.ok) return { ok: false, error: res.error };

      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: store.activeTimelineId,
        sourceDecisionId: null,
        sourceEventId: null,
        action: `fate_${input.action.toLowerCase()}`,
        reason: input.note || input.possibilityId,
        nowIso,
      });
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return this.buildDashboardSnapshot(input.character, store);
    });
  }

  // ==========================================================================
  // HOOK FROM PROMPT 12 CHOICES -> MAJOR DECISION, CHAINS & DIVERGENCE (§V & §VI)
  // ==========================================================================

  async recordStoryChoiceIntoTimeline(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    payload: StoryChoiceHookPayload;
    nowMs?: number;
  }): Promise<
    StorageOperationResult<{
      majorDecision: MajorDecisionRecord;
      divergence: HistoricalDivergence | null;
      executedChainNodes: number;
    }>
  > {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error };
      }
      const store = loaded.data;
      const rec = input.payload.choiceRecord;
      const activeTimeline = store.timelinesById[store.activeTimelineId];

      // Chống idempotency trùng cho cùng một choice record
      const idemKey = `story_hook::${rec.idempotencyKey}::${activeTimeline.timelineId}`;
      if (store.processedIdempotencyKeys.includes(idemKey)) {
        const existingDec = store.majorDecisions.find(
          (d) => d.selectedChoiceId === rec.choiceId && d.timelineId === activeTimeline.timelineId
        );
        return {
          ok: true,
          data: {
            majorDecision:
              existingDec ??
              ({
                decisionId: `dec_${rec.recordId}`,
                playerId: rec.playerId,
                characterId: rec.characterId,
                storyId: rec.storylineId,
                timelineId: activeTimeline.timelineId,
                tier: 'SIGNIFICANT_DECISION',
                decisionContext: rec.sceneId,
                selectedChoiceId: rec.choiceId,
                selectedChoiceLabel: rec.choiceLabel,
                relatedConsequenceIds: rec.consequenceIds,
                impactScope: 'personal',
                gameMinutes: rec.gameMinutes,
                timestampIso: rec.timestampIso,
                validationStatus: 'VALIDATED',
              } satisfies MajorDecisionRecord),
            divergence: null,
            executedChainNodes: 0,
          },
        };
      }

      // 1. Phân loại Major Decision (§6.1)
      let tier: DecisionTier = 'SIGNIFICANT_DECISION';
      let impactScope: MajorDecisionRecord['impactScope'] = 'personal';
      if (input.payload.worldDiverged) {
        tier = 'WORLD_CHANGING_DECISION';
        impactScope = 'world';
      } else if (rec.confirmedByPlayer && input.payload.linkedHistoricalEventId) {
        tier = 'HISTORICAL_DECISION';
        impactScope = 'historical';
      } else if (rec.confirmedByPlayer) {
        tier = 'MAJOR_DECISION';
        impactScope = 'character_group';
      } else if (rec.choiceType === 'NO_ACTION_CHOICE') {
        tier = 'MINOR_DECISION';
      }

      const majorDecision: MajorDecisionRecord = {
        decisionId: `dec_${rec.recordId}`,
        playerId: rec.playerId,
        characterId: rec.characterId,
        storyId: rec.storylineId,
        timelineId: activeTimeline.timelineId,
        tier,
        decisionContext: `${rec.storylineId} / ${rec.sceneId}`,
        selectedChoiceId: rec.choiceId,
        selectedChoiceLabel: rec.choiceLabel,
        relatedConsequenceIds: [...rec.consequenceIds],
        impactScope,
        gameMinutes: rec.gameMinutes,
        timestampIso: nowIso,
        validationStatus: 'VALIDATED',
      };
      store.majorDecisions = [...store.majorDecisions, majorDecision].slice(-120);

      // 2. Tiến hóa Destiny theo ngữ cảnh lựa chọn (§3.4)
      const profile = store.destinyByTimelineId[activeTimeline.timelineId];
      if (rec.choiceType === 'INVESTIGATION_CHOICE') {
        this.destinyEngine.evolveDestinyFromSignal({
          profile,
          pathId: 'dest_arcane_scholar',
          sourceType: 'decision',
          sourceId: majorDecision.decisionId,
          reason: `Điều tra trong "${rec.choiceLabel}"`,
          affinityDelta: 8,
          gameMinutes: rec.gameMinutes,
          nowIso,
        });
      } else if (rec.choiceType === 'MAGICAL_CHOICE') {
        this.destinyEngine.evolveDestinyFromSignal({
          profile,
          pathId: 'dest_mirror_guardian',
          sourceType: 'decision',
          sourceId: majorDecision.decisionId,
          reason: `Thi triển phép thuật trong "${rec.choiceLabel}"`,
          affinityDelta: 10,
          gameMinutes: rec.gameMinutes,
          nowIso,
        });
      } else if (rec.choiceType === 'SOCIAL_CHOICE' || rec.choiceType === 'RELATIONSHIP_CHOICE') {
        this.destinyEngine.evolveDestinyFromSignal({
          profile,
          pathId: 'dest_unbroken_bond',
          sourceType: 'relationship',
          sourceId: majorDecision.decisionId,
          reason: `Lựa chọn quan hệ: "${rec.choiceLabel}"`,
          affinityDelta: 8,
          gameMinutes: rec.gameMinutes,
          nowIso,
        });
      } else {
        const targetPath =
          rec.choiceType === 'SECRET_CHOICE'
            ? 'dest_bloodline_reconciler'
            : rec.choiceType === 'MORAL_CHOICE' || rec.choiceType === 'ACTION_CHOICE'
              ? 'dest_mirror_guardian'
              : 'dest_shadow_diplomat';
        this.destinyEngine.evolveDestinyFromSignal({
          profile,
          pathId: targetPath,
          sourceType: 'decision',
          sourceId: majorDecision.decisionId,
          reason: `Quyết định (${rec.choiceType}): "${rec.choiceLabel}"`,
          affinityDelta: 8,
          gameMinutes: rec.gameMinutes,
          nowIso,
        });
      }

      if (input.payload.worldDiverged) {
        this.destinyEngine.evolveDestinyFromSignal({
          profile,
          pathId: 'dest_world_architect',
          sourceType: 'historical_shift',
          sourceId: majorDecision.decisionId,
          reason: `Tạo bước ngoặt lịch sử: "${rec.choiceLabel}"`,
          affinityDelta: 22,
          gameMinutes: rec.gameMinutes,
          nowIso,
        });
        if (rec.sceneId === 'scn_ps_03_mirror_threshold') {
          activeTimeline.overrides.storyFlagsByKey['mirror_memory_diverged'] = true;
        }
      }

      // 3. Ghi nhận thói quen tích lũy theo ngữ cảnh (§5.4)
      this.destinyEngine.recordAccumulatedAction({
        store,
        habitKey: `habit_${rec.choiceType.toLowerCase()}`,
        label: `Thiên hướng ${rec.choiceType}`,
        sourceId: majorDecision.decisionId,
        summary: rec.choiceLabel,
        severity: tier === 'WORLD_CHANGING_DECISION' || tier === 'MAJOR_DECISION' ? 'high' : 'medium',
        gameMinutes: rec.gameMinutes,
        nowIso,
      });

      // 4. Kích hoạt Consequence Chains liên quan (§5.2)
      for (const bp of CONSEQUENCE_CHAIN_BLUEPRINTS) {
        const matches = bp.triggerStorylineIds.some((prefix) => rec.storylineId.startsWith(prefix));
        if (matches) {
          this.destinyEngine.spawnConsequenceChainFromBlueprint({
            store,
            chainBlueprintId: bp.chainId,
            originDecisionId: majorDecision.decisionId,
            originEventId: input.payload.linkedHistoricalEventId || rec.sceneId,
            timelineId: activeTimeline.timelineId,
            gameMinutes: rec.gameMinutes,
            nowIso,
          });
        }
      }

      // Đánh dấu cờ trên timeline để các conditional nodes hoạt động đúng
      if (rec.choiceId.includes('chamber') || rec.storylineId === 'stl_hp_chamber_echoes') {
        activeTimeline.overrides.storyFlagsByKey['chamber_warning_issued'] = true;
      }
      if (rec.storylineId === 'stl_hp_philosopher_mirror') {
        activeTimeline.overrides.storyFlagsByKey['mirror_vault_discovered'] = true;
      }

      const chainEval = await this.destinyEngine.evaluateAndAdvanceChains({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        store,
        timeline: activeTimeline,
        gameMinutes: rec.gameMinutes,
        nowIso,
        syncToLiveNpcManagers: true,
      });

      // 5. Đánh giá Fate Possibilities
      this.destinyEngine.evaluateFatePossibilities({
        possibilities: store.possibilitiesByTimelineId[activeTimeline.timelineId] ?? [],
        flags: activeTimeline.overrides.storyFlagsByKey,
        decisionsCount: store.majorDecisions.filter(
          (d) => d.timelineId === activeTimeline.timelineId
        ).length,
        nowIso,
      });

      // 6. Phát hiện Divergence (§6.2–6.3) & Recalculation cục bộ nếu có thay đổi lịch sử
      let divergence: HistoricalDivergence | null = null;
      if (input.payload.worldDiverged || (input.payload.linkedHistoricalEventId && tier !== 'MINOR_DECISION')) {
        const severity = this.classifyDivergenceSeverity({
          worldDiverged: input.payload.worldDiverged,
          tier,
          hasHistoricalEvent: Boolean(input.payload.linkedHistoricalEventId),
        });
        if (severity >= 2) {
          divergence = this.recordDivergenceOnTimeline({
            store,
            timeline: activeTimeline,
            canonRefId: input.payload.canonRefId || rec.storylineId,
            canonExpectation:
              input.payload.canonExpectation || 'Diễn biến theo mạch lịch sử tham chiếu gốc.',
            actualTimelineState:
              input.payload.immediateSummaries[0] || `Lựa chọn "${rec.choiceLabel}" làm đổi cục diện.`,
            originDecisionId: majorDecision.decisionId,
            originEventId: input.payload.linkedHistoricalEventId || rec.sceneId,
            severityLevel: severity,
            actorId: input.actorPlayerId,
            gameMinutes: rec.gameMinutes,
            nowIso,
          });
          if (input.payload.linkedHistoricalEventId && input.payload.worldDiverged) {
            this.recalculateHistoryIncrementally({
              timeline: activeTimeline,
              changedEventId: input.payload.linkedHistoricalEventId,
              newOutcomeSummary:
                input.payload.immediateSummaries[0] || `Rẽ nhánh bởi "${rec.choiceLabel}"`,
              causeDecisionId: majorDecision.decisionId,
              actorId: input.actorPlayerId,
              gameMinutes: rec.gameMinutes,
              nowIso,
            });
          }
        }
      }

      store.processedIdempotencyKeys = [...store.processedIdempotencyKeys, idemKey].slice(-120);
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return {
        ok: true,
        data: {
          majorDecision,
          divergence,
          executedChainNodes: chainEval.executedNodesCount,
        },
      };
    });
  }

  /**
   * Đánh giá và thúc đẩy các Chuỗi Hậu Quả trễ hạn (DELAYED/CONVERGING) & Khả Năng Vận Mệnh
   * theo thời gian thực của WorldClock.
   */
  async evaluateAndAdvanceActiveTimeline(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    nowMs?: number;
  }): Promise<
    StorageOperationResult<{
      executedChainNodes: number;
      snapshot: DestinyTimelineDashboardSnapshot;
    }>
  > {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error };
      }
      const store = loaded.data;
      const activeTimeline = store.timelinesById[store.activeTimelineId];

      const chainEval = await this.destinyEngine.evaluateAndAdvanceChains({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        store,
        timeline: activeTimeline,
        gameMinutes: worldTime.totalGameMinutes,
        nowIso,
        syncToLiveNpcManagers: true,
      });

      this.destinyEngine.evaluateFatePossibilities({
        possibilities: store.possibilitiesByTimelineId[activeTimeline.timelineId] ?? [],
        flags: activeTimeline.overrides.storyFlagsByKey,
        decisionsCount: store.majorDecisions.filter(
          (d) => d.timelineId === activeTimeline.timelineId
        ).length,
        nowIso,
      });

      if (chainEval.executedNodesCount > 0) {
        store.version += 1;
        store.updatedAt = nowIso;
        const saveRes = await this.persistStoreAtomically(store);
        if (!saveRes.ok) return { ok: false, error: saveRes.error };
      }

      const snapRes = this.buildDashboardSnapshot(input.character, store);
      if (!snapRes.ok || !snapRes.data) {
        return { ok: false, error: snapRes.error || 'Không dựng được snapshot.' };
      }

      return {
        ok: true,
        data: {
          executedChainNodes: chainEval.executedNodesCount,
          snapshot: snapRes.data,
        },
      };
    });
  }

  // ==========================================================================
  // DIVERGENCE DETECTION & INCREMENTAL HISTORY RECALCULATION (§6 & §8.4)
  // ==========================================================================

  classifyDivergenceSeverity(input: {
    worldDiverged: boolean;
    tier: DecisionTier;
    hasHistoricalEvent: boolean;
    isCharacterSurvivalChange?: boolean;
  }): DivergenceSeverityLevel {
    if (input.worldDiverged && input.hasHistoricalEvent) return 4;
    if (input.worldDiverged) return 5;
    if (input.isCharacterSurvivalChange) return 3;
    if (input.tier === 'MAJOR_DECISION' || input.tier === 'HISTORICAL_DECISION') return 2;
    if (input.tier === 'SIGNIFICANT_DECISION') return 1;
    return 0;
  }

  private mapSeverityToCategory(level: DivergenceSeverityLevel): DivergenceCategory {
    if (level <= 0) return 'COSMETIC_DIFFERENCE';
    if (level === 1) return 'LOCAL_EVENT_DIFFERENCE';
    if (level <= 3) return 'CHARACTER_DIFFERENCE';
    if (level === 4) return 'HISTORICAL_DIVERGENCE';
    return 'MAJOR_TIMELINE_DIVERGENCE';
  }

  private recordDivergenceOnTimeline(input: {
    store: DestinyTimelineStore;
    timeline: TimelineBranch;
    canonRefId: string;
    canonExpectation: string;
    actualTimelineState: string;
    originDecisionId: string;
    originEventId: string;
    severityLevel: DivergenceSeverityLevel;
    actorId: string;
    gameMinutes: number;
    nowIso: string;
  }): HistoricalDivergence {
    const div: HistoricalDivergence = {
      divergenceId: `div_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timelineId: input.timeline.timelineId,
      canonRefId: input.canonRefId,
      category: this.mapSeverityToCategory(input.severityLevel),
      severityLevel: input.severityLevel,
      title: `Phân nhánh cấp ${input.severityLevel} từ ${input.originEventId}`,
      canonExpectation: input.canonExpectation,
      actualTimelineState: input.actualTimelineState,
      originDecisionId: input.originDecisionId,
      originEventId: input.originEventId,
      affectedEntityIds: [input.originEventId],
      affectedCharacterIds: [input.store.characterId],
      detectedAtGameMinutes: input.gameMinutes,
      detectedAtIso: input.nowIso,
    };
    input.store.divergences = [...input.store.divergences, div].slice(-80);
    if (input.severityLevel > input.timeline.divergenceLevel) {
      input.timeline.divergenceLevel = input.severityLevel;
    }
    input.timeline.updatedAt = input.nowIso;
    return div;
  }

  /**
   * Đánh giá lại lịch sử gia tăng qua đồ thị phụ thuộc (§8.4 & §XV):
   * Chỉ cập nhật các sự kiện chịu ảnh hưởng theo HISTORICAL_DEPENDENCY_GRAPH,
   * tuyệt đối KHÔNG tính toán lại toàn bộ cơ sở dữ liệu thế giới.
   */
  recalculateHistoryIncrementally(input: {
    timeline: TimelineBranch;
    changedEventId: string;
    newOutcomeSummary: string;
    causeDecisionId: string;
    actorId: string;
    gameMinutes: number;
    nowIso: string;
  }): { affectedEventIds: string[] } {
    const visited = new Set<string>();
    const queue: string[] = [...(HISTORICAL_DEPENDENCY_GRAPH[input.changedEventId] ?? [])];
    const affected: string[] = [];

    while (queue.length > 0) {
      const depId = queue.shift()!;
      if (visited.has(depId)) continue;
      visited.add(depId);
      affected.push(depId);

      input.timeline.overrides.historicalOutcomesByEventId[depId] = {
        eventId: depId,
        status: 'altered',
        outcomeSummary: `Chịu tác động dây chuyền từ biến cố ${input.changedEventId}: cần đánh giá lại theo bối cảnh nhánh "${input.timeline.timelineName}".`,
        affectedDependentEventIds: [...(HISTORICAL_DEPENDENCY_GRAPH[depId] ?? [])],
        recalculatedAtIso: input.nowIso,
      };

      const downstream = HISTORICAL_DEPENDENCY_GRAPH[depId] ?? [];
      for (const nextId of downstream) {
        if (!visited.has(nextId)) queue.push(nextId);
      }
    }

    input.timeline.overrides.historicalOutcomesByEventId[input.changedEventId] = {
      eventId: input.changedEventId,
      status: 'altered',
      outcomeSummary: input.newOutcomeSummary,
      affectedDependentEventIds: affected,
      recalculatedAtIso: input.nowIso,
    };

    const delta: TimelineStateDelta = {
      deltaId: `dlt_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timelineId: input.timeline.timelineId,
      entityType: 'historical_event',
      entityId: input.changedEventId,
      field: 'outcomeSummary',
      previousSummary: 'Kết quả theo mạch cha',
      newValueSummary: input.newOutcomeSummary,
      causeDecisionId: input.causeDecisionId,
      causeEventId: input.changedEventId,
      actorId: input.actorId,
      reason: `Tái tính toán lịch sử gia tăng (${affected.length} sự kiện phụ thuộc được cập nhật).`,
      gameMinutes: input.gameMinutes,
      timestampIso: input.nowIso,
    };
    input.timeline.deltas = [...input.timeline.deltas, delta].slice(-120);
    input.timeline.updatedAt = input.nowIso;

    return { affectedEventIds: affected };
  }

  // ==========================================================================
  // ALTERNATE TIMELINE BRANCHING, INHERITANCE, ISOLATION & MODES (§7, §8, §9)
  // ==========================================================================

  async createAlternateTimelineBranch(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    parentTimelineId?: string;
    timelineName: string;
    timelineDescription: string;
    originEventId: string;
    originDecisionId?: string;
    divergencePointSummary: string;
    compatibilityMode?: CanonCompatibilityMode;
    ownershipScope?: TimelineOwnershipScope;
    sharedGroupId?: string;
    divergenceLevel?: DivergenceSeverityLevel;
    initialDelta?: {
      entityType: TimelineStateDelta['entityType'];
      entityId: string;
      newValueSummary: string;
      reason: string;
    };
    idempotencyKey?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ branch: TimelineBranch; snapshot: TimelineSnapshot }>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error };
      }
      const store = loaded.data;

      if (input.idempotencyKey && store.processedIdempotencyKeys.includes(input.idempotencyKey)) {
        const existing = Object.values(store.timelinesById).find(
          (t) => t.timelineName === input.timelineName.trim()
        );
        if (existing) {
          return {
            ok: true,
            data: {
              branch: existing,
              snapshot: store.snapshots[store.snapshots.length - 1],
            },
          };
        }
      }

      const branchCount = Object.keys(store.timelinesById).length;
      if (branchCount >= store.maxAllowedBranchesPerCharacter) {
        return {
          ok: false,
          error: `Đã đạt giới hạn tối đa ${store.maxAllowedBranchesPerCharacter} nhánh dòng thời gian cho mỗi nhân vật để đảm bảo hiệu năng thiết bị.`,
        };
      }

      const parentId = input.parentTimelineId ?? store.activeTimelineId;
      const parent = store.timelinesById[parentId];
      if (!parent || parent.status === 'INVALID') {
        return { ok: false, error: `Timeline cha "${parentId}" không tồn tại hoặc không hợp lệ.` };
      }

      const cleanName = input.timelineName.trim();
      if (cleanName.length < 3) {
        return { ok: false, error: 'Tên dòng thời gian mới cần tối thiểu 3 ký tự.' };
      }

      // Kiểm tra quy tắc tương thích Canon (§9.2)
      const requestedMode = input.compatibilityMode ?? 'CANON_DIVERGENT';
      if (
        parent.compatibilityMode === 'CANON_STRICT' &&
        LOCKED_STRICT_CANON_EVENTS.has(input.originEventId)
      ) {
        return {
          ok: false,
          error: `Chế độ CANON_STRICT không cho phép làm biến đổi sự kiện lịch sử bị khóa "${input.originEventId}".`,
        };
      }

      const newId = `tl_branch_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 7)}`;
      const decisionId = input.originDecisionId || `dec_branch_${worldTime.totalGameMinutes}`;

      // Kế thừa gọn nhẹ State Delta Overrides từ cha (KHÔNG nhân bản toàn bộ thế giới!)
      const branch: TimelineBranch = {
        timelineId: newId,
        parentTimelineId: parent.timelineId,
        rootTimelineId: parent.rootTimelineId,
        timelineName: cleanName,
        timelineDescription:
          input.timelineDescription.trim() ||
          `Nhánh phân kỳ từ "${parent.timelineName}" tại mốc ${input.divergencePointSummary}.`,
        originEventId: input.originEventId,
        originDecisionId: decisionId,
        divergencePointSummary: input.divergencePointSummary.trim() || cleanName,
        divergenceLevel: input.divergenceLevel ?? 3,
        currentWorldStateRef: `world_state_${newId}`,
        status: 'ACTIVE',
        compatibilityMode: requestedMode,
        ownershipScope: input.ownershipScope ?? 'PERSONAL',
        ownerPlayerId: input.actorPlayerId,
        sharedGroupId: input.sharedGroupId,
        participantPlayerIds: [input.actorPlayerId],
        inheritedFromParentAtMinutes: worldTime.totalGameMinutes,
        overrides: structuredClone(parent.overrides),
        deltas: [],
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (input.initialDelta) {
        branch.deltas.push({
          deltaId: `dlt_${worldTime.totalGameMinutes}_init`,
          timelineId: newId,
          entityType: input.initialDelta.entityType,
          entityId: input.initialDelta.entityId,
          field: 'override',
          previousSummary: 'Kế thừa trạng thái từ dòng thời gian cha',
          newValueSummary: input.initialDelta.newValueSummary,
          causeDecisionId: decisionId,
          causeEventId: input.originEventId,
          actorId: input.actorPlayerId,
          reason: input.initialDelta.reason,
          gameMinutes: worldTime.totalGameMinutes,
          timestampIso: nowIso,
        });
        if (input.initialDelta.entityType === 'character_status') {
          branch.overrides.characterStatusOverrides[input.initialDelta.entityId] = {
            characterId: input.initialDelta.entityId,
            alive: true,
            statusNote: input.initialDelta.newValueSummary,
            updatedAtIso: nowIso,
          };
        } else if (input.initialDelta.entityType === 'historical_event') {
          this.recalculateHistoryIncrementally({
            timeline: branch,
            changedEventId: input.initialDelta.entityId,
            newOutcomeSummary: input.initialDelta.newValueSummary,
            causeDecisionId: decisionId,
            actorId: input.actorPlayerId,
            gameMinutes: worldTime.totalGameMinutes,
            nowIso,
          });
        } else if (input.initialDelta.entityType === 'story_flag') {
          branch.overrides.storyFlagsByKey[input.initialDelta.entityId] =
            input.initialDelta.newValueSummary;
        } else if (input.initialDelta.entityType === 'location') {
          branch.overrides.locationOverridesById[input.initialDelta.entityId] = {
            locationId: input.initialDelta.entityId,
            stateNote: input.initialDelta.newValueSummary,
          };
        } else if (input.initialDelta.entityType === 'organization') {
          branch.overrides.organizationOverridesById[input.initialDelta.entityId] = {
            orgId: input.initialDelta.entityId,
            postureNote: input.initialDelta.newValueSummary,
          };
        }
      }

      store.timelinesById[newId] = branch;

      // Kế thừa Destiny & Possibilities cho nhánh mới nhưng tách biệt vùng trạng thái (Timeline Isolation!)
      const parentDestiny = store.destinyByTimelineId[parent.timelineId];
      const clonedDestiny = structuredClone(parentDestiny);
      clonedDestiny.destinyId = `dest_${input.character.identity.characterId}_${newId}`;
      clonedDestiny.timelineId = newId;
      clonedDestiny.updatedAt = nowIso;
      store.destinyByTimelineId[newId] = clonedDestiny;

      const parentPoss = store.possibilitiesByTimelineId[parent.timelineId] ?? [];
      store.possibilitiesByTimelineId[newId] = parentPoss.map((p) => ({
        ...structuredClone(p),
        timelineId: newId,
      }));

      // Quan trọng: KHÔNG tự ý chuyển activeTimelineId sang nhánh mới nếu người chơi chưa chọn (§I)!
      // Tạo ảnh chụp bảo vệ ngay tại điểm sinh nhánh
      const snapshot: TimelineSnapshot = {
        snapshotId: `snap_${newId}_${Date.now().toString(36)}`,
        timelineId: newId,
        checksum: computeSimpleChecksum(JSON.stringify(branch)),
        label: `Điểm khởi tạo nhánh "${cleanName}"`,
        gameMinutes: worldTime.totalGameMinutes,
        deltaCount: branch.deltas.length,
        branchCopy: structuredClone(branch),
        createdAt: nowIso,
      };
      store.snapshots = [...store.snapshots, snapshot].slice(-30);

      if (input.idempotencyKey) {
        store.processedIdempotencyKeys = [
          ...store.processedIdempotencyKeys,
          input.idempotencyKey,
        ].slice(-120);
      }
      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: newId,
        sourceDecisionId: decisionId,
        sourceEventId: input.originEventId,
        action: 'create_alternate_timeline',
        reason: `Tạo nhánh "${cleanName}" kế thừa từ "${parent.timelineName}"`,
        nowIso,
      });

      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return { ok: true, data: { branch, snapshot } };
    });
  }

  /**
   * Người chơi chủ động chuyển sang trải nghiệm một dòng thời gian khác (hệ thống không tự ý ép chuyển).
   */
  async switchActiveTimeline(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    targetTimelineId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<DestinyTimelineDashboardSnapshot>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const target = store.timelinesById[input.targetTimelineId];
      if (!target || target.status === 'INVALID') {
        return { ok: false, error: 'Dòng thời gian đích không tồn tại hoặc không hợp lệ.' };
      }
      if (target.status === 'ARCHIVED') {
        return {
          ok: false,
          error: 'Dòng thời gian đang ở trạng thái Lưu trữ (Archived). Hãy khôi phục trước khi bước vào.',
        };
      }

      store.activeTimelineId = target.timelineId;
      if (!store.destinyByTimelineId[target.timelineId]) {
        store.destinyByTimelineId[target.timelineId] = this.destinyEngine.buildInitialDestinyProfile(
          input.character,
          target.timelineId,
          nowIso
        );
      }

      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: target.timelineId,
        sourceDecisionId: null,
        sourceEventId: null,
        action: 'switch_active_timeline',
        reason: `Người chơi chuyển sang theo dõi nhánh "${target.timelineName}".`,
        nowIso,
      });
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return this.buildDashboardSnapshot(input.character, store);
    });
  }

  /**
   * Áp dụng một thay đổi trạng thái cô lập lên đúng một Timeline cụ thể (§7.5 & §8.1–8.3).
   */
  async applyIsolatedTimelineMutation(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    timelineId: string;
    entityType: TimelineStateDelta['entityType'];
    entityId: string;
    newValueSummary: string;
    reason: string;
    npcMemoryForTimeline?: { npcId: string; summary: string; emotionAfter: string };
    affectEventId?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ branch: TimelineBranch; affectedEvents: string[] }>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const branch = store.timelinesById[input.timelineId];
      if (!branch) {
        return { ok: false, error: `Không tìm thấy dòng thời gian "${input.timelineId}".` };
      }
      if (branch.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Từ chối chỉnh sửa: không có quyền đối với dòng thời gian này.' };
      }
      if (
        branch.compatibilityMode === 'CANON_STRICT' &&
        LOCKED_STRICT_CANON_EVENTS.has(input.entityId)
      ) {
        return {
          ok: false,
          error: `Vi phạm Canon Strict: sự kiện "${input.entityId}" bị khóa nguyên tác trên timeline này.`,
        };
      }

      let affectedEvents: string[] = [];
      if (input.entityType === 'character_status') {
        branch.overrides.characterStatusOverrides[input.entityId] = {
          characterId: input.entityId,
          alive: !/hy sinh|rời bỏ thế giới|mất tích/i.test(input.newValueSummary),
          statusNote: input.newValueSummary,
          updatedAtIso: nowIso,
        };
      } else if (input.entityType === 'location') {
        branch.overrides.locationOverridesById[input.entityId] = {
          locationId: input.entityId,
          stateNote: input.newValueSummary,
        };
      } else if (input.entityType === 'artifact') {
        branch.overrides.artifactOverridesById[input.entityId] = {
          artifactId: input.entityId,
          holderOrStateNote: input.newValueSummary,
        };
      } else if (input.entityType === 'organization') {
        branch.overrides.organizationOverridesById[input.entityId] = {
          orgId: input.entityId,
          postureNote: input.newValueSummary,
        };
      } else if (input.entityType === 'story_flag') {
        branch.overrides.storyFlagsByKey[input.entityId] = input.newValueSummary;
      }

      if (input.affectEventId) {
        const recalc = this.recalculateHistoryIncrementally({
          timeline: branch,
          changedEventId: input.affectEventId,
          newOutcomeSummary: input.newValueSummary,
          causeDecisionId: `mut_${worldTime.totalGameMinutes}`,
          actorId: input.actorPlayerId,
          gameMinutes: worldTime.totalGameMinutes,
          nowIso,
        });
        affectedEvents = recalc.affectedEventIds;
      } else {
        branch.deltas = [
          ...branch.deltas,
          {
            deltaId: `dlt_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
            timelineId: branch.timelineId,
            entityType: input.entityType,
            entityId: input.entityId,
            field: 'state',
            previousSummary: 'Trạng thái trước khi cập nhật',
            newValueSummary: input.newValueSummary,
            causeDecisionId: `mut_${worldTime.totalGameMinutes}`,
            causeEventId: input.entityId,
            actorId: input.actorPlayerId,
            reason: input.reason,
            gameMinutes: worldTime.totalGameMinutes,
            timestampIso: nowIso,
          },
        ].slice(-120);
      }

      if (input.npcMemoryForTimeline) {
        const list =
          branch.overrides.npcTimelineMemoriesByNpcId[input.npcMemoryForTimeline.npcId] ?? [];
        list.push({
          memoryId: `tlmem_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
          summary: input.npcMemoryForTimeline.summary,
          emotionAfter: input.npcMemoryForTimeline.emotionAfter,
          sourceDecisionId: `mut_${worldTime.totalGameMinutes}`,
          gameMinutes: worldTime.totalGameMinutes,
          timelineId: branch.timelineId,
        });
        branch.overrides.npcTimelineMemoriesByNpcId[input.npcMemoryForTimeline.npcId] =
          list.slice(-24);
      }

      branch.version += 1;
      branch.updatedAt = nowIso;
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return { ok: true, data: { branch, affectedEvents } };
    });
  }

  // ==========================================================================
  // ARCHIVE, MERGE CONFLICT DETECTION, RECOVERY & COMPARISON (§10 & §11)
  // ==========================================================================

  async archiveOrRestoreTimeline(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    timelineId: string;
    archive: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<TimelineBranch>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      if (input.timelineId === 'tl_root_canon_1991' && input.archive) {
        return { ok: false, error: 'Không được lưu trữ đóng băng dòng thời gian gốc (Root Canon).' };
      }
      const branch = store.timelinesById[input.timelineId];
      if (!branch) return { ok: false, error: 'Không tìm thấy dòng thời gian.' };

      if (input.archive) {
        const snap: TimelineSnapshot = {
          snapshotId: `snap_arch_${Date.now().toString(36)}`,
          timelineId: branch.timelineId,
          checksum: computeSimpleChecksum(JSON.stringify(branch)),
          label: `Sao lưu trước khi lưu trữ "${branch.timelineName}"`,
          gameMinutes: branch.inheritedFromParentAtMinutes,
          deltaCount: branch.deltas.length,
          branchCopy: structuredClone(branch),
          createdAt: nowIso,
        };
        store.snapshots = [...store.snapshots, snap].slice(-30);
        branch.status = 'ARCHIVED';
        if (store.activeTimelineId === branch.timelineId) {
          store.activeTimelineId = branch.parentTimelineId || 'tl_root_canon_1991';
        }
      } else {
        branch.status = 'ACTIVE';
      }

      branch.version += 1;
      branch.updatedAt = nowIso;
      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: branch.timelineId,
        sourceDecisionId: null,
        sourceEventId: null,
        action: input.archive ? 'archive_timeline' : 'restore_archived_timeline',
        reason: input.archive ? 'Lưu trữ an toàn không xóa dữ liệu.' : 'Mở lại dòng thời gian đã lưu trữ.',
        nowIso,
      });
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return { ok: true, data: branch };
    });
  }

  async recoverTimelineFromSnapshot(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    snapshotId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<TimelineBranch>> {
    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const snap = store.snapshots.find((s) => s.snapshotId === input.snapshotId);
      if (!snap) return { ok: false, error: 'Không tìm thấy ảnh chụp phục hồi phù hợp.' };

      const restored = structuredClone(snap.branchCopy);
      restored.status = 'ACTIVE';
      restored.version = (store.timelinesById[restored.timelineId]?.version ?? 0) + 1;
      restored.updatedAt = nowIso;
      store.timelinesById[restored.timelineId] = restored;

      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: restored.timelineId,
        sourceDecisionId: null,
        sourceEventId: null,
        action: 'recover_timeline_snapshot',
        reason: `Phục hồi trạng thái từ ảnh chụp "${snap.label}" (lịch sử quyết định vẫn được giữ nguyên).`,
        nowIso,
      });
      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return { ok: true, data: restored };
    });
  }

  previewTimelineMerge(
    store: DestinyTimelineStore,
    sourceTimelineId: string,
    targetTimelineId: string
  ): { ok: boolean; conflicts: TimelineMergeConflict[]; error?: string } {
    const src = store.timelinesById[sourceTimelineId];
    const dst = store.timelinesById[targetTimelineId];
    if (!src || !dst) return { ok: false, conflicts: [], error: 'Thiếu dòng thời gian nguồn hoặc đích.' };
    if (src.timelineId === dst.timelineId) {
      return { ok: false, conflicts: [], error: 'Không thể hợp nhất một dòng thời gian với chính nó.' };
    }

    const conflicts: TimelineMergeConflict[] = [];
    for (const [evId, srcEv] of Object.entries(src.overrides.historicalOutcomesByEventId)) {
      const dstEv = dst.overrides.historicalOutcomesByEventId[evId];
      if (dstEv && dstEv.outcomeSummary !== srcEv.outcomeSummary) {
        conflicts.push({
          conflictId: `conf_ev_${evId}`,
          entityType: 'historical_event',
          entityId: evId,
          sourceValue: srcEv.outcomeSummary,
          targetValue: dstEv.outcomeSummary,
          recommendedResolution: 'MANUAL_REVIEW',
        });
      }
    }

    for (const [fk, sv] of Object.entries(src.overrides.storyFlagsByKey)) {
      const dv = dst.overrides.storyFlagsByKey[fk];
      if (dv !== undefined && dv !== sv) {
        conflicts.push({
          conflictId: `conf_flag_${fk}`,
          entityType: 'story_flag',
          entityId: fk,
          sourceValue: String(sv),
          targetValue: String(dv),
          recommendedResolution: 'KEEP_TARGET',
        });
      }
    }

    return { ok: true, conflicts };
  }

  async applyControlledMerge(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    sourceTimelineId: string;
    targetTimelineId: string;
    confirmedByPlayer: boolean;
    preferSourceOnConflict?: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ targetBranch: TimelineBranch; conflictsResolved: number }>> {
    if (!input.confirmedByPlayer) {
      return {
        ok: false,
        error: 'Hợp nhất dòng thời gian yêu cầu xác nhận rõ ràng của người chơi.',
      };
    }

    return this.runWithLock(`dt:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(input.actorPlayerId, input.character, nowMs);
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const preview = this.previewTimelineMerge(
        store,
        input.sourceTimelineId,
        input.targetTimelineId
      );
      if (!preview.ok) return { ok: false, error: preview.error };

      const src = store.timelinesById[input.sourceTimelineId];
      const dst = store.timelinesById[input.targetTimelineId];

      // Lưu snapshot trước hợp nhất để luôn có thể phục hồi (§10.2)
      const preMergeSnap: TimelineSnapshot = {
        snapshotId: `snap_premerge_${Date.now().toString(36)}`,
        timelineId: dst.timelineId,
        checksum: computeSimpleChecksum(JSON.stringify(dst)),
        label: `Trước khi hợp nhất từ "${src.timelineName}"`,
        gameMinutes: dst.inheritedFromParentAtMinutes,
        deltaCount: dst.deltas.length,
        branchCopy: structuredClone(dst),
        createdAt: nowIso,
      };
      store.snapshots = [...store.snapshots, preMergeSnap].slice(-30);

      for (const [evId, srcEv] of Object.entries(src.overrides.historicalOutcomesByEventId)) {
        const dstEv = dst.overrides.historicalOutcomesByEventId[evId];
        if (!dstEv || input.preferSourceOnConflict) {
          dst.overrides.historicalOutcomesByEventId[evId] = structuredClone(srcEv);
        }
      }
      for (const [fk, sv] of Object.entries(src.overrides.storyFlagsByKey)) {
        if (dst.overrides.storyFlagsByKey[fk] === undefined || input.preferSourceOnConflict) {
          dst.overrides.storyFlagsByKey[fk] = sv;
        }
      }

      src.status = 'MERGED';
      src.updatedAt = nowIso;
      dst.version += 1;
      dst.updatedAt = nowIso;

      this.appendAudit(store, {
        actorId: input.actorPlayerId,
        timelineId: dst.timelineId,
        sourceDecisionId: src.originDecisionId,
        sourceEventId: src.originEventId,
        action: 'controlled_timeline_merge',
        reason: `Hợp nhất có xác nhận từ "${src.timelineName}" vào "${dst.timelineName}" (${preview.conflicts.length} xung đột được xử lý).`,
        nowIso,
      });

      store.version += 1;
      store.updatedAt = nowIso;
      const saveRes = await this.persistStoreAtomically(store);
      if (!saveRes.ok) return { ok: false, error: saveRes.error };

      return {
        ok: true,
        data: { targetBranch: dst, conflictsResolved: preview.conflicts.length },
      };
    });
  }

  /**
   * So sánh hai timeline với phân trang để tối ưu thiết bị RAM 2GB (§11.3 & §XV).
   */
  compareTimelines(
    store: DestinyTimelineStore,
    leftTimelineId: string,
    rightTimelineId: string,
    page: number = 1,
    pageSize: number = 6
  ): StorageOperationResult<TimelineComparisonResult> {
    const left = store.timelinesById[leftTimelineId];
    const right = store.timelinesById[rightTimelineId];
    if (!left || !right) {
      return { ok: false, error: 'Không tìm thấy một hoặc cả hai dòng thời gian cần so sánh.' };
    }

    const eventIds = new Set([
      ...Object.keys(left.overrides.historicalOutcomesByEventId),
      ...Object.keys(right.overrides.historicalOutcomesByEventId),
    ]);
    const diffEvents: TimelineComparisonResult['diffEvents'] = [];
    for (const id of eventIds) {
      const l = left.overrides.historicalOutcomesByEventId[id]?.outcomeSummary ?? '(Theo nguyên tác gốc)';
      const r = right.overrides.historicalOutcomesByEventId[id]?.outcomeSummary ?? '(Theo nguyên tác gốc)';
      if (l !== r) diffEvents.push({ eventId: id, leftOutcome: l, rightOutcome: r });
    }

    const charIds = new Set([
      ...Object.keys(left.overrides.characterStatusOverrides),
      ...Object.keys(right.overrides.characterStatusOverrides),
    ]);
    const diffCharacters: TimelineComparisonResult['diffCharacters'] = [];
    for (const id of charIds) {
      const l = left.overrides.characterStatusOverrides[id]?.statusNote ?? 'Trạng thái chuẩn';
      const r = right.overrides.characterStatusOverrides[id]?.statusNote ?? 'Trạng thái chuẩn';
      if (l !== r) diffCharacters.push({ characterId: id, leftStatus: l, rightStatus: r });
    }

    const npcIds = new Set([
      ...Object.keys(left.overrides.npcTimelineMemoriesByNpcId),
      ...Object.keys(right.overrides.npcTimelineMemoriesByNpcId),
    ]);
    const diffNpcMemories: TimelineComparisonResult['diffNpcMemories'] = [];
    for (const id of npcIds) {
      const lList = left.overrides.npcTimelineMemoriesByNpcId[id] ?? [];
      const rList = right.overrides.npcTimelineMemoriesByNpcId[id] ?? [];
      const lLast = lList[lList.length - 1]?.summary ?? null;
      const rLast = rList[rList.length - 1]?.summary ?? null;
      if (lList.length !== rList.length || lLast !== rLast) {
        diffNpcMemories.push({
          npcId: id,
          leftCount: lList.length,
          rightCount: rList.length,
          latestLeft: lLast,
          latestRight: rLast,
        });
      }
    }

    const pairKeys = new Set([
      ...Object.keys(left.overrides.relationshipOverridesByPair),
      ...Object.keys(right.overrides.relationshipOverridesByPair),
    ]);
    const diffRelationships: TimelineComparisonResult['diffRelationships'] = [];
    for (const pk of pairKeys) {
      const l = left.overrides.relationshipOverridesByPair[pk]?.note ?? 'Chưa biến đổi';
      const r = right.overrides.relationshipOverridesByPair[pk]?.note ?? 'Chưa biến đổi';
      if (l !== r) diffRelationships.push({ pairKey: pk, leftNote: l, rightNote: r });
    }

    const flagKeys = new Set([
      ...Object.keys(left.overrides.storyFlagsByKey),
      ...Object.keys(right.overrides.storyFlagsByKey),
    ]);
    const diffFlags: TimelineComparisonResult['diffFlags'] = [];
    for (const fk of flagKeys) {
      const l = String(left.overrides.storyFlagsByKey[fk] ?? '—');
      const r = String(right.overrides.storyFlagsByKey[fk] ?? '—');
      if (l !== r) diffFlags.push({ key: fk, leftVal: l, rightVal: r });
    }

    const safePageSize = Math.max(1, Math.min(20, pageSize));
    const totalDiffItems =
      diffEvents.length +
      diffCharacters.length +
      diffNpcMemories.length +
      diffRelationships.length +
      diffFlags.length;
    const totalPages = Math.max(1, Math.ceil(totalDiffItems / safePageSize));
    const safePage = Math.max(1, Math.min(totalPages, page));
    const start = (safePage - 1) * safePageSize;

    return {
      ok: true,
      data: {
        leftTimelineId: left.timelineId,
        leftTimelineName: left.timelineName,
        rightTimelineId: right.timelineId,
        rightTimelineName: right.timelineName,
        diffEvents: diffEvents.slice(start, start + safePageSize),
        diffCharacters: diffCharacters.slice(start, start + safePageSize),
        diffNpcMemories: diffNpcMemories.slice(start, start + safePageSize),
        diffRelationships: diffRelationships.slice(start, start + safePageSize),
        diffFlags: diffFlags.slice(start, start + safePageSize),
        page: safePage,
        pageSize: safePageSize,
        totalDiffItems,
        totalPages,
      },
    };
  }

  // ==========================================================================
  // TIMELINE CONSISTENCY VALIDATOR & PROMPT 14 READINESS (§14.4 & §XXI)
  // ==========================================================================

  validateTimelineIntegrity(store: DestinyTimelineStore): TimelineConsistencyIssue[] {
    const issues: TimelineConsistencyIssue[] = [];
    const seenIds = new Set<string>();

    for (const branch of Object.values(store.timelinesById)) {
      if (seenIds.has(branch.timelineId)) {
        issues.push({
          code: 'DUPLICATE_TIMELINE_ID',
          severity: 'blocking',
          targetId: branch.timelineId,
          message: `Trùng Timeline ID: ${branch.timelineId}`,
        });
      }
      seenIds.add(branch.timelineId);

      if (branch.parentTimelineId && !store.timelinesById[branch.parentTimelineId]) {
        issues.push({
          code: 'MISSING_PARENT_TIMELINE',
          severity: 'blocking',
          targetId: branch.timelineId,
          message: `Timeline "${branch.timelineName}" tham chiếu parentTimelineId không tồn tại: ${branch.parentTimelineId}`,
        });
      }

      // Kiểm tra vòng lặp cha-con
      const chainSeen = new Set<string>([branch.timelineId]);
      let cursor = branch.parentTimelineId;
      while (cursor) {
        if (chainSeen.has(cursor)) {
          issues.push({
            code: 'PARENT_CHILD_CYCLE',
            severity: 'blocking',
            targetId: branch.timelineId,
            message: `Phát hiện vòng lặp cha-con tại Timeline ${branch.timelineId}`,
          });
          break;
        }
        chainSeen.add(cursor);
        cursor = store.timelinesById[cursor]?.parentTimelineId ?? null;
      }

      // Kiểm tra Canon Strict violation
      if (branch.compatibilityMode === 'CANON_STRICT') {
        for (const evId of Object.keys(branch.overrides.historicalOutcomesByEventId)) {
          if (LOCKED_STRICT_CANON_EVENTS.has(evId)) {
            issues.push({
              code: 'CANON_MUTATION_VIOLATION',
              severity: 'blocking',
              targetId: `${branch.timelineId}:${evId}`,
              message: `Sự kiện bị khóa CANON_STRICT (${evId}) đã bị ghi đè.`,
            });
          }
        }
      }
    }

    return issues;
  }

  exportPrompt14PastLivesSeed(
    character: WizardCharacter,
    store: DestinyTimelineStore,
    nowIso: string = new Date().toISOString()
  ): Prompt14PastLivesSeed {
    const activeBranch = store.timelinesById[store.activeTimelineId];
    const destiny = store.destinyByTimelineId[store.activeTimelineId];
    const achievedDestinies = destiny
      ? Object.values(destiny.pathsById)
          .filter((p) => p.status === 'ACHIEVED' || p.status === 'ACTIVE')
          .map((p) => p.title)
      : [];

    const unresolvedChainIds = Object.values(store.consequenceChainsById)
      .filter((c) => c.completionState === 'ACTIVE')
      .map((c) => c.chainId);

    const familyNotes = Object.values(activeBranch?.overrides.organizationOverridesById ?? {}).map(
      (o) => `${o.orgId}: ${o.postureNote}`
    );
    if (character.secrets.familySecret.text) {
      familyNotes.push(`Bí mật huyết thống tiền kiếp: ${character.secrets.familySecret.text}`);
    }

    return {
      schemaVersion: 1,
      pastLifeIdentity: {
        characterId: character.identity.characterId,
        fullName: character.identity.fullName,
        bloodlineLabel: character.background.magicLineage,
        eraId: 'era_modern_hogwarts_1991',
        finalTimelineId: store.activeTimelineId,
      },
      previousLifeSummary: `${character.identity.fullName} đã đưa ra ${store.majorDecisions.length} quyết định trọng đại trên dòng thời gian "${activeBranch?.timelineName || 'Gốc'}".`,
      achievedDestinies,
      unresolvedConsequenceChainIds: unresolvedChainIds,
      majorDivergenceIds: store.divergences.map((d) => d.divergenceId),
      previousTimelineConnections: Object.values(store.timelinesById).map((t) => ({
        timelineId: t.timelineId,
        timelineName: t.timelineName,
        divergenceLevel: t.divergenceLevel,
      })),
      bloodlineAndFamilyLegacy: familyNotes,
      historicalInfluenceMarks: Object.values(
        activeBranch?.overrides.historicalOutcomesByEventId ?? {}
      ).map((h) => `${h.eventId}: ${h.outcomeSummary}`),
      memoriesCarryOverHints: store.majorDecisions
        .slice(-5)
        .map((d) => `Ký ức lựa chọn: ${d.selectedChoiceLabel}`),
      reincarnationHookReady: true,
      generatedAt: nowIso,
    };
  }

  // ==========================================================================
  // DASHBOARD SNAPSHOT & OPTIONAL AI INTELLIGENCE (§XI & §XII)
  // ==========================================================================

  private buildDashboardSnapshot(
    character: WizardCharacter,
    store: DestinyTimelineStore
  ): StorageOperationResult<DestinyTimelineDashboardSnapshot> {
    const active = store.timelinesById[store.activeTimelineId];
    const parent = active.parentTimelineId ? (store.timelinesById[active.parentTimelineId] ?? null) : null;
    const allTimelines = Object.values(store.timelinesById);
    const destinyProfile = store.destinyByTimelineId[active.timelineId];
    const possibilities = store.possibilitiesByTimelineId[active.timelineId] ?? [];
    const activeChains = Object.values(store.consequenceChainsById).filter(
      (c) => c.branchReferenceTimelineId === active.timelineId && c.completionState === 'ACTIVE'
    );
    const completedChainsCount = Object.values(store.consequenceChainsById).filter(
      (c) => c.branchReferenceTimelineId === active.timelineId && c.completionState === 'COMPLETED'
    ).length;

    return {
      ok: true,
      data: {
        characterId: character.identity.characterId,
        characterName: character.identity.fullName,
        activeTimeline: active,
        parentTimeline: parent,
        allTimelines,
        activeBranchesCount: allTimelines.filter((t) => t.status === 'ACTIVE').length,
        archivedBranchesCount: allTimelines.filter((t) => t.status === 'ARCHIVED').length,
        destinyProfile,
        possibilities,
        activeChains,
        completedChainsCount,
        habits: Object.values(store.habitsByKey),
        recentMajorDecisions: store.majorDecisions.slice(-10).reverse(),
        divergencesInActiveTimeline: store.divergences.filter(
          (d) => d.timelineId === active.timelineId
        ),
        snapshotsCount: store.snapshots.length,
        consistencyIssues: this.validateTimelineIntegrity(store),
        prompt14SeedPreview: this.exportPrompt14PastLivesSeed(character, store),
        canonProtectionOk: true,
      },
    };
  }

  async getDashboardSnapshot(
    actorPlayerId: string,
    character: WizardCharacter,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<DestinyTimelineDashboardSnapshot>> {
    const loaded = await this.loadStore(actorPlayerId, character, nowMs);
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    return this.buildDashboardSnapshot(character, loaded.data);
  }

  /**
   * AI chỉ đóng vai trò mô tả/phân tích xu hướng vận mệnh và trạng thái hậu rẽ nhánh (§12):
   * - Không bao giờ tự tạo nhánh, sửa Canon hay ép số phận nhân vật.
   * - Tự động dùng văn bản quy tắc nội bộ khi không có AI key hoặc lỗi kết nối.
   */
  async generateOptionalDestinyAndTimelineInsight(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    allowAICall: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ text: string; usedAI: boolean }>> {
    const snapRes = await this.getDashboardSnapshot(
      input.actorPlayerId,
      input.character,
      input.nowMs
    );
    if (!snapRes.ok || !snapRes.data) return { ok: false, error: snapRes.error };

    const snap = snapRes.data;
    const primary = snap.destinyProfile.currentPrimaryDirectionId
      ? snap.destinyProfile.pathsById[snap.destinyProfile.currentPrimaryDirectionId]
      : null;

    const fallbackText =
      `Trên dòng thời gian "${snap.activeTimeline.timelineName}" (Phân nhánh cấp ${snap.activeTimeline.divergenceLevel}), ` +
      `${input.character.identity.fullName} đang nghiêng về hướng "${primary?.title ?? 'Tự do khám phá'}" ` +
      `với ${snap.recentMajorDecisions.length} quyết định lớn và ${snap.activeChains.length} chuỗi hậu quả đang vận hành. ` +
      `Mọi lựa chọn tiếp theo hoàn toàn do bạn quyết định.`;

    const cacheKey = `${input.character.identity.characterId}:${snap.activeTimeline.timelineId}:${snap.activeTimeline.version}:${snap.destinyProfile.currentPrimaryDirectionId ?? 'none'}`;
    if (!input.allowAICall) {
      return { ok: true, data: { text: fallbackText, usedAI: false } };
    }
    const cached = this.aiReflectionCache.get(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }

    try {
      const prompt = [
        `Hãy viết 2-3 câu văn phong tiểu thuyết phép thuật tiếng Việt tóm tắt triển vọng vận mệnh và bầu không khí thế giới hiện tại (KHÔNG tự ý quyết định thay người chơi).`,
        `Nhân vật: ${input.character.identity.fullName}`,
        `Dòng thời gian: ${snap.activeTimeline.timelineName} (Cấp rẽ nhánh ${snap.activeTimeline.divergenceLevel})`,
        `Định hướng hiện tại (tùy chọn): ${primary?.title ?? 'Chưa chọn'}`,
        `Trả về đúng JSON: {"reflection":"..."}`,
      ].join('\n');

      const aiRes = await this.aiManager.execute({
        playerId: input.actorPlayerId,
        taskType: 'standard_ai',
        prompt,
        dedupeKey: `dt_ai_${cacheKey}`,
        maxOutputTokens: 220,
      });

      if (aiRes.ok && aiRes.text) {
        const cleaned = aiRes.text.replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(cleaned) as { reflection?: string };
        if (parsed.reflection && parsed.reflection.trim().length >= 12) {
          const out = { text: parsed.reflection.trim(), usedAI: true };
          this.aiReflectionCache.set(cacheKey, out);
          return { ok: true, data: out };
        }
      }
    } catch {
      // Fallback an toàn về mô tả quy tắc nội bộ
    }

    return { ok: true, data: { text: fallbackText, usedAI: false } };
  }
}
