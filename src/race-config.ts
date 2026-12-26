// Shared by the Node server and Vite. The app version is the wire compatibility boundary.
import metadata from '../package.json' with { type: 'json' }
export const raceVersion = metadata.version
export const roomSize = 10
