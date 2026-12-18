import type {
  AcademyOperationalStatus,
  InstitutionalState,
  LivingGroupRecord,
  LivingLocationState,
  ReputationScopeKey,
  ScopedReputationState,
} from '../types/livingWorld';
import { WORLD_LOCATIONS, isTravelableLocation } from '../world/worldCatalog';

export const REPUTATION_SCOPE_LABELS: Record<ReputationScopeKey, string> = {
  academy: 'Danh tiếng Học viện',
  friend_circle: 'Uy tín Nhóm bạn',
  town_community: 'Cộng đồng Phố Đèn Hổ Phách',
  organizations: 'Tổ chức & Hội đồng Giáo sư',
  academic_deeds: 'Thành tích Học thuật',
  courage_deeds: 'Hành động Can đảm',
  secrecy_deeds: 'Mức độ Giữ kín / Nghi vấn',
};

export const ACADEMY_STATUS_LABELS: Record<AcademyOperationalStatus, string> = {
  open: 'Hoạt động bình thường',
  heightened_security: 'Tăng cường an ninh',
  festival_week: 'Tuần lễ hội & giao lưu',
  restricted_curfew: 'Giới nghiêm khu vực trọng yếu',
};

export const GROUP_STATUS_LABELS: Record<LivingGroupRecord['status'], string> = {
  growing: 'Đang phát triển',
  stable: 'Ổn định',
  strained: 'Căng thẳng nội bộ',
  allied: 'Đang liên minh',
  splintered: 'Phân rã / Tách nhóm',
  disbanded: 'Đã giải thể',
};

export function createInitialGroups(): Record<string, LivingGroupRecord> {
  const initialList: LivingGroupRecord[] = [
    {
      groupId: 'grp_gryffindor_circle',
      name: 'Nhóm Đồng Hành Gryffindor',
      category: 'friend_circle',
      goal: 'Bảo vệ bạn bè, luyện tập bùa chú phòng vệ và khám phá các bí mật học viện.',
      memberNpcIds: ['npc_hp_harry', 'npc_hp_hermione', 'npc_hp_ron'],
      leaderNpcId: 'npc_hp_harry',
      resources: 58,
      influence: 64,
      relationsByGroupId: {
        grp_slytherin_ambition: 'hostile',
        grp_scholar_archive: 'allied',
        grp_forest_keepers: 'friendly',
      },
      status: 'stable',
      activityHistory: [
        {
          logId: 'glog_init_gryff',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Harry, Hermione và Ron duy trì sinh hoạt và luyện tập cùng nhau.',
          triggerEventId: 'world_genesis',
          statusAfter: 'stable',
        },
      ],
      updatedAtGameMinutes: 0,
    },
    {
      groupId: 'grp_slytherin_ambition',
      name: 'Vòng Tròn Slytherin',
      category: 'rival_faction',
      goal: 'Khẳng định vị thế truyền thống, cạnh tranh thành tích nhà và kiểm soát thông tin.',
      memberNpcIds: ['npc_hp_draco'],
      leaderNpcId: 'npc_hp_draco',
      resources: 72,
      influence: 60,
      relationsByGroupId: {
        grp_gryffindor_circle: 'hostile',
        grp_academy_council: 'neutral',
      },
      status: 'stable',
      activityHistory: [
        {
          logId: 'glog_init_slyth',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Draco củng cố ảnh hưởng riêng quanh khu giảng đường và sân tập.',
          triggerEventId: 'world_genesis',
          statusAfter: 'stable',
        },
      ],
      updatedAtGameMinutes: 0,
    },
    {
      groupId: 'grp_scholar_archive',
      name: 'Hội Nghiên Cứu Cổ Ngữ & Tinh Văn',
      category: 'study_group',
      goal: 'Giải mã thư tịch cổ, nghiên cứu lịch sử Hầm Gương và truyền thuyết Chuông Bạc.',
      memberNpcIds: ['npc_hp_hermione', 'npc_orig_minh_nhat', 'npc_orig_elara_voss'],
      leaderNpcId: 'npc_orig_minh_nhat',
      resources: 54,
      influence: 52,
      relationsByGroupId: {
        grp_gryffindor_circle: 'allied',
        grp_academy_council: 'friendly',
      },
      status: 'growing',
      activityHistory: [
        {
          logId: 'glog_init_schol',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Hermione, Minh Nhật và Elara thường xuyên trao đổi bản chép cổ ngữ.',
          triggerEventId: 'world_genesis',
          statusAfter: 'growing',
        },
      ],
      updatedAtGameMinutes: 0,
    },
    {
      groupId: 'grp_forest_keepers',
      name: 'Nhóm Bảo Hộ Bìa Rừng Cổ Thụ',
      category: 'club',
      goal: 'Chăm sóc sinh vật huyền bí, quan sát biến động ma lực vùng Đại Ngàn Sương Mù.',
      memberNpcIds: ['npc_hp_hagrid', 'npc_hp_luna', 'npc_orig_huyen_trang'],
      leaderNpcId: 'npc_hp_hagrid',
      resources: 46,
      influence: 48,
      relationsByGroupId: {
        grp_gryffindor_circle: 'friendly',
        grp_amber_guild: 'friendly',
      },
      status: 'stable',
      activityHistory: [
        {
          logId: 'glog_init_forest',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Bác Hagrid, Luna và Huyền Trang tuần tra bảo vệ sinh vật quanh bìa rừng.',
          triggerEventId: 'world_genesis',
          statusAfter: 'stable',
        },
      ],
      updatedAtGameMinutes: 0,
    },
    {
      groupId: 'grp_amber_guild',
      name: 'Nghiệp Đoàn Phố Đèn Hổ Phách',
      category: 'town_guild',
      goal: 'Giữ nhịp giao thương, an ninh thị trấn và kết nối tin tức giữa cư dân với học viện.',
      memberNpcIds: ['npc_hp_rosmerta', 'npc_hp_ollivander', 'npc_orig_ba_lan', 'npc_orig_kael_thorne'],
      leaderNpcId: 'npc_hp_rosmerta',
      resources: 76,
      influence: 66,
      relationsByGroupId: {
        grp_forest_keepers: 'friendly',
        grp_academy_council: 'allied',
      },
      status: 'stable',
      activityHistory: [
        {
          logId: 'glog_init_amber',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Các cửa tiệm và Quán Ăn Lò Sưởi Ấm vận hành đều đặn mỗi ngày.',
          triggerEventId: 'world_genesis',
          statusAfter: 'stable',
        },
      ],
      updatedAtGameMinutes: 0,
    },
    {
      groupId: 'grp_academy_council',
      name: 'Hội Đồng Giáo Sư Học Viện',
      category: 'institution_council',
      goal: 'Duy trì kỷ luật, bảo vệ kết giới học viện và dẫn dắt thế hệ phù thủy trẻ.',
      memberNpcIds: ['npc_hp_dumbledore', 'npc_hp_mcgonagall', 'npc_hp_snape'],
      leaderNpcId: 'npc_hp_dumbledore',
      resources: 90,
      influence: 92,
      relationsByGroupId: {
        grp_amber_guild: 'allied',
        grp_scholar_archive: 'friendly',
      },
      status: 'stable',
      activityHistory: [
        {
          logId: 'glog_init_council',
          gameMinutes: 0,
          timestamp: new Date().toISOString(),
          summary: 'Giáo sư Dumbledore, Cô McGonagall và Thầy Snape điều hành niên khóa mới.',
          triggerEventId: 'world_genesis',
          statusAfter: 'stable',
        },
      ],
      updatedAtGameMinutes: 0,
    },
  ];

  const map: Record<string, LivingGroupRecord> = {};
  for (const g of initialList) {
    map[g.groupId] = g;
  }
  return map;
}

export function createInitialLocationsState(): Record<string, LivingLocationState> {
  const map: Record<string, LivingLocationState> = {};
  for (const loc of WORLD_LOCATIONS) {
    if (!isTravelableLocation(loc)) continue;
    map[loc.locationId] = {
      locationId: loc.locationId,
      locationName: loc.name,
      safetyLevel: loc.regionId === 'reg_secrets' || loc.locationId === 'loc_nat_deep_forest'
        ? 'tense'
        : loc.regionId === 'reg_academy'
          ? 'guarded'
          : 'safe',
      activityLevel: loc.isSecret ? 'quiet' : 'normal',
      isOpenOverride: null,
      closedOverrideReason: null,
      discoveredByPlayer: !loc.hiddenOnDefaultMap,
      permanentChanges: [],
      recentEvents: [],
      seasonalNote: 'Hoạt động theo nhịp mùa Thu khai giảng.',
      lastChangedAtGameMinutes: 0,
      lastTriggerEventId: null,
      history: [],
    };
  }
  return map;
}

export function createInitialInstitutionalState(): InstitutionalState {
  return {
    academyStatus: 'open',
    activeRegulations: [
      'Quy định giờ mở Thư Viện và Sân Tập Đũa Phép theo lịch học viện.',
      'Cấm học viên tự ý vào Phòng Lưu Trữ Niêm Phong khi chưa có thẻ cho phép.',
    ],
    leadershipNotes: {
      npc_hp_dumbledore: 'Theo dõi sát các dao động ma lực cổ quanh Tháp Chuông.',
      npc_hp_mcgonagall: 'Duy trì trật tự giảng đường và điểm danh thực hành.',
      npc_hp_snape: 'Kiểm soát chặt kho dược liệu và khu vực niêm phong.',
    },
    recentInstitutionalChanges: [],
  };
}

export function createInitialScopedReputation(): ScopedReputationState {
  return {
    scopes: {
      academy: 0,
      friend_circle: 0,
      town_community: 0,
      organizations: 0,
      academic_deeds: 0,
      courage_deeds: 0,
      secrecy_deeds: 0,
    },
    byNpcId: {},
    history: [],
  };
}
