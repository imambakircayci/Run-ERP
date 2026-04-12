import api from '@/services/api';
import type {
  APIResponse,
  ConfirmEmailChangeRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  SendEmailChangeVerificationRequest,
  ValidatePasswordResetTokenRequest,
  VerifyEmailRequest,
} from '@/types';

export async function sendEmailVerification(): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/users/me/send-email-verification');
}

export async function verifyEmailToken(payload: VerifyEmailRequest): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/users/me/verify-email', payload);
}

export async function sendEmailChangeVerification(
  payload: SendEmailChangeVerificationRequest,
): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/users/me/email-change/send-verification', payload);
}

export async function confirmEmailChange(payload: ConfirmEmailChangeRequest): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/users/me/email-change/confirm', payload);
}

export async function requestPasswordReset(payload: ForgotPasswordRequest): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/auth/forgot-password', payload);
}

export async function validatePasswordResetToken(
  payload: ValidatePasswordResetTokenRequest,
): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/auth/validate-reset-token', payload);
}

export async function resetPasswordWithToken(payload: ResetPasswordRequest): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/auth/reset-password', payload);
}
