/** Only arbitrate after the direction and thresholds have been tested.
 * Ties are resolved deepest-first, then in declaration order. */
export function candidates(
  rules: any[],
  path: any[],
  event: string,
  info: any,
) {
  return path
    .flatMap((entry) =>
      rules
        .filter(
          (r) =>
            r.event === event &&
            r.target === entry.id &&
            (!r.direction || r.direction === info.direction) &&
            (r.button == null || r.button === info.button) &&
            info.distance >= (r.distance ?? (event === 'swipe' ? 40 : 0)) &&
            info.velocity >= (r.velocity ?? 0) &&
            (event !== 'longpress' || info.duration === (r.duration || 500)),
        )
        .map((rule) => ({ rule, entry })),
    )
    .sort((a, b) => (b.rule.priority || 0) - (a.rule.priority || 0))
}
export function resetGesture(entry: any) {
  Object.assign(entry.values, {
    'gesture.progress': 0,
    'gesture.x': 0,
    'gesture.y': 0,
    'gesture.scale': 1,
    'gesture.velocity': 0,
    'gesture.direction': '',
  })
}
