'use strict';

// 把课程导出成平台（大肥鱼项目实训平台）的课程包格式 pt-training-module@1，
// 平台管理员 POST /api/v1/modules/import 即可得到一门 draft 训练（任务 = 单元与项目）。
// 任务内容给的是「去哪找课、练什么」，真正的读写与判题都在镜像页面里。
var course = require('./course');
var tasks = require('./tasks');

var FORMAT = 'pt-training-module@1';

function lessonLabel(lesson) {
  return lesson.id + ' ' + (lesson.title_zh || lesson.title);
}

function build() {
  var projectList = tasks.list().projects;

  var unitTasks = course.units.map(function (unit, index) {
    var lines = unit.lessons.map(function (no) {
      var lesson = course.byId[String(no)];
      return '- ' + (lesson ? lessonLabel(lesson) : String(no));
    });
    return {
      title: '单元 ' + (index + 1) + ' · ' + unit.title_zh,
      content: unit.intro_zh + '\n\n' + lines.join('\n') +
        '\n\n在环境页面（8080 端口）左侧目录里按编号打开这些课，右侧练手。',
      sort: index + 1,
      required: true
    };
  });

  var projectTasks = projectList.map(function (project, index) {
    var detail = tasks.detail(project.id);
    return {
      title: project.title,
      content: (project.subtitle || '') + '\n\n' +
        '在环境页面的「项目实战」里打开，提交 SQL 后系统会逐条跑验收用例：\n' +
        detail.cases.map(function (item, i) {
          return (i + 1) + '. ' + item.title;
        }).join('\n'),
      sort: unitTasks.length + index + 1,
      required: true
    };
  });

  return {
    format: FORMAT,
    module: {
      code: 'dafeiyusql',   // 平台校验：只允许字母数字
      name: course.title,
      intro: 'PostgreSQL 17 实训课程：' + course.lessons.length + ' 课，中英双语，左读右练、自动判题，含 P1–P3 项目实战。',
      task_desc: '打开环境后访问 8080 端口进入课程页面（或直接在终端用 psql）。按目录顺序读课、在右侧练手；' +
        '「试跑」不会改课程库，「提交到数据库」才会落库。项目实战在目录最上方。',
      task_ref: '镜像：practical-training/dafeiyu-sql:2026.12；课程正文 CC BY 4.0 来自 Postgres by Example' +
        '（Dariush Abbasi），其余为原创 MIT；判题与 P1–P3 用例都在镜像内，不依赖平台开关与独立库。'
    },
    tasks: unitTasks.concat(projectTasks)
  };
}

module.exports = { build: build, FORMAT: FORMAT };
