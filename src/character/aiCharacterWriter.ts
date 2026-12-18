import type { AIManager } from '../ai/aiManager';
import type { AIResponseResult } from '../types/worldEngine';
import type { AIWriterTaskType, WizardCharacter } from '../types/character';
import {
  findOptionLabel,
  MAGIC_LINEAGE_OPTIONS,
  SOCIAL_STANDING_OPTIONS,
} from './characterCatalog';

function clipField(text: string, maxLen = 280): string {
  const clean = (text || '').trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen)}...`;
}

/**
 * AI Character Writer — tích hợp qua AIManager của Prompt 02.
 * Quy tắc bắt buộc:
 * - Chỉ chạy khi người chơi chủ động bấm nút yêu cầu hỗ trợ.
 * - Chỉ gửi phần dữ liệu liên quan tối thiểu để tiết kiệm token và quota.
 * - Tuyệt đối không đưa bí mật riêng tư (owner_only) vào prompt tạo tiểu sử công khai.
 * - Không tự ghi đè nội dung người chơi viết; trả đề xuất để người chơi xem và sửa trước khi lưu.
 */
export class AICharacterWriter {
  private readonly aiManager: AIManager;

  constructor(aiManager: AIManager) {
    this.aiManager = aiManager;
  }

  private buildMinimalPrompt(task: AIWriterTaskType, char: WizardCharacter): string {
    const lineageLabel = findOptionLabel(MAGIC_LINEAGE_OPTIONS, char.background.magicLineage);
    const standingLabel = findOptionLabel(SOCIAL_STANDING_OPTIONS, char.background.socialStanding);
    const name = clipField(char.identity.fullName || 'Nhân vật chưa đặt tên', 60);

    switch (task) {
      case 'family_context':
        return [
          'Bạn là người biên soạn hồ sơ nhập vai thế giới phù thủy cổ điển (tiếng Việt, giọng văn trang trọng, giàu chiều sâu).',
          'Hãy viết 1 đoạn ngắn (3-4 câu) mô tả hoàn cảnh gia đình dựa ĐÚNG trên dữ kiện sau, không tự ý thay đổi sự thật:',
          `- Tên nhân vật: ${name}`,
          `- Quê quán: ${clipField(char.identity.originRegion, 80)}`,
          `- Nguồn gốc phép thuật: ${lineageLabel}`,
          `- Hoàn cảnh xã hội: ${standingLabel}`,
          `- Ghi chú hiện tại: ${clipField(char.background.familyNote || 'Chưa có', 240)}`,
          'Chỉ trả lời bằng tiếng Việt tự nhiên, không tiêu đề thừa.',
        ].join('\n');

      case 'biography':
        return [
          'Bạn là người biên soạn tiểu sử cho trò chơi nhập vai thế giới phù thủy (tiếng Việt, văn phong anime-fantasy cổ điển).',
          'Hãy kết nối ĐÚNG các dữ kiện dưới đây thành một bản tiểu sử ngắn (khoảng 120-160 từ). Không bịa thêm bí mật bị cấm hay thay đổi sự kiện:',
          `- Tên: ${name}, Tuổi: ${char.identity.startingAge}, Xưng hô: ${char.identity.pronouns}`,
          `- Xuất thân: ${lineageLabel} (${standingLabel}), Quê quán: ${clipField(char.identity.originRegion, 80)}`,
          `- Nơi lớn lên: ${clipField(char.past.upbringingPlace || 'Không rõ', 140)}`,
          `- Kỷ niệm đáng nhớ: ${clipField(char.past.memorableMemory || 'Chưa ghi', 220)}`,
          `- Người thân / người ảnh hưởng: ${clipField(char.past.importantRelative, 120)}; ${clipField(char.past.influentialPerson, 140)}`,
          `- Biến cố / Thành tựu: ${clipField(char.past.turningEvent, 180)}; ${clipField(char.past.pastAchievement, 180)}`,
          `- Tự hào / Hối tiếc: ${clipField(char.past.pride, 140)}; ${clipField(char.past.regret, 140)}`,
          'LƯU Ý: Đây là bản tiểu sử công khai, tuyệt đối không nhắc đến bí mật riêng tư.',
        ].join('\n');

      case 'expand_memory':
        return [
          'Hãy mở rộng kỷ niệm quá khứ sau thành một đoạn hồi ức giàu hình ảnh (3-5 câu tiếng Việt), giữ nguyên nhân vật và chi tiết cốt lõi:',
          `- Nhân vật: ${name}`,
          `- Nơi lớn lên: ${clipField(char.past.upbringingPlace, 120)}`,
          `- Kỷ niệm gốc: ${clipField(char.past.memorableMemory || char.past.turningEvent || 'Một khoảnh khắc kỳ lạ tuổi thơ', 260)}`,
        ].join('\n');

      case 'personality':
        return [
          'Hãy diễn đạt tự nhiên nét tính cách của phù thủy trẻ bằng 1 đoạn văn tiếng Việt (3-4 câu), giữ đúng điểm mạnh, điểm yếu và giá trị đã chọn:',
          `- Điểm mạnh: ${clipField(char.personality.strengths, 160)}`,
          `- Điểm yếu: ${clipField(char.personality.weaknesses, 160)}`,
          `- Nét nổi bật: ${clipField(char.personality.prominentTraits, 140)}`,
          `- Tham vọng & Giá trị: ${clipField(char.personality.ambitions, 160)}; ${clipField(char.personality.personalValues, 140)}`,
          `- Phản ứng khi khó khăn: ${clipField(char.personality.stressResponse, 160)}`,
        ].join('\n');

      case 'secret_suggestion':
        return [
          'Hãy gợi ý 1 bí mật nhập vai phù hợp và tinh tế (2-3 câu tiếng Việt) không mâu thuẫn với xuất thân sau:',
          `- Nguồn gốc phép thuật: ${lineageLabel}`,
          `- Hoàn cảnh gia đình: ${standingLabel}`,
          `- Nơi lớn lên: ${clipField(char.past.upbringingPlace || char.identity.originRegion, 120)}`,
          'Bí mật nên tạo tò mò cho tương lai mà không áp đặt sức mạnh quá mức.',
        ].join('\n');

      case 'depth_details':
        return [
          'Hãy đề xuất ngắn gọn 3 chi tiết nhỏ giúp nhân vật phù thủy sau có chiều sâu hơn (thói quen nhỏ, vật kỷ niệm hoặc cách giao tiếp), viết bằng tiếng Việt gạch đầu dòng:',
          `- Tên: ${name}, Phong cách: ${clipField(char.appearance.overallVibe, 60)}`,
          `- Nét tính cách: ${clipField(char.personality.prominentTraits || char.personality.strengths, 180)}`,
          `- Sở thích: ${clipField(char.personality.likes, 140)}`,
        ].join('\n');
    }
  }

  async generateSuggestion(
    playerId: string,
    task: AIWriterTaskType,
    character: WizardCharacter,
    options?: {
      abortSignal?: AbortSignal;
      userConfirmedRetry?: boolean;
    }
  ): Promise<AIResponseResult> {
    const prompt = this.buildMinimalPrompt(task, character);

    return this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId,
        priority: 'high',
        maxOutputTokens: 420,
        temperature: 0.7,
        skipCache: false,
      },
      {
        externalAbortSignal: options?.abortSignal,
        userConfirmedRetry: options?.userConfirmedRetry ?? true,
      }
    );
  }
}
