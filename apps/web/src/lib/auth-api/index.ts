export type {
  AuthUser,
  CurrentUser,
  AuthTokens,
  AuthSession,
  ApiErrorKind,
  ApiError,
  Result,
  CallContext,
  LegalKind,
  SendCodePurpose,
  AuthOperation,
  AuthApi,
} from './types'
export { createAuthApi } from './client'
export { getAuthApi } from './server'
export {
  normalizeError,
  UNAVAILABLE_MESSAGE,
  INVALID_INPUT_MESSAGE,
  THROTTLED_MESSAGE,
} from './errors'
export {
  parseSendCode,
  parseAuthSession,
  parseTokens,
  parseCurrentUser,
  parseLegalVersion,
  parseLegalDocument,
  parseSuccess,
} from './guards'
