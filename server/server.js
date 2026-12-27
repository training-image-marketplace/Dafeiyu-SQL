'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var db = require('./db');
var course = require('./course');
var tasks = require('./tasks');
var config = require('./config');
var coursePackage = require('./package');

var PORT = Number(process.env.PORT || 8080);
var WEB = path.join(__dirname, '..', 'web');
var STATE = path.join(__dirname, '..', 'state');

// 回放失败的课（例如 COPY 需要外部文件）标成“仅阅读”
var manual = {};
try {
  var report = JSON.parse(fs.readFileSync(path.join(STATE, 'seed-report.json'), 'utf8'));
  (report.manual || []).forEach(function (item) { manual[item.id] = item.message; });
} catch (err) { /* 首次启动还没有报告 */ }

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJSON(res, code, payload) {
  var body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > (limit || 256 * 1024)) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', function () {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (err) { reject(new Error('请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

var MAX_ROWS = 200;

function trimResult(result) {
  var copy = {};
  for (var key in result) copy[key] = result[key];
  if (copy.rows && copy.rows.length > MAX_ROWS) {
    copy.rows = copy.rows.slice(0, MAX_ROWS);
    copy.truncated = true;
  }
  return copy;
}

function publicLesson(lesson) {
  return {
    id: lesson.id,
    no: lesson.no,
    slug: lesson.slug,
    title: lesson.title,
    title_zh: lesson.title_zh,
    intro_zh: lesson.intro_zh,
    unit: lesson.unit,
    grade: lesson.grade,
    has_sql: lesson.has_sql,
    has_zh: !!lesson.html_zh,
    manual: manual[lesson.id] || ''
  };
}

function courseIndex() {
  return {
    title: course.title,
    subtitle: course.subtitle,
    units: course.units,
    lessons: course.lessons.map(publicLesson),
    attribution: {
      upstream: {
        work: 'Postgres by Example',
        author: 'Dariush Abbasi',
        url: 'https://github.com/boringcollege/postgres-by-example',
        license: 'CC BY 4.0',
        license_url: 'https://creativecommons.org/licenses/by/4.0/',
        items: [
          '第 01–57 课的英文正文（content/chapters/，逐字未改）',
          '第 01–57 课的 57 个示例 SQL（content/source/，逐字未改）',
          '课程的知识组织与讲解顺序'
        ]
      },
      original: {
        license: 'MIT',
        items: [
          '第 58–73 课：进阶查询、性能工程、并发与可靠性、应用与生态（16 篇，含示例 SQL）',
          '第 01–57 课的中文译文（content/zh/）',
          '练手页面、试跑/提交、判题引擎（web/、server/）',
          '提示与参考答案的按次解锁、P1–P3 项目实战（content/tasks/）',
          '镜像与启动脚本（Dockerfile、entrypoint.sh）',
          '质检、冒烟与课程包导出工具（tools/check-zh.js、tools/smoke.js、tools/export-package.js）'
        ]
      },
      fixes: [
        '第 40 课：round(0.5) 的「银行家舍入」说法有误 —— numeric 是四舍五入得 1，只有 float8 才是向偶数取',
        '第 23 课：ROW SECURITY 应为 ROW LEVEL SECURITY',
        '第 34 课：注释写「按多列分组」，语句实际只按一列分组'
      ],
      note: '英文原文保持原样未修改，因此上面三处修正只存在于中文版；需要对照时切到英文即可看到原文。'
    }
  };
}

function lastRows(run) {
  for (var i = run.results.length - 1; i >= 0; i--) {
    if (run.results[i].kind === 'query' && run.results[i].rows) return run.results[i];
  }
  return null;
}

function rowKey(row) {
  return row.map(function (cell) { return cell === null ? '\u0000null' : String(cell); }).join('\u0001');
}

function compareRows(expectedRows, actualRows, ordered) {
  var a = expectedRows.map(rowKey);
  var b = actualRows.map(rowKey);
  if (!ordered) { a = a.slice().sort(); b = b.slice().sort(); }
  var same = a.length === b.length;
  var firstDiff = -1;
  for (var i = 0; i < Math.max(a.length, b.length) && same; i++) {
    if (a[i] !== b[i]) { same = false; firstDiff = i; }
  }
  return { same: same, first_diff: firstDiff, expected_rows: expectedRows.length, actual_rows: actualRows.length };
}

async function handleCheck(payload) {
  var lesson = course.byId[String(payload.id || '')];
  if (!lesson) return { status: 404, body: { ok: false, message: '没有这一课' } };

  var actual = await db.runScript(payload.sql || '', { atomic: true, timeoutMs: 8000 });
  if (!actual.ok) {
    return { status: 200, body: { ok: false, grade: lesson.grade, message: actual.error.message, actual_error: true } };
  }

  var grade = lesson.grade;
  if (grade === 'no-error') {
    return {
      status: 200,
      body: {
        ok: true,
        grade: grade,
        message: '跑通了。这一课含写入/建表语句，只检查不报错 —— 输出对不对，对照课程里的「To run」自己看。',
        results: actual.results.map(trimResult)
      }
    };
  }

  var expected = await db.runScript(lesson.sql, { atomic: true, timeoutMs: 15000 });
  if (!expected.ok) {
    return { status: 200, body: { ok: false, grade: 'no-error', message: '参考答案本身跑不通（' + expected.error.message.split('\n')[0] + '），这一课按“跑通即可”判定。', results: actual.results.map(trimResult) } };
  }

  var want = lastRows(expected);
  var got = lastRows(actual);
  if (!want) {
    return { status: 200, body: { ok: true, grade: 'no-error', message: '参考答案没有结果集，按“跑通即可”判定。', results: actual.results.map(trimResult) } };
  }
  if (!got) {
    return { status: 200, body: { ok: false, grade: grade, message: '你的 SQL 没有产生结果集，参考答案返回了 ' + want.rows.length + ' 行。' } };
  }

  if (grade === 'shape') {
    var shapeOk = want.columns.length === got.columns.length && want.rows.length === got.rows.length;
    return {
      status: 200,
      body: {
        ok: shapeOk,
        grade: 'shape',
        expected: trimResult({ columns: want.columns, rows: want.rows }),
        actual: trimResult({ columns: got.columns, rows: got.rows }),
        message: shapeOk
          ? '形状一致（' + got.rows.length + ' 行 × ' + got.columns.length + ' 列）。这一课的结果含自增列或随机值，只比对形状。'
          : '形状对不上：参考答案 ' + want.rows.length + ' 行 × ' + want.columns.length + ' 列，你返回 ' + got.rows.length + ' 行 × ' + got.columns.length + ' 列。'
      }
    };
  }

  var ordered = /\border\s+by\b/i.test(lesson.sql);
  var diff = compareRows(want.rows, got.rows, ordered);

  var body = {
    ok: diff.same,
    grade: grade,
    ordered: ordered,
    expected: trimResult({ columns: want.columns, rows: want.rows }),
    actual: trimResult({ columns: got.columns, rows: got.rows }),
    diff: diff
  };
  if (diff.same) {
    body.message = '与参考答案一致（' + want.rows.length + ' 行）。';
  } else if (diff.expected_rows !== diff.actual_rows) {
    body.message = '行数对不上：参考答案 ' + diff.expected_rows + ' 行，你返回 ' + diff.actual_rows + ' 行。';
  } else {
    body.message = '行数对得上（' + diff.expected_rows + ' 行），但内容不同' +
      (diff.first_diff >= 0 ? '：从第 ' + (diff.first_diff + 1) + ' 行开始' : '') + '。';
  }
  return { status: 200, body: body };
}

function serveStatic(res, pathname) {
  var rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  var file = path.resolve(WEB, rel);
  if (file !== WEB && file.indexOf(WEB + path.sep) !== 0) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

var server = http.createServer(async function (req, res) {
  var parsed = new URL(req.url, 'http://localhost');
  var pathname = parsed.pathname;

  try {
    if (pathname === '/healthz') return sendJSON(res, 200, { ok: true });
    if (pathname === '/api/course' && req.method === 'GET') return sendJSON(res, 200, courseIndex());

    if (pathname === '/api/lesson' && req.method === 'GET') {
      var lesson = course.byId[String(parsed.searchParams.get('id') || '')];
      if (!lesson) return sendJSON(res, 404, { message: '没有这一课' });
      var payload = publicLesson(lesson);
      payload.html = lesson.html;
      payload.html_zh = lesson.html_zh;
      payload.sql = lesson.sql;
      payload.terminal = lesson.terminal;
      return sendJSON(res, 200, payload);
    }

    if (pathname === '/api/run' && req.method === 'POST') {
      var body = await readBody(req);
      var started = Date.now();
      var result = await db.runScript(body.sql || '', { atomic: body.commit !== true, timeoutMs: 8000 });
      result.ms = Date.now() - started;
      result.results = result.results.map(trimResult);
      return sendJSON(res, 200, result);
    }

    if (pathname === '/api/tasks' && req.method === 'GET') return sendJSON(res, 200, tasks.list());

    if (pathname === '/api/package' && req.method === 'GET') return sendJSON(res, 200, coursePackage.build());

    if (pathname === '/api/task' && req.method === 'GET') {
      var task = tasks.detail(String(parsed.searchParams.get('id') || ''));
      if (!task) return sendJSON(res, 404, { message: '没有这个项目' });
      var thresholds = await config.get();
      task.hint_after = thresholds.hint_after;
      task.solution_after = thresholds.solution_after;
      return sendJSON(res, 200, task);
    }

    if (pathname === '/api/task/reveal' && req.method === 'POST') {
      var ask = await readBody(req);
      var revealed = await tasks.reveal(String(ask.id || ''), String(ask.case_id || ''), ask.failed);
      return sendJSON(res, 200, revealed);
    }

    if (pathname === '/api/task/submit' && req.method === 'POST') {
      var submission = await readBody(req);
      var outcome = await tasks.submit(String(submission.id || ''), submission.answers || submission.sql || '');
      return sendJSON(res, 200, outcome);
    }

    if (pathname === '/api/check' && req.method === 'POST') {
      var payload2 = await readBody(req);
      var outcome = await handleCheck(payload2);
      return sendJSON(res, outcome.status, outcome.body);
    }

    if (pathname.indexOf('/api/') === 0) return sendJSON(res, 404, { message: 'not found' });
    return serveStatic(res, pathname);
  } catch (err) {
    return sendJSON(res, 500, { message: String(err && err.message ? err.message : err) });
  }
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('[dafeiyu-sql] listening on :' + PORT);
});
