export type AuthUser = { id: string; nickname: string; avatarUrl: string | null; timezone: string }
export type CurrentUser = AuthUser & { createdAt: string }
export type AuthTokens = { accessToken: string; refreshToken: string }
export type AuthSession = AuthTokens & { isNew: boolean; user: AuthUser }
export type ApiErrorKind =
  'business' | 'validation' | 'rate_limited' | 'unauthorized' | 'unavailable'
export type ApiError = {
  kind: ApiErrorKind
  status: number | null
  message: string
  field?: 'nickname'
  retryAfterSeconds?: number
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: ApiError }
export type CallContext = { clientIp: string | null }
export type LegalKind = 'terms' | 'privacy'
export type SendCodePurpose = 'register' | 'reset_password'
export type AuthOperation =
  | 'sendCode'
  | 'register'
  | 'login'
  | 'refresh'
  | 'me'
  | 'legalVersion'
  | 'legalDocument'
  | 'agree'
  | 'deleteAccount'
  | 'resetPassword'

export interface AuthApi {
  sendCode(
    input: { email: string; purpose: SendCodePurpose },
    ctx: CallContext,
  ): Promise<Result<{ resendAfterSeconds: number }>>
  register(
    input: { email: string; code: string; password: string; nickname: string },
    ctx: CallContext,
  ): Promise<Result<AuthSession>>
  login(input: { email: string; password: string }, ctx: CallContext): Promise<Result<AuthSession>>
  refresh(input: { refreshToken: string }, ctx: CallContext): Promise<Result<AuthTokens>>
  me(accessToken: string, ctx: CallContext): Promise<Result<CurrentUser>>
  legalVersion(
    ctx: CallContext,
  ): Promise<Result<{ termsVersion: string | null; privacyVersion: string | null }>>
  legalDocument(
    kind: LegalKind,
    ctx: CallContext,
  ): Promise<Result<{ version: string; html: string }>>
  agree(
    input: { version: string },
    accessToken: string,
    ctx: CallContext,
  ): Promise<Result<{ success: true }>>
  deleteAccount(accessToken: string, ctx: CallContext): Promise<Result<{ success: true }>>
  resetPassword(
    input: { email: string; code: string; newPassword: string },
    ctx: CallContext,
  ): Promise<Result<{ success: true }>>
}
