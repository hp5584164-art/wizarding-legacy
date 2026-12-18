import type { AIManager } from '../ai/aiManager';
import type { CharacterManager } from '../character/characterManager';
import { createEmptyDraft } from '../character/characterManager';
import type { TimelineBranchEngine } from '../destiny/timelineBranchEngine';
import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { LoreEngine } from '../lore/loreEngine';
import type { ProgressionManager } from '../progression/progressionManager';
import type { APIKeyManager } from '../storage/apiKeyManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { DivergenceSeverityLevel as DivergenceLevel } from '../types/destinyTimeline';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import {
  buildHallRecordFromChronicles1991,
  HallOfPastLivesStore,
  type HallPastLifeRecord,
} from '../pastLives/hallOfPastLivesStore';
import {
  evaluateSortingPsychology,
  polishSortingMonologueWithAI,
} from './sortingHatEngine';
import type {
  ActionValidationResult,
  BloodStatusType,
  Canon1991Event,
  Canon1991Location,
  Canon1991NpcRuntimeState,
  CanonEventRuntimeRecord,
  ChroniclesChoiceOption,
  ChroniclesDialogueTurn,
  ChroniclesGamePhase,
  ChroniclesQuest,
  ChroniclesSaveSlotSummary,
  ChroniclesSaveState,
  ChroniclesSeason,
  ChroniclesStudentProfile,
  ChroniclesWeather,
  ChroniclesWorldClock,
  ConsequenceTimingKind,
  HistoricalChangeAudit,
  HogwartsGrade,
  HogwartsHouseId,
  HogwartsSubjectId,
  HousePointLedgerEntry,
  MultiAxisRelationship,
  PersonalityAxes,
  PortraitExpression,
  SortingCeremonyResult,
} from '../types/chronicles1991';
import {
  CHRONICLES_1991_SCHEMA_VERSION,
  HOUSE_LABELS_VI,
} from '../types/chronicles1991';
import {
  CANON_1991_EVENTS,
  CANON_1991_LOCATIONS,
  CANON_1991_NPCS,
  CHRONICLES_1991_SPELLS,
  INITIAL_QUESTS_1991,
  INITIAL_SUBJECTS_1991,
  SORTING_QUESTIONS_1991,
} from './canon1991Catalog';

const SAVE_STORAGE_PREFIX = 'wl_chronicles1991_saves_v1';

const WEEKDAYS_VI = [
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
  'Chủ Nhật',
];

const PHASE_ORDER: Record<ChroniclesGamePhase, number> = {
  MAIN_MENU: 0,
  CHARACTER_CREATION: 1,
  HOGWARTS_LETTER: 1,
  DIAGON_ALLEY: 2,
  KINGS_CROSS: 3,
  HOGWARTS_EXPRESS: 4,
  SORTING_CEREMONY: 5,
  FIRST_YEAR_GAMEPLAY: 6,
};

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export function computeSaveChecksum(save: Omit<ChroniclesSaveState, 'checksum'>): string {
  const canonical = JSON.stringify({
    schemaVersion: save.schemaVersion,
    saveId: save.saveId,
    ownerPlayerId: save.ownerPlayerId,
    phase: save.phase,
    activeTimelineId: save.activeTimelineId,
    studentId: save.student.characterId,
    houseId: save.student.houseId,
    worldMinutes: save.worldClock.totalMinutesFromStart,
    currentLocationId: save.currentLocationId,
    housePointsTotal: save.housePointsTotal,
    auditCount: save.historicalAuditLog.length,
    canonEvents: save.canonEvents,
  });
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `c1991_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export interface Chronicles1991EngineDeps {
  apiKeyManager: APIKeyManager;
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  characterManager: CharacterManager;
  progressionManager: ProgressionManager;
  worldManager: WorldManager;
  loreEngine: LoreEngine;
  livingWorldEngine: LivingWorldEngine;
  timelineBranchEngine: TimelineBranchEngine;
}

export interface NewStudent1991Input {
  firstName: string;
  lastName: string;
  gender: string;
  pronouns: string;
  birthDate: string;
  skinTone: string;
  hairColor: string;
  hairStyle: string;
  eyeColor: string;
  heightCategory: string;
  distinguishingMark: string;
  outfitStyle: string;
  hobbies: string;
  strengths: string;
  weaknesses: string;
  bloodStatus: BloodStatusType;
  wizardingTraditionNote: string;
  familySecret: string;
  economicBackground: 'wealthy' | 'comfortable' | 'modest' | 'struggling';
  familyRelationsNote: string;
  guardianName: string;
  pastBackground: string;
  personalSecret: string;
  personalityAxes: Partial<PersonalityAxes>;
  slotName?: string;
}

export class Chronicles1991Engine {
  private readonly deps: Chronicles1991EngineDeps;
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(deps: Chronicles1991EngineDeps) {
    this.deps = deps;
  }

  private async runWithLock<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.locks.set(key, next);
    try {
      return await next;
    } finally {
      if (this.locks.get(key) === next) {
        this.locks.delete(key);
      }
    }
  }

  private storageKey(playerId: string): string {
    return `${SAVE_STORAGE_PREFIX}:${playerId}`;
  }

  getLocationDef(locationId: string): Canon1991Location | null {
    return CANON_1991_LOCATIONS.find((l) => l.locationId === locationId) ?? null;
  }

  getCanonEventDef(canonEventId: string): Canon1991Event | null {
    return CANON_1991_EVENTS.find((e) => e.canonEventId === canonEventId) ?? null;
  }

  formatWorldClock(clock: ChroniclesWorldClock): string {
    const hh = String(clock.hour).padStart(2, '0');
    const mm = String(clock.minute).padStart(2, '0');
    return `${clock.weekday}, ${String(clock.day).padStart(2, '0')}/${String(clock.month).padStart(2, '0')}/${clock.year} · ${hh}:${mm} · ${clock.weather}`;
  }

  private computeClockFromMinutes(totalMinutesFromStart: number): ChroniclesWorldClock {
    // Mốc 0 phút = 31/08/1991 09:00 (Thứ Bảy, sáng nhận thư trước ngày tựu trường 01/09/1991)
    const startEpoch = Date.UTC(1991, 7, 31, 9, 0, 0);
    const currentMs = startEpoch + Math.max(0, totalMinutesFromStart) * 60_000;
    const d = new Date(currentMs);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    const jsDay = d.getUTCDay(); // 0=CN..6=T7
    const weekday = WEEKDAYS_VI[jsDay === 0 ? 6 : jsDay - 1];

    const season: ChroniclesSeason =
      month >= 9 && month <= 11
        ? 'Thu'
        : month === 12 || month <= 2
          ? 'Đông'
          : month >= 3 && month <= 5
            ? 'Xuân'
            : 'Hè';

    let weather: ChroniclesWeather = 'Nắng Thu Dịu';
    if (hour >= 20 || hour < 5) {
      weather = 'Đêm Sao Quang';
    } else if (season === 'Đông') {
      weather = 'Tuyết Đầu Mùa';
    } else if ((day + hour) % 5 === 0) {
      weather = 'Sương Mù Hồ Đen';
    } else if ((day + hour) % 7 === 0) {
      weather = 'Mưa Phùn Cổ Trấn';
    }

    let holidayOrBreakLabel: string | null = null;
    if (month === 9 && day === 1) holidayOrBreakLabel = 'Ngày Tựu Trường Hogwarts (1/9/1991)';
    if (month === 10 && day === 31) holidayOrBreakLabel = 'Lễ Hội Halloween';
    if (month === 12 && day >= 20 && day <= 31) holidayOrBreakLabel = 'Kỳ Nghỉ Đông & Giáng Sinh';

    return {
      year,
      month,
      day,
      weekday,
      hour,
      minute,
      season,
      weather,
      academicTerm: month === 8 ? 'Chuẩn bị nhập học 1991' : 'Học kỳ I · Niên khóa 1991–1992',
      holidayOrBreakLabel,
      totalMinutesFromStart: Math.max(0, totalMinutesFromStart),
    };
  }

  /**
   * Khởi tạo hành trình năm học Hogwarts 1991–1992 với một nhân vật người chơi độc lập.
   * Không ghi đè Harry Potter hay nhân vật Prompt 01–14 cũ.
   */
  async startNew1991Chronicle(
    playerId: string,
    input: NewStudent1991Input
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    const cleanFirst = (input.firstName || '').trim();
    const cleanLast = (input.lastName || '').trim();
    if (!cleanFirst || !cleanLast) {
      return { ok: false, error: 'Họ và Tên học sinh không được để trống.' };
    }
    const fullName = `${cleanFirst} ${cleanLast}`;
    if (
      /^(harry potter|hermione granger|ron weasley|draco malfoy)$/i.test(fullName)
    ) {
      return {
        ok: false,
        error: 'Nhân vật người chơi phải độc lập và không thay thế nhân vật nguyên tác.',
      };
    }

    // Tạo nhân vật chuẩn trong CharacterManager để kế thừa toàn bộ Prompt 03–14
    const draft = createEmptyDraft(playerId);
    const lineage =
      input.bloodStatus === 'pure_blood'
        ? 'wizarding_family'
        : input.bloodStatus === 'half_blood'
          ? 'mixed_heritage'
          : 'no_magic_tradition';

    draft.data.identity.fullName = fullName;
    draft.data.identity.nickname = cleanFirst;
    draft.data.identity.birthDate = input.birthDate || '1980-05-14';
    draft.data.identity.startingAge = 11;
    draft.data.identity.gender = input.gender || 'Khác';
    draft.data.identity.pronouns = input.pronouns || 'Tôi / Bạn';
    draft.data.identity.originRegion = 'Luân Đôn (1991)';
    draft.data.appearance.skinTone = input.skinTone || 'warm_ivory';
    draft.data.appearance.hairColor = input.hairColor || 'obsidian';
    draft.data.appearance.hairStyle = input.hairStyle || 'short_layered';
    draft.data.appearance.eyeColor = input.eyeColor || 'deep_espresso';
    draft.data.appearance.heightCategory = input.heightCategory || 'average';
    draft.data.appearance.distinguishingMark = input.distinguishingMark || 'none';
    draft.data.appearance.outfitStyle = input.outfitStyle || 'academy_robe';
    draft.data.background.magicLineage = lineage;
    draft.data.background.socialStanding =
      input.economicBackground === 'wealthy'
        ? 'high_status'
        : input.economicBackground === 'struggling'
          ? 'hardship'
          : 'ordinary';
    draft.data.background.familyNote =
      input.familyRelationsNote || 'Gia đình bình dị, tôn trọng lựa chọn tự lập.';
    draft.data.past.importantRelative = input.guardianName || 'Người giám hộ';
    draft.data.past.compiledBiography =
      input.pastBackground || 'Lớn lên bình yên trước khi nhận thư cú Hogwarts mùa hè 1991.';
    draft.data.personality.strengths = input.strengths || 'Quan sát tinh tế';
    draft.data.personality.weaknesses = input.weaknesses || 'Đôi lúc do dự trước điều chưa rõ';
    draft.data.personality.likes = input.hobbies || 'Đọc sách cổ, dạo phố đêm';
    draft.data.personality.prominentTraits = `${draft.data.personality.strengths}; ${draft.data.personality.weaknesses}`;
    draft.data.personality.naturalDescription = `Tân sinh viên Hogwarts năm học 1991 (${draft.data.personality.likes}), luôn tự do quyết định hành động của mình.`;
    draft.data.secrets.personalSecret.text =
      input.personalSecret || 'Luôn cảm nhận tiếng ngân khẽ khi chạm vào cổ vật phép thuật.';
    draft.data.secrets.familySecret.text =
      input.familySecret || 'Gia đình cất giữ một bức thư phong ấn chưa từng mở.';

    const charRes = await this.deps.characterManager.finalizeCharacter(playerId, draft);
    if (!charRes.ok || !charRes.data) {
      return { ok: false, error: charRes.error || 'Không thể khởi tạo nhân vật mới.' };
    }
    const createdChar = charRes.data;
    await this.deps.progressionManager.ensureProgression(playerId, createdChar);
    await this.deps.worldManager.ensureCharacterWorldState(playerId, createdChar);

    const axes: PersonalityAxes = {
      courage: input.personalityAxes.courage ?? 55,
      ambition: input.personalityAxes.ambition ?? 50,
      curiosity: input.personalityAxes.curiosity ?? 65,
      loyalty: input.personalityAxes.loyalty ?? 60,
      empathy: input.personalityAxes.empathy ?? 60,
      caution: input.personalityAxes.caution ?? 55,
      confidence: input.personalityAxes.confidence ?? 52,
      patience: input.personalityAxes.patience ?? 58,
      selfishness: input.personalityAxes.selfishness ?? 25,
      emotionalControl: input.personalityAxes.emotionalControl ?? 55,
    };

    const student: ChroniclesStudentProfile = {
      characterId: createdChar.identity.characterId,
      ownerPlayerId: playerId,
      firstName: cleanFirst,
      lastName: cleanLast,
      fullName,
      gender: draft.data.identity.gender,
      pronouns: draft.data.identity.pronouns,
      birthDate: draft.data.identity.birthDate,
      skinTone: draft.data.appearance.skinTone,
      hairColor: draft.data.appearance.hairColor,
      hairStyle: draft.data.appearance.hairStyle,
      eyeColor: draft.data.appearance.eyeColor,
      heightCategory: draft.data.appearance.heightCategory,
      distinguishingMark: draft.data.appearance.distinguishingMark,
      outfitStyle: draft.data.appearance.outfitStyle,
      hobbies: draft.data.personality.likes,
      strengths: draft.data.personality.strengths,
      weaknesses: draft.data.personality.weaknesses,
      origin: {
        bloodStatus: input.bloodStatus,
        magicLineage: lineage,
        wizardingTraditionNote:
          input.wizardingTraditionNote ||
          (input.bloodStatus === 'muggle_born'
            ? 'Gia đình hoàn toàn không có phép thuật.'
            : 'Có người thân am hiểu đời sống phù thủy.'),
        familySecret: draft.data.secrets.familySecret.text,
        economicBackground: input.economicBackground,
        familyRelationsNote: draft.data.background.familyNote,
        guardianName: draft.data.past.importantRelative,
        pastBackground: draft.data.past.compiledBiography,
        personalSecret: draft.data.secrets.personalSecret.text,
      },
      personalityAxes: axes,
      playerCanActAgainstTraits: true,
      lockedByPlayer: true,
      houseId: null,
      houseConfirmedBySorting: false,
      wandSummary: null,
    };

    const clock = this.computeClockFromMinutes(0);
    const npcStates: Record<string, Canon1991NpcRuntimeState> = {};
    const relationships: Record<string, MultiAxisRelationship> = {};

    for (const npc of CANON_1991_NPCS) {
      const slot =
        npc.scheduleByHour.find(
          (s) => clock.hour >= s.startHour && clock.hour < s.endHour
        ) ?? npc.scheduleByHour[0];
      npcStates[npc.npcId] = {
        npcId: npc.npcId,
        currentLocationId: slot.locationId,
        currentActivity: slot.activity,
        emotionalState: npc.npcId === 'npc_hp_draco' ? 'Confident' : 'Neutral',
        memoryLog: [],
        knownFactsAboutPlayer: [],
        willInteractWithPlayer: true,
        refusalReason: null,
      };
      relationships[npc.npcId] = {
        npcId: npc.npcId,
        friendship: 0,
        trust: npc.npcId === 'npc_hp_hagrid' ? 25 : 15,
        affection: 0,
        respect: npc.npcId === 'npc_hp_dumbledore' ? 20 : 10,
        rivalry: 0,
        hostility: 0,
        admiration: 0,
        romanticInterest: 0,
        romanceConsented: false,
        historyReasons: ['Chưa từng tiếp xúc trực tiếp trước ngày nhập học 1991.'],
      };
    }

    const canonEvents: Record<string, CanonEventRuntimeRecord> = {};
    for (const ev of CANON_1991_EVENTS) {
      canonEvents[ev.canonEventId] = {
        canonEventId: ev.canonEventId,
        status: ev.canonEventId === 'cevt_1991_hogwarts_letter' ? 'ACTIVE' : 'PENDING',
        modifiedSummary: null,
        lastEvaluatedAt: new Date().toISOString(),
        causedByActionId: null,
        timelineId: 'tl_root_canon_1991',
      };
    }

    const spells: Record<string, { spellId: string; unlocked: boolean; accuracy: number; castsAttempted: number; castsSucceeded: number; failureCount: number }> = {};
    for (const sp of CHRONICLES_1991_SPELLS) {
      spells[sp.spellId] = {
        spellId: sp.spellId,
        unlocked: false,
        accuracy: 15,
        castsAttempted: 0,
        castsSucceeded: 0,
        failureCount: 0,
      };
    }

    const baseSave: Omit<ChroniclesSaveState, 'checksum'> = {
      schemaVersion: CHRONICLES_1991_SCHEMA_VERSION,
      saveId: uid('save1991'),
      slotName: (input.slotName || '').trim() || `Hành trình ${cleanFirst} (1991)`,
      ownerPlayerId: playerId,
      updatedAt: new Date().toISOString(),
      isAutoSave: false,
      phase: 'HOGWARTS_LETTER',
      activeTimelineId: 'tl_root_canon_1991',
      highestDivergenceLevel: 0,
      student,
      sortingResult: null,
      worldClock: clock,
      currentLocationId: 'loc_ext_london_home',
      unlockedLocationIds: ['loc_ext_london_home'],
      activeNpcId: null,
      npcStates,
      relationships,
      inventoryItemIds: [],
      discoveredSecrets: [],
      flags: { started_1991_chronicle: true },
      canonEvents,
      historicalAuditLog: [],
      personalChronicle: [
        `Tối 31/08/1991 — ${fullName} nhận được phong thư sáp tím từ Trường Phù Thủy & Pháp Sư Hogwarts.`,
      ],
      worldChronicle: [
        'Khởi tạo Dòng Lịch Sử Gốc 1991: Harry Potter, Ron Weasley, Hermione Granger và toàn khóa năm nhất chuẩn bị nhập học.',
      ],
      subjects: deepClone(INITIAL_SUBJECTS_1991),
      spells,
      housePointsTotal: {
        gryffindor: 0,
        slytherin: 0,
        ravenclaw: 0,
        hufflepuff: 0,
      },
      housePointLedger: [],
      quests: deepClone(INITIAL_QUESTS_1991),
      hp: 100,
      maxHp: 100,
      lifeStatus: 'ALIVE',
      lifeEndReason: null,
      recordedInHallId: null,
      dialogueLog: [
        {
          turnId: uid('turn'),
          speakerKind: 'NARRATOR',
          speakerName: 'Biên Niên Sử 1991',
          text: `Sáng cuối tháng Tám năm 1991, một con cú nâu lặng lẽ đáp xuống bậu cửa sổ, để lại phong thư giấy da dày đóng dấu sáp tím Hogwarts đề tên "${fullName}". Ngày mai lúc 11 giờ sáng, chuyến tàu từ Sân Ga 9¾ sẽ rời Luân Đôn.`,
          worldTimeLabel: this.formatWorldClock(clock),
          locationId: 'loc_ext_london_home',
          usedAI: false,
        },
      ],
    };

    const fullSave: ChroniclesSaveState = {
      ...baseSave,
      checksum: computeSaveChecksum(baseSave),
    };
    await this.saveGame(playerId, fullSave, { asAutoSave: false });
    return { ok: true, data: fullSave };
  }

  /**
   * Trả về các lựa chọn tình huống hợp lệ theo Phase, Location và Trạng thái thế giới hiện tại.
   */
  getContextualChoices(save: ChroniclesSaveState): ChroniclesChoiceOption[] {
    const opts: ChroniclesChoiceOption[] = [];

    if (save.phase === 'HOGWARTS_LETTER') {
      opts.push(
        {
          choiceId: 'opt_read_letter_to_diagon',
          label: 'Mở phong thư Hogwarts và lên đường tới Hẻm Xéo chuẩn bị hành trang',
          hint: 'Nhận thư nhập học, mở khóa Hẻm Xéo và tiến tới ngày tựu trường.',
          actionKind: 'ADVANCE_PHASE',
        },
        {
          choiceId: 'opt_reflect_quietly',
          label: 'Đọc kỹ danh sách sách năm nhất và giữ kín tâm sự trước khi ngủ',
          hint: 'Quan sát thận trọng không vội vàng.',
          actionKind: 'OBSERVE',
        }
      );
      return opts;
    }

    if (save.phase === 'DIAGON_ALLEY') {
      if (!save.flags.obtained_first_wand) {
        opts.push({
          choiceId: 'opt_visit_ollivander',
          label: 'Bước vào tiệm Ollivander đo cỡ tay và tìm cây đũa phép cộng hưởng',
          hint: 'Gặp nghệ nhân Garrick Ollivander và nhận đũa phép + mở khóa Lumos.',
          actionKind: 'EXPLORE_OBJECT',
          targetObjectId: 'obj_ollivander_wand',
          targetNpcId: 'npc_hp_ollivander',
        });
      }
      if (!save.flags.bought_school_supplies) {
        opts.push({
          choiceId: 'opt_buy_books',
          label: 'Mua bộ sách giáo khoa Năm Nhất tại Tiệm Phú Quý & Cơ Hàn',
          hint: 'Hoàn tất hành trang học tập năm nhất.',
          actionKind: 'EXPLORE_OBJECT',
          targetObjectId: 'obj_flourish_books',
        });
      }
      opts.push({
        choiceId: 'opt_observe_draco_diagon',
        label: 'Quan sát cậu bé tóc bạch kim đang thử áo chùng gần cửa tiệm',
        hint: 'Draco Malfoy đang đứng cùng cha mẹ; giữ khoảng cách quan sát.',
        actionKind: 'TALK_NPC',
        targetNpcId: 'npc_hp_draco',
      });
      if (save.flags.obtained_first_wand && save.flags.bought_school_supplies) {
        opts.push({
          choiceId: 'opt_go_kings_cross',
          label: 'Khởi hành tới Nhà Ga King’s Cross sáng ngày 01/09/1991',
          hint: 'Tiến sang Sân Ga 9¾ lúc 10:35 sáng.',
          actionKind: 'ADVANCE_PHASE',
        });
      }
      return opts;
    }

    if (save.phase === 'KINGS_CROSS') {
      opts.push(
        {
          choiceId: 'opt_talk_ginny_ron',
          label: 'Bắt chuyện cùng gia đình Weasley gần rào gạch giữa sân ga 9 và 10',
          hint: 'Gặp Ron Weasley và cô bé Ginny Weasley (10 tuổi, năm nay chưa nhập học).',
          actionKind: 'TALK_NPC',
          targetNpcId: 'npc_hp_ron',
        },
        {
          choiceId: 'opt_board_express',
          label: 'Bước qua cổng gạch Sân Ga 9¾ và lên chuyến tàu Hogwarts Express',
          hint: 'Lên tàu trước giờ khởi hành 11:00 sáng.',
          actionKind: 'ADVANCE_PHASE',
        },
        {
          choiceId: 'opt_observe_kings_cross',
          label: 'Im lặng tự tìm lối qua hàng rào mà không hỏi ai',
          hint: 'Tự quan sát và hành động độc lập.',
          actionKind: 'REFUSE_OR_SILENCE',
        }
      );
      return opts;
    }

    if (save.phase === 'HOGWARTS_EXPRESS') {
      opts.push(
        {
          choiceId: 'opt_express_harry_ron',
          label: 'Gõ cửa toa tàu của Harry Potter và Ron Weasley',
          hint: 'Trò chuyện tự nhiên hoặc xem Thẻ Dumbledore từ Ếch Sô-cô-la.',
          actionKind: 'TALK_NPC',
          targetNpcId: 'npc_hp_harry',
        },
        {
          choiceId: 'opt_express_hermione',
          label: 'Giúp Hermione Granger và Neville Longbottom tìm chú cóc Trevor',
          hint: 'Gặp Hermione khi cô ấy đang đi dọc hành lang tàu.',
          actionKind: 'TALK_NPC',
          targetNpcId: 'npc_hp_hermione',
        },
        {
          choiceId: 'opt_express_draco',
          label: 'Đối đáp khi Draco Malfoy ghé qua hành lang khoang tàu',
          hint: 'Draco giữ thái độ kiêu hãnh đặc trưng và dò xét xuất thân của bạn.',
          actionKind: 'TALK_NPC',
          targetNpcId: 'npc_hp_draco',
        },
        {
          choiceId: 'opt_express_skip_social',
          label: 'Đóng cửa khoang ngồi đọc sách riêng cho tới khi tàu tới Hogsmeade',
          hint: 'Không ép phải kết bạn với bất kỳ ai trên tàu.',
          actionKind: 'REFUSE_OR_SILENCE',
        },
        {
          choiceId: 'opt_arrive_sorting',
          label: 'Xuống tàu theo bác Hagrid qua Hồ Đen tới Lễ Phân Loại Đại Sảnh',
          hint: 'Bắt đầu nghi lễ Chiếc Mũ Phân Loại.',
          actionKind: 'ADVANCE_PHASE',
        }
      );
      return opts;
    }

    if (save.phase === 'FIRST_YEAR_GAMEPLAY') {
      const presentNpcs = this.getNpcsAtLocation(save, save.currentLocationId);
      for (const npc of presentNpcs.slice(0, 3)) {
        opts.push({
          choiceId: `opt_talk_${npc.npcId}`,
          label: `Trò chuyện với ${npc.fullName} (${npc.roleTitle})`,
          hint: `Trạng thái: ${npc.runtime.currentActivity}`,
          actionKind: 'TALK_NPC',
          targetNpcId: npc.npcId,
        });
      }
      const loc = this.getLocationDef(save.currentLocationId);
      if (loc) {
        for (const obj of loc.interactables.slice(0, 2)) {
          opts.push({
            choiceId: `opt_inspect_${obj.objectId}`,
            label: `Kiểm tra: ${obj.name}`,
            hint: obj.description,
            actionKind: 'EXPLORE_OBJECT',
            targetObjectId: obj.objectId,
          });
        }
      }
      if (
        save.canonEvents.cevt_1991_flying_remembrall?.status === 'PENDING' &&
        save.currentLocationId === 'loc_acad_greenhouse'
      ) {
        opts.push({
          choiceId: 'opt_intervene_remembrall',
          label: '[Can thiệp Canon] Can ngăn trước khi Draco ném Quả Cầu Gợi Nhớ',
          hint: 'Tạo biến đổi lịch sử LEVEL 3: ngăn vụ bay đuổi nhau -> Harry không vào đội Quidditch sớm như nguyên tác.',
          actionKind: 'CANON_INTERVENE',
          targetCanonEventId: 'cevt_1991_flying_remembrall',
          divergenceImpact: 3,
        });
      }
      if (save.canonEvents.cevt_1991_halloween_troll?.status === 'PENDING') {
        opts.push({
          choiceId: 'opt_intervene_halloween_warn',
          label: '[Can thiệp Canon] Báo sớm cho Cô McGonagall về sự vắng mặt của Hermione trước Halloween',
          hint: 'Tạo biến đổi lịch sử LEVEL 3: thay đổi diễn biến đêm Quỷ Khổng Lồ Halloween.',
          actionKind: 'CANON_INTERVENE',
          targetCanonEventId: 'cevt_1991_halloween_troll',
          divergenceImpact: 3,
        });
      }
      opts.push({
        choiceId: 'opt_observe_area',
        label: 'Quan sát xung quanh & ghi chép biến động thời gian',
        hint: 'Tiến thêm 45 phút mà không làm phiền ai.',
        actionKind: 'OBSERVE',
      });
    }

    return opts;
  }

  getNpcsAtLocation(save: ChroniclesSaveState, locationId: string) {
    return CANON_1991_NPCS.filter(
      (bp) => save.npcStates[bp.npcId]?.currentLocationId === locationId
    ).map((bp) => ({
      ...bp,
      runtime: save.npcStates[bp.npcId],
      relation: save.relationships[bp.npcId],
    }));
  }

  /**
   * Tiến thời gian đồng bộ toàn thế giới (World Clock + NPC Schedules + Delayed Consequences + Event Triggers).
   */
  advanceWorldClock(save: ChroniclesSaveState, addMinutes: number): ChroniclesSaveState {
    const nextClock = this.computeClockFromMinutes(
      save.worldClock.totalMinutesFromStart + Math.max(0, addMinutes)
    );
    save.worldClock = nextClock;

    // Cập nhật lịch trình tự chủ của từng NPC 1991 khi đã vào năm học
    if (save.phase === 'FIRST_YEAR_GAMEPLAY') {
      for (const bp of CANON_1991_NPCS) {
        if (bp.npcId === 'npc_hp_ginny' || bp.npcId === 'npc_hp_ollivander') continue;
        const slot =
          bp.scheduleByHour.find(
            (s) => nextClock.hour >= s.startHour && nextClock.hour < s.endHour
          ) ?? bp.scheduleByHour[0];
        const st = save.npcStates[bp.npcId];
        if (st && slot) {
          st.currentLocationId = slot.locationId;
          st.currentActivity = slot.activity;
        }
      }
    }

    this.evaluateCanonEvents(save, 'WORLD_CLOCK', 'time_progression');
    return save;
  }

  /**
   * Chuyển pha hoặc thực hiện lựa chọn cấu trúc.
   */
  async executeChoice(
    playerId: string,
    save: ChroniclesSaveState,
    choiceId: string
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const choices = this.getContextualChoices(next);
      const choice = choices.find((c) => c.choiceId === choiceId);
      if (!choice) {
        return { ok: false, error: 'Lựa chọn không hợp lệ tại thời điểm/địa điểm hiện tại.' };
      }

      if (choice.actionKind === 'ADVANCE_PHASE') {
        this.handleAdvancePhase(next);
      } else if (choice.actionKind === 'TALK_NPC' && choice.targetNpcId) {
        this.handleTalkNpc(next, choice.targetNpcId, choice.label);
      } else if (choice.actionKind === 'EXPLORE_OBJECT' && choice.targetObjectId) {
        this.handleInspectObject(next, choice.targetObjectId);
      } else if (choice.actionKind === 'REFUSE_OR_SILENCE') {
        this.advanceWorldClock(next, 25);
        next.activeNpcId = null;
        next.dialogueLog.push({
          turnId: uid('turn'),
          speakerKind: 'PLAYER',
          speakerName: next.student.fullName,
          text: choice.label,
          worldTimeLabel: this.formatWorldClock(next.worldClock),
          locationId: next.currentLocationId,
          usedAI: false,
        });
        next.dialogueLog.push({
          turnId: uid('turn'),
          speakerKind: 'NARRATOR',
          speakerName: 'Biên Niên Sử 1991',
          text: 'Bạn giữ sự lặng lẽ độc lập của mình. Những người xung quanh tiếp tục cuộc trò chuyện riêng của họ mà không ai ép buộc bạn tham gia.',
          worldTimeLabel: this.formatWorldClock(next.worldClock),
          locationId: next.currentLocationId,
          usedAI: false,
        });
      } else if (choice.actionKind === 'CANON_INTERVENE' && choice.targetCanonEventId) {
        await this.applyCanonInterventionInternal(next, {
          canonEventId: choice.targetCanonEventId,
          interventionType: 'PREVENTED',
          cause: choice.label,
          consequence:
            choice.targetCanonEventId === 'cevt_1991_flying_remembrall'
              ? 'Bạn kịp thời giữ Quả Cầu Gợi Nhớ lại trên mặt đất; Draco hậm hực bỏ đi, còn Harry không cần bổ nhào bắt cầu trong tiết bay đầu tiên.'
              : 'Cô McGonagall lập tức cho tìm Hermione sớm trước khi Quỷ Khổng Lồ tràn lên tầng hầm; bộ ba Harry–Ron–Hermione chưa cùng nhau chiến đấu đêm Halloween.',
          divergenceLevel: choice.divergenceImpact ?? 3,
          actor: next.student.fullName,
          trigger: choice.choiceId,
          timingKind: 'IMMEDIATE',
          grantFlag:
            choice.targetCanonEventId === 'cevt_1991_flying_remembrall'
              ? 'prevented_flying_remembrall_duel'
              : 'warned_mcgonagall_early_halloween',
        });
      } else {
        this.advanceWorldClock(next, 45);
        next.dialogueLog.push({
          turnId: uid('turn'),
          speakerKind: 'NARRATOR',
          speakerName: 'Biên Niên Sử 1991',
          text: `Bạn dành thời gian quan sát tinh tế quanh ${this.getLocationDef(next.currentLocationId)?.name ?? next.currentLocationId}. Nhịp sống thường nhật của Hogwarts vẫn đang dịch chuyển theo thời gian thực.`,
          worldTimeLabel: this.formatWorldClock(next.worldClock),
          locationId: next.currentLocationId,
          usedAI: false,
        });
      }

      this.trimDialogueLog(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: next };
    });
  }

  private handleAdvancePhase(save: ChroniclesSaveState): void {
    if (save.phase === 'HOGWARTS_LETTER') {
      save.flags.read_hogwarts_letter = true;
      if (!save.inventoryItemIds.includes('item_1991_acceptance_letter')) {
        save.inventoryItemIds.push('item_1991_acceptance_letter');
      }
      save.canonEvents.cevt_1991_hogwarts_letter.status = 'COMPLETED';
      save.canonEvents.cevt_1991_diagon_prep.status = 'ACTIVE';
      save.phase = 'DIAGON_ALLEY';
      save.currentLocationId = 'loc_ext_diagon_alley';
      if (!save.unlockedLocationIds.includes('loc_ext_diagon_alley')) {
        save.unlockedLocationIds.push('loc_ext_diagon_alley');
      }
      save.quests.quest_1991_hogwarts_arrival.steps[0].completed = true;
      // 31/08/1991 14:15 tại Hẻm Xéo (315 phút sau 09:00)
      save.worldClock = this.computeClockFromMinutes(315);
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: 'Hẻm Xéo (1991)',
        text: 'Bức tường gạch sau quán Cái Vạc Lủng tách ra, mở trước mắt bạn con phố lát đá cuội Hẻm Xéo tấp nập phụ huynh và tân sinh viên năm nhất chuẩn bị cho niên khóa 1991–1992.',
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
      return;
    }

    if (save.phase === 'DIAGON_ALLEY') {
      save.canonEvents.cevt_1991_diagon_prep.status = 'COMPLETED';
      save.phase = 'KINGS_CROSS';
      save.currentLocationId = 'loc_ext_kings_cross';
      if (!save.unlockedLocationIds.includes('loc_ext_kings_cross')) {
        save.unlockedLocationIds.push('loc_ext_kings_cross');
      }
      // 01/09/1991 10:35 (1535 phút sau 31/08 09:00)
      save.worldClock = this.computeClockFromMinutes(1535);
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: 'Ga King’s Cross · Sân Ga 9¾',
        text: 'Sáng 01/09/1991 tại nhà ga King’s Cross, làn hơi nước trắng muốt cuộn quanh đầu máy đỏ thẫm mang tên Hogwarts Express. Đồng hồ ga chỉ 10:35 — còn 25 phút trước giờ tàu chuyển bánh.',
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
      return;
    }

    if (save.phase === 'KINGS_CROSS') {
      save.flags.crossed_platform_barrier = true;
      save.phase = 'HOGWARTS_EXPRESS';
      save.currentLocationId = 'loc_ext_hogwarts_express';
      if (!save.unlockedLocationIds.includes('loc_ext_hogwarts_express')) {
        save.unlockedLocationIds.push('loc_ext_hogwarts_express');
      }
      save.canonEvents.cevt_1991_express_trio_meeting.status = 'ACTIVE';
      save.quests.quest_1991_hogwarts_arrival.steps[2].completed = true;
      // 01/09/1991 12:15 trên tàu (1635 phút sau 31/08 09:00)
      save.worldClock = this.computeClockFromMinutes(1635);
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: 'Chuyến Tàu Hogwarts Express',
        text: 'Đoàn tàu rời Luân Đôn đúng 11 giờ trưa. Ngoài cửa sổ, những cánh đồng xanh dần thay bằng đồi núi mù sương. Bạn có thể ghé thăm các toa tàu hoặc giữ sự riêng tư cho mình.',
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
      return;
    }

    if (save.phase === 'HOGWARTS_EXPRESS') {
      save.canonEvents.cevt_1991_express_trio_meeting.status = 'COMPLETED';
      save.canonEvents.cevt_1991_sorting_ceremony.status = 'ACTIVE';
      save.phase = 'SORTING_CEREMONY';
      save.currentLocationId = 'loc_acad_great_hall';
      if (!save.unlockedLocationIds.includes('loc_acad_great_hall')) {
        save.unlockedLocationIds.push('loc_acad_great_hall');
      }
      // 01/09/1991 19:20 Lễ Phân Loại (2060 phút sau 31/08 09:00)
      save.worldClock = this.computeClockFromMinutes(2060);
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: 'Đại Sảnh Đường Hogwarts',
        text: 'Bác Hagrid dẫn đoàn tân sinh viên vượt mặt Hồ Đen tối thẫm tới bến đá dưới chân lâu đài. Cô McGonagall mở hai cánh cửa gỗ sồi lớn vào Đại Sảnh rực sáng hàng nghìn ngọn nến, đặt chiếc ghế đẩu cùng Chiếc Mũ Phân Loại cũ kỹ trước mặt mọi người.',
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
    }
  }

  private handleInspectObject(save: ChroniclesSaveState, objectId: string): void {
    const loc = this.getLocationDef(save.currentLocationId);
    const obj = loc?.interactables.find((o) => o.objectId === objectId);
    if (!obj) return;

    this.advanceWorldClock(save, 20);
    if (obj.grantsItemId && !save.inventoryItemIds.includes(obj.grantsItemId)) {
      save.inventoryItemIds.push(obj.grantsItemId);
    }
    if (obj.grantsFlag) {
      save.flags[obj.grantsFlag] = true;
    }
    if (obj.unlocksLocationId && !save.unlockedLocationIds.includes(obj.unlocksLocationId)) {
      save.unlockedLocationIds.push(obj.unlocksLocationId);
    }

    if (objectId === 'obj_ollivander_wand') {
      save.student.wandSummary =
        'Gỗ Tầm Bì (Holly/Cypress) 11 inch · Lõi Lông Bờm Kỳ Lân · Đàn hồi tinh tế';
      save.spells.spell_lumos.unlocked = true;
      save.activeNpcId = 'npc_hp_ollivander';
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NPC',
        speakerName: 'Garrick Ollivander',
        npcId: 'npc_hp_ollivander',
        expression: 'Surprised',
        text: `“Kỳ lạ thật... sau ba lần thử bất thành, cây đũa ${save.student.wandSummary} lại phát ra tia sáng vàng ấm áp ngay khi chạm tay con, ${save.student.firstName}. Hãy nhớ, chính cây đũa chọn lấy phù thủy.”`,
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
    } else if (objectId === 'obj_flourish_books') {
      save.quests.quest_1991_hogwarts_arrival.steps[1].completed = Boolean(
        save.flags.obtained_first_wand
      );
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: 'Tiệm Sách Phú Quý & Cơ Hàn',
        text: 'Bạn đã mua đầy đủ bộ sách Năm Nhất: Sách Bùa Chú Chuẩn Bậc 1, Sơ Cấp Biến Hình, Một Nghìn Thảo Dược Và Nấm Huyền Bí.',
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
    } else if (objectId === 'obj_chocolate_frog_card' || objectId === 'obj_modern_magic_tome' || objectId === 'obj_hagrid_tea_table') {
      if (save.quests.quest_1991_corridor_secret.status === 'LOCKED') {
        save.quests.quest_1991_corridor_secret.status = 'ACTIVE';
      }
      save.quests.quest_1991_corridor_secret.steps[0].completed = true;
      if (
        save.inventoryItemIds.includes('item_1991_dumbledore_card') &&
        save.flags.researched_flamel_in_library
      ) {
        if (!save.unlockedLocationIds.includes('loc_acad_corridor_east')) {
          save.unlockedLocationIds.push('loc_acad_corridor_east');
        }
        save.flags.unlocked_third_floor_corridor = true;
        save.discoveredSecrets.push('secret_nicolas_flamel_1991');
      }
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: obj.name,
        text: `${obj.description} Bạn ghi lại manh mối quan trọng vào sổ tay cá nhân.`,
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
    } else {
      save.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: obj.name,
        text: obj.description,
        worldTimeLabel: this.formatWorldClock(save.worldClock),
        locationId: save.currentLocationId,
        usedAI: false,
      });
    }
    this.evaluateCanonEvents(save, save.student.fullName, `inspect:${objectId}`);
  }

  private handleTalkNpc(save: ChroniclesSaveState, npcId: string, playerUtterance: string): void {
    const bp = CANON_1991_NPCS.find((n) => n.npcId === npcId);
    const runtime = save.npcStates[npcId];
    const rel = save.relationships[npcId];
    if (!bp || !runtime || !rel) return;

    this.advanceWorldClock(save, 15);
    save.activeNpcId = npcId;

    save.dialogueLog.push({
      turnId: uid('turn'),
      speakerKind: 'PLAYER',
      speakerName: save.student.fullName,
      text: playerUtterance,
      worldTimeLabel: this.formatWorldClock(save.worldClock),
      locationId: save.currentLocationId,
      usedAI: false,
    });

    // Kiểm tra thái độ & ranh giới tri thức (NPC không tự dưng thân thiết hoặc biết bí mật người chơi)
    let expression: PortraitExpression = 'Neutral';
    let replyText = '';

    if (rel.hostility >= 45) {
      expression = 'Angry';
      runtime.willInteractWithPlayer = false;
      runtime.refusalReason = 'Hiềm khích trước đó chưa được tháo gỡ.';
      replyText = `${bp.nickname} lạnh lùng quay mặt đi: “Tôi không thấy có lý do gì phải trò chuyện lúc này, ${save.student.lastName}.”`;
    } else if (npcId === 'npc_hp_draco') {
      expression = rel.respect >= 35 ? 'Confident' : 'Suspicious';
      if (save.student.origin.bloodStatus === 'muggle_born' && rel.friendship < 20) {
        replyText = `Draco nhướng mày đánh giá áo chùng của bạn từ trên xuống dưới: “Ta đoán gia đình cậu chẳng quen biết ai trong Bộ Pháp Thuật đâu nhỉ? Ở Hogwarts, chọn đúng bạn mới là khôn ngoan.”`;
        rel.rivalry = Math.min(100, rel.rivalry + 4);
      } else {
        replyText = `Draco gật nhẹ cằm với vẻ kiêu hãnh: “Nếu cậu biết nhìn xa trông rộng, cứ quan sát bàn Slytherin và cách Giáo sư Snape làm việc. Đừng để đám ồn ào kéo chân.”`;
        rel.respect = Math.min(100, rel.respect + 4);
      }
      rel.historyReasons.push(`Trao đổi ngắn tại ${this.getLocationDef(save.currentLocationId)?.name ?? save.currentLocationId}`);
    } else if (npcId === 'npc_hp_snape') {
      expression = rel.respect >= 40 ? 'Neutral' : 'Suspicious';
      const potionsMastery = save.subjects.potions.masteryScore;
      if (potionsMastery >= 25) {
        replyText = `Giáo sư Snape hạ giọng sắc lạnh: “Ít nhất ${save.student.lastName} chưa làm nổ vạc như vài kẻ bất cẩn. Đừng tự mãn — sự chuẩn xác mới là thước đo duy nhất ở hầm ngục này.”`;
        rel.respect = Math.min(100, rel.respect + 5);
      } else {
        replyText = `Giáo sư Snape nhìn thẳng vào bạn không chớp mắt: “Tôi không có thời gian cho lời xã giao vô thưởng vô phạt. Nếu muốn ở lại lớp Độc Dược, hãy chứng minh bằng kết quả trên vạc.”`;
      }
      rel.historyReasons.push('Giáo sư Snape đánh giá thái độ dựa trên thực tế học tập.');
    } else if (npcId === 'npc_hp_hermione') {
      expression = rel.friendship >= 25 ? 'Happy' : 'Confident';
      replyText = `Hermione ôm chồng sách dày, nói nhanh nhưng rõ ràng: “Mình là Hermione Granger. Nếu cậu cũng đang tìm hiểu về lịch sử Hogwarts hoặc luyện phát âm bùa chú, mình có ghi chú lại toàn bộ chương một rồi đấy!”`;
      rel.friendship = Math.min(100, rel.friendship + 6);
      rel.trust = Math.min(100, rel.trust + 4);
      rel.historyReasons.push('Trao đổi học thuật cởi mở cùng Hermione.');
    } else if (npcId === 'npc_hp_harry') {
      expression = rel.friendship >= 20 ? 'Happy' : 'Neutral';
      if (save.currentLocationId === 'loc_ext_hogwarts_express') {
        if (!save.inventoryItemIds.includes('item_1991_dumbledore_card')) {
          save.inventoryItemIds.push('item_1991_dumbledore_card');
          save.flags.collected_flamel_card_hint = true;
        }
        replyText = `Harry hơi ngượng khi nghe mọi người nhắc tới vết sẹo, rồi mỉm cười đưa bạn xem tấm thẻ Ếch Sô-cô-la: “Chào ${save.student.firstName}, ngồi cùng cho đỡ chật nhé! Tấm thẻ thầy Dumbledore này có nhắc tới một người tên Nicolas Flamel đấy.”`;
      } else {
        replyText = `Harry chỉnh nhẹ gọng kính tròn: “Mọi thứ ở lâu đài lớn hơn mình tưởng nhiều. Cậu làm quen với lịch học tuần này chưa?”`;
      }
      rel.friendship = Math.min(100, rel.friendship + 6);
      rel.trust = Math.min(100, rel.trust + 5);
      rel.historyReasons.push('Nói chuyện thẳng thắn cùng Harry Potter.');
    } else if (npcId === 'npc_hp_ron') {
      expression = 'Happy';
      replyText = `Ron cười thân thiện, vẫy tay ra hiệu cạnh cô em gái tóc đỏ: “Đừng lo nếu cậu thấy cổng sân ga hơi lạ, mấy năm đầu anh Fred với George cũng toàn trêu bọn mình thế thôi! Mình là Ron Weasley.”`;
      rel.friendship = Math.min(100, rel.friendship + 6);
      rel.historyReasons.push('Làm quen vui vẻ cùng Ron Weasley.');
    } else if (npcId === 'npc_hp_dumbledore') {
      expression = 'Neutral';
      replyText = `Hiệu trưởng Dumbledore khẽ gật đầu qua cặp kính bán nguyệt: “Chào mừng ${save.student.firstName} đến với Hogwarts năm 1991. Tôi chỉ biết những gì mắt thấy tai nghe trong lâu đài này — phần câu chuyện của con ra sao, chính lựa chọn của con sẽ tự cất lời.”`;
      rel.respect = Math.min(100, rel.respect + 4);
    } else {
      expression = 'Happy';
      replyText = `${bp.fullName} mỉm cười đáp lời: “Rất vui được gặp ${save.student.firstName}. Hãy giữ vững tinh thần trong năm học đầu tiên này nhé.”`;
      rel.friendship = Math.min(100, rel.friendship + 4);
    }

    runtime.emotionalState = expression;
    runtime.memoryLog.push({
      timestamp: this.formatWorldClock(save.worldClock),
      summary: `Đã trò chuyện cùng ${save.student.fullName}: "${playerUtterance.slice(0, 70)}"`,
      witnessedDirectly: true,
    });
    if (runtime.memoryLog.length > 15) {
      runtime.memoryLog = runtime.memoryLog.slice(-15);
    }

    save.dialogueLog.push({
      turnId: uid('turn'),
      speakerKind: 'NPC',
      speakerName: bp.fullName,
      npcId: bp.npcId,
      expression,
      text: replyText,
      worldTimeLabel: this.formatWorldClock(save.worldClock),
      locationId: save.currentLocationId,
      usedAI: false,
    });
  }

  /**
   * Thực hiện Lễ Phân Loại chuyên sâu (Prompt 17):
   * - Người chơi KHÔNG tự bấm chọn Nhà; Chiếc Mũ chấm điểm đa trục, phát hiện giằng co & lựa chọn bản lề hoàn toàn cục bộ.
   * - Chỉ dùng AI (nếu bật & có key) để trau chuốt văn phong 3 nhịp độc thoại sau khi đã chốt Nhà bất biến.
   * - Sau khi xác nhận, Nhà được khóa bất biến (confirmedImmutable=true, locked=true).
   */
  async performSortingCeremony(
    playerId: string,
    save: ChroniclesSaveState,
    answers: Record<string, string>,
    optionsOrLegacyHouse?:
      | HogwartsHouseId
      | {
          allowAICall?: boolean;
          pastLives?: HallPastLifeRecord[];
          hallStore?: HallOfPastLivesStore;
        }
  ): Promise<StorageOperationResult<{ save: ChroniclesSaveState; sortingResult: SortingCeremonyResult }>> {
    if (save.student.houseConfirmedBySorting && save.student.houseId) {
      return {
        ok: false,
        error: 'Kết quả Lễ Phân Loại đã được hệ thống khóa xác nhận, không thể phân loại lại.',
      };
    }

    const opts =
      optionsOrLegacyHouse && typeof optionsOrLegacyHouse === 'object'
        ? optionsOrLegacyHouse
        : {};

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);

      let pastLives: HallPastLifeRecord[] = [];
      try {
        pastLives = opts.pastLives ?? (opts.hallStore ?? new HallOfPastLivesStore()).list();
      } catch {
        pastLives = [];
      }

      const evalRes = evaluateSortingPsychology({
        questions: SORTING_QUESTIONS_1991,
        answers,
        student: next.student,
        pastLives,
      });
      if (!evalRes.ok) {
        return { ok: false, error: evalRes.error };
      }

      const sortingResult: SortingCeremonyResult = evalRes.result;

      // Nếu bật AI và có key: chỉ trau chuốt câu chữ 3 nhịp độc thoại dựa trên Nhà đã chốt sẵn
      if (opts.allowAICall) {
        const polishedBeats = await polishSortingMonologueWithAI(
          sortingResult,
          next.student,
          {
            aiManager: this.deps.aiManager,
            apiKeyManager: this.deps.apiKeyManager,
            playerId,
            allowAICall: true,
          }
        );
        sortingResult.monologueBeats = polishedBeats;
        sortingResult.hatMonologue = `${polishedBeats.beat1Listen}\n\n${polishedBeats.beat2Conflict}\n\n${polishedBeats.beat3Verdict}`;
      }

      const assignedHouse = sortingResult.assignedHouse;
      const houseMeta = HOUSE_LABELS_VI[assignedHouse];

      next.student.houseId = assignedHouse;
      next.student.houseConfirmedBySorting = true;
      next.sortingResult = sortingResult;
      next.phase = 'FIRST_YEAR_GAMEPLAY';
      next.flags.sorting_ceremony_done = true;
      next.canonEvents.cevt_1991_sorting_ceremony.status = 'COMPLETED';

      const commonRoomId = `loc_hw_${assignedHouse}_common`;
      const defaultUnlock = [
        commonRoomId,
        'loc_acad_great_hall',
        'loc_acad_classrooms',
        'loc_hw_potions_dungeon',
        'loc_acad_library',
        'loc_acad_greenhouse',
        'loc_acad_infirmary',
        'loc_hw_faculty_office',
        'loc_acad_courtyard',
        'loc_nat_lake',
      ];
      for (const locId of defaultUnlock) {
        if (!next.unlockedLocationIds.includes(locId)) {
          next.unlockedLocationIds.push(locId);
        }
      }
      next.currentLocationId = commonRoomId;
      // Sáng hôm sau Thứ Hai 02/09/1991 08:00 bắt đầu ngày học đầu tiên (2820 phút sau 31/08 09:00)
      next.worldClock = this.computeClockFromMinutes(2820);

      next.quests.quest_1991_hogwarts_arrival.steps[3].completed = true;
      next.quests.quest_1991_hogwarts_arrival.status = 'COMPLETED';
      next.quests.quest_1991_hogwarts_arrival.resolutionPath = `Phân loại vào Nhà ${houseMeta.name}`;
      next.quests.quest_1991_first_week_studies.status = 'ACTIVE';

      next.personalChronicle.unshift(
        `01/09/1991 — Chiếc Mũ Phân Loại xướng tên ${next.student.fullName} vào Nhà ${houseMeta.name} (${sortingResult.reasoningSummary})`
      );
      next.worldChronicle.unshift(
        `Lễ Phân Loại 1991 khép lại: Khóa tân sinh viên bắt đầu tuần học đầu tiên tại Hogwarts.`
      );
      next.dialogueLog.push(
        {
          turnId: uid('turn'),
          speakerKind: 'SYSTEM',
          speakerName: 'Chiếc Mũ Phân Loại · Nhịp 1 (Lắng Nghe)',
          text: sortingResult.monologueBeats.beat1Listen,
          worldTimeLabel: '01/09/1991 · 19:35',
          locationId: 'loc_acad_great_hall',
          usedAI: sortingResult.monologueBeats.polishedByAI,
        },
        {
          turnId: uid('turn'),
          speakerKind: 'SYSTEM',
          speakerName: 'Chiếc Mũ Phân Loại · Nhịp 2 (Cân Nhắc)',
          text: sortingResult.monologueBeats.beat2Conflict,
          worldTimeLabel: '01/09/1991 · 19:36',
          locationId: 'loc_acad_great_hall',
          usedAI: sortingResult.monologueBeats.polishedByAI,
        },
        {
          turnId: uid('turn'),
          speakerKind: 'SYSTEM',
          speakerName: 'Chiếc Mũ Phân Loại · Nhịp 3 (Phán Quyết)',
          text: `${sortingResult.monologueBeats.beat3Verdict} Cả bàn dài Nhà ${houseMeta.name} đồng loạt đứng dậy vỗ tay vang dội Đại Sảnh.`,
          worldTimeLabel: this.formatWorldClock(next.worldClock),
          locationId: 'loc_acad_great_hall',
          usedAI: sortingResult.monologueBeats.polishedByAI,
        }
      );

      this.advanceWorldClock(next, 0);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: { save: next, sortingResult } };
    });
  }

  /**
   * Kiểm tra tính hợp lệ của hành động tự do (Free Action Input):
   * - Không cho phép AI hay người chơi vượt rào vị trí, thời gian, khả năng, hoặc quyền truy cập.
   */
  validateFreeAction(save: ChroniclesSaveState, rawInput: string): ActionValidationResult {
    const clean = (rawInput || '').trim();
    if (!clean) {
      return {
        valid: false,
        reason: 'Bạn chưa nhập hành động nào.',
        blockedBy: 'ABILITY',
        normalizedIntent: '',
      };
    }

    const lower = clean.toLowerCase();

    // Kiểm tra ép phép thuật cấp cao chưa học
    if (/(avada kedavra|crucio|imperio|expecto patronum|protego|sectumsempra)/i.test(lower)) {
      return {
        valid: false,
        reason: 'Học sinh năm nhất chưa đủ năng lực, kiến thức hay điều kiện để thi triển bùa chú cấp cao này.',
        blockedBy: 'ABILITY',
        normalizedIntent: 'blocked_overpowered_spell',
      };
    }

    if (/alohomora/i.test(lower) && !save.spells.spell_alohomora?.unlocked) {
      return {
        valid: false,
        reason: 'Bạn chưa học được bùa mở khóa Alohomora (yêu cầu Bùa Chú >= 28 và 2 tiết học).',
        blockedBy: 'ABILITY',
        normalizedIntent: 'blocked_unlearned_alohomora',
      };
    }

    // Kiểm tra di chuyển tới khu vực đang khóa
    if (lower.includes('hogsmeade') && !save.unlockedLocationIds.includes('loc_ext_hogsmeade')) {
      return {
        valid: false,
        reason: 'Làng Hogsmeade bị khóa đối với học sinh Năm Nhất (yêu cầu Năm Ba có giấy phép hoặc lối đi bí mật).',
        blockedBy: 'ACCESS',
        normalizedIntent: 'blocked_hogsmeade_year1',
      };
    }

    if (
      (lower.includes('tầng ba') || lower.includes('hành lang cấm') || lower.includes('gương erised')) &&
      !save.unlockedLocationIds.includes('loc_acad_corridor_east')
    ) {
      return {
        valid: false,
        reason: 'Hành lang tầng ba đang bị phong tỏa; bạn chưa có manh mối hoặc điều kiện tiếp cận.',
        blockedBy: 'ACCESS',
        normalizedIntent: 'blocked_forbidden_corridor',
      };
    }

    // Kiểm tra dịch chuyển sai giai đoạn/địa điểm
    if (
      save.phase === 'HOGWARTS_EXPRESS' &&
      (lower.includes('hẻm xéo') || lower.includes('đại sảnh'))
    ) {
      return {
        valid: false,
        reason: 'Bạn đang ngồi trên chuyến tàu Hogwarts Express đang chạy — chưa thể rời khỏi tàu tới địa điểm đó.',
        blockedBy: 'LOCATION',
        normalizedIntent: 'blocked_wrong_location_express',
      };
    }

    return {
      valid: true,
      reason: 'Hành động hợp lệ trong ranh giới vị trí, thời gian và năng lực hiện tại.',
      normalizedIntent: lower.includes('tránh') || lower.includes('rời') || lower.includes('không trả lời')
        ? 'avoid_or_decline'
        : lower.includes('quan sát') || lower.includes('nhìn')
          ? 'observe'
          : lower.includes('hỏi') || lower.includes('nói') || lower.includes('gặp')
            ? 'converse'
            : 'free_action',
    };
  }

  /**
   * Lọc đảm bảo AI không bao giờ cướp quyền tự quyết của người chơi:
   * - Không tự quyết định lời nói, suy nghĩ, tình cảm, tha thứ hay Nhà của người chơi.
   */
  sanitizeNarrativeForPlayerAgency(text: string): string {
    const clean = (text || '').trim();
    if (!clean) return '';
    // Loại bỏ câu khẳng định ép nội tâm/quyết định thay người chơi nếu AI lỡ sinh ra
    return clean
      .replace(/bạn (lập tức yêu|tha thứ hoàn toàn|quyết định chọn nhà|buộc phải nói)/gi, 'khung cảnh xung quanh khẽ chuyển động, chờ phản ứng của bạn')
      .slice(0, 1200);
  }

  /**
   * Thực thi hành động tự do (hỗ trợ cả Gemini qua AI Manager / Server Proxy nếu được cấu hình,
   * và fallback quy tắc tiếng Việt đầy đủ khi offline / không có AI).
   */
  async submitFreeAction(
    playerId: string,
    save: ChroniclesSaveState,
    rawInput: string,
    options?: {
      allowAICall?: boolean;
      hallStore?: HallOfPastLivesStore;
      serverNarrator?: (payload: {
        locationName: string;
        studentName: string;
        houseId: string | null;
        presentNpcs: string[];
        playerInput: string;
      }) => Promise<{ ok: boolean; text?: string }>;
    }
  ): Promise<
    StorageOperationResult<{
      save: ChroniclesSaveState;
      validation: ActionValidationResult;
      usedAI: boolean;
    }>
  > {
    if (save.lifeStatus === 'ENDED_DEATH' || save.lifeStatus === 'ENDED_COMPLETED') {
      return {
        ok: false,
        error: 'Kiếp sống hiện tại đã khép lại. Hãy nhấn "Khởi Đầu Kiếp Mới" để bắt đầu hành trình mới.',
      };
    }

    const validation = this.validateFreeAction(save, rawInput);
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.reason,
      };
    }

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const cleanInput = rawInput.trim();
      const lower = cleanInput.toLowerCase();

      this.advanceWorldClock(next, 15);
      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'PLAYER',
        speakerName: next.student.fullName,
        text: cleanInput,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI: false,
      });

      // Xác định NPC được nhắc tên (nếu có mặt ở vị trí hiện tại)
      const presentNpcs = this.getNpcsAtLocation(next, next.currentLocationId);
      const mentionedNpc = presentNpcs.find(
        (n) =>
          lower.includes(n.nickname.toLowerCase()) ||
          lower.includes(n.fullName.toLowerCase())
      );

      let narrativeText = '';
      let usedAI = false;
      let speakerName = 'Người Dẫn Chuyện 1991';
      let speakerKind: ChroniclesDialogueTurn['speakerKind'] = 'NARRATOR';
      let npcId: string | undefined;
      let expression: PortraitExpression | undefined;

      // Ưu tiên 1: Client BYOK nếu người chơi đã nhập Key & bật AI
      if (options?.allowAICall && this.apiKeyOrManagerReady() && Boolean(this.deps.apiKeyManager.loadApiKey())) {
        const aiRes = await this.deps.aiManager.execute({
          taskType: 'standard_ai',
          playerId,
          maxOutputTokens: 280,
          prompt: [
            `Bạn là Narrator cho RPG WIZARDING LEGACY năm học 1991–1992 tại ${this.getLocationDef(next.currentLocationId)?.name ?? next.currentLocationId}.`,
            `Nhân vật người chơi: ${next.student.fullName} (Nhà: ${next.student.houseId ?? 'Chưa phân loại'}).`,
            `NPC hiện diện tại chỗ: ${presentNpcs.map((n) => `${n.fullName} (${n.runtime.currentActivity})`).join('; ') || 'Không có ai'}.`,
            `Hành động tự do người chơi vừa thực hiện: "${cleanInput}".`,
            `QUY TẮC BẮT BUỘC: Chỉ miêu tả bối cảnh và phản ứng hợp lý của NPC trong 2-3 câu tiếng Việt. TUYỆT ĐỐI KHÔNG viết thay lời nói, suy nghĩ, tình cảm hay quyết định tiếp theo của người chơi. Không bịa điểm Nhà hay mở khóa phép cấm.`,
          ].join('\n'),
        });
        if (aiRes.ok && aiRes.text.trim()) {
          narrativeText = this.sanitizeNarrativeForPlayerAgency(aiRes.text);
          usedAI = true;
        }
      }

      // Ưu tiên 2: Server-side Gemini proxy nếu được cấu hình trên máy chủ & người chơi bật AI
      if (!narrativeText && options?.allowAICall && options?.serverNarrator) {
        try {
          const srvRes = await options.serverNarrator({
            locationName: this.getLocationDef(next.currentLocationId)?.name ?? next.currentLocationId,
            studentName: next.student.fullName,
            houseId: next.student.houseId,
            presentNpcs: presentNpcs.map((n) => `${n.fullName} (${n.runtime.currentActivity})`),
            playerInput: cleanInput,
          });
          if (srvRes.ok && srvRes.text?.trim()) {
            narrativeText = this.sanitizeNarrativeForPlayerAgency(srvRes.text);
            usedAI = true;
          }
        } catch {
          // Graceful fallback sang tường thuật cục bộ
        }
      }

      if (!narrativeText) {
        if (validation.normalizedIntent === 'avoid_or_decline') {
          next.activeNpcId = null;
          narrativeText = `Bạn chọn lặng lẽ tránh mặt và giữ khoảng cách an toàn. Không ai ép buộc bạn tiếp tục cuộc trò chuyện tại ${this.getLocationDef(next.currentLocationId)?.name ?? 'đây'}.`;
          if (mentionedNpc) {
            const rel = next.relationships[mentionedNpc.npcId];
            rel.rivalry = Math.min(100, rel.rivalry + 2);
            rel.historyReasons.push('Người chơi chủ động né tránh tương tác.');
          }
        } else if (mentionedNpc) {
          speakerKind = 'NPC';
          speakerName = mentionedNpc.fullName;
          npcId = mentionedNpc.npcId;
          next.activeNpcId = npcId;
          expression =
            validation.normalizedIntent === 'observe'
              ? 'Suspicious'
              : mentionedNpc.npcId === 'npc_hp_draco'
                ? 'Confident'
                : 'Neutral';
          const rel = next.relationships[npcId];
          rel.trust = Math.min(100, rel.trust + 2);
          next.npcStates[npcId].emotionalState = expression;
          next.npcStates[npcId].memoryLog.push({
            timestamp: this.formatWorldClock(next.worldClock),
            summary: `${next.student.firstName} hành động: "${cleanInput.slice(0, 70)}"`,
            witnessedDirectly: true,
          });
          narrativeText =
            validation.normalizedIntent === 'observe'
              ? `${mentionedNpc.fullName} nhận thấy ánh mắt quan sát của bạn trong lúc ${mentionedNpc.runtime.currentActivity.toLowerCase()}, khẽ dừng lại một nhịp rồi tiếp tục việc của mình.`
              : `${mentionedNpc.fullName} quay sang lắng nghe hành động của bạn ("${cleanInput}") và đáp lại đúng chừng mực với tính cách ${mentionedNpc.personalitySummary.toLowerCase()}`;
        } else {
          narrativeText = `Bạn thực hiện hành động "${cleanInput}" tại ${this.getLocationDef(next.currentLocationId)?.name ?? next.currentLocationId}. Khung cảnh xung quanh phản hồi nhẹ nhàng và chờ bước đi tiếp theo từ bạn.`;
        }
      }

      // Phát hiện tình huống liều lĩnh nguy hiểm gây hao tổn sinh lực (HP <= 0 -> tự động khép lại một kiếp)
      let hazardMsg = '';
      if (/(lời nguyền chết chóc|vật nguyền rủa|lao vào quỷ khổng lồ|uống độc dược hỏng|té từ chổi)/i.test(lower)) {
        const currentHp = typeof next.hp === 'number' ? next.hp : 100;
        const dmg = /(lời nguyền chết chóc|lao vào quỷ khổng lồ)/i.test(lower) ? 100 : 40;
        next.hp = Math.max(0, currentHp - dmg);
        if (next.hp <= 0) {
          next.lifeStatus = 'ENDED_DEATH';
          next.lifeEndReason = `Ngã xuống sau biến cố nghiêm trọng khi thực hiện hành động: "${cleanInput.slice(0, 120)}".`;
          hazardMsg = ` Biến cố nghiêm trọng khiến sinh lực cạn kiệt (HP: 0/${next.maxHp ?? 100}).`;
          if (!next.recordedInHallId) {
            const hallStore = options?.hallStore ?? new HallOfPastLivesStore();
            const summary = buildHallRecordFromChronicles1991(next, {
              reasonKind: 'death',
              causeOfEnd: next.lifeEndReason,
            });
            const recordId = `life_${next.student.characterId}_${next.saveId.replace(/(__autosave)+$/, '')}`;
            const hallRec = hallStore.recordLifeEnd({ id: recordId, ...summary });
            next.recordedInHallId = hallRec.id;
            next.personalChronicle.unshift(`[Khép lại một kiếp] ${summary.causeOfEnd}`);
          }
        } else {
          hazardMsg = ` Hành động mạo hiểm khiến bạn bị thương nặng (HP còn ${next.hp}/${next.maxHp ?? 100}).`;
        }
      }

      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind,
        speakerName,
        npcId,
        expression,
        text: `${narrativeText}${hazardMsg}`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI,
      });
      this.trimDialogueLog(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: { save: next, validation, usedAI } };
    });
  }

  /**
   * Di chuyển tới địa điểm Hogwarts / ngoại vi có kiểm tra điều kiện truy cập.
   */
  async travelToLocation(
    playerId: string,
    save: ChroniclesSaveState,
    targetLocationId: string
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    const loc = this.getLocationDef(targetLocationId);
    if (!loc) {
      return { ok: false, error: 'Không tìm thấy địa điểm đích.' };
    }
    if (!save.unlockedLocationIds.includes(targetLocationId)) {
      return {
        ok: false,
        error: `Khu vực "${loc.name}" hiện đang khóa và chưa đủ điều kiện mở.`,
      };
    }
    if (loc.requiredHouseId && save.student.houseId !== loc.requiredHouseId) {
      return {
        ok: false,
        error: `Chỉ học sinh thuộc Nhà ${HOUSE_LABELS_VI[loc.requiredHouseId].name} mới có quyền vào ${loc.name}.`,
      };
    }
    const phaseOrder = PHASE_ORDER[save.phase];
    if (loc.requiredPhaseMinOrder && phaseOrder < loc.requiredPhaseMinOrder) {
      return {
        ok: false,
        error: `Bạn chưa tiến tới giai đoạn phù hợp để tới ${loc.name}.`,
      };
    }

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      next.currentLocationId = targetLocationId;
      next.activeNpcId = null;
      this.advanceWorldClock(next, Math.max(5, loc.travelMinutesFromAcademy));
      const present = this.getNpcsAtLocation(next, targetLocationId);
      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: loc.name,
        text: `${loc.description}${present.length > 0 ? ` Tại đây có: ${present.map((p) => p.fullName).join(', ')}.` : ''}`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: targetLocationId,
        usedAI: false,
      });
      this.trimDialogueLog(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: next };
    });
  }

  /**
   * School Life: Tham gia tiết học, nộp bài tập, luyện phép thuật có xác suất thành công/thất bại & kỳ thi.
   */
  async attendSubjectLesson(
    playerId: string,
    save: ChroniclesSaveState,
    subjectId: HogwartsSubjectId
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    if (save.phase !== 'FIRST_YEAR_GAMEPLAY') {
      return { ok: false, error: 'Chỉ có thể tham gia tiết học sau khi hoàn thành Lễ Phân Loại.' };
    }
    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const subj = next.subjects[subjectId];
      if (!subj) return { ok: false, error: 'Không tìm thấy môn học.' };

      next.currentLocationId = subj.locationId;
      this.advanceWorldClock(next, 90);
      subj.lessonsCompleted += 1;
      subj.masteryScore = Math.min(100, subj.masteryScore + 12);

      // Mở khóa phép thuật năm nhất hợp lý theo môn học
      if (subjectId === 'charms' && subj.lessonsCompleted >= 1 && !next.spells.spell_wingardium_leviosa.unlocked) {
        next.spells.spell_wingardium_leviosa.unlocked = true;
      }
      if (subjectId === 'charms' && subj.lessonsCompleted >= 2 && subj.masteryScore >= 28 && !next.spells.spell_alohomora.unlocked) {
        next.spells.spell_alohomora.unlocked = true;
      }
      if (subjectId === 'transfiguration' && subj.masteryScore >= 22 && !next.spells.spell_verdimillious.unlocked) {
        next.spells.spell_verdimillious.unlocked = true;
      }

      // Cập nhật nhiệm vụ tuần học đầu tiên
      const totalLessons = Object.values(next.subjects).reduce(
        (sum, s) => sum + s.lessonsCompleted,
        0
      );
      if (totalLessons >= 2) {
        next.quests.quest_1991_first_week_studies.steps[0].completed = true;
      }

      // Cộng điểm Nhà hợp lệ nếu đạt cột mốc thực hành xuất sắc & có giáo viên chứng kiến
      if (next.student.houseId && subj.lessonsCompleted === 1 && subjectId !== 'potions') {
        this.recordHousePointChange(next, {
          houseId: next.student.houseId,
          delta: 5,
          reason: `Trả lời đúng trọng tâm bài giảng ${subj.nameVi}`,
          awardedBy: subj.professorName,
          validEventId: `lesson_${subjectId}_${subj.lessonsCompleted}`,
        });
      }

      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'NARRATOR',
        speakerName: subj.nameVi,
        text: `Bạn hoàn thành buổi học cùng ${subj.professorName}. Độ thành thạo môn tăng lên ${subj.masteryScore}/100.`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: subj.locationId,
        usedAI: false,
      });

      this.checkStudyQuestCompletion(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: next };
    });
  }

  async submitHomeworkOrExam(
    playerId: string,
    save: ChroniclesSaveState,
    subjectId: HogwartsSubjectId,
    mode: 'homework' | 'exam'
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    if (save.phase !== 'FIRST_YEAR_GAMEPLAY') {
      return { ok: false, error: 'Chưa vào năm học chính thức.' };
    }
    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const subj = next.subjects[subjectId];
      if (!subj) return { ok: false, error: 'Môn học không tồn tại.' };
      if (mode === 'exam' && subj.lessonsCompleted < 1) {
        return { ok: false, error: 'Cần tham dự ít nhất 1 tiết học trước khi làm bài kiểm tra.' };
      }

      this.advanceWorldClock(next, mode === 'exam' ? 60 : 40);
      if (mode === 'homework') {
        subj.homeworkSubmitted += 1;
        subj.masteryScore = Math.min(100, subj.masteryScore + 8);
      } else {
        subj.examTaken = true;
        subj.masteryScore = Math.min(100, subj.masteryScore + 10);
        const s = subj.masteryScore;
        const grade: HogwartsGrade =
          s >= 80 ? 'O' : s >= 60 ? 'E' : s >= 40 ? 'A' : s >= 25 ? 'P' : s >= 12 ? 'D' : 'T';
        subj.latestGrade = grade;
      }

      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'SYSTEM',
        speakerName: subj.professorName,
        text:
          mode === 'homework'
            ? `Đã ghi nhận bài tập ${subj.nameVi}. Độ nắm vững hiện tại: ${subj.masteryScore}/100.`
            : `Kết quả kiểm tra ${subj.nameVi}: Xếp loại ${subj.latestGrade}.`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI: false,
      });
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: next };
    });
  }

  async practiceSpell(
    playerId: string,
    save: ChroniclesSaveState,
    spellId: string
  ): Promise<StorageOperationResult<{ save: ChroniclesSaveState; succeeded: boolean; message: string }>> {
    const def = CHRONICLES_1991_SPELLS.find((s) => s.spellId === spellId);
    const prog = save.spells[spellId];
    if (!def || !prog) {
      return { ok: false, error: 'Phép thuật không tồn tại.' };
    }
    if (!prog.unlocked) {
      return { ok: false, error: `Chưa mở khóa ${def.name}: ${def.unlockRequirementLabel}.` };
    }

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const nextProg = next.spells[spellId];
      this.advanceWorldClock(next, 25);
      nextProg.castsAttempted += 1;

      // Học sinh mới có thể thất bại thực sự nếu độ chính xác chưa đủ cao
      const threshold = def.difficulty * 22;
      const effectiveRoll = nextProg.accuracy + (nextProg.castsAttempted * 12);
      const succeeded = effectiveRoll >= threshold;

      if (succeeded) {
        nextProg.castsSucceeded += 1;
        nextProg.accuracy = Math.min(100, nextProg.accuracy + 16);
        next.quests.quest_1991_first_week_studies.steps[1].completed = true;
      } else {
        nextProg.failureCount += 1;
        nextProg.accuracy = Math.min(100, nextProg.accuracy + 9);
      }

      const msg = succeeded
        ? `Thi triển ${def.name} thành công! Độ chuẩn xác tăng lên ${nextProg.accuracy}%.`
        : `Đầu đũa chỉ tóe tia sáng yếu rồi vụt tắt — bạn chưa đủ ổn định cổ tay cho ${def.name} (cần luyện thêm, độ chuẩn xác hiện ${nextProg.accuracy}%).`;

      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'SYSTEM',
        speakerName: 'Luyện Tập Phép Thuật',
        text: msg,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI: false,
      });
      this.checkStudyQuestCompletion(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: { save: next, succeeded, message: msg } };
    });
  }

  private checkStudyQuestCompletion(save: ChroniclesSaveState): void {
    const q = save.quests.quest_1991_first_week_studies;
    if (q && q.status === 'ACTIVE' && q.steps.every((s) => s.completed)) {
      q.status = 'COMPLETED';
      q.resolutionPath = 'Hoàn thành chương trình thực hành tuần đầu tiên';
    }
  }

  private recordHousePointChange(
    save: ChroniclesSaveState,
    entry: Omit<HousePointLedgerEntry, 'entryId' | 'worldTimestamp'>
  ): void {
    if (!entry.validEventId) return;
    const rec: HousePointLedgerEntry = {
      ...entry,
      entryId: uid('hp'),
      worldTimestamp: this.formatWorldClock(save.worldClock),
    };
    save.housePointLedger.unshift(rec);
    save.housePointsTotal[entry.houseId] = Math.max(
      0,
      (save.housePointsTotal[entry.houseId] ?? 0) + entry.delta
    );
  }

  /**
   * Đánh giá điều kiện sự kiện Canon thay vì chỉ nhìn ngày tháng:
   * - Kiểm tra nhân vật còn sống, vật phẩm tồn tại, tiền đề hoàn thành, cờ ngăn chặn/biến đổi.
   */
  evaluateCanonEvents(save: ChroniclesSaveState, actor: string, trigger: string): void {
    for (const def of CANON_1991_EVENTS) {
      const rt = save.canonEvents[def.canonEventId];
      if (!rt || rt.status === 'PREVENTED' || rt.status === 'REPLACED' || rt.status === 'COMPLETED') {
        continue;
      }
      const cond = def.conditions;
      if (cond.preventIfFlags?.some((f) => Boolean(save.flags[f]))) {
        rt.status = 'PREVENTED';
        rt.lastEvaluatedAt = new Date().toISOString();
        continue;
      }
      const prereqsOk =
        !cond.requiredPrereqEventIds ||
        cond.requiredPrereqEventIds.every(
          (pid) =>
            save.canonEvents[pid]?.status === 'COMPLETED' ||
            save.canonEvents[pid]?.status === 'MODIFIED'
        );
      const itemsOk =
        !cond.requiredExistingItems ||
        cond.requiredExistingItems.every((it) => save.inventoryItemIds.includes(it));

      if (prereqsOk && itemsOk && rt.status === 'PENDING' && save.phase === 'FIRST_YEAR_GAMEPLAY') {
        // Khi điều kiện tiền đề thỏa mãn trong năm học, kích hoạt trạng thái có thể diễn ra (ACTIVE), chưa tự hoàn thành ngay
        if (def.canonEventId === 'cevt_1991_first_potions_lesson' || def.canonEventId === 'cevt_1991_flamel_mystery') {
          rt.status = 'ACTIVE';
          rt.lastEvaluatedAt = new Date().toISOString();
          save.historicalAuditLog.unshift({
            auditId: uid('audit'),
            eventId: def.canonEventId,
            trigger,
            actor,
            timestamp: this.formatWorldClock(save.worldClock),
            previousState: 'PENDING',
            newState: 'ACTIVE',
            cause: 'Đủ điều kiện tiền đề & vật phẩm liên quan',
            consequence: `${def.title} bước vào trạng thái sẵn sàng xảy ra.`,
            divergenceLevel: 0,
            timingKind: 'CONDITIONAL',
            timelineId: save.activeTimelineId,
            source: 'CANON_EVALUATOR',
          });
        }
      }
    }
  }

  /**
   * Ghi nhận Can Thiệp Lịch Sử & Tích hợp Alternate Timeline (Prompt 13):
   * - Không sửa đổi ORIGINAL_CANON.
   * - Chỉ tạo nhánh timeline mới khi DivergenceLevel >= 3.
   */
  private async applyCanonInterventionInternal(
    save: ChroniclesSaveState,
    params: {
      canonEventId: string;
      interventionType: 'MODIFIED' | 'PREVENTED' | 'REPLACED';
      cause: string;
      consequence: string;
      divergenceLevel: DivergenceLevel;
      actor: string;
      trigger: string;
      timingKind: ConsequenceTimingKind;
      grantFlag?: string;
    }
  ): Promise<void> {
    const rt = save.canonEvents[params.canonEventId];
    const def = this.getCanonEventDef(params.canonEventId);
    if (!rt || !def) return;

    const prevStatus = rt.status;
    rt.status = params.interventionType;
    rt.modifiedSummary = params.consequence;
    rt.lastEvaluatedAt = new Date().toISOString();
    rt.causedByActionId = params.trigger;

    if (params.grantFlag) {
      save.flags[params.grantFlag] = true;
    }
    if (params.divergenceLevel > save.highestDivergenceLevel) {
      save.highestDivergenceLevel = params.divergenceLevel;
    }

    // Chỉ tạo Alternate Timeline khi Divergence Level >= 3
    if (params.divergenceLevel >= 3 && save.activeTimelineId === 'tl_root_canon_1991') {
      const playerId = save.ownerPlayerId;
      const listRes = await this.deps.characterManager.listCharacters(playerId, playerId);
      const foundChar = listRes.data?.find(
        (c) => c.identity.characterId === save.student.characterId
      );
      if (foundChar) {
        const branchRes = await this.deps.timelineBranchEngine.createAlternateTimelineBranch({
          actorPlayerId: playerId,
          character: foundChar,
          parentTimelineId: 'tl_root_canon_1991',
          timelineName: `Nhánh 1991: ${def.title}`,
          timelineDescription: params.consequence,
          originEventId: params.canonEventId,
          divergencePointSummary: params.cause,
          ownershipScope: 'PERSONAL',
          compatibilityMode: 'CANON_DIVERGENT',
          divergenceLevel: params.divergenceLevel,
          initialDelta: {
            entityType: 'historical_event',
            entityId: params.canonEventId,
            newValueSummary: params.consequence,
            reason: params.cause,
          },
        });
        if (branchRes.ok && branchRes.data) {
          save.activeTimelineId = branchRes.data.branch.timelineId;
        }
      }
      if (save.activeTimelineId === 'tl_root_canon_1991') {
        save.activeTimelineId = `tl_alt_1991_${params.canonEventId}`;
      }
    }

    rt.timelineId = save.activeTimelineId;
    save.historicalAuditLog.unshift({
      auditId: uid('audit'),
      eventId: params.canonEventId,
      trigger: params.trigger,
      actor: params.actor,
      timestamp: this.formatWorldClock(save.worldClock),
      previousState: prevStatus,
      newState: params.interventionType,
      cause: params.cause,
      consequence: params.consequence,
      divergenceLevel: params.divergenceLevel,
      timingKind: params.timingKind,
      timelineId: save.activeTimelineId,
      source: 'PLAYER_ACTION',
    });

    save.personalChronicle.unshift(
      `[Phân Nhánh Cấp ${params.divergenceLevel}] ${params.cause} -> ${params.consequence}`
    );
    save.worldChronicle.unshift(
      `Biến đổi sự kiện "${def.title}": ${params.consequence} (Nhánh: ${save.activeTimelineId}).`
    );
    save.dialogueLog.push({
      turnId: uid('turn'),
      speakerKind: 'SYSTEM',
      speakerName: `Dynamic Canon · Mức ${params.divergenceLevel}`,
      text: `${params.consequence} (Lịch sử gốc vẫn được giữ nguyên vẹn trong kho Original Canon để đối chiếu.)`,
      worldTimeLabel: this.formatWorldClock(save.worldClock),
      locationId: save.currentLocationId,
      usedAI: false,
    });
  }

  /**
   * Khởi tạo tương tác thay đổi quan hệ tình cảm tự nhiên (đồng thuận, phù hợp độ tuổi, không nội dung tình dục).
   */
  async updateRelationshipConsent(
    playerId: string,
    save: ChroniclesSaveState,
    npcId: string,
    action: 'befriend' | 'propose_crush' | 'end_crush'
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    const rel = save.relationships[npcId];
    const npc = CANON_1991_NPCS.find((n) => n.npcId === npcId);
    if (!rel || !npc) return { ok: false, error: 'Không tìm thấy NPC.' };

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      const nextRel = next.relationships[npcId];
      if (action === 'befriend') {
        nextRel.friendship = Math.min(100, nextRel.friendship + 8);
        nextRel.historyReasons.push('Chủ động xây dựng tình bạn tôn trọng.');
      } else if (action === 'propose_crush') {
        if (npc.ageInSept1991 >= 18) {
          return {
            ok: false,
            error: 'Không phù hợp độ tuổi học sinh năm nhất (chỉ thiết lập tình bạn hoặc sự kính trọng với người trưởng thành).',
          };
        }
        if (nextRel.friendship < 20 || nextRel.trust < 25) {
          nextRel.historyReasons.push(`${npc.nickname} từ chối nhẹ nhàng vì chưa đủ gắn bó tin cậy.`);
          next.dialogueLog.push({
            turnId: uid('turn'),
            speakerKind: 'NPC',
            speakerName: npc.fullName,
            npcId: npc.npcId,
            expression: 'Embarrassed',
            text: `${npc.nickname} lúng túng lắc đầu: “Bọn mình mới quen nhau chưa lâu, làm bạn tốt trước đã nhé.”`,
            worldTimeLabel: this.formatWorldClock(next.worldClock),
            locationId: next.currentLocationId,
            usedAI: false,
          });
        } else {
          nextRel.romanceConsented = true;
          nextRel.romanticInterest = Math.min(100, nextRel.romanticInterest + 15);
          nextRel.historyReasons.push('Đồng thuận tình cảm học trò trong sáng, phù hợp lứa tuổi.');
        }
      } else {
        nextRel.romanceConsented = false;
        nextRel.romanticInterest = 0;
        nextRel.historyReasons.push('Khép lại rung động tình cảm trong êm đẹp.');
      }
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: next };
    });
  }

  private trimDialogueLog(save: ChroniclesSaveState): void {
    // Giới hạn nhẹ RAM trên thiết bị di động 2GB
    if (save.dialogueLog.length > 60) {
      save.dialogueLog = save.dialogueLog.slice(-60);
    }
    if (save.historicalAuditLog.length > 80) {
      save.historicalAuditLog = save.historicalAuditLog.slice(0, 80);
    }
  }

  private apiKeyOrManagerReady(): boolean {
    return !this.deps.aiManager.isQuotaPaused();
  }

  getCanonVsAlternateComparison(save: ChroniclesSaveState): Array<{
    canonEventId: string;
    title: string;
    originalCanonSummary: string;
    currentStatus: string;
    currentOrAlternateSummary: string;
    timelineId: string;
    diverged: boolean;
  }> {
    return CANON_1991_EVENTS.map((def) => {
      const rt = save.canonEvents[def.canonEventId];
      const status = rt?.status ?? 'PENDING';
      const diverged = status === 'MODIFIED' || status === 'PREVENTED' || status === 'REPLACED';
      return {
        canonEventId: def.canonEventId,
        title: def.title,
        originalCanonSummary: def.originalOutcome,
        currentStatus: status,
        currentOrAlternateSummary: rt?.modifiedSummary || def.originalOutcome,
        timelineId: rt?.timelineId ?? 'tl_root_canon_1991',
        diverged,
      };
    });
  }

  /**
   * Save / Load / Auto-Save / Recovery với Checksum verification (không ghi đè save cũ bằng dữ liệu lỗi).
   */
  async listSaveSlots(playerId: string): Promise<ChroniclesSaveSlotSummary[]> {
    const rawRes = await this.deps.storageAdapter.getItem(this.storageKey(playerId));
    const raw = rawRes.ok ? rawRes.data : null;
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as Record<string, ChroniclesSaveState>;
      return Object.values(parsed)
        .filter((s) => s && typeof s === 'object' && s.saveId)
        .map((s) => {
          const { checksum, ...rest } = s;
          const valid = computeSaveChecksum(rest) === checksum;
          return {
            saveId: s.saveId,
            slotName: s.slotName,
            characterName: s.student?.fullName ?? 'Không rõ',
            houseId: s.student?.houseId ?? null,
            phase: s.phase,
            worldDateLabel: this.formatWorldClock(s.worldClock),
            divergenceLevel: s.highestDivergenceLevel,
            updatedAt: s.updatedAt,
            isAutoSave: s.isAutoSave,
            checksumValid: valid,
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  }

  async saveGame(
    playerId: string,
    save: ChroniclesSaveState,
    options?: { asAutoSave?: boolean; manualSlotName?: string }
  ): Promise<StorageOperationResult<ChroniclesSaveState>> {
    if (!save || !save.saveId || !save.student?.characterId) {
      return { ok: false, error: 'Dữ liệu Save không hợp lệ — từ chối ghi đè save cũ.' };
    }
    const storeRes = await this.deps.storageAdapter.getItem(this.storageKey(playerId));
    const storeRaw = storeRes.ok ? storeRes.data : null;
    let map: Record<string, ChroniclesSaveState> = {};
    if (storeRaw) {
      try {
        map = JSON.parse(storeRaw) as Record<string, ChroniclesSaveState>;
      } catch {
        map = {};
      }
    }

    const baseSaveId = save.saveId.replace(/(__autosave)+$/, '');
    const key = options?.asAutoSave ? `${baseSaveId}__autosave` : baseSaveId;

    const saveToWrite = deepClone(save);
    saveToWrite.saveId = key;
    if (options?.manualSlotName) {
      saveToWrite.slotName = options.manualSlotName;
    }
    saveToWrite.isAutoSave = Boolean(options?.asAutoSave);
    saveToWrite.updatedAt = new Date().toISOString();
    const { checksum: _old, ...withoutChecksum } = saveToWrite;
    saveToWrite.checksum = computeSaveChecksum(withoutChecksum);
    map[key] = saveToWrite;

    await this.deps.storageAdapter.setItem(this.storageKey(playerId), JSON.stringify(map));
    return { ok: true, data: saveToWrite };
  }

  async loadGame(playerId: string, saveId: string): Promise<StorageOperationResult<ChroniclesSaveState>> {
    const rawRes = await this.deps.storageAdapter.getItem(this.storageKey(playerId));
    const raw = rawRes.ok ? rawRes.data : null;
    if (!raw) {
      return { ok: false, error: 'Chưa có bản lưu Hogwarts 1991 nào.' };
    }
    try {
      const map = JSON.parse(raw) as Record<string, ChroniclesSaveState>;
      const target = map[saveId];
      if (!target) {
        return { ok: false, error: 'Không tìm thấy Save Slot được chọn.' };
      }
      const { checksum, ...rest } = target;
      if (computeSaveChecksum(rest) !== checksum) {
        return {
          ok: false,
          error: 'Phát hiện dữ liệu Save bị sai lệch checksum! Hệ thống đã chặn nạp để bảo vệ tiến trình.',
        };
      }
      return { ok: true, data: target };
    } catch {
      return { ok: false, error: 'Tệp lưu bị hỏng cấu trúc JSON.' };
    }
  }

  async deleteSaveSlot(playerId: string, saveId: string): Promise<StorageOperationResult<boolean>> {
    const rawRes = await this.deps.storageAdapter.getItem(this.storageKey(playerId));
    const raw = rawRes.ok ? rawRes.data : null;
    if (!raw) return { ok: true, data: true };
    try {
      const map = JSON.parse(raw) as Record<string, ChroniclesSaveState>;
      delete map[saveId];
      await this.deps.storageAdapter.setItem(this.storageKey(playerId), JSON.stringify(map));
      return { ok: true, data: true };
    } catch {
      return { ok: false, error: 'Không thể xóa Save Slot.' };
    }
  }

  /**
   * PROMPT 16 — Điều chỉnh HP, ghi nhận tử vong (HP <= 0) hoặc khép lại hành trình,
   * tự động lưu bản ghi gọn nhẹ vào wl_past_lives (tối đa 15 kiếp, 0 gọi AI).
   */
  async applyVitalityChange(
    playerId: string,
    save: ChroniclesSaveState,
    hpDelta: number,
    causeText: string,
    hallStore: HallOfPastLivesStore = new HallOfPastLivesStore()
  ): Promise<
    StorageOperationResult<{
      save: ChroniclesSaveState;
      lifeEnded: boolean;
      hallRecord: HallPastLifeRecord | null;
    }>
  > {
    const maxHp = typeof save.maxHp === 'number' ? save.maxHp : 100;
    const prevHp = typeof save.hp === 'number' ? save.hp : maxHp;
    const nextHp = Math.max(0, Math.min(maxHp, prevHp + Math.round(hpDelta)));

    if (nextHp <= 0) {
      const res = await this.concludeLife(playerId, { ...save, hp: 0, maxHp }, {
        reasonKind: 'death',
        causeOfEnd: causeText,
        hallStore,
      });
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error || 'Không thể ghi nhận kết thúc kiếp sống.' };
      }
      return {
        ok: true,
        data: { save: res.data.save, lifeEnded: true, hallRecord: res.data.hallRecord },
      };
    }

    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      next.hp = nextHp;
      next.maxHp = maxHp;
      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'SYSTEM',
        speakerName: 'Sinh Lực Phù Thủy',
        text: `${causeText} (HP: ${nextHp}/${maxHp})`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI: false,
      });
      this.trimDialogueLog(next);
      await this.saveGame(playerId, next, { asAutoSave: true });
      return { ok: true, data: { save: next, lifeEnded: false, hallRecord: null } };
    });
  }

  async concludeLife(
    playerId: string,
    save: ChroniclesSaveState,
    params: {
      reasonKind: 'death' | 'completed';
      causeOfEnd?: string;
      customEpitaph?: string;
      hallStore?: HallOfPastLivesStore;
    }
  ): Promise<
    StorageOperationResult<{
      save: ChroniclesSaveState;
      hallRecord: HallPastLifeRecord;
    }>
  > {
    const store = params.hallStore ?? new HallOfPastLivesStore();
    return this.runWithLock(`c1991:${playerId}:${save.saveId}`, async () => {
      const next = deepClone(save);
      if (params.reasonKind === 'death') {
        next.hp = 0;
        next.lifeStatus = 'ENDED_DEATH';
      } else {
        next.hp = typeof next.hp === 'number' ? next.hp : 100;
        next.lifeStatus = 'ENDED_COMPLETED';
      }
      next.maxHp = typeof next.maxHp === 'number' ? next.maxHp : 100;

      const summary = buildHallRecordFromChronicles1991(next, {
        reasonKind: params.reasonKind,
        causeOfEnd: params.causeOfEnd,
        customEpitaph: params.customEpitaph,
      });
      next.lifeEndReason = summary.causeOfEnd;

      const existingId = next.recordedInHallId || `life_${next.student.characterId}_${next.saveId.replace(/(__autosave)+$/, '')}`;
      const hallRecord = store.recordLifeEnd({
        id: existingId,
        ...summary,
      });
      next.recordedInHallId = hallRecord.id;

      next.personalChronicle.unshift(`[Khép lại một kiếp] ${summary.causeOfEnd}`);
      next.dialogueLog.push({
        turnId: uid('turn'),
        speakerKind: 'SYSTEM',
        speakerName: 'Khép Lại Một Kiếp Phù Thủy',
        text: `${summary.causeOfEnd} — Đã ghi danh "${summary.name}" vào Sổ Lưu Niệm Tiền Kiếp.`,
        worldTimeLabel: this.formatWorldClock(next.worldClock),
        locationId: next.currentLocationId,
        usedAI: false,
      });
      this.trimDialogueLog(next);
      const savedRes = await this.saveGame(playerId, next, { asAutoSave: false });
      return {
        ok: true,
        data: { save: savedRes.data ?? next, hallRecord },
      };
    });
  }

  /**
   * Đặt lại trạng thái kiếp hiện tại để bắt đầu kiếp mới.
   * Tuyệt đối KHÔNG chạm vào Gemini API Key hay danh sách wl_past_lives.
   */
  async resetEnded1991Life(playerId: string, saveId?: string | null): Promise<void> {
    if (!saveId) return;
    const baseId = saveId.replace(/(__autosave)+$/, '');
    await this.deleteSaveSlot(playerId, baseId);
    await this.deleteSaveSlot(playerId, `${baseId}__autosave`);
  }
}
