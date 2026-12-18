import type {
  CharacterExplorationState,
  ComputedRoute,
  DayPhase,
  LocationConnection,
  RegionId,
  WeatherType,
  WorldLocation,
} from '../types/worldMap';
import {
  ACADEMY_FLOORS,
  getAcademyFloorLocations,
  getLocationsByRegion,
  isTravelableLocation,
  WORLD_EDGES,
  WORLD_LOCATIONS,
  WORLD_REGIONS,
} from '../world/worldCatalog';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Bộ đệm ảnh minh họa SVG nhẹ giới hạn dung lượng (tối đa 24 mục cho thiết bị RAM 2GB).
 */
const sceneIllustrationCache = new Map<string, string>();
const MAX_SCENE_CACHE = 24;

export function getCachedLocationIllustrationSvg(
  location: WorldLocation,
  dayPhase: DayPhase,
  weather: WeatherType
): string {
  const key = `${location.visualPreset}:${dayPhase}:${weather}`;
  const cached = sceneIllustrationCache.get(key);
  if (cached) {
    return cached;
  }

  const isNight = dayPhase === 'Ban đêm' || dayPhase === 'Hoàng hôn';
  const skyTop =
    dayPhase === 'Ban đêm'
      ? '#0b0e18'
      : dayPhase === 'Hoàng hôn'
        ? '#3b1f2b'
        : dayPhase === 'Bình minh'
          ? '#2e2a42'
          : '#1e2c3a';
  const skyBottom =
    dayPhase === 'Ban đêm'
      ? '#171c2d'
      : dayPhase === 'Hoàng hôn'
        ? '#693c33'
        : '#33495c';

  let weatherLayer = '';
  if (weather === 'Mưa' || weather === 'Mưa lớn') {
    weatherLayer =
      '<g stroke="#92b4d4" stroke-opacity="0.45" stroke-width="1.2"><line x1="30" y1="10" x2="20" y2="45"/><line x1="90" y1="18" x2="80" y2="52"/><line x1="160" y1="8" x2="150" y2="44"/><line x1="230" y1="20" x2="220" y2="56"/><line x1="280" y1="12" x2="270" y2="48"/></g>';
  } else if (weather === 'Tuyết') {
    weatherLayer =
      '<g fill="#e9f2f8" fill-opacity="0.72"><circle cx="45" cy="24" r="2"/><circle cx="115" cy="40" r="1.8"/><circle cx="190" cy="20" r="2.2"/><circle cx="255" cy="44" r="1.8"/><circle cx="290" cy="28" r="2"/></g>';
  } else if (weather === 'Mưa sao ma thuật') {
    weatherLayer =
      '<g fill="#f2d485" fill-opacity="0.85"><circle cx="55" cy="22" r="2.2"/><circle cx="135" cy="18" r="2.5"/><circle cx="215" cy="26" r="2"/><circle cx="275" cy="16" r="2.6"/></g>';
  } else if (weather === 'Sương mù') {
    weatherLayer =
      '<rect x="0" y="72" width="320" height="40" fill="rgba(200,210,220,0.16)"/>';
  }

  let motif = '';
  switch (location.visualPreset) {
    case 'tower':
    case 'academy_hall':
    case 'dormitory':
      motif = `
        <path d="M55 112 L55 58 L75 34 L95 58 L95 112 Z" fill="#1b1614" stroke="#9d7a3c" stroke-width="1.2"/>
        <path d="M120 112 L120 42 L160 18 L200 42 L200 112 Z" fill="#171210" stroke="#dfb858" stroke-width="1.4"/>
        <path d="M225 112 L225 56 L245 32 L265 56 L265 112 Z" fill="#1b1614" stroke="#9d7a3c" stroke-width="1.2"/>
        <rect x="148" y="54" width="24" height="32" rx="12" fill="${isNight ? '#f2d485' : '#85a6bd'}" fill-opacity="0.7"/>
      `;
      break;
    case 'library':
    case 'classroom':
      motif = `
        <rect x="30" y="25" width="55" height="87" fill="#231912" stroke="#856334"/>
        <rect x="105" y="18" width="110" height="94" fill="#1c140e" stroke="#dfb858"/>
        <rect x="235" y="25" width="55" height="87" fill="#231912" stroke="#856334"/>
        <circle cx="160" cy="48" r="10" fill="#f2d485" fill-opacity="0.75"/>
      `;
      break;
    case 'forest':
    case 'greenhouse':
      motif = `
        <path d="M25 112 L60 44 L95 112 Z" fill="#192e27" stroke="#538571"/>
        <path d="M90 112 L145 30 L200 112 Z" fill="#1f3830" stroke="#76b5a5"/>
        <path d="M190 112 L245 48 L295 112 Z" fill="#192e27" stroke="#538571"/>
      `;
      break;
    case 'lake':
      motif = `
        <path d="M0 78 Q80 70 160 78 T320 78 L320 118 L0 118 Z" fill="#122836" stroke="#6aa5bd" stroke-width="1.2"/>
        <ellipse cx="160" cy="96" rx="60" ry="7" fill="rgba(242,212,133,0.22)"/>
      `;
      break;
    case 'locked_vault':
    case 'secret_chamber':
      motif = `
        <circle cx="160" cy="64" r="34" fill="#17121c" stroke="#b78ce2" stroke-width="1.6"/>
        <polygon points="160,36 184,78 136,78" fill="none" stroke="#dfb858" stroke-width="1.3"/>
      `;
      break;
    default:
      motif = `
        <rect x="42" y="54" width="66" height="58" fill="#211915" stroke="#b58428"/>
        <polygon points="36,54 75,30 114,54" fill="#32231a" stroke="#dfb858"/>
        <rect x="195" y="48" width="76" height="64" fill="#211915" stroke="#b58428"/>
        <polygon points="188,48 233,24 278,48" fill="#32231a" stroke="#dfb858"/>
        <circle cx="75" cy="78" r="6" fill="#f2d485"/>
        <circle cx="233" cy="74" r="6" fill="#f2d485"/>
      `;
      break;
  }

  const svg = `
    <svg viewBox="0 0 320 118" class="location-scene-svg" role="img" aria-label="${escapeHtml(location.name)}">
      <defs>
        <linearGradient id="sky_${escapeHtml(location.visualPreset)}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${skyTop}"/>
          <stop offset="100%" stop-color="${skyBottom}"/>
        </linearGradient>
      </defs>
      <rect width="320" height="118" fill="url(#sky_${escapeHtml(location.visualPreset)})"/>
      <circle cx="268" cy="26" r="11" fill="${isNight ? '#f2e6c9' : '#f2c16b'}" fill-opacity="0.85"/>
      ${motif}
      ${weatherLayer}
    </svg>
  `;

  if (sceneIllustrationCache.size >= MAX_SCENE_CACHE) {
    const oldestKey = sceneIllustrationCache.keys().next().value;
    if (oldestKey) sceneIllustrationCache.delete(oldestKey);
  }
  sceneIllustrationCache.set(key, svg);
  return svg;
}

function getActiveRouteEdgeSet(route: ComputedRoute | null): Set<string> {
  if (!route || !route.reachable) return new Set();
  return new Set(route.steps.map((s) => s.edgeId));
}

export function renderWorldOverviewSvg(params: {
  exploration: CharacterExplorationState;
  selectedLocationId: string | null;
  previewRoute: ComputedRoute | null;
  zoom: number;
  panX: number;
  panY: number;
}): string {
  const { exploration, selectedLocationId, previewRoute, zoom, panX, panY } = params;
  const discovered = new Set(exploration.discoveredSecretIds);
  const visited = new Set(exploration.visitedLocationIds);
  const explored = new Set(exploration.exploredLocationIds);
  const unlocked = new Set(exploration.unlockedLocationIds);
  const routeEdges = getActiveRouteEdgeSet(previewRoute);

  const visibleLocations = WORLD_LOCATIONS.filter((loc) => {
    if (!isTravelableLocation(loc)) return false;
    if (loc.hiddenOnDefaultMap && !discovered.has(loc.locationId)) return false;
    return true;
  });
  const visibleSet = new Set(visibleLocations.map((l) => l.locationId));

  const regionsSvg = WORLD_REGIONS.filter(
    (r) => r.regionId !== 'reg_secrets' || exploration.discoveredSecretIds.length > 0
  )
    .map((r) => {
      const b = r.worldMapBounds;
      return `
        <g class="map-region-group" data-region-jump="${r.regionId}">
          <rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="18"
            fill="rgba(22, 18, 15, 0.72)" stroke="${r.accentColor}" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="6 4"/>
          <text x="${b.x + 14}" y="${b.y + 22}" fill="${r.accentColor}" font-size="13" font-weight="700">
            ${escapeHtml(r.name)}
          </text>
        </g>
      `;
    })
    .join('');

  const edgesSvg = WORLD_EDGES.filter(
    (e) => visibleSet.has(e.fromId) && visibleSet.has(e.toId)
  )
    .map((edge) => {
      const from = WORLD_LOCATIONS.find((l) => l.locationId === edge.fromId);
      const to = WORLD_LOCATIONS.find((l) => l.locationId === edge.toId);
      if (!from || !to) return '';
      const isRoute = routeEdges.has(edge.edgeId);
      const isSecret = edge.kind === 'secret_passage';
      return `
        <line
          x1="${from.worldCoordinates.x}" y1="${from.worldCoordinates.y}"
          x2="${to.worldCoordinates.x}" y2="${to.worldCoordinates.y}"
          stroke="${isRoute ? '#f5d77f' : isSecret ? '#b78ce2' : '#7a6342'}"
          stroke-width="${isRoute ? 3.2 : 1.3}"
          stroke-opacity="${isRoute ? 1 : 0.65}"
          ${isSecret ? 'stroke-dasharray="4 3"' : ''}
        />
      `;
    })
    .join('');

  const nodesSvg = visibleLocations
    .map((loc) => {
      const isCurrent = loc.locationId === exploration.currentLocationId;
      const isSelected = loc.locationId === selectedLocationId;
      const isLocked =
        !loc.unlockedByDefault && !unlocked.has(loc.locationId);
      const isExplored = explored.has(loc.locationId);
      const isVisited = visited.has(loc.locationId);

      const fill = isCurrent
        ? '#f2d485'
        : loc.isSecret
          ? '#b78ce2'
          : isLocked
            ? '#52463d'
            : isExplored
              ? '#5bb98c'
              : isVisited
                ? '#d9a44a'
                : '#8b7355';

      const r = isCurrent ? 9.5 : isSelected ? 8.5 : 6.2;

      return `
        <g class="map-node-trigger" data-loc-id="${escapeHtml(loc.locationId)}" style="cursor:pointer;">
          ${isCurrent ? `<circle cx="${loc.worldCoordinates.x}" cy="${loc.worldCoordinates.y}" r="15" fill="rgba(242,212,133,0.22)" stroke="#f2d485" stroke-width="1.2"/>` : ''}
          ${isSelected ? `<circle cx="${loc.worldCoordinates.x}" cy="${loc.worldCoordinates.y}" r="12.5" fill="none" stroke="#8ad3e6" stroke-width="1.8"/>` : ''}
          <circle cx="${loc.worldCoordinates.x}" cy="${loc.worldCoordinates.y}" r="${r}" fill="${fill}" stroke="#120e0b" stroke-width="1.6"/>
          <text
            x="${loc.worldCoordinates.x}"
            y="${loc.worldCoordinates.y + 18}"
            text-anchor="middle"
            fill="${isSelected || isCurrent ? '#f8eed2' : '#cfc2aa'}"
            font-size="9.5"
            font-weight="${isCurrent || isSelected ? '700' : '500'}"
          >
            ${escapeHtml(loc.name.length > 22 ? `${loc.name.slice(0, 20)}…` : loc.name)}
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 1000 600" class="world-map-svg" role="img" aria-label="Bản đồ tổng thể Thế giới Nguyệt Ảnh">
      <rect width="1000" height="600" fill="#0d0b09"/>
      <g id="map-viewport-transform" transform="translate(${500 + panX} ${300 + panY}) scale(${zoom}) translate(-500 -300)">
        <!-- Lưới tọa độ cổ -->
        <g stroke="rgba(168, 138, 92, 0.08)" stroke-width="1">
          <line x1="200" y1="0" x2="200" y2="600"/><line x1="400" y1="0" x2="400" y2="600"/>
          <line x1="600" y1="0" x2="600" y2="600"/><line x1="800" y1="0" x2="800" y2="600"/>
          <line x1="0" y1="150" x2="1000" y2="150"/><line x1="0" y1="300" x2="1000" y2="300"/>
          <line x1="0" y1="450" x2="1000" y2="450"/>
        </g>
        <!-- Địa hình Hồ Gương Đen -->
        <ellipse cx="760" cy="348" rx="68" ry="42" fill="rgba(29, 68, 86, 0.45)" stroke="rgba(106,165,189,0.4)" stroke-width="1.2"/>
        ${regionsSvg}
        ${edgesSvg}
        ${nodesSvg}
      </g>
      <!-- La bàn góc -->
      <g transform="translate(948, 52)">
        <circle cx="0" cy="0" r="24" fill="rgba(18,14,11,0.85)" stroke="#8c6d39" stroke-width="1.2"/>
        <polygon points="0,-18 5,0 0,18 -5,0" fill="#dfb858" fill-opacity="0.85"/>
        <text x="0" y="-27" text-anchor="middle" fill="#dfb858" font-size="10" font-weight="700">B</text>
      </g>
    </svg>
  `;
}

export function renderDetailMapSvg(params: {
  scope: 'academy' | 'town' | 'nature';
  academyFloor: number;
  exploration: CharacterExplorationState;
  selectedLocationId: string | null;
  previewRoute: ComputedRoute | null;
  zoom: number;
  panX: number;
  panY: number;
}): string {
  const { scope, academyFloor, exploration, selectedLocationId, previewRoute, zoom, panX, panY } =
    params;
  const discovered = new Set(exploration.discoveredSecretIds);
  const visited = new Set(exploration.visitedLocationIds);
  const unlocked = new Set(exploration.unlockedLocationIds);
  const routeEdges = getActiveRouteEdgeSet(previewRoute);

  let locations: WorldLocation[] = [];
  let titleText = '';
  let bgAccent = '#dfb858';

  if (scope === 'academy') {
    locations = getAcademyFloorLocations(academyFloor, exploration.discoveredSecretIds);
    const floorInfo = ACADEMY_FLOORS.find((f) => f.floorNumber === academyFloor);
    titleText = floorInfo?.label || `Tầng ${academyFloor}`;
    bgAccent = '#dfb858';
  } else if (scope === 'town') {
    locations = getLocationsByRegion('reg_town', exploration.discoveredSecretIds);
    titleText = 'Thị Trấn Phố Đèn Hổ Phách — Sơ đồ chi tiết';
    bgAccent = '#e59f5b';
  } else {
    locations = getLocationsByRegion('reg_nature', exploration.discoveredSecretIds);
    titleText = 'Đại Ngàn Sương Mù & Hồ Gương Đen — Sơ đồ chi tiết';
    bgAccent = '#76b5a5';
  }

  const locSet = new Set(locations.map((l) => l.locationId));

  // Liên kết nội khu hoặc đánh dấu cầu thang nối tầng khác
  const edgesSvg = WORLD_EDGES.filter((e) => locSet.has(e.fromId) && locSet.has(e.toId))
    .map((edge) => {
      const a = locations.find((l) => l.locationId === edge.fromId)!;
      const b = locations.find((l) => l.locationId === edge.toId)!;
      const isRoute = routeEdges.has(edge.edgeId);
      return `
        <line
          x1="${a.detailCoordinates.x}" y1="${a.detailCoordinates.y}"
          x2="${b.detailCoordinates.x}" y2="${b.detailCoordinates.y}"
          stroke="${isRoute ? '#f5d77f' : edge.kind === 'secret_passage' ? '#b78ce2' : '#7a6342'}"
          stroke-width="${isRoute ? 3.5 : 1.8}"
          ${edge.kind === 'secret_passage' ? 'stroke-dasharray="5 3"' : ''}
        />
      `;
    })
    .join('');

  // Hiển thị cầu thang nối sang tầng khác nếu đang ở bản đồ tầng học viện
  const stairBadgesSvg =
    scope === 'academy'
      ? WORLD_EDGES.filter(
          (e) =>
            e.kind === 'stairs' &&
            ((locSet.has(e.fromId) && !locSet.has(e.toId)) ||
              (locSet.has(e.toId) && !locSet.has(e.fromId)))
        )
          .map((e) => {
            const hereId = locSet.has(e.fromId) ? e.fromId : e.toId;
            const otherId = locSet.has(e.fromId) ? e.toId : e.fromId;
            const here = locations.find((l) => l.locationId === hereId);
            const other = WORLD_LOCATIONS.find((l) => l.locationId === otherId);
            if (!here || !other) return '';
            return `
              <g class="stair-jump" data-jump-floor="${other.floorNumber ?? 1}" style="cursor:pointer;">
                <rect x="${here.detailCoordinates.x + 36}" y="${here.detailCoordinates.y - 34}" width="66" height="18" rx="4" fill="#292016" stroke="#dfb858" stroke-width="1"/>
                <text x="${here.detailCoordinates.x + 69}" y="${here.detailCoordinates.y - 21}" text-anchor="middle" fill="#f2d485" font-size="9">
                  ↕ Tầng ${other.floorNumber}
                </text>
              </g>
            `;
          })
          .join('')
      : '';

  const roomsSvg = locations
    .map((loc) => {
      const isCurrent = loc.locationId === exploration.currentLocationId;
      const isSelected = loc.locationId === selectedLocationId;
      const isLocked = !loc.unlockedByDefault && !unlocked.has(loc.locationId);
      const isVisited = visited.has(loc.locationId);
      const isDiscoveredSecret = loc.isSecret && discovered.has(loc.locationId);

      const boxW = 132;
      const boxH = 52;
      const bx = loc.detailCoordinates.x - boxW / 2;
      const by = loc.detailCoordinates.y - boxH / 2;

      const border = isCurrent
        ? '#f5d77f'
        : isSelected
          ? '#8ad3e6'
          : isDiscoveredSecret
            ? '#b78ce2'
            : isLocked
              ? '#69574d'
              : '#9d7a3c';

      const bg = isCurrent ? '#2e2415' : isLocked ? '#171311' : '#1b1612';

      return `
        <g class="map-node-trigger" data-loc-id="${escapeHtml(loc.locationId)}" style="cursor:pointer;">
          <rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="8"
            fill="${bg}" stroke="${border}" stroke-width="${isCurrent || isSelected ? 2.4 : 1.2}"
            ${isLocked ? 'stroke-dasharray="4 3"' : ''}/>
          <text x="${loc.detailCoordinates.x}" y="${loc.detailCoordinates.y - 4}" text-anchor="middle" fill="#f2e6c9" font-size="10.5" font-weight="700">
            ${escapeHtml(loc.name.length > 20 ? `${loc.name.slice(0, 18)}…` : loc.name)}
          </text>
          <text x="${loc.detailCoordinates.x}" y="${loc.detailCoordinates.y + 13}" text-anchor="middle" fill="${isCurrent ? '#f2d485' : isLocked ? '#d48b6a' : '#a89a82'}" font-size="9">
            ${isCurrent ? '★ Đang đứng ở đây' : isLocked ? 'Đang khóa' : isVisited ? 'Đã từng đến' : 'Chưa ghé thăm'}
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 800 520" class="world-map-svg" role="img" aria-label="${escapeHtml(titleText)}">
      <rect width="800" height="520" fill="#100d0a"/>
      <g id="map-viewport-transform" transform="translate(${400 + panX} ${260 + panY}) scale(${zoom}) translate(-400 -260)">
        <rect x="18" y="16" width="764" height="488" rx="14" fill="rgba(24,19,15,0.65)" stroke="${bgAccent}" stroke-opacity="0.35" stroke-width="1.2"/>
        <text x="34" y="42" fill="${bgAccent}" font-size="13" font-weight="700">${escapeHtml(titleText)}</text>
        ${edgesSvg}
        ${roomsSvg}
        ${stairBadgesSvg}
      </g>
    </svg>
  `;
}

export function renderLiteLocationListHtml(params: {
  locations: WorldLocation[];
  exploration: CharacterExplorationState;
  selectedLocationId: string | null;
}): string {
  const { locations, exploration, selectedLocationId } = params;
  const unlocked = new Set(exploration.unlockedLocationIds);
  const visited = new Set(exploration.visitedLocationIds);
  const explored = new Set(exploration.exploredLocationIds);

  return `
    <div class="lite-map-list">
      ${locations
        .map((loc) => {
          const isCurrent = loc.locationId === exploration.currentLocationId;
          const isSelected = loc.locationId === selectedLocationId;
          const isLocked = !loc.unlockedByDefault && !unlocked.has(loc.locationId);
          const status = isCurrent
            ? 'Đang đứng tại đây'
            : isLocked
              ? 'Đang khóa'
              : explored.has(loc.locationId)
                ? 'Đã khám phá kỹ'
                : visited.has(loc.locationId)
                  ? 'Đã đến'
                  : 'Đã biết';

          return `
            <button type="button" class="lite-loc-btn${isSelected ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}" data-loc-id="${escapeHtml(loc.locationId)}">
              <div>
                <strong>${escapeHtml(loc.name)}</strong>
                <div class="field-hint">${escapeHtml(loc.floorNumber ? `Tầng ${loc.floorNumber} · ` : '')}${escapeHtml(status)}</div>
              </div>
              <span class="field-hint">Tọa độ (${loc.worldCoordinates.x}, ${loc.worldCoordinates.y})</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}
