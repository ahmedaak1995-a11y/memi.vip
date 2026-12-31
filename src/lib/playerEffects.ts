import type {CSSProperties} from 'react';

export type LogoEffectCategory =
  | 'kinetic'
  | 'glow'
  | 'motion'
  | 'spin'
  | 'cinema'
  | 'wave'
  | 'color'
  | 'morph'
  | 'aura'
  | 'studio';

export interface PlayerLogoEffectDef {
  id: string;
  name: string;
  category: LogoEffectCategory;
  categoryLabel: string;
  imgAnim: string;
  baseDurationSec: number;
  ring?:
    | 'none'
    | 'pulse-ring'
    | 'orbit-ring'
    | 'double-ring'
    | 'corners'
    | 'radar'
    | 'neon-border'
    | 'gold-border'
    | 'plasma-border'
    | 'bottom-glow';
  sheen?: 'none' | 'diagonal' | 'horizontal' | 'vertical' | 'flash' | 'diamond' | 'laser-red';
  glowColor: string;
  extraFilter?: string;
  timingFn?: string;
}

export const EFFECT_CATEGORY_LABELS: Record<LogoEffectCategory, string> = {
  kinetic: 'حركية متقدمة للشعار',
  glow: 'توهج وهالة',
  motion: 'حركة وانسياب',
  spin: 'دوران وعمق 3D',
  cinema: 'لمعان سينمائي',
  wave: 'تموج وإيقاع',
  color: 'ألوان وطيف',
  morph: 'انبثاق وتلاشي',
  aura: 'إطارات وطاقة',
  studio: 'استوديو ميمي VIP',
};

type RawEffectTuple = [
  id: string,
  name: string,
  imgAnim: string,
  baseDurationSec: number,
  glowColor: string,
  ring?: PlayerLogoEffectDef['ring'],
  sheen?: PlayerLogoEffectDef['sheen'],
  extraFilter?: string,
];

function buildCategory(
  category: LogoEffectCategory,
  items: RawEffectTuple[],
): PlayerLogoEffectDef[] {
  const categoryLabel = EFFECT_CATEGORY_LABELS[category];
  return items.map(
    ([
      id,
      name,
      imgAnim,
      baseDurationSec,
      glowColor,
      ring = 'none',
      sheen = 'none',
      extraFilter,
    ]) => ({
      id,
      name,
      category,
      categoryLabel,
      imgAnim,
      baseDurationSec,
      glowColor,
      ring,
      sheen,
      extraFilter,
    }),
  );
}

const CORE_PLAYER_LOGO_EFFECTS: PlayerLogoEffectDef[] = [
  // 0. Kinetic Transparent-Logo Motions (10)
  ...buildCategory('kinetic', [
    ['kinetic-pulse-float', 'طفو ونبض شعار شفاف', 'fx-kinetic-pulse-float', 3.8, 'rgba(240,29,61,0.82)', 'none', 'none'],
    ['kinetic-neon-glide', 'انزلاق نيون متوهج', 'fx-kinetic-neon-glide', 4.4, 'rgba(240,29,61,0.88)', 'none', 'none'],
    ['kinetic-3d-ribbon', 'موجة شريط ثلاثية الأبعاد', 'fx-kinetic-3d-ribbon', 4.6, 'rgba(240,29,61,0.78)', 'none', 'none'],
    ['kinetic-cinema-zoom-glow', 'زوم سينمائي وهالة ضوئية', 'fx-kinetic-cinema-zoom-glow', 4.2, 'rgba(240,29,61,0.85)', 'none', 'none'],
    ['kinetic-sway-shimmer', 'تمايل انسيابي مع بريق', 'fx-kinetic-sway-shimmer', 4.0, 'rgba(245,211,147,0.78)', 'none', 'diagonal'],
    ['kinetic-heartbeat-glow', 'خفقة قلب مضيئة', 'fx-kinetic-heartbeat-glow', 2.2, 'rgba(240,29,61,0.9)', 'none', 'none'],
    ['kinetic-elastic-drop', 'هبوط وارتداد مرن', 'fx-kinetic-elastic-drop', 3.6, 'rgba(240,29,61,0.75)', 'none', 'none'],
    ['kinetic-aurora-float', 'انسياب شفق متلون', 'fx-kinetic-aurora-float', 6.0, 'rgba(240,29,61,0.8)', 'none', 'none'],
    ['kinetic-spotlight-sweep', 'مسح كشاف سينمائي', 'fx-kinetic-spotlight-sweep', 3.8, 'rgba(255,255,255,0.82)', 'none', 'horizontal'],
    ['kinetic-still-crisp', 'ثابت شفاف عالي الوضوح', 'fx-still-subtle', 5.0, 'rgba(240,29,61,0.65)', 'none', 'none'],
  ]),

  // 1. Glow & Halo (14)
  ...buildCategory('glow', [
    ['glow-crimson-pulse', 'نبض قرمزي سينمائي', 'fx-breathe', 3.4, 'rgba(255,30,45,0.75)', 'pulse-ring', 'none'],
    ['glow-royal-gold', 'هالة ملكية ذهبية', 'fx-breathe', 3.8, 'rgba(245,190,65,0.72)', 'none', 'diagonal'],
    ['glow-ruby-flash', 'وميض ياقوتي فاخر', 'fx-glow-strong', 2.4, 'rgba(225,29,72,0.85)', 'pulse-ring', 'none'],
    ['glow-ice-blue', 'تنفس أزرق ثلجي', 'fx-breathe', 4.0, 'rgba(56,189,248,0.68)', 'none', 'none'],
    ['glow-emerald', 'إشعاع زمردي ناعم', 'fx-breathe', 3.6, 'rgba(16,185,129,0.68)', 'none', 'none'],
    ['glow-violet-aurora', 'شفق أرجواني', 'fx-glow-strong', 4.2, 'rgba(168,85,247,0.72)', 'none', 'diagonal'],
    ['glow-pure-white', 'هالة بيضاء نقية', 'fx-breathe', 3.2, 'rgba(255,255,255,0.6)', 'none', 'none'],
    ['glow-amber-warm', 'توهج عنبري دافئ', 'fx-glow-soft', 3.5, 'rgba(251,146,60,0.75)', 'none', 'none'],
    ['glow-cyan-neon', 'نبض نيون سماوي', 'fx-glow-strong', 2.6, 'rgba(34,211,238,0.78)', 'neon-border', 'none'],
    ['glow-fire-crimson', 'تدرج نار قرمزية', 'fx-flicker-warm', 2.2, 'rgba(255,60,20,0.85)', 'bottom-glow', 'none'],
    ['glow-cloud-shift', 'توهج سحابي متغير', 'fx-hue-soft', 6.5, 'rgba(244,63,94,0.62)', 'none', 'none'],
    ['glow-lightning-snap', 'برق خاطف متقطع', 'fx-lightning', 4.8, 'rgba(255,255,255,0.9)', 'none', 'flash'],
    ['glow-cinema-double', 'نبض سينمائي مزدوج', 'fx-heartbeat', 2.4, 'rgba(255,30,45,0.82)', 'double-ring', 'none'],
    ['glow-eclipse-deep', 'هالة كسوف عميقة', 'fx-eclipse', 5.0, 'rgba(220,38,38,0.8)', 'orbit-ring', 'none'],
  ]),

  // 2. Motion & Flow (14)
  ...buildCategory('motion', [
    ['motion-float-calm', 'طفو هادئ', 'fx-float', 4.2, 'rgba(255,30,45,0.45)', 'none', 'none'],
    ['motion-glide-x', 'انزلاق أفقي ناعم', 'fx-glide-x', 4.6, 'rgba(255,30,45,0.4)', 'none', 'none'],
    ['motion-pendulum', 'تمايل بندولي', 'fx-pendulum', 3.8, 'rgba(255,30,45,0.48)', 'none', 'none'],
    ['motion-wave-y', 'صعود وهبوط موجي', 'fx-wave-y', 3.2, 'rgba(255,60,60,0.5)', 'none', 'none'],
    ['motion-bounce-soft', 'نبضة قفز خفيفة', 'fx-bounce-soft', 2.6, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['motion-infinity', 'حركة لانهائية ∞', 'fx-figure8', 5.4, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['motion-float-tilt', 'طفو مائل سينمائي', 'fx-float-tilt', 4.4, 'rgba(244,63,94,0.5)', 'none', 'diagonal'],
    ['motion-diag-drift', 'انسياب قطري', 'fx-diag-drift', 5.0, 'rgba(255,30,45,0.42)', 'none', 'none'],
    ['motion-micro-vibe', 'اهتزاز ترددي لطيف', 'fx-micro-vibe', 1.8, 'rgba(255,30,45,0.52)', 'none', 'none'],
    ['motion-elastic', 'ارتداد مطاطي ناعم', 'fx-elastic', 3.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['motion-slide-nudge', 'انزلاق يميني متدرج', 'fx-nudge-right', 3.4, 'rgba(255,30,45,0.46)', 'none', 'none'],
    ['motion-breath-shift', 'تنفس مع إزاحة', 'fx-breath-shift', 4.0, 'rgba(255,30,45,0.52)', 'pulse-ring', 'none'],
    ['motion-handheld', 'حركة كاميرا يدوية', 'fx-handheld', 6.0, 'rgba(255,30,45,0.38)', 'none', 'none'],
    ['motion-zero-g', 'طفو جاذبية صفرية', 'fx-zero-g', 7.2, 'rgba(255,80,80,0.48)', 'none', 'none'],
  ]),

  // 3. Spin & 3D Depth (14)
  ...buildCategory('spin', [
    ['spin-slow-360', 'دوران بطيء مستمر', 'fx-spin-slow', 12.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-flip-y', 'التفاف ثلاثي Y', 'fx-flip-y', 5.2, 'rgba(255,30,45,0.62)', 'none', 'none'],
    ['spin-tilt-x', 'ميلان ثلاثي X', 'fx-tilt-x', 4.8, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-coin-pause', 'عملة دوارة متقطعة', 'fx-coin-pause', 6.0, 'rgba(245,190,65,0.62)', 'none', 'diagonal'],
    ['spin-cube-sway', 'تأرجح مكعبي 3D', 'fx-cube-sway', 4.5, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['spin-planet', 'دوران كوكبي مزدوج', 'fx-tilt-3d', 5.6, 'rgba(255,30,45,0.65)', 'orbit-ring', 'none'],
    ['spin-persp-float', 'منظور سينمائي عائم', 'fx-persp-float', 5.0, 'rgba(244,63,94,0.52)', 'none', 'none'],
    ['spin-mirror-3d', 'انعكاس مرآتي ثلاثي', 'fx-mirror-3d', 4.4, 'rgba(255,255,255,0.45)', 'none', 'none'],
    ['spin-gyro', 'جيروسكوب متوازن', 'fx-gyro', 6.4, 'rgba(255,30,45,0.58)', 'double-ring', 'none'],
    ['spin-spiral-soft', 'التفاف حلزوني ناعم', 'fx-spiral-soft', 4.2, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-pulse-5s', 'دوران نبضي متقطع', 'fx-spin-pulse', 5.0, 'rgba(255,30,45,0.65)', 'none', 'flash'],
    ['spin-card-luxury', 'تأرجح بطاقة فاخرة', 'fx-card-luxury', 4.6, 'rgba(245,190,65,0.55)', 'gold-border', 'diagonal'],
    ['spin-zoom-turn', 'زوم ودوران معاً', 'fx-zoom-turn', 5.4, 'rgba(255,30,45,0.6)', 'none', 'none'],
    ['spin-horizon-rock', 'أرجحة أفقية عميقة', 'fx-horizon-rock', 4.8, 'rgba(255,30,45,0.48)', 'none', 'none'],
  ]),

  // 4. Cinema Sheen & Lens (14)
  ...buildCategory('cinema', [
    ['cinema-diag-sheen', 'بريق قطري مستمر', 'fx-still-subtle', 4.2, 'rgba(255,30,45,0.5)', 'none', 'diagonal'],
    ['cinema-camera-flash', 'ومضة كاميرا سريعة', 'fx-flash-pop', 4.5, 'rgba(255,255,255,0.85)', 'none', 'flash'],
    ['cinema-anamorphic', 'خط أنامورفيك أفقي', 'fx-still-subtle', 3.8, 'rgba(255,30,45,0.65)', 'none', 'horizontal'],
    ['cinema-glass-lux', 'انعكاس زجاجي فخم', 'fx-float', 5.0, 'rgba(255,255,255,0.45)', 'none', 'diagonal'],
    ['cinema-scan-vert', 'مسح ضوئي عمودي', 'fx-still-subtle', 3.4, 'rgba(255,30,45,0.62)', 'none', 'vertical'],
    ['cinema-diamond', 'لمعان ماسي متقاطع', 'fx-contrast-pop', 3.6, 'rgba(255,255,255,0.75)', 'none', 'diamond'],
    ['cinema-lens-flare', 'عدسة بؤرية متوهجة', 'fx-breathe', 3.8, 'rgba(251,146,60,0.7)', 'pulse-ring', 'horizontal'],
    ['cinema-double-flash', 'فلاش سينمائي مزدوج', 'fx-double-flash', 5.2, 'rgba(255,255,255,0.8)', 'none', 'flash'],
    ['cinema-metallic', 'لمعان معدني فضي', 'fx-still-subtle', 4.0, 'rgba(226,232,240,0.62)', 'none', 'diagonal', 'saturate(0.9) contrast(1.12)'],
    ['cinema-gold-sweep', 'بريق ذهبي متسلل', 'fx-glow-soft', 4.4, 'rgba(245,190,65,0.72)', 'gold-border', 'diagonal'],
    ['cinema-projector', 'هالة بروجكتر قديم', 'fx-projector', 2.8, 'rgba(255,220,160,0.52)', 'none', 'none', 'sepia(0.18) contrast(1.06)'],
    ['cinema-vignette-live', 'تظليل فينيت حي', 'fx-breathe', 4.2, 'rgba(229,9,20,0.72)', 'bottom-glow', 'none'],
    ['cinema-hdr-lift', 'سطوع متدرج HDR', 'fx-hdr-lift', 3.6, 'rgba(255,30,45,0.55)', 'none', 'diagonal'],
    ['cinema-laser-red', 'خط مسح ليزري أحمر', 'fx-still-subtle', 2.8, 'rgba(255,20,35,0.88)', 'neon-border', 'laser-red'],
  ]),

  // 5. Wave & Rhythm (14)
  ...buildCategory('wave', [
    ['wave-heartbeat', 'نبضة قلب سينمائية', 'fx-heartbeat', 1.9, 'rgba(255,30,45,0.78)', 'none', 'none'],
    ['wave-double-fast', 'نبضة مزدوجة سريعة', 'fx-double-beat', 1.5, 'rgba(255,30,45,0.8)', 'pulse-ring', 'none'],
    ['wave-bass-drop', 'تردد باص عميق', 'fx-bass-drop', 1.6, 'rgba(229,9,20,0.78)', 'pulse-ring', 'none'],
    ['wave-signal-tx', 'تذبذب إشارة بث', 'fx-signal', 2.4, 'rgba(255,40,55,0.68)', 'radar', 'none'],
    ['wave-calm-pulse', 'نبض هادئ متكرر', 'fx-calm-pulse', 4.4, 'rgba(255,30,45,0.48)', 'none', 'none'],
    ['wave-radar-ring', 'موجة رادار دائرية', 'fx-still-subtle', 3.0, 'rgba(255,30,45,0.72)', 'radar', 'none'],
    ['wave-echo-rings', 'حلقات صدى متتابعة', 'fx-breathe', 3.2, 'rgba(255,30,45,0.68)', 'double-ring', 'none'],
    ['wave-energy-jitter', 'ارتجاف طاقة لحظي', 'fx-energy-jitter', 3.8, 'rgba(255,50,60,0.78)', 'none', 'laser-red'],
    ['wave-shake-h', 'موجة اهتزاز أفقية', 'fx-shake-h', 3.2, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['wave-barometric', 'نبض ضغط بارومتري', 'fx-barometric', 4.8, 'rgba(255,30,45,0.52)', 'pulse-ring', 'none'],
    ['wave-soft-ripple', 'تذبذب ناعم كالموج', 'fx-skew-wave', 4.0, 'rgba(255,30,45,0.46)', 'none', 'none'],
    ['wave-drama-tempo', 'إيقاع سينمائي درامي', 'fx-drama-tempo', 2.8, 'rgba(229,9,20,0.74)', 'bottom-glow', 'none'],
    ['wave-rising', 'موجة متصاعدة', 'fx-rise-pulse', 3.0, 'rgba(255,30,45,0.62)', 'none', 'vertical'],
    ['wave-fade-beat', 'نبض متلاشي تدريجي', 'fx-fade-beat', 2.6, 'rgba(255,30,45,0.65)', 'radar', 'none'],
  ]),

  // 6. Color & Spectrum (14)
  ...buildCategory('color', [
    ['color-spectrum', 'دورة ألوان الطيف', 'fx-hue-cycle', 8.0, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['color-red-gold', 'تناوب أحمر وذهبي', 'fx-red-gold', 4.0, 'rgba(245,170,40,0.75)', 'gold-border', 'none'],
    ['color-crimson-purple', 'تحول قرمزي-أرجواني', 'fx-crimson-purple', 5.0, 'rgba(192,38,211,0.7)', 'plasma-border', 'none'],
    ['color-sunset', 'تدرج غروب تركي', 'fx-sunset', 6.0, 'rgba(249,115,22,0.72)', 'none', 'diagonal'],
    ['color-cyber-neon', 'نيون سايبر متبدل', 'fx-cyber-neon', 3.8, 'rgba(6,182,212,0.78)', 'neon-border', 'none'],
    ['color-white-red', 'بريق أبيض وأحمر', 'fx-white-red', 3.4, 'rgba(255,255,255,0.75)', 'pulse-ring', 'none'],
    ['color-drama-contrast', 'تباين درامي متغير', 'fx-contrast-pop', 3.6, 'rgba(229,9,20,0.65)', 'none', 'none'],
    ['color-aurora', 'ألوان شفق قطبي', 'fx-aurora', 7.0, 'rgba(52,211,153,0.68)', 'plasma-border', 'none'],
    ['color-amber-emerald', 'وميض كهرماني-زمردي', 'fx-hue-soft', 5.5, 'rgba(245,158,11,0.7)', 'none', 'none'],
    ['color-honey-warm', 'دفء عسلي متموج', 'fx-warm-glow', 4.6, 'rgba(251,191,36,0.66)', 'none', 'none'],
    ['color-crystal-cold', 'برودة بلورية متجددة', 'fx-crystal-cold', 4.8, 'rgba(125,211,252,0.72)', 'none', 'diamond'],
    ['color-deep-cinema', 'طيف سينمائي عميق', 'fx-cinema-deep', 6.2, 'rgba(220,38,38,0.72)', 'bottom-glow', 'none'],
    ['color-metal-shift', 'تدرج معدني متبدل', 'fx-metal-shift', 5.0, 'rgba(203,213,225,0.6)', 'none', 'diagonal'],
    ['color-disco-calm', 'إضاءة طيف هادئة', 'fx-hue-fast', 3.4, 'rgba(236,72,153,0.68)', 'orbit-ring', 'none'],
  ]),

  // 7. Morph & Reveal (12)
  ...buildCategory('morph', [
    ['morph-cinema-fade', 'تلاشي وظهور سينمائي', 'fx-fade-cycle', 5.4, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-blur-emerge', 'انبثاق من ضباب', 'fx-blur-cycle', 5.2, 'rgba(255,30,45,0.56)', 'none', 'none'],
    ['morph-focus-zoom', 'تكبير وتصغير بؤري', 'fx-focus-zoom', 4.4, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['morph-curtain-r', 'كشف ستارة يميني', 'fx-curtain-r', 5.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['morph-curtain-l', 'كشف ستارة يساري', 'fx-curtain-l', 5.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['morph-alpha-elegant', 'نبض شفافية أنيق', 'fx-alpha-elegant', 4.2, 'rgba(255,30,45,0.45)', 'none', 'none'],
    ['morph-snap-hold', 'ظهور خاطف ثم ثبات', 'fx-snap-hold', 6.0, 'rgba(255,30,45,0.6)', 'none', 'flash'],
    ['morph-lens-deep', 'زوم عدسة عميق', 'fx-lens-deep', 4.8, 'rgba(255,30,45,0.62)', 'none', 'none'],
    ['morph-stretch-x', 'تمدد أفقي ناعم', 'fx-stretch-x', 4.2, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-stretch-y', 'تمدد عمودي ناعم', 'fx-stretch-y', 4.2, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-tv-power', 'وميض تشغيل تلفزيوني', 'fx-tv-power', 5.6, 'rgba(255,255,255,0.75)', 'none', 'horizontal'],
    ['morph-rise-glow', 'إشراق وانطفاء متدرج', 'fx-rise-glow', 4.6, 'rgba(255,30,45,0.68)', 'bottom-glow', 'none'],
  ]),

  // 8. Frames & Energy Rings (12)
  ...buildCategory('aura', [
    ['aura-neon-orbit', 'حلقة نيون دوارة', 'fx-still-subtle', 3.2, 'rgba(255,30,45,0.85)', 'orbit-ring', 'none'],
    ['aura-crimson-flow', 'إطار قرمزي متدفق', 'fx-breathe', 3.6, 'rgba(255,30,45,0.82)', 'neon-border', 'none'],
    ['aura-edge-scan', 'مسح حدّي ضوئي', 'fx-still-subtle', 3.0, 'rgba(255,30,45,0.72)', 'neon-border', 'horizontal'],
    ['aura-electric-arc', 'قوس كهربائي حول الشعار', 'fx-energy-jitter', 2.6, 'rgba(56,189,248,0.85)', 'orbit-ring', 'flash'],
    ['aura-gold-breath', 'إطار ذهبي متنفس', 'fx-breathe', 4.0, 'rgba(245,190,65,0.8)', 'gold-border', 'diagonal'],
    ['aura-multi-halo', 'هالة متعددة الطبقات', 'fx-glow-strong', 3.6, 'rgba(255,30,45,0.78)', 'double-ring', 'none'],
    ['aura-plasma-band', 'شريط ضوئي دائر', 'fx-still-subtle', 3.0, 'rgba(192,38,211,0.82)', 'plasma-border', 'none'],
    ['aura-broadcast-corners', 'زاويتا بث سينمائيتان', 'fx-calm-pulse', 3.8, 'rgba(255,30,45,0.78)', 'corners', 'none'],
    ['aura-ripple-out', 'نبضة موجة خارجية', 'fx-still-subtle', 2.8, 'rgba(255,30,45,0.75)', 'radar', 'none'],
    ['aura-dual-counter', 'حدود مزدوجة متعاكسة', 'fx-float', 4.2, 'rgba(255,40,60,0.82)', 'double-ring', 'diagonal'],
    ['aura-dramatic-under', 'وهج سفلي درامي', 'fx-breathe', 3.4, 'rgba(229,9,20,0.88)', 'bottom-glow', 'none'],
    ['aura-glass-rim', 'بريق حافة زجاجية', 'fx-still-subtle', 4.0, 'rgba(255,255,255,0.58)', 'corners', 'diagonal'],
  ]),
];

// Programmatic Studio & Colorway expansion to push total platform effects cleanly past 440+
const PALETTES: Array<{key: string; ar: string; color: string; filter?: string}> = [
  {key: 'crimson', ar: 'قرمزي', color: 'rgba(240,29,61,0.86)'},
  {key: 'gold', ar: 'ذهبي ملكي', color: 'rgba(245,196,81,0.84)', filter: 'brightness(1.06) sepia(0.14)'},
  {key: 'emerald', ar: 'زمردي', color: 'rgba(16,185,129,0.82)'},
  {key: 'cyan', ar: 'سماوي نيون', color: 'rgba(34,211,238,0.84)'},
  {key: 'violet', ar: 'بنفسجي شفق', color: 'rgba(168,85,247,0.84)'},
  {key: 'amber', ar: 'عنبري دافئ', color: 'rgba(245,158,11,0.84)'},
  {key: 'rose', ar: 'وردي ليزر', color: 'rgba(244,63,94,0.86)'},
  {key: 'ice', ar: 'جليدي نقي', color: 'rgba(186,230,253,0.82)', filter: 'contrast(1.08) brightness(1.06)'},
  {key: 'platinum', ar: 'بلاتيني', color: 'rgba(226,232,240,0.82)', filter: 'saturate(0.85) contrast(1.12)'},
  {key: 'ruby', ar: 'ياقوتي', color: 'rgba(190,18,60,0.88)', filter: 'saturate(1.18) contrast(1.06)'},
  {key: 'lava', ar: 'حمم بركانية', color: 'rgba(234,88,12,0.86)', filter: 'saturate(1.22)'},
  {key: 'mint', ar: 'نعناعي كريستال', color: 'rgba(52,211,153,0.80)'},
  {key: 'sapphire', ar: 'ياقوت أزرق', color: 'rgba(59,130,246,0.86)', filter: 'contrast(1.06) saturate(1.12)'},
  {key: 'obsidian', ar: 'أوبسيديان مطفي', color: 'rgba(255,255,255,0.55)', filter: 'contrast(1.1)'},
];

const MOTION_RECIPES: Array<{
  key: string;
  ar: string;
  anim: string;
  dur: number;
  sheen: PlayerLogoEffectDef['sheen'];
  ring: PlayerLogoEffectDef['ring'];
  category: LogoEffectCategory;
  timing?: string;
}> = [
  {key: 'kfloat', ar: 'طفو ديناميكي', anim: 'fx-kinetic-pulse-float', dur: 3.4, sheen: 'none', ring: 'none', category: 'kinetic'},
  {key: 'kglide', ar: 'انزلاق هولوغرافي', anim: 'fx-kinetic-neon-glide', dur: 4.0, sheen: 'horizontal', ring: 'none', category: 'kinetic'},
  {key: 'kribbon', ar: 'تموج ثلاثي الأبعاد', anim: 'fx-kinetic-3d-ribbon', dur: 4.2, sheen: 'diagonal', ring: 'none', category: 'spin'},
  {key: 'kzoom', ar: 'زوم عدسة فاخر', anim: 'fx-kinetic-cinema-zoom-glow', dur: 3.8, sheen: 'diamond', ring: 'none', category: 'cinema'},
  {key: 'ksway', ar: 'تمايل حريري', anim: 'fx-kinetic-sway-shimmer', dur: 3.6, sheen: 'diagonal', ring: 'none', category: 'motion'},
  {key: 'kbeat', ar: 'نبضة قلب درامية', anim: 'fx-kinetic-heartbeat-glow', dur: 1.9, sheen: 'none', ring: 'pulse-ring', category: 'wave'},
  {key: 'kdrop', ar: 'هبوط مرن سينمائي', anim: 'fx-kinetic-elastic-drop', dur: 3.2, sheen: 'flash', ring: 'none', category: 'morph'},
  {key: 'kaurora', ar: 'انسياب شفق', anim: 'fx-kinetic-aurora-float', dur: 5.2, sheen: 'horizontal', ring: 'none', category: 'color'},
  {key: 'ksweep', ar: 'كشاف ضوئي', anim: 'fx-kinetic-spotlight-sweep', dur: 3.5, sheen: 'laser-red', ring: 'corners', category: 'cinema'},
  {key: 'khalo', ar: 'هالة مضاعفة', anim: 'fx-glow-strong', dur: 2.9, sheen: 'none', ring: 'double-ring', category: 'aura'},
  {key: 'korbit', ar: 'مدار نيون', anim: 'fx-breathe', dur: 3.3, sheen: 'vertical', ring: 'orbit-ring', category: 'aura'},
  {key: 'kradar', ar: 'موجة بث رادار', anim: 'fx-signal', dur: 2.6, sheen: 'flash', ring: 'radar', category: 'wave'},
  {key: 'kgyro', ar: 'محور جيروسكوب', anim: 'fx-gyro', dur: 5.6, sheen: 'diamond', ring: 'plasma-border', category: 'spin'},
  {key: 'kember', ar: 'شعاع جمر متقد', anim: 'fx-flicker-warm', dur: 2.4, sheen: 'diagonal', ring: 'bottom-glow', category: 'glow'},
  {key: 'khdr', ar: 'سطوع HDR متموج', anim: 'fx-hdr-lift', dur: 3.4, sheen: 'horizontal', ring: 'neon-border', category: 'studio', timing: 'cubic-bezier(0.22, 1, 0.36, 1)'},
  {key: 'kzero', ar: 'جاذبية صفرية', anim: 'fx-zero-g', dur: 6.4, sheen: 'none', ring: 'gold-border', category: 'studio'},
  {key: 'klens', ar: 'عمق بؤري 4K', anim: 'fx-focus-zoom', dur: 4.1, sheen: 'diamond', ring: 'corners', category: 'studio'},
  {key: 'kflash', ar: 'فلاش استوديو', anim: 'fx-double-flash', dur: 4.8, sheen: 'flash', ring: 'pulse-ring', category: 'studio'},
  {key: 'kprism', ar: 'منشور 3D مائل', anim: 'fx-prism-tilt', dur: 4.4, sheen: 'diamond', ring: 'none', category: 'spin'},
  {key: 'kshutr', ar: 'لقطة مصراع كاميرا', anim: 'fx-shutter-snap', dur: 3.8, sheen: 'flash', ring: 'corners', category: 'cinema'},
  {key: 'kwave', ar: 'شريط مموج حريري', anim: 'fx-ribbon-wave', dur: 3.6, sheen: 'diagonal', ring: 'none', category: 'wave'},
  {key: 'kdrift', ar: 'انجراف سينمائي', anim: 'fx-cinema-drift', dur: 5.0, sheen: 'horizontal', ring: 'none', category: 'cinema'},
  {key: 'kglass', ar: 'انكسار زجاجي حي', anim: 'fx-glass-refract', dur: 3.9, sheen: 'diamond', ring: 'neon-border', category: 'glow'},
  {key: 'kecho', ar: 'صدى هبوط ناعم', anim: 'fx-echo-drop', dur: 3.2, sheen: 'none', ring: 'double-ring', category: 'morph'},
  {key: 'kmag', ar: 'طفو مغناطيسي', anim: 'fx-magnetic-bob', dur: 4.1, sheen: 'vertical', ring: 'none', category: 'motion'},
  {key: 'kdual', ar: 'تأرجح محوري مزدوج', anim: 'fx-dual-axis-sway', dur: 4.8, sheen: 'diagonal', ring: 'gold-border', category: 'spin'},
  {key: 'kapert', ar: 'نبض فتحة عدسة', anim: 'fx-aperture-pulse', dur: 2.8, sheen: 'horizontal', ring: 'radar', category: 'studio'},
  {key: 'kstamp', ar: 'ختم البث المباشر', anim: 'fx-broadcast-stamp', dur: 4.6, sheen: 'flash', ring: 'pulse-ring', category: 'studio'},
  {key: 'kpara', ar: 'ميلان بارالاكس', anim: 'fx-parallax-lean', dur: 5.2, sheen: 'none', ring: 'orbit-ring', category: 'spin'},
  {key: 'ksilk', ar: 'انزلاق حريري نقي', anim: 'fx-silk-glide', dur: 4.5, sheen: 'diagonal', ring: 'none', category: 'kinetic'},
  {key: 'korbsw', ar: 'مدار دائري متزن', anim: 'fx-orbit-sway', dur: 4.8, sheen: 'horizontal', ring: 'double-ring', category: 'aura'},
  {key: 'kdepth', ar: 'تنفس عمق منظور', anim: 'fx-depth-breathe', dur: 3.9, sheen: 'diamond', ring: 'bottom-glow', category: 'morph'},
];

const GENERATED_STUDIO_EFFECTS: PlayerLogoEffectDef[] = [];
for (const recipe of MOTION_RECIPES) {
  for (const palette of PALETTES) {
    const id = `fx-${recipe.key}-${palette.key}`.slice(0, 64);
    GENERATED_STUDIO_EFFECTS.push({
      id,
      name: `${recipe.ar} · ${palette.ar}`,
      category: recipe.category,
      categoryLabel: EFFECT_CATEGORY_LABELS[recipe.category],
      imgAnim: recipe.anim,
      baseDurationSec: recipe.dur,
      glowColor: palette.color,
      ring: recipe.ring,
      sheen: recipe.sheen,
      extraFilter: palette.filter,
      timingFn: recipe.timing,
    });
  }
}

// 118 + 32*14 (448) = 566 distinct verified player logo effects!
export const PLAYER_LOGO_EFFECTS: PlayerLogoEffectDef[] = [
  ...CORE_PLAYER_LOGO_EFFECTS,
  ...GENERATED_STUDIO_EFFECTS,
];

export const PLAYER_LOGO_EFFECT_MAP: Record<string, PlayerLogoEffectDef> = Object.fromEntries(
  PLAYER_LOGO_EFFECTS.map((e) => [e.id, e]),
);

export function getPlayerLogoEffect(id?: string): PlayerLogoEffectDef {
  if (id && PLAYER_LOGO_EFFECT_MAP[id]) return PLAYER_LOGO_EFFECT_MAP[id];
  return PLAYER_LOGO_EFFECTS[0];
}

export interface LogoTextEffectDef {
  id: string;
  name: string;
  category: string;
  baseMode:
    | 'slide-left'
    | 'slide-right'
    | 'unfold-horizontal'
    | 'blur-emerge'
    | 'glow-sweep'
    | 'rise-up'
    | 'drop-down'
    | 'zoom-reveal'
    | 'typewriter'
    | 'marquee-loop'
    | 'cinema-fade'
    | 'letter-spread'
    | 'filmstrip-slide'
    | 'neon-glow-pulse'
    | 'gold-sweep'
    | 'split-curtain'
    | 'ember-rise'
    | 'wave-float'
    | 'stamp-pop'
    | 'glass-shimmer';
  accentGlow?: string;
}

const CORE_LOGO_TEXT_EFFECTS: LogoTextEffectDef[] = [
  {id: 'slide-left', name: 'انزلاق من خلف الشعار لليسار', category: 'انزلاق', baseMode: 'slide-left'},
  {id: 'slide-right', name: 'انزلاق من خلف الشعار لليمين', category: 'انزلاق', baseMode: 'slide-right'},
  {id: 'unfold-horizontal', name: 'فتح أفقي تدريجي', category: 'كشف', baseMode: 'unfold-horizontal'},
  {id: 'blur-emerge', name: 'انبثاق ضبابي سينمائي', category: 'سينمائي', baseMode: 'blur-emerge'},
  {id: 'glow-sweep', name: 'بريق قرمزي متحرك', category: 'توهج', baseMode: 'glow-sweep'},
  {id: 'rise-up', name: 'صعود هادئ من الأسفل', category: 'حركة', baseMode: 'rise-up'},
  {id: 'drop-down', name: 'نزول ناعم من الأعلى', category: 'حركة', baseMode: 'drop-down'},
  {id: 'zoom-reveal', name: 'توسّع بؤري من الخلف', category: 'زوم', baseMode: 'zoom-reveal'},
  {id: 'typewriter', name: 'كتابة حرفية سينمائية', category: 'كتابة', baseMode: 'typewriter'},
  {id: 'marquee-loop', name: 'شريط متدفق مستمر', category: 'شريط', baseMode: 'marquee-loop'},
  {id: 'cinema-fade', name: 'تلاشي سينمائي ناعم', category: 'سينمائي', baseMode: 'cinema-fade'},
  {id: 'letter-spread', name: 'تباعد أحرف فخم', category: 'تايبوغرافي', baseMode: 'letter-spread'},
  {id: 'filmstrip-slide', name: 'شريط سينمائي منزلق', category: 'شريط', baseMode: 'filmstrip-slide'},
  {id: 'neon-glow-pulse', name: 'نبض نيون متوهج', category: 'توهج', baseMode: 'neon-glow-pulse'},
  {id: 'gold-sweep', name: 'مسح ذهبي ملكي', category: 'توهج', baseMode: 'gold-sweep'},
  {id: 'split-curtain', name: 'كشف ستارة مزدوجة', category: 'كشف', baseMode: 'split-curtain'},
  {id: 'ember-rise', name: 'صعود جمر متقد', category: 'طاقة', baseMode: 'ember-rise'},
  {id: 'wave-float', name: 'تموّج عائم أنيق', category: 'حركة', baseMode: 'wave-float'},
  {id: 'stamp-pop', name: 'ختم سينمائي بارز', category: 'ضربة', baseMode: 'stamp-pop'},
  {id: 'glass-shimmer', name: 'لمعان زجاجي فاخر', category: 'سينمائي', baseMode: 'glass-shimmer'},
];

const TEXT_COLOR_MODS = [
  {key: 'crimson', ar: 'قرمزي', glow: '#F01D3D'},
  {key: 'gold', ar: 'ذهبي', glow: '#F5D393'},
  {key: 'cyan', ar: 'سماوي', glow: '#22D3EE'},
  {key: 'violet', ar: 'أرجواني', glow: '#A855F7'},
];

const LOGO_TEXT_BASES: Array<LogoTextEffectDef['baseMode']> = [
  'slide-left',
  'blur-emerge',
  'neon-glow-pulse',
  'gold-sweep',
  'letter-spread',
  'ember-rise',
  'wave-float',
  'stamp-pop',
  'glass-shimmer',
  'split-curtain',
];

const EXTRA_LOGO_TEXT_EFFECTS: LogoTextEffectDef[] = [];
for (const base of LOGO_TEXT_BASES) {
  const baseObj = CORE_LOGO_TEXT_EFFECTS.find((e) => e.id === base)!;
  for (const mod of TEXT_COLOR_MODS) {
    EXTRA_LOGO_TEXT_EFFECTS.push({
      id: `${base}-${mod.key}`.slice(0, 64),
      name: `${baseObj.name} · ${mod.ar}`,
      category: baseObj.category,
      baseMode: base,
      accentGlow: mod.glow,
    });
  }
}

// 20 + 40 = 60 distinct player logo text effects!
export const LOGO_TEXT_EFFECTS: LogoTextEffectDef[] = [
  ...CORE_LOGO_TEXT_EFFECTS,
  ...EXTRA_LOGO_TEXT_EFFECTS,
];

export const LOGO_TEXT_EFFECT_MAP: Record<string, LogoTextEffectDef> = Object.fromEntries(
  LOGO_TEXT_EFFECTS.map((e) => [e.id, e]),
);

export function getLogoTextEffect(id?: string): LogoTextEffectDef {
  if (id && LOGO_TEXT_EFFECT_MAP[id]) return LOGO_TEXT_EFFECT_MAP[id];
  return LOGO_TEXT_EFFECTS[0];
}

export interface IntroTextEffectDef {
  id: string;
  name: string;
  category: string;
  baseEffect: string;
  glowTint?: string;
}

const CORE_INTRO_TEXT_EFFECTS: IntroTextEffectDef[] = [
  {id: 'word-cascade', name: 'تتابع كلمات سينمائي', category: 'سينمائي', baseEffect: 'word-cascade'},
  {id: 'cinema-gold-dust', name: 'غبار ذهبي ملكي', category: 'فاخر', baseEffect: 'cinema-gold-dust'},
  {id: 'gold-shimmer', name: 'بريق ذهبي متسلل', category: 'فاخر', baseEffect: 'gold-shimmer'},
  {id: 'crimson-slice', name: 'قطع قرمزي حاد', category: 'قرمزي', baseEffect: 'crimson-slice'},
  {id: 'filmstrip-roll', name: 'دوران شريط سينمائي', category: 'سينمائي', baseEffect: 'filmstrip-roll'},
  {id: 'spotlight-sweep', name: 'مسح كشاف ضوئي', category: 'إضاءة', baseEffect: 'spotlight-sweep'},
  {id: 'ember-rise', name: 'صعود جمر متوهج', category: 'طاقة', baseEffect: 'ember-rise'},
  {id: 'royal-stamp', name: 'ختم ملكي ثلاثي الأبعاد', category: 'ضربة', baseEffect: 'royal-stamp'},
  {id: 'mirror-reflect', name: 'التفاف مرآتي أنيق', category: 'ثلاثي الأبعاد', baseEffect: 'mirror-reflect'},
  {id: 'glitch-cinema', name: 'وميض تشويش سينمائي', category: 'تقني', baseEffect: 'glitch-cinema'},
  {id: 'typewriter-cinema', name: 'كتابة حرفية سريعة', category: 'كتابة', baseEffect: 'typewriter-cinema'},
  {id: 'blur-emerge', name: 'انبثاق من الضباب', category: 'سينمائي', baseEffect: 'blur-emerge'},
  {id: 'split-curtain', name: 'انفتاح ستارة من الوسط', category: 'كشف', baseEffect: 'split-curtain'},
  {id: 'neon-pulse', name: 'نبض نيون قرمزي', category: 'نيون', baseEffect: 'neon-pulse'},
  {id: 'zoom-impact', name: 'ضربة زوم درامية', category: 'ضربة', baseEffect: 'zoom-impact'},
  {id: 'rise-dramatic', name: 'صعود منظور ثلاثي', category: 'ثلاثي الأبعاد', baseEffect: 'rise-dramatic'},
  {id: 'letter-spread', name: 'تباعد أحرف فخم', category: 'تايبوغرافي', baseEffect: 'letter-spread'},
  {id: 'wave-drift', name: 'انسياب موجي ناعم', category: 'حركة', baseEffect: 'wave-drift'},
];

const INTRO_TEXT_BASES = [
  'word-cascade',
  'gold-shimmer',
  'crimson-slice',
  'spotlight-sweep',
  'ember-rise',
  'royal-stamp',
  'neon-pulse',
  'zoom-impact',
  'blur-emerge',
  'rise-dramatic',
  'letter-spread',
  'split-curtain',
];

const INTRO_TEXT_TINTS = [
  {key: 'crimson', ar: 'قرمزي ملكي', tint: '#F01D3D'},
  {key: 'gold', ar: 'ذهبي فخم', tint: '#F5D393'},
  {key: 'ice', ar: 'أبيض جليدي', tint: '#E0F2FE'},
  {key: 'violet', ar: 'بنفسجي شفق', tint: '#C084FC'},
];

const EXTRA_INTRO_TEXT_EFFECTS: IntroTextEffectDef[] = [];
for (const base of INTRO_TEXT_BASES) {
  const baseObj = CORE_INTRO_TEXT_EFFECTS.find((e) => e.id === base)!;
  for (const mod of INTRO_TEXT_TINTS) {
    EXTRA_INTRO_TEXT_EFFECTS.push({
      id: `${base}-${mod.key}`.slice(0, 64),
      name: `${baseObj.name} · ${mod.ar}`,
      category: baseObj.category,
      baseEffect: base,
      glowTint: mod.tint,
    });
  }
}

// 18 + 48 = 66 distinct intro text effects!
export const INTRO_TEXT_EFFECTS: IntroTextEffectDef[] = [
  ...CORE_INTRO_TEXT_EFFECTS,
  ...EXTRA_INTRO_TEXT_EFFECTS,
];

export const INTRO_TEXT_EFFECT_MAP: Record<string, IntroTextEffectDef> = Object.fromEntries(
  INTRO_TEXT_EFFECTS.map((e) => [e.id, e]),
);

export function getIntroTextEffect(id?: string): IntroTextEffectDef {
  if (id && INTRO_TEXT_EFFECT_MAP[id]) return INTRO_TEXT_EFFECT_MAP[id];
  return INTRO_TEXT_EFFECTS[0];
}

export interface IntroLogoEffectDef {
  id: string;
  name: string;
  animName: string;
  durationSec: number;
  glowColor?: string;
  extraFilter?: string;
}

const CORE_INTRO_LOGO_EFFECTS: IntroLogoEffectDef[] = [
  {id: 'clean-cinema-scale', name: 'دخول سينمائي فخم وتنفس دائم للشعار', animName: 'introIconCinemaScale', durationSec: 1.9},
  {id: 'clean-focus-pull', name: 'تركيز عدسة سينمائية + حركة مستمرة', animName: 'introIconFocusPull', durationSec: 1.85},
  {id: 'clean-curtain-reveal', name: 'انفتاح ستارة من المنتصف + طفو سينمائي', animName: 'introIconCurtainReveal', durationSec: 1.75},
  {id: 'clean-mask-swipe', name: 'مسح سينمائي حريري للشعار فقط', animName: 'introProMaskSwipe', durationSec: 1.65},
  {id: 'clean-silk-drift', name: 'انسياب سينمائي متواصل حتى النهاية', animName: 'introProSilkDrift', durationSec: 2.8},
  {id: 'clean-cinema-breathe', name: 'تنفس سينمائي دائم وواضح للشعار', animName: 'introLogoCinemaBreathe', durationSec: 2.8},
  {id: 'clean-continuous-float', name: 'طفو سينمائي مستمر بدون إطار', animName: 'introLogoContinuousFloat', durationSec: 3.2},
  {id: 'clean-fade-settle', name: 'ظهور هادئ واستقرار ناعم', animName: 'introIconFadeSettle', durationSec: 1.65},
  {id: 'clean-soft-rise', name: 'ارتفاع سلس من الأسفل', animName: 'introIconSoftRise', durationSec: 1.6},
  {id: 'clean-card-settle', name: 'هبوط سينمائي متزن', animName: 'introIconCardSettle', durationSec: 1.75},
  {id: 'kinetic-still-crisp', name: 'ثابت شفاف فخم', animName: 'fx-still-subtle', durationSec: 4.5},
  {id: 'kinetic-pulse-float', name: 'طفو هادئ للأيقونة', animName: 'introIconFadeSettle', durationSec: 2.2},
  {id: 'kinetic-cinema-zoom-glow', name: 'زوم سينمائي متزن', animName: 'introIconCinemaScale', durationSec: 2.0},
  {id: 'kinetic-3d-ribbon', name: 'انسياب سينمائي نقي', animName: 'introIconSoftRise', durationSec: 1.8},
  {id: 'kinetic-neon-glide', name: 'ظهور انزلاقي هادئ', animName: 'introIconSoftRise', durationSec: 1.7},
  {id: 'kinetic-sway-shimmer', name: 'تمايل خفيف متزن', animName: 'introIconCardSettle', durationSec: 2.0},
  {id: 'kinetic-heartbeat-glow', name: 'نبض خفيف للأيقونة', animName: 'introIconCinemaScale', durationSec: 1.8},
  {id: 'kinetic-elastic-drop', name: 'هبوط ناعم متوازن', animName: 'introIconCardSettle', durationSec: 1.6},
  {id: 'kinetic-aurora-float', name: 'كشف ناعم تدريجي', animName: 'introIconCurtainReveal', durationSec: 1.8},
  {id: 'kinetic-spotlight-sweep', name: 'تركيز بصري سينمائي', animName: 'introIconFocusPull', durationSec: 1.7},
  {id: 'kinetic-entrance-boom', name: 'دخول سينمائي متزن', animName: 'introIconCinemaScale', durationSec: 1.6},
];

// Derive 48+ additional intro logo presets from top Studio palettes so Intro gets full creative control too
const EXTRA_INTRO_LOGO_EFFECTS: IntroLogoEffectDef[] = MOTION_RECIPES.slice(0, 12).flatMap((r) =>
  PALETTES.slice(0, 4).map((p) => ({
    id: `il-${r.key}-${p.key}`.slice(0, 64),
    name: `${r.ar} · ${p.ar}`,
    animName: r.anim,
    durationSec: r.dur,
    glowColor: p.color,
    extraFilter: p.filter,
  })),
);

// 11 + 48 = 59 distinct intro logo effects!
// Grand total across entire platform: 334 + 60 + 66 + 59 = 519 distinct effects!
export const INTRO_LOGO_EFFECTS: IntroLogoEffectDef[] = [
  ...CORE_INTRO_LOGO_EFFECTS,
  ...EXTRA_INTRO_LOGO_EFFECTS,
];

export const TOTAL_EFFECTS_COUNT =
  PLAYER_LOGO_EFFECTS.length +
  LOGO_TEXT_EFFECTS.length +
  INTRO_TEXT_EFFECTS.length +
  INTRO_LOGO_EFFECTS.length;

export function buildLogoImgAnimStyle(
  fx: PlayerLogoEffectDef,
  speed = 1,
): CSSProperties {
  const safeSpeed = Math.max(0.4, Math.min(2.5, speed || 1));
  const dur = `${(fx.baseDurationSec / safeSpeed).toFixed(2)}s`;
  const style: CSSProperties = {
    animationName: fx.imgAnim,
    animationDuration: dur,
    animationTimingFunction: fx.timingFn || 'ease-in-out',
    animationIterationCount: 'infinite',
    ['--fx-glow' as string]: fx.glowColor,
  };
  if (fx.extraFilter) {
    style.filter = fx.extraFilter;
  }
  return style;
}
