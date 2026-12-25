// Contract samples taken from mysecretary backend source files.
// Each sample reflects the shape returned by the corresponding handler.
import type { AuthSession, AuthTokens, CurrentUser } from './types'

// Source: auth/verification-code.service.ts (VerificationCodeService.issue return value)
export const sendCodeSample: { resendAfterSeconds: number } = {
  resendAfterSeconds: 60,
}

// Source: auth/auth-response.ts (toAuthResponse), auth/auth.service.ts (generateTokens)
export const authSessionSample: AuthSession = {
  accessToken: 'header.payload.stub',
  refreshToken: 'header.payload.stub',
  isNew: true,
  user: {
    id: '00000000-0000-0000-0000-000000000001',
    nickname: 'alice',
    avatarUrl: null,
    timezone: 'Asia/Shanghai',
  },
}

// Source: auth/auth.service.ts (refreshTokens / generateTokens return)
export const tokensSample: AuthTokens = {
  accessToken: 'header.payload.stub',
  refreshToken: 'header.payload.stub',
}

// Source: users/users.controller.ts (UsersController.getMe)
export const currentUserSample: CurrentUser = {
  id: '00000000-0000-0000-0000-000000000001',
  nickname: 'alice',
  avatarUrl: null,
  timezone: 'Asia/Shanghai',
  createdAt: '2024-01-01T00:00:00.000Z',
}

// Source: legal/legal.service.ts (LegalService.getVersion)
export const legalVersionSample: { termsVersion: string | null; privacyVersion: string | null } = {
  termsVersion: '1.0',
  privacyVersion: '1.0',
}

// Source: legal/legal.service.ts (LegalService.getDocument)
export const legalDocumentSample: { version: string; html: string } = {
  version: '1.0',
  html: '<p>法律文件正文</p>',
}

// Source: legal/legal.service.ts (LegalService.agreeToTerms)
export const successSample: { success: true } = {
  success: true,
}

// Source: auth/auth.controller.ts (resetPassword)
export const resetPasswordSample: { success: true } = {
  success: true,
}
