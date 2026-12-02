#!/bin/sh
set -eu
project_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
case "${USAGE_DATA_FILE:-}" in
    ''|/*) ;;
    *) export USAGE_DATA_FILE="$(pwd)/$USAGE_DATA_FILE" ;;
esac
npm --prefix "$project_dir/frontend" ci --no-audit --no-fund
npm --prefix "$project_dir/frontend" run build
cd "$project_dir/backend"
exec ./mvnw spring-boot:run "$@"
