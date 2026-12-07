#!/usr/bin/env python3
"""Convert the protected consistent snapshot to SQL for disposable MySQL."""
import json
import re
import sys


def identifier(value):
    if not re.fullmatch(r"[a-zA-Z0-9_]+", value):
        raise ValueError("Unexpected SQL identifier")
    return "`" + value + "`"


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, dict) and value.get("type") == "Buffer":
        return "X'" + bytes(value["data"]).hex() + "'"
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, str):
        return "CONVERT(X'" + value.encode().hex() + "' USING utf8mb4)"
    raise ValueError("Unsupported snapshot value")


snapshot = json.load(open(sys.argv[1], encoding="utf-8"))
if set(snapshot["schema"]) != set(snapshot["rowsData"]):
    raise SystemExit("Unexpected view or foreign object. Review before restoring.")
print("USE studio_source_recovery;")
print("SET FOREIGN_KEY_CHECKS=0;")
for table, ddl in snapshot["schema"].items():
    if not ddl.startswith("CREATE TABLE " + identifier(table) + " (") or ";" in ddl:
        raise ValueError("Unexpected table definition")
    print(ddl + ";")
print("START TRANSACTION;")
for table, rows in snapshot["rowsData"].items():
    for row in rows:
        keys = ",".join(map(identifier, row))
        values = ",".join(map(literal, row.values()))
        print(f"INSERT INTO {identifier(table)} ({keys}) VALUES ({values});")
print("COMMIT;")
print("SET FOREIGN_KEY_CHECKS=1;")
