'use strict';

// 项目实战判题，两种提交形态：
//   script（P1/P3）—— 提交一段脚本，逐条跑用例：
//     no-error     跑通即可
//     expect_error 必须失败，且 SQLSTATE 匹配（约束类题目的真正考点）
//     plan_has     执行计划里必须出现 / 不得出现指定节点（性能类题目）
//     rows         单条 SELECT 的结果集与期望逐行一致
//   answers（P2）—— 一问一答，每题提交一条 SELECT，与 reference_sql 的结果集比对
var fs = require('fs');
var path = require('path');
var md = require('./md');
var db = require('./db');
var config = require('./config');

var ROOT = path.join(__dirname, '..');
var FILE = path.join(ROOT, 'content', 'tasks', 'projects.json');
var WORK = 'work';
var SEARCH = WORK + ',public';

function firstError(stderr) {
  var lines = db.errorLines(stderr);
  if (!lines.length) lines = String(stderr).split('\n').filter(function (line) { return line.trim(); });
  return String(lines[0] || '').replace(/^ERROR:\s+/, '').trim();
}

function sqlState(stderr) {
  var match = String(stderr).match(/^ERROR:\s+([0-9A-Z]{5}):/m);
  return match ? match[1] : '';
}

function collectNodes(plan) {
  var out = [];
  var root = Array.isArray(plan) ? plan[0] : plan;
  function walk(node) {
    if (!node) return;
    if (node['Node Type']) out.push(node['Node Type']);
    (node.Plans || []).forEach(walk);
  }
  walk((root && root.Plan) || root);
  return out;
}

function load() {
  var raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  raw.projects.forEach(function (project) {
    project.intro_html = md.render(project.intro_md || '');
    project.cases = project.cases || [];
  });
  return raw;
}

var data = load();

function byId(id) {
  for (var i = 0; i < data.projects.length; i++) {
    if (data.projects[i].id === id) return data.projects[i];
  }
  return null;
}

function list() {
  return {
    projects: data.projects.map(function (project) {
      return {
        id: project.id,
        title: project.title,
        subtitle: project.subtitle || '',
        kind: project.kind || 'script',
        case_count: project.cases.length
      };
    })
  };
}

function detail(id) {
  var project = byId(id);
  if (!project) return null;
  return {
    id: project.id,
    title: project.title,
    subtitle: project.subtitle || '',
    kind: project.kind || 'script',
    intro_html: project.intro_html,
    submission_hint: project.submission_hint || '',
    starter: project.starter || '',
    cases: project.cases.map(function (item) {
      return { id: item.id, title: item.title, hint: item.hint || '', mode: item.mode };
    })
  };
}

async function resetWork() {
  await db.psql(['-X', '-q', '-c', 'DROP SCHEMA IF EXISTS ' + WORK + ' CASCADE'], { timeoutMs: 15000 });
  await db.psql(['-X', '-q', '-c', 'CREATE SCHEMA ' + WORK], { timeoutMs: 15000 });
}

function runScript(text, timeoutMs) {
  return db.psql(
    ['-X', '-v', 'ON_ERROR_STOP=1', '-P', 'pager=off', '-f', '-'],
    { timeoutMs: timeoutMs || 30000, searchPath: SEARCH },
    text
  );
}

function runOne(sqlText, timeoutMs) {
  return db.psql(
    ['-X', '-v', 'ON_ERROR_STOP=1', '-P', 'pager=off', '-v', 'VERBOSITY=verbose', '-c', sqlText],
    { timeoutMs: timeoutMs || 20000, searchPath: SEARCH }
  );
}

async function runCase(item) {
  if (item.setup) {
    var prepared = await runScript(item.setup, 20000);
    if (!prepared.ok) {
      return { id: item.id, ok: false, message: '准备数据失败：' + firstError(prepared.stderr) };
    }
  }

  if (item.mode === 'plan_has') {
    var planned = await db.psql(
      ['-X', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', 'EXPLAIN (FORMAT JSON) ' + item.sql],
      { timeoutMs: 20000, searchPath: SEARCH }
    );
    if (!planned.ok) {
      return { id: item.id, ok: false, message: '查询本身报错：' + firstError(planned.stderr) };
    }
    var plan;
    try { plan = JSON.parse(planned.stdout); } catch (err) {
      return { id: item.id, ok: false, message: '无法解析执行计划' };
    }
    var nodes = collectNodes(plan);
    var wanted = item.require || [];
    var missing = wanted.length && !wanted.some(function (name) { return nodes.indexOf(name) >= 0; });
    var forbidden = (item.forbid || []).filter(function (name) { return nodes.indexOf(name) >= 0; });
    if (missing) {
      return { id: item.id, ok: false, message: '计划里没有 ' + wanted.join(' / ') + '，实际是：' + nodes.join(' → ') };
    }
    if (forbidden.length) {
      return { id: item.id, ok: false, message: '计划里不该出现 ' + forbidden.join(' / ') + '，实际是：' + nodes.join(' → ') };
    }
    return { id: item.id, ok: true, message: '计划符合要求：' + nodes.join(' → ') };
  }

  if (item.mode === 'rows') {
    var queried = await db.psql(
      ['-X', '-q', '--csv', '-v', 'ON_ERROR_STOP=1', '-c', item.sql],
      { timeoutMs: 20000, searchPath: SEARCH }
    );
    if (!queried.ok) return { id: item.id, ok: false, message: '执行出错：' + firstError(queried.stderr) };
    var rows = require('./sql').parseCSV(queried.stdout);
    rows.shift();
    var want = (item.expect_rows || []).map(function (row) {
      return row.map(function (cell) { return cell === null ? null : String(cell); });
    });
    var got = rows.map(function (row) {
      return row.map(function (cell) { return cell === '' ? null : cell; });
    });
    var same = JSON.stringify(want) === JSON.stringify(got);
    return {
      id: item.id,
      ok: same,
      message: same ? '结果一致（' + want.length + ' 行）' : '期望 ' + JSON.stringify(want) + '，实际 ' + JSON.stringify(got)
    };
  }

  var ran = await runOne(item.sql, 20000);
  var state = sqlState(ran.stderr);

  if (item.mode === 'expect_error') {
    if (ran.ok) return { id: item.id, ok: false, message: '这条语句应该失败，但它成功了' };
    if (item.sqlstate && state !== item.sqlstate) {
      return { id: item.id, ok: false, message: '失败方式不对：错误码 ' + (state || '未知') + '，期望 ' + item.sqlstate };
    }
    return { id: item.id, ok: true, message: '按预期失败（' + (state || '有报错') + '）' };
  }

  if (!ran.ok) return { id: item.id, ok: false, message: '执行出错：' + firstError(ran.stderr) };
  return { id: item.id, ok: true, message: '通过' };
}

// ---- 一问一答（P2 这类报表题）：每个用例要学生自己写一条查询 ----

function runQueryCsv(sqlText) {
  return db.psql(
    ['-X', '-q', '--csv', '-v', 'ON_ERROR_STOP=1', '-c', sqlText],
    { timeoutMs: 20000, searchPath: SEARCH }
  );
}

function toRows(csvText) {
  var rows = require('./sql').parseCSV(csvText);
  var columns = rows.length ? rows.shift() : [];
  return {
    columns: columns,
    rows: rows.map(function (row) {
      return row.map(function (cell) { return cell === '' ? null : cell; });
    })
  };
}

function sameRows(want, got, ordered) {
  function key(row) {
    return row.map(function (cell) { return cell === null ? '\u0000' : String(cell); }).join('\u0001');
  }
  var a = want.map(key);
  var b = got.map(key);
  if (!ordered) { a = a.slice().sort(); b = b.slice().sort(); }
  if (a.length !== b.length) return { same: false, reason: '行数：参考答案 ' + a.length + ' 行，你返回 ' + b.length + ' 行' };
  for (var i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return { same: false, reason: '第 ' + (i + 1) + ' 行内容不同' };
  }
  return { same: true };
}

async function gradeAnswer(item, answerSql) {
  var text = String(answerSql || '').trim();
  if (!text) return { id: item.id, ok: false, message: '还没有作答', answered: false };

  var statements = require('./sql').splitStatements(text);
  if (statements.length !== 1) {
    return { id: item.id, ok: false, message: '一道题只提交一条查询（现在有 ' + statements.length + ' 条）', answered: true };
  }

  var reference = await runQueryCsv(item.reference_sql);
  if (!reference.ok) {
    return { id: item.id, ok: false, message: '参考答案跑不通（题目数据有问题）：' + firstError(reference.stderr) };
  }
  var actual = await runQueryCsv(statements[0]);
  if (!actual.ok) {
    return { id: item.id, ok: false, message: '查询报错：' + firstError(actual.stderr) };
  }

  var want = toRows(reference.stdout);
  var got = toRows(actual.stdout);
  var ordered = /\border\s+by\b/i.test(item.reference_sql);
  var diff = sameRows(want.rows, got.rows, ordered);

  return {
    id: item.id,
    ok: diff.same,
    answered: true,
    message: diff.same ? '与参考答案一致（' + want.rows.length + ' 行）' : diff.reason,
    expected: { columns: want.columns, rows: want.rows.slice(0, 30) },
    actual: { columns: got.columns, rows: got.rows.slice(0, 30) }
  };
}

async function submitAnswers(project, answers) {
  var started = Date.now();
  await resetWork();

  if (project.setup) {
    var prepared = await runScript((project.setup || []).join('\n'), 60000);
    if (!prepared.ok) return { ok: false, message: '项目初始数据准备失败：' + firstError(prepared.stderr) };
  }

  var results = [];
  for (var i = 0; i < project.cases.length; i++) {
    var item = project.cases[i];
    var result = await gradeAnswer(item, (answers || {})[item.id]);
    if (result.ok === false && !result.message) result.message = '未通过';
    results.push(result);
  }

  var passed = results.filter(function (item) { return item.ok; }).length;
  return {
    ok: passed === results.length,
    passed: passed,
    total: results.length,
    results: results,
    message: passed === results.length
      ? '全部通过（' + passed + '/' + results.length + '）'
      : '通过 ' + passed + '/' + results.length + ' 题',
    ms: Date.now() - started
  };
}

// 连续失败到阈值后，服务端才把参考答案放出来（阈值见 _course_config）
async function reveal(id, caseId, failed) {
  var project = byId(id);
  if (!project || project.kind !== 'answers') {
    return { ok: false, message: '这个项目不支持查看参考答案' };
  }
  var item = null;
  for (var i = 0; i < project.cases.length; i++) {
    if (project.cases[i].id === caseId) item = project.cases[i];
  }
  if (!item) return { ok: false, message: '没有这道题' };

  var cfg = await config.get();
  if (cfg.solution_after <= 0) return { ok: false, message: '本课程关闭了参考答案' };
  var count = Number(failed) || 0;
  if (count < cfg.solution_after) {
    return { ok: false, message: '还差 ' + (cfg.solution_after - count) + ' 次失败才能查看参考答案' };
  }
  return { ok: true, sql: item.reference_sql, hint: item.hint || '' };
}

async function submit(id, studentSql) {
  var project = byId(id);
  if (!project) return { ok: false, message: '没有这个项目' };

  // P2 这类「一问一答」走另一条分支，P1/P3 的提交逻辑不受影响
  if (project.kind === 'answers') {
    if (!studentSql || typeof studentSql !== 'object') {
      return { ok: false, message: '这个项目要按题提交答案' };
    }
    return submitAnswers(project, studentSql);
  }

  var started = Date.now();
  await resetWork();

  if (project.setup) {
    var prepared = await runScript((project.setup || []).join('\n'), 60000);
    if (!prepared.ok) return { ok: false, message: '项目初始数据准备失败：' + firstError(prepared.stderr) };
  }

  if (!String(studentSql || '').trim()) {
    return { ok: false, message: '还没有提交任何 SQL。' };
  }

  var submitted = await runScript(studentSql, 60000);
  if (!submitted.ok) {
    return { ok: false, message: '提交的 SQL 执行失败：' + firstError(submitted.stderr), results: [] };
  }

  var results = [];
  for (var i = 0; i < project.cases.length; i++) {
    results.push(await runCase(project.cases[i]));
  }

  var passed = results.filter(function (item) { return item.ok; }).length;
  return {
    ok: passed === results.length,
    passed: passed,
    total: results.length,
    results: results,
    message: passed === results.length
      ? '用例全部通过（' + passed + '/' + results.length + '）'
      : '通过 ' + passed + '/' + results.length + ' 个用例',
    ms: Date.now() - started
  };
}

module.exports = { list: list, detail: detail, submit: submit, reveal: reveal };
