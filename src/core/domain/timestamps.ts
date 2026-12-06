function parseTimestampParts(value: string): number[] {
  return value.split(":").map((part) => Number(part) || 0);
}

export function timestampSeconds(value?: string): number | null {
  if (!value || !/^\d+(?::[0-5]?\d){1,2}$/.test(value)) return null;
  return parseTimestampParts(value).reduce((seconds, part) => seconds * 60 + part, 0);
}

export function parseTimeToSec(time?: string | null): number {
  if (!time || typeof time !== "string") return 0;
  const parts = parseTimestampParts(time);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}
