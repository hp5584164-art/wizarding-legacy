import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { LoreEngine } from '../lore/loreEngine';
import type { NPCManager } from '../npc/npcManager';
import type { ProgressionManager } from '../progression/progressionManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { WizardCharacter } from '../types/character';
import type { WorldManager } from '../world/worldManager';
import type {
  ConsequenceExecutionRecord,
  PersonalStoryStoreV2,
  StoryConsequenceDefinition,
  StoryFlagRecord,
  StoryFlagScope,
  WorldStoryStateStore,
} from '../types/canonStory';
import type { EventEngine } from './eventEngine';
import { makeCompositeFlagKey, resolveFlagValue } from './storyConsistency';

export interface ConsequenceEngineDeps {
  worldManager: WorldManager;
  progressionManager: ProgressionManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  eventEngine: EventEngine;
  livingWorldEngine?: LivingWorldEngine;
  loreEngine?: LoreEngine;
}

export class ConsequenceEngine {
  private readonly deps: ConsequenceEngineDeps;

  constructor(deps: ConsequenceEngineDeps) {
    this.deps = deps;
  }

  /**
   * Kiểm tra xem consequence có được phép áp dụng không (chống trùng idempotency & xung đột conflictGroupKey).
   */
  canQueueOrApplyConsequence(input: {
    consequence: StoryConsequenceDefinition;
    idempotencyKey: string;
    personalStore: PersonalStoryStoreV2;
  }): { ok: boolean; reason?: string } {
    const alreadyExact = input.personalStore.consequenceExecutions.some(
      (ex) => ex.idempotencyKey === input.idempotencyKey
    );
    if (alreadyExact) {
      return { ok: false, reason: 'Hậu quả đã được xử lý trước đó (idempotency).' };
    }

    if (input.consequence.conflictGroupKey) {
      const conflicting = input.personalStore.consequenceExecutions.find(
        (ex) =>
          ex.conflictGroupKey === input.consequence.conflictGroupKey &&
          ex.displayState !== 'ROLLED_BACK' &&
          ex.consequenceId !== input.consequence.consequenceId &&
          ex.priority > input.consequence.priority
      );
      if (conflicting) {
        return {
          ok: false,
          reason: `Bị ghi đè bởi hậu quả ưu tiên cao hơn (${conflicting.consequenceId}).`,
        };
      }
    }

    return { ok: true };
  }

  /**
   * Tạo bản ghi và xử lý hậu quả ngay lập tức hoặc đưa vào hàng đợi Delayed/Conditional.
   */
  async processChoiceConsequences(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    storylineId: string;
    choiceId: string;
    idempotencyBase: string;
    consequences: StoryConsequenceDefinition[];
    personalStore: PersonalStoryStoreV2;
    worldStore: WorldStoryStateStore;
    gameMinutes: number;
    nowMs: number;
    isWorldScope: boolean;
  }): Promise<{
    immediateSummaries: string[];
    executionRecords: ConsequenceExecutionRecord[];
  }> {
    const immediateSummaries: string[] = [];
    const executionRecords: ConsequenceExecutionRecord[] = [];
    const ordered = [...input.consequences].sort((a, b) => b.priority - a.priority);

    for (const cons of ordered) {
      const execIdem = `${input.idempotencyBase}::${cons.consequenceId}`;
      const check = this.canQueueOrApplyConsequence({
        consequence: cons,
        idempotencyKey: execIdem,
        personalStore: input.personalStore,
      });
      if (!check.ok) {
        continue;
      }

      const delay = Math.max(0, cons.delayGameMinutes ?? 0);
      const triggerAt = input.gameMinutes + delay;
      const expiresAt =
        typeof cons.expiresAfterGameMinutes === 'number' && cons.expiresAfterGameMinutes > 0
          ? triggerAt + cons.expiresAfterGameMinutes
          : null;

      // Kiểm tra điều kiện cho CONDITIONAL
      const conditionMet = this.checkActivationCondition(
        cons,
        input.personalStore,
        input.worldStore
      );

      if (delay > 0 || (cons.category === 'CONDITIONAL' && !conditionMet)) {
        const pendingRec: ConsequenceExecutionRecord = {
          executionId: `cex_${input.gameMinutes}_${Math.random().toString(36).slice(2, 7)}`,
          idempotencyKey: execIdem,
          consequenceId: cons.consequenceId,
          storylineId: input.storylineId,
          choiceId: input.choiceId,
          category: cons.category,
          displayState: 'PENDING',
          isPermanent: cons.isPermanent,
          reversible: cons.reversible,
          conflictGroupKey: cons.conflictGroupKey,
          priority: cons.priority,
          triggerAtGameMinutes: triggerAt,
          expiresAtGameMinutes: expiresAt,
          manifestedAtGameMinutes: null,
          rolledBackAtGameMinutes: null,
          hiddenUntilManifested: Boolean(cons.hiddenUntilManifested),
          publicDescription: cons.publicDescription,
          verifiableCause: cons.verifiableCause,
          definitionSnapshot: cons,
        };
        input.personalStore.consequenceExecutions.push(pendingRec);
        executionRecords.push(pendingRec);
        continue;
      }

      const applied = await this.executeConsequenceNow({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        storylineId: input.storylineId,
        choiceId: input.choiceId,
        idempotencyKey: execIdem,
        consequence: cons,
        personalStore: input.personalStore,
        worldStore: input.worldStore,
        gameMinutes: input.gameMinutes,
        nowMs: input.nowMs,
        expiresAtGameMinutes: expiresAt,
        isWorldScope: input.isWorldScope,
      });

      executionRecords.push(applied.record);
      immediateSummaries.push(...applied.summaries);
    }

    return { immediateSummaries, executionRecords };
  }

  /**
   * Đánh giá các hậu quả Delayed/Conditional tới hạn hoặc Temporary đã hết hạn (0 AI call).
   */
  async evaluatePendingAndExpiring(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    personalStore: PersonalStoryStoreV2;
    worldStore: WorldStoryStateStore;
    gameMinutes: number;
    nowMs: number;
    isWorldScope: boolean;
  }): Promise<{ manifestedCount: number; rolledBackCount: number }> {
    let manifestedCount = 0;
    let rolledBackCount = 0;

    for (const rec of input.personalStore.consequenceExecutions) {
      if (rec.displayState === 'PENDING') {
        if (input.gameMinutes < rec.triggerAtGameMinutes) continue;
        const condOk = this.checkActivationCondition(
          rec.definitionSnapshot,
          input.personalStore,
          input.worldStore
        );
        if (!condOk) continue;

        const applied = await this.executeConsequenceNow({
          actorPlayerId: input.actorPlayerId,
          character: input.character,
          storylineId: rec.storylineId,
          choiceId: rec.choiceId,
          idempotencyKey: rec.idempotencyKey,
          consequence: rec.definitionSnapshot,
          personalStore: input.personalStore,
          worldStore: input.worldStore,
          gameMinutes: input.gameMinutes,
          nowMs: input.nowMs,
          expiresAtGameMinutes: rec.expiresAtGameMinutes,
          isWorldScope: input.isWorldScope,
          existingRecordToUpdate: rec,
        });
        if (applied.record.displayState !== 'PENDING') {
          manifestedCount += 1;
        }
      } else if (
        rec.displayState === 'ACTIVE' &&
        rec.reversible &&
        rec.expiresAtGameMinutes !== null &&
        input.gameMinutes >= rec.expiresAtGameMinutes
      ) {
        const rbOk = this.rollbackRecord(rec, input.personalStore, input.worldStore, input.gameMinutes);
        if (rbOk) {
          rolledBackCount += 1;
        }
      }
    }

    return { manifestedCount, rolledBackCount };
  }

  rollbackRecord(
    rec: ConsequenceExecutionRecord,
    personalStore: PersonalStoryStoreV2,
    worldStore: WorldStoryStateStore,
    gameMinutes: number
  ): boolean {
    if (!rec.reversible || rec.isPermanent || rec.displayState === 'ROLLED_BACK') {
      return false;
    }

    if (rec.rollbackData?.previousFlags) {
      for (const prev of rec.rollbackData.previousFlags) {
        if (prev.scope === 'WORLD_SCOPE') {
          if (prev.prevValue === null) {
            delete worldStore.flagsByKey[prev.key];
          } else if (worldStore.flagsByKey[prev.key]) {
            worldStore.flagsByKey[prev.key].value = prev.prevValue;
          }
        } else if (prev.scope === 'TIMELINE_SCOPE') {
          if (prev.prevValue === null) {
            delete worldStore.timelineFlagsByKey[prev.key];
          } else if (worldStore.timelineFlagsByKey[prev.key]) {
            worldStore.timelineFlagsByKey[prev.key].value = prev.prevValue;
          }
        } else {
          const cKey = makeCompositeFlagKey(prev.scope, prev.key);
          if (prev.prevValue === null) {
            delete personalStore.flagsByCompositeKey[cKey];
          } else if (personalStore.flagsByCompositeKey[cKey]) {
            personalStore.flagsByCompositeKey[cKey].value = prev.prevValue;
          }
        }
      }
    }

    rec.displayState = 'ROLLED_BACK';
    rec.rolledBackAtGameMinutes = gameMinutes;
    return true;
  }

  private checkActivationCondition(
    cons: StoryConsequenceDefinition,
    personalStore: PersonalStoryStoreV2,
    worldStore: WorldStoryStateStore
  ): boolean {
    if (!cons.activationCondition) return true;
    if (cons.activationCondition.requiredFlags) {
      for (const fc of cons.activationCondition.requiredFlags) {
        const actual = resolveFlagValue(fc.scope, fc.key, personalStore, worldStore);
        if (actual !== fc.expectedValue) return false;
      }
    }
    if (cons.activationCondition.minAccumulatedScore) {
      const score =
        personalStore.cumulativeScores[cons.activationCondition.minAccumulatedScore.key] ?? 0;
      if (score < cons.activationCondition.minAccumulatedScore.min) return false;
    }
    return true;
  }

  private async executeConsequenceNow(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    storylineId: string;
    choiceId: string;
    idempotencyKey: string;
    consequence: StoryConsequenceDefinition;
    personalStore: PersonalStoryStoreV2;
    worldStore: WorldStoryStateStore;
    gameMinutes: number;
    nowMs: number;
    expiresAtGameMinutes: number | null;
    isWorldScope: boolean;
    existingRecordToUpdate?: ConsequenceExecutionRecord;
  }): Promise<{ record: ConsequenceExecutionRecord; summaries: string[] }> {
    const c = input.consequence;
    const summaries: string[] = [c.publicDescription];
    const previousFlags: Array<{
      scope: StoryFlagScope;
      key: string;
      prevValue: string | number | boolean | null;
    }> = [];

    // 1. Set Scoped Flags
    if (c.setFlags) {
      const nowIso = new Date(input.nowMs).toISOString();
      for (const sf of c.setFlags) {
        // Không cho phép tuyến PERSONAL_STORY ghi đè WORLD_SCOPE nếu không được đánh dấu WORLD_FORKABLE / world scope
        if (sf.scope === 'WORLD_SCOPE' && !input.isWorldScope && !c.worldHistoryNote) {
          // Vẫn ghi vào CHARACTER_SCOPE để cô lập nhân vật khi không phải world_forkable/world_story
          const cKey = makeCompositeFlagKey('CHARACTER_SCOPE', sf.key);
          previousFlags.push({
            scope: 'CHARACTER_SCOPE',
            key: sf.key,
            prevValue: input.personalStore.flagsByCompositeKey[cKey]?.value ?? null,
          });
          input.personalStore.flagsByCompositeKey[cKey] = {
            scope: 'CHARACTER_SCOPE',
            key: sf.key,
            value: sf.value,
            sourceStorylineId: input.storylineId,
            sourceChoiceId: input.choiceId,
            updatedAtGameMinutes: input.gameMinutes,
            updatedAtIso: nowIso,
          };
          continue;
        }

        const record: StoryFlagRecord = {
          scope: sf.scope,
          key: sf.key,
          value: sf.value,
          sourceStorylineId: input.storylineId,
          sourceChoiceId: input.choiceId,
          updatedAtGameMinutes: input.gameMinutes,
          updatedAtIso: nowIso,
        };

        if (sf.scope === 'WORLD_SCOPE') {
          previousFlags.push({
            scope: sf.scope,
            key: sf.key,
            prevValue: input.worldStore.flagsByKey[sf.key]?.value ?? null,
          });
          input.worldStore.flagsByKey[sf.key] = record;
        } else if (sf.scope === 'TIMELINE_SCOPE') {
          previousFlags.push({
            scope: sf.scope,
            key: sf.key,
            prevValue: input.worldStore.timelineFlagsByKey[sf.key]?.value ?? null,
          });
          input.worldStore.timelineFlagsByKey[sf.key] = record;
        } else {
          const cKey = makeCompositeFlagKey(sf.scope, sf.key);
          previousFlags.push({
            scope: sf.scope,
            key: sf.key,
            prevValue: input.personalStore.flagsByCompositeKey[cKey]?.value ?? null,
          });
          input.personalStore.flagsByCompositeKey[cKey] = record;
        }
      }
    }

    // 2. Cumulative score tracking
    if (c.cumulativeIncrement) {
      const cur = input.personalStore.cumulativeScores[c.cumulativeIncrement.key] ?? 0;
      const next = cur + c.cumulativeIncrement.delta;
      input.personalStore.cumulativeScores[c.cumulativeIncrement.key] = next;
      if (cur < c.cumulativeIncrement.threshold && next >= c.cumulativeIncrement.threshold) {
        summaries.push(c.cumulativeIncrement.thresholdMessage);
      }
    }

    // 3. Đồng bộ EventEngine store (items, reputation, quests)
    const evPersonalRes = await this.deps.eventEngine.loadPersonalStoryStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      input.gameMinutes
    );
    if (evPersonalRes.ok && evPersonalRes.data) {
      const evStore = evPersonalRes.data;
      let evDirty = false;
      if (typeof c.reputationDelta === 'number' && c.reputationDelta !== 0) {
        evStore.reputation = Math.max(-100, Math.min(100, evStore.reputation + c.reputationDelta));
        evStore.playerFlags.reputation = evStore.reputation;
        evDirty = true;
      }
      if (c.grantItems) {
        for (const item of c.grantItems) {
          if (!evStore.inventoryItems.includes(item)) {
            evStore.inventoryItems.push(item);
            evDirty = true;
          }
        }
      }
      if (c.consumeItems) {
        evStore.inventoryItems = evStore.inventoryItems.filter((it) => !c.consumeItems?.includes(it));
        evDirty = true;
      }
      if (c.questAction) {
        const q = evStore.questsById[c.questAction.questId];
        if (q) {
          if (c.questAction.kind === 'unlock' && q.status === 'locked') {
            q.status = 'active';
            q.startedAtGameMinutes = input.gameMinutes;
            evDirty = true;
          } else if (
            c.questAction.kind === 'advance' &&
            c.questAction.objectiveId &&
            !q.completedObjectiveIds.includes(c.questAction.objectiveId)
          ) {
            if (q.status === 'locked' || q.status === 'available') {
              q.status = 'active';
              q.startedAtGameMinutes = input.gameMinutes;
            }
            q.completedObjectiveIds.push(c.questAction.objectiveId);
            evDirty = true;
          } else if (c.questAction.kind === 'complete' && q.status !== 'completed') {
            q.status = 'completed';
            q.resolvedAtGameMinutes = input.gameMinutes;
            q.resolutionWay = c.publicDescription;
            evDirty = true;
          } else if (c.questAction.kind === 'fail' && q.status !== 'failed') {
            q.status = 'failed';
            q.resolvedAtGameMinutes = input.gameMinutes;
            q.resolutionWay = c.publicDescription;
            evDirty = true;
          }
        }
      }
      if (evDirty) {
        evStore.updatedAt = new Date(input.nowMs).toISOString();
        await this.deps.eventEngine.savePersonalStoryStoreDirect(evStore);
      }
    }

    // 4. Progression XP & Attribute delta
    if (c.progressionXp) {
      await this.deps.progressionManager.grantSkillExperience(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        c.progressionXp.skillId,
        c.progressionXp.amount,
        c.progressionXp.reason,
        'life_event'
      );
    }

    if (c.attributeDelta) {
      await this.deps.progressionManager.applyStatChange(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        {
          targetType: 'attribute',
          key: c.attributeDelta.attribute,
          rawDelta: c.attributeDelta.delta,
          reason: c.attributeDelta.reason,
          source: 'life_event',
        }
      );
    }

    // 5. Relationship & NPC Memory
    if (c.relationshipDeltas) {
      const npcProfiles = await this.deps.npcManager.listStaticProfiles();
      const npcMap = new Map(npcProfiles.map((n) => [n.npcId, n]));
      const targetLocationId = c.locationStatusNote?.locationId ?? 'loc_acad_great_hall';
      for (const rd of c.relationshipDeltas) {
        const npcProfile = npcMap.get(rd.npcId);
        if (!npcProfile) continue;
        const emotionAfter =
          (rd.emotionAfter as import('../types/npc').NPCEmotionType | undefined) ?? 'Bình tĩnh';
        await this.deps.relationshipManager.applyStoryConsequenceToPair({
          actorPlayerId: input.actorPlayerId,
          ownerPlayerId: input.character.identity.ownerPlayerId,
          character: input.character,
          npc: npcProfile,
          deltas: rd.deltas,
          memorySummary: rd.memorySummary,
          eventId: input.storylineId,
          locationId: targetLocationId,
          gameMinutes: input.gameMinutes,
          verification: 'direct_witness',
          emotionAtTime: emotionAfter,
        });
        await this.deps.npcManager.recordStoryEventOutcomeForNpc({
          npcId: rd.npcId,
          characterId: input.character.identity.characterId,
          characterName: input.character.identity.fullName,
          locationId: targetLocationId,
          summary: rd.memorySummary,
          emotionAfter,
          valenceDelta: (rd.deltas.affection ?? 0) + (rd.deltas.trust ?? 0),
          gameMinutes: input.gameMinutes,
        });
      }
    }

    // 6. World locations & Living World
    if (c.unlockLocationIds) {
      for (const locId of c.unlockLocationIds) {
        await this.deps.worldManager.unlockLocationByStory(
          input.actorPlayerId,
          input.character,
          locId,
          c.publicDescription,
          input.nowMs
        );
      }
    }

    if (c.locationStatusNote && this.deps.livingWorldEngine) {
      await this.deps.livingWorldEngine.applyStoryDecisionImpact({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        eventId: input.storylineId,
        choiceId: input.choiceId,
        scope: input.isWorldScope ? 'shared_world' : 'personal',
        locationId: c.locationStatusNote.locationId,
        participants: [],
        summary: c.locationStatusNote.statusNote,
        reputationDelta: c.reputationDelta ?? 0,
        gameMinutes: input.gameMinutes,
        nowMs: input.nowMs,
      });
    }

    // 7. Lore Discovery / History Revision hook
    if (c.loreUnlockEntryIds && this.deps.loreEngine) {
      for (const entityId of c.loreUnlockEntryIds) {
        await this.deps.loreEngine.discoverLore({
          actorPlayerId: input.actorPlayerId,
          character: input.character,
          entityId,
          method: 'complete_investigation',
          sourceId: input.storylineId,
          note: c.publicDescription,
        });
      }
    }

    // 8. Destiny Seed (Prompt 13 prep)
    if (c.destinySeed) {
      const exists = input.personalStore.destinyThreadPool.some(
        (d) => d.threadId === c.destinySeed?.threadId
      );
      if (!exists) {
        input.personalStore.destinyThreadPool.push(c.destinySeed);
      }
    }

    const displayState = c.reversible && !c.isPermanent ? 'ACTIVE' : 'RESOLVED';

    if (input.existingRecordToUpdate) {
      input.existingRecordToUpdate.displayState = displayState;
      input.existingRecordToUpdate.manifestedAtGameMinutes = input.gameMinutes;
      input.existingRecordToUpdate.hiddenUntilManifested = false;
      input.existingRecordToUpdate.rollbackData = {
        previousFlags,
        previousReputationDelta: c.reputationDelta,
      };
      return { record: input.existingRecordToUpdate, summaries };
    }

    const record: ConsequenceExecutionRecord = {
      executionId: `cex_${input.gameMinutes}_${Math.random().toString(36).slice(2, 7)}`,
      idempotencyKey: input.idempotencyKey,
      consequenceId: c.consequenceId,
      storylineId: input.storylineId,
      choiceId: input.choiceId,
      category: c.category,
      displayState,
      isPermanent: c.isPermanent,
      reversible: c.reversible,
      conflictGroupKey: c.conflictGroupKey,
      priority: c.priority,
      triggerAtGameMinutes: input.gameMinutes,
      expiresAtGameMinutes: input.expiresAtGameMinutes,
      manifestedAtGameMinutes: input.gameMinutes,
      rolledBackAtGameMinutes: null,
      hiddenUntilManifested: false,
      publicDescription: c.publicDescription,
      verifiableCause: c.verifiableCause,
      rollbackData: {
        previousFlags,
        previousReputationDelta: c.reputationDelta,
      },
      definitionSnapshot: c,
    };

    input.personalStore.consequenceExecutions.push(record);
    return { record, summaries };
  }
}
