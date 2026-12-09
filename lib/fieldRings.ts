import type { LngLat } from "@/lib/orchardGeometry";

/** Yderring af et GeoJSON-polygon (første polygon, hvis flere) */
export function outerRingOf(g: unknown): LngLat[] | null {
  const geo = g as { type?: string; coordinates?: unknown } | null;
  if (!geo?.coordinates) return null;
  const c = (geo.type === "MultiPolygon" ? (geo.coordinates as number[][][][])[0]?.[0] : (geo.coordinates as number[][][])[0]) as number[][] | undefined;
  if (!c || c.length < 3) return null;
  const ring = c.map(p => [p[0], p[1]] as LngLat);
  const a = ring[0], b = ring[ring.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
  return ring;
}
