import type { AIManager } from '../ai/aiManager';
import type {
  LocationEnvironmentState,
  WorldTimeSnapshot,
} from '../types/worldMap';
import type {
  NPCDialogueRequest,
  NPCDynamicState,
  NPCMemoryContainer,
  NPCPlayerDiscoveryRecord,
  NPCStaticProfile,
} from '../types/npc';
import {
  RELATIONSHIP_TYPE_LABELS,
  ROMANCE_STAGE_LABELS,
  type RelationshipDialogueContext,
} from '../types/relationship';
import { NPC_ACTIVITY_LABELS } from './npcCatalog';
import { retrieveRelevantMemories } from './npcMemory';

export interface DialogueDraftResult {
  replyText: string;
  usedAI: boolean;
  fallbackReason?: string;
  recalledMemories: string[];
}

function buildLocalFallbackDialogue(input: {
  profile: NPCStaticProfile;
  state: NPCDynamicState;
  memory: NPCMemoryContainer;
  discovery: NPCPlayerDiscoveryRecord;
  request: NPCDialogueRequest;
  locationName: string;
  worldTime: WorldTimeSnapshot;
  env: LocationEnvironmentState | null;
  relationshipContext?: RelationshipDialogueContext | null;
}): { replyText: string; recalledMemories: string[] } {
  const {
    profile,
    state,
    memory,
    discovery,
    request,
    locationName,
    worldTime,
    env,
    relationshipContext,
  } = input;
  const retrieved = retrieveRelevantMemories(memory, {
    subjectId: request.characterId,
    locationId: state.currentLocationId,
    keywords: request.playerMessage.split(/\s+/).filter((w) => w.length >= 2),
    currentGameMinutes: worldTime.totalGameMinutes,
    limit: 3,
  });

  const relMemories = relationshipContext?.recentMemories ?? [];
  const recalledSummaries = Array.from(
    new Set([
      ...retrieved.episodic
        .filter((m) => m.subjectIds.includes(request.characterId))
        .map((m) => m.summary),
      ...relMemories,
    ])
  ).slice(0, 3);

  const weatherNote = env ? `Trời bên ngoài đang ${env.weather.toLowerCase()}.` : '';
  const actLabel = NPC_ACTIVITY_LABELS[state.currentActivity] || 'đang nghỉ';
  const charName = request.characterName || 'bạn';
  const hasMetBefore = Boolean(retrieved.social?.met || discovery.met);
  const impression = retrieved.social?.impressionLabel;

  // Nếu NPC đang ngủ hoặc bận không thể ngắt quãng
  if (!state.isInterruptible) {
    if (state.currentActivity === 'sleeping') {
      return {
        replyText: `${profile.fullName} đang ngủ sâu tại ${locationName} và khẽ trở mình. Có lẽ bạn nên quay lại vào khung giờ khác trong ngày.`,
        recalledMemories: recalledSummaries,
      };
    }
    if (state.currentActivity === 'teaching') {
      return {
        replyText: `${profile.fullName} ra hiệu khẽ: "Hiện ta đang trong giờ giảng tại ${locationName}, ${charName} hãy đợi hết tiết rồi chúng ta trao đổi nhé."`,
        recalledMemories: recalledSummaries,
      };
    }
    return {
      replyText: `${profile.fullName} đang bận (${actLabel.toLowerCase()}) tại ${locationName}. Xin hẹn ${charName} một lát nữa.`,
      recalledMemories: recalledSummaries,
    };
  }

  // Xây dựng lời chào theo mối quan hệ thực tế (Prompt 07) kết hợp trí nhớ Prompt 06
  const relType = relationshipContext?.npcToPlayerType ?? 'stranger';
  const relMetrics = relationshipContext?.metrics;
  const isBrokenOrCold =
    relationshipContext &&
    (relationshipContext.status === 'estranged' ||
      relMetrics!.trust <= -25 ||
      relMetrics!.tension >= 60 ||
      relationshipContext.brokenPromises.length > 0);

  let greeting = '';
  if (isBrokenOrCold && relationshipContext) {
    if (relationshipContext.brokenPromises.length > 0) {
      greeting = `${profile.fullName} nhìn ${charName} đầy dè chừng và lạnh nhạt: "Tôi vẫn chưa quên chuyện lời hứa trước đây (${relationshipContext.brokenPromises[0]})."`;
    } else {
      greeting = `${profile.fullName} giữ khoảng cách lạnh nhạt với ${charName} tại ${locationName}: "Có chuyện gì không? Giữa chúng ta hiện tại có lẽ nên giữ chừng mực."`;
    }
  } else if (relationshipContext && (relType === 'romantic_partner' || relType === 'fiance')) {
    greeting = `${profile.fullName} nhìn ${charName} với ánh mắt ấm áp quen thuộc: "Gặp được ${charName} ở ${locationName} khiến cả buổi hôm nay nhẹ nhàng hẳn."`;
  } else if (relationshipContext && (relType === 'close_friend' || relType === 'soulmate')) {
    greeting = recalledSummaries.length > 0
      ? `Ồ ${charName}! Gặp đúng lúc lắm — tôi vẫn nhớ chuyện lần trước (${recalledSummaries[0]}).`
      : `Chào người bạn thân thiết ${charName}! Ở ${locationName} hôm nay cùng trò chuyện một chút chứ?`;
  } else if (relationshipContext && relType === 'rival') {
    const friendlyRival = relationshipContext.npcToPlayerSecondaryTags.includes('friend');
    greeting = friendlyRival
      ? `${profile.fullName} mỉm cười đầy khí thế cạnh tranh: "Lại gặp đối thủ đáng gờm ${charName} ở ${locationName} rồi!"`
      : `${profile.fullName} nhướng mày quan sát ${charName}: "Đừng nghĩ tôi sẽ dễ dàng nhường bước ở ${locationName} đâu nhé."`;
  } else if (hasMetBefore && recalledSummaries.length > 0) {
    greeting = `Rất vui gặp lại ${charName} tại ${locationName} — tôi vẫn nhớ lần trước (${recalledSummaries[0]}).`;
  } else if (hasMetBefore) {
    greeting = `Chào ${charName}, ta lại gặp nhau ở ${locationName} rồi (${impression || 'đã quen mặt'}).`;
  } else if (profile.personality.scores.cautiousness >= 75 && profile.personality.scores.sociability < 50) {
    greeting = `${profile.fullName} khẽ gật đầu dè chừng: "Chào ${charName}. Có chuyện gì khi tìm tôi ở ${locationName} vậy?"`;
  } else {
    greeting = `Chào ${charName}! Tôi là ${profile.fullName} (${profile.roleTitle}).`;
  }

  let body = '';
  if (relationshipContext?.rumorImpression && !isBrokenOrCold && Math.abs(relMetrics?.trust ?? 0) < 30) {
    body = `Nhân tiện, ${relationshipContext.rumorImpression}. `;
  }

  if (request.action === 'ask_lore') {
    const sem = retrieved.semantic[0] ?? memory.semantic.find((s) => !s.isSecretOrSensitive);
    body += sem
      ? `Nếu bạn tò mò về nơi này hoặc chuyện quanh đây: ${sem.fact}`
      : `Hiện tôi đang ${actLabel.toLowerCase()} ở ${locationName}. ${weatherNote} Bạn có thể dạo xem các lối nối quanh khu vực này.`;
  } else if (request.action === 'offer_help') {
    body += isBrokenOrCold
      ? `Tôi ghi nhận thiện ý của ${charName}, nhưng niềm tin không thể xây lại chỉ qua một lời nói.`
      : profile.personality.scores.empathy >= 75
        ? `Cảm ơn tấm lòng của ${charName}! Lúc này tôi đang để tâm tới việc "${state.goals[0]?.title || state.activityDetail}". Sự giúp đỡ của bạn khiến tôi thấy nhẹ nhõm hơn nhiều.`
        : `Ồ, cảm ơn ${charName} đã ngỏ ý. Tôi sẽ ghi nhớ thiện ý này của bạn.`;
  } else if (request.action === 'custom' && request.playerMessage.trim().length > 0) {
    const msgLower = request.playerMessage.toLowerCase();
    const matchedSem = memory.semantic.find(
      (s) =>
        !s.isSecretOrSensitive &&
        (s.fact.toLowerCase().includes(msgLower) ||
          msgLower.includes(s.topic.replace(/_/g, ' ')) ||
          msgLower.split(/\s+/).some((w) => w.length > 3 && s.fact.toLowerCase().includes(w)))
    );
    if (matchedSem) {
      body += `Về điều bạn vừa hỏi: ${matchedSem.fact}`;
    } else if (msgLower.includes('bí mật') || msgLower.includes('riêng tư')) {
      const effectiveTrust = Math.max(
        discovery.relationshipHook.trust,
        relMetrics?.trust ?? 0
      );
      body +=
        effectiveTrust >= 45
          ? `Tôi quý sự tin tưởng của ${charName}, nhưng có vài điều cần thêm thời gian để kể trọn vẹn.`
          : `Ai cũng có vài góc riêng chưa tiện nói ngay với người mới quen, mong ${charName} thông cảm.`;
    } else if (isBrokenOrCold) {
      body += `Nếu ${charName} thật sự muốn sửa chữa hiểu lầm, hãy chứng minh bằng hành động lâu dài.`;
    } else {
      body += `Tôi hiểu ý của ${charName}. Hiện tại tôi cảm thấy ${state.emotion.currentEmotion.toLowerCase()} và đang ${actLabel.toLowerCase()} tại ${locationName}. ${weatherNote}`;
    }
  } else if (!isBrokenOrCold) {
    const emotionNote =
      state.emotion.currentEmotion === 'Mệt mỏi'
        ? 'Hôm nay tôi hơi thấm mệt một chút nhưng vẫn rất trân trọng cuộc trò chuyện này.'
        : state.emotion.currentEmotion === 'Lo lắng' || state.emotion.currentEmotion === 'Buồn bã'
          ? `Thành thật mà nói lòng tôi đang có chút ${state.emotion.currentEmotion.toLowerCase()} (${state.emotion.emotionCause}).`
          : `Lúc này tôi đang ${actLabel.toLowerCase()} ở ${locationName}. ${weatherNote}`;
    body += `${emotionNote} ${profile.personalViews}`;
  }

  return {
    replyText: `${greeting} ${body}`.replace(/\s+/g, ' ').trim(),
    recalledMemories: recalledSummaries,
  };
}

export class NPCDialogueEngine {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  /**
   * Sinh hội thoại theo ngữ cảnh thực tế của NPC và quan hệ hai chiều hiện có.
   * - Luôn có fallback cục bộ chuẩn tiếng Việt khi offline, không có key, hoặc AI gặp lỗi 429/503.
   * - Chỉ gửi thông tin nhân vật gọn nhẹ và ký ức/quan hệ liên quan đã truy xuất (không đẩy toàn bộ DB).
   * - KHÔNG cho AI tự quyền sửa dữ liệu gốc, vị trí NPC hay tự cộng chỉ số quan hệ.
   */
  async generateReply(input: {
    profile: NPCStaticProfile;
    state: NPCDynamicState;
    memory: NPCMemoryContainer;
    discovery: NPCPlayerDiscoveryRecord;
    request: NPCDialogueRequest;
    locationName: string;
    worldTime: WorldTimeSnapshot;
    env: LocationEnvironmentState | null;
    relationshipContext?: RelationshipDialogueContext | null;
  }): Promise<DialogueDraftResult> {
    const localDraft = buildLocalFallbackDialogue(input);

    if (!input.request.useAI || !input.state.isInterruptible) {
      return {
        replyText: localDraft.replyText,
        usedAI: false,
        recalledMemories: localDraft.recalledMemories,
      };
    }

    const { profile, state, memory, request, locationName, worldTime, env, relationshipContext } =
      input;
    const retrieved = retrieveRelevantMemories(memory, {
      subjectId: request.characterId,
      locationId: state.currentLocationId,
      keywords: request.playerMessage.split(/\s+/).filter((w) => w.length >= 2),
      currentGameMinutes: worldTime.totalGameMinutes,
      limit: 3,
    });

    const memoryLines =
      localDraft.recalledMemories.length > 0
        ? localDraft.recalledMemories.map((m) => `- ${m}`).join('\n')
        : retrieved.episodic.length > 0
          ? retrieved.episodic.map((m) => `- ${m.summary}`).join('\n')
          : '- Chưa có ký ức nổi bật trước đó với nhân vật này.';

    const factLines =
      retrieved.semantic.length > 0
        ? retrieved.semantic.map((s) => `- ${s.fact}`).join('\n')
        : '- Chỉ biết các thông tin thường nhật quanh nơi ở.';

    const relSummaryLines: string[] = [];
    if (relationshipContext) {
      const m = relationshipContext.metrics;
      relSummaryLines.push(
        `- Quan hệ NPC nhìn nhận về người chơi: ${RELATIONSHIP_TYPE_LABELS[relationshipContext.npcToPlayerType]} (trạng thái: ${relationshipContext.status}, tình cảm: ${ROMANCE_STAGE_LABELS[relationshipContext.romanceStage]}).`,
        `- Thước đo hiện tại: Thiện cảm ${m.affection}, Tin cậy ${m.trust}, Tôn trọng ${m.respect}, Quen thuộc ${m.familiarity}, Cạnh tranh ${m.rivalry}, Căng thẳng ${m.tension}.`
      );
      if (relationshipContext.activePromises.length > 0) {
        relSummaryLines.push(`- Lời hứa đang chờ: ${relationshipContext.activePromises.join('; ')}`);
      }
      if (relationshipContext.brokenPromises.length > 0) {
        relSummaryLines.push(
          `- Lời hứa từng bị phá vỡ (chưa quên): ${relationshipContext.brokenPromises.join('; ')}`
        );
      }
      if (relationshipContext.rumorImpression) {
        relSummaryLines.push(`- Tin đồn nghe được (chỉ nói đúng nguồn): ${relationshipContext.rumorImpression}`);
      }
    }

    const prompt = [
      'Bạn đang nhập vai một NPC sống trong thế giới WIZARDING LEGACY (tiếng Việt tự nhiên, 2-4 câu súc tích).',
      'QUY TẮC BẮT BUỘC:',
      '- Chỉ trả lời đúng nhân vật và đúng sắc thái quan hệ hiện tại (xa lạ/dè chừng, bạn thân/ấm áp, đối thủ/cạnh tranh, giận/lạnh nhạt, người yêu/quan tâm chân thành).',
      '- KHÔNG tự nhận mình là AI, KHÔNG tự cộng trừ chỉ số game, KHÔNG tự bịa thông tin toàn tri ngoài tri thức và tin đồn đã nghe.',
      `- Nhân vật: ${profile.fullName} (${profile.roleTitle}, ${profile.houseOrAffiliation}).`,
      `- Phong cách nói chuyện: ${profile.personality.speakingStyle}`,
      `- Tính cách nổi bật: ${profile.personality.dominantTraits.join(', ')}.`,
      `- Cảm xúc hiện tại: ${state.emotion.currentEmotion} (cường độ ${state.emotion.emotionIntensity}/100, lý do: ${state.emotion.emotionCause}).`,
      `- Địa điểm & thời điểm: ${locationName}, ${worldTime.formattedTime} (${worldTime.dayPhase}), thời tiết ${env?.weather || 'bình thường'}.`,
      `- Hoạt động đang làm: ${NPC_ACTIVITY_LABELS[state.currentActivity]} (${state.activityDetail}).`,
      ...relSummaryLines,
      `- Ký ức liên quan nhớ được:\n${memoryLines}`,
      `- Tri thức đã biết:\n${factLines}`,
      `- Người chơi (${request.characterName}) nói/hành động: "${request.playerMessage || request.action}"`,
    ].join('\n');

    const aiRes = await this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId: request.playerId,
        priority: 'normal',
        maxOutputTokens: 240,
        temperature: 0.72,
        skipCache: true,
      },
      { userConfirmedRetry: false }
    );

    if (aiRes.ok && aiRes.text.trim().length >= 8) {
      return {
        replyText: aiRes.text.trim(),
        usedAI: true,
        recalledMemories: localDraft.recalledMemories,
      };
    }

    return {
      replyText: localDraft.replyText,
      usedAI: false,
      fallbackReason:
        aiRes.error?.userMessage || 'AI tạm thời không phản hồi — đã dùng hội thoại cục bộ an toàn.',
      recalledMemories: localDraft.recalledMemories,
    };
  }
}

