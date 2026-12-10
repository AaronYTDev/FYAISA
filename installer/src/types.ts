/**
 * Shared TypeScript types for the FYAISA hub app.
 */

export type HubApp = {
  id: string;
  name: string;
  summary?: string;
  description?: string;
  license?: string;
  author?: string;
  homepage?: string;
  /** Repo-relative app directory, e.g. "apps/snake" (the hub itself: "installer"). */
  path?: string;
  /** Optional explicit row-icon URL; otherwise it's derived from `path`. */
  icon?: string;
  /** Version a fresh install would give; compared against the installed one. */
  version?: string;
  minOsVersion?: string;
  architectures?: string[];
  tags?: string[];
  containsAds?: boolean;
  requiresNetwork?: boolean;
  status?: string;
  updated?: string;
  notes?: string[];
  /** Optional full-size artwork URLs shown in the detail view gallery. */
  screenshots?: string[];
};

export type Catalog = {
  hub?: {name?: string; tagline?: string};
  apps?: HubApp[];
};

export type SavedPair = {host: string; token: string};

export type JobInfo = {
  id: string;
  appId?: string;
  status: string;
  log: string[];
};

export type QueuedInstall = {
  appId: string;
  label: string;
  patch?: boolean;
  remapTarget?: {for: string; name?: string};
};

export type PairState = {
  host: string | null;
  token: string | null;
  code: string | null;
  status: 'idle' | 'requesting' | 'awaiting' | 'paired' | 'error';
  message: string;
  job?: JobInfo;
};

export type RemapEntry = {
  appId?: string;
  appName?: string;
  sourceAppId?: string;
  sourceName?: string;
  targetName: string;
  installedAt?: number;
  updatedAt?: number;
};

export type AppCategory =
  | 'all'
  | 'favorites'
  | 'media'
  | 'games'
  | 'tools'
  | 'installed'
  | 'updates';

export type SortMode = 'default' | 'name' | 'updated' | 'installed';
