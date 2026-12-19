import { appendFileSync, readFileSync } from 'node:fs';

// Include the distribution licenses even when a package has no legal comments in its JS.
const dependencies = [
  'quill',
  'quill-delta',
  'parchment',
  'eventemitter3',
  'lodash-es',
  'lodash.clonedeep',
  'lodash.isequal',
  'fast-diff',
];
for (const name of dependencies) {
  const license = readFileSync('node_modules/' + name + '/LICENSE', 'utf8');
  appendFileSync('ui/widgets.js.LEGAL.txt', '\n' + name + '\n\n' + license.trim() + '\n');
}
