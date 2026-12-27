'use strict';

// 全课冒烟：对运行中的课程服务，用每课自己的示例 SQL 走一遍「检查本题」。
// 用法：node tools/smoke.js [baseUrl]   默认 http://127.0.0.1:8080
var BASE = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8080';

async function json(url, options) {
  var res = await fetch(url, options);
  var body = await res.json();
  return { status: res.status, body: body };
}

async function main() {
  var index = (await json(BASE + '/api/course')).body;
  var failed = [];
  var slow = [];
  var started = Date.now();

  for (var i = 0; i < index.lessons.length; i++) {
    var lesson = index.lessons[i];
    var detail = (await json(BASE + '/api/lesson?id=' + encodeURIComponent(lesson.id))).body;
    var t0 = Date.now();
    var check = await json(BASE + '/api/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: lesson.id, sql: detail.sql })
    });
    var ms = Date.now() - t0;
    if (ms > 3000) slow.push(lesson.id + ' (' + ms + 'ms)');
    if (!check.body.ok) {
      failed.push({
        id: lesson.id,
        title: lesson.title_zh || lesson.title,
        message: check.body.message || '(无信息)'
      });
    }
  }

  console.log('共 ' + index.lessons.length + ' 课，用时 ' + ((Date.now() - started) / 1000).toFixed(1) + 's');
  if (slow.length) console.log('偏慢：' + slow.join('、'));
  if (!failed.length) {
    console.log('全部通过：每一课的示例 SQL 都能在页面里跑通并被判定。');
    return;
  }
  console.log('\n' + failed.length + ' 课没通过：');
  failed.forEach(function (item) {
    console.log('  - ' + item.id + ' ' + item.title + '：' + item.message);
  });
  process.exitCode = 1;
}

main().catch(function (err) {
  console.error('冒烟失败：' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
