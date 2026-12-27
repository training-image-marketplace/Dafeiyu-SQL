'use strict';

// 极简 Markdown 渲染：覆盖课程实际用到的语法
// （标题/段落/列表/围栏代码/行内代码/粗体/斜体/链接/分隔线/引用/表格）。
var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function esc(text) {
  return String(text).replace(/[&<>]/g, function (c) { return ESCAPES[c]; });
}

function escAttr(text) {
  return esc(text).replace(/"/g, '&quot;');
}

function linkHref(href) {
  var chapter = /^(\d+)-[a-z0-9-]+\.md$/.exec(href);
  if (chapter) return '#lesson-' + chapter[1];
  if (/^[a-z0-9-]+\.md$/.test(href)) return '#' + href.replace(/\.md$/, '');
  if (href.indexOf('../source/') === 0) return '#source';
  if (href.indexOf('http') === 0) return href;
  return href;
}

function inline(text) {
  var s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (all, label, href) {
    var target = linkHref(href);
    var external = /^https?:/.test(target) ? ' target="_blank" rel="noopener"' : '';
    return '<a href="' + escAttr(target) + '"' + external + '>' + label + '</a>';
  });
  s = s.replace(/&lt;(https?:[^&\s]+)&gt;/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return s;
}

function codeBlock(code, lang) {
  var action = lang === 'sql'
    ? '<button class="load-block" data-sql="' + escAttr(code) + '" title="载入右侧练手">▶ 练手</button>'
    : '';
  return '<div class="codeblock" data-lang="' + escAttr(lang || 'text') + '">' + action +
    '<pre><code>' + esc(code) + '</code></pre></div>';
}

function render(markdown) {
  var lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  var out = [];
  var paragraph = [];
  var i = 0;

  function flushParagraph() {
    if (!paragraph.length) return;
    out.push('<p>' + inline(paragraph.join(' ')) + '</p>');
    paragraph = [];
  }

  while (i < lines.length) {
    var line = lines[i];

    if (/^\s*$/.test(line)) { flushParagraph(); i++; continue; }

    var fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      flushParagraph();
      var body = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { body.push(lines[i]); i++; }
      i++;
      out.push(codeBlock(body.join('\n'), fence[1]));
      continue;
    }

    var heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      var level = heading[1].length;
      var text = inline(heading[2]);
      if (level === 1) {
        out.push('<h1 class="lesson-title">' + text + '</h1>');
      } else {
        out.push('<h' + level + '>' + text + '</h' + level + '>');
      }
      i++;
      continue;
    }

    if (/^---+\s*$/.test(line)) { flushParagraph(); out.push('<hr>'); i++; continue; }

    // 引用块：连续以 > 开头的行
    if (/^>\s?/.test(line)) {
      flushParagraph();
      var quoted = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoted.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + quoted.map(function (q) { return '<p>' + inline(q) + '</p>'; }).join('') + '</blockquote>');
      continue;
    }

    // GFM 表格：表头行 + 分隔行（| --- | --- |）+ 数据行
    if (/^\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      flushParagraph();
      function cells(row) {
        return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) { return cell.trim(); });
      }
      var table = '<table class="md-table"><thead><tr>' +
        cells(line).map(function (cell) { return '<th>' + inline(cell) + '</th>'; }).join('') +
        '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        table += '<tr>' + cells(lines[i]).map(function (cell) { return '<td>' + inline(cell) + '</td>'; }).join('') + '</tr>';
        i++;
      }
      out.push(table + '</tbody></table>');
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      flushParagraph();
      var items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push('<li>' + inline(lines[i].replace(/^[-*]\s+/, '')) + '</li>');
        i++;
      }
      out.push('<ul>' + items.join('') + '</ul>');
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      flushParagraph();
      var oitems = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        oitems.push('<li>' + inline(lines[i].replace(/^\d+\.\s+/, '')) + '</li>');
        i++;
      }
      out.push('<ol>' + oitems.join('') + '</ol>');
      continue;
    }

    paragraph.push(line.trim());
    i++;
  }

  flushParagraph();
  return out.join('\n');
}

module.exports = { render: render };
