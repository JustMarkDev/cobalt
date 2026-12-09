import { DomainTrust } from './trust'
import type { DomainPort } from './port'

export * from './records'
export type { DomainPort } from './port'

export class MemoryDomain extends DomainTrust implements DomainPort {}
