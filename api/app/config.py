"""应用配置：全部通过环境变量注入，不在代码里写死密码。"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "voucherledger-api"
    app_env: str = "dev"

    # PostgreSQL
    database_url: str = "postgresql+psycopg://voucherledger:voucherledger@127.0.0.1:5432/voucherledger"

    # 认证
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7

    # 允许跨域的前端地址（生产同源部署时可留空）
    cors_origins: str = "http://127.0.0.1:8788,http://localhost:8788,http://127.0.0.1:3000"

    # 附件存储目录
    storage_dir: str = "./storage"

    @property
    def cors_list(self) -> list[str]:
        return [x.strip() for x in self.cors_origins.split(",") if x.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
