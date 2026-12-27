'use strict';

// 导出平台课程包到文件：node tools/export-package.js [输出路径]
// 默认写 dist/dafeiyu-sql-module.json，然后把该文件 POST 给平台：
//   curl -b cookie -X POST $PLATFORM/api/v1/modules/import -H 'Content-Type: application/json' -d @dist/dafeiyu-sql-module.json
var fs = require('fs');
var path = require('path');
var coursePackage = require('../server/package');

var out = process.argv[2] || path.join(__dirname, '..', 'dist', 'dafeiyu-sql-module.json');
var payload = coursePackage.build();

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(payload, null, 2) + '\n');
console.log('已导出 ' + out + '：' + payload.tasks.length + ' 个任务');
