import { describe, expect, it, vi } from 'vitest'
import { discardSaveTarget } from './download'

const broken = async (): Promise<never> => { throw new Error('locked') }

describe('discarding a save target', () => {
    it.each([['an empty file', '', 1], ['a file with content', 'planet', 0]])('handles %s', async (_name, content, removals) => {
        const remove = vi.fn(async () => {})
        await discardSaveTarget({ handle: { createWritable: vi.fn(), getFile: async () => new Blob([content]), remove } })
        expect(remove).toHaveBeenCalledTimes(removals)
    })

    it('never throws', async () => {
        const getFile = async (): Promise<Blob> => new Blob([])
        await discardSaveTarget({ handle: null })
        await discardSaveTarget({ handle: { createWritable: vi.fn(), getFile } })
        await discardSaveTarget({ handle: { createWritable: vi.fn(), getFile, remove: broken } })
        await discardSaveTarget({ handle: { createWritable: vi.fn(), getFile: broken, remove: broken } })
    })
})
