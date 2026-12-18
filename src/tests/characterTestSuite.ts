import {
  buildPublicProfile,
  createEmptyDraft,
  validateCharacterName,
  validateCompleteCharacter,
} from '../character/characterManager';
import { applyRandomizationToDraft } from '../character/characterRandomizer';
import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type {
  SimulatedTestResult,
  TransportResponse,
} from '../types/worldEngine';

const SAMPLE_KEY = 'AIzaSyTestCharacterSuite1234567890ABCD';

function createMemoryKeyStore(initialKey?: string): KeyStoreBackend {
  const map = new Map<string, string>();
  if (initialKey) {
    map.set(GAME_CONFIG.STORAGE_KEY, initialKey);
  }
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function mockResponse(status: number, body: string): TransportResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => body,
  };
}

function makeIsolatedEnv(sharedStorage?: MemoryStorageAdapter) {
  const storage = sharedStorage ?? new MemoryStorageAdapter();
  const keyStore = createMemoryKeyStore(SAMPLE_KEY);
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, keyStore);
  const engine = new WorldEngine({ storageAdapter: storage, apiKeyManager });
  return { engine, storage };
}

interface CharTestCase {
  id: string;
  name: string;
  category: string;
  run: () => Promise<string>;
}

function buildValidDraft(playerId: string, name = 'Minh Khuê Trần') {
  const draft = createEmptyDraft(playerId);
  draft.data.identity.fullName = name;
  draft.data.identity.nickname = 'Ánh Sao';
  draft.data.identity.birthDate = '2012-09-14';
  draft.data.identity.startingAge = 11;
  draft.data.background.familyNote =
    'Lớn lên trong gia đình làm nghề đóng sách cổ ở phố đèn lồng.';
  draft.data.personality.prominentTraits = 'Điềm đạm, ham đọc sách, tinh tế';
  draft.data.secrets.personalSecret = {
    text: 'Thỉnh thoảng nhìn thấy ánh sáng xanh quanh những trang sách cổ.',
    privacyLevel: 'owner_only',
  };
  return draft;
}

function buildCharacterTestDefinitions(): CharTestCase[] {
  return [
    {
      id: 'char_create_new',
      name: 'C1. Tạo nhân vật mới hoàn chỉnh (ID duy nhất khác tên)',
      category: 'Danh tính & Tạo mới',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const draft = buildValidDraft(pid, 'Minh Khuê Trần');

        const res = await engine.characterManager.finalizeCharacter(pid, draft);
        if (!res.ok || !res.data) {
          throw new Error(res.error || 'Không thể tạo nhân vật.');
        }
        if (
          res.data.identity.characterId === res.data.identity.fullName ||
          !res.data.identity.characterId.startsWith('char_')
        ) {
          throw new Error('Character ID không hợp lệ hoặc đang dùng tên làm ID.');
        }
        if (res.data.identity.status !== 'active' || res.data.history.length !== 1) {
          throw new Error('Trạng thái hoặc lịch sử khởi tạo không khớp.');
        }
        return `Tạo thành công với ID ${res.data.identity.characterId}.`;
      },
    },
    {
      id: 'char_invalid_name',
      name: 'C2. Nhập tên không hợp lệ',
      category: 'Kiểm tra dữ liệu',
      run: async () => {
        const c1 = validateCharacterName(' ');
        const c2 = validateCharacterName('A');
        const c3 = validateCharacterName('<script>alert(1)</script>');
        if (c1.valid || c2.valid || c3.valid) {
          throw new Error('Tên rỗng, quá ngắn hoặc chứa ký tự đặc biệt vẫn qua kiểm tra.');
        }
        return 'Từ chối chính xác tên rỗng, < 2 ký tự và ký tự đặc biệt.';
      },
    },
    {
      id: 'char_missing_required',
      name: 'C3. Thiếu dữ liệu bắt buộc',
      category: 'Kiểm tra dữ liệu',
      run: async () => {
        const draft = createEmptyDraft('player_test');
        draft.data.identity.fullName = 'Hợp Lệ';
        const val = validateCompleteCharacter(draft.data);
        if (val.valid || val.errors.length < 3) {
          throw new Error('Không phát hiện đủ các trường bắt buộc còn thiếu.');
        }
        return `Bắt được ${val.errors.length} trường bắt buộc còn thiếu.`;
      },
    },
    {
      id: 'char_seeded_random',
      name: 'C4. Tạo nhân vật bằng lựa chọn ngẫu nhiên theo Seed tái lập',
      category: 'Ngẫu nhiên & Seed',
      run: async () => {
        const d1 = applyRandomizationToDraft(
          createEmptyDraft('p1'),
          'full_unlocked',
          'SEED-WL-2026'
        );
        const d2 = applyRandomizationToDraft(
          createEmptyDraft('p1'),
          'full_unlocked',
          'SEED-WL-2026'
        );
        if (
          d1.data.identity.fullName !== d2.data.identity.fullName ||
          d1.data.appearance.hairStyle !== d2.data.appearance.hairStyle ||
          d1.data.background.magicLineage !== d2.data.background.magicLineage
        ) {
          throw new Error('Cùng 1 Seed nhưng kết quả ngẫu nhiên không tái lập giống nhau.');
        }
        return `Tái lập chính xác nhân vật "${d1.data.identity.fullName}" với cùng Seed.`;
      },
    },
    {
      id: 'char_edit_random_and_lock',
      name: 'C5. Chỉnh sửa kết quả ngẫu nhiên & bảo vệ mục đã khóa',
      category: 'Ngẫu nhiên & Seed',
      run: async () => {
        const base = createEmptyDraft('p1');
        base.data.identity.fullName = 'Tên Người Chơi Chọn';
        base.lockedSections.identity = true;

        const next = applyRandomizationToDraft(base, 'full_unlocked', 'SEED-999');
        if (next.data.identity.fullName !== 'Tên Người Chơi Chọn') {
          throw new Error('Bộ ngẫu nhiên đã ghi đè phần Danh tính người chơi đã khóa.');
        }
        if (!next.data.background.familyNote || !next.data.personality.prominentTraits) {
          throw new Error('Các phần chưa khóa chưa được sinh dữ liệu.');
        }
        return 'Giữ nguyên tuyệt đối phần đã khóa và sinh đầy đủ các phần còn lại.';
      },
    },
    {
      id: 'char_save_draft',
      name: 'C6. Lưu bản nháp (không tốn quota AI)',
      category: 'Bản nháp & Khôi phục',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        let aiCalls = 0;
        engine.aiManager.setTransport(async () => {
          aiCalls += 1;
          return mockResponse(200, '{}');
        });

        const pid = engine.dataManager.getActivePlayerId();
        const draft = createEmptyDraft(pid);
        draft.currentStep = 3;
        draft.data.identity.fullName = 'Bản Nháp Dở Dang';

        const saved = await engine.characterManager.saveDraft(pid, draft);
        if (!saved.ok || aiCalls !== 0) {
          throw new Error('Lưu bản nháp thất bại hoặc đã gọi AI trái phép.');
        }
        return 'Lưu bản nháp thành công ở Bước 4 với 0 lượt gọi AI.';
      },
    },
    {
      id: 'char_reload_resume_draft',
      name: 'C7. Tải lại trang và tiếp tục bản nháp',
      category: 'Bản nháp & Khôi phục',
      run: async () => {
        const sharedStorage = new MemoryStorageAdapter();
        const env1 = makeIsolatedEnv(sharedStorage);
        await env1.engine.initialize();
        const pid = env1.engine.dataManager.getActivePlayerId();

        const draft = createEmptyDraft(pid);
        draft.currentStep = 4;
        draft.data.identity.fullName = 'Lâm Phong Nguyễn';
        await env1.engine.characterManager.saveDraft(pid, draft);

        // Mô phỏng tải lại trang với WorldEngine mới dùng cùng StorageAdapter
        const env2 = makeIsolatedEnv(sharedStorage);
        await env2.engine.initialize();
        const pidAfterReload = env2.engine.dataManager.getActivePlayerId();
        const loaded = await env2.engine.characterManager.loadDraft(
          pidAfterReload,
          pidAfterReload
        );

        if (
          !loaded.ok ||
          !loaded.data ||
          loaded.data.currentStep !== 4 ||
          loaded.data.data.identity.fullName !== 'Lâm Phong Nguyễn'
        ) {
          throw new Error('Không khôi phục được đúng bước và dữ liệu bản nháp sau reload.');
        }
        return 'Khôi phục đúng Bước 5 và tên nhân vật sau khi tải lại.';
      },
    },
    {
      id: 'char_multi_characters',
      name: 'C8 & C9. Hoàn tất và tạo nhiều nhân vật cho cùng 1 người chơi',
      category: 'Quản lý hồ sơ',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();

        const r1 = await engine.characterManager.finalizeCharacter(
          pid,
          buildValidDraft(pid, 'Phù Thủy Thứ Nhất')
        );
        const r2 = await engine.characterManager.finalizeCharacter(
          pid,
          buildValidDraft(pid, 'Phù Thủy Thứ Hai')
        );

        const list = await engine.characterManager.listCharacters(pid, pid);
        if (!r1.ok || !r2.ok || !list.ok || (list.data?.length ?? 0) !== 2) {
          throw new Error('Không lưu đủ 2 nhân vật độc lập.');
        }
        if (r1.data?.identity.characterId === r2.data?.identity.characterId) {
          throw new Error('Hai nhân vật bị trùng ID.');
        }
        return 'Tạo và lưu trữ thành công 2 nhân vật với ID riêng biệt.';
      },
    },
    {
      id: 'char_edit_and_history',
      name: 'C10. Chỉnh sửa hồ sơ & lưu lịch sử thay đổi',
      category: 'Quản lý hồ sơ',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const created = await engine.characterManager.finalizeCharacter(
          pid,
          buildValidDraft(pid, 'Hạ Băng Lê')
        );
        if (!created.ok || !created.data) throw new Error('Tạo thất bại');

        const updatedChar = JSON.parse(JSON.stringify(created.data));
        updatedChar.identity.nickname = 'Tuyết Nhỏ';

        const updated = await engine.characterManager.updateCharacter(
          pid,
          updatedChar,
          'updated_identity',
          'Đổi biệt danh thành Tuyết Nhỏ.'
        );
        if (!updated.ok || !updated.data || updated.data.history.length !== 2) {
          throw new Error('Chỉnh sửa không cập nhật được lịch sử.');
        }
        return 'Cập nhật hồ sơ và ghi nhận đủ 2 mốc lịch sử thay đổi.';
      },
    },
    {
      id: 'char_delete',
      name: 'C11. Xóa nhân vật',
      category: 'Quản lý hồ sơ',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const created = await engine.characterManager.finalizeCharacter(
          pid,
          buildValidDraft(pid, 'Nhân Vật Sắp Xóa')
        );
        if (!created.ok || !created.data) throw new Error('Tạo thất bại');

        const delRes = await engine.characterManager.deleteCharacter(
          pid,
          pid,
          created.data.identity.characterId
        );
        const list = await engine.characterManager.listCharacters(pid, pid);
        if (!delRes.ok || (list.data?.length ?? -1) !== 0) {
          throw new Error('Nhân vật chưa được xóa khỏi danh sách.');
        }
        return 'Xóa nhân vật sạch sẽ khỏi kho dữ liệu.';
      },
    },
    {
      id: 'char_ai_503_preserves_data',
      name: 'C12. AI Character Writer khi Gemini lỗi 503 (không mất dữ liệu)',
      category: 'AI Writer chịu lỗi',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const draft = buildValidDraft(pid);
        const originalBio = 'Tiểu sử tự viết của tôi không được phép mất.';
        draft.data.past.compiledBiography = originalBio;

        engine.aiManager.setTransport(async () =>
          mockResponse(503, '{"error":{"message":"Service unavailable"}}')
        );

        const aiRes = await engine.aiCharacterWriter.generateSuggestion(
          pid,
          'biography',
          draft.data
        );
        if (aiRes.ok || draft.data.past.compiledBiography !== originalBio) {
          throw new Error('Lỗi 503 đã làm hỏng hoặc ghi đè nội dung của người chơi.');
        }
        return 'Báo lỗi 503 an toàn, nội dung tự viết của người chơi còn nguyên 100%.';
      },
    },
    {
      id: 'char_ai_429_preserves_data',
      name: 'C13. AI Character Writer khi Gemini lỗi 429',
      category: 'AI Writer chịu lỗi',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const draft = buildValidDraft(pid);
        let calls = 0;

        engine.aiManager.setTransport(async () => {
          calls += 1;
          return mockResponse(
            429,
            '{"error":{"message":"Quota exceeded for RequestsPerMinute"}}'
          );
        });

        const aiRes = await engine.aiCharacterWriter.generateSuggestion(
          pid,
          'personality',
          draft.data
        );
        if (aiRes.ok || calls !== 1 || aiRes.error?.category !== 'QUOTA_EXCEEDED') {
          throw new Error('Không phân loại 429 hoặc tự retry liên tục.');
        }
        return 'Nhận diện 429 ngay sau 1 lượt gọi, bảo toàn dữ liệu nhập.';
      },
    },
    {
      id: 'char_ai_empty_response',
      name: 'C14. AI Character Writer khi Gemini trả nội dung rỗng',
      category: 'AI Writer chịu lỗi',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const draft = buildValidDraft(pid);

        engine.aiManager.setTransport(async () =>
          mockResponse(
            200,
            JSON.stringify({ candidates: [{ content: { parts: [{ text: '   ' }] } }] })
          )
        );

        const aiRes = await engine.aiCharacterWriter.generateSuggestion(
          pid,
          'family_context',
          draft.data
        );
        if (aiRes.ok || aiRes.error?.category !== 'EMPTY_RESPONSE') {
          throw new Error('Không chặn được phản hồi rỗng ở AI Character Writer.');
        }
        return 'Chặn EMPTY_RESPONSE chính xác, không tự bịa nội dung.';
      },
    },
    {
      id: 'char_offline_draft_safe',
      name: 'C15. Mất mạng khi đang tạo nhân vật (lưu nháp vẫn chạy)',
      category: 'Chịu lỗi ngoại tuyến',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const draft = buildValidDraft(pid);

        engine.aiManager.setTransport(async () => {
          throw new TypeError('Failed to fetch');
        });

        const aiRes = await engine.aiCharacterWriter.generateSuggestion(
          pid,
          'expand_memory',
          draft.data
        );
        const saveRes = await engine.characterManager.saveDraft(pid, draft);
        if (aiRes.ok || !saveRes.ok) {
          throw new Error('Mất mạng làm hỏng việc lưu bản nháp cục bộ.');
        }
        return 'AI báo lỗi mất mạng an toàn, lưu bản nháp cục bộ vẫn thành công.';
      },
    },
    {
      id: 'char_privacy_and_isolation',
      name: 'C16. Người chơi khác cố truy cập dữ liệu & ẩn bí mật riêng tư',
      category: 'Bảo mật & Phân quyền',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const ownerId = 'player_owner_A';
        const intruderId = 'player_intruder_B';

        const draft = buildValidDraft(ownerId, 'Chủ Nhân A');
        draft.data.secrets.personalSecret = {
          text: 'Bí mật tuyệt đối không được lộ ra ngoài',
          privacyLevel: 'owner_only',
        };
        const created = await engine.characterManager.finalizeCharacter(ownerId, draft);
        if (!created.ok || !created.data) throw new Error('Tạo nhân vật mẫu thất bại.');

        // 1. Thử đọc danh sách, đọc bản nháp, sửa, xóa bằng player_intruder_B
        const readList = await engine.characterManager.listCharacters(intruderId, ownerId);
        const readDraft = await engine.characterManager.loadDraft(intruderId, ownerId);
        const editTry = await engine.characterManager.updateCharacter(
          intruderId,
          created.data,
          'updated_identity',
          'Hack'
        );
        const delTry = await engine.characterManager.deleteCharacter(
          intruderId,
          ownerId,
          created.data.identity.characterId
        );

        if (readList.ok || readDraft.ok || editTry.ok || delTry.ok) {
          throw new Error('Người chơi khác đã vượt qua kiểm tra chủ sở hữu.');
        }

        // 2. Kiểm tra hồ sơ công khai không lộ bí mật owner_only
        const pub = buildPublicProfile(created.data);
        const pubJson = JSON.stringify(pub);
        if (pubJson.includes('Bí mật tuyệt đối không được lộ ra ngoài')) {
          throw new Error('Hồ sơ công khai làm rò rỉ bí mật owner_only.');
        }

        return 'Chặn hoàn toàn truy cập chéo người chơi và ẩn sạch bí mật khỏi hồ sơ công khai.';
      },
    },
  ];
}

export class CharacterTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return buildCharacterTestDefinitions().map((def) => ({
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
    const definitions = buildCharacterTestDefinitions();
    const results: SimulatedTestResult[] = definitions.map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Đang chờ...',
    }));

    if (onProgress) onProgress([...results]);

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
      if (onProgress) onProgress([...results]);
    }

    return results;
  }
}
