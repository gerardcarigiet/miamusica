import pytest


@pytest.fixture(autouse=True, scope="module")
def _reset_rate_limiters_between_modules():
    """Prevent cross-module IP rate-limit exhaustion when running all tests in one pytest process."""
    try:
        from app.security import INVITE_RATE_LIMITER, LOGIN_RATE_LIMITER, SETUP_RATE_LIMITER

        for limiter in (LOGIN_RATE_LIMITER, INVITE_RATE_LIMITER, SETUP_RATE_LIMITER):
            with limiter._lock:
                limiter._hits.clear()
    except Exception:
        pass
    yield
