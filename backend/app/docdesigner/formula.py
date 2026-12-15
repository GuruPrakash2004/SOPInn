"""Safe evaluator for doc-designer formulas (UtlDocDsgrFlds.FldFormula).

Supported, as used by the legacy designer:
  #FLD#                         value of a header/total/footer field (or of the row, in detail formulas)
  + - * / ( ) numbers
  SVTCOLSUM(#COL#)              sum of a detail column
  SVTCOLSUMGROUP(#COL#, #GRP#, v)  sum of a detail column where the row's GRP equals v
  SVTROUNDOFFAMT(x)             amount that rounds x to the nearest rupee (round(x) - x)
  SVTROUND50(x)                 x rounded to the nearest 0.50
Detail rows carry SVTPRODQTY, SVTPRODRATE and SVTPRODAMOUNT for the standard item columns.
No eval(): the expression is parsed with ast and only whitelisted nodes are allowed.
"""
from __future__ import annotations

import ast
import re
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from typing import Any, Iterable, Mapping

_REF = re.compile(r"#\s*([A-Za-z0-9_]+)\s*#")
_COLUMN_FUNCS = {"SVTCOLSUM", "SVTCOLSUMGROUP"}
_VALUE_FUNCS = {"SVTROUNDOFFAMT", "SVTROUND50"}


class FormulaError(ValueError):
    pass


def money(v: Any, places: int = 2) -> float:
    """Round half-up like SQL Server numeric(…,2) does."""
    q = Decimal(1).scaleb(-places)
    return float(Decimal(str(v or 0)).quantize(q, rounding=ROUND_HALF_UP))


def refs(src: str) -> set[str]:
    return {m.upper() for m in _REF.findall(src or "")}


@lru_cache(maxsize=512)
def compile_formula(src: str) -> ast.Expression:
    expr = _REF.sub(lambda m: f"F_{m.group(1).upper()}", (src or "").strip())
    if not expr:
        raise FormulaError("empty formula")
    try:
        tree = ast.parse(expr, mode="eval")
    except SyntaxError as e:  # pragma: no cover - message only
        raise FormulaError(f"bad formula {src!r}: {e.msg}") from e
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id.upper() not in _COLUMN_FUNCS | _VALUE_FUNCS:
                raise FormulaError(f"function not allowed in {src!r}")
        elif not isinstance(node, (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Name, ast.Load,
                                   ast.Add, ast.Sub, ast.Mult, ast.Div, ast.USub, ast.UAdd)):
            raise FormulaError(f"{type(node).__name__} not allowed in {src!r}")
    return tree


def _num(v: Any) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def _col(node: ast.AST) -> str:
    if isinstance(node, ast.Name) and node.id.startswith("F_"):
        return node.id[2:]
    raise FormulaError("column functions take a #FIELD# argument")


def evaluate(src: str, values: Mapping[str, Any], detail: Iterable[Mapping[str, Any]] = ()) -> float:
    tree = compile_formula(src)
    det = list(detail)

    def ev(n: ast.AST) -> float:
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant):
            return _num(n.value)
        if isinstance(n, ast.Name):
            return _num(values.get(n.id[2:] if n.id.startswith("F_") else n.id.upper()))
        if isinstance(n, ast.UnaryOp):
            v = ev(n.operand)
            return -v if isinstance(n.op, ast.USub) else v
        if isinstance(n, ast.BinOp):
            a, b = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Add):
                return a + b
            if isinstance(n.op, ast.Sub):
                return a - b
            if isinstance(n.op, ast.Mult):
                return a * b
            return a / b if b else 0.0
        if isinstance(n, ast.Call):
            fn = n.func.id.upper()  # type: ignore[attr-defined]
            if fn == "SVTCOLSUM":
                c = _col(n.args[0])
                return sum(_num(r.get(c)) for r in det)
            if fn == "SVTCOLSUMGROUP":
                c, g = _col(n.args[0]), _col(n.args[1])
                want = ev(n.args[2])
                return sum(_num(r.get(c)) for r in det if _num(r.get(g)) == want)
            x = ev(n.args[0])
            if fn == "SVTROUNDOFFAMT":
                return money(money(x, 0) - money(x))
            return money(round(x * 2) / 2)  # SVTROUND50
        raise FormulaError("unsupported node")  # pragma: no cover

    return ev(tree)


def compute(fields: list[Mapping[str, Any]], header: dict[str, Any], detail: list[dict[str, Any]]) -> dict[str, Any]:
    """Apply designer formulas: detail formulas per row, then header/total/footer formulas.

    `fields` are registry field dicts (code, section, formula, default, order).  Values are
    rounded to 2 places as they are stored.  Formulas are re-run until stable so a formula
    may refer to a field defined later.
    """
    det_fields = [f for f in fields if f["section"] == "Detail" and f.get("formula")]
    for row in detail:
        for f in sorted(det_fields, key=lambda f: f["order"]):
            row[f["code"]] = money(evaluate(f["formula"], row))

    out = dict(header)
    for f in fields:
        if f["section"] != "Detail" and out.get(f["code"]) in (None, "") and f.get("default") not in (None, ""):
            out[f["code"]] = f["default"]
    hdr = sorted((f for f in fields if f["section"] != "Detail" and f.get("formula")), key=lambda f: f["order"])
    for _ in range(4):
        changed = False
        for f in hdr:
            v = money(evaluate(f["formula"], out, detail))
            if out.get(f["code"]) != v:
                out[f["code"]] = v
                changed = True
        if not changed:
            break
    return out
