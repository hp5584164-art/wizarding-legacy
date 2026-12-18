import type { AIManager } from '../ai/aiManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import type { AIResponseResult, StorageOperationResult } from '../types/worldEngine';
import type {
  CharacterExplorationState,
  ComputedRoute,
  LocationEnvironmentState,
  MultiplayerWorldAdapter,
  PersistedWorldRuntimeState,
  RegionId,
  WeatherType,
  WorldClockState,
  WorldEntityPresence,
  WorldLocation,
  WorldTimeSnapshot,
} from '../types/worldMap';
import {
  DEFAULT_START_LOCATION_ID,
  getConnectionsForLocation,
  getLocationById,
  isTravelableLocation,
  WORLD_LOCATIONS,
  WORLD_SCHEMA_VERSION,
} from './worldCatalog';
import {
  computeShortestRoute,
  createActiveTravelPlan,
  evaluateLocationAccess,
  getTravelProgressSnapshot,
  type LivingLocationOverrideMap,
} from './worldRouting';
import {
  advanceClockByGameMinutes,
  computeLocationEnvironment,
  computeWorldTimeAt,
  createInitialClockState,
  updateClockScale,
} from './worldTimeWeather';

const WORLD_RUNTIME_STORAGE_KEY = 'wizarding_legacy_world_runtime_v1';

function getCharacterWorldDomainKey(characterId: string): string {
  return `character_world_state_v1:${characterId}`;
}

/**
 * Adapter chuẩn bị sẵn cho hệ thống Nhiều người chơi (Multiplayer) & NPC trong tương lai.
 * Hiện tại chạy ở chế độ cục bộ một trình khách; không giả lập server đồng bộ.
 */
export class LocalMultiplayerStubAdapter implements MultiplayerWorldAdapter {
  readonly mode = 'local_single_client_ready' as const;
  private readonly entities = new Map<string, WorldEntityPresence>();

  getClockSourceLabel(): string {
    return 'Đồng hồ thế giới thống nhất cục bộ (Sẵn sàng đồng bộ máy chủ ở giai đoạn sau)';
  }

  listEntitiesAtLocation(locationId: string): WorldEntityPresence[] {
    const loc = getLocationById(locationId);
    const results: WorldEntityPresence[] = [];

    for (const entity of this.entities.values()) {
      if (entity.locationId === locationId) {
        results.push(entity);
      }
    }

    // Hiển thị các điểm chờ NPC dự kiến cho giai đoạn sau (chưa sinh NPC hội thoại đầy đủ)
    if (loc && loc.npcSlots.length > 0) {
      for (const slot of loc.npcSlots) {
        results.push({
          entityId: `slot_${loc.locationId}_${slot.slotId}`,
          kind: 'npc',
          displayName: slot.roleTitle,
          locationId: loc.locationId,
          regionId: loc.regionId,
          activityNote: `Vị trí chờ NPC (${slot.preferredDayPhases.join(', ')})`,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    return results;
  }

  async broadcastPlayerMove(presence: WorldEntityPresence): Promise<void> {
    this.entities.set(presence.entityId, { ...presence });
  }
}

export class WorldManager {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly aiManager: AIManager;
  readonly multiplayerAdapter: MultiplayerWorldAdapter;

  private runtimeState: PersistedWorldRuntimeState | null = null;
  private readonly characterLocks = new Map<string, Promise<unknown>>();
  private recoveredCorruptionNotice: string | null = null;
  private livingLocationOverridesResolver:
    | ((actorPlayerId: string, characterId: string) => Promise<LivingLocationOverrideMap>)
    | null = null;

  constructor(
    dataManager: DataManager,
    storageAdapter: StorageAdapter,
    aiManager: AIManager,
    multiplayerAdapter?: MultiplayerWorldAdapter
  ) {
    this.dataManager = dataManager;
    this.storageAdapter = storageAdapter;
    this.aiManager = aiManager;
    this.multiplayerAdapter = multiplayerAdapter ?? new LocalMultiplayerStubAdapter();
  }

  setLivingLocationOverridesResolver(
    resolver: (actorPlayerId: string, characterId: string) => Promise<LivingLocationOverrideMap>
  ): void {
    this.livingLocationOverridesResolver = resolver;
  }

  private runWithCharacterLock<T>(
    characterId: string,
    operation: () => Promise<T>
  ): Promise<T> {
    const prev = this.characterLocks.get(characterId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(() => operation());
    this.characterLocks.set(
      characterId,
      next.finally(() => {
        if (this.characterLocks.get(characterId) === next) {
          this.characterLocks.delete(characterId);
        }
      })
    );
    return next;
  }

  getCorruptionNotice(): string | null {
    return this.recoveredCorruptionNotice;
  }

  async ensureRuntimeLoaded(nowMs: number = Date.now()): Promise<PersistedWorldRuntimeState> {
    if (this.runtimeState) {
      return this.runtimeState;
    }

    const res = await this.storageAdapter.getItem(WORLD_RUNTIME_STORAGE_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<PersistedWorldRuntimeState>;
        if (
          parsed &&
          parsed.clock &&
          typeof parsed.clock.anchorRealMs === 'number' &&
          typeof parsed.clock.anchorGameMinutes === 'number' &&
          typeof parsed.clock.gameMinutesPerRealSecond === 'number'
        ) {
          this.runtimeState = {
            schemaVersion: parsed.schemaVersion ?? WORLD_SCHEMA_VERSION,
            clock: parsed.clock,
            weatherOverridesByRegion: parsed.weatherOverridesByRegion ?? {},
            updatedAt: parsed.updatedAt ?? new Date(nowMs).toISOString(),
          };
          return this.runtimeState;
        }
        this.recoveredCorruptionNotice =
          'Dữ liệu đồng hồ thế giới bị sai định dạng và đã được khôi phục an toàn về mặc định.';
      } catch {
        this.recoveredCorruptionNotice =
          'Không đọc được trạng thái thế giới cũ; hệ thống đã tự khôi phục đồng hồ thế giới mới.';
      }
    }

    const fresh: PersistedWorldRuntimeState = {
      schemaVersion: WORLD_SCHEMA_VERSION,
      clock: createInitialClockState(nowMs),
      weatherOverridesByRegion: {},
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.runtimeState = fresh;
    await this.saveRuntime();
    return fresh;
  }

  private async saveRuntime(): Promise<void> {
    if (!this.runtimeState) return;
    this.runtimeState.updatedAt = new Date().toISOString();
    await this.storageAdapter.setItem(
      WORLD_RUNTIME_STORAGE_KEY,
      JSON.stringify(this.runtimeState)
    );
  }

  async getWorldTime(nowMs: number = Date.now()): Promise<WorldTimeSnapshot> {
    const runtime = await this.ensureRuntimeLoaded(nowMs);
    return computeWorldTimeAt(runtime.clock, nowMs);
  }

  async setClockScale(
    newScale: number,
    nowMs: number = Date.now()
  ): Promise<WorldClockState> {
    const runtime = await this.ensureRuntimeLoaded(nowMs);
    runtime.clock = updateClockScale(runtime.clock, newScale, nowMs);
    await this.saveRuntime();
    return runtime.clock;
  }

  async advanceWorldTimeMinutes(
    minutes: number,
    nowMs: number = Date.now()
  ): Promise<WorldTimeSnapshot> {
    const runtime = await this.ensureRuntimeLoaded(nowMs);
    runtime.clock = advanceClockByGameMinutes(runtime.clock, minutes, nowMs);
    await this.saveRuntime();
    return computeWorldTimeAt(runtime.clock, nowMs);
  }

  async setWeatherOverrideForRegion(
    regionId: RegionId,
    weather: WeatherType | null
  ): Promise<void> {
    const runtime = await this.ensureRuntimeLoaded();
    if (weather === null) {
      delete runtime.weatherOverridesByRegion[regionId];
    } else {
      runtime.weatherOverridesByRegion[regionId] = weather;
    }
    await this.saveRuntime();
  }

  async getLocationEnvironment(
    locationId: string,
    nowMs: number = Date.now()
  ): Promise<LocationEnvironmentState | null> {
    const loc = getLocationById(locationId);
    if (!loc) return null;
    const runtime = await this.ensureRuntimeLoaded(nowMs);
    const time = computeWorldTimeAt(runtime.clock, nowMs);
    return computeLocationEnvironment(loc, time, runtime.weatherOverridesByRegion);
  }

  private createInitialExplorationState(character: WizardCharacter): CharacterExplorationState {
    const defaultKnown = WORLD_LOCATIONS.filter(
      (l) => isTravelableLocation(l) && !l.hiddenOnDefaultMap
    ).map((l) => l.locationId);

    const defaultUnlocked = WORLD_LOCATIONS.filter(
      (l) => isTravelableLocation(l) && l.unlockedByDefault
    ).map((l) => l.locationId);

    const now = new Date().toISOString();
    return {
      schemaVersion: WORLD_SCHEMA_VERSION,
      characterId: character.identity.characterId,
      ownerPlayerId: character.identity.ownerPlayerId,
      currentLocationId: DEFAULT_START_LOCATION_ID,
      knownLocationIds: defaultKnown,
      visitedLocationIds: [DEFAULT_START_LOCATION_ID],
      exploredLocationIds: [],
      discoveredSecretIds: [],
      unlockedLocationIds: defaultUnlocked,
      milestones: [
        {
          milestoneId: `ms_start_${character.identity.characterId}`,
          locationId: DEFAULT_START_LOCATION_ID,
          title: 'Đặt chân tới Cổng Đá Khắc Cổ Học Viện',
          achievedAt: now,
        },
      ],
      activeTravel: null,
      updatedAt: now,
    };
  }

  async loadCharacterWorldState(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string
  ): Promise<StorageOperationResult<CharacterExplorationState | null>> {
    return this.dataManager.loadScopedData<CharacterExplorationState>(
      actorPlayerId,
      targetOwnerId,
      getCharacterWorldDomainKey(characterId)
    );
  }

  async ensureCharacterWorldState(
    actorPlayerId: string,
    character: WizardCharacter,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<CharacterExplorationState>> {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập bản đồ nhân vật: không phải chủ sở hữu.',
      };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const loaded = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );

      let state: CharacterExplorationState;
      let dirty = false;

      if (!loaded.ok) {
        // Khôi phục an toàn nếu dữ liệu vị trí bị lỗi định dạng nhưng không xóa nhân vật
        state = this.createInitialExplorationState(character);
        this.recoveredCorruptionNotice =
          'Dữ liệu vị trí bản đồ cũ bị lỗi; đã khôi phục về Cổng Đá Khắc Cổ để tiếp tục.';
        dirty = true;
      } else if (!loaded.data) {
        state = this.createInitialExplorationState(character);
        dirty = true;
      } else {
        state = loaded.data;
        // Bảo toàn nếu currentLocationId không còn hợp lệ
        if (!getLocationById(state.currentLocationId)) {
          state.currentLocationId = DEFAULT_START_LOCATION_ID;
          this.recoveredCorruptionNotice =
            'Vị trí lưu trước đây không còn tồn tại; nhân vật được đưa về Cổng Đá Khắc Cổ.';
          dirty = true;
        }
      }

      // Tự động hoàn tất di chuyển nếu đã tới giờ đến nơi sau khi tải lại trang
      if (state.activeTravel && state.activeTravel.status === 'in_progress') {
        const snap = getTravelProgressSnapshot(state.activeTravel, nowMs);
        if (snap.arrived) {
          this.applyArrivalToState(state, state.activeTravel.destinationId, nowMs);
          dirty = true;
        }
      }

      if (dirty) {
        state.updatedAt = new Date(nowMs).toISOString();
        const saveRes = await this.dataManager.saveScopedData(
          actorPlayerId,
          character.identity.ownerPlayerId,
          getCharacterWorldDomainKey(character.identity.characterId),
          state
        );
        if (!saveRes.ok) {
          return { ok: false, error: saveRes.error };
        }
      }

      const loc = getLocationById(state.currentLocationId);
      if (loc) {
        await this.multiplayerAdapter.broadcastPlayerMove({
          entityId: character.identity.characterId,
          kind: 'player',
          displayName: character.identity.fullName,
          locationId: loc.locationId,
          regionId: loc.regionId,
          activityNote: 'Đang hiện diện tại khu vực',
          updatedAt: new Date(nowMs).toISOString(),
        });
      }

      return { ok: true, data: state };
    });
  }

  private applyArrivalToState(
    state: CharacterExplorationState,
    destinationId: string,
    nowMs: number
  ): void {
    state.currentLocationId = destinationId;
    if (!state.visitedLocationIds.includes(destinationId)) {
      state.visitedLocationIds.push(destinationId);
    }
    if (!state.knownLocationIds.includes(destinationId)) {
      state.knownLocationIds.push(destinationId);
    }
    if (state.activeTravel) {
      for (const mid of state.activeTravel.intermediateLocationIds) {
        if (!state.visitedLocationIds.includes(mid)) {
          state.visitedLocationIds.push(mid);
        }
      }
      state.activeTravel = null;
    }
    state.updatedAt = new Date(nowMs).toISOString();
  }

  async previewRoute(
    actorPlayerId: string,
    character: WizardCharacter,
    progression: CharacterProgression | null,
    destinationId: string,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<ComputedRoute>> {
    const stateRes = await this.ensureCharacterWorldState(actorPlayerId, character, nowMs);
    if (!stateRes.ok || !stateRes.data) {
      return { ok: false, error: stateRes.error };
    }
    const runtime = await this.ensureRuntimeLoaded(nowMs);
    const time = computeWorldTimeAt(runtime.clock, nowMs);
    const locOverrides = this.livingLocationOverridesResolver
      ? await this.livingLocationOverridesResolver(
          actorPlayerId,
          character.identity.characterId
        )
      : undefined;
    const route = computeShortestRoute(
      stateRes.data.currentLocationId,
      destinationId,
      stateRes.data,
      progression,
      time,
      runtime.weatherOverridesByRegion,
      locOverrides
    );
    return { ok: true, data: route };
  }

  async startTravel(
    actorPlayerId: string,
    character: WizardCharacter,
    progression: CharacterProgression | null,
    destinationId: string,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<CharacterExplorationState>> {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối di chuyển: không phải chủ sở hữu nhân vật.',
      };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const loaded = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      const state = loaded.ok && loaded.data
        ? loaded.data
        : this.createInitialExplorationState(character);

      if (state.activeTravel && state.activeTravel.status === 'in_progress') {
        const snap = getTravelProgressSnapshot(state.activeTravel, nowMs);
        if (!snap.arrived) {
          return {
            ok: false,
            error: 'Nhân vật đang trong hành trình di chuyển. Hãy chờ đến nơi hoặc hủy hành trình hiện tại.',
          };
        }
        this.applyArrivalToState(state, state.activeTravel.destinationId, nowMs);
      }

      const runtime = await this.ensureRuntimeLoaded(nowMs);
      const time = computeWorldTimeAt(runtime.clock, nowMs);
      const locOverrides = this.livingLocationOverridesResolver
        ? await this.livingLocationOverridesResolver(
            actorPlayerId,
            character.identity.characterId
          )
        : undefined;
      const route = computeShortestRoute(
        state.currentLocationId,
        destinationId,
        state,
        progression,
        time,
        runtime.weatherOverridesByRegion,
        locOverrides
      );

      if (!route.reachable) {
        return {
          ok: false,
          error: route.reason || 'Không thể di chuyển tới địa điểm này.',
        };
      }

      if (state.currentLocationId === destinationId) {
        return { ok: true, data: state };
      }

      state.activeTravel = createActiveTravelPlan(route, nowMs);
      state.updatedAt = new Date(nowMs).toISOString();

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getCharacterWorldDomainKey(character.identity.characterId),
        state
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: state };
    });
  }

  async completeTravelIfArrived(
    actorPlayerId: string,
    character: WizardCharacter,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<{ state: CharacterExplorationState; arrivedNow: boolean }>> {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền cập nhật vị trí nhân vật khác.' };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const loaded = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error || 'Chưa có dữ liệu vị trí nhân vật.' };
      }

      const state = loaded.data;
      if (!state.activeTravel || state.activeTravel.status !== 'in_progress') {
        return { ok: true, data: { state, arrivedNow: false } };
      }

      const snap = getTravelProgressSnapshot(state.activeTravel, nowMs);
      if (!snap.arrived) {
        return { ok: true, data: { state, arrivedNow: false } };
      }

      const destId = state.activeTravel.destinationId;
      this.applyArrivalToState(state, destId, nowMs);

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getCharacterWorldDomainKey(character.identity.characterId),
        state
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }

      const loc = getLocationById(destId);
      if (loc) {
        await this.multiplayerAdapter.broadcastPlayerMove({
          entityId: character.identity.characterId,
          kind: 'player',
          displayName: character.identity.fullName,
          locationId: loc.locationId,
          regionId: loc.regionId,
          activityNote: `Vừa tới ${loc.name}`,
          updatedAt: new Date(nowMs).toISOString(),
        });
      }

      return { ok: true, data: { state, arrivedNow: true } };
    });
  }

  async cancelActiveTravel(
    actorPlayerId: string,
    character: WizardCharacter
  ): Promise<StorageOperationResult<CharacterExplorationState>> {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền hủy hành trình của người chơi khác.' };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const loaded = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error || 'Không tìm thấy trạng thái di chuyển.' };
      }
      const state = loaded.data;
      state.activeTravel = null;
      state.updatedAt = new Date().toISOString();

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getCharacterWorldDomainKey(character.identity.characterId),
        state
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: state };
    });
  }

  /**
   * Khám phá địa điểm hiện tại (logic thuần túy, 0 lượt gọi AI):
   * - Đánh dấu địa điểm đã khám phá kỹ.
   * - Nếu có lối đi bí mật gắn với địa điểm này và nhân vật đáp ứng điều kiện quan sát/cấp độ, hé lộ bí mật chỉ cho riêng nhân vật đó.
   */
  async exploreCurrentLocation(
    actorPlayerId: string,
    character: WizardCharacter,
    progression: CharacterProgression | null,
    nowMs: number = Date.now()
  ): Promise<
    StorageOperationResult<{
      state: CharacterExplorationState;
      newlyDiscoveredSecrets: WorldLocation[];
      newlyUnlocked: WorldLocation[];
    }>
  > {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền khám phá thay người chơi khác.' };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const loaded = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      const state =
        loaded.ok && loaded.data
          ? loaded.data
          : this.createInitialExplorationState(character);

      const currentLoc = getLocationById(state.currentLocationId);
      if (!currentLoc) {
        return { ok: false, error: 'Vị trí hiện tại không hợp lệ.' };
      }

      const nowIso = new Date(nowMs).toISOString();
      if (!state.exploredLocationIds.includes(currentLoc.locationId)) {
        state.exploredLocationIds.push(currentLoc.locationId);
        state.milestones.push({
          milestoneId: `ms_exp_${currentLoc.locationId}_${nowMs}`,
          locationId: currentLoc.locationId,
          title: `Khám phá chi tiết ${currentLoc.name}`,
          achievedAt: nowIso,
        });
      }

      const runtime = await this.ensureRuntimeLoaded(nowMs);
      const time = computeWorldTimeAt(runtime.clock, nowMs);
      const newlyDiscoveredSecrets: WorldLocation[] = [];
      const newlyUnlocked: WorldLocation[] = [];

      const connections = getConnectionsForLocation(currentLoc.locationId);
      for (const edge of connections) {
        const targetId = edge.fromId === currentLoc.locationId ? edge.toId : edge.fromId;
        const neighbor = getLocationById(targetId);
        if (!neighbor) continue;

        if (neighbor.isSecret && !state.discoveredSecretIds.includes(neighbor.locationId)) {
          // Kiểm tra điều kiện phát hiện bí mật (không tự mở nếu cần story flag khóa cứng)
          const cond = neighbor.accessConditions;
          let canDiscover = !cond?.lockedUntilStoryFlag;
          if (canDiscover && cond?.minOverallLevel && (!progression || progression.overallLevel < cond.minOverallLevel)) {
            canDiscover = false;
          }
          if (canDiscover && cond?.requiredAttributes) {
            for (const [k, minVal] of Object.entries(cond.requiredAttributes)) {
              const attr = progression?.attributes[k as keyof typeof progression.attributes];
              if (!attr || (typeof minVal === 'number' && attr.currentValue < minVal)) {
                canDiscover = false;
              }
            }
          }
          if (canDiscover) {
            state.discoveredSecretIds.push(neighbor.locationId);
            if (!state.unlockedLocationIds.includes(neighbor.locationId)) {
              state.unlockedLocationIds.push(neighbor.locationId);
            }
            if (!state.knownLocationIds.includes(neighbor.locationId)) {
              state.knownLocationIds.push(neighbor.locationId);
            }
            state.milestones.push({
              milestoneId: `ms_sec_${neighbor.locationId}_${nowMs}`,
              locationId: neighbor.locationId,
              title: `Phát hiện lối đi bí mật tới ${neighbor.name}`,
              achievedAt: nowIso,
            });
            newlyDiscoveredSecrets.push(neighbor);
          }
        } else if (!neighbor.isSecret && !state.unlockedLocationIds.includes(neighbor.locationId)) {
          const access = evaluateLocationAccess(neighbor, state, progression, time);
          if (access.allowed) {
            state.unlockedLocationIds.push(neighbor.locationId);
            newlyUnlocked.push(neighbor);
          }
        }
      }

      state.updatedAt = nowIso;
      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getCharacterWorldDomainKey(character.identity.characterId),
        state
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }

      return {
        ok: true,
        data: { state, newlyDiscoveredSecrets, newlyUnlocked },
      };
    });
  }

  /**
   * Tác vụ AI tùy chọn (CHỈ chạy khi người chơi chủ động bấm nút "Nghe truyền thuyết địa điểm").
   * Không bao giờ tự gọi khi mở bản đồ, tính đường hay mô phỏng thời tiết.
   */
  async requestLocationLoreInsight(
    playerId: string,
    location: WorldLocation,
    time: WorldTimeSnapshot,
    env: LocationEnvironmentState
  ): Promise<AIResponseResult> {
    const prompt = [
      'Bạn là người biên niên sử thế giới phép thuật cổ điển (trả lời bằng tiếng Việt tự nhiên 3 câu súc tích, văn phong dark fantasy nhẹ nhàng).',
      `Hãy kể một truyền thuyết hoặc cảm quan không khí phù hợp với địa điểm sau, KHÔNG tự bịa thêm phần thưởng hay thay đổi chỉ số:`,
      `- Địa điểm: ${location.name} (${location.description})`,
      `- Thời điểm hiện tại: ${time.dayPhase}, mùa ${time.season}`,
      `- Thời tiết & ánh sáng: ${env.weather}, ${env.lighting}`,
    ].join('\n');

    return this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId,
        priority: 'normal',
        maxOutputTokens: 260,
        temperature: 0.7,
        skipCache: false,
      },
      { userConfirmedRetry: true }
    );
  }

  /**
   * Mở khóa địa điểm bí mật hoặc khu vực bị niêm phong từ diễn biến cốt truyện (0 lượt gọi AI).
   */
  async unlockLocationByStory(
    actorPlayerId: string,
    character: WizardCharacter,
    locationId: string,
    reason: string,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<{ unlockedNow: boolean; locationName: string }>> {
    if (actorPlayerId !== character.identity.ownerPlayerId) {
      return { ok: false, error: 'Từ chối mở khóa địa điểm: không đúng chủ sở hữu nhân vật.' };
    }
    const loc = getLocationById(locationId);
    if (!loc) {
      return { ok: false, error: `Địa điểm "${locationId}" không tồn tại trong danh mục thế giới.` };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const ensured = await this.loadCharacterWorldState(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      const state =
        ensured.ok && ensured.data
          ? ensured.data
          : this.createInitialExplorationState(character);

      let unlockedNow = false;
      if (!state.knownLocationIds.includes(locationId)) {
        state.knownLocationIds.push(locationId);
      }
      if (!state.unlockedLocationIds.includes(locationId)) {
        state.unlockedLocationIds.push(locationId);
        unlockedNow = true;
      }
      if (loc.isSecret && !state.discoveredSecretIds.includes(locationId)) {
        state.discoveredSecretIds.push(locationId);
        unlockedNow = true;
      }
      if (unlockedNow) {
        state.milestones.push({
          milestoneId: `ms_story_${locationId}_${nowMs}`,
          locationId,
          title: `Mở lối tới ${loc.name}: ${reason}`,
          achievedAt: new Date(nowMs).toISOString(),
        });
        state.updatedAt = new Date(nowMs).toISOString();
        const saveRes = await this.dataManager.saveScopedData(
          actorPlayerId,
          character.identity.ownerPlayerId,
          getCharacterWorldDomainKey(character.identity.characterId),
          state
        );
        if (!saveRes.ok) {
          return { ok: false, error: saveRes.error };
        }
      }

      return { ok: true, data: { unlockedNow, locationName: loc.name } };
    });
  }
}
