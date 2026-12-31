import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const script = fs.readFileSync(new URL('../assets/store/table-pages.js', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 100));

test('stacked record cells group name, secondary text, status and live actions in the value column', async () => {
  const dom = new JSDOM('<main id="view"><div class="tw"><table data-stack><tr><th>Person</th><th>Status</th><th></th></tr><tr><td data-label="Person">Example Name<div class="muted">contact@example.invalid</div></td><td data-label="Status"><span class="pill">Pending Payment</span><div class="row"><select><option>Confirmed</option><option>Pending</option></select><button type="button">Apply</button></div></td><td data-label=""><button>Open</button></td></tr><tr><td data-label="Person" colspan="3">No extra records</td></tr></table></div></main>', { runScripts:'outside-only', pretendToBeVisual:true });
  const { window: w } = dom, d = w.document;
  let change;
  const media = { matches: true, addEventListener: (type, callback) => { change = callback; } };
  w.matchMedia = () => media;
  const table = d.querySelector('table'), row = table.rows[1], [person, status, action] = row.cells;
  const control = status.querySelector('select'), button = status.querySelector('button');
  control.selectedIndex = 1;
  let calls = 0; button.addEventListener('click', () => calls++);
  w.eval(script);
  await wait();
  assert.equal(person.querySelectorAll(':scope > .sr-cell-value').length, 1);
  assert.match(person.firstElementChild.textContent, /Example Namecontact@example.invalid/);
  assert.equal(person.querySelector('.sr-cell-value > .muted').textContent, 'contact@example.invalid');
  assert.equal(status.querySelector('.sr-cell-value > .pill').textContent, 'Pending Payment');
  assert.equal(status.querySelector('.sr-cell-value select'), control);
  assert.equal(control.selectedIndex, 1);
  button.click(); assert.equal(calls, 1);
  assert.equal(action.querySelector('.sr-cell-value'), null);
  assert.equal(table.rows[2].querySelector('.sr-cell-value'), null);
  // New records are prepared without recreating the existing cells.
  const added = table.insertRow();
  const newCell = added.insertCell(); newCell.setAttribute('data-label','Outcome'); newCell.innerHTML = '<span class="pill">Success</span>';
  await wait();
  assert.equal(newCell.querySelector('.sr-cell-value > .pill').textContent, 'Success');
  media.matches = false; change(); await wait();
  assert.equal(person.querySelector('.sr-cell-value'), null);
  assert.equal(status.querySelector('select'), control);
  assert.equal(control.selectedIndex, 1);
  button.click(); assert.equal(calls, 2);
  media.matches = true; change(); await wait();
  assert.equal(status.querySelectorAll('.sr-cell-value').length, 1);
  table.removeAttribute('data-stack'); await wait();
  assert.equal(status.querySelector('.sr-cell-value'), null);
  w.close();
});
