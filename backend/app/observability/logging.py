import logging

import structlog

from app.security.redactor import redact_data


def _redact_event_dict(_logger, _method_name: str, event_dict: dict) -> dict:
    return redact_data(event_dict)


def configure_logging() -> None:
    structlog.configure(
        processors=[
            structlog.processors.TimeStamper(fmt="iso"),
            _redact_event_dict,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
    )