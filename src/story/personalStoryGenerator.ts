import type { WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import { CANON_STORY_SCHEMA_VERSION, type StorylineDefinition } from '../types/canonStory';

/**
 * Sinh Cốt Truyện Cá Nhân hóa (Personal Storyline) dựa trên:
 * - Xuất thân & Huyết thống (background.magicLineage, socialStanding)
 * - Quá khứ & Bí mật riêng tư (past.turningEvent, secrets.personalSecret, secretGoal)
 * - Thiên phú/Chỉ số nổi bật (Progression)
 * Cho phép người chơi tự do theo đuổi, giải mã hoặc từ chối (ABANDONED) mà không ép buộc.
 */
export function buildPersonalStorylineForCharacter(
  character: WizardCharacter,
  progression: CharacterProgression | null
): StorylineDefinition {
  const charId = character.identity.characterId;
  const fullName = character.identity.fullName;
  const lineage = character.background.magicLineage;
  const topAptitude = progression?.aptitudes[0]?.name ?? 'Cảm Ứng Ma Lực Bẩm Sinh';

  const lineageLabel =
    lineage === 'wizarding_family'
      ? 'Dòng dõi Pháp sư lâu đời'
      : lineage === 'no_magic_tradition'
        ? 'Xuất thân Muggle bước vào thế giới phép thuật'
        : lineage === 'mixed_heritage'
          ? 'Huyết thống giao thoa hai thế giới'
          : 'Lớn lên dưới sự nuôi dưỡng đặc biệt';

  const secretText =
    character.secrets.personalSecret.text.trim() ||
    character.secrets.secretGoal.text.trim() ||
    'Một ký ức chưa giải đáp từ ngày nhận thư nhập học.';

  const turningText =
    character.past.turningEvent.trim() ||
    'Khoảnh khắc lần đầu phép thuật trỗi dậy ngoài tầm kiểm soát.';

  const mentorNpcId =
    lineage === 'wizarding_family'
      ? 'npc_orig_kael_thorne'
      : lineage === 'no_magic_tradition'
        ? 'npc_hp_hermione'
        : 'npc_orig_minh_nhat';

  const mentorNpcName =
    mentorNpcId === 'npc_orig_kael_thorne'
      ? 'Kaelen Thorne'
      : mentorNpcId === 'npc_hp_hermione'
        ? 'Hermione Granger'
        : 'Trần Minh Nhật';

  const storylineId = `stl_personal_${charId}`;

  return {
    storylineId,
    schemaVersion: CANON_STORY_SCHEMA_VERSION,
    title: `Dấu Ấn Riêng Của ${fullName}`,
    subtitle: `${lineageLabel} · Thiên phú ${topAptitude}`,
    category: 'PERSONAL_STORY',
    scope: 'PERSONAL_STORY',
    eraId: 'era_current_player_term',
    startingLocationId: 'loc_town_tavern',
    isPersonalTemplate: true,
    linkedQuestIds: ['quest_personal_amber_letter'],
    tags: ['Cá Nhân', lineageLabel, topAptitude],
    canonReference: {
      canonRefId: `cref_personal_${charId}`,
      originalEventName: `Hành Trình Bản Sắc Cá Nhân — ${fullName}`,
      originalParticipants: [fullName, mentorNpcName, 'Cụ Ollivander'],
      originalLocationId: 'loc_town_tavern',
      originalLocationLabel: 'Quán Lò Sưởi Ấm & Tiệm Đũa Phép',
      eraId: 'era_current_player_term',
      linkedLoreEntryIds: ['lore_loc_amber_town'],
      originalTimelineLabel: 'Niên khóa hiện tại · Mạch tự sự riêng của nhân vật',
      originalOutcome:
        'Người chơi tự định đoạt cách đối diện với xuất thân, bí mật và mục tiêu thầm kín của mình.',
      importance: 'MAJOR',
      canonStatus: 'ORIGINAL_CHRONICLE',
      sourceNote: 'Được tạo riêng từ hồ sơ tạo nhân vật (Prompt 03) và thiên phú (Prompt 04).',
      immutable: true,
    },
    prompt13Hooks: {
      supportsDestinyTracking: true,
      divergenceAnchorIds: [`div_personal_oath_${charId}`],
      alternateTimelineReady: true,
    },
    chapters: [
      {
        chapterId: `ch_pers_01_${charId}`,
        storylineId,
        orderIndex: 1,
        title: 'Chương I: Tiếng Vọng Từ Quá Khứ',
        summary: `Đối diện dấu ấn "${turningText}" và tìm lời giải cho bí mật cá nhân.`,
        recommendedMinAge: 11,
        eraId: 'era_current_player_term',
        linkedQuestIds: ['quest_personal_amber_letter'],
        scenes: [
          {
            sceneId: `scn_pers_01_${charId}`,
            chapterId: `ch_pers_01_${charId}`,
            orderIndex: 1,
            title: 'Bức Thư Sáp Cổ & Bước Ngoặt Riêng',
            locationId: 'loc_town_tavern',
            eraId: 'era_current_player_term',
            narrativeText: `Trong ánh lửa hổ phách, một phong thư đề tên riêng "${fullName}" gợi lại biến cố cũ: "${turningText}". Dòng mực mờ nhắc tới điều bạn hằng giữ kín ("${secretText}"). ${mentorNpcName} đang ngồi cách đó một bàn, sẵn sàng lắng nghe nếu bạn mở lời.`,
            ambientText: `Thiên phú ${topAptitude} khẽ cộng hưởng khi bạn chạm tay vào con dấu sáp.`,
            participantNpcIds: [mentorNpcId, 'npc_hp_ollivander'],
            linkedEventId: 'evt_personal_amber_letter',
            choices: [
              {
                choiceId: `chc_pers_confide_${charId}`,
                sceneId: `scn_pers_01_${charId}`,
                label: `Chia sẻ một phần bí mật với ${mentorNpcName} để cùng tìm chân tướng`,
                choiceType: 'RELATIONSHIP_CHOICE',
                descriptionHint: 'Tạo liên minh tin cậy sâu sắc và mở khóa hỗ trợ từ người bạn đồng hành.',
                confirmationRequired: false,
                nextSceneId: `scn_pers_02_${charId}`,
                consequences: [
                  {
                    consequenceId: `cons_pers_confide_${charId}`,
                    category: 'IMMEDIATE',
                    isPermanent: true,
                    reversible: false,
                    priority: 85,
                    publicDescription: `${mentorNpcName} lắng nghe nghiêm túc và hứa giữ kín bí mật xuất thân của bạn.`,
                    verifiableCause: `Tâm sự bí mật cá nhân với ${mentorNpcName}.`,
                    setFlags: [
                      { scope: 'CHARACTER_SCOPE', key: 'personal_secret_shared', value: true },
                      { scope: 'CHARACTER_SCOPE', key: 'personal_ally_npc', value: mentorNpcId },
                    ],
                    relationshipDeltas: [
                      {
                        npcId: mentorNpcId,
                        deltas: { trust: 16, affection: 10, familiarity: 12 },
                        memorySummary: `Được ${fullName} tin tưởng chia sẻ bí mật quá khứ.`,
                        emotionAfter: 'Vui vẻ',
                      },
                    ],
                  },
                ],
              },
              {
                choiceId: `chc_pers_solitary_${charId}`,
                sceneId: `scn_pers_01_${charId}`,
                label: 'Giữ kín hoàn toàn cho riêng mình, tự rèn luyện Ý Chí để giải mã',
                choiceType: 'SECRET_CHOICE',
                descriptionHint: 'Bảo mật tuyệt đối trước mọi NPC; rèn luyện nội tâm độc lập.',
                confirmationRequired: false,
                nextSceneId: `scn_pers_02_${charId}`,
                consequences: [
                  {
                    consequenceId: `cons_pers_solitary_${charId}`,
                    category: 'IMMEDIATE',
                    isPermanent: true,
                    reversible: false,
                    priority: 85,
                    publicDescription: 'Bạn cất phong thư vào lớp áo choàng, giữ trọn bí mật cho riêng mình.',
                    verifiableCause: 'Tự giải quyết phong thư không nhờ cậy NPC.',
                    attributeDelta: {
                      attribute: 'willpower',
                      delta: 1,
                      reason: 'Kiên định giữ bí mật cá nhân',
                    },
                    setFlags: [
                      { scope: 'CHARACTER_SCOPE', key: 'personal_secret_shared', value: false },
                    ],
                  },
                ],
              },
              {
                choiceId: `chc_pers_decline_${charId}`,
                sceneId: `scn_pers_01_${charId}`,
                label: 'Khép lại chuyện quá khứ tại đây — từ chối theo đuổi dấu vết cũ',
                choiceType: 'NO_ACTION_CHOICE',
                descriptionHint: 'Quyền tự chủ nhân vật: bạn có thể chọn không đi theo quá khứ này.',
                confirmationRequired: true,
                confirmationWarning:
                  'Xác nhận khép lại tuyến truyện cá nhân này? Bạn đang chọn từ chối điều tra tiếp bí mật quá khứ.',
                nextSceneId: null,
                completesStoryline: true,
                endingTitle: 'Bước Tiếp Không Ngoái Nhìn: Tự Do Khỏi Quá Khứ',
                consequences: [
                  {
                    consequenceId: `cons_pers_abandoned_${charId}`,
                    category: 'PERMANENT',
                    isPermanent: true,
                    reversible: false,
                    priority: 70,
                    publicDescription: 'Bạn đốt phong thư trong lò sưởi, chọn tự viết tương lai không bị trói buộc.',
                    verifiableCause: 'Người chơi chủ động từ chối theo đuổi bí mật quá khứ.',
                    setFlags: [
                      { scope: 'CHARACTER_SCOPE', key: 'personal_arc_choice', value: 'self_forged_future' },
                    ],
                  },
                ],
              },
            ],
          },
          {
            sceneId: `scn_pers_02_${charId}`,
            chapterId: `ch_pers_01_${charId}`,
            orderIndex: 2,
            title: 'Lời Thề Trước Xưởng Đũa Phép',
            locationId: 'loc_town_tavern',
            eraId: 'era_current_player_term',
            narrativeText: `Bước ra ngưỡng cửa phố cổ dưới ánh đèn hổ phách, bạn nhận ra mảnh ghép từ "${lineageLabel}" và mục tiêu thầm kín nay đã nằm gọn trong tay mình.`,
            ambientText: 'Cụ Ollivander khẽ gật đầu từ bên kia khung cửa sổ tiệm đũa phép.',
            participantNpcIds: ['npc_hp_ollivander', mentorNpcId],
            choices: [
              {
                choiceId: `chc_pers_vow_legacy_${charId}`,
                sceneId: `scn_pers_02_${charId}`,
                label: 'Khẳng định bản sắc riêng: kết hợp thiên phú để phụng sự học viện và bạn bè',
                choiceType: 'MORAL_CHOICE',
                descriptionHint: 'Hoàn tất chương mở đầu cá nhân và mở dấu ấn định mệnh Prompt 13.',
                confirmationRequired: false,
                nextSceneId: null,
                completesStoryline: true,
                endingTitle: `Khởi Đầu Bản Sắc: ${fullName} Giữa Thế Giới Phép Thuật`,
                consequences: [
                  {
                    consequenceId: `cons_pers_vow_imm_${charId}`,
                    category: 'PERMANENT',
                    isPermanent: true,
                    reversible: false,
                    priority: 90,
                    publicDescription: 'Bạn xác lập con đường riêng tại Học Viện Ánh Trăng Đen.',
                    verifiableCause: 'Hoàn thành chương mở đầu Tuyến Truyện Cá Nhân.',
                    reputationDelta: 6,
                    setFlags: [
                      { scope: 'CHARACTER_SCOPE', key: 'personal_identity_forged', value: true },
                    ],
                    questAction: { kind: 'complete', questId: 'quest_personal_amber_letter' },
                    destinySeed: {
                      threadId: `dst_personal_${charId}`,
                      domain: 'LEGACY_MARK',
                      label: `Dấu Ấn ${fullName}`,
                      summary: `Bắt đầu từ ${lineageLabel} với thiên phú ${topAptitude}.`,
                      divergenceWeight: 1,
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}
