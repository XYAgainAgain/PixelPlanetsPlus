/* A picture that holds a cell for every star it knows. On top is the heat of its surface, as in starMap(), from which the star's palette
   gives the color. Below are its corona's light and cover, behind the star and then in front, as one far view of it. */
export const CELL = { width: 256, heat: 128, corona: { width: 64, height: 16 }, height: 160, across: 8 }
// The picture's 0–1 covers heat from HEAT_LOW to HEAT_LOW + HEAT_SPAN
export const HEAT_LOW = -0.5
export const HEAT_SPAN = 2
// A change to what a cell holds needs a new number, here and in every saved picture
export const VERSION = 1

const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] != null).map((key) => [key, sorted(value[key])]))
}
export const savedKey = ({ type, look, settings, colors, secondColors, corona, pose, off = [] }) => {
    let hash = 0x811c9dc5
    for (const letter of JSON.stringify(sorted({ type, look, settings, colors, secondColors, corona, pivot: pose.pivot, off: [...off].sort() }))) hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193)
    return (hash >>> 0).toString(36)
}

const fetched = async (url) => {
    const answer = await fetch(url)
    if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`)
    return answer
}
export const loadSaved = async (picture, index) => {
    // As stored, or a color profile or a blend with the alpha would change the heat
    const decoded = fetched(picture).then((answer) => answer.blob()).then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
    try {
        const [image, { version, size, stars }] = await Promise.all([decoded, fetched(index).then((answer) => answer.json())])
        if (version !== VERSION) throw new Error(`${index} has version ${version}, and this code reads ${VERSION}.`)
        if (image.width !== size?.[0] || image.height !== size[1]) throw new Error(`${picture} is ${image.width} × ${image.height}, and ${index} is for ${size?.join(' × ')}.`)
        return { image, stars }
    } catch (error) {
        decoded.then((image) => { image.close() }, () => {})
        throw error
    }
}
