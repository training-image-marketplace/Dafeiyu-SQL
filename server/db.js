'use strict';

// SQL 执行层：整段脚本交给一个 psql 会话（和终端里 psql -f 等价），
// 用 \echo 标记把输出切回逐句结果集，于是既有会话语义（事务/临时表/currval），
// 又能给前端漂亮的结果表格。
//
// 隔离：默认「试跑」把脚本包在 BEGIN ... ROLLBACK 里 —— DDL 与 DML 都不落库；
// 写不清空的话，学生跑一课 DELETE 就会把课程库的数据删掉。
var execFile = require('child_process').execFile;
var crypto = require('crypto');
var sql = require('./sql');

var PSQL = process.env.PSQL_BIN || '/usr/local/bin/psql';
var DB = process.env.PGDATABASE || 'pbe';
var MAX_BUFFER = 8 * 1024 * 1024;

// 脚本自己管事务时不能再套一层
var EXPLICIT_TX = /\b(begin|commit|rollback|savepoint|release)\b/i;
// 这些语句不能在事务块里跑，只能不包事务
var NO_TX = /\bvacuum\b|\bcreate\s+index\s+concurrently\b|\breindex\s+concurrently\b|\balter\s+system\b/i;

function buildEnv(timeoutMs, searchPath) {
  var env = {};
  for (var key in process.env) env[key] = process.env[key];
  env.PGDATABASE = DB;
  var options = ['-c statement_timeout=' + (timeoutMs || 5000)];
  if (searchPath) options.push('-c search_path=' + searchPath);
  env.PGOPTIONS = options.join(' ');
  return env;
}

function psql(args, opts, stdin) {
  opts = opts || {};
  var timeoutMs = opts.timeoutMs || 5000;
  return new Promise(function (resolve) {
    var child = execFile(PSQL, args, {
      env: buildEnv(timeoutMs, opts.searchPath),
      timeout: timeoutMs + 8000,
      maxBuffer: MAX_BUFFER
    }, function (err, stdout, stderr) {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
    if (stdin != null) child.stdin.end(stdin);
  });
}

function pickNotices(stderr) {
  return String(stderr).split('\n').filter(function (line) {
    return /^(NOTICE|WARNING):/.test(line);
  });
}

function errorLines(stderr) {
  return String(stderr).split('\n').filter(function (line) {
    return /^(ERROR|FATAL):/.test(line);
  });
}

function countFromTag(tag) {
  var parts = String(tag).split(/\s+/);
  for (var i = parts.length - 1; i >= 0; i--) {
    if (/^\d+$/.test(parts[i])) return Number(parts[i]);
  }
  return 0;
}

function splitChunks(stdout, token) {
  var marks = {};
  var lines = stdout.split('\n');
  var current = '__head__';
  marks[current] = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (line.indexOf(token) === 0) {
      current = line.slice(token.length).trim();
      marks[current] = [];
      continue;
    }
    marks[current].push(line);
  }
  return marks;
}

function parseChunk(text, kind) {
  var body = (text || '').replace(/^\n+/, '').replace(/\n\s*$/, '');
  if (kind === 'query') {
    var rows = sql.parseCSV(body);
    if (!rows.length) return { kind: 'query', columns: [], rows: [], row_count: 0, tag: 'SELECT 0' };
    var columns = rows.shift();
    var data = rows.map(function (row) {
      return row.map(function (cell) { return cell === sql.NULL_TOKEN ? null : cell; });
    });
    return { kind: 'query', columns: columns, rows: data, row_count: data.length, tag: 'SELECT ' + data.length };
  }
  var tag = body.split('\n').filter(Boolean).pop() || '';
  tag = tag.trim();
  return {
    kind: 'command',
    tag: tag,
    command: (tag.split(/\s+/)[0] || '').toUpperCase(),
    row_count: countFromTag(tag)
  };
}

async function runScript(text, opts) {
  opts = opts || {};
  var started = Date.now();
  var body = String(text || '');
  var statements = sql.splitStatements(body);

  if (!statements.length) {
    return { ok: false, error: { message: '这里还没有 SQL —— 写一句再运行。' }, results: [], notices: [], ms: 0 };
  }
  if (statements.length > 40) {
    return { ok: false, error: { message: '一次最多执行 40 条语句，请拆开跑。' }, results: [], notices: [], ms: 0 };
  }
  var blocked = sql.guard(body);
  if (blocked) {
    return { ok: false, error: { message: blocked }, results: [], notices: [], ms: 0 };
  }

  var wrapsTx = opts.atomic !== false && !EXPLICIT_TX.test(body) && !NO_TX.test(body);
  var token = '@@PBE_' + crypto.randomBytes(4).toString('hex') + '_';
  var kinds = statements.map(sql.classify);
  // 试跑时把新建的对象放进临时 schema，避免撞上课程库里已有的表；
  // schema 建在事务里，ROLLBACK 时一起消失。
  // 固定名：结果里可能带 schema 名（pg_indexes、\dt 等），随机名会让两次运行结果对不上
  var schema = wrapsTx ? 'run_scratch' : '';

  var script = '\\pset format csv\n\\pset null ' + sql.NULL_TOKEN + '\n';
  if (wrapsTx) {
    script += 'BEGIN;\n';
    script += 'DROP SCHEMA IF EXISTS ' + schema + ' CASCADE;\n';
    script += 'CREATE SCHEMA ' + schema + ';\n';
    script += 'SET LOCAL search_path = ' + schema + ', public;\n';
  }
  for (var i = 0; i < statements.length; i++) {
    script += '\\echo ' + token + i + '\n' + statements[i] + ';\n';
  }
  script += '\\echo ' + token + 'TAIL\n';   // 把 ROLLBACK 的 tag 挡在结果之外
  if (wrapsTx) script += 'ROLLBACK;\n';
  script += '\\echo ' + token + 'END\n';

  var result = await psql(
    ['-X', '-v', 'ON_ERROR_STOP=0', '-P', 'pager=off', '-f', '-'],
    { timeoutMs: opts.timeoutMs || 8000 },
    script
  );

  var chunks = splitChunks(result.stdout, token);
  var errors = errorLines(result.stderr);
  var results = [];
  var failure = null;

  for (var j = 0; j < statements.length; j++) {
    var chunk = (chunks[String(j)] || []).join('\n');
    if (errors[j] && !chunk.replace(/\s/g, '')) {
      results.push({ kind: 'failed', tag: '失败：' + errors[j], command: 'ERROR', row_count: 0 });
      if (!failure) failure = { message: errors[j], statement: statements[j] };
      if (!opts.tolerateErrors) { results.pop(); break; }
      continue;
    }
    results.push(parseChunk(chunk, kinds[j]));
  }

  return {
    ok: !failure,
    error: failure,
    results: results,
    notices: pickNotices(result.stderr),
    rolled_back: wrapsTx,
    ms: Date.now() - started
  };
}

module.exports = { runScript: runScript, psql: psql, buildEnv: buildEnv, errorLines: errorLines };
