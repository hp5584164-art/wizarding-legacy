import { GAME_CONFIG } from '../config/systemConfig';
import type {
  AIProviderId,
  AITransportFn,
  TransportRequest,
  TransportResponse,
} from '../types/worldEngine';

export interface ProviderBuildParams {
  prompt: string;
  apiKey: string;
  maxOutputTokens: number;
  temperature?: number;
  stream?: boolean;
}

export interface AIProviderAdapter {
  readonly providerId: AIProviderId;
  readonly model: string;
  buildRequest(params: ProviderBuildParams, signal: AbortSignal): TransportRequest;
}

/**
 * Transport mặc định dùng fetch() trực tiếp từ trình duyệt.
 * Có thể thay thế bằng Mock Transport trong chế độ kiểm thử mô phỏng.
 */
export const browserFetchTransport: AITransportFn = async (
  req: TransportRequest
): Promise<TransportResponse> => {
  const response = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    signal: req.signal,
  });
  return {
    status: response.status,
    ok: response.ok,
    headers: {
      get(name: string): string | null {
        return response.headers.get(name);
      },
    },
    text: () => response.text(),
    body: response.body,
  };
};

/**
 * Adapter chính thức cho Google Gemini Developer API (gemini-2.5-flash).
 * - Gửi API Key qua header x-goog-api-key (không bao giờ đưa vào URL).
 * - Hỗ trợ cả generateContent và streamGenerateContent?alt=sse.
 */
export class GeminiProviderAdapter implements AIProviderAdapter {
  readonly providerId: AIProviderId = GAME_CONFIG.API_PROVIDER;
  readonly model: string = GAME_CONFIG.API_MODEL;

  buildRequest(params: ProviderBuildParams, signal: AbortSignal): TransportRequest {
    const url = params.stream
      ? GAME_CONFIG.API_STREAM_ENDPOINT
      : GAME_CONFIG.API_ENDPOINT;

    const generationConfig: Record<string, number> = {
      maxOutputTokens: params.maxOutputTokens,
    };
    if (typeof params.temperature === 'number') {
      generationConfig.temperature = params.temperature;
    }

    return {
      url,
      method: 'POST',
      headers: {
        'x-goog-api-key': params.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: params.prompt }],
          },
        ],
        generationConfig,
      }),
      signal,
    };
  }
}

export class ProviderRegistry {
  private readonly adapters = new Map<AIProviderId, AIProviderAdapter>();

  constructor() {
    this.register(new GeminiProviderAdapter());
  }

  register(adapter: AIProviderAdapter): void {
    this.adapters.set(adapter.providerId, adapter);
  }

  get(providerId: AIProviderId): AIProviderAdapter | null {
    return this.adapters.get(providerId) ?? null;
  }
}
