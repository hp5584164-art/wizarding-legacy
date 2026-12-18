import {
  HOUSE_LABELS_VI,
  type AssetRecord,
  type ChroniclesSeason,
  type ChroniclesWeather,
  type ChroniclesWorldClock,
  type HogwartsHouseId,
  type PortraitExpression,
} from '../types/chronicles1991';
import type { CharacterAppearance } from '../types/character';
import { CANON_1991_NPCS } from './canon1991Catalog';
import { renderWizardPortraitSvg } from './characterPortraitHelper';

/**
 * AssetManager — Quản lý tập trung ảnh nền bối cảnh, chân dung biểu cảm 9 trạng thái,
 * cache bộ nhớ nhẹ cho thiết bị RAM 2GB và đảm bảo không bao giờ vỡ ảnh (Zero-Broken-Image).
 */
const SCENE_BACKGROUNDS: Record<
  string,
  { url: string; title: string; gradient: string }
> = {
  loc_ext_london_home: {
    url: '/src/assets/images/hogwarts_1991_kings_cross_1797508204288.jpg',
    title: 'Luân Đôn · Thư Cú Đêm 1991',
    gradient: 'linear-gradient(135deg, #1b1714 0%, #2c2219 50%, #0e0b09 100%)',
  },
  loc_ext_diagon_alley: {
    url: '/src/assets/images/hogwarts_1991_library_1797508205029.jpg',
    title: 'Hẻm Xéo · Khu Phố Phép Thuật',
    gradient: 'linear-gradient(135deg, #271b12 0%, #3d2b1a 55%, #120d0a 100%)',
  },
  loc_ext_kings_cross: {
    url: '/src/assets/images/hogwarts_1991_kings_cross_1797508204288.jpg',
    title: 'Sân Ga 9¾ · Ga King’s Cross',
    gradient: 'linear-gradient(135deg, #2a1816 0%, #1d1a1f 55%, #100d0c 100%)',
  },
  loc_ext_hogwarts_express: {
    url: '/src/assets/images/hogwarts_1991_express_1797507936888.jpg',
    title: 'Chuyến Tàu Tốc Hành Hogwarts',
    gradient: 'linear-gradient(135deg, #321614 0%, #1e1916 55%, #0e0b0a 100%)',
  },
  loc_acad_great_hall: {
    url: '/src/assets/images/hogwarts_1991_great_hall_1797507940093.jpg',
    title: 'Đại Sảnh Đường Hogwarts 1991',
    gradient: 'linear-gradient(135deg, #261f16 0%, #1a1926 55%, #0c0a09 100%)',
  },
  SORTING_CEREMONY: {
    url: '/src/assets/images/hogwarts_1991_sorting_hat_1797507942561.jpg',
    title: 'Chiếc Mũ Phân Loại · Đại Sảnh',
    gradient: 'linear-gradient(135deg, #2b1f14 0%, #1e1620 55%, #0c0a09 100%)',
  },
  loc_hw_gryffindor_common: {
    url: '/src/assets/images/hogwarts_1991_common_room_1797508204779.jpg',
    title: 'Phòng Sinh Hoạt Chung Gryffindor',
    gradient: 'linear-gradient(135deg, #3a1914 0%, #241612 60%, #100b0a 100%)',
  },
  loc_hw_slytherin_common: {
    url: '/src/assets/images/hogwarts_1991_potions_dungeon_1797508203557.jpg',
    title: 'Hầm Sinh Hoạt Chung Slytherin',
    gradient: 'linear-gradient(135deg, #10261d 0%, #141c1d 60%, #0a0d0c 100%)',
  },
  loc_hw_ravenclaw_common: {
    url: '/src/assets/images/hogwarts_1991_library_1797508205029.jpg',
    title: 'Tháp Sinh Hoạt Chung Ravenclaw',
    gradient: 'linear-gradient(135deg, #152136 0%, #1d1c2b 60%, #0b0d14 100%)',
  },
  loc_hw_hufflepuff_common: {
    url: '/src/assets/images/hogwarts_1991_common_room_1797508204779.jpg',
    title: 'Phòng Sinh Hoạt Chung Hufflepuff',
    gradient: 'linear-gradient(135deg, #2d2412 0%, #1f1a12 60%, #0f0d09 100%)',
  },
  loc_acad_library: {
    url: '/src/assets/images/hogwarts_1991_library_1797508205029.jpg',
    title: 'Thư Viện Hogwarts',
    gradient: 'linear-gradient(135deg, #211b15 0%, #171a26 60%, #0c0a09 100%)',
  },
  loc_hw_potions_dungeon: {
    url: '/src/assets/images/hogwarts_1991_potions_dungeon_1797508203557.jpg',
    title: 'Hầm Độc Dược Hogwarts',
    gradient: 'linear-gradient(135deg, #12211c 0%, #1a1816 60%, #0a0b0a 100%)',
  },
  loc_acad_courtyard: {
    url: '/src/assets/images/hogwarts_1991_castle_grounds_1797507940739.jpg',
    title: 'Sân Trường & Khuôn Viên Lâu Đài',
    gradient: 'linear-gradient(135deg, #18211e 0%, #1f1a14 60%, #0b0c0b 100%)',
  },
  loc_nat_lake: {
    url: '/src/assets/images/hogwarts_1991_castle_grounds_1797507940739.jpg',
    title: 'Bờ Hồ Đen Hogwarts',
    gradient: 'linear-gradient(135deg, #101d24 0%, #172026 60%, #090d10 100%)',
  },
};

export const EXPRESSION_VI_LABELS: Record<PortraitExpression, string> = {
  Neutral: 'Bình thản',
  Happy: 'Vui vẻ',
  Sad: 'Trầm buồn',
  Angry: 'Tức giận',
  Surprised: 'Ngạc nhiên',
  Embarrassed: 'Lúng túng',
  Worried: 'Lo lắng',
  Suspicious: 'Hoài nghi',
  Confident: 'Tự tin',
};

export class ChroniclesAssetManager {
  private readonly cache = new Map<string, AssetRecord>();
  private readonly failedUrls = new Set<string>();

  markUrlFailed(url: string): void {
    if (url) {
      this.failedUrls.add(url);
      for (const [k, rec] of this.cache.entries()) {
        if (rec.url === url) {
          this.cache.set(k, { ...rec, loadStatus: 'fallback', url: null });
        }
      }
    }
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  resolveBackgroundAsset(input: {
    locationId: string;
    phaseKey?: string;
    hour: number;
    season: ChroniclesSeason;
    weather: ChroniclesWeather;
  }): AssetRecord {
    const lookupKey =
      input.phaseKey === 'SORTING_CEREMONY' ? 'SORTING_CEREMONY' : input.locationId;
    const dayBand = input.hour >= 6 && input.hour < 18 ? 'day' : 'night';
    const cacheKey = `bg:${lookupKey}:${dayBand}:${input.season}:${input.weather}`;
    const existing = this.cache.get(cacheKey);
    if (existing) {
      return existing;
    }

    const base = SCENE_BACKGROUNDS[lookupKey] ?? {
      url: '/src/assets/images/hogwarts_1991_castle_grounds_1797507940739.jpg',
      title: `Hogwarts 1991 · ${input.locationId}`,
      gradient: 'linear-gradient(135deg, #1b1714 0%, #241c15 55%, #0c0a09 100%)',
    };

    const usableUrl = this.failedUrls.has(base.url) ? null : base.url;
    const record: AssetRecord = {
      assetId: `asset_${cacheKey}`,
      name: base.title,
      category: 'Background',
      entityOrLocationId: input.locationId,
      timeContext: `${dayBand} · ${input.season} · ${input.weather}`,
      source: 'WIZARDING LEGACY 1991 Local Visual Pack',
      license: 'Internal Project Asset',
      loadStatus: usableUrl ? 'ready' : 'fallback',
      dimensions: { width: 1280, height: 720, format: 'image/jpeg' },
      url: usableUrl,
      fallbackGradient: base.gradient,
      fallbackTitle: base.title,
    };

    if (this.cache.size > 48) {
      // Giữ cache gọn nhẹ cho thiết bị RAM 2GB
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(cacheKey, record);
    return record;
  }

  getNpcPortraitDataUrl(input: {
    npcId: string;
    fullName: string;
    expression: PortraitExpression;
    hairColor: string;
    hairStyle: string;
    eyeColor: string;
    skinTone: string;
    outfitColor: string;
    accentColor: string;
    glasses?: boolean;
  }): { asset: AssetRecord; svgMarkup: string } {
    const cacheKey = `portrait:${input.npcId}:${input.expression}`;
    const svgMarkup = renderWizardPortraitSvg({
      label: input.fullName,
      expression: input.expression,
      hairColor: input.hairColor,
      hairStyle: input.hairStyle,
      eyeColor: input.eyeColor,
      skinTone: input.skinTone,
      outfitColor: input.outfitColor,
      accentColor: input.accentColor,
      glasses: input.glasses,
    });

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return { asset: cached, svgMarkup };
    }

    const record: AssetRecord = {
      assetId: `asset_${cacheKey}`,
      name: `${input.fullName} (${input.expression})`,
      category: 'CharacterExpression',
      entityOrLocationId: input.npcId,
      expression: input.expression,
      timeContext: '1991–1992',
      source: 'Procedural Expressive Portrait Vector',
      license: 'Internal Project SVG',
      loadStatus: 'ready',
      dimensions: { width: 200, height: 220, format: 'image/svg+xml' },
      url: null,
      fallbackGradient: `linear-gradient(160deg, ${input.outfitColor}, #120e0b)`,
      fallbackTitle: input.fullName,
    };

    if (this.cache.size > 48) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(cacheKey, record);
    return { asset: record, svgMarkup };
  }

  getStudentPortraitSvg(appearance: CharacterAppearance, fullName: string, expression: PortraitExpression): string {
    return renderWizardPortraitSvg({
      label: fullName,
      expression,
      hairColor: appearance.hairColor,
      hairStyle: appearance.hairStyle,
      eyeColor: appearance.eyeColor,
      skinTone: appearance.skinTone,
      outfitColor: '#1d1a1f',
      accentColor: '#dfb858',
      glasses: appearance.distinguishingMark === 'glasses',
    });
  }

  resolveLocationScene(
    locationId: string,
    clock?: Pick<ChroniclesWorldClock, 'hour' | 'season' | 'weather'>
  ): {
    url: string;
    title: string;
    fallbackGradient: string;
    timeLighting: string;
  } {
    const hour = clock?.hour ?? 12;
    const season = clock?.season ?? 'Thu';
    const weather = clock?.weather ?? 'Nắng Thu Dịu';
    const phaseKey = locationId.toUpperCase() === 'SORTING_CEREMONY' ? 'SORTING_CEREMONY' : undefined;
    const asset = this.resolveBackgroundAsset({
      locationId,
      phaseKey,
      hour,
      season,
      weather,
    });
    const timeLighting =
      hour >= 5 && hour < 10
        ? 'Ban Mai'
        : hour >= 10 && hour < 17
          ? 'Ban Ngày'
          : hour >= 17 && hour < 20
            ? 'Hoàng Hôn'
            : 'Ban Đêm';
    return {
      url: asset.url ?? '',
      title: asset.fallbackTitle,
      fallbackGradient: asset.fallbackGradient,
      timeLighting,
    };
  }

  resolveNpcPortrait(npcId: string, expression: PortraitExpression): string {
    const npc = CANON_1991_NPCS.find((n) => n.npcId === npcId);
    const { svgMarkup } = this.getNpcPortraitDataUrl({
      npcId,
      fullName: npc?.fullName ?? npcId,
      expression,
      hairColor: npc?.appearanceTags.hairColor ?? 'obsidian',
      hairStyle: npc?.appearanceTags.hairStyle ?? 'short_layered',
      eyeColor: npc?.appearanceTags.eyeColor ?? 'deep_espresso',
      skinTone: npc?.appearanceTags.skinTone ?? 'warm_ivory',
      outfitColor: npc?.appearanceTags.outfitColor ?? '#1e1b18',
      accentColor: npc?.appearanceTags.accentColor ?? '#dfb858',
      glasses: npc?.appearanceTags.glasses,
    });
    return svgMarkup;
  }

  resolveStudentPortrait(input: {
    skinTone: string;
    hairColor: string;
    hairStyle: string;
    eyeColor: string;
    houseId: HogwartsHouseId | null;
    expression: PortraitExpression;
    label?: string;
    glasses?: boolean;
  }): string {
    const houseAccent = input.houseId ? HOUSE_LABELS_VI[input.houseId].color : '#dfb858';
    return renderWizardPortraitSvg({
      label: input.label ?? 'Tân Sinh Viên',
      expression: input.expression,
      hairColor: input.hairColor,
      hairStyle: input.hairStyle,
      eyeColor: input.eyeColor,
      skinTone: input.skinTone,
      outfitColor: '#1d1a1f',
      accentColor: houseAccent,
      glasses: input.glasses,
    });
  }

  listRegisteredAssets(): AssetRecord[] {
    return Array.from(this.cache.values());
  }
}
