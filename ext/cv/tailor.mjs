const ITEM = '\\item';
const ITEMIZE_END = '\\end{itemize}';
const DOCUMENT_BEGIN = '\\begin{document}';

function escapeTex(text) {
  let out = '';
  let bold = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '*' && text[i + 1] === '*') {
      out += bold ? '}' : '\\textbf{';
      bold = !bold;
      i++;
      continue;
    }
    switch (c) {
      case '\\':
        out += '\\textbackslash{}';
        break;
      case '&':
      case '%':
      case '$':
      case '#':
      case '_':
      case '{':
      case '}':
        out += '\\' + c;
        break;
      case '~':
        out += '\\textasciitilde{}';
        break;
      case '^':
        out += '\\textasciicircum{}';
        break;
      default:
        out += c;
    }
  }
  if (bold) out += '}';
  return out;
}

function findSection(source, title) {
  const marker = '\\section{' + title + '}';
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const newline = source.indexOf('\n', idx);
  if (newline === -1) return null;
  const bodyStart = newline + 1;
  const next = source.indexOf('\\section{', bodyStart);
  const bodyEnd = next === -1 ? source.length : next;
  return { bodyStart, bodyEnd };
}

function applyProfile(source, text) {
  const sec = findSection(source, 'Profile');
  if (!sec) return source;
  const lines = source.slice(sec.bodyStart, sec.bodyEnd).split('\n');
  const replacement = escapeTex(text).split('\n');
  const out = [];
  let inserted = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('%')) {
      out.push(line);
    } else if (!inserted) {
      out.push(...replacement);
      inserted = true;
    }
  }
  if (!inserted) out.unshift(...replacement);
  return source.slice(0, sec.bodyStart) + out.join('\n') + source.slice(sec.bodyEnd);
}

function replaceSkillEntry(body, key, value) {
  const marker = '\\textbf{' + key + ':}';
  const idx = body.indexOf(marker);
  if (idx === -1) return null;
  const after = idx + marker.length;
  const newline = body.indexOf('\n', after);
  const lineEnd = newline === -1 ? body.length : newline;
  const rest = body.slice(after, lineEnd);

  if (rest.trim() !== '') {
    const leading = (rest.match(/^[ \t]*/) || [''])[0];
    const brk = /\\\\$/.test(rest.replace(/\s+$/, '')) ? '\\\\' : '';
    return body.slice(0, after) + leading + escapeTex(value) + brk + body.slice(lineEnd);
  }

  const nextStart = lineEnd + 1;
  if (nextStart > body.length) return body;
  const nextNl = body.indexOf('\n', nextStart);
  const nextEnd = nextNl === -1 ? body.length : nextNl;
  const nextLine = body.slice(nextStart, nextEnd);
  const leading = (nextLine.match(/^[ \t]*/) || [''])[0];
  const brk = /\\\\$/.test(nextLine.replace(/\s+$/, '')) ? '\\\\' : '';
  return body.slice(0, nextStart) + leading + escapeTex(value) + brk + body.slice(nextEnd);
}

function applySkills(source, skills) {
  let result = source;
  for (const [key, value] of Object.entries(skills)) {
    const sec = findSection(result, 'Technical Skills');
    if (!sec) throw new Error('Unknown skill category: ' + key);
    const body = result.slice(sec.bodyStart, sec.bodyEnd);
    const updated = replaceSkillEntry(body, key, value);
    if (updated === null) throw new Error('Unknown skill category: ' + key);
    result = result.slice(0, sec.bodyStart) + updated + result.slice(sec.bodyEnd);
  }
  return result;
}

function nextCommentLine(body, from) {
  let pos = from;
  for (;;) {
    const newline = body.indexOf('\n', pos);
    if (newline === -1) return -1;
    const lineStart = newline + 1;
    let j = lineStart;
    while (j < body.length && (body[j] === ' ' || body[j] === '\t')) j++;
    if (body[j] === '%') return lineStart;
    pos = lineStart;
  }
}

function applyBullets(source, bullets) {
  const docIdx = source.indexOf(DOCUMENT_BEGIN);
  const bodyStart = docIdx === -1 ? 0 : docIdx + DOCUMENT_BEGIN.length;
  let body = source.slice(bodyStart);

  const itemIdxs = [];
  let i = 0;
  while ((i = body.indexOf(ITEM, i)) !== -1) {
    const lineStart = body.lastIndexOf('\n', i - 1) + 1;
    if (/^[ \t]*$/.test(body.slice(lineStart, i))) itemIdxs.push(i);
    i += ITEM.length;
  }

  const replacements = [];
  for (const [key, value] of Object.entries(bullets)) {
    const match = /^item-(\d+)$/.exec(key);
    const n = match ? Number(match[1]) : -1;
    if (!match || n >= itemIdxs.length) throw new Error('Unknown item id: ' + key);

    const idx = itemIdxs[n];
    let textStart = idx + ITEM.length;
    if (body[textStart] === ' ') textStart++;

    let end = body.length;
    for (const other of itemIdxs) {
      if (other > idx) {
        end = Math.min(end, other);
        break;
      }
    }
    const itemizeEnd = body.indexOf(ITEMIZE_END, textStart);
    if (itemizeEnd !== -1) end = Math.min(end, itemizeEnd);
    const comment = nextCommentLine(body, textStart);
    if (comment !== -1) end = Math.min(end, comment);

    const raw = body.slice(textStart, end);
    const trimmed = raw.replace(/[ \t\r\n]+$/, '');
    const trailing = raw.slice(trimmed.length);
    replacements.push({ start: textStart, end, text: escapeTex(value) + trailing });
  }

  replacements.sort((a, b) => b.start - a.start);
  for (const r of replacements) {
    body = body.slice(0, r.start) + r.text + body.slice(r.end);
  }
  return source.slice(0, bodyStart) + body;
}

function firstArg(raw, from) {
  const open = raw.indexOf('{', from);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return raw.slice(open + 1, i);
    }
  }
  return null;
}

function parseBlocks(body) {
  const starts = [];
  const re = /\\(project|begin\{tabularx\})/g;
  let match;
  while ((match = re.exec(body)) !== null) {
    const idx = match.index;
    const lineStart = body.lastIndexOf('\n', idx - 1) + 1;
    if (!/^[ \t]*$/.test(body.slice(lineStart, idx))) continue;
    starts.push({ idx, kind: match[1] === 'project' ? 'project' : 'tabularx' });
  }

  const blocks = [];
  let lastEnd = 0;
  for (const st of starts) {
    if (st.idx < lastEnd) continue;
    const endIdx = body.indexOf(ITEMIZE_END, st.idx);
    if (endIdx === -1) continue;
    const end = endIdx + ITEMIZE_END.length;
    lastEnd = end;
    const raw = body.slice(st.idx, end);
    const name =
      st.kind === 'project'
        ? firstArg(raw, '\\project'.length)
        : firstArg(raw, raw.indexOf('\\textbf') + '\\textbf'.length);
    if (name == null) continue;
    blocks.push({ start: st.idx, end, name, raw });
  }
  return blocks;
}

function renderProject(project) {
  if (typeof project.name !== 'string' || project.name.trim() === '') {
    throw new Error('Invalid project: name must be a non-empty string');
  }
  const url = project.url;
  if (
    typeof url !== 'string' ||
    !url.startsWith('https://') ||
    /[\\{}\s%#]/.test(url)
  ) {
    throw new Error('Invalid project: url must be an https URL without TeX characters');
  }
  if (!Array.isArray(project.bullets) || project.bullets.length === 0) {
    throw new Error('Invalid project: bullets must be a non-empty array');
  }

  let out =
    '\\project\n' +
    '    {' + escapeTex(project.name) + '}\n' +
    '    {' + escapeTex(project.stack ?? '') + '}\n' +
    '    {' + url + '}\n' +
    '\\begin{itemize}\n';
  for (const bullet of project.bullets) {
    out += '    ' + ITEM + ' ' + escapeTex(bullet) + '\n';
  }
  out += ITEMIZE_END;
  return out;
}

function applyProjects(source, projects) {
  const sec = findSection(source, 'Selected Projects');
  if (!sec) throw new Error('Unknown project: selected projects section missing');
  const body = source.slice(sec.bodyStart, sec.bodyEnd);
  const blocks = parseBlocks(body);

  const emitted = [];
  for (const entry of projects) {
    if (typeof entry === 'string') {
      const block = blocks.find(
        (b) => b.name === entry || b.name.split(' ---')[0] === entry
      );
      if (!block) throw new Error('Unknown project: ' + entry);
      emitted.push(block.raw);
    } else if (entry && typeof entry === 'object') {
      emitted.push(renderProject(entry));
    } else {
      throw new Error('Invalid project entry');
    }
  }

  if (blocks.length === 0) return source;

  const firstStart = Math.min(...blocks.map((b) => b.start));
  const lastEnd = Math.max(...blocks.map((b) => b.end));
  const rebuilt =
    body.slice(0, firstStart) +
    emitted.join('\n\n\\vspace{2pt}\n') +
    body.slice(lastEnd);
  return source.slice(0, sec.bodyStart) + rebuilt + source.slice(sec.bodyEnd);
}

export function applyTailoring(texSource, spec = {}) {
  let result = texSource;
  if (spec.profile !== undefined) result = applyProfile(result, spec.profile);
  if (spec.skills) result = applySkills(result, spec.skills);
  if (spec.bullets) result = applyBullets(result, spec.bullets);
  if (spec.projects) result = applyProjects(result, spec.projects);
  return result;
}
