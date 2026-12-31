import {type ReactNode} from 'react';
import {CinematicReveal} from './MotionPrimitives.tsx';

interface RevealSectionProps {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
  delayMs?: number;
}

export function RevealSection({
  children,
  className = '',
  immediate = false,
  delayMs = 0,
}: RevealSectionProps) {
  return (
    <CinematicReveal
      immediate={immediate}
      delay={delayMs > 0 ? delayMs / 1000 : 0}
      className={className}
    >
      {children}
    </CinematicReveal>
  );
}
