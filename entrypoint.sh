#!/bin/sh
# 大肥鱼 SQL 入门 · 容器启动：初始化数据库 -> 回放课程脚本（只做一次）-> 起页面服务。
set -e

PGDATA="${PGDATA:-/var/lib/postgresql/data}"
mkdir -p "$PGDATA" /var/run/postgresql
chown postgres:postgres "$PGDATA" /var/run/postgresql

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "[dafeiyu-sql] 初始化数据库目录 $PGDATA"
  gosu postgres initdb -D "$PGDATA" -E UTF8 --locale=C --auth-local=trust --auth-host=trust >/dev/null
  cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = ''
unix_socket_directories = '/var/run/postgresql'
dynamic_shared_memory_type = mmap
max_parallel_workers_per_gather = 0
fsync = off
synchronous_commit = off
full_page_writes = off
timezone = 'UTC'
log_min_messages = warning
shared_preload_libraries = 'pg_stat_statements'
pg_stat_statements.max = 5000
pg_stat_statements.track = all
CONF
fi

echo "[dafeiyu-sql] 启动 PostgreSQL"
gosu postgres pg_ctl -D "$PGDATA" -l /tmp/pg.log -w start >/dev/null

for _ in $(seq 1 60); do
  pg_isready -q && break
  sleep 0.5
done

if ! psql -d postgres -tAc "select 1 from pg_database where datname='pbe'" | grep -q 1; then
  echo "[dafeiyu-sql] 创建课程库 pbe"
  createdb -O postgres pbe
fi

# 回放 73 课的 SQL，脚本幂等（靠 _course_meta 标记）
node /app/server/seed.js

stop_pg() {
  gosu postgres pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  exit 0
}
trap stop_pg TERM INT

echo "[dafeiyu-sql] 页面服务监听 :${PORT:-8080}"
node /app/server/server.js &
wait $!
stop_pg
