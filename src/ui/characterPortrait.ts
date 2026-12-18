import type { CharacterAppearance } from '../types/character';

const SKIN_PALETTES: Record<string, { base: string; shadow: string; blush: string }> = {
  porcelain: { base: '#f7e4d7', shadow: '#e0bfb0', blush: '#eaa5a2' },
  warm_ivory: { base: '#edd2b9', shadow: '#cfa98b', blush: '#dfa091' },
  honey_tan: { base: '#d4a67e', shadow: '#af7d56', blush: '#c77c64' },
  olive_bronze: { base: '#b5835c', shadow: '#8c5d3c', blush: '#a7664e' },
  deep_umber: { base: '#7d523a', shadow: '#583725', blush: '#844b3c' },
};

const HAIR_PALETTES: Record<string, { main: string; highlight: string; shadow: string }> = {
  obsidian: { main: '#1c1d28', highlight: '#454a66', shadow: '#0d0e14' },
  chestnut: { main: '#603b25', highlight: '#915c3d', shadow: '#3a2113' },
  silver_mist: { main: '#c5ceda', highlight: '#eef3fa', shadow: '#7f8da1' },
  crimson_amber: { main: '#8c2b25', highlight: '#c94c38', shadow: '#511612' },
  pale_gold: { main: '#d8b667', highlight: '#f5df9c', shadow: '#9a7a33' },
  midnight_indigo: { main: '#243054', highlight: '#485f99', shadow: '#12182d' },
};

const EYE_COLORS: Record<string, { iris: string; glow: string }> = {
  amber_gold: { iris: '#d99826', glow: '#fde08d' },
  emerald: { iris: '#2a8f5d', glow: '#90f2be' },
  storm_grey: { iris: '#788896', glow: '#cfdbe6' },
  sapphire: { iris: '#2d68b0', glow: '#8cc2ff' },
  deep_espresso: { iris: '#4a2b1d', glow: '#8e5d45' },
  amethyst: { iris: '#7c4eb3', glow: '#caa8f5' },
};

const VIBE_AURAS: Record<string, { top: string; rim: string }> = {
  scholar_mystic: { top: '#2c3553', rim: '#c7a455' },
  warm_spirited: { top: '#4a2c1c', rim: '#e8a852' },
  aristocratic_poise: { top: '#2b1e36', rim: '#d9bd73' },
  rebellious_spark: { top: '#3c1e24', rim: '#df7850' },
};

function getFacePath(faceShape: string): string {
  switch (faceShape) {
    case 'sharp':
      return 'M100 66 C126 66 138 86 136 116 C134 136 116 154 100 158 C84 154 66 136 64 116 C62 86 74 66 100 66 Z';
    case 'soft':
      return 'M100 65 C128 65 140 88 138 118 C136 140 118 156 100 157 C82 156 64 140 62 118 C60 88 72 65 100 65 Z';
    case 'heart':
      return 'M100 66 C127 66 138 86 134 114 C130 136 114 155 100 159 C86 155 70 136 66 114 C62 86 73 66 100 66 Z';
    default:
      return 'M100 66 C126 66 137 86 135 115 C133 138 117 156 100 157 C83 156 67 138 65 115 C63 86 74 66 100 66 Z';
  }
}

function getBackHairSvg(style: string, hair: { main: string; shadow: string }): string {
  switch (style) {
    case 'long_wavy':
      return `<path d="M52 94 C44 130 44 176 56 218 L144 218 C156 176 156 130 148 94 C142 56 122 44 100 44 C78 44 58 56 52 94 Z" fill="${hair.shadow}"/>`;
    case 'half_up':
      return `<path d="M54 96 C48 134 52 178 62 214 L138 214 C148 178 152 134 146 96 C140 58 122 46 100 46 C78 46 60 58 54 96 Z" fill="${hair.shadow}"/>`;
    case 'bob_framed':
      return `<path d="M54 92 C48 124 52 150 64 166 L136 166 C148 150 152 124 146 92 C140 58 122 46 100 46 C78 46 60 58 54 92 Z" fill="${hair.shadow}"/>`;
    case 'braided_mystic':
      return `
        <path d="M56 96 C54 128 60 154 70 170 L130 170 C140 154 146 128 144 96 C140 60 122 46 100 46 C78 46 60 60 56 96 Z" fill="${hair.shadow}"/>
        <path d="M62 152 C56 170 66 184 60 202 C56 212 64 218 68 220" stroke="${hair.main}" stroke-width="11" stroke-linecap="round" fill="none"/>
        <path d="M138 152 C144 170 134 184 140 202 C144 212 136 218 132 220" stroke="${hair.main}" stroke-width="11" stroke-linecap="round" fill="none"/>
      `;
    default:
      return `<path d="M58 92 C56 118 60 134 66 146 L134 146 C140 134 144 118 142 92 C138 58 120 46 100 46 C80 46 62 58 58 92 Z" fill="${hair.shadow}"/>`;
  }
}

function getFrontHairSvg(style: string, hair: { main: string; highlight: string }): string {
  switch (style) {
    case 'slick_academy':
      return `
        <path d="M60 100 C60 64 78 46 100 46 C122 46 140 64 140 100 C134 80 120 68 100 68 C80 68 66 80 60 100 Z" fill="${hair.main}"/>
        <path d="M74 62 Q100 54 126 62" stroke="${hair.highlight}" stroke-width="2.5" stroke-linecap="round" fill="none" opacity="0.65"/>
      `;
    case 'short_layered':
      return `
        <path d="M58 104 C56 64 78 44 100 44 C124 44 144 64 142 104 C134 84 128 80 120 96 C114 78 106 76 100 94 C92 76 82 80 76 96 C70 80 64 86 58 104 Z" fill="${hair.main}"/>
        <path d="M76 64 Q100 54 124 64" stroke="${hair.highlight}" stroke-width="2.5" stroke-linecap="round" fill="none" opacity="0.65"/>
      `;
    default:
      return `
        <path d="M56 108 C56 64 76 44 100 44 C124 44 144 64 144 108 C136 86 126 78 118 92 C110 74 102 74 96 90 C88 74 78 78 68 96 C62 84 60 94 56 108 Z" fill="${hair.main}"/>
        <path d="M74 66 Q100 56 126 66" stroke="${hair.highlight}" stroke-width="2.5" stroke-linecap="round" fill="none" opacity="0.7"/>
      `;
  }
}

function getOutfitSvg(outfitStyle: string, buildScaleX: number): string {
  const sx = buildScaleX;
  const cx = 100;
  const transform = `translate(${cx},0) scale(${sx},1) translate(${-cx},0)`;

  switch (outfitStyle) {
    case 'tailored_coat':
      return `
        <g transform="${transform}">
          <path d="M44 230 C48 188 68 172 100 172 C132 172 152 188 156 230 Z" fill="#1e2430" stroke="#c89f48" stroke-width="1.4"/>
          <path d="M84 172 L100 210 L116 172 Z" fill="#e9dfc9"/>
          <path d="M74 174 L88 214 L100 202 L112 214 L126 174" fill="none" stroke="#d9b45a" stroke-width="1.8"/>
        </g>
      `;
    case 'wanderer_cloak':
      return `
        <g transform="${transform}">
          <path d="M38 230 C44 182 68 168 100 168 C132 168 156 182 162 230 Z" fill="#231c18" stroke="#9e7a3a" stroke-width="1.5"/>
          <path d="M62 174 Q100 194 138 174" fill="none" stroke="#dfb858" stroke-width="2"/>
          <circle cx="100" cy="186" r="4" fill="#dfb858"/>
        </g>
      `;
    case 'formal_tunic':
      return `
        <g transform="${transform}">
          <path d="M48 230 C52 188 70 174 100 174 C130 174 148 188 152 230 Z" fill="#2b171b" stroke="#d8b45c" stroke-width="1.5"/>
          <line x1="100" y1="176" x2="100" y2="230" stroke="#d8b45c" stroke-width="1.4"/>
          <circle cx="100" cy="190" r="2.2" fill="#f0cf7b"/>
          <circle cx="100" cy="204" r="2.2" fill="#f0cf7b"/>
        </g>
      `;
    default:
      return `
        <g transform="${transform}">
          <path d="M44 230 C48 188 68 172 100 172 C132 172 152 188 156 230 Z" fill="#17161e" stroke="#d8b45c" stroke-width="1.5"/>
          <path d="M82 172 L100 205 L118 172 Z" fill="#ece2ce"/>
          <path d="M95 180 L100 206 L105 180 Z" fill="#8b2626"/>
          <path d="M72 175 L88 228 M128 175 L112 228" stroke="#c89f48" stroke-width="1.6"/>
        </g>
      `;
  }
}

function getMarkSvg(mark: string, blushColor: string): string {
  switch (mark) {
    case 'scar_brow':
      return `<path d="M114 96 L124 112" stroke="#b96d62" stroke-width="1.8" stroke-linecap="round"/>`;
    case 'freckles':
      return `
        <g fill="${blushColor}" opacity="0.7">
          <circle cx="75" cy="122" r="1.2"/><circle cx="79" cy="124" r="1.1"/><circle cx="82" cy="121" r="1"/>
          <circle cx="125" cy="122" r="1.2"/><circle cx="121" cy="124" r="1.1"/><circle cx="118" cy="121" r="1"/>
        </g>
      `;
    case 'beauty_mark':
      return `<circle cx="121" cy="121" r="1.5" fill="#2c1d18"/>`;
    case 'rune_mark':
      return `<path d="M98 164 L100 160 L102 164 L100 168 Z" fill="none" stroke="#c8993c" stroke-width="1.3"/>`;
    case 'glasses':
      return `
        <g fill="none" stroke="#dfb858" stroke-width="1.6">
          <circle cx="83" cy="112" r="10.5"/>
          <circle cx="117" cy="112" r="10.5"/>
          <line x1="93.5" y1="112" x2="106.5" y2="112"/>
        </g>
      `;
    default:
      return '';
  }
}

/**
 * Tạo chân dung Anime-Realistic Fantasy trực tiếp bằng SVG (0 chi phí quota, phản hồi tức thì trên Android 2GB RAM).
 * Nếu tương lai có customPortraitUrl hợp lệ sẽ ưu tiên hiển thị ảnh đó.
 */
export function renderCharacterPortraitHtml(
  appearance: CharacterAppearance,
  altName = 'Chân dung phù thủy'
): string {
  if (
    appearance.portraitConfig?.mode === 'custom_url' &&
    appearance.portraitConfig.customPortraitUrl
  ) {
    const safeUrl = appearance.portraitConfig.customPortraitUrl.replace(/"/g, '&quot;');
    const safeAlt = altName.replace(/"/g, '&quot;');
    return `<img src="${safeUrl}" alt="${safeAlt}" referrerpolicy="no-referrer" class="portrait-custom-img" />`;
  }

  const skin = SKIN_PALETTES[appearance.skinTone] ?? SKIN_PALETTES.warm_ivory;
  const hair = HAIR_PALETTES[appearance.hairColor] ?? HAIR_PALETTES.obsidian;
  const eye = EYE_COLORS[appearance.eyeColor] ?? EYE_COLORS.amber_gold;
  const aura = VIBE_AURAS[appearance.overallVibe] ?? VIBE_AURAS.scholar_mystic;

  const buildScaleX =
    appearance.bodyBuild === 'slender'
      ? 0.92
      : appearance.bodyBuild === 'sturdy'
        ? 1.09
        : appearance.bodyBuild === 'athletic'
          ? 1.03
          : 1;

  const heightOffsetY =
    appearance.heightCategory === 'petite'
      ? 7
      : appearance.heightCategory === 'tall'
        ? -5
        : 0;

  return `
    <svg class="portrait-svg" viewBox="0 0 200 230" role="img" aria-label="${altName.replace(/"/g, '&quot;')}">
      <defs>
        <radialGradient id="wl-aura-grad" cx="50%" cy="38%" r="65%">
          <stop offset="0%" stop-color="${aura.rim}" stop-opacity="0.28"/>
          <stop offset="55%" stop-color="${aura.top}" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#0d0a09" stop-opacity="1"/>
        </radialGradient>
        <linearGradient id="wl-skin-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${skin.base}"/>
          <stop offset="100%" stop-color="${skin.shadow}"/>
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="200" height="230" rx="12" fill="url(#wl-aura-grad)"/>
      <circle cx="100" cy="108" r="72" fill="none" stroke="${aura.rim}" stroke-opacity="0.32" stroke-width="1" stroke-dasharray="4 4"/>
      <circle cx="42" cy="46" r="1.4" fill="#f2d485" opacity="0.65"/>
      <circle cx="158" cy="54" r="1.2" fill="#f2d485" opacity="0.5"/>
      <circle cx="148" cy="34" r="1.6" fill="#f2d485" opacity="0.4"/>

      <g transform="translate(0, ${heightOffsetY})">
        ${getBackHairSvg(appearance.hairStyle, hair)}
        ${getOutfitSvg(appearance.outfitStyle, buildScaleX)}

        <!-- Cổ & bóng cổ -->
        <path d="M89 148 L89 177 L111 177 L111 148 Z" fill="${skin.shadow}"/>

        <!-- Tai -->
        <ellipse cx="64" cy="115" rx="4.5" ry="9" fill="${skin.shadow}"/>
        <ellipse cx="136" cy="115" rx="4.5" ry="9" fill="${skin.shadow}"/>

        <!-- Khuôn mặt -->
        <path d="${getFacePath(appearance.faceShape)}" fill="url(#wl-skin-grad)"/>

        <!-- Má hồng nhẹ anime-realistic -->
        <ellipse cx="77" cy="123" rx="7" ry="3.5" fill="${skin.blush}" opacity="0.32"/>
        <ellipse cx="123" cy="123" rx="7" ry="3.5" fill="${skin.blush}" opacity="0.32"/>

        <!-- Lông mày -->
        <path d="M72 101 Q82 97 91 101" stroke="${hair.shadow}" stroke-width="2.2" stroke-linecap="round" fill="none"/>
        <path d="M109 101 Q118 97 128 101" stroke="${hair.shadow}" stroke-width="2.2" stroke-linecap="round" fill="none"/>

        <!-- Mắt trái & phải có chiều sâu -->
        <g>
          <ellipse cx="83" cy="112" rx="8" ry="6.2" fill="#fbf8f3"/>
          <circle cx="83" cy="112" r="4.8" fill="${eye.iris}"/>
          <circle cx="83" cy="112.5" r="2.3" fill="#121016"/>
          <circle cx="81" cy="110" r="1.6" fill="#ffffff"/>
          <circle cx="85" cy="114.2" r="0.9" fill="${eye.glow}" opacity="0.85"/>
          <path d="M74 109 Q83 104 92 110" stroke="#181214" stroke-width="2.1" stroke-linecap="round" fill="none"/>

          <ellipse cx="117" cy="112" rx="8" ry="6.2" fill="#fbf8f3"/>
          <circle cx="117" cy="112" r="4.8" fill="${eye.iris}"/>
          <circle cx="117" cy="112.5" r="2.3" fill="#121016"/>
          <circle cx="115" cy="110" r="1.6" fill="#ffffff"/>
          <circle cx="119" cy="114.2" r="0.9" fill="${eye.glow}" opacity="0.85"/>
          <path d="M108 110 Q117 104 126 109" stroke="#181214" stroke-width="2.1" stroke-linecap="round" fill="none"/>
        </g>

        <!-- Mũi & môi thanh mảnh -->
        <path d="M100 116 L99 127 L102 128" stroke="${skin.shadow}" stroke-width="1.3" stroke-linecap="round" fill="none"/>
        <path d="M93 139 Q100 142 107 139" stroke="#9e5a52" stroke-width="1.7" stroke-linecap="round" fill="none"/>

        ${getMarkSvg(appearance.distinguishingMark, skin.blush)}
        ${getFrontHairSvg(appearance.hairStyle, hair)}
      </g>
    </svg>
  `;
}
