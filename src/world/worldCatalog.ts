import type {
  LocationConnection,
  RegionId,
  WorldLocation,
  WorldRegion,
} from '../types/worldMap';

export const WORLD_SCHEMA_VERSION = 1;
export const DEFAULT_START_LOCATION_ID = 'loc_acad_gate';

export const WORLD_REGIONS: WorldRegion[] = [
  {
    regionId: 'reg_academy',
    name: 'Học Viện Ánh Trăng Đen',
    subtitle: 'Quần thể cổ tự tinh văn trên mũi đá Nguyệt Khuyết',
    description:
      'Ngôi trường phép thuật nghìn năm tuổi với các dãy tháp đá xám, hành lang tranh chuyển động và đại sảnh soi bóng sao trời.',
    worldMapBounds: { x: 350, y: 120, width: 300, height: 240 },
    accentColor: '#dfb858',
    defaultEntryLocationId: 'loc_acad_gate',
  },
  {
    regionId: 'reg_town',
    name: 'Thị Trấn Phố Đèn Hổ Phách',
    subtitle: 'Phố cổ giao thương của giới phù thủy bên dưới thung lũng',
    description:
      'Thị trấn mái ngói rêu phong thắp sáng bằng lồng đèn đá hổ phách ấm áp, nơi hội tụ tiệm sách cổ, xưởng đũa phép và quán trà đêm.',
    worldMapBounds: { x: 40, y: 260, width: 270, height: 250 },
    accentColor: '#e59f5b',
    defaultEntryLocationId: 'loc_town_square',
  },
  {
    regionId: 'reg_nature',
    name: 'Đại Ngàn Sương Mù & Hồ Gương Đen',
    subtitle: 'Vùng hoang dã chứa mạch ma thuật nguyên sơ',
    description:
      'Bao gồm đồng cỏ gió bạc, mặt hồ sâu phản chiếu sao đêm, rừng cổ thụ trầm mặc, thác bạc và dãy núi đá vọng cổ xưa.',
    worldMapBounds: { x: 675, y: 145, width: 285, height: 365 },
    accentColor: '#76b5a5',
    defaultEntryLocationId: 'loc_nat_meadow',
  },
  {
    regionId: 'reg_secrets',
    name: 'Mạch Ẩn & Địa Điểm Thất Truyền',
    subtitle: 'Những không gian bị niêm phong hoặc ẩn khỏi bản đồ thường',
    description:
      'Các mật thất, hành lang quên lãng và thánh địa cổ chỉ hiện diện khi người chơi tự mình khám phá và đáp ứng điều kiện.',
    worldMapBounds: { x: 365, y: 405, width: 270, height: 155 },
    accentColor: '#b78ce2',
    defaultEntryLocationId: 'loc_sec_mirror_vault',
  },
];

export const ACADEMY_FLOORS: Array<{
  floorNumber: number;
  floorId: string;
  label: string;
  subtitle: string;
}> = [
  {
    floorNumber: 1,
    floorId: 'floor_acad_1',
    label: 'Tầng 1 — Khu Tiếp Đón & Sân Trong',
    subtitle: 'Cổng chính, Đại sảnh, Nhà ăn, Bệnh xá, Nhà kính và Sân tập.',
  },
  {
    floorNumber: 2,
    floorId: 'floor_acad_2',
    label: 'Tầng 2 — Khu Học Thuật & Nghiên Cứu',
    subtitle: 'Hành lang cổ, Thư viện, Phòng học, Thực hành, Nghiên cứu và Phòng niêm phong.',
  },
  {
    floorNumber: 3,
    floorId: 'floor_acad_3',
    label: 'Tầng 3 & Tháp Cao — Sinh Hoạt & Tinh Văn',
    subtitle: 'Ký túc xá, Phòng sinh hoạt chung, Khu giáo viên và Tháp Quan Sát.',
  },
];

export const WORLD_LOCATIONS: WorldLocation[] = [
  // ======================== STRUCTURAL CONTAINERS ========================
  {
    locationId: 'bld_academy_main',
    name: 'Tòa Nhà Chính Học Viện Ánh Trăng Đen',
    description:
      'Khối kiến trúc đá hoa cương đen đồ sộ hợp thành bởi ba tầng chính, nhiều tháp phụ và hệ thống cầu thang xoắn cổ đại.',
    type: 'building',
    regionId: 'reg_academy',
    parentId: null,
    worldCoordinates: { x: 500, y: 215 },
    detailCoordinates: { x: 400, y: 240 },
    visualPreset: 'academy_hall',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Tham quan kiến trúc học viện'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'floor_acad_1',
    name: 'Tầng 1 — Tầng Trệt Học Viện',
    description: 'Nơi kết nối cổng đá chính, sân trong và các công trình sinh hoạt chung.',
    type: 'floor',
    regionId: 'reg_academy',
    parentId: 'bld_academy_main',
    floorNumber: 1,
    worldCoordinates: { x: 500, y: 225 },
    detailCoordinates: { x: 400, y: 260 },
    visualPreset: 'academy_hall',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: [],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'floor_acad_2',
    name: 'Tầng 2 — Tầng Học Thuật Cổ',
    description: 'Tầng tập trung tri thức, giảng đường, phòng nghiên cứu và khu lưu trữ.',
    type: 'floor',
    regionId: 'reg_academy',
    parentId: 'bld_academy_main',
    floorNumber: 2,
    worldCoordinates: { x: 500, y: 205 },
    detailCoordinates: { x: 400, y: 260 },
    visualPreset: 'library',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: [],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'floor_acad_3',
    name: 'Tầng 3 & Tháp — Khu Nội Trú & Tinh Văn',
    description: 'Tầng cao yên tĩnh gồm ký túc xá, khu giáo viên và đài quan sát bầu trời.',
    type: 'floor',
    regionId: 'reg_academy',
    parentId: 'bld_academy_main',
    floorNumber: 3,
    worldCoordinates: { x: 500, y: 185 },
    detailCoordinates: { x: 400, y: 260 },
    visualPreset: 'tower',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: [],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },

  // ======================== ACADEMY FLOOR 1 ========================
  {
    locationId: 'loc_acad_gate',
    name: 'Cổng Đá Khắc Cổ',
    description:
      'Hai trụ cổng chạm khắc cổ ngữ nguyệt ảnh đứng sừng sững nơi giao điểm giữa thị trấn, thảo nguyên và sân học viện.',
    type: 'outdoor_location',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 455, y: 310 },
    detailCoordinates: { x: 130, y: 420 },
    visualPreset: 'courtyard',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Đón học viên mới', 'Kiểm tra bưu phẩm đến'],
    npcSlots: [{ slotId: 'npc_gatekeeper', roleTitle: 'Người gác cổng cổ', preferredDayPhases: ['Bình minh', 'Buổi sáng', 'Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_courtyard',
    name: 'Sân Trong Đài Nguyệt Quang',
    description:
      'Khoảng sân lát đá phiến rộng lớn với đài phun nước bạc ở trung tâm, nơi kết nối mọi lối vào các dãy nhà.',
    type: 'outdoor_location',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 500, y: 270 },
    detailCoordinates: { x: 390, y: 310 },
    visualPreset: 'courtyard',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Gặp gỡ bạn học', 'Quan sát đồng hồ mặt trời'],
    npcSlots: [{ slotId: 'npc_courtyard_students', roleTitle: 'Học viên dạo sân', preferredDayPhases: ['Buổi sáng', 'Buổi trưa', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_great_hall',
    name: 'Đại Sảnh Thiên Tinh',
    description:
      'Đại sảnh vòm cao với trần kính phản chiếu thời tiết thật bên ngoài, hàng trăm ngọn nến lơ lửng tỏa ánh vàng ấm.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 500, y: 215 },
    detailCoordinates: { x: 390, y: 145 },
    visualPreset: 'academy_hall',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Lễ khai giảng', 'Thông báo toàn học viện', 'Tụ họp học viên'],
    npcSlots: [{ slotId: 'npc_dean', roleTitle: 'Hội đồng giáo sư', preferredDayPhases: ['Buổi sáng', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_dining',
    name: 'Nhà Ăn Vòm Nến',
    description:
      'Phòng ăn dài trải khăn lụa trầm, hương súp thảo mộc và bánh mì nướng lan tỏa suốt các khung giờ trong ngày.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 445, y: 215 },
    detailCoordinates: { x: 165, y: 155 },
    visualPreset: 'tavern',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 6, closeHour: 22, closedNote: 'Nhà ăn dọn dẹp vào đêm khuya (22:00 - 06:00).' },
    futureActivities: ['Dùng bữa theo giờ', 'Nghe tin đồn học viện'],
    npcSlots: [{ slotId: 'npc_kitchen_steward', roleTitle: 'Quản bếp phép thuật', preferredDayPhases: ['Bình minh', 'Buổi trưa', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_infirmary',
    name: 'Bệnh Xá Dược Hương',
    description:
      'Căn phòng sáng dịu mùi oải hương và thuốc sắc, nơi hồi phục thể lực lẫn ổn định dao động ma lực.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 555, y: 215 },
    detailCoordinates: { x: 635, y: 155 },
    visualPreset: 'classroom',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Điều trị mệt mỏi ma lực', 'Học sơ cứu độc dược'],
    npcSlots: [{ slotId: 'npc_healer', roleTitle: 'Y sư trưởng', preferredDayPhases: ['Buổi sáng', 'Buổi chiều', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_greenhouse',
    name: 'Nhà Kính Sương Bạch',
    description:
      'Quần thể nhà kính khung đồng cổ nuôi trồng các loài thảo mộc phát sáng và rễ cây ma thuật quý.',
    type: 'building',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 590, y: 270 },
    detailCoordinates: { x: 645, y: 315 },
    visualPreset: 'greenhouse',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 6, closeHour: 20, closedNote: 'Nhà kính khóa cửa từ 20:00 để bảo vệ thực vật nhạy cảm ban đêm.' },
    futureActivities: ['Chăm sóc thảo mộc', 'Thu hoạch dược liệu'],
    npcSlots: [{ slotId: 'npc_herbalist', roleTitle: 'Giáo sư Thảo dược', preferredDayPhases: ['Bình minh', 'Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_training_yard',
    name: 'Sân Tập Đũa Phép & Kết Giới',
    description:
      'Bãi đất nén bao quanh bởi trụ đá hấp thụ tia phép, dành cho việc rèn luyện độ chính xác và phòng ngự.',
    type: 'outdoor_location',
    regionId: 'reg_academy',
    parentId: 'floor_acad_1',
    floorNumber: 1,
    worldCoordinates: { x: 560, y: 315 },
    detailCoordinates: { x: 615, y: 425 },
    visualPreset: 'courtyard',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Luyện tập bùa chú', 'Thử nghiệm kết giới'],
    npcSlots: [{ slotId: 'npc_duel_instructor', roleTitle: 'Huấn luyện viên kết giới', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },

  // ======================== ACADEMY FLOOR 2 ========================
  {
    locationId: 'loc_acad_corridor_east',
    name: 'Hành Lang Cổ Tranh Chuyển Động',
    description:
      'Hành lang đá vòm dài treo hàng chục bức chân dung cũ kỹ đôi khi thì thầm nhắc nhở học viên đi đúng lối.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 485, y: 200 },
    detailCoordinates: { x: 395, y: 275 },
    visualPreset: 'academy_hall',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Quan sát manh mối trên tranh cổ', 'Di chuyển giữa các phòng học'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_library',
    name: 'Thư Viện Tầng Khắc Chữ',
    description:
      'Thư viện ba tầng giá gỗ sồi cao vút chứa hàng nghìn cuộn da dê, sách khóa đồng và đèn đọc sách tự nổi.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 440, y: 185 },
    detailCoordinates: { x: 160, y: 165 },
    visualPreset: 'library',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 7, closeHour: 22, closedNote: 'Thư viện đóng cửa giới nghiêm từ 22:00 đến 07:00.' },
    futureActivities: ['Nghiên cứu sách phép', 'Tra cứu cổ ngữ'],
    npcSlots: [{ slotId: 'npc_librarian', roleTitle: 'Thủ thư trưởng', preferredDayPhases: ['Buổi sáng', 'Buổi trưa', 'Buổi chiều', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_classrooms',
    name: 'Khu Giảng Đường Trung Tâm',
    description:
      'Dãy phòng học lát gỗ sẫm với bảng phấn tự viết và mô hình tinh cầu, nơi giảng dạy các môn học cốt lõi.',
    type: 'area',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 525, y: 185 },
    detailCoordinates: { x: 395, y: 140 },
    visualPreset: 'classroom',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Tham dự lớp học (Giai đoạn sau)', 'Ôn tập bài giảng'],
    npcSlots: [{ slotId: 'npc_professors', roleTitle: 'Giảng viên bộ môn', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_practice_hall',
    name: 'Khu Thực Hành Phép Thuật',
    description:
      'Phòng rộng trang bị bệ thí nghiệm, vạc đồng thực tập và bia ngắm bùa chú an toàn.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 565, y: 195 },
    detailCoordinates: { x: 640, y: 165 },
    visualPreset: 'classroom',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Thực hành bùa chú', 'Rèn kiểm soát ma lực'],
    npcSlots: [{ slotId: 'npc_practice_tutor', roleTitle: 'Trợ giảng thực hành', preferredDayPhases: ['Buổi sáng', 'Buổi chiều', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_research_wing',
    name: 'Khu Nghiên Cứu Phép Thuật',
    description:
      'Khu vực yên tĩnh đặt bàn khắc cổ ngữ và máy đo dao động ma lực, đòi hỏi sự tập trung và nền tảng nhất định.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 550, y: 165 },
    detailCoordinates: { x: 635, y: 370 },
    visualPreset: 'library',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 2,
      requiredAttributes: { intelligence: 22 },
      note: 'Yêu cầu Cấp tổng quát ≥ 2 và Trí tuệ ≥ 22 để vào khu nghiên cứu chuyên sâu.',
    },
    futureActivities: ['Phân tích cổ ngữ', 'Nghiên cứu công thức mới'],
    npcSlots: [{ slotId: 'npc_researcher', roleTitle: 'Học giả nghiên cứu', preferredDayPhases: ['Buổi chiều', 'Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_sealed_archive',
    name: 'Phòng Lưu Trữ Niêm Phong',
    description:
      'Cánh cửa đồng khắc bảy ổ khóa ma thuật dẫn vào kho tài liệu cũ bị niêm phong từ nhiều thập kỷ trước.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 425, y: 165 },
    detailCoordinates: { x: 165, y: 375 },
    visualPreset: 'locked_vault',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 4,
      requiredAttributes: { willpower: 28, observation: 26 },
      lockedUntilStoryFlag: true,
      note: 'Bị khóa: Cần Cấp tổng quát ≥ 4, Ý chí ≥ 28 và giấy phép mở khóa trong cốt truyện sau.',
    },
    futureActivities: ['Giải mã hồ sơ cấm'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },

  // ======================== ACADEMY FLOOR 3 & TOWER ========================
  {
    locationId: 'loc_acad_dorm_commons',
    name: 'Ký Túc Xá & Phòng Sinh Hoạt Chung',
    description:
      'Khu nội trú ấm cúng với lò sưởi đá xanh, ghế bành bọc nhung và lối dẫn lên các phòng ngủ học viên.',
    type: 'area',
    regionId: 'reg_academy',
    parentId: 'floor_acad_3',
    floorNumber: 3,
    worldCoordinates: { x: 455, y: 145 },
    detailCoordinates: { x: 195, y: 300 },
    visualPreset: 'dormitory',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Nghỉ ngơi hồi phục', 'Trò chuyện cùng bạn cùng phòng'],
    npcSlots: [{ slotId: 'npc_dorm_prefect', roleTitle: 'Huynh trưởng nội trú', preferredDayPhases: ['Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_faculty_wing',
    name: 'Khu Vực Giáo Viên',
    description:
      'Hành lang trải thảm nhung dẫn tới phòng làm việc của các giáo sư và văn phòng điều hành học viện.',
    type: 'area',
    regionId: 'reg_academy',
    parentId: 'floor_acad_3',
    floorNumber: 3,
    worldCoordinates: { x: 545, y: 145 },
    detailCoordinates: { x: 605, y: 300 },
    visualPreset: 'locked_vault',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 2,
      allowedDayPhases: ['Buổi sáng', 'Buổi trưa', 'Buổi chiều'],
      note: 'Khu vực hạn chế: Mở tiếp khách ban ngày khi đạt Cấp tổng quát ≥ 2.',
    },
    futureActivities: ['Báo cáo giáo sư', 'Nhận nhiệm vụ học thuật'],
    npcSlots: [{ slotId: 'npc_headmaster', roleTitle: 'Hiệu trưởng học viện', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_acad_observatory',
    name: 'Tháp Quan Sát Tinh Văn',
    description:
      'Đỉnh tháp cao nhất học viện với kính viễn vọng đồng thau và bản đồ sao xoay chậm giữa gió đêm.',
    type: 'room',
    regionId: 'reg_academy',
    parentId: 'floor_acad_3',
    floorNumber: 3,
    worldCoordinates: { x: 500, y: 130 },
    detailCoordinates: { x: 400, y: 145 },
    visualPreset: 'tower',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Ngắm sao & thiên văn', 'Đọc dấu hiệu mùa'],
    npcSlots: [{ slotId: 'npc_astronomer', roleTitle: 'Giáo sư Tinh văn', preferredDayPhases: ['Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },

  // ======================== TOWN REGION (THỊ TRẤN PHỐ ĐÈN HỔ PHÁCH) ========================
  {
    locationId: 'loc_town_road',
    name: 'Con Đường Lát Đá Nối Học Viện',
    description:
      'Con dốc thoai thoải hai bên trồng hàng thông xám dẫn từ cổng học viện xuống thung lũng thị trấn.',
    type: 'outdoor_location',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 320, y: 335 },
    detailCoordinates: { x: 690, y: 120 },
    visualPreset: 'town_street',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Đi dạo ngắm cảnh'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_square',
    name: 'Quảng Trường Đồng Hồ Đá',
    description:
      'Trung tâm sầm uất của Thị trấn Phố Đèn Hổ Phách với tháp đồng hồ bốn mặt chỉ giờ phép thuật và đài đá tụ hội.',
    type: 'area',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 200, y: 355 },
    detailCoordinates: { x: 410, y: 245 },
    visualPreset: 'town_street',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Sự kiện lễ hội theo mùa', 'Gặp gỡ người chơi khác'],
    npcSlots: [{ slotId: 'npc_town_crier', roleTitle: 'Người rao tin thị trấn', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_main_street',
    name: 'Khu Phố Chính Đèn Hổ Phách',
    description:
      'Tuyến phố lát cuội dài rực ánh đèn hổ phách vào hoàng hôn, hai bên là các cửa hiệu lâu đời.',
    type: 'area',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 165, y: 315 },
    detailCoordinates: { x: 275, y: 170 },
    visualPreset: 'town_street',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Mua sắm thường nhật', 'Dạo phố'],
    npcSlots: [{ slotId: 'npc_townsfolk', roleTitle: 'Cư dân phố cổ', preferredDayPhases: ['Buổi sáng', 'Buổi trưa', 'Buổi chiều', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_magic_shop',
    name: 'Cửa Hàng Phép Thuật Hắc Nguyệt',
    description:
      'Bày bán lọ mực phản quang, la bàn dò mạch ma lực, bình đựng tinh chất và vật dụng học tập.',
    type: 'building',
    regionId: 'reg_town',
    parentId: 'loc_town_main_street',
    worldCoordinates: { x: 120, y: 295 },
    detailCoordinates: { x: 135, y: 120 },
    visualPreset: 'shop',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 8, closeHour: 20, closedNote: 'Cửa hàng đóng cửa nghỉ ngơi sau 20:00.' },
    futureActivities: ['Mua dụng cụ phép thuật', 'Sửa trang bị'],
    npcSlots: [{ slotId: 'npc_magic_merchant', roleTitle: 'Chủ tiệm dụng cụ', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_bookstore',
    name: 'Tiệm Sách Da Cổ & Bút Lông',
    description:
      'Tiệm sách nhỏ thơm mùi giấy cũ và sáp ong, lưu giữ nhiều bản chép tay và bản đồ cổ.',
    type: 'building',
    regionId: 'reg_town',
    parentId: 'loc_town_main_street',
    worldCoordinates: { x: 165, y: 280 },
    detailCoordinates: { x: 280, y: 80 },
    visualPreset: 'library',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 8, closeHour: 21, closedNote: 'Tiệm sách đóng cửa sau 21:00.' },
    futureActivities: ['Tìm sách cổ', 'Trao đổi bản đồ'],
    npcSlots: [{ slotId: 'npc_bookseller', roleTitle: 'Bà chủ tiệm sách', preferredDayPhases: ['Buổi sáng', 'Buổi chiều', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_craft_workshop',
    name: 'Tiệm Chế Tác Vật Phẩm',
    description:
      'Xưởng khắc gỗ tinh xảo và rèn bùa hộ mệnh bạc, tiếng đục chạm vang nhẹ bên lò than hồng.',
    type: 'building',
    regionId: 'reg_town',
    parentId: 'loc_town_main_street',
    worldCoordinates: { x: 215, y: 290 },
    detailCoordinates: { x: 455, y: 100 },
    visualPreset: 'shop',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 7, closeHour: 19, closedNote: 'Xưởng chế tác tắt lò lúc 19:00.' },
    futureActivities: ['Chế tác vật phẩm', 'Khắc ấn ký'],
    npcSlots: [{ slotId: 'npc_artificer', roleTitle: 'Thợ chế tác cổ vật', preferredDayPhases: ['Buổi sáng', 'Buổi trưa', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_tavern',
    name: 'Quán Ăn Lò Sưởi Ấm',
    description:
      'Quán ăn gỗ sồi rộn tiếng cười, phục vụ súp hầm nóng và bánh mật ong cho cả người dân lẫn học viên.',
    type: 'building',
    regionId: 'reg_town',
    parentId: 'loc_town_square',
    worldCoordinates: { x: 145, y: 380 },
    detailCoordinates: { x: 215, y: 315 },
    visualPreset: 'tavern',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 7, closeHour: 23, closedNote: 'Quán nghỉ đêm sau 23:00.' },
    futureActivities: ['Dùng bữa', 'Nghe chuyện từ khách lữ hành'],
    npcSlots: [{ slotId: 'npc_tavern_keeper', roleTitle: 'Chủ quán ăn', preferredDayPhases: ['Buổi trưa', 'Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_teahouse',
    name: 'Quán Trà Hoa Đêm',
    description:
      'Không gian tĩnh lặng bên cửa sổ nhìn ra đồng hồ đá, thoang thoảng hương trà thảo mộc an thần.',
    type: 'building',
    regionId: 'reg_town',
    parentId: 'loc_town_square',
    worldCoordinates: { x: 245, y: 375 },
    detailCoordinates: { x: 560, y: 215 },
    visualPreset: 'tavern',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 9, closeHour: 22, closedNote: 'Quán trà đóng cửa sau 22:00.' },
    futureActivities: ['Thưởng trà tĩnh tâm', 'Hẹn gặp NPC hoặc bạn bè'],
    npcSlots: [{ slotId: 'npc_tea_master', roleTitle: 'Nghệ nhân trà', preferredDayPhases: ['Buổi chiều', 'Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_market',
    name: 'Khu Chợ Phiên Ma Thuật',
    description:
      'Khu chợ mái bạt nhiều màu bày đủ loại dược liệu, khoáng thạch và nguyên liệu pha chế từ khắp nơi.',
    type: 'area',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 110, y: 425 },
    detailCoordinates: { x: 155, y: 420 },
    visualPreset: 'shop',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 6, closeHour: 18, closedNote: 'Chợ phiên họp ban ngày (06:00 - 18:00).' },
    futureActivities: ['Mua nguyên liệu độc dược', 'Trao đổi hàng hóa'],
    npcSlots: [{ slotId: 'npc_market_vendors', roleTitle: 'Thương nhân chợ phiên', preferredDayPhases: ['Bình minh', 'Buổi sáng', 'Buổi trưa'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_inn',
    name: 'Nhà Nghỉ Lữ Khách Ánh Trăng',
    description:
      'Tòa nhà hai tầng khang trang dành cho thương nhân, khách phương xa và phụ huynh học viên lưu trú.',
    type: 'building',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 255, y: 430 },
    detailCoordinates: { x: 585, y: 345 },
    visualPreset: 'dormitory',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Nghỉ qua đêm', 'Hỏi tin tức vùng xa'],
    npcSlots: [{ slotId: 'npc_innkeeper', roleTitle: 'Chủ nhà nghỉ', preferredDayPhases: ['Buổi chiều', 'Hoàng hôn', 'Ban đêm'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_post',
    name: 'Bưu Cục Cú & Thư Ấn',
    description:
      'Tháp gỗ cao nơi hàng chục con cú và chim ưng ma thuật truyền thư đi khắp các vùng lãnh địa.',
    type: 'building',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 280, y: 390 },
    detailCoordinates: { x: 670, y: 265 },
    visualPreset: 'tower',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    operatingHours: { openHour: 6, closeHour: 21, closedNote: 'Quầy bưu cục nghỉ đêm sau 21:00.' },
    futureActivities: ['Gửi thư cho người chơi khác', 'Nhận bưu kiện'],
    npcSlots: [{ slotId: 'npc_postmaster', roleTitle: 'Trưởng bưu cục', preferredDayPhases: ['Buổi sáng', 'Buổi chiều'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_town_residential',
    name: 'Khu Dân Cư Mái Ngói Xám',
    description:
      'Những con ngõ yên bình với vườn hoa nhỏ trước hiên, nơi các gia đình phù thủy địa phương sinh sống.',
    type: 'area',
    regionId: 'reg_town',
    parentId: null,
    worldCoordinates: { x: 190, y: 465 },
    detailCoordinates: { x: 405, y: 435 },
    visualPreset: 'town_street',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Thăm nhà NPC', 'Khám phá nếp sống địa phương'],
    npcSlots: [{ slotId: 'npc_residents', roleTitle: 'Cư dân bản địa', preferredDayPhases: ['Bình minh', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },

  // ======================== NATURE REGION (ĐẠI NGÀN SƯƠNG MÙ) ========================
  {
    locationId: 'loc_nat_meadow',
    name: 'Đồng Cỏ Gió Bạc',
    description:
      'Thảm cỏ xanh ngả bạc mỗi khi gió thổi từ hồ lớn, nối liền cổng học viện với vùng thiên nhiên rộng mở.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 695, y: 280 },
    detailCoordinates: { x: 140, y: 255 },
    visualPreset: 'forest',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Thu thập thảo mộc hoang dã', 'Quan sát thời tiết'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_lake',
    name: 'Hồ Gương Đen',
    description:
      'Mặt hồ sâu thẳm phẳng lặng như gương đồng đen, chứa những dòng hải lưu ấm và sinh vật thủy sinh kỳ lạ.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 755, y: 345 },
    detailCoordinates: { x: 345, y: 340 },
    visualPreset: 'lake',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Quan sát sinh vật hồ', 'Chèo thuyền (Giai đoạn sau)'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_waterfall',
    name: 'Thác Nước Bạch Ngân',
    description:
      'Dòng thác đổ từ vách núi đá xuống hồ Gương Đen, hơi nước tạo thành cầu vồng mờ ảo ngay cả trong đêm sáng trăng.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 845, y: 315 },
    detailCoordinates: { x: 585, y: 295 },
    visualPreset: 'lake',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Lấy nước tinh khiết pha chế', 'Thiền định bên thác'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_forest_edge',
    name: 'Bìa Rừng Cổ Thụ',
    description:
      'Ranh giới giữa ánh sáng đồng cỏ và tán cây cổ thụ cao ngất, có cột mốc cảnh báo của học viện.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 745, y: 215 },
    detailCoordinates: { x: 270, y: 145 },
    visualPreset: 'forest',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Theo dõi dấu vết sinh vật', 'Kiểm tra an toàn trước khi vào rừng'],
    npcSlots: [{ slotId: 'npc_forest_warden', roleTitle: 'Kiểm lâm phép thuật', preferredDayPhases: ['Bình minh', 'Buổi sáng', 'Hoàng hôn'] }],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_deep_forest',
    name: 'Rừng Cổ Sương Mù Sâu',
    description:
      'Khu rừng cổ đại nơi sương mù tự xoắn thành vệt và các loài linh thú ẩn cư giữa rễ cây khổng lồ.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 840, y: 185 },
    detailCoordinates: { x: 525, y: 110 },
    visualPreset: 'forest',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 2,
      requiredAttributes: { observation: 20 },
      note: 'Yêu cầu Cấp tổng quát ≥ 2 và Quan sát ≥ 20 để đi sâu vào rừng cổ không bị lạc.',
    },
    futureActivities: ['Tìm kiếm sinh vật huyền bí', 'Thu hái dược liệu hiếm'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_valley',
    name: 'Thung Lũng Đá Vọng',
    description:
      'Thung lũng hẹp giữa hai dãy núi đá vôi, nơi tiếng gió vang lại thành hợp âm tự nhiên đầy ma mị.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 785, y: 425 },
    detailCoordinates: { x: 420, y: 440 },
    visualPreset: 'mountain',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Khảo sát địa chất phép thuật'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_mountain_pass',
    name: 'Đèo Núi Đỉnh Xám',
    description:
      'Con đường núi cheo leo quanh năm đón gió lạnh và mây trắng, nhìn bao quát toàn bộ học viện phía xa.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 905, y: 245 },
    detailCoordinates: { x: 695, y: 175 },
    visualPreset: 'mountain',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 3,
      requiredAttributes: { willpower: 24 },
      note: 'Đường đèo dốc: Yêu cầu Cấp tổng quát ≥ 3 và Ý chí ≥ 24.',
    },
    futureActivities: ['Thám hiểm đỉnh núi', 'Săn tìm khoáng thạch trời'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_cavern',
    name: 'Hang Động Pha Lê Ngầm',
    description:
      'Hang động tối sâu nằm sau thác nước, các tinh thể thạch anh tím phát sáng tự nhiên theo nhịp dao động ma lực.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 910, y: 385 },
    detailCoordinates: { x: 690, y: 390 },
    visualPreset: 'locked_vault',
    unlockedByDefault: false,
    isSecret: false,
    hiddenOnDefaultMap: false,
    accessConditions: {
      minOverallLevel: 3,
      requiredAttributes: { concentration: 24 },
      note: 'Yêu cầu Cấp tổng quát ≥ 3 và Tập trung ≥ 24 để chịu đựng cộng hưởng pha lê.',
    },
    futureActivities: ['Thu thập tinh thể phép', 'Thử thách nội tâm'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },
  {
    locationId: 'loc_nat_ruins',
    name: 'Tàn Tích Đền Cổ Nguyệt Tộc',
    description:
      'Vòng tròn cột đá đổ nát khắc phù văn cổ, nơi thời tiết ma thuật thường xuất hiện bất kể mùa.',
    type: 'outdoor_location',
    regionId: 'reg_nature',
    parentId: null,
    worldCoordinates: { x: 900, y: 470 },
    detailCoordinates: { x: 660, y: 470 },
    visualPreset: 'ruins',
    unlockedByDefault: true,
    isSecret: false,
    hiddenOnDefaultMap: false,
    futureActivities: ['Đọc bia đá cổ', 'Cảm ứng dòng chảy ma thuật'],
    npcSlots: [],
    supportsMultiplayerPresence: true,
  },

  // ======================== SECRET LOCATIONS (HIDDEN ON DEFAULT MAP) ========================
  {
    locationId: 'loc_sec_mirror_vault',
    name: 'Hầm Gương Thời Gian',
    description:
      'Căn hầm hình bát giác giấu sau bức tường đá Hành Lang Cổ, chứa những tấm gương phản chiếu ký ức xa xưa.',
    type: 'secret_location',
    regionId: 'reg_secrets',
    parentId: 'floor_acad_2',
    floorNumber: 2,
    worldCoordinates: { x: 425, y: 465 },
    detailCoordinates: { x: 395, y: 425 },
    visualPreset: 'secret_chamber',
    unlockedByDefault: false,
    isSecret: true,
    hiddenOnDefaultMap: true,
    accessConditions: {
      requiresDiscovery: true,
      requiredAttributes: { observation: 20 },
      note: 'Địa điểm bí mật: Cần Quan sát ≥ 20 và tự khám phá tại Hành Lang Cổ Tranh Chuyển Động.',
    },
    futureActivities: ['Khám phá truyền thuyết cổ', 'Tìm di vật bí mật'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'loc_sec_bell_spire',
    name: 'Đỉnh Chuông Bạc Thất Truyền',
    description:
      'Tầng gác chuông bị bỏ quên phía trên Tháp Quan Sát, chỉ hiện ra khi bầu trời quang hoặc trăng sáng.',
    type: 'secret_location',
    regionId: 'reg_secrets',
    parentId: 'floor_acad_3',
    floorNumber: 3,
    worldCoordinates: { x: 500, y: 445 },
    detailCoordinates: { x: 400, y: 60 },
    visualPreset: 'secret_chamber',
    unlockedByDefault: false,
    isSecret: true,
    hiddenOnDefaultMap: true,
    accessConditions: {
      requiresDiscovery: true,
      minOverallLevel: 3,
      note: 'Địa điểm bí mật: Cần Cấp tổng quát ≥ 3 và tự khám phá tại Tháp Quan Sát Tinh Văn.',
    },
    futureActivities: ['Đánh thức chuông bạc cổ'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'loc_sec_whisper_alley',
    name: 'Con Hẻm Thì Thầm',
    description:
      'Lối nhỏ ẩn sau những sạp hàng Khu Chợ Phiên, nơi lưu truyền tin tức ngầm và đồ cổ không ghi trong sổ sách.',
    type: 'secret_location',
    regionId: 'reg_secrets',
    parentId: 'loc_town_market',
    worldCoordinates: { x: 420, y: 525 },
    detailCoordinates: { x: 95, y: 490 },
    visualPreset: 'secret_chamber',
    unlockedByDefault: false,
    isSecret: true,
    hiddenOnDefaultMap: true,
    accessConditions: {
      requiresDiscovery: true,
      requiredAttributes: { observation: 18 },
      note: 'Địa điểm bí mật: Cần Quan sát ≥ 18 và khám phá kỹ Khu Chợ Phiên Ma Thuật.',
    },
    futureActivities: ['Giao dịch ngầm', 'Thu thập tin đồn hiếm'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
  {
    locationId: 'loc_sec_starlight_sanctum',
    name: 'Thánh Địa Ánh Sao Ẩn',
    description:
      'Đảo đá nhỏ lơ lửng trong sương mù phía sau Tàn Tích Đền Cổ, nơi dòng chảy ma thuật nguyên sơ tụ hội.',
    type: 'secret_location',
    regionId: 'reg_secrets',
    parentId: 'loc_nat_ruins',
    worldCoordinates: { x: 575, y: 510 },
    detailCoordinates: { x: 735, y: 495 },
    visualPreset: 'secret_chamber',
    unlockedByDefault: false,
    isSecret: true,
    hiddenOnDefaultMap: true,
    accessConditions: {
      requiresDiscovery: true,
      minOverallLevel: 5,
      lockedUntilStoryFlag: true,
      note: 'Địa điểm bí mật cấp cao: Cần Cấp ≥ 5, khám phá Tàn tích và sự kiện cốt truyện tương lai.',
    },
    futureActivities: ['Nghi thức cộng hưởng sao'],
    npcSlots: [],
    supportsMultiplayerPresence: false,
  },
];

export const WORLD_EDGES: LocationConnection[] = [
  // Academy Gate <-> Courtyard & Town Road & Silverwind Meadow
  { edgeId: 'e_gate_courtyard', fromId: 'loc_acad_gate', toId: 'loc_acad_courtyard', kind: 'gate', distanceMeters: 90, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_gate_town_road', fromId: 'loc_acad_gate', toId: 'loc_town_road', kind: 'road', distanceMeters: 420, baseTravelSeconds: 8, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_gate_meadow', fromId: 'loc_acad_gate', toId: 'loc_nat_meadow', kind: 'trail', distanceMeters: 310, baseTravelSeconds: 7, bidirectional: true, weatherAffected: true },

  // Academy Floor 1
  { edgeId: 'e_court_greathall', fromId: 'loc_acad_courtyard', toId: 'loc_acad_great_hall', kind: 'door', distanceMeters: 60, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_court_greenhouse', fromId: 'loc_acad_courtyard', toId: 'loc_acad_greenhouse', kind: 'corridor', distanceMeters: 110, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_court_training', fromId: 'loc_acad_courtyard', toId: 'loc_acad_training_yard', kind: 'trail', distanceMeters: 120, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_hall_dining', fromId: 'loc_acad_great_hall', toId: 'loc_acad_dining', kind: 'door', distanceMeters: 45, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_hall_infirmary', fromId: 'loc_acad_great_hall', toId: 'loc_acad_infirmary', kind: 'corridor', distanceMeters: 65, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },

  // Stairs Floor 1 <-> Floor 2
  { edgeId: 'e_hall_corridor2', fromId: 'loc_acad_great_hall', toId: 'loc_acad_corridor_east', kind: 'stairs', distanceMeters: 75, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false },

  // Academy Floor 2
  { edgeId: 'e_cor2_library', fromId: 'loc_acad_corridor_east', toId: 'loc_acad_library', kind: 'door', distanceMeters: 65, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_cor2_classrooms', fromId: 'loc_acad_corridor_east', toId: 'loc_acad_classrooms', kind: 'corridor', distanceMeters: 50, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_class_practice', fromId: 'loc_acad_classrooms', toId: 'loc_acad_practice_hall', kind: 'door', distanceMeters: 55, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_practice_research', fromId: 'loc_acad_practice_hall', toId: 'loc_acad_research_wing', kind: 'door', distanceMeters: 60, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false, lockedByDefault: true },
  { edgeId: 'e_lib_sealed', fromId: 'loc_acad_library', toId: 'loc_acad_sealed_archive', kind: 'door', distanceMeters: 40, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false, lockedByDefault: true },

  // Stairs Floor 2 <-> Floor 3
  { edgeId: 'e_cor2_dorm3', fromId: 'loc_acad_corridor_east', toId: 'loc_acad_dorm_commons', kind: 'stairs', distanceMeters: 80, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_class_faculty3', fromId: 'loc_acad_classrooms', toId: 'loc_acad_faculty_wing', kind: 'stairs', distanceMeters: 80, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false, lockedByDefault: true },

  // Academy Floor 3 & Tower
  { edgeId: 'e_dorm_observatory', fromId: 'loc_acad_dorm_commons', toId: 'loc_acad_observatory', kind: 'stairs', distanceMeters: 95, baseTravelSeconds: 5, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_faculty_observatory', fromId: 'loc_acad_faculty_wing', toId: 'loc_acad_observatory', kind: 'corridor', distanceMeters: 75, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false },

  // Town connections
  { edgeId: 'e_road_square', fromId: 'loc_town_road', toId: 'loc_town_square', kind: 'road', distanceMeters: 280, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_sq_main', fromId: 'loc_town_square', toId: 'loc_town_main_street', kind: 'road', distanceMeters: 110, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_main_magicshop', fromId: 'loc_town_main_street', toId: 'loc_town_magic_shop', kind: 'door', distanceMeters: 35, baseTravelSeconds: 2, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_main_bookstore', fromId: 'loc_town_main_street', toId: 'loc_town_bookstore', kind: 'door', distanceMeters: 40, baseTravelSeconds: 2, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_main_craft', fromId: 'loc_town_main_street', toId: 'loc_town_craft_workshop', kind: 'door', distanceMeters: 50, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_sq_tavern', fromId: 'loc_town_square', toId: 'loc_town_tavern', kind: 'door', distanceMeters: 55, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_sq_teahouse', fromId: 'loc_town_square', toId: 'loc_town_teahouse', kind: 'door', distanceMeters: 60, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_sq_market', fromId: 'loc_town_square', toId: 'loc_town_market', kind: 'road', distanceMeters: 130, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_sq_post', fromId: 'loc_town_square', toId: 'loc_town_post', kind: 'door', distanceMeters: 80, baseTravelSeconds: 3, bidirectional: true, weatherAffected: false },
  { edgeId: 'e_sq_inn', fromId: 'loc_town_square', toId: 'loc_town_inn', kind: 'road', distanceMeters: 120, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_inn_residential', fromId: 'loc_town_inn', toId: 'loc_town_residential', kind: 'road', distanceMeters: 140, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_market_residential', fromId: 'loc_town_market', toId: 'loc_town_residential', kind: 'road', distanceMeters: 150, baseTravelSeconds: 5, bidirectional: true, weatherAffected: true },

  // Nature connections
  { edgeId: 'e_meadow_lake', fromId: 'loc_nat_meadow', toId: 'loc_nat_lake', kind: 'trail', distanceMeters: 260, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_meadow_forest_edge', fromId: 'loc_nat_meadow', toId: 'loc_nat_forest_edge', kind: 'trail', distanceMeters: 240, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_lake_waterfall', fromId: 'loc_nat_lake', toId: 'loc_nat_waterfall', kind: 'trail', distanceMeters: 220, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_lake_valley', fromId: 'loc_nat_lake', toId: 'loc_nat_valley', kind: 'trail', distanceMeters: 300, baseTravelSeconds: 7, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_fedge_deep', fromId: 'loc_nat_forest_edge', toId: 'loc_nat_deep_forest', kind: 'trail', distanceMeters: 380, baseTravelSeconds: 9, bidirectional: true, weatherAffected: true, lockedByDefault: true },
  { edgeId: 'e_deep_pass', fromId: 'loc_nat_deep_forest', toId: 'loc_nat_mountain_pass', kind: 'trail', distanceMeters: 420, baseTravelSeconds: 10, bidirectional: true, weatherAffected: true, lockedByDefault: true },
  { edgeId: 'e_waterfall_cavern', fromId: 'loc_nat_waterfall', toId: 'loc_nat_cavern', kind: 'trail', distanceMeters: 180, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true, lockedByDefault: true },
  { edgeId: 'e_valley_ruins', fromId: 'loc_nat_valley', toId: 'loc_nat_ruins', kind: 'trail', distanceMeters: 290, baseTravelSeconds: 7, bidirectional: true, weatherAffected: true },
  { edgeId: 'e_cavern_ruins', fromId: 'loc_nat_cavern', toId: 'loc_nat_ruins', kind: 'trail', distanceMeters: 260, baseTravelSeconds: 7, bidirectional: true, weatherAffected: true },

  // Secret passages
  { edgeId: 'e_sec_cor2_mirror', fromId: 'loc_acad_corridor_east', toId: 'loc_sec_mirror_vault', kind: 'secret_passage', distanceMeters: 35, baseTravelSeconds: 4, bidirectional: true, weatherAffected: false, lockedByDefault: true, conditionNote: 'Lối đi sau bức tranh cổ' },
  { edgeId: 'e_sec_obs_bell', fromId: 'loc_acad_observatory', toId: 'loc_sec_bell_spire', kind: 'secret_passage', distanceMeters: 45, baseTravelSeconds: 5, bidirectional: true, weatherAffected: true, lockedByDefault: true, conditionNote: 'Cầu thang xoắn giấu sau kính thiên văn' },
  { edgeId: 'e_sec_market_alley', fromId: 'loc_town_market', toId: 'loc_sec_whisper_alley', kind: 'secret_passage', distanceMeters: 50, baseTravelSeconds: 4, bidirectional: true, weatherAffected: true, lockedByDefault: true, conditionNote: 'Cửa gỗ hẹp sau sạp dược liệu' },
  { edgeId: 'e_sec_ruins_sanctum', fromId: 'loc_nat_ruins', toId: 'loc_sec_starlight_sanctum', kind: 'secret_passage', distanceMeters: 120, baseTravelSeconds: 6, bidirectional: true, weatherAffected: true, lockedByDefault: true, conditionNote: 'Cổng sương mù cổ đại' },
];

const LOCATION_INDEX = new Map<string, WorldLocation>(
  WORLD_LOCATIONS.map((loc) => [loc.locationId, loc])
);

export function getLocationById(locationId: string): WorldLocation | null {
  return LOCATION_INDEX.get(locationId) ?? null;
}

export function getRegionById(regionId: RegionId): WorldRegion | null {
  return WORLD_REGIONS.find((r) => r.regionId === regionId) ?? null;
}

export function isInteractiveLocation(loc: WorldLocation): boolean {
  return loc.type !== 'building' || loc.locationId === 'loc_acad_greenhouse' || loc.regionId === 'reg_town';
}

export function isTravelableLocation(loc: WorldLocation): boolean {
  return loc.type !== 'floor' && loc.locationId !== 'bld_academy_main';
}

export function getLocationsByRegion(
  regionId: RegionId,
  discoveredSecretIds: string[] = []
): WorldLocation[] {
  const discovered = new Set(discoveredSecretIds);
  return WORLD_LOCATIONS.filter((loc) => {
    if (!isTravelableLocation(loc)) return false;
    if (loc.hiddenOnDefaultMap && !discovered.has(loc.locationId)) {
      return false;
    }
    if (regionId === 'reg_academy') {
      return loc.regionId === 'reg_academy' || (loc.isSecret && (loc.parentId === 'floor_acad_2' || loc.parentId === 'floor_acad_3'));
    }
    if (regionId === 'reg_town') {
      return loc.regionId === 'reg_town' || loc.locationId === 'loc_sec_whisper_alley';
    }
    if (regionId === 'reg_nature') {
      return loc.regionId === 'reg_nature' || loc.locationId === 'loc_sec_starlight_sanctum';
    }
    return loc.regionId === regionId;
  });
}

export function getAcademyFloorLocations(
  floorNumber: number,
  discoveredSecretIds: string[] = []
): WorldLocation[] {
  const discovered = new Set(discoveredSecretIds);
  return WORLD_LOCATIONS.filter((loc) => {
    if (!isTravelableLocation(loc)) return false;
    if (loc.floorNumber !== floorNumber) return false;
    if (loc.hiddenOnDefaultMap && !discovered.has(loc.locationId)) return false;
    return true;
  });
}

export function getConnectionsForLocation(locationId: string): LocationConnection[] {
  return WORLD_EDGES.filter((e) => e.fromId === locationId || (e.bidirectional && e.toId === locationId));
}

/**
 * Kiểm tra tính toàn vẹn đồ thị thế giới: không trùng ID, không gãy liên kết cha/cạnh, không chồng chéo phòng cùng tầng.
 */
export function validateWorldGraphIntegrity(): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();

  for (const loc of WORLD_LOCATIONS) {
    if (seenIds.has(loc.locationId)) {
      errors.push(`Trùng Location ID: ${loc.locationId}`);
    }
    seenIds.add(loc.locationId);
    if (loc.locationId === loc.name) {
      errors.push(`Location ID trùng tên hiển thị: ${loc.locationId}`);
    }
    if (loc.parentId && !LOCATION_INDEX.has(loc.parentId)) {
      errors.push(`Địa điểm ${loc.locationId} trỏ tới parentId không tồn tại: ${loc.parentId}`);
    }
  }

  for (const edge of WORLD_EDGES) {
    if (!LOCATION_INDEX.has(edge.fromId) || !LOCATION_INDEX.has(edge.toId)) {
      errors.push(`Cạnh ${edge.edgeId} tham chiếu địa điểm không tồn tại.`);
    }
  }

  // Kiểm tra không chồng chéo tọa độ chi tiết trên cùng một tầng học viện
  for (const floor of ACADEMY_FLOORS) {
    const rooms = WORLD_LOCATIONS.filter(
      (l) => isTravelableLocation(l) && l.floorNumber === floor.floorNumber
    );
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const dx = Math.abs(rooms[i].detailCoordinates.x - rooms[j].detailCoordinates.x);
        const dy = Math.abs(rooms[i].detailCoordinates.y - rooms[j].detailCoordinates.y);
        if (dx < 60 && dy < 45) {
          errors.push(
            `Chồng chéo tọa độ tầng ${floor.floorNumber}: ${rooms[i].locationId} và ${rooms[j].locationId}`
          );
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
