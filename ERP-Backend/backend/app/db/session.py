from collections.abc import AsyncGenerator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import get_settings

_settings = get_settings()

engine: AsyncEngine = create_async_engine(
    _settings.async_database_url,
    pool_size=20,
    max_overflow=10,
    pool_pre_ping=True,
    echo=_settings.DEBUG,
)


@event.listens_for(engine.sync_engine, "checkin")
def _reset_search_path(dbapi_connection, connection_record) -> None:  # noqa: ANN001
    """Havuza dönen bağlantının search_path'ini sıfırla.

    Bir önceki isteğin tenant search_path'inin sonraki
    isteklere sızmasını önler.

    DİKKAT: asyncpg adaptöründe çıplak ``cursor.execute(...)`` çağrısı örtük
    bir transaction başlatır. Bunu commit ETMEZSEK bağlantı havuza
    ``idle in transaction`` durumunda döner ve eski bir MVCC snapshot'ını
    dondurur; bu snapshot'ı paylaşan sonraki istekler yeni commit'lenmiş
    satırları GÖREMEZ (aralıklı HTTP 404 "bulunamadı" / bayat durum okuması).
    Bu yüzden SET'i çalıştırıp transaction'ı kapatıyoruz. Not: ``SET`` (LOCAL
    değil) ROLLBACK ile geri alındığından mutlaka COMMIT ile kalıcılaştırılır.
    """
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("SET search_path TO public")
    finally:
        cursor.close()
    dbapi_connection.commit()


AsyncSessionFactory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionFactory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
