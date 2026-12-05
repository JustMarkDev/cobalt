import { DomainCode } from './code'
import type { DomainPort } from './port'

export * from './records'
export type { DomainPort } from './port'

export class MemoryDomain extends DomainCode implements DomainPort {}
