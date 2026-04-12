from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """public şemasındaki tablolar için temel sınıf."""
    pass


class TenantBase(DeclarativeBase):
    """Her tenant şemasında oluşturulacak tablolar için temel sınıf.

    Bu sınıftan türeyen modeller schema belirtmez;
    çalışma anında SET search_path ile doğru şemaya yönlendirilir.
    """
    pass
