"""Dynamic model pricing via LiteLLM's public pricing database."""

import logging
import math
import time

import httpx

logger = logging.getLogger(__name__)

LITELLM_PRICING_URL = (
    "https://raw.githubusercontent.com/BerriAI/litellm/main/"
    "model_prices_and_context_window.json"
)

# ~800 input tokens + ~200 output tokens per pipeline node (estimate)
INPUT_TOKENS_PER_NODE = 800
OUTPUT_TOKENS_PER_NODE = 200

CACHE_TTL_SECONDS = 7 * 24 * 60 * 60  # 7 days

_cache: dict[str, float] = {}
_cache_fetched_at: float = 0.0


def _is_cache_valid() -> bool:
    return bool(_cache) and (time.time() - _cache_fetched_at) < CACHE_TTL_SECONDS


async def fetch_pricing() -> tuple[dict[str, float], float]:
    """Return (prices, fetched_at) — prices maps model_id to cost_per_node."""
    global _cache, _cache_fetched_at

    if _is_cache_valid():
        return _cache, _cache_fetched_at

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(LITELLM_PRICING_URL)
            resp.raise_for_status()
            raw = resp.json()
    except Exception:
        logger.warning("Failed to fetch LiteLLM pricing data", exc_info=True)
        return _cache, _cache_fetched_at  # stale cache or empty

    if not isinstance(raw, dict):
        logger.warning("LiteLLM pricing catalog must be a JSON object")
        return _cache, _cache_fetched_at

    prices: dict[str, float] = {}
    for model_id, info in raw.items():
        if not isinstance(info, dict):
            continue
        input_cost = info.get("input_cost_per_token")
        output_cost = info.get("output_cost_per_token")
        if isinstance(input_cost, bool) or isinstance(output_cost, bool):
            continue
        try:
            input_rate = float(input_cost)
            output_rate = float(output_cost)
        except (ValueError, TypeError, OverflowError):
            continue
        if not all(math.isfinite(rate) and rate >= 0 for rate in (input_rate, output_rate)):
            continue

        cost_per_node = input_rate * INPUT_TOKENS_PER_NODE + output_rate * OUTPUT_TOKENS_PER_NODE
        if not math.isfinite(cost_per_node):
            continue
        prices[model_id] = cost_per_node

        # Also store without provider prefix (e.g. "openai/gpt-4o" → "gpt-4o")
        if "/" in model_id:
            short = model_id.split("/", 1)[1]
            if short not in prices:
                prices[short] = cost_per_node

    if not prices:
        logger.warning("LiteLLM pricing catalog contained no usable prices")
        return _cache, _cache_fetched_at

    fetched_at = time.time()
    _cache, _cache_fetched_at = prices, fetched_at
    logger.info("Loaded pricing for %d models", len(prices))
    return prices, fetched_at
