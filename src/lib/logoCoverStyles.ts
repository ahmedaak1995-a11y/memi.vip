export type LogoCoverStyleId =
  | 'obsidian-gold'
  | 'velvet-cinema'
  | 'liquid-glass'
  | 'neon-ember'
  | 'metallic-chrome'
  | 'film-strip'
  | 'royal-badge'
  | 'prism-aurora'
  | 'minimal-matte'
  | 'spotlight-sweep'
  | 'carbon-gold'
  | 'crystal-pulse';

export interface LogoCoverStyleDef {
  id: LogoCoverStyleId;
  name: string;
  subtitle: string;
  /** Opaque base plate classes (must fully block underlying Shooflive / shoof.vip watermarks) */
  plateStyle: {
    background: string;
    borderColor: string;
    boxShadow: string;
    borderRadius: string;
    borderWidth?: string;
    borderStyle?: string;
  };
  /** Sheen / overlay visual layer */
  overlayKind: 'gold-sheen' | 'spotlight' | 'film-perf' | 'aurora' | 'double-border' | 'carbon' | 'pulse' | 'chrome' | 'none';
  sheenColor: string;
  phraseColor: string;
  logoAnimClass: string;
}

export const DEFAULT_COVER_PHRASES = [
  'حصرياً على ميمي',
  'مشاهدة ممتعة',
  'بث عالي الجودة HD',
  'بدون إعلانات مزعجة',
  'تجربة سينمائية ملكية',
  'أقوى الدراما والأفلام',
  'تابع كل جديد على ميمي',
];

export type CoverTextEffectId =
  | 'cinema-rise'
  | 'typewriter-mask'
  | 'gold-shimmer'
  | 'blur-focus'
  | 'split-curtain'
  | 'letter-expand'
  | 'neon-glow'
  | 'flip-reveal';

export interface CoverTextEffectDef {
  id: CoverTextEffectId;
  name: string;
  className: string;
}

export const COVER_TEXT_EFFECTS: CoverTextEffectDef[] = [
  {id: 'cinema-rise', name: 'صعود سينمائي ناعم', className: 'wm-ktx-cinema-rise'},
  {id: 'typewriter-mask', name: 'كشف كتابي إذاعي', className: 'wm-ktx-typewriter'},
  {id: 'gold-shimmer', name: 'لمعة ذهبية عابرة', className: 'wm-ktx-gold-shimmer'},
  {id: 'blur-focus', name: 'تركيز عدسة سينمائية', className: 'wm-ktx-blur-focus'},
  {id: 'split-curtain', name: 'فتح ستارة من المنتصف', className: 'wm-ktx-split-curtain'},
  {id: 'letter-expand', name: 'امتداد حروفي ملكي', className: 'wm-ktx-letter-expand'},
  {id: 'neon-glow', name: 'نبض ضوئي كهرماني', className: 'wm-ktx-neon-glow'},
  {id: 'flip-reveal', name: 'دوران ثلاثي الأبعاد', className: 'wm-ktx-flip-reveal'},
];

export function getCoverTextEffectByIndex(index: number): CoverTextEffectDef {
  return COVER_TEXT_EFFECTS[Math.abs(index) % COVER_TEXT_EFFECTS.length];
}

export const LOGO_COVER_STYLES: LogoCoverStyleDef[] = [
  {
    id: 'obsidian-gold',
    name: 'بث ميمي الملكي HD',
    subtitle: 'ياقوتي داكن فاخر بإطار ذهبي ومعدني',
    plateStyle: {
      background: 'radial-gradient(ellipse at 50% 42%, #2c0910 0%, #100508 58%, #050508 100%)',
      borderColor: 'rgba(229, 169, 60, 0.52)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.94), inset 0 1px 0 rgba(255,224,150,0.28), inset 0 0 16px rgba(185,28,28,0.22)',
      borderRadius: '8px',
    },
    overlayKind: 'gold-sheen',
    sheenColor: 'rgba(248, 214, 134, 0.48)',
    phraseColor: '#fae4a8',
    logoAnimClass: 'wm-cover-logo-float',
  },
  {
    id: 'velvet-cinema',
    name: 'مخمل قرمزي تلفزيوني',
    subtitle: 'تدرج دافئ يطابق شعار القناة',
    plateStyle: {
      background: 'linear-gradient(145deg, #2a0a0f 0%, #090507 52%, #1d0c09 100%)',
      borderColor: 'rgba(220, 140, 82, 0.5)',
      boxShadow: '0 8px 22px rgba(0,0,0,0.94), inset 0 0 16px rgba(185,28,28,0.24)',
      borderRadius: '8px',
    },
    overlayKind: 'gold-sheen',
    sheenColor: 'rgba(240, 180, 110, 0.4)',
    phraseColor: '#f8d9ba',
    logoAnimClass: 'wm-cover-logo-breathe',
  },
  {
    id: 'liquid-glass',
    name: 'زجاج سائل داكن',
    subtitle: 'ملمس ناعم مع انعكاس جانبي',
    plateStyle: {
      background: 'linear-gradient(160deg, #181c26 0%, #08090f 60%, #10141e 100%)',
      borderColor: 'rgba(255, 255, 255, 0.22)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.88), inset 0 1px 0 rgba(255,255,255,0.22)',
      borderRadius: '10px',
    },
    overlayKind: 'chrome',
    sheenColor: 'rgba(255, 255, 255, 0.34)',
    phraseColor: '#f4f6fb',
    logoAnimClass: 'wm-cover-logo-float',
  },
  {
    id: 'neon-ember',
    name: 'وهج كهرماني نابض',
    subtitle: 'حافة مضيئة بإيقاع سينمائي',
    plateStyle: {
      background: 'radial-gradient(circle at 50% 50%, #241806 0%, #080706 82%)',
      borderColor: 'rgba(245, 178, 56, 0.65)',
      boxShadow: '0 0 18px rgba(229,169,60,0.34), inset 0 0 12px rgba(229,169,60,0.14)',
      borderRadius: '8px',
    },
    overlayKind: 'pulse',
    sheenColor: 'rgba(251, 200, 96, 0.5)',
    phraseColor: '#ffe3a3',
    logoAnimClass: 'wm-cover-logo-pulse',
  },
  {
    id: 'metallic-chrome',
    name: 'معدن مصقول',
    subtitle: 'تدرج بلاتيني مع لمعة عابرة',
    plateStyle: {
      background: 'linear-gradient(135deg, #22262e 0%, #0a0b0e 45%, #1d2027 100%)',
      borderColor: 'rgba(220, 226, 236, 0.34)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.92), inset 0 1px 1px rgba(255,255,255,0.22)',
      borderRadius: '6px',
    },
    overlayKind: 'chrome',
    sheenColor: 'rgba(240, 244, 255, 0.44)',
    phraseColor: '#e5ebf5',
    logoAnimClass: 'wm-cover-logo-sway',
  },
  {
    id: 'film-strip',
    name: 'شريط سينمائي كلاسيكي',
    subtitle: 'إطار فيلم محفور بلمسة ذهبية',
    plateStyle: {
      background: 'linear-gradient(180deg, #111013 0%, #060608 50%, #111013 100%)',
      borderColor: 'rgba(229, 180, 92, 0.32)',
      boxShadow: '0 6px 20px rgba(0,0,0,0.95)',
      borderRadius: '5px',
    },
    overlayKind: 'film-perf',
    sheenColor: 'rgba(229, 180, 92, 0.28)',
    phraseColor: '#f5d999',
    logoAnimClass: 'wm-cover-logo-breathe',
  },
  {
    id: 'royal-badge',
    name: 'وسام ملكي مزدوج',
    subtitle: 'حدود مزدوجة دقيقة كالتوقيع الرسمي',
    plateStyle: {
      background: 'radial-gradient(ellipse at center, #1b1710 0%, #070709 80%)',
      borderColor: 'rgba(242, 196, 108, 0.52)',
      boxShadow: '0 6px 22px rgba(0,0,0,0.94), inset 0 0 0 2px rgba(242,196,108,0.14)',
      borderRadius: '9px',
    },
    overlayKind: 'double-border',
    sheenColor: 'rgba(245, 214, 138, 0.36)',
    phraseColor: '#fbe4ad',
    logoAnimClass: 'wm-cover-logo-float',
  },
  {
    id: 'prism-aurora',
    name: 'طيف ضوئي سينمائي',
    subtitle: 'إضاءة خافتة متدرجة هادئة',
    plateStyle: {
      background: 'linear-gradient(125deg, #0d1522 0%, #09080f 48%, #1e140c 100%)',
      borderColor: 'rgba(196, 180, 145, 0.36)',
      boxShadow: '0 6px 22px rgba(0,0,0,0.92), inset 0 1px 0 rgba(255,255,255,0.14)',
      borderRadius: '8px',
    },
    overlayKind: 'aurora',
    sheenColor: 'rgba(180, 215, 255, 0.26)',
    phraseColor: '#f3ebd8',
    logoAnimClass: 'wm-cover-logo-sway',
  },
  {
    id: 'minimal-matte',
    name: 'أسود مطفي هادئ',
    subtitle: 'بدون تشتيت · يندمج تماماً بالمشهد',
    plateStyle: {
      background: '#050507',
      borderColor: 'rgba(255, 255, 255, 0.08)',
      boxShadow: '0 4px 14px rgba(0,0,0,0.88)',
      borderRadius: '6px',
    },
    overlayKind: 'none',
    sheenColor: 'transparent',
    phraseColor: '#e8e4dc',
    logoAnimClass: 'wm-cover-logo-breathe',
  },
  {
    id: 'spotlight-sweep',
    name: 'كاشف مسرحي دوّار',
    subtitle: 'حزمة ضوء ذهبية تلف بهدوء',
    plateStyle: {
      background: 'radial-gradient(ellipse at 50% 50%, #161412 0%, #060609 78%)',
      borderColor: 'rgba(229, 169, 60, 0.4)',
      boxShadow: '0 6px 20px rgba(0,0,0,0.92)',
      borderRadius: '8px',
    },
    overlayKind: 'spotlight',
    sheenColor: 'rgba(248, 214, 134, 0.42)',
    phraseColor: '#fae2a6',
    logoAnimClass: 'wm-cover-logo-float',
  },
  {
    id: 'carbon-gold',
    name: 'ألياف كربون ذهبية',
    subtitle: 'ملمس هندسي داكن بلمعة فخمة',
    plateStyle: {
      background:
        'repeating-linear-gradient(135deg, #0b0c10 0px, #0b0c10 4px, #12141a 4px, #12141a 8px)',
      borderColor: 'rgba(223, 167, 71, 0.38)',
      boxShadow: '0 6px 20px rgba(0,0,0,0.94), inset 0 1px 0 rgba(223,167,71,0.18)',
      borderRadius: '6px',
    },
    overlayKind: 'carbon',
    sheenColor: 'rgba(223, 167, 71, 0.34)',
    phraseColor: '#f3d38e',
    logoAnimClass: 'wm-cover-logo-pulse',
  },
  {
    id: 'crystal-pulse',
    name: 'كريستال داكن نابض',
    subtitle: 'عمق زمردي-ذهبي خافت بلمسة عصرية',
    plateStyle: {
      background: 'linear-gradient(140deg, #0b1615 0%, #07080c 55%, #17120a 100%)',
      borderColor: 'rgba(130, 212, 188, 0.36)',
      boxShadow: '0 6px 20px rgba(0,0,0,0.92), inset 0 0 12px rgba(130,212,188,0.1)',
      borderRadius: '9px',
    },
    overlayKind: 'pulse',
    sheenColor: 'rgba(165, 232, 212, 0.32)',
    phraseColor: '#dff7ee',
    logoAnimClass: 'wm-cover-logo-sway',
  },
];

export function getLogoCoverStyle(id?: string): LogoCoverStyleDef {
  return (
    LOGO_COVER_STYLES.find((s) => s.id === id) ||
    LOGO_COVER_STYLES[0]
  );
}
