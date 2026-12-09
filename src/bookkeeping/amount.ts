const DIGITS = '零壹贰叁肆伍陆柒捌玖';
const UNITS = ['', '拾', '佰', '仟'];
const SECTIONS = ['', '万', '亿', '万亿'];

const sectionToChinese = (section: number): string => {
  let text = '';
  let unitPos = 0;
  let pendingZero = false;
  let rest = section;
  while (rest > 0) {
    const digit = rest % 10;
    if (digit === 0) {
      if (text) pendingZero = true;
    } else {
      if (pendingZero) {
        text = DIGITS[0] + text;
        pendingZero = false;
      }
      text = DIGITS[digit] + UNITS[unitPos] + text;
    }
    unitPos += 1;
    rest = Math.floor(rest / 10);
  }
  return text;
};

/**
 * 人民币金额转大写（记账凭证打印用）
 * 1234.56 → 壹仟贰佰叁拾肆元伍角陆分
 * 10000    → 壹万元整
 * 10001    → 壹万零壹元整
 */
export function toChineseAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '';
  const negative = amount < 0;
  const value = Math.round(Math.abs(amount) * 100) / 100;
  let integer = Math.floor(value);
  const cents = Math.round((value - integer) * 100);
  const jiao = Math.floor(cents / 10);
  const fen = cents % 10;

  let result = '';
  if (integer === 0) {
    result = '零元';
  } else {
    const sections: number[] = [];
    while (integer > 0) {
      sections.push(integer % 10000);
      integer = Math.floor(integer / 10000);
    }
    for (let index = sections.length - 1; index >= 0; index -= 1) {
      const section = sections[index];
      if (section === 0) {
        if (result && !result.endsWith('零')) result += '零';
        continue;
      }
      let text = sectionToChinese(section);
      if (index < sections.length - 1 && section < 1000 && !text.startsWith('零')) {
        text = `零${text}`;
      }
      result += text + SECTIONS[index];
    }
    result = result.replace(/零+/g, '零').replace(/零$/, '');
    result += '元';
  }

  if (jiao === 0 && fen === 0) {
    result += '整';
  } else if (jiao === 0) {
    result += `零${DIGITS[fen]}分`;
  } else {
    result += `${DIGITS[jiao]}角`;
    if (fen > 0) result += `${DIGITS[fen]}分`;
  }

  return (negative ? '负' : '') + result;
}
