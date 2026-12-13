import Inner from '../ledger-query';

/** 科目余额表：复用账簿/报表页，带上默认页签，菜单里可单独点进来 */
export default function Page() {
  return <Inner fixedTab="trial" />;
}
