'use strict';

// 容器首次启动时把 73 课顺序回放一遍，得到「课程初始状态」的库。
// 上游书里有些课会用到后面章节才建的表（例如 06 用 fruits，而 fruits 在 16 才 CREATE），
// 所以回放是「尽力而为」：单课失败不中断，回放结束后再逐课试跑一次，
// 只有真的跑不通的课才标成「仅阅读」。
var fs = require('fs');
var path = require('path');
var db = require('./db');
var course = require('./course');

var STATE = path.join(__dirname, '..', 'state');

async function ensureConfig() {
  var created = await db.runScript(
    'CREATE TABLE IF NOT EXISTS _course_config (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    { atomic: false }
  );
  if (!created.ok) throw new Error('无法创建配置表：' + created.error.message);
  var defaults = require('./config').DEFAULTS;
  for (var key in defaults) {
    await db.runScript(
      "INSERT INTO _course_config (key, value) VALUES ('" + key + "', '" + defaults[key] + "') ON CONFLICT (key) DO NOTHING",
      { atomic: false }
    );
  }
}

async function alreadySeeded() {
  var created = await db.runScript('CREATE TABLE IF NOT EXISTS _course_meta (done INT NOT NULL)', { atomic: false });
  if (!created.ok) throw new Error('无法创建标记表：' + created.error.message);
  var count = await db.runScript('SELECT count(*) FROM _course_meta', { atomic: false });
  if (!count.ok) throw new Error('无法读取标记表：' + count.error.message);
  return Number(count.results[0].rows[0][0]) > 0;
}

function firstLine(text) {
  return String(text || '').split('\n')[0].trim();
}

async function main() {
  await ensureConfig();
  if (await alreadySeeded()) {
    console.log('[seed] 课程库已初始化，跳过回放');
    return;
  }

  var started = Date.now();
  var replayErrors = [];

  for (var i = 0; i < course.lessons.length; i++) {
    var lesson = course.lessons[i];
    if (!lesson.sql) continue;
    var r = await db.runScript(lesson.sql, { tolerateErrors: true, atomic: false, timeoutMs: 20000 });
    if (!r.ok) {
      replayErrors.push({ id: lesson.id, title: lesson.title, message: firstLine(r.error.message) });
      console.log('[seed] 第 ' + lesson.id + ' 课回放跳过：' + firstLine(r.error.message));
    }
  }

  // 回放报错的课，再按学生的方式（试跑 schema）验一次：能跑通就不是「仅阅读」
  var manual = [];
  for (var j = 0; j < replayErrors.length; j++) {
    var item = replayErrors[j];
    var target = course.byId[item.id];
    if (target.tolerate_error) continue;
    var probe = await db.runScript(target.sql, { atomic: true, timeoutMs: 20000 });
    if (!probe.ok) {
      manual.push({ id: item.id, title: item.title, message: firstLine(probe.error.message) });
      console.log('[seed] 第 ' + item.id + ' 课不可用：' + firstLine(probe.error.message));
    }
  }

  await db.runScript('INSERT INTO _course_meta (done) VALUES (1)', { atomic: false });
  await db.runScript('ANALYZE', { atomic: false, timeoutMs: 20000 });

  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(
    path.join(STATE, 'seed-report.json'),
    JSON.stringify({
      generated_at: new Date().toISOString(),
      replay_errors: replayErrors,
      manual: manual
    }, null, 2)
  );

  console.log('[seed] 完成：用时 ' + (Date.now() - started) + 'ms，回放跳过 ' +
    replayErrors.length + ' 课，其中不可用 ' + manual.length + ' 课');
}

main().catch(function (err) {
  console.error('[seed] 初始化失败：' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
