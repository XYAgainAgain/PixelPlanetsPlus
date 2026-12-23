import type { Field } from '../surface'
import { chunky } from './chunky'
import { cloudDeck } from './cloudDeck'
import { curls } from './curls'
import { cyclone } from './cyclone'
import { jetStreams } from './jetStreams'
import { marble } from './marble'
import { mommyship } from './mommyship'
import { pebbles } from './pebbles'
import { taffy } from './taffy'
import type { LookId } from './spec'

export const LOOK_FIELDS: Readonly<Record<LookId, Field>> = { mommyship, marble, chunky, pebbles, curls, jetStreams, taffy, cyclone, cloudDeck }
