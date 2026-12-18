import type { ClassifiedError } from '../types/worldEngine';

interface GeminiCandidatePart {
  text?: unknown;
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiCandidatePart[];
    role?: string;
  };
  finishReason?: string;
}

interface GeminiResponseJson {
  candidates?: GeminiCandidate[];
  promptFeedback?: {
    blockReason?: string;
  };
}

export interface ValidatedAIContent {
  ok: boolean;
  text: string;
  finishReason: string | null;
  error?: ClassifiedError;
}

/**
 * Kiểm tra phản hồi thực tế từ Gemini.
 * Tuyệt đối không xem HTTP 200 là mặc định thành công.
 */
export function validateGeminiResponseBody(rawBody: string): ValidatedAIContent {
  if (!rawBody || rawBody.trim().length === 0) {
    return {
      ok: false,
      text: '',
      finishReason: null,
      error: {
        category: 'EMPTY_RESPONSE',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: false,
        userTitle: 'Phản hồi AI bị rỗng',
        userMessage: 'Máy chủ phản hồi mã 200 nhưng không có nội dung dữ liệu trả về.',
      },
    };
  }

  let parsed: GeminiResponseJson;
  try {
    parsed = JSON.parse(rawBody) as GeminiResponseJson;
  } catch {
    return {
      ok: false,
      text: '',
      finishReason: null,
      error: {
        category: 'INVALID_JSON',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: false,
        userTitle: 'Dữ liệu phản hồi sai cấu trúc JSON',
        userMessage:
          'Không thể giải mã JSON từ phản hồi của Gemini. Hệ thống không tự bịa nội dung thay thế.',
      },
    };
  }

  const blockReason = parsed.promptFeedback?.blockReason;
  if (blockReason) {
    return {
      ok: false,
      text: '',
      finishReason: blockReason,
      error: {
        category: 'SAFETY_BLOCKED',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Nội dung bị chặn bởi bộ lọc an toàn',
        userMessage: `Yêu cầu bị chặn bởi chính sách an toàn của Gemini (${blockReason}).`,
      },
    };
  }

  if (!Array.isArray(parsed.candidates) || parsed.candidates.length === 0) {
    return {
      ok: false,
      text: '',
      finishReason: null,
      error: {
        category: 'MISSING_CANDIDATES',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: false,
        userTitle: 'Phản hồi thiếu dữ liệu candidates',
        userMessage:
          'Gemini không trả về phương án trả lời nào (candidates rỗng hoặc bị thiếu).',
      },
    };
  }

  const firstCandidate = parsed.candidates[0];
  const finishReason = firstCandidate?.finishReason ?? null;

  if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT' || finishReason === 'BLOCKLIST') {
    return {
      ok: false,
      text: '',
      finishReason,
      error: {
        category: 'SAFETY_BLOCKED',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Phản hồi bị chặn bởi chính sách an toàn (SAFETY)',
        userMessage: `Gemini đã ngừng trả lời do chính sách an toàn (${finishReason}).`,
      },
    };
  }

  if (!firstCandidate?.content || !Array.isArray(firstCandidate.content.parts) || firstCandidate.content.parts.length === 0) {
    if (finishReason === 'MAX_TOKENS') {
      return {
        ok: false,
        text: '',
        finishReason,
        error: {
          category: 'MAX_TOKENS',
          httpStatus: 200,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: 'Vượt giới hạn token đầu ra (MAX_TOKENS)',
          userMessage:
            'Phản hồi bị cắt do chạm giới hạn token trước khi tạo được nội dung hoàn chỉnh.',
        },
      };
    }

    return {
      ok: false,
      text: '',
      finishReason,
      error: {
        category: 'MISSING_CONTENT',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: false,
        userTitle: 'Phản hồi thiếu cấu trúc content/parts',
        userMessage:
          'Cấu trúc phản hồi của Gemini thiếu trường content hoặc parts.',
      },
    };
  }

  const text = firstCandidate.content.parts
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();

  if (text.length === 0) {
    if (finishReason === 'MAX_TOKENS') {
      return {
        ok: false,
        text: '',
        finishReason,
        error: {
          category: 'MAX_TOKENS',
          httpStatus: 200,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: 'Phản hồi chạm giới hạn MAX_TOKENS',
          userMessage:
            'AI chạm giới hạn token đầu ra mà chưa xuất được văn bản hợp lệ.',
        },
      };
    }

    return {
      ok: false,
      text: '',
      finishReason,
      error: {
        category: 'EMPTY_RESPONSE',
        httpStatus: 200,
        retryable: false,
        requiresUserConfirmation: false,
        userTitle: 'Nội dung văn bản từ AI bị rỗng',
        userMessage:
          'Gemini trả về cấu trúc hợp lệ nhưng nội dung văn bản thực tế bị rỗng.',
      },
    };
  }

  return {
    ok: true,
    text,
    finishReason,
  };
}
