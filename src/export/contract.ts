import type { GpuBackend, GpuHost } from '../gpu'
import { seededAsh } from '../tsl/ashSpec'
import { atmosphereActive } from '../tsl/atmosphereSpec'
import { isDisk } from '../tsl/ring/spec'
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
export const extraPasses = ({ celestialType, seed, knobs }: SceneRecipeV3): readonly string[] => [
    ...(celestialType === 'lavaWorld' && { ...seededAsh(celestialType, seed), ...knobs?.ash }.on ? ['Ash & Smoke'] : []),
    ...(atmosphereActive(celestialType, knobs) ? ['Atmosphere'] : []),
    ...(celestialType === 'star' && knobs?.rings?.some((ring) => ring.on && isDisk(ring)) ? [DISK_FAR, 'Disk Near'] : []),
]
