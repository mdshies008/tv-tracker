import { classifyKind } from './classify'

const TMDB_API = 'https://api.themoviedb.org/3'
const POSTER_BASE = 'https://image.tmdb.org/t/p/w342'
const TMDB_ANIMATION_GENRE_ID = 16

/** Thrown when TMDB can't be reached or answers with an error. The route turns it into a 502. */
export class UpstreamError extends Error {}

// What we send to the website for each search result.
export interface SearchResult {
  tmdbId: number
  title: string
  originalTitle: string | null
  year: number | null
  overview: string
  posterUrl: string | null
}

// The parts of TMDB's search result item that we read.
interface TmdbSearchItem {
  id: number
  name: string
  original_name?: string
  overview?: string
  first_air_date?: string
  poster_path?: string | null
  origin_country?: string[]
  genre_ids?: number[]
}

// Japanese animation belongs to the Anime half, so it must not show up in TV Shows.
// (Rule #1, decided in classify.ts.)
function belongsToTvHalf(item: TmdbSearchItem): boolean {
  const kind = classifyKind({
    isAnimation: (item.genre_ids ?? []).includes(TMDB_ANIMATION_GENRE_ID),
    originCountries: item.origin_country ?? [],
  })
  return kind === 'tv'
}

function toSearchResult(item: TmdbSearchItem): SearchResult {
  const yearMatch = /^(\d{4})/.exec(item.first_air_date ?? '')
  const originalTitle = item.original_name && item.original_name !== item.name ? item.original_name : null
  return {
    tmdbId: item.id,
    title: item.name,
    originalTitle,
    year: yearMatch ? Number(yearMatch[1]) : null,
    overview: item.overview ?? '',
    posterUrl: item.poster_path ? `${POSTER_BASE}${item.poster_path}` : null,
  }
}

// Searches TMDB's TV endpoint. It only ever returns TV series, never movies.
export async function searchTv(env: Env, query: string): Promise<SearchResult[]> {
  const url = new URL(`${TMDB_API}/search/tv`)
  url.searchParams.set('query', query)
  url.searchParams.set('include_adult', 'false')
  url.searchParams.set('language', 'en-US')
  url.searchParams.set('page', '1')

  let response: Response
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${env.TMDB_TOKEN}`, Accept: 'application/json' },
    })
  } catch (err) {
    throw new UpstreamError(`TMDB request failed: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (!response.ok) {
    throw new UpstreamError(`TMDB search failed with status ${response.status}`)
  }

  let body: { results?: TmdbSearchItem[] }
  try {
    body = (await response.json()) as { results?: TmdbSearchItem[] }
  } catch {
    throw new UpstreamError('TMDB returned a response that is not valid JSON')
  }
  return (body.results ?? []).filter(belongsToTvHalf).map(toSearchResult)
}