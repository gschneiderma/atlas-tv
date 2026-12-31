import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Film,
  Globe,
  GraduationCap,
  Heart,
  Newspaper,
  Radio,
  Sparkles,
  Trophy,
  Tv,
} from 'lucide-react';
import { proxiedImageUrl } from '../api';

export function CategoryIcon({
  icon,
  size = 16,
}: {
  icon: string;
  size?: number;
}) {
  const props = { size, strokeWidth: 1.75 };
  switch (icon) {
    case 'globe':
      return <Globe {...props} />;
    case 'newspaper':
      return <Newspaper {...props} />;
    case 'trophy':
      return <Trophy {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'film':
      return <Film {...props} />;
    case 'graduation-cap':
      return <GraduationCap {...props} />;
    case 'radio':
      return <Radio {...props} />;
    case 'heart':
      return <Heart {...props} />;
    case 'clapperboard':
      return <Clapperboard {...props} />;
    default:
      return <Tv {...props} />;
  }
}

function initialsFromTitle(title: string): string {
  const words = title
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TV';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export const MediaLogo: React.FC<{
  src?: string;
  title: string;
  icon?: string;
  className?: string;
}> = ({ src, title, icon = 'tv', className = '' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={className}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          color: 'var(--text-secondary)',
        }}
      >
        <CategoryIcon icon={icon} size={26} />
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 700,
            fontSize: '0.95rem',
            letterSpacing: '0.06em',
            color: 'var(--text-primary)',
          }}
        >
          {initialsFromTitle(title)}
        </span>
      </div>
    );
  }

  return (
    <img
      src={proxiedImageUrl(src)}
      alt={title}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        maxWidth: '100%',
        maxHeight: '100%',
        objectFit: 'contain',
        display: 'block',
      }}
      className={className}
    />
  );
};
