from pydantic import BaseModel, EmailStr, Field

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH


class SendEmailVerificationRequest(BaseModel):
    email: EmailStr | None = None


class VerifyEmailRequest(BaseModel):
    token: str = Field(..., min_length=4, max_length=64)


class SendEmailChangeVerificationRequest(BaseModel):
    new_email: EmailStr


class ConfirmEmailChangeRequest(BaseModel):
    new_email: EmailStr
    token: str = Field(..., min_length=4, max_length=64)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ValidatePasswordResetTokenRequest(BaseModel):
    email: EmailStr
    token: str = Field(..., min_length=4, max_length=64)


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    token: str = Field(..., min_length=4, max_length=64)
    new_password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )
