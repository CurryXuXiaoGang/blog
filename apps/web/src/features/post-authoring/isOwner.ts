import { createContext } from 'react'

/**
 * Whether the page is the site owner's, who publishes, or that of another writer, who can only
 * submit for review. What is said and offered below depends on it. Until told, the owner's.
 */
export const IsOwner = createContext(true)
