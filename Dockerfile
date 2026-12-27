# 大肥鱼 SQL 入门：Postgres 课程内容（CC BY 4.0）+ 分栏练手页，一个镜像即一课
# 基础镜像用 postgres:17-alpine：自带 psql，镜像里既有数据库又有页面。
# 平台契约：只声明一个 TCP 端口（8080），带 sh，用 CMD 而不是 ENTRYPOINT。
FROM postgres:17-alpine

# 页面服务只需要 node 运行时，零 npm 依赖（SQL 执行走 psql 子进程）。
RUN apk add --no-cache nodejs

ENV PGDATA=/var/lib/postgresql/data \
    PGHOST=/var/run/postgresql \
    PGUSER=postgres \
    PGDATABASE=pbe \
    PORT=8080 \
    NODE_ENV=production

WORKDIR /app
COPY server/ /app/server/
COPY web/ /app/web/
COPY content/ /app/content/
COPY course.json /app/course.json
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh \
 && mkdir -p /app/state \
 && chown -R postgres:postgres /app/content /app/state

EXPOSE 8080
CMD ["/app/entrypoint.sh"]
