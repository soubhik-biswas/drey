const MB = 1024 ** 2;
const GB = 1024 * MB;

export const FILE_LIMITS: [number, string][] = [
  [0, "No limit"],
  [100 * MB, "100 MB"],
  [GB, "1 GB"],
  [5 * GB, "5 GB"],
  [20 * GB, "20 GB"],
];

export const TOTAL_LIMITS: [number, string][] = [
  [0, "No total"],
  [GB, "1 GB"],
  [5 * GB, "5 GB"],
  [20 * GB, "20 GB"],
  [50 * GB, "50 GB"],
  [100 * GB, "100 GB"],
  [500 * GB, "500 GB"],
];

// A new request starts capped, so a link that gets passed around can't fill the storage unnoticed.
export const DEFAULT_FILE_LIMIT = 5 * GB;
export const DEFAULT_TOTAL_LIMIT = 50 * GB;
