'use strict';

// 质检：对比 content/chapters（英文原文）与 content/zh（中文译本），
// 并检查 58–73 原创课的结构完整性。
// 译文检查：标题格式、代码块数量、SQL/命令逐字一致、链接目标、固定小节标题。
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var EN = path.join(ROOT, 'content', 'chapters');
var ZH = path.join(ROOT, 'content', 'zh');

function fences(text) {
  var blocks = [];
  var lines = text.replace(/\r\n/g, '\n').split('\n');
  var current = null;
  for (var i = 0; i < lines.length; i++) {
    var open = /^```(\w*)\s*$/.exec(lines[i]);
    if (open) {
      if (current === null) current = { lang: open[1], lines: [] };
      else { blocks.push(current); current = null; }
      continue;
    }
    if (current !== null) current.lines.push(lines[i]);
  }
  return blocks;
}

// 去掉行注释（含行尾注释），'...' 里的 -- 不算
function stripComments(line) {
  var out = '';
  var inQuote = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    if (ch === "'") {
      if (inQuote && line[i + 1] === "'") { out += "''"; i++; continue; }
      inQuote = !inQuote;
      out += ch;
      continue;
    }
    if (!inQuote && ch === '-' && line[i + 1] === '-') break;
    out += ch;
  }
  return out;
}

// bash 块：去掉 # 注释后比较命令与输出
function bashOnly(block) {
  return block.lines
    .map(function (line) {
      var out = '';
      var inSingle = false;
      var inDouble = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (ch === '#' && !inSingle && !inDouble) break;
        out += ch;
      }
      return out.replace(/\s+$/, '');
    })
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

function sqlOnly(block) {
  return block.lines
    .map(stripComments)
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

function links(text) {
  var found = [];
  var re = /\]\(([^)]+)\)/g;
  var match;
  while ((match = re.exec(text)) !== null) found.push(match[1]);
  return found.sort();
}

var REQUIRED = ['**本课要点：**', '**常见坑：**', '**小技巧：**', '**动手试试：**'];
var problems = [];
var files = fs.readdirSync(EN).filter(function (f) { return /\.md$/.test(f); }).sort();

files.forEach(function (file) {
  var enPath = path.join(EN, file);
  var zhPath = path.join(ZH, file);
  if (!fs.existsSync(zhPath)) {
    problems.push(file + ': 缺少译文');
    return;
  }
  var en = fs.readFileSync(enPath, 'utf8');
  var zh = fs.readFileSync(zhPath, 'utf8');

  var firstLine = zh.split('\n')[0];
  if (!/^# \S/.test(firstLine)) problems.push(file + ': 第一行不是 # 标题');
  if (/Postgres by Example:/i.test(firstLine)) problems.push(file + ': 标题带了 Postgres by Example 前缀');

  var enBlocks = fences(en);
  var zhBlocks = fences(zh);
  if (enBlocks.length !== zhBlocks.length) {
    problems.push(file + ': 代码块数量不一致 en=' + enBlocks.length + ' zh=' + zhBlocks.length);
  } else {
    for (var i = 0; i < enBlocks.length; i++) {
      var a = enBlocks[i];
      var b = zhBlocks[i];
      if (a.lang !== b.lang) problems.push(file + ': 第 ' + (i + 1) + ' 个代码块语言不一致 ' + a.lang + '/' + b.lang);
      if (a.lang === 'bash' && bashOnly(a) !== bashOnly(b)) {
        problems.push(file + ': 第 ' + (i + 1) + ' 个 bash 代码块被执行内容改动');
      }
      if (a.lang === 'sql' && sqlOnly(a) !== sqlOnly(b)) {
        problems.push(file + ': 第 ' + (i + 1) + ' 个 SQL 代码块被改动');
      }
    }
  }

  var enLinks = links(en).join('|');
  var zhLinks = links(zh).join('|');
  if (enLinks !== zhLinks) problems.push(file + ': 链接目标与原文不一致');

  REQUIRED.forEach(function (header) {
    if (zh.indexOf(header) === -1) problems.push(file + ': 缺少小节 ' + header);
  });
});

// 原创课（只有中文，没有英文原文）：检查结构完整性
var originals = fs.readdirSync(ZH).filter(function (f) { return /\.md$/.test(f); }).sort()
  .filter(function (f) { return !fs.existsSync(path.join(EN, f)); });

originals.forEach(function (file) {
  var text = fs.readFileSync(path.join(ZH, file), 'utf8');
  if (!/^# \S/.test(text.split('\n')[0])) problems.push(file + '（原创）: 第一行不是 # 标题');
  var fences = (text.match(/^```/gm) || []).length;
  if (fences % 2 !== 0) problems.push(file + '（原创）: 代码围栏不成对');
  REQUIRED.forEach(function (header) {
    if (text.indexOf(header) === -1) problems.push(file + '（原创）: 缺少小节 ' + header);
  });
  if (text.indexOf('**目录：**') === -1) problems.push(file + '（原创）: 缺少目录链接');
  var slug = /^(\d+)-(.+)\.md$/.exec(file);
  if (slug) {
    var sqlPath = path.join(ROOT, 'content', 'source', slug[2] + '.sql');
    if (!fs.existsSync(sqlPath)) problems.push(file + '（原创）: 缺少 ' + slug[2] + '.sql');
  }
});

var missing = files.filter(function (f) { return !fs.existsSync(path.join(ZH, f)); });

console.log('英文原文 ' + files.length + ' 课，译文 ' + (files.length - missing.length) +
  ' 课，原创课 ' + originals.length + ' 课');
if (problems.length) {
  console.log('\n发现 ' + problems.length + ' 处问题：');
  problems.forEach(function (p) { console.log('  - ' + p); });
  process.exitCode = 1;
} else {
  console.log('全部通过：译文与原文一致，原创课结构完整。');
}
