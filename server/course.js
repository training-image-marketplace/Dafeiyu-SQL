'use strict';

var fs = require('fs');
var path = require('path');
var md = require('./md');

var ROOT = path.join(__dirname, '..');
var CONTENT = path.join(ROOT, 'content');
var config = JSON.parse(fs.readFileSync(path.join(ROOT, 'course.json'), 'utf8'));

// 结果每次都不一样的写法：不能按值比对
var NONDET = /\bnow\s*\(\s*\)|\brandom\s*\(\s*\)|\bcurrent_timestamp\b|\bcurrent_date\b|\bcurrent_time\b|\bclock_timestamp\b|\bstatement_timestamp\b|\bgen_random_uuid\b|\bnextval\b/i;
// 自增列：第一次跑是 1,2,3，第二次就是 4,5,6（nextval 不回滚）
var IDENTITY = /\b(serial|bigserial)\b|\bgenerated\s+(always|by\s+default)\s+as\s+identity\b/i;
// 执行计划与统计视图：cost/时间/扫描次数每次不同，只判「跑通」
var PLAN = /\bexplain\b|pg_stat_statements|pg_stat_user_indexes/i;

function unitFor(no) {
  for (var i = 0; i < config.units.length; i++) {
    if (no >= config.units[i].from && no <= config.units[i].to) return config.units[i];
  }
  return config.units[config.units.length - 1];
}

function gradeFor(no, sqlText) {
  if (PLAN.test(sqlText)) return 'no-error';
  if (/^\s*\\[a-z]/im.test(sqlText)) return 'no-error';   // psql 元命令输出含 schema 名等环境细节
  if (IDENTITY.test(sqlText) || NONDET.test(sqlText)) return 'shape';
  return 'rows';
}

var ZH_DIR = path.join(CONTENT, 'zh');

function load() {
  // chapters/ 是上游英文原文；zh/ 是中文译本 + 本项目原创课（新增课只有中文）
  var enDir = path.join(CONTENT, 'chapters');
  var seen = {};
  function collect(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (f) {
      if (/\.md$/.test(f)) seen[f] = true;
    });
  }
  collect(enDir);
  collect(ZH_DIR);
  var files = Object.keys(seen).sort();

  var lessons = files.map(function (file) {
    var parts = /^(\d+)-(.+)\.md$/.exec(file);
    if (!parts) return null;
    var no = Number(parts[1]);
    var slug = parts[2];
    var enPath = path.join(enDir, file);
    var hasEn = fs.existsSync(enPath);
    var raw = hasEn ? fs.readFileSync(enPath, 'utf8') : '';
    var heading = (/^#\s+(.*)$/m.exec(raw) || [null, slug])[1];
    var title = heading.replace(/^Postgres by Example:\s*/, '').trim();

    var sqlPath = path.join(CONTENT, 'source', slug + '.sql');
    var sqlText = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
    var note = (config.notes || {})[String(parts[1])] || {};

    var zhPath = path.join(ZH_DIR, file);
    var zhRaw = fs.existsSync(zhPath) ? fs.readFileSync(zhPath, 'utf8') : '';
    var zhHeading = zhRaw ? ((/^#\s+(.*)$/m.exec(zhRaw) || [null, ''])[1] || '').trim() : '';

    return {
      id: parts[1],
      no: no,
      slug: slug,
      title: hasEn ? title : (zhHeading || slug),
      origin: hasEn ? 'upstream' : 'original',
      title_zh: zhHeading || note.title_zh || '',
      intro_zh: note.intro_zh || '',
      unit: unitFor(no).id,
      html: raw ? md.render(raw) : '',
      html_zh: zhRaw ? md.render(zhRaw) : '',
      sql: sqlText,
      grade: gradeFor(no, sqlText),
      terminal: 'psql -f /app/content/source/' + slug + '.sql',
      tolerate_error: !!(note.tolerate_error),
      has_sql: sqlText.length > 0
    };
  });

  var byId = {};
  lessons.forEach(function (lesson) { byId[lesson.id] = lesson; });

  return {
    title: config.title,
    subtitle: config.subtitle,
    units: config.units.map(function (unit) {
      return {
        id: unit.id,
        title_zh: unit.title_zh,
        title_en: unit.title_en,
        intro_zh: unit.intro_zh,
        lessons: lessons.filter(function (l) { return l.unit === unit.id; }).map(function (l) { return l.no; })
      };
    }),
    lessons: lessons,
    byId: byId
  };
}

module.exports = load();
