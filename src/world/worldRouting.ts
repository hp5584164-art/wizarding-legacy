import type { CharacterProgression } from '../types/progression';
import type {
  ActiveTravelPlan,
  CharacterExplorationState,
  ComputedRoute,
  LocationConnection,
  RegionId,
  RouteStep,
  WeatherType,
  WorldLocation,
  WorldTimeSnapshot,
} from '../types/worldMap';
import {
  getConnectionsForLocation,
  getLocationById,
  isTravelableLocation,
  WORLD_LOCATIONS,
} from './worldCatalog';
import {
  computeLocationEnvironment,
  getWeatherTravelMultiplier,
  isLocationOpenAtTime,
} from './worldTimeWeather';

export interface LivingLocationAccessOverride {
  isOpenOverride?: boolean | null;
  closedOverrideReason?: string | null;
  safetyLevel?: 'safe' | 'guarded' | 'tense' | 'hazardous';
}

export type LivingLocationOverrideMap = Record<string, LivingLocationAccessOverride>;

export interface AccessCheckResult {
  allowed: boolean;
  status: 'ok' | 'blocked_locked' | 'blocked_condition';
  reasons: string[];
}

export function evaluateLocationAccess(
  location: WorldLocation,
  exploration: CharacterExplorationState,
  progression: CharacterProgression | null,
  time: WorldTimeSnapshot,
  locationOverrides?: LivingLocationOverrideMap
): AccessCheckResult {
  const reasons: string[] = [];

  if (!isTravelableLocation(location)) {
    return {
      allowed: false,
      status: 'blocked_condition',
      reasons: ['Đây là khu vực cấu trúc tổng hợp; hãy chọn một địa điểm cụ thể bên trong.'],
    };
  }

  const override = locationOverrides?.[location.locationId];
  if (override?.isOpenOverride === false) {
    return {
      allowed: false,
      status: 'blocked_condition',
      reasons: [
        override.closedOverrideReason ||
          'Địa điểm đang tạm thời đóng cửa hoặc phong tỏa do diễn biến thế giới.',
      ],
    };
  }

  const isExplicitlyUnlocked =
    location.unlockedByDefault || exploration.unlockedLocationIds.includes(location.locationId);

  if (location.hiddenOnDefaultMap && !exploration.discoveredSecretIds.includes(location.locationId)) {
    return {
      allowed: false,
      status: 'blocked_locked',
      reasons: ['Địa điểm bí mật chưa được khám phá.'],
    };
  }

  if (!isExplicitlyUnlocked && location.accessConditions?.lockedUntilStoryFlag) {
    reasons.push(location.accessConditions.note || 'Địa điểm đang bị niêm phong hoặc khóa.');
    return {
      allowed: false,
      status: 'blocked_locked',
      reasons,
    };
  }

  if (!isExplicitlyUnlocked && location.accessConditions) {
    const cond = location.accessConditions;
    if (cond.minOverallLevel && (!progression || progression.overallLevel < cond.minOverallLevel)) {
      reasons.push(
        `Cần Cấp tổng quát ≥ ${cond.minOverallLevel} (hiện có ${progression?.overallLevel ?? 1}).`
      );
    }
    if (cond.requiredAttributes) {
      for (const [key, minVal] of Object.entries(cond.requiredAttributes)) {
        const attr = progression?.attributes[key as keyof typeof progression.attributes];
        if (!attr || (typeof minVal === 'number' && attr.currentValue < minVal)) {
          reasons.push(
            `Cần ${attr?.label || key} ≥ ${minVal} (hiện có ${attr?.currentValue ?? 0}).`
          );
        }
      }
    }
    if (cond.allowedDayPhases && !cond.allowedDayPhases.includes(time.dayPhase)) {
      reasons.push(
        `Chỉ tiếp nhận vào: ${cond.allowedDayPhases.join(', ')} (hiện tại là ${time.dayPhase}).`
      );
    }
    if (reasons.length > 0) {
      return {
        allowed: false,
        status: 'blocked_locked',
        reasons,
      };
    }
  }

  if (override?.isOpenOverride !== true && !isLocationOpenAtTime(location, time)) {
    reasons.push(location.operatingHours?.closedNote || 'Địa điểm đang đóng cửa vào giờ này.');
    return {
      allowed: false,
      status: 'blocked_condition',
      reasons,
    };
  }

  return {
    allowed: true,
    status: 'ok',
    reasons: [],
  };
}

function getNeighborId(edge: LocationConnection, currentId: string): string {
  return edge.fromId === currentId ? edge.toId : edge.fromId;
}

/**
 * Thuật toán Dijkstra tìm đường ngắn nhất theo thời gian di chuyển (có xét thời tiết và điều kiện khóa).
 * Ngăn hoàn toàn việc dịch chuyển xuyên tường hoặc đi qua địa điểm chưa mở khóa.
 */
export function computeShortestRoute(
  originId: string,
  destinationId: string,
  exploration: CharacterExplorationState,
  progression: CharacterProgression | null,
  time: WorldTimeSnapshot,
  weatherOverrides?: Partial<Record<RegionId, WeatherType>>,
  locationOverrides?: LivingLocationOverrideMap
): ComputedRoute {
  const origin = getLocationById(originId);
  const dest = getLocationById(destinationId);

  if (!origin || !dest) {
    return {
      reachable: false,
      reason: 'Không tìm thấy điểm xuất phát hoặc điểm đến hợp lệ.',
      originId,
      destinationId,
      steps: [],
      intermediateLocationIds: [],
      totalDistanceMeters: 0,
      totalEstimatedSeconds: 0,
      status: 'blocked_no_path',
    };
  }

  if (originId === destinationId) {
    return {
      reachable: true,
      originId,
      destinationId,
      steps: [],
      intermediateLocationIds: [],
      totalDistanceMeters: 0,
      totalEstimatedSeconds: 0,
      status: 'ready',
    };
  }

  const destAccess = evaluateLocationAccess(
    dest,
    exploration,
    progression,
    time,
    locationOverrides
  );
  if (!destAccess.allowed) {
    return {
      reachable: false,
      reason: destAccess.reasons.join(' '),
      originId,
      destinationId,
      steps: [],
      intermediateLocationIds: [],
      totalDistanceMeters: 0,
      totalEstimatedSeconds: 0,
      status: destAccess.status === 'blocked_locked' ? 'blocked_locked' : 'blocked_condition',
    };
  }

  const distMap = new Map<string, number>();
  const prevStep = new Map<string, { prevId: string; step: RouteStep }>();
  const visited = new Set<string>();
  const allIds = WORLD_LOCATIONS.map((l) => l.locationId);

  for (const id of allIds) {
    distMap.set(id, Number.POSITIVE_INFINITY);
  }
  distMap.set(originId, 0);

  while (true) {
    let bestId: string | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const id of allIds) {
      if (visited.has(id)) continue;
      const cost = distMap.get(id) ?? Number.POSITIVE_INFINITY;
      if (cost < bestCost) {
        bestCost = cost;
        bestId = id;
      }
    }

    if (!bestId || bestCost === Number.POSITIVE_INFINITY) {
      break;
    }
    if (bestId === destinationId) {
      break;
    }
    visited.add(bestId);

    const edges = getConnectionsForLocation(bestId);
    for (const edge of edges) {
      const nextId = getNeighborId(edge, bestId);
      if (visited.has(nextId)) continue;

      const nextLoc = getLocationById(nextId);
      if (!nextLoc) continue;

      const access = evaluateLocationAccess(
        nextLoc,
        exploration,
        progression,
        time,
        locationOverrides
      );
      if (!access.allowed) continue;

      const env = computeLocationEnvironment(nextLoc, time, weatherOverrides);
      const mult = edge.weatherAffected ? getWeatherTravelMultiplier(env.weather) : 1;
      const hazardMult = locationOverrides?.[nextId]?.safetyLevel === 'hazardous' ? 1.25 : 1;
      const stepSec = Math.max(1, Math.round(edge.baseTravelSeconds * mult * hazardMult));
      const candidateCost = bestCost + stepSec;

      if (candidateCost < (distMap.get(nextId) ?? Number.POSITIVE_INFINITY)) {
        distMap.set(nextId, candidateCost);
        prevStep.set(nextId, {
          prevId: bestId,
          step: {
            fromId: bestId,
            toId: nextId,
            edgeId: edge.edgeId,
            kind: edge.kind,
            distanceMeters: edge.distanceMeters,
            estimatedSeconds: stepSec,
          },
        });
      }
    }
  }

  if (!prevStep.has(destinationId)) {
    return {
      reachable: false,
      reason: 'Không có tuyến đường thông suốt đến địa điểm này từ vị trí hiện tại.',
      originId,
      destinationId,
      steps: [],
      intermediateLocationIds: [],
      totalDistanceMeters: 0,
      totalEstimatedSeconds: 0,
      status: 'blocked_no_path',
    };
  }

  const steps: RouteStep[] = [];
  let cursor = destinationId;
  while (cursor !== originId) {
    const entry = prevStep.get(cursor);
    if (!entry) break;
    steps.unshift(entry.step);
    cursor = entry.prevId;
  }

  const intermediateLocationIds = steps
    .slice(0, Math.max(0, steps.length - 1))
    .map((s) => s.toId);
  const totalDistanceMeters = steps.reduce((sum, s) => sum + s.distanceMeters, 0);
  const totalEstimatedSeconds = steps.reduce((sum, s) => sum + s.estimatedSeconds, 0);

  return {
    reachable: true,
    originId,
    destinationId,
    steps,
    intermediateLocationIds,
    totalDistanceMeters,
    totalEstimatedSeconds,
    status: 'ready',
  };
}

export function createActiveTravelPlan(
  route: ComputedRoute,
  nowMs: number = Date.now()
): ActiveTravelPlan {
  const totalDurationMs = Math.max(1000, route.totalEstimatedSeconds * 1000);
  return {
    travelId: `trv_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    originId: route.originId,
    destinationId: route.destinationId,
    routeSteps: route.steps,
    intermediateLocationIds: route.intermediateLocationIds,
    startedAtMs: nowMs,
    expectedArrivalMs: nowMs + totalDurationMs,
    totalDurationMs,
    status: 'in_progress',
  };
}

export function getTravelProgressSnapshot(
  plan: ActiveTravelPlan,
  nowMs: number = Date.now()
): {
  progressPct: number;
  remainingSeconds: number;
  arrived: boolean;
  currentStepLabel: string;
} {
  if (plan.status !== 'in_progress') {
    return {
      progressPct: plan.status === 'completed' ? 100 : 0,
      remainingSeconds: 0,
      arrived: plan.status === 'completed',
      currentStepLabel: plan.status === 'completed' ? 'Đã đến nơi' : 'Đã hủy di chuyển',
    };
  }

  const elapsed = Math.max(0, nowMs - plan.startedAtMs);
  const ratio = Math.min(1, elapsed / Math.max(1, plan.totalDurationMs));
  const remainingMs = Math.max(0, plan.expectedArrivalMs - nowMs);
  const arrived = nowMs >= plan.expectedArrivalMs;

  const stepIndex = Math.min(
    Math.max(0, plan.routeSteps.length - 1),
    Math.floor(ratio * plan.routeSteps.length)
  );
  const activeStep = plan.routeSteps[stepIndex];
  const stepDestName = activeStep
    ? getLocationById(activeStep.toId)?.name || activeStep.toId
    : getLocationById(plan.destinationId)?.name || plan.destinationId;

  return {
    progressPct: Math.round(ratio * 100),
    remainingSeconds: Math.ceil(remainingMs / 1000),
    arrived,
    currentStepLabel: arrived
      ? `Đã tới ${getLocationById(plan.destinationId)?.name || plan.destinationId}`
      : `Đang đi qua: ${stepDestName}`,
  };
}
