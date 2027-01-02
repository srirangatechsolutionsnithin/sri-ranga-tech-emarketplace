// The storefront page keeps its script and stylesheet in assets/store/*. Tests that inspect or run the whole page use this to get the
// original single-document form back (the external files inlined where they are referenced), so assertions on page code still apply.
import fs from 'node:fs';
import { withPageRoutes } from '../../src/storefront.js';
const root = new URL('../../', import.meta.url);
export const storefrontSource = () => withPageRoutes(fs.readFileSync(new URL('sri-ranga-emarket.html', root), 'utf8'))
  .replace(/<link rel="stylesheet" href="\/assets\/store\/([\w.-]+)">/g, (_, n) => `<style>\n${fs.readFileSync(new URL('assets/store/' + n, root), 'utf8')}</style>`)
  .replace(/<script src="\/assets\/store\/([\w.-]+)"><\/script>/g, (_, n) => `<script>\n${fs.readFileSync(new URL('assets/store/' + n, root), 'utf8')}</script>`);
