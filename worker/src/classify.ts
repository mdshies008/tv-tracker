// Rule #1 of the project: every series belongs to exactly one half of the database.
//   anime = animation AND made in Japan
//   tv    = everything else (live action anywhere, animation made outside Japan, ...)
export type ShowKind = 'anime' | 'tv'

export interface ClassifyInput {
  isAnimation: boolean
  /** ISO 3166-1 alpha-2 codes of the production countries, e.g. ["JP"]. */
  originCountries: string[]
}

export function classifyKind({ isAnimation, originCountries }: ClassifyInput): ShowKind {
  const madeInJapan = originCountries.some((code) => code.toUpperCase() === 'JP')
  return isAnimation && madeInJapan ? 'anime' : 'tv'
}
