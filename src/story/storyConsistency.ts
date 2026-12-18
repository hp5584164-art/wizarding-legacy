import { INITIAL_ERAS, INITIAL_HISTORICAL_EVENTS, INITIAL_LORE_ENTRIES } from '../lore/loreCatalog';
import { QUEST_CATALOG } from './storyCatalog';
import { getLocationById } from '../world/worldCatalog';
import { WORLD_TIME_CONFIG } from '../world/worldTimeWeather';
import type { WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import type { DirectionalRelationshipRecord } from '../types/relationship';
import type {
  ConsequenceExecutionRecord,
  PersonalStoryStoreV2,
  StoryConsistencyIssue,
  StoryFlagRecord,
  StoryFlagScope,
  StorylineDefinition,
  StoryRequirementSpec,
  WorldStoryStateStore,
} from '../types/canonStory';

export interface StoryRequirementContext {
  character: WizardCharacter;
  characterAge: number;
  currentEraId: string;
  currentLocationId: string;
  progression: CharacterProgression | null;
  inventoryItems: string[];
  personalStore: PersonalStoryStoreV2;
  worldStore: WorldStoryStateStore;
  relationshipsByNpcId: Record<string, DirectionalRelationshipRecord>;
}

export function makeCompositeFlagKey(scope: StoryFlagScope, key: string): string {
  return `${scope}::${key}`;
}

export function computeCharacterCurrentAge(
  character: WizardCharacter,
  totalGameMinutes: number
): number {
  const minutesPerYear =
    WORLD_TIME_CONFIG.DAYS_PER_MONTH * WORLD_TIME_CONFIG.MONTHS_PER_YEAR * 24 * 60;
  const elapsedYears = Math.max(0, Math.floor(totalGameMinutes / minutesPerYear));
  return character.identity.startingAge + elapsedYears;
}

export function resolveFlagValue(
  scope: StoryFlagScope,
  key: string,
  personalStore: PersonalStoryStoreV2,
  worldStore: WorldStoryStateStore
): string | number | boolean | undefined {
  if (scope === 'WORLD_SCOPE') {
    return worldStore.flagsByKey[key]?.value;
  }
  if (scope === 'TIMELINE_SCOPE') {
    return (
      worldStore.timelineFlagsByKey[key]?.value ??
      personalStore.flagsByCompositeKey[makeCompositeFlagKey(scope, key)]?.value
    );
  }
  return personalStore.flagsByCompositeKey[makeCompositeFlagKey(scope, key)]?.value;
}

export function evaluateStoryRequirements(
  req: StoryRequirementSpec | undefined,
  ctx: StoryRequirementContext
): { met: boolean; reason: string | null } {
  if (!req) {
    return { met: true, reason: null };
  }

  if (typeof req.minAge === 'number' && ctx.characterAge < req.minAge) {
    return {
      met: false,
      reason: req.blockedReasonHint || `Nhân vật cần tối thiểu ${req.minAge} tuổi.`,
    };
  }

  if (typeof req.maxAge === 'number' && ctx.characterAge > req.maxAge) {
    return {
      met: false,
      reason: req.blockedReasonHint || `Nhân vật đã vượt quá độ tuổi yêu cầu (${req.maxAge}).`,
    };
  }

  if (req.requiredEraIds && req.requiredEraIds.length > 0) {
    if (!req.requiredEraIds.includes(ctx.currentEraId)) {
      return {
        met: false,
        reason: req.blockedReasonHint || 'Chưa ở đúng Kỷ Nguyên lịch sử yêu cầu.',
      };
    }
  }

  if (req.requiredLocationIds && req.requiredLocationIds.length > 0) {
    if (!req.requiredLocationIds.includes(ctx.currentLocationId)) {
      return {
        met: false,
        reason: req.blockedReasonHint || 'Nhân vật chưa có mặt tại địa điểm yêu cầu.',
      };
    }
  }

  if (req.requiredAttributes && ctx.progression) {
    for (const [attrKey, minVal] of Object.entries(req.requiredAttributes)) {
      const val =
        ctx.progression.attributes[attrKey as keyof typeof ctx.progression.attributes]
          ?.currentValue ?? 0;
      if (typeof minVal === 'number' && val < minVal) {
        return {
          met: false,
          reason:
            req.blockedReasonHint || `Chỉ số ${attrKey} cần tối thiểu ${minVal} (hiện tại ${val}).`,
        };
      }
    }
  }

  if (req.requiredMagicCapabilities && ctx.progression) {
    for (const [capKey, minVal] of Object.entries(req.requiredMagicCapabilities)) {
      const val =
        ctx.progression.magicCapabilities[
          capKey as keyof typeof ctx.progression.magicCapabilities
        ]?.currentValue ?? 0;
      if (typeof minVal === 'number' && val < minVal) {
        return {
          met: false,
          reason:
            req.blockedReasonHint ||
            `Năng lực phép thuật ${capKey} cần tối thiểu ${minVal} (hiện tại ${val}).`,
        };
      }
    }
  }

  if (req.requiredSkills && req.requiredSkills.length > 0) {
    for (const skReq of req.requiredSkills) {
      const found = ctx.progression?.skills.find((s) => s.skillId === skReq.skillId);
      if (!found || !found.unlocked || found.level < skReq.minLevel) {
        return {
          met: false,
          reason:
            req.blockedReasonHint ||
            `Cần mở khóa và luyện kỹ năng ${skReq.skillId} đạt cấp ${skReq.minLevel}.`,
        };
      }
    }
  }

  if (req.requiredItems && req.requiredItems.length > 0) {
    for (const itemId of req.requiredItems) {
      if (!ctx.inventoryItems.includes(itemId)) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Thiếu vật phẩm cốt truyện: ${itemId}.`,
        };
      }
    }
  }

  if (req.requiredFlags && req.requiredFlags.length > 0) {
    for (const fc of req.requiredFlags) {
      const actual = resolveFlagValue(fc.scope, fc.key, ctx.personalStore, ctx.worldStore);
      if (actual !== fc.expectedValue) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Chưa đáp ứng cờ trạng thái ${fc.key}.`,
        };
      }
    }
  }

  if (req.forbiddenFlags && req.forbiddenFlags.length > 0) {
    for (const ff of req.forbiddenFlags) {
      const actual = resolveFlagValue(ff.scope, ff.key, ctx.personalStore, ctx.worldStore);
      if (actual === ff.forbiddenValue) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Xung đột trạng thái hiện tại (${ff.key}).`,
        };
      }
    }
  }

  if (req.requiredMinRelationship && req.requiredMinRelationship.length > 0) {
    for (const rr of req.requiredMinRelationship) {
      const rec = ctx.relationshipsByNpcId[rr.npcId];
      if (!rec) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Chưa có quan hệ với nhân vật ${rr.npcId}.`,
        };
      }
      if (typeof rr.trust === 'number' && rec.metrics.trust < rr.trust) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Cần độ tin cậy với NPC đạt tối thiểu ${rr.trust}.`,
        };
      }
      if (typeof rr.affection === 'number' && rec.metrics.affection < rr.affection) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Cần thiện cảm với NPC đạt tối thiểu ${rr.affection}.`,
        };
      }
      if (typeof rr.respect === 'number' && rec.metrics.respect < rr.respect) {
        return {
          met: false,
          reason: req.blockedReasonHint || `Cần sự tôn trọng với NPC đạt tối thiểu ${rr.respect}.`,
        };
      }
    }
  }

  return { met: true, reason: null };
}

/**
 * Kiểm tra tính nhất quán toàn cục của Storylines + World + Timeline + Consequence (§XV.1 & §XVIII):
 * - Era hợp lệ, không nhảy thời gian sai kỷ nguyên.
 * - Tuổi nhân vật đáp ứng điều kiện chương.
 * - Địa điểm & NPC tồn tại, không có tham chiếu mồ côi.
 * - Không xung đột hậu quả vĩnh viễn cùng conflictGroupKey.
 */
export function validateStorylineConsistency(input: {
  storylines: StorylineDefinition[];
  character: WizardCharacter;
  characterAge: number;
  knownNpcIds: Set<string>;
  npcLocationsById?: Record<string, string>;
  executions: ConsequenceExecutionRecord[];
}): StoryConsistencyIssue[] {
  const issues: StoryConsistencyIssue[] = [];
  const validEraIds = new Set(INITIAL_ERAS.map((e) => e.eraId));
  const validHistIds = new Set(INITIAL_HISTORICAL_EVENTS.map((e) => e.eventId));
  const validLoreIds = new Set(INITIAL_LORE_ENTRIES.map((e) => e.entityId));
  const validQuestIds = new Set(QUEST_CATALOG.map((q) => q.questId));

  for (const stl of input.storylines) {
    if (!validEraIds.has(stl.eraId)) {
      issues.push({
        code: 'ERA_MISMATCH',
        severity: 'blocking',
        targetId: stl.storylineId,
        message: `Tuyến truyện "${stl.title}" tham chiếu kỷ nguyên không tồn tại: ${stl.eraId}.`,
      });
    }

    if (
      stl.canonReference.linkedHistoricalEventId &&
      !validHistIds.has(stl.canonReference.linkedHistoricalEventId)
    ) {
      issues.push({
        code: 'ORPHAN_REFERENCE',
        severity: 'warning',
        targetId: stl.storylineId,
        message: `Tham chiếu lịch sử "${stl.canonReference.linkedHistoricalEventId}" không có trong Lore Timeline.`,
      });
    }

    for (const lid of stl.canonReference.linkedLoreEntryIds) {
      if (!validLoreIds.has(lid)) {
        issues.push({
          code: 'ORPHAN_REFERENCE',
          severity: 'warning',
          targetId: stl.storylineId,
          message: `Mục Lore tham chiếu "${lid}" chưa tồn tại trong Từ điển Tri thức.`,
        });
      }
    }

    for (const qid of stl.linkedQuestIds) {
      if (!validQuestIds.has(qid)) {
        issues.push({
          code: 'ORPHAN_REFERENCE',
          severity: 'warning',
          targetId: stl.storylineId,
          message: `Nhiệm vụ liên kết "${qid}" không tồn tại trong Quest Catalog.`,
        });
      }
    }

    if (!getLocationById(stl.startingLocationId)) {
      issues.push({
        code: 'ORPHAN_REFERENCE',
        severity: 'blocking',
        targetId: stl.storylineId,
        message: `Địa điểm khởi đầu "${stl.startingLocationId}" không hợp lệ.`,
      });
    }

    const sceneIdSet = new Set<string>();
    for (const ch of stl.chapters) {
      for (const sc of ch.scenes) {
        sceneIdSet.add(sc.sceneId);
      }
    }

    for (const ch of stl.chapters) {
      if (ch.eraId !== stl.eraId) {
        issues.push({
          code: 'ERA_MISMATCH',
          severity: 'warning',
          targetId: ch.chapterId,
          message: `Chương "${ch.title}" có eraId (${ch.eraId}) khác với tuyến truyện (${stl.eraId}).`,
        });
      }
      if (typeof ch.recommendedMinAge === 'number' && input.characterAge < ch.recommendedMinAge) {
        issues.push({
          code: 'AGE_BELOW_MINIMUM',
          severity: 'warning',
          targetId: ch.chapterId,
          message: `Chương "${ch.title}" khuyến nghị từ ${ch.recommendedMinAge} tuổi (nhân vật hiện ${input.characterAge} tuổi).`,
        });
      }

      for (const sc of ch.scenes) {
        if (!getLocationById(sc.locationId)) {
          issues.push({
            code: 'ORPHAN_REFERENCE',
            severity: 'blocking',
            targetId: sc.sceneId,
            message: `Cảnh "${sc.title}" tham chiếu địa điểm không tồn tại: ${sc.locationId}.`,
          });
        }
        for (const npcId of sc.participantNpcIds) {
          if (!input.knownNpcIds.has(npcId)) {
            issues.push({
              code: 'NPC_UNAVAILABLE_AT_LOCATION',
              severity: 'warning',
              targetId: sc.sceneId,
              message: `NPC "${npcId}" trong cảnh "${sc.title}" không tồn tại trong danh mục NPC.`,
            });
          }
        }
        for (const chc of sc.choices) {
          if (chc.nextSceneId && !sceneIdSet.has(chc.nextSceneId)) {
            issues.push({
              code: 'ORPHAN_REFERENCE',
              severity: 'blocking',
              targetId: chc.choiceId,
              message: `Lựa chọn "${chc.label}" trỏ tới sceneId không tồn tại: ${chc.nextSceneId}.`,
            });
          }
        }
      }
    }
  }

  // Kiểm tra xung đột hậu quả vĩnh viễn cùng conflictGroupKey
  const byConflictKey = new Map<string, ConsequenceExecutionRecord[]>();
  for (const ex of input.executions) {
    if (ex.conflictGroupKey && ex.displayState !== 'ROLLED_BACK') {
      const list = byConflictKey.get(ex.conflictGroupKey) ?? [];
      list.push(ex);
      byConflictKey.set(ex.conflictGroupKey, list);
    }
  }
  for (const [groupKey, list] of byConflictKey.entries()) {
    const uniqueChoiceIds = new Set(list.map((i) => i.choiceId));
    if (uniqueChoiceIds.size > 1) {
      issues.push({
        code: 'CONSEQUENCE_CONFLICT',
        severity: 'warning',
        targetId: groupKey,
        message: `Nhóm xung đột "${groupKey}" có nhiều hơn 1 nhánh hậu quả được kích hoạt (${Array.from(uniqueChoiceIds).join(', ')}).`,
      });
    }
  }

  return issues;
}

export function listActiveFlagsFromStores(
  personalStore: PersonalStoryStoreV2,
  worldStore: WorldStoryStateStore
): StoryFlagRecord[] {
  const all: StoryFlagRecord[] = [
    ...Object.values(personalStore.flagsByCompositeKey),
    ...Object.values(worldStore.flagsByKey),
    ...Object.values(worldStore.timelineFlagsByKey),
  ];
  return all.sort((a, b) => b.updatedAtGameMinutes - a.updatedAtGameMinutes);
}
