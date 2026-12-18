import type {
  DayPhase,
  LocationEnvironmentState,
  RegionId,
  WeatherType,
  WorldClockState,
  WorldLocation,
  WorldSeason,
  WorldTimeSnapshot,
} from '../types/worldMap';
import { WORLD_SCHEMA_VERSION } from './worldCatalog';

export const WORLD_TIME_CONFIG = Object.freeze({
  CALENDAR_NAME: 'Kỷ Nguyên Nguyệt Ảnh',
  START_YEAR: 1248,
  DAYS_PER_MONTH: 30,
  MONTHS_PER_YEAR: 12,
  /** Mặc định: 1 giây thực tế = 2 phút trong thế giới trò chơi (1 ngày game = 12 phút thực) */
  DEFAULT_GAME_MINUTES_PER_REAL_SEC: 2,
  MIN_SCALE: 0.1,
  MAX_SCALE: 60,
});

export function createInitialClockState(nowMs: number = Date.now()): WorldClockState {
  // Khởi đầu lúc 08:30 sáng, Ngày 15 Tháng 9 (Mùa Thu khai giảng)
  const initialTotalMinutes =
    ((WORLD_TIME_CONFIG.START_YEAR * 12 + 8) * 30 + 14) * 24 * 60 + 8 * 60 + 30;
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    anchorRealMs: nowMs,
    anchorGameMinutes: initialTotalMinutes,
    gameMinutesPerRealSecond: WORLD_TIME_CONFIG.DEFAULT_GAME_MINUTES_PER_REAL_SEC,
    paused: false,
  };
}

export function getDayPhaseFromHour(hour: number): DayPhase {
  if (hour >= 5 && hour < 7) return 'Bình minh';
  if (hour >= 7 && hour < 11) return 'Buổi sáng';
  if (hour >= 11 && hour < 14) return 'Buổi trưa';
  if (hour >= 14 && hour < 17) return 'Buổi chiều';
  if (hour >= 17 && hour < 20) return 'Hoàng hôn';
  return 'Ban đêm';
}

export function getSeasonFromMonth(month: number): WorldSeason {
  if (month >= 3 && month <= 5) return 'Xuân';
  if (month >= 6 && month <= 8) return 'Hạ';
  if (month >= 9 && month <= 11) return 'Thu';
  return 'Đông';
}

export function computeWorldTimeAt(
  clock: WorldClockState,
  nowMs: number = Date.now()
): WorldTimeSnapshot {
  const elapsedSec = clock.paused ? 0 : Math.max(0, (nowMs - clock.anchorRealMs) / 1000);
  const deltaGameMinutes = Math.floor(elapsedSec * clock.gameMinutesPerRealSecond);
  const totalGameMinutes = Math.max(0, Math.floor(clock.anchorGameMinutes + deltaGameMinutes));

  const minutesInDay = totalGameMinutes % (24 * 60);
  const hour = Math.floor(minutesInDay / 60);
  const minute = minutesInDay % 60;

  const totalDays = Math.floor(totalGameMinutes / (24 * 60));
  const day = (totalDays % WORLD_TIME_CONFIG.DAYS_PER_MONTH) + 1;
  const totalMonths = Math.floor(totalDays / WORLD_TIME_CONFIG.DAYS_PER_MONTH);
  const month = (totalMonths % WORLD_TIME_CONFIG.MONTHS_PER_YEAR) + 1;
  const year = Math.floor(totalMonths / WORLD_TIME_CONFIG.MONTHS_PER_YEAR);

  const season = getSeasonFromMonth(month);
  const dayPhase = getDayPhaseFromHour(hour);

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');

  return {
    calendarName: WORLD_TIME_CONFIG.CALENDAR_NAME,
    year,
    month,
    day,
    hour,
    minute,
    season,
    dayPhase,
    totalGameMinutes,
    formattedTime: `${hh}:${mm}`,
    formattedDate: `Ngày ${day}, Tháng ${month}, Năm ${year} (${season})`,
  };
}

export function updateClockScale(
  clock: WorldClockState,
  newScale: number,
  nowMs: number = Date.now()
): WorldClockState {
  if (!Number.isFinite(newScale)) {
    return clock;
  }
  const snap = computeWorldTimeAt(clock, nowMs);
  const clamped = Math.max(
    WORLD_TIME_CONFIG.MIN_SCALE,
    Math.min(WORLD_TIME_CONFIG.MAX_SCALE, newScale)
  );
  return {
    ...clock,
    anchorRealMs: nowMs,
    anchorGameMinutes: snap.totalGameMinutes,
    gameMinutesPerRealSecond: clamped,
  };
}

export function advanceClockByGameMinutes(
  clock: WorldClockState,
  addMinutes: number,
  nowMs: number = Date.now()
): WorldClockState {
  const snap = computeWorldTimeAt(clock, nowMs);
  return {
    ...clock,
    anchorRealMs: nowMs,
    anchorGameMinutes: Math.max(0, snap.totalGameMinutes + Math.floor(addMinutes)),
  };
}

/**
 * Mô phỏng thời tiết bằng quy tắc xác định theo vùng + mùa + chu kỳ 4 giờ game.
 * Không gọi Gemini API.
 */
export function computeRegionWeather(
  regionId: RegionId,
  time: WorldTimeSnapshot,
  overrides?: Partial<Record<RegionId, WeatherType>>
): WeatherType {
  const override = overrides?.[regionId];
  if (override) {
    return override;
  }

  // Chu kỳ thời tiết thay đổi mỗi 4 giờ trong game
  const blockIndex = Math.floor(time.totalGameMinutes / 240);
  const regionSeed =
    regionId === 'reg_academy'
      ? 3
      : regionId === 'reg_town'
        ? 7
        : regionId === 'reg_nature'
          ? 13
          : 19;
  const hash = (blockIndex * 31 + regionSeed * 17 + time.month * 5) % 100;

  if (regionId === 'reg_secrets') {
    return hash < 45 ? 'Mưa sao ma thuật' : 'Sương mù';
  }

  if (time.season === 'Đông') {
    if (hash < 32) return 'Tuyết';
    if (hash < 58) return 'Sương mù';
    if (hash < 76) return 'Gió mạnh';
    if (hash < 92) return 'Nhiều mây';
    return 'Trời nắng';
  }

  if (time.season === 'Thu') {
    if (hash < 24) return 'Sương mù';
    if (hash < 46) return 'Nhiều mây';
    if (hash < 64) return 'Mưa';
    if (hash < 74) return 'Gió mạnh';
    if (hash < 94) return 'Trời nắng';
    return 'Mưa sao ma thuật';
  }

  if (time.season === 'Hạ') {
    if (hash < 46) return 'Trời nắng';
    if (hash < 65) return 'Nhiều mây';
    if (hash < 80) return 'Mưa';
    if (hash < 90) return 'Mưa lớn';
    if (hash < 96) return 'Gió mạnh';
    return 'Mưa sao ma thuật';
  }

  // Xuân
  if (hash < 36) return 'Trời nắng';
  if (hash < 60) return 'Nhiều mây';
  if (hash < 78) return 'Mưa';
  if (hash < 92) return 'Sương mù';
  return 'Mưa sao ma thuật';
}

export function getWeatherTravelMultiplier(weather: WeatherType): number {
  switch (weather) {
    case 'Mưa lớn':
      return 1.35;
    case 'Tuyết':
    case 'Gió mạnh':
      return 1.25;
    case 'Sương mù':
    case 'Mưa':
      return 1.15;
    case 'Mưa sao ma thuật':
      return 0.95;
    default:
      return 1.0;
  }
}

export function isLocationOpenAtTime(location: WorldLocation, time: WorldTimeSnapshot): boolean {
  if (!location.operatingHours) {
    return true;
  }
  const { openHour, closeHour } = location.operatingHours;
  if (openHour <= closeHour) {
    return time.hour >= openHour && time.hour < closeHour;
  }
  return time.hour >= openHour || time.hour < closeHour;
}

export function computeLocationEnvironment(
  location: WorldLocation,
  time: WorldTimeSnapshot,
  weatherOverrides?: Partial<Record<RegionId, WeatherType>>
): LocationEnvironmentState {
  const isOutdoor =
    location.type === 'outdoor_location' ||
    location.locationId === 'loc_acad_greenhouse' ||
    location.locationId === 'loc_town_main_street' ||
    location.locationId === 'loc_town_square' ||
    location.locationId === 'loc_town_market';

  const regionWeather = computeRegionWeather(location.regionId, time, weatherOverrides);
  const weather: WeatherType =
    location.locationId === 'loc_nat_ruins' && time.dayPhase === 'Ban đêm'
      ? 'Mưa sao ma thuật'
      : location.locationId === 'loc_nat_deep_forest' && time.dayPhase === 'Ban đêm'
        ? 'Sương mù'
        : regionWeather;

  let lighting = 'Ánh đèn nến hổ phách dịu ấm';
  if (isOutdoor) {
    switch (time.dayPhase) {
      case 'Bình minh':
        lighting = 'Ánh bình minh hồng nhạt xuyên qua sương sớm';
        break;
      case 'Buổi sáng':
        lighting = 'Ánh sáng ban ngày trong trẻo';
        break;
      case 'Buổi trưa':
        lighting = 'Ánh sáng thiên đỉnh rõ nét';
        break;
      case 'Buổi chiều':
        lighting = 'Nắng chiều xiên bóng dài';
        break;
      case 'Hoàng hôn':
        lighting = 'Ánh chiều tà đỏ hổ phách';
        break;
      case 'Ban đêm':
        lighting =
          weather === 'Mưa sao ma thuật'
            ? 'Bầu trời đêm rực ánh sao ma thuật'
            : 'Ánh trăng lạnh và lồng đèn canh đêm';
        break;
    }
  } else if (time.dayPhase === 'Ban đêm') {
    lighting = 'Đèn phép thuật treo tường sáng dịu trong đêm';
  }

  const isOpen = isLocationOpenAtTime(location, time);

  let crowdLevel: LocationEnvironmentState['crowdLevel'] = 'Thưa thớt';
  if (location.isSecret || location.locationId === 'loc_acad_sealed_archive') {
    crowdLevel = 'Vắng lặng';
  } else if (!isOpen) {
    crowdLevel = 'Vắng lặng';
  } else if (
    (location.locationId === 'loc_acad_great_hall' ||
      location.locationId === 'loc_acad_dining' ||
      location.locationId === 'loc_town_square' ||
      location.locationId === 'loc_town_market') &&
    (time.dayPhase === 'Buổi sáng' || time.dayPhase === 'Buổi trưa' || time.dayPhase === 'Hoàng hôn')
  ) {
    crowdLevel = 'Đông đúc';
  } else if (time.dayPhase === 'Buổi sáng' || time.dayPhase === 'Buổi chiều') {
    crowdLevel = 'Nhộn nhịp';
  }

  const activeEvents: string[] = [];
  if (location.locationId === 'loc_town_square' && time.day % 7 === 0) {
    activeEvents.push('Phiên chợ trao đổi cổ vật cuối tuần tại Quảng trường');
  }
  if (location.locationId === 'loc_acad_great_hall' && time.day === 15 && time.month === 9) {
    activeEvents.push('Không khí Khai Giảng Mùa Thu tại Đại Sảnh');
  }
  if (weather === 'Mưa sao ma thuật') {
    activeEvents.push('Hiện tượng Mưa Sao Ma Thuật đang xuất hiện trong vùng');
  }

  const activityStatus = !isOpen
    ? location.operatingHours?.closedNote || 'Đang đóng cửa ngoài giờ hoạt động'
    : location.futureActivities[0] || 'Hoạt động bình thường';

  return {
    locationId: location.locationId,
    lighting,
    weather,
    crowdLevel,
    activityStatus,
    isOpen,
    activeEvents,
    travelTimeMultiplier: isOutdoor ? getWeatherTravelMultiplier(weather) : 1.0,
  };
}
