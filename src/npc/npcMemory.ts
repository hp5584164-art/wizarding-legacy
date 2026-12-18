import {
  NPC_SCHEMA_VERSION,
  type NPCEmotionType,
  type NPCEpisodicMemory,
  type NPCInteractionRecord,
  type NPCMemoryContainer,
  type NPCMemoryTier,
  type NPCMoodAndEmotion,
  type NPCPersonalityNumeric,
  type NPCSemanticMemory,
  type NPCSocialMemory,
  type NPCStaticProfile,
} from '../types/npc';

const MAX_EPISODIC_RECORDS = 44;
const MAX_SEMANTIC_RECORDS = 36;
const MAX_RECENT_INTERACTIONS = 24;

const TIER_WEIGHT: Record<NPCMemoryTier, number> = {
  minor: 1,
  normal: 2,
  important: 4,
  major: 7,
  permanent: 10,
};

export function createInitialEmotionState(
  profile: NPCStaticProfile,
  gameMinutes: number
): NPCMoodAndEmotion {
  const baselineEmotion: NPCEmotionType =
    profile.personality.scores.curiosity >= 85
      ? 'Tò mò'
      : profile.personality.scores.sociability >= 78
        ? 'Vui vẻ'
        : 'Bình tĩnh';

  return {
    currentEmotion: baselineEmotion,
    emotionIntensity: 35,
    emotionCause: 'Nhịp sinh hoạt thường nhật tại thế giới Nguyệt Ảnh',
    emotionUpdatedAtGameMinutes: gameMinutes,
    emotionDecayPerHour: Math.max(4, Math.round(6 + profile.personality.scores.patience * 0.08)),
    moodLabel: 'Ổn định, tỉnh táo',
    moodValence: 15,
  };
}

export function createInitialMemoryContainer(
  profile: NPCStaticProfile,
  initialGameMinutes: number
): NPCMemoryContainer {
  const semantic: NPCSemanticMemory[] = profile.starterSemanticFacts.map((item, idx) => ({
    memoryId: `sem_init_${profile.npcId}_${idx + 1}`,
    kind: 'semantic',
    topic: item.topic,
    fact: item.fact,
    confidence: item.confidence,
    source: item.source,
    learnedAtGameMinutes: initialGameMinutes,
    isSecretOrSensitive: false,
  }));

  const episodic: NPCEpisodicMemory[] = [
    {
      memoryId: `epi_origin_${profile.npcId}`,
      kind: 'episodic',
      tier: 'permanent',
      subjectIds: [profile.npcId],
      locationId: profile.homeLocationId,
      summary: `${profile.fullName} gắn bó với vai trò ${profile.roleTitle} tại ${profile.houseOrAffiliation}.`,
      emotionAtTime: 'Bình tĩnh',
      emotionalImpact: 10,
      gameMinutes: initialGameMinutes,
      createdAt: new Date().toISOString(),
      recallCount: 0,
      lastRecalledGameMinutes: initialGameMinutes,
    },
  ];

  return {
    schemaVersion: NPC_SCHEMA_VERSION,
    npcId: profile.npcId,
    episodic,
    semantic,
    socialByEntityId: {},
    recentInteractions: [],
    archivedSummaryCount: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function decayEmotionOverTime(
  emotion: NPCMoodAndEmotion,
  currentGameMinutes: number,
  energy: number
): NPCMoodAndEmotion {
  const elapsedMinutes = Math.max(0, currentGameMinutes - emotion.emotionUpdatedAtGameMinutes);
  if (elapsedMinutes < 5) {
    return emotion;
  }
  const elapsedHours = elapsedMinutes / 60;
  const decayAmount = Math.round(elapsedHours * emotion.emotionDecayPerHour);
  const nextIntensity = Math.max(10, emotion.emotionIntensity - decayAmount);

  let nextEmotion = emotion.currentEmotion;
  let nextCause = emotion.emotionCause;
  let nextValence = emotion.moodValence;

  if (energy <= 22 && nextEmotion !== 'Mệt mỏi') {
    nextEmotion = 'Mệt mỏi';
    nextCause = 'Thể lực giảm sút sau nhiều giờ hoạt động';
    nextValence = Math.max(-45, nextValence - 20);
  } else if (nextIntensity <= 20 && emotion.currentEmotion !== 'Bình tĩnh') {
    nextEmotion = 'Bình tĩnh';
    nextCause = 'Cảm xúc đã dịu xuống theo thời gian';
    nextValence = Math.round(nextValence * 0.5);
  }

  const moodLabel =
    nextValence >= 35
      ? 'Phấn chấn, tích cực'
      : nextValence <= -35
        ? 'Căng thẳng, nặng lòng'
        : nextEmotion === 'Mệt mỏi'
          ? 'Mệt mỏi, cần nghỉ ngơi'
          : 'Bình ổn, cân bằng';

  return {
    ...emotion,
    currentEmotion: nextEmotion,
    emotionIntensity: nextIntensity,
    emotionCause: nextCause,
    emotionUpdatedAtGameMinutes: currentGameMinutes,
    moodLabel,
    moodValence: nextValence,
  };
}

export function applyEmotionStimulus(
  emotion: NPCMoodAndEmotion,
  profile: NPCStaticProfile,
  targetEmotion: NPCEmotionType,
  rawIntensity: number,
  valenceDelta: number,
  cause: string,
  gameMinutes: number
): NPCMoodAndEmotion {
  const sensitivityFactor =
    targetEmotion === 'Tức giận'
      ? 0.7 + profile.personality.scores.aggressiveness / 150
      : targetEmotion === 'Lo lắng' || targetEmotion === 'Sợ hãi'
        ? 0.7 + profile.personality.scores.cautiousness / 150
        : targetEmotion === 'Tò mò' || targetEmotion === 'Hào hứng'
          ? 0.75 + profile.personality.scores.curiosity / 150
          : 0.85 + profile.personality.scores.empathy / 200;

  const adjustedIntensity = Math.max(15, Math.min(100, Math.round(rawIntensity * sensitivityFactor)));
  const nextValence = Math.max(-100, Math.min(100, Math.round(emotion.moodValence * 0.65 + valenceDelta)));

  const moodLabel =
    nextValence >= 35
      ? 'Hài lòng, phấn chấn'
      : nextValence <= -35
        ? 'Bất an hoặc bực bội'
        : targetEmotion === 'Mệt mỏi'
          ? 'Uể oải'
          : 'Ổn định';

  return {
    ...emotion,
    currentEmotion: targetEmotion,
    emotionIntensity: adjustedIntensity,
    emotionCause: cause,
    emotionUpdatedAtGameMinutes: gameMinutes,
    moodLabel,
    moodValence: nextValence,
  };
}

function summarizeAndPruneEpisodic(container: NPCMemoryContainer, gameMinutes: number): void {
  if (container.episodic.length <= MAX_EPISODIC_RECORDS) {
    return;
  }

  // Bảo vệ tuyệt đối ký ức important / major / permanent — chỉ nén các ký ức minor & normal cũ nhất
  const protectedMemories = container.episodic.filter(
    (m) => m.tier === 'important' || m.tier === 'major' || m.tier === 'permanent'
  );
  const compressible = container.episodic
    .filter((m) => m.tier === 'minor' || m.tier === 'normal')
    .sort((a, b) => a.gameMinutes - b.gameMinutes);

  const allowedCompressibleCount = Math.max(6, MAX_EPISODIC_RECORDS - protectedMemories.length - 1);
  if (compressible.length <= allowedCompressibleCount) {
    return;
  }

  const toCompress = compressible.slice(0, compressible.length - allowedCompressibleCount);
  const keptCompressible = compressible.slice(compressible.length - allowedCompressibleCount);

  if (toCompress.length > 0) {
    const firstSummary = toCompress[0].summary;
    const summaryMemory: NPCEpisodicMemory = {
      memoryId: `epi_sum_${container.npcId}_${gameMinutes}_${container.archivedSummaryCount + 1}`,
      kind: 'episodic',
      tier: 'normal',
      subjectIds: Array.from(new Set(toCompress.flatMap((m) => m.subjectIds))).slice(0, 6),
      locationId: toCompress[toCompress.length - 1].locationId,
      summary: `Tóm tắt ${toCompress.length} ký ức thường nhật cũ (ví dụ: ${firstSummary}).`,
      emotionAtTime: toCompress[toCompress.length - 1].emotionAtTime,
      emotionalImpact: Math.round(
        toCompress.reduce((acc, m) => acc + m.emotionalImpact, 0) / toCompress.length
      ),
      gameMinutes: toCompress[toCompress.length - 1].gameMinutes,
      createdAt: new Date().toISOString(),
      recallCount: 0,
      lastRecalledGameMinutes: gameMinutes,
      summarizedFromIds: toCompress.map((m) => m.memoryId),
    };
    container.archivedSummaryCount += toCompress.length;
    container.episodic = [...protectedMemories, summaryMemory, ...keptCompressible].sort(
      (a, b) => a.gameMinutes - b.gameMinutes
    );
  }
}

export function addEpisodicMemory(
  container: NPCMemoryContainer,
  input: {
    tier: NPCMemoryTier;
    subjectIds: string[];
    locationId: string;
    summary: string;
    emotionAtTime: NPCEmotionType;
    emotionalImpact: number;
    gameMinutes: number;
  }
): NPCEpisodicMemory {
  const entry: NPCEpisodicMemory = {
    memoryId: `epi_${container.npcId}_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'episodic',
    tier: input.tier,
    subjectIds: Array.from(new Set(input.subjectIds)),
    locationId: input.locationId,
    summary: input.summary.trim(),
    emotionAtTime: input.emotionAtTime,
    emotionalImpact: input.emotionalImpact,
    gameMinutes: input.gameMinutes,
    createdAt: new Date().toISOString(),
    recallCount: 0,
    lastRecalledGameMinutes: input.gameMinutes,
  };
  container.episodic.push(entry);
  summarizeAndPruneEpisodic(container, input.gameMinutes);
  container.updatedAt = new Date().toISOString();
  return entry;
}

export function addOrUpdateSemanticMemory(
  container: NPCMemoryContainer,
  input: {
    topic: string;
    fact: string;
    confidence: number;
    source: string;
    learnedAtGameMinutes: number;
    isSecretOrSensitive?: boolean;
  }
): NPCSemanticMemory {
  const existing = container.semantic.find(
    (s) => s.topic === input.topic && s.fact.toLowerCase() === input.fact.toLowerCase()
  );
  if (existing) {
    existing.confidence = Math.max(existing.confidence, input.confidence);
    existing.learnedAtGameMinutes = input.learnedAtGameMinutes;
    container.updatedAt = new Date().toISOString();
    return existing;
  }

  const created: NPCSemanticMemory = {
    memoryId: `sem_${container.npcId}_${input.learnedAtGameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'semantic',
    topic: input.topic,
    fact: input.fact,
    confidence: Math.max(10, Math.min(100, input.confidence)),
    source: input.source,
    learnedAtGameMinutes: input.learnedAtGameMinutes,
    isSecretOrSensitive: Boolean(input.isSecretOrSensitive),
  };
  container.semantic.push(created);

  if (container.semantic.length > MAX_SEMANTIC_RECORDS) {
    container.semantic.sort((a, b) => b.confidence - a.confidence || b.learnedAtGameMinutes - a.learnedAtGameMinutes);
    container.semantic = container.semantic.slice(0, MAX_SEMANTIC_RECORDS);
  }
  container.updatedAt = new Date().toISOString();
  return created;
}

export function updateSocialMemoryOnInteraction(
  container: NPCMemoryContainer,
  input: {
    entityId: string;
    displayName: string;
    entityKind: 'player' | 'npc';
    locationId: string;
    gameMinutes: number;
    helpedDelta?: number;
    troubledDelta?: number;
    trustDelta?: number;
    familiarityDelta?: number;
  }
): NPCSocialMemory {
  const current = container.socialByEntityId[input.entityId] ?? {
    entityId: input.entityId,
    displayName: input.displayName,
    entityKind: input.entityKind,
    met: false,
    firstMetGameMinutes: null,
    lastSeenGameMinutes: null,
    lastLocationId: null,
    helpedCount: 0,
    troubledCount: 0,
    interactionCount: 0,
    impressionLabel: 'Chưa từng trò chuyện',
    trustEstimate: 0,
    familiarityEstimate: 0,
  };

  if (!current.met) {
    current.met = true;
    current.firstMetGameMinutes = input.gameMinutes;
  }
  current.displayName = input.displayName;
  current.lastSeenGameMinutes = input.gameMinutes;
  current.lastLocationId = input.locationId;
  current.interactionCount += 1;
  current.helpedCount += input.helpedDelta ?? 0;
  current.troubledCount += input.troubledDelta ?? 0;
  current.trustEstimate = Math.max(-100, Math.min(100, current.trustEstimate + (input.trustDelta ?? 2)));
  current.familiarityEstimate = Math.max(
    0,
    Math.min(100, current.familiarityEstimate + (input.familiarityDelta ?? 6))
  );

  if (current.troubledCount > current.helpedCount + 1 || current.trustEstimate <= -25) {
    current.impressionLabel = 'Cảnh giác / Có khúc mắc';
  } else if (current.helpedCount >= 2 || current.trustEstimate >= 35) {
    current.impressionLabel = 'Thiện cảm, đáng tin cậy';
  } else if (current.familiarityEstimate >= 20) {
    current.impressionLabel = 'Đã quen mặt';
  } else {
    current.impressionLabel = 'Mới gặp gỡ gần đây';
  }

  container.socialByEntityId[input.entityId] = current;
  container.updatedAt = new Date().toISOString();
  return current;
}

export function appendInteractionHistory(
  container: NPCMemoryContainer,
  record: Omit<NPCInteractionRecord, 'interactionId' | 'createdAt'>
): NPCInteractionRecord {
  const item: NPCInteractionRecord = {
    ...record,
    interactionId: `int_${record.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };
  container.recentInteractions.push(item);
  if (container.recentInteractions.length > MAX_RECENT_INTERACTIONS) {
    container.recentInteractions = container.recentInteractions.slice(-MAX_RECENT_INTERACTIONS);
  }
  container.updatedAt = new Date().toISOString();
  return item;
}

export function retrieveRelevantMemories(
  container: NPCMemoryContainer,
  query: {
    subjectId?: string;
    locationId?: string;
    keywords?: string[];
    currentGameMinutes: number;
    limit?: number;
  }
): {
  episodic: NPCEpisodicMemory[];
  semantic: NPCSemanticMemory[];
  social: NPCSocialMemory | null;
} {
  const limit = query.limit ?? 4;
  const kwLower = (query.keywords ?? []).map((k) => k.toLowerCase()).filter(Boolean);

  const scoredEpisodic = container.episodic
    .map((m) => {
      let score = TIER_WEIGHT[m.tier] * 10;
      if (query.subjectId && m.subjectIds.includes(query.subjectId)) score += 35;
      if (query.locationId && m.locationId === query.locationId) score += 12;
      const summaryLower = m.summary.toLowerCase();
      for (const kw of kwLower) {
        if (summaryLower.includes(kw)) score += 16;
      }
      const ageHours = Math.max(0, (query.currentGameMinutes - m.gameMinutes) / 60);
      score += Math.max(0, 15 - Math.min(15, ageHours * 0.25));
      return { mem: m, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => {
      entry.mem.recallCount += 1;
      entry.mem.lastRecalledGameMinutes = query.currentGameMinutes;
      return entry.mem;
    });

  const semantic = container.semantic
    .filter((s) => !s.isSecretOrSensitive)
    .map((s) => {
      let score = s.confidence * 0.3;
      const text = `${s.topic} ${s.fact}`.toLowerCase();
      for (const kw of kwLower) {
        if (text.includes(kw)) score += 25;
      }
      return { sem: s, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.sem);

  const social = query.subjectId ? container.socialByEntityId[query.subjectId] ?? null : null;

  return {
    episodic: scoredEpisodic,
    semantic,
    social,
  };
}

/**
 * Điều chỉnh tính cách rất chậm theo sự kiện lớn (luôn kèm lý do rõ ràng, giới hạn biên độ).
 */
export function evolvePersonalitySlowly(
  profile: NPCStaticProfile,
  axis: keyof NPCPersonalityNumeric,
  requestedDelta: number,
  reason: string
): number {
  const clampedDelta = Math.max(-3, Math.min(3, Math.round(requestedDelta)));
  if (clampedDelta === 0) return 0;

  const current = profile.personality.scores[axis];
  const next = Math.max(1, Math.min(100, current + clampedDelta));
  const actualDelta = next - current;
  if (actualDelta === 0) return 0;

  profile.personality.scores[axis] = next;
  profile.personality.evolutionLog.push({
    timestamp: new Date().toISOString(),
    axis,
    delta: actualDelta,
    reason,
  });
  if (profile.personality.evolutionLog.length > 20) {
    profile.personality.evolutionLog = profile.personality.evolutionLog.slice(-20);
  }
  return actualDelta;
}
