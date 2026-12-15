"""Which meal periods a dish is offered in: M morning, L lunch, D dinner.

The legacy item master has no such field, so it is worked out from the dish name and group.
Drinks, ice cream and anything that matches no rule are offered all day.
"""
import re

ALL_DAY = "MLD"
ALL_DAY_GROUPS = {"LIQUOR", "ICE CREAM"}
DINNER_GROUPS = {"CHINESE", "TANDOOR"}

_DRINK_OR_EXTRA = re.compile(r"\b(WATER|JUICE|SODA|LASSI|BUTTER ?MILK|TEA|COFFEE|SOFT DRINK|CARRY BAG|PARCEL BOX|EXTRA)\b")
_MORNING = re.compile(r"DOSA|PARATHA|PARATA|BONDA|\bVADA\b|PAKODA|IDLI|UPMA|POORI|OMLETE|OMELET|BURJI|BOILED EGG|CHAPATHI")
_MAIN = re.compile(r"RICE|BIRIYANI|BIRYANI|PULAV|NOODLE|NODDLE|CURRY|MASALA|\bDAL\b|GRAVY|GREVY|KURMA|KOFTA|RASAM|RAITHA|CURD|"
                   r"ROTI|\bNAN\b|KULCHA|FULKA|PARATHA|PARATA|CHAPATHI|DOSA")
_STARTER = re.compile(r"KEBAB|KABAB|TIKKA|TAND|MANCHURIAN|CHILL|\b65\b|SOUP|\bDRY\b|\bFRY\b|WINGS|PLATTER|ROLL|LOLL?IPOP|LOLLYPOP|SUKKA|ROAST|ROST")


def meal_periods(name: str | None, group: str | None) -> str:
    n, g = (name or "").strip().upper(), (group or "").strip().upper()
    if "BUFFET LUNCH" in n:
        return "L"
    if "BUFFET DINNER" in n:
        return "D"
    if g in ALL_DAY_GROUPS or _DRINK_OR_EXTRA.search(n):
        return ALL_DAY
    found = set()
    if _MORNING.search(n):
        found.add("M")
    if _MAIN.search(n):
        found.update("LD")
    if g in DINNER_GROUPS or _STARTER.search(n):
        found.add("D")
    return "".join(p for p in ALL_DAY if p in found) or ALL_DAY
