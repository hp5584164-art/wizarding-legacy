import type {
  AcademyOperationalStatus,
  ChangeOriginKind,
  ChangeProvenanceRecord,
  EnvironmentalWorldState,
  GroupStatus,
  InstitutionalState,
  LivingGroupRecord,
  LivingLocationState,
  LivingRumorRecord,
  LocationActivityLevel,
  LocationSafetyLevel,
  NPCEvolutionLogEntry,
  WorldChronicleEntry,
  WorldNewsItem,
} from '../types/livingWorld';
import type { NPCDynamicState, NPCStaticProfile } from '../types/npc';
import type { NPCSocialGraphStore } from '../types/relationship';
import type { RegionId, WeatherType, WorldTimeSnapshot } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';
import { computeRegionWeather } from '../world/worldTimeWeather';
import { makeDirectionalKey } from '../relationship/relationshipRules';

export const LIVING_WORLD_BOUNDS = Object.freeze({
  MAX_OFFLINE_MILESTONES: 8,
  MAX_CHRONICLE_ENTRIES: 80,
  MAX_PROVENANCE_ENTRIES: 120,
  MAX_NEWS_ENTRIES: 40,
  MAX_NPC_EVOLUTION_ENTRIES: 60,
  MAX_LOCATION_HISTORY: 20,
  MAX_GROUP_HISTORY: 20,
  MAX_PROCESSED_BATCH_KEYS: 80,
  MAX_EXECUTED_CHAIN_KEYS: 80,
  MAX_PROCESSED_ACTION_IDS: 120,
});

export interface SimulationMilestoneBatch {
  batchKey: string;
  fromGameMinutes: number;
  toGameMinutes: number;
}

export function clampScore(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function computeEnvironmentSnapshot(
  worldTime: WorldTimeSnapshot,
  weatherOverrides?: Partial<Record<RegionId, WeatherType>>
): EnvironmentalWorldState {
  const regions: RegionId[] = ['reg_academy', 'reg_town', 'reg_nature', 'reg_secrets'];
  const weatherByRegion = {} as Record<RegionId, WeatherType>;
  const temperatureCByRegion = {} as Record<RegionId, number>;

  const baseTempBySeason: Record<WorldTimeSnapshot['season'], number> = {
    Xuân: 19,
    Hạ: 28,
    Thu: 15,
    Đông: 3,
  };
  const phaseDelta: Record<WorldTimeSnapshot['dayPhase'], number> = {
    'Bình minh': -3,
    'Buổi sáng': 1,
    'Buổi trưa': 4,
    'Buổi chiều': 2,
    'Hoàng hôn': -1,
    'Ban đêm': -5,
  };
  const regionDelta: Record<RegionId, number> = {
    reg_academy: 0,
    reg_town: 1,
    reg_nature: -2,
    reg_secrets: -3,
  };

  const phenomenaSet = new Set<string>();
  for (const r of regions) {
    const weather = computeRegionWeather(r, worldTime, weatherOverrides);
    weatherByRegion[r] = weather;
    const weatherTempShift =
      weather === 'Trời nắng' ? 2 : weather === 'Tuyết' ? -4 : weather === 'Mưa lớn' ? -3 : 0;
    temperatureCByRegion[r] =
      baseTempBySeason[worldTime.season] +
      phaseDelta[worldTime.dayPhase] +
      regionDelta[r] +
      weatherTempShift;

    if (weather === 'Mưa sao ma thuật') {
      phenomenaSet.add('Mưa sao ma thuật xuất hiện nhẹ trên vùng trời Học viện & Di tích.');
    } else if (weather === 'Mưa lớn') {
      phenomenaSet.add('Mưa lớn kéo dài làm đường mòn quanh Đại Ngàn trơn trượt.');
    } else if (weather === 'Tuyết') {
      phenomenaSet.add('Tuyết đầu mùa phủ trắng mái tháp cổ và Phố Đèn Hổ Phách.');
    } else if (weather === 'Sương mù' && r === 'reg_nature') {
      phenomenaSet.add('Sương mù dày đặc bao phủ Bìa Rừng Cổ Thụ.');
    }
  }

  if (phenomenaSet.size === 0) {
    phenomenaSet.add(`Nhịp thời tiết ${worldTime.season.toLowerCase()} ôn hòa, dòng ma lực ổn định.`);
  }

  return {
    season: worldTime.season,
    dayPhase: worldTime.dayPhase,
    weatherByRegion,
    temperatureCByRegion,
    ambientPhenomena: Array.from(phenomenaSet),
    updatedAtGameMinutes: worldTime.totalGameMinutes,
  };
}

/**
 * Chia khoảng thời gian offline dài thành tối đa 8 batch mốc để không tạo hàng ngàn task rời rạc.
 */
export function computeOfflineSimulationMilestones(
  lastSimulatedGameMinutes: number,
  currentGameMinutes: number
): SimulationMilestoneBatch[] {
  if (currentGameMinutes <= lastSimulatedGameMinutes) {
    return [];
  }
  const elapsed = currentGameMinutes - lastSimulatedGameMinutes;
  if (elapsed <= 180) {
    return [
      {
        batchKey: `sim_batch:${lastSimulatedGameMinutes}_${currentGameMinutes}`,
        fromGameMinutes: lastSimulatedGameMinutes,
        toGameMinutes: currentGameMinutes,
      },
    ];
  }

  const batchCount = Math.min(
    LIVING_WORLD_BOUNDS.MAX_OFFLINE_MILESTONES,
    Math.max(2, Math.ceil(elapsed / 360))
  );
  const stepSize = elapsed / batchCount;
  const batches: SimulationMilestoneBatch[] = [];
  let prev = lastSimulatedGameMinutes;
  for (let i = 1; i <= batchCount; i++) {
    const next =
      i === batchCount
        ? currentGameMinutes
        : Math.round(lastSimulatedGameMinutes + stepSize * i);
    if (next > prev) {
      batches.push({
        batchKey: `sim_batch:${prev}_${next}`,
        fromGameMinutes: prev,
        toGameMinutes: next,
      });
      prev = next;
    }
  }
  return batches;
}

export function appendBoundedProvenance(
  list: ChangeProvenanceRecord[],
  entry: ChangeProvenanceRecord
): ChangeProvenanceRecord[] {
  const next = [...list, entry];
  if (next.length <= LIVING_WORLD_BOUNDS.MAX_PROVENANCE_ENTRIES) {
    return next;
  }
  return next.slice(-LIVING_WORLD_BOUNDS.MAX_PROVENANCE_ENTRIES);
}

export function appendBoundedChronicle(
  list: WorldChronicleEntry[],
  entry: WorldChronicleEntry
): WorldChronicleEntry[] {
  const next = [...list, entry];
  if (next.length <= LIVING_WORLD_BOUNDS.MAX_CHRONICLE_ENTRIES) {
    return next;
  }
  // Giữ mốc đầu tiên của lịch sử + các mốc mới nhất
  return [next[0], ...next.slice(-(LIVING_WORLD_BOUNDS.MAX_CHRONICLE_ENTRIES - 1))];
}

export function appendBoundedNews(list: WorldNewsItem[], entry: WorldNewsItem): WorldNewsItem[] {
  const next = [...list, entry];
  if (next.length <= LIVING_WORLD_BOUNDS.MAX_NEWS_ENTRIES) {
    return next;
  }
  return next.slice(-LIVING_WORLD_BOUNDS.MAX_NEWS_ENTRIES);
}

export function appendBoundedNpcEvolution(
  list: NPCEvolutionLogEntry[],
  entry: NPCEvolutionLogEntry
): NPCEvolutionLogEntry[] {
  const next = [...list, entry];
  if (next.length <= LIVING_WORLD_BOUNDS.MAX_NPC_EVOLUTION_ENTRIES) {
    return next;
  }
  return next.slice(-LIVING_WORLD_BOUNDS.MAX_NPC_EVOLUTION_ENTRIES);
}

export function checkEventChainCycle(
  executedEventChainKeys: string[],
  chainKey: string
): { allowed: boolean; reason?: string } {
  if (!chainKey) {
    return { allowed: false, reason: 'Thiếu khóa chuỗi sự kiện.' };
  }
  if (executedEventChainKeys.includes(chainKey)) {
    return {
      allowed: false,
      reason: `Chuỗi sự kiện "${chainKey}" đã chạy trước đó — chặn vòng lặp vô hạn.`,
    };
  }
  return { allowed: true };
}

export function recordLocationChange(input: {
  location: LivingLocationState;
  newSafety?: LocationSafetyLevel;
  newActivity?: LocationActivityLevel;
  newOpenOverride?: boolean | null;
  closedOverrideReason?: string | null;
  triggerEventId: string;
  reason: string;
  gameMinutes: number;
  nowIso: string;
  visibilityScope: 'personal' | 'shared';
  changeOrigin: ChangeOriginKind;
  permanentNote?: string;
  provenanceList: ChangeProvenanceRecord[];
  involvedEntityIds?: string[];
}): {
  location: LivingLocationState;
  provenance: ChangeProvenanceRecord[];
  changed: boolean;
} {
  const prevSafety = input.location.safetyLevel;
  const prevActivity = input.location.activityLevel;
  const prevOpen = input.location.isOpenOverride;

  const targetSafety = input.newSafety ?? prevSafety;
  const targetActivity = input.newActivity ?? prevActivity;
  const targetOpen =
    input.newOpenOverride !== undefined ? input.newOpenOverride : prevOpen;
  const targetClosedReason =
    input.closedOverrideReason !== undefined
      ? input.closedOverrideReason
      : input.location.closedOverrideReason;

  const hasDiff =
    prevSafety !== targetSafety ||
    prevActivity !== targetActivity ||
    prevOpen !== targetOpen ||
    Boolean(input.permanentNote);

  if (!hasDiff) {
    return {
      location: input.location,
      provenance: input.provenanceList,
      changed: false,
    };
  }

  const changeRec = {
    changeId: `locchg_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    locationId: input.location.locationId,
    previousSafety: prevSafety,
    newSafety: targetSafety,
    previousActivity: prevActivity,
    newActivity: targetActivity,
    previousOpenOverride: prevOpen,
    newOpenOverride: targetOpen,
    triggerEventId: input.triggerEventId,
    reason: input.reason,
    gameMinutes: input.gameMinutes,
    timestamp: input.nowIso,
    visibilityScope: input.visibilityScope,
  };

  const permanentChanges = [...input.location.permanentChanges];
  if (input.permanentNote && !permanentChanges.includes(input.permanentNote)) {
    permanentChanges.push(input.permanentNote);
  }

  const recentEvents = [
    ...input.location.recentEvents,
    `${input.reason} (phút ${input.gameMinutes})`,
  ].slice(-8);

  const nextLocation: LivingLocationState = {
    ...input.location,
    safetyLevel: targetSafety,
    activityLevel: targetActivity,
    isOpenOverride: targetOpen,
    closedOverrideReason: targetOpen === false ? targetClosedReason : null,
    permanentChanges,
    recentEvents,
    lastChangedAtGameMinutes: input.gameMinutes,
    lastTriggerEventId: input.triggerEventId,
    history: [...input.location.history, changeRec].slice(
      -LIVING_WORLD_BOUNDS.MAX_LOCATION_HISTORY
    ),
  };

  const provenance = appendBoundedProvenance(input.provenanceList, {
    provenanceId: `prov_loc_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    targetType: 'location',
    targetId: input.location.locationId,
    fieldOrAspect: 'safety_activity_access',
    previousValue: `${prevSafety}/${prevActivity}/open=${String(prevOpen)}`,
    newValue: `${targetSafety}/${targetActivity}/open=${String(targetOpen)}`,
    cause: input.reason,
    triggerEventId: input.triggerEventId,
    involvedEntityIds: input.involvedEntityIds ?? [],
    scope: input.visibilityScope,
    gameMinutes: input.gameMinutes,
    timestamp: input.nowIso,
    reversible: !input.permanentNote,
    changeOrigin: input.changeOrigin,
  });

  return { location: nextLocation, provenance, changed: true };
}

export function evolveLocationsStep(input: {
  locationsById: Record<string, LivingLocationState>;
  environment: EnvironmentalWorldState;
  institutional: InstitutionalState;
  worldTime: WorldTimeSnapshot;
  gameMinutes: number;
  nowIso: string;
  visibilityScope: 'personal' | 'shared';
  provenanceList: ChangeProvenanceRecord[];
}): {
  locationsById: Record<string, LivingLocationState>;
  provenanceList: ChangeProvenanceRecord[];
  changedLocationIds: string[];
} {
  let provenance = input.provenanceList;
  const nextLocations: Record<string, LivingLocationState> = { ...input.locationsById };
  const changedLocationIds: string[] = [];

  for (const [locId, current] of Object.entries(input.locationsById)) {
    const worldLoc = getLocationById(locId);
    if (!worldLoc) continue;

    let updated = {
      ...current,
      seasonalNote: `Mùa ${input.worldTime.season} (${input.worldTime.dayPhase}) — Thời tiết vùng: ${input.environment.weatherByRegion[worldLoc.regionId]}`,
    };

    const regionWeather = input.environment.weatherByRegion[worldLoc.regionId];
    let targetSafety: LocationSafetyLevel = current.safetyLevel;
    let targetActivity: LocationActivityLevel = current.activityLevel;
    let targetOpenOverride: boolean | null | undefined = undefined;
    let closedReason: string | null | undefined = undefined;
    let changeReason = '';
    let triggerId = 'env_cycle';

    // 1. Chính sách giới nghiêm hoặc tăng cường an ninh của Học viện ảnh hưởng trực tiếp tới Thư viện / Kho niêm phong
    if (
      input.institutional.academyStatus === 'restricted_curfew' &&
      input.worldTime.dayPhase === 'Ban đêm' &&
      (locId === 'loc_acad_library' || locId === 'loc_acad_training_yard')
    ) {
      targetSafety = 'guarded';
      targetActivity = 'restricted';
      targetOpenOverride = false;
      closedReason = 'Đóng cửa tạm thời do lệnh giới nghiêm ban đêm của Hội đồng Giáo sư.';
      changeReason = 'Áp dụng lệnh giới nghiêm ban đêm tại khu vực Học viện.';
      triggerId = 'inst_curfew_night';
    } else if (
      current.isOpenOverride === false &&
      current.lastTriggerEventId === 'inst_curfew_night' &&
      (input.worldTime.dayPhase !== 'Ban đêm' ||
        input.institutional.academyStatus !== 'restricted_curfew')
    ) {
      targetActivity = 'normal';
      targetOpenOverride = null;
      closedReason = null;
      changeReason = 'Mở cửa trở lại khi hết giờ giới nghiêm ban đêm.';
      triggerId = 'inst_curfew_lifted';
    } else if (
      locId === 'loc_nat_deep_forest' &&
      (regionWeather === 'Mưa lớn' || regionWeather === 'Sương mù') &&
      current.safetyLevel !== 'hazardous'
    ) {
      targetSafety = 'hazardous';
      targetActivity = 'quiet';
      changeReason = `Thời tiết ${regionWeather.toLowerCase()} làm Rừng Sâu trở nên nguy hiểm hơn.`;
      triggerId = 'env_weather_forest_hazard';
    } else if (
      locId === 'loc_nat_deep_forest' &&
      regionWeather !== 'Mưa lớn' &&
      regionWeather !== 'Sương mù' &&
      current.lastTriggerEventId === 'env_weather_forest_hazard'
    ) {
      targetSafety = 'tense';
      changeReason = 'Thời tiết quanh Rừng Sâu quang đãng trở lại.';
      triggerId = 'env_weather_forest_clear';
    } else if (
      locId === 'loc_town_square' &&
      input.worldTime.day % 7 === 0 &&
      input.worldTime.dayPhase !== 'Ban đêm' &&
      current.activityLevel !== 'bustling'
    ) {
      targetActivity = 'bustling';
      changeReason = 'Phiên chợ cuối tuần tại Quảng Trường Đồng Hồ Đá thu hút đông người dân.';
      triggerId = 'town_market_day';
    } else if (
      locId === 'loc_town_square' &&
      current.lastTriggerEventId === 'town_market_day' &&
      (input.worldTime.day % 7 !== 0 || input.worldTime.dayPhase === 'Ban đêm')
    ) {
      targetActivity = 'normal';
      changeReason = 'Phiên chợ Quảng Trường đã tan, nhịp sinh hoạt trở lại bình thường.';
      triggerId = 'town_market_end';
    }

    if (changeReason) {
      const res = recordLocationChange({
        location: updated,
        newSafety: targetSafety,
        newActivity: targetActivity,
        newOpenOverride: targetOpenOverride,
        closedOverrideReason: closedReason,
        triggerEventId: triggerId,
        reason: changeReason,
        gameMinutes: input.gameMinutes,
        nowIso: input.nowIso,
        visibilityScope: input.visibilityScope,
        changeOrigin: 'simulation',
        provenanceList: provenance,
      });
      updated = res.location;
      provenance = res.provenance;
      if (res.changed) {
        changedLocationIds.push(locId);
      }
    }

    nextLocations[locId] = updated;
  }

  return {
    locationsById: nextLocations,
    provenanceList: provenance,
    changedLocationIds,
  };
}

export function evolveGroupsStep(input: {
  groupsById: Record<string, LivingGroupRecord>;
  institutionalStatus: AcademyOperationalStatus;
  worldTime: WorldTimeSnapshot;
  gameMinutes: number;
  nowIso: string;
  scope: 'personal' | 'shared';
  provenanceList: ChangeProvenanceRecord[];
}): {
  groupsById: Record<string, LivingGroupRecord>;
  provenanceList: ChangeProvenanceRecord[];
  changedGroupIds: string[];
} {
  let provenance = input.provenanceList;
  const nextGroups: Record<string, LivingGroupRecord> = {};
  const changedGroupIds: string[] = [];

  for (const [gid, g] of Object.entries(input.groupsById)) {
    // Chỉ tiến hóa nhóm định kỳ mỗi >= 360 phút game (6 giờ game) để tránh nhiễu
    if (input.gameMinutes - g.updatedAtGameMinutes < 360) {
      nextGroups[gid] = g;
      continue;
    }

    let resourcesDelta = 0;
    let influenceDelta = 0;
    let summary = '';
    let nextStatus: GroupStatus = g.status;

    if (gid === 'grp_scholar_archive' && input.worldTime.dayPhase !== 'Ban đêm') {
      resourcesDelta = 1;
      influenceDelta = 1;
      summary = 'Hội Nghiên Cứu Cổ Ngữ hoàn tất một đợt đối chiếu bản chép cổ tại Thư Viện.';
    } else if (gid === 'grp_amber_guild' && input.worldTime.day % 7 === 0) {
      resourcesDelta = 2;
      influenceDelta = 1;
      summary = 'Nghiệp Đoàn Phố Đèn Hổ Phách thu hút thêm giao thương vào phiên chợ cuối tuần.';
    } else if (
      gid === 'grp_academy_council' &&
      input.institutionalStatus !== 'open'
    ) {
      influenceDelta = 1;
      summary = 'Hội Đồng Giáo Sư tăng cường điều phối an ninh toàn khuôn viên Học viện.';
    } else if (gid === 'grp_forest_keepers') {
      summary = 'Nhóm Bảo Hộ Bìa Rừng duy trì tuần tra và chăm sóc sinh vật huyền bí.';
      influenceDelta = 1;
    }

    const nextRes = clampScore(g.resources + resourcesDelta, 0, 100);
    const nextInf = clampScore(g.influence + influenceDelta, 0, 100);

    if (nextRes <= 20) {
      nextStatus = 'strained';
    } else if (nextInf >= 70 && nextStatus === 'stable') {
      nextStatus = 'growing';
    }

    if (summary && (nextRes !== g.resources || nextInf !== g.influence || nextStatus !== g.status)) {
      const logEntry = {
        logId: `glog_${input.gameMinutes}_${gid.slice(-4)}`,
        gameMinutes: input.gameMinutes,
        timestamp: input.nowIso,
        summary,
        triggerEventId: 'sim_group_tick',
        statusAfter: nextStatus,
      };
      const updatedGroup: LivingGroupRecord = {
        ...g,
        resources: nextRes,
        influence: nextInf,
        status: nextStatus,
        activityHistory: [...g.activityHistory, logEntry].slice(
          -LIVING_WORLD_BOUNDS.MAX_GROUP_HISTORY
        ),
        updatedAtGameMinutes: input.gameMinutes,
      };
      nextGroups[gid] = updatedGroup;
      changedGroupIds.push(gid);

      provenance = appendBoundedProvenance(provenance, {
        provenanceId: `prov_grp_${input.gameMinutes}_${gid.slice(-4)}`,
        targetType: 'social_group',
        targetId: gid,
        fieldOrAspect: 'resources_influence_status',
        previousValue: `res=${g.resources},inf=${g.influence},st=${g.status}`,
        newValue: `res=${nextRes},inf=${nextInf},st=${nextStatus}`,
        cause: summary,
        triggerEventId: 'sim_group_tick',
        involvedEntityIds: g.memberNpcIds,
        scope: input.scope,
        gameMinutes: input.gameMinutes,
        timestamp: input.nowIso,
        reversible: true,
        changeOrigin: 'simulation',
      });
    } else {
      nextGroups[gid] = g;
    }
  }

  return {
    groupsById: nextGroups,
    provenanceList: provenance,
    changedGroupIds,
  };
}

/**
 * Lan truyền tin đồn KHÔNG TOÀN TRI (§9):
 * Tin đồn chỉ truyền qua:
 * 1) NPC đang đứng ở cùng một địa điểm với người đã biết tin đồn, HOẶC
 * 2) NPC có liên kết xã hội đủ gần (familiarity >= 40 hoặc trust >= 30) hoặc cùng Nhóm xã hội.
 * Hoàn toàn không phát sóng cho NPC cô lập ở nơi khác không có kết nối.
 */
export function propagateRumorsStep(input: {
  rumorsById: Record<string, LivingRumorRecord>;
  npcProfiles: NPCStaticProfile[];
  npcStatesById: Record<string, NPCDynamicState>;
  socialGraph: NPCSocialGraphStore | null;
  groupsById: Record<string, LivingGroupRecord>;
  gameMinutes: number;
}): {
  rumorsById: Record<string, LivingRumorRecord>;
  relayedCount: number;
} {
  const npcById = new Map(input.npcProfiles.map((n) => [n.npcId, n]));
  const nextRumors: Record<string, LivingRumorRecord> = {};
  let relayedCount = 0;

  // Xây dựng map cùng nhóm để kiểm tra kết nối hợp lệ
  const groupMembersMap = new Map<string, Set<string>>();
  for (const g of Object.values(input.groupsById)) {
    for (const m of g.memberNpcIds) {
      const set = groupMembersMap.get(m) ?? new Set<string>();
      for (const peer of g.memberNpcIds) {
        if (peer !== m) set.add(peer);
      }
      groupMembersMap.set(m, set);
    }
  }

  for (const [id, rumor] of Object.entries(input.rumorsById)) {
    // Tối đa 1 bước lan truyền mỗi tin đồn trong 1 nhịp để tốc độ lan truyền thực tế
    if (input.gameMinutes - rumor.lastRelayedAtGameMinutes < 90) {
      nextRumors[id] = rumor;
      continue;
    }

    const updated = {
      ...rumor,
      knownByNpcIds: [...rumor.knownByNpcIds],
      believedByNpcIds: [...rumor.believedByNpcIds],
      doubtedByNpcIds: [...rumor.doubtedByNpcIds],
      relayedByNpcIds: [...rumor.relayedByNpcIds],
    };

    let propagatedThisStep = false;
    for (const tellerId of rumor.knownByNpcIds) {
      if (propagatedThisStep) break;
      const tellerProfile = npcById.get(tellerId);
      const tellerState = input.npcStatesById[tellerId];
      if (!tellerProfile || !tellerState) continue;

      // NPC quá khép kín (sociability < 30) hiếm khi tự đi kể tin đồn
      if (tellerProfile.personality.scores.sociability < 30 && updated.prominence < 75) {
        continue;
      }

      for (const listener of input.npcProfiles) {
        if (listener.npcId === tellerId) continue;
        if (updated.knownByNpcIds.includes(listener.npcId)) continue;

        const listenerState = input.npcStatesById[listener.npcId];
        if (!listenerState) continue;

        const sameLocation = tellerState.currentLocationId === listenerState.currentLocationId;
        const graphKey = makeDirectionalKey(tellerId, listener.npcId);
        const rel = input.socialGraph?.relationshipsByKey[graphKey];
        const hasSocialLink =
          Boolean(rel && (rel.metrics.familiarity >= 40 || rel.metrics.trust >= 30)) ||
          Boolean(groupMembersMap.get(tellerId)?.has(listener.npcId));

        if (!sameLocation && !hasSocialLink) {
          continue;
        }

        // Truyền tin qua 1 hop hợp lệ!
        updated.knownByNpcIds.push(listener.npcId);
        if (!updated.relayedByNpcIds.includes(tellerId)) {
          updated.relayedByNpcIds.push(tellerId);
        }

        // Biến dạng tin đồn nếu người kể ít trung thực hoặc nhiều hiếu kỳ / tin chưa kiểm chứng
        if (
          tellerProfile.personality.scores.honesty < 52 &&
          updated.truthStatus === 'true'
        ) {
          updated.truthStatus = 'distorted';
          updated.credibility = clampScore(updated.credibility - 14, 10, 100);
          updated.content = `${updated.content} (bắt đầu bị thêm thắt khi truyền miệng qua ${tellerProfile.nickname})`;
        }

        // Người nghe đánh giá độ tin cậy theo tính thận trọng & độ trung thực
        const skepticismThreshold =
          listener.personality.scores.cautiousness >= 70 ||
          listener.personality.scores.honesty >= 80
            ? 60
            : 42;
        if (updated.credibility >= skepticismThreshold && updated.truthStatus !== 'false') {
          updated.believedByNpcIds.push(listener.npcId);
        } else {
          updated.doubtedByNpcIds.push(listener.npcId);
        }

        updated.lastRelayedAtGameMinutes = input.gameMinutes;
        relayedCount += 1;
        propagatedThisStep = true;
        break;
      }
    }

    nextRumors[id] = updated;
  }

  return { rumorsById: nextRumors, relayedCount };
}
