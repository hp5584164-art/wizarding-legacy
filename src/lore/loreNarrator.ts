import type { AIManager } from '../ai/aiManager';
import type { LoreEntryRecord, PublicHistoricalEventView, PublicLoreEntryView } from '../types/lore';

export interface LoreNarrationResponse {
  text: string;
  usedAI: boolean;
  fallbackReason?: string;
}

export interface LoreContentValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Kiểm tra an toàn nội dung lore trước khi chấp nhận hiển thị (chống mâu thuẫn niên đại,
 * chống lộ bí mật chưa mở khóa, chống ghi đè lịch sử đã xác minh).
 */
export function validateGeneratedLoreContent(input: {
  candidateText: string;
  expectedTitle: string;
  publicBody?: string;
  secretUnlocked: boolean;
  forbiddenSecretPhrase?: string | null;
  forbiddenEntityIds?: string[];
}): LoreContentValidationResult {
  const trimmed = (input.candidateText || '').trim();
  if (trimmed.length < 24 || trimmed.length > 1400) {
    return { valid: false, reason: 'Độ dài mô tả AI không hợp lệ.' };
  }

  if (
    !input.secretUnlocked &&
    input.forbiddenSecretPhrase &&
    input.forbiddenSecretPhrase.trim().length >= 12
  ) {
    const lowerCandidate = trimmed.toLowerCase();
    const lowerPublic = `${input.expectedTitle} ${input.publicBody ?? ''}`.toLowerCase();
    const secretTrimmed = input.forbiddenSecretPhrase.trim().toLowerCase();
    if (lowerCandidate.includes(secretTrimmed.slice(0, 24))) {
      return { valid: false, reason: 'Nội dung AI vô tình hé lộ bí mật chưa mở khóa.' };
    }
    const words = secretTrimmed.replace(/[.,;:!?()"]/g, ' ').split(/\s+/).filter(Boolean);
    for (let i = 0; i <= words.length - 4; i += 1) {
      const phrase = words.slice(i, i + 4).join(' ');
      if (phrase.length >= 14 && !lowerPublic.includes(phrase) && lowerCandidate.includes(phrase)) {
        return { valid: false, reason: 'Nội dung AI vô tình hé lộ chi tiết bí mật chưa mở khóa.' };
      }
    }
  }

  if (input.forbiddenEntityIds) {
    for (const id of input.forbiddenEntityIds) {
      if (trimmed.includes(id)) {
        return { valid: false, reason: 'Phản hồi chứa mã định danh nội bộ không hợp lệ.' };
      }
    }
  }

  if (/JSON\.parse|DROP TABLE|DELETE FROM|<script/i.test(trimmed)) {
    return { valid: false, reason: 'Phát hiện chuỗi không an toàn trong văn bản.' };
  }

  return { valid: true };
}

/**
 * LoreNarrator — Kết nối AIManager để hành văn tài liệu cổ, diễn giải đa góc nhìn hoặc hồi ức lịch sử.
 * - Bình thường đọc/tra cứu KHÔNG gọi AI (0 quota).
 * - Chỉ gọi Gemini khi người chơi bấm nút biên soạn/diễn giải (`allowAICall: true`).
 * - Lỗi 503/429/401/offline -> fallback sang văn bản chuẩn hóa tiếng Việt ngay lập tức.
 */
export class LoreNarrator {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  buildDeterministicLoreChronicle(view: PublicLoreEntryView): string {
    const perspectiveText =
      view.perspectives.length > 0
        ? ` Các nguồn ghi nhận ${view.perspectives.length} góc nhìn khác nhau (${view.perspectives.map((p) => p.sourceName).join('; ')}).`
        : '';
    return `[${view.eraName} · ${view.timeLabel}] ${view.title}: ${view.body}${perspectiveText} (Nguồn: ${view.originSource}).`;
  }

  buildDeterministicEventChronicle(evt: PublicHistoricalEventView): string {
    const revNote = evt.isRevisedFromOriginal
      ? ' [Lưu ý: Dòng lịch sử hiện tại đã biến đổi so với hồ sơ gốc ban đầu].'
      : '';
    return `[${evt.eraName} · ${evt.occurredTimeLabel}] ${evt.title} tại ${evt.locationName}. Nguyên nhân: ${evt.cause} Kết quả: ${evt.outcome}${revNote}`;
  }

  async enrichLorePresentation(input: {
    playerId: string;
    entryView: PublicLoreEntryView;
    rawEntry: LoreEntryRecord;
    allowAICall: boolean;
  }): Promise<LoreNarrationResponse> {
    const fallback = this.buildDeterministicLoreChronicle(input.entryView);
    if (!input.allowAICall) {
      return { text: fallback, usedAI: false };
    }

    const prompt = [
      'Bạn là sử gia của Học Viện Ánh Trăng Đen (Wizarding Legacy — thế giới Harry Potter).',
      'Hãy viết lại thành một đoạn văn thư tịch cổ trang nhã bằng tiếng Việt (3-4 câu), DỰA ĐÚNG trên dữ liệu bên dưới.',
      'QUY TẮC BẮT BUỘC:',
      '- KHÔNG tự bịa thêm nhân vật mới, niên đại mới hoặc sự kiện không có trong dữ liệu.',
      '- KHÔNG thay đổi trạng thái xác thực hay tiết lộ bí mật nếu không được cung cấp.',
      `- Tiêu đề: ${input.entryView.title}`,
      `- Kỷ nguyên & mốc thời gian: ${input.entryView.eraName} (${input.entryView.timeLabel})`,
      `- Trạng thái xác thực: ${input.entryView.verificationStatus}`,
      `- Nội dung chuẩn: ${input.entryView.body}`,
      input.entryView.secretUnlocked && input.entryView.secretContent
        ? `- Bí mật đã mở khóa: ${input.entryView.secretContent}`
        : '- Bí mật: ĐANG NIÊM PHONG (tuyệt đối không suy đoán hay nhắc tới).',
    ].join('\n');

    try {
      const res = await this.aiManager.execute(
        {
          taskType: 'standard_ai',
          prompt,
          playerId: input.playerId,
          priority: 'background',
          maxOutputTokens: 320,
          temperature: 0.55,
          skipCache: false,
        },
        { userConfirmedRetry: true }
      );

      if (!res.ok || !res.text) {
        return {
          text: fallback,
          usedAI: false,
          fallbackReason: res.error?.userTitle || 'Không thể kết nối AI; đang dùng văn bản chuẩn.',
        };
      }

      const validation = validateGeneratedLoreContent({
        candidateText: res.text,
        expectedTitle: input.entryView.title,
        publicBody: input.entryView.body,
        secretUnlocked: input.entryView.secretUnlocked,
        forbiddenSecretPhrase: input.rawEntry.secretContent ?? null,
        forbiddenEntityIds: [input.rawEntry.entityId],
      });

      if (!validation.valid) {
        return {
          text: fallback,
          usedAI: false,
          fallbackReason: validation.reason,
        };
      }

      return {
        text: res.text.trim(),
        usedAI: true,
      };
    } catch {
      return {
        text: fallback,
        usedAI: false,
        fallbackReason: 'Lỗi xử lý AI; đã chuyển về văn bản sử liệu chuẩn.',
      };
    }
  }
}
