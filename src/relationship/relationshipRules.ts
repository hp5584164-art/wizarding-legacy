import type { NPCStaticProfile } from '../types/npc';
import type {
  DirectionalRelationshipRecord,
  RelationshipChangeLogEntry,
  RelationshipEntityKind,
  RelationshipEventRecord,
  RelationshipEventType,
  RelationshipMemoryEntry,
  RelationshipMetrics,
  RelationshipStatus,
  RelationshipType,
  RomanceEligibilityAssessment,
  RomanceStage,
  SocialActionKind,
} from '../types/relationship';
import {
  RELATIONSHIP_TYPE_LABELS,
  ROMANCE_STAGE_LABELS,
} from '../types/relationship';

export function clampMetric(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampAllMetrics(m: RelationshipMetrics): RelationshipMetrics {
  return {
    affection: clampMetric(m.affection, -100, 100),
    trust: clampMetric(m.trust, -100, 100),
    respect: clampMetric(m.respect, -100, 100),
    familiarity: clampMetric(m.familiarity, 0, 100),
    intimacy: clampMetric(m.intimacy, 0, 100),
    rivalry: clampMetric(m.rivalry, 0, 100),
    tension: clampMetric(m.tension, 0, 100),
    jealousy: clampMetric(m.jealousy, 0, 100),
    fear: clampMetric(m.fear, 0, 100),
    gratitude: clampMetric(m.gratitude, 0, 100),
  };
}

export function createDefaultMetrics(overrides?: Partial<RelationshipMetrics>): RelationshipMetrics {
  return clampAllMetrics({
    affection: 0,
    trust: 0,
    respect: 0,
    familiarity: 0,
    intimacy: 0,
    rivalry: 0,
    tension: 0,
    jealousy: 0,
    fear: 0,
    gratitude: 0,
    ...overrides,
  });
}

export function makeDirectionalKey(sourceEntityId: string, targetEntityId: string): string {
  return `${sourceEntityId}__to__${targetEntityId}`;
}

export function createInitialDirectionalRelationship(input: {
  sourceEntityId: string;
  targetEntityId: string;
  sourceKind: RelationshipEntityKind;
  targetKind: RelationshipEntityKind;
  gameMinutes: number;
  initialMetrics?: Partial<RelationshipMetrics>;
  initialPrimaryType?: RelationshipType;
  initialSecondaryTags?: RelationshipType[];
}): DirectionalRelationshipRecord {
  const metrics = createDefaultMetrics(input.initialMetrics);
  return {
    relationshipId: `drel_${input.sourceEntityId}_${input.targetEntityId}`,
    sourceEntityId: input.sourceEntityId,
    targetEntityId: input.targetEntityId,
    sourceKind: input.sourceKind,
    targetKind: input.targetKind,
    primaryType: input.initialPrimaryType ?? 'stranger',
    secondaryTags: input.initialSecondaryTags ? [...input.initialSecondaryTags] : [],
    metrics,
    romanceStage: 'none',
    romanticInterestLevel: 0,
    status: 'active',
    memories: [],
    changeLog: [],
    interactionCount: 0,
    lastInteractionGameMinutes: input.gameMinutes,
    lastDecayEvaluatedGameMinutes: input.gameMinutes,
    triggeredEventKeys: [],
    rejectionCooldownUntilGameMinutes: 0,
    pendingConfessionFromEntityId: null,
    proactiveOutreachNote: null,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Kiểm tra điều kiện an toàn, độ tuổi & vai trò cho quan hệ tình cảm (§9).
 * - Tuyệt đối không cho phép tình cảm lãng mạn với trẻ vị thành niên từ phía người trưởng thành/giáo viên.
 * - Với học sinh dưới 18 tuổi: chỉ cho phép tình cảm tuổi học trò trong sáng (tối đa 'committed'), CẤM 'fiance'.
 */
export function evaluateRomanceEligibility(
  playerAge: number,
  npcProfile: Pick<NPCStaticProfile, 'npcId' | 'age' | 'group' | 'fullName'>
): RomanceEligibilityAssessment {
  const isPlayerMinor = playerAge < 18;
  const isNpcMinor = npcProfile.age < 18;

  if (npcProfile.group === 'teacher' && (isPlayerMinor || npcProfile.age - playerAge >= 12)) {
    return {
      eligible: false,
      fianceAllowed: false,
      reason: `${npcProfile.fullName} giữ đúng chuẩn mực sư phạm với học viên, không phát triển quan hệ tình cảm.`,
    };
  }

  if (isPlayerMinor !== isNpcMinor) {
    return {
      eligible: false,
      fianceAllowed: false,
      reason: `Chênh lệch độ tuổi và vị thế không phù hợp cho quan hệ lãng mạn với ${npcProfile.fullName}.`,
    };
  }

  if (isPlayerMinor && isNpcMinor && Math.abs(playerAge - npcProfile.age) > 4) {
    return {
      eligible: false,
      fianceAllowed: false,
      reason: 'Khoảng cách độ tuổi học đường chưa phù hợp cho quan hệ tình cảm.',
    };
  }

  if (!isPlayerMinor && !isNpcMinor && Math.abs(playerAge - npcProfile.age) >= 28) {
    return {
      eligible: false,
      fianceAllowed: false,
      reason: `${npcProfile.fullName} giữ khoảng cách thế hệ phù hợp như bậc tiền bối hoặc người hướng dẫn.`,
    };
  }

  // Các vai trò cố vấn / cao niên giữ đúng vai trò tinh thần
  if (npcProfile.npcId === 'npc_hp_dumbledore' || npcProfile.npcId === 'npc_hp_ollivander') {
    return {
      eligible: false,
      fianceAllowed: false,
      reason: `${npcProfile.fullName} chỉ phù hợp vai trò người dẫn dắt tinh thần hoặc trưởng bối.`,
    };
  }

  const fianceAllowed = !isPlayerMinor && !isNpcMinor;
  return {
    eligible: true,
    fianceAllowed,
    reason: fianceAllowed
      ? 'Phù hợp để phát triển tình cảm tự nhiên nếu có lịch sử gắn bó bền vững.'
      : 'Chỉ phù hợp tình cảm tuổi học trò trong sáng (không mở đính ước/hôn thê dưới 18 tuổi).',
  };
}

/**
 * Suy luận loại quan hệ chính và thẻ phụ từ nhiều chiều chỉ số độc lập (§4, §5).
 * Hỗ trợ trạng thái đa diện (vd: vừa 'rival' vừa 'friend', hoặc 'ally' với trust cao nhưng affection thấp).
 */
export function computeRelationshipClassification(input: {
  metrics: RelationshipMetrics;
  romanceStage: RomanceStage;
  interactionCount: number;
  existingTags: RelationshipType[];
  targetGroup?: NPCStaticProfile['group'];
  fianceAllowed?: boolean;
}): {
  primaryType: RelationshipType;
  secondaryTags: RelationshipType[];
  status: RelationshipStatus;
} {
  const { metrics, romanceStage, interactionCount, existingTags, targetGroup, fianceAllowed } = input;
  const tags = new Set<RelationshipType>();

  // Bảo toàn nhãn đặc biệt nếu đã được thiết lập rõ
  if (existingTags.includes('family')) tags.add('family');
  if (existingTags.includes('patron')) tags.add('patron');
  if (existingTags.includes('mentor')) tags.add('mentor');

  // Xác định trạng thái sức khỏe quan hệ
  let status: RelationshipStatus = 'active';
  if (metrics.trust <= -45 && metrics.affection <= -35 && metrics.tension >= 65) {
    status = 'estranged';
  } else if (metrics.tension >= 45 || metrics.trust <= -20) {
    status = 'strained';
  }

  // Đánh dấu thẻ phụ đa diện
  if (metrics.rivalry >= 42) tags.add('rival');
  if (metrics.trust >= 42 && metrics.respect >= 35 && metrics.tension < 45) tags.add('ally');
  if (
    (targetGroup === 'teacher' || targetGroup === 'researcher') &&
    metrics.respect >= 45 &&
    metrics.trust >= 30
  ) {
    tags.add('mentor');
  }
  if (metrics.affection >= 48 && metrics.trust >= 38 && metrics.familiarity >= 42) {
    tags.add('friend');
  }

  let primaryType: RelationshipType = 'stranger';

  if (existingTags.includes('family')) {
    primaryType = 'family';
  } else if (romanceStage === 'committed' && fianceAllowed && metrics.affection >= 85 && metrics.trust >= 78 && metrics.intimacy >= 72) {
    primaryType = 'fiance';
    tags.add('romantic_partner');
  } else if (romanceStage === 'dating' || romanceStage === 'committed' || romanceStage === 'reconciled') {
    primaryType = 'romantic_partner';
    if (metrics.trust >= 60) tags.add('close_friend');
  } else if (metrics.affection <= -45 && metrics.trust <= -35 && metrics.tension >= 60) {
    primaryType = 'enemy';
  } else if (metrics.tension >= 58 && metrics.affection >= 20) {
    primaryType = 'complicated';
  } else if (metrics.rivalry >= 50) {
    primaryType = 'rival';
    // Nếu vẫn tôn trọng & có thiện cảm -> giữ thẻ friend / ally (đối thủ thân thiện)
    if (metrics.affection >= 25 && metrics.respect >= 35) {
      tags.add('friend');
    }
  } else if (
    (targetGroup === 'teacher' || existingTags.includes('mentor')) &&
    metrics.respect >= 42 &&
    metrics.familiarity >= 20
  ) {
    primaryType = 'mentor';
  } else if (
    metrics.affection >= 76 &&
    metrics.trust >= 72 &&
    metrics.intimacy >= 65 &&
    metrics.familiarity >= 75 &&
    metrics.tension < 25
  ) {
    primaryType = 'soulmate';
  } else if (
    metrics.affection >= 58 &&
    metrics.trust >= 52 &&
    metrics.familiarity >= 55 &&
    metrics.tension < 35
  ) {
    primaryType = 'close_friend';
  } else if (metrics.affection >= 30 && metrics.trust >= 24 && metrics.familiarity >= 28) {
    primaryType = 'friend';
  } else if (metrics.trust >= 40 && metrics.respect >= 35 && metrics.affection < 25) {
    primaryType = 'ally';
  } else if (interactionCount > 0 || metrics.familiarity >= 6) {
    primaryType = 'acquaintance';
  }

  tags.delete(primaryType);
  return {
    primaryType,
    secondaryTags: Array.from(tags).slice(0, 4),
    status,
  };
}

export interface EvaluatedSocialOutcome {
  deltasToNpc: Partial<RelationshipMetrics>;
  deltasFromNpc: Partial<RelationshipMetrics>;
  nextRomanceStageForNpc: RomanceStage;
  romanticInterestDelta: number;
  npcRejectedConfession: boolean;
  npcEmotionAfter: NPCStaticProfile['personality']['evolutionLog'] extends never
    ? never
    : import('../types/npc').NPCEmotionType;
  emotionIntensity: number;
  valenceDelta: number;
  reasonForNpc: string;
  reasonForPlayer: string;
  memoryImportance: RelationshipMemoryEntry['importance'];
  triggeredEventType: RelationshipEventType | null;
  playerFacingNote: string;
}

/**
 * Đánh giá nhân quả của từng hành động xã hội qua lăng kính tính cách & tâm trạng NPC (0 lượt gọi AI).
 */
export function evaluateSocialActionImpact(input: {
  action: SocialActionKind;
  npc: NPCStaticProfile;
  npcToPlayer: DirectionalRelationshipRecord;
  playerToNpc: DirectionalRelationshipRecord;
  playerAge: number;
  currentGameMinutes: number;
  giftMatchesLike?: boolean;
}): EvaluatedSocialOutcome {
  const { action, npc, npcToPlayer, playerToNpc, playerAge, currentGameMinutes, giftMatchesLike } = input;
  const scores = npc.personality.scores;
  const m = npcToPlayer.metrics;
  const eligibility = evaluateRomanceEligibility(playerAge, npc);

  const highCautious = scores.cautiousness >= 70;
  const highHonesty = scores.honesty >= 75;
  const highEmpathy = scores.empathy >= 75;
  const highAmbition = scores.ambition >= 70;
  const highLoyalty = scores.loyalty >= 80;
  const competitive = highAmbition || scores.aggressiveness >= 55;

  let deltasToNpc: Partial<RelationshipMetrics> = {};
  let deltasFromNpc: Partial<RelationshipMetrics> = {};
  let nextRomanceStageForNpc: RomanceStage = npcToPlayer.romanceStage;
  let romanticInterestDelta = 0;
  let npcRejectedConfession = false;
  let npcEmotionAfter: EvaluatedSocialOutcome['npcEmotionAfter'] = 'Bình tĩnh';
  let emotionIntensity = 48;
  let valenceDelta = 8;
  let reasonForNpc = '';
  let reasonForPlayer = '';
  let memoryImportance: RelationshipMemoryEntry['importance'] = 'normal';
  let triggeredEventType: RelationshipEventType | null = null;
  let playerFacingNote = '';

  const isColdOrHurt = m.trust <= -20 || m.tension >= 55;

  switch (action) {
    case 'chat': {
      const openBonus = scores.sociability >= 70 ? 2 : highCautious && m.familiarity < 20 ? -1 : 0;
      deltasFromNpc = {
        familiarity: 6,
        affection: (isColdOrHurt ? 0 : 3) + openBonus,
        trust: isColdOrHurt ? 1 : 2,
        tension: m.tension > 0 ? -2 : 0,
      };
      deltasToNpc = { familiarity: 6, affection: 3, trust: 2 };
      npcEmotionAfter = isColdOrHurt ? 'Bình tĩnh' : 'Vui vẻ';
      valenceDelta = isColdOrHurt ? 2 : 10;
      reasonForNpc = 'Trò chuyện tự nhiên thường ngày';
      reasonForPlayer = `Trò chuyện cùng ${npc.nickname}`;
      playerFacingNote = isColdOrHurt
        ? `${npc.nickname} trả lời ngắn gọn và giữ khoảng cách lịch sự.`
        : `${npc.nickname} lắng nghe câu chuyện của bạn khá thoải mái.`;
      break;
    }

    case 'intrusive_pry': {
      // NPC thận trọng sẽ phản ứng tiêu cực khi bị hỏi dò chuyện riêng tư quá sớm!
      if (highCautious || m.trust < 35) {
        deltasFromNpc = {
          familiarity: 2,
          trust: highCautious ? -12 : -7,
          affection: highCautious ? -8 : -4,
          tension: highCautious ? 16 : 10,
        };
        deltasToNpc = { familiarity: 3, tension: 8 };
        npcEmotionAfter = 'Tức giận';
        emotionIntensity = 62;
        valenceDelta = -18;
        reasonForNpc = 'Bị hỏi dò chuyện riêng tư khi chưa đủ tin cậy';
        reasonForPlayer = `Hỏi sâu vào đời tư của ${npc.nickname}`;
        triggeredEventType = 'misunderstanding';
        playerFacingNote = `${npc.nickname} nhíu mày khó chịu trước câu hỏi quá riêng tư.`;
      } else {
        deltasFromNpc = { familiarity: 4, intimacy: 3, tension: 3 };
        deltasToNpc = { familiarity: 4, intimacy: 3 };
        npcEmotionAfter = 'Ngạc nhiên';
        valenceDelta = 0;
        reasonForNpc = 'Chia sẻ nhẹ khi đã có mức tin tưởng nhất định';
        reasonForPlayer = `Hỏi thăm chuyện cá nhân của ${npc.nickname}`;
        playerFacingNote = `${npc.nickname} hơi bất ngờ nhưng vẫn đáp lại ôn hòa.`;
      }
      break;
    }

    case 'study_together': {
      const nerdBonus = scores.curiosity >= 75 || npc.group === 'student' ? 4 : 1;
      deltasFromNpc = {
        familiarity: 8,
        trust: 5 + Math.floor(nerdBonus / 2),
        respect: 4 + nerdBonus,
        affection: 4 + Math.floor(nerdBonus / 2),
        intimacy: 2,
        tension: m.tension > 0 ? -3 : 0,
      };
      deltasToNpc = { familiarity: 8, trust: 5, respect: 5, affection: 4 };
      npcEmotionAfter = scores.curiosity >= 75 ? 'Hào hứng' : 'Tò mò';
      emotionIntensity = 58;
      valenceDelta = 14;
      reasonForNpc = 'Cùng học tập và trao đổi tri thức hiệu quả';
      reasonForPlayer = `Học tập cùng ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} đánh giá cao sự tập trung của bạn khi học cùng.`;
      break;
    }

    case 'practice_magic': {
      deltasFromNpc = {
        familiarity: 8,
        respect: 7,
        trust: 5,
        affection: 4,
        rivalry: competitive ? 6 : 2,
        tension: m.tension > 0 ? -4 : 0,
      };
      deltasToNpc = { familiarity: 8, respect: 6, trust: 5, rivalry: competitive ? 5 : 2 };
      npcEmotionAfter = 'Hào hứng';
      emotionIntensity = 64;
      valenceDelta = 16;
      memoryImportance = 'important';
      reasonForNpc = 'Cùng luyện tập phép thuật thực chiến và quan sát năng lực nhau';
      reasonForPlayer = `Luyện phép cùng ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} tỏ ra ấn tượng với nhịp phối hợp đũa phép của bạn.`;
      break;
    }

    case 'explore_together': {
      deltasFromNpc = {
        familiarity: 9,
        trust: 6,
        affection: 5,
        intimacy: 4,
      };
      deltasToNpc = { familiarity: 9, trust: 6, affection: 5, intimacy: 4 };
      npcEmotionAfter = 'Tò mò';
      emotionIntensity = 58;
      valenceDelta = 14;
      memoryImportance = 'important';
      reasonForNpc = 'Cùng khám phá địa điểm mới và chia sẻ trải nghiệm đường dài';
      reasonForPlayer = `Đồng hành khám phá cùng ${npc.nickname}`;
      playerFacingNote = `Chuyến đi cùng ${npc.nickname} tạo nên nhiều kỷ niệm chung đáng nhớ.`;
      break;
    }

    case 'offer_help': {
      deltasFromNpc = {
        familiarity: 8,
        trust: highCautious ? 6 : 9,
        affection: highEmpathy ? 9 : 6,
        gratitude: 14,
        respect: 4,
        tension: m.tension > 0 ? -5 : 0,
      };
      deltasToNpc = { familiarity: 7, trust: 6, affection: 6 };
      npcEmotionAfter = highEmpathy ? 'Hào hứng' : 'Vui vẻ';
      emotionIntensity = 65;
      valenceDelta = 18;
      memoryImportance = 'important';
      triggeredEventType = 'helped';
      reasonForNpc = 'Được giúp đỡ chân thành lúc cần';
      reasonForPlayer = `Giúp đỡ ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} ghi nhận sự hỗ trợ kịp thời của bạn với lòng biết ơn.`;
      break;
    }

    case 'give_gift': {
      const likeMatch = Boolean(giftMatchesLike);
      deltasFromNpc = {
        familiarity: 5,
        affection: likeMatch ? 11 : 5,
        gratitude: likeMatch ? 12 : 6,
        trust: likeMatch ? 4 : 2,
      };
      deltasToNpc = { familiarity: 4, affection: 6 };
      npcEmotionAfter = likeMatch ? 'Hào hứng' : 'Vui vẻ';
      emotionIntensity = likeMatch ? 68 : 50;
      valenceDelta = likeMatch ? 18 : 9;
      reasonForNpc = likeMatch
        ? 'Nhận được món quà hợp đúng sở thích cá nhân'
        : 'Nhận được món quà nhỏ thiện chí';
      reasonForPlayer = `Tặng quà cho ${npc.nickname}`;
      playerFacingNote = likeMatch
        ? `${npc.nickname} sáng mắt lên vì món quà chạm đúng sở thích!`
        : `${npc.nickname} mỉm cười cảm ơn món quà của bạn.`;
      break;
    }

    case 'fair_challenge': {
      // Cạnh tranh công bằng: tăng rivalry + respect, KHÔNG tự biến thành kẻ thù
      deltasFromNpc = {
        familiarity: 7,
        rivalry: 14,
        respect: competitive ? 12 : 7,
        affection: competitive ? 4 : 1,
        tension: competitive ? 4 : 6,
      };
      deltasToNpc = { familiarity: 7, rivalry: 14, respect: 10, affection: 3 };
      npcEmotionAfter = 'Hào hứng';
      emotionIntensity = 70;
      valenceDelta = competitive ? 14 : 6;
      memoryImportance = 'important';
      reasonForNpc = 'Thử sức thi đấu sòng phẳng, công bằng và tôn trọng đối thủ';
      reasonForPlayer = `Thách đấu công bằng với ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} chấp nhận lời thách đấu công bằng với ánh mắt đầy tôn trọng.`;
      break;
    }

    case 'share_secret': {
      if (m.trust < 25) {
        deltasFromNpc = { familiarity: 4, intimacy: 2, tension: 4 };
        deltasToNpc = { familiarity: 4, trust: 2 };
        npcEmotionAfter = 'Ngạc nhiên';
        reasonForNpc = 'Nghe người chưa quá thân tâm sự chuyện kín';
        playerFacingNote = `${npc.nickname} hơi dè dặt khi bạn mở lòng hơi sớm, nhưng vẫn giữ chừng mực.`;
      } else {
        deltasFromNpc = {
          familiarity: 7,
          trust: 10,
          intimacy: 14,
          affection: 7,
        };
        deltasToNpc = { familiarity: 7, trust: 10, intimacy: 14, affection: 7 };
        npcEmotionAfter = 'Vui vẻ';
        emotionIntensity = 62;
        valenceDelta = 15;
        memoryImportance = 'major';
        triggeredEventType = 'secret_revealed';
        reasonForNpc = 'Được tin tưởng chia sẻ bí mật cá nhân';
        reasonForPlayer = `Chia sẻ bí mật với ${npc.nickname}`;
        playerFacingNote = `Sự tin tưởng của bạn khiến khoảng cách tâm hồn với ${npc.nickname} gần lại rõ rệt.`;
      }
      break;
    }

    case 'protect_from_danger': {
      deltasFromNpc = {
        trust: 18,
        gratitude: 24,
        affection: 14,
        respect: 15,
        intimacy: 8,
        tension: m.tension > 0 ? -15 : 0,
      };
      deltasToNpc = { trust: 10, affection: 10, respect: 8 };
      npcEmotionAfter = 'Hào hứng';
      emotionIntensity = 82;
      valenceDelta = 28;
      memoryImportance = 'permanent';
      triggeredEventType = 'rescued';
      reasonForNpc = 'Được bảo vệ an toàn trước hiểm nguy thực sự';
      reasonForPlayer = `Bảo vệ ${npc.nickname} khỏi nguy hiểm`;
      playerFacingNote = `${npc.nickname} sẽ nhớ mãi khoảnh khắc bạn đứng ra che chở.`;
      break;
    }

    case 'tell_lie_caught': {
      const trustLoss = highHonesty ? -34 : -22;
      deltasFromNpc = {
        trust: trustLoss,
        affection: highHonesty ? -18 : -11,
        respect: -14,
        tension: highHonesty ? 28 : 20,
        gratitude: -8,
      };
      deltasToNpc = { tension: 16 };
      npcEmotionAfter = highHonesty ? 'Thất vọng' : 'Tức giận';
      emotionIntensity = 80;
      valenceDelta = -32;
      memoryImportance = 'major';
      triggeredEventType = 'caught_lying';
      reasonForNpc = 'Phát hiện đối phương nói dối thiếu trung thực';
      reasonForPlayer = `Bị ${npc.nickname} phát hiện nói dối`;
      playerFacingNote = `${npc.nickname} nhìn bạn đầy thất vọng — niềm tin vừa sụt giảm nghiêm trọng.`;
      break;
    }

    case 'public_humiliation': {
      deltasFromNpc = {
        affection: -24,
        respect: -26,
        trust: -20,
        tension: 32,
        rivalry: 20,
        fear: highCautious ? 8 : 0,
      };
      deltasToNpc = { affection: -10, rivalry: 15, tension: 20 };
      npcEmotionAfter = 'Tức giận';
      emotionIntensity = 85;
      valenceDelta = -38;
      memoryImportance = 'permanent';
      triggeredEventType = 'conflict';
      reasonForNpc = 'Bị làm bẽ mặt trước đám đông';
      reasonForPlayer = `Gây xung đột công khai với ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} tái mặt vì bị tổn thương danh dự trước mọi người.`;
      break;
    }

    case 'apologize': {
      // KHÔNG xóa sạch vết thương chỉ bằng 1 câu xin lỗi!
      const deepWound = m.trust <= -25 || m.tension >= 60;
      if (deepWound) {
        deltasFromNpc = {
          tension: -9,
          trust: 4,
          affection: 3,
          respect: 2,
        };
        deltasToNpc = { tension: -8, respect: 2 };
        npcEmotionAfter = 'Buồn bã';
        emotionIntensity = 58;
        valenceDelta = 4;
        memoryImportance = 'important';
        reasonForNpc = 'Nhận lời xin lỗi nhưng vết rạn nứt niềm tin vẫn cần hành động thực tế để hàn gắn';
        reasonForPlayer = `Chân thành xin lỗi ${npc.nickname}`;
        playerFacingNote = `${npc.nickname} lắng nghe lời xin lỗi nhưng vẫn cần thời gian và hành động bù đắp thật sự.`;
      } else {
        deltasFromNpc = {
          tension: -16,
          trust: 8,
          affection: 6,
          respect: 4,
        };
        deltasToNpc = { tension: -14, affection: 5 };
        npcEmotionAfter = 'Bình tĩnh';
        emotionIntensity = 48;
        valenceDelta = 12;
        memoryImportance = 'important';
        triggeredEventType = m.tension >= 30 ? 'reconciliation' : null;
        reasonForNpc = 'Chấp nhận lời xin lỗi chân thành và hạ dịu căng thẳng';
        reasonForPlayer = `Hòa giải cùng ${npc.nickname}`;
        playerFacingNote = `Không khí giữa bạn và ${npc.nickname} dịu lại rõ rệt sau lời xin lỗi.`;
      }
      break;
    }

    case 'confess_feelings': {
      if (!eligibility.eligible) {
        npcRejectedConfession = true;
        deltasFromNpc = { tension: 8, affection: -2 };
        deltasToNpc = { tension: 6 };
        npcEmotionAfter = 'Xấu hổ';
        emotionIntensity = 58;
        valenceDelta = -8;
        triggeredEventType = 'romance_rejected';
        reasonForNpc = eligibility.reason;
        reasonForPlayer = `Bày tỏ không thành với ${npc.nickname}`;
        playerFacingNote = eligibility.reason;
        break;
      }

      if (currentGameMinutes < npcToPlayer.rejectionCooldownUntilGameMinutes) {
        npcRejectedConfession = true;
        deltasFromNpc = { tension: 12, trust: -5 };
        deltasToNpc = { tension: 8 };
        npcEmotionAfter = 'Lo lắng';
        emotionIntensity = 60;
        valenceDelta = -12;
        triggeredEventType = 'romance_rejected';
        reasonForNpc = 'Vừa mới từ chối tình cảm gần đây, cần không gian và thời gian';
        reasonForPlayer = `${npc.nickname} vẫn chưa sẵn sàng`;
        playerFacingNote = `${npc.nickname} nhẹ nhàng nhắc lại rằng hiện tại hai người chỉ nên giữ khoảng cách bạn bè.`;
        break;
      }

      const historySufficient =
        npcToPlayer.interactionCount >= 4 &&
        m.familiarity >= 38 &&
        m.trust >= 35 &&
        m.affection >= 42 &&
        m.tension < 35;

      const personalityAcceptBias =
        (highEmpathy ? 10 : 0) +
        (highLoyalty ? 8 : 0) -
        (highCautious && m.trust < 55 ? 18 : 0);
      const readinessScore =
        m.affection * 0.45 + m.trust * 0.35 + m.intimacy * 0.25 + personalityAcceptBias;

      if (historySufficient && readinessScore >= 58) {
        nextRomanceStageForNpc =
          npcToPlayer.romanceStage === 'confession_pending' || npcToPlayer.romanceStage === 'attracted'
            ? 'dating'
            : 'confession_pending';
        romanticInterestDelta = 20;
        deltasFromNpc = {
          affection: 10,
          intimacy: 12,
          trust: 6,
          tension: 4,
        };
        deltasToNpc = { affection: 12, intimacy: 12 };
        npcEmotionAfter = 'Hào hứng';
        emotionIntensity = 76;
        valenceDelta = 24;
        memoryImportance = 'permanent';
        triggeredEventType = 'confession';
        reasonForNpc = 'Cảm xúc và sự gắn bó đã đủ sâu sắc để đón nhận lời thổ lộ';
        reasonForPlayer = `Thổ lộ tình cảm với ${npc.nickname}`;
        playerFacingNote = `${npc.nickname} khẽ mỉm cười chân thành — tình cảm của bạn đã được lắng nghe và đáp lại.`;
      } else {
        npcRejectedConfession = true;
        deltasFromNpc = { tension: 10, intimacy: -4 };
        deltasToNpc = { tension: 8 };
        npcEmotionAfter = 'Xấu hổ';
        emotionIntensity = 62;
        valenceDelta = -10;
        memoryImportance = 'important';
        triggeredEventType = 'romance_rejected';
        reasonForNpc = historySufficient
          ? 'Tính cách hoặc cảm xúc hiện tại chưa sẵn sàng bước sang tình yêu'
          : 'Mối quan hệ chưa đủ gắn bó, tin cậy và lịch sử chung để thổ lộ';
        reasonForPlayer = `${npc.nickname} từ chối lời thổ lộ`;
        playerFacingNote = `${npc.nickname} trân trọng tình cảm của bạn nhưng nhẹ nhàng từ chối vì chưa sẵn sàng.`;
      }
      break;
    }

    case 'accept_confession': {
      if (!eligibility.eligible) {
        npcRejectedConfession = true;
        playerFacingNote = eligibility.reason;
        break;
      }
      nextRomanceStageForNpc = 'dating';
      romanticInterestDelta = 18;
      deltasFromNpc = { affection: 12, trust: 8, intimacy: 12, tension: -6 };
      deltasToNpc = { affection: 12, trust: 8, intimacy: 12 };
      npcEmotionAfter = 'Hào hứng';
      emotionIntensity = 78;
      valenceDelta = 25;
      memoryImportance = 'permanent';
      triggeredEventType = 'confession';
      reasonForNpc = 'Hai bên đồng thuận bắt đầu tìm hiểu nghiêm túc';
      reasonForPlayer = `Chấp nhận tình cảm của ${npc.nickname}`;
      playerFacingNote = `Bạn và ${npc.nickname} chính thức bắt đầu giai đoạn tìm hiểu đầy trân trọng.`;
      break;
    }

    case 'reject_feelings': {
      // Người chơi từ chối lời tỏ tình của NPC -> tôn trọng đồng thuận tuyệt đối
      nextRomanceStageForNpc = m.affection >= 45 ? 'close' : 'none';
      romanticInterestDelta = -25;
      deltasFromNpc = {
        tension: 12,
        affection: -8,
        intimacy: -8,
      };
      deltasToNpc = { tension: 6 };
      npcEmotionAfter = 'Buồn bã';
      emotionIntensity = 64;
      valenceDelta = -16;
      memoryImportance = 'important';
      triggeredEventType = 'romance_rejected';
      reasonForNpc = 'Người chơi thẳng thắn từ chối tình cảm lãng mạn';
      reasonForPlayer = `Từ chối tình cảm của ${npc.nickname}`;
      playerFacingNote = `${npc.nickname} thoáng buồn nhưng tôn trọng ranh giới rõ ràng của bạn.`;
      break;
    }

    case 'break_up': {
      nextRomanceStageForNpc = 'broken_up';
      romanticInterestDelta = -40;
      deltasFromNpc = {
        affection: -24,
        intimacy: -24,
        trust: -12,
        tension: 26,
      };
      deltasToNpc = { affection: -22, intimacy: -22, tension: 22 };
      npcEmotionAfter = 'Buồn bã';
      emotionIntensity = 80;
      valenceDelta = -30;
      memoryImportance = 'permanent';
      triggeredEventType = 'breakup';
      reasonForNpc = 'Chấm dứt mối quan hệ tình cảm hiện tại';
      reasonForPlayer = `Chia tay với ${npc.nickname}`;
      playerFacingNote = `Bạn và ${npc.nickname} quyết định dừng lại mối quan hệ tình cảm.`;
      break;
    }
  }

  // Tự nhiên hóa các nấc tiền-tình cảm khi đã đủ gắn bó lâu dài (không ép buộc)
  if (
    eligibility.eligible &&
    nextRomanceStageForNpc !== 'dating' &&
    nextRomanceStageForNpc !== 'committed' &&
    nextRomanceStageForNpc !== 'broken_up' &&
    !npcRejectedConfession &&
    currentGameMinutes >= npcToPlayer.rejectionCooldownUntilGameMinutes
  ) {
    const projectedAff = m.affection + (deltasFromNpc.affection ?? 0);
    const projectedTrust = m.trust + (deltasFromNpc.trust ?? 0);
    const projectedIntimacy = m.intimacy + (deltasFromNpc.intimacy ?? 0);
    const projectedTension = m.tension + (deltasFromNpc.tension ?? 0);

    if (
      npcToPlayer.romanceStage === 'dating' &&
      projectedAff >= 72 &&
      projectedTrust >= 65 &&
      projectedIntimacy >= 60 &&
      npcToPlayer.interactionCount >= 8 &&
      projectedTension < 25
    ) {
      nextRomanceStageForNpc = 'committed';
    } else if (
      (nextRomanceStageForNpc === 'none' || nextRomanceStageForNpc === 'fondness' || nextRomanceStageForNpc === 'caring' || nextRomanceStageForNpc === 'close') &&
      projectedTension < 30
    ) {
      if (projectedAff >= 62 && projectedTrust >= 52 && projectedIntimacy >= 48 && npcToPlayer.interactionCount >= 6) {
        nextRomanceStageForNpc = 'attracted';
      } else if (projectedAff >= 48 && projectedTrust >= 40) {
        nextRomanceStageForNpc = 'close';
      } else if (projectedAff >= 34 && projectedTrust >= 28) {
        nextRomanceStageForNpc = 'caring';
      } else if (projectedAff >= 20) {
        nextRomanceStageForNpc = 'fondness';
      }
    }
  }

  // Giữ bất biến nếu tình trạng cảm xúc/ngưỡng tuổi không cho phép
  if (!eligibility.eligible) {
    nextRomanceStageForNpc = 'none';
  }

  void playerToNpc;

  return {
    deltasToNpc,
    deltasFromNpc,
    nextRomanceStageForNpc,
    romanticInterestDelta,
    npcRejectedConfession,
    npcEmotionAfter,
    emotionIntensity,
    valenceDelta,
    reasonForNpc,
    reasonForPlayer,
    memoryImportance,
    triggeredEventType,
    playerFacingNote,
  };
}

export function applyDeltasToRecord(
  record: DirectionalRelationshipRecord,
  deltas: Partial<RelationshipMetrics>,
  input: {
    sourceAction: string;
    reason: string;
    gameMinutes: number;
    targetGroup?: NPCStaticProfile['group'];
    fianceAllowed?: boolean;
    nextRomanceStage?: RomanceStage;
    romanticInterestDelta?: number;
  }
): DirectionalRelationshipRecord {
  const nextMetrics = clampAllMetrics({
    affection: record.metrics.affection + (deltas.affection ?? 0),
    trust: record.metrics.trust + (deltas.trust ?? 0),
    respect: record.metrics.respect + (deltas.respect ?? 0),
    familiarity: record.metrics.familiarity + (deltas.familiarity ?? 0),
    intimacy: record.metrics.intimacy + (deltas.intimacy ?? 0),
    rivalry: record.metrics.rivalry + (deltas.rivalry ?? 0),
    tension: record.metrics.tension + (deltas.tension ?? 0),
    jealousy: record.metrics.jealousy + (deltas.jealousy ?? 0),
    fear: record.metrics.fear + (deltas.fear ?? 0),
    gratitude: record.metrics.gratitude + (deltas.gratitude ?? 0),
  });

  const nextRomanceStage = input.nextRomanceStage ?? record.romanceStage;
  const nextInterest = clampMetric(
    record.romanticInterestLevel + (input.romanticInterestDelta ?? 0),
    0,
    100
  );

  const nextCount = record.interactionCount + 1;
  const classification = computeRelationshipClassification({
    metrics: nextMetrics,
    romanceStage: nextRomanceStage,
    interactionCount: nextCount,
    existingTags: [record.primaryType, ...record.secondaryTags],
    targetGroup: input.targetGroup,
    fianceAllowed: input.fianceAllowed,
  });

  const logEntry: RelationshipChangeLogEntry = {
    logId: `rlog_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    gameMinutes: input.gameMinutes,
    timestamp: new Date().toISOString(),
    sourceAction: input.sourceAction,
    reason: input.reason,
    deltas,
  };

  const nextLog = [...record.changeLog, logEntry].slice(-40);

  return {
    ...record,
    metrics: nextMetrics,
    romanceStage: nextRomanceStage,
    romanticInterestLevel: nextInterest,
    primaryType: classification.primaryType,
    secondaryTags: classification.secondaryTags,
    status: classification.status,
    changeLog: nextLog,
    interactionCount: nextCount,
    lastInteractionGameMinutes: input.gameMinutes,
    lastDecayEvaluatedGameMinutes: Math.max(record.lastDecayEvaluatedGameMinutes, input.gameMinutes),
    updatedAt: new Date().toISOString(),
  };
}

export function appendRelationshipMemory(
  record: DirectionalRelationshipRecord,
  entry: Omit<RelationshipMemoryEntry, 'memoryId' | 'createdAt'>
): DirectionalRelationshipRecord {
  const full: RelationshipMemoryEntry = {
    ...entry,
    memoryId: `rmem_${entry.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };

  const combined = [...record.memories, full];
  if (combined.length <= 36) {
    return { ...record, memories: combined };
  }

  // Bảo vệ tuyệt đối ký ức important / major / permanent
  const protectedList = combined.filter(
    (m) => m.importance === 'important' || m.importance === 'major' || m.importance === 'permanent'
  );
  const normalList = combined
    .filter((m) => m.importance === 'minor' || m.importance === 'normal')
    .slice(-14);

  return {
    ...record,
    memories: [...protectedList.slice(-22), ...normalList].sort(
      (a, b) => a.gameMinutes - b.gameMinutes
    ),
  };
}

/**
 * Suy giảm nhẹ tự nhiên theo thời gian nếu hai nhân vật xa cách quá lâu (§15).
 * Không xóa ký ức quan trọng và không xóa hoàn toàn tình cảm đã xây vững.
 */
export function applyRelationshipTimeDecay(
  record: DirectionalRelationshipRecord,
  currentGameMinutes: number,
  targetGroup?: NPCStaticProfile['group'],
  fianceAllowed?: boolean
): { updated: DirectionalRelationshipRecord; decayed: boolean } {
  const minutesSinceLastEval = Math.max(
    0,
    currentGameMinutes - record.lastDecayEvaluatedGameMinutes
  );
  const minutesSinceLastInteract = Math.max(
    0,
    currentGameMinutes - record.lastInteractionGameMinutes
  );

  // Chỉ suy giảm khi không tương tác ít nhất 3 ngày (4320 phút) và chưa đánh giá lại ít nhất 24h
  if (minutesSinceLastInteract < 4320 || minutesSinceLastEval < 1440 || record.interactionCount === 0) {
    return { updated: record, decayed: false };
  }

  const decayDays = Math.floor(minutesSinceLastEval / 1440);
  if (decayDays <= 0) {
    return { updated: record, decayed: false };
  }

  // Giảm chậm hơn với bạn thân/tri kỷ, và dịu nhẹ tension nếu giận lâu
  const affectionLoss = record.metrics.affection > 15 ? Math.min(8, Math.ceil(decayDays * 0.8)) : 0;
  const familiarityLoss = record.metrics.familiarity > 20 ? Math.min(6, Math.ceil(decayDays * 0.6)) : 0;
  const intimacyLoss = record.metrics.intimacy > 15 ? Math.min(6, Math.ceil(decayDays * 0.6)) : 0;
  const tensionCool = record.metrics.tension > 20 ? Math.min(6, Math.ceil(decayDays * 0.7)) : 0;

  if (affectionLoss === 0 && familiarityLoss === 0 && intimacyLoss === 0 && tensionCool === 0) {
    return {
      updated: {
        ...record,
        lastDecayEvaluatedGameMinutes: currentGameMinutes,
      },
      decayed: false,
    };
  }

  const nextMetrics = clampAllMetrics({
    ...record.metrics,
    affection: Math.max(10, record.metrics.affection - affectionLoss),
    familiarity: Math.max(15, record.metrics.familiarity - familiarityLoss),
    intimacy: Math.max(8, record.metrics.intimacy - intimacyLoss),
    tension: Math.max(0, record.metrics.tension - tensionCool),
  });

  let nextRomanceStage = record.romanceStage;
  if (
    (record.romanceStage === 'dating' || record.romanceStage === 'committed') &&
    minutesSinceLastInteract >= 14400
  ) {
    nextRomanceStage = 'distant';
  }

  const classification = computeRelationshipClassification({
    metrics: nextMetrics,
    romanceStage: nextRomanceStage,
    interactionCount: record.interactionCount,
    existingTags: [record.primaryType, ...record.secondaryTags],
    targetGroup,
    fianceAllowed,
  });

  return {
    decayed: true,
    updated: {
      ...record,
      metrics: nextMetrics,
      romanceStage: nextRomanceStage,
      primaryType: classification.primaryType,
      secondaryTags: classification.secondaryTags,
      status: classification.status,
      lastDecayEvaluatedGameMinutes: currentGameMinutes,
      changeLog: [
        ...record.changeLog,
        {
          logId: `rdecay_${currentGameMinutes}`,
          gameMinutes: currentGameMinutes,
          timestamp: new Date().toISOString(),
          sourceAction: 'time_decay',
          reason: `Xa cách ${Math.floor(minutesSinceLastInteract / 1440)} ngày không tương tác`,
          deltas: {
            affection: -affectionLoss,
            familiarity: -familiarityLoss,
            intimacy: -intimacyLoss,
            tension: -tensionCool,
          },
        },
      ].slice(-40),
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Tạo mô tả thái độ cảm nhận được cho UI công khai mà KHÔNG làm lộ số liệu nội tâm riêng tư của NPC.
 */
export function buildPerceivedAttitudeLabel(npcToPlayer: DirectionalRelationshipRecord): string {
  if (npcToPlayer.interactionCount === 0) {
    return 'Chưa tiếp xúc trực tiếp — thái độ trung lập thận trọng.';
  }
  const m = npcToPlayer.metrics;
  const typeLabel = RELATIONSHIP_TYPE_LABELS[npcToPlayer.primaryType];
  if (npcToPlayer.status === 'estranged' || m.trust <= -40) {
    return `Rất lạnh nhạt và cảnh giác (${typeLabel}).`;
  }
  if (m.tension >= 45) {
    return `Có phần căng thẳng, dè chừng (${typeLabel}).`;
  }
  if (npcToPlayer.romanceStage === 'dating' || npcToPlayer.romanceStage === 'committed') {
    return `Ấm áp, quan tâm chân thành (${ROMANCE_STAGE_LABELS[npcToPlayer.romanceStage]}).`;
  }
  if (m.rivalry >= 45 && m.affection >= 25) {
    return 'Cạnh tranh sòng phẳng nhưng vẫn quý mến và tôn trọng.';
  }
  if (m.trust >= 60 && m.affection >= 55) {
    return `Tin tưởng sâu sắc và cởi mở (${typeLabel}).`;
  }
  if (m.respect >= 50 && m.affection < 25) {
    return `Giữ thái độ tôn trọng chừng mực (${typeLabel}).`;
  }
  if (m.affection >= 25) {
    return `Thân thiện, dễ gần (${typeLabel}).`;
  }
  return `Lịch sự chừng mực (${typeLabel}).`;
}

export function buildConditionalRelationshipEvent(input: {
  eventType: RelationshipEventType;
  actorId: string;
  actorName: string;
  targetId: string;
  targetName: string;
  locationId: string;
  gameMinutes: number;
  existingKeys: string[];
  detail?: string;
}): { event: RelationshipEventRecord; eventKey: string } | null {
  const uniqueOnceTypes: RelationshipEventType[] = ['first_meeting', 'became_friends'];
  const eventKey = uniqueOnceTypes.includes(input.eventType)
    ? `${input.eventType}:${input.actorId}:${input.targetId}`
    : `${input.eventType}:${input.actorId}:${input.targetId}:${Math.floor(input.gameMinutes / 60)}`;

  if (input.existingKeys.includes(eventKey)) {
    return null;
  }

  const titles: Record<RelationshipEventType, string> = {
    first_meeting: `Lần đầu gặp gỡ ${input.targetName}`,
    became_friends: `Trở thành bạn bè với ${input.targetName}`,
    invitation: `Lời mời từ ${input.actorName}`,
    helped: `Giúp đỡ ${input.targetName}`,
    conflict: `Xung đột với ${input.targetName}`,
    misunderstanding: `Hiểu lầm với ${input.targetName}`,
    caught_lying: `Mất niềm tin do nói dối`,
    secret_revealed: `Chia sẻ bí mật với ${input.targetName}`,
    reconciliation: `Hòa giải cùng ${input.targetName}`,
    confession: `Bày tỏ tình cảm`,
    romance_rejected: `Từ chối tình cảm`,
    breakup: `Chia tay`,
    rescued: `Cứu giúp trước hiểm nguy`,
    trust_lost: `Niềm tin rạn nứt`,
    trust_restored: `Khôi phục niềm tin`,
    proactive_avoidance: `${input.actorName} chủ động né tránh`,
  };

  return {
    eventKey,
    event: {
      eventId: `revent_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      eventType: input.eventType,
      eventKey,
      actorId: input.actorId,
      targetId: input.targetId,
      title: titles[input.eventType],
      summary: input.detail || `${titles[input.eventType]} tại mốc thời gian ${input.gameMinutes}.`,
      locationId: input.locationId,
      gameMinutes: input.gameMinutes,
      createdAt: new Date().toISOString(),
    },
  };
}
