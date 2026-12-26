/**
 * invoice-lint browser checker.
 * Everything runs locally in the browser; no invoice data is sent anywhere.
 *
 * Copyright (c) 2026 Corey McDaniel. MIT License.
 */

import { lint, formatReport, RULES } from './src/linter.js';

const $ = (id) => document.getElementById(id);

const dropzone = $('dropzone');
const fileInput = $('file-input');
const fileName = $('file-name');
const pasteInput = $('paste-input');
const inputError = $('input-error');
const results = $('results');
const badge = $('badge');
const stats = $('stats');
const invoiceRows = $('invoice-rows');
const issueRows = $('issue-rows');
const ruleRows = $('rule-rows');
const filterSeverity = $('filter-severity');
const filterRule = $('filter-rule');
const filterCount = $('filter-count');
const noIssues = $('no-issues');
const copyStatus = $('copy-status');

let current = null; // { result, text, label }

const SAMPLES = {
  valid: { path: 'examples/valid-invoices.json', label: 'examples/valid-invoices.json' },
  broken: { path: 'examples/broken-invoices.json', label: 'examples/broken-invoices.json' },
  csv: { path: 'examples/sample-invoices.csv', label: 'examples/sample-invoices.csv' },
};

function showError(message) {
  inputError.textContent = message;
  inputError.hidden = !message;
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function pill(kind, text) {
  return el('span', { class: `pill ${kind}`, text });
}

function runCheck(text, label, filename) {
  showError('');
  if (!text || !text.trim()) {
    showError('There is nothing to check. Choose a file, paste JSON or CSV, or load a sample.');
    return;
  }
  let result;
  try {
    result = lint(text, { filename });
  } catch (error) {
    showError(`The checker could not read this input: ${error.message}`);
    return;
  }
  current = { result, text, label };
  render(result, label);
}

function render(result, label) {
  results.hidden = false;
  const s = result.summary;
  badge.className = `badge ${result.passed ? 'pass' : 'fail'}`;
  badge.textContent = result.passed ? '✓ PASS' : '✕ FAIL';
  $('results-source').textContent = `${label} · detected format: ${result.format.toUpperCase()}`;

  stats.replaceChildren();
  const statItems = [
    ['Invoices', s.invoices, ''],
    ['Passed', s.passed, ''],
    ['Failed', s.failed, ''],
    ['Errors', s.errors, 'errors'],
    ['Warnings', s.warnings, 'warnings'],
  ];
  for (const [name, value, kind] of statItems) {
    stats.append(el('div', { class: `stat ${kind}`.trim() }, [el('dt', { text: name }), el('dd', { text: String(value) })]));
  }

  invoiceRows.replaceChildren();
  if (result.invoices.length === 0) {
    invoiceRows.append(el('tr', {}, [el('td', { colspan: '5', text: 'No invoices could be read from this input.' })]));
  }
  for (const invoice of result.invoices) {
    invoiceRows.append(el('tr', {}, [
      el('td', { text: String(invoice.index + 1) }),
      el('td', { text: invoice.invoice }),
      el('td', {}, [pill(invoice.status, invoice.status.toUpperCase())]),
      el('td', { class: 'num', text: String(invoice.errors) }),
      el('td', { class: 'num', text: String(invoice.warnings) }),
    ]));
  }

  const presentRules = [...new Set(result.issues.map((issue) => issue.rule))];
  filterRule.replaceChildren(el('option', { value: 'all', text: 'All rules' }));
  for (const id of Object.keys(RULES)) {
    if (!presentRules.includes(id)) continue;
    filterRule.append(el('option', { value: id, text: `${id} · ${RULES[id].title}` }));
  }
  filterSeverity.value = 'all';
  filterRule.value = 'all';
  renderIssues();

  ruleRows.replaceChildren();
  for (const [id, info] of Object.entries(result.rules)) {
    if (id === 'INV-000' && info.errors === 0) continue;
    ruleRows.append(el('tr', {}, [
      el('td', {}, [el('code', { text: id })]),
      el('td', { text: info.title }),
      el('td', { class: 'num', text: String(info.errors) }),
      el('td', { class: 'num', text: String(info.warnings) }),
    ]));
  }

  copyStatus.textContent = '';
  results.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function renderIssues() {
  if (!current) return;
  const severity = filterSeverity.value;
  const rule = filterRule.value;
  const issues = current.result.issues.filter((issue) =>
    (severity === 'all' || issue.severity === severity) && (rule === 'all' || issue.rule === rule));

  issueRows.replaceChildren();
  for (const issue of issues) {
    const problem = el('td', {}, [
      el('span', { class: 'issue-message', text: issue.message }),
      el('span', { class: 'issue-hint' }, [el('strong', { text: 'Fix: ' }), document.createTextNode(issue.hint)]),
    ]);
    issueRows.append(el('tr', {}, [
      el('td', {}, [pill(issue.severity, issue.severity.toUpperCase())]),
      el('td', {}, [el('code', { text: issue.rule })]),
      el('td', { text: issue.invoice ?? '—' }),
      el('td', { class: 'location', text: issue.location }),
      problem,
    ]));
  }

  const total = current.result.issues.length;
  noIssues.hidden = issues.length > 0;
  if (total === 0) {
    noIssues.hidden = false;
    noIssues.textContent = 'No issues found. Every check passed.';
  } else {
    noIssues.textContent = 'No issues match this filter.';
  }
  filterCount.textContent = total === 0 ? '' : `Showing ${issues.length} of ${total} issue${total === 1 ? '' : 's'}`;
  document.querySelector('.issue-table').hidden = issues.length === 0;
}

async function readFile(file) {
  if (!file) return;
  fileName.textContent = `Loaded ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
  try {
    const text = await file.text();
    pasteInput.value = text;
    runCheck(text, file.name, file.name);
  } catch (error) {
    showError(`Could not read ${file.name}: ${error.message}`);
  }
}

async function loadSample(key) {
  const sample = SAMPLES[key];
  try {
    const response = await fetch(sample.path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    pasteInput.value = text;
    fileName.textContent = `Loaded ${sample.label}`;
    runCheck(text, sample.label, sample.path);
  } catch (error) {
    showError(`Could not load the sample file (${error.message}). If you opened this page directly from disk, serve the folder over HTTP or paste the sample text instead.`);
  }
}

function downloadReport() {
  if (!current) return;
  const blob = new Blob([JSON.stringify(current.result, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const base = (current.result.file || 'invoices').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-');
  link.href = url;
  link.download = `${base}-invoice-lint-report.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyReport() {
  if (!current) return;
  const text = formatReport(current.result);
  try {
    await navigator.clipboard.writeText(text);
    copyStatus.textContent = 'Report copied to the clipboard.';
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    copyStatus.textContent = ok ? 'Report copied to the clipboard.' : 'Copying was blocked by the browser. Use Download JSON report instead.';
  }
}

// File picker
fileInput.addEventListener('change', () => {
  readFile(fileInput.files && fileInput.files[0]);
  fileInput.value = '';
});

// Drag and drop
let dragDepth = 0;
for (const eventName of ['dragenter', 'dragover']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    if (eventName === 'dragenter') dragDepth += 1;
    dropzone.classList.add('is-dragover');
  });
}
dropzone.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropzone.classList.remove('is-dragover');
});
dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  dropzone.classList.remove('is-dragover');
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (file) readFile(file);
  else showError('Drop a .json or .csv file to check it.');
});
// Stop the browser from opening files dropped outside the drop zone.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

$('check-paste').addEventListener('click', () => {
  fileName.textContent = '';
  runCheck(pasteInput.value, 'Pasted text', undefined);
});
$('load-valid').addEventListener('click', () => loadSample('valid'));
$('load-broken').addEventListener('click', () => loadSample('broken'));
$('load-csv').addEventListener('click', () => loadSample('csv'));
$('clear-all').addEventListener('click', () => {
  pasteInput.value = '';
  fileName.textContent = '';
  showError('');
  results.hidden = true;
  current = null;
  pasteInput.focus();
});
filterSeverity.addEventListener('change', renderIssues);
filterRule.addEventListener('change', renderIssues);
$('download-report').addEventListener('click', downloadReport);
$('copy-report').addEventListener('click', copyReport);
