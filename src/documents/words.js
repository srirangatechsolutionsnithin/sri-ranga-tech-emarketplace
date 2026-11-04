const O = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const T = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = n => (n < 20 ? O[n] : T[Math.floor(n / 10)] + (n % 10 ? ' ' + O[n % 10] : ''));
const three = n => (n >= 100 ? O[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : '');
// Indian numbering (lakh / crore). Input is integer paise.
export function rupeesInWords(paise) {
  const r = Math.floor(paise / 100), ps = paise % 100;
  if (!r && !ps) return 'Zero Rupees Only';
  let n = r; const cr = Math.floor(n / 1e7); n %= 1e7; const lk = Math.floor(n / 1e5); n %= 1e5; const th = Math.floor(n / 1e3); n %= 1e3;
  const parts = [cr && three(cr) + ' Crore', lk && two(lk) + ' Lakh', th && two(th) + ' Thousand', n && three(n)].filter(Boolean);
  return (r ? parts.join(' ') + ' Rupees' : '') + (ps ? (r ? ' and ' : '') + two(ps) + ' Paise' : '') + ' Only';
}
