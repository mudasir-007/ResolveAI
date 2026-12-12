from app.services.dialer_service import is_curfew_active


def test_curfew_at_1905_local():
    assert is_curfew_active(19) is True
    assert is_curfew_active(19) is True
    assert is_curfew_active(7) is True
    assert is_curfew_active(12) is False