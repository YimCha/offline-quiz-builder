#!/usr/bin/env sh
# 安装敏感信息 pre-commit 闸门（每个克隆只需执行一次）
set -eu

root=$(git rev-parse --show-toplevel)
hook="$root/.git/hooks/pre-commit"

cat > "$hook" <<'HOOK'
#!/bin/sh
set -eu
if command -v python >/dev/null 2>&1; then
    PY=python
elif command -v python3 >/dev/null 2>&1; then
    PY=python3
else
    echo "未找到 Python，无法执行敏感信息检查" >&2
    exit 1
fi
exec "$PY" src/check_sensitive.py
HOOK

chmod +x "$hook"
echo "已安装 pre-commit 闸门: $hook"
