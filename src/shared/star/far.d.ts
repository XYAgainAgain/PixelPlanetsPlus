import type { Node } from 'three/webgpu'

/* A star seen from far away, drawn from a small map that doesn't depend on the viewer */

/* Texels around the star, and what that comes to across its disc */
export declare const MAP_WIDTH: number
export declare const MAP_SAMPLES: number

/* Between a place on the map and a unit direction in the star's frame. mapPlace() gives x −0.5 to 0.5 and y 0–1, so wrap the map in x. */
export declare const mapDirection: (uv: Node<'vec2'>) => Node<'vec3'>
export declare const mapPlace: (direction: Node<'vec3'>) => Node<'vec2'>
/* The mip level for a star `samples` pixels across. Pass it, because the seam breaks the automatic one. */
export declare const mapLevel: (samples: Node<'float'>) => Node<'float'>

/* The map's color from its heat alone, for a map that was saved without colors. Where a texel straddles two colors, it is a little off. */
export declare const heatColor: (heat: Node<'float'>, colorAt: (place: Node<'float'>) => Node<'vec3'>) => Node<'vec3'>
/* The map's color with the darker and cooler edge back on, as in starSurface()'s `screen` */
export declare const farColor: (
    /* From starMap() */
    texel: Node<'vec4'>,
    /* From starFacing() */
    facing: Node<'float'>,
    /* The entry's `limb` and `floor` */
    limb: Node<'float'>,
    limbFloor: Node<'float'>,
    /* Reads a row of the star's 7 colors at 0–1, with linear filtering. The row holds the hex values as they are, with no color space. */
    colorAt: (place: Node<'float'>) => Node<'vec3'>,
) => Node<'vec3'>
