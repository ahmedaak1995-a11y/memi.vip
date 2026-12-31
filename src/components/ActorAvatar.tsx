import {useEffect, useState} from 'react';
import {getActorInitials} from '../lib/formatters.ts';

interface ActorAvatarProps {
  name: string;
  photoUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ActorAvatarProps['size']>, string> = {
  xs: 'w-9 h-9 text-xs',
  sm: 'w-11 h-11 text-sm',
  md: 'w-14 h-14 text-base',
  lg: 'w-20 h-20 text-lg',
  xl: 'w-24 h-24 sm:w-28 sm:h-28 text-2xl',
};

export function ActorAvatar({name, photoUrl, size = 'md', className = ''}: ActorAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl) && !failed;
  const sizeClass = SIZE_MAP[size];

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden bg-gradient-to-br from-[#2a121a] via-[#150c12] to-[#0a0508] ring-1 ring-white/15 flex items-center justify-center font-display font-bold text-[#ff8fa3] select-none shadow-[0_6px_18px_-8px_rgba(0,0,0,0.85)] ${sizeClass} ${className}`}
    >
      {showImg ? (
        <img
          src={photoUrl}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-[50%_18%]"
        />
      ) : (
        <span aria-hidden="true" className="text-[#ff8fa3]/90 tracking-tight">
          {getActorInitials(name)}
        </span>
      )}
    </div>
  );
}
