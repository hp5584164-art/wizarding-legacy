import type { WorldEngine } from '../engine/worldEngine';
import type { WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import type {
  CharacterExplorationState,
  ComputedRoute,
  LocationEnvironmentState,
  RegionId,
  WorldLocation,
  WorldTimeSnapshot,
} from '../types/worldMap';
import {
  ACADEMY_FLOORS,
  getAcademyFloorLocations,
  getConnectionsForLocation,
  getLocationById,
  getLocationsByRegion,
  getRegionById,
  isTravelableLocation,
  WORLD_LOCATIONS,
  WORLD_REGIONS,
} from '../world/worldCatalog';
import { evaluateLocationAccess, getTravelProgressSnapshot } from '../world/worldRouting';
import {
  getCachedLocationIllustrationSvg,
  renderDetailMapSvg,
  renderLiteLocationListHtml,
  renderWorldOverviewSvg,
} from './worldMapRenderer';

export type MapScope = 'world' | 'academy' | 'town' | 'nature' | 'discovered';

const LOCATION_TYPE_LABELS: Record<WorldLocation['type'], string> = {
  world_region: 'Vùng thế giới',
  area: 'Khu vực',
  building: 'Công trình',
  floor: 'Tầng',
  room: 'Phòng / Nội thất',
  outdoor_location: 'Ngoài trời',
  secret_location: 'Địa điểm bí mật',
};

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class WorldMapView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private activeProgression: CharacterProgression | null = null;
  private exploration: CharacterExplorationState | null = null;
  private worldTime: WorldTimeSnapshot | null = null;
  private currentEnv: LocationEnvironmentState | null = null;
  private selectedEnv: LocationEnvironmentState | null = null;

  private mapScope: MapScope = 'world';
  private academyFloor = 1;
  private selectedLocationId: string | null = null;
  private previewRoute: ComputedRoute | null = null;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private liteMode = false;

  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private aiLoreState: {
    locationId: string;
    loading: boolean;
    text: string;
    error?: string;
  } | null = null;

  private travelTickerId: number | null = null;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.onNavigateToCreator = options.onNavigateToCreator;
  }

  async refreshWorldView(selectCharId?: string): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const listRes = await this.engine.characterManager.listCharacters(playerId, playerId);
    this.characters = listRes.ok && listRes.data ? listRes.data : [];

    if (selectCharId) {
      this.activeCharacterId = selectCharId;
    } else if (
      !this.activeCharacterId ||
      !this.characters.some((c) => c.identity.characterId === this.activeCharacterId)
    ) {
      this.activeCharacterId = this.characters[0]?.identity.characterId ?? null;
    }

    await this.syncStateForActiveCharacter();
    this.render();
  }

  destroy(): void {
    this.stopTravelTicker();
  }

  private getActiveCharacter(): WizardCharacter | null {
    if (!this.activeCharacterId) return null;
    return (
      this.characters.find((c) => c.identity.characterId === this.activeCharacterId) ?? null
    );
  }

  private async syncStateForActiveCharacter(): Promise<void> {
    this.worldTime = await this.engine.worldManager.getWorldTime();
    const char = this.getActiveCharacter();
    if (!char) {
      this.exploration = null;
      this.activeProgression = null;
      this.currentEnv = null;
      this.selectedEnv = null;
      this.stopTravelTicker();
      return;
    }

    const playerId = this.engine.dataManager.getActivePlayerId();
    const progRes = await this.engine.ensureCharacterProgression(char);
    this.activeProgression = progRes.ok && progRes.data ? progRes.data : null;

    const expRes = await this.engine.worldManager.ensureCharacterWorldState(playerId, char);
    if (expRes.ok && expRes.data) {
      this.exploration = expRes.data;
      if (!this.selectedLocationId || !getLocationById(this.selectedLocationId)) {
        this.selectedLocationId = expRes.data.currentLocationId;
      }
      this.currentEnv = await this.engine.worldManager.getLocationEnvironment(
        expRes.data.currentLocationId
      );
      this.selectedEnv = await this.engine.worldManager.getLocationEnvironment(
        this.selectedLocationId
      );

      await this.engine.npcManager.simulateWorldTick({
        playerLocationId: expRes.data.currentLocationId,
      });

      if (expRes.data.activeTravel?.status === 'in_progress') {
        this.startTravelTicker();
      } else {
        this.stopTravelTicker();
      }
    }
  }

  private startTravelTicker(): void {
    if (this.travelTickerId !== null) return;
    this.travelTickerId = window.setInterval(async () => {
      const char = this.getActiveCharacter();
      if (!char || !this.exploration?.activeTravel) {
        this.stopTravelTicker();
        return;
      }
      const playerId = this.engine.dataManager.getActivePlayerId();
      const compRes = await this.engine.worldManager.completeTravelIfArrived(playerId, char);
      if (compRes.ok && compRes.data) {
        this.exploration = compRes.data.state;
        if (compRes.data.arrivedNow) {
          this.stopTravelTicker();
          const arrivedLoc = getLocationById(compRes.data.state.currentLocationId);
          this.selectedLocationId = compRes.data.state.currentLocationId;
          this.previewRoute = null;
          this.statusBanner = {
            tone: 'success',
            text: `Đã đến nơi: ${arrivedLoc?.name || compRes.data.state.currentLocationId}.`,
          };
          await this.syncStateForActiveCharacter();
        } else {
          this.worldTime = await this.engine.worldManager.getWorldTime();
        }
        this.render();
      }
    }, 1000);
  }

  private stopTravelTicker(): void {
    if (this.travelTickerId !== null) {
      window.clearInterval(this.travelTickerId);
      this.travelTickerId = null;
    }
  }

  private getScopeLocations(): WorldLocation[] {
    if (!this.exploration) return [];
    const secrets = this.exploration.discoveredSecretIds;
    if (this.mapScope === 'academy') {
      return getAcademyFloorLocations(this.academyFloor, secrets);
    }
    if (this.mapScope === 'town') {
      return getLocationsByRegion('reg_town', secrets);
    }
    if (this.mapScope === 'nature') {
      return getLocationsByRegion('reg_nature', secrets);
    }
    if (this.mapScope === 'discovered') {
      const vSet = new Set([
        ...this.exploration.visitedLocationIds,
        ...this.exploration.exploredLocationIds,
        ...this.exploration.discoveredSecretIds,
      ]);
      return WORLD_LOCATIONS.filter((l) => isTravelableLocation(l) && vSet.has(l.locationId));
    }
    return WORLD_LOCATIONS.filter(
      (l) => isTravelableLocation(l) && (!l.hiddenOnDefaultMap || secrets.includes(l.locationId))
    );
  }

  private renderSelectedLocationPanel(): string {
    if (!this.exploration || !this.worldTime) return '';
    const char = this.getActiveCharacter();
    if (!char) return '';

    const locId = this.selectedLocationId || this.exploration.currentLocationId;
    const loc = getLocationById(locId);
    if (!loc) return '';

    const region = getRegionById(loc.regionId);
    const isHere = loc.locationId === this.exploration.currentLocationId;
    const isExplored = this.exploration.exploredLocationIds.includes(loc.locationId);
    const env = this.selectedEnv;
    const access = evaluateLocationAccess(loc, this.exploration, this.activeProgression, this.worldTime);
    const connections = getConnectionsForLocation(loc.locationId).filter((e) => {
      const nid = e.fromId === loc.locationId ? e.toId : e.fromId;
      const nLoc = getLocationById(nid);
      if (!nLoc) return false;
      return !nLoc.hiddenOnDefaultMap || this.exploration!.discoveredSecretIds.includes(nid);
    });

    const entities = this.engine.worldManager.multiplayerAdapter.listEntitiesAtLocation(
      loc.locationId
    );
    const illustrationSvg = !this.liteMode && env
      ? getCachedLocationIllustrationSvg(loc, this.worldTime.dayPhase, env.weather)
      : '';

    const activeTravel =
      this.exploration.activeTravel?.status === 'in_progress'
        ? this.exploration.activeTravel
        : null;

    return `
      <aside class="world-detail-panel" aria-label="Chi tiết địa điểm">
        ${illustrationSvg ? `<div class="location-scene-frame">${illustrationSvg}</div>` : ''}
        <div class="location-detail-body">
          <div class="stat-row-head">
            <h3 class="step-heading" style="margin-bottom:0;">${escapeHtml(loc.name)}</h3>
            <span class="field-hint">${LOCATION_TYPE_LABELS[loc.type]}</span>
          </div>
          <p class="field-hint" style="margin:4px 0 8px;">
            ${escapeHtml(region?.name || loc.regionId)}${loc.floorNumber ? ` · Tầng ${loc.floorNumber}` : ''} · Tọa độ (${loc.worldCoordinates.x}, ${loc.worldCoordinates.y})
          </p>
          <p style="font-size:0.9rem; color:var(--text-secondary); margin-bottom:10px;">
            ${escapeHtml(loc.description)}
          </p>

          ${
            env
              ? `
            <div class="profile-section-box" style="margin-bottom:10px;">
              <h4>Môi trường sống hiện tại</h4>
              <p class="field-hint"><strong>Thời tiết:</strong> ${escapeHtml(env.weather)} · <strong>Mật độ:</strong> ${escapeHtml(env.crowdLevel)}</p>
              <p class="field-hint"><strong>Ánh sáng:</strong> ${escapeHtml(env.lighting)}</p>
              <p class="field-hint"><strong>Trạng thái:</strong> ${env.isOpen ? 'Đang mở' : 'Đang đóng'} — ${escapeHtml(env.activityStatus)}</p>
              ${
                env.activeEvents.length > 0
                  ? `<p class="field-hint" style="color:var(--gold-bright);">• ${escapeHtml(env.activeEvents.join(' · '))}</p>`
                  : ''
              }
            </div>
          `
              : ''
          }

          ${
            !access.allowed
              ? `
            <div class="notification-box" data-tone="error" style="margin-bottom:10px;">
              <strong>Hạn chế tiếp cận:</strong> ${escapeHtml(access.reasons.join(' '))}
            </div>
          `
              : ''
          }

          ${
            this.previewRoute && this.previewRoute.destinationId === loc.locationId && !isHere
              ? `
            <div class="preview-block" style="margin-bottom:10px;">
              ${
                this.previewRoute.reachable
                  ? `
                <strong>Tuyến đường hợp lệ:</strong> ${this.previewRoute.steps.length} chặng (${this.previewRoute.totalDistanceMeters}m · dự kiến ~${this.previewRoute.totalEstimatedSeconds} giây).
                <div class="field-hint" style="margin-top:4px;">
                  Lộ trình: ${this.previewRoute.steps
                    .map((s) => escapeHtml(getLocationById(s.toId)?.name || s.toId))
                    .join(' → ')}
                </div>
              `
                  : `<span style="color:var(--err-accent);">${escapeHtml(this.previewRoute.reason || 'Không tìm thấy đường đi.')}</span>`
              }
            </div>
          `
              : ''
          }

          <div class="world-actions-stack">
            ${
              isHere
                ? `
              <button type="button" id="explore-here-btn" class="btn btn-primary btn-sm">
                ${isExplored ? 'Khảo sát lại khu vực hiện tại' : 'Khám phá kỹ địa điểm hiện tại'}
              </button>
            `
                : `
              <div class="world-action-row">
                <button type="button" id="preview-route-btn" class="btn btn-secondary btn-sm"${activeTravel ? ' disabled' : ''}>
                  Tính tuyến đường
                </button>
                <button type="button" id="start-travel-btn" class="btn btn-primary btn-sm"${activeTravel || !access.allowed ? ' disabled' : ''}>
                  Di chuyển tới đây
                </button>
              </div>
            `
            }
            <button type="button" id="ask-world-lore-btn" class="btn btn-ghost btn-sm"${this.aiLoreState?.loading ? ' disabled' : ''}>
              ${this.aiLoreState?.loading ? 'Đang hỏi biên niên sử...' : 'Nghe truyền thuyết địa điểm (AI tùy chọn)'}
            </button>
          </div>

          ${
            this.aiLoreState && this.aiLoreState.locationId === loc.locationId && !this.aiLoreState.loading
              ? `
            <div class="ai-proposal-box" style="margin-top:10px; margin-bottom:0;">
              <div class="ai-proposal-header"><strong>Biên niên sử địa điểm</strong></div>
              ${
                this.aiLoreState.error
                  ? `<p style="color:var(--err-accent);">${escapeHtml(this.aiLoreState.error)}</p>`
                  : `<p style="color:var(--text-primary); font-size:0.88rem;">${escapeHtml(this.aiLoreState.text)}</p>`
              }
            </div>
          `
              : ''
          }

          <div class="profile-section-box" style="margin-top:10px;">
            <h4>Lối đi kết nối (${connections.length})</h4>
            <div class="connected-chips">
              ${connections
                .map((edge) => {
                  const nid = edge.fromId === loc.locationId ? edge.toId : edge.fromId;
                  const nLoc = getLocationById(nid);
                  if (!nLoc) return '';
                  return `<button type="button" class="step-pill" data-loc-id="${escapeHtml(nid)}">${escapeHtml(nLoc.name)} (${edge.distanceMeters}m)</button>`;
                })
                .join('')}
            </div>
          </div>

          <div class="profile-section-box" style="margin-top:10px;">
            <h4>Hoạt động tương lai &amp; Thực thể tại địa điểm</h4>
            <p class="field-hint"><strong>Hoạt động dự kiến:</strong> ${escapeHtml(loc.futureActivities.join(', ') || 'Tham quan tự do')}</p>
            <p class="field-hint" style="margin-top:4px;">
              <strong>Hiện diện (${entities.length}):</strong>
              ${
                entities.length > 0
                  ? entities
                      .map((e) => {
                        const kindLabel =
                          e.kind === 'player'
                            ? 'Người chơi'
                            : e.entityId.startsWith('slot_')
                              ? 'Điểm chờ NPC'
                              : 'NPC sống';
                        return `${e.displayName} [${kindLabel}]`;
                      })
                      .join(' · ')
                  : 'Chưa có thực thể nào'
              }
            </p>
            <p class="field-hint" style="margin-top:4px;">
              ${escapeHtml(this.engine.worldManager.multiplayerAdapter.getClockSourceLabel())}
            </p>
          </div>
        </div>
      </aside>
    `;
  }

  render(): void {
    const activeChar = this.getActiveCharacter();
    const time = this.worldTime;
    const corruptionNotice = this.engine.worldManager.getCorruptionNotice();

    if (!activeChar || !this.exploration || !time) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner" style="text-align:center; padding:28px 16px;">
            <h2 class="panel-heading">Thế Giới Nguyệt Ảnh &amp; Bản Đồ Học Viện</h2>
            <p class="panel-subtitle">
              Bạn cần có ít nhất một nhân vật phù thủy để đặt chân vào thế giới, theo dõi vị trí và khám phá bản đồ.
            </p>
            <button type="button" id="world-go-create-btn" class="btn btn-primary btn-sm" style="max-width:260px;">
              Tạo Nhân Vật Đầu Tiên
            </button>
          </div>
        </section>
      `;
      this.root.querySelector('#world-go-create-btn')?.addEventListener('click', () => {
        this.onNavigateToCreator();
      });
      return;
    }

    const currentLoc = getLocationById(this.exploration.currentLocationId);
    const activeTravel =
      this.exploration.activeTravel?.status === 'in_progress'
        ? this.exploration.activeTravel
        : null;
    const travelSnap = activeTravel ? getTravelProgressSnapshot(activeTravel) : null;

    let mapViewportHtml = '';
    if (this.mapScope === 'discovered') {
      const locs = this.getScopeLocations();
      mapViewportHtml = `
        <div class="profile-section-box">
          <h4>Nhật ký Khám phá của ${escapeHtml(activeChar.identity.fullName)}</h4>
          <p class="field-hint" style="margin-bottom:10px;">
            Đã đến: ${this.exploration.visitedLocationIds.length} · Đã khám phá kỹ: ${this.exploration.exploredLocationIds.length} · Bí mật đã tìm thấy: ${this.exploration.discoveredSecretIds.length}
          </p>
          ${renderLiteLocationListHtml({
            locations: locs,
            exploration: this.exploration,
            selectedLocationId: this.selectedLocationId,
          })}
          <h4 style="margin-top:14px;">Dấu mốc khám phá (${this.exploration.milestones.length})</h4>
          <ul class="history-list">
            ${this.exploration.milestones
              .slice()
              .reverse()
              .map(
                (m) =>
                  `<li><span>${new Date(m.achievedAt).toLocaleString('vi-VN')}</span> — ${escapeHtml(m.title)}</li>`
              )
              .join('')}
          </ul>
        </div>
      `;
    } else if (this.liteMode) {
      mapViewportHtml = renderLiteLocationListHtml({
        locations: this.getScopeLocations(),
        exploration: this.exploration,
        selectedLocationId: this.selectedLocationId,
      });
    } else if (this.mapScope === 'world') {
      mapViewportHtml = renderWorldOverviewSvg({
        exploration: this.exploration,
        selectedLocationId: this.selectedLocationId,
        previewRoute: this.previewRoute,
        zoom: this.zoom,
        panX: this.panX,
        panY: this.panY,
      });
    } else {
      mapViewportHtml = renderDetailMapSvg({
        scope: this.mapScope,
        academyFloor: this.academyFloor,
        exploration: this.exploration,
        selectedLocationId: this.selectedLocationId,
        previewRoute: this.previewRoute,
        zoom: this.zoom,
        panX: this.panX,
        panY: this.panY,
      });
    }

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="world-map-heading">
        <div class="card-inner">
          <div class="world-hud-bar">
            <div>
              <h2 class="panel-heading" id="world-map-heading">Thế Giới Nguyệt Ảnh &amp; Bản Đồ Học Viện</h2>
              <p class="field-hint">
                ${escapeHtml(time.calendarName)} · <strong>${escapeHtml(time.formattedTime)}</strong> (${escapeHtml(time.dayPhase)}) · ${escapeHtml(time.formattedDate)}
              </p>
              <p class="field-hint">
                Vị trí hiện tại: <strong style="color:var(--gold-bright);">${escapeHtml(currentLoc?.name || this.exploration.currentLocationId)}</strong> ·
                Thời tiết: <strong>${escapeHtml(this.currentEnv?.weather || 'Nhiều mây')}</strong>
              </p>
            </div>

            <div class="world-hud-controls">
              <select id="world-char-select" class="creator-select" aria-label="Chọn nhân vật đang điều khiển" style="min-width:170px;">
                ${this.characters
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.identity.characterId)}"${c.identity.characterId === activeChar.identity.characterId ? ' selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                  )
                  .join('')}
              </select>
              <button type="button" id="advance-time-btn" class="btn btn-secondary btn-sm" style="width:auto;" title="Tăng nhanh 3 giờ để kiểm tra chu kỳ ngày/đêm & thời tiết">
                +3 Giờ Thế Giới
              </button>
              <button type="button" id="toggle-lite-mode-btn" class="btn btn-ghost btn-sm" style="width:auto;">
                ${this.liteMode ? 'Bật Bản đồ Đồ họa' : 'Chế độ Nhẹ RAM 2GB'}
              </button>
            </div>
          </div>

          ${
            corruptionNotice
              ? `<div class="notification-box" data-tone="info" style="margin-bottom:10px;">${escapeHtml(corruptionNotice)}</div>`
              : ''
          }

          ${
            this.statusBanner
              ? `<div class="notification-box" data-tone="${this.statusBanner.tone}" style="margin-bottom:10px;">${escapeHtml(this.statusBanner.text)}</div>`
              : ''
          }

          ${
            activeTravel && travelSnap
              ? `
            <div class="ai-proposal-box" style="margin-bottom:12px;">
              <div class="ai-proposal-header">
                <strong>Đang di chuyển tới: ${escapeHtml(getLocationById(activeTravel.destinationId)?.name || activeTravel.destinationId)}</strong>
                <span class="field-hint">Còn ${travelSnap.remainingSeconds}s (${travelSnap.progressPct}%)</span>
              </div>
              <div class="stat-bar-track" style="margin:6px 0;">
                <div class="stat-bar-fill is-gold" style="width:${travelSnap.progressPct}%"></div>
              </div>
              <div class="stat-row-head">
                <span class="field-hint">${escapeHtml(travelSnap.currentStepLabel)}</span>
                <button type="button" id="cancel-travel-btn" class="btn btn-danger btn-sm" style="width:auto;">
                  Hủy di chuyển
                </button>
              </div>
            </div>
          `
              : ''
          }

          <div class="world-scope-bar">
            <div class="tab-bar" role="tablist" aria-label="Chuyển đổi lớp bản đồ">
              <button type="button" class="tab-btn" role="tab" data-map-scope="world" aria-selected="${this.mapScope === 'world' ? 'true' : 'false'}">
                Bản đồ Thế giới
              </button>
              <button type="button" class="tab-btn" role="tab" data-map-scope="academy" aria-selected="${this.mapScope === 'academy' ? 'true' : 'false'}">
                Học viện (Theo tầng)
              </button>
              <button type="button" class="tab-btn" role="tab" data-map-scope="town" aria-selected="${this.mapScope === 'town' ? 'true' : 'false'}">
                Thị trấn Đèn Hổ Phách
              </button>
              <button type="button" class="tab-btn" role="tab" data-map-scope="nature" aria-selected="${this.mapScope === 'nature' ? 'true' : 'false'}">
                Thiên nhiên &amp; Hồ Lớn
              </button>
              <button type="button" class="tab-btn" role="tab" data-map-scope="discovered" aria-selected="${this.mapScope === 'discovered' ? 'true' : 'false'}">
                Khám phá (${this.exploration.exploredLocationIds.length})
              </button>
            </div>
          </div>

          ${
            this.mapScope === 'academy'
              ? `
            <div class="branch-filter-bar" style="margin-top:8px;" role="group" aria-label="Chọn tầng học viện">
              ${ACADEMY_FLOORS.map(
                (f) => `
                <button type="button" class="step-pill${this.academyFloor === f.floorNumber ? ' is-active' : ''}" data-floor-select="${f.floorNumber}">
                  Tầng ${f.floorNumber}
                </button>
              `
              ).join('')}
            </div>
          `
              : ''
          }

          <div class="world-workspace-grid">
            <div class="world-canvas-column">
              ${
                this.mapScope !== 'discovered' && !this.liteMode
                  ? `
                <div class="map-toolbar">
                  <div class="map-zoom-controls">
                    <button type="button" id="map-zoom-in" class="btn btn-secondary btn-sm" style="width:auto; min-width:44px;" aria-label="Phóng to">+</button>
                    <button type="button" id="map-zoom-out" class="btn btn-secondary btn-sm" style="width:auto; min-width:44px;" aria-label="Thu nhỏ">-</button>
                    <button type="button" id="map-reset-view" class="btn btn-ghost btn-sm" style="width:auto;">Đặt lại góc nhìn (${Math.round(this.zoom * 100)}%)</button>
                  </div>
                  <span class="field-hint">Kéo trên bản đồ để di chuyển · Chạm điểm để xem &amp; đi tới</span>
                </div>
                <div id="map-canvas-box" class="map-canvas-box">
                  ${mapViewportHtml}
                </div>
                <div class="map-legend-row">
                  <span><i class="legend-dot" style="background:#f2d485;"></i> Đang đứng</span>
                  <span><i class="legend-dot" style="background:#5bb98c;"></i> Đã khám phá</span>
                  <span><i class="legend-dot" style="background:#d9a44a;"></i> Đã từng đến</span>
                  <span><i class="legend-dot" style="background:#52463d;"></i> Đang khóa</span>
                  <span><i class="legend-dot" style="background:#b78ce2;"></i> Bí mật đã tìm</span>
                </div>
              `
                  : mapViewportHtml
              }
            </div>

            ${this.renderSelectedLocationPanel()}
          </div>
        </div>
      </section>
    `;

    this.attachEvents();
  }

  private attachEvents(): void {
    this.root.querySelector('#world-char-select')?.addEventListener('change', async (e) => {
      const id = (e.target as HTMLSelectElement).value;
      this.selectedLocationId = null;
      this.previewRoute = null;
      await this.refreshWorldView(id);
    });

    this.root.querySelector('#advance-time-btn')?.addEventListener('click', async () => {
      this.worldTime = await this.engine.worldManager.advanceWorldTimeMinutes(180);
      await this.syncStateForActiveCharacter();
      this.render();
    });

    this.root.querySelector('#toggle-lite-mode-btn')?.addEventListener('click', () => {
      this.liteMode = !this.liteMode;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-map-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scope = btn.getAttribute('data-map-scope') as MapScope | null;
        if (scope) {
          this.mapScope = scope;
          this.zoom = 1;
          this.panX = 0;
          this.panY = 0;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-floor-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fl = Number(btn.getAttribute('data-floor-select'));
        if (fl >= 1 && fl <= 3) {
          this.academyFloor = fl;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-jump-floor]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const fl = Number(el.getAttribute('data-jump-floor'));
        if (fl >= 1 && fl <= 3) {
          this.academyFloor = fl;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-region-jump]').forEach((el) => {
      el.addEventListener('dblclick', () => {
        const rid = el.getAttribute('data-region-jump') as RegionId | null;
        if (rid === 'reg_academy') this.mapScope = 'academy';
        else if (rid === 'reg_town') this.mapScope = 'town';
        else if (rid === 'reg_nature') this.mapScope = 'nature';
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-loc-id]').forEach((el) => {
      el.addEventListener('click', async () => {
        const locId = el.getAttribute('data-loc-id');
        if (!locId) return;
        this.selectedLocationId = locId;
        const loc = getLocationById(locId);
        if (loc?.floorNumber && this.mapScope === 'academy') {
          this.academyFloor = loc.floorNumber;
        }
        this.selectedEnv = await this.engine.worldManager.getLocationEnvironment(locId);
        this.previewRoute = null;
        this.render();
      });
    });

    this.root.querySelector('#map-zoom-in')?.addEventListener('click', () => {
      this.zoom = Math.min(2.0, Number((this.zoom + 0.2).toFixed(2)));
      this.render();
    });
    this.root.querySelector('#map-zoom-out')?.addEventListener('click', () => {
      this.zoom = Math.max(0.75, Number((this.zoom - 0.2).toFixed(2)));
      this.render();
    });
    this.root.querySelector('#map-reset-view')?.addEventListener('click', () => {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.render();
    });

    // Kéo bản đồ (Pan bằng chuột hoặc cảm ứng)
    const canvasBox = this.root.querySelector('#map-canvas-box') as HTMLElement | null;
    if (canvasBox) {
      canvasBox.addEventListener('pointerdown', (e) => {
        if ((e.target as HTMLElement).closest('[data-loc-id],[data-jump-floor]')) {
          return;
        }
        this.isDragging = true;
        this.dragStartX = e.clientX - this.panX;
        this.dragStartY = e.clientY - this.panY;
        canvasBox.setPointerCapture(e.pointerId);
      });
      canvasBox.addEventListener('pointermove', (e) => {
        if (!this.isDragging) return;
        this.panX = Math.max(-240, Math.min(240, e.clientX - this.dragStartX));
        this.panY = Math.max(-180, Math.min(180, e.clientY - this.dragStartY));
        const g = canvasBox.querySelector('#map-viewport-transform');
        if (g) {
          const cx = this.mapScope === 'world' ? 500 : 400;
          const cy = this.mapScope === 'world' ? 300 : 260;
          g.setAttribute(
            'transform',
            `translate(${cx + this.panX} ${cy + this.panY}) scale(${this.zoom}) translate(${-cx} ${-cy})`
          );
        }
      });
      const endDrag = () => {
        this.isDragging = false;
      };
      canvasBox.addEventListener('pointerup', endDrag);
      canvasBox.addEventListener('pointercancel', endDrag);
    }

    this.root.querySelector('#preview-route-btn')?.addEventListener('click', async () => {
      const char = this.getActiveCharacter();
      if (!char || !this.selectedLocationId) return;
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.worldManager.previewRoute(
        playerId,
        char,
        this.activeProgression,
        this.selectedLocationId
      );
      if (res.ok && res.data) {
        this.previewRoute = res.data;
      } else {
        this.statusBanner = {
          tone: 'error',
          text: res.error || 'Không thể tính toán tuyến đường.',
        };
      }
      this.render();
    });

    this.root.querySelector('#start-travel-btn')?.addEventListener('click', async () => {
      const char = this.getActiveCharacter();
      if (!char || !this.selectedLocationId) return;
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.worldManager.startTravel(
        playerId,
        char,
        this.activeProgression,
        this.selectedLocationId
      );
      if (res.ok && res.data) {
        this.exploration = res.data;
        this.statusBanner = {
          tone: 'info',
          text: 'Đã khởi hành theo tuyến đường đã chọn. Bạn có thể hủy nếu muốn đổi hướng.',
        };
        this.startTravelTicker();
      } else {
        this.statusBanner = {
          tone: 'error',
          text: res.error || 'Không thể bắt đầu di chuyển.',
        };
      }
      this.render();
    });

    this.root.querySelector('#cancel-travel-btn')?.addEventListener('click', async () => {
      const char = this.getActiveCharacter();
      if (!char) return;
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.worldManager.cancelActiveTravel(playerId, char);
      if (res.ok && res.data) {
        this.exploration = res.data;
        this.stopTravelTicker();
        this.statusBanner = {
          tone: 'info',
          text: 'Đã hủy hành trình di chuyển.',
        };
        this.render();
      }
    });

    this.root.querySelector('#explore-here-btn')?.addEventListener('click', async () => {
      const char = this.getActiveCharacter();
      if (!char) return;
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.worldManager.exploreCurrentLocation(
        playerId,
        char,
        this.activeProgression
      );
      if (res.ok && res.data) {
        this.exploration = res.data.state;
        const secrets = res.data.newlyDiscoveredSecrets;
        this.statusBanner =
          secrets.length > 0
            ? {
                tone: 'success',
                text: `Khám phá thành công! Bạn đã phát hiện lối đi bí mật: ${secrets.map((s) => s.name).join(', ')}.`,
              }
            : {
                tone: 'success',
                text: 'Đã ghi nhận khám phá chi tiết khu vực này vào nhật ký nhân vật.',
              };
        this.render();
      }
    });

    this.root.querySelector('#ask-world-lore-btn')?.addEventListener('click', async () => {
      if (!this.exploration || !this.worldTime) return;
      const locId = this.selectedLocationId || this.exploration.currentLocationId;
      const loc = getLocationById(locId);
      if (!loc) return;
      const env =
        this.selectedEnv || (await this.engine.worldManager.getLocationEnvironment(loc.locationId));
      if (!env) return;

      this.aiLoreState = { locationId: loc.locationId, loading: true, text: '' };
      this.render();

      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.worldManager.requestLocationLoreInsight(
        playerId,
        loc,
        this.worldTime,
        env
      );
      this.aiLoreState = res.ok
        ? { locationId: loc.locationId, loading: false, text: res.text }
        : {
            locationId: loc.locationId,
            loading: false,
            text: '',
            error: res.error?.userMessage || 'Không thể lấy truyền thuyết lúc này.',
          };
      this.render();
    });
  }
}
