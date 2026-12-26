/**
 * invoice-lint validation engine.
 *
 * Pure ES module with no dependencies and no Node.js-only APIs, so the same
 * file runs in the CLI (Node.js) and in the browser.
 *
 * Copyright (c) 2026 Corey McDaniel. MIT License.
 */

export const VERSION = '1.0.0';

/** Rule catalog. */
export const RULES = Object.freeze({
  'INV-000': { id: 'INV-000', title: 'Readable input', severity: 'error', description: 'The file must be well-formed JSON or CSV with at least one invoice.' },
  'INV-001': { id: 'INV-001', title: 'Required header fields', severity: 'error', description: 'invoice_number, issue_date, currency, seller.name, buyer.name and total must be present.' },
  'INV-002': { id: 'INV-002', title: 'Valid dates', severity: 'error', description: 'issue_date and due_date must be real ISO-8601 calendar dates (YYYY-MM-DD), and due_date must not be earlier than issue_date.' },
  'INV-003': { id: 'INV-003', title: 'Valid currency', severity: 'error', description: 'currency must be an active ISO-4217 alphabetic code in uppercase, for example USD or EUR.' },
  'INV-004': { id: 'INV-004', title: 'Line-item math', severity: 'error', description: 'quantity x unit_price must equal line_total within the rounding tolerance, and line amounts must be numbers.' },
  'INV-005': { id: 'INV-005', title: 'Totals reconciliation', severity: 'error', description: 'Line totals must add up to subtotal, and subtotal + tax - discount must equal total.' },
  'INV-006': { id: 'INV-006', title: 'Duplicate invoice numbers', severity: 'error', description: 'Each invoice_number must appear only once in a batch.' },
  'INV-007': { id: 'INV-007', title: 'E-invoice readiness', severity: 'warning', description: 'Warns about a missing seller tax ID (VAT/EIN), missing buyer address, negative or zero quantities or totals, and missing payment terms.' },
});

export const REQUIRED_FIELDS = Object.freeze(['invoice_number', 'issue_date', 'currency', 'seller.name', 'buyer.name', 'total']);

/** Active ISO-4217 alphabetic currency codes. */
export const CURRENCY_CODES = Object.freeze(new Set([
  'AED', 'AFN', 'ALL', 'AMD', 'ANG', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN',
  'BAM', 'BBD', 'BDT', 'BGN', 'BHD', 'BIF', 'BMD', 'BND', 'BOB', 'BRL',
  'BSD', 'BTN', 'BWP', 'BYN', 'BZD', 'CAD', 'CDF', 'CHF', 'CLP', 'CNY',
  'COP', 'CRC', 'CUP', 'CVE', 'CZK', 'DJF', 'DKK', 'DOP', 'DZD', 'EGP',
  'ERN', 'ETB', 'EUR', 'FJD', 'FKP', 'GBP', 'GEL', 'GHS', 'GIP', 'GMD',
  'GNF', 'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF', 'IDR', 'ILS', 'INR',
  'IQD', 'IRR', 'ISK', 'JMD', 'JOD', 'JPY', 'KES', 'KGS', 'KHR', 'KMF',
  'KPW', 'KRW', 'KWD', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR', 'LRD', 'LSL',
  'LYD', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR',
  'MVR', 'MWK', 'MXN', 'MYR', 'MZN', 'NAD', 'NGN', 'NIO', 'NOK', 'NPR',
  'NZD', 'OMR', 'PAB', 'PEN', 'PGK', 'PHP', 'PKR', 'PLN', 'PYG', 'QAR',
  'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD', 'SCR', 'SDG', 'SEK', 'SGD',
  'SHP', 'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SVC', 'SYP', 'SZL', 'THB',
  'TJS', 'TMT', 'TND', 'TOP', 'TRY', 'TTD', 'TWD', 'TZS', 'UAH', 'UGX',
  'USD', 'UYU', 'UZS', 'VED', 'VES', 'VND', 'VUV', 'WST', 'XAF', 'XCD',
  'XOF', 'XPF', 'YER', 'ZAR', 'ZMW', 'ZWG',
]));

/** ISO-4217 minor units for currencies that do not use 2 decimal places. */
const MINOR_UNITS = Object.freeze({
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0,
  RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
});

const HEADER_ALIASES = {
  invoice_number: ['invoice_number', 'invoicenumber', 'invoice_no', 'invoice_id', 'number', 'invoice'],
  issue_date: ['issue_date', 'issuedate', 'invoice_date', 'date'],
  due_date: ['due_date', 'duedate', 'payment_due_date'],
  currency: ['currency', 'currency_code', 'document_currency'],
  seller_name: ['seller_name', 'seller.name', 'supplier_name', 'vendor_name', 'from_name'],
  seller_tax_id: ['seller_tax_id', 'seller.tax_id', 'seller_vat', 'seller_vat_id', 'seller_ein', 'vat_id', 'tax_id'],
  seller_address: ['seller_address', 'seller.address'],
  buyer_name: ['buyer_name', 'buyer.name', 'customer_name', 'client_name', 'bill_to'],
  buyer_address: ['buyer_address', 'buyer.address', 'customer_address'],
  payment_terms: ['payment_terms', 'terms', 'paymentterms'],
  subtotal: ['subtotal', 'sub_total', 'net_total', 'total_excluding_tax'],
  tax: ['tax', 'tax_amount', 'tax_total', 'vat', 'vat_amount'],
  discount: ['discount', 'discount_amount', 'discount_total'],
  total: ['total', 'grand_total', 'amount_due', 'total_including_tax'],
  description: ['description', 'item_description', 'item', 'line_description'],
  quantity: ['quantity', 'qty', 'line_quantity'],
  unit_price: ['unit_price', 'unitprice', 'price', 'line_unit_price'],
  line_total: ['line_total', 'linetotal', 'line_amount', 'line_net_amount'],
};

const LINE_FIELDS = ['description', 'quantity', 'unit_price', 'line_total'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isBlank(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reads "a.b" paths, also accepting a literal flat key named "a.b". */
export function getField(obj, path) {
  if (!isPlainObject(obj)) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, path)) return obj[path];
  let current = obj;
  for (const part of path.split('.')) {
    if (!isPlainObject(current) && !Array.isArray(current)) return undefined;
    current = current[part];
  }
  return current;
}

/**
 * Converts a number or numeric string to a Number.
 * Returns null for blanks and NaN for values that are not numbers.
 * Accepts plain decimals ("1234.50", "-3"), and thousands separators only
 * when written in the unambiguous "1,234.50" form.
 */
export function toNumber(value) {
  if (isBlank(value)) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  let text = value.trim();
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
  if (!/^[+-]?(\.\d+|\d+(\.\d+)?)$/.test(text)) return NaN;
  return Number(text);
}

function decimalsOf(value) {
  const text = typeof value === 'string' ? value.trim().replace(/,/g, '') : String(value);
  const match = /\.(\d+)(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) {
    const exp = /e([+-]?\d+)$/i.exec(text);
    return exp && Number(exp[1]) < 0 ? -Number(exp[1]) : 0;
  }
  const exp = match[2] ? Number(match[2]) : 0;
  return Math.max(0, match[1].length - exp);
}

function minorUnits(currency) {
  if (typeof currency === 'string' && Object.prototype.hasOwnProperty.call(MINOR_UNITS, currency)) {
    return MINOR_UNITS[currency];
  }
  return 2;
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  const scaled = value * factor;
  // Nudge away binary floating point noise such as 1.005 * 100 = 100.49999999.
  const nudged = scaled + Math.sign(scaled) * Math.abs(scaled) * Number.EPSILON * 4;
  return Math.round(nudged) / factor;
}

function formatAmount(value, decimals = 2) {
  if (!Number.isFinite(value)) return String(value);
  return value.toFixed(Math.max(decimals, Math.min(6, decimalsOf(value))));
}

function display(value) {
  if (value === undefined) return '(missing)';
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'object') return Array.isArray(value) ? '(list)' : '(object)';
  return String(value);
}

/** Validates an ISO-8601 calendar date in YYYY-MM-DD form. */
export function isIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

// ---------------------------------------------------------------------------
// CSV parsing (RFC 4180)
// ---------------------------------------------------------------------------

/**
 * Parses RFC-4180 CSV text into an array of records.
 * Handles quoted fields, escaped quotes (""), commas and line breaks inside
 * quotes, CRLF or LF line endings, and a leading byte-order mark.
 * Returns [{ row, cells }], where row is the 1-based physical line on which
 * the record starts.
 */
export function parseCsvRecords(text) {
  const source = String(text).replace(/^\uFEFF/, '');
  const records = [];
  let cells = [];
  let field = '';
  let inQuotes = false;
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let i = 0;

  const endField = () => {
    cells.push(field);
    field = '';
    quoted = false;
  };
  const endRecord = () => {
    endField();
    records.push({ row: recordLine, cells });
    cells = [];
  };

  while (i < source.length) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (ch === '\r' && source[i + 1] === '\n') {
        field += '\n';
        line += 1;
        i += 2;
        continue;
      }
      if (ch === '\n' || ch === '\r') line += 1;
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '' && !quoted) {
      inQuotes = true;
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      endField();
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      endRecord();
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      line += 1;
      recordLine = line;
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (inQuotes) {
    const error = new Error(`Unclosed quoted field starting on or before line ${line}`);
    error.csv = true;
    throw error;
  }
  if (field !== '' || cells.length > 0 || quoted) endRecord();
  return records;
}

function normalizeHeader(name) {
  return String(name).trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function canonicalHeader(name) {
  const normalized = normalizeHeader(name);
  for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(normalized)) return canonical;
  }
  return normalized;
}

/**
 * Converts CSV text with one row per line item into invoice objects.
 * Rows that share the same invoice_number belong to the same invoice.
 * Rows with a blank invoice_number are each treated as their own invoice.
 */
export function csvToInvoices(text) {
  const records = parseCsvRecords(text).filter((record) => !(record.cells.length === 1 && record.cells[0].trim() === ''));
  if (records.length === 0) return { invoices: [], problems: [{ message: 'The CSV file is empty.', row: null }] };

  const rawHeaders = records[0].cells;
  const headers = rawHeaders.map(canonicalHeader);
  const problems = [];
  const seen = new Set();
  headers.forEach((header, index) => {
    if (header === '') problems.push({ message: `Column ${index + 1} has an empty header name.`, row: records[0].row });
    else if (seen.has(header)) problems.push({ message: `Column "${rawHeaders[index].trim()}" appears more than once.`, row: records[0].row });
    seen.add(header);
  });

  const groups = new Map();
  const invoices = [];
  for (const record of records.slice(1)) {
    if (record.cells.length !== headers.length) {
      problems.push({
        message: `Row ${record.row} has ${record.cells.length} column${record.cells.length === 1 ? '' : 's'}, but the header has ${headers.length}.`,
        row: record.row,
      });
    }
    const flat = {};
    headers.forEach((header, index) => {
      flat[header] = index < record.cells.length ? record.cells[index].trim() : '';
    });

    const number = flat.invoice_number || '';
    const key = number === '' ? `__row_${record.row}` : number;
    let invoice = groups.get(key);
    if (!invoice) {
      invoice = { __row: record.row, __rows: [], __conflicts: [], __csv: true };
      groups.set(key, invoice);
      invoices.push(invoice);
    }
    invoice.__rows.push(record.row);

    for (const [name, value] of Object.entries(flat)) {
      if (LINE_FIELDS.includes(name) || value === '') continue;
      if (invoice[name] === undefined) invoice[name] = value;
      else if (invoice[name] !== value) {
        invoice.__conflicts.push({ field: name, row: record.row, first: invoice[name], other: value });
      }
    }

    const hasLine = LINE_FIELDS.some((name) => !isBlank(flat[name]));
    if (hasLine) {
      if (!invoice.line_items) invoice.line_items = [];
      const item = { __row: record.row };
      for (const name of LINE_FIELDS) {
        if (flat[name] !== undefined && flat[name] !== '') item[name] = flat[name];
      }
      invoice.line_items.push(item);
    }
  }
  return { invoices, problems };
}

function shapeCsvInvoice(invoice) {
  const shaped = { ...invoice };
  const seller = {};
  const buyer = {};
  for (const [key, target, name] of [
    ['seller_name', seller, 'name'], ['seller_tax_id', seller, 'tax_id'], ['seller_address', seller, 'address'],
    ['buyer_name', buyer, 'name'], ['buyer_address', buyer, 'address'],
  ]) {
    if (shaped[key] !== undefined) target[name] = shaped[key];
    delete shaped[key];
  }
  if (Object.keys(seller).length) shaped.seller = seller;
  if (Object.keys(buyer).length) shaped.buyer = buyer;
  return shaped;
}

// ---------------------------------------------------------------------------
// Input loading
// ---------------------------------------------------------------------------

function detectFormat(text, filename, format) {
  if (format === 'json' || format === 'csv') return format;
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.csv')) return 'csv';
  const trimmed = String(text).replace(/^\uFEFF/, '').trimStart();
  return trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'csv';
}

function fileIssue(message, hint, row = null) {
  return {
    rule: 'INV-000',
    severity: 'error',
    invoice: null,
    invoice_index: null,
    field: null,
    row,
    location: row ? `row ${row}` : 'file',
    message,
    hint,
  };
}

/**
 * Parses invoice input text.
 * Returns { format, invoices, issues } where issues are file-level INV-000 problems.
 */
export function parseInput(text, options = {}) {
  const format = detectFormat(text, options.filename, options.format);
  const issues = [];
  let invoices = [];

  if (format === 'json') {
    let data;
    try {
      data = JSON.parse(String(text).replace(/^\uFEFF/, ''));
    } catch (error) {
      issues.push(fileIssue(`The file is not valid JSON: ${error.message}`, 'Check for trailing commas, missing quotes, or unclosed brackets. A JSON validator can point to the exact spot.'));
      return { format, invoices, issues };
    }
    if (Array.isArray(data)) {
      invoices = data;
    } else if (isPlainObject(data) && Array.isArray(data.invoices) && data.invoice_number === undefined) {
      invoices = data.invoices;
    } else if (isPlainObject(data)) {
      invoices = [data];
    } else {
      issues.push(fileIssue(`Expected a JSON invoice object or an array of invoices, but found ${display(data)}.`, 'Wrap the invoice in { } or provide an array [ ... ] of invoice objects.'));
      return { format, invoices, issues };
    }
    invoices.forEach((invoice, index) => {
      if (!isPlainObject(invoice)) {
        issues.push({ ...fileIssue(`Invoice ${index + 1} is ${display(invoice)} instead of an object.`, 'Each invoice must be a JSON object with fields such as invoice_number and total.'), invoice_index: index, location: `invoice[${index}]` });
      }
    });
  } else {
    let parsed;
    try {
      parsed = csvToInvoices(text);
    } catch (error) {
      issues.push(fileIssue(`The CSV could not be parsed: ${error.message}.`, 'Close every quoted field with a matching double quote.'));
      return { format, invoices, issues };
    }
    for (const problem of parsed.problems) {
      issues.push(fileIssue(problem.message, 'Make sure every row has the same columns as the header row, separated by commas.'));
      issues[issues.length - 1].row = problem.row;
      if (problem.row) issues[issues.length - 1].location = `row ${problem.row}`;
    }
    invoices = parsed.invoices.map(shapeCsvInvoice);
  }

  if (invoices.length === 0 && issues.length === 0) {
    issues.push(fileIssue('No invoices were found in the file.', 'Add at least one invoice object, or one CSV data row below the header.'));
  }
  return { format, invoices, issues };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

function invoiceLabel(invoice, index) {
  const number = isPlainObject(invoice) ? invoice.invoice_number : undefined;
  if (!isBlank(number) && (typeof number === 'string' || typeof number === 'number')) return String(number).trim();
  return `#${index + 1}`;
}

function makeCollector(invoice, index) {
  const issues = [];
  const csv = isPlainObject(invoice) && invoice.__csv === true;
  const baseRow = csv ? invoice.__row : null;
  const label = invoiceLabel(invoice, index);
  return {
    issues,
    add(rule, severity, field, message, hint, row = baseRow) {
      const parts = [];
      if (csv && row) parts.push(`row ${row}`);
      else if (!csv) parts.push(`invoice[${index}]`);
      if (field) parts.push(field);
      issues.push({
        rule,
        severity,
        invoice: label,
        invoice_index: index,
        field: field || null,
        row: csv ? row ?? null : null,
        location: parts.join(' · ') || 'file',
        message,
        hint,
      });
    },
  };
}

function checkRequired(invoice, out) {
  for (const field of REQUIRED_FIELDS) {
    const value = getField(invoice, field);
    if (isBlank(value)) {
      out.add('INV-001', 'error', field, `Required field ${field} is missing.`, `Add ${field} to the invoice.`);
    } else if (typeof value === 'object') {
      out.add('INV-001', 'error', field, `Required field ${field} must be a single value, but it is ${display(value)}.`, `Set ${field} to a text or number value.`);
    }
  }
}

function checkDates(invoice, out) {
  const issue = getField(invoice, 'issue_date');
  const due = getField(invoice, 'due_date');
  const issueOk = !isBlank(issue) && isIsoDate(issue);
  if (!isBlank(issue) && !issueOk) {
    out.add('INV-002', 'error', 'issue_date', `issue_date ${display(issue)} is not a valid ISO-8601 date.`, 'Use the YYYY-MM-DD format with a real calendar date, for example 2026-03-31.');
  }
  if (isBlank(due)) return;
  if (!isIsoDate(due)) {
    out.add('INV-002', 'error', 'due_date', `due_date ${display(due)} is not a valid ISO-8601 date.`, 'Use the YYYY-MM-DD format with a real calendar date, for example 2026-04-30.');
    return;
  }
  if (issueOk && due.trim() < String(issue).trim()) {
    out.add('INV-002', 'error', 'due_date', `due_date ${due.trim()} is earlier than issue_date ${String(issue).trim()}.`, 'Set due_date on or after issue_date.');
  }
}

function checkCurrency(invoice, out) {
  const currency = getField(invoice, 'currency');
  if (isBlank(currency)) return; // Reported by INV-001.
  if (typeof currency !== 'string') {
    out.add('INV-003', 'error', 'currency', `currency ${display(currency)} must be a text code.`, 'Use a three-letter ISO-4217 code such as "USD".');
    return;
  }
  const code = currency.trim();
  if (!/^[A-Za-z]{3}$/.test(code)) {
    out.add('INV-003', 'error', 'currency', `currency ${display(currency)} is not a three-letter code.`, 'Use a three-letter ISO-4217 code such as USD, EUR, or MXN.');
    return;
  }
  if (code !== code.toUpperCase()) {
    out.add('INV-003', 'error', 'currency', `currency ${display(currency)} must be uppercase.`, `Write the code as ${code.toUpperCase()}.`);
    return;
  }
  if (!CURRENCY_CODES.has(code)) {
    out.add('INV-003', 'error', 'currency', `currency "${code}" is not an active ISO-4217 currency code.`, 'Check the code against the ISO-4217 list, for example USD, EUR, GBP, CAD, or MXN.');
  }
}

function lineItemsOf(invoice) {
  const items = getField(invoice, 'line_items') ?? getField(invoice, 'lines') ?? getField(invoice, 'items');
  return items;
}

function checkLines(invoice, out, currency) {
  const items = lineItemsOf(invoice);
  if (items === undefined || items === null) return { items: null, sum: null, complete: false };
  if (!Array.isArray(items)) {
    out.add('INV-004', 'error', 'line_items', `line_items must be a list, but it is ${display(items)}.`, 'Provide line_items as an array of line-item objects.');
    return { items: null, sum: null, complete: false };
  }
  const minor = minorUnits(currency);
  let sum = 0;
  let complete = true;

  items.forEach((item, lineIndex) => {
    const prefix = `line_items[${lineIndex}]`;
    const row = isPlainObject(item) && item.__row ? item.__row : undefined;
    if (!isPlainObject(item)) {
      out.add('INV-004', 'error', prefix, `Line item ${lineIndex + 1} is ${display(item)} instead of an object.`, 'Write each line item as an object with quantity, unit_price and line_total.', row);
      complete = false;
      return;
    }
    const qtyRaw = item.quantity ?? item.qty;
    const priceRaw = item.unit_price ?? item.price;
    const totalRaw = item.line_total ?? item.amount;
    const qty = toNumber(qtyRaw);
    const price = toNumber(priceRaw);
    const lineTotal = toNumber(totalRaw);

    const numbers = [
      ['quantity', qtyRaw, qty],
      ['unit_price', priceRaw, price],
      ['line_total', totalRaw, lineTotal],
    ];
    let bad = false;
    for (const [name, raw, value] of numbers) {
      if (value === null) {
        out.add('INV-004', 'error', `${prefix}.${name}`, `Line item ${lineIndex + 1} is missing ${name}.`, `Add ${name} to line item ${lineIndex + 1}.`, row);
        bad = true;
      } else if (Number.isNaN(value)) {
        out.add('INV-004', 'error', `${prefix}.${name}`, `Line item ${lineIndex + 1} has a non-numeric ${name} ${display(raw)}.`, `Use a plain number for ${name}, for example 12.50.`, row);
        bad = true;
      }
    }
    if (bad) {
      complete = false;
      if (lineTotal !== null && !Number.isNaN(lineTotal)) sum += lineTotal;
      return;
    }

    sum += lineTotal;
    const product = qty * price;
    // Allow up to half of one minor unit, so either rounding of an exact half (1.005 -> 1.00 or 1.01) passes.
    const tolerance = 0.5 * 10 ** -minor + 1e-9;
    if (Math.abs(product - lineTotal) > tolerance) {
      out.add(
        'INV-004',
        'error',
        `${prefix}.line_total`,
        `Line item ${lineIndex + 1}: ${formatAmount(qty)} x ${formatAmount(price)} = ${formatAmount(product, minor + 1)}, but line_total is ${formatAmount(lineTotal)}.`,
        `Set line_total to ${roundTo(product, minor).toFixed(minor)}, or correct the quantity or unit price.`,
        row,
      );
    }
  });
  return { items, sum, complete };
}

function checkTotals(invoice, out, currency, lines) {
  const minor = minorUnits(currency);
  const tolerance = 10 ** -minor + 1e-9; // One minor unit covers per-line rounding.
  const values = {};
  let invalid = false;
  for (const name of ['subtotal', 'tax', 'discount', 'total']) {
    const raw = getField(invoice, name);
    const value = toNumber(raw);
    if (value !== null && Number.isNaN(value)) {
      out.add('INV-005', 'error', name, `${name} ${display(raw)} is not a number.`, `Use a plain number for ${name}, for example 1250.00.`);
      invalid = true;
    }
    values[name] = value;
  }
  if (invalid) return;

  let subtotal = values.subtotal;
  if (lines.items && lines.items.length > 0 && lines.complete && lines.sum !== null) {
    if (subtotal === null) {
      subtotal = lines.sum;
    } else if (Math.abs(lines.sum - subtotal) > tolerance) {
      out.add('INV-005', 'error', 'subtotal', `Line totals add up to ${formatAmount(lines.sum, minor)}, but subtotal is ${formatAmount(subtotal, minor)}.`, `Set subtotal to ${roundTo(lines.sum, minor).toFixed(minor)}, or correct the line totals.`);
    }
  }

  if (values.total === null || Number.isNaN(values.total)) return; // Missing total is reported by INV-001.
  if (subtotal === null) {
    out.add('INV-005', 'warning', 'subtotal', 'subtotal is missing and there are no line items, so the total could not be reconciled.', 'Add subtotal, or add line_items so the subtotal can be calculated.');
    return;
  }
  const tax = values.tax ?? 0;
  const discount = values.discount ?? 0;
  const expected = subtotal + tax - discount;
  if (Math.abs(expected - values.total) > tolerance) {
    const parts = [`subtotal ${formatAmount(subtotal, minor)}`];
    parts.push(`+ tax ${formatAmount(tax, minor)}`);
    parts.push(`- discount ${formatAmount(discount, minor)}`);
    out.add('INV-005', 'error', 'total', `${parts.join(' ')} = ${formatAmount(expected, minor)}, but total is ${formatAmount(values.total, minor)}.`, `Set total to ${roundTo(expected, minor).toFixed(minor)}, or correct the subtotal, tax, or discount.`);
  }
}

function checkReadiness(invoice, out) {
  const sellerTax = ['seller.tax_id', 'seller.vat_id', 'seller.vat', 'seller.ein', 'seller.tax_number']
    .map((path) => getField(invoice, path))
    .find((value) => !isBlank(value));
  if (sellerTax === undefined) {
    out.add('INV-007', 'warning', 'seller.tax_id', 'Seller tax ID (VAT / EIN) is missing.', 'Add seller.tax_id. Most e-invoice formats require the seller tax registration number.');
  }
  if (isBlank(getField(invoice, 'buyer.address'))) {
    out.add('INV-007', 'warning', 'buyer.address', 'Buyer address is missing.', 'Add buyer.address with the street, city, and country of the buyer.');
  }
  if (isBlank(getField(invoice, 'payment_terms'))) {
    out.add('INV-007', 'warning', 'payment_terms', 'Payment terms are missing.', 'Add payment_terms, for example "Net 30" or "Due on receipt".');
  }

  const total = toNumber(getField(invoice, 'total'));
  if (total !== null && !Number.isNaN(total) && total <= 0) {
    out.add('INV-007', 'warning', 'total', `total is ${formatAmount(total)}, which is ${total < 0 ? 'negative' : 'zero'}.`, 'Check the total. Use a credit note document for refunds instead of a negative invoice.');
  }

  const items = lineItemsOf(invoice);
  if (Array.isArray(items)) {
    items.forEach((item, lineIndex) => {
      if (!isPlainObject(item)) return;
      const row = item.__row || undefined;
      const qty = toNumber(item.quantity ?? item.qty);
      if (qty !== null && !Number.isNaN(qty) && qty <= 0) {
        out.add('INV-007', 'warning', `line_items[${lineIndex}].quantity`, `Line item ${lineIndex + 1} has a ${qty < 0 ? 'negative' : 'zero'} quantity (${qty}).`, 'Use a positive quantity, or record the reduction as a discount or credit note.', row);
      }
      const lineTotal = toNumber(item.line_total ?? item.amount);
      if (lineTotal !== null && !Number.isNaN(lineTotal) && lineTotal < 0) {
        out.add('INV-007', 'warning', `line_items[${lineIndex}].line_total`, `Line item ${lineIndex + 1} has a negative line_total (${formatAmount(lineTotal)}).`, 'Check the line amount. Negative lines are usually discounts or credits.', row);
      }
    });
  }

  if (invoice.__csv && Array.isArray(invoice.__conflicts)) {
    for (const conflict of invoice.__conflicts) {
      const field = conflict.field.replace(/^seller_/, 'seller.').replace(/^buyer_/, 'buyer.');
      out.add('INV-007', 'warning', field, `${field} is "${conflict.other}" on row ${conflict.row}, but "${conflict.first}" on the first row of this invoice.`, 'Repeat the same header values on every row that belongs to one invoice.', conflict.row);
    }
  }
}

function checkInvoice(invoice, index) {
  const out = makeCollector(invoice, index);
  if (!isPlainObject(invoice)) return out.issues;
  checkRequired(invoice, out);
  checkDates(invoice, out);
  checkCurrency(invoice, out);
  const currencyRaw = getField(invoice, 'currency');
  const currency = typeof currencyRaw === 'string' ? currencyRaw.trim().toUpperCase() : '';
  const lines = checkLines(invoice, out, currency);
  checkTotals(invoice, out, currency, lines);
  checkReadiness(invoice, out);
  return out.issues;
}

function checkDuplicates(invoices) {
  const issues = [];
  const firstSeen = new Map();
  invoices.forEach((invoice, index) => {
    if (!isPlainObject(invoice)) return;
    const raw = invoice.invoice_number;
    if (isBlank(raw) || typeof raw === 'object') return;
    const key = String(raw).trim();
    if (!firstSeen.has(key)) {
      firstSeen.set(key, index);
      return;
    }
    const firstIndex = firstSeen.get(key);
    const out = makeCollector(invoice, index);
    const first = invoices[firstIndex];
    const firstWhere = first && first.__csv ? `row ${first.__row}` : `invoice ${firstIndex + 1}`;
    out.add('INV-006', 'error', 'invoice_number', `invoice_number "${key}" is already used by ${firstWhere}.`, 'Give each invoice a unique invoice_number.');
    issues.push(...out.issues);
  });
  return issues;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Lints invoice input (JSON or CSV text).
 * Options: { filename, format: 'json' | 'csv', strict: boolean }.
 */
export function lint(text, options = {}) {
  const parsed = parseInput(text, options);
  const issues = [...parsed.issues];
  parsed.invoices.forEach((invoice, index) => {
    issues.push(...checkInvoice(invoice, index));
  });
  issues.push(...checkDuplicates(parsed.invoices));

  const ruleOrder = Object.keys(RULES);
  issues.sort((a, b) => {
    const ai = a.invoice_index ?? -1;
    const bi = b.invoice_index ?? -1;
    if (ai !== bi) return ai - bi;
    return ruleOrder.indexOf(a.rule) - ruleOrder.indexOf(b.rule);
  });

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  const strict = options.strict === true;

  const perInvoice = parsed.invoices.map((invoice, index) => {
    const own = issues.filter((issue) => issue.invoice_index === index);
    const e = own.filter((issue) => issue.severity === 'error').length;
    const w = own.filter((issue) => issue.severity === 'warning').length;
    return {
      index,
      invoice: invoiceLabel(invoice, index),
      errors: e,
      warnings: w,
      status: e > 0 || (strict && w > 0) ? 'fail' : 'pass',
    };
  });

  const rules = {};
  for (const id of ruleOrder) {
    const own = issues.filter((issue) => issue.rule === id);
    rules[id] = {
      title: RULES[id].title,
      errors: own.filter((issue) => issue.severity === 'error').length,
      warnings: own.filter((issue) => issue.severity === 'warning').length,
    };
  }

  const failedInvoices = perInvoice.filter((entry) => entry.status === 'fail').length;
  const fileErrors = issues.filter((issue) => issue.invoice_index === null && issue.severity === 'error').length;
  const passed = errors === 0 && !(strict && warnings > 0) && fileErrors === 0;

  return {
    tool: 'invoice-lint',
    version: VERSION,
    file: options.filename || null,
    format: parsed.format,
    strict,
    passed,
    status: passed ? 'pass' : 'fail',
    summary: {
      invoices: parsed.invoices.length,
      passed: perInvoice.length - failedInvoices,
      failed: failedInvoices,
      errors,
      warnings,
    },
    invoices: perInvoice,
    rules,
    issues,
  };
}

/** Lints already-parsed invoice data (object or array). */
export function lintInvoices(data, options = {}) {
  return lint(JSON.stringify(data), { ...options, format: 'json' });
}

function pad(text, width) {
  const value = String(text ?? '');
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Formats a lint result as a human-readable text report. */
export function formatReport(result, options = {}) {
  const color = options.color === true;
  const paint = (code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const lines = [];
  const title = result.file ? `invoice-lint: ${result.file}` : 'invoice-lint';
  lines.push(title);
  lines.push('');

  if (result.issues.length > 0) {
    const rows = result.issues.map((issue) => [
      issue.severity.toUpperCase(),
      issue.rule,
      issue.invoice ?? '-',
      issue.location,
      issue.message,
    ]);
    const headers = ['SEVERITY', 'RULE', 'INVOICE', 'LOCATION', 'MESSAGE'];
    const widths = headers.map((header, column) => Math.max(header.length, ...rows.map((row) => String(row[column]).length)));
    lines.push(headers.map((header, column) => pad(header, widths[column])).join('  ').trimEnd());
    for (const [index, row] of rows.entries()) {
      const text = row.map((cell, column) => pad(cell, widths[column])).join('  ').trimEnd();
      lines.push(row[0] === 'ERROR' ? paint(31, text) : paint(33, text));
      lines.push(pad('', widths[0] + widths[1] + widths[2] + 6) + '  ' + pad('', widths[3]) + '  Fix: ' + result.issues[index].hint);
    }
    lines.push('');
  }

  lines.push('Rule breakdown');
  for (const [id, info] of Object.entries(result.rules)) {
    if (id === 'INV-000' && info.errors === 0) continue;
    const counts = [];
    if (info.errors) counts.push(plural(info.errors, 'error'));
    if (info.warnings) counts.push(plural(info.warnings, 'warning'));
    lines.push(`  ${id}  ${pad(info.title, 26)} ${counts.length ? counts.join(', ') : 'ok'}`);
  }
  lines.push('');

  const s = result.summary;
  const verdict = result.passed ? paint(32, 'PASS') : paint(31, 'FAIL');
  lines.push(`${verdict}  ${plural(s.invoices, 'invoice')} checked, ${s.passed} passed, ${s.failed} failed · ${plural(s.errors, 'error')}, ${plural(s.warnings, 'warning')}${result.strict ? ' · strict mode' : ''}`);
  return lines.join('\n');
}
