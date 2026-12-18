import type { AIManager } from '../ai/aiManager';
import type { RuntimeStoryEvent, StoryEventTemplate } from '../types/storyEvent';
import type { WorldTimeSnapshot } from '../types/worldMap';

export interface StoryNarrationResult {
  narrativeText: string;
  ambientHint: string;
  usedAI: boolean;
  fallbackReason?: string;
}

interface ParsedStoryNarrationJson {
  narrativeText?: unknown;
  ambientHint?: unknown;
}

/**
 * StoryNarrator — Sử dụng Gemini qua AIManager để tạo biến thể mô tả tình huống/không khí.
 * TUYỆT ĐỐI KHÔNG tự thay đổi trạng thái thế giới, vật phẩm hay hậu quả số học.
 * Khi AI lỗi, hết quota hoặc bị tạm dừng: luôn trả fallback tiếng Việt tức thì để Event Engine tiếp tục chạy mượt.
 */
export class StoryNarrator {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  buildDeterministicFallback(
    event: RuntimeStoryEvent,
    template: StoryEventTemplate | undefined,
    worldTime: WorldTimeSnapshot,
    locationName: string
  ): StoryNarrationResult {
    const baseDesc = template?.description || event.description;
    return {
      narrativeText: `${baseDesc} (Bối cảnh ${worldTime.dayPhase.toLowerCase()} ${worldTime.formattedTime} tại ${locationName}).`,
      ambientHint: `Các lựa chọn đều để lại dấu ấn lâu dài lên mối quan hệ và mạch truyện tại ${locationName}.`,
      usedAI: false,
    };
  }

  async enrichEventNarration(input: {
    playerId: string;
    characterName: string;
    event: RuntimeStoryEvent;
    template?: StoryEventTemplate;
    worldTime: WorldTimeSnapshot;
    locationName: string;
    allowAICall: boolean;
  }): Promise<StoryNarrationResult> {
    const fallback = this.buildDeterministicFallback(
      input.event,
      input.template,
      input.worldTime,
      input.locationName
    );

    if (!input.allowAICall || this.aiManager.isQuotaPaused()) {
      return {
        ...fallback,
        fallbackReason: this.aiManager.isQuotaPaused()
          ? 'AI đang tạm dừng để bảo vệ hạn mức quota; dùng mô tả cốt truyện nội bộ.'
          : undefined,
      };
    }

    const prompt = [
      'Bạn là người dẫn chuyện RPG dark fantasy tiếng Việt cho WIZARDING LEGACY.',
      'Hãy viết lại cảnh mở đầu sự kiện sau thật sống động (tối đa 3 câu) dưới dạng JSON hợp lệ, KHÔNG thêm lựa chọn mới, KHÔNG tự thưởng vật phẩm hay đổi chỉ số:',
      'Schema JSON bắt buộc: {"narrativeText": string, "ambientHint": string}',
      `- Nhân vật người chơi: ${input.characterName}`,
      `- Sự kiện: ${input.event.title}`,
      `- Mô tả gốc: ${input.event.description}`,
      `- Địa điểm: ${input.locationName}`,
      `- Thời điểm: ${input.worldTime.formattedDate}, ${input.worldTime.dayPhase}`,
    ].join('\n');

    const res = await this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId: input.playerId,
        priority: 'background',
        maxOutputTokens: 280,
        temperature: 0.7,
        skipCache: false,
      },
      { userConfirmedRetry: false }
    );

    if (!res.ok || !res.text) {
      return {
        ...fallback,
        fallbackReason: res.error?.userMessage || 'AI không khả dụng; đã chuyển sang bản dẫn chuyện dự phòng.',
      };
    }

    const validated = this.validateNarrationSchema(res.text);
    if (!validated) {
      return {
        ...fallback,
        fallbackReason: 'Phản hồi AI không khớp schema JSON bắt buộc; đã dùng bản dẫn chuyện dự phòng.',
      };
    }

    return {
      narrativeText: validated.narrativeText,
      ambientHint: validated.ambientHint,
      usedAI: true,
    };
  }

  private validateNarrationSchema(
    rawText: string
  ): { narrativeText: string; ambientHint: string } | null {
    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as ParsedStoryNarrationJson;
      if (
        typeof parsed?.narrativeText !== 'string' ||
        parsed.narrativeText.trim().length < 10 ||
        parsed.narrativeText.length > 900
      ) {
        return null;
      }
      const ambientHint =
        typeof parsed.ambientHint === 'string' && parsed.ambientHint.trim().length > 0
          ? parsed.ambientHint.trim().slice(0, 260)
          : 'Mỗi quyết định đều để lại dấu ấn thực sự trong lịch sử học viện.';
      return {
        narrativeText: parsed.narrativeText.trim(),
        ambientHint,
      };
    } catch {
      return null;
    }
  }
}
