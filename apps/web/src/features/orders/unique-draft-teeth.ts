export function uniqueDraftTeeth(teeth: readonly { fdi: number }[]): boolean {
  return new Set(teeth.map((tooth) => tooth.fdi)).size === teeth.length;
}
