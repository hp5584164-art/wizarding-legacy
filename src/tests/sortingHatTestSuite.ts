import { SORTING_QUESTIONS_1991 } from '../chronicles1991/canon1991Catalog';
import { evaluateSortingPsychology } from '../chronicles1991/sortingHatEngine';
import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { createMemoryHallBackend, HallOfPastLivesStore } from '../pastLives/hallOfPastLivesStore';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type { HogwartsHouseId } from '../types/chronicles1991';
import type { SimulatedTestResult, TransportResponse } from '../types/worldEngine';

export type SortingHatProgressCallback = (results: SimulatedTestResult[]) => void;

const CASE_DEFS: Array<{ id: string; name: string }> = [
  {
    id: 'P17-01',
    name: 'Phân tích đa trục chuẩn xác cho cả 4 Nhà (Gryffindor, Slytherin, Ravenclaw, Hufflepuff)',
  },
  {
    id: 'P17-02',
    name: 'Phát hiện giằng co sát điểm, phân định bằng tình huống bản lề & chặn tự chọn Nhà',
  },
  {
    id: 'P17-03',
    name: 'Chế độ không AI, lỗi API & AI trả lời lệch Nhà đều fallback an toàn giữ nguyên Nhà đã chốt',
  },
  {
    id: 'P17-04',
    name: 'Khóa bất biến sau phân loại, mở đúng Phòng Sinh Hoạt Chung & đồng bộ Sổ Tiền Kiếp',
  },
  {
    id: 'P17-05',
    name: 'Dư âm tinh tế từ wl_past_lives (không ép Nhà) & hồi quy Khởi Đầu Kiếp Mới',
  },
];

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

function makeMockResponse(status: number, bodyText: string): TransportResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(): string | null {
        return null;
      },
    },
    text: async () => bodyText,
  };
}

function makeGeminiTextResponse(text: string): TransportResponse {
  return makeMockResponse(
    200,
    JSON.stringify({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ text }],
          },
          finishReason: 'STOP',
        },
      ],
    })
  );
}

export class SortingHatTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return CASE_DEFS.map((c) => ({
      id: c.id,
      name: c.name,
      category: 'Prompt 17 · Deep Sorting Hat',
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa thực thi.',
    }));
  }

  private async createIsolatedSetup(initialKey?: string) {
    const keyStore = createMemoryKeyStore(initialKey);
    const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, keyStore);
    const storageAdapter = new MemoryStorageAdapter();
    const engine = new WorldEngine({ storageAdapter, apiKeyManager });
    await engine.initialize();
    const playerId = engine.dataManager.getActivePlayerId();
    const hallBackend = createMemoryHallBackend();
    const hallStore = new HallOfPastLivesStore(hallBackend);
    return { engine, playerId, keyStore, apiKeyManager, hallBackend, hallStore };
  }

  private async createCandidateStudent(
    engine: WorldEngine,
    playerId: string,
    firstName = 'Hải',
    lastName = 'Đăng'
  ) {
    const res = await engine.chronicles1991Engine.startNew1991Chronicle(playerId, {
      firstName,
      lastName,
      gender: 'Nam',
      pronouns: 'Tôi / Cậu',
      birthDate: '1980-06-12',
      skinTone: 'warm_ivory',
      hairColor: 'obsidian',
      hairStyle: 'short_layered',
      eyeColor: 'deep_espresso',
      heightCategory: 'average',
      distinguishingMark: 'none',
      outfitStyle: 'academy_robe',
      hobbies: 'Đọc sách cổ, cờ phù thủy',
      strengths: 'Quan sát kỹ',
      weaknesses: 'Đôi khi quá cầu toàn',
      bloodStatus: 'half_blood',
      wizardingTraditionNote: '',
      familySecret: 'Chiếc chìa khóa đồng cũ',
      economicBackground: 'comfortable',
      familyRelationsNote: 'Bình dị',
      guardianName: 'Mẹ',
      pastBackground: 'Lớn lên tại York trước khi nhận thư Hogwarts 1991',
      personalSecret: 'Nghe tiếng thì thầm từ những bức tranh cổ',
      personalityAxes: {
        courage: 55,
        ambition: 55,
        curiosity: 55,
        loyalty: 55,
      },
    });
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'Không tạo được hồ sơ học sinh 1991.');
    }
    return res.data;
  }

  private buildPureTendencyAnswers(targetHouse: HogwartsHouseId): Record<string, string> {
    const answers: Record<string, string> = {};
    for (const q of SORTING_QUESTIONS_1991) {
      const best = [...q.options].sort(
        (a, b) => b.weights[targetHouse] - a.weights[targetHouse]
      )[0];
      answers[q.questionId] = best.optionId;
    }
    return answers;
  }

  async runAll(onProgress?: SortingHatProgressCallback): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();

    const execute = async (idx: number, fn: () => Promise<string>) => {
      const start = performance.now();
      try {
        const detail = await fn();
        results[idx] = {
          ...results[idx],
          status: 'passed',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          detail,
        };
      } catch (err) {
        results[idx] = {
          ...results[idx],
          status: 'failed',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress?.([...results]);
    };

    // P17-01: Clear orientation for all 4 Houses
    await execute(0, async () => {
      const houses: HogwartsHouseId[] = ['gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff'];
      const pctReports: string[] = [];

      for (const h of houses) {
        const { engine, playerId, hallStore } = await this.createIsolatedSetup();
        const save = await this.createCandidateStudent(engine, playerId, `Bạn_${h}`, '1991');
        const answers = this.buildPureTendencyAnswers(h);
        const evalRes = evaluateSortingPsychology({
          questions: SORTING_QUESTIONS_1991,
          answers,
          student: save.student,
          pastLives: hallStore.list(),
        });
        if (!evalRes.ok) throw new Error(evalRes.error);
        const r = evalRes.result;
        if (r.assignedHouse !== h) {
          throw new Error(`Kỳ vọng Nhà ${h}, nhận được ${r.assignedHouse}`);
        }
        const pctSum =
          r.housePercentages.gryffindor +
          r.housePercentages.slytherin +
          r.housePercentages.ravenclaw +
          r.housePercentages.hufflepuff;
        if (pctSum !== 100) {
          throw new Error(`Tổng housePercentages phải bằng 100, thực tế: ${pctSum}`);
        }
        if (
          !r.locked ||
          !r.confirmedImmutable ||
          r.dominantTraits.length < 2 ||
          !r.reasoningSummary ||
          !r.monologueBeats.beat1Listen ||
          !r.monologueBeats.beat2Conflict ||
          !r.monologueBeats.beat3Verdict
        ) {
          throw new Error(`Thiếu dữ liệu đánh giá đa trục hoặc 3 nhịp độc thoại cho Nhà ${h}`);
        }
        pctReports.push(`${h}:${r.housePercentages[h]}%`);
      }

      return `Phân loại chuẩn xác cả 4 Nhà cục bộ (${pctReports.join(', ')}) với đủ 3 nhịp độc thoại & tổng 100%.`;
    });

    // P17-02: Tie / conflict detection + pivotal tie-breaker + reject player House override
    await execute(1, async () => {
      const { engine, playerId, hallStore } = await this.createIsolatedSetup();
      const save = await this.createCandidateStudent(engine, playerId, 'Khang', 'Trần');

      // 3 câu đầu nghiêng Slytherin, 3 câu giữa nghiêng Ravenclaw, 2 câu bản lề cuối nghiêng Ravenclaw
      const answers: Record<string, string> = {};
      SORTING_QUESTIONS_1991.forEach((q, idx) => {
        const leanHouse: HogwartsHouseId =
          idx < 3 ? 'slytherin' : idx < 6 ? 'ravenclaw' : 'ravenclaw';
        const picked =
          [...q.options].sort((a, b) => b.weights[leanHouse] - a.weights[leanHouse])[0] ??
          q.options[0];
        answers[q.questionId] = picked.optionId;
      });

      // Truyền nhầm 'hufflepuff' như tham số legacy để chứng minh người chơi KHÔNG thể tự chọn Nhà
      const sortRes = await engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        save,
        answers,
        'hufflepuff'
      );
      if (!sortRes.ok || !sortRes.data) {
        throw new Error(sortRes.error || 'Sorting thất bại khi giằng co.');
      }
      const sr = sortRes.data.sortingResult;
      if (sr.assignedHouse === 'hufflepuff') {
        throw new Error('NGHIÊM TRỌNG: Hệ thống cho phép tham số truyền tay ép sang Hufflepuff!');
      }
      if (sr.assignedHouse !== 'ravenclaw') {
        throw new Error(`Kỳ vọng tình huống bản lề chốt Ravenclaw, thực tế: ${sr.assignedHouse}`);
      }

      // Kịch bản giằng co sát điểm (margin 3.2 <= 3.5): 5 câu đầu nghiêng Gryffindor (24.0đ), nhưng 3 câu cuối gồm cả 2 tình huống bản lề nghiêng Slytherin (20.8đ)
      const saveTie = await this.createCandidateStudent(engine, playerId, 'Minh', 'Triết');
      const tieAnswers: Record<string, string> = {};
      SORTING_QUESTIONS_1991.forEach((q, idx) => {
        const target: HogwartsHouseId = idx < 5 ? 'gryffindor' : 'slytherin';
        const picked = [...q.options].sort((a, b) => b.weights[target] - a.weights[target])[0];
        tieAnswers[q.questionId] = picked.optionId;
      });
      const tieRes = await engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        saveTie,
        tieAnswers,
        { allowAICall: false, hallStore }
      );
      if (!tieRes.ok || !tieRes.data) throw new Error(tieRes.error || 'Tie sorting thất bại');
      const tr = tieRes.data.sortingResult;
      if (!tr.hesitationFlag || !tr.secondaryHouse || tr.mode !== 'tie_breaker_sorting') {
        throw new Error('Không phát hiện cờ giằng co / tie_breaker_sorting khi hai Nhà bám sát điểm.');
      }
      if (tr.assignedHouse !== 'slytherin') {
        throw new Error(
          `2 tình huống bản lề cuối nghiêng Slytherin phải lật cán cân khi giằng co sát, thực tế: ${tr.assignedHouse}`
        );
      }

      return `Phát hiện giằng co (${tr.assignedHouse} vs ${tr.secondaryHouse}, mode=${tr.mode}), phân định bản lề & chặn ép chọn Nhà.`;
    });

    // P17-03: AI disabled / HTTP error / poisoned verdict fallback
    await execute(2, async () => {
      // Case A: Offline (no API key, allowAICall=false)
      const setupA = await this.createIsolatedSetup();
      const saveA = await this.createCandidateStudent(setupA.engine, setupA.playerId, 'An', 'Lê');
      const answersGryff = this.buildPureTendencyAnswers('gryffindor');
      const resA = await setupA.engine.chronicles1991Engine.performSortingCeremony(
        setupA.playerId,
        saveA,
        answersGryff,
        { allowAICall: false, hallStore: setupA.hallStore }
      );
      if (!resA.ok || !resA.data || resA.data.sortingResult.assignedHouse !== 'gryffindor') {
        throw new Error('Offline sorting không chốt đúng Gryffindor.');
      }
      if (resA.data.sortingResult.monologueBeats.polishedByAI) {
        throw new Error('allowAICall=false nhưng vẫn đánh dấu polishedByAI=true.');
      }

      // Case B: AI bật + có key nhưng trả JSON cố ý xướng sai Nhà (Slytherin thay vì Gryffindor) -> phải bị chặn & fallback
      const setupB = await this.createIsolatedSetup('AIzaSyFakeTestSortingKey1234567890');
      let aiHits = 0;
      setupB.engine.aiManager.setTransport(async () => {
        aiHits += 1;
        return makeGeminiTextResponse(
          JSON.stringify({
            beat1: 'Ta lắng nghe từng nhịp tim gan góc ẩn sau ánh mắt của con tối nay.',
            beat2: 'Con mang sự táo bạo nhưng lại cân nhắc quá nhiều điều sâu xa.',
            beat3: 'Quá rõ ràng rồi, con thuộc về... SLYTHERIN!',
          })
        );
      });
      const saveB = await this.createCandidateStudent(setupB.engine, setupB.playerId, 'Bảo', 'Ngọc');
      const resB = await setupB.engine.chronicles1991Engine.performSortingCeremony(
        setupB.playerId,
        saveB,
        answersGryff,
        { allowAICall: true, hallStore: setupB.hallStore }
      );
      if (!resB.ok || !resB.data) throw new Error('Sorting lỗi khi AI trả lệch Nhà.');
      if (aiHits !== 1) throw new Error(`Kỳ vọng gọi AI 1 lần để trau chuốt, thực tế: ${aiHits}`);
      if (resB.data.sortingResult.assignedHouse !== 'gryffindor') {
        throw new Error('NGHIÊM TRỌNG: AI trả lời lệch đã làm thay đổi Nhà đã chốt!');
      }
      if (resB.data.sortingResult.monologueBeats.polishedByAI) {
        throw new Error('Văn bản AI nhắc sai Nhà nhưng không bị từ chối về bản cục bộ.');
      }

      // Case C: AI lỗi HTTP 401 -> fallback im lặng, vẫn hoàn tất Lễ Phân Loại
      const setupC = await this.createIsolatedSetup('AIzaSyInvalidKeyFallback1234567890');
      setupC.engine.aiManager.setTransport(async () =>
        makeMockResponse(401, JSON.stringify({ error: { message: 'Invalid API key' } }))
      );
      const saveC = await this.createCandidateStudent(setupC.engine, setupC.playerId, 'Chi', 'Mai');
      const resC = await setupC.engine.chronicles1991Engine.performSortingCeremony(
        setupC.playerId,
        saveC,
        this.buildPureTendencyAnswers('hufflepuff'),
        { allowAICall: true, hallStore: setupC.hallStore }
      );
      if (!resC.ok || !resC.data || resC.data.sortingResult.assignedHouse !== 'hufflepuff') {
        throw new Error('Khi AI lỗi 401, lễ phân loại vẫn phải hoàn tất bằng bản cục bộ.');
      }

      // Case D: AI trả đúng JSON khớp Nhà đã chốt (gryffindor) -> accepted polishedByAI=true
      const setupD = await this.createIsolatedSetup('AIzaSyValidMockKeyPolish1234567890');
      setupD.engine.aiManager.setTransport(async () =>
        makeGeminiTextResponse(
          JSON.stringify({
            beat1: 'Hmm... dưới ánh nến Đại Sảnh Đường, ta nghe thấy ngọn lửa không chịu khuất phục trong con.',
            beat2: 'Con có lúc dè chừng cái giá phải trả, song bản năng tiên phong vẫn thắng thế ở phút quyết định.',
            beat3: 'Hãy bước tới bàn dài đỏ vàng rực cháy kia... GRYFFINDOR!',
          })
        )
      );
      const saveD = await this.createCandidateStudent(setupD.engine, setupD.playerId, 'Dũng', 'Phạm');
      const resD = await setupD.engine.chronicles1991Engine.performSortingCeremony(
        setupD.playerId,
        saveD,
        answersGryff,
        { allowAICall: true, hallStore: setupD.hallStore }
      );
      if (!resD.ok || !resD.data || !resD.data.sortingResult.monologueBeats.polishedByAI) {
        throw new Error('AI trau chuốt hợp lệ đúng Nhà đã khóa nhưng không được chấp nhận.');
      }
      if (resD.data.sortingResult.assignedHouse !== 'gryffindor') {
        throw new Error('assignedHouse bị thay đổi sau khi AI trau chuốt.');
      }

      return 'Offline OK, chặn JSON AI xướng lệch Nhà, chịu lỗi 401 êm và chấp nhận AI polish đúng Nhà đã khóa.';
    });

    // P17-04: Immutability, Common Room access control & Hall sync
    await execute(3, async () => {
      const { engine, playerId, hallStore } = await this.createIsolatedSetup();
      const save = await this.createCandidateStudent(engine, playerId, 'Uyên', 'Vũ');
      const sortRes = await engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        save,
        this.buildPureTendencyAnswers('ravenclaw'),
        { allowAICall: false, hallStore }
      );
      if (!sortRes.ok || !sortRes.data) throw new Error('Sorting thất bại.');
      const sortedSave = sortRes.data.save;

      const reSort = await engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        sortedSave,
        this.buildPureTendencyAnswers('slytherin'),
        { allowAICall: false, hallStore }
      );
      if (reSort.ok) {
        throw new Error('Cho phép phân loại lại dù Nhà đã khóa bất biến!');
      }

      const forbiddenRoom = await engine.chronicles1991Engine.travelToLocation(
        playerId,
        sortedSave,
        'loc_hw_slytherin_common'
      );
      if (forbiddenRoom.ok) {
        throw new Error('Học sinh Ravenclaw vẫn bước được vào hầm Slytherin!');
      }

      const ownRoom = await engine.chronicles1991Engine.travelToLocation(
        playerId,
        sortedSave,
        'loc_hw_ravenclaw_common'
      );
      if (!ownRoom.ok) {
        throw new Error('Không mở khóa được Phòng Sinh Hoạt Chung Ravenclaw cho học sinh Ravenclaw.');
      }

      const endRes = await engine.chronicles1991Engine.concludeLife(playerId, sortedSave, {
        reasonKind: 'completed',
        causeOfEnd: 'Tốt nghiệp năm nhất xuất sắc tại Tháp Ravenclaw.',
        hallStore,
      });
      if (!endRes.ok || !endRes.data || endRes.data.hallRecord.house !== 'Ravenclaw') {
        throw new Error('Sổ Tiền Kiếp không ghi chính xác tên Nhà từ Lễ Phân Loại.');
      }

      return 'Khóa bất biến sau 1 lần phân loại, chặn vào phòng Nhà khác & đồng bộ chuẩn xác Ravenclaw vào wl_past_lives.';
    });

    // P17-05: Subtle Past Lives echo without forcing house + reset regression
    await execute(4, async () => {
      const { engine, playerId, hallBackend, hallStore } = await this.createIsolatedSetup();
      const apiKey = 'AIzaSyKeepKeyDuringReset1234567890';
      hallBackend.setItem('wizarding_legacy_api_key', apiKey);

      hallStore.recordLifeEnd({
        id: 'prev_slytherin_life',
        name: 'Tiên Kiếp Ánh Bạc',
        house: 'Slytherin',
        bloodStatus: 'Thuần huyết',
        ageOrYear: 'Năm Bảy (17 tuổi)',
        causeOfEnd: 'Khép lại hành trình êm đẹp.',
        highlights: ['Mưu lược sắc bén'],
      });

      const save = await this.createCandidateStudent(engine, playerId, 'Tân', 'Sinh');
      // Dù tiền kiếp ở Slytherin, tân sinh viên chọn toàn phương án Hufflepuff -> Mũ PHẢI xếp Hufflepuff (chỉ nhắc dư âm)
      const sortRes = await engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        save,
        this.buildPureTendencyAnswers('hufflepuff'),
        { allowAICall: false, hallStore }
      );
      if (!sortRes.ok || !sortRes.data) throw new Error('Sorting lỗi khi có tiền kiếp.');
      const sr = sortRes.data.sortingResult;
      if (!sr.pastLivesEcho || !sr.monologueBeats.beat1Listen.includes('Tiên Kiếp Ánh Bạc')) {
        throw new Error('Nhịp 1 chưa lồng ghép dư âm tinh tế từ Sổ Tiền Kiếp.');
      }
      if (sr.assignedHouse !== 'hufflepuff') {
        throw new Error(
          `Dư âm tiền kiếp (Slytherin) đã làm lệch Nhà hiện tại (kỳ vọng hufflepuff, thực tế ${sr.assignedHouse}).`
        );
      }

      const ended = await engine.chronicles1991Engine.concludeLife(
        playerId,
        sortRes.data.save,
        {
          reasonKind: 'death',
          causeOfEnd: 'Hao tổn ma lực khi thử nghiệm cổ vật.',
          hallStore,
        }
      );
      if (!ended.ok || !ended.data) throw new Error('Không khép được kiếp sống để thử reset.');

      await engine.chronicles1991Engine.resetEnded1991Life(playerId, ended.data.save.saveId);
      const savedSlots = await engine.chronicles1991Engine.listSaveSlots(playerId);
      if (savedSlots.some((s) => s.saveId === ended.data!.save.saveId)) {
        throw new Error('Save kiếp đã kết thúc chưa bị dọn sau khi Khởi Đầu Kiếp Mới.');
      }

      if (hallBackend.getItem('wizarding_legacy_api_key') !== apiKey) {
        throw new Error('Mất API Key sau khi Khởi Đầu Kiếp Mới!');
      }
      if (hallStore.list().length !== 2) {
        throw new Error(`Số bản ghi wl_past_lives bị sai sau reset: ${hallStore.list().length}`);
      }

      // Nhân vật mới vẫn vào được Lễ Phân Loại tươi mới
      const freshSave = await this.createCandidateStudent(engine, playerId, 'Kế', 'Thừa');
      if (freshSave.student.houseId !== null || freshSave.student.houseConfirmedBySorting) {
        throw new Error('Nhân vật mới chưa được đặt lại trạng thái phân loại.');
      }

      return 'Dư âm tiền kiếp xuất hiện ở Nhịp 1 mà không ép Nhà; Khởi Đầu Kiếp Mới bảo toàn API Key + 2 bản ghi wl_past_lives.';
    });

    return results;
  }
}
