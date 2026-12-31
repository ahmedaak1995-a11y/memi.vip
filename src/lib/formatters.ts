export function formatEpisodeCount(episodeCount?: number, seasonCount?: number): string {
  const count = typeof episodeCount === 'number' && Number.isFinite(episodeCount) ? Math.floor(episodeCount) : 0;
  if (count <= 0) return '';

  let epText = '';
  if (count === 1) epText = 'حلقة واحدة';
  else if (count === 2) epText = 'حلقتان';
  else if (count >= 3 && count <= 10) epText = `${count} حلقات`;
  else epText = `${count} حلقة`;

  const seasons = typeof seasonCount === 'number' && Number.isFinite(seasonCount) ? Math.floor(seasonCount) : 0;
  if (seasons > 1) {
    const sText =
      seasons === 2 ? 'موسمان' : seasons <= 10 ? `${seasons} مواسم` : `${seasons} موسم`;
    return `${epText} · ${sText}`;
  }
  return epText;
}

export function formatShortEpisodeCount(episodeCount?: number): string {
  const count = typeof episodeCount === 'number' && Number.isFinite(episodeCount) ? Math.floor(episodeCount) : 0;
  if (count <= 0) return '';
  if (count === 1) return 'حلقة';
  if (count === 2) return 'حلقتان';
  if (count <= 10) return `${count} حلقات`;
  return `${count} حلقة`;
}

export function getActorInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'م';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[parts.length - 1][0]}`;
}

export function getCleanMediaTitle(title: string): string {
  return String(title || '')
    .replace(/\s*\|\s*ميمي.*$/i, '')
    .replace(/\s+-\s+قصة عشق.*$/i, '')
    .trim();
}
