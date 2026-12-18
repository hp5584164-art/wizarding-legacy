import type { PortraitExpression } from '../types/chronicles1991';

const SKIN_MAP: Record<string, { base: string; shade: string }> = {
  porcelain: { base: '#f6e1d3', shade: '#deb7a4' },
  warm_ivory: { base: '#eccfb4', shade: '#caa280' },
  honey_tan: { base: '#d3a37b', shade: '#a97751' },
  olive_bronze: { base: '#b28059', shade: '#875a3a' },
  deep_umber: { base: '#7b5038', shade: '#563523' },
};

const HAIR_MAP: Record<string, { main: string; hi: string; sh: string }> = {
  obsidian: { main: '#1a1b24', hi: '#414763', sh: '#0c0d13' },
  chestnut: { main: '#603b25', hi: '#925d3f', sh: '#382012' },
  silver_mist: { main: '#cfd6df', hi: '#f1f5fa', sh: '#8794a6' },
  crimson_amber: { main: '#a83e26', hi: '#d96743', sh: '#682112' },
  pale_gold: { main: '#e2c97d', hi: '#f7e9b2', sh: '#a48b43' },
  midnight_indigo: { main: '#243054', hi: '#49619b', sh: '#13192e' },
};

const EYE_MAP: Record<string, string> = {
  emerald: '#2a8f5d',
  sapphire: '#3170bc',
  deep_espresso: '#4b2d1f',
  storm_grey: '#7a8a99',
  amber_gold: '#d19228',
  amethyst: '#7b4fb2',
};

function getExpressionSvg(expression: PortraitExpression, eyeColor: string): {
  brows: string;
  eyes: string;
  mouth: string;
  extra: string;
} {
  const eyeFill = EYE_MAP[eyeColor] ?? eyeColor;
  switch (expression) {
    case 'Happy':
      return {
        brows: `<path d="M74 88 Q83 83 91 88" stroke="#1e1714" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M109 88 Q117 83 126 88" stroke="#1e1714" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="99" r="5" fill="${eyeFill}"/><circle cx="117" cy="99" r="5" fill="${eyeFill}"/><circle cx="84.5" cy="97.5" r="1.7" fill="#fff"/><circle cx="118.5" cy="97.5" r="1.7" fill="#fff"/>`,
        mouth: `<path d="M88 128 Q100 138 112 128" stroke="#7d3b32" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
        extra: `<ellipse cx="73" cy="113" rx="6" ry="3" fill="#e48e82" opacity="0.45"/><ellipse cx="127" cy="113" rx="6" ry="3" fill="#e48e82" opacity="0.45"/>`,
      };
    case 'Sad':
      return {
        brows: `<path d="M74 92 Q83 89 91 85" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/><path d="M109 85 Q117 89 126 92" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
        eyes: `<ellipse cx="83" cy="100" rx="4.6" ry="4.2" fill="${eyeFill}"/><ellipse cx="117" cy="100" rx="4.6" ry="4.2" fill="${eyeFill}"/><circle cx="84" cy="99" r="1.4" fill="#fff"/><circle cx="118" cy="99" r="1.4" fill="#fff"/>`,
        mouth: `<path d="M90 134 Q100 127 110 134" stroke="#6f3932" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
    case 'Angry':
      return {
        brows: `<path d="M73 85 L92 93" stroke="#1a120f" stroke-width="2.8" fill="none" stroke-linecap="round"/><path d="M127 85 L108 93" stroke="#1a120f" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="100" r="4.8" fill="${eyeFill}"/><circle cx="117" cy="100" r="4.8" fill="${eyeFill}"/><circle cx="84" cy="98.5" r="1.4" fill="#fff"/><circle cx="118" cy="98.5" r="1.4" fill="#fff"/>`,
        mouth: `<path d="M88 133 Q100 128 112 133" stroke="#6c2924" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
    case 'Surprised':
      return {
        brows: `<path d="M74 83 Q83 78 91 83" stroke="#1e1714" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M109 83 Q117 78 126 83" stroke="#1e1714" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="99" r="5.6" fill="${eyeFill}"/><circle cx="117" cy="99" r="5.6" fill="${eyeFill}"/><circle cx="84.5" cy="97.5" r="2" fill="#fff"/><circle cx="118.5" cy="97.5" r="2" fill="#fff"/>`,
        mouth: `<ellipse cx="100" cy="131" rx="5.2" ry="6.2" fill="#6b2e29"/>`,
        extra: '',
      };
    case 'Embarrassed':
      return {
        brows: `<path d="M74 91 Q83 88 91 86" stroke="#1e1714" stroke-width="2.1" fill="none" stroke-linecap="round"/><path d="M109 86 Q117 88 126 91" stroke="#1e1714" stroke-width="2.1" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="81" cy="100" r="4.8" fill="${eyeFill}"/><circle cx="115" cy="100" r="4.8" fill="${eyeFill}"/><circle cx="82" cy="98.5" r="1.5" fill="#fff"/><circle cx="116" cy="98.5" r="1.5" fill="#fff"/>`,
        mouth: `<path d="M91 130 Q97 128 101 131 Q105 129 109 130" stroke="#7c3e37" stroke-width="2.1" fill="none" stroke-linecap="round"/>`,
        extra: `<ellipse cx="72" cy="113" rx="8" ry="4" fill="#e67e7e" opacity="0.58"/><ellipse cx="128" cy="113" rx="8" ry="4" fill="#e67e7e" opacity="0.58"/>`,
      };
    case 'Worried':
      return {
        brows: `<path d="M74 91 Q82 88 91 84" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/><path d="M109 84 Q118 88 126 91" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="100" r="5" fill="${eyeFill}"/><circle cx="117" cy="100" r="5" fill="${eyeFill}"/><circle cx="84.5" cy="98.5" r="1.7" fill="#fff"/><circle cx="118.5" cy="98.5" r="1.7" fill="#fff"/>`,
        mouth: `<path d="M90 132 Q100 128 110 132" stroke="#6f3b35" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
    case 'Suspicious':
      return {
        brows: `<path d="M73 89 L91 91" stroke="#1e1714" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M109 87 Q118 83 127 87" stroke="#1e1714" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
        eyes: `<ellipse cx="83" cy="100" rx="5" ry="3.2" fill="${eyeFill}"/><ellipse cx="117" cy="100" rx="5" ry="3.2" fill="${eyeFill}"/><circle cx="84" cy="99" r="1.3" fill="#fff"/><circle cx="118" cy="99" r="1.3" fill="#fff"/>`,
        mouth: `<path d="M89 131 L111 129" stroke="#6a3631" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
    case 'Confident':
      return {
        brows: `<path d="M73 87 Q83 84 91 88" stroke="#1e1714" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M109 88 Q117 83 127 85" stroke="#1e1714" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="99" r="5" fill="${eyeFill}"/><circle cx="117" cy="99" r="5" fill="${eyeFill}"/><circle cx="84.5" cy="97.5" r="1.7" fill="#fff"/><circle cx="118.5" cy="97.5" r="1.7" fill="#fff"/>`,
        mouth: `<path d="M89 130 Q101 135 113 127" stroke="#743a32" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
    case 'Neutral':
    default:
      return {
        brows: `<path d="M74 88 Q83 86 91 88" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/><path d="M109 88 Q117 86 126 88" stroke="#1e1714" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
        eyes: `<circle cx="83" cy="99" r="4.9" fill="${eyeFill}"/><circle cx="117" cy="99" r="4.9" fill="${eyeFill}"/><circle cx="84.5" cy="97.5" r="1.6" fill="#fff"/><circle cx="118.5" cy="97.5" r="1.6" fill="#fff"/>`,
        mouth: `<path d="M90 130 Q100 132 110 130" stroke="#723c35" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
        extra: '',
      };
  }
}

export function renderWizardPortraitSvg(input: {
  label: string;
  expression: PortraitExpression;
  hairColor: string;
  hairStyle: string;
  eyeColor: string;
  skinTone: string;
  outfitColor: string;
  accentColor: string;
  glasses?: boolean;
}): string {
  const skin = SKIN_MAP[input.skinTone] ?? SKIN_MAP.warm_ivory;
  const hair = HAIR_MAP[input.hairColor] ?? {
    main: input.hairColor.startsWith('#') ? input.hairColor : '#2c2320',
    hi: '#6e5e54',
    sh: '#15100e',
  };
  const exp = getExpressionSvg(input.expression, input.eyeColor);
  const backHair =
    input.hairStyle === 'long_wavy' || input.hairStyle === 'half_up'
      ? `<path d="M52 94 C44 132 45 178 58 214 L142 214 C155 178 156 132 148 94 C140 54 122 44 100 44 C78 44 60 54 52 94 Z" fill="${hair.sh}"/>`
      : `<path d="M58 90 C56 118 60 136 66 146 L134 146 C140 136 144 118 142 90 C138 56 120 46 100 46 C80 46 62 56 58 90 Z" fill="${hair.sh}"/>`;
  const frontHair =
    input.hairStyle === 'slick_academy'
      ? `<path d="M60 100 C60 62 78 44 100 44 C122 44 140 62 140 100 C133 78 120 66 100 66 C80 66 67 78 60 100 Z" fill="${hair.main}"/>`
      : `<path d="M56 106 C56 62 78 43 100 43 C122 43 144 62 144 106 C135 84 126 78 118 94 C112 76 104 75 98 92 C90 76 80 79 74 96 C66 80 62 88 56 106 Z" fill="${hair.main}"/>`;
  const glassesSvg = input.glasses
    ? `<circle cx="83" cy="99" r="10.5" fill="none" stroke="#d5b86f" stroke-width="1.8"/><circle cx="117" cy="99" r="10.5" fill="none" stroke="#d5b86f" stroke-width="1.8"/><line x1="93.5" y1="99" x2="106.5" y2="99" stroke="#d5b86f" stroke-width="1.8"/>`
    : '';

  return `<svg viewBox="0 0 200 220" width="100%" height="100%" role="img" aria-label="${input.label} (${input.expression})">
    <defs>
      <linearGradient id="bg_${input.expression}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#221c29"/>
        <stop offset="100%" stop-color="#0f0c0a"/>
      </linearGradient>
    </defs>
    <rect width="200" height="220" rx="12" fill="url(#bg_${input.expression})"/>
    <circle cx="100" cy="84" r="62" fill="${input.accentColor}" opacity="0.14"/>
    ${backHair}
    <path d="M44 220 C48 176 70 162 100 162 C130 162 152 176 156 220 Z" fill="${input.outfitColor}" stroke="${input.accentColor}" stroke-width="1.6"/>
    <path d="M84 162 L100 198 L116 162 Z" fill="#ebe1ce"/>
    <path d="M96 172 L104 172 L102 204 L98 204 Z" fill="${input.accentColor}"/>
    <rect x="90" y="144" width="20" height="24" rx="8" fill="${skin.shade}"/>
    <path d="M100 62 C126 62 138 82 135 113 C132 136 116 152 100 154 C84 152 68 136 65 113 C62 82 74 62 100 62 Z" fill="${skin.base}"/>
    <ellipse cx="83" cy="99" rx="7.5" ry="6" fill="#fcf8f2"/>
    <ellipse cx="117" cy="99" rx="7.5" ry="6" fill="#fcf8f2"/>
    ${exp.extra}
    ${exp.eyes}
    ${exp.brows}
    <path d="M99 106 L96 117 L102 118" stroke="${skin.shade}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    ${exp.mouth}
    ${glassesSvg}
    ${frontHair}
    <path d="M74 63 Q100 54 126 63" stroke="${hair.hi}" stroke-width="2" fill="none" opacity="0.55"/>
  </svg>`;
}
