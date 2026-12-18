import type {
  AttributeRecord,
  BaseAttributeKey,
  CharacterProgression,
  MagicCapabilityKey,
  MagicCapabilityRecord,
} from '../types/progression';
import type {
  CharacterExplorationState,
  LocationEnvironmentState,
  RegionId,
  WeatherType,
  WorldLocation,
  WorldTimeSnapshot,
} from '../types/worldMap';
import {
  getLocationById,
  isTravelableLocation,
  WORLD_LOCATIONS,
} from '../world/worldCatalog';
import { computeShortestRoute, evaluateLocationAccess } from '../world/worldRouting';
import { computeLocationEnvironment, isLocationOpenAtTime } from '../world/worldTimeWeather';
import {
  NPC_SCHEMA_VERSION,
  type NPCActivityState,
  type NPCDecisionTrace,
  type NPCDynamicState,
  type NPCEventHook,
  type NPCInteractionRecord,
  type NPCMemoryContainer,
  type NPCScheduleSlot,
  type NPCStaticProfile,
  type NPCUtilityCandidate,
} from '../types/npc';
import {
  addEpisodicMemory,
  addOrUpdateSemanticMemory,
  appendInteractionHistory,
  applyEmotionStimulus,
  createInitialEmotionState,
  decayEmotionOverTime,
  updateSocialMemoryOnInteraction,
} from './npcMemory';

/**
 * Tạo đối tượng Exploration proxy cho NPC để tái sử dụng nguyên vẹn computeShortestRoute & evaluateLocationAccess của Prompt 05.
 * Giáo viên và nhân viên học viện được phép vào Khu Vực Giáo Viên; KHÔNG NPC nào được đi xuyên Phòng Niêm Phong hay Địa Điểm Bí Mật chưa mở.
 */
function buildNpcExplorationProxy(profile: NPCStaticProfile): CharacterExplorationState {
  const unlockedIds = WORLD_LOCATIONS.filter(
    (l) => isTravelableLocation(l) && l.unlockedByDefault
  ).map((l) => l.locationId);

  if (profile.group === 'teacher' || profile.group === 'academy_staff') {
    unlockedIds.push('loc_acad_faculty_wing', 'loc_acad_research_wing');
  } else if (profile.group === 'researcher') {
    unlockedIds.push('loc_acad_research_wing');
  }

  return {
    schemaVersion: 1,
    characterId: profile.npcId,
    ownerPlayerId: 'system_npc',
    currentLocationId: profile.homeLocationId,
    knownLocationIds: unlockedIds,
    visitedLocationIds: unlockedIds,
    exploredLocationIds: [],
    discoveredSecretIds: [],
    unlockedLocationIds: unlockedIds,
    milestones: [],
    activeTravel: null,
    updatedAt: new Date().toISOString(),
  };
}

function makeNpcAttr(key: BaseAttributeKey, label: string, val: number): AttributeRecord {
  return {
    key,
    label,
    description: '',
    currentValue: val,
    potentialValue: val + 15,
    growthCap: 90,
    lastChangeSource: 'initial_creation',
    history: [],
  };
}

function makeNpcCap(key: MagicCapabilityKey, label: string): MagicCapabilityRecord {
  return {
    key,
    label,
    description: '',
    kind: 'trainable',
    currentValue: 30,
    potentialValue: 50,
    growthCap: 90,
    lastChangeSource: 'initial_creation',
    history: [],
  };
}

function buildNpcProgressionProxy(profile: NPCStaticProfile): CharacterProgression {
  const lvl = profile.capabilities.overallLevel;
  const val = 20 + lvl * 2;
  return {
    characterId: profile.npcId,
    ownerPlayerId: 'system_npc',
    overallLevel: lvl,
    overallXp: 0,
    overallXpToNext: 100,
    sessionXpEarned: 0,
    sessionXpCap: 300,
    lastXpGrantAt: null,
    attributes: {
      intelligence: makeNpcAttr('intelligence', 'Trí tuệ', val),
      concentration: makeNpcAttr('concentration', 'Tập trung', val),
      willpower: makeNpcAttr('willpower', 'Ý chí', val),
      creativity: makeNpcAttr('creativity', 'Sáng tạo', val),
      memory: makeNpcAttr('memory', 'Trí nhớ', val),
      observation: makeNpcAttr('observation', 'Quan sát', val),
      dexterity: makeNpcAttr('dexterity', 'Khéo léo', val),
      emotionalControl: makeNpcAttr('emotionalControl', 'Kiểm soát cảm xúc', val),
    },
    magicCapabilities: {
      magicalPotential: makeNpcCap('magicalPotential', 'Tiềm năng phép thuật'),
      magicalControl: makeNpcCap('magicalControl', 'Kiểm soát ma lực'),
      spellPrecision: makeNpcCap('spellPrecision', 'Độ chuẩn xác bùa chú'),
      magicalStability: makeNpcCap('magicalStability', 'Độ ổn định ma thuật'),
      magicalAwareness: makeNpcCap('magicalAwareness', 'Cảm nhận dòng chảy ma lực'),
      magicalEndurance: makeNpcCap('magicalEndurance', 'Sức bền phép thuật'),
    },
    aptitudes: [],
    skills: [],
    achievements: [],
    auditLog: [],
    updatedAt: new Date().toISOString(),
  };
}

export function isWeekendDay(time: WorldTimeSnapshot): boolean {
  const mod = time.day % 7;
  return mod === 0 || mod === 6;
}

export function resolveScheduledSlotForTime(
  profile: NPCStaticProfile,
  time: WorldTimeSnapshot
): NPCScheduleSlot | null {
  const weekend = isWeekendDay(time);
  const matching = profile.defaultSchedules.filter((slot) => {
    const inHour = time.hour >= slot.startHour && time.hour < slot.endHour;
    if (!inHour) return false;
    if (slot.dayType === 'weekday' && weekend) return false;
    if (slot.dayType === 'weekend' && !weekend) return false;
    if (slot.seasons && !slot.seasons.includes(time.season)) return false;
    return true;
  });

  if (matching.length === 0) {
    return null;
  }

  matching.sort((a, b) => {
    const specificityA = a.dayType === 'all' ? 0 : 10;
    const specificityB = b.dayType === 'all' ? 0 : 10;
    return b.priority + specificityB - (a.priority + specificityA);
  });

  return matching[0];
}

export function createInitialDynamicState(
  profile: NPCStaticProfile,
  worldTime: WorldTimeSnapshot
): NPCDynamicState {
  const slot = resolveScheduledSlotForTime(profile, worldTime);
  const initialLocId =
    slot && canNpcStayAtLocation(profile, slot.targetLocationId, worldTime)
      ? slot.targetLocationId
      : profile.homeLocationId;

  return {
    schemaVersion: NPC_SCHEMA_VERSION,
    npcId: profile.npcId,
    currentLocationId: initialLocId,
    currentActivity: slot ? slot.activity : 'idle',
    activityDetail: slot ? slot.description : 'Đang ổn định nhịp sinh hoạt',
    isInterruptible: slot ? slot.interruptible : true,
    energy: slot?.activity === 'sleeping' ? 88 : 78,
    emotion: createInitialEmotionState(profile, worldTime.totalGameMinutes),
    activeTravel: null,
    goals: profile.starterGoals.map((g) => ({ ...g })),
    missedScheduleNotes: [],
    performanceTier: 'background',
    lastDecisionTrace: null,
    lastSimulatedGameMinutes: worldTime.totalGameMinutes,
    updatedAt: new Date().toISOString(),
  };
}

export function canNpcStayAtLocation(
  profile: NPCStaticProfile,
  locationId: string,
  time: WorldTimeSnapshot
): boolean {
  const loc = getLocationById(locationId);
  if (!loc) return false;
  const proxyExp = buildNpcExplorationProxy(profile);
  const proxyProg = buildNpcProgressionProxy(profile);
  const access = evaluateLocationAccess(loc, proxyExp, proxyProg, time);
  return access.allowed;
}

function isOutdoorLocation(loc: WorldLocation): boolean {
  return (
    loc.type === 'outdoor_location' ||
    loc.locationId === 'loc_town_main_street' ||
    loc.locationId === 'loc_town_square' ||
    loc.locationId === 'loc_town_market'
  );
}

function selectIndoorFallbackLocation(profile: NPCStaticProfile, time: WorldTimeSnapshot): string {
  const candidates = [
    profile.homeLocationId,
    profile.group === 'student' || profile.group === 'teacher'
      ? 'loc_acad_great_hall'
      : 'loc_town_tavern',
    'loc_acad_library',
    'loc_town_teahouse',
  ];
  for (const id of candidates) {
    if (canNpcStayAtLocation(profile, id, time)) {
      return id;
    }
  }
  return 'loc_acad_courtyard';
}

function evaluateUtilityCandidates(
  profile: NPCStaticProfile,
  state: NPCDynamicState,
  time: WorldTimeSnapshot,
  envByLoc: (locId: string) => LocationEnvironmentState | null
): NPCUtilityCandidate[] {
  const candidates: NPCUtilityCandidate[] = [];
  const slot = resolveScheduledSlotForTime(profile, time);
  const currentLoc = getLocationById(state.currentLocationId);
  const currentEnv = currentLoc ? envByLoc(currentLoc.locationId) : null;

  // 1. Ứng viên theo Lịch trình thống nhất
  if (slot) {
    const slotLoc = getLocationById(slot.targetLocationId);
    const slotOpen = slotLoc ? isLocationOpenAtTime(slotLoc, time) : false;
    const slotAccessible = canNpcStayAtLocation(profile, slot.targetLocationId, time);

    if (slotLoc && slotOpen && slotAccessible) {
      let score = slot.priority;
      if (isOutdoorLocation(slotLoc) && currentEnv && (currentEnv.weather === 'Mưa lớn' || currentEnv.weather === 'Tuyết')) {
        score -= 26;
      }
      candidates.push({
        action: slot.activity,
        targetLocationId: slot.targetLocationId,
        reason: slot.description,
        score,
        source: 'schedule',
      });
    } else {
      const shelterId = selectIndoorFallbackLocation(profile, time);
      candidates.push({
        action: 'resting',
        targetLocationId: shelterId,
        reason: `${slotLoc?.name || slot.targetLocationId} đang đóng cửa hoặc hạn chế — tạm chuyển sang địa điểm thay thế`,
        score: slot.priority - 5,
        source: 'weather_adapt',
      });
    }
  }

  // 2. Ứng viên Thể lực thấp (Cần nghỉ / ngủ)
  if (state.energy <= 24) {
    const homeOpen = canNpcStayAtLocation(profile, profile.homeLocationId, time);
    candidates.push({
      action: time.hour >= 20 || time.hour < 6 ? 'sleeping' : 'resting',
      targetLocationId: homeOpen ? profile.homeLocationId : selectIndoorFallbackLocation(profile, time),
      reason: 'Thể lực thấp, cần về nơi nghỉ ngơi hồi phục',
      score: 96 - state.energy,
      source: 'energy',
    });
  }

  // 3. Ứng viên Thích nghi Thời tiết (tránh mưa bão ngoài trời)
  if (
    currentLoc &&
    isOutdoorLocation(currentLoc) &&
    currentEnv &&
    (currentEnv.weather === 'Mưa lớn' || currentEnv.weather === 'Tuyết')
  ) {
    const shelterId = selectIndoorFallbackLocation(profile, time);
    candidates.push({
      action: 'resting',
      targetLocationId: shelterId,
      reason: `Thời tiết ${currentEnv.weather} bất lợi ngoài trời, tìm nơi trú ấm`,
      score: 78 + Math.round(profile.personality.scores.cautiousness * 0.15),
      source: 'weather_adapt',
    });
  }

  // 4. Ứng viên theo Mục tiêu cá nhân (khi có thời gian rảnh & năng lượng ổn)
  const activeGoal = state.goals.find((g) => g.status === 'active' && g.targetLocationId);
  if (activeGoal && activeGoal.targetLocationId && state.energy >= 35) {
    if (canNpcStayAtLocation(profile, activeGoal.targetLocationId, time)) {
      candidates.push({
        action: profile.group === 'student' ? 'studying' : 'exploring',
        targetLocationId: activeGoal.targetLocationId,
        reason: `Theo đuổi mục tiêu: ${activeGoal.title}`,
        score: 48 + Math.round(profile.personality.scores.curiosity * 0.12),
        source: 'goal',
      });
    }
  }

  // 5. Fallback an toàn
  if (candidates.length === 0) {
    candidates.push({
      action: 'idle',
      targetLocationId: state.currentLocationId,
      reason: 'Quan sát xung quanh chờ nhịp hoạt động kế tiếp',
      score: 40,
      source: 'schedule',
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

export function stepNpcDecisionAndMovement(
  profile: NPCStaticProfile,
  state: NPCDynamicState,
  time: WorldTimeSnapshot,
  weatherOverrides?: Partial<Record<RegionId, WeatherType>>
): { nextState: NPCDynamicState; eventHook: NPCEventHook | null } {
  const next: NPCDynamicState = {
    ...state,
    goals: state.goals.map((g) => ({ ...g })),
    missedScheduleNotes: [...state.missedScheduleNotes],
  };

  const elapsedMinutes = Math.max(0, time.totalGameMinutes - next.lastSimulatedGameMinutes);
  const elapsedHours = elapsedMinutes / 60;

  // Cập nhật suy giảm cảm xúc & năng lượng theo thời gian thực sự trôi qua
  next.emotion = decayEmotionOverTime(next.emotion, time.totalGameMinutes, next.energy);
  if (elapsedHours > 0) {
    if (next.currentActivity === 'sleeping' || next.currentActivity === 'resting') {
      next.energy = Math.min(100, Math.round(next.energy + elapsedHours * 16));
    } else if (next.currentActivity === 'practicing' || next.currentActivity === 'walking') {
      next.energy = Math.max(12, Math.round(next.energy - elapsedHours * 8));
    } else {
      next.energy = Math.max(18, Math.round(next.energy - elapsedHours * 4));
    }
  }

  // Kiểm tra hành trình đang di chuyển của NPC
  if (next.activeTravel) {
    if (time.totalGameMinutes >= next.activeTravel.expectedArrivalGameMinutes) {
      next.currentLocationId = next.activeTravel.destinationId;
      next.activeTravel = null;
      next.currentActivity = 'idle';
      next.activityDetail = `Vừa đi bộ tới ${getLocationById(next.currentLocationId)?.name || next.currentLocationId}`;
      next.isInterruptible = true;
    } else {
      // Đang đi giữa đường -> cập nhật điểm trung gian gần nhất theo tỷ lệ tiến độ
      const span = Math.max(
        1,
        next.activeTravel.expectedArrivalGameMinutes - next.activeTravel.startedAtGameMinutes
      );
      const ratio = Math.max(
        0,
        Math.min(1, (time.totalGameMinutes - next.activeTravel.startedAtGameMinutes) / span)
      );
      const idx = Math.min(
        next.activeTravel.routeLocationIds.length - 1,
        Math.floor(ratio * next.activeTravel.routeLocationIds.length)
      );
      if (idx >= 0 && next.activeTravel.routeLocationIds[idx]) {
        next.currentLocationId = next.activeTravel.routeLocationIds[idx];
      }
      next.currentActivity = 'walking';
      next.lastSimulatedGameMinutes = time.totalGameMinutes;
      next.updatedAt = new Date().toISOString();
      return { nextState: next, eventHook: null };
    }
  }

  const getEnv = (locId: string) => {
    const loc = getLocationById(locId);
    return loc ? computeLocationEnvironment(loc, time, weatherOverrides) : null;
  };

  const candidates = evaluateUtilityCandidates(profile, next, time, getEnv);
  const chosen = candidates[0];
  const currentEnv = getEnv(next.currentLocationId);

  const trace: NPCDecisionTrace = {
    decidedAtGameMinutes: time.totalGameMinutes,
    chosenAction: chosen.action,
    chosenLocationId: chosen.targetLocationId,
    reason: chosen.reason,
    weatherObserved: currentEnv?.weather ?? 'Nhiều mây',
    topCandidates: candidates.slice(0, 3),
  };
  next.lastDecisionTrace = trace;

  // Nếu mục tiêu đang theo đuổi trùng với địa điểm & hoạt động -> tăng nhẹ tiến độ
  for (const goal of next.goals) {
    if (
      goal.status === 'active' &&
      goal.targetLocationId === next.currentLocationId &&
      elapsedMinutes >= 20
    ) {
      goal.progress = Math.min(100, goal.progress + Math.max(4, Math.round(elapsedHours * 8)));
      if (goal.progress >= 100) {
        goal.status = 'completed';
      }
    }
  }

  let createdHook: NPCEventHook | null = null;

  // Nếu cần di chuyển sang địa điểm khác -> bắt buộc dùng computeShortestRoute từ Prompt 05
  if (chosen.targetLocationId !== next.currentLocationId) {
    const route = computeShortestRoute(
      next.currentLocationId,
      chosen.targetLocationId,
      buildNpcExplorationProxy(profile),
      buildNpcProgressionProxy(profile),
      time,
      weatherOverrides
    );

    if (route.reachable && route.steps.length > 0) {
      // Quy đổi quãng đường thành phút trong game (tối thiểu 4 phút game, tỷ lệ thực tế)
      const travelGameMinutes = Math.max(4, Math.ceil(route.totalEstimatedSeconds * 0.8));
      if (elapsedMinutes >= travelGameMinutes) {
        // Nếu bước mô phỏng trôi qua đủ lâu hơn hành trình (ví dụ offline catchup), hoàn tất luôn tuyến đường hợp lệ
        next.currentLocationId = chosen.targetLocationId;
        next.currentActivity = chosen.action;
        next.activityDetail = chosen.reason;
        next.isInterruptible = chosen.action !== 'sleeping' && chosen.action !== 'teaching';
      } else {
        next.activeTravel = {
          originId: next.currentLocationId,
          destinationId: chosen.targetLocationId,
          routeLocationIds: route.steps.map((s) => s.toId),
          startedAtGameMinutes: time.totalGameMinutes,
          expectedArrivalGameMinutes: time.totalGameMinutes + travelGameMinutes,
          reason: chosen.reason,
        };
        next.currentActivity = 'walking';
        next.activityDetail = `Đang di chuyển tới ${getLocationById(chosen.targetLocationId)?.name || chosen.targetLocationId}`;
        next.isInterruptible = true;
      }
    } else if (!route.reachable) {
      // Bị khóa / đóng cửa -> ghi nhận lỡ lịch trình thay vì dịch chuyển xuyên tường
      const note = `${time.formattedTime}: Không thể tới ${getLocationById(chosen.targetLocationId)?.name || chosen.targetLocationId} (${route.reason || 'đang khóa'}).`;
      if (!next.missedScheduleNotes.includes(note)) {
        next.missedScheduleNotes.push(note);
        if (next.missedScheduleNotes.length > 8) {
          next.missedScheduleNotes = next.missedScheduleNotes.slice(-8);
        }
      }
      next.currentActivity = 'idle';
      next.activityDetail = 'Tạm điều chỉnh lịch do lối đi đang đóng';
      next.isInterruptible = true;
      createdHook = {
        hookId: `hk_${profile.npcId}_${time.totalGameMinutes}`,
        npcId: profile.npcId,
        triggerType: 'location_encounter',
        summary: `${profile.fullName} phải đổi hướng vì ${getLocationById(chosen.targetLocationId)?.name || chosen.targetLocationId} đang đóng hoặc bị khóa.`,
        readyForStoryEngine: true,
        createdAtGameMinutes: time.totalGameMinutes,
      };
    }
  } else {
    // Đã ở đúng địa điểm -> đảm bảo state machine nhất quán (không bao giờ sleeping nếu không phải ngủ)
    next.currentActivity = chosen.action;
    next.activityDetail = chosen.reason;
    next.isInterruptible = chosen.action !== 'sleeping' && chosen.action !== 'teaching';
  }

  next.lastSimulatedGameMinutes = time.totalGameMinutes;
  next.updatedAt = new Date().toISOString();
  return { nextState: next, eventHook: createdHook };
}

/**
 * Mô phỏng tương tác tự chủ giữa 2 NPC đang ở cùng địa điểm (0 lượt gọi AI).
 * Chỉ chia sẻ thông tin không bí mật, tạo ký ức thật & tác động cảm xúc cho cả hai phía.
 */
export function runNpcToNpcInteraction(
  npcA: NPCStaticProfile,
  stateA: NPCDynamicState,
  memA: NPCMemoryContainer,
  npcB: NPCStaticProfile,
  stateB: NPCDynamicState,
  memB: NPCMemoryContainer,
  time: WorldTimeSnapshot
): NPCInteractionRecord | null {
  if (stateA.currentLocationId !== stateB.currentLocationId) return null;
  if (
    !stateA.isInterruptible ||
    !stateB.isInterruptible ||
    stateA.currentActivity === 'walking' ||
    stateB.currentActivity === 'walking'
  ) {
    return null;
  }

  const locName = getLocationById(stateA.currentLocationId)?.name || stateA.currentLocationId;
  const bothStudents = npcA.group === 'student' && npcB.group === 'student';
  const highConflict =
    (npcA.personality.scores.aggressiveness + npcB.personality.scores.aggressiveness) / 2 > 55 &&
    Math.abs(npcA.personality.scores.honesty - npcB.personality.scores.honesty) > 30;

  let kind: NPCInteractionRecord['kind'] = 'chat';
  let summary = '';
  let emotionForA: NPCDynamicState['emotion']['currentEmotion'] = 'Vui vẻ';
  let emotionForB: NPCDynamicState['emotion']['currentEmotion'] = 'Vui vẻ';
  let valence = 12;
  let trustDelta = 2;

  if (highConflict) {
    kind = 'debate';
    summary = `${npcA.nickname} và ${npcB.nickname} tranh luận khá căng thẳng về quan điểm phép thuật tại ${locName}.`;
    emotionForA = 'Thất vọng';
    emotionForB = 'Tức giận';
    valence = -18;
    trustDelta = -2;
  } else if (bothStudents && (stateA.currentActivity === 'studying' || stateB.currentActivity === 'studying')) {
    kind = 'study_together';
    summary = `${npcA.nickname} và ${npcB.nickname} cùng trao đổi bài vở tại ${locName}.`;
    emotionForA = 'Tò mò';
    emotionForB = 'Hào hứng';
    valence = 15;
    trustDelta = 3;
  } else if (npcA.group === 'merchant' || npcB.group === 'merchant') {
    kind = 'trade';
    summary = `${npcA.nickname} hỏi thăm hàng hóa và tình hình thị trấn cùng ${npcB.nickname} ở ${locName}.`;
    emotionForA = 'Vui vẻ';
    emotionForB = 'Vui vẻ';
    valence = 10;
  } else {
    kind = 'greet';
    summary = `${npcA.nickname} và ${npcB.nickname} chào hỏi và chia sẻ vài câu chuyện đời thường tại ${locName}.`;
  }

  // Trao đổi tối đa 1 sự thật phi-bí-mật nếu có (CHỐNG rò rỉ thông tin toàn tri hoặc bí mật)
  const shareableA = memA.semantic.find((s) => !s.isSecretOrSensitive);
  if (shareableA && !highConflict) {
    addOrUpdateSemanticMemory(memB, {
      topic: shareableA.topic,
      fact: shareableA.fact,
      confidence: Math.max(55, shareableA.confidence - 10),
      source: `Nghe ${npcA.fullName} kể tại ${locName}`,
      learnedAtGameMinutes: time.totalGameMinutes,
      isSecretOrSensitive: false,
    });
  }

  stateA.emotion = applyEmotionStimulus(
    stateA.emotion,
    npcA,
    emotionForA,
    highConflict ? 62 : 45,
    valence,
    summary,
    time.totalGameMinutes
  );
  stateB.emotion = applyEmotionStimulus(
    stateB.emotion,
    npcB,
    emotionForB,
    highConflict ? 64 : 45,
    valence,
    summary,
    time.totalGameMinutes
  );

  addEpisodicMemory(memA, {
    tier: highConflict ? 'important' : 'minor',
    subjectIds: [npcB.npcId],
    locationId: stateA.currentLocationId,
    summary,
    emotionAtTime: stateA.emotion.currentEmotion,
    emotionalImpact: valence,
    gameMinutes: time.totalGameMinutes,
  });

  addEpisodicMemory(memB, {
    tier: highConflict ? 'important' : 'minor',
    subjectIds: [npcA.npcId],
    locationId: stateB.currentLocationId,
    summary,
    emotionAtTime: stateB.emotion.currentEmotion,
    emotionalImpact: valence,
    gameMinutes: time.totalGameMinutes,
  });

  updateSocialMemoryOnInteraction(memA, {
    entityId: npcB.npcId,
    displayName: npcB.fullName,
    entityKind: 'npc',
    locationId: stateA.currentLocationId,
    gameMinutes: time.totalGameMinutes,
    trustDelta,
    familiarityDelta: 4,
  });

  updateSocialMemoryOnInteraction(memB, {
    entityId: npcA.npcId,
    displayName: npcA.fullName,
    entityKind: 'npc',
    locationId: stateB.currentLocationId,
    gameMinutes: time.totalGameMinutes,
    trustDelta,
    familiarityDelta: 4,
  });

  const recordPayload = {
    actorAId: npcA.npcId,
    actorAName: npcA.fullName,
    actorBId: npcB.npcId,
    actorBName: npcB.fullName,
    locationId: stateA.currentLocationId,
    kind,
    summary,
    emotionDelta: `${emotionForA} / ${emotionForB}`,
    gameMinutes: time.totalGameMinutes,
  };

  const savedA = appendInteractionHistory(memA, recordPayload);
  appendInteractionHistory(memB, recordPayload);
  return savedA;
}

export type { NPCActivityState };
