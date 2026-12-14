"""Bound paid model concurrency with a brief wait queue; hold slot until stream closes."""
import os
from functools import wraps
from threading import BoundedSemaphore, Lock
from flask import Response, jsonify

_slots = BoundedSemaphore(3)


def bounded_research(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        wait_seconds = max(0.0, float(os.environ.get('RESEARCH_SLOT_TIMEOUT', '6.0')))
        acquired = _slots.acquire(timeout=wait_seconds) if wait_seconds > 0 else _slots.acquire(blocking=False)
        if not acquired:
            response = jsonify({'status': 'error', 'message': '当前研究请求较多，请稍后重试。'})
            response.headers['Retry-After'] = '10'
            return response, 429

        guard = Lock()
        released = False

        def release_once():
            nonlocal released
            with guard:
                if not released:
                    released = True
                    _slots.release()

        try:
            result = view(*args, **kwargs)
            resp_obj = result[0] if isinstance(result, tuple) and result else result
            if isinstance(resp_obj, Response) and getattr(resp_obj, 'is_streamed', False):
                resp_obj.call_on_close(release_once)
                return result
            release_once()
            return result
        except BaseException:
            release_once()
            raise
    return wrapped
