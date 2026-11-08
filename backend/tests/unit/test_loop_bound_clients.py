"""HTTP clients are never shared across event loops (Celery runs one loop per task)."""

from __future__ import annotations

import asyncio

import httpx

from app.modules.ai.providers.base import LoopBoundClients


def test_one_client_per_loop_and_reuse_within_a_loop() -> None:
    created: list[httpx.AsyncClient] = []

    def factory() -> httpx.AsyncClient:
        client = httpx.AsyncClient(transport=httpx.MockTransport(lambda _r: httpx.Response(200)))
        created.append(client)
        return client

    holder = LoopBoundClients(factory)

    async def use_twice() -> tuple[int, int]:
        return id(holder.get()), id(holder.get())

    first = asyncio.run(use_twice())
    assert first[0] == first[1]  # same loop → same pooled client
    second = asyncio.run(use_twice())
    assert second[0] != first[0]  # new loop → new client, the stale one was dropped
    assert len(created) == 2


def test_injected_client_is_always_used() -> None:
    fixed = httpx.AsyncClient(transport=httpx.MockTransport(lambda _r: httpx.Response(200)))
    holder = LoopBoundClients(fixed=fixed)

    async def get() -> httpx.AsyncClient:
        return holder.get()

    assert asyncio.run(get()) is fixed
    assert asyncio.run(get()) is fixed
