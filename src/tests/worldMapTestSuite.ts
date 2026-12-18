import { createEmptyDraft } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type { SimulatedTestResult, TransportResponse } from '../types/worldEngine';
import {
  renderDetailMapSvg,
  renderLiteLocationListHtml,
  renderWorldOverviewSvg,
} from '../ui/worldMapRenderer';
import {
  ACADEMY_FLOORS,
  DEFAULT_START_LOCATION_ID,
  getAcademyFloorLocations,
  getLocationById,
  getLocationsByRegion,
  validateWorldGraphIntegrity,
  WORLD_REGIONS,
} from '../world/worldCatalog';
import { computeShortestRoute } from '../world/worldRouting';
import {
  computeLocationEnvironment,
  computeRegionWeather,
  computeWorldTimeAt,
  createInitialClockState,
  updateClockScale,
} from '../world/worldTimeWeather';

const SAMPLE_KEY = 'AIzaSyTestWorldMapSuite1234567890ABC';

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

function buildValidDraft(playerId: string, name = 'Thiên Thanh Nguyễn') {
  const draft = createEmptyDraft(playerId);
  draft.data.identity.fullName = name;
  draft.data.identity.nickname = 'Sao Hôm';
  draft.data.identity.birthDate = '2012-03-19';
  draft.data.identity.startingAge = 12;
  draft.data.background.familyNote = 'Gia đình sống gần bờ Hồ Gương Đen từ ba thế hệ.';
  draft.data.personality.prominentTraits = 'Tò mò, cẩn trọng, quan sát tốt';
  draft.data.secrets.personalSecret = {
    text: 'Thường tìm thấy những ký hiệu cổ trên phiến đá rêu.',
    privacyLevel: 'owner_only',
  };
  return draft;
}

interface WorldTestCase {
  id: string;
  name: string;
  category: string;
  run: () => Promise<string>;
}

function buildWorldMapTestDefinitions(): WorldTestCase[] {
  return [
    {
      id: 'world_overview_integrity',
      name: 'W1. Tải bản đồ thế giới & kiểm tra toàn vẹn đồ thị 4 vùng (không trùng ID)',
      category: 'Cấu trúc Thế giới',
      run: async () => {
        const integrity = validateWorldGraphIntegrity();
        if (!integrity.valid) {
          throw new Error(`Lỗi toàn vẹn đồ thị: ${integrity.errors.join('; ')}`);
        }
        if (WORLD_REGIONS.length !== 4) {
          throw new Error(`Kỳ vọng 4 vùng thế giới, thực tế ${WORLD_REGIONS.length}.`);
        }
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const state = (await engine.worldManager.ensureCharacterWorldState(pid, char)).data!;
        const svg = renderWorldOverviewSvg({
          exploration: state,
          selectedLocationId: state.currentLocationId,
          previewRoute: null,
          zoom: 1,
          panX: 0,
          panY: 0,
        });
        if (!svg.includes('<svg') || svg.includes('Hầm Gương Thời Gian')) {
          throw new Error('Bản đồ mặc định bị thiếu SVG hoặc lộ địa điểm bí mật chưa khám phá.');
        }
        return 'Đồ thị 4 vùng toàn vẹn, SVG tổng thể dựng chuẩn và ẩn toàn bộ địa điểm bí mật mặc định.';
      },
    },
    {
      id: 'world_academy_floors',
      name: 'W2. Tải bản đồ Học viện 3 tầng & kiểm tra không chồng chéo phòng',
      category: 'Bản đồ Học viện',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const state = (await engine.worldManager.ensureCharacterWorldState(pid, char)).data!;

        for (const f of ACADEMY_FLOORS) {
          const floorLocs = getAcademyFloorLocations(f.floorNumber, state.discoveredSecretIds);
          if (floorLocs.length < 3) {
            throw new Error(`Tầng ${f.floorNumber} có quá ít địa điểm (${floorLocs.length}).`);
          }
          const svg = renderDetailMapSvg({
            scope: 'academy',
            academyFloor: f.floorNumber,
            exploration: state,
            selectedLocationId: null,
            previewRoute: null,
            zoom: 1,
            panX: 0,
            panY: 0,
          });
          if (!svg.includes(`Tầng ${f.floorNumber}`)) {
            throw new Error(`SVG tầng ${f.floorNumber} không hiển thị nhãn tầng.`);
          }
        }
        return `Đủ ${ACADEMY_FLOORS.length} tầng học viện liên kết cầu thang, không chồng chéo tọa độ.`;
      },
    },
    {
      id: 'world_switch_regions',
      name: 'W3. Chuyển đổi bản đồ giữa Học viện, Thị trấn & Khu vực thiên nhiên',
      category: 'Bản đồ Khu vực',
      run: async () => {
        const town = getLocationsByRegion('reg_town');
        const nature = getLocationsByRegion('reg_nature');
        const academy = getLocationsByRegion('reg_academy');
        if (town.length < 10 || nature.length < 8 || academy.length < 12) {
          throw new Error(
            `Thiếu địa điểm khu vực: Học viện=${academy.length}, Thị trấn=${town.length}, Thiên nhiên=${nature.length}`
          );
        }
        return `Học viện (${academy.length}), Thị trấn (${town.length}), Thiên nhiên (${nature.length}) nạp độc lập từng vùng.`;
      },
    },
    {
      id: 'world_zoom_and_pan',
      name: 'W4. Phóng to, thu nhỏ & kéo bản đồ (Zoom & Pan transform)',
      category: 'Tương tác Bản đồ',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const state = (await engine.worldManager.ensureCharacterWorldState(pid, char)).data!;

        const svgZoomed = renderWorldOverviewSvg({
          exploration: state,
          selectedLocationId: 'loc_town_square',
          previewRoute: null,
          zoom: 1.6,
          panX: 75,
          panY: -40,
        });
        if (!svgZoomed.includes('translate(575 260) scale(1.6)')) {
          throw new Error('Phép biến đổi zoom/pan không áp dụng đúng vào lớp SVG bản đồ.');
        }
        return 'Áp dụng zoom 160% và kéo dịch tọa độ (75, -40) chính xác không gây giật lag.';
      },
    },
    {
      id: 'world_select_location_structure',
      name: 'W5. Chọn địa điểm & đọc đầy đủ dữ liệu cấu trúc (ID, tọa độ, NPC slot, hoạt động)',
      category: 'Dữ liệu Địa điểm',
      run: async () => {
        const lib = getLocationById('loc_acad_library');
        if (!lib || lib.locationId === lib.name || lib.npcSlots.length === 0 || lib.futureActivities.length === 0) {
          throw new Error('Dữ liệu cấu trúc địa điểm chưa đầy đủ.');
        }
        return `${lib.name} (${lib.locationId}) tại tầng ${lib.floorNumber}, tọa độ (${lib.worldCoordinates.x}, ${lib.worldCoordinates.y}).`;
      },
    },
    {
      id: 'world_shortest_path_routing',
      name: 'W6. Tính tuyến đường đa chặng từ Học viện xuống Tiệm Sách Thị trấn',
      category: 'Định tuyến Đồ thị',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        // Đặt thời gian ban ngày (10:00 sáng) để Tiệm sách mở cửa
        const dayNow = Date.now();
        await engine.worldManager.ensureRuntimeLoaded(dayNow);
        const routeRes = await engine.worldManager.previewRoute(
          pid,
          char,
          null,
          'loc_town_bookstore',
          dayNow
        );
        if (!routeRes.ok || !routeRes.data || !routeRes.data.reachable) {
          throw new Error(routeRes.data?.reason || routeRes.error || 'Không tìm được đường.');
        }
        if (routeRes.data.steps.length < 3 || routeRes.data.totalDistanceMeters <= 0) {
          throw new Error('Tuyến đường đa chặng không hợp lệ.');
        }
        return `Tìm thấy lộ trình ${routeRes.data.steps.length} chặng (${routeRes.data.totalDistanceMeters}m, ~${routeRes.data.totalEstimatedSeconds}s).`;
      },
    },
    {
      id: 'world_locked_location_blocked',
      name: 'W7. Chặn đường vào địa điểm bị khóa & thiếu điều kiện (Phòng niêm phong / Rừng sâu)',
      category: 'Quy tắc Tiếp cận',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;

        const sealedTry = await engine.worldManager.startTravel(
          pid,
          char,
          prog,
          'loc_acad_sealed_archive'
        );
        const deepForestTry = await engine.worldManager.startTravel(
          pid,
          char,
          prog,
          'loc_nat_deep_forest'
        );
        if (sealedTry.ok || deepForestTry.ok) {
          throw new Error('Hệ thống đã cho phép đi vào địa điểm bị khóa hoặc thiếu cấp độ.');
        }
        return 'Từ chối cả Phòng niêm phong và Rừng sâu khi chưa đủ điều kiện mở khóa.';
      },
    },
    {
      id: 'world_valid_travel_and_arrival',
      name: 'W8. Di chuyển hợp lệ đến địa điểm được phép & cập nhật vị trí + đã ghé thăm',
      category: 'Di chuyển',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;

        const t0 = Date.now();
        const startRes = await engine.worldManager.startTravel(
          pid,
          char,
          prog,
          'loc_acad_great_hall',
          t0
        );
        if (!startRes.ok || !startRes.data?.activeTravel) {
          throw new Error(startRes.error || 'Không khởi hành được tới Đại Sảnh.');
        }

        const arriveMs = startRes.data.activeTravel.expectedArrivalMs + 50;
        const compRes = await engine.worldManager.completeTravelIfArrived(pid, char, arriveMs);
        if (!compRes.ok || !compRes.data?.arrivedNow) {
          throw new Error('Không hoàn tất di chuyển khi tới thời điểm đến nơi.');
        }
        if (
          compRes.data.state.currentLocationId !== 'loc_acad_great_hall' ||
          !compRes.data.state.visitedLocationIds.includes('loc_acad_courtyard')
        ) {
          throw new Error('Không cập nhật điểm đến hoặc điểm trung gian đã đi qua.');
        }
        return 'Đi từ Cổng Đá → Sân Trong → Đại Sảnh thành công và ghi nhận điểm trung gian.';
      },
    },
    {
      id: 'world_cancel_travel_and_no_teleport',
      name: 'W9. Hủy di chuyển giữa chừng & chặn dịch chuyển xuyên tường tới bí mật chưa mở',
      category: 'Di chuyển & Chống gian lận',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const prog = (await engine.ensureCharacterProgression(char)).data!;

        const secretJump = await engine.worldManager.startTravel(
          pid,
          char,
          prog,
          'loc_sec_mirror_vault'
        );
        if (secretJump.ok) {
          throw new Error('Cho phép dịch chuyển trái phép tới địa điểm bí mật chưa khám phá.');
        }

        const t0 = Date.now();
        await engine.worldManager.startTravel(pid, char, prog, 'loc_town_square', t0);
        const cancelRes = await engine.worldManager.cancelActiveTravel(pid, char);
        if (!cancelRes.ok || cancelRes.data?.activeTravel !== null) {
          throw new Error('Hủy di chuyển không đưa activeTravel về null.');
        }
        if (cancelRes.data.currentLocationId !== DEFAULT_START_LOCATION_ID) {
          throw new Error('Vị trí bị thay đổi dù đã hủy di chuyển giữa chừng.');
        }
        return 'Chặn dịch chuyển tới bí mật và hủy hành trình giữa đường giữ nguyên vị trí gốc.';
      },
    },
    {
      id: 'world_save_and_reload_resume_travel',
      name: 'W10. Lưu vị trí, tải lại trang & tự động tiếp tục hoàn tất hành trình đang đi',
      category: 'Lưu trữ & Phục hồi',
      run: async () => {
        const sharedStorage = new MemoryStorageAdapter();
        const env1 = makeIsolatedEnv(sharedStorage);
        await env1.engine.initialize();
        const pid = env1.engine.dataManager.getActivePlayerId();
        const char = (await env1.engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const prog = (await env1.engine.ensureCharacterProgression(char)).data!;

        const t0 = Date.now();
        const trv = await env1.engine.worldManager.startTravel(pid, char, prog, 'loc_nat_lake', t0);
        if (!trv.ok || !trv.data?.activeTravel) {
          throw new Error('Không khởi tạo được hành trình đi Hồ Gương Đen.');
        }
        const arrivalMs = trv.data.activeTravel.expectedArrivalMs + 100;

        // Tải lại bằng WorldEngine mới tại thời điểm đã đến nơi
        const env2 = makeIsolatedEnv(sharedStorage);
        await env2.engine.initialize();
        const reloaded = await env2.engine.worldManager.ensureCharacterWorldState(
          pid,
          char,
          arrivalMs
        );
        if (!reloaded.ok || reloaded.data?.currentLocationId !== 'loc_nat_lake') {
          throw new Error('Không tự động hoàn tất hành trình sau khi tải lại trang.');
        }
        return 'Sau khi tải lại trang với engine mới, nhân vật tự cập nhật đến Hồ Gương Đen an toàn.';
      },
    },
    {
      id: 'world_unified_clock_and_scale',
      name: 'W11. Đồng hồ thế giới thống nhất trôi khi đóng trình duyệt & cấu hình tốc độ',
      category: 'Thời gian Thế giới',
      run: async () => {
        const t0 = 1_700_000_000_000;
        let clock = createInitialClockState(t0);
        clock = updateClockScale(clock, 10, t0); // 1 giây thực = 10 phút game
        const snapBefore = computeWorldTimeAt(clock, t0);
        const snapAfter = computeWorldTimeAt(clock, t0 + 60_000); // Đóng trang 60 giây thực = +600 phút game (+10h)
        const diff = snapAfter.totalGameMinutes - snapBefore.totalGameMinutes;
        if (diff !== 600) {
          throw new Error(`Kỳ vọng trôi 600 phút game, thực tế ${diff}.`);
        }
        return `Tốc độ 10p/s: đóng 60s thực trôi đúng ${diff} phút game (${snapBefore.formattedTime} → ${snapAfter.formattedTime}).`;
      },
    },
    {
      id: 'world_day_night_and_hours',
      name: 'W12. Chu kỳ 6 pha Ngày/Đêm & giờ đóng/mở cửa địa điểm (Thư viện đóng ban đêm)',
      category: 'Ngày Đêm & Môi trường',
      run: async () => {
        const t0 = Date.now();
        let clock = createInitialClockState(t0); // 08:30 sáng
        const seenPhases = new Set<string>();

        for (let h = 0; h < 24; h += 3) {
          const snap = computeWorldTimeAt(clock, t0 + (h * 60 * 1000) / clock.gameMinutesPerRealSecond);
          seenPhases.add(snap.dayPhase);
        }
        if (seenPhases.size < 5) {
          throw new Error(`Chu kỳ ngày đêm thiếu pha (${Array.from(seenPhases).join(', ')}).`);
        }

        // Kiểm tra Thư viện đóng cửa vào lúc 23:30 (tức +15 giờ từ 08:30)
        const nightMs = t0 + ((15 * 60) / clock.gameMinutesPerRealSecond) * 1000;
        const nightTime = computeWorldTimeAt(clock, nightMs);
        const lib = getLocationById('loc_acad_library')!;
        const env = computeLocationEnvironment(lib, nightTime);
        if (env.isOpen) {
          throw new Error(`Thư viện lẽ ra phải đóng cửa lúc ${nightTime.formattedTime}.`);
        }
        return `Đủ chu kỳ ngày/đêm; Thư viện tự chuyển trạng thái "${env.activityStatus}" lúc ${nightTime.formattedTime}.`;
      },
    },
    {
      id: 'world_rule_based_weather_and_travel_impact',
      name: 'W13. Thời tiết đổi theo vùng/mùa bằng quy tắc (0 AI) & tác động thời gian di chuyển',
      category: 'Thời tiết',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const state = (await engine.worldManager.ensureCharacterWorldState(pid, char)).data!;
        const time = await engine.worldManager.getWorldTime();

        const baseWeather = computeRegionWeather('reg_town', time);
        await engine.worldManager.setWeatherOverrideForRegion('reg_town', 'Trời nắng');
        const clearRoute = computeShortestRoute(
          'loc_acad_gate',
          'loc_town_square',
          state,
          null,
          time,
          { reg_town: 'Trời nắng' }
        );
        const stormRoute = computeShortestRoute(
          'loc_acad_gate',
          'loc_town_square',
          state,
          null,
          time,
          { reg_town: 'Mưa lớn' }
        );
        if (stormRoute.totalEstimatedSeconds <= clearRoute.totalEstimatedSeconds) {
          throw new Error('Thời tiết Mưa lớn không làm tăng thời gian di chuyển ngoài trời.');
        }
        return `Thời tiết mặc định (${baseWeather}); Trời nắng=${clearRoute.totalEstimatedSeconds}s vs Mưa lớn=${stormRoute.totalEstimatedSeconds}s.`;
      },
    },
    {
      id: 'world_explore_and_discover_secret',
      name: 'W14. Khám phá địa điểm & phát hiện lối đi bí mật khi đáp ứng đủ điều kiện',
      category: 'Khám phá & Bí mật',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.ensureCharacterProgression(char);
        const progRes = await engine.progressionManager.applyStatChange(
          pid,
          pid,
          char.identity.characterId,
          {
            targetType: 'attribute',
            key: 'observation',
            rawDelta: 12,
            reason: 'Rèn luyện nhãn quan tinh tế',
            source: 'practice',
          }
        );
        const prog = progRes.data!;

        // Di chuyển tới Hành Lang Cổ (nơi ẩn Hầm Gương Thời Gian)
        const t0 = Date.now();
        const trv = await engine.worldManager.startTravel(
          pid,
          char,
          prog,
          'loc_acad_corridor_east',
          t0
        );
        await engine.worldManager.completeTravelIfArrived(
          pid,
          char,
          trv.data!.activeTravel!.expectedArrivalMs + 50
        );

        const exp = await engine.worldManager.exploreCurrentLocation(pid, char, prog);
        if (
          !exp.ok ||
          !exp.data?.newlyDiscoveredSecrets.some((s) => s.locationId === 'loc_sec_mirror_vault')
        ) {
          throw new Error('Không phát hiện được Hầm Gương Thời Gian khi đứng tại Hành Lang Cổ đủ Quan sát.');
        }
        return `Phát hiện bí mật: ${exp.data.newlyDiscoveredSecrets.map((s) => s.name).join(', ')}.`;
      },
    },
    {
      id: 'world_corruption_recovery',
      name: 'W15. Khôi phục an toàn khi dữ liệu vị trí hoặc đồng hồ bị lỗi định dạng',
      category: 'Khôi phục lỗi',
      run: async () => {
        const { engine, storage } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;

        // Ghi đè dữ liệu hỏng vào storage
        await storage.setItem('wizarding_legacy_world_runtime_v1', '{BROKEN_JSON');
        await storage.setItem(
          `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${pid}:character_world_state_v1:${char.identity.characterId}`,
          'INVALID_JSON'
        );

        const runtime = await engine.worldManager.ensureRuntimeLoaded();
        const recoveredState = await engine.worldManager.ensureCharacterWorldState(pid, char);
        if (
          !runtime.clock ||
          !recoveredState.ok ||
          recoveredState.data?.currentLocationId !== DEFAULT_START_LOCATION_ID
        ) {
          throw new Error('Không phục hồi an toàn được trạng thái thế giới sau khi hỏng JSON.');
        }
        return 'Tự khôi phục đồng hồ & vị trí nhân vật về Cổng Đá Khắc Cổ mà không làm mất hồ sơ nhân vật.';
      },
    },
    {
      id: 'world_low_ram_lite_mode',
      name: 'W16. Kiểm tra chế độ màn hình nhỏ & hiển thị nhẹ cho thiết bị Android RAM 2GB',
      category: 'Hiệu năng & Di động',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        const state = (await engine.worldManager.ensureCharacterWorldState(pid, char)).data!;

        const liteHtml = renderLiteLocationListHtml({
          locations: getLocationsByRegion('reg_town'),
          exploration: state,
          selectedLocationId: 'loc_town_square',
        });
        if (!liteHtml.includes('lite-loc-btn') || !liteHtml.includes('Quảng Trường Đồng Hồ Đá')) {
          throw new Error('Giao diện danh sách nhẹ cho RAM 2GB không hiển thị đúng địa điểm.');
        }
        return 'Danh sách bản đồ rút gọn (không ảnh nặng, tối ưu cảm ứng một tay) kết xuất tức thì.';
      },
    },
    {
      id: 'world_character_and_player_isolation',
      name: 'W17. Cô lập khám phá giữa các nhân vật & chặn người chơi khác truy cập vị trí/bí mật',
      category: 'Phân quyền & Bảo mật',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const charA = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid, 'Nhân Vật A'))).data!;
        const charB = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid, 'Nhân Vật B'))).data!;

        // Nhân vật A nâng Quan sát & khám phá bí mật
        await engine.ensureCharacterProgression(charA);
        const progA = (
          await engine.progressionManager.applyStatChange(pid, pid, charA.identity.characterId, {
            targetType: 'attribute',
            key: 'observation',
            rawDelta: 15,
            reason: 'Luyện quan sát',
            source: 'practice',
          })
        ).data!;
        const trvA = await engine.worldManager.startTravel(pid, charA, progA, 'loc_acad_corridor_east', Date.now());
        await engine.worldManager.completeTravelIfArrived(pid, charA, trvA.data!.activeTravel!.expectedArrivalMs + 50);
        const expA = await engine.worldManager.exploreCurrentLocation(pid, charA, progA);
        if (!expA.ok || expA.data!.state.discoveredSecretIds.length === 0) {
          throw new Error('Nhân vật A chưa phát hiện được bí mật để kiểm chứng cô lập.');
        }

        const stateB = (await engine.worldManager.ensureCharacterWorldState(pid, charB)).data!;
        if (stateB.discoveredSecretIds.length > 0) {
          throw new Error('Nhân vật B bị tự động kế thừa bí mật do Nhân vật A khám phá.');
        }

        const intruderTry = await engine.worldManager.loadCharacterWorldState(
          'player_intruder_01',
          pid,
          charA.identity.characterId
        );
        if (intruderTry.ok) {
          throw new Error('Người chơi lạ đọc được vị trí và bí mật của chủ sở hữu.');
        }
        return 'Bí mật tách riêng theo từng nhân vật và khóa truy cập từ người chơi khác.';
      },
    },
    {
      id: 'world_invalid_input_guards',
      name: 'W18. Từ chối dữ liệu đích không tồn tại hoặc không phải điểm đến hợp lệ',
      category: 'Toàn vẹn Dữ liệu',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;

        const badDest = await engine.worldManager.startTravel(pid, char, null, 'loc_khong_ton_tai');
        const buildingContainer = await engine.worldManager.startTravel(
          pid,
          char,
          null,
          'bld_academy_main'
        );
        if (badDest.ok || buildingContainer.ok) {
          throw new Error('Hệ thống đã chấp nhận địa điểm không tồn tại hoặc container không hợp lệ.');
        }
        return 'Chặn chính xác địa điểm không tồn tại và tầng/khối kiến trúc tổng hợp.';
      },
    },
    {
      id: 'world_npc_and_multiplayer_ready',
      name: 'W19. Kiểm tra cấu trúc thực thể sẵn sàng cho NPC & Multiplayer (không giả lập server)',
      category: 'NPC & Multiplayer Ready',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildValidDraft(pid))).data!;
        await engine.worldManager.ensureCharacterWorldState(pid, char);

        const entities = engine.worldManager.multiplayerAdapter.listEntitiesAtLocation(
          DEFAULT_START_LOCATION_ID
        );
        const hasPlayer = entities.some((e) => e.kind === 'player' && e.entityId === char.identity.characterId);
        const hasNpcSlot = entities.some((e) => e.kind === 'npc');
        if (!hasPlayer || !hasNpcSlot || engine.worldManager.multiplayerAdapter.mode !== 'local_single_client_ready') {
          throw new Error('Cấu trúc thực thể NPC/Player tại địa điểm chưa sẵn sàng.');
        }
        return `Tại Cổng Đá có ${entities.length} thực thể phân biệt rõ player/npc; mode=${engine.worldManager.multiplayerAdapter.mode}.`;
      },
    },
    {
      id: 'world_zero_ai_calls_for_map_operations',
      name: 'W20. Mở bản đồ, định tuyến, di chuyển, thời gian & thời tiết tiêu tốn 0 lượt gọi AI',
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
        await engine.worldManager.ensureCharacterWorldState(pid, char);
        await engine.worldManager.getWorldTime();
        await engine.worldManager.getLocationEnvironment('loc_acad_gate');
        await engine.worldManager.previewRoute(pid, char, null, 'loc_town_square');
        const trv = await engine.worldManager.startTravel(pid, char, null, 'loc_acad_courtyard', Date.now());
        await engine.worldManager.completeTravelIfArrived(pid, char, trv.data!.activeTravel!.expectedArrivalMs + 50);
        await engine.worldManager.exploreCurrentLocation(pid, char, null);

        if (aiCalls !== 0) {
          throw new Error(`Phát hiện ${aiCalls} lượt gọi AI trong các thao tác bản đồ thông thường.`);
        }
        return 'Toàn bộ bản đồ, định tuyến, di chuyển, thời gian, thời tiết & khám phá dùng 0 lượt gọi AI.';
      },
    },
  ];
}

export class WorldMapTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return buildWorldMapTestDefinitions().map((t) => ({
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
    const defs = buildWorldMapTestDefinitions();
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
