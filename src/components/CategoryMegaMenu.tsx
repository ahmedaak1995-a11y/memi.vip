import {AnimatePresence, motion} from 'motion/react';
import {ChevronLeft} from 'lucide-react';
import type {SourceSectionMeta} from '../types.ts';
import {prefetchSectionClient} from '../lib/sectionClientCache.ts';
import {
  SOURCE_MOVIE_SECTIONS,
  SOURCE_SERIES_SECTIONS,
  getSectionIcon,
} from './MotionPrimitives.tsx';

interface CategoryMegaMenuProps {
  open: boolean;
  group: 'series' | 'movies';
  sectionsMeta?: SourceSectionMeta[];
  onSelectSection: (group: 'series' | 'movies', sectionId: string) => void;
  onClose: () => void;
}

export function CategoryMegaMenu({
  open,
  group,
  sectionsMeta,
  onSelectSection,
  onClose,
}: CategoryMegaMenuProps) {
  const base = group === 'movies' ? SOURCE_MOVIE_SECTIONS : SOURCE_SERIES_SECTIONS;
  const metaMap = new Map((sectionsMeta || []).map((m) => [m.id, m]));
  const items = base.map((b) => ({...b, ...metaMap.get(b.id)}));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="menu"
          aria-label={group === 'movies' ? 'أقسام الأفلام' : 'أقسام المسلسلات'}
          initial={{opacity: 0, y: 10, scale: 0.97}}
          animate={{opacity: 1, y: 0, scale: 1}}
          exit={{opacity: 0, y: 6, scale: 0.98}}
          transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
          onMouseLeave={onClose}
          className="absolute top-[calc(100%+10px)] right-1/2 translate-x-1/2 w-[520px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[#10060b]/96 backdrop-blur-2xl border border-[#ff4d6d]/24 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.9)] p-4 z-50"
        >
          <div className="flex items-center justify-between px-2 pb-3 mb-2.5 border-b border-white/[0.08]">
            <div>
              <p className="text-sm font-extrabold text-[#fcfaf4]">
                {group === 'movies' ? 'أقسام الأفلام' : 'أقسام المسلسلات'}
              </p>
              <p className="text-[11px] text-zinc-400">
                اختر القسم للتصفح المباشر
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectSection(group, group === 'movies' ? 'sl_all_movies' : 'sl_all_series');
                onClose();
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#ff8fa3] hover:text-[#ffb3c1] cursor-pointer whitespace-nowrap"
            >
              <span>عرض الكل</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {items.map((sec, idx) => {
              const Icon = getSectionIcon(sec.id);
              return (
                <motion.button
                  key={sec.id}
                  role="menuitem"
                  type="button"
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.16, delay: idx * 0.02}}
                  whileHover={{x: -3}}
                  whileTap={{scale: 0.97}}
                  onPointerEnter={() => prefetchSectionClient(sec.id, 'page', 1)}
                  onTouchStart={() => prefetchSectionClient(sec.id, 'page', 1)}
                  onClick={() => {
                    onSelectSection(group, sec.id);
                    onClose();
                  }}
                  className="group flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] border border-transparent hover:border-[#ff4d6d]/28 transition-colors text-right cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-xl bg-white/[0.04] group-hover:bg-[#e11d48]/18 border border-white/[0.08] group-hover:border-[#ff4d6d]/38 flex items-center justify-center text-zinc-300 group-hover:text-[#ff6b86] transition-colors shrink-0">
                    <Icon className="w-4 h-4 transition-transform duration-200 group-hover:scale-115" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold text-zinc-100 group-hover:text-white truncate">
                      {sec.title}
                    </span>
                    <span className="block text-[11px] text-zinc-500 truncate">
                      تصفح القسم
                    </span>
                  </span>
                </motion.button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
