'use strict';

// 展示层用 ⟨NULL⟩ 代替 NULL，区分于空字符串（psql -P null）。
var NULL_TOKEN = '\u27e8NULL\u27e9';
var QUERY_KEYWORDS = ['select', 'with', 'values', 'table', 'show', 'explain'];

function splitStatements(text) {
  var out = [];
  var buf = '';
  var i = 0;
  var n = text.length;

  function push() {
    var s = buf.trim();
    buf = '';
    if (s) out.push(s);
  }

  while (i < n) {
    var ch = text[i];
    var two = text.substr(i, 2);

    if (two === '--') {
      while (i < n && text[i] !== '\n') { buf += text[i]; i++; }
      continue;
    }
    if (two === '/*') {
      var depth = 1;
      buf += '/*'; i += 2;
      while (i < n && depth > 0) {
        if (text.substr(i, 2) === '/*') { depth++; buf += '/*'; i += 2; }
        else if (text.substr(i, 2) === '*/') { depth--; buf += '*/'; i += 2; }
        else { buf += text[i]; i++; }
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      var quote = ch;
      buf += quote; i++;
      while (i < n) {
        if (text[i] === quote && text[i + 1] === quote) { buf += quote + quote; i += 2; continue; }
        if (text[i] === quote) { buf += quote; i++; break; }
        buf += text[i]; i++;
      }
      continue;
    }
    if (ch === '$') {
      var tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
      if (tag) {
        var word = tag[0];
        var end = text.indexOf(word, i + word.length);
        if (end < 0) { buf += text.slice(i); i = n; continue; }
        buf += text.slice(i, end + word.length);
        i = end + word.length;
        continue;
      }
    }
    if (ch === ';') { push(); i++; continue; }
    buf += ch; i++;
  }
  push();
  return out;
}

function stripLeadingComments(text) {
  var s = text;
  for (;;) {
    s = s.replace(/^\s+/, '');
    if (s.indexOf('--') === 0) {
      var nl = s.indexOf('\n');
      if (nl < 0) return '';
      s = s.slice(nl + 1);
      continue;
    }
    if (s.indexOf('/*') === 0) {
      var end = s.indexOf('*/');
      if (end < 0) return '';
      s = s.slice(end + 2);
      continue;
    }
    return s;
  }
}

function classify(stmt) {
  var s = stripLeadingComments(stmt).trim();
  if (s.charAt(0) === '\\') return 'query'; // \dt 之类的 psql 元命令也按结果集处理
  var kw = (s.match(/^[A-Za-z]+/) || [''])[0].toLowerCase();
  if (QUERY_KEYWORDS.indexOf(kw) >= 0) return 'query';
  if (/\breturning\b/i.test(s) && (kw === 'insert' || kw === 'update' || kw === 'delete')) return 'query';
  return 'command';
}

function parseCSV(text) {
  var rows = [];
  var row = [];
  var field = '';
  var inQuotes = false;
  var i = 0;
  while (i < text.length) {
    var c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

var BLOCKED = [
  [/\b(drop|create|alter)\s+database\b/i, '课程只有一个数据库 pbe，不需要新建或删除数据库。'],
  [/\balter\s+system\b/i, '不允许修改服务器级配置（ALTER SYSTEM）。'],
  [/\bcopy\b[\s\S]*\bprogram\b/i, '不允许把结果写到外部程序（COPY ... PROGRAM）。'],
  [/\bpg_(read_file|read_binary_file|ls_dir|terminate_backend|cancel_backend)\b/i, '不允许调用管理员函数。'],
  [/^\s*\\c(onnect)?\s/m, '课程只有一个数据库 pbe，不需要切换连接。']
];

function guard(stmt) {
  for (var i = 0; i < BLOCKED.length; i++) {
    if (BLOCKED[i][0].test(stmt)) return BLOCKED[i][1];
  }
  return '';
}

module.exports = {
  NULL_TOKEN: NULL_TOKEN,
  splitStatements: splitStatements,
  classify: classify,
  parseCSV: parseCSV,
  guard: guard
};
