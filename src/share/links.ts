import { MAX_TRIES, normalizeCode } from './shortCode'

export type ShareLink = { kind: 'world', payload: string } | { kind: 'code', codes: string[] }

const pageOf = (base: string | URL): string => new URL('.', base).href

export const worldLink = (payload: string, base: string | URL = 'https://pixelplanetsplus.app/'): string => `${pageOf(base)}#${payload}`

export const codeLink = (code: string, base: string | URL = 'https://pixelplanetsplus.app/'): string => `${pageOf(base)}?${code}`

/* Keeps name=value parameters and drops a code; a null payload clears the hash */
export const withPayload = (address: string, payload: string | null): string => {
    const url = new URL(address)
    url.search = url.search.slice(1).split('&').filter((part) => part.includes('=') && !part.endsWith('=')).join('&')
    url.hash = payload ?? ''
    return url.href
}

const decoded = (token: string): string => {
    try {
        return decodeURIComponent(token)
    } catch {
        return token
    }
}

// Characters of a query read for codes
const QUERY_BUDGET = 1024

/* Null for a plain visit. A flag such as ?debug also reads as a code, so lookup gets the first few candidates in order. */
export const readShareLink = ({ search, hash }: Pick<URL, 'search' | 'hash'>): ShareLink | null => {
    if (hash.length > 1) return { kind: 'world', payload: hash.slice(1) }
    const parts = search.slice(1, QUERY_BUDGET + 1).split('&')
    // The budget can cut the last word short.
    if (search.length > QUERY_BUDGET + 1) parts.pop()
    const codes = new Set<string>()
    for (const part of parts) {
        const code = part.includes('=') && !part.endsWith('=') ? null : normalizeCode(decoded(part.replace(/=$/, '')))
        if (code) codes.add(code)
        if (codes.size === MAX_TRIES) break
    }
    return codes.size > 0 ? { kind: 'code', codes: [...codes] } : null
}
