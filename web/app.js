'use strict';

var state = {
  course: null, lesson: null, task: null, tasks: [], done: {}, busy: false, lang: 'zh',
  answers: {}, activeCase: null, fails: {}
};

function initialLang() {
  var params = new URLSearchParams(location.search);
  var fromQuery = params.get('lang');
  if (fromQuery === 'zh' || fromQuery === 'en') return fromQuery;
  var saved = localStorage.getItem('pbe.lang');
  if (saved === 'zh' || saved === 'en') return saved;
  return 'zh';
}

function lessonTitle(lesson) {
  return (state.lang === 'zh' && lesson.title_zh) ? lesson.title_zh : lesson.title;
}

function updateLangButton() {
  var button = $('lang-btn');
  button.textContent = state.lang === 'zh' ? 'EN' : '中文';
  button.title = state.lang === 'zh' ? '切换到英文原文' : '切换到中文版';
}

function paintLesson() {
  var lesson = state.lesson;
  if (!lesson) return;
  var body = $('lesson-body');
  var useZh = (state.lang === 'zh' && lesson.html_zh) || !lesson.html;
  body.innerHTML = useZh ? lesson.html_zh : lesson.html;
  var note = null;
  if (state.lang === 'zh' && !lesson.html_zh) {
    note = '本课还没有中文版，下面是英文原文。';
  } else if (state.lang === 'en' && !lesson.html) {
    note = '这一课是本项目新增的，目前只有中文版。';
  }
  if (note) {
    var banner = makeBanner('info', 'thinking', note);
    body.insertBefore(banner, body.firstChild);
  }
}

function $(id) { return document.getElementById(id); }

// 品牌表情：只用 420px 缩略图，带水印的大图不进入页面。
function brandImg(slug, className) {
  var img = document.createElement('img');
  img.src = '/brand/emoji-' + slug + '.webp';
  img.alt = '';
  img.className = className || 'banner-mascot';
  return img;
}

function makeBanner(kind, slug, text) {
  var box = document.createElement('div');
  box.className = 'banner ' + kind;
  box.appendChild(brandImg(slug, 'banner-mascot'));
  var span = document.createElement('span');
  span.textContent = text;
  box.appendChild(span);
  return box;
}

function esc(text) {
  return String(text).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}

function api(path, body) {
  var options = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : undefined;
  return fetch(path, options).then(function (res) {
    return res.json().then(function (data) {
      if (!res.ok && data && data.message) throw new Error(data.message);
      return data;
    });
  });
}

function loadDone() {
  try { return JSON.parse(localStorage.getItem('pbe.done') || '{}'); } catch (err) { return {}; }
}

function saveDone() { localStorage.setItem('pbe.done', JSON.stringify(state.done)); }

/* ---------------- 目录 ---------------- */

function renderToc(filter) {
  var list = $('toc-list');
  list.innerHTML = '';
  var keyword = (filter || '').trim().toLowerCase();

  // 项目实战放在目录最上面：它们不是「第 74 课」，而是贯穿课程的作业
  var taskGroup = renderTaskList();
  if (taskGroup) list.appendChild(taskGroup);

  state.course.units.forEach(function (unit) {
    var group = document.createElement('div');
    group.className = 'toc-unit';

    var head = document.createElement('h2');
    head.className = 'toc-head';
    head.innerHTML = '<span class="chev">▾</span>' + esc(unit.title_zh) +
      ' <span class="en">' + esc(unit.title_en) + '</span>';
    head.addEventListener('click', function () {
      group.classList.toggle('collapsed');
      head.querySelector('.chev').textContent = group.classList.contains('collapsed') ? '▸' : '▾';
    });
    group.appendChild(head);

    var visible = 0;
    unit.lessons.forEach(function (no) {
      var lesson = state.course.lessons.filter(function (l) { return l.no === no; })[0];
      if (!lesson) return;

      var label = lessonTitle(lesson);
      var haystack = (lesson.id + ' ' + lesson.title + ' ' + label).toLowerCase();
      if (keyword && haystack.indexOf(keyword) === -1) return;

      var item = document.createElement('button');
      item.className = 'toc-item';
      item.dataset.id = lesson.id;
      item.innerHTML = '<span class="no">' + esc(lesson.id) + '</span>' +
        '<span class="ttl">' + esc(label) + '</span>' +
        (state.done[lesson.id] ? '<span class="dot"></span>' : '');
      item.addEventListener('click', function () { go(lesson.id); });
      group.appendChild(item);
      visible++;
    });

    if (visible > 0) list.appendChild(group);
  });

}

function renderTaskList() {
  if (!state.tasks || !state.tasks.length) return null;
  var group = document.createElement('div');
  group.className = 'toc-unit toc-task';
  var head = document.createElement('h2');
  head.innerHTML = '<img class="toc-mascot" src="/brand/emoji-running.webp" alt="">项目实战 <span>Projects</span>';
  group.appendChild(head);

  state.tasks.forEach(function (task) {
    var item = document.createElement('button');
    item.className = 'toc-item';
    item.dataset.taskId = task.id;
    var score = taskScore(task.id);
    item.innerHTML = '<span class="no">' + esc(task.id.toUpperCase()) + '</span>' +
      '<span class="ttl">' + esc(task.title.replace(/^P\d+\s*/, '')) + '</span>' +
      (score ? '<span class="score">' + score.passed + '/' + score.total + '</span>' : '');
    item.addEventListener('click', function () { goTask(task.id); });
    group.appendChild(item);
  });
  return group;
}

function taskScore(id) {
  try { return JSON.parse(localStorage.getItem('pbe.task.' + id) || 'null'); } catch (err) { return null; }
}

function markTaskActive(id) {
  var items = document.querySelectorAll('.toc-item');
  for (var i = 0; i < items.length; i++) {
    items[i].classList.toggle('active', items[i].dataset.taskId === id);
  }
}

function loadAnswers(projectID) {
  try { return JSON.parse(localStorage.getItem('pbe.answers.' + projectID) || '{}'); }
  catch (err) { return {}; }
}

function saveAnswers() {
  if (!state.task) return;
  localStorage.setItem('pbe.answers.' + state.task.id, JSON.stringify(state.answers));
}

function loadFails(projectID) {
  try { return JSON.parse(localStorage.getItem('pbe.fails.' + projectID) || '{}'); }
  catch (err) { return {}; }
}

function saveFails() {
  if (!state.task) return;
  localStorage.setItem('pbe.fails.' + state.task.id, JSON.stringify(state.fails));
}

function failsOf(caseId) {
  return Number(state.fails[caseId]) || 0;
}

function hintUnlocked(item) {
  if (!state.task) return false;
  var after = Number(state.task.hint_after);
  if (!after || after <= 0) return false;
  return failsOf(item.id) >= after;
}

function solutionUnlocked(item) {
  if (!state.task) return false;
  var after = Number(state.task.solution_after);
  if (!after || after <= 0) return false;
  return failsOf(item.id) >= after;
}

function goTask(id) {
  api('/api/task?id=' + encodeURIComponent(id)).then(function (task) {
    state.task = task;
    state.lesson = null;
    $('lesson-body').innerHTML = task.intro_html;

    if (task.kind === 'answers') {
      state.answers = loadAnswers(task.id);
      state.fails = loadFails(task.id);
      selectCase(task.cases[0] ? task.cases[0].id : null, true);
    } else {
      state.answers = {};
      state.fails = {};
      state.activeCase = null;
      var draft = localStorage.getItem('pbe.draft.task.' + id);
      setEditor(draft !== null ? draft : (task.starter || ''));
    }

    renderTaskFoot(task);
    markTaskActive(id);
    $('course-pane').scrollTop = 0;
    clearResult();
    syncRunButtons();
  });
}

// 切换题目：先把当前编辑器的内容存回该题，再载入新题
function selectCase(caseId, initial) {
  if (!state.task) return;
  if (!initial && state.activeCase) state.answers[state.activeCase] = $('sql').value;
  state.activeCase = caseId;
  setEditor(state.answers[caseId] || '');
  saveAnswers();
  highlightCase(caseId);
  if ($('status')) $('status').textContent = '';
}

function highlightCase(caseId) {
  var items = document.querySelectorAll('.case-item');
  for (var i = 0; i < items.length; i++) {
    items[i].classList.toggle('active', items[i].dataset.caseId === caseId);
  }
}

function renderTaskFoot(task) {
  var foot = $('course-foot');
  foot.innerHTML = '';
  var hint = makeBanner('info', 'thinking', task.submission_hint || '在右侧写 SQL，点「提交作业」。');
  hint.style.width = '100%';
  foot.appendChild(hint);

  var list = document.createElement('ol');
  list.className = 'case-list';
  task.cases.forEach(function (item, index) {
    var li = document.createElement('li');
    li.dataset.caseId = item.id;

    if (task.kind === 'answers') {
      // 一问一答：点标题把这道题载进右侧编辑器
      li.className = 'case-item';
      var hintPart = '';
      if (item.hint) {
        if (hintUnlocked(item)) {
          hintPart = '<span class="case-hint">' + esc(item.hint) + '</span>';
        } else if (Number(task.hint_after) > 0) {
          hintPart = '<span class="case-hint locked">提示：再失败 ' +
            (Number(task.hint_after) - failsOf(item.id)) + ' 次解锁（已失败 ' + failsOf(item.id) + ' 次）</span>';
        }
      }
      li.innerHTML = '<span class="case-no">第 ' + (index + 1) + ' 题</span>' +
        '<span class="case-title">' + esc(item.title) + '</span>' + hintPart;
      li.addEventListener('click', function () { selectCase(item.id); });

      if (solutionUnlocked(item)) {
        var answerBtn = document.createElement('button');
        answerBtn.className = 'case-answer';
        answerBtn.textContent = '查看参考答案';
        answerBtn.addEventListener('click', function (event) {
          event.stopPropagation();
          showReference(item);
        });
        li.appendChild(answerBtn);
      }
    } else {
      li.textContent = item.title;
    }
    list.appendChild(li);
  });
  foot.appendChild(list);

  if (task.kind === 'answers') highlightCase(state.activeCase);
}

function showReference(item) {
  if (!state.task) return;
  api('/api/task/reveal', { id: state.task.id, case_id: item.id, failed: failsOf(item.id) })
    .then(function (res) {
      var box = $('result');
      box.innerHTML = '';
      var banner = makeBanner(res.ok ? 'info' : 'bad', res.ok ? 'lecture' : 'teary',
        res.ok ? ('第 ' + item.title + ' · 参考答案') : res.message);
      box.appendChild(banner);
      if (!res.ok) return;

      var pre = document.createElement('pre');
      pre.className = 'raw';
      pre.textContent = res.sql;
      box.appendChild(pre);

      var load = document.createElement('button');
      load.className = 'ghost small';
      load.textContent = '填入编辑器';
      load.addEventListener('click', function () {
        if (state.activeCase !== item.id) selectCase(item.id);
        state.answers[item.id] = res.sql;
        saveAnswers();
        setEditor(res.sql);
        focusEditor();
      });
      box.appendChild(load);
    })
    .catch(function (err) { showBanner('bad', err.message); });
}

function recordFailures(results) {
  if (!state.task || state.task.kind !== 'answers') return;
  results.forEach(function (item) {
    if (item.answered === false) return;
    if (item.ok) {
      delete state.fails[item.id];
    } else {
      state.fails[item.id] = failsOf(item.id) + 1;
    }
  });
  saveFails();
  renderTaskFoot(state.task);
}

function syncRunButtons() {
  var inTask = !!state.task;
  var answers = inTask && state.task.kind === 'answers';
  $('check-btn').textContent = answers ? '提交全部答案' : (inTask ? '提交作业' : '检查本题');
  $('load-btn').textContent = inTask ? (answers ? '清空本题' : '载入模板') : '载入本课';
  var commit = $('commit-toggle');
  commit.closest('.switch').style.display = inTask ? 'none' : '';
  // 一问一答模式下「载入/清空」已经合并成「清空本题」，右侧那个清空就多余了
  $('clear-btn').style.display = answers ? 'none' : '';
  // 任务模式下「提交作业」才是主操作
  $('check-btn').className = inTask ? 'primary' : 'ghost';
  $('run-btn').className = inTask ? 'ghost' : 'primary';
}

function markActive(id) {
  var items = document.querySelectorAll('.toc-item');
  for (var i = 0; i < items.length; i++) {
    items[i].classList.toggle('active', items[i].dataset.id === id);
  }
}

function updateProgress() {
  var total = state.course.lessons.length;
  var done = Object.keys(state.done).length;
  $('progress-text').textContent = done + ' / ' + total;
  $('progress-bar').style.width = Math.round(done / total * 100) + '%';
}

/* ---------------- 课程 ---------------- */

function go(id, params) {
  api('/api/lesson?id=' + encodeURIComponent(id)).then(function (lesson) {
    state.lesson = lesson;
    state.task = null;
    syncRunButtons();
    paintLesson();
    var draft = localStorage.getItem('pbe.draft.' + id);
    setEditor(draft !== null ? draft : (lesson.sql || ''));
    renderFoot(lesson);
    markActive(id);
    $('course-pane').scrollTop = 0;
    localStorage.setItem('pbe.last', id);
    clearResult();
    if (params && params.get('run') === '1') {
      setTimeout(function () {
        if (params.get('check') === '1') check();
        else run();
      }, 80);
    }
  }).catch(function (err) {
    $('lesson-body').innerHTML = '<p class="banner bad">' + esc(err.message) + '</p>';
  });
}

function renderFoot(lesson) {
  var foot = $('course-foot');
  foot.innerHTML = '';

  // 上一课 / 下一课：按课号走，不依赖正文里可能跳号的上游链接
  var lessons = state.course.lessons;
  var index = -1;
  for (var i = 0; i < lessons.length; i++) {
    if (lessons[i].id === lesson.id) index = i;
  }
  var nav = document.createElement('div');
  nav.className = 'lesson-nav';

  var prev = document.createElement('button');
  prev.className = 'ghost small';
  prev.textContent = '← 上一课';
  prev.disabled = index <= 0;
  if (index > 0) prev.addEventListener('click', function () { go(lessons[index - 1].id); });

  var label = document.createElement('span');
  label.className = 'lesson-index';
  label.textContent = lesson.id + ' / ' + lessons.length;

  var next = document.createElement('button');
  next.className = 'ghost small';
  next.textContent = '下一课 →';
  next.disabled = index < 0 || index >= lessons.length - 1;
  if (index >= 0 && index < lessons.length - 1) {
    next.addEventListener('click', function () { go(lessons[index + 1].id); });
  }

  nav.appendChild(prev);
  nav.appendChild(label);
  nav.appendChild(next);
  foot.appendChild(nav);
  if (lesson.manual) {
    var warn = document.createElement('div');
    warn.className = 'banner info';
    warn.style.width = '100%';
    warn.textContent = '这一课需要课程库以外的条件（' + lesson.manual + '），请在终端里按下面这条命令跑。';
    foot.appendChild(warn);
  }
  var load = document.createElement('button');
  load.className = 'ghost small';
  load.textContent = '▶ 载入本课 SQL 到右侧';
  load.addEventListener('click', function () { setEditor(lesson.sql || ''); focusEditor(); });
  foot.appendChild(load);

  var hint = document.createElement('span');
  hint.innerHTML = '终端里等价命令：<code>' + esc(lesson.terminal) + '</code>';
  foot.appendChild(hint);

  if (lesson.grade === 'no-error') {
    var grade = document.createElement('span');
    grade.innerHTML = ' · 这一课按「跑通即可」判定';
    foot.appendChild(grade);
  }
}

/* ---------------- 编辑器 ---------------- */

function setEditor(text) {
  $('sql').value = text;
  if (state.lesson) localStorage.setItem('pbe.draft.' + state.lesson.id, text);
  updateGutter();
}

function focusEditor() { $('sql').focus(); }

function updateGutter() {
  var lines = $('sql').value.split('\n').length;
  var out = [];
  for (var i = 1; i <= lines; i++) out.push(i);
  $('gutter').textContent = out.join('\n');
  $('gutter').scrollTop = $('sql').scrollTop;
}

/* ---------------- 运行 / 检查 ---------------- */

function setBusy(busy) {
  state.busy = busy;
  $('run-btn').disabled = busy;
  $('check-btn').disabled = busy;
}

function run() {
  var sql = $('sql').value;
  if (!sql.trim() || state.busy) return;
  setBusy(true);
  $('status').textContent = '执行中…';
  api('/api/run', { sql: sql, commit: $('commit-toggle').checked })
    .then(function (res) {
      setBusy(false);
      var mode = res.rolled_back ? '试跑（事务已回滚）' : '已提交到 pbe';
      $('status').textContent = (res.ok ? '完成' : '出错') + ' · ' + res.ms + ' ms · ' + mode;
      renderRun(res);
    })
    .catch(function (err) {
      setBusy(false);
      $('status').textContent = '请求失败';
      showBanner('bad', err.message);
    });
}

function submitTask() {
  if (!state.task || state.busy) return;
  var answersMode = state.task.kind === 'answers';

  var payload;
  if (answersMode) {
    if (state.activeCase) state.answers[state.activeCase] = $('sql').value;
    saveAnswers();
    var filled = 0;
    for (var key in state.answers) {
      if (String(state.answers[key] || '').trim()) filled++;
    }
    if (!filled) { showBanner('info', '还没有作答：先在左侧选题，再在右侧写查询。'); return; }
    payload = { id: state.task.id, answers: state.answers };
  } else {
    var sql = $('sql').value;
    if (!sql.trim()) { showBanner('info', '先写点 SQL 再提交。'); return; }
    payload = { id: state.task.id, sql: sql };
  }

  setBusy(true);
  $('status').textContent = '正在跑验收用例…';
  api('/api/task/submit', payload)
    .then(function (res) {
      setBusy(false);
      $('status').textContent = (res.message || '') + (res.ms ? ' · ' + res.ms + ' ms' : '');
      if (answersMode && res.results) recordFailures(res.results);
      renderSubmit(res);
      if (res.results) {
        localStorage.setItem('pbe.task.' + state.task.id, JSON.stringify({
          passed: res.passed || 0,
          total: res.total || 0
        }));
        renderToc($('search').value);
        markTaskActive(state.task.id);
      }
    })
    .catch(function (err) {
      setBusy(false);
      $('status').textContent = '提交失败';
      showBanner('bad', err.message);
    });
}

function renderSubmit(res) {
  var box = $('result');
  box.innerHTML = '';

  var banner = makeBanner(res.ok ? 'ok' : 'bad', res.ok ? 'bigcheer' : 'puffed',
    res.message || (res.ok ? '全部通过' : '还有用例没过'));
  box.appendChild(banner);

  if (!res.results || !res.results.length) return;

  var list = document.createElement('ol');
  list.className = 'case-list case-result';
  res.results.forEach(function (item) {
    var li = document.createElement('li');
    li.className = item.ok ? 'case-ok' : 'case-bad';
    var mark = document.createElement('span');
    mark.className = 'case-mark';
    mark.textContent = item.ok ? '✓' : '✗';
    var text = document.createElement('span');
    text.textContent = item.title + ' —— ' + item.message;
    li.appendChild(mark);
    li.appendChild(text);
    var source = null;
    if (state.task) {
      for (var i = 0; i < state.task.cases.length; i++) {
        if (state.task.cases[i].id === item.id) source = state.task.cases[i];
      }
    }
    if (source && source.hint && hintUnlocked(source)) {
      var hint = document.createElement('em');
      hint.textContent = source.hint;
      li.appendChild(hint);
    }
    list.appendChild(li);
  });
  box.appendChild(list);
}

function check() {
  if (state.task) { submitTask(); return; }
  if (!state.lesson || state.busy) return;
  var sql = $('sql').value;
  if (!sql.trim()) { showBanner('info', '先写点 SQL 再检查。'); return; }
  setBusy(true);
  $('status').textContent = '对照参考答案…';
  api('/api/check', { id: state.lesson.id, sql: sql })
    .then(function (res) {
      setBusy(false);
      $('status').textContent = res.ok ? '判定：通过' : '判定：未通过';
      renderCheck(res);
      if (res.ok) {
        state.done[state.lesson.id] = true;
        saveDone();
        updateProgress();
        renderToc($('search').value);
        markActive(state.lesson.id);
      }
    })
    .catch(function (err) {
      setBusy(false);
      showBanner('bad', err.message);
    });
}

/* ---------------- 结果渲染 ---------------- */

function clearResult() {
  $('status').textContent = '';
  if (state.task) {
    var answersMode = state.task.kind === 'answers';
    $('result').innerHTML = '<div class="empty-hint"><img class="empty-mascot" src="/brand/emoji-studying.webp" alt=""><p>在右边写好 SQL，然后点 <strong>' +
      (answersMode ? '提交全部答案' : '提交作业') + '</strong>（或 <kbd>⌘</kbd>+<kbd>⏎</kbd>）。</p>' +
      '<p class="dim">' + (answersMode
        ? '每题一条查询；左侧点题切换，答案会各自保留。'
        : '系统会在独立的 work schema 里执行，并逐条跑验收用例。') + '</p></div>';
    return;
  }
  $('result').innerHTML = '<div class="empty-hint"><img class="empty-mascot" src="/brand/emoji-studying.webp" alt=""><p>按 <kbd>⌘</kbd>+<kbd>⏎</kbd> 运行上面的 SQL。</p>' +
    '<p class="dim">默认「试跑」：整段脚本在一个事务里执行完后回滚，建表、改数据都不落库。</p></div>';
}

function showBanner(kind, text) {
  var box = $('result');
  box.innerHTML = '';
  var div = makeBanner(kind, kind === 'bad' ? 'teary' : 'thinking', text);
  box.appendChild(div);
}

function makeTable(columns, rows) {
  var table = document.createElement('table');
  table.className = 'grid';
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  columns.forEach(function (name) {
    var th = document.createElement('th');
    th.textContent = name;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  var tbody = document.createElement('tbody');
  rows.forEach(function (row) {
    var tr = document.createElement('tr');
    row.forEach(function (cell) {
      var td = document.createElement('td');
      if (cell === null) {
        td.textContent = 'NULL';
        td.className = 'null';
      } else {
        td.textContent = cell;
        if (/^-?\d+(\.\d+)?$/.test(cell)) td.className = 'num';
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

function renderRun(res) {
  var box = $('result');
  box.innerHTML = '';

  if (!res.ok && res.error) {
    var bad = makeBanner('bad', 'teary', res.error.message);
    box.appendChild(bad);
    if (res.error.statement) {
      var stmt = document.createElement('div');
      stmt.className = 'meta';
      stmt.textContent = '出错的语句：' + res.error.statement.split('\n')[0].slice(0, 160);
      box.appendChild(stmt);
    }
  }

  var many = (res.results || []).length > 1;
  (res.results || []).forEach(function (result, index) {
    if (many) {
      var label = document.createElement('div');
      label.className = 'meta stmt-label';
      label.textContent = '第 ' + (index + 1) + ' 句 · ' + (result.tag || result.command || '');
      box.appendChild(label);
    }
    if (result.kind === 'query') {
      box.appendChild(makeTable(result.columns, result.rows));
      if (!many) {
        var meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = result.rows.length + ' 行' + (result.truncated ? '（只显示前 200 行）' : '');
        box.appendChild(meta);
      }
    } else if (result.kind === 'script') {
      var pre = document.createElement('pre');
      pre.className = 'raw';
      pre.textContent = result.text || '（没有输出）';
      box.appendChild(pre);
    } else {
      var tag = document.createElement('div');
      tag.className = 'tag';
      tag.textContent = result.tag || result.command || 'OK';
      box.appendChild(tag);
    }
  });

  if (res.notices && res.notices.length) {
    var details = document.createElement('details');
    details.className = 'meta';
    var summary = document.createElement('summary');
    summary.textContent = res.notices.length + ' 条 NOTICE';
    details.appendChild(summary);
    var pre = document.createElement('pre');
    pre.textContent = res.notices.join('\n');
    details.appendChild(pre);
    box.appendChild(details);
  }
}

function renderCheck(res) {
  var box = $('result');
  box.innerHTML = '';

  var banner = makeBanner(res.ok ? 'ok' : 'bad', res.ok ? 'cheer' : 'teary',
    res.message || (res.ok ? '与参考答案一致' : '不一致'));
  box.appendChild(banner);

  if (res.expected && res.actual) {
    var wrap = document.createElement('div');
    wrap.className = 'split';

    var left = document.createElement('div');
    left.innerHTML = '<h4>参考答案（' + res.expected.rows.length + ' 行）</h4>';
    left.appendChild(makeTable(res.expected.columns, res.expected.rows));

    var right = document.createElement('div');
    right.innerHTML = '<h4>你的结果（' + res.actual.rows.length + ' 行）</h4>';
    right.appendChild(makeTable(res.actual.columns, res.actual.rows));

    wrap.appendChild(left);
    wrap.appendChild(right);
    box.appendChild(wrap);

    if (res.ordered) {
      var order = document.createElement('div');
      order.className = 'meta';
      order.textContent = '参考答案带 ORDER BY，行序也参与比较。';
      box.appendChild(order);
    }
  } else if (res.results) {
    renderRun({ ok: true, results: res.results });
  }
}

/* ---------------- 启动 ---------------- */

function bulletList(items) {
  return '<ul>' + items.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>';
}

function renderAbout(info) {
  var body = $('about-body');
  var up = info.upstream;
  var own = info.original;

  body.innerHTML =
    '<div class="about-mascot"><img src="/brand/emoji-lecture.webp" alt=""></div>' +
    '<h3>沿用上游（开源）</h3>' +
    '<p><strong>' + esc(up.work) + '</strong>，作者 ' + esc(up.author) + '，以 ' +
    '<a href="' + esc(up.license_url) + '" target="_blank" rel="noopener">' + esc(up.license) + '</a> 许可发布。' +
    '源仓库：<a href="' + esc(up.url) + '" target="_blank" rel="noopener">' + esc(up.url) + '</a></p>' +
    bulletList(up.items) +

    '<h3>本项目原创</h3>' +
    '<p>下面这些是「大肥鱼 SQL 入门」自己做的，以 ' + esc(own.license) + ' 许可发布：</p>' +
    bulletList(own.items) +

    '<h3>对上游的修正</h3>' +
    bulletList(info.fixes) +
    '<p class="meta">' + esc(info.note) + '</p>' +

    '<p class="meta">你在这个环境里执行的 SQL 只影响你自己的容器，销毁环境后全部清空。</p>' +
    '<p class="meta"><a href="/api/package" target="_blank" rel="noopener">导出平台课程包（JSON）</a>' +
    ' —— 平台管理员把它提交到训练模块导入接口，即可生成一门带任务清单的训练。</p>';
}

function boot() {
  api('/api/course').then(function (data) {
    state.course = data;
    state.done = loadDone();
    state.lang = initialLang();
    updateLangButton();
    $('course-title').textContent = data.title;
    $('course-subtitle').textContent = data.subtitle;
    renderToc('');

    var tasksLoaded = api('/api/tasks').then(function (result) {
      state.tasks = result.projects || [];
      renderToc($('search').value);
      if (state.task) markTaskActive(state.task.id);
    }).catch(function () { /* 没有项目也不影响课程 */ });
    updateProgress();
    renderAbout(data.attribution);

    var params = new URLSearchParams(location.search);
    if (params.get('task')) {
      tasksLoaded.then(function () { goTask(params.get('task')); });
      updateProgress();
      if (params.get('about') === '1') $('about').showModal();
      return;
    }
    var want = params.get('lesson') || localStorage.getItem('pbe.last');
    var start = data.lessons[0].id;
    for (var i = 0; i < data.lessons.length; i++) {
      if (data.lessons[i].id === want) start = want;
    }
    go(start, params);
    updateProgress();
    if (params.get('about') === '1') $('about').showModal();
  }).catch(function (err) {
    document.getElementById('lesson-body').innerHTML =
      '<div class="banner bad">课程加载失败：' + esc(err.message) + '</div>';
  });

  $('run-btn').addEventListener('click', run);
  $('check-btn').addEventListener('click', check);
  $('load-btn').addEventListener('click', function () {
    if (state.task && state.task.kind === 'answers') {
      // 一问一答模式下这个按钮是「清空本题」
      state.answers[state.activeCase] = '';
      saveAnswers();
      setEditor('');
    } else if (state.task) {
      setEditor(state.task.starter || '');
    } else if (state.lesson) {
      setEditor(state.lesson.sql || '');
    }
    focusEditor();
  });
  $('clear-btn').addEventListener('click', function () { setEditor(''); focusEditor(); });
  $('search').addEventListener('input', function (event) { renderToc(event.target.value); });
  $('about-btn').addEventListener('click', function () { $('about').showModal(); });
  $('lang-btn').addEventListener('click', function () {
    state.lang = state.lang === 'zh' ? 'en' : 'zh';
    localStorage.setItem('pbe.lang', state.lang);
    updateLangButton();
    paintLesson();
    renderToc($('search').value);
    markActive(state.lesson ? state.lesson.id : '');
  });

  $('sql').addEventListener('input', updateGutter);
  $('sql').addEventListener('scroll', function () { $('gutter').scrollTop = $('sql').scrollTop; });
  $('sql').addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      run();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      var el = event.target;
      var start = el.selectionStart;
      el.value = el.value.slice(0, start) + '  ' + el.value.slice(el.selectionEnd);
      el.selectionStart = el.selectionEnd = start + 2;
      updateGutter();
    }
  });

  document.getElementById('lesson-body').addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('.load-block') : null;
    if (!btn) return;
    setEditor(btn.getAttribute('data-sql') || '');
    focusEditor();
  });
}

document.addEventListener('DOMContentLoaded', boot);
