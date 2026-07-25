import asyncio
import logging
import smtplib
from email.message import EmailMessage
from html import escape

from app.core.config import get_settings
from app.core.exceptions import ERPException

logger = logging.getLogger(__name__)


class EmailService:
    def __init__(self) -> None:
        self._settings = get_settings()

    def _assert_configured(self) -> None:
        required_values = (
            self._settings.SMTP_HOST,
            self._settings.SMTP_USERNAME,
            self._settings.SMTP_PASSWORD,
            self._settings.SMTP_FROM_EMAIL,
        )
        if any(not value for value in required_values):
            raise ERPException(
                status_code=503,
                detail="Mail servisi henüz yapılandırılmadı.",
            )

    def _build_shell(self, *, title: str, intro: str, body_html: str) -> str:
        logo_url = f"{self._settings.FRONTEND_BASE_URL.rstrip('/')}/logo.jpeg"
        return f"""
        <!doctype html>
        <html lang="tr">
          <body style="margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#0f172a;">
            <div style="max-width:640px;margin:32px auto;padding:0 16px;">
              <div style="background:linear-gradient(135deg,#0b5ed7,#1d4ed8);border-radius:24px;padding:32px;color:#fff;">
                <img src="{logo_url}" alt="RUN ERP" style="width:72px;height:72px;border-radius:18px;display:block;background:#fff;padding:8px;" />
                <div style="margin-top:20px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.8;">RUN ERP</div>
                <h1 style="margin:10px 0 0;font-size:28px;line-height:1.2;">{escape(title)}</h1>
                <p style="margin:12px 0 0;font-size:15px;line-height:1.7;color:rgba(255,255,255,.9);">{escape(intro)}</p>
              </div>
              <div style="background:#fff;border:1px solid #dbe4f0;border-radius:24px;padding:28px;margin-top:18px;">
                {body_html}
                <p style="margin:24px 0 0;font-size:13px;line-height:1.7;color:#64748b;">
                  Bu talep size ait değilse maili dikkate almayabilirsiniz.
                </p>
              </div>
            </div>
          </body>
        </html>
        """

    async def send_email(self, *, to_email: str, subject: str, html_content: str) -> None:
        self._assert_configured()

        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = f"{self._settings.SMTP_FROM_NAME} <{self._settings.SMTP_FROM_EMAIL}>"
        message["To"] = to_email
        message.set_content("Bu e-postayı HTML destekli bir istemci ile görüntüleyin.")
        message.add_alternative(html_content, subtype="html")

        await asyncio.to_thread(self._send_sync, message)

    def _send_sync(self, message: EmailMessage) -> None:
        try:
            with smtplib.SMTP(self._settings.SMTP_HOST, self._settings.SMTP_PORT, timeout=20) as server:
                server.ehlo()
                if self._settings.SMTP_USE_TLS:
                    server.starttls()
                    server.ehlo()
                server.login(self._settings.SMTP_USERNAME, self._settings.SMTP_PASSWORD)
                server.send_message(message)
        except smtplib.SMTPAuthenticationError as exc:
            logger.warning("SMTP kimlik doğrulaması başarısız: %s", exc)
            detail = (
                "E-posta sunucusu kullanıcı adı veya şifreyi kabul etmedi. "
                "Gmail kullanıyorsanız SMTP_USERNAME tam e-posta adresiniz olmalı; "
                "şifre olarak hesap şifrenizi değil, Google Hesabı → Güvenlik → "
                "2 Adımlı Doğrulama açıkken üretilen 16 karakterlik Uygulama şifresini kullanın. "
                "Yeni bir Uygulama şifresi oluşturup .env içindeki SMTP_PASSWORD ile değiştirin, "
                "ardından backend konteynerini yeniden başlatın."
            )
            if self._settings.DEBUG:
                detail = f"{detail} (Ayrıntı: {exc!r})"
            raise ERPException(status_code=503, detail=detail) from exc
        except (smtplib.SMTPException, OSError) as exc:
            logger.exception("SMTP gönderimi başarısız")
            detail = "E-posta gönderilemedi. Bağlantı veya posta sunucusu ayarlarını kontrol edin."
            if self._settings.DEBUG:
                detail = f"{detail} ({exc!r})"
            raise ERPException(status_code=503, detail=detail) from exc
        except Exception as exc:
            logger.exception("SMTP beklenmeyen hata")
            detail = "Doğrulama maili gönderilemedi. Lütfen daha sonra tekrar deneyin."
            if self._settings.DEBUG:
                detail = f"{detail} ({exc!r})"
            raise ERPException(status_code=503, detail=detail) from exc

    async def send_email_verification_mail(
        self,
        *,
        to_email: str,
        full_name: str,
        token: str,
        expires_in_minutes: int,
    ) -> None:
        body = f"""
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">
          Merhaba {escape(full_name)},
        </p>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.7;">
          Hesabınızı kullanmaya devam edebilmek için e-posta adresinizi doğrulamanız gerekiyor.
        </p>
        <div style="margin:0 0 18px;padding:18px;border-radius:18px;background:#eff6ff;border:1px solid #bfdbfe;text-align:center;">
          <div style="font-size:13px;color:#1d4ed8;letter-spacing:.08em;text-transform:uppercase;">Doğrulama Kodu</div>
          <div style="margin-top:8px;font-size:32px;font-weight:700;letter-spacing:.24em;color:#0f172a;">{escape(token)}</div>
        </div>
        <p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
          Kod {expires_in_minutes} dakika boyunca geçerlidir.
        </p>
        """
        await self.send_email(
            to_email=to_email,
            subject="RUN ERP e-posta doğrulama kodu",
            html_content=self._build_shell(
                title="E-posta doğrulama",
                intro="Hesabınızı güvenli biçimde aktifleştirmek için aşağıdaki kodu kullanın.",
                body_html=body,
            ),
        )

    async def send_password_reset_mail(
        self,
        *,
        to_email: str,
        full_name: str,
        token: str,
        expires_in_minutes: int,
    ) -> None:
        body = f"""
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">
          Merhaba {escape(full_name)},
        </p>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.7;">
          Şifrenizi yenilemek için aşağıdaki doğrulama kodunu kullanabilirsiniz.
        </p>
        <div style="margin:0 0 18px;padding:18px;border-radius:18px;background:#f8fafc;border:1px solid #cbd5e1;text-align:center;">
          <div style="font-size:13px;color:#475569;letter-spacing:.08em;text-transform:uppercase;">Şifre Yenileme Kodu</div>
          <div style="margin-top:8px;font-size:32px;font-weight:700;letter-spacing:.24em;color:#0f172a;">{escape(token)}</div>
        </div>
        <p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
          Kod {expires_in_minutes} dakika boyunca geçerlidir.
        </p>
        """
        await self.send_email(
            to_email=to_email,
            subject="RUN ERP şifre yenileme kodu",
            html_content=self._build_shell(
                title="Şifre yenileme",
                intro="Hesabınıza yeniden erişebilmek için aşağıdaki kodu girin.",
                body_html=body,
            ),
        )

    async def send_admin_invite_mail(
        self,
        *,
        to_email: str,
        full_name: str,
        temp_password: str,
        role_label: str,
    ) -> None:
        login_url = f"{self._settings.FRONTEND_BASE_URL.rstrip('/')}/admin/login"
        body = f"""
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">
          Merhaba {escape(full_name or to_email)},
        </p>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.7;">
          RUN ERP yönetim paneline <strong>{escape(role_label)}</strong> yetkisiyle davet edildiniz.
          Aşağıdaki geçici parola ile giriş yapın; ilk girişte kendi kalıcı parolanızı belirleyip
          telefonunuzdaki authenticator uygulamasını (Google/Microsoft Authenticator) kuracaksınız.
        </p>
        <div style="margin:0 0 18px;padding:18px;border-radius:18px;background:#f8fafc;border:1px solid #cbd5e1;text-align:center;">
          <div style="font-size:13px;color:#475569;letter-spacing:.08em;text-transform:uppercase;">Geçici Parola</div>
          <div style="margin-top:8px;font-size:24px;font-weight:700;letter-spacing:.08em;color:#0f172a;font-family:monospace;">{escape(temp_password)}</div>
        </div>
        <div style="text-align:center;margin:0 0 8px;">
          <a href="{escape(login_url)}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#1d4ed8;color:#fff;text-decoration:none;font-weight:600;font-size:14px;">Yönetim paneline giriş</a>
        </div>
        <p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:#64748b;">
          Güvenliğiniz için bu geçici parolayı kimseyle paylaşmayın; ilk girişte değiştireceksiniz.
        </p>
        """
        await self.send_email(
            to_email=to_email,
            subject="RUN ERP yönetim paneli daveti",
            html_content=self._build_shell(
                title="Yönetim paneli daveti",
                intro="Hesabınız oluşturuldu; ilk giriş için geçici parolanız aşağıda.",
                body_html=body,
            ),
        )

    async def send_email_change_verification_mail(
        self,
        *,
        to_email: str,
        full_name: str,
        token: str,
        expires_in_minutes: int,
    ) -> None:
        body = f"""
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">
          Merhaba {escape(full_name)},
        </p>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.7;">
          Yeni e-posta adresinizi hesabınıza tanımlamak için aşağıdaki doğrulama kodunu kullanın.
        </p>
        <div style="margin:0 0 18px;padding:18px;border-radius:18px;background:#eff6ff;border:1px solid #bfdbfe;text-align:center;">
          <div style="font-size:13px;color:#1d4ed8;letter-spacing:.08em;text-transform:uppercase;">E-Posta Değişikliği Kodu</div>
          <div style="margin-top:8px;font-size:32px;font-weight:700;letter-spacing:.24em;color:#0f172a;">{escape(token)}</div>
        </div>
        <p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
          Kod {expires_in_minutes} dakika boyunca geçerlidir.
        </p>
        """
        await self.send_email(
            to_email=to_email,
            subject="RUN ERP e-posta değişikliği doğrulama kodu",
            html_content=self._build_shell(
                title="E-posta değişikliği",
                intro="Yeni e-posta adresinizi hesabınıza güvenle tanımlamak için aşağıdaki kodu girin.",
                body_html=body,
            ),
        )
