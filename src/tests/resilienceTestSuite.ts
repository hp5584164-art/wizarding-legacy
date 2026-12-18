import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type {
  AITransportFn,
  SimulatedTestResult,
  TransportRequest,
  TransportResponse,
} from '../types/worldEngine';

function createMemoryKeyStore(initialKey?: string): KeyStoreBackend {
  const map = new Map<string, string>();
  if (initialKey) {
    map.set(GAME_CONFIG.STORAGE_KEY, initialKey);
  }
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

function makeMockResponse(
  status: number,
  bodyText: string,
  headersMap: Record<string, string> = {}
): TransportResponse {
  const normalizedHeaders = new Map<string, string>();
  Object.entries(headersMap).forEach(([k, v]) => {
    normalizedHeaders.set(k.toLowerCase(), v);
  });
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name: string): string | null {
        return normalizedHeaders.get(name.toLowerCase()) ?? null;
      },
    },
    text: async () => bodyText,
  };
}

function makeValidGeminiJson(text: string, finishReason = 'STOP'): string {
  return JSON.stringify({
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ text }],
        },
        finishReason,
      },
    ],
  });
}

function createIsolatedEngine(initialSavedKey?: string): {
  engine: WorldEngine;
  keyStore: KeyStoreBackend;
} {
  const keyStore = createMemoryKeyStore(initialSavedKey);
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, keyStore);
  const storageAdapter = new MemoryStorageAdapter();
  const engine = new WorldEngine({
    storageAdapter,
    apiKeyManager,
  });
  return { engine, keyStore };
}

interface TestCaseDefinition {
  id: string;
  name: string;
  category: string;
  run: () => Promise<string>;
}

const VALID_SAMPLE_KEY = 'AIzaSyTestSimulatedKey1234567890ABCD';

function buildTestDefinitions(): TestCaseDefinition[] {
  return [
    {
      id: 'valid_key',
      name: '1. API key hợp lệ',
      category: 'Xác thực BYOK',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        let headerHadKey = false;
        let urlHadKey = false;

        engine.aiManager.setTransport(async (req: TransportRequest) => {
          calls += 1;
          headerHadKey = req.headers['x-goog-api-key'] === VALID_SAMPLE_KEY;
          urlHadKey = req.url.includes(VALID_SAMPLE_KEY);
          return makeMockResponse(
            200,
            makeValidGeminiJson('Cổng phép thuật đã sẵn sàng.')
          );
        });

        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (!res.ok || engine.getSnapshot().systemState !== 'AI_CONNECTION_READY') {
          throw new Error('Không chuyển sang AI_CONNECTION_READY khi phản hồi hợp lệ.');
        }
        if (!headerHadKey || urlHadKey) {
          throw new Error('API Key phải đi qua header và không được nằm trong URL.');
        }
        if (engine.apiKeyManager.loadApiKey() !== VALID_SAMPLE_KEY) {
          throw new Error('API Key hợp lệ chưa được lưu sau kết nối thành công.');
        }
        return `Thành công (${calls} lượt gọi, khóa truyền qua header an toàn).`;
      },
    },
    {
      id: 'invalid_key',
      name: '2. API key sai định dạng / bị từ chối',
      category: 'Xác thực BYOK',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(
            400,
            JSON.stringify({ error: { code: 400, message: 'API key not valid.' } })
          );
        });

        const shortRes = await engine.connectWithApiKey('short_key');
        if (shortRes.ok || calls !== 0) {
          throw new Error('Khóa quá ngắn phải bị chặn trước khi gọi API.');
        }

        const rejectedRes = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (rejectedRes.ok || engine.apiKeyManager.loadApiKey() !== null) {
          throw new Error('Không được phép lưu API Key khi kết nối thất bại.');
        }
        return 'Đã chặn khóa sai và không lưu khóa lỗi.';
      },
    },
    {
      id: 'missing_key',
      name: '3. Không có API key',
      category: 'Xác thực BYOK',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(200, makeValidGeminiJson('ok'));
        });

        const res = await engine.connectWithApiKey('   ');
        if (res.ok || calls !== 0 || engine.getSnapshot().systemState !== 'CONNECTION_ERROR') {
          throw new Error('Thiếu API Key nhưng vẫn gọi transport hoặc không báo lỗi.');
        }
        return 'Từ chối ngay trước khi gọi Gemini (0 lượt gọi mạng).';
      },
    },
    {
      id: 'gemini_503',
      name: '4. Gemini trả lỗi 503 (backoff & giới hạn retry)',
      category: 'Phục hồi lỗi 503',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(503, JSON.stringify({ error: { message: 'Service Unavailable' } }));
        });

        const startedAt = Date.now();
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        const elapsed = Date.now() - startedAt;

        if (res.ok) {
          throw new Error('Không được giả vờ thành công khi 503 liên tiếp.');
        }
        if (calls !== 3) {
          throw new Error(`Kỳ vọng đúng 3 lần thử (1 + 2 retry), thực tế là ${calls}.`);
        }
        if (elapsed < 2500) {
          throw new Error(`Backoff quá nhanh (${elapsed}ms), chưa chờ theo 1s + 2s.`);
        }
        if (engine.getSnapshot().systemState !== 'CONNECTION_ERROR') {
          throw new Error('Trạng thái sau khi hết retry phải về CONNECTION_ERROR.');
        }
        return `Thử tối đa 3 lần trong ${elapsed}ms rồi dừng an toàn.`;
      },
    },
    {
      id: 'gemini_503_recovery',
      name: '5. Gemini lỗi 503 rồi tự phục hồi thành công',
      category: 'Phục hồi lỗi 503',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          if (calls === 1) {
            return makeMockResponse(503, '{"error":{"message":"Overloaded"}}', {
              'Retry-After': '1',
            });
          }
          return makeMockResponse(200, makeValidGeminiJson('Cổng phép thuật đã sẵn sàng.'));
        });

        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (!res.ok || calls !== 2) {
          throw new Error(`Phục hồi thất bại (calls=${calls}).`);
        }
        return 'Tự phục hồi ở lần thử lại thứ 2 (tôn trọng Retry-After).';
      },
    },
    {
      id: 'gemini_429',
      name: '6. Gemini trả lỗi 429 (phân loại RPM/RPD, không retry mù)',
      category: 'Quản lý Quota 429',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(
            429,
            JSON.stringify({
              error: {
                code: 429,
                status: 'RESOURCE_EXHAUSTED',
                message: 'Quota exceeded for quota metric RequestsPerMinute',
              },
            }),
            { 'Retry-After': '30' }
          );
        });

        const res = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Kiểm tra RPM',
          playerId: engine.dataManager.getActivePlayerId(),
        });

        if (res.ok || calls !== 1) {
          throw new Error(`Lỗi 429 không được tự retry (calls=${calls}).`);
        }
        if (res.error?.quotaType !== 'RPM' || !engine.aiManager.isQuotaPaused()) {
          throw new Error('Chưa phân loại đúng RPM hoặc chưa tạm dừng chờ xác nhận người chơi.');
        }

        // Yêu cầu tiếp theo chưa được người chơi xác nhận phải bị chặn tại AIManager
        const blockedRes = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Gọi tự động sau 429',
          playerId: engine.dataManager.getActivePlayerId(),
        });
        if (blockedRes.ok || calls !== 1 || blockedRes.error?.category !== 'QUOTA_PAUSED') {
          throw new Error('Đã gọi AI khi người chơi chưa xác nhận sau lỗi 429.');
        }
        return 'Nhận diện đúng RPM, 0 auto-retry, khóa gọi lại tới khi xác nhận.';
      },
    },
    {
      id: 'gemini_401',
      name: '7. Gemini trả lỗi 401',
      category: 'Phân loại lỗi HTTP',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(401, '{"error":{"message":"Unauthorized"}}');
        });
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || calls !== 1 || res.error?.category !== 'AUTH_ERROR') {
          throw new Error('Xử lý 401 sai kỳ vọng.');
        }
        return 'Phân loại AUTH_ERROR, không retry.';
      },
    },
    {
      id: 'gemini_403',
      name: '8. Gemini trả lỗi 403',
      category: 'Phân loại lỗi HTTP',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(403, '{"error":{"message":"Permission denied"}}');
        });
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || calls !== 1 || res.error?.category !== 'PERMISSION_ERROR') {
          throw new Error('Xử lý 403 sai kỳ vọng.');
        }
        return 'Phân loại PERMISSION_ERROR, không retry.';
      },
    },
    {
      id: 'gemini_400',
      name: '9. Gemini trả lỗi 400',
      category: 'Phân loại lỗi HTTP',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(400, '{"error":{"message":"Invalid argument"}}');
        });
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || calls !== 1 || res.error?.category !== 'BAD_REQUEST') {
          throw new Error('Xử lý 400 sai kỳ vọng.');
        }
        return 'Phân loại BAD_REQUEST, không retry.';
      },
    },
    {
      id: 'network_offline',
      name: '10. Mạng bị ngắt',
      category: 'Sự cố mạng & Timeout',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          throw new TypeError('Failed to fetch');
        });
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || calls !== 3 || res.error?.category !== 'NETWORK_ERROR') {
          throw new Error(`Xử lý mất mạng sai (calls=${calls}, cat=${res.error?.category}).`);
        }
        return 'Thử lại tối đa 2 lần khi mất mạng rồi dừng an toàn.';
      },
    },
    {
      id: 'request_timeout',
      name: '11. Request timeout',
      category: 'Sự cố mạng & Timeout',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(
          (req) =>
            new Promise((_resolve, reject) => {
              calls += 1;
              req.signal.addEventListener('abort', () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
              });
            })
        );

        const res = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Tác vụ treo',
          playerId: engine.dataManager.getActivePlayerId(),
          timeoutMs: 1000,
        });

        if (res.ok || res.error?.category !== 'TIMEOUT' || calls !== 3) {
          throw new Error(`Timeout xử lý chưa đúng (calls=${calls}, cat=${res.error?.category}).`);
        }
        return 'AbortController ngắt đúng hạn (1s/lượt), không treo giao diện.';
      },
    },
    {
      id: 'empty_response',
      name: '12. AI trả nội dung rỗng (dù HTTP 200)',
      category: 'Kiểm tra phản hồi AI',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        engine.aiManager.setTransport(async () =>
          makeMockResponse(200, makeValidGeminiJson('   '))
        );
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || res.error?.category !== 'EMPTY_RESPONSE') {
          throw new Error('Không được xem HTTP 200 có text rỗng là thành công.');
        }
        return 'Phát hiện EMPTY_RESPONSE và từ chối lưu khóa.';
      },
    },
    {
      id: 'invalid_json',
      name: '13. AI trả JSON sai cấu trúc',
      category: 'Kiểm tra phản hồi AI',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        engine.aiManager.setTransport(async () =>
          makeMockResponse(200, '{ broken_json_payload ')
        );
        const res = await engine.connectWithApiKey(VALID_SAMPLE_KEY);
        if (res.ok || res.error?.category !== 'INVALID_JSON') {
          throw new Error('Không phát hiện JSON lỗi.');
        }
        return 'Phát hiện INVALID_JSON và không bịa nội dung thay thế.';
      },
    },
    {
      id: 'rapid_button_clicks',
      name: '14. Người dùng bấm nút liên tục',
      category: 'Hàng đợi & Chống trùng',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(
          () =>
            new Promise((resolve) => {
              calls += 1;
              setTimeout(() => {
                resolve(makeMockResponse(200, makeValidGeminiJson('Cổng phép thuật đã sẵn sàng.')));
              }, 80);
            })
        );

        const p1 = engine.connectWithApiKey(VALID_SAMPLE_KEY);
        const p2 = engine.connectWithApiKey(VALID_SAMPLE_KEY);
        const p3 = engine.connectWithApiKey(VALID_SAMPLE_KEY);
        const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

        if (!r1.ok || r2.ok || r3.ok || calls !== 1) {
          throw new Error(`Chặn bấm liên tục thất bại (calls=${calls}).`);
        }
        return 'Chỉ 1 lượt gọi được phép chạy, 2 lượt bấm nhồi bị chặn.';
      },
    },
    {
      id: 'duplicate_concurrent_requests',
      name: '15. Hai yêu cầu giống nhau cùng được gửi',
      category: 'Hàng đợi & Chống trùng',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(
          () =>
            new Promise((resolve) => {
              calls += 1;
              setTimeout(() => {
                resolve(makeMockResponse(200, makeValidGeminiJson('Kết quả chung')));
              }, 80);
            })
        );

        const pid = engine.dataManager.getActivePlayerId();
        const [r1, r2] = await Promise.all([
          engine.aiManager.execute({
            taskType: 'standard_ai',
            prompt: 'Mô tả Đại Sảnh Đường',
            playerId: pid,
          }),
          engine.aiManager.execute({
            taskType: 'standard_ai',
            prompt: 'Mô tả Đại Sảnh Đường',
            playerId: pid,
          }),
        ]);

        if (!r1.ok || !r2.ok || calls !== 1 || !r2.deduplicated) {
          throw new Error(`Deduplicate thất bại (calls=${calls}, dedup=${r2.deduplicated}).`);
        }
        return 'Gộp yêu cầu trùng lặp thành công (1 lượt gọi API thực tế).';
      },
    },
    {
      id: 'page_reload_persistence',
      name: '16. Tải lại trang (nhận diện khóa, không tự gọi AI)',
      category: 'Vòng đời & Lưu trữ',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        let calls = 0;
        engine.aiManager.setTransport(async () => {
          calls += 1;
          return makeMockResponse(200, makeValidGeminiJson('ok'));
        });

        const snap = await engine.initialize();
        if (snap.systemState !== 'API_KEY_SAVED' || !snap.hasSavedKey || calls !== 0) {
          throw new Error(
            `Trạng thái sau reload sai (state=${snap.systemState}, calls=${calls}).`
          );
        }
        return 'Nhận diện khóa đã lưu (API_KEY_SAVED) với 0 lượt gọi AI tự động.';
      },
    },
    {
      id: 'delete_api_key',
      name: '17. Người dùng xóa API key',
      category: 'Vòng đời & Lưu trữ',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        await engine.initialize();
        const del = engine.deleteSavedApiKey();
        const snap = engine.getSnapshot();
        if (!del.ok || snap.hasSavedKey || snap.systemState !== 'NO_API_KEY') {
          throw new Error('Xóa API Key chưa làm sạch trạng thái hoặc bộ nhớ.');
        }
        return 'Đã xóa khóa ngay lập tức và đưa hệ thống về NO_API_KEY.';
      },
    },
    {
      id: 'user_abort_request',
      name: '18. Người dùng hủy yêu cầu đang chạy',
      category: 'Hủy tác vụ',
      run: async () => {
        const { engine } = createIsolatedEngine();
        await engine.initialize();
        let calls = 0;
        engine.aiManager.setTransport(
          (req) =>
            new Promise((_resolve, reject) => {
              calls += 1;
              req.signal.addEventListener('abort', () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
              });
            })
        );

        const promise = engine.connectWithApiKey(VALID_SAMPLE_KEY);
        setTimeout(() => {
          engine.cancelActiveConnection();
        }, 40);

        const res = await promise;
        if (res.ok || !res.aborted || calls !== 1) {
          throw new Error(`Hủy yêu cầu không sạch (aborted=${res.aborted}, calls=${calls}).`);
        }
        return 'Hủy tức thời qua AbortController, không retry sau khi hủy.';
      },
    },
    {
      id: 'safety_and_max_tokens',
      name: '19. Phân biệt lỗi SAFETY & MAX_TOKENS + Cache + Phân tách người chơi',
      category: 'Mở rộng World Engine',
      run: async () => {
        const { engine } = createIsolatedEngine(VALID_SAMPLE_KEY);
        await engine.initialize();

        // Kiểm tra SAFETY & MAX_TOKENS
        engine.aiManager.setTransport(async () =>
          makeMockResponse(200, JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }))
        );
        const safetyRes = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Thử safety',
          playerId: 'player_A',
        });
        if (safetyRes.error?.category !== 'SAFETY_BLOCKED') {
          throw new Error('Không phân biệt được SAFETY.');
        }

        engine.aiManager.setTransport(async () =>
          makeMockResponse(200, JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS' }] }))
        );
        const maxTokRes = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Thử max tokens',
          playerId: 'player_A',
        });
        if (maxTokRes.error?.category !== 'MAX_TOKENS') {
          throw new Error('Không phân biệt được MAX_TOKENS.');
        }

        // Kiểm tra Cache phân tách theo playerId
        let liveCalls = 0;
        engine.aiManager.setTransport(async () => {
          liveCalls += 1;
          return makeMockResponse(200, makeValidGeminiJson('Thư viện yên tĩnh.'));
        });
        const rA1 = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Xem thư viện',
          playerId: 'player_A',
        });
        const rA2 = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Xem thư viện',
          playerId: 'player_A',
        });
        const rB1 = await engine.aiManager.execute({
          taskType: 'standard_ai',
          prompt: 'Xem thư viện',
          playerId: 'player_B',
        });
        if (!rA1.ok || !rA2.fromCache || rB1.fromCache || liveCalls !== 2) {
          throw new Error('Cache hoặc phân tách người chơi hoạt động chưa đúng.');
        }

        // Kiểm tra DataManager chặn ghi đè chéo người chơi
        const crossWrite = await engine.dataManager.saveScopedData(
          'player_A',
          'player_B',
          'journal',
          { note: 'hack' }
        );
        if (crossWrite.ok) {
          throw new Error('DataManager không chặn được ghi chéo dữ liệu người chơi.');
        }

        // Kiểm tra MemoryManager giữ sự thật lâu dài
        engine.memoryManager.addLongTermFact('player_A', 'Đũa phép lõi lông phượng hoàng', 'critical');
        for (let i = 0; i < 15; i += 1) {
          engine.memoryManager.addRecentEvent('player_A', `Sự kiện thường nhật số ${i} tại hành lang đá cổ.`);
        }
        const mem = engine.memoryManager.buildContextForPrompt('player_A', { maxInputTokens: 120 });
        if (!mem.compiledContext.includes('Đũa phép lõi lông phượng hoàng')) {
          throw new Error('MemoryManager đã làm mất sự thật quan trọng lâu dài.');
        }

        return 'Đạt đủ SAFETY, MAX_TOKENS, Cache cô lập, DataManager & MemoryManager.';
      },
    },
  ];
}

export class ResilienceTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return buildTestDefinitions().map((def) => ({
      id: def.id,
      name: def.name,
      category: def.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy kiểm thử.',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const definitions = buildTestDefinitions();
    const results: SimulatedTestResult[] = definitions.map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Đang chờ...',
    }));

    if (onProgress) {
      onProgress([...results]);
    }

    for (let i = 0; i < definitions.length; i += 1) {
      const def = definitions[i];
      const start = Date.now();
      try {
        const detail = await def.run();
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'passed',
          durationMs: Date.now() - start,
          detail,
        };
      } catch (err) {
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'failed',
          durationMs: Date.now() - start,
          detail: err instanceof Error ? err.message : 'Thất bại không xác định.',
        };
      }

      if (onProgress) {
        onProgress([...results]);
      }
    }

    return results;
  }
}
