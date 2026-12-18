import type { AIManager } from '../ai/aiManager';
import type {
  EnvironmentalWorldState,
  InstitutionalState,
  WorldChronicleEntry,
} from '../types/livingWorld';

export interface LivingWorldNarrationResult {
  headline: string;
  summary: string;
  usedAI: boolean;
  fallbackReason?: string;
}

/**
 * LivingWorldNarrator — Tùy chọn dùng Gemini làm giàu bản tin biên niên sử Thế Giới Sống.
 * - AI chỉ viết lời dẫn (headline + summary), KHÔNG bao giờ được phép tự sửa state hoặc số liệu.
 * - Mọi phản hồi AI phải qua kiểm tra JSON schema nghiêm ngặt.
 * - Khi lỗi mạng / 503 / 429 / hết quota hoặc allowAICall = false -> fallback tức thì bằng tiếng Việt.
 */
export class LivingWorldNarrator {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  buildDeterministicHeadlineAndSummary(input: {
    environment: EnvironmentalWorldState;
    institutional: InstitutionalState;
    recentChronicle: WorldChronicleEntry[];
  }): { headline: string; summary: string } {
    const latest = input.recentChronicle[input.recentChronicle.length - 1];
    const phenomena =
      input.environment.ambientPhenomena[0] ||
      `Thời tiết mùa ${input.environment.season} ổn định.`;
    const instLabel =
      input.institutional.academyStatus === 'restricted_curfew'
        ? 'Học viện đang áp dụng giới nghiêm khu vực trọng yếu.'
        : input.institutional.academyStatus === 'heightened_security'
          ? 'Hội đồng Giáo sư đang tăng cường tuần tra an ninh.'
          : input.institutional.academyStatus === 'festival_week'
            ? 'Không khí tuần lễ giao lưu lan tỏa quanh Phố Đèn Hổ Phách.'
            : 'Học viện Ánh Trăng Đen vận hành ổn định.';

    if (latest) {
      return {
        headline: `Nhật Báo Phép Thuật — ${input.environment.dayPhase} mùa ${input.environment.season}`,
        summary: `${latest.summary} ${latest.impactSummary} ${instLabel} (${phenomena})`,
      };
    }

    return {
      headline: `Nhịp Sống Học Viện — ${input.environment.dayPhase} mùa ${input.environment.season}`,
      summary: `${instLabel} ${phenomena}`,
    };
  }

  async narrateWorldDigest(input: {
    playerId: string;
    environment: EnvironmentalWorldState;
    institutional: InstitutionalState;
    recentChronicle: WorldChronicleEntry[];
    allowAICall: boolean;
  }): Promise<LivingWorldNarrationResult> {
    const fallback = this.buildDeterministicHeadlineAndSummary(input);

    if (!input.allowAICall) {
      return {
        ...fallback,
        usedAI: false,
      };
    }

    const recentLines = input.recentChronicle
      .slice(-4)
      .map((c) => `- [${c.scope}] ${c.summary} -> ${c.impactSummary}`)
      .join('\n');

    const prompt = [
      'Bạn là biên tập viên Nhật Báo Thế Giới Phép Thuật (Wizarding Legacy — bối cảnh Harry Potter kết hợp học viện cổ điển).',
      'Trả về DUY NHẤT một JSON hợp lệ dạng {"headline":"...","summary":"..."} bằng tiếng Việt, văn phong trang nhã, 2-3 câu cho summary.',
      'TUYỆT ĐỐI không tự bịa thêm phần thưởng, không thay đổi chỉ số hoặc tuyên bố nhân vật chết/biến mất nếu không có trong dữ liệu:',
      `- Mùa & thời điểm: ${input.environment.season}, ${input.environment.dayPhase}`,
      `- Hiện tượng môi trường: ${input.environment.ambientPhenomena.join(' | ')}`,
      `- Trạng thái Học viện: ${input.institutional.academyStatus}`,
      `- Diễn biến biên niên sử gần đây:\n${recentLines || 'Chưa có biến cố lớn.'}`,
    ].join('\n');

    try {
      const res = await this.aiManager.execute(
        {
          taskType: 'standard_ai',
          prompt,
          playerId: input.playerId,
          priority: 'normal',
          maxOutputTokens: 280,
          temperature: 0.6,
          skipCache: false,
        },
        { userConfirmedRetry: true }
      );

      if (!res.ok || !res.text) {
        return {
          ...fallback,
          usedAI: false,
          fallbackReason: res.error?.userTitle || 'AI đang bận hoặc tạm ngưng quota.',
        };
      }

      const cleaned = res.text
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as { headline?: unknown; summary?: unknown };
      if (
        parsed &&
        typeof parsed.headline === 'string' &&
        parsed.headline.trim().length >= 6 &&
        typeof parsed.summary === 'string' &&
        parsed.summary.trim().length >= 16
      ) {
        return {
          headline: parsed.headline.trim().slice(0, 140),
          summary: parsed.summary.trim().slice(0, 480),
          usedAI: true,
        };
      }

      return {
        ...fallback,
        usedAI: false,
        fallbackReason: 'Phản hồi AI không khớp schema JSON quy định; đã dùng bản tin chuẩn.',
      };
    } catch {
      return {
        ...fallback,
        usedAI: false,
        fallbackReason: 'Không thể phân tích phản hồi AI; đã dùng bản tin chuẩn cục bộ.',
      };
    }
  }
}
