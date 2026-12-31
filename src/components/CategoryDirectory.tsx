import {motion} from 'motion/react';
import {ChevronLeft, Film, Tv} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import type {OrganizedSection} from '../lib/catalogOrganizer.ts';
import {CarouselRow} from './CarouselRow.tsx';
import {CinematicReveal, MotionIcon, getSectionIcon} from './MotionPrimitives.tsx';

interface CategoryDirectoryProps {
  mode: 'series' | 'movies';
  heading: string;
  subheading: string;
  sections: OrganizedSection[];
  watchedSet: Set<string>;
  progressMap?: Record<string, number>;
  onSelect: (item: MediaItem) => void;
  onSeeAllHub: () => void;
  onOpenSourceSection?: (sectionId: string) => void;
}

export function CategoryDirectory({
  mode,
  heading,
  subheading,
  sections,
  watchedSet,
  progressMap,
  onSelect,
  onSeeAllHub,
  onOpenSourceSection,
}: CategoryDirectoryProps) {
  if (sections.length === 0) return null;

  const isSeries = mode === 'series';
  const HeadingIcon = isSeries ? Tv : Film;

  return (
    <section
      aria-label={heading}
      className={
        isSeries
          ? 'max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 [[data-device=tv]_&]:px-12 space-y-8 sm:space-y-10'
          : 'noir-band py-10 sm:py-14'
      }
    >
      <div
        className={
          isSeries
            ? 'space-y-8 sm:space-y-10'
            : 'max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 [[data-device=tv]_&]:px-12 space-y-8 sm:space-y-10'
        }
      >
        {/* World Banner Header with Exact Source Category Launchers */}
        <CinematicReveal className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-5 border-b border-[#ff8fa3]/18">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 text-[#ff6b86]">
              <MotionIcon icon={HeadingIcon} className="w-5 h-5 shrink-0" preset="tilt" />
              <span className="text-xs font-bold tracking-wide">
                {isSeries ? 'أقسام المسلسلات حسب المصدر' : 'أقسام الأفلام حسب المصدر'}
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#fcfaf4] tracking-tight arabic-safe-title">
              {heading}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              {subheading}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <div
              data-tv-row="true"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
            >
              {sections.map((sec) => {
                const SecIcon = getSectionIcon(sec.id);
                return (
                  <motion.button
                    key={sec.id}
                    type="button"
                    whileHover={{y: -1.5}}
                    whileTap={{scale: 0.96}}
                    onClick={() => {
                      if (onOpenSourceSection) {
                        onOpenSourceSection(sec.id);
                      } else {
                        const el = document.getElementById(`shelf-${sec.id}`);
                        el?.scrollIntoView({behavior: 'smooth', block: 'start'});
                      }
                    }}
                    className="tv-focusable group btn-cinema-tab shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <SecIcon className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#ff6b86] transition-transform duration-200 group-hover:scale-115" />
                    <span>{sec.shortLabel}</span>
                  </motion.button>
                );
              })}
            </div>

            <motion.button
              type="button"
              whileHover={{x: -2}}
              whileTap={{scale: 0.97}}
              onClick={onSeeAllHub}
              className="tv-focusable btn-cinema-outline hidden sm:inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>كل {isSeries ? 'المسلسلات' : 'الأفلام'}</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </CinematicReveal>

        {/* Strictly Organized Individual Source Shelves with Scroll Choreography */}
        <div className="space-y-11 sm:space-y-14">
          {sections.map((sec, idx) => {
            const useNumbered = isSeries && idx === 0;
            const useWide = !isSeries && (idx === 0 || idx === 2 || idx === 4);
            return (
              <CinematicReveal
                key={sec.id}
                delay={Math.min(idx * 0.04, 0.16)}
                offsetY={24}
              >
                <div id={`shelf-${sec.id}`} className="scroll-mt-24">
                  <CarouselRow
                    title={sec.title}
                    subtitle={sec.subtitle}
                    items={useNumbered ? sec.items.slice(0, 12) : sec.items.slice(0, 18)}
                    numbered={useNumbered}
                    cardSize={useWide ? 'wide' : 'default'}
                    onSelect={onSelect}
                    watchedSet={watchedSet}
                    progressMap={progressMap}
                    fixedOriginLabel={sec.shortLabel}
                    countLabel={`${sec.items.length}+ عمل`}
                    seeAllLabel="عرض الكل"
                    onSeeAll={() => {
                      if (onOpenSourceSection) {
                        onOpenSourceSection(sec.id);
                      } else {
                        onSeeAllHub();
                      }
                    }}
                  />
                </div>
              </CinematicReveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
