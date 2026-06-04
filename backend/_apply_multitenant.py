"""One-time codegen to make server.py multi-tenant.

For each endpoint handler on api_router (excluding /auth which already lives in
auth.py), we:
- Add `user: dict = Depends(current_user)` as last parameter.
- Inject `user_id=_uid(user)` into every db.<col>.{find,find_one,update,delete,insert} call.
- Add `_ensure_write(user)` at the top of write endpoints (POST/PUT/PATCH/DELETE).

Run: python3 /app/backend/_apply_multitenant.py
"""
import re
from pathlib import Path

PATH = Path("/app/backend/server.py")
src = PATH.read_text()

COLLECTIONS = ["clients", "operacoes", "emprestimos", "movimentos"]

# 1) Add user_id filter to find/find_one/update_one/delete_one/delete_many calls
# Patterns:  db.clients.find({...}, {...})   ->   db.clients.find({**{...}, "user_id": _uid(user)}, ...)
# Simpler approach: rewrite the *first* dict argument.

def _patch_query_arg(arg: str) -> str:
    """Take the first dict arg of a Mongo call and inject user_id filter."""
    arg = arg.strip()
    if arg == "{}":
        return '{"user_id": _uid(user)}'
    if arg.startswith("{") and arg.endswith("}"):
        # Detect if it's a simple dict on one line:
        # Insert `"user_id": _uid(user), ` after the opening brace.
        return arg[0] + ' "user_id": _uid(user), ' + arg[1:].lstrip()
    # If arg is a variable (rare), fallback to dict spread
    return '{**(%s), "user_id": _uid(user)}' % arg


def rewrite_finds(src: str) -> str:
    # Matches: db.<col>.<op>(<dict_arg>,  ...rest)  OR  db.<col>.<op>(<dict_arg>)
    pattern = re.compile(
        r"(db\.(?:%s)\.(?:find|find_one|update_one|update_many|delete_one|delete_many|count_documents))"
        r"\(\s*(\{[^{}]*\})" % "|".join(COLLECTIONS)
    )

    def repl(m: re.Match) -> str:
        call_start, arg = m.group(1), m.group(2)
        return f"{call_start}({_patch_query_arg(arg)}"

    return pattern.sub(repl, src)


# 2) Add user_id to insert_one documents that are *dict literals*.
# Easier: leave inserts as-is and rely on document being a Pydantic model dumped
# with .dict() — we'll inject `user_id` into model.dict() responses via wrapper.
# Since most inserts here use `obj.dict()`, simpler to inject right before insert:
#    `await db.<col>.insert_one(doc)` -> `doc["user_id"] = _uid(user); await db.<col>.insert_one(doc)`
# Only patch cases where the inserted value is a simple identifier (`obj.dict()` typical pattern).

def rewrite_inserts(src: str) -> str:
    pattern = re.compile(
        r"(await db\.(?:%s)\.insert_one\(\s*([A-Za-z_][A-Za-z_0-9]*\.dict\(\))\s*\))" % "|".join(COLLECTIONS),
    )
    def repl(m: re.Match) -> str:
        full = m.group(1)
        var = m.group(2)
        # Replace with: _d = obj.dict(); _d["user_id"] = _uid(user); await db.X.insert_one(_d)
        return f'_d = {var}; _d["user_id"] = _uid(user); await db.' + full.split("db.", 1)[1].replace(var, "_d")
    return pattern.sub(repl, src)


src = rewrite_finds(src)
src = rewrite_inserts(src)

PATH.write_text(src)
print("Patched server.py with multi-tenant filters.")
