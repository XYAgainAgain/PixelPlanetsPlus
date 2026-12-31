import { loadSystems } from '../tsl/group/systems'
import { loadModel } from '../tsl/star/family'
import { decodeShare, sharedNeeds, storedShare } from './codec'
import { codeLink, readShareLink, worldLink } from './links'
import { createShortCodes, type ShortCodeFailure, type ShortCodes } from './shortCode'
import { isPayload } from './stream'

// Forks set their Firebase project here, with Anonymous sign-in on, or null for full links only. The web API key is public by design.
const SHORT_CODE_PROJECT = { projectId: 'pixelplanetsplus', apiKey: 'AIzaSyDB5g-cjsEb0H4xHuNrHsHcgfbRPLGw3mk' } as { projectId: string, apiKey: string } | null

const opens = async (payload: string): Promise<boolean> => {
    const needs = sharedNeeds(payload)
    // A failed load says nothing about the payload; loadPlanet reports it on open
    if (needs && !await Promise.all([loadModel(needs.type), needs.group ? loadSystems() : null]).then(() => true, () => false)) return true
    try {
        decodeShare(payload)
        return true
    } catch {
        return false
    }
}

const shortCodes: ShortCodes | null = SHORT_CODE_PROJECT && createShortCodes({ ...SHORT_CODE_PROJECT, opens })

export const shortCodesOn = shortCodes !== null

export const lookupCode: ShortCodes['lookup'] = async (typed) => shortCodes ? shortCodes.lookup(typed) : { ok: false, reason: 'not-found' }

const QUIET = "Short codes aren't answering right now."

export const openingMessage = (reason: ShortCodeFailure, code: string): string =>
    reason === 'not-found' || reason === 'mismatch' || reason === 'invalid-code'
        ? `No planet is saved under ${code}.`
        : `${QUIET} Reload in a little while to see the planet behind ${code}.`

/* Both actions fail with a user-facing message */
export const createLinkActions = (getPayload: () => string, base: () => string) => ({
    getLink: (): string => {
        let payload: string
        try {
            payload = getPayload()
        } catch (error) {
            console.error('This planet does not fit in a link.', error)
            throw new Error("One of this planet's settings is out of range, so it can't be put in a link.", { cause: error })
        }
        if (!isPayload(payload)) throw new Error('This planet has too many changes for one link.')
        return worldLink(payload, base())
    },
    getShortCode: async (link: string): Promise<{ code: string, link: string }> => {
        if (!shortCodes) throw new Error('Short codes are off on this site.')
        const shared = readShareLink(new URL(link))
        const payload = shared?.kind === 'world' ? storedShare(shared.payload) : ''
        if (payload === null) throw new Error('This planet has too many changes for a short code.')
        const saved = await shortCodes.shorten(payload)
        if (!saved.ok) {
            throw new Error(saved.reason === 'allowance'
                ? 'Sorry, no more short codes for you! You made too many too fast. Try again tomorrow.'
                : 'No short code right now, sorry.')
        }
        return { code: saved.code, link: codeLink(saved.code, base()) }
    },
})

export type LinkActions = ReturnType<typeof createLinkActions>
