export type FieldName = 'email' | 'code' | 'password' | 'agreed'

export type FormFailure = {
  ok: false
  message: string
  field?: FieldName
  retryAfterSeconds?: number
}
