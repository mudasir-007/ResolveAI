import asyncio
import json
from collections import defaultdict
from typing import Any


class SSEBroker:
    def __init__(self) -> None:
        self._queues: dict[str, asyncio.Queue[str]] = defaultdict(asyncio.Queue)
        self._seq: dict[str, int] = defaultdict(int)

    async def publish(self, case_id: str, event: str, data: dict[str, Any]) -> None:
        self._seq[case_id] += 1
        payload = f"id: {self._seq[case_id]}\nevent: {event}\ndata: {json.dumps(data)}\n\n"
        await self._queues[case_id].put(payload)

    async def stream(self, case_id: str):
        q = self._queues[case_id]
        while True:
            yield await q.get()


sse_broker = SSEBroker()