"""The LLM provider a one-shot "write with AI" feature would send to.

Shared by features that send user content to the provider the user configured in
Settings → LLM Providers (a remote key, a local Ollama/LM Studio, or a local CLI
agent) only after the page has shown which one: the promo scene writer and the
music AI prompt. There is no per-feature override and no fallback; the global
``OMNIVOICE_LLM_BACKEND=off`` switch (or the "off" LLM preference) stops them.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class FeatureProvider:
    provider: Any | None
    ready: bool
    reason: str | None  # None | "disabled" | "no_provider" | "unconfigured"


def resolve() -> FeatureProvider:
    """The active provider, resolved like an LLM skill that follows it."""
    from core import prefs

    from services import llm_providers

    pin = os.environ.get("OMNIVOICE_LLM_BACKEND")
    if pin == "off" or (not pin and prefs.get("llm_backend") == "off"):
        return FeatureProvider(None, False, "disabled")
    provider = llm_providers.active_provider()
    if provider is None:
        return FeatureProvider(None, False, "no_provider")
    if not llm_providers.is_configured(provider):
        return FeatureProvider(provider, False, "unconfigured")
    return FeatureProvider(provider, True, None)


def runs_here(p: Any) -> bool:
    """True when content sent to *p* stays on this machine: a local engine, a CLI
    agent, or an OpenAI-compatible server on a loopback address."""
    if p.local or p.transport == "cli":
        return True
    from urllib.parse import urlsplit

    from services import llm_providers

    try:
        host = urlsplit(llm_providers.resolve_base_url(p)).hostname or ""
    except Exception:  # noqa: BLE001 — unknown means "not here"
        return False
    return host in ("127.0.0.1", "localhost", "::1")


def describe() -> dict:
    """Client-safe: which provider, whether it runs on this machine, ready."""
    res = resolve()
    p = res.provider
    return {
        "ready": res.ready,
        "reason": res.reason,
        "provider_id": p.id if p is not None else None,
        "display_name": p.display_name if p is not None else None,
        "local": runs_here(p) if p is not None else None,
        "transport": p.transport if p is not None else None,
    }
