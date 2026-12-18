import { WorldEngine } from '../engine/worldEngine';
import {
  buildHallRecordFromWizardCharacter,
  createMemoryHallBackend,
  HALL_OF_PAST_LIVES_MAX_RECORDS,
  HALL_OF_PAST_LIVES_STORAGE_KEY,
  HallOfPastLivesStore,
} from '../pastLives/hallOfPastLivesStore';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import { createEmptyDraft } from '../character/characterManager';
import type { SimulatedTestResult } from '../types/worldEngine';

export type HallOfPastLivesProgressCallback = (results: SimulatedTestResult[]) => void;

const CASE_DEFS: Array<{ id: string; name: string }> = [
  {
    id: 'P16-01',
    name: 'Tử vong (HP <= 0) tự động ghi Sổ Tiền Kiếp (wl_past_lives) & 0 lượt gọi AI',
  },
  {
    id: 'P16-02',
    name: 'Hoàn thành hành trình (1991 & Hồ Sơ Phù Thủy) lưu đủ 9 trường gọn nhẹ',
  },
  {
    id: 'P16-03',
    name: 'Giới hạn tối đa 15 kiếp gần nhất trong wl_past_lives để bảo vệ bộ nhớ',
  },
  {
    id: 'P16-04',
    name: 'Khởi Đầu Kiếp Mới chỉ đặt lại kiếp hiện tại, giữ nguyên API Key & Sổ Tiền Kiếp',
  },
  {
    id: 'P16-05',
    name: 'Xóa từng bản ghi theo ID & chịu lỗi an toàn khi wl_past_lives rỗng/hỏng',
  },
];

export class HallOfPastLivesTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return CASE_DEFS.map((c) => ({
      id: c.id,
      name: c.name,
      category: 'Prompt 16 · Hall of Past Lives',
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa thực thi.',
    }));
  }

  private async createIsolatedEngine() {
    const adapter = new MemoryStorageAdapter();
    const engine = new WorldEngine({ storageAdapter: adapter });
    await engine.initialize();
    const playerId = engine.dataManager.getActivePlayerId();
    const hallBackend = createMemoryHallBackend();
    const hallStore = new HallOfPastLivesStore(hallBackend);
    return { engine, adapter, playerId, hallBackend, hallStore };
  }

  private async createStarterStudent(engine: WorldEngine, playerId: string) {
    const res = await engine.chronicles1991Engine.startNew1991Chronicle(playerId, {
      firstName: 'Thảo',
      lastName: 'Nguyên',
      gender: 'Nữ',
      pronouns: 'Tôi / Cô ấy',
      birthDate: '1980-08-21',
      skinTone: 'warm_ivory',
      hairColor: 'chestnut',
      hairStyle: 'long_waves',
      eyeColor: 'emerald',
      heightCategory: 'average',
      distinguishingMark: 'none',
      outfitStyle: 'academy_robe',
      hobbies: 'Đọc sách thảo dược',
      strengths: 'Bình tĩnh',
      weaknesses: 'Tò mò',
      bloodStatus: 'half_blood',
      wizardingTraditionNote: '',
      familySecret: 'Chiếc đồng hồ cát cũ của bà ngoại',
      economicBackground: 'comfortable',
      familyRelationsNote: 'Ấm áp',
      guardianName: 'Mẹ',
      pastBackground: 'Lớn lên gần rừng Yorkshire',
      personalSecret: 'Từng chữa lành một con cú bị thương',
      personalityAxes: { curiosity: 78, courage: 68, empathy: 75 },
    });
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'Không khởi tạo được học sinh 1991');
    }
    return res.data;
  }

  async runAll(onProgress?: HallOfPastLivesProgressCallback): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();

    const execute = async (idx: number, fn: () => Promise<string>) => {
      const start = Date.now();
      try {
        const detail = await fn();
        results[idx] = {
          ...results[idx],
          status: 'passed',
          durationMs: Math.max(1, Date.now() - start),
          detail,
        };
      } catch (err) {
        results[idx] = {
          ...results[idx],
          status: 'failed',
          durationMs: Math.max(1, Date.now() - start),
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress?.([...results]);
    };

    // P16-01: Tử vong HP <= 0 tự động ghi vào wl_past_lives & 0 AI call
    await execute(0, async () => {
      const { engine, playerId, hallBackend, hallStore } = await this.createIsolatedEngine();
      let save = await this.createStarterStudent(engine, playerId);

      // Kiểm tra tử vong qua applyVitalityChange
      const vitalRes = await engine.chronicles1991Engine.applyVitalityChange(
        playerId,
        save,
        -100,
        'Trúng lời nguyền chết chóc trong lúc kiểm tra hành lang cấm.',
        hallStore
      );
      if (!vitalRes.ok || !vitalRes.data || !vitalRes.data.lifeEnded || !vitalRes.data.hallRecord) {
        throw new Error('applyVitalityChange khi HP <= 0 không tự động khép lại kiếp sống.');
      }
      if (vitalRes.data.save.hp !== 0 || vitalRes.data.save.lifeStatus !== 'ENDED_DEATH') {
        throw new Error('Trạng thái HP/lifeStatus không cập nhật về tử vong.');
      }

      // Kiểm tra thêm đường SubmitFreeAction liều lĩnh gây tử vong HP <= 0
      const save2 = await this.createStarterStudent(engine, playerId);
      const freeRes = await engine.chronicles1991Engine.submitFreeAction(
        playerId,
        save2,
        'Tôi liều mình đỡ lời nguyền chết chóc trực diện',
        { allowAICall: false, hallStore }
      );
      if (!freeRes.ok || !freeRes.data || freeRes.data.save.hp !== 0) {
        throw new Error('Hành động liều lĩnh gây tử vong chưa đưa HP về 0.');
      }
      if (freeRes.data.usedAI) {
        throw new Error('Không được phép gọi AI khi xử lý ghi nhận Sổ Tiền Kiếp.');
      }

      const rawStored = hallBackend.getItem(HALL_OF_PAST_LIVES_STORAGE_KEY);
      const parsed = rawStored ? JSON.parse(rawStored) : [];
      if (!Array.isArray(parsed) || parsed.length !== 2) {
        throw new Error(`Kỳ vọng 2 bản ghi trong wl_past_lives, thực tế: ${parsed.length}`);
      }
      const r = parsed[0];
      const requiredKeys = [
        'id',
        'name',
        'house',
        'bloodStatus',
        'ageOrYear',
        'causeOfEnd',
        'highlights',
        'epitaph',
        'endedAt',
      ];
      for (const k of requiredKeys) {
        if (!(k in r)) throw new Error(`Thiếu trường bắt buộc "${k}" trong bản ghi wl_past_lives.`);
      }
      return `Đã ghi nhận tự động 2 ca tử vong (HP=0) vào wl_past_lives đủ 9 trường với 0 lượt gọi AI.`;
    });

    // P16-02: Hoàn thành hành trình (1991 & Hồ Sơ Phù Thủy)
    await execute(1, async () => {
      const { engine, playerId, hallStore } = await this.createIsolatedEngine();
      let save = await this.createStarterStudent(engine, playerId);
      save.student.houseId = 'ravenclaw';
      save.student.houseConfirmedBySorting = true;
      save.student.wandSummary = 'Gỗ liễu 11 inch, lõi lông đuôi kỳ lân';

      const concludeRes = await engine.chronicles1991Engine.concludeLife(playerId, save, {
        reasonKind: 'completed',
        causeOfEnd: 'Hoàn thành xuất sắc năm học đầu tiên tại Nhà Ravenclaw.',
        hallStore,
      });
      if (!concludeRes.ok || !concludeRes.data) {
        throw new Error('concludeLife (completed) thất bại.');
      }
      if (concludeRes.data.hallRecord.house !== 'Ravenclaw') {
        throw new Error(`Sai tên Nhà trong bản ghi: ${concludeRes.data.hallRecord.house}`);
      }
      if (concludeRes.data.hallRecord.bloodStatus !== 'Phù thủy lai') {
        throw new Error(`Sai dòng máu: ${concludeRes.data.hallRecord.bloodStatus}`);
      }

      // Kiểm tra Hồ Sơ Phù Thủy tổng quát (WizardCharacter)
      const draft = createEmptyDraft(playerId);
      draft.data.identity.fullName = 'Lâm Phong';
      draft.data.identity.startingAge = 16;
      draft.data.background.magicLineage = 'no_magic_tradition';
      draft.data.personality.prominentTraits = 'Quyết đoán, điềm tĩnh';
      const summary = buildHallRecordFromWizardCharacter(draft.data, null, {
        reasonKind: 'completed',
        house: 'Hufflepuff',
      });
      const wizRec = hallStore.recordLifeEnd(summary);
      if (wizRec.house !== 'Hufflepuff' || wizRec.bloodStatus !== 'Gốc Muggle') {
        throw new Error('Chuyển đổi từ WizardCharacter sang HallPastLifeRecord không khớp.');
      }
      return `Lưu chuẩn xác cả hành trình 1991 (${concludeRes.data.hallRecord.house}) & Hồ Sơ Phù Thủy (${wizRec.house}).`;
    });

    // P16-03: Cap tối đa 15 bản ghi trong wl_past_lives
    await execute(2, async () => {
      const { hallBackend, hallStore } = await this.createIsolatedEngine();
      for (let i = 1; i <= 18; i++) {
        hallStore.recordLifeEnd({
          id: `life_cap_${i}`,
          name: `Phù Thủy Thứ ${i}`,
          house: i % 2 === 0 ? 'Slytherin' : 'Gryffindor',
          bloodStatus: 'Thuần huyết',
          ageOrYear: 'Năm Nhất (11 tuổi)',
          causeOfEnd: `Kết thúc lần ${i}`,
          highlights: [`Dấu ấn ${i}`],
        });
      }
      const list = hallStore.list();
      if (list.length !== HALL_OF_PAST_LIVES_MAX_RECORDS) {
        throw new Error(`Sai giới hạn bản ghi: ${list.length} (yêu cầu đúng ${HALL_OF_PAST_LIVES_MAX_RECORDS}).`);
      }
      if (list[0].id !== 'life_cap_18' || list[list.length - 1].id !== 'life_cap_4') {
        throw new Error('Thứ tự giữ lại 15 kiếp gần nhất không chính xác.');
      }
      const raw = hallBackend.getItem(HALL_OF_PAST_LIVES_STORAGE_KEY) || '[]';
      if ((JSON.parse(raw) as unknown[]).length !== 15) {
        throw new Error('JSON lưu trong wl_past_lives vượt quá 15 bản ghi.');
      }
      return `Đã giới hạn chính xác 15/18 kiếp gần nhất trong wl_past_lives (mới nhất: #18, cũ nhất còn giữ: #4).`;
    });

    // P16-04: Khởi Đầu Kiếp Mới bảo toàn API Key & Sổ Tiền Kiếp
    await execute(3, async () => {
      const { engine, playerId, hallBackend, hallStore } = await this.createIsolatedEngine();
      const fakeKey = 'AIzaSyTestPreservedKey1234567890';
      hallBackend.setItem('wizarding_legacy_api_key', fakeKey);

      const save = await this.createStarterStudent(engine, playerId);
      const concluded = await engine.chronicles1991Engine.concludeLife(playerId, save, {
        reasonKind: 'death',
        causeOfEnd: 'Tai nạn độc dược.',
        hallStore,
      });
      if (!concluded.ok || !concluded.data) {
        throw new Error('Không kết thúc được kiếp để test reset.');
      }

      await engine.chronicles1991Engine.resetEnded1991Life(playerId, concluded.data.save.saveId);
      const slotsAfter = await engine.chronicles1991Engine.listSaveSlots(playerId);
      const stillHasEnded = slotsAfter.some((s) => s.saveId === concluded.data!.save.saveId);
      if (stillHasEnded) {
        throw new Error('Save của kiếp đã khép lại chưa được dọn sạch khi bắt đầu kiếp mới.');
      }

      const preserved = hallStore.verifyPreservedAssets();
      if (!preserved.hasApiKey || hallBackend.getItem('wizarding_legacy_api_key') !== fakeKey) {
        throw new Error('NGHIÊM TRỌNG: Gemini API Key bị mất hoặc thay đổi khi đặt lại kiếp mới!');
      }
      if (preserved.pastLivesCount !== 1) {
        throw new Error('NGHIÊM TRỌNG: Bản ghi Sổ Tiền Kiếp bị xóa khi đặt lại kiếp mới!');
      }
      return 'resetEnded1991Life dọn slot kiếp cũ sạch sẽ và bảo toàn 100% API Key + wl_past_lives.';
    });

    // P16-05: Xóa từng bản ghi & chống sập khi JSON hỏng
    await execute(4, async () => {
      const { hallBackend, hallStore } = await this.createIsolatedEngine();
      hallBackend.setItem(HALL_OF_PAST_LIVES_STORAGE_KEY, '{broken_json_corrupted');
      const safeEmpty = hallStore.list();
      if (safeEmpty.length !== 0) {
        throw new Error('Dữ liệu hỏng phải fallback về danh sách rỗng an toàn.');
      }

      hallStore.recordLifeEnd({
        id: 'keep_1',
        name: 'Cedric Test',
        house: 'Hufflepuff',
        bloodStatus: 'Thuần huyết',
        ageOrYear: 'Năm Ba (13 tuổi)',
        causeOfEnd: 'Hoàn thành',
        highlights: ['Trung thực'],
      });
      hallStore.recordLifeEnd({
        id: 'del_2',
        name: 'Draco Test',
        house: 'Slytherin',
        bloodStatus: 'Thuần huyết',
        ageOrYear: 'Năm Hai (12 tuổi)',
        causeOfEnd: 'Rời trường',
        highlights: ['Mưu lược'],
      });

      const afterDelete = hallStore.removeById('del_2');
      if (afterDelete.length !== 1 || afterDelete[0].id !== 'keep_1') {
        throw new Error('removeById xóa nhầm bản ghi khác.');
      }
      return 'An toàn trước JSON hỏng và xóa chính xác bản ghi del_2 mà vẫn giữ keep_1.';
    });

    return results;
  }
}
