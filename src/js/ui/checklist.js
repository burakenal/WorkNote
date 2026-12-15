/*
 * Düz metinde onay kutusu: satır başındaki ☐ ve ☑ işaretleri. Not düz metin kalır; kopyalanınca da okunur.
 * Kutuya tıklamak ya da satırdayken Ctrl+Enter işaretler, Enter yeni kutu açar, satır başına [] ve boşluk yazmak kutuya dönüşür.
 */
(function (WN) {
  'use strict';

  const OPEN = '☐';
  const DONE = '☑';
  const BOX = /^(\s*)([☐☑]) ?/;
  const TYPED = /^(\s*)(?:[-*•] )?\[ ?\] $/;
  const REACH = 3; // px; kutunun bu kadar dışına tıklamak da sayılır

  /** Metindeki kutuların sayısı ve işaretli olanlar. */
  function progress(text) {
    const boxes = text.match(/^[^\S\n]*[☐☑]/gm) ?? [];
    return { total: boxes.length, done: boxes.filter((box) => box.endsWith(DONE)).length };
  }

  function lineAt(value, position) {
    const start = value.slice(0, position).lastIndexOf('\n') + 1;
    const next = value.indexOf('\n', position);
    const end = next < 0 ? value.length : next;
    return { start, end, text: value.slice(start, end) };
  }

  /** Değişiklik yazılmış gibi eklenir; value atansaydı Ctrl+Z çalışmazdı. */
  function replace(area, start, end, text) {
    area.focus({ preventScroll: true });
    area.setSelectionRange(start, end);
    if (document.execCommand(text ? 'insertText' : 'delete', false, text)) return;
    area.setRangeText(text, start, end, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Verilen konumdaki satırın kutusunu işaretler ya da işaretini kaldırır. Satırda kutu yoksa false. */
  function tick(area, position) {
    const { start, text } = lineAt(area.value, position);
    const box = text.match(BOX);
    if (!box) return false;
    const { selectionStart, selectionEnd } = area;
    const at = start + box[1].length;
    replace(area, at, at + 1, box[2] === OPEN ? DONE : OPEN);
    area.setSelectionRange(selectionStart, selectionEnd);
    return true;
  }

  /** Seçili satırlara kutu koyar; hepsinde varsa kaldırır. Madde işaretinin yerini kutu alır. */
  function toggleLines(area) {
    const { value, selectionStart: from, selectionEnd: to } = area;
    const { start } = lineAt(value, from);
    const { end } = lineAt(value, to > from && value[to - 1] === '\n' ? to - 1 : to);
    const lines = value.slice(start, end).split('\n');
    const filled = lines.filter((line) => line.trim());
    const remove = filled.length > 0 && filled.every((line) => BOX.test(line));
    const text = lines.map((line) => {
      if (lines.length > 1 && !line.trim()) return line;
      if (remove) return line.replace(BOX, '$1');
      return BOX.test(line) ? line : line.replace(/^(\s*)(?:[-*•] )?/, `$1${OPEN} `);
    }).join('\n');
    replace(area, start, end, text);
    if (lines.length > 1) area.setSelectionRange(start, start + text.length);
    else {
      const caret = Math.max(start, from + text.length - (end - start));
      area.setSelectionRange(caret, caret);
    }
  }

  /** Metin kutusu, içindeki bir karakterin yerini bildirmez; aynı yazı biçimindeki görünmez bir kopyada ölçülür. */
  function rectOf(area, at) {
    const mirror = document.createElement('div');
    const mark = document.createElement('span');
    const style = getComputedStyle(area);
    for (const name of ['font', 'letterSpacing', 'padding', 'tabSize', 'textIndent', 'wordSpacing']) mirror.style[name] = style[name];
    Object.assign(mirror.style, {
      position: 'absolute', top: '0', left: '0', visibility: 'hidden', boxSizing: 'border-box', width: `${area.clientWidth}px`,
      whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
    });
    mark.textContent = area.value[at];
    mirror.append(area.value.slice(0, at), mark);
    document.body.append(mirror);
    const rect = { left: mark.offsetLeft, top: mark.offsetTop, right: mark.offsetLeft + mark.offsetWidth, bottom: mark.offsetTop + mark.offsetHeight };
    mirror.remove();
    return rect;
  }

  function onBox(area, event) {
    const { start, text } = lineAt(area.value, area.selectionStart);
    const box = text.match(BOX);
    if (!box) return false;
    const rect = rectOf(area, start + box[1].length);
    const bounds = area.getBoundingClientRect();
    const x = event.clientX - bounds.left - area.clientLeft + area.scrollLeft;
    const y = event.clientY - bounds.top - area.clientTop + area.scrollTop;
    return x >= rect.left - REACH && x <= rect.right + REACH && y >= rect.top - REACH && y <= rect.bottom + REACH;
  }

  /** around: işaretlemeyi çağıran işlev; notlar işaretlenince hemen kaydetmek için kullanır. */
  function attach(area, around = (mark) => mark()) {
    area.addEventListener('click', (event) => {
      // Çift tıklamanın ikincisi işareti geri almasın; metin seçerken de işaretlenmesin.
      if (event.detail === 1 && area.selectionStart === area.selectionEnd && onBox(area, event)) around(() => tick(area, area.selectionStart));
    });
    area.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey) return;
      const caret = area.selectionStart;
      const { start, end, text } = lineAt(area.value, caret);
      const box = text.match(BOX);
      if (!box) return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        around(() => tick(area, caret));
      } else if (caret >= start + box[0].length) {
        event.preventDefault();
        if (text.length === box[0].length) replace(area, start, end, ''); // boş kutuda Enter listeyi bitirir
        else replace(area, caret, area.selectionEnd, `\n${box[1]}${OPEN} `);
      }
    });
    area.addEventListener('input', (event) => {
      if (event.data !== ' ') return;
      const caret = area.selectionStart;
      const { start } = lineAt(area.value, caret);
      const typed = area.value.slice(start, caret).match(TYPED);
      if (typed) replace(area, start + typed[1].length, caret, `${OPEN} `);
    });
  }

  WN.checklist = { attach, toggleLines, progress };
})(window.WN);
