import type { GpuBackend, GpuHost } from '../gpu'
import { ashName, canPuff, seededAsh } from '../tsl/ashSpec'
import { atmosphereActive } from '../tsl/atmosphereSpec'
import { SCALE_BUDDY } from '../tsl/star/buddy'
import { GAS_PASS, STAR_PASSES, groupFrame } from '../tsl/group/systems'
import { isBodysDisk } from '../tsl/star/family'
import { isStarType } from '../tsl/settings'
import type { RenderProgress, RenderRequest, SceneRecipeV3 } from './types'

export type ExportBackend = GpuBackend

export interface ExportRunOptions {
    gpu: GpuHost
    signal?: AbortSignal
    onProgress?: (progress: RenderProgress) => void
}

export interface ExportFile {
    filename: string
    mediaType: string
    data: Blob
}

export interface ExportRunOutput {
    files: ExportFile[]
    warnings: string[]
}

export type ExportRunner = (request: RenderRequest, options: ExportRunOptions) => Promise<ExportRunOutput>

// Preflight counts this list.
export const SCENE_PACKAGE_BASE_PASSES = [
    { name: 'composite.png', mode: 'composite' },
    { name: 'body.png', mode: 'body' },
    { name: 'background.png', mode: 'background' },
    { name: 'silhouette.png', mode: 'mask' },
] as const

/* A star's Disk is two passes with the star between them, and a planet's is a ring pass. */
export const DISK_FAR = 'Disk Far'
/* Names match the planet's group. Preflight counts all, and the session draws the visible ones. */
export const extraPasses = ({ celestialType, seed, knobs, pixels }: SceneRecipeV3): readonly string[] => knobs?.group ? [...STAR_PASSES.slice(0, knobs.group.bodies.length), ...(groupFrame(knobs.group, pixels).spill ? [GAS_PASS] : [])] : [
    ...(canPuff(celestialType, seed, knobs) && { ...seededAsh(celestialType, seed), ...knobs?.ash }.on ? [ashName(celestialType)!] : []),
    ...(atmosphereActive(celestialType, knobs) ? ['Atmosphere'] : []),
    ...(knobs?.rings?.some((ring) => ring.on && isBodysDisk(celestialType, ring)) ? [DISK_FAR, 'Disk Near'] : []),
    ...(isStarType(celestialType) && knobs?.buddy?.on && knobs.buddy.exported ? [SCALE_BUDDY] : []),
]
