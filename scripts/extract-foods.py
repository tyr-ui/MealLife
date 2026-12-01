"""Extract the selected numeric columns from MEXT Chapter 2 (.xlsx).

Usage: python scripts/extract-foods.py path/to/chapter2.xlsx > data/food-composition.json
Requires openpyxl for data maintenance only.
"""
import json
import re
import sys
from openpyxl import load_workbook

COLUMNS = {
    "kcal": 6, "protein": 9, "fat": 12, "carb": 20, "fiber": 18, "salt": 60,
    "calcium": 25, "magnesium": 26, "iron": 28, "zinc": 29,
    "vitaminA": 42, "vitaminC": 58,
}
IDS = (
    "01004", "01088", "04033", "04046", "06061", "06065", "06182", "06214",
    "07107", "10260", "13025", "14001", "17007", "17012",
    "01026", "01039", "01085", "02017", "02034", "03003", "04032", "04040",
    "05018", "06050", "06086", "06103", "06134", "06153", "06178", "06191",
    "06245", "06263", "06269", "08016", "09004", "09044", "10134", "10164",
    "10241", "11077", "11123", "11220", "11221", "12004", "14002", "14008",
    "16025", "17015", "17045", "11163", "06291", "08001", "01063", "13003", "08028",
)


def nutrient(cell):
    # Parentheses indicate estimated values. Preserve unknown and trace
    # separately from numeric zero rather than imputing an amount.
    if isinstance(cell, (int, float)):
        return {"value": cell, "qualifier": "table"}
    text = str(cell).strip()
    if text in ("Tr", "(Tr)"):
        return {"value": None, "qualifier": "trace"}
    if re.fullmatch(r"\d+(?:\.\d+)?", text):
        return {"value": float(text), "qualifier": "table"}
    if text.startswith("(") and text.endswith(")"):
        try:
            return {"value": float(text[1:-1]), "qualifier": "estimated"}
        except ValueError:
            pass
    return {"value": None, "qualifier": "missing"}


workbook = load_workbook(sys.argv[1], read_only=True, data_only=True)
sheet = workbook["表全体"]
if "更新日：2026年3月27日" not in next(sheet.values):
    raise SystemExit("Unexpected workbook version")
foods = {}
for row in sheet.values:
    code = row[1]
    if code in IDS:
        foods[code] = {
            "name": row[3].strip(),
            "refusePercent": row[4],
            "per100g": {key: nutrient(row[index]) for key, index in COLUMNS.items()},
        }
if set(foods) != set(IDS):
    raise SystemExit("Missing food codes")
print(json.dumps(foods, ensure_ascii=False, indent=2))
