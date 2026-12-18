import type { AIManager } from '../ai/aiManager';
import type { WizardCharacter } from '../types/character';
import type {
  AIProgressionTaskType,
  CharacterProgression,
} from '../types/progression';
import type { AIResponseResult } from '../types/worldEngine';
import { BASE_ATTRIBUTE_META, MAGIC_CAPABILITY_META } from './progressionCatalog';

function clip(text: string, maxLen = 140): string {
  const clean = (text || '').trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen)}...`;
}

/**
 * AIProgressionNarrator — Bộ diễn giải năng lực & tiến trình đọc-chỉ (read-only).
 * Quy tắc bắt buộc:
 * - Đi qua AIManager của Prompt 02 (hàng đợi, chống trùng lặp, cache, 503/429 recovery).
 * - Chỉ chạy khi người chơi chủ động bấm nút phân tích.
 * - Tuyệt đối không được phép chỉnh sửa trực tiếp chỉ số, XP hay mở khóa kỹ năng.
 * - Chỉ gửi tóm tắt số liệu cần thiết, không gửi bí mật riêng tư của nhân vật.
 */
export class AIProgressionNarrator {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  private buildMinimalSummaryPrompt(
    task: AIProgressionTaskType,
    character: WizardCharacter,
    progression: CharacterProgression
  ): string {
    const attrSummary = BASE_ATTRIBUTE_META.map((m) => {
      const rec = progression.attributes[m.key];
      return `${m.label}: ${rec.currentValue}/${rec.growthCap}`;
    }).join(', ');

    const magicSummary = MAGIC_CAPABILITY_META.map((m) => {
      const rec = progression.magicCapabilities[m.key];
      const tag = rec.kind === 'innate' ? 'Bẩm sinh' : 'Rèn luyện';
      return `${m.label} (${tag}): ${rec.currentValue}/${rec.growthCap}`;
    }).join(', ');

    const aptitudeSummary =
      progression.aptitudes.length > 0
        ? progression.aptitudes
            .map((a) => `${a.name} [Ưu: ${a.strengthNote} | Hạn chế: ${a.limitationNote}]`)
            .join('; ')
        : 'Chưa ghi nhận thiên phú đặc biệt';

    const unlockedSkills = progression.skills
      .filter((s) => s.unlocked)
      .slice(0, 6)
      .map((s) => `${s.name} (Cấp ${s.level} - ${s.masteryTier})`)
      .join(', ');

    const recentAudit = progression.auditLog
      .slice(-4)
      .map((a) => `${a.targetLabel}: ${a.beforeValue} -> ${a.afterValue} (${clip(a.reason, 70)})`)
      .join(' | ');

    const baseHeader = [
      `Nhân vật: ${clip(character.identity.fullName, 50)}, ${character.identity.startingAge} tuổi, Cấp tổng quát ${progression.overallLevel}.`,
      `Thuộc tính nền tảng: ${attrSummary}.`,
      `Năng lực phép thuật: ${magicSummary}.`,
    ].join('\n');

    switch (task) {
      case 'explain_capabilities':
        return [
          'Bạn là cố vấn học thuật tại học viện phù thủy cổ điển (trả lời bằng tiếng Việt tự nhiên, súc tích 3-4 câu).',
          'Hãy phân tích trung thực bức tranh năng lực hiện tại dựa ĐÚNG trên số liệu sau; nhấn mạnh rằng Tiềm năng bẩm sinh cao không đồng nghĩa với kiểm soát thành thạo ngay, và không tự bịa thêm chỉ số hay phần thưởng:',
          baseHeader,
          `Kỹ năng đã khai mở: ${unlockedSkills || 'Chưa có'}.`,
        ].join('\n');

      case 'describe_aptitudes':
        return [
          'Bạn là người quan sát thiên phú phép thuật (trả lời bằng tiếng Việt trang trọng, 3-4 câu).',
          'Hãy diễn giải ý nghĩa nhập vai của các thiên phú sau, nêu rõ cả điểm mạnh lẫn mặt hạn chế cân bằng mà không khóa cứng tương lai nhân vật:',
          `Nhân vật: ${clip(character.identity.fullName, 50)}, Tuổi ${character.identity.startingAge}.`,
          `Thiên phú hiện có: ${aptitudeSummary}.`,
          `Điểm nổi bật hiện tại: Trí tuệ ${progression.attributes.intelligence.currentValue}, Tập trung ${progression.attributes.concentration.currentValue}, Ý chí ${progression.attributes.willpower.currentValue}.`,
        ].join('\n');

      case 'suggest_growth_path':
        return [
          'Bạn là giảng sư hướng dẫn rèn luyện phép thuật (trả lời bằng tiếng Việt dạng 3 gạch đầu dòng ngắn gọn, không dùng ký hiệu code).',
          'Dựa trên chỉ số và kỹ năng hiện có, hãy gợi ý hướng rèn luyện tự nhiên trong tương lai (chỉ đề xuất gợi ý mang tính tham khảo, không tự thay đổi chỉ số):',
          baseHeader,
          `Thiên phú: ${aptitudeSummary}.`,
          `Kỹ năng đã mở: ${unlockedSkills || 'Cơ bản'}.`,
        ].join('\n');

      case 'summarize_progress':
        return [
          'Bạn là người ghi chép biên niên sử rèn luyện cá nhân (trả lời tiếng Việt ấm áp, 3-4 câu).',
          'Hãy tóm tắt chặng đường phát triển gần đây dựa ĐÚNG trên các mốc lịch sử sau:',
          `Nhân vật: ${clip(character.identity.fullName, 50)}, Cấp tổng quát ${progression.overallLevel} (${progression.overallXp}/${progression.overallXpToNext} XP).`,
          `Thành tựu đã đạt: ${progression.achievements.map((a) => a.title).join(', ') || 'Chưa có'}.`,
          `Nhật ký thay đổi gần nhất: ${recentAudit || 'Vừa khởi tạo hồ sơ năng lực.'}`,
        ].join('\n');
    }
  }

  async analyzeProgression(
    playerId: string,
    task: AIProgressionTaskType,
    character: WizardCharacter,
    progression: CharacterProgression,
    options?: {
      abortSignal?: AbortSignal;
      userConfirmedRetry?: boolean;
    }
  ): Promise<AIResponseResult> {
    if (character.identity.ownerPlayerId !== playerId) {
      return {
        ok: false,
        requestId: 'forbidden_owner',
        text: '',
        finishReason: null,
        fromCache: false,
        deduplicated: false,
        attempts: 0,
        durationMs: 0,
        error: {
          category: 'VALIDATION_ERROR',
          httpStatus: null,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: 'Không có quyền phân tích hồ sơ',
          userMessage: 'Chỉ chủ sở hữu nhân vật mới có thể yêu cầu phân tích hồ sơ năng lực.',
        },
      };
    }

    const prompt = this.buildMinimalSummaryPrompt(task, character, progression);

    return this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId,
        priority: 'normal',
        maxOutputTokens: 380,
        temperature: 0.65,
        skipCache: false,
      },
      {
        externalAbortSignal: options?.abortSignal,
        userConfirmedRetry: options?.userConfirmedRetry ?? true,
      }
    );
  }
}
