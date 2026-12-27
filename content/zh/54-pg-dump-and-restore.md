# pg_dump 与 pg_restore

`pg_dump` 是 PostgreSQL 的标准备份工具。它给单个数据库产出一份一致的快照，形式可以是纯 SQL 脚本，也可以是自定义二进制归档。配套的 `pg_restore` 负责把二进制归档读回去。整集群备份（`pg_dumpall`）、按表空间的数据、时间点恢复，PostgreSQL 另有工具 —— 但「备份我的数据库」这件事，绝大多数情况 `pg_dump` 就够了。先想到它。

**本课要点：**
- 两种输出格式（纯文本 `.sql` 和自定义 `.dump`）
- 值得记住的 `pg_dump` / `pg_restore` 参数
- 只导结构、只导数据、还是两者都要
- 只包含或排除指定的表、schema
- 并行恢复以提速

**准备。** 下面这些是 shell 命令，不是 SQL，在你的终端里跑。本课的源文件只是个薄壳，用来记录这些命令。

```bash
# 纯文本 SQL 备份（人能读，能用 psql 跑）
pg_dump --dbname=postgres --format=plain --file=backup.sql

# 自定义格式备份（压缩的二进制，用 pg_restore 恢复）
pg_dump --dbname=postgres --format=custom --file=backup.dump

# 只导结构（DDL，不含数据）—— 用来复刻一个库的形状
pg_dump --schema-only --dbname=postgres --file=schema.sql

# 只导数据（不含 DDL）
pg_dump --data-only --dbname=postgres --file=data.sql

# 只导指定的表（也可以用 --exclude-table 排除）
pg_dump --table=fruits --table=orders_example --dbname=postgres --file=subset.sql

# 只导一个 schema
pg_dump --schema=app --dbname=postgres --file=app_schema.dump --format=custom

# 从自定义格式的备份恢复
pg_restore --dbname=postgres --jobs=4 --clean --if-exists backup.dump

# 恢复纯 SQL 备份
psql --dbname=postgres --file=backup.sql

# 备份集群里的每个库，加上角色和全局对象
pg_dumpall --file=cluster.sql
```

**自定义格式**（`--format=custom` 或 `-Fc`）是多数团队的选择。它默认压缩，支持并行恢复（`--jobs=N`），还能挑单个对象恢复（`pg_restore --list backup.dump` 看清单，再用 `--use-list` 挑要恢复什么）。纯文本格式更好读、好 grep，但灵活度差。

`pg_dump` 产出的永远是一份*一致*的快照 —— 它拿 `ACCESS SHARE` 锁，并在一个 repeatable read 事务里做完。新版本里长时间的 dump 不会挡住写入，但 dump 的快照可能被一个长跑的并发事务弄失效（少见）。

恢复时，`--clean --if-exists` 让恢复可重复执行：先把已有对象（如果存在）删掉再重建。配上 `--jobs=4`（并行），这就是把开发库从备份里灌回来的又快又稳的写法。

生产备份里，`pg_dump` 是策略的一部分，不是全部。*持续归档*（`archive_mode = on`）加基础备份（`pg_basebackup`）才给你时间点恢复。云上托管的 PostgreSQL 把这些都透明处理了。

运行（这是个 shell 例子 —— 记录下来的命令见 SQL 文件）：

```bash
$ pg_dump --dbname=postgres --format=custom --file=backup.dump
$ pg_restore --dbname=postgres --clean --if-exists --jobs=4 backup.dump
```

**常见坑：**
- `pg_dump` *不*导角色、表空间、复制槽 —— 那些是集群级的。用 `pg_dumpall --globals-only` 导它们。
- 往已经有这套 schema 的库恢复会冲突。用 `--clean --if-exists`，或者删库重建，或者恢复到一个空库里。
- 纯 SQL 备份用 `psql` 恢复时，默认第一条错误不会让它停 —— 加 `-v ON_ERROR_STOP=1` 让它大声失败。
- 版本不匹配：新服务端的 dump *可以*恢复到老服务端，前提是用到的特性兼容。始终用与目标服务端主版本匹配的 `pg_dump`；同版本迁移就用源服务端的版本。

**小技巧：** `pg_dump -t my_table -Fc db | pg_restore -t my_table -d other_db` 一条管道把一张表从一个库搬到另一个库 —— 不留中间文件。搬快照时很好用。

**动手试试：** 备份你的试验库，删掉一张表，再从备份恢复。跑 `pg_restore --list backup.dump` 看对象清单。试试 `pg_restore --schema-only`，在全新的库上只重建结构。

源文件：[pg-dump-and-restore.sql](../source/pg-dump-and-restore.sql)

下一课：[角色与 GRANT](55-roles-and-grant.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
