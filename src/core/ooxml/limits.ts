/**
 * Central limits for safe package reading (R8.1.2).
 * Defaults live here per the brief; the pre-flight and the reader must both
 * enforce them, because declared ZIP sizes can lie (R8.1.3).
 */
export const OOXML_LIMITS = {
  /** Maximum whole-file size accepted by OmniTeX. */
  maxFileBytes: 200 * 1024 * 1024,
  /** Maximum number of ZIP entries. */
  maxEntries: 5_000,
  /** Maximum inflated size of any XML part. */
  maxXmlPartBytes: 64 * 1024 * 1024,
  /** Maximum inflated size of any media/embedding entry. */
  maxMediaBytes: 128 * 1024 * 1024,
  /** Maximum inflated size of any other part. */
  maxPartBytes: 128 * 1024 * 1024,
  /** Maximum total inflated size across the package. */
  maxTotalInflatedBytes: 1024 * 1024 * 1024,
  /** Maximum compression ratio allowed for entries above 1 MiB declared size. */
  maxRatio: 200,
  /** Entries above this declared size are ratio-checked. */
  ratioCheckThresholdBytes: 1024 * 1024,
} as const;

export type OOXML_LIMITS_TYPE = typeof OOXML_LIMITS;
