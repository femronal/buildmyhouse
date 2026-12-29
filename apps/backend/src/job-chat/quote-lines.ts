import { pricesAreInSource } from './job-chat.policy';

export type QuoteLine = {
  item: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
  flag?: string | null;
  ask?: string | null;
};

function digitsOf(value: number) {
  return String(Math.round(value));
}

export function numberInSource(amount: number | null | undefined, source: string): boolean {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return false;
  return pricesAreInSource(amount, source);
}

export function checkQuoteLines(lines: QuoteLine[], source: string): QuoteLine[] {
  return (lines || []).map((line) => {
    const quantity = line.quantity != null && Number(line.quantity) > 0 ? Number(line.quantity) : null;
    let unitPrice = line.unitPrice != null && Number(line.unitPrice) > 0 ? Math.round(Number(line.unitPrice)) : null;
    let amount = line.amount != null && Number(line.amount) > 0 ? Math.round(Number(line.amount)) : null;
    if (unitPrice && !numberInSource(unitPrice, source)) unitPrice = null;
    if (amount && !numberInSource(amount, source)) amount = null;
    if (quantity && !source.includes(String(quantity)) && !source.includes(digitsOf(quantity))) {
      // Quantity can stay if the source names the item count in words nearby; otherwise keep it only when written.
    }
    let flag: string | null = null;
    let ask: string | null = null;
    const written = writtenProduct(source, unitPrice, amount);
    if (quantity && unitPrice && amount && quantity * unitPrice !== amount) {
      flag = `The photo says ${unitPrice.toLocaleString('en-NG')} × ${Math.round(amount / unitPrice) || '?'} = ${amount.toLocaleString('en-NG')}. But ${quantity} ${line.item || 'items'} at ₦${unitPrice.toLocaleString('en-NG')} is ₦${(quantity * unitPrice).toLocaleString('en-NG')}.`;
      ask = `Is it ${quantity} ${line.item || 'items'}?`;
    } else if (quantity && unitPrice && amount && written && written.qty !== quantity) {
      flag = `The photo says ${unitPrice.toLocaleString('en-NG')} × ${written.qty} = ${amount.toLocaleString('en-NG')}. This line says ${quantity} ${line.item || 'items'}.`;
      ask = `Is it ${quantity} ${line.item || 'items'}?`;
    } else if (!amount && !unitPrice) {
      flag = 'Please fill in this amount';
    }
    return {
      item: String(line.item || 'Item').slice(0, 80),
      quantity,
      unitPrice,
      amount,
      flag,
      ask,
    };
  });
}

function writtenProduct(source: string, unitPrice: number | null, amount: number | null) {
  if (!unitPrice || !amount) return null;
  const unit = String(unitPrice);
  const unitComma = unit.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const total = String(amount);
  const totalComma = total.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const pattern = new RegExp(`(?:${unit}|${unitComma})\\s*[x×*]\\s*(\\d+)\\s*=\\s*(?:${total}|${totalComma})`, 'i');
  const match = source.match(pattern);
  if (!match) return null;
  return { qty: Number(match[1]) };
}

export function sourceHasPrice(source: string): boolean {
  return /₦\s*[0-9]|[0-9][0-9,]{2,}\s*(?:naira)?|\b[0-9]{4,}\b/.test(source);
}
