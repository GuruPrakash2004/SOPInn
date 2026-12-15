from app.modules.meals import meal_periods


def test_meal_periods_by_name_and_group():
    assert meal_periods("NEER DOSA", "INDIAN") == "MLD"
    assert meal_periods("BOILED EGG", "FOOD") == "M"
    assert meal_periods("EGG FRIED RICE", "FOOD") == "LD"
    assert meal_periods("PANEER TIKKA", "FOOD") == "D"
    assert meal_periods("BUFFET LUNCH", "CHINESE") == "L"
    assert meal_periods("KINGFISHER", "LIQUOR") == "MLD"
    assert meal_periods("SOMETHING NEW", None) == "MLD"
