// Both documents are issued by Sri Ranga Tech Solutions. Edit here if any business detail changes.
const PHONE = '+91 81477 19129', EMAIL = 'nithin@sri-ranga.com', WEB = 'www.sri-ranga.com';
export const QUOTE_ISSUER = { name: 'SRI RANGA TECH SOLUTIONS', sub: 'NETWORKING & SECURITY SOLUTIONS', legal: 'Sri Ranga Tech Solutions', footer: `${PHONE}   |   ${EMAIL}   |   ${WEB}`, phone: PHONE, email: EMAIL, preparedBy: process.env.PREPARED_BY || 'Nithin P' };
export const INVOICE_ISSUER = {
  name: 'SRI RANGA TECH SOLUTIONS', legal: 'Sri Ranga Tech Solutions',
  address: '#2470, 3rd Floor, 10th Cross, 13th Main, E Block, Sahakaranagar, Bangalore - 560092',
  ids: 'GSTIN: 29AVWPN4693B1ZW   |   PAN: AVWPN4693B   |   State: Karnataka (Code 29)',
  contact: `Mob: ${PHONE}   |   Email: ${EMAIL}`,
  footer: `${PHONE}   |   ${EMAIL}   |   ${WEB}`,
  bank: [['Bank', 'UNION BANK OF INDIA'], ['Branch', 'SAHAKARANAGAR'], ['A/C No', '052621010000176'], ['IFSC', 'UBIN0905267'], ['PAN', 'AVWPN4693B']], // shown on invoices only
  terms: ['Goods once sold will not be taken back', 'Damaged, wrong or dead-on-arrival goods: report within 48 hours. See the Refund, Cancellation and Returns Policy on our website.'],
};
export const STATES = { '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh' };
