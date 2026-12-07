#!/usr/bin/env python3
"""Generate a staging-only import from the public projects projection."""
import datetime
import json
import sys

EXPECTED = {
    2: "Hotel Management System", 3: "Library Management System",
    4: "Ask Her For Date", 5: "Appointment Booking Plugin",
    6: "Sasta Tengo", 7: "Automatic Highlight Generation",
}
EXISTING = {1: EXPECTED[7], 2: EXPECTED[2], 3: EXPECTED[3]}
FIELDS = (
    "id", "title", "description", "image", "poster", "gallery", "technologies",
    "github_url", "live_url", "category", "is_featured", "order", "created_at", "updated_at",
)


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, (bool, int)):
        return str(int(value))
    if isinstance(value, list):
        if not all(isinstance(item, str) for item in value):
            raise ValueError("Expected a list of strings")
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if not isinstance(value, str):
        raise ValueError("Unsupported field value")
    return "CONVERT(0x" + value.encode().hex() + " USING utf8mb4)" if value else "''"


def guard(predicate):
    print(f"INSERT INTO phase02_guard VALUES (IF({predicate},1,0));")


def main():
    with open(sys.argv[1], encoding="utf-8") as source:
        payload = json.load(source)
    records = payload if isinstance(payload, list) else payload["data"]
    rows = {int(row["id"]): row for row in records}
    if len(records) != len(EXPECTED) or {i: r["title"] for i, r in rows.items()} != EXPECTED:
        raise SystemExit("Unreviewed public project inventory")
    for row_id in (4, 5, 6):
        row = rows[row_id]
        row["id"] = row_id
        if type(row["order"]) is not int or row["order"] < 0 or type(row["is_featured"]) is not bool:
            raise ValueError("Invalid display fields")
        for key in ("created_at", "updated_at"):
            datetime.datetime.strptime(row[key], "%Y-%m-%d %H:%M:%S")
        for key in ("gallery", "technologies"):
            if not isinstance(row[key], list):
                raise ValueError("Expected an array")
        for key in FIELDS:
            literal(row[key])
    print("USE st_phase02;")
    print("CREATE TEMPORARY TABLE phase02_guard (ok TINYINT NOT NULL CHECK (ok=1));")
    print("START TRANSACTION;")
    for local_id, title in EXISTING.items():
        guard(f"EXISTS (SELECT 1 FROM projects WHERE id={local_id} AND BINARY title={literal(title)})")
    guard("NOT EXISTS (SELECT 1 FROM projects WHERE id=7)")
    for row_id in (4, 5, 6):
        row = rows[row_id]
        guard(f"EXISTS (SELECT 1 FROM project_types WHERE BINARY category=BINARY {literal(row['category'])})")
        exact = " AND ".join(f"BINARY `{k}` <=> BINARY {literal(row[k])}" for k in FIELDS)
        guard(f"NOT EXISTS (SELECT 1 FROM projects WHERE id={row_id} AND NOT ({exact}))")
        columns = ",".join(f"`{k}`" for k in FIELDS)
        values = ",".join(literal(row[k]) for k in FIELDS)
        print(f"INSERT INTO projects ({columns}) SELECT {values} "
              f"WHERE NOT EXISTS (SELECT 1 FROM projects WHERE id={row_id});")
    guard("(SELECT COUNT(*) FROM projects)=6")
    print("COMMIT;")


if __name__ == "__main__":
    main()
