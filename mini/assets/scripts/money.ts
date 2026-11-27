// Number formats of the original client (MoneyTool in the restored Lua).
export const numberText = (value: number): string => value.toLocaleString("zh-CN");
// MoneyTool.GetMoneyString: as is below 100,000 (with thousands separators), then 万, then 亿 with one decimal.
export function moneyText(value: number): string {
  if (value < 100_000) return numberText(value);
  if (value < 100_000_000) return `${numberText(Math.floor(value / 10_000))}万`;
  const millions = Math.floor(value / 1_000_000);
  const units = Math.floor(millions / 100), remainder = millions % 100;
  const fraction = units < 100 && remainder > 0 ? `.${Math.floor(remainder / 10)}` : "";
  return `${numberText(units)}${fraction}亿`;
}
