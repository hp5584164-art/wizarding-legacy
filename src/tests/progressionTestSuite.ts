import { createEmptyDraft } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { PROGRESSION_CONFIG, SKILL_BRANCHES } from '../progression/progressionCatalog';
import {
  applyDiminishingStatGain,
  checkSkillUnlockEligibility,
  rollInitialAptitudes,
} from '../progression/progressionEngine';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type {
  SimulatedTestResult,
  TransportResponse,
} from '../types/worldEngine';
import { renderAttributesRadarSvg } from '../ui/characterProgressionView';

const SAMPLE_KEY = 'AIzaSyTestProgressionSuite1234567890';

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

function buildValidDraft(
  playerId: string,
  options?: {
    name?: string;
    age?: number;
    lineage?: 'wizarding_family' | 'no_magic_tradition' | 'mixed_heritage' | 'raised_by_others';
    standing?: 'high_status' | 'hardship' | 'ancient_secret' | 'ordinary';
    seed?: string;
  }
) {
  const draft = createEmptyDraft(playerId);
  draft.data.identity.fullName = options?.name ?? 'Lâm Phong Vũ';
  draft.data.identity.nickname = 'Gió Đêm';
  draft.data.identity.birthDate = '2011-05-12';
  draft.data.identity.startingAge = options?.age ?? 11;
  draft.data.background.magicLineage = options?.lineage ?? 'mixed_heritage';
  draft.data.background.socialStanding = options?.standing ?? 'ordinary';
  draft.data.background.familyNote = 'Gia đình sống bên rìa khu rừng sương mù cổ kính.';
  draft.data.personality.prominentTraits = 'Kiên định, ham học hỏi';
  draft.data.secrets.personalSecret = {
    text: 'Nghe thấy tiếng chuông đá cổ mỗi khi trăng tròn.',
    privacyLevel: 'owner_only',
  };
  if (options?.seed) {
    draft.data.seedUsed = options.seed;
  }
  return draft;
}

interface ProgressionTestCase {
  id: string;
  name: string;
  category: string;
  run: () => Promise<string>;
}

function buildProgressionTestDefinitions(): ProgressionTestCase[] {
  return [
    {
      id: 'prog_initial_age_background',
      name: 'P1. Chỉ số khởi đầu phù hợp độ tuổi & xuất thân, không mạnh tối đa',
      category: 'Khởi tạo chỉ số',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();

        const youngDraft = buildValidDraft(pid, {
          name: 'Học viên 11 tuổi',
          age: 11,
          lineage: 'wizarding_family',
          standing: 'ordinary',
          seed: 'seed_init_compare',
        });
        const olderDraft = buildValidDraft(pid, {
          name: 'Học viên 20 tuổi',
          age: 20,
          lineage: 'wizarding_family',
          standing: 'ordinary',
          seed: 'seed_init_compare',
        });

        const youngChar = (await engine.characterManager.finalizeCharacter(pid, youngDraft)).data!;
        const olderChar = (await engine.characterManager.finalizeCharacter(pid, olderDraft)).data!;

        const pYoung = (await engine.progressionManager.initializeForCharacter(pid, youngChar, 'fixed_cmp')).data!;
        const pOlder = (await engine.progressionManager.initializeForCharacter(pid, olderChar, 'fixed_cmp')).data!;

        const allBelow45 = Object.values(pYoung.attributes).every((a) => a.currentValue < 45);
        if (!allBelow45) {
          throw new Error('Chỉ số khởi tạo quá cao, vi phạm quy tắc không mạnh tối đa từ đầu.');
        }
        if (pOlder.attributes.intelligence.currentValue <= pYoung.attributes.intelligence.currentValue) {
          throw new Error('Nhân vật lớn tuổi hơn phải có nền tảng ban đầu nhỉnh hơn.');
        }
        if (pYoung.magicCapabilities.magicalControl.currentValue > 30) {
          throw new Error('Khả năng kiểm soát phép thuật khởi đầu phải ở mức sơ khởi.');
        }
        return `11 tuổi Trí tuệ=${pYoung.attributes.intelligence.currentValue}, 20 tuổi Trí tuệ=${pOlder.attributes.intelligence.currentValue}; Kiểm soát=${pYoung.magicCapabilities.magicalControl.currentValue}.`;
      },
    },
    {
      id: 'prog_diminishing_returns',
      name: 'P2. Cơ chế giảm hiệu quả khi chỉ số lên cao (Diminishing Returns)',
      category: 'Cân bằng tăng trưởng',
      run: async () => {
        const lowGain = applyDiminishingStatGain(20, 8, 85, 100) - 20;
        const midGain = applyDiminishingStatGain(72, 8, 85, 100) - 72;
        const highGain = applyDiminishingStatGain(88, 8, 85, 100) - 88;

        if (!(lowGain > midGain && midGain >= highGain && highGain >= 1)) {
          throw new Error(
            `Tăng trưởng giảm dần chưa đúng: low=${lowGain}, mid=${midGain}, high=${highGain}`
          );
        }
        return `Cùng mức rèn +8: ở mốc 20 tăng +${lowGain}, mốc 72 tăng +${midGain}, mốc 88 tăng +${highGain}.`;
      },
    },
    {
      id: 'prog_aptitude_seed_and_rarity',
      name: 'P3. Thiên phú ngẫu nhiên theo seed tái lập & tỷ lệ thiên phú hiếm hợp lý',
      category: 'Thiên phú',
      run: async () => {
        const a1 = rollInitialAptitudes('seed_repro_01', '2026-01-01T00:00:00.000Z');
        const a2 = rollInitialAptitudes('seed_repro_01', '2026-01-01T00:00:00.000Z');
        if (JSON.stringify(a1) !== JSON.stringify(a2)) {
          throw new Error('Cùng seed nhưng kết quả sinh thiên phú không khớp nhau.');
        }

        let rareCount = 0;
        const totalRolls = 400;
        for (let i = 0; i < totalRolls; i++) {
          const rolled = rollInitialAptitudes(`sample_${i}`, '2026-01-01T00:00:00.000Z');
          if (rolled.some((r) => r.rarity === 'rare')) {
            rareCount++;
          }
        }
        const rate = rareCount / totalRolls;
        if (rate < 0.06 || rate > 0.25) {
          throw new Error(`Tỷ lệ thiên phú hiếm bất thường (${(rate * 100).toFixed(1)}%).`);
        }
        return `Seed cố định khớp 100%; tỷ lệ hiếm trên ${totalRolls} mẫu đạt ${(rate * 100).toFixed(1)}% (mục tiêu ${(PROGRESSION_CONFIG.RARE_APTITUDE_CHANCE * 100).toFixed(0)}%).`;
      },
    },
    {
      id: 'prog_aptitude_tradeoffs',
      name: 'P4. Thiên phú luôn đi kèm điểm mạnh, mặt hạn chế và không khóa đường phát triển',
      category: 'Thiên phú',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (
          await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid, { seed: 'tradeoff_seed' }))
        ).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;

        if (prog.aptitudes.length === 0) {
          throw new Error('Nhân vật thiếu thiên phú khởi đầu.');
        }
        for (const apt of prog.aptitudes) {
          if (!apt.strengthNote.trim() || !apt.limitationNote.trim()) {
            throw new Error(`Thiên phú "${apt.name}" thiếu mô tả điểm mạnh hoặc mặt hạn chế.`);
          }
        }
        if (SKILL_BRANCHES.length !== 9) {
          throw new Error(`Số nhánh kỹ năng phải là 9, hiện có ${SKILL_BRANCHES.length}.`);
        }
        return `${prog.aptitudes.length} thiên phú đều có đánh đổi rõ ràng; đủ ${SKILL_BRANCHES.length} nhánh kỹ năng mở theo tiến trình.`;
      },
    },
    {
      id: 'prog_xp_caps_and_antiburst',
      name: 'P5. Cộng XP theo kỹ năng & chống cày vô hạn trong phiên (Anti-burst Cap)',
      category: 'Kinh nghiệm & Cân bằng',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        // Thử cộng 500 XP 1 lần -> bị chặn trần mỗi lần <= MAX_SINGLE_XP_GRANT (120)
        const grant1 = await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'charms_lumen_thread',
          500,
          'Luyện tập chiếu sáng liên tục',
          'practice'
        );
        if (!grant1.ok || !grant1.data) {
          throw new Error(grant1.error || 'Không cộng được XP hợp lệ.');
        }
        if (grant1.data.progression.sessionXpEarned !== PROGRESSION_CONFIG.MAX_SINGLE_XP_GRANT) {
          throw new Error(
            `XP một lần phải bị giới hạn ở ${PROGRESSION_CONFIG.MAX_SINGLE_XP_GRANT}, thực tế ${grant1.data.progression.sessionXpEarned}.`
          );
        }

        // Cộng tiếp tới chạm trần SESSION_XP_CAP (400)
        for (let i = 0; i < 3; i++) {
          await engine.progressionManager.grantSkillExperience(
            pid,
            pid,
            char.identity.characterId,
            'charms_lumen_thread',
            120,
            `Buổi luyện tập ${i + 2}`,
            'practice'
          );
        }

        const overCap = await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'charms_lumen_thread',
          50,
          'Cố cày thêm vượt giới hạn phiên',
          'practice'
        );
        if (overCap.ok) {
          throw new Error('Hệ thống đã để vượt giới hạn XP trong phiên.');
        }
        return `Giới hạn đơn lần ${PROGRESSION_CONFIG.MAX_SINGLE_XP_GRANT} XP và trần phiên ${PROGRESSION_CONFIG.SESSION_XP_CAP} XP hoạt động chính xác.`;
      },
    },
    {
      id: 'prog_skill_level_up_and_tier',
      name: 'P6. Lên cấp kỹ năng, nâng bậc thành thạo & tích lũy XP tổng quát',
      category: 'Kỹ năng',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        let latest = null;
        for (let i = 0; i < 3; i++) {
          const r = await engine.progressionManager.grantSkillExperience(
            pid,
            pid,
            char.identity.characterId,
            'transfig_form_echo',
            110,
            `Thực hành biến sắc lần ${i + 1}`,
            'study'
          );
          if (r.ok && r.data) {
            latest = r.data.progression;
          }
        }
        if (!latest) throw new Error('Không cập nhật được kỹ năng.');
        const skill = latest.skills.find((s) => s.skillId === 'transfig_form_echo')!;
        if (skill.level < 3 || skill.masteryTier !== 'Thông thạo') {
          throw new Error(`Kỳ vọng đạt Cấp >= 3 (Thông thạo), thực tế Cấp ${skill.level} (${skill.masteryTier}).`);
        }
        if (latest.overallLevel < 2 && latest.overallXp === 0) {
          throw new Error('XP tổng quát không tăng khi kỹ năng nhận XP.');
        }
        return `${skill.name}: Cấp ${skill.level} (${skill.masteryTier}), Cấp tổng quát ${latest.overallLevel}.`;
      },
    },
    {
      id: 'prog_locked_skill_guard',
      name: 'P7. Không thể mở khóa hoặc nhận XP cho kỹ năng khi chưa đủ điều kiện',
      category: 'Kỹ năng',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        const unlockAttempt = await engine.progressionManager.unlockSkill(
          pid,
          pid,
          char.identity.characterId,
          'dark_shadow_trace'
        );
        if (unlockAttempt.ok) {
          throw new Error('Đã cho phép mở khóa Nghệ thuật Hắc ám khi chưa đủ điều kiện.');
        }

        const xpAttempt = await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'dark_shadow_trace',
          40,
          'Thử cộng XP kỹ năng chưa mở',
          'study'
        );
        if (xpAttempt.ok) {
          throw new Error('Đã cho phép nhận XP trên kỹ năng đang khóa.');
        }
        return 'Từ chối mở khóa & cộng XP trên kỹ năng thiếu điều kiện với thông báo tiếng Việt rõ ràng.';
      },
    },
    {
      id: 'prog_stat_ceiling_cap',
      name: 'P8. Chỉ số không bao giờ vượt giới hạn trần phát triển (growthCap / 100)',
      category: 'Cân bằng tăng trưởng',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        let finalVal = 0;
        for (let i = 0; i < 40; i++) {
          const r = await engine.progressionManager.applyStatChange(pid, pid, char.identity.characterId, {
            targetType: 'attribute',
            key: 'intelligence',
            rawDelta: 15,
            reason: `Nghiên cứu chuyên sâu đợt ${i + 1}`,
            source: 'study',
          });
          if (!r.ok || !r.data) throw new Error(r.error || 'Lỗi cập nhật chỉ số.');
          finalVal = r.data.attributes.intelligence.currentValue;
        }
        if (finalVal > PROGRESSION_CONFIG.MAX_STAT_CAP) {
          throw new Error(`Chỉ số vượt trần (${finalVal} > ${PROGRESSION_CONFIG.MAX_STAT_CAP}).`);
        }
        return `Sau 40 lần tăng mạnh, Trí tuệ dừng an toàn ở ${finalVal}/${PROGRESSION_CONFIG.MAX_STAT_CAP}.`;
      },
    },
    {
      id: 'prog_persistence_reload',
      name: 'P9. Lưu & tải lại toàn bộ chỉ số, kỹ năng, thành tựu sau khi khởi tạo lại engine',
      category: 'Lưu trữ & Bền vững',
      run: async () => {
        const sharedStorage = new MemoryStorageAdapter();
        const env1 = makeIsolatedEnv(sharedStorage);
        await env1.engine.initialize();
        const pid = env1.engine.dataManager.getActivePlayerId();
        const char = (await env1.engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await env1.engine.ensureCharacterProgression(char);

        await env1.engine.progressionManager.applyStatChange(pid, pid, char.identity.characterId, {
          targetType: 'attribute',
          key: 'concentration',
          rawDelta: 6,
          reason: 'Thiền định tập trung trước buổi học',
          source: 'practice',
        });

        // Mô phỏng tải lại trang bằng WorldEngine mới dùng chung storage
        const env2 = makeIsolatedEnv(sharedStorage);
        await env2.engine.initialize();
        const reloaded = await env2.engine.progressionManager.loadProgression(
          pid,
          pid,
          char.identity.characterId
        );
        if (!reloaded.ok || !reloaded.data) {
          throw new Error('Không tải lại được hồ sơ năng lực sau khi reload.');
        }
        const conc = reloaded.data.attributes.concentration;
        if (conc.history.length < 2 || reloaded.data.auditLog.length < 2) {
          throw new Error('Lịch sử biến động chỉ số bị mất sau khi tải lại.');
        }
        return `Tải lại thành công: Tập trung=${conc.currentValue}, AuditLog=${reloaded.data.auditLog.length} mục.`;
      },
    },
    {
      id: 'prog_audit_history_logging',
      name: 'P10. Ghi nhận đầy đủ lịch sử biến động (ID, trước/sau, nguyên nhân, nguồn, thời gian)',
      category: 'Nhật ký kiểm toán',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        const res = await engine.progressionManager.applyStatChange(pid, pid, char.identity.characterId, {
          targetType: 'magic_capability',
          key: 'magicalControl',
          rawDelta: 5,
          reason: 'Thực hành tiết chế luồng phép thuật ổn định',
          source: 'practice',
        });
        if (!res.ok || !res.data) throw new Error(res.error);

        const latestAudit = res.data.auditLog[res.data.auditLog.length - 1];
        if (
          latestAudit.characterId !== char.identity.characterId ||
          latestAudit.targetKey !== 'magicalControl' ||
          typeof latestAudit.beforeValue !== 'number' ||
          typeof latestAudit.afterValue !== 'number' ||
          !latestAudit.reason.includes('tiết chế') ||
          latestAudit.source !== 'practice' ||
          !latestAudit.timestamp
        ) {
          throw new Error('Bản ghi audit log thiếu trường bắt buộc.');
        }
        return `Ghi audit: ${latestAudit.targetLabel} ${latestAudit.beforeValue}→${latestAudit.afterValue} (${latestAudit.source}).`;
      },
    },
    {
      id: 'prog_concurrent_updates_safe',
      name: 'P11. Cập nhật đồng thời cùng 1 nhân vật không ghi đè mất dữ liệu',
      category: 'Đồng bộ & An toàn dữ liệu',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const init = (await engine.ensureCharacterProgression(char)).data!;
        const initialDex = init.attributes.dexterity.currentValue;

        const [statRes, xpRes] = await Promise.all([
          engine.progressionManager.applyStatChange(pid, pid, char.identity.characterId, {
            targetType: 'attribute',
            key: 'dexterity',
            rawDelta: 5,
            reason: 'Luyện cổ tay vẽ bùa chú chuẩn xác',
            source: 'practice',
          }),
          engine.progressionManager.grantSkillExperience(
            pid,
            pid,
            char.identity.characterId,
            'potions_decoction_base',
            65,
            'Pha chế dung dịch mẫu thành công',
            'success'
          ),
        ]);

        if (!statRes.ok || !xpRes.ok) {
          throw new Error('Một trong hai tác vụ đồng thời bị thất bại.');
        }

        const latest = (
          await engine.progressionManager.loadProgression(pid, pid, char.identity.characterId)
        ).data!;
        const potionSkill = latest.skills.find((s) => s.skillId === 'potions_decoction_base')!;

        if (latest.attributes.dexterity.currentValue <= initialDex) {
          throw new Error('Thay đổi Khéo léo bị ghi đè mất khi chạy đồng thời.');
        }
        if (potionSkill.experience !== 65) {
          throw new Error('Kinh nghiệm Độc dược bị ghi đè mất khi chạy đồng thời.');
        }
        return `Cả 2 cập nhật song song đều được bảo toàn: Khéo léo ${initialDex}→${latest.attributes.dexterity.currentValue}, Độc dược=${potionSkill.experience} XP.`;
      },
    },
    {
      id: 'prog_ai_error_preserves_stats',
      name: 'P12. Lỗi mạng / 503 từ AI Narrator không làm hỏng dữ liệu chỉ số nhân vật',
      category: 'Chịu lỗi AI',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        engine.aiManager.setTransport(async () =>
          mockResponse(503, JSON.stringify({ error: { message: 'Service unavailable' } }))
        );

        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const progBefore = (await engine.ensureCharacterProgression(char)).data!;

        const aiRes = await engine.aiProgressionNarrator.analyzeProgression(
          pid,
          'explain_capabilities',
          char,
          progBefore
        );
        if (aiRes.ok) {
          throw new Error('Lẽ ra phải trả lỗi 503 mô phỏng.');
        }

        const progAfter = (
          await engine.progressionManager.loadProgression(pid, pid, char.identity.characterId)
        ).data!;
        if (JSON.stringify(progBefore) !== JSON.stringify(progAfter)) {
          throw new Error('Dữ liệu chỉ số bị biến đổi sau khi AI gặp lỗi.');
        }
        return 'AI trả lỗi an toàn bằng tiếng Việt, toàn bộ dữ liệu chỉ số giữ nguyên 100%.';
      },
    },
    {
      id: 'prog_invalid_mutation_rejected',
      name: 'P13. Từ chối dữ liệu sai (XP âm/NaN, thiếu lý do, tự rèn Tiềm năng bẩm sinh)',
      category: 'Bảo toàn dữ liệu',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);

        const negXp = await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'charms_lumen_thread',
          -50,
          'Cộng XP âm',
          'practice'
        );
        const nanXp = await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'charms_lumen_thread',
          Number.NaN,
          'Cộng XP NaN',
          'practice'
        );
        const emptyReason = await engine.progressionManager.applyStatChange(
          pid,
          pid,
          char.identity.characterId,
          {
            targetType: 'attribute',
            key: 'willpower',
            rawDelta: 3,
            reason: '',
            source: 'practice',
          }
        );
        const trainInnate = await engine.progressionManager.applyStatChange(
          pid,
          pid,
          char.identity.characterId,
          {
            targetType: 'magic_capability',
            key: 'magicalPotential',
            rawDelta: 10,
            reason: 'Tự ý luyện tăng tiềm năng bẩm sinh',
            source: 'practice',
          }
        );

        if (negXp.ok || nanXp.ok || emptyReason.ok || trainInnate.ok) {
          throw new Error('Hệ thống đã chấp nhận dữ liệu bất hợp lệ.');
        }
        return 'Chặn thành công XP âm/NaN, thiếu nguyên nhân và việc tự rèn Tiềm năng bẩm sinh.';
      },
    },
    {
      id: 'prog_player_ownership_isolation',
      name: 'P14. Chặn người chơi khác đọc, sửa hoặc phân tích chỉ số không thuộc quyền sở hữu',
      category: 'Phân quyền & Bảo mật',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const ownerId = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(ownerId, buildValidDraft(ownerId))).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;

        const intruder = 'player_intruder_999';
        const readTry = await engine.progressionManager.loadProgression(
          intruder,
          ownerId,
          char.identity.characterId
        );
        const writeTry = await engine.progressionManager.applyStatChange(
          intruder,
          ownerId,
          char.identity.characterId,
          {
            targetType: 'attribute',
            key: 'intelligence',
            rawDelta: 5,
            reason: 'Cố sửa chỉ số của người khác',
            source: 'practice',
          }
        );
        const aiTry = await engine.aiProgressionNarrator.analyzeProgression(
          intruder,
          'explain_capabilities',
          char,
          prog
        );

        if (readTry.ok || writeTry.ok || aiTry.ok) {
          throw new Error('Phát hiện lỗ hổng truy cập chéo người chơi!');
        }
        return 'Từ chối triệt để mọi thao tác đọc, sửa chỉ số và phân tích AI từ người chơi lạ.';
      },
    },
    {
      id: 'prog_zero_ai_on_profile_and_math',
      name: 'P15. Mở hồ sơ năng lực, vẽ biểu đồ radar & tính XP tiêu tốn 0 lượt gọi AI',
      category: 'Tiết kiệm Quota',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        let aiCalls = 0;
        engine.aiManager.setTransport(async () => {
          aiCalls++;
          return mockResponse(200, '{}');
        });

        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;
        await engine.progressionManager.grantSkillExperience(
          pid,
          pid,
          char.identity.characterId,
          'defense_ward_veil',
          95,
          'Rèn luyện lớp chắn khí tức',
          'practice'
        );
        const radarSvg = renderAttributesRadarSvg(prog);
        const check = checkSkillUnlockEligibility(
          prog,
          prog.skills.find((s) => s.skillId === 'dark_shadow_trace')!
        );

        if (aiCalls !== 0) {
          throw new Error(`Phát hiện ${aiCalls} lượt gọi AI không mong muốn.`);
        }
        if (!radarSvg.includes('<svg') || check.eligible) {
          throw new Error('Lỗi kết xuất biểu đồ radar hoặc kiểm tra điều kiện kỹ năng.');
        }
        return 'Khởi tạo, tính XP, kiểm tra điều kiện & dựng biểu đồ SVG hoàn toàn cục bộ (0 lượt gọi AI).';
      },
    },
  ];
}

export class ProgressionTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return buildProgressionTestDefinitions().map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const defs = buildProgressionTestDefinitions();
    const results: SimulatedTestResult[] = this.getInitialCases();
    onProgress?.([...results]);

    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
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
          detail: err instanceof Error ? err.message : 'Lỗi không xác định',
        };
      }
      onProgress?.([...results]);
    }

    return results;
  }
}
