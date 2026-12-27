'use strict';

// 提示 / 参考答案的解锁次数。存在课程库的 _course_config 表里，
// 教师可以在终端直接改（不用重建镜像）：
//   psql -c "update _course_config set value='5' where key='hint_after'"
// 值为 0 表示关闭。环境变量 PBE_HINT_AFTER / PBE_SOLUTION_AFTER 只在
// 表里没有对应行时作为默认值。
var db = require('./db');

function envInt(name, fallback) {
  var raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  var n = Number(raw);
  return isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

var DEFAULTS = {
  hint_after: envInt('PBE_HINT_AFTER', 3),
  solution_after: envInt('PBE_SOLUTION_AFTER', 5)
};

var cache = null;
var cachedAt = 0;
var TTL = 3000;

async function get() {
  if (cache && Date.now() - cachedAt < TTL) return cache;

  var out = {};
  for (var key in DEFAULTS) out[key] = DEFAULTS[key];

  var result = await db.runScript('SELECT key, value FROM _course_config', { atomic: false, timeoutMs: 3000 });
  if (result.ok && result.results.length && result.results[0].rows) {
    result.results[0].rows.forEach(function (row) {
      var name = row[0];
      var value = Number(row[1]);
      if (Object.prototype.hasOwnProperty.call(out, name) && isFinite(value) && value >= 0) {
        out[name] = Math.floor(value);
      }
    });
  }

  cache = out;
  cachedAt = Date.now();
  return out;
}

module.exports = { get: get, DEFAULTS: DEFAULTS };
