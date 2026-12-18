import type { NPCMemoryContainer } from '../types/npc';
import type { CharacterProgression } from '../types/progression';
import type { DirectionalRelationshipRecord } from '../types/relationship';
import type {
  ConditionComparator,
  EventLifecycleState,
  PersonalStoryStore,
  QuestObjectiveDef,
  RuntimeStoryEvent,
  SharedWorldStoryStore,
  TriggerCondition,
} from '../types/storyEvent';
import type { WeatherType, WorldTimeSnapshot } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';

// ============================================================================
// 1. STATE MACHINE CHUYỂN TRẠNG THÁI SỰ KIỆN (§3)
// ============================================================================

export const ALLOWED_EVENT_TRANSITIONS: Record<EventLifecycleState, EventLifecycleState[]> = {
  CREATED: ['SCHEDULED', 'AVAILABLE', 'CANCELLED'],
  SCHEDULED: ['AVAILABLE', 'CANCELLED', 'EXPIRED'],
  AVAILABLE: ['ACTIVE', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED'],
  ACTIVE: ['COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED', 'INTERRUPTED'],
  INTERRUPTED: ['ACTIVE', 'FAILED', 'EXPIRED', 'CANCELLED'],
  COMPLETED: [],
  FAILED: [],
  EXPIRED: [],
  CANCELLED: [],
};

export function canTransitionEventState(
  from: EventLifecycleState,
  to: EventLifecycleState
): boolean {
  if (from === to) return false;
  return ALLOWED_EVENT_TRANSITIONS[from].includes(to);
}

export function transitionEventState(
  event: RuntimeStoryEvent,
  toState: EventLifecycleState,
  gameMinutes: number,
  reason: string,
  actorId: string
): { ok: boolean; error?: string; event: RuntimeStoryEvent } {
  if (!canTransitionEventState(event.currentState, toState)) {
    return {
      ok: false,
      error: `Chuyển trạng thái không hợp lệ cho sự kiện "${event.eventId}": ${event.currentState} -> ${toState}.`,
      event,
    };
  }

  const next: RuntimeStoryEvent = {
    ...event,
    currentState: toState,
    history: [
      ...event.history,
      {
        timestamp: new Date().toISOString(),
        gameMinutes,
        fromState: event.currentState,
        toState,
        reason,
        actorId,
      },
    ].slice(-30),
  };

  return { ok: true, event: next };
}

// ============================================================================
// 2. BỘ ĐÁNH GIÁ ĐIỀU KIỆN KÍCH HOẠT SỰ KIỆN & NHIỆM VỤ (§5)
// ============================================================================

export interface ConditionEvaluationContext {
  worldTime: WorldTimeSnapshot;
  playerLocationId: string;
  regionWeatherById: Partial<Record<string, WeatherType>>;
  progression: CharacterProgression | null;
  personalStore: PersonalStoryStore;
  sharedStore: SharedWorldStoryStore;
  relationshipsByNpcId: Record<string, DirectionalRelationshipRecord>;
  npcMemoryById: Record<string, NPCMemoryContainer | undefined>;
}

function compareNumber(
  actual: number,
  comparator: ConditionComparator,
  expected: number
): boolean {
  switch (comparator) {
    case 'gte':
      return actual >= expected;
    case 'lte':
      return actual <= expected;
    case 'eq':
      return actual === expected;
    case 'neq':
      return actual !== expected;
    case 'gt':
      return actual > expected;
    case 'lt':
      return actual < expected;
  }
}

export function evaluateTriggerCondition(
  condition: TriggerCondition,
  ctx: ConditionEvaluationContext
): boolean {
  switch (condition.kind) {
    case 'and':
      return condition.conditions.every((c) => evaluateTriggerCondition(c, ctx));

    case 'or':
      return condition.conditions.some((c) => evaluateTriggerCondition(c, ctx));

    case 'not':
      return !evaluateTriggerCondition(condition.condition, ctx);

    case 'location_in':
      return condition.locationIds.includes(ctx.playerLocationId);

    case 'region_in': {
      const loc = getLocationById(ctx.playerLocationId);
      return loc ? condition.regionIds.includes(loc.regionId) : false;
    }

    case 'season_in':
      return condition.seasons.includes(ctx.worldTime.season);

    case 'day_phase_in':
      return condition.dayPhases.includes(ctx.worldTime.dayPhase);

    case 'hour_range': {
      const h = ctx.worldTime.hour;
      if (condition.startHour <= condition.endHour) {
        return h >= condition.startHour && h < condition.endHour;
      }
      return h >= condition.startHour || h < condition.endHour;
    }

    case 'weather_in': {
      const targetRegion =
        condition.regionId ?? getLocationById(ctx.playerLocationId)?.regionId ?? 'reg_academy';
      const w = ctx.regionWeatherById[targetRegion];
      return w ? condition.weather.includes(w) : false;
    }

    case 'min_game_minutes':
      return ctx.worldTime.totalGameMinutes >= condition.minGameMinutes;

    case 'level_threshold': {
      const lvl = ctx.progression?.overallLevel ?? 1;
      return compareNumber(lvl, condition.comparator, condition.value);
    }

    case 'attribute_threshold': {
      const val = ctx.progression?.attributes[condition.attribute]?.currentValue ?? 0;
      return compareNumber(val, condition.comparator, condition.value);
    }

    case 'reputation_threshold':
      return compareNumber(ctx.personalStore.reputation, condition.comparator, condition.value);

    case 'relationship_metric': {
      const rec = ctx.relationshipsByNpcId[condition.npcId];
      const val = rec ? rec.metrics[condition.metric] : 0;
      return compareNumber(val, condition.comparator, condition.value);
    }

    case 'npc_memory_contains': {
      const mem = ctx.npcMemoryById[condition.npcId];
      if (!mem) return false;
      const kw = condition.keyword.toLowerCase();
      return mem.episodic.some((e) => e.summary.toLowerCase().includes(kw));
    }

    case 'player_flag_equals':
      return ctx.personalStore.playerFlags[condition.flag] === condition.value;

    case 'world_flag_equals':
      return ctx.personalStore.personalWorldFlags[condition.flag] === condition.value;

    case 'shared_flag_equals':
      return ctx.sharedStore.sharedFlags[condition.flag] === condition.value;

    case 'has_item':
      return ctx.personalStore.inventoryItems.includes(condition.itemId);

    case 'choice_taken':
      return ctx.personalStore.decisionJournal.some((d) => d.choiceId === condition.choiceId);

    case 'event_state_in': {
      const ev =
        ctx.personalStore.eventsById[condition.eventId] ??
        ctx.sharedStore.communityEventsById[condition.eventId];
      return ev ? condition.states.includes(ev.currentState) : false;
    }

    case 'quest_status_in': {
      const q = ctx.personalStore.questsById[condition.questId];
      return q ? condition.statuses.includes(q.status) : false;
    }
  }
}

// ============================================================================
// 3. KIỂM TRA HOÀN THÀNH NHIỆM VỤ ĐA PHƯƠNG ÁN (§6)
// ============================================================================

export function evaluateQuestObjectivesCompleted(
  objectives: QuestObjectiveDef[],
  completedIds: string[]
): boolean {
  const completedSet = new Set(completedIds);
  const groupSatisfied = new Map<string, boolean>();

  for (const obj of objectives) {
    if (obj.alternativeGroup) {
      const prev = groupSatisfied.get(obj.alternativeGroup) ?? false;
      groupSatisfied.set(obj.alternativeGroup, prev || completedSet.has(obj.objectiveId));
    }
  }

  for (const obj of objectives) {
    if (obj.alternativeGroup) {
      if (!groupSatisfied.get(obj.alternativeGroup)) {
        return false;
      }
    } else if (!obj.optional && !completedSet.has(obj.objectiveId)) {
      return false;
    }
  }

  return true;
}

export function sanitizeDecisionAuditText(text: string): string {
  return (text || '').trim().replace(/\s+/g, ' ').slice(0, 260);
}
