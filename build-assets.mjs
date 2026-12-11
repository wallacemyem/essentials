/*
 |--------------------------------------------------------------------------
 | Asset build
 |--------------------------------------------------------------------------
 |
 | Replaces the old laravel-mix 4 / webpack setup (webpack.mix.js), whose
 | dependency tree carried known security issues. It writes the same files
 | to the same places under public/ and keeps public/mix-manifest.json up to
 | date, so the mix() helper in the Blade views works unchanged.
 |
 |   npm run dev     expanded CSS, unminified JS
 |   npm run prod    compressed CSS, minified JS
 |
 | Set MIX_CONTENT_DIRECTION=rtl in .env to flip the compiled CSS to RTL.
 |
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import postcss from 'postcss';
import rtlcss from 'rtlcss';
import * as sass from 'sass';
import { minify } from 'terser';

dotenv.config({ quiet: true });

const production = process.argv.includes('--production');
const root = process.cwd();
const resources = path.join(root, 'resources');
const pub = path.join(root, 'public');
const written = new Set();

function walk(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
    });
}

function write(dest, contents) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, contents);
    written.add(dest);
}

function copy(src, dest) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    written.add(dest);
}

// resources/sass/x/y.scss -> public/css/x/y.css
function cssDest(src) {
    const rel = path.relative(path.join(resources, 'sass'), src);
    return path.join(pub, 'css', rel.replace(/\.scss$/, '.css'));
}

function compileSass(src, dest = cssDest(src)) {
    let { css } = sass.compile(src, {
        style: production ? 'compressed' : 'expanded',
        loadPaths: [path.dirname(src), path.join(root, 'node_modules')],
        quietDeps: true,
        silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'slash-div', 'if-function'],
    });
    // laravel-mix rewrote relative image urls to root-relative ones and
    // copied resources/images to public/images; do the same here.
    css = css.replace(/url\((['"]?)(?:\.\.\/)+images\//g, 'url($1/images/');
    write(dest, css);
}

async function script(src, dest) {
    let code = fs.readFileSync(src, 'utf8');
    if (production && !src.endsWith('.min.js')) {
        code = (await minify(code, { compress: true, mangle: true })).code;
    }
    write(dest, code);
}

// Page, plugin, theme and core stylesheets (partials starting with _ skipped).
for (const group of ['plugins', 'themes', 'pages', 'core']) {
    walk(path.join(resources, 'sass', group))
        .filter((f) => f.endsWith('.scss') && !path.basename(f).startsWith('_'))
        .forEach((f) => compileSass(f));
}

// Main stylesheets.
for (const name of ['bootstrap', 'bootstrap-extended', 'colors', 'components', 'custom-rtl', 'custom-laravel']) {
    compileSass(path.join(resources, 'sass', `${name}.scss`));
}

// Page scripts and core scripts.
for (const f of walk(path.join(resources, 'js', 'scripts')).filter((f) => f.endsWith('.js'))) {
    await script(f, path.join(pub, path.relative(resources, f)));
}
for (const name of ['app-menu', 'app']) {
    await script(path.join(resources, 'js', 'core', `${name}.js`), path.join(pub, 'js', 'core', `${name}.js`));
}

// Vendor files and images are copied as they are.
for (const f of walk(path.join(resources, 'vendors'))) {
    copy(f, path.join(pub, path.relative(resources, f)));
}
for (const f of walk(path.join(resources, 'images'))) {
    copy(f, path.join(pub, path.relative(resources, f)));
}

// Optional right-to-left CSS.
if (process.env.MIX_CONTENT_DIRECTION === 'rtl') {
    for (const f of [...written].filter((f) => f.startsWith(path.join(pub, 'css')) && f.endsWith('.css'))) {
        const out = await postcss([rtlcss()]).process(fs.readFileSync(f, 'utf8'), { from: f });
        fs.writeFileSync(f, out.css);
    }
}

// Version everything that was written; keep manifest entries for files in
// public/ that this build does not produce.
const manifestPath = path.join(pub, 'mix-manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
for (const f of [...written].sort()) {
    const key = '/' + path.relative(pub, f).split(path.sep).join('/');
    const id = createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 20);
    manifest[key] = `${key}?id=${id}`;
}
write(manifestPath, JSON.stringify(manifest, null, 4) + '\n');

console.log(`Built ${written.size - 1} files (${production ? 'production' : 'development'}).`);
