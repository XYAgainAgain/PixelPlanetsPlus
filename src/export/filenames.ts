import type { PlanetTypeId } from '../tsl/values'
import type { ExportFormat, SceneRecipeV3 } from './types'

const TYPE_SLUGS = {
    terranWet: 'temperate',
    terranDry: 'desert',
    islands: 'archipelago',
    noAtmosphere: 'barren',
    gasGiant1: 'gas',
    legacyGasGiant: 'legacy-gas',
    legacyRingedGasGiant: 'ringed',
    iceWorld: 'ice',
    lavaWorld: 'lava',
    asteroid: 'asteroid',
    legacyAsteroid: 'legacy-asteroid',
    blackHole: 'black-hole',
    legacyBlackHole: 'legacy-black-hole',
    galaxy: 'galaxy',
    star: 'star',
    deadStar: 'dead-star',
    legacyStar: 'legacy-star',
    evaporite: 'evaporite',
    fungal: 'fungal',
    pulsar: 'pulsar',
} as const satisfies Record<PlanetTypeId, string>

type NamedRecipe = Pick<SceneRecipeV3, 'celestialType' | 'seed'>

export const SEQUENCE_FRAME_DIGITS = 4

export const exportBaseName = (recipe: NamedRecipe): string => `${TYPE_SLUGS[recipe.celestialType]}-${recipe.seed}`

const FORMAT_SUFFIX: Record<ExportFormat, string> = {
    png: '',
    svg: '',
    gif: '',
    'scene-package': '-scene',
    spritesheet: '-spritesheet',
    'png-sequence': '-frames',
}

/* Separate stems, so downloads of one body never overwrite each other */
export const exportStem = (recipe: NamedRecipe, format: ExportFormat): string =>
    `${exportBaseName(recipe)}${FORMAT_SUFFIX[format]}`

export const exportExtension = (format: ExportFormat, includeMetadata = true): 'png' | 'svg' | 'gif' | 'zip' => {
    if (format === 'png') return 'png'
    if (format === 'svg') return 'svg'
    if (format === 'gif') return 'gif'
    if (format === 'spritesheet' && !includeMetadata) return 'png'
    return 'zip'
}

const MEDIA_TYPES = { png: 'image/png', svg: 'image/svg+xml', gif: 'image/gif', zip: 'application/zip' } as const

export const exportMediaType = (extension: keyof typeof MEDIA_TYPES): string => MEDIA_TYPES[extension]

export const exportFilename = (recipe: NamedRecipe, format: ExportFormat, includeMetadata = true): string =>
    `${exportStem(recipe, format)}.${exportExtension(format, includeMetadata)}`

export const sequenceFramePrefix = (recipe: NamedRecipe): string => `${exportStem(recipe, 'png-sequence')}-`

export const sequenceFrameFilename = (recipe: NamedRecipe, index: number): string =>
    `${sequenceFramePrefix(recipe)}${String(index + 1).padStart(SEQUENCE_FRAME_DIGITS, '0')}.png`
