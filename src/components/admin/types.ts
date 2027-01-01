import type {
  AdminSnapshot,
  AutomationJobStatus,
  AutomationLogEntry,
  SiteSettings,
  VisitorStats,
} from '../../types.ts';

export type AdminSectionId =
  | 'overview'
  | 'appearance'
  | 'download'
  | 'content'
  | 'sources'
  | 'social'
  | 'community'
  | 'system';

export interface AdminDashboardPayload {
  ok: boolean;
  snapshot: AdminSnapshot;
  catalogSummary: {
    featuredCount: number;
    latestCount: number;
    moviesCount: number;
    seriesCount: number;
    completedCount: number;
    fetchedAt: number;
    dailyDate: string;
  };
  system: {
    apiKeyProtected: boolean;
    permanentApiKeyMeta: {
      configured: boolean;
      maskedPreview: string;
      source: string;
    };
    liveAndroidClients: number;
    platformRevision: number;
    cacheEntries: number;
    upstreamSource: string;
    nodeVersion: string;
  };
  visitorStats: VisitorStats;
  automation: {
    jobs: AutomationJobStatus[];
    logs: AutomationLogEntry[];
  };
}

export type NotifyFn = (tone: 'ok' | 'err', message: string) => void;

export interface AppearanceTabProps {
  settings: SiteSettings;
  saving: boolean;
  onChange: (next: SiteSettings) => void;
  onSave: (override?: SiteSettings) => Promise<void>;
  onNotify: NotifyFn;
}

export async function safeReadJson<T = Record<string, unknown>>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

