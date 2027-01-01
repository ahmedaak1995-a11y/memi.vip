export type DeviceDownloadPlatform = 'mobile' | 'tablet' | 'tv';

export interface DownloadInstallStep {
  num: string;
  title: string;
  detail: string;
}

export interface DownloadDeviceConfig {
  enabled: boolean;
  title: string;
  shortLabel: string;
  subtitle: string;
  actionLabel: string;
  compatibility: string;
  steps: DownloadInstallStep[];
}

export interface DownloadHighlightItem {
  title: string;
  desc: string;
}

export interface DownloadPageConfig {
  enabled: boolean;
  showInHeader: boolean;
  badgeText: string;
  pageTitle: string;
  pageSubtitle: string;
  heroTitle: string;
  heroDescription: string;
  ctaLabel: string;
  secondaryCtaLabel: string;
  metaStrip: string;
  showCounter: boolean;
  counterLabel: string;
  showPlatformCounts: boolean;
  showShowcaseImage: boolean;
  showcaseImageUrl: string;
  showInstallGuide: boolean;
  showHighlights: boolean;
  showDownloadNotice: boolean;
  downloadNoticeText: string;
  devices: Record<DeviceDownloadPlatform, DownloadDeviceConfig>;
  highlights: DownloadHighlightItem[];
}

export const DEFAULT_DOWNLOAD_PAGE_CONFIG: DownloadPageConfig = {
  enabled: true,
  showInHeader: true,
  badgeText: 'الإصدار الرسمي المعتمد',
  pageTitle: 'تحميل تطبيق ميمي',
  pageSubtitle: 'نسخة رسمية موحدة للموبايل والتابلت وشاشات أندرويد تي في',
  heroTitle: 'تطبيق ميمي على جميع شاشاتك',
  heroDescription:
    'شاهد أحدث المسلسلات والأفلام بجودة عالية وسرعة تشغيل فائقة على هاتفك، التابلت، أو شاشة أندرويد تي في من خلال رابط رسمي واحد ومباشر.',
  ctaLabel: 'تحميل التطبيق الآن',
  secondaryCtaLabel: 'اختر نوع جهازك',
  metaStrip: 'رابط مباشر ومحمي · بدون إعلانات مزعجة · تحديث تلقائي للمكتبة · حجم خفيف',
  showCounter: true,
  counterLabel: 'عملية تحميل نشطة عبر الموبايل والتابلت وأندرويد تي في',
  showPlatformCounts: true,
  showShowcaseImage: true,
  showcaseImageUrl: '',
  showInstallGuide: true,
  showHighlights: true,
  showDownloadNotice: true,
  downloadNoticeText:
    'بدأ تحميل التطبيق الآن. إذا لم يبدأ التنزيل تلقائياً اضغط مرة أخرى على أيقونة الجهاز بالأسفل.',
  devices: {
    mobile: {
      enabled: true,
      title: 'أندرويد موبايل',
      shortLabel: 'الموبايل',
      subtitle: 'تصميم خفيف وسريع يناسب الهواتف الذكية مع تحكم كامل باللمس ومشاهدة فورية.',
      actionLabel: 'تحميل للهاتف',
      compatibility: 'Android 7.0+ · جميع الهواتف',
      steps: [
        {
          num: '01',
          title: 'تحميل حزمة التطبيق الرسمية',
          detail: 'اضغط على أيقونة أندرويد موبايل ليبدأ تنزيل ملف التطبيق مباشرة من خوادمنا.',
        },
        {
          num: '02',
          title: 'السماح بالتثبيت من المتصفح',
          detail: 'عند فتح الملف، فعّل خيار السماح بتثبيت التطبيقات من هذا المصدر إذا طلب الهاتف ذلك.',
        },
        {
          num: '03',
          title: 'التشغيل الفوري والمشاهدة',
          detail: 'افتح تطبيق ميمي واستمتع بأحدث المسلسلات والأفلام مع التحديث التلقائي للمكتبة.',
        },
      ],
    },
    tablet: {
      enabled: true,
      title: 'التابلت والأجهزة اللوحية',
      shortLabel: 'التابلت',
      subtitle: 'واجهة عريضة متكيفة تستغل كامل مساحة الشاشة لتجربة سينمائية أوضح أثناء التنقل.',
      actionLabel: 'تحميل للتابلت',
      compatibility: 'Android Tablets · شاشات كبيرة',
      steps: [
        {
          num: '01',
          title: 'تنزيل النسخة الموحدة',
          detail: 'اضغط على أيقونة التابلت لتنزيل نفس النسخة المتوافقة تلقائياً مع دقة الأجهزة اللوحية.',
        },
        {
          num: '02',
          title: 'إكمال التثبيت خلال ثوانٍ',
          detail: 'افتح الملف من قائمة التنزيلات ووافق على أذونات التثبيت لإعداد التطبيق.',
        },
        {
          num: '03',
          title: 'عرض سينمائي بالوضع الأفقي',
          detail: 'يدعم التطبيق التدوير التلقائي وقوائم الحلقات العريضة بجودة عرض عالية.',
        },
      ],
    },
    tv: {
      enabled: true,
      title: 'أندرويد تي في / جوجل تي في',
      shortLabel: 'أندرويد تي في',
      subtitle: 'متوافق بالكامل مع الريموت كنترول وأنظمة Android TV وGoogle TV وشاشات العرض الذكية.',
      actionLabel: 'تحميل للتلفزيون',
      compatibility: 'Android TV · Google TV · TV Box',
      steps: [
        {
          num: '01',
          title: 'تنزيل الملف على الشاشة أو عبر USB',
          detail:
            'يمكنك فتح هذه الصفحة من متصفح التلفزيون والضغط على أيقونة أندرويد تي في، أو نقل الملف عبر فلاش USB.',
        },
        {
          num: '02',
          title: 'تفعيل التثبيت للتطبيقات الخارجية',
          detail: 'من إعدادات الشاشة انتقل إلى الأمان والقيود ثم فعّل التثبيت لمتصفحك أو مدير الملفات.',
        },
        {
          num: '03',
          title: 'تحكم سلس بالريموت كنترول',
          detail: 'شغّل التطبيق واستعرض الأقسام والأعمال مباشرة بالأسهم وزر الموافقة بدقة عالية.',
        },
      ],
    },
  },
  highlights: [
    {
      title: 'تحميل مباشر وآمن',
      desc: 'رابط رسمي محمي وممرر عبر خوادم المنصة بدون نوافذ منبثقة أو تحويلات مزعجة.',
    },
    {
      title: 'مكتبة تتحدث تلقائياً',
      desc: 'كل حلقة وفيلم يضاف إلى منصة ميمي يظهر مباشرة داخل التطبيق فور صدوره.',
    },
    {
      title: 'أداء خفيف وسريع',
      desc: 'واجهة سريعة الاستجابة تبدأ التشغيل فوراً وتعمل بسلاسة على مختلف الأجهزة.',
    },
    {
      title: 'ملف واحد لكل الشاشات',
      desc: 'نفس الحزمة الرسمية تتكيف تلقائياً مع الهاتف والتابلت وشاشات أندرويد تي في.',
    },
  ],
};

export function cloneDefaultDownloadPageConfig(): DownloadPageConfig {
  return JSON.parse(JSON.stringify(DEFAULT_DOWNLOAD_PAGE_CONFIG)) as DownloadPageConfig;
}
