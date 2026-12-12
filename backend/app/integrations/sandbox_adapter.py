import httpx

from app.config import get_settings

settings = get_settings()


class CredCollectSandboxAdapter:
    def __init__(self) -> None:
        self.base = settings.sandbox_base_url.rstrip("/")

    async def health(self) -> dict:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(f"{self.base}/sandbox/health")
            r.raise_for_status()
            return r.json()

    async def dashboard_summary(self) -> dict:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(f"{self.base}/sandbox/dashboard/summary")
            r.raise_for_status()
            return r.json()

    async def get_endpoint(self, endpoint: str) -> dict:
        clean = endpoint.lstrip("/")
        if not clean.startswith("sandbox/"):
            clean = f"sandbox/{clean}"
        if ".." in clean or "://" in clean:
            raise ValueError("Invalid sandbox endpoint path")
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(f"{self.base}/{clean}")
            r.raise_for_status()
            return r.json()
