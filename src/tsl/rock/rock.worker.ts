import type { RockSpec } from './field'
import { buildRock, type BuiltRock } from './mesh'

export interface RockRequest { id: number, spec: RockSpec }
export interface RockReply { id: number, rock: BuiltRock }

const scope = self as unknown as {
    onmessage: (event: MessageEvent<RockRequest>) => void
    postMessage: (reply: RockReply, transfer: Transferable[]) => void
}

scope.onmessage = ({ data: { id, spec } }) => {
    const rock = buildRock(spec)
    scope.postMessage({ id, rock }, [rock.positions.buffer, rock.surface.buffer, rock.index.buffer, rock.shadow.buffer])
}
